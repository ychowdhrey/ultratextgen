/* =====================================================================
   return-ui.js: the card of "Return to UTG", the module that offers a
   visitor one way back to the site (install it, add it to the Home Screen
   or the Dock, bookmark the page; notifications and follow are built and
   held).

   return-core.js decides and records; this file only draws. Core loads it
   once it has chosen an offer, asks hasStrings() which cards this language
   can show, then calls mount() once. Every button calls a method of
   UltraTextGen.returnCore, which writes the analytics row and the stored
   state. Nothing in this file writes either, and nothing here reads the
   visitor's text. The one address it reads is the path in core's snapshot,
   to leave the page itself out of the toolbar's links.

   UltraTextGen.returnUI
     hasStrings(mechanism, code)   true when the table below holds every
                                   string that card needs in language
                                   `code` (the language of the path locale,
                                   "zh" for /zh-tw/). There is no English
                                   fallback: no strings, no card.
     mount(placement, mechanism, ctx)
                                   placement "inline" | "post_success" |
                                   "toolbar"; ctx is core's snapshot.
                                   Returns a handle, or null when the page
                                   has no safe place for the card.
     unmountAll(), unmount()       remove the card. Records nothing.

   Placements
     inline        in the page flow: after the section that holds the
                   results grid, else after the first symbol section still
                   below the fold, else just before the footer. Never inside
                   the results grid, the saved grid, a symbol row, a CTA
                   card, the footer or an ad container, never beside an ad,
                   and only where the spot is below the viewport when the
                   card goes in, so nothing on screen moves.
     post_success  a fixed sheet, centred, 24px above the bottom anchor ad,
                   or, on a narrow screen that shows one, 8px under
                   whatever is pinned at the top of the screen: the site
                   header as far as it is on screen, then a style-tab bar
                   or section nav (PINNED_TOP) while it is stuck there.
                   Hidden while it touches any ad, while core says the page
                   is busy (printing, a dialog, typing on a phone), while it
                   cannot fit on screen whole, while a control the visitor
                   reached with the keyboard, or any focused text field, is
                   under it, and while any part of the generator's own
                   controls (its text box, "Apply style to" and the style
                   tabs) is in the band it occupies, unless focus is
                   inside the sheet (from the keyboard, or a tap or click on
                   one of its controls). Steps the visitor opened count at
                   the sheet's closed height. While it shows, <html> carries
                   its height and its place, so the page keeps focus, its
                   last lines and the copy toasts clear of it (return.css).
                   After 20 s on screen with no answer it hides itself;
                   hover, focus, opened steps, keyboard navigation and a
                   pending answer pause that clock. Its buttons ignore
                   presses for half a second after it appears or moves.
                   Escape closes it from anywhere but a text field. On a
                   phone the iPhone steps open from one "Show me how" line.
     toolbar       held (off in experiment 1): the inline card under a
                   "Welcome back" line of followed collections and recent
                   pages. With nothing to list it is the inline card.

   The stylesheet is js/return/return.css, added to <head> on the first
   mount. Nothing is shown before it has loaded.

   Strings live in UI_STRINGS. English is written here. Every other entry
   is copied from locales/<lang>.json (ui.returnCta) by
   scripts/sync-explorer-strings.js, which also fails CI when the two
   drift: never edit a non-English entry by hand. A locale without
   ui.returnCta has no entry, so no card.
   ===================================================================== */
(function () {
  "use strict";

  const UTG = (window.UltraTextGen = window.UltraTextGen || {});
  if (UTG.returnUI && typeof UTG.returnUI.mount === "function") return;

  /* @return-strings:begin */
  // The strings each card needs. hasStrings() is true only when all of
  // them are non-empty in the language; iosPushNote and the three toolbar
  // strings are extras, shown when present. macTitle and macStep are
  // English only: the Dock step quotes Safari's own menu, which is quoted
  // only where its exact wording is known. A quoted Safari label keeps its
  // words together with no-break spaces (\u00a0), so it never splits
  // across two lines.
  const MECH_KEYS = {
    install: ["installTitle", "installBody", "installButton", "installed", "notNow", "close"],
    install_ios: ["iosTitle", "iosSteps", "iosMenuNote", "iosShowSteps", "shareIcon", "addIcon", "moreIcon", "done", "thanks", "notNow", "close"],
    install_mac: ["macTitle", "macStep", "done", "thanks", "notNow", "close"],
    bookmark: ["bookmarkTitle", "bookmarkBody", "copyLink", "linkCopied", "bookmarkDone", "thanks", "notNow", "close"],
    push: ["pushTitle", "pushBody", "pushButton", "pushOn", "pushOff", "pushError", "pushOffError", "notNow", "close"],
    follow: ["followTitle", "followBodyPush", "followBodyList", "followButton", "following", "unfollow", "notNow", "close"]
  };

  const UI_STRINGS = {
    en: {
      installTitle: "Add UltraTextGen to your apps",
      installBody: "It gets its own icon and opens like an app. Same site, no account.",
      installButton: "Install",
      installed: "Installed",
      iosTitle: "Add UltraTextGen to your Home Screen",
      iosSteps: "Tap {share} Share, then {add} Add\u00a0to\u00a0Home\u00a0Screen.",
      iosMenuNote: "No Share button? Tap {more} first.",
      iosShowSteps: "Show me how",
      iosPushNote: "Then open it from your Home Screen to turn on notifications.",
      shareIcon: "Share",
      addIcon: "Add to Home Screen",
      moreIcon: "three dots",
      macTitle: "Add UltraTextGen to your Dock",
      macStep: "In Safari's menu bar, choose File, then Add\u00a0to\u00a0Dock.",
      bookmarkTitle: "Save this page for next time",
      bookmarkBody: "Press {shortcut} to bookmark it.",
      copyLink: "Copy page link",
      linkCopied: "Link copied",
      bookmarkDone: "I saved it",
      pushTitle: "Hear about new styles and symbols",
      pushBody: "Occasional updates when new styles or symbols are added. Turn off any time.",
      pushButton: "Turn on",
      pushOn: "Notifications on",
      pushOff: "Turn off",
      pushError: "Couldn't turn on notifications. Try again later.",
      pushOffError: "Couldn't turn off notifications. Try again later.",
      followTitle: "Follow {name}",
      followBodyPush: "Get a notification when this collection gets new symbols.",
      followBodyList: "We'll keep it in this browser's list for your next visit.",
      followButton: "Follow",
      following: "Following",
      unfollow: "Unfollow",
      toolbarTitle: "Welcome back",
      toolbarFollowing: "Following",
      toolbarRecent: "Recent",
      done: "Done",
      thanks: "Thanks",
      notNow: "Not now",
      close: "Close"
    },
    es: {
      installTitle: "Añade UltraTextGen a tus apps",
      installBody: "Tiene su propio icono y se abre como una app. Mismo sitio, sin cuenta.",
      installButton: "Instalar",
      installed: "App instalada",
      iosTitle: "Añade UltraTextGen a tu pantalla de inicio",
      iosSteps: "Toca {share} y luego {add}.",
      iosMenuNote: "¿No lo ves? Toca {more} primero.",
      iosPushNote: "Después ábrela desde tu pantalla de inicio para activar las notificaciones.",
      shareIcon: "cuadro con flecha hacia arriba",
      addIcon: "cuadro con un signo más",
      moreIcon: "tres puntos",
      bookmarkTitle: "Guarda esta página para la próxima vez",
      bookmarkBody: "Pulsa {shortcut} para guardarla en marcadores.",
      copyLink: "Copiar enlace de página",
      linkCopied: "Enlace copiado",
      bookmarkDone: "Ya la guardé",
      pushTitle: "Entérate de los nuevos estilos y símbolos",
      pushBody: "Avisos ocasionales cuando añadimos estilos o símbolos nuevos. Desactívalos cuando quieras.",
      pushButton: "Activar",
      pushOn: "Notificaciones activadas",
      pushOff: "Desactivar",
      pushError: "No se pudieron activar las notificaciones. Inténtalo más tarde.",
      followTitle: "Sigue {name}",
      followBodyPush: "Recibe un aviso cuando esta colección tenga símbolos nuevos.",
      followBodyList: "Guardamos esta colección en la lista de este navegador para tu próxima visita.",
      followButton: "Seguir",
      following: "Siguiendo",
      unfollow: "Dejar de seguir",
      toolbarTitle: "Hola de nuevo",
      toolbarFollowing: "Siguiendo",
      toolbarRecent: "Recientes",
      done: "Listo",
      thanks: "Gracias",
      notNow: "Ahora no",
      close: "Cerrar",
      iosShowSteps: "Muéstrame cómo",
      pushOffError: "No se pudieron desactivar las notificaciones. Inténtalo más tarde."
    },
    id: {
      installTitle: "Tambahkan UltraTextGen ke aplikasimu",
      installBody: "Punya ikon sendiri dan terbuka seperti aplikasi. Situs yang sama, tanpa daftar.",
      installButton: "Instal",
      installed: "Terinstal",
      iosTitle: "Tambahkan UltraTextGen ke layar utama",
      iosSteps: "Ketuk {share}, lalu {add}.",
      iosMenuNote: "Tidak kelihatan? Ketuk {more} dulu.",
      iosPushNote: "Lalu buka dari layar utama untuk menyalakan notifikasi.",
      shareIcon: "kotak dengan panah ke atas",
      addIcon: "kotak dengan tanda tambah",
      moreIcon: "tiga titik",
      bookmarkTitle: "Simpan halaman ini untuk nanti",
      bookmarkBody: "Tekan {shortcut} untuk menyimpannya sebagai bookmark.",
      copyLink: "Salin tautan halaman",
      linkCopied: "Tautan disalin",
      bookmarkDone: "Sudah kusimpan",
      pushTitle: "Dapatkan kabar gaya dan simbol baru",
      pushBody: "Sesekali kami kabari saat ada gaya atau simbol baru. Bisa dimatikan kapan saja.",
      pushButton: "Nyalakan",
      pushOn: "Notifikasi aktif",
      pushOff: "Matikan",
      pushError: "Notifikasi gagal dinyalakan. Coba lagi nanti.",
      followTitle: "Ikuti {name}",
      followBodyPush: "Dapat notifikasi saat koleksi ini punya simbol baru.",
      followBodyList: "Kami simpan di daftar browser ini untuk kunjunganmu berikutnya.",
      followButton: "Ikuti",
      following: "Mengikuti",
      unfollow: "Berhenti mengikuti",
      toolbarTitle: "Selamat datang kembali",
      toolbarFollowing: "Diikuti",
      toolbarRecent: "Terakhir dibuka",
      done: "Selesai",
      thanks: "Terima kasih",
      notNow: "Nanti saja",
      close: "Tutup",
      iosShowSteps: "Tunjukkan caranya",
      pushOffError: "Notifikasi gagal dimatikan. Coba lagi nanti."
    },
    ko: {
      installTitle: "UltraTextGen을 앱 목록에 추가하세요",
      installBody: "전용 아이콘이 생기고 앱처럼 열립니다. 같은 사이트이며 계정은 필요 없습니다.",
      installButton: "설치",
      installed: "설치됨",
      iosTitle: "UltraTextGen을 홈 화면에 추가하세요",
      iosSteps: "{share} 버튼을 누른 뒤 {add} 아이콘을 누르세요.",
      iosMenuNote: "버튼이 보이지 않으면 {more} 버튼을 먼저 누르세요.",
      iosPushNote: "그다음 홈 화면에서 열어 알림을 켜세요.",
      shareIcon: "위쪽 화살표가 있는 사각형",
      addIcon: "더하기 기호가 있는 사각형",
      moreIcon: "점 세 개",
      bookmarkTitle: "다음에 볼 수 있게 이 페이지를 저장하세요",
      bookmarkBody: "{shortcut} 키를 누르면 북마크에 추가됩니다.",
      copyLink: "페이지 링크 복사",
      linkCopied: "링크 복사됨",
      bookmarkDone: "이미 저장해 두었습니다",
      pushTitle: "새 스타일과 기호 소식 받기",
      pushBody: "새 스타일이나 기호가 추가되면 가끔 알려 드립니다. 언제든 끌 수 있습니다.",
      pushButton: "켜기",
      pushOn: "알림 켜짐",
      pushOff: "끄기",
      pushError: "알림을 켜지 못했습니다. 나중에 다시 시도하세요.",
      followTitle: "{name} 팔로우",
      followBodyPush: "이 모음에 새 기호가 추가되면 알림을 받습니다.",
      followBodyList: "다음 방문을 위해 이 브라우저의 목록에 저장해 둡니다.",
      followButton: "팔로우",
      following: "팔로우 중",
      unfollow: "팔로우 취소",
      toolbarTitle: "다시 오신 것을 환영합니다",
      toolbarFollowing: "팔로우 중",
      toolbarRecent: "최근 본 페이지",
      done: "완료",
      thanks: "감사합니다",
      notNow: "나중에",
      close: "닫기",
      iosShowSteps: "방법 보기",
      pushOffError: "알림을 끄지 못했습니다. 나중에 다시 시도하세요."
    },
    pt: {
      installTitle: "Adicione o UltraTextGen aos seus apps",
      installBody: "Ele ganha um ícone próprio e abre como um app. Mesmo site, sem cadastro.",
      installButton: "Instalar",
      installed: "App instalado",
      iosTitle: "Adicione o UltraTextGen à tela inicial",
      iosSteps: "Toque em {share} e depois em {add}.",
      iosMenuNote: "Não está vendo? Toque em {more} antes.",
      iosPushNote: "Depois abra pela tela inicial para ativar as notificações.",
      shareIcon: "quadrado com seta para cima",
      addIcon: "quadrado com sinal de mais",
      moreIcon: "três pontos",
      bookmarkTitle: "Salve esta página para a próxima vez",
      bookmarkBody: "Aperte {shortcut} para salvar nos favoritos.",
      copyLink: "Copiar link da página",
      linkCopied: "Link copiado",
      bookmarkDone: "Já salvei",
      pushTitle: "Fique sabendo de estilos e símbolos novos",
      pushBody: "Avisos de vez em quando sobre estilos e símbolos novos. Desative quando quiser.",
      pushButton: "Ativar",
      pushOn: "Notificações ativadas",
      pushOff: "Desativar",
      pushError: "Não deu para ativar as notificações. Tente de novo mais tarde.",
      followTitle: "Siga {name}",
      followBodyPush: "Receba um aviso quando esta coleção ganhar símbolos novos.",
      followBodyList: "A gente guarda na lista deste navegador para a sua próxima visita.",
      followButton: "Seguir",
      following: "Seguindo",
      unfollow: "Deixar de seguir",
      toolbarTitle: "Que bom ver você de novo",
      toolbarFollowing: "Seguindo",
      toolbarRecent: "Recentes",
      done: "Pronto",
      thanks: "Obrigado",
      notNow: "Agora não",
      close: "Fechar",
      iosShowSteps: "Mostrar como",
      pushOffError: "Não deu para desativar as notificações. Tente de novo mais tarde."
    },
    ru: {
      installTitle: "Добавьте UltraTextGen в свои приложения",
      installBody: "Свой значок, открывается как приложение. Тот же сайт, без регистрации.",
      installButton: "Установить",
      installed: "Установлено",
      iosTitle: "Добавьте UltraTextGen на главный экран",
      iosSteps: "Нажмите {share}, затем {add}.",
      iosMenuNote: "Не видите кнопку? Сначала нажмите {more}.",
      iosPushNote: "Затем откройте его с главного экрана, чтобы включить уведомления.",
      shareIcon: "квадрат со стрелкой вверх",
      addIcon: "квадрат с плюсом",
      moreIcon: "три точки",
      bookmarkTitle: "Сохраните эту страницу на потом",
      bookmarkBody: "Нажмите {shortcut}, чтобы добавить её в закладки.",
      copyLink: "Копировать URL страницы",
      linkCopied: "Ссылка скопирована",
      bookmarkDone: "У меня уже в закладках",
      pushTitle: "Узнавайте о новых стилях и символах",
      pushBody: "Изредка сообщаем, когда появляются новые стили или символы. Отключить можно в любой момент.",
      pushButton: "Включить",
      pushOn: "Уведомления включены",
      pushOff: "Выключить",
      pushError: "Не удалось включить уведомления. Попробуйте позже.",
      followTitle: "Следите за «{name}»",
      followBodyPush: "Получайте уведомление, когда в подборке появляются новые символы.",
      followBodyList: "Мы сохраним эту подборку в списке этого браузера к вашему следующему визиту.",
      followButton: "Следить",
      following: "Вы следите",
      unfollow: "Не следить",
      toolbarTitle: "С возвращением",
      toolbarFollowing: "Вы следите",
      toolbarRecent: "Недавние",
      done: "Готово",
      thanks: "Спасибо",
      notNow: "Не сейчас",
      close: "Закрыть",
      iosShowSteps: "Как это сделать",
      pushOffError: "Не удалось выключить уведомления. Попробуйте позже."
    }
  };
  /* @return-strings:end */

  const W = window;
  const D = document;
  const CSS_HREF = "/js/return/return.css";
  const CSS_ID = "utg-return-css";
  const ROOT_ID = "utg-return";
  const TITLE_ID = "utg-return-title";
  const LIVE_ID = "utg-return-live";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const PLACEMENTS = ["inline", "post_success", "toolbar"];
  const SHEET_MS = 20000; // on screen and unanswered for this long: the sheet hides itself
  const CONFIRM_MS = 2000; // "Thanks", "Installed", "Link copied": then the card closes
  const ERROR_MS = 4000; // an error line stays at least this long
  const NARROW_PX = 700; // below this width a displayed anchor ad sends the sheet to the top
  const LINKS_MAX = 3; // followed collections and recent pages on the toolbar, each
  const SETTLE_MS = 500; // a sheet that has just appeared or moved ignores presses this long
  const SWAP_MS = 400; // a button that has just taken another's place ignores presses this long
  const SHEET_GAP_PX = 48; // what return.css's max-height keeps clear above and below the sheet
  // The site's phone layout (COMPACT_HEADER_QUERY in header.js): there the
  // sheet opens the iPhone steps from one "Show me how" line.
  const PHONE_QUERY = "(max-width: 640px), (max-height: 500px)";
  const SHEET_BOTTOM = "utg-return-sheet-bottom"; // on <html> while the sheet shows at the bottom
  const SHEET_TOP = "utg-return-sheet-top"; // on <html> while it shows under the header
  const SHEET_H = "--utg-return-h"; // on <html> while it shows: its height
  const SHEET_Y = "--utg-return-top"; // where the top sheet starts: on it, and on <html> while it shows there
  const TOP_GAP_PX = 8; // the top sheet starts this far under whatever of the header is on screen
  // The generator's own controls (its text box, "Apply style to" and the
  // style tabs): the sheet never sits over any part of one.
  const CONTROL_BAND = "#mainInput, #scopeControl, #categoryTabs";
  // What a pilot page pins to the top of the screen besides the site
  // header: the bar that holds the style tabs and a section nav. While one
  // is stuck there, the top sheet starts below it (startBelow). The list is
  // checked against the stylesheets in returnStrings.test.js.
  const PINNED_TOP = ".category-section, .cursive-section-nav";
  // A symbol page's "browse the full set" line, which continues the
  // section above it: an in-flow card goes after it, never between.
  const COLLECTION_LINK = "p.symbol-collection-link";
  // Keys that move through a page. While one of them was the last input
  // (typing in a field aside), the sheet's clock waits.
  const NAV_KEYS = ["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", "Enter", " ", "Spacebar"];
  // An in-flow card never goes inside these.
  const NO_GO = "#resultsGrid, #savedGrid, .flag-rows, .cta-card, footer, ins.adsbygoogle, div.google-auto-placed";
  // An element that is an ad, or holds one and no text.
  const AD_NODE = 'ins.adsbygoogle, div.google-auto-placed, iframe[id^="aswift_"], iframe[id^="google_ads_iframe"], ' +
    ".ad-rail-right, [data-anchor-status]";
  const NOT_RENDERED = ["SCRIPT", "STYLE", "LINK", "META", "TEMPLATE", "NOSCRIPT"];
  // What stays on a line with a drawn control or a shortcut (see fill): the
  // word or punctuation right after it, and, when only a full stop or
  // similar follows it, the word before it (or the last character, where no
  // space comes first). Words are capped, so a run is never wider than the
  // card.
  const GLUE_AFTER = /^(?:\s+\S{1,16}|\S{1,3})/u;
  const GLUE_BEFORE = /(?:\S{1,16}\s+|\S)$/u;
  const GLUE_END = /^\S{0,3}\s*$/u;
  const TITLE_KEY = {
    install: "installTitle",
    install_ios: "iosTitle",
    install_mac: "macTitle",
    bookmark: "bookmarkTitle",
    push: "pushTitle",
    follow: "followTitle"
  };
  const CARD_ICON = { install: "install", install_ios: "phone", install_mac: "dock", bookmark: "star", push: "bell", follow: "follow" };
  // Line drawings on a 24-unit grid, stroked in currentColor.
  const ICONS = {
    install: ["M12 4v10", "M7.5 9.5L12 14l4.5-4.5", "M4.5 15.5v2a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2"],
    phone: ["M8.5 2.75h7a2 2 0 0 1 2 2v14.5a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V4.75a2 2 0 0 1 2-2z", "M12 8v6", "M9 11h6", "M11 18.25h2"],
    dock: ["M4.5 4h15A1.5 1.5 0 0 1 21 5.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4z", "M8 12.5h8", "M12 16v4", "M8.5 20h7"],
    star: ["M12 2.5L14.35 8.76L21.04 9.06L15.8 13.24L17.58 19.69L12 16L6.42 19.69L8.2 13.24L2.96 9.06L9.65 8.76Z"],
    bell: ["M12 3.5a5 5 0 0 0-5 5v3.2l-1.8 3.3a.6.6 0 0 0 .5.9h12.6a.6.6 0 0 0 .5-.9L17 11.7V8.5a5 5 0 0 0-5-5z", "M10 19a2 2 0 0 0 4 0"],
    follow: ["M4 6.5h11", "M4 12h11", "M4 17.5h7", "M18 14.5v6", "M15 17.5h6"],
    share: ["M12 3.5v11", "M8.5 7L12 3.5L15.5 7", "M9 10H7a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 7 20h10a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 17 10h-2"],
    add: ["M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z", "M12 8.5v7", "M8.5 12h7"],
    check: ["M5 12.5l4.5 4.5L19 7.5"],
    info: ["M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 0 0 0-17z", "M12 11v5", "M12 7.75v.5"],
    close: ["M6.5 6.5l11 11", "M17.5 6.5l-11 11"]
  };
  const own = Object.prototype.hasOwnProperty;

  let current = null; // the one card on this page
  let cssPromise = null;

  // ── strings ───────────────────────────────────────────────────────────

  function tableFor(code) {
    const c = typeof code === "string" ? code.toLowerCase() : "";
    return own.call(UI_STRINGS, c) ? UI_STRINGS[c] : null;
  }

  function filled(table, key) {
    return !!table && own.call(table, key) && typeof table[key] === "string" && table[key].trim() !== "";
  }

  function hasStrings(mechanism, code) {
    try {
      if (typeof mechanism !== "string" || !own.call(MECH_KEYS, mechanism)) return false;
      const t = tableFor(code);
      if (!t) return false;
      return MECH_KEYS[mechanism].every(function (k) { return filled(t, k); });
    } catch (e) {
      return false;
    }
  }

  function isText(v) {
    return typeof v === "string" && v.trim() !== "";
  }

  // ── small DOM helpers ─────────────────────────────────────────────────

  function make(tag, cls, text) {
    const n = D.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function focusQuietly(el) {
    try {
      el.focus({ preventScroll: true });
    } catch (e) { /* not focusable */ }
  }

  function call(obj, name) {
    try {
      const fn = obj ? obj[name] : null;
      return typeof fn === "function" ? fn.apply(obj, Array.prototype.slice.call(arguments, 2)) : undefined;
    } catch (e) {
      return undefined;
    }
  }

  function frame(fn) {
    return typeof W.requestAnimationFrame === "function" ? W.requestAnimationFrame(fn) : W.setTimeout(fn, 16);
  }

  function cancelFrame(id) {
    if (typeof W.cancelAnimationFrame === "function") W.cancelAnimationFrame(id);
    else W.clearTimeout(id);
  }

  function icon(name) {
    const svg = D.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    if (name === "more") {
      // The page menu button: three dots.
      svg.setAttribute("fill", "currentColor");
      [6, 12, 18].forEach(function (x) {
        const dot = D.createElementNS(SVG_NS, "circle");
        dot.setAttribute("cx", String(x));
        dot.setAttribute("cy", "12");
        dot.setAttribute("r", "1.9");
        svg.appendChild(dot);
      });
      return svg;
    }
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    (ICONS[name] || []).forEach(function (d) {
      const p = D.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    });
    return svg;
  }

  // A string with {placeholder} parts. parts[name](rest) builds each part,
  // where rest is the text that follows it; an unknown part renders as
  // nothing. Text always goes in as text nodes. A part named in glue is set
  // in one unbroken run with the word or punctuation after it, and with the
  // word before it when it ends the sentence: a drawn control never ends a
  // line apart from what follows it, or sits alone on the last line.
  function fill(node, template, parts, glue) {
    const re = /\{([a-zA-Z]+)\}/g;
    const pieces = [];
    let last = 0;
    let m;
    while ((m = re.exec(template)) !== null) {
      if (m.index > last) pieces.push(template.slice(last, m.index));
      const build = parts && own.call(parts, m[1]) ? parts[m[1]] : null;
      const part = typeof build === "function" ? build(template.slice(re.lastIndex)) : null;
      if (part) pieces.push({ part: part, glue: Array.isArray(glue) && glue.indexOf(m[1]) !== -1 });
      last = re.lastIndex;
    }
    if (last < template.length) pieces.push(template.slice(last));
    pieces.forEach(function (p, i) {
      if (typeof p === "string" || !p.glue) return;
      const run = make("span", "utg-return-run");
      const before = pieces[i - 1];
      const after = pieces[i + 1];
      const ends = i === pieces.length - 1 || (i === pieces.length - 2 && typeof after === "string" && GLUE_END.test(after));
      const tail = ends && typeof before === "string" ? before.match(GLUE_BEFORE) : null;
      if (tail) {
        pieces[i - 1] = before.slice(0, before.length - tail[0].length);
        run.appendChild(D.createTextNode(tail[0]));
      }
      run.appendChild(p.part);
      const lead = typeof after === "string" ? after.match(GLUE_AFTER) : null;
      if (lead) {
        pieces[i + 1] = after.slice(lead[0].length);
        run.appendChild(D.createTextNode(lead[0]));
      }
      pieces[i] = { part: run, glue: false };
    });
    pieces.forEach(function (p) {
      if (typeof p !== "string") node.appendChild(p.part);
      else if (p) node.appendChild(D.createTextNode(p));
    });
    return node;
  }

  // An iOS control drawn inline. Where the words right after it already
  // name it (English: "Tap [icon] Share"), the drawing is decoration;
  // elsewhere it carries a description for screen readers, since only the
  // English strings name Apple's controls.
  function glyph(name, label, rest) {
    const g = make("span", "utg-return-glyph");
    g.appendChild(icon(name));
    // Any run of spaces reads as one, so a label the string joins with
    // no-break spaces still counts as named.
    const words = function (s) { return String(s || "").replace(/\s+/g, " ").trim().toLowerCase(); };
    const named = words(rest).indexOf(words(label)) === 0;
    if (named) {
      g.setAttribute("aria-hidden", "true");
    } else {
      g.setAttribute("role", "img");
      g.setAttribute("aria-label", label);
    }
    return g;
  }

  // "Ctrl + D" as <kbd><kbd>Ctrl</kbd> + <kbd>D</kbd></kbd>, left to right
  // on every page.
  function keys(text) {
    const outer = make("kbd", "utg-return-kbd");
    outer.setAttribute("dir", "ltr");
    String(text).split(/\s*\+\s*/).filter(Boolean).forEach(function (k, i) {
      if (i) outer.appendChild(D.createTextNode(" + "));
      outer.appendChild(make("kbd", "", k));
    });
    return outer;
  }

  function on(card, target, type, fn, opts) {
    const handler = function (e) {
      try {
        fn(e);
      } catch (err) { /* the page keeps working */ }
    };
    target.addEventListener(type, handler, opts);
    card.offs.push(function () { target.removeEventListener(type, handler, opts); });
  }

  function later(card, fn, ms) {
    card.timeouts.push(W.setTimeout(function () {
      if (!card.closed) fn();
    }, ms));
  }

  function liveRegion() {
    let live = D.getElementById(LIVE_ID);
    if (!live && D.body) {
      live = make("div", "utg-return-live sr-only");
      live.id = LIVE_ID;
      live.setAttribute("role", "status");
      live.setAttribute("aria-live", "polite");
      live.setAttribute("aria-atomic", "true");
      D.body.appendChild(live);
    }
    return live;
  }

  // Emptied first, so the same words said twice are said twice.
  function announce(text) {
    const live = liveRegion();
    if (!live || !isText(text)) return;
    live.textContent = "";
    W.setTimeout(function () { live.textContent = text; }, 60);
  }

  function dirOf(ctx) {
    if (ctx.dir === "rtl" || ctx.dir === "ltr") return ctx.dir;
    try {
      return String(D.documentElement.getAttribute("dir") || "").toLowerCase() === "rtl" ? "rtl" : "ltr";
    } catch (e) {
      return "ltr";
    }
  }

  function cssPx(name) {
    try {
      return parseFloat(W.getComputedStyle(D.documentElement).getPropertyValue(name)) || 0;
    } catch (e) {
      return 0;
    }
  }

  function anchorHeight() {
    return cssPx("--utg-anchor-h");
  }

  // How far down the screen the full site header still reaches, 0 once it
  // has scrolled away. On a phone it scrolls with the page and nothing
  // publishes it (--utg-header-h counts only the bar that slides in), so
  // at the top of the page it is measured.
  function headerInView() {
    try {
      const h = D.querySelector("header.header");
      const b = h ? h.getBoundingClientRect().bottom : 0;
      return b > 0 ? Math.ceil(b) : 0;
    } catch (e) {
      return 0;
    }
  }

  // The header's height when it shows. The phone header (one 48px row,
  // published only while it slides in) counts while it is away too, so a
  // measure taken against it does not change as it comes and goes; the
  // full header counts as far as it is still in view.
  function headerShown() {
    let h = cssPx("--utg-header-h");
    try {
      const mini = D.querySelector(".header-mini");
      if (mini) h = Math.max(h, mini.offsetHeight || 0);
    } catch (e) { /* the published height alone */ }
    return Math.max(h, headerInView());
  }

  // Where the top sheet starts: 8px under whatever of the header is on
  // screen now, the bar while it shows or the full header still in view.
  function topAt() {
    return Math.max(cssPx("--utg-header-h"), headerInView()) + TOP_GAP_PX;
  }

  function matchesQuery(q) {
    try {
      return typeof W.matchMedia === "function" && W.matchMedia(q).matches;
    } catch (e) {
      return false;
    }
  }

  // A field that keeps its keys: typing there is not navigation, and
  // Escape there is the field's.
  function isTextField(el) {
    try {
      if (!el || el.nodeType !== 1) return false;
      return ["INPUT", "TEXTAREA", "SELECT"].indexOf(el.tagName) !== -1 || el.isContentEditable === true;
    } catch (e) {
      return false;
    }
  }

  // Focus the visitor moved with the keyboard, and any focused text
  // field: engines match :focus-visible on a text field however focus got
  // there (a tap, a click, or the page's own autofocus), and the field
  // being typed in must stay in view all the same. A tapped or clicked
  // button or link never counts. An engine without :focus-visible answers
  // no.
  function keyboardFocused(el) {
    try {
      return !!el && el.matches(":focus-visible");
    } catch (e) {
      return false;
    }
  }

  function onScreen(el) {
    try {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 &&
        r.top < (W.innerHeight || 0) && r.left < (W.innerWidth || 0);
    } catch (e) {
      return false;
    }
  }

  // ── where an in-flow card may go ──────────────────────────────────────

  function rendered(el) {
    return NOT_RENDERED.indexOf(el.tagName) === -1 && el.id !== ROOT_ID && el.id !== LIVE_ID;
  }

  function nextShown(el) {
    let n = el.nextElementSibling;
    while (n && !rendered(n)) n = n.nextElementSibling;
    return n;
  }

  function prevShown(el) {
    let n = el.previousElementSibling;
    while (n && !rendered(n)) n = n.previousElementSibling;
    return n;
  }

  function isAd(el) {
    if (!el || el.nodeType !== 1) return false;
    try {
      if (el.matches(AD_NODE)) return true;
      return !!el.querySelector(AD_NODE) && String(el.textContent || "").trim() === "";
    } catch (e) {
      return true;
    }
  }

  function after(anchor) {
    return { parent: anchor.parentElement, before: anchor.nextSibling, prev: anchor, next: nextShown(anchor), y: anchor.getBoundingClientRect().bottom };
  }

  function before(anchor) {
    return { parent: anchor.parentElement, before: anchor, prev: prevShown(anchor), next: anchor, y: anchor.getBoundingClientRect().top };
  }

  function candidates() {
    const out = [];
    const grid = D.getElementById("resultsGrid");
    if (grid) {
      const section = grid.closest("section");
      out.push(after(section && !section.closest("footer") ? section : grid));
    }
    const sections = D.querySelectorAll("section.mood-explainers");
    for (let i = 0; i < sections.length; i++) {
      const next = nextShown(sections[i]);
      out.push(after(next && next.matches(COLLECTION_LINK) ? next : sections[i]));
    }
    const footer = D.querySelector("footer.footer");
    if (footer) out.push(before(footer));
    return out;
  }

  // Below the viewport (nothing on screen moves), outside every no-go
  // container, and with no ad on either side.
  function qualifies(spot) {
    if (!spot || !spot.parent || spot.parent.nodeType !== 1) return false;
    if (spot.parent.closest(NO_GO)) return false;
    const fold = W.innerHeight || D.documentElement.clientHeight || 0;
    if (!(spot.y >= fold)) return false;
    return !isAd(spot.prev) && !isAd(spot.next);
  }

  function findSpot() {
    const list = candidates();
    for (let i = 0; i < list.length; i++) if (qualifies(list[i])) return list[i];
    return null;
  }

  // ── the stylesheet ────────────────────────────────────────────────────

  function loadCss() {
    if (cssPromise) return cssPromise;
    cssPromise = new Promise(function (resolve, reject) {
      const have = D.getElementById(CSS_ID);
      if (have && have.sheet) {
        resolve(true);
        return;
      }
      const link = have || D.createElement("link");
      link.addEventListener("load", function () { resolve(true); });
      link.addEventListener("error", function () {
        if (link.parentNode) link.parentNode.removeChild(link);
        reject(new Error("stylesheet not loaded"));
      });
      if (!have) {
        link.id = CSS_ID;
        link.rel = "stylesheet";
        link.href = CSS_HREF;
        (D.head || D.documentElement).appendChild(link);
      }
    });
    cssPromise.catch(function () { cssPromise = null; });
    return cssPromise;
  }

  // ── the card ──────────────────────────────────────────────────────────

  function newCard(placement, mech, ctx, core, table) {
    return {
      placement: placement,
      mech: mech,
      ctx: ctx,
      core: core,
      t: table,
      root: null,
      label: null,
      body: null,
      status: null,
      actions: null,
      schedule: null,
      inserted: false,
      closed: false,
      shown: false,
      answered: false,
      pending: false,
      visible: false,
      hover: false,
      focusIn: false,
      keyNav: false, // the last input moved through the page by keyboard
      reading: false, // the visitor opened the steps
      keyed: false, // the last input inside the card was a key press
      holdUntil: 0, // presses before this time are ignored (see hold)
      edge: null, // where the sheet's anchored edge was last seen on screen
      atTop: false,
      at: "", // where the top sheet starts, as set on it (see placeAt)
      pinned: null, // what PINNED_TOP finds on the page (see startSheet)
      fitH: 0, // the closed sheet's height, measured by fits()
      place: null, // what <html> carries for the sheet (see publish)
      placeH: "",
      placeY: "",
      px: null, // the pointer's last position, to tell a real move from none
      py: null,
      more: null, // the steps' <details>, when the sheet opens them from a line
      remaining: SHEET_MS,
      timer: 0,
      timerAt: 0,
      raf: 0,
      lastOutside: null,
      offs: [],
      timeouts: []
    };
  }

  // A press that lands just after its target appeared under the pointer
  // was aimed at what was there before: the page, under a sheet that has
  // just slid in or moved (SETTLE_MS), or the button that a new one has
  // just replaced, as Unfollow replaces Follow (SWAP_MS). Judged by time,
  // since a tap's click count is unreliable on iOS. Keyboard presses arrive
  // as clicks too, so they are held the same way.
  function hold(card, ms) {
    card.holdUntil = Math.max(card.holdUntil, Date.now() + ms);
  }

  function held(card) {
    return Date.now() < card.holdUntil;
  }

  // Whether a click on one of the card's controls counts. A click with no
  // count came from the keyboard or assistive technology.
  function pressed(card, e) {
    if (card.closed || held(card)) return false;
    if (e && e.detail === 0) card.keyed = true;
    return true;
  }

  function btn(card, label, kind, onPress) {
    const b = make("button", "utg-return-btn utg-return-btn--" + kind, label);
    b.type = "button";
    b.addEventListener("click", function (e) {
      if (b.getAttribute("aria-disabled") === "true" || !pressed(card, e)) return;
      try {
        onPress(b);
      } catch (err) { /* the card stays as it is */ }
    });
    return b;
  }

  // A held Enter or Space repeats, and by then the button under it may be
  // another one (Follow and Unfollow swap in place): only the first press
  // counts. Nothing else is ever cancelled; the bookmark key goes through.
  function swallowRepeat(e) {
    if (e.repeat === true && (e.key === "Enter" || e.key === " " || e.key === "Spacebar")) e.preventDefault();
  }

  // A key pressed inside the card: the last input there was a key press
  // (so closing the sheet hands focus back), and a held Enter or Space
  // counts once.
  function keyInCard(card, e) {
    card.keyed = true;
    swallowRepeat(e);
  }

  function toolbarLinks(card) {
    const t = card.t;
    const ctx = card.ctx;
    if (!filled(t, "toolbarTitle") || !filled(t, "toolbarFollowing") || !filled(t, "toolbarRecent")) return null;
    const here = typeof ctx.path === "string" ? ctx.path : "";
    const sitePath = function (h) {
      return typeof h === "string" && h.length <= 300 && /^\/(?!\/)[^\s?#\\]*$/.test(h);
    };
    // One set across both lists, followed first: a page the visitor follows
    // is listed once, under Following, and not again under Recent.
    const taken = new Set();
    const pick = function (list, hrefOf, labelOf) {
      const out = [];
      (Array.isArray(list) ? list : []).forEach(function (x) {
        if (out.length >= LINKS_MAX || !x || typeof x !== "object") return;
        const href = hrefOf(x);
        const label = labelOf(x);
        if (!sitePath(href) || href === here || !isText(label) || taken.has(href)) return;
        taken.add(href);
        out.push({ href: href, label: label.trim() });
      });
      return out;
    };
    const followed = pick(ctx.followed, function (f) { return f.href; }, function (f) { return f.label; });
    const recent = pick(ctx.recent, function (r) { return r.p; }, function (r) { return r.n; });
    return followed.length || recent.length ? { followed: followed, recent: recent } : null;
  }

  function welcome(card, links) {
    const t = card.t;
    const box = make("div", "utg-return-welcome");
    const h = make("h2", "utg-return-title", t.toolbarTitle);
    h.id = TITLE_ID;
    box.appendChild(h);
    const group = function (id, label, items) {
      if (!items.length) return;
      const row = make("div", "utg-return-links");
      const name = make("span", "utg-return-links-label", label);
      name.id = id;
      row.appendChild(name);
      const ul = make("ul", "");
      ul.setAttribute("aria-labelledby", id);
      items.forEach(function (it) {
        const li = make("li", "");
        const a = make("a", "", it.label);
        a.setAttribute("href", it.href);
        li.appendChild(a);
        ul.appendChild(li);
      });
      row.appendChild(ul);
      box.appendChild(row);
    };
    group("utg-return-following", t.toolbarFollowing, links.followed);
    group("utg-return-recent", t.toolbarRecent, links.recent);
    return box;
  }

  // The iPhone steps behind one "Show me how" line: a native disclosure,
  // keyboard operable as it stands. A press on it in the sheet's first half
  // second is held like any other.
  function disclosure(card) {
    const more = make("details", "utg-return-more");
    const line = make("summary", "", card.t.iosShowSteps);
    more.appendChild(line);
    card.body.appendChild(more);
    on(card, line, "click", function (e) {
      if (held(card)) e.preventDefault();
    });
    card.more = more;
    return more;
  }

  function writeBody(card) {
    const t = card.t;
    const ctx = card.ctx;
    const body = card.body;
    const para = function (cls, host) {
      const p = make("p", cls);
      (host || body).appendChild(p);
      return p;
    };
    if (card.mech === "install") {
      para("").textContent = t.installBody;
    } else if (card.mech === "install_ios") {
      // On a phone the sheet opens with its title and one line that opens
      // the steps: with them shown it covered about a quarter of the
      // screen. The in-flow card shows the steps as they are.
      const box = card.placement === "post_success" && matchesQuery(PHONE_QUERY) ? disclosure(card) : body;
      fill(para("utg-return-steps utg-return-glyphs", box), t.iosSteps, {
        share: function (rest) { return glyph("share", t.shareIcon, rest); },
        add: function (rest) { return glyph("add", t.addIcon, rest); }
      }, ["share", "add"]);
      fill(para("utg-return-note utg-return-glyphs", box), t.iosMenuNote, {
        more: function (rest) { return glyph("more", t.moreIcon, rest); }
      }, ["more"]);
      // Only when notifications are on offer at all (held in experiment 1).
      if (ctx.pushEnabled === true && filled(t, "iosPushNote")) para("utg-return-note", box).textContent = t.iosPushNote;
    } else if (card.mech === "install_mac") {
      para("").textContent = t.macStep;
    } else if (card.mech === "bookmark") {
      fill(para(""), t.bookmarkBody, { shortcut: function () { return keys(ctx.shortcut); } }, ["shortcut"]);
    } else if (card.mech === "push") {
      para("").textContent = t.pushBody;
    } else if (card.mech === "follow") {
      para("").textContent = ctx.followBody === "push" ? t.followBodyPush : t.followBodyList;
    }
  }

  // The offer's buttons. "Not now" only until the visitor has answered.
  function writeActions(card) {
    const t = card.t;
    const box = card.actions;
    clear(box);
    box.hidden = false;
    const add = function (label, kind, fn) { box.appendChild(btn(card, label, kind, fn)); };
    if (card.mech === "install") {
      add(t.installButton, "primary", function (b) { install(card, b); });
    } else if (card.mech === "install_ios" || card.mech === "install_mac") {
      add(t.done, "primary", function () { selfReport(card); });
    } else if (card.mech === "bookmark") {
      add(t.copyLink, "primary", function (b) { copyLink(card, b); });
      add(t.bookmarkDone, "secondary", function () { selfReport(card); });
    } else if (card.mech === "push") {
      add(t.pushButton, "primary", function (b) { pushOn(card, b); });
    } else if (card.mech === "follow") {
      add(t.followButton, "primary", function (b) { follow(card, b, true); });
    }
    if (!card.answered) add(t.notNow, "quiet", function () { dismiss(card); });
  }

  function build(card) {
    const t = card.t;
    const sheet = card.placement === "post_success";
    const links = card.placement === "toolbar" ? toolbarLinks(card) : null;
    const root = make(sheet ? "div" : "section", "utg-return utg-return--" + (sheet ? "sheet" : links ? "toolbar" : "inline"));
    root.id = ROOT_ID;
    root.setAttribute("role", "region");
    root.setAttribute("aria-labelledby", TITLE_ID);
    root.setAttribute("dir", dirOf(card.ctx));
    root.setAttribute("data-mechanism", card.mech);
    card.root = root;
    if (links) root.appendChild(welcome(card, links));

    const inner = make("div", "utg-return-inner");
    const badge = make("span", "utg-return-icon");
    badge.appendChild(icon(CARD_ICON[card.mech]));
    inner.appendChild(badge);
    const main = make("div", "utg-return-main");
    // On the toolbar the heading is "Welcome back"; the offer's title is a
    // lead line under it.
    const heading = make(links ? "p" : "h2", links ? "utg-return-lead" : "utg-return-title");
    if (!links) heading.id = TITLE_ID;
    fill(heading, t[TITLE_KEY[card.mech]], { name: function () { return D.createTextNode(card.ctx.title.trim()); } });
    main.appendChild(heading);
    card.label = root.querySelector("#" + TITLE_ID) || heading;
    card.body = make("div", "utg-return-body");
    writeBody(card);
    main.appendChild(card.body);
    card.status = make("p", "utg-return-status");
    card.status.setAttribute("tabindex", "-1");
    card.status.hidden = true;
    main.appendChild(card.status);
    card.actions = make("div", "utg-return-actions");
    main.appendChild(card.actions);
    writeActions(card);
    inner.appendChild(main);
    root.appendChild(inner);

    const x = make("button", "utg-return-close");
    x.type = "button";
    x.setAttribute("aria-label", t.close);
    x.appendChild(icon("close"));
    x.addEventListener("click", function (e) {
      if (pressed(card, e)) dismiss(card);
    });
    root.appendChild(x);
  }

  // ── what the visitor did ──────────────────────────────────────────────

  // The offer row goes in once, when the card is first on screen (or when
  // it is answered, whichever comes first).
  function seen(card) {
    if (card.shown || card.closed) return;
    card.shown = true;
    call(card.core, "offerShown", card.placement);
    if (card.placement === "post_success") announce(card.label ? card.label.textContent : "");
    if (card.mech === "bookmark") watchShortcut(card);
  }

  // The bookmark key, from the moment the card was first seen on this page
  // view for as long as it is mounted and not hidden, wherever the page is
  // scrolled: the browser bookmarks the page (never prevented), the card
  // says thanks. A press after scrolling away from a seen inline card counts
  // too, as activate(bookmark, shortcut).
  function watchShortcut(card) {
    on(card, D, "keydown", function (e) {
      if (card.closed || card.answered || card.root.hidden) return;
      if (call(card.core, "isBookmarkShortcut", e) !== true) return;
      call(card.core, "activate", "bookmark", "shortcut");
      thank(card);
    }, true);
  }

  function busy(card, b, yes) {
    card.pending = yes;
    if (b) {
      if (yes) b.setAttribute("aria-disabled", "true");
      else b.removeAttribute("aria-disabled");
    }
    syncTimer(card);
  }

  // Swap the offer for one line, and optionally new buttons, which take
  // the place of the one just pressed and so start held. The line is read
  // out once: where focus was in the card it moves to the line, which a
  // screen reader reads; otherwise the live region says it.
  function settle(card, text, iconName, buttons) {
    if (card.closed) return;
    let hadFocus = false;
    try {
      hadFocus = card.root.contains(D.activeElement);
    } catch (e) { hadFocus = false; }
    card.body.hidden = true;
    clear(card.actions);
    (buttons || []).forEach(function (b) { card.actions.appendChild(b); });
    card.actions.hidden = !(buttons && buttons.length);
    if (buttons && buttons.length) hold(card, SWAP_MS);
    clear(card.status);
    if (iconName) card.status.appendChild(icon(iconName));
    card.status.appendChild(make("span", "", text));
    card.status.hidden = false;
    if (hadFocus) focusQuietly(card.status);
    else announce(text);
    if (card.schedule) card.schedule();
  }

  function offerAgain(card) {
    card.status.hidden = true;
    card.body.hidden = false;
    writeActions(card);
    hold(card, SWAP_MS); // Follow is back where Unfollow was
    if (card.root.contains(D.activeElement) || D.activeElement === D.body) focusQuietly(card.actions.firstChild);
    if (card.schedule) card.schedule();
  }

  function thank(card) {
    card.answered = true;
    settle(card, card.t.thanks, "check");
    later(card, function () { closeCard(card); }, CONFIRM_MS);
  }

  function dismiss(card) {
    if (card.closed) return;
    seen(card);
    if (!card.answered) call(card.core, "dismiss", card.mech, "dismiss");
    closeCard(card);
  }

  function selfReport(card) {
    seen(card);
    call(card.core, "activate", card.mech, "self_report");
    thank(card);
  }

  function install(card, b) {
    seen(card);
    // Synchronously, inside the click: the browser's prompt needs it.
    const answer = call(card.core, "installPrompt");
    busy(card, b, true);
    Promise.resolve(answer).then(function (r) {
      busy(card, b, false);
      if (card.closed) return;
      if (r === "accepted") {
        card.answered = true;
        settle(card, card.t.installed, "check");
        later(card, function () { closeCard(card); }, CONFIRM_MS);
      } else {
        closeCard(card); // declined (core recorded it) or no prompt to show
      }
    }, function () {
      busy(card, b, false);
      closeCard(card);
    });
  }

  function copyLink(card, b) {
    seen(card);
    const done = call(card.core, "copyLink");
    busy(card, b, true);
    Promise.resolve(done).then(function (ok) {
      busy(card, b, false);
      if (card.closed || ok !== true) return; // confirmed only when the link is on the clipboard
      card.answered = true;
      settle(card, card.t.linkCopied, "check");
      later(card, function () { closeCard(card); }, CONFIRM_MS);
    }, function () {
      busy(card, b, false);
    });
  }

  function pushOn(card, b) {
    seen(card);
    // Synchronously, inside the click: the permission request needs it.
    const answer = call(card.core.push, "subscribe", { placement: card.placement });
    busy(card, b, true);
    Promise.resolve(answer).then(function (r) {
      busy(card, b, false);
      if (card.closed) return;
      const res = r && typeof r === "object" ? r : { ok: false, reason: "error" };
      card.answered = true;
      if (res.ok === true) {
        settle(card, card.t.pushOn, "check", [btn(card, card.t.pushOff, "secondary", function (off) { pushOff(card, off); })]);
      } else if (res.reason === "denied" || res.reason === "dismissed") {
        closeCard(card); // the browser's answer; core recorded it
      } else {
        settle(card, card.t.pushError, "info");
        later(card, function () { closeCard(card); }, ERROR_MS);
      }
    }, function () {
      busy(card, b, false);
      closeCard(card);
    });
  }

  // "Turn off". The card closes only once core answers { ok: true }. Any
  // other answer means notifications still arrive, so the card says the
  // switch did not work and keeps its Turn off control.
  function pushOff(card, b) {
    const done = call(card.core.push, "unsubscribe");
    busy(card, b, true);
    const failed = function () {
      if (card.closed) return;
      settle(card, card.t.pushOffError, "info", [btn(card, card.t.pushOff, "secondary", function (off) { pushOff(card, off); })]);
    };
    Promise.resolve(done).then(function (r) {
      busy(card, b, false);
      if (card.closed) return;
      if (r && typeof r === "object" && r.ok === true) closeCard(card);
      else failed();
    }, function () {
      busy(card, b, false);
      failed();
    });
  }

  function follow(card, b, yes) {
    seen(card);
    const done = call(card.core, "follow", yes);
    busy(card, b, true);
    Promise.resolve(done).then(function (r) {
      busy(card, b, false);
      if (card.closed) return;
      if (yes && r === true) {
        card.answered = true;
        settle(card, card.t.following, "check", [btn(card, card.t.unfollow, "secondary", function (u) { follow(card, u, false); })]);
      } else if (!yes && r === false) {
        offerAgain(card);
      }
    }, function () {
      busy(card, b, false);
    });
  }

  // ── closing ───────────────────────────────────────────────────────────

  function stopTimer(card) {
    if (!card.timer) return;
    W.clearTimeout(card.timer);
    card.timer = 0;
    card.remaining = Math.max(0, card.remaining - (Date.now() - card.timerAt));
  }

  function closeCard(card) {
    if (!card || card.closed) return;
    card.closed = true;
    stopTimer(card);
    card.timeouts.forEach(function (id) { W.clearTimeout(id); });
    card.timeouts = [];
    if (card.raf) cancelFrame(card.raf);
    card.raf = 0;
    card.offs.forEach(function (off) {
      try {
        off();
      } catch (e) { /* already gone */ }
    });
    card.offs = [];
    publish(card, null, 0);
    const root = card.root;
    let hadFocus = false;
    try {
      hadFocus = !!root && root.contains(D.activeElement);
    } catch (e) { hadFocus = false; }
    if (root && root.parentNode) root.parentNode.removeChild(root);
    // Only the sheet hands focus back, and only after an answer given from
    // the keyboard: to the control focused before the visitor entered it,
    // when that is still on the page and on screen. An in-flow card, or a
    // close by pointer, leaves focus where the browser puts it, which keeps
    // the place the next Tab starts from.
    const back = card.lastOutside;
    if (hadFocus && card.keyed && card.placement === "post_success" && back && back.isConnected &&
      back !== D.body && onScreen(back)) focusQuietly(back);
    if (current === card) current = null;
  }

  // ── the sheet: ad guard and time on screen ────────────────────────────

  function syncTimer(card) {
    if (card.placement !== "post_success") return;
    const run = !card.closed && card.visible && !card.hover && !card.focusIn && !card.pending && !card.keyNav && !card.reading;
    if (run && !card.timer) {
      card.timerAt = Date.now();
      card.timer = W.setTimeout(function () {
        card.timer = 0;
        card.remaining = 0;
        if (card.closed) return;
        if (!card.answered) call(card.core, "ignored", card.mech);
        closeCard(card);
      }, Math.max(0, card.remaining));
    } else if (!run && card.timer) {
      stopTimer(card);
    }
  }

  // While the sheet shows, <html> carries its height (--utg-return-h) and
  // one class for its place, bottom or top, and at the top where it starts
  // (--utg-return-top). return.css uses them to keep keyboard focus, the
  // page's last lines and the copy toasts clear of it. Written only when
  // they change, and taken away whenever the sheet hides or closes, so
  // they never compete with html.utg-image-selecting.
  function publish(card, place, height, at) {
    const h = place ? Math.ceil(height) + "px" : "";
    const y = place === "top" ? Math.ceil(at || 0) + "px" : "";
    try {
      const html = D.documentElement;
      if (card.placeH !== h) {
        if (h) html.style.setProperty(SHEET_H, h);
        else html.style.removeProperty(SHEET_H);
        card.placeH = h;
      }
      if (card.placeY !== y) {
        if (y) html.style.setProperty(SHEET_Y, y);
        else html.style.removeProperty(SHEET_Y);
        card.placeY = y;
      }
      if (card.place !== place) {
        html.classList.toggle(SHEET_BOTTOM, place === "bottom");
        html.classList.toggle(SHEET_TOP, place === "top");
        card.place = place;
      }
    } catch (e) { /* the page keeps working */ }
  }

  // Whether the whole sheet fits on screen with the header shown: the
  // tighter case, so the answer does not flip as the phone header slides in
  // and out, and below the full header while that is still in view. Under
  // the header it is judged from where the sheet starts (at, see
  // startBelow), which is lower while a style-tab bar is stuck there. One
  // that does not fit would show its buttons cut off. Steps the visitor
  // opened may scroll inside it, so the fit is judged closed.
  function fits(card, root, at) {
    const open = !!(card.more && card.more.open);
    const need = open && card.fitH > 0 ? card.fitH : root.scrollHeight + (root.offsetHeight - root.clientHeight);
    if (!open) card.fitH = need;
    return need <= (W.innerHeight || 0) - SHEET_GAP_PX - anchorHeight() - Math.max(headerShown(), (at || 0) - TOP_GAP_PX);
  }

  // Where the top sheet starts, set on the sheet itself (return.css reads
  // it for the offset and the height cap); nothing at the bottom. Written
  // only when it changes, and true when it did. A change inside the sheet
  // wakes no observer.
  function placeAt(card, at) {
    const v = at > 0 ? Math.ceil(at) + "px" : "";
    if (card.at === v) return false;
    card.at = v;
    if (v) card.root.style.setProperty(SHEET_Y, v);
    else card.root.style.removeProperty(SHEET_Y);
    return true;
  }

  // The box of an element pinned to the screen now: fixed, or sticky and
  // stuck at its offset (its top within 1px of its computed top). One in its
  // place in the flow, scrolling with the page, or not rendered, gives null.
  function stuck(el) {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return null;
    const cs = W.getComputedStyle(el);
    if (cs.position === "fixed") return r;
    const t = parseFloat(cs.top);
    return cs.position === "sticky" && isFinite(t) && Math.abs(r.top - t) <= 1 ? r : null;
  }

  // Where the top sheet starts: from `at` (8px under the header), moved to
  // 8px under each PINNED_TOP element that is stuck where a sheet `h` tall
  // would be, in document order, in one pass. Content scrolling with the
  // page never moves it, so the sheet never follows the page as it scrolls.
  function startBelow(card, at, h) {
    let start = at;
    const list = card.pinned || [];
    for (let i = 0; i < list.length; i++) {
      const p = stuck(list[i]);
      if (p && p.top < start + h && p.bottom > start - TOP_GAP_PX) start = Math.max(start, p.bottom + TOP_GAP_PX);
    }
    return start;
  }

  // The sheet's height as the guard judges what it covers: closed while the
  // visitor has the steps open, as fits() judges the room, so opening them
  // never sends the sheet away.
  function closedHeight(card, r) {
    return card.more && card.more.open && card.fitH > 0 ? Math.min(r.height, card.fitH) : r.height;
  }

  // The band the sheet occupies as laid out: from its anchored edge
  // (edgeOf), so the slide-in's transform never moves it.
  function bandOf(r, edge, top) {
    return { left: r.left, right: r.right, top: top ? edge : edge - r.height, bottom: top ? edge + r.height : edge };
  }

  // Any part of the generator's own controls (CONTROL_BAND), rendered, in
  // that band: the sheet steps aside until they leave it.
  function controlUnder(band) {
    const list = D.querySelectorAll(CONTROL_BAND);
    for (let i = 0; i < list.length; i++) {
      const c = list[i].getBoundingClientRect();
      if (c.width > 0 && c.height > 0 && c.left < band.right && c.right > band.left && c.top < band.bottom && c.bottom > band.top) return true;
    }
    return false;
  }

  // The sheet's anchored edge as laid out, from its computed offset rather
  // than the box on screen: the slide-in's transform is the sheet
  // arriving, not moving, and must not hold its buttons a second time.
  function edgeOf(root, top, r) {
    try {
      const cs = W.getComputedStyle(root);
      const laid = top ? parseFloat(cs.top) : (W.innerHeight || 0) - parseFloat(cs.bottom);
      if (isFinite(laid)) return laid;
    } catch (e) { /* the box on screen will do */ }
    return top ? r.top : r.bottom;
  }

  // A control the visitor reached with the keyboard, or any focused text
  // field (see keyboardFocused), outside the sheet, that the sheet would
  // cover even in part (WCAG 2.4.11, however focus got there): the sheet
  // steps aside until focus moves on. A tapped or clicked button or link
  // never counts.
  function focusUnder(root, r) {
    const a = D.activeElement;
    if (!a || a === D.body || a === D.documentElement || root.contains(a) || !keyboardFocused(a)) return false;
    const f = a.getBoundingClientRect();
    return f.width > 0 && f.height > 0 && f.left < r.right && f.right > r.left && f.top < r.bottom && f.bottom > r.top;
  }

  // The one place that decides whether the sheet shows. Under the header
  // it first moves to start below whatever of the header is on screen,
  // then below a PINNED_TOP element stuck where it would be. Then it is
  // hidden while any ad rect touches it, the page is busy, it cannot fit,
  // keyboard focus is under it, or one of the generator's own controls is
  // in its band, unless focus is inside the sheet, from the keyboard or a
  // tap or click on one of its controls (a scroll by wheel never drops
  // it). Steps the visitor opened count at the closed height. Measured
  // where it would be: unhidden, read, hidden again before the next paint.
  // Any answer from core other than a plain false hides it.
  // Coming into view, or its anchored edge moving (an anchor ad arriving,
  // the header scrolling or sliding in, a style-tab bar sticking), holds
  // its buttons.
  function guard(card) {
    if (card.closed || !card.root || !card.root.isConnected) return;
    const root = card.root;
    const top = (W.innerWidth || 0) < NARROW_PX && anchorHeight() > 0;
    if (root.classList.contains("utg-return--top") !== top) root.classList.toggle("utg-return--top", top);
    if (root.hidden) root.hidden = false;
    let hide = true;
    let r = null;
    let edge = 0;
    let at = 0;
    try {
      r = root.getBoundingClientRect();
      if (top) at = startBelow(card, topAt(), closedHeight(card, r));
      if (placeAt(card, at)) r = root.getBoundingClientRect(); // moved: read it where it is now
      edge = edgeOf(root, top, r);
      hide = call(card.core, "isSuppressed") !== false ||
        call(card.core, "overlapsAd", { left: r.left, top: r.top, right: r.right, bottom: r.bottom }) !== false ||
        !fits(card, root, at) || focusUnder(root, r) ||
        (!root.contains(D.activeElement) && controlUnder(bandOf({ left: r.left, right: r.right, height: closedHeight(card, r) }, edge, top)));
    } catch (e) {
      hide = true;
    }
    if (hide) {
      root.hidden = true;
      card.edge = null;
    } else {
      if (card.edge === null || card.atTop !== top || Math.abs(edge - card.edge) > 1) hold(card, SETTLE_MS);
      card.edge = edge;
      card.atTop = top;
    }
    card.visible = !hide;
    publish(card, hide ? null : top ? "top" : "bottom", r ? r.height : 0, at);
    if (!hide) seen(card);
    syncTimer(card);
  }

  // Pointer input after keyboard navigation starts the sheet's clock
  // again: a press, or a move of more than 2px (a pointer resting in place
  // does not count).
  function pointed(card, e, press) {
    const x = e.clientX;
    const y = e.clientY;
    const moved = card.px !== null && (Math.abs(x - card.px) > 2 || Math.abs(y - card.py) > 2);
    card.px = x;
    card.py = y;
    if ((press || moved) && card.keyNav) {
      card.keyNav = false;
      syncTimer(card);
    }
  }

  function startSheet(card) {
    const root = card.root;
    card.schedule = function () {
      if (card.closed || card.raf) return;
      card.raf = frame(function () {
        card.raf = 0;
        guard(card);
      });
    };
    // What PINNED_TOP finds: looked up now, and again when the window is
    // resized, rather than on every pass of the guard.
    const pins = function () {
      try {
        card.pinned = D.querySelectorAll(PINNED_TOP);
      } catch (e) {
        card.pinned = null;
      }
    };
    pins();
    on(card, W, "scroll", card.schedule, { passive: true });
    on(card, W, "resize", function () {
      pins();
      card.schedule();
    });
    on(card, D, "visibilitychange", card.schedule);
    on(card, D, "focusout", card.schedule);
    // A press or a keystroke in a box that already has focus moves no
    // focus, yet can make the page busy (on a phone, the autofocused box
    // the visitor now types in: core's isSuppressed): look again at once.
    on(card, D, "pointerdown", card.schedule, true);
    on(card, D, "input", card.schedule, true);
    on(card, root, "pointerenter", function () {
      card.hover = true;
      syncTimer(card);
    });
    on(card, root, "pointerleave", function () {
      card.hover = false;
      syncTimer(card);
    });
    on(card, root, "focusin", function () {
      card.focusIn = true;
      syncTimer(card);
    });
    on(card, root, "focusout", function (e) {
      card.focusIn = !!(e.relatedTarget && root.contains(e.relatedTarget));
      syncTimer(card);
    });
    // Escape closes the sheet from anywhere while it shows, as the same
    // dismissal its close button records, unless the key belongs to
    // something else: a press the page has already handled, an input method
    // composing text, or a text field.
    on(card, D, "keydown", function (e) {
      if (e.key !== "Escape" && e.key !== "Esc") return;
      if (!card.visible || e.defaultPrevented || e.isComposing || e.keyCode === 229 || isTextField(e.target) || held(card)) return;
      dismiss(card);
    });
    // The clock waits while the visitor moves through the page by keyboard
    // and has not reached the sheet, which comes last in tab order. Typing
    // in a field is not moving through the page: only Tab out of one
    // counts. Focus already moved by keyboard when the sheet arrives (Copy
    // pressed with Enter) counts from the start.
    try {
      const a = D.activeElement;
      card.keyNav = !!a && a !== D.body && !isTextField(a) && keyboardFocused(a);
    } catch (e) {
      card.keyNav = false;
    }
    on(card, D, "keydown", function (e) {
      if (NAV_KEYS.indexOf(e.key) === -1 || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== "Tab" && isTextField(e.target)) return;
      if (!card.keyNav) {
        card.keyNav = true;
        syncTimer(card);
      }
    }, true);
    on(card, D, "pointerdown", function (e) { pointed(card, e, true); }, true);
    on(card, D, "pointermove", function (e) { pointed(card, e, false); }, { capture: true, passive: true });
    if (card.more) {
      // Steps the visitor opened are being read: the clock waits, and the
      // sheet's new height is published.
      on(card, card.more, "toggle", function () {
        card.reading = card.more.open === true;
        syncTimer(card);
        card.schedule();
      });
    }
    if (typeof W.MutationObserver === "function") {
      // Anything that can move an ad or change the page's state; changes
      // inside the card itself (and the live region) are left out.
      const mo = new W.MutationObserver(function (records) {
        for (let i = 0; i < records.length; i++) {
          const n = records[i].target;
          if (!root.contains(n) && !(n && n.id === LIVE_ID)) {
            card.schedule();
            return;
          }
        }
      });
      mo.observe(D.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-anchor-status", "style", "class", "hidden", "open"]
      });
      card.offs.push(function () { mo.disconnect(); });
    }
    guard(card);
  }

  // ── in-flow cards: seen when half of it is on screen ──────────────────

  function startInFlow(card) {
    const root = card.root;
    if (typeof W.IntersectionObserver === "function") {
      const io = new W.IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          const vh = W.innerHeight || 0;
          if (e.isIntersecting && (e.intersectionRatio >= 0.5 || (vh > 0 && e.intersectionRect.height >= vh / 2))) {
            io.disconnect();
            seen(card);
          }
        });
      }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
      io.observe(root);
      card.offs.push(function () { io.disconnect(); });
      return;
    }
    const check = function () {
      if (card.shown) return;
      const r = root.getBoundingClientRect();
      const vh = W.innerHeight || 0;
      const inView = Math.min(r.bottom, vh) - Math.max(r.top, 0);
      if (r.height > 0 && inView >= Math.min(r.height, vh) / 2) seen(card);
    };
    on(card, W, "scroll", check, { passive: true });
    on(card, W, "resize", check);
    check();
  }

  // ── mount ─────────────────────────────────────────────────────────────

  function mountCard(placement, mech, ctx) {
    if (PLACEMENTS.indexOf(placement) === -1 || typeof mech !== "string" || !own.call(MECH_KEYS, mech)) return null;
    if (!ctx || typeof ctx !== "object" || !D.body) return null;
    const code = ctx.stringsCode; // no language, no card: never English by default
    if (!isText(code) || !hasStrings(mech, code)) return null;
    const core = UTG.returnCore;
    if (!core || typeof core !== "object") return null;
    // Follow says what following does here: notifications that are already
    // on, or the toolbar's list. Anything else has no honest sentence.
    if (mech === "follow" && ((ctx.followBody !== "push" && ctx.followBody !== "list") || !isText(ctx.title))) return null;
    if (mech === "bookmark" && !isText(ctx.shortcut)) return null;
    const inFlow = placement !== "post_success";
    if (inFlow && !findSpot()) return null; // no safe place on this page

    closeCard(current); // one card per page: a new mount replaces the old, silently
    const card = newCard(placement, mech, ctx, core, tableFor(code));
    current = card;
    build(card);
    liveRegion();
    // Inside the card: whether the last input was a key press (where focus
    // goes when the sheet closes), and a held Enter or Space counts once.
    on(card, card.root, "keydown", function (e) { keyInCard(card, e); });
    on(card, card.root, "pointerdown", function () { card.keyed = false; });
    if (!inFlow) {
      // The sheet: the control focused before the visitor entered it, and
      // the guard's look at whether keyboard focus is now under it.
      try {
        const a = D.activeElement;
        if (a && a !== D.body && a !== D.documentElement) card.lastOutside = a;
      } catch (e) { /* none */ }
      on(card, D, "focusin", function (e) {
        const n = e.target;
        if (n && n.nodeType === 1 && !card.root.contains(n)) card.lastOutside = n;
        if (card.schedule) card.schedule();
      }, true);
    }

    loadCss().then(function () {
      if (card.closed || current !== card) return;
      if (inFlow) {
        const spot = findSpot(); // looked up again: the page may have moved on
        if (!spot) {
          closeCard(card);
          return;
        }
        spot.parent.insertBefore(card.root, spot.before);
        card.inserted = true;
        startInFlow(card);
      } else {
        card.root.hidden = true; // the guard shows it
        D.body.appendChild(card.root);
        card.inserted = true;
        startSheet(card);
      }
    }, function () {
      closeCard(card); // no stylesheet, no card
    });

    return {
      placement: placement,
      mechanism: mech,
      unmount: function () { closeCard(card); }
    };
  }

  function mount(placement, mechanism, ctx) {
    try {
      return mountCard(placement, mechanism, ctx);
    } catch (e) {
      if (current && !current.inserted) closeCard(current);
      return null;
    }
  }

  function unmountAll() {
    const had = !!current;
    closeCard(current);
    return had;
  }

  UTG.returnUI = {
    version: "2026-12-08",
    hasStrings: hasStrings,
    mount: mount,
    unmount: unmountAll,
    unmountAll: unmountAll
  };
})();
