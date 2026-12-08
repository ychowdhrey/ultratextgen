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
 *   - a shallow clone 340 commits behind main downloaded main's newest 200
 *     commits and still had no merge base with them, so the gate reported
 *     UNKNOWN after the download.
 *
 * A FULL clone fetches the branch with no depth and an explicit refspec: only
 * the commits the clone lacks travel, the clone stays full, and origin/<branch>
 * exists afterwards whatever refspec the clone was made with. CI checks out
 * full history, so this is the only path CI can take. When HEAD shares no
 * history with the base, the commits it lacks are the base's whole history:
 * they all travel and the gate still finds no merge base, so it reports
 * UNKNOWN after the download (case 10 of the test). That cannot be known
 * before fetching, and a full clone loses nothing to it.
 *
 * A SHALLOW clone is not fetched into. Every fetch there either writes a
 * shallow boundary or has no bound, and both were measured doing harm:
 *   - --deepen=200 registers new shallow commits 200 below the current
 *     boundary, so a ref the clone holds deeper than that is cut (a fully
 *     fetched side branch went from 303 commits to 112, and HEAD, which had
 *     merged it, from 314 to 214);
 *   - a fetch with no depth, or a deepen that never meets the base's history,
 *     brings down the base's whole history when HEAD shares none of it (a
 *     10-commit clone took in all 300 of a fixture's main; main's full history
 *     here is about 4 GiB) and the gate still has no merge base.
 * So a shallow clone that already has origin/<branch> uses it as it is, and
 * one without it is refused: the gate reports UNKNOWN and prints the error's
 * message, which names the fetch to run by hand, and the one more fetch to
 * run if HEAD's own history stops above the commit where it left the base.
 * The module itself prints nothing, so the remedy appears once.
 *
 *   const { fetchBase } = require('./lib/fetch-base');
 *   fetchBase(ROOT, branch);   // throws when origin/<branch> cannot be had; the message is the remedy
 *
 * The Python gates run it as a command, so the rule has one definition:
 *
 *   node scripts/lib/fetch-base.js <branch>     exit 0 once origin/<branch> resolves,
 *                                               else exit 1 with the reason on stderr
 *
 * Tested by scripts/lib/fetch-base.test.js, which also sweeps scripts/ for a
 * fetch or pull written with --depth, --shallow-since or --shallow-exclude.
 */
const { execFileSync } = require('child_process');

function refspec(branch) {
  return `+refs/heads/${branch}:refs/remotes/origin/${branch}`;
}

// The one fetch a gate runs, in a full clone: no depth, an explicit refspec.
function fetchArgs(branch) {
  return ['fetch', 'origin', refspec(branch)];
}

function isShallow(cwd, env) {
  return execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd, env, encoding: 'utf8' }).trim() === 'true';
}

function resolves(cwd, ref, env) {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd, env, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// What a shallow clone is told to run instead. The second fetch is for a
// clone whose own history stops above the commit where HEAD left the base:
// the first fetch brings the base, and only HEAD's missing commits are left.
// Not `--deepen`: in that clone the base just fetched is held deeper than
// HEAD's boundary, and a deepen cuts a ref held deeper (see the test).
function shallowAdvice(branch) {
  return `origin/${branch} is missing and this clone is shallow, so the gate does not fetch it: `
    + 'in a shallow clone a fetch either cuts history the clone holds or can bring down the base\'s whole history. '
    + `Fetch it yourself, then run the gate again: \`git fetch origin ${refspec(branch)}\`. `
    + `If the gate then finds no merge base, this clone's history stops above the commit where HEAD left ${branch}, `
    + 'and `git fetch --unshallow` fetches the rest of every branch it tracks.';
}

// The first line of git's stderr that names the cause, else its last line.
function gitReason(e) {
  const lines = String((e && (e.stderr || e.message)) || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.find((l) => /^(fatal|error):/.test(l)) || lines[lines.length - 1] || 'git failed';
}

// Make origin/<branch> resolve in the clone at `cwd`. A full clone fetches it.
// A shallow clone fetches nothing: it uses the ref if it has one, and
// otherwise throws an error whose message is the remedy. A fetch git refuses
// throws too, so a gate's existing catch reports UNKNOWN and prints the
// message.
function fetchBase(cwd, branch, env) {
  if (isShallow(cwd, env)) {
    if (resolves(cwd, `origin/${branch}`, env)) return;
    const err = new Error(shallowAdvice(branch));
    err.shallow = true;
    throw err;
  }
  execFileSync('git', fetchArgs(branch), { cwd, env, stdio: ['ignore', 'ignore', 'pipe'] });
}

module.exports = { fetchBase, fetchArgs, isShallow, resolves, shallowAdvice, gitReason };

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
    console.error(e.shallow ? `fetch-base: ${e.message}` : `fetch-base: could not fetch origin/${branch}: ${gitReason(e)}`);
    process.exit(1);
  }
}
