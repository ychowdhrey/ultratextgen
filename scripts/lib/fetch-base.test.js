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
 *   8. a linked worktree of a full clone: fetched, like the clone itself;
 *   9. a shallow clone that already has origin/main: it is used as it is, and
 *      nothing is fetched;
 *  10. a full clone of a branch that shares no history with main: fetched,
 *      all of main travels, and there is still no merge base, so the gate
 *      reports UNKNOWN after the download (pinned, not endorsed: a full
 *      clone cannot know this before fetching);
 *  11. a shallow clone whose history stops above the commit where HEAD left
 *      main: refused, and the remedy it prints is followed step by step. The
 *      first fetch gives origin/main but no merge base; `git fetch
 *      --unshallow` then gives one and keeps origin/main whole, where a
 *      deepen would have cut origin/main to reach it.
 *
 * "Not fetched into" is checked as: the call throws (the gate reports UNKNOWN),
 * the module itself prints nothing and its error names the fetch to run, the
 * shallow file is byte-identical, the clone holds the same commits and refs
 * as before, and its object store and FETCH_HEAD are unchanged, so a fetch
 * that only fills FETCH_HEAD is seen too.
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
 * The sweep at the end fails if a script under scripts/ writes a fetch or pull
 * with --depth, --shallow-since or --shallow-exclude, so a gate copied from an
 * old one cannot bring the depth fetch back. It is a regular expression over
 * the text, and the shapes it must name and must pass are tested first; what
 * it cannot see is listed there.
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
// Every object the clone stores, loose or packed: a fetch that writes no ref
// (only FETCH_HEAD) still grows this.
const objects = (cwd) => {
  const kv = Object.fromEntries(git(cwd, 'count-objects', '-v').split('\n').map((l) => l.split(': ')));
  return Number(kv.count) + Number(kv['in-pack']);
};
const fetchHead = (cwd) => {
  const p = path.resolve(cwd, git(cwd, 'rev-parse', '--git-path', 'FETCH_HEAD'));
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
};
const snapshot = (cwd) => ({ held: held(cwd), objects: objects(cwd), refs: refs(cwd), shallow: shallowFile(cwd), fetchHead: fetchHead(cwd) });

function commits(cwd, prefix, n) {
  for (let i = 1; i <= n; i += 1) git(cwd, 'commit', '-q', '--allow-empty', '-m', `${prefix}${i}`);
}

// The fetch a gate runs: true when origin/<branch> can be had, false when it
// threw (the gate then reports UNKNOWN and prints the error's message). The
// message, and anything the module wrote itself, are kept for the checks.
let lastStderr = '';
let lastMessage = '';
function gateFetch(cwd, branch) {
  const write = process.stderr.write;
  lastStderr = '';
  lastMessage = '';
  process.stderr.write = (chunk) => { lastStderr += chunk; return true; };
  try { fetchBase(cwd, branch, ENV); return true; } catch (e) { lastMessage = e.message; return false; } finally { process.stderr.write = write; }
}

// A shallow clone the gate must leave exactly as it found it.
function expectRefused(dir, label) {
  const before = snapshot(dir);
  expect(!gateFetch(dir, 'main'), `${label}: the gate does not fetch, and reports UNKNOWN`);
  expect(/this clone is shallow/.test(lastMessage) && lastMessage.includes('git fetch origin +refs/heads/main:refs/remotes/origin/main'),
    `${label}: the error names the fetch to run by hand`, JSON.stringify(lastMessage));
  expect(lastStderr === '', `${label}: the module prints nothing itself, so the gate shows the remedy once`, JSON.stringify(lastStderr));
  const after = snapshot(dir);
  expect(after.shallow === before.shallow, `${label}: the shallow boundary is unchanged`);
  expect(after.held === before.held, `${label}: no ref gained or lost a commit (${before.held})`, `now ${after.held}`);
  expect(after.objects === before.objects && after.fetchHead === before.fetchHead,
    `${label}: nothing was downloaded: ${before.objects} objects and FETCH_HEAD unchanged`,
    `objects ${before.objects} -> ${after.objects}, FETCH_HEAD ${before.fetchHead === after.fetchHead ? 'unchanged' : 'written'}`);
  expect(after.refs === before.refs, `${label}: no ref changed`);
}

// A case that throws, because git refuses a step the fetch under test made
// impossible, fails that case, and the cases after it still run.
function section(title, body) {
  console.log(title);
  try { body(); } catch (e) { expect(false, `${title.trim()}: ran to the end`, String((e && e.message) || e).split('\n')[0]); }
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
  // Upstream E: main of 100 commits; `feature` adds 5 on top; main runs on to 150.
  const upE = path.join(TMP, 'up-e');
  fs.mkdirSync(upE);
  git(upE, 'init', '-q', '-b', 'main');
  commits(upE, 'c', 100);
  git(upE, 'checkout', '-q', '-b', 'feature');
  commits(upE, 'f', 5);
  git(upE, 'checkout', '-q', 'main');
  commits(upE, 'c', 50);

  const clone = (up, name, ...opts) => {
    const dir = path.join(TMP, name);
    git(TMP, 'clone', '-q', '--no-local', ...opts, up, dir);
    return dir;
  };

  console.log('fetch-base: the fetch');
  expect(JSON.stringify(fetchArgs('main')) === JSON.stringify(['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main']),
    'a full clone fetches with no depth and an explicit refspec', JSON.stringify(fetchArgs('main')));

  section('\n1. a full --single-branch clone of feature, origin/main missing', () => {
    const dir = clone(upA, 'full', '--single-branch', '--branch', 'feature');
    const before = count(dir, 'HEAD');
    expect(!shallow(dir) && !resolves(dir, 'origin/main'), `starts full (${before} commits) with no origin/main`);
    expect(gateFetch(dir, 'main'), 'the fetch succeeds');
    expect(!shallow(dir), 'the clone is still full', 'it was made shallow');
    expect(count(dir, 'HEAD') === before, `HEAD keeps its ${before} commits`, `now ${count(dir, 'HEAD')}`);
    expect(resolves(dir, 'origin/main'), 'origin/main exists afterwards');
    expect(mergeBase(dir), 'HEAD and origin/main have a merge base');
  });

  section('\n2. a shallow clone deepened past the base, origin/main missing', () => {
    const dir = clone(upA, 'deepened', '--depth=10', '--branch', 'feature');
    git(dir, 'fetch', '-q', '--deepen=250', 'origin', 'feature');
    expect(shallow(dir) && count(dir, 'HEAD') > 200 && !resolves(dir, 'origin/main'), `starts shallow and deepened to ${count(dir, 'HEAD')} commits, no origin/main`);
    expectRefused(dir, 'deepened');
  });

  section('\n3. a shallow clone forked 340 commits behind main', () => {
    const dir = clone(upB, 'diverged', '--depth=10', '--branch', 'old');
    expect(shallow(dir) && !resolves(dir, 'origin/main'), 'starts shallow with no origin/main');
    expectRefused(dir, 'diverged');
  });

  section('\n4. a full clone whose remote does not have the base', () => {
    const dir = clone(upA, 'missing', '--single-branch', '--branch', 'feature');
    const before = snapshot(dir);
    let threw = false;
    try { fetchBase(dir, 'no-such-branch', ENV); } catch { threw = true; }
    expect(threw, 'the fetch fails, so the gate reports UNKNOWN');
    const after = snapshot(dir);
    expect(!shallow(dir) && after.held === before.held && after.refs === before.refs, 'and leaves the clone as it was');
  });

  section('\n5. the command the Python gates run', () => {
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
    const said = (sh.stderr.match(/this clone is shallow/g) || []).length;
    expect(sh.status === 1 && said === 1 && JSON.stringify(after) === JSON.stringify(before),
      'fetch-base.js main in a shallow clone: exit 1, the fetch to run printed once, clone unchanged', `exit ${sh.status}, printed ${said} time(s): ${sh.stderr}`);
  });

  section('\n6. a shallow clone holding a side branch in full, merged into HEAD', () => {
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
  });

  section('\n7. a shallow clone of a branch with no history in common with main', () => {
    const dir = clone(upD, 'unrelated', '--depth=10', '--single-branch', '--branch', 'unrelated');
    expect(shallow(dir) && held(dir) === 10 && !resolves(dir, 'origin/main'), 'starts as 10 commits with no origin/main');
    expectRefused(dir, 'unrelated');
  });

  section('\n8. a linked worktree of a full clone', () => {
    const dir = clone(upA, 'linked', '--single-branch', '--branch', 'feature');
    const wt = path.join(TMP, 'linked-wt');
    git(dir, 'worktree', 'add', '-q', '-b', 'topic', wt);
    expect(!shallow(wt) && !resolves(wt, 'origin/main'), 'the worktree reads as full, with no origin/main');
    expect(gateFetch(wt, 'main'), 'the fetch succeeds');
    expect(resolves(wt, 'origin/main') && resolves(dir, 'origin/main') && mergeBase(wt) && !shallow(dir),
      'origin/main exists for the worktree and its clone, with a merge base, and the clone is still full');
  });

  section('\n9. a shallow clone that already has origin/main', () => {
    // A gate run with `--base main` finds no local main and asks for
    // origin/main, which this clone has.
    const dir = clone(upA, 'has-base', '--depth=5', '--no-single-branch', '--branch', 'feature');
    expect(shallow(dir) && resolves(dir, 'origin/main') && !resolves(dir, 'main'), 'starts shallow, with origin/main and no local main');
    const before = snapshot(dir);
    expect(gateFetch(dir, 'main'), 'origin/main is used as it is: no error, so the gate goes on', lastMessage);
    expect(JSON.stringify(snapshot(dir)) === JSON.stringify(before), 'nothing was fetched: commits, objects, refs, FETCH_HEAD and the boundary unchanged');
    const cli = spawnSync(process.execPath, [CLI, 'main'], { cwd: dir, env: ENV, encoding: 'utf8' });
    expect(cli.status === 0 && cli.stderr === '', 'fetch-base.js main: exit 0, printing nothing', `exit ${cli.status}: ${cli.stderr}`);
  });

  section('\n10. a full clone of a branch with no history in common with main', () => {
    const dir = clone(upD, 'full-unrelated', '--single-branch', '--branch', 'unrelated');
    expect(!shallow(dir) && held(dir) === 20 && !resolves(dir, 'origin/main'), 'starts full, 20 commits, no origin/main');
    expect(gateFetch(dir, 'main'), 'the fetch succeeds');
    expect(held(dir) === 320 && !shallow(dir) && resolves(dir, 'origin/main'), `all 300 of main's commits travel (now ${held(dir)}), and the clone is still full`);
    expect(!mergeBase(dir), 'there is still no merge base, so the gate reports UNKNOWN after the download');
  });

  section('\n11. a shallow clone whose history stops above the commit where HEAD left main', () => {
    const dir = clone(upE, 'above-fork', '--depth=3', '--single-branch', '--branch', 'feature');
    expect(shallow(dir) && held(dir) === 3 && !resolves(dir, 'origin/main'), 'starts as 3 of feature\'s 105 commits, no origin/main');
    expectRefused(dir, 'above the fork');
    expect(lastMessage.includes('git fetch --unshallow'), 'the error also names the fetch for when no merge base follows', lastMessage);
    // The remedy, as printed.
    git(dir, 'fetch', '-q', 'origin', '+refs/heads/main:refs/remotes/origin/main');
    expect(count(dir, 'origin/main') === 150 && !mergeBase(dir), 'after the first fetch: origin/main in full (150) and still no merge base');
    const deepened = path.join(TMP, 'above-fork-deepened');
    fs.cpSync(dir, deepened, { recursive: true });
    git(dir, 'fetch', '-q', '--unshallow');
    expect(!shallow(dir) && mergeBase(dir) && count(dir, 'origin/main') === 150 && held(dir) === 155,
      'after --unshallow: a merge base, origin/main still 150, and only feature\'s 2 missing commits travelled',
      `shallow ${shallow(dir)}, origin/main ${count(dir, 'origin/main')}, held ${held(dir)}`);
    // Why the remedy is not a deepen: it reaches the merge base by cutting
    // the base it just fetched.
    git(deepened, 'fetch', '-q', '--deepen=10');
    const cut = count(deepened, 'origin/main');
    expect(mergeBase(deepened) && cut < 150, `a deepen instead finds the merge base but cuts origin/main from 150 commits to ${cut}`);
  });
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log('\n12. no script fetches or pulls with a depth');
{
  // A fetch or pull written as code: a quoted argv element ('fetch', "pull"),
  // a command string that starts with one ("fetch --depth=1 origin main"), or
  // a `git [global options] fetch` command line, then a flag that writes a
  // shallow boundary from the fetched tip within 300 characters, so an argv
  // split over lines or a flag pushed onto the argv later is caught as well
  // as a one-line call. `--deepen` is left out: it cannot make a full clone
  // shallow, and six gates print it in the remedy for a missing merge base,
  // which a regular expression cannot tell from a call.
  const FETCH = String.raw`(?:['"\x60](?:git\s+)?(?:fetch|pull)(?![\w-])|\bgit(?:\s+(?:-[Cc]\s+\S+|--[a-z][\w-]*(?:=\S+)?))*\s+(?:fetch|pull)(?![\w-]))`;
  const DEPTH_FETCH = new RegExp(`${FETCH}[\\s\\S]{0,300}?--(?:depth|shallow-since|shallow-exclude)\\b`, 'g');
  const names = (text) => [...text.matchAll(DEPTH_FETCH)].length > 0;
  const MUST_NAME = [
    ["execFileSync('git', ['fetch', '--depth=200', 'origin', b])", 'a one-line argv'],
    ["git([\n  'fetch',\n  'origin',\n  '--depth',\n  '200'])", 'an argv over five lines'],
    ["const a = ['fetch', 'origin', b];\na.push('--depth=200');", 'a flag pushed onto the argv later'],
    ['subprocess.run(["git", "pull", "--depth", "1"])', 'a Python pull list'],
    ['git -C "$dir" fetch --depth=200 origin main', 'a git -C command line'],
    ['git --no-pager fetch --depth=200 origin main', 'a long global option before fetch'],
    ['git --git-dir=/x/.git fetch --depth 1 origin main', 'a global option with a value'],
    ['git -c protocol.version=2 fetch --depth=1 origin main', 'a git -c command line'],
    ['git("fetch --depth=200 origin main")', 'a command string'],
    ['git fetch --shallow-since=2026-01-20 origin main', '--shallow-since'],
    ['git fetch --shallow-exclude=v1 origin main', '--shallow-exclude'],
  ];
  const MUST_PASS = [
    ['git clone --depth=1 https://example.invalid/r.git dir', 'a clone, not a fetch'],
    ["await fetch('/api/items?depth=2')", 'a browser fetch()'],
    ['# fetch the base with no depth, never a shallow one', 'prose naming both words'],
    ['["node", os.path.join(ROOT, "scripts", "lib", "fetch-base.js"), branch]  # --depth', "the module's own file name"],
    ['console.error("(A shallow clone? git fetch --deepen=200.)")', 'the --deepen remedy six gates print'],
    ["git('fetch', 'origin', refspec(b))\n" + ' '.repeat(320) + "'--depth'", 'a flag more than 300 characters on'],
  ];
  for (const [text, label] of MUST_NAME) expect(names(text), `the sweep names ${label}`, text);
  for (const [text, label] of MUST_PASS) expect(!names(text), `the sweep passes ${label}`, text);
  // What it cannot see, and does not claim to: a flag held in a variable
  // defined before the argv (const D = '--depth=1'; git('fetch', D)), a git
  // binary named through a variable ("$GIT" fetch --depth=1), and any flag
  // more than 300 characters after the fetch. It also names prose that
  // quotes such a command, which fails loudly, never silently.

  const offenders = [];
  let scanned = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { if (ent.name !== '__pycache__' && ent.name !== 'node_modules') walk(p); continue; }
      // This test and the module quote the old fetch in their prose; the module's
      // own arguments are checked by cases 1-11.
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
  expect(!offenders.length, 'no script fetches or pulls with --depth, --shallow-since or --shallow-exclude (use scripts/lib/fetch-base.js)', offenders.join('\n       '));
}

console.log(`\nfetch-base: ${FAILS.length} failure(s)`);
process.exit(FAILS.length ? 1 : 0);
