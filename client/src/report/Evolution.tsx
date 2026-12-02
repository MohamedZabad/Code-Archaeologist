import { useMemo, useState } from 'react';
import { date, monthLabel, num } from '../format';
import type { Report } from '../types';
import { FOLDER_COLORS, Hint, NeedsHistory } from './ui';

const W = 760;

function Strata({ dirs }: { dirs: NonNullable<Report['history']>['directories'] }) {
  const H = 300, L = 40, B = 30, T = 10, R = 8;
  const n = dirs.months.length;
  const [hover, setHover] = useState<number | null>(null);
  const totals = dirs.months.map((_, i) => dirs.series.reduce((s, row) => s + (row[i] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const x = (i: number) => L + (n <= 1 ? 0 : (i / (n - 1)) * (W - L - R));
  const y = (v: number) => H - B - (v / max) * (H - B - T);
  // Fewer than four periods cannot form a readable area, so draw stacked columns instead.
  const columns = n < 4;
  const colW = Math.min(90, (W - L - R) / Math.max(1, n) - 24);
  const cx = (i: number) => L + ((i + 0.5) / n) * (W - L - R);
  const layers = dirs.names.map((name, li) => {
    const lower = dirs.months.map((_, i) => dirs.series.slice(0, li).reduce((s, row) => s + (row[i] ?? 0), 0));
    const upper = lower.map((v, i) => v + (dirs.series[li]?.[i] ?? 0));
    const top = upper.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
    const bottom = lower.map((v, i) => `L${x(n - 1 - i).toFixed(1)} ${y(lower[n - 1 - i]!).toFixed(1)}`).join(' ');
    return { name, d: `${top} ${bottom} Z`, color: FOLDER_COLORS[li % FOLDER_COLORS.length]! };
  });
  const ticks = dirs.months.map((m, i) => ({ m, i })).filter(({ i }) => i % Math.max(1, Math.ceil(n / 8)) === 0);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Stacked layers showing commits per quarter in the ${dirs.names.length} most active folders: ${dirs.names.join(', ')}.`}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; setHover(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1))))); }} onPointerLeave={() => setHover(null)}>
        {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} className="grid" /><text x={L - 6} y={y(max * f) + 4} textAnchor="end" className="tick">{Math.round(max * f)}</text></g>)}
        {columns
          ? dirs.months.map((m, i) => {
              let base = 0;
              return (
                <g key={m}>
                  {dirs.names.map((nm, li) => { const v = dirs.series[li]?.[i] ?? 0; const y0 = y(base); base += v; return v > 0 ? <rect key={nm} x={cx(i) - colW / 2} y={y(base)} width={colW} height={y0 - y(base)} fill={FOLDER_COLORS[li % FOLDER_COLORS.length]} fillOpacity={0.88} stroke="#e8ebe3" strokeWidth={1}><title>{`${nm}: ${v} commits`}</title></rect> : null; })}
                  <text x={cx(i)} y={H - 10} textAnchor="middle" className="tick">{m.replace('-', ' ')}</text>
                </g>
              );
            })
          : <>
              {layers.map((l) => <path key={l.name} d={l.d} fill={l.color} fillOpacity={0.88} stroke="#e8ebe3" strokeWidth={0.8} />)}
              {ticks.map(({ m, i }) => <text key={m} x={x(i)} y={H - 10} textAnchor="middle" className="tick">{m.replace('-', ' ')}</text>)}
              {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="cursor" />}
            </>}
      </svg>
      {hover !== null && <div className="hovercard" role="status">
        <b>{dirs.months[hover]!.replace('-', ' ')}</b>{dirs.names.map((nm, i) => (dirs.series[i]?.[hover] ?? 0) > 0 && <span key={nm}><i style={{ background: FOLDER_COLORS[i % FOLDER_COLORS.length] }} />{nm} {dirs.series[i]![hover]}</span>)}
      </div>}
      <ul className="legend row-legend">{dirs.names.map((nm, i) => <li key={nm}><i style={{ background: FOLDER_COLORS[i % FOLDER_COLORS.length] }} />{nm}</li>)}</ul>
      <figcaption>Commits that touched each folder, per quarter. A thick layer means that part of the code was where the work was.</figcaption>
    </figure>
  );
}

function Bars({ pts }: { pts: NonNullable<Report['history']>['timeline'] }) {
  const H = 170, L = 40, B = 26, T = 8, R = 8;
  const max = Math.max(1, ...pts.map((p) => p.commits));
  const maxF = Math.max(1, ...pts.map((p) => p.filesAlive));
  const bw = Math.max(1, (W - L - R) / pts.length - 0.5);
  const x = (i: number) => L + (i / pts.length) * (W - L - R);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${(x(i) + bw / 2).toFixed(1)} ${(H - B - (p.filesAlive / maxF) * (H - B - T)).toFixed(1)}`).join(' ');
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Commits per month as bars and source file count as a line, from ${pts[0]?.month} to ${pts[pts.length - 1]?.month}.`}>
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} className="grid" />
        <text x={L - 6} y={T + 8} textAnchor="end" className="tick">{max}</text><text x={L - 6} y={H - B} textAnchor="end" className="tick">0</text>
        {pts.map((p, i) => <rect key={p.month} x={x(i)} y={H - B - (p.commits / max) * (H - B - T)} width={bw} height={(p.commits / max) * (H - B - T)} fill="#35557a" fillOpacity={0.75}><title>{`${monthLabel(p.month)}: ${p.commits} commits by ${p.authors} people`}</title></rect>)}
        <path d={line} fill="none" stroke="#b7791f" strokeWidth={2.2} />
        <text x={W - R} y={H - B - 6} textAnchor="end" className="dotlabel">{num(maxF)} source files at peak</text>
        {[0, Math.floor(pts.length / 2), pts.length - 1].map((i) => <text key={i} x={Math.min(W - 30, Math.max(L + 20, x(i)))} y={H - 8} textAnchor="middle" className="tick">{monthLabel(pts[i]!.month)}</text>)}
      </svg>
      <ul className="legend row-legend"><li><i style={{ background: '#35557a' }} />Commits per month</li><li><i className="line" style={{ background: '#b7791f' }} />Source files</li></ul>
    </figure>
  );
}

export function Evolution({ report }: { report: Report }) {
  const h = report.history;
  const eras = useMemo(() => {
    if (!h) return [];
    const years = new Map<string, { commits: number; people: Set<string>; added: number; deleted: number }>();
    for (const p of h.timeline) { const y = p.month.slice(0, 4); const v = years.get(y) ?? { commits: 0, people: new Set(), added: 0, deleted: 0 }; v.commits += p.commits; v.added += p.added; v.deleted += p.deleted; years.set(y, v); }
    return [...years].map(([year, v]) => ({ year, ...v }));
  }, [h]);
  if (!h) return <NeedsHistory what="The evolution timeline" missing={report.capabilities.missing} />;

  return (
    <div className="stack-lg">
      <section aria-labelledby="ev-h">
        <h2 id="ev-h">How the project grew</h2>
        <p className="lede small">From {date(report.summary.firstCommit!)} to {date(report.summary.lastCommit!)}{report.summary.truncated ? `, covering the latest ${num(report.summary.commitsAnalysed ?? 0)} of ${num(report.summary.commits ?? 0)} commits` : ''}.</p>
        <Hint guide="evolution">The layers show which folders had commits in each quarter. The bars show commits per month, and the line shows how many source files existed.</Hint>
        {h.directories.names.length > 0 && <Strata dirs={h.directories} />}
        <Bars pts={h.timeline} />
      </section>

      <section aria-labelledby="ev-y">
        <h2 id="ev-y">Year by year</h2>
        <div className="tablewrap"><table className="data">
          <caption className="sr">Activity per year</caption>
          <thead><tr><th scope="col">Year</th><th scope="col" className="num">Commits</th><th scope="col" className="num">Lines added</th><th scope="col" className="num">Lines removed</th></tr></thead>
          <tbody>{eras.map((e) => <tr key={e.year}><th scope="row">{e.year}</th><td className="num">{num(e.commits)}</td><td className="num">{num(e.added)}</td><td className="num">{num(e.deleted)}</td></tr>)}</tbody>
        </table></div>
      </section>

      <section aria-labelledby="ev-m">
        <h2 id="ev-m">Milestones</h2>
        <ol className="milestones">{h.milestones.map((m) => <li key={m.title + m.date}><time dateTime={new Date(m.date).toISOString()}>{date(m.date)}</time><b>{m.title}</b><span>{m.detail}</span></li>)}</ol>
      </section>
    </div>
  );
}
