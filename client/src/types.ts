export type { Report, Hotspot, Suspect, GraphNode, GraphEdge, FileHistory, CoChange, Contributor, TimelinePoint, Milestone } from '../../server/src/engine/types';

export interface Config {
  github: { configured: boolean; user: { login: string; avatar?: string; canReadPrivate: boolean } | null };
  limits: { zipMegabytes: number; maxCommits: number; retentionHours: number };
}

export interface JobState {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  stage: string;
  pct: number;
  label: string;
  error?: string;
  report?: import('../../server/src/engine/types').Report;
}

export interface RepoOption { fullName: string; private: boolean; language: string | null; pushedAt: string; description: string | null }
