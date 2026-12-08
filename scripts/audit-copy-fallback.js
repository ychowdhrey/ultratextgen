#!/usr/bin/env node
'use strict';

/**
 * audit-copy-fallback.js: every execCommand("copy") fallback on the site, and
 * which of them throw the browser's answer away.
 *
 * Informational: the whole-site dashboard behind check:copy-fallback, which
 * gates only on calls a branch adds. What a discarding call is, and how a
 * source is read, is defined once, in scripts/lib/copy-fallback.js.
 *
 *   npm run audit:copy-fallback
 *
 * Reads the working tree: tracked files plus untracked ones not ignored.
 * Exit 0 = read (discarding calls listed, not counted as a failure),
 * 2 = UNKNOWN (no file could be listed, or a source this module cannot read
 * with confidence).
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

let files;
try {
  files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: C.ROOT, encoding: 'utf8', maxBuffer: 1 << 28,
  }).split('\0').filter(Boolean);
} catch (e) {
  unknown(`could not list the tree's files: ${e.message.split('\n')[0]}`);
}
files = [...new Set(files)].filter(C.inScope).filter((f) => fs.existsSync(path.join(C.ROOT, f))).sort();
if (!files.length) unknown('no .js or .html file in browser scope was found');

const discarding = [];
const unread = [];
let calls = 0;
const readingFiles = new Map();
for (const rel of files) {
  const r = C.findingsIn(rel, C.readText(rel));
  calls += r.calls.length;
  for (const c of r.calls) {
    if (c.discards) discarding.push({ rel, ...c });
    else readingFiles.set(rel, (readingFiles.get(rel) || 0) + 1);
  }
  for (const u of r.unknown) unread.push({ rel, ...u });
}

console.log('Copy fallback audit: execCommand("copy") calls that throw the answer away');
console.log('=========================================================================\n');
console.log(`${files.length.toLocaleString('en-US')} browser-runtime files read (.js whole, .html by inline script and handler).`);
console.log(`${calls} execCommand("copy") call(s): ${calls - discarding.length} read the answer, ${discarding.length} throw it away.\n`);

if (discarding.length) {
  console.log(`DISCARDING (${discarding.length}): a refused copy reads as a success after these.`);
  console.log('Fix: keep the answer (ok = document.execCommand("copy")) and confirm only when it is true,');
  console.log('or route the copy through the shared copyText (script.js). Pre-existing ones are not');
  console.log('counted against a branch by check:copy-fallback; a branch that adds one fails it.\n');
  for (const d of discarding) console.log(`  ✗ ${d.rel}:${d.line}:${d.column}   ${d.text.slice(0, 120)}`);
  console.log('');
} else {
  console.log('DISCARDING: none.\n');
}

if (readingFiles.size) {
  console.log(`READING (${calls - discarding.length} in ${readingFiles.size} file(s)):`);
  for (const [rel, n] of readingFiles) console.log(`  ✓ ${rel}${n > 1 ? ` (${n})` : ''}`);
  console.log('');
}
if (!calls) {
  console.log('NOTE: no execCommand("copy") call at all. Either every fallback is gone, or the reader');
  console.log('is broken: npm run test:copy-fallback tells which.\n');
}

if (unread.length) {
  console.log(`UNKNOWN (${unread.length}): positions this audit could not read with confidence:`);
  for (const u of unread) console.log(`  ? ${u.rel}:${u.line}   ${u.reason}`);
  console.log('\nThe counts above may be wrong for these files. This is not a pass.');
  process.exit(2);
}
process.exit(0);
