import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyze } from './engine/analyze.js';
import { cloneRepo } from './engine/git.js';

const [target, max] = process.argv.slice(2);
if (!target) { console.error('usage: npm run analyze -w server -- <path-or-https-url> [maxCommits]'); process.exit(1); }
const t0 = Date.now();
let dir = target, cleanup = false;
if (/^https:\/\//.test(target)) {
  dir = await mkdtemp(path.join(os.tmpdir(), 'ca-'));
  cleanup = true;
  await cloneRepo(target, dir);
}
try {
  const r = await analyze({ dir, mode: 'git', meta: { name: path.basename(target), source: 'url' }, maxCommits: max ? Number(max) : undefined, progress: (s, p) => console.error(`[${p}%] ${s}`) });
  console.log(JSON.stringify(r));
  console.error(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
} finally { if (cleanup) await rm(dir, { recursive: true, force: true }); }
