#!/usr/bin/env node
'use strict';
/**
 * fetch-base.js keeps the clone it fetches into, and no gate fetches a base
 * any other way.
 *
 * Every case runs on throwaway repositories under the OS temp directory, built
 * from one local upstream with --no-local, so nothing here touches the
 * network or this checkout. Each case is a clone shape a diff-scoped gate
 * meets when origin/main is missing:
 *
 *   1. a full clone made with --single-branch (a developer's clone of a branch);
 *   2. a shallow clone deepened past the base (a session that ran
 *      `git fetch --deepen` before trusting a first-add date);
 *   3. a shallow clone whose fork point is 340 commits behind main;
 *   4. a base branch the remote does not have.
 *
 * Measured on 2026-12-08 against the fetch the gates used before this module,
 * `git fetch --depth=200 origin <branch>`: case 1 left the clone shallow with
 * HEAD's history cut from 261 commits to 201 and no origin/main; case 2 cut
 * 260 commits to 201; case 3 fetched main and still found no merge base.
 *
 * The sweep at the end fails if any script under scripts/ passes --depth to
 * `git fetch` again, so a gate copied from an old one cannot bring it back.
 *
 *   node scripts/lib/fetch-base.test.js      (exit 1 on any failure)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { fetchBaseArgs, argsFor } = require('./fetch-base');

const REPO = path.resolve(__dirname, '..', '..');
const CLI = path.join(__dirname, 'fetch-base.js');
const FAILS = [];
function expect(cond, msg, detail) {
  console.log((cond ? '  ok   ' : '  FAIL ') + msg + (cond || detail === undefined ? '' : `\n       ${detail}`));
  if (!cond) FAILS.push(msg);
}

const ENV = Object.assign({}, process.env, {
  GIT_AUTHOR_NAME: 'fetch-base-test', GIT_AUTHOR_EMAIL: 'probe@example.invalid',
  GIT_COMMITTER_NAME: 'fetch-base-test', GIT_COMMITTER_EMAIL: 'probe@example.invalid',
  GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0'
});
const git = (cwd, ...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...a], { cwd, env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const count = (cwd, rev) => Number(git(cwd, 'rev-list', '--count', rev));
const shallow = (cwd) => git(cwd, 'rev-parse', '--is-shallow-repository') === 'true';
const resolves = (cwd, ref) => spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd, env: ENV }).status === 0;
const mergeBase = (cwd) => spawnSync('git', ['merge-base', 'HEAD', 'origin/main'], { cwd, env: ENV }).status === 0;

function commits(cwd, prefix, n) {
  for (let i = 1; i <= n; i += 1) git(cwd, 'commit', '-q', '--allow-empty', '-m', `${prefix}${i}`);
}

// The fetch a gate runs, through its own git() the way the gates call it.
function gateFetch(cwd, branch) {
  try { execFileSync('git', fetchBaseArgs(cwd, branch), { cwd, env: ENV, stdio: 'ignore' }); return true; } catch { return false; }
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-base-test-'));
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

  const clone = (up, name, ...opts) => {
    const dir = path.join(TMP, name);
    git(TMP, 'clone', '-q', '--no-local', ...opts, up, dir);
    return dir;
  };

  console.log('fetch-base: the fetch is chosen by the clone');
  expect(JSON.stringify(argsFor('main', false)) === JSON.stringify(['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main']),
    'a full clone fetches with no depth and an explicit refspec', JSON.stringify(argsFor('main', false)));
  expect(JSON.stringify(argsFor('main', true)) === JSON.stringify(['fetch', '--deepen=200', 'origin', '+refs/heads/main:refs/remotes/origin/main']),
    'a shallow clone deepens by 200 with an explicit refspec', JSON.stringify(argsFor('main', true)));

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
    const before = count(dir, 'HEAD');
    expect(shallow(dir) && before > 200 && !resolves(dir, 'origin/main'), `starts shallow and deepened to ${before} commits, no origin/main`);
    expect(gateFetch(dir, 'main'), 'the fetch succeeds');
    expect(count(dir, 'HEAD') >= before, `HEAD keeps its ${before} commits`, `cut to ${count(dir, 'HEAD')}`);
    expect(resolves(dir, 'origin/main') && mergeBase(dir), 'origin/main exists and has a merge base with HEAD');
  }

  console.log('\n3. a shallow clone forked 340 commits behind main');
  {
    const dir = clone(upB, 'diverged', '--depth=10', '--branch', 'old');
    expect(shallow(dir) && !resolves(dir, 'origin/main'), 'starts shallow with no origin/main');
    expect(gateFetch(dir, 'main'), 'the fetch succeeds');
    expect(resolves(dir, 'origin/main') && mergeBase(dir), 'origin/main exists and has a merge base with HEAD',
      'no merge base: the gate would report UNKNOWN on a base it had fetched');
  }

  console.log('\n4. a base the remote does not have');
  {
    const dir = clone(upA, 'missing', '--depth=10', '--branch', 'feature');
    const before = count(dir, 'HEAD');
    expect(!gateFetch(dir, 'no-such-branch'), 'the fetch fails, so the gate reports UNKNOWN');
    expect(shallow(dir) && count(dir, 'HEAD') === before, 'and leaves the clone as it was');
  }

  console.log('\n5. the command the Python gates run');
  {
    const dir = clone(upA, 'cli', '--single-branch', '--branch', 'feature');
    const ok = spawnSync(process.execPath, [CLI, 'main'], { cwd: dir, env: ENV, encoding: 'utf8' });
    expect(ok.status === 0 && resolves(dir, 'origin/main') && !shallow(dir), 'fetch-base.js main: exit 0, origin/main resolves, clone still full', `exit ${ok.status}: ${ok.stderr}`);
    const bad = spawnSync(process.execPath, [CLI, 'no-such-branch'], { cwd: dir, env: ENV, encoding: 'utf8' });
    expect(bad.status === 1 && /could not fetch origin\/no-such-branch/.test(bad.stderr), 'fetch-base.js <missing>: exit 1 with a reason', `exit ${bad.status}: ${bad.stderr}`);
    const none = spawnSync(process.execPath, [CLI], { cwd: dir, env: ENV, encoding: 'utf8' });
    expect(none.status === 2, 'fetch-base.js with no branch: exit 2', `exit ${none.status}`);
  }
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log('\n6. no script fetches a base with --depth');
{
  const offenders = [];
  let scanned = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { if (ent.name !== '__pycache__' && ent.name !== 'node_modules') walk(p); continue; }
      // This test and the module name the old fetch in their prose; the module's
      // own arguments are checked by cases 1-5.
      if (!/\.(js|mjs|cjs|py|sh)$/.test(ent.name) || p === __filename || p === CLI) continue;
      scanned += 1;
      fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
        if (/\bfetch\b/.test(line) && /--depth\b/.test(line)) offenders.push(`${path.relative(REPO, p)}:${i + 1}: ${line.trim()}`);
      });
    }
  };
  walk(path.join(REPO, 'scripts'));
  expect(scanned > 100, `the sweep read the scripts directory (${scanned} files)`);
  expect(!offenders.length, 'no git fetch passes --depth (use scripts/lib/fetch-base.js)', offenders.join('\n       '));
}

console.log(`\nfetch-base: ${FAILS.length} failure(s)`);
process.exit(FAILS.length ? 1 : 0);
