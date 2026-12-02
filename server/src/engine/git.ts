import { execFile } from 'node:child_process';
import type { Commit } from './types.js';

export interface GitOptions {
  cwd?: string;
  timeoutMs?: number;
  /** Extra environment for the child only (e.g. credentials). Never logged. */
  env?: Record<string, string>;
  maxBuffer?: number;
}

/** Runs git without a shell. Hooks, fsmonitor and prompts are disabled because repos are untrusted. */
export function git(args: string[], opts: GitOptions = {}): Promise<string> {
  const safe = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'protocol.file.allow=never'];
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      [...safe, ...args],
      {
        cwd: opts.cwd,
        timeout: opts.timeoutMs ?? 120_000,
        maxBuffer: opts.maxBuffer ?? 256 * 1024 * 1024,
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '/tmp', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...opts.env },
      },
      (err, stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message).split('\n').slice(0, 3).join(' ').trim();
          reject(new Error(redact(msg)));
        } else resolve(stdout);
      },
    );
  });
}

function redact(s: string): string {
  return s.replace(/(x-access-token:)[^@\s]+/gi, '$1***').replace(/Authorization: [^\s]+ [^\s]+/gi, 'Authorization: ***');
}

export async function cloneRepo(url: string, dir: string, token?: string): Promise<void> {
  const env: Record<string, string> = {};
  if (token) {
    // Passed through the environment so it never appears in the process list or the remote URL.
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
    env.GIT_CONFIG_COUNT = '1';
    env.GIT_CONFIG_KEY_0 = 'http.extraheader';
    env.GIT_CONFIG_VALUE_0 = `Authorization: Basic ${basic}`;
  }
  await git(
    // A full (non-partial) clone on purpose: blame and diff then never need the network, so the
    // token is only ever used by this one command and is not stored in the repo config.
    ['-c', 'core.symlinks=false', 'clone', '--quiet', '--no-tags', '--single-branch', url, dir],
    { timeoutMs: 240_000, env },
  );
}

export async function headSha(dir: string): Promise<string> {
  return (await git(['rev-parse', 'HEAD'], { cwd: dir })).trim();
}

export async function listFiles(dir: string): Promise<string[]> {
  const out = await git(['ls-files', '-z'], { cwd: dir });
  return out.split('\0').filter(Boolean);
}

const RS = '\x1e';
const US = '\x1f';

/** Expands git's compact rename syntax ("src/{a => b}/x.ts", "a.ts => b.ts") to the new path. */
export function resolveRename(p: string): string {
  const brace = p.match(/^(.*)\{(.*) => (.*)\}(.*)$/);
  if (brace) return (brace[1]! + brace[3]! + brace[4]!).replace(/\/\//g, '/');
  const plain = p.split(' => ');
  return plain.length === 2 ? plain[1]! : p;
}

export function parseLog(raw: string): Commit[] {
  const commits: Commit[] = [];
  for (const block of raw.split(RS)) {
    if (!block.trim()) continue;
    const lines = block.split('\n');
    const head = lines.shift()!;
    const [hash, author, email, at, ...subj] = head.split(US);
    if (!hash || !at) continue;
    const c: Commit = {
      hash,
      author: author ?? 'unknown',
      email: (email ?? '').toLowerCase(),
      date: Number(at) * 1000,
      subject: subj.join(US),
      files: [],
      created: [],
      removed: [],
    };
    for (const line of lines) {
      if (!line) continue;
      const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
      if (m) {
        c.files.push({ path: resolveRename(m[3]!), added: m[1] === '-' ? 0 : Number(m[1]), deleted: m[2] === '-' ? 0 : Number(m[2]) });
        continue;
      }
      const s = line.match(/^ (create|delete) mode \d+ (.+)$/);
      if (s) (s[1] === 'create' ? c.created : c.removed).push(s[2]!);
    }
    commits.push(c);
  }
  return commits;
}

/** Oldest-first commit list with per-file line counts, creations and deletions. */
export async function readHistory(dir: string, maxCommits: number): Promise<{ commits: Commit[]; total: number }> {
  const total = Number((await git(['rev-list', '--count', '--no-merges', 'HEAD'], { cwd: dir })).trim()) || 0;
  const raw = await git(
    ['log', '--no-merges', '-M', `--max-count=${maxCommits}`, '--date=unix', `--pretty=format:${RS}%H${US}%an${US}%ae${US}%at${US}%s`, '--numstat', '--summary'],
    { cwd: dir, timeoutMs: 240_000 },
  );
  // Topological order is not date order for imported or rebased history, so sort explicitly.
  return { commits: parseLog(raw).sort((a, b) => a.date - b.date), total };
}

export interface Hunk {
  oldStart: number;
  oldCount: number;
}

/** Old-side line ranges removed or changed by a commit in one file. */
export async function removedHunks(dir: string, hash: string, file: string): Promise<Hunk[]> {
  const out = await git(['diff', '-U0', '--no-color', '--no-renames', `${hash}^`, hash, '--', file], { cwd: dir, timeoutMs: 60_000 });
  const hunks: Hunk[] = [];
  for (const m of out.matchAll(/^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/gm)) {
    const oldCount = m[2] === undefined ? 1 : Number(m[2]);
    if (oldCount > 0) hunks.push({ oldStart: Number(m[1]), oldCount });
  }
  return hunks;
}

/** Counts, per commit, how many of the given lines were last written by it (as of `rev`). */
export async function blameRange(dir: string, rev: string, file: string, start: number, count: number): Promise<Map<string, number>> {
  const out = await git(
    ['blame', '--line-porcelain', '-w', '-M', '-L', `${start},${start + count - 1}`, rev, '--', file],
    { cwd: dir, timeoutMs: 60_000 },
  );
  const tally = new Map<string, number>();
  for (const m of out.matchAll(/^([0-9a-f]{40}) \d+ \d+/gm)) tally.set(m[1]!, (tally.get(m[1]!) ?? 0) + 1);
  return tally;
}
