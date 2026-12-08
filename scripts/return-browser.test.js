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
 *      only once it is on screen; the bookmark key thanks the visitor
 *   4  control arm: one exposure row, no UI file, no card; the manifest and
 *      Home Screen icon links in every arm; a locale page gets its own
 *      manifest and locale
 *   5  ad guard: hidden while an ad overlaps the sheet, back when it goes,
 *      above a displayed anchor ad; on a phone it moves to the top, 8px
 *      below whatever of the site header is still on screen, with the
 *      page's scroll padding to match, and nothing drawn over it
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
 *      after it moves) does nothing, the same press at 600 ms works; Tab
 *      never leaves focus under the sheet; Escape on a page control closes
 *      it as Escape inside it does, Escape in the text box does not;
 *      closing by pointer moves no focus and no scroll, closing by keyboard
 *      hands focus back; the listeners it adds go when it closes
 *  15  phone sheet: the iPhone steps fold behind "Show me how" (at most
 *      190px closed, in English, Korean and four other pilot languages),
 *      open by click, Enter and Space, and are then fully on screen; the
 *      sheet stays hidden where it cannot fit whole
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
 * Chromium, a harness error, or no check ran). Never 0 without a check.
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
// The pilot generator pages whose box is autofocused, with a scroll that
// takes the box out of the phone sheet's band before the copy.
const AUTOFOCUS_PAGES = [['/category/cursive-fonts/', 300], ['/id/huruf-kecil-diatas/', 200]];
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
  const round = (v) => (typeof v === 'number' ? Math.round(v) : v);
  const times = { copyAt: round(t.copyAt), insertedAt: round(t.insertedAt), visibleAt: round(t.visibleAt), delayMs: delay, minDwellMs: dwell };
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
  check('S3 the bookmark card mounts in the page flow, as a section', /\butg-return--inline\b/.test(m.cls) && m.tag === 'SECTION' && m.mech === 'bookmark', m);
  check('S3 below the fold, and nothing on screen moved', m.top >= m.vh && m.y === before.y && Math.abs(m.h1 - before.h1) < 0.5, { m, before });
  check('S3 outside results, saved items, symbol rows, CTA cards and the footer', !m.inNoGo, m);
  check('S3 no return_offer while it is off screen', pick(rows, 'return_offer').length === 0, rows.map(brief));
  await page.evaluate(() => document.getElementById('utg-return').scrollIntoView({ block: 'center' }));
  await attempt(() => waitRows(page, 'return_offer', 1));
  await page.waitForTimeout(300);
  rows = await rowsOf(page);
  const off = pick(rows, 'return_offer');
  check('S3 one return_offer (bookmark, inline) once it is on screen', off.length === 1 && rowIs(off[0], 'bookmark', 'inline', 'rx1:inline', 'en'), rows.map(brief));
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

  await guarded('S1', scenarioShippedOff);
  await guarded('S2', scenarioPostSuccess);
  await guarded('S2b', scenarioTypedText);
  await guarded('S3', scenarioInline);
  await guarded('S4', scenarioControl);
  await guarded('S5', scenarioAdGuard);
  await guarded('S6', scenarioStorageBlocked);
  await guarded('S7', scenarioMeasure);
  await guarded('S8', scenarioPlatforms);
  await guarded('S9', scenarioCards);

  section('Whole run');
  check('no request reached the push endpoint (/api/push)', pushEndpointHits === 0, `${pushEndpointHits} request(s)`);

  await browser.close();
  server.close();

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nreturn-browser: ${results.length - failed}/${results.length} passed (${ROOT}); ${aborted} third-party request(s) aborted` +
    (SHOTS ? `; ${shotsSaved.length} screenshot(s) in ${SHOTS}` : ''));
  if (results.length === 0) {
    console.error('return-browser: UNKNOWN, no check ran.');
    process.exit(2);
  }
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(`return-browser: UNKNOWN, harness error: ${(e && (e.stack || e.message)) || e}`);
  process.exit(2);
});
