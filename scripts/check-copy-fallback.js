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
 * (docs/architecture/copy-share-save.md). What counts, how a source is read,
 * which scripts a source loads and which findings a branch is answerable for
 * are defined once, in scripts/lib/copy-fallback.js.
 *
 * DELTA-SCOPED: discarding calls stood on main when this was added, so a
 * state check would be red on every PR. Each file the branch changes is
 * compared with itself at the merge base (a rename git detects, with its old
 * path when that path was browser runtime). A finding is the branch's when
 * the branch wrote a line of the statement that decides it, or when the base
 * held no such finding where it came from: a repaired call does not license
 * a new one, and a standing call is not blamed for moving down its file. A
 * call moved between files, or onto lines the branch wrote, counts as new:
 * fix it in passing. A script that runs on no page at the merge base and on
 * some page in the branch brings its discarding and UNKNOWN calls into the
 * branch: a page loads it, or loads a script that does (a script element, an
 * import, a loader's URL), and wiring a dormant module in is how its fallback
 * reaches visitors. Pre-existing discarding calls are REPORTED every run, never
 * silenced, and never counted against the branch.
 *
 * WHAT IS READ: every version of the branch head this clone holds. The
 * committed HEAD (what CI reads), the index (what `git commit` records) and
 * the working tree (tracked files and untracked ones not ignored, which git
 * itself pairs with the paths they left, through a temporary index, as it
 * will pair them once they are added). Each version is answered for as a
 * whole tree, read where it differs from the others. Files come from git's
 * objects where they are not on disk (a sparse checkout); paths and contents
 * are bytes (a non-UTF-8 name, a UTF-16 script with a byte order mark). A
 * symlink is not read as a script; a target that is itself browser runtime
 * is read at its own path.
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
 * argument, no base or merge base, a file that could not be read, a new
 * position this module cannot read with confidence, or an error that stopped
 * the check; nothing new was proven absent).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

function unknown(msg) {
  console.error(`UNKNOWN: ${msg}`);
  console.error('Nothing was compared. This is not a pass.');
  process.exit(2);
}
const why = (e) => String((e && e.stderr && e.stderr.length ? e.stderr : (e && e.message)) || e).trim().split('\n')[0];

let C;
try {
  C = require('./lib/copy-fallback.js');
} catch (e) {
  unknown(`could not load scripts/lib/copy-fallback.js: ${why(e)}`);
}
try {
  C.pageParser();
} catch (e) {
  unknown(why(e));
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

const git = (args, input, env) => execFileSync('git', ['--no-optional-locks', ...args], {
  cwd: C.ROOT, maxBuffer: 1 << 30, input, stdio: ['pipe', 'pipe', 'pipe'], env: env ? { ...process.env, ...env } : undefined,
});

// ── paths as bytes ─────────────────────────────────────────────────────────
// A path is kept as its exact bytes (a latin1 string, so it can key a Map)
// and shown as UTF-8.
const bytesOf = (key) => Buffer.from(key, 'latin1');
const shown = (key) => bytesOf(key).toString('utf8');
const keyOfRel = (rel) => Buffer.from(rel, 'utf8').toString('latin1');
const absOf = (key) => Buffer.concat([Buffer.from(C.ROOT + path.sep), bytesOf(key)]);
function splitZ(buf) {
  const out = [];
  let s = 0;
  for (let k = 0; k < buf.length; k++) if (buf[k] === 0) { out.push(buf.subarray(s, k)); s = k + 1; }
  if (s < buf.length) out.push(buf.subarray(s));
  return out;
}
const REGULAR = new Set(['100644', '100755']);
const VERSIONS = ['committed', 'staged', 'working tree'];
// the files a page or script can be: what git grep searches for a script's name
const PAGE_AND_SCRIPT = [':(icase)*.html', ':(icase)*.htm', ':(icase)*.js', ':(icase)*.mjs'];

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
const blobCache = new Map();
/** Read blobs not yet cached, in one batch. */
function prefetch(shas) {
  const need = [...new Set(shas)].filter((s) => s && !blobCache.has(s));
  if (!need.length) return;
  catBatch(need.map((s) => Buffer.from(s))).forEach((b, i) => blobCache.set(need[i], b));
}
function blobOf(sha) {
  prefetch([sha]);
  return blobCache.get(sha) || null;
}

/** A tree's regular files and links: path key → { mode, sha }. */
function lsTree(rev) {
  const out = new Map();
  for (const rec of splitZ(git(['ls-tree', '-r', '-z', '--full-tree', rev]))) {
    const tab = rec.indexOf(9);
    const m = /^(\d{6}) (\w+) ([0-9a-f]+)$/.exec(rec.subarray(0, tab).toString('latin1'));
    if (m) out.set(rec.subarray(tab + 1).toString('latin1'), { mode: m[1], sha: m[3] });
  }
  return out;
}

/** The paths that differ from the merge base in one version: { changed: head path → entry, gone: base paths absent here }. */
function rawDiff(extra, env) {
  const f = splitZ(git(['-c', 'core.quotePath=false', 'diff', '--raw', '-z', '-M', '--no-abbrev', '--no-ext-diff', '--no-textconv', ...extra], undefined, env));
  const changed = new Map();
  const gone = new Set();
  for (let k = 0; k < f.length;) {
    const meta = f[k++].toString('latin1');
    const m = /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])\d*$/.exec(meta);
    if (!m) throw new Error(`an unreadable git diff --raw record ${JSON.stringify(meta.slice(0, 80))}`);
    const [, srcMode, dstMode, srcSha, dstSha, status] = m;
    const a = f[k++].toString('latin1');
    const b = status === 'R' || status === 'C' ? f[k++].toString('latin1') : a;
    if (status === 'D' || status === 'R') gone.add(a);
    if (status === 'D') continue;
    changed.set(b, { status, from: status === 'A' ? null : a, srcMode, dstMode, srcSha, dstSha });
  }
  return { changed, gone };
}

/**
 * The working tree against the merge base, as `git add -A` would record it:
 * untracked files enter a copy of the index as intent-to-add entries, so git
 * pairs each with a path it left by its own rename detection, exact or not,
 * one destination per source. The real index is never written.
 */
function worktreeDiff(mergeBase) {
  const index = path.resolve(C.ROOT, git(['rev-parse', '--git-path', 'index']).toString().trim());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-fallback-index-'));
  try {
    const tmp = path.join(dir, 'index');
    try {
      fs.copyFileSync(index, tmp);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e; // a repository with no index yet
    }
    const env = { GIT_INDEX_FILE: tmp };
    // a nested repository is listed as dir/: git add would record it as a submodule, not files
    const others = splitZ(git(['ls-files', '-z', '--others', '--exclude-standard'])).filter((b) => b.length && b[b.length - 1] !== 0x2f);
    if (others.length) {
      git(['--literal-pathspecs', 'add', '--intent-to-add', '--pathspec-from-file=-', '--pathspec-file-nul'],
        Buffer.concat(others.flatMap((b) => [b, Buffer.from([0])])), env);
    }
    return rawDiff([mergeBase], env);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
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

  const diffs = new Map();
  let baseTree;
  let headTree;
  try {
    diffs.set('committed', rawDiff([mergeBase, 'HEAD']));
    diffs.set('staged', rawDiff(['--cached', mergeBase]));
    diffs.set('working tree', worktreeDiff(mergeBase));
    baseTree = lsTree(mergeBase);
    headTree = lsTree('HEAD');
  } catch (e) {
    unknown(`could not list the files that differ from the merge base: ${why(e)}`);
  }

  const failures = []; // files that could not be read: UNKNOWN
  const links = new Set(); // symlinks, not read as scripts
  /** A source's findings, or null with the failure recorded. */
  const findingsOf = (rel, buf) => {
    try {
      return C.sourceFindings(rel, buf);
    } catch (e) {
      failures.push({ rel, reason: why(e) });
      return null;
    }
  };

  /**
   * One version of a head path's bytes: a Buffer, null (nothing this check
   * reads here: a symlink, or a failure recorded), or undefined for a file
   * the working tree does not hold on disk (a sparse checkout), whose bytes
   * are the index's.
   */
  function readHead(key, version, entry) {
    const rel = shown(key);
    if (entry.status === 'U') { failures.push({ rel, reason: 'unmerged in the index: resolve the conflict first' }); return null; }
    if (entry.dstMode === '120000') { links.add(rel); return null; }
    if (version === 'working tree') {
      const abs = absOf(key);
      let st = null;
      try {
        st = fs.lstatSync(abs);
      } catch (e) {
        if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') { failures.push({ rel, reason: e.code || e.message }); return null; }
      }
      if (!st) return undefined;
      if (st.isSymbolicLink()) { links.add(rel); return null; }
      if (!st.isFile()) { failures.push({ rel, reason: 'not a regular file' }); return null; }
      try {
        return fs.readFileSync(abs);
      } catch (e) {
        failures.push({ rel, reason: e.code || e.message });
        return null;
      }
    }
    if (!REGULAR.has(entry.dstMode)) return null; // a submodule: not a file of this repository
    const buf = blobOf(entry.dstSha);
    if (!buf) failures.push({ rel, reason: `object ${entry.dstSha.slice(0, 12)} could not be read` });
    return buf;
  }

  // ── each changed file, in each version ───────────────────────────────────
  const touched = new Set();
  for (const d of diffs.values()) {
    for (const k of d.changed.keys()) touched.add(k);
    for (const k of d.gone) touched.add(k);
  }
  const scoped = [...touched].filter((k) => C.inScope(shown(k))).sort();
  // key → Map(version → variant | 'base' (the merge base's bytes) | 'gone')
  const variantAt = new Map();
  const variantsOf = new Map();
  for (let k = 0; k < scoped.length; k += 200) {
    const chunk = scoped.slice(k, k + 200);
    try {
      prefetch(chunk.flatMap((key) => VERSIONS.map((v) => diffs.get(v).changed.get(key))
        .filter((e) => e && REGULAR.has(e.dstMode) && !/^0+$/.test(e.dstSha)).map((e) => e.dstSha)));
    } catch (e) {
      unknown(`could not read the branch's files from git: ${why(e)}`);
    }
    for (const key of chunk) {
      const at = new Map();
      const variants = [];
      for (const v of VERSIONS) {
        const d = diffs.get(v);
        const entry = d.changed.get(key);
        if (!entry) { at.set(v, d.gone.has(key) ? 'gone' : 'base'); continue; }
        const buf = readHead(key, v, entry);
        if (buf === undefined) {
          const staged = at.get('staged');
          if (typeof staged === 'object') staged.labels.push(v);
          at.set(v, staged);
          continue;
        }
        if (!buf) { at.set(v, 'gone'); continue; }
        // compared with its old path only where that path was browser runtime
        const fromKey = entry.from !== null && REGULAR.has(entry.srcMode) && C.inScope(shown(entry.from)) ? entry.from : null;
        const srcSha = fromKey === null ? null : entry.srcSha;
        let va = variants.find((x) => x.buf.equals(buf) && x.fromKey === fromKey && x.srcSha === srcSha);
        if (!va) {
          va = { id: String(variants.length), buf, labels: [], fromKey, srcSha, head: null };
          variants.push(va);
        }
        va.labels.push(v);
        at.set(v, va);
      }
      variantAt.set(key, at);
      variantsOf.set(key, variants);
    }
  }

  const fresh = new Map(); // finding identity → { rel, f, labels:Set, kind, extra }
  const preexisting = new Map();
  let variantsRead = 0;
  const idOf = (rel, f, kind) => `${rel}\u0000${f.line}\u0000${f.column || 0}\u0000${kind}\u0000${C.keyOf(f)}`;
  /** Record a finding once, with the versions holding it. */
  function note(into, rel, f, labels, kind, extra) {
    const id = idOf(rel, f, kind);
    const had = into.get(id);
    if (had) { for (const l of labels) had.labels.add(l); return; }
    into.set(id, { rel, f, labels: new Set(labels), kind, extra });
  }
  const discardsOf = (r) => r.calls.filter((c) => c.verdict === 'discard');

  for (const key of scoped) {
    const rel = shown(key);
    for (const va of variantsOf.get(key)) {
      variantsRead++;
      const head = findingsOf(rel, va.buf);
      va.head = head;
      if (!head) continue;
      const headDiscards = discardsOf(head);
      if (!headDiscards.length && !head.unknown.length) continue;
      let was = { calls: [], unknown: [] };
      let align = null;
      if (va.fromKey !== null) {
        let baseBuf;
        try {
          baseBuf = blobOf(va.srcSha);
        } catch (e) {
          unknown(`could not read ${shown(va.fromKey)} at the merge base: ${why(e)}`);
        }
        if (!baseBuf) unknown(`could not read ${shown(va.fromKey)} at the merge base (object ${va.srcSha.slice(0, 12)})`);
        const b0 = findingsOf(shown(va.fromKey), baseBuf);
        if (!b0) continue; // the failure is UNKNOWN
        was = b0;
        const h = C.decodeSource(va.buf);
        const b = C.decodeSource(baseBuf);
        // bytes this module cannot decode have no lines to align: changed bytes are all new
        if (!(h.bad || b.bad) || va.buf.equals(baseBuf)) align = C.alignLines(b.text, h.text);
      }
      const newDiscards = C.freshFindings(discardsOf(was), headDiscards, align);
      for (const f of headDiscards) note(newDiscards.includes(f) ? fresh : preexisting, rel, f, va.labels, 'discard');
      for (const u of C.freshFindings(was.unknown, head.unknown, align)) note(fresh, rel, u, va.labels, 'unknown');
    }
  }

  // ── standing calls in files the branch does not change ───────────────────
  const standingScripts = new Map(); // key → findings: a script that may run nowhere yet
  let standing = [];
  let standingUnread = 0;
  {
    const onDisk = [];
    const fromGit = [];
    for (const [key, e] of headTree) {
      if (!REGULAR.has(e.mode) || touched.has(key) || !C.inScope(shown(key))) continue;
      let buf = null;
      try {
        if (fs.lstatSync(absOf(key)).isFile()) buf = fs.readFileSync(absOf(key));
      } catch { /* not on disk: read from git below */ }
      if (buf) onDisk.push({ key, buf });
      else fromGit.push({ key, sha: e.sha });
    }
    try {
      prefetch(fromGit.map((x) => x.sha));
    } catch { /* counted unread below */ }
    for (const x of fromGit) {
      const buf = blobCache.get(x.sha);
      if (buf) onDisk.push({ key: x.key, buf });
      else standingUnread++;
    }
    for (const { key, buf } of onDisk) {
      const rel = shown(key);
      let r;
      try {
        r = C.sourceFindings(rel, buf);
      } catch {
        standingUnread++;
        continue;
      }
      const d = discardsOf(r);
      standing.push(...d.map((c) => ({ rel, ...c })));
      if (!C.isHtml(rel) && (d.length || r.unknown.length)) standingScripts.set(key, r);
    }
  }

  // ── scripts a page starts running ────────────────────────────────────────
  const baseFindings = new Map();
  /** A changed file's findings at the merge base, where a version still holds those bytes. */
  const findingsAtBase = (key) => {
    if (!baseFindings.has(key)) {
      const e = baseTree.get(key);
      const buf = e && REGULAR.has(e.mode) ? blobOf(e.sha) : null;
      baseFindings.set(key, buf ? findingsOf(shown(key), buf) : null);
    }
    return baseFindings.get(key);
  };
  for (const key of scoped) {
    if (![...variantAt.get(key).values()].includes('base')) continue;
    const r = findingsAtBase(key);
    const labels = VERSIONS.filter((v) => variantAt.get(key).get(v) === 'base');
    if (r) for (const f of discardsOf(r)) note(preexisting, shown(key), f, labels, 'discard');
  }

  const mentions = new Map();
  /** The files at the merge base whose bytes spell a name: path keys. */
  function mentioningAtBase(name) {
    if (!mentions.has(name)) {
      // an object git grep cannot read is an error (it would exit 1, "no match")
      const out = C.grepMatches(spawnSync('git', ['--no-optional-locks', 'grep', '-z', '-l', '-F', '-e', name, mergeBase, '--',
        ...PAGE_AND_SCRIPT], { cwd: C.ROOT, maxBuffer: 1 << 30 }));
      const prefix = Buffer.from(`${mergeBase}:`);
      mentions.set(name, splitZ(out).filter((b) => b.subarray(0, prefix.length).equals(prefix))
        .map((b) => b.subarray(prefix.length).toString('latin1')));
    }
    return mentions.get(name);
  }
  /** One version of the tree (null: the merge base), as C.reached reads it. */
  function siteAt(v) {
    const cache = new Map();
    // a Buffer, [] for an entry that is not a file (it loads nothing), or null (unreadable)
    const bytesAt = (key) => {
      if (v !== null && touched.has(key) && variantAt.has(key)) {
        const x = variantAt.get(key).get(v);
        if (typeof x === 'object') return x.buf;
        if (x === 'gone') return [];
      }
      const e = baseTree.get(key);
      if (!e) return [];
      return REGULAR.has(e.mode) ? blobOf(e.sha) : [];
    };
    return {
      mentioning(name) {
        const out = new Set();
        for (const key of mentioningAtBase(name)) if (v === null || !touched.has(key)) out.add(shown(key));
        if (v !== null) {
          const needle = Buffer.from(name, 'utf8');
          for (const key of scoped) {
            const buf = bytesAt(key);
            if (Buffer.isBuffer(buf) && buf.includes(needle)) out.add(shown(key));
          }
        }
        return [...out];
      },
      loadsMany(rels) {
        const keys = rels.map(keyOfRel);
        prefetch(keys.filter((key) => v === null || !touched.has(key)).map((key) => baseTree.get(key))
          .filter((e) => e && REGULAR.has(e.mode)).map((e) => e.sha));
        return keys.map((key, i) => {
          if (!cache.has(key)) {
            const buf = bytesAt(key);
            let r = null;
            if (Array.isArray(buf)) r = [];
            else if (buf) {
              const d = C.decodeSource(buf);
              if (!d.bad) {
                try {
                  r = C.loadsOf(rels[i], d.text);
                } catch {
                  r = null;
                }
              }
            }
            cache.set(key, r);
          }
          return cache.get(key);
        });
      },
    };
  }
  const baseSite = siteAt(null);
  const ranAtBase = new Map();
  const liveAtBase = (key) => {
    if (!ranAtBase.has(key)) ranAtBase.set(key, C.reached(shown(key), baseSite));
    return ranAtBase.get(key);
  };
  const unreached = (rel, labels, reason) => note(fresh, rel, { line: 1, reason, key: `unreached: ${reason}` }, labels, 'unknown');

  // versions holding the same tree answer together
  const groups = new Map();
  for (const v of VERSIONS) {
    const sig = scoped.map((key) => {
      const x = variantAt.get(key).get(v);
      return typeof x === 'object' ? `v${x.id}` : x;
    }).join('\u0000');
    if (!groups.has(sig)) groups.set(sig, []);
    groups.get(sig).push(v);
  }
  for (const labels of groups.values()) {
    const site = siteAt(labels[0]);
    const targets = [];
    for (const [key, r] of standingScripts) targets.push({ key, r, from: key });
    for (const key of scoped) {
      if (C.isHtml(shown(key))) continue;
      const x = variantAt.get(key).get(labels[0]);
      if (x === 'base') {
        const r = findingsAtBase(key);
        if (r) targets.push({ key, r, from: key });
      } else if (typeof x === 'object' && x.head) {
        targets.push({ key, r: x.head, from: x.fromKey });
      }
    }
    for (const t of targets) {
      const discards = discardsOf(t.r);
      if (!discards.length && !t.r.unknown.length) continue;
      const rel = shown(t.key);
      const head = C.reached(rel, site);
      if (!head.live) {
        if (head.unread.length) unreached(rel, labels, `whether a page runs it could not be read (${head.unread[0]} is unreadable)`);
        continue;
      }
      if (t.from === null) continue; // new here: every call in it is the branch's already
      const base = liveAtBase(t.from);
      if (base.live) continue;
      if (base.unread.length) {
        unreached(rel, labels, `whether a page ran it at the merge base could not be read (${base.unread[0]} is unreadable)`);
        continue;
      }
      const how = `a page runs it on this branch (${head.chain.join(' → ')}) and none did at the merge base`;
      for (const c of discards) {
        preexisting.delete(idOf(rel, c, 'discard'));
        note(fresh, rel, c, labels, 'discard', how);
      }
      for (const u of t.r.unknown) note(fresh, rel, u, labels, 'unknown', how);
    }
  }
  standing = standing.filter((c) => !fresh.has(idOf(c.rel, c, 'discard')));

  // ── report ───────────────────────────────────────────────────────────────
  const label = (x) => (x.labels.size < VERSIONS.length ? ` [${VERSIONS.filter((v) => x.labels.has(v)).join(', ')} only]` : '');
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
    console.log(`NOTE: ${links.size} changed symlink(s), not read as scripts (a target that is itself browser runtime is read at its own path):`);
    for (const l of [...links].sort()) console.log(`  · ${l}`);
    console.log('');
  }

  const pre = [...[...preexisting.values()].map((x) => ({ rel: x.rel, ...x.f })), ...standing];
  if (pre.length) {
    console.log(`PRE-EXISTING: ${pre.length} discarding call(s) already on the merge base. Reported, never silenced,`);
    console.log('not counted against this branch (whole-site detail: npm run audit:copy-fallback):');
    for (const p of pre) console.log(`  · ${p.rel}:${p.line}   ${p.text.slice(0, 110)}`);
    console.log('');
  } else if (!standingUnread) {
    console.log('PRE-EXISTING: none. Every execCommand("copy") fallback on the site reads its answer.\n');
  }
  if (standingUnread) {
    console.log(`NOTE: ${standingUnread} unchanged file(s) could not be read for the site-wide standing list; the branch comparison above is unaffected.\n`);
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
}

try {
  main();
} catch (e) {
  unknown(`the check stopped on an error before it could answer: ${why(e)}`);
}
