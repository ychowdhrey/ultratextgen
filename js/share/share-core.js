/* =====================================================================
   share-core.js — the site's one Share / Share-as-image implementation.

   Lifted verbatim out of script.js (2026-09-05) so that any surface which
   lets a user COPY something can also let them SHARE it, without dragging
   in the 120KB generator UI. script.js kept this code private for months
   while its own comments promised reuse ("Exposed on the shared
   UltraTextGen namespace so specialized generators can reuse the same
   mechanism later without rebuilding it") — the only way a second page
   could take it up was to load script.js headless, which is why 36 of the
   site's 37 clipboard-writing modules never did.

   Load order: anywhere, defer is fine, before or after its callers. The
   delegated document-level handlers below mean a caller only has to put
   the buttons in the DOM; it never wires a click itself.

   Depends on nothing but the DOM. Reads window.UTG_I18N when present (see
   i18n.js) so runtime-injected buttons speak the page's language; falls
   back to English when it is absent, exactly as script.js did.
   ===================================================================== */
(function () {
  "use strict";

  const UTG = (window.UltraTextGen = window.UltraTextGen || {});

  // Defensive: if some page still loads an older script.js that defines the
  // share core itself, let that one win rather than registering a second set
  // of delegated click handlers (which would fire every share twice).
  if (UTG.shareCreation) return;

  const $ = (sel, ctx) => (ctx || document).querySelector(sel);

  // The word a share row's Copy link shows when nothing reached the
  // clipboard, on a page that loads no i18n.js. English lives here; every
  // other language is copied from locales/<lang>.json
  // (ui.copyButtons.failed) by `npm run sync:explorer-strings`, and
  // `check:explorer-strings` fails when they drift. One entry per language
  // whose pages mount a share row. Never hand-author an entry.
  const UI_STRINGS = {
    en: {
      failed: "✗ Failed"
    },
    de: {
      failed: "✗ Fehlgeschlagen"
    },
    es: {
      failed: "✗ Falló"
    },
    fr: {
      failed: "✗ Échec"
    },
    id: {
      failed: "✗ Gagal"
    },
    it: {
      failed: "✗ Errore"
    },
    nl: {
      failed: "✗ Mislukt"
    },
    pl: {
      failed: "✗ Błąd"
    },
    pt: {
      failed: "✗ Falhou"
    },
    tr: {
      failed: "✗ Başarısız"
    }
  };

  // The ?style= param name, shared by buildShareUrl and the incoming-link
  // reader below. Kept here because both halves must agree on it.
  const SHARE_STYLE_PARAM = "style";

  // Read a nested window.UTG_I18N.ui.<dot.path> value, falling back to the
  // English string passed in. i18n.js populates that object asynchronously,
  // so callers that build buttons early re-read on "utg:i18nready".
  function uiText(path, fallback) {
    const i18n = window.UTG_I18N;
    if (!i18n || !i18n.ui) return fallback;
    const val = path.split(".").reduce((acc, key) => (acc != null ? acc[key] : undefined), i18n.ui);
    return val != null ? val : fallback;
  }
  UTG.shareUiText = uiText;

  // The generator's input, when this page has one. Library and symbol pages
  // have no #mainInput at all, so every read is guarded — a share from a page
  // with no text input simply carries no ?q=.
  function mainInputValue() {
    const input = document.getElementById("mainInput");
    return input ? input.value : "";
  }

  // Turn a creation (input + style) into a shareable URL and hand it to the
  // browser's native share sheet, falling back to copying the link. Exposed on
  // the shared UltraTextGen namespace so specialized generators can reuse the
  // same mechanism later without rebuilding it: callers (result cards today)
  // provide the creation state; this owns the act of sharing. Only `q` and
  // `style` go into the URL — the same params init() restores from.
  UTG.buildShareUrl = function (creation) {
    const c = creation || {};
    const params = new URLSearchParams();
    if (c.input) params.set("q", c.input);
    if (c.styleId) params.set(SHARE_STYLE_PARAM, c.styleId);
    // Page-specific state (a layout, a mode, a repeat count) — each generator
    // names its own params; this core stays agnostic about what they mean.
    const extra = c.params && typeof c.params === "object" ? c.params : null;
    if (extra) {
      Object.keys(extra).forEach((key) => {
        const val = extra[key];
        if (val !== null && val !== undefined && val !== "") params.set(key, String(val));
      });
    }
    const qs = params.toString();
    return window.location.origin + window.location.pathname + (qs ? "?" + qs : "");
  };

  /* share_text fires on the OUTCOME, never on the intent (2026-09-13).
     Every push below used to run BEFORE the await, so a visitor who opened
     the native sheet and closed it again was counted as a share, and
     share_method recorded which API existed rather than what happened. That
     made the one metric register #69 exists to read structurally unable to
     answer "did anyone share": the number was "how many people clicked",
     inflated by every cancel.

     A cancel now pushes nothing. share_method is the completed outcome:
     native | link_copy | image | image_download | pinterest.

     Anyone comparing a series across 2026-09-13 must treat it as a
     definition change, not a traffic change -- counts after this date are
     strictly lower for the same behaviour.

     share_destination (2026-09-19) answers the question share_method cannot.
     share_method is HOW the text left the page; the destination is WHERE it
     went, and the two are only accidentally one-to-one today. The moment an
     explicit platform button exists -- a WhatsApp link, a Reddit submit link
     -- it shares a method with the copy-link path and differs precisely in
     the field being added here, which is why the call site states it rather
     than having it inferred from the method.

     locale is derived exactly the way script.js derives it for generate_text
     (two-letter, so a zh-TW page reports zh), so the one GA4 `locale`
     dimension means one thing across both events. header.js's
     cta_source_locale is a separate, differently-named field and keeps the
     full tag. */

  /* native_share is DELIBERATELY OPAQUE and must stay that way. The Web
     Share API never tells the page which app the user picked -- the sheet
     belongs to the OS, not to us -- so a guessed destination would be a
     fabricated dimension, and a fabricated one is worse than an honest
     unknown because it reads as measured. */
  const SHARE_DESTINATIONS = {
    NATIVE: "native_share",
    CLIPBOARD: "clipboard",   // the copy-link path, however it was labelled
    DOWNLOAD: "download",     // an image saved to the device: no share target
    PINTEREST: "pinterest",
    // Defined, not yet used (except TELEGRAM and VK, below): no other explicit
    // platform share button exists on this site (audited 2026-09-19 -- the
    // only platform-named links in the tree are mailto: contact addresses).
    // They are named here so the first one built takes the spelling this
    // vocabulary already has, instead of inventing "Twitter", "tg" or "mail"
    // at the call site.
    WHATSAPP: "whatsapp",
    FACEBOOK: "facebook",
    // TELEGRAM and VK are in use since 2026-10-12, on the ru pages that opt in
    // through data-share-platforms (buildPlatformShareRow). Like Pinterest they
    // are recorded on intent: the dialog is composed off-site and nothing
    // returns to the page.
    TELEGRAM: "telegram",
    VK: "vk",
    X: "x",
    REDDIT: "reddit",
    EMAIL: "email"
  };
  UTG.SHARE_DESTINATIONS = SHARE_DESTINATIONS;

  /* Every method in use today has one honest destination, so an omitted one
     is derived rather than left undefined. This is a floor for the exported
     UTG.pushShare (which shipped as `(method, creation)` on 2026-09-13 and
     is on a public namespace), never a substitute for stating it: a platform
     button's destination is exactly the thing this map cannot know. */
  const DESTINATION_FOR_METHOD = {
    native: SHARE_DESTINATIONS.NATIVE,
    link_copy: SHARE_DESTINATIONS.CLIPBOARD,
    image: SHARE_DESTINATIONS.NATIVE,
    image_download: SHARE_DESTINATIONS.DOWNLOAD,
    pinterest: SHARE_DESTINATIONS.PINTEREST,
    telegram: SHARE_DESTINATIONS.TELEGRAM,
    vk: SHARE_DESTINATIONS.VK
  };

  /* share_format (2026-09-30) says WHAT left the page: a link, a PNG card,
     a GIF. share_method cannot, because an image method carries whatever
     file the caller built. Always set, never omitted: GTM's data layer keeps
     the last value of a key, so a missing key would inherit the previous
     row's; an unknown format is pushed as null. A caller sharing something
     other than a PNG states it. */
  const FORMAT_FOR_METHOD = {
    native: "link",
    link_copy: "link",
    image: "png",
    image_download: "png",
    // A pin is composed off-site from whatever Pinterest picks up, so the
    // format is not ours to know: an honest null, not a guess.
    pinterest: null,
    // A link: the one thing these two buttons hand to the share dialog.
    telegram: "link",
    vk: "link"
  };

  // Read lazily rather than cached at load: costs nothing on a click, and
  // cannot be wrong if this module is ever evaluated before <html lang> is
  // settled on some future surface.
  function pageLocale() {
    const el = document.documentElement;
    return String((el && el.lang) || "en").slice(0, 2).toLowerCase();
  }

  /* Every other module learns about a share from one DOM event, utg:action
     (the same signal header.js sends for a copy, a download or a print),
     dispatched on document by pushShare AFTER its row and never instead of
     it: the event name in that row keeps its one writer, here. The detail
     is fixed vocabulary only: how the share left, where it went, and
     whether it only opened another site (the methods recorded on intent,
     whose dialog is composed off-site and never reports back). Never the
     shared text, the URL or a label.

     Guarded and caught: a page without CustomEvent (the vm sandbox in
     shareCore.test.js has none), or a listener that throws, must never cost
     the row or break the share that called this. */
  const INTENT_METHODS = ["pinterest", "telegram", "vk"];
  function announceShare(method, destination) {
    try {
      if (typeof document === "undefined" || typeof CustomEvent !== "function") return;
      document.dispatchEvent(new CustomEvent("utg:action", {
        detail: {
          action: "share",
          method: String(method || ""),
          destination: String(destination || ""),
          intent: INTENT_METHODS.indexOf(method) !== -1
        }
      }));
    } catch (err) { /* a listener must never break a share */ }
  }

  //   pushShare(method, destination, creation)
  //   pushShare(method, creation)            <- the 2026-09-13 shape, still valid
  function pushShare(method, destination, c) {
    if (destination && typeof destination === "object") { c = destination; destination = null; }
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: "share_text",
      locale: pageLocale(),
      share_method: method,
      share_destination: destination || DESTINATION_FOR_METHOD[method] || null,
      /* "unstamped" since 2026-11-01. The fallback used to read "generator",
         so every caller that forgot to stamp its surface was counted as the
         main generator: on 2026-10-09 that was 47.7% of all attributable
         rows, and the cursive, decorator, vertical, scroll, repeat, tattoo
         and event-font controllers were all inside it. A default that reads
         as data hides exactly the gap it fills. Each caller now names its
         surface; a row that says "unstamped" is a caller to fix, not a lane.
         Read share_surface across 2026-11-01 as a definition change
         (register #112). */
      share_surface: (c && c.surface) || "unstamped",
      share_item_type: (c && c.itemType) || "style",
      share_format: (c && c.format) || FORMAT_FOR_METHOD[method] || null
    });
    announceShare(method, destination || DESTINATION_FOR_METHOD[method] || "");
  }
  UTG.pushShare = pushShare;

  /* Can this browser hand a FILE to the OS share sheet? On Android and iOS
     yes, and that sheet is where Instagram, Facebook, WhatsApp and Messages
     actually live -- it is the reason those targets need no buttons of their
     own. On desktop Chrome the API exists but files are usually refused, and
     in Firefox and most desktop Safari navigator.share is absent entirely, so
     "Share as image" silently degrades to a download. A caller that already
     offers a download (every printables sheet has its own Download PNG) can
     use this to leave the button out rather than ship two spellings of the
     same action. Probed with a real one-byte File, because navigator.canShare
     without arguments answers a different question. */
  let canShareFilesCache = null;
  UTG.canShareFiles = function () {
    if (canShareFilesCache !== null) return canShareFilesCache;
    canShareFilesCache = false;
    try {
      if (navigator.canShare && typeof File === "function") {
        canShareFilesCache = navigator.canShare({ files: [new File(["0"], "probe.png", { type: "image/png" })] });
      }
    } catch (err) { canShareFilesCache = false; }
    return canShareFilesCache;
  };

  /* ---- What the primary share button does on THIS browser (2026-11-01) --
     Without navigator.share the button copies the link, and until now it
     still said "Share", with "Link copied" appearing only after the press.
     The printables row has said "Copy link" up front since 2026-09-13; every
     other share button now does the same, when the page has that string in
     its own language. Hosts that own their strings (library and symbol pages)
     pass `copyLink`; pages with i18n.js read shareResult.copyLink; English
     pages use the English. Where none of those exists the translated "Share"
     label stays, because a word in the wrong language is worse than a
     generic verb, and the link icon still shows what the button copies. */
  function hasNativeShare() {
    return typeof navigator !== "undefined" && typeof navigator.share === "function";
  }
  UTG.hasNativeShare = hasNativeShare;

  // A string the page can show in its own language, or null. With a locale
  // table present the key has to be in it; with none, only an English page
  // may use the English.
  function localizedOrNull(path, english) {
    const i18n = window.UTG_I18N;
    if (i18n && i18n.ui) {
      const val = path.split(".").reduce((acc, key) => (acc != null ? acc[key] : undefined), i18n.ui);
      return val != null && val !== "" ? String(val) : null;
    }
    return pageLocale() === "en" ? english : null;
  }

  //   shareButtonText({ label, copyLink, name })
  //   -> { action: "share" | "copy_link", label, title, aria }
  // `label` is a host-owned visible label (pages without i18n.js); `copyLink`
  // is the host's own "Copy link"; `name` is the result's name for the
  // accessible name. Pure, so script.js's card template and node can use it.
  UTG.shareButtonText = function (opts) {
    const o = opts || {};
    // A caller-supplied label means the page translates its own buttons and
    // has no i18n.js strings: build the name and tooltip from the label the
    // visitor actually sees (WCAG 2.5.3, label in name).
    const hosted = !!(o.label && !(window.UTG_I18N && window.UTG_I18N.ui));
    const withName = (s) => String(s) + (o.name ? ": " + o.name : "");
    const asShare = {
      action: "share",
      label: o.label || uiText("shareResult.label", "Share"),
      title: hosted ? String(o.label) : uiText("shareResult.title", "Share this result — the link opens with your text in this style"),
      aria: hosted ? withName(o.label) : uiText("shareResult.ariaLabel", "Share {style} result").replace("{style}", o.name || "")
    };
    if (hasNativeShare()) return asShare;
    const copyLink = o.copyLink || (o.label ? null : localizedOrNull("shareResult.copyLink", "Copy link"));
    if (!copyLink) return Object.assign({}, asShare, { action: "copy_link" });
    const sentence = (o.copyLink || hosted) ? null
      : localizedOrNull("shareResult.copyLinkTitle", "Copy a link to this result. It opens with your text in this style.");
    return {
      action: "copy_link",
      label: copyLink,
      title: sentence || copyLink,
      aria: withName(copyLink)
    };
  };

  // The label a share button rests at between presses: what it will do, in
  // the page language, read from what the builder stamped on it.
  function idleShareLabel(btn) {
    const d = (btn && btn.dataset) || {};
    return UTG.shareButtonText({ label: d.shareLabel, copyLink: d.shareCopyLink, name: d.shareName }).label;
  }
  UTG.idleShareLabel = idleShareLabel;

  //   shareImageButtonText({ name, imageTitle, downloadTitle })
  //   -> { action: "image" | "image_download", title, aria }
  // Where this browser cannot hand a file to the share sheet the button saves
  // a PNG, and says Download, as the printables rows and the library selection
  // already do, instead of promising a share and then saving a file.
  UTG.shareImageButtonText = function (opts) {
    const o = opts || {};
    const name = o.name || "";
    const withName = (s) => String(s) + (name ? ": " + name : "");
    if (UTG.canShareFiles()) {
      return {
        action: "image",
        title: o.imageTitle || uiText("shareResult.imageTitle", "Share as an image"),
        aria: o.imageTitle ? withName(o.imageTitle)
          : uiText("shareResult.imageAriaLabel", "Share {style} result as an image").replace("{style}", name)
      };
    }
    const download = o.downloadTitle || (o.imageTitle ? null : localizedOrNull("imageSelection.downloadImage", "Download image"));
    if (!download) {
      return {
        action: "image_download",
        title: o.imageTitle || uiText("shareResult.imageTitle", "Share as an image"),
        aria: o.imageTitle ? withName(o.imageTitle)
          : uiText("shareResult.imageAriaLabel", "Share {style} result as an image").replace("{style}", name)
      };
    }
    return { action: "image_download", title: download, aria: withName(download) };
  };

  function paintImageButtonText(btn) {
    const d = btn.dataset || {};
    const tx = UTG.shareImageButtonText({ name: d.shareName, imageTitle: d.shareImageTitle, downloadTitle: d.shareDownloadTitle });
    btn.dataset.shareAction = tx.action;
    btn.title = tx.title;
    btn.setAttribute("aria-label", tx.aria);
  }

  // Resolves only when the text reached the clipboard, rejects when nothing
  // did: script.js's UltraTextGen.writeClipboard where the page loads it,
  // otherwise the same contract here (writeText, then a textarea fallback that
  // reads execCommand's own answer).
  function writeClipboard(text) {
    const ns = (window.UltraTextGen = window.UltraTextGen || {});
    if (typeof ns.writeClipboard === "function") return ns.writeClipboard(text);
    const legacy = function () {
      const focused = document.activeElement;
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "absolute";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      // The fallback fires a native "copy" event; the flag keeps a manual-copy
      // listener from recording it as a second row.
      ns.programmaticCopy = true;
      try { ok = !!document.execCommand("copy"); } catch (e) { ok = false; }
      ns.programmaticCopy = false;
      document.body.removeChild(ta);
      if (focused && typeof focused.focus === "function") focused.focus();
      return ok ? Promise.resolve() : Promise.reject(new Error("copy refused"));
    };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(legacy);
    return legacy();
  }

  // creation: { input, output, styleId, title, url?, fallback? } — url wins
  // when given. Resolves to "native" | "aborted" | "copied" | "failed" so the
  // caller owns its own button feedback.
  //
  // fallback: "text" changes only what the no-native-sheet path copies: the
  // output itself instead of the link. A share of several items (a saved
  // shortlist) has no link that carries them, so copying the page URL handed
  // the recipient a page instead of the items. The row is still the clipboard
  // copy (link_copy / clipboard); its share_format says text, because that is
  // what left the page.
  UTG.shareCreation = async function (creation) {
    const c = creation || {};
    const url = c.url || UTG.buildShareUrl(c);

    if (navigator.share) {
      try {
        const payload = { title: c.title || document.title, url };
        // The styled output itself rides along where the share target shows
        // text — the recipient sees the creation, not just a bare link.
        if (c.output) payload.text = c.output;
        await navigator.share(payload);
        pushShare("native", SHARE_DESTINATIONS.NATIVE, c);
        return "native";
      } catch (err) {
        if (err && err.name === "AbortError") return "aborted"; // user closed the sheet: not a share
        // Any other native failure falls through to the link-copy fallback.
      }
    }
    const copyText = c.fallback === "text" && c.output;
    try {
      await writeClipboard(copyText ? c.output : url);
      pushShare("link_copy", SHARE_DESTINATIONS.CLIPBOARD, copyText ? Object.assign({}, c, { format: "text" }) : c);
      return "copied";
    } catch (err) {
      console.error("Share failed:", err);
      return "failed";
    }
  };

  // One share icon, used by both the main generator's card template and the
  // buildShareButton factory below, so the two can never drift apart.
  // A chain link, for a button whose job is "send the link to this page".
  // Library sections use it beside "Select and share image" (2026-10-01) so
  // the two read as different jobs: this one shares the page, that one makes
  // a picture of what the visitor picks.
  const LINK_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"/></svg>';
  const SHARE_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8.684 13.342a3 3 0 100-2.684m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684m0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684"/></svg>';

  // Copy gets an icon too, so the three card actions read as one family
  // (Save already carries its star). Same outline style as the share icon.
  const COPY_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>';

  // Give any .copy-btn the icon + label-span structure. Idempotent, and safe
  // for buttons built elsewhere with plain textContent (the specialized
  // controllers call this on theirs). The label lives in its own span so the
  // copied/failed state swaps can update the text without destroying the
  // icon — the old whole-button textContent swap silently deleted the ↵
  // keyboard hint after the first copy.
  UTG.decorateCopyButton = function (btn) {
    if (!btn || $(".copy-label", btn)) return btn;
    const text = btn.textContent;
    btn.innerHTML = COPY_ICON_SVG + '<span class="copy-label"></span>';
    $(".copy-label", btn).textContent = text;
    return btn;
  };

  // Build a result Share button for any page that follows the
  // .style-card / .copy-btn contract. The specialized generators (vertical,
  // scroll, repeat, tattoo) build cards in their own controllers, so they call
  // this instead of hand-rolling the markup — one class, one icon, one label.
  //   opts: { styleId, name, input, text, params, disabled }
  // `input` and `text` may be omitted when the page uses #mainInput and a
  // sibling .copy-btn — the delegated handler reads both from the DOM.
  UTG.buildShareButton = function (opts) {
    const o = opts || {};
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "share-result-btn";
    if (o.styleId) btn.dataset.shareId = String(o.styleId);
    if (o.input != null) btn.dataset.shareQ = String(o.input);
    if (o.text != null) btn.dataset.shareText = String(o.text);
    if (o.url) btn.dataset.shareUrl = String(o.url);
    if (o.surface) btn.dataset.shareSurface = String(o.surface);
    if (o.itemType) btn.dataset.shareItemType = String(o.itemType);
    // A caller that owns its own translations passes them in. Pages that do
    // not load i18n.js (every library and symbol page — a 30KB locale fetch
    // to read five strings is not a trade worth making there) would otherwise
    // get an English "Share" sitting under localized prose, which is the exact
    // defect i18n.js's own comment records for the shadow locales.
    if (o.label) btn.dataset.shareLabel = String(o.label);
    // And the host's own "Copy link", shown instead of its Share label where
    // this browser has no share sheet (see shareButtonText).
    if (o.copyLink) btn.dataset.shareCopyLink = String(o.copyLink);
    if (o.name) btn.dataset.shareName = String(o.name);
    // The same for what the button says after it copies the link (no native
    // share sheet) or fails to: without these a Korean library page confirmed
    // the copy in English.
    if (o.linkCopied) btn.dataset.shareCopied = String(o.linkCopied);
    if (o.failedLabel) btn.dataset.shareFailed = String(o.failedLabel);
    // fallback: "text" — with no native sheet, copy `text` rather than the
    // link (see shareCreation). Pass a matching `linkCopied` ("Copied!"), since
    // what lands on the clipboard is then not a link.
    if (o.fallback === "text") btn.dataset.shareFallback = "text";
    if (o.params && typeof o.params === "object") {
      try {
        btn.dataset.shareParams = JSON.stringify(o.params);
      } catch (err) {
        /* non-serializable state — share still works, minus the extra params */
      }
    }
    if (o.disabled) btn.disabled = true;
    // Label, tooltip and accessible name follow what the press will do on
    // this browser (shareButtonText above): a Share that opens the OS sheet,
    // or a Copy link. A caller-supplied label is the visible label the
    // accessible name is built from, never the English fallback sentence.
    const tx = UTG.shareButtonText({ label: o.label, copyLink: o.copyLink, name: o.name });
    btn.dataset.shareAction = tx.action;
    btn.title = tx.title;
    btn.setAttribute("aria-label", tx.aria);
    // `icon: "link"` changes the picture only, never the action: the button
    // still runs shareCreation (native sheet, else copy the link). A browser
    // with no share sheet gets the link icon whatever the caller asked, since
    // a link is what the press copies.
    btn.innerHTML = ((o.icon === "link" || tx.action === "copy_link") ? LINK_ICON_SVG : SHARE_ICON_SVG) + '<span class="share-result-label"></span>';
    const label = $(".share-result-label", btn);
    if (label) label.textContent = tx.label;
    if (o.title) btn.title = o.title;
    return btn;
  };

  // Picture-frame icon for the image-share button — same 13px outline family
  // as the share and copy icons above.
  const IMAGE_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>';
  const CHECK_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>';

  // Draw a creation onto a branded square card. Everything here is native
  // Canvas in the recipient... the *sharer's* browser — the client-side-only
  // hard line for visual output, applied to sharing. The card is the one
  // asset that survives surfaces where pasted Unicode gets normalized or
  // filtered (story text overlays, some chat pipelines) — especially zalgo,
  // whose combining marks are exactly what those pipelines strip.
  UTG.renderCreationImage = function (creation) {
    const c = creation || {};
    // Blank leading lines and trailing space go; leading indentation stays.
    const text = String(c.output || "").replace(/^(?:[ \t]*\r?\n)+|\s+$/g, "");
    if (!text) return null;
    // Any indented line (spaces or the Braille blank) makes the layout a shape:
    // it is drawn as one block, not centred line by line.
    const shaped = /(^|\n)[ \t\u2800]/.test(text);
    // The first letter sets the direction. Marks and ornaments in the RTL
    // blocks do not, and neither do the Hebrew look-alikes (U+05DF, U+05E4)
    // the upside-down styles put among letters of other scripts.
    const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
    const letters = text.match(/\p{L}/gu) || [];
    const mixed = letters.some((l) => !RTL.test(l));
    const rtl = RTL.test(letters.find((l) => !(mixed && /[\u05DF\u05E4]/.test(l))) || "");

    const SIZE = 1080;
    const PAD = 120;
    const BAND = 90; // the caption + cred band at the foot of the card
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    // Combining-mark-heavy text (zalgo) needs tall lines and head/footroom so
    // the stacks don't collide with the frame; everything else sits tighter.
    // A Thai cascade (the zalgo page's Thai Cascade mode: one tone mark
    // U+0E48..U+0E4B repeated on one carrier) is the tallest thing the site
    // makes and is not in the classic blocks. It is matched as a REPEAT, so
    // ordinary Thai text (one tone mark per consonant) keeps the tight lines.
    const marky = /[\u0300-\u036f\u0483-\u0489\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/.test(text) ||
      /([\u0e48-\u0e4b])\1/.test(text);
    const lineFactor = marky ? 2.6 : 1.35;
    const family = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans", sans-serif';
    const maxW = SIZE - PAD * 2;
    const maxH = SIZE - PAD * 2 - BAND;

    // Split into user-perceived characters, so a fallback break never parts
    // a combining mark, a skin tone or a ZWJ sequence from its base.
    const graphemes = (str) => {
      if (typeof Intl !== "undefined" && Intl.Segmenter) {
        return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(str), (g) => g.segment);
      }
      return Array.from(str);
    };

    // Wrap word-first with a per-character fallback for unbroken runs
    // (usernames, vertical text) at the font size currently set on ctx.
    const wrap = () => {
      const out = [];
      for (const para of text.split("\n")) {
        let line = "";
        const indent = para.match(/^ */)[0];
        for (const word of para.slice(indent.length).split(" ")) {
          const probe = line ? line + " " + word : indent + word;
          if (ctx.measureText(probe).width <= maxW) {
            line = probe;
          } else {
            if (line) out.push(line);
            if (ctx.measureText(word).width <= maxW) {
              line = word;
            } else {
              let chunk = "";
              for (const ch of graphemes(word)) {
                if (ctx.measureText(chunk + ch).width > maxW && chunk) {
                  out.push(chunk);
                  chunk = ch;
                } else {
                  chunk += ch;
                }
              }
              line = chunk;
            }
          }
        }
        out.push(line);
      }
      return out;
    };

    // Fit: shrink until the wrapped block fits both axes, down to a floor
    // that is still legible on the card. The old loop stepped 120, 114 … 30,
    // 24 against a `=== 26` exit it could never hit, so it ended at 24 with
    // lines measured at 30, and a tall result ran off the top and bottom.
    const MIN_FONT = 20;
    let fontSize = 120;
    let lines = [];
    // A shape also shrinks until no line wraps, as long as that stays readable.
    const fitsWidth = () => text.split("\n").every((p) => ctx.measureText(p).width <= maxW);
    ctx.font = "28px " + family;
    const keepLines = shaped && fitsWidth();
    for (;;) {
      ctx.font = fontSize + "px " + family;
      lines = wrap();
      if ((lines.length * fontSize * lineFactor <= maxH && (!keepLines || fitsWidth())) ||
          fontSize === MIN_FONT) break;
      fontSize = Math.max(MIN_FONT, fontSize - 6);
    }

    // Still too tall at the floor (a long vertical-text result, a deep zalgo
    // stack): grow the card downward instead of cropping the creation.
    const lineH = fontSize * lineFactor;
    const blockH = lines.length * lineH;
    const H = Math.min(32000, Math.max(SIZE, Math.ceil(blockH + PAD * 2 + BAND)));
    if (H !== SIZE) canvas.height = H; // resets the context, so paint after this

    // Panel: off-white ground, faint dot grid, brand gradient bar up top.
    ctx.fillStyle = "#faf9f7";
    ctx.fillRect(0, 0, SIZE, H);
    ctx.fillStyle = "rgba(99, 102, 241, 0.10)";
    for (let y = 60; y < H; y += 48) {
      for (let x = 60; x < SIZE; x += 48) {
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const grad = ctx.createLinearGradient(0, 0, SIZE, 0);
    grad.addColorStop(0, "#7c3aed");
    grad.addColorStop(1, "#2563eb");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, SIZE, 14);

    ctx.font = fontSize + "px " + family;
    ctx.fillStyle = "#1a1d27";
    ctx.direction = rtl ? "rtl" : "ltr";
    let lineX = SIZE / 2;
    ctx.textAlign = "center";
    if (shaped) {
      // Align on the side the indentation starts from, and centre the block.
      const blockW = Math.max(...lines.map((l) => ctx.measureText(l).width));
      lineX = rtl ? (SIZE + blockW) / 2 : (SIZE - blockW) / 2;
      ctx.textAlign = rtl ? "right" : "left";
    }
    ctx.textBaseline = "middle";
    let y = Math.max(PAD, (H - BAND) / 2 - blockH / 2) + lineH / 2;
    for (const line of lines) {
      ctx.fillText(line, lineX, y);
      y += lineH;
    }

    ctx.direction = "ltr";
    ctx.textAlign = "center";
    // Style caption + cred line. The cred sits on the card, never in the
    // copied Unicode — the no-watermark promise governs copied text only.
    if (c.name) {
      ctx.font = '28px ' + family;
      ctx.fillStyle = "#6b7280";
      ctx.fillText(String(c.name), SIZE / 2, H - 118);
    }
    ctx.font = '30px ' + family;
    ctx.fillStyle = "#9ca3af";
    ctx.fillText("ultratextgen.com", SIZE / 2, H - 64);
    return canvas;
  };

  /* ---- Selection image (2026-10-01) -------------------------------------
     The picture a library visitor builds by choosing items one at a time
     ("Select and share image" in symbol-explorer.js). Its content is the
     visitor's choice and nothing else: no section heading, no page title, no
     style caption. The only other mark is the small site address, kept well
     below the items in size and contrast.

     Each item is drawn with its own fillText call, never joined into one
     string first, so nothing can fuse across a boundary: two single regional
     indicator letters side by side would otherwise render as a flag, and a
     joiner at the end of one item would bind it to the next. The text inside
     an item is never split, so a ZWJ family, a skin tone or a flag stays one
     glyph. */

  // Split n items into `lines` rows as evenly as possible, earlier rows
  // taking the remainder (7 items on 3 rows is 3, 2, 2), order kept.
  function splitEvenly(n, lines) {
    const out = [];
    const base = Math.floor(n / lines);
    let extra = n % lines;
    let i = 0;
    for (let l = 0; l < lines; l++) {
      const take = base + (extra > 0 ? 1 : 0);
      if (extra > 0) extra--;
      const row = [];
      for (let k = 0; k < take; k++) row.push(i++);
      out.push(row);
    }
    return out;
  }

  /* Pure layout, so node can test it: widths are each item's advance at a
     font size of 1. Tries every row count and keeps the one that lets the
     glyphs grow largest, then takes the fewest rows within a size-graded
     share of that: 60% up to four items (🥹 🫶 ✨ reads as one expression on
     one row; stacking it to gain size breaks the phrase), 65% up to twelve
     (ASEAN's ten flags as 5 + 5, not 3/3/2/2), 90% beyond (fifty flags fill
     the card as a block, not a thin band with empty space above and below).
     Tuned by rendering each case, not reasoned up front. `fits` is false when even the best arrangement is
     below minFont, which is the caller's cue to say "too many" rather than
     export something nobody can read. Nothing is ever dropped to make it fit. */
  UTG.layoutSelection = function (widths, box) {
    const b = box || {};
    const n = widths.length;
    const maxW = b.maxW || 860;
    const maxH = b.maxH || 800;
    const gap = b.gapEm != null ? b.gapEm : 0.4;
    const lineEm = b.lineEm || 1.3;
    const maxFont = b.maxFont || 320;
    const minFont = b.minFont || 44;
    if (!n) return { lines: [], fontSize: 0, fits: false, lineEm: lineEm, gapEm: gap };
    const tries = [];
    for (let lines = 1; lines <= n; lines++) {
      const rows = splitEvenly(n, lines);
      let widest = 0;
      rows.forEach((row) => {
        let w = 0;
        row.forEach((idx, k) => { w += (widths[idx] || 0) + (k ? gap : 0); });
        if (w > widest) widest = w;
      });
      const f = Math.min(maxW / Math.max(widest, 0.01), maxH / (lines * lineEm), maxFont);
      tries.push({ lines: rows, fontSize: f });
    }
    const top = Math.max.apply(null, tries.map((x) => x.fontSize));
    const share = n <= 4 ? 0.6 : (n <= 12 ? 0.65 : 0.9);
    const pick = tries.find((x) => x.fontSize >= top * share);
    const best = { lines: pick.lines, fontSize: pick.fontSize };
    best.fontSize = Math.floor(best.fontSize);
    best.fits = best.fontSize >= minFont;
    best.lineEm = lineEm;
    best.gapEm = gap;
    return best;
  };

  // The emoji fonts first, in the order the library's own tiles use
  // (.flag-emoji in symbol-explorer.css), so the picture uses the glyphs the
  // visitor just tapped on this device. It is this device's artwork: an
  // Android phone draws Noto, an iPhone draws Apple's, and the image says
  // nothing that promises otherwise.
  const SELECTION_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Segoe UI Symbol", system-ui, -apple-system, "Noto Sans", sans-serif';

  /* Colour emoji fonts are bitmaps: Apple's largest strike is 160px, Noto's
     136px. Drawn bigger they are upscaled and go soft (an audit caught a
     single emoji at 360px rendering visibly blurred). So the card is laid out
     at a 1080px reference width and, when it holds colour-emoji text, the
     whole canvas is scaled down until no glyph is drawn above GLYPH_CAP: a
     single emoji ships as a crisp ~480px card instead of a blurred 1080px
     one. Vector text (a kaomoji, a symbol) and picture glyphs (Twemoji SVG)
     scale cleanly and keep the full size. */
  const GLYPH_CAP = 160;

  //   items: array of strings, in the order the visitor chose them
  //   opts:  { rtl, images }
  //     rtl     lays rows out right to left, as an Arabic page reads
  //     images  optional Map item -> loaded <img>, for a page that shows its
  //             emoji as Twemoji pictures: the card then uses the same
  //             artwork the visitor tapped. Items without one are text.
  // Returns { canvas, fits, fontSize } or null when there is nothing to draw.
  UTG.renderSelectionImage = function (items, opts) {
    const list = (items || []).map(String).filter((v) => v.length);
    if (!list.length) return null;
    const o = opts || {};
    const images = o.images && typeof o.images.get === "function" ? o.images : null;
    const imageOf = (v) => (images ? images.get(v) : null);
    const REF = 1080;         // layout width, before scaling
    const PAD = 110;
    const CRED_BAND = 70;
    const MIN_H = 566;        // 1.91:1, the widest card social previews keep

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const BASE = 100;
    ctx.font = BASE + "px " + SELECTION_FONT;
    // A picture glyph is drawn as a square one em wide.
    const widths = list.map((v) => (imageOf(v) ? 1 : ctx.measureText(v).width / BASE));
    const maxW = REF - PAD * 2;
    const maxH = REF - PAD * 2 - CRED_BAND;
    // Expressions wider than a glyph (kaomoji, combos) carry their own inner
    // spaces, so the gap between two of them must be clearly wider than any
    // gap inside one, or "(¬_¬) (￣ヘ￣)" reads as a single string.
    const wide = widths.some((w) => w > 1.6);
    const lay = UTG.layoutSelection(widths, { maxW: maxW, maxH: maxH, gapEm: wide ? 1 : 0.4, maxFont: list.length === 1 ? 360 : 300 });
    const f = lay.fontSize;
    const lineH = f * lay.lineEm;
    const gapPx = f * lay.gapEm;
    const blockH = lay.lines.length * lineH;

    // Height follows the content: a row of three emoji is a wide card, not a
    // square that is three-quarters blank. Square is the ceiling.
    const refH = Math.min(REF, Math.max(MIN_H, Math.ceil(blockH + PAD * 2 + CRED_BAND)));
    const bitmapEmoji = list.some((v) => !imageOf(v) && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(v));
    const k = bitmapEmoji ? Math.min(1, GLYPH_CAP / Math.max(f, 1)) : 1;
    canvas.width = Math.round(REF * k);
    canvas.height = Math.round(refH * k);
    ctx.scale(k, k);

    // The same ground and brand bar as the generator's card, without the dot
    // grid: behind a few large emoji the dots read as noise, not texture.
    ctx.fillStyle = "#faf9f7";
    ctx.fillRect(0, 0, REF, refH);
    const grad = ctx.createLinearGradient(0, 0, REF, 0);
    grad.addColorStop(0, "#7c3aed");
    grad.addColorStop(1, "#2563eb");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, REF, 10);

    ctx.font = f + "px " + SELECTION_FONT;
    ctx.fillStyle = "#1a1d27";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const areaH = refH - PAD * 2 - CRED_BAND;
    let y = PAD + (areaH - blockH) / 2 + lineH / 2;
    lay.lines.forEach((row) => {
      const ws = row.map((idx) => (imageOf(list[idx]) ? f : ctx.measureText(list[idx]).width));
      const rowW = ws.reduce((a, w) => a + w, 0) + gapPx * Math.max(row.length - 1, 0);
      let x = (REF - rowW) / 2;
      const order = o.rtl ? row.map((_, j) => row.length - 1 - j) : row.map((_, j) => j);
      order.forEach((j) => {
        const v = list[row[j]];
        const img = imageOf(v);
        if (img) ctx.drawImage(img, x, y - f / 2, f, f);
        else ctx.fillText(v, x, y);
        x += ws[j] + gapPx;
      });
      y += lineH;
    });

    // Attribution: one small, quiet line. Never the page or section name.
    // Sized in reference units, so it stays about 20px on a scaled-down card.
    const credPx = Math.max(26, Math.round(20 / k));
    ctx.font = credPx + "px -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, \"Noto Sans\", sans-serif";
    ctx.fillStyle = "#9ca3af";
    ctx.textAlign = "center";
    ctx.fillText("ultratextgen.com", REF / 2, refH - 46);
    return { canvas: canvas, fits: lay.fits, fontSize: f };
  };

  // Share the creation as a PNG file via the native sheet, falling back to a
  // plain download. Resolves "image" | "image_download" | "aborted" | "failed"
  // so the caller owns its button feedback, mirroring shareCreation above.
  UTG.shareCreationAsImage = async function (creation) {
    const c = creation || {};
    const canvas = UTG.renderCreationImage(c);
    if (!canvas) return "failed";

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return "failed";
    const fileName = "ultratextgen-" + (String(c.styleId || "text").replace(/[^a-z0-9-]/gi, "") || "text") + ".png";
    const file = new File([blob], fileName, { type: "image/png" });

    const canShareFiles = !!(navigator.canShare && navigator.canShare({ files: [file] }));

    if (canShareFiles) {
      try {
        // The link rides along as text so the recipient can still open the
        // generator; targets that take files-only simply drop it.
        await navigator.share({
          files: [file],
          title: c.title || document.title,
          text: c.url || UTG.buildShareUrl(c)
        });
        pushShare("image", SHARE_DESTINATIONS.NATIVE, c);
        return "image";
      } catch (err) {
        if (err && err.name === "AbortError") return "aborted";
        // fall through to download
      }
    }
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      pushShare("image_download", SHARE_DESTINATIONS.DOWNLOAD, c);
      return "image_download";
    } catch (err) {
      console.error("Image share failed:", err);
      return "failed";
    }
  };

  // Square icon-only companion to the Share button — same datasets, so the
  // delegated handler reads identical creation state from either.
  UTG.buildShareImageButton = function (opts) {
    const o = opts || {};
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "share-image-btn";
    if (o.styleId) btn.dataset.shareId = String(o.styleId);
    if (o.input != null) btn.dataset.shareQ = String(o.input);
    if (o.text != null) btn.dataset.shareText = String(o.text);
    if (o.url) btn.dataset.shareUrl = String(o.url);
    if (o.surface) btn.dataset.shareSurface = String(o.surface);
    if (o.itemType) btn.dataset.shareItemType = String(o.itemType);
    // A caller that owns its own translations passes them in. Pages that do
    // not load i18n.js (every library and symbol page — a 30KB locale fetch
    // to read five strings is not a trade worth making there) would otherwise
    // get an English "Share" sitting under localized prose, which is the exact
    // defect i18n.js's own comment records for the shadow locales.
    if (o.label) btn.dataset.shareLabel = String(o.label);
    if (o.name) btn.dataset.shareName = String(o.name);
    if (o.params && typeof o.params === "object") {
      try { btn.dataset.shareParams = JSON.stringify(o.params); } catch (err) { /* share works without extras */ }
    }
    if (o.disabled) btn.disabled = true;
    // The host's own titles travel on the button so relabel() can repaint
    // them; the text itself follows whether this browser can share a file.
    if (o.imageTitle) btn.dataset.shareImageTitle = String(o.imageTitle);
    if (o.downloadTitle) btn.dataset.shareDownloadTitle = String(o.downloadTitle);
    paintImageButtonText(btn);
    btn.innerHTML = IMAGE_ICON_SVG;
    return btn;
  };

  // The Share-link + Share-image pair every result card carries. Specialized
  // controllers append this instead of composing the two buttons themselves.
  // The card templates in script.js build their markup as one innerHTML
  // string, so they need the icons as values rather than as built elements.
  // Published here because this module is now their only definition.
  // Pinterest is the one share target that is a real destination rather than
  // an OS sheet, so it is the one that carries a brand mark. Facebook and
  // Instagram deliberately get none: those go through navigator.share, which
  // lists whatever the visitor actually has installed, and a logo on a button
  // that may not reach that app is a promise the button cannot keep.
  const PINTEREST_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.477 2 2 6.477 2 12c0 4.237 2.636 7.855 6.356 9.312-.088-.791-.167-2.005.035-2.868.182-.78 1.172-4.97 1.172-4.97s-.299-.6-.299-1.486c0-1.39.806-2.428 1.81-2.428.853 0 1.265.64 1.265 1.408 0 .858-.546 2.14-.828 3.33-.236.995.5 1.807 1.48 1.807 1.778 0 3.144-1.874 3.144-4.58 0-2.394-1.72-4.068-4.177-4.068-2.845 0-4.515 2.134-4.515 4.34 0 .859.331 1.78.744 2.281a.3.3 0 01.07.288c-.076.316-.245.995-.278 1.134-.044.183-.145.222-.335.134-1.249-.581-2.03-2.407-2.03-3.874 0-3.154 2.292-6.052 6.608-6.052 3.469 0 6.165 2.472 6.165 5.776 0 3.447-2.173 6.22-5.19 6.22-1.013 0-1.966-.526-2.292-1.148l-.623 2.378c-.226.869-.835 1.958-1.244 2.621.937.29 1.931.446 2.962.446 5.523 0 10-4.477 10-10S17.523 2 12 2z"/></svg>';

  UTG.icons = { share: SHARE_ICON_SVG, link: LINK_ICON_SVG, copy: COPY_ICON_SVG, image: IMAGE_ICON_SVG, check: CHECK_ICON_SVG, pinterest: PINTEREST_ICON_SVG };

  UTG.buildShareActions = function (opts) {
    const row = document.createElement("div");
    row.className = "result-share-row";
    row.appendChild(UTG.buildShareButton(opts));
    row.appendChild(UTG.buildShareImageButton(opts));
    return row;
  };

  // Share a rendered image file through the native share sheet (WhatsApp,
  // Messages, a teacher group) with a link riding along as text, falling
  // back to a plain download where files cannot be shared. Lifted out of
  // printablesEngine.js on 2026-09-10 so the monogram and cross-stitch
  // engines share one implementation and one share_text shape.
  //   opts: { filename, title, text, surface, itemType, format }
  // Resolves to "native" | "aborted" | "downloaded".
  UTG.shareImageBlob = async function (blob, opts) {
    // The file's own type names the format unless the caller states one.
    const o = Object.assign({ format: String((blob && blob.type) || "image/png").split("/")[1].split("+")[0] || null }, opts || {});
    const filename = o.filename || "share.png";
    const file = new File([blob], filename, { type: blob.type || "image/png" });
    // Two opt-ins for a caller that shows its own Share and Download buttons
    // (the library image selection, 2026-10-01). `mode: "download"` skips the
    // sheet because the visitor pressed Download. `downloadOnError: false`
    // resolves "failed" when the sheet errors, instead of saving a file the
    // visitor never asked for; the caller then offers Download itself.
    // `noTitle` sends the file alone, so no page title arrives in the chat
    // as if the visitor had written it.
    const canShareFiles = o.mode !== "download" &&
      !!(navigator.canShare && navigator.canShare({ files: [file] }));
    if (canShareFiles) {
      try {
        const payload = { files: [file] };
        if (!o.noTitle) payload.title = o.title || document.title;
        if (o.text) payload.text = o.text;
        await navigator.share(payload);
        pushShare("image", SHARE_DESTINATIONS.NATIVE, o);
        return "native";
      } catch (err) {
        if (err && err.name === "AbortError") return "aborted";
        if (o.downloadOnError === false) return "failed";
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    pushShare("image_download", SHARE_DESTINATIONS.DOWNLOAD, o);
    return "downloaded";
  };

  // A small transient message (link copied, PDF saved). One element per
  // page, reused; the class is the printables toast so the look is shared.
  let toastTimer = null;
  UTG.showToast = function (msg) {
    let t = document.getElementById("utg-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "utg-toast";
      t.className = "pt-toast";
      t.setAttribute("role", "status");
      t.setAttribute("aria-live", "polite");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("is-visible"), 2600);
  };

  // A Share / Share-as-image / Copy-link / Save-to-Pinterest row for a
  // surface whose creation is a URL rather than a styled string (the
  // printables: a sheet is its preset link). Labels come from the caller,
  // which owns the page's translations, same as buildShareButton.
  //   opts: { className, buttonClass, url: () => string, title,
  //           surface, itemType,
  //           labels: { share, shareImage, copyLink, linkCopied, pinterest },
  //           onShareImage?: () => void,   // omitted: no image button
  //           pinMedia?: () => string,     // omitted: no Pinterest button
  //           onShared?: (result) => void }
  UTG.buildShareRow = function (opts) {
    const o = opts || {};
    const L = o.labels || {};
    const surface = o.surface || "unstamped";
    const itemType = o.itemType || "style";
    const urlOf = () => (typeof o.url === "function" ? o.url() : (o.url || window.location.href));
    const titleOf = () => (typeof o.title === "function" ? o.title() : (o.title || document.title));
    /* A pin's description is read by people browsing Pinterest, not by someone
       looking at a browser tab, so the brand suffix every <title> on this site
       carries (" | UltraTextGen", in all 30 locales) is spent characters. The
       page's own meta description is purpose-written for exactly this job and
       already translated, so it is preferred and nothing is authored here; the
       de-suffixed title is the fallback for a page without one.

       Scoped to the PIN. A native share sheet shows the title next to the link
       and the full one is right there. */
    const pinDescriptionOf = () => {
      if (o.pinDescription) return typeof o.pinDescription === "function" ? o.pinDescription() : o.pinDescription;
      const meta = document.querySelector('meta[name="description"]');
      const desc = meta && (meta.getAttribute("content") || "").trim();
      if (desc) return desc;
      // Only a trailing " | <brand>" segment, never an interior pipe.
      return String(titleOf()).replace(/\s*\|\s*[^|]*$/, "").trim() || titleOf();
    };
    const cls = o.buttonClass || "bubble-btn pt-share-btn";
    // Icon + label, never a bare string: four equal-weight text buttons read
    // as a wall and outshouted the sheet's own Print button. The icons are
    // the inline SVGs above, never emoji -- this site has already shipped
    // tofu from an emoji glyph (U+1F5BC, swapped for the camera on the
    // preview modal, 2026-09-10) and a share row is not the place to repeat it.
    const mk = (icon, text, onClick, title) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = cls;
      // This button has its own listener. A host may use share-result-btn
      // for styling; the generic delegated handler must not run as well.
      b.dataset.shareOwnHandler = "1";
      b.innerHTML = icon + '<span class="pt-share-label"></span>';
      b.querySelector(".pt-share-label").textContent = text;
      if (title) b.title = title;
      b.addEventListener("click", onClick);
      return b;
    };
    const row = document.createElement("div");
    row.className = o.className || "result-share-row";

    /* One button, not two. navigator.share opens the OS sheet -- which is
       already the dropdown, and already contains Instagram, Facebook,
       WhatsApp and Messages -- and falls back to copying the link where the
       API is absent (Firefox, most desktop Safari). "Share" and "Copy link"
       were therefore the SAME action on desktop, shipped as two buttons with
       one silent toast between them. The button now says which one it is
       before it is pressed. (Audit 2026-09-13, question e.) */
    const canNativeShare = !!navigator.share;
    let failTimer = null;
    const linkButton = mk(
      canNativeShare ? SHARE_ICON_SVG : COPY_ICON_SVG,
      canNativeShare
        ? (L.share || uiText("shareResult.label", "Share"))
        : (L.copyLink || "Copy link"),
      async () => {
        const r = await UTG.shareCreation({ url: urlOf(), title: titleOf(), surface, itemType });
        if (r === "copied" && L.linkCopied) UTG.showToast(L.linkCopied);
        // A refused copy said nothing here until 2026-12-24.
        if (r === "copied") {
          clearTimeout(failTimer);
          linkButton.classList.remove("share-error");
        }
        if (r === "failed") {
          clearTimeout(failTimer);
          linkButton.classList.add("share-error");
          UTG.showToast(L.failed || uiText("copyButtons.failed", (UI_STRINGS[pageLocale()] || {}).failed || "✗"));
          failTimer = setTimeout(() => linkButton.classList.remove("share-error"), 1500);
        }
        if (o.onShared) o.onShared(r);
      }
    );
    row.appendChild(linkButton);

    if (o.onShareImage) {
      row.appendChild(mk(
        IMAGE_ICON_SVG,
        L.shareImage || uiText("shareResult.imageTitle", "Share as an image"),
        () => { o.onShareImage(); }
      ));
    }

    if (o.pinMedia) {
      const pin = document.createElement("a");
      pin.className = cls + " pt-pin-btn";
      pin.dataset.shareOwnHandler = "1";
      pin.innerHTML = PINTEREST_ICON_SVG + '<span class="pt-share-label"></span>';
      pin.querySelector(".pt-share-label").textContent = L.pinterest || "Save to Pinterest";
      pin.href = "https://www.pinterest.com/";
      pin.target = "_blank"; pin.rel = "noopener";
      pin.addEventListener("click", () => {
        pin.href = "https://www.pinterest.com/pin/create/button/?url=" + encodeURIComponent(urlOf()) +
          "&media=" + encodeURIComponent(o.pinMedia() || "") + "&description=" + encodeURIComponent(pinDescriptionOf());
        pushShare("pinterest", SHARE_DESTINATIONS.PINTEREST, { surface: surface, itemType: itemType });
        if (o.onShared) o.onShared("pinterest");
      });
      row.appendChild(pin);
    }
    return row;
  };

  // A Telegram / VK share-link row for the pages that opt in with
  // data-share-platforms="telegram vk" (a 28-day test on selected ru pages).
  // The links open the platform's own share dialog in a new tab, so a row is
  // recorded on click, on intent, exactly as the Pinterest button is: the
  // dialog is composed off-site and nothing returns to this page.
  //   opts: { url, title, text, surface, itemType, platforms: ["telegram","vk"],
  //           labels: { telegram, vk }, className, buttonClass }
  const PLATFORM_SHARE_URLS = {
    telegram: (url, title) => "https://t.me/share/url?url=" + encodeURIComponent(url) +
      "&text=" + encodeURIComponent(title),
    vk: (url, title) => "https://vk.com/share.php?url=" + encodeURIComponent(url) +
      "&title=" + encodeURIComponent(title)
  };
  UTG.buildPlatformShareRow = function (opts) {
    const o = opts || {};
    const L = o.labels || {};
    const surface = o.surface || "platform_row";
    const itemType = o.itemType || "page";
    const canonical = document.querySelector('link[rel="canonical"]');
    const urlOf = () => (typeof o.url === "function" ? o.url() : (o.url ||
      (canonical && canonical.href) || (window.location.origin + window.location.pathname)));
    // The brand suffix every <title> carries is spent characters in a chat.
    const titleOf = () => String(typeof o.title === "function" ? o.title() : (o.title || document.title))
      .replace(/\s*\|\s*[^|]*$/, "").trim() || document.title;
    const row = document.createElement("div");
    row.className = o.className || "result-share-row";
    (o.platforms || []).filter((p) => PLATFORM_SHARE_URLS[p]).forEach((p) => {
      const a = document.createElement("a");
      a.className = o.buttonClass || "share-result-btn";
      // Platform links are handled here, not by the generator's delegated
      // .share-result-btn listener; otherwise one click opens two share paths.
      a.dataset.shareOwnHandler = "1";
      a.textContent = L[p] || (p === "vk" ? "Share on VK" : "Share on Telegram");
      a.href = PLATFORM_SHARE_URLS[p](urlOf(), titleOf());
      a.target = "_blank"; a.rel = "noopener";
      a.addEventListener("click", () => {
        a.href = PLATFORM_SHARE_URLS[p](urlOf(), titleOf());
        pushShare(p, SHARE_DESTINATIONS[p.toUpperCase()], { surface: surface, itemType: itemType, format: "link" });
      });
      row.appendChild(a);
    });
    return row;
  };

  // Progressive enhancement: any <div data-share-platforms="telegram vk"
  // data-label-telegram="..." data-label-vk="..."> on the page is filled in.
  // share-core is a deferred script, so the markup is already parsed.
  function mountPlatformRows() {
    document.querySelectorAll("[data-share-platforms]").forEach((host) => {
      if (host.dataset.shareMounted) return;
      host.dataset.shareMounted = "1";
      const platforms = String(host.getAttribute("data-share-platforms") || "").split(/[\s,]+/).filter(Boolean);
      host.appendChild(UTG.buildPlatformShareRow({
        platforms: platforms,
        surface: host.getAttribute("data-share-surface") || "platform_row",
        labels: { telegram: host.getAttribute("data-label-telegram"), vk: host.getAttribute("data-label-vk") }
      }));
    });
  }
  mountPlatformRows();

  // The ?style= value this page was opened with, normalized. Only ever
  // compared against ids the page itself produced — never rendered.
  let sharedStyleId = null;
  try {
    const rawSharedStyle = new URLSearchParams(window.location.search).get(SHARE_STYLE_PARAM);
    if (rawSharedStyle) sharedStyleId = String(rawSharedStyle).toLowerCase().replace(/_/g, "-");
  } catch (err) {
    /* malformed query string — behave as if no style was shared */
  }
  UTG.sharedStyleId = function () { return sharedStyleId; };

  // Emphasize a card if it is the one a ?style= link points at. Returns whether
  // it matched, so a caller can scroll to it or count matches.
  UTG.markSharedCard = function (card, styleId) {
    if (!card || !styleId || !sharedStyleId) return false;
    // Normalize the same way sharedStyleId was (a handful of registry slugs
    // use underscores, and the URL param arrives normalized to dashes).
    if (String(styleId).toLowerCase().replace(/_/g, "-") !== sharedStyleId) return false;
    card.classList.add("is-shared");
    const nameEl = $(".style-name", card);
    if (nameEl && !$(".shared-style-tag", nameEl)) {
      const tag = document.createElement("span");
      tag.className = "style-tag shared-style-tag";
      tag.textContent = uiText("shareResult.sharedTag", "Shared style");
      nameEl.appendChild(tag);
    }
    return true;
  };

  // First time the shared card lands in a grid, bring it into view and pulse
  // it once. Afterwards it keeps only the standing is-shared border while the
  // recipient browses normally.
  let sharedCardRevealed = false;
  UTG.revealSharedCard = function (grid) {
    if (!sharedStyleId || sharedCardRevealed || !grid) return;
    const card = $(".style-card.is-shared", grid);
    if (!card) return;
    sharedCardRevealed = true;
    setTimeout(() => {
      // A rerender (e.g. the async i18n pass on locale pages) can replace the
      // card before this fires. That rerender called this function too, but
      // returned early on the flag, so reveal the card that is in the page
      // now; release the flag only if there is none yet.
      const target = card.isConnected ? card : $(".style-card.is-shared", document);
      if (!target) {
        sharedCardRevealed = false;
        return;
      }
      const rect = target.getBoundingClientRect();
      const viewportH = window.innerHeight || document.documentElement.clientHeight;
      const fullyVisible = rect.top >= 0 && rect.bottom <= viewportH;
      if (!fullyVisible && target.scrollIntoView) {
        target.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      target.classList.add("shared-reveal");
      setTimeout(() => target.classList.remove("shared-reveal"), 2400);
    }, 150);
  };
document.addEventListener("click", async (e) => {
  const btn = e.target.closest ? e.target.closest(".share-result-btn") : null;
  // A platform link (and an explicitly wired share-row button) can reuse the
  // class for styling. Its own listener already owns the action and telemetry.
  if (!btn || btn.disabled || btn.dataset.shareOwnHandler === "1") return;

  // Generic across every generator on the site: the creation state is read
  // from the card itself (its own .copy-btn already holds the exact text the
  // user would paste, so Share and Copy can never disagree), plus whatever
  // page state the builder stamped onto the button.
  const card = btn.closest ? btn.closest(".style-card") : null;
  const copyBtn = card ? $(".copy-btn", card) : null;
  const output = btn.dataset.shareText || (copyBtn ? copyBtn.dataset.text : "") || "";
  const input = btn.dataset.shareQ != null
    ? btn.dataset.shareQ
    : mainInputValue();

  let params = null;
  if (btn.dataset.shareParams) {
    try {
      params = JSON.parse(btn.dataset.shareParams);
    } catch (err) {
      params = null; // malformed state — share the input + style alone
    }
  }

  const outcome = await UTG.shareCreation({
    input,
    output,
    styleId: btn.dataset.shareId || "",
    params,
    // Pages that maintain their own live URL state (zalgo) stamp the exact
    // link to share; everyone else lets buildShareUrl compose ?q=&style=.
    url: btn.dataset.shareUrl || undefined,
    title: document.title,
    surface: surfaceOf(btn),
    itemType: btn.dataset.shareItemType || "style",
    fallback: btn.dataset.shareFallback || undefined
  });

  const label = $(".share-result-label", btn);
  if (outcome === "copied") {
    btn.classList.add("copied");
    if (label) label.textContent = btn.dataset.shareCopied || uiText("shareResult.linkCopied", "Link copied");
    setTimeout(() => {
      btn.classList.remove("copied");
      if (label && label.isConnected) label.textContent = idleShareLabel(btn);
    }, 1500);
  } else if (outcome === "failed") {
    btn.classList.add("share-error");
    if (label) label.textContent = btn.dataset.shareFailed || uiText("copyButtons.failed", "✗ Failed");
    setTimeout(() => {
      btn.classList.remove("share-error");
      if (label && label.isConnected) label.textContent = idleShareLabel(btn);
    }, 1500);
  }
});

// Image-share companion — same delegated pattern, same creation-state reads
// (the card's own .copy-btn text wins so the picture can never disagree with
// what Copy pastes). Feedback is icon-swap only: the button has no label.
document.addEventListener("click", async (e) => {
  const btn = e.target.closest ? e.target.closest(".share-image-btn") : null;
  if (!btn || btn.disabled || btn.classList.contains("share-image-busy")) return;

  const card = btn.closest ? btn.closest(".style-card") : null;
  const copyBtn = card ? $(".copy-btn", card) : null;
  const output = btn.dataset.shareText || (copyBtn ? copyBtn.dataset.text : "") || "";
  const input = btn.dataset.shareQ != null
    ? btn.dataset.shareQ
    : mainInputValue();

  let params = null;
  if (btn.dataset.shareParams) {
    try { params = JSON.parse(btn.dataset.shareParams); } catch (err) { params = null; }
  }

  const name = btn.dataset.shareName
    || (card && $(".style-name", card) ? $(".style-name", card).textContent : "");

  btn.classList.add("share-image-busy");
  const outcome = await UTG.shareCreationAsImage({
    input,
    output,
    styleId: btn.dataset.shareId || "",
    name,
    params,
    url: btn.dataset.shareUrl || undefined,
    title: document.title,
    surface: surfaceOf(btn),
    itemType: btn.dataset.shareItemType || "style"
  });
  btn.classList.remove("share-image-busy");

  if (outcome === "image" || outcome === "image_download") {
    btn.classList.add("copied");
    btn.innerHTML = CHECK_ICON_SVG;
    const doneTitle = uiText("shareResult.imageSaved", "Image ready");
    const oldTitle = btn.title;
    btn.title = doneTitle;
    setTimeout(() => {
      if (!btn.isConnected) return;
      btn.classList.remove("copied");
      btn.innerHTML = IMAGE_ICON_SVG;
      btn.title = oldTitle;
    }, 1500);
  } else if (outcome === "failed") {
    btn.classList.add("share-error");
    setTimeout(() => btn.classList.remove("share-error"), 1500);
  }
});

  /* ===================
     SURFACE LABELLING (analytics)
     =================== */
  // share_text used to say only "native | link_copy | image | image_download".
  // With the same buttons now on library, symbol and generator pages, the
  // method alone cannot answer "which surface did sharing actually work on",
  // which is the whole question this rollout exists to settle. Callers stamp
  // data-share-surface on the button; the handlers below forward it. A button
  // nobody stamped reads "unstamped", never a real lane (see pushShare).
  function surfaceOf(btn) {
    return (btn && btn.dataset.shareSurface) || "unstamped";
  }

  // Indent-preserving re-read of every label this module injected, for when
  // i18n.js's locale fetch resolves after the buttons were already built.
  function relabel() {
    document.querySelectorAll(".share-result-btn").forEach((btn) => {
      // Don't relabel dedicated platform links/buttons with generator text.
      if (btn.dataset.shareOwnHandler === "1") return;
      // A button whose host supplied its own label owns it; re-reading
      // window.UTG_I18N here would overwrite a correct translation with the
      // English fallback on exactly the pages that have no UTG_I18N.
      if (btn.dataset.shareLabel) return;
      const tx = UTG.shareButtonText({ name: btn.dataset.shareName });
      btn.dataset.shareAction = tx.action;
      const label = $(".share-result-label", btn);
      if (label && !btn.classList.contains("copied") && !btn.classList.contains("share-error")) {
        label.textContent = tx.label;
      }
      btn.title = tx.title;
      if (btn.dataset.shareName) btn.setAttribute("aria-label", tx.aria);
    });
    document.querySelectorAll(".share-image-btn").forEach((btn) => {
      if (btn.dataset.shareLabel) return; // host owns this button's strings
      if (!btn.classList.contains("copied")) paintImageButtonText(btn);
    });
  }
  UTG.relabelShareButtons = relabel;
  document.addEventListener("utg:i18nready", relabel);
})();
