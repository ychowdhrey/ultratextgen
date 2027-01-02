#!/usr/bin/env node
/* ==========================================================
   check-counter-claims.js

   Every other validator in this repo checks STRUCTURE — links, headings,
   FAQ counts, hreflang, image assets. None of them checks whether a
   *number written in prose* still matches the code that produces it.

   That gap has now shipped twice on one page in one week:
     · "LinkedIn cuts at 210" stayed on 14 locale pages after the rule
       became 140 mobile / 210 desktop — so a page carried a fold table
       saying 140/210 a few hundred pixels below a row saying 210.
     · "27 platform character limits" sat in the meta and OG descriptions
       of 12 pages — the number Google prints in the snippet — long after
       the table grew to 38 fields across 17 platforms.

   Both times every gate was green, because a number inside a <td> or a
   <meta> is invisible to a structural diff by design.

   Numbers are language-independent, which is what makes this checkable
   across all fifteen counter pages at once without translating anything.

   Two checks:
     1. AGGREGATE CLAIMS — any figure written next to a platform/field
        word ("38 fields", "17 platforms", and the same in every locale's
        language) must equal LIMITS.length / PLATFORMS.length.
     2. TABLE FIGURES — every number in a reference table's numeric cell
        (<td class="num">) must be a real limit or fold from the rule
        table, not a remembered one.

   Usage:  node scripts/check-counter-claims.js [--verbose]
   Exits non-zero when a page states a number the code does not.
   ========================================================== */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const VERBOSE = process.argv.includes("--verbose");

/* ---------- load the rule table itself, not a copy of it ---------- */
const sandbox = { window: {} };
new Function("window", fs.readFileSync(path.join(ROOT, "js/counter/counterRules.js"), "utf8"))(sandbox.window);
const RULES = sandbox.window.UltraTextGen.counterRules;
const { LIMITS, PLATFORMS } = RULES;

const FIELD_COUNT = LIMITS.length;
const PLATFORM_COUNT = PLATFORMS.length;

/* Numbers a counter page is legitimately allowed to print in a numeric table
   cell: every hard limit, every fold, both device folds, and the SMS/X
   constants the counting sections explain.

   Derived PER PAGE, because a locale page may inject its own rules at runtime
   — the Russian page adds vk-post (15,940) and vk-message, which exist in no
   shared file. Checking those pages against the base table alone reported
   their own correct figures as errors, which is how a checker earns the
   reputation that gets it ignored. */
const BASE_CONSTANTS = [160, 153, 70, 67, 23, 1, 2, 3, 4];

function figuresFor(src) {
  const w = {};
  new Function("window", fs.readFileSync(path.join(ROOT, "js/counter/counterRules.js"), "utf8"))(w);
  /* Replay only inline scripts that touch the rule table, in a sandbox with no
     document — a page's UI wiring must not run, and anything that throws is
     simply skipped. */
  const inline = src.match(/<script>([\s\S]*?)<\/script>/g) || [];
  inline.forEach((block) => {
    const body = block.replace(/^<script>/, "").replace(/<\/script>$/, "");
    if (!/counterRules|LIMITS/.test(body)) return;
    try { new Function("window", body)(w); } catch (e) { /* not our concern */ }
  });
  const rules = (w.UltraTextGen && w.UltraTextGen.counterRules) || RULES;
  const set = new Set(BASE_CONSTANTS);
  rules.LIMITS.forEach((r) => {
    set.add(r.limit);
    if (r.visibleAt) set.add(r.visibleAt);
    if (r.foldDesktop) set.add(r.foldDesktop);
  });
  /* A page may inject rules of its own (the Russian counter adds two VK
     fields). The number of fields it may truthfully state is the size of the
     table it actually runs with, so that is recorded per page. */
  set.fieldCount = rules.LIMITS.length;
  return set;
}

/* Words meaning "platform" or "field" across the locales this page ships
   in. Only used to find the number sitting next to them. */
const AGGREGATE_WORDS = [
  "platform", "platforms", "plataforma", "plataformas", "plateforme", "plateformes",
  "piattaforme", "piattaforma", "platformy", "platform", "platformu", "platformun",
  "plattform", "plattformen", "alusta", "alustan", "nền tảng", "пл供", "платформ",
  "платформы", "платформам", "プラットフォーム", "플랫폼", "平台",
  "field", "fields", "campo", "campos", "champ", "champs", "campi", "kenttä",
  "alan", "alanı", "поле", "поля", "полей", "項目", "필드", "欄位",
  /* Added 2026-11-18. Nine locale counters stated "38 fields" (and one "26
     services") for weeks while this check printed "0 stale", because none
     of these words was listed. */
  "felder", "feldern", "kolom", "velden", "pól", "pola", "ช่อง", "trường",
  "حقلاً", "حقل", "منصة", "個欄位", "個平台", "kentälle", "kentän", "kenttää",
  "palvelun", "palvelussa", "palvelulle", "แพลตฟอร์ม"
];

/* The end of a platform/field word. `\b` only sees a boundary next to an
   ASCII word character, so it never matched after a word that ends in Thai,
   Arabic, Han or an accented letter ("38 ช่องใน", "38 個欄位的", "38 pól na"):
   those claims were read and silently skipped. This asks only that the word
   is not continued by a Latin or Cyrillic letter. */
const WORD_END = "(?![A-Za-z\u00C0-\u024F\u0400-\u04FF])";

function walkCounterPages() {
  const out = [];
  const seen = new Set();
  const stack = [ROOT];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (["node_modules", ".git", "assets", "scripts"].includes(e.name)) continue;
        stack.push(full);
      } else if (e.name === "index.html") {
        const rel = path.relative(ROOT, full);
        if (seen.has(rel)) continue;
        const src = fs.readFileSync(full, "utf8");
        if (src.includes("js/counter/counterRules.js")) { seen.add(rel); out.push({ rel, src }); }
      }
    }
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

function stripTags(s) {
  return s.replace(/<script[\s\S]*?<\/script>/g, " ")
          .replace(/<style[\s\S]*?<\/style>/g, " ")
          .replace(/<[^>]+>/g, " ")
          .replace(/&[a-z]+;/g, " ");
}

/* Aggregate claims are only meaningful inside a single run of prose. Split on
   tag boundaries first, so a figure in one table cell can never be read as
   modifying a word in the next one — that false positive ("2 | Fields") is
   otherwise guaranteed by any table with a numeric column. */
function textRuns(src) {
  return src.replace(/<script[\s\S]*?<\/script>/g, "<>")
            .replace(/<style[\s\S]*?<\/style>/g, "<>")
            .split(/<[^>]+>/)
            .map((t) => t.replace(/&[a-z]+;/g, " ").trim())
            .filter(Boolean)
            .concat(metaDescriptions(src));
}

/* Meta/OG descriptions are prose too, and are where the "27 limits" claim
   actually lived — invisible to any body-text scan. So is the `description`
   inside the WebApplication/WebSite JSON-LD, which the tag-stripping pass
   deliberately throws away: the first version of this script missed exactly
   that, and three CJK pages were still asserting 27 there. Structured data
   makes a claim to machines the same way a meta tag does. */
function metaDescriptions(src) {
  const out = [];
  const re = /<meta[^>]+(?:name|property)="(?:description|og:description|twitter:description)"[^>]*content="([^"]*)"/gi;
  let m;
  while ((m = re.exec(src))) out.push(m[1]);

  const ld = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi;
  while ((m = ld.exec(src))) {
    let data;
    try { data = JSON.parse(m[1]); } catch (e) { continue; }
    collectStrings(data, out);
  }
  return out;
}

/* Any human-readable string anywhere in a JSON-LD graph. Walking the whole
   structure rather than naming fields means a claim moved into `abstract`,
   `disambiguatingDescription` or a nested offer is still checked. */
function collectStrings(node, out, depth) {
  const d = depth || 0;
  if (d > 8 || node == null) return;
  if (typeof node === "string") { if (node.length > 12) out.push(node); return; }
  if (Array.isArray(node)) { node.forEach((n) => collectStrings(n, out, d + 1)); return; }
  if (typeof node === "object") Object.values(node).forEach((n) => collectStrings(n, out, d + 1));
}

/** Numbers written immediately before or after a platform/field word. */
function aggregateClaims(text) {
  const claims = [];
  const words = AGGREGATE_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  /* The joint may be a hyphen ("a 26-platform limit checker"), not only a
     space: that compound form sat on /embed/ unmatched, because the
     pattern allowed whitespace alone. */
  const re = new RegExp("(\\d{1,3})\\s*(?:\\+)?\\s*[-\\u2010\\u2011]?\\s*(?:" + words + ")" + WORD_END, "gi");
  let m;
  while ((m = re.exec(text))) claims.push({ n: Number(m[1]), text: m[0].trim() });
  // e.g. Japanese/Chinese put the number after the noun
  const re2 = new RegExp("(?:" + words + ")\\s*(\\d{1,3})\\b", "gi");
  while ((m = re2.exec(text))) claims.push({ n: Number(m[1]), text: m[0].trim() });

  /* CJK counts with a measure word between the figure and the noun —
     "27種類のプラットフォーム", "27 種平台" — so the adjacency the two patterns
     above rely on never holds, and three pages kept asserting 27 unnoticed.
     Deliberately requires BOTH the measure word and a platform/limit noun
     right after it, so an ordinary phrase like "4種類の数え方" (four counting
     modes, which these pages legitimately say) is not swept up. */
  const CJK = /(\d{1,3})\s*(?:種類|種|個|款)\s*(?:の|之)?\s*(?:プラットフォーム|サービス|平台|文字数制限|字數限制|文字制限|플랫폼)/g;
  while ((m = CJK.exec(text))) claims.push({ n: Number(m[1]), text: m[0].trim() });

  return claims;
}

/** Figures printed in a reference table's numeric cells. */
function tableFigures(src) {
  const out = [];
  const re = /<t[dh][^>]*class="[^"]*\bnum\b[^"]*"[^>]*>(.*?)<\/t[dh]>/gs;
  let m;
  while ((m = re.exec(src))) {
    const cell = stripTags(m[1]);
    /* Thousands separators are locale-specific: "63,206" (en), "63.206" (de),
       "63 206" (fr/pl, often a non-breaking or narrow space). Each must read
       as one number, not as a boundary between two. */
    const nums = cell.match(/\d(?:[\d,.\u00a0\u202f\u2009 ]*\d)?/g) || [];
    nums.forEach((raw) => {
      const n = Number(raw.replace(/[,.\u00a0\u202f\u2009 ]/g, ""));
      if (Number.isFinite(n) && n > 0) out.push({ n, cell: cell.trim() });
    });
  }
  return out;
}

/* ROW FIGURES (added 2026-11-18). The table check above is set membership:
   a cell passes if its number is ANY real limit. So "Pinterest pin
   description | 500" passed on 14 locale pages for weeks after the rule
   became 800, because 500 is a real limit (Threads). A row whose first cell
   is exactly the page's own label for a rule (its UTG_COUNTER_I18N.labels
   entry, or the rule's English label) must carry one of THAT rule's figures:
   its limit or one of its folds. Rows the page does not label are left to
   the set check, so a table this cannot read is never failed on a guess. */
function rowLabelsFor(src, rules) {
  const w = {};
  const inline = src.match(/<script>([\s\S]*?)<\/script>/g) || [];
  inline.forEach((block) => {
    const body = block.replace(/^<script>/, "").replace(/<\/script>$/, "");
    if (!/UTG_COUNTER_I18N/.test(body)) return;
    try { new Function("window", body)(w); } catch (e) { /* not our concern */ }
  });
  const labels = (w.UTG_COUNTER_I18N && w.UTG_COUNTER_I18N.labels) || {};
  const norm = (t) => String(t).replace(/\s+/g, " ").trim().toLowerCase();
  const map = new Map();
  rules.LIMITS.forEach((r) => {
    const figs = [r.limit, r.visibleAt, r.foldDesktop].filter((n) => Number.isFinite(n));
    [labels[r.id], r.label].filter(Boolean).forEach((l) => map.set(norm(l), { id: r.id, figs }));
  });
  return { map, norm };
}

function rowFigures(src) {
  const out = [];
  const re = /<tr>\s*<td>([^<]*)<\/td>\s*<td[^>]*class="[^"]*\bnum\b[^"]*"[^>]*>(.*?)<\/td>/gs;
  let m;
  while ((m = re.exec(src))) {
    const cell = stripTags(m[2]);
    const nums = (cell.match(/\d(?:[\d,.\u00a0\u202f\u2009 ]*\d)?/g) || [])
      .map((raw) => Number(raw.replace(/[,.\u00a0\u202f\u2009 ]/g, "")))
      .filter((n) => Number.isFinite(n) && n > 0);
    out.push({ label: stripTags(m[1]), nums, cell: cell.trim() });
  }
  return out;
}

const pages = walkCounterPages();
if (!pages.length) {
  console.error("UNKNOWN: no page loads the counter rule table, so nothing was checked; this is not a pass");
  process.exit(2);
}
const problems = [];

for (const { rel, src } of pages) {
  const pageFigures = figuresFor(src);
  for (const c of textRuns(src).flatMap(aggregateClaims)) {
    if (c.n !== FIELD_COUNT && c.n !== PLATFORM_COUNT && c.n !== pageFigures.fieldCount) {
      problems.push({
        rel,
        kind: "aggregate",
        msg: `states "${c.text}" — the rule table has ${FIELD_COUNT} fields across ${PLATFORM_COUNT} platforms`
      });
    }
  }

  const w2 = {};
  new Function("window", fs.readFileSync(path.join(ROOT, "js/counter/counterRules.js"), "utf8"))(w2);
  (src.match(/<script>([\s\S]*?)<\/script>/g) || []).forEach((block) => {
    const body = block.replace(/^<script>/, "").replace(/<\/script>$/, "");
    if (!/counterRules|LIMITS/.test(body)) return;
    try { new Function("window", body)(w2); } catch (e) { /* not our concern */ }
  });
  const pageRules = (w2.UltraTextGen && w2.UltraTextGen.counterRules) || RULES;
  const { map: rowMap, norm } = rowLabelsFor(src, pageRules);
  for (const row of rowFigures(src)) {
    const rule = rowMap.get(norm(row.label));
    if (!rule || !row.nums.length) continue;
    if (!row.nums.some((n) => rule.figs.includes(n))) {
      problems.push({
        rel,
        kind: "row",
        msg: `row "${row.label}" states ${row.cell}; its rule ${rule.id} is ${rule.figs.join(" / ")}`
      });
    }
  }

  const validFigures = pageFigures;
  for (const f of tableFigures(src)) {
    if (!validFigures.has(f.n)) {
      problems.push({
        rel,
        kind: "figure",
        msg: `numeric table cell "${f.cell}" contains ${f.n}, which is not a limit or fold in the rule table`
      });
    }
  }
}

const byPage = new Map();
problems.forEach((p) => {
  if (!byPage.has(p.rel)) byPage.set(p.rel, []);
  byPage.get(p.rel).push(p);
});

console.log("Counter Claim Consistency Check");
console.log(`  rule table:      ${FIELD_COUNT} fields across ${PLATFORM_COUNT} platforms`);
console.log(`  pages scanned:   ${pages.length}`);
console.log(`  pages with a stale claim: ${byPage.size}`);
console.log("");

if (VERBOSE) pages.forEach((p) => { if (!byPage.has(p.rel)) console.log("  ok  " + p.rel); });

if (byPage.size === 0) {
  console.log("Every number these pages state matches the rule table they describe. ✓");
  process.exit(0);
}

for (const [rel, list] of byPage) {
  console.log(`  ${rel}`);
  list.forEach((p) => console.log(`     • ${p.msg}`));
}
console.log("");
console.log("Fix: update the prose/meta to match js/counter/counterRules.js, which is the");
console.log("source of truth — or, if the rule table is what is wrong, fix that instead.");
process.exit(1);
