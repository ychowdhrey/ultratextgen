#!/usr/bin/env node
/* =====================================================================
   returnStrings.test.js: the strings of the "Return to UTG" card
   (js/return/return-ui.js) and the files that carry them.

   What it checks, with no dependencies:
     - the table between the @return-strings markers loads, and every
       language the return config lists (config.locales) can show what it
       is meant to: English every card, each pilot locale every card but
       the English-only Dock card. In every entry a card's strings are all
       there or none are;
     - placeholders are well formed and the same per key in every language;
     - no em dash in any string, in the locale blocks or in these files;
     - English buttons are at most four words, every button label at most
       24 characters, every title at most 60;
     - outside English no string names a browser or an Apple product;
     - each pilot value equals ui.returnCta.<key> in locales/<lang>.json,
       and the sync script in check mode agrees with this file and reports
       nothing missing for it;
     - ui.returnCta.appDescription (the installed app's description) is
       set, plain, at most 120 characters;
     - hasStrings() and mount()'s refusals, through the shipped file;
     - hygiene: one strict IIFE, const/let only, no modules, no storage or
       analytics writes, no HTML strings, nothing pointing outside this
       repository, and the stylesheet's placement rules.

   node js/return/returnStrings.test.js    exit 0 when every check passes;
                                           1 on any failure, and 1 when too
                                           few checks ran to mean anything
   ===================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..", "..");
const UI_FILE = path.join(ROOT, "js", "return", "return-ui.js");
const CSS_FILE = path.join(ROOT, "js", "return", "return.css");
const CONFIG_FILE = path.join(ROOT, "js", "return", "return-config.js");
const SYNC_FILE = path.join(ROOT, "scripts", "sync-explorer-strings.js");
const MIN_CHECKS = 80; // fewer than this means a block was skipped

const DASH = String.fromCharCode(0x2014);
const MECHANISMS = ["push", "install", "install_ios", "install_mac", "follow", "bookmark"];
const EN_ONLY = ["macTitle", "macStep"];
const OPTIONAL = ["iosPushNote", "toolbarTitle", "toolbarFollowing", "toolbarRecent"];
const BUTTONS = ["installButton", "done", "copyLink", "bookmarkDone", "pushButton", "pushOff", "followButton", "unfollow", "notNow"];
const TITLES = ["installTitle", "iosTitle", "macTitle", "bookmarkTitle", "pushTitle", "followTitle", "toolbarTitle"];
// The parts return-ui.js fills in; every other string has none.
const PLACEHOLDERS = { iosSteps: ["add", "share"], iosMenuNote: ["more"], bookmarkBody: ["shortcut"], followTitle: ["name"] };
const PRODUCT_NAMES = /\b(Safari|Chrome|Chromium|Firefox|Edge|Opera|Samsung|Apple|iPhone|iPad|iOS|macOS|Dock)\b/i;

let passed = 0;
let failed = 0;

function check(name, ok, detail) {
  if (ok) {
    passed++;
    console.log("PASS " + name);
  } else {
    failed++;
    console.log("FAIL " + name + (detail ? "  (" + detail + ")" : ""));
  }
}

function eq(name, got, want) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  check(name, g === w, g === w ? "" : "got " + g + ", want " + w);
}

function read(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (e) {
    return null;
  }
}

function filled(t, k) {
  return !!t && Object.prototype.hasOwnProperty.call(t, k) && typeof t[k] === "string" && t[k].trim() !== "";
}

function holes(s) {
  return (String(s).match(/\{[a-zA-Z]+\}/g) || []).map(function (h) { return h.slice(1, -1); }).sort();
}

function chars(s) {
  return Array.from(String(s)).length;
}

// The source with comments removed and every string and regex literal
// emptied, so a word inside a string or a comment is not read as code.
function codeOnly(src) {
  const KEYWORDS = /^(return|typeof|case|in|of|void|delete|instanceof|new|throw|else|do)$/;
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && d === "*") {
      const e = src.indexOf("*/", i + 2);
      i = e === -1 ? src.length : e + 2;
      out += " ";
      continue;
    }
    if (c === "\"" || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out += "\"\"";
      i = j + 1;
      continue;
    }
    if (c === "/") {
      const before = out.replace(/\s+$/, "");
      const prev = before.slice(-1);
      const word = (before.match(/[\w$]+$/) || [""])[0];
      if (prev === "" || "(,=:[!&|?{};+-*%<>~^".indexOf(prev) !== -1 || KEYWORDS.test(word)) {
        let j = i + 1;
        let inClass = false;
        while (j < src.length && src[j] !== "\n") {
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
        while (j < src.length && /[a-z]/i.test(src[j])) j++;
        out += "/re/";
        i = j;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

function loadTable(src) {
  const m = src.match(/\/\* @return-strings:begin \*\/([\s\S]*?)\/\* @return-strings:end \*\//);
  if (!m) return null;
  try {
    return vm.runInNewContext("(function () {\n" + m[1] + "\nreturn { UI_STRINGS: UI_STRINGS, MECH_KEYS: MECH_KEYS };\n})()", {}, { filename: "return-strings" });
  } catch (e) {
    return null;
  }
}

function loadConfig() {
  const win = {};
  try {
    vm.runInNewContext(read(CONFIG_FILE) || "", { window: win, document: {} }, { filename: "return-config.js" });
  } catch (e) {
    return null;
  }
  return win.UltraTextGen ? win.UltraTextGen.returnConfig : null;
}

function finish() {
  const total = passed + failed;
  console.log("\n" + passed + " passed, " + failed + " failed");
  if (total < MIN_CHECKS) {
    console.log("FAIL only " + total + " checks ran (expected at least " + MIN_CHECKS + "): something was skipped");
    process.exit(1);
  }
  process.exit(failed ? 1 : 0);
}

function main() {
  const uiSrc = read(UI_FILE);
  check("return-ui.js is readable", typeof uiSrc === "string" && uiSrc.length > 0);
  if (!uiSrc) return finish();

  // ── the table ─────────────────────────────────────────────────────────
  const loaded = loadTable(uiSrc);
  check("the @return-strings block loads and defines UI_STRINGS and MECH_KEYS", !!loaded && !!loaded.UI_STRINGS && !!loaded.MECH_KEYS);
  if (!loaded || !loaded.UI_STRINGS || !loaded.MECH_KEYS) return finish();
  const T = loaded.UI_STRINGS;
  const MK = loaded.MECH_KEYS;
  const en = T.en || {};
  eq("MECH_KEYS names the six cards", Object.keys(MK).slice().sort(), MECHANISMS.slice().sort());
  const enKeys = Object.keys(en);
  const used = new Set(OPTIONAL);
  Object.keys(MK).forEach(function (m) { MK[m].forEach(function (k) { used.add(k); }); });
  const unused = enKeys.filter(function (k) { return !used.has(k); });
  check("every English string is used by a card or is a listed extra", unused.length === 0, unused.join(", "));
  const absent = Array.from(used).filter(function (k) { return !filled(en, k); });
  check("English has every string a card needs and every extra", absent.length === 0, absent.join(", "));

  const cfg = loadConfig();
  const locales = cfg && Array.isArray(cfg.locales) ? cfg.locales.slice() : [];
  check("the return config lists English and at least one pilot locale", locales.indexOf("en") !== -1 && locales.length > 1, locales.join(","));
  const pilots = locales.filter(function (l) { return l !== "en"; });

  pilots.forEach(function (lang) {
    const t = T[lang];
    check(lang + ": has a table entry", !!t);
    if (!t) return;
    const want = enKeys.filter(function (k) { return EN_ONLY.indexOf(k) === -1; });
    const missing = want.filter(function (k) { return !filled(t, k); });
    check(lang + ": every string except the English-only ones", missing.length === 0, missing.join(", "));
    const leaked = EN_ONLY.filter(function (k) { return Object.prototype.hasOwnProperty.call(t, k); });
    check(lang + ": no English-only string", leaked.length === 0, leaked.join(", "));
  });

  // "Done", "Thanks", "Not now" and "Close" serve several cards, so a card
  // counts as present when any string of its own is there, and a present
  // card must then have every string it needs.
  const users = {};
  Object.keys(MK).forEach(function (m) { MK[m].forEach(function (k) { users[k] = (users[k] || 0) + 1; }); });
  const ownKeys = function (m) { return MK[m].filter(function (k) { return users[k] === 1; }); };
  const ownless = Object.keys(MK).filter(function (m) { return ownKeys(m).length === 0; });
  check("every card has strings of its own", ownless.length === 0, ownless.join(", "));
  Object.keys(T).forEach(function (lang) {
    const t = T[lang];
    const stray = Object.keys(t).filter(function (k) { return !Object.prototype.hasOwnProperty.call(en, k); });
    check(lang + ": no key that English lacks", stray.length === 0, stray.join(", "));
    const half = Object.keys(MK).filter(function (m) {
      const started = ownKeys(m).some(function (k) { return filled(t, k); });
      return started && !MK[m].every(function (k) { return filled(t, k); });
    });
    check(lang + ": each card's strings are all there or none are", half.length === 0, half.join(", "));
  });

  // ── placeholders, dashes, lengths, names ──────────────────────────────
  const enHoles = {};
  enKeys.forEach(function (k) { enHoles[k] = holes(en[k]); });
  const wrongEn = enKeys.filter(function (k) { return JSON.stringify(enHoles[k]) !== JSON.stringify(PLACEHOLDERS[k] || []); });
  check("English placeholders are exactly the parts the card fills in", wrongEn.length === 0, wrongEn.join(", "));
  Object.keys(T).forEach(function (lang) {
    const t = T[lang];
    const keys = Object.keys(t);
    const badForm = keys.filter(function (k) { return /[{}]/.test(String(t[k]).replace(/\{[a-zA-Z]+\}/g, "")); });
    check(lang + ": placeholders are well formed (no stray brace)", badForm.length === 0, badForm.join(", "));
    const differ = keys.filter(function (k) { return JSON.stringify(holes(t[k])) !== JSON.stringify(enHoles[k] || []); });
    check(lang + ": placeholders match English key by key", differ.length === 0, differ.join(", "));
    const dashed = keys.filter(function (k) { return String(t[k]).indexOf(DASH) !== -1; });
    check(lang + ": no em dash", dashed.length === 0, dashed.join(", "));
    const padded = keys.filter(function (k) { return t[k] !== String(t[k]).trim() || /\s{2,}/.test(t[k]); });
    check(lang + ": no leading, trailing or doubled spaces", padded.length === 0, padded.join(", "));
    const longTitles = TITLES.filter(function (k) { return filled(t, k) && chars(t[k]) > 60; });
    check(lang + ": titles are at most 60 characters", longTitles.length === 0, longTitles.join(", "));
    const longButtons = BUTTONS.filter(function (k) { return filled(t, k) && chars(t[k]) > 24; });
    check(lang + ": button labels are at most 24 characters", longButtons.length === 0, longButtons.join(", "));
    if (lang !== "en") {
      const named = keys.filter(function (k) { return PRODUCT_NAMES.test(t[k]); });
      check(lang + ": names no browser or Apple product", named.length === 0, named.join(", "));
    }
  });
  const wordy = BUTTONS.filter(function (k) { return String(en[k]).trim().split(/\s+/).length > 4; });
  check("English buttons are at most four words", wordy.length === 0, wordy.join(", "));

  // ── the locale files ──────────────────────────────────────────────────
  pilots.forEach(function (lang) {
    const file = path.join(ROOT, "locales", lang + ".json");
    let json = null;
    try {
      json = JSON.parse(read(file));
    } catch (e) {
      json = null;
    }
    const block = json && json.ui && json.ui.returnCta;
    check(lang + ": locales/" + lang + ".json has ui.returnCta", !!block && typeof block === "object");
    if (!block) return;
    const t = T[lang] || {};
    const differ = Object.keys(t).filter(function (k) { return block[k] !== t[k]; });
    check(lang + ": every table value equals ui.returnCta in the locale file", differ.length === 0, differ.join(", "));
    const notInTable = Object.keys(block).filter(function (k) { return k !== "appDescription" && !Object.prototype.hasOwnProperty.call(t, k); });
    check(lang + ": ui.returnCta holds the card's strings and appDescription only", notInTable.length === 0, notInTable.join(", "));
    const dashed = Object.keys(block).filter(function (k) { return String(block[k]).indexOf(DASH) !== -1; });
    check(lang + ": no em dash in ui.returnCta", dashed.length === 0, dashed.join(", "));
    const d = block.appDescription;
    check(lang + ": appDescription is set, plain, at most 120 characters",
      typeof d === "string" && d.trim() !== "" && d === d.trim() && chars(d) <= 120 && !/[\u0000-\u001f\u007f]/.test(d),
      typeof d === "string" ? chars(d) + " characters" : typeof d);
  });

  // The sync script owns the non-English entries: in check mode it must
  // see this file, agree with it, and find nothing missing for it.
  const sync = spawnSync(process.execPath, [SYNC_FILE], { cwd: ROOT, encoding: "utf8" });
  eq("the sync script in check mode exits 0", sync.status, 0);
  check("the sync script checks return-ui.js and finds it in agreement",
    /js\/return\/return-ui\.js UI strings agree with locales\/\*\.json\./.test(sync.stdout || ""));
  check("the sync script reports no string missing for return-ui.js",
    (sync.stdout || "").indexOf("for js/return/return-ui.js") === -1);

  // ── the shipped file ──────────────────────────────────────────────────
  const win = {};
  let UI = null;
  try {
    vm.runInNewContext(uiSrc, { window: win, document: { body: {} } }, { filename: "return-ui.js" });
    UI = win.UltraTextGen ? win.UltraTextGen.returnUI : null;
  } catch (e) {
    UI = null;
  }
  check("return-ui.js registers UltraTextGen.returnUI with mount, unmount, unmountAll and hasStrings",
    !!UI && typeof UI.mount === "function" && typeof UI.unmount === "function" && typeof UI.unmountAll === "function" && typeof UI.hasStrings === "function");
  if (UI) {
    locales.forEach(function (lang) {
      MECHANISMS.forEach(function (m) {
        eq("hasStrings(" + m + ", " + lang + ")", UI.hasStrings(m, lang), lang === "en" || m !== "install_mac");
      });
    });
    eq("hasStrings: a language with no entry has none", UI.hasStrings("bookmark", "de"), false);
    eq("hasStrings: zh, as the /zh-tw/ pages ask, has none", UI.hasStrings("bookmark", "zh"), false);
    eq("hasStrings: an unknown mechanism", UI.hasStrings("pwa", "en"), false);
    eq("hasStrings: no arguments", UI.hasStrings(), false);
    eq("hasStrings: a prototype name is not a language", UI.hasStrings("bookmark", "constructor"), false);
    eq("hasStrings: a prototype name is not a mechanism", UI.hasStrings("toString", "en"), false);
    eq("mount: an unknown placement mounts nothing", UI.mount("footer", "bookmark", { stringsCode: "en", shortcut: "Ctrl + D" }), null);
    eq("mount: an unknown mechanism mounts nothing", UI.mount("inline", "pwa", { stringsCode: "en" }), null);
    eq("mount: no context, no card", UI.mount("inline", "bookmark"), null);
    eq("mount: no strings in this language, no card", UI.mount("inline", "bookmark", { stringsCode: "de", shortcut: "Ctrl + D" }), null);
    eq("mount: no language code, no card (never English by default)", UI.mount("post_success", "bookmark", { shortcut: "Ctrl + D" }), null);
    eq("mount: without return-core.js, no card", UI.mount("inline", "bookmark", { stringsCode: "en", shortcut: "Ctrl + D" }), null);
    eq("unmountAll with nothing mounted", UI.unmountAll(), false);
  }

  // ── hygiene ───────────────────────────────────────────────────────────
  const code = codeOnly(uiSrc);
  check("return-ui.js: one strict IIFE", /^\(function \(\) \{\s*""\s*;/m.test(code.replace(/^\s+/, "")) && /\}\)\(\);\s*$/.test(uiSrc));
  check("return-ui.js: no var", !/(^|[^\w$.])var\s/.test(code));
  check("return-ui.js: no import or export", !/(^|\n)\s*(import|export)\b/.test(code));
  check("return-ui.js: no eval or Function()", !/(^|[^\w$.])(eval|Function)\s*\(/.test(code));
  check("return-ui.js: never touches storage, cookies or the analytics layer",
    !/\b(localStorage|sessionStorage|indexedDB|dataLayer|cookie)\b/.test(uiSrc));
  check("return-ui.js: builds elements, never HTML strings", !/\b(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write/.test(code));
  check("return-ui.js: never cancels the bookmark key", uiSrc.indexOf("preventDefault") === -1);
  check("return-ui.js: never calls the retired bookmark APIs", !/AddFavorite|addPanel|window\.external/.test(uiSrc));
  check("return-ui.js: no history writes", !/\b(pushState|replaceState)\s*\(/.test(code));

  const css = read(CSS_FILE) || "";
  check("return.css is readable", css.length > 0);
  const sheetRule = (css.match(/\.utg-return--sheet\s*\{[^}]*\}/) || [""])[0];
  check("return.css: the sheet clears the anchor ad (--utg-anchor-h in its bottom offset)", /inset-block-end:\s*calc\(24px \+ var\(--utg-anchor-h, 0px\)\)/.test(sheetRule));
  check("return.css: the sheet sits at z-index 95", /z-index:\s*95\s*;/.test(sheetRule));
  check("return.css: the top placement sits under the header", /\.utg-return--sheet\.utg-return--top\s*\{[^}]*inset-block-start:\s*calc\(8px \+ var\(--utg-header-h, 0px\)\)/.test(css));
  check("return.css: dark mode is body.dark-mode and swaps the ink", /body\.dark-mode \.utg-return\s*\{[^}]*--utg-return-ink:/.test(css) && !/html\.dark\b/.test(css));
  check("return.css: logical properties on the inline axis", !/(^|[\s;{])(left|right|margin-left|margin-right|padding-left|padding-right|border-left|border-right)\s*:/m.test(css) && !/text-align:\s*(left|right)/.test(css));
  check("return.css: reduced motion and print rules", /@media \(prefers-reduced-motion: reduce\)/.test(css) && /@media print\s*\{\s*\.utg-return\s*\{\s*display:\s*none !important;/.test(css));
  check("return.css: a visible focus ring on every control", /\.utg-return-btn:focus-visible,\s*\.utg-return-close:focus-visible,\s*\.utg-return a:focus-visible\s*\{\s*outline:\s*2px solid var\(--accent-purple\);\s*outline-offset:\s*2px;/.test(css));
  check("return.css: 44px targets on a coarse pointer", /@media \(pointer: coarse\)\s*\{[\s\S]*?\.utg-return-btn\s*\{\s*min-height:\s*44px;[\s\S]*?\.utg-return-close::after\s*\{[^}]*inset:\s*-6px;/.test(css));
  // Korean: by default the browser breaks a line inside a word.
  check("return.css: Korean wraps between words only", /\.utg-return:lang\(ko\)\s*\{\s*word-break:\s*keep-all;/.test(css));
  // fill() puts a drawn control and the words next to it in this span.
  check("return.css: a glued run never wraps", /\.utg-return-run\s*\{\s*white-space:\s*nowrap;/.test(css) && /"utg-return-run"/.test(read(UI_FILE) || ""));

  // Every file this card adds is tracked text: nothing in it may point
  // outside this repository, and the share event keeps its one writer.
  const named = [["ultratextgen", "lab"].join("-"), ["private", "research", "repo"].join(" "), ["private", "research", "tooling"].join(" "),
    ["internal", "docs/"].join(" "), ["/t", "mp/"].join(""), ["scr", "atchpad"].join("")];
  const upperMd = new RegExp("\\b[A-Z][A-Z0-9]+([-_][A-Z0-9]+)+\\.md\\b");
  const shareEvent = ["share", "text"].join("_");
  [UI_FILE, CSS_FILE, __filename].forEach(function (file) {
    const src = read(file) || "";
    const name = path.basename(file);
    check(name + ": no em dash", src.indexOf(DASH) === -1);
    const lower = src.toLowerCase();
    const hits = named.filter(function (p) { return lower.indexOf(p.toLowerCase()) !== -1; });
    const md = src.match(upperMd);
    check(name + ": nothing points outside this repository", hits.length === 0 && !md, hits.concat(md ? [md[0]] : []).join(", "));
    check(name + ": never names the share event", src.indexOf(shareEvent) === -1);
  });

  finish();
}

main();
