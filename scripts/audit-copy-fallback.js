#!/usr/bin/env node
'use strict';

/**
 * audit-copy-fallback.js: every execCommand("copy") fallback on the site, and
 * which of them throw the browser's answer away.
 *
 * Informational: the whole-site dashboard behind check:copy-fallback, which
 * gates only on what a branch adds. What a discarding call is, and how a
 * source is read, is defined once, in scripts/lib/copy-fallback.js.
 *
 *   npm run audit:copy-fallback
 *
 * Reads the working tree: tracked files plus untracked ones not ignored, as
 * bytes, with a tracked file that is not on disk (a sparse checkout) read
 * from the index. A symlink is not read as a script; its target is read at
 * its own path.
 *
 * Exit 0 = read (discarding calls listed, not counted as a failure),
 * 2 = UNKNOWN (no file could be listed, a file could not be read, or a
 * position this module cannot read with confidence).
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const C = require('./lib/copy-fallback.js');

function unknown(msg) {
  console.error(`UNKNOWN: ${msg}`);
  console.error('Nothing was read. This is not a pass.');
  process.exit(2);
}
const git = (args, input) => execFileSync('git', ['--no-optional-locks', ...args], {
  cwd: C.ROOT, maxBuffer: 1 << 30, input, stdio: ['pipe', 'pipe', 'pipe'],
});
function splitZ(buf) {
  const out = [];
  let s = 0;
  for (let k = 0; k < buf.length; k++) if (buf[k] === 0) { out.push(buf.subarray(s, k)); s = k + 1; }
  if (s < buf.length) out.push(buf.subarray(s));
  return out;
}

// path bytes (as a latin1 key) → index blob sha, or null for an untracked file
const files = new Map();
try {
  for (const rec of splitZ(git(['ls-files', '-z', '--stage']))) {
    const tab = rec.indexOf(9);
    const m = /^(\d{6}) ([0-9a-f]+) (\d)$/.exec(rec.subarray(0, tab).toString('latin1'));
    if (m && (m[1] === '100644' || m[1] === '100755')) files.set(rec.subarray(tab + 1).toString('latin1'), m[2]);
  }
  for (const b of splitZ(git(['ls-files', '-z', '--others', '--exclude-standard']))) {
    const key = b.toString('latin1');
    if (!files.has(key)) files.set(key, null);
  }
} catch (e) {
  unknown(`could not list the tree's files: ${String(e.message).split('\n')[0]}`);
}
const shown = (key) => Buffer.from(key, 'latin1').toString('utf8');
const keys = [...files.keys()].filter((k) => C.inScope(shown(k))).sort();
if (!keys.length) unknown('no .js or .html file in browser scope was found');

const discarding = [];
const unread = [];
const failures = [];
let calls = 0;
let read = 0;
const readingFiles = new Map();
const fromIndex = [];
function take(rel, buf) {
  read++;
  const r = C.sourceFindings(rel, buf);
  calls += r.calls.length;
  for (const c of r.calls) {
    if (c.verdict === 'discard') discarding.push({ rel, ...c });
    else if (c.verdict === 'read') readingFiles.set(rel, (readingFiles.get(rel) || 0) + 1);
  }
  for (const u of r.unknown) unread.push({ rel, ...u });
}
for (const key of keys) {
  const rel = shown(key);
  const abs = Buffer.concat([Buffer.from(C.ROOT + path.sep), Buffer.from(key, 'latin1')]);
  let st = null;
  try {
    st = fs.lstatSync(abs);
  } catch (e) {
    if (e.code !== 'ENOENT') { failures.push({ rel, reason: e.code || e.message }); continue; }
  }
  if (!st) {
    if (files.get(key)) fromIndex.push({ rel, sha: files.get(key) });
    continue; // an untracked file gone since it was listed
  }
  if (st.isSymbolicLink()) continue;
  if (!st.isFile()) { failures.push({ rel, reason: 'not a regular file' }); continue; }
  try {
    take(rel, fs.readFileSync(abs));
  } catch (e) {
    failures.push({ rel, reason: e.code || e.message });
  }
}
for (let k = 0; k < fromIndex.length; k += 200) {
  const chunk = fromIndex.slice(k, k + 200);
  let out;
  try {
    out = git(['cat-file', '--batch'], Buffer.from(chunk.map((x) => x.sha).join('\n') + '\n'));
  } catch (e) {
    for (const x of chunk) failures.push({ rel: x.rel, reason: 'not on disk, and git could not read it' });
    continue;
  }
  let pos = 0;
  for (const x of chunk) {
    const nl = out.indexOf(10, pos);
    const m = nl < 0 ? null : /^[0-9a-f]+ blob (\d+)$/.exec(out.subarray(pos, nl).toString('latin1'));
    if (!m) { failures.push({ rel: x.rel, reason: 'not on disk, and git could not read it' }); pos = nl + 1; continue; }
    pos = nl + 1;
    take(x.rel, out.subarray(pos, pos + Number(m[1])));
    pos += Number(m[1]) + 1;
  }
}

// Which pages load each script holding a discarding call: a call no page
// loads cannot mislead a visitor yet, and check:copy-fallback fails the
// branch that first wires one in.
const loadedBy = new Map();
function pagesLoading(script) {
  if (loadedBy.has(script)) return loadedBy.get(script);
  const name = script.slice(script.lastIndexOf('/') + 1);
  let found = [];
  try {
    found = splitZ(git(['grep', '-z', '-l', '-F', '-e', name, '--', '*.html', '*.htm'])).map((b) => b.toString('utf8')).filter(C.inScope);
  } catch (e) {
    if (e.status !== 1) { loadedBy.set(script, null); return null; }
  }
  const pages = found.filter((p) => {
    try { return C.scriptSrcs(C.readText(p), p).includes(script); } catch { return false; }
  });
  loadedBy.set(script, pages);
  return pages;
}

const unknownCalls = calls - discarding.length - [...readingFiles.values()].reduce((a, b) => a + b, 0);
console.log('Copy fallback audit: execCommand("copy") calls that throw the answer away');
console.log('=========================================================================\n');
console.log(`${read.toLocaleString('en-US')} browser-runtime files read (.js and .mjs whole, .html by every script a browser would run)${fromIndex.length ? `, ${fromIndex.length} of them from the index (not on disk)` : ''}.`);
console.log(`${calls} execCommand("copy") call(s): ${calls - discarding.length - unknownCalls} read the answer, ${discarding.length} throw it away, ${unknownCalls} unknown.\n`);

if (discarding.length) {
  console.log(`DISCARDING (${discarding.length}): a refused copy reads as a success after these.`);
  console.log('Fix: keep the answer (ok = document.execCommand("copy")) and confirm only when it is true,');
  console.log('or route the copy through the shared copyText (script.js). Pre-existing ones are not');
  console.log('counted against a branch by check:copy-fallback; a branch that adds one fails it.\n');
  for (const d of discarding) {
    console.log(`  ✗ ${d.rel}:${d.line}:${d.column}   ${d.text.slice(0, 110)}`);
    let live = '';
    if (!C.isHtml(d.rel)) {
      const pages = pagesLoading(d.rel);
      live = pages === null ? '; which pages load it could not be read'
        : pages.length ? `; loaded by ${pages.length} tracked page(s), e.g. ${pages[0]}` : '; loaded by no tracked page';
    }
    console.log(`      ${d.why}${live}`);
  }
  console.log('');
} else {
  console.log('DISCARDING: none.\n');
}

if (readingFiles.size) {
  console.log(`READING (${calls - discarding.length - unknownCalls} in ${readingFiles.size} file(s)):`);
  for (const [rel, n] of readingFiles) console.log(`  ✓ ${rel}${n > 1 ? ` (${n})` : ''}`);
  console.log('');
}
if (!calls) {
  console.log('NOTE: no execCommand("copy") call at all. Either every fallback is gone, or the reader');
  console.log('is broken: npm run test:copy-fallback tells which.\n');
}

if (unread.length || failures.length) {
  console.log(`UNKNOWN (${unread.length + failures.length}): positions this audit could not read with confidence:`);
  for (const u of unread) console.log(`  ? ${u.rel}:${u.line}   ${u.reason}`);
  for (const f of failures) console.log(`  ? ${f.rel}   could not be read: ${f.reason}`);
  console.log('\nThe counts above may be wrong for these files. This is not a pass.');
  process.exit(2);
}
process.exit(0);
