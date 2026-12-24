/* =====================================================================
   return-config.js: settings and the page gate for "Return to UTG", the
   module that offers one way back to the site (install, Home Screen,
   bookmark; push and follow are built but held).

   Once header.js's loader is switched on (RETURN_LOADER_ON), it loads this
   file on every page that runs it, once, after `load` and at idle; until
   then no page loads it. This file decides one thing: whether this page
   view runs the return module at all, and in which mode.

     full      a pilot page. The experiment runs: arm, exposure, at most one
               offer, and the rows below.
     measure   any other page, for a visitor whose stored record shows a
               return mechanism activated or notifications turned on, whose
               visit in this tab was already counted as a return, or who
               runs the site as an installed app. dataLayer rows only
               (return_visit, return_action, return_unsubscribe, and
               return_activate for a first launch as an installed app): no
               element is added and no UI file is loaded. Every pilot
               visitor has a stored record, the control arm too, but one
               with nothing activated can give no row, so it does not count.
     (none)    everything else. Nothing more is loaded and nothing is stored.

   Everything ships off. With `enabled: false` this file sets
   UltraTextGen.returnConfig and does nothing else: no storage read, no
   script injected. The reason is measurement: GTM does not route any
   return_* event yet, so a run before that change would collect nothing.
   Turning it on is one owner change, after the GTM change, that also sets
   RETURN_LOADER_ON = true in header.js; each switch is inert alone.

   Test hook: browser tests set window.__UTG_RETURN_TEST__ =
   { config: {...}, now: "YYYY-MM-DD", arm: "inline" } before this file runs.
   `config` is deep-merged over CONFIG (objects merge, arrays and values
   replace), `now` fixes the date and `arm` forces the experiment arm.
   header.js reads the same hook, with the same plain-object test, to force
   its loader on; nothing else reads it.
   ===================================================================== */
(function () {
  "use strict";

  const UTG = (window.UltraTextGen = window.UltraTextGen || {});
  if (UTG.returnConfig) return;

  const CORE_SRC = "/js/return/return-core.js";
  const STATE_KEY = "utg_return";
  const SESSION_KEY = "utg_return_s";

  const CONFIG = {
    version: "2026-12-08",
    enabled: false, // the config switch (RETURN_LOADER_ON in header.js is the other). false: this file does nothing else.
    measureReturns: true, // record returns for visitors who already activated something
    experiment: {
      // 1 to 8 characters of a-z and 0-9 (EXP_ID in return-core.js; the
      // test holds this id to it). Any other id runs no experiment at all.
      // Changing it re-randomises everyone.
      id: "rx1",
      allocation: [["control", 34], ["post_success", 33], ["inline", 33]]
    },
    pilot: {
      // Pilot pages, chosen by copy activity on 2026-12-08.
      paths: [
        "/category/bold-fonts/",
        "/category/cursive-fonts/",
        "/category/gothic-fonts/",
        "/es/letra-cursiva/",
        "/es/library/barra-vertical-simbolo/",
        "/es/library/simbolos-discord/",
        "/es/library/simbolos-electricos/",
        "/es/library/simbolos-ipa/",
        "/es/library/simbolos-matematicos/",
        "/es/library/simbolos-minecraft/",
        "/es/library/simbolos-para-fortnite/",
        "/es/library/simbolos-roblox/",
        "/es/mayusculas-y-minusculas/",
        "/es/simbolos-de-corazon/",
        "/es/simbolos-para-nombres/",
        "/es/symbol/arroba/",
        "/es/symbol/comillas/",
        "/es/symbol/estrella-de-david/",
        "/es/symbol/guion-bajo/",
        "/es/symbol/guion-medio/",
        "/es/symbol/signo-de-dolar/",
        "/es/symbol/signo-de-euro/",
        "/es/symbol/signo-de-libra/",
        "/es/symbol/simbolo-de-grado/",
        "/es/symbol/simbolo-de-ohmio/",
        "/es/symbol/virgulilla/",
        "/es/usecase/nombre-de-usuario/",
        "/es/usecase/nombres-para-free-fire/",
        "/es/usecase/nombres-para-mobile-legends/",
        "/id/font-discord/",
        "/id/font-lucu/",
        "/id/huruf-kecil-diatas/",
        "/id/huruf-keren-a-sampai-z/",
        "/id/library/simbol-aesthetic/",
        "/id/library/simbol-bintang/",
        "/id/library/simbol-coquette/",
        "/id/library/simbol-garis/",
        "/id/library/simbol-jepang/",
        "/id/library/simbol-kurung/",
        "/id/library/simbol-ml/",
        "/id/library/simbol-pecahan/",
        "/id/library/simbol-poin/",
        "/id/spasi-kosong/",
        "/id/symbol/simbol-derajat/",
        "/id/symbol/simbol-diameter/",
        "/id/symbol/simbol-kuadrat-kubik/",
        "/id/symbol/simbol-kurang-dari-sama-dengan/",
        "/id/symbol/simbol-kutip/",
        "/id/symbol/tanda-kali/",
        "/id/tulisan-coret/",
        "/id/tulisan-kecil/",
        "/id/tulisan-miring/",
        "/id/tulisan-sambung/",
        "/id/tulisan-tebal/",
        "/id/tulisan-terbalik/",
        "/id/usecase/nama-ml-keren-cowok/",
        "/id/usecase/nama-ml-keren-girl/",
        "/id/usecase/nama-pubg-keren/",
        "/ko/chwisoseon-tekseuteu/",
        "/ko/library/banjjagi-giho/",
        "/ko/library/bukkeureoun-imotikon/",
        "/ko/library/bulkkot-imoji/",
        "/ko/library/bunsu-giho/",
        "/ko/library/chekeu-giho/",
        "/ko/library/christmas-giho/",
        "/ko/library/dal-giho/",
        "/ko/library/dongmul-imoji/",
        "/ko/library/gamseong-giho/",
        "/ko/library/gangaji-imotikon/",
        "/ko/library/goyangi-ascii-art/",
        "/ko/library/goyangi-imotikon/",
        "/ko/library/gubunseon-imotikon/",
        "/ko/library/gukgi-imoji/",
        "/ko/library/gyeonggo-giho/",
        "/ko/library/haegol-imoji/",
        "/ko/library/hateu-giho/",
        "/ko/library/hwapye-giho/",
        "/ko/library/imeil-giho/",
        "/ko/library/imoji-johap/",
        "/ko/library/jeom-giho/",
        "/ko/library/jollin-imotikon/",
        "/ko/library/kawaii-gwiyeoun-gihou/",
        "/ko/library/nalssi-giho/",
        "/ko/library/nickname-giho/",
        "/ko/library/poong-imotikon/",
        "/ko/library/ppoppo-imotikon/",
        "/ko/library/ribon-teuksu-munja/",
        "/ko/library/roblox-giho/",
        "/ko/library/sarang-imotikon/",
        "/ko/library/seongbyeol-giho/",
        "/ko/library/seulpeun-imotikon/",
        "/ko/library/sigye-giho/",
        "/ko/library/sinnan-imotikon/",
        "/ko/library/suhak-giho/",
        "/ko/library/tokki-imotikon/",
        "/ko/library/ttabong-imotikon/",
        "/ko/library/uneun-imotikon/",
        "/ko/library/unneun-imotikon/",
        "/ko/library/y2k-giho/",
        "/ko/library/yeppeun-teduri/",
        "/ko/pilgichae-byeonhwan/",
        "/ko/symbol/chekeu-pyosi-giho/",
        "/ko/symbol/do-giho/",
        "/ko/symbol/eondeoba-giho/",
        "/ko/symbol/geokkuro-mureumpyo-giho/",
        "/ko/symbol/gophagi-giho/",
        "/ko/symbol/maljurimpyo-giho/",
        "/ko/symbol/nanugi-giho/",
        "/ko/symbol/omega-giho/",
        "/ko/symbol/won-giho/",
        "/ko/tiktok-font/",
        "/library/aesthetic-symbols/",
        "/library/discord-symbols/",
        "/library/heart-ascii-art/",
        "/library/instagram-symbols/",
        "/library/islamic-symbols/",
        "/library/ml-name-symbols/",
        "/library/music-symbols/",
        "/library/pride-lgbtq-symbols/",
        "/library/vertical-line-symbols/",
        "/library/vrchat-symbols/",
        "/library/y2k-symbols/",
        "/linkedin/",
        "/pt/fonte-gotica/",
        "/pt/gerador-de-nomes/",
        "/pt/letras-aesthetic/",
        "/pt/letras-diferentes/",
        "/pt/library/simbolos-discord/",
        "/pt/library/simbolos-roblox/",
        "/pt/symbol/simbolo-de-aspas/",
        "/pt/symbol/simbolo-de-diametro/",
        "/pt/symbol/sinal-de-diferente/",
        "/pt/symbol/sinal-de-mais-menos/",
        "/pt/symbol/sinal-de-multiplicacao/",
        "/pt/usecase/fontes-para-bio/",
        "/pt/usecase/nick-ff/",
        "/pt/usecase/nomes-para-mobile-legends/",
        "/roblox/",
        "/ru/generator-nikov/",
        "/ru/library/geometricheskie-simvoly/",
        "/ru/library/grecheskiy-alfavit/",
        "/ru/library/islamskie-simvoly/",
        "/ru/library/kot-iz-simvolov/",
        "/ru/library/markery-spiska/",
        "/ru/library/serdechko-iz-simvolov/",
        "/ru/library/simvol-galochki/",
        "/ru/library/simvoly-discord/",
        "/ru/library/simvoly-roblox/",
        "/ru/library/simvoly-telegram/",
        "/ru/library/skobki-simvoly/",
        "/ru/shrift-dlya-telegram/",
        "/ru/shrift-dlya-tiktok/",
        "/ru/symbol/dlinnoe-tire/",
        "/ru/symbol/kavychki/",
        "/ru/symbol/nizhnee-podcherkivanie/",
        "/ru/symbol/znak-belorusskogo-rublya/",
        "/ru/zhirnyy-shrift/",
        "/symbol/dirham-sign/",
        "/symbol/omani-rial-sign/",
        "/usecase/clan-tag-generator/",
        "/usecase/clash-of-clans-name-generator/",
        "/usecase/mobile-legends-name-generator/",
        "/usecase/repeat-text/"
      ]
    },
    locales: ["en", "ko", "id", "es", "ru", "pt"],
    pageTypes: ["home", "library", "symbol", "tool", "usecase", "category", "guide", "answers", "events", "updates"],
    browsers: { exclude: ["in_app"] },
    mechanisms: {
      order: ["push", "install", "install_ios", "install_mac", "follow", "bookmark"],
      enabled: { push: false, install: true, install_ios: true, install_mac: true, follow: false, bookmark: true }
    },
    cooldowns: { ignoredDays: 3, dismissDays: 14, maxDismissals: 3, neverDays: 180 },
    trigger: { actions: ["copy", "save", "share", "download"], ignoreCopyMethods: ["manual", "svg"], delayMs: 2200, minDwellMs: 8000 },
    toolbar: { enabled: false, minVisitDays: 2 },
    pwa: { enabled: true, manifestDir: "/manifests/" },
    push: { enabled: false, vapidPublicKey: "", endpoint: "/api/push", topics: ["updates"] }
  };

  function isPlainObject(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  // Objects merge key by key; arrays and plain values replace. The three
  // prototype keys are skipped so a test object can never reach Object.
  function merge(target, src) {
    Object.keys(src).forEach(function (k) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") return;
      const v = src[k];
      if (isPlainObject(v) && isPlainObject(target[k])) merge(target[k], v);
      else if (Array.isArray(v)) target[k] = v.slice();
      else target[k] = v;
    });
    return target;
  }

  let test = null;
  try {
    test = isPlainObject(window.__UTG_RETURN_TEST__) ? window.__UTG_RETURN_TEST__ : null;
  } catch (e) {
    test = null;
  }
  if (test) {
    if (isPlainObject(test.config)) merge(CONFIG, test.config);
    UTG.returnTest = {
      now: typeof test.now === "string" && /^\d{4}-\d{2}-\d{2}$/.test(test.now) ? test.now : null,
      arm: typeof test.arm === "string" ? test.arm : null
    };
  }

  UTG.returnConfig = CONFIG;
  if (CONFIG.enabled !== true) return;

  // The same normalisation as normalizePath() in return-core.js (the test
  // asserts the two agree): no query or hash, no index.html, one trailing
  // slash.
  function normalizePath(p) {
    let s = typeof p === "string" ? p : "";
    s = s.split("#")[0].split("?")[0];
    if (s.charAt(0) !== "/") s = "/" + s;
    s = s.replace(/\/{2,}/g, "/").replace(/\/index\.html?$/i, "/");
    if (s.charAt(s.length - 1) !== "/") s += "/";
    return s;
  }

  let path = "/";
  try {
    path = normalizePath(window.location.pathname);
  } catch (e) {
    path = "/";
  }
  const paths = CONFIG.pilot && Array.isArray(CONFIG.pilot.paths) ? CONFIG.pilot.paths : [];
  const inPilot = paths.indexOf(path) !== -1;

  function parsed(raw) {
    try {
      const o = typeof raw === "string" ? JSON.parse(raw) : null;
      return isPlainObject(o) ? o : null;
    } catch (e) {
      return null; // corrupt: as if absent
    }
  }

  // Something a row can come from: the stored record shows an activation
  // (a dated act key) or notifications on, or this tab's session record
  // says the visit was already counted as a return (via).
  function canMeasure(rawState, rawSession) {
    const st = parsed(rawState);
    const act = st && isPlainObject(st.act) ? st.act : {};
    const activated = Object.keys(act).some(function (k) { return typeof act[k] === "string"; });
    const pushOn = !!st && isPlainObject(st.push) && st.push.on === true;
    const sess = parsed(rawSession);
    const counted = !!sess && typeof sess.via === "string" && sess.via !== "";
    return activated || pushOn || counted;
  }

  // Storage refused (a SecurityError on the getter, or no storage at all)
  // means no state, no offers and no rows, so nothing more is loaded.
  let storageOK = false;
  let hasState = false;
  try {
    const ls = window.localStorage;
    const ss = window.sessionStorage;
    if (ls && ss) {
      const rawState = ls.getItem(STATE_KEY);
      const rawSession = ss.getItem(SESSION_KEY);
      storageOK = true;
      hasState = canMeasure(rawState, rawSession);
    }
  } catch (e) {
    storageOK = false;
    hasState = false;
  }

  let standalone = false;
  try {
    standalone = !!(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  } catch (e) {
    standalone = false;
  }
  try {
    if (window.navigator && window.navigator.standalone === true) standalone = true;
  } catch (e) { /* not iOS */ }

  // A notification click needs no case of its own: it is a push return only
  // for a visitor whose record shows push turned on (return-core.js
  // attributeVisit), and that record already counts above.
  let mode = null;
  if (storageOK) {
    if (inPilot) mode = "full";
    else if (CONFIG.measureReturns && (hasState || standalone)) mode = "measure";
  }
  UTG.returnMode = mode;
  UTG.returnGate = { path: path, inPilot: inPilot, hasState: hasState, standalone: standalone, mode: mode };
  if (!mode || UTG.returnCore || UTG.returnCoreRequested) return;

  UTG.returnCoreRequested = true;
  try {
    const s = document.createElement("script");
    s.src = CORE_SRC;
    s.async = true;
    document.head.appendChild(s);
  } catch (e) {
    UTG.returnCoreRequested = false;
  }
})();
