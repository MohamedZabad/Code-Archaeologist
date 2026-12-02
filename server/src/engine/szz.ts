import { blameRange, git, removedHunks } from './git.js';
import { isFixCommit } from './history.js';
import { isSourceFile, isTestPath } from './parse.js';
import type { BugAnalysis, Commit, ProgressFn, Suspect } from './types.js';

const DAY = 86_400_000;
const MAX_FIXES = 100;
const MAX_FILES_PER_FIX = 6;
const MAX_LINES_PER_FILE = 300;
const TIME_BUDGET_MS = 90_000;

async function pool<T>(items: T[], size: number, run: (item: T) => Promise<void>, stop: () => boolean): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length && !stop()) await run(items[next++]!);
    }),
  );
}

/**
 * A simplified SZZ: for each bug-fix commit, find the lines it removed or changed, blame them in the parent
 * commit, and treat the commits that last wrote those lines as suspects. It is an estimate, not proof.
 */
export async function findBugIntroducingChanges(dir: string, commits: Commit[], progress: ProgressFn): Promise<BugAnalysis> {
  const byHash = new Map(commits.map((c) => [c.hash, c]));
  const massCommits = new Set(commits.filter((c) => c.files.length > 60).map((c) => c.hash));

  const allFixes = commits.filter((c) => isFixCommit(c.subject) && c.files.some((f) => isSourceFile(f.path)) && c.files.length <= 25);
  const fixes = allFixes.slice(-MAX_FIXES);

  type Agg = { fixes: Map<string, Commit>; lines: number; days: number[]; files: Set<string> };
  const agg = new Map<string, Agg>();
  const started = Date.now();
  let done = 0;

  await pool(
    fixes,
    4,
    async (fix) => {
      try {
        const files = fix.files.filter((f) => isSourceFile(f.path) && !isTestPath(f.path) && f.deleted > 0).slice(0, MAX_FILES_PER_FIX);
        for (const f of files) {
          const hunks = await removedHunks(dir, fix.hash, f.path);
          const tally = new Map<string, number>();
          let budget = MAX_LINES_PER_FILE;
          for (const h of hunks) {
            if (budget <= 0) break;
            const count = Math.min(h.oldCount, budget);
            budget -= count;
            for (const [hash, n] of await blameRange(dir, `${fix.hash}^`, f.path, h.oldStart, count)) tally.set(hash, (tally.get(hash) ?? 0) + n);
          }
          const total = [...tally.values()].reduce((a, b) => a + b, 0);
          for (const [hash, n] of tally) {
            if (hash === fix.hash || massCommits.has(hash)) continue;
            // Ignore commits that account for only a sliver of what the fix touched.
            if (n / total < 0.2 && n < 5) continue;
            const origin = byHash.get(hash);
            if (!origin || origin.date >= fix.date) continue;
            const a: Agg = agg.get(hash) ?? { fixes: new Map(), lines: 0, days: [], files: new Set() };
            if (!a.fixes.has(fix.hash)) a.days.push((fix.date - origin.date) / DAY);
            a.fixes.set(fix.hash, fix);
            a.lines += n;
            a.files.add(f.path);
            agg.set(hash, a);
          }
        }
      } catch {
        // Root commits and unreadable paths have no parent to blame; skip them.
      } finally {
        done++;
        if (done % 5 === 0 || done === fixes.length) progress('Tracing bugs back to the changes that caused them', 70 + Math.round((done / Math.max(1, fixes.length)) * 22));
      }
    },
    () => Date.now() - started > TIME_BUDGET_MS,
  );

  const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)]! : 0; };

  const suspects: Suspect[] = [...agg]
    .map(([hash, a]) => {
      const c = byHash.get(hash)!;
      const n = a.fixes.size;
      return {
        hash, author: c.author, date: c.date, subject: c.subject, fixes: n, lines: a.lines,
        medianDaysToFix: Math.round(median(a.days)),
        files: [...a.files].slice(0, 6),
        confidence: (n >= 3 ? 'high' : n === 2 ? 'medium' : 'low') as Suspect['confidence'],
        fixCommits: [...a.fixes.values()].slice(0, 5).map((f) => ({ hash: f.hash, subject: f.subject, date: f.date })),
      };
    })
    .sort((a, b) => b.fixes - a.fixes || b.lines - a.lines)
    .slice(0, 15);

  const timedOut = Date.now() - started > TIME_BUDGET_MS;
  return {
    fixCommitsFound: allFixes.length,
    fixCommitsAnalysed: Math.min(done, fixes.length),
    suspects,
    note:
      'Estimated by finding commits whose message looks like a bug fix, taking the lines each fix removed, and using git blame to see which earlier commit wrote them. ' +
      'Commit messages are a rough signal and blame cannot see intent, so treat the list as places to look, not verdicts.' +
      (allFixes.length > fixes.length ? ` Only the ${fixes.length} most recent fixes were traced.` : '') +
      (timedOut ? ' The time limit was reached before every fix was traced.' : ''),
  };
}

export async function commitExists(dir: string, hash: string): Promise<boolean> {
  try { await git(['cat-file', '-e', `${hash}^{commit}`], { cwd: dir }); return true; } catch { return false; }
}
