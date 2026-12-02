import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { recordReport } from '../history';
import { Report } from '../report/Report';
import type { JobState } from '../types';

export function ReportPage() {
  const { id = '' } = useParams();
  const [job, setJob] = useState<JobState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number>();
  const [params] = useSearchParams();

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const j = await api.job(id);
        if (!alive) return;
        setJob(j);
        if (j.status === 'queued' || j.status === 'running') timer.current = window.setTimeout(tick, 1200);
      } catch (e) { if (alive) setError((e as Error).message); }
    };
    void tick();
    return () => { alive = false; window.clearTimeout(timer.current); };
  }, [id]);

  useEffect(() => { if (job?.status === 'done' && job.report) recordReport(job.report); }, [job?.status, job?.report]);

  useEffect(() => { document.title = job?.report ? `${job.report.meta.name}: Code Archaeologist` : 'Code Archaeologist'; }, [job]);

  if (error) return (
    <main id="main" className="page narrow">
      <h1>Report not found</h1>
      <p className="lede">{error}</p>
      <Link className="button primary" to="/">Start a new analysis</Link>
    </main>
  );
  if (!job) return <main id="main" className="page narrow"><p className="hint" role="status">Loading…</p></main>;
  if (job.status === 'failed') return (
    <main id="main" className="page narrow">
      <h1>This analysis could not finish</h1>
      <p className="lede" role="alert">{job.error}</p>
      <Link className="button primary" to="/">Try another repository</Link>
    </main>
  );
  if (job.status !== 'done' || !job.report) return (
    <main id="main" className="page narrow progress">
      <h1>Digging into {job.label}</h1>
      <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.pct} aria-label="Analysis progress"><span style={{ width: `${Math.max(4, job.pct)}%` }} /></div>
      <p className="lede" role="status" aria-live="polite">{job.stage}…</p>
      <p className="hint">Large repositories can take a minute or two.</p>
    </main>
  );
  return <Report report={job.report} tab={params.get('tab')} />;
}
