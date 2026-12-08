#!/usr/bin/env node
'use strict';

/**
 * check-copy-fallback.js: per-PR gate. No branch adds a copy fallback that
 * throws away execCommand's answer.
 *
 * `document.execCommand("copy")` returns false when the browser refuses. A
 * fallback that ignores that, the call standing alone as a statement, goes on
 * to say "Copied" when nothing was copied. The 404 page's fallback had that
 * shape until 2026-12-08, and the fallbacks that took "did not throw" for
 * "copied" were one step from it (docs/architecture/copy-share-save.md).
 * What counts, and how a source is read, is defined once, in
 * scripts/lib/copy-fallback.js.
 *
 * DELTA-SCOPED: discarding calls stood on main when this was added, so a
 * state check would be red on every PR. A call fails only when a file this
 * branch changes has more discarding calls than it had at the merge base,
 * compared by the call expression, so a call that moved within its file, or
 * whose line was edited around it, is not new. A file renamed on the branch is
 * compared with its old path. Discarding calls already on the merge base are
 * REPORTED every run, never silenced, and never counted against the branch.
 *
 * Usage:
 *   npm run check:copy-fallback
 *   node scripts/check-copy-fallback.js --base origin/main
 *
 * Reads the working tree as the branch head (tracked plus untracked files), so
 * uncommitted work is checked rather than silently missed.
 *
 * Exit 0 = clean, 1 = this branch adds a discarding call, 2 = UNKNOWN (the
 * base or merge base could not be read, or a changed file holds a position
 * this module cannot read with confidence; nothing new was proven absent).
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const C = require('./lib/copy-fallback.js');

const args = process.argv.slice(2);
const argOf = (flag, dflt) => {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : dflt;
};
const requestedBase = argOf('--base', 'origin/main');

function git(cmdArgs, opts = {}) {
  return execFileSync('git', cmdArgs, { cwd: C.ROOT, encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
}

function unknown(msg) {
  console.error(`UNKNOWN: ${msg}`);
  console.error('Nothing was compared. This is not a pass.');
  process.exit(2);
}

function resolveBase(base) {
  try {
    git(['rev-parse', '--verify', `${base}^{commit}`], { stdio: 'ignore' });
    return base;
  } catch {
    const branch = base.replace(/^origin\//, '');
    try {
      git(['fetch', '--depth=200', 'origin', branch], { stdio: 'ignore' });
      const candidate = `origin/${branch}`;
      git(['rev-parse', '--verify', `${candidate}^{commit}`], { stdio: 'ignore' });
      return candidate;
    } catch (e) {
      return unknown(`could not resolve or fetch base ref "${base}": ${e.message.split('\n')[0]}`);
    }
  }
}

const base = resolveBase(requestedBase);
let mergeBase;
try {
  mergeBase = git(['merge-base', base, 'HEAD']).trim();
} catch (e) {
  unknown(`no merge base between ${base} and HEAD (a shallow clone? run git fetch --deepen=200): ${e.message.split('\n')[0]}`);
}

// Every path whose content differs between the merge base and the working
// tree, head path → the path it had at the merge base (null when added).
const changed = new Map();
try {
  const fields = git(['diff', '--name-status', '-z', '-M', mergeBase]).split('\0');
  for (let i = 0; i < fields.length - 1;) {
    const status = fields[i++];
    if (/^[RC]/.test(status)) {
      const from = fields[i++];
      const to = fields[i++];
      changed.set(to, status[0] === 'R' ? from : null);
    } else {
      const p = fields[i++];
      if (status !== 'D') changed.set(p, status === 'A' ? null : p);
    }
  }
  for (const p of git(['ls-files', '-z', '--others', '--exclude-standard']).split('\0').filter(Boolean)) {
    if (!changed.has(p)) changed.set(p, null);
  }
} catch (e) {
  unknown(`could not list the files that differ from the merge base: ${e.message.split('\n')[0]}`);
}

const fresh = [];
const preexisting = [];
const unread = [];
let read = 0;
for (const [rel, from] of [...changed].sort()) {
  if (!C.inScope(rel) || !fs.existsSync(path.join(C.ROOT, rel))) continue;
  read++;
  const head = C.findingsIn(rel, C.readText(rel));
  let was = { calls: [], unknown: [] };
  if (from && C.inScope(from)) {
    let text;
    try {
      text = git(['show', `${mergeBase}:${from}`]);
    } catch (e) {
      unknown(`could not read ${from} at the merge base: ${e.message.split('\n')[0]}`);
    }
    was = C.findingsIn(from, text);
  }
  const headDiscards = head.calls.filter((c) => c.discards);
  const added = C.newFindings(was.calls.filter((c) => c.discards), headDiscards);
  for (const c of added) fresh.push({ rel, ...c });
  for (const c of headDiscards.filter((c) => !added.includes(c))) preexisting.push({ rel, ...c });
  for (const u of C.newFindings(was.unknown, head.unknown)) unread.push({ rel, ...u });
}

// The site-wide standing count, so pre-existing calls the branch does not
// touch are named every run too.
let standing = [];
try {
  const all = git(['ls-files', '-z']).split('\0').filter(Boolean).filter(C.inScope);
  for (const rel of all) {
    if (changed.has(rel) || !fs.existsSync(path.join(C.ROOT, rel))) continue;
    for (const c of C.findingsIn(rel, C.readText(rel)).calls) if (c.discards) standing.push({ rel, ...c });
  }
} catch (e) {
  standing = null;
}

console.log('Copy fallback check: no new execCommand("copy") call that throws the answer away');
console.log('================================================================================\n');
console.log(`Base: ${base}   merge base: ${mergeBase.slice(0, 12)}`);
console.log(`${read} changed browser-runtime file(s) read (.js whole, .html by inline script and handler).\n`);

if (fresh.length) {
  console.log(`ERRORS: ${fresh.length} execCommand("copy") call(s) this branch adds that throw the answer away.`);
  console.log('After one of these a refused copy reads as a success: the page confirms, counts or reports');
  console.log('a copy that did not happen.\n');
  for (const f of fresh) console.log(`  ✗ ${f.rel}:${f.line}:${f.column}   ${f.text.slice(0, 120)}`);
  console.log('\nFix: keep the answer and confirm only when it is true:');
  console.log('    let ok = false;');
  console.log('    try { ok = !!document.execCommand("copy"); } catch (e) { ok = false; }');
  console.log('    if (!ok) { /* say it failed */ }');
  console.log('or route the copy through the shared copyText (script.js), which resolves false when');
  console.log('nothing was copied. A call moved here from another file counts as new: fix it in passing.\n');
}

if (unread.length) {
  console.log(`UNKNOWN: ${unread.length} position(s) in changed files this check could not read with confidence:`);
  for (const u of unread) console.log(`  ? ${u.rel}:${u.line}   ${u.reason}`);
  console.log('');
}

const pre = [...preexisting, ...(standing || [])];
if (pre.length) {
  console.log(`PRE-EXISTING: ${pre.length} discarding call(s) already on the merge base. Reported, never silenced,`);
  console.log('not counted against this branch (whole-site detail: npm run audit:copy-fallback):');
  for (const p of pre) console.log(`  · ${p.rel}:${p.line}   ${p.text.slice(0, 110)}`);
  console.log('');
} else if (standing) {
  console.log('PRE-EXISTING: none. Every execCommand("copy") fallback on the site reads its answer.\n');
}
if (!standing) console.log('NOTE: the site-wide standing count could not be read; the branch comparison above is unaffected.\n');

if (fresh.length) {
  console.log(`FAIL: ${fresh.length} discarding call(s) added by this branch.`);
  process.exit(1);
}
if (unread.length) {
  console.log('UNKNOWN: no discarding call was found, but not every changed position could be read. This is not a pass.');
  process.exit(2);
}
console.log('PASS: this branch adds no copy fallback that throws the answer away.');
process.exit(0);
