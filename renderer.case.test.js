#!/usr/bin/env node
'use strict';

/**
 * renderer.case.test.js
 *
 * Run: node renderer.case.test.js        (npm run test:case-converter)
 *
 * Zero dependencies, the same idiom as header.test.js. Loads the real
 * styles.js and renderer.js and drives them through renderAny, the way the
 * case converter page does, so the test can never drift from the shipped code.
 *
 * What it pins, and why each case is here:
 *   - Caps-Lock text (no lowercase letter anywhere) converts in Capitalized,
 *     Title and Sentence case. The page's first FAQ answer promises exactly
 *     this; before the fix all three returned the input unchanged.
 *   - An all-caps word inside text that also has lowercase stays an acronym
 *     (NASA, FBI). This is the protection the converter was built with.
 *   - Internal capitals (McDonald, iPhone) are untouched.
 *   - Mc and O' surnames get their second capital when the word is
 *     lower-cased first; Mac, van, de and "o'clock" are left alone.
 *   - Text in an uncased script is unchanged, and an acronym beside it stays.
 *   - Turkish casing follows the page's lang attribute.
 *   - The word "i" is capitalised to "I" in English only. In Polish, Italian,
 *     Croatian and Czech it is "and" and stays lower case.
 *   - Upside-down and reverse styles reverse by user-perceived character, so a
 *     flag, a family emoji, a skin tone, a Thai or Devanagari cluster survives.
 *   - The ligature letters ß æ œ are written out as the two letters they stand
 *     for in a styled map (Straße is Strasse, not Strase), and the one-piece
 *     letters with no second letter (ł đ ø) still fold to their base letter.
 *   - The superscript and subscript styles raise or lower + - = ( ) with the
 *     digits (Ca2+ is ᶜᵃ²⁺), and no other style's signs change.
 *
 * This file pins the default path: a page without data-case-policy. The
 * per-language rules a page gets with <html data-case-policy="locale"> are
 * tested in scripts/lib/case-policy.test.js.
 */

const assert = require('assert');

global.window = global;
global.document = { documentElement: { lang: 'en' } };
require('./styles.js');
require('./renderer.js');

const render = window.UltraTextGenRender.renderAny;
const styles = window.textStyles;

const MODES = {
  capitalized: styles['Capitalized Case'],
  title: styles['Title Case'],
  sentence: styles['Sentence case']
};

let failures = 0;
let checks = 0;

function expect(mode, input, want, lang) {
  const prev = document.documentElement.lang;
  if (lang) document.documentElement.lang = lang;
  let got;
  try {
    got = render(input, MODES[mode]);
  } finally {
    document.documentElement.lang = prev;
  }
  checks += 1;
  try {
    assert.strictEqual(got, want);
  } catch (e) {
    failures += 1;
    console.error(`FAIL ${mode}${lang ? ' [' + lang + ']' : ''}: ${JSON.stringify(input)}\n  want ${JSON.stringify(want)}\n  got  ${JSON.stringify(got)}`);
    return;
  }
  console.log(`ok   ${mode}${lang ? ' [' + lang + ']' : ''}: ${JSON.stringify(input)} -> ${JSON.stringify(got)}`);
}

// --- Caps-Lock text converts -------------------------------------------------
expect('capitalized', 'HELLO', 'Hello');
expect('title', 'HELLO', 'Hello');
expect('sentence', 'HELLO', 'Hello');

expect('capitalized', 'LOREM IPSUM DOLOR', 'Lorem Ipsum Dolor');
expect('title', 'THE LORD OF THE RINGS', 'The Lord of the Rings');
expect('sentence', 'I LEFT CAPS LOCK ON. IT IS FIXED NOW.', 'I left caps lock on. It is fixed now.');
expect('sentence', "I'M SURE I'LL BE THERE", "I'm sure I'll be there");
expect('capitalized', 'ÉCOLE NORMALE', 'École Normale');
expect('title', 'ΚΑΛΗΜΈΡΑ ΚΌΣΜΕ', 'Καλημέρα Κόσμε');
expect('capitalized', 'HELLO 123 WORLD!', 'Hello 123 World!');

// --- Mixed text keeps acronyms ----------------------------------------------
expect('capitalized', 'The NASA team met the FBI', 'The NASA Team Met The FBI');
expect('title', 'The NASA team met the FBI', 'The NASA Team Met the FBI');
expect('sentence', 'The NASA team met the FBI', 'The NASA team met the FBI');
expect('title', 'visit NASA today', 'Visit NASA Today');
expect('sentence', 'we asked the FBI. they said NASA knew.', 'We asked the FBI. They said NASA knew.');

// --- A lone acronym has no lowercase beside it, so it reads as Caps Lock ------
expect('title', 'NASA', 'Nasa');

// --- Internal capitals untouched --------------------------------------------
expect('capitalized', "McDonald's iPhone", "McDonald's iPhone");
expect('title', 'my iPhone and McDonald', 'My iPhone and McDonald');
expect('sentence', 'the iPhone is here', 'The iPhone is here');

// --- Mc and O' surnames ------------------------------------------------------
expect('capitalized', "john mcdavid and miles o'brien", "John McDavid And Miles O'Brien");
expect('title', "john mcdavid and miles o'brien", "John McDavid and Miles O'Brien");
expect('title', 'JOHN MCDAVID AND MILES O’BRIEN', 'John McDavid and Miles O’Brien');
expect('capitalized', 'mary-jane mccoy-smith', 'Mary-Jane McCoy-Smith');
expect('sentence', 'mcdavid scored. o\'brien assisted.', "McDavid scored. O'Brien assisted.");
// narrow on purpose
expect('capitalized', 'mcg and mcq', 'Mcg And Mcq');
expect('capitalized', "o'clock o'er", "O'clock O'er");
expect('capitalized', 'macdonald van der berg de la cruz', 'Macdonald Van Der Berg De La Cruz');

// --- Uncased scripts and punctuation-only input unchanged --------------------
expect('capitalized', '日本語', '日本語');
expect('title', '한글 텍스트', '한글 텍스트');
expect('sentence', '日本語 ABC', '日本語 ABC');
expect('capitalized', '123 !?', '123 !?');
expect('title', '', '');

// --- Whitespace preserved ----------------------------------------------------
expect('capitalized', 'A  B\tC\nD', 'A  B\tC\nD');
expect('capitalized', 'HELLO  WORLD\nAGAIN', 'Hello  World\nAgain');

// --- Turkish follows the page language ---------------------------------------
expect('capitalized', 'ISPARTA İSTANBUL', 'Isparta İstanbul', 'tr');
expect('sentence', 'IŞIK İYİ', 'Işık iyi', 'tr');

// --- "i" is a pronoun in English only ----------------------------------------
expect('sentence', 'i think i am here. i\'m sure', "I think I am here. I'm sure");
expect('sentence', 'ala i ola poszły do szkoły i do domu', 'Ala i ola poszły do szkoły i do domu', 'pl');
expect('sentence', 'gli amici e i libri', 'Gli amici e i libri', 'it');
expect('sentence', 'ana i marko idu u školu', 'Ana i marko idu u školu', 'hr');
expect('sentence', 'petr i jana', 'Petr i jana', 'cs');
expect('sentence', 'i think so', 'I think so', 'en-GB');

// --- Reversing styles keep user-perceived characters whole ---------------------
function expectStyle(name, input, want) {
  checks += 1;
  const got = render(input, styles[name]);
  if (got !== want) {
    failures += 1;
    console.error(`FAIL ${name}: ${JSON.stringify(input)}\n  want ${JSON.stringify(want)}\n  got  ${JSON.stringify(got)}`);
    return;
  }
  console.log(`ok   ${name}: ${JSON.stringify(input)} -> ${JSON.stringify(got)}`);
}
const REVERSE = ['Reverse Order Only', 'Reverse + Flip Combo', 'Fully Flipped Unicode', 'Mixed Flip Fallback'];
REVERSE.forEach(name => {
  const ascii = render('hello', styles[name]);
  expectStyle(name, '\u{1F1EB}\u{1F1F7} ok', render('ok', styles[name]) + ' \u{1F1EB}\u{1F1F7}');
  expectStyle(name, 'a \u{1F468}\u200D\u{1F469}\u200D\u{1F467}', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467} ' + render('a', styles[name]));
  expectStyle(name, '\u{1F44D}\u{1F3FD}x', render('x', styles[name]) + '\u{1F44D}\u{1F3FD}');
  expectStyle(name, '\u0E44\u0E01\u0E48', '\u0E01\u0E48\u0E44');
  expectStyle(name, '\u0938\u0941\u0928\u094D\u0926\u0930', '\u0930\u0928\u094D\u0926\u0938\u0941');
  checks += 1;
  if (!ascii) { failures += 1; console.error(`FAIL ${name}: ASCII came back empty`); }
});
expectStyle('Reverse Order Only', 'hello', 'olleh');
expectStyle('Reverse + Flip Combo', 'hello', 'o\u05DF\u05DF\u01DD\u0265');
// A combining mark stays on its letter when reversed. q + dot above has no
// precomposed form; a decomposed é is composed first (renderAny composes each
// cluster to NFC), so it comes back as the single code point.
expectStyle('Reverse Order Only', 'q\u0307a', 'aq\u0307');
expectStyle('Reverse Order Only', 'e\u0301a', 'a\u00e9');

// --- Turkish dotless i passes through as typed (a dotted i is another letter) -------
['Ultra Bold', 'Ultra Script'].forEach(name => {
  const st = styles[name];
  expectStyle(name, 'ışık', '\u0131' + render('ş', st) + '\u0131' + render('k', st));
});

// --- Ligature letters are written out, not folded to one letter -----------------
['Ultra Bold', 'Ultra Script', 'Ultra Double-Struck'].forEach(name => {
  const st = styles[name];
  expectStyle(name, 'Stra\u00dfe', render('Strasse', st));
  expectStyle(name, 'GRO\u1E9E', render('GROSS', st));
  expectStyle(name, 'c\u0153ur', render('coeur', st));
  expectStyle(name, '\u00c6ble', render('AEble', st));
  expectStyle(name, 'Pawe\u0142', render('Pawel', st));
  expectStyle(name, '\u00f8l', render('ol', st));
});

// --- Astral characters pass through every map style (no recursion, no throw) ---
// An emoji, a flag, a ZWJ family, a skin tone and an already-styled math letter
// are all pasted into the generator; one of them used to blank every card.
['Ultra Bold', 'Ultra Script', 'Ultra Double-Struck'].forEach(name => {
  const st = styles[name];
  ['\u{1F642}', 'a\u{1F642}b', '\u{1F1F2}\u{1F1FE} KL', '\u{1F469}\u200D\u{1F467}', '\u{1F44D}\u{1F3FD}', '\u{1D4B4}\u{1D4B6}'].forEach(input => {
    let out;
    try { out = render(input, st); } catch (e) { out = 'THROW ' + e.message; }
    checks += 1;
    const keep = Array.from(input).filter(c => !/[A-Za-z]/.test(c)).join('');
    if (typeof out !== 'string' || out.startsWith('THROW') || !Array.from(keep).every(c => out.includes(c))) {
      failures += 1; console.error(`FAIL ${name}: ${JSON.stringify(input)} -> ${JSON.stringify(out)}`);
    }
  });
});

// --- Formula signs on the superscript and subscript styles -----------------------
// Ca2+ used to come out with a bare + beside a raised or lowered 2.
expectStyle('Ultra Small Superscript Style', 'Ca2+', '\u1D9C\u1D43\u00B2\u207A');
expectStyle('Ultra Small Superscript Style', 'x-1', '\u02E3\u207B\u00B9');
expectStyle('Ultra Small Superscript Style', '(1+2)=3', '\u207D\u00B9\u207A\u00B2\u207E\u207C\u00B3');
expectStyle('Ultra Tiny Subscript', 'Ca2+', 'C\u2090\u2082\u208A');
expectStyle('Ultra Tiny Subscript', 'SO4 2\u2212', 'SO\u2084 \u2082\u208B');
expectStyle('Ultra Tiny Subscript', 'H2O(l)', 'H\u2082O\u208D\u2097\u208E');
// Every other style keeps its signs exactly as typed.
Object.keys(styles).forEach(name => {
  const st = styles[name];
  if (!st || st.signs || st.type !== 'map') return;
  const out = render('+-=()', st);
  checks += 1;
  if (/[\u207A-\u207E\u208A-\u208E]/.test(out)) {
    failures += 1; console.error(`FAIL ${name}: signs changed -> ${JSON.stringify(out)}`);
  }
});

// --- Formula mode: the "Chemical formula" card ------------------------------------
// renderFormula backs the extra card on pages that set window.UTG_FORMULA_MODE
// (the English subscript and superscript pages). Element symbols stay as typed,
// counts go down, charges go up, on both pages alike. The style cards keep the
// default output pinned just above (Ca2+ is still Cₐ₂₊ there).
const renderFormula = window.UltraTextGenRender.renderFormula;
const FORMULA_STYLES = ['Ultra Tiny Subscript', 'Ultra Small Superscript Style'];
function expectFormula(name, input, want) {
  checks += 1;
  const got = renderFormula(input, styles[name]);
  if (got !== want) {
    failures += 1;
    console.error(`FAIL formula ${name}: ${JSON.stringify(input)}\n  want ${JSON.stringify(want)}\n  got  ${JSON.stringify(got)}`);
    return;
  }
  console.log(`ok   formula ${name}: ${JSON.stringify(input)} -> ${JSON.stringify(got)}`);
}
const FORMULA_PINS = [
  ['H2O', 'H₂O'],                                   // H₂O
  ['NaCl', 'NaCl'],
  ['C6H12O6', 'C₆H₁₂O₆'],            // C₆H₁₂O₆
  ['Ca2+', 'Ca²⁺'],                            // Ca²⁺
  ['SO4 2-', 'SO₄²⁻'],                    // SO₄²⁻
  ['SO4 2−', 'SO₄²⁻'],
  ['Fe3+', 'Fe³⁺'],                            // Fe³⁺
  ['(NH4)2SO4', '(NH₄)₂SO₄'],             // (NH₄)₂SO₄
  // Digits before a final sign: one element takes them all as its charge;
  // after more than one element, a single digit is the count, and of two
  // digits the last is the charge.
  ['NH4+', 'NH₄⁺'],                            // NH₄⁺
  ['SO42-', 'SO₄²⁻'],                     // SO₄²⁻
  ['MnO4-', 'MnO₄⁻'],                          // MnO₄⁻
  ['Cr2O72-', 'Cr₂O₇²⁻'],            // Cr₂O₇²⁻
  ['Na+ Cl-', 'Na⁺ Cl⁻'],
  // As typed: a coefficient, a state, punctuation after a formula, a + or an
  // arrow between two formulas.
  ['2H2 + O2 -> 2H2O', '2H₂ + O₂ -> 2H₂O'],
  ['NaCl(aq)', 'NaCl(aq)'],
  ['Ca2+(aq)', 'Ca²⁺(aq)'],
];
FORMULA_STYLES.forEach((name) => {
  const st = styles[name];
  FORMULA_PINS.forEach(([input, want]) => expectFormula(name, input, want));
  // A word beside a formula keeps the style's own output.
  expectFormula(name, 'Water is H2O.', render('Water', st) + ' ' + render('is', st) + ' H₂O.');
  expectFormula(name, 'SO4 2- and PO4 3-', 'SO₄²⁻ ' + render('and', st) + ' PO₄³⁻');
  // Text with no formula in it comes out exactly as the style's own card:
  // words, a lone digit or sign, a hydrate or a bracketed complex the reading
  // does not cover, a symbol that is not an element, marks, keycaps, empty.
  ['Hello world', 'x2', 'x2+1', 'Hi', 'Xy2', '2+', '+', 'CuSO4·5H2O', '[Fe(CN)6]3-', 'H2O(x)',
    'x̄ b', 'café', '1️⃣', 'Go Ⓜ️', '豈', '', 'a\nb'].forEach((input) => {
    expectFormula(name, input, render(input, st));
  });
});
// The lowered and raised forms come from these two styles' own maps.
FORMULA_STYLES.forEach((name) => {
  checks += 1;
  if (!styles[name] || !styles[name].signs) { failures += 1; console.error(`FAIL formula: ${name} is missing or has no signs`); }
});

// --- Ordinals and units keep their suffix lowercase --------------------------------
['capitalized', 'title'].forEach((mode) => {
  expect(mode, 'the 21st century: 2nd floor, 5km, 1er mai, 3d',
    'The 21st Century: 2nd Floor, 5km, 1er Mai, 3D');
});

// --- Formula mode changes no style's own output on any page ------------------------
// Every page that loads renderer.js, grouped by what the renderer reads from it
// (lang, data-case-policy), renders every registry style exactly as the fixture
// recorded before formula mode existed; a group whose pages set the flag is also
// rendered with it set. Regenerate with
//   node scripts/build-formula-mode-snapshot.js --ref <base>
// only when a style's output is meant to change; --diff <ref> names the inputs.
{
  const fsx = require('fs');
  const { loadRenderer } = require('./scripts/lib/case-policy-harness');
  const fm = require('./scripts/lib/formula-mode-pages');
  const pages = fm.listRendererPages();
  const fail = (msg) => { failures += 1; console.error('FAIL formula-mode digest: ' + msg); };
  checks += 1;
  if (pages.length === 0) fail('UNKNOWN: no tracked page loads renderer.js, so nothing was compared');
  const flagged = pages.filter((p) => p.formula).map((p) => p.file);
  checks += 1;
  if (flagged.join('|') !== fm.FORMULA_PAGES.slice().sort().join('|')) {
    fail(`pages that set window.UTG_FORMULA_MODE are ${JSON.stringify(flagged)}, expected ${JSON.stringify(fm.FORMULA_PAGES)}`);
  }
  const fx = JSON.parse(fsx.readFileSync(fm.FIXTURE, 'utf8'));
  checks += 1;
  if (fx.corpus_sha256 !== fm.sha(fm.DIGEST_CORPUS)) fail('the corpus changed since the fixture was written');
  const r = loadRenderer();
  const memo = new Map();
  let compared = 0;
  let groups = 0;
  for (const env of fm.environments(pages)) {
    checks += 1;
    const want = fx.by_env[env.key];
    if (!want) { fail(`no recorded digest for page group ${env.key} (${env.pages} page(s), e.g. ${env.page.file})`); continue; }
    let same = true;
    for (const flag of env.flags) {
      if (fm.sha(fm.renderAll(r, env.page, flag, memo)) !== want) {
        same = false;
        fail(`page group ${env.key}${flag ? ' with UTG_FORMULA_MODE' : ''} renders differently (e.g. ${env.page.file}); run node scripts/build-formula-mode-snapshot.js --diff ${fx.source_ref}`);
      }
    }
    if (same) { compared += env.pages; groups += 1; }
  }
  checks += 1;
  if (compared !== pages.length) fail(`${pages.length - compared} of ${pages.length} pages were not proven byte-identical`);
  checks += 1;
  const flagReads = r.reads.flag || 0;
  if (flagReads !== 0) fail(`renderAny read window.UTG_FORMULA_MODE ${flagReads} time(s); only script.js's formula card may`);
  const proven = pages.length > 0 && compared === pages.length && flagReads === 0;
  console.log(`${proven ? 'ok  ' : 'FAIL'} formula mode: ${compared} of ${pages.length} renderer pages in ${groups} groups render every style byte-identically; ${flagged.length} set the flag (${flagged.join(', ')})`);
}

// Spaced styles space GLYPHS, not code points: a pre-decomposed accent stays on
// its letter and a ZWJ emoji sequence stays whole (it used to come out as
// "e ́" and "👨 ‍ 👩 ‍ 👧").
{
  const spacedNames = Object.keys(styles).filter(k => styles[k].groupSlug === 'spaced' || (styles[k].slug || '').endsWith('-spaced'));
  assert(spacedNames.length > 0, 'found spaced styles');
  spacedNames.forEach(name => {
    const st = styles[name];
    checks += 1;
    const decomposed = render('cafe\u0301', st);
    const precomposed = render('caf\u00e9', st);
    // no space may sit directly before a combining mark
    if (/ [\u0300-\u036f]/.test(decomposed)) { failures += 1; console.error(`FAIL ${name}: accent detached -> ${JSON.stringify(decomposed)}`); }
    checks += 1;
    // the decomposed form must have the same number of spaced glyphs as the precomposed form
    if (decomposed.split(' ').length !== precomposed.split(' ').length) { failures += 1; console.error(`FAIL ${name}: glyph count differs -> ${JSON.stringify([decomposed, precomposed])}`); }
    checks += 1;
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    if (!render(family + ' hi', st).startsWith(family + ' ')) { failures += 1; console.error(`FAIL ${name}: ZWJ sequence broken -> ${JSON.stringify(render(family + ' hi', st))}`); }
    checks += 1;
    // plain behaviour is unchanged: letters spaced, a single space at the word gap, no trailing space
    const plain = render('ab cd', st);
    if (/ {2}/.test(plain) || plain.endsWith(' ') || plain.split(' ').length !== 4) { failures += 1; console.error(`FAIL ${name}: plain spacing changed -> ${JSON.stringify(plain)}`); }
  });
}

if (failures) {
  console.error(`\n${failures} of ${checks} case-converter checks failed`);
  process.exit(1);
}
console.log(`\nall ${checks} case-converter checks passed`);
