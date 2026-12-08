#!/usr/bin/env node
// sw.test.mjs: the service worker's handlers, run against the server's own rules.
//
//   node scripts/sw.test.mjs
//
// Loads sw.js into a vm with a fake `self` (a showNotification recorder, a
// clients stub, a fetch recorder, a pushManager stub) and fires every event
// it listens to: install, activate, push, notificationclick and
// pushsubscriptionchange. Payloads come from buildPayload() in
// functions/api/_push-rules.js, and the worker's path, campaign and length
// rules are compared with that module on shared tables, so the worker and the
// server cannot drift apart unnoticed.
//
// Zero dependencies. One PASS/FAIL line per assertion; exits 1 on any failure,
// and 1 when no assertion ran.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://ultratextgen.com";
const ICON = "/assets/pwa/icon-192.png";
const BADGE = "/assets/pwa/badge-96.png";
const CMP = "cmp_abcdefghij";
const UTM = "utm_source=web_push&utm_medium=notification";

let passed = 0;
let failed = 0;
function t(name, ok, detail) {
  if (ok) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name}${detail === undefined ? "" : `  -- ${detail}`}`); }
}
function finish() {
  const total = passed + failed;
  if (!total) {
    console.log("FAIL no assertion ran");
    process.exit(1);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
const plain = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const show = (x) => JSON.stringify(x);

const unhandled = [];
process.on("unhandledRejection", (reason) => { unhandled.push(String(reason && reason.message || reason)); });

// functions/ holds ES modules in a package with no "type"; Node says so once
// on import. That notice is about the server's packaging, not this test.
const nodeWarningHandlers = process.listeners("warning");
process.removeAllListeners("warning");
process.on("warning", (w) => {
  if (w && w.code === "MODULE_TYPELESS_PACKAGE_JSON") return;
  for (const fn of nodeWarningHandlers) fn(w);
});

let SRC = "";
try {
  SRC = readFileSync(path.join(ROOT, "sw.js"), "utf8");
  t("sw.js is readable", SRC.length > 0);
} catch (e) {
  t("sw.js is readable", false, e.message);
  finish();
}

let rules;
try {
  rules = await import(new URL("../functions/api/_push-rules.js", import.meta.url).href);
  t("the server rules module imports", typeof rules.isCampaignPath === "function" && typeof rules.buildPayload === "function");
} catch (e) {
  t("the server rules module imports", false, e.message);
  finish();
}

// ── harness ─────────────────────────────────────────────────────────────────

const OLD_EP = "https://fcm.googleapis.com/fcm/send/old-subscription-0001";
const OLD_KEYS = { p256dh: "BOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKe", auth: "b2xkLWF1dGgtc2VjcmV0" };
const NEW_EP = "https://fcm.googleapis.com/fcm/send/new-subscription-0002";
const NEW_KEYS = { p256dh: "BNewKeyNewKeyNewKeyNewKeyNewKeyNewKeyNewKeyNewKeyNewKeyNewKeyNewKeyNewKeyNewKeyNewKeyNewKe", auth: "bmV3LWF1dGgtc2VjcmV0" };
const OPTIONS = Object.freeze({ userVisibleOnly: true, applicationServerKey: "vapid-public-key-bytes" });

function fakeSub(endpoint, keys, options) {
  return {
    endpoint,
    options,
    toJSON() { return { endpoint, expirationTime: null, keys: Object.assign({}, keys) }; }
  };
}

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json() {
      return body === undefined ? Promise.reject(new SyntaxError("Unexpected end of JSON input")) : Promise.resolve(plain(body));
    }
  };
}

function pushData(value) {
  if (value === null) return null;
  const text = typeof value === "string" ? value
    : value instanceof Uint8Array ? new TextDecoder().decode(value)
      : JSON.stringify(value);
  return { text: () => text, json: () => JSON.parse(text) };
}

// opts: windows [url], focusFails, openFails, showFails (n first calls reject),
// permission, subscribeFails, fetch (url, init, n) => Response | Promise
function loadWorker(opts = {}) {
  const listeners = {};
  const rec = { shown: [], opened: [], focused: [], fetches: [], consoleCalls: [], subscribeCalls: [], matchArgs: [], skipped: 0, claimed: 0 };
  const windows = (opts.windows || []).map((url) => ({
    url,
    focus() {
      rec.focused.push(url);
      return opts.focusFails ? Promise.reject(new Error("focus refused")) : Promise.resolve(this);
    }
  }));
  const registration = {
    showNotification(title, options) {
      rec.shown.push({ title, options: plain(options) });
      return rec.shown.length <= (opts.showFails || 0) ? Promise.reject(new TypeError("refused")) : Promise.resolve();
    },
    pushManager: {
      permissionState() { return Promise.resolve(opts.permission || "granted"); },
      subscribe(options) {
        rec.subscribeCalls.push(options);
        return opts.subscribeFails ? Promise.reject(new Error("AbortError")) : Promise.resolve(fakeSub(NEW_EP, NEW_KEYS, options));
      }
    }
  };
  const clients = {
    matchAll(args) { rec.matchArgs.push(plain(args)); return Promise.resolve(windows); },
    openWindow(url) {
      rec.opened.push(String(url));
      return opts.openFails ? Promise.reject(new TypeError("not allowed")) : Promise.resolve(null);
    },
    claim() { rec.claimed++; return Promise.resolve(); }
  };
  const recordConsole = new Proxy({}, { get: (_, key) => (...args) => { rec.consoleCalls.push([String(key), args.length]); } });
  const sandbox = {
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    registration,
    clients,
    skipWaiting() { rec.skipped++; return Promise.resolve(); },
    location: new URL(ORIGIN + "/sw.js"),
    fetch(url, init) {
      rec.fetches.push({ url: String(url), init: plain(init) });
      const handler = opts.fetch || (() => response(204));
      try { return Promise.resolve(handler(String(url), init, rec.fetches.length)); } catch (e) { return Promise.reject(e); }
    },
    URL,
    console: recordConsole
  };
  const ctx = vm.createContext(sandbox);
  sandbox.self = vm.runInContext("this", ctx);
  vm.runInContext(SRC, ctx, { filename: "sw.js" });

  async function fire(type, init = {}) {
    const waits = [];
    const event = Object.assign({ waitUntil(p) { waits.push(Promise.resolve(p)); } }, init);
    for (const fn of listeners[type] || []) fn.call(sandbox.self, event);
    const settled = await Promise.allSettled(waits);
    return { waits: waits.length, rejected: settled.filter((s) => s.status === "rejected").map((s) => String(s.reason)) };
  }
  const bodies = () => rec.fetches.map((f) => (f.init && typeof f.init.body === "string" ? JSON.parse(f.init.body) : null));
  return { listeners, rec, fire, bodies, sandbox };
}

const allWorkers = [];
function worker(opts) {
  const w = loadWorker(opts);
  allWorkers.push(w);
  return w;
}

async function push(value, opts) {
  const w = worker(opts);
  const r = await w.fire("push", { data: pushData(value) });
  return { w, r, note: w.rec.shown[0] };
}

async function click(data, opts, notificationExtra) {
  const w = worker(opts);
  let closed = 0;
  const notification = Object.assign({ data, close() { closed++; } }, notificationExtra || {});
  const r = await w.fire("notificationclick", { notification, action: "" });
  return { w, r, closed, opened: w.rec.opened, fetches: w.rec.fetches, bodies: w.bodies() };
}

const payload = (fields) => Object.assign({ v: 1, t: "New heart symbols", b: "Twelve new hearts to copy.", u: "/library/heart-symbols/", c: CMP, g: "utg-" + CMP }, fields);
const FALLBACK_NOTE = { title: "UltraTextGen", options: { body: "", icon: ICON, badge: BADGE, tag: "utg-fallback", data: { u: "/", c: "" } } };
const isFallback = (note) => same(note, FALLBACK_NOTE);
const accepted = (note) => !!note && note.options && note.options.tag !== "utg-fallback";

// ── 1. source shape ─────────────────────────────────────────────────────────

t("source: no fetch listener (addEventListener 'fetch' or onfetch)", !/addEventListener\s*\(\s*["'`]fetch["'`]/.test(SRC) && !/\bonfetch\b/.test(SRC));
t("source: no console", !/\bconsole\b/.test(SRC));
t("source: no importScripts, import or export", !/\bimportScripts\b/.test(SRC) && !/^\s*(import|export)\s/m.test(SRC));
t("source: no var", !/\bvar\s+[A-Za-z_$]/.test(SRC));
t("source: an IIFE in strict mode", /^\(function \(\) \{\s*"use strict";/m.test(SRC) && /\}\)\(\);\s*$/.test(SRC));
t("source: no Cache Storage and no respondWith", !/\bcaches\b/.test(SRC) && !/respondWith/.test(SRC));

// ── 2. registration, install, activate ──────────────────────────────────────

{
  const w = worker();
  const types = Object.keys(w.listeners).sort();
  t("registers exactly activate, install, notificationclick, push, pushsubscriptionchange",
    same(types, ["activate", "install", "notificationclick", "push", "pushsubscriptionchange"]), show(types));
  t("no fetch listener is registered", !w.listeners.fetch && w.sandbox.onfetch === undefined);
  t("each listener is registered once", types.every((k) => w.listeners[k].length === 1));
  const i = await w.fire("install");
  t("install: skipWaiting inside waitUntil", w.rec.skipped === 1 && i.waits === 1 && !i.rejected.length);
  const a = await w.fire("activate");
  t("activate: clients.claim inside waitUntil", w.rec.claimed === 1 && a.waits === 1 && !a.rejected.length);
  t("install and activate make no request", w.rec.fetches.length === 0);
}

// ── 3. push: the payload the server builds is shown as built ───────────────

{
  const built = rules.buildPayload({ id: CMP, title: "New heart symbols", body: "Twelve new hearts to copy.", url: "/library/heart-symbols/" });
  t("buildPayload() accepts the fixture campaign", built.ok, show(built));
  const { r, note, w } = await push(built.value);
  t("a buildPayload() push shows exactly one notification", w.rec.shown.length === 1 && r.waits === 1 && !r.rejected.length);
  t("title is the campaign title", note && note.title === "New heart symbols", show(note));
  t("options are exactly body, icon, badge, tag and data",
    note && same(Object.keys(note.options).sort(), ["badge", "body", "data", "icon", "tag"]), show(note && note.options));
  t("options carry the validated fields", note && same(note.options, {
    body: "Twelve new hearts to copy.", icon: ICON, badge: BADGE, tag: "utg-" + CMP, data: { u: "/library/heart-symbols/", c: CMP }
  }), show(note && note.options));
  t("showing a push makes no request", w.rec.fetches.length === 0);

  const ko = rules.buildPayload({ id: "cmp_kkkkkkkkkk", title: "새 하트 기호가 추가되었습니다", body: "", url: "/ko/library/heart-symbols/" });
  const k = await push(ko.value);
  t("non-ASCII title and an empty body survive", k.note && k.note.title === "새 하트 기호가 추가되었습니다" && k.note.options.body === "" &&
    k.note.options.tag === "utg-cmp_kkkkkkkkkk", show(k.note));
}

// ── 4. push: lengths agree with the server's limits ─────────────────────────

{
  const cases = [
    ["title of TITLE_MAX characters", { t: "x".repeat(rules.TITLE_MAX) }, true],
    ["title of TITLE_MAX + 1 characters", { t: "x".repeat(rules.TITLE_MAX + 1) }, false],
    ["title of TITLE_MAX emoji (code points, not UTF-16 units)", { t: "\u{1F600}".repeat(rules.TITLE_MAX) }, true],
    ["title of TITLE_MAX + 1 emoji", { t: "\u{1F600}".repeat(rules.TITLE_MAX + 1) }, false],
    ["empty title", { t: "" }, false],
    ["body of BODY_TEXT_MAX characters", { b: "y".repeat(rules.BODY_TEXT_MAX) }, true],
    ["body of BODY_TEXT_MAX + 1 characters", { b: "y".repeat(rules.BODY_TEXT_MAX + 1) }, false],
    ["empty body", { b: "" }, true],
    ["path of URL_MAX characters", { u: "/" + "p".repeat(rules.URL_MAX - 1) }, true],
    ["path of URL_MAX + 1 characters", { u: "/" + "p".repeat(rules.URL_MAX) }, false]
  ];
  for (const [name, fields, ok] of cases) {
    const { note } = await push(payload(fields));
    t(`limits: ${name} -> ${ok ? "shown as sent" : "fallback"}`, ok ? accepted(note) : isFallback(note), show(note));
  }
}

// ── 5. push: anything invalid shows the fallback, and always shows something ──

{
  const invalid = [
    ["no payload at all", null],
    ["empty text", ""],
    ["not JSON", "not json {"],
    ["a JSON array", "[]"],
    ["JSON null", "null"],
    ["a JSON string", "\"hello\""],
    ["a JSON number", "1"],
    ["an empty object", {}],
    ["v missing", payload({ v: undefined })],
    ["v 2", payload({ v: 2 })],
    ["v \"1\"", payload({ v: "1" })],
    ["t a number", payload({ t: 5 })],
    ["b missing", payload({ b: undefined })],
    ["b null", payload({ b: null })],
    ["u missing", payload({ u: undefined })],
    ["u //evil.com", payload({ u: "//evil.com" })],
    ["u https://evil.com/", payload({ u: "https://evil.com/" })],
    ["u javascript:alert(1)", payload({ u: "javascript:alert(1)" })],
    ["u /a/../b", payload({ u: "/a/../b" })],
    ["u /%2e%2e/", payload({ u: "/%2e%2e/" })],
    ["c uppercase", payload({ c: "cmp_ABCDEFGHIJ", g: "utg-cmp_ABCDEFGHIJ" })],
    ["c too short", payload({ c: "cmp_abc", g: "utg-cmp_abc" })],
    ["c missing", payload({ c: undefined, g: "utg-undefined" })],
    ["g another campaign's tag", payload({ g: "utg-cmp_bbbbbbbbbb" })],
    ["g without the utg- prefix", payload({ g: CMP })],
    ["g missing", payload({ g: undefined })]
  ];
  for (const [name, value] of invalid) {
    const { note, r, w } = await push(value);
    t(`invalid payload (${name}) -> exactly one fallback notification`,
      w.rec.shown.length === 1 && isFallback(note) && !r.rejected.length, show(w.rec.shown));
  }
}

{
  const { w, r } = await push(payload({}), { showFails: 1 });
  t("a notification the browser refuses is replaced by the fallback",
    w.rec.shown.length === 2 && w.rec.shown[0].options.tag === "utg-" + CMP && isFallback(w.rec.shown[1]) && !r.rejected.length, show(w.rec.shown));
  const both = await push(payload({}), { showFails: 9 });
  t("when nothing can be shown the event still settles quietly", both.w.rec.shown.length === 2 && !both.r.rejected.length);
}

// ── 6. the path rule agrees with the server's isCampaignPath ────────────────

const PATHS = [
  "/", "/library/heart-symbols/", "/ko/library/byeol-giho/", "/zh-tw/", "/a/b/c", "/a-b_c.d~e/", "/%E2%9C%93/", "/%e2%9c%93",
  "/a..b/", "/.../", "/a/.hidden", "/..%2f", "/a%2fb", "/printables/", "/" + "a".repeat(299),
  "", "a/b", "//evil.com", "//evil.com/x", "///x", "https://evil.com", "http://evil.com/", "javascript:alert(1)",
  "data:text/html,x", "/a\\b", "\\\\evil.com", "/\\evil.com", "/..", "/../", "/a/../b", "/.", "/./a", "/%2e%2e/", "/%2E%2E/a",
  "/.%2e/", "/%2e./", "/%2e", "/%zz", "/%", "/%2", "/a?b=1", "/a#b", "/a b", "/ä", "/" + "a".repeat(300), " /a", "/a\n",
  null, 123, true, {}, ["/"]
];
{
  const serverYes = PATHS.filter((p) => rules.isCampaignPath(p)).length;
  t(`path table: ${PATHS.length} inputs (30+), with both outcomes well represented`,
    PATHS.length >= 30 && serverYes >= 10 && PATHS.length - serverYes >= 10, `${serverYes} accepted of ${PATHS.length}`);
  let pushAgree = 0;
  let clickAgree = 0;
  for (const p of PATHS) {
    const server = rules.isCampaignPath(p);
    const { note } = await push(payload({ u: p }));
    const sw = accepted(note);
    if (sw === server) pushAgree++;
    else t(`push: worker and server agree on ${show(p)}`, false, `server ${server}, worker ${sw}`);

    const c = await click({ u: p, c: CMP });
    const opened = c.opened.length === 1 ? new URL(c.opened[0]) : null;
    const wantPath = server ? new URL(p, ORIGIN).pathname : "/";
    const ok = !!opened && opened.origin === ORIGIN && opened.pathname === wantPath && opened.search === `?${UTM}&utm_campaign=${CMP}`;
    if (ok) clickAgree++;
    else t(`click: ${show(p)} opens ${wantPath} on this origin`, false, show(c.opened));
  }
  t(`push: the worker's path rule agrees with isCampaignPath on all ${PATHS.length} inputs`, pushAgree === PATHS.length);
  t(`click: every one of the ${PATHS.length} inputs opens a page on this origin, the server-valid ones at their own path`, clickAgree === PATHS.length);
  t("'/..%2f' passes both rules: an ordinary same-origin path, not a dot segment",
    rules.isCampaignPath("/..%2f") === true && new URL("/..%2f", ORIGIN).origin === ORIGIN);
}

// ── 7. the campaign id rule agrees with the server's isCampaignId ───────────

{
  const IDS = [CMP, "cmp_2345672345", "cmp_aaaaaaaaaa", "cmp_zzzzzzzzzz", "cmp_abcdefghi", "cmp_abcdefghijk", "cmp_ABCDEFGHIJ",
    "cmp_abcdefgh18", "cmp_abcdefgh0a", "CMP_abcdefghij", "cmpabcdefghij", " cmp_abcdefghij", "cmp_abcdefghij\n", "", null, 5];
  let agree = 0;
  for (const id of IDS) {
    const server = rules.isCampaignId(id);
    const { note } = await push(payload({ c: id, g: "utg-" + id }));
    if (accepted(note) === server) agree++;
    else t(`campaign id ${show(id)}: worker and server agree`, false, `server ${server}`);
  }
  t(`campaign ids: the worker agrees with isCampaignId on all ${IDS.length} inputs`, agree === IDS.length);
}

// ── 8. notificationclick ────────────────────────────────────────────────────

{
  const c = await click({ u: "/library/heart-symbols/", c: CMP });
  t("click: closes the notification", c.closed === 1);
  t("click: opens the path with the campaign's UTM parameters",
    same(c.opened, [`${ORIGIN}/library/heart-symbols/?${UTM}&utm_campaign=${CMP}`]), show(c.opened));
  t("click: looks for open windows, uncontrolled ones included", same(c.w.rec.matchArgs, [{ type: "window", includeUncontrolled: true }]));
  t("click: reports once to /api/push with POST and a JSON content type", c.fetches.length === 1 && c.fetches[0].url === "/api/push" &&
    c.fetches[0].init.method === "POST" && same(c.fetches[0].init.headers, { "content-type": "application/json" }), show(c.fetches));
  t("click: the report body is exactly {action: click, c}", same(c.bodies[0], { action: "click", c: CMP }), show(c.bodies));
  t("click: waitUntil settles without error", c.r.waits === 1 && !c.r.rejected.length);
}

{
  for (const [name, data] of [
    ["fallback data (u /, c empty)", { u: "/", c: "" }],
    ["no data", null],
    ["an invalid campaign", { u: "/library/heart-symbols/", c: "cmp_bad" }],
    ["a campaign that is not a string", { u: "/library/heart-symbols/", c: { id: CMP } }]
  ]) {
    const c = await click(data);
    const opened = c.opened.length === 1 ? new URL(c.opened[0]) : null;
    t(`click with ${name}: no report, no utm_campaign, still tagged web_push`,
      c.fetches.length === 0 && !!opened && opened.origin === ORIGIN && opened.search === `?${UTM}` && !opened.searchParams.has("utm_campaign"),
      show({ opened: c.opened, fetches: c.fetches.length }));
  }
  const evil = ["//evil.com", "https://evil.com", "javascript:alert(1)", "\\\\evil.com", "/\\evil.com", "//evil.com/%2e%2e/", "http://127.0.0.1/"];
  let offOrigin = 0;
  for (const u of evil) {
    const c = await click({ u, c: CMP });
    if (!(c.opened.length === 1 && new URL(c.opened[0]).origin === ORIGIN && new URL(c.opened[0]).pathname === "/")) offOrigin++;
  }
  t(`click: ${evil.length} off-origin or hostile paths all open / on this origin`, offOrigin === 0);
}

{
  const here = await click({ u: "/library/heart-symbols/", c: CMP }, { windows: [`${ORIGIN}/library/heart-symbols/?q=hi`] });
  t("click: focuses a window already on that path instead of opening one",
    same(here.w.rec.focused, [`${ORIGIN}/library/heart-symbols/?q=hi`]) && here.opened.length === 0 && here.fetches.length === 1);
  const other = await click({ u: "/library/heart-symbols/", c: CMP }, { windows: [`${ORIGIN}/library/star-symbols/`] });
  t("click: a window on another path is left alone and a new one opens", other.w.rec.focused.length === 0 && other.opened.length === 1);
  const foreign = await click({ u: "/library/heart-symbols/", c: CMP }, { windows: ["https://evil.com/library/heart-symbols/"] });
  t("click: a window on another origin is never focused", foreign.w.rec.focused.length === 0 && foreign.opened.length === 1);
  const refused = await click({ u: "/library/heart-symbols/", c: CMP }, { windows: [`${ORIGIN}/library/heart-symbols/`], focusFails: true });
  t("click: when focus is refused a window opens instead", refused.w.rec.focused.length === 1 && refused.opened.length === 1 && !refused.r.rejected.length);
  const offline = await click({ u: "/library/heart-symbols/", c: CMP }, { fetch: () => { throw new TypeError("Failed to fetch"); } });
  t("click: a failed report is swallowed and the page still opens", offline.opened.length === 1 && offline.fetches.length === 1 && !offline.r.rejected.length);
  const blocked = await click({ u: "/library/heart-symbols/", c: CMP }, { openFails: true });
  t("click: a refused openWindow is swallowed and the click is still reported", blocked.fetches.length === 1 && !blocked.r.rejected.length);
}

// ── 9. pushsubscriptionchange ───────────────────────────────────────────────

function statusThen(statusResponse) {
  return (url, init) => {
    const body = JSON.parse(init.body);
    if (body.action === "status") {
      if (statusResponse instanceof Error) throw statusResponse;
      return statusResponse;
    }
    return response(201, { ok: true, id: "x".repeat(64), created: true, replaced: true });
  };
}
async function change(event, opts) {
  const w = worker(opts);
  const r = await w.fire("pushsubscriptionchange", event);
  return { w, r, bodies: w.bodies() };
}
const oldSub = () => fakeSub(OLD_EP, OLD_KEYS, OPTIONS);
const newSub = () => fakeSub(NEW_EP, NEW_KEYS, OPTIONS);

{
  const c = await change({ oldSubscription: oldSub(), newSubscription: newSub() },
    { fetch: statusThen(response(200, { ok: true, subscribed: true, id: "a".repeat(64), status: "active", topics: ["c:library/heart-symbols", "updates"], locale: "ko" })) });
  t("change: asks status first, then subscribes (two requests, in that order)",
    c.bodies.length === 2 && c.bodies[0].action === "status" && c.bodies[1].action === "subscribe", show(c.bodies.map((b) => b && b.action)));
  t("change: status carries exactly the old endpoint and auth", same(c.bodies[0], { action: "status", endpoint: OLD_EP, auth: OLD_KEYS.auth }), show(c.bodies[0]));
  t("change: subscribe carries the new subscription, the server's topics and locale, the source and what it replaces", same(c.bodies[1], {
    action: "subscribe",
    subscription: { endpoint: NEW_EP, expirationTime: null, keys: NEW_KEYS },
    topics: ["c:library/heart-symbols", "updates"],
    locale: "ko",
    source: "sw_resubscribe",
    replaces: { endpoint: OLD_EP, auth: OLD_KEYS.auth }
  }), show(c.bodies[1]));
  t("change: the browser's newSubscription is used as is (no second subscribe)", c.w.rec.subscribeCalls.length === 0);
  t("change: both requests go to /api/push as JSON POSTs", c.w.rec.fetches.every((f) => f.url === "/api/push" && f.init.method === "POST" &&
    same(f.init.headers, { "content-type": "application/json" })));
  t("change: the source passes the server's own source rule", rules.normaliseSource(c.bodies[1].source) === "sw_resubscribe");
  t("change: waitUntil settles without error", c.r.waits === 1 && !c.r.rejected.length);
}
{
  const c = await change({ oldSubscription: oldSub(), newSubscription: null },
    { fetch: statusThen(response(200, { ok: true, subscribed: true, topics: ["updates"], locale: "pt" })) });
  t("change without a newSubscription: subscribes again with the old subscription's options",
    c.w.rec.subscribeCalls.length === 1 && c.w.rec.subscribeCalls[0] === OPTIONS);
  t("change without a newSubscription: posts the subscription it just made",
    c.bodies.length === 2 && c.bodies[1].subscription.endpoint === NEW_EP && c.bodies[1].locale === "pt", show(c.bodies[1]));
}
{
  const fallbacks = [
    ["status request fails", new TypeError("Failed to fetch")],
    ["status answers 503", response(503, { error: "not_configured" })],
    ["status body is not JSON", response(200)],
    ["the server retired the old subscription (gone)", response(200, { ok: true, subscribed: false, status: "gone" })]
  ];
  for (const [name, answer] of fallbacks) {
    const c = await change({ oldSubscription: oldSub(), newSubscription: newSub() }, { fetch: statusThen(answer) });
    const sub = c.bodies[1];
    t(`change when ${name}: resubscribes with topics [updates] and locale en`,
      c.bodies.length === 2 && !!sub && sub.action === "subscribe" && same(sub.topics, ["updates"]) && sub.locale === "en" &&
      same(sub.replaces, { endpoint: OLD_EP, auth: OLD_KEYS.auth }) && !c.r.rejected.length, show(c.bodies));
  }
  const badLocale = await change({ oldSubscription: oldSub(), newSubscription: newSub() },
    { fetch: statusThen(response(200, { ok: true, subscribed: true, topics: ["updates", "emoji"], locale: "not a locale" })) });
  t("change: a locale the server would refuse becomes en, topics kept",
    badLocale.bodies[1] && badLocale.bodies[1].locale === "en" && same(badLocale.bodies[1].topics, ["updates", "emoji"]), show(badLocale.bodies[1]));
}
{
  const stayOff = [
    ["the server has no record (the reader turned push off)", { oldSubscription: oldSub(), newSubscription: newSub() },
      { fetch: statusThen(response(200, { ok: true, subscribed: false })) }, 1],
    ["the subscription held no topic", { oldSubscription: oldSub(), newSubscription: newSub() },
      { fetch: statusThen(response(200, { ok: true, subscribed: true, topics: [], locale: "en" })) }, 1],
    ["there is no oldSubscription", { oldSubscription: null, newSubscription: newSub() }, {}, 0],
    ["the old subscription has no auth key", { oldSubscription: fakeSub(OLD_EP, { p256dh: OLD_KEYS.p256dh }, OPTIONS), newSubscription: newSub() }, {}, 0],
    ["notification permission is not granted", { oldSubscription: oldSub(), newSubscription: newSub() }, { permission: "denied" }, 0],
    ["neither a new subscription nor the old options exist", { oldSubscription: fakeSub(OLD_EP, OLD_KEYS, undefined), newSubscription: null }, {}, 0]
  ];
  for (const [name, event, opts, wantFetches] of stayOff) {
    const c = await change(event, opts);
    t(`change when ${name}: no subscribe (${wantFetches} request${wantFetches === 1 ? "" : "s"})`,
      c.w.rec.fetches.length === wantFetches && c.w.rec.subscribeCalls.length === 0 && !c.bodies.some((b) => b && b.action === "subscribe") && !c.r.rejected.length,
      show(c.bodies));
  }
  const refused = await change({ oldSubscription: oldSub(), newSubscription: null },
    { fetch: statusThen(response(200, { ok: true, subscribed: true, topics: ["updates"], locale: "en" })), subscribeFails: true });
  t("change: a refused pushManager.subscribe is swallowed and nothing is posted after the status",
    refused.w.rec.subscribeCalls.length === 1 && refused.bodies.length === 1 && !refused.r.rejected.length, show(refused.bodies));
}

// ── 10. across every worker this file loaded ────────────────────────────────

{
  const calls = allWorkers.reduce((n, w) => n + w.rec.consoleCalls.length, 0);
  t(`no console call in any of the ${allWorkers.length} workers`, calls === 0, `${calls} call(s)`);
  const requests = allWorkers.flatMap((w) => w.rec.fetches);
  t(`all ${requests.length} requests went to /api/push as JSON POSTs`, requests.length > 0 &&
    requests.every((f) => f.url === "/api/push" && f.init && f.init.method === "POST"));
  const actions = new Set(requests.map((f) => JSON.parse(f.init.body).action));
  t("the worker only ever sends click, status and subscribe", [...actions].every((a) => ["click", "status", "subscribe"].includes(a)), show([...actions]));
  const opened = allWorkers.flatMap((w) => w.rec.opened);
  t(`all ${opened.length} opened windows are on this origin`, opened.length > 0 && opened.every((u) => new URL(u).origin === ORIGIN));
  const notes = allWorkers.flatMap((w) => w.rec.shown);
  t(`all ${notes.length} notifications use the site's own icon and badge`, notes.length > 0 &&
    notes.every((n) => n.options.icon === ICON && n.options.badge === BADGE));
  await new Promise((resolve) => setImmediate(resolve));
  t("no unhandled promise rejection", unhandled.length === 0, unhandled.join(" | "));
}

finish();
