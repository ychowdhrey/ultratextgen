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
 * So no gate fetches with --depth. Every clone first fetches the branch with
 * no depth and an explicit refspec. That fetch writes no shallow boundary, so
 * it cannot cut history the clone holds; a full clone stays full, and
 * origin/<branch> exists afterwards whatever refspec the clone was made with.
 *
 * Only a shallow clone that still has no merge base with HEAD after that fetch
 * (HEAD's own history stops above the fork point, as in a depth-1 clone of a
 * branch with commits of its own) fetches again with --deepen=200. That second
 * fetch is the one that can cut: it registers new shallow commits 200 below
 * the current boundary, and a ref whose history the clone holds deeper than
 * that loses what lies below them (measured: a fully fetched side branch went
 * from 303 commits to 112). Fetching with no depth first did not cost more:
 * on two fixtures a deepen fetch sent the same commits plus 200 below each
 * boundary (273 new commits against 73, and 723 against 523).
 *
 *   const { fetchBase } = require('./lib/fetch-base');
 *   fetchBase(ROOT, branch);   // throws when git fails, like the gate's own git()
 *
 * The Python gates run it as a command, so the rule has one definition:
 *
 *   node scripts/lib/fetch-base.js <branch>     exit 0 once origin/<branch> resolves
 *
 * Tested by scripts/lib/fetch-base.test.js, which also fails if any script
 * under scripts/ fetches with --depth again.
 */
const { execFileSync, spawnSync } = require('child_process');

const DEEPEN = 200;

function refspec(branch) {
  return `+refs/heads/${branch}:refs/remotes/origin/${branch}`;
}

// The fetch every clone runs first: no depth, so it never writes a shallow boundary.
function fetchArgs(branch) {
  return ['fetch', 'origin', refspec(branch)];
}

// The second fetch, for a shallow clone that still has no merge base.
function deepenArgs(branch) {
  return ['fetch', `--deepen=${DEEPEN}`, 'origin', refspec(branch)];
}

function isShallow(cwd, env) {
  return execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd, env, encoding: 'utf8' }).trim() === 'true';
}

function hasMergeBase(cwd, branch, env) {
  return spawnSync('git', ['merge-base', 'HEAD', `origin/${branch}`], { cwd, env, stdio: 'ignore' }).status === 0;
}

// Fetch origin/<branch> into the clone at `cwd`. Throws when a fetch fails, so
// a gate's existing catch reports UNKNOWN. Returns the fetches it ran, for tests.
function fetchBase(cwd, branch, env) {
  const run = (args) => execFileSync('git', args, { cwd, env, stdio: ['ignore', 'ignore', 'pipe'] });
  run(fetchArgs(branch));
  if (!isShallow(cwd, env) || hasMergeBase(cwd, branch, env)) return ['fetch'];
  run(deepenArgs(branch));
  return ['fetch', 'deepen'];
}

module.exports = { fetchBase, fetchArgs, deepenArgs, isShallow, hasMergeBase, DEEPEN };

if (require.main === module) {
  const branch = process.argv[2];
  if (!branch) {
    console.error('usage: node scripts/lib/fetch-base.js <branch>');
    process.exit(2);
  }
  try {
    fetchBase(process.cwd(), branch);
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `origin/${branch}^{commit}`], { stdio: 'ignore' });
  } catch (e) {
    console.error(`could not fetch origin/${branch}: ${String(e.stderr || e.message).trim().split('\n').pop()}`);
    process.exit(1);
  }
}
