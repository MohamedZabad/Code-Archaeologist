# Code Archaeologist

Connect a GitHub repository (or upload a ZIP) and find out why the code is hard to change. It combines repository analytics, code parsing, dependency analysis and history forensics into one report. It is not a stats dashboard: every number is tied to a file, a reason and a suggested first step.

## What it does

| Analysis | How it works |
| --- | --- |
| **Risk hotspots** | Scores each file on change frequency, cyclomatic complexity and dependency centrality (files affected by a change, found by walking the import graph backwards). Percentile ranks keep one huge file from flattening the rest. Tests and examples are excluded. |
| **Dependency graph** | Parses every `.js/.jsx/.ts/.tsx` file with the TypeScript compiler API. Resolves relative imports, `index` files, ESM `.js` to `.ts`, and `tsconfig` paths. Finds circular imports with Tarjan's algorithm and ranks files with PageRank. Interactive canvas graph. |
| **Evolution timeline** | Commits, contributors and file counts per month, a stacked "strata" chart of which folders were active per quarter, yearly totals and milestones. |
| **Bug-introducing changes** | A simplified SZZ: finds bug-fix commits from their messages, takes the lines each fix removed, uses `git blame` on the parent commit and counts which earlier commits wrote them. Reported as an estimate, with confidence by number of fixes. |
| **Forensics** | Who changes the most code, files only one person really knows (bus factor), files untouched for six months that others depend on, and files that change together without importing each other (hidden coupling). |

## Ways to connect

- **Public GitHub URL**: full history, no login.
- **GitHub account** (OAuth): pick from your repositories, private ones opt-in. The token stays on the server in an in-memory session; the browser only holds an opaque HttpOnly cookie.
- **ZIP upload**: structure only. The site says up front that the timeline, ownership, change frequency, dormant files, hidden coupling and bug tracing are unavailable, and reports repeat this on the affected tabs.

## Run it

```bash
npm install
npm run dev        # API on :4000, web on :5173
npm test           # engine tests
npm run analyze -w server -- https://github.com/expressjs/express   # CLI, prints JSON
```

Needs Node 22 and `git` on the PATH. See `server/.env.example` and `DEPLOY.md`.

## Security notes

- Only `https://github.com/owner/repo` (or `owner/repo`) is accepted; anything else is rejected before git runs. Git is called without a shell, with hooks, fsmonitor and `file://` disabled.
- Cloned repositories are never executed or installed. They are read as text, then deleted.
- ZIPs: 50 MB upload cap, 30,000 entry cap, per-file and total size caps, path traversal and absolute paths skipped, symlinks skipped, only source files and `tsconfig` extracted, any `.git` folder ignored.
- Reports for signed-in and ZIP analyses are only served to the session that created them. Reports expire after two hours.
- Helmet CSP (no inline scripts, self-hosted fonts), rate limits on starting analyses, job queue cap, repository size cap, clone timeout.

## Limits

JavaScript and TypeScript only for code analysis (history analysis works for any repo). The latest 5,000 non-merge commits are read. Complexity is cyclomatic and structural; it does not run the code. Dynamic imports with computed names cannot be resolved. Bug tracing depends on commit messages.
