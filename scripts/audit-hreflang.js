#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { globSync } = require('glob');

const ROOT = path.resolve(__dirname, '..');
const FIX = process.argv.includes('--fix');

// --scope-files <path...> (only meaningful with --fix): the audit always
// scans the WHOLE tree — reciprocity can't be judged from a subset — but
// writes are restricted to the named files plus the members of their own
// hreflang clusters. Siblings must stay writable (adding a page means its
// cluster gains back-links), but pages in unrelated clusters must never be
// mutated by a scoped run. This exists because an unscoped fix pass once
// edited two ratified local-only pages in a cluster the invoking PR never
// touched (`148fcd59`).
const argvTail = process.argv.slice(2);
const scopeIdx = argvTail.indexOf('--scope-files');
const scopeFiles = [];
if (scopeIdx !== -1) {
  for (let i = scopeIdx + 1; i < argvTail.length && !argvTail[i].startsWith('--'); i++) scopeFiles.push(argvTail[i]);
}

// Same skip pattern as check-gtm.js — embeds/widgets/tests don't carry a real hreflang cluster.
const SKIP_SEGMENTS = ['embed', 'widget', 'test', 'demo', '404', '_root'];
const SKIP_DIRS = ['node_modules', 'reports', 'data', 'functions', 'fonts'];

function shouldSkip(filePath) {
  const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
  // _root.html is a literal build duplicate of index.html (see package.json's
  // "build" script) — it shares the homepage's canonical URL and would
  // collide with it in the URL->page map, not a distinct page to audit.
  if (rel === '_root.html') return true;
  const segments = rel.split('/');
  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (SKIP_SEGMENTS.includes(lower)) return true;
    if (SKIP_DIRS.includes(lower)) return true;
    if (/\.(test|demo|widget|embed)\b/i.test(seg)) return true;
  }
  return false;
}

function getAttr(tag, name) {
  // Some generated pages use single-quoted attributes instead of double — support both.
  const m = tag.match(new RegExp(name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i'));
  return m ? (m[1] !== undefined ? m[1] : m[2]) : null;
}

function normalize(url) {
  if (!url) return url;
  return url.trim().replace(/^http:/, 'https:').replace(/\/+$/, '/');
}

// A bare site root or bare `/xx/` locale homepage. Some pages fall back to
// linking the homepage as a placeholder "EN version" when no real translated
// counterpart exists — that's a fine claim for THAT page to make, but it must
// never be auto-propagated as a sibling relationship into another page's
// reconstructed cluster, and the homepage itself must never be auto-edited to
// link back to one arbitrary subpage.
function isHomepage(url) {
  return /^https:\/\/ultratextgen\.com\/([a-z]{2}(-[a-z]+)?\/)?$/.test(url);
}

function extractLinks(html) {
  let canonical = null;
  const alternates = []; // { hreflang, href }
  const tagRe = /<link\b[^>]*>/gi;
  let m;
  while ((m = tagRe.exec(html))) {
    const tag = m[0];
    const rel = (getAttr(tag, 'rel') || '').toLowerCase();
    const href = getAttr(tag, 'href');
    if (!href) continue;
    if (rel === 'canonical') {
      canonical = href;
    } else if (rel === 'alternate') {
      const hreflang = getAttr(tag, 'hreflang');
      if (hreflang) alternates.push({ hreflang, href });
    }
  }
  return { canonical, alternates };
}

// ─── Scan every page that has a canonical tag ─────────────────────────────────

const files = globSync('**/*.html', { cwd: ROOT, absolute: true }).filter((f) => !shouldSkip(f));

if (!files.length) {
  console.error('UNKNOWN: no .html page found, so nothing was checked; this is not a pass');
  process.exit(2);
}

const pages = []; // pages that declare at least one alternate (the "cluster" pages)
const byUrl = new Map(); // normalized canonical url -> page-like record (cluster page OR headless page)

for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const html = fs.readFileSync(file, 'utf8');
  const { canonical, alternates } = extractLinks(html);
  if (!canonical) continue; // no canonical at all — not part of any hreflang audit
  const htmlLangMatch = /<html\b[^>]*\blang="([^"]+)"/i.exec(html);

  const canon = normalize(canonical);
  const alts = alternates.map((a) => ({ hreflang: a.hreflang, href: normalize(a.href) }));
  const selfEntry = alts.find((a) => a.href === canon && a.hreflang !== 'x-default');
  const record = { rel, filePath: file, canonical: canon, alternates: alts, ownLang: selfEntry ? selfEntry.hreflang : null,
    htmlLang: htmlLangMatch ? htmlLangMatch[1].toLowerCase() : null };

  byUrl.set(canon, record);
  if (alts.length > 0) pages.push(record);
}

console.log('hreflang Reciprocity Audit');
console.log(`  Pages with a canonical tag:      ${byUrl.size}`);
console.log(`  Pages declaring hreflang:        ${pages.length}`);

const brokenList = []; // target href matches no known page at all
const headless = new Map(); // target record -> [{ sourcePage, hreflang }]  (target exists, but has zero alternates)
const nonReciprocal = []; // { page, target, hreflang }  (target exists, has alternates, doesn't link back)
const placeholderEnFallback = []; // { page, target, hreflang } — subpage claims a bare homepage as its "EN version"

for (const page of pages) {
  for (const alt of page.alternates) {
    if (alt.hreflang === 'x-default') continue; // informational hint, not a reciprocal pair
    if (alt.href === page.canonical) continue; // self-reference, expected

    const target = byUrl.get(alt.href);
    if (!target) {
      brokenList.push(`${page.rel}  declares hreflang="${alt.hreflang}" -> ${alt.href}  (target page not found)`);
      continue;
    }

    if (target.alternates.length === 0) {
      const arr = headless.get(target) || [];
      arr.push({ sourcePage: page, hreflang: alt.hreflang });
      headless.set(target, arr);
      continue;
    }

    const linksBack = target.alternates.some((a) => a.href === page.canonical);
    if (!linksBack && page.ownLang) {
      // A SUBPAGE claiming a bare homepage as its "EN version" is the
      // documented placeholder for a ratified local-only page (CLAUDE.md,
      // "Ratified local-only exceptions": x-default/en fall back to the bare
      // EN homepage "as a generic default only … not a translation-equivalence
      // claim, so it does not need to be (and should not be) auto-propagated
      // as a real sibling relationship"). The --fix pass has always refused to
      // repair these, so reporting them as blocking issues made the audit
      // permanently red on a state it declines to change. Classify them
      // separately: informational, never blocking. Homepage-to-homepage claims
      // (locale homepages listing each other) are a real cluster and stay in
      // nonReciprocal.
      if (isHomepage(target.canonical) && !isHomepage(page.canonical)) {
        placeholderEnFallback.push({ page, target, hreflang: page.ownLang });
      } else {
        nonReciprocal.push({ page, target, hreflang: page.ownLang });
      }
    }
  }
}

// The language-neutral intent model (2026-11-14, scripts/lib/intent-clusters.js):
// which cluster each page is in regardless of whether it has an English member,
// its canonical intent, and the x-default the registry expects for it. A
// placeholder-homepage claim on a page that is pinned in data/canonical_intents.json
// is the recorded legacy shape of a registered page; on any other page it is
// unexplained. (Until 2026-11-14 this read data/english_parent_exceptions.json,
// now retired.) This audit only annotates, so an unregistered claim stays visible.
const intentClusters = require('./lib/intent-clusters');
const intentModel = intentClusters.buildIntentModel(ROOT);
const registeredPages = new Set(
  intentModel.registry.intents.flatMap((r) => (r.pages || []).map((u) => normalize(u)))
);
function intentClusterOf(url) {
  const key = intentModel.clusterOfUrl.get(url);
  return key ? intentModel.clusters.get(key) : null;
}

// x-default direction. Reciprocity alone can't catch a wrong x-default — a
// cluster can be perfectly reciprocal while every member's x-default points at
// the Spanish URL — so it needs its own pass. This has been the single
// most-repeated hreflang bug on the site.
//
// Policy (2026-11-14, docs/architecture/language-neutral-intents.md §x-default):
// a cluster registered in data/canonical_intents.json gets the x-default the
// registry resolves (its declared xDefault, else the policy fallback order —
// English first when an English member exists — else none). An unregistered
// cluster with an English member keeps the old rule: x-default = that member.
// It never defaults to a page's own URL on a non-English page.
const badXDefault = []; // { page, current, expected }
// A block with NO x-default at all. The direction pass below cannot see this
// class — its first act is `if (!xd) continue`, so a page that never declares
// the tag is skipped in silence, which is why 30 pages shipped without one
// while this audit reported "x-default not pointing at EN: 0". Absence and
// correctness are different questions and each needs its own pass.
const missingXDefault = []; // { page, expected }
const conflictedBlocks = []; // pages whose own block declares a code twice
for (const page of pages) {
  const xd = page.alternates.find((a) => a.hreflang === 'x-default');

  // A block that declares the same hreflang code twice with different hrefs is
  // two clusters stacked into one page. Which cluster owns the page is an
  // editorial call, so retargeting its x-default would be picking a side.
  // Same policy the --fix pass already applies to conflicting codes: flag for
  // manual review, never auto-resolve.
  const seen = new Map();
  let conflicted = false;
  for (const a of page.alternates) {
    if (a.hreflang === 'x-default') continue;
    if (seen.has(a.hreflang) && seen.get(a.hreflang) !== a.href) conflicted = true;
    seen.set(a.hreflang, a.href);
  }
  if (conflicted) {
    conflictedBlocks.push(page);
    continue;
  }

  const ic = intentClusterOf(page.canonical);
  if (ic && ic.idSource === 'registry') {
    const exp = ic.expectedXDefault;
    if (exp.mode === 'none') {
      if (xd) badXDefault.push({ page, current: xd.href, expected: null, source: exp.source });
    } else if (!xd) {
      missingXDefault.push({ page, expected: exp.href, source: exp.source });
    } else if (xd.href !== exp.href) {
      badXDefault.push({ page, current: xd.href, expected: exp.href, source: exp.source });
    }
    continue;
  }

  // Unregistered: the cluster's English member, as this page itself declares it.
  const enAlt = page.alternates.find((a) => a.hreflang === 'en');
  if (!enAlt) continue; // no EN member and no record — check:canonical-intents reports the missing record
  if (!xd) {
    missingXDefault.push({ page, expected: enAlt.href, source: 'legacy:en' });
  } else if (xd.href !== enAlt.href) {
    badXDefault.push({ page, current: xd.href, expected: enAlt.href, source: 'legacy:en' });
  }
}

// ─── Unreferenced locale pages: no self-reference, and nobody names them ──────
//
// The `headless` map above is EDGE-DRIVEN: it is populated while walking each
// cluster page's own alternates, so it can only ever see a target that some
// OTHER page already names. A locale page that declares no hreflang at all AND
// that no page references produces no edge, so nothing above sees it. Nor can
// audit-hreflang-completeness.js, which reconstructs cluster membership from
// each page's own hreflang="en" — a page with no block declares no parent and
// is simply not a member of anything.
//
// So the one shape nothing covered is a locale page that is invisible to a
// reciprocity walk and to a membership walk at the same time. CLAUDE.md's
// "Locale Parent Governance" section already names this gap and recommends an
// "occasional manual spot-check for headless pages" — a standing
// recommendation that, in practice, produced none. Real case found 2026-09-13:
// es/letras-en-otros-idiomas/ shipped 2026-07-08 carrying a visible language
// switcher and zero hreflang tags, with three instruments all reporting clean.
//
// This walks byUrl directly (every page with a canonical, cluster or not)
// rather than the edges, which is what makes it able to see a page nothing
// points at. Scoped to locale pages: 210 English pages legitimately carry no
// hreflang because they have no translations, and an EN page is its own
// x-default by definition.
//
// Reported, never auto-fixed. A missing self-reference is mechanically
// unambiguous, but the x-default that belongs beside it is not: it points at
// the cluster's EN member for a translation and at the bare homepage for a
// ratified local-only page, and choosing between those is a governance
// decision (data/english_parent_exceptions.json), not a repair.
const { LOCALES } = require('./lib/locale-parent-registry');
const LOCALE_SET = new Set(LOCALES);
const missingSelfRef = [];
for (const record of byUrl.values()) {
  const top = record.rel.split('/')[0];
  if (!LOCALE_SET.has(top)) continue; // English page — no hreflang required
  if (record.ownLang) continue;       // has a self-referencing alternate
  missingSelfRef.push(record);
}

// ─── Code language vs the target page's own language ──────────────────────────
// A cluster can be fully reciprocal and still send a language to the wrong page.
// Until 2026-10-27 hr/, bs/ and sr/ declared hreflang="sr-ME" and "bs-ME" ->
// /hr/: Serbian and Bosnian readers in Montenegro routed to the Croatian
// homepage, with every other check here at zero. A regional alias names its own
// language's page (ro-MD -> /ro/ is the shape). This compares the code's primary
// subtag with the target's <html lang>. Never auto-fixed: which page a language
// should get is a decision, not a repair.
const LANG_ALIASES = [['nb', 'nn', 'no'], ['fil', 'tl']];
function sameLanguage(a, b) {
  const pa = a.split('-')[0];
  const pb = b.split('-')[0];
  if (pa === pb) return true;
  return LANG_ALIASES.some((g) => g.includes(pa) && g.includes(pb));
}
const langMismatch = []; // { page, hreflang, target, targetLang }
for (const record of pages) {
  for (const a of record.alternates) {
    if (a.hreflang.toLowerCase() === 'x-default') continue;
    const target = byUrl.get(a.href);
    if (!target || !target.htmlLang) continue; // broken / unreadable targets are reported by their own rows
    if (!sameLanguage(a.hreflang.toLowerCase(), target.htmlLang)) {
      langMismatch.push({ page: record.rel, hreflang: a.hreflang, target: a.href, targetLang: target.htmlLang });
    }
  }
}

// ─── Identical entries declared twice ────────────────────────────────────────
// The same code -> the same URL, twice in one block. It sends no conflicting
// signal, so every walk above reads it as one entry and stayed green while 553
// pages carried 586 of them. --fix keeps the first and removes the rest; a code
// repeated with a DIFFERENT href is the conflicted-block case, never auto-fixed.
const duplicated = []; // { page, count }
for (const record of byUrl.values()) {
  const distinct = new Set(record.alternates.map((a) => `${a.hreflang.toLowerCase()} ${a.href}`));
  const count = record.alternates.length - distinct.size;
  if (count) duplicated.push({ page: record, count });
}

console.log(`  Non-reciprocal pairs:            ${nonReciprocal.length}`);
console.log(`  Placeholder EN-homepage claims:  ${placeholderEnFallback.length} (informational)`);
console.log(`  Headless targets (no hreflang):  ${headless.size}`);
console.log(`  Locale pages with no self-ref:   ${missingSelfRef.length}`);
console.log(`  Broken hreflang targets:         ${brokenList.length}`);
console.log(`  x-default not the expected one:  ${badXDefault.length}`);
console.log(`  x-default missing entirely:      ${missingXDefault.length}`);
console.log(`  Code language ≠ target language: ${langMismatch.length}`);
console.log(`  Identical entries repeated:      ${duplicated.reduce((n, d) => n + d.count, 0)}`);
if (duplicated.length) {
  console.log('');
  console.log('Identical hreflang entries declared more than once (--fix keeps the first):');
  for (const d of duplicated.slice(0, 40)) console.log(`  ✗ ${d.page.rel}  (${d.count} repeat(s))`);
  if (duplicated.length > 40) console.log(`  ... and ${duplicated.length - 40} more page(s)`);
}
if (langMismatch.length) {
  console.log('');
  console.log('hreflang codes pointing at a page in another language (fix by hand: name that language\'s own page, or drop the code):');
  for (const m of langMismatch) console.log(`  · ${m.page}: hreflang="${m.hreflang}" -> ${m.target} (that page is lang="${m.targetLang}")`);
}

if (nonReciprocal.length) {
  console.log('');
  console.log('Non-reciprocal (target does not link back to source):');
  for (const item of nonReciprocal) {
    console.log(`  ✗ ${item.page.rel}  ->  ${item.target.rel}  (missing hreflang="${item.hreflang}")`);
  }
}
if (placeholderEnFallback.length) {
  console.log('');
  console.log('Placeholder EN-homepage claims (subpage names the bare homepage as its EN version — the homepage is NOT expected to link back; never auto-fixed):');
  for (const item of placeholderEnFallback) {
    const tag = registeredPages.has(item.page.canonical)
      ? 'registered canonical intent (legacy placeholder shape)'
      : 'NOT pinned in data/canonical_intents.json — verify this claim';
    console.log(`  · ${item.page.rel}  ->  ${item.target.rel}  [${tag}]`);
  }
}
if (headless.size) {
  console.log('');
  console.log('Headless targets (page exists, canonical exists, but declares no hreflang at all):');
  for (const [target, sources] of headless) {
    const via = sources.map((s) => `${s.sourcePage.rel} (hreflang="${s.hreflang}")`).join(', ');
    console.log(`  ✗ ${target.rel}  <-  referenced by ${via}`);
  }
}
if (missingSelfRef.length) {
  console.log('');
  console.log('Locale pages with no self-referencing hreflang (invisible to both the reciprocity walk and the completeness walk — never auto-fixed):');
  for (const r of missingSelfRef) {
    const what = r.alternates.length === 0 ? 'declares no hreflang at all' : `declares ${r.alternates.length} alternate(s) but none matching its own canonical`;
    console.log(`  \u2717 ${r.rel}  (${what})`);
  }
  console.log('    Fix: add <link rel="alternate" hreflang="<locale>" href="<its own canonical>">, plus the x-default');
  console.log('    the canonical intent registry resolves for its cluster (node scripts/check-canonical-intents.js');
  console.log('    --publication-json - prints it); a cluster with no English member needs a record in');
  console.log('    data/canonical_intents.json, never an English page.');
}
if (brokenList.length) {
  console.log('');
  console.log('Broken targets (declared href matches no page anywhere in the repo):');
  for (const line of brokenList) console.log(`  ✗ ${line}`);
}
if (badXDefault.length) {
  console.log('');
  console.log('x-default pointing somewhere other than the cluster\'s expected default:');
  for (const item of badXDefault) {
    console.log(`  ✗ ${item.page.rel}  x-default -> ${item.current}  (should be ${item.expected || 'absent'}; ${item.source})`);
  }
}
if (missingXDefault.length) {
  console.log('');
  console.log('No x-default tag at all (the cluster has an expected default the page never declares):');
  for (const item of missingXDefault) {
    console.log(`  ✗ ${item.page.rel}  (should add x-default -> ${item.expected})`);
  }
}
if (conflictedBlocks.length) {
  console.log('');
  console.log('Conflicted hreflang blocks (same code declared twice with different hrefs — two clusters stacked on one page). x-default left untouched; resolve cluster membership by hand:');
  for (const page of conflictedBlocks) console.log(`  ⚠ ${page.rel}`);
}

let skippedOutOfScope = 0;
const conflictWarnings = [];

// ─── --fix ─────────────────────────────────────────────────────────────────
//
// Two repair modes:
//  1. Non-reciprocal: inject the one missing <link> into the target's existing block.
//  2. Headless: the target has NO hreflang block at all. Reconstruct its full
//     cluster from every source that already claims it — union each source's
//     own alternates (their siblings are the target's siblings too) plus the
//     target's own self-entry — then insert a brand-new block after its
//     canonical tag.

if (FIX) {
  let filesFixed = 0;
  let linksAdded = 0;

  // Build the write-allowed set when --scope-files was given: each named
  // file, every page its alternates point at, and every page that points an
  // alternate at it (both directions, so a stale one-way link still keeps
  // the pair in scope). null = unscoped, whole tree writable.
  let allowedFiles = null;
  if (scopeFiles.length) {
    allowedFiles = new Set();
    const scopeRels = new Set(
      scopeFiles.map((f) => path.relative(ROOT, path.resolve(ROOT, f)).replace(/\\/g, '/'))
    );
    const scopeRecs = [...byUrl.values()].filter((r) => scopeRels.has(r.rel));
    for (const rec of scopeRecs) {
      allowedFiles.add(rec.filePath);
      for (const a of rec.alternates) {
        const t = byUrl.get(a.href);
        if (t) allowedFiles.add(t.filePath);
      }
      for (const p of byUrl.values()) {
        if (p.alternates.some((a) => a.href === rec.canonical)) allowedFiles.add(p.filePath);
      }
    }
    console.log('');
    console.log(`  fix scope: ${scopeFiles.length} named file(s) -> ${allowedFiles.size} writable file(s) (named files + their cluster members)`);
  }

  // 0. Identical repeats — drop every copy after the first. Runs before the
  // passes below so they read the deduplicated file.
  let repeatsRemoved = 0;
  for (const { page } of duplicated) {
    if (allowedFiles && !allowedFiles.has(page.filePath)) {
      skippedOutOfScope++;
      continue;
    }
    const seenEntries = new Set();
    const html = fs.readFileSync(page.filePath, 'utf8');
    // One whole line per match, so removing a copy leaves no blank line.
    const patched = html.replace(/^[ \t]*(<link\b[^>]*>)[ \t]*\r?\n/gim, (line, tag) => {
      if ((getAttr(tag, 'rel') || '').toLowerCase() !== 'alternate') return line;
      const lang = getAttr(tag, 'hreflang');
      const href = getAttr(tag, 'href');
      if (!lang || !href) return line;
      const key = `${lang.toLowerCase()} ${normalize(href)}`;
      if (!seenEntries.has(key)) {
        seenEntries.add(key);
        return line;
      }
      repeatsRemoved++;
      return '';
    });
    if (patched !== html) fs.writeFileSync(page.filePath, patched, 'utf8');
  }
  if (repeatsRemoved) console.log(`🔧 Removed ${repeatsRemoved} repeated hreflang entr${repeatsRemoved === 1 ? 'y' : 'ies'}.`);

  // 1. Non-reciprocal — append into an existing alternate block. Pairs where a
  // SUBPAGE claims a homepage as its "EN version" never reach here: they are
  // classified as placeholderEnFallback above and are not repairable — writing
  // one back would turn the homepage into linking to one arbitrary subpage.
  // Homepage-to-homepage claims (every locale homepage listing every other
  // locale homepage) are the normal, legitimate cluster pattern and are fixed
  // reciprocally, e.g. a new locale's homepage needs every existing locale
  // homepage to link back to it.
  const fixesByFile = new Map(); // filePath -> [{hreflang, href}]
  const skippedHomepageTargets = placeholderEnFallback.length;
  for (const item of nonReciprocal) {
    if (allowedFiles && !allowedFiles.has(item.target.filePath)) {
      skippedOutOfScope++;
      continue;
    }
    const arr = fixesByFile.get(item.target.filePath) || [];
    arr.push({ hreflang: item.hreflang, href: item.page.canonical });
    fixesByFile.set(item.target.filePath, arr);
  }

  for (const [filePath, links] of fixesByFile) {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');

    let lastAltIdx = -1;
    let xDefaultIdx = -1;
    let indent = '  ';
    lines.forEach((line, i) => {
      if (/<link\b[^>]*rel=["']alternate["']/i.test(line)) {
        lastAltIdx = i;
        const m = line.match(/^(\s*)/);
        if (m) indent = m[1];
        if (/hreflang=["']x-default["']/i.test(line)) xDefaultIdx = i;
      }
    });

    // lastAltIdx === -1 means this file declares no alternates we recognised.
    // `lastAltIdx + 1` would then be 0, which splices the new <link> ABOVE
    // <!DOCTYPE> — outside <head>, invisible to crawlers, and enough to put the
    // page in quirks mode. That is not hypothetical: it shipped on
    // es/decorador-de-texto and es/simbolos-para-free-fire, whose alternates are
    // single-quoted and so matched none of the double-quote-only regexes above.
    // Fall back to the canonical line, and skip rather than guess if there is
    // no anchor at all.
    let insertAt = xDefaultIdx !== -1 ? xDefaultIdx : (lastAltIdx !== -1 ? lastAltIdx + 1 : -1);
    if (insertAt < 0) {
      const canonIdx = lines.findIndex((l) => /<link\b[^>]*rel=["']canonical["']/i.test(l));
      if (canonIdx < 0) {
        console.warn(`  ! ${filePath}: no alternate or canonical anchor — skipped rather than inserting at the top of the file`);
        continue;
      }
      insertAt = canonIdx + 1;
    }

    const existing = new Set(lines.map((l) => l.trim()));

    // Conflict guard: never insert a second entry for an hreflang code the
    // file already declares with a DIFFERENT href. Two entries for one code
    // is always wrong (the duplicate-`zh-TW` failure in `148fcd59`); which
    // href is correct is a judgment call, so flag it for manual review
    // instead of stacking a duplicate.
    const existingByLang = new Map(); // lang(lower) -> Set of normalized hrefs
    for (const line of lines) {
      if (!/<link\b[^>]*rel\s*=\s*["']alternate["']/i.test(line)) continue;
      const lang = getAttr(line, 'hreflang');
      const href = getAttr(line, 'href');
      if (!lang || !href) continue;
      const key = lang.toLowerCase();
      if (!existingByLang.has(key)) existingByLang.set(key, new Set());
      existingByLang.get(key).add(normalize(href));
    }

    const deduped = links.filter(
      (l, idx, arr) => arr.findIndex((x) => x.hreflang === l.hreflang && x.href === l.href) === idx
    );
    const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
    const nonConflicting = deduped.filter((l) => {
      const have = existingByLang.get(l.hreflang.toLowerCase());
      if (have && !have.has(normalize(l.href))) {
        conflictWarnings.push(
          `${rel}: already declares hreflang="${l.hreflang}" with a different href — wanted to add ${l.href}; resolve by hand`
        );
        return false;
      }
      return true;
    });
    const newLines = nonConflicting
      .map((l) => `${indent}<link rel="alternate" hreflang="${l.hreflang}" href="${l.href}">`)
      .filter((line) => !existing.has(line.trim()));

    if (!newLines.length) continue;
    lines.splice(insertAt, 0, ...newLines);
    fs.writeFileSync(filePath, lines.join('\n'), 'utf8');
    filesFixed++;
    linksAdded += newLines.length;
  }

  // 2. Headless — build a brand-new block from every source that references it.
  for (const [target, sources] of headless) {
    if (allowedFiles && !allowedFiles.has(target.filePath)) {
      skippedOutOfScope++;
      continue;
    }
    const cluster = new Map(); // hreflang -> href
    let xDefaultHref = null;

    for (const { sourcePage, hreflang: targetLangFromSource } of sources) {
      cluster.set(targetLangFromSource, target.canonical);
      cluster.set(sourcePage.ownLang || sourcePage.htmlLang || 'en', sourcePage.canonical);
      for (const a of sourcePage.alternates) {
        if (isHomepage(a.href)) continue; // placeholder fallback, not a real sibling — don't propagate
        if (a.hreflang === 'x-default') {
          xDefaultHref = xDefaultHref || a.href;
          continue;
        }
        if (!cluster.has(a.hreflang)) cluster.set(a.hreflang, a.href);
      }
    }
    // Only keep the target's own entry pinned to its own canonical (in case a
    // source had a stale href for it under the same hreflang code).
    const targetLang = sources[0].hreflang;
    cluster.set(targetLang, target.canonical);
    // x-default: the registry's expectation for the target's cluster when it is
    // registered; else the English member; else NONE. It used to fall back to
    // the target's own URL, which on a non-English page is the self-pointing
    // x-default the policy forbids (and on an English-less cluster would make
    // every member its own default).
    const targetCluster = intentClusterOf(target.canonical);
    if (targetCluster && targetCluster.idSource === 'registry') {
      xDefaultHref = targetCluster.expectedXDefault.href;
    } else if (!xDefaultHref) {
      xDefaultHref = cluster.get('en') || null;
    }

    const content = fs.readFileSync(target.filePath, 'utf8');
    const lines = content.split('\n');
    let canonIdx = -1;
    let indent = '  ';
    lines.forEach((line, i) => {
      if (/<link\b[^>]*rel=["']canonical["']/i.test(line)) {
        canonIdx = i;
        const m = line.match(/^(\s*)/);
        if (m) indent = m[1];
      }
    });
    if (canonIdx < 0) continue; // shouldn't happen — record required a canonical to exist

    const sortedLangs = Array.from(cluster.keys()).sort();
    const blockLines = sortedLangs.map(
      (lang) => `${indent}<link rel="alternate" hreflang="${lang}" href="${cluster.get(lang)}">`
    );
    if (xDefaultHref) blockLines.push(`${indent}<link rel="alternate" hreflang="x-default" href="${xDefaultHref}">`);

    lines.splice(canonIdx + 1, 0, ...blockLines);
    fs.writeFileSync(target.filePath, lines.join('\n'), 'utf8');
    filesFixed++;
    linksAdded += blockLines.length;
  }

  console.log('');
  // 3. x-default direction — rewrite the href in place. This is a pure
  // retarget of an existing tag (no insertion, no cluster reconstruction), so
  // it runs independently of the two repairs above and can apply to a file
  // they never touched.
  let xDefaultFixed = 0;
  for (const item of badXDefault) {
    if (allowedFiles && !allowedFiles.has(item.page.filePath)) {
      skippedOutOfScope++;
      continue;
    }
    const html = fs.readFileSync(item.page.filePath, 'utf8');
    const patched = item.expected
      ? html.replace(/(<link\s+rel="alternate"\s+hreflang="x-default"\s+href=")([^"]*)(")/i, `$1${item.expected}$3`)
      // The cluster has no default (registered, no listed-language member, no
      // declared xDefault): remove the tag rather than invent one.
      : html.replace(/^[ \t]*<link\s+rel="alternate"\s+hreflang="x-default"\s+href="[^"]*"\s*\/?>[ \t]*\r?\n/im, '');
    if (patched === html) continue; // tag shape didn't match — leave for manual review
    fs.writeFileSync(item.page.filePath, patched);
    xDefaultFixed++;
  }

  // 4. x-default absent — insert the tag after the block's last alternate,
  // matching that line's indentation, pointing at the EN member the page
  // itself declares. Additive and reversible: it inserts a tag, never edits
  // or moves an existing one, so it cannot disturb a cluster it did not fix.
  let xDefaultAdded = 0;
  for (const item of missingXDefault) {
    if (allowedFiles && !allowedFiles.has(item.page.filePath)) {
      skippedOutOfScope++;
      continue;
    }
    const lines = fs.readFileSync(item.page.filePath, 'utf8').split('\n');
    const ALT_LINE = /^(\s*)<link\s+rel="alternate"\s+hreflang="[^"]+"\s+href="[^"]*"\s*\/?>\s*$/i;
    let last = -1;
    for (let i = 0; i < lines.length; i++) if (ALT_LINE.test(lines[i])) last = i;
    if (last === -1) continue; // block isn't one-tag-per-line — leave for manual review
    const indent = lines[last].match(ALT_LINE)[1];
    lines.splice(last + 1, 0, `${indent}<link rel="alternate" hreflang="x-default" href="${item.expected}">`);
    fs.writeFileSync(item.page.filePath, lines.join('\n'));
    xDefaultAdded++;
  }

  console.log(`🔧 Fixed ${filesFixed} file(s), added ${linksAdded} hreflang link(s).`);
  if (xDefaultAdded) {
    console.log(`🔧 Added ${xDefaultAdded} missing x-default tag(s), pointing at each cluster's expected default.`);
  }
  if (xDefaultFixed) {
    console.log(`🔧 Repointed or removed ${xDefaultFixed} x-default tag(s) to match each cluster's expected default.`);
  }
  if (skippedHomepageTargets) {
    console.log(`ℹ️  ${skippedHomepageTargets} placeholder EN-homepage claim(s) left untouched — a subpage names the homepage as its EN version; that is a recorded legacy shape, not a repairable gap.`);
  }
  if (skippedOutOfScope) {
    console.log(`⚠️  Skipped ${skippedOutOfScope} fix(es) outside --scope-files (named files + their cluster members). Run unscoped to apply site-wide.`);
  }
  if (conflictWarnings.length) {
    console.log(`⚠️  ${conflictWarnings.length} conflicting hreflang entr${conflictWarnings.length === 1 ? 'y' : 'ies'} left unfixed (same code, different href — never auto-stacked):`);
    for (const w of conflictWarnings) console.log(`    ${w}`);
  }
}

const totalIssues =
  nonReciprocal.length + headless.size + brokenList.length + badXDefault.length + missingXDefault.length +
  missingSelfRef.length;
if (langMismatch.length) {
  // checked first: --fix cannot repair it, so the generic "run with --fix" advice would mislead
  console.log('');
  console.log(`❌ ${langMismatch.length} hreflang code(s) point at a page in another language (never auto-fixed; see the list above).`);
  process.exit(1);
} else if (duplicated.length && !FIX) {
  console.log('');
  console.log(`❌ ${duplicated.length} page(s) declare an identical hreflang entry twice${totalIssues ? `, plus ${totalIssues} other hreflang issue(s)` : ''}. Run with --fix.`);
  process.exit(1);
} else if (totalIssues && !FIX) {
  console.log('');
  console.log(`❌ ${totalIssues} hreflang issue(s) found. Run with --fix to auto-repair non-reciprocal pairs, headless targets, and missing or misdirected x-default tags.`);
  process.exit(1);
} else if (brokenList.length) {
  console.log('');
  console.log(`❌ ${brokenList.length} broken hreflang target(s) remain (no matching page anywhere — verify the URL/slug by hand).`);
  process.exit(1);
} else if (FIX && (skippedOutOfScope || conflictWarnings.length)) {
  console.log('');
  console.log('✅ In-scope clusters repaired. Issues outside --scope-files, or flagged conflicts, remain — see warnings above; run unscoped (or resolve conflicts by hand) to clear them.');
  process.exit(0);
} else {
  console.log('');
  console.log('✅ All hreflang clusters are fully reciprocal (or the sole remaining gaps are homepage-placeholder claims, left for manual review).');
  process.exit(0);
}
