/* =====================================================================
   returnCore.test.js: tests for the "Return to UTG" browser modules,
   js/return/return-config.js, return-core.js and return-push.js.

   Zero dependencies. Run: node js/return/returnCore.test.js
   One PASS/FAIL line per assertion; exits 1 on any failure and refuses to
   exit 0 when nothing ran.

   Part 1 slices the block between the @return-logic markers out of
   return-core.js, evaluates it in an empty vm context (no window, no
   document, no storage, no clock) and tests every pure function.

   Part 2 runs the real files in a vm sandbox with a stubbed browser
   (location, navigator, document, both storages, matchMedia, timers,
   fetch, Notification, the service worker and the push manager) and
   drives them through what the module promises: the shipped switch, the
   page gate, full and measure mode, the control arm, refused storage,
   rows once per experiment and once per session, install, bookmark and
   push. return-ui.js is stood in for by a stub that registers
   UltraTextGen.returnUI, so these tests also pin the contract the UI
   builds against.
   ===================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { pathToFileURL } = require("url");

const HERE = __dirname;
const ROOT = path.resolve(HERE, "..", "..");
const FILES = {
  config: path.join(HERE, "return-config.js"),
  core: path.join(HERE, "return-core.js"),
  push: path.join(HERE, "return-push.js"),
  test: __filename
};
const SRC = {
  config: fs.readFileSync(FILES.config, "utf8"),
  core: fs.readFileSync(FILES.core, "utf8"),
  push: fs.readFileSync(FILES.push, "utf8"),
  test: fs.readFileSync(FILES.test, "utf8")
};
const CORE_URL = "/js/return/return-core.js";
const PUSH_URL = "/js/return/return-push.js";
const UI_URL = "/js/return/return-ui.js";
const TODAY = "2026-12-08";
const ROW_KEYS = ["event", "return_mechanism", "return_detail", "return_arm", "locale"];

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, info) {
  if (cond) {
    passed++;
    console.log("PASS " + name);
  } else {
    failed++;
    const line = "FAIL " + name + (info !== undefined ? "  [" + info + "]" : "");
    failures.push(line);
    console.log(line);
  }
}

// The failures again after the count: the CI gate runner shows only the last 25 lines of a suite's output.
function recap() {
  if (!failures.length) return;
  console.log("\nFailed:");
  failures.slice(0, 20).forEach(function (l) { console.log(l.length > 400 ? l.slice(0, 400) + "..." : l); });
  if (failures.length > 20) console.log("... and " + (failures.length - 20) + " more above");
}

function show(v) {
  return JSON.stringify(v, function (k, x) { return x === undefined ? "<undefined>" : x; });
}

function eq(name, actual, expected) {
  const a = show(actual);
  const e = show(expected);
  check(name, a === e, "got " + a + ", want " + e);
}

/* ---------------------------------------------------------------------
   Source scanning: the code with comments, strings and regex literals
   blanked, so a word in a comment cannot pass or fail a code check.
   --------------------------------------------------------------------- */
function codeOnly(src) {
  let out = "";
  let i = 0;
  let lastSig = "";
  let word = "";
  const n = src.length;
  const KEYWORDS = /^(return|typeof|case|in|of|void|delete|instanceof|new|throw|else|do)$/;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && d === "*") {
      const e = src.indexOf("*/", i + 2);
      i = e === -1 ? n : e + 2;
      out += " ";
      continue;
    }
    if (c === "\"" || c === "'" || c === "`") {
      let j = i + 1;
      while (j < n && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out += "\"\"";
      i = j + 1;
      lastSig = "\"";
      word = "";
      continue;
    }
    if (c === "/" && (lastSig === "" || "(,=:[!&|?{};+-*%<>~^".indexOf(lastSig) !== -1 || KEYWORDS.test(word))) {
      let j = i + 1;
      let inClass = false;
      while (j < n && src[j] !== "\n") {
        const ch = src[j];
        if (ch === "\\") {
          j += 2;
          continue;
        }
        if (ch === "[") inClass = true;
        else if (ch === "]") inClass = false;
        else if (ch === "/" && !inClass) break;
        j++;
      }
      j++;
      while (j < n && /[a-z]/i.test(src[j])) j++;
      out += "/re/";
      i = j;
      lastSig = "/";
      word = "";
      continue;
    }
    out += c;
    if (/[A-Za-z0-9_$]/.test(c)) word = (/[A-Za-z0-9_$]/.test(src[i - 1] || "") ? word : "") + c;
    else if (!/\s/.test(c)) word = "";
    if (!/\s/.test(c)) lastSig = c;
    i++;
  }
  return out;
}

/* =====================================================================
   Part 1: the pure logic block
   ===================================================================== */
const BEGIN = "/* @return-logic:begin */";
const END = "/* @return-logic:end */";

function sliceLogic(src) {
  const b = src.indexOf(BEGIN);
  const e = src.indexOf(END);
  if (b === -1 || e === -1 || e < b || src.indexOf(BEGIN, b + 1) !== -1 || src.indexOf(END, e + 1) !== -1) {
    throw new Error("return-core.js must hold exactly one @return-logic block");
  }
  return src.slice(b + BEGIN.length, e);
}

const EXPORTS = [
  "STATE_KEY", "SESSION_KEY", "SITE_LOCALES", "PAGE_TYPES", "ARMS", "OFFER_MECHANISMS", "MECHANISMS", "EVENTS",
  "DETAILS", "PLACEMENTS", "BOOKMARK_BROWSERS", "IN_APP", "GENERAL_TOPICS", "TOPIC", "EXP_ID", "BROWSERS", "VAPID_KEY",
  "PUSH_LOCALE", "FOLLOW_CARDS",
  "normalizePath", "localeFromPath", "pageTypeFromPath", "stringsKey", "lang2", "hostOf", "pathOfUrl", "utmSource",
  "cleanQuery", "topicFromPath", "isTopic", "pushTopics", "versionAtLeast", "detectEnv", "isBookmarkShortcut",
  "shortcutLabel", "isTextFieldLike", "fnv1a", "validAllocation", "assignArm", "armLabel", "idFromBytes", "isYmd",
  "addDays", "newState", "normalizeState", "withDay", "withRecent", "isReturningVisitor", "isBlocked", "available",
  "selectMechanism", "afterDismiss", "afterIgnored", "canSelfActivate", "followBody", "returnPayload",
  "attributeVisit", "isQualifyingAction", "rectsOverlap", "isSuppressed", "settings", "isQuiet", "isVapidKey",
  "isExcludedBrowser"
];

const LOGIC_SRC = sliceLogic(SRC.core);
let L = null;
try {
  L = vm.runInNewContext("(function () {\n\"use strict\";\n" + LOGIC_SRC + "\nreturn { " + EXPORTS.join(", ") + " };\n})()",
    {}, { filename: "return-logic" });
  check("logic block evaluates in an empty context (no window, document, storage or clock)", true);
} catch (e) {
  check("logic block evaluates in an empty context (no window, document, storage or clock)", false, e.message);
}
if (!L) {
  console.log("FAIL cannot continue without the logic block");
  process.exit(1);
}

function part1() {
  // ── purity, read from the code itself ──────────────────────────────
  const logicCode = codeOnly(LOGIC_SRC);
  const FORBIDDEN = /(^|[^.\w$])(window|document|navigator|localStorage|sessionStorage|matchMedia|Date|location|fetch|crypto|performance|setTimeout|setInterval|requestIdleCallback|Notification|history|globalThis|self|URL|URLSearchParams)\b/;
  const hit = FORBIDDEN.exec(logicCode);
  check("logic block names no browser global, storage or clock", !hit, hit ? hit[2] : undefined);

  // ── paths ────────────────────────────────────────────────────────────
  const paths = [
    ["/library/heart-symbols", "/library/heart-symbols/"],
    ["/library/heart-symbols/index.html", "/library/heart-symbols/"],
    ["/library/heart-symbols/INDEX.HTM", "/library/heart-symbols/"],
    ["//a//b", "/a/b/"],
    ["/a/?q=1#x", "/a/"],
    ["/a#frag", "/a/"],
    ["", "/"],
    ["a/b", "/a/b/"],
    ["/index.html", "/"],
    [null, "/"],
    [42, "/"]
  ];
  paths.forEach(function (p) { eq("normalizePath(" + show(p[0]) + ")", L.normalizePath(p[0]), p[1]); });

  const cfgFn = /\n {2}function normalizePath\(p\) \{[\s\S]*?\n {2}\}\n/.exec(SRC.config);
  const coreFn = /\n {2}function normalizePath\(p\) \{[\s\S]*?\n {2}\}\n/.exec(SRC.core);
  check("return-config.js and return-core.js normalise paths with the same function", !!cfgFn && !!coreFn && cfgFn[0] === coreFn[0]);

  const locales = [
    ["/ko/library/x/", "ko"], ["/zh-tw/", "zh-tw"], ["/library/x/", "en"], ["/js/return/", "en"], ["/", "en"],
    ["/KO/", "ko"], ["/pt/usecase/x/", "pt"], ["/english/", "en"]
  ];
  locales.forEach(function (x) { eq("localeFromPath(" + x[0] + ")", L.localeFromPath(x[0]), x[1]); });
  eq("localeFromPath with a custom list", L.localeFromPath("/es/", ["en", "ko"]), "en");

  const types = [
    ["/", "home"], ["/ko/", "home"], ["/zh-tw/", "home"], ["/library/heart-symbols/", "library"],
    ["/es/library/simbolos-roblox/", "library"], ["/symbol/heart/", "symbol"], ["/usecase/repeat-text/", "usecase"],
    ["/category/bold-fonts/", "category"], ["/guide/x/", "guide"], ["/answers/x/", "answers"], ["/events/x/", "events"],
    ["/updates/x/", "updates"], ["/printables/bubble-letters/", "printables"], ["/de/zum-ausdrucken/x/", "printables"],
    ["/learn/x/", "learn"], ["/embed/fancy-text/", "embed"], ["/fancy-text/embed/", "embed"], ["/about/", "info"],
    ["/privacy/", "info"], ["/research/x/", "research"], ["/compare/x/", "research"],
    ["/fancy-text-generator/", "tool"], ["/instagram/fonts/", "tool"], ["/ko/chwisoseon-tekseuteu/", "tool"]
  ];
  types.forEach(function (x) { eq("pageTypeFromPath(" + x[0] + ")", L.pageTypeFromPath(x[0]), x[1]); });

  eq("stringsKey(zh-tw) reads the zh table", L.stringsKey("zh-tw"), "zh");
  eq("stringsKey(ko)", L.stringsKey("ko"), "ko");
  eq("stringsKey(EN)", L.stringsKey("EN"), "en");
  eq("stringsKey(empty) falls back to en", L.stringsKey(""), "en");
  eq("stringsKey(non-string) falls back to en", L.stringsKey(7), "en");
  eq("lang2(pt-BR)", L.lang2("pt-BR"), "pt");
  eq("lang2(zh-Hant-TW)", L.lang2("zh-Hant-TW"), "zh");
  eq("lang2(empty)", L.lang2(""), "");
  eq("lang2(x)", L.lang2("x"), "");

  eq("hostOf strips www and the path", L.hostOf("https://www.google.com/search?q=x"), "google.com");
  eq("hostOf an app referrer", L.hostOf("android-app://com.google.android.gm/"), "com.google.android.gm");
  eq("hostOf empty", L.hostOf(""), "");
  eq("hostOf not a URL", L.hostOf("not a url"), "");
  eq("pathOfUrl absolute", L.pathOfUrl("https://ultratextgen.com/library/x/?a=1"), "/library/x/");
  eq("pathOfUrl root-relative", L.pathOfUrl("/library/x/#y"), "/library/x/");
  eq("pathOfUrl protocol-relative is refused", L.pathOfUrl("//evil.example/x"), "");
  eq("pathOfUrl bare origin", L.pathOfUrl("https://ultratextgen.com"), "/");
  eq("utmSource", L.utmSource("?utm_source=web_push&x=1"), "web_push");
  eq("utmSource is case-folded", L.utmSource("?a=1&utm_source=WEB_PUSH"), "web_push");
  eq("utmSource empty", L.utmSource(""), "");
  eq("cleanQuery empty", L.cleanQuery(""), true);
  // Changed from true: a bookmark keeps the tag, and a return through it
  // carries utm_source, so it reads as the campaign and never as a bookmark
  // return. The bookmark card is offered only on a URL without a query.
  eq("cleanQuery: a campaign-tagged URL is not clean", L.cleanQuery("?utm_source=x&utm_medium=y"), false);
  eq("cleanQuery typed text is not clean", L.cleanQuery("?q=hello"), false);
  eq("cleanQuery mixed is not clean", L.cleanQuery("?utm_source=x&q=1"), false);
  eq("cleanQuery lone ?", L.cleanQuery("?"), true);

  // ── topics ───────────────────────────────────────────────────────────
  eq("topicFromPath(library)", L.topicFromPath("/library/heart-symbols/"), "c:library/heart-symbols");
  eq("topicFromPath(locale library)", L.topicFromPath("/ko/library/byeol-giho/"), "c:ko/library/byeol-giho");
  eq("topicFromPath(home) is no topic", L.topicFromPath("/"), null);
  eq("topicFromPath(one segment) is no topic", L.topicFromPath("/fancy-text-generator/"), null);
  eq("topicFromPath(four segments) is no topic", L.topicFromPath("/a/b/c/d/"), null);
  eq("topicFromPath(upper case) is no topic", L.topicFromPath("/Library/X/"), null);
  eq("pushTopics dedupes, sorts and drops unknown topics",
    L.pushTopics(["updates", "bogus", "updates"], ["c:library/x", "c:BAD", 3]), ["c:library/x", "updates"]);
  const many = [];
  for (let i = 0; i < 40; i++) many.push("c:library/t" + i);
  eq("pushTopics caps at 25", L.pushTopics([], many).length, 25);

  // ── the browser from its user agent ─────────────────────────────────
  const UA = UAS;
  const envs = [
    ["Chrome Android", UA.chromeAndroid, {}, { android: true, ios: false, browser: "chrome", mobile: true, inApp: false }],
    ["Samsung Internet", UA.samsung, {}, { android: true, browser: "samsung", mobile: true, inApp: false }],
    ["Firefox Android", UA.firefoxAndroid, {}, { android: true, browser: "firefox", mobile: true, inApp: false }],
    ["iPhone Safari 17", UA.iphone17, {}, { ios: true, iosVersion: [17, 5], browser: "safari", safariVersion: 17.5, mobile: true, mac: false, inApp: false }],
    ["iPhone Safari 18", UA.iphone18, {}, { ios: true, iosVersion: [18, 2], browser: "safari", mobile: true }],
    ["iPhone Safari 26 (frozen OS token)", UA.iphone26, {}, { ios: true, iosVersion: [26, 0], browser: "safari", mobile: true }],
    ["iPad desktop UA with touch", UA.ipadDesktop, { maxTouchPoints: 5 }, { ios: true, ipados: true, mac: false, iosVersion: [17, 4], browser: "safari", mobile: true }],
    ["Mac Safari 17 (no touch)", UA.ipadDesktop, { maxTouchPoints: 0 }, { ios: false, ipados: false, mac: true, browser: "safari", safariVersion: 17.4, mobile: false }],
    ["Chrome iOS", UA.chromeIOS, {}, { ios: true, iosVersion: [17, 5], browser: "chrome", mobile: true, inApp: false }],
    ["Edge desktop", UA.edgeWin, {}, { windows: true, browser: "edge", mobile: false, inApp: false }],
    ["Firefox desktop", UA.firefoxWin, {}, { windows: true, browser: "firefox", mobile: false }],
    ["Chrome desktop", UA.chromeWin, {}, { windows: true, browser: "chrome", mobile: false }],
    ["Opera desktop", UA.operaWin, {}, { windows: true, browser: "opera", mobile: false }],
    ["Safari Mac 17", UA.safariMac17, {}, { mac: true, ios: false, browser: "safari", safariVersion: 17.6, mobile: false }],
    ["Instagram in-app", UA.instagram, {}, { inApp: true, ios: true }],
    ["Facebook in-app", UA.facebook, {}, { inApp: true, ios: true }],
    ["TikTok in-app (Android)", UA.tiktok, {}, { inApp: true, android: true }],
    ["TikTok in-app (iOS)", UA.tiktokIOS, {}, { inApp: true, ios: true }],
    ["Line in-app", UA.line, {}, { inApp: true }],
    ["KakaoTalk in-app", UA.kakao, {}, { inApp: true }],
    ["Naver in-app", UA.naver, {}, { inApp: true }],
    ["Android WebView", UA.webview, {}, { inApp: true, android: true }]
  ];
  envs.forEach(function (row) {
    const env = L.detectEnv(row[1], row[2]);
    const want = row[3];
    const got = {};
    Object.keys(want).forEach(function (k) { got[k] = env[k]; });
    eq("detectEnv: " + row[0], got, want);
  });
  const flagged = L.detectEnv(UA.chromeAndroid, { standalone: true, pushApi: true, notifPermission: "denied", installEvent: true, coarsePointer: true });
  eq("detectEnv passes the measured flags through",
    [flagged.standalone, flagged.pushApi, flagged.notifPermission, flagged.installEvent, flagged.coarsePointer], [true, true, "denied", true, true]);
  eq("detectEnv: an unknown permission reads unsupported", L.detectEnv(UA.chromeWin, { notifPermission: "weird" }).notifPermission, "unsupported");
  eq("detectEnv: no user agent", L.detectEnv(undefined, undefined).browser, "other");

  eq("shortcutLabel on a Mac", L.shortcutLabel({ mac: true }), "\u2318 + D");
  eq("shortcutLabel elsewhere", L.shortcutLabel({ mac: false }), "Ctrl + D");
  eq("isBookmarkShortcut Ctrl+D", L.isBookmarkShortcut({ ctrlKey: true, key: "d" }, false), true);
  eq("isBookmarkShortcut Cmd+D on a Mac", L.isBookmarkShortcut({ metaKey: true, key: "D" }, true), true);
  eq("isBookmarkShortcut Ctrl+D on a Mac is not the key", L.isBookmarkShortcut({ ctrlKey: true, key: "d" }, true), false);
  eq("isBookmarkShortcut Ctrl+Shift+D is not the key", L.isBookmarkShortcut({ ctrlKey: true, shiftKey: true, key: "D" }, false), false);
  eq("isBookmarkShortcut reads the physical key", L.isBookmarkShortcut({ ctrlKey: true, key: "\u0432", code: "KeyD" }, false), true);
  eq("isBookmarkShortcut plain d", L.isBookmarkShortcut({ key: "d" }, false), false);
  eq("isTextFieldLike text input", L.isTextFieldLike("INPUT", "text", false), true);
  eq("isTextFieldLike checkbox", L.isTextFieldLike("INPUT", "checkbox", false), false);
  eq("isTextFieldLike textarea", L.isTextFieldLike("TEXTAREA", null, false), true);
  eq("isTextFieldLike contenteditable", L.isTextFieldLike("DIV", null, true), true);
  eq("isTextFieldLike button", L.isTextFieldLike("BUTTON", null, false), false);

  // ── the experiment ───────────────────────────────────────────────────
  eq("fnv1a('')", L.fnv1a(""), 2166136261);
  eq("fnv1a('a')", L.fnv1a("a"), 3826002220);
  eq("fnv1a('foobar')", L.fnv1a("foobar"), 3214735720);
  const ALLOC = [["control", 34], ["post_success", 33], ["inline", 33]];
  eq("validAllocation(the shipped split)", L.validAllocation(ALLOC), true);
  [
    ["sums to 97", [["control", 34], ["post_success", 33], ["inline", 30]]],
    ["sums to 101", [["control", 35], ["post_success", 33], ["inline", 33]]],
    ["unknown arm", [["control", 34], ["sheet", 33], ["inline", 33]]],
    ["duplicate arm", [["control", 50], ["control", 50]]],
    ["negative weight", [["control", 110], ["inline", -10]]],
    ["fractional weight", [["control", 50.5], ["inline", 49.5]]],
    ["not an array", { control: 100 }],
    ["empty", []]
  ].forEach(function (x) {
    eq("validAllocation refuses: " + x[0], L.validAllocation(x[1]), false);
    let allControl = true;
    for (let i = 0; i < 300; i++) if (L.assignArm("id" + i, "rx1", x[1]) !== "control") allControl = false;
    check("assignArm puts everyone in control when the allocation " + x[0], allControl);
  });
  eq("validAllocation accepts a zero weight", L.validAllocation([["control", 0], ["inline", 100]]), true);
  let allInline = true;
  for (let i = 0; i < 300; i++) if (L.assignArm("id" + i, "rx1", [["control", 0], ["inline", 100]]) !== "inline") allInline = false;
  check("assignArm with inline 100 gives inline to everyone", allInline);

  const rng = seeded(20261208);
  const ids = [];
  while (ids.length < 10000) {
    const b = [];
    for (let i = 0; i < 32; i++) b.push(rng() & 255);
    const id = L.idFromBytes(b);
    if (id) ids.push(id);
  }
  const counts = { control: 0, post_success: 0, inline: 0 };
  let stable = true;
  ids.forEach(function (id) {
    const a = L.assignArm(id, "rx1", ALLOC);
    counts[a]++;
    if (L.assignArm(id, "rx1", ALLOC) !== a) stable = false;
  });
  check("assignArm is stable for the same id and experiment", stable);
  check("assignArm over 10,000 ids: control within 2 points of 34%", Math.abs(counts.control / 100 - 34) <= 2, show(counts));
  check("assignArm over 10,000 ids: post_success within 2 points of 33%", Math.abs(counts.post_success / 100 - 33) <= 2, show(counts));
  check("assignArm over 10,000 ids: inline within 2 points of 33%", Math.abs(counts.inline / 100 - 33) <= 2, show(counts));
  let moved = 0;
  ids.slice(0, 1000).forEach(function (id) { if (L.assignArm(id, "rx1", ALLOC) !== L.assignArm(id, "rx2", ALLOC)) moved++; });
  check("assignArm re-randomises when the experiment id changes", moved > 400 && moved < 900, String(moved));
  [["rx1", true], ["rx2", true], ["a1b2c3d4", true], ["rx-2", false], ["exp_2", false], ["rx2push01", false], ["RX1", false], ["", false]].forEach(function (x) {
    eq("EXP_ID: experiment id " + show(x[0]), L.EXP_ID.test(x[0]), x[1]);
  });
  eq("armLabel", L.armLabel({ arm: { exp: "rx1", name: "inline" } }, "rx1"), "rx1:inline");
  eq("armLabel for another experiment", L.armLabel({ arm: { exp: "rx0", name: "inline" } }, "rx1"), undefined);
  eq("armLabel with no arm", L.armLabel({}, "rx1"), undefined);

  const id = L.idFromBytes(new Array(32).fill(0).map(function (_, i) { return i * 7; }));
  check("idFromBytes gives 12 base36 characters", /^[a-z0-9]{12}$/.test(id || ""), id);
  eq("idFromBytes skips bytes from 252 up", L.idFromBytes([255, 254, 253, 252, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), "123456789abc");
  eq("idFromBytes with too few usable bytes", L.idFromBytes([255, 255, 1]), null);

  // ── days ─────────────────────────────────────────────────────────────
  eq("addDays +14", L.addDays("2026-12-08", 14), "2026-12-22");
  eq("addDays +180", L.addDays("2026-12-08", 180), "2027-06-06");
  eq("addDays +3", L.addDays("2026-12-08", 3), "2026-12-11");
  eq("addDays leap day", L.addDays("2024-02-28", 1), "2024-02-29");
  eq("addDays no leap day", L.addDays("2023-02-28", 1), "2023-03-01");
  eq("addDays over the year end", L.addDays("2026-12-31", 1), "2027-01-01");
  eq("addDays backwards", L.addDays("2026-03-01", -1), "2026-02-28");
  eq("addDays on a bad date", L.addDays("2026-02-30", 1), null);
  eq("isYmd(2026-02-30)", L.isYmd("2026-02-30"), false);
  eq("isYmd(2026-12-08)", L.isYmd("2026-12-08"), true);

  // ── blocked, dismissed, ignored ──────────────────────────────────────
  eq("isBlocked: activated", L.isBlocked("install", { act: { install: "2026-12-01" } }, TODAY), true);
  eq("isBlocked: never in the future", L.isBlocked("bookmark", { never: { bookmark: "2027-06-06" } }, TODAY), true);
  eq("isBlocked: never ends today", L.isBlocked("bookmark", { never: { bookmark: TODAY } }, TODAY), false);
  eq("isBlocked: never in the past", L.isBlocked("bookmark", { never: { bookmark: "2026-01-01" } }, TODAY), false);
  eq("isBlocked: in a cooldown", L.isBlocked("install", { dismiss: { install: { n: 1, until: "2026-12-22" } } }, TODAY), true);
  eq("isBlocked: cooldown ends that day", L.isBlocked("install", { dismiss: { install: { n: 1, until: "2026-12-22" } } }, "2026-12-22"), false);
  eq("isBlocked: other mechanism unaffected", L.isBlocked("bookmark", { act: { install: "2026-12-01" } }, TODAY), false);
  eq("isBlocked: empty state", L.isBlocked("install", {}, TODAY), false);
  eq("isBlocked: no valid today blocks", L.isBlocked("install", {}, "yesterday"), true);

  const CD = { ignoredDays: 3, dismissDays: 14, maxDismissals: 3, neverDays: 180 };
  const s0 = L.newState("abcdefghijkl");
  const s1 = L.afterDismiss(s0, "install", TODAY, CD);
  eq("afterDismiss once", s1.dismiss.install, { n: 1, until: "2026-12-22" });
  eq("afterDismiss: every offer is quiet for dismissDays", s1.quiet, "2026-12-22");
  eq("afterDismiss: the quiet date never moves earlier", L.afterDismiss(L.normalizeState(Object.assign({}, s0, { quiet: "2027-01-31" })), "bookmark", TODAY, CD).quiet, "2027-01-31");
  eq("afterDismiss leaves the input alone", s0.dismiss, {});
  const s2 = L.afterDismiss(s1, "install", "2026-12-23", CD);
  eq("afterDismiss twice", s2.dismiss.install, { n: 2, until: "2027-01-06" });
  eq("afterDismiss twice sets no never", s2.never.install, undefined);
  const s3 = L.afterDismiss(s2, "install", "2027-01-07", CD);
  eq("afterDismiss a third time keeps it away for neverDays", [s3.dismiss.install.n, s3.never.install], [3, "2027-07-06"]);
  eq("afterDismiss with other cooldowns", L.afterDismiss(s0, "bookmark", TODAY, { dismissDays: 7, maxDismissals: 1, neverDays: 30 }).never.bookmark, "2027-01-07");
  const i1 = L.afterIgnored(s0, "bookmark", TODAY, CD);
  eq("afterIgnored: short cooldown, not a dismissal", i1.dismiss.bookmark, { n: 0, until: "2026-12-11" });
  eq("afterIgnored: no quiet date (an ignored card may be followed by another mechanism)", i1.quiet, "");
  eq("isQuiet: before the quiet date", L.isQuiet({ quiet: "2026-12-22" }, TODAY), true);
  eq("isQuiet: on the quiet date it is over", L.isQuiet({ quiet: "2026-12-22" }, "2026-12-22"), false);
  eq("isQuiet: no quiet date", L.isQuiet({}, TODAY), false);
  eq("isQuiet: an empty quiet date", L.isQuiet({ quiet: "" }, TODAY), false);
  eq("isQuiet: no valid today holds everything back", L.isQuiet({}, "yesterday"), true);
  eq("afterIgnored keeps a dismissal count", L.afterIgnored(s2, "install", "2026-12-24", CD).dismiss.install.n, 2);
  eq("afterIgnored never shortens a longer cooldown", L.afterIgnored(s1, "install", TODAY, CD).dismiss.install.until, "2026-12-22");
  eq("afterIgnored sets no never", L.afterIgnored(s0, "bookmark", TODAY, CD).never, {});
  eq("afterDismiss on an unknown mechanism changes nothing", L.afterDismiss(s0, "pwa", TODAY, CD).dismiss, {});

  // ── available() and selectMechanism() ────────────────────────────────
  const CFG = L.settings({
    enabled: true, experiment: { id: "rx1", allocation: ALLOC }, locales: ["en"], pageTypes: ["category"],
    mechanisms: { order: ["push", "install", "install_ios", "install_mac", "follow", "bookmark"],
      enabled: { push: true, install: true, install_ios: true, install_mac: true, follow: true, bookmark: true } },
    toolbar: { enabled: false }, pwa: { enabled: true },
    push: { enabled: true, vapidPublicKey: DUMMY_VAPID, endpoint: "/api/push", topics: ["updates"] }
  });
  const PAGE = { isCollection: false, followAvailable: false, following: false, topicId: "c:category/bold-fonts", cleanUrl: true, stringsCode: "en" };
  function av(mech, ua, flags, extra) {
    const x = extra || {};
    return L.available(mech, {
      cfg: x.cfg || CFG, env: L.detectEnv(ua, flags || {}), state: x.state || {}, page: Object.assign({}, PAGE, x.page || {}),
      session: x.session || {}, arm: x.arm
    });
  }
  eq("available push: Chrome Android", av("push", UA.chromeAndroid, { pushApi: true, notifPermission: "default" }), true);
  eq("available push: permission denied", av("push", UA.chromeAndroid, { pushApi: true, notifPermission: "denied" }), false);
  eq("available push: no Push API", av("push", UA.chromeAndroid, { pushApi: false }), false);
  eq("available push: in-app", av("push", UA.webview, { pushApi: true }), false);
  eq("available push: already on", av("push", UA.chromeAndroid, { pushApi: true }, { state: { push: { on: true } } }), false);
  eq("available push: backend gone this session", av("push", UA.chromeAndroid, { pushApi: true }, { session: { pushUnavailable: true } }), false);
  eq("available push: iPhone in Safari", av("push", UA.iphone17, { pushApi: true }), false);
  eq("available push: iPhone Home Screen app 17", av("push", UA.iphone17, { pushApi: true, standalone: true }), true);
  eq("available push: iPhone Home Screen app 16.3", av("push", UA.iphone163, { pushApi: true, standalone: true }), false);
  eq("available push: switched off", av("push", UA.chromeAndroid, { pushApi: true }, { cfg: L.settings({ push: { enabled: false, vapidPublicKey: DUMMY_VAPID } }) }), false);
  eq("available push: no key", av("push", UA.chromeAndroid, { pushApi: true }, { cfg: L.settings({ push: { enabled: true, vapidPublicKey: "" } }) }), false);
  // A key the push service cannot take is no key: no card, so no prompt is
  // spent on it. Each of these is a hand-copy error of a real key.
  const BAD_KEYS = [
    ["not a key", "BAD-KEY"],
    ["a standard base64 character", VAPID.slice(0, 10) + "+" + VAPID.slice(11)],
    ["truncated", VAPID.slice(0, 80)],
    ["padded", VAPID + "="],
    ["first byte 5", "B" + "Q".repeat(86)],
    ["the private key's length", VAPID.slice(0, 43)]
  ];
  BAD_KEYS.forEach(function (k) {
    eq("settings: a malformed VAPID key is no key (" + k[0] + ")", L.settings({ push: { enabled: true, vapidPublicKey: k[1] } }).push.vapidPublicKey, "");
    eq("available push: a malformed VAPID key (" + k[0] + ")", av("push", UA.chromeAndroid, { pushApi: true }, { cfg: L.settings({ push: { enabled: true, vapidPublicKey: k[1] } }) }), false);
  });
  eq("available push: a malformed key that reached available() without settings()", av("push", UA.chromeAndroid, { pushApi: true, notifPermission: "default" }, { cfg: Object.assign({}, CFG, { push: Object.assign({}, CFG.push, { vapidPublicKey: "BAD-KEY" }) }) }), false);
  eq("settings: a well-formed VAPID key is kept", L.settings({ push: { vapidPublicKey: VAPID } }).push.vapidPublicKey, VAPID);
  eq("settings: the dummy key in these tests is well-formed", L.isVapidKey(DUMMY_VAPID), true);
  const keyRng = seeded(65);
  let allKeys = true;
  let noOthers = true;
  for (let i = 0; i < 300; i++) {
    const kb = Buffer.alloc(65);
    for (let j = 0; j < 65; j++) kb[j] = keyRng() & 255;
    kb[0] = 4;
    if (!L.isVapidKey(b64url(kb))) allKeys = false;
    kb[0] = (5 + (i % 255)) % 256; // every first byte but 4
    if (L.isVapidKey(b64url(kb))) noOthers = false;
  }
  check("VAPID_KEY: every base64url 65-byte point that starts 0x04 is a key (300 random)", allKeys);
  check("VAPID_KEY: no 65 bytes that start otherwise is (300 random)", noOthers);
  eq("available install: captured prompt", av("install", UA.chromeWin, { installEvent: true }), true);
  eq("available install: no prompt", av("install", UA.chromeWin, {}), false);
  eq("available install: standalone", av("install", UA.chromeWin, { installEvent: true, standalone: true }), false);
  eq("available install: in-app", av("install", UA.webview, { installEvent: true }), false);
  eq("available install_ios: iPhone Safari", av("install_ios", UA.iphone17), true);
  eq("available install_ios: iPad desktop UA", av("install_ios", UA.ipadDesktop, { maxTouchPoints: 5 }), true);
  eq("available install_ios: Chrome iOS", av("install_ios", UA.chromeIOS), true);
  eq("available install_ios: Home Screen app", av("install_ios", UA.iphone17, { standalone: true }), false);
  eq("available install_ios: Instagram", av("install_ios", UA.instagram), false);
  eq("available install_ios: Android", av("install_ios", UA.chromeAndroid), false);
  eq("available install_mac: Safari 17", av("install_mac", UA.safariMac17), true);
  eq("available install_mac: Safari 16", av("install_mac", UA.safariMac16), false);
  eq("available install_mac: Chrome on a Mac", av("install_mac", UA.chromeMac), false);
  eq("available install_mac: iPad", av("install_mac", UA.ipadDesktop, { maxTouchPoints: 5 }), false);
  eq("available install_mac: English only", av("install_mac", UA.safariMac17, {}, { page: { stringsCode: "ko" } }), false);
  // Push is switched on in CFG and the browser can take it, but this
  // visitor's notifications are not on and no toolbar lists follows: no
  // card can say what following does (followBody is null), so follow is
  // not offered and the next mechanism in line is (never a chosen offer
  // that shows nothing).
  eq("available follow: push on, notifications not on yet, toolbar off: not offered", av("follow", UA.chromeWin, { pushApi: true }, { page: { isCollection: true, followAvailable: true } }), false);
  eq("available follow: the bodies a card states", L.FOLLOW_CARDS, ["push", "list"]);
  eq("available follow: push switched on but this browser cannot take it, no toolbar", av("follow", UA.chromeWin, {}, { page: { isCollection: true, followAvailable: true } }), false);
  const TB = L.settings({ toolbar: { enabled: true } });
  const COLL = { isCollection: true, followAvailable: true };
  eq("available follow: toolbar on, inline arm (the toolbar lists follows)", av("follow", UA.chromeWin, {}, { cfg: TB, page: COLL, arm: "inline" }), true);
  eq("available follow: toolbar on, post_success arm (never shown the list)", av("follow", UA.chromeWin, {}, { cfg: TB, page: COLL, arm: "post_success" }), false);
  eq("available follow: toolbar on, no arm", av("follow", UA.chromeWin, {}, { cfg: TB, page: COLL }), false);
  eq("available follow: notifications on, post_success arm (the follow adds a topic)",
    av("follow", UA.chromeWin, {}, { cfg: TB, page: COLL, arm: "post_success", state: { push: { on: true } } }), true);
  eq("available follow: notifications on, the topic list full, post_success arm: not offered",
    av("follow", UA.chromeWin, {}, { cfg: TB, page: Object.assign({ topicsFull: true }, COLL), arm: "post_success", state: { push: { on: true } } }), false);
  eq("available follow: notifications on, the topic list full, inline arm with the toolbar: offered for the list",
    av("follow", UA.chromeWin, {}, { cfg: TB, page: Object.assign({ topicsFull: true }, COLL), arm: "inline", state: { push: { on: true } } }), true);
  eq("available follow: not a collection", av("follow", UA.chromeWin, {}, { page: { followAvailable: true } }), false);
  eq("available follow: already following", av("follow", UA.chromeWin, {}, { page: { isCollection: true, followAvailable: true, following: true } }), false);
  eq("available follow: no topic", av("follow", UA.chromeWin, {}, { page: { isCollection: true, followAvailable: true, topicId: null } }), false);
  eq("available follow: neither push nor toolbar", av("follow", UA.chromeWin, {}, { page: { isCollection: true, followAvailable: true }, cfg: L.settings({}) }), false);
  ["chromeWin", "edgeWin", "firefoxWin", "operaWin", "chromeMac"].forEach(function (k) {
    eq("available bookmark: " + k, av("bookmark", UA[k]), true);
  });
  eq("available bookmark: Safari (no documented key)", av("bookmark", UA.safariMac17), false);
  eq("available bookmark: mobile", av("bookmark", UA.chromeAndroid), false);
  eq("available bookmark: Samsung", av("bookmark", UA.samsung), false);
  eq("available bookmark: typed text in the URL", av("bookmark", UA.chromeWin, {}, { page: { cleanUrl: false } }), false);
  eq("available bookmark: standalone", av("bookmark", UA.chromeWin, { standalone: true }), false);
  eq("available: unknown mechanism", av("pwa", UA.chromeWin), false);

  function sel(ua, flags, extra) {
    const x = extra || {};
    return L.selectMechanism({
      cfg: x.cfg || CFG, env: L.detectEnv(ua, flags || {}), state: x.state || {}, page: Object.assign({}, PAGE, x.page || {}),
      session: {}, today: x.today || TODAY, arm: x.arm, exclude: x.exclude,
      hasStrings: x.hasStrings === undefined ? function () { return true; } : x.hasStrings
    });
  }
  eq("selectMechanism: a mechanism the UI refused on this page view is skipped", sel(UA.chromeWin, { installEvent: true }, { exclude: ["install"] }), "bookmark");
  eq("selectMechanism: every available one refused leaves none", sel(UA.chromeWin, { installEvent: true }, { exclude: ["install", "bookmark"] }), null);
  eq("selectMechanism: an exclude list that is not a list excludes nothing", sel(UA.chromeWin, { installEvent: true }, { exclude: "install" }), "install");
  eq("selectMechanism: push comes first when it can", sel(UA.chromeAndroid, { pushApi: true, installEvent: true }), "push");
  eq("selectMechanism: desktop Chrome with a prompt", sel(UA.chromeWin, { installEvent: true }), "install");
  eq("selectMechanism: desktop Chrome without a prompt", sel(UA.chromeWin, {}), "bookmark");
  eq("selectMechanism: iPhone Safari", sel(UA.iphone17, {}), "install_ios");
  eq("selectMechanism: Safari 17 on a Mac", sel(UA.safariMac17, {}), "install_mac");
  eq("selectMechanism: Safari 17 on a Mac in Korean", sel(UA.safariMac17, {}, { page: { stringsCode: "ko" } }), null);
  eq("selectMechanism: in-app", sel(UA.instagram, {}), null);
  eq("selectMechanism: Firefox Android", sel(UA.firefoxAndroid, {}), null);
  // A mechanism's own cooldown alone (an ignored card, or a record written
  // before the quiet date existed) still lets the next mechanism through. A
  // dismissal also sets state.quiet, which holds every mechanism back:
  eq("selectMechanism: skips a cooled-down mechanism",
    sel(UA.chromeWin, { installEvent: true }, { state: { dismiss: { install: { n: 1, until: "2026-12-22" } } } }), "bookmark");
  const dismissedInstall = L.afterDismiss(L.newState("abcdefghijkl"), "install", TODAY, CD);
  eq("selectMechanism: after a dismissal, nothing else is offered that day", sel(UA.chromeWin, { installEvent: true }, { state: dismissedInstall }), null);
  eq("selectMechanism: nor the next day", sel(UA.chromeWin, { installEvent: true }, { state: dismissedInstall, today: "2026-12-09" }), null);
  eq("selectMechanism: when the quiet date passes, the next mechanism may show", sel(UA.chromeWin, {}, { state: dismissedInstall, today: "2026-12-22" }), "bookmark");
  eq("selectMechanism: a quiet date alone holds everything", sel(UA.chromeWin, { installEvent: true }, { state: { quiet: "2026-12-10" } }), null);
  eq("selectMechanism: skips an activated mechanism", sel(UA.chromeWin, { installEvent: true }, { state: { act: { install: TODAY } } }), "bookmark");
  eq("selectMechanism: skips a mechanism without strings",
    sel(UA.chromeWin, { installEvent: true }, { hasStrings: function (m) { return m !== "install"; } }), "bookmark");
  eq("selectMechanism: no strings function means no strings", sel(UA.chromeWin, {}, { hasStrings: null }), null);
  eq("selectMechanism: a truthy non-true answer is not strings", sel(UA.chromeWin, {}, { hasStrings: function () { return 1; } }), null);
  eq("selectMechanism: a disabled mechanism is skipped",
    sel(UA.chromeWin, { installEvent: true }, { cfg: L.settings(Object.assign({}, CFG, { mechanisms: { order: CFG.mechanisms.order, enabled: { install: false, bookmark: true } } })) }), "bookmark");
  eq("selectMechanism: the order is the config's",
    sel(UA.chromeWin, { installEvent: true }, { cfg: L.settings(Object.assign({}, CFG, { mechanisms: { order: ["bookmark", "install"], enabled: { install: true, bookmark: true } } })) }), "bookmark");

  // ── rows ─────────────────────────────────────────────────────────────
  const row = L.returnPayload("return_offer", { mechanism: "bookmark", detail: "inline", arm: "rx1:inline", locale: "en" });
  eq("returnPayload keys, exactly and in order", Object.keys(row), ROW_KEYS);
  eq("returnPayload values", row, { event: "return_offer", return_mechanism: "bookmark", return_detail: "inline", return_arm: "rx1:inline", locale: "en" });
  const empty = L.returnPayload("return_visit", {});
  eq("returnPayload pushes every key even when unknown", Object.keys(empty), ROW_KEYS);
  eq("returnPayload: unknown event gives no row", L.returnPayload("return_other", { mechanism: "bookmark" }), null);
  eq("returnPayload: share-style event names give no row", L.returnPayload("copy_text", {}), null);
  eq("returnPayload: unknown mechanism", L.returnPayload("return_engage", { mechanism: "<b>x</b>", detail: "accept" }).return_mechanism, undefined);
  eq("returnPayload: detail outside the event's vocabulary", L.returnPayload("return_offer", { mechanism: "install", detail: "confirmed" }).return_detail, undefined);
  eq("returnPayload: free text detail", L.returnPayload("return_engage", { mechanism: "install", detail: "hello world" }).return_detail, undefined);
  eq("returnPayload: exposure carries a page type and no mechanism",
    L.returnPayload("return_exposure", { mechanism: "install", detail: "library" }), { event: "return_exposure", return_mechanism: undefined, return_detail: "library", return_arm: undefined, locale: undefined });
  eq("returnPayload: exposure refuses a non page type", L.returnPayload("return_exposure", { detail: "printables" }).return_detail, undefined);
  eq("returnPayload: pwa on a visit", L.returnPayload("return_visit", { mechanism: "pwa", detail: "confirmed" }).return_mechanism, "pwa");
  eq("returnPayload: pwa on an action", L.returnPayload("return_action", { mechanism: "pwa", detail: "copy" }).return_mechanism, "pwa");
  eq("returnPayload: pwa is not offered", L.returnPayload("return_offer", { mechanism: "pwa", detail: "inline" }).return_mechanism, undefined);
  eq("returnPayload: pwa is not activated", L.returnPayload("return_activate", { mechanism: "pwa", detail: "confirmed" }).return_mechanism, undefined);
  [["rx1:inline", "rx1:inline"], ["rx1:control", "rx1:control"], ["rx1:post_success", "rx1:post_success"], ["rx1:Inline", undefined],
    ["toolongexp:inline", undefined], ["rx1:inline ", undefined], ["rx1:other", undefined], [":inline", undefined], [7, undefined]
  ].forEach(function (x) { eq("returnPayload arm " + show(x[0]), L.returnPayload("return_visit", { arm: x[0] }).return_arm, x[1]); });
  [["en", "en"], ["EN", undefined], ["eng", undefined], ["", undefined], ["pt-br", undefined]].forEach(function (x) {
    eq("returnPayload locale " + show(x[0]), L.returnPayload("return_visit", { locale: x[0] }).locale, x[1]);
  });
  Object.keys(L.DETAILS).forEach(function (kind) {
    L.DETAILS[kind].forEach(function (d) {
      const r = L.returnPayload("return_" + kind, { detail: d });
      if (r.return_detail !== d) check("returnPayload accepts " + kind + "/" + d, false);
    });
  });
  check("returnPayload accepts every detail of its own vocabulary", true);

  // ── attribution and qualifying actions ───────────────────────────────
  const PUSHED = { push: "2026-12-01" };
  eq("attributeVisit: standalone", L.attributeVisit({ standalone: true }), { via: "pwa", detail: "confirmed" });
  // Checked before standalone (not the plainer standalone-first order): on iOS a
  // notification click always opens the Home Screen app.
  eq("attributeVisit: a notification click that opens the app is a push return",
    L.attributeVisit({ standalone: true, utmSource: "web_push", act: PUSHED }), { via: "push", detail: "confirmed" });
  eq("attributeVisit: the tag in the app, with no push record, is an app visit", L.attributeVisit({ standalone: true, utmSource: "web_push" }), { via: "pwa", detail: "confirmed" });
  eq("attributeVisit: notification", L.attributeVisit({ utmSource: "web_push", referrerHost: "x.com", act: PUSHED }), { via: "push", detail: "confirmed" });
  eq("attributeVisit: notification, any case", L.attributeVisit({ utmSource: "WEB_PUSH", act: PUSHED }), { via: "push", detail: "confirmed" });
  // The tag stays in the address bar: a bookmark or a shared link made on a
  // notification landing carries it, and no push record means no push here.
  eq("attributeVisit: the notification tag without a push record is not a push return", L.attributeVisit({ utmSource: "web_push", referrerHost: "" }), null);
  eq("attributeVisit: nor is a bookmark saved with that tag", L.attributeVisit({ utmSource: "web_push", referrerHost: "", act: { bookmark: TODAY } }), null);
  eq("attributeVisit: follower, no referrer", L.attributeVisit({ followedHere: true, referrerHost: "", ownHost: "ultratextgen.com" }), { via: "follow", detail: "inferred" });
  eq("attributeVisit: follower from search", L.attributeVisit({ followedHere: true, referrerHost: "google.com", ownHost: "ultratextgen.com" }), { via: "follow", detail: "inferred" });
  eq("attributeVisit: follower moving inside the site", L.attributeVisit({ followedHere: true, referrerHost: "www.ultratextgen.com", ownHost: "ultratextgen.com" }), null);
  eq("attributeVisit: bookmark", L.attributeVisit({ act: { bookmark: TODAY }, referrerHost: "", utmSource: "" }), { via: "bookmark", detail: "inferred" });
  eq("attributeVisit: bookmark needs an empty referrer", L.attributeVisit({ act: { bookmark: TODAY }, referrerHost: "google.com" }), null);
  eq("attributeVisit: bookmark needs no campaign", L.attributeVisit({ act: { bookmark: TODAY }, referrerHost: "", utmSource: "newsletter" }), null);
  eq("attributeVisit: nothing", L.attributeVisit({ referrerHost: "" }), null);
  eq("attributeVisit: no input", L.attributeVisit(null), null);

  const TRIG = L.settings({ trigger: { actions: ["copy", "save", "share", "download"], ignoreCopyMethods: ["manual", "svg"] } });
  [
    [{ type: "action", d: { action: "copy", method: "button" } }, "copy"],
    [{ type: "action", d: { action: "copy", method: "manual" } }, null],
    [{ type: "action", d: { action: "copy", method: "svg" } }, null],
    [{ type: "action", d: { action: "print", surface: "printable", intent: true } }, null],
    [{ type: "action", d: { action: "print", surface: "printable" } }, null],
    [{ type: "action", d: { action: "share", method: "pinterest", intent: true } }, null],
    [{ type: "action", d: { action: "share", method: "native_share", intent: false } }, "share"],
    [{ type: "action", d: { action: "download", surface: "printable", format: "png" } }, "download"],
    [{ type: "action", d: { action: "launch" } }, null],
    [{ type: "saved", d: { op: "save", itemType: "symbol" } }, "save"],
    [{ type: "saved", d: { op: "save", itemType: "style" } }, "save"],
    [{ type: "saved", d: { op: "save", itemType: "follow" } }, null],
    [{ type: "saved", d: { op: "save", itemType: "collection" } }, null],
    [{ type: "saved", d: { op: "unsave", itemType: "symbol" } }, null],
    [{ type: "saved", d: { op: "sync", itemType: "symbol" } }, null],
    [null, null],
    [{ type: "other", d: {} }, null]
  ].forEach(function (x) { eq("isQualifyingAction " + show(x[0]), L.isQualifyingAction(x[0], TRIG), x[1]); });

  eq("isReturningVisitor: two days", L.isReturningVisitor({ days: ["2026-12-01", TODAY] }, 2), true);
  eq("isReturningVisitor: one day", L.isReturningVisitor({ days: [TODAY] }, 2), false);

  // ── state ────────────────────────────────────────────────────────────
  eq("normalizeState: unknown version starts over", L.normalizeState({ v: 2, id: "abcdefghijkl" }), null);
  eq("normalizeState: bad id starts over", L.normalizeState({ v: 1, id: "short" }), null);
  eq("normalizeState: not an object", L.normalizeState("x"), null);
  const dirty = L.normalizeState({
    v: 1, id: "abcdefghijkl", arm: { exp: "rx1", name: "sheet" }, exposed: { rx1: TODAY, "bad key!": TODAY },
    days: ["2026-12-08", "2026-12-08", "nope", "2026-12-01"], dismiss: { install: { n: -2, until: "x" }, pwa: { n: 1 } },
    never: { bookmark: "2027-06-06", other: "2027-06-06" }, act: { install: TODAY, push: 1 }, actHow: { install: "confirmed", bookmark: "hacked" },
    push: { on: true, topics: ["updates", "nope"], since: TODAY, sid: "XYZ", h: 12 },
    recent: [{ p: "/a/", n: "A", t: TODAY }, { p: "http://x/", n: "B", t: TODAY }, { p: "/c/", n: 5, t: TODAY }]
  });
  eq("normalizeState drops what it cannot trust", {
    arm: dirty.arm, exposed: dirty.exposed, days: dirty.days, dismiss: dirty.dismiss, never: dirty.never, act: dirty.act,
    actHow: dirty.actHow, push: dirty.push, recent: dirty.recent
  }, {
    arm: null, exposed: { rx1: TODAY }, days: ["2026-12-01", "2026-12-08"], dismiss: { install: { n: 0, until: "" } },
    never: { bookmark: "2027-06-06" }, act: { install: TODAY }, actHow: { install: "confirmed" },
    push: { on: true, topics: ["updates"], since: TODAY, sid: null, h: 12 }, recent: [{ p: "/a/", n: "A", t: TODAY }]
  });
  eq("normalizeState keeps a quiet date", L.normalizeState({ v: 1, id: "abcdefghijkl", quiet: "2026-12-22" }).quiet, "2026-12-22");
  eq("normalizeState: a record from before the quiet date existed reads as none", L.normalizeState({ v: 1, id: "abcdefghijkl" }).quiet, "");
  eq("normalizeState: a bad quiet date is dropped", L.normalizeState({ v: 1, id: "abcdefghijkl", quiet: "soon" }).quiet, "");
  const pl = L.normalizeState({ v: 1, id: "abcdefghijkl", push: { on: true, topics: ["updates"], since: TODAY, sid: SID, h: 5, locale: "zh-tw", topicsPending: true } }).push;
  eq("normalizeState keeps the push language and a pending topic change", [pl.locale, pl.topicsPending], ["zh-tw", true]);
  const pb = L.normalizeState({ v: 1, id: "abcdefghijkl", push: { on: true, topics: ["updates"], locale: "Korean", topicsPending: "yes" } }).push;
  eq("normalizeState drops a bad push language and a non-true pending flag", ["locale" in pb, "topicsPending" in pb], [false, false]);
  let st = L.newState("abcdefghijkl");
  for (let k = 0; k < 40; k++) st = L.withDay(st, L.addDays("2026-10-01", k));
  eq("withDay keeps the last 30 distinct days", [st.days.length, st.days[0], st.days[29]], [30, "2026-10-11", "2026-11-09"]);
  eq("withDay is idempotent for a day", L.withDay(L.withDay(L.newState("abcdefghijkl"), TODAY), TODAY).days, [TODAY]);
  let rs = L.newState("abcdefghijkl");
  ["/a/", "/b/", "/c/", "/d/", "/e/", "/f/", "/b/"].forEach(function (p) { rs = L.withRecent(rs, { p: p, n: p + " title", t: TODAY }); });
  eq("withRecent keeps five, newest first, without duplicates", rs.recent.map(function (r) { return r.p; }), ["/b/", "/f/", "/e/", "/d/", "/c/"]);
  eq("withRecent cuts the title at 60 characters", L.withRecent(L.newState("abcdefghijkl"), { p: "/a/", n: "x".repeat(80), t: TODAY }).recent[0].n.length, 60);
  // A recent page is a path alone: typed text travels in a query string,
  // and the toolbar links to what this list holds.
  eq("withRecent refuses a path with a query, a hash or a host", ["/a/?text=Maya", "/a/#t", "//x/a/", "https://x/a/"].map(function (p) {
    return L.withRecent(L.newState("abcdefghijkl"), { p: p, n: "A", t: TODAY }).recent.length;
  }), [0, 0, 0, 0]);
  eq("normalizeState drops a stored recent page with a query, a hash or a host", L.normalizeState({
    v: 1, id: "abcdefghijkl", recent: [{ p: "/a/?text=Maya", n: "A", t: TODAY }, { p: "/b/#t", n: "B", t: TODAY }, { p: "//x/", n: "C", t: TODAY }, { p: "/d/", n: "D", t: TODAY }]
  }).recent.map(function (r) { return r.p; }), ["/d/"]);

  // ── geometry, suppression, settings ──────────────────────────────────
  const R = { left: 100, top: 100, right: 200, bottom: 200 };
  eq("rectsOverlap: apart", L.rectsOverlap(R, { left: 300, top: 300, right: 400, bottom: 400 }, 12), false);
  eq("rectsOverlap: within the margin", L.rectsOverlap(R, { left: 205, top: 150, right: 300, bottom: 160 }, 12), true);
  eq("rectsOverlap: outside the margin", L.rectsOverlap(R, { left: 213, top: 150, right: 300, bottom: 160 }, 12), false);
  eq("rectsOverlap: x/y/width/height", L.rectsOverlap({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 2, height: 2 }, 0), true);
  eq("rectsOverlap: no rect", L.rectsOverlap(null, R, 12), false);
  const calm = { visibility: "visible" };
  eq("isSuppressed: calm page", L.isSuppressed(calm), false);
  ["imageSelecting", "printing", "pdfRendering", "kanaPdfRendering", "previewOpen", "dialogOpen", "modalOpen", "searchOpen"].forEach(function (k) {
    const sig = Object.assign({}, calm);
    sig[k] = true;
    eq("isSuppressed: " + k, L.isSuppressed(sig), true);
  });
  eq("isSuppressed: hidden tab", L.isSuppressed({ visibility: "hidden" }), true);
  eq("isSuppressed: typing on a touch screen", L.isSuppressed({ visibility: "visible", coarsePointer: true, textFieldFocused: true }), true);
  // Changed from suppressing: a box the page focused itself (autofocus)
  // opens no keyboard until somebody touches it.
  eq("isSuppressed: a focused field nobody pressed or typed in (autofocus), touch screen", L.isSuppressed({ visibility: "visible", coarsePointer: true, textFieldFocused: true, autofocusUntouched: true }), false);
  eq("isSuppressed: typing with a mouse", L.isSuppressed({ visibility: "visible", coarsePointer: false, textFieldFocused: true }), false);
  const def = L.settings(null);
  eq("settings(null) is switched off with safe defaults",
    [def.enabled, def.push.enabled, def.toolbar.enabled, def.pwa.enabled, def.push.endpoint, def.pwa.manifestDir, def.trigger.delayMs, def.trigger.minDwellMs],
    [false, false, false, false, "/api/push", "/manifests/", 2200, 8000]);
  eq("settings refuses an off-site endpoint", L.settings({ push: { endpoint: "https://evil.example/x" } }).push.endpoint, "/api/push");
  eq("settings refuses a protocol-relative manifest dir", L.settings({ pwa: { manifestDir: "//evil.example/" } }).pwa.manifestDir, "/manifests/");
  eq("settings adds the manifest dir's slash", L.settings({ pwa: { manifestDir: "/m" } }).pwa.manifestDir, "/m/");
  eq("settings: browsers.exclude keeps only names it can match", L.settings({ browsers: { exclude: ["in_app", "samsung", "Chrome", "netscape", 7] } }).browsers.exclude, ["in_app", "samsung"]);
  eq("settings: browsers.exclude defaults to in-app browsers", L.settings({}).browsers.exclude, ["in_app"]);
  const browsersSeen = Object.keys(UAS).map(function (k) { return L.detectEnv(UAS[k], {}).browser; });
  check("BROWSERS: every browser detectEnv names is in the list browsers.exclude takes", browsersSeen.every(function (b) { return L.BROWSERS.indexOf(b) !== -1; }), show(browsersSeen));
  eq("isExcludedBrowser: in-app browsers by in_app", L.isExcludedBrowser(L.detectEnv(UA.instagram, {}), ["in_app"]), true);
  eq("isExcludedBrowser: a named browser", L.isExcludedBrowser(L.detectEnv(UA.samsung, {}), ["in_app", "samsung"]), true);
  eq("isExcludedBrowser: Chrome by name", L.isExcludedBrowser(L.detectEnv(UA.chromeWin, {}), ["chrome"]), true);
  eq("isExcludedBrowser: a browser not on the list", L.isExcludedBrowser(L.detectEnv(UA.chromeWin, {}), ["in_app", "samsung"]), false);
  eq("isExcludedBrowser: in-app, but the list names none", L.isExcludedBrowser(L.detectEnv(UA.webview, {}), ["firefox"]), false);
  eq("isExcludedBrowser: no list", L.isExcludedBrowser(L.detectEnv(UA.instagram, {}), null), false);
  eq("followBody: push on", L.followBody(CFG, true, {}), "push");
  eq("followBody: toolbar, inline arm", L.followBody(L.settings({ toolbar: { enabled: true } }), false, {}, "inline"), "list");
  eq("followBody: toolbar, post_success arm (no toolbar there)", L.followBody(L.settings({ toolbar: { enabled: true } }), false, {}, "post_success"), null);
  eq("followBody: toolbar, control arm", L.followBody(L.settings({ toolbar: { enabled: true } }), false, {}, "control"), null);
  eq("followBody: push on, post_success arm", L.followBody(L.settings({ toolbar: { enabled: true } }), true, {}, "post_success"), "push");
  // Changed from "push_optin": no card says "turn notifications on to
  // follow" (return-ui.js mounts follow only for push or list), so a body
  // nothing states is no body, and follow is not offered.
  eq("followBody: toolbar off for this arm, push could be turned on: none", L.followBody(CFG, false, { pushApi: true }, "post_success"), null);
  eq("followBody: push could be turned on, no arm: none", L.followBody(CFG, false, { pushApi: true }), null);
  check("followBody: only the bodies a card states, or none",
    [[CFG, true, {}, "inline"], [CFG, false, { pushApi: true }, "inline"], [L.settings({ toolbar: { enabled: true } }), false, { pushApi: true }, "inline"], [CFG, false, { pushApi: true }, "control"]]
      .every(function (a) { const b = L.followBody(a[0], a[1], a[2], a[3]); return b === null || L.FOLLOW_CARDS.indexOf(b) !== -1; }));
  eq("followBody: nothing", L.followBody(L.settings({}), false, {}), null);
  // A subscription holds at most 25 topics, all the server takes: past that
  // a follow would get no notifications, so no card says it does.
  eq("followBody: notifications on, the topic list full: none", L.followBody(CFG, true, {}, "post_success", true), null);
  eq("followBody: notifications on, the topic list full, the toolbar lists follows: the list",
    L.followBody(L.settings({ toolbar: { enabled: true } }), true, {}, "inline", true), "list");
  eq("followBody: notifications on, room for the topic", L.followBody(CFG, true, {}, "post_success", false), "push");
  eq("canSelfActivate bookmark self_report", L.canSelfActivate("bookmark", "self_report"), true);
  eq("canSelfActivate bookmark shortcut", L.canSelfActivate("bookmark", "shortcut"), true);
  eq("canSelfActivate bookmark confirmed is reserved", L.canSelfActivate("bookmark", "confirmed"), false);
  eq("canSelfActivate install self_report", L.canSelfActivate("install", "self_report"), false);
  eq("canSelfActivate install_ios self_report", L.canSelfActivate("install_ios", "self_report"), true);
  eq("canSelfActivate push", L.canSelfActivate("push", "self_report"), false);

  // ── the vocabulary matches the site ──────────────────────────────────
  const header = fs.readFileSync(path.join(ROOT, "header.js"), "utf8");
  const navStart = header.indexOf("  const NAV = {");
  const navEnd = header.indexOf("  const EN = {");
  const navKeys = [];
  if (navStart !== -1 && navEnd > navStart) {
    header.slice(navStart, navEnd).split("\n").forEach(function (line) {
      const m = /^ {4}"?([a-z]{2}(?:-[a-z]{2})?)"?: \{/.exec(line);
      if (m) navKeys.push(m[1]);
    });
  }
  eq("SITE_LOCALES are header.js's locale keys", L.SITE_LOCALES.slice().sort(), navKeys.slice().sort());
  check("SITE_LOCALES found 30+ header.js locales", navKeys.length >= 30, String(navKeys.length));
}

/* =====================================================================
   Part 2: the real files in a stubbed browser
   ===================================================================== */
const UAS = {
  chromeAndroid: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsung: "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  firefoxAndroid: "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0",
  iphone163: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1",
  iphone17: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  iphone18: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  iphone26: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
  ipadDesktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
  chromeIOS: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  edgeWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  firefoxWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  chromeWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  chromeMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  operaWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/116.0.0.0",
  safariMac17: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15",
  safariMac16: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.0.0.0 (iPhone14,5; iOS 17_5; en_US; en; scale=3.00; 1170x2532)",
  facebook: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.41.105;FBBV/600000000;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5]",
  tiktok: "Mozilla/5.0 (Linux; Android 13; SM-A536B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 trill_330003 BytedanceWebview/d8a21c6",
  tiktokIOS: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_33.0.3 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US",
  line: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.9.0",
  kakao: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.0",
  naver: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 NAVER(inapp; search; 2000; 12.6.3)",
  webview: "Mozilla/5.0 (Linux; Android 13; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36"
};

function seeded(seed) {
  let x = seed >>> 0 || 1;
  return function () {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x;
  };
}

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const KEY_BYTES = Buffer.alloc(65);
KEY_BYTES[0] = 4;
for (let i = 1; i < 65; i++) KEY_BYTES[i] = i;
const OTHER_KEY_BYTES = Buffer.from(KEY_BYTES);
OTHER_KEY_BYTES[64] = 200;
const VAPID = b64url(KEY_BYTES);
// Well-formed (base64url of 65 bytes starting 0x04) but no real point: the
// format is all the core checks.
const DUMMY_VAPID = "BA" + "A".repeat(85);
const AUTH = b64url(Buffer.alloc(16, 7));
const P256DH = b64url(Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 9)]));
const EP_OLD = "https://fcm.googleapis.com/fcm/send/old-endpoint-123";
const EP_NEW = "https://fcm.googleapis.com/fcm/send/new-endpoint-456";
const SID = "ab".repeat(32);
const SID2 = "cd".repeat(32);
const PUSH_CONFIG = { enabled: true, push: { enabled: true, vapidPublicKey: VAPID }, mechanisms: { enabled: { push: true } } };
const PILOT = "/category/bold-fonts/";
const PILOT_COLLECTION = "/library/aesthetic-symbols/";
const NOT_PILOT = "/zz-not-a-pilot/";
const unhandled = [];
process.on("unhandledRejection", function (e) { unhandled.push(e); });

function flush(rounds) {
  let p = Promise.resolve();
  for (let i = 0; i < (rounds || 25); i++) p = p.then(function () { return new Promise(function (r) { setImmediate(r); }); });
  return p;
}

function makeStorage(init, mode) {
  const data = new Map(Object.entries(init || {}));
  const stats = { get: 0, set: 0 };
  const api = {
    getItem: function (k) {
      stats.get++;
      if (mode.getThrows) throw new Error("SecurityError");
      return data.has(k) ? data.get(k) : null;
    },
    setItem: function (k, v) {
      stats.set++;
      if (mode.setThrows) throw new Error("QuotaExceededError");
      data.set(k, String(v));
    },
    removeItem: function (k) { data.delete(k); }
  };
  return { api: api, data: data, stats: stats };
}

// o.unsubscribe: how the browser's unsubscribe() answers. Default: true,
// and the subscription is gone. "reject": it rejects and the subscription
// stays. "false": false, and it stays. "false-gone": false, yet it is gone.
function makeSub(endpoint, keyBytes, log, o) {
  const x = o || {};
  const sub = {
    endpoint: endpoint,
    options: { userVisibleOnly: true, applicationServerKey: keyBytes ? new Uint8Array(keyBytes).buffer : null },
    toJSON: function () { return { endpoint: endpoint, expirationTime: null, keys: { p256dh: P256DH, auth: AUTH } }; },
    unsubscribe: function () {
      log.push("sub.unsubscribe:" + endpoint);
      if (x.unsubscribe === "reject") return Promise.reject(new Error("unsubscribe failed"));
      if (x.unsubscribe !== "false" && typeof x.onGone === "function") x.onGone(sub);
      return Promise.resolve(x.unsubscribe !== "false" && x.unsubscribe !== "false-gone");
    }
  };
  return sub;
}

// The browser's push pieces. p: { permission, answer, existing: {endpoint, key} | null,
// noRegistration, registrationFails, callbackOnly, unsubscribe (see makeSub) }
function makePushApi(p) {
  const log = [];
  const N = function Notification() {};
  N.permission = p.permission || "default";
  N.requestPermission = function (cb) {
    log.push("requestPermission");
    const answer = p.answer || "granted";
    if (answer !== "default") N.permission = answer;
    if (p.callbackOnly) {
      Promise.resolve().then(function () { cb(answer); });
      return undefined;
    }
    return Promise.resolve(answer);
  };
  const subOpts = { unsubscribe: p.unsubscribe, onGone: function (sub) { if (current === sub) current = null; } };
  let current = p.existing ? makeSub(p.existing.endpoint, p.existing.key, log, subOpts) : null;
  const pm = {
    getSubscription: function () {
      log.push("getSubscription");
      return Promise.resolve(current);
    },
    subscribe: function (opts) {
      log.push("pm.subscribe:" + (opts && opts.userVisibleOnly) + ":" + (opts && opts.applicationServerKey ? opts.applicationServerKey.length : 0));
      current = makeSub(p.newEndpoint || EP_NEW, opts.applicationServerKey, log, subOpts);
      return Promise.resolve(current);
    }
  };
  const reg = { pushManager: pm };
  const status = { state: "prompt", handlers: [] };
  status.addEventListener = function (t, fn) { if (t === "change") status.handlers.push(fn); };
  status.removeEventListener = function (t, fn) {
    const i = status.handlers.indexOf(fn);
    if (i !== -1) status.handlers.splice(i, 1);
  };
  const sw = {
    register: function (url, opts) {
      log.push("register:" + url + ":" + JSON.stringify(opts));
      return Promise.resolve(reg);
    },
    getRegistration: function (scope) {
      log.push("getRegistration:" + scope);
      if (p.registrationFails) return Promise.reject(new Error("InvalidStateError"));
      return Promise.resolve(p.noRegistration ? undefined : reg);
    }
  };
  Object.defineProperty(sw, "ready", { get: function () { return Promise.resolve(reg); } });
  return {
    log: log,
    Notification: N,
    serviceWorker: sw,
    permissions: { query: function (d) { log.push("permissions.query:" + (d && d.name)); return Promise.resolve(status); } },
    status: status,
    current: function () { return current; },
    grantLater: function () {
      status.state = "granted";
      N.permission = "granted";
      status.handlers.slice().forEach(function (fn) { fn({ type: "change" }); });
    }
  };
}

// A modal drawn without <dialog>. The stub's querySelectorAll returns it
// when the selector asked for names `match`, so a part dropped from the
// core's selector is a modal it no longer sees. o.children: the nodes
// inside it; o.also: other selectors it matches (a vendor root that also
// names itself a modal); matches() answers for `match` and those alone.
function modalEl(match, o) {
  const x = o || {};
  const names = [match].concat(x.also || []);
  return {
    match: match,
    rect: x.rect || { left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 },
    computed: x.computed || { visibility: "visible", display: "block" },
    children: x.children || [],
    getBoundingClientRect: function () { return this.rect; },
    matches: function (sel) { return String(sel).split(",").some(function (s) { return names.indexOf(s.trim()) !== -1; }); },
    closest: function (sel) { return sel === ".utg-return" && x.ours ? {} : null; }
  };
}
const NO_BOX = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
// A box w x h px at (left, top). The stub's window is 1280x900 unless a
// boot says otherwise, so an eighth of it is 144000 px2 (480x300).
function boxOf(left, top, w, h) {
  return { left: left, top: top, right: left + w, bottom: top + h, width: w, height: h };
}

// UltraTextGen.saved as the core uses it: typed records, identity on (type, value).
function makeStore() {
  const saved = [];
  return {
    records: saved,
    has: function (type, value) { return saved.some(function (r) { return r.type === type && r.value === value; }); },
    set: function (rec, on) {
      const i = saved.findIndex(function (r) { return r.type === rec.type && r.value === rec.value; });
      if (on && i === -1) saved.push(rec);
      if (!on && i !== -1) saved.splice(i, 1);
      return !!on;
    },
    all: function (type) { return saved.filter(function (r) { return r.type === type; }); }
  };
}

function makeBrowser(o) {
  const opts = o || {};
  const clock = { now: 0, timers: [], seq: 0 };
  const errors = [];
  const calls = [];
  const loads = [];
  const fetches = [];
  const listeners = { window: {}, document: {} };
  const rng = seeded(opts.seed || 7);

  function addL(map, t, fn) { (map[t] = map[t] || []).push(fn); }
  function removeL(map, t, fn) {
    const l = map[t];
    const i = l ? l.indexOf(fn) : -1;
    if (i !== -1) l.splice(i, 1);
  }
  function fire(map, ev) {
    (map[ev.type] || []).slice().forEach(function (fn) {
      try {
        fn(ev);
      } catch (e) {
        errors.push(e);
      }
    });
  }
  function classList(initial) {
    const set = new Set(initial || []);
    return {
      contains: function (c) { return set.has(c); },
      add: function (c) { set.add(c); },
      remove: function (c) { set.delete(c); }
    };
  }
  function makeEl(tag, attrs, extra) {
    const el = {
      tagName: String(tag).toUpperCase(),
      attributes: Object.assign({}, attrs || {}),
      children: [],
      classList: classList(extra && extra.classes),
      hidden: false,
      textContent: extra && extra.text ? extra.text : "",
      setAttribute: function (k, v) { this.attributes[k] = String(v); },
      getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
      appendChild: function (c) {
        this.children.push(c);
        c.parentNode = this;
        onAppend(c);
        return c;
      },
      getBoundingClientRect: function () { return this.rect || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
    };
    return el;
  }

  const html = makeEl("html", { lang: opts.lang || "en", dir: opts.dir || "ltr" });
  const head = makeEl("head");
  const body = makeEl("body", {}, { classes: opts.bodyClasses || [] });
  const h1 = makeEl("h1", {}, { text: opts.h1 || "Bold Fonts" });
  const ads = opts.ads || [];
  const modals = opts.modals || [];
  // A touch icon the page names itself (opts.touchIcon is its rel).
  if (opts.touchIcon) head.children.push(makeEl("link", { rel: opts.touchIcon, href: "/own-icon.png" }));
  // A manifest link the page names itself (opts.ownManifest is its href).
  if (opts.ownManifest) head.children.push(makeEl("link", { rel: "manifest", href: opts.ownManifest }));
  // The generator's text box, focused by the page at load (autofocus), as
  // on the generator pilot pages. opts.fieldValue: text in it the page did
  // not ship with; opts.fieldAttrs: its attributes, in place of these.
  const field = makeEl("textarea", opts.fieldAttrs || { id: "mainInput", autofocus: "" });
  field.defaultValue = "";
  field.value = typeof opts.fieldValue === "string" ? opts.fieldValue : "";

  function onAppend(c) {
    if (c.tagName === "SCRIPT") {
      loads.push(c.src);
      calls.push("script:" + c.src);
      Promise.resolve().then(function () { runScript(c); });
    } else if (c.tagName === "LINK") {
      calls.push("link:" + c.getAttribute("rel") + ":" + c.getAttribute("href"));
    }
  }

  const sandbox = {};
  let ctx = null;

  function installUI() {
    const ui = {
      mounts: [],
      hasStrings: function (mech, code) {
        calls.push("hasStrings:" + mech + ":" + code);
        return opts.uiStrings ? opts.uiStrings(mech, code) : true;
      },
      mount: function (placement, mech, c) {
        calls.push("mount:" + placement + ":" + mech);
        ui.mounts.push({ placement: placement, mech: mech, ctx: c });
        if (opts.uiMountNull) return null;
        if (opts.uiRefuse && opts.uiRefuse(placement, mech)) return null; // this card has no place on this page
        if (opts.uiThrow && opts.uiThrow(placement, mech)) throw new Error("mount failed"); // a UI that breaks drawing this card
        if (opts.uiShowThenNull) { // a UI breaking its contract: the card is on screen, yet no handle
          sandbox.UltraTextGen.returnCore.offerShown(placement);
          return null;
        }
        if (opts.uiAutoShow !== false) sandbox.UltraTextGen.returnCore.offerShown(placement);
        return { placement: placement, mech: mech };
      }
    };
    sandbox.UltraTextGen.returnUI = ui;
  }

  function runScript(el) {
    let ok = true;
    try {
      if (el.src === CORE_URL) vm.runInContext(SRC.core, ctx, { filename: "return-core.js" });
      else if (el.src === PUSH_URL && !opts.pushFails) vm.runInContext(SRC.push, ctx, { filename: "return-push.js" });
      else if (el.src === UI_URL && !opts.uiFails) installUI();
      else ok = false;
    } catch (e) {
      errors.push(e);
      ok = false;
    }
    try {
      if (ok && typeof el.onload === "function") el.onload({ type: "load" });
      if (!ok && typeof el.onerror === "function") el.onerror({ type: "error" });
    } catch (e) {
      errors.push(e);
    }
  }

  const document = {
    readyState: opts.readyState || "complete",
    referrer: opts.referrer || "",
    visibilityState: "visible",
    documentElement: html,
    head: head,
    body: body,
    activeElement: opts.autofocus ? field : body,
    createElement: function (tag) { return makeEl(tag); },
    querySelector: function (sel) {
      if (sel === "link[rel=\"manifest\"]") {
        return head.children.filter(function (c) { return c.tagName === "LINK" && c.getAttribute("rel") === "manifest"; })[0] || null;
      }
      if (sel === "link[rel=\"alternate\"][hreflang=\"en\"]") return opts.hreflangEn ? makeEl("link", { rel: "alternate", hreflang: "en", href: opts.hreflangEn }) : null;
      if (sel === "link[rel=\"canonical\"]") return opts.canonical ? makeEl("link", { rel: "canonical", href: opts.canonical }) : null;
      if (sel === "h1") return h1;
      if (sel === "section.mood-explainers .flag-rows") return opts.collection ? makeEl("div") : null;
      if (sel === "dialog[open]") return opts.dialogOpen ? makeEl("dialog") : null;
      if (sel === "link[rel=\"apple-touch-icon\"], link[rel=\"apple-touch-icon-precomposed\"]") {
        return head.children.filter(function (c) { return c.tagName === "LINK" && /^apple-touch-icon(-precomposed)?$/.test(c.getAttribute("rel")); })[0] || null;
      }
      if (sel === ".site-search-results") return null;
      return null;
    },
    querySelectorAll: function (sel) {
      if (/adsbygoogle/.test(sel)) return ads;
      return modals.filter(function (m) { return sel.indexOf(m.match) !== -1; });
    },
    addEventListener: function (t, fn) { addL(listeners.document, t, fn); },
    removeEventListener: function (t, fn) { removeL(listeners.document, t, fn); },
    dispatchEvent: function (ev) {
      fire(listeners.document, ev);
      return true;
    }
  };

  const host = opts.hostname || "ultratextgen.com";
  const nav = { userAgent: opts.ua || UAS.chromeWin, maxTouchPoints: opts.touch || 0 };
  if (opts.iosStandalone) nav.standalone = true;
  if (opts.push) {
    nav.serviceWorker = opts.push.serviceWorker;
    nav.permissions = opts.push.permissions;
  }
  if (opts.clipboard) nav.clipboard = opts.clipboard;

  const ls = makeStorage(opts.ls, { getThrows: opts.lsGetThrows, setThrows: opts.lsSetThrows });
  const ss = makeStorage(opts.ss, { getThrows: opts.ssGetThrows, setThrows: opts.ssSetThrows });
  let lsAccess = 0;

  Object.assign(sandbox, {
    location: { pathname: opts.path || "/", search: opts.search || "", hash: "", hostname: host, origin: "https://" + host },
    // The viewport. A boot that names innerWidth or innerHeight as
    // undefined is a browser that reports no size.
    innerWidth: "innerWidth" in opts ? opts.innerWidth : 1280,
    innerHeight: "innerHeight" in opts ? opts.innerHeight : 900,
    navigator: nav,
    document: document,
    UltraTextGen: opts.UTG || {},
    CustomEvent: function CustomEvent(type, init) {
      this.type = type;
      this.detail = init ? init.detail : undefined;
    },
    matchMedia: function (q) {
      return { matches: q === "(display-mode: standalone)" ? !!opts.standalone : q === "(pointer: coarse)" ? !!opts.coarse : false };
    },
    performance: { now: function () { return clock.now; } },
    setTimeout: function (fn, ms) {
      const id = ++clock.seq;
      clock.timers.push({ id: id, due: clock.now + (Number(ms) || 0), fn: fn });
      return id;
    },
    clearTimeout: function (id) { clock.timers = clock.timers.filter(function (t) { return t.id !== id; }); },
    requestIdleCallback: function (fn) { return sandbox.setTimeout(fn, 50); },
    crypto: { getRandomValues: function (a) { for (let i = 0; i < a.length; i++) a[i] = rng() & 255; return a; } },
    atob: function (s) { return Buffer.from(s, "base64").toString("binary"); },
    getComputedStyle: function (el) { return el && el.computed ? el.computed : { visibility: "visible", display: "block" }; },
    addEventListener: function (t, fn) {
      calls.push("window.addEventListener:" + t);
      addL(listeners.window, t, fn);
    },
    removeEventListener: function (t, fn) { removeL(listeners.window, t, fn); },
    fetch: function (url, init) {
      let body = null;
      try {
        body = init && init.body ? JSON.parse(init.body) : null;
      } catch (e) {
        body = init.body;
      }
      fetches.push({ url: String(url), method: init && init.method, headers: init && init.headers, body: body });
      const r = (opts.respond || defaultRespond)(String(url), body);
      return Promise.resolve({
        status: r.status,
        json: function () { return r.data === undefined ? Promise.reject(new Error("no body")) : Promise.resolve(r.data); }
      });
    },
    console: { log: function () { calls.push("console"); }, warn: function () { calls.push("console"); }, error: function () { calls.push("console"); } }
  });
  if (opts.push) {
    sandbox.Notification = opts.push.Notification;
    sandbox.PushManager = function PushManager() {};
  }
  if (opts.test !== null) sandbox.__UTG_RETURN_TEST__ = opts.test || { config: { enabled: true }, now: TODAY };
  Object.defineProperty(sandbox, "localStorage", {
    configurable: true,
    enumerable: true,
    get: function () {
      lsAccess++;
      if (opts.lsGetterThrows || (opts.lsThrowAfter && lsAccess > opts.lsThrowAfter)) throw new Error("SecurityError");
      return ls.api;
    }
  });
  Object.defineProperty(sandbox, "sessionStorage", { configurable: true, enumerable: true, get: function () { return ss.api; } });
  sandbox.window = sandbox;
  ctx = vm.createContext(sandbox);

  function defaultRespond(url, body) {
    if (body && body.action === "subscribe") return { status: 201, data: { ok: true, id: SID, created: true, reactivated: false, replaced: false, topics: body.topics, locale: body.locale } };
    if (body && body.action === "unsubscribe") return { status: 200, data: { ok: true, removed: true } };
    if (body && body.action === "update") return { status: 200, data: { ok: true, id: SID, topics: body.topics, locale: body.locale } };
    if (body && body.action === "status") return { status: 200, data: { ok: true, subscribed: true, id: SID, status: "active", topics: ["updates"], locale: "en" } };
    return { status: 400, data: { error: "bad_action" } };
  }

  const env = {
    sandbox: sandbox,
    ctx: ctx,
    clock: clock,
    errors: errors,
    calls: calls,
    loads: loads,
    fetches: fetches,
    ls: ls,
    ss: ss,
    body: body,
    get UTG() { return sandbox.UltraTextGen; },
    get core() { return sandbox.UltraTextGen.returnCore; },
    rows: function (event) {
      const dl = Array.isArray(sandbox.dataLayer) ? sandbox.dataLayer : [];
      return dl.filter(function (r) { return !event || r.event === event; });
    },
    state: function () {
      const raw = ls.data.get("utg_return");
      return raw ? JSON.parse(raw) : null;
    },
    session: function () {
      const raw = ss.data.get("utg_return_s");
      return raw ? JSON.parse(raw) : null;
    },
    run: function (src, name) {
      try {
        vm.runInContext(src, ctx, { filename: name || "inline" });
      } catch (e) {
        errors.push(e);
      }
    },
    dispatch: function (type, detail) { document.dispatchEvent({ type: type, detail: detail }); },
    fireWindow: function (ev) { fire(listeners.window, ev); },
    field: field,
    makeEl: makeEl,
    // The event types the document has listeners for, sorted.
    docListeners: function () {
      return Object.keys(listeners.document).filter(function (t) { return listeners.document[t].length > 0; }).sort();
    },
    // An event aimed at a node (a press, a keystroke), as the document's
    // listeners see it.
    target: function (type, node) { fire(listeners.document, { type: type, target: node }); },
    // Focus as a browser moves it: focusout on the node that had it, then
    // focusin on the one that takes it (none when it goes back to the page).
    focus: function (node) {
      const old = document.activeElement;
      document.activeElement = node || body;
      if (old && old !== body) fire(listeners.document, { type: "focusout", target: old, relatedTarget: node || null });
      if (node && node !== body) fire(listeners.document, { type: "focusin", target: node, relatedTarget: old !== body ? old : null });
    },
    advance: function (ms) {
      const end = clock.now + ms;
      const step = function () {
        return flush().then(function () {
          clock.timers.sort(function (a, b) { return a.due - b.due || a.id - b.id; });
          const t = clock.timers[0];
          if (!t || t.due > end) {
            clock.now = end;
            return flush();
          }
          clock.timers.shift();
          clock.now = Math.max(clock.now, t.due);
          try {
            t.fn();
          } catch (e) {
            errors.push(e);
          }
          return step();
        });
      };
      return step();
    },
    flush: flush
  };
  return env;
}

// Build a browser, run return-config.js in it, and let everything it starts settle.
function boot(o) {
  const env = makeBrowser(o);
  env.run(SRC.config, "return-config.js");
  return flush().then(function () { return env; });
}

function cfgWith(extra) {
  return Object.assign({ enabled: true }, extra || {});
}

function stateJSON(extra) {
  return JSON.stringify(Object.assign({
    v: 1, id: "abcdefghijkl", arm: { exp: "rx1", name: "inline" }, exposed: { rx1: "2026-12-01" }, days: ["2026-12-01"],
    dismiss: {}, never: {}, act: {}, actHow: {}, push: null, recent: []
  }, extra || {}));
}

// The stored push record, or {} when there is none: a check that reads it
// after a reverted fix cleared it reports a failure instead of stopping the run.
function pushOf(env) {
  const s = env.state();
  return s && s.push ? s.push : {};
}

// The cards the stub UI was asked to mount, or [] when the UI never loaded.
function mountsOf(env) {
  return env.UTG && env.UTG.returnUI ? env.UTG.returnUI.mounts : [];
}

const ALL_ROWS = [];
const VOCAB = {
  return_exposure: null, return_offer: null, return_engage: null, return_activate: null, return_visit: null, return_action: null, return_unsubscribe: null
};

function settle(name, env, opt) {
  const o = opt || {};
  check(name + ": no error thrown", env.errors.length === 0, env.errors.map(function (e) { return e && e.message; }).join("; "));
  if (!o.push) check(name + ": no request to /api/push", env.fetches.length === 0, show(env.fetches.map(function (f) { return f.body && f.body.action; })));
  check(name + ": nothing written to the console", env.calls.indexOf("console") === -1);
  env.rows().forEach(function (r) { ALL_ROWS.push({ name: name, row: r }); });
}

function rowsOf(env, event) {
  return env.rows(event).map(function (r) { return [r.return_mechanism, r.return_detail, r.return_arm, r.locale]; });
}

async function part2() {
  // ── the shipped settings ─────────────────────────────────────────────
  {
    const env = await boot({ path: PILOT, test: { now: TODAY } });
    const C = env.UTG.returnConfig;
    check("shipped: return-config.js registers its settings", !!C);
    eq("shipped: experiment on; push, follow and toolbar off", [C.enabled, C.push.enabled, C.mechanisms.enabled.push, C.mechanisms.enabled.follow, C.toolbar.enabled],
      [true, false, false, false, false]);
    eq("shipped: experiment rx1 at 34/33/33", [C.experiment.id, C.experiment.allocation], ["rx1", [["control", 34], ["post_success", 33], ["inline", 33]]]);
    check("shipped: the allocation is valid", L.validAllocation(C.experiment.allocation));
    // An experiment with no control arm measures nothing; the readout compares
    // each arm with control.
    check("shipped: the allocation keeps a control arm with weight above 0", C.experiment.allocation.some(function (a) { return a[0] === "control" && a[1] > 0; }));
    // An id outside EXP_ID draws no arm: nothing would be offered or measured,
    // with nothing to say so.
    check("shipped: the experiment id has the format arms are drawn for (EXP_ID)", L.EXP_ID.test(C.experiment.id), C.experiment.id);
    eq("shipped: mechanism order", C.mechanisms.order, ["push", "install", "install_ios", "install_mac", "follow", "bookmark"]);
    eq("shipped: pilot locales", C.locales, ["en", "ko", "id", "es", "ru", "pt"]);
    eq("shipped: no push key", C.push.vapidPublicKey, "");
    eq("shipped: push endpoint", C.push.endpoint, "/api/push");
    settle("shipped", env);

    // The rollback switch.
    const off = await boot({ path: PILOT, test: { now: TODAY, config: { enabled: false } } });
    eq("enabled:false: no script injected", off.loads, []);
    eq("enabled:false: storage never read or written", [off.ls.stats.get, off.ls.stats.set, off.ss.stats.get, off.ss.stats.set], [0, 0, 0, 0]);
    eq("enabled:false: no mode decided", [off.UTG.returnMode, off.UTG.returnGate, off.UTG.returnCore], [undefined, undefined, undefined]);
    eq("enabled:false: no rows", off.rows().length, 0);
    settle("enabled:false", off);

    const paths = C.pilot.paths;
    check("pilot: 163 paths", paths.length === 163, String(paths.length));
    check("pilot: sorted", paths.every(function (p, i) { return i === 0 || paths[i - 1] < p; }));
    check("pilot: no duplicates", new Set(paths).size === paths.length);
    check("pilot: every path is normalised", paths.every(function (p) { return L.normalizePath(p) === p && p !== "/"; }));
    const missing = paths.filter(function (p) { return !fs.existsSync(path.join(ROOT, p, "index.html")); });
    check("pilot: every path is a page in this repository", missing.length === 0, missing.slice(0, 5).join(", "));
    const outOfScope = [];
    paths.forEach(function (p) {
      const locale = L.localeFromPath(p);
      let en = "";
      try {
        const page = fs.readFileSync(path.join(ROOT, p, "index.html"), "utf8");
        const m = /<link[^>]+rel="alternate"[^>]+hreflang="en"[^>]+href="([^"]+)"/.exec(page) || /<link[^>]+hreflang="en"[^>]+rel="alternate"[^>]+href="([^"]+)"/.exec(page);
        en = m ? L.pathOfUrl(m[1]) : "";
      } catch (e) {
        en = "";
      }
      const type = L.pageTypeFromPath(en ? L.normalizePath(en) : p);
      if (C.locales.indexOf(locale) === -1 || C.pageTypes.indexOf(type) === -1) outOfScope.push(p + " (" + locale + ", " + type + ")");
    });
    check("pilot: every page is in a pilot locale and page type, so none is measure-only", outOfScope.length === 0, outOfScope.slice(0, 5).join(", "));
    const lines = SRC.config.split("\n");
    const at = lines.findIndex(function (l) { return l.trim() === "paths: ["; });
    eq("pilot: the list carries its one-line provenance", at > 0 ? lines[at - 1].trim() : null, "// Pilot pages, chosen by copy activity on 2026-12-08.");
    const listed = lines.slice(at + 1, at + 1 + paths.length);
    check("pilot: one path per line", listed.every(function (l, i) { return l.trim().replace(/,$/, "") === JSON.stringify(paths[i]); }));
    // The manifest builder reads this list as text, so there is exactly one.
    eq("config: exactly one locales list, as the manifest builder expects", (SRC.config.match(/\blocales\s*:\s*\[/g) || []).length, 1);
  }

  // ── the gate ─────────────────────────────────────────────────────────
  {
    const env = await boot({ path: PILOT + "index.html" });
    eq("gate: index.html of a pilot page is the pilot page", [env.UTG.returnMode, env.UTG.returnGate.path], ["full", PILOT]);
    eq("gate: pilot page loads return-core.js once", env.loads.filter(function (s) { return s === CORE_URL; }).length, 1);
    env.run(SRC.config, "return-config.js again");
    env.run(SRC.core, "return-core.js again");
    await env.flush();
    eq("gate: running both files again loads and starts nothing more", [env.loads.length, env.rows("return_exposure").length], [1, 1]);
    settle("gate pilot", env);
  }
  {
    const env = await boot({ path: "/category/bold-fonts" });
    eq("gate: a pilot path without its slash", env.UTG.returnMode, "full");
    settle("gate no slash", env);
  }
  {
    const env = await boot({ path: NOT_PILOT });
    check("gate: the control page is not a pilot page", env.UTG.returnConfig.pilot.paths.indexOf(NOT_PILOT) === -1);
    eq("gate: non-pilot page, no state: no mode", env.UTG.returnMode, null);
    eq("gate: non-pilot page, no state: nothing loaded", env.loads, []);
    eq("gate: non-pilot page, no state: nothing written", [env.ls.stats.set, env.ss.stats.set], [0, 0]);
    eq("gate: non-pilot page, no state: no rows", env.rows().length, 0);
    settle("gate non-pilot", env);
  }
  {
    // Every pilot visitor has a record, the control arm included. One with
    // nothing activated can give no row, so off the pilot nothing loads.
    const env = await boot({ path: NOT_PILOT, ls: { utg_return: stateJSON({ arm: { exp: "rx1", name: "control" } }) } });
    eq("gate: a record with nothing activated, off the pilot: no mode", [env.UTG.returnMode, env.UTG.returnGate.hasState], [null, false]);
    eq("gate: a record with nothing activated: nothing loaded or written", [env.loads, env.ls.stats.set, env.ss.stats.set, env.rows().length], [[], 0, 0, 0]);
    settle("gate inactive record", env);
  }
  {
    const env = await boot({ path: NOT_PILOT, ls: { utg_return: stateJSON({ push: { on: true, topics: ["updates"], since: TODAY, sid: SID, h: 1 } }) } });
    eq("gate: notifications on are something to measure", [env.UTG.returnMode, env.UTG.returnGate.hasState], ["measure", true]);
    settle("gate push on", env);
  }
  {
    // A return this tab already counted (a follow return stores no act key)
    // keeps its first qualifying action measurable on a page off the pilot.
    const env = await boot({ path: NOT_PILOT, ls: { utg_return: stateJSON() }, ss: { utg_return_s: JSON.stringify({ att: 1, via: "follow", detail: "inferred" }) } });
    eq("gate: a session already counted as a return", env.UTG.returnMode, "measure");
    env.dispatch("utg:action", { action: "copy", method: "button" });
    eq("gate: its first qualifying action is recorded", rowsOf(env, "return_action"), [["follow", "copy", "rx1:inline", "en"]]);
    settle("gate counted session", env);
  }
  {
    const env = await boot({ path: NOT_PILOT, ls: { utg_return: "{not json" }, ss: { utg_return_s: "{nor this" } });
    eq("gate: a corrupt record and session count as none", [env.UTG.returnMode, env.loads], [null, []]);
    settle("gate corrupt", env);
  }
  {
    const env = await boot({ path: PILOT, test: { config: JSON.parse("{\"enabled\": true, \"__proto__\": {\"polluted\": 1}}"), now: TODAY } });
    eq("test hook: a __proto__ key reaches no prototype", vm.runInContext("({}).polluted", env.ctx), undefined);
    settle("test hook", env);
  }

  // ── full mode on a pilot page: state, arm, exposure, manifest, inline offer ──
  {
    const env = await boot({ path: PILOT, canonical: "https://ultratextgen.com/category/bold-fonts/", test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    const s = env.state();
    check("full: the state is created", !!s && s.v === 1 && /^[a-z0-9]{12}$/.test(s.id));
    eq("full: arm, exposure and visit day", [s.arm, s.exposed, s.days], [{ exp: "rx1", name: "inline" }, { rx1: TODAY }, [TODAY]]);
    eq("full: one exposure row", rowsOf(env, "return_exposure"), [[undefined, "category", "rx1:inline", "en"]]);
    eq("full: the core reports full mode", env.core.mode(), "full");
    const bip = env.calls.indexOf("window.addEventListener:beforeinstallprompt");
    const link = env.calls.indexOf("link:manifest:/manifests/en.webmanifest");
    check("full: the install listener goes in before the manifest link", bip !== -1 && link !== -1 && bip < link, show(env.calls));
    eq("full: one manifest link", env.calls.filter(function (c) { return c.indexOf("link:manifest") === 0; }).length, 1);
    eq("full: one touch icon link", env.calls.filter(function (c) { return c.indexOf("link:apple-touch-icon") === 0; }), ["link:apple-touch-icon:/assets/pwa/apple-touch-icon.png"]);
    check("full: the touch icon goes in beside the manifest link", env.calls.indexOf("link:apple-touch-icon:/assets/pwa/apple-touch-icon.png") === link + 1, show(env.calls));
    check("full: the touch icon is a file in this repository", fs.existsSync(path.join(ROOT, "assets", "pwa", "apple-touch-icon.png")));
    eq("full: no UI before the inline wait", env.loads, [CORE_URL]);
    await env.advance(1100);
    eq("full: the UI loads for the inline offer", env.loads, [CORE_URL, UI_URL]);
    eq("full: the bookmark card is mounted inline", mountsOf(env).map(function (m) { return [m.placement, m.mech]; }), [["inline", "bookmark"]]);
    eq("full: the UI was asked for strings in its own language", env.calls.indexOf("hasStrings:bookmark:en") !== -1, true);
    const c = (mountsOf(env)[0] || { ctx: { env: {} } }).ctx;
    eq("full: the card's context", [c.mode, c.placement, c.mechanism, c.arm, c.locale, c.stringsCode, c.url, c.shortcut, c.pageType, c.dir, c.env.browser],
      ["full", "inline", "bookmark", "inline", "en", "en", "https://ultratextgen.com/category/bold-fonts/", "Ctrl + D", "category", "ltr", "chrome"]);
    eq("full: one offer row", rowsOf(env, "return_offer"), [["bookmark", "inline", "rx1:inline", "en"]]);
    eq("full: a second offerShown in the session writes nothing", env.core.offerShown("inline"), false);
    eq("full: still one offer row", env.rows("return_offer").length, 1);
    eq("full: no push file", env.loads.indexOf(PUSH_URL), -1);
    // Copy page link: the one part of a bookmark the site can confirm.
    const copied = [];
    env.UTG.writeClipboard = function (text) { copied.push(text); return Promise.resolve(); };
    const ok = await env.core.copyLink();
    eq("bookmark: Copy page link copies the clean canonical URL", [ok, copied], [true, ["https://ultratextgen.com/category/bold-fonts/"]]);
    eq("bookmark: Copy page link is an engagement", rowsOf(env, "return_engage"), [["bookmark", "accept", "rx1:inline", "en"]]);
    eq("bookmark: confirmed is not the UI's to claim", env.core.activate("bookmark", "confirmed"), false);
    eq("bookmark: self_report is not install's", env.core.activate("install", "self_report"), false);
    eq("bookmark: the bookmark key is recognised on Windows", env.core.isBookmarkShortcut({ ctrlKey: true, key: "d" }), true);
    eq("bookmark: the shortcut is recorded", env.core.activate("bookmark", "shortcut"), true);
    eq("bookmark: only once", env.core.activate("bookmark", "self_report"), false);
    eq("bookmark: one activation row", rowsOf(env, "return_activate"), [["bookmark", "shortcut", "rx1:inline", "en"]]);
    eq("bookmark: stored with how", [env.state().act.bookmark, env.state().actHow.bookmark], [TODAY, "shortcut"]);
    env.fireWindow({ type: "pagehide" });
    eq("bookmark: an answered offer is not recorded as ignored", env.state().dismiss, {});
    const snap = JSON.stringify(env.core.ctx());
    check("full: ctx() holds no query string or endpoint", snap.indexOf("?") === -1 && snap.indexOf("fcm.") === -1);
    settle("full inline", env);
  }

  // ── natural assignment ───────────────────────────────────────────────
  {
    const env = await boot({ path: PILOT, seed: 99 });
    const s = env.state();
    eq("arm: drawn from the id, as assignArm says", (s.arm || {}).name, L.assignArm(s.id, "rx1", env.UTG.returnConfig.experiment.allocation));
    settle("natural arm", env);
  }

  // ── dismiss and ignore ───────────────────────────────────────────────
  {
    const env = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    await env.advance(1100);
    eq("dismiss: accepted", env.core.dismiss("bookmark"), true);
    eq("dismiss: one engage row", rowsOf(env, "return_engage"), [["bookmark", "dismiss", "rx1:inline", "en"]]);
    eq("dismiss: cooldown stored", env.state().dismiss.bookmark, { n: 1, until: "2026-12-22" });
    eq("dismiss: every offer is quiet until the same date", env.state().quiet, "2026-12-22");
    env.fireWindow({ type: "pagehide" });
    eq("dismiss: pagehide adds no ignore", env.state().dismiss.bookmark, { n: 1, until: "2026-12-22" });
    settle("dismiss", env);
  }
  {
    const env = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    await env.advance(1100);
    env.fireWindow({ type: "pagehide" });
    eq("ignore: shown, unanswered, then pagehide: a short cooldown", env.state().dismiss.bookmark, { n: 0, until: "2026-12-11" });
    eq("ignore: no row", env.rows("return_engage").length, 0);
    eq("ignore: no quiet date", env.state().quiet, "");
    settle("ignore", env);
  }
  {
    const env = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    await env.advance(1100);
    eq("ignored(): the auto-hide is recorded", env.core.ignored("bookmark"), true);
    env.fireWindow({ type: "pagehide" });
    eq("ignored(): once, not twice", env.state().dismiss.bookmark, { n: 0, until: "2026-12-11" });
    settle("ignored", env);
  }
  {
    // "Not now" on one card: no other card on the next page, that day or the
    // next, until the quiet date passes.
    const bip = function () { return { type: "beforeinstallprompt", preventDefault: function () {}, prompt: function () {}, userChoice: Promise.resolve({ outcome: "dismissed" }) }; };
    const p1 = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    p1.fireWindow(bip());
    await p1.advance(1100);
    eq("quiet: page 1 offers install", mountsOf(p1).map(function (m) { return m.mech; }), ["install"]);
    eq("quiet: Not now", p1.core.dismiss("install"), true);
    const p2 = await boot({ path: "/library/music-symbols/", ls: Object.fromEntries(p1.ls.data), ss: Object.fromEntries(p1.ss.data), test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    p2.fireWindow(bip());
    await p2.advance(5000);
    eq("quiet: page 2 in the same session shows no card of any kind", [p2.loads, p2.core.select(), p2.rows("return_offer").length], [[CORE_URL], null, 0]);
    const d2 = await boot({ path: PILOT, ls: Object.fromEntries(p1.ls.data), test: { config: cfgWith(), now: "2026-12-09", arm: "inline" } });
    await d2.advance(5000);
    eq("quiet: nor the next day", [d2.loads, d2.rows("return_offer").length], [[CORE_URL], 0]);
    const after = await boot({ path: PILOT, ls: Object.fromEntries(p1.ls.data), test: { config: cfgWith(), now: "2026-12-22", arm: "inline" } });
    await after.advance(1100);
    eq("quiet: once the quiet date passes, the next mechanism may show", mountsOf(after).map(function (m) { return m.mech; }), ["bookmark"]);
    [p1, p2, d2, after].forEach(function (e, i) { settle("quiet " + i, e); });
  }
  {
    const p1 = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    p1.dispatch("utg:action", { action: "copy", method: "button" });
    await p1.advance(9000);
    eq("quiet, post_success: the sheet", mountsOf(p1).map(function (m) { return m.mech; }), ["bookmark"]);
    p1.core.dismiss("bookmark");
    const d2 = await boot({ path: PILOT, ls: Object.fromEntries(p1.ls.data), test: { config: cfgWith(), now: "2026-12-09", arm: "post_success" } });
    d2.fireWindow({ type: "beforeinstallprompt", preventDefault: function () {}, prompt: function () {}, userChoice: Promise.resolve({ outcome: "dismissed" }) });
    d2.dispatch("utg:action", { action: "copy", method: "button" });
    await d2.advance(20000);
    eq("quiet, post_success: the next day's copy brings no other sheet", [d2.loads, d2.rows("return_offer").length], [[CORE_URL], 0]);
    settle("quiet post_success", p1);
    settle("quiet post_success next day", d2);
  }
  {
    // A card shown and left (pagehide: ignored, no quiet date) lets another
    // mechanism show on the next page of the session, with its own offer row.
    const p1 = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    await p1.advance(1100);
    p1.fireWindow({ type: "pagehide" });
    const p2 = await boot({ path: "/library/music-symbols/", ls: Object.fromEntries(p1.ls.data), ss: Object.fromEntries(p1.ss.data), test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    p2.fireWindow({ type: "beforeinstallprompt", preventDefault: function () {}, prompt: function () {}, userChoice: Promise.resolve({ outcome: "accepted" }) });
    await p2.advance(1100);
    eq("offer rows: page 2 shows install", mountsOf(p2).map(function (m) { return m.mech; }), ["install"]);
    eq("offer rows: the second mechanism has its own offer row", rowsOf(p2, "return_offer"), [["install", "inline", "rx1:inline", "en"]]);
    eq("offer rows: the session lists both", p2.session().offered, ["bookmark", "install"]);
    eq("offer rows: still once per mechanism", p2.core.offerShown("inline"), false);
    settle("offer rows page 1", p1);
    settle("offer rows page 2", p2);
  }

  // ── the UI's strings and the UI file itself ──────────────────────────
  {
    const env = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "inline" }, uiStrings: function () { return false; } });
    await env.advance(1100);
    eq("strings: the UI is loaded to answer for its strings", env.loads.indexOf(UI_URL) !== -1, true);
    eq("strings: with none for this language nothing is mounted", mountsOf(env).length, 0);
    eq("strings: and select() agrees", env.core.select(), null);
    eq("strings: no offer row", env.rows("return_offer").length, 0);
    settle("no strings", env);
  }
  {
    const env = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "inline" }, uiFails: true });
    await env.advance(1100);
    eq("UI missing: tried once", env.loads.filter(function (s) { return s === UI_URL; }).length, 1);
    eq("UI missing: counts as no strings", env.core.select(), null);
    eq("UI missing: no offer row", env.rows("return_offer").length, 0);
    settle("UI missing", env);
  }
  {
    const env = await boot({ path: PILOT, ua: UAS.firefoxAndroid, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    await env.advance(5000);
    eq("no mechanism: the UI is never loaded", env.loads, [CORE_URL]);
    eq("no mechanism: exposure only", env.rows().map(function (r) { return r.event; }), ["return_exposure"]);
    settle("no mechanism", env);
  }
  {
    const env = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "inline" }, uiMountNull: true });
    await env.advance(1100);
    eq("no safe place: mount() returned null, so no offer row", env.rows("return_offer").length, 0);
    eq("no safe place: no other mechanism to try, so one mount", mountsOf(env).map(function (m) { return m.mech; }), ["bookmark"]);
    settle("no safe place", env);
  }
  {
    // The UI refuses the follow card on this page (it has no honest sentence
    // for it here): the next mechanism in line gets one try, with an offer
    // row of its own, and follow is not chosen again on this page view.
    const followCfg = cfgWith({ toolbar: { enabled: true }, mechanisms: { order: ["follow", "bookmark"], enabled: { follow: true, bookmark: true } } });
    const env = await boot({ path: PILOT_COLLECTION, collection: true, UTG: { saved: makeStore() }, uiRefuse: function (p, m) { return m === "follow"; },
      test: { config: followCfg, now: TODAY, arm: "inline" } });
    eq("refused: follow is the first choice", env.core.select(), "follow");
    await env.advance(1100);
    eq("refused: one more choice after the refusal, and it mounts", mountsOf(env).map(function (m) { return [m.placement, m.mech]; }), [["inline", "follow"], ["inline", "bookmark"]]);
    eq("refused: an offer row only for the card on screen", rowsOf(env, "return_offer"), [["bookmark", "inline", "rx1:inline", "en"]]);
    eq("refused: follow is not chosen again on this page view", env.core.select(), "bookmark");
    eq("refused: the UI file loaded once", env.loads.filter(function (s) { return s === UI_URL; }).length, 1);
    settle("refused follow", env);
  }
  {
    // The same refusal, given as a throw from mount(): a throw is a refusal,
    // so the next mechanism in line gets its one try.
    const followCfg = cfgWith({ toolbar: { enabled: true }, mechanisms: { order: ["follow", "bookmark"], enabled: { follow: true, bookmark: true } } });
    const env = await boot({ path: PILOT_COLLECTION, collection: true, UTG: { saved: makeStore() }, uiThrow: function (p, m) { return m === "follow"; },
      test: { config: followCfg, now: TODAY, arm: "inline" } });
    await env.advance(1100);
    eq("refused by a throw: the next mechanism mounts, with the only offer row",
      [mountsOf(env).map(function (m) { return [m.placement, m.mech]; }), rowsOf(env, "return_offer")],
      [[["inline", "follow"], ["inline", "bookmark"]], [["bookmark", "inline", "rx1:inline", "en"]]]);
    eq("refused by a throw: follow is not chosen again on this page view", env.core.select(), "bookmark");
    settle("refused by a throw", env);
  }
  {
    // A UI that refuses every card (no safe place on this page), with three
    // mechanisms open (install, follow, bookmark): exactly one more mount
    // after the refusal, then nothing, and no offer row. The one never
    // tried stays open for a later offer on this page view.
    const env = await boot({ path: PILOT_COLLECTION, collection: true, UTG: { saved: makeStore() }, uiMountNull: true,
      test: { config: cfgWith({ toolbar: { enabled: true }, mechanisms: { enabled: { follow: true } } }), now: TODAY, arm: "inline" } });
    env.fireWindow({ type: "beforeinstallprompt", preventDefault: function () {}, prompt: function () {}, userChoice: Promise.resolve({ outcome: "dismissed" }) });
    await env.advance(5000);
    eq("refused everywhere: exactly one more mount after the refusal", mountsOf(env).map(function (m) { return m.mech; }), ["install", "follow"]);
    eq("refused everywhere: no offer row", env.rows("return_offer").length, 0);
    eq("refused everywhere: the refused two are not chosen again, the untried one is", env.core.select(), "bookmark");
    settle("refused everywhere", env);
  }
  {
    // A UI that put a card on screen and still answered with no handle: no
    // second card on this page view (one card per page view).
    const env = await boot({ path: PILOT, uiShowThenNull: true, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    env.fireWindow({ type: "beforeinstallprompt", preventDefault: function () {}, prompt: function () {}, userChoice: Promise.resolve({ outcome: "dismissed" }) });
    await env.advance(5000);
    eq("shown, then refused: no second card", [mountsOf(env).map(function (m) { return m.mech; }), rowsOf(env, "return_offer")],
      [["install"], [["install", "inline", "rx1:inline", "en"]]]);
    settle("shown then refused", env);
  }

  // ── control arm ──────────────────────────────────────────────────────
  {
    const env = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "control" } });
    env.dispatch("utg:action", { action: "copy", method: "button" });
    await env.advance(60000);
    eq("control: one exposure row and nothing else", rowsOf(env, ""), [[undefined, "category", "rx1:control", "en"]]);
    eq("control: no UI", env.loads, [CORE_URL]);
    eq("control: the manifest still goes in (all arms alike)", env.calls.filter(function (c) { return c.indexOf("link:manifest") === 0; }).length, 1);
    settle("control", env);
  }

  // ── exposure once per experiment ─────────────────────────────────────
  {
    const a = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "control" } });
    const b = await boot({ path: "/library/music-symbols/", ls: Object.fromEntries(a.ls.data), test: { config: cfgWith(), now: TODAY } });
    const c = await boot({ path: PILOT, ls: Object.fromEntries(b.ls.data), test: { config: cfgWith(), now: "2026-12-09" } });
    eq("exposure: once per experiment, across page views and sessions",
      [a.rows("return_exposure").length, b.rows("return_exposure").length, c.rows("return_exposure").length], [1, 0, 0]);
    eq("exposure: the arm sticks", [b.state().arm, c.state().arm], [{ exp: "rx1", name: "control" }, { exp: "rx1", name: "control" }]);
    eq("exposure: visit days add up", c.state().days, [TODAY, "2026-12-09"]);
    const d = await boot({ path: PILOT, ls: Object.fromEntries(c.ls.data), test: { config: cfgWith({ experiment: { id: "rx2" } }), now: "2026-12-10" } });
    const label = d.rows("return_exposure").map(function (r) { return r.return_arm; });
    check("exposure: a new experiment exposes again under its own label", label.length === 1 && /^rx2:(control|post_success|inline)$/.test(label[0]), show(label));
    eq("exposure: the new arm is the new experiment's draw", d.state().arm.name, L.assignArm(d.state().id, "rx2", [["control", 34], ["post_success", 33], ["inline", 33]]));
    eq("exposure: both experiments remembered", Object.keys(d.state().exposed).sort(), ["rx1", "rx2"]);
    [a, b, c, d].forEach(function (e, i) { settle("exposure " + i, e); });
  }

  // ── storage that refuses ─────────────────────────────────────────────
  {
    const env = await boot({ path: PILOT, lsGetterThrows: true });
    eq("storage refused: no mode, no core", [env.UTG.returnMode, env.loads], [null, []]);
    eq("storage refused: no rows", env.rows().length, 0);
    settle("storage refused at the gate", env);
  }
  {
    const env = await boot({ path: PILOT, lsThrowAfter: 1 });
    eq("storage refused in the core: core loaded", env.loads, [CORE_URL]);
    eq("storage refused in the core: not running", env.core.mode(), null);
    eq("storage refused in the core: no rows", env.rows().length, 0);
    eq("storage refused in the core: track() does nothing", env.core.track("return_offer", "bookmark", "inline"), false);
    settle("storage refused in the core", env);
  }
  {
    const env = await boot({ path: PILOT, lsSetThrows: true, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    await env.advance(2000);
    eq("storage full: nothing runs", [env.core.mode(), env.rows().length, env.loads], [null, 0, [CORE_URL]]);
    settle("storage full", env);
  }
  {
    const env = await boot({ path: PILOT, ssGetThrows: true });
    eq("session storage refused: no mode", [env.UTG.returnMode, env.loads], [null, []]);
    settle("session storage refused", env);
  }
  {
    const env = await boot({ path: PILOT, ls: { utg_return: "{not json" }, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    check("corrupt state: started over", env.state() && env.state().id !== "abcdefghijkl" && env.state().v === 1);
    eq("corrupt state: exposed again", env.rows("return_exposure").length, 1);
    settle("corrupt state", env);
  }
  {
    const env = await boot({ path: PILOT, ls: { utg_return: JSON.stringify({ v: 9, id: "abcdefghijkl" }) }, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    eq("unknown version: started over", env.state().v, 1);
    settle("unknown version", env);
  }

  // ── measure mode ─────────────────────────────────────────────────────
  {
    const stored = stateJSON({ act: { bookmark: "2026-12-01" }, actHow: { bookmark: "self_report" } });
    const env = await boot({ path: NOT_PILOT, ls: { utg_return: stored } });
    eq("measure: stored state on a non-pilot page", [env.UTG.returnMode, env.core.mode()], ["measure", "measure"]);
    eq("measure: a bookmark return", rowsOf(env, "return_visit"), [["bookmark", "inferred", "rx1:inline", "en"]]);
    env.dispatch("utg:action", { action: "copy", method: "manual" });
    env.dispatch("utg:action", { action: "copy", method: "button" });
    env.dispatch("utg:action", { action: "share", method: "native_share", intent: false });
    eq("measure: the first qualifying action, once", rowsOf(env, "return_action"), [["bookmark", "copy", "rx1:inline", "en"]]);
    await env.advance(60000);
    eq("measure: no UI, no push file", env.loads, [CORE_URL]);
    eq("measure: no manifest", env.calls.filter(function (c) { return c.indexOf("link:") === 0; }), []);
    eq("measure: no exposure", env.rows("return_exposure").length, 0);
    eq("measure: the stored record only gains the day", env.state().days, ["2026-12-01", TODAY]);
    eq("measure: recent pages are a pilot-page record", env.state().recent, []);
    const again = await boot({ path: "/zz-another/", ls: Object.fromEntries(env.ls.data), ss: Object.fromEntries(env.ss.data) });
    again.dispatch("utg:action", { action: "download", surface: "x", format: "png" });
    eq("measure: return_visit and return_action are once per session", [again.rows("return_visit").length, again.rows("return_action").length], [0, 0]);
    const next = await boot({ path: "/zz-another/", ls: Object.fromEntries(env.ls.data) });
    eq("measure: a new session is a new return", rowsOf(next, "return_visit"), [["bookmark", "inferred", "rx1:inline", "en"]]);
    settle("measure", env);
    settle("measure again", again);
    settle("measure next", next);
  }
  {
    // Changed: a notification tag with no record behind it is no push return
    // (attributeVisit needs the record's act.push), so no row could come of
    // it and nothing loads. A notification only reaches a visitor whose
    // record shows push on, and that record opens measure mode itself.
    const env = await boot({ path: NOT_PILOT, search: "?utm_source=web_push&utm_medium=notification&utm_campaign=cmp_abcdefghij" });
    eq("notification tag, no record: nothing runs", [env.UTG.returnMode, env.loads, env.ls.stats.set, env.ss.stats.set, env.rows().length], [null, [], 0, 0, 0]);
    settle("notification tag, no record", env);
  }
  {
    const api = makePushApi({ permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES } });
    const stored = stateJSON({ act: { push: "2026-12-01" }, actHow: { push: "confirmed" }, push: { on: true, topics: ["updates"], since: "2026-12-01", sid: SID, h: L.fnv1a(EP_OLD) } });
    const env = await boot({ path: NOT_PILOT, ua: UAS.chromeAndroid, push: api, ls: { utg_return: stored }, search: "?utm_source=web_push&utm_medium=notification&utm_campaign=cmp_abcdefghij" });
    eq("measure from a notification: mode", env.UTG.returnMode, "measure");
    eq("measure from a notification: confirmed push visit", rowsOf(env, "return_visit"), [["push", "confirmed", "rx1:inline", "en"]]);
    env.dispatch("utg:savedchange", { op: "save", itemType: "symbol", count: 1 });
    eq("measure from a notification: a save counts", rowsOf(env, "return_action"), [["push", "save", "rx1:inline", "en"]]);
    eq("measure from a notification: no UI", env.loads.indexOf(UI_URL), -1);
    settle("measure from a notification", env);
  }
  {
    const env = await boot({ path: NOT_PILOT, ls: { utg_return: stateJSON({ act: { bookmark: "2026-12-01" }, actHow: { bookmark: "self_report" } }) }, search: "?utm_source=web_push&utm_medium=notification" });
    eq("a notification tag without a push record: measured, not a push return", [env.UTG.returnMode, env.rows("return_visit").length], ["measure", 0]);
    settle("notification tag without push", env);
  }
  {
    // iOS: push works only in the Home Screen app, so a notification click
    // opens a standalone window. It is still a push return, not pwa.
    const stored = stateJSON({ arm: null, act: { install: "2026-12-01", push: "2026-12-02" }, actHow: { install: "confirmed", push: "confirmed" },
      push: { on: true, topics: ["updates"], since: "2026-12-02", sid: SID, h: 1 } });
    const env = await boot({ path: NOT_PILOT, standalone: true, iosStandalone: true, ua: UAS.iphone17, touch: 5, ls: { utg_return: stored }, search: "?utm_source=web_push&utm_medium=notification" });
    eq("notification click into the iOS app: a push return", rowsOf(env, "return_visit"), [["push", "confirmed", undefined, "en"]]);
    env.dispatch("utg:action", { action: "copy", method: "button" });
    eq("notification click into the iOS app: its action is push's", rowsOf(env, "return_action"), [["push", "copy", undefined, "en"]]);
    eq("notification click into the iOS app: no second install", env.rows("return_activate").length, 0);
    settle("notification into the app", env);
  }
  {
    // The manifest opens the locale homepage, which is not a pilot page, and
    // an iOS or Mac web app starts with storage of its own: the first launch
    // must still count once, so it is the one place a record is created
    // outside a pilot page. No arm, no exposure, no offer.
    const env = await boot({ path: NOT_PILOT, standalone: true, ua: UAS.chromeAndroid });
    eq("measure standalone: mode", env.UTG.returnMode, "measure");
    eq("measure standalone: a confirmed app visit", rowsOf(env, "return_visit"), [["pwa", "confirmed", undefined, "en"]]);
    eq("measure standalone: the first launch is a confirmed install, no arm", rowsOf(env, "return_activate"), [["install", "confirmed", undefined, "en"]]);
    eq("measure standalone: one record keeps it once, with no arm", [env.ls.data.has("utg_return"), env.state().arm, env.state().act.install, env.state().actHow.install], [true, null, TODAY, "confirmed"]);
    eq("measure standalone: never an exposure", env.rows("return_exposure").length, 0);
    await env.advance(5000);
    eq("measure standalone: no UI", env.loads, [CORE_URL]);
    const later = await boot({ path: NOT_PILOT, standalone: true, ua: UAS.chromeAndroid, ls: Object.fromEntries(env.ls.data), test: { config: cfgWith(), now: "2026-12-09" } });
    eq("measure standalone, second launch: no second activation", later.rows("return_activate").length, 0);
    eq("measure standalone, second launch: still a visit", rowsOf(later, "return_visit"), [["pwa", "confirmed", undefined, "en"]]);
    settle("measure standalone", env);
    settle("measure standalone later", later);
  }
  {
    // A visit that is not an app launch never creates a record off the pilot.
    const env = await boot({ path: NOT_PILOT, ua: UAS.chromeAndroid, search: "?utm_source=pwa&utm_medium=app" });
    eq("not standalone off the pilot: no record, no activation", [env.ls.data.has("utg_return"), env.rows("return_activate").length], [false, 0]);
    settle("not standalone off the pilot", env);
  }
  {
    const env = await boot({ path: PILOT, ua: UAS.instagram, touch: 5 });
    eq("in-app on a pilot page: measured only", env.core.mode(), "measure");
    eq("in-app: nothing stored, nothing shown", [env.ls.data.has("utg_return"), env.ss.stats.set, env.rows().length, env.loads], [false, 0, 0, [CORE_URL]]);
    settle("in-app", env);
  }
  {
    const env = await boot({ path: PILOT, test: { config: cfgWith({ locales: ["ko"] }), now: TODAY, arm: "inline" } });
    eq("locale outside the pilot: measured only", [env.core.mode(), env.ls.data.has("utg_return"), env.rows().length], ["measure", false, 0]);
    settle("locale outside the pilot", env);
  }

  // ── standalone launches and install ──────────────────────────────────
  {
    const stored = stateJSON({ arm: { exp: "rx1", name: "inline" } });
    const env = await boot({ path: PILOT, standalone: true, ua: UAS.chromeAndroid, ls: { utg_return: stored } });
    eq("first standalone launch: install confirmed, once", rowsOf(env, "return_activate"), [["install", "confirmed", "rx1:inline", "en"]]);
    eq("first standalone launch: a pwa visit", rowsOf(env, "return_visit"), [["pwa", "confirmed", "rx1:inline", "en"]]);
    eq("first standalone launch: stored", [env.state().act.install, env.state().actHow.install], [TODAY, "confirmed"]);
    eq("standalone: no manifest link", env.calls.filter(function (c) { return c.indexOf("link:") === 0; }), []);
    await env.advance(5000);
    eq("standalone: nothing to offer inside the app, so no UI", env.loads, [CORE_URL]);
    const later = await boot({ path: PILOT, standalone: true, ua: UAS.chromeAndroid, ls: Object.fromEntries(env.ls.data), test: { config: cfgWith(), now: "2026-12-09" } });
    eq("second launch: no second activation", later.rows("return_activate").length, 0);
    eq("second launch: still a visit", later.rows("return_visit").length, 1);
    settle("standalone android", env);
    settle("standalone android later", later);
  }
  {
    const env = await boot({ path: "/es/", lang: "es", standalone: true, iosStandalone: true, ua: UAS.iphone26, touch: 5 });
    eq("iOS Home Screen app, first launch on a pilot page: install_ios confirmed, no arm", rowsOf(env, "return_activate"), [["install_ios", "confirmed", undefined, "es"]]);
    eq("iOS Home Screen app: the visit carries no arm either", rowsOf(env, "return_visit"), [["pwa", "confirmed", undefined, "es"]]);
    eq("iOS Home Screen app: never draws a new arm", [env.state().arm, env.rows("return_exposure").length], [null, 0]);
    await env.advance(5000);
    eq("iOS Home Screen app: no offer, no UI", env.loads, [CORE_URL]);
    settle("standalone iOS", env);
  }
  {
    const env = await boot({ path: PILOT, standalone: true, ua: UAS.safariMac17 });
    eq("Mac Safari web app, first launch: install_mac confirmed, no arm", rowsOf(env, "return_activate"), [["install_mac", "confirmed", undefined, "en"]]);
    settle("standalone mac", env);
  }
  {
    const env = await boot({ path: "/ko/chwisoseon-tekseuteu/", lang: "ko", hreflangEn: "https://ultratextgen.com/category/strikethrough-text/", test: { config: cfgWith(), now: TODAY, arm: "control" } });
    eq("native slug: the page type comes from the English alternate", rowsOf(env, "return_exposure"), [[undefined, "category", "rx1:control", "ko"]]);
    eq("native slug: the manifest is the page's own language", env.calls.filter(function (c) { return c.indexOf("link:manifest") === 0; }), ["link:manifest:/manifests/ko.webmanifest"]);
    eq("native slug: the follow topic is the page's own path", env.core.ctx().topicId, "c:ko/chwisoseon-tekseuteu");
    settle("native slug", env);
  }
  {
    const env = await boot({ path: PILOT, ls: { utg_return: stateJSON() }, test: { config: cfgWith({ toolbar: { enabled: true } }), now: TODAY, arm: "inline" } });
    await env.advance(1100);
    eq("toolbar: a returning visitor in the inline arm gets the toolbar", rowsOf(env, "return_offer"), [["bookmark", "toolbar", "rx1:inline", "en"]]);
    settle("toolbar", env);
  }
  {
    const ad = { rect: { left: 0, top: 700, right: 400, bottom: 800, width: 400, height: 100 }, getBoundingClientRect: function () { return this.rect; } };
    const env = await boot({ path: PILOT, ads: [ad], dialogOpen: true, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    await env.advance(1100);
    eq("ad guard: a rect over the ad overlaps it", env.core.overlapsAd({ left: 10, top: 760, right: 300, bottom: 900 }), true);
    eq("ad guard: 12px of clearance is required", env.core.overlapsAd({ left: 10, top: 600, right: 300, bottom: 690 }), true);
    eq("ad guard: clear of the ad", env.core.overlapsAd({ left: 10, top: 100, right: 300, bottom: 200 }), false);
    eq("ad guard: the ad rects", env.core.adRects(), [{ left: 0, top: 700, right: 400, bottom: 800 }]);
    eq("suppression: an open dialog suppresses", env.core.isSuppressed(), true);
    eq("engage: open is an engagement", env.core.engage("bookmark", "open"), true);
    eq("engage: unknown detail is refused", env.core.engage("bookmark", "clicked"), false);
    eq("engage: a dismissal routes to dismiss()", env.core.engage("bookmark", "dismiss"), true);
    eq("engage: rows", rowsOf(env, "return_engage"), [["bookmark", "open", "rx1:inline", "en"], ["bookmark", "dismiss", "rx1:inline", "en"]]);
    eq("engage: the dismissal is stored", env.state().dismiss.bookmark, { n: 1, until: "2026-12-22" });
    eq("track: an unknown event writes nothing", [env.core.track("return_bogus", "bookmark", "open"), env.rows("return_bogus").length], [false, 0]);
    settle("engage and ad guard", env);
  }
  {
    // The public track() takes the rows a UI produces, through the method
    // that owns their state, and refuses the rows only the core observes.
    const env = await boot({ path: PILOT, uiAutoShow: false, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    await env.advance(1100);
    eq("public track: the card is mounted, not yet shown", [mountsOf(env).length, env.rows("return_offer").length], [1, 0]);
    const before = env.rows().length;
    eq("public track: core-owned rows are refused", ["return_exposure", "return_visit", "return_action", "return_unsubscribe"].map(function (e) { return env.core.track(e, "bookmark", "copy"); }), [false, false, false, false]);
    eq("public track: a refusal writes nothing", env.rows().length, before);
    eq("public track: an offer row for another mechanism is refused", env.core.track("return_offer", "install", "inline"), false);
    eq("public track: the offer row goes through offerShown", env.core.track("return_offer", "bookmark", "inline"), true);
    eq("public track: the offer row is once per session for its mechanism", env.core.track("return_offer", "bookmark", "inline"), false);
    eq("public track: one offer row", rowsOf(env, "return_offer"), [["bookmark", "inline", "rx1:inline", "en"]]);
    eq("public track: a confirmed activation is refused", env.core.track("return_activate", "bookmark", "confirmed"), false);
    eq("public track: self_report goes through activate()", env.core.track("return_activate", "bookmark", "self_report"), true);
    eq("public track: one activation per mechanism", env.core.track("return_activate", "bookmark", "shortcut"), false);
    eq("public track: the activation is stored", [env.state().act.bookmark, env.state().actHow.bookmark], [TODAY, "self_report"]);
    eq("public track: one activation row", rowsOf(env, "return_activate"), [["bookmark", "self_report", "rx1:inline", "en"]]);
    eq("public track: a dismissal goes through dismiss()", env.core.track("return_engage", "bookmark", "dismiss"), true);
    eq("public track: the dismissal is stored", env.state().dismiss.bookmark, { n: 1, until: "2026-12-22" });
    eq("public track: an unknown engagement is refused", env.core.track("return_engage", "bookmark", "clicked"), false);
    eq("public track: exposure rows stay one", env.rows("return_exposure").length, 1);
    settle("public track", env);
  }
  {
    const env = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    const log = [];
    const ev = {
      type: "beforeinstallprompt",
      preventDefault: function () { log.push("preventDefault"); },
      prompt: function () { log.push("prompt"); return Promise.resolve(); },
      userChoice: Promise.resolve({ outcome: "accepted", platform: "web" })
    };
    env.fireWindow(ev);
    eq("install: the browser's mini-infobar is held back", log, ["preventDefault"]);
    await env.advance(1100);
    eq("install: the captured prompt makes install the offer", mountsOf(env).map(function (m) { return m.mech; }), ["install"]);
    const p = env.core.installPrompt();
    eq("install: prompt() runs inside the click", log, ["preventDefault", "prompt"]);
    eq("install: accepted", await p, "accepted");
    eq("install: accept is an engagement, not yet an activation", [rowsOf(env, "return_engage"), env.rows("return_activate").length],
      [[["install", "accept", "rx1:inline", "en"]], 0]);
    env.fireWindow({ type: "appinstalled" });
    env.fireWindow({ type: "appinstalled" });
    eq("install: appinstalled is the activation, once", rowsOf(env, "return_activate"), [["install", "confirmed", "rx1:inline", "en"]]);
    eq("install: a prompt is used once", await env.core.installPrompt(), "unavailable");
    settle("install accepted", env);
  }
  {
    const env = await boot({ path: PILOT, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    env.fireWindow({ type: "beforeinstallprompt", preventDefault: function () {}, prompt: function () {}, userChoice: Promise.resolve({ outcome: "dismissed" }) });
    await env.advance(1100);
    eq("install dismissed: result", await env.core.installPrompt(), "dismissed");
    eq("install dismissed: engagement row", rowsOf(env, "return_engage"), [["install", "prompt_dismissed", "rx1:inline", "en"]]);
    eq("install dismissed: counts as a dismissal", env.state().dismiss.install, { n: 1, until: "2026-12-22" });
    settle("install dismissed", env);
  }

  // ── post-success ─────────────────────────────────────────────────────
  {
    const t = Date.now();
    const UTG = { returnBuffer: [{ type: "action", d: { action: "copy", method: "manual" }, t: t }, { type: "action", d: { action: "copy", method: "button" }, t: t }] };
    const env = await boot({ path: PILOT, UTG: UTG, h1: "Bold Fonts", test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    eq("post-success: the buffer is drained", env.UTG.returnBuffer.length, 0);
    eq("post-success: the copy is remembered as a recent page", env.state().recent, [{ p: PILOT, n: "Bold Fonts", t: TODAY }]);
    await env.advance(7900);
    eq("post-success: nothing before the dwell time", env.loads, [CORE_URL]);
    await env.advance(200);
    eq("post-success: the sheet after the dwell time", mountsOf(env).map(function (m) { return [m.placement, m.mech]; }), [["post_success", "bookmark"]]);
    eq("post-success: one offer row", rowsOf(env, "return_offer"), [["bookmark", "post_success", "rx1:post_success", "en"]]);
    eq("post-success: the session remembers the offer", [env.session().offerShown, env.session().offered], [1, ["bookmark"]]);
    const same = await boot({ path: "/library/music-symbols/", ls: Object.fromEntries(env.ls.data), ss: Object.fromEntries(env.ss.data), test: { config: cfgWith(), now: TODAY } });
    same.dispatch("utg:action", { action: "copy", method: "button" });
    await same.advance(20000);
    eq("post-success: once per session", same.loads, [CORE_URL]);
    settle("post-success", env);
    settle("post-success same session", same);
  }

  // A copy on an address that carries typed text keeps the page, never the
  // text: the recent list holds the path alone.
  {
    const UTG = { returnBuffer: [{ type: "action", d: { action: "copy", method: "button" }, t: Date.now() }] };
    const env = await boot({ path: PILOT, search: "?text=Maya", UTG: UTG, h1: "Bold Fonts", test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    eq("recent: a copy on an address with typed text keeps the path alone", env.state().recent, [{ p: PILOT, n: "Bold Fonts", t: TODAY }]);
    check("recent: no stored value holds the typed text", JSON.stringify(env.state()).indexOf("Maya") === -1);
    settle("recent with typed text in the address", env);
  }
  {
    const env = await boot({ path: PILOT, bodyClasses: ["is-printing"], test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    env.dispatch("utg:action", { action: "print", surface: "printable", intent: true });
    await env.advance(20000);
    eq("post-success: a print dialog is intent, not success", env.loads, [CORE_URL]);
    env.dispatch("utg:action", { action: "download", surface: "printable", format: "pdf" });
    await env.advance(20000);
    eq("post-success: suppressed while printing", env.loads, [CORE_URL]);
    env.body.classList.remove("is-printing");
    env.dispatch("utg:savedchange", { op: "save", itemType: "style", count: 2 });
    await env.advance(10000);
    eq("post-success: the next action tries again", mountsOf(env).map(function (m) { return m.placement; }), ["post_success"]);
    settle("post-success suppressed", env);
  }
  {
    // Funding Choices draws its consent and ad-block messages as div modals
    // at the top of the stack, not as <dialog>.
    const modals = [modalEl(".fc-consent-root")];
    const env = await boot({ path: PILOT, modals: modals, test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    eq("modal: a consent message suppresses", env.core.isSuppressed(), true);
    env.dispatch("utg:action", { action: "copy", method: "button" });
    await env.advance(20000);
    eq("modal: no sheet and no offer row under it", [env.loads, env.rows("return_offer").length], [[CORE_URL], 0]);
    modals.length = 0;
    eq("modal: answered, the page is calm again", env.core.isSuppressed(), false);
    env.dispatch("utg:action", { action: "copy", method: "button" });
    await env.advance(5000);
    eq("modal: the next action shows the sheet", rowsOf(env, "return_offer"), [["bookmark", "post_success", "rx1:post_success", "en"]]);
    settle("modal consent", env);
  }
  {
    const cases = [
      ["the ad-block recovery message", modalEl(".fc-ab-root"), true],
      ["any aria-modal dialog", modalEl("[role=\"dialog\"][aria-modal=\"true\"]"), true],
      ["an alert dialog", modalEl("[role=\"alertdialog\"]"), true],
      ["a vendor root left sized but hidden", modalEl(".fc-consent-root", { computed: { visibility: "hidden", display: "block" } }), false],
      ["a vendor root set to display:none", modalEl(".fc-consent-root", { computed: { visibility: "visible", display: "none" } }), false],
      ["a vendor root with no box", modalEl(".fc-consent-root", { rect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } }), false],
      ["a dialog inside the return card itself", modalEl("[role=\"dialog\"][aria-modal=\"true\"]", { ours: true }), false],
      // A static consent root with no box of its own around its fixed overlay
      // and a dialog without aria-modal: the overlay is what is on screen.
      ["a vendor root with no box around a visible child", modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-dialog-container")] }), true],
      ["the same vendor root, its child hidden", modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-dialog-container", { computed: { visibility: "hidden", display: "block" } })] }), false],
      ["an ad-block root with no box around a visible child", modalEl(".fc-ab-root", { rect: NO_BOX, children: [modalEl(".fc-ab-message")] }), true],
      // An open vendor message is a full overlay or a large dialog. A small
      // widget the vendor keeps after the answer (a floating privacy-settings
      // button), as the root's child or as the root itself, is not: under an
      // eighth of the viewport it holds nothing back.
      ["a vendor root holding only a small widget", modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-floating", { rect: { left: 12, top: 840, right: 192, bottom: 880, width: 180, height: 40 } })] }), false],
      ["a vendor root whose own box is a small widget", modalEl(".fc-consent-root", { rect: boxOf(12, 840, 180, 40) }), false],
      ["an ad-block root holding only a small widget", modalEl(".fc-ab-root", { rect: NO_BOX, children: [modalEl(".fc-ab-floating", { rect: boxOf(12, 840, 180, 40) })] }), false],
      ["a vendor root with no box around a full-viewport overlay", modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-dialog-overlay", { rect: boxOf(0, 0, 1280, 900) })] }), true],
      ["a vendor root keeping its small widget when a message opens over the page", modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-floating", { rect: boxOf(12, 840, 180, 40) }), modalEl(".fc-dialog-overlay", { rect: boxOf(0, 0, 1280, 900) })] }), true],
      ["a vendor child of exactly an eighth of the viewport", modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-dialog", { rect: boxOf(400, 300, 480, 300) })] }), true],
      // A node that names itself a modal is open at any size on screen.
      ["a small aria-modal dialog", modalEl("[role=\"dialog\"][aria-modal=\"true\"]", { rect: boxOf(12, 840, 180, 40) }), true],
      ["a small alert dialog", modalEl("[role=\"alertdialog\"]", { rect: boxOf(12, 840, 180, 40) }), true],
      ["a small vendor root that names itself a modal", modalEl(".fc-consent-root", { also: ["[role=\"dialog\"][aria-modal=\"true\"]"], rect: boxOf(12, 840, 180, 40) }), true],
      ["a vendor root that names itself a modal, with no box, around a full-viewport overlay", modalEl(".fc-consent-root", { also: ["[role=\"dialog\"][aria-modal=\"true\"]"], rect: NO_BOX, children: [modalEl(".fc-dialog-overlay", { rect: boxOf(0, 0, 1280, 900) })] }), true],
      ["an ad-block root that names itself an alert dialog, with no box, around a full-viewport overlay", modalEl(".fc-ab-root", { also: ["[role=\"alertdialog\"]"], rect: NO_BOX, children: [modalEl(".fc-dialog-overlay", { rect: boxOf(0, 0, 1280, 900) })] }), true],
      ["a vendor root that names itself a modal, with no box, holding only a small widget", modalEl(".fc-consent-root", { also: ["[role=\"dialog\"][aria-modal=\"true\"]"], rect: NO_BOX, children: [modalEl(".fc-floating", { rect: boxOf(12, 840, 180, 40) })] }), false],
      ["a vendor root holding a banner across the window, under an eighth of it", modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-banner", { rect: boxOf(0, 800, 1280, 100) })] }), true],
      ["a vendor root holding a bar short of 90% of the width, under an eighth of it", modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-bar", { rect: boxOf(90, 860, 1100, 40) })] }), false],
      // No viewport size to read: any vendor box on screen counts, as before.
      ["a vendor root's small widget, the window reporting a width of 0", modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-floating", { rect: boxOf(12, 840, 180, 40) })] }), true, { innerWidth: 0 }],
      ["a vendor root's small widget, the window reporting no height", modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-floating", { rect: boxOf(12, 840, 180, 40) })] }), true, { innerHeight: undefined }]
    ];
    for (const c of cases) {
      const env = await boot(Object.assign({ path: PILOT, modals: [c[1]], test: { config: cfgWith(), now: TODAY, arm: "control" } }, c[3] || {}));
      eq("modal: " + c[0] + (c[2] ? " suppresses" : " does not suppress"), env.core.isSuppressed(), c[2]);
      settle("modal " + c[0], env);
    }
  }
  {
    // Consent given, Funding Choices may keep a small widget in its root:
    // a copy brings the sheet, with its one offer row, as on any page.
    const widget = modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-floating", { rect: boxOf(12, 840, 180, 40) })] });
    const env = await boot({ path: PILOT, modals: [widget], test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    env.dispatch("utg:action", { action: "copy", method: "button" });
    await env.advance(9000);
    eq("modal: beside a vendor's small widget, a copy shows the sheet", mountsOf(env).map(function (m) { return [m.placement, m.mech]; }), [["post_success", "bookmark"]]);
    eq("modal: and writes its one offer row", rowsOf(env, "return_offer"), [["bookmark", "post_success", "rx1:post_success", "en"]]);
    settle("modal small widget", env);
  }
  {
    // The viewport is read at each check: a 400x300 vendor dialog is under
    // an eighth of a 1280x900 window and over an eighth of a 390x844 one.
    const env = await boot({ path: PILOT, modals: [modalEl(".fc-consent-root", { rect: NO_BOX, children: [modalEl(".fc-dialog", { rect: boxOf(20, 20, 400, 300) })] })],
      test: { config: cfgWith(), now: TODAY, arm: "control" } });
    eq("modal: a 400x300 vendor dialog in a 1280x900 window does not suppress", env.core.isSuppressed(), false);
    env.sandbox.innerWidth = 390;
    env.sandbox.innerHeight = 844;
    eq("modal: the same dialog in a window resized to 390x844 suppresses", env.core.isSuppressed(), true);
    settle("modal viewport read at each check", env);
  }
  {
    // 22 generator pilot pages autofocus their text box. On a phone the page
    // focusing it opens no keyboard, so it must not count as typing: a copy
    // made without touching the box (a Safari tap on Copy leaves focus in
    // it) brings the sheet as on any other page.
    const env = await boot({ path: PILOT, ua: UAS.iphone17, touch: 5, coarse: true, autofocus: true, test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    eq("typing: the autofocused box has focus at load", env.sandbox.document.activeElement === env.field, true);
    eq("typing: autofocus alone does not suppress (touch screen)", env.core.isSuppressed(), false);
    const copyButton = env.makeEl("button");
    env.target("pointerdown", copyButton);
    env.dispatch("utg:action", { action: "copy", method: "button" });
    await env.advance(9000);
    eq("typing: after a copy, the sheet over an untouched autofocused box", mountsOf(env).map(function (m) { return [m.placement, m.mech]; }), [["post_success", "install_ios"]]);
    eq("typing: and its offer row", rowsOf(env, "return_offer"), [["install_ios", "post_success", "rx1:post_success", "en"]]);
    env.target("pointerdown", env.field);
    eq("typing: a press on the box suppresses (the keyboard opens)", env.core.isSuppressed(), true);
    env.target("pointerdown", copyButton);
    eq("typing: a tap elsewhere that leaves focus in the box keeps it", env.core.isSuppressed(), true);
    env.focus(null);
    eq("typing: the box losing focus clears it", env.core.isSuppressed(), false);
    env.focus(env.field);
    eq("typing: focus back in the touched box is typing again", env.core.isSuppressed(), true);
    env.focus(env.makeEl("input", { type: "search" }));
    eq("typing: focus in another field is typing", env.core.isSuppressed(), true);
    env.focus(env.makeEl("button"));
    eq("typing: focus on a button is not typing", env.core.isSuppressed(), false);
    settle("typing autofocus", env);
  }
  {
    // Focus taken from the untouched box and given back (the copy fallback
    // in script.js does this through a scratch textarea, inside the tap,
    // which can open the keyboard): typing from then on, as on any page.
    const env = await boot({ path: PILOT, ua: UAS.iphone17, touch: 5, coarse: true, autofocus: true, test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    env.focus(env.makeEl("textarea", { readonly: "" }));
    env.focus(env.field);
    eq("typing: the box, once focus has left it, is typing when it has focus again", env.core.isSuppressed(), true);
    settle("typing focus moved", env);
  }
  {
    // Text in the box that the page did not ship with: the visitor may have
    // typed it before this file ran (or the page put back a draft or a
    // shared link's text). Typing, as on any page.
    const env = await boot({ path: PILOT, ua: UAS.iphone17, touch: 5, coarse: true, autofocus: true, fieldValue: "Maya", test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    eq("typing: an autofocused box holding text it did not ship with is typing", env.core.isSuppressed(), true);
    settle("typing changed box", env);
  }
  {
    // A focused box without autofocus: the visitor or a script focused it
    // before this file ran. Typing, as on any page.
    const env = await boot({ path: PILOT, ua: UAS.iphone17, touch: 5, coarse: true, autofocus: true, fieldAttrs: { id: "mainInput" }, test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    eq("typing: a focused box the page did not autofocus is typing", env.core.isSuppressed(), true);
    settle("typing plain box", env);
  }
  {
    // The visitor really is typing: no sheet while the box has the keyboard,
    // and the next copy once it lets go shows it.
    const env = await boot({ path: PILOT, ua: UAS.iphone17, touch: 5, coarse: true, autofocus: true, test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    env.target("input", env.field);
    eq("typing: an input event in the box suppresses", env.core.isSuppressed(), true);
    env.dispatch("utg:action", { action: "copy", method: "button" });
    await env.advance(20000);
    eq("typing: no sheet while the visitor types in the box", [env.loads, env.rows("return_offer").length], [[CORE_URL], 0]);
    env.focus(null);
    env.dispatch("utg:action", { action: "copy", method: "button" });
    await env.advance(5000);
    eq("typing: once the box lets go, the next copy shows the sheet", rowsOf(env, "return_offer"), [["install_ios", "post_success", "rx1:post_success", "en"]]);
    settle("typing in the box", env);
  }
  {
    // The box loses focus with no focusout (Safari fires none when a focused
    // element is removed) and another field takes it: the box is still
    // noted as untouched, yet typing in that other field is typing.
    const env = await boot({ path: PILOT, ua: UAS.iphone17, touch: 5, coarse: true, autofocus: true, test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    env.sandbox.document.activeElement = env.makeEl("input", { type: "text" });
    eq("typing: another field focused while the untouched box is still noted is typing", env.core.isSuppressed(), true);
    settle("typing other field, box noted", env);
  }
  {
    // The autofocus watch listens only where a card can show, only while an
    // untouched autofocused box has focus, and only until it is touched.
    const WATCH = ["focusout", "input", "pointerdown"];
    const watchOf = function (e) { return e.docListeners().filter(function (t) { return WATCH.indexOf(t) !== -1; }); };
    const ps = await boot({ path: PILOT, coarse: true, autofocus: true, test: { config: cfgWith(), now: TODAY, arm: "post_success" } });
    const ctl = await boot({ path: PILOT, coarse: true, autofocus: true, test: { config: cfgWith(), now: TODAY, arm: "control" } });
    const msr = await boot({ path: NOT_PILOT, coarse: true, autofocus: true, ls: { utg_return: stateJSON({ act: { bookmark: "2026-12-01" }, actHow: { bookmark: "self_report" } }) } });
    const plain = await boot({ path: PILOT, coarse: true, test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    eq("autofocus watch: three listeners, in an arm that can show a card", watchOf(ps), WATCH);
    eq("autofocus watch: none in the control arm or in measure mode", [watchOf(ctl), msr.core.mode(), watchOf(msr)], [[], "measure", []]);
    eq("autofocus watch: none when no box has focus", watchOf(plain), []);
    ps.target("pointerdown", ps.makeEl("button"));
    eq("autofocus watch: a press elsewhere leaves it in place", watchOf(ps), WATCH);
    ps.target("pointerdown", ps.field);
    eq("autofocus watch: gone once the box is touched", watchOf(ps), []);
    [ps, ctl, msr, plain].forEach(function (e, i) { settle("autofocus watch " + i, e); });
  }
  {
    const env = await boot({ path: PILOT, search: "?utm_source=pinterest&utm_medium=social&utm_campaign=pin1", test: { config: cfgWith(), now: TODAY, arm: "inline" } });
    await env.advance(5000);
    eq("campaign landing: no bookmark card (the bookmark would keep the tag)", [env.loads, env.core.select()], [[CORE_URL], null]);
    settle("campaign landing", env);
  }
  {
    const cfgX = cfgWith({ browsers: { exclude: ["in_app", "chrome"] } });
    const env = await boot({ path: PILOT, ua: UAS.chromeWin, test: { config: cfgX, now: TODAY, arm: "inline" } });
    await env.advance(5000);
    eq("excluded by name: Chrome is measured only, nothing stored or shown", [env.core.mode(), env.ls.data.has("utg_return"), env.rows().length, env.loads],
      ["measure", false, 0, [CORE_URL]]);
    const ff = await boot({ path: PILOT, ua: UAS.firefoxWin, test: { config: cfgX, now: TODAY, arm: "inline" } });
    eq("excluded by name: another browser still runs the pilot", ff.core.mode(), "full");
    settle("excluded chrome", env);
    settle("excluded chrome, firefox", ff);
  }
  {
    const env = await boot({ path: PILOT, touchIcon: "apple-touch-icon-precomposed", test: { config: cfgWith(), now: TODAY, arm: "control" } });
    eq("touch icon: a page that names its own keeps it", env.calls.filter(function (c) { return c.indexOf("link:") === 0; }), ["link:manifest:/manifests/en.webmanifest"]);
    settle("own touch icon", env);
  }
  {
    // Latent (no page names a manifest today): the page's own manifest
    // stays the one manifest, never re-pointed, and the touch icon does not
    // depend on this module adding the manifest.
    const env = await boot({ path: PILOT, ownManifest: "/own.webmanifest", test: { config: cfgWith(), now: TODAY, arm: "control" } });
    const manifests = env.sandbox.document.head.children.filter(function (c) { return c.tagName === "LINK" && c.getAttribute("rel") === "manifest"; });
    eq("own manifest: the page keeps its own, untouched, and gets no second one", manifests.map(function (c) { return c.getAttribute("href"); }), ["/own.webmanifest"]);
    eq("own manifest: the touch icon still goes in, and nothing else", env.calls.filter(function (c) { return c.indexOf("link:") === 0; }), ["link:apple-touch-icon:/assets/pwa/apple-touch-icon.png"]);
    settle("own manifest", env);
  }
  {
    const env = makeBrowser({ path: PILOT, readyState: "interactive", test: { config: cfgWith(), now: TODAY, arm: "control" } });
    env.run(SRC.config, "return-config.js");
    await env.flush();
    eq("load: the core waits for the load event", [env.loads, env.rows().length], [[CORE_URL], 0]);
    env.fireWindow({ type: "load" });
    await env.flush();
    eq("load: and starts on it", env.rows("return_exposure").length, 1);
    settle("load", env);
  }

  // ── follow (held) ────────────────────────────────────────────────────
  {
    const saved = [];
    const store = {
      has: function (type, value) { return saved.some(function (r) { return r.type === type && r.value === value; }); },
      set: function (rec, on) {
        const i = saved.findIndex(function (r) { return r.type === rec.type && r.value === rec.value; });
        if (on && i === -1) saved.push(rec);
        if (!on && i !== -1) saved.splice(i, 1);
        return !!on;
      },
      all: function (type) { return saved.filter(function (r) { return r.type === type; }); }
    };
    const env = await boot({ path: PILOT_COLLECTION, collection: true, h1: "Aesthetic Symbols", UTG: { saved: store }, test: { config: cfgWith({ toolbar: { enabled: true } }), now: TODAY, arm: "control" } });
    eq("follow: on", await env.core.follow(true), true);
    eq("follow: the record", saved, [{ type: "follow", value: "c:library/aesthetic-symbols", label: "Aesthetic Symbols", href: PILOT_COLLECTION }]);
    eq("follow: activation row", rowsOf(env, "return_activate"), [["follow", "confirmed", "rx1:control", "en"]]);
    eq("follow: off", await env.core.follow(false), false);
    eq("follow: unsubscribe row", rowsOf(env, "return_unsubscribe"), [["follow", "user", "rx1:control", "en"]]);
    eq("follow: no push call without push", env.fetches.length, 0);
    settle("follow", env);
  }
  {
    const followCfg = cfgWith({ toolbar: { enabled: true }, mechanisms: { order: ["follow", "bookmark"], enabled: { follow: true, bookmark: true } } });
    const lib = await boot({ path: PILOT_COLLECTION, collection: true, UTG: { saved: makeStore() }, test: { config: followCfg, now: TODAY, arm: "inline" } });
    eq("collection: a library page with the explorer's rows", [lib.core.ctx().isCollection, lib.core.select()], [true, "follow"]);
    eq("collection: in the inline arm, following lists it in the toolbar", lib.core.ctx().followBody, "list");
    // A symbol page draws the same rows for one symbol: nothing to follow.
    const sym = await boot({ path: "/symbol/dirham-sign/", collection: true, UTG: { saved: makeStore() }, test: { config: followCfg, now: TODAY, arm: "inline" } });
    eq("collection: a symbol page with the same rows is no collection", [sym.core.ctx().isCollection, sym.core.select()], [false, "bookmark"]);
    // The post_success arm never shows the toolbar, so its list would be a
    // promise nobody sees.
    const ps = await boot({ path: PILOT_COLLECTION, collection: true, UTG: { saved: makeStore() }, test: { config: followCfg, now: TODAY, arm: "post_success" } });
    eq("follow, post_success arm, push off: not offered", [ps.core.select(), ps.core.ctx().followBody], ["bookmark", null]);
    const api = makePushApi({ permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES } });
    const stored = stateJSON({ arm: { exp: "rx1", name: "post_success" }, act: { push: "2026-12-01" }, actHow: { push: "confirmed" },
      push: { on: true, topics: ["updates"], since: "2026-12-01", sid: SID, h: L.fnv1a(EP_OLD) } });
    const pushFollow = cfgWith(Object.assign({}, PUSH_CONFIG, { mechanisms: { order: ["follow", "bookmark"], enabled: { follow: true, bookmark: true } } }));
    const pon = await boot({ path: PILOT_COLLECTION, collection: true, ua: UAS.chromeAndroid, push: api, ls: { utg_return: stored }, UTG: { saved: makeStore() },
      test: { config: pushFollow, now: TODAY, arm: "post_success" } });
    await pon.flush();
    eq("follow, post_success arm, notifications on: offered, the follow adds a topic", [pon.core.select(), pon.core.ctx().followBody], ["follow", "push"]);
    // Push configured and this browser can take it, but notifications are
    // not on: following would need them turned on first, which no card
    // states, so there is no follow body and the next mechanism is offered,
    // never nothing. (Changed from a "push_optin" body that no card used.)
    const poff = await boot({ path: PILOT_COLLECTION, collection: true, push: makePushApi({ permission: "default" }), UTG: { saved: makeStore() },
      test: { config: pushFollow, now: TODAY, arm: "post_success" } });
    eq("follow, post_success arm, notifications not on yet: not offered, the next mechanism is",
      [poff.core.select(), poff.core.ctx().followBody], ["bookmark", null]);
    [lib, sym, ps, pon, poff].forEach(function (e, i) { settle("follow variants " + i, e); });
  }
  // A subscription holds at most 25 topics ("updates" and 24 follows here).
  // The store lists follows newest first, as UltraTextGen.saved does.
  {
    function followsStore(n) {
      const st = makeStore();
      for (let i = 0; i < n; i++) st.records.unshift({ type: "follow", value: "c:library/x" + i, label: "X" + i, href: "/library/x" + i + "/", t: 1000 + i });
      // A new follow is stamped with the time it was saved, as the real store does.
      const set = st.set;
      st.set = function (rec, on) { return set(Object.assign({ t: 20000 + st.records.length }, rec), on); };
      return st;
    }
    const stored = stateJSON({ arm: { exp: "rx1", name: "post_success" }, act: { push: "2026-12-01" }, actHow: { push: "confirmed" },
      push: { on: true, topics: ["updates"], since: "2026-12-01", sid: SID, h: L.fnv1a(EP_OLD) } });
    const capCfg = cfgWith(Object.assign({}, PUSH_CONFIG, { mechanisms: { order: ["follow", "bookmark"], enabled: { follow: true, bookmark: true } } }));
    async function bootFull(store) {
      const e = await boot({ path: PILOT_COLLECTION, collection: true, ua: UAS.chromeWin, push: makePushApi({ permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES } }),
        ls: { utg_return: stored }, UTG: { saved: store }, test: { config: capCfg, now: TODAY, arm: "post_success" } });
      await e.flush();
      return e;
    }
    const room = followsStore(23);
    const r1 = await bootFull(room);
    eq("follow cap: 24 topics, room for one more: offered, it notifies", [r1.core.select(), r1.core.ctx().followBody], ["follow", "push"]);
    const r2 = await bootFull(followsStore(24));
    eq("follow cap: 25 topics: not offered, the next mechanism is", [r2.core.select(), r2.core.ctx().followBody], ["bookmark", null]);
    // The list filled up after the card said this follow notifies (another
    // tab followed meanwhile): the click is refused, nothing is saved.
    room.records.unshift({ type: "follow", value: "c:library/other-tab", label: "Other", href: "/library/other-tab/", t: 5000 });
    eq("follow cap: full by the time of the click: refused", await r1.core.follow(true), null);
    eq("follow cap: refused, nothing saved and no activation row", [room.records.length, rowsOf(r1, "return_activate").length], [24, 0]);
    // Thirty follows: the oldest keep their topics, the newest go without.
    const many = followsStore(29);
    many.records.unshift({ type: "follow", value: "c:library/aesthetic-symbols", label: "Aesthetic Symbols", href: PILOT_COLLECTION, t: 9000 });
    const r3 = await bootFull(many);
    const before = r3.fetches.length;
    eq("follow cap: unfollow", await r3.core.follow(false), false);
    await r3.flush();
    const oldest = ["updates"];
    for (let i = 0; i < 24; i++) oldest.push("c:library/x" + i);
    eq("follow cap: the topics sent keep the oldest follows",
      r3.fetches.slice(before).filter(function (f) { return f.body.action === "update"; }).map(function (f) { return f.body.topics; }), [oldest.sort()]);
    // With the toolbar's list (inline arm, where the card sits in the
    // toolbar): a card that said the follow
    // notifies is held to it once the list is full; a card that said the
    // follow goes into the list keeps it there, without a topic.
    const listCfg = cfgWith(Object.assign({}, PUSH_CONFIG, { toolbar: { enabled: true }, mechanisms: { order: ["follow", "bookmark"], enabled: { follow: true, bookmark: true } } }));
    const storedInline = stateJSON({ arm: { exp: "rx1", name: "inline" }, act: { push: "2026-12-01" }, actHow: { push: "confirmed" },
      push: { on: true, topics: ["updates"], since: "2026-12-01", sid: SID, h: L.fnv1a(EP_OLD) } });
    async function bootInline(store) {
      const e = await boot({ path: PILOT_COLLECTION, collection: true, ua: UAS.chromeWin, push: makePushApi({ permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES } }),
        ls: { utg_return: storedInline }, UTG: { saved: store }, test: { config: listCfg, now: TODAY, arm: "inline" } });
      await e.flush();
      await e.advance(1100);
      return e;
    }
    const cards = function (e) { return mountsOf(e).map(function (m) { return [m.placement, m.mech, m.ctx.followBody]; }); };
    const roomInline = followsStore(23);
    const i1 = await bootInline(roomInline);
    eq("follow cap, toolbar: room, the card says the follow notifies", cards(i1), [["toolbar", "follow", "push"]]);
    roomInline.records.unshift({ type: "follow", value: "c:library/other-tab", label: "Other", href: "/library/other-tab/", t: 5000 });
    eq("follow cap, toolbar: full by the time of the click: refused, though the toolbar lists follows", await i1.core.follow(true), null);
    eq("follow cap, toolbar: refused, nothing saved and no activation row", [roomInline.records.length, rowsOf(i1, "return_activate").length], [24, 0]);
    const fullInline = followsStore(24);
    const i2 = await bootInline(fullInline);
    eq("follow cap, toolbar: full, the card says the follow goes into the list", cards(i2), [["toolbar", "follow", "list"]]);
    const sent = i2.fetches.length;
    eq("follow cap, toolbar: the follow is kept for the list", await i2.core.follow(true), true);
    await i2.flush();
    const kept = ["updates"];
    for (let i = 0; i < 24; i++) kept.push("c:library/x" + i);
    eq("follow cap, toolbar: the new follow gets no topic, the oldest keep theirs",
      i2.fetches.slice(sent).filter(function (f) { return f.body.action === "update"; }).map(function (f) { return f.body.topics; }), [kept.sort()]);
    [r1, r2, r3, i1, i2].forEach(function (e, i) { settle("follow cap " + i, e, { push: true }); });
  }

  // ── push: the once-per-session check ─────────────────────────────────
  async function health(name, pushOpts, extra) {
    const x = extra || {};
    const api = makePushApi(pushOpts);
    const push = Object.assign({ on: true, topics: ["updates"], since: "2026-12-01", sid: SID, h: L.fnv1a(EP_OLD) }, x.locale ? { locale: x.locale } : {});
    const stored = stateJSON({ act: { push: "2026-12-01" }, actHow: { push: "confirmed" }, push: push });
    const env = await boot({ path: x.path || NOT_PILOT, ua: UAS.chromeAndroid, push: api, ls: { utg_return: stored }, ss: x.ss, respond: x.respond, pushFails: x.pushFails, test: { config: cfgWith(PUSH_CONFIG), now: TODAY } });
    await env.flush();
    return { env: env, api: api };
  }
  {
    const r = await health("ok", { permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES } });
    eq("health ok: return-push.js loaded for the check", r.env.loads, [CORE_URL, PUSH_URL]);
    eq("health ok: no request at all", r.env.fetches.length, 0);
    eq("health ok: no rows", r.env.rows().length, 0);
    eq("health ok: still on", pushOf(r.env).on, true);
    const again = await boot({ path: NOT_PILOT, ua: UAS.chromeAndroid, push: r.api, ls: Object.fromEntries(r.env.ls.data), ss: Object.fromEntries(r.env.ss.data), test: { config: cfgWith(PUSH_CONFIG), now: TODAY } });
    eq("health: once per session", again.loads, [CORE_URL]);
    settle("health ok", r.env);
    settle("health again", again);
  }
  {
    const r = await health("revoked", { permission: "denied", existing: { endpoint: EP_OLD, key: KEY_BYTES } });
    eq("health revoked: row", rowsOf(r.env, "return_unsubscribe"), [["push", "permission_revoked", "rx1:inline", "en"]]);
    eq("health revoked: cleared", [r.env.state().push, r.env.state().act.push], [null, undefined]);
    settle("health revoked", r.env);
  }
  {
    const r = await health("expired", { permission: "granted", existing: null });
    eq("health expired: row", rowsOf(r.env, "return_unsubscribe"), [["push", "expired", "rx1:inline", "en"]]);
    eq("health expired: cleared", r.env.state().push, null);
    settle("health expired", r.env);
  }
  {
    const r = await health("no registration", { permission: "granted", noRegistration: true });
    eq("health without a worker: expired", rowsOf(r.env, "return_unsubscribe"), [["push", "expired", "rx1:inline", "en"]]);
    settle("health no registration", r.env);
  }
  {
    const r = await health("changed", { permission: "granted", existing: { endpoint: EP_NEW, key: KEY_BYTES } },
      { respond: function (url, body) { return { status: 200, data: { ok: true, id: SID2, created: false, topics: body.topics, locale: body.locale } }; } });
    eq("health changed: one subscribe, with the stored topics", r.env.fetches.map(function (f) { return [f.url, f.method, f.body.action, f.body.topics, f.body.locale, f.body.source, f.body.subscription.endpoint]; }),
      [["/api/push", "POST", "subscribe", ["updates"], "en", "return_resync", EP_NEW]]);
    eq("health changed: hash and id updated, no row", [pushOf(r.env).h, pushOf(r.env).sid, r.env.rows().length], [L.fnv1a(EP_NEW), SID2, 0]);
    eq("health changed: a record without a language sent the page's, and keeps the server's answer", pushOf(r.env).locale, "en");
    const next = await boot({ path: NOT_PILOT, ua: UAS.chromeAndroid, push: r.api, ls: Object.fromEntries(r.env.ls.data), test: { config: cfgWith(PUSH_CONFIG), now: "2026-12-09" } });
    eq("health changed: the next session makes no request", next.fetches.length, 0);
    settle("health changed", r.env, { push: true });
    settle("health changed next", next);
  }
  {
    const r = await health("refused", { permission: "granted", existing: { endpoint: EP_NEW, key: KEY_BYTES } },
      { respond: function () { return { status: 400, data: { error: "endpoint_not_allowed" } }; } });
    eq("health refused resync: removed as expired", [rowsOf(r.env, "return_unsubscribe"), r.env.state().push], [[["push", "expired", "rx1:inline", "en"]], null]);
    check("health refused resync: the browser's subscription is dropped", r.api.log.indexOf("sub.unsubscribe:" + EP_NEW) !== -1);
    settle("health refused", r.env, { push: true });
  }
  {
    const r = await health("key", { permission: "granted", existing: { endpoint: EP_OLD, key: OTHER_KEY_BYTES } });
    eq("health key rotated: the server is told", r.env.fetches.map(function (f) { return [f.body.action, f.body.endpoint, f.body.auth]; }), [["unsubscribe", EP_OLD, AUTH]]);
    check("health key rotated: the browser's subscription is dropped", r.api.log.indexOf("sub.unsubscribe:" + EP_OLD) !== -1);
    eq("health key rotated: expired row, cleared", [rowsOf(r.env, "return_unsubscribe"), r.env.state().push], [[["push", "expired", "rx1:inline", "en"]], null]);
    settle("health key", r.env, { push: true });
  }
  {
    const r = await health("changed, ko reader", { permission: "granted", existing: { endpoint: EP_NEW, key: KEY_BYTES } },
      { locale: "ko", respond: function (url, body) { return { status: 200, data: { ok: true, id: SID2, created: false, topics: body.topics, locale: body.locale } }; } });
    eq("health changed: the resync keeps the reader's language, on an English page", r.env.fetches.map(function (f) { return [f.body.action, f.body.locale]; }), [["subscribe", "ko"]]);
    eq("health changed: the language stays stored", pushOf(r.env).locale, "ko");
    settle("health changed ko", r.env, { push: true });
  }
  {
    const r = await health("update direct", { permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES } }, {
      respond: function (url, body) { return body.locale === "ko" ? { status: 200, data: { ok: true, id: SID, topics: body.topics, locale: "ko" } } : { status: 404, data: { error: "not_found" } }; }
    });
    const P = r.env.UTG.returnPush;
    eq("update(): a language goes only when the caller names one", [await P.update({ topics: ["updates"], locale: "ko" }), r.env.fetches[0].body.locale],
      [{ ok: true, topics: ["updates"], locale: "ko" }, "ko"]);
    const gone = await P.update({ topics: ["updates"], locale: "Korean" });
    eq("update(): a malformed language is left out", "locale" in r.env.fetches[1].body, false);
    eq("update(): a 404 names the live subscription's endpoint hash", gone, { ok: false, reason: "not_subscribed", h: L.fnv1a(EP_OLD) });
    settle("update direct", r.env, { push: true });
  }

  // ── push: Turn off is done only when the subscription is gone ────────
  {
    const r = await health("off, no push file", { permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES } }, { pushFails: true });
    eq("turn off, return-push.js missing: not done", await r.env.core.push.unsubscribe(), { ok: false, reason: "error" });
    eq("turn off, return-push.js missing: still on, not refused, no row",
      [pushOf(r.env).on, r.env.state().never.push, r.env.rows("return_unsubscribe").length], [true, undefined, 0]);
    settle("off no push file", r.env);
  }
  {
    const r = await health("off, registration fails", { permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES }, registrationFails: true });
    eq("turn off, the subscription cannot be read: not done", await r.env.core.push.unsubscribe(), { ok: false, reason: "error" });
    eq("turn off, the subscription cannot be read: still on, no row", [pushOf(r.env).on, r.env.state().never.push, r.env.rows("return_unsubscribe").length], [true, undefined, 0]);
    settle("off registration fails", r.env);
  }
  for (const how of [["rejects", "reject", undefined], ["resolves false, server offline", "false", function () { return { status: 0 }; }]]) {
    const r = await health("off, " + how[0], { permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES }, unsubscribe: how[1] }, { respond: how[2] });
    eq("turn off, the browser's unsubscribe() " + how[0] + ": not done", await r.env.core.push.unsubscribe(), { ok: false, reason: "error" });
    eq("turn off, " + how[0] + ": the subscription is still there", !!r.api.current(), true);
    eq("turn off, " + how[0] + ": still on, not refused, no row", [pushOf(r.env).on, r.env.state().never.push, r.env.rows("return_unsubscribe").length], [true, undefined, 0]);
    settle("off " + how[0], r.env, { push: true });
  }
  {
    const r = await health("off, false but gone", { permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES }, unsubscribe: "false-gone" });
    eq("turn off, unsubscribe() said false but no subscription is left: done", await r.env.core.push.unsubscribe(), { ok: true });
    eq("turn off: cleared, refused for neverDays, one row", [r.env.state().push, r.env.state().never.push, rowsOf(r.env, "return_unsubscribe")],
      [null, "2027-06-06", [["push", "user", "rx1:inline", "en"]]]);
    settle("off false but gone", r.env, { push: true });
  }

  // ── push: the key is checked before anything is asked ────────────────
  {
    const r = await health("key check", { permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES } });
    const P = r.env.UTG.returnPush;
    const got = [];
    for (const k of ["BAD-KEY", "", null, VAPID.slice(0, 80), "B" + "Q".repeat(86)]) got.push((await P.subscribe({ key: k })).reason);
    eq("return-push subscribe(): a malformed key is not_configured", got, ["not_configured", "not_configured", "not_configured", "not_configured", "not_configured"]);
    eq("return-push subscribe(): and nothing is asked or registered first", r.api.log.filter(function (l) { return l === "requestPermission" || l.indexOf("register:") === 0; }), []);
    settle("key check", r.env);
  }
  {
    const api = makePushApi({ permission: "default", answer: "granted" });
    const env = await boot({ path: PILOT, ua: UAS.chromeAndroid, push: api, test: { config: cfgWith({ push: { enabled: true, vapidPublicKey: "BAD-KEY" }, mechanisms: { enabled: { push: true } } }), now: TODAY, arm: "inline" } });
    await env.advance(1100);
    eq("malformed key in the config: no push card", mountsOf(env).map(function (m) { return m.mech; }), []);
    eq("malformed key in the config: subscribe asks nothing", [await env.core.push.subscribe({ placement: "inline" }), api.log.indexOf("requestPermission")], [{ ok: false, reason: "unavailable" }, -1]);
    settle("malformed key", env);
  }

  // ── push: a follow when the server no longer has the subscription ────
  // A follower with notifications on, on a collection page (control arm,
  // so nothing is mounted). x: { respond, pushOpts, ss, push }
  async function pushReader(x) {
    const o = x || {};
    const api = makePushApi(Object.assign({ permission: "granted", existing: { endpoint: EP_OLD, key: KEY_BYTES } }, o.pushOpts || {}));
    const push = Object.assign({ on: true, topics: ["updates"], since: "2026-12-01", sid: SID, h: L.fnv1a(EP_OLD) }, o.push || {});
    const stored = stateJSON({ arm: { exp: "rx1", name: "control" }, act: { push: "2026-12-01" }, actHow: { push: "confirmed" }, push: push });
    const store = makeStore();
    const env = await boot({ path: PILOT_COLLECTION, collection: true, h1: "Aesthetic Symbols", ua: UAS.chromeAndroid, push: api, ls: { utg_return: stored }, ss: o.ss,
      respond: o.respond, UTG: { saved: store }, test: { config: cfgWith(PUSH_CONFIG), now: TODAY, arm: "control" } });
    await env.flush();
    return { env: env, api: api, store: store };
  }
  const FOLLOWED = ["c:library/aesthetic-symbols", "updates"];
  {
    // The server retired the subscription (the push service said gone, or
    // the owner retired it): update answers 404 for the very endpoint stored.
    const r = await pushReader({ respond: function (url, body) {
      if (body.action === "update") return { status: 404, data: { error: "not_found" } };
      if (body.action === "unsubscribe") return { status: 200, data: { ok: true, removed: true } };
      return { status: 500, data: { error: "unexpected" } };
    } });
    eq("update 404, same subscription: the session check made no request", r.env.fetches.length, 0);
    await r.env.core.follow(true);
    await r.env.flush();
    eq("update 404, same subscription: the server is asked to delete the retired row", r.env.fetches.map(function (f) { return [f.body.action, f.body.endpoint, f.body.auth]; }),
      [["update", EP_OLD, AUTH], ["unsubscribe", EP_OLD, AUTH]]);
    check("update 404, same subscription: the browser's subscription is dropped", r.api.log.indexOf("sub.unsubscribe:" + EP_OLD) !== -1);
    eq("update 404, same subscription: push is off, and not refused", [r.env.state().push, r.env.state().act.push, r.env.state().never.push], [null, undefined, undefined]);
    eq("update 404, same subscription: an expired row", rowsOf(r.env, "return_unsubscribe"), [["push", "expired", "rx1:control", "en"]]);
    eq("update 404, same subscription: the push offer can come back", r.env.core.select(), "push");
    settle("update 404 same", r.env, { push: true });
  }
  {
    // The browser replaced the subscription and this session's check could
    // not register it (pc: the check already ran): registered again, with
    // the new topics, not dropped.
    const r = await pushReader({
      pushOpts: { existing: { endpoint: EP_NEW, key: KEY_BYTES } },
      ss: { utg_return_s: JSON.stringify({ pc: 1 }) },
      respond: function (url, body) {
        if (body.action === "update") return { status: 404, data: { error: "not_found" } };
        if (body.action === "subscribe") return { status: 200, data: { ok: true, id: SID2, created: false, reactivated: false, replaced: false, topics: body.topics, locale: body.locale } };
        return { status: 500, data: { error: "unexpected" } };
      }
    });
    eq("update 404, replaced subscription: no request before the follow", r.env.fetches.length, 0);
    await r.env.core.follow(true);
    await r.env.flush();
    eq("update 404, replaced subscription: registered again with the new topics", r.env.fetches.map(function (f) { return [f.body.action, f.body.topics, f.body.locale, f.body.source]; }),
      [["update", FOLLOWED, undefined, undefined], ["subscribe", FOLLOWED, "en", "return_resync"]]);
    const p = pushOf(r.env);
    eq("update 404, replaced subscription: stored as the server now holds it", [p.on, p.h, p.sid, p.topics, p.locale, p.topicsPending], [true, L.fnv1a(EP_NEW), SID2, FOLLOWED, "en", undefined]);
    eq("update 404, replaced subscription: nothing dropped, no row",
      [r.env.rows("return_unsubscribe").length, r.api.log.filter(function (l) { return l.indexOf("sub.unsubscribe") === 0; }).length], [0, 0]);
    settle("update 404 replaced", r.env, { push: true });
  }
  for (const fx of [[429, "rate_limited", { error: "rate_limited" }], [503, "not_configured", { error: "not_configured" }], [0, "network", undefined]]) {
    const r = await pushReader({ respond: function (url, body) {
      return body.action === "update" ? { status: fx[0], data: fx[2] } : { status: 500, data: { error: "unexpected" } };
    } });
    await r.env.core.follow(true);
    await r.env.flush();
    const p = pushOf(r.env);
    eq("update " + fx[1] + ": the new topics are kept and marked pending", [p.on, p.topics, p.topicsPending], [true, FOLLOWED, true]);
    eq("update " + fx[1] + ": nothing dropped, no row",
      [r.env.rows("return_unsubscribe").length, r.api.log.filter(function (l) { return l.indexOf("sub.unsubscribe") === 0; }).length], [0, 0]);
    settle("update " + fx[1], r.env, { push: true });
    if (fx[0] !== 429) continue;
    const next = await boot({ path: NOT_PILOT, ua: UAS.chromeAndroid, push: r.api, ls: Object.fromEntries(r.env.ls.data), UTG: { saved: r.store }, test: { config: cfgWith(PUSH_CONFIG), now: "2026-12-09" } });
    await next.flush();
    eq("update rate_limited, next session: the check sends the stored topics once, with no language",
      next.fetches.map(function (f) { return [f.body.action, f.body.topics, "locale" in f.body]; }), [["update", FOLLOWED, false]]);
    eq("update rate_limited, next session: the flag is cleared", [pushOf(next).topicsPending, pushOf(next).topics], [undefined, FOLLOWED]);
    const third = await boot({ path: NOT_PILOT, ua: UAS.chromeAndroid, push: r.api, ls: Object.fromEntries(next.ls.data), UTG: { saved: r.store }, test: { config: cfgWith(PUSH_CONFIG), now: "2026-12-10" } });
    await third.flush();
    eq("update rate_limited, the session after: no request", third.fetches.length, 0);
    settle("update rate_limited next", next, { push: true });
    settle("update rate_limited after", third);
  }
  {
    const r = await pushReader({ respond: function (url, body) {
      return body.action === "update" ? { status: 400, data: { error: "bad_topics" } } : { status: 500, data: { error: "unexpected" } };
    } });
    await r.env.core.follow(true);
    await r.env.flush();
    eq("update refused (400): not retried", pushOf(r.env).topicsPending, undefined);
    settle("update 400", r.env, { push: true });
  }

  // ── push: subscribe from the card ────────────────────────────────────
  async function optIn(pushOpts, extra) {
    const x = extra || {};
    const api = makePushApi(pushOpts);
    const env = await boot({ path: PILOT, ua: UAS.chromeAndroid, push: api, respond: x.respond, test: { config: cfgWith(PUSH_CONFIG), now: TODAY, arm: "inline" } });
    await env.advance(1100);
    return { env: env, api: api };
  }
  {
    const r = await optIn({ permission: "default", answer: "granted" });
    eq("push card: UI and push file are both in place before the card mounts", r.env.loads, [CORE_URL, UI_URL, PUSH_URL]);
    check("push card: mounted after both loads", r.env.calls.indexOf("mount:inline:push") > r.env.calls.indexOf("script:" + PUSH_URL));
    eq("push card: offer row", rowsOf(r.env, "return_offer"), [["push", "inline", "rx1:inline", "en"]]);
    eq("push card: the page view made no request", r.env.fetches.length, 0);
    const p = r.env.core.push.subscribe({ placement: "inline" });
    const second = r.env.core.push.subscribe({ placement: "inline" });
    eq("subscribe: permission and worker registration run inside the click, before any await",
      r.api.log.slice(0, 2), ["requestPermission", "register:/sw.js:{\"scope\":\"/\",\"updateViaCache\":\"none\"}"]);
    check("subscribe: a second press while the first answers asks nothing more", second === p && r.api.log.filter(function (l) { return l === "requestPermission"; }).length === 1);
    const res = await p;
    eq("subscribe granted: result", res.ok, true);
    check("subscribe granted: subscribed with the configured key, user-visible only", r.api.log.indexOf("pm.subscribe:true:65") !== -1, show(r.api.log));
    const f = r.env.fetches;
    eq("subscribe granted: one POST to /api/push", f.map(function (x) { return [x.url, x.method, x.headers && x.headers["content-type"]]; }), [["/api/push", "POST", "application/json"]]);
    eq("subscribe granted: the body", f[0].body, {
      action: "subscribe", subscription: { endpoint: EP_NEW, expirationTime: null, keys: { p256dh: P256DH, auth: AUTH } },
      topics: ["updates"], locale: "en", source: "return_inline"
    });
    const s = r.env.state();
    eq("subscribe granted: stored", [s.push.on, s.push.topics, s.push.since, s.push.sid, s.push.h, s.act.push], [true, ["updates"], TODAY, SID, L.fnv1a(EP_NEW), TODAY]);
    eq("subscribe granted: the language the server stored it under", s.push.locale, "en");
    eq("subscribe granted: one activation row", rowsOf(r.env, "return_activate"), [["push", "confirmed", "rx1:inline", "en"]]);
    const everything = JSON.stringify([Array.from(r.env.ls.data.values()), Array.from(r.env.ss.data.values()), r.env.rows()]);
    check("subscribe granted: the endpoint and keys stay out of storage and the dataLayer",
      everything.indexOf(EP_NEW) === -1 && everything.indexOf(AUTH) === -1 && everything.indexOf(P256DH) === -1);
    settle("subscribe granted", r.env, { push: true });
  }
  {
    const r = await optIn({ permission: "default", answer: "granted", callbackOnly: true });
    const res = await r.env.core.push.subscribe({ source: "follow" });
    eq("subscribe, callback-only permission API: still works", [res.ok, r.env.fetches.length], [true, 1]);
    eq("subscribe from a follow names its source", r.env.fetches[0].body.source, "follow");
    const st = await r.env.core.push.status();
    eq("status: what the server and the browser say", [st.on, st.subscribed, st.status, st.topics, st.permission, st.supported], [true, true, "active", ["updates"], "granted", true]);
    check("status: the server's subscription id is not handed on", !("id" in st));
    eq("status: one status request, after the visitor asked", r.env.fetches.map(function (f) { return f.body.action; }), ["subscribe", "status"]);
    settle("subscribe callback", r.env, { push: true });
  }
  {
    const saved = [];
    const store = {
      has: function (type, value) { return saved.some(function (x) { return x.type === type && x.value === value; }); },
      set: function (rec, on) {
        const i = saved.findIndex(function (x) { return x.type === rec.type && x.value === rec.value; });
        if (on && i === -1) saved.push(rec);
        if (!on && i !== -1) saved.splice(i, 1);
        return !!on;
      },
      all: function (type) { return saved.filter(function (x) { return x.type === type; }); }
    };
    const api = makePushApi({ permission: "default", answer: "granted" });
    const env = await boot({ path: PILOT_COLLECTION, collection: true, ua: UAS.chromeAndroid, push: api, UTG: { saved: store }, test: { config: cfgWith(PUSH_CONFIG), now: TODAY, arm: "inline" } });
    await env.advance(1100);
    await env.core.push.subscribe({ placement: "inline" });
    await env.core.follow(true);
    await env.flush();
    const upd = env.fetches.filter(function (f) { return f.body.action === "update"; });
    // Changed from sending the page's language: a follow does not change the
    // language the reader subscribed in, so no locale goes and the server
    // keeps the one it stored (owner decision; a collection-topic campaign
    // takes no language filter).
    eq("follow with push on: the server gets the new topic list, and no language", upd.map(function (f) { return [f.body.endpoint, f.body.auth, f.body.topics, "locale" in f.body]; }),
      [[EP_NEW, AUTH, ["c:library/aesthetic-symbols", "updates"], false]]);
    eq("follow with push on: stored topics follow", pushOf(env).topics, ["c:library/aesthetic-symbols", "updates"]);
    settle("follow with push", env, { push: true });
  }
  {
    const r = await optIn({ permission: "default", answer: "denied" });
    const res = await r.env.core.push.subscribe({ placement: "inline" });
    eq("subscribe denied: result", [res.ok, res.reason], [false, "denied"]);
    eq("subscribe denied: row", rowsOf(r.env, "return_engage"), [["push", "permission_denied", "rx1:inline", "en"]]);
    eq("subscribe denied: never offered again", r.env.state().never.push, "2027-06-06");
    eq("subscribe denied: no subscription, no request", [r.api.log.filter(function (l) { return l.indexOf("pm.subscribe") === 0; }).length, r.env.fetches.length], [0, 0]);
    settle("subscribe denied", r.env);
  }
  {
    const r = await optIn({ permission: "default", answer: "default" });
    const res = await r.env.core.push.subscribe({ placement: "inline" });
    eq("subscribe dismissed: result", [res.ok, res.reason], [false, "dismissed"]);
    eq("subscribe dismissed: row and cooldown", [rowsOf(r.env, "return_engage"), r.env.state().dismiss.push],
      [[["push", "permission_dismissed", "rx1:inline", "en"]], { n: 1, until: "2026-12-22" }]);
    eq("subscribe dismissed: watches for a later grant", r.api.log.indexOf("permissions.query:notifications") !== -1, true);
    eq("subscribe dismissed: no request yet", r.env.fetches.length, 0);
    r.api.grantLater();
    await r.env.flush();
    eq("late grant: completes the subscription once", [r.env.fetches.length, rowsOf(r.env, "return_activate")], [1, [["push", "confirmed", "rx1:inline", "en"]]]);
    eq("late grant: stored", pushOf(r.env).on, true);
    r.api.grantLater();
    await r.env.flush();
    eq("late grant: a second change does nothing", r.env.fetches.length, 1);
    settle("subscribe dismissed", r.env, { push: true });
  }
  const failures = [[503, "not_configured", { error: "not_configured" }], [409, "conflict", { error: "key_mismatch" }], [429, "rate_limited", { error: "rate_limited" }]];
  for (const fx of failures) {
    const r = await optIn({ permission: "default", answer: "granted" }, { respond: function () { return { status: fx[0], data: fx[2] }; } });
    const res = await r.env.core.push.subscribe({ placement: "inline" });
    eq("subscribe " + fx[0] + ": result", [res.ok, res.reason], [false, fx[1]]);
    eq("subscribe " + fx[0] + ": an error engagement", rowsOf(r.env, "return_engage"), [["push", "error", "rx1:inline", "en"]]);
    eq("subscribe " + fx[0] + ": nothing stored", [r.env.state().push, r.env.state().act.push], [null, undefined]);
    check("subscribe " + fx[0] + ": the browser's subscription is dropped", r.api.log.indexOf("sub.unsubscribe:" + EP_NEW) !== -1);
    if (fx[0] === 503) {
      eq("subscribe 503: no push offer for the rest of the session", [r.env.session().pushOff, r.env.core.select() === "push"], [1, false]);
    }
    settle("subscribe " + fx[0], r.env, { push: true });
  }
  {
    const r = await optIn({ permission: "default", answer: "granted" });
    await r.env.core.push.subscribe({ placement: "inline" });
    const off = await r.env.core.push.unsubscribe();
    eq("unsubscribe: result", off.ok, true);
    eq("unsubscribe: server told, then the browser", [r.env.fetches.map(function (f) { return f.body.action; }), r.api.log.indexOf("sub.unsubscribe:" + EP_NEW) !== -1],
      [["subscribe", "unsubscribe"], true]);
    eq("unsubscribe: the request names the subscription", [r.env.fetches[1].body.endpoint, r.env.fetches[1].body.auth], [EP_NEW, AUTH]);
    eq("unsubscribe: row and state", [rowsOf(r.env, "return_unsubscribe"), r.env.state().push, r.env.state().never.push],
      [[["push", "user", "rx1:inline", "en"]], null, "2027-06-06"]);
    settle("unsubscribe", r.env, { push: true });
  }

  // ── every row ever pushed ────────────────────────────────────────────
  let bad = [];
  ALL_ROWS.forEach(function (x) {
    const r = x.row;
    const keysOk = JSON.stringify(Object.keys(r)) === JSON.stringify(ROW_KEYS);
    const back = L.returnPayload(r.event, { mechanism: r.return_mechanism, detail: r.return_detail, arm: r.return_arm, locale: r.locale });
    const same = back && show(back) === show(r);
    const values = [r.return_mechanism, r.return_detail, r.return_arm, r.locale].filter(function (v) { return v !== undefined; }).join(" ");
    if (!keysOk || !same || !(r.event in VOCAB) || /[\/?=&]|http|fcm/.test(values)) bad.push(x.name + " " + show(r));
  });
  check("every row (" + ALL_ROWS.length + ") has exactly the five keys and only vocabulary values", bad.length === 0 && ALL_ROWS.length > 40, bad.slice(0, 3).join(" | "));
  check("no unhandled promise rejection", unhandled.length === 0, unhandled.map(String).join("; "));
}

/* =====================================================================
   Part 3: the server's rules and the files themselves
   ===================================================================== */
async function part3() {
  let rules = null;
  try {
    rules = await import(pathToFileURL(path.join(ROOT, "functions", "api", "_push-rules.js")).href);
  } catch (e) {
    check("push server rules load", false, e.message);
  }
  if (rules) {
    eq("general topics are the server's", L.GENERAL_TOPICS.slice().sort(), Array.from(rules.GENERAL_TOPICS).slice().sort());
    const table = ["c:library/heart-symbols", "c:ko/library/byeol-giho", "c:a/b/c", "c:a", "c:a/b/c/d", "c:Library/x", "c:" + "a".repeat(61) + "/b",
      "c:a/" + "b".repeat(80), "c:a/" + "b".repeat(81), "c:a_b/c", "updates", "c:/a", "c:a//b", "c:a/b/", "x:a/b"];
    const differ = table.filter(function (t) { return L.TOPIC.test(t) !== rules.isCollectionTopic(t); });
    check("the collection topic pattern agrees with the server on " + table.length + " inputs", differ.length === 0, differ.join(", "));
    const mine = L.pushTopics(["updates"], ["c:library/x"]);
    check("a topic list this module builds passes the server's own check", rules.normaliseTopics(mine).ok === true);
    check("topicsMax matches the server", rules.LIMITS.topicsMax === 25, String(rules.LIMITS.topicsMax));
  }

  // The three browser files: IIFE, strict, const/let only, no modules, no
  // history writes, every storage access inside a try.
  ["config", "core", "push"].forEach(function (k) {
    const src = SRC[k];
    const code = codeOnly(src);
    const name = path.basename(FILES[k]);
    check(name + ": one strict IIFE", /^\(function \(\) \{\s*""\s*;/m.test(code.replace(/^\s+/, "")) && /\}\)\(\);\s*$/.test(src), name);
    check(name + ": no var", !/(^|[^\w$.])var\s/.test(code));
    check(name + ": no import or export", !/(^|\n)\s*(import|export)\b/.test(code));
    check(name + ": no history writes", !/\b(pushState|replaceState)\s*\(/.test(code));
    check(name + ": no eval or Function()", !/(^|[^\w$.])(eval|Function)\s*\(/.test(code));
    const unguarded = storageOutsideTry(code);
    check(name + ": every localStorage/sessionStorage access is inside a try", unguarded.length === 0, unguarded.join(", "));
  });

  // Tracked-text hygiene for all four files.
  const DASH = String.fromCharCode(0x2014);
  const named = [["ultratextgen", "lab"].join("-"), ["private", "research", "repo"].join(" "), ["private", "research", "tooling"].join(" "),
    ["internal", "docs/"].join(" "), ["/t", "mp/"].join(""), ["scr", "atchpad"].join("")];
  const upperMd = new RegExp("\\b[A-Z][A-Z0-9]+([-_][A-Z0-9]+)+\\.md\\b");
  const banned = [["track", "Output", "Download("].join(""), ["track", "Download("].join("")];
  Object.keys(FILES).forEach(function (k) {
    const src = SRC[k];
    const lower = src.toLowerCase();
    const name = path.basename(FILES[k]);
    check(name + ": no em dash", src.indexOf(DASH) === -1);
    const hits = named.filter(function (p) { return lower.indexOf(p.toLowerCase()) !== -1; });
    check(name + ": no pointer outside this repository", hits.length === 0 && !upperMd.test(src), hits.join(", "));
    if (k !== "test") check(name + ": never names the download trackers", banned.every(function (b) { return src.indexOf(b) === -1; }));
  });
}

// Positions where storage is touched outside any try block (the code with
// comments and strings blanked, so braces are real braces).
function storageOutsideTry(code) {
  const out = [];
  const stack = [];
  const re = /\b(localStorage|sessionStorage)\b/g;
  const hits = [];
  let m;
  while ((m = re.exec(code))) hits.push(m.index);
  let h = 0;
  for (let i = 0; i < code.length; i++) {
    while (h < hits.length && hits[h] === i) {
      if (!stack.some(function (x) { return x; })) out.push(code.slice(i, i + 20) + " at " + i);
      h++;
    }
    const c = code[i];
    if (c === "{") stack.push(/\btry\s*$/.test(code.slice(Math.max(0, i - 12), i)));
    else if (c === "}") stack.pop();
  }
  return out;
}

(async function main() {
  try {
    part1();
    await part2();
    await part3();
  } catch (e) {
    failed++;
    const line = "FAIL the test run threw: " + (e && e.stack ? e.stack : e);
    failures.push(line);
    console.log(line);
  }
  const total = passed + failed;
  console.log("\n" + passed + " passed, " + failed + " failed");
  recap();
  if (total === 0) {
    console.log("FAIL nothing ran");
    process.exit(1);
  }
  process.exit(failed ? 1 : 0);
})();
