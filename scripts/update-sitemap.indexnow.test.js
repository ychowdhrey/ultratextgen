#!/usr/bin/env node
'use strict';
/**
 * update-sitemap.indexnow.test.js — run: node scripts/update-sitemap.indexnow.test.js
 * (part of npm run test:indexnow). Zero dependencies, no runner.
 *
 * Drives the real nightly run end to end: update-sitemap.js --submit-indexnow
 * in a throwaway git repository, committed the way update-sitemap.yml commits,
 * with fetch replaced by a recorder so nothing leaves the machine. The unit
 * tests in scripts/lib/indexnow.test.js cover the pure planning functions; this
 * covers what only the whole run can get wrong, which is which pages ever
 * reach a plan at all.
 *
 * The regression it replays: a pull request that regenerates the sitemap on
 * its branch (npm run build runs prebuild) commits its pages' lastmod cache
 * entries. On main those pages then hash exactly as the cache says, so the
 * nightly run held their dates and announced nothing. A branch that merged
 * main first carries other PRs' pages too: one merge on 2026-11-18 carried 63
 * entries (its own 5 new Kazakh pages, 40 new Korean pages other PRs had
 * merged that day, 18 edited pages), and 59 of the 63 were never announced.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SRC = path.resolve(__dirname, '..');
const BASE = 'https://ultratextgen.com';
const KEY = '0123456789abcdef0123456789abcdef';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'utg-indexnow-'));
const repo = path.join(work, 'repo');
const requests = path.join(work, 'requests.jsonl');
const statusFile = path.join(work, 'status.json');
const stub = path.join(work, 'record-fetch.js');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log(`  ok   ${name}`); }
  catch (e) { fail++; console.log(`  FAIL ${name}\n         ${e.message.split('\n')[0]}`); }
}

let day = 1;
function git(...args) {
  const date = `2026-12-${String(day).padStart(2, '0')}T12:00:00Z`;
  return execFileSync('git', ['-c', 'user.name=probe', '-c', 'user.email=probe@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
}
function page(dir, title, body) {
  fs.mkdirSync(path.join(repo, dir), { recursive: true });
  fs.writeFileSync(path.join(repo, dir, 'index.html'),
    `<!doctype html><html><head><title>${title}</title></head><body><h1>${title}</h1><p>${body}</p></body></html>\n`);
}
const PENDING = () => path.join(repo, 'data', 'indexnow-pending.json');
const readPending = () => JSON.parse(fs.readFileSync(PENDING(), 'utf8'));

// What update-sitemap.yml does: run with the flag, then commit as the bot.
function nightly() {
  fs.writeFileSync(requests, '');
  try { fs.unlinkSync(statusFile); } catch { /* first run */ }
  execFileSync(process.execPath, ['-r', stub, 'scripts/update-sitemap.js', '--submit-indexnow'], {
    cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, INDEXNOW_STATUS_FILE: statusFile, RECORD_FETCH_TO: requests },
  });
  git('add', 'sitemap.xml', 'data/sitemap-lastmod-cache.json', 'data/indexnow-pending.json');
  let committed = true;
  try { git('diff', '--cached', '--quiet'); committed = false; } catch { git('commit', '-q', '-m', 'chore: regenerate sitemap.xml [skip ci]'); }
  const announced = fs.readFileSync(requests, 'utf8').split('\n').filter(Boolean)
    .flatMap((l) => JSON.parse(l).urlList).map((u) => u.slice(BASE.length));
  return { announced, status: JSON.parse(fs.readFileSync(statusFile, 'utf8')), committed };
}

// A pull request, merged the way the owner merges: --no-ff onto main.
function pullRequest(name, edit, { commitsItsOwnCache, buildSubject = 'chore: build' }) {
  git('checkout', '-q', '-b', name);
  edit();
  git('add', '-A');
  git('commit', '-q', '-m', `feat: ${name}`);
  if (commitsItsOwnCache) {
    // npm run build runs prebuild, which regenerates sitemap.xml and the cache.
    execFileSync(process.execPath, ['scripts/update-sitemap.js'], { cwd: repo, stdio: 'ignore' });
    git('add', '-A');
    git('commit', '-q', '-m', buildSubject);
  }
  git('checkout', '-q', 'main');
  git('merge', '-q', '--no-ff', name, '-m', `Merge pull request from ${name}`);
}

try {
  fs.mkdirSync(path.join(repo, 'scripts', 'lib'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'data'));
  for (const f of ['scripts/update-sitemap.js', 'scripts/lib/content-significance.js', 'scripts/lib/indexnow.js']) {
    fs.copyFileSync(path.join(SRC, f), path.join(repo, f));
  }
  fs.writeFileSync(stub, [
    "const fs = require('fs');",
    'globalThis.fetch = async (url, opts) => {',
    '  fs.appendFileSync(process.env.RECORD_FETCH_TO, JSON.stringify({ url, urlList: JSON.parse(opts.body).urlList }) + "\\n");',
    '  return { status: 200 };',
    '};',
  ].join('\n'));
  fs.writeFileSync(path.join(repo, `${KEY}.txt`), KEY);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  // Twenty pages, so one PR's few pages stay well under the 40% mass-bump ceiling.
  page('.', 'Home', 'home');
  for (let i = 0; i < 19; i++) page(`p${i}`, `Page ${i}`, `body ${i}`);
  git('add', '-A');
  git('commit', '-q', '-m', 'pages');

  const first = nightly();
  t('the first run, with no marker and no earlier nightly run, announces only what it changed and records a marker', () => {
    assert.strictEqual(first.status.status, 'refuse');   // every page is new to an empty cache
    assert.deepStrictEqual(first.announced, []);
    assert.match(readPending().announcedCacheBlob || '', /^[0-9a-f]{40,64}$/);
  });

  day = 2;
  pullRequest('kk-launch', () => { page('new', 'New page', 'fresh'); page('p1', 'Page 1', 'body 1, edited'); }, { commitsItsOwnCache: true });
  const night2 = nightly();
  t('pages a merge brought with their own cache entries are announced', () => {
    assert.deepStrictEqual([...night2.announced].sort(), ['/new/', '/p1/']);
    assert.strictEqual(night2.status.status, 'submitted');
    assert.strictEqual(night2.status.arrived, 2);
  });
  t('announcing them moves the marker, so the run commits even with no page dated today', () => {
    assert.strictEqual(night2.committed, true);
  });

  const night3 = nightly();
  t('a run with nothing new announces nothing again and commits nothing', () => {
    assert.deepStrictEqual(night3.announced, []);
    assert.strictEqual(night3.status.status, 'skip');
    assert.strictEqual(night3.committed, false);
  });

  day = 3;
  pullRequest('edit-p2', () => page('p2', 'Page 2', 'body 2, edited'), { commitsItsOwnCache: false });
  const night4 = nightly();
  t('a page the run itself finds changed is announced once, and earlier arrivals are not repeated', () => {
    assert.deepStrictEqual(night4.announced, ['/p2/']);
    assert.strictEqual(night4.status.arrived, 0);
  });

  day = 4;
  pullRequest('rebaseline', () => {
    // What a change to the hash function does, with the cache re-baselined in
    // the same PR: every stored hash moves, no <lastmod> does.
    const lib = path.join(repo, 'scripts/lib/content-significance.js');
    fs.writeFileSync(lib, fs.readFileSync(lib, 'utf8').replace(".update(parts.join(' '))", ".update('v2 ' + parts.join(' '))"));
    delete require.cache[require.resolve(lib)];
    const { significanceHash } = require(lib);
    const cacheFile = path.join(repo, 'data/sitemap-lastmod-cache.json');
    const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    for (const url of Object.keys(cache)) {
      cache[url].hash = significanceHash(fs.readFileSync(path.join(repo, url, 'index.html'), 'utf8'));
    }
    fs.writeFileSync(cacheFile, JSON.stringify(cache, null, 1) + '\n');
  }, { commitsItsOwnCache: false });
  const night5 = nightly();
  t('a re-baseline (every hash moved, no date moved) is not announced', () => {
    assert.deepStrictEqual(night5.announced, []);
    assert.strictEqual(night5.status.status, 'skip');
  });

  day = 5;
  fs.renameSync(path.join(repo, `${KEY}.txt`), path.join(work, 'key.txt'));
  pullRequest('late', () => page('late', 'Late page', 'late'), { commitsItsOwnCache: true });
  const markerBefore = readPending().announcedCacheBlob;
  const night6 = nightly();
  const markerAfter = readPending().announcedCacheBlob;
  fs.renameSync(path.join(work, 'key.txt'), path.join(repo, `${KEY}.txt`));
  const night7 = nightly();
  t('a run that cannot announce queues an arrival and the next run sends it exactly once', () => {
    assert.strictEqual(night6.status.status, 'misconfigured');
    assert.deepStrictEqual(night6.announced, []);
    assert.ok(night6.status.queued >= 1);
    assert.deepStrictEqual(night7.announced, ['/late/']);
    assert.deepStrictEqual(readPending().urls, []);
  });
  t('the run that could not announce kept the marker it started from', () => {
    assert.strictEqual(markerAfter, markerBefore);
    assert.notStrictEqual(readPending().announcedCacheBlob, markerBefore);
  });

  day = 6;
  pullRequest('template-pass', () => {
    for (let i = 3; i < 15; i++) page(`p${i}`, `Page ${i}`, `body ${i}, rewritten by a template`);
  }, { commitsItsOwnCache: true });
  const night8 = nightly();
  t('arrivals face the same mass-bump ceiling as the run\'s own changes', () => {
    assert.strictEqual(night8.status.status, 'refuse');
    assert.deepStrictEqual(night8.announced, []);
  });

  const pending = readPending();
  fs.writeFileSync(PENDING(), JSON.stringify({ ...pending, announcedCacheBlob: 'f'.repeat(40) }, null, 2) + '\n');
  git('commit', '-q', '-am', 'corrupt the marker');
  day = 7;
  pullRequest('after-corruption', () => page('p16', 'Page 16', 'body 16, edited'), { commitsItsOwnCache: false });
  const night9 = nightly();
  t('a marker that cannot be read is reported and kept, never read as "nothing arrived"', () => {
    assert.strictEqual(night9.status.status, 'misconfigured');
    assert.match(night9.status.reason, /cannot read the announced lastmod cache/);
    assert.strictEqual(readPending().announcedCacheBlob, 'f'.repeat(40));
    assert.ok(readPending().urls.includes(`${BASE}/p16/`));
  });

  // The switch-over: main as the previous generator left it (nightly commits,
  // no marker in the queue file), then a merge, then the first run of this one.
  // The previous generator's run: it writes the cache and announces nothing.
  const previousNightly = () => {
    execFileSync(process.execPath, ['scripts/update-sitemap.js'], { cwd: repo, stdio: 'ignore' });
    git('add', '-A');
    git('commit', '-q', '-m', 'chore: regenerate sitemap.xml [skip ci]');
  };
  fs.writeFileSync(PENDING(), JSON.stringify({ _comment: 'previous generator', announcedCacheCommit: null, urls: [] }, null, 2) + '\n');
  previousNightly();
  const floor = git('rev-parse', 'HEAD').trim();
  day = 8;
  // Between the floor and the previous generator's last run: a page merged with
  // its own cache entry, which that generator never announced, and an edit its
  // run dated.
  pullRequest('merged-before-last-nightly', () => page('early', 'Early page', 'new'), { commitsItsOwnCache: true });
  pullRequest('edited-before-last-nightly', () => page('p18', 'Page 18', 'body 18, edited'), { commitsItsOwnCache: false });
  previousNightly();
  day = 9;
  // A contributor's build commit that borrowed the nightly subject: merged with a
  // merge commit, it is in main's history but never on its first-parent line.
  pullRequest('merged-before-switch', () => { page('switch', 'Switch page', 'new'); page('p17', 'Page 17', 'body 17, edited'); },
    { commitsItsOwnCache: true, buildSubject: 'chore: regenerate sitemap.xml [skip ci]' });
  const beforeSwitch = git('rev-parse', 'HEAD').trim();
  const night10 = nightly();
  t('with no marker yet, pages merged since the last nightly run are announced, not lost in the switch-over', () => {
    assert.strictEqual(night10.status.status, 'submitted');
    assert.deepStrictEqual([...night10.announced].sort(), ['/p17/', '/switch/']);
    assert.strictEqual(night10.status.arrived, 2);
    assert.match(readPending().announcedCacheBlob || '', /^[0-9a-f]{40,64}$/);
  });
  const night11 = nightly();
  t('the marker the switch-over run recorded is used from then on', () => {
    assert.deepStrictEqual(night11.announced, []);
    assert.strictEqual(night11.status.status, 'skip');
  });

  // The same switch-over with the floor in history, as on main: the generator
  // names the last nightly run from before it was written.
  git('reset', '-q', '--hard', beforeSwitch);
  const generator = path.join(repo, 'scripts', 'update-sitemap.js');
  const shipped = fs.readFileSync(generator, 'utf8');
  const pinned = shipped.replace(/const SWITCHOVER_FLOOR = '[0-9a-f]{40}';/, `const SWITCHOVER_FLOOR = '${floor}';`);
  if (pinned === shipped) throw new Error('scripts/update-sitemap.js declares no SWITCHOVER_FLOOR to pin');
  fs.writeFileSync(generator, pinned);
  git('commit', '-q', '-am', 'chore: pin the switch-over floor');
  const night12 = nightly();
  t('measured from the newest nightly run, a page merged before that run is not found', () => {
    assert.ok(!night10.announced.includes('/early/'));
  });
  t('with the switch-over floor in history, a page merged before the last nightly run is announced too, whichever night the switch lands', () => {
    assert.strictEqual(night12.status.status, 'submitted');
    assert.deepStrictEqual([...night12.announced].sort(), ['/early/', '/p17/', '/p18/', '/switch/']);
    assert.strictEqual(night12.status.arrived, 4);
  });
  const night13 = nightly();
  t('once a marker exists the floor is not read again', () => {
    assert.deepStrictEqual(night13.announced, []);
    assert.strictEqual(night13.status.status, 'skip');
  });
} catch (err) {
  fail++;
  console.log(`  FAIL the run could not be driven: ${(err.stderr || err.message || String(err)).toString().split('\n')[0]}`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
