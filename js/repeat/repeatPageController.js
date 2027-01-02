/* ==========================================================================
   UltraTextGen — repeatPageController.js
   Takes over the /usecase/repeat-text/ page. Must load AFTER script.js
   (which it suppresses via window.UTG_REPEAT_MODE). One job, one arrangement
   picker (no mode tabs): repeat a phrase N times and arrange the copies —
   inline, block, or a shape (pyramid, reverse pyramid, staircase, diagonal,
   box grid).

   It reuses #resultsGrid + the .style-card / .copy-btn contract (with
   dataset.text), so script.js's document-level clipboard + toast handler does
   the copying — never reimplemented here. It reuses the scrolling-text build:
   window.UTG_SCROLL_DATA.DIVIDERS for the divider picker and
   window.UTG_SCROLL_BUILDERS (via repeatShapes.js) for the repeat-and-join.

   applyStylePerLine and makePlatformSafe are re-implemented locally on purpose
   (each is tiny), keeping this module independent — same spirit as
   verticalLayouts.js's intentionally-duplicated FLIP_MAP.

   Requires (loaded before this): styles.js, renderer.js, scrollData.js,
   scrollBuilders.js, repeatData.js, repeatShapes.js, script.js.
   ========================================================================== */

(function () {
  "use strict";

  const Render = window.UltraTextGenRender;
  const stylesRegistry = window.textStyles || {};
  /* Shared namespace owned by script.js — result sharing lives there so every
     generator uses one implementation (script.js loads before this file). */
  const UTG = window.UltraTextGen || {};
  const DATA = window.UTG_REPEAT_DATA;
  const SCROLL_DATA = window.UTG_SCROLL_DATA;
  const B = window.UTG_SCROLL_BUILDERS;
  const SHAPES_API = window.UTG_REPEAT_SHAPES;
  if (!Render || !DATA || !SCROLL_DATA || !B || !SHAPES_API) return;

  const SHAPES = SHAPES_API.SHAPES;

  /* Visible words. English is the default; a localised page sets
     window.UTG_REPEAT_I18N before the deferred scripts run, and any key it
     leaves out stays English. Shape ids, divider ids and the "Normal" style
     id are never translated: links and analytics read them. */
  const OWN = window.UTG_REPEAT_I18N || {};
  const T = Object.assign({
    output: "Output: {copies} copies · {chars} characters · {lines} lines",
    steppedCap: "{shape} stops at {copies} copies, because each line indents further than the last. Block, Inline, the pyramids and Box Grid go to {max}.",
    stylesSkipped: "Font styles are skipped for a block this large, so the page stays responsive. The plain block above is complete; a lower count or a shorter phrase brings the styled cards back.",
    normal: "Normal",
    chars: "{n} chars",
    copy: "Copy",
    dividerTitle: "Divider: {symbol}",
    noDivider: "No divider",
    samplePhrase: "hi",  // drawn in each shape's mini preview
    defaultPhrase: (DATA.DEFAULTS && DATA.DEFAULTS.phrase) || "Sorry",
    presets: DATA.PRESET_MESSAGES,
    shapes: {},        // { shapeId: { label, description } }
    dividerTabs: {},   // { tabKey: label }
    dividerLabels: {}  // { dividerId: label }
  }, OWN);

  function fill(template, values) {
    return template.replace(/\{(\w+)\}/g, function (m, key) {
      return values[key] != null ? String(values[key]) : m;
    });
  }

  function shapeText(shape, field) {
    let own = T.shapes[shape.id];
    return (own && own[field]) || shape[field];
  }

  /* Cards rendered immediately; the rest render when scrolled near. A repeated
     block can be tall, so start with fewer and cap the total (mirrors the
     scrolling-text controller's exact constants). */
  const INITIAL_CARDS = 18;
  const MAX_STYLE_CARDS = 60;

  /* Restyling is per line, and a handful of styles (the alternating ones)
     cost about 0.1ms per character, so the cost is set by how much DIFFERENT
     text there is to restyle, not by the copy count: a 1000-line block is one
     line restyled and reused. Above this many characters of distinct text the
     page shows the plain block only and says why. Measured in Chromium on
     2026-10-08: 1000 hearts on one line is 2,999 characters and restyles in
     about a second spread over small tasks; a 120-character phrase on one
     line at 1000 copies would be 121,000 characters and about 12 seconds for
     each alternating style. */
  const STYLE_CHAR_BUDGET = 4000;
  /* And a ceiling on the block itself: every styled card is another copy of
     it in the page, so 18 cards of a 121,000-character block held the main
     thread for up to 1.8 seconds in layout alone, after the styling was
     memoised. The plain card always renders, at any size. */
  const STYLE_OUTPUT_BUDGET = 30000;
  /* Styles are computed in slices of about this many milliseconds, yielding
     between slices, so typing and scrolling stay responsive while the cards
     fill in. */
  const STYLE_SLICE_MS = 40;

  /* Invisible-but-real character (Braille Pattern Blank). Instagram/TikTok and
     similar apps strip empty lines and leading spaces on save; indentation and
     blank lines rebuilt from U+2800 survive (same trick as vertical text). */
  const BRAILLE_BLANK = "⠀";

  /* ---- State ---- */
  let currentShapeId = (DATA.DEFAULTS && DATA.DEFAULTS.shape) || "block";
  let repeatCount = (DATA.DEFAULTS && DATA.DEFAULTS.count) || 100;
  let columns = (DATA.DEFAULTS && DATA.DEFAULTS.columns) || SHAPES_API.DEFAULT_COLUMNS;
  let currentDivider = pickDefaultDivider();
  let currentDividerTab = dividerTabFor(currentDivider) || Object.keys(SCROLL_DATA.DIVIDERS)[0] || "basics";
  let lazyObserver = null;
  let renderTimer = null;
  let renderToken = 0;
  let linkedText = null;    // what a ?q=/?text= link put in the box
  let renderedPhrase = null;

  /* ---- Helpers ---- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

  function el(tag, className, text) {
    let node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function charLen(str) { return B.charLen(str); }

  function shapeById(id) {
    return SHAPES.filter(function (s) { return s.id === id; })[0] || SHAPES[0];
  }

  function pickDefaultDivider() {
    /* Default to "None" so the primary output ("sorry 100 times") is a clean
       repeated list; users can add a divider for inline/block if they want. */
    let basics = SCROLL_DATA.DIVIDERS.basics;
    if (basics && basics.length) return basics[0];
    let first = SCROLL_DATA.DIVIDERS[Object.keys(SCROLL_DATA.DIVIDERS)[0]];
    return (first && first[0]) || { id: "none", label: "None", symbol: "" };
  }

  function dividerTabFor(divider) {
    if (!divider) return null;
    let keys = Object.keys(SCROLL_DATA.DIVIDERS);
    for (let i = 0; i < keys.length; i++) {
      let list = SCROLL_DATA.DIVIDERS[keys[i]] || [];
      for (let j = 0; j < list.length; j++) {
        if (list[j].id === divider.id) return keys[i];
      }
    }
    return null;
  }

  function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  /* Style a possibly multi-line string line-by-line, so reversing/transform
     styles never fold across newlines. Blank lines stay blank. */
  /* A line's leading indent is kept out of the style and put back after it,
     so the lines of a shape that differ only by indent (staircase, diagonal,
     the pyramids' padding) are restyled once, and a reversing style cannot
     carry the indent to the end of the line where it would be trimmed. */
  function applyStylePerLine(text, key) {
    let style = key ? stylesRegistry[key] : null;
    if (!style) return text;
    let memo = new Map();
    return text.split("\n").map(function (line) {
      if (line === "") return "";
      let lead = line.match(/^ */)[0];
      let body = line.slice(lead.length);
      if (!memo.has(body)) {
        let out;
        try { out = Render.renderAny(body, style); } catch (e) { out = body; }
        memo.set(body, out);
      }
      return lead + memo.get(body);
    }).join("\n");
  }

  /* How much distinct text applyStylePerLine would restyle. */
  function distinctStyleLength(text) {
    let seenLines = new Set();
    let total = 0;
    text.split("\n").forEach(function (line) {
      let body = line.replace(/^ +/, "");
      if (body && !seenLines.has(body)) { seenLines.add(body); total += body.length; }
    });
    return total;
  }

  /* Pad blank lines and rebuild leading indents from U+2800 so a shape's
     centering / indentation survives apps that strip whitespace. Applied last,
     after styling — mirrors verticalPageController.js's makePlatformSafe. */
  function makePlatformSafe(text) {
    return text.split("\n").map(function (line) {
      let noTrail = line.replace(/[ \t]+$/, "");
      if (noTrail === "") return BRAILLE_BLANK;
      return noTrail.replace(/^ +/, function (m) {
        return BRAILLE_BLANK.repeat(m.length);
      });
    }).join("\n");
  }

  /* --------------------------------------------------------------------------
     Build the plain (unstyled) arrangement from the current controls.
     -------------------------------------------------------------------------- */
  function currentPhrase() {
    let input = $("#repeatPhraseInput");
    return input ? input.value : "";
  }

  /* The copy count the current shape will actually build: the stepped shapes
     stop at STEPPED_MAX (see repeatShapes.js). */
  function shapeCount() {
    let shape = shapeById(currentShapeId);
    return SHAPES_API.clampCount(repeatCount, shape.maxCount);
  }

  function buildArrangement() {
    let shape = shapeById(currentShapeId);
    return shape.fn(currentPhrase(), repeatCount, {
      divider: currentDivider ? currentDivider.symbol : "",
      columns: columns
    });
  }

  /* --------------------------------------------------------------------------
     Output note (copies / characters / lines)
     -------------------------------------------------------------------------- */
  function renderNote(rawText) {
    let note = $("#repeatNote");
    if (!note) return;
    note.innerHTML = "";
    if (!rawText) return;
    let copies = shapeCount();
    let lines = rawText.split("\n").length;
    note.appendChild(el("span", "scroll-fit-count",
      fill(T.output, { copies: copies, chars: charLen(rawText), lines: lines })));
    /* Say it when the shape built fewer copies than were asked for, rather
       than letting the count read 1000 over a 200-line staircase. */
    if (copies < SHAPES_API.clampCount(repeatCount)) {
      note.appendChild(el("span", "scroll-fit-count",
        fill(T.steppedCap, { shape: shapeText(shapeById(currentShapeId), "label"), copies: copies, max: SHAPES_API.MAX_COUNT })));
    }
  }

  /* --------------------------------------------------------------------------
     Result cards
     -------------------------------------------------------------------------- */
  /* Result sharing — id is the style's own registry slug, or "normal" for the
     plain unstyled block this page leads with. The shape and copy count ride
     along so a shared link rebuilds the same arrangement. */
  function shareIdFor(name) {
    let style = stylesRegistry[name];
    return (style && style.slug) || (name ? String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-") : "");
  }

  function shareParams() {
    let shape = shapeById(currentShapeId);
    let none = pickDefaultDivider().id;
    return {
      shape: currentShapeId,
      n: shapeCount(),
      divider: shape.divider && currentDivider && currentDivider.id !== none ? currentDivider.id : "",
      cols: shape.columns ? columns : ""
    };
  }

  function buildCard(name, text) {
    let card = el("div", "style-card scroll-style-card repeat-style-card");
    let info = el("div", "style-info");
    /* "Normal" is the plain card's id; only its visible label is translated.
       Style names come from the registry and are the same on every page. */
    let label = name === "Normal" ? T.normal : name;
    info.appendChild(el("p", "style-name", label));
    info.appendChild(el("p", "scroll-card-meta", fill(T.chars, { n: charLen(text) })));

    let preview = el("div", "style-preview repeat-preview");
    preview.textContent = text;
    info.appendChild(preview);

    let btn = el("button", "copy-btn");
    btn.type = "button";
    btn.textContent = T.copy;
    btn.dataset.text = text;
    btn.dataset.style = name;
    if (!text) btn.disabled = true;
    if (UTG.decorateCopyButton) UTG.decorateCopyButton(btn);

    /* Copy + Share share one action row — these cards carry no Save button,
       so the core generator's triangle reduces to a pair here. */
    let actions = el("div", "result-share-row");
    actions.appendChild(btn);
    info.appendChild(actions);

    /* Result-level Share, built by the shared factory in script.js. The phrase
       lives in #repeatPhraseInput, not #mainInput, so it is stamped here. */
    let shareId = shareIdFor(name);
    if (UTG && UTG.buildShareActions) {
      actions.appendChild(UTG.buildShareActions({
        styleId: shareId,
        name: label,
        input: (($("#repeatPhraseInput") || {}).value || ""),
        params: shareParams(),
        disabled: !text,
        // Named so the share event can tell this lane from the main generator; an
        // unstamped button reads "unstamped" since 2026-11-01.
        surface: "repeat"
      }));
    }

    card.appendChild(info);
    if (UTG && UTG.markSharedCard) UTG.markSharedCard(card, shareId);
    return card;
  }

  /* Rebuild a results grid without destroying the Auto Ads units placed inside
     it (see clearGridKeepingAds in script.js). Falls back to a plain clear
     where script.js is not loaded. */
  function rebuildGrid(grid, build) {
    var U = window.UltraTextGen;
    if (U && U.rebuildGridKeepingAds) U.rebuildGridKeepingAds(grid, build);
    else { grid.innerHTML = ""; build(); }
  }

  /* A ?q= link opens filled. Once the box no longer holds the linked text,
     the parameter leaves the address bar, so a reload does not overwrite the
     visitor's own text with it (the same rule as script.js). */
  function dropStaleQuery() {
    try {
      let url = new URL(window.location.href);
      if (!["q", "text"].some((k) => url.searchParams.has(k))) return;
      ["q", "text"].forEach((k) => url.searchParams.delete(k));
      history.replaceState(history.state, "", url.toString());
    } catch (e) { /* no history API: nothing to tidy */ }
  }

  function renderResults() {
    let grid = $("#resultsGrid");
    if (!grid) return;
    renderedPhrase = currentPhrase();
    if (renderedPhrase !== linkedText) dropStaleQuery();
    if (lazyObserver) { lazyObserver.disconnect(); lazyObserver = null; }
    let token = ++renderToken;
    rebuildGrid(grid, function () { buildResults(grid, token); });
  }

  function buildResults(grid, token) {

    let rawText = buildArrangement();
    renderNote(rawText);
    if (!rawText) return;

    /* The plain (unstyled) block is the primary want on this page ("sorry
       100 times"), so it leads as its own "Normal" card, built at once. The
       Unicode styles follow, collapsing identical results. */
    let plain = makePlatformSafe(rawText);
    let items = [{ name: "Normal", text: plain }];
    let seen = {};
    seen[plain] = true;
    grid.appendChild(buildCard("Normal", plain));

    if (rawText.length > STYLE_OUTPUT_BUDGET || distinctStyleLength(rawText) > STYLE_CHAR_BUDGET) {
      let note = $("#repeatNote");
      if (note) {
        note.appendChild(el("span", "scroll-fit-count",
          T.stylesSkipped));
      }
      if (UTG && UTG.revealSharedCard) UTG.revealSharedCard(grid);
      return;
    }

    let names = Object.keys(stylesRegistry);
    let next = 0;
    let revealed = false;
    function reveal() {
      if (revealed) return;
      revealed = true;
      if (UTG && UTG.revealSharedCard) UTG.revealSharedCard(grid);
    }
    function finish() {
      reveal();
      if (items.length <= INITIAL_CARDS) return;
      let sentinel = el("div", "scroll-lazy-sentinel");
      grid.appendChild(sentinel);
      let renderRest = function () {
        if (lazyObserver) { lazyObserver.disconnect(); lazyObserver = null; }
        let frag = document.createDocumentFragment();
        items.slice(INITIAL_CARDS).forEach(function (item) {
          frag.appendChild(buildCard(item.name, item.text));
        });
        sentinel.replaceWith(frag);
      };
      if ("IntersectionObserver" in window) {
        lazyObserver = new IntersectionObserver(function (entries) {
          if (entries.some(function (e) { return e.isIntersecting; })) renderRest();
        }, { rootMargin: "100000px 0px 600px 0px" });
        lazyObserver.observe(sentinel);
      } else {
        renderRest();
      }
    }
    function step() {
      if (token !== renderToken) return;   // a newer render replaced this one
      let began = performance.now();
      while (next < names.length && items.length < MAX_STYLE_CARDS && performance.now() - began < STYLE_SLICE_MS) {
        let name = names[next++];
        let styled = makePlatformSafe(applyStylePerLine(rawText, name));
        if (seen[styled]) continue;
        seen[styled] = true;
        items.push({ name: name, text: styled });
        if (items.length <= INITIAL_CARDS) grid.appendChild(buildCard(name, styled));
        if (items.length === INITIAL_CARDS) reveal();
      }
      if (next < names.length && items.length < MAX_STYLE_CARDS) { setTimeout(step, 0); return; }
      finish();
    }
    step();
  }

  /* --------------------------------------------------------------------------
     Debounced render dispatch (for typing performance)
     -------------------------------------------------------------------------- */
  function triggerRender() {
    if (renderTimer) clearTimeout(renderTimer);
    renderTimer = setTimeout(renderResults, 120);
  }

  /* --------------------------------------------------------------------------
     Phrase presets
     -------------------------------------------------------------------------- */
  function buildPresets() {
    let host = $("#repeatPresets");
    if (!host) return;
    T.presets.forEach(function (phrase) {
      let chip = el("button", "scroll-preset-chip", phrase);
      chip.type = "button";
      chip.addEventListener("click", function () {
        let input = $("#repeatPhraseInput");
        if (!input) return;
        input.value = phrase;
        renderResults();
      });
      host.appendChild(chip);
    });
    /* Quick sets fill the phrase, the count and the arrangement in one tap:
       "❤️ ×1000" is the whole job for someone who came for 1000 hearts. */
    (DATA.QUICK_SETS || []).forEach(function (set) {
      let chip = el("button", "scroll-preset-chip", set.label);
      chip.type = "button";
      chip.addEventListener("click", function () {
        let input = $("#repeatPhraseInput");
        if (!input) return;
        input.value = set.phrase;
        if (set.shape) selectShape(set.shape);
        if (set.divider === "none") selectDivider(pickDefaultDivider());
        setCount(set.count);
        renderResults();
      });
      host.appendChild(chip);
    });
  }

  /* --------------------------------------------------------------------------
     Arrangement (shape) picker — visual buttons with a mini preview each,
     mirroring verticalPageController.js's layout picker.
     -------------------------------------------------------------------------- */
  function shapeMini(shape) {
    let count = shapeMiniCount(shape.id);
    let out = shape.fn(T.samplePhrase, count, { divider: "", columns: 3 });
    return out || T.samplePhrase;
  }

  function shapeMiniCount(id) {
    if (id === "inline" || id === "block") return 3;
    if (id === "staircase" || id === "diagonal") return 4;
    return 6; // pyramids + box
  }

  function buildShapePicker() {
    let host = $("#repeatShapePicker");
    if (!host) return;
    host.innerHTML = "";
    SHAPES.forEach(function (shape) {
      let active = shape.id === currentShapeId;
      let btn = el("button", "repeat-shape-option" + (active ? " active" : ""));
      btn.type = "button";
      btn.dataset.shape = shape.id;
      btn.title = shapeText(shape, "description");
      btn.setAttribute("aria-pressed", String(active));

      let mini = el("pre", "repeat-shape-mini");
      mini.setAttribute("aria-hidden", "true");
      mini.textContent = shapeMini(shape);
      btn.appendChild(mini);
      btn.appendChild(el("span", "repeat-shape-name", shapeText(shape, "label")));

      btn.addEventListener("click", function () {
        selectShape(shape.id);
        renderResults();
      });
      host.appendChild(btn);
    });
  }

  function selectShape(id) {
    if (!SHAPES.some(function (s) { return s.id === id; })) return;
    currentShapeId = id;
    $$("#repeatShapePicker .repeat-shape-option").forEach(function (b) {
      let on = b.dataset.shape === currentShapeId;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
    });
    syncContextControls();
  }

  /* Show the divider block only for inline/block, the columns block only for
     box — a divider or a column count is meaningless for the other shapes. */
  function syncContextControls() {
    let shape = shapeById(currentShapeId);
    let dividerBlock = $("#repeatDividerBlock");
    let columnsBlock = $("#repeatColumnsBlock");
    if (dividerBlock) dividerBlock.classList.toggle("u-hidden", !shape.divider);
    if (columnsBlock) columnsBlock.classList.toggle("u-hidden", !shape.columns);
  }

  /* --------------------------------------------------------------------------
     Count controls — quick-fill chips + a slider bounded by MAX_REPEATS
     -------------------------------------------------------------------------- */
  function setCount(n) {
    repeatCount = SHAPES_API.clampCount(n);
    let range = $("#repeatCountRange");
    if (range) range.value = String(repeatCount);
    let label = $("#repeatCountValue");
    if (label) label.textContent = String(repeatCount);
    syncCountChips();
  }

  function syncCountChips() {
    $$("#repeatCountPresets .scroll-preset-chip").forEach(function (chip) {
      chip.classList.toggle("active", parseInt(chip.dataset.count, 10) === repeatCount);
    });
  }

  function buildCountControls() {
    let host = $("#repeatCountPresets");
    if (host) {
      DATA.COUNT_PRESETS.forEach(function (n) {
        let chip = el("button", "scroll-preset-chip", "×" + n);
        chip.type = "button";
        chip.dataset.count = String(n);
        chip.addEventListener("click", function () {
          setCount(n);
          renderResults();
        });
        host.appendChild(chip);
      });
    }

    let range = $("#repeatCountRange");
    if (range) {
      range.max = String(SHAPES_API.MAX_COUNT);
      range.value = String(repeatCount);
      let label = $("#repeatCountValue");
      if (label) label.textContent = String(repeatCount);
      range.addEventListener("input", function () {
        setCount(range.value);
        renderResults();
      });
    }
    syncCountChips();
  }

  /* --------------------------------------------------------------------------
     Columns control (box grid only)
     -------------------------------------------------------------------------- */
  function buildColumnsControl() {
    let range = $("#repeatColumnsRange");
    if (!range) return;
    range.max = String(SHAPES_API.MAX_COLUMNS || 12);
    range.value = String(columns);
    let label = $("#repeatColumnsValue");
    if (label) label.textContent = String(columns);
    range.addEventListener("input", function () {
      columns = SHAPES_API.clampColumns(range.value);
      if (label) label.textContent = String(columns);
      renderResults();
    });
  }

  /* --------------------------------------------------------------------------
     Divider picker — reuses window.UTG_SCROLL_DATA.DIVIDERS
     -------------------------------------------------------------------------- */
  function buildDividerPicker() {
    let tabsHost = $("#repeatDividerTabs");
    let gridHost = $("#repeatDividerGrid");
    if (!tabsHost || !gridHost) return;

    Object.keys(SCROLL_DATA.DIVIDERS).forEach(function (tabKey) {
      let tab = el("button", "scroll-tab" + (tabKey === currentDividerTab ? " active" : ""), T.dividerTabs[tabKey] || capitalize(tabKey));
      tab.type = "button";
      tab.dataset.dividerTab = tabKey;
      tab.addEventListener("click", function () {
        currentDividerTab = tabKey;
        $$(".scroll-tab", tabsHost).forEach(function (t) {
          t.classList.toggle("active", t.dataset.dividerTab === currentDividerTab);
        });
        renderDividerGrid();
      });
      tabsHost.appendChild(tab);
    });
    renderDividerGrid();
  }

  function renderDividerGrid() {
    let gridHost = $("#repeatDividerGrid");
    if (!gridHost) return;
    gridHost.innerHTML = "";
    let list = SCROLL_DATA.DIVIDERS[currentDividerTab] || [];
    list.forEach(function (item) {
      let active = currentDivider && currentDivider.id === item.id;
      let chip = el("button", "vertical-chip" + (active ? " active" : ""), T.dividerLabels[item.id] || item.label);
      chip.type = "button";
      chip.title = item.symbol ? fill(T.dividerTitle, { symbol: item.symbol }) : T.noDivider;
      chip.dataset.dividerId = item.id;
      chip.addEventListener("click", function () {
        selectDivider(item);
        renderResults();
      });
      gridHost.appendChild(chip);
    });
  }

  function selectDivider(item) {
    if (!item) return;
    currentDivider = item;
    $$("#repeatDividerGrid .vertical-chip").forEach(function (c) {
      c.classList.toggle("active", c.dataset.dividerId === item.id);
    });
  }

  function bindPhraseInput() {
    let input = $("#repeatPhraseInput");
    if (input) input.addEventListener("input", triggerRender);
  }

  /* --------------------------------------------------------------------------
     Init
     -------------------------------------------------------------------------- */
  function readUrlState() {
    try {
      let params = new URLSearchParams(window.location.search);
      let text = params.get("text") || params.get("q");
      let input = $("#repeatPhraseInput");
      if (text && input && !input.value) {
        input.value = text;
        linkedText = input.value;
      }

      let cols = parseInt(params.get("cols"), 10);
      if (cols) columns = SHAPES_API.clampColumns(cols);

      let divider = params.get("divider");
      if (divider) {
        Object.keys(SCROLL_DATA.DIVIDERS).forEach(function (tab) {
          (SCROLL_DATA.DIVIDERS[tab] || []).forEach(function (d) {
            if (d && d.id === divider) {
              currentDivider = d;
              currentDividerTab = tab;
            }
          });
        });
      }

      let n = params.get("n") || params.get("count");
      if (n != null && n !== "") repeatCount = SHAPES_API.clampCount(parseInt(n, 10) || repeatCount);

      let shape = params.get("shape");
      if (shape && SHAPES.some(function (s) { return s.id === shape; })) currentShapeId = shape;
    } catch (e) {}
  }

  /* Back can restore the box and the sliders after the first render, with no
     input event: read them again. */
  function syncRestoredControls() {
    let count = $("#repeatCountRange");
    let cols = $("#repeatColumnsRange");
    let countMoved = count && SHAPES_API.clampCount(count.value) !== repeatCount;
    let colsMoved = cols && SHAPES_API.clampColumns(cols.value) !== columns;
    if (!countMoved && !colsMoved && currentPhrase() === renderedPhrase) return;
    if (countMoved) setCount(count.value);
    if (colsMoved) {
      columns = SHAPES_API.clampColumns(cols.value);
      let label = $("#repeatColumnsValue");
      if (label) label.textContent = String(columns);
    }
    renderResults();
  }

  function init() {
    readUrlState();

    let input = $("#repeatPhraseInput");
    if (input && !input.value.trim()) input.value = T.defaultPhrase;

    buildPresets();
    buildShapePicker();
    buildCountControls();
    buildColumnsControl();
    buildDividerPicker();
    bindPhraseInput();
    syncContextControls();
    renderResults();
    window.addEventListener("pageshow", function () { setTimeout(syncRestoredControls, 0); });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
