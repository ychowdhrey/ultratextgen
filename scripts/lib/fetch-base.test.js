#!/usr/bin/env node
'use strict';
/**
 * fetch-base.js keeps the clone it fetches into, and no gate fetches a base
 * any other way.
 *
 * Every case runs on throwaway repositories under the OS temp directory, built
 * from local upstreams with --no-local, so nothing here touches the network or
 * this checkout. Each case is a clone shape a diff-scoped gate meets when
 * origin/main is missing:
 *
 *   1. a full clone made with --single-branch (a developer's clone of a branch):
 *      fetched, and still full;
 *   2. a shallow clone deepened past the base (a session that ran
 *      `git fetch --deepen` before trusting a first-add date): not fetched into;
 *   3. a shallow clone whose fork point is 340 commits behind main: not fetched into;
 *   4. a full clone whose remote lacks the base: the fetch fails, nothing changes;
 *   5. the command the Python gates run;
 *   6. a shallow clone that also holds a side branch's full history and has
 *      merged it into HEAD: not fetched into, so nothing is cut;
 *   7. a shallow clone of a branch that shares no history with main: not
 *      fetched into, so nothing is downloaded;
 *   8. a linked worktree of a full clone: fetched, like the clone itself.
 *
 * "Not fetched into" is checked as: the call throws (the gate reports UNKNOWN),
 * the shallow file is byte-identical, and the clone holds the same commits and
 * refs as before.
 *
 * Measured on 2026-12-08 against the fetch the gates used before this module,
 * `git fetch --depth=200 origin <branch>`: case 1 left the clone shallow with
 * HEAD's history cut from 261 commits to 201 and no origin/main; case 2 cut
 * 260 commits to 201; case 3 downloaded main's newest 200 commits and still
 * had no merge base with them. Two
 * earlier versions of this module fetched into shallow clones too: deepening
 * one straight away cut case 6's side branch from 303 commits to 112 and HEAD
 * from 314 to 214, and either version brought down all of case 7's base.
 *
 * The fixtures run with the caller's repository environment removed (GIT_DIR
 * and the rest, which git sets for hooks, `rebase -x` and `!` aliases), an
 * empty global config and no hooks, so they cannot write into this checkout.
 *
 * The sweep at the end fails if any script under scripts/ passes --depth to a
 * `git fetch` or `git pull` again, so a gate copied from an old one cannot
 * bring it back.
 *
 *   node scripts/lib/fetch-base.test.js      (exit 1 on any failure)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

// Before anything runs git: drop the variables that point git at another
// repository, so every fixture command acts on its own throwaway directory.
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE', 'GIT_PREFIX', 'GIT_TEMPLATE_DIR', 'GIT_QUARANTINE_PATH']) {
  delete process.env[k];
}

const { fetchBase, fetchArgs } = require('./fetch-base');

const REPO = path.resolve(__dirname, '..', '..');
const CLI = path.join(__dirname, 'fetch-base.js');
const FAILS = [];
function expect(cond, msg, detail) {
  console.log((cond ? '  ok   ' : '  FAIL ') + msg + (cond || detail === undefined ? '' : `\n       ${detail}`));
  if (!cond) FAILS.push(msg);
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-base-test-'));
const EMPTY_CONFIG = path.join(TMP, 'empty-gitconfig');
fs.writeFileSync(EMPTY_CONFIG, '');
const ENV = Object.assign({}, process.env, {
  GIT_AUTHOR_NAME: 'fetch-base-test', GIT_AUTHOR_EMAIL: 'probe@example.invalid',
  GIT_COMMITTER_NAME: 'fetch-base-test', GIT_COMMITTER_EMAIL: 'probe@example.invalid',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: EMPTY_CONFIG, GIT_TERMINAL_PROMPT: '0'
});
const git = (cwd, ...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', '-c', 'core.hooksPath=/dev/null', ...a],
  { cwd, env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const count = (cwd, rev) => Number(git(cwd, 'rev-list', '--count', rev));
const held = (cwd) => Number(git(cwd, 'rev-list', '--count', '--all'));
const refs = (cwd) => git(cwd, 'for-each-ref', '--format=%(refname) %(objectname)');
const shallowFile = (cwd) => {
  const p = path.resolve(cwd, git(cwd, 'rev-parse', '--git-path', 'shallow'));
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
};
const shallow = (cwd) => git(cwd, 'rev-parse', '--is-shallow-repository') === 'true';
const resolves = (cwd, ref) => spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd, env: ENV }).status === 0;
const mergeBase = (cwd) => spawnSync('git', ['merge-base', 'HEAD', 'origin/main'], { cwd, env: ENV }).status === 0;
const snapshot = (cwd) => ({ held: held(cwd), refs: refs(cwd), shallow: shallowFile(cwd) });

function commits(cwd, prefix, n) {
  for (let i = 1; i <= n; i += 1) git(cwd, 'commit', '-q', '--allow-empty', '-m', `${prefix}${i}`);
}

// The fetch a gate runs: true when it fetched, false when it threw (the gate
// then reports UNKNOWN). What it prints is kept for the checks, not shown.
let lastStderr = '';
function gateFetch(cwd, branch) {
  const write = process.stderr.write;
  lastStderr = '';
  process.stderr.write = (chunk) => { lastStderr += chunk; return true; };
  try { fetchBase(cwd, branch, ENV); return true; } catch { return false; } finally { process.stderr.write = write; }
}

// A shallow clone the gate must leave exactly as it found it.
function expectRefused(dir, label) {
  const before = snapshot(dir);
  expect(!gateFetch(dir, 'main'), `${label}: the gate does not fetch, and reports UNKNOWN`);
  expect(/this clone is shallow/.test(lastStderr) && lastStderr.includes('git fetch origin +refs/heads/main:refs/remotes/origin/main'),
    `${label}: it prints the fetch to run by hand`, JSON.stringify(lastStderr));
  const after = snapshot(dir);
  expect(after.shallow === before.shallow, `${label}: the shallow boundary is unchanged`);
  expect(after.held === before.held, `${label}: no commit was downloaded or cut (${before.held})`, `now ${after.held}`);
  expect(after.refs === before.refs, `${label}: no ref changed`);
}

try {
  // Upstream A: main of 260 commits, `feature` one commit past main's tip.
  const upA = path.join(TMP, 'up-a');
  fs.mkdirSync(upA);
  git(upA, 'init', '-q', '-b', 'main');
  commits(upA, 'c', 260);
  git(upA, 'checkout', '-q', '-b', 'feature');
  commits(upA, 'f', 1);
  // Upstream B: `old` forks from main at commit 60; main runs on to 400.
  const upB = path.join(TMP, 'up-b');
  fs.mkdirSync(upB);
  git(upB, 'init', '-q', '-b', 'main');
  commits(upB, 'c', 60);
  git(upB, 'checkout', '-q', '-b', 'old');
  commits(upB, 'o', 3);
  git(upB, 'checkout', '-q', 'main');
  commits(upB, 'c', 340);
  // Upstream C: main of 400 commits; `old` forks at commit 300 and adds 3;
  // `feat` is one commit past main's tip.
  const upC = path.join(TMP, 'up-c');
  fs.mkdirSync(upC);
  git(upC, 'init', '-q', '-b', 'main');
  commits(upC, 'c', 300);
  git(upC, 'checkout', '-q', '-b', 'old');
  commits(upC, 'o', 3);
  git(upC, 'checkout', '-q', 'main');
  commits(upC, 'c', 100);
  git(upC, 'checkout', '-q', '-b', 'feat');
  commits(upC, 'f', 1);
  // Upstream D: main of 300 commits; `unrelated` has 20 commits from its own root.
  const upD = path.join(TMP, 'up-d');
  fs.mkdirSync(upD);
  git(upD, 'init', '-q', '-b', 'main');
  commits(upD, 'c', 300);
  git(upD, 'checkout', '-q', '--orphan', 'unrelated');
  commits(upD, 'u', 20);

  const clone = (up, name, ...opts) => {
    const dir = path.join(TMP, name);
    git(TMP, 'clone', '-q', '--no-local', ...opts, up, dir);
    return dir;
  };

  console.log('fetch-base: the fetch');
  expect(JSON.stringify(fetchArgs('main')) === JSON.stringify(['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main']),
    'a full clone fetches with no depth and an explicit refspec', JSON.stringify(fetchArgs('main')));

  console.log('\n1. a full --single-branch clone of feature, origin/main missing');
  {
    const dir = clone(upA, 'full', '--single-branch', '--branch', 'feature');
    const before = count(dir, 'HEAD');
    expect(!shallow(dir) && !resolves(dir, 'origin/main'), `starts full (${before} commits) with no origin/main`);
    expect(gateFetch(dir, 'main'), 'the fetch succeeds');
    expect(!shallow(dir), 'the clone is still full', 'it was made shallow');
    expect(count(dir, 'HEAD') === before, `HEAD keeps its ${before} commits`, `now ${count(dir, 'HEAD')}`);
    expect(resolves(dir, 'origin/main'), 'origin/main exists afterwards');
    expect(mergeBase(dir), 'HEAD and origin/main have a merge base');
  }

  console.log('\n2. a shallow clone deepened past the base, origin/main missing');
  {
    const dir = clone(upA, 'deepened', '--depth=10', '--branch', 'feature');
    git(dir, 'fetch', '-q', '--deepen=250', 'origin', 'feature');
    expect(shallow(dir) && count(dir, 'HEAD') > 200 && !resolves(dir, 'origin/main'), `starts shallow and deepened to ${count(dir, 'HEAD')} commits, no origin/main`);
    expectRefused(dir, 'deepened');
  }

  console.log('\n3. a shallow clone forked 340 commits behind main');
  {
    const dir = clone(upB, 'diverged', '--depth=10', '--branch', 'old');
    expect(shallow(dir) && !resolves(dir, 'origin/main'), 'starts shallow with no origin/main');
    expectRefused(dir, 'diverged');
  }

  console.log('\n4. a full clone whose remote does not have the base');
  {
    const dir = clone(upA, 'missing', '--single-branch', '--branch', 'feature');
    const before = snapshot(dir);
    let threw = false;
    try { fetchBase(dir, 'no-such-branch', ENV); } catch { threw = true; }
    expect(threw, 'the fetch fails, so the gate reports UNKNOWN');
    const after = snapshot(dir);
    expect(!shallow(dir) && after.held === before.held && after.refs === before.refs, 'and leaves the clone as it was');
  }

  console.log('\n5. the command the Python gates run');
  {
    const dir = clone(upA, 'cli', '--single-branch', '--branch', 'feature');
    const ok = spawnSync(process.execPath, [CLI, 'main'], { cwd: dir, env: ENV, encoding: 'utf8' });
    expect(ok.status === 0 && resolves(dir, 'origin/main') && !shallow(dir), 'fetch-base.js main: exit 0, origin/main resolves, clone still full', `exit ${ok.status}: ${ok.stderr}`);
    const bad = spawnSync(process.execPath, [CLI, 'no-such-branch'], { cwd: dir, env: ENV, encoding: 'utf8' });
    expect(bad.status === 1 && /could not fetch origin\/no-such-branch: fatal: /.test(bad.stderr),
      'fetch-base.js <missing>: exit 1, naming git\'s fatal line', `exit ${bad.status}: ${bad.stderr}`);
    const none = spawnSync(process.execPath, [CLI], { cwd: dir, env: ENV, encoding: 'utf8' });
    expect(none.status === 2, 'fetch-base.js with no branch: exit 2', `exit ${none.status}`);
    const sdir = clone(upA, 'cli-shallow', '--depth=10', '--single-branch', '--branch', 'feature');
    const before = snapshot(sdir);
    const sh = spawnSync(process.execPath, [CLI, 'main'], { cwd: sdir, env: ENV, encoding: 'utf8' });
    const after = snapshot(sdir);
    expect(sh.status === 1 && /this clone is shallow/.test(sh.stderr) && after.held === before.held && after.shallow === before.shallow,
      'fetch-base.js main in a shallow clone: exit 1 with the fetch to run, clone unchanged', `exit ${sh.status}: ${sh.stderr}`);
  }

  console.log('\n6. a shallow clone holding a side branch in full, merged into HEAD');
  {
    const dir = clone(upC, 'side', '--depth=10', '--single-branch', '--branch', 'feat');
    git(dir, 'fetch', '-q', 'origin', '+refs/heads/old:refs/remotes/origin/old');
    // The shared ancestor lies below this clone's boundary, so to git the two
    // histories look unrelated; HEAD then holds old's 303 commits as its own.
    git(dir, 'merge', '-q', '--no-ff', '--no-edit', '--allow-unrelated-histories', 'origin/old');
    const side = count(dir, 'origin/old');
    const head = count(dir, 'HEAD');
    expect(shallow(dir) && side === 303 && !resolves(dir, 'origin/main'), `starts shallow, origin/old in full (${side} commits), HEAD ${head}, no origin/main`);
    expectRefused(dir, 'side branch');
    expect(count(dir, 'origin/old') === side && count(dir, 'HEAD') === head, `origin/old keeps ${side} commits and HEAD ${head}`,
      `origin/old ${count(dir, 'origin/old')}, HEAD ${count(dir, 'HEAD')}`);
  }

  console.log('\n7. a shallow clone of a branch with no history in common with main');
  {
    const dir = clone(upD, 'unrelated', '--depth=10', '--single-branch', '--branch', 'unrelated');
    expect(shallow(dir) && held(dir) === 10 && !resolves(dir, 'origin/main'), 'starts as 10 commits with no origin/main');
    expectRefused(dir, 'unrelated');
  }

  console.log('\n8. a linked worktree of a full clone');
  {
    const dir = clone(upA, 'linked', '--single-branch', '--branch', 'feature');
    const wt = path.join(TMP, 'linked-wt');
    git(dir, 'worktree', 'add', '-q', '-b', 'topic', wt);
    expect(!shallow(wt) && !resolves(wt, 'origin/main'), 'the worktree reads as full, with no origin/main');
    expect(gateFetch(wt, 'main'), 'the fetch succeeds');
    expect(resolves(wt, 'origin/main') && resolves(dir, 'origin/main') && mergeBase(wt) && !shallow(dir),
      'origin/main exists for the worktree and its clone, with a merge base, and the clone is still full');
  }
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log('\n9. no script fetches or pulls a base with --depth');
{
  // A fetch or pull written as code, not prose: a quoted argv element
  // ('fetch', "pull") or a `git [-C dir] fetch` command line, then --depth
  // within a few hundred characters, so an argv split over lines or built up
  // in a variable is caught as well as a one-line call.
  const DEPTH_FETCH = /(?:['"`](?:fetch|pull)['"`]|\bgit(?:\s+-[Cc]\s+\S+)*\s+(?:fetch|pull)\b)[\s\S]{0,300}?--depth\b/g;
  const offenders = [];
  let scanned = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { if (ent.name !== '__pycache__' && ent.name !== 'node_modules') walk(p); continue; }
      // This test and the module name the old fetch in their prose; the module's
      // own arguments are checked by cases 1-8.
      if (!/\.(js|mjs|cjs|py|sh)$/.test(ent.name) || p === __filename || p === CLI) continue;
      scanned += 1;
      const text = fs.readFileSync(p, 'utf8');
      for (const m of text.matchAll(DEPTH_FETCH)) {
        const line = text.slice(0, m.index).split('\n').length;
        offenders.push(`${path.relative(REPO, p)}:${line}: ${m[0].replace(/\s+/g, ' ').slice(0, 120)}`);
      }
    }
  };
  walk(path.join(REPO, 'scripts'));
  expect(scanned > 100, `the sweep read the scripts directory (${scanned} files)`);
  expect(!offenders.length, 'no git fetch or pull passes --depth (use scripts/lib/fetch-base.js)', offenders.join('\n       '));
}

console.log(`\nfetch-base: ${FAILS.length} failure(s)`);
process.exit(FAILS.length ? 1 : 0);
