import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import posix from 'node:path/posix';
import ts from 'typescript';
import { buildGraph, type Aliases } from './graph.js';
import { listFiles, readHistory } from './git.js';
import { coChanges, contributors, directoryActivity, fileHistories, milestones, timeline } from './history.js';
import { isIgnoredPath, isSourceFile, parseSource } from './parse.js';
import { rankHotspots } from './risk.js';
import { findBugIntroducingChanges } from './szz.js';
import type { Capabilities, ParsedFile, ProgressFn, Report, RepoMeta } from './types.js';

const DAY = 86_400_000;
const MAX_FILES = 4000;
const MAX_FILE_BYTES = 1_000_000;

export interface AnalyzeOptions {
  dir: string;
  mode: 'git' | 'files';
  meta: RepoMeta;
  /** Relative paths to analyse when mode is "files" (a ZIP has no git index). */
  fileList?: string[];
  maxCommits?: number;
  progress?: ProgressFn;
}

const NO_HISTORY_MISSING = [
  'Evolution timeline: a ZIP has no commit history, so there is nothing to plot over time.',
  'Contributors and ownership: authors come from commits, which a ZIP does not include.',
  'Change frequency and bug-fix counts: both need history, so hotspots are ranked on structure only (complexity and how many files depend on a file).',
  'Files untouched for months: without dates there is no way to tell what is dormant.',
  'Bug-introducing changes: tracing a bug to the commit behind it needs git blame.',
  'Hidden coupling: finding files that change together needs history.',
];

async function readAliases(dir: string, files: string[]): Promise<Aliases> {
  const aliases: Aliases = { baseUrl: null, paths: {} };
  const configs = files.filter((f) => /(^|\/)tsconfig(\.base)?\.json$/.test(f) && f.split('/').length <= 3).slice(0, 8);
  for (const rel of configs) {
    try {
      const raw = await readFile(path.join(dir, rel), 'utf8');
      const parsed = ts.parseConfigFileTextToJson(rel, raw).config as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } } | undefined;
      const opts = parsed?.compilerOptions;
      if (!opts) continue;
      const base = posix.dirname(rel) === '.' ? '' : posix.dirname(rel);
      if (opts.baseUrl && aliases.baseUrl === null) aliases.baseUrl = posix.normalize(posix.join(base, opts.baseUrl)).replace(/^\.$/, '');
      for (const [k, v] of Object.entries(opts.paths ?? {})) {
        const root = opts.baseUrl ? posix.join(base, opts.baseUrl) : base;
        aliases.paths[k] = v.map((t) => posix.normalize(posix.join(root, t)));
      }
    } catch { /* an unreadable tsconfig only costs alias resolution */ }
  }
  return aliases;
}

export async function analyze(opts: AnalyzeOptions): Promise<Omit<Report, 'id' | 'generatedAt'>> {
  const progress = opts.progress ?? (() => {});
  const { dir, meta } = opts;

  progress('Listing files', 5);
  const all = opts.mode === 'git' ? await listFiles(dir) : opts.fileList ?? [];
  const sources = all.filter((f) => isSourceFile(f) && !isIgnoredPath(f)).slice(0, MAX_FILES);
  if (!sources.length) throw new Error('No JavaScript or TypeScript files were found in this repository.');

  progress('Reading code', 12);
  const parsed: ParsedFile[] = [];
  for (const rel of sources) {
    try {
      const abs = path.join(dir, rel);
      const st = await lstat(abs);
      if (!st.isFile() || st.size > MAX_FILE_BYTES) continue;
      parsed.push(parseSource(rel, await readFile(abs, 'utf8')));
    } catch { /* unreadable or odd file: skip */ }
  }
  if (!parsed.length) throw new Error('None of the source files could be read.');

  progress('Mapping dependencies', 30);
  const aliases = await readAliases(dir, all);
  const graph = buildGraph(parsed, aliases);
  const importPairs = new Set(graph.edges.map((e) => `${e.from}\0${e.to}`));
  const alive = new Set(parsed.map((p) => p.path));
  const loc = parsed.reduce((s, p) => s + p.loc, 0);

  const base = { id: '', generatedAt: 0 };
  let capabilities: Capabilities = { history: false, missing: NO_HISTORY_MISSING };
  let historyOut: Report['history'] = null;
  let bugs: Report['bugs'] = null;
  let commitCount: number | null = null;
  let contributorCount: number | null = null;
  let first: number | null = null;
  let last: number | null = null;
  let analysed: number | null = null;
  let truncated = false;
  let dormantOut: NonNullable<Report['history']>['dormant'] = [];
  let hist = null as ReturnType<typeof fileHistories> | null;

  if (opts.mode === 'git') {
    progress('Reading commit history', 40);
    const { commits, total } = await readHistory(dir, opts.maxCommits ?? 5000);
    if (!commits.length) throw new Error('This repository has no commits to analyse.');
    capabilities = { history: true, missing: [] };
    commitCount = total; analysed = commits.length; truncated = total > commits.length;
    first = commits[0]!.date; last = commits[commits.length - 1]!.date;

    progress('Analysing change patterns', 55);
    hist = fileHistories(commits, alive, last);
    const perFile = new Map(hist.map((h) => [h.path, h.commits]));
    const people = contributors(commits, alive);
    contributorCount = new Set(commits.map((c) => c.email || c.author)).size;
    const points = timeline(commits);
    // Created/removed counts only cover the commits we read, so anchor the final point to the files that exist now.
    const drift = parsed.length - (points[points.length - 1]?.filesAlive ?? 0);
    for (const p of points) p.filesAlive = Math.max(0, p.filesAlive + drift);
    const dormantCut = last - 180 * DAY;
    const dependents = new Map(graph.nodes.map((n) => [n.id, n.blastRadius]));
    const locOf = new Map(parsed.map((p) => [p.path, p.loc]));
    dormantOut = hist
      .filter((h) => h.lastChange < dormantCut)
      .map((h) => ({ path: h.path, lastChange: h.lastChange, daysIdle: Math.round((last! - h.lastChange) / DAY), loc: locOf.get(h.path) ?? 0, dependents: dependents.get(h.path) ?? 0 }))
      .sort((a, b) => b.dependents - a.dependents || b.daysIdle - a.daysIdle)
      .slice(0, 40);
    historyOut = {
      files: [...hist].sort((a, b) => b.commits - a.commits).slice(0, 60),
      coChanges: coChanges(commits, alive, importPairs, perFile),
      dormant: dormantOut,
      contributors: people,
      timeline: points,
      milestones: milestones(commits, points, truncated),
      directories: directoryActivity(commits, alive),
    };

    progress('Tracing bugs back to the changes that caused them', 70);
    try { bugs = await findBugIntroducingChanges(dir, commits, progress); } catch { bugs = null; }
  }

  progress('Ranking risk', 95);
  const hotspots = rankHotspots(graph, hist);
  const recs: Report['recommendations'] = [];
  const top = hotspots.filter((h) => h.level === 'critical' || h.level === 'high').slice(0, 5);
  if (top.length) recs.push({ priority: 'high', title: 'Make the riskiest files safer before changing them', detail: 'These score highest on how often they change, how complex they are, and how many files rely on them. Add tests around their behaviour first, then split them up.', files: top.map((h) => h.path) });
  if (graph.cycles.length) recs.push({ priority: 'medium', title: `Break ${graph.cycles.length} circular import${graph.cycles.length === 1 ? '' : 's'}`, detail: 'Files in a cycle cannot be understood or tested on their own. Moving the shared piece into its own module usually breaks the loop.', files: graph.cycles[0]!.slice(0, 6) });
  const hidden = historyOut?.coChanges.filter((c) => !c.hasImport).slice(0, 4) ?? [];
  if (hidden.length) recs.push({ priority: 'medium', title: 'Hidden coupling between files that do not import each other', detail: 'These files nearly always change in the same commit, yet neither imports the other. Something connects them (a shared format, a copied constant, a naming convention) that is not written down in code.', files: hidden.flatMap((c) => [c.a, c.b]).slice(0, 6) });
  const loadBearing = dormantOut.filter((d) => d.dependents >= 10).slice(0, 5);
  if (loadBearing.length) recs.push({ priority: 'medium', title: 'Untouched but depended on', detail: 'Nobody has changed these for six months or more, yet many files depend on them. They are stable, or nobody dares touch them. Check which before the next change lands.', files: loadBearing.map((d) => d.path) });
  const solo = hotspots.filter((h) => h.busFactor === 1 && h.commits >= 8 && h.score >= 40).slice(0, 5);
  if (solo.length) recs.push({ priority: 'medium', title: 'Knowledge sits with one person', detail: 'One author wrote most of the changes to these busy files. Pairing or reviewing there spreads that knowledge.', files: solo.map((h) => h.path) });
  const sus = bugs?.suspects.filter((s) => s.confidence !== 'low').slice(0, 3) ?? [];
  if (sus.length) recs.push({ priority: 'low', title: 'Revisit the changes that most often needed a later fix', detail: `Several bug fixes trace back to these commits: ${sus.map((s) => s.hash.slice(0, 7)).join(', ')}. Their files are worth a second look.`, files: [...new Set(sus.flatMap((s) => s.files))].slice(0, 6) });

  const headline: string[] = [];
  headline.push(`${parsed.length.toLocaleString()} JavaScript and TypeScript files, about ${loc.toLocaleString()} lines of code.`);
  if (historyOut && first && last) headline.push(`${commitCount!.toLocaleString()} commits by ${contributorCount} ${contributorCount === 1 ? 'person' : 'people'} over ${Math.max(1, Math.round((last - first) / (30 * DAY)))} months.`);
  if (hotspots[0]) headline.push(`Riskiest file: ${hotspots[0].path} (score ${hotspots[0].score}).`);
  if (graph.cycles.length) headline.push(`${graph.cycles.length} circular import group${graph.cycles.length === 1 ? '' : 's'}.`);
  if (!capabilities.history) headline.push('No history available for ZIP uploads, so results cover structure only.');

  return {
    ...base,
    meta,
    capabilities,
    summary: {
      files: parsed.length, loc, commits: commitCount, contributors: contributorCount, firstCommit: first, lastCommit: last,
      commitsAnalysed: analysed, truncated, cycles: graph.cycles.length,
      dormantFiles: hist ? hist.filter((h) => last! - h.lastChange > 180 * DAY).length : null,
      busFactorOneFiles: hist ? hist.filter((h) => h.busFactor === 1 && h.commits >= 8).length : null,
      headline,
    },
    hotspots: hotspots.slice(0, 100),
    graph,
    history: historyOut,
    bugs,
    recommendations: recs,
  };
}
