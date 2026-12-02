import type { Report } from './types';

export interface HistoryEntry {
  key: string;
  /** owner/name for GitHub sources, the file name for ZIPs. */
  repo: string;
  source: 'url' | 'github' | 'zip';
  at: number;
  reportId: string;
  files: number;
  commits: number | null;
  topFile: string | null;
  topScore: number | null;
}

const STORE = 'ca.history.v1';
const MAX = 20;

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((e): e is HistoryEntry => !!e && typeof e.key === 'string' && typeof e.repo === 'string' && typeof e.reportId === 'string').slice(0, MAX);
  } catch { return []; }
}

function save(list: HistoryEntry[]): void {
  try { localStorage.setItem(STORE, JSON.stringify(list.slice(0, MAX))); } catch { /* storage full or blocked: history is a convenience */ }
}

export function recordReport(r: Report): void {
  const top = r.hotspots[0];
  const entry: HistoryEntry = {
    key: `${r.meta.source === 'zip' ? 'zip' : 'repo'}:${r.meta.name.toLowerCase()}`,
    repo: r.meta.name, source: r.meta.source, at: Date.now(), reportId: r.id,
    files: r.summary.files, commits: r.summary.commits, topFile: top?.path ?? null, topScore: top?.score ?? null,
  };
  save([entry, ...loadHistory().filter((e) => e.key !== entry.key)]);
}

export function removeEntry(key: string): HistoryEntry[] {
  const next = loadHistory().filter((e) => e.key !== key);
  save(next);
  return next;
}

export function clearHistory(): void {
  try { localStorage.removeItem(STORE); } catch { /* ignore */ }
}
