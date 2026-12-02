import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { ago, num } from '../format';
import { clearHistory, loadHistory, removeEntry, type HistoryEntry } from '../history';
import type { Config, RepoOption } from '../types';

type Mode = 'url' | 'github' | 'zip';
const EXAMPLES = ['expressjs/express', 'axios/axios', 'sindresorhus/got'];

function CoreSample() {
  const bands: [number, string, string][] = [
    [34, '#d79a3a', 'Latest changes'], [58, '#3aa596', ''], [26, '#d1604f', ''], [72, '#6f8fb5', ''], [40, '#d79a3a', ''], [64, '#3aa596', ''], [30, '#8fa3b8', 'First commit'],
  ];
  let y = 18;
  return (
    <figure className="core" aria-label="Illustration of a drill core sample whose layers stand for periods of a project's history">
      <svg viewBox="0 0 360 360" role="img" aria-hidden="true">
        <defs>
          <clipPath id="coreClip"><rect x="40" y="18" width="150" height="324" rx="14" /></clipPath>
        </defs>
        <g clipPath="url(#coreClip)">
          {bands.map(([h, c], i) => { const r = <rect key={i} x="40" y={y} width="150" height={h * 1.25} fill={c} opacity={0.92} />; y += h * 1.25; return r; })}
          {[70, 118, 190, 246, 290].map((yy, i) => <path key={i} d={`M40 ${yy} q 35 ${i % 2 ? -7 : 7} 75 0 t 75 0`} stroke="#17222c" strokeOpacity=".28" fill="none" />)}
        </g>
        <rect x="40" y="18" width="150" height="324" rx="14" fill="none" stroke="#17222c" strokeWidth="2" />
        <g className="callouts" fontSize="13">
          <path d="M190 52 H232" /><circle cx="190" cy="52" r="3" />
          <path d="M190 140 H232" /><circle cx="190" cy="140" r="3" />
          <path d="M190 232 H232" /><circle cx="190" cy="232" r="3" />
          <path d="M190 326 H232" /><circle cx="190" cy="326" r="3" />
        </g>
      </svg>
      <ul className="core-labels">
        <li style={{ top: '12%' }}><b>Busy, recent</b><span>12 changes this month</span></li>
        <li style={{ top: '37%' }}><b>Risky</b><span>397 edits, 118 files depend on it</span></li>
        <li style={{ top: '63%' }}><b>Untouched</b><span>idle for 2 years, still imported</span></li>
        <li style={{ top: '88%' }}><b>Origin</b><span>the first commit</span></li>
      </ul>
      <figcaption>Example of what a report surfaces</figcaption>
    </figure>
  );
}

export function Connect() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [mode, setMode] = useState<Mode>('url');
  const [repo, setRepo] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [repos, setRepos] = useState<RepoOption[] | null>(null);
  const [filter, setFilter] = useState('');
  const [wantPrivate, setWantPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<HistoryEntry[]>(() => loadHistory());
  const [error, setError] = useState<string | null>(params.get('auth') === 'failed' ? 'GitHub sign-in did not complete. Try connecting again.' : null);
  const tabRefs = useRef<Record<Mode, HTMLButtonElement | null>>({ url: null, github: null, zip: null });
  const uid = useId();

  useEffect(() => { void api.config().then(setCfg).catch((e: Error) => setError(e.message)); }, []);
  useEffect(() => {
    if (params.get('auth') === 'ok') { setMode('github'); setParams({}, { replace: true }); }
  }, [params, setParams]);
  useEffect(() => {
    if (mode === 'github' && cfg?.github.user && !repos) void api.repos().then(setRepos).catch((e: Error) => setError(e.message));
  }, [mode, cfg, repos]);

  const go = async (run: () => Promise<{ id: string }>) => {
    setBusy(true); setError(null);
    try { nav(`/r/${(await run()).id}`); } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  // A stored report may have expired on the server; if so, run the analysis again (ZIPs cannot be re-run).
  const reopen = (e: HistoryEntry) => void go(async () => {
    try { const j = await api.job(e.reportId); if (j.status !== 'failed') return { id: e.reportId }; } catch { /* expired */ }
    if (e.source === 'zip') throw new Error('ZIP reports are not kept. Upload the ZIP again to refresh it.');
    return api.start(e.source, e.repo);
  });

  const submitUrl = (e: FormEvent) => { e.preventDefault(); if (repo.trim()) void go(() => api.start('url', repo)); };
  const submitZip = (e: FormEvent) => { e.preventDefault(); if (file) void go(() => api.startZip(file)); };

  const modes: [Mode, string][] = [['url', 'Public URL'], ['github', 'GitHub account'], ['zip', 'ZIP upload']];
  const onTabKey = (e: KeyboardEvent) => {
    const i = modes.findIndex(([m]) => m === mode);
    const n = e.key === 'ArrowRight' ? (i + 1) % 3 : e.key === 'ArrowLeft' ? (i + 2) % 3 : -1;
    if (n >= 0) { e.preventDefault(); const m = modes[n]![0]; setMode(m); tabRefs.current[m]?.focus(); }
  };

  const shown = (repos ?? []).filter((r) => r.fullName.toLowerCase().includes(filter.toLowerCase())).slice(0, 60);

  return (
    <main id="main" className="page connect">
      <section className="hero">
        <div>
          <h1>Find out why this code is hard to change</h1>
          <p className="lede">Connect a repository. Code Archaeologist reads its history and its imports, then shows which files are risky, who knows them, and how the project got here.</p>

          <div className="panel">
            <div role="tablist" aria-label="How to connect a repository" className="tabs" onKeyDown={onTabKey}>
              {modes.map(([m, label]) => (
                <button key={m} ref={(el) => { tabRefs.current[m] = el; }} role="tab" id={`${uid}-t-${m}`} aria-selected={mode === m} aria-controls={`${uid}-p-${m}`} tabIndex={mode === m ? 0 : -1} onClick={() => { setMode(m); setError(null); }}>{label}</button>
              ))}
            </div>

            <div role="tabpanel" id={`${uid}-p-url`} aria-labelledby={`${uid}-t-url`} hidden={mode !== 'url'}>
              <form onSubmit={submitUrl} className="stack">
                <label htmlFor={`${uid}-repo`}>GitHub repository</label>
                <div className="row">
                  <input id={`${uid}-repo`} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="github.com/owner/name" autoComplete="off" spellCheck={false} inputMode="url" aria-describedby={`${uid}-hint`} />
                  <button className="primary" disabled={busy || !repo.trim()}>{busy ? 'Starting…' : 'Analyse'}</button>
                </div>
                <p id={`${uid}-hint`} className="hint">Public repositories only. Full history is included.</p>
                <p className="examples">Try one: {EXAMPLES.map((x) => <button type="button" key={x} className="link" onClick={() => { setRepo(x); void go(() => api.start('url', x)); }} disabled={busy}>{x}</button>)}</p>
              </form>
            </div>

            <div role="tabpanel" id={`${uid}-p-github`} aria-labelledby={`${uid}-t-github`} hidden={mode !== 'github'}>
              {!cfg ? <p className="hint">Loading…</p> : !cfg.github.configured ? (
                <div className="note"><b>GitHub sign-in is not set up on this server.</b><p>The owner needs to add a GitHub OAuth app (see DEPLOY.md). Public URLs and ZIP uploads work without it.</p></div>
              ) : !cfg.github.user ? (
                <div className="stack">
                  <p>Sign in with GitHub to pick one of your repositories, including private ones. The access token stays on the server and is never sent to your browser.</p>
                  <label className="check"><input type="checkbox" checked={wantPrivate} onChange={(e) => setWantPrivate(e.target.checked)} /> Include private repositories (asks GitHub for read access to your code)</label>
                  <a className="button primary" href={`/api/auth/github/start${wantPrivate ? '?private=1' : ''}`}>Connect GitHub</a>
                </div>
              ) : (
                <div className="stack">
                  <p className="signed">
                    {cfg.github.user.avatar && <img src={cfg.github.user.avatar} alt="" width="24" height="24" />} Signed in as <b>{cfg.github.user.login}</b>
                    <button type="button" className="link" onClick={() => void api.logout().then(() => { setCfg({ ...cfg, github: { ...cfg.github, user: null } }); setRepos(null); })}>Sign out</button>
                  </p>
                  {!cfg.github.user.canReadPrivate && <p className="hint">Only public repositories are listed. Sign out and reconnect with private access to see the rest.</p>}
                  <label htmlFor={`${uid}-filter`}>Find a repository</label>
                  <input id={`${uid}-filter`} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Type to filter" autoComplete="off" />
                  <ul className="repolist" aria-busy={!repos}>
                    {!repos && <li className="hint">Loading your repositories…</li>}
                    {repos && !shown.length && <li className="hint">No repositories match.</li>}
                    {shown.map((r) => (
                      <li key={r.fullName}><button type="button" disabled={busy} onClick={() => void go(() => api.start('github', r.fullName))}>
                        <span className="mono">{r.fullName}</span>{r.private && <em className="chip">private</em>}{r.language && <span className="meta">{r.language}</span>}
                      </button></li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div role="tabpanel" id={`${uid}-p-zip`} aria-labelledby={`${uid}-t-zip`} hidden={mode !== 'zip'}>
              <form onSubmit={submitZip} className="stack">
                <div className="note warn">
                  <b>A ZIP has no history, so the report is partial.</b>
                  <p>You will get the dependency map, import cycles, complexity and a structure-only risk ranking. These need commit history and will be missing:</p>
                  <ul>
                    <li>Evolution timeline and milestones</li>
                    <li>Who changes the most code, and files only one person knows</li>
                    <li>How often each file changes, so hotspots use structure alone</li>
                    <li>Files untouched for months, and files that change together</li>
                    <li>Changes that likely introduced bugs</li>
                  </ul>
                  <p>For the full report, use the public URL or GitHub account option.</p>
                </div>
                <label htmlFor={`${uid}-zip`}>Project ZIP (up to {cfg?.limits.zipMegabytes ?? 50} MB)</label>
                <input id={`${uid}-zip`} type="file" accept=".zip,application/zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                <p className="hint">Only .js, .jsx, .ts, .tsx and tsconfig files are read. Everything else in the archive is ignored.</p>
                <button className="primary" disabled={busy || !file}>{busy ? 'Uploading…' : 'Analyse ZIP'}</button>
              </form>
            </div>

            {error && <p role="alert" className="error">{error}</p>}
          </div>
        </div>
        <CoreSample />
      </section>

      {recent.length > 0 && (
        <section className="recent" aria-labelledby="recent-h">
          <div className="sec-head">
            <h2 id="recent-h">Recently analysed</h2>
            <button type="button" className="link" onClick={() => { clearHistory(); setRecent([]); }}>Clear history</button>
          </div>
          <ul className="recentlist">
            {recent.map((e) => (
              <li key={e.key}>
                <div className="recent-main">
                  <b className="mono">{e.repo}</b>
                  <span className="meta">{e.source === 'zip' ? 'ZIP upload' : e.source === 'github' ? 'GitHub account' : 'Public URL'} · {ago(e.at)}</span>
                  <span className="meta">{num(e.files)} files{e.commits !== null ? `, ${num(e.commits)} commits` : ''}{e.topFile ? `. Riskiest: ${e.topFile.split('/').pop()} (${e.topScore})` : ''}</span>
                </div>
                <div className="recent-actions">
                  <button type="button" disabled={busy} onClick={() => reopen(e)}>{e.source === 'zip' ? 'Open' : 'Open again'}<span className="sr"> {e.repo}</span></button>
                  <button type="button" className="link" onClick={() => setRecent(removeEntry(e.key))}>Remove<span className="sr"> {e.repo} from history</span></button>
                </div>
              </li>
            ))}
          </ul>
          <p className="hint small">Kept only in this browser. Opening an entry shows the saved report if it is still on the server, otherwise it analyses the repository again.</p>
        </section>
      )}

      <section className="explain" aria-labelledby="what">
        <h2 id="what">What you get</h2>
        <dl className="grid4">
          <div><dt>Risk hotspots</dt><dd>Files that change often, are complex and have many dependents. Each comes with the reason and a suggested first step.</dd></div>
          <div><dt>Dependency map</dt><dd>An interactive graph of which files import which, with circular imports and the files everything leans on.</dd></div>
          <div><dt>Evolution timeline</dt><dd>How the project grew, which folders were active in each period, and the milestones along the way.</dd></div>
          <div><dt>Bug origins</dt><dd>Bug fixes traced back, with git blame, to the earlier commits that probably introduced the problem.</dd></div>
        </dl>
        <p className="hint small">Reads JavaScript and TypeScript. History analysis uses the latest {cfg?.limits.maxCommits.toLocaleString() ?? '5,000'} commits. Reports are kept for {cfg?.limits.retentionHours ?? 2} hours.</p>
      </section>
    </main>
  );
}
