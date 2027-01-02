#!/usr/bin/env node
'use strict';

/**
 * header.test.js
 *
 * Run: node header.test.js        (npm run test:cta-tracking)
 *
 * Zero dependencies, no framework — the same idiom as
 * js/counter/counterRules.test.js and scripts/lib/generator_parity.test.js.
 *
 * WHAT IT COVERS, AND WHY ONLY THIS
 * ---------------------------------
 * header.js is an IIFE with no exports, by design (`.claude/rules/frontend-javascript.md`: "No ES modules —
 * scripts use global scope communication intentionally"). So this test does what
 * check-zalgo-decodes.js already does for `generateZalgo()`: it SLICES the pure
 * functions out of the live header.js and evaluates them, rather than
 * reimplementing them here. A second copy of the logic would drift from the
 * first, which is the failure that technique exists to avoid.
 *
 * Scope is analytics classifiers and payload builders: the pair
 * behind the `cta_click` event, and the copy-identity engine behind
 * `copy_text` (see its own section below), plus the browse events (kaomoji
 * hub mood links, /library/ filter and search) and the kaomoji generator's
 * step payload, each sliced out of its shipped file the same way. The nav
 * listeners (printable_nav, library_nav) are run against stub clicks.
 *
 * The `cta_click` half covers the two classifiers. They decide what
 * every future CTA number means, and both have a real trap in them:
 *
 *   · `/js/` is a genuine two-letter top-level directory on this site and is
 *     NOT a locale. A /^[a-z]{2}/ regex would strip it as one.
 *   · `/library/` and `/library/currency-symbols/` are different answers —
 *     a browse hub versus a specific page — and the locale-prefixed forms
 *     have to agree with the unprefixed ones.
 *
 * The click listener itself is DOM-bound and is not covered here; it is three
 * lines of delegation with no branching.
 */

const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, 'header.js'), 'utf8');
const { loadCopyIdentity } = require('./scripts/lib/copy-identity-engine.js');

// Slice the live source: the NAV table plus the three pure functions, exactly
// as written, with nothing retyped.
function slice(startMarker, endMarker) {
  const a = SRC.indexOf(startMarker);
  const b = SRC.indexOf(endMarker, a);
  if (a === -1 || b === -1) {
    throw new Error(`could not slice ${JSON.stringify(startMarker)} out of header.js — has it been renamed?`);
  }
  return SRC.slice(a, b);
}

const NAV_SRC = slice('const NAV = {', '  const EN = {');
const FN_SRC = slice('  var PILLARS = [', '  function initializeCtaTracking()');

const sandbox = { window: { location: { pathname: '/', href: 'https://ultratextgen.com/' } } };
const build = new Function(
  'window',
  `${NAV_SRC}\n${FN_SRC}\nreturn { NAV: NAV, ctaDestinationType: ctaDestinationType, ctaSourceFamily: ctaSourceFamily, stripLocale: stripLocale };`
);
const H = build(sandbox.window);

let PASS = 0, FAIL = 0;
const LINES = [];

function t(name, fn) {
  try {
    fn();
    PASS++; LINES.push(`  ok   ${name}`);
  } catch (err) {
    FAIL++; LINES.push(`  FAIL ${name}\n         ${err.message}`);
  }
}

function eq(actual, expected, what) {
  if (actual !== expected) throw new Error(`${what || ''} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const dest = (href, onPath) => {
  sandbox.window.location.pathname = onPath || '/';
  sandbox.window.location.href = 'https://ultratextgen.com' + (onPath || '/');
  return H.ctaDestinationType(href);
};
const family = (onPath) => {
  sandbox.window.location.pathname = onPath;
  return H.ctaSourceFamily();
};

// ── the case the whole exercise is about ──────────────────────────────────

t('a bare EN homepage href is "homepage"', () => eq(dest('/'), 'homepage'));
t('a locale homepage href is "homepage"', () => eq(dest('/fr/'), 'homepage'));
t('a hyphenated locale homepage is "homepage"', () => eq(dest('/zh-tw/'), 'homepage'));
t('an absolute homepage URL is "homepage"',
  () => eq(dest('https://ultratextgen.com/'), 'homepage'));
t('an absolute locale homepage URL is "homepage"',
  () => eq(dest('https://ultratextgen.com/es/'), 'homepage'));

// ── pillar index vs. a page inside that pillar ────────────────────────────

t('a pillar index is <pillar>_index', () => eq(dest('/library/'), 'library_index'));
t('a page inside a pillar is <pillar>', () => eq(dest('/library/currency-symbols/'), 'library'));
t('a locale pillar index is still <pillar>_index', () => eq(dest('/fr/library/'), 'library_index'));
t('a locale page inside a pillar is still <pillar>', () => eq(dest('/fr/library/symboles/'), 'library'));
t('a symbol spoke is "symbol"', () => eq(dest('/symbol/euro-sign/'), 'symbol'));
t('a category page is "category"', () => eq(dest('/category/bubble-fonts/'), 'category'));

// ── everything else is a tool ─────────────────────────────────────────────

t('a standalone tool is "tool"', () => eq(dest('/character-counter/'), 'tool'));
t('a platform page is "tool"', () => eq(dest('/discord/'), 'tool'));
t('the X platform page is "tool", not a locale',
  () => eq(dest('/x/'), 'tool'));
t('a locale-prefixed tool is "tool"', () => eq(dest('/id/tulisan-cuping/'), 'tool'));

// ── the /js/ trap ─────────────────────────────────────────────────────────

t('TRAP: /js/ is a real directory and is NOT stripped as a locale', () => {
  eq(H.stripLocale(['js', 'flair']).length, 2, '/js/flair should keep both segments:');
  eq(H.stripLocale(['fr', 'library']).length, 1, '/fr/library should drop the locale:');
});

t('TRAP: NAV is the locale authority, not a two-letter regex', () => {
  if (H.NAV.js) throw new Error('NAV should not contain a "js" entry');
  if (!H.NAV.fr) throw new Error('NAV should contain "fr" — the slice may have missed the table');
  if (!H.NAV['zh-tw']) throw new Error('NAV should contain "zh-tw"');
});

t('a locale with its own library hub is linked to it from the header', () => {
  const wrong = Object.keys(H.NAV).filter((l) =>
    fs.existsSync(path.join(__dirname, l, 'library', 'index.html')) &&
    H.NAV[l].library.href !== `/${l}/library/`);
  eq(wrong.join(' '), '', 'library nav goes elsewhere for:');
});

// ── source family ─────────────────────────────────────────────────────────

t('source family on an EN symbol page', () => eq(family('/symbol/euro-sign/'), 'symbol'));
t('source family on a locale library page', () => eq(family('/fr/library/symboles/'), 'library'));
t('source family on the EN homepage', () => eq(family('/'), 'homepage'));
t('source family on a locale homepage', () => eq(family('/nl/'), 'homepage'));

// ── malformed input must not throw ────────────────────────────────────────

t('a malformed href degrades to "unknown" rather than throwing',
  () => eq(dest('http://['), 'unknown'));
t('an empty href is not a crash', () => eq(dest(''), 'homepage'));
t('an anchor-only href resolves against the current page',
  () => eq(dest('#faq', '/symbol/euro-sign/'), 'symbol'));

/* ==========================================================================
   copy_text item identity  (copy_item / copy_item_group)
   --------------------------------------------------------------------------
   Sliced through scripts/lib/copy-identity-engine.js — the same mechanism
   scripts/lib/zalgo-engine.js uses, and for the same reason: a second copy of
   a 164-entry Unicode block table would drift from the shipped one.

   Two things make this worth testing rather than eyeballing:

     · The table is a factual assertion about encodings. the rule
       is that a surface asserting facts (limits, counts, encodings) earns a
       test, and a visual check cannot catch an off-by-one block boundary.
     · The whole-site coverage case below is a self-maintaining gate: ship a
       page in a script the table does not cover and this goes red, instead of
       that page's copies quietly arriving as "Other".
   ========================================================================== */

const CI = loadCopyIdentity();
const grp = (s) => CI.copyIdentity(s).group;
const item = (s) => CI.copyIdentity(s).item;

// ── the table itself ──────────────────────────────────────────────────────
t('block table is sorted ascending with no duplicate starts', () => {
  for (let i = 1; i < CI.COPY_BLOCKS.length; i++) {
    if (CI.COPY_BLOCKS[i][0] <= CI.COPY_BLOCKS[i - 1][0]) {
      throw new Error(
        `entry ${i} (U+${CI.COPY_BLOCKS[i][0].toString(16)}) does not follow ` +
        `U+${CI.COPY_BLOCKS[i - 1][0].toString(16)} — binary search needs ascending order`
      );
    }
  }
});

// ── the families this site actually ships ─────────────────────────────────
t('a plain ASCII symbol', () => eq(grp('$'), 'Basic Latin'));
t('a currency sign', () => eq(grp('€'), 'Currency Symbols'));
t('a math operator', () => eq(grp('∑'), 'Mathematical Operators'));
t('an arrow', () => eq(grp('→'), 'Arrows'));
t('a misc symbol', () => eq(grp('☑'), 'Miscellaneous Symbols'));
t('a dingbat', () => eq(grp('✿'), 'Dingbats'));
t('the Free Fire name ornament', () => eq(grp('꧁'), 'Javanese'));
t('a hieroglyph', () => eq(grp('𓀀'), 'Egyptian Hieroglyphs'));
t('a styled generator letter', () => eq(grp('𝗕'), 'Mathematical Alphanumeric Symbols'));
t('kana', () => eq(grp('あ'), 'Hiragana'));
t('a kaomoji arm', () => eq(grp('ᕕ'), 'Unified Canadian Aboriginal Syllabics'));

// ── the special cases, each one a decision ────────────────────────────────
t('a regional-indicator pair is a Flag, not Enclosed Alphanumeric Supplement', () => eq(grp('🇺🇸'), 'Flags'));
t('a face', () => eq(grp('😀'), 'Emoticons'));
t('a ZWJ sequence reports its LEAD pictograph, not the joiner',
  () => eq(grp('👨‍👩‍👧‍👦'), 'Miscellaneous Symbols and Pictographs'));
t('a skin-tone modifier is skipped, not reported as the identity',
  () => eq(grp('👍🏽'), 'Miscellaneous Symbols and Pictographs'));
t('a zalgo string reports its base letter', () => eq(grp('Z̸̧͝a'), 'Basic Latin'));

// ── the regression this shipped to fix ────────────────────────────────────
// 311 tiles across 41 pages in 18 locales copy a payload that IS whitespace.
// String.prototype.trim() removes every one of these, so trimming for
// identity erased exactly the thing being recorded.
t('an invisible-character payload keeps its identity through trim()', () => {
  const invisible = [
    ['\u00A0', 'Latin-1 Supplement', 'NO-BREAK SPACE'],
    ['\u2003', 'General Punctuation', 'EM SPACE'],
    ['\u202F', 'General Punctuation', 'NARROW NO-BREAK SPACE'],
    ['\u3000', 'CJK Symbols and Punctuation', 'IDEOGRAPHIC SPACE'],
    ['\uFEFF', 'Arabic Presentation Forms-B', 'ZERO WIDTH NO-BREAK SPACE'],
    ['\u0020', 'Basic Latin', 'SPACE']
  ];
  for (const [ch, expected, name] of invisible) {
    const r = CI.copyIdentity(ch);
    if (r.item !== ch) throw new Error(`${name}: item was erased (got ${JSON.stringify(r.item)})`);
    if (r.group !== expected) throw new Error(`${name}: group ${r.group} != ${expected}`);
  }
});

// ── safety ────────────────────────────────────────────────────────────────
t('empty input', () => eq(item(''), ''));
t('empty input has no group', () => eq(grp(''), ''));
t('null input', () => eq(item(null), ''));
t('undefined input', () => eq(item(undefined), ''));
t('surrounding whitespace is still cleaned when something survives', () => eq(item('  $  '), '$'));
t('item is capped so a paragraph copy cannot blow the event size', () => {
  eq(CI.copyIdentity('x'.repeat(500)).item.length, 60, 'capped length');
});

// ── copy_item privacy: typed text never leaves the page ─────────────────
t('a typed-text copy sends the group but no copy_item', () => {
  for (const m of ['button', 'manual', 'main_bar', 'some_new_surface']) {
    const p = CI.copyPayload(m, 'Luna Maria', { style_name: 'ultra-bold' });
    eq('copy_item' in p, true, m + ' keeps the key so GTM clears the last value');
    eq(p.copy_item, undefined, m + ' must not carry the typed text');
    eq(p.copy_item_group, 'Basic Latin', m + ' group');
    eq(p.style_name, 'ultra-bold', m + ' extra survives');
  }
});
t('a catalogue copy still sends the exact item', () => {
  for (const m of ['symbol_tile', 'symbol_look_switch', 'grid_collection', 'saved_collection', 'glyph', 'ascii_art']) {
    eq(CI.copyPayload(m, '★').copy_item, '★', m);
  }
});

// The kaomoji tools copy a face the visitor built, pasted or loaded from a link,
// and the link copy sends the page URL. None of those is catalogue content, so
// each method sends the group and clears copy_item (and the text never appears
// anywhere in the payload).
// The couple name generator copies the two names the visitor typed (2026-11-08:
// it used the catalogue default and sent both names as copy_item).
t('the kaomoji generator, link and decoder, the tag studio and the couple generator copies keep typed text out of the payload', () => {
  const typed = 'my private text 123';
  for (const m of ['kaomoji_generator', 'kaomoji_link', 'kaomoji_decoder', 'tag_studio', 'couple_generator']) {
    const p = CI.copyPayload(m, typed);
    eq(p.copy_method, m, m + ' method is reported as itself, not symbol_tile');
    eq('copy_item' in p, true, m + ' keeps the key so GTM clears the last value');
    eq(p.copy_item, undefined, m + ' must not carry the typed text');
    eq(p.copy_item_group, 'Basic Latin', m + ' still sends the group');
    if (JSON.stringify(p).includes('private')) throw new Error(m + ' leaked the typed text into the payload');
  }
  const link = CI.copyPayload('kaomoji_link', 'https://ultratextgen.com/kaomoji-generator/?q=%28my+private+text%29');
  eq(link.copy_item, undefined, 'the link copy must not push the page URL as copy_item');
});

// The ASCII tools copy text the visitor typed or derived from their own
// picture. Each surface (and each destination variant) names its own method,
// none of them is catalogue content, and the download event carries a fixed
// surface and format only.
t('the ASCII banner, converter and image-to-ASCII copies keep typed text out of the payload', () => {
  const typed = 'my private banner 123';
  const methods = ['ascii_banner', 'ascii_banner_discord', 'ascii_banner_reddit', 'ascii_converter',
    'image_to_ascii_plain', 'image_to_ascii_discord', 'image_to_ascii_reddit'];
  for (const m of methods) {
    const p = CI.copyPayload(m, typed);
    eq(p.copy_method, m, m + ' is reported as itself, not symbol_tile');
    eq('copy_item' in p, true, m + ' keeps the key so GTM clears the last value');
    eq(p.copy_item, undefined, m + ' must not carry the typed text');
    eq(p.copy_item_group, 'Basic Latin', m + ' still sends the group');
    if (JSON.stringify(p).includes('private')) throw new Error(m + ' leaked the typed text into the payload');
  }
});
t('every ASCII-tool copy call site passes an explicit non-catalogue method', () => {
  const calls = {
    'js/ascii/asciiBannerController.js': ['ascii_banner', 'ascii_banner_discord', 'ascii_banner_reddit'],
    'js/ascii/asciiConverterController.js': ['ascii_converter'],
    'js/ascii/asciiConverterControllerEs.js': ['ascii_converter'],
    'js/ascii/imageToAsciiController.js': ['image_to_ascii_plain', 'image_to_ascii_discord', 'image_to_ascii_reddit']
  };
  for (const [file, wanted] of Object.entries(calls)) {
    const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
    for (const m of wanted) {
      if (!src.includes('"' + m + '"')) throw new Error(file + ' does not pass method ' + m);
      eq(CI.copyPayload(m, 'x').copy_item, undefined, m + ' must not be a catalogue method');
    }
    // A copyText call without a 4th argument inherits symbol_tile.
    const bare = src.match(/copyText\(([^()]|\([^()]*\))*\)/g) || [];
    for (const c of bare) {
      if (/\bfunction\b/.test(c)) continue;
      const args = c.slice(9, -1).split(',').length;
      if (args < 4) throw new Error(file + ' calls ' + c + ' without a method (defaults to symbol_tile)');
    }
  }
});
t('output_download carries a fixed surface and format, never text', () => {
  const p = CI.downloadPayload('image_to_ascii', 'txt');
  eq(p.event, 'output_download', 'event');
  eq(p.download_surface, 'image_to_ascii', 'surface');
  eq(p.download_format, 'txt', 'format');
  eq(Object.keys(p).sort().join(','), 'download_format,download_surface,event', 'every key present, nothing else');
  eq(CI.downloadPayload().download_surface, undefined, 'a missing surface clears the key');
});

// Every output_download call site in js/ names its surface and format as
// fixed snake_case literals. A variable there could carry a typed name or a
// file name into the payload, which the event exists never to do.
t('output_download call sites pass only fixed literals', () => {
  const files = [];
  (function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name.endsWith('.js') && !ent.name.endsWith('.test.js')) files.push(full);
    }
  })(path.join(__dirname, 'js'));
  let calls = 0;
  const LIT = /^\s*"[a-z][a-z0-9_]*"\s*$/;
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const re = /\b(trackDownload|trackOutputDownload)\(([^()]*)\)/g;
    let m;
    while ((m = re.exec(src))) {
      const args = m[2].split(',');
      // The wrapper's own definition and its pass-through call.
      if (/\bfunction\s+$/.test(src.slice(Math.max(0, m.index - 10), m.index))) continue;
      if (m[2].trim() === 'surface, format') continue;
      if (m[1] === 'trackOutputDownload' && args.length === 2 && LIT.test(args[0]) && /^\s*format\s*$/.test(args[1])) { calls++; continue; }
      // A one-argument wrapper (image-to-ASCII) fixes the surface itself.
      if (args.length === 1 && LIT.test(args[0]) && /function trackDownload\(format\)/.test(src)) { calls++; continue; }
      if (args.length !== 2 || !args.every((a) => LIT.test(a))) {
        throw new Error(path.relative(__dirname, file) + ': ' + m[0] + ' is not two fixed literals');
      }
      calls++;
    }
  }
  if (calls < 10) throw new Error('expected at least 10 output_download call sites, found ' + calls);
});

// ── copy_look: which look of a two-look symbol left the page ────────────
t('copy_look is always a key, cleared unless the caller sets it', () => {
  const p = CI.copyPayload('symbol_tile', '★');
  eq('copy_look' in p, true, 'key present so GTM clears the last look');
  eq(p.copy_look, undefined, 'cleared by default');
});
// The optional keys other surfaces pass. A symbol-tile or Ctrl+C copy on a
// generator page used to leave style_name out, so GTM re-sent the previous
// card's style with it (2026-11-08 audit).
t('the optional copy_text keys are always keys, cleared unless the caller sets them', () => {
  const p = CI.copyPayload('symbol_tile', '★');
  for (const k of ['style_name', 'label', 'copy_collection', 'copy_item_count', 'copy_has_pair', 'template_id']) {
    eq(k in p, true, k + ' key present so GTM clears the last value');
    eq(p[k], undefined, k + ' cleared by default');
  }
  const q = CI.copyPayload('button', 'Luna', { style_name: 'Ultra Bold' });
  eq(q.style_name, 'Ultra Bold', 'a passed style_name still arrives');
  eq(q.copy_has_pair, undefined, 'and the keys it did not pass are cleared');
});
t('copy_look carries the look and the item stays the bare character', () => {
  const p = CI.copyPayload('symbol_look_switch', '\u2764', { copy_look: 'plain' });
  eq(p.copy_look, 'plain', 'look');
  eq(p.copy_item, '\u2764', 'item');
});

// ── the self-maintaining coverage gate ────────────────────────────────────
t('every data-symbol payload on the site resolves to a real Unicode block', () => {
  const files = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) files.push(p);
    }
  })(__dirname);

  const unresolved = new Map();
  let seen = 0;
  const re = /data-symbol="([^"]*)"/g;
  const unescape = (s) =>
    s.replace(/&nbsp;/g, '\u00A0').replace(/&amp;/g, '&')
     .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
     .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
     .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));

  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = re.exec(text)) !== null) {
      const v = unescape(m[1]);
      if (!v) continue;
      seen++;
      const g = CI.copyIdentity(v).group;
      if (!g || g === 'Other') {
        const lead = (v.trim() || v).codePointAt(0);
        unresolved.set('U+' + lead.toString(16).toUpperCase(), path.relative(__dirname, f));
      }
    }
  }
  if (!seen) throw new Error('found no data-symbol tiles at all — the scan is broken, not the table');
  if (unresolved.size) {
    const shown = [...unresolved.entries()].slice(0, 10)
      .map(([cp, f]) => `  ${cp}  first seen in ${f}`).join('\n');
    throw new Error(
      `${unresolved.size} codepoint block(s) copied on this site are missing from COPY_BLOCKS ` +
      `in header.js, so their copies would arrive as "Other":\n${shown}\n` +
      'Add the real Unicode block for each, keeping the table sorted.'
    );
  }
});

// ── printable_nav: a sibling card is not a hub card ───────────────────────
//
// The foot of a printables family page reuses the hub's .printable-card inside
// a .pt-siblings section. printableNavKind() is DOM-bound, so the link is a stub
// that answers matches()/closest() for the selectors it is given.

const NAV_KIND = new Function(
  `${slice('  function printableNavKind(link) {', '  function initializePrintableNavTracking()')}\nreturn printableNavKind;`
)();
const fakeLink = (matching, ancestors) => ({
  matches: (sel) => sel.split(',').some((s) => matching.includes(s.trim())),
  closest: (sel) => (ancestors.includes(sel) || sel.split(',').some((s) => matching.includes(s.trim())) ? {} : null),
});

t('a printable card inside .pt-siblings is "sibling_card"',
  () => eq(NAV_KIND(fakeLink(['a.printable-card[href]'], ['.pt-siblings'])), 'sibling_card'));
t('a printable card on the hub is still "hub_card"',
  () => eq(NAV_KIND(fakeLink(['a.printable-card[href]'], [])), 'hub_card'));
t('a related card inside .next-step is "next_step"',
  () => eq(NAV_KIND(fakeLink(['.related-page-card'], ['.next-step'])), 'next_step'));
t('a related card elsewhere is still "related_card"',
  () => eq(NAV_KIND(fakeLink(['.related-page-card'], [])), 'related_card'));
t('an A-Z strip link inside .pt-siblings stays "az_strip"',
  () => eq(NAV_KIND(fakeLink(['.pt-az-link'], ['.pt-siblings'])), 'az_strip'));

// ── printable_nav: which paths it listens on ─────────────────────────────
//
// The path list was written by hand and named a German directory no page uses,
// while five real locale printables directories were missing, so the event was
// silent there. This reads the list from header.js and checks it against every
// page that loads a printables sheet engine, so a new locale directory fails
// here instead of going quiet.

const PRINTABLES_PATH_RE = new Function(
  `${slice('  const PRINTABLES_PATH_RE = ', '  function initializePrintableNavTracking()')}\nreturn PRINTABLES_PATH_RE;`
)();
t('printable_nav listens on every page that loads a printables sheet engine', () => {
  const missed = [];
  let seen = 0;
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'index.html') {
        const text = fs.readFileSync(p, 'utf8');
        if (!/src="\/js\/printables\/(printablesEngine|jaSheets)\.js/.test(text)) continue;
        seen++;
        const url = '/' + path.relative(__dirname, path.dirname(p)).split(path.sep).join('/') + '/';
        if (!PRINTABLES_PATH_RE.test(url)) missed.push(url);
      }
    }
  })(__dirname);
  if (seen < 100) throw new Error(`found only ${seen} printables pages: the scan is broken, not the list`);
  if (missed.length) throw new Error(`${missed.length} printables page(s) outside PRINTABLES_PATH_RE, e.g. ${missed.slice(0, 5).join(', ')}`);
});
t('printable_nav does not listen on a library page', () => {
  eq(PRINTABLES_PATH_RE.test('/library/roblox-symbols/'), false, 'library');
  eq(PRINTABLES_PATH_RE.test('/de/library/herz-symbole/'), false, 'locale library');
});

// ── browse events: kaomoji hub mood links, /library/ filter + search ─────
//
// The block is sliced out of header.js and evaluated with a fake clock, so the
// debounce is asserted for real (a run of changes records only the last).

const BROWSE_SRC = slice('  /* @browse-events:begin */', '  /* @browse-events:end */');
function browseHarness() {
  const w = { dataLayer: [] };
  const pending = [];
  let now = 0;
  const fakeSet = (fn, ms) => { pending.push({ fn, at: now + ms, live: true }); return pending.length - 1; };
  const fakeClear = (id) => { if (pending[id]) pending[id].live = false; };
  const api = new Function(
    'window', 'setTimeout', 'clearTimeout',
    `${BROWSE_SRC}\nreturn { moodIndexClickPayload, libraryFilterPayload, librarySearchPayload, trackLibraryFilter, trackLibrarySearch };`
  )(w, fakeSet, fakeClear);
  const advance = (ms) => {
    now += ms;
    pending.filter((p) => p.live && p.at <= now).forEach((p) => { p.live = false; p.fn(); });
  };
  return { w, api, advance };
}

t('a mood-index click pushes the destination path and the 1-based group, every key present', () => {
  const { api } = browseHarness();
  const p = api.moodIndexClickPayload('/library/happy-kaomoji/', 1);
  eq(JSON.stringify(p), JSON.stringify({ event: 'kaomoji_mood_index_click', destination_path: '/library/happy-kaomoji/', mood_group: 1 }), 'payload');
  const none = api.moodIndexClickPayload('/library/x/', 0);
  eq('mood_group' in none, true, 'mood_group key kept so GTM clears the last value');
  eq(none.mood_group, undefined, 'an unknown group is cleared, not 0');
});
t('library_filter carries the chip, never free text, and every key', () => {
  const { api } = browseHarness();
  const p = api.libraryFilterPayload('type', 'Kaomoji', 42);
  eq(JSON.stringify(p), JSON.stringify({ event: 'library_filter', filter_type: 'type', filter_value: 'Kaomoji', result_count: 42 }), 'payload');
});
t('library_search trims and caps the term at 100 characters, like site_search', () => {
  const { api } = browseHarness();
  eq(api.librarySearchPayload('  heart  ', 7).search_term, 'heart', 'trimmed');
  eq(api.librarySearchPayload('x'.repeat(300), 0).search_term.length, 100, 'capped');
  eq(api.librarySearchPayload('heart', 0).result_count, 0, 'a zero count is kept');
});
t('a run of library searches records one row, after the window, with the last term', () => {
  const { w, api, advance } = browseHarness();
  api.trackLibrarySearch('h', 300);
  advance(300);
  api.trackLibrarySearch('he', 120);
  advance(300);
  api.trackLibrarySearch('heart', 12);
  advance(799);
  eq(w.dataLayer.length, 0, 'nothing before the window closes');
  advance(1);
  eq(w.dataLayer.length, 1, 'exactly one row');
  eq(w.dataLayer[0].search_term, 'heart', 'the settled term');
  eq(w.dataLayer[0].result_count, 12, 'the settled count');
});
t('clearing the search box cancels the pending row and sends nothing', () => {
  const { w, api, advance } = browseHarness();
  api.trackLibrarySearch('heart', 12);
  api.trackLibrarySearch('   ', 336);
  advance(2000);
  eq(w.dataLayer.length, 0, 'no row for an empty box');
});
t('library_filter and library_search debounce independently', () => {
  const { w, api, advance } = browseHarness();
  api.trackLibraryFilter('type', 'Kaomoji', 40);
  api.trackLibrarySearch('cat', 3);
  advance(800);
  eq(w.dataLayer.map((r) => r.event).sort().join(','), 'library_filter,library_search', 'both fire');
});

// ── kaomoji_generator_step: the funnel row, and what it must never carry ──
//
// The builder is sliced out of the generator's controller (the same technique
// the kaomoji static build uses), so the test reads the shipped code.

const KAO_SRC = fs.readFileSync(path.join(__dirname, 'js', 'kaomoji', 'kaomojiPageController.js'), 'utf8');
const KB = KAO_SRC.indexOf('/* @kaomoji-step:begin */');
const KE = KAO_SRC.indexOf('/* @kaomoji-step:end */');
if (KB === -1 || KE === -1 || KE < KB) throw new Error('could not slice the @kaomoji-step block out of kaomojiPageController.js — move the markers with the code');
const KAO = new Function(`${KAO_SRC.slice(KB, KE)}\nreturn { stepPayload, presetId };`)();

t('kaomoji_generator_step: mood, preset and part carry their catalogue id', () => {
  eq(JSON.stringify(KAO.stepPayload('mood', 'happy')), JSON.stringify({ event: 'kaomoji_generator_step', kaomoji_step: 'mood', kaomoji_value: 'happy' }), 'mood');
  eq(KAO.stepPayload('preset', 'cute').kaomoji_value, 'cute', 'preset');
  eq(KAO.stepPayload('part', 'eyes').kaomoji_value, 'eyes', 'part category');
});
t('kaomoji_generator_step: every other step clears kaomoji_value, key still present', () => {
  for (const step of ['surprise', 'reset', 'recent', 'paste_edit', 'url_load']) {
    const p = KAO.stepPayload(step, 'ʕ•ᴥ•ʔ typed or pasted face');
    eq('kaomoji_value' in p, true, step + ' keeps the key so GTM clears the last value');
    eq(p.kaomoji_value, undefined, step + ' must carry no value');
    eq(p.kaomoji_step, step, step + ' name');
  }
});
t('kaomoji_generator_step: a face or typed text can never be the value, even on a value step', () => {
  for (const typed of ['(๑•̀ㅂ•́)و✧', 'my private text 123', 'ʕ•ᴥ•ʔ', 'x'.repeat(41), '', null, undefined, 42]) {
    for (const step of ['mood', 'preset', 'part']) {
      const p = KAO.stepPayload(step, typed);
      eq(p.kaomoji_value, undefined, `${step} with ${JSON.stringify(typed)}`);
      if (typed && JSON.stringify(p).includes(String(typed))) throw new Error('leaked ' + typed);
    }
  }
});
t('kaomoji_generator_step: an unknown step is not sent at all', () => eq(KAO.stepPayload('typed_face', 'x'), null));
t('kaomoji_generator_step: a preset id is its label as an id, or its index', () => {
  eq(KAO.presetId({ label: 'Happy' }, 0), 'happy', 'label slug');
  eq(KAO.presetId({ label: 'Wink Wink!' }, 3), 'wink_wink', 'punctuation folded');
  eq(KAO.presetId({ label: '笑顔' }, 7), 'preset_7', 'a non-Latin label falls back to the index');
});

// ── library_nav: Related cards and section pointers on library pages ─────
//
// The listener is DOM-bound, so the clicks below run the shipped initializers
// against a stub document: a link is a stub that answers matches()/closest()
// for the exact selectors it is given, with its path parsed by URL so a query
// or fragment in the href is really there to leak.

const ORIGIN = 'https://ultratextgen.com';
function stubLink(href, selectors, parent, text) {
  const u = new URL(href, ORIGIN);
  const hit = (sel) => sel.split(',').some((s) => selectors.includes(s.trim()));
  return {
    origin: u.origin, pathname: u.pathname, textContent: text || '',
    parentElement: parent || { matches: () => false },
    getAttribute: (k) => (k === 'href' ? href : null),
    matches: hit,
    closest: (sel) => (hit(sel) ? 'self' : null),
  };
}
// Run every nav initializer header.js has on `pathname`, click `link`, and
// return the dataLayer rows. A missing initializer is skipped, so the same
// harness reads the code before and after a listener is added.
function navClick(pathname, link) {
  const win = { location: { pathname, origin: ORIGIN }, dataLayer: [] };
  const handlers = [];
  const doc = { addEventListener: (type, fn) => { if (type === 'click') handlers.push(fn); } };
  const src = slice('  function trackPrintableEvent(name, params) {', '  /* "ultratextgen.com/printables/name-tracing"')
    + slice('  var PRINTABLE_NAV_SELECTOR', '  function initializeKaomojiMoodIndexTracking()');
  new Function('window', 'document', `${src}
    initializePrintableNavTracking();
    if (typeof initializeLibraryNavTracking === 'function') initializeLibraryNavTracking();`)(win, doc);
  const target = { closest: (sel) => (link.closest(sel) ? link : null) };
  handlers.forEach((h) => h({ target }));
  // An undefined value is still a key GTM sees, so it is serialised, not dropped.
  return win.dataLayer.map((r) => JSON.stringify(r, (k, v) => (v === undefined ? '<undefined>' : v)));
}
const libNav = () => new Function(
  `${slice('  /* @library-nav:begin */', '  /* @library-nav:end */')}\nreturn { LIBRARY_PATH_RE, libraryNavKind, libraryNavPayload };`
)();
const RELATED_PRINTABLE = ['.related-page-card a[href]', '.related-page-card a', 'a[href]'];
const COMPARE_CARD = ['a.compare-card', 'a[href]'];
const lastPara = { matches: (sel) => sel === 'section > p.u-secondary-tight:last-child' };

t('printable_nav: a related card on a printables page pushes exactly the same row as before', () => {
  eq(JSON.stringify(navClick('/printables/name-tracing/', stubLink('/printables/monogram-maker/', RELATED_PRINTABLE))),
    JSON.stringify(['{"event":"printable_nav","printable_page":"name-tracing","printable_nav_kind":"related_card","printable_nav_href":"/printables/monogram-maker/"}']));
});
t('printable_nav: a carry link still drops the typed name, and nothing else is pushed', () => {
  eq(JSON.stringify(navClick('/printables/name-tracing/', stubLink('/printables/bubble-letters/?name=Ava', ['a.pt-carry-link[href]', '.pt-carry-link', 'a[href]']))),
    JSON.stringify(['{"event":"printable_nav","printable_page":"name-tracing","printable_nav_kind":"name_carry","printable_nav_href":"/printables/bubble-letters/"}']));
});
t('a compare card on a printables page pushes nothing, as before', () => {
  eq(navClick('/id/printables/kristik-huruf/', stubLink('/id/printables/', COMPARE_CARD)).length, 0);
});
t('library_nav: a Related card on a library page pushes one row with the path only', () => {
  eq(JSON.stringify(navClick('/library/angry-emoji/', stubLink('/library/annoyed-emoji/?q=typed#top', COMPARE_CARD))),
    JSON.stringify(['{"event":"library_nav","library_nav_kind":"related_card","library_nav_href":"/library/annoyed-emoji/"}']));
});
t('library_nav: a section pointer is the arrow link in a section\'s last paragraph', () => {
  eq(JSON.stringify(navClick('/zh-tw/library/kaomoji/', stubLink('/zh-tw/library/sad-kaomoji/', ['a[href]'], lastPara, '查看全部傷心顏文字 →'))),
    JSON.stringify(['{"event":"library_nav","library_nav_kind":"section_pointer","library_nav_href":"/zh-tw/library/sad-kaomoji/"}']));
});
t('library_nav: an intro prose link, or a last-paragraph link with no arrow, is not a pointer', () => {
  const N = libNav();
  eq(N.libraryNavKind(stubLink('/library/x/', ['a[href]'], { matches: () => false }, 'See every x →')), null, 'intro paragraph');
  eq(N.libraryNavKind(stubLink('/library/x/', ['a[href]'], lastPara, 'Dirham-Zeichen')), null, 'prose link in the last paragraph');
  eq(navClick('/library/angry-emoji/', stubLink('/library/x/', ['a[href]'], lastPara, 'Dirham-Zeichen')).length, 0, 'no row');
});
t('library_nav: an off-site or same-page link records nothing', () => {
  eq(navClick('/library/angry-emoji/', stubLink('https://example.com/library/x/', COMPARE_CARD)).length, 0, 'off-site');
  eq(navClick('/library/angry-emoji/', stubLink('#related', COMPARE_CARD)).length, 0, 'fragment');
});
t('library_nav listens on library pages in every locale and nowhere else', () => {
  const { LIBRARY_PATH_RE } = libNav();
  ['/library/', '/library/angry-emoji/', '/de/library/herz-symbole/', '/zh-tw/library/kaomoji/']
    .forEach((p) => eq(LIBRARY_PATH_RE.test(p), true, p));
  ['/printables/name-tracing/', '/symbol/heart-symbol/', '/id/printables/kristik-huruf/', '/', '/usecase/library-x/']
    .forEach((p) => eq(LIBRARY_PATH_RE.test(p), false, p));
});
t('library_nav: the payload carries every key, and a path is capped', () => {
  const { libraryNavPayload } = libNav();
  const p = libraryNavPayload('related_card', '/library/' + 'x'.repeat(300));
  eq(Object.keys(p).join(','), 'event,library_nav_kind,library_nav_href', 'keys');
  eq(p.library_nav_href.length, 200, 'capped');
});

// ── utg:action: the success signal behind the return module ──────────────
//
// trackCopy, trackOutputDownload and trackPrintable each dispatch one
// utg:action on document, AFTER their own dataLayer row. The @copy-identity
// block and trackPrintable are sliced out of the live header.js and run in a
// vm context whose document records every dispatch, together with how many
// rows the dataLayer held at that moment, so the order is read from the
// shipped code rather than assumed.

const vm = require('vm');
const COPY_BLOCK = slice('/* @copy-identity:begin */', '/* @copy-identity:end */');
const PRINTABLE_SRC = slice('  function trackPrintable(action, sheet) {', '  function trackPrintableEvent(name, params) {');
// An undefined value is still a key GTM sees, so it is serialised, not dropped.
const rowJson = (r) => JSON.stringify(r, (k, v) => (v === undefined ? '<undefined>' : v));

function actionHarness(opts) {
  const o = opts || {};
  const events = [];
  const win = { dataLayer: [], location: { pathname: o.pathname || '/printables/name-tracing/' } };
  const sandbox = { window: win };
  if (!o.noDocument) {
    sandbox.document = {
      dispatchEvent(e) {
        if (o.throwOnDispatch) throw new Error('a listener threw');
        events.push({ type: e.type, detail: e.detail, rowsAtDispatch: win.dataLayer.length });
        return true;
      }
    };
  }
  if (!o.noCustomEvent) {
    sandbox.CustomEvent = function CustomEvent(type, init) { this.type = type; this.detail = init ? init.detail : undefined; };
  }
  const api = vm.runInNewContext(
    `(function () { 'use strict';\n${COPY_BLOCK}\n${PRINTABLE_SRC}\nreturn { emitAction, trackCopy, trackOutputDownload, trackPrintable, copyPayload, downloadPayload }; })()`,
    sandbox, { filename: 'header.js#utg-action' });
  return { api, events, win };
}
const detailJson = (ev) => JSON.stringify(ev && ev.detail);

t('utg:action: emitAction is declared once, inside the @copy-identity block', () => {
  eq(/\n  function emitAction\(detail\) \{/.test(COPY_BLOCK), true, 'declared in the block:');
  eq(SRC.split('function emitAction(').length - 1, 1, 'declarations in header.js:');
  eq(typeof CI.copyPayload, 'function', 'the shared engine still evaluates the block in an empty context:');
});
t('utg:action: evaluating the block dispatches nothing and pushes nothing', () => {
  const { events, win } = actionHarness();
  eq(events.length, 0, 'dispatches at evaluation:');
  eq(win.dataLayer.length, 0, 'rows at evaluation:');
});
t('utg:action: a copy dispatches one action carrying the method only, after its row', () => {
  const { api, events, win } = actionHarness();
  api.trackCopy('button', 'hello');
  eq(win.dataLayer.length, 1, 'rows:');
  eq(events.length, 1, 'dispatches:');
  eq(events[0].type, 'utg:action', 'event type:');
  eq(detailJson(events[0]), JSON.stringify({ action: 'copy', method: 'button' }), 'detail:');
  eq(detailJson(events[0]).includes('hello'), false, 'the copied text is in the detail:');
  eq(events[0].rowsAtDispatch, 1, 'rows already pushed when it dispatched:');
});
t('utg:action: the copy row is byte for byte what it was', () => {
  const { api, win } = actionHarness();
  api.trackCopy('button', 'Luna', { style_name: 'Ultra Bold' });
  eq(rowJson(win.dataLayer[0]), rowJson({
    event: 'copy_text', copy_method: 'button', copy_item: undefined, copy_item_group: 'Basic Latin',
    copy_look: undefined, style_name: 'Ultra Bold', label: undefined, copy_collection: undefined,
    copy_item_count: undefined, copy_has_pair: undefined, template_id: undefined
  }), 'row:');
  eq(rowJson(win.dataLayer[0]), rowJson(CI.copyPayload('button', 'Luna', { style_name: 'Ultra Bold' })), 'row vs the pure builder:');
});
t('utg:action: a catalogue copy sends its method, never the glyph, and keeps copy_item in the row', () => {
  const { api, events, win } = actionHarness();
  api.trackCopy('symbol_tile', '★');
  eq(detailJson(events[0]), JSON.stringify({ action: 'copy', method: 'symbol_tile' }), 'detail:');
  eq(detailJson(events[0]).includes('★'), false, 'the glyph is in the detail:');
  eq(win.dataLayer[0].copy_item, '★', 'the row still carries copy_item:');
});
t('utg:action: a copy\'s extra keys never reach the signal; a missing method is ""', () => {
  const { api, events } = actionHarness();
  api.trackCopy('button', 'Luna', { style_name: 'Ultra Bold', label: 'Luna', template_id: 't1' });
  eq(Object.keys(events[0].detail).sort().join(','), 'action,method', 'keys:');
  api.trackCopy(undefined, 'x');
  eq(events[1].detail.method, '', 'missing method:');
});
t('utg:action: an output download dispatches its surface and format, after its row', () => {
  const { api, events, win } = actionHarness();
  api.trackOutputDownload('image_to_ascii', 'txt');
  eq(rowJson(win.dataLayer[0]), rowJson({ event: 'output_download', download_surface: 'image_to_ascii', download_format: 'txt' }), 'row:');
  eq(events.length, 1, 'dispatches:');
  eq(detailJson(events[0]), JSON.stringify({ action: 'download', surface: 'image_to_ascii', format: 'txt' }), 'detail:');
  eq(events[0].rowsAtDispatch, 1, 'rows already pushed when it dispatched:');
  api.trackOutputDownload();
  eq(rowJson(win.dataLayer[1]), rowJson({ event: 'output_download', download_surface: undefined, download_format: undefined }), 'an empty call still clears both keys:');
  eq(detailJson(events[1]), JSON.stringify({ action: 'download', surface: '', format: '' }), 'and signals empty strings:');
});
t('utg:action: a printable PNG and PDF are downloads, print is an intent, each after its row', () => {
  const { api, events, win } = actionHarness({ pathname: '/printables/name-tracing/' });
  api.trackPrintable('download_png', 'name_worksheet');
  api.trackPrintable('download_pdf', 'name_worksheet');
  api.trackPrintable('print', 'sheet');
  eq(rowJson(win.dataLayer[0]), rowJson({ event: 'printable_output', printable_action: 'download_png', printable_sheet: 'name_worksheet', printable_page: 'name-tracing' }), 'png row:');
  eq(rowJson(win.dataLayer[2]), rowJson({ event: 'printable_output', printable_action: 'print', printable_sheet: 'sheet', printable_page: 'name-tracing' }), 'print row:');
  eq(events.length, 3, 'dispatches:');
  eq(detailJson(events[0]), JSON.stringify({ action: 'download', surface: 'printable', format: 'png' }), 'png:');
  eq(detailJson(events[1]), JSON.stringify({ action: 'download', surface: 'printable', format: 'pdf' }), 'pdf:');
  eq(detailJson(events[2]), JSON.stringify({ action: 'print', surface: 'printable', intent: true }), 'print:');
  eq(events.map((e) => e.rowsAtDispatch).join(','), '1,2,3', 'each after its own row:');
});
t('utg:action: every other printable step pushes its row and dispatches nothing', () => {
  const { api, events, win } = actionHarness();
  const steps = ['pdf_saved', 'print_dialog_closed', 'pdf_dialog_closed', 'download_svg', 'share', 'PRINT', '', undefined];
  steps.forEach((s) => api.trackPrintable(s, 'sheet'));
  eq(win.dataLayer.length, steps.length, 'rows:');
  eq(events.length, 0, 'dispatches:');
});
t('utg:action: without CustomEvent or document the rows still land and nothing throws', () => {
  for (const opts of [{ noCustomEvent: true }, { noDocument: true }]) {
    const { api, events, win } = actionHarness(opts);
    api.trackCopy('button', 'x');
    api.trackOutputDownload('kana_chart', 'png');
    api.trackPrintable('print', 'sheet');
    eq(win.dataLayer.length, 3, JSON.stringify(opts) + ' rows:');
    eq(events.length, 0, JSON.stringify(opts) + ' dispatches:');
  }
});
t('utg:action: a dispatch that throws never reaches the caller and never costs the row', () => {
  const { api, win } = actionHarness({ throwOnDispatch: true });
  api.trackCopy('button', 'x');
  api.trackOutputDownload('kana_chart', 'pdf');
  api.trackPrintable('download_png', 'sheet');
  eq(win.dataLayer.length, 3, 'rows:');
});

// ── the return loader ────────────────────────────────────────────────────
//
// initializeReturnLoader() runs last at boot, outside every range the other
// harnesses slice. It is sliced by its own markers and run against a stub
// document and window, with the load event, the idle callback and the timer
// fired by hand.
//
// The loader ships switched on (RETURN_LOADER_ON); loaderHarness() still forces
// it on through the test hook, window.__UTG_RETURN_TEST__, the way the browser
// test does. forced:false leaves the hook unset, as on a visitor's page; src
// runs another copy of the block. loaderSrcWith(on) is that copy with the
// switch set either way, so only 'switch off and no hook' reads the value the
// switch ships with, and every other test holds whichever way it ships.

const LOADER_SRC = slice('  /* @return-loader:begin */', '  /* @return-loader:end */');
// The declaration, alone on its line, the form scripts/return-browser.test.js
// parses too.
const LOADER_SWITCH_RE = /^ {2}const RETURN_LOADER_ON = (true|false);$/gm;
function loaderSrcWith(on) {
  const found = LOADER_SRC.match(LOADER_SWITCH_RE) || [];
  if (found.length !== 1) throw new Error(`RETURN_LOADER_ON must be declared once, alone on its line; found ${found.length}`);
  return LOADER_SRC.replace(LOADER_SWITCH_RE, `  const RETURN_LOADER_ON = ${on};`);
}

function loaderHarness(opts) {
  const o = opts || {};
  const docListeners = {};
  const winListeners = [];
  const appended = [];
  const idle = [];
  const timers = [];
  const ns = {};
  const notFound = () => (typeof o.notFound === 'function' ? o.notFound() : !!o.notFound);
  const doc = {
    readyState: o.readyState || 'interactive',
    body: { classList: { contains: (c) => (o.bodyClasses || []).indexOf(c) !== -1 } },
    head: { appendChild(el) { appended.push(el); return el; } },
    createElement(tag) { return { tagName: String(tag).toUpperCase(), src: '', async: false, onerror: null }; },
    querySelector(sel) { return sel === 'main.notfound-page' && notFound() ? {} : null; },
    addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
    dispatchEvent(e) { (docListeners[e.type] || []).forEach((fn) => fn(e)); return true; }
  };
  const win = { addEventListener(type, fn, options) { winListeners.push({ type, fn, options }); } };
  if (o.top === 'throws') Object.defineProperty(win, 'top', { get() { throw new Error('SecurityError'); } });
  else win.top = o.top === 'other' ? {} : win;
  if (!o.noIdle) win.requestIdleCallback = (fn, options) => { idle.push({ fn, options }); return idle.length; };
  if (o.forced !== false) win.__UTG_RETURN_TEST__ = {};
  const sandbox = {
    window: win, document: doc, ns,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init ? init.detail : undefined; }
  };
  const init = vm.runInNewContext(`(function () { 'use strict';\n${o.src || LOADER_SRC}\nreturn initializeReturnLoader; })()`,
    sandbox, { filename: 'header.js#return-loader' });
  return {
    init, ns, appended, idle, timers, docListeners, winListeners,
    fire: (type, detail) => (docListeners[type] || []).forEach((fn) => fn({ type, detail })),
    load: () => winListeners.filter((l) => l.type === 'load').forEach((l) => l.fn()),
    runIdle: () => { idle.splice(0).forEach((c) => c.fn()); timers.splice(0).forEach((c) => c.fn()); },
    sandbox
  };
}
const nothingHappened = (h, what) => {
  eq(h.ns.returnBuffer, undefined, what + ' buffer:');
  eq(Object.keys(h.docListeners).length, 0, what + ' document listeners:');
  eq(h.winListeners.length + h.idle.length + h.timers.length, 0, what + ' scheduled work:');
  h.load(); h.runIdle();
  eq(h.appended.length, 0, what + ' scripts injected:');
  eq(Object.keys(h.ns).join(), '', what + ' namespace keys:');
};

t('return loader: sits outside every range another harness slices', () => {
  const ranges = [NAV_SRC, FN_SRC, COPY_BLOCK, PRINTABLE_SRC, BROWSE_SRC,
    slice('  function printableNavKind(link) {', '  function initializePrintableNavTracking()'),
    slice('  const PRINTABLES_PATH_RE = ', '  function initializePrintableNavTracking()'),
    slice('  function trackPrintableEvent(name, params) {', '  /* "ultratextgen.com/printables/name-tracing"'),
    slice('  var PRINTABLE_NAV_SELECTOR', '  function initializeKaomojiMoodIndexTracking()'),
    slice('  /* @library-nav:begin */', '  /* @library-nav:end */')];
  ranges.forEach((r, i) => {
    for (const word of ['initializeReturnLoader', 'returnBuffer', 'return-config', 'RETURN_LOADER_ON', '__UTG_RETURN_TEST__']) {
      if (r.includes(word)) throw new Error(`sliced range ${i} contains ${word}`);
    }
  });
  const at = SRC.indexOf('  /* @return-loader:begin */');
  eq(at > SRC.indexOf('  function initializeKaomojiMoodIndexTracking()') && at < SRC.lastIndexOf('  if (document.body) {'), true,
    'between the last initializer and the boot block:');
});
t('return loader: is called last in both boot branches', () => {
  const boot = SRC.slice(SRC.lastIndexOf('  if (document.body) {'));
  const parts = boot.split('} else {');
  eq(parts.length, 2, 'two branches:');
  const calls = (s) => (s.match(/initialize[A-Za-z]+\(\);/g) || []);
  eq(calls(parts[0]).slice(-1)[0], 'initializeReturnLoader();', 'body branch, last call:');
  eq(calls(parts[1]).slice(-1)[0], 'initializeReturnLoader();', 'DOMContentLoaded branch, last call:');
  eq(calls(parts[0]).join(' '), calls(parts[1]).join(' '), 'same sequence in both:');
});
t('return loader: as shipped, a visitor with no hook gets one config request after load and idle', () => {
  // The one test in this file that reads the shipped value of the switch.
  eq((LOADER_SRC.match(LOADER_SWITCH_RE) || []).join(), '  const RETURN_LOADER_ON = true;', 'the shipped switch:');
  const h = loaderHarness({ forced: false, readyState: 'interactive' });
  h.init(); h.init();
  eq(h.appended.length, 0, 'nothing before load:');
  h.load(); h.runIdle();
  eq(h.appended.length, 1, 'one script:');
  eq(h.appended[0].src, '/js/return/return-config.js', 'the config file:');
});
t('return loader: switch off and no hook: nothing happens', () => {
  // The rollback: no buffer, no listener, no idle work, no request, no element
  // and no namespace key.
  for (const readyState of ['interactive', 'complete']) {
    const h = loaderHarness({ forced: false, readyState, src: loaderSrcWith(false) });
    h.init(); h.init();
    h.fire('utg:action', { action: 'copy', method: 'button' });
    nothingHappened(h, `switch off, no hook, ${readyState}:`);
  }
});
t('return loader: forced only by the hook return-config.js honours, a plain object read safely', () => {
  // The two files read one hook, so they must agree on what counts as one:
  // the loader runs exactly when return-config.js would honour the hook
  // (it then sets UltraTextGen.returnTest; with no config in the hook it
  // stays switched off and touches nothing else). The loader is judged with
  // its switch off whatever ships, so this check outlives activation.
  const configSrc = fs.readFileSync(path.join(__dirname, 'js', 'return', 'return-config.js'), 'utf8');
  const configHonours = (define) => {
    const w = {};
    w.window = w;
    define(w);
    vm.runInNewContext(configSrc, w, { filename: 'js/return/return-config.js' });
    return !!(w.UltraTextGen && w.UltraTextGen.returnTest);
  };
  const loaderRuns = (define) => {
    const h = loaderHarness({ forced: false, src: loaderSrcWith(false) });
    define(h.sandbox.window);
    h.init();
    return h;
  };
  const cases = [
    ['a plain object', {}, true],
    ['an object with settings', { config: { enabled: false }, arm: 'inline' }, true],
    ['an object with no prototype', Object.create(null), true],
    ['an array', [], false],
    ['null', null, false],
    ['a string', 'on', false],
    ['a number', 1, false],
    ['true', true, false],
    ['a function', function () { return {}; }, false],
    ['a Date', new Date(0), true],
    ['a boxed string', Object('on'), true]
  ];
  for (const [what, value, want] of cases) {
    const define = (w) => { w.__UTG_RETURN_TEST__ = value; };
    eq(Array.isArray(loaderRuns(define).ns.returnBuffer), want, `${what}, the loader runs:`);
    eq(configHonours(define), want, `${what}, return-config.js honours it:`);
  }
  // The same built-ins made in the page's own realm, as a browser page makes
  // them: a check such as `hook instanceof Date` only sees its own realm's Date.
  for (const [what, expr] of [['a Date', 'new Date(0)'], ['a boxed string', "Object('on')"]]) {
    const h = loaderHarness({ forced: false, src: loaderSrcWith(false) });
    h.sandbox.window.__UTG_RETURN_TEST__ = vm.runInContext(expr, h.sandbox);
    h.init();
    eq(Array.isArray(h.ns.returnBuffer), true, `${what} made in the page, the loader runs:`);
    const w = vm.createContext({});
    w.window = w;
    w.__UTG_RETURN_TEST__ = vm.runInContext(expr, w);
    vm.runInContext(configSrc, w, { filename: 'js/return/return-config.js' });
    eq(!!(w.UltraTextGen && w.UltraTextGen.returnTest), true, `${what} made in the page, return-config.js honours it:`);
  }
  const throwing = (w) => Object.defineProperty(w, '__UTG_RETURN_TEST__', { get() { throw new Error('SecurityError'); } });
  nothingHappened(loaderRuns(throwing), 'a hook whose read throws:');
  eq(configHonours(throwing), false, 'a hook whose read throws, return-config.js honours it:');
});
t('return loader: activation flips one constant; on, with no hook, it runs', () => {
  const h = loaderHarness({ forced: false, src: loaderSrcWith(true) });
  h.init();
  eq(Array.isArray(h.ns.returnBuffer), true, 'a buffer:');
  eq(Object.keys(h.docListeners).sort().join(), 'utg:action,utg:savedchange', 'document listeners:');
  h.load(); h.runIdle();
  eq(h.appended.length, 1, 'scripts after load and idle:');
  eq(h.appended[0].src, '/js/return/return-config.js', 'src:');
});
t('return loader: nothing is requested before the load event', () => {
  const h = loaderHarness();
  h.init();
  eq(Array.isArray(h.ns.returnBuffer) && h.ns.returnBuffer.length === 0, true, 'an empty buffer exists:');
  eq(h.appended.length + h.idle.length + h.timers.length, 0, 'work before load:');
  const loads = h.winListeners.filter((l) => l.type === 'load');
  eq(loads.length, 1, 'one load listener:');
  eq(loads[0].options && loads[0].options.once, true, 'registered once:');
  eq(h.ns.returnConfigRequested, undefined, 'requested flag:');
});
t('return loader: after load and an idle moment, exactly one config script', () => {
  const h = loaderHarness();
  h.init();
  h.load();
  eq(h.idle.length, 1, 'idle callbacks requested:');
  eq(h.idle[0].options && h.idle[0].options.timeout, 3000, 'idle timeout:');
  eq(h.appended.length, 0, 'scripts before the idle moment:');
  h.runIdle();
  eq(h.appended.length, 1, 'scripts after it:');
  eq(h.appended[0].tagName, 'SCRIPT', 'tag:');
  eq(h.appended[0].src, '/js/return/return-config.js', 'src:');
  eq(h.appended[0].async, true, 'async:');
  eq(h.ns.returnConfigRequested, true, 'requested flag:');
  h.load(); h.runIdle(); h.init(); h.load(); h.runIdle();
  eq(h.appended.length, 1, 'scripts after a second load, idle and init:');
});
t('return loader: a page already loaded schedules at once; no idle API waits 1.5 s', () => {
  const done = loaderHarness({ readyState: 'complete' });
  done.init();
  eq(done.winListeners.length, 0, 'load listeners on a complete page:');
  eq(done.idle.length, 1, 'idle callbacks:');
  done.runIdle();
  eq(done.appended.length, 1, 'scripts:');
  const old = loaderHarness({ noIdle: true });
  old.init();
  old.load();
  eq(old.timers.length, 1, 'timers:');
  eq(old.timers[0].ms, 1500, 'timer delay:');
  old.runIdle();
  eq(old.appended.length, 1, 'scripts:');
});
t('return loader: a failed load clears the flag and is not retried by itself', () => {
  const h = loaderHarness();
  h.init(); h.load(); h.runIdle();
  h.appended[0].onerror();
  eq(h.ns.returnConfigRequested, false, 'flag after onerror:');
  eq(h.appended.length + h.idle.length + h.timers.length, 1, 'nothing new scheduled or injected:');
});
t('return loader: runs once however often it is called', () => {
  const h = loaderHarness();
  h.init(); h.init();
  eq(h.docListeners['utg:action'].length, 1, 'utg:action listeners:');
  eq(h.docListeners['utg:savedchange'].length, 1, 'utg:savedchange listeners:');
  eq(h.winListeners.length, 1, 'load listeners:');
});
t('return loader: nothing at all on the 404 page, an embed widget or a framed page', () => {
  const cases = {
    '404': { notFound: true },
    'embed widget': { bodyClasses: ['embed-widget-body'] },
    framed: { top: 'other' },
    'framed, parent unreadable': { top: 'throws' }
  };
  for (const [what, opts] of Object.entries(cases)) {
    const h = loaderHarness(opts);
    h.init();
    nothingHappened(h, what);
  }
});
t('return loader: a 404 that only appears after parsing still loads nothing', () => {
  let parsed = false;
  const h = loaderHarness({ notFound: () => parsed });
  h.init();
  parsed = true;
  h.load(); h.runIdle();
  eq(h.appended.length, 0, 'scripts:');
});
t('return loader: the buffer keeps the newest 20 entries', () => {
  const h = loaderHarness();
  h.init();
  for (let i = 0; i < 25; i++) h.fire('utg:action', { action: 'copy', method: 'm' + i });
  const buf = h.ns.returnBuffer;
  eq(buf.length, 20, 'length:');
  eq(buf[0].d.method, 'm5', 'oldest kept:');
  eq(buf[19].d.method, 'm24', 'newest:');
  eq(buf.every((e) => e.type === 'action' && typeof e.t === 'number' && Math.abs(Date.now() - e.t) < 60000), true, 'type and timestamp:');
});
t('return loader: a buffered entry keeps fixed vocabulary only', () => {
  const h = loaderHarness();
  h.init();
  h.fire('utg:action', { action: 'copy', method: 'button', text: 'Luna Maria', url: 'https://ultratextgen.com/?q=Luna', intent: false, extra: { a: 1 } });
  h.fire('utg:action', { action: 'share', method: 'pinterest', destination: 'pinterest', intent: true });
  h.fire('utg:savedchange', { count: 3, evicted: [{ type: 'symbol', value: '★', label: 'Black Star' }], op: 'save', itemType: 'symbol' });
  h.fire('utg:savedchange', { count: 0, evicted: [], op: 'clear', itemType: undefined });
  h.fire('utg:action', null);
  h.fire('utg:action', 'copy');
  const buf = h.ns.returnBuffer;
  eq(buf.length, 4, 'a detail that is not an object is not buffered:');
  eq(JSON.stringify(buf[0].d), JSON.stringify({ action: 'copy', method: 'button', intent: false }), 'action:');
  eq(JSON.stringify(buf[1].d), JSON.stringify({ action: 'share', method: 'pinterest', destination: 'pinterest', intent: true }), 'share:');
  eq(JSON.stringify(buf[2]), JSON.stringify({ type: 'saved', d: { op: 'save', itemType: 'symbol', count: 3 }, t: buf[2].t }), 'saved:');
  eq(JSON.stringify(buf[3].d), JSON.stringify({ op: 'clear', count: 0 }), 'clear:');
  eq(/Luna|q=|Black Star|★/.test(JSON.stringify(buf)), false, 'text, a URL or a record in the buffer:');
});
t('return loader: a copy made before the module loads waits in the buffer as {type, d, t}', () => {
  // The real writer and the real loader in one context, one stub document.
  const h = loaderHarness();
  const w = h.sandbox.window;
  w.dataLayer = [];
  w.location = { pathname: '/' };
  const writers = vm.runInNewContext(`(function () { 'use strict';\n${COPY_BLOCK}\nreturn { trackCopy, trackOutputDownload }; })()`,
    h.sandbox, { filename: 'header.js#copy-identity' });
  h.init();
  writers.trackCopy('symbol_tile', '★');
  writers.trackOutputDownload('kana_chart', 'pdf');
  const buf = h.ns.returnBuffer;
  eq(buf.length, 2, 'entries:');
  eq(JSON.stringify(buf.map((e) => ({ type: e.type, d: e.d }))), JSON.stringify([
    { type: 'action', d: { action: 'copy', method: 'symbol_tile' } },
    { type: 'action', d: { action: 'download', surface: 'kana_chart', format: 'pdf' } }
  ]), 'entries:');
  eq(w.dataLayer.length, 2, 'rows:');
});

console.log('header.js — CTA click tracking + copy_text item identity + browse events + kaomoji steps + library nav\n');
LINES.forEach((l) => console.log(l));
console.log(`\n${PASS} passed, ${FAIL} failed`);
// A run that asserted nothing proves nothing: it is a failure, never a pass.
if (!PASS) console.log('no assertion ran: the slices or the harness are broken');

process.exit(FAIL || !PASS ? 1 : 0);
