import { Fragment, useMemo, useState } from 'react';
import { num } from '../format';
import type { Hotspot, Report } from '../types';
import { Hint, Level, LEVEL_COLOR, Path, Tip } from './ui';

type Sort = 'score' | 'commits' | 'complexity' | 'blastRadius';

function Scatter({ items, history, onPick, picked }: { items: Hotspot[]; history: boolean; onPick: (p: string) => void; picked: string | null }) {
  const W = 720, H = 340, L = 54, B = 44, T = 14, Rr = 16;
  const xs = (h: Hotspot) => (history ? h.commits : h.blastRadius);
  const maxX = Math.max(1, ...items.map(xs)), maxY = Math.max(1, ...items.map((h) => h.complexity));
  const sx = (v: number) => L + (Math.sqrt(v) / Math.sqrt(maxX)) * (W - L - Rr);
  const sy = (v: number) => H - B - (Math.sqrt(v) / Math.sqrt(maxY)) * (H - B - T);
  const maxB = Math.max(1, ...items.map((h) => h.blastRadius));
  const rad = (h: Hotspot) => 3 + Math.sqrt(h.blastRadius / maxB) * 11;
  const label = items.slice(0, 6).map((h) => h.path);
  const xt = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * f * maxX)), yt = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * f * maxY));
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Scatter plot of ${items.length} files. Horizontal: ${history ? 'number of changes' : 'files that depend on it'}. Vertical: complexity. The table below lists the same files.`}>
        {yt.map((v) => <g key={`y${v}`}><line x1={L} x2={W - Rr} y1={sy(v)} y2={sy(v)} className="grid" /><text x={L - 8} y={sy(v) + 4} textAnchor="end" className="tick">{v}</text></g>)}
        {xt.map((v) => <g key={`x${v}`}><text x={sx(v)} y={H - B + 18} textAnchor="middle" className="tick">{v}</text></g>)}
        <text x={(L + W) / 2} y={H - 6} textAnchor="middle" className="axis">{history ? 'Times changed' : 'Files that depend on it'}</text>
        <text transform={`translate(14 ${(T + H - B) / 2}) rotate(-90)`} textAnchor="middle" className="axis">Complexity</text>
        {[...items].reverse().map((h) => (
          <circle key={h.path} cx={sx(xs(h))} cy={sy(h.complexity)} r={rad(h)} fill={LEVEL_COLOR[h.level]} fillOpacity={picked === h.path ? 0.95 : 0.55} stroke={picked === h.path ? '#17222c' : LEVEL_COLOR[h.level]} strokeWidth={picked === h.path ? 2.5 : 1} onClick={() => onPick(h.path)} style={{ cursor: 'pointer' }}>
            <title>{`${h.path}: score ${h.score}, complexity ${h.complexity}, ${history ? `${h.commits} changes, ` : ''}${h.blastRadius} dependents`}</title>
          </circle>
        ))}
        {items.filter((h) => label.includes(h.path)).map((h) => (
          <text key={h.path} x={Math.min(sx(xs(h)) + rad(h) + 4, W - 130)} y={sy(h.complexity) + 4} className="dotlabel">{h.path.split('/').pop()}</text>
        ))}
      </svg>
      <figcaption>Each dot is a file. Dot size is how many files depend on it. The top right is where change and complexity meet.</figcaption>
    </figure>
  );
}

export function Hotspots({ report, onShowGraph }: { report: Report; onShowGraph: (p: string) => void }) {
  const history = report.capabilities.history;
  const [sort, setSort] = useState<Sort>('score');
  const [level, setLevel] = useState<'all' | Hotspot['level']>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(25);

  const rows = useMemo(() => report.hotspots
    .filter((h) => (level === 'all' || h.level === level) && h.path.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b[sort] - a[sort] || b.score - a.score), [report.hotspots, sort, level, q]);

  const counts = useMemo(() => {
    const c = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const h of report.hotspots) c[h.level]++;
    return c;
  }, [report.hotspots]);

  return (
    <div className="stack-lg">
      <section aria-labelledby="hs-how">
        <h2 id="hs-how">Which files are dangerous to modify</h2>
        <p className="lede small">
          {history
            ? 'A file scores high when it changes often, is complex, and many other files depend on it. Any one of those is normal. All three together is where a small edit causes a big surprise. Tests and examples are left out.'
            : 'Without history, a file scores high when it is complex and many other files depend on it. Change frequency is not available for ZIP uploads. Tests and examples are left out.'}
        </p>
        <Hint guide="hotspots">Open a row with Why? to see the reasons and a suggested first step.</Hint>
        <ul className="legend" aria-label="Files per risk level">
          {(['critical', 'high', 'medium', 'low'] as const).map((l) => <li key={l}><Level level={l} /> {counts[l]}</li>)}
        </ul>
      </section>

      <Scatter items={report.hotspots.slice(0, 120)} history={history} onPick={(p) => { setOpen(p); setLevel('all'); setQ(p); }} picked={open} />

      <section aria-labelledby="hs-list">
        <h2 id="hs-list">Ranked files</h2>
        <div className="controls">
          <label>Search<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Part of a path" type="search" /></label>
          <label>Risk level
            <select value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
              <option value="all">All levels</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
            </select>
          </label>
          <label>Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="score">Risk score</option>{history && <option value="commits">Times changed</option>}<option value="complexity">Complexity</option><option value="blastRadius">Dependents</option>
            </select>
          </label>
        </div>
        <div className="tablewrap">
          <table className="data">
            <caption className="sr">Files ranked by risk</caption>
            <thead><tr><th scope="col">File</th><th scope="col" className="num">Score<Tip term="score">0 to 100. Combines how often the file changes, how complex it is, and how many files depend on it. 75 or more is critical.</Tip></th><th scope="col" className="num">Complexity<Tip term="complexity">The number of decision points in the file (if, loops, cases, &&, ||). High means many paths to test and get wrong.</Tip></th>{history && <th scope="col" className="num">Changes<Tip term="changes">Commits that touched this file. The number in brackets is how many were in the 90 days before the latest commit.</Tip></th>}<th scope="col" className="num">Dependents<Tip term="dependents">Files affected by a change here, directly or through other files. A big number means add tests before editing.</Tip></th><th scope="col"><span className="sr">Details</span></th></tr></thead>
            <tbody>
              {rows.slice(0, limit).map((h) => {
                const expanded = open === h.path;
                return (
                  <Fragment key={h.path}>
                    <tr className={expanded ? 'open' : undefined}>
                      <th scope="row"><Path p={h.path} max={52} /></th>
                      <td className="num"><span className="scorebar"><span style={{ width: `${h.score}%`, background: LEVEL_COLOR[h.level] }} /></span> <b>{h.score}</b> <Level level={h.level} /></td>
                      <td className="num">{num(h.complexity)}</td>
                      {history && <td className="num">{num(h.commits)}{h.recentCommits > 0 && <small> ({h.recentCommits} recent)</small>}</td>}
                      <td className="num">{num(h.blastRadius)}</td>
                      <td><button className="link" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : h.path)}>{expanded ? 'Hide' : 'Why?'}<span className="sr"> for {h.path}</span></button></td>
                    </tr>
                    {expanded && (
                      <tr className="detail"><td colSpan={history ? 6 : 5}>
                        <div className="detailbox">
                          <div>
                            <h3>Why it ranks here</h3>
                            {h.reasons.length ? <ul>{h.reasons.map((r) => <li key={r}>{r}</li>)}</ul> : <p>No single factor stands out; the score comes from the three factors together.</p>}
                            <dl className="mini">
                              <div><dt>Lines of code</dt><dd>{num(h.loc)}</dd></div>
                              {history && <div><dt>Bug-fix commits</dt><dd>{h.fixCommits}</dd></div>}
                              {history && h.busFactor !== null && <div><dt>People covering half the changes</dt><dd>{h.busFactor}</dd></div>}
                            </dl>
                          </div>
                          <div>
                            <h3>Suggested first step</h3>
                            <p>{h.advice}</p>
                            <button className="button" onClick={() => onShowGraph(h.path)}>Show on dependency map</button>
                          </div>
                        </div>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
              {!rows.length && <tr><td colSpan={6} className="hint">No files match those filters.</td></tr>}
            </tbody>
          </table>
        </div>
        {rows.length > limit && <button className="button" onClick={() => setLimit(limit + 25)}>Show 25 more ({rows.length - limit} left)</button>}
      </section>
    </div>
  );
}
