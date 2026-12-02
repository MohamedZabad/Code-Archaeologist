import type { Config, JobState, RepoOption } from './types';

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(url, { credentials: 'same-origin', ...init }); } catch { throw new Error('Could not reach the server. Check your connection and try again.'); }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status}).`);
  return body as T;
}

const json = (data: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

export const api = {
  config: () => call<Config>('/api/config'),
  start: (source: 'url' | 'github', repo: string) => call<{ id: string }>('/api/analyses', json({ source, repo })),
  startZip: (file: File) => { const f = new FormData(); f.append('file', file); return call<{ id: string }>('/api/analyses/zip', { method: 'POST', body: f }); },
  job: (id: string) => call<JobState>(`/api/analyses/${id}`),
  repos: () => call<RepoOption[]>('/api/github/repos'),
  logout: () => call<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
};
