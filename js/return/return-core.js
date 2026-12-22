/* =====================================================================
   return-core.js: the "Return to UTG" orchestrator.

   Loaded only by js/return/return-config.js, and only when the gate there
   set UltraTextGen.returnMode to "full" (a pilot page) or "measure" (a
   visitor whose stored record shows a return mechanism activated or
   notifications on, whose visit in this tab was already counted as a
   return, or who runs the site as an installed app). It owns:

     - the experiment: a sticky arm per device, one return_exposure row per
       experiment, and at most one offer per page view;
     - the choice of mechanism (push, install, install_ios, install_mac,
       follow, bookmark), from what this browser can actually do, what the
       visitor already did or turned down, and whether the UI has strings
       for it in this language;
     - the only writer of return_* dataLayer rows, track(). Every row is
       exactly { event, return_mechanism, return_detail, return_arm, locale }
       with fixed vocabulary; anything else is undefined, never free text.
       The public track() takes only the rows a UI produces (see
       publicTrack);
     - the stored state (localStorage "utg_return") and the per-tab session
       record (sessionStorage "utg_return_s").

   It shows nothing itself. When an offer is due it loads
   /js/return/return-ui.js and calls UltraTextGen.returnUI.mount(); the UI
   reports every outcome back through UltraTextGen.returnCore and never
   writes a row or storage itself. /js/return/return-push.js is loaded only
   when the push offer is about to be shown, or when a visitor who turned
   push on needs the once-per-session check. Measure mode adds no element
   and loads no other file.

   Limits stated once, with what this module does about each:
     - No web API creates a bookmark or reports one. The bookmark offer
       states the shortcut and pairs it with Copy page link, which this module
       can confirm; a "Done" press is recorded as self_report and the
       shortcut key as shortcut, never as confirmed.
     - appinstalled is Chromium-only. The first launch in standalone mode is
       the install signal every browser gives (confirmed, once ever).
     - iOS keeps a Home Screen app's storage apart from Safari's, so the arm
       cannot follow a visitor into the app: a standalone window never draws
       a new arm, and its first launch is recorded with return_arm undefined.
       The manifest start_url carries utm_source=pwa for GA4.

   Everything a test can check without a browser sits between the
   @return-logic markers. That block never refers to the page, the browser,
   storage or the clock; inputs come in as arguments.
   js/return/returnCore.test.js slices it out and runs it in an empty
   context.
   ===================================================================== */
(function () {
  "use strict";

  const UTG = (window.UltraTextGen = window.UltraTextGen || {});
  if (UTG.returnCore) return;

  /* @return-logic:begin */
  const STATE_KEY = "utg_return";
  const SESSION_KEY = "utg_return_s";
  const STATE_VERSION = 1;

  // Path prefixes that are a language rather than a page: the locale keys of
  // header.js's NAV table (the test asserts the two lists agree). English is
  // served from the root, and /js/ is a real directory, not a locale.
  const SITE_LOCALES = ["ar", "bs", "cs", "da", "de", "es", "fi", "fr", "hi", "hr", "hu", "id", "it", "ja", "kk",
    "ko", "ms", "nl", "no", "pl", "pt", "ro", "ru", "sk", "sr", "sv", "th", "tl", "tr", "uk", "vi", "zh-tw"];
  const LANES = ["library", "symbol", "usecase", "category", "guide", "answers", "events", "updates"];
  const PRINTABLES = ["printables", "zum-ausdrucken", "imprimibles", "imprimables", "da-stampare", "purinto",
    "om-uit-te-printen", "do-druku", "imprimiveis", "yazdirilabilir"];
  const INFO = ["about", "contact", "privacy", "terms"];
  const PAGE_TYPES = ["home", "library", "symbol", "tool", "usecase", "category", "guide", "answers", "events", "updates"];

  const ARMS = ["control", "post_success", "inline"];
  const OFFER_MECHANISMS = ["push", "install", "install_ios", "install_mac", "follow", "bookmark"];
  const MECHANISMS = OFFER_MECHANISMS.concat(["pwa"]);
  const EVENTS = ["return_exposure", "return_offer", "return_engage", "return_activate", "return_visit",
    "return_action", "return_unsubscribe"];
  const DETAILS = {
    exposure: PAGE_TYPES,
    offer: ["inline", "post_success", "toolbar"],
    engage: ["accept", "dismiss", "open", "prompt_dismissed", "permission_denied", "permission_dismissed", "error"],
    activate: ["confirmed", "self_report", "shortcut"],
    visit: ["confirmed", "inferred"],
    action: ["copy", "save", "share", "download", "print"],
    unsubscribe: ["user", "permission_revoked", "expired"]
  };
  const PLACEMENTS = DETAILS.offer;
  const DISMISS_DETAILS = ["dismiss", "prompt_dismissed", "permission_dismissed"];
  // What the UI may record on the visitor's word. "confirmed" is reserved
  // for what this module observes itself (appinstalled, a standalone launch,
  // a stored push subscription, a recorded follow).
  const SELF_ACTIVATIONS = { bookmark: ["self_report", "shortcut"], install_ios: ["self_report"], install_mac: ["self_report"] };
  const ARM_LABEL = /^[a-z0-9]{1,8}:(control|post_success|inline)$/;
  // The experiment id's format (return-config.js experiment.id). An id
  // outside it draws no arm, so nothing is offered or measured: the test
  // holds the shipped id to this pattern.
  const EXP_ID = /^[a-z0-9]{1,8}$/;
  // detectEnv()'s browser names. browsers.exclude takes these and "in_app".
  const BROWSERS = ["chrome", "edge", "samsung", "opera", "firefox", "safari", "other"];
  const BOOKMARK_BROWSERS = ["chrome", "edge", "firefox", "opera"];
  // The follow bodies a card can state (followBody): notifications already
  // on, or the toolbar's list. return-ui.js mounts a follow card for these
  // two only.
  const FOLLOW_CARDS = ["push", "list"];
  // A VAPID public key as the server and the key tool write it: base64url,
  // no padding, of a 65-byte uncompressed P-256 point (first byte 4, so it
  // starts "B" and a letter A to P). Anything else is no key at all, so a
  // hand-copy error never asks a visitor for a permission it cannot use.
  const VAPID_KEY = /^B[A-P][A-Za-z0-9_-]{85}$/;
  // The language a push subscription is stored under (the server's rule).
  const PUSH_LOCALE = /^[a-z]{2}(-[a-z]{2})?$/;
  const IN_APP = /FBAN|FBAV|Instagram|\bLine\/|KAKAOTALK|NAVER|Snapchat|TikTok|BytedanceWebview|musical_ly|Twitter|GSA\/|Pinterest|LinkedInApp|; wv\)/;
  // Push topics the server accepts (the test compares both lists with
  // functions/api/_push-rules.js): the general ones by name, and a followed
  // collection as its own path without the end slashes.
  const GENERAL_TOPICS = ["updates", "new-symbols", "new-fonts", "emoji", "seasonal", "platform-changes", "printables"];
  const TOPIC = /^c:[a-z0-9-]{1,60}(\/[a-z0-9-]{1,80}){1,2}$/;
  const TOPICS_MAX = 25;
  const DAYS_MAX = 30;
  const RECENT_MAX = 5;
  const ID_CHARS = "0123456789abcdefghijklmnopqrstuvwxyz";

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function isObj(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  function chars(str, max) {
    return Array.from(typeof str === "string" ? str : "").slice(0, max).join("");
  }

  // ── paths, page types, locales ──────────────────────────────────────

  // No query or hash, no index.html, single slashes, one trailing slash.
  function normalizePath(p) {
    let s = typeof p === "string" ? p : "";
    s = s.split("#")[0].split("?")[0];
    if (s.charAt(0) !== "/") s = "/" + s;
    s = s.replace(/\/{2,}/g, "/").replace(/\/index\.html?$/i, "/");
    if (s.charAt(s.length - 1) !== "/") s += "/";
    return s;
  }

  function segmentsOf(path) {
    return normalizePath(path).split("/").filter(function (x) { return x !== ""; });
  }

  // The path's language code as the site spells it ("zh-tw"), else "en".
  function localeFromPath(path, locales) {
    const list = Array.isArray(locales) ? locales : SITE_LOCALES;
    const first = (segmentsOf(path)[0] || "").toLowerCase();
    return first && list.indexOf(first) !== -1 ? first : "en";
  }

  function pageTypeFromPath(path, locales) {
    const list = Array.isArray(locales) ? locales : SITE_LOCALES;
    const segs = segmentsOf(path).map(function (x) { return x.toLowerCase(); });
    if (segs.length && list.indexOf(segs[0]) !== -1) segs.shift();
    if (!segs.length) return "home";
    const first = segs[0];
    if (LANES.indexOf(first) !== -1) return first;
    if (PRINTABLES.indexOf(first) !== -1) return "printables";
    if (first === "learn") return "learn";
    if (first === "embed" || segs.indexOf("embed") > 0) return "embed";
    if (INFO.indexOf(first) !== -1) return "info";
    if (first === "research" || first === "compare") return "research";
    return "tool";
  }

  // The key a string table uses for a path code: the language subtag, so
  // "zh-tw" reads the "zh" strings (the explorer tables' convention).
  function stringsKey(code) {
    const base = (typeof code === "string" ? code.toLowerCase() : "").split("-")[0];
    return /^[a-z]{2}$/.test(base) ? base : "en";
  }

  // The row's `locale`: two lower-case letters of <html lang>, the same
  // convention as every other locale parameter on the site.
  function lang2(lang) {
    const c = typeof lang === "string" ? lang.trim().slice(0, 2).toLowerCase() : "";
    return /^[a-z]{2}$/.test(c) ? c : "";
  }

  function bareHost(h) {
    const s = String(h || "").toLowerCase();
    return s.indexOf("www.") === 0 ? s.slice(4) : s;
  }

  function hostOf(url) {
    if (typeof url !== "string") return "";
    const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^\/?#@]*@)?([^\/?#:]+)/i.exec(url.trim());
    return m ? bareHost(m[1]) : "";
  }

  // The path of an absolute or root-relative URL, "" for anything else.
  function pathOfUrl(url) {
    if (typeof url !== "string") return "";
    const u = url.trim();
    const m = /^[a-z][a-z0-9+.-]*:\/\/[^\/?#]*(\/[^?#]*)?/i.exec(u);
    if (m) return m[1] || "/";
    if (u.charAt(0) === "/" && u.charAt(1) !== "/") return u.split(/[?#]/)[0];
    return "";
  }

  function safeDecode(x) {
    try {
      return decodeURIComponent(String(x).replace(/\+/g, " "));
    } catch (e) {
      return String(x);
    }
  }

  function queryParams(search) {
    const s = typeof search === "string" ? search.replace(/^\?/, "") : "";
    if (!s) return [];
    return s.split("&").filter(function (x) { return x !== ""; }).map(function (part) {
      const i = part.indexOf("=");
      return i === -1 ? [safeDecode(part), ""] : [safeDecode(part.slice(0, i)), safeDecode(part.slice(i + 1))];
    });
  }

  function utmSource(search) {
    const hit = queryParams(search).filter(function (p) { return p[0] === "utm_source"; })[0];
    return hit ? hit[1].toLowerCase() : "";
  }

  // True only when the URL has no query at all. A bookmark keeps whatever
  // the address bar holds: typed text must never be in it, and a return
  // through a campaign-tagged URL carries that utm_source, so it would read
  // as the campaign and never as a bookmark return. So the bookmark card is
  // offered only on a URL without a query (utm tags included).
  function cleanQuery(search) {
    return queryParams(search).length === 0;
  }

  function topicFromPath(path) {
    const t = "c:" + normalizePath(path).replace(/^\/+|\/+$/g, "");
    return TOPIC.test(t) ? t : null;
  }

  function isTopic(t) {
    return typeof t === "string" && (TOPIC.test(t) || GENERAL_TOPICS.indexOf(t) !== -1);
  }

  function pushTopics(base, follows) {
    const out = [];
    function add(t) {
      if (isTopic(t) && out.indexOf(t) === -1 && out.length < TOPICS_MAX) out.push(t);
    }
    (Array.isArray(base) ? base : []).forEach(add);
    (Array.isArray(follows) ? follows : []).forEach(add);
    return out.sort();
  }

  // ── the browser, from its user agent and a few feature flags ────────

  function versionAtLeast(v, min) {
    const a = Array.isArray(v) ? v : [];
    const b = Array.isArray(min) ? min : [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const x = Number(a[i]) || 0;
      const y = Number(b[i]) || 0;
      if (x !== y) return x > y;
    }
    return true;
  }

  // flags: { standalone, maxTouchPoints, pushApi, notifPermission,
  // installEvent, coarsePointer }, measured by the caller.
  function detectEnv(ua, flags) {
    const u = typeof ua === "string" ? ua : "";
    const f = isObj(flags) ? flags : {};
    const touch = Number(f.maxTouchPoints) || 0;
    // iPadOS 13+ Safari asks for the desktop site: a Mac user agent with a
    // touch screen is an iPad (no Mac has one).
    const ipados = /iPad/.test(u) || (/Macintosh/.test(u) && touch > 1);
    const ios = ipados || /iPhone|iPod/.test(u);
    const android = !ios && /Android/.test(u);
    const mac = !ios && /Macintosh|Mac OS X/.test(u);
    const windows = /Windows/.test(u);
    const inApp = IN_APP.test(u);

    let browser = "other";
    if (/SamsungBrowser\//.test(u)) browser = "samsung";
    else if (/\b(?:OPR|OPT|OPiOS)\/|\bOpera\b/.test(u)) browser = "opera";
    else if (/\bEdg(?:e|A|iOS)?\//.test(u)) browser = "edge";
    else if (/\b(?:Firefox|FxiOS)\//.test(u)) browser = "firefox";
    else if (/\b(?:Chrome|CriOS|Chromium)\//.test(u)) browser = "chrome";
    else if (/\bVersion\/\d+(?:\.\d+)*.*\bSafari\//.test(u)) browser = "safari";

    let iosVersion = [0, 0];
    if (ios) {
      const os = /\bOS (\d+)[_.](\d+)/.exec(u);
      if (os) iosVersion = [Number(os[1]), Number(os[2])];
      // Safari 26 froze the OS token at 18_6; its Version/ token still moves
      // with the system, so the larger of the two is the real one.
      const ver = /\bVersion\/(\d+)(?:\.(\d+))?/.exec(u);
      if (ver) {
        const sv = [Number(ver[1]), Number(ver[2] || 0)];
        if (!versionAtLeast(iosVersion, sv)) iosVersion = sv;
      }
    }
    let safariVersion = 0;
    if (browser === "safari") {
      const v = /\bVersion\/(\d+(?:\.\d+)?)/.exec(u);
      safariVersion = v ? Number(v[1]) : 0;
    }
    const perm = ["granted", "denied", "default"].indexOf(f.notifPermission) !== -1 ? f.notifPermission : "unsupported";
    return {
      standalone: f.standalone === true,
      ios: ios,
      iosVersion: iosVersion,
      ipados: ipados,
      android: android,
      mac: mac,
      windows: windows,
      mobile: ios || android || /Mobi|Tablet|Silk|Kindle|PlayBook|BlackBerry|webOS/i.test(u),
      browser: browser,
      inApp: inApp,
      safariVersion: safariVersion,
      pushApi: f.pushApi === true,
      notifPermission: perm,
      installEvent: f.installEvent === true,
      coarsePointer: f.coarsePointer === true
    };
  }

  // The bookmark key as the browser spells it on this platform. Cmd on a
  // Mac, Ctrl elsewhere (Windows + D shows the desktop, it does not
  // bookmark). event.code covers keyboards whose D key types another letter.
  function isBookmarkShortcut(ev, mac) {
    if (!ev || ev.altKey || ev.shiftKey) return false;
    const mod = mac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey;
    return !!mod && (ev.key === "d" || ev.key === "D" || ev.code === "KeyD");
  }

  function shortcutLabel(env) {
    return env && env.mac ? "⌘ + D" : "Ctrl + D";
  }

  function isTextFieldLike(tag, type, editable) {
    if (editable === true) return true;
    const t = String(tag || "").toUpperCase();
    if (t === "TEXTAREA") return true;
    if (t !== "INPUT") return false;
    const ty = String(type || "text").toLowerCase();
    return ["text", "search", "email", "url", "tel", "number", "password"].indexOf(ty) !== -1;
  }

  // ── the experiment ──────────────────────────────────────────────────

  function fnv1a(str) {
    const s = String(str);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  // [[arm, weight], ...]: known arms, each once, whole weights summing to 100.
  function validAllocation(allocation) {
    if (!Array.isArray(allocation) || !allocation.length) return false;
    const seen = {};
    let sum = 0;
    for (let i = 0; i < allocation.length; i++) {
      const pair = allocation[i];
      if (!Array.isArray(pair) || pair.length !== 2) return false;
      const name = pair[0];
      const w = pair[1];
      if (ARMS.indexOf(name) === -1 || seen[name]) return false;
      if (typeof w !== "number" || !Number.isInteger(w) || w < 0) return false;
      seen[name] = true;
      sum += w;
    }
    return sum === 100;
  }

  // Deterministic: the same id and experiment always give the same arm. An
  // allocation that is not valid puts everyone in control (no offer at all).
  function assignArm(id, expId, allocation) {
    if (!validAllocation(allocation)) return "control";
    const bucket = fnv1a(String(id) + "|" + String(expId)) % 100;
    let cum = 0;
    for (let i = 0; i < allocation.length; i++) {
      cum += allocation[i][1];
      if (bucket < cum) return allocation[i][0];
    }
    return "control";
  }

  function armLabel(state, expId) {
    const a = state && state.arm;
    if (!a || a.exp !== expId || ARMS.indexOf(a.name) === -1) return undefined;
    const label = expId + ":" + a.name;
    return ARM_LABEL.test(label) ? label : undefined;
  }

  function idFromBytes(bytes) {
    let out = "";
    const n = bytes && typeof bytes.length === "number" ? bytes.length : 0;
    for (let i = 0; i < n && out.length < 12; i++) {
      const b = Number(bytes[i]) & 255;
      if (b >= 252) continue; // 252 = 36 * 7: dropping the tail keeps every character equally likely
      out += ID_CHARS.charAt(b % 36);
    }
    return out.length === 12 ? out : null;
  }

  // ── calendar days, as YYYY-MM-DD strings (local dates) ─────────────

  function daysFromCivil(y, m, d) {
    const yy = y - (m <= 2 ? 1 : 0);
    const era = Math.floor(yy / 400);
    const yoe = yy - era * 400;
    const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }

  function civilFromDays(days) {
    const z = days + 719468;
    const era = Math.floor(z / 146097);
    const doe = z - era * 146097;
    const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153);
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    const m = mp + (mp < 10 ? 3 : -9);
    return [yoe + era * 400 + (m <= 2 ? 1 : 0), m, d];
  }

  function parseYmd(ymd) {
    const m = typeof ymd === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd) : null;
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const back = civilFromDays(daysFromCivil(y, mo, d));
    return back[0] === y && back[1] === mo && back[2] === d ? [y, mo, d] : null;
  }

  function isYmd(s) {
    return parseYmd(s) !== null;
  }

  function addDays(ymd, n) {
    const p = parseYmd(ymd);
    if (!p) return null;
    const k = Math.trunc(Number(n)) || 0;
    const c = civilFromDays(daysFromCivil(p[0], p[1], p[2]) + k);
    return c[0] + "-" + pad2(c[1]) + "-" + pad2(c[2]);
  }

  function laterYmd(a, b) {
    const okA = isYmd(a);
    const okB = isYmd(b);
    if (okA && okB) return a > b ? a : b;
    return okA ? a : okB ? b : null;
  }

  // ── stored state ────────────────────────────────────────────────────

  // `quiet`: no offer of any mechanism before this date. A dismissal sets
  // it (afterDismiss), so a visitor who says "Not now" to one card is not
  // shown another one on the next page. "" when unset; a record written
  // before the field existed reads as "".
  function newState(id) {
    return { v: STATE_VERSION, id: id, arm: null, exposed: {}, days: [], dismiss: {}, never: {}, act: {}, actHow: {}, push: null, recent: [], quiet: "" };
  }

  function ymdMap(raw, keyOk, max) {
    const out = {};
    if (!isObj(raw)) return out;
    Object.keys(raw).forEach(function (k) {
      if (Object.keys(out).length < max && keyOk(k) && isYmd(raw[k])) out[k] = raw[k];
    });
    return out;
  }

  function isMech(k) {
    return OFFER_MECHANISMS.indexOf(k) !== -1;
  }

  // Whatever storage held, a state this module can trust, or null (unknown
  // version, wrong id, corrupt): null means "start over".
  function normalizeState(raw) {
    if (!isObj(raw) || raw.v !== STATE_VERSION || typeof raw.id !== "string" || !/^[a-z0-9]{12}$/.test(raw.id)) return null;
    const s = newState(raw.id);
    if (isObj(raw.arm) && EXP_ID.test(raw.arm.exp) && ARMS.indexOf(raw.arm.name) !== -1) s.arm = { exp: raw.arm.exp, name: raw.arm.name };
    s.exposed = ymdMap(raw.exposed, function (k) { return EXP_ID.test(k); }, 5);
    if (Array.isArray(raw.days)) {
      s.days = raw.days.filter(function (d, i, all) { return isYmd(d) && all.indexOf(d) === i; }).sort().slice(-DAYS_MAX);
    }
    if (isObj(raw.dismiss)) {
      Object.keys(raw.dismiss).forEach(function (k) {
        const d = raw.dismiss[k];
        if (!isMech(k) || !isObj(d)) return;
        const n = Number.isInteger(d.n) && d.n >= 0 ? Math.min(d.n, 99) : 0;
        s.dismiss[k] = { n: n, until: isYmd(d.until) ? d.until : "" };
      });
    }
    s.never = ymdMap(raw.never, isMech, OFFER_MECHANISMS.length);
    s.act = ymdMap(raw.act, isMech, OFFER_MECHANISMS.length);
    if (isObj(raw.actHow)) {
      Object.keys(raw.actHow).forEach(function (k) {
        if (isMech(k) && DETAILS.activate.indexOf(raw.actHow[k]) !== -1) s.actHow[k] = raw.actHow[k];
      });
    }
    if (isObj(raw.push) && raw.push.on === true) {
      s.push = {
        on: true,
        topics: pushTopics(raw.push.topics, []),
        since: isYmd(raw.push.since) ? raw.push.since : "",
        sid: typeof raw.push.sid === "string" && /^[0-9a-f]{1,64}$/.test(raw.push.sid) ? raw.push.sid : null,
        h: Number.isInteger(raw.push.h) && raw.push.h >= 0 ? raw.push.h : 0
      };
      // Both only when set: a record written without them reads as before.
      // locale: the language the server stored at subscribe (an older record
      // has none, and the page's language stands in). topicsPending: a topic
      // change the server has not heard yet; the next session sends it.
      if (typeof raw.push.locale === "string" && PUSH_LOCALE.test(raw.push.locale)) s.push.locale = raw.push.locale;
      if (raw.push.topicsPending === true) s.push.topicsPending = true;
    }
    if (Array.isArray(raw.recent)) {
      s.recent = raw.recent.filter(function (r) {
        return isObj(r) && isRecentPath(r.p) && typeof r.n === "string" && isYmd(r.t);
      }).slice(0, RECENT_MAX).map(function (r) { return { p: r.p, n: chars(r.n, 60), t: r.t }; });
    }
    s.quiet = isYmd(raw.quiet) ? raw.quiet : "";
    return s;
  }

  function cloneState(state) {
    return normalizeState(JSON.parse(JSON.stringify(state)));
  }

  function withDay(state, today) {
    const s = cloneState(state);
    if (!s || !isYmd(today) || s.days.indexOf(today) !== -1) return s;
    s.days = s.days.concat([today]).sort().slice(-DAYS_MAX);
    return s;
  }

  // A recent page is kept by its path alone: this site's, with no query or
  // hash (typed text travels in a query string), no host and at most 200
  // characters. The toolbar links to it, so it must never carry what the
  // visitor typed.
  function isRecentPath(p) {
    return typeof p === "string" && p.length <= 200 && /^\/(?!\/)[^\s?#\\]*$/.test(p);
  }

  function withRecent(state, entry) {
    const s = cloneState(state);
    if (!s || !isObj(entry) || !isRecentPath(entry.p) || !isYmd(entry.t)) return s;
    const item = { p: entry.p, n: chars(typeof entry.n === "string" ? entry.n : "", 60), t: entry.t };
    s.recent = [item].concat(s.recent.filter(function (r) { return r.p !== item.p; })).slice(0, RECENT_MAX);
    return s;
  }

  function isReturningVisitor(state, minDays) {
    const days = state && Array.isArray(state.days) ? state.days : [];
    return days.length >= Math.max(1, Number(minDays) || 0);
  }

  // ── what may be offered ─────────────────────────────────────────────

  // Activated, turned down for good (never), or in a cooldown.
  function isBlocked(mech, state, today) {
    if (!isYmd(today)) return true;
    const s = isObj(state) ? state : {};
    if (isObj(s.act) && s.act[mech]) return true;
    if (isObj(s.never) && typeof s.never[mech] === "string" && s.never[mech] > today) return true;
    const d = isObj(s.dismiss) ? s.dismiss[mech] : null;
    return !!(isObj(d) && typeof d.until === "string" && d.until > today);
  }

  // A dismissal holds every offer back until state.quiet (see newState).
  function isQuiet(state, today) {
    const q = isObj(state) ? state.quiet : "";
    return !isYmd(today) || (isYmd(q) && q > today);
  }

  function isVapidKey(k) {
    return typeof k === "string" && VAPID_KEY.test(k);
  }

  // ctx: { cfg, env, state, page, session, arm }. True when this browser, on
  // this page, can actually do what the mechanism asks.
  function available(mech, ctx) {
    const c = isObj(ctx) ? ctx : {};
    const cfg = isObj(c.cfg) ? c.cfg : {};
    const env = isObj(c.env) ? c.env : {};
    const state = isObj(c.state) ? c.state : {};
    const page = isObj(c.page) ? c.page : {};
    const session = isObj(c.session) ? c.session : {};
    const push = isObj(cfg.push) ? cfg.push : {};
    const toolbar = isObj(cfg.toolbar) ? cfg.toolbar : {};
    const pushOn = isObj(state.push) && state.push.on === true;
    switch (mech) {
      case "push":
        return !!(push.enabled && isVapidKey(push.vapidPublicKey) && env.pushApi && !env.inApp && env.notifPermission !== "denied" &&
          !pushOn && !session.pushUnavailable &&
          (!env.ios || (env.standalone && versionAtLeast(env.iosVersion, [16, 4]))));
      case "install":
        return !!(env.installEvent && !env.standalone && !env.inApp);
      case "install_ios":
        return !!(env.ios && !env.standalone && !env.inApp);
      case "install_mac":
        // Safari 17+ "Add to Dock". English only: the step names Safari's
        // own menu, which is only quoted where its exact wording is known.
        return !!(env.mac && !env.ios && env.browser === "safari" && env.safariVersion >= 17 && !env.standalone &&
          page.stringsCode === "en");
      case "follow":
        // Only where the card's promise is kept for this visitor: the follow
        // adds a topic to notifications already on, or the toolbar lists it
        // (inline arm only). Anything else (followBody null) is not offered,
        // so the next mechanism in line is.
        return !!(page.isCollection && page.followAvailable && page.topicId && (push.enabled || toolbar.enabled) && !page.following &&
          FOLLOW_CARDS.indexOf(followBody(cfg, pushOn, env, c.arm, page.topicsFull)) !== -1);
      case "bookmark":
        // Desktop browsers whose bookmark key is documented (Ctrl or Cmd + D).
        // Not Safari: Apple documents no such key (Safari 17+ gets
        // install_mac in English instead).
        return !!(!env.mobile && !env.standalone && !env.inApp && page.cleanUrl && BOOKMARK_BROWSERS.indexOf(env.browser) !== -1);
      default:
        return false;
    }
  }

  // The first mechanism in cfg.mechanisms.order that is enabled, not
  // blocked, not excluded (ctx.exclude: the ones the UI refused to mount on
  // this page view), available, and has strings in this language
  // (ctx.hasStrings(mech)); else null. Nothing at all while a dismissal's
  // quiet date holds (isQuiet).
  function selectMechanism(ctx) {
    const c = isObj(ctx) ? ctx : {};
    if (isQuiet(c.state, c.today)) return null;
    const cfg = isObj(c.cfg) ? c.cfg : {};
    const mechs = isObj(cfg.mechanisms) ? cfg.mechanisms : {};
    const order = Array.isArray(mechs.order) ? mechs.order : [];
    const enabled = isObj(mechs.enabled) ? mechs.enabled : {};
    const exclude = Array.isArray(c.exclude) ? c.exclude : [];
    for (let i = 0; i < order.length; i++) {
      const mech = order[i];
      if (!isMech(mech) || enabled[mech] !== true || exclude.indexOf(mech) !== -1) continue;
      if (isBlocked(mech, c.state, c.today)) continue;
      if (!available(mech, c)) continue;
      if (typeof c.hasStrings !== "function" || c.hasStrings(mech) !== true) continue;
      return mech;
    }
    return null;
  }

  function cooldownsOf(cooldowns) {
    const c = isObj(cooldowns) ? cooldowns : {};
    const num = function (v, d) { return typeof v === "number" && isFinite(v) && v >= 0 ? Math.floor(v) : d; };
    return {
      ignoredDays: num(c.ignoredDays, 3),
      dismissDays: num(c.dismissDays, 14),
      maxDismissals: num(c.maxDismissals, 3) || 3,
      neverDays: num(c.neverDays, 180)
    };
  }

  // "Not now" or the close button (or the browser's own install or
  // permission prompt dismissed): one more dismissal and a cooldown; the
  // third dismissal of a mechanism keeps it away for neverDays. A dismissal
  // also quiets every offer for dismissDays, so another mechanism is not
  // put in front of a visitor who just said no to one.
  function afterDismiss(state, mech, today, cooldowns) {
    const s = cloneState(state);
    if (!s || !isMech(mech) || !isYmd(today)) return s;
    const cd = cooldownsOf(cooldowns);
    const prev = s.dismiss[mech] || { n: 0, until: "" };
    const n = prev.n + 1;
    const until = addDays(today, cd.dismissDays);
    s.dismiss[mech] = { n: n, until: laterYmd(prev.until, until) };
    if (n >= cd.maxDismissals) s.never[mech] = laterYmd(s.never[mech], addDays(today, cd.neverDays));
    s.quiet = laterYmd(s.quiet, until) || "";
    return s;
  }

  // Shown, then neither answered nor dismissed: a short cooldown, and it is
  // not counted as a dismissal.
  function afterIgnored(state, mech, today, cooldowns) {
    const s = cloneState(state);
    if (!s || !isMech(mech) || !isYmd(today)) return s;
    const cd = cooldownsOf(cooldowns);
    const prev = s.dismiss[mech] || { n: 0, until: "" };
    s.dismiss[mech] = { n: prev.n, until: laterYmd(prev.until, addDays(today, cd.ignoredDays)) };
    return s;
  }

  function canSelfActivate(mech, detail) {
    const allowed = SELF_ACTIVATIONS[mech];
    return !!allowed && allowed.indexOf(detail) !== -1;
  }

  // What following does on this page, for the card's wording: "push" only
  // when this visitor's notifications are on and the follow's topic fits
  // (full: the list already holds TOPICS_MAX topics, all the server takes,
  // so one more follow would get no notifications), "list" when this
  // visitor will see the list of follows (the toolbar, which only the
  // inline arm shows), else null. Null covers a visitor who could still
  // turn notifications on: no card says "turn them on to follow", and
  // return-ui.js mounts no follow card without one of the two bodies, so
  // follow is not offered and the next mechanism in line is (see
  // available()).
  function followBody(cfg, pushOn, env, arm, full) {
    const c = isObj(cfg) ? cfg : {};
    if (pushOn && full !== true) return "push";
    if (isObj(c.toolbar) && c.toolbar.enabled && arm === "inline") return "list";
    return null;
  }

  // ── analytics rows ──────────────────────────────────────────────────

  // Always exactly these five keys (GTM keeps a key's last value, so every
  // key is pushed on every row). Anything outside the vocabulary becomes
  // undefined, never free text. An unknown event gives no row (null).
  function returnPayload(event, f) {
    if (EVENTS.indexOf(event) === -1) return null;
    const x = isObj(f) ? f : {};
    const kind = event.slice("return_".length);
    let mech = MECHANISMS.indexOf(x.mechanism) !== -1 ? x.mechanism : undefined;
    if (kind === "exposure") mech = undefined;
    if (mech === "pwa" && kind !== "visit" && kind !== "action") mech = undefined;
    const allowed = DETAILS[kind] || [];
    return {
      event: event,
      return_mechanism: mech,
      return_detail: allowed.indexOf(x.detail) !== -1 ? x.detail : undefined,
      return_arm: typeof x.arm === "string" && ARM_LABEL.test(x.arm) ? x.arm : undefined,
      locale: typeof x.locale === "string" && /^[a-z]{2}$/.test(x.locale) ? x.locale : undefined
    };
  }

  // How this visit came back, or null. input: { standalone, utmSource,
  // referrerHost, ownHost, followedHere, act }.
  //
  // Two choices in this order, against the plainer one (standalone first,
  // then any utm_source=web_push), both so the push rows measure push:
  //   - utm_source=web_push is a push return only for a visitor whose record
  //     says push was turned on here (act.push). The tag stays in the address
  //     bar, so a bookmark saved on, or a link shared from, a notification
  //     landing would otherwise count every later visit through it as push.
  //   - a notification click is checked before standalone. On iOS push works
  //     only in the Home Screen app, so a click opens a standalone window and
  //     would always read as pwa. The app's first launch is recorded apart
  //     (return_activate), so the install signal does not depend on this.
  function attributeVisit(input) {
    const x = isObj(input) ? input : {};
    const act = isObj(x.act) ? x.act : {};
    const utm = typeof x.utmSource === "string" ? x.utmSource.toLowerCase() : "";
    if (utm === "web_push" && act.push) return { via: "push", detail: "confirmed" };
    if (x.standalone === true) return { via: "pwa", detail: "confirmed" };
    const ref = bareHost(x.referrerHost);
    const own = bareHost(x.ownHost);
    const external = ref === "" || ref !== own;
    if (x.followedHere === true && external) return { via: "follow", detail: "inferred" };
    if (act.bookmark && ref === "" && utm === "") return { via: "bookmark", detail: "inferred" };
    return null;
  }

  // entry: { type: "action", d: utg:action detail } or { type: "saved", d:
  // { op, itemType } }. The action name, or null. Intent rows (a print
  // dialog opened, a pin composed off-site) and weak copies (a selection
  // copied by hand, an SVG download recorded as a copy) do not qualify.
  function isQualifyingAction(entry, cfg) {
    if (!isObj(entry)) return null;
    const d = isObj(entry.d) ? entry.d : {};
    const trig = isObj(cfg) && isObj(cfg.trigger) ? cfg.trigger : {};
    const actions = Array.isArray(trig.actions) ? trig.actions : [];
    if (entry.type === "saved") {
      if (d.op !== "save" || (d.itemType !== "style" && d.itemType !== "symbol")) return null;
      return actions.indexOf("save") !== -1 ? "save" : null;
    }
    if (entry.type !== "action" || d.intent === true) return null;
    const a = d.action;
    if (DETAILS.action.indexOf(a) === -1 || actions.indexOf(a) === -1) return null;
    if (a === "copy") {
      const ignore = Array.isArray(trig.ignoreCopyMethods) ? trig.ignoreCopyMethods : [];
      if (ignore.indexOf(String(d.method || "")) !== -1) return null;
    }
    return a;
  }

  // ── geometry and suppression, for the UI's fixed placements ─────────

  function edges(r) {
    if (!isObj(r)) return null;
    const left = Number(r.left !== undefined ? r.left : r.x);
    const top = Number(r.top !== undefined ? r.top : r.y);
    const right = Number(r.right !== undefined ? r.right : left + Number(r.width));
    const bottom = Number(r.bottom !== undefined ? r.bottom : top + Number(r.height));
    return [left, top, right, bottom].every(isFinite) ? { left: left, top: top, right: right, bottom: bottom } : null;
  }

  // True when `b` intersects `a` grown by `margin` on every side.
  function rectsOverlap(a, b, margin) {
    const x = edges(a);
    const y = edges(b);
    if (!x || !y) return false;
    const m = typeof margin === "number" && margin >= 0 ? margin : 12;
    return x.left - m < y.right && x.right + m > y.left && x.top - m < y.bottom && x.bottom + m > y.top;
  }

  // modalOpen: a visible modal the page did not draw with <dialog>, such as
  // the consent and ad-block messages Funding Choices draws as div overlays
  // at the top of the stack (see isSuppressedNow). A sheet shown under one
  // would be logged as offered while nobody can see it.
  // Typing, on a touch screen: a focused text field (textFieldFocused),
  // unless it is an autofocused box nobody has touched yet
  // (autofocusUntouched): the page focusing it opens no keyboard on a
  // phone. This narrows the earlier rule, where any focused field counted.
  function isSuppressed(sig) {
    const s = isObj(sig) ? sig : {};
    if (s.imageSelecting || s.printing || s.pdfRendering || s.kanaPdfRendering || s.previewOpen) return true;
    if (s.visibility !== "visible") return true;
    if (s.dialogOpen || s.modalOpen || s.searchOpen) return true;
    return !!(s.coarsePointer && s.textFieldFocused && !s.autofocusUntouched);
  }

  // Browser excluded (measure only): "in_app" names every in-app browser,
  // any other entry one of detectEnv()'s browser names.
  function isExcludedBrowser(env, exclude) {
    const e = isObj(env) ? env : {};
    const list = Array.isArray(exclude) ? exclude : [];
    return (e.inApp === true && list.indexOf("in_app") !== -1) ||
      (typeof e.browser === "string" && BROWSERS.indexOf(e.browser) !== -1 && list.indexOf(e.browser) !== -1);
  }

  // ── settings, with a default for anything a stale cached config lacks ──

  function settings(raw) {
    const c = isObj(raw) ? raw : {};
    const obj = function (v) { return isObj(v) ? v : {}; };
    const arr = function (v, d) { return Array.isArray(v) ? v : d; };
    const num = function (v, d) { return typeof v === "number" && isFinite(v) && v >= 0 ? v : d; };
    const exp = obj(c.experiment);
    const mech = obj(c.mechanisms);
    const tr = obj(c.trigger);
    const tb = obj(c.toolbar);
    const pwa = obj(c.pwa);
    const push = obj(c.push);
    const sitePath = function (v, d) { return typeof v === "string" && /^\/(?!\/)[A-Za-z0-9\/_.-]*$/.test(v) ? v : d; };
    const dir = sitePath(pwa.manifestDir, "/manifests/");
    // Only names isExcludedBrowser() can match; anything else is dropped.
    const exclude = arr(obj(c.browsers).exclude, ["in_app"]).filter(function (b) {
      return b === "in_app" || BROWSERS.indexOf(b) !== -1;
    });
    return {
      enabled: c.enabled === true,
      measureReturns: c.measureReturns !== false,
      experiment: { id: typeof exp.id === "string" ? exp.id : "", allocation: arr(exp.allocation, []) },
      locales: arr(c.locales, ["en"]),
      pageTypes: arr(c.pageTypes, []),
      browsers: { exclude: exclude },
      mechanisms: { order: arr(mech.order, []), enabled: obj(mech.enabled) },
      cooldowns: cooldownsOf(c.cooldowns),
      trigger: {
        actions: arr(tr.actions, []),
        ignoreCopyMethods: arr(tr.ignoreCopyMethods, []),
        delayMs: num(tr.delayMs, 2200),
        minDwellMs: num(tr.minDwellMs, 8000)
      },
      toolbar: { enabled: tb.enabled === true, minVisitDays: num(tb.minVisitDays, 2) || 2 },
      pwa: { enabled: pwa.enabled === true, manifestDir: dir.charAt(dir.length - 1) === "/" ? dir : dir + "/" },
      push: {
        enabled: push.enabled === true,
        // A key in any other form is no key: no push card, no prompt.
        vapidPublicKey: isVapidKey(push.vapidPublicKey) ? push.vapidPublicKey : "",
        endpoint: sitePath(push.endpoint, "/api/push"),
        topics: pushTopics(arr(push.topics, ["updates"]), [])
      }
    };
  }
  /* @return-logic:end */

  // ── runtime: everything below touches the page ────────────────────────

  const W = window;
  const D = document;
  const UI_SRC = "/js/return/return-ui.js";
  const PUSH_SRC = "/js/return/return-push.js";
  const BOOT_MS = Date.now();
  // The inline choice waits this long after the manifest link goes in, so a
  // beforeinstallprompt (6-10 ms after insertion in Chrome) can count.
  const INLINE_WAIT_MS = 1000;
  const AD_SELECTOR = 'ins.adsbygoogle, div.google-auto-placed, iframe[id^="aswift_"], iframe[id^="google_ads_iframe"], ' +
    '.ad-rail-right, [data-anchor-status="displayed"]';
  // Modals drawn without <dialog>: Funding Choices' consent and ad-block
  // recovery roots by class, and any modal by its ARIA role (vendors rename
  // classes; the roles are how a screen reader finds them too).
  const VENDOR_MODAL = ".fc-consent-root, .fc-ab-root";
  const ARIA_MODAL = '[role="dialog"][aria-modal="true"], [role="alertdialog"]';
  const MODAL_SELECTOR = VENDOR_MODAL + ", " + ARIA_MODAL;
  const TOUCH_ICON_SELECTOR = 'link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"]';
  const TOUCH_ICON = "/assets/pwa/apple-touch-icon.png";
  const SOURCE = { post_success: "return_post_success", inline: "return_inline", toolbar: "return_toolbar" };
  // Once per session. return_offer is once per session per mechanism (see
  // track()); offerShown stays the post-success sheet's once-per-session gate.
  const ONCE = { return_visit: "visitLogged", return_action: "actionLogged" };
  // A topic change that failed for one of these is kept and sent again by
  // the next session's check; any other failure is not retried.
  const TRANSIENT = ["rate_limited", "error", "not_configured"];

  let started = false;
  let running = false; // the gate said yes and storage works; while false every method does nothing
  let cfg = settings(null);
  let mode = null; // "full" | "measure"
  let gate = {};
  let test = {};
  let today = "";
  let page = null;
  let rowLocale = "";
  let pilotFull = false; // a pilot page in full mode: may create the stored state
  let inExperiment = false; // has an arm: exposure, the manifest, offers
  let arm = null;
  let deferredPrompt = null;
  let offer = null; // { placement, mech, shown, resolved, handle, body }
  let uiPromise = null;
  let uiFailed = false;
  let pushPromise = null;
  let pushPending = null;
  let postTimer = null;
  let postDone = false;
  let pagehideAttached = false;
  // Mechanisms the UI refused to mount on this page view (mount() gave no
  // card): never chosen again here (see mountWith).
  const refused = [];
  // The autofocused text box nobody has touched yet, else null (see
  // watchAutofocus).
  let pristine = null;

  function safely(fn) {
    return function () {
      try {
        return fn.apply(this, arguments);
      } catch (e) {
        return undefined; // a return feature must never break the page it runs on
      }
    };
  }

  function perfNow() {
    try {
      if (W.performance && typeof W.performance.now === "function") return W.performance.now();
    } catch (e) { /* fall through */ }
    return Date.now() - BOOT_MS;
  }

  function localToday() {
    const d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  // ── storage: every access guarded (a blocked origin throws on the getter) ──

  function storageUsable() {
    try {
      const ls = W.localStorage;
      const ss = W.sessionStorage;
      if (!ls || !ss) return false;
      ls.getItem(STATE_KEY);
      ss.getItem(SESSION_KEY);
      return true;
    } catch (e) {
      return false;
    }
  }

  function readState() {
    try {
      const raw = W.localStorage.getItem(STATE_KEY);
      return raw === null || raw === undefined ? null : normalizeState(JSON.parse(raw));
    } catch (e) {
      return null; // corrupt or refused: start over
    }
  }

  function writeState(s) {
    try {
      W.localStorage.setItem(STATE_KEY, JSON.stringify(s));
      return true;
    } catch (e) {
      return false;
    }
  }

  function makeId() {
    let id = null;
    try {
      const c = W.crypto;
      for (let i = 0; i < 4 && !id && c && typeof c.getRandomValues === "function"; i++) {
        id = idFromBytes(c.getRandomValues(new Uint8Array(32)));
      }
    } catch (e) {
      id = null;
    }
    while (!id) {
      const b = [];
      for (let i = 0; i < 32; i++) b.push(Math.floor(Math.random() * 256));
      id = idFromBytes(b);
    }
    return id;
  }

  // Read, change, write: another tab may have written since this page read
  // it. `fn` gets a copy and returns the new state, or null for no change.
  // A record is created on a pilot page in full mode, and in one other case
  // only: opts.create, the first launch as an installed app (see attribute()).
  function updateState(fn, opts) {
    let s = readState();
    let fresh = false;
    if (!s) {
      if (!pilotFull && !(opts && opts.create === true)) return null;
      s = newState(makeId());
      fresh = true;
    }
    const next = fn ? fn(cloneState(s)) : null;
    if (!next && !fresh) return s;
    const out = next || s;
    return writeState(out) ? out : null;
  }

  function readSession() {
    try {
      const raw = W.sessionStorage.getItem(SESSION_KEY);
      const o = raw ? JSON.parse(raw) : null;
      return isObj(o) ? o : {};
    } catch (e) {
      return {};
    }
  }

  function writeSession(o) {
    try {
      W.sessionStorage.setItem(SESSION_KEY, JSON.stringify(o));
      return true;
    } catch (e) {
      return false;
    }
  }

  function patchSession(patch) {
    const s = readSession();
    Object.keys(patch).forEach(function (k) { s[k] = patch[k]; });
    return writeSession(s);
  }

  // ── the page ──────────────────────────────────────────────────────────

  function q(sel) {
    try {
      return D.querySelector(sel);
    } catch (e) {
      return null;
    }
  }

  function attrOf(sel, name) {
    const el = q(sel);
    try {
      return el ? String(el.getAttribute(name) || "") : "";
    } catch (e) {
      return "";
    }
  }

  function textOf(sel) {
    const el = q(sel);
    try {
      return el ? String(el.textContent || "").replace(/\s+/g, " ").trim() : "";
    } catch (e) {
      return "";
    }
  }

  function hasClass(el, c) {
    try {
      return !!(el && el.classList && el.classList.contains(c));
    } catch (e) {
      return false;
    }
  }

  function mq(query) {
    try {
      return !!(W.matchMedia && W.matchMedia(query).matches);
    } catch (e) {
      return false;
    }
  }

  function locationPart(key) {
    try {
      return String(W.location[key] || "");
    } catch (e) {
      return "";
    }
  }

  // The page's permanent address for Copy page link: the canonical URL without
  // query or hash (never typed text), else this origin plus the path.
  function pageUrl(canonHref, path) {
    const host = bareHost(locationPart("hostname"));
    const ch = hostOf(canonHref);
    if (/^https:\/\//i.test(canonHref) && ch && (ch === host || ch === "ultratextgen.com")) return canonHref.split(/[?#]/)[0];
    return locationPart("origin") + path;
  }

  function buildPage() {
    const path = typeof gate.path === "string" && gate.path ? gate.path : normalizePath(locationPart("pathname"));
    const locale = localeFromPath(path, SITE_LOCALES);
    const enRaw = pathOfUrl(attrOf('link[rel="alternate"][hreflang="en"]', "href"));
    const enPath = enRaw ? normalizePath(enRaw) : "";
    const h1 = textOf("h1");
    // The English sibling names the page's kind even where a translated
    // page sits under a native slug (/es/simbolos-de-corazon/ is a library).
    const pageType = pageTypeFromPath(enPath || path, SITE_LOCALES);
    return {
      path: path,
      locale: locale,
      stringsCode: stringsKey(locale),
      pageType: pageType,
      url: pageUrl(attrOf('link[rel="canonical"]', "href"), path),
      title: chars(h1, 60),
      label: chars(h1, 80),
      cleanUrl: cleanQuery(locationPart("search")),
      // A collection is a library page with the explorer's rows. Symbol pages
      // draw the same rows for one symbol, which nobody follows for new ones.
      isCollection: pageType === "library" && !!q("section.mood-explainers .flag-rows"),
      topicId: topicFromPath(path)
    };
  }

  function htmlDir() {
    try {
      return String(D.documentElement.getAttribute("dir") || "").toLowerCase() === "rtl" ? "rtl" : "ltr";
    } catch (e) {
      return "ltr";
    }
  }

  function savedApi() {
    const s = UTG.saved;
    return s && typeof s.has === "function" && typeof s.set === "function" ? s : null;
  }

  function isFollowed() {
    const s = savedApi();
    if (!s || !page || !page.topicId) return false;
    try {
      return !!s.has("follow", page.topicId);
    } catch (e) {
      return false;
    }
  }

  function followRecords() {
    const s = savedApi();
    if (!s || typeof s.all !== "function") return [];
    try {
      return s.all("follow").filter(function (r) { return r && typeof r.value === "string" && TOPIC.test(r.value); });
    } catch (e) {
      return [];
    }
  }

  function currentEnv() {
    let ua = "";
    let nav = null;
    let pushApi = false;
    let perm = "unsupported";
    let touch = 0;
    try {
      nav = W.navigator;
      ua = String((nav && nav.userAgent) || "");
      touch = Number(nav && nav.maxTouchPoints) || 0;
    } catch (e) { /* defaults */ }
    try {
      pushApi = !!(nav && "serviceWorker" in nav && "PushManager" in W && "Notification" in W);
    } catch (e) {
      pushApi = false;
    }
    try {
      if (W.Notification) perm = String(W.Notification.permission || "default");
    } catch (e) {
      perm = "unsupported";
    }
    return detectEnv(ua, {
      standalone: gate.standalone === true,
      maxTouchPoints: touch,
      pushApi: pushApi,
      notifPermission: perm,
      installEvent: !!deferredPrompt,
      coarsePointer: mq("(pointer: coarse)")
    });
  }

  // ── the only dataLayer writer ─────────────────────────────────────────

  function track(event, mech, detail) {
    if (!running) return null;
    const row = returnPayload(event, { mechanism: mech, detail: detail, arm: armLabel(readState(), cfg.experiment.id), locale: rowLocale });
    if (!row) return null;
    const flag = ONCE[event];
    if (flag || event === "return_offer") {
      const s = readSession();
      if (flag) {
        if (s[flag]) return null;
        s[flag] = 1;
      } else {
        // Once per mechanism per session, so a second card shown later in
        // the session has an offer row of its own for its engage and
        // activate rows.
        const offered = Array.isArray(s.offered) ? s.offered.filter(isMech) : [];
        if (!row.return_mechanism || offered.indexOf(row.return_mechanism) !== -1) return null;
        s.offered = offered.concat([row.return_mechanism]);
        s.offerShown = 1;
      }
      if (!writeSession(s)) return null; // cannot remember it: better no row than a duplicate
    }
    try {
      W.dataLayer = W.dataLayer || [];
      W.dataLayer.push(row);
    } catch (e) {
      return null;
    }
    return row;
  }

  // ── start ─────────────────────────────────────────────────────────────

  function hasArm(state) {
    return !!(state && state.arm && state.arm.exp === cfg.experiment.id);
  }

  function start() {
    if (started) return;
    started = true;
    const raw = UTG.returnConfig;
    const m = UTG.returnMode;
    if (!isObj(raw) || raw.enabled !== true || (m !== "full" && m !== "measure")) return;
    if (!storageUsable()) return; // storage refused: no state, no offers, no rows
    cfg = settings(raw);
    gate = isObj(UTG.returnGate) ? UTG.returnGate : {};
    test = isObj(UTG.returnTest) ? UTG.returnTest : {};
    today = isYmd(test.now) ? test.now : localToday();
    try {
      rowLocale = lang2(D.documentElement.getAttribute("lang"));
    } catch (e) {
      rowLocale = "";
    }
    page = buildPage();
    const env = currentEnv();
    const excluded = isExcludedBrowser(env, cfg.browsers.exclude);
    pilotFull = m === "full" && cfg.locales.indexOf(page.locale) !== -1 && cfg.pageTypes.indexOf(page.pageType) !== -1 && !excluded;
    mode = pilotFull ? "full" : "measure";
    running = true;

    let state = pilotFull ? updateState(null) : readState();
    if (pilotFull && !state) {
      running = false; // the write was refused: nothing at all
      return;
    }

    // Step 2: the visit day.
    if (state && state.days.indexOf(today) === -1) state = updateState(function (s) { return withDay(s, today); }) || state;

    // Step 4, first half: the arm, before any row so every row carries it.
    // A standalone window never draws a new arm (see the header).
    if (pilotFull && (!env.standalone || hasArm(state))) {
      state = ensureArm() || state;
      arm = hasArm(state) ? state.arm.name : null;
      inExperiment = !!arm;
    }

    // Step 4, second half: one exposure row per experiment.
    if (inExperiment && !state.exposed[cfg.experiment.id]) {
      const exp = cfg.experiment.id;
      const next = updateState(function (s) { s.exposed[exp] = today; return s; });
      if (next) {
        state = next;
        if (track("return_exposure", undefined, page.pageType)) patchSession({ exposureLogged: 1 });
      }
    }

    // Step 3: how this visit came back, the install signal, the push check.
    attribute(state, env);

    // Step 5: the manifest, so the browser's own install entry points work.
    if (inExperiment && cfg.pwa.enabled && !env.standalone) setupPwa();

    // Step 7, and the trigger for step 6: live actions, then what header.js
    // buffered before this file arrived.
    attachActionListeners();
    drainBuffer();
    // The one focused field that is not typing (an untouched autofocused
    // box), noted only where a card can show.
    if (inExperiment && arm !== "control") watchAutofocus();

    // Step 6: the inline offer (post_success waits for an action).
    if (inExperiment && arm === "inline") scheduleInline();
  }

  function ensureArm() {
    const exp = cfg.experiment.id;
    if (!EXP_ID.test(exp)) return null; // no valid experiment id: no arm, no offer
    const forced = ARMS.indexOf(test.arm) !== -1 ? test.arm : null;
    return updateState(function (s) {
      if (forced) {
        if (s.arm && s.arm.exp === exp && s.arm.name === forced) return null;
        s.arm = { exp: exp, name: forced };
        return s;
      }
      if (s.arm && s.arm.exp === exp) return null; // sticky
      s.arm = { exp: exp, name: assignArm(s.id, exp, cfg.experiment.allocation) };
      return s;
    });
  }

  function referrerHost() {
    try {
      return hostOf(String(D.referrer || ""));
    } catch (e) {
      return "";
    }
  }

  function attribute(state, env) {
    const sess = readSession();
    if (!sess.att) {
      const res = attributeVisit({
        standalone: gate.standalone === true,
        utmSource: utmSource(locationPart("search")),
        referrerHost: referrerHost(),
        ownHost: locationPart("hostname"),
        followedHere: isFollowed(),
        act: state ? state.act : null
      });
      // The landing page decides for the whole session. A visitor with no
      // stored record and no attributed return leaves no session record.
      if (res || state) {
        sess.att = 1;
        sess.via = res ? res.via : null;
        sess.detail = res ? res.detail : null;
        if (writeSession(sess) && res) track("return_visit", res.via, res.detail);
      }
    }

    // The first launch as an installed app: the one install signal every
    // browser gives. Once ever. The manifest opens the locale homepage, which
    // is not a pilot page, and on iOS and iPadOS (and a Mac's Add to Dock)
    // the app starts with storage of its own, so the first launch usually
    // finds no record. This is the one case where a record is created
    // outside a pilot page: the visitor installed the site, and the record
    // is what keeps the count to one. It carries no arm (see the header).
    if (gate.standalone === true && !(state && state.act.install)) {
      let did = false;
      const next = updateState(function (s) {
        if (s.act.install) return null;
        s.act.install = today;
        s.actHow.install = "confirmed";
        did = true;
        return s;
      }, { create: true });
      if (next) state = next;
      // Named for the way in: the Home Screen on iOS and iPadOS, Safari's
      // Add to Dock on a Mac, else the browser's own install.
      const how = env.ios ? "install_ios" : env.mac && env.browser === "safari" ? "install_mac" : "install";
      if (did && next) track("return_activate", how, "confirmed");
    }

    if (state && state.push && state.push.on && !readSession().pc && patchSession({ pc: 1 })) healthCheck(state);
  }

  // ── install (Chromium's captured prompt) ──────────────────────────────

  function setupPwa() {
    try {
      // The listener goes in before the link: Chrome fires the event a few
      // milliseconds after the manifest link appears.
      W.addEventListener("beforeinstallprompt", safely(function (e) {
        // All arms alike: control keeps the browser's own install entry
        // points and loses only the automatic mini-infobar.
        if (e && typeof e.preventDefault === "function") e.preventDefault();
        deferredPrompt = e;
      }));
      W.addEventListener("appinstalled", safely(onAppInstalled));
    } catch (e) {
      return;
    }
    // One manifest link, never a second, and never re-pointed: WebKit keeps
    // the first manifest it loaded.
    if (!q('link[rel="manifest"]')) {
      try {
        const code = cfg.locales.indexOf(page.locale) !== -1 ? page.locale : "en";
        const link = D.createElement("link");
        link.setAttribute("rel", "manifest");
        link.setAttribute("href", cfg.pwa.manifestDir + code + ".webmanifest");
        D.head.appendChild(link);
      } catch (e) { /* no manifest: the browser behaves as before */ }
    }
    // The Home Screen icon link Apple documents for iOS and iPadOS, under the
    // same rule: one, beside the manifest link, never re-pointed, and never
    // over a touch icon the page names itself. Unverified on a device: that
    // WebKit uses a touch icon inserted after load, as this one is.
    if (q(TOUCH_ICON_SELECTOR)) return;
    try {
      const icon = D.createElement("link");
      icon.setAttribute("rel", "apple-touch-icon");
      icon.setAttribute("href", TOUCH_ICON);
      D.head.appendChild(icon);
    } catch (e) { /* no icon link: the browser picks its own */ }
  }

  function onAppInstalled() {
    deferredPrompt = null;
    let did = false;
    const next = updateState(function (s) {
      if (s.act.install) return null; // once ever (a reinstall, or a later standalone launch, is not new)
      s.act.install = today;
      s.actHow.install = "confirmed";
      did = true;
      return s;
    });
    if (did && next) {
      track("return_activate", "install", "confirmed");
      resolveOffer("install");
    }
  }

  // Call it synchronously inside the click handler: prompt() needs the
  // click's user activation.
  function installPrompt() {
    if (!running) return Promise.resolve("unavailable");
    const ev = deferredPrompt;
    if (!ev || typeof ev.prompt !== "function") return Promise.resolve("unavailable");
    deferredPrompt = null; // an event prompts once
    let shown;
    try {
      shown = ev.prompt();
    } catch (e) {
      track("return_engage", "install", "error");
      resolveOffer("install");
      return Promise.resolve("unavailable");
    }
    return Promise.resolve(shown).then(function () { return ev.userChoice; }).then(function (choice) {
      if (choice && choice.outcome === "accepted") {
        // The activation itself is recorded by appinstalled, not by this click.
        track("return_engage", "install", "accept");
        resolveOffer("install");
        return "accepted";
      }
      applyDismiss("install", "prompt_dismissed");
      return "dismissed";
    }, function () {
      track("return_engage", "install", "error");
      resolveOffer("install");
      return "unavailable";
    });
  }

  // ── actions: return_action, recent pages, the post-success trigger ────

  function attachActionListeners() {
    try {
      D.addEventListener("utg:action", safely(function (e) {
        handleEntry({ type: "action", d: e && e.detail }, perfNow());
      }));
      D.addEventListener("utg:savedchange", safely(function (e) {
        const d = e && isObj(e.detail) ? e.detail : {};
        handleEntry({ type: "saved", d: { op: d.op, itemType: d.itemType } }, perfNow());
      }));
    } catch (e) { /* no listeners: no actions counted */ }
  }

  function drainBuffer() {
    const buf = UTG.returnBuffer;
    if (!Array.isArray(buf)) return;
    const items = buf.splice(0, buf.length);
    const nowPerf = perfNow();
    const nowMs = Date.now();
    items.forEach(function (it) {
      if (!isObj(it)) return;
      const age = typeof it.t === "number" && isFinite(it.t) ? Math.max(0, nowMs - it.t) : 0;
      handleEntry({ type: it.type, d: it.d }, Math.max(0, nowPerf - age));
    });
  }

  function handleEntry(entry, at) {
    if (!running) return;
    const action = isQualifyingAction(entry, cfg);
    if (!action) return;
    const sess = readSession();
    if (sess.via && !sess.actionLogged) track("return_action", sess.via, action);
    if (pilotFull) {
      const s = readState();
      const top = s && s.recent[0];
      if (s && !(top && top.p === page.path && top.t === today)) {
        updateState(function (x) { return withRecent(x, { p: page.path, n: page.title, t: today }); });
      }
    }
    if (inExperiment && arm === "post_success") armPostSuccess(at);
  }

  function armPostSuccess(at) {
    if (postTimer !== null || postDone || offer) return;
    if (readSession().offerShown) {
      postDone = true; // one post-success offer per session
      return;
    }
    const now = perfNow();
    const due = Math.max(at + cfg.trigger.delayMs, cfg.trigger.minDwellMs);
    postTimer = W.setTimeout(safely(function () {
      postTimer = null;
      tryPostSuccess();
    }), Math.max(0, due - now));
  }

  function tryPostSuccess() {
    if (!running || postDone || offer) return;
    if (readSession().offerShown) {
      postDone = true;
      return;
    }
    if (isSuppressedNow()) return; // the next qualifying action tries again
    offerFlow("post_success").then(function (mounted) {
      if (mounted) postDone = true;
    });
  }

  function idle(fn) {
    const run = safely(fn);
    try {
      if (typeof W.requestIdleCallback === "function") {
        W.requestIdleCallback(run, { timeout: 3000 });
        return;
      }
    } catch (e) { /* fall back to a timer */ }
    W.setTimeout(run, 1500);
  }

  function scheduleInline() {
    W.setTimeout(safely(function () {
      idle(function () {
        const s = readState();
        const placement = cfg.toolbar.enabled && isReturningVisitor(s, cfg.toolbar.minVisitDays) ? "toolbar" : "inline";
        offerFlow(placement);
      });
    }), INLINE_WAIT_MS);
  }

  // ── choosing and mounting the one offer ───────────────────────────────

  function optimistic() {
    return true;
  }

  function uiHasStrings(ui, mech) {
    try {
      return !!(ui && typeof ui.hasStrings === "function" && ui.hasStrings(mech, page.stringsCode) === true);
    } catch (e) {
      return false;
    }
  }

  function select(hasStrings) {
    if (!running || !page) return null;
    const state = readState();
    return selectMechanism({
      cfg: cfg,
      env: currentEnv(),
      state: state || {},
      page: {
        isCollection: page.isCollection,
        followAvailable: !!savedApi() && !!page.topicId,
        following: isFollowed(),
        topicsFull: topicsFull(),
        topicId: page.topicId,
        cleanUrl: page.cleanUrl,
        stringsCode: page.stringsCode
      },
      today: today,
      session: { pushUnavailable: !!readSession().pushOff },
      arm: arm,
      exclude: refused,
      hasStrings: hasStrings
    });
  }

  // Before return-ui.js is loaded the strings gate is assumed open (it is
  // the UI's table); once loaded it is the UI's answer, and a UI that failed
  // to load has no strings at all.
  function publicSelect() {
    if (!running) return null;
    if (UTG.returnUI) return select(function (m) { return uiHasStrings(UTG.returnUI, m); });
    return uiFailed ? null : select(optimistic);
  }

  function loadScript(src, ready) {
    return new Promise(function (resolve, reject) {
      const have = ready();
      if (have) {
        resolve(have);
        return;
      }
      const s = D.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = function () {
        const v = ready();
        if (v) resolve(v);
        else reject(new Error("not registered"));
      };
      s.onerror = function () { reject(new Error("not loaded")); };
      D.head.appendChild(s);
    });
  }

  // Loaded only when an offer has been chosen, never in measure mode or for
  // the control arm. One attempt per page view.
  function loadUI() {
    if (!uiPromise) {
      uiPromise = loadScript(UI_SRC, function () {
        return UTG.returnUI && typeof UTG.returnUI.mount === "function" ? UTG.returnUI : null;
      });
      uiPromise.catch(function () { uiFailed = true; });
    }
    return uiPromise;
  }

  function loadPush() {
    if (!pushPromise) {
      pushPromise = loadScript(PUSH_SRC, function () {
        return UTG.returnPush && typeof UTG.returnPush.subscribe === "function" ? UTG.returnPush : null;
      });
      pushPromise.catch(function () { /* handled by each caller */ });
    }
    return pushPromise;
  }

  function offerFlow(placement) {
    if (!running || offer || PLACEMENTS.indexOf(placement) === -1) return Promise.resolve(false);
    if (!select(optimistic)) return Promise.resolve(false); // nothing to offer: the UI is never loaded
    offer = { placement: placement, mech: null, shown: false, resolved: false, handle: null, body: null };
    return loadUI().then(function (ui) {
      return mountWith(ui, placement, 0, false);
    }).catch(function () {
      offer = null;
      return false;
    });
  }

  // `again`: this is the one choice made after the UI refused a card.
  function mountWith(ui, placement, tries, again) {
    const mech = select(function (m) { return uiHasStrings(ui, m); });
    if (!mech || !offer) {
      offer = null;
      return false;
    }
    // The push card needs return-push.js in place before the click: the
    // permission request must run synchronously inside it.
    const ready = mech === "push" ? loadPush().then(function () { return true; }, function () {
      patchSession({ pushOff: 1 });
      return false;
    }) : Promise.resolve(true);
    return ready.then(function (ok) {
      if (!ok) return tries < 2 ? mountWith(ui, placement, tries + 1, again) : (offer = null, false);
      if (!offer || offer.placement !== placement) return false;
      if (placement === "post_success" && (isSuppressedNow() || readSession().offerShown)) {
        offer = null;
        return false;
      }
      offer.mech = mech;
      let handle = null;
      try {
        const view = snapshot(placement, mech);
        // What the card says following does, for follow() to hold it to.
        offer.body = view.followBody;
        handle = ui.mount(placement, mech, view);
      } catch (e) {
        handle = null;
      }
      if (!handle) {
        // The UI refused this card (no safe place here, or nothing honest to
        // say for it on this page). It is not chosen again on this page
        // view, and the next mechanism in line gets one try, so a chosen
        // offer never ends as no card while another could show. No row: an
        // offer row is written only for a card on screen. Never after a
        // card that did reach the screen (one card per page view).
        if (refused.indexOf(mech) === -1) refused.push(mech);
        if (!again && offer && !offer.shown) {
          offer.mech = null;
          return mountWith(ui, placement, tries, true);
        }
        offer = null; // nothing is shown
        return false;
      }
      offer.handle = handle;
      return true;
    });
  }

  function followedList() {
    return followRecords().slice(0, 10).map(function (r) {
      return { value: r.value, label: chars(typeof r.label === "string" ? r.label : "", 80), href: typeof r.href === "string" ? r.href : "" };
    });
  }

  // Everything the UI needs to render a card, as plain data.
  function snapshot(placement, mech) {
    const env = currentEnv();
    const s = readState() || newState("");
    const pushOn = !!(s.push && s.push.on);
    return {
      mode: mode,
      placement: placement || null,
      mechanism: mech || null,
      arm: arm,
      exp: cfg.experiment.id,
      locale: page.locale,
      stringsCode: page.stringsCode,
      lang: rowLocale || "en",
      dir: htmlDir(),
      path: page.path,
      pageType: page.pageType,
      url: page.url,
      title: page.title,
      isCollection: page.isCollection,
      topicId: page.topicId,
      following: isFollowed(),
      env: {
        ios: env.ios, ipados: env.ipados, android: env.android, mac: env.mac, windows: env.windows, mobile: env.mobile,
        browser: env.browser, standalone: env.standalone, inApp: env.inApp, iosVersion: env.iosVersion.slice(),
        safariVersion: env.safariVersion, coarsePointer: env.coarsePointer, installEvent: env.installEvent
      },
      shortcut: shortcutLabel(env),
      pushEnabled: cfg.push.enabled,
      pushOn: pushOn,
      followBody: followBody(cfg, pushOn, env, arm, topicsFull()),
      returning: isReturningVisitor(s, cfg.toolbar.minVisitDays),
      recent: s.recent.map(function (r) { return { p: r.p, n: r.n }; }),
      followed: followedList()
    };
  }

  // ── what the UI reports ───────────────────────────────────────────────

  function resolveOffer(mech) {
    if (offer && (!mech || offer.mech === mech)) offer.resolved = true;
  }

  function onPageHide() {
    if (!offer || !offer.shown || offer.resolved || !offer.mech) return;
    offer.resolved = true;
    const mech = offer.mech;
    updateState(function (s) { return afterIgnored(s, mech, today, cfg.cooldowns); });
  }

  // The UI calls this when the offer is actually on screen (inline: at
  // least half of it in view; sheet: first visible, not hidden by the ad
  // guard). The return_offer row is written once per mechanism per session.
  function offerShown(placement) {
    if (!running || !offer || !offer.mech || PLACEMENTS.indexOf(placement) === -1) return false;
    offer.shown = true;
    if (!pagehideAttached) {
      pagehideAttached = true;
      try {
        W.addEventListener("pagehide", safely(onPageHide));
      } catch (e) { /* no ignore record */ }
    }
    return !!track("return_offer", offer.mech, offer.placement);
  }

  function applyDismiss(mech, how) {
    updateState(function (s) { return afterDismiss(s, mech, today, cfg.cooldowns); });
    track("return_engage", mech, how);
    resolveOffer(mech);
  }

  function publicDismiss(mech, how) {
    if (!running || !isMech(mech)) return false;
    applyDismiss(mech, DISMISS_DETAILS.indexOf(how) !== -1 ? how : "dismiss");
    return true;
  }

  function publicEngage(mech, detail) {
    if (!running || !isMech(mech) || DETAILS.engage.indexOf(detail) === -1) return false;
    if (DISMISS_DETAILS.indexOf(detail) !== -1) return publicDismiss(mech, detail);
    track("return_engage", mech, detail);
    resolveOffer(mech);
    return true;
  }

  // The sheet hid itself after its time on screen, unanswered.
  function publicIgnored(mech) {
    if (!running || !isMech(mech)) return false;
    updateState(function (s) { return afterIgnored(s, mech, today, cfg.cooldowns); });
    resolveOffer(mech);
    return true;
  }

  // The visitor's word ("Done", "I saved it") or the bookmark key pressed
  // while the card was shown. Never "confirmed": nothing here can see a
  // bookmark or a Home Screen icon. Once per mechanism.
  function publicActivate(mech, detail) {
    if (!running || !canSelfActivate(mech, detail)) return false;
    let did = false;
    updateState(function (s) {
      if (s.act[mech]) return null;
      s.act[mech] = today;
      s.actHow[mech] = detail;
      did = true;
      return s;
    });
    if (!did) return false;
    track("return_activate", mech, detail);
    resolveOffer(mech);
    return true;
  }

  // track() as the UI sees it. The three rows a UI produces go through the
  // method that keeps the stored state in step with the row: return_offer
  // through offerShown, return_engage through engage, return_activate
  // through activate. Exposure, visit, action and unsubscribe rows record
  // what only this module observes, so this alias refuses them: a UI cannot
  // write a second exposure or a "confirmed" activation. True when a row
  // was written.
  function publicTrack(event, mech, detail) {
    if (!running) return false;
    if (event === "return_offer") return !!offer && offer.mech === mech && offerShown(detail) === true;
    if (event === "return_engage") return publicEngage(mech, detail) === true;
    if (event === "return_activate") return publicActivate(mech, detail) === true;
    return false;
  }

  // Copy page link on the bookmark card: the one part of bookmarking this site
  // can confirm. The clean canonical URL only, and a row only on success.
  function copyLink() {
    if (!running || !page) return Promise.resolve(false);
    const url = page.url;
    let p;
    try {
      if (typeof UTG.writeClipboard === "function") p = UTG.writeClipboard(url);
      else if (W.navigator && W.navigator.clipboard && typeof W.navigator.clipboard.writeText === "function") p = W.navigator.clipboard.writeText(url);
      else return Promise.resolve(false);
    } catch (e) {
      return Promise.resolve(false);
    }
    return Promise.resolve(p).then(function () {
      track("return_engage", "bookmark", "accept");
      resolveOffer("bookmark");
      return true;
    }, function () {
      return false;
    });
  }

  // ── follow (held: off in experiment 1) ────────────────────────────────

  // A call into return-push.js as a promise: a throw reads as no answer.
  function attempt(fn) {
    try {
      return Promise.resolve(fn());
    } catch (e) {
      return Promise.reject(e);
    }
  }

  // Follows oldest first, so past the cap (TOPICS_MAX) the newest follow is
  // the one left without a topic, never one whose card already said it
  // notifies (a card says so only while there is room: followBody).
  function pushTopicsNow() {
    const follows = followRecords().slice().sort(function (a, b) { return (Number(a.t) || 0) - (Number(b.t) || 0); });
    return pushTopics(cfg.push.topics, follows.map(function (r) { return r.value; }));
  }

  // The topic list is at the server's limit: one more follow adds no topic.
  function topicsFull() {
    return pushTopicsNow().length >= TOPICS_MAX;
  }

  // A topic list the server has not taken yet (busy or out of reach): kept,
  // and sent once by the next session's check (healthCheck).
  function markPending(topics) {
    updateState(function (s) {
      if (!s.push) return null;
      s.push.topics = pushTopics(topics, []);
      s.push.topicsPending = true;
      return s;
    });
  }

  // The topic list for the live subscription. No locale: a follow does not
  // change the language the reader subscribed in, so the server keeps the
  // one it stored.
  function sendTopics(P, topics) {
    return attempt(function () {
      return P.update({ endpoint: cfg.push.endpoint, topics: topics, hash: fnv1a });
    }).then(function (r) {
      const res = isObj(r) ? r : { ok: false, reason: "error" };
      if (res.ok === true) {
        updateState(function (s) {
          if (!s.push) return null;
          s.push.topics = pushTopics(Array.isArray(res.topics) ? res.topics : topics, []);
          if (typeof res.locale === "string" && PUSH_LOCALE.test(res.locale)) s.push.locale = res.locale;
          delete s.push.topicsPending;
          return s;
        });
        return res;
      }
      if (res.reason === "not_subscribed") return notSubscribed(P, res, topics);
      if (TRANSIENT.indexOf(res.reason) !== -1) markPending(topics);
      return res;
    }, function () {
      markPending(topics);
      return { ok: false, reason: "error" };
    });
  }

  // The server holds no live subscription for this browser (update: 404, or
  // the browser has none). Two cases look alike there:
  //   - the browser's subscription is not the stored one (its endpoint
  //     changed and this session's check could not register it again): it
  //     is registered again now, with these topics and the stored language;
  //   - it is the stored one, so it was retired (the push service said it
  //     is gone, or the owner retired it): the server row and the browser's
  //     subscription are removed and the offer may come back. The reader
  //     refused nothing, so never.push is not set.
  function notSubscribed(P, res, topics) {
    const s = readState();
    const stored = s && s.push;
    if (!stored) return Promise.resolve(res);
    if (Number.isInteger(res.h) && res.h !== stored.h) {
      markPending(topics); // until the server has them; healthCheck sends the stored topics
      return attempt(function () {
        return P.healthCheck({
          endpoint: cfg.push.endpoint,
          key: cfg.push.vapidPublicKey,
          h: stored.h,
          topics: topics,
          locale: stored.locale || page.locale,
          hash: fnv1a
        });
      }).then(function (r) {
        applyHealth(r);
        return isObj(r) && r.result === "resynced" ? { ok: true, topics: pushTopics(r.topics, []) } : res;
      }, function () {
        return res;
      });
    }
    return attempt(function () {
      return P.unsubscribe({ endpoint: cfg.push.endpoint });
    }).then(null, function () {
      return null;
    }).then(function () {
      if (clearPush()) track("return_unsubscribe", "push", "expired");
      return res;
    });
  }

  function syncTopics() {
    const topics = pushTopicsNow();
    return loadPush().then(function (P) {
      return sendTopics(P, topics);
    }, function () {
      markPending(topics);
      return null;
    }).then(null, function () {
      return null;
    });
  }

  function follow(on) {
    if (!running || !page || !page.topicId) return Promise.resolve(null);
    const saved = savedApi();
    if (!saved) return Promise.resolve(null);
    const want = !!on;
    if (isFollowed() === want) return Promise.resolve(want);
    // While notifications are on and the topic list is full, a follow is
    // kept only from a card that said it goes into the list. A card that
    // said it notifies, clicked after the list filled up (another tab
    // followed meanwhile), is refused: no card settles on a promise no
    // notification keeps.
    const said = offer && offer.mech === "follow" ? offer.body : null;
    const before = readState();
    if (want && said !== "list" && before && before.push && before.push.on && topicsFull()) {
      return Promise.resolve(null);
    }
    let res = null;
    try {
      res = saved.set({ type: "follow", value: page.topicId, label: page.label, href: page.path }, want);
    } catch (e) {
      res = null;
    }
    if (res !== want) return Promise.resolve(res === null ? null : !!res);
    if (want) {
      track("return_activate", "follow", "confirmed");
      resolveOffer("follow");
    } else {
      track("return_unsubscribe", "follow", "user");
    }
    const s = readState();
    if (s && s.push && s.push.on) syncTopics();
    return Promise.resolve(want);
  }

  // ── push (held: off in experiment 1) ──────────────────────────────────

  function clearPush(extra) {
    return updateState(function (s) {
      s.push = null;
      delete s.act.push;
      delete s.actHow.push;
      if (extra) extra(s);
      return s;
    });
  }

  function applySubscribe(r) {
    const res = isObj(r) ? r : { ok: false, reason: "error" };
    if (res.ok === true) {
      const topics = pushTopics(Array.isArray(res.topics) ? res.topics : pushTopicsNow(), []);
      let fresh = false;
      const next = updateState(function (s) {
        fresh = !s.act.push; // a repeat answer for the same opt-in is not a second activation
        s.push = {
          on: true,
          topics: topics,
          since: s.push && s.push.since ? s.push.since : today,
          sid: typeof res.sid === "string" && /^[0-9a-f]{1,64}$/.test(res.sid) ? res.sid : null,
          h: Number.isInteger(res.h) && res.h >= 0 ? res.h : 0
        };
        // The language the server stored it under: a later re-registration
        // sends the same one, whatever page it starts from.
        if (typeof res.locale === "string" && PUSH_LOCALE.test(res.locale)) s.push.locale = res.locale;
        s.act.push = s.act.push || today;
        s.actHow.push = "confirmed";
        delete s.never.push;
        return s;
      });
      if (!next) return { ok: false, reason: "error" };
      if (fresh) track("return_activate", "push", "confirmed");
      resolveOffer("push");
      return { ok: true, topics: topics };
    }
    const reason = typeof res.reason === "string" ? res.reason : "error";
    if (reason === "denied") {
      // Denied in the browser: never offered again on this device.
      updateState(function (s) {
        s.never.push = laterYmd(s.never.push, addDays(today, cfg.cooldowns.neverDays));
        return s;
      });
      track("return_engage", "push", "permission_denied");
    } else if (reason === "dismissed") {
      updateState(function (s) { return afterDismiss(s, "push", today, cfg.cooldowns); });
      track("return_engage", "push", "permission_dismissed");
    } else {
      // not_configured (503): the backend is not set up, so no push offer
      // for the rest of this session and nothing stored.
      if (reason === "not_configured") patchSession({ pushOff: 1 });
      track("return_engage", "push", "error");
    }
    resolveOffer("push");
    return { ok: false, reason: reason };
  }

  // Call it synchronously inside the "Turn on" click handler: return-push.js
  // asks for permission and registers the worker before its first await.
  function pushSubscribe(opts) {
    if (!running || !page) return Promise.resolve({ ok: false, reason: "unavailable" });
    const P = UTG.returnPush;
    if (!P || typeof P.subscribe !== "function" || !cfg.push.enabled || !cfg.push.vapidPublicKey) {
      return Promise.resolve({ ok: false, reason: "unavailable" });
    }
    const o = isObj(opts) ? opts : {};
    const placement = PLACEMENTS.indexOf(o.placement) !== -1 ? o.placement : offer && offer.placement;
    const source = o.source === "follow" ? "follow" : SOURCE[placement] || "return_inline";
    if (pushPending) return pushPending; // a second press while the first is still answering
    let p;
    try {
      p = P.subscribe({
        endpoint: cfg.push.endpoint,
        key: cfg.push.vapidPublicKey,
        topics: pushTopicsNow(),
        locale: page.locale,
        source: source,
        hash: fnv1a,
        onLater: safely(applySubscribe)
      });
    } catch (e) {
      p = Promise.resolve({ ok: false, reason: "error" });
    }
    pushPending = Promise.resolve(p).then(applySubscribe, function () {
      return applySubscribe({ ok: false, reason: "error" });
    }).then(function (r) {
      pushPending = null;
      return r;
    }, function () {
      pushPending = null;
      return { ok: false, reason: "error" };
    });
    return pushPending;
  }

  // "Turn off". Done only once the browser's subscription is gone (the
  // client says ok: the server's answer alone is not needed): then cleared,
  // and not offered again for neverDays. Otherwise nothing changes and the
  // answer is { ok: false, reason: "error" }, so the UI keeps its Turn off
  // control rather than show notifications as off while they still arrive.
  function pushUnsubscribe() {
    if (!running) return Promise.resolve({ ok: false, reason: "error" });
    return loadPush().then(function (P) {
      return P.unsubscribe({ endpoint: cfg.push.endpoint });
    }).then(null, function () {
      return null;
    }).then(function (r) {
      if (!isObj(r) || r.ok !== true) return { ok: false, reason: "error" };
      clearPush(function (s) { s.never.push = laterYmd(s.never.push, addDays(today, cfg.cooldowns.neverDays)); });
      track("return_unsubscribe", "push", "user");
      return { ok: true };
    });
  }

  function pushStatus() {
    const s = running ? readState() : null;
    const env = currentEnv();
    const local = {
      supported: env.pushApi,
      permission: env.notifPermission,
      on: !!(s && s.push && s.push.on),
      topics: s && s.push ? s.push.topics.slice() : []
    };
    const P = UTG.returnPush;
    if (!running || !P || typeof P.status !== "function") return Promise.resolve(local);
    return Promise.resolve(P.status({ endpoint: cfg.push.endpoint })).then(function (r) {
      return Object.assign({}, isObj(r) ? r : {}, local);
    }, function () {
      return local;
    });
  }

  // Once per session, for a visitor whose state says push is on. Local and
  // free; the server hears about it only when the subscription changed, or
  // when an earlier session could not send a topic change (topicsPending):
  // that list goes once now, and stays pending if the server is busy again.
  function healthCheck(state) {
    const stored = state.push;
    loadPush().then(function (P) {
      return attempt(function () {
        return P.healthCheck({
          endpoint: cfg.push.endpoint,
          key: cfg.push.vapidPublicKey,
          h: stored.h,
          topics: stored.topics.length ? stored.topics : pushTopicsNow(),
          locale: stored.locale || page.locale,
          hash: fnv1a
        });
      }).then(function (r) {
        applyHealth(r);
        const s = readState();
        if (isObj(r) && r.result === "ok" && s && s.push && s.push.topicsPending) return sendTopics(P, s.push.topics);
        return null;
      });
    }).then(null, function () { /* no answer: try again next session */ });
  }

  function applyHealth(r) {
    const result = isObj(r) ? r.result : null;
    if (result === "expired" || result === "key_changed") {
      if (clearPush()) track("return_unsubscribe", "push", "expired");
    } else if (result === "permission_revoked") {
      if (clearPush()) track("return_unsubscribe", "push", "permission_revoked");
    } else if (result === "resynced") {
      // Registered again with the stored topics (a pending change included)
      // and language: what the server now holds is stored as well.
      updateState(function (s) {
        if (!s.push) return null;
        if (Number.isInteger(r.h) && r.h >= 0) s.push.h = r.h;
        if (typeof r.sid === "string" && /^[0-9a-f]{1,64}$/.test(r.sid)) s.push.sid = r.sid;
        if (Array.isArray(r.topics)) s.push.topics = pushTopics(r.topics, []);
        if (typeof r.locale === "string" && PUSH_LOCALE.test(r.locale)) s.push.locale = r.locale;
        delete s.push.topicsPending;
        return s;
      });
    }
  }

  // ── the ad guard and suppression, used by the UI for fixed placements ──

  // A node's box while it is on screen (larger than zero, not display:none,
  // not visibility:hidden), else null.
  function visibleRect(el) {
    try {
      const r = el.getBoundingClientRect();
      if (!r || !(r.width > 0) || !(r.height > 0)) return null;
      const cs = W.getComputedStyle ? W.getComputedStyle(el) : null;
      if (cs && (cs.visibility === "hidden" || cs.display === "none")) return null;
      return r;
    } catch (e) {
      return null; // skip this node
    }
  }

  function adRects() {
    const out = [];
    let nodes = [];
    try {
      nodes = D.querySelectorAll(AD_SELECTOR);
    } catch (e) {
      return out;
    }
    for (let i = 0; i < nodes.length; i++) {
      const r = visibleRect(nodes[i]);
      if (r) out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
    return out;
  }

  // A Funding Choices root (VENDOR_MODAL): open by its size (vendorOpen).
  function vendorRoot(el) {
    try {
      return typeof el.matches === "function" && el.matches(VENDOR_MODAL);
    } catch (e) {
      return false; // judged as any other modal
    }
  }

  // A node that names itself a modal by its ARIA role (ARIA_MODAL) is open
  // at any size on screen, a vendor root included.
  function ariaModal(el) {
    try {
      return typeof el.matches === "function" && el.matches(ARIA_MODAL);
    } catch (e) {
      return false;
    }
  }

  // A vendor root can be a static wrapper with no box of its own around a
  // fixed overlay and dialog, and that dialog may carry no aria-modal: the
  // root is open when it, or a direct child, is on screen at overlay size.
  // An open consent or ad-block message is a full overlay, a large dialog
  // (an eighth of the viewport or more) or a banner across the window (90%
  // of its width or more, any height); a small widget the vendor keeps on
  // screen after the answer (a floating privacy-settings button) must not
  // hold the sheet back for the whole page view. The viewport is read at
  // each check; with no size to read, any box on screen counts.
  function vendorOpen(el) {
    try {
      const vw = Number(W.innerWidth) || 0;
      const vh = Number(W.innerHeight) || 0;
      const min = vw > 0 && vh > 0 ? (vw * vh) / 8 : 0;
      const big = function (node) {
        const r = visibleRect(node);
        return !!r && (r.width * r.height >= min || (vw > 0 && r.width >= vw * 0.9));
      };
      if (big(el)) return true;
      const kids = el.children || [];
      for (let j = 0; j < kids.length; j++) if (big(kids[j])) return true;
    } catch (e) { /* skip this node */ }
    return false;
  }

  // A visible modal this module did not draw (MODAL_SELECTOR), judged on
  // screen as an ad is, so a vendor node left sized but hidden never holds
  // the sheet back for good. A vendor root is open by its size (vendorOpen),
  // and also at any size when it names itself a modal (ariaModal).
  function modalOpen() {
    let nodes = [];
    try {
      nodes = D.querySelectorAll(MODAL_SELECTOR);
    } catch (e) {
      return false;
    }
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      let ours = false;
      try {
        ours = !!(typeof el.closest === "function" && el.closest(".utg-return"));
      } catch (e) {
        ours = false;
      }
      if (!ours && (vendorRoot(el) ? vendorOpen(el) || (ariaModal(el) && !!visibleRect(el)) : visibleRect(el))) return true;
    }
    return false;
  }

  function overlapsAd(rect, margin) {
    const ads = adRects();
    for (let i = 0; i < ads.length; i++) if (rectsOverlap(rect, ads[i], margin)) return true;
    return false;
  }

  function isShown(el) {
    if (!el) return false;
    try {
      if (el.hidden) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    } catch (e) {
      return false;
    }
  }

  // A text input, a textarea or editable content.
  function isField(el) {
    try {
      return !!el && isTextFieldLike(el.tagName, typeof el.getAttribute === "function" ? el.getAttribute("type") : "", el.isContentEditable === true);
    } catch (e) {
      return false;
    }
  }

  // An autofocused text input or textarea that still holds what the page
  // shipped with.
  function untouchedAutofocus(el) {
    try {
      return isField(el) && el.isContentEditable !== true && el.getAttribute("autofocus") !== null &&
        typeof el.value === "string" && el.value === el.defaultValue;
    } catch (e) {
      return false;
    }
  }

  // A focused text field on a touch screen counts as typing, with one
  // exception: a box the page focused itself (autofocus) opens no keyboard
  // on a phone, so until somebody touches it, it holds nothing back. The
  // page focuses it before this file runs, so it is noted here, once, only
  // if it still has focus and still holds what the page shipped with (if
  // not, the visitor may already have typed in it). A press on it, an
  // input event in it, or its losing focus ends the exception for this
  // page view, and the listeners go with it. Capture phase: a page handler
  // that stops the event does not hide it.
  // Its limit: a press on the autofocused box before the module starts
  // leaves no event to see, so until the next press, keystroke or blur the
  // box still counts as untouched, and a post-success sheet (and its offer
  // row) can show while the keyboard that press opened is up.
  function watchAutofocus() {
    try {
      const active = D.activeElement;
      if (!untouchedAutofocus(active)) return;
      pristine = active;
      const types = ["pointerdown", "input", "focusout"];
      const end = safely(function (e) {
        if (!pristine || !e || e.target !== pristine) return;
        pristine = null;
        types.forEach(function (type) { D.removeEventListener(type, end, true); });
      });
      types.forEach(function (type) { D.addEventListener(type, end, true); });
    } catch (e) {
      pristine = null; // every focused field counts as typing
    }
  }

  function isSuppressedNow() {
    let html = null;
    let body = null;
    let vis = "visible";
    let active = null;
    try {
      html = D.documentElement;
      body = D.body;
      vis = String(D.visibilityState || "visible");
      active = D.activeElement;
    } catch (e) { /* defaults */ }
    const field = isField(active);
    return isSuppressed({
      imageSelecting: hasClass(html, "utg-image-selecting"),
      printing: hasClass(body, "is-printing"),
      pdfRendering: hasClass(body, "pt-pdf-rendering"),
      kanaPdfRendering: hasClass(body, "kana-pdf-rendering"),
      previewOpen: hasClass(body, "preview-open"),
      visibility: vis,
      dialogOpen: !!q("dialog[open]"),
      modalOpen: modalOpen(),
      searchOpen: isShown(q(".site-search-results")),
      coarsePointer: mq("(pointer: coarse)"),
      textFieldFocused: field,
      autofocusUntouched: pristine !== null && active === pristine
    });
  }

  // ── the public surface ────────────────────────────────────────────────

  UTG.returnCore = {
    version: "2026-12-08",
    mode: function () { return running ? mode : null; },
    ctx: safely(function () { return running && page ? snapshot(offer ? offer.placement : null, offer ? offer.mech : null) : null; }),
    select: safely(publicSelect),
    track: safely(publicTrack),
    offerShown: safely(offerShown),
    engage: safely(publicEngage),
    dismiss: safely(publicDismiss),
    ignored: safely(publicIgnored),
    activate: safely(publicActivate),
    copyLink: copyLink,
    installPrompt: installPrompt,
    isBookmarkShortcut: safely(function (e) { return isBookmarkShortcut(e, currentEnv().mac); }),
    follow: follow,
    push: { subscribe: pushSubscribe, unsubscribe: pushUnsubscribe, status: pushStatus },
    overlapsAd: safely(overlapsAd),
    adRects: safely(adRects),
    isSuppressed: safely(isSuppressedNow),
    hash: fnv1a
  };

  try {
    if (D.readyState === "complete") start();
    else W.addEventListener("load", safely(start), { once: true });
  } catch (e) {
    running = false;
  }
})();
