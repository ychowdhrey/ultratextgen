/*
 * monogramEngine.js — self-contained controller for /printables/monogram-maker/.
 *
 * Turns up to three initials (left / center / right) into a printable monogram
 * in one of three layouts (classic three-letter, stacked, circle frame) and one
 * of two styles (solid ink, or white-fill traceable outline). Everything is
 * rendered client-side as native SVG (live preview + print) and Canvas 2D (PNG
 * download) — no server render, no image library, no bundled font binary. The
 * elegant serif is Playfair Display, loaded on the page via a Google Fonts
 * <link> tag; this tool does NOT use the site's Unicode font registry, so the
 * output is for print / PNG only, not copy-paste.
 *
 * Mount points on the page:
 *   #mono-left #mono-center #mono-right   the three 1-char initial inputs
 *   #mono-layout-group                    .pt-swatches radiogroup (classic|stacked|circle)
 *   #mono-style-group                     .pt-swatches radiogroup (solid|outline)
 *   #mono-preview                         live SVG preview surface (.pt-paper)
 *   #mono-print #mono-png                 print + PNG download buttons
 *   #pt-print-root                        hidden print surface (shared, print CSS wired)
 */
(function () {
  "use strict";

  const SVGNS = "http://www.w3.org/2000/svg";
  const INK = "#1a1a2e";
  const FONT = "'Playfair Display', Georgia, 'Times New Roman', serif";

  /* User-facing strings. printablesEngine.js carries a full I18N table; these
     four do not warrant a second copy of that machinery, so a translated page
     overrides them from its own config the same way it already supplies
     UTG_PRINTABLE. Every key falls back to English. */
  const CFG = window.UTG_MONOGRAM || {};
  /* `||` would treat a deliberate empty string as "unset" and fall back to the
     English default — which is exactly what a locale needs when its layout
     names already read as a complete phrase and no trailing noun belongs. */
  const pick = (v, dflt) => (v === undefined || v === null ? dflt : v);
  /* Sheet setup + the shared action-row strings, from
     js/printables/printPrefs.js. Before 2026-09-16 this tool wrote a
     hardcoded 8.5x11in page with no way to ask for A4. */
  const PP = window.UltraTextGen && window.UltraTextGen.printPrefs;
  const SL = PP ? PP.shareLabels() : { share: "Share", shareImage: "Share as image", copyLink: "Copy link", linkCopied: "Link copied", pinterest: "Pin on Pinterest", savePdf: "Download PDF" };
  const T = {
    noun:        pick(CFG.noun, "Monogram"),
    typeInitials:pick(CFG.typeInitials, "Type initials"),
    preview:     pick(CFG.preview, "Monogram preview"),
    layoutWord:  pick(CFG.layoutWord, "layout"),
    /* state.layout holds the raw data-value ("classic"/"stacked"/"circle"), so
       it must be mapped before it reaches a user-facing label. */
    layoutNames: CFG.layoutNames || { classic: "classic", stacked: "stacked", circle: "circle" },
    printTitle:  pick(CFG.printTitle, "Monogram — "),
    /* Share row + PDF. The page's own config still wins; the fallback is no
       longer English but this locale's own string from printPrefs.js's
       SHARE_I18N, so a translated page that omits them gets its own language
       rather than an English share row under a translated panel. */
    share:       pick(CFG.share, SL.share),
    shareImage:  pick(CFG.shareImage, SL.shareImage),
    copyLink:    pick(CFG.copyLink, SL.copyLink),
    linkCopied:  pick(CFG.linkCopied, SL.linkCopied),
    pinterest:   pick(CFG.pinterest, SL.pinterest),
    savePdf:     pick(CFG.savePdf, SL.savePdf)
  };
  const INK_SAVER_ALPHA = 0.72;   // the value style.css already prints at
  const inkSaverOn = () => !!(PP && PP.values.ink === "saver");
  const WEIGHT = "700";
  const VB = 400; // SVG viewBox is 0 0 400 400

  // State the swatch groups drive. Initials are always read live from the DOM.
  const state = { layout: "classic", style: "solid" };

  /* ---------- tiny DOM / SVG helpers ---------- */

  function byId(id) { return document.getElementById(id); }

  function svgEl(name, attrs) {
    const n = document.createElementNS(SVGNS, name);
    if (attrs) {
      Object.keys(attrs).forEach((k) => { n.setAttribute(k, attrs[k]); });
    }
    return n;
  }

  /* The characters of a string as a reader counts them: cutting by UTF-16
     unit halved an emoji, and by code point dropped a decomposed accent. */
  function graphemes(s) {
    const text = String(s).normalize("NFC");
    if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return Array.from(text);
    return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (x) => x.segment);
  }
  const firstChar = (s) => graphemes(s)[0] || "";

  // Current initials, uppercased, one char each, in [left, center, right] order.
  function vals() {
    const read = (id) => {
      const el = byId(id);
      return el ? firstChar(el.value.trim()).toUpperCase() : "";
    };
    return { l: read("mono-left"), c: read("mono-center"), r: read("mono-right") };
  }

  /* ---------- glyph measurement (shared canvas) ---------- */

  let measureCtx = null;
  function measure(ch, px) {
    if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
    measureCtx.font = WEIGHT + " " + px + "px " + FONT;
    return measureCtx.measureText(ch).width;
  }

  /* ---------- SVG letter builder ---------- */

  // A single monogram letter as an SVG <text>, inked per the active style.
  function letterText(ch, x, y, size, opts) {
    const o = opts || {};
    const t = svgEl("text", {
      x: x, y: y,
      "text-anchor": o.anchor || "middle",
      "font-family": FONT,
      "font-weight": WEIGHT,
      "font-size": size
    });
    if (o.central) t.setAttribute("dominant-baseline", "central");
    if (state.style === "outline") {
      t.setAttribute("fill", "#ffffff");
      t.setAttribute("stroke", INK);
      t.setAttribute("stroke-width", String(Math.max(3, size * 0.045)));
      t.setAttribute("stroke-linejoin", "round");
      t.setAttribute("paint-order", "stroke");
    } else {
      t.setAttribute("fill", INK);
    }
    t.textContent = ch;
    return t;
  }

  // Lay a horizontal row of letters, centered on x=200, sitting on baseline `y`
  // (or vertically centered at `y` when central). Widths are measured so wide
  // center letters (M, W) never collide with the side letters.
  function layoutRow(svg, items, y, central) {
    if (!items.length) return;
    const gap = central ? 8 : 10;
    const widths = items.map((it) => measure(it.ch, it.size));
    const total = widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
    let x = VB / 2 - total / 2;
    items.forEach((it, i) => {
      const w = widths[i];
      svg.appendChild(letterText(it.ch, x + w / 2, y, it.size, { anchor: "middle", central: central }));
      x += w + gap;
    });
  }

  /* Scale a row down, as one unit, when its letters would not fit the space.
     The sizes below are fixed, and with three wide initials ("WWW", "MWM") the
     row measured -19 to 418 in a 400-unit box: clipped on both sides in the
     preview, the PNG and the PDF. Measured in viewBox units with the same
     canvas as layoutRow(), so preview and export scale identically; rows that
     already fit are returned unchanged. */
  const ROW_MARGIN = 16;              // each side of the classic row
  const CIRCLE_ROW_WIDTH = 290;       // inside the inner ring (r = 171)
  function fitRow(items, avail, central) {
    if (!items.length) return items;
    const gap = central ? 8 : 10;
    const total = items.reduce((t, it) => t + measure(it.ch, it.size), 0) + gap * (items.length - 1);
    if (total <= avail) return items;
    const k = avail / total;
    return items.map((it) => ({ ch: it.ch, size: it.size * k }));
  }

  // Classic three-letter: small · BIG center (~1.7x) · small, on one baseline.
  function buildClassic(svg, v) {
    const items = [];
    if (v.l) items.push({ ch: v.l, size: 116 });
    if (v.c) items.push({ ch: v.c, size: 196 });
    if (v.r) items.push({ ch: v.r, size: 116 });
    if (!items.length) return;
    const fitted = fitRow(items, VB - 2 * ROW_MARGIN, false);
    const maxSize = Math.max.apply(null, fitted.map((it) => it.size));
    const baselineY = 200 + maxSize * 0.36; // vertically centers the tallest cap
    layoutRow(svg, fitted, baselineY, false);
  }

  // Stacked: the provided initials stacked vertically, centered, tight leading.
  function buildStacked(svg, v) {
    const present = [v.l, v.c, v.r].filter(Boolean);
    const n = present.length;
    if (!n) return;
    const size = n >= 3 ? 150 : (n === 2 ? 180 : 220);
    const lineH = size * 0.82;
    const firstCY = 200 - (n - 1) * lineH / 2;
    present.forEach((ch, i) => {
      svg.appendChild(letterText(ch, 200, firstCY + i * lineH, size, { anchor: "middle", central: true }));
    });
  }

  // Circle frame: small · BIG · small centered inside a double ring (wax-seal look).
  function buildCircle(svg, v) {
    const ringW = state.style === "solid" ? 6 : 5;
    svg.appendChild(svgEl("circle", { cx: 200, cy: 200, r: 186, fill: "none", stroke: INK, "stroke-width": ringW }));
    svg.appendChild(svgEl("circle", { cx: 200, cy: 200, r: 171, fill: "none", stroke: INK, "stroke-width": 2.5 }));
    const items = [];
    if (v.l) items.push({ ch: v.l, size: 78 });
    if (v.c) items.push({ ch: v.c, size: 132 });
    if (v.r) items.push({ ch: v.r, size: 78 });
    layoutRow(svg, fitRow(items, CIRCLE_ROW_WIDTH, true), 200, true);
  }

  function buildMonogramSVG() {
    const v = vals();
    const svg = svgEl("svg", {
      viewBox: "0 0 " + VB + " " + VB,
      class: "pt-design-sheet-svg",
      role: "img"
    });
    const initials = (v.l + v.c + v.r);
    svg.setAttribute("aria-label", initials ? (T.noun + " " + initials + " — " + ((T.layoutNames[state.layout] || state.layout) + " " + T.layoutWord).trim()) : T.preview);

    if (!v.l && !v.c && !v.r) {
      const hint = svgEl("text", {
        x: 200, y: 200, "text-anchor": "middle", "dominant-baseline": "central",
        "font-family": FONT, "font-size": 26, fill: "#9aa2b1"
      });
      hint.textContent = T.typeInitials;
      svg.appendChild(hint);
      return svg;
    }

    if (state.layout === "stacked") buildStacked(svg, v);
    else if (state.layout === "circle") buildCircle(svg, v);
    else buildClassic(svg, v);
    return svg;
  }

  /* ---------- live preview ---------- */

  function render() {
    const host = byId("mono-preview");
    if (!host) return;
    host.innerHTML = "";
    const svg = buildMonogramSVG();
    // Ink saver has to be visible here, not only on the sheet: a checkbox
    // with no on-screen consequence is the report the panel was rebuilt for.
    if (inkSaverOn()) svg.setAttribute("opacity", String(INK_SAVER_ALPHA));
    host.appendChild(svg);
  }

  let debounceTimer = null;
  function schedule() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(render, 120);
  }

  /* ---------- fonts ---------- */

  // Playfair Display arrives asynchronously via the page's Google Fonts <link>.
  // Canvas measuring/drawing before it loads would use fallback metrics, so we
  // re-run `cb` once the face is ready.
  /* A monogram carries no credit line and no QR code. It is a personal piece
     (a gift, a wall print, a wedding detail), not a worksheet handed around a
     classroom, so a link to this site printed on it is somebody else's
     advertising on the visitor's own design. Every other printable keeps its
     credit. */

  function whenFontReady(cb) {
    if (document.fonts && document.fonts.load) {
      document.fonts.load('700 40px "Playfair Display"').then(cb).catch(cb);
    } else {
      cb();
    }
  }

  /* ---------- PNG export (Canvas 2D, 1600x1600) ---------- */

  function inkCanvas(ctx, ch, x, y, px) {
    if (state.style === "outline") {
      // The SVG above sets the same stroke-width with paint-order="stroke",
      // so only its outer half shows. Canvas has no paint-order: stroke
      // first, fill over it, or the PNG carries twice the SVG's ink.
      // (Same class of defect as printablesEngine.js's letterPNG, 2026-09-13.)
      ctx.lineWidth = Math.max(3, px * 0.045);
      ctx.strokeStyle = INK;
      ctx.lineJoin = "round";
      ctx.strokeText(ch, x, y);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(ch, x, y);
    } else {
      ctx.fillStyle = INK;
      ctx.fillText(ch, x, y);
    }
  }

  function drawRowCanvas(ctx, s, items, y, central) {
    if (!items.length) return;
    const gap = (central ? 8 : 10) * s;
    ctx.textBaseline = central ? "middle" : "alphabetic";
    const widths = items.map((it) => {
      ctx.font = WEIGHT + " " + (it.size * s) + "px " + FONT;
      return ctx.measureText(it.ch).width;
    });
    const total = widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
    let x = (VB / 2) * s - total / 2;
    items.forEach((it, i) => {
      const w = widths[i];
      ctx.font = WEIGHT + " " + (it.size * s) + "px " + FONT;
      inkCanvas(ctx, it.ch, x + w / 2, y, it.size * s);
      x += w + gap;
    });
  }

  function drawClassicCanvas(ctx, s, v) {
    const items = [];
    if (v.l) items.push({ ch: v.l, size: 116 });
    if (v.c) items.push({ ch: v.c, size: 196 });
    if (v.r) items.push({ ch: v.r, size: 116 });
    if (!items.length) return;
    const fitted = fitRow(items, VB - 2 * ROW_MARGIN, false);
    const maxSize = Math.max.apply(null, fitted.map((it) => it.size));
    drawRowCanvas(ctx, s, fitted, (200 + maxSize * 0.36) * s, false);
  }

  function drawStackedCanvas(ctx, s, v) {
    const present = [v.l, v.c, v.r].filter(Boolean);
    const n = present.length;
    if (!n) return;
    ctx.textBaseline = "middle";
    const size = n >= 3 ? 150 : (n === 2 ? 180 : 220);
    const lineH = size * 0.82 * s;
    const firstCY = 200 * s - (n - 1) * lineH / 2;
    ctx.font = WEIGHT + " " + (size * s) + "px " + FONT;
    present.forEach((ch, i) => {
      inkCanvas(ctx, ch, 200 * s, firstCY + i * lineH, size * s);
    });
  }

  function drawCircleCanvas(ctx, s, v) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = (state.style === "solid" ? 6 : 5) * s;
    ctx.beginPath();
    ctx.arc(200 * s, 200 * s, 186 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2.5 * s;
    ctx.beginPath();
    ctx.arc(200 * s, 200 * s, 171 * s, 0, Math.PI * 2);
    ctx.stroke();
    const items = [];
    if (v.l) items.push({ ch: v.l, size: 78 });
    if (v.c) items.push({ ch: v.c, size: 132 });
    if (v.r) items.push({ ch: v.r, size: 78 });
    drawRowCanvas(ctx, s, fitRow(items, CIRCLE_ROW_WIDTH, true), 200 * s, true);
  }

  /* The file's name, from the initials. Chromium names a download
     "download", with no extension, when the name it is given carries a
     non-ASCII letter, so "ÄÖÜ" saved as a file the visitor could not open.
     Accents fold to their base letter (NFD, then the combining marks drop),
     the letters NFD leaves whole are spelled out, anything still outside
     a-z0-9 is removed, and initials that leave nothing name the file after
     the tool alone. */
  const FOLD = { "\u00df": "ss", "\u0142": "l", "\u00f8": "o", "\u0111": "d", "\u0131": "i", "\u00e6": "ae", "\u0153": "oe" };
  function fileBase(text) {
    const slug = String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/[\u00df\u0142\u00f8\u0111\u0131\u00e6\u0153]/g, (ch) => FOLD[ch])
      .replace(/[^a-z0-9]+/g, "");
    return slug ? "monogram-" + slug : "monogram";
  }

  // The 1600x1600 canvas every export path draws: PNG download, image
  // share and the PDF page all come from this one builder.
  function withCanvas(cb) {
    whenFontReady(function () {
      const v = vals();
      /* 1600px over the printed ~6.5in is already ~246dpi; the DPI control
         lifts it to ~369. The canvas is a fixed square, so quality is a size
         here rather than the rasteriser scale printablesEngine passes. */
      const size = (PP && PP.values.quality === "high") ? 2400 : 1600;
      const s = size / VB;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.textAlign = "center";
      ctx.lineJoin = "round";
      // After the white fill, so the paper stays white and only the ink fades.
      if (inkSaverOn()) ctx.globalAlpha = INK_SAVER_ALPHA;

      if (v.l || v.c || v.r) {
        if (state.layout === "stacked") drawStackedCanvas(ctx, s, v);
        else if (state.layout === "circle") drawCircleCanvas(ctx, s, v);
        else drawClassicCanvas(ctx, s, v);
      }

      cb(PP && PP.frameCanvas ? PP.frameCanvas(canvas, { title: moreTitle(), nameDate: moreLine() }) : canvas, fileBase(v.l + v.c + v.r));
    });
  }

  function downloadPNG() {
    if (sampleRefused()) return;
    withCanvas(function (canvas, base) {
      canvas.toBlob(function (blob) {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = base + ".png";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        trackPrintable("download_png", "monogram");
      }, "image/png");
    });
  }

  function shareImage() {
    if (sampleRefused()) return;
    withCanvas(function (canvas, base) {
      canvas.toBlob(function (blob) {
        if (!blob) return;
        const ns = window.UltraTextGen;
        if (ns && ns.shareImageBlob) {
          ns.shareImageBlob(blob, { filename: base + ".png", title: document.title, text: presetUrl(), surface: "printables", itemType: "printable" });
        }
      }, "image/png");
    });
  }

  // js/printables/printablePdf.js is fetched on first use, never on load.
  let pdfModulePromise = null;
  function loadPdfModule() {
    const ns = window.UltraTextGen;
    if (ns && ns.pdf) return Promise.resolve(ns.pdf);
    if (pdfModulePromise) return pdfModulePromise;
    pdfModulePromise = new Promise(function (resolve, reject) {
      const sc = document.createElement("script");
      sc.src = "/js/printables/printablePdf.js";
      sc.async = true;
      sc.onload = function () { resolve(window.UltraTextGen && window.UltraTextGen.pdf); };
      sc.onerror = function () { pdfModulePromise = null; reject(new Error("pdf module failed to load")); };
      document.head.appendChild(sc);
    });
    return pdfModulePromise;
  }

  function savePdf() {
    if (sampleRefused()) return;
    withCanvas(function (canvas, base) {
      loadPdfModule().then(function (P) {
        if (!P || !P.supported()) { printMonogram(); return; }
        /* The page the visitor chose, not a hardcoded US Letter. The margin
           keeps its generous square inset -- a monogram is a display piece,
           not a worksheet -- but never less than the panel's own margin. */
        const paper = PP ? PP.paperFull() : { w: 8.5, h: 11 };
        const m = PP ? PP.marginIn() : 0.5;
        return P.fromCanvases([canvas], { paperIn: paper, marginIn: { x: Math.max(0.75, m), y: Math.max(1.0, m) }, title: document.title })
          .then(function (blob) { P.download(blob, base + ".pdf"); trackPrintable("download_pdf", "monogram"); });
      }).catch(function () { printMonogram(); });
    });
  }

  /* ---------- preset link (the share URL) ---------- */

  function presetUrl() {
    const v = vals();
    const params = new URLSearchParams();
    if (v.l) params.set("l", v.l);
    if (v.c) params.set("c", v.c);
    if (v.r) params.set("r", v.r);
    if (state.layout !== "classic") params.set("layout", state.layout);
    if (state.style !== "solid") params.set("style", state.style);
    const qs = params.toString();
    return window.location.origin + window.location.pathname + (qs ? "?" + qs : "");
  }

  /* A name carried from another sheet (?name=, the name kit row) becomes
     initials the way the classic layout reads them: first name left, last
     name in the large centre, a middle name right. One word is a single
     centre initial. Explicit l/c/r in the same link still win. */
  let carriedName = "";
  function initialsFromName(name) {
    const lang = (document.documentElement.getAttribute("lang") || "en").slice(0, 2);
    const firsts = String(name || "").trim().split(/\s+/).map(function (w) {
      const ch = graphemes(w).find(function (c) { return /\p{L}/u.test(c); });
      return ch ? firstChar(ch.toLocaleUpperCase(lang)) : "";
    }).filter(Boolean);
    if (!firsts.length) return null;
    if (firsts.length === 1) return { l: "", c: firsts[0], r: "" };
    if (firsts.length === 2) return { l: firsts[0], c: firsts[1], r: "" };
    return { l: firsts[0], c: firsts[firsts.length - 1], r: firsts[1] };
  }
  /* The word the row carries on: the name this page was opened with, while
     the initials still spell it. Initials alone are not a name, so a monogram
     typed here carries nothing. */
  function carryWord() {
    const ini = carriedName && initialsFromName(carriedName);
    if (!ini) return "";
    const v = vals();
    return ini.l === v.l && ini.c === v.c && ini.r === v.r ? carriedName : "";
  }

  function applyPreset() {
    let q = null;
    try { q = new URLSearchParams(window.location.search); } catch (err) { return; }
    const nm = PP && PP.carriedName ? PP.carriedName() : "";
    const ini = nm && initialsFromName(nm);
    if (ini) {
      carriedName = nm;
      [["l", "mono-left"], ["c", "mono-center"], ["r", "mono-right"]].forEach(function (pair) {
        const input = byId(pair[1]);
        if (input) input.value = ini[pair[0]];
      });
    }
    [["l", "mono-left"], ["c", "mono-center"], ["r", "mono-right"]].forEach(function (pair) {
      const val = q.get(pair[0]);
      const input = byId(pair[1]);
      if (val != null && input) input.value = firstChar(val).toUpperCase();
    });
    [["layout", "mono-layout-group"], ["style", "mono-style-group"]].forEach(function (pair) {
      const val = q.get(pair[0]);
      const group = byId(pair[1]);
      if (!val || !group) return;
      const btn = group.querySelector('[data-value="' + val.replace(/[^a-z-]/g, "") + '"]');
      if (btn) btn.click();
    });
  }

  /* ---------- print (isolated #pt-print-root surface) ---------- */

  // Printable output telemetry lives in header.js (window.UltraTextGen.
  // trackPrintable) — this engine is a separate IIFE from printablesEngine.js
  // and a second copy of the event's shape would drift from it.
  function trackPrintable(action, sheet) {
    if (window.UltraTextGen && window.UltraTextGen.trackPrintable) {
      window.UltraTextGen.trackPrintable(action, sheet);
    }
    rememberSheet(sheet);
  }

  /* "Your recent sheets" and "Saved" (2026-09-25). Every other printables
     page listed the sheets made on this device and the sheets saved anywhere
     on the site; this tool was the one place that did neither, so a
     monogram made last week had to be rebuilt by hand. Both strips and the
     record are printPrefs.js's, the same ones printablesEngine.js reads, so a
     sheet made here shows up there and the other way round. Every export
     (PDF, PNG, print fallback) passes through trackPrintable() above, and a
     share passes through the share row's onShared, so those are the two
     places a sheet is remembered. */
  let memory = null;
  function rememberSheet(sheet) {
    if (!PP || !PP.rememberRecent) return;
    const page = (document.title || "").split("|")[0].trim();
    const v = vals();
    PP.rememberRecent({ href: presetUrl(), label: v.l + v.c + v.r || page, page: page, sheet: sheet });
    if (memory) memory.refresh();
  }

  /* The sheet's "More" section (title + name-and-date line), the one every
     printables sheet offers. printPrefs.js owns the control, the strings and
     the printed line; this engine only says where the section goes and hands
     its finished canvas to PP.frameCanvas(), which adds the title and the
     line around the drawing without touching it. Both default to off, so a
     sheet nobody changes is exactly what it was. */
  let moreRef = null;
  function moreTitle() { return moreRef && moreRef.title ? moreRef.title.value.trim().slice(0, 60) : ""; }
  function moreLine() { return !!(moreRef && moreRef.check && moreRef.check.checked); }
  function mountMore(anchor) {
    if (moreRef || !PP || !PP.moreSection || !anchor) return;
    const sec = PP.moreSection("word", { placeholder: "", checked: false });
    if (!sec) return;
    const field = anchor.closest(".pt-field") || anchor.parentNode;
    field.insertAdjacentElement("afterend", sec.node);
    moreRef = sec;
  }

  function printMonogram() {
    trackPrintable("print", "monogram");
    const root = byId("pt-print-root");
    if (!root) { window.print(); return; }
    const v = vals();
    const initials = (v.l + v.c + v.r) || T.noun;
    root.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "bubble-print-wrap";
    const h = document.createElement("h2");
    h.className = "bubble-print-title";
    h.textContent = moreTitle() || T.printTitle + initials;
    wrap.appendChild(h);
    if (moreLine() && PP && PP.nameDateRow) wrap.appendChild(PP.nameDateRow());
    const holder = document.createElement("div");
    holder.className = "pt-design-print-holder";
    holder.appendChild(buildMonogramSVG());
    wrap.appendChild(holder);
    root.appendChild(wrap);
    document.body.classList.add("is-printing");
    window.print();
    document.body.classList.remove("is-printing");
    root.innerHTML = "";
  }

  /* ---------- swatch groups (radiogroup pill pattern) ---------- */

  // Small preview icons injected into each swatch's .pt-swatch-art slot.
  function miniSVG() {
    return svgEl("svg", { viewBox: "0 0 44 44", class: "pt-swatch-svg", "aria-hidden": "true" });
  }
  function miniText(parent, ch, x, y, size, outline) {
    const t = svgEl("text", {
      x: x, y: y, "text-anchor": "middle",
      "font-family": FONT, "font-weight": WEIGHT, "font-size": size
    });
    if (outline) {
      t.setAttribute("fill", "#ffffff");
      t.setAttribute("stroke", INK);
      t.setAttribute("stroke-width", "2");
      t.setAttribute("stroke-linejoin", "round");
      t.setAttribute("paint-order", "stroke");
    } else {
      t.setAttribute("fill", INK);
    }
    t.textContent = ch;
    parent.appendChild(t);
  }
  function layoutIcon(value) {
    const s = miniSVG();
    if (value === "stacked") {
      miniText(s, "A", 22, 15, 12);
      miniText(s, "B", 22, 27, 12);
      miniText(s, "C", 22, 39, 12);
    } else if (value === "circle") {
      s.appendChild(svgEl("circle", { cx: 22, cy: 22, r: 19, fill: "none", stroke: INK, "stroke-width": 2.5 }));
      s.appendChild(svgEl("circle", { cx: 22, cy: 22, r: 15.5, fill: "none", stroke: INK, "stroke-width": 1.2 }));
      miniText(s, "B", 22, 28, 17);
    } else {
      miniText(s, "A", 9, 30, 13);
      miniText(s, "B", 22, 32, 22);
      miniText(s, "C", 35, 30, 13);
    }
    return s;
  }
  function styleIcon(value) {
    const s = miniSVG();
    miniText(s, "M", 22, 33, 30, value === "outline");
    return s;
  }

  function wireSwatchGroup(group, field, iconFor) {
    if (!group) return;
    const buttons = Array.prototype.slice.call(group.querySelectorAll(".pt-swatch"));
    if (!buttons.length) return;
    const preset = buttons.filter((b) => b.classList.contains("is-active"))[0] || buttons[0];
    if (preset) state[field] = preset.dataset.value;
    buttons.forEach((b) => {
      const slot = b.querySelector(".pt-swatch-art");
      if (slot && iconFor) { slot.innerHTML = ""; slot.appendChild(iconFor(b.dataset.value)); }
      const on = b === preset;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.addEventListener("click", function () {
        state[field] = b.dataset.value;
        buttons.forEach((o) => {
          const active = o === b;
          o.classList.toggle("is-active", active);
          o.setAttribute("aria-checked", active ? "true" : "false");
        });
        render();
      });
    });
  }

  /* ---------- inputs ---------- */

  /* Three one-letter boxes that behave as one field. Each box arrives
     prefilled (J S L) with maxlength=1, and a full maxlength box ignores a
     keystroke: tapping S and typing Q left S, and "ERM" typed into the first
     box gave E S L. So a box selects its letter on focus (a keystroke replaces
     it), a typed letter moves on to the next box, Backspace in an empty box
     goes back one, and a paste of several letters fills the boxes in order
     from the one pasted into. */
  const BOX_IDS = ["mono-left", "mono-center", "mono-right"];
  const boxes = () => BOX_IDS.map(byId);
  function setBox(box, ch) {
    box.value = ch ? ch.toUpperCase() : "";
  }
  function focusBox(i) {
    const box = boxes()[i];
    if (box) { box.focus(); box.select(); }
  }
  // Fill from box `from` onward with `chars`; returns the index after the last box filled.
  function fillFrom(from, chars) {
    const list = boxes();
    let i = from;
    chars.forEach(function (ch) {
      if (i < list.length && list[i]) { setBox(list[i], ch); i++; }
    });
    return i;
  }
  function boxChanged() {
    schedule();
    syncActions();
  }
  function wireInput(id) {
    const el = byId(id);
    if (!el) return;
    const index = BOX_IDS.indexOf(id);
    /* A box takes one letter, but it must accept the keystroke that replaces
       it; the value is cut back to one letter below. */
    el.removeAttribute("maxlength");
    let pointerFocus = false;
    el.addEventListener("pointerdown", function () { pointerFocus = document.activeElement !== el; });
    el.addEventListener("focus", function () { el.select(); });
    // A click that focused the box must not collapse the selection it just made.
    el.addEventListener("mouseup", function (e) { if (pointerFocus) { e.preventDefault(); pointerFocus = false; } });
    el.addEventListener("keydown", function (e) {
      if (e.key === "Backspace" && !el.value && index > 0) { e.preventDefault(); focusBox(index - 1); }
    });
    el.addEventListener("paste", function (e) {
      const text = e.clipboardData ? e.clipboardData.getData("text") : "";
      const chars = graphemes(text).filter(function (c) { return /[\p{L}\p{N}]/u.test(c); });
      if (!chars.length) return;
      e.preventDefault();
      const next = fillFrom(index, chars.slice(0, BOX_IDS.length - index));
      focusBox(Math.min(next, BOX_IDS.length - 1));
      boxChanged();
    });
    el.addEventListener("input", function (e) {
      const typed = e.data ? graphemes(e.data) : [];
      const all = graphemes(el.value);
      if (typed.length > 1) {
        // A keyboard that inserts a run at once (autocomplete, IME): spread it.
        const next = fillFrom(index, typed.slice(0, BOX_IDS.length - index));
        focusBox(Math.min(next, BOX_IDS.length - 1));
      } else if (all.length) {
        // The letter just typed wins over the one already in the box.
        setBox(el, typed.length ? typed[0] : all[all.length - 1]);
        if (typed.length && index < BOX_IDS.length - 1) focusBox(index + 1);
      }
      boxChanged();
    });
  }

  /* All three boxes empty is a blank page, so the downloads wait for a
     letter. The reason is the page's own "Type initials" string, shown only
     where the page supplies it or the page is English: an English sentence
     never lands on a translated page. */
  let emptyNote = null;
  function syncActions() {
    const v = vals();
    const empty = !v.l && !v.c && !v.r;
    ["mono-print", "mono-png"].forEach(function (id) {
      const b = byId(id);
      if (!b) return;
      b.disabled = empty;
      if (emptyNote && empty) b.setAttribute("aria-describedby", emptyNote.id);
      else b.removeAttribute("aria-describedby");
    });
    if (emptyNote) emptyNote.hidden = !empty;
  }
  function mountEmptyNote(actionRow) {
    const lang = (document.documentElement.getAttribute("lang") || "en").slice(0, 2).toLowerCase();
    if (!actionRow || (CFG.typeInitials == null && lang !== "en")) return;
    emptyNote = document.createElement("p");
    emptyNote.className = "pt-field-note";
    emptyNote.id = "mono-empty-note";
    emptyNote.textContent = T.typeInitials;
    emptyNote.hidden = true;
    actionRow.insertAdjacentElement("afterend", emptyNote);
  }

  /* The page's own sample letters, greyed and badged until the visitor types
     (printPrefs.sampleGuard). Set in init, after any preset is applied. */
  let sample = null;
  const sampleRefused = () => !!(sample && sample.refuse());

  /* ---------- init ---------- */

  function init() {
    /* Ctrl+P without Download PDF: hide the site chrome and say which button
       prints the sheet. The note, its translations and the mount are
       printPrefs.js's (the same ones printablesEngine.js uses). */
    if (PP && PP.mountPrintNote) PP.mountPrintNote({ button: T.savePdf });
    wireInput("mono-left");
    wireInput("mono-center");
    wireInput("mono-right");
    wireSwatchGroup(byId("mono-layout-group"), "layout", layoutIcon);
    wireSwatchGroup(byId("mono-style-group"), "style", styleIcon);
    mountMore(byId("mono-style-group"));

    /* The primary action writes a PDF; savePdf() already falls back to
       printMonogram() when the PDF module cannot run, so the print dialog
       remains reachable without being offered as its own button (owner
       decision 2026-09-15). Relabelled here rather than in the page so no
       page HTML is touched, matching printablesEngine.js. */
    const printBtn = byId("mono-print");
    if (printBtn) {
      printBtn.textContent = T.savePdf;
      printBtn.classList.add("pt-pdf-btn");
      printBtn.addEventListener("click", savePdf);
    }
    const pngBtn = byId("mono-png");
    if (pngBtn) pngBtn.addEventListener("click", downloadPNG);

    /* Sheet setup, above the action row exactly as printablesEngine mounts
       it: choosing the page is a pre-export decision. Only the four controls
       this tool actually honours are rendered -- it rasterises one fixed
       square canvas, so paper, orientation, margins, ink saver and DPI all
       apply, but nothing else would. */
    const actionRow = (printBtn || pngBtn) && (printBtn || pngBtn).parentNode;
    if (PP && actionRow && !byId("pt-print-settings")) {
      const tools = document.createElement("div");
      tools.className = "pt-print-tools";
      tools.id = "pt-print-settings";
      tools.appendChild(PP.buildPanel({
        only: ["paper", "orientation", "margins", "ink", "quality"],
        onChange: render
      }));
      actionRow.parentNode.insertBefore(tools, actionRow);
    }

    // Share row (share-core's builder, the same one the sheet engine uses)
    // under the action buttons; a share link reopens this exact monogram.
    const ns = window.UltraTextGen;
    const actions = (pngBtn || printBtn) && (pngBtn || printBtn).parentNode;
    if (ns && ns.buildShareRow && actions) {
      const og = document.querySelector('meta[property="og:image"]');
      actions.insertAdjacentElement("afterend", ns.buildShareRow({
        className: "pt-share-row",
        onShared: function () { rememberSheet("share"); },
        url: presetUrl,
        surface: "printables",
        itemType: "printable",
        labels: { share: T.share, shareImage: T.shareImage, copyLink: T.copyLink, linkCopied: T.linkCopied, pinterest: T.pinterest },
        /* Only where the OS can actually take the file. Without the gate
           share-core's shareImageBlob falls through to a plain download, so
           on desktop this button was a second "Download PNG" sitting beside
           the first -- the exact duplication printablesEngine.js gates
           against, missed here when the row was added on 2026-09-10. */
        onShareImage: (ns.canShareFiles && ns.canShareFiles()) ? shareImage : null,
        /* The SHEET preview, never the branded OG card. printPrefs.sheetPreviewUrl()
           is the one owner of that rule; this engine pinned og.content -- a
           1200x630 LANDSCAPE brand card, on the one platform that is
           vertical-first -- for the nine days between printablesEngine.js
           fixing its own copy (2026-09-13) and this port. Every one of these
           pages already carries the `.pt-sheet-preview` it should have been
           using. `og` stays as the fallback, which is what the shared helper
           returns anyway when no preview is on the page. */
        pinMedia: function () {
          if (PP && PP.sheetPreviewUrl) return PP.sheetPreviewUrl();
          return og ? og.getAttribute("content") : "";
        }
      }));
    } else if (!(ns && ns.buildShareRow)) {
      // Never fail silently: no share row looks identical to a page that
      // never had one. See printablesEngine.js for the full note (2026-09-13).
      console.warn("[printables] share-core.js has not loaded; the share row is not rendered. Check that /js/share/share-core.js is tagged before this engine.");
    }

    // Under the share row, in the order printablesEngine uses: share, then
    // what you saved, then what you made recently.
    if (PP && PP.buildMemoryStrips && actions) {
      memory = PP.buildMemoryStrips();
      const shareRow = actions.nextElementSibling && actions.nextElementSibling.classList.contains("pt-share-row")
        ? actions.nextElementSibling : actions;
      shareRow.insertAdjacentElement("afterend", memory.node);
    }

    mountEmptyNote(actionRow);
    applyPreset();
    if (PP && PP.sampleGuard) sample = PP.sampleGuard({ host: byId("mono-preview"), fields: boxes(), cue: T.typeInitials });
    render();
    syncActions();
    // Re-render once Playfair loads so measured positions are exact.
    whenFontReady(render);
    // The name kit row. On load: the English list is read
    // from the footer, which footer.js renders.
    if (document.readyState === "complete") mountCarry();
    else window.addEventListener("load", mountCarry, { once: true });
  }

  function mountCarry() {
    const first = byId("mono-left");
    if (!first || !PP || !PP.mountNameCarry) return;
    PP.mountNameCarry({
      word: carryWord,
      watch: [byId("mono-left"), byId("mono-center"), byId("mono-right")],
      // At the end of the tool's section, where the sheet engine puts it.
      place: function (row) {
        (first.closest("section") || first.parentNode).appendChild(row);
      }
    });
  }

  /* Keyed on "complete", not on "loading" — the idiom symbol-explorer.js
     settled on after shipping the bug. This file and the two modules it
     depends on are all `defer`, and every deferred script runs BEFORE
     DOMContentLoaded fires. During this file's own execution readyState is
     already "interactive", so a `=== "loading"` guard runs init() immediately;
     it worked only because share-core.js and saved-items.js happen to sit
     earlier in document order on every page that loads this engine. Move a
     tag and the share row and the saved-sheets strip stop rendering, with no
     error and no failing check. Keying on "complete" makes the wiring
     independent of tag order (2026-09-13). */
  if (document.readyState === "complete") {
    init();
  } else {
    document.addEventListener("DOMContentLoaded", init);
  }
})();
