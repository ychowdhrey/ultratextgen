#!/usr/bin/env node
'use strict';

/**
 * upside-down.test.js
 *
 * Run: node category/upside-down-text/upside-down.test.js
 *
 * Boots the shipped upside-down.js against a stand-in page, with the mode and
 * the text in the URL, and reads the output box and the note under it.
 *
 * What it pins:
 *   - Mirror is a left-to-right reflection, not a second Upside Down. It looked
 *     every character up in the upside-down map first, and that map covers all
 *     of a-z, A-Z and 0-9, so the two modes printed the same text for every
 *     input.
 *   - Lines keep their order in Mirror, and mirroring the result again gives
 *     the text back.
 *   - A keycap or a flag stays whole, and combining marks stay on their letter.
 *   - The note names the characters Mirror has no twin for.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'upside-down.js'), 'utf8');

let passed = 0;
const failures = [];
function equal(actual, expected, what) {
  if (actual === expected) passed++;
  else failures.push(`${what}\n    expected ${JSON.stringify(expected)}\n    got      ${JSON.stringify(actual)}`);
}

// Only what the script touches at boot.
function element() {
  return {
    value: '', textContent: '', innerHTML: '', hidden: false, disabled: false, dataset: {},
    classList: { add() {}, remove() {} },
    addEventListener() {}, appendChild() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
  };
}

function run(mode, text) {
  const nodes = new Map();
  const $ = (selector) => {
    if (selector === '#udShareRow') return null;
    if (!nodes.has(selector)) nodes.set(selector, element());
    return nodes.get(selector);
  };
  const sandbox = {
    document: { readyState: 'complete', querySelector: $, querySelectorAll: () => [], addEventListener() {} },
    location: {
      pathname: '/category/upside-down-text/', origin: 'https://example.test', hash: '',
      search: '?' + new URLSearchParams({ mode, q: text }),
    },
    history: { replaceState() {} },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    navigator: {},
    URLSearchParams, Intl, setTimeout, clearTimeout,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  const note = nodes.get('#udCoverage');
  return { out: nodes.get('#udOutputBody').textContent, note: note.hidden ? '' : note.textContent };
}

const mirror = (text) => run('mirror', text).out;

// ── Mirror is its own effect ──────────────────────────────────────────────
equal(run('flip', 'Bed quiz (3)').out, '(Ɛ) zᴉnb pǝᗺ', 'Upside Down output is unchanged');
equal(run('backwards', 'Bed quiz (3)').out, ')3( ziuq deB', 'Backwards output is unchanged');
equal(mirror('Bed quiz (3)'), '(Ɛ) ziup bɘB', 'Mirror reflects left to right');
equal(mirror('Bed quiz (3)') === run('flip', 'Bed quiz (3)').out, false, 'Mirror differs from Upside Down');
equal(mirror('ab\ncd'), 'dɒ\nbɔ', 'lines keep their order');

const sample = 'Crazy Dogs, lost? (Pq) [a] {b} <3 /\\ «c» ‹d› EFLNRS';
equal(mirror(mirror(sample)), sample, 'mirroring twice gives the text back');

// ── Clusters ──────────────────────────────────────────────────────────────
equal(mirror('3\uFE0F\u20E3'), '3\uFE0F\u20E3', 'a keycap stays whole');
equal(mirror('\u{1F1F2}\u{1F1FE}'), '\u{1F1F2}\u{1F1FE}', 'a flag stays whole');
equal(mirror('e\u0301'), 'ɘ\u0301', 'a combining mark stays on its letter');

// ── The note ──────────────────────────────────────────────────────────────
equal(run('mirror', 'fgb B f').note, 'No mirror twin for: f g B. These stay as typed.',
  'the note names what Mirror cannot reflect, once each');
equal(run('mirror', 'bob 80 MOM').note, '', 'no note when every letter has a twin');
equal(run('flip', 'fgb B').note, '', 'Upside Down has a twin for every letter, so no note');

if (failures.length) {
  console.error(`upside-down.test.js: ${failures.length} failure(s), ${passed} passed`);
  for (const f of failures) console.error('  FAIL ' + f);
  process.exit(1);
}
console.log(`upside-down.test.js: ${passed} checks passed`);
