import { date } from '../format';
import type { Report } from '../types';
import { Hint, Level, Path } from './ui';

export function Overview({ report, go }: { report: Report; go: (t: 'hotspots' | 'graph' | 'evolution' | 'bugs' | 'forensics') => void }) {
  const top = report.hotspots.slice(0, 5);
  return (
    <div className="stack-lg">
      <section aria-labelledby="ov-find">
        <h2 id="ov-find">What we found</h2>
        <ul className="findings">{report.summary.headline.map((h) => <li key={h}>{h}</li>)}</ul>
      </section>

      <section aria-labelledby="ov-top">
        <div className="sec-head"><h2 id="ov-top">Riskiest files</h2><button className="link" onClick={() => go('hotspots')}>See all hotspots</button></div>
        <Hint guide="hotspots">The score runs from 0 to 100. It rises when a file changes often, is complex, and many files depend on it.</Hint>
        <ol className="toplist">
          {top.map((h) => (
            <li key={h.path}>
              <div className="toprow"><Path p={h.path} /><Level level={h.level} /><span className="score" aria-label={`Score ${h.score} out of 100`}>{h.score}</span></div>
              <p className="why">{h.reasons.length ? h.reasons.join('. ') + '.' : 'No single factor stands out.'}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="ov-rec">
        <h2 id="ov-rec">Where to start</h2>
        <Hint>Each action is built from this repository's own numbers and ordered by how much it would reduce risk.</Hint>
        {report.recommendations.length === 0 ? <p className="hint">Nothing needs urgent attention.</p> : (
          <ul className="recs">
            {report.recommendations.map((r) => (
              <li key={r.title} className={r.priority}>
                <h3>{r.title}</h3>
                <p>{r.detail}</p>
                <ul className="files">{r.files.map((f) => <li key={f}><Path p={f} max={60} /></li>)}</ul>
              </li>
            ))}
          </ul>
        )}
      </section>

      {report.history && (
        <section aria-labelledby="ov-ms">
          <div className="sec-head"><h2 id="ov-ms">Milestones</h2><button className="link" onClick={() => go('evolution')}>Open the timeline</button></div>
          <ol className="milestones">
            {report.history.milestones.map((m) => (
              <li key={m.title + m.date}><time dateTime={new Date(m.date).toISOString()}>{date(m.date)}</time><b>{m.title}</b><span>{m.detail}</span></li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
