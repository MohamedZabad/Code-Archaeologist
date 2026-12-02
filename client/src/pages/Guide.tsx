import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';

interface Item { term: string; means: ReactNode; use: ReactNode }
interface Section { id: string; title: string; question: string; items: Item[]; footnote?: ReactNode }

const SECTIONS: Section[] = [
  {
    id: 'header', title: 'The numbers at the top', question: 'How big is this project, and how many people built it?',
    items: [
      { term: 'Source files and lines', means: 'JavaScript and TypeScript files, and their lines of code with blank lines and comments left out.', use: 'Gives the size of the project, which changes how you approach it.' },
      { term: 'Commits', means: 'Saved changes in the history, merges excluded. When it says "latest N analysed", only the newest 5,000 were read.', use: 'Shows how much history the findings rest on. More history means more reliable patterns.' },
      { term: 'Contributors', means: 'Distinct people who committed, matched by email address.', use: 'Tells you whether this is one person\'s project or a team effort.' },
      { term: 'Import cycles', means: 'Groups of files that import each other in a loop.', use: 'A high number means the code is tangled and hard to test in pieces.' },
    ],
  },
  {
    id: 'hotspots', title: 'Risk hotspots', question: 'Which files are dangerous to modify?',
    items: [
      { term: 'Score and level', means: 'A number from 0 to 100 that combines how often a file changes, how complex it is, and how many files depend on it. 75 or more is critical, 55 or more high, 35 or more medium.', use: 'Start at the top of the list. Each factor alone is normal; all three together is where a small edit causes a big surprise.' },
      { term: 'Complexity', means: 'Cyclomatic complexity: the number of decision points in the file, counting if, loops, switch cases, catch, ?: and && || ??.', use: 'A high number means many paths to test and many ways to get it wrong. Consider splitting the file.' },
      { term: 'Changes and recent changes', means: 'How many commits touched the file, and how many of those were in the 90 days before the latest commit.', use: 'A file that keeps changing is one that keeps being extended or keeps being wrong.' },
      { term: 'Dependents', means: 'Files that would be affected by a change here, directly or through other files.', use: 'A big number means a change reaches far. Add tests before editing.' },
      { term: 'Bug-fix commits', means: 'Commits that touched the file and whose message looks like a fix. Cosmetic fixes such as typos and lint are ignored.', use: 'The same area keeps breaking. Read those fixes before you edit.' },
      { term: 'People covering half the changes', means: 'The smallest number of authors who made at least half of the changes. A 1 means a single person did.', use: 'If that person leaves, nobody understands the file. Pair or review there.' },
      { term: 'Suggested first step', means: 'A short action built from the file\'s own numbers, such as split it, add tests, read past fixes, or break a cycle.', use: 'Turns the score into something you can do this week.' },
      { term: 'Scatter plot', means: 'Each dot is a file: changes across, complexity up, dot size is dependents.', use: 'Big dots in the top right are the files to worry about.' },
    ],
    footnote: 'Tests, examples and fixtures are left out of the ranking, because changing them is rarely what makes a codebase dangerous.',
  },
  {
    id: 'dependencies', title: 'Dependencies', question: 'How do files depend on each other?',
    items: [
      { term: 'Dot size', means: 'How many files depend on that file.', use: 'Bigger dots are load-bearing: a change there reaches further.' },
      { term: 'Outlined dot and red line', means: 'The file is part of a circular import, and the red line is the loop.', use: 'These files can\'t be understood or tested on their own. Moving the shared piece into its own module usually breaks the loop.' },
      { term: 'Colour', means: 'Either by risk level or by top-level folder.', use: 'Risk colours show where danger clusters. Folder colours show how modules connect.' },
      { term: 'Imported by and Imports', means: 'For the selected file, which files use it and which files it uses.', use: 'Tells you who to check after a change, and what the file leans on.' },
      { term: 'Affected by a change', means: 'The count of dependents including dependents of dependents.', use: 'The realistic reach of an edit, not just the files next door.' },
      { term: 'Outside packages used most', means: 'Third-party packages and the number of files that import each.', use: 'Shows what the project really depends on, and which package would hurt most to replace.' },
    ],
  },
  {
    id: 'evolution', title: 'Evolution', question: 'How did the project get here?',
    items: [
      { term: 'Layered chart', means: 'Commits per quarter in the six most active folders. For histories shorter than four quarters it shows stacked columns.', use: 'A thick layer is where the work happened in that period. You can see focus shift from one part of the code to another.' },
      { term: 'Commits per month and source files', means: 'Bars for commits each month, and a line for how many source files existed.', use: 'Shows growth, quiet spells and bursts of activity.' },
      { term: 'Year by year', means: 'Commits, lines added and lines removed per year.', use: 'A lot removed means cleanup or a rewrite.' },
      { term: 'Milestones', means: 'First commit, largest single change, busiest month, longest quiet spell and latest commit.', use: 'The landmarks of the project\'s story.' },
    ],
  },
  {
    id: 'bugs', title: 'Bug origins', question: 'Which earlier changes probably caused later bug fixes?',
    items: [
      { term: 'Fix commits found and traced', means: 'How many commits look like bug fixes from their message, and how many of the newest 100 were examined.', use: 'Tells you how much evidence is behind the list.' },
      { term: 'Suspect commit', means: 'An earlier commit whose lines were later rewritten by fixes. Found by taking the lines each fix removed and using git blame to see who wrote them.', use: 'A place to look when you want to know why an area is fragile.' },
      { term: 'Confidence', means: 'High when three or more fixes trace back to the commit, medium for two, low for one.', use: 'Trust high-confidence suspects more. Treat low ones as hints.' },
      { term: 'Later fixes, lines and days', means: 'How many fixes point at the commit, how many of its lines they changed, and the typical delay before the bug was fixed.', use: 'A long delay means the bug sat unnoticed.' },
    ],
    footnote: 'This is an estimate. It relies on commit messages and git blame, which can\'t see intent, so treat the list as places to look, not verdicts.',
  },
  {
    id: 'forensics', title: 'Forensics', question: 'Who knows the code, and what is being forgotten?',
    items: [
      { term: 'Who changes the most code', means: 'Commits per person, and each person\'s share of line changes in files that still exist.', use: 'Shows who knows the codebase and who owns which parts.' },
      { term: 'Files only one person really knows', means: 'Frequently changed files where one author made most of the changes.', use: 'Pair, review or document these files.' },
      { term: 'Untouched for months', means: 'Files with no change for six months before the latest commit, listed with the most depended-on first.', use: 'Each is either solid or feared. Check which before the next change lands.' },
      { term: 'Files that change together', means: 'Pairs of files that share many commits. "None" under Link in code means neither imports the other.', use: 'A pair with no link has a hidden connection, such as a shared format or a copied constant. Changing one and forgetting the other is a likely bug.' },
    ],
  },
  {
    id: 'zip', title: 'ZIP uploads', question: 'What changes when there is no history?',
    items: [
      { term: 'What you still get', means: 'The dependency map, circular imports, complexity, and a risk ranking based on complexity and dependents.', use: 'A quick structural check of code you have on disk.' },
      { term: 'What is missing', means: 'The timeline, contributors, change counts, dormant files, hidden coupling and bug tracing.', use: 'Connect the repository by URL or GitHub account to see them.' },
    ],
  },
];

export function Guide() {
  const { hash } = useLocation();
  useEffect(() => {
    document.title = 'How to read a report: Code Archaeologist';
    const id = decodeURIComponent(hash.slice(1));
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
  }, [hash]);

  return (
    <main id="main" className="page guide">
      <p className="crumb"><Link to="/">Home</Link></p>
      <h1>How to read a report</h1>
      <p className="lede">Every number in a report answers a question a developer asks before changing code. This page explains each one and what to do with it.</p>
      <nav aria-label="Guide sections"><ul className="guidenav">{SECTIONS.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.title}</a></li>)}</ul></nav>

      {SECTIONS.map((s) => (
        <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="guidesec">
          <h2 id={`${s.id}-h`}>{s.title}</h2>
          <p className="question">{s.question}</p>
          <dl className="terms">
            {s.items.map((it) => (
              <div key={it.term}>
                <dt>{it.term}</dt>
                <dd><span className="k">What it means</span>{it.means}</dd>
                <dd><span className="k">What to do with it</span>{it.use}</dd>
              </div>
            ))}
          </dl>
          {s.footnote && <p className="note guidenote">{s.footnote}</p>}
        </section>
      ))}
    </main>
  );
}
