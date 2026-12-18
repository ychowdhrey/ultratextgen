/* formula-mode-pages.js — which pages load renderer.js, which of them opt in
   to formula mode (window.UTG_FORMULA_MODE, the "Chemical formula" card in
   script.js), and the digest that proves every style renders on each of them
   exactly what it rendered before formula mode existed.

   One definition, shared by renderer.case.test.js (the gate) and
   scripts/build-formula-mode-snapshot.js (writes the fixture, or names the
   inputs that moved).

   renderer.js reads two things from a page: its <html lang> and its
   data-case-policy attribute. Pages are therefore grouped by that pair; each
   group's digest covers every registry style over the whole corpus, rendered
   with the group's formula flag as its pages declare it. */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { readLang, readPolicyAttr, trackedHtml } = require('./case-policy-pages');
const { ROOT, CORPUS } = require('./case-policy-harness');

const FIXTURE = path.join(ROOT, 'scripts/lib/fixtures/formula-mode-digests.json');
const RENDERER_RE = /<script\b[^>]*\bsrc=["']\/renderer\.js["']/;
const FLAG_RE = /window\.UTG_FORMULA_MODE\s*=\s*true\b/;

// The pages that opt in. A decision, not a discovery: a page added here, or a
// page that sets the flag without being listed, fails the test.
const FORMULA_PAGES = [
  'category/subscript/index.html',
  'category/superscript/index.html',
  // The locale siblings carry the same tool (functional parity, 2026-12-18).
  'de/hochgestellt/index.html',
  'de/tiefgestellt/index.html',
  'id/huruf-kecil-diatas/index.html',
  'ko/araecheomja-byeonhwan/index.html',
  'ko/wicheomja-byeonhwan/index.html',
];

// The case corpus plus what formula mode reads: formulas, ions, a word beside
// a formula, and the Unicode cases the renderer already pins.
const DIGEST_CORPUS = CORPUS.concat([
  'H2O', 'NaCl', 'C6H12O6', 'Ca2+', 'SO4 2-', 'SO4 2−', 'Fe3+', '(NH4)2SO4', 'NH4+', 'SO42-',
  'H2O(l)', '2H2 + O2 -> 2H2O', 'Water is H2O.', 'x2+1', '(1+2)=3', 'x-1', 'CO2', 'Hi',
  'café', 'x̄ b', 'Z̴̡a̵l̶g̷o̸', '1️⃣ #️⃣',
  'Go Ⓜ️ now', '豈塚', 'K Å Ω', 'hi \u{1F468}‍\u{1F469}‍\u{1F467}',
  '\u{1F1EE}\u{1F1E9}', 'Straße', 'ab\ncd',
]);

function sha(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// Every tracked page that loads renderer.js, with what the renderer reads
// from it and whether it sets the formula flag.
function listRendererPages(files) {
  const out = [];
  for (const rel of files || trackedHtml()) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    const html = fs.readFileSync(abs, 'utf8');
    if (!RENDERER_RE.test(html)) continue;
    out.push({ file: rel, lang: readLang(html), policy: readPolicyAttr(html), formula: FLAG_RE.test(html) });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

function envKey(page) {
  return `${page.lang || '(none)'}|${page.policy === null ? '(none)' : page.policy}`;
}

// Every style over the corpus, as a page in this group renders it, with the
// formula flag set or not. The flag is a getter, so every read of it by the
// renderer is counted (r.reads.flag) as well as each read of the page.
//
// `memo` (a Map, one per loaded renderer) skips re-rendering a style that read
// nothing from the page or the flag the first time: the renderer is
// deterministic, so a style that never looks at the page renders the same on
// every page. A style that did look is rendered again for each group.
function renderAll(r, page, formula, memo) {
  r.setPage(page.lang, page.policy);
  if (!('flag' in r.reads)) r.reads.flag = 0;
  Object.defineProperty(r.window, 'UTG_FORMULA_MODE', {
    configurable: true,
    get() { r.reads.flag += 1; return formula ? true : undefined; },
  });
  const out = {};
  try {
    for (const name of Object.keys(r.styles).sort()) {
      const seen = memo && memo.get(name);
      if (seen && !seen.readsPage) { out[name] = seen.output; continue; }
      const before = r.reads.page + r.reads.flag;
      out[name] = DIGEST_CORPUS.map((t) => r.api.renderAny(t, r.styles[name]));
      if (memo && !seen) memo.set(name, { output: out[name], readsPage: r.reads.page + r.reads.flag !== before });
    }
  } finally {
    delete r.window.UTG_FORMULA_MODE;
  }
  return out;
}

// One page per group stands for the group; the flag variants the group's
// pages declare are each rendered.
function environments(pages) {
  const envs = new Map();
  for (const p of pages) {
    const key = envKey(p);
    if (!envs.has(key)) envs.set(key, { key, page: p, flags: new Set(), pages: 0 });
    const env = envs.get(key);
    env.flags.add(p.formula);
    env.pages += 1;
  }
  return [...envs.values()].sort((a, b) => a.key.localeCompare(b.key));
}

module.exports = {
  FIXTURE, FORMULA_PAGES, DIGEST_CORPUS, RENDERER_RE, FLAG_RE,
  sha, listRendererPages, envKey, renderAll, environments,
};
