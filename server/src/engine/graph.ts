import path from 'node:path/posix';
import type { DependencyGraph, GraphEdge, GraphNode, ParsedFile } from './types.js';

export interface Aliases {
  baseUrl: string | null;
  paths: Record<string, string[]>;
}

const EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'];
const SWAP: Record<string, string[]> = {
  '.js': ['.ts', '.tsx', '.jsx'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
};

function candidates(base: string): string[] {
  const out = [base];
  const ext = path.extname(base);
  for (const swap of SWAP[ext] ?? []) out.push(base.slice(0, -ext.length) + swap);
  for (const e of EXTS) out.push(base + e);
  const dirBase = base === '.' || base === '' ? '' : `${base}/`;
  for (const e of EXTS) out.push(`${dirBase}index${e}`);
  return out;
}

function fromAlias(spec: string, aliases: Aliases): string[] {
  const bases: string[] = [];
  for (const [pattern, targets] of Object.entries(aliases.paths)) {
    const star = pattern.indexOf('*');
    if (star === -1 ? spec === pattern : spec.startsWith(pattern.slice(0, star)) && spec.endsWith(pattern.slice(star + 1))) {
      const mid = star === -1 ? '' : spec.slice(star, spec.length - (pattern.length - star - 1));
      for (const t of targets) bases.push(t.replace('*', mid));
    }
  }
  if (aliases.baseUrl !== null) bases.push(path.join(aliases.baseUrl, spec));
  return bases;
}

function matchesPaths(spec: string, aliases: Aliases): boolean {
  return Object.keys(aliases.paths).some((pattern) => {
    const star = pattern.indexOf('*');
    return star === -1 ? spec === pattern : spec.startsWith(pattern.slice(0, star)) && spec.endsWith(pattern.slice(star + 1));
  });
}

export function resolveImport(from: string, spec: string, files: Set<string>, aliases: Aliases): string | null {
  const bases = spec.startsWith('.') ? [path.join(path.dirname(from), spec)] : fromAlias(spec, aliases);
  for (const b of bases) {
    const norm = path.normalize(b).replace(/^\.\//, '').replace(/\/$/, '');
    for (const c of candidates(norm)) if (files.has(c)) return c;
  }
  return null;
}

export function packageName(spec: string): string | null {
  if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('#')) return null;
  const clean = spec.replace(/^node:/, '');
  if (spec.startsWith('node:')) return `node:${clean.split('/')[0]}`;
  const parts = clean.split('/');
  return clean.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!;
}

function pageRank(ids: string[], out: Map<string, string[]>): Map<string, number> {
  const n = ids.length;
  const rank = new Map(ids.map((id) => [id, 1 / n]));
  const d = 0.85;
  for (let i = 0; i < 60; i++) {
    const next = new Map(ids.map((id) => [id, (1 - d) / n]));
    let dangling = 0;
    for (const id of ids) {
      const targets = out.get(id) ?? [];
      const r = rank.get(id)!;
      if (targets.length === 0) dangling += r;
      else for (const t of targets) next.set(t, next.get(t)! + (d * r) / targets.length);
    }
    const share = (d * dangling) / n;
    let delta = 0;
    for (const id of ids) {
      const v = next.get(id)! + share;
      delta += Math.abs(v - rank.get(id)!);
      next.set(id, v);
    }
    for (const [k, v] of next) rank.set(k, v);
    if (delta < 1e-9) break;
  }
  return rank;
}

/** Iterative Tarjan, so deep import chains cannot overflow the call stack. */
function stronglyConnected(ids: string[], out: Map<string, string[]>): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result: string[][] = [];

  for (const root of ids) {
    if (index.has(root)) continue;
    const work: { v: string; i: number }[] = [{ v: root, i: 0 }];
    index.set(root, counter); low.set(root, counter); counter++;
    stack.push(root); onStack.add(root);
    while (work.length) {
      const frame = work[work.length - 1]!;
      const succ = out.get(frame.v) ?? [];
      if (frame.i < succ.length) {
        const w = succ[frame.i++]!;
        if (!index.has(w)) {
          index.set(w, counter); low.set(w, counter); counter++;
          stack.push(w); onStack.add(w);
          work.push({ v: w, i: 0 });
        } else if (onStack.has(w)) low.set(frame.v, Math.min(low.get(frame.v)!, index.get(w)!));
      } else {
        work.pop();
        const parent = work[work.length - 1];
        if (parent) low.set(parent.v, Math.min(low.get(parent.v)!, low.get(frame.v)!));
        if (low.get(frame.v) === index.get(frame.v)) {
          const comp: string[] = [];
          let w: string;
          do { w = stack.pop()!; onStack.delete(w); comp.push(w); } while (w !== frame.v);
          if (comp.length > 1) result.push(comp.sort());
        }
      }
    }
  }
  return result.sort((a, b) => b.length - a.length);
}

export function buildGraph(parsed: ParsedFile[], aliases: Aliases): DependencyGraph {
  const files = new Set(parsed.map((p) => p.path));
  const edgeSet = new Set<string>();
  const edges: GraphEdge[] = [];
  const external = new Map<string, Set<string>>();
  let unresolved = 0;

  for (const f of parsed) {
    for (const spec of f.imports) {
      const hit = resolveImport(f.path, spec, files, aliases);
      if (hit) {
        if (hit === f.path) continue;
        const key = `${f.path}\0${hit}`;
        if (!edgeSet.has(key)) { edgeSet.add(key); edges.push({ from: f.path, to: hit }); }
        continue;
      }
      const pkg = packageName(spec);
      if (pkg && !matchesPaths(spec, aliases)) {
        (external.get(pkg) ?? external.set(pkg, new Set()).get(pkg)!).add(f.path);
      } else unresolved++;
    }
  }

  const ids = parsed.map((p) => p.path);
  const out = new Map<string, string[]>(ids.map((i) => [i, []]));
  const rev = new Map<string, string[]>(ids.map((i) => [i, []]));
  for (const e of edges) { out.get(e.from)!.push(e.to); rev.get(e.to)!.push(e.from); }

  const rank = ids.length ? pageRank(ids, out) : new Map<string, number>();
  const maxRank = Math.max(...rank.values(), 1e-12);
  const cycles = stronglyConnected(ids, out);
  const cyclic = new Set(cycles.flat());

  const blast = (start: string): number => {
    const seen = new Set<string>([start]);
    const queue = [start];
    while (queue.length) {
      const v = queue.pop()!;
      for (const w of rev.get(v)!) if (!seen.has(w)) { seen.add(w); queue.push(w); }
    }
    return seen.size - 1;
  };

  const nodes: GraphNode[] = parsed.map((p) => ({
    id: p.path,
    loc: p.loc,
    complexity: p.complexity,
    fanIn: rev.get(p.path)!.length,
    fanOut: out.get(p.path)!.length,
    centrality: +(((rank.get(p.path) ?? 0) / maxRank)).toFixed(4),
    blastRadius: blast(p.path),
    inCycle: cyclic.has(p.path),
  }));

  return {
    nodes,
    edges,
    cycles,
    external: [...external].map(([name, set]) => ({ name, usedBy: set.size })).sort((a, b) => b.usedBy - a.usedBy).slice(0, 40),
    unresolved,
  };
}
