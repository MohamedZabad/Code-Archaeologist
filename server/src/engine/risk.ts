import { isTestPath } from './parse.js';
import type { DependencyGraph, FileHistory, Hotspot } from './types.js';

/** Fraction of values strictly below x, 0..1. Percentiles keep one huge outlier from flattening everyone else. */
function percentiles(values: number[]): (x: number) => number {
  const sorted = [...values].sort((a, b) => a - b);
  return (x) => {
    if (sorted.length <= 1) return 0;
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid]! < x) lo = mid + 1; else hi = mid; }
    return lo / (sorted.length - 1);
  };
}

function level(score: number): Hotspot['level'] {
  return score >= 75 ? 'critical' : score >= 55 ? 'high' : score >= 35 ? 'medium' : 'low';
}

function advise(h: Pick<Hotspot, 'complexity' | 'centrality' | 'commits' | 'busFactor' | 'fixCommits' | 'blastRadius' | 'loc'>, cyc: boolean): string {
  const steps: string[] = [];
  if (h.complexity > 80 || h.loc > 600) steps.push('split it into smaller modules so each change touches less code');
  if (h.blastRadius >= 10) steps.push('add tests around its public behaviour before changing it, since many files depend on it');
  if (h.fixCommits >= 3) steps.push('read its past fixes first; the same area keeps breaking');
  if (h.busFactor === 1) steps.push('have a second person review or pair on changes, because only one person knows it well');
  if (cyc) steps.push('break the import cycle it is part of');
  if (!steps.length) steps.push('keep an eye on it; it is not alarming yet');
  const s = steps.join('; ');
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}

export function rankHotspots(graph: DependencyGraph, history: FileHistory[] | null): Hotspot[] {
  const hist = new Map((history ?? []).map((h) => [h.path, h]));
  // Tests, examples and fixtures are ranked out: changing them is rarely what makes a codebase dangerous.
  const prod = graph.nodes.filter((n) => !isTestPath(n.id));
  const pool = prod.length >= 5 ? prod : graph.nodes;
  const complexityP = percentiles(pool.map((n) => n.complexity));
  const centralityP = percentiles(pool.map((n) => n.blastRadius + n.centrality));
  const changeP = percentiles(pool.map((n) => { const h = hist.get(n.id); return h ? h.commits + h.recentCommits : 0; }));

  const hotspots = pool.map((n): Hotspot => {
    const h = hist.get(n.id);
    const pc = complexityP(n.complexity);
    const pg = centralityP(n.blastRadius + n.centrality);
    const pch = h ? changeP(h.commits + h.recentCommits) : 0;

    // Without history we can only rate structure, so that case uses two factors and is scaled down.
    const score = history
      ? 100 * Math.pow(Math.max(pch, 0.02), 0.4) * Math.pow(Math.max(pc, 0.02), 0.3) * Math.pow(Math.max(pg, 0.02), 0.3)
      : 80 * Math.pow(Math.max(pc, 0.02), 0.5) * Math.pow(Math.max(pg, 0.02), 0.5);

    const reasons: string[] = [];
    if (h && pch >= 0.85) reasons.push(`changed ${h.commits} times (${h.recentCommits} in the last 90 days)`);
    if (pc >= 0.85) reasons.push(`complexity ${n.complexity}, more complex than ${Math.min(99, Math.floor(pc * 100))}% of files`);
    if (n.blastRadius >= 5 && pg >= 0.8) reasons.push(`${n.blastRadius} files depend on it directly or indirectly`);
    if (h && h.fixCommits >= 3) reasons.push(`${h.fixCommits} bug-fix commits touched it`);
    if (h && h.busFactor === 1 && h.commits >= 8) reasons.push(`${Math.round(h.topAuthorShare * 100)}% of changes are by ${h.topAuthor}`);
    if (n.inCycle) reasons.push('part of a circular import');

    const base = { complexity: n.complexity, centrality: n.centrality, blastRadius: n.blastRadius, commits: h?.commits ?? 0, busFactor: h?.busFactor ?? null, fixCommits: h?.fixCommits ?? 0, loc: n.loc };
    return {
      path: n.id, score: Math.round(score), level: level(score), recentCommits: h?.recentCommits ?? 0,
      ...base, reasons, advice: advise(base, n.inCycle),
    };
  });

  return hotspots.sort((a, b) => b.score - a.score);
}
