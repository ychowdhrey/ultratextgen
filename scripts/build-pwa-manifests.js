#!/usr/bin/env node
/*
 * build-pwa-manifests.js: write the web app manifests, one per return locale.
 *
 *   node scripts/build-pwa-manifests.js --write   # write manifests/<code>.webmanifest
 *   node scripts/build-pwa-manifests.js --check   # 0 in sync, 1 drift, 2 an input is missing
 *   node scripts/build-pwa-manifests.js           # dry run: say what --write would change
 *   --root <dir> runs any mode against another checkout (used to test this script).
 *
 * Inputs
 *   js/return/return-config.js  its `locales: [...]` list, the locales the return
 *                               module serves. There is no fallback list: without
 *                               this file every mode exits 2.
 *   locales/<code>.json         ui.returnCta.appDescription, the manifest's
 *                               description. English is EN_DESCRIPTION below.
 *   <code>/index.html           the start page (index.html for en): its <html lang>
 *                               and dir become the manifest's lang and dir.
 *
 * Output
 *   manifests/<code>.webmanifest for en and for every listed locale. Each one
 *   declares "id": "/" (one app per origin, whichever page installed it) and a
 *   start_url on its own homepage with utm_source=pwa&utm_medium=app&
 *   utm_campaign=home_screen, so a launch from the Home Screen or an app window
 *   arrives as its own session source with no tag change. That matters on iOS
 *   26 and later, where a Home Screen web app keeps storage apart from Safari
 *   and nothing the browser stored can follow the visitor into the app.
 *   The directory sits at the site root on purpose: Pages negotiates same-named
 *   files across locale directories, so a manifest must never live under one.
 *   _headers serves /manifests/* as application/manifest+json.
 *
 * --write skips a listed locale whose file has no description yet and says
 * so (exit 0), and removes a manifest no listed locale produces. --check is
 * strict, because the return module links /manifests/<code>.webmanifest for
 * every listed locale: a listed locale without its description or its
 * manifest file exits 2, and a manifest that differs from a fresh render
 * (a hand edit), a manifest no listed locale produces, or a config whose
 * pwa.manifestDir is not /manifests/ exits 1. In every mode a missing or
 * unreadable input, the config included, exits 2 and nothing is written or
 * removed.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG_FILE = 'js/return/return-config.js';
const OUT_DIR = 'manifests';
const MANIFEST_URL_DIR = '/manifests/';

const EN_DESCRIPTION = 'Fancy fonts, symbols and text styles to copy and paste.';
const APP_NAME = 'UltraTextGen';
const BACKGROUND = '#F8F9FB'; // --bg-base (style.css :root)
const THEME = '#8b5cf6'; // --accent-purple (style.css :root)
const LAUNCH_QUERY = '?utm_source=pwa&utm_medium=app&utm_campaign=home_screen';
// Rendered by scripts/build-pwa-icons.js. Chrome needs a square "any" icon of
// at least 144px to install; 192 and 512 cover every launcher size.
const ICONS = [
  { src: '/assets/pwa/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/assets/pwa/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/assets/pwa/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
  { src: '/assets/pwa/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];
const CODE = /^[a-z]{2}(-[a-z]{2})?$/;
const DESCRIPTION_MAX = 300; // Chrome's install dialog truncates after about 324 characters
// Built from code points so this file stays plain ASCII.
const EM_DASH = String.fromCodePoint(0x2014);
const LINE_BREAKS = [String.fromCodePoint(0x2028), String.fromCodePoint(0x2029)];
const CONTROL = /[\x00-\x1f\x7f-\x9f]/;

function usage(message) {
  console.error(`build-pwa-manifests: ${message}\n` +
    'Usage: node scripts/build-pwa-manifests.js [--write | --check] [--root <dir>]');
  process.exit(2);
}

const args = process.argv.slice(2);
let mode = 'dry-run';
let rootArg = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--write' || args[i] === '--check') {
    if (mode !== 'dry-run') usage('pass either --write or --check, not both');
    mode = args[i].slice(2);
  } else if (args[i] === '--root') {
    if (i + 1 >= args.length) usage('--root needs a directory');
    rootArg = args[++i];
  } else usage(`unknown argument ${args[i]}`);
}
const ROOT = path.resolve(rootArg || path.join(__dirname, '..'));
if (!fs.existsSync(ROOT) || !fs.statSync(ROOT).isDirectory()) usage(`--root ${ROOT} is not a directory`);

const inputErrors = []; // exit 2: an input is missing or unusable
const drift = []; // exit 1: the output disagrees with its inputs

// The `locales: [...]` list of the return config, read as text: string
// literals only, exactly one list. A missing file or anything else is an
// unusable input: a stale list here would pass --check while the return
// module links manifests that do not exist.
function readLocaleList() {
  const file = path.join(ROOT, CONFIG_FILE);
  if (!fs.existsSync(file)) {
    inputErrors.push(`${CONFIG_FILE} does not exist, so there is no list of locales to build`);
    return null;
  }
  const text = fs.readFileSync(file, 'utf8');
  const lists = [...text.matchAll(/\blocales\s*:\s*\[([^\]]*)\]/g)];
  if (lists.length !== 1) {
    inputErrors.push(`${CONFIG_FILE}: expected exactly one "locales: [...]" list, found ${lists.length}`);
    return null;
  }
  const body = lists[0][1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const codes = [];
  for (const item of body.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^(["'])([^"']*)\1$/.exec(item);
    if (!m || !CODE.test(m[2])) {
      inputErrors.push(`${CONFIG_FILE}: cannot read the locales entry ${item}`);
      return null;
    }
    if (!codes.includes(m[2])) codes.push(m[2]);
  }
  if (!codes.length) {
    inputErrors.push(`${CONFIG_FILE}: the locales list is empty`);
    return null;
  }
  const dir = /\bmanifestDir\s*:\s*(["'])([^"']*)\1/.exec(text);
  if (dir && dir[2] !== MANIFEST_URL_DIR) {
    drift.push(`${CONFIG_FILE}: pwa.manifestDir is "${dir[2]}" but the manifests live at ${MANIFEST_URL_DIR}; change both together`);
  }
  return codes;
}

// lang and dir of the start page's <html> tag.
function startPage(code) {
  const rel = code === 'en' ? 'index.html' : `${code}/index.html`;
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) {
    inputErrors.push(`${rel} does not exist, so the ${code} manifest has no start page`);
    return null;
  }
  const tag = /<html\b[^>]*>/i.exec(fs.readFileSync(file, 'utf8'));
  if (!tag) {
    inputErrors.push(`${rel} has no <html> tag`);
    return null;
  }
  const attr = (name) => {
    const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag[0]);
    return m ? (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]) : null;
  };
  const lang = attr('lang');
  const dir = (attr('dir') || 'ltr').toLowerCase();
  if (!lang || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang) || lang.split('-')[0].toLowerCase() !== code.split('-')[0]) {
    inputErrors.push(`${rel}: <html lang="${lang}"> does not name the ${code} locale`);
    return null;
  }
  if (dir !== 'ltr' && dir !== 'rtl') {
    inputErrors.push(`${rel}: <html dir="${dir}"> is neither ltr nor rtl`);
    return null;
  }
  return { lang, dir };
}

// The description, null when it cannot be had. `skipped` collects listed
// locales whose locale file has no description yet.
function description(code, skipped) {
  if (code === 'en') return EN_DESCRIPTION;
  const rel = `locales/${code}.json`;
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) {
    inputErrors.push(`${rel} does not exist`);
    return null;
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    inputErrors.push(`${rel} is not valid JSON (${e.message})`);
    return null;
  }
  const value = data && data.ui && data.ui.returnCta ? data.ui.returnCta.appDescription : undefined;
  if (value === undefined) {
    skipped.push(code);
    return null;
  }
  const problem = typeof value !== 'string' ? 'is not a string'
    : !value.trim() ? 'is empty'
      : value.includes(EM_DASH) ? 'contains an em dash'
        : CONTROL.test(value) || LINE_BREAKS.some((c) => value.includes(c)) ? 'contains a control character'
          : Array.from(value.trim()).length > DESCRIPTION_MAX ? `is longer than ${DESCRIPTION_MAX} characters`
            : null;
  if (problem) {
    inputErrors.push(`${rel}: ui.returnCta.appDescription ${problem}`);
    return null;
  }
  return value.trim();
}

function render(code, page, desc) {
  const start = code === 'en' ? '/' : `/${code}/`;
  return JSON.stringify({
    id: '/',
    name: APP_NAME,
    short_name: APP_NAME,
    description: desc,
    lang: page.lang,
    dir: page.dir,
    start_url: start + LAUNCH_QUERY,
    scope: '/',
    display: 'standalone',
    background_color: BACKGROUND,
    theme_color: THEME,
    icons: ICONS,
  }, null, 2) + '\n';
}

function firstDifference(a, b) {
  const x = a.split('\n');
  const y = b.split('\n');
  const say = (line) => (line === undefined ? 'the end of the file' : JSON.stringify(line));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] !== y[i]) return `line ${i + 1}: expected ${say(y[i])}, found ${say(x[i])}`;
  }
  return 'byte difference';
}

function main() {
  const listed = readLocaleList();
  const skipped = [];
  const expected = new Map(); // file name -> text
  if (listed) {
    const codes = ['en'].concat(listed.filter((c) => c !== 'en'));
    for (const code of codes) {
      const page = startPage(code);
      const desc = description(code, skipped);
      if (page && desc) expected.set(`${code}.webmanifest`, render(code, page, desc));
    }
  }
  for (const icon of ICONS) {
    if (!fs.existsSync(path.join(ROOT, icon.src))) {
      inputErrors.push(`${icon.src.slice(1)} (a manifest icon) does not exist; run node scripts/build-pwa-icons.js --write`);
    }
  }

  const outDir = path.join(ROOT, OUT_DIR);
  const present = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter((f) => f.endsWith('.webmanifest')).sort() : [];
  const skippedFiles = new Set(skipped.map((c) => `${c}.webmanifest`));
  // A stray is judged only against a list that could be read: without one,
  // every manifest would look unlisted.
  const strays = listed ? present.filter((f) => !expected.has(f) && !skippedFiles.has(f)) : [];

  if (mode === 'check') {
    for (const code of skipped) {
      inputErrors.push(`locales/${code}.json has no ui.returnCta.appDescription, so ${OUT_DIR}/${code}.webmanifest cannot be built`);
    }
    for (const [name, text] of expected) {
      const file = path.join(outDir, name);
      if (!fs.existsSync(file)) {
        inputErrors.push(`${OUT_DIR}/${name} does not exist; run node scripts/build-pwa-manifests.js --write`);
        continue;
      }
      const found = fs.readFileSync(file, 'utf8');
      if (found !== text) {
        drift.push(`${OUT_DIR}/${name} differs from a fresh render (${firstDifference(found, text)}); ` +
          'never hand-edit it: run node scripts/build-pwa-manifests.js --write');
      } else {
        console.log(`ok   ${OUT_DIR}/${name}`);
      }
    }
    for (const f of strays) drift.push(`${OUT_DIR}/${f} is not produced by any listed locale; delete it or list its locale`);
    // Findings go to stdout with the ok lines: the CI step keeps only stdout in
    // its log (`| tee`), and the gate runner shows stdout when there is any.
    for (const e of inputErrors) console.log(`MISSING ${e}`);
    for (const d of drift) console.log(`DRIFT ${d}`);
    if (inputErrors.length) {
      console.log(`build-pwa-manifests: UNKNOWN, ${inputErrors.length} input(s) missing or unusable.`);
      process.exit(2);
    }
    if (!expected.size) {
      console.log('build-pwa-manifests: UNKNOWN, nothing was checked.');
      process.exit(2);
    }
    if (drift.length) {
      console.log(`build-pwa-manifests: ${drift.length} manifest problem(s).`);
      process.exit(1);
    }
    console.log(`build-pwa-manifests: ${expected.size} manifest(s) match their inputs.`);
    return;
  }

  // --write and the dry run
  for (const e of inputErrors) console.error(`MISSING ${e}`);
  for (const d of drift) console.error(`DRIFT ${d}`);
  if (inputErrors.length) {
    console.error('build-pwa-manifests: nothing written; fix the inputs above first.');
    process.exit(2);
  }
  if (drift.length) {
    console.error('build-pwa-manifests: nothing written; the config and the output location disagree.');
    process.exit(1);
  }
  const write = mode === 'write';
  if (write) fs.mkdirSync(outDir, { recursive: true });
  for (const [name, text] of expected) {
    const file = path.join(outDir, name);
    const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text;
    if (same) { console.log(`unchanged ${OUT_DIR}/${name}`); continue; }
    if (write) fs.writeFileSync(file, text);
    console.log(`${write ? 'wrote' : 'would write'} ${OUT_DIR}/${name}`);
  }
  for (const f of strays) {
    if (write) fs.unlinkSync(path.join(outDir, f));
    console.log(`${write ? 'removed' : 'would remove'} ${OUT_DIR}/${f} (no listed locale produces it)`);
  }
  for (const code of skipped) {
    console.log(`note: skipped ${code}: locales/${code}.json has no ui.returnCta.appDescription yet (--check fails until it does)`);
  }
  if (!write) console.log('build-pwa-manifests: dry run; pass --write to write, --check to verify.');
}

main();
