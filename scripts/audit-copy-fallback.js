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
 * from the index. A symlink is not read as a script; a target that is itself
 * browser runtime is read at its own path. For a script holding a discarding
 * call it names a page that runs it (a page loads it, or loads a script that
 * does: C.reached), by the same reading.
 *
 * Exit 0 = read (discarding calls listed, not counted as a failure),
 * 2 = UNKNOWN (no file could be listed, a file could not be read, or a
 * position this module cannot read with confidence).
 */

const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

function unknown(msg) {
  console.error(`UNKNOWN: ${msg}`);
  console.error('Nothing was read. This is not a pass.');
  process.exit(2);
}
const firstLine = (e) => String((e && e.message) || e).split('\n')[0];
let C;
try {
  C = require('./lib/copy-fallback.js');
} catch (e) {
  unknown(`could not load scripts/lib/copy-fallback.js: ${firstLine(e)}`);
}
try {
  C.pageParser();
} catch (e) {
  unknown(firstLine(e));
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
const keyOfRel = (rel) => Buffer.from(rel, 'utf8').toString('latin1');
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

// Which page runs each script holding a discarding call: a page loads it, or
// loads a script that does. A call no page runs cannot mislead a visitor yet,
// and check:copy-fallback fails the branch that first wires one in.
const PAGE_AND_SCRIPT = [':(icase)*.html', ':(icase)*.htm', ':(icase)*.js', ':(icase)*.mjs'];
const notOnDisk = new Set(fromIndex.map((x) => keyOfRel(x.rel)));
// an object git grep cannot read is an error (it would exit 1, "no match")
const grepKeys = (args) => splitZ(C.grepMatches(spawnSync('git', ['--no-optional-locks', ...args], { cwd: C.ROOT, maxBuffer: 1 << 30 })))
  .map((b) => b.toString('latin1'));
/** One file's bytes as this audit reads it: from disk, else the index; null when neither can be read. */
function bytesOf(rel) {
  const key = keyOfRel(rel);
  try {
    const abs = Buffer.concat([Buffer.from(C.ROOT + path.sep), Buffer.from(key, 'latin1')]);
    if (fs.lstatSync(abs).isFile()) return fs.readFileSync(abs);
  } catch { /* not on disk: the index below */ }
  const sha = files.get(key);
  if (!sha) return null;
  try {
    const out = git(['cat-file', 'blob', sha]);
    return out;
  } catch {
    return null;
  }
}
const site = {
  mentioning(name) {
    const out = new Set();
    for (const k of grepKeys(['grep', '-z', '-l', '-F', '--untracked', '-e', name, '--', ...PAGE_AND_SCRIPT])) out.add(shown(k));
    if (notOnDisk.size) {
      for (const k of grepKeys(['grep', '-z', '-l', '-F', '--cached', '-e', name, '--', ...PAGE_AND_SCRIPT])) if (notOnDisk.has(k)) out.add(shown(k));
    }
    return [...out];
  },
  loadsMany(rels) {
    return rels.map((rel) => {
      const buf = bytesOf(rel);
      if (!buf) return null;
      const d = C.decodeSource(buf);
      if (d.bad) return null;
      try {
        return C.loadsOf(rel, d.text);
      } catch {
        return null;
      }
    });
  },
};
const ranBy = new Map();
function runsOn(script) {
  if (!ranBy.has(script)) {
    let r;
    try {
      r = C.reached(script, site);
    } catch (e) {
      r = { live: false, chain: null, unread: [], error: firstLine(e) };
    }
    ranBy.set(script, r);
  }
  return ranBy.get(script);
}

const unreadReach = []; // scripts no page could be shown to run or not run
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
      const r = runsOn(d.rel);
      const cannot = r.error || (!r.live && r.unread.length ? `${r.unread[0]} is unreadable` : null);
      if (cannot) unreadReach.push({ rel: d.rel, reason: cannot });
      live = r.live ? `; runs on ${r.chain[0]}${r.chain.length > 2 ? ` (through ${r.chain.slice(1, -1).join(' → ')})` : ''}`
        : cannot ? `; whether a page runs it could not be read (${cannot})`
          : '; runs on no page yet (check:copy-fallback fails the branch that wires it in)';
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

if (unread.length || failures.length || unreadReach.length) {
  console.log(`UNKNOWN (${unread.length + failures.length + unreadReach.length}): positions this audit could not read with confidence:`);
  for (const u of unread) console.log(`  ? ${u.rel}:${u.line}   ${u.reason}`);
  for (const f of failures) console.log(`  ? ${f.rel}   could not be read: ${f.reason}`);
  for (const u of unreadReach) console.log(`  ? ${u.rel}   whether a page runs it could not be read: ${u.reason}`);
  console.log('\nThe counts above may be wrong for these files. This is not a pass.');
  process.exit(2);
}
process.exit(0);
