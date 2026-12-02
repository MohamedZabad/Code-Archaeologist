import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

/**
 * Sessions live in memory: a GitHub access token never leaves the server process, the browser only holds an
 * opaque random id in an HttpOnly cookie. Restarting the server signs everyone out, which is acceptable here.
 */
interface Session {
  id: string;
  githubToken?: string;
  login?: string;
  avatar?: string;
  scope?: string;
  oauthState?: string;
  expires: number;
}

const SESSION_MS = 4 * 60 * 60 * 1000;
const store = new Map<string, Session>();
const COOKIE = 'ca_sid';
const secret = process.env.SESSION_SECRET || randomBytes(32).toString('hex');

setInterval(() => { const now = Date.now(); for (const [k, s] of store) if (s.expires < now) store.delete(k); }, 10 * 60 * 1000).unref();

const sign = (id: string): string => createHmac('sha256', secret).update(id).digest('base64url');

function parseCookie(req: Request): string | null {
  const raw = req.headers.cookie?.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${COOKIE}=`));
  if (!raw) return null;
  const [id, mac] = raw.slice(COOKIE.length + 1).split('.');
  if (!id || !mac) return null;
  const want = Buffer.from(sign(id)), got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}

export function getSession(req: Request): Session | null {
  const id = parseCookie(req);
  const s = id ? store.get(id) : undefined;
  if (!s || s.expires < Date.now()) return null;
  return s;
}

export function ensureSession(req: Request, res: Response): Session {
  const existing = getSession(req);
  if (existing) return existing;
  const s: Session = { id: randomBytes(24).toString('base64url'), expires: Date.now() + SESSION_MS };
  store.set(s.id, s);
  res.cookie(COOKIE, `${s.id}.${sign(s.id)}`, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: SESSION_MS, path: '/',
  });
  return s;
}

export function destroySession(req: Request, res: Response): void {
  const id = parseCookie(req);
  if (id) store.delete(id);
  res.clearCookie(COOKIE, { path: '/' });
}
