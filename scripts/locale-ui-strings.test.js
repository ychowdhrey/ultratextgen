/* English UI strings that reached localized pages (found 2027-01-02).
   Scoped to locales kk to zh-tw; each check names the ones it covers.
   Run: npm run test:copy-fallback */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const pages = (dir) =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const p = dir + "/" + e.name;
    if (e.isDirectory()) return pages(p);
    return e.name === "index.html" ? [p] : [];
  });

// no, ru, th and ko are not listed until their locale files carry the notes.
const NOTE_LOCALES = "kk ms nl pl pt ro sk sr sv tl tr uk vi zh-tw".split(" ");
const PAGE_LOCALES = "kk ms nl no pl pt ro ru sk sr sv th tl tr uk vi zh-tw".split(" ");
const PAGES = PAGE_LOCALES.flatMap(pages);
const problems = [];

// 1. The case converter's cards are described in the page's language.
global.window = global;
require(path.join(ROOT, "styles.js"));
const caseSlugs = Object.values(window.textStyles)
  .map((s) => s.slug)
  .filter((s) => /^case-/.test(s || ""));
assert(caseSlugs.length >= 7, "case styles not found in styles.js");
for (const l of NOTE_LOCALES) {
  const notes = JSON.parse(read(`locales/${l}.json`)).ui.styleNotes || {};
  for (const slug of caseSlugs) if (!notes[slug]) problems.push(`locales/${l}.json: ui.styleNotes.${slug}`);
}

const cursiveKeys = [...read("js/cursive/cursivePageController.js").matchAll(/\bt\(\s*"(\w+)"/g)].map((m) => m[1]);
assert(cursiveKeys.length > 10, "cursive keys not found in the controller");
let cursivePages = 0;
let emojiPages = 0;
for (const p of PAGES) {
  const html = read(p);
  // 2. Cursive pages supply every string the controller asks for.
  const cursive = html.match(/window\.cursiveI18n\s*=\s*\{([\s\S]*?)\n\s*\};/);
  if (cursive) {
    cursivePages++;
    for (const k of new Set(cursiveKeys)) {
      if (!new RegExp(`\\b${k}"?\\s*:`).test(cursive[1])) problems.push(`${p}: cursiveI18n.${k}`);
    }
  }
  // 3. Emoji tool pages name the copy button, or it turns English after a copy.
  if (html.includes("EMOJI_TOOL_CONFIG")) {
    emojiPages++;
    for (const k of ["copy", "copied"]) {
      if (!new RegExp(`\\b${k}"?\\s*:`).test(html)) problems.push(`${p}: EMOJI_TOOL_CONFIG.strings.${k}`);
    }
  }
  // 4. Screen readers hear the clear button in the page's language.
  if (html.includes('aria-label="Clear input"')) problems.push(`${p}: aria-label="Clear input"`);
  // 5. A name checker with a Roblox username tab translates its label.
  if (/games:\s*\[[^\]]*"roblox"/.test(html) && !/gameLabels:\s*\{\s*roblox:/.test(html)) {
    problems.push(`${p}: gameLabels.roblox`);
  }
  // 6. A card labelled "(English)" does not link back to its own page.
  const own = "/" + p.replace(/index\.html$/, "");
  const self = new RegExp(`<a href="${own}" class="compare-card[^"]*">\\s*<h4>[^<]*\\(English\\)`);
  if (self.test(html)) problems.push(`${p}: "(English)" card links to itself`);
}
assert(cursivePages && emojiPages, "no cursive or emoji pages matched");

assert.deepStrictEqual(problems, [], "\n" + problems.join("\n"));
console.log(`locale-ui-strings: ${PAGES.length} pages, ${cursivePages} cursive, ${emojiPages} emoji: ok`);
