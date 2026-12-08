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
     - what the strings say where a review found them wrong: Safari's
       labels kept on one line, the bookmark button naming the page, the
       visitor's own "I saved it", the follow line naming the collection;
     - behaviour, through functions sliced out of the shipped file and run
       against stand-ins for the page: the press guard, the sheet's guard
       (fit, keyboard focus, the <html> classes), settle, closing, Turn
       off, the toolbar's lists, where an in-flow card goes, Escape and
       the sheet's clock, and the phone sheet's "Show me how";
     - hygiene: one strict IIFE, const/let only, no modules, no storage or
       analytics writes, no HTML strings, nothing cancelled but a repeated
       key or an early press, nothing pointing outside this repository,
       and the stylesheet's placement rules.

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
const MIN_CHECKS = 260; // fewer than this means a block was skipped

const DASH = String.fromCharCode(0x2014);
const MECHANISMS = ["push", "install", "install_ios", "install_mac", "follow", "bookmark"];
const EN_ONLY = ["macTitle", "macStep"];
const OPTIONAL = ["iosPushNote", "toolbarTitle", "toolbarFollowing", "toolbarRecent"];
const BUTTONS = ["installButton", "done", "iosShowSteps", "copyLink", "bookmarkDone", "pushButton", "pushOff", "followButton", "unfollow", "notNow"];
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

// The source with every comment, string and regex literal turned to
// spaces (newlines kept), so a brace or a name can be found by position.
function blankCode(src) {
  const KEYWORDS = /^(return|typeof|case|in|of|void|delete|instanceof|new|throw|else|do)$/;
  const out = src.split("");
  const wipe = function (a, b) {
    for (let k = a; k < b && k < out.length; k++) if (out[k] !== "\n") out[k] = " ";
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      const e = src.indexOf("\n", i);
      const end = e === -1 ? src.length : e;
      wipe(i, end);
      i = end;
      continue;
    }
    if (c === "/" && d === "*") {
      const e = src.indexOf("*/", i + 2);
      const end = e === -1 ? src.length : e + 2;
      wipe(i, end);
      i = end;
      continue;
    }
    if (c === "\"" || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      wipe(i + 1, j);
      i = j + 1;
      continue;
    }
    if (c === "/") {
      let k = i - 1;
      while (k >= 0 && /\s/.test(out[k])) k--;
      const prev = k >= 0 ? out[k] : "";
      let w = k;
      while (w >= 0 && /[\w$]/.test(out[w])) w--;
      const word = out.slice(w + 1, k + 1).join("");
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
        wipe(i + 1, j);
        i = j;
        continue;
      }
    }
    i++;
  }
  return out.join("");
}

// `function <name>(...) { ... }` as it stands in the file, or null.
function fnSource(src, blank, name) {
  const m = new RegExp("\\n  function " + name + "\\(").exec(blank);
  if (!m) return null;
  const start = m.index + 1;
  const open = blank.indexOf("{", blank.indexOf(")", start));
  let depth = 0;
  for (let i = open; i < blank.length; i++) {
    if (blank[i] === "{") depth++;
    else if (blank[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  return null;
}

// The top-level function a position in the file sits in.
function enclosing(blank, at) {
  const re = /\n  function ([\w$]+)\(/g;
  let name = null;
  let m;
  while ((m = re.exec(blank)) !== null && m.index < at) name = m[1];
  return name;
}

// A one-line `const NAME = ...;` from the file, or null.
function constSource(src, name) {
  const m = new RegExp("^  const " + name + " = .*;.*$", "m").exec(src);
  return m ? m[0] : null;
}

// The named functions and one-line constants of the shipped file, run in
// a fresh sandbox whose globals are the stand-ins given (W, D, stubs for
// what the functions call but the check does not test). Throws when one
// is missing, so a check never passes on code that is not there.
function sliced(src, blank, fns, consts, sandbox, prelude) {
  const parts = [];
  (consts || []).forEach(function (n) {
    const s = constSource(src, n);
    if (!s) throw new Error("no const " + n + " in return-ui.js");
    parts.push(s);
  });
  fns.forEach(function (n) {
    const s = fnSource(src, blank, n);
    if (!s) throw new Error("no function " + n + "() in return-ui.js");
    parts.push(s);
  });
  const names = fns.concat((consts || []).filter(function (n) { return n !== "own"; }));
  const code = (prelude || "") + "\n" + parts.join("\n") + "\n({ " + names.join(", ") + " });";
  return vm.runInNewContext(code, sandbox || {}, { filename: "return-ui.js (sliced)" });
}

// A stand-in for the few element parts the sliced functions touch.
function fakeEl(tag, extra) {
  const classes = new Set();
  const el = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    id: "",
    textContent: "",
    hidden: false,
    isConnected: true,
    childNodes: [],
    parentNode: null,
    parentElement: null,
    attrs: {},
    listeners: [],
    focused: 0,
    selectors: [],
    rect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
    style: {
      props: {},
      setProperty: function (n, v) { this.props[n] = String(v); },
      removeProperty: function (n) { delete this.props[n]; }
    },
    classList: {
      add: function (c) { classes.add(c); },
      remove: function (c) { classes.delete(c); },
      contains: function (c) { return classes.has(c); },
      toggle: function (c, force) {
        const on = force === undefined ? !classes.has(c) : !!force;
        if (on) classes.add(c);
        else classes.delete(c);
        return on;
      }
    },
    get className() { return Array.from(classes).join(" "); },
    set className(v) {
      classes.clear();
      String(v).split(/\s+/).filter(Boolean).forEach(function (c) { classes.add(c); });
    },
    get children() { return this.childNodes.filter(function (n) { return n.nodeType === 1; }); },
    get firstChild() { return this.childNodes[0] || null; },
    setAttribute: function (n, v) { this.attrs[n] = String(v); },
    getAttribute: function (n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; },
    removeAttribute: function (n) { delete this.attrs[n]; },
    appendChild: function (c) {
      if (c.parentNode) c.parentNode.removeChild(c);
      this.childNodes.push(c);
      c.parentNode = this;
      c.parentElement = this;
      return c;
    },
    removeChild: function (c) {
      const i = this.childNodes.indexOf(c);
      if (i !== -1) this.childNodes.splice(i, 1);
      c.parentNode = null;
      c.parentElement = null;
      return c;
    },
    contains: function (n) {
      for (let x = n; x; x = x.parentNode) if (x === this) return true;
      return false;
    },
    addEventListener: function (type, fn, opts) { this.listeners.push({ type: type, fn: fn, opts: opts }); },
    removeEventListener: function () {},
    getBoundingClientRect: function () { return this.rect; },
    matches: function (sel) { return this.selectors.indexOf(sel) !== -1; },
    focus: function () { this.focused++; }
  };
  Object.keys(extra || {}).forEach(function (k) { el[k] = extra[k]; });
  return el;
}

// A check whose code could not even run fails, with the reason.
function attempt(name, fn) {
  try {
    fn();
  } catch (e) {
    check(name + " ran", false, e && e.message);
  }
}

async function attemptAsync(name, fn) {
  try {
    await fn();
  } catch (e) {
    check(name + " ran", false, e && e.message);
  }
}

// WCAG contrast of two sRGB colours, and a colour laid over another.
function contrast(a, b) {
  const lum = function (rgb) {
    const lin = function (v) {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  };
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function over(rgb, alpha, base) {
  return rgb.map(function (v, i) { return Math.round(v * alpha + base[i] * (1 - alpha)); });
}

// ── behaviour, run from the shipped file ────────────────────────────────
// Each block slices the functions it needs out of return-ui.js by name and
// runs them against small stand-ins for the page.
async function behaviour(src, blank, T) {
  const en = T.en || {};

  // A press that lands just after its target appeared was aimed at what
  // was there before: the sheet's buttons ignore presses for 500 ms after
  // it appears or moves, a swapped-in button for 400 ms. Time, not the
  // click count, decides; key presses arrive as clicks and are held too.
  attempt("the press guard", function () {
    const clock = { t: 1000 };
    const f = sliced(src, blank, ["hold", "held", "pressed", "btn", "make", "swallowRepeat"], ["SETTLE_MS", "SWAP_MS"], {
      Date: { now: function () { return clock.t; } },
      D: { createElement: function (t) { return fakeEl(t); } }
    });
    eq("press guard: a sheet that appears or moves holds its buttons 500 ms", f.SETTLE_MS, 500);
    eq("press guard: a button that takes another's place is held 400 ms", f.SWAP_MS, 400);
    const card = { closed: false, holdUntil: 0, keyed: false };
    let presses = 0;
    const b = f.btn(card, en.done, "primary", function () { presses++; });
    const click = function (detail) {
      b.listeners.filter(function (l) { return l.type === "click"; }).forEach(function (l) { l.fn({ detail: detail }); });
    };
    f.hold(card, f.SETTLE_MS); // the sheet has just slid in
    clock.t += 100;
    click(1);
    click(0);
    eq("press guard: a tap or key press 100 ms after the sheet appears does nothing", presses, 0);
    clock.t += 500;
    click(1);
    eq("press guard: a tap 600 ms after it appears counts", [presses, card.keyed], [1, false]);
    click(0);
    eq("press guard: a key press counts, and is remembered as one (a click with no count)", [presses, card.keyed], [2, true]);
    f.hold(card, f.SWAP_MS); // Unfollow has just replaced Follow
    clock.t += 80;
    click(1);
    eq("press guard: a second tap 80 ms after a swap does nothing", presses, 2);
    clock.t += 400;
    click(1);
    eq("press guard: a tap 480 ms after a swap counts", presses, 3);
    card.closed = true;
    click(1);
    eq("press guard: a closed card counts nothing", presses, 3);
    const outcome = function (o) {
      const e = Object.assign({ repeat: false, key: "", ctrlKey: false, metaKey: false, prevented: false }, o);
      e.preventDefault = function () { e.prevented = true; };
      f.swallowRepeat(e);
      return e.prevented;
    };
    eq("press guard: a held Enter or Space counts once; a first press, a held bookmark key and Tab are never cancelled",
      [outcome({ repeat: true, key: "Enter" }), outcome({ repeat: true, key: " " }), outcome({ key: "Enter" }),
        outcome({ repeat: true, key: "d", ctrlKey: true }), outcome({ repeat: true, key: "d", metaKey: true }), outcome({ repeat: true, key: "Tab" })],
      [true, true, false, false, false, false]);
  });

  // guard() is the one place that decides whether the sheet shows. While
  // it shows, <html> carries its height and its place; whenever it hides
  // or closes, both go. It hides while it cannot fit whole and while a
  // control reached by keyboard is under it; a tapped control never hides
  // it. Coming into view, or moving, holds its buttons.
  attempt("the sheet's guard", function () {
    const clock = { t: 10000 };
    const html = fakeEl("html");
    const body = fakeEl("body");
    const vars = { "--utg-anchor-h": "0px", "--utg-header-h": "0px" };
    const W = {
      innerWidth: 1280,
      innerHeight: 900,
      // <html> carries the variables; a sheet, its computed top and bottom
      getComputedStyle: function (el) {
        const laid = (el && el.laid) || {};
        return { top: laid.top || "auto", bottom: laid.bottom || "auto", getPropertyValue: function (n) { return vars[n] || ""; } };
      }
    };
    const D = { documentElement: html, body: body, activeElement: body, querySelector: function () { return null; } };
    let seenCount = 0;
    const f = sliced(src, blank,
      ["guard", "fits", "edgeOf", "focusUnder", "publish", "hold", "held", "cssPx", "anchorHeight", "headerShown", "keyboardFocused", "call"],
      ["NARROW_PX", "SETTLE_MS", "SHEET_GAP_PX", "SHEET_BOTTOM", "SHEET_TOP", "SHEET_H"], {
        Date: { now: function () { return clock.t; } },
        W: W,
        D: D,
        seen: function () { seenCount++; },
        syncTimer: function () {}
      });
    const core = { suppressed: false, isSuppressed: function () { return this.suppressed; }, overlapsAd: function () { return false; } };
    const newCard = function (root) {
      return { closed: false, root: root, core: core, more: null, fitH: 0, edge: null, atTop: false, holdUntil: 0, visible: false, place: null, placeH: "" };
    };
    const state = function (card) {
      return [card.root.hidden, card.visible, html.style.props["--utg-return-h"], html.classList.contains("utg-return-sheet-bottom"), html.classList.contains("utg-return-sheet-top")];
    };
    // 1280x900, no anchor: at the bottom, laid out 24px up, and first seen
    // mid slide-in, whose transform draws the box 8px lower.
    const root = body.appendChild(fakeEl("div", { scrollHeight: 160, offsetHeight: 162, clientHeight: 160, laid: { bottom: "24px" } }));
    root.rect = { left: 400, top: 722, right: 880, bottom: 884, width: 480, height: 162 };
    const card = newCard(root);
    f.guard(card);
    eq("guard: the sheet shows, and <html> carries its height and its place (bottom)", state(card), [false, true, "162px", true, false]);
    eq("guard: coming into view holds its buttons for 500 ms", card.holdUntil - clock.t, 500);
    clock.t += 600;
    root.rect = { left: 400, top: 714, right: 880, bottom: 876, width: 480, height: 162 }; // the slide-in is over
    f.guard(card);
    eq("guard: the slide-in ending is not a move: in place, its buttons are free", f.held(card), false);
    root.laid = { bottom: "74px" }; // an anchor ad pushed it up
    root.rect = { left: 400, top: 664, right: 880, bottom: 826, width: 480, height: 162 };
    f.guard(card);
    eq("guard: its edge moving holds its buttons again", card.holdUntil - clock.t, 500);
    // A Copy button under it, focused by keyboard, then by a tap.
    const copy = body.appendChild(fakeEl("button"));
    copy.rect = { left: 754, top: 794, right: 862, bottom: 829, width: 108, height: 35 };
    copy.selectors = [":focus-visible"];
    D.activeElement = copy;
    f.guard(card);
    eq("guard: a control reached by keyboard under it hides it, and <html> drops its height and place", state(card), [true, false, undefined, false, false]);
    copy.selectors = [];
    f.guard(card);
    eq("guard: the same control focused by a tap or click leaves it showing", state(card), [false, true, "162px", true, false]);
    copy.selectors = [":focus-visible"];
    copy.rect = { left: 754, top: 300, right: 862, bottom: 335, width: 108, height: 35 };
    f.guard(card);
    eq("guard: keyboard focus clear of it leaves it showing", card.visible, true);
    D.activeElement = body;
    // A phone with an anchor ad: under the header.
    W.innerWidth = 390;
    W.innerHeight = 844;
    vars["--utg-anchor-h"] = "100px";
    root.laid = { top: "56px" };
    root.rect = { left: 12, top: 56, right: 378, bottom: 218, width: 366, height: 162 };
    f.guard(card);
    eq("guard: under the header, <html> says top", [html.classList.contains("utg-return-sheet-top"), html.classList.contains("utg-return-sheet-bottom"), root.classList.contains("utg-return--top")], [true, false, true]);
    core.suppressed = true;
    f.guard(card);
    eq("guard: a busy page hides it, and <html> drops its height and place", state(card), [true, false, undefined, false, false]);
    core.suppressed = false;
    // 320x640 with a 424px anchor: 640 - 48 - 424 - 48 (the phone header,
    // counted while it is away) leaves 120px for a 204px sheet.
    const seenBefore = seenCount;
    const small = body.appendChild(fakeEl("div", { scrollHeight: 202, offsetHeight: 168, clientHeight: 166, laid: { top: "8px" } }));
    small.rect = { left: 12, top: 8, right: 308, bottom: 176, width: 296, height: 168 };
    const header = fakeEl("div", { offsetHeight: 48 });
    D.querySelector = function (sel) { return sel === ".header-mini" ? header : null; };
    W.innerWidth = 320;
    W.innerHeight = 640;
    vars["--utg-anchor-h"] = "424px";
    const card2 = newCard(small);
    f.guard(card2);
    eq("guard: a sheet that cannot fit whole (320x640, 424px anchor) stays hidden and is never counted as seen", [small.hidden, card2.visible, seenCount - seenBefore], [true, false, 0]);
    W.innerWidth = 390;
    W.innerHeight = 844;
    f.guard(card2);
    eq("guard: at 390x844 with the same anchor it shows", [small.hidden, card2.visible], [false, true]);
    vars["--utg-header-h"] = "48px";
    f.guard(card2);
    eq("guard: the phone header sliding in does not change the answer", card2.visible, true);
    vars["--utg-header-h"] = "0px";
    f.guard(card2);
    eq("guard: nor does it sliding away", card2.visible, true);
  });

  // ui: the line that replaces the buttons is read out once.
  attempt("settle", function () {
    const clock = { t: 5000 };
    const announced = [];
    const D = { activeElement: null, createElement: function (t) { return fakeEl(t); } };
    const f = sliced(src, blank, ["settle", "hold", "clear", "make", "focusQuietly"], ["SWAP_MS"], {
      Date: { now: function () { return clock.t; } },
      D: D,
      icon: function () { return fakeEl("svg"); },
      announce: function (t) { announced.push(t); }
    });
    const mk = function () {
      const root = fakeEl("div");
      const card = { closed: false, root: root, holdUntil: 0, schedule: null };
      card.body = root.appendChild(fakeEl("div"));
      card.status = root.appendChild(fakeEl("p"));
      card.actions = root.appendChild(fakeEl("div"));
      card.button = card.actions.appendChild(fakeEl("button"));
      return card;
    };
    const a = mk();
    D.activeElement = a.button;
    f.settle(a, en.thanks, "check");
    eq("settle: with focus in the card, the line takes focus and is not announced as well", [a.status.focused, announced.length], [1, 0]);
    const b = mk();
    D.activeElement = null;
    f.settle(b, en.thanks, "check");
    eq("settle: with focus elsewhere, the line is announced once and takes no focus", [b.status.focused, announced], [0, [en.thanks]]);
    const c = mk();
    f.settle(c, en.following, "check", [fakeEl("button")]);
    eq("settle: a button that takes the pressed one's place starts held for 400 ms", c.holdUntil - clock.t, 400);
    const d = mk();
    f.settle(d, en.thanks, "check");
    eq("settle: no new button, no hold", d.holdUntil, 0);
  });

  // Closing never throws focus at a control far off screen.
  attempt("closeCard", function () {
    const html = fakeEl("html");
    const body = fakeEl("body");
    const W = { innerWidth: 1280, innerHeight: 900, clearTimeout: function () {}, cancelAnimationFrame: function () {} };
    const D = { documentElement: html, body: body, activeElement: body };
    const close = function (placement, keyed, backTop) {
      const f = sliced(src, blank, ["closeCard", "stopTimer", "cancelFrame", "publish", "onScreen", "focusQuietly"], ["SHEET_BOTTOM", "SHEET_TOP", "SHEET_H"], { W: W, D: D }, "let current = null;");
      const root = body.appendChild(fakeEl("div"));
      const notNow = root.appendChild(fakeEl("button"));
      const back = body.appendChild(fakeEl("textarea"));
      back.rect = { left: 200, top: backTop, right: 1000, bottom: backTop + 120, width: 800, height: 120 };
      D.activeElement = notNow;
      html.classList.add("utg-return-sheet-bottom");
      html.style.setProperty("--utg-return-h", "162px");
      const card = { closed: false, placement: placement, keyed: keyed, root: root, lastOutside: back, timer: 0, timeouts: [], raf: 0, offs: [], place: "bottom", placeH: "162px" };
      f.closeCard(card);
      return { back: back.focused, gone: !root.parentNode, html: [html.classList.contains("utg-return-sheet-bottom"), html.style.props["--utg-return-h"]] };
    };
    eq("closeCard: an in-flow card closed by a click leaves focus where the browser puts it", close("inline", false, 300).back, 0);
    eq("closeCard: an in-flow card closed from the keyboard leaves focus too (the field 1,432px up stays unfocused)", close("inline", true, -1432).back, 0);
    eq("closeCard: a sheet closed by a click or tap leaves focus alone", close("post_success", false, 300).back, 0);
    eq("closeCard: a sheet answered from the keyboard hands focus back to the control before it, on screen", close("post_success", true, 300).back, 1);
    eq("closeCard: but never to one scrolled off screen", close("post_success", true, -1432).back, 0);
    const r = close("post_success", false, 300);
    eq("closeCard: the sheet leaves the page and <html> drops its height and place", [r.gone, r.html], [true, [false, undefined]]);
  });

  // Turn off: the card closes only once core says notifications are off.
  await attemptAsync("pushOff", async function () {
    const calls = [];
    const f = sliced(src, blank, ["pushOff", "call"], [], {
      busy: function () {},
      settle: function (card, text, iconName, buttons) {
        calls.push(["settle", text, (buttons || []).map(function (b) { return b.label; })]);
      },
      btn: function (card, label) { return { label: label }; },
      closeCard: function () { calls.push(["close"]); }
    });
    const answer = async function (result) {
      calls.length = 0;
      const card = { closed: false, t: en, core: { push: { unsubscribe: function () { return result; } } } };
      f.pushOff(card, {});
      await new Promise(function (r) { setTimeout(r, 0); });
      return calls.slice();
    };
    const kept = [["settle", en.pushOffError, [en.pushOff]]];
    check("pushOff: English says turning notifications off failed, in words of its own", filled(en, "pushOffError") && en.pushOffError !== en.pushError);
    eq("pushOff: notifications are off ({ ok: true }): the card closes", await answer(Promise.resolve({ ok: true })), [["close"]]);
    eq("pushOff: core could not ({ ok: false }): the card says so and keeps Turn off", await answer(Promise.resolve({ ok: false, reason: "error" })), kept);
    eq("pushOff: core failed outright: the same", await answer(Promise.reject(new Error("network"))), kept);
    eq("pushOff: no answer: the same", await answer(undefined), kept);
  });

  attempt("toolbarLinks", function () {
    const f = sliced(src, blank, ["toolbarLinks", "filled", "isText"], ["LINKS_MAX", "own"], {});
    const ctx = {
      path: "/pt/library/simbolos-discord/",
      followed: [{ href: "/pt/library/simbolos-roblox/", label: "Simbolos do Roblox" }],
      recent: [{ p: "/pt/library/simbolos-roblox/", n: "Simbolos do Roblox" }, { p: "/pt/library/simbolos-minecraft/", n: "Simbolos do Minecraft" }]
    };
    const links = f.toolbarLinks({ t: en, ctx: ctx });
    const hrefs = function (list) { return list.map(function (x) { return x.href; }); };
    eq("toolbar: a followed page is listed once, under Following, and not again under Recent",
      links ? [hrefs(links.followed), hrefs(links.recent)] : null,
      [["/pt/library/simbolos-roblox/"], ["/pt/library/simbolos-minecraft/"]]);
  });

  // A symbol page's "browse the full set" line stays with its section.
  attempt("candidates", function () {
    const place = function (withLink) {
      const body = fakeEl("body");
      const section = fakeEl("section");
      section.selectors = ["section.mood-explainers"];
      section.rect = { left: 0, top: 900, right: 800, bottom: 1500, width: 800, height: 600 };
      const link = fakeEl("p");
      link.selectors = ["p.symbol-collection-link"];
      link.rect = { left: 0, top: 1500, right: 800, bottom: 1540, width: 800, height: 40 };
      const divider = fakeEl("div");
      const list = withLink ? [section, link, divider] : [section, divider];
      list.forEach(function (el, i) {
        body.appendChild(el);
        el.previousElementSibling = list[i - 1] || null;
        el.nextElementSibling = list[i + 1] || null;
        el.nextSibling = list[i + 1] || null;
      });
      const f = sliced(src, blank, ["candidates", "after", "before", "nextShown", "prevShown", "rendered"], ["NOT_RENDERED", "ROOT_ID", "LIVE_ID", "COLLECTION_LINK"], {
        D: {
          getElementById: function () { return null; },
          querySelectorAll: function (sel) { return sel === "section.mood-explainers" ? [section] : []; },
          querySelector: function () { return null; }
        }
      });
      const spot = f.candidates()[0];
      return spot ? [spot.prev === link ? "link" : spot.prev === section ? "section" : "other", spot.before === divider, spot.y] : null;
    };
    eq("candidates: on a symbol page the card goes after the section's 'browse the full set' line, never between", place(true), ["link", true, 1540]);
    eq("candidates: a section with no such line keeps the card right after it", place(false), ["section", true, 1500]);
  });

  // Escape closes the sheet from anywhere but a text field; the clock waits
  // while the visitor moves through the page by keyboard.
  attempt("startSheet", function () {
    const clock = { t: 50000 };
    const body = fakeEl("body");
    const D = fakeEl("#document");
    D.documentElement = fakeEl("html");
    D.body = body;
    D.activeElement = body;
    const W = fakeEl("#window");
    const run = function () {
      const reg = [];
      const dismissed = [];
      const f = sliced(src, blank, ["startSheet", "held", "isTextField", "keyboardFocused", "pointed"], ["NAV_KEYS", "LIVE_ID"], {
        Date: { now: function () { return clock.t; } },
        W: W,
        D: D,
        on: function (card, target, type, fn, opts) { reg.push({ target: target, type: type, fn: fn, opts: opts }); },
        frame: function () { return 0; },
        guard: function () {},
        syncTimer: function () {},
        dismiss: function (card) { dismissed.push(card); }
      });
      const root = body.appendChild(fakeEl("div"));
      const card = { closed: false, root: root, visible: true, holdUntil: 0, keyNav: false, px: null, py: null, more: null, offs: [] };
      f.startSheet(card);
      const find = function (target, type, capture) {
        return reg.filter(function (r) { return r.target === target && r.type === type && !!(r.opts === true || (r.opts && r.opts.capture)) === capture; })[0];
      };
      return { card: card, root: root, reg: reg, dismissed: dismissed, find: find };
    };
    const key = function (o) {
      return Object.assign({ key: "Escape", target: fakeEl("button"), defaultPrevented: false, isComposing: false, keyCode: 27, ctrlKey: false, metaKey: false, altKey: false }, o);
    };
    const s = run();
    const escape = s.find(D, "keydown", false);
    check("startSheet: Escape is heard on the document while the sheet shows, not only inside it", !!escape && !s.reg.some(function (r) { return r.target === s.root && r.type === "keydown"; }));
    escape.fn(key({}));
    eq("startSheet: Escape from a page control closes the sheet (one dismissal)", s.dismissed.length, 1);
    escape.fn(key({ key: "Esc" }));
    eq("startSheet: so does the old name of the key", s.dismissed.length, 2);
    [key({ target: fakeEl("textarea") }), key({ target: fakeEl("input") }), key({ target: fakeEl("select") }), key({ target: fakeEl("div", { isContentEditable: true }) }),
      key({ isComposing: true }), key({ keyCode: 229 }), key({ defaultPrevented: true }), key({ key: "Enter" })].forEach(function (e) { escape.fn(e); });
    eq("startSheet: Escape in a text field, while composing or already handled does nothing (nor does another key)", s.dismissed.length, 2);
    s.card.visible = false;
    escape.fn(key({}));
    s.card.visible = true;
    s.card.holdUntil = clock.t + 500;
    escape.fn(key({}));
    s.card.holdUntil = 0;
    eq("startSheet: Escape while the sheet is hidden, or in its first half second, does nothing", s.dismissed.length, 2);
    const nav = s.find(D, "keydown", true);
    const down = s.find(D, "pointerdown", true);
    const move = s.find(D, "pointermove", true);
    eq("startSheet: the clock runs at first when focus was not moved by keyboard", s.card.keyNav, false);
    nav.fn(key({ key: "a", target: fakeEl("textarea") }));
    nav.fn(key({ key: "Enter", target: fakeEl("textarea") }));
    nav.fn(key({ key: " ", target: fakeEl("input") }));
    eq("startSheet: typing in a field is not moving through the page", s.card.keyNav, false);
    nav.fn(key({ key: "Tab" }));
    eq("startSheet: Tab through the page makes the clock wait", s.card.keyNav, true);
    move.fn({ clientX: 10, clientY: 10 });
    move.fn({ clientX: 11, clientY: 11 });
    eq("startSheet: a pointer resting in place does not start it again", s.card.keyNav, true);
    move.fn({ clientX: 40, clientY: 11 });
    eq("startSheet: a pointer that moves starts it again", s.card.keyNav, false);
    nav.fn(key({ key: "Tab", target: fakeEl("textarea") }));
    eq("startSheet: Tab out of a field counts as moving through the page", s.card.keyNav, true);
    down.fn({ clientX: 40, clientY: 11 });
    eq("startSheet: a press starts it again", s.card.keyNav, false);
    nav.fn(key({ key: "Tab", ctrlKey: true }));
    nav.fn(key({ key: "ArrowDown", altKey: true }));
    eq("startSheet: browser shortcuts (Ctrl+Tab, Alt+Arrow) are not page navigation", s.card.keyNav, false);
    const pressedCopy = fakeEl("button");
    pressedCopy.selectors = [":focus-visible"];
    D.activeElement = pressedCopy;
    eq("startSheet: when Copy was pressed with the keyboard, the clock waits from the start", run().card.keyNav, true);
    D.activeElement = body;
  });

  attempt("syncTimer", function () {
    const set = [];
    const f = sliced(src, blank, ["syncTimer", "stopTimer", "call"], [], {
      W: { setTimeout: function (fn, ms) { set.push(ms); return set.length; }, clearTimeout: function () {} },
      closeCard: function () {}
    });
    const base = function (o) {
      return Object.assign({ placement: "post_success", closed: false, visible: true, hover: false, focusIn: false, pending: false, keyNav: false, reading: false, timer: 0, timerAt: 0, remaining: 20000 }, o);
    };
    const runs = function (o) {
      const card = base(o);
      f.syncTimer(card);
      return card.timer !== 0;
    };
    eq("sheet clock: runs while the sheet shows and nothing holds it", runs({}), true);
    eq("sheet clock: waits while the visitor moves through the page by keyboard", runs({ keyNav: true }), false);
    eq("sheet clock: waits while the visitor reads steps they opened", runs({ reading: true }), false);
    const card = base({});
    f.syncTimer(card);
    card.keyNav = true;
    f.syncTimer(card);
    eq("sheet clock: keyboard navigation stops a running clock", card.timer, 0);
  });

  // The phone sheet opens the iPhone steps from one "Show me how" line.
  attempt("writeBody", function () {
    const clock = { t: 70000 };
    const reg = [];
    const media = { phone: true, asked: [] };
    const f = sliced(src, blank, ["writeBody", "disclosure", "fill", "glyph", "make", "matchesQuery", "filled", "held"], ["PHONE_QUERY", "GLUE_AFTER", "GLUE_BEFORE", "GLUE_END", "own"], {
      Date: { now: function () { return clock.t; } },
      D: {
        createElement: function (t) { return fakeEl(t); },
        createTextNode: function (s) { return { nodeType: 3, textContent: String(s), parentNode: null }; }
      },
      W: { matchMedia: function (q) { media.asked.push(q); return { matches: media.phone }; } },
      icon: function () { return fakeEl("svg"); },
      keys: function () { return fakeEl("kbd"); },
      on: function (card, target, type, fn) { reg.push({ target: target, type: type, fn: fn }); }
    });
    const header = read(path.join(ROOT, "header.js")) || "";
    const site = (header.match(/const COMPACT_HEADER_QUERY = "([^"]+)";/) || [])[1];
    eq("writeBody: the sheet's phone layout is the site's (header.js COMPACT_HEADER_QUERY)", f.PHONE_QUERY, site);
    const card = function (placement) {
      return { placement: placement, mech: "install_ios", t: en, ctx: {}, body: fakeEl("div"), more: null, holdUntil: 0, offs: [] };
    };
    const phone = card("post_success");
    f.writeBody(phone);
    const details = phone.body.children[0];
    const summary = details ? details.children[0] : null;
    eq("writeBody: on a phone the sheet holds the iPhone steps in one disclosure",
      [phone.body.children.length, details && details.tagName, details && details.className, phone.more === details], [1, "DETAILS", "utg-return-more", true]);
    eq("writeBody: its line reads iosShowSteps", [summary && summary.tagName, summary && summary.textContent], ["SUMMARY", en.iosShowSteps]);
    eq("writeBody: the steps and the No Share button note open from it",
      details ? details.children.slice(1).map(function (p) { return p.className; }) : null, ["utg-return-steps utg-return-glyphs", "utg-return-note utg-return-glyphs"]);
    const open = reg.filter(function (r) { return r.target === summary && r.type === "click"; })[0];
    const press = function () {
      const e = { prevented: false };
      e.preventDefault = function () { e.prevented = true; };
      open.fn(e);
      return e.prevented;
    };
    phone.holdUntil = clock.t + 500;
    const early = press();
    phone.holdUntil = 0;
    eq("writeBody: 'Show me how' pressed while the sheet's buttons are held does not open; later it does", [early, press()], [true, false]);
    const inline = card("inline");
    f.writeBody(inline);
    eq("writeBody: the in-flow card on a phone shows the steps as they are", inline.body.children.map(function (n) { return n.tagName; }), ["P", "P"]);
    media.phone = false;
    const wide = card("post_success");
    f.writeBody(wide);
    eq("writeBody: the sheet on a wider screen shows the steps as they are", wide.body.children.map(function (n) { return n.tagName; }), ["P", "P"]);
  });

  // A control drawn in the steps is decoration where the words after it
  // name it, no-break spaces and all.
  attempt("glyph", function () {
    const f = sliced(src, blank, ["glyph", "make"], [], {
      D: { createElement: function (t) { return fakeEl(t); } },
      icon: function () { return fakeEl("svg"); }
    });
    const named = f.glyph("add", en.addIcon, " Add to Home Screen.");
    eq("glyph: named by the words after it, joined by no-break spaces: decoration only",
      [named.getAttribute("aria-hidden"), named.getAttribute("role"), named.getAttribute("aria-label")], ["true", null, null]);
    const unnamed = f.glyph("add", "cuadro con un signo más", ".");
    eq("glyph: not named by the words: it carries its description",
      [unnamed.getAttribute("aria-hidden"), unnamed.getAttribute("role"), unnamed.getAttribute("aria-label")], [null, "img", "cuadro con un signo más"]);
  });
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

async function main() {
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

  // ── what the strings say ──────────────────────────────────────────────
  // A label Safari shows, quoted on the card, stays on one line.
  check("English quotes Safari's 'Add to Home Screen' with no-break spaces", String(en.iosSteps).indexOf("Add to Home Screen") !== -1 && String(en.iosSteps).indexOf("Add to Home Screen") === -1);
  check("English quotes Safari's 'Add to Dock' with no-break spaces", String(en.macStep).indexOf("Add to Dock") !== -1);
  check("ko: the title keeps Home Screen (홈 화면) on one line", !!T.ko && String(T.ko.iosTitle).indexOf("홈 화면") !== -1);
  // The bookmark card's main button copies this page's link, a few pixels
  // from the page's own Copy link buttons, which copy other links: it says
  // so, and never reads the same as theirs.
  const PAGE_WORD = { en: /\bpage\b/i, es: /página/i, id: /halaman/i, ko: /페이지/, pt: /página/i, ru: /страниц/i };
  const explorer = read(path.join(ROOT, "symbol-explorer.js")) || "";
  const pageCopy = function (lang) {
    if (lang === "en") return (explorer.match(/copyLink: "([^"]+)"/) || [])[1] || null;
    try {
      const j = JSON.parse(read(path.join(ROOT, "locales", lang + ".json")));
      return j.ui && j.ui.shareResult && typeof j.ui.shareResult.copyLink === "string" ? j.ui.shareResult.copyLink : null;
    } catch (e) {
      return null;
    }
  };
  locales.forEach(function (lang) {
    const t = T[lang] || {};
    const word = PAGE_WORD[lang];
    check(lang + ": the bookmark card's copyLink names the page", !!word && word.test(String(t.copyLink)), String(t.copyLink));
    const theirs = pageCopy(lang);
    check(lang + ": copyLink differs from the page's own Copy link label", theirs === null || t.copyLink !== theirs, theirs || "");
  });
  // "I saved it" is the visitor's own report, never a line that sounds like
  // the site confirming a bookmark it cannot see.
  eq("ru: bookmarkDone is the visitor's own report", T.ru && T.ru.bookmarkDone, "У меня уже в закладках");
  eq("ko: bookmarkDone is the visitor's own report", T.ko && T.ko.bookmarkDone, "이미 저장해 두었습니다");
  // The follow line names what it keeps: the title names only the
  // collection (often plural), so a pronoun there has nothing to refer to.
  check("es: followBodyList names the collection, with no dangling pronoun", !!T.es && !/^(La|Lo|Las|Los)\s/.test(T.es.followBodyList) && T.es.followBodyList.indexOf("esta colección") !== -1, T.es && T.es.followBodyList);
  check("ru: followBodyList names the collection, with no dangling pronoun", !!T.ru && !/(^|\s)(её|его|их)(\s|$)/.test(T.ru.followBodyList) && T.ru.followBodyList.indexOf("эту подборку") !== -1, T.ru && T.ru.followBodyList);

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

  // ── behaviour ─────────────────────────────────────────────────────────
  const blank = blankCode(uiSrc);
  await behaviour(uiSrc, blank, T);

  // ── hygiene ───────────────────────────────────────────────────────────
  const code = codeOnly(uiSrc);
  check("return-ui.js: one strict IIFE", /^\(function \(\) \{\s*""\s*;/m.test(code.replace(/^\s+/, "")) && /\}\)\(\);\s*$/.test(uiSrc));
  check("return-ui.js: no var", !/(^|[^\w$.])var\s/.test(code));
  check("return-ui.js: no import or export", !/(^|\n)\s*(import|export)\b/.test(code));
  check("return-ui.js: no eval or Function()", !/(^|[^\w$.])(eval|Function)\s*\(/.test(code));
  check("return-ui.js: never touches storage, cookies or the analytics layer",
    !/\b(localStorage|sessionStorage|indexedDB|dataLayer|cookie)\b/.test(uiSrc));
  check("return-ui.js: builds elements, never HTML strings", !/\b(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write/.test(code));
  // Nothing the visitor presses is cancelled, the bookmark key above all,
  // with two exceptions: the repeats of a held Enter or Space inside the
  // card (swallowRepeat), and "Show me how" pressed while the sheet's
  // buttons are held (disclosure). Comments and strings do not count.
  const cancels = [];
  for (let at = blank.indexOf("preventDefault"); at !== -1; at = blank.indexOf("preventDefault", at + 1)) cancels.push(enclosing(blank, at));
  eq("return-ui.js: cancels only a held Enter or Space repeating and 'Show me how' pressed while held; never the bookmark key", cancels, ["swallowRepeat", "disclosure"]);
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
  check("return.css: a visible focus ring on every control", /\.utg-return-more > summary:focus-visible,\s*\.utg-return-btn:focus-visible,\s*\.utg-return-close:focus-visible,\s*\.utg-return a:focus-visible\s*\{\s*outline:\s*2px solid var\(--accent-purple\);\s*outline-offset:\s*2px;/.test(css));
  check("return.css: 44px targets on a coarse pointer", /@media \(pointer: coarse\)\s*\{[\s\S]*?\.utg-return-btn\s*\{\s*min-height:\s*44px;[\s\S]*?\.utg-return-close::after\s*\{[^}]*inset:\s*-6px;/.test(css));
  // Korean: by default the browser breaks a line inside a word.
  check("return.css: Korean wraps between words only", /\.utg-return:lang\(ko\)\s*\{\s*word-break:\s*keep-all;/.test(css));
  // fill() puts a drawn control and the words next to it in this span.
  check("return.css: a glued run never wraps", /\.utg-return-run\s*\{\s*white-space:\s*nowrap;/.test(css) && /"utg-return-run"/.test(read(UI_FILE) || ""));
  // The sheet while it shows (see publish in return-ui.js): the two files
  // name the same <html> classes and height.
  const constOf = function (name) {
    const s = constSource(uiSrc, name);
    const m = s ? s.match(/= "([^"]*)";/) : null;
    return m ? m[1] : null;
  };
  const sheetBottom = constOf("SHEET_BOTTOM");
  const sheetTop = constOf("SHEET_TOP");
  const sheetH = constOf("SHEET_H");
  check("return-ui.js and return.css name the same <html> classes and height for the sheet",
    sheetBottom === "utg-return-sheet-bottom" && sheetTop === "utg-return-sheet-top" && sheetH === "--utg-return-h" &&
    css.indexOf("html." + sheetBottom + " {") !== -1 && css.indexOf("html." + sheetTop + " {") !== -1, [sheetBottom, sheetTop, sheetH].join(", "));
  // Room for a 2px focus ring drawn 2px out: the sheet's own offset (24px
  // above the anchor, 8px under the header) plus at least 4px.
  const padBottom = css.match(/html\.utg-return-sheet-bottom\s*\{\s*scroll-padding-bottom:\s*calc\(var\(--utg-return-h, 0px\) \+ var\(--utg-anchor-h, 0px\) \+ (\d+)px\);\s*\}/);
  check("return.css: at the bottom, a control reached by keyboard scrolls clear of the sheet and its focus ring (scroll-padding-bottom)", !!padBottom && Number(padBottom[1]) >= 28, padBottom ? padBottom[1] + "px" : "no rule");
  const bodyPad = css.match(/html\.utg-return-sheet-bottom body\s*\{\s*padding-bottom:\s*calc\(var\(--utg-return-h, 0px\) \+ var\(--utg-anchor-h, 0px\) \+ (\d+)px\);\s*\}/);
  check("return.css: at the bottom, the page's last lines can scroll above the sheet (body padding-bottom)", !!bodyPad && !!padBottom && bodyPad[1] === padBottom[1]);
  const padTop = css.match(/html\.utg-return-sheet-top\s*\{\s*scroll-padding-top:\s*calc\(var\(--utg-header-h, 0px\) \+ var\(--utg-return-h, 0px\) \+ (\d+)px\);\s*\}/);
  check("return.css: under the header, a control reached by keyboard scrolls clear of the sheet (scroll-padding-top)", !!padTop && Number(padTop[1]) >= 12, padTop ? padTop[1] + "px" : "no rule");
  check("return.css: the top placement adds no body padding", !/html\.utg-return-sheet-top body\s*\{/.test(css));
  check("return.css: the copy toasts show above a bottom sheet, not over its buttons",
    /html\.utg-return-sheet-bottom \.copy-toast,\s*html\.utg-return-sheet-bottom \.symbol-toast,\s*html\.utg-return-sheet-bottom \.pt-toast\s*\{\s*bottom:\s*calc\(24px \+ var\(--utg-anchor-h, 0px\) \+ var\(--utg-return-h, 0px\) \+ 8px\);\s*\}/.test(css));
  // In dark mode the sheet floats over cards of its own colour: its edge
  // must stand out from them.
  const darkRule = (css.match(/body\.dark-mode \.utg-return\s*\{[^}]*\}/) || [""])[0];
  const edge = darkRule.match(/--utg-return-edge:\s*rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)/);
  const card = [0x1e, 0x29, 0x3b];
  const edgeRatio = edge ? contrast(over([Number(edge[1]), Number(edge[2]), Number(edge[3])], Number(edge[4]), card), card) : 0;
  check("return.css: in dark mode the sheet's edge is at least 3:1 against the dark cards (#1e293b)", edgeRatio >= 3, edgeRatio.toFixed(2) + ":1");
  check("return.css: the sheet's border is that edge", /border-color:\s*var\(--utg-return-edge\)/.test(sheetRule) && /\.utg-return\s*\{[^}]*--utg-return-edge:\s*var\(--border-light\)/.test(css));
  // In flow: as wide as a generator column, and evenly spaced after results.
  check("return.css: in a generator page's column (main.container) the card takes its full width",
    /main\.container > \.utg-return--inline,\s*main\.container > \.utg-return--toolbar\s*\{\s*width:\s*100%;\s*\}/.test(css));
  check("return.css: right after the results grid (32px of its own padding) the card's top margin is 1rem",
    /#resultsGrid \+ \.utg-return--inline,\s*#resultsGrid \+ \.utg-return--toolbar\s*\{\s*margin-block-start:\s*1rem;\s*\}/.test(css));
  // "Show me how": a 44px target on a coarse pointer (one 0.9rem line at
  // 1.55 is 22.3px, plus 11px above and below).
  check("return.css: 'Show me how' is a 44px target on a coarse pointer", /@media \(pointer: coarse\)\s*\{[\s\S]*?\.utg-return-more > summary\s*\{\s*padding-block:\s*11px;/.test(css) &&
    /\.utg-return-more > summary\s*\{\s*padding-block:\s*7px;[^}]*font-size:\s*0\.9rem;[^}]*line-height:\s*1\.55;/.test(css));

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

main().catch(function (e) {
  console.log("FAIL the test itself threw: " + (e && e.stack ? e.stack : e));
  process.exit(1);
});
