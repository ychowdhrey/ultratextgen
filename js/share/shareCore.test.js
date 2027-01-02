/**
 * shareCore.test.js — node js/share/shareCore.test.js
 *
 * Assertions for share-core.js's analytics contract: that every share_text
 * row carries the six parameters GA4 reads, that share_destination says where
 * the share actually went, and that a row is pushed only on the branch that
 * SUCCEEDED.
 *
 * The fire-on-success rule shipped on 2026-09-13 and is asserted here rather
 * than assumed: it is invisible by construction — a cancelled share and a
 * completed one differ in no pixel, no gate reads a dataLayer, and the number
 * that comes out is wrong in the direction that looks like success. That is
 * exactly the shape that needs a test rather than a reading.
 *
 * Same idiom as js/saved/savedItems.test.js: no framework, no dependencies,
 * and the module is evaluated in a vm sandbox against DOM stubs. setTimeout is
 * a no-op here on purpose — nothing under test depends on a timer firing, and
 * a real one would hold the process open on showToast's 2.6s toast.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0;
const failures = [];

function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { pass++; return; }
  failures.push(`${label}\n      expected ${e}\n      actual   ${a}`);
}
function ok(cond, label) { eq(!!cond, true, label); }

const SRC = fs.readFileSync(path.join(__dirname, 'share-core.js'), 'utf8');

/* ---- DOM stubs --------------------------------------------------------- */

function makeEl(tag) {
  const listeners = {};
  const classes = new Set();
  // buildShareRow writes innerHTML then immediately reads the label span back
  // out of it. Selectors resolve to a persistent stub per element, so that
  // round trip works and a test can identify a button by its label.
  const found = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    children: [],
    dataset: {},
    style: {},
    className: '',
    textContent: '',
    innerHTML: '',
    href: '',
    title: '',
    type: '',
    disabled: false,
    hidden: false,
    isConnected: true,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c)
    },
    setAttribute(k, v) { el[k] = v; },
    getAttribute(k) { return el[k]; },
    appendChild(c) { el.children.push(c); return c; },
    removeChild(c) { el.children = el.children.filter((x) => x !== c); return c; },
    remove() {},
    insertAdjacentElement() {},
    insertAdjacentHTML() {},
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    /** Fire this element's own handlers, returning a promise so a test can
     *  await an async click handler (every share button has one). */
    click() { return Promise.all((listeners.click || []).map((fn) => fn({ target: el }))); },
    querySelector(sel) { return (found[sel] = found[sel] || makeEl('span')); },
    querySelectorAll() { return []; },
    closest() { return null; },
    getBoundingClientRect() { return { top: 0, bottom: 0 }; },
    focus() {}
  };
  /** The visible label buildShareRow stamped on this button. */
  el._label = () => (found['.pt-share-label'] ? found['.pt-share-label'].textContent : el.textContent);
  return el;
}

/**
 * Evaluate a fresh copy of share-core.js.
 *   opts.share      — a navigator.share stub, or null for a browser without it
 *   opts.canShare   — a navigator.canShare stub, or null
 *   opts.writeText  — a navigator.clipboard.writeText stub
 *   opts.lang       — the <html lang> the page carries
 *   opts.i18n       — a window.UTG_I18N table (a page that loaded i18n.js)
 * Two more options, for the utg:action signal:
 *   opts.customEvent gives the sandbox a CustomEvent, so utg:action is
 *     dispatched (every older scenario runs without one, the way this
 *     sandbox always has).
 *   opts.throwOnDispatch makes document.dispatchEvent throw, as a broken
 *     listener would in the worst case.
 * Every dispatch is recorded in `events` with the dataLayer length at that
 * moment, so a test can tell a signal sent after its row from one sent before.
 */
function load(opts) {
  const o = opts || {};
  const dataLayer = [];
  const events = [];
  const documentListeners = {};
  const navigator = {
    clipboard: { writeText: o.writeText || (async () => {}) }
  };
  if (o.share) navigator.share = o.share;
  if (o.canShare) navigator.canShare = o.canShare;

  const document = {
    documentElement: { lang: o.lang || 'en' },
    title: 'Test Page',
    body: makeEl('body'),
    createElement: makeEl,
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      (documentListeners[type] = documentListeners[type] || []).push(fn);
    },
    dispatchEvent(e) {
      if (o.throwOnDispatch) throw new Error('a listener threw');
      events.push({ type: e && e.type, detail: e && e.detail, rowsAtDispatch: dataLayer.length });
      return true;
    }
  };

  const win = {
    dataLayer,
    document,
    navigator,
    location: { origin: 'https://ultratextgen.com', pathname: '/', search: '' }
  };
  if (o.i18n) win.UTG_I18N = o.i18n;

  const sandbox = {
    window: win,
    document,
    navigator,
    URLSearchParams,
    URL: { createObjectURL: () => 'blob:stub', revokeObjectURL: () => {} },
    File: function File(parts, name, init) { this.name = name; this.type = (init && init.type) || ''; },
    Blob: function Blob() {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    console: { error() {}, warn() {}, log() {} }
  };
  if (o.customEvent) {
    sandbox.CustomEvent = function CustomEvent(type, init) { this.type = type; this.detail = init ? init.detail : undefined; };
  }
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  // The older button tests call element.click(), which executes only its own
  // handlers. Real clicks also bubble to document. Exercise that second path
  // so a self-handled platform link cannot accidentally trigger a generator
  // share and inflate analytics.
  async function dispatchClick(target) {
    const originalClosest = target.closest;
    target.closest = (selector) => selector === '.share-result-btn' &&
      String(target.className).split(' ').includes('share-result-btn') ? target : null;
    try {
      await Promise.all((documentListeners.click || []).map((fn) => fn({ target })));
    } finally {
      target.closest = originalClosest;
    }
  }
  return { UTG: win.UltraTextGen, dataLayer, document, dispatchClick, events, navigator };
}

/** An AbortError of the shape a browser throws when the sheet is dismissed. */
function abortError() {
  const e = new Error('Share canceled');
  e.name = 'AbortError';
  return e;
}

const REQUIRED_FIELDS = ['event', 'locale', 'share_method', 'share_destination',
  'share_surface', 'share_item_type'];

/** Every row carries the full parameter set — asserted on every scenario
 *  rather than once, so a field cannot go missing on one branch alone. */
function assertShape(row, label) {
  REQUIRED_FIELDS.forEach((f) => {
    ok(row && Object.prototype.hasOwnProperty.call(row, f) && row[f] !== undefined && row[f] !== null,
      `${label}: carries ${f}`);
  });
  eq(row && row.event, 'share_text', `${label}: is a share_text event`);
}

/* ---- the vocabulary ---------------------------------------------------- */

{
  const { UTG } = load({});
  const D = UTG.SHARE_DESTINATIONS;
  ok(D, 'the destination vocabulary is exported');
  eq(D.NATIVE, 'native_share', 'native share is share_destination "native_share"');
  eq(D.CLIPBOARD, 'clipboard', 'a copied link is share_destination "clipboard"');
  eq(D.PINTEREST, 'pinterest', 'Pinterest is share_destination "pinterest"');
  eq(D.DOWNLOAD, 'download', 'a saved image is share_destination "download"');
  // Named now so the first platform button built cannot invent a spelling.
  ['whatsapp', 'facebook', 'telegram', 'vk', 'x', 'reddit', 'email'].forEach((v) => {
    ok(Object.keys(D).some((k) => D[k] === v), `the vocabulary reserves "${v}"`);
  });
  ok(typeof UTG.pushShare === 'function', 'the one writer stays exported for reuse');
}

/* ---- the exported writer, both call shapes ----------------------------- */

{
  const { UTG, dataLayer } = load({ lang: 'fr' });
  // The shape a platform button would use: destination stated, not inferred.
  UTG.pushShare('link_copy', UTG.SHARE_DESTINATIONS.WHATSAPP, { surface: 'guide', itemType: 'symbol' });
  assertShape(dataLayer[0], 'explicit destination');
  eq(dataLayer[0].share_destination, 'whatsapp', 'an explicitly named destination is used verbatim');
  eq(dataLayer[0].share_method, 'link_copy', 'and does not disturb share_method');
  eq(dataLayer[0].share_surface, 'guide', 'nor the surface');
  eq(dataLayer[0].locale, 'fr', 'nor the locale');

  // The 2026-09-13 two-argument shape, still valid on a public namespace.
  UTG.pushShare('native', { surface: 'library', itemType: 'collection' });
  assertShape(dataLayer[1], 'two-argument shape');
  eq(dataLayer[1].share_destination, 'native_share', 'an omitted destination is derived, never left undefined');
  eq(dataLayer[1].share_surface, 'library', 'and the creation is still read as the creation');
}

/* ---- native share: success -------------------------------------------- */

(async () => {

{
  let shared = null;
  const { UTG, dataLayer } = load({ share: async (p) => { shared = p; } });
  const out = await UTG.shareCreation({
    input: 'hi', output: '𝗵𝗶', styleId: 'bold', surface: 'library', itemType: 'symbol'
  });
  eq(out, 'native', 'a completed native share resolves "native"');
  eq(dataLayer.length, 1, 'a completed native share pushes exactly one row');
  assertShape(dataLayer[0], 'native share');
  eq(dataLayer[0].share_destination, 'native_share',
    'a completed native share records share_destination native_share');
  eq(dataLayer[0].share_method, 'native', 'and keeps share_method "native"');
  eq(dataLayer[0].share_surface, 'library', 'and the caller-stamped surface');
  eq(dataLayer[0].share_item_type, 'symbol', 'and the caller-stamped item type');
  ok(shared && shared.url.indexOf('q=hi') !== -1, 'the share payload is unchanged');
}

/* ---- native share: cancelled ------------------------------------------ */

{
  const { UTG, dataLayer } = load({ share: async () => { throw abortError(); } });
  const out = await UTG.shareCreation({ input: 'hi', output: '𝗵𝗶' });
  eq(out, 'aborted', 'closing the sheet resolves "aborted"');
  eq(dataLayer.length, 0, 'a cancelled native share pushes NO share_text row');
}

/* ---- clipboard fallback: no Web Share API ----------------------------- */

{
  let copied = null;
  const { UTG, dataLayer } = load({ writeText: async (t) => { copied = t; } });
  const out = await UTG.shareCreation({ input: 'hi', surface: 'symbol', itemType: 'collection' });
  eq(out, 'copied', 'a browser without navigator.share copies the link');
  eq(dataLayer.length, 1, 'and pushes one row');
  assertShape(dataLayer[0], 'clipboard fallback');
  eq(dataLayer[0].share_destination, 'clipboard',
    'a copied link records share_destination clipboard');
  eq(dataLayer[0].share_method, 'link_copy', 'and keeps share_method "link_copy"');
  ok(copied && copied.indexOf('q=hi') !== -1, 'the copied link is unchanged');
}

/* ---- clipboard fallback: the write fails ------------------------------ */

{
  const { UTG, dataLayer } = load({ writeText: async () => { throw new Error('denied'); } });
  const out = await UTG.shareCreation({ input: 'hi' });
  eq(out, 'failed', 'a denied clipboard resolves "failed"');
  eq(dataLayer.length, 0, 'and pushes NO share_text row');
}

/* ---- clipboard fallback: the API refuses, execCommand still copies ---- */

// Some in-app browsers refuse writeText while the older copy command works, and
// an old webview has no Clipboard API at all. The style card's Copy succeeds
// there, so Copy link must too.
for (const [name, navPatch] of [
  ['a refused API', (nav) => { nav.clipboard = { writeText: async () => { throw new Error('denied'); } }; }],
  ['no API', (nav) => { nav.clipboard = undefined; }]
]) {
  for (const works of [true, false]) {
    const { UTG, dataLayer, document, navigator } = load();
    navPatch(navigator);
    let written = null;
    const made = document.createElement;
    document.createElement = (tag) => Object.assign(made(tag), { select() { written = this.value; } });
    document.body.removeChild = () => {};
    document.execCommand = () => works;
    const out = await UTG.shareCreation({ input: 'hi' });
    eq(out, works ? 'copied' : 'failed', `${name}, execCommand ${works}: the answer is execCommand's`);
    eq(dataLayer.length, works ? 1 : 0, `${name}, execCommand ${works}: a row only for a real copy`);
    if (works) ok(written && written.indexOf('q=hi') !== -1, `${name}: the fallback writes the link`);
  }
}

/* ---- native share errors into the clipboard fallback ------------------ */

{
  const { UTG, dataLayer } = load({ share: async () => { throw new Error('NotAllowedError'); } });
  const out = await UTG.shareCreation({ input: 'hi' });
  eq(out, 'copied', 'a non-abort native failure falls through to the clipboard');
  eq(dataLayer.length, 1, 'and pushes one row, not two');
  eq(dataLayer[0].share_destination, 'clipboard', 'recorded as clipboard, not native_share');
  eq(dataLayer[0].share_method, 'link_copy', 'and as link_copy, not native');
}

/* ---- clipboard fallback: fallback "text" copies the items -------------- */

{
  // A saved shortlist of several symbols has no link that carries the items.
  // Copying the page URL handed the recipient a page instead of the list.
  let copied = null;
  const { UTG, dataLayer } = load({ writeText: async (t) => { copied = t; } });
  const out = await UTG.shareCreation({
    output: '★ ♥', url: 'https://ultratextgen.com/ko/library/x/',
    surface: 'library_saved', itemType: 'collection', fallback: 'text'
  });
  eq(out, 'copied', 'fallback "text" still resolves "copied"');
  eq(copied, '★ ♥', 'and copies the items, not the URL');
  eq(dataLayer.length, 1, 'one row');
  assertShape(dataLayer[0], 'text fallback');
  eq(dataLayer[0].share_method, 'link_copy', 'the method is the existing clipboard copy');
  eq(dataLayer[0].share_destination, 'clipboard', 'the destination is the clipboard, nothing invented');
  eq(dataLayer[0].share_format, 'text', 'share_format says what left the page: text, not a link');
}

{
  // The native sheet is unchanged: it already carries the items as text.
  let shared = null;
  const { UTG } = load({ share: async (p) => { shared = p; } });
  await UTG.shareCreation({ output: '★ ♥', url: 'https://ultratextgen.com/x/', fallback: 'text' });
  eq(shared && shared.text, '★ ♥', 'native share still sends the items as text');
}

{
  // Without the option, nothing about the link path changes.
  let copied = null;
  const { UTG, dataLayer } = load({ writeText: async (t) => { copied = t; } });
  await UTG.shareCreation({ output: '★', url: 'https://ultratextgen.com/x/?symbol=%E2%98%85' });
  eq(copied, 'https://ultratextgen.com/x/?symbol=%E2%98%85', 'the default fallback still copies the link');
  eq(dataLayer[0].share_format, 'link', 'and records a link');
}

{
  const { UTG } = load({});
  const withText = UTG.buildShareButton({ text: '★ ♥', fallback: 'text', linkCopied: '복사됨!', failedLabel: '✗ 실패' });
  eq(withText.dataset.shareFallback, 'text', 'buildShareButton stamps fallback "text" for the delegated handler');
  eq(withText.dataset.shareCopied, '복사됨!', 'and the host-supplied copied label');
  eq(withText.dataset.shareFailed, '✗ 실패', 'and the host-supplied failed label');
  const plain = UTG.buildShareButton({ text: '★' });
  eq(plain.dataset.shareFallback, undefined, 'a button without the option copies the link as before');
}

/* ---- locale ------------------------------------------------------------ */

{
  const { UTG, dataLayer } = load({ writeText: async () => {}, lang: 'de' });
  await UTG.shareCreation({ input: 'hi' });
  eq(dataLayer[0].locale, 'de', 'locale comes from <html lang>');
}
{
  // Normalised exactly as script.js normalises it for generate_text, so the
  // one GA4 `locale` dimension means one thing across both events.
  const { UTG, dataLayer } = load({ writeText: async () => {}, lang: 'zh-TW' });
  await UTG.shareCreation({ input: 'hi' });
  eq(dataLayer[0].locale, 'zh', 'and is normalised the same way generate_text normalises it');
}

/* ---- share as image ---------------------------------------------------- */

function stubCanvas(UTG) {
  UTG.renderCreationImage = () => ({ toBlob: (cb) => cb({ type: 'image/png' }) });
}

{
  const { UTG, dataLayer } = load({ share: async () => {}, canShare: () => true });
  stubCanvas(UTG);
  const out = await UTG.shareCreationAsImage({ output: '𝗵𝗶', styleId: 'bold', surface: 'generator' });
  eq(out, 'image', 'a completed image share resolves "image"');
  eq(dataLayer.length, 1, 'and pushes one row');
  assertShape(dataLayer[0], 'image share');
  eq(dataLayer[0].share_destination, 'native_share',
    'an image shared through the sheet is native_share');
  eq(dataLayer[0].share_method, 'image', 'and keeps share_method "image"');
}

{
  const { UTG, dataLayer } = load({ share: async () => { throw abortError(); }, canShare: () => true });
  stubCanvas(UTG);
  const out = await UTG.shareCreationAsImage({ output: '𝗵𝗶' });
  eq(out, 'aborted', 'a cancelled image share resolves "aborted"');
  eq(dataLayer.length, 0, 'and pushes NO share_text row');
}

{
  // No file sharing: the PNG is downloaded instead. It reached no share
  // target, and the row says so rather than borrowing the native spelling.
  const { UTG, dataLayer } = load({});
  stubCanvas(UTG);
  const out = await UTG.shareCreationAsImage({ output: '𝗵𝗶', surface: 'printables', itemType: 'printable' });
  eq(out, 'image_download', 'with no file sharing the image downloads');
  eq(dataLayer.length, 1, 'and pushes one row');
  assertShape(dataLayer[0], 'image download');
  eq(dataLayer[0].share_destination, 'download',
    'a downloaded image is share_destination "download"');
  eq(dataLayer[0].share_method, 'image_download', 'and keeps share_method "image_download"');
}

/* ---- selection image: layout (2026-10-01) ------------------------------ */
/* The library "Select and share image" picture. Its content is only what the
   visitor picked, so the layout is the part that can go wrong silently: an
   item dropped to make the rest fit, or a reordered phrase. */

{
  const { UTG } = load({});
  const L = UTG.layoutSelection;
  ok(typeof L === 'function', 'layoutSelection is exported');
  const flat = (lay) => lay.lines.reduce((a, r) => a.concat(r), []);

  const one = L([1.2], { maxW: 860, maxH: 800, maxFont: 360 });
  eq(one.lines, [[0]], 'one item is one row');
  ok(one.fontSize >= 300, 'one emoji is drawn large (>= 300px on the 1080 card)');

  const three = L([1.2, 1.2, 1.2], { maxW: 860, maxH: 800 });
  eq(three.lines, [[0, 1, 2]], 'three emoji stay on one row, read as one phrase');

  const ten = L(new Array(10).fill(1.3), { maxW: 860, maxH: 800 });
  eq(ten.lines.map((r) => r.length), [5, 5], 'ten flags (ASEAN) sit as 5 + 5');
  const five = L(new Array(5).fill(1.27), { maxW: 860, maxH: 800 });
  eq(five.lines.map((r) => r.length), [3, 2], 'five emoji sit as 3 + 2, not a two-column stack');

  const seven = L([1, 1, 1, 1, 1, 1, 1], { maxW: 860, maxH: 800 });
  eq(flat(seven), [0, 1, 2, 3, 4, 5, 6], 'every item is kept, in the order chosen');
  const sizes = seven.lines.map((r) => r.length);
  ok(Math.max.apply(null, sizes) - Math.min.apply(null, sizes) <= 1, 'rows are balanced (no 6 + 1)');

  const fifty = L(new Array(50).fill(1.2), { maxW: 860, maxH: 800, minFont: 44 });
  ok(fifty.lines.length >= 6, 'fifty items fill the card as a block, not a thin band of long rows');
  ok(fifty.fontSize >= 65, 'and draw at 65px or more on the 1080 card');
  eq(flat(fifty).length, 50, 'fifty items: none dropped');
  ok(fifty.fits, 'fifty single emoji still fit legibly (>= 44px)');

  const wide = L(new Array(50).fill(9), { maxW: 860, maxH: 800, minFont: 44 });
  eq(flat(wide).length, 50, 'items too wide to fit are still all present in the layout');
  eq(wide.fits, false, 'and the layout says they do not fit, instead of shrinking them silently');

  eq(L([], {}).fits, false, 'an empty selection does not fit anything');
}

/* ---- shareImageBlob: the selection's opt-ins (2026-10-01) -------------- */

{
  let payload = null;
  const { UTG, dataLayer } = load({ share: async (p) => { payload = p; }, canShare: () => true });
  await UTG.shareImageBlob({ type: 'image/png' },
    { filename: 'x.png', surface: 'library_selection', itemType: 'selection', noTitle: true });
  ok(payload && !('title' in payload) && !('text' in payload),
    'noTitle sends the file alone: no page title arrives as if the visitor wrote it');
  eq(dataLayer[0].share_surface, 'library_selection', 'the selection is its own surface');
  eq(dataLayer[0].share_item_type, 'selection', 'and its own item type');
}

{
  let shared = false;
  const { UTG, dataLayer } = load({ share: async () => { shared = true; }, canShare: () => true });
  const out = await UTG.shareImageBlob({ type: 'image/png' }, { filename: 'x.png', mode: 'download' });
  eq(out, 'downloaded', 'mode "download" downloads');
  eq(shared, false, 'and never opens the share sheet');
  eq(dataLayer[0].share_method, 'image_download', 'recorded as a download');
}

{
  const err = new Error('nope'); err.name = 'NotAllowedError';
  const { UTG, dataLayer } = load({ share: async () => { throw err; }, canShare: () => true });
  const out = await UTG.shareImageBlob({ type: 'image/png' }, { filename: 'x.png', downloadOnError: false });
  eq(out, 'failed', 'downloadOnError:false resolves "failed" when the sheet errors');
  eq(dataLayer.length, 0, 'and records nothing: no download the visitor did not ask for');
}

{
  const err = new Error('nope'); err.name = 'NotAllowedError';
  const { UTG, dataLayer } = load({ share: async () => { throw err; }, canShare: () => true });
  const out = await UTG.shareImageBlob({ type: 'image/png' }, { filename: 'x.png' });
  eq(out, 'downloaded', 'without the opt-in an erroring sheet still falls back to a download (printables unchanged)');
  eq(dataLayer.length, 1, 'recorded once');
}

{
  // With a share sheet the picture is the caller's choice; without one the
  // link icon is forced, because a link is what the press copies (2026-11-01).
  const { UTG } = load({ share: async () => {} });
  const b = UTG.buildShareButton({ label: 'Share', icon: 'link' });
  ok(/M13\.828 10\.172/.test(b.innerHTML), 'icon "link" draws the link icon');
  eq(b.className, 'share-result-btn', 'and keeps the Share class, so the same delegated share runs');
  const plain = UTG.buildShareButton({ label: 'Share' });
  ok(!/M13\.828 10\.172/.test(plain.innerHTML), 'the default icon is unchanged');
  const noSheet = load({}).UTG.buildShareButton({ label: 'Share' });
  ok(/M13\.828 10\.172/.test(noSheet.innerHTML), 'without a share sheet the default icon is the link');
}

{
  // A page that translates its own buttons (library/symbol pages, no i18n.js):
  // the accessible name and tooltip come from the visible label, never the
  // English fallback sentence (WCAG 2.5.3, label in name).
  const { UTG } = load({ share: async () => {} });
  const b = UTG.buildShareButton({ label: '공유', name: '이모티콘' });
  eq(b.getAttribute('aria-label'), '공유: 이모티콘', 'caller label + name is the accessible name');
  eq(b.title, '공유', 'and the tooltip is the visible label');
  const plain = UTG.buildShareButton({ name: 'Ultra Bold' });
  eq(plain.getAttribute('aria-label'), 'Share Ultra Bold result', 'without a caller label the i18n/English text is unchanged');
}

{
  // What the button says after it copies the link, or fails to, travels with the
  // button: library pages carry no i18n.js, so the fallback was English under
  // Korean prose.
  const { UTG } = load({});
  const b = UTG.buildShareButton({ label: '공유', linkCopied: '링크 복사됨', failedLabel: '✗ 실패' });
  eq(b.dataset.shareCopied, '링크 복사됨', 'the caller\'s "link copied" text rides on the button');
  eq(b.dataset.shareFailed, '✗ 실패', 'and so does its failure text');
  const plain = UTG.buildShareButton({ label: 'Share' });
  eq(plain.dataset.shareCopied, undefined, 'a button with no caller text stays on the i18n/English path');
}

/* ---- shareImageBlob (the printables engines' path) --------------------- */

{
  const { UTG, dataLayer } = load({ share: async () => {}, canShare: () => true });
  const out = await UTG.shareImageBlob({ type: 'image/png' },
    { filename: 'sheet.png', surface: 'printables', itemType: 'printable' });
  eq(out, 'native', 'a completed blob share resolves "native"');
  eq(dataLayer.length, 1, 'and pushes one row');
  assertShape(dataLayer[0], 'blob share');
  eq(dataLayer[0].share_destination, 'native_share', 'recorded as native_share');
  eq(dataLayer[0].share_surface, 'printables', 'with the printables surface');
}

{
  const { UTG, dataLayer } = load({ share: async () => { throw abortError(); }, canShare: () => true });
  const out = await UTG.shareImageBlob({ type: 'image/png' }, { filename: 'sheet.png' });
  eq(out, 'aborted', 'a cancelled blob share resolves "aborted"');
  eq(dataLayer.length, 0, 'and pushes NO share_text row');
}

{
  const { UTG, dataLayer } = load({});
  const out = await UTG.shareImageBlob({ type: 'image/png' },
    { filename: 'sheet.png', surface: 'printables', itemType: 'printable' });
  eq(out, 'downloaded', 'with no file sharing the blob downloads');
  eq(dataLayer.length, 1, 'and pushes one row');
  eq(dataLayer[0].share_destination, 'download', 'recorded as download');
  eq(dataLayer[0].share_method, 'image_download', 'with share_method image_download');
}

/* ---- share_format (2026-09-30) ----------------------------------------- */
/* WHAT left the page. Always present as a key (GTM keeps the last value of
   a key, so an omitted one would inherit the previous row's). */

{
  const { UTG, dataLayer } = load({});
  await UTG.shareImageBlob({ type: 'image/gif' },
    { filename: 'zalgo-text.gif', surface: 'zalgo', itemType: 'gif', format: 'gif' });
  eq(dataLayer[0].share_format, 'gif', 'a GIF blob records share_format "gif"');
  eq(dataLayer[0].share_surface, 'zalgo', 'with the zalgo surface');
  eq(dataLayer[0].share_item_type, 'gif', 'and item type gif');
}

{
  const { UTG, dataLayer } = load({});
  await UTG.shareImageBlob({ type: 'image/gif' }, { filename: 'x.gif' });
  eq(dataLayer[0].share_format, 'gif', 'an unstated format is read from the blob type');
}

{
  const { UTG, dataLayer } = load({});
  UTG.pushShare('image_download', { surface: 'zalgo' });
  UTG.pushShare('link_copy', {});
  UTG.pushShare('pinterest', {});
  eq(dataLayer[0].share_format, 'png', 'the PNG card path defaults to png');
  eq(dataLayer[1].share_format, 'link', 'a link share is "link"');
  ok(Object.prototype.hasOwnProperty.call(dataLayer[2], 'share_format') && dataLayer[2].share_format === null,
    'a pin carries the key as an honest null, never omitted');
}

/* ---- an unstamped surface is named, never counted as the generator ------ */
/* Until 2026-11-01 a caller that passed no surface was recorded as
   "generator", which made 47.7% of attributable rows unreadable (2026-10-09,
   F3). The default now says what it is. */

{
  const { UTG, dataLayer } = load({});
  UTG.pushShare('link_copy', {});
  UTG.pushShare('native', { surface: 'generator' });
  eq(dataLayer[0].share_surface, 'unstamped', 'a row with no stated surface reads "unstamped"');
  eq(dataLayer[1].share_surface, 'generator', 'and "generator" is only ever a stated value');
  const row = UTG.buildShareRow({ url: 'https://ultratextgen.com/x/', labels: { share: 'Share', copyLink: 'Copy link' } });
  ok(row, 'a share row with no surface still builds');
}

/* ---- the label says what the press does (2026-11-01) ------------------- */
/* With navigator.share the primary button opens the OS sheet and says Share.
   Without it the press copies the link, and the button says so up front in
   the page language, or keeps its translated Share label when the page has no
   "Copy link" in that language. The icon says link either way. */

{
  const { UTG } = load({ share: async () => {} });
  const b = UTG.buildShareButton({ name: 'Ultra Bold' });
  eq(b.dataset.shareAction, 'share', 'with a share sheet the button is a share');
  eq(b.querySelector('.share-result-label').textContent, 'Share', 'and says Share');
  eq(b.getAttribute('aria-label'), 'Share Ultra Bold result', 'with the share accessible name');
  ok(!/M13\.828 10\.172/.test(b.innerHTML), 'and the share icon');
}

{
  const { UTG } = load({});
  const b = UTG.buildShareButton({ name: 'Ultra Bold' });
  eq(b.dataset.shareAction, 'copy_link', 'without a share sheet the button is a copy of the link');
  eq(b.querySelector('.share-result-label').textContent, 'Copy link', 'and says so on an English page');
  eq(b.getAttribute('aria-label'), 'Copy link: Ultra Bold', 'with a matching accessible name');
  eq(b.title, 'Copy a link to this result. It opens with your text in this style.', 'and a tooltip that describes the copy');
  ok(/M13\.828 10\.172/.test(b.innerHTML), 'and the link icon');
  eq(UTG.idleShareLabel(b), 'Copy link', 'the resting label it returns to after a press is the same');
}

{
  // A host that owns its strings (library and symbol pages, no i18n.js).
  const { UTG } = load({});
  const withCopy = UTG.buildShareButton({ label: '공유', copyLink: '링크 복사', name: '이모티콘' });
  eq(withCopy.querySelector('.share-result-label').textContent, '링크 복사', 'a host copyLink is the label where there is no share sheet');
  eq(withCopy.getAttribute('aria-label'), '링크 복사: 이모티콘', 'and the accessible name is built from it');
  eq(withCopy.title, '링크 복사', 'as is the tooltip');
  eq(withCopy.dataset.shareCopyLink, '링크 복사', 'and it travels on the button for the relabel');
  const without = UTG.buildShareButton({ label: '공유', name: '이모티콘' });
  eq(without.querySelector('.share-result-label').textContent, '공유', 'a host with no copyLink keeps its own Share label: never the English word');
  eq(without.dataset.shareAction, 'copy_link', 'while the action is still recorded as a copy');
  ok(/M13\.828 10\.172/.test(without.innerHTML), 'and the icon says link');
  eq(without.getAttribute('aria-label'), '공유: 이모티콘', 'with the accessible name built from the visible label');
}

{
  // A page with i18n.js: the locale table decides, and English is never the fallback.
  const de = { ui: { shareResult: { label: 'Teilen', copyLink: 'Link kopieren', title: 'T', ariaLabel: '{style}-Ergebnis teilen' } } };
  const { UTG } = load({ lang: 'de', i18n: de });
  const b = UTG.buildShareButton({ name: 'Fett' });
  eq(b.querySelector('.share-result-label').textContent, 'Link kopieren', 'a locale with shareResult.copyLink shows it');
  eq(b.getAttribute('aria-label'), 'Link kopieren: Fett', 'with its accessible name');
  const ko = { ui: { shareResult: { label: '공유', title: 'T', ariaLabel: '{style} 결과 공유' } } };
  const k = load({ lang: 'ko', i18n: ko }).UTG.buildShareButton({ name: '굵게' });
  eq(k.querySelector('.share-result-label').textContent, '공유', 'a locale without it keeps its translated Share label');
  eq(k.getAttribute('aria-label'), '굵게 결과 공유', 'and its translated accessible name');
  eq(k.dataset.shareAction, 'copy_link', 'while recording that the press copies');
}

{
  // The pure helper script.js's card template uses, same answers.
  const { UTG } = load({});
  const t = UTG.shareButtonText({ name: 'Bold' });
  eq([t.action, t.label, t.aria], ['copy_link', 'Copy link', 'Copy link: Bold'], 'shareButtonText answers for the card template');
  const s = load({ share: async () => {} }).UTG.shareButtonText({ name: 'Bold' });
  eq([s.action, s.label], ['share', 'Share'], 'and says Share where a sheet exists');
}

/* ---- the image button says Share or Download by what it can do --------- */

{
  const { UTG } = load({ share: async () => {}, canShare: () => true });
  const b = UTG.buildShareImageButton({ name: 'Ultra Bold' });
  eq(b.dataset.shareAction, 'image', 'where files can be shared the image button is a share');
  eq(b.title, 'Share as an image', 'and says so');
  eq(b.getAttribute('aria-label'), 'Share Ultra Bold result as an image', 'with the share accessible name');
}

{
  const { UTG } = load({});
  const b = UTG.buildShareImageButton({ name: 'Ultra Bold' });
  eq(b.dataset.shareAction, 'image_download', 'where they cannot, it is a download');
  eq(b.title, 'Download image', 'and says Download on an English page');
  eq(b.getAttribute('aria-label'), 'Download image: Ultra Bold', 'with a matching accessible name');
  const hosted = UTG.buildShareImageButton({ name: '이모티콘', imageTitle: '이미지로 공유', downloadTitle: '이미지 다운로드' });
  eq(hosted.title, '이미지 다운로드', 'a host downloadTitle is used where there is no file sharing');
  eq(hosted.getAttribute('aria-label'), '이미지 다운로드: 이모티콘', 'with its accessible name');
  const hostedNoDl = UTG.buildShareImageButton({ name: '이모티콘', imageTitle: '이미지로 공유' });
  eq(hostedNoDl.title, '이미지로 공유', 'a host with no downloadTitle keeps its own title: never the English word');
  const de = load({ lang: 'de', i18n: { ui: { imageSelection: { downloadImage: 'Bild herunterladen' }, shareResult: { imageTitle: 'Als Bild teilen' } } } });
  eq(de.UTG.buildShareImageButton({ name: 'Fett' }).title, 'Bild herunterladen', 'an i18n page reads imageSelection.downloadImage');
  const t = UTG.shareImageButtonText({ name: 'Bold' });
  eq([t.action, t.title], ['image_download', 'Download image'], 'shareImageButtonText answers for the card template');
}

/* ---- buildShareRow ----------------------------------------------------- */
/* One primary button, labelled Share or Copy link by whether navigator.share
   exists (2026-09-13) — both route through shareCreation, so the destination
   is decided by the branch that runs, not by the label. */

function rowButtons(UTG, opts) {
  return UTG.buildShareRow(Object.assign({
    url: () => 'https://ultratextgen.com/printables/name-tracing/?name=Ada',
    title: () => 'Name tracing',
    surface: 'printables',
    itemType: 'printable',
    labels: { share: 'Share', copyLink: 'Copy link', linkCopied: 'Link copied', pinterest: 'Save to Pinterest' }
  }, opts || {})).children;
}

{
  const { UTG, dataLayer } = load({ share: async () => {} });
  const btns = rowButtons(UTG);
  const primary = btns[0];
  eq(primary._label(), 'Share', 'with the Web Share API the primary button says Share');
  await primary.click();
  eq(dataLayer.length, 1, 'and pushes one row');
  assertShape(dataLayer[0], 'row share');
  eq(dataLayer[0].share_destination, 'native_share', 'recorded as native_share');
  eq(dataLayer[0].share_surface, 'printables', 'carrying the row surface');
}

{
  let copied = null;
  const { UTG, dataLayer } = load({ writeText: async (t) => { copied = t; } });
  const btns = rowButtons(UTG);
  const primary = btns[0];
  eq(primary._label(), 'Copy link', 'without the Web Share API it says Copy link');
  await primary.click();
  eq(dataLayer.length, 1, 'a successful copy pushes one row');
  assertShape(dataLayer[0], 'row copy link');
  eq(dataLayer[0].share_destination, 'clipboard', 'recorded as clipboard');
  eq(dataLayer[0].share_method, 'link_copy', 'with share_method link_copy');
  ok(copied && copied.indexOf('name=Ada') !== -1, 'the copied URL is unchanged');
}

{
  const { UTG, dataLayer } = load({ writeText: async () => { throw new Error('denied'); } });
  const primary = rowButtons(UTG)[0];
  await primary.click();
  eq(dataLayer.length, 0, 'a copy the clipboard refused pushes NO row');
  ok(primary.classList.contains('share-error'), 'and the Copy link button shows its failed state');
}

{
  let works = false;
  const { UTG } = load({ writeText: async () => { if (!works) throw new Error('denied'); } });
  const primary = rowButtons(UTG)[0];
  await primary.click();
  works = true;
  await primary.click();
  ok(!primary.classList.contains('share-error'), 'a copy that then works clears the failed state');
}

/* ---- buildShareRow: the Pinterest button ------------------------------- */

{
  const { UTG, dataLayer } = load({});
  const btns = rowButtons(UTG, { pinMedia: () => 'https://media.ultratextgen.com/pin.png' });
  const pin = btns.find((b) => b._label() === 'Save to Pinterest');
  ok(pin, 'the row carries a Pinterest button when pinMedia is supplied');
  await pin.click();
  eq(dataLayer.length, 1, 'clicking it pushes one row');
  assertShape(dataLayer[0], 'pinterest');
  eq(dataLayer[0].share_destination, 'pinterest', 'recorded as pinterest');
  eq(dataLayer[0].share_method, 'pinterest', 'with share_method pinterest');
  ok(pin.href.indexOf('pinterest.com/pin/create') !== -1,
    'and the pin URL it navigates to is unchanged');
  ok(pin.href.indexOf('media=') !== -1, 'media still rides along');
}

{
  const { UTG } = load({});
  eq(rowButtons(UTG).filter((b) => b._label() === 'Save to Pinterest').length, 0,
    'no Pinterest button without pinMedia — unchanged behaviour');
}

/* ---- buildPlatformShareRow: Telegram and VK (ru test, 2026-10-12) ------- */

{
  const { UTG, dataLayer } = load({ lang: 'ru' });
  const row = UTG.buildPlatformShareRow({
    url: 'https://ultratextgen.com/ru/shrift-dlya-telegram/',
    title: 'Шрифт для Телеграм | UltraTextGen',
    platforms: ['telegram', 'vk'],
    labels: { telegram: 'Отправить в Telegram', vk: 'Поделиться во ВКонтакте' }
  });
  eq(row.children.length, 2, 'one link per requested platform');
  const [tg, vk] = row.children;
  eq(tg.textContent, 'Отправить в Telegram', 'the host-supplied label is used verbatim');
  ok(tg.href.indexOf('https://t.me/share/url?url=https%3A%2F%2Fultratextgen.com%2Fru%2Fshrift-dlya-telegram%2F') === 0,
    'the Telegram link carries the encoded page URL');
  ok(tg.href.indexOf('UltraTextGen') === -1, 'the brand suffix is dropped from the shared title');
  ok(vk.href.indexOf('https://vk.com/share.php?url=') === 0, 'the VK link is the share.php dialog');
  eq(tg.target, '_blank', 'it opens in a new tab');
  eq(tg.rel, 'noopener', 'with rel=noopener');
  eq(dataLayer.length, 0, 'building the row pushes nothing');
  await tg.click();
  eq(dataLayer.length, 1, 'a click pushes exactly one row');
  assertShape(dataLayer[0], 'telegram click');
  eq(dataLayer[0].share_destination, 'telegram', 'recorded as telegram');
  eq(dataLayer[0].share_method, 'telegram', 'with share_method telegram');
  eq(dataLayer[0].share_surface, 'platform_row', 'on its own surface');
  eq(dataLayer[0].share_format, 'link', 'and the format is a link');
  eq(dataLayer[0].locale, 'ru', 'carrying the page locale');
  await vk.click();
  eq(dataLayer[1].share_destination, 'vk', 'VK is recorded as vk');
}

{
  const { UTG } = load({});
  eq(UTG.buildPlatformShareRow({ platforms: ['telegram', 'nonsense'] }).children.length, 1,
    'an unknown platform is ignored, never rendered');
  eq(UTG.buildPlatformShareRow({}).children.length, 0, 'no platforms, no links');
}

/* ---- real click bubbling: one handler owns each share ------------------ */
/* Dedicated platform links and share rows can carry the generator's CSS
   class. Clicking them must not ALSO run the document-level generator handler.
   This test runs both the element listener and the delegated document path;
   prior tests only ran the element listener and missed the duplicate. */

{
  let nativeCalls = 0;
  const { UTG, dataLayer, document, dispatchClick } = load({
    share: async () => { nativeCalls++; }
  });
  const row = UTG.buildPlatformShareRow({ platforms: ['telegram', 'vk'] });
  const [telegram, vk] = row.children;
  await telegram.click();
  await dispatchClick(telegram);
  eq(dataLayer.length, 1, 'Telegram click + bubble produces only one event');
  eq(dataLayer[0].share_method, 'telegram', 'Telegram method stays explicit');
  eq(nativeCalls, 0, 'Telegram click does not open a second native share sheet');
  await vk.click();
  await dispatchClick(vk);
  eq(dataLayer.length, 2, 'VK click + bubble adds only its own event');
  eq(dataLayer[1].share_method, 'vk', 'VK method stays explicit');
  eq(nativeCalls, 0, 'VK click does not open a second native share sheet');
  telegram.title = 'Telegram share target';
  document.querySelectorAll = (selector) => selector === '.share-result-btn' ? [telegram] : [];
  UTG.relabelShareButtons();
  eq(telegram.title, 'Telegram share target', 'locale relabel skips owned platform links');
}

{
  let clipboardWrites = 0;
  const { UTG, dataLayer, dispatchClick } = load({
    writeText: async () => { clipboardWrites++; }
  });
  // The standard share row uses bubble-btn, but hosts can supply the same
  // class as generator buttons. It still needs exactly one action.
  const custom = rowButtons(UTG, { buttonClass: 'share-result-btn' })[0];
  await custom.click();
  await dispatchClick(custom);
  eq(clipboardWrites, 1, 'custom-class share row writes to clipboard once');
  eq(dataLayer.length, 1, 'custom-class share row records one success');
  eq(dataLayer[0].share_surface, 'printables', 'share-row event keeps its surface');
}

{
  const { UTG, dataLayer, dispatchClick } = load({});
  const normal = UTG.buildShareButton({ styleId: 'bold', text: '𝗵𝗶' });
  await dispatchClick(normal);
  eq(dataLayer.length, 1, 'ordinary generator share still uses delegated handler');
  eq(dataLayer[0].share_method, 'link_copy', 'ordinary generator share keeps method');
}

{
  let nativeCalls = 0;
  const { UTG, dataLayer, dispatchClick } = load({
    share: async () => { nativeCalls++; }
  });
  const pin = rowButtons(UTG, {
    buttonClass: 'share-result-btn',
    pinMedia: () => 'https://example.test/example.png'
  }).find((button) => button._label() === 'Save to Pinterest');
  ok(pin, 'Pinterest link is present in a custom share class');
  await pin.click();
  await dispatchClick(pin);
  eq(dataLayer.length, 1, 'Pinterest click + bubble records only one intent');
  eq(dataLayer[0].share_method, 'pinterest', 'Pinterest intent method stays explicit');
  eq(nativeCalls, 0, 'Pinterest click does not open a native share sheet');
}

/* ---- utg:action: what every other module hears about a share ----------- */
/* (2026-12-08) pushShare dispatches one utg:action on document AFTER its
   row: how the share left, where the row says it went, and whether it only
   opened another site (pinterest, telegram and vk are recorded on intent).
   Never the text, the URL or a label. A cancelled or refused share pushes no
   row, so it sends no signal either. Each detail is asserted whole, so a key
   cannot be added to it unnoticed. */

const actionsOf = (events) => events.filter((e) => e.type === 'utg:action').map((e) => e.detail);
const SENTINEL = 'sentinel-typed-42';
const noTextOrUrl = (events) => JSON.stringify(events).indexOf(SENTINEL) === -1 && JSON.stringify(events).indexOf('http') === -1;

{
  let shared = null;
  const { UTG, dataLayer, events } = load({ customEvent: true, share: async (p) => { shared = p; } });
  const out = await UTG.shareCreation({ input: SENTINEL, output: SENTINEL, styleId: 'bold', surface: 'library', itemType: 'symbol' });
  eq(out, 'native', 'utg:action: a native share still completes');
  eq(dataLayer.length, 1, 'utg:action: and still pushes exactly one row');
  eq(actionsOf(events), [{ action: 'share', method: 'native', destination: 'native_share', intent: false }],
    'utg:action: a native share is announced once: method, destination, intent false');
  eq(events.map((e) => e.rowsAtDispatch), [1], 'utg:action: after its row, never before');
  ok(shared && shared.url.indexOf(SENTINEL) !== -1, 'utg:action: the sentinel was in the shared URL (so its absence below is a finding)');
  ok(noTextOrUrl(events), 'utg:action: the detail carries no text and no URL');
}

{
  const { UTG, dataLayer, events } = load({ customEvent: true, writeText: async () => {} });
  await UTG.shareCreation({ input: SENTINEL, surface: 'symbol', itemType: 'collection' });
  eq(actionsOf(events), [{ action: 'share', method: 'link_copy', destination: 'clipboard', intent: false }],
    'utg:action: a copied link is link_copy to the clipboard');
  eq(dataLayer.length, 1, 'utg:action: one row with it');
  ok(noTextOrUrl(events), 'utg:action: a copied link sends no text and no URL');
}

{
  const { UTG, dataLayer, events } = load({ customEvent: true, share: async () => { throw new Error('NotAllowedError'); } });
  await UTG.shareCreation({ input: 'hi' });
  eq(actionsOf(events), [{ action: 'share', method: 'link_copy', destination: 'clipboard', intent: false }],
    'utg:action: a native failure that fell through to the clipboard is announced once, as the clipboard');
  eq(dataLayer.length, 1, 'utg:action: and the row count is unchanged');
}

{
  const shareImg = load({ customEvent: true, share: async () => {}, canShare: () => true });
  stubCanvas(shareImg.UTG);
  await shareImg.UTG.shareCreationAsImage({ output: SENTINEL, surface: 'generator' });
  eq(actionsOf(shareImg.events), [{ action: 'share', method: 'image', destination: 'native_share', intent: false }],
    'utg:action: an image through the sheet is image to native_share');
  const dlImg = load({ customEvent: true });
  stubCanvas(dlImg.UTG);
  await dlImg.UTG.shareCreationAsImage({ output: SENTINEL, surface: 'printables', itemType: 'printable' });
  eq(actionsOf(dlImg.events), [{ action: 'share', method: 'image_download', destination: 'download', intent: false }],
    'utg:action: an image saved instead is image_download to download');
  ok(noTextOrUrl(shareImg.events.concat(dlImg.events)), 'utg:action: an image share sends no text and no URL');
}

{
  const blob = load({ customEvent: true, share: async () => {}, canShare: () => true });
  await blob.UTG.shareImageBlob({ type: 'image/png' }, { filename: 'sheet.png', surface: 'printables', itemType: 'printable' });
  const dl = load({ customEvent: true, share: async () => {}, canShare: () => true });
  await dl.UTG.shareImageBlob({ type: 'image/png' }, { filename: 'x.png', mode: 'download' });
  eq(actionsOf(blob.events).concat(actionsOf(dl.events)), [
    { action: 'share', method: 'image', destination: 'native_share', intent: false },
    { action: 'share', method: 'image_download', destination: 'download', intent: false }
  ], 'utg:action: a blob shared or downloaded is announced as what its row says');
}

{
  const { UTG, events } = load({ customEvent: true });
  const pin = rowButtons(UTG, { pinMedia: () => 'https://media.ultratextgen.com/pin.png' }).find((b) => b._label() === 'Save to Pinterest');
  await pin.click();
  eq(actionsOf(events), [{ action: 'share', method: 'pinterest', destination: 'pinterest', intent: true }],
    'utg:action: a pin only opens Pinterest, so it is an intent');
}

{
  const { UTG, dataLayer, events, dispatchClick } = load({ customEvent: true, lang: 'ru' });
  const [tg, vk] = UTG.buildPlatformShareRow({ url: 'https://ultratextgen.com/ru/x/', platforms: ['telegram', 'vk'] }).children;
  await tg.click();
  await dispatchClick(tg);
  await vk.click();
  eq(actionsOf(events), [
    { action: 'share', method: 'telegram', destination: 'telegram', intent: true },
    { action: 'share', method: 'vk', destination: 'vk', intent: true }
  ], 'utg:action: Telegram and VK only open another site: intents, one each, even when the click bubbles');
  eq(dataLayer.length, 2, 'utg:action: one row each, as before');
}

{
  const { UTG, events } = load({ customEvent: true });
  UTG.pushShare('link_copy', UTG.SHARE_DESTINATIONS.WHATSAPP, { surface: 'guide' });
  UTG.pushShare('native', { surface: 'library' });
  UTG.pushShare('mystery_method', {});
  eq(actionsOf(events), [
    { action: 'share', method: 'link_copy', destination: 'whatsapp', intent: false },
    { action: 'share', method: 'native', destination: 'native_share', intent: false },
    { action: 'share', method: 'mystery_method', destination: '', intent: false }
  ], 'utg:action: a stated destination is used, an omitted one derived as the row derives it, an unknown one empty');
  ok(actionsOf(events).every((d) => Object.keys(d).sort().join(',') === 'action,destination,intent,method'),
    'utg:action: every detail has exactly action, method, destination and intent');
}

{
  // Every branch that pushes no row sends no signal.
  const cases = [
    ['a cancelled native share', { share: async () => { throw abortError(); } }, (U) => U.shareCreation({ input: 'hi' })],
    ['a refused clipboard', { writeText: async () => { throw new Error('denied'); } }, (U) => U.shareCreation({ input: 'hi' })],
    ['a cancelled image share', { share: async () => { throw abortError(); }, canShare: () => true }, (U) => { stubCanvas(U); return U.shareCreationAsImage({ output: 'x' }); }],
    ['a cancelled blob share', { share: async () => { throw abortError(); }, canShare: () => true }, (U) => U.shareImageBlob({ type: 'image/png' }, { filename: 'x.png' })],
    ['a failed sheet with no download fallback', { share: async () => { const e = new Error('nope'); e.name = 'NotAllowedError'; throw e; }, canShare: () => true },
      (U) => U.shareImageBlob({ type: 'image/png' }, { filename: 'x.png', downloadOnError: false })],
    ['a row copy the clipboard refused', { writeText: async () => { throw new Error('denied'); } }, (U) => rowButtons(U)[0].click()]
  ];
  for (const [what, opts, run] of cases) {
    const { UTG, dataLayer, events } = load(Object.assign({ customEvent: true }, opts));
    await run(UTG);
    eq([dataLayer.length, events.length], [0, 0], `utg:action: ${what} pushes no row and dispatches nothing`);
  }
}

{
  // No CustomEvent (the sandbox every older scenario uses): the row, and
  // nothing else, exactly as before.
  const { UTG, dataLayer, events } = load({ share: async () => {} });
  const out = await UTG.shareCreation({ input: 'hi' });
  eq([out, dataLayer.length, events.length], ['native', 1, 0], 'utg:action: without CustomEvent the share and its one row are unchanged');
}

{
  // A listener that throws must not turn a completed native share into a
  // clipboard fallback (shareCreation's catch would run, and push a second row).
  const { UTG, dataLayer } = load({ customEvent: true, throwOnDispatch: true, share: async () => {} });
  const out = await UTG.shareCreation({ input: 'hi' });
  eq(out, 'native', 'utg:action: a throwing listener does not change how the share resolves');
  eq(dataLayer.map((r) => r.share_method), ['native'], 'utg:action: and costs no row and adds none');
}

/* ---- the single-writer invariant --------------------------------------- */
/* share-core.js is the site's one share implementation. The destination
   vocabulary is defeated the moment a page pushes its own share_text literal,
   and that is invisible in review — so it is asserted here rather than
   trusted. */

{
  const repo = path.join(__dirname, '..', '..');
  const SKIP = new Set(['node_modules', '.git', 'assets', 'docs', 'data']);
  const ALLOWED = new Set([
    path.join('js', 'share', 'share-core.js'),
    path.join('js', 'share', 'shareCore.test.js')
  ]);
  const offenders = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!/\.(js|html)$/.test(entry.name)) continue;
      const rel = path.relative(repo, full);
      if (ALLOWED.has(rel)) continue;
      if (fs.readFileSync(full, 'utf8').indexOf('share_text') !== -1) offenders.push(rel);
    }
  })(repo);
  eq(offenders, [], 'share-core.js is the only file that writes a share_text event');
}

/* ---- the image card: indentation and direction ------------------------- */

{
  const drawn = (output) => {
    const calls = [];
    const ctx = {
      font: '', textAlign: '', direction: 'inherit',
      measureText(t) { return { width: Array.from(t).length * parseInt(this.font, 10) * 0.5 }; },
      fillText(t, x) { calls.push({ t, x, align: this.textAlign, dir: this.direction }); },
      fillRect() {}, beginPath() {}, arc() {}, fill() {},
      createLinearGradient: () => ({ addColorStop() {} })
    };
    const h = load({});
    h.document.createElement = () => ({ getContext: () => ctx });
    h.UTG.renderCreationImage({ output });
    return calls.slice(0, -1); // the last call is the cred line
  };

  const stairs = drawn('\n\nx\n    y\n        z\n');
  eq(stairs.map((c) => c.t), ['x', '    y', '        z'], 'image: indentation is kept');
  ok(stairs.every((c) => c.align === 'left' && c.x === stairs[0].x), 'image: an indented block shares one left edge');

  const braille = drawn('\u2800\u2800x\ny');
  eq(braille[0].t, '\u2800\u2800x', 'image: leading Braille blanks are kept');
  eq(braille[1].align, 'left', 'image: a Braille-padded layout is a block');

  const wide = drawn('x\n                    staircase');
  eq(wide.map((c) => c.t), ['x', '                    staircase'], 'image: a wide shape shrinks instead of wrapping');

  const plain = drawn('one\ntwo');
  ok(plain.every((c) => c.align === 'center' && c.x === 540 && c.dir === 'ltr'), 'image: unindented text stays centred, ltr');

  eq(drawn('\u0645\u0631\u062d\u0628\u0627!')[0].dir, 'rtl', 'image: Arabic is drawn right-to-left');
  eq(drawn('\u05e9\u05dc\u05d5\u05dd')[0].dir, 'rtl', 'image: Hebrew is drawn right-to-left');
  eq(drawn('\u05e4\u05d4 Google')[0].dir, 'rtl', 'image: Hebrew opening with pe is right-to-left');
  eq(drawn('\u05df\u05dfoo\u0254')[0].dir, 'ltr', 'image: upside-down "cool" stays left-to-right');
  eq(drawn('\u061boll')[0].dir, 'ltr', 'image: a flipped semicolon does not set the direction');
  eq(drawn('\ufd3e name \ufd3f')[0].dir, 'ltr', 'image: ornament frames do not set the direction');
  eq(drawn('\u27e1 \u08ea name')[0].dir, 'ltr', 'image: a decoration mark does not set the direction');
}

/* ---- report ------------------------------------------------------------ */

console.log(`share-core: ${pass} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.error(`  FAIL  ${f}`));
  process.exit(1);
}
// A run that asserted nothing proves nothing: it is a failure, never a pass.
if (!pass) {
  console.error('  FAIL  no assertion ran: the harness is broken, not the module');
  process.exit(1);
}

})();
