import { randomBytes } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { parseRepoRef, NotFound } from '../services/ingest.js';
import { Busy, getJob, publicJob, startRepoJob, startZipJob } from '../services/jobs.js';
import { destroySession, ensureSession, getSession } from '../services/session.js';

export const api = Router();

const CLIENT_ID = process.env.GITHUB_CLIENT_ID;
const CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET;
const oauthConfigured = Boolean(CLIENT_ID && CLIENT_SECRET);
// In dev the web app runs on another port (CLIENT_URL); in production it is served from the same address.
const home = (q: string): string => `${(process.env.CLIENT_URL ?? '').replace(/\/$/, '')}/${q}`;
const baseUrl = (req: Request): string => (process.env.PUBLIC_URL ?? `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 2 },
  fileFilter: (_req, file, cb) => cb(null, /\.zip$/i.test(file.originalname)),
});

const fail = (res: Response, status: number, message: string): void => void res.status(status).json({ error: message });

api.get('/config', (req, res) => {
  const s = getSession(req);
  res.json({
    github: { configured: oauthConfigured, user: s?.login ? { login: s.login, avatar: s.avatar, canReadPrivate: /\brepo\b/.test(s.scope ?? '') } : null },
    limits: { zipMegabytes: 50, maxCommits: 5000, retentionHours: 2 },
  });
});

// ---------------------------------------------------------------- GitHub sign-in
api.get('/auth/github/start', (req, res) => {
  if (!oauthConfigured) return fail(res, 503, 'GitHub sign-in is not set up on this server.');
  const s = ensureSession(req, res);
  s.oauthState = randomBytes(18).toString('base64url');
  const scope = req.query.private === '1' ? 'repo read:user' : 'read:user';
  const p = new URLSearchParams({ client_id: CLIENT_ID!, redirect_uri: `${baseUrl(req)}/api/auth/github/callback`, scope, state: s.oauthState, allow_signup: 'false' });
  res.redirect(`https://github.com/login/oauth/authorize?${p}`);
});

api.get('/auth/github/callback', async (req, res) => {
  const s = getSession(req);
  const { code, state } = req.query;
  if (!s || !s.oauthState || typeof code !== 'string' || typeof state !== 'string' || state !== s.oauthState) {
    return void res.redirect(home('?auth=failed'));
  }
  s.oauthState = undefined;
  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, code, redirect_uri: `${baseUrl(req)}/api/auth/github/callback` }),
      signal: AbortSignal.timeout(10_000),
    });
    const t = (await tokenRes.json()) as { access_token?: string; scope?: string };
    if (!t.access_token) return void res.redirect(home('?auth=failed'));
    const me = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${t.access_token}`, 'User-Agent': 'code-archaeologist' }, signal: AbortSignal.timeout(8000) });
    const u = (await me.json()) as { login?: string; avatar_url?: string };
    s.githubToken = t.access_token; s.login = u.login; s.avatar = u.avatar_url; s.scope = t.scope ?? '';
    res.redirect(home('?auth=ok'));
  } catch {
    res.redirect(home('?auth=failed'));
  }
});

api.post('/auth/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

api.get('/github/repos', async (req, res) => {
  const s = getSession(req);
  if (!s?.githubToken) return fail(res, 401, 'Connect GitHub first.');
  try {
    const r = await fetch('https://api.github.com/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member', {
      headers: { Authorization: `Bearer ${s.githubToken}`, 'User-Agent': 'code-archaeologist', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (r.status === 401) { s.githubToken = undefined; return fail(res, 401, 'GitHub sign-in expired. Connect again.'); }
    const list = (await r.json()) as { full_name: string; private: boolean; language: string | null; pushed_at: string; description: string | null }[];
    res.json(list.map((x) => ({ fullName: x.full_name, private: x.private, language: x.language, pushedAt: x.pushed_at, description: x.description })));
  } catch {
    fail(res, 502, 'Could not reach GitHub.');
  }
});

// ---------------------------------------------------------------- analyses
const startBody = z.object({ source: z.enum(['url', 'github']), repo: z.string().min(3).max(200) });

api.post('/analyses', (req, res) => {
  const body = startBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, 'Enter a GitHub repository, like github.com/owner/name.');
  const ref = parseRepoRef(body.data.repo);
  if (!ref) return fail(res, 400, 'That does not look like a GitHub repository. Use github.com/owner/name or owner/name.');
  const s = ensureSession(req, res);
  if (body.data.source === 'github' && !s.githubToken) return fail(res, 401, 'Connect GitHub first.');
  try {
    const job = startRepoJob(ref, { token: body.data.source === 'github' ? s.githubToken : undefined, owner: s.id });
    res.status(202).json({ id: job.id });
  } catch (e) {
    if (e instanceof Busy) return fail(res, 503, e.message);
    fail(res, 500, 'Could not start the analysis.');
  }
});

api.post('/analyses/zip', (req, res) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) return fail(res, 400, err.code === 'LIMIT_FILE_SIZE' ? 'That ZIP is larger than 50 MB.' : 'The upload could not be read.');
    if (err) return fail(res, 400, 'The upload could not be read.');
    if (!req.file) return fail(res, 400, 'Choose a .zip file of your project.');
    const s = ensureSession(req, res);
    try {
      const job = startZipJob(req.file.buffer, req.file.originalname, s.id);
      res.status(202).json({ id: job.id });
    } catch (e) {
      if (e instanceof Busy) return fail(res, 503, e.message);
      fail(res, 500, 'Could not start the analysis.');
    }
  });
});

api.get('/analyses/:id', (req, res) => {
  const job = getJob(String(req.params.id));
  const s = getSession(req);
  // Signed-in and uploaded analyses belong to the session that created them; others are open to anyone with the link.
  if (!job || (job.owner && job.owner !== s?.id)) return fail(res, 404, 'This report has expired or does not exist. Reports are kept for two hours.');
  res.json(publicJob(job));
});

export { NotFound };
