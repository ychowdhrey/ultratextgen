#!/usr/bin/env node
'use strict';

/**
 * snapchat-presets.test.js
 *
 * Run: node scripts/snapchat-presets.test.js
 *
 * The preset buttons on the Snapchat pages open a style tab by its category
 * key. The tabs are built from the categories in fonts.json, and a preset that
 * names a key which is not there matches no tab: the click leaves the page for
 * /category/<key>/, the English site, and the typed text is gone. That is what
 * "small-caps" did on the localized pages; small caps live under "small-text".
 *
 * Every snapchat-context.js in the tree is checked. A new copy is picked up on
 * its own.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const categories = JSON.parse(fs.readFileSync(path.join(ROOT, 'fonts.json'), 'utf8')).categories;

// Reported on every run, not silenced. The English page is changed on its own.
const KNOWN = new Set(['snapchat/snapchat-context.js small-caps']);

function find(dir, found) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) find(full, found);
    else if (entry.name === 'snapchat-context.js') found.push(path.relative(ROOT, full));
  }
  return found;
}

const failures = [];
const seenKnown = new Set();
let checked = 0;
const files = find(ROOT, []).sort();
if (files.length < 2) failures.push(`found ${files.length} snapchat-context.js files; the search is broken`);

for (const file of files) {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const keys = [...source.matchAll(/\bcategory:\s*["']([^"']+)["']/g)].map((m) => m[1]);
  if (!keys.length) failures.push(`${file}: no preset categories found; has the format changed?`);
  for (const key of new Set(keys)) {
    checked++;
    if (Object.prototype.hasOwnProperty.call(categories, key)) continue;
    const id = `${file.split(path.sep).join('/')} ${key}`;
    if (KNOWN.has(id)) seenKnown.add(id);
    else failures.push(`${file}: preset category "${key}" is not a tab in fonts.json`);
  }
}

for (const id of KNOWN) {
  if (!seenKnown.has(id)) failures.push(`${id}: listed as known but no longer broken; remove it from KNOWN`);
}
if (!(categories['small-text'] || { fonts: [] }).fonts.includes('Ultra Small Caps')) {
  failures.push('the "small-text" tab no longer holds Ultra Small Caps, which the Small Caps presets open');
}

for (const id of seenKnown) console.log(`known, not fixed here: ${id}`);
if (failures.length) {
  console.error(`snapchat-presets.test.js: ${failures.length} failure(s)`);
  for (const f of failures) console.error('  FAIL ' + f);
  process.exit(1);
}
console.log(`snapchat-presets.test.js: ${checked} preset categories in ${files.length} files checked`);
