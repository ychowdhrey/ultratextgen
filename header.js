(function () {
  "use strict";

  // GTM loads solely via the inline snippet each page ships in <head>;
  // this selector only locates the noscript iframe to position the header.
  const GTM_NOSCRIPT_SELECTOR = 'noscript iframe[src*="googletagmanager.com/ns.html"]';

  // Dedicated ad slot — injected once here so every page that loads
  // header.js gets it automatically, with no per-page markup to maintain.
  // Auto ads (Anchor, etc.) still runs from the loader script each page
  // already ships in <head>; this is the one remaining fixed, hand-placed unit.
  // A top-banner unit (slot 7584734719) used to live here too — removed
  // 2026-07-27 after a 7-day AdSense pull showed 3 impressions / SGD0.00
  // sitewide while permanently reserving 100-250px under the nav on every
  // pageview. Full earnings analysis recorded internally.
  const AD_CLIENT = "ca-pub-8242324164413945";

  const rightRailHTML = '<aside class="ad-slot ad-rail-right">' +
      '<ins class="adsbygoogle" style="display:inline-block;width:300px;height:600px" ' +
        'data-ad-client="' + AD_CLIENT + '" ' +
        'data-ad-slot="5968968934"></ins>' +
    '</aside>';

  // Locale-aware nav — Tier-1 locales only (real guide/library hubs + native
  // category/usecase pages to point at). Everyone else falls through to EN.
  // Where a locale has no hub page at all yet (category/usecase/answers/events
  // hubs exist in zero locales; printables only in 5/7), the label is still
  // translated but the href falls back to the English hub — same pattern
  // yaytext.com uses for its own untranslated pages (verified live 2026-07-20).
  // Fallbacks close out as each locale's hub pages get built.
  const NAV = {
    pt: {
      home: "/pt/",
      guide: { label: "Guias", href: "/pt/guide/" },
      answers: { label: "Respostas", href: "/pt/answers/" },
      category: { label: "Categorias", href: "/pt/category/" },
      usecase: { label: "Usos", href: "/pt/usecase/" },
      library: { label: "Biblioteca", href: "/pt/library/" },
      printables: { label: "Imprimíveis", href: "/pt/imprimiveis/" },
      events: { label: "Eventos", href: "/events/" },
      search: "Buscar estilos de fonte…",
      darkMode: "Alternar modo escuro"
    },
    fr: {
      home: "/fr/",
      guide: { label: "Guides", href: "/fr/guide/" },
      answers: { label: "Réponses", href: "/fr/answers/" },
      category: { label: "Catégories", href: "/fr/category/" },
      usecase: { label: "Usages", href: "/fr/usecase/" },
      library: { label: "Bibliothèque", href: "/fr/library/" },
      printables: { label: "Imprimables", href: "/fr/imprimables/" },
      events: { label: "Événements", href: "/events/" },
      search: "Rechercher un style d'écriture…",
      darkMode: "Basculer le mode sombre"
    },
    de: {
      home: "/de/",
      guide: { label: "Ratgeber", href: "/de/guide/" },
      answers: { label: "Antworten", href: "/answers/" },
      category: { label: "Kategorien", href: "/de/category/" },
      usecase: { label: "Anwendungen", href: "/de/usecase/" },
      library: { label: "Bibliothek", href: "/de/library/" },
      printables: { label: "Zum Ausdrucken", href: "/de/zum-ausdrucken/" },
      events: { label: "Anlässe", href: "/events/" },
      search: "Schriftstile suchen…",
      darkMode: "Dunkelmodus umschalten"
    },
    it: {
      home: "/it/",
      guide: { label: "Guide", href: "/it/guide/" },
      answers: { label: "Risposte", href: "/it/answers/" },
      category: { label: "Categorie", href: "/it/category/" },
      usecase: { label: "Usi", href: "/it/usecase/" },
      library: { label: "Libreria", href: "/it/library/" },
      printables: { label: "Da Stampare", href: "/it/da-stampare/" },
      events: { label: "Eventi", href: "/events/" },
      search: "Cerca stili di carattere…",
      darkMode: "Attiva/disattiva modalità scura"
    },
    tr: {
      home: "/tr/",
      guide: { label: "Rehberler", href: "/tr/guide/" },
      answers: { label: "Yanıtlar", href: "/tr/answers/" },
      category: { label: "Kategoriler", href: "/tr/category/" },
      usecase: { label: "Kullanımlar", href: "/tr/usecase/" },
      library: { label: "Kütüphane", href: "/tr/library/" },
      printables: { label: "Yazdırılabilir", href: "/tr/yazdirilabilir/" },
      events: { label: "Etkinlikler", href: "/events/" },
      search: "Yazı stili ara…",
      darkMode: "Karanlık modu değiştir"
    },
    es: {
      home: "/es/",
      guide: { label: "Guías", href: "/es/guide/" },
      answers: { label: "Respuestas", href: "/es/answers/" },
      category: { label: "Categorías", href: "/es/category/" },
      usecase: { label: "Usos", href: "/es/usecase/" },
      library: { label: "Biblioteca", href: "/es/library/" },
      printables: { label: "Imprimibles", href: "/es/imprimibles/" },
      events: { label: "Eventos", href: "/events/" },
      search: "Buscar estilos de fuente…",
      darkMode: "Alternar modo oscuro"
    },
    id: {
      home: "/id/",
      guide: { label: "Panduan", href: "/id/guide/" },
      answers: { label: "Jawaban", href: "/id/answers/" },
      category: { label: "Kategori", href: "/id/category/" },
      usecase: { label: "Kegunaan", href: "/id/usecase/" },
      library: { label: "Perpustakaan", href: "/id/library/" },
      printables: { label: "Cetak", href: "/id/printables/" },
      events: { label: "Acara", href: "/events/" },
      search: "Cari gaya font…",
      darkMode: "Alihkan mode gelap"
    },
    pl: {
      home: "/pl/",
      guide: { label: "Poradniki", href: "/pl/guide/" },
      answers: { label: "Odpowiedzi", href: "/pl/answers/" },
      category: { label: "Kategorie", href: "/pl/category/" },
      usecase: { label: "Zastosowania", href: "/pl/usecase/" },
      library: { label: "Biblioteka", href: "/pl/library/" },
      printables: { label: "Do druku", href: "/pl/do-druku/" },
      events: { label: "Wydarzenia", href: "/events/" },
      search: "Szukaj stylów czcionek…",
      darkMode: "Przełącz tryb ciemny"
    },
    ar: {
      home: "/ar/",
      guide: { label: "الأدلة", href: "/ar/guide/" },
      answers: { label: "الإجابات", href: "/ar/answers/" },
      category: { label: "الفئات", href: "/category/" },
      usecase: { label: "الاستخدامات", href: "/ar/usecase/" },
      library: { label: "المكتبة", href: "/ar/library/" },
      printables: { label: "للطباعة", href: "/printables/" },
      events: { label: "المناسبات", href: "/events/" },
      search: "ابحث عن أنماط الخطوط…",
      darkMode: "تبديل الوضع الليلي"
    },
    bs: {
      home: "/bs/",
      guide: { label: "Vodiči", href: "/bs/guide/" },
      answers: { label: "Odgovori", href: "/answers/" },
      category: { label: "Kategorije", href: "/category/" },
      usecase: { label: "Upotrebe", href: "/usecase/" },
      library: { label: "Biblioteka", href: "/library/" },
      printables: { label: "Za štampanje", href: "/printables/" },
      events: { label: "Događaji", href: "/events/" },
      search: "Pretraži stilove fonta…",
      darkMode: "Prebaci tamni način rada"
    },
    cs: {
      home: "/cs/",
      guide: { label: "Návody", href: "/cs/guide/" },
      answers: { label: "Odpovědi", href: "/answers/" },
      category: { label: "Kategorie", href: "/category/" },
      usecase: { label: "Použití", href: "/usecase/" },
      library: { label: "Knihovna", href: "/cs/library/" },
      printables: { label: "K tisku", href: "/printables/" },
      events: { label: "Události", href: "/events/" },
      search: "Hledat styly písma…",
      darkMode: "Přepnout tmavý režim"
    },
    da: {
      home: "/da/",
      guide: { label: "Guides", href: "/da/guide/" },
      answers: { label: "Svar", href: "/answers/" },
      category: { label: "Kategorier", href: "/category/" },
      usecase: { label: "Anvendelser", href: "/usecase/" },
      library: { label: "Bibliotek", href: "/da/library/" },
      printables: { label: "Til print", href: "/printables/" },
      events: { label: "Begivenheder", href: "/events/" },
      search: "Søg efter skrifttypestile…",
      darkMode: "Skift mørk tilstand"
    },
    hi: {
      home: "/hi/",
      guide: { label: "गाइड", href: "/hi/guide/" },
      answers: { label: "जवाब", href: "/answers/" },
      category: { label: "श्रेणियाँ", href: "/category/" },
      usecase: { label: "उपयोग", href: "/usecase/" },
      library: { label: "लाइब्रेरी", href: "/hi/library/" },
      printables: { label: "प्रिंट के लिए", href: "/printables/" },
      events: { label: "इवेंट्स", href: "/events/" },
      search: "फॉन्ट स्टाइल खोजें…",
      darkMode: "डार्क मोड टॉगल करें"
    },
    hr: {
      home: "/hr/",
      guide: { label: "Vodiči", href: "/hr/guide/" },
      answers: { label: "Odgovori", href: "/answers/" },
      category: { label: "Kategorije", href: "/category/" },
      usecase: { label: "Upotrebe", href: "/usecase/" },
      library: { label: "Biblioteka", href: "/hr/library/" },
      printables: { label: "Za ispis", href: "/printables/" },
      events: { label: "Događaji", href: "/events/" },
      search: "Pretraži stilove fonta…",
      darkMode: "Prebaci tamni način rada"
    },
    hu: {
      home: "/hu/",
      guide: { label: "Útmutatók", href: "/hu/guide/" },
      answers: { label: "Válaszok", href: "/answers/" },
      category: { label: "Kategóriák", href: "/category/" },
      usecase: { label: "Felhasználások", href: "/usecase/" },
      library: { label: "Könyvtár", href: "/hu/library/" },
      printables: { label: "Nyomtatható", href: "/printables/" },
      events: { label: "Események", href: "/events/" },
      search: "Betűstílusok keresése…",
      darkMode: "Sötét mód váltása"
    },
    ja: {
      home: "/ja/",
      guide: { label: "ガイド", href: "/ja/guide/" },
      answers: { label: "回答", href: "/ja/answers/" },
      category: { label: "カテゴリー", href: "/category/" },
      usecase: { label: "使い方", href: "/usecase/" },
      library: { label: "ライブラリ", href: "/ja/library/" },
      printables: { label: "学習プリント", href: "/ja/purinto/" },
      events: { label: "イベント", href: "/events/" },
      search: "フォントスタイルを検索…",
      darkMode: "ダークモード切り替え"
    },
    ko: {
      home: "/ko/",
      guide: { label: "가이드", href: "/ko/guide/" },
      answers: { label: "답변", href: "/answers/" },
      category: { label: "카테고리", href: "/category/" },
      usecase: { label: "활용법", href: "/usecase/" },
      library: { label: "라이브러리", href: "/ko/library/" },
      printables: { label: "인쇄용", href: "/printables/" },
      events: { label: "이벤트", href: "/events/" },
      search: "폰트 스타일 검색…",
      darkMode: "다크 모드 전환"
    },
    nl: {
      home: "/nl/",
      guide: { label: "Gidsen", href: "/nl/guide/" },
      answers: { label: "Antwoorden", href: "/nl/answers/" },
      category: { label: "Categorieën", href: "/category/" },
      usecase: { label: "Toepassingen", href: "/nl/usecase/" },
      library: { label: "Bibliotheek", href: "/nl/library/" },
      printables: { label: "Afdrukbaar", href: "/nl/om-uit-te-printen/" },
      events: { label: "Evenementen", href: "/events/" },
      search: "Zoek lettertypestijlen…",
      darkMode: "Donkere modus wisselen"
    },
    no: {
      home: "/no/",
      guide: { label: "Guider", href: "/no/guide/" },
      answers: { label: "Svar", href: "/answers/" },
      category: { label: "Kategorier", href: "/category/" },
      usecase: { label: "Bruksområder", href: "/usecase/" },
      library: { label: "Bibliotek", href: "/no/library/" },
      printables: { label: "Til utskrift", href: "/printables/" },
      events: { label: "Arrangementer", href: "/events/" },
      search: "Søk etter fontstiler…",
      darkMode: "Bytt mørk modus"
    },
    ro: {
      home: "/ro/",
      guide: { label: "Ghiduri", href: "/ro/guide/" },
      answers: { label: "Răspunsuri", href: "/answers/" },
      category: { label: "Categorii", href: "/category/" },
      usecase: { label: "Utilizări", href: "/usecase/" },
      library: { label: "Bibliotecă", href: "/ro/library/" },
      printables: { label: "De printat", href: "/printables/" },
      events: { label: "Evenimente", href: "/events/" },
      search: "Caută stiluri de font…",
      darkMode: "Comută modul întunecat"
    },
    ru: {
      home: "/ru/",
      guide: { label: "Руководства", href: "/ru/guide/" },
      answers: { label: "Ответы", href: "/ru/answers/" },
      category: { label: "Категории", href: "/category/" },
      usecase: { label: "Применение", href: "/usecase/" },
      library: { label: "Библиотека", href: "/ru/library/" },
      printables: { label: "Для печати", href: "/printables/" },
      events: { label: "События", href: "/events/" },
      search: "Поиск стилей шрифта…",
      darkMode: "Переключить тёмный режим"
    },
    sk: {
      home: "/sk/",
      guide: { label: "Sprievodcovia", href: "/sk/guide/" },
      answers: { label: "Odpovede", href: "/answers/" },
      category: { label: "Kategórie", href: "/category/" },
      usecase: { label: "Použitie", href: "/usecase/" },
      library: { label: "Knižnica", href: "/sk/library/" },
      printables: { label: "Na tlač", href: "/printables/" },
      events: { label: "Podujatia", href: "/events/" },
      search: "Hľadať štýly písma…",
      darkMode: "Prepnúť tmavý režim"
    },
    sr: {
      home: "/sr/",
      guide: { label: "Vodiči", href: "/sr/guide/" },
      answers: { label: "Odgovori", href: "/answers/" },
      category: { label: "Kategorije", href: "/category/" },
      usecase: { label: "Upotrebe", href: "/usecase/" },
      library: { label: "Biblioteka", href: "/library/" },
      printables: { label: "Za štampu", href: "/printables/" },
      events: { label: "Događaji", href: "/events/" },
      search: "Pretraži stilove fonta…",
      darkMode: "Promeni tamni režim"
    },
    sv: {
      home: "/sv/",
      guide: { label: "Guider", href: "/sv/guide/" },
      answers: { label: "Svar", href: "/answers/" },
      category: { label: "Kategorier", href: "/category/" },
      usecase: { label: "Användningar", href: "/usecase/" },
      library: { label: "Bibliotek", href: "/sv/library/" },
      printables: { label: "Utskrifter", href: "/printables/" },
      events: { label: "Evenemang", href: "/events/" },
      search: "Sök typsnittsstilar…",
      darkMode: "Växla mörkt läge"
    },
    th: {
      home: "/th/",
      guide: { label: "คู่มือ", href: "/th/guide/" },
      answers: { label: "คำตอบ", href: "/th/answers/" },
      category: { label: "หมวดหมู่", href: "/category/" },
      usecase: { label: "การใช้งาน", href: "/th/usecase/" },
      library: { label: "คลังสัญลักษณ์", href: "/th/library/" },
      printables: { label: "พิมพ์ได้", href: "/printables/" },
      events: { label: "กิจกรรม", href: "/events/" },
      search: "ค้นหาสไตล์ฟอนต์…",
      darkMode: "สลับโหมดมืด"
    },
    tl: {
      home: "/tl/",
      guide: { label: "Mga Gabay", href: "/tl/guide/" },
      answers: { label: "Mga Sagot", href: "/answers/" },
      category: { label: "Mga Kategorya", href: "/category/" },
      usecase: { label: "Mga Gamit", href: "/usecase/" },
      library: { label: "Aklatan", href: "/tl/library/" },
      printables: { label: "Pwedeng I-print", href: "/printables/" },
      events: { label: "Mga Kaganapan", href: "/events/" },
      search: "Maghanap ng font style…",
      darkMode: "I-toggle ang dark mode"
    },
    vi: {
      home: "/vi/",
      guide: { label: "Hướng dẫn", href: "/vi/guide/" },
      answers: { label: "Câu trả lời", href: "/answers/" },
      category: { label: "Danh mục", href: "/category/" },
      usecase: { label: "Cách dùng", href: "/usecase/" },
      library: { label: "Thư viện", href: "/vi/library/" },
      printables: { label: "Bản in", href: "/printables/" },
      events: { label: "Sự kiện", href: "/events/" },
      search: "Tìm kiểu chữ…",
      darkMode: "Bật/tắt chế độ tối"
    },
    "zh-tw": {
      home: "/zh-tw/",
      guide: { label: "指南", href: "/zh-tw/guide/" },
      answers: { label: "問答", href: "/answers/" },
      category: { label: "分類", href: "/category/" },
      usecase: { label: "使用情境", href: "/usecase/" },
      library: { label: "符號庫", href: "/zh-tw/library/" },
      printables: { label: "可列印", href: "/printables/" },
      events: { label: "活動", href: "/events/" },
      search: "搜尋字體樣式…",
      darkMode: "切換深色模式"
    },
    fi: {
      home: "/fi/",
      guide: { label: "Oppaat", href: "/fi/guide/" },
      answers: { label: "Vastaukset", href: "/answers/" },
      category: { label: "Kategoriat", href: "/category/" },
      usecase: { label: "Käyttötavat", href: "/usecase/" },
      library: { label: "Kirjasto", href: "/fi/library/" },
      printables: { label: "Tulostettavat", href: "/printables/" },
      events: { label: "Tapahtumat", href: "/events/" },
      search: "Hae fonttityylejä…",
      darkMode: "Vaihda tumma tila"
    },
    ms: {
      home: "/ms/",
      guide: { label: "Panduan", href: "/ms/guide/" },
      answers: { label: "Jawapan", href: "/answers/" },
      category: { label: "Kategori", href: "/category/" },
      usecase: { label: "Kegunaan", href: "/usecase/" },
      library: { label: "Pustaka", href: "/ms/library/" },
      printables: { label: "Boleh Cetak", href: "/printables/" },
      events: { label: "Acara", href: "/events/" },
      search: "Cari gaya font…",
      darkMode: "Tukar mod gelap"
    },
    uk: {
      home: "/uk/",
      guide: { label: "Посібники", href: "/guide/" },
      answers: { label: "Відповіді", href: "/answers/" },
      category: { label: "Категорії", href: "/category/" },
      usecase: { label: "Ідеї", href: "/usecase/" },
      library: { label: "Бібліотека", href: "/uk/library/" },
      printables: { label: "Для друку", href: "/printables/" },
      events: { label: "Події", href: "/events/" },
      search: "Шукати шрифти, символи…",
      darkMode: "Темна тема"
    },
    kk: {
      home: "/kk/",
      guide: { label: "Нұсқаулықтар", href: "/guide/" },
      answers: { label: "Жауаптар", href: "/answers/" },
      category: { label: "Санаттар", href: "/category/" },
      usecase: { label: "Қолдану", href: "/usecase/" },
      library: { label: "Кітапхана", href: "/kk/library/" },
      printables: { label: "Басып шығаруға", href: "/printables/" },
      events: { label: "Оқиғалар", href: "/events/" },
      search: "Қаріптер мен белгілерді іздеу…",
      darkMode: "Қараңғы режим"
    }
  };

  const EN = {
    home: "/",
    guide: { label: "Guide", href: "/guide/" },
    answers: { label: "Answers", href: "/answers/" },
    category: { label: "Category", href: "/category/" },
    usecase: { label: "Use cases", href: "/usecase/" },
    library: { label: "Library", href: "/library/" },
    printables: { label: "Printables", href: "/printables/" },
    events: { label: "Events", href: "/events/" },
    search: "Search fonts, symbols…",
    darkMode: "Toggle dark mode"
  };

  function detectLocale() {
    const path = (window.location && window.location.pathname) || "";
    const m = path.match(/^\/([a-z]{2}(?:-[a-z]{2})?)\//);
    return m && NAV[m[1]] ? m[1] : "en";
  }

  const nav = NAV[detectLocale()] || EN;

  // Fixed icon set — only the label/href per nav item change per locale.
  const NAV_ITEMS = [
    { key: "guide", icon: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l7-7 3 3-7 7-3-3zM18 13l-6-6-8 8v6h6l8-8z" />' },
    { key: "answers", icon: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-4l-4 4v-4z" />' },
    { key: "category", icon: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7h6v6H3V7zm12 0h6v6h-6V7zM3 17h6v4H3v-4zm12 0h6v4h-6v-4z"></path>' },
    { key: "usecase", icon: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" />' },
    { key: "library", icon: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />' },
    { key: "printables", icon: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z" />' },
    { key: "events", icon: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />' }
  ];

  var navButtonsHTML = NAV_ITEMS.map(function (item) {
    var entry = nav[item.key];
    return '<a class="header-btn" href="' + entry.href + '" aria-label="' + entry.label + '">' +
        '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">' +
          item.icon +
        '</svg>' +
        '<span>' + entry.label + '</span>' +
      '</a>';
  }).join('');

  var headerHTML = '<header class="header">' +
    '<div class="header-inner">' +
      '<a href="' + nav.home + '" class="logo">' +
        '<span class="logo-icon">U</span>' +
        '<span>UltraTextGen</span>' +
      '</a>' +
      '<div class="search-bar">' +
        '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">' +
          '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>' +
        '</svg>' +
        '<input type="search" id="searchInput" placeholder="' + nav.search + '" aria-label="' + nav.search + '">' +
      '</div>' +
      '<div class="header-actions">' +
        navButtonsHTML +
        '<button class="header-btn" id="darkModeBtn" aria-label="' + nav.darkMode + '" type="button">' +
          '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">' +
            '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"></path>' +
          '</svg>' +
        '</button>' +
      '</div>' +
    '</div>' +
  '</header>';

  // Phone header. The full header wraps to three rows below 641px (logo, the
  // icon nav, the search box): 187px at 390x844 and 227px at 360 and 320
  // wide, measured 2026-10-04 -- up to 35% of the screen. While it was sticky
  // it covered whatever scrolled to the top: on usecase/zalgo-text a
  // hit-test at the centre of #copyBtn returned the header, not the button.
  // So on phones the full header scrolls away with the page, and this
  // one-row bar slides in only while the visitor scrolls back up. It is
  // position:fixed, so showing and hiding it never moves the content (the
  // full header keeps its in-flow height either way). Its search button
  // takes the visitor to the real search box rather than duplicating it.
  // The same query gates the CSS in style.css; keep the two in step.
  const COMPACT_HEADER_QUERY = "(max-width: 640px), (max-height: 500px)";

  const miniHeaderHTML = '<div class="header-mini" aria-hidden="true" inert>' +
      '<a href="' + nav.home + '" class="logo">' +
        '<span class="logo-icon">U</span>' +
        '<span>UltraTextGen</span>' +
      '</a>' +
      '<button class="header-btn header-mini-search" type="button" aria-label="' + nav.search + '">' +
        '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">' +
          '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>' +
        '</svg>' +
      '</button>' +
    '</div>';

  function initializeMiniHeader(header) {
    if (!header || typeof window.matchMedia !== "function") return;
    header.insertAdjacentHTML("afterend", miniHeaderHTML);
    const mini = header.nextElementSibling;
    const root = document.documentElement;
    const phone = window.matchMedia(COMPACT_HEADER_QUERY);
    const MIN_TRAVEL = 8; // px of scroll in one direction before the bar reacts
    let lastY = window.scrollY;
    let shown = false;
    let raf = 0;

    // --utg-header-h on <html> is how much of the top of the viewport the
    // header chrome covers right now, the way --utg-anchor-h publishes the
    // anchor ad: the sticky header's height on wider screens, the bar's
    // height while it shows on phones, 0px otherwise. Anything sticky at
    // top:0 adds it. The library A-Z bar did not, and sat entirely under the
    // sticky header on desktop.
    function publishHeight() {
      const h = phone.matches ? (shown ? mini.offsetHeight : 0) : header.offsetHeight;
      root.style.setProperty("--utg-header-h", h + "px");
    }

    function setShown(next) {
      if (next === shown) return;
      shown = next;
      mini.classList.toggle("is-shown", next);
      mini.setAttribute("aria-hidden", next ? "false" : "true");
      mini.toggleAttribute("inert", !next);
      publishHeight();
    }

    function update() {
      raf = 0;
      publishHeight();
      const y = window.scrollY;
      if (!phone.matches || y <= header.offsetTop + header.offsetHeight) {
        setShown(false);
        lastY = y;
        return;
      }
      if (Math.abs(y - lastY) < MIN_TRAVEL) return;
      setShown(y < lastY);
      lastY = y;
    }

    function schedule() {
      if (!raf) raf = window.requestAnimationFrame(update);
    }

    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    schedule();

    mini.querySelector(".header-mini-search").addEventListener("click", function () {
      const input = document.getElementById("searchInput");
      setShown(false);
      window.scrollTo(0, 0);
      lastY = 0;
      if (input) input.focus();
    });
  }

  function initializeSharedHeader() {
    var placeholder = document.getElementById("shared-header");
    if (placeholder) {
      placeholder.outerHTML = headerHTML;
    } else {
      const body = document.body;
      let insertAfter = body.querySelector(GTM_NOSCRIPT_SELECTOR);
      if (insertAfter) {
        insertAfter = insertAfter.parentNode;
      } else {
        for (let i = 0; i < body.childNodes.length; i++) {
          const node = body.childNodes[i];
          if (node.nodeType === 8 && node.nodeValue.trim() === "End Google Tag Manager (noscript)") {
            insertAfter = node;
            break;
          }
        }
      }
      const tmp = document.createElement("div");
      tmp.innerHTML = headerHTML;
      const header = tmp.firstChild;
      body.insertBefore(header, insertAfter ? insertAfter.nextSibling : body.firstChild);
    }

    // Ad slot: right rail appended to <body> (it's position:fixed, so its
    // DOM position doesn't matter).
    if (window.adsbygoogle === undefined) {
      window.adsbygoogle = [];
    }
    // Right rail is CSS-hidden below 1600px (see .ad-rail-right in style.css);
    // only request it when it'll actually be seen, so narrow viewports don't
    // burn an impression on a slot nobody can view. Since 2026-09-20 the
    // <ins> is only INJECTED there too: below 1600px it used to sit in every
    // page's DOM as a display:none manual unit that was never requested —
    // dead markup that Auto Ads can still read as an existing ad unit when it
    // plans in-page density on the 1200–1599px desktop range.
    if (window.matchMedia("(min-width: 1600px)").matches) {
      document.body.insertAdjacentHTML("beforeend", rightRailHTML);
      window.adsbygoogle.push({});
    }

    // Anchor-ad awareness for the site's toasts. Auto Ads' mobile anchor is
    // position:fixed at the viewport bottom with the maximum z-index — the
    // exact spot the copy toasts occupy (bottom: 24px, z-index 200–300).
    // Measured on the live site 2026-09-20: a displayed anchor spanned the
    // bottom 424px of an 839px viewport, so the "Copied!" confirmation for the
    // site's most frequent action was invisible behind it on every mobile
    // pageview that carried an anchor. Its height is published as
    // --utg-anchor-h on <html> (0px when there is none, or when it is at the
    // top, or once the visitor dismisses it) and the toast CSS adds it to its
    // bottom offset. One rAF-coalesced measurement per DOM change.
    (function trackAnchorAd() {
      const root = document.documentElement;
      let raf = 0;
      function measure() {
        raf = 0;
        let h = 0;
        const ins = document.querySelector('ins.adsbygoogle[data-anchor-status="displayed"]');
        if (ins) {
          const r = ins.getBoundingClientRect();
          if (r.height > 0 && r.bottom >= window.innerHeight - 2) h = Math.round(r.height);
        }
        root.style.setProperty("--utg-anchor-h", h + "px");
      }
      function schedule() {
        if (!raf) raf = window.requestAnimationFrame(measure);
      }
      if (typeof MutationObserver === "function") {
        new MutationObserver(schedule).observe(root, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["data-anchor-status"]
        });
      }
      window.addEventListener("resize", schedule);
      schedule();
    })();

    // Dark mode: apply saved preference immediately (before paint).
    // Reading window.localStorage throws a SecurityError when the browser
    // blocks site data. Unguarded, that one throw ended this function, so the
    // dark-mode toggle, the compact phone header and the site search never
    // wired up on any page. The preference is optional; the header is not.
    try {
      if (localStorage.getItem("darkMode") === "true") {
        document.body.classList.add("dark-mode");
      }
    } catch (e) { /* storage blocked: no saved preference */ }

    // Dark mode toggle
    var dmBtn = document.getElementById("darkModeBtn");
    if (dmBtn) {
      dmBtn.setAttribute("aria-pressed", document.body.classList.contains("dark-mode") ? "true" : "false");
      dmBtn.addEventListener("click", function () {
        var isDark = document.body.classList.toggle("dark-mode");
        dmBtn.setAttribute("aria-pressed", isDark ? "true" : "false");
        try {
          localStorage.setItem("darkMode", isDark ? "true" : "false");
        } catch (e) { /* storage blocked: the toggle still works for this page */ }
      });
    }

    initializeMiniHeader(document.querySelector("header.header"));
    initializeSiteSearch();
  }

  // ── Site search ──────────────────────────────────────────────────────────
  //
  // The box above is on every page, but until 2026-10-02 only script.js's
  // style filter listened to it, and script.js loads on ~544 of ~4,745 pages.
  // Everywhere else typing and pressing Enter did nothing. The suggestions
  // list lives in js/search/site-search.js and is loaded the first time a
  // visitor points at, focuses or types in the box, so a page nobody searches
  // pays nothing for it. Its index is generated:
  // `npm run build:search-index -- --write`.
  //
  // Section labels reuse this file's own nav labels, which are each locale's
  // shipped wording. Sections the nav has no word for show no label on a
  // locale page rather than an English one.
  function searchSectionLabels(locale) {
    const labels = {
      fonts: nav.category.label,
      "use-cases": nav.usecase.label,
      library: nav.library.label,
      symbols: nav.library.label,
      printables: nav.printables.label,
      events: nav.events.label,
      guides: nav.guide.label,
      answers: nav.answers.label
    };
    if (locale === "en") {
      Object.assign(labels, {
        home: "Generator",
        tools: "Tool",
        platforms: "Platform",
        compare: "Compare",
        learn: "Learn",
        research: "Research",
        updates: "Updates",
        embed: "Widget"
      });
    }
    return labels;
  }

  function initializeSiteSearch() {
    const input = document.getElementById("searchInput");
    if (!input) return;
    const locale = detectLocale();
    let requested = false;
    function load() {
      if (requested) return;
      requested = true;
      const attach = function () {
        if (!window.UTGSiteSearch) return;
        window.UTGSiteSearch.attach(input, {
          locale: locale,
          sectionLabels: searchSectionLabels(locale),
          emptyText: locale === "en" ? "No pages match. Try another word." : ""
        });
      };
      if (window.UTGSiteSearch) { attach(); return; }
      const s = document.createElement("script");
      s.src = "/js/search/site-search.js";
      s.async = true;
      s.onload = attach;
      s.onerror = function () { requested = false; };
      document.head.appendChild(s);
    }
    input.addEventListener("focus", load);
    input.addEventListener("input", load);
    input.addEventListener("pointerenter", load);
  }

  // ── CTA card instrumentation ─────────────────────────────────────────────
  //
  // The shared CTA card sits on 3,955 pages and, until 2026-08-26, was not
  // instrumented at all: no dataLayer push, no gtag call, no listener anywhere
  // in script.js or js/. So there was no way to answer "what does this card
  // convert at" — and therefore no way to know whether a change to it helped.
  //
  // It lives in header.js rather than script.js on purpose: of the 3,955 pages
  // carrying a CTA button, 3,955 load header.js and only 148 load script.js.
  //
  // Delegated on document, so it also covers a card injected after load, and
  // capture:false + no preventDefault, so navigation is never delayed or
  // blocked by this. GTM's own tag then decides what to do with the event.
  // .event-handoff: an event page's hand-off card (js/events/eventCompose.js),
  // a link into a printable maker or a text tool prefilled with the visitor's
  // text. It carries data-cta-path-only, so only the path is recorded.
  var CTA_SELECTOR = ".cta-btn, .cta-card a[href], a.event-handoff[href]";

  var PILLARS = ["library", "symbol", "category", "usecase", "guide",
                 "answers", "events", "printables", "updates"];

  // Drop a leading locale segment, using NAV as the authority rather than a
  // /^[a-z]{2}/ regex. That distinction is load-bearing: `/js/` is a real
  // two-letter top-level directory on this site and is not a locale, and a
  // regex would silently treat it as one.
  function stripLocale(parts) {
    if (parts.length && NAV[parts[0]]) return parts.slice(1);
    return parts;
  }

  // Classify the destination so the data is usable without a page-by-page
  // lookup. "homepage" is the case that matters most: 2,758 of 3,955 CTA
  // buttons pointed at a bare homepage when this was written.
  function ctaDestinationType(href) {
    var path;
    try {
      path = new URL(href, window.location.href).pathname;
    } catch (err) {
      return "unknown";
    }
    var parts = stripLocale(path.split("/").filter(Boolean));
    if (!parts.length) return "homepage";
    if (PILLARS.indexOf(parts[0]) !== -1) {
      // A pillar INDEX is a browse hub; a deeper path is a specific page.
      return parts.length === 1 ? parts[0] + "_index" : parts[0];
    }
    return "tool";
  }

  // The page the click happened ON, so a click can be attributed without
  // joining against a separate page-family table.
  function ctaSourceFamily() {
    var parts = stripLocale((window.location.pathname || "/").split("/").filter(Boolean));
    return parts.length ? parts[0] : "homepage";
  }


  /* ============================================================
     Copy identity — shared by every copy_text call site
     ============================================================
     `copy_text` recorded WHICH item was copied on the generator-button
     path only (style_name). The symbol-tile path — live on 3,608 pages —
     recorded nothing, so "what the world actually copies" was
     unmeasurable on the site's largest copy surface, and that data
     cannot be backfilled.

     It lives HERE, not in symbol-explorer.js or script.js, for the same
     reason cta_click does: header.js is on 4,635 of 4,647 pages
     (including all 3,608 symbol-explorer pages), and a second copy of
     this table in each consumer would drift from the first.

     TWO parameters, because one cannot do the job alone. The site
     carries 8,806 distinct copy payloads, far past the cardinality GA4
     will keep as distinct rows — so `copy_item` alone would very likely
     arrive as a column of "(other)". `copy_item_group` is the
     low-cardinality companion (a real Unicode block, ~60 values) that
     survives standard GA4 reports regardless, while `copy_item` stays
     exact in the BigQuery raw-event export.

     Decisions each one serves:
       copy_item       → which specific symbols deserve their own page,
                         tile placement, or feature work.
       copy_item_group → which Unicode families the site should invest
                         in, readable even when copy_item buckets.
     ============================================================ */

  // Flat [firstCodepoint, name] table, sorted ascending; a block runs
  // until the next entry starts. Derived from the Unicode block list and
  // trimmed to the ranges this site actually ships, measured across every
  // data-symbol attribute in the tree. Entries named "" are gaps — real
  // Unicode blocks the site does not use — and resolve to "Other".
  /* @copy-identity:begin */
  var COPY_BLOCKS = [
    [0x0000, "Basic Latin"],
    [0x0080, "Latin-1 Supplement"],
    [0x0100, "Latin Extended-A"],
    [0x0180, "Latin Extended-B"],
    [0x0250, "IPA Extensions"],
    [0x02B0, "Spacing Modifier Letters"],
    [0x0300, "Combining Diacritical Marks"],
    [0x0370, "Greek and Coptic"],
    [0x0400, "Cyrillic"],
    [0x0500, "Cyrillic Supplement"],
    [0x0530, "Armenian"],
    [0x0590, "Hebrew"],
    [0x0600, "Arabic"],
    [0x0700, "Syriac"],
    [0x0750, "Arabic Supplement"],
    [0x0780, "Thaana"],
    [0x07C0, "NKo"],
    [0x0800, "Samaritan"],
    [0x0840, "Mandaic"],
    [0x08A0, "Arabic Extended-A"],
    [0x0900, "Devanagari"],
    [0x0980, "Bengali"],
    [0x0A00, "Gurmukhi"],
    [0x0A80, "Gujarati"],
    [0x0B00, "Oriya"],
    [0x0B80, "Tamil"],
    [0x0C00, "Telugu"],
    [0x0C80, "Kannada"],
    [0x0D00, "Malayalam"],
    [0x0D80, "Sinhala"],
    [0x0E00, "Thai"],
    [0x0E80, "Lao"],
    [0x0F00, "Tibetan"],
    [0x1000, "Myanmar"],
    [0x10A0, "Georgian"],
    [0x1100, "Hangul Jamo"],
    [0x1200, "Ethiopic"],
    [0x1400, "Unified Canadian Aboriginal Syllabics"],
    [0x1680, "Ogham"],
    [0x16A0, "Runic"],
    [0x1700, "Philippine Scripts"],
    [0x1780, "Khmer"],
    [0x1800, "Mongolian"],
    [0x18B0, "Unified Canadian Aboriginal Syllabics Extended"],
    [0x1900, "Limbu"],
    [0x1950, "Tai Le"],
    [0x1980, "New Tai Lue"],
    [0x19E0, "Khmer Symbols"],
    [0x1A00, "Buginese"],
    [0x1A20, "Tai Tham"],
    [0x1AB0, "Combining Diacritical Marks Extended"],
    [0x1B00, "Balinese"],
    [0x1B80, "Sundanese"],
    [0x1BC0, "Batak"],
    [0x1C00, "Lepcha"],
    [0x1C50, "Ol Chiki"],
    [0x1CC0, ""],
    [0x1D00, "Phonetic Extensions"],
    [0x1D80, "Phonetic Extensions Supplement"],
    [0x1DC0, ""],
    [0x1E00, "Latin Extended Additional"],
    [0x1F00, "Greek Extended"],
    [0x2000, "General Punctuation"],
    [0x2070, "Superscripts and Subscripts"],
    [0x20A0, "Currency Symbols"],
    [0x20D0, "Combining Marks for Symbols"],
    [0x2100, "Letterlike Symbols"],
    [0x2150, "Number Forms"],
    [0x2190, "Arrows"],
    [0x2200, "Mathematical Operators"],
    [0x2300, "Miscellaneous Technical"],
    [0x2400, "Control Pictures"],
    [0x2440, "OCR"],
    [0x2460, "Enclosed Alphanumerics"],
    [0x2500, "Box Drawing"],
    [0x2580, "Block Elements"],
    [0x25A0, "Geometric Shapes"],
    [0x2600, "Miscellaneous Symbols"],
    [0x2700, "Dingbats"],
    [0x27C0, "Miscellaneous Mathematical Symbols-A"],
    [0x27F0, "Supplemental Arrows-A"],
    [0x2800, "Braille Patterns"],
    [0x2900, "Supplemental Arrows-B"],
    [0x2980, "Miscellaneous Mathematical Symbols-B"],
    [0x2A00, "Supplemental Mathematical Operators"],
    [0x2B00, "Miscellaneous Symbols and Arrows"],
    [0x2C00, "Glagolitic"],
    [0x2C80, "Coptic"],
    [0x2D00, "Tifinagh and Ethiopic Extended"],
    [0x2E00, "Supplemental Punctuation"],
    [0x2E80, "CJK Radicals"],
    [0x3000, "CJK Symbols and Punctuation"],
    [0x3040, "Hiragana"],
    [0x30A0, "Katakana"],
    [0x3100, "Bopomofo"],
    [0x3130, "Hangul Compatibility Jamo"],
    [0x3190, "Kanbun"],
    [0x31A0, "Bopomofo Extended"],
    [0x3200, "Enclosed CJK Letters and Months"],
    [0x3300, "CJK Compatibility"],
    [0x3400, "CJK Unified Ideographs"],
    [0xA000, "Yi Syllables"],
    [0xA490, "Yi Radicals"],
    [0xA4D0, "Lisu"],
    [0xA500, "Vai"],
    [0xA640, "Cyrillic Extended-B"],
    [0xA700, "Modifier Tone Letters"],
    [0xA720, "Latin Extended-D"],
    [0xA800, "Syloti Nagri"],
    [0xA840, "Phags-pa"],
    [0xA880, "Saurashtra"],
    [0xA900, "Kayah Li"],
    [0xA930, "Rejang"],
    [0xA960, ""],
    [0xA980, "Javanese"],
    [0xA9E0, "Myanmar Extended-B"],
    [0xAA00, "Cham"],
    [0xAA80, "Meetei and Ethiopic Extended-A"],
    [0xAC00, "Hangul Syllables"],
    [0xD7B0, ""],
    [0xF900, "CJK Compatibility Ideographs"],
    [0xFB00, "Alphabetic Presentation Forms"],
    [0xFB50, "Arabic Presentation Forms"],
    [0xFE00, "Variation Selectors"],
    [0xFE10, "Vertical Forms"],
    [0xFE20, "Combining Half Marks"],
    [0xFE30, "CJK Compatibility Forms"],
    [0xFE50, "Small Form Variants"],
    [0xFE70, "Arabic Presentation Forms-B"],
    [0xFF00, "Halfwidth and Fullwidth Forms"],
    [0xFFF0, "Specials"],
    [0x10000, "Ancient Scripts"],
    [0x10100, "Aegean and Ancient Numbers"],
    [0x10200, "Ancient Scripts"],
    [0x10600, "Linear A"],
    [0x10800, "Ancient Scripts"],
    [0x13000, "Egyptian Hieroglyphs"],
    [0x13460, "Egyptian Hieroglyph Format Controls"],
    [0x14400, "Anatolian Hieroglyphs"],
    [0x16800, "Bamum Supplement"],
    [0x16A40, "Historic Scripts"],
    [0x16E40, "Medefaidrin"],
    [0x16F00, "Miao"],
    [0x1D000, "Byzantine Musical Symbols"],
    [0x1D100, "Musical Symbols"],
    [0x1D200, ""],
    [0x1D400, "Mathematical Alphanumeric Symbols"],
    [0x1D800, ""],
    [0x1F000, "Mahjong Tiles"],
    [0x1F030, "Domino Tiles"],
    [0x1F0A0, "Playing Cards"],
    [0x1F100, "Enclosed Alphanumeric Supplement"],
    [0x1F200, "Enclosed Ideographic Supplement"],
    [0x1F300, "Miscellaneous Symbols and Pictographs"],
    [0x1F600, "Emoticons"],
    [0x1F650, "Ornamental Dingbats"],
    [0x1F680, "Transport and Map Symbols"],
    [0x1F700, "Alchemical Symbols"],
    [0x1F780, "Geometric Shapes Extended"],
    [0x1F800, "Supplemental Arrows-C"],
    [0x1F900, "Supplemental Symbols and Pictographs"],
    [0x1FA00, "Symbols and Pictographs Extended-A"],
    [0x1FB00, "Symbols for Legacy Computing"],
    [0x20000, ""]
  ];

  // Codepoints that are never the *identity* of what was copied: they
  // modify or join the character before them. Skipping them is what makes
  // an emoji ZWJ sequence report as its lead pictograph rather than as
  // "Variation Selectors", and a Zalgo string as its base letter.
  function isModifierCp(cp) {
    return (
      (cp >= 0x0300 && cp <= 0x036F) || // combining diacriticals
      (cp >= 0x1AB0 && cp <= 0x1AFF) ||
      (cp >= 0x1DC0 && cp <= 0x1DFF) ||
      (cp >= 0x20D0 && cp <= 0x20FF) || // combining marks for symbols
      (cp >= 0xFE00 && cp <= 0xFE0F) || // variation selectors
      (cp >= 0x1F3FB && cp <= 0x1F3FF) || // skin-tone modifiers
      cp === 0x200D || // ZWJ
      cp === 0x200B ||
      cp === 0x2060 ||
      cp === 0xFEFF
    );
  }

  function blockName(cp) {
    // Regional indicators are technically Enclosed Alphanumeric
    // Supplement, but a flag is the analytically interesting thing —
    // flag pages are their own family on this site.
    if (cp >= 0x1F1E6 && cp <= 0x1F1FF) return "Flags";
    var lo = 0;
    var hi = COPY_BLOCKS.length - 1;
    var ans = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (COPY_BLOCKS[mid][0] <= cp) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (ans === -1) return "Other";
    return COPY_BLOCKS[ans][1] || "Other";
  }

  // Returns { item, group } for any copied payload. `item` is the exact
  // text (capped so a whole-paragraph copy cannot blow the event size);
  // `group` is the Unicode block of its first non-modifier codepoint.
  function copyIdentity(text) {
    var raw = String(text == null ? "" : text);
    if (!raw) return { item: "", group: "" };
    // Trim only when something survives it. The invisible-character family —
    // a real, load-bearing family on this site — ships tiles whose ENTIRE
    // payload is whitespace (U+0020, U+00A0, U+2000..U+200A), and trimming
    // would erase precisely the identity being recorded. Measured: 26 of the
    // site's 8,806 distinct payloads are in that state.
    var s = raw.trim() || raw;

    var lead = null;
    for (var i = 0; i < s.length; ) {
      var cp = s.codePointAt(i);
      i += cp > 0xFFFF ? 2 : 1;
      if (!isModifierCp(cp)) {
        lead = cp;
        break;
      }
    }
    // An all-modifier payload (a bare combining mark tile, of which this
    // site ships several) is legitimate — fall back to its first
    // codepoint rather than reporting nothing.
    if (lead === null) lead = s.codePointAt(0);

    return {
      item: s.length > 60 ? s.slice(0, 60) : s,
      group: blockName(lead)
    };
  }

  // Copy methods whose payload is always the site's own inventory: a tile,
  // a saved set of tiles, a glyph button, a collection or an ASCII piece.
  // Every other method ("button", "manual", "main_bar") copies text the
  // visitor typed, and visitors type names. Those send copy_item_group
  // only, which still answers the analytical question; the typed text
  // itself never reaches the dataLayer. An allowlist, so a new copy surface
  // is private until someone decides its payload is catalogue content.
  var CATALOGUE_COPY_METHODS = {
    symbol_tile: 1,
    // The other look of a two-look tile (symbol-explorer.js copyLook): the
    // same catalogue character with a variation selector.
    symbol_look_switch: 1,
    grid_collection: 1,
    saved_collection: 1,
    glyph: 1,
    ascii_art: 1
    // NOT here, on purpose: ascii_banner*, ascii_converter*, image_to_ascii*.
    // Those copy text the visitor typed or a picture they loaded.
  };

  // The copy_text payload, kept pure so a test can assert what leaves the
  // page without a browser.
  function copyPayload(method, text, extra) {
    var id = copyIdentity(text);
    // copy_item is always present as a KEY: GTM's data layer keeps a key's
    // last value, so leaving it out would re-send the previous glyph.
    // undefined is how a data layer key is cleared.
    var payload = {
      event: "copy_text",
      copy_method: method,
      copy_item: Object.prototype.hasOwnProperty.call(CATALOGUE_COPY_METHODS, method) ? id.item : undefined,
      copy_item_group: id.group,
      // "emoji" | "plain" on a symbol that has both looks, otherwise cleared.
      // Always present as a key for the same reason as copy_item: GTM would
      // otherwise re-send the previous copy's look on the next copy.
      copy_look: undefined,
      // The optional keys some surfaces pass, cleared on every other row for
      // the same reason. Without these a symbol-tile or Ctrl+C copy on a
      // generator page carried the previous card's style_name into GA4, and an
      // event copy's copy_has_pair stuck to every later copy (2026-11-08
      // audit, read through GTM's data model).
      style_name: undefined,
      label: undefined,
      copy_collection: undefined,
      copy_item_count: undefined,
      copy_has_pair: undefined,
      template_id: undefined
    };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k) && extra[k] !== undefined) {
          payload[k] = extra[k];
        }
      }
    }
    return payload;
  }

  /* utg:action: the success signal other modules listen for (the return
     module, js/return/, is the first). It is dispatched on document by the
     writers below and by trackPrintable, each time AFTER its own dataLayer
     row, and carries fixed vocabulary only: the action, and its method or
     its surface and format. Never the copied text, a label, a file name or
     a URL. A share announces itself the same way from js/share/share-core.js.

     Declared inside this block so every sliced evaluation of it sees the
     declaration; nothing here calls it at evaluation time. Guarded and
     caught: a page without CustomEvent, or a listener that throws, must
     never cost a copy its row or break the copy itself. */
  function emitAction(detail) {
    try {
      if (typeof document === "undefined" || typeof CustomEvent !== "function") return;
      document.dispatchEvent(new CustomEvent("utg:action", { detail: detail }));
    } catch (e) { /* a listener must never break a copy */ }
  }

  // Push a copy_text event carrying the item identity. Every copy surface
  // on the site routes through here so the payload shape cannot diverge
  // between them — the reason this is one function and not five pushes.
  function trackCopy(method, text, extra) {
    var payload = copyPayload(method, text, extra);
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(payload);
    // The method only: the text stays out of the signal as it stays out of
    // copy_item for every non-catalogue method.
    emitAction({ action: "copy", method: String(method || "") });
  }

  // A file saved from a text tool (a .txt of ASCII art, a PNG of it). One
  // writer, every key always pushed so GTM never carries the last value over.
  // `surface` and `format` are fixed vocabulary chosen by the call site
  // ("image_to_ascii", "txt" / "png"); the saved text, its length and the
  // file name never reach the payload, because visitors type names and load
  // their own pictures.
  function downloadPayload(surface, format) {
    return {
      event: "output_download",
      download_surface: surface || undefined,
      download_format: format || undefined
    };
  }

  function trackOutputDownload(surface, format) {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(downloadPayload(surface, format));
    emitAction({ action: "download", surface: String(surface || ""), format: String(format || "") });
  }

  /* @copy-identity:end */

  /* ---------------------------------------------------------------
     Printable output telemetry

     Every print and every PNG export on every /printables/ page funnels
     through exactly these two functions, so instrumenting them here covers
     the whole family from two places instead of 23 call sites — and a new
     sheet type added later is measured the moment it calls one of them.

     Before this, the printables family fired NO product events at all: the
     engines contained zero dataLayer pushes, so the one question that
     decides investment here — do people who land actually make a sheet —
     had no answer, on the family that earns the largest share of revenue
     per user on the site. That data cannot be backfilled.

     Decisions each parameter serves:
       printable_action → print vs. PNG. Decides whether print-CSS work or
                          canvas/export work is the one worth doing.
       printable_sheet  → which surface inside the engine got used. Says
                          whether the personalisation (name_worksheet,
                          banner, puzzle) or the preset alphabet sheets are
                          what people came for — a question page-level
                          analytics cannot answer, since both live on one URL.
       printable_page   → which printable earned it, robust against the
                          page_location rewrites GA4 configs tend to grow.

     WHAT IS DELIBERATELY NOT SENT: the text the user typed. These pages take
     children's names (name-tracing, dot-to-dot-name, name-puzzle-maker,
     monogram-maker). Sending that to Analytics would be collecting personal
     data about a child and is prohibited by Google's own policy on PII in
     Analytics. `printable_sheet` already separates personalised sheets from
     preset ones, which is the decision the text was tempting for — so there
     is nothing to trade off here. Do not add the input, its length, or its
     initials.
     --------------------------------------------------------------- */
  function trackPrintable(action, sheet) {
    var parts = (window.location.pathname || "/").split("/").filter(Boolean);
    // e.g. /printables/block-letters/letter-a/ -> "block-letters/letter-a";
    // a locale build (/es/imprimibles/...) keeps its own first segment.
    var page = parts.length > 1 ? parts.slice(1).join("/") : (parts[0] || "index");
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: "printable_output",
      printable_action: action,
      printable_sheet: sheet || "sheet",
      printable_page: page
    });
    // utg:action (see emitAction): a PNG or PDF that was saved is a download.
    // "print" fires before the dialog opens, so it is announced as an intent,
    // never as a printed sheet. Every other step says nothing.
    if (action === "download_png" || action === "download_pdf") {
      emitAction({ action: "download", surface: "printable", format: action === "download_png" ? "png" : "pdf" });
    } else if (action === "print") {
      emitAction({ action: "print", surface: "printable", intent: true });
    }
  }

  /* Any printables event that is not an output. Same page identity as
     trackPrintable (derived from the pathname, never from the typed input:
     the PII rule above applies here too), so every printables row in
     Analytics carries one printable_page dimension. Used by the engines
     for printable_generate (a sheet was produced on screen) and by the
     nav listener below. */
  function trackPrintableEvent(name, params) {
    var parts = (window.location.pathname || "/").split("/").filter(Boolean);
    var page = parts.length > 1 ? parts.slice(1).join("/") : (parts[0] || "index");
    var row = { event: name, printable_page: page };
    var extra = params || {};
    for (var k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k)) row[k] = extra[k];
    }
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(row);
  }

  /* "ultratextgen.com/printables/name-tracing": the credit every printed or
     exported sheet carries. One owner for the three printables engines
     (printablesEngine, monogramEngine, crossStitchEngine), which each reach
     header.js already for trackPrintable, so the wording cannot drift
     between a PNG and a print. The path, not only the domain, so a sheet
     that travels opens the tool that made it. */
  function printableCredit() {
    var path = String(window.location.pathname || "/").replace(/index\.html$/, "").replace(/\/$/, "");
    return "ultratextgen.com" + (path || "");
  }

  /* Print isolation, shared by every surface that prints a sheet.

     style.css hides the page during printing with
     `body.is-printing > *:not(#pt-print-root)...`, which covers only DIRECT
     children of <body> and, being a stylesheet rule, LOSES to an inline
     `!important` -- which is how a bottom-anchored ad unit styles itself.
     Measured in Chromium: an in-content ad is hidden correctly, while a body
     child carrying inline `display:block !important` renders at 1280x90 and a
     node appended to <html> at 1280x60, both landing in the printed sheet.
     CSS cannot win that cascade, so the hide is inline, at the same priority,
     and unwound when the dialog closes.

     It lives in header.js because header.js loads on every page: the five
     print surfaces (printables, cursive, kana, huruf and the dead
     bubbleExplorer) would otherwise each carry their own copy, and a second
     copy of this logic would drift from the first -- the failure CLAUDE.md
     documents repeatedly. Callers pass the element to KEEP visible. */
  var printHidden = [];
  function hideForPrint(keep) {
    printHidden = [];
    function hide(node) {
      if (!node || node === keep) return;
      if (keep && node.contains && node.contains(keep)) return;
      var tag = node.tagName;
      if (tag === "HEAD" || tag === "SCRIPT" || tag === "STYLE" || tag === "LINK" || tag === "TITLE" || tag === "META") return;
      printHidden.push([node, node.style.getPropertyValue("display"), node.style.getPropertyPriority("display")]);
      node.style.setProperty("display", "none", "important");
    }
    Array.prototype.forEach.call(document.body.children, hide);
    Array.prototype.forEach.call(document.documentElement.children, hide);
  }
  function restorePrint() {
    printHidden.forEach(function (row) {
      if (row[1]) row[0].style.setProperty("display", row[1], row[2]);
      else row[0].style.removeProperty("display");
    });
    printHidden = [];
  }

  /* @browse-events:begin */
  /* Browse events: the kaomoji hub's "browse by mood" links, and the /library/
     directory's filter chips and search box. Every payload is a pure function
     of catalogue values and counts, so a test can assert what leaves the page
     without a browser. Every key is always present (undefined clears it): GTM's
     data layer keeps a key's last value.

     What is deliberately NOT sent: anything a visitor typed, except the
     library search term, which follows the site_search policy (trimmed, at most
     100 characters). A filter value is a chip label from the page's own
     controlled vocabulary, never free text. */
  const BROWSE_SETTLE_MS = 800;
  const browseTimers = {};

  // `groupIndex` is the 1-based position of the link's list among the
  // .kao-mood-links lists on the hub (the same order on every locale hub).
  function moodIndexClickPayload(destinationPath, groupIndex) {
    return {
      event: "kaomoji_mood_index_click",
      destination_path: String(destinationPath || "").slice(0, 200),
      mood_group: groupIndex > 0 ? groupIndex : undefined
    };
  }

  function libraryFilterPayload(filterType, filterValue, resultCount) {
    return {
      event: "library_filter",
      filter_type: filterType,
      filter_value: filterValue,
      result_count: resultCount
    };
  }

  function librarySearchPayload(term, resultCount) {
    return {
      event: "library_search",
      search_term: String(term || "").trim().slice(0, 100),
      result_count: resultCount
    };
  }

  // One row per settled change: a later change within the window replaces the
  // pending one, so a run of chip clicks or keystrokes records its end state.
  function pushSettled(payload) {
    clearTimeout(browseTimers[payload.event]);
    browseTimers[payload.event] = setTimeout(function () {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push(payload);
    }, BROWSE_SETTLE_MS);
  }

  // `value` is the chip label, or "none" when the chip was switched off or the
  // filters were cleared (then `type` is "all" for a clear).
  function trackLibraryFilter(type, value, resultCount) {
    pushSettled(libraryFilterPayload(type, value, resultCount));
  }

  // A search box cleared to nothing is not a search: it cancels what was pending.
  function trackLibrarySearch(term, resultCount) {
    const payload = librarySearchPayload(term, resultCount);
    if (!payload.search_term) {
      clearTimeout(browseTimers[payload.event]);
      return;
    }
    pushSettled(payload);
  }
  /* @browse-events:end */

  var ns = (window.UltraTextGen = window.UltraTextGen || {});
  ns.hideForPrint = hideForPrint;

  /* A tool that confirms a copy only by swapping its button's label tells a
     screen reader nothing. It passes the same localized label here, once the
     clipboard has answered. One hidden polite region, created on first use;
     emptied first so a second "Copied" is announced again. */
  var announceEl = null;
  var announceTimer = null;
  ns.announce = function (message) {
    var text = String(message || "").replace(/^[\u2713\u2717]\s*/, "");
    if (!text) return;
    if (!announceEl) {
      announceEl = document.createElement("div");
      announceEl.className = "sr-only";
      announceEl.setAttribute("role", "status");
      announceEl.setAttribute("aria-live", "polite");
      announceEl.setAttribute("aria-atomic", "true");
      document.body.appendChild(announceEl);
    }
    announceEl.textContent = "";
    clearTimeout(announceTimer);
    announceTimer = setTimeout(function () { announceEl.textContent = text; }, 50);
  };

  /* Rebuild a results grid without destroying the Auto Ads units placed in it.
     Lives here, not in script.js, because several generators that rebuild a
     grid on every keystroke (tattoo, scroll, repeat, decorator, events,
     cursive, vertical, the Korean romanizer) do not all load script.js.
     script.js keeps its own clearGridKeepingAds/appendAroundAds for the style
     grids; both implement the same rule: an ad node is never detached, so a
     filled iframe is not reloaded, and the new cards are seated around it at
     the same ordinal position. `build()` appends however it likes. */
  function isAutoPlacedAd(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.classList.contains("google-auto-placed")) return true;
    return node.tagName === "INS" && node.classList.contains("adsbygoogle");
  }
  function rebuildGridKeepingAds(grid, build) {
    var kept = [];
    var seen = 0;
    Array.prototype.slice.call(grid.childNodes).forEach(function (child) {
      if (isAutoPlacedAd(child)) {
        kept.push({ node: child, before: seen });
      } else {
        if (child.nodeType === 1) seen += 1;
        grid.removeChild(child);
      }
    });
    build();
    if (!kept.length) return;
    var keptNodes = kept.map(function (k) { return k.node; });
    var fresh = Array.prototype.slice.call(grid.childNodes).filter(function (n) { return keptNodes.indexOf(n) === -1; });
    fresh.forEach(function (n) { grid.removeChild(n); });
    // Position counts elements only (as the kept ordinals do): a template's
    // whitespace text nodes are not cards and must not shift the ad.
    var k = 0;
    var elementIndex = 0;
    fresh.forEach(function (node) {
      while (k < kept.length && kept[k].before <= elementIndex) k += 1;
      grid.insertBefore(node, k < kept.length ? kept[k].node : null);
      if (node.nodeType === 1) elementIndex += 1;
    });
  }
  ns.rebuildGridKeepingAds = rebuildGridKeepingAds;

  /* ---- Active state for assistive technology ------------------------------
     Dozens of chips, tabs and pickers show which one is on with a CSS class
     only (.active, .is-active, .selected, .is-selected), so a screen reader
     hears "button" for every one and cannot tell which is chosen. This mirrors
     that class into the right attribute after each interaction, in one place:
       role="tab"    -> aria-selected
       role="radio"  -> aria-checked
       any other button -> aria-pressed
       .faq-question -> aria-expanded, from the .open on its .faq-item
     A group is the buttons that share a parent and the same class once the
     state classes are removed, and only a group in which something is
     currently active is touched, so a row of Copy buttons is never marked.
     A control that already carries its own attribute (the Save star, the
     format and safe-mode chips, the dark-mode button) is left to its owner;
     what this sets carries data-utg-aria so it can always be re-synced. */
  var ACTIVE_TOKENS = ["active", "is-active", "selected", "is-selected"];
  // Layout-only classes that must not split a group (a tab folded under
  // "More" is still one of the same tabs).
  var LAYOUT_TOKENS = ["hidden-category"];
  function stateFree(el) {
    return Array.prototype.filter.call(el.classList, function (c) {
      return ACTIVE_TOKENS.indexOf(c) === -1 && LAYOUT_TOKENS.indexOf(c) === -1;
    }).join(" ");
  }
  function isActiveEl(el) {
    for (var i = 0; i < ACTIVE_TOKENS.length; i++) if (el.classList.contains(ACTIVE_TOKENS[i])) return true;
    return false;
  }
  function ariaAttrFor(el) {
    var role = el.getAttribute("role");
    return role === "tab" ? "aria-selected" : role === "radio" ? "aria-checked" : "aria-pressed";
  }
  function syncGroup(parent) {
    var buttons = Array.prototype.filter.call(parent.children, function (c) {
      return c.tagName === "BUTTON" || c.getAttribute("role") === "tab" || c.getAttribute("role") === "radio";
    });
    if (buttons.length < 2) return;
    var byShape = {};
    buttons.forEach(function (b) { (byShape[stateFree(b)] = byShape[stateFree(b)] || []).push(b); });
    Object.keys(byShape).forEach(function (shape) {
      var group = byShape[shape];
      if (group.length < 2) return;
      var marked = group.some(function (b) { return b.hasAttribute("data-utg-aria"); });
      if (!marked && !group.some(isActiveEl)) return;
      group.forEach(function (b) {
        var attr = ariaAttrFor(b);
        if (b.hasAttribute(attr) && !b.hasAttribute("data-utg-aria")) return; // owned elsewhere
        b.setAttribute(attr, isActiveEl(b) ? "true" : "false");
        b.setAttribute("data-utg-aria", "1");
      });
    });
  }
  function syncFaq() {
    Array.prototype.forEach.call(document.querySelectorAll(".faq-question"), function (q) {
      var item = q.closest(".faq-item") || q.parentElement;
      if (item) q.setAttribute("aria-expanded", item.classList.contains("open") ? "true" : "false");
    });
  }
  function syncActiveState() {
    var parents = [];
    Array.prototype.forEach.call(
      document.querySelectorAll(".active, .is-active, .selected, .is-selected, [data-utg-aria]"),
      function (el) {
        var p = el.parentElement;
        if (p && parents.indexOf(p) === -1 && (el.tagName === "BUTTON" || el.hasAttribute("role"))) parents.push(p);
      }
    );
    parents.forEach(syncGroup);
    syncFaq();
  }
  ns.syncActiveState = syncActiveState;
  function initializeActiveStateSync() {
    // After a click every handler on the page has already changed its classes.
    document.addEventListener("click", function () { setTimeout(syncActiveState, 0); });
    document.addEventListener("utg:i18nready", function () { setTimeout(syncActiveState, 0); });
    if (document.readyState === "complete") syncActiveState();
    else window.addEventListener("load", function () { setTimeout(syncActiveState, 0); });
  }
  ns.restorePrint = restorePrint;
  ns.copyIdentity = copyIdentity;
  ns.trackCopy = trackCopy;
  ns.trackOutputDownload = trackOutputDownload;
  ns.trackPrintable = trackPrintable;
  ns.trackPrintableEvent = trackPrintableEvent;
  ns.printableCredit = printableCredit;
  ns.trackLibraryFilter = trackLibraryFilter;
  ns.trackLibrarySearch = trackLibrarySearch;

  function initializeCtaTracking() {
    document.addEventListener("click", function (evt) {
      var link = evt.target && evt.target.closest && evt.target.closest(CTA_SELECTOR);
      if (!link || !link.getAttribute("href")) return;
      var href = link.getAttribute("href");
      // A link that carries the visitor's text in its query string records
      // the destination path only: visitors type names.
      if (link.hasAttribute("data-cta-path-only")) href = href.split(/[?#]/)[0];
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: "cta_click",
        cta_href: href,
        cta_destination_type: ctaDestinationType(href),
        cta_text: ((link.querySelector(".event-handoff-title") || link).textContent || "").trim().slice(0, 80),
        cta_source_family: ctaSourceFamily(),
        cta_source_locale: detectLocale(),
        cta_source_path: window.location.pathname
      });
    }, false);
  }

  /* Printables cluster navigation. The 2026-09-10 review could not say
     whether a visitor who lands on a hub or a per-letter page ever reaches
     a second printable, because nothing recorded the click. Only the
     printables' own link surfaces are watched (hub cards, sibling cards,
     the A-Z strip, prev/next, chips, related cards, the "same word, another
     sheet" row); header nav and footer are the site's
     shared chrome and stay under cta_click / plain page_view. The row's links
     carry the typed name in ?name=, so their href is recorded without the
     query: the event says which sheet was opened, never for whom. */
  var PRINTABLE_NAV_SELECTOR = ".printable-card a[href], a.printable-card[href], .pt-az-link[href], a[rel=\"next\"][href], a[rel=\"prev\"][href], .pt-chip[href], .related-page-card a[href], a.related-page-card[href], a.pt-carry-link[href]";
  function printableNavKind(link) {
    // The "same word, another sheet" row. Its href carries the typed name.
    if (link.matches(".pt-carry-link")) return "name_carry";
    if (link.matches(".pt-az-link")) return "az_strip";
    if (link.matches("a[rel=\"next\"], a[rel=\"prev\"]")) return link.getAttribute("rel");
    if (link.matches(".pt-chip")) return "chip";
    // The "Next step" block reuses the related card, so it is told apart by
    // its section; otherwise its clicks would merge into the related row.
    if (link.closest(".next-step")) return "next_step";
    if (link.matches(".related-page-card, .related-page-card a")) return "related_card";
    // The same .printable-card, placed at the foot of a family page to name
    // its sibling printables. Without this it would count as a hub click.
    if (link.closest(".pt-siblings")) return "sibling_card";
    return "hub_card";
  }
  /* The printables directory in each language, as the site actually names it.
     The list used to carry "druckvorlagen", which no page has ever used, and it
     missed five real ones, so printable_nav never fired on the German, Italian,
     Japanese, Dutch or Turkish printables. header.test.js checks it against
     every page that loads a js/printables/ script. */
  const PRINTABLES_PATH_RE = /\/(printables|zum-ausdrucken|imprimibles|imprimables|da-stampare|purinto|om-uit-te-printen|do-druku|imprimiveis|yazdirilabilir)\//;
  function initializePrintableNavTracking() {
    if (!PRINTABLES_PATH_RE.test(window.location.pathname || "")) return;
    document.addEventListener("click", function (evt) {
      var link = evt.target && evt.target.closest && evt.target.closest(PRINTABLE_NAV_SELECTOR);
      if (!link) return;
      var href = link.getAttribute("href");
      if (!href || href.charAt(0) === "#") return;
      // A carry link's query is the visitor's typed name: record the page only.
      if (link.matches(".pt-carry-link")) href = href.split("?")[0];
      trackPrintableEvent("printable_nav", {
        printable_nav_kind: printableNavKind(link),
        printable_nav_href: href
      });
    }, false);
  }

  /* @library-nav:begin */
  /* Library contextual links: which Related card or section pointer a reader
     on a library page followed, and to where. printable_nav already answers
     this for printables; library pages recorded nothing. One row per click,
     carrying the kind and the destination path only: never the link text,
     never a query string or fragment.

     A Related card is an a.compare-card. A section pointer ("See every angry
     kaomoji →") has no class of its own: the spec generator renders it as the
     last paragraph of its section, <p class="u-secondary-tight"><a>… →</a></p>,
     the same paragraph class as the section intro, whose prose links must not
     count. So a pointer is a link directly in a section's last paragraph whose
     text ends in the arrow. That reads the markup already on every page, so
     no page is regenerated for it. */
  const LIBRARY_PATH_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?library\//;
  function libraryNavKind(link) {
    if (link.matches("a.compare-card")) return "related_card";
    var p = link.parentElement;
    if (!p || !p.matches("section > p.u-secondary-tight:last-child")) return null;
    return /[←→]\s*$/.test(link.textContent || "") ? "section_pointer" : null;
  }
  function libraryNavPayload(kind, destinationPath) {
    return {
      event: "library_nav",
      library_nav_kind: kind,
      library_nav_href: String(destinationPath || "").slice(0, 200)
    };
  }
  /* @library-nav:end */
  function initializeLibraryNavTracking() {
    if (!LIBRARY_PATH_RE.test(window.location.pathname || "")) return;
    document.addEventListener("click", function (evt) {
      var link = evt.target && evt.target.closest && evt.target.closest("a[href]");
      if (!link) return;
      var kind = libraryNavKind(link);
      if (!kind) return;
      var href = link.getAttribute("href") || "";
      // Same-site navigation only: an in-page anchor or another site is not a
      // library link, and link.pathname drops the query and fragment.
      if (href.charAt(0) === "#" || link.origin !== window.location.origin) return;
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push(libraryNavPayload(kind, link.pathname));
    }, false);
  }

  function initializeKaomojiMoodIndexTracking() {
    document.addEventListener("click", function (evt) {
      const link = evt.target && evt.target.closest && evt.target.closest(".kao-mood-links a[href]");
      if (!link) return;
      const lists = document.querySelectorAll(".kao-mood-links");
      const group = Array.prototype.indexOf.call(lists, link.closest(".kao-mood-links")) + 1;
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push(moodIndexClickPayload(link.pathname, group));
    }, false);
  }

  /* @return-loader:begin */
  /* Return loader. The return module (js/return/) loads the way site search
     does: off the critical path, from this one hook instead of a script tag
     on every page. After the window load event and then an idle moment, it
     injects one small config file, once; that file decides whether anything
     else loads, and it ships switched on. This loader knows nothing about
     pilots, arms or offers, and it is the same on every page.

     Until the module arrives, the success signals (utg:action from the
     trackers above and from share-core.js, utg:savedchange from the saved
     store) wait in a short buffer, newest kept, so an action taken before
     the module loaded still counts once it does. return-core.js drains it.
     A buffered entry keeps fixed vocabulary only: an action's name, method,
     surface, format, destination and intent flag, or a saved change's op,
     item type and count. Never text, a label, a record or a URL.

     Nothing at all on the 404 page (served at any URL, so it is recognised
     by its markup), inside an embed widget, or in a page framed by another
     page. Exposes ns.returnBuffer and ns.returnConfigRequested, nothing
     else.

     The loader ships switched on as well (RETURN_LOADER_ON). Off, it
     returns before it does anything: no buffer, no listener, no idle work,
     no request and no element. emitAction still dispatches utg:action after
     each copy, download and print row; nothing listens to it while this
     switch is off. */

  // Master switch. Turning the module on is two flips in one owner PR: this
  // constant and `enabled` in js/return/return-config.js. Each is inert
  // alone: the loader on with the config off loads the config file and
  // stops there, and the config on with the loader off is never loaded.
  // Flipping this one back alone stops the module on every page. A half
  // flip fails silently, so after deploy check on a pilot page that
  // UltraTextGen.returnConfig.enabled === true and
  // UltraTextGen.returnMode === "full".
  const RETURN_LOADER_ON = true;
  // Browser tests force the loader on by setting window.__UTG_RETURN_TEST__
  // before this file runs. The test is the one return-config.js applies to
  // the same hook (a plain object, not an array), so the two always agree.
  function returnLoaderForced() {
    try {
      const hook = window.__UTG_RETURN_TEST__;
      return !!hook && typeof hook === "object" && !Array.isArray(hook);
    } catch (e) {
      return false; // a hook whose read throws is no hook
    }
  }
  const RETURN_BUFFER_MAX = 20;
  const RETURN_CONFIG_SRC = "/js/return/return-config.js";
  const RETURN_ACTION_KEYS = ["action", "method", "surface", "format", "destination", "intent"];
  const RETURN_SAVED_KEYS = ["op", "itemType", "count"];
  function returnLoaderSkipped() {
    try {
      if (window.top !== window) return true;
    } catch (e) {
      return true; // a parent on another origin refused the read: framed
    }
    if (document.body && document.body.classList.contains("embed-widget-body")) return true;
    return !!document.querySelector("main.notfound-page");
  }
  function bufferReturnEntry(type, detail, keys) {
    const buf = ns.returnBuffer;
    if (!Array.isArray(buf) || !detail || typeof detail !== "object") return;
    const d = {};
    keys.forEach(function (k) {
      const v = detail[k];
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") d[k] = v;
    });
    buf.push({ type: type, d: d, t: Date.now() });
    if (buf.length > RETURN_BUFFER_MAX) buf.splice(0, buf.length - RETURN_BUFFER_MAX);
  }
  function initializeReturnLoader() {
    if (!RETURN_LOADER_ON && !returnLoaderForced()) return;
    if (ns.returnBuffer || returnLoaderSkipped()) return;
    ns.returnBuffer = [];
    document.addEventListener("utg:action", function (e) {
      bufferReturnEntry("action", e && e.detail, RETURN_ACTION_KEYS);
    });
    document.addEventListener("utg:savedchange", function (e) {
      bufferReturnEntry("saved", e && e.detail, RETURN_SAVED_KEYS);
    });
    function start() {
      // Checked again here: on a page where this file runs while the HTML is
      // still being parsed, the 404 markup did not exist yet at boot.
      if (ns.returnConfigRequested || returnLoaderSkipped()) return;
      ns.returnConfigRequested = true;
      const s = document.createElement("script");
      s.src = RETURN_CONFIG_SRC;
      s.async = true;
      // A failed load clears the flag, as site search does; nothing here
      // retries it on its own.
      s.onerror = function () { ns.returnConfigRequested = false; };
      document.head.appendChild(s);
    }
    function whenIdle() {
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(start, { timeout: 3000 });
      else setTimeout(start, 1500);
    }
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
  }
  /* @return-loader:end */

  if (document.body) {
    initializeSharedHeader();
    initializeCtaTracking();
    initializePrintableNavTracking();
    initializeLibraryNavTracking();
    initializeKaomojiMoodIndexTracking();
    initializeActiveStateSync();
    initializeReturnLoader();
  } else {
    document.addEventListener("DOMContentLoaded", function () {
      initializeSharedHeader();
      initializeCtaTracking();
      initializePrintableNavTracking();
      initializeLibraryNavTracking();
      initializeKaomojiMoodIndexTracking();
      initializeActiveStateSync();
      initializeReturnLoader();
    });
  }

  /* Share's "Link copied" or "Failed" replaces the label inside a button whose
     aria-label names it, so a screen reader hears nothing. Say the new label
     once the button is marked with its outcome. Capture phase: the watch starts
     before share-core.js handles the same click. */
  document.addEventListener("click", function (e) {
    const btn = e.target && e.target.closest ? e.target.closest(".share-result-btn") : null;
    const label = btn ? btn.querySelector(".share-result-label") : null;
    if (!label || typeof MutationObserver !== "function") return;
    const watch = new MutationObserver(function () {
      if (!btn.classList.contains("copied") && !btn.classList.contains("share-error")) return;
      watch.disconnect();
      ns.announce(label.textContent);
    });
    watch.observe(label, { childList: true, characterData: true, subtree: true });
    setTimeout(function () { watch.disconnect(); }, 10000);
  }, true);

  /* A wide table scrolls inside its wrapper, and not every browser lets the
     keyboard reach a scroller. A wrapper gets a Tab stop only while its table
     overflows, named from the caption or the section heading. */
  function syncScrollableTables() {
    document.querySelectorAll(".data-table-wrap, .comparison-table-wrap").forEach(function (wrap) {
      const overflows = wrap.scrollWidth > wrap.clientWidth + 1;
      if (overflows && !wrap.hasAttribute("tabindex")) {
        wrap.setAttribute("tabindex", "0");
        wrap.setAttribute("data-utg-scroll", "");
        const section = wrap.closest("section, article");
        const title = wrap.querySelector("caption") || (section && section.querySelector("h2, h3"));
        const name = title ? title.textContent.trim() : "";
        if (name) {
          wrap.setAttribute("role", "region");
          wrap.setAttribute("aria-label", name);
        }
      } else if (!overflows && wrap.hasAttribute("data-utg-scroll")) {
        ["tabindex", "role", "aria-label", "data-utg-scroll"].forEach(function (a) { wrap.removeAttribute(a); });
      }
    });
  }
  let tableSyncTimer = null;
  window.addEventListener("load", syncScrollableTables);
  window.addEventListener("resize", function () {
    clearTimeout(tableSyncTimer);
    tableSyncTimer = setTimeout(syncScrollableTables, 200);
  });
})();
