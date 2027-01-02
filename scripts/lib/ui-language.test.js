#!/usr/bin/env node
'use strict';

/**
 * Run: node scripts/lib/ui-language.test.js   (npm run test:ui-language)
 *
 * Pins the runtime strings translated pages showed in English (2027-01-02):
 * style notes under result cards, the decoration chips' sample word, and the
 * tables that cover markup or page configs with no string of their own.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const locale = (l) => JSON.parse(read(`locales/${l}.json`)).ui;

const sandbox = { window: {} };
vm.runInNewContext(read('styles.js'), sandbox);
const styles = Object.values(sandbox.window.textStyles);
const slugs = styles.filter((s) => s.type === 'procedure' && s.slug.startsWith('case-')).map((s) => s.slug)
  .concat(styles.filter((s) => s.note === 'Copy & Paste to Check').map((s) => s.slug))
  .concat(['ultra-bold-italic', 'ultra-bold-italic-serif', 'ultra-fullwidth', 'ultra-small-caps']);
assert.ok(slugs.length >= 16, `expected the noted styles, got ${slugs.length}`);

// da and ja are not listed yet.
for (const l of ['ar', 'bs', 'cs', 'de', 'es', 'fi', 'fr', 'hr', 'hu', 'id', 'it']) {
  const notes = locale(l).styleNotes || {};
  const missing = slugs.filter((s) => !notes[s]);
  assert.deepStrictEqual(missing, [], `locales/${l}.json ui.styleNotes is missing ${missing}`);
}

// decorators.js: a Finnish page previews Finnish words, an English page "text".
const chips = (lang, profile) => {
  const window = { UTG_DECORATOR_PROFILE: profile };
  const document = {
    documentElement: { lang }, readyState: 'loading', addEventListener() {},
    querySelectorAll: () => [], querySelector: () => null, getElementById: () => null
  };
  vm.runInNewContext(read('decorators.js'), { window, document });
  return Object.values(window.UTG_DECORATIONS)[0][0].text;
};
assert.ok(chips('fi', 'gothic').includes('teksti'), chips('fi', 'gothic'));
assert.ok(chips('en', 'gothic').includes('text'), chips('en', 'gothic'));

// script.js: the two decoration files agree on the sample word.
const table = (src, re) => vm.runInNewContext(`(${src.match(re)[1]})`);
assert.deepStrictEqual(
  { ...table(read('script.js'), /const PREVIEW_WORDS = (\{.*?\});/) },
  { ...table(read('decorators.js'), /text: (\{.*?\}),\n/) }
);

// Pages whose own tables lack a string take it from the module.
const gothic = read('gothic-tools.js');
const used = [...gothic.matchAll(/\bstr\("(\w+)"/g)].map((m) => m[1]);
const fi = table(gothic, /const GOTHIC_STRINGS = (\{[\s\S]*?\n {2}\});/).fi;
assert.deepStrictEqual(used.filter((k) => !fi[k]), [], 'gothic-tools.js fi table is incomplete');

console.log('ui-language tests passed.');
