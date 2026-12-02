export interface FileChange {
  path: string;
  added: number;
  deleted: number;
}

export interface Commit {
  hash: string;
  author: string;
  email: string;
  /** Unix time in milliseconds. */
  date: number;
  subject: string;
  files: FileChange[];
  created: string[];
  removed: string[];
}

export interface FnInfo {
  name: string;
  line: number;
  endLine: number;
  complexity: number;
}

export interface ParsedFile {
  path: string;
  loc: number;
  complexity: number;
  functions: FnInfo[];
  classes: string[];
  exports: string[];
  /** Raw module specifiers found in import / require / export-from / import(). */
  imports: string[];
}

export interface GraphNode {
  id: string;
  loc: number;
  complexity: number;
  fanIn: number;
  fanOut: number;
  /** PageRank over the "is depended on" direction, scaled so the max is 1. */
  centrality: number;
  /** Files that would be affected, directly or indirectly, by a change here. */
  blastRadius: number;
  inCycle: boolean;
}

export interface GraphEdge {
  from: string;
  to: string;
}

export interface DependencyGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  cycles: string[][];
  external: { name: string; usedBy: number }[];
  unresolved: number;
}

export interface FileHistory {
  path: string;
  commits: number;
  recentCommits: number;
  added: number;
  deleted: number;
  churn: number;
  authors: number;
  topAuthor: string;
  topAuthorShare: number;
  busFactor: number;
  firstChange: number;
  lastChange: number;
  fixCommits: number;
}

export interface CoChange {
  a: string;
  b: string;
  together: number;
  /** together / min(commits of a, commits of b) */
  strength: number;
  hasImport: boolean;
}

export interface TimelinePoint {
  month: string;
  commits: number;
  authors: number;
  added: number;
  deleted: number;
  filesAlive: number;
  netLoc: number;
}

export interface Milestone {
  date: number;
  title: string;
  detail: string;
  hash?: string;
}

export interface Contributor {
  name: string;
  commits: number;
  added: number;
  deleted: number;
  first: number;
  last: number;
  /** Share of all line changes in files that still exist. */
  share: number;
}

export interface Hotspot {
  path: string;
  score: number;
  level: 'critical' | 'high' | 'medium' | 'low';
  complexity: number;
  commits: number;
  recentCommits: number;
  centrality: number;
  blastRadius: number;
  busFactor: number | null;
  fixCommits: number;
  loc: number;
  reasons: string[];
  advice: string;
}

export interface Suspect {
  hash: string;
  author: string;
  date: number;
  subject: string;
  /** Number of later fix commits whose deleted lines trace back to this commit. */
  fixes: number;
  lines: number;
  medianDaysToFix: number;
  files: string[];
  confidence: 'high' | 'medium' | 'low';
  fixCommits: { hash: string; subject: string; date: number }[];
}

export interface BugAnalysis {
  fixCommitsFound: number;
  fixCommitsAnalysed: number;
  suspects: Suspect[];
  note: string;
}

export interface RepoMeta {
  name: string;
  url?: string;
  description?: string | null;
  stars?: number;
  defaultBranch?: string;
  language?: string | null;
  branches?: number;
  openPullRequests?: number;
  mergedPullRequests?: number;
  source: 'url' | 'github' | 'zip';
}

export interface Capabilities {
  history: boolean;
  /** Human-readable list of what is missing and why. */
  missing: string[];
}

export interface Report {
  id: string;
  generatedAt: number;
  meta: RepoMeta;
  capabilities: Capabilities;
  summary: {
    files: number;
    loc: number;
    commits: number | null;
    contributors: number | null;
    firstCommit: number | null;
    lastCommit: number | null;
    commitsAnalysed: number | null;
    truncated: boolean;
    cycles: number;
    dormantFiles: number | null;
    busFactorOneFiles: number | null;
    headline: string[];
  };
  hotspots: Hotspot[];
  graph: DependencyGraph;
  history: {
    files: FileHistory[];
    coChanges: CoChange[];
    dormant: { path: string; lastChange: number; daysIdle: number; loc: number; dependents: number }[];
    contributors: Contributor[];
    timeline: TimelinePoint[];
    milestones: Milestone[];
    directories: { names: string[]; months: string[]; series: number[][] };
  } | null;
  bugs: BugAnalysis | null;
  recommendations: { title: string; detail: string; files: string[]; priority: 'high' | 'medium' | 'low' }[];
}

export type ProgressFn = (stage: string, pct: number) => void;
