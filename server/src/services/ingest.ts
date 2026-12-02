import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import type { RepoMeta } from '../engine/types.js';

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;

export interface RepoRef {
  owner: string;
  repo: string;
  url: string;
}

/** Accepts "owner/repo" or an https://github.com/owner/repo URL and nothing else, so clone targets cannot be redirected. */
export function parseRepoRef(input: string): RepoRef | null {
  const trimmed = input.trim().replace(/\.git$/, '').replace(/\/+$/, '');
  const m = trimmed.match(/^(?:https:\/\/(?:www\.)?github\.com\/)?([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100})(?:\/(?:tree|blob)\/.*)?$/);
  if (!m) return null;
  const [, owner, repo] = m as unknown as [string, string, string];
  if (!NAME.test(repo) || repo === '.' || repo === '..' || owner.startsWith('-')) return null;
  return { owner, repo, url: `https://github.com/${owner}/${repo}.git` };
}

async function gh(pathname: string, token?: string): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'code-archaeologist', 'X-GitHub-Api-Version': '2022-11-28' };
  const t = token ?? process.env.GITHUB_API_TOKEN;
  if (t) headers.Authorization = `Bearer ${t}`;
  return fetch(`https://api.github.com${pathname}`, { headers, signal: AbortSignal.timeout(8000) });
}

function lastPage(res: Response): number | null {
  const m = res.headers.get('link')?.match(/[?&]page=(\d+)>; rel="last"/);
  return m ? Number(m[1]) : null;
}

export interface RemoteInfo {
  meta: RepoMeta;
  sizeKb: number | null;
  isPrivate: boolean;
}

/** Repository details from the GitHub API. Every call can fail (rate limit, offline), so every failure is soft. */
export async function fetchRemoteInfo(ref: RepoRef, token?: string): Promise<RemoteInfo> {
  const meta: RepoMeta = { name: `${ref.owner}/${ref.repo}`, url: `https://github.com/${ref.owner}/${ref.repo}`, source: token ? 'github' : 'url' };
  let sizeKb: number | null = null;
  let isPrivate = false;
  try {
    const res = await gh(`/repos/${ref.owner}/${ref.repo}`, token);
    if (res.status === 404) throw new NotFound();
    if (res.ok) {
      const j = (await res.json()) as { description: string | null; stargazers_count: number; default_branch: string; language: string | null; size: number; private: boolean };
      Object.assign(meta, { description: j.description, stars: j.stargazers_count, defaultBranch: j.default_branch, language: j.language });
      sizeKb = j.size;
      isPrivate = j.private;
    }
    const [branches, open, closed] = await Promise.all([
      gh(`/repos/${ref.owner}/${ref.repo}/branches?per_page=1`, token),
      gh(`/repos/${ref.owner}/${ref.repo}/pulls?state=open&per_page=1`, token),
      gh(`/repos/${ref.owner}/${ref.repo}/pulls?state=closed&per_page=100`, token),
    ]);
    if (branches.ok) meta.branches = lastPage(branches) ?? ((await branches.json()) as unknown[]).length;
    if (open.ok) meta.openPullRequests = lastPage(open) ?? ((await open.json()) as unknown[]).length;
    if (closed.ok) meta.mergedPullRequests = ((await closed.json()) as { merged_at: string | null }[]).filter((p) => p.merged_at).length;
  } catch (e) {
    if (e instanceof NotFound) throw e;
  }
  return { meta, sizeKb, isPrivate };
}

export class NotFound extends Error {
  constructor() { super('That repository was not found, or it is private. Use "Connect GitHub" to analyse private repositories.'); }
}

const ZIP_LIMITS = { entries: 30_000, fileBytes: 1_000_000, totalBytes: 150 * 1024 * 1024 };
const KEEP = /\.(?:[cm]?[jt]s|[jt]sx)$|(?:^|\/)tsconfig(?:\.[\w-]+)?\.json$/i;
const SKIP = /(^|\/)(node_modules|dist|build|coverage|vendor|\.git|\.next|out)\//;

export interface ExtractResult {
  files: string[];
  skipped: number;
  sawGitFolder: boolean;
}

/** Extracts only the source files we can analyse, with path, symlink, size and entry-count checks. */
export async function extractZip(buffer: Buffer, dest: string): Promise<ExtractResult> {
  let zip: AdmZip;
  try { zip = new AdmZip(buffer); } catch { throw new Error('That file is not a valid ZIP archive.'); }
  const entries = zip.getEntries();
  if (entries.length > ZIP_LIMITS.entries) throw new Error(`This ZIP has more than ${ZIP_LIMITS.entries.toLocaleString()} files, which is over the limit.`);

  const names = entries.filter((e) => !e.isDirectory).map((e) => e.entryName.replace(/\\/g, '/'));
  // GitHub archives wrap everything in one folder; drop it so paths match the repository.
  const top = names[0]?.split('/')[0];
  const wrapped = !!top && names.length > 0 && names.every((n) => n.startsWith(`${top}/`));
  const root = path.resolve(dest);

  const files: string[] = [];
  let total = 0, skipped = 0, sawGit = false;
  for (const e of entries) {
    if (e.isDirectory) continue;
    let rel = e.entryName.replace(/\\/g, '/');
    if (wrapped) rel = rel.slice(top!.length + 1);
    if (/(^|\/)\.git\//.test(rel)) { sawGit = true; continue; }
    const mode = (e.attr >>> 16) & 0o170000;
    if (mode === 0o120000) { skipped++; continue; } // symlink
    if (!rel || rel.startsWith('/') || rel.split('/').some((s) => s === '..' || s === '') || /^[A-Za-z]:/.test(rel)) { skipped++; continue; }
    if (!KEEP.test(rel) || SKIP.test(rel)) continue;
    if (e.header.size > ZIP_LIMITS.fileBytes) { skipped++; continue; }
    const out = path.resolve(root, rel);
    if (!out.startsWith(root + path.sep)) { skipped++; continue; }
    const data = e.getData();
    if (data.length > ZIP_LIMITS.fileBytes) { skipped++; continue; }
    total += data.length;
    if (total > ZIP_LIMITS.totalBytes) throw new Error('This ZIP expands to more source code than the limit allows.');
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, data, { flag: 'wx' }).catch(() => { skipped++; });
    files.push(rel);
  }
  return { files, skipped, sawGitFolder: sawGit };
}
