import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildGraph, packageName, resolveImport } from '../src/engine/graph.js';
import { parseLog, resolveRename } from '../src/engine/git.js';
import { fileHistories, isFixCommit, timeline } from '../src/engine/history.js';
import { isTestPath, parseSource } from '../src/engine/parse.js';
import { rankHotspots } from '../src/engine/risk.js';
import { parseRepoRef } from '../src/services/ingest.js';

test('parser finds imports, exports, functions and complexity', () => {
  const p = parseSource('a.ts', `
    import x from './x'; import type { Y } from "./y.js"; export * from './z';
    const r = require('./r'); const d = () => import('./d');
    export function f(a: number) { if (a > 1 && a < 5) { return 1 } for (;;) { break } return a ? 2 : 3 }
    export class K { m() { return 1 } }
    export const g = () => 1;`);
  assert.deepEqual(p.imports.sort(), ['./d', './r', './x', './y.js', './z']);
  assert.ok(p.exports.includes('f') && p.exports.includes('K') && p.exports.includes('g'));
  const f = p.functions.find((x) => x.name === 'f')!;
  assert.equal(f.complexity, 5); // 1 + if + && + for + ?:
  assert.ok(p.classes.includes('K'));
});

test('parser handles JSX and syntax errors without throwing', () => {
  assert.ok(parseSource('c.jsx', 'export default () => <div>{a ? 1 : 2}</div>').complexity >= 2);
  assert.doesNotThrow(() => parseSource('bad.js', 'function ((('));
});

test('import resolution: extensions, index files, ESM .js to .ts, aliases', () => {
  const files = new Set(['src/a.ts', 'src/lib/index.ts', 'src/b.tsx', 'index.js', 'app/util.ts']);
  const al = { baseUrl: null, paths: { '@/*': ['src/*'] } };
  assert.equal(resolveImport('src/main.ts', './a.js', files, al), 'src/a.ts');
  assert.equal(resolveImport('src/main.ts', './lib', files, al), 'src/lib/index.ts');
  assert.equal(resolveImport('src/main.ts', './b', files, al), 'src/b.tsx');
  assert.equal(resolveImport('src/x/y.ts', '@/lib', files, al), 'src/lib/index.ts');
  assert.equal(resolveImport('test/t.js', '..', files, al), 'index.js');
  assert.equal(resolveImport('src/main.ts', 'react', files, al), null);
  assert.equal(packageName('@scope/pkg/deep'), '@scope/pkg');
  assert.equal(packageName('node:fs'), 'node:fs');
});

test('graph: cycles, fan-in, blast radius, centrality', () => {
  const mk = (path: string, imports: string[]) => ({ path, loc: 10, complexity: 2, functions: [], classes: [], exports: [], imports });
  const g = buildGraph([mk('a.js', ['./b']), mk('b.js', ['./c']), mk('c.js', ['./a']), mk('core.js', []), mk('u1.js', ['./core']), mk('u2.js', ['./core', './u1'])], { baseUrl: null, paths: {} });
  assert.equal(g.cycles.length, 1);
  assert.deepEqual(g.cycles[0], ['a.js', 'b.js', 'c.js']);
  const core = g.nodes.find((n) => n.id === 'core.js')!;
  assert.equal(core.fanIn, 2);
  assert.equal(core.blastRadius, 2);
  assert.ok(core.centrality > g.nodes.find((n) => n.id === 'u1.js')!.centrality, 'depended-on files outrank their dependents');
  assert.equal(Math.max(...g.nodes.map((n) => n.centrality)), 1);
  assert.ok(g.nodes.find((n) => n.id === 'a.js')!.inCycle);
});

test('git log parsing handles renames, creations and binary files', () => {
  assert.equal(resolveRename('src/{old => new}/x.ts'), 'src/new/x.ts');
  assert.equal(resolveRename('a.ts => b.ts'), 'b.ts');
  assert.equal(resolveRename('{ => lib}/x.ts'), 'lib/x.ts');
  const raw = '\x1eabc\x1fAda\x1fADA@x.io\x1f1700000000\x1ffix: crash\n3\t1\tsrc/a.ts\n-\t-\timg.png\n\n create mode 100644 src/a.ts\n';
  const [c] = parseLog(raw);
  assert.equal(c!.email, 'ada@x.io');
  assert.equal(c!.date, 1700000000000);
  assert.deepEqual(c!.files.map((f) => [f.path, f.added, f.deleted]), [['src/a.ts', 3, 1], ['img.png', 0, 0]]);
  assert.deepEqual(c!.created, ['src/a.ts']);
});

test('fix detection ignores cosmetic fixes', () => {
  assert.ok(isFixCommit('Fix crash when body is empty'));
  assert.ok(isFixCommit('hotfix: null pointer in router'));
  assert.ok(!isFixCommit('fix typo in readme'));
  assert.ok(!isFixCommit('fix lint errors'));
  assert.ok(!isFixCommit('add new feature'));
});

test('file histories: bus factor and recent churn', () => {
  const day = 86_400_000, now = 400 * day;
  const c = (author: string, d: number, path: string, n: number) => ({ hash: `${author}${d}`, author, email: author, date: d * day, subject: 'x', files: [{ path, added: n, deleted: 0 }], created: [], removed: [] });
  const h = fileHistories([c('a', 1, 'f.ts', 90), c('a', 2, 'f.ts', 90), c('b', 399, 'f.ts', 10)], new Set(['f.ts']), now)[0]!;
  assert.equal(h.commits, 3);
  assert.equal(h.recentCommits, 1);
  assert.equal(h.busFactor, 1);
  assert.equal(h.authors, 2);
});

test('timeline fills quiet months', () => {
  const c = (iso: string) => ({ hash: iso, author: 'a', email: 'a', date: Date.parse(iso), subject: 's', files: [{ path: 'a.ts', added: 5, deleted: 1 }], created: [], removed: [] });
  const t = timeline([c('2024-01-10'), c('2024-04-10')]);
  assert.deepEqual(t.map((p) => p.month), ['2024-01', '2024-02', '2024-03', '2024-04']);
  assert.equal(t[1]!.commits, 0);
});

test('hotspots: busy, complex, central files rank first; tests excluded', () => {
  const nodes = ['core.ts', 'util.ts', 'leaf1.ts', 'leaf2.ts', 'leaf3.ts', 'leaf4.ts', 'test/core.test.ts'].map((id, i) => ({
    id, loc: 100, complexity: id === 'core.ts' ? 90 : 5 + i, fanIn: 0, fanOut: 0, centrality: id === 'core.ts' ? 1 : 0.1, blastRadius: id === 'core.ts' ? 20 : 1, inCycle: false,
  }));
  const hist = nodes.map((n) => ({ path: n.id, commits: n.id === 'core.ts' ? 80 : 3, recentCommits: 5, added: 1, deleted: 1, churn: 2, authors: 1, topAuthor: 'a', topAuthorShare: 1, busFactor: 1, firstChange: 0, lastChange: 0, fixCommits: 4 }));
  const r = rankHotspots({ nodes, edges: [], cycles: [], external: [], unresolved: 0 }, hist);
  assert.equal(r[0]!.path, 'core.ts');
  assert.ok(r[0]!.score > 80 && r[0]!.level === 'critical');
  assert.ok(!r.some((h) => h.path.startsWith('test/')));
  assert.ok(isTestPath('src/a.test.ts') && isTestPath('examples/x.js') && !isTestPath('src/contest.ts'));
});

test('repository references are strictly validated', () => {
  assert.equal(parseRepoRef('https://github.com/expressjs/express')?.url, 'https://github.com/expressjs/express.git');
  assert.equal(parseRepoRef('expressjs/express.git')?.repo, 'express');
  assert.equal(parseRepoRef('https://github.com/a/b/tree/main/src')?.repo, 'b');
  for (const bad of ['https://evil.com/a/b', 'http://github.com/a/b', 'a/b;rm -rf /', '--upload-pack=x/y', 'git@github.com:a/b', 'https://github.com/a/../b', 'a/b c', 'file:///etc/passwd']) assert.equal(parseRepoRef(bad), null, bad);
});
