#!/usr/bin/env node
'use strict';

/*
 * return-browser.test.js: the return module (js/return/) in a real browser.
 *
 * js/return/returnCore.test.js and returnStrings.test.js run the module's
 * logic and strings in a vm. This file serves a checkout on a local port,
 * opens real pages in Chromium and asserts what a visitor and the dataLayer
 * see:
 *
 *   1  shipped off: header.js ships its loader switch off, and as a visitor
 *      gets it (no hook) a page, pilot or not, requests nothing under
 *      /js/return/ and gains no element, global, listener, idle callback,
 *      stored key or row; with the loader forced on and `enabled: false`
 *      (the rollback switch), return-config.js is the only file requested
 *      and the only element added, and nothing past it runs; nothing at all
 *      on the 404 page
 *   2  post-success sheet (Pixel 7, shipped timings): added after the copy's
 *      delay and after the minimum time on the page, never before; one
 *      return_offer; rows of exactly five keys; one Home Screen icon link,
 *      right after the manifest link; "Not now" closes it, stores the
 *      dismissal, and it stays away on reload and in a new tab
 *   2b typed text (generator pilot page): in no row, buffered entry, stored
 *      record or address; "Copy page link" copies the clean canonical address
 *   3  inline card: mounted below the fold without moving anything, counted
 *      only once it is on screen; until then it adds no window or document
 *      listener (an IntersectionObserver watches for it), once seen only the
 *      bookmark key's, and none once closed; the bookmark key thanks the
 *      visitor
 *   4  control arm: one exposure row, no UI file, no card; the manifest and
 *      Home Screen icon links in every arm; a locale page gets its own
 *      manifest and locale
 *   5  ad guard: hidden while an ad overlaps the sheet, back when it goes,
 *      above a displayed anchor ad; on a phone it moves to the top, 8px
 *      below whatever of the site header is still on screen, with the
 *      page's scroll padding to match, and nothing drawn over it; on a
 *      generator page (iPhone and Pixel 7) it starts 8px below the stuck
 *      style-tab bar, or the cursive page's stuck section nav, so it shows
 *      in the results, and while the text box is in its band (the bar not
 *      yet stuck) it stays hidden and writes no row
 *   6  storage refused: no page error, no mode, nothing loaded or shown
 *   7  measure mode: a stored activation, a notification click from a
 *      visitor who turned push on here and a first launch as an installed
 *      app give rows and nothing else; a record with nothing activated, or
 *      the notification tag alone, loads nothing past the gate
 *   8  one card per platform: iPhone, Android with the install prompt,
 *      Windows and Mac Chrome, Mac Safari; one "Not now" quiets every
 *      offer; a chosen follow offer never leaves the page with no card; a
 *      malformed push key offers no push card and asks no permission; no
 *      card without strings (ar); a right-to-left page mirrors the card
 *   9  every card in light and dark, phone and desktop: on screen, nothing
 *      clipped, named buttons, 44px touch targets, text contrast 4.5:1
 *  10  consent messages: a consent dialog that covers the page holds the
 *      sheet back (no card, no row) until it goes; a small consent widget,
 *      or a root left sized but invisible, does not
 *  11  quiet date: one "Not now" keeps every mechanism away on the next
 *      page, the next day and until the date it stored, and not after;
 *      return_offer is written once per mechanism per session
 *  12  bookmark: offered only on a clean address (no query); its main
 *      button reads "Copy page link" in every pilot language
 *  13  follow: four presses (follow, unfollow, follow, unfollow) each read
 *      back from the button and the saved store, other saved items left
 *      alone; a double click, a held Enter or two quick taps count once;
 *      no follow on a symbol page or in the post-success arm with push
 *      off; a follow card the page cannot show hands over to the next in
 *      line; a followed page is listed once in the welcome-back links
 *  14  presses and focus: a press in the sheet's first 100 ms (or just
 *      after an anchor ad moves it to the top, in a generator's results)
 *      does nothing, the same press at 600 ms works; Tab never leaves focus
 *      under the sheet; with focus inside it, a scroll that brings a
 *      generator control into its band neither hides it nor moves focus,
 *      and Tab goes on inside it; Escape on a page control closes it as
 *      Escape inside it does, Escape in the text box does not; closing by
 *      pointer moves no focus and no scroll, closing by keyboard hands focus
 *      back; the twelve window and document listeners it adds while up, each
 *      one named, go when it closes; with the visitor on the keyboard its
 *      clock waits, and starts at the next mouse move
 *  15  phone sheet: the iPhone steps fold behind "Show me how" (at most
 *      190px closed, in English, Korean and four other pilot languages),
 *      open by click, Enter and Space, and are then fully on screen with
 *      "Add to Home Screen" on one line; opening them (by a tap, or with
 *      focus on nothing) never hides the sheet, even where it then reaches
 *      over the text box: it is judged at its closed height; an inline card
 *      shows its steps unfolded; the sheet stays hidden where it cannot fit
 *      whole, and neither hides nor shows as the header's bar slides in and
 *      out, on a library page and in a generator's results below the stuck
 *      style-tab bar
 *  16  layout: the dark sheet's edge stands apart from the result cards;
 *      the inline card lines up with the results, sits after a symbol
 *      page's collection link and stays narrow on a long page; the copy
 *      toast stays clear of the sheet's buttons
 *  17  generator band: the sheet is hidden exactly while one of the
 *      generator's controls is in its band (bottom placement on a phone
 *      and a desktop, top placement at scroll 0 and 400), and its one
 *      return_offer is written the first time it shows
 *  18  turning notifications off: when the browser keeps the subscription,
 *      the card keeps "Turn off" and says it did not work, and nothing is
 *      recorded as off; when it goes, the card closes with one row
 *  19  autofocus: a tap on Copy that leaves focus in the untouched,
 *      autofocused box still shows the sheet; a tap in the box hides it
 *      (tapped where the sheet has settled shown, every generator control
 *      clear of its band; where it is not showing, the failure names the
 *      guard's rule that hid it)
 *
 *   node scripts/return-browser.test.js                  # serve this checkout
 *   node scripts/return-browser.test.js --root DIR       # serve another tree
 *   RETURN_BROWSER_ROOT=DIR node scripts/return-browser.test.js
 *   node scripts/return-browser.test.js --shots DIR      # also save screenshots
 *   node scripts/return-browser.test.js --only S10,S14   # only these sections
 *
 * --shots saves every card (light and dark, 390x844 and 1280x900), the sheet
 * with and without a displayed anchor ad, the ad guard's hidden state, the
 * inline card and right-to-left cards, at deviceScaleFactor 2. DIR must be
 * outside the repository and outside the served tree.
 *
 * Exit 0 all passed; 1 any check failed; 2 could not run (no Playwright, no
 * Chromium, a harness error, an unknown --only section) or checked nothing
 * (a section that ran and added no check). Never 0 unless every section
 * that ran checked something.
 *
 * Every request that does not go to the local server is aborted (ads,
 * analytics, fonts). Service workers are blocked and PushManager's subscribe
 * is replaced by a refusal, so no push service is ever contacted. The push
 * card's "Turn on" is pressed in section 18 only, where the page's service
 * worker container and push subscription are stand-ins defined in the page
 * and its requests to /api/push are answered inside the browser: no worker
 * is registered, no permission asked and no server reached. The module is
 * switched on only through its test hook, window.__UTG_RETURN_TEST__, set
 * before any page script runs: any plain object forces header.js's loader
 * on, and js/return/return-config.js merges its `config` over the shipped
 * settings. Nothing is written inside the repository.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..');

function argValue(name) {
  const i = process.argv.indexOf(name);
  if (i === -1) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) {
    console.error(`return-browser: UNKNOWN, ${name} needs a value.`);
    process.exit(2);
  }
  return v;
}

function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

const ROOT = path.resolve(argValue('--root') || process.env.RETURN_BROWSER_ROOT || REPO);
const SHOTS = argValue('--shots') ? path.resolve(argValue('--shots')) : null;
const SECTIONS = ['S1', 'S2', 'S2b', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12', 'S13', 'S14', 'S15', 'S16', 'S17', 'S18', 'S19'];
const ONLY = argValue('--only') ? argValue('--only').split(',').map((s) => s.trim()).filter(Boolean) : null;
if (ONLY && (ONLY.length === 0 || ONLY.some((s) => SECTIONS.indexOf(s) === -1))) {
  console.error(`return-browser: UNKNOWN, --only takes section names from ${SECTIONS.join(',')}.`);
  process.exit(2);
}

if (!fs.existsSync(path.join(ROOT, 'js', 'return', 'return-config.js'))) {
  console.error(`return-browser: UNKNOWN, ${ROOT} has no js/return/return-config.js to serve.`);
  process.exit(2);
}
if (SHOTS && (inside(SHOTS, REPO) || inside(SHOTS, ROOT))) {
  console.error('return-browser: UNKNOWN, --shots must point outside the repository and the served tree.');
  process.exit(2);
}

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (e) {
  console.error('return-browser: UNKNOWN, the playwright package is not installed (npm install).');
  process.exit(2);
}

// ── fixed inputs ──────────────────────────────────────────────────────

const TODAY = '2026-12-08'; // fixed through the hook, so cooldown dates are exact
const DISMISS_UNTIL = '2026-12-22'; // TODAY + cooldowns.dismissDays (14)
const ROW_KEYS = ['event', 'return_mechanism', 'return_detail', 'return_arm', 'locale'];
const PAGE_TYPES = ['home', 'library', 'symbol', 'tool', 'usecase', 'category', 'guide', 'answers', 'events', 'updates'];
const OFFER_MECHS = ['push', 'install', 'install_ios', 'install_mac', 'follow', 'bookmark'];
const VOCAB = {
  return_exposure: { mech: [null], detail: PAGE_TYPES },
  return_offer: { mech: OFFER_MECHS, detail: ['inline', 'post_success', 'toolbar'] },
  return_engage: { mech: OFFER_MECHS, detail: ['accept', 'dismiss', 'open', 'prompt_dismissed', 'permission_denied', 'permission_dismissed', 'error'] },
  return_activate: { mech: OFFER_MECHS, detail: ['confirmed', 'self_report', 'shortcut'] },
  return_visit: { mech: OFFER_MECHS.concat(['pwa']), detail: ['confirmed', 'inferred'] },
  return_action: { mech: OFFER_MECHS.concat(['pwa']), detail: ['copy', 'save', 'share', 'download', 'print'] },
  return_unsubscribe: { mech: OFFER_MECHS, detail: ['user', 'permission_revoked', 'expired'] }
};
const ARM_RE = /^[a-z0-9]{1,8}:(control|post_success|inline)$/;

// Pages. The pilot ones must be in the shipped pilot list and the others
// must not (scenario 1 checks both, so a changed list fails loudly here
// instead of quietly testing something else).
const PILOT_LIB = '/library/discord-symbols/'; // a collection: symbol tiles, follow topic
const PILOT_GEN = '/category/bold-fonts/'; // a generator: #mainInput, #resultsGrid
const PILOT_ES = '/es/library/simbolos-discord/';
const NON_PILOT = ['/', '/printables/name-tracing/', '/library/heart-symbols/'];
const NON_PILOT_LIB = '/library/heart-symbols/';
const PUSH_QUERY = '?utm_source=web_push&utm_medium=notification&utm_campaign=cmp_abcdefghij';
const APP_START = '/?utm_source=pwa&utm_medium=app&utm_campaign=home_screen';
// The opaque 180px icon iOS and iPadOS put on the Home Screen; the module
// links it beside the manifest (no test page names a touch icon of its own).
const TOUCH_ICON_HREF = '/assets/pwa/apple-touch-icon.png';
const SENTINEL = 'Qz7TypedSentinel';
const FAST = { trigger: { delayMs: 300, minDwellMs: 0 } };
// The shape of a real key (base64url of a 65-byte uncompressed P-256 point:
// "B", then A to P, then 85 more), so the module offers push. No push
// service ever sees it (see SAFETY and section 18).
const DUMMY_VAPID = 'BA' + 'A'.repeat(85);
// A key no push service could take: the module must not offer push at all.
const BAD_VAPID = 'BKEY';
// What the sheet's buttons ignore after it appears or moves (SETTLE_MS in
// return-ui.js): a press lands this long after, plus a margin.
const PRESS_GUARD_MS = 500;
// Pilot generator pages whose box is autofocused (the last two ship with
// text in it).
const AUTOFOCUS_PAGES = ['/category/cursive-fonts/', '/ru/generator-nikov/', '/id/huruf-kecil-diatas/'];
// A symbol page in the pilot (no follow topic) and the English and Korean
// symbol pages whose inline card follows the collection link.
const PILOT_SYMBOL = '/symbol/dirham-sign/';
const PILOT_SYMBOL_KO = '/ko/symbol/won-giho/';
// Bookmark's main button, per pilot language and a pilot page in it.
const COPY_PAGE_LINK = [
  ['en', PILOT_LIB, 'Copy page link'],
  ['es', PILOT_ES, 'Copiar enlace de página'],
  ['id', '/id/library/simbol-aesthetic/', 'Salin tautan halaman'],
  ['ko', '/ko/library/hateu-giho/', '페이지 링크 복사'],
  ['pt', '/pt/library/simbolos-discord/', 'Copiar link da página'],
  ['ru', '/ru/library/simvoly-discord/', 'Копировать URL страницы']
];
// The iPhone sheet's fold, per pilot page: [page, language, summary text,
// scroll that keeps the generator's controls out of the sheet's band].
const PHONE_FOLD = [
  [PILOT_GEN, 'en', 'Show me how', 900],
  ['/es/library/simbolos-discord/', 'es', 'Muéstrame cómo', 0],
  ['/id/tulisan-tebal/', 'id', 'Tunjukkan caranya', 900],
  ['/ko/library/hateu-giho/', 'ko', '방법 보기', 0],
  ['/pt/library/simbolos-roblox/', 'pt', 'Mostrar como', 0],
  ['/ru/library/skobki-simvoly/', 'ru', 'Как это сделать', 0]
];

// A visitor who said "I saved it" a week ago, assigned the inline arm.
const SEEDED = {
  v: 1, id: 'abcdefghij12', arm: { exp: 'rx1', name: 'inline' }, exposed: { rx1: '2026-12-01' },
  days: ['2026-12-01'], dismiss: {}, never: {}, act: { bookmark: '2026-12-01' }, actHow: { bookmark: 'self_report' },
  push: null, recent: []
};

// A visitor who turned notifications on here on 2026-12-01 and has since
// turned them off again (push: null, so no subscription check runs).
const SEEDED_PUSH = Object.assign({}, SEEDED, {
  id: 'abcdefghij34', act: { push: '2026-12-01' }, actHow: { push: 'confirmed' }
});

// A pilot visitor who was shown the experiment and activated nothing.
const SEEDED_NONE = Object.assign({}, SEEDED, { id: 'abcdefghij56', act: {}, actHow: {} });

// A visitor with notifications on (turned on here on 2026-12-01), no arm yet.
// Paired with SESSION_CHECKED, this session's subscription check counts as
// done, so nothing asks the push server anything.
const SEEDED_PUSH_ON = {
  v: 1, id: 'abcdefghij78', arm: null, exposed: {}, days: ['2026-12-01'], dismiss: {}, never: {},
  act: { push: '2026-12-01' }, actHow: { push: 'confirmed' },
  push: { on: true, topics: ['updates'], since: '2026-12-01', sid: 'ab12cd34', h: 12345 }, recent: []
};
const SESSION_CHECKED = { pc: 1 };

const UA = {
  chromeWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  // iPadOS asks for the desktop site: a Mac user agent with a touch screen.
  safariIpad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
};
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };
const DEVICES = {
  desktop: { viewport: DESKTOP, userAgent: UA.chromeWindows },
  macChrome: { viewport: DESKTOP, userAgent: UA.chromeMac },
  macSafari: { viewport: DESKTOP, userAgent: UA.safariMac },
  ipad: {
    viewport: DESKTOP, userAgent: UA.safariIpad, hasTouch: true,
    // Chromium's touch emulation reports one touch point; an iPad reports five.
    init: () => {
      try {
        Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => 5 });
      } catch (e) { /* keep the emulated value */ }
    }
  },
  pixel: { viewport: PHONE, userAgent: UA.chromeAndroid, isMobile: true, hasTouch: true },
  iphone: { viewport: PHONE, userAgent: UA.safariIphone, isMobile: true, hasTouch: true },
  // The desktop-only cards at phone width: a narrow desktop window.
  narrowChrome: { viewport: PHONE, userAgent: UA.chromeWindows },
  narrowSafariMac: { viewport: PHONE, userAgent: UA.safariMac }
};

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml'
};

// ── results ───────────────────────────────────────────────────────────

const results = [];
const shotsSaved = [];
let aborted = 0;
let pushEndpointHits = 0;

function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  let line = `  ${ok ? 'PASS' : 'FAIL'}  ${name}`;
  if (!ok && detail !== undefined) line += `  :: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  console.log(line);
}

function section(title) {
  console.log(`\n${title}`);
}

// ── the local server ──────────────────────────────────────────────────

function serve(root) {
  const server = http.createServer((req, res) => {
    let p;
    try {
      p = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
    } catch (e) {
      res.writeHead(400);
      return res.end();
    }
    if (p.startsWith('/api/')) pushEndpointHits += p.startsWith('/api/push') ? 1 : 0;
    let file = path.join(root, p);
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403);
      return res.end();
    }
    if (p.endsWith('/')) file = path.join(file, 'index.html');
    else if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      res.writeHead(308, { Location: p + '/' });
      return res.end();
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('not found');
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// ── scripts that run in every page before the page's own ──────────────

// No push service, ever (a subscription goes from the browser to its
// vendor's push service, which route() cannot see), and a record of every
// element the return module could add, as it is added.
const SAFETY = () => {
  try {
    if (window.PushManager && window.PushManager.prototype) {
      Object.defineProperty(window.PushManager.prototype, 'subscribe', {
        configurable: true,
        value: function () {
          window.__returnTestPushSubscribe = (window.__returnTestPushSubscribe || 0) + 1;
          return Promise.reject(new DOMException('refused by the browser test', 'AbortError'));
        }
      });
    }
  } catch (e) { /* no PushManager here */ }
  try {
    // Counted, then asked as the page asked: a permission request the
    // module should not have made shows up here.
    const N = window.Notification;
    if (N && typeof N.requestPermission === 'function') {
      const ask = N.requestPermission;
      N.requestPermission = function () {
        window.__returnTestPermissionAsked = (window.__returnTestPermissionAsked || 0) + 1;
        return ask.apply(N, arguments);
      };
    }
  } catch (e) { /* no Notification here */ }
  try {
    const SEL = '[id^="utg-return"], [class*="utg-return"], link[rel="manifest"], link[rel="apple-touch-icon"], ' +
      'link[href*="/js/return/"], script[src*="/js/return/"]';
    const seen = (window.__returnDom = []);
    const name = (n) => n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') +
      (n.getAttribute('src') ? ' ' + n.getAttribute('src') : '') + (n.getAttribute('href') ? ' ' + n.getAttribute('href') : '');
    const note = (n) => {
      if (!n || n.nodeType !== 1) return;
      if (n.matches(SEL)) seen.push(name(n));
      if (n.firstElementChild) n.querySelectorAll(SEL).forEach((x) => seen.push(name(x)));
    };
    new MutationObserver((recs) => recs.forEach((r) => r.addedNodes.forEach(note))).observe(document, { childList: true, subtree: true });
  } catch (e) { /* nothing recorded */ }
};

// Storage refused the way a blocked origin refuses it: the getter throws.
const BLOCK_STORAGE = () => {
  const refuse = { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } };
  try { Object.defineProperty(window, 'localStorage', refuse); } catch (e) { /* left as it is */ }
  try { Object.defineProperty(window, 'sessionStorage', refuse); } catch (e) { /* left as it is */ }
};

// The page opened as an installed app.
const STANDALONE = () => {
  const real = window.matchMedia ? window.matchMedia.bind(window) : null;
  const yes = (q) => ({
    matches: true, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; }
  });
  window.matchMedia = function (q) {
    return /display-mode:\s*standalone/.test(String(q)) || !real ? yes(q) : real(q);
  };
};

// A first-time visitor's notification permission. A fresh browser context
// is incognito, where Chromium reports "denied" whatever is granted; the
// push card is offered only while the answer is not "denied". Nothing here
// can subscribe (see SAFETY), and "Turn on" is never pressed.
const NOTIFY_DEFAULT = () => {
  try {
    if (window.Notification) Object.defineProperty(window.Notification, 'permission', { configurable: true, get: () => 'default' });
  } catch (e) { /* left as the browser reports it */ }
};

// A right-to-left page.
const RTL = () => {
  document.addEventListener('DOMContentLoaded', () => document.documentElement.setAttribute('dir', 'rtl'));
};

// Every idle callback header.js asks for, with the line that asked: the
// return loader's start is one, so with no hook there must be none from it.
const IDLE_PROBE = () => {
  const real = window.requestIdleCallback;
  if (typeof real !== 'function') return;
  const seen = (window.__headerIdle = []);
  window.requestIdleCallback = function (fn, opts) {
    const at = String(new Error().stack || '').split('\n').find((l) => /\/header\.js:\d+/.test(l));
    if (at) seen.push(at.trim());
    return real.call(window, fn, opts);
  };
};

// A page that names its own Home Screen icon, as some sites do.
const OWN_TOUCH_ICON = () => {
  document.addEventListener('DOMContentLoaded', () => {
    const l = document.createElement('link');
    l.rel = 'apple-touch-icon';
    l.href = '/apple-touch-icon.png';
    document.head.appendChild(l);
  });
};

// A page heading with no text: the follow card has nothing to name.
const EMPTY_H1 = () => {
  document.addEventListener('DOMContentLoaded', () => {
    const h = document.querySelector('h1');
    if (h) h.textContent = '';
  });
};

// Saved items that following must never touch.
const SAVED_ITEMS = [
  { type: 'style', value: 'Bold Serif', label: 'Bold Serif', href: '', t: 1796688000000 },
  { type: 'symbol', value: '★', label: 'Black Star', href: '/library/star-symbols/', t: 1796688000001 }
];

// A tap the way Safari on an iPhone makes one on a button: focus does not
// move, so it stays in the text box.
const SAFARI_TAP = () => {
  document.addEventListener('mousedown', (e) => {
    if (e.target && e.target.closest && e.target.closest('button')) e.preventDefault();
  }, true);
};

// The browser's push pieces, as stand-ins defined in the page: a service
// worker container whose register() resolves at once, one registration and
// one subscription, and a permission prompt that answers "granted". The
// subscription's unsubscribe() answers as `how` says: "ok" removes it,
// "false" resolves false and keeps it, "reject" rejects and keeps it. The
// real PushManager is never used (SAFETY still refuses it), and every
// request to /api/push is answered inside the browser (pushStandIn()).
const PUSH_STANDIN = (how) => {
  const log = (window.__push = { asked: 0, registered: 0, subscribed: 0, unsubscribed: 0 });
  let current = null;
  const sub = {
    endpoint: 'https://push.invalid/stand-in',
    expirationTime: null,
    options: { userVisibleOnly: true, applicationServerKey: null },
    toJSON() {
      return { endpoint: this.endpoint, expirationTime: null, keys: { p256dh: 'stand-in-p256dh', auth: 'stand-in-auth' } };
    },
    unsubscribe() {
      log.unsubscribed++;
      if (how === 'reject') return Promise.reject(new DOMException('kept by the browser test', 'InvalidStateError'));
      if (how === 'false') return Promise.resolve(false);
      current = null;
      return Promise.resolve(true);
    }
  };
  const pushManager = {
    getSubscription() { return Promise.resolve(current); },
    subscribe() {
      log.subscribed++;
      current = sub;
      return Promise.resolve(sub);
    }
  };
  const reg = { scope: location.origin + '/', active: { state: 'activated' }, pushManager };
  const container = {
    controller: null,
    ready: Promise.resolve(reg),
    register() {
      log.registered++;
      return Promise.resolve(reg);
    },
    getRegistration() { return Promise.resolve(log.registered ? reg : undefined); },
    getRegistrations() { return Promise.resolve(log.registered ? [reg] : []); },
    addEventListener() {},
    removeEventListener() {}
  };
  try {
    Object.defineProperty(Navigator.prototype, 'serviceWorker', { configurable: true, get: () => container });
  } catch (e) { /* left as the browser has it */ }
  try {
    let granted = false;
    Object.defineProperty(window.Notification, 'permission', { configurable: true, get: () => (granted ? 'granted' : 'default') });
    window.Notification.requestPermission = function (cb) {
      log.asked++;
      granted = true;
      if (typeof cb === 'function') cb('granted');
      return Promise.resolve('granted');
    };
  } catch (e) { /* left as the browser has it */ }
};

// When the copy happened, and when the sheet was added and first shown,
// on the page's own clock (performance.now()).
const TIMELINE = () => {
  const rt = (window.__rt = { copyAt: null, insertedAt: null, visibleAt: null });
  document.addEventListener('utg:action', () => {
    if (rt.copyAt === null) rt.copyAt = performance.now();
  }, true);
  const look = () => {
    const el = document.getElementById('utg-return');
    if (!el) return;
    if (rt.insertedAt === null) rt.insertedAt = performance.now();
    if (!el.hidden && rt.visibleAt === null) rt.visibleAt = performance.now();
  };
  new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
};

// ── browser plumbing ──────────────────────────────────────────────────

let browser = null;
let BASE = '';
const contexts = [];

function hook(arm, config) {
  return { now: TODAY, arm: arm || null, config: Object.assign({ enabled: true }, config || {}) };
}

async function newContext(o) {
  const dev = DEVICES[o.device || 'desktop'];
  if (!dev) throw new Error(`unknown device ${o.device}`);
  const ctx = await browser.newContext({
    viewport: o.viewport || dev.viewport,
    userAgent: dev.userAgent,
    isMobile: !!dev.isMobile,
    hasTouch: !!dev.hasTouch,
    deviceScaleFactor: o.dsf || 1,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    colorScheme: 'light',
    locale: 'en-US'
  });
  contexts.push(ctx);
  await ctx.route((url) => !url.href.startsWith(BASE + '/'), (route) => {
    aborted++;
    return route.abort();
  });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await ctx.addInitScript(SAFETY);
  if (dev.init) await ctx.addInitScript(dev.init);
  if (o.notifications) await ctx.addInitScript(NOTIFY_DEFAULT);
  if (o.pushStandIn) {
    // Answered here, inside the browser: the request never reaches the
    // local server (whose /api/push count the whole run checks).
    ctx.pushAnswers = [];
    await ctx.route((url) => url.pathname === '/api/push', (route) => {
      let body = null;
      try { body = JSON.parse(route.request().postData() || 'null'); } catch (e) { body = null; }
      const action = body && typeof body.action === 'string' ? body.action : '?';
      ctx.pushAnswers.push(action);
      const data = action === 'subscribe' ? { ok: true, id: 'ab12cd34', topics: ['updates'], locale: 'en' } :
        action === 'unsubscribe' ? { ok: true, removed: true } : { ok: true };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await ctx.addInitScript(PUSH_STANDIN, o.pushStandIn);
  }
  if (o.idleProbe) await ctx.addInitScript(IDLE_PROBE);
  if (o.ownTouchIcon) await ctx.addInitScript(OWN_TOUCH_ICON);
  if (o.emptyH1) await ctx.addInitScript(EMPTY_H1);
  if (o.safariTap) await ctx.addInitScript(SAFARI_TAP);
  if (o.saved) {
    await ctx.addInitScript((s) => {
      try {
        if (window.localStorage.getItem('utg_saved_items') === null) window.localStorage.setItem('utg_saved_items', s);
      } catch (e) { /* no storage */ }
    }, JSON.stringify(o.saved));
  }
  if (o.blockStorage) await ctx.addInitScript(BLOCK_STORAGE);
  if (o.dark) {
    await ctx.addInitScript(() => {
      try { window.localStorage.setItem('darkMode', 'true'); } catch (e) { /* no storage */ }
    });
  }
  if (o.state) {
    await ctx.addInitScript((s) => {
      try {
        if (window.localStorage.getItem('utg_return') === null) window.localStorage.setItem('utg_return', s);
      } catch (e) { /* no storage */ }
    }, JSON.stringify(o.state));
  }
  if (o.session) {
    await ctx.addInitScript((s) => {
      try {
        if (window.sessionStorage.getItem('utg_return_s') === null) window.sessionStorage.setItem('utg_return_s', s);
      } catch (e) { /* no storage */ }
    }, JSON.stringify(o.session));
  }
  if (o.standalone) await ctx.addInitScript(STANDALONE);
  if (o.rtl) await ctx.addInitScript(RTL);
  if (o.hook) await ctx.addInitScript((h) => { window.__UTG_RETURN_TEST__ = h; }, o.hook);
  return ctx;
}

async function openPage(o) {
  const ctx = o.ctx || (await newContext(o));
  const page = await ctx.newPage();
  const rec = { errors: [], reqs: [] };
  page.on('pageerror', (e) => rec.errors.push(String((e && (e.stack || e.message)) || e).split('\n').slice(0, 2).join(' | ')));
  page.on('request', (r) => {
    const u = r.url();
    if (u.startsWith(BASE + '/')) rec.reqs.push(u.slice(BASE.length));
  });
  await page.goto(BASE + o.url, { waitUntil: 'load', timeout: 45000 });
  return { ctx, page, rec };
}

const returnFiles = (rec) => rec.reqs.map((u) => u.split('?')[0]).filter((u) => u.startsWith('/js/return/'));
const MODULE_SCRIPTS = ['/js/return/return-config.js', '/js/return/return-core.js'];
const onlyScripts = (rec) => returnFiles(rec).every((f) => MODULE_SCRIPTS.indexOf(f) !== -1);

async function attempt(fn) {
  try {
    await fn();
    return true;
  } catch (e) {
    return false;
  }
}

async function waitConfig(page) {
  await page.waitForFunction(() => !!(window.UltraTextGen && window.UltraTextGen.returnConfig), null, { timeout: 20000, polling: 100 });
}

async function waitCore(page, mode) {
  await page.waitForFunction((m) => {
    const U = window.UltraTextGen;
    return !!(U && U.returnCore && U.returnCore.mode() === m);
  }, mode || 'full', { timeout: 20000, polling: 100 });
}

async function idle(page, ms) {
  if (ms) await page.waitForTimeout(ms);
  await page.evaluate(() => new Promise((resolve) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve(), { timeout: 2000 });
    else setTimeout(resolve, 50);
  }));
}

async function waitCard(page, visible, timeout) {
  await page.waitForFunction((v) => {
    const el = document.getElementById('utg-return');
    return !!(el && el.isConnected && (!v || !el.hidden));
  }, !!visible, { timeout: timeout || 15000, polling: 50 });
}

// Before any press on a sheet: the sheet visible, then past the time its
// buttons ignore presses after it appears or moves (PRESS_GUARD_MS), so the
// press is the visitor's and not one aimed at the page beneath. The one
// place every sheet press waits; the guard itself is checked in section 14.
async function pressable(page, timeout) {
  await waitCard(page, true, timeout);
  await page.waitForTimeout(PRESS_GUARD_MS + 100);
}

// n animation frames in the page (the sheet's guard runs on the next one).
function frames(page, n) {
  return page.evaluate((k) => new Promise((resolve) => {
    let left = k;
    const step = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), n || 2);
}

async function scrollTo(page, y) {
  await page.evaluate((to) => window.scrollTo(0, to), y);
  await frames(page, 3);
}

// The listeners on document and window whose handler a given file defines,
// as DevTools lists them: [{ on, type }].
async function listenersFrom(page, file) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const urls = {};
    cdp.on('Debugger.scriptParsed', (e) => { urls[e.scriptId] = e.url; });
    await cdp.send('Debugger.enable');
    await page.waitForTimeout(50);
    const out = [];
    for (const on of ['document', 'window']) {
      const { result } = await cdp.send('Runtime.evaluate', { expression: on });
      const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
      listeners.forEach((l) => {
        if (String(urls[l.scriptId] || '').split('?')[0].endsWith(file)) out.push({ on, type: l.type });
      });
    }
    await cdp.send('Debugger.disable');
    return out;
  } finally {
    await cdp.detach().catch(() => {});
  }
}

async function waitGone(page, timeout) {
  await page.waitForFunction(() => !document.getElementById('utg-return'), null, { timeout: timeout || 8000, polling: 50 });
}

async function waitHidden(page, hidden) {
  await page.waitForFunction((h) => {
    const el = document.getElementById('utg-return');
    return !!el && el.hidden === h;
  }, hidden, { timeout: 8000, polling: 50 });
}

async function waitStatus(page, text) {
  await page.waitForFunction((t) => {
    const el = document.querySelector('#utg-return .utg-return-status');
    return !!el && !el.hidden && el.textContent.trim() === t;
  }, text, { timeout: 8000, polling: 50 });
}

async function waitRows(page, event, n) {
  await page.waitForFunction(([e, k]) => (window.dataLayer || []).filter((x) => x && x.event === e).length >= k,
    [event, n], { timeout: 10000, polling: 50 });
}

function rowsOf(page) {
  return page.evaluate(() => (window.dataLayer || [])
    .filter((x) => x && typeof x.event === 'string' && x.event.indexOf('return_') === 0)
    .map((x) => {
      const keys = Object.keys(x);
      const val = (k) => (x[k] === undefined ? null : x[k]);
      return {
        keys, types: keys.map((k) => typeof x[k]), event: x.event,
        mechanism: val('return_mechanism'), detail: val('return_detail'), arm: val('return_arm'), locale: val('locale')
      };
    }));
}

const pick = (rows, event) => rows.filter((r) => r.event === event);
const brief = (r) => [r.event, r.mechanism, r.detail, r.arm, r.locale].map((v) => (v === null ? '-' : v)).join(' ');

function rowIs(r, mechanism, detail, arm, locale) {
  return !!r && r.mechanism === mechanism && r.detail === detail && r.arm === arm && r.locale === locale;
}

// Every row: exactly the five keys in order, text or undefined values,
// and nothing outside the vocabulary.
function rowProblems(rows) {
  const out = [];
  rows.forEach((r) => {
    const v = VOCAB[r.event];
    if (JSON.stringify(r.keys) !== JSON.stringify(ROW_KEYS)) out.push(`${r.event}: keys ${r.keys.join(',')}`);
    if (r.types.some((t) => t !== 'string' && t !== 'undefined')) out.push(`${r.event}: a value that is not text`);
    if (!v) {
      out.push(`${r.event}: not in the vocabulary`);
      return;
    }
    if (v.mech.indexOf(r.mechanism) === -1) out.push(`${r.event}: mechanism ${r.mechanism}`);
    if (v.detail.indexOf(r.detail) === -1) out.push(`${r.event}: detail ${r.detail}`);
    if (r.arm !== null && !ARM_RE.test(r.arm)) out.push(`${r.event}: arm ${r.arm}`);
    if (r.locale !== null && !/^[a-z]{2}$/.test(r.locale)) out.push(`${r.event}: locale ${r.locale}`);
  });
  return out;
}

async function checkRowsAndErrors(tag, page, rec) {
  const rows = await rowsOf(page);
  const bad = rowProblems(rows);
  check(`${tag} every return row has exactly event, return_mechanism, return_detail, return_arm, locale, in vocabulary`, rows.length > 0 && bad.length === 0, bad.length ? bad : 'no rows');
  check(`${tag} no page error`, rec.errors.length === 0, rec.errors);
}

function stored(page) {
  return page.evaluate(() => {
    const out = { state: null, session: null, keys: [] };
    try {
      const ls = window.localStorage;
      out.keys = out.keys.concat(Object.keys(ls).filter((k) => /^utg_return/.test(k)));
      out.state = JSON.parse(ls.getItem('utg_return') || 'null');
    } catch (e) {
      out.keys.push('(local refused)');
    }
    try {
      const ss = window.sessionStorage;
      out.keys = out.keys.concat(Object.keys(ss).filter((k) => /^utg_return/.test(k)));
      out.session = JSON.parse(ss.getItem('utg_return_s') || 'null');
    } catch (e) {
      out.keys.push('(session refused)');
    }
    return out;
  });
}

function cardState(page) {
  return page.evaluate(() => {
    const el = document.getElementById('utg-return');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const text = (sel) => {
      const n = el.querySelector(sel);
      return n ? n.textContent.replace(/\s+/g, ' ').trim() : null;
    };
    const status = el.querySelector('.utg-return-status');
    return {
      mech: el.getAttribute('data-mechanism'), cls: el.className, tag: el.tagName, hidden: el.hidden,
      dir: el.getAttribute('dir'), role: el.getAttribute('role'), labelledby: el.getAttribute('aria-labelledby'),
      title: text('.utg-return-title'), body: text('.utg-return-body'), kbd: text('.utg-return-kbd'),
      status: status && !status.hidden ? status.textContent.trim() : null,
      buttons: Array.from(el.querySelectorAll('button')).map((b) => b.textContent.trim() || b.getAttribute('aria-label') || ''),
      rect: { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) },
      vw: window.innerWidth, vh: window.innerHeight
    };
  });
}

async function copyTile(page) {
  await page.locator('button.symbol-tile:visible').first().click();
}

// A copy announced the way header.js announces one, without the toast.
async function emitCopy(page) {
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('utg:action', { detail: { action: 'copy', method: 'symbol_tile' } })));
}

// Chromium's install prompt, as the page sees it. prompt() records whether
// it ran inside the click's user activation.
async function offerInstall(page, outcome) {
  await page.evaluate((answer) => {
    const box = (window.__bip = window.__bip || { calls: 0, activation: [], prevented: null });
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.platforms = ['web'];
    e.prompt = function () {
      box.calls++;
      box.activation.push(!!(navigator.userActivation && navigator.userActivation.isActive));
      return Promise.resolve();
    };
    e.userChoice = Promise.resolve({ outcome: answer, platform: 'web' });
    window.dispatchEvent(e);
    box.prevented = e.defaultPrevented;
  }, outcome || 'accepted');
}

async function addAd(page, id, css, anchor) {
  await page.evaluate(([i, c, a]) => {
    const ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.id = i;
    if (a) ins.setAttribute('data-anchor-status', 'displayed');
    ins.style.cssText = 'display:block;position:fixed;background:#e2e8f0;' + c;
    document.body.appendChild(ins);
  }, [id, css, !!anchor]);
}

async function removeAd(page, id) {
  await page.evaluate((i) => {
    const n = document.getElementById(i);
    if (n) n.remove();
  }, id);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, name) });
  shotsSaved.push(name);
}

const dsf = () => (SHOTS ? 2 : 1);

// What a visitor sees of the card: on screen, nothing clipped, every
// button named, touch targets of 44px on a coarse pointer, text contrast
// 4.5:1 and icon contrast 3:1 against what is behind them.
function measureCard(page) {
  return page.evaluate(() => {
    const el = document.getElementById('utg-return');
    if (!el) return null;
    const parse = (c) => {
      const m = String(c).match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const lum = (c) => {
      const f = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const bgOf = (node) => {
      for (let n = node; n && n.nodeType === 1; n = n.parentElement) {
        const c = parse(getComputedStyle(n).backgroundColor);
        if (c && c.a > 0.5) return c;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    };
    const ratio = (node) => {
      const bg = bgOf(node);
      let fg = parse(getComputedStyle(node).color) || { r: 0, g: 0, b: 0, a: 1 };
      if (fg.a < 1) fg = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 };
      const a = lum(fg);
      const b = lum(bg);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const shown = (n) => {
      const q = n.getBoundingClientRect();
      return q.width > 0 && q.height > 0;
    };
    const problems = [];
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const anchor = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--utg-anchor-h')) || 0;
    if (el.hidden) problems.push('hidden');
    if (r.left < -0.5 || r.top < -0.5 || r.right > vw + 0.5 || r.bottom > vh + 0.5) {
      problems.push(`off screen ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)} in ${vw}x${vh}`);
    }
    if (el.classList.contains('utg-return--sheet') && !el.classList.contains('utg-return--top') && r.bottom > vh - 24 - anchor + 0.5) {
      problems.push(`sheet bottom ${Math.round(r.bottom)} is less than 24px above ${vh - anchor}`);
    }
    if (el.scrollWidth > el.clientWidth + 1) problems.push('the card scrolls sideways');
    if (document.querySelectorAll('#utg-return').length !== 1 || document.querySelectorAll('#utg-return-title').length > 1) problems.push('duplicate ids');
    const lab = el.getAttribute('aria-labelledby');
    if (el.getAttribute('role') !== 'region' || !lab || !document.getElementById(lab)) problems.push('region without a label');
    el.querySelectorAll('.utg-return-title, .utg-return-lead, .utg-return-body p, .utg-return-status, .utg-return-btn').forEach((n) => {
      if (shown(n) && n.scrollWidth > n.clientWidth + 1) problems.push('clipped: ' + n.textContent.trim().slice(0, 30));
    });
    el.querySelectorAll('.utg-return-title, .utg-return-lead, .utg-return-body p, .utg-return-status span, .utg-return-btn, .utg-return-kbd kbd').forEach((n) => {
      if (!shown(n)) return;
      const c = ratio(n);
      if (c < 4.5) problems.push(`contrast ${c.toFixed(2)} on "${n.textContent.trim().slice(0, 24)}"`);
    });
    el.querySelectorAll('.utg-return-icon, .utg-return-glyph').forEach((n) => {
      if (!shown(n)) return;
      const c = ratio(n);
      if (c < 3) problems.push(`icon contrast ${c.toFixed(2)}`);
    });
    el.querySelectorAll('button').forEach((b) => {
      if (!shown(b)) return;
      const label = (b.textContent || '').trim() || (b.getAttribute('aria-label') || '').trim();
      if (!label) problems.push('a button without a name');
      if (!coarse) return;
      const q = b.getBoundingClientRect();
      let w = q.width;
      let h = q.height;
      if (b.classList.contains('utg-return-close')) {
        // drawn at 32px; its ::after is what a finger hits
        const a = getComputedStyle(b, '::after');
        if (a.position === 'absolute') {
          w = q.width - (parseFloat(a.left) || 0) - (parseFloat(a.right) || 0);
          h = q.height - (parseFloat(a.top) || 0) - (parseFloat(a.bottom) || 0);
        }
      }
      if (w < 43.5 || h < 43.5) problems.push(`touch target ${Math.round(w)}x${Math.round(h)} "${label}"`);
    });
    // Nothing drawn over it: the middle of the title, of the close control
    // and of every button must hit the card itself, not the site header,
    // an ad or anything else stacked above it.
    const named = (n) => (n.textContent || '').trim().slice(0, 24) || (n.getAttribute('aria-label') || '').trim();
    const describe = (n) => n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') +
      (typeof n.className === 'string' && n.className.trim() ? '.' + n.className.trim().split(/\s+/)[0] : '');
    [el.querySelector('.utg-return-title')].concat(Array.from(el.querySelectorAll('button'))).forEach((n) => {
      if (!n || !shown(n)) return;
      const q = n.getBoundingClientRect();
      const x = q.left + q.width / 2;
      const y = q.top + q.height / 2;
      if (x < 0 || y < 0 || x >= vw || y >= vh) return; // the off-screen check reports it
      const hit = document.elementFromPoint(x, y);
      if (!hit || !el.contains(hit)) problems.push(`covered: "${named(n)}" lies under ${hit ? describe(hit) : 'nothing'}`);
    });
    const title = el.querySelector('.utg-return-title');
    const close = el.querySelector('.utg-return-close');
    if (title && close && shown(title) && shown(close)) {
      const range = document.createRange();
      range.selectNodeContents(title);
      const c = close.getBoundingClientRect();
      if (Array.from(range.getClientRects()).some((t) => t.right > c.left && t.left < c.right && t.bottom > c.top && t.top < c.bottom)) {
        problems.push('the title runs under the close button');
      }
    }
    return { problems, mech: el.getAttribute('data-mechanism'), cls: el.className, coarse };
  });
}

// ── the sheet's guard, read from outside ──────────────────────────────

// The generator's own controls, which the sheet never covers (CONTROL_BAND
// in return-ui.js).
const CONTROLS = '#mainInput, #scopeControl, #categoryTabs';

// Why the sheet is hidden, judged by the guard's own rules from outside:
// busy (the core's isSuppressed), ad (an ad rect touching it), fit (no room
// for it), focus (keyboard focus, or a focused text field, outside it and
// under it) and band (one of the generator's controls in its band while focus
// is outside it). Measured where it would be, as the guard measures it:
// shown, read and hidden again before the next paint. Also read while it
// shows: `inBand` then names the controls its band holds.
function whyHidden(page) {
  return page.evaluate((sel) => {
    const el = document.getElementById('utg-return');
    if (!el) return { card: 'none' };
    const html = document.documentElement;
    const core = window.UltraTextGen && window.UltraTextGen.returnCore;
    const px = (n) => parseFloat(getComputedStyle(html).getPropertyValue(n)) || 0;
    const box = (q) => (q ? [q.left, q.top, q.right, q.bottom].map(Math.round) : null);
    const meets = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const top = el.classList.contains('utg-return--top');
    const was = el.hidden;
    el.hidden = false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const edge = top ? parseFloat(cs.top) : window.innerHeight - parseFloat(cs.bottom);
    const need = el.scrollHeight + (el.offsetHeight - el.clientHeight);
    el.hidden = was;
    const band = { left: r.left, right: r.right, top: top ? edge : edge - r.height, bottom: top ? edge + r.height : edge };
    const header = document.querySelector('header.header');
    const mini = document.querySelector('.header-mini');
    const hb = header ? header.getBoundingClientRect().bottom : 0;
    const headerShown = Math.max(px('--utg-header-h'), mini ? mini.offsetHeight : 0, hb > 0 ? Math.ceil(hb) : 0);
    const room = window.innerHeight - 48 - px('--utg-anchor-h') - Math.max(headerShown, top ? edge - 8 : 0);
    const open = !!el.querySelector('details[open]');
    const a = document.activeElement;
    const inside = !!a && el.contains(a);
    let keyboard = false;
    try { keyboard = !!a && a.matches(':focus-visible'); } catch (e) { keyboard = false; }
    const f = a && a !== document.body && a !== html ? a.getBoundingClientRect() : null;
    const controls = Array.from(document.querySelectorAll(sel)).map((c) => ({ id: c.id, q: c.getBoundingClientRect() }))
      .filter((c) => c.q.width > 0 && c.q.height > 0 && meets(c.q, band));
    const rules = [];
    if (!core || core.isSuppressed() !== false) rules.push('busy');
    if (core && core.overlapsAd({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }) !== false) rules.push('ad');
    if (!open && need > room) rules.push('fit');
    if (f && !inside && keyboard && f.width > 0 && f.height > 0 && meets(f, r)) rules.push('focus');
    if (!inside && controls.length) rules.push('band');
    return {
      hidden: was, rules, top, open, sheet: box(r), band: box(band), need: Math.round(need), room: Math.round(room),
      inBand: controls.map((c) => c.id + ' ' + JSON.stringify(box(c.q))),
      focus: a ? a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') + (inside ? ' (in the sheet)' : '') + (keyboard ? ' :focus-visible' : '') : null,
      focusBox: box(f), ads: core && core.adRects ? (core.adRects() || []).map(box) : null
    };
  }, CONTROLS);
}

// Whether the sheet has settled: shown without a break for longer than its
// buttons ignore presses after it appears or moves (PRESS_GUARD_MS), with
// the same box in three frames running. Watched on the page's own frames
// for up to `limit` ms; false if it never settles shown.
function settled(page, limit) {
  return page.evaluate(([hold, lim]) => new Promise((resolve) => {
    const t0 = performance.now();
    let since = null;
    let last = '';
    let same = 0;
    const step = () => {
      const el = document.getElementById('utg-return');
      const now = performance.now();
      const shown = !!el && el.isConnected && !el.hidden;
      const q = shown ? el.getBoundingClientRect() : null;
      const key = q ? [q.left, q.top, q.right, q.bottom].map(Math.round).join() : '';
      since = shown ? (since === null ? now : since) : null;
      same = shown && key === last ? same + 1 : 0;
      last = key;
      if (shown && now - since >= hold && same >= 2) resolve(true);
      else if (now - t0 >= lim) resolve(false);
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), [PRESS_GUARD_MS + 100, limit || 3000]);
}

// The top sheet and what the page pins above it: the bar (`bar`, a
// selector) and whether it is stuck (fixed, or sticky with its top within
// 1px of its offset), the style tabs, what <html> carries for the sheet, and
// every target a finger or a pointer aims at in the sheet (its title, the
// close button, every action button and the steps' summary), probed with
// elementFromPoint at its centre and four inner corners.
function topLook(page, bar) {
  return page.evaluate((sel) => {
    const el = document.getElementById('utg-return');
    const html = document.documentElement;
    const R = (n) => {
      if (!n) return null;
      const q = n.getBoundingClientRect();
      return { left: q.left, top: q.top, right: q.right, bottom: q.bottom };
    };
    const b = document.querySelector(sel);
    const bcs = b ? getComputedStyle(b) : null;
    const br = R(b);
    const stuck = !!b && br.bottom - br.top > 0 && br.right - br.left > 0 &&
      (bcs.position === 'fixed' || (bcs.position === 'sticky' && Math.abs(br.top - parseFloat(bcs.top)) <= 1));
    const out = {
      y: Math.round(window.scrollY), bar: br, barStuck: stuck, barCss: bcs ? `${bcs.position} top ${bcs.top}` : null,
      tabs: R(document.getElementById('categoryTabs')),
      htmlTop: html.style.getPropertyValue('--utg-return-top').trim(), htmlH: html.style.getPropertyValue('--utg-return-h').trim(),
      htmlCls: ['utg-return-sheet-top', 'utg-return-sheet-bottom'].filter((c) => html.classList.contains(c)),
      pad: parseFloat(getComputedStyle(html).scrollPaddingTop) || 0,
      offers: (window.dataLayer || []).filter((x) => x && x.event === 'return_offer').length,
      sheet: null
    };
    if (!el) return out;
    out.sheet = {
      hidden: el.hidden, top: el.classList.contains('utg-return--top'), own: el.style.getPropertyValue('--utg-return-top').trim(),
      rect: el.hidden ? null : R(el), mech: el.getAttribute('data-mechanism'), missed: [], probed: 0
    };
    if (!el.hidden) {
      const targets = [el.querySelector('.utg-return-title'), el.querySelector('.utg-return-close')]
        .concat(Array.from(el.querySelectorAll('.utg-return-actions button, summary')));
      targets.forEach((n) => {
        if (!n) return;
        const q = n.getBoundingClientRect();
        if (!(q.width > 0 && q.height > 0)) return;
        out.sheet.probed += 1;
        const name = ((n.textContent || '').trim() || n.getAttribute('aria-label') || n.className).slice(0, 18);
        [[q.left + q.width / 2, q.top + q.height / 2], [q.left + 2, q.top + 2], [q.right - 2, q.top + 2], [q.left + 2, q.bottom - 2], [q.right - 2, q.bottom - 2]]
          .forEach(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            if (!hit || !el.contains(hit)) {
              out.sheet.missed.push(`${name} at ${Math.round(x)},${Math.round(y)} under ${hit ? hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') + (typeof hit.className === 'string' && hit.className.trim() ? '.' + hit.className.trim().split(/\s+/)[0] : '') : 'nothing'}`);
            }
          });
      });
    }
    return out;
  }, bar);
}

const meets = (a, b) => !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// How far a generator control is kept from the sheet's band where a check
// needs the sheet to show: the page's layout can still shift by a few
// pixels as its header and style-tab bar settle.
const CLEAR_PX = 24;

// The text box and the generator's controls against the sheet's band
// ([top, bottom] on screen): `ok` when the box is on screen below the
// header's bar (48px, plus 8) and above the band, and every control is at
// least CLEAR_PX clear of the band; `near` names the ones that are not.
function clearOfBand(page, band) {
  return page.evaluate(([sel, top, bottom, clear]) => {
    const q = document.getElementById('mainInput').getBoundingClientRect();
    const near = Array.from(document.querySelectorAll(sel)).filter((c) => {
      const r = c.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top < bottom + clear && r.bottom > top - clear;
    }).map((c) => '#' + c.id);
    return { y: Math.round(window.scrollY), top: q.top, bottom: q.bottom, near, ok: q.top >= 56 && q.bottom <= top - clear && near.length === 0 };
  }, [CONTROLS, band[0], band[1], CLEAR_PX]);
}

// ── 1. shipped off ────────────────────────────────────────────────────

// What a page shows of the module: everything the off states must leave alone.
function offState(page) {
  return page.evaluate(() => {
    const U = window.UltraTextGen || {};
    const keys = (st) => {
      try {
        return Object.keys(st).filter((k) => /^utg_return/.test(k));
      } catch (e) {
        return ['(refused)'];
      }
    };
    const unset = (v) => (v === undefined ? '(unset)' : v);
    return {
      globals: Object.keys(U).filter((k) => /^return/i.test(k)),
      idle: (window.__headerIdle || []).slice(),
      dom: window.__returnDom.slice(),
      card: !!document.querySelector('.utg-return, [id^="utg-return"]'),
      manifest: document.querySelectorAll('link[rel="manifest"]').length,
      rows: (window.dataLayer || []).filter((x) => x && typeof x.event === 'string' && x.event.indexOf('return_') === 0).length,
      keys: keys(window.localStorage).concat(keys(window.sessionStorage)),
      buffer: Array.isArray(U.returnBuffer), requested: unset(U.returnConfigRequested), config: !!U.returnConfig,
      mode: unset(U.returnMode), gate: unset(U.returnGate), core: !!U.returnCore
    };
  });
}

async function scenarioShippedOff() {
  section('1. Shipped off: nothing happens');
  // Two switches ship off, and each is inert alone: RETURN_LOADER_ON in
  // header.js (off: the loader does nothing at all, not even a buffer) and
  // `enabled` in return-config.js (off: the config file loads and stops).
  // Both are pinned off here, as shipped: the owner change that turns the
  // module on updates these checks with it. The config file read through an
  // empty hook ({} forces the loader and changes no setting) shows `enabled`
  // and the pilot list as shipped.
  let declared = null;
  try {
    const m = fs.readFileSync(path.join(ROOT, 'header.js'), 'utf8').match(/^ {2}const RETURN_LOADER_ON = (true|false);$/m);
    declared = m ? m[1] === 'true' : null;
  } catch (e) {
    declared = null;
  }
  check('S1 header.js ships its loader switch off (  const RETURN_LOADER_ON = false;)', declared === false, { declared });
  const probe = await openPage({ url: NON_PILOT[0], device: 'desktop', hook: {} });
  await waitConfig(probe.page);
  const shipped = await probe.page.evaluate(() => {
    const c = window.UltraTextGen.returnConfig;
    return { enabled: c.enabled, paths: (c.pilot && c.pilot.paths) || [] };
  });
  await probe.ctx.close();
  check('S1 return-config.js ships `enabled: false`', shipped.enabled === false, { enabled: shipped.enabled });
  const pilots = [PILOT_LIB, PILOT_GEN, PILOT_ES];
  const loaderHeard = (list) => list.filter((l) => l.on === 'document' && (l.type === 'utg:action' || l.type === 'utg:savedchange'));
  for (const url of pilots.concat(NON_PILOT)) {
    const wantPilot = pilots.indexOf(url) !== -1;
    check(`S1 ${url} is ${wantPilot ? '' : 'not '}a pilot page in the shipped list`, (shipped.paths.indexOf(url) !== -1) === wantPilot);
    // As a visitor gets it: no hook. Nothing of the module exists on the
    // page, a copy included: no request, element, namespace key, listener
    // (the loader's two are on document, for utg:action and
    // utg:savedchange) or idle callback.
    {
      const { ctx, page, rec } = await openPage({ url, device: 'desktop', idleProbe: true });
      await idle(page, 1200);
      await emitCopy(page);
      await idle(page, 600);
      const s = await offState(page);
      const files = returnFiles(rec);
      const heard = loaderHeard(await listenersFrom(page, '/header.js'));
      check(`S1 ${url} with no hook: no module file, element, global, listener, idle callback, row or stored key, no page error`,
        files.length === 0 && s.dom.length === 0 && s.globals.length === 0 && heard.length === 0 && s.idle.length === 0 &&
        !s.card && s.manifest === 0 && s.rows === 0 && s.keys.length === 0 && rec.errors.length === 0,
        { files, dom: s.dom, globals: s.globals, listeners: heard, idle: s.idle, rows: s.rows, keys: s.keys, errors: rec.errors });
      await ctx.close();
    }
    // The config switch off with the loader forced on through the hook: the
    // rollback switch. The same probes see the loader here, so the check
    // above can tell a page with the loader from one without.
    {
      const { ctx, page, rec } = await openPage({ url, device: 'desktop', idleProbe: true, hook: { config: { enabled: false } } });
      await waitConfig(page);
      await idle(page, 1200);
      await emitCopy(page);
      await idle(page, 600);
      const s = await offState(page);
      const files = returnFiles(rec);
      const heard = loaderHeard(await listenersFrom(page, '/header.js'));
      const how = 'config switch off (loader forced on)';
      check(`S1 ${url} ${how}: return-config.js is the only module file requested and the only element added`,
        files.join() === '/js/return/return-config.js' && s.dom.join() === 'script /js/return/return-config.js', { files, dom: s.dom });
      check(`S1 ${url} ${how}: the probes see the loader (its two listeners, its one idle callback, its namespace keys)`,
        heard.length === 2 && s.idle.length === 1 && s.globals.indexOf('returnBuffer') !== -1, { listeners: heard, idle: s.idle, globals: s.globals });
      check(`S1 ${url} ${how}: no card, no manifest link, no return row, no stored key`, !s.card && s.manifest === 0 && s.rows === 0 && s.keys.length === 0, s);
      check(`S1 ${url} ${how}: no mode decided, no page error`, s.mode === '(unset)' && s.gate === '(unset)' && !s.core && rec.errors.length === 0,
        { mode: s.mode, errors: rec.errors });
      await ctx.close();
    }
  }
  // The 404 page is served at any address: the loader recognises it by its
  // markup and stays out, even with the module forced on.
  const nf = await openPage({ url: '/404.html', device: 'desktop', hook: hook('post_success', FAST) });
  await idle(nf.page, 2500);
  const s = await nf.page.evaluate(() => ({
    buffer: !!(window.UltraTextGen && window.UltraTextGen.returnBuffer),
    config: !!(window.UltraTextGen && window.UltraTextGen.returnConfig),
    dom: window.__returnDom.slice()
  }));
  check('S1 /404.html (forced on): the loader stays out; nothing requested, buffered or added',
    !s.buffer && !s.config && returnFiles(nf.rec).length === 0 && s.dom.length === 0 && nf.rec.errors.length === 0,
    { s, files: returnFiles(nf.rec), errors: nf.rec.errors });
  await nf.ctx.close();
}

// ── 2. post-success sheet ─────────────────────────────────────────────

async function scenarioPostSuccess() {
  section('2. Post-success sheet on a pilot library page (Pixel 7, shipped timings)');
  const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'pixel', hook: hook('post_success') });
  await waitCore(page);
  await offerInstall(page, 'dismissed');
  const pre = await page.evaluate(() => ({
    bip: window.__bip,
    manifest: Array.from(document.querySelectorAll('link[rel="manifest"]')).map((l) => l.getAttribute('href')),
    touch: Array.from(document.querySelectorAll('link[rel="apple-touch-icon"]')).map((l) => l.getAttribute('href')),
    touchAfterManifest: (() => {
      const t = document.querySelector('link[rel="apple-touch-icon"]');
      const before = t && t.previousElementSibling;
      return !!before && before.matches('link[rel="manifest"]');
    })(),
    trigger: window.UltraTextGen.returnConfig.trigger
  }));
  check('S2 the install prompt is captured (default prevented); one manifest link and one Home Screen icon link added',
    pre.bip.prevented === true && pre.manifest.join() === '/manifests/en.webmanifest' &&
    pre.touch.join() === TOUCH_ICON_HREF, pre);
  check('S2 ... the Home Screen icon link sits right after the manifest link', pre.touchAfterManifest === true, pre);
  await page.evaluate(TIMELINE);
  await copyTile(page);
  await waitCard(page, true, 30000);
  const t = await page.evaluate(() => window.__rt);
  const delay = pre.trigger.delayMs;
  const dwell = pre.trigger.minDwellMs;
  const whole = (v) => (typeof v === 'number' ? Math.round(v) : v);
  const times = { copyAt: whole(t.copyAt), insertedAt: whole(t.insertedAt), visibleAt: whole(t.visibleAt), delayMs: delay, minDwellMs: dwell };
  check(`S2 the sheet is added no sooner than delayMs (${delay}) after the copy`, t.copyAt !== null && t.insertedAt >= t.copyAt + delay - 25, times);
  check(`S2 ... and no sooner than minDwellMs (${dwell}) into the page view`, t.insertedAt >= dwell - 25, times);
  check('S2 ... and on screen within 5s of being due', t.visibleAt !== null && t.visibleAt <= Math.max(t.copyAt + delay, dwell) + 5000, times);
  let c = await cardState(page);
  check('S2 the install card as a sheet: a region named by its title',
    c && c.mech === 'install' && /\butg-return--sheet\b/.test(c.cls) && c.role === 'region' && c.labelledby === 'utg-return-title' &&
    c.title === 'Add UltraTextGen to your apps', c);
  let rows = await rowsOf(page);
  const exp = pick(rows, 'return_exposure');
  check('S2 one return_exposure: no mechanism, page type library, arm rx1:post_success, locale en',
    exp.length === 1 && rowIs(exp[0], null, 'library', 'rx1:post_success', 'en'), rows.map(brief));
  const off = pick(rows, 'return_offer');
  check('S2 one return_offer (install, post_success)', off.length === 1 && rowIs(off[0], 'install', 'post_success', 'rx1:post_success', 'en'), rows.map(brief));

  await pressable(page);
  await page.locator('#utg-return .utg-return-btn--quiet').click();
  const closed = await attempt(() => waitGone(page));
  const st = await stored(page);
  const d = st.state && st.state.dismiss && st.state.dismiss.install;
  check(`S2 "Not now" removes the sheet, stores one dismissal until ${DISMISS_UNTIL} and quiets every offer as long`,
    closed && !!d && d.n === 1 && d.until === DISMISS_UNTIL && st.state.quiet === DISMISS_UNTIL, { closed, dismiss: d, quiet: st.state && st.state.quiet });
  rows = await rowsOf(page);
  const eng = pick(rows, 'return_engage');
  check('S2 one return_engage (install, dismiss)', eng.length === 1 && rowIs(eng[0], 'install', 'dismiss', 'rx1:post_success', 'en'), rows.map(brief));
  await checkRowsAndErrors('S2', page, rec);

  // The rest does not need the shipped wait: later navigations in this
  // browser get short timings through the hook.
  await ctx.addInitScript((h) => { window.__UTG_RETURN_TEST__ = h; }, hook('post_success', FAST));
  rec.reqs.length = 0;
  await page.reload({ waitUntil: 'load' });
  await waitCore(page);
  await offerInstall(page, 'dismissed');
  await copyTile(page);
  await page.waitForTimeout(1800);
  c = await cardState(page);
  rows = await rowsOf(page);
  check('S2 reload in the same tab, then a copy: no sheet, no UI file loaded, no row but none',
    !c && onlyScripts(rec) && rows.length === 0, { card: c, files: returnFiles(rec), rows: rows.map(brief) });

  const tab = await openPage({ ctx, url: PILOT_LIB });
  await waitCore(tab.page);
  await offerInstall(tab.page, 'dismissed');
  await copyTile(tab.page);
  await tab.page.waitForTimeout(1800);
  c = await cardState(tab.page);
  rows = await rowsOf(tab.page);
  check('S2 a new tab (a new session): the stored dismissal keeps the sheet away; no second exposure',
    !c && onlyScripts(tab.rec) && pick(rows, 'return_exposure').length === 0 && pick(rows, 'return_offer').length === 0,
    { card: c, files: returnFiles(tab.rec), rows: rows.map(brief) });
  check('S2 no page error after reload or in the new tab', rec.errors.length === 0 && tab.rec.errors.length === 0, rec.errors.concat(tab.rec.errors));
  await ctx.close();
}

// ── 2b. typed text ────────────────────────────────────────────────────

async function scenarioTypedText() {
  section('2b. Typed text stays out (generator pilot page, desktop Chrome)');
  const { ctx, page, rec } = await openPage({ url: PILOT_GEN, device: 'desktop', hook: hook('post_success', FAST) });
  await waitCore(page);
  await page.fill('#mainInput', SENTINEL);
  const btn = page.locator('#resultsGrid .copy-btn:not([disabled])').first();
  await btn.waitFor({ state: 'visible', timeout: 10000 });
  await btn.click();
  await waitCard(page, true);
  const c = await cardState(page);
  check('S2b after a generator copy: the bookmark sheet, with Ctrl + D on Windows', c && c.mech === 'bookmark' && c.kbd === 'Ctrl + D', c);
  await pressable(page);
  await page.locator('#utg-return .utg-return-btn--primary').click();
  const copied = await attempt(() => waitStatus(page, 'Link copied'));
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check('S2b "Copy page link" puts the clean canonical address on the clipboard and says so',
    copied && clip === 'https://ultratextgen.com' + PILOT_GEN, { copied, clip });
  const rows = await rowsOf(page);
  const eng = pick(rows, 'return_engage');
  check('S2b one return_engage (bookmark, accept)', eng.length === 1 && rowIs(eng[0], 'bookmark', 'accept', 'rx1:post_success', 'en'), rows.map(brief));
  const leak = await page.evaluate((s) => {
    const low = s.toLowerCase();
    const has = (v) => String(v || '').toLowerCase().indexOf(low) !== -1;
    const rows = (window.dataLayer || []).filter((x) => x && typeof x.event === 'string' && x.event.indexOf('return_') === 0);
    let ls = '';
    let ss = '';
    try { ls = window.localStorage.getItem('utg_return') || ''; } catch (e) { ls = ''; }
    try { ss = window.sessionStorage.getItem('utg_return_s') || ''; } catch (e) { ss = ''; }
    return {
      typed: has(document.getElementById('mainInput').value),
      rows: has(JSON.stringify(rows)), buffer: has(JSON.stringify(window.UltraTextGen.returnBuffer || [])),
      state: has(ls), session: has(ss), address: has(window.location.href)
    };
  }, SENTINEL);
  check('S2b the typed text is in no return row, buffered entry, stored record or the address',
    leak.typed && !leak.rows && !leak.buffer && !leak.state && !leak.session && !leak.address, leak);
  await checkRowsAndErrors('S2b', page, rec);
  await ctx.close();
}

// ── 3. inline card ────────────────────────────────────────────────────

async function scenarioInline() {
  section('3. Inline card (desktop Chrome)');
  const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'desktop', dsf: dsf(), hook: hook('inline') });
  await waitCore(page);
  const before = await page.evaluate(() => ({ y: window.scrollY, h1: document.querySelector('h1').getBoundingClientRect().top }));
  await waitCard(page, false, 20000);
  await page.waitForTimeout(500);
  const m = await page.evaluate(() => {
    const el = document.getElementById('utg-return');
    const r = el.getBoundingClientRect();
    return {
      cls: el.className, tag: el.tagName, mech: el.getAttribute('data-mechanism'), top: Math.round(r.top), vh: window.innerHeight,
      y: window.scrollY, h1: document.querySelector('h1').getBoundingClientRect().top,
      inNoGo: !!el.closest('#resultsGrid, #savedGrid, .flag-rows, .cta-card, footer')
    };
  });
  let rows = await rowsOf(page);
  const unseen = await listenersFrom(page, '/js/return/return-ui.js');
  check('S3 the bookmark card mounts in the page flow, as a section', /\butg-return--inline\b/.test(m.cls) && m.tag === 'SECTION' && m.mech === 'bookmark', m);
  check('S3 below the fold, and nothing on screen moved', m.top >= m.vh && m.y === before.y && Math.abs(m.h1 - before.h1) < 0.5, { m, before });
  check('S3 outside results, saved items, symbol rows, CTA cards and the footer', !m.inNoGo, m);
  check('S3 no return_offer while it is off screen', pick(rows, 'return_offer').length === 0, rows.map(brief));
  check('S3 mounted at load and not yet seen, the card adds no listener to window or document (an IntersectionObserver watches for it)',
    unseen.length === 0, unseen.map((l) => `${l.on} ${l.type}`));
  await page.evaluate(() => document.getElementById('utg-return').scrollIntoView({ block: 'center' }));
  await attempt(() => waitRows(page, 'return_offer', 1));
  await page.waitForTimeout(300);
  rows = await rowsOf(page);
  const off = pick(rows, 'return_offer');
  check('S3 one return_offer (bookmark, inline) once it is on screen', off.length === 1 && rowIs(off[0], 'bookmark', 'inline', 'rx1:inline', 'en'), rows.map(brief));
  const seenOn = (await listenersFrom(page, '/js/return/return-ui.js')).map((l) => `${l.on} ${l.type}`);
  check('S3 once seen, its one listener on window or document is the bookmark key (document keydown)', seenOn.join() === 'document keydown', seenOn);
  await shot(page, 'card-inline-bookmark-desktop.png');
  await page.keyboard.press('Control+KeyD');
  const thanked = await attempt(() => waitStatus(page, 'Thanks'));
  rows = await rowsOf(page);
  const act = pick(rows, 'return_activate');
  check('S3 Ctrl+D while it is on screen: "Thanks" and one return_activate (bookmark, shortcut)',
    thanked && act.length === 1 && rowIs(act[0], 'bookmark', 'shortcut', 'rx1:inline', 'en'), rows.map(brief));
  const st = await stored(page);
  check('S3 ... stored as activated today, by shortcut', !!st.state && st.state.act.bookmark === TODAY && st.state.actHow.bookmark === 'shortcut', st.state);
  check('S3 ... and the card closes', await attempt(() => waitGone(page, 6000)));
  const gone = (await listenersFrom(page, '/js/return/return-ui.js')).map((l) => `${l.on} ${l.type}`);
  check('S3 ... closed, nothing of return-ui.js is left listening on window or document', gone.length === 0, gone);
  await checkRowsAndErrors('S3', page, rec);
  await ctx.close();
}

// ── 4. control arm ────────────────────────────────────────────────────

async function scenarioControl() {
  section('4. Control arm');
  const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'desktop', hook: hook('control', FAST) });
  await waitCore(page);
  await copyTile(page);
  await page.waitForTimeout(2500); // past the inline wait and the post-success delay
  let rows = await rowsOf(page);
  const exp = pick(rows, 'return_exposure');
  check('S4 one return_exposure (library, rx1:control) and no other row',
    exp.length === 1 && rows.length === 1 && rowIs(exp[0], null, 'library', 'rx1:control', 'en'), rows.map(brief));
  const s = await page.evaluate(() => ({
    card: !!document.querySelector('.utg-return'),
    manifest: Array.from(document.querySelectorAll('link[rel="manifest"]')).map((l) => l.getAttribute('href')),
    touch: Array.from(document.querySelectorAll('link[rel="apple-touch-icon"]')).map((l) => l.getAttribute('href'))
  }));
  check('S4 no card and no UI file; the manifest and Home Screen icon links are added in every arm',
    !s.card && onlyScripts(rec) && s.manifest.join() === '/manifests/en.webmanifest' && s.touch.join() === TOUCH_ICON_HREF,
    { files: returnFiles(rec), s });
  const st = await stored(page);
  check('S4 the arm and the exposure date are stored',
    !!st.state && !!st.state.arm && st.state.arm.exp === 'rx1' && st.state.arm.name === 'control' && st.state.exposed.rx1 === TODAY, st.state);
  await checkRowsAndErrors('S4', page, rec);
  await page.reload({ waitUntil: 'load' });
  await waitCore(page);
  await idle(page, 400);
  rows = await rowsOf(page);
  check('S4 reload: no second exposure', pick(rows, 'return_exposure').length === 0, rows.map(brief));
  await ctx.close();

  const es = await openPage({ url: PILOT_ES, device: 'desktop', hook: hook('control', FAST) });
  await waitCore(es.page);
  await idle(es.page, 300);
  rows = await rowsOf(es.page);
  const e = pick(rows, 'return_exposure');
  const man = await es.page.evaluate(() => Array.from(document.querySelectorAll('link[rel="manifest"]')).map((l) => l.getAttribute('href')));
  check('S4 Spanish pilot page: exposure (library, locale es) and the Spanish manifest',
    e.length === 1 && rowIs(e[0], null, 'library', 'rx1:control', 'es') && man.join() === '/manifests/es.webmanifest', { rows: rows.map(brief), man });
  check('S4 Spanish pilot page: no page error', es.rec.errors.length === 0, es.rec.errors);
  await es.ctx.close();
}

// ── 5. ad guard ───────────────────────────────────────────────────────

async function scenarioAdGuard() {
  section('5. Ad guard on the post-success sheet');
  {
    const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'desktop', dsf: dsf(), hook: hook('post_success', FAST) });
    await waitCore(page);
    await emitCopy(page);
    await waitCard(page, true);
    await shot(page, 'sheet-desktop-no-anchor.png');
    const r = (await cardState(page)).rect;
    await addAd(page, 'return-test-ad', `z-index:50;left:${r.left + 40}px;top:${r.top - 30}px;width:${Math.max(60, r.right - r.left - 80)}px;height:60px;background:#fcd34d`);
    check('S5 desktop: hidden while an ad unit overlaps it', await attempt(() => waitHidden(page, true)));
    await shot(page, 'ad-guard-hidden.png');
    await removeAd(page, 'return-test-ad');
    check('S5 desktop: shown again once the ad unit is gone', await attempt(() => waitHidden(page, false)));
    await addAd(page, 'return-test-ad', 'z-index:50;left:0;top:120px;width:300px;height:250px;background:#fcd34d');
    await page.waitForTimeout(400);
    let c = await cardState(page);
    check('S5 desktop: stays shown beside an ad unit that does not touch it', !!c && !c.hidden, c);
    await removeAd(page, 'return-test-ad');
    await addAd(page, 'return-test-anchor', 'left:0;right:0;bottom:0;height:90px;z-index:2147483647', true);
    const moved = await attempt(() => page.waitForFunction(() => {
      const el = document.getElementById('utg-return');
      const h = getComputedStyle(document.documentElement).getPropertyValue('--utg-anchor-h').trim();
      return h === '90px' && !!el && !el.hidden && el.getBoundingClientRect().bottom <= window.innerHeight - 90 - 24 + 1;
    }, null, { timeout: 8000, polling: 50 }));
    c = await cardState(page);
    check('S5 desktop: with a displayed anchor ad the sheet sits 24px above it, shown', moved, c);
    await shot(page, 'sheet-desktop-anchor.png');
    check('S5 desktop: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'pixel', dsf: dsf(), hook: hook('post_success', FAST) });
    await waitCore(page);
    await offerInstall(page, 'accepted');
    await emitCopy(page);
    await waitCard(page, true);
    await shot(page, 'sheet-phone-no-anchor.png');
    await addAd(page, 'return-test-anchor', 'left:0;right:0;bottom:0;height:100px;z-index:2147483647', true);
    const top = await attempt(() => page.waitForFunction(() => {
      const el = document.getElementById('utg-return');
      return !!el && el.classList.contains('utg-return--top') && !el.hidden;
    }, null, { timeout: 8000, polling: 50 }));
    let c = await cardState(page);
    check('S5 phone: with a displayed anchor ad the sheet moves to the top, shown, clear of the ad',
      top && !!c && c.rect.top >= 0 && c.rect.bottom <= c.vh - 100 - 12, c);
    // On a phone the site header scrolls with the page, so at the top of
    // the page (where a generator's first results are copied) and part way
    // down it, the top placement must start 8px below whatever of the header
    // is still on screen, and 8px from the top once it has scrolled away
    // (the page is only ever scrolled down here, so the header's slide-in
    // bar never shows). The page's scroll-padding-top keeps a focused
    // control out from under it: that start, plus the sheet's height, plus
    // 6px. Measured after the guard's next frame. Pixel 7, 390x844, a 100px
    // anchor ad.
    for (const y of [0, 120, 400]) {
      await page.evaluate((to) => window.scrollTo(0, to), y);
      await page.waitForTimeout(250);
      const look = await measureCard(page);
      const at = await page.evaluate(() => {
        const h = document.querySelector('header.header');
        const el = document.getElementById('utg-return');
        const html = document.documentElement;
        return {
          headerBottom: h ? Math.round(h.getBoundingClientRect().bottom) : null,
          cardTop: el ? Math.round(el.getBoundingClientRect().top) : null,
          shown: !!el && !el.hidden && el.classList.contains('utg-return--top'),
          varTop: html.style.getPropertyValue('--utg-return-top').trim(),
          varH: html.style.getPropertyValue('--utg-return-h').trim(),
          padTop: parseFloat(getComputedStyle(html).scrollPaddingTop) || 0,
          scrollY: Math.round(window.scrollY)
        };
      });
      const start = Math.max(0, at.headerBottom === null ? 0 : at.headerBottom) + 8;
      check(`S5 phone (Pixel 7, scrolled ${y}px): the top sheet starts at ${start}px, 8px below what is left of the site header, and --utg-return-top says ${start}px`,
        at.shown && at.cardTop !== null && Math.abs(at.cardTop - start) <= 1 && at.varTop === start + 'px', at);
      check(`S5 phone (Pixel 7, scrolled ${y}px): scroll-padding-top is that start plus the sheet's height plus 6px`,
        at.varH !== '' && Math.abs(at.padTop - (start + parseFloat(at.varH) + 6)) <= 1, at);
      check(`S5 phone (Pixel 7, scrolled ${y}px): nothing drawn over the top sheet (title and every button answer elementFromPoint)`,
        !!look && look.problems.length === 0, { problems: look && look.problems, ...at });
      if (y === 0) await shot(page, 'sheet-phone-anchor.png');
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    c = await cardState(page);
    const r = c ? c.rect : { left: 0, top: 0, right: 0, bottom: 0 };
    await addAd(page, 'return-test-ad', `z-index:50;left:${r.left + 20}px;top:${r.bottom - 30}px;width:${Math.max(60, r.right - r.left - 40)}px;height:60px;background:#fcd34d`);
    check('S5 phone: hidden while an ad unit overlaps it at the top', await attempt(() => waitHidden(page, true)));
    await removeAd(page, 'return-test-ad');
    check('S5 phone: shown again once the ad unit is gone', await attempt(() => waitHidden(page, false)));
    c = await cardState(page);
    check('S5 phone: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  // On a generator page the top sheet starts 8px below what the page pins
  // at the top of the screen, so it can show in the results: below the
  // stuck style-tab bar (.category-section), and below the cursive page's
  // stuck section nav. While the text box is in its band, with the bar
  // still in its place in the flow, it stays hidden and writes no row.
  for (const device of ['iphone', 'pixel']) {
    await pinnedStart(device, PILOT_GEN, '.category-section');
    await pinnedStart(device, '/es/usecase/nombre-de-usuario/', '.category-section');
    await pinnedStart(device, '/category/cursive-fonts/', '.cursive-section-nav');
  }
}

// The post-success sheet in the top placement (390x844, a displayed 100px
// anchor ad) on a generator page whose `bar` sticks at the top: copied
// with the text box 100px down the screen (a style-tab bar's page only),
// then scrolled to where the bar is stuck. The relations are checked, not
// the pixels: the start is the stuck bar's bottom, rounded up, plus 8.
async function pinnedStart(device, url, bar) {
  const name = device === 'iphone' ? 'iPhone' : 'Pixel 7';
  const mech = device === 'iphone' ? 'install_ios' : 'install';
  const tag = `S5 ${name} 390x844, ${url}, a 100px anchor ad`;
  const { ctx, page, rec } = await openPage({ url, device, hook: hook('post_success', FAST) });
  try {
    await waitCore(page);
    if (device === 'pixel') await offerInstall(page, 'accepted');
    await addAd(page, 'return-test-anchor', 'left:0;right:0;bottom:0;height:100px;z-index:2147483647', true);
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--utg-anchor-h').trim() === '100px',
      null, { timeout: 8000, polling: 50 });
    let y;
    if (bar === '.category-section') {
      y = await page.evaluate(() => Math.round(document.getElementById('mainInput').getBoundingClientRect().top + window.scrollY - 100));
      await scrollTo(page, y);
      await emitCopy(page);
      await waitCard(page, false, 8000);
      await page.waitForTimeout(900); // past the copy's delay and the guard's next passes
      const a = await topLook(page, bar);
      const why = await whyHidden(page);
      check(`${tag}: copied with the text box 100px down the screen (scrolled ${a.y}px, the style-tab bar in its place, not stuck): the sheet stays hidden for the box in its band, no return_offer row, <html> carries no start and no placement class`,
        !!a.sheet && a.sheet.hidden && a.sheet.top && !a.barStuck && a.offers === 0 && a.htmlTop === '' && a.htmlH === '' && a.htmlCls.length === 0 &&
        why.rules.indexOf('band') !== -1 && why.inBand.some((s) => s.indexOf('mainInput ') === 0), { ...a, why });
      y = 1500;
    } else {
      y = await page.evaluate((q) => {
        const n = document.querySelector(q);
        return n ? Math.round(n.getBoundingClientRect().top + window.scrollY + 700) : null;
      }, bar);
      if (y === null) {
        check(`${tag}: the page has its ${bar}`, false, 'not found');
        return;
      }
    }
    await scrollTo(page, y);
    if (bar !== '.category-section') await emitCopy(page);
    const shown = await attempt(() => waitCard(page, true, 8000));
    const calm = shown && await settled(page, 4000);
    const b = await topLook(page, bar);
    const s = b.sheet || {};
    const start = b.bar ? Math.ceil(b.bar.bottom) + 8 : null;
    const r = s.rect;
    const what = bar === '.category-section' ? 'style-tab bar' : 'section nav';
    const where = `scrolled ${b.y}px, the ${what} (${bar}) stuck`;
    check(`${tag}, ${where}: the sheet shows at the top and settles there`,
      b.barStuck && shown && calm && s.top === true && !s.hidden && s.mech === mech, { ...b, why: s.hidden ? await whyHidden(page) : null });
    check(`${tag}, ${where}: the sheet starts 8px below the stuck ${what}'s bottom, rounded up (its own --utg-return-top and its box)`,
      start !== null && !!r && s.own === `${start}px` && Math.abs(r.top - start) <= 0.5, { start, own: s.own, rect: r, bar: b.bar });
    check(`${tag}, ${where}: the sheet meets neither the stuck ${what} nor #categoryTabs (where the page has them), and stays 12px clear of the anchor ad`,
      !!r && (bar !== '.category-section' || !!b.tabs) && !meets(r, b.bar) && !meets(r, b.tabs) && r.bottom <= PHONE.height - 100 - 12,
      { rect: r, bar: b.bar, tabs: b.tabs });
    check(`${tag}, ${where}: nothing drawn over the sheet: its title, close button, every action button and the steps' summary answer elementFromPoint at the centre and four inner corners`,
      !!r && s.probed >= 4 && s.missed.length === 0, { probed: s.probed, missed: s.missed });
    check(`${tag}, ${where}: <html> carries the sheet's start and utg-return-sheet-top, and scroll-padding-top is that start plus the sheet's height plus 6px`,
      !!r && b.htmlTop === s.own && b.htmlCls.join() === 'utg-return-sheet-top' && b.htmlH !== '' &&
      Math.abs(b.pad - (parseFloat(b.htmlTop) + parseFloat(b.htmlH) + 6)) <= 0.5, { htmlTop: b.htmlTop, htmlH: b.htmlH, htmlCls: b.htmlCls, pad: b.pad });
    check(`${tag}: exactly one return_offer row`, b.offers === 1, { offers: b.offers });
    check(`${tag}: no page error`, rec.errors.length === 0, rec.errors);
  } finally {
    await ctx.close();
  }
}

// ── 6. storage refused ────────────────────────────────────────────────

async function scenarioStorageBlocked() {
  section('6. Storage refused (the getters throw)');
  for (const url of [PILOT_LIB, NON_PILOT_LIB + PUSH_QUERY]) {
    const { ctx, page, rec } = await openPage({ url, device: 'desktop', blockStorage: true, hook: hook('post_success', FAST) });
    await waitConfig(page);
    await idle(page, 800);
    await emitCopy(page);
    await page.waitForTimeout(900);
    const s = await page.evaluate(() => {
      const U = window.UltraTextGen;
      return {
        mode: U.returnMode === undefined ? '(unset)' : U.returnMode, core: !!U.returnCore, dom: window.__returnDom.slice(),
        card: !!document.querySelector('.utg-return, [id^="utg-return"]'),
        rows: (window.dataLayer || []).filter((x) => x && typeof x.event === 'string' && x.event.indexOf('return_') === 0).length
      };
    });
    check(`S6 ${url}: no page error`, rec.errors.length === 0, rec.errors);
    check(`S6 ${url}: no mode, and return-core.js never requested`, s.mode === null && !s.core && returnFiles(rec).join() === '/js/return/return-config.js',
      { mode: s.mode, files: returnFiles(rec) });
    check(`S6 ${url}: nothing added to the page, no row`, s.dom.join() === 'script /js/return/return-config.js' && !s.card && s.rows === 0, s);
    await ctx.close();
  }
}

// ── 7. measure mode ───────────────────────────────────────────────────

async function scenarioMeasure() {
  section('7. Measure mode outside the pilot');
  {
    const { ctx, page, rec } = await openPage({ url: NON_PILOT_LIB, device: 'desktop', state: SEEDED, hook: hook(null) });
    await waitCore(page, 'measure');
    await idle(page, 500);
    let rows = await rowsOf(page);
    const visits = pick(rows, 'return_visit');
    check('S7 stored bookmark, direct visit: one return_visit (bookmark, inferred) with the stored arm',
      visits.length === 1 && rowIs(visits[0], 'bookmark', 'inferred', 'rx1:inline', 'en'), rows.map(brief));
    await copyTile(page);
    await page.waitForTimeout(400);
    await copyTile(page);
    await page.waitForTimeout(1200);
    rows = await rowsOf(page);
    const acts = pick(rows, 'return_action');
    check('S7 ... two copies: one return_action (bookmark, copy) for the session, and no other row',
      acts.length === 1 && rowIs(acts[0], 'bookmark', 'copy', 'rx1:inline', 'en') && rows.length === 2, rows.map(brief));
    const dom = await page.evaluate(() => window.__returnDom.slice());
    check('S7 ... nothing added to the page but the two module scripts; no UI, push or stylesheet file',
      dom.join() === 'script /js/return/return-config.js,script /js/return/return-core.js' && onlyScripts(rec), { dom, files: returnFiles(rec) });
    const st = await stored(page);
    check('S7 ... the record gains today as a visit day and nothing else',
      !!st.state && st.state.days.join() === `2026-12-01,${TODAY}` && st.state.arm.name === 'inline' && st.state.act.bookmark === '2026-12-01' &&
      Object.keys(st.state.dismiss).length === 0 && st.state.recent.length === 0, st.state);
    await checkRowsAndErrors('S7 stored record:', page, rec);

    // The notification tag stays in the address bar, so a bookmark saved on
    // a notification landing, or a link shared from one, carries it too. For
    // a visitor who never turned push on here it is not a push return, and
    // with a tag in the URL it is not a bookmark return either.
    const tab = await openPage({ ctx, url: NON_PILOT_LIB + PUSH_QUERY });
    await waitCore(tab.page, 'measure');
    await idle(tab.page, 500);
    await copyTile(tab.page);
    await tab.page.waitForTimeout(1200);
    rows = await rowsOf(tab.page);
    check('S7 the notification tag (new tab) for a visitor who never turned push on: no return_visit, no return_action',
      rows.length === 0, rows.map(brief));
    check('S7 ... no UI file, no page error', onlyScripts(tab.rec) && tab.rec.errors.length === 0, { files: returnFiles(tab.rec), errors: tab.rec.errors });
    await ctx.close();
  }
  {
    const { ctx, page, rec } = await openPage({ url: NON_PILOT_LIB + PUSH_QUERY, device: 'desktop', state: SEEDED_PUSH, hook: hook(null) });
    await waitCore(page, 'measure');
    await idle(page, 500);
    await copyTile(page);
    await page.waitForTimeout(1200);
    const rows = await rowsOf(page);
    const v = pick(rows, 'return_visit');
    const a = pick(rows, 'return_action');
    check('S7 a notification click from a visitor who turned push on here: one return_visit (push, confirmed) and one return_action (push, copy)',
      v.length === 1 && rowIs(v[0], 'push', 'confirmed', 'rx1:inline', 'en') && a.length === 1 && rowIs(a[0], 'push', 'copy', 'rx1:inline', 'en') &&
      rows.length === 2, rows.map(brief));
    check('S7 ... no UI file and no request to the push endpoint', onlyScripts(rec) && pushEndpointHits === 0,
      { files: returnFiles(rec), pushHits: pushEndpointHits });
    await checkRowsAndErrors('S7 push return:', page, rec);
    await ctx.close();
  }
  {
    const { ctx, page, rec } = await openPage({ url: NON_PILOT_LIB, device: 'desktop', hook: hook(null) });
    await waitConfig(page);
    await idle(page, 1200);
    const mode = await page.evaluate(() => window.UltraTextGen.returnMode);
    check('S7 no record, no tag: no mode, and return-core.js never requested', mode === null && returnFiles(rec).join() === '/js/return/return-config.js',
      { mode, files: returnFiles(rec) });
    await ctx.close();
  }
  // Nothing a row can come from: the gate stops before return-core.js. A
  // notification tag alone counts only for a visitor whose record shows push
  // turned on, and a record with nothing activated gives no row.
  for (const c of [
    { name: 'no record, the notification tag', url: NON_PILOT_LIB + PUSH_QUERY, state: null },
    { name: 'a record with nothing activated', url: NON_PILOT_LIB, state: SEEDED_NONE }
  ]) {
    const { ctx, page, rec } = await openPage({ url: c.url, device: 'desktop', state: c.state || undefined, hook: hook(null) });
    await waitConfig(page);
    await idle(page, 1200);
    await copyTile(page);
    await page.waitForTimeout(600);
    const mode = await page.evaluate(() => window.UltraTextGen.returnMode);
    const rows = await rowsOf(page);
    const st = await stored(page);
    check(`S7 ${c.name}: no mode, return-core.js never requested, no row`,
      mode === null && returnFiles(rec).join() === '/js/return/return-config.js' && rows.length === 0,
      { mode, files: returnFiles(rec), rows: rows.map(brief) });
    check(`S7 ... the stored record is left as it was, no page error`,
      JSON.stringify(st.state) === JSON.stringify(c.state) && rec.errors.length === 0, { state: st.state, errors: rec.errors });
    await ctx.close();
  }
  {
    const { ctx, page, rec } = await openPage({ url: APP_START, device: 'desktop', standalone: true, hook: hook(null) });
    await waitCore(page, 'measure');
    await idle(page, 500);
    let rows = await rowsOf(page);
    const v = pick(rows, 'return_visit');
    const a = pick(rows, 'return_activate');
    check('S7 first launch as an installed app: return_visit (pwa, confirmed) and return_activate (install, confirmed), no arm',
      v.length === 1 && rowIs(v[0], 'pwa', 'confirmed', null, 'en') && a.length === 1 && rowIs(a[0], 'install', 'confirmed', null, 'en'), rows.map(brief));
    const st = await stored(page);
    check('S7 ... a record is created for the install alone (no arm), and no manifest link is added',
      !!st.state && st.state.act.install === TODAY && st.state.actHow.install === 'confirmed' && st.state.arm === null &&
      (await page.evaluate(() => document.querySelectorAll('link[rel="manifest"]').length)) === 0, st.state);
    await checkRowsAndErrors('S7 installed app:', page, rec);
    await page.reload({ waitUntil: 'load' });
    await waitCore(page, 'measure');
    await idle(page, 500);
    rows = await rowsOf(page);
    check('S7 ... reload: no second activation and no second visit in the session', rows.length === 0, rows.map(brief));
    const tab = await openPage({ ctx, url: APP_START });
    await waitCore(tab.page, 'measure');
    await idle(tab.page, 500);
    rows = await rowsOf(tab.page);
    check('S7 ... a later launch (new session): return_visit (pwa, confirmed) only', rows.length === 1 && rowIs(rows[0], 'pwa', 'confirmed', null, 'en') &&
      rows[0].event === 'return_visit', rows.map(brief));
    await ctx.close();
  }
  {
    const { ctx, page, rec } = await openPage({ url: APP_START, device: 'iphone', standalone: true, hook: hook(null) });
    await waitCore(page, 'measure');
    await idle(page, 500);
    const rows = await rowsOf(page);
    const a = pick(rows, 'return_activate');
    check('S7 first launch from the iPhone Home Screen: return_activate (install_ios, confirmed)',
      a.length === 1 && rowIs(a[0], 'install_ios', 'confirmed', null, 'en'), rows.map(brief));
    check('S7 ... no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // An installed app opened on a pilot page: storage of its own, so no
    // arm, and a standalone window never draws one.
    const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'desktop', standalone: true, hook: hook('post_success', FAST) });
    await waitCore(page, 'full');
    await emitCopy(page);
    await page.waitForTimeout(1500);
    const rows = await rowsOf(page);
    const st = await stored(page);
    const card = await cardState(page);
    check('S7 installed app on a pilot page: no arm drawn, no exposure, no offer, no card',
      !card && !!st.state && st.state.arm === null && pick(rows, 'return_exposure').length === 0 && pick(rows, 'return_offer').length === 0 && onlyScripts(rec),
      { rows: rows.map(brief), arm: st.state && st.state.arm, files: returnFiles(rec) });
    check('S7 ... no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
}

// ── 8. one card per platform ──────────────────────────────────────────

// A post-success sheet on screen: the page opened with the hook, the
// install prompt offered if asked, scrolled first if asked, then one copy.
async function sheetOn(device, extra) {
  const o = Object.assign({ url: PILOT_LIB, device, hook: hook('post_success', FAST) }, extra || {});
  const opened = await openPage(o);
  await waitCore(opened.page);
  if (o.prompt) await offerInstall(opened.page, o.prompt);
  if (o.scroll) await scrollTo(opened.page, o.scroll);
  await emitCopy(opened.page);
  await waitCard(opened.page, true);
  return opened;
}

async function scenarioPlatforms() {
  section('8. One card per platform');
  {
    const { ctx, page, rec } = await sheetOn('iphone');
    const g = await page.evaluate(() => {
      const el = document.getElementById('utg-return');
      return {
        mech: el.getAttribute('data-mechanism'), title: el.querySelector('.utg-return-title').textContent.trim(),
        steps: el.querySelectorAll('.utg-return-steps .utg-return-glyph svg').length,
        more: el.querySelectorAll('.utg-return-note .utg-return-glyph svg').length
      };
    });
    check('S8 iPhone: the install_ios card, Share and Add to Home Screen drawn in the step, the menu dots in the note',
      g.mech === 'install_ios' && g.title === 'Add UltraTextGen to your Home Screen' && g.steps === 2 && g.more === 1, g);
    await pressable(page);
    await page.locator('#utg-return .utg-return-btn--primary').click();
    const thanked = await attempt(() => waitStatus(page, 'Thanks'));
    const rows = await rowsOf(page);
    const a = pick(rows, 'return_activate');
    const st = await stored(page);
    check('S8 iPhone: "Done" says thanks and records return_activate (install_ios, self_report)',
      thanked && a.length === 1 && rowIs(a[0], 'install_ios', 'self_report', 'rx1:post_success', 'en') && st.state.actHow.install_ios === 'self_report', rows.map(brief));
    check('S8 iPhone: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    const { ctx, page, rec } = await sheetOn('pixel', { prompt: 'accepted' });
    let c = await cardState(page);
    check('S8 Pixel 7 with the install prompt: the install card', !!c && c.mech === 'install', c);
    await pressable(page);
    await page.locator('#utg-return .utg-return-btn--primary').click();
    const installed = await attempt(() => waitStatus(page, 'Installed'));
    const bip = await page.evaluate(() => window.__bip);
    let rows = await rowsOf(page);
    const e = pick(rows, 'return_engage');
    check('S8 Pixel 7: "Install" calls the prompt once, inside the click, then says "Installed"',
      installed && bip.calls === 1 && bip.activation.join() === 'true', bip);
    check('S8 Pixel 7: accepted: one return_engage (install, accept), no activation yet',
      e.length === 1 && rowIs(e[0], 'install', 'accept', 'rx1:post_success', 'en') && pick(rows, 'return_activate').length === 0, rows.map(brief));
    await page.evaluate(() => {
      window.dispatchEvent(new Event('appinstalled'));
      window.dispatchEvent(new Event('appinstalled'));
    });
    await page.waitForTimeout(300);
    rows = await rowsOf(page);
    const a = pick(rows, 'return_activate');
    check('S8 Pixel 7: appinstalled (twice): one return_activate (install, confirmed)', a.length === 1 && rowIs(a[0], 'install', 'confirmed', 'rx1:post_success', 'en'),
      rows.map(brief));
    await checkRowsAndErrors('S8 Pixel 7:', page, rec);
    await ctx.close();
  }
  {
    const { ctx, page, rec } = await sheetOn('desktop');
    const c = await cardState(page);
    check('S8 Windows Chrome, no install prompt: the bookmark card with Ctrl + D',
      !!c && c.mech === 'bookmark' && c.kbd === 'Ctrl + D' && c.buttons.join('|') === 'Copy page link|I saved it|Not now|Close', c);
    await pressable(page);
    await page.locator('#utg-return .utg-return-btn--secondary').click();
    const thanked = await attempt(() => waitStatus(page, 'Thanks'));
    const rows = await rowsOf(page);
    const a = pick(rows, 'return_activate');
    check('S8 Windows Chrome: "I saved it" says thanks and records return_activate (bookmark, self_report)',
      thanked && a.length === 1 && rowIs(a[0], 'bookmark', 'self_report', 'rx1:post_success', 'en'), rows.map(brief));
    check('S8 Windows Chrome: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // One "Not now" holds every offer back, not only the one refused: the
    // bookmark card, next in line on this browser, stays away too.
    const { ctx, page, rec } = await sheetOn('desktop', { prompt: 'dismissed' });
    let c = await cardState(page);
    check('S8 Windows Chrome with the install prompt: the install card comes first', !!c && c.mech === 'install', c);
    await pressable(page);
    await page.locator('#utg-return .utg-return-btn--quiet').click();
    const closed = await attempt(() => waitGone(page));
    const st = await stored(page);
    const d = st.state && st.state.dismiss && st.state.dismiss.install;
    check(`S8 ... "Not now" stores the dismissal and quiets every offer until ${DISMISS_UNTIL}`,
      closed && !!d && d.until === DISMISS_UNTIL && st.state.quiet === DISMISS_UNTIL, st.state);
    const tab = await openPage({ ctx, url: PILOT_LIB });
    await waitCore(tab.page);
    await emitCopy(tab.page);
    await tab.page.waitForTimeout(1500);
    c = await cardState(tab.page);
    const rows = await rowsOf(tab.page);
    check('S8 ... a new tab, a copy, no install prompt: no bookmark card either, and no offer row',
      !c && pick(rows, 'return_offer').length === 0, { card: c, rows: rows.map(brief) });
    check('S8 ... no page error', rec.errors.length === 0 && tab.rec.errors.length === 0, rec.errors.concat(tab.rec.errors));
    await ctx.close();
  }
  {
    // Experiment 2's settings (push and follow on) for a reader who has not
    // turned notifications on, in the post-success arm (no toolbar list). The
    // follow card may only say it notifies once push is on, so either it has
    // an honest sentence here or the next mechanism is offered: a chosen
    // offer that no card can show must never leave the page with nothing.
    const config = Object.assign({}, FAST, {
      mechanisms: { order: ['follow', 'bookmark'], enabled: { follow: true, bookmark: true } },
      push: { enabled: true, vapidPublicKey: DUMMY_VAPID }
    });
    const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'desktop', notifications: true, hook: hook('post_success', config) });
    await waitCore(page);
    await emitCopy(page);
    await attempt(() => waitCard(page, true, 6000));
    const c = await cardState(page);
    const why = await page.evaluate(() => {
      const core = window.UltraTextGen.returnCore;
      const x = core.ctx && core.ctx();
      return { selected: core.select ? core.select() : null, followBody: x ? x.followBody : null };
    });
    check('S8 collection page, push configured but not turned on (post-success arm): a card is shown, follow or the next in line, never nothing',
      !!c && (c.mech === 'follow' || c.mech === 'bookmark'), { card: c, why });
    check('S8 ... no request to the push endpoint, no page error', pushEndpointHits === 0 && rec.errors.length === 0,
      { pushHits: pushEndpointHits, errors: rec.errors });
    await ctx.close();
  }
  {
    // A push key no push service could take (BKEY): push is not offered at
    // all, so the visitor's one permission prompt is never spent on it, and
    // the next mechanism in line shows instead. The well-formed key is the
    // control: section 9's push cells show the push card with it.
    const config = Object.assign({}, FAST, {
      mechanisms: { order: ['push', 'bookmark'], enabled: { push: true, bookmark: true } },
      push: { enabled: true, vapidPublicKey: BAD_VAPID }
    });
    const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'desktop', notifications: true, hook: hook('post_success', config) });
    await waitCore(page);
    await emitCopy(page);
    await attempt(() => waitCard(page, true, 6000));
    const c = await cardState(page);
    const asked = await page.evaluate(() => ({
      permission: window.__returnTestPermissionAsked || 0, subscribe: window.__returnTestPushSubscribe || 0,
      selected: window.UltraTextGen.returnCore.select()
    }));
    const rows = await rowsOf(page);
    check('S8 a malformed push key (BKEY): no push card (the bookmark card instead), no permission request, return-push.js never loaded',
      !!c && c.mech === 'bookmark' && asked.selected === 'bookmark' && asked.permission === 0 && asked.subscribe === 0 &&
      returnFiles(rec).indexOf('/js/return/return-push.js') === -1 && pick(rows, 'return_offer').every((r) => r.mechanism !== 'push'),
      { card: c, asked, files: returnFiles(rec), rows: rows.map(brief) });
    check('S8 ... no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    const { ctx, page, rec } = await sheetOn('macChrome');
    const c = await cardState(page);
    check('S8 Mac Chrome: the bookmark card with ⌘ + D', !!c && c.mech === 'bookmark' && c.kbd === '⌘ + D' && rec.errors.length === 0, { c, errors: rec.errors });
    await ctx.close();
  }
  {
    const { ctx, page, rec } = await sheetOn('macSafari');
    const c = await cardState(page);
    check('S8 Mac Safari 18: the install_mac card (Add to Dock)',
      !!c && c.mech === 'install_mac' && c.title === 'Add UltraTextGen to your Dock' && /File, then Add to Dock/.test(c.body || '') && rec.errors.length === 0,
      { c, errors: rec.errors });
    await ctx.close();
  }
  {
    // Arabic has no strings for the card: the experiment runs, nothing shows.
    const { ctx, page, rec } = await openPage({
      url: '/ar/', device: 'desktop',
      hook: hook('post_success', Object.assign({}, FAST, { locales: ['en', 'ar'], pilot: { paths: ['/ar/'] } }))
    });
    await waitCore(page);
    await emitCopy(page);
    await page.waitForTimeout(1500);
    const rows = await rowsOf(page);
    const e = pick(rows, 'return_exposure');
    const c = await cardState(page);
    check('S8 Arabic page in the pilot: exposure (home, ar), then no card and no return_offer: no strings, no card',
      !c && e.length === 1 && rowIs(e[0], null, 'home', 'rx1:post_success', 'ar') && pick(rows, 'return_offer').length === 0, { card: c, rows: rows.map(brief) });
    check('S8 Arabic page: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  for (const [device, size] of [['desktop', 'desktop'], ['iphone', 'phone']]) {
    const { ctx, page, rec } = await sheetOn(device, { rtl: true, dsf: dsf() });
    await page.waitForTimeout(250);
    const m = await page.evaluate(() => {
      const el = document.getElementById('utg-return');
      const box = (s) => {
        const n = el.querySelector(s);
        return n ? n.getBoundingClientRect() : null;
      };
      const mid = (r) => (r.left + r.right) / 2;
      const card = el.getBoundingClientRect();
      const icon = box('.utg-return-icon');
      const main = box('.utg-return-main');
      const close = box('.utg-return-close');
      const kbd = el.querySelector('.utg-return-kbd');
      return {
        mech: el.getAttribute('data-mechanism'), dir: el.getAttribute('dir'),
        iconRight: !!icon && !!main && icon.left >= main.right - 1,
        closeLeft: !!close && mid(close) < mid(card),
        kbdLtr: kbd ? kbd.getAttribute('dir') === 'ltr' : null
      };
    });
    const look = await measureCard(page);
    check(`S8 right to left (${size}): the ${m.mech} card mirrors: icon on the right, close on the left${m.kbdLtr === null ? '' : ', keys left to right'}`,
      m.dir === 'rtl' && m.iconRight && m.closeLeft && m.kbdLtr !== false && !!look && look.problems.length === 0 && rec.errors.length === 0,
      { m, problems: look && look.problems, errors: rec.errors });
    await shot(page, `card-${m.mech}-rtl-${size}.png`);
    await ctx.close();
  }
}

// ── 9. every card, light and dark, phone and desktop ──────────────────

function cellSetup(mech, size) {
  const phone = size === 'phone';
  switch (mech) {
    case 'install': return { device: phone ? 'pixel' : 'desktop', prompt: 'accepted' };
    case 'install_ios': return { device: phone ? 'iphone' : 'ipad' };
    case 'install_mac': return { device: phone ? 'narrowSafariMac' : 'macSafari' };
    case 'bookmark': return { device: phone ? 'narrowChrome' : 'desktop' };
    case 'push': return { device: phone ? 'pixel' : 'desktop', notifications: true, config: { push: { enabled: true, vapidPublicKey: DUMMY_VAPID } } };
    // The follow card says what following does here, and in a post-success
    // sheet that is notifications already on (the toolbar's list shows only
    // in the inline arm). Only follow is in order.
    case 'follow': return {
      device: phone ? 'pixel' : 'desktop', state: SEEDED_PUSH_ON, session: SESSION_CHECKED,
      config: { push: { enabled: true, vapidPublicKey: DUMMY_VAPID } }
    };
    default: throw new Error(`no setup for ${mech}`);
  }
}

async function cardCell(mech, theme, size) {
  const setup = cellSetup(mech, size);
  const label = `S9 ${mech} ${theme} ${size}`;
  const config = Object.assign({}, FAST, { mechanisms: { order: [mech], enabled: { [mech]: true } } }, setup.config || {});
  let ctx = null;
  try {
    const opened = await openPage({
      url: PILOT_LIB, device: setup.device, dark: theme === 'dark', notifications: !!setup.notifications, dsf: dsf(),
      state: setup.state, session: setup.session, hook: hook('post_success', config)
    });
    ctx = opened.ctx;
    const { page, rec } = opened;
    await waitCore(page);
    if (setup.prompt) await offerInstall(page, setup.prompt);
    await emitCopy(page);
    await waitCard(page, true);
    await page.waitForTimeout(250);
    const m = await measureCard(page);
    const problems = m ? m.problems.slice() : ['no card'];
    if (m && m.mech !== mech) problems.push(`the card is ${m.mech}`);
    const dark = await page.evaluate(() => document.body.classList.contains('dark-mode'));
    if (dark !== (theme === 'dark')) problems.push(`dark mode is ${dark ? 'on' : 'off'}`);
    if (rec.errors.length) problems.push('page errors: ' + rec.errors.join(' / '));
    if (mech === 'push' || mech === 'follow') {
      const calls = await page.evaluate(() => window.__returnTestPushSubscribe || 0);
      if (calls) problems.push('PushManager subscribe was called');
    }
    check(`${label}: on screen, nothing clipped, named buttons, touch targets, contrast`, problems.length === 0, problems.join('; '));
    await shot(page, `card-${mech}-${theme}-${size}.png`);
  } catch (e) {
    check(`${label}: rendered`, false, String((e && e.message) || e).split('\n')[0]);
  } finally {
    if (ctx) await ctx.close().catch(() => {});
  }
}

async function scenarioCards() {
  section('9. Every card in light and dark, phone (390x844) and desktop (1280x900)');
  const cells = [];
  for (const mech of OFFER_MECHS) for (const theme of ['light', 'dark']) for (const size of ['phone', 'desktop']) cells.push([mech, theme, size]);
  const queue = cells.slice();
  const worker = async () => {
    while (queue.length) {
      const [mech, theme, size] = queue.shift();
      await cardCell(mech, theme, size);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}

// ── 10. consent messages ──────────────────────────────────────────────

// Funding Choices' consent message is added to body inside a root of its
// own (.fc-consent-root, or .fc-ab-root). Each case puts one there, as a
// visitor would meet it, before the qualifying copy.
const CONSENT = {
  dialog: (cls) => `<div class="${cls}" id="return-test-consent" role="dialog" aria-modal="true" ` +
    'style="position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.5)"></div>',
  invisible: '<div class="fc-consent-root" id="return-test-consent" role="dialog" aria-modal="true" ' +
    'style="position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.5);visibility:hidden"></div>',
  widget: '<div class="fc-consent-root" id="return-test-consent"><div style="position:fixed;left:12px;bottom:12px;' +
    'width:180px;height:40px;z-index:2147483647;background:#fff">Privacy and cookie settings</div></div>',
  overlay: '<div class="fc-consent-root" id="return-test-consent"><div style="position:fixed;inset:0;z-index:2147483646;' +
    'background:rgba(0,0,0,.4)"></div><div style="position:fixed;left:440px;top:200px;z-index:2147483647">' +
    '<div role="dialog" style="width:400px;height:300px;background:#fff">Consent</div></div></div>',
  ariaRoot: '<div class="fc-consent-root" id="return-test-consent" role="dialog" aria-modal="true">' +
    '<div style="position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.4)"></div></div>',
  banner: '<div class="fc-consent-root" id="return-test-consent"><div style="position:fixed;left:0;right:0;bottom:0;' +
    'height:100px;z-index:2147483647;background:#fff">Consent</div></div>'
};

async function consentCase(label, url, scroll, html, suppresses) {
  const { ctx, page, rec } = await openPage({ url, device: 'desktop', hook: hook('post_success', FAST) });
  try {
    await waitCore(page);
    if (scroll) await scrollTo(page, scroll);
    await page.evaluate((h) => document.body.insertAdjacentHTML('beforeend', h), html);
    await frames(page, 2);
    const during = await page.evaluate(() => window.UltraTextGen.returnCore.isSuppressed());
    await emitCopy(page);
    if (suppresses) {
      await page.waitForTimeout(1200);
      const c = await cardState(page);
      let rows = await rowsOf(page);
      check(`S10 ${label}: suppressed while it is there; a copy shows no sheet and writes no return_offer`,
        during === true && (!c || c.hidden) && pick(rows, 'return_offer').length === 0, { suppressed: during, card: c, rows: rows.map(brief) });
      await page.evaluate(() => document.getElementById('return-test-consent').remove());
      await frames(page, 2);
      const after = await page.evaluate(() => window.UltraTextGen.returnCore.isSuppressed());
      await emitCopy(page);
      const shown = await attempt(() => waitCard(page, true, 6000));
      await page.waitForTimeout(200);
      rows = await rowsOf(page);
      const off = pick(rows, 'return_offer');
      check(`S10 ${label}: once it is gone, the next copy shows the sheet with exactly one return_offer (bookmark, post_success)`,
        after === false && shown && off.length === 1 && rowIs(off[0], 'bookmark', 'post_success', 'rx1:post_success', 'en'),
        { suppressed: after, shown, rows: rows.map(brief) });
    } else {
      const shown = await attempt(() => waitCard(page, true, 6000));
      await page.waitForTimeout(200);
      const rows = await rowsOf(page);
      const off = pick(rows, 'return_offer');
      check(`S10 ${label}: not suppressed; a copy shows the sheet with exactly one return_offer (bookmark, post_success)`,
        during === false && shown && off.length === 1 && rowIs(off[0], 'bookmark', 'post_success', 'rx1:post_success', 'en'),
        { suppressed: during, shown, rows: rows.map(brief) });
    }
    check(`S10 ${label}: no page error`, rec.errors.length === 0, rec.errors);
  } finally {
    await ctx.close();
  }
}

async function scenarioConsent() {
  section('10. Consent messages (desktop Chrome, 1280x900, post-success arm)');
  // On the generator page, scrolled to its results so its own controls are
  // out of the sheet's band.
  await consentCase(`${PILOT_GEN} a visible consent dialog (.fc-consent-root, full screen, aria-modal)`, PILOT_GEN, 900, CONSENT.dialog('fc-consent-root'), true);
  await consentCase(`${PILOT_GEN} the same as .fc-ab-root`, PILOT_GEN, 900, CONSENT.dialog('fc-ab-root'), true);
  await consentCase(`${PILOT_GEN} a consent root left full size but visibility:hidden`, PILOT_GEN, 900, CONSENT.invisible, false);
  await consentCase(`${PILOT_LIB} a consent root holding only a 180x40 settings widget`, PILOT_LIB, 0, CONSENT.widget, false);
  await consentCase(`${PILOT_LIB} a consent root with no box of its own around a full-screen overlay and a dialog without aria-modal`, PILOT_LIB, 0, CONSENT.overlay, true);
  await consentCase(`${PILOT_LIB} a consent root marked aria-modal with no box of its own, around a full-screen overlay`, PILOT_LIB, 0, CONSENT.ariaRoot, true);
  await consentCase(`${PILOT_LIB} a consent root holding a full-width 100px bottom banner`, PILOT_LIB, 0, CONSENT.banner, true);
}

// ── 11. quiet date ────────────────────────────────────────────────────

const INSTALL_FIRST = Object.assign({}, FAST, { mechanisms: { order: ['install', 'bookmark'], enabled: { install: true, bookmark: true } } });

// What a page offers: a card, the core's choice, return_offer rows.
function offerLook(page) {
  return page.evaluate(() => {
    const el = document.getElementById('utg-return');
    return {
      card: el ? el.getAttribute('data-mechanism') : null,
      selected: window.UltraTextGen.returnCore.select(),
      offers: (window.dataLayer || []).filter((x) => x && x.event === 'return_offer').map((x) => x.return_mechanism)
    };
  });
}

// An inline card scrolled into view, then its return_offer row awaited.
async function seeInline(page) {
  await waitCard(page, false, 20000);
  await page.evaluate(() => document.getElementById('utg-return').scrollIntoView({ block: 'center' }));
  await attempt(() => waitRows(page, 'return_offer', 1));
  await page.waitForTimeout(300);
}

async function scenarioQuiet() {
  section('11. One "Not now" quiets every offer until its date; one return_offer per mechanism per session');
  let saved = null;
  {
    const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'desktop', hook: hook('post_success', INSTALL_FIRST) });
    await waitCore(page);
    await emitCopy(page);
    await pressable(page);
    const c = await cardState(page);
    await page.locator('#utg-return .utg-return-btn--quiet').click();
    await attempt(() => waitGone(page));
    let st = await stored(page);
    check(`S11 page 1: the bookmark sheet, "Not now": the dismissal and the quiet date ${DISMISS_UNTIL} stored`,
      !!c && c.mech === 'bookmark' && !!st.state && st.state.quiet === DISMISS_UNTIL && !!st.state.dismiss.bookmark && !st.state.dismiss.install,
      { card: c && c.mech, state: st.state });
    // Page 2 in the same tab, inline arm, with the install prompt on offer:
    // install was never refused, so only the quiet date can keep it away.
    await ctx.addInitScript((h) => { window.__UTG_RETURN_TEST__ = h; }, hook('inline', INSTALL_FIRST));
    rec.reqs.length = 0;
    await page.goto(BASE + '/library/instagram-symbols/', { waitUntil: 'load' });
    await waitCore(page);
    await offerInstall(page, 'dismissed');
    await emitCopy(page);
    await page.waitForTimeout(2500);
    const p2 = await offerLook(page);
    check('S11 page 2, same tab (inline arm, install prompt offered): no card of any mechanism, no return_offer, no UI file loaded',
      p2.card === null && p2.selected === null && p2.offers.length === 0 && onlyScripts(rec), { ...p2, files: returnFiles(rec) });
    check('S11 ... no page error', rec.errors.length === 0, rec.errors);
    st = await stored(page);
    saved = st.state;
    await ctx.close();
  }
  // Later visits: a fresh browser session carrying the stored record, the
  // date set through the hook. Quiet up to and including the day before
  // the stored date; on that date an offer shows again.
  for (const [day, back] of [['2026-12-09', false], ['2026-12-21', false], [DISMISS_UNTIL, true]]) {
    const { ctx, page, rec } = await openPage({
      url: '/library/instagram-symbols/', device: 'desktop', state: saved, hook: Object.assign(hook('inline', INSTALL_FIRST), { now: day })
    });
    await waitCore(page);
    await offerInstall(page, 'dismissed');
    if (back) await seeInline(page);
    else await page.waitForTimeout(2500);
    const look = await offerLook(page);
    if (back) {
      check(`S11 ${day} (the stored date): an offer shows again, the install card, with its return_offer`,
        look.card === 'install' && look.offers.join() === 'install', look);
    } else {
      check(`S11 ${day}, a new session: still no card and no return_offer`, look.card === null && look.selected === null && look.offers.length === 0, look);
    }
    check(`S11 ${day}: no page error`, rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // One session, three pages, inline arm. Bookmark is offered on the
    // first; leaving it unanswered gives it a short cooldown, so the second
    // offers install (the prompt is on offer there): a row for each. Leaving
    // the second gives install the same cooldown; it is cleared by hand as
    // the third page starts, so install shows again there and writes no
    // second row.
    const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'desktop', hook: hook('inline', INSTALL_FIRST) });
    await waitCore(page);
    await seeInline(page);
    const first = await offerLook(page);
    await page.goto(BASE + '/library/instagram-symbols/', { waitUntil: 'load' });
    await waitCore(page);
    await offerInstall(page, 'dismissed');
    await seeInline(page);
    const second = await offerLook(page);
    let st = await stored(page);
    check('S11 two mechanisms in one session: bookmark on one page, install on the next, one return_offer each',
      first.card === 'bookmark' && first.offers.join() === 'bookmark' && second.card === 'install' && second.offers.join() === 'install' &&
      !!st.session && (st.session.offered || []).join() === 'bookmark,install', { first, second, session: st.session });
    await ctx.addInitScript(() => {
      if (location.pathname !== '/library/music-symbols/') return;
      try {
        const s = JSON.parse(window.localStorage.getItem('utg_return'));
        if (s && s.dismiss) delete s.dismiss.install;
        window.localStorage.setItem('utg_return', JSON.stringify(s));
      } catch (e) { /* left as it is */ }
    });
    await page.goto(BASE + '/library/music-symbols/', { waitUntil: 'load' });
    await waitCore(page);
    await offerInstall(page, 'dismissed');
    await waitCard(page, false, 20000);
    await page.evaluate(() => document.getElementById('utg-return').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(1500);
    const third = await offerLook(page);
    st = await stored(page);
    check('S11 the same mechanism again in that session: the install card shows and writes no second return_offer',
      third.card === 'install' && third.offers.length === 0 && (st.session.offered || []).join() === 'bookmark,install', { third, session: st.session });
    check('S11 ... no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
}

// ── 12. bookmark ──────────────────────────────────────────────────────

async function scenarioBookmark() {
  section('12. Bookmark: only on a clean address; its main button names the page link in every pilot language');
  for (const [query, offered] of [['?utm_source=x', false], ['', true]]) {
    const { ctx, page, rec } = await openPage({ url: PILOT_LIB + query, device: 'desktop', hook: hook('post_success', FAST) });
    await waitCore(page);
    await emitCopy(page);
    const shown = await attempt(() => waitCard(page, true, offered ? 6000 : 2500));
    const look = await offerLook(page);
    if (offered) {
      check(`S12 desktop Chrome, ${PILOT_LIB} with no query: the bookmark sheet and its return_offer`,
        shown && look.card === 'bookmark' && look.selected === 'bookmark' && look.offers.join() === 'bookmark', look);
    } else {
      check(`S12 desktop Chrome, ${PILOT_LIB}${query}: no bookmark card (no card at all) and no return_offer`,
        !shown && look.card === null && look.selected === null && look.offers.length === 0, look);
    }
    check(`S12 ${PILOT_LIB}${query || ' (no query)'}: no page error`, rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  for (const [lang, url, label] of COPY_PAGE_LINK) {
    const { ctx, page, rec } = await sheetOn('desktop', { url });
    const c = await cardState(page);
    check(`S12 ${lang} (${url}): the bookmark sheet's main button reads "${label}"`,
      !!c && c.mech === 'bookmark' && c.buttons[0] === label && rec.errors.length === 0, { card: c, errors: rec.errors });
    await ctx.close();
  }
}

// ── 13. follow ────────────────────────────────────────────────────────

const FOLLOW_TOPIC = 'c:library/discord-symbols';
// Follow and the toolbar on, through the hook: in the inline arm the follow
// card says the page joins the visitor's list.
const FOLLOW_INLINE = Object.assign({}, FAST, { toolbar: { enabled: true }, mechanisms: { order: ['follow'], enabled: { follow: true } } });

// The follow card's Follow or Unfollow button and the saved store, read
// after every press.
function followState(page) {
  return page.evaluate(() => {
    const el = document.getElementById('utg-return');
    const b = el ? Array.from(el.querySelectorAll('button')).find((x) => /^(Follow|Unfollow)$/.test(x.textContent.trim())) : null;
    const status = el ? el.querySelector('.utg-return-status') : null;
    let items = [];
    try { items = JSON.parse(window.localStorage.getItem('utg_saved_items') || '[]'); } catch (e) { items = []; }
    return {
      button: b ? b.textContent.trim() : null,
      status: status && !status.hidden ? status.textContent.trim() : null,
      follows: items.filter((r) => r && r.type === 'follow').map((r) => r.value),
      others: items.filter((r) => r && r.type !== 'follow')
    };
  });
}

async function waitFollowButton(page, text) {
  return attempt(() => page.waitForFunction((t) => {
    const el = document.getElementById('utg-return');
    return !!el && Array.from(el.querySelectorAll('button')).some((x) => x.textContent.trim() === t);
  }, text, { timeout: 5000, polling: 50 }));
}

// Which button each click landed on, as the page saw it.
async function recordClicks(page) {
  await page.evaluate(() => {
    window.__clicks = [];
    document.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('#utg-return button') : null;
      window.__clicks.push(b ? b.textContent.trim() : '(outside)');
    }, true);
  });
}

const followRows = (rows) => ({
  activate: pick(rows, 'return_activate').filter((r) => r.mechanism === 'follow').length,
  unsubscribe: pick(rows, 'return_unsubscribe').filter((r) => r.mechanism === 'follow').length
});

async function followCard(device, extra) {
  const opened = await openPage(Object.assign({ url: PILOT_LIB, device, saved: SAVED_ITEMS, hook: hook('inline', FOLLOW_INLINE) }, extra || {}));
  await waitCore(opened.page);
  await seeInline(opened.page);
  await recordClicks(opened.page);
  return opened;
}

const buttonNamed = (page, name) => page.locator('#utg-return button').filter({ hasText: new RegExp('^' + name + '$') });

async function scenarioFollow() {
  section('13. Follow (a library collection page; follow and the toolbar on through the hook)');
  {
    // Four presses, the state read back after each (an even number, so the
    // last state is the first one again).
    const { ctx, page, rec } = await followCard('desktop');
    const steps = [['Follow', 'Unfollow', true], ['Unfollow', 'Follow', false], ['Follow', 'Unfollow', true], ['Unfollow', 'Follow', false]];
    let n = 0;
    for (const [press, next, following] of steps) {
      n += 1;
      await page.waitForTimeout(PRESS_GUARD_MS + 100); // past the hold on a button that has just swapped in
      await buttonNamed(page, press).click();
      await waitFollowButton(page, next);
      const f = await followState(page);
      check(`S13 press ${n} ("${press}"): the button then reads "${next}" and the saved store ${following ? 'holds' : 'no longer holds'} the follow`,
        f.button === next && (f.follows.indexOf(FOLLOW_TOPIC) !== -1) === following && (f.status === 'Following') === following, f);
    }
    const f = await followState(page);
    const rows = await rowsOf(page);
    check('S13 after the four presses: not following, and the saved style and symbol are untouched',
      f.follows.length === 0 && JSON.stringify(f.others) === JSON.stringify(SAVED_ITEMS), f);
    const fr = followRows(rows);
    check('S13 ... two return_activate (follow, confirmed) and two return_unsubscribe (follow, user)',
      fr.activate === 2 && fr.unsubscribe === 2 && pick(rows, 'return_activate').every((r) => r.detail === 'confirmed') &&
      pick(rows, 'return_unsubscribe').every((r) => r.detail === 'user'), rows.map(brief));
    await checkRowsAndErrors('S13 follow presses', page, rec);
    await ctx.close();
  }
  {
    // A double click: the second click lands on Unfollow, which has just
    // taken Follow's place, and is held.
    const { ctx, page, rec } = await followCard('desktop');
    await buttonNamed(page, 'Follow').dblclick();
    await page.waitForTimeout(700);
    const f = await followState(page);
    const clicks = await page.evaluate(() => window.__clicks.slice());
    const fr = followRows(await rowsOf(page));
    check('S13 a double click on Follow (the second click landing on Unfollow): following, one return_activate, no return_unsubscribe',
      clicks.join() === 'Follow,Unfollow' && f.button === 'Unfollow' && f.follows.indexOf(FOLLOW_TOPIC) !== -1 && fr.activate === 1 && fr.unsubscribe === 0,
      { clicks, f, rows: fr });
    // The same the other way.
    await page.evaluate(() => { window.__clicks.length = 0; });
    await buttonNamed(page, 'Unfollow').dblclick();
    await page.waitForTimeout(700);
    const g = await followState(page);
    const clicks2 = await page.evaluate(() => window.__clicks.slice());
    const gr = followRows(await rowsOf(page));
    check('S13 a double click on Unfollow (the second click landing on Follow): not following, one return_unsubscribe',
      clicks2.join() === 'Unfollow,Follow' && g.button === 'Follow' && g.follows.length === 0 && gr.unsubscribe === 1 && gr.activate === 1,
      { clicks: clicks2, g, rows: gr });
    check('S13 double clicks: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // Enter held on Unfollow: the first press unfollows and Follow takes
    // its place with focus on it; the key's repeats, sent from 550 ms (past
    // the 400 ms hold on the swapped button), must not follow again.
    const { ctx, page, rec } = await followCard('desktop');
    await buttonNamed(page, 'Follow').click();
    await waitFollowButton(page, 'Unfollow');
    await page.waitForTimeout(PRESS_GUARD_MS + 100);
    await buttonNamed(page, 'Unfollow').focus();
    await page.keyboard.down('Enter');
    await waitFollowButton(page, 'Follow');
    const focused = await page.evaluate(() => (document.activeElement ? document.activeElement.textContent.trim() : null));
    await page.waitForTimeout(550);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.down('Enter'); // a repeat: the key is still down
      await page.waitForTimeout(40);
    }
    await page.keyboard.up('Enter');
    await page.waitForTimeout(400);
    const f = await followState(page);
    const fr = followRows(await rowsOf(page));
    check('S13 Enter held on Unfollow, repeats from 550 ms while focus is on Follow: counted once (not following, one return_unsubscribe, one return_activate in all)',
      focused === 'Follow' && f.button === 'Follow' && f.follows.length === 0 && fr.unsubscribe === 1 && fr.activate === 1, { focused, f, rows: fr });
    check('S13 held Enter: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // The phone sheet: a reader with notifications on, so the follow card
    // can say it notifies. Two taps 80 ms apart on Follow.
    const config = Object.assign({}, FAST, { mechanisms: { order: ['follow'], enabled: { follow: true } }, push: { enabled: true, vapidPublicKey: DUMMY_VAPID } });
    const { ctx, page, rec } = await sheetOn('pixel', { state: SEEDED_PUSH_ON, session: SESSION_CHECKED, saved: SAVED_ITEMS, hook: hook('post_success', config) });
    await pressable(page);
    await recordClicks(page);
    const at = await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('#utg-return button')).find((x) => x.textContent.trim() === 'Follow');
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(80);
    const second = await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('#utg-return button')).find((x) => x.textContent.trim() === 'Unfollow');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (second) await page.touchscreen.tap(second.x, second.y);
    await page.waitForTimeout(700);
    const f = await followState(page);
    const clicks = await page.evaluate(() => window.__clicks.slice());
    const fr = followRows(await rowsOf(page));
    check('S13 Pixel 7 follow sheet: two taps 80 ms apart (the second on Unfollow): following, one return_activate',
      clicks.join() === 'Follow,Unfollow' && f.follows.indexOf(FOLLOW_TOPIC) !== -1 && fr.activate === 1 && fr.unsubscribe === 0,
      { clicks, f, rows: fr });
    check('S13 Pixel 7: no request to the push endpoint, no page error', pushEndpointHits === 0 && rec.errors.length === 0,
      { pushHits: pushEndpointHits, errors: rec.errors });
    await ctx.close();
  }
  {
    // A symbol page has no follow topic: with follow the only mechanism in
    // line, nothing is offered.
    const { ctx, page, rec } = await openPage({ url: PILOT_SYMBOL, device: 'desktop', hook: hook('inline', FOLLOW_INLINE) });
    await waitCore(page);
    await page.waitForTimeout(2500);
    const look = await offerLook(page);
    check(`S13 ${PILOT_SYMBOL} (a symbol page): no follow offered, no card, no return_offer`,
      look.card === null && look.selected === null && look.offers.length === 0 && rec.errors.length === 0, { look, errors: rec.errors });
    await ctx.close();
  }
  {
    // The post-success arm with notifications off: the card could say
    // neither that the page joins a list (that list is the toolbar's, in
    // the inline arm) nor that it notifies, so follow is not offered and
    // the next mechanism is.
    const config = Object.assign({}, FAST, { toolbar: { enabled: true }, mechanisms: { order: ['follow', 'bookmark'], enabled: { follow: true, bookmark: true } } });
    const { ctx, page, rec } = await sheetOn('desktop', { hook: hook('post_success', config) });
    const look = await offerLook(page);
    check('S13 post-success arm, push off: follow is not offered; the bookmark sheet shows instead',
      look.card === 'bookmark' && look.selected === 'bookmark' && look.offers.join() === 'bookmark' && rec.errors.length === 0, { look, errors: rec.errors });
    await ctx.close();
  }
  {
    // A follow card the page cannot show (its heading has no text to name
    // the collection by): the UI refuses it, and the next mechanism in line
    // gets the one more try, with an offer row for the card shown only.
    const config = Object.assign({}, FAST, { toolbar: { enabled: true }, mechanisms: { order: ['follow', 'bookmark'], enabled: { follow: true, bookmark: true } } });
    const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'desktop', emptyH1: true, hook: hook('inline', config) });
    await waitCore(page);
    const seen = await attempt(() => seeInline(page));
    const look = await offerLook(page);
    const cards = await page.evaluate(() => document.querySelectorAll('.utg-return').length);
    const rows = await rowsOf(page);
    check('S13 the follow card refused (empty heading): exactly one card, bookmark, the only return_offer (bookmark, inline), and the core now selects bookmark',
      seen && cards === 1 && look.card === 'bookmark' && look.selected === 'bookmark' && pick(rows, 'return_offer').length === 1 &&
      rowIs(pick(rows, 'return_offer')[0], 'bookmark', 'inline', 'rx1:inline', 'en'), { seen, cards, look, rows: rows.map(brief) });
    check('S13 refused follow card: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // The welcome-back links: a page the visitor follows is listed under
    // Following and not again under Recent.
    const state = {
      v: 1, id: 'abcdefghij90', arm: { exp: 'rx1', name: 'inline' }, exposed: { rx1: '2026-12-01' }, days: ['2026-12-01', '2026-12-05'],
      dismiss: {}, never: {}, act: {}, actHow: {}, push: null, quiet: '',
      recent: [{ p: '/library/heart-symbols/', n: 'Heart Symbols', t: '2026-12-05' }, { p: '/category/bold-fonts/', n: 'Bold Fonts', t: '2026-12-04' }]
    };
    const saved = [{ type: 'follow', value: 'c:library/heart-symbols', label: 'Heart Symbols', href: '/library/heart-symbols/', t: 1796688000000 }];
    const { ctx, page, rec } = await openPage({
      url: PILOT_LIB, device: 'desktop', state, saved, hook: hook('inline', Object.assign({}, FAST, { toolbar: { enabled: true } }))
    });
    await waitCore(page);
    await waitCard(page, false, 20000);
    const links = await page.evaluate(() => {
      const list = (id) => Array.from(document.querySelectorAll(`#utg-return ul[aria-labelledby="${id}"] a`)).map((a) => a.getAttribute('href'));
      return { cls: document.getElementById('utg-return').className, following: list('utg-return-following'), recent: list('utg-return-recent') };
    });
    check('S13 welcome-back links: the followed page once, under Following, and not again under Recent',
      /utg-return--toolbar/.test(links.cls) && links.following.join() === '/library/heart-symbols/' && links.recent.join() === '/category/bold-fonts/', links);
    check('S13 welcome-back links: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
}

// ── 14. presses and focus ─────────────────────────────────────────────

// Every window and document listener of return-ui.js while a bookmark sheet
// is up: the guard's wake-ups (scroll, resize, visibilitychange, focusout,
// focusin, pointerdown, input), its clock's record of how the visitor moves
// (keydown for keyboard navigation, pointerdown, pointermove), and keydown
// for Escape and for the bookmark key.
const SHEET_LISTENERS = [
  'document focusin', 'document focusout', 'document input', 'document keydown', 'document keydown', 'document keydown',
  'document pointerdown', 'document pointerdown', 'document pointermove', 'document visibilitychange', 'window resize', 'window scroll'
];

// From the page's own clock: when the sheet was first on screen, when it
// last moved, and every click that reached one of its buttons.
async function watchSheet(page) {
  await page.evaluate(() => {
    const w = (window.__sheet = { shownAt: null, movedAt: null, top: null, presses: [] });
    const tick = () => {
      const el = document.getElementById('utg-return');
      if (el && !el.hidden) {
        const t = el.getBoundingClientRect().top;
        const now = performance.now();
        if (w.shownAt === null) w.shownAt = now;
        else if (w.top !== null && Math.abs(t - w.top) > 1) w.movedAt = now;
        w.top = t;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    document.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('#utg-return button') : null;
      if (b) w.presses.push({ at: e.timeStamp, name: b.textContent.trim() || b.getAttribute('aria-label') });
    }, true);
  });
}

async function pressNow(page, how, sel) {
  if (how === 'enter') {
    await page.evaluate((s) => document.querySelector(s).focus(), sel);
    await page.keyboard.press('Enter');
    return;
  }
  const at = await page.evaluate((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  if (how === 'tap') await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

// What a press may have done: rows, the stored answer, the card.
async function pressEffect(page, mech) {
  const rows = await rowsOf(page);
  const st = await stored(page);
  const c = await cardState(page);
  return {
    rows: rows.filter((r) => r.event === 'return_engage' || r.event === 'return_activate').map(brief),
    dismissed: !!(st.state && st.state.dismiss && st.state.dismiss[mech]),
    activated: !!(st.state && st.state.act && st.state.act[mech]),
    card: c ? { hidden: c.hidden, status: c.status } : null
  };
}

// One press 100 ms into the sheet's life (or its move), which must do
// nothing, then the same press at 600 ms, which must work.
async function guardCase(o) {
  const { ctx, page, rec } = await openPage({ url: o.url, device: o.device, hook: hook('post_success', FAST) });
  try {
    await waitCore(page);
    if (o.scroll) await scrollTo(page, o.scroll);
    await watchSheet(page);
    await emitCopy(page);
    let since = 'shownAt';
    const shown = await attempt(() => page.waitForFunction(() => window.__sheet.shownAt !== null, null, { timeout: 8000, polling: 'raf' }));
    let moved = true;
    if (o.move && shown) {
      await page.waitForTimeout(PRESS_GUARD_MS + 100);
      await page.evaluate(() => { window.__sheet.movedAt = null; });
      await addAd(page, 'return-test-anchor', 'left:0;right:0;bottom:0;height:100px;z-index:2147483647', true);
      moved = await attempt(() => page.waitForFunction(() => window.__sheet.movedAt !== null, null, { timeout: 8000, polling: 'raf' }));
      since = 'movedAt';
    }
    // Where the press lands: at the top once an anchor ad moved it there.
    const placed = await page.evaluate(() => document.getElementById('utg-return').classList.contains('utg-return--top'));
    const why = shown && moved ? null : await whyHidden(page);
    if (shown && moved) await pressNow(page, o.how, o.sel);
    await page.waitForTimeout(150);
    const early = await page.evaluate((k) => {
      const w = window.__sheet;
      const p = w.presses[0];
      return { after: p && w[k] !== null ? Math.round(p.at - w[k]) : null, name: p ? p.name : null };
    }, since);
    const none = await pressEffect(page, o.mech);
    check(`S14 ${o.label}: a ${o.how} on "${o.name}" ${o.move ? 'just after the sheet moved' : 'in its first 100 ms'} does nothing (no row, nothing stored, the card still open)`,
      shown && moved && placed === !!o.move && early.after !== null && early.after >= 0 && early.after <= 100 && none.rows.length === 0 && !none.dismissed && !none.activated &&
      !!none.card && !none.card.hidden && none.card.status === null, { shown, moved, placed, early, none, why });
    const ready = shown && moved &&
      await attempt(() => page.waitForFunction((k) => window.__sheet[k] !== null && performance.now() - window.__sheet[k] >= 600, since, { timeout: 4000, polling: 50 }));
    if (ready) await pressNow(page, o.how, o.sel);
    const worked = ready && await attempt(() => page.waitForFunction(o.done, null, { timeout: 4000, polling: 50 }));
    const after = await pressEffect(page, o.mech);
    check(`S14 ${o.label}: the same ${o.how} at 600 ms works (${o.expect})`, worked && after.rows.join('|') === o.row, { worked, after });
    check(`S14 ${o.label}: no page error`, rec.errors.length === 0, rec.errors);
  } finally {
    await ctx.close();
  }
}

// A page control on screen and clear of the sheet, and one the sheet
// covers: their indexes among the result buttons.
function pickControls(page) {
  return page.evaluate(() => {
    const el = document.getElementById('utg-return');
    const r = el.getBoundingClientRect();
    const list = Array.from(document.querySelectorAll('#resultsGrid button:not([disabled])'));
    const box = (b) => b.getBoundingClientRect();
    const clear = list.findIndex((b) => { const q = box(b); return q.width > 0 && q.top > 80 && q.bottom < r.top - 24; });
    const under = list.findIndex((b) => { const q = box(b); return q.width > 0 && q.top < r.bottom && q.bottom > r.top && q.left < r.right && q.right > r.left; });
    return { clear, under };
  });
}

function focusControl(page, i) {
  return page.evaluate((k) => {
    const b = Array.from(document.querySelectorAll('#resultsGrid button:not([disabled])'))[k];
    b.focus({ preventScroll: true });
    return b.matches(':focus-visible');
  }, i);
}

function sheetLook(page) {
  return page.evaluate(() => {
    const el = document.getElementById('utg-return');
    const html = document.documentElement;
    const a = document.activeElement;
    return {
      card: !!el, hidden: el ? el.hidden : null,
      classes: Array.from(html.classList).filter((c) => /^utg-return-sheet-/.test(c)),
      h: html.style.getPropertyValue('--utg-return-h').trim(),
      active: !a || a === document.body ? 'body' : a.id === 'mainInput' ? '#mainInput' : a.closest('#utg-return') ? 'sheet' : a.tagName.toLowerCase()
    };
  });
}

async function focusWalk(device, size) {
  const { ctx, page, rec } = await openPage({ url: PILOT_GEN, device, hook: hook('post_success', FAST) });
  try {
    await waitCore(page);
    await page.fill('#mainInput', 'Focus walk');
    const copy = page.locator('#resultsGrid .copy-btn:not([disabled])').first();
    await copy.waitFor({ state: 'visible', timeout: 10000 });
    await copy.click();
    await waitCard(page, false, 10000);
    await page.waitForTimeout(400);
    await copy.focus();
    const stops = [];
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      await frames(page, 2);
      stops.push(await page.evaluate(() => {
        const el = document.getElementById('utg-return');
        const a = document.activeElement;
        const shown = !!el && el.isConnected && !el.hidden;
        if (!a || a === document.body) return { shown, under: 'none', inSheet: false };
        if (el && el.contains(a)) return { shown, under: 'none', inSheet: true };
        if (!shown) return { shown, under: 'none', inSheet: false };
        const f = a.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const w = Math.max(0, Math.min(f.right, r.right) - Math.max(f.left, r.left));
        const h = Math.max(0, Math.min(f.bottom, r.bottom) - Math.max(f.top, r.top));
        const area = w * h;
        return { shown, inSheet: false, under: area <= 0 ? 'none' : area >= f.width * f.height - 1 ? 'fully' : 'partly', what: a.tagName.toLowerCase() + '.' + String(a.className).split(' ')[0] };
      }));
    }
    const under = stops.filter((s) => s.under !== 'none');
    const shownStops = stops.filter((s) => s.shown && !s.inSheet).length;
    check(`S14 ${size} ${PILOT_GEN}: Tab from the first result's Copy, 30 stops: no focused control fully or partly under the visible sheet (the sheet visible at ${shownStops} of them)`,
      under.length === 0 && shownStops > 0, { under, shownStops });
    check(`S14 ${size} focus walk: no page error`, rec.errors.length === 0, rec.errors);
  } finally {
    await ctx.close();
  }
}

// Focus inside the sheet, here by Tab, keeps it up while the page is
// scrolled (as a wheel or a scrollbar drag would, leaving focus where it
// is) until one of the generator's controls lies in its band: it neither
// hides nor drops focus, and the next Tab goes on inside it.
async function focusInside() {
  const label = `S14 desktop Chrome 1280x900, ${PILOT_GEN}`;
  const { ctx, page, rec } = await openPage({ url: PILOT_GEN, device: 'desktop', hook: hook('post_success', FAST) });
  try {
    await waitCore(page);
    await scrollTo(page, 600);
    await emitCopy(page);
    await pressable(page);
    // From the last focusable page element before the sheet, Tab into it.
    const from = await page.evaluate(() => {
      const el = document.getElementById('utg-return');
      const all = Array.from(document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'))
        .filter((n) => { const q = n.getBoundingClientRect(); return q.width > 0 && q.height > 0; });
      const first = all.findIndex((n) => el.contains(n));
      const prev = first > 0 ? all[first - 1] : null;
      if (!prev || el.contains(prev)) return null;
      prev.focus({ preventScroll: true });
      return prev.tagName.toLowerCase() + (prev.id ? '#' + prev.id : '');
    });
    const where = () => page.evaluate(() => {
      const el = document.getElementById('utg-return');
      const a = document.activeElement;
      return {
        shown: !!el && !el.hidden, inSheet: !!el && !!a && el.contains(a),
        name: !a || a === document.body ? 'body' : ((a.textContent || '').trim() || a.getAttribute('aria-label') || a.tagName.toLowerCase()).slice(0, 30),
        y: Math.round(window.scrollY)
      };
    });
    let at = await where();
    for (let i = 0; i < 10 && !at.inSheet; i++) {
      await page.keyboard.press('Tab');
      at = await where();
    }
    await page.evaluate(() => {
      const el = document.getElementById('utg-return');
      const w = (window.__flips = []);
      new MutationObserver(() => w.push(el.hidden ? 'hidden' : 'shown')).observe(el, { attributes: true, attributeFilter: ['hidden'] });
    });
    await page.evaluate(() => window.scrollTo(0, 150));
    await frames(page, 3);
    await page.waitForTimeout(PRESS_GUARD_MS + 100);
    const after = await where();
    const flips = await page.evaluate(() => window.__flips.slice());
    const why = await whyHidden(page);
    check(`${label}: focus moved into the sheet by Tab lands on its first button, "Copy page link"`,
      from !== null && at.inSheet && at.shown && at.name === 'Copy page link', { from, at });
    check(`${label}: the page then scrolled to 150, with focus left there, so a generator control lies in the sheet's band: the sheet stays shown (it never hid) and focus stays on "Copy page link"`,
      after.y === 150 && why.inBand.length > 0 && after.shown && flips.length === 0 && after.inSheet && after.name === 'Copy page link',
      { after, flips, why });
    await page.keyboard.press('Tab');
    const next = await where();
    check(`${label}: ... and the next Tab goes on inside the sheet, to "I saved it"`, next.inSheet && next.shown && next.name === 'I saved it', next);
    check(`${label}, focus inside: no page error`, rec.errors.length === 0, rec.errors);
  } finally {
    await ctx.close();
  }
}

async function scenarioPresses() {
  section('14. Presses and focus on the sheet');
  // The press guard, on the generator page's results (scroll 900).
  await guardCase({
    label: `desktop Chrome 1280x900, ${PILOT_GEN} at 900, bookmark sheet`, url: PILOT_GEN, scroll: 900, device: 'desktop', mech: 'bookmark',
    how: 'click', name: 'Not now', sel: '#utg-return .utg-return-btn--quiet', expect: 'dismissed',
    done: () => !document.getElementById('utg-return'), row: 'return_engage bookmark dismiss rx1:post_success en'
  });
  await guardCase({
    label: `desktop Chrome 1280x900, ${PILOT_GEN} at 900, bookmark sheet`, url: PILOT_GEN, scroll: 900, device: 'desktop', mech: 'bookmark',
    how: 'enter', name: 'Copy page link', sel: '#utg-return .utg-return-btn--primary', expect: 'link copied',
    done: () => { const s = document.querySelector('#utg-return .utg-return-status'); return !!s && !s.hidden; },
    row: 'return_engage bookmark accept rx1:post_success en'
  });
  await guardCase({
    label: `iPhone 390x844, ${PILOT_GEN} at 900, install_ios sheet`, url: PILOT_GEN, scroll: 900, device: 'iphone', mech: 'install_ios',
    how: 'tap', name: 'Done', sel: '#utg-return .utg-return-btn--primary', expect: 'thanks',
    done: () => { const s = document.querySelector('#utg-return .utg-return-status'); return !!s && !s.hidden; },
    row: 'return_activate install_ios self_report rx1:post_success en'
  });
  // Moved: in the results, with the style-tab bar stuck, an anchor ad
  // sends the sheet to the top, below the bar.
  await guardCase({
    label: `iPhone 390x844, ${PILOT_GEN} at 900 (results), install_ios sheet moved to the top by an anchor ad`, url: PILOT_GEN, scroll: 900,
    device: 'iphone', mech: 'install_ios', move: true,
    how: 'tap', name: 'Done', sel: '#utg-return .utg-return-btn--primary', expect: 'thanks',
    done: () => { const s = document.querySelector('#utg-return .utg-return-status'); return !!s && !s.hidden; },
    row: 'return_activate install_ios self_report rx1:post_success en'
  });

  // Focus never under the sheet.
  await focusWalk('desktop', 'desktop Chrome 1280x900');
  await focusWalk('iphone', 'iPhone 390x844');
  await focusInside();

  {
    // Keyboard focus moved under the sheet hides it and takes its place
    // off the page (no class, no height on <html>); focus moved clear
    // brings it back. Escape typed in the text box is the box's; Escape on
    // a page control closes the sheet as a dismissal.
    const { ctx, page, rec } = await sheetOn('desktop', { url: PILOT_GEN, scroll: 900 });
    await pressable(page);
    const ix = await pickControls(page);
    await page.keyboard.press('ArrowLeft'); // the last input a key press, so focus moved by script shows as keyboard focus
    const visUnder = ix.under !== -1 ? await focusControl(page, ix.under) : null;
    await frames(page, 3);
    const hid = await sheetLook(page);
    const visClear = ix.clear !== -1 ? await focusControl(page, ix.clear) : null;
    await frames(page, 3);
    const back = await sheetLook(page);
    check('S14 desktop sheet: keyboard focus on a result button under it hides it, with no sheet class or height left on <html>',
      ix.under !== -1 && visUnder === true && hid.card && hid.hidden === true && hid.classes.length === 0 && hid.h === '', { ix, visUnder, hid });
    check('S14 ... focus moved to a control clear of it brings it back', ix.clear !== -1 && visClear === true && back.hidden === false &&
      back.classes.join() === 'utg-return-sheet-bottom' && back.h !== '', { ix, visClear, back });
    await page.waitForTimeout(PRESS_GUARD_MS + 100); // shown again: past the hold that starts with it
    await page.evaluate(() => document.getElementById('mainInput').focus({ preventScroll: true }));
    await page.keyboard.press('Escape');
    await frames(page, 3);
    const typed = await pressEffect(page, 'bookmark');
    check('S14 Escape typed in #mainInput: the sheet stays, no row, nothing stored', !!typed.card && !typed.dismissed && typed.rows.length === 0, typed);
    await focusControl(page, ix.clear);
    await page.waitForTimeout(PRESS_GUARD_MS + 100);
    const ready = await sheetLook(page);
    const heard = await listenersFrom(page, '/js/return/return-ui.js');
    await page.keyboard.press('Escape');
    const closed = await attempt(() => waitGone(page, 4000));
    const st = await stored(page);
    const rows = await rowsOf(page);
    const eng = pick(rows, 'return_engage');
    check('S14 Escape with focus on a page button: the sheet closes, one return_engage (bookmark, dismiss), the dismissal stored',
      ready.hidden === false && closed && eng.length === 1 && rowIs(eng[0], 'bookmark', 'dismiss', 'rx1:post_success', 'en') && !!st.state.dismiss.bookmark &&
      st.state.dismiss.bookmark.until === DISMISS_UNTIL && st.state.quiet === DISMISS_UNTIL, { ready, closed, rows: rows.map(brief), state: st.state });
    const left = await listenersFrom(page, '/js/return/return-ui.js');
    const names = (list) => list.map((l) => `${l.on} ${l.type}`).sort();
    check(`S14 while the bookmark sheet is up, return-ui.js listens on exactly: ${SHEET_LISTENERS.join(', ')}; after it closes, nothing of it is left on window or document`,
      names(heard).join() === SHEET_LISTENERS.slice().sort().join() && left.length === 0, { mounted: names(heard), after: names(left) });
    check('S14 Escape cases: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // Escape inside the sheet: the same dismissal, and focus goes back to
    // the control that had it before the sheet, which is on screen.
    const opened = await openPage({ url: PILOT_GEN, device: 'desktop', hook: hook('post_success', FAST) });
    const { ctx, page, rec } = opened;
    await waitCore(page);
    await scrollTo(page, 900);
    await page.keyboard.press('ArrowLeft');
    await page.evaluate(() => {
      const list = Array.from(document.querySelectorAll('#resultsGrid button:not([disabled])'));
      const b = list.find((x) => { const q = x.getBoundingClientRect(); return q.top > 100 && q.bottom < 500; });
      b.setAttribute('data-return-test', 'before');
      b.focus({ preventScroll: true });
    });
    await emitCopy(page);
    await pressable(page);
    await page.evaluate(() => document.querySelector('#utg-return .utg-return-btn--primary').focus());
    await page.keyboard.press('Escape');
    const closed = await attempt(() => waitGone(page, 4000));
    const st = await stored(page);
    const rows = await rowsOf(page);
    const eng = pick(rows, 'return_engage');
    const active = await page.evaluate(() => (document.activeElement && document.activeElement.getAttribute('data-return-test')) || 'elsewhere');
    check('S14 Escape inside the sheet: the same dismissal (one return_engage bookmark dismiss, the same stored dates)',
      closed && eng.length === 1 && rowIs(eng[0], 'bookmark', 'dismiss', 'rx1:post_success', 'en') && !!st.state.dismiss.bookmark &&
      st.state.dismiss.bookmark.until === DISMISS_UNTIL && st.state.quiet === DISMISS_UNTIL, { closed, rows: rows.map(brief), state: st.state });
    check('S14 ... and focus goes back to the page control focused before the sheet', active === 'before', { active });
    check('S14 Escape inside: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // Enter on "Not now": focus back to that control too.
    const { ctx, page, rec } = await openPage({ url: PILOT_GEN, device: 'desktop', hook: hook('post_success', FAST) });
    await waitCore(page);
    await scrollTo(page, 900);
    await page.keyboard.press('ArrowLeft');
    await page.evaluate(() => {
      const list = Array.from(document.querySelectorAll('#resultsGrid button:not([disabled])'));
      const b = list.find((x) => { const q = x.getBoundingClientRect(); return q.top > 100 && q.bottom < 500; });
      b.setAttribute('data-return-test', 'before');
      b.focus({ preventScroll: true });
    });
    await emitCopy(page);
    await pressable(page);
    await page.evaluate(() => document.querySelector('#utg-return .utg-return-btn--quiet').focus());
    await page.keyboard.press('Enter');
    const closed = await attempt(() => waitGone(page, 4000));
    const active = await page.evaluate(() => (document.activeElement && document.activeElement.getAttribute('data-return-test')) || 'elsewhere');
    check('S14 Enter on "Not now": the sheet closes and focus goes back to the page control focused before it', closed && active === 'before', { closed, active });
    check('S14 Enter on Not now: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // "I saved it" from the keyboard: the thanks line takes focus (a screen
    // reader reads it there), so the live region is not used for it; it
    // still holds the sheet's title from when the sheet appeared.
    const { ctx, page, rec } = await sheetOn('desktop', { url: PILOT_GEN, scroll: 900 });
    await pressable(page);
    await page.evaluate(() => document.querySelector('#utg-return .utg-return-btn--secondary').focus());
    await page.keyboard.press('Enter');
    const thanked = await attempt(() => waitStatus(page, 'Thanks'));
    const s = await page.evaluate(() => {
      const live = document.getElementById('utg-return-live');
      const a = document.activeElement;
      return { focus: a ? a.className : null, live: live ? live.textContent.trim() : null };
    });
    check('S14 "I saved it" by keyboard: focus on the thanks line; the live region holds the title, not "Thanks"',
      thanked && /\butg-return-status\b/.test(s.focus || '') && !!s.live && s.live.indexOf('Thanks') === -1, s);
    check('S14 I saved it by keyboard: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // A pointer close moves no focus and no scroll: not on the sheet, even
    // with the text box focused before it appeared (the control a keyboard
    // close would hand focus back to), and not on the inline card (after
    // typing and copying on the generator).
    const { ctx, page, rec } = await openPage({ url: PILOT_GEN, device: 'desktop', hook: hook('post_success', FAST) });
    await waitCore(page);
    await page.fill('#mainInput', SENTINEL);
    await scrollTo(page, 900);
    await emitCopy(page);
    await pressable(page);
    const before = await page.evaluate(() => (document.activeElement ? document.activeElement.id : null));
    const y = await page.evaluate(() => Math.round(window.scrollY));
    await page.locator('#utg-return .utg-return-btn--quiet').click();
    const closed = await attempt(() => waitGone(page, 4000));
    const look = await sheetLook(page);
    const y2 = await page.evaluate(() => Math.round(window.scrollY));
    check('S14 sheet closed by pointer ("Not now"), the text box focused before it appeared: focus left on body, not moved back to #mainInput; scroll unchanged',
      before === 'mainInput' && closed && look.active === 'body' && y2 === y, { before, closed, look, y, y2 });
    check('S14 pointer close on the sheet: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  for (const [which, sel] of [['Not now', '#utg-return .utg-return-btn--quiet'], ['the close button', '#utg-return .utg-return-close']]) {
    const { ctx, page, rec } = await openPage({ url: PILOT_GEN, device: 'desktop', hook: hook('inline', FAST) });
    await waitCore(page);
    await page.fill('#mainInput', SENTINEL);
    const copy = page.locator('#resultsGrid .copy-btn:not([disabled])').first();
    await copy.waitFor({ state: 'visible', timeout: 10000 });
    await copy.click();
    await seeInline(page);
    await page.evaluate(() => {
      window.__copies = 0;
      document.addEventListener('utg:action', (e) => { if (e.detail && e.detail.action === 'copy') window.__copies++; });
    });
    const y = await page.evaluate(() => Math.round(window.scrollY));
    await page.locator(sel).click();
    const closed = await attempt(() => waitGone(page, 4000));
    const look = await sheetLook(page);
    const y2 = await page.evaluate(() => Math.round(window.scrollY));
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => ({ value: document.getElementById('mainInput').value, copies: window.__copies }));
    check(`S14 inline card closed by pointer (${which}): focus on body, not #mainInput; scroll unchanged; a Space then neither types nor copies`,
      closed && look.active === 'body' && y2 === y && after.value === SENTINEL && after.copies === 0, { closed, look, y, y2, after });
    check(`S14 inline close (${which}): no page error`, rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  {
    // A visitor on the keyboard: Copy pressed with Enter, so focus was moved
    // by keyboard when the sheet arrived, and its clock waits from the start.
    // After 30 s of Tab through the page it is still there and nothing is
    // recorded as ignored. Once the pointer moves, the clock runs: the sheet
    // closes 20 s later.
    const { ctx, page, rec } = await openPage({ url: PILOT_GEN, device: 'desktop', hook: hook('post_success', FAST) });
    await waitCore(page);
    await page.fill('#mainInput', 'Keyboard visitor');
    await page.locator('#resultsGrid .copy-btn:not([disabled])').first().waitFor({ state: 'visible', timeout: 10000 });
    await scrollTo(page, 900);
    await page.evaluate(() => {
      const end = (window.__end = { moved: null, seen: false, gone: null });
      document.addEventListener('pointermove', (e) => { end.moved = e.timeStamp; }, true);
      new MutationObserver(() => {
        if (document.getElementById('utg-return')) end.seen = true;
        else if (end.seen && end.gone === null) end.gone = performance.now();
      }).observe(document.body, { childList: true, subtree: true });
      const b = Array.from(document.querySelectorAll('#resultsGrid .copy-btn:not([disabled])')).find((x) => {
        const q = x.getBoundingClientRect();
        return q.top > 100 && q.bottom < 500;
      });
      b.focus({ preventScroll: true });
    });
    await page.keyboard.press('Enter');
    await pressable(page);
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(330);
    }
    const st = await stored(page);
    const still = await page.evaluate(() => !!document.getElementById('utg-return'));
    check('S14 30 s of Tab through the page: the sheet is still there, and no "ignored" cooldown is stored',
      still && !(st.state && st.state.dismiss && st.state.dismiss.bookmark), { still, dismiss: st.state && st.state.dismiss });
    await page.mouse.move(640, 200);
    await page.mouse.move(660, 220);
    const gone = await attempt(() => page.waitForFunction(() => window.__end.gone !== null, null, { timeout: 26000, polling: 100 }));
    const end = await page.evaluate(() => window.__end);
    const after = end.gone !== null && end.moved !== null ? Math.round(end.gone - end.moved) : null;
    const st2 = await stored(page);
    check('S14 ... then a mouse move: the sheet closes 20 s (plus or minus 0.5 s) after it, recorded as ignored',
      gone && after !== null && Math.abs(after - 20000) <= 500 && !!(st2.state && st2.state.dismiss && st2.state.dismiss.bookmark), { after, dismiss: st2.state && st2.state.dismiss });
    check('S14 30 s of Tab: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
}

// ── 15. phone sheet ───────────────────────────────────────────────────

function foldLook(page) {
  return page.evaluate(() => {
    const el = document.getElementById('utg-return');
    const r = el.getBoundingClientRect();
    const folds = el.querySelectorAll('details.utg-return-more');
    const d = folds[0] || null;
    const s = d ? d.querySelector('summary') : null;
    const parts = d ? Array.from(d.querySelectorAll('p')).map((p) => p.getBoundingClientRect()) : [];
    const bottom = Math.min(window.innerHeight, r.bottom);
    const inside = (q) => q.height > 0 && q.top >= Math.max(0, r.top) - 0.5 && q.bottom <= bottom + 0.5 && q.left >= r.left - 0.5 && q.right <= r.right + 0.5;
    return {
      mech: el.getAttribute('data-mechanism'), shown: !el.hidden, height: Math.round(r.height), folds: folds.length,
      summary: s ? s.textContent.trim() : null, open: d ? d.open : null,
      steps: !!el.querySelector('details.utg-return-more .utg-return-steps'),
      parts: parts.length, allIn: parts.length > 0 && parts.every(inside)
    };
  });
}

// Whether a phrase in the card sits on one line, wherever its text nodes
// begin and end (an icon's run can hold its first word).
function oneLine(page, phrase) {
  return page.evaluate((ph) => {
    const el = document.getElementById('utg-return');
    const want = ph.replace(/\s/g, ' ');
    const nodes = [];
    let text = '';
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      nodes.push({ n, at: text.length });
      text += n.nodeValue.replace(/\s/g, ' ');
    }
    const i = text.indexOf(want);
    if (i === -1) return { found: false };
    const where = (k, end) => {
      for (let j = nodes.length - 1; j >= 0; j--) {
        if (end ? nodes[j].at < k : nodes[j].at <= k) return [nodes[j].n, k - nodes[j].at];
      }
      return null;
    };
    const range = document.createRange();
    range.setStart(...where(i, false));
    range.setEnd(...where(i + want.length, true));
    const tops = Array.from(range.getClientRects()).filter((q) => q.width > 0 && q.height > 0).map((q) => Math.round(q.top));
    return { found: true, tops, spread: tops.length ? Math.max(...tops) - Math.min(...tops) : null };
  }, phrase);
}

async function phoneFold(url, lang, summary, scroll, full) {
  const { ctx, page, rec } = await sheetOn('iphone', { url, scroll });
  try {
    await pressable(page);
    const closed = await foldLook(page);
    check(`S15 iPhone 390x844, ${url} (${lang}): the closed install_ios sheet is at most 190px tall (${closed.height}px) with one fold, "${summary}", holding the steps`,
      closed.mech === 'install_ios' && closed.shown && closed.height <= 190 && closed.folds === 1 && closed.summary === summary && closed.open === false && closed.steps,
      closed);
    await page.locator('#utg-return details.utg-return-more > summary').focus();
    await page.keyboard.press('Enter');
    await frames(page, 3);
    const opened = await foldLook(page);
    const look = await measureCard(page);
    check(`S15 ... Enter on "${summary}" opens it: every step on screen inside the sheet, readable (${opened.height}px tall)`,
      opened.open === true && opened.shown && opened.allIn && opened.height > closed.height && opened.height <= 320 && !!look && look.problems.length === 0,
      { opened, problems: look && look.problems });
    if (full) {
      const summaryBox = page.locator('#utg-return details.utg-return-more > summary');
      await summaryBox.click();
      await frames(page, 3);
      const shut = await foldLook(page);
      await summaryBox.click();
      await frames(page, 3);
      const clicked = await foldLook(page);
      check(`S15 ... a click closes it and a click opens it again, every step on screen`, shut.open === false && clicked.open === true && clicked.allIn && clicked.shown,
        { shut, clicked });
      await summaryBox.focus();
      await page.keyboard.press('Space');
      await frames(page, 3);
      const spaceShut = await foldLook(page);
      await page.keyboard.press('Space');
      await frames(page, 3);
      const spaced = await foldLook(page);
      check(`S15 ... Space closes it and opens it again, every step on screen`, spaceShut.open === false && spaced.open === true && spaced.allIn && spaced.shown,
        { spaceShut, spaced });
      const phrase = lang === 'ko' ? '홈 화면' : 'Add to Home Screen';
      const line = await oneLine(page, phrase);
      check(`S15 ... "${phrase}" sits on one line`, line.found && line.tops.length > 0 && line.spread <= 2, line);
    }
    check(`S15 ${url}: no page error`, rec.errors.length === 0, rec.errors);
  } finally {
    await ctx.close();
  }
}

// Scrolls that slide the phone header's bar in (up) and out (down): on a
// library page, and in a generator's results with the style-tab bar stuck
// (where the top sheet starts below that bar).
const LIB_SLIDE = [900, 780, 1000, 860, 1100, 960];
const RESULTS_SLIDE = [1500, 1380, 1600, 1460, 1700, 1560];

// The sheet with a 424px anchor ad: hidden where it cannot fit whole, with
// no return_offer; shown whole where it can. With `slide` (a list of
// scrolls), the page is then scrolled so the phone header's bar slides in
// and out: a sheet that fits never hides for it, and one that does not fit
// never shows.
async function fitCase(url, device, viewport, prompt, fitsWhole, slide) {
  const { ctx, page, rec } = await openPage({ url, device, viewport, hook: hook('post_success', FAST) });
  try {
    await waitCore(page);
    if (prompt) await offerInstall(page, prompt);
    await addAd(page, 'return-test-anchor', 'left:0;right:0;bottom:0;height:424px;z-index:2147483647', true);
    await page.waitForTimeout(300);
    await emitCopy(page);
    await waitCard(page, false, 8000);
    await page.waitForTimeout(800);
    const look = () => page.evaluate(() => {
      const el = document.getElementById('utg-return');
      const r = el.getBoundingClientRect();
      const act = el.querySelector('.utg-return-actions');
      const a = act ? act.getBoundingClientRect() : null;
      return {
        mech: el.getAttribute('data-mechanism'), hidden: el.hidden, top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight,
        actionsInside: !!a && a.height > 0 && a.top >= r.top - 0.5 && a.bottom <= r.bottom + 0.5 && el.scrollHeight <= el.clientHeight + 1,
        offers: (window.dataLayer || []).filter((x) => x && x.event === 'return_offer').length
      };
    });
    const m = await look();
    const label = `${device} ${viewport.width}x${viewport.height}, ${url}, a 424px anchor ad`;
    if (fitsWhole) {
      check(`S15 ${label}: the ${m.mech} sheet shows whole, its buttons inside its box, above the ad`,
        !m.hidden && m.actionsInside && m.top >= 0 && m.bottom <= m.vh - 424 && m.offers === 1, m);
    } else {
      check(`S15 ${label}: the ${m.mech} sheet cannot fit whole, so it stays hidden and no return_offer is written`, m.hidden && m.offers === 0, m);
    }
    if (slide) {
      await page.evaluate(() => {
        const el = document.getElementById('utg-return');
        const w = (window.__slide = { flips: [], last: el.hidden });
        new MutationObserver(() => {
          if (el.hidden !== w.last) {
            w.last = el.hidden;
            w.flips.push(el.hidden ? 'hidden' : 'shown');
          }
        }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
      });
      const bars = [];
      for (const y of slide) {
        await scrollTo(page, y);
        await page.waitForTimeout(150);
        bars.push(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--utg-header-h').trim()));
      }
      const after = await look();
      const flips = await page.evaluate(() => window.__slide.flips.slice());
      const slid = bars.some((h) => h !== '' && h !== '0px') && bars.some((h) => h === '0px');
      check(`S15 ${label}: scrolled ${slide.join(', ')} so the header's bar slides in and out: ${fitsWhole ? 'never hidden' : 'never shown'}, still ${fitsWhole ? 'one return_offer' : 'no return_offer'}`,
        slid && flips.length === 0 && after.hidden === !fitsWhole && after.offers === (fitsWhole ? 1 : 0), { bars, flips, after });
    }
    check(`S15 ${label}: no page error`, rec.errors.length === 0, rec.errors);
  } finally {
    await ctx.close();
  }
}

async function scenarioPhone() {
  section('15. The phone sheet');
  for (const [url, lang, summary, scroll] of PHONE_FOLD) await phoneFold(url, lang, summary, scroll, lang === 'en' || lang === 'ko');
  {
    // The in-flow card shows the steps as they are: no fold.
    for (const url of PHONE_FOLD.map((f) => f[0])) {
      const { ctx, page, rec } = await openPage({ url, device: 'iphone', hook: hook('inline', FAST) });
      await waitCore(page);
      await waitCard(page, false, 20000);
      const m = await page.evaluate(() => {
        const el = document.getElementById('utg-return');
        return { mech: el.getAttribute('data-mechanism'), folds: el.querySelectorAll('details').length, steps: !!el.querySelector('.utg-return-steps') };
      });
      check(`S15 iPhone, ${url}, inline install_ios card: the steps shown as they are, no fold`, m.mech === 'install_ios' && m.folds === 0 && m.steps && rec.errors.length === 0,
        { m, errors: rec.errors });
      await ctx.close();
    }
  }
  {
    // A 320px wide phone: nothing runs off the side.
    const { ctx, page, rec } = await sheetOn('iphone', { viewport: { width: 320, height: 640 } });
    await pressable(page);
    const look = await measureCard(page);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    check('S15 iPhone at 320x640: the sheet on screen, nothing clipped or scrolling sideways, the page no wider than 320px',
      !!look && look.problems.length === 0 && wide <= 320 && rec.errors.length === 0, { problems: look && look.problems, wide, errors: rec.errors });
    await ctx.close();
  }
  // Copied with the page at its top, on the generator page (then slid in
  // its results, below the stuck style-tab bar) and on a library page (no
  // generator controls).
  await fitCase(PILOT_GEN, 'pixel', { width: 320, height: 640 }, 'accepted', false, null);
  await fitCase(PILOT_GEN, 'iphone', { width: 390, height: 700 }, null, false, RESULTS_SLIDE);
  await fitCase(PILOT_GEN, 'iphone', { width: 390, height: 844 }, null, true, RESULTS_SLIDE);
  await fitCase(PILOT_LIB, 'pixel', { width: 320, height: 640 }, 'accepted', false, null);
  await fitCase(PILOT_LIB, 'iphone', { width: 390, height: 700 }, null, false, LIB_SLIDE);
  await fitCase(PILOT_LIB, 'iphone', { width: 390, height: 844 }, null, true, LIB_SLIDE);
  // Opening the steps never sends the sheet away.
  for (const y of [100, 150, 200, 250, 300]) await stepsOpen(y, 'tap');
  let reached = 0;
  for (const y of [100, 120, 140]) if (await stepsOpen(y, 'script')) reached++;
  // Where the opened sheet ends up relative to the controls depends on a few
  // pixels of layout that differ between machines (a CI runner put the
  // controls about as high as the sheet's top at 140), so each position
  // checks that the sheet stays shown and this check makes sure that the
  // case it describes, the grown sheet over a control, was exercised at all.
  check(`S15 iPhone 390x844, /category/cursive-fonts/ (no focus): the opened steps reached over a generator control at ${reached} of 3 scroll positions (at least one is needed, or the checks above would not test the case they name)`,
    reached >= 1, { reached });
}

// The iPhone sheet at the bottom of /category/cursive-fonts/ (390x844, no
// anchor ad), copied at scroll `y`, then its steps opened: by a tap on the
// summary (`tap`, which in Chromium also focuses it), or (`script`) with
// focus taken off the text box and the details opened where focus stands,
// as iOS Safari may do on a tap. Opened, the sheet grows up from the edge
// it is anchored to and may reach over the text box or the scope control;
// it is judged at its closed height, so it stays shown either way. Returns,
// for the `script` case, whether the opened sheet reached over a control.
async function stepsOpen(y, how) {
  const url = '/category/cursive-fonts/';
  const tag = `S15 iPhone 390x844, ${url} at ${y}`;
  const { ctx, page, rec } = await openPage({ url, device: 'iphone', hook: hook('post_success', FAST) });
  try {
    await waitCore(page);
    await scrollTo(page, y);
    await emitCopy(page);
    if (!(await attempt(() => pressable(page, 8000)))) {
      check(`${tag}: the closed sheet shows before its steps are opened`, false, await whyHidden(page));
      return;
    }
    const look = () => page.evaluate((sel) => {
      const el = document.getElementById('utg-return');
      const d = el.querySelector('details.utg-return-more');
      const r = el.getBoundingClientRect();
      const a = document.activeElement;
      const box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      return {
        hidden: el.hidden, top: el.classList.contains('utg-return--top'), open: !!d && d.open, box: [r.top, r.bottom].map(Math.round),
        active: !a || a === document.body ? 'BODY' : a.tagName + (el.contains(a) ? ' (in the sheet)' : ''),
        under: el.hidden ? [] : Array.from(document.querySelectorAll(sel)).filter((c) => {
          const q = c.getBoundingClientRect();
          return q.width > 0 && q.height > 0 && q.left < box.right && q.right > box.left && q.top < box.bottom && q.bottom > box.top;
        }).map((c) => '#' + c.id),
        rect: box
      };
    }, CONTROLS);
    const closed = await look();
    await page.evaluate(() => {
      const el = document.getElementById('utg-return');
      const w = (window.__flips = []);
      new MutationObserver(() => w.push(el.hidden ? 'hidden' : 'shown')).observe(el, { attributes: true, attributeFilter: ['hidden'] });
    });
    if (how === 'tap') {
      await page.locator('#utg-return details.utg-return-more > summary').tap();
    } else {
      await page.evaluate(() => {
        if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
        document.querySelector('#utg-return details.utg-return-more').open = true;
      });
    }
    await frames(page, 3);
    const opened = await look();
    await page.waitForTimeout(300);
    const later = await look();
    const flips = await page.evaluate(() => window.__flips.slice());
    const grew = opened.rect.top < closed.rect.top - 1 && Math.abs(opened.rect.bottom - closed.rect.bottom) <= 0.5;
    if (how === 'tap') {
      check(`${tag}: a tap on "Show me how" opens the steps and the sheet stays shown (three frames on and 300 ms later), grown up from its bottom edge, with focus on the summary`,
        !closed.hidden && !closed.top && opened.open && !opened.hidden && !later.hidden && flips.length === 0 && grew && opened.active === 'SUMMARY (in the sheet)',
        { closed, opened, later, flips, why: later.hidden ? await whyHidden(page) : null });
    } else {
      check(`${tag}: the steps opened with focus on nothing (the text box blurred, no tap): the sheet stays shown three frames on and 300 ms later, grown up from its bottom edge over whatever generator control it then reaches (${opened.under.join(' ') || 'none'}) that its closed band leaves clear`,
        !closed.hidden && !closed.top && closed.under.length === 0 && opened.open && !opened.hidden && !later.hidden && flips.length === 0 && grew &&
        opened.active === 'BODY', { closed, opened, later, flips, why: later.hidden ? await whyHidden(page) : null });
    }
    check(`${tag} (${how === 'tap' ? 'tap' : 'no focus'}): no page error`, rec.errors.length === 0, rec.errors);
    return how === 'script' && opened.under.length > 0;
  } finally {
    await ctx.close();
  }
}

// ── 16. layout ────────────────────────────────────────────────────────

async function scenarioLayout() {
  section('16. Layout');
  {
    // Dark mode: the sheet's edge against the dark cards it floats over.
    const { ctx, page, rec } = await sheetOn('desktop', { url: PILOT_GEN, scroll: 900, dark: true });
    await pressable(page);
    const m = await page.evaluate(() => {
      const parse = (c) => {
        const x = String(c).match(/rgba?\(([^)]+)\)/);
        if (!x) return null;
        const p = x[1].split(/[\s,/]+/).filter(Boolean).map(Number);
        return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
      };
      const lum = (c) => {
        const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
      };
      const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
      const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const el = document.getElementById('utg-return');
      const card = Array.from(document.querySelectorAll('#resultsGrid > *')).find((n) => parseFloat(getComputedStyle(n).borderTopWidth) > 0);
      const edge = parse(getComputedStyle(el).borderTopColor);
      const fill = parse(getComputedStyle(el).backgroundColor);
      const cardEdge = card ? getComputedStyle(card).borderTopColor : null;
      const darkCard = { r: 0x1e, g: 0x29, b: 0x3b, a: 1 };
      const pixel = edge && fill ? over(edge, fill.a < 1 ? darkCard : fill) : null;
      return {
        dark: document.body.classList.contains('dark-mode'), sheetEdge: getComputedStyle(el).borderTopColor, cardEdge,
        card: card ? card.className : null, contrast: pixel ? Math.round(ratio(pixel, darkCard) * 100) / 100 : null
      };
    });
    check('S16 dark mode (1280x900): the sheet\'s edge colour differs from the result cards\' edge, and is at least 3:1 against #1e293b',
      m.dark && !!m.cardEdge && m.sheetEdge !== m.cardEdge && m.contrast !== null && m.contrast >= 3, m);
    check('S16 dark mode: no page error', rec.errors.length === 0, rec.errors);
    await ctx.close();
  }
  for (const viewport of [DESKTOP, { width: 1680, height: 1000 }]) {
    // The inline card on a generator page lines up with the results.
    const { ctx, page, rec } = await openPage({ url: PILOT_GEN, device: 'desktop', viewport, hook: hook('inline', FAST) });
    await waitCore(page);
    await seeInline(page);
    const m = await page.evaluate(() => {
      const el = document.getElementById('utg-return');
      const r = el.getBoundingClientRect();
      const g = document.getElementById('resultsGrid').getBoundingClientRect();
      let prev = el.previousElementSibling;
      while (prev && prev.getBoundingClientRect().height === 0) prev = prev.previousElementSibling;
      // What a visitor sees above it: the last drawn box before it (a
      // container's padding is empty space).
      const kids = prev ? Array.from(prev.children).map((k) => k.getBoundingClientRect()).filter((q) => q.height > 0) : [];
      const above = prev ? (kids.length ? Math.max(...kids.map((q) => q.bottom)) : prev.getBoundingClientRect().bottom) : null;
      return { left: Math.round(r.left), right: Math.round(r.right), gridLeft: Math.round(g.left), gridRight: Math.round(g.right),
        prev: prev ? prev.id || prev.className : null, gap: above === null ? null : Math.round(r.top - above) };
    });
    check(`S16 ${viewport.width}x${viewport.height}, ${PILOT_GEN}: the inline card's left and right edges are the results grid's (within 2px), 48px below the last result`,
      Math.abs(m.left - m.gridLeft) <= 2 && Math.abs(m.right - m.gridRight) <= 2 && m.gap !== null && Math.abs(m.gap - 48) <= 2 && rec.errors.length === 0,
      { m, errors: rec.errors });
    await ctx.close();
  }
  {
    const url = '/es/simbolos-de-corazon/';
    const { ctx, page, rec } = await openPage({ url, device: 'desktop', hook: hook('inline', FAST) });
    await waitCore(page);
    await seeInline(page);
    const w = await page.evaluate(() => Math.round(document.getElementById('utg-return').getBoundingClientRect().width));
    check(`S16 1280x900, ${url}: the inline card is at most 768px wide (${w}px)`, w > 0 && w <= 768 && rec.errors.length === 0, { w, errors: rec.errors });
    await ctx.close();
  }
  for (const url of [PILOT_SYMBOL, PILOT_SYMBOL_KO]) {
    const { ctx, page, rec } = await openPage({ url, device: 'desktop', hook: hook('inline', FAST) });
    await waitCore(page);
    await waitCard(page, false, 20000);
    const m = await page.evaluate(() => {
      const el = document.getElementById('utg-return');
      const prev = el.previousElementSibling;
      return { prev: prev ? prev.tagName.toLowerCase() + '.' + prev.className : null, ok: !!prev && prev.matches('p.symbol-collection-link') };
    });
    check(`S16 ${url}: the inline card comes right after the symbol page's collection link`, m.ok && rec.errors.length === 0, { m, errors: rec.errors });
    await ctx.close();
  }
  for (const device of ['iphone', 'desktop']) {
    // The copy toast over the sheet: clear of its buttons, on top.
    const url = '/library/aesthetic-symbols/';
    const { ctx, page, rec } = await openPage({ url, device, hook: hook('post_success', FAST) });
    await waitCore(page);
    // The first tile brought near the top of the screen, clear of where the
    // sheet comes; the sheet shown; then that tile copied.
    const y = await page.evaluate(() => {
      const t = Array.from(document.querySelectorAll('button.symbol-tile')).find((x) => x.getBoundingClientRect().width > 0);
      t.setAttribute('data-return-test', 'tile');
      return Math.max(0, Math.round(t.getBoundingClientRect().top + window.scrollY - 160));
    });
    await scrollTo(page, y);
    await emitCopy(page);
    await pressable(page);
    await page.locator('button.symbol-tile[data-return-test="tile"]').click();
    const full = await attempt(() => page.waitForFunction(() => {
      const t = document.getElementById('symbolToast');
      return !!t && getComputedStyle(t).opacity === '1';
    }, null, { timeout: 4000, polling: 'raf' }));
    const m = await page.evaluate(() => {
      const t = document.getElementById('symbolToast');
      const q = t.getBoundingClientRect();
      const el = document.getElementById('utg-return');
      const s = el.getBoundingClientRect();
      const hits = Array.from(el.querySelectorAll('button')).filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top;
      }).map((b) => b.textContent.trim() || b.getAttribute('aria-label'));
      return { toast: [q.left, q.top, q.right, q.bottom].map(Math.round), sheet: [s.left, s.top, s.right, s.bottom].map(Math.round), shown: !el.hidden, onButtons: hits };
    });
    check(`S16 ${device} ${url}: the copy toast at full opacity sits above the sheet, over none of its buttons`,
      full && m.shown && m.onButtons.length === 0 && m.toast[3] <= m.sheet[1] && rec.errors.length === 0, { full, m, errors: rec.errors });
    await ctx.close();
  }
  {
    // A page that names its own Home Screen icon keeps it: WebKit takes the
    // first such link, so the module adds none and re-points none. The
    // manifest link is still added.
    const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'iphone', ownTouchIcon: true, hook: hook('post_success', FAST) });
    await waitCore(page);
    const m = await page.evaluate(() => ({
      touch: Array.from(document.querySelectorAll('link[rel="apple-touch-icon"]')).map((l) => l.getAttribute('href')),
      manifest: Array.from(document.querySelectorAll('link[rel="manifest"]')).map((l) => l.getAttribute('href'))
    }));
    check(`S16 iPhone, ${PILOT_LIB}, the page's own apple-touch-icon link: still the only one, its href unchanged; the manifest link added`,
      m.touch.join() === '/apple-touch-icon.png' && m.manifest.join() === '/manifests/en.webmanifest' && rec.errors.length === 0, { m, errors: rec.errors });
    await ctx.close();
  }
}

// ── 17. generator band ────────────────────────────────────────────────

// The sheet's band as laid out, read where it is even while hidden (its
// anchored edge from its computed offset, its height from when it showed),
// and the generator's controls: the sheet must be hidden exactly while one
// of them is in the band.
async function bandWalk(label, device, anchor, ys) {
  const { ctx, page, rec } = await openPage({ url: PILOT_GEN, device, hook: hook('post_success', FAST) });
  try {
    await waitCore(page);
    await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
    if (anchor) await addAd(page, 'return-test-anchor', `left:0;right:0;bottom:0;height:${anchor}px;z-index:2147483647`, true);
    await scrollTo(page, ys[0]);
    await emitCopy(page);
    await waitCard(page, false, 8000);
    await page.waitForTimeout(400);
    const steps = [];
    for (const y of ys) {
      await scrollTo(page, y);
      await page.waitForTimeout(200);
      steps.push(await page.evaluate(() => {
        const el = document.getElementById('utg-return');
        const cs = getComputedStyle(el);
        const top = el.classList.contains('utg-return--top');
        const r = el.hidden ? null : el.getBoundingClientRect();
        return {
          y: Math.round(window.scrollY), shown: !el.hidden, top,
          edge: top ? parseFloat(cs.top) : window.innerHeight - parseFloat(cs.bottom),
          rect: r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height } : null,
          controls: Array.from(document.querySelectorAll('#mainInput, #scopeControl, #categoryTabs')).map((c) => {
            const q = c.getBoundingClientRect();
            return { id: c.id, left: q.left, right: q.right, top: q.top, bottom: q.bottom, w: q.width, h: q.height };
          }),
          offers: (window.dataLayer || []).filter((x) => x && x.event === 'return_offer').length
        };
      }));
    }
    const seen = steps.find((s) => s.rect);
    let firstShown = -1;
    const bad = [];
    steps.forEach((s, i) => {
      if (!seen) return;
      const h = seen.rect.height;
      const band = { left: seen.rect.left, right: seen.rect.right, top: s.top ? s.edge : s.edge - h, bottom: s.top ? s.edge + h : s.edge };
      const inBand = s.controls.filter((c) => c.w > 0 && c.h > 0 && c.left < band.right && c.right > band.left && c.top < band.bottom && c.bottom > band.top).map((c) => c.id);
      if (s.shown && firstShown === -1) firstShown = i;
      const offersWanted = firstShown === -1 ? 0 : 1;
      s.band = [band.left, band.top, band.right, band.bottom].map(Math.round);
      s.inBand = inBand;
      if (s.shown === (inBand.length > 0) || s.offers !== offersWanted) bad.push({ y: s.y, shown: s.shown, band: s.band, inBand, offers: s.offers, offersWanted });
    });
    const hiddenSteps = steps.filter((s) => !s.shown).length;
    check(`S17 ${label}, ${PILOT_GEN}, scroll ${ys.join(' > ')}: hidden exactly while a generator control is in the sheet's band; no return_offer until it first shows, then one`,
      !!seen && hiddenSteps > 0 && bad.length === 0, { bad, steps: steps.map((s) => ({ y: s.y, shown: s.shown, band: s.band, inBand: s.inBand, offers: s.offers })) });
    check(`S17 ${label}: no page error`, rec.errors.length === 0, rec.errors);
  } finally {
    await ctx.close();
  }
}

async function scenarioBand() {
  section('17. The generator\'s controls and the sheet\'s band');
  await bandWalk('iPhone 390x844, install_ios sheet at the bottom', 'iphone', 0, [200, 400, 200, 900]);
  await bandWalk('desktop Chrome 1280x900, bookmark sheet at the bottom', 'desktop', 0, [150, 600, 150, 900]);
  await bandWalk('iPhone 390x844 with a 100px anchor ad, install_ios sheet at the top', 'iphone', 100, [400, 0, 400]);
}

// ── 18. turning notifications off ─────────────────────────────────────

async function pushOffCase(how) {
  const config = Object.assign({}, FAST, {
    mechanisms: { order: ['push'], enabled: { push: true } }, push: { enabled: true, vapidPublicKey: DUMMY_VAPID }
  });
  const { ctx, page, rec } = await openPage({ url: PILOT_LIB, device: 'desktop', pushStandIn: how, hook: hook('post_success', config) });
  const what = how === 'ok' ? 'unsubscribe() removes the subscription' : how === 'false' ? 'unsubscribe() resolves false' : 'unsubscribe() rejects';
  try {
    await waitCore(page);
    await emitCopy(page);
    await pressable(page);
    const c = await cardState(page);
    await page.locator('#utg-return .utg-return-btn--primary').click();
    const on = await attempt(() => waitStatus(page, 'Notifications on'));
    let st = await stored(page);
    check(`S18 (${what}) "Turn on" in the push card: "Notifications on", a "Turn off" button, push stored as on`,
      !!c && c.mech === 'push' && on && !!st.state.push && st.state.push.on === true && (await cardState(page)).buttons.indexOf('Turn off') !== -1,
      { card: c && c.mech, on, push: st.state.push });
    await page.waitForTimeout(PRESS_GUARD_MS + 100); // past the hold on the button that took Turn on's place
    await page.locator('#utg-return button', { hasText: 'Turn off' }).click();
    await page.waitForTimeout(1200);
    const card = await cardState(page);
    st = await stored(page);
    const rows = await rowsOf(page);
    const unsub = pick(rows, 'return_unsubscribe');
    const pushLog = await page.evaluate(() => window.__push);
    const answered = ctx.pushAnswers.slice();
    if (how === 'ok') {
      check(`S18 (${what}) "Turn off": the card closes, one return_unsubscribe (push, user), push no longer stored as on`,
        card === null && unsub.length === 1 && rowIs(unsub[0], 'push', 'user', 'rx1:post_success', 'en') && st.state.push === null && !!st.state.never.push,
        { card, rows: rows.map(brief), push: st.state.push, never: st.state.never });
    } else {
      check(`S18 (${what}) "Turn off": the card keeps "Turn off" and says it did not work`,
        !!card && card.status === "Couldn't turn off notifications. Try again later." && card.buttons.indexOf('Turn off') !== -1, card);
      check(`S18 (${what}) ... push still stored as on, never.push unset, no return_unsubscribe row`,
        !!st.state.push && st.state.push.on === true && !st.state.never.push && unsub.length === 0, { push: st.state.push, never: st.state.never, rows: rows.map(brief) });
    }
    check(`S18 (${what}) the stand-ins were used: one permission answer, one worker registration, one subscription, unsubscribe() asked; /api/push answered in the browser (subscribe, unsubscribe)`,
      pushLog.asked === 1 && pushLog.registered === 1 && pushLog.subscribed === 1 && pushLog.unsubscribed >= 1 && answered.join() === 'subscribe,unsubscribe',
      { pushLog, answered });
    check(`S18 (${what}) the browser's own PushManager was never asked; nothing reached the local server's /api/push; no page error`,
      (await page.evaluate(() => window.__returnTestPushSubscribe || 0)) === 0 && pushEndpointHits === 0 && rec.errors.length === 0,
      { pushHits: pushEndpointHits, errors: rec.errors });
  } finally {
    await ctx.close();
  }
}

async function scenarioPushOff() {
  section('18. Turning notifications off (stand-ins for the browser\'s push pieces, desktop Chrome)');
  await pushOffCase('false');
  await pushOffCase('reject');
  await pushOffCase('ok');
}

// ── 19. autofocus ─────────────────────────────────────────────────────

async function scenarioAutofocus() {
  section('19. An autofocused box (iPhone 390x844, a tap that leaves focus in the box)');
  for (const url of AUTOFOCUS_PAGES) {
    const { ctx, page, rec } = await openPage({ url, device: 'iphone', safariTap: true, hook: hook('post_success', FAST) });
    try {
      await waitCore(page);
      const start = await page.evaluate(() => {
        const a = document.activeElement;
        return { active: a ? a.tagName + (a.id ? '#' + a.id : '') : null, suppressed: window.UltraTextGen.returnCore.isSuppressed() };
      });
      check(`S19 ${url}: at load the box has focus, and that alone does not count as typing`,
        /^(TEXTAREA|INPUT)#mainInput$/.test(start.active || '') && start.suppressed === false, start);
      // A tap on the first enabled Copy; focus stays in the box.
      const copy = page.locator('.copy-btn:not([disabled])').first();
      await copy.scrollIntoViewIfNeeded();
      await copy.tap();
      const shown = await attempt(() => waitCard(page, true, 6000));
      const s = await page.evaluate(() => {
        const el = document.getElementById('utg-return');
        const band = el && !el.hidden ? el.getBoundingClientRect() : null;
        return {
          active: document.activeElement ? document.activeElement.id : null,
          suppressed: window.UltraTextGen.returnCore.isSuppressed(),
          offers: (window.dataLayer || []).filter((x) => x && x.event === 'return_offer').map((x) => x.return_mechanism + ' ' + x.return_detail),
          band: band ? [band.top, band.bottom].map(Math.round) : null
        };
      });
      check(`S19 ${url}: a tap on an enabled Copy, focus still in the box: the sheet shows, one return_offer (install_ios, post_success)`,
        shown && s.active === 'mainInput' && s.suppressed === false && s.offers.join() === 'install_ios post_success',
        { shown, ...s, why: shown ? null : await whyHidden(page) });
      // The box brought on screen with it and every other generator control
      // at least CLEAR_PX clear of the sheet's band: from the box near the
      // top of the screen, 10px at a time towards the band (the header and
      // the style-tab bar change the layout as the page scrolls, so each
      // step is measured, not computed). A position counts once the sheet
      // has settled shown there (settled()); where it hides instead, the
      // guard's reason is kept and the search goes on.
      let to = null;
      const tried = [];
      if (s.band) {
        let y = await page.evaluate(() => Math.max(0, Math.round(document.getElementById('mainInput').getBoundingClientRect().top + window.scrollY - 70)));
        for (let i = 0; i < 60 && to === null; i++) {
          await scrollTo(page, y);
          let m = await clearOfBand(page, s.band);
          if (m.ok && await settled(page, 2500)) {
            m = await clearOfBand(page, s.band);
            if (m.ok) to = m.y;
            else tried.push(`${m.y}: moved while settling (${m.near.join(' ') || 'the box'})`);
          } else if (m.ok) {
            tried.push(`${m.y}: hidden (${(await whyHidden(page)).rules.join(' ') || 'no rule'})`);
          } else if (m.near.length) {
            tried.push(`${m.y}: ${m.near.join(' ')} within ${CLEAR_PX}px of the band`);
          }
          if (to !== null || m.bottom > s.band[0] - CLEAR_PX || y === 0) break;
          y = Math.max(0, y - 10);
        }
      }
      // Then a tap in the box itself: the visitor is about to type. If the
      // sheet is not showing right before it, the guard's reason goes into
      // the failure.
      const box = await page.evaluate(() => {
        const q = document.getElementById('mainInput').getBoundingClientRect();
        const el = document.getElementById('utg-return');
        return { x: q.left + Math.min(40, q.width / 2), y: q.top + q.height / 2, shown: !el.hidden, scrollY: Math.round(window.scrollY) };
      });
      const why = box.shown ? null : await whyHidden(page);
      if (to !== null) await page.touchscreen.tap(box.x, box.y);
      await frames(page, 2);
      const after = await page.evaluate(() => ({
        suppressed: window.UltraTextGen.returnCore.isSuppressed(),
        hidden: document.getElementById('utg-return').hidden,
        active: document.activeElement ? document.activeElement.id : null,
        offers: (window.dataLayer || []).filter((x) => x && x.event === 'return_offer').length
      }));
      check(`S19 ${url}: a tap in the box (on screen, every control ${CLEAR_PX}px clear of the band, the sheet settled and showing): suppressed, and the sheet hidden within two frames, still one return_offer`,
        to !== null && box.shown && after.active === 'mainInput' && after.suppressed === true && after.hidden === true && after.offers === 1,
        { band: s.band, to, box, why, tried, ...after });
      await page.keyboard.type('ab');
      await frames(page, 2);
      const typing = await page.evaluate(() => ({ suppressed: window.UltraTextGen.returnCore.isSuppressed(), hidden: document.getElementById('utg-return').hidden }));
      check(`S19 ${url}: typing keeps it suppressed and hidden`, typing.suppressed === true && typing.hidden === true, typing);
      check(`S19 ${url}: no page error`, rec.errors.length === 0, rec.errors);
    } finally {
      await ctx.close();
    }
  }
}

// ── run ───────────────────────────────────────────────────────────────

async function guarded(label, fn) {
  try {
    await fn();
  } catch (e) {
    check(`${label} ran to the end`, false, String((e && e.message) || e).split('\n')[0]);
  } finally {
    while (contexts.length) {
      const c = contexts.pop();
      await c.close().catch(() => {});
    }
  }
}

async function main() {
  const server = await serve(ROOT);
  BASE = `http://127.0.0.1:${server.address().port}`;
  try {
    browser = await chromium.launch();
  } catch (e) {
    console.error(`return-browser: UNKNOWN, no browser (${String(e.message).split('\n')[0]}). Run: npx playwright install chromium`);
    server.close();
    process.exit(2);
  }
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  console.log(`return-browser: serving ${ROOT}${SHOTS ? `; screenshots to ${SHOTS}` : ''}`);

  const run = [
    ['S1', scenarioShippedOff], ['S2', scenarioPostSuccess], ['S2b', scenarioTypedText], ['S3', scenarioInline],
    ['S4', scenarioControl], ['S5', scenarioAdGuard], ['S6', scenarioStorageBlocked], ['S7', scenarioMeasure],
    ['S8', scenarioPlatforms], ['S9', scenarioCards], ['S10', scenarioConsent], ['S11', scenarioQuiet],
    ['S12', scenarioBookmark], ['S13', scenarioFollow], ['S14', scenarioPresses], ['S15', scenarioPhone],
    ['S16', scenarioLayout], ['S17', scenarioBand], ['S18', scenarioPushOff], ['S19', scenarioAutofocus]
  ];
  if (run.map((r) => r[0]).join() !== SECTIONS.join()) throw new Error('the section list and the run list differ');
  // A section that ran and added no check checked nothing: the run says
  // which, and never exits 0 for it (the whole-run check below does not
  // count as one of its checks).
  const empty = [];
  for (const [id, fn] of run) {
    if (ONLY && ONLY.indexOf(id) === -1) continue;
    const before = results.length;
    await guarded(id, fn);
    if (results.length === before) empty.push(id);
  }

  section('Whole run');
  check('no request reached the push endpoint (/api/push)', pushEndpointHits === 0, `${pushEndpointHits} request(s)`);

  await browser.close();
  server.close();

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nreturn-browser: ${results.length - failed}/${results.length} passed (${ROOT}); ${aborted} third-party request(s) aborted` +
    (SHOTS ? `; ${shotsSaved.length} screenshot(s) in ${SHOTS}` : ''));
  if (empty.length) {
    console.error(`return-browser: UNKNOWN, ${empty.join(', ')} ran and checked nothing; a run that checks nothing is not a pass.`);
    process.exit(failed ? 1 : 2);
  }
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(`return-browser: UNKNOWN, harness error: ${(e && (e.stack || e.message)) || e}`);
  process.exit(2);
});
