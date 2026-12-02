import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { date, num, plural } from '../format';
import type { Report as R } from '../types';
import { Bugs } from './Bugs';
import { Evolution } from './Evolution';
import { Forensics } from './Forensics';
import { DependencyGraph } from './Graph';
import { Hotspots } from './Hotspots';
import { Overview } from './Overview';
import { Hint, Stat } from './ui';

const TABS = [
  ['overview', 'Overview'], ['hotspots', 'Risk hotspots'], ['graph', 'Dependencies'], ['evolution', 'Evolution'], ['bugs', 'Bug origins'], ['forensics', 'Forensics'],
] as const;
type Tab = (typeof TABS)[number][0];

export function Report({ report, tab }: { report: R; tab: string | null }) {
  const current: Tab = TABS.some(([t]) => t === tab) ? (tab as Tab) : 'overview';
  const [, setParams] = useSearchParams();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [focusGraph, setFocusGraph] = useState<string | null>(null);
  const s = report.summary, m = report.meta;

  const select = useCallback((t: Tab) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true }), [setParams]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [current]);

  const onKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex(([t]) => t === current);
    const n = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (n >= 0) { e.preventDefault(); const t = TABS[n]![0]; select(t); refs.current[t]?.focus(); }
  };

  const showOnGraph = (path: string) => { setFocusGraph(path); select('graph'); };

  return (
    <main id="main" className="page report">
      <header className="repohead">
        <div>
          <p className="crumb"><Link to="/">New analysis</Link></p>
          <h1>{m.url ? <a href={m.url} target="_blank" rel="noreferrer">{m.name}<span className="sr"> (opens GitHub)</span></a> : m.name}</h1>
          {m.description && <p className="lede">{m.description}</p>}
          <ul className="facts">
            {m.language && <li>{m.language}</li>}
            {m.stars !== undefined && <li>{num(m.stars)} stars</li>}
            {m.branches !== undefined && <li>{plural(m.branches, 'branch', 'branches')}</li>}
            {m.openPullRequests !== undefined && <li>{num(m.openPullRequests)} open pull requests</li>}
            {m.mergedPullRequests !== undefined && <li>{m.mergedPullRequests >= 100 ? '100+' : m.mergedPullRequests} recent merged pull requests</li>}
            {m.source === 'zip' && <li>From ZIP upload</li>}
          </ul>
        </div>
        <dl className="stats">
          <Stat label="Source files" value={num(s.files)} note={`${num(s.loc)} lines`} tip="JavaScript and TypeScript files, and their lines of code without blanks or comments. It sets the scale of everything else." />
          <Stat label="Commits" value={s.commits === null ? 'n/a' : num(s.commits)} note={s.truncated ? `latest ${num(s.commitsAnalysed ?? 0)} analysed` : s.firstCommit ? `since ${date(s.firstCommit)}` : undefined} tip="Saved changes in the history, merges excluded. More history means the patterns in this report are more reliable." />
          <Stat label="Contributors" value={s.contributors === null ? 'n/a' : num(s.contributors)} tip="Distinct people who committed, matched by email. One person means everything depends on them." />
          <Stat label="Import cycles" value={num(s.cycles)} tip="Groups of files that import each other in a loop. They are hard to test or change on their own." />
        </dl>
      </header>

      {!report.capabilities.history && (
        <aside className="note warn banner" aria-label="Limits of this report">
          <b>This report covers structure only.</b> ZIP uploads have no commit history. Hotspots rank complexity and how many files depend on a file. Tabs that need history say so.
          <details><summary>What is missing</summary><ul>{report.capabilities.missing.map((x) => <li key={x}>{x}</li>)}</ul></details>
        </aside>
      )}

      <Hint guide="header">Unsure what a number means? Tap a ? for a short answer.</Hint>

      <div role="tablist" aria-label="Report sections" className="tabs report-tabs" onKeyDown={onKey}>
        {TABS.map(([t, label]) => (
          <button key={t} ref={(el) => { refs.current[t] = el; }} role="tab" id={`tab-${t}`} aria-selected={current === t} aria-controls={`panel-${t}`} tabIndex={current === t ? 0 : -1} onClick={() => select(t)}>{label}</button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${current}`} aria-labelledby={`tab-${current}`} tabIndex={-1} className="tabpanel">
        {current === 'overview' && <Overview report={report} go={select} />}
        {current === 'hotspots' && <Hotspots report={report} onShowGraph={showOnGraph} />}
        {current === 'graph' && <DependencyGraph report={report} focus={focusGraph} />}
        {current === 'evolution' && <Evolution report={report} />}
        {current === 'bugs' && <Bugs report={report} />}
        {current === 'forensics' && <Forensics report={report} onShowGraph={showOnGraph} />}
      </div>
    </main>
  );
}
