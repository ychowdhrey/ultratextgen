#!/usr/bin/env node
'use strict';

/**
 * check-copy-fallback.js: per-PR gate. No branch adds a copy fallback that
 * throws away execCommand's answer.
 *
 * `document.execCommand("copy")` returns false when the browser refuses. A
 * fallback that ignores that goes on to say "Copied" when nothing was
 * copied. The 404 page's fallback had that shape until 2026-12-08, and the
 * fallbacks that took "did not throw" for "copied" were one step from it
 * (docs/architecture/copy-share-save.md). What counts, how a source is read
 * and which findings a branch is answerable for are defined once, in
 * scripts/lib/copy-fallback.js.
 *
 * DELTA-SCOPED: discarding calls stood on main when this was added, so a
 * state check would be red on every PR. Each file the branch changes is
 * compared with itself at the merge base (a rename git detects, with its old
 * path). A finding is the branch's when the branch wrote a line of the
 * statement that decides it, or when the base held no such finding where it
 * came from: a repaired call does not license a new one, and a standing call
 * is not blamed for moving down its file. A call moved between files, or onto
 * lines the branch wrote, counts as new: fix it in passing. A page that
 * starts loading a script no page loaded at the merge base brings that
 * script's discarding calls into the branch. Pre-existing discarding calls
 * are REPORTED every run, never silenced, and never counted against the
 * branch.
 *
 * WHAT IS READ: every version of the branch head this clone holds. The
 * committed HEAD (what CI reads), the index (what `git commit` records) and
 * the working tree (tracked files and untracked ones not ignored), each read
 * only where it differs from the others. Files come from git's objects where
 * they are not on disk (a sparse checkout); paths and contents are bytes (a
 * non-UTF-8 name, a UTF-16 script with a byte order mark); a symlink is not
 * read as a script, its target is read at its own path.
 *
 * The base must exist locally. This check never fetches: a shallow fetch into
 * a full clone makes it shallow for every worktree that shares it. CI checks
 * out full history.
 *
 * Usage:
 *   npm run check:copy-fallback
 *   node scripts/check-copy-fallback.js --base origin/main
 *
 * Exit 0 = clean, 1 = this branch adds a discarding call, 2 = UNKNOWN (a bad
 * argument, no base or merge base, a file that could not be read, or a new
 * position this module cannot read with confidence; nothing new was proven
 * absent).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const C = require('./lib/copy-fallback.js');

function unknown(msg) {
  console.error(`UNKNOWN: ${msg}`);
  console.error('Nothing was compared. This is not a pass.');
  process.exit(2);
}

// ── arguments ──────────────────────────────────────────────────────────────
let requested = 'origin/main';
{
  const argv = process.argv.slice(2);
  const bad = (msg) => unknown(`${msg}. Usage: node scripts/check-copy-fallback.js [--base <ref>]`);
  for (let k = 0; k < argv.length; k++) {
    let v;
    if (argv[k] === '--base') v = argv[++k];
    else if (argv[k].startsWith('--base=')) v = argv[k].slice('--base='.length);
    else bad(`unknown argument ${JSON.stringify(argv[k])}`);
    if (!v || v.startsWith('-')) bad('--base needs a ref');
    requested = v;
  }
}

const git = (args, input) => execFileSync('git', ['--no-optional-locks', ...args], {
  cwd: C.ROOT, maxBuffer: 1 << 30, input, stdio: ['pipe', 'pipe', 'pipe'],
});
const why = (e) => String((e && e.stderr && e.stderr.length ? e.stderr : (e && e.message)) || e).trim().split('\n')[0];

let baseSha;
try {
  baseSha = git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${requested}^{commit}`]).toString().trim();
} catch {
  baseSha = '';
}
if (!baseSha) unknown(`the base "${requested}" is not a commit in this clone. Fetch it first (git fetch origin <branch>); this check never fetches`);
let mergeBase;
try {
  mergeBase = git(['merge-base', baseSha, 'HEAD']).toString().trim();
} catch (e) {
  unknown(`no merge base between ${requested} and HEAD (a shallow clone? git fetch --deepen=200): ${why(e)}`);
}

// ── paths as bytes ─────────────────────────────────────────────────────────
// A path is kept as its exact bytes (a latin1 string, so it can key a Map)
// and shown as UTF-8.
const bytesOf = (key) => Buffer.from(key, 'latin1');
const shown = (key) => bytesOf(key).toString('utf8');
function splitZ(buf) {
  const out = [];
  let s = 0;
  for (let k = 0; k < buf.length; k++) if (buf[k] === 0) { out.push(buf.subarray(s, k)); s = k + 1; }
  if (s < buf.length) out.push(buf.subarray(s));
  return out;
}
const REGULAR = new Set(['100644', '100755']);
const NO_OBJECT = /^0+$/;

/** Objects by name (a Buffer: a sha, or rev:path), read by one git process per chunk: Buffer or null. */
function catBatch(names) {
  const out = [];
  for (let k = 0; k < names.length; k += 200) {
    const chunk = names.slice(k, k + 200);
    const buf = git(['cat-file', '--batch'], Buffer.concat(chunk.flatMap((n) => [n, Buffer.from('\n')])));
    let pos = 0;
    for (let c = 0; c < chunk.length; c++) {
      const nl = buf.indexOf(10, pos);
      if (nl < 0) throw new Error('git cat-file --batch ended early');
      const m = /^[0-9a-f]+ (\w+) (\d+)$/.exec(buf.subarray(pos, nl).toString('latin1'));
      pos = nl + 1;
      if (!m) { out.push(null); continue; }
      const size = Number(m[2]);
      out.push(m[1] === 'blob' ? buf.subarray(pos, pos + size) : null);
      pos += size + 1;
    }
  }
  return out;
}

/** The paths that differ from the merge base in one version: head path → entry; `deleted` keeps the D records. */
function rawDiff(extra, deleted) {
  const f = splitZ(git(['-c', 'core.quotePath=false', 'diff', '--raw', '-z', '-M', '--no-abbrev', '--no-ext-diff', '--no-textconv', ...extra]));
  const out = new Map();
  for (let k = 0; k < f.length;) {
    const meta = f[k++].toString('latin1');
    const m = /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])\d*$/.exec(meta);
    if (!m) throw new Error(`an unreadable git diff --raw record ${JSON.stringify(meta.slice(0, 80))}`);
    const [, srcMode, dstMode, srcSha, dstSha, status] = m;
    const a = f[k++].toString('latin1');
    const b = status === 'R' || status === 'C' ? f[k++].toString('latin1') : a;
    if (status === 'D') { if (deleted) deleted.set(srcSha, { from: a, srcMode, srcSha }); continue; }
    out.set(b, { status, from: status === 'A' ? null : a, srcMode, dstMode, srcSha, dstSha });
  }
  return out;
}

const VERSIONS = ['committed', 'staged', 'working tree'];
const diffs = new Map();
try {
  diffs.set('committed', rawDiff([mergeBase, 'HEAD']));
  diffs.set('staged', rawDiff(['--cached', mergeBase]));
  const gone = new Map();
  const work = rawDiff([mergeBase], gone);
  for (const b of splitZ(git(['ls-files', '-z', '--others', '--exclude-standard']))) {
    const key = b.toString('latin1');
    if (work.has(key)) continue;
    // A file moved with plain `mv` is untracked until staged. Paired with the
    // path it left when its bytes are identical, as git pairs an exact rename
    // once it is committed, so the local run and CI agree.
    let moved = null;
    if (C.inScope(shown(key))) {
      try {
        const buf = fs.readFileSync(Buffer.concat([Buffer.from(C.ROOT + path.sep), b]));
        moved = gone.get(crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex')) || null;
      } catch { /* read again, and reported, below */ }
    }
    if (moved) work.set(key, { status: 'R', from: moved.from, srcMode: moved.srcMode, dstMode: '100644', srcSha: moved.srcSha, dstSha: '0' });
    else work.set(key, { status: 'A', from: null, srcMode: '000000', dstMode: '100644', srcSha: '0', dstSha: '0' });
  }
  diffs.set('working tree', work);
} catch (e) {
  unknown(`could not list the files that differ from the merge base: ${why(e)}`);
}

const failures = []; // files that could not be read: UNKNOWN
const links = new Set(); // symlinks, not read as scripts

/** One version of a file's head bytes: a Buffer, null (no such file here), or a read failure recorded. */
function readHead(key, version, entry, blobs) {
  const rel = shown(key);
  if (version === 'working tree' && NO_OBJECT.test(entry.dstSha)) {
    const abs = Buffer.concat([Buffer.from(C.ROOT + path.sep), bytesOf(key)]);
    let st;
    try {
      st = fs.lstatSync(abs);
    } catch (e) {
      if (e.code !== 'ENOENT') failures.push({ rel, reason: e.code || e.message });
      return null; // not on disk: a sparse checkout, read from the index as the staged version
    }
    if (st.isSymbolicLink()) { links.add(rel); return null; }
    if (!st.isFile()) { failures.push({ rel, reason: 'not a regular file' }); return null; }
    try {
      return fs.readFileSync(abs);
    } catch (e) {
      failures.push({ rel, reason: e.code || e.message });
      return null;
    }
  }
  if (entry.dstMode === '120000') { links.add(rel); return null; }
  if (!REGULAR.has(entry.dstMode)) return null;
  const buf = blobs.get(entry.dstSha);
  if (!buf) failures.push({ rel, reason: `object ${entry.dstSha.slice(0, 12)} could not be read` });
  return buf || null;
}

// ── the branch's findings in the files it changes ──────────────────────────
const changedKeys = new Set();
for (const m of diffs.values()) for (const k of m.keys()) changedKeys.add(k);
const scoped = [...changedKeys].filter((k) => C.inScope(shown(k))).sort();

const fresh = new Map(); // finding identity → { rel, f, labels:Set, kind }
const preexisting = new Map();
const pages = []; // HTML variants, for the scripts they start loading
let variantsRead = 0;
const decodedText = (buf) => C.decodeSource(buf).text;
const idOf = (rel, f, kind) => `${rel}\u0000${f.line}\u0000${f.column || 0}\u0000${kind}\u0000${C.keyOf(f)}`;
/** Record a finding once, with the versions holding it; `split` when this file's versions differ. */
function note(into, rel, f, labels, kind, split, extra) {
  const id = idOf(rel, f, kind);
  const had = into.get(id);
  if (had) { for (const l of labels) had.labels.add(l); had.split = had.split || split; return; }
  into.set(id, { rel, f, labels: new Set(labels), kind, split, extra });
}

for (let k = 0; k < scoped.length; k += 200) {
  const chunk = scoped.slice(k, k + 200);
  const shas = new Set();
  for (const key of chunk) {
    for (const v of VERSIONS) {
      const e = diffs.get(v).get(key);
      if (e && REGULAR.has(e.dstMode) && !NO_OBJECT.test(e.dstSha)) shas.add(e.dstSha);
    }
  }
  const list = [...shas];
  const blobs = new Map();
  try {
    catBatch(list.map((s) => Buffer.from(s))).forEach((b, i) => blobs.set(list[i], b));
  } catch (e) {
    unknown(`could not read the branch's files from git: ${why(e)}`);
  }
  for (const key of chunk) {
    const rel = shown(key);
    // the distinct head byte strings across the versions, with the versions holding each
    const variants = [];
    for (const v of VERSIONS) {
      const entry = diffs.get(v).get(key);
      if (!entry) continue; // this version holds the merge base's text (or nothing): nothing new
      const buf = readHead(key, v, entry, blobs);
      if (!buf) continue;
      const same = variants.find((x) => x.buf.equals(buf));
      if (same) { same.labels.push(v); continue; }
      variants.push({ buf, labels: [v], entry });
    }
    for (const variant of variants) {
      variantsRead++;
      const head = C.sourceFindings(rel, variant.buf);
      const headDiscards = head.calls.filter((c) => c.verdict === 'discard');
      variant.split = variant.labels.length < VERSIONS.length; // some version (the base's text, or none) lacks it
      if (C.isHtml(rel)) pages.push({ rel, variant });
      if (!headDiscards.length && !head.unknown.length) continue;
      const { entry } = variant;
      let baseBuf = null;
      if (entry.from !== null && REGULAR.has(entry.srcMode)) {
        try {
          [baseBuf] = catBatch([Buffer.from(entry.srcSha)]);
        } catch (e) {
          unknown(`could not read ${shown(entry.from)} at the merge base: ${why(e)}`);
        }
        if (!baseBuf) unknown(`could not read ${shown(entry.from)} at the merge base (object ${entry.srcSha.slice(0, 12)})`);
      }
      let was = { calls: [], unknown: [] };
      let align = null;
      if (baseBuf) {
        was = C.sourceFindings(shown(entry.from), baseBuf);
        const h = C.decodeSource(variant.buf);
        const b = C.decodeSource(baseBuf);
        // bytes this module cannot decode have no lines to align: changed bytes are all new
        if (!(h.bad || b.bad) || variant.buf.equals(baseBuf)) align = C.alignLines(b.text, h.text);
      }
      const newDiscards = C.freshFindings(was.calls.filter((c) => c.verdict === 'discard'), headDiscards, align);
      for (const f of headDiscards) note(newDiscards.includes(f) ? fresh : preexisting, rel, f, variant.labels, 'discard', variant.split);
      for (const u of C.freshFindings(was.unknown, head.unknown, align)) note(fresh, rel, u, variant.labels, 'unknown', variant.split);
    }
  }
}

// ── scripts a changed page starts loading ──────────────────────────────────
const scriptFindings = new Map(); // repo path → findings, read from the working tree or the index
function findingsOfScript(rel) {
  if (scriptFindings.has(rel)) return scriptFindings.get(rel);
  let r = null;
  const abs = path.join(C.ROOT, rel);
  try {
    const st = fs.lstatSync(abs);
    if (st.isFile()) r = C.sourceFindings(rel, fs.readFileSync(abs));
  } catch {
    try {
      const [buf] = catBatch([Buffer.from(`:${rel}`, 'utf8')]);
      if (buf) r = C.sourceFindings(rel, buf);
    } catch { /* a page loading a file that does not exist is not this check's concern */ }
  }
  scriptFindings.set(rel, r);
  return r;
}
const liveCache = new Map();
/** Whether any page at the merge base loads this script. */
function liveAtBase(script) {
  if (liveCache.has(script)) return liveCache.get(script);
  const name = script.slice(script.lastIndexOf('/') + 1);
  let out;
  try {
    out = git(['grep', '-z', '-l', '-F', '-e', name, mergeBase, '--', '*.html', '*.htm']);
  } catch (e) {
    if (e.status !== 1) unknown(`could not search the merge base for pages loading ${script}: ${why(e)}`);
    out = Buffer.alloc(0);
  }
  const prefix = `${mergeBase}:`;
  const found = splitZ(out).map((b) => b.toString('utf8')).filter((s) => s.startsWith(prefix)).map((s) => s.slice(prefix.length)).filter(C.inScope);
  let live = false;
  if (found.length) {
    const bufs = catBatch(found.map((p) => Buffer.from(`${mergeBase}:${p}`, 'utf8')));
    live = found.some((p, i) => bufs[i] && C.scriptSrcs(decodedText(bufs[i]), p).includes(script));
  }
  liveCache.set(script, live);
  return live;
}
for (const { rel, variant } of pages) {
  const heads = C.scriptSrcs(decodedText(variant.buf), rel).filter((s) => C.inScope(s) && !s.includes('\n'));
  const risky = heads.filter((s) => {
    const r = findingsOfScript(s);
    return r && (r.calls.some((c) => c.verdict === 'discard') || r.unknown.length);
  });
  if (!risky.length) continue;
  const { entry } = variant;
  let before = [];
  if (entry.from !== null && REGULAR.has(entry.srcMode)) {
    const [buf] = catBatch([Buffer.from(entry.srcSha)]);
    if (!buf) unknown(`could not read ${shown(entry.from)} at the merge base`);
    before = C.scriptSrcs(decodedText(buf), shown(entry.from));
  }
  for (const s of risky) {
    if (before.includes(s) || liveAtBase(s)) continue;
    const r = findingsOfScript(s);
    const how = `${rel} starts loading it on this branch, and no page loaded it before`;
    for (const c of r.calls) if (c.verdict === 'discard') { preexisting.delete(idOf(s, c, 'discard')); note(fresh, s, c, variant.labels, 'discard', variant.split, how); }
    for (const u of r.unknown) note(fresh, s, u, variant.labels, 'unknown', variant.split, how);
  }
}

// ── standing calls in files the branch does not change ─────────────────────
let standing = [];
let standingUnread = 0;
try {
  const missing = [];
  for (const rec of splitZ(git(['ls-tree', '-r', '-z', '--full-tree', 'HEAD']))) {
    const tab = rec.indexOf(9);
    const m = /^(\d{6}) (\w+) ([0-9a-f]+)$/.exec(rec.subarray(0, tab).toString('latin1'));
    const key = rec.subarray(tab + 1).toString('latin1');
    const rel = shown(key);
    if (!m || !REGULAR.has(m[1]) || changedKeys.has(key) || !C.inScope(rel)) continue;
    const abs = Buffer.concat([Buffer.from(C.ROOT + path.sep), bytesOf(key)]);
    let buf = null;
    try {
      if (fs.lstatSync(abs).isFile()) buf = fs.readFileSync(abs);
    } catch { /* not on disk: read from git below */ }
    if (buf) standing.push(...C.sourceFindings(rel, buf).calls.filter((c) => c.verdict === 'discard').map((c) => ({ rel, ...c })));
    else missing.push({ rel, sha: m[3] });
  }
  const bufs = catBatch(missing.map((x) => Buffer.from(x.sha)));
  missing.forEach((x, i) => {
    if (!bufs[i]) { standingUnread++; return; }
    standing.push(...C.sourceFindings(x.rel, bufs[i]).calls.filter((c) => c.verdict === 'discard').map((c) => ({ rel: x.rel, ...c })));
  });
  standing = standing.filter((c) => !fresh.has(idOf(c.rel, c, 'discard'))); // brought live by a page this branch changed
} catch (e) {
  standing = null;
}

// ── report ─────────────────────────────────────────────────────────────────
const label = (x) => (x.split ? ` [${VERSIONS.filter((v) => x.labels.has(v)).join(', ')} only]` : '');
const freshDiscards = [...fresh.values()].filter((x) => x.kind === 'discard');
const freshUnknown = [...fresh.values()].filter((x) => x.kind === 'unknown');

console.log('Copy fallback check: no new execCommand("copy") call that throws the answer away');
console.log('================================================================================\n');
console.log(`Base: ${requested}   merge base: ${mergeBase.slice(0, 12)}`);
console.log(`${scoped.length} changed browser-runtime file(s), ${variantsRead} version(s) read (committed, staged and working tree where they differ).\n`);

if (freshDiscards.length) {
  console.log(`ERRORS: ${freshDiscards.length} execCommand("copy") call(s) this branch adds that throw the answer away.`);
  console.log('After one of these a refused copy reads as a success: the page confirms, counts or reports');
  console.log('a copy that did not happen.\n');
  for (const x of freshDiscards) {
    console.log(`  ✗ ${x.rel}:${x.f.line}:${x.f.column}   ${x.f.text.slice(0, 110)}${label(x)}`);
    console.log(`      ${x.f.why}${x.extra ? `; ${x.extra}` : ''}`);
  }
  console.log('\nFix: keep the answer and confirm only when it is true:');
  console.log('    let ok = false;');
  console.log('    try { ok = !!document.execCommand("copy"); } catch (e) { ok = false; }');
  console.log('    if (!ok) { /* say it failed */ }');
  console.log('or route the copy through the shared copyText (script.js), which resolves false when');
  console.log('nothing was copied. A call this branch moved, or whose statement it edited, counts as');
  console.log('new: fix it in passing.\n');
}

if (freshUnknown.length || failures.length) {
  console.log(`UNKNOWN: ${freshUnknown.length + failures.length} position(s) this check could not read with confidence:`);
  for (const x of freshUnknown) console.log(`  ? ${x.rel}:${x.f.line}   ${x.f.reason}${x.extra ? `; ${x.extra}` : ''}${label(x)}`);
  for (const f of failures) console.log(`  ? ${f.rel}   could not be read: ${f.reason}`);
  console.log('');
}
if (links.size) {
  console.log(`NOTE: ${links.size} changed symlink(s) not read as scripts (each target is read at its own path):`);
  for (const l of [...links].sort()) console.log(`  · ${l}`);
  console.log('');
}

const pre = [...[...preexisting.values()].map((x) => ({ rel: x.rel, ...x.f })), ...(standing || [])];
if (pre.length) {
  console.log(`PRE-EXISTING: ${pre.length} discarding call(s) already on the merge base. Reported, never silenced,`);
  console.log('not counted against this branch (whole-site detail: npm run audit:copy-fallback):');
  for (const p of pre) console.log(`  · ${p.rel}:${p.line}   ${p.text.slice(0, 110)}`);
  console.log('');
} else if (standing && !standingUnread) {
  console.log('PRE-EXISTING: none. Every execCommand("copy") fallback on the site reads its answer.\n');
}
if (!standing || standingUnread) {
  console.log('NOTE: the site-wide standing list could not be read in full; the branch comparison above is unaffected.\n');
}

if (freshDiscards.length) {
  console.log(`FAIL: ${freshDiscards.length} discarding call(s) added by this branch.`);
  process.exit(1);
}
if (freshUnknown.length || failures.length) {
  console.log('UNKNOWN: no discarding call was found, but not every changed position could be read. This is not a pass.');
  process.exit(2);
}
console.log('PASS: this branch adds no copy fallback that throws the answer away.');
process.exit(0);
