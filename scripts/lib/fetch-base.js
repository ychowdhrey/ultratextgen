'use strict';
/**
 * fetch-base.js: how a diff-scoped gate fetches a base it cannot find, without
 * damaging the clone it runs in.
 *
 * A gate that diffs merge-base..HEAD and finds its base ref (origin/main)
 * missing fetches it and tries again. Until 2026-12-08, 21 gates did that
 * with `git fetch --depth=200 origin <branch>`. A depth fetch writes a new
 * shallow boundary wherever its 200th commit lands, even inside history the
 * clone already holds. Measured on fixture repositories:
 *
 *   - a FULL clone made with --single-branch became shallow, and HEAD's own
 *     history was cut from 261 commits to 201. The bare branch name still
 *     created no origin/main, because a single-branch clone's refspec maps
 *     only its own branch, so the gate reported UNKNOWN after the damage;
 *   - a shallow clone deepened to 260 commits (`git fetch --deepen`, which
 *     CLAUDE.md asks for before trusting a first-add date) was cut back to 201;
 *   - a shallow clone 340 commits behind main received main's newest 200
 *     commits and still had no merge base, so the gate reported UNKNOWN on a
 *     base it had just fetched.
 *
 * So no gate fetches with --depth. A full clone fetches the branch with no
 * depth: only the missing commits travel and the clone stays full. A shallow
 * clone fetches with --deepen=200, which moves its boundary 200 commits further
 * back and never forward, and so reaches a fork point a depth fetch misses.
 * The refspec is explicit either way, so origin/<branch> exists afterwards
 * whatever refspec the clone was made with.
 *
 *   const { fetchBaseArgs } = require('./lib/fetch-base');
 *   git(fetchBaseArgs(ROOT, branch), { stdio: 'ignore' });   // the gate's own git()
 *
 * The Python gates run it as a command, so the rule has one definition:
 *
 *   node scripts/lib/fetch-base.js <branch>     exit 0 once origin/<branch> resolves
 *
 * Tested by scripts/lib/fetch-base.test.js, which also fails if any script
 * under scripts/ fetches with --depth again.
 */
const { execFileSync } = require('child_process');

const DEEPEN = 200;

function isShallow(cwd) {
  return execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd, encoding: 'utf8' }).trim() === 'true';
}

// The fetch for one clone, by whether that clone is shallow. Pure, for tests.
function argsFor(branch, shallow) {
  const refspec = `+refs/heads/${branch}:refs/remotes/origin/${branch}`;
  return shallow ? ['fetch', `--deepen=${DEEPEN}`, 'origin', refspec] : ['fetch', 'origin', refspec];
}

// The `git` arguments that fetch origin/<branch> into the clone at `cwd`.
function fetchBaseArgs(cwd, branch) {
  return argsFor(branch, isShallow(cwd));
}

module.exports = { fetchBaseArgs, argsFor, isShallow, DEEPEN };

if (require.main === module) {
  const branch = process.argv[2];
  if (!branch) {
    console.error('usage: node scripts/lib/fetch-base.js <branch>');
    process.exit(2);
  }
  try {
    execFileSync('git', fetchBaseArgs(process.cwd(), branch), { stdio: ['ignore', 'ignore', 'pipe'] });
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `origin/${branch}^{commit}`], { stdio: 'ignore' });
  } catch (e) {
    console.error(`could not fetch origin/${branch}: ${String(e.stderr || e.message).trim().split('\n').pop()}`);
    process.exit(1);
  }
}
