import { date, idle, num, pct } from '../format';
import type { Report } from '../types';
import { Hint, NeedsHistory, Path, Tip } from './ui';

export function Forensics({ report, onShowGraph }: { report: Report; onShowGraph: (p: string) => void }) {
  const h = report.history;
  if (!h) return <NeedsHistory what="Forensics" missing={report.capabilities.missing} />;
  const solo = h.files.filter((f) => f.busFactor === 1 && f.commits >= 8).sort((a, b) => b.commits - a.commits).slice(0, 12);
  const maxC = Math.max(1, ...h.contributors.map((c) => c.commits));
  return (
    <div className="stack-lg">
      <Hint guide="forensics">Four views of who knows the code and what is being forgotten. Tap a ? on a column for its meaning.</Hint>
      <section aria-labelledby="f-people">
        <h2 id="f-people">Who changes the most code</h2>
        <p className="lede small">Share is the portion of line changes, in files that still exist, that each person made.</p>
        <div className="tablewrap"><table className="data">
          <caption className="sr">Contributors</caption>
          <thead><tr><th scope="col">Person</th><th scope="col">Commits</th><th scope="col" className="num">Share of code<Tip term="share of code">The portion of line changes, in files that still exist, that this person made.</Tip></th><th scope="col" className="num">Active</th></tr></thead>
          <tbody>{h.contributors.slice(0, 12).map((c) => (
            <tr key={c.name + c.first}>
              <th scope="row">{c.name}</th>
              <td><span className="scorebar wide"><span style={{ width: `${(c.commits / maxC) * 100}%`, background: '#35557a' }} /></span> {num(c.commits)}</td>
              <td className="num">{pct(c.share)}</td>
              <td className="num">{date(c.first)} to {date(c.last)}</td>
            </tr>))}</tbody>
        </table></div>
      </section>

      <section aria-labelledby="f-solo">
        <h2 id="f-solo">Files only one person really knows</h2>
        {solo.length === 0 ? <p className="hint">No frequently changed file depends on a single author.</p> : (
          <ul className="rows">{solo.map((f) => (
            <li key={f.path}><Path p={f.path} max={50} /><span>{pct(f.topAuthorShare)} of changes by <b>{f.topAuthor}</b>, {num(f.commits)} commits</span></li>
          ))}</ul>
        )}
      </section>

      <section aria-labelledby="f-dorm">
        <h2 id="f-dorm">Untouched for months</h2>
        <p className="lede small">Files with no change for six months before the latest commit. Those that many files depend on are listed first: they are either solid or feared.</p>
        {h.dormant.length === 0 ? <p className="hint">Every file has changed in the last six months.</p> : (
          <div className="tablewrap"><table className="data">
            <caption className="sr">Dormant files</caption>
            <thead><tr><th scope="col">File</th><th scope="col" className="num">Idle for<Tip term="idle for">Time between the last change to this file and the latest commit in the repository.</Tip></th><th scope="col" className="num">Dependents<Tip term="dependents">Files affected by a change here. A busy dependency that nobody touches is either solid or feared.</Tip></th><th scope="col" className="num">Lines</th><th scope="col"><span className="sr">Map</span></th></tr></thead>
            <tbody>{h.dormant.slice(0, 15).map((d) => (
              <tr key={d.path}><th scope="row"><Path p={d.path} max={50} /></th><td className="num">{idle(d.daysIdle)}</td><td className="num">{num(d.dependents)}</td><td className="num">{num(d.loc)}</td><td><button className="link" onClick={() => onShowGraph(d.path)}>Map<span className="sr"> {d.path}</span></button></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section aria-labelledby="f-co">
        <h2 id="f-co">Files that change together</h2>
        <p className="lede small">Pairs that share many commits. When neither file imports the other, something unwritten ties them together.</p>
        {h.coChanges.length === 0 ? <p className="hint">No strongly coupled pairs found.</p> : (
          <div className="tablewrap"><table className="data">
            <caption className="sr">Co-changing files</caption>
            <thead><tr><th scope="col">Files</th><th scope="col" className="num">Commits together</th><th scope="col" className="num">How often<Tip term="how often">Of the commits that touch the less-changed file, the share that also touch the other one.</Tip></th><th scope="col">Link in code<Tip term="link in code">Whether one file imports the other. "None" means they change together for a reason the code does not show.</Tip></th></tr></thead>
            <tbody>{h.coChanges.slice(0, 15).map((c) => (
              <tr key={c.a + c.b}><th scope="row"><div className="pair"><Path p={c.a} max={44} /><Path p={c.b} max={44} /></div></th><td className="num">{num(c.together)}</td><td className="num">{pct(c.strength)}</td><td>{c.hasImport ? <span className="chip">imports</span> : <span className="chip alert">none</span>}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
