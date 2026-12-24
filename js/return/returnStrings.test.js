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
     - what the strings say where they were once wrong: Safari's
       labels kept on one line, the bookmark button naming the page, the
       visitor's own "I saved it", the follow line naming the collection;
     - behaviour, through functions sliced out of the shipped file and run
       against stand-ins for the page: the press guard, the sheet's guard
       (fit, keyboard focus, the <html> classes), where the sheet starts
       under the header and below what a page pins at the top, the
       generator's own controls, settle, closing, Follow coming back, the
       card's keys, the close button, Turn off, the toolbar's lists, where
       an in-flow card goes, Escape, what makes the guard look again and
       the sheet's clock, and the phone sheet's "Show me how";
     - hygiene: one strict IIFE, const/let only, no modules, no storage or
       analytics writes, no HTML strings, nothing cancelled but a repeated
       key or an early press, nothing pointing outside this repository,
       and the stylesheet's placement rules;
     - the pilot pages: every element they pin near the top of the screen
       (sticky or fixed with a top offset, in the stylesheets they link or
       their own <style> blocks) is one the sheet starts below (PINNED_TOP)
       or already keeps clear of.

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
const MIN_CHECKS = 340; // fewer than this means a block was skipped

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
const failures = [];

function check(name, ok, detail) {
  if (ok) {
    passed++;
    console.log("PASS " + name);
  } else {
    failed++;
    const line = "FAIL " + name + (detail ? "  (" + detail + ")" : "");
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
    querySelector: function () { return null; },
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

// A selector list split at its top-level commas (none inside :not() or []).
function splitSelectors(list) {
  const out = [];
  let depth = 0;
  let cur = "";
  Array.from(list).forEach(function (ch) {
    if (ch === "(" || ch === "[") depth++;
    else if ((ch === ")" || ch === "]") && depth > 0) depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  });
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// Every selector of a stylesheet that pins an element near the top of the
// screen: in some rule it is position sticky or fixed, and in some rule it
// has a top offset other than auto (top, inset-block-start, or the first
// value of inset or inset-block). Rules are read at any depth (inside
// @media too); comments are left out.
function topPinnedSelectors(css) {
  const seen = {};
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const prelude = m[1].trim();
    if (!prelude || prelude.charAt(0) === "@") continue;
    const decls = {};
    m[2].split(";").forEach(function (d) {
      const i = d.indexOf(":");
      if (i !== -1) decls[d.slice(0, i).trim().toLowerCase()] = d.slice(i + 1).replace(/!important/i, "").trim().toLowerCase();
    });
    const first = function (v) { return typeof v === "string" ? v.split(/\s+/)[0] : ""; };
    const pins = ["sticky", "-webkit-sticky", "fixed"].indexOf(decls.position) !== -1;
    const offset = [decls.top, decls["inset-block-start"], first(decls.inset), first(decls["inset-block"])].some(function (v) {
      return typeof v === "string" && v !== "" && v !== "auto";
    });
    if (!pins && !offset) continue;
    splitSelectors(prelude).forEach(function (sel) {
      const s = seen[sel] || (seen[sel] = { pins: false, offset: false });
      s.pins = s.pins || pins;
      s.offset = s.offset || offset;
    });
  }
  return Object.keys(seen).filter(function (sel) { return seen[sel].pins && seen[sel].offset; });
}

// What a selector's subject (its last compound) names: classes, ids and a
// type, leaving out what sits inside parentheses or brackets.
function subjectOf(sel) {
  let flat = String(sel).replace(/\[[^\]]*\]/g, "");
  while (/\([^()]*\)/.test(flat)) flat = flat.replace(/\([^()]*\)/g, "");
  const parts = flat.split(/\s*[\s>+~]\s*/).filter(Boolean);
  const last = parts.length ? parts[parts.length - 1] : "";
  return {
    classes: (last.match(/\.[\w-]+/g) || []).map(function (c) { return c.slice(1); }),
    ids: (last.match(/#[\w-]+/g) || []).map(function (c) { return c.slice(1); }),
    tag: ((last.match(/^[a-z][\w-]*/i) || [""])[0]).toLowerCase()
  };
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

  // The functions guard() runs, and stand-ins for the page they read: <html>
  // carries the variables; a sheet, its computed top and bottom. Under the
  // header its top is where guard() placed it (return.css reads
  // --utg-return-top, set on the sheet); elsewhere `laid` says.
  const GUARD_FNS = ["guard", "fits", "edgeOf", "focusUnder", "publish", "placeAt", "topAt", "startBelow", "stuck", "closedHeight", "bandOf",
    "controlUnder", "hold", "held", "cssPx", "anchorHeight", "headerShown", "headerInView", "keyboardFocused", "call"];
  const GUARD_CONSTS = ["NARROW_PX", "SETTLE_MS", "SHEET_GAP_PX", "TOP_GAP_PX", "SHEET_BOTTOM", "SHEET_TOP", "SHEET_H", "SHEET_Y", "CONTROL_BAND", "PINNED_TOP"];
  // An element's `laid` gives its computed position, top and bottom.
  const guardPage = function (vars) {
    return {
      innerWidth: 1280,
      innerHeight: 900,
      getComputedStyle: function (el) {
        const laid = (el && el.laid) || {};
        const at = el && el.classList && el.classList.contains("utg-return--top") ? el.style.props["--utg-return-top"] : "";
        return { position: laid.position || "static", top: at || laid.top || "auto", bottom: laid.bottom || "auto", getPropertyValue: function (n) { return vars[n] || ""; } };
      }
    };
  };

  // guard() is the one place that decides whether the sheet shows. While
  // it shows, <html> carries its height and its place; whenever it hides
  // or closes, both go. It hides while it cannot fit whole and while a
  // control reached by keyboard is under it; a tapped control never hides
  // it. Coming into view, or moving, holds its buttons. Under the header it
  // starts 8px below whatever of the header is on screen.
  attempt("the sheet's guard", function () {
    const clock = { t: 10000 };
    const html = fakeEl("html");
    const body = fakeEl("body");
    const vars = { "--utg-anchor-h": "0px", "--utg-header-h": "0px" };
    const W = guardPage(vars);
    // The phone header's bar and the full header, when the test adds them.
    const parts = { mini: null, header: null };
    const D = {
      documentElement: html,
      body: body,
      activeElement: body,
      querySelector: function (sel) { return sel === ".header-mini" ? parts.mini : sel === "header.header" ? parts.header : null; },
      querySelectorAll: function () { return []; }
    };
    let seenCount = 0;
    const f = sliced(src, blank, GUARD_FNS, GUARD_CONSTS, {
      Date: { now: function () { return clock.t; } },
      W: W,
      D: D,
      seen: function () { seenCount++; },
      syncTimer: function () {}
    });
    const core = { suppressed: false, isSuppressed: function () { return this.suppressed; }, overlapsAd: function () { return false; } };
    const newCard = function (root) {
      return { closed: false, root: root, core: core, more: null, fitH: 0, edge: null, atTop: false, holdUntil: 0, visible: false, at: "", place: null, placeH: "", placeY: "" };
    };
    // [hidden, showing, <html>'s height, bottom class, top class, <html>'s start]
    const state = function (card) {
      return [card.root.hidden, card.visible, html.style.props["--utg-return-h"], html.classList.contains("utg-return-sheet-bottom"),
        html.classList.contains("utg-return-sheet-top"), html.style.props["--utg-return-top"]];
    };
    // 1280x900, no anchor: at the bottom, laid out 24px up, and first seen
    // mid slide-in, whose transform draws the box 8px lower.
    const root = body.appendChild(fakeEl("div", { scrollHeight: 160, offsetHeight: 162, clientHeight: 160, laid: { bottom: "24px" } }));
    root.rect = { left: 400, top: 722, right: 880, bottom: 884, width: 480, height: 162 };
    const card = newCard(root);
    f.guard(card);
    eq("guard: the sheet shows, and <html> carries its height and its place (bottom), with no start", state(card), [false, true, "162px", true, false, undefined]);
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
    eq("guard: a control reached by keyboard under it hides it, and <html> drops its height and place", state(card), [true, false, undefined, false, false, undefined]);
    copy.selectors = [];
    f.guard(card);
    eq("guard: the same control focused by a tap or click leaves it showing", state(card), [false, true, "162px", true, false, undefined]);
    copy.selectors = [":focus-visible"];
    copy.rect = { left: 754, top: 300, right: 862, bottom: 335, width: 108, height: 35 };
    f.guard(card);
    eq("guard: keyboard focus clear of it leaves it showing", card.visible, true);
    D.activeElement = body;
    // A phone with an anchor ad: under the header, here the phone header's
    // bar (48px, slid in), so it starts 8px under that, at 56px.
    W.innerWidth = 390;
    W.innerHeight = 844;
    vars["--utg-anchor-h"] = "100px";
    vars["--utg-header-h"] = "48px";
    root.rect = { left: 12, top: 56, right: 378, bottom: 218, width: 366, height: 162 };
    f.guard(card);
    eq("guard: under the header, <html> says top and where it starts (8px under the 48px bar), and so does the sheet",
      [state(card), root.classList.contains("utg-return--top"), root.style.props["--utg-return-top"]], [[false, true, "162px", false, true, "56px"], true, "56px"]);
    core.suppressed = true;
    f.guard(card);
    eq("guard: a busy page hides it, and <html> drops its height, place and start", state(card), [true, false, undefined, false, false, undefined]);
    core.suppressed = false;
    clock.t += 600;
    f.guard(card);
    eq("guard: shown again where it was, it holds its buttons 500 ms again", [card.visible, card.holdUntil - clock.t], [true, 500]);
    vars["--utg-header-h"] = "0px";
    // 320x640 with a 424px anchor: 640 - 48 - 424 - 48 (the phone header,
    // counted while it is away) leaves 120px for a 204px sheet.
    const seenBefore = seenCount;
    const small = body.appendChild(fakeEl("div", { scrollHeight: 202, offsetHeight: 168, clientHeight: 166 }));
    small.rect = { left: 12, top: 8, right: 308, bottom: 176, width: 296, height: 168 };
    parts.mini = fakeEl("div", { offsetHeight: 48 });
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
    // 390x700 with the same anchor: 700 - 48 - 424 - 48 leaves 180px, too
    // little whether the phone header shows or not. Counting the header only
    // while it shows would find 228px with it away, and the sheet would
    // come and go as it slides.
    W.innerHeight = 700;
    f.guard(card2);
    const away = card2.visible;
    vars["--utg-header-h"] = "48px";
    f.guard(card2);
    eq("guard: at 390x700 (180px of room for 204px) it stays hidden, the phone header away and shown", [away, card2.visible], [false, false]);
    vars["--utg-header-h"] = "0px";
  });

  // On a phone the full header scrolls with the page, drawn above the
  // sheet (z-index 100 over 95), and nothing publishes its height. Under
  // the header the sheet starts 8px below whatever of it is on screen, and
  // <html> carries that start for scroll-padding-top. Below it the sheet
  // must still fit whole, or it stays hidden.
  attempt("the sheet under the header", function () {
    const clock = { t: 20000 };
    const html = fakeEl("html");
    const body = fakeEl("body");
    const vars = { "--utg-anchor-h": "100px", "--utg-header-h": "0px" };
    const W = guardPage(vars);
    W.innerWidth = 390;
    W.innerHeight = 844;
    const header = fakeEl("header");
    const mini = fakeEl("div", { offsetHeight: 48 });
    const D = {
      documentElement: html,
      body: body,
      activeElement: body,
      querySelector: function (sel) { return sel === ".header-mini" ? mini : sel === "header.header" ? header : null; },
      querySelectorAll: function () { return []; }
    };
    const f = sliced(src, blank, GUARD_FNS, GUARD_CONSTS, {
      Date: { now: function () { return clock.t; } },
      W: W,
      D: D,
      seen: function () {},
      syncTimer: function () {}
    });
    const core = { isSuppressed: function () { return false; }, overlapsAd: function () { return false; } };
    // A 204px sheet (the iPhone steps, closed).
    const root = body.appendChild(fakeEl("div", { scrollHeight: 202, offsetHeight: 168, clientHeight: 166, laid: { bottom: "24px" } }));
    root.rect = { left: 12, top: 196, right: 378, bottom: 364, width: 366, height: 168 };
    const card = { closed: false, root: root, core: core, more: null, fitH: 0, edge: null, atTop: false, holdUntil: 0, visible: false, at: "", place: null, placeH: "", placeY: "" };
    // [on the sheet, on <html>]
    const start = function () { return [root.style.props["--utg-return-top"], html.style.props["--utg-return-top"]]; };
    // The full header (188px tall at 390px wide) ending this far down.
    const headerEnds = function (bottom) { header.rect = { left: 0, top: bottom - 188, right: 390, bottom: bottom, width: 390, height: 188 }; };
    headerEnds(188);
    f.guard(card);
    eq("under the header: at the top of a phone page (the full header ends at 188px) the sheet starts at 196px, on it and on <html>",
      [card.visible, start()], [true, ["196px", "196px"]]);
    clock.t += 600;
    headerEnds(68);
    f.guard(card);
    eq("under the header: scrolled 120px (the header ends at 68px) it starts at 76px, and its buttons are held again",
      [card.visible, start(), card.holdUntil - clock.t], [true, ["76px", "76px"], 500]);
    headerEnds(-112);
    f.guard(card);
    eq("under the header: with the header scrolled away it starts 8px down", start(), ["8px", "8px"]);
    vars["--utg-header-h"] = "48px";
    f.guard(card);
    eq("under the header: with the phone header's bar slid in (48px) it starts 8px under the bar", start(), ["56px", "56px"]);
    // A sticky header that is both published and on screen (64px) is one
    // header: the larger of the two counts, never their sum (136px).
    vars["--utg-header-h"] = "64px";
    headerEnds(64);
    f.guard(card);
    eq("under the header: a header both published and on screen (64px) starts it 8px under it, once", start(), ["72px", "72px"]);
    headerEnds(-112);
    vars["--utg-header-h"] = "0px";
    // 844 - 48 - 424 - 188 leaves 184px under the full header for 204px.
    vars["--utg-anchor-h"] = "424px";
    headerEnds(188);
    f.guard(card);
    eq("under the header: with 184px left between the full header and a 424px anchor, the 204px sheet stays hidden and <html> carries nothing",
      [card.visible, root.hidden, html.style.props["--utg-return-top"], html.classList.contains("utg-return-sheet-top")], [false, true, undefined, false]);
    headerEnds(-112);
    f.guard(card);
    eq("under the header: with the header scrolled away (324px left) it shows, 8px down", [card.visible, start()], [true, ["8px", "8px"]]);
    // No anchor ad: at the bottom, and no start on either.
    vars["--utg-anchor-h"] = "0px";
    headerEnds(188);
    f.guard(card);
    eq("at the bottom: no start on the sheet or on <html>", [card.visible, root.classList.contains("utg-return--top"), start()], [true, false, [undefined, undefined]]);
  });

  // The sheet never sits over the generator's own controls (its text box,
  // "Apply style to" and the style tabs). While any rendered part of one is
  // in the band the sheet occupies as laid out, the sheet takes its hidden
  // state; clear of it, it shows and holds its buttons again. The offer row
  // is written once, the first time it really shows. Steps the visitor
  // opened count at the closed height, and focus inside the sheet (from the
  // keyboard, or a tap or click on one of its controls) keeps it where it is.
  attempt("the generator's controls", function () {
    const clock = { t: 30000 };
    const html = fakeEl("html");
    const body = fakeEl("body");
    const vars = { "--utg-anchor-h": "0px", "--utg-header-h": "0px" };
    const W = guardPage(vars);
    const LIST = "#mainInput, #scopeControl, #categoryTabs";
    const controls = [];
    const D = {
      documentElement: html,
      body: body,
      activeElement: body,
      querySelector: function () { return null; },
      querySelectorAll: function (sel) { return sel === LIST ? controls : []; }
    };
    let offers = 0;
    const f = sliced(src, blank, GUARD_FNS.concat(["seen"]), GUARD_CONSTS, {
      Date: { now: function () { return clock.t; } },
      W: W,
      D: D,
      announce: function () {},
      watchShortcut: function () {},
      syncTimer: function () {}
    });
    eq("controls: the rule covers the text box, 'Apply style to' and the style tabs", f.CONTROL_BAND, LIST);
    const busy = { ad: false, page: false };
    const core = { isSuppressed: function () { return busy.page; }, overlapsAd: function () { return busy.ad; }, offerShown: function () { offers++; } };
    const box = function (el, l, t, r, b) { el.rect = { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t }; };
    // 1280x900: at the bottom, laid out 24px up, so its band is 729 to 876.
    const root = body.appendChild(fakeEl("div", { scrollHeight: 145, offsetHeight: 147, clientHeight: 145, laid: { bottom: "24px" } }));
    box(root, 400, 729, 880, 876);
    const card = { closed: false, shown: false, placement: "post_success", mech: "follow", label: null, root: root, core: core, more: null, fitH: 0,
      edge: null, atTop: false, holdUntil: 0, visible: false, at: "", place: null, placeH: "", placeY: "" };
    const tabs = fakeEl("div");
    controls.push(tabs);
    box(tabs, 412, 760, 868, 807);
    f.guard(card);
    eq("controls: with the style tabs in its band the sheet stays hidden, <html> carries nothing and no offer is counted",
      [card.visible, root.hidden, html.classList.contains("utg-return-sheet-bottom"), html.style.props["--utg-return-h"], offers], [false, true, false, undefined, 0]);
    box(tabs, 412, 100, 868, 147);
    f.guard(card);
    eq("controls: scrolled clear of them, it shows, holds its buttons 500 ms and counts the offer once", [card.visible, card.holdUntil - clock.t, offers], [true, 500, 1]);
    clock.t += 600;
    box(tabs, 412, 800, 868, 847);
    f.guard(card);
    eq("controls: scrolled back, it hides again and counts no second offer", [card.visible, html.classList.contains("utg-return-sheet-bottom"), offers], [false, false, 1]);
    clock.t += 600;
    box(tabs, 412, 100, 868, 147);
    f.guard(card);
    eq("controls: clear again, it shows and holds its buttons 500 ms again, still one offer", [card.visible, card.holdUntil - clock.t, offers], [true, 500, 1]);
    box(tabs, 24, 760, 366, 807);
    f.guard(card);
    eq("controls: one beside its band, not in it, leaves it showing", card.visible, true);
    box(tabs, 500, 800, 500, 800);
    f.guard(card);
    eq("controls: one not rendered (no size) leaves it showing", card.visible, true);
    box(tabs, 412, 800, 712, 800);
    f.guard(card);
    eq("controls: one 300px wide but 0px tall is not rendered either: it leaves it showing", card.visible, true);
    box(tabs, 412, 700, 868, 729);
    f.guard(card);
    eq("controls: one whose bottom only touches the band's top (729) leaves it showing", card.visible, true);
    // Every control counts, not only the first the page lists.
    const first = fakeEl("textarea");
    box(first, 41, 100, 349, 200);
    controls.unshift(first);
    box(tabs, 412, 760, 868, 807);
    f.guard(card);
    eq("controls: the first control clear of the band and the second in it: hidden", card.visible, false);
    controls.shift();
    // Steps the visitor opened: the band is judged at the closed height
    // (147px, as fits() judges the room), so "Show me how" never sends the
    // sheet away from under the finger that opened it.
    card.more = { open: true };
    card.fitH = 147;
    box(root, 400, 639, 880, 876); // opened, 237px tall from 639
    box(tabs, 412, 660, 868, 700); // in the opened part, above the closed band
    f.guard(card);
    eq("controls: with the steps open, a control only the opened part reaches leaves it showing", card.visible, true);
    box(tabs, 412, 760, 868, 807); // in the closed band
    f.guard(card);
    eq("controls: with the steps open, a control in the closed band still hides it", card.visible, false);
    card.more = null;
    box(root, 400, 729, 880, 876);
    // Keyboard focus inside the sheet (Tab reached its buttons, then the
    // page scrolled by wheel): it stays, so focus never drops to the page.
    const own = root.appendChild(fakeEl("button"));
    D.activeElement = own;
    f.guard(card);
    eq("controls: with focus inside the sheet, a control in its band leaves it showing", card.visible, true);
    // Focus inside the sheet never keeps it over an ad or a busy page.
    busy.ad = true;
    f.guard(card);
    eq("controls: with focus inside the sheet, an ad touching it still hides it", card.visible, false);
    busy.ad = false;
    busy.page = true;
    f.guard(card);
    eq("controls: with focus inside the sheet, a busy page still hides it", card.visible, false);
    busy.page = false;
    // The room has no such exception: if it shrinks while focus is inside
    // (a rotation, an anchor ad arriving), the sheet hides and focus
    // returns to the page.
    W.innerHeight = 190;
    f.guard(card);
    eq("controls: with focus inside the sheet, a screen too short for it (190px for 147px) still hides it", card.visible, false);
    W.innerHeight = 900;
    D.activeElement = body;
    f.guard(card);
    eq("controls: with focus back on the page, the same control hides it", card.visible, false);
    root.removeChild(own);
    // Mid slide-in the box is drawn 8px lower (737 to 884); the band stays
    // where the sheet is laid out.
    box(root, 400, 737, 880, 884);
    box(tabs, 412, 877, 868, 900);
    f.guard(card);
    eq("controls: the band is where the sheet is laid out, not where the slide-in draws it: one just below the band leaves it showing", card.visible, true);
    box(tabs, 412, 700, 868, 733);
    f.guard(card);
    eq("controls: and one reaching into the band's top hides it", card.visible, false);
    // 390x844 with a 100px anchor ad: under the header, nothing of which is
    // in view, so 8px down: its band is 8 to 155.
    W.innerWidth = 390;
    W.innerHeight = 844;
    vars["--utg-anchor-h"] = "100px";
    box(root, 12, 8, 378, 155);
    controls.length = 0;
    const input = fakeEl("textarea");
    controls.push(input);
    box(input, 41, 73, 349, 173);
    f.guard(card);
    eq("controls: under the header, the text box in its band hides it", [card.visible, root.classList.contains("utg-return--top")], [false, true]);
    box(input, 41, 400, 349, 500);
    f.guard(card);
    eq("controls: and with the text box clear of it, it shows; one offer in all", [card.visible, offers], [true, 1]);
  });

  // Under the header the sheet also starts below what a page pins to the
  // top of the screen (PINNED_TOP: the bar that holds the style tabs, a
  // section nav) while it is stuck there, so on a phone with an anchor ad
  // it can show in a generator's results, clear of the stuck tabs. Content
  // scrolling with the page never moves it: a sticky element in its place
  // in the flow is not pinned, and the generator's controls passing
  // through the band still hide the sheet.
  attempt("pinned at the top", function () {
    const clock = { t: 80000 };
    const html = fakeEl("html");
    const body = fakeEl("body");
    const vars = { "--utg-anchor-h": "100px", "--utg-header-h": "0px" };
    const W = guardPage(vars);
    W.innerWidth = 390;
    W.innerHeight = 844;
    const R = function (l, t, r, b) { return { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t }; };
    const header = fakeEl("header");
    header.rect = R(0, -300, 390, -112); // the full header, scrolled away
    const mini = fakeEl("div", { offsetHeight: 48 }); // the phone header's bar, away (counted by the fit)
    const controls = [];
    const queried = [];
    const D = {
      documentElement: html,
      body: body,
      activeElement: body,
      querySelector: function (sel) { return sel === ".header-mini" ? mini : sel === "header.header" ? header : null; },
      querySelectorAll: function (sel) {
        queried.push(sel);
        return sel === "#mainInput, #scopeControl, #categoryTabs" ? controls : [];
      }
    };
    let offers = 0;
    const f = sliced(src, blank, GUARD_FNS.concat(["seen"]), GUARD_CONSTS, {
      Date: { now: function () { return clock.t; } },
      W: W,
      D: D,
      announce: function () {},
      watchShortcut: function () {},
      syncTimer: function () {}
    });
    eq("pinned: the list is the bar that holds the style tabs and the cursive page's section nav", f.PINNED_TOP, ".category-section, .cursive-section-nav");
    const ad = { from: Infinity }; // an ad rect from this far down the screen
    const core = {
      isSuppressed: function () { return false; },
      overlapsAd: function (r) { return r.bottom > ad.from; },
      offerShown: function () { offers++; }
    };
    // A 182px sheet, drawn where it is placed: under the header from its
    // start (8px under the published header until placed), else 24px up.
    const size = { h: 182 };
    const root = body.appendChild(fakeEl("div", { scrollHeight: 180, offsetHeight: 182, clientHeight: 180, laid: { bottom: "24px" } }));
    root.getBoundingClientRect = function () {
      if (!root.classList.contains("utg-return--top")) return R(12, 820 - size.h, 378, 820);
      const t = parseFloat(root.style.props["--utg-return-top"]) || 8 + (parseFloat(vars["--utg-header-h"]) || 0);
      return R(12, t, 378, t + size.h);
    };
    // The sticky section that holds the style tabs (top 57px), and the tabs.
    const section = fakeEl("div", { laid: { position: "sticky", top: "57px" } });
    const tabs = fakeEl("div");
    controls.push(tabs);
    const stick = function () {
      section.rect = R(24, 57, 366, 132);
      tabs.rect = R(24, 73, 366, 120);
    };
    const flow = function (top) {
      section.rect = R(24, top, 366, top + 75);
      tabs.rect = R(24, top + 16, 366, top + 63);
    };
    const card = { closed: false, shown: false, placement: "post_success", mech: "install_ios", label: null, root: root, core: core, more: null, fitH: 0,
      edge: null, atTop: false, holdUntil: 0, visible: false, at: "", place: null, placeH: "", placeY: "", pinned: [section] };
    // [on the sheet, on <html>]
    const start = function () { return [root.style.props["--utg-return-top"], html.style.props["--utg-return-top"]]; };
    flow(90); // in its place in the flow, 33px below its sticky top: the tabs are in the band
    f.guard(card);
    eq("pinned: the tab bar in its place in the flow does not move the start (8px), and the tabs in the band hide the sheet, with no offer",
      [root.style.props["--utg-return-top"], card.visible, offers], ["8px", false, 0]);
    stick();
    f.guard(card);
    eq("pinned: stuck at 57px to 132px, it moves the start 8px under it (140px), on the sheet and on <html>; the tabs are clear, the sheet shows and counts one offer",
      [start(), card.visible, offers, html.classList.contains("utg-return-sheet-top"), html.style.props["--utg-return-h"]], [["140px", "140px"], true, 1, true, "182px"]);
    eq("pinned: appearing there holds its buttons 500 ms", card.holdUntil - clock.t, 500);
    clock.t += 600;
    f.guard(card);
    eq("pinned: still stuck, nothing moves and its buttons are free", [start(), f.held(card)], [["140px", "140px"], false]);
    flow(-400); // the section scrolled up and away with its part of the page
    f.guard(card);
    eq("pinned: no longer stuck, the start is 8px again, and the move holds its buttons", [start(), card.visible, card.holdUntil - clock.t], [["8px", "8px"], true, 500]);
    clock.t += 600;
    // The ad check reads the sheet where it moved: an ad from 300px down is
    // clear of a sheet at 8 to 190, not of one at 140 to 322.
    stick();
    ad.from = 300;
    f.guard(card);
    eq("pinned: the ad check reads the sheet where it has just moved: below the stuck bar it touches an ad from 300px down and hides", [card.visible, start()[0]], [false, "140px"]);
    ad.from = Infinity;
    f.guard(card);
    eq("pinned: and with that ad gone it shows there", [card.visible, start()], [true, ["140px", "140px"]]);
    // Two pinned at the top, in document order: under both.
    const nav = fakeEl("nav", { laid: { position: "sticky", top: "132px" } });
    nav.rect = R(0, 132, 390, 172);
    card.pinned = [section, nav];
    f.guard(card);
    eq("pinned: a second one stuck right under the first moves the start under both (180px)", start(), ["180px", "180px"]);
    // Each is judged from the start the ones before it left: one stuck at
    // 250px to 280px is clear of a sheet at 8px, not of one at 140px.
    const lower = fakeEl("div", { laid: { position: "sticky", top: "250px" } });
    lower.rect = R(24, 250, 366, 280);
    card.pinned = [section, lower];
    f.guard(card);
    eq("pinned: one stuck where the moved sheet would be (250px to 280px) moves it again, in document order (288px)", start(), ["288px", "288px"]);
    card.pinned = [section];
    f.guard(card);
    // Steps the visitor opened count at the closed height, as the fit and
    // the band do: one stuck that only the opened part would reach does not
    // move the sheet out from under the finger that opened them.
    flow(-400);
    const low = fakeEl("div", { laid: { position: "sticky", top: "200px" } });
    low.rect = R(24, 200, 366, 240);
    card.pinned = [low];
    card.more = { open: true };
    card.fitH = 182;
    size.h = 300;
    f.guard(card);
    eq("pinned: with the steps open (300px), one stuck at 200px, below the closed 182px, leaves the start at 8px", [start()[0], card.visible], ["8px", true]);
    card.more = null;
    size.h = 182;
    f.guard(card);
    eq("pinned: one stuck at 200px, entirely below the sheet's band (8px to 190px), leaves the start at 8px", start()[0], "8px");
    low.laid = { position: "sticky", top: "190px" };
    low.rect = R(24, 190, 366, 230);
    f.guard(card);
    eq("pinned: one stuck whose top only touches the sheet's bottom (190px) leaves the start at 8px", start()[0], "8px");
    // What counts as pinned.
    const one = fakeEl("div");
    card.pinned = [one];
    const startWith = function (laid, rect) {
      one.laid = laid;
      one.rect = rect;
      f.guard(card);
      return start()[0];
    };
    eq("pinned: a fixed element counts wherever its computed top says (0px, drawn from 4px to 60px): the start is 68px",
      startWith({ position: "fixed", top: "0px" }, R(0, 4, 390, 60)), "68px");
    eq("pinned: a sticky one with top auto never sticks to the top: no move", startWith({ position: "sticky", top: "auto" }, R(24, 57, 366, 132)), "8px");
    eq("pinned: a stuck one with no width is not rendered: no move", startWith({ position: "sticky", top: "57px" }, R(24, 57, 24, 132)), "8px");
    eq("pinned: a stuck one with no height is not rendered: no move", startWith({ position: "sticky", top: "57px" }, R(24, 57, 366, 57)), "8px");
    eq("pinned: a sticky one 1px off its offset counts as stuck, 2px off does not",
      [startWith({ position: "sticky", top: "57px" }, R(24, 58, 366, 133)), startWith({ position: "sticky", top: "57px" }, R(24, 59, 366, 134))], ["141px", "8px"]);
    // With the phone header's bar slid in (48px) the sheet starts at 56px;
    // one stuck under the bar that ends where the bar does is clear of it.
    vars["--utg-header-h"] = "48px";
    eq("pinned: one ending where the bar does (48px) leaves the start 8px under the bar; one 1px lower moves it",
      [startWith({ position: "sticky", top: "0px" }, R(0, 0, 390, 48)), startWith({ position: "sticky", top: "0px" }, R(0, 0, 390, 49))], ["56px", "57px"]);
    vars["--utg-header-h"] = "0px";
    // The fit is judged from where the sheet starts: below a stuck tab bar
    // (132px) a 500px anchor leaves 844 - 48 - 500 - 132 = 164px for 182px.
    card.pinned = [section];
    flow(-400);
    vars["--utg-anchor-h"] = "500px";
    f.guard(card);
    const roomUnderHeader = card.visible;
    stick();
    f.guard(card);
    eq("pinned: with a 500px anchor it fits under the header (248px of room) but not below the stuck tab bar (164px): hidden there, and <html> carries nothing",
      [roomUnderHeader, card.visible, html.classList.contains("utg-return-sheet-top"), html.style.props["--utg-return-top"]], [true, false, false, undefined]);
    // At the bottom (no anchor ad) nothing at the top changes anything.
    vars["--utg-anchor-h"] = "0px";
    f.guard(card);
    eq("pinned: at the bottom a stuck tab bar sets no start, on the sheet or on <html>", [card.visible, root.classList.contains("utg-return--top"), start()], [true, false, [undefined, undefined]]);
    eq("pinned: one offer in all", offers, 1);
    eq("pinned: the guard reads the list found when the sheet started and never queries it again",
      queried.filter(function (sel) { return sel === f.PINNED_TOP; }).length, 0);
  });

  // The line that replaces the buttons is read out once.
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
    const close = function (placement, keyed, backTop, place) {
      const f = sliced(src, blank, ["closeCard", "stopTimer", "cancelFrame", "publish", "onScreen", "focusQuietly"], ["SHEET_BOTTOM", "SHEET_TOP", "SHEET_H", "SHEET_Y"], { W: W, D: D }, "let current = null;");
      const root = body.appendChild(fakeEl("div"));
      const notNow = root.appendChild(fakeEl("button"));
      const back = body.appendChild(fakeEl("textarea"));
      back.rect = { left: 200, top: backTop, right: 1000, bottom: backTop + 120, width: 800, height: 120 };
      D.activeElement = notNow;
      const at = place || "bottom";
      html.classList.add("utg-return-sheet-" + at);
      html.style.setProperty("--utg-return-h", "162px");
      if (at === "top") html.style.setProperty("--utg-return-top", "196px");
      const card = { closed: false, placement: placement, keyed: keyed, root: root, lastOutside: back, timer: 0, timeouts: [], raf: 0, offs: [],
        place: at, placeH: "162px", placeY: at === "top" ? "196px" : "" };
      f.closeCard(card);
      return { back: back.focused, gone: !root.parentNode,
        html: [html.classList.contains("utg-return-sheet-bottom"), html.classList.contains("utg-return-sheet-top"), html.style.props["--utg-return-h"], html.style.props["--utg-return-top"]] };
    };
    eq("closeCard: an in-flow card closed by a click leaves focus where the browser puts it", close("inline", false, 300).back, 0);
    eq("closeCard: an in-flow card closed from the keyboard leaves focus too (the field 1,432px up stays unfocused)", close("inline", true, -1432).back, 0);
    eq("closeCard: a sheet closed by a click or tap leaves focus alone", close("post_success", false, 300).back, 0);
    eq("closeCard: a sheet answered from the keyboard hands focus back to the control before it, on screen", close("post_success", true, 300).back, 1);
    eq("closeCard: but never to one scrolled off screen", close("post_success", true, -1432).back, 0);
    const r = close("post_success", false, 300);
    eq("closeCard: the sheet leaves the page and <html> drops its height and place", [r.gone, r.html], [true, [false, false, undefined, undefined]]);
    const rt = close("post_success", false, 300, "top");
    eq("closeCard: closed under the header, <html> drops its start too", [rt.gone, rt.html], [true, [false, false, undefined, undefined]]);
  });

  // When following ends, Follow comes back where Unfollow was, and starts
  // held like any button that takes another's place.
  attempt("offerAgain", function () {
    const clock = { t: 40000 };
    const focused = [];
    const D = { body: fakeEl("body"), activeElement: null };
    const f = sliced(src, blank, ["offerAgain", "hold", "held"], ["SWAP_MS"], {
      Date: { now: function () { return clock.t; } },
      D: D,
      writeActions: function (card) {
        while (card.actions.firstChild) card.actions.removeChild(card.actions.firstChild);
        D.activeElement = D.body; // the pressed button is gone, and focus with it
        card.actions.appendChild(fakeEl("button"));
      },
      focusQuietly: function (el) { focused.push(el); }
    });
    let looks = 0;
    const root = fakeEl("div");
    const card = { closed: false, root: root, holdUntil: 0, schedule: function () { looks++; } };
    card.body = root.appendChild(fakeEl("div"));
    card.status = root.appendChild(fakeEl("p"));
    card.actions = root.appendChild(fakeEl("div"));
    card.body.hidden = true;
    D.activeElement = card.actions.appendChild(fakeEl("button")); // Unfollow, just pressed
    f.offerAgain(card);
    eq("offerAgain: Follow is back where Unfollow was, held for 400 ms", card.holdUntil - clock.t, 400);
    eq("offerAgain: the offer shows again, focus goes to its first button, and the guard looks again",
      [card.status.hidden, card.body.hidden, focused.length === 1 && focused[0] === card.actions.firstChild, looks], [true, false, true, 1]);
  });

  // A key pressed in the card marks the last input there as the
  // keyboard's (so closing the sheet hands focus back), and a held Enter or
  // Space counts once; a pointer press clears the mark.
  attempt("mountCard", function () {
    const reg = [];
    const D = { body: fakeEl("body"), documentElement: fakeEl("html"), activeElement: null };
    D.activeElement = D.body.appendChild(fakeEl("button")); // Copy, just pressed
    const f = sliced(src, blank, ["mountCard", "keyInCard", "swallowRepeat", "newCard", "isText"], ["PLACEMENTS", "SHEET_MS", "own"], {
      UTG: { returnCore: {} },
      MECH_KEYS: (loadTable(src) || {}).MECH_KEYS,
      D: D,
      hasStrings: function () { return true; },
      tableFor: function () { return en; },
      findSpot: function () { return null; },
      closeCard: function () {},
      build: function (card) { card.root = fakeEl("div"); },
      liveRegion: function () {},
      on: function (card, target, type, fn, opts) { reg.push({ card: card, target: target, type: type, fn: fn, opts: opts }); },
      loadCss: function () { return { then: function () {} }; }
    }, "let current = null;");
    const handle = f.mountCard("post_success", "follow", { stringsCode: "en", followBody: "list", title: "Roblox symbols" });
    const card = reg.length ? reg[0].card : null;
    const onRoot = function (type) { return reg.filter(function (r) { return !!card && r.target === card.root && r.type === type; })[0]; };
    const keydown = onRoot("keydown");
    const pointerdown = onRoot("pointerdown");
    check("mountCard: the sheet mounts, with a keydown and a pointerdown on the card, through on()", !!handle && !!keydown && !!pointerdown);
    const press = function (o) {
      const e = Object.assign({ key: "Enter", repeat: false, ctrlKey: false, metaKey: false, prevented: false }, o);
      e.preventDefault = function () { e.prevented = true; };
      keydown.fn(e);
      return e.prevented;
    };
    const first = press({});
    const keyed = card.keyed;
    pointerdown.fn({});
    const cleared = card.keyed;
    const repeat = press({ repeat: true });
    eq("mountCard: a key pressed in the card marks it keyed (never cancelled), a pointer press clears that, and a held Enter's repeat is cancelled and marks it again",
      [first, keyed, cleared, repeat, card.keyed], [false, true, false, true, true]);
    eq("mountCard: the sheet remembers the control focused before it", card.lastOutside === D.activeElement, true);
  });

  // The close button is held like the sheet's other buttons: a tap that
  // lands just after the sheet appeared was aimed at the page.
  attempt("build", function () {
    const clock = { t: 60000 };
    let dismissed = 0;
    const f = sliced(src, blank, ["build", "make", "pressed", "held", "hold"], ["ROOT_ID", "TITLE_ID", "SETTLE_MS", "CARD_ICON"], {
      Date: { now: function () { return clock.t; } },
      D: { createElement: function (t) { return fakeEl(t); } },
      TITLE_KEY: { bookmark: "bookmarkTitle" },
      toolbarLinks: function () { return null; },
      welcome: function () { return fakeEl("div"); },
      dirOf: function () { return "ltr"; },
      icon: function () { return fakeEl("svg"); },
      fill: function () {},
      writeBody: function () {},
      writeActions: function () {},
      dismiss: function () { dismissed++; }
    });
    const card = { placement: "post_success", mech: "bookmark", t: en, ctx: { shortcut: "Ctrl + D" }, closed: false, holdUntil: 0, keyed: false };
    f.build(card);
    const x = card.root.children.filter(function (n) { return n.className === "utg-return-close"; })[0];
    const tap = function () {
      x.listeners.filter(function (l) { return l.type === "click"; }).forEach(function (l) { l.fn({ detail: 1 }); });
    };
    f.hold(card, f.SETTLE_MS); // the sheet has just slid in
    clock.t += 100;
    tap();
    const early = dismissed;
    clock.t += 500;
    tap();
    eq("build: the close button ignores a tap 100 ms after the sheet appears, and closes it at 600 ms", [!!x, early, dismissed], [true, 0, 1]);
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
    const frames = [];
    // What the page answers for PINNED_TOP, and each selector it was asked for.
    const pinQueries = [];
    D.querySelectorAll = function (sel) {
      pinQueries.push(sel);
      return { length: 0, sel: sel, n: pinQueries.length };
    };
    const run = function (more) {
      const reg = [];
      const dismissed = [];
      const f = sliced(src, blank, ["startSheet", "held", "isTextField", "keyboardFocused", "pointed"], ["NAV_KEYS", "LIVE_ID", "PINNED_TOP"], {
        Date: { now: function () { return clock.t; } },
        W: W,
        D: D,
        on: function (card, target, type, fn, opts) { reg.push({ target: target, type: type, fn: fn, opts: opts }); },
        frame: function (fn) { frames.push(fn); return 0; },
        guard: function () {},
        syncTimer: function () {},
        dismiss: function (card) { dismissed.push(card); }
      });
      const root = body.appendChild(fakeEl("div"));
      const card = { closed: false, root: root, visible: true, holdUntil: 0, keyNav: false, reading: false, px: null, py: null, more: more || null, offs: [] };
      f.startSheet(card);
      const capture = function (r) { return r.opts === true || !!(r.opts && r.opts.capture); };
      // A listener of the sheet's own, and one that only asks the guard to look again.
      const find = function (target, type, cap) {
        return reg.filter(function (r) { return r.target === target && r.type === type && capture(r) === cap && r.fn !== card.schedule; })[0];
      };
      const looks = function (target, type) {
        return reg.filter(function (r) { return r.target === target && r.type === type && capture(r) && r.fn === card.schedule; });
      };
      return { card: card, root: root, reg: reg, dismissed: dismissed, find: find, looks: looks };
    };
    const key = function (o) {
      return Object.assign({ key: "Escape", target: fakeEl("button"), defaultPrevented: false, isComposing: false, keyCode: 27, ctrlKey: false, metaKey: false, altKey: false }, o);
    };
    const s = run();
    // What PINNED_TOP finds is looked up once when the sheet starts, and
    // again when the window is resized, never on every look of the guard.
    const pinnedAtStart = s.card.pinned;
    const resize = s.reg.filter(function (r) { return r.target === W && r.type === "resize"; })[0];
    const beforeResize = [pinQueries.length, frames.length];
    if (resize) resize.fn({});
    eq("startSheet: the sheet looks up PINNED_TOP once as it starts, and keeps what it found",
      [pinQueries.slice(0, 1), !!pinnedAtStart && pinnedAtStart.sel, pinnedAtStart && pinnedAtStart.n], [[".category-section, .cursive-section-nav"], ".category-section, .cursive-section-nav", 1]);
    eq("startSheet: a resize looks it up again and makes the guard look again at the next frame",
      [!!resize, pinQueries.length - beforeResize[0], s.card.pinned !== pinnedAtStart && !!s.card.pinned && s.card.pinned.sel, frames.length - beforeResize[1]],
      [true, 1, ".category-section, .cursive-section-nav", 1]);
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
    // A tap or a keystroke in the box that already has focus moves no
    // focus, yet can make the page busy (core's isSuppressed): the guard
    // looks again at the next frame, not at the next scroll.
    const tapped = s.looks(D, "pointerdown");
    const typed = s.looks(D, "input");
    const asked = frames.length;
    tapped.concat(typed).forEach(function (r) { r.fn({}); });
    eq("startSheet: a press or a keystroke anywhere on the page makes the guard look again at the next frame (capture)",
      [tapped.length, typed.length, frames.length - asked], [1, 1, 2]);
    eq("startSheet: every listener on the page goes through on(), so closing the sheet removes it", [D.listeners.length, W.listeners.length], [0, 0]);
    // Steps the visitor opened are being read: the clock waits, and the
    // guard measures the sheet's new height.
    const more = fakeEl("details", { open: false });
    const m = run(more);
    const toggle = m.reg.filter(function (r) { return r.target === more && r.type === "toggle"; })[0];
    const opened = frames.length;
    more.open = true;
    toggle.fn({});
    const reading = m.card.reading;
    const measured = frames.length - opened;
    more.open = false;
    toggle.fn({});
    eq("startSheet: opening the steps makes the clock wait and the guard look again; closing them lets the clock run",
      [reading, measured, m.card.reading], [true, 1, false]);
    // Page Up, Page Down, Home and End move through the page as Space does.
    const p = run();
    const pageNav = p.find(D, "keydown", true);
    const moves = function (k, target) {
      p.card.keyNav = false;
      pageNav.fn(key({ key: k, target: target || fakeEl("button") }));
      return p.card.keyNav;
    };
    eq("startSheet: Page Down, Page Up, Home and End move through the page: the clock waits",
      [moves("PageDown"), moves("PageUp"), moves("Home"), moves("End")], [true, true, true, true]);
    eq("startSheet: in a text field they move the caret, not the page",
      [moves("PageDown", fakeEl("textarea")), moves("Home", fakeEl("input")), moves("End", fakeEl("textarea"))], [false, false, false]);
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
  recap();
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
  // Under the header the sheet starts where return-ui.js measured it
  // (--utg-return-top: 8px under whatever of the header is on screen), and
  // its height stops 40px above the anchor ad from there.
  const topRule = (css.match(/\.utg-return--sheet\.utg-return--top\s*\{[^}]*\}/) || [""])[0];
  check("return.css: the top placement starts where return-ui.js places it, 8px under the published header until then",
    /inset-block-start:\s*var\(--utg-return-top, calc\(8px \+ var\(--utg-header-h, 0px\)\)\);/.test(topRule));
  check("return.css: the top placement's height stops 40px above the anchor ad, wherever it starts",
    /max-height:\s*calc\(100vh - 40px - var\(--utg-anchor-h, 0px\) - var\(--utg-return-top, calc\(8px \+ var\(--utg-header-h, 0px\)\)\)\);/.test(topRule) &&
    /max-height:\s*calc\(100dvh - 40px - var\(--utg-anchor-h, 0px\) - var\(--utg-return-top, calc\(8px \+ var\(--utg-header-h, 0px\)\)\)\);/.test(topRule));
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
  const sheetY = constOf("SHEET_Y");
  check("return-ui.js and return.css name the same start for the sheet under the header",
    sheetY === "--utg-return-top" && css.indexOf("var(" + sheetY + ", ") !== -1, String(sheetY));
  // Room for a 2px focus ring drawn 2px out: at the bottom the sheet's own
  // offset (24px above the anchor) plus at least 4px; under the header its
  // start already holds its 8px, so at least 4px past its height.
  const padBottom = css.match(/html\.utg-return-sheet-bottom\s*\{\s*scroll-padding-bottom:\s*calc\(var\(--utg-return-h, 0px\) \+ var\(--utg-anchor-h, 0px\) \+ (\d+)px\);\s*\}/);
  check("return.css: at the bottom, a control reached by keyboard scrolls clear of the sheet and its focus ring (scroll-padding-bottom)", !!padBottom && Number(padBottom[1]) >= 28, padBottom ? padBottom[1] + "px" : "no rule");
  const bodyPad = css.match(/html\.utg-return-sheet-bottom body\s*\{\s*padding-bottom:\s*calc\(var\(--utg-return-h, 0px\) \+ var\(--utg-anchor-h, 0px\) \+ (\d+)px\);\s*\}/);
  check("return.css: at the bottom, the page's last lines can scroll above the sheet (body padding-bottom)", !!bodyPad && !!padBottom && bodyPad[1] === padBottom[1]);
  const padTop = css.match(/html\.utg-return-sheet-top\s*\{\s*scroll-padding-top:\s*calc\(var\(--utg-return-top, 0px\) \+ var\(--utg-return-h, 0px\) \+ (\d+)px\);\s*\}/);
  check("return.css: under the header, a control reached by keyboard scrolls clear of the sheet, measured from where it starts (scroll-padding-top)",
    !!padTop && Number(padTop[1]) >= 4, padTop ? padTop[1] + "px" : "no rule");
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
  // In flow: right after a generator, as wide as its column; between a
  // library page's sections the 768px cap, inside main.container too (a
  // pilot page has them there); and evenly spaced after results.
  const fullWidth = [];
  css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/([^{}]+)\{\s*width:\s*100%;\s*\}/g, function (m, sel) {
    sel.split(",").map(function (x) { return x.trim(); }).filter(function (x) { return /\.utg-return--(inline|toolbar)$/.test(x); }).forEach(function (x) { fullWidth.push(x); });
    return m;
  });
  eq("return.css: the card takes the column's full width only right after a generator's results grid or its section, never after a library section",
    fullWidth.sort(), [
      "main.container > #resultsGrid + .utg-return--inline", "main.container > #resultsGrid + .utg-return--toolbar",
      "main.container > section:not(.mood-explainers) + .utg-return--inline", "main.container > section:not(.mood-explainers) + .utg-return--toolbar"
    ].sort());
  check("return.css: right after the results grid (32px of its own padding) the card's top margin is 1rem",
    /#resultsGrid \+ \.utg-return--inline,\s*#resultsGrid \+ \.utg-return--toolbar\s*\{\s*margin-block-start:\s*1rem;\s*\}/.test(css));
  // "Show me how": a 44px target on a coarse pointer (one 0.9rem line at
  // 1.55 is 22.3px, plus 11px above and below).
  check("return.css: 'Show me how' is a 44px target on a coarse pointer", /@media \(pointer: coarse\)\s*\{[\s\S]*?\.utg-return-more > summary\s*\{\s*padding-block:\s*11px;/.test(css) &&
    /\.utg-return-more > summary\s*\{\s*padding-block:\s*7px;[^}]*font-size:\s*0\.9rem;[^}]*line-height:\s*1\.55;/.test(css));
  // The top sheet's start changes on every frame while the phone header
  // scrolls away: registered as not inherited, a change restyles <html>
  // and the sheet, never the whole page. Untyped and with no initial
  // value, so every var() fallback still applies where it is unset. Its
  // height stays inherited: the toasts and the body read it from <html>.
  check("return.css: the sheet's start is registered non-inherited, so moving it never restyles the page",
    /@property --utg-return-top\s*\{[^}]*inherits:\s*false;[^}]*\}/.test(css));
  check("return.css: the registration is untyped with no initial value, so the var() fallbacks still apply",
    /@property --utg-return-top\s*\{\s*syntax:\s*"\*";\s*inherits:\s*false;\s*\}/.test(css));
  check("return.css: the sheet's height (--utg-return-h) is not registered: the toasts and the body inherit it", !/@property\s+--utg-return-h\b/.test(css));

  // ── what a pilot page pins at the top of the screen ──────────────────
  // Under the header the sheet starts below the site header and below each
  // PINNED_TOP element while it is stuck there (return-ui.js). Anything
  // else a pilot page pins at the top, the sheet (z-index 95) would cover.
  // So every selector in the stylesheets the pilot pages link, or in their
  // own <style> blocks, that pins an element near the top (sticky or
  // fixed, with a top offset that is not auto) and names a class or id
  // found in a pilot page's HTML, or in the header header.js writes into
  // every page, must be in PINNED_TOP or below, with the reason the sheet
  // already keeps clear of it. An element a script adds later is not seen
  // here.
  const PINNED_ELSEWHERE = {
    ".header": "the full site header: the sheet starts 8px under its on-screen bottom (topAt)",
    ".header-mini": "the phone header's bar: header.js publishes its height (--utg-header-h) while it shows, and topAt counts it",
    ".ad-rail-right": "an ad rail beside the page, shown only at 1600px and wider, never on a phone; the ad guard keeps the sheet off it"
  };
  const pinnedTop = String(constOf("PINNED_TOP") || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  check("return-ui.js: PINNED_TOP names what the sheet starts below", pinnedTop.length > 0, String(constOf("PINNED_TOP")));
  const pilotPaths = cfg && cfg.pilot && Array.isArray(cfg.pilot.paths) ? cfg.pilot.paths : [];
  const markup = [read(path.join(ROOT, "header.js")) || ""];
  const sheets = ["/style.css"];
  const inlineCss = []; // a pilot page's own <style> blocks
  let pagesRead = 0;
  pilotPaths.forEach(function (p) {
    const html = read(path.join(ROOT, String(p).replace(/^\/+/, ""), "index.html"));
    if (typeof html !== "string") return;
    pagesRead++;
    markup.push(html);
    (html.match(/<link\b[^>]*>/gi) || []).forEach(function (tag) {
      // Either quote; a relative address is resolved against the page,
      // and one on another origin is not this site's to scan.
      const m = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i) || [];
      const href = (m[1] !== undefined ? m[1] : m[2]) || "";
      if (!/\brel\s*=\s*["']?stylesheet\b/i.test(tag) || !href || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return;
      const abs = path.posix.resolve("/" + String(p).replace(/^\/+/, ""), href.split(/[?#]/)[0]);
      if (sheets.indexOf(abs) === -1) sheets.push(abs);
    });
    html.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, function (m, body) {
      inlineCss.push(body);
      return m;
    });
  });
  const classes = new Set();
  const ids = new Set();
  const tags = new Set();
  markup.forEach(function (text) {
    text.replace(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, function (m, a, b) {
      String(a !== undefined ? a : b).split(/\s+/).filter(Boolean).forEach(function (c) { classes.add(c); });
      return m;
    });
    text.replace(/\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, function (m, a, b) {
      ids.add(String(a !== undefined ? a : b).trim());
      return m;
    });
    text.replace(/<([a-z][a-z0-9-]*)/gi, function (m, t) {
      tags.add(t.toLowerCase());
      return m;
    });
  });
  const styles = [];
  sheets.forEach(function (href) {
    const text = read(path.join(ROOT, href.replace(/^\/+/, "")));
    if (typeof text === "string") styles.push(text);
  });
  const sheetsRead = styles.length;
  // Read together, as the cascade reads them: a selector made sticky in
  // one stylesheet and given its top in another is pinned.
  const pinnedOnPilots = topPinnedSelectors(styles.concat(inlineCss).join("\n")).filter(function (sel) {
    const s = subjectOf(sel);
    // Named on a pilot page; one that names no class or id is kept when
    // its type is there or it names nothing to look for.
    return s.classes.some(function (c) { return classes.has(c); }) || s.ids.some(function (i) { return ids.has(i); }) ||
      (!s.classes.length && !s.ids.length && (!s.tag || tags.has(s.tag)));
  });
  check("pilot pages: the scan read every pilot page and the stylesheets they link, style.css first",
    pilotPaths.length > 0 && pagesRead === pilotPaths.length && sheetsRead === sheets.length && sheets[0] === "/style.css",
    pagesRead + "/" + pilotPaths.length + " pages, " + sheetsRead + "/" + sheets.length + " stylesheets");
  const unlisted = pinnedOnPilots.filter(function (sel) { return pinnedTop.indexOf(sel) === -1 && !Object.prototype.hasOwnProperty.call(PINNED_ELSEWHERE, sel); });
  check("pilot pages: every element they pin near the top of the screen is in PINNED_TOP or one the sheet already keeps clear of",
    unlisted.length === 0, unlisted.join(" | "));
  const stale = pinnedTop.concat(Object.keys(PINNED_ELSEWHERE)).filter(function (sel) { return pinnedOnPilots.indexOf(sel) === -1; });
  check("pilot pages: each PINNED_TOP entry and each listed exception is still pinned near the top on a pilot page (the scan finds them)",
    stale.length === 0, stale.join(" | "));
  // An element pinned by its own style attribute never reaches a
  // stylesheet, so read those too.
  const attrPinned = [];
  markup.forEach(function (text) {
    text.replace(/<([a-z][a-z0-9-]*)\b[^>]*?\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi, function (m, tag, a, b) {
      if (topPinnedSelectors("x{" + (a !== undefined ? a : b) + "}").length) attrPinned.push(m.slice(0, 80));
      return m;
    });
  });
  check("pilot pages: no element is pinned near the top by its own style attribute", attrPinned.length === 0, attrPinned.join(" | "));
  const reasonless = Object.keys(PINNED_ELSEWHERE).filter(function (sel) { return !filled(PINNED_ELSEWHERE, sel); });
  check("pilot pages: each listed exception states its reason", reasonless.length === 0, reasonless.join(" | "));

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
