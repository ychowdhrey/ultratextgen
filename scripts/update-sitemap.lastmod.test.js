#!/usr/bin/env node
'use strict';
/**
 * update-sitemap.lastmod.test.js — run: node scripts/update-sitemap.lastmod.test.js
 * (part of npm run test:content-significance). Zero dependencies, no runner.
 *
 * Drives the real sitemap generator in a throwaway git repository and reads the
 * <lastmod> it writes. content-significance.test.js covers which edits count;
 * this covers which commit dates them, which only a repository with merges can
 * get wrong.
 *
 * The regression it replays: git log follows a merge commit into its branch,
 * because the merged file matches the branch side, so a page changed in a pull
 * request merged with a merge commit was dated by the branch commit, however
 * long the PR stayed open. Pages merged on 2026-12-18 were dated 2026-11-30.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SRC = path.resolve(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'utg-lastmod-'));
const repo = path.join(work, 'repo');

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
// What the nightly run does, without announcing: regenerate, then commit.
function nightly() {
  execFileSync(process.execPath, ['scripts/update-sitemap.js'], { cwd: repo, stdio: 'ignore' });
  git('add', 'sitemap.xml', 'data/sitemap-lastmod-cache.json');
  try { git('diff', '--cached', '--quiet'); } catch { git('commit', '-q', '-m', 'chore: regenerate sitemap.xml [skip ci]'); }
  return JSON.parse(fs.readFileSync(path.join(repo, 'data', 'sitemap-lastmod-cache.json'), 'utf8'));
}

try {
  fs.mkdirSync(path.join(repo, 'scripts', 'lib'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'data'));
  for (const f of ['scripts/update-sitemap.js', 'scripts/lib/content-significance.js', 'scripts/lib/indexnow.js']) {
    fs.copyFileSync(path.join(SRC, f), path.join(repo, f));
  }
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  page('.', 'Home', 'home');
  for (let i = 0; i < 4; i++) page(`p${i}`, `Page ${i}`, `body ${i}`);
  git('add', '-A');
  git('commit', '-q', '-m', 'pages');
  nightly();

  // A PR edited on day 2 and merged with a merge commit on day 9.
  day = 2;
  git('checkout', '-q', '-b', 'slow-review');
  page('p1', 'Page 1', 'body 1, edited in review');
  git('commit', '-q', '-am', 'feat: edit p1');
  day = 9;
  git('checkout', '-q', 'main');
  git('merge', '-q', '--no-ff', 'slow-review', '-m', 'Merge pull request: slow review');
  // A change committed straight to main (a squash merge has one parent too).
  day = 10;
  page('p2', 'Page 2', 'body 2, squash-merged');
  git('commit', '-q', '-am', 'feat: edit p2 (#2)');
  const night = nightly();

  t('a change merged with a merge commit dates by the merge, not by its branch commit', () => {
    assert.strictEqual(night['/p1/'].lastmod, '2026-12-09');
  });
  t('a change committed straight to main dates by that commit, as before', () => {
    assert.strictEqual(night['/p2/'].lastmod, '2026-12-10');
  });
  t('a page no merge changed keeps its date', () => {
    assert.strictEqual(night['/p3/'].lastmod, '2026-12-01');
  });

  // A merge that brings only an invisible change (an aria-label) moves no date,
  // and the next visible change is dated by its own merge, not the earlier one.
  day = 11;
  git('checkout', '-q', '-b', 'aria');
  const p3 = path.join(repo, 'p3', 'index.html');
  fs.writeFileSync(p3, fs.readFileSync(p3, 'utf8').replace('<h1>', '<h1 aria-label="Page 3">'));
  git('commit', '-q', '-am', 'chore: label p3');
  day = 12;
  git('checkout', '-q', 'main');
  git('merge', '-q', '--no-ff', 'aria', '-m', 'Merge pull request: labels');
  const quiet = nightly();
  day = 13;
  git('checkout', '-q', '-b', 'p3-copy');
  page('p3', 'Page 3', 'body 3, rewritten');
  git('commit', '-q', '-am', 'feat: rewrite p3');
  day = 16;
  git('checkout', '-q', 'main');
  git('merge', '-q', '--no-ff', 'p3-copy', '-m', 'Merge pull request: p3 copy');
  const later = nightly();
  t('a merge with no visible change moves no date', () => {
    assert.strictEqual(quiet['/p3/'].lastmod, '2026-12-01');
  });
  t('the next visible change dates by its own merge', () => {
    assert.strictEqual(later['/p3/'].lastmod, '2026-12-16');
  });
} catch (err) {
  fail++;
  console.log(`  FAIL the run could not be driven: ${(err.stderr || err.message || String(err)).toString().split('\n')[0]}`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
