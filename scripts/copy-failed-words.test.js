#!/usr/bin/env node
'use strict';

/**
 * copy-failed-words.test.js: every page that runs a module with its own
 * "Failed" word has that word in the page's language.
 *
 * These modules run on pages with no i18n.js, so each carries a UI_STRINGS
 * table that `npm run sync:explorer-strings` fills from locales/<lang>.json.
 * check:explorer-strings keeps the words in step, but only for the languages a
 * table already lists. A page added in another language would show the bare
 * "✗" fallback, and nothing else would say so.
 *
 * Tiles (.glyph-copy, gothic, bio-font, censor bar) take script.js's word
 * instead. A page with one, in a language script.js does not carry, has to
 * load i18n.js or it shows the English word.
 *
 *   node scripts/copy-failed-words.test.js
 *
 * Exit 0 pass, 1 a page is uncovered, 2 the check could not look (a module has
 * no table, or no page loads it).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

// table: the file holding UI_STRINGS. loadedBy: the scripts whose presence on a
// page means the word can be asked for. share-core.js itself is on many pages,
// but its share row is mounted only by the three printables engines.
const MODULES = [
  { table: 'js/share/share-core.js', loadedBy: ['js/printables/printablesEngine.js', 'js/printables/monogramEngine.js', 'js/printables/crossStitchEngine.js'] },
  { table: 'js/counter/counterController.js' },
  { table: 'js/emoji/emoji-tool.js' },
  { table: 'js/width/width-converter.js' },
  { table: 'js/runic/runicConverter.js' },
  { table: 'js/gamename/name-reports.js' }
];

function htmlFiles(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) htmlFiles(full, out);
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

function tableOf(rel) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const block = src.match(/\n {2}const UI_STRINGS = (\{[\s\S]*?\n {2}\});/);
  return block ? vm.runInNewContext('(' + block[1] + ')') : null;
}

const pages = htmlFiles(ROOT, []).map((file) => {
  const html = fs.readFileSync(file, 'utf8');
  const lang = html.match(/<html\b[^>]*\blang="([a-zA-Z]{2})/);
  const scripts = new Set((html.match(/<script\b[^>]*\bsrc="[^"]+"/g) || [])
    .map((tag) => tag.match(/\bsrc="([^"?#]+)/)[1].replace(/^(\.\.\/)+|^\//, '')));
  const tiles = /class="[^"]*\b(glyph-copy|censor-bar-chip)\b|id="censorBarGrid"/.test(html) ||
    scripts.has('gothic-tools.js') || scripts.has('usecase/bio-font/bio-font.js') || scripts.has('bio-font.js');
  return { rel: path.relative(ROOT, file), lang: lang ? lang[1].toLowerCase() : 'en', scripts, tiles };
});

let checked = 0;
const missing = [];
for (const mod of MODULES) {
  const table = tableOf(mod.table);
  const loadedBy = mod.loadedBy || [mod.table];
  const users = pages.filter((p) => loadedBy.some((s) => p.scripts.has(s)));
  if (!table || !users.length) {
    console.error(`copy-failed-words: UNKNOWN. ${mod.table}: ${table ? 'no page loads it' : 'no UI_STRINGS table found'}`);
    process.exit(2);
  }
  for (const p of users) {
    checked++;
    if (!(table[p.lang] && table[p.lang].failed)) missing.push(`${p.rel} (lang="${p.lang}"): no failed word in ${mod.table}`);
  }
}

const ownWords = tableOf('script.js');
const tilePages = pages.filter((p) => p.tiles);
if (!ownWords || !tilePages.length) {
  console.error(`copy-failed-words: UNKNOWN. script.js: ${ownWords ? 'no tile page found' : 'no UI_STRINGS table found'}`);
  process.exit(2);
}
for (const p of tilePages) {
  checked++;
  if (!p.scripts.has('script.js')) missing.push(`${p.rel}: has a copy tile but does not load script.js`);
  else if (!(ownWords[p.lang] && ownWords[p.lang].failed) && !p.scripts.has('i18n.js')) {
    missing.push(`${p.rel} (lang="${p.lang}"): a refused tile would say the English word; load i18n.js`);
  }
}

if (missing.length) {
  console.error(`copy-failed-words: FAIL, ${missing.length} of ${checked} page/module pair(s) uncovered`);
  for (const m of missing) console.error('  ' + m);
  console.error('For a module: add the language to its UI_STRINGS with an empty value, then run `npm run sync:explorer-strings`.');
  process.exit(1);
}
console.log(`copy-failed-words: PASS, ${checked} page/module pair(s) have the failed word in the page's language.`);
