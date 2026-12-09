#!/usr/bin/env node
'use strict';

/**
 * check-translation-parity.js
 *
 * Per-PR gate: for every HTML file changed in this branch, if the page is
 * part of an EN <-> locale hreflang cluster AND its structural content
 * fingerprint actually changed (a link/FAQ/section/symbol-tile added or
 * removed — not just a wording tweak), require that at least one sibling in
 * the same cluster (the EN parent, if a locale page changed; any locale
 * child, if the EN parent changed) was ALSO touched in this branch.
 *
 * This is the enforcement half of scripts/audit-translation-parity.js: the
 * audit finds existing drift across the whole site; this stops NEW drift
 * from being introduced, going both directions (EN -> locale and locale ->
 * EN), per `.claude/rules/localization.md`.
 *
 * A flagged pair is not necessarily wrong — EN and a locale page are
 * allowed to diverge when there's an explicit, agreed reason. Record that
 * reason in data/translation_parity_exceptions.json (see its own comment
 * for the entry shape) rather than silencing this check by leaving the
 * sibling stale.
 *
 * Usage:
 *   node scripts/check-translation-parity.js                 # diff against origin/main
 *   node scripts/check-translation-parity.js --base main      # diff against a different ref
 *
 * Exit code 0 = clean (or nothing to check), 1 = unresolved drift found.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { fetchBase } = require('./lib/fetch-base');
const { discoverClusters, normalizeUrl } = require('./lib/translation-clusters');
const { buildIntentModel } = require('./lib/intent-clusters');

const SITE = 'https://ultratextgen.com';
const { createFingerprinter } = require('./lib/content-fingerprint');
const { loadExceptions, createExceptionResolver, EXCEPTIONS_PATH } = require('./lib/parity-exceptions');

const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const baseIdx = args.indexOf('--base');
const requestedBase = baseIdx !== -1 ? args[baseIdx + 1] : 'origin/main';

function git(cmdArgs, opts = {}) {
  return execFileSync('git', cmdArgs, { cwd: ROOT, encoding: 'utf8', ...opts });
}

function resolveBase(base) {
  try {
    git(['rev-parse', '--verify', base], { stdio: 'ignore' });
    return base;
  } catch {
    // A missing base is fetched in a full clone. A shallow clone is not
    // fetched into: the error names the fetch to run, and the gate is UNKNOWN.
    const branch = base.replace(/^origin\//, '');
    try {
      fetchBase(ROOT, branch);
      const candidate = `origin/${branch}`;
      git(['rev-parse', '--verify', candidate], { stdio: 'ignore' });
      return candidate;
    } catch (e) {
      console.error(`Could not resolve or fetch base ref "${base}": ${e.message}`);
      process.exit(2);
    }
  }
  return base;
}

const base = resolveBase(requestedBase);

let mergeBase;
try {
  mergeBase = git(['merge-base', base, 'HEAD']).trim();
} catch (e) {
  console.error(`Could not compute merge-base of ${base} and HEAD: ${e.message}`);
  process.exit(2);
}

const changedFiles = git(['diff', '--name-only', '--diff-filter=ACMR', `${mergeBase}`, 'HEAD', '--', '*.html'])
  .split('\n')
  .map((l) => l.trim())
  .filter(Boolean);

if (changedFiles.length === 0) {
  console.log('Translation Parity Check: no changed HTML files — nothing to check.');
  process.exit(0);
}

function oldContent(rel) {
  try {
    return git(['show', `${mergeBase}:${rel}`]);
  } catch {
    return null; // new file — no "before" to diff against
  }
}

// ─── Current site state (HEAD / working tree) ──────────────────────────────

const discovered = discoverClusters(ROOT);
const { byUrl, clusters, localeCodes } = discovered;

// Language-neutral clusters (2026-11-14). A cluster with no English member is
// compared against its REFERENCE page, the registry's representative (primary,
// else origin locale member), exactly the way an English-anchored cluster is
// compared against its English page. Until now such a cluster was skipped
// entirely: a Korean + French pair could drift apart with nothing watching.
// Below, "EN"/"enAnchor" means "the cluster's reference page"; for every
// English-anchored cluster that is still the English page, unchanged.
const intentModel = buildIntentModel(ROOT, { discovered });
const neutralIdentity = new Map(); // url -> intent key, English-less clusters only
for (const c of intentModel.clusters.values()) {
  if (c.enUrl) continue;
  for (const u of c.members) neutralIdentity.set(u, c.key);
  if (c.members.length < 2 || clusters.has(c.representative)) continue;
  clusters.set(c.representative, new Set(c.members));
}

const { fingerprint, diff, score } = createFingerprinter(byUrl, localeCodes, { neutralIdentity });

const changedSet = new Set(changedFiles);

// reference url -> Set of member urls, for quick "which cluster is this page in" lookups
const clusterOf = new Map(); // canonical url -> reference (EN, or the English-less cluster's representative)
for (const [enUrl, members] of clusters) {
  for (const m of members) clusterOf.set(m, enUrl);
}

// ─── Exceptions ledger ──────────────────────────────────────────────────
// Semantics (including what `suppress` scopes) live in
// scripts/lib/parity-exceptions.js, shared with audit-translation-parity.js
// so the audit and the gate can't read the same entry two different ways.

const exceptions = loadExceptions(EXCEPTIONS_PATH);
const { findException, isBlanket, applySuppression } = createExceptionResolver(exceptions);

const partiallyExcused = []; // { enUrl, localeUrl } — entry exists but doesn't cover this change

/**
 * Does this pair's ledger entry excuse THIS branch's change to the page?
 *
 * An entry with no `suppress` block excuses the pair outright, as it always
 * has. A scoped entry excuses only what it names: `suppress` is subtracted
 * from the page's own before/after diff, and the pair is excused only if
 * nothing is left over. So an entry agreed for an <h2> difference stops
 * covering that pair the moment the same page loses an FAQ or a symbol tile.
 *
 * Before this, the gate matched on (enUrl, localeUrl) and ignored `suppress`
 * entirely, making all 98 scoped entries behave as blanket ones in CI while
 * the audit read them as written.
 *
 * `structuralDiff` is null for a page this branch adds — there is no prior
 * state to scope against, so an entry excuses it outright.
 */
function pairExcused(enUrl, localeUrl, structuralDiff) {
  const ex = findException(enUrl, localeUrl);
  if (!ex) return false;
  if (isBlanket(ex) || structuralDiff === null) return true;
  // linksDirectionless: the gate's diff is before-vs-after of one page, so its
  // onlyInEN/onlyInLocale mean removed/added rather than the audit's
  // EN-side/locale-side. See parity-exceptions.js, "TWO DIFFS, ONE LEDGER".
  const left = applySuppression(ex, structuralDiff, { linksDirectionless: true });
  if (score(left) === 0) return true;
  partiallyExcused.push({ enUrl, localeUrl });
  return false;
}

/**
 * Does every one of these link targets lack a translation in `lang`?
 *
 * Link paths arrive already normalized to their EN-canonical, locale-stripped
 * identity by the fingerprinter (e.g. "/library/vrchat-symbols/"). A target is
 * "reachable" for a locale when the EN page declares an hreflang alternate in
 * that language — i.e. a native equivalent exists and the sibling could link it.
 *
 * Conservative by design: if the target can't be resolved to a known page at
 * all, it counts as reachable, so an unknown link never silently suppresses a
 * flag. Returns false for an empty list for the same reason.
 */
function linksUnreachableFor(linkPaths, lang) {
  if (!lang || lang === 'en') return false;
  if (!linkPaths.length) return false;
  return linkPaths.every((p) => {
    const targetRec = byUrl.get(normalizeUrl(`${SITE}${p}`));
    if (!targetRec) return false; // unknown target — assume reachable, stay strict
    return !targetRec.alternates.some((a) => a.hreflang === lang);
  });
}

// ─── Check every changed page that belongs to a cluster ────────────────────

const flagged = []; // { enUrl, localeUrl, changedRel, unsyncedSiblingRels: [] }
const converged = []; // { rel, otherRel, from, to } — pairs this branch moved together, never flagged
const checkedPairs = new Set(); // dedupe: "enUrl|localeUrl"

/**
 * Did editing `rel` move it TOWARD its untouched sibling rather than away?
 *
 * This gate exists to stop EN and a locale page DRIFTING APART, and it infers
 * drift from "one side moved, the other didn't" — a proxy that inverts on a
 * backfill. A pass that adds content the other side already has (the locale
 * half of a peer-link sync, a missing FAQ ported over, an EN page catching up
 * to links its translations already carry) necessarily touches one side only,
 * and the gate reads that repair as damage.
 *
 * So measure the thing the rule is actually about: pairwise divergence before
 * vs after, scored against the untouched sibling as a fixed reference.
 *
 * Deliberately strict (`<`, not `<=`): trading one divergence for another nets
 * to zero and is exactly the drift this check is for. Returns false when there
 * is no prior state (a new page), so new pages still flag normally.
 */
function convergedTowards(rel, beforeHtml, afterHtml, fpOpts, siblingRel) {
  if (beforeHtml === null) return false;
  const siblingFp = fingerprint(fs.readFileSync(path.join(ROOT, siblingRel), 'utf8'), { relPath: siblingRel });
  const from = score(diff(fingerprint(beforeHtml, fpOpts), siblingFp));
  const to = score(diff(fingerprint(afterHtml, fpOpts), siblingFp));
  if (to >= from) return false;
  converged.push({ rel, otherRel: siblingRel, from, to });
  return true;
}

for (const rel of changedFiles) {
  const filePath = path.join(ROOT, rel);
  if (!fs.existsSync(filePath)) continue; // deleted file
  const newHtml = fs.readFileSync(filePath, 'utf8');

  const rec = [...byUrl.values()].find((r) => r.rel === rel);
  if (!rec) continue; // not part of any hreflang-bearing page at all

  const enAnchor = clusterOf.get(rec.canonical);
  if (!enAnchor) continue; // no cluster info — not this check's job (see audit-hreflang.js)

  const before = oldContent(rel);
  // Pass relPath so a pillar catalogue index is fingerprinted without its
  // inventory link set — adding a new EN page to library/index.html is not
  // translation drift, it is that locale not having the page yet. Sections,
  // FAQs and tiles on the same page are still compared. See
  // content-fingerprint.js and data/parity_catalogue_pages.json.
  const fpOpts = { relPath: rel };
  const structuralDiff = before === null ? null : diff(fingerprint(before, fpOpts), fingerprint(newHtml, fpOpts));
  const changedFingerprint = structuralDiff === null || score(structuralDiff) > 0;
  if (!changedFingerprint) continue; // byte-level edit only (typo, meta tweak) — nothing structural moved

  // Was the ONLY structural change the addition of outbound links? If so, the
  // question of whether a sibling must be touched depends on that sibling's
  // locale — see linksUnreachableFor() below. Anything else that moved (a
  // section, an FAQ, symbol tiles, a table, a combo-set section, or a removed link) is translatable content
  // and always requires the sibling to be synced or excepted.
  const addedLinks = structuralDiff ? structuralDiff.onlyInLocale : [];
  const onlyAddedLinks =
    structuralDiff !== null &&
    addedLinks.length > 0 &&
    structuralDiff.onlyInEN.length === 0 &&
    structuralDiff.h2Delta === 0 &&
    structuralDiff.faqDelta === 0 &&
    structuralDiff.symbolTilesDelta === 0 &&
    structuralDiff.tableDelta === 0 &&
    structuralDiff.collectionsOnlyInEN.length === 0 &&
    structuralDiff.collectionsOnlyInLocale.length === 0 &&
    structuralDiff.collectionGroupDeltas.length === 0;

  const members = [...clusters.get(enAnchor)].filter((u) => u !== rec.canonical);

  // Per this file's header (and `.claude/rules/localization.md`): a
  // structural change passes when AT LEAST ONE sibling in the cluster was
  // also touched in this branch — the EN parent for a locale-page change,
  // any sibling for an EN-parent change. (Bug fixed 2026-08-02: the loop
  // below used to flag every untouched (EN, locale) pair individually, so
  // an EN edit with one synced locale sibling still failed on the other
  // N-1 locales — a requirement neither the spec comment nor CLAUDE.md
  // states, and one that made any EN structural edit on a wide cluster
  // unshippable without touching every locale.)
  if (rec.canonical !== enAnchor) {
    // locale page changed — the sibling that must move with it is the EN parent
    const enRec = byUrl.get(enAnchor);
    if (!enRec) continue; // headless/broken — audit-hreflang.js's job
    const pairKey = `${enAnchor}|${rec.canonical}`;
    if (checkedPairs.has(pairKey)) continue;
    checkedPairs.add(pairKey);
    if (pairExcused(enAnchor, rec.canonical, structuralDiff)) continue;
    if (changedSet.has(enRec.rel)) continue; // EN parent touched — presumed synced

    // Repairing drift is not creating it — see convergedTowards().
    if (convergedTowards(rel, before, newHtml, fpOpts, enRec.rel)) continue;

    // No linksUnreachableFor() suppression on this branch by design: the
    // sibling here is the EN parent, and an EN page can always link another
    // EN page, so there is never "nothing it could do".
    flagged.push({ enUrl: enAnchor, localeUrl: rec.canonical, enRel: enRec.rel, localeRel: rec.rel, changedRel: rel });
  } else {
    // EN parent changed — any touched locale sibling counts as the sync
    const siblingRecs = members.map((u) => ({ url: u, rec: byUrl.get(u) })).filter((s) => s.rec);
    if (siblingRecs.length === 0) continue;
    const nonExcepted = siblingRecs.filter((s) => !pairExcused(rec.canonical, s.url, structuralDiff));
    if (nonExcepted.length === 0) continue; // every pair individually excepted

    // EN is the source locale: a new EN page gets linked from existing EN
    // pages long before (or instead of) being translated. Drop the siblings
    // that could not legitimately act on this change — where the only thing
    // that moved is links whose targets have NO counterpart in that sibling's
    // language, linking the English page from a locale page is exactly what
    // the locale-native linking rule in `.claude/rules/localization.md` forbids. Flagging
    // those would force either a wrong link or a per-page exception on
    // essentially every new EN page. The moment a translation of the target
    // exists the sibling becomes actionable again — the correct trigger,
    // because now it CAN link its native equivalent.
    const actionable = nonExcepted.filter(
      (s) => !(onlyAddedLinks && linksUnreachableFor(addedLinks, s.rec.ownLang))
    );
    if (actionable.length === 0) continue; // no sibling could act on this change

    if (actionable.some((s) => changedSet.has(s.rec.rel))) continue; // at least one sibling synced

    // Same carve-out as the locale branch, mirrored: an EN page catching up to
    // links its translations already carry has converged toward them, not
    // drifted from them. Evaluated per sibling, since one EN edit can converge
    // toward some siblings while diverging from others.
    const stillDiverging = actionable.filter(
      (s) => !convergedTowards(rel, before, newHtml, fpOpts, s.rec.rel)
    );
    if (stillDiverging.length === 0) continue;

    for (const s of stillDiverging) {
      const pairKey = `${rec.canonical}|${s.url}`;
      if (checkedPairs.has(pairKey)) continue;
      checkedPairs.add(pairKey);
      flagged.push({ enUrl: rec.canonical, localeUrl: s.url, enRel: rec.rel, localeRel: s.rec.rel, changedRel: rel });
    }
  }
}

// ─── Report ─────────────────────────────────────────────────────────────

console.log('Translation Parity Check');
console.log(`  base:                    ${base} (merge-base ${mergeBase.slice(0, 8)})`);
console.log(`  changed HTML files:      ${changedFiles.length}`);
console.log(`  pairs with unsynced content change: ${flagged.length}`);
console.log(`  pairs converged (drift repaired, not introduced): ${converged.length}`);
console.log('');

if (converged.length) {
  const shown = converged.slice(0, 15);
  console.log('Converged (the changed page moved TOWARD its untouched sibling):');
  for (const c of shown) {
    console.log(`  · ${c.rel}  divergence ${c.from} -> ${c.to}  (vs ${c.otherRel})`);
  }
  if (converged.length > shown.length) {
    console.log(`  … and ${converged.length - shown.length} more.`);
  }
  console.log('');
}

if (flagged.length) {
  const partial = new Set(partiallyExcused.map((p) => `${p.enUrl}|${p.localeUrl}`));
  for (const f of flagged) {
    console.log(`✗ ${f.changedRel} changed content, but its translation sibling was not updated in this branch:`);
    console.log(`    reference: ${f.enRel}`);
    console.log(`    sibling:   ${f.localeRel}`);
    if (partial.has(`${f.enUrl}|${f.localeUrl}`)) {
      // Without this line a scoped entry reads as a ledger that isn't working.
      console.log(
        `    NOTE: this pair HAS a translation_parity_exceptions.json entry, but its` +
          ` "suppress" block does not cover what changed here. Widen the entry only if` +
          ` the new divergence was also discussed and agreed.`
      );
    }
    console.log(
      `    Fix: update the sibling in this PR, or add an entry to data/translation_parity_exceptions.json` +
        ` documenting why they're allowed to diverge (see .claude/rules/localization.md).`
    );
    console.log('');
  }
  process.exit(1);
} else {
  console.log('No unresolved translation-parity drift introduced by this branch.');
  process.exit(0);
}
