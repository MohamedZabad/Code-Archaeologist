import { date, num } from '../format';
import type { Report } from '../types';
import { Empty, Hint, NeedsHistory, Path } from './ui';

export function Bugs({ report }: { report: Report }) {
  if (!report.capabilities.history) return <NeedsHistory what="Bug origins" missing={report.capabilities.missing} />;
  const b = report.bugs;
  if (!b) return <Empty title="Bug tracing did not run">Something went wrong while tracing fixes in this repository. The rest of the report is unaffected.</Empty>;
  return (
    <div className="stack-lg">
      <section aria-labelledby="b-h">
        <h2 id="b-h">Changes that may have introduced bugs</h2>
        <p className="lede small">We found {num(b.fixCommitsFound)} commits that look like bug fixes and traced {num(b.fixCommitsAnalysed)} of them. A commit ranks higher when more later fixes rewrite lines it wrote.</p>
        <Hint guide="bugs">Confidence is high when three or more fixes trace back to a commit, medium for two, and low for one.</Hint>
        <div className="note" role="note"><b>An estimate, not a verdict.</b><p>{b.note}</p></div>
      </section>
      {b.suspects.length === 0 ? <Empty title="No clear suspects">None of the traced fixes pointed back to a single earlier commit.</Empty> : (
        <ol className="suspects">
          {b.suspects.map((s) => (
            <li key={s.hash}>
              <div className="suspect-head">
                <span className={`conf ${s.confidence}`}>{s.confidence} confidence</span>
                <code className="mono">{s.hash.slice(0, 7)}</code>
                <time dateTime={new Date(s.date).toISOString()}>{date(s.date)}</time>
                <span>{s.author}</span>
              </div>
              <h3>{s.subject}</h3>
              <p className="why">{s.fixes} later {s.fixes === 1 ? 'fix' : 'fixes'} rewrote {num(s.lines)} of its lines, typically {s.medianDaysToFix === 0 ? 'the same day' : `${num(s.medianDaysToFix)} days`} later.</p>
              <ul className="files">{s.files.map((f) => <li key={f}><Path p={f} max={60} /></li>)}</ul>
              <details><summary>Fixes that point here</summary>
                <ul className="fixlist">{s.fixCommits.map((f) => <li key={f.hash}><code className="mono">{f.hash.slice(0, 7)}</code> {f.subject} <time dateTime={new Date(f.date).toISOString()}>({date(f.date)})</time></li>)}</ul>
              </details>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
