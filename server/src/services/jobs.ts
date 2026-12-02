import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyze } from '../engine/analyze.js';
import { cloneRepo, git } from '../engine/git.js';
import type { Report, RepoMeta } from '../engine/types.js';
import { extractZip, fetchRemoteInfo, type RepoRef } from './ingest.js';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface Job {
  id: string;
  status: JobStatus;
  stage: string;
  pct: number;
  error?: string;
  label: string;
  /** Session that started it. Reports from signed-in (possibly private) repos are only served back to it. */
  owner: string | null;
  createdAt: number;
  report?: Report;
}

const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT_JOBS ?? 2);
const MAX_QUEUE = 20;
const TTL_MS = 2 * 60 * 60 * 1000;
const MAX_REPO_KB = Number(process.env.MAX_REPO_KB ?? 400_000);
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const jobs = new Map<string, Job>();
const queue: (() => Promise<void>)[] = [];
let running = 0;
const cache = new Map<string, { at: number; report: Report }>();

setInterval(() => {
  const now = Date.now();
  for (const [id, j] of jobs) if (now - j.createdAt > TTL_MS) jobs.delete(id);
  for (const [k, v] of cache) if (now - v.at > CACHE_TTL_MS) cache.delete(k);
}, 10 * 60 * 1000).unref();

export function getJob(id: string): Job | undefined {
  return jobs.get(id);
}

export function publicJob(j: Job): Omit<Job, 'owner' | 'report'> & { report?: Report } {
  const { owner: _owner, ...rest } = j;
  return rest;
}

export class Busy extends Error {
  constructor() { super('The server is busy with other analyses. Try again in a minute.'); }
}

function schedule(job: Job, work: () => Promise<Report>): void {
  if (queue.length >= MAX_QUEUE) throw new Busy();
  const run = async (): Promise<void> => {
    running++;
    job.status = 'running';
    try {
      job.report = await work();
      job.status = 'done'; job.pct = 100; job.stage = 'Done';
    } catch (e) {
      job.status = 'failed';
      job.error = e instanceof Error ? e.message : 'Something went wrong while analysing this repository.';
    } finally {
      running--;
      next();
    }
  };
  queue.push(run);
  next();
}

function next(): void {
  while (running < MAX_CONCURRENT && queue.length) void queue.shift()!();
}

function newJob(label: string, owner: string | null): Job {
  const job: Job = { id: randomBytes(16).toString('hex'), status: 'queued', stage: 'Waiting for a free worker', pct: 0, label, owner, createdAt: Date.now() };
  jobs.set(job.id, job);
  return job;
}

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ca-'));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

function finish(report: Omit<Report, 'id' | 'generatedAt'>, id: string): Report {
  return { ...report, id, generatedAt: Date.now() };
}

export function startRepoJob(ref: RepoRef, opts: { token?: string; owner: string | null }): Job {
  const job = newJob(`${ref.owner}/${ref.repo}`, opts.token ? opts.owner : null);
  schedule(job, () =>
    withTempDir(async (dir) => {
      const progress = (stage: string, pct: number): void => { job.stage = stage; job.pct = pct; };
      progress('Checking the repository', 2);
      const info = await fetchRemoteInfo(ref, opts.token);
      if (info.sizeKb !== null && info.sizeKb > MAX_REPO_KB) throw new Error(`This repository is about ${Math.round(info.sizeKb / 1024)} MB, over the ${Math.round(MAX_REPO_KB / 1024)} MB limit for this server.`);

      // Public results are cached per commit so popular repos load instantly and do not hammer GitHub.
      let cacheKey: string | null = null;
      if (!opts.token) {
        try {
          const ls = await git(['ls-remote', ref.url, 'HEAD'], { timeoutMs: 20_000 });
          const sha = ls.split('\t')[0]?.trim();
          if (sha) cacheKey = `${ref.owner}/${ref.repo}@${sha}`.toLowerCase();
        } catch { /* fall through to a fresh clone */ }
        const hit = cacheKey ? cache.get(cacheKey) : undefined;
        if (hit) return finish({ ...hit.report }, job.id);
      }

      progress('Downloading history', 8);
      try {
        await cloneRepo(ref.url, dir, opts.token);
      } catch (e) {
        throw new Error(e instanceof Error && /not found|authentication|could not read/i.test(e.message) ? 'GitHub would not let us read that repository. It may be private or the name may be wrong.' : 'Cloning the repository failed or took too long.');
      }
      const report = finish(await analyze({ dir, mode: 'git', meta: info.meta, progress }), job.id);
      if (cacheKey) cache.set(cacheKey, { at: Date.now(), report });
      return report;
    }),
  );
  return job;
}

export function startZipJob(buffer: Buffer, filename: string, owner: string | null): Job {
  const name = filename.replace(/\.zip$/i, '').replace(/[^\w .-]/g, '').slice(0, 80) || 'upload';
  const job = newJob(name, owner);
  schedule(job, () =>
    withTempDir(async (dir) => {
      const progress = (stage: string, pct: number): void => { job.stage = stage; job.pct = pct; };
      progress('Unpacking the ZIP', 4);
      const { files, sawGitFolder } = await extractZip(buffer, dir);
      if (!files.length) throw new Error('No JavaScript or TypeScript files were found in this ZIP.');
      const meta: RepoMeta = { name, source: 'zip' };
      const report = await analyze({ dir, mode: 'files', fileList: files, meta, progress });
      if (sawGitFolder) report.capabilities.missing.unshift('A .git folder was inside the ZIP, but it is ignored for safety. Connect the repository by URL to get history.');
      return finish(report, job.id);
    }),
  );
  return job;
}

export const _test = { jobs };
