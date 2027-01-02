/* ==========================================================
   counterFrequency.js
   Counting engine and page controller for /character-counter/frequency/.

   One text, three tallies, each sorted by count and then alphabetically:
     letters     every letter with its accent; capitals counted with their
                 small letters unless the page keeps case apart, and an
                 option that strips accent marks (é, è, ê all count as e)
     characters  every visible character as the browser draws it
                 (Intl.Segmenter graphemes), so a ZWJ family, a flag, a
                 skin-toned emoji and a letter with a combining mark are one
                 each; spaces and line breaks only when the page asks
     words       word-like Intl.Segmenter segments, so Chinese, Japanese and
                 Thai split without spaces; compared in lower case unless the
                 page keeps case apart

   Text is NFC-normalised first, so an accent typed as a separate mark and
   the same letter typed as one character share a row.

   Nothing typed leaves the page: it never enters the URL or any storage,
   the CSV is built in the browser, and the two analytics rows (copy_text
   through header.js trackCopy, output_download through
   trackOutputDownload) carry a fixed method or surface id naming the tab,
   never the text, its length or a row of the table.

   The engine needs no DOM; counterFrequency.test.js runs it in Node:
       node js/counter/counterFrequency.test.js
   ========================================================== */
(function () {
  "use strict";

  const HAS_SEGMENTER = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function";

  const LETTER_START_RE = /^\p{L}/u;
  // Only Latin, Greek and Cyrillic marks are accents: elsewhere a mark is a
  // vowel sign or a voicing mark, and dropping it changes the letter.
  const ACCENTED_RE = /([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{M}+/gu;
  const SPACE_RE = /^\s+$/u;
  const INVISIBLE_RE = /^[\p{Cc}\p{Cf}\p{Z}\s]+$/u;
  const NON_ASCII_RE = /[^\x00-\x7F]/;
  // Used only where the browser has no Intl.Segmenter.
  const FALLBACK_GRAPHEME_RE = /\P{M}\p{M}*|\p{M}+/gsu;
  const FALLBACK_WORD_RE = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['\u{2019}][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu;

  const KINDS = ["letters", "characters", "words"];
  const HEADS = { letters: "Letter", characters: "Character", words: "Word" };

  /* Characters that draw nothing get a name in brackets, so a row is never a
     blank cell and the plain-text copy never carries a raw tab or line break. */
  const NAMED = {
    " ": "space",
    "\n": "line break",
    "\r\n": "line break",
    "\r": "line break",
    "\t": "tab",
    "\u{A0}": "no-break space",
    "\u{3000}": "ideographic space"
  };

  function nfc(s) {
    return NON_ASCII_RE.test(s) ? s.normalize("NFC") : s;
  }

  function useSegmenter(opts) {
    return HAS_SEGMENTER && !(opts && opts.segmenter === false);
  }

  function graphemesOf(text, opts) {
    if (useSegmenter(opts)) {
      const out = [];
      for (const part of new Intl.Segmenter(opts && opts.lang, { granularity: "grapheme" }).segment(text)) {
        out.push(part.segment);
      }
      return out;
    }
    return text.match(FALLBACK_GRAPHEME_RE) || [];
  }

  function wordsOf(text, opts) {
    if (useSegmenter(opts)) {
      const out = [];
      for (const part of new Intl.Segmenter(opts && opts.lang, { granularity: "word" }).segment(text)) {
        if (part.isWordLike) out.push(part.segment);
      }
      return out;
    }
    return text.match(FALLBACK_WORD_RE) || [];
  }

  function stripMarks(s) {
    const bare = s.normalize("NFD").replace(ACCENTED_RE, "$1").normalize("NFC");
    return bare || s;
  }

  function codePointOrder(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  /** Count desc, then alphabetical in the page's language, then by code point
      so two items the collator calls equal still sort the same every time. */
  function tally(items, kind, opts) {
    const map = new Map();
    let total = 0;
    items.forEach((item) => {
      map.set(item, (map.get(item) || 0) + 1);
      total++;
    });
    const collator = new Intl.Collator((opts && opts.lang) || "en");
    const rows = [];
    map.forEach((count, item) => {
      rows.push({ item: item, count: count, share: total ? count / total : 0 });
    });
    rows.sort((a, b) => (b.count - a.count) || collator.compare(a.item, b.item) || codePointOrder(a.item, b.item));
    return {
      kind: kind,
      rows: rows,
      total: total,
      distinct: rows.length,
      segmented: useSegmenter(opts)
    };
  }

  /** Letters: a character that starts with a letter, with its accent marks. */
  function letters(text, opts) {
    const o = opts || {};
    const items = [];
    graphemesOf(nfc(String(text == null ? "" : text)), o).forEach((g) => {
      if (!LETTER_START_RE.test(g)) return;
      let key = g;
      if (!o.keepCase) key = nfc(key.toLowerCase());
      if (o.foldAccents) key = stripMarks(key);
      items.push(key);
    });
    return tally(items, "letters", o);
  }

  /** Characters: every grapheme; whitespace only with includeWhitespace. */
  function characters(text, opts) {
    const o = opts || {};
    const items = [];
    graphemesOf(nfc(String(text == null ? "" : text)), o).forEach((g) => {
      if (!o.includeWhitespace && SPACE_RE.test(g)) return;
      items.push(g);
    });
    return tally(items, "characters", o);
  }

  /** Words: word-like segments, in lower case unless keepCase. */
  function words(text, opts) {
    const o = opts || {};
    const items = wordsOf(nfc(String(text == null ? "" : text)), o).map((w) => (o.keepCase ? w : nfc(w.toLowerCase())));
    return tally(items, "words", o);
  }

  function count(kind, text, opts) {
    if (kind === "characters") return characters(text, opts);
    if (kind === "words") return words(text, opts);
    return letters(text, opts);
  }

  function hex(cp) {
    return "U+" + cp.toString(16).toUpperCase().padStart(4, "0");
  }

  /** What a row shows for its item: the item itself, or a name in brackets
      for a character that draws nothing. */
  function itemLabel(item) {
    if (Object.prototype.hasOwnProperty.call(NAMED, item)) return "[" + NAMED[item] + "]";
    if (INVISIBLE_RE.test(item)) return "[" + Array.from(item).map((c) => hex(c.codePointAt(0))).join(" ") + "]";
    return item;
  }

  /** The share as the table shows it: one decimal, and never 0.0% for a row
      that occurs. */
  function formatShare(n, total) {
    if (!total) return "0%";
    const tenths = Math.round((n * 1000) / total);
    if (tenths === 0 && n > 0) return "<0.1%";
    return (tenths / 10).toFixed(1) + "%";
  }

  /** The share in a CSV: two decimals and a number a spreadsheet reads. */
  function csvShare(n, total) {
    if (!total) return "0.00%";
    return (Math.round((n * 10000) / total) / 100).toFixed(2) + "%";
  }

  /** The table as tab-separated plain text, header first. */
  function toPlainText(result) {
    const lines = [[HEADS[result.kind], "Count", "Share"].join("\t")];
    result.rows.forEach((r) => {
      lines.push([itemLabel(r.item), String(r.count), formatShare(r.count, result.total)].join("\t"));
    });
    return lines.join("\n");
  }

  /* RFC 4180 quoting. A cell longer than one character that starts with
     = + - or @ is prefixed with an apostrophe, so a spreadsheet does not run
     it as a formula; a lone "=" or "-" is a character and stays as it is. */
  function csvCell(value) {
    let s = String(value);
    if (/^[=+\-@\t\r]./su.test(s)) s = "'" + s;
    return /[",\r\n]|^\s|\s$/.test(s) ? "\"" + s.replace(/"/g, "\"\"") + "\"" : s;
  }

  /** The table as CSV, header first, CRLF line ends (the download adds a BOM). */
  function toCsv(result) {
    const lines = [[HEADS[result.kind], "Count", "Share"].map(csvCell).join(",")];
    result.rows.forEach((r) => {
      lines.push([csvCell(itemLabel(r.item)), String(r.count), csvShare(r.count, result.total)].join(","));
    });
    return lines.join("\r\n") + "\r\n";
  }

  const engine = {
    KINDS: KINDS,
    HEADS: HEADS,
    hasSegmenter: HAS_SEGMENTER,
    letters: letters,
    characters: characters,
    words: words,
    count: count,
    itemLabel: itemLabel,
    formatShare: formatShare,
    csvShare: csvShare,
    csvCell: csvCell,
    toPlainText: toPlainText,
    toCsv: toCsv
  };

  const root = typeof window !== "undefined" ? window : globalThis;
  root.UltraTextGen = root.UltraTextGen || {};
  root.UltraTextGen.counterFrequency = engine;

  /* ---------------------------------------------------------- page */
  if (typeof document === "undefined") return;

  const ROW_LIMIT = 100;
  const DEBOUNCE_LONG = 200;
  const LONG_TEXT = 20000;
  const FILES = { letters: "letter-frequency.csv", characters: "character-frequency.csv", words: "word-frequency.csv" };
  /* Fixed ids for the two analytics rows, one per tab, written out in full so
     no value is ever assembled at the call site. */
  const COPY_METHODS = { letters: "frequency_letters", characters: "frequency_characters", words: "frequency_words" };

  function trackCsv(kind) {
    const ns = window.UltraTextGen;
    if (!ns || typeof ns.trackOutputDownload !== "function") return;
    if (kind === "letters") ns.trackOutputDownload("frequency_letters", "csv");
    else if (kind === "characters") ns.trackOutputDownload("frequency_characters", "csv");
    else if (kind === "words") ns.trackOutputDownload("frequency_words", "csv");
  }
  const NOUNS = {
    letters: ["letter", "letters"],
    characters: ["character", "characters"],
    words: ["word", "words"]
  };
  const EMPTY = {
    letters: "Type or paste text to see how often each letter occurs.",
    characters: "Type or paste text to see how often each character occurs.",
    words: "Type or paste text to see how often each word occurs."
  };
  const NONE = {
    letters: "No letters in this text. The Characters tab counts digits, punctuation and emoji.",
    characters: "Only spaces and line breaks so far. Tick the box above to count them.",
    words: "No words in this text. The Characters tab counts punctuation and emoji."
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function plural(n, kind) {
    return n.toLocaleString() + " " + NOUNS[kind][n === 1 ? 0 : 1];
  }

  function init() {
    const input = document.getElementById("freqInput");
    const tbody = document.getElementById("freqRows");
    if (!input || !tbody) return;

    const lang = document.documentElement.lang || "en";
    const tabs = Array.from(document.querySelectorAll("[data-freq-kind]"));
    const panel = document.getElementById("freqPanel");
    const options = Array.from(document.querySelectorAll("[data-freq-for]"));
    const summary = document.getElementById("freqSummary");
    const head = document.getElementById("freqHeadItem");
    const wrap = document.getElementById("freqTableWrap");
    const moreBtn = document.getElementById("freqMoreBtn");
    const copyBtn = document.getElementById("freqCopyBtn");
    const csvBtn = document.getElementById("freqCsvBtn");
    const clearBtn = document.getElementById("freqClearBtn");
    const note = document.getElementById("freqNote");
    const box = (id) => document.getElementById(id);
    const toggles = {
      lettersCase: box("freqLettersCase"),
      lettersAccents: box("freqLettersAccents"),
      charsSpace: box("freqCharsSpace"),
      wordsCase: box("freqWordsCase")
    };

    let kind = "letters";
    let showAll = false;
    let result = null;
    let timer = 0;

    function optsFor(k) {
      const on = (t) => !!(t && t.checked);
      if (k === "characters") return { lang: lang, includeWhitespace: on(toggles.charsSpace) };
      if (k === "words") return { lang: lang, keepCase: on(toggles.wordsCase) };
      return { lang: lang, keepCase: on(toggles.lettersCase), foldAccents: on(toggles.lettersAccents) };
    }

    function renderRows() {
      tbody.textContent = "";
      const rows = showAll ? result.rows : result.rows.slice(0, ROW_LIMIT);
      const top = result.rows.length ? result.rows[0].count : 1;
      const frag = document.createDocumentFragment();
      rows.forEach((r) => {
        const tr = el("tr");
        const label = engine.itemLabel(r.item);
        const itemTd = el("td", "freq-item");
        const itemSpan = el("span", label === r.item ? "freq-glyph" : "freq-name", label);
        itemSpan.setAttribute("dir", "auto");
        itemTd.appendChild(itemSpan);
        tr.appendChild(itemTd);
        tr.appendChild(el("td", "num", r.count.toLocaleString()));
        const shareTd = el("td", "num freq-share");
        const bar = el("span", "freq-bar");
        bar.setAttribute("aria-hidden", "true");
        const fill = el("span", "freq-bar-fill");
        fill.style.width = Math.max(2, Math.round((r.count / top) * 100)) + "%";
        bar.appendChild(fill);
        shareTd.appendChild(bar);
        shareTd.appendChild(el("span", "freq-share-num", engine.formatShare(r.count, result.total)));
        tr.appendChild(shareTd);
        frag.appendChild(tr);
      });
      tbody.appendChild(frag);
      const hiddenRows = result.rows.length - rows.length;
      if (moreBtn) {
        moreBtn.hidden = !(result.rows.length > ROW_LIMIT);
        moreBtn.textContent = hiddenRows > 0
          ? "Show all " + result.rows.length.toLocaleString() + " rows"
          : "Show the top " + ROW_LIMIT;
      }
    }

    function render() {
      timer = 0;
      const text = input.value;
      result = engine.count(kind, text, optsFor(kind));
      if (head) head.textContent = engine.HEADS[kind];
      const has = result.total > 0;
      if (!text) summary.textContent = EMPTY[kind];
      else if (!has) summary.textContent = NONE[kind];
      else summary.textContent = plural(result.total, kind) + ", " + result.distinct.toLocaleString() + " different";
      if (wrap) wrap.hidden = !has;
      if (copyBtn) copyBtn.disabled = !has;
      if (csvBtn) csvBtn.disabled = !has;
      if (clearBtn) clearBtn.hidden = !text;
      if (note) note.hidden = result.segmented || kind === "letters" || !text;
      if (has) renderRows();
      else {
        tbody.textContent = "";
        if (moreBtn) moreBtn.hidden = true;
      }
    }

    function schedule() {
      if (timer) clearTimeout(timer);
      if (input.value.length > LONG_TEXT) timer = setTimeout(render, DEBOUNCE_LONG);
      else render();
    }

    function selectTab(next, focus) {
      kind = next;
      showAll = false;
      tabs.forEach((t) => {
        const on = t.getAttribute("data-freq-kind") === next;
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
        t.classList.toggle("is-active", on);
        if (on && panel) panel.setAttribute("aria-labelledby", t.id);
        if (on && focus) t.focus();
      });
      options.forEach((o) => { o.hidden = o.getAttribute("data-freq-for") !== next; });
      render();
    }

    tabs.forEach((t, i) => {
      t.addEventListener("click", () => selectTab(t.getAttribute("data-freq-kind"), false));
      t.addEventListener("keydown", (e) => {
        let j = -1;
        if (e.key === "ArrowRight") j = (i + 1) % tabs.length;
        else if (e.key === "ArrowLeft") j = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === "Home") j = 0;
        else if (e.key === "End") j = tabs.length - 1;
        if (j < 0) return;
        e.preventDefault();
        selectTab(tabs[j].getAttribute("data-freq-kind"), true);
      });
    });

    Object.keys(toggles).forEach((k) => {
      if (toggles[k]) toggles[k].addEventListener("change", () => { showAll = false; render(); });
    });

    input.addEventListener("input", () => { showAll = false; schedule(); });

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        input.value = "";
        input.focus();
        render();
      });
    }

    if (moreBtn) {
      moreBtn.addEventListener("click", () => {
        showAll = !showAll;
        renderRows();
      });
    }

    function flash(btn, text, failed) {
      if (btn._timer) clearTimeout(btn._timer); else btn._prev = btn.textContent;
      btn.textContent = text;
      btn.classList.toggle("copy-error", !!failed);
      btn._timer = setTimeout(() => {
        btn.textContent = btn._prev;
        btn.classList.remove("copy-error");
        btn._timer = 0;
      }, 1500);
    }

    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        if (!result || !result.total) return;
        const text = engine.toPlainText(result);
        try {
          await navigator.clipboard.writeText(text);
          /* The method names the tab; header.js sends no copy_item for it. */
          const ns = window.UltraTextGen;
          if (ns && typeof ns.trackCopy === "function") ns.trackCopy(COPY_METHODS[kind], text);
          flash(copyBtn, "Copied");
        } catch (err) {
          console.error("Copy failed:", err);
          flash(copyBtn, "✗ Failed", true);
        }
      });
    }

    if (csvBtn) {
      csvBtn.addEventListener("click", () => {
        if (!result || !result.total) return;
        const blob = new Blob(["\u{FEFF}" + engine.toCsv(result)], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = FILES[kind];
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        trackCsv(kind);
      });
    }

    selectTab(kind, false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
