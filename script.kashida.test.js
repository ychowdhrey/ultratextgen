#!/usr/bin/env node
'use strict';

/**
 * script.kashida.test.js
 *
 * Run: node script.kashida.test.js
 *
 * The kashida decoration (ar/zakhrafa) used to put U+0640 between every pair of
 * grapheme clusters, so it printed as a stray dash after non-connecting letters,
 * around spaces and inside Latin names. Pins that it now lands only between two
 * Arabic-script letters that connect. The function is sliced out of script.js
 * between the @kashida markers, so the test runs the shipped code.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8');
const begin = src.indexOf('/* @kashida:begin */');
const end = src.indexOf('/* @kashida:end */');
assert(begin !== -1 && end > begin, 'script.js: @kashida markers not found');
const addKashida = vm.runInNewContext(src.slice(begin, end) + '\naddKashida;');

const seg = new Intl.Segmenter('ar', { granularity: 'grapheme' });
const run = (text) => addKashida(Array.from(seg.segment(text), (s) => s.segment));

const cases = [
  ['محمد', 'مـحـمـد'],
  ['أحمد', 'أحـمـد'],           // nothing after alef-hamza
  ['سارة', 'سـارة'],            // nothing after alef or reh
  ['روان', 'روان'],             // no letter here connects forward
  ['علي حسن', 'عـلـي حـسـن'],   // nothing around the space
  ['سلام', 'سـلـام'.replace('لـا', 'لا')], // lam-alef is one shape
  ['ماء', 'مـاء'],              // hamza does not connect
  ['مُحَمَّد', 'مُـحَـمَّـد'],      // after the letter's marks, not before them
  ['می‌روم', 'مـی‌روم'],         // Persian: a typed non-joiner stays a break
  ['گل', 'گـل'],                // Urdu / Persian letters
  ['Ahmed 12', 'Ahmed 12'],
  ['محـمد', 'مـحـمـد'],          // an existing tatweel is not doubled
  ['', '']
];

for (const [input, want] of cases) {
  assert.strictEqual(run(input), want, `kashida(${JSON.stringify(input)})`);
}
console.log(`script.kashida.test.js: ${cases.length} cases passed`);
