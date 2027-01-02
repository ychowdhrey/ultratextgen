#!/usr/bin/env node
'use strict';

/**
 * emojiTool.test.js
 *
 * Run: node js/emoji/emojiTool.test.js
 *
 * Boots the shipped emoji-tool.js, with the shipped locale data, against a
 * stand-in page and reads what a visitor would see in the output box.
 *
 * What it pins:
 *   - The English plural and verb-form fallback does not read a word as an
 *     unrelated shorter one. "his" was read as "hi" + s, "cares" and "caring"
 *     as "car", "used" as "us", "rated" as "rat".
 *   - A word that is only an object property ("constructor") is left alone; it
 *     used to print "function Object() { [native code] }".
 *   - A lexicon entry of several words ("ulang tahun", "sinh nhật") is found.
 *     The input was split on whitespace, so no such entry could ever match.
 *     It is not joined across punctuation or a line break.
 *
 * English words the fallback now refuses and the inflections it must keep are
 * both listed, so tightening one cannot silently lose the other.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ENGINE = fs.readFileSync(path.join(__dirname, 'emoji-tool.js'), 'utf8');
const I18N_DIR = path.join(__dirname, 'i18n');

// The English lexicon is inline in the engine; read it to keep the inflection
// list below honest.
const LEXICON_EN = vm.runInNewContext(`${ENGINE.slice(
  ENGINE.indexOf('const EMOJI_LEXICON_EN = {'), ENGINE.indexOf('const EMOJI_TO_WORD_EN = {'))}; EMOJI_LEXICON_EN`);

let passed = 0;
const failures = [];
function equal(actual, expected, what) {
  if (actual === expected) passed++;
  else failures.push(`${what}\n    expected ${JSON.stringify(expected)}\n    got      ${JSON.stringify(actual)}`);
}

// Only what the script touches at boot and on input.
function element() {
  const listeners = {};
  return {
    value: '', textContent: '', innerHTML: '', placeholder: '', style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() { return false; } },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    fire(type) { (listeners[type] || []).forEach((fn) => fn({ preventDefault() {}, target: this })); },
    setAttribute() {}, getAttribute() { return null; }, appendChild() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, focus() {},
  };
}

// lang null = the English page, which has no locale data file.
function boot(lang, mode) {
  const nodes = new Map();
  const document = {
    title: '',
    documentElement: { lang: lang || 'en' },
    getElementById(id) { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement: element,
  };
  const sandbox = {
    document,
    location: { pathname: '/', search: mode ? '?mode=' + mode : '', hash: '' },
    history: { pushState() {}, replaceState() {} },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    navigator: {},
    URLSearchParams, Intl, setTimeout, clearTimeout, console,
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};
  vm.createContext(sandbox);
  if (lang) vm.runInContext(fs.readFileSync(path.join(I18N_DIR, lang + '.js'), 'utf8'), sandbox);
  vm.runInContext(ENGINE, sandbox);
  const input = document.getElementById('mainInput');
  const output = document.getElementById('emojiOutput');
  return {
    config: sandbox.EMOJI_TOOL_CONFIG,
    run(text) { input.value = text; input.fire('input'); return output.textContent; },
  };
}

// ── English: words that must be left as typed ─────────────────────────────
{
  const en = boot(null);
  for (const word of [
    'his', 'mes', 'uses', 'used', 'using', 'themes', 'themed', 'cares', 'cared', 'caring',
    'hates', 'rated', 'rates', 'rating', 'capes', 'runes', 'skies', 'bared', 'baring',
    'constructor',
  ]) {
    equal(en.run(word), word, `"${word}" stays as typed`);
  }
  equal(en.run('his constructor'), 'his constructor', 'unmatched words pass through untouched');
}

// ── English: inflections the fallback still has to read ───────────────────
{
  const en = boot(null);
  // None of these is a lexicon entry of its own, so each one goes through the
  // fallback.
  for (const [word, emoji] of [
    ['boxes', '📦'], ['buses', '🚌'], ['beaches', '🏖️'], ['tomatoes', '🍅'], ['horses', '🐴'],
    ['houses', '🏠'], ['wines', '🍷'], ['bikes', '🚲'], ['cries', '😢'], ['worries', '😟'],
    ['crushed', '😍'], ['screamed', '😱'], ['watched', '👀'], ['hoped', '🤞'], ['hoping', '🤞'],
    ['baked', '🧁'], ['liked', '👍'], ['noted', '📝'], ['staring', '👀'], ['stared', '👀'],
    ['tvs', '📺'], ['djs', '🎧'], ['djing', '🎧'],
  ]) {
    equal(Object.prototype.hasOwnProperty.call(LEXICON_EN, word), false, `"${word}" is not its own entry`);
    equal(en.run(word), `${word} ${emoji}`, `"${word}" reads as its base word`);
  }
  equal(en.run('Buses, boxes!'), 'Buses, 🚌 boxes! 📦', 'a sentence keeps its punctuation');
}

// ── Entries of several words ──────────────────────────────────────────────
{
  const id = boot('id');
  equal(id.run('ulang tahun'), 'ulang tahun 🎂', 'id: a two-word entry matches');
  equal(id.run('Selamat Malam!'), 'Selamat Malam! 🌙', 'id: capitals and closing punctuation');
  equal(id.run('ulang\ntahun').includes('🎂'), false, 'id: not joined across a line break');
  equal(id.run('ulang, tahun').includes('🎂'), false, 'id: not joined across a comma');
  equal(boot('id', 'replace').run('ulang tahun!'), '🎂!', 'id: replace mode swaps the whole entry');
  const vi = boot('vi');
  equal(vi.run('bóng đá'), 'bóng đá ⚽', 'vi: the entry wins over its single words');
  equal(vi.run('sinh nhật'), 'sinh nhật 🎂', 'vi: a two-word entry matches');
}

// ── Every shipped entry is reachable ──────────────────────────────────────
for (const file of fs.readdirSync(I18N_DIR).filter((f) => f.endsWith('.js')).sort()) {
  const lang = file.replace(/\.js$/, '');
  const page = boot(lang, 'replace');
  const lexicon = page.config.lexicon;
  const stop = new Set(page.config.stopWords || []);
  // A key that is not one letter/number run per word cannot be typed as a word
  // the tool reads (punctuation is split off before the lookup), and a single
  // stop word is skipped on purpose. Every other entry must resolve.
  const typeable = /^[\p{L}\p{N}\p{M}'’-]+( [\p{L}\p{N}\p{M}'’-]+)*$/u;
  const dead = Object.keys(lexicon).filter((key) =>
    typeable.test(key) && key === key.toLowerCase() && !stop.has(key) && page.run(key) !== lexicon[key]);
  equal(dead.join(', '), '', `${lang}: entries that no input can match`);
}

if (failures.length) {
  console.error(`emojiTool.test.js: ${failures.length} failure(s), ${passed} passed`);
  for (const f of failures) console.error('  FAIL ' + f);
  process.exit(1);
}
console.log(`emojiTool.test.js: ${passed} checks passed`);
