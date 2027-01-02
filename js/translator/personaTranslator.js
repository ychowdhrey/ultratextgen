/*
 * personaTranslator.js — shared, config-driven engine + page controller for the
 * curated persona / dialect text translators (Pirate Speak, Old English).
 *
 * DELIBERATELY SCOPED DOWN: this is word/phrase substitution ONLY. Every
 * translation is fully deterministic — the same input always produces the same
 * output. There is no randomness in the translation, no sentence reordering,
 * and no grammar engine (true grammar inversion was considered and rejected as
 * too complex / low-fidelity for this build). The only "flourish" is a single
 * fixed, always-on suffix per persona.
 *
 * One engine powers every persona page. A page declares
 *   window.UTG_PERSONA_PAGE = { key: "pirate" | "oldEnglish", demoText: "…" };
 * and includes the mount points it wants; the controller wires them up only if
 * they exist on the page (same gate-on-presence pattern as printablesEngine.js):
 *   #persona-input   (textarea)          — user text
 *   #persona-output  (display element)   — live translated output
 *   #persona-copy    (button)            — copy the current output
 *   #persona-clear   (button, optional)  — clear the input
 *   #persona-count   (element, optional) — character counter
 *
 * The engine (dictionaries + UTG_personaTranslate) is defined unconditionally so
 * other scripts / pages can reuse it; only the DOM controller gates on the page
 * config. Self-contained IIFE — no imports, no dependencies.
 */
(function () {
  "use strict";

  /* =================================================================
     Dictionaries — [matchPhrase, replacement], matched case-insensitively.
     Curated; do not "improve" the word choices. Phrases may be 1–4 words.
     ================================================================= */

  const PIRATE_DICT = [
    ["how are you", "how be ye"],
    ["you are", "ye be"],
    ["you're", "ye're"],
    ["i am", "I be"],
    ["is not", "ain't"],
    ["are not", "ain't"],
    ["excuse me", "avast"],
    ["hello", "ahoy"],
    ["hi", "ahoy"],
    ["hey", "arr"],
    ["greetings", "ahoy"],
    ["yes", "aye"],
    ["no", "nay"],
    ["your", "yer"],
    ["yours", "yers"],
    ["you", "ye"],
    ["my", "me"],
    ["mine", "me own"],
    ["friends", "mateys"],
    ["friend", "matey"],
    ["mister", "cap'n"],
    ["mr", "cap'n"],
    ["sir", "cap'n"],
    ["madam", "milady"],
    ["boy", "lad"],
    ["girl", "lass"],
    ["woman", "lass"],
    ["man", "matey"],
    ["money", "doubloons"],
    ["gold", "doubloons"],
    ["treasure", "booty"],
    ["stop", "avast"],
    ["listen", "hark"],
    ["old", "auld"],
    ["drink", "grog"],
    ["beer", "grog"],
    ["food", "grub"],
    ["ship", "vessel"],
    ["boat", "vessel"],
    ["bathroom", "head"],
    ["toilet", "head"],
    ["here", "o'er here"],
    ["there", "yonder"],
    ["before", "afore"],
    ["are", "be"],
    ["is", "be"],
    ["am", "be"],
    ["was", "were"],
    ["very", "mighty"],
    ["big", "mighty"],
    ["strong", "hearty"],
    ["good", "fine"],
    ["excellent", "grand"],
    ["crazy", "mad"],
    ["because", "fer"],
    ["for", "fer"],
    ["never", "ne'er"],
    ["over", "o'er"],
    ["sailor", "sea dog"],
    ["enemy", "scurvy dog"],
    ["idiot", "scallywag"],
    ["coward", "bilge rat"]
  ];

  const OLD_ENGLISH_DICT = [
    ["you are", "thou art"],
    ["are you", "art thou"],
    ["will you", "wilt thou"],
    ["do you", "dost thou"],
    ["you have", "thou hast"],
    ["you will", "thou shalt"],
    ["you would", "thou wouldst"],
    ["yourself", "thyself"],
    ["yours", "thine"],
    ["your", "thy"],
    ["you", "thou"],
    ["am", "art"],
    ["have", "hast"],
    ["has", "hath"],
    ["will", "shall"],
    ["would", "wouldst"],
    ["does", "doth"],
    ["do", "dost"],
    ["did", "didst"],
    ["yes", "yea"],
    ["no", "nay"],
    ["hello", "hail"],
    ["hi", "hail"],
    ["goodbye", "farewell"],
    ["bye", "farewell"],
    ["friend", "good fellow"],
    ["friends", "good fellows"],
    ["my", "mine"],
    ["before", "ere"],
    ["soon", "anon"],
    ["always", "evermore"],
    ["never", "nevermore"],
    ["very", "most"],
    ["children", "babes"],
    ["child", "babe"],
    ["man", "gentleman"],
    ["woman", "maiden"],
    ["people", "folk"],
    ["here", "hither"],
    ["there", "thither"],
    ["where", "whither"],
    ["why", "wherefore"],
    ["please", "prithee"],
    ["sorry", "forgive me"],
    ["stupid", "foolish"],
    ["crazy", "mad"],
    ["cool", "wondrous"],
    ["awesome", "wondrous"],
    ["great", "grand"],
    ["okay", "well enough"],
    ["alright", "well enough"],
    ["now", "anon"],
    ["today", "this day"],
    ["tomorrow", "the morrow"],
    ["yesterday", "yestermorn"],
    ["old", "olden"],
    ["love", "adore"],
    ["like", "fancy"],
    ["know", "ken"]
  ];

  window.UTG_PERSONA_DICTS = { pirate: PIRATE_DICT, oldEnglish: OLD_ENGLISH_DICT };

  /* =================================================================
     Matcher builder
     -----------------------------------------------------------------
     Longest-phrase-first: sort by word count DESCENDING so multi-word
     phrases ("how are you") are tried before the single words they contain
     ("you", "are"). Within the same word count, authored order is preserved.

     One big case-insensitive regex alternation is built. A match counts only
     if no letter (of any script, accented included) touches it, directly or
     through an apostrophe (' or ’). That does two jobs at once:
       1. Contractions: it stops "you" firing inside "you're" and "am" inside
          "ma'am", so the dedicated "you're" entry wins.
       2. Prefix words: it stops "friend" firing inside "friends" and "do"
          inside "does", so the longer/base entry wins regardless of order.
     A single left-to-right exec() pass applies every substitution; a rejected
     match is rescanned from its next character, so it cannot swallow a phrase
     that starts inside it ("somehow are you" still finds "are you").
     ================================================================= */

  function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function wordCount(phrase) {
    const t = String(phrase).trim();
    return t ? t.split(/\s+/).length : 0;
  }

  // Normalize a matched slice to the dictionary key form (lowercase, single
  // spaces, straight apostrophe) so the replacement lookup is robust to case,
  // extra whitespace and typographic apostrophes.
  function normalizePhrase(match) {
    return String(match).toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").trim();
  }

  // Ends in a word character, optionally followed by an apostrophe. Tested
  // against the text before a match (not a lookbehind, which older Safari
  // cannot parse).
  const WORD_BEFORE = /[\p{L}\p{M}\p{N}_]['’]?$/u;

  function buildMatcher(dict) {
    // Stable sort by word count DESC (index tiebreaker keeps authored order).
    const sorted = dict
      .map(function (pair, i) { return { pair: pair, i: i }; })
      .sort(function (a, b) {
        return (wordCount(b.pair[0]) - wordCount(a.pair[0])) || (a.i - b.i);
      })
      .map(function (x) { return x.pair; });

    const map = Object.create(null);
    const patterns = [];
    sorted.forEach(function (entry) {
      const phrase = entry[0];
      const repl = entry[1];
      const key = normalizePhrase(phrase);
      if (!(key in map)) map[key] = repl; // first (longest/earliest) wins on dup
      // Each word escaped; run-of-whitespace between words matches as \s+.
      const body = phrase
        .trim()
        .split(/\s+/)
        .map(escapeRegex)
        .join("\\s+")
        .replace(/'/g, "['’]");
      patterns.push(body);
    });

    const regex = new RegExp("(?:" + patterns.join("|") + ")(?!['’]?[\\p{L}\\p{M}])", "giu");
    return { regex: regex, map: map };
  }

  /* =================================================================
     Capitalization preservation
     -----------------------------------------------------------------
     Map the ORIGINAL matched text's casing pattern onto the replacement:
       ALL CAPS  -> uppercase the whole replacement
       First cap -> uppercase only the replacement's first letter
       otherwise -> leave the replacement exactly as authored
     ================================================================= */

  function applyCase(matched, repl) {
    const hasLetter = /[A-Za-z]/.test(matched);
    if (hasLetter && matched === matched.toUpperCase() && matched !== matched.toLowerCase()) {
      return repl.toUpperCase();
    }
    const firstLetter = matched.match(/[A-Za-z]/);
    if (firstLetter && firstLetter[0] === firstLetter[0].toUpperCase()) {
      return repl.replace(/[A-Za-z]/, function (c) { return c.toUpperCase(); });
    }
    return repl;
  }

  /* =================================================================
     Deterministic per-persona flourish (applied AFTER substitution).
     Pirate: always append a fixed "arrr". Old English: nothing.
     ================================================================= */

  function pirateFlourish(s) {
    let trimmed = s.replace(/\s+$/, "");
    if (!trimmed) return s;
    const last = trimmed.charAt(trimmed.length - 1);
    if (last === "!" || last === "?") return trimmed + " Arrr!";
    if (last === ".") trimmed = trimmed.slice(0, -1);
    return trimmed + ", arrr!";
  }

  const MATCHERS = {
    pirate: buildMatcher(PIRATE_DICT),
    oldEnglish: buildMatcher(OLD_ENGLISH_DICT)
  };

  // Pure/deterministic: same (text, personaKey) always yields the same string.
  function translate(text, personaKey) {
    const str = String(text == null ? "" : text);
    const built = MATCHERS[personaKey];
    if (!built || !str.trim()) return str;
    const regex = built.regex;
    let out = "";
    let copied = 0; // end of the source text already written to out
    let found;
    regex.lastIndex = 0;
    while ((found = regex.exec(str)) !== null) {
      const match = found[0];
      const offset = found.index;
      if (WORD_BEFORE.test(str.slice(Math.max(0, offset - 3), offset))) {
        regex.lastIndex = offset + 1;
        continue;
      }
      const repl = built.map[normalizePhrase(match)];
      if (repl == null) continue; // safety: shouldn't happen
      const cased = applyCase(match, repl);
      out += str.slice(copied, offset) +
        (match.indexOf("’") === -1 ? cased : cased.replace(/'/g, "’"));
      copied = offset + match.length;
    }
    out += str.slice(copied);
    if (personaKey === "pirate") out = pirateFlourish(out);
    return out;
  }

  window.UTG_personaTranslate = translate;

  /* =================================================================
     Generic page controller (gated on window.UTG_PERSONA_PAGE + mounts)
     ================================================================= */

  const CFG = window.UTG_PERSONA_PAGE;
  if (!CFG) return;

  let copyTimer = null;

  // Clipboard copy with an execCommand fallback and a label swap. The label
  // says "Copied!" only once the clipboard accepted the text, and "Failed"
  // otherwise (2026-11-21: a refused copy used to say "Copied!"). Same contract
  // as script.js's writeClipboard, which these pages do not load. Standalone here.
  function writeClipboard(value) {
    const ns = window.UltraTextGen;
    if (ns && typeof ns.writeClipboard === "function") return ns.writeClipboard(value);
    const legacy = function () {
      const focused = document.activeElement;
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = !!document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (focused && typeof focused.focus === "function") focused.focus({ preventScroll: true });
      return ok ? Promise.resolve() : Promise.reject(new Error("copy refused"));
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(value).catch(legacy);
    }
    return legacy();
  }

  function copyToClipboard(value, btn) {
    const show = function (label, cls) {
      if (!btn) return;
      if (btn.dataset.origLabel == null) btn.dataset.origLabel = btn.textContent;
      btn.classList.remove("is-copied", "is-copy-failed");
      btn.classList.add(cls);
      btn.textContent = label;
      if (window.UltraTextGen && window.UltraTextGen.announce) window.UltraTextGen.announce(label);
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(function () {
        btn.textContent = btn.dataset.origLabel;
        btn.classList.remove(cls);
      }, 1400);
    };
    writeClipboard(value).then(function () {
      // One copy_text row on success, through header.js trackCopy; the
      // method is not a catalogue one, so the typed text stays out (2026-11-08).
      if (window.UltraTextGen && window.UltraTextGen.trackCopy) window.UltraTextGen.trackCopy("persona_translator", value);
      show("Copied!", "is-copied");
    }, function () { show("Failed", "is-copy-failed"); });
  }

  function initController() {
    const input = document.getElementById("persona-input");
    const output = document.getElementById("persona-output");
    if (!input || !output) return; // nothing to wire up on this page

    const copyBtn = document.getElementById("persona-copy");
    const clearBtn = document.getElementById("persona-clear");
    const counter = document.getElementById("persona-count");
    const key = CFG.key;
    const demoText = CFG.demoText || "";
    let currentOutput = "";

    function render() {
      const raw = input.value;
      // Fall back to the demo sentence when the box is empty, so the page never
      // shows a blank output on first load.
      const source = (raw && raw.trim()) ? raw : demoText;
      currentOutput = translate(source, key);
      output.textContent = currentOutput;
      if (counter) counter.textContent = String(input.value.length);
    }

    let timer = null;
    input.addEventListener("input", function () {
      if (timer) clearTimeout(timer);
      timer = setTimeout(render, 120);
    });

    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        input.value = "";
        render();
        input.focus();
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        copyToClipboard(currentOutput, copyBtn);
      });
    }

    render();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initController);
  } else {
    initController();
  }
})();
