import type { CoChange, Commit, Contributor, FileHistory, Milestone, TimelinePoint } from './types.js';
import { isSourceFile } from './parse.js';

export const FIX_PATTERN = /\b(fix(es|ed|ing)?|bug(fix)?|hotfix|patch(es|ed)?|resolve[sd]?|regression|crash|broken|revert)\b/i;
const NOT_A_BUG = /\b(typo|lint|format(ting)?|prettier|eslint|docs?|readme|comment|changelog|ci|test(s)?\s+only)\b/i;

export function isFixCommit(subject: string): boolean {
  return FIX_PATTERN.test(subject) && !NOT_A_BUG.test(subject);
}

const DAY = 86_400_000;
const monthKey = (t: number): string => new Date(t).toISOString().slice(0, 7);

export function fileHistories(commits: Commit[], alive: Set<string>, now: number): FileHistory[] {
  type Acc = {
    commits: number; recent: number; added: number; deleted: number; first: number; last: number; fixes: number;
    byAuthor: Map<string, number>;
  };
  const acc = new Map<string, Acc>();
  const recentCutoff = now - 90 * DAY;
  for (const c of commits) {
    const fix = isFixCommit(c.subject);
    for (const f of c.files) {
      if (!alive.has(f.path)) continue;
      let a = acc.get(f.path);
      if (!a) { a = { commits: 0, recent: 0, added: 0, deleted: 0, first: c.date, last: c.date, fixes: 0, byAuthor: new Map() }; acc.set(f.path, a); }
      a.commits++;
      if (c.date >= recentCutoff) a.recent++;
      a.added += f.added; a.deleted += f.deleted;
      a.last = Math.max(a.last, c.date); a.first = Math.min(a.first, c.date);
      if (fix) a.fixes++;
      a.byAuthor.set(c.author, (a.byAuthor.get(c.author) ?? 0) + f.added + f.deleted + 1);
    }
  }
  return [...acc].map(([path, a]) => {
    const total = [...a.byAuthor.values()].reduce((x, y) => x + y, 0);
    const sorted = [...a.byAuthor].sort((x, y) => y[1] - x[1]);
    let running = 0, bus = 0;
    for (const [, w] of sorted) { running += w; bus++; if (running >= total / 2) break; }
    return {
      path, commits: a.commits, recentCommits: a.recent, added: a.added, deleted: a.deleted, churn: a.added + a.deleted,
      authors: a.byAuthor.size, topAuthor: sorted[0]![0], topAuthorShare: +(sorted[0]![1] / total).toFixed(2), busFactor: bus,
      firstChange: a.first, lastChange: a.last, fixCommits: a.fixes,
    };
  });
}

/** Files that keep changing together. Huge commits are skipped because they say nothing about coupling. */
export function coChanges(commits: Commit[], alive: Set<string>, imports: Set<string>, perFile: Map<string, number>): CoChange[] {
  const pairs = new Map<string, number>();
  for (const c of commits) {
    const files = [...new Set(c.files.map((f) => f.path))].filter((p) => alive.has(p) && isSourceFile(p));
    if (files.length < 2 || files.length > 25) continue;
    files.sort();
    for (let i = 0; i < files.length; i++) for (let j = i + 1; j < files.length; j++) {
      const k = `${files[i]}\0${files[j]}`;
      pairs.set(k, (pairs.get(k) ?? 0) + 1);
    }
  }
  const out: CoChange[] = [];
  for (const [k, together] of pairs) {
    if (together < 4) continue;
    const [a, b] = k.split('\0') as [string, string];
    const strength = together / Math.min(perFile.get(a) ?? together, perFile.get(b) ?? together);
    if (strength < 0.5) continue;
    out.push({ a, b, together, strength: +strength.toFixed(2), hasImport: imports.has(`${a}\0${b}`) || imports.has(`${b}\0${a}`) });
  }
  return out.sort((x, y) => y.together * y.strength - x.together * x.strength).slice(0, 40);
}

export function contributors(commits: Commit[], alive: Set<string>): Contributor[] {
  const map = new Map<string, Contributor>();
  let totalLines = 0;
  const aliveLines = new Map<string, number>();
  for (const c of commits) {
    // Merge the same person committing under several names by email when we have one.
    const key = c.email || c.author;
    let x = map.get(key);
    if (!x) { x = { name: c.author, commits: 0, added: 0, deleted: 0, first: c.date, last: c.date, share: 0 }; map.set(key, x); }
    x.commits++; x.last = Math.max(x.last, c.date); x.first = Math.min(x.first, c.date);
    let mine = 0;
    for (const f of c.files) { x.added += f.added; x.deleted += f.deleted; if (alive.has(f.path)) mine += f.added + f.deleted; }
    aliveLines.set(key, (aliveLines.get(key) ?? 0) + mine);
    totalLines += mine;
  }
  for (const [k, x] of map) x.share = totalLines ? +((aliveLines.get(k) ?? 0) / totalLines).toFixed(3) : 0;
  return [...map.values()].sort((a, b) => b.commits - a.commits).slice(0, 25);
}

export function timeline(commits: Commit[]): TimelinePoint[] {
  if (!commits.length) return [];
  const by = new Map<string, { commits: number; authors: Set<string>; added: number; deleted: number; created: number; removed: number }>();
  for (const c of commits) {
    const k = monthKey(c.date);
    let m = by.get(k);
    if (!m) { m = { commits: 0, authors: new Set(), added: 0, deleted: 0, created: 0, removed: 0 }; by.set(k, m); }
    m.commits++; m.authors.add(c.email || c.author);
    for (const f of c.files) { m.added += f.added; m.deleted += f.deleted; }
    m.created += c.created.filter(isSourceFile).length;
    m.removed += c.removed.filter(isSourceFile).length;
  }
  // Fill empty months so quiet periods are visible instead of silently skipped.
  const first = commits[0]!.date, last = commits[commits.length - 1]!.date;
  const points: TimelinePoint[] = [];
  let alive = 0, loc = 0;
  const d = new Date(first); d.setUTCDate(1);
  while (d.getTime() <= last) {
    const k = d.toISOString().slice(0, 7);
    const m = by.get(k);
    alive += (m?.created ?? 0) - (m?.removed ?? 0);
    loc += (m?.added ?? 0) - (m?.deleted ?? 0);
    points.push({ month: k, commits: m?.commits ?? 0, authors: m?.authors.size ?? 0, added: m?.added ?? 0, deleted: m?.deleted ?? 0, filesAlive: Math.max(0, alive), netLoc: Math.max(0, loc) });
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return points;
}

export function milestones(commits: Commit[], points: TimelinePoint[], truncated = false): Milestone[] {
  if (!commits.length) return [];
  const out: Milestone[] = [];
  const first = commits[0]!;
  out.push({ date: first.date, title: truncated ? 'Earliest commit analysed' : 'First commit', detail: `${first.author}: ${first.subject}`, hash: first.hash });

  let big: Commit | null = null, bigLines = 0;
  for (const c of commits) {
    const lines = c.files.reduce((s, f) => s + f.added + f.deleted, 0);
    if (lines > bigLines) { bigLines = lines; big = c; }
  }
  if (big && bigLines > 500) out.push({ date: big.date, title: 'Largest single change', detail: `${bigLines.toLocaleString()} lines touched in "${big.subject}"`, hash: big.hash });

  const peak = points.reduce((a, b) => (b.commits > a.commits ? b : a), points[0]!);
  if (peak.commits > 0) out.push({ date: Date.parse(`${peak.month}-15`), title: 'Busiest month', detail: `${peak.commits} commits by ${peak.authors} ${peak.authors === 1 ? 'person' : 'people'} in ${peak.month}` });

  let gapStart = 0, gap = 0;
  for (let i = 1; i < commits.length; i++) {
    const g = commits[i]!.date - commits[i - 1]!.date;
    if (g > gap) { gap = g; gapStart = commits[i - 1]!.date; }
  }
  if (gap > 90 * DAY) out.push({ date: gapStart, title: 'Longest quiet spell', detail: `${Math.round(gap / DAY)} days with no commits` });

  const last = commits[commits.length - 1]!;
  out.push({ date: last.date, title: 'Latest commit', detail: `${last.author}: ${last.subject}`, hash: last.hash });
  return out.sort((a, b) => a.date - b.date);
}

/** Share of commits per top-level directory per quarter, for the "where did work happen" stream chart. */
export function directoryActivity(commits: Commit[], alive: Set<string>): { names: string[]; months: string[]; series: number[][] } {
  const dirOf = (p: string): string => (p.includes('/') ? p.split('/').slice(0, p.startsWith('packages/') || p.startsWith('apps/') ? 2 : 1).join('/') : '(root)');
  const totals = new Map<string, number>();
  const per = new Map<string, Map<string, number>>();
  const quarter = (t: number): string => { const d = new Date(t); return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`; };
  for (const c of commits) {
    const q = quarter(c.date);
    const dirs = new Set(c.files.filter((f) => isSourceFile(f.path)).map((f) => dirOf(f.path)));
    for (const d of dirs) {
      totals.set(d, (totals.get(d) ?? 0) + 1);
      const m = per.get(q) ?? per.set(q, new Map()).get(q)!;
      m.set(d, (m.get(d) ?? 0) + 1);
    }
  }
  const names = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n]) => n);
  const months = [...per.keys()].sort();
  const series = names.map((n) => months.map((q) => per.get(q)?.get(n) ?? 0));
  void alive;
  return { names, months, series };
}
