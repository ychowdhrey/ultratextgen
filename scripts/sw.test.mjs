#!/usr/bin/env node
// sw.test.mjs: the service worker's handlers, run against the server's own
// rules, and the two PWA build scripts run on temporary copies.
//
//   node scripts/sw.test.mjs
//
// Loads sw.js into a vm with a fake `self` (a showNotification recorder, a
// clients stub, a fetch recorder, a pushManager stub) and fires every event
// it listens to: install, activate, push, notificationclick and
// pushsubscriptionchange. Payloads come from buildPayload() in
// functions/api/_push-rules.js, and the worker's path, campaign, length and
// topic rules are compared with that module on shared tables, so the worker
// and the server cannot drift apart unnoticed.
//
// Then it runs scripts/build-pwa-manifests.js --root on a temporary copy of
// its inputs (without js/return/return-config.js every mode must exit 2 and
// write or remove nothing), and a copy of scripts/build-pwa-icons.js in a
// temporary directory (a bare run lists what it would write and writes
// nothing). The checkout is never written.
//
// Zero dependencies. One PASS/FAIL line per assertion; exits 1 on any failure,
// and 1 when no assertion ran.

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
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
const failures = [];
function t(name, ok, detail) {
  if (ok) { passed++; console.log(`PASS ${name}`); }
  else { failed++; const line = `FAIL ${name}${detail === undefined ? "" : `  -- ${detail}`}`; failures.push(line); console.log(line); }
}
// The failures again after the count: the CI gate runner shows only the last 25 lines of a suite's output.
function recap() {
  if (!failures.length) return;
  console.log("\nFailed:");
  for (const l of failures.slice(0, 20)) console.log(l.length > 400 ? l.slice(0, 400) + "..." : l);
  if (failures.length > 20) console.log(`... and ${failures.length - 20} more above`);
}
function finish() {
  const total = passed + failed;
  if (!total) {
    console.log("FAIL no assertion ran");
    process.exit(1);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  recap();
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
  const rec = { shown: [], opened: [], focused: [], fetches: [], consoleCalls: [], subscribeCalls: [], subscribeSettled: 0, matchArgs: [], skipped: 0, claimed: 0 };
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
        return new Promise((resolve) => setTimeout(resolve, 1))
          .then(() => (opts.subscribeFails ? Promise.reject(new Error("AbortError")) : fakeSub(NEW_EP, NEW_KEYS, options)))
          .finally(() => { rec.subscribeSettled++; });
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

// Answers the status requests in order (the last answer repeats; an Error is
// a request that fails) and every subscribe with 201.
function statusThen(...answers) {
  let n = 0;
  return (url, init) => {
    const body = JSON.parse(init.body);
    if (body.action === "status") {
      const answer = answers[Math.min(n++, answers.length - 1)];
      if (answer instanceof Error) throw answer;
      return answer;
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
// The worker never guesses settings. It posts a subscribe only with the
// topics and locale of a clean {subscribed: true} answer, and only then sends
// `replaces` (which deletes the old row on the server). An answer it cannot
// read is asked for once more. A second unreadable answer, like a row the
// server retired ("gone"), keeps a browser subscription (the one the browser
// handed over, or one made with the old options) and posts nothing: the
// page's health check registers it on the reader's next visit. A definite
// answer to stay off (no record, no topic) makes no subscription at all.
{
  const STATUS_BODY = { action: "status", endpoint: OLD_EP, auth: OLD_KEYS.auth };
  const active = () => response(200, { ok: true, subscribed: true, id: "a".repeat(64), status: "active", topics: ["c:ko/library/byeol-giho", "updates"], locale: "ko" });
  const CONFIRMED = {
    action: "subscribe",
    subscription: { endpoint: NEW_EP, expirationTime: null, keys: NEW_KEYS },
    topics: ["c:ko/library/byeol-giho", "updates"],
    locale: "ko",
    source: "sw_resubscribe",
    replaces: { endpoint: OLD_EP, auth: OLD_KEYS.auth }
  };
  const clean = await change({ oldSubscription: oldSub(), newSubscription: newSub() }, { fetch: statusThen(active()) });
  t("change when the server confirms an active row: one status, then subscribe with exactly its topics and locale, and replaces",
    clean.bodies.length === 2 && same(clean.bodies[0], STATUS_BODY) && same(clean.bodies[1], CONFIRMED) && !clean.r.rejected.length, show(clean.bodies));

  const unreadable = [
    ["the status request fails", () => new TypeError("Failed to fetch")],
    ["status answers 503", () => response(503, { error: "not_configured" })],
    ["status answers 429", () => response(429, { error: "rate_limited" })],
    ["the status body is not JSON", () => response(200)],
    ["the status body is JSON null", () => response(200, null)],
    ["the status body is an array", () => response(200, [])],
    ["the answer has no subscribed field", () => response(200, { ok: true, status: "active", topics: ["updates"], locale: "ko" })],
    ["subscribed is not a boolean", () => response(200, { ok: true, subscribed: "true", topics: ["updates"], locale: "ko" })],
    ["topics is not an array", () => response(200, { ok: true, subscribed: true, topics: "updates", locale: "ko" })],
    ["a topic is not a string", () => response(200, { ok: true, subscribed: true, topics: ["updates", 7], locale: "ko" })],
    ["a topic is empty", () => response(200, { ok: true, subscribed: true, topics: ["updates", ""], locale: "ko" })],
    ["a topic is longer than 256 characters", () => response(200, { ok: true, subscribed: true, topics: ["updates", "c:" + "a".repeat(255)], locale: "ko" })],
    ["there are more than 100 topics", () => response(200, { ok: true, subscribed: true, topics: Array.from({ length: 101 }, (_, i) => `c:library/t${i}`), locale: "ko" })],
    ["the locale is missing", () => response(200, { ok: true, subscribed: true, topics: ["updates", "emoji"] })],
    ["the locale is one the server would refuse", () => response(200, { ok: true, subscribed: true, topics: ["updates", "emoji"], locale: "not a locale" })]
  ];
  for (const [name, answer] of unreadable) {
    const kept = await change({ oldSubscription: oldSub(), newSubscription: newSub() }, { fetch: statusThen(answer(), answer()) });
    t(`change when ${name} twice: asks once more, then posts nothing (no subscribe, no replaces) and keeps the browser's new subscription`,
      kept.bodies.length === 2 && same(kept.bodies[0], STATUS_BODY) && same(kept.bodies[1], STATUS_BODY) && kept.w.rec.subscribeCalls.length === 0 &&
      !kept.r.rejected.length, show(kept.bodies));
    const retry = await change({ oldSubscription: oldSub(), newSubscription: newSub() }, { fetch: statusThen(answer(), active()) });
    t(`change when ${name} once: asks once more, then subscribes with the server's confirmed topics and locale`,
      retry.bodies.length === 3 && same(retry.bodies[1], STATUS_BODY) && same(retry.bodies[2], CONFIRMED) && !retry.r.rejected.length, show(retry.bodies));
  }
  // Without a newSubscription the browser holds none: the worker makes one
  // with the old options, posts nothing, and the next visit registers it.
  for (const [name, first, second] of [
    ["status fails twice", new TypeError("Failed to fetch"), new TypeError("Failed to fetch")],
    ["status answers 503 twice", response(503, { error: "not_configured" }), response(503, { error: "not_configured" })]
  ]) {
    const made = await change({ oldSubscription: oldSub(), newSubscription: null }, { fetch: statusThen(first, second) });
    t(`change without a newSubscription when ${name}: one browser subscription with the old options, nothing posted`,
      made.w.rec.subscribeCalls.length === 1 && made.w.rec.subscribeSettled === 1 && made.w.rec.subscribeCalls[0] === OPTIONS && made.bodies.length === 2 &&
      same(made.bodies[0], STATUS_BODY) && same(made.bodies[1], STATUS_BODY) && !made.r.rejected.length, show(made.bodies));
  }
  // A retired row is not a ban: the same as two unreadable answers.
  const gone = () => response(200, { ok: true, subscribed: false, status: "gone" });
  const goneNew = await change({ oldSubscription: oldSub(), newSubscription: newSub() }, { fetch: statusThen(gone()) });
  t("change when the server retired the old subscription (gone): one status, nothing posted, the browser's new subscription kept",
    goneNew.bodies.length === 1 && same(goneNew.bodies[0], STATUS_BODY) && goneNew.w.rec.subscribeCalls.length === 0 && !goneNew.r.rejected.length,
    show(goneNew.bodies));
  const goneMade = await change({ oldSubscription: oldSub(), newSubscription: null }, { fetch: statusThen(gone()) });
  t("change when the server retired it, with no newSubscription: one browser subscription with the old options, nothing posted",
    goneMade.w.rec.subscribeCalls.length === 1 && goneMade.w.rec.subscribeSettled === 1 && goneMade.w.rec.subscribeCalls[0] === OPTIONS && goneMade.bodies.length === 1 &&
    same(goneMade.bodies[0], STATUS_BODY) && !goneMade.r.rejected.length, show(goneMade.bodies));
  const goneRefused = await change({ oldSubscription: oldSub(), newSubscription: null }, { fetch: statusThen(gone()), subscribeFails: true });
  t("change when the server retired it and pushManager.subscribe is refused: swallowed, nothing posted",
    goneRefused.w.rec.subscribeCalls.length === 1 && goneRefused.bodies.length === 1 && !goneRefused.r.rejected.length, show(goneRefused.bodies));
}
{
  const stayOff = [
    ["the server has no record (the reader turned push off)", { oldSubscription: oldSub(), newSubscription: newSub() },
      { fetch: statusThen(response(200, { ok: true, subscribed: false })) }, 1],
    ["the server has no record, with no newSubscription", { oldSubscription: oldSub(), newSubscription: null },
      { fetch: statusThen(response(200, { ok: true, subscribed: false })) }, 1],
    ["the answer is subscribed false with a status other than gone, with no newSubscription", { oldSubscription: oldSub(), newSubscription: null },
      { fetch: statusThen(response(200, { ok: true, subscribed: false, status: "active" })) }, 1],
    ["the subscription held no topic", { oldSubscription: oldSub(), newSubscription: newSub() },
      { fetch: statusThen(response(200, { ok: true, subscribed: true, topics: [], locale: "en" })) }, 1],
    ["the subscription held no topic, with no newSubscription", { oldSubscription: oldSub(), newSubscription: null },
      { fetch: statusThen(response(200, { ok: true, subscribed: true, topics: [], locale: "en" })) }, 1],
    ["there is no oldSubscription", { oldSubscription: null, newSubscription: newSub() }, {}, 0],
    ["the old subscription has no auth key", { oldSubscription: fakeSub(OLD_EP, { p256dh: OLD_KEYS.p256dh }, OPTIONS), newSubscription: newSub() }, {}, 0],
    ["notification permission is not granted", { oldSubscription: oldSub(), newSubscription: newSub() }, { permission: "denied" }, 0],
    ["neither a new subscription nor the old options exist", { oldSubscription: fakeSub(OLD_EP, OLD_KEYS, undefined), newSubscription: null }, {}, 0]
  ];
  for (const [name, event, opts, wantFetches] of stayOff) {
    const c = await change(event, opts);
    t(`change when ${name}: no browser subscription, no subscribe posted (${wantFetches} request${wantFetches === 1 ? "" : "s"})`,
      c.w.rec.fetches.length === wantFetches && c.w.rec.subscribeCalls.length === 0 && !c.bodies.some((b) => b && b.action === "subscribe") && !c.r.rejected.length,
      show(c.bodies));
  }
  const refused = await change({ oldSubscription: oldSub(), newSubscription: null },
    { fetch: statusThen(response(200, { ok: true, subscribed: true, topics: ["updates"], locale: "en" })), subscribeFails: true });
  t("change: a refused pushManager.subscribe is swallowed and nothing is posted after the status",
    refused.w.rec.subscribeCalls.length === 1 && refused.bodies.length === 1 && !refused.r.rejected.length, show(refused.bodies));
}
// The worker reads every topic the server's own rule (isTopic) accepts, the
// longest included, and posts it back unchanged. A topic the server refuses
// is either unreadable to the worker or passed on unchanged for the server to
// refuse, and one past the worker's own bound (256 characters) never leaves.
{
  const seg = (n, ch) => ch.repeat(n);
  const LONGEST = `c:${seg(60, "a")}/${seg(80, "b")}/${seg(80, "c")}`;
  t("topics: the server's longest collection topic is 224 characters (one more in any segment is refused)",
    LONGEST.length === 224 && rules.isTopic(LONGEST) && !rules.isTopic(`c:${seg(61, "a")}/${seg(80, "b")}/${seg(80, "c")}`) &&
    !rules.isTopic(`c:${seg(60, "a")}/${seg(81, "b")}/${seg(80, "c")}`) && !rules.isTopic(`c:${seg(60, "a")}/${seg(80, "b")}/${seg(81, "c")}`) &&
    !rules.isTopic(`${LONGEST}/d`), String(LONGEST.length));
  const ACCEPTED = [...rules.GENERAL_TOPICS, "c:a/b", "c:library/heart-symbols", "c:ko/library/byeol-giho", "c:zh-tw/library/0-9",
    `c:${seg(60, "a")}/${seg(80, "b")}`, LONGEST];
  const REFUSED = ["Updates", "updates ", "c:", "c:library", "c:Library/heart-symbols", "c:a/b/c/d", "c:a//b", "c:a/b/",
    `c:${seg(61, "a")}/b`, `c:a/${seg(81, "b")}`, `c:${seg(255, "a")}`, `c:${seg(60, "a")}/${seg(80, "b")}/${seg(80, "c")}/${seg(40, "d")}`];
  t(`topics: the table holds ${ACCEPTED.length} topics the server accepts (every general topic among them) and ${REFUSED.length} it refuses`,
    rules.GENERAL_TOPICS.length > 0 && ACCEPTED.every((x) => rules.isTopic(x)) && !REFUSED.some((x) => rules.isTopic(x)),
    show(ACCEPTED.filter((x) => !rules.isTopic(x)).concat(REFUSED.filter((x) => rules.isTopic(x)))));
  const answer = (topic) => response(200, { ok: true, subscribed: true, status: "active", topics: [topic], locale: "ko" });
  const label = (topic) => `${show(topic.length > 32 ? `${topic.slice(0, 32)}...` : topic)} (${topic.length} characters)`;
  let read = 0;
  for (const topic of ACCEPTED) {
    const c = await change({ oldSubscription: oldSub(), newSubscription: newSub() }, { fetch: statusThen(answer(topic)) });
    if (c.bodies.length === 2 && c.bodies[1].action === "subscribe" && same(c.bodies[1].topics, [topic]) && !c.r.rejected.length) read++;
    else t(`topics: the worker reads ${label(topic)}`, false, show(c.bodies.map((b) => b && b.action)));
  }
  t(`topics: the worker reads all ${ACCEPTED.length} topics the server accepts, the 224-character one included, and posts each unchanged`,
    read === ACCEPTED.length);
  const at256 = `c:${seg(254, "a")}`;
  const c256 = await change({ oldSubscription: oldSub(), newSubscription: newSub() }, { fetch: statusThen(answer(at256)) });
  t("topics: the worker's own bound is 256 characters: a 256-character topic is passed on unchanged",
    at256.length === 256 && c256.bodies.length === 2 && c256.bodies[1].action === "subscribe" && same(c256.bodies[1].topics, [at256]),
    show(c256.bodies.map((b) => b && b.action)));
  let quiet = 0;
  for (const topic of REFUSED) {
    const c = await change({ oldSubscription: oldSub(), newSubscription: newSub() }, { fetch: statusThen(answer(topic), answer(topic)) });
    const unreadable = c.bodies.length === 2 && c.bodies.every((b) => b && b.action === "status");
    const passedOn = c.bodies.length === 2 && c.bodies[1].action === "subscribe" && same(c.bodies[1].topics, [topic]) && topic.length <= 256;
    if ((unreadable || passedOn) && !c.r.rejected.length) quiet++;
    else t(`topics: ${label(topic)} is unreadable or passed on unchanged`, false, show(c.bodies));
  }
  t(`topics: each of the ${REFUSED.length} topics the server refuses is unreadable or passed on unchanged, never longer than 256 characters, never a crash`,
    quiet === REFUSED.length);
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

// ── 11. build-pwa-manifests.js: a missing config never passes ───────────────

// Runs a script with node. NODE_PATH is dropped so that nothing here can
// reach a browser: a bare icon run must not need one.
function runScript(file, args, opts = {}) {
  const env = Object.assign({}, process.env);
  delete env.NODE_PATH;
  const r = spawnSync(process.execPath, [file, ...args], Object.assign({ encoding: "utf8", env, timeout: 60000 }, opts));
  return { status: r.status, out: `${r.stdout || ""}${r.stderr || ""}${r.error ? r.error.message : ""}` };
}

{
  // A copy of every input the real manifests are built from, so that the only
  // thing wrong once the config is gone is the config: a remembered locale
  // list would match this copy and pass.
  const site = mkdtempSync(path.join(os.tmpdir(), "utg-pwa-manifests-"));
  const copy = (rel) => {
    mkdirSync(path.dirname(path.join(site, rel)), { recursive: true });
    copyFileSync(path.join(ROOT, rel), path.join(site, rel));
  };
  const has = (rel) => existsSync(path.join(site, rel));
  const run = (...args) => runScript(path.join(ROOT, "scripts/build-pwa-manifests.js"), [...args, "--root", site]);
  try {
    const codes = readdirSync(path.join(ROOT, "manifests")).filter((f) => f.endsWith(".webmanifest")).map((f) => f.slice(0, -".webmanifest".length));
    copy("js/return/return-config.js");
    for (const code of codes) {
      copy(code === "en" ? "index.html" : `${code}/index.html`);
      if (code !== "en") copy(`locales/${code}.json`);
      copy(`manifests/${code}.webmanifest`);
    }
    for (const f of ["icon-192.png", "icon-512.png", "maskable-192.png", "maskable-512.png"]) copy(`assets/pwa/${f}`);

    const control = run("--check");
    t(`manifests: --check on a copy of the inputs exits 0 (${codes.length} locales)`, codes.length > 0 && control.status === 0, control.out);

    renameSync(path.join(site, "js/return/return-config.js"), path.join(site, "return-config.js.away"));
    writeFileSync(path.join(site, "manifests/zz.webmanifest"), "{}\n"); // a file only a remembered list would delete
    const check = run("--check");
    t("manifests: --check without js/return/return-config.js exits 2, never 0 on a remembered list",
      check.status === 2 && /return-config\.js does not exist/.test(check.out) && !/match their inputs/.test(check.out), check.out);
    t("manifests: without a list, no manifest is called a stray", !/^DRIFT/m.test(check.out), check.out);
    const dry = run();
    t("manifests: a dry run without the config exits 2", dry.status === 2, dry.out);
    const write = run("--write");
    t("manifests: --write without the config exits 2 and writes or removes nothing",
      write.status === 2 && has("manifests/zz.webmanifest") && codes.every((c) => has(`manifests/${c}.webmanifest`)) && !/^(wrote|removed) /m.test(write.out),
      write.out);
  } catch (e) {
    t("manifests: the copy of the inputs could be made", false, e.message);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
}

// ── 12. build-pwa-icons.js writes only when asked ───────────────────────────

{
  // A copy of the script in a temporary directory: its outputs resolve next to
  // it, so even a run that wrote would never touch the checkout.
  const dir = mkdtempSync(path.join(os.tmpdir(), "utg-pwa-icons-"));
  try {
    const committed = readdirSync(path.join(ROOT, "assets/pwa")).sort();
    mkdirSync(path.join(dir, "scripts"));
    const script = path.join(dir, "scripts/build-pwa-icons.js");
    copyFileSync(path.join(ROOT, "scripts/build-pwa-icons.js"), script);
    const bare = runScript(script, [], { cwd: dir });
    const listed = (bare.out.match(/^would write assets\/pwa\/\S+/gm) || []).map((l) => l.slice("would write assets/pwa/".length)).sort();
    t("icons: a bare run exits 0", bare.status === 0, bare.out);
    t(`icons: a bare run lists every output --write would write (the ${committed.length} files in assets/pwa)`,
      committed.length > 0 && same(listed, committed), show({ listed, committed }));
    t("icons: a bare run writes nothing", !existsSync(path.join(dir, "assets")), show(existsSync(path.join(dir, "assets")) ? readdirSync(path.join(dir, "assets"), { recursive: true }) : []));
    const mixed = runScript(script, ["--check", "--write"], { cwd: dir });
    // Each message is the guard's own: in this temporary directory other
    // paths exit 2 too (no playwright to build with, no assets/pwa to check).
    t("icons: --check with --write is a usage error (exit 2)", mixed.status === 2 && /does not combine with --write/.test(mixed.out), mixed.out);
    const empty = runScript(script, ["--only", ""], { cwd: dir });
    t("icons: an empty --only is a usage error (exit 2), not a write of everything",
      empty.status === 2 && /--only needs at least one file/.test(empty.out) && !existsSync(path.join(dir, "assets")), empty.out);
  } catch (e) {
    t("icons: the copy of the script could be made", false, e.message);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

finish();
