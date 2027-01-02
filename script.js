/* ==========================================================================
   UltraTextGen — script.js (UI + DOM)
   Requires:
   1) styles.js (window.textStyles, window.UI_CATEGORIES, etc.)
   2) renderer.js (window.UltraTextGenRender)
   ========================================================================== */

(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // Clipboard write with the textarea fallback. navigator.clipboard is missing
  // outside a secure context and rejects when the browser denies the
  // permission (some in-app browsers, sandboxed frames). Both copy buttons
  // below used to give up there, so the site's main job failed on exactly the
  // browsers least able to help. Resolves on a copy, rejects when neither
  // path wrote anything, so callers keep their success-only feedback.
  // While the fallback runs, the browser fires a native "copy" event; the
  // manual-copy listener below skips it, so one press records one row. Focus
  // goes back to the button the visitor pressed.
  let programmaticCopy = false;
  function writeClipboard(text) {
    const legacy = () => {
      const focused = document.activeElement;
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "absolute";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      programmaticCopy = true;
      try { ok = !!document.execCommand("copy"); } catch (e) { ok = false; }
      programmaticCopy = false;
      document.body.removeChild(ta);
      if (focused && typeof focused.focus === "function") focused.focus();
      return ok ? Promise.resolve() : Promise.reject(new Error("copy refused"));
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(legacy);
    }
    return legacy();
  }

  // Shared namespace (also owned by game-rules.js / symbol-explorer.js). Used
  // to bridge the live decoration ("flair") state to the game name-checker.
  const UTG = (window.UltraTextGen = window.UltraTextGen || {});
  // The one clipboard path: resolves only when the text reached the
  // clipboard, rejects when neither writeText nor execCommand did. Shared so
  // standalone widgets (decorations-showcase.js) confirm a copy on the same
  // terms as the style cards instead of on intent.
  UTG.writeClipboard = writeClipboard;

  const stylesRegistry = window.textStyles || {};
  const Render = window.UltraTextGenRender;

  if (!Render || typeof Render.renderAny !== "function") {
    console.error("renderer.js is missing or UltraTextGenRender.renderAny is not available.");
  }
  if (!stylesRegistry || Object.keys(stylesRegistry).length === 0) {
    console.error("styles.js is missing or window.textStyles is empty.");
  }

  /* ===================
     UI strings (localized by <html lang>)
     =================== */
  const UI_STRINGS = {
    en: { copy: "Copy", copied: "✓ Copied", failed: "✗ Failed", copyTitle: "Copy to clipboard",
          save: "Save", saved: "Saved", saveTitle: "Save this style", unsaveTitle: "Remove from saved styles",
          empty: "Type something above...",
          noStyles: "No styles found. Try a different filter or search term." },
    pt: { copy: "Copiar", copied: "✓ Copiado", failed: "✗ Falhou", copyTitle: "Copiar para a área de transferência",
          save: "Salvar", saved: "Salvo", saveTitle: "Salvar este estilo", unsaveTitle: "Remover dos estilos salvos",
          empty: "Digite algo aí em cima...",
          noStyles: "Nenhum estilo encontrado. Tente outro filtro ou termo de busca." },
    id: { copy: "Salin", copied: "✓ Tersalin", failed: "✗ Gagal", copyTitle: "Salin ke papan klip",
          save: "Simpan", saved: "Tersimpan", saveTitle: "Simpan gaya ini", unsaveTitle: "Hapus dari gaya tersimpan",
          empty: "Ketik sesuatu di atas...",
          noStyles: "Tidak ada gaya yang ditemukan. Coba filter atau kata kunci lain." },
    tr: { copy: "Kopyala", copied: "✓ Kopyalandı", failed: "✗ Başarısız", copyTitle: "Panoya kopyala",
          save: "Kaydet", saved: "Kaydedildi", saveTitle: "Bu stili kaydet", unsaveTitle: "Kayıtlı stillerden çıkar",
          empty: "Yukarıya bir şeyler yaz...",
          noStyles: "Stil bulunamadı. Başka bir filtre veya arama terimi dene." },
    fr: { copy: "Copier", copied: "✓ Copié", failed: "✗ Échec", copyTitle: "Copier dans le presse-papiers",
          save: "Enregistrer", saved: "Enregistré", saveTitle: "Enregistrer ce style", unsaveTitle: "Retirer des styles enregistrés",
          empty: "Tape quelque chose au-dessus…",
          noStyles: "Aucun style trouvé. Essaie un autre filtre ou terme de recherche." },
    nl: { copy: "Kopieer", copied: "✓ Gekopieerd", failed: "✗ Mislukt", copyTitle: "Kopiëren naar klembord",
          save: "Bewaar", saved: "Bewaard", saveTitle: "Bewaar deze stijl", unsaveTitle: "Verwijder uit bewaarde stijlen",
          empty: "Typ hierboven iets…",
          noStyles: "Geen stijlen gevonden. Probeer een ander filter of zoekwoord." },
    es: { copy: "Copiar", copied: "✓ Copiado", failed: "✗ Falló", copyTitle: "Copiar al portapapeles",
          save: "Guardar", saved: "Guardado", saveTitle: "Guardar este estilo", unsaveTitle: "Quitar de los estilos guardados",
          empty: "Escribe algo arriba...",
          noStyles: "No se encontraron estilos. Prueba otro filtro o término de búsqueda." },
    de: { copy: "Kopieren", copied: "✓ Kopiert", failed: "✗ Fehlgeschlagen", copyTitle: "In die Zwischenablage kopieren",
          save: "Speichern", saved: "Gespeichert", saveTitle: "Diesen Stil speichern", unsaveTitle: "Aus gespeicherten Stilen entfernen",
          empty: "Tipp oben etwas ein...",
          noStyles: "Keine Stile gefunden. Probiere einen anderen Filter oder Suchbegriff." },
    it: { copy: "Copia", copied: "✓ Copiato", failed: "✗ Errore", copyTitle: "Copia negli appunti",
          save: "Salva", saved: "Salvato", saveTitle: "Salva questo stile", unsaveTitle: "Rimuovi dagli stili salvati",
          empty: "Scrivi qualcosa qui sopra...",
          noStyles: "Nessuno stile trovato. Prova un altro filtro o termine di ricerca." },
    pl: { copy: "Kopiuj", copied: "✓ Skopiowano", failed: "✗ Błąd", copyTitle: "Kopiuj do schowka",
          save: "Zapisz", saved: "Zapisano", saveTitle: "Zapisz ten styl", unsaveTitle: "Usuń z zapisanych stylów",
          empty: "Wpisz coś powyżej...",
          noStyles: "Nie znaleziono stylów. Spróbuj innego filtra lub hasła." },
    vi: { copy: "Sao chép", copied: "✓ Đã sao chép", failed: "✗ Thất bại", copyTitle: "Sao chép vào bộ nhớ tạm",
          save: "Lưu", saved: "Đã lưu", saveTitle: "Lưu kiểu chữ này", unsaveTitle: "Xóa khỏi kiểu chữ đã lưu",
          empty: "Nhập gì đó ở trên...",
          noStyles: "Không tìm thấy kiểu chữ nào. Thử bộ lọc hoặc từ khóa khác." }
  };
  const PAGE_LANG = (document.documentElement.lang || "en").slice(0, 2).toLowerCase();

  // The sample word inside the decoration chips ("★ text ★"), by page language.
  // Preview only: what is applied to the visitor's text is prefix + suffix.
  const PREVIEW_WORDS = { es: "texto", pt: "texto", fr: "texte", de: "Text", it: "testo", nl: "tekst", pl: "tekst", da: "tekst", sv: "text", no: "tekst", bs: "tekst", hr: "tekst", sr: "tekst", cs: "text", sk: "text", ro: "text", hu: "szöveg", fi: "teksti", id: "teks", ms: "teks", tr: "metin", tl: "teksto", vi: "chữ", ru: "текст", uk: "текст", kk: "мәтін", ar: "نص", hi: "टेक्स्ट", ja: "テキスト", ko: "텍스트", th: "ข้อความ", zh: "文字" };
  // Pages still ship aria-label="Clear input" in their markup.
  const CLEAR_INPUT_LABELS = { ar: "مسح النص", de: "Eingabe löschen", hr: "Obriši unos", id: "Hapus teks", it: "Cancella testo", ja: "入力をクリア", ko: "입력 지우기", nl: "Invoer wissen", no: "Tøm feltet", pl: "Wyczyść pole", sr: "Obriši unos", sv: "Rensa fältet", th: "ล้างข้อความ", tr: "Metni temizle", vi: "Xóa nội dung" };

  // Read a nested window.UTG_I18N.ui.<dot.path> value, falling back to the
  // given English default when the locale fetch hasn't resolved yet (or
  // doesn't cover this key). Same shape as i18n.js's own nested-value lookup
  // and as this file's existing getCategoryTabLabel() (see "RENDER:
  // Decorations" below) — this is the generalized version of that pattern,
  // used for every other hardcoded string in this file. getCategoryTabLabel
  // itself is left as its own hand-written lookup, untouched.
  // Icons live in share-core.js, this file's only source for them. Read
  // lazily through a getter object so load order between the two cannot
  // matter: an empty string renders a button with its label and no glyph,
  // never a crash.
  const ICONS = {
    get share() { return (UTG.icons && UTG.icons.share) || ""; },
    get link()  { return (UTG.icons && UTG.icons.link)  || ""; },
    get copy()  { return (UTG.icons && UTG.icons.copy)  || ""; },
    get image() { return (UTG.icons && UTG.icons.image) || ""; }
  };

  function uiText(path, fallback) {
    const i18n = window.UTG_I18N;
    if (!i18n || !i18n.ui) return fallback;
    const val = path.split(".").reduce((acc, key) => (acc != null ? acc[key] : undefined), i18n.ui);
    return val != null ? val : fallback;
  }

  // UI_STRINGS above is the older, per-locale copy/save button dictionary —
  // it only covers 11 of the ~28 supported locales. window.UTG_I18N.ui.copyButtons
  // (populated once i18n.js's locale fetch resolves, see i18n.js) is the
  // newer, fuller-coverage source; when present its keys are merged over the
  // UI_STRINGS fallback tier so the other locales get real translations too,
  // without breaking the ones that already work via the old dictionary.
  function computeStr() {
    const fallback = UI_STRINGS[PAGE_LANG] || UI_STRINGS.en;
    const i18n = window.UTG_I18N;
    const localized = i18n && i18n.ui && i18n.ui.copyButtons;
    return localized ? Object.assign({}, fallback, localized) : fallback;
  }
  let STR = computeStr();

 /* ===================
   DATA: Decorations
   =================== */
const DEFAULT_DECORATIONS = {
   symbols: [
    { text: "★ text ★", prefix: "★ ", suffix: " ★" },
    { text: "☆ text ☆", prefix: "☆ ", suffix: " ☆" },
    { text: "✦ text ✦", prefix: "✦ ", suffix: " ✦" },
    { text: "✧ text ✧", prefix: "✧ ", suffix: " ✧" },
    { text: "✫ text ✫", prefix: "✫ ", suffix: " ✫" },
    { text: "✭ text ✭", prefix: "✭ ", suffix: " ✭" },
    { text: "✮ text ✮", prefix: "✮ ", suffix: " ✮" },
    { text: "✯ text ✯", prefix: "✯ ", suffix: " ✯" },
    { text: "♥ text ♥", prefix: "♥ ", suffix: " ♥" },
    { text: "♠ text ♠", prefix: "♠ ", suffix: " ♠" },
    { text: "♣ text ♣", prefix: "♣ ", suffix: " ♣" },
    { text: "♦ text ♦", prefix: "♦ ", suffix: " ♦" },
    { text: "♡ text ♡", prefix: "♡ ", suffix: " ♡" },
    { text: "❣ text ❣", prefix: "❣ ", suffix: " ❣" },
    { text: "✿ text ✿", prefix: "✿ ", suffix: " ✿" },
    { text: "❂ text ❂", prefix: "❂ ", suffix: " ❂" },
    { text: "❄ text ❄", prefix: "❄ ", suffix: " ❄" },
    { text: "❆ text ❆", prefix: "❆ ", suffix: " ❆" },
    { text: "☀ text ☀", prefix: "☀ ", suffix: " ☀" },
    { text: "☾ text ☾", prefix: "☾ ", suffix: " ☾" },
    { text: "⚜ text ⚜", prefix: "⚜ ", suffix: " ⚜" },
    { text: "⚓ text ⚓", prefix: "⚓ ", suffix: " ⚓" },
    { text: "♪ text ♪", prefix: "♪ ", suffix: " ♪" },
    { text: "♫ text ♫", prefix: "♫ ", suffix: " ♫" },
    { text: "⚘ text ⚘", prefix: "⚘ ", suffix: " ⚘" }
  ],
   frames: [
    { text: "( text )", prefix: "( ", suffix: " )" },
    { text: "[ text ]", prefix: "[ ", suffix: " ]" },
    { text: "{ text }", prefix: "{ ", suffix: " }" },
    { text: "< text >", prefix: "< ", suffix: " >" },
    { text: "« text »", prefix: "« ", suffix: " »" },
    { text: "‹ text ›", prefix: "‹ ", suffix: " ›" },
    { text: "（ text ）", prefix: "（ ", suffix: " ）" },
    { text: "［ text ］", prefix: "［ ", suffix: " ］" },
    { text: "｛ text ｝", prefix: "｛ ", suffix: " ｝" },
    { text: "〔 text 〕", prefix: "〔 ", suffix: " 〕" },
    { text: "【 text 】", prefix: "【 ", suffix: " 】" },
    { text: "「 text 」", prefix: "「 ", suffix: " 」" },
    { text: "『 text 』", prefix: "『 ", suffix: " 』" },
    { text: "〖 text 〗", prefix: "〖 ", suffix: " 〗" },
    { text: "〘 text 〙", prefix: "〘 ", suffix: " 〙" },
    { text: "〚 text 〛", prefix: "〚 ", suffix: " 〛" },
    { text: "⟨ text ⟩", prefix: "⟨ ", suffix: " ⟩" },
    { text: "⟪ text ⟫", prefix: "⟪ ", suffix: " ⟫" },
    { text: "⟮ text ⟯", prefix: "⟮ ", suffix: " ⟯" },
    { text: "⸨ text ⸩", prefix: "⸨ ", suffix: " ⸩" }
  ],
   dividers: [
    { text: "═══ text ═══", prefix: "═══ ", suffix: " ═══" },
    { text: "━━━ text ━━━", prefix: "━━━ ", suffix: " ━━━" },
    { text: "─── text ───", prefix: "─── ", suffix: " ───" },
    { text: "••• text •••", prefix: "••• ", suffix: " •••" },
    { text: "··· text ···", prefix: "··· ", suffix: " ···" },
    { text: "— text —", prefix: "— ", suffix: " —" },
    { text: "≡ text ≡", prefix: "≡ ", suffix: " ≡" },
    { text: "✥ text ✥", prefix: "✥ ", suffix: " ✥" },
    { text: "❧ text ❧", prefix: "❧ ", suffix: " ❧" },
    { text: "༒ text ༒", prefix: "༒ ", suffix: " ༒" },
    { text: "〰 text 〰", prefix: "〰 ", suffix: " 〰" },
    { text: "❨ text ❩", prefix: "❨ ", suffix: " ❩" },
    { text: "❪ text ❫", prefix: "❪ ", suffix: " ❫" },
    { text: "❴ text ❵", prefix: "❴ ", suffix: " ❵" },
    { text: "❬ text ❭", prefix: "❬ ", suffix: " ❭" },
    { text: "❮ text ❯", prefix: "❮ ", suffix: " ❯" },
    { text: "❰ text ❱", prefix: "❰ ", suffix: " ❱" },
    { text: "❲ text ❳", prefix: "❲ ", suffix: " ❳" },
    { text: "【 text 】", prefix: "【 ", suffix: " 】" },
    { text: "〖 text 〗", prefix: "〖 ", suffix: " 〗" },
    { text: "『 text 』", prefix: "『 ", suffix: " 』" },
    { text: "〘 text 〙", prefix: "〘 ", suffix: " 〙" },
    { text: "〔 text 〕", prefix: "〔 ", suffix: " 〕" },
    { text: "༺ text ༻", prefix: "༺ ", suffix: " ༻" },
    { text: "༼ text ༽", prefix: "༼ ", suffix: " ༽" },
    { text: "꧁ text ꧂", prefix: "꧁ ", suffix: " ꧂" },
    { text: "▕ text ▏", prefix: "▕ ", suffix: " ▏" },
    { text: "▌ text ▐", prefix: "▌ ", suffix: " ▐" },
    { text: "❏ text ❏", prefix: "❏ ", suffix: " ❏" },
    { text: "❐ text ❐", prefix: "❐ ", suffix: " ❐" },
    { text: "❑ text ❑", prefix: "❑ ", suffix: " ❑" },
    { text: "❒ text ❒", prefix: "❒ ", suffix: " ❒" },
    { text: "▣ text ▣", prefix: "▣ ", suffix: " ▣" },
    { text: "⦋ text ⦌", prefix: "⦋ ", suffix: " ⦌" },
    { text: "⦍ text ⦎", prefix: "⦍ ", suffix: " ⦎" },
    { text: "⧘ text ⧙", prefix: "⧘ ", suffix: " ⧙" },
    { text: "⧚ text ⧛", prefix: "⧚ ", suffix: " ⧛" }
  ],
  arrows: [
    { text: "← text →", prefix: "← ", suffix: " →" },
    { text: "⇐ text ⇒", prefix: "⇐ ", suffix: " ⇒" },
    { text: "⇚ text ⇛", prefix: "⇚ ", suffix: " ⇛" },
    { text: "⇇ text ⇉", prefix: "⇇ ", suffix: " ⇉" },
    { text: "↞ text ↠", prefix: "↞ ", suffix: " ↠" },
    { text: "↢ text ↣", prefix: "↢ ", suffix: " ↣" },
    { text: "⇜ text ⇝", prefix: "⇜ ", suffix: " ⇝" },
    { text: "⟵ text ⟶", prefix: "⟵ ", suffix: " ⟶" },
    { text: "⟸ text ⟹", prefix: "⟸ ", suffix: " ⟹" },
    { text: "◄ text ►", prefix: "◄ ", suffix: " ►" },
    { text: "◁ text ▷", prefix: "◁ ", suffix: " ▷" },
    { text: "☚ text ☛", prefix: "☚ ", suffix: " ☛" },
    { text: "☜ text ☞", prefix: "☜ ", suffix: " ☞" },
    { text: "↼ text ⇀", prefix: "↼ ", suffix: " ⇀" },
    { text: "↽ text ⇁", prefix: "↽ ", suffix: " ⇁" },
    { text: "⮜ text ⮞", prefix: "⮜ ", suffix: " ⮞" },
    { text: "⇤ text ⇥", prefix: "⇤ ", suffix: " ⇥" },
    { text: "↩ text ↪", prefix: "↩ ", suffix: " ↪" },
    { text: "↺ text ↻", prefix: "↺ ", suffix: " ↻" },
    { text: "⥼ text ⥽", prefix: "⥼ ", suffix: " ⥽" }
  ],
  minimal: [
    { text: "• text •", prefix: "• ", suffix: " •" },
    { text: "· text ·", prefix: "· ", suffix: " ·" },
    { text: "° text °", prefix: "° ", suffix: " °" },
    { text: "⁕ text ⁕", prefix: "⁕ ", suffix: " ⁕" },
    { text: "† text †", prefix: "† ", suffix: " †" },
    { text: "‡ text ‡", prefix: "‡ ", suffix: " ‡" },
    { text: "○ text ○", prefix: "○ ", suffix: " ○" },
    { text: "◦ text ◦", prefix: "◦ ", suffix: " ◦" },
    { text: "＊ text ＊", prefix: "＊ ", suffix: " ＊" },
    { text: "⁓ text ⁓", prefix: "⁓ ", suffix: " ⁓" },
    { text: "⋆ text ⋆", prefix: "⋆ ", suffix: " ⋆" },
    { text: "» text «", prefix: "» ", suffix: " «" },
    { text: "› text ‹", prefix: "› ", suffix: " ‹" },
    { text: "¤ text ¤", prefix: "¤ ", suffix: " ¤" },
    { text: "§ text §", prefix: "§ ", suffix: " §" },
    { text: "¶ text ¶", prefix: "¶ ", suffix: " ¶" }
  ],
  emojis: [
    { text: "✨ text ✨", prefix: "✨ ", suffix: " ✨" },
    { text: "🔥 text 🔥", prefix: "🔥 ", suffix: " 🔥" },
    { text: "💫 text 💫", prefix: "💫 ", suffix: " 💫" },
    { text: "⭐ text ⭐", prefix: "⭐ ", suffix: " ⭐" },
    { text: "💖 text 💖", prefix: "💖 ", suffix: " 💖" },
    { text: "🌟 text 🌟", prefix: "🌟 ", suffix: " 🌟" },
    { text: "🦋 text 🦋", prefix: "🦋 ", suffix: " 🦋" },
    { text: "🌸 text 🌸", prefix: "🌸 ", suffix: " 🌸" },
    { text: "💎 text 💎", prefix: "💎 ", suffix: " 💎" },
    { text: "🎀 text 🎀", prefix: "🎀 ", suffix: " 🎀" },
    { text: "🌈 text 🌈", prefix: "🌈 ", suffix: " 🌈" },
    { text: "👑 text 👑", prefix: "👑 ", suffix: " 👑" },
    { text: "🐶 text 🐶", prefix: "🐶 ", suffix: " 🐶" },
    { text: "😎 text 😎", prefix: "😎 ", suffix: " 😎" },
    { text: "🥳 text 🥳", prefix: "🥳 ", suffix: " 🥳" },
    { text: "😍 text 😍", prefix: "😍 ", suffix: " 😍" },
    { text: "🦄 text 🦄", prefix: "🦄 ", suffix: " 🦄" },
    { text: "🍀 text 🍀", prefix: "🍀 ", suffix: " 🍀" },
    { text: "🌞 text 🌞", prefix: "🌞 ", suffix: " 🌞" },
    { text: "⚡ text ⚡", prefix: "⚡ ", suffix: " ⚡" },
    { text: "😃 text 😃", prefix: "😃 ", suffix: " 😃" },
    { text: "😂 text 😂", prefix: "😂 ", suffix: " 😂" },
    { text: "💜 text 💜", prefix: "💜 ", suffix: " 💜" },
    { text: "🤍 text 🤍", prefix: "🤍 ", suffix: " 🤍" }
  ],
     flags: [
    { text: "🇺🇸 text 🇺🇸", prefix: "🇺🇸 ", suffix: " 🇺🇸" },
    { text: "🇬🇧 text 🇬🇧", prefix: "🇬🇧 ", suffix: " 🇬🇧" },
    { text: "🇨🇦 text 🇨🇦", prefix: "🇨🇦 ", suffix: " 🇨🇦" },
    { text: "🇦🇺 text 🇦🇺", prefix: "🇦🇺 ", suffix: " 🇦🇺" },
    { text: "🇮🇳 text 🇮🇳", prefix: "🇮🇳 ", suffix: " 🇮🇳" },
    { text: "🇨🇳 text 🇨🇳", prefix: "🇨🇳 ", suffix: " 🇨🇳" },
    { text: "🇯🇵 text 🇯🇵", prefix: "🇯🇵 ", suffix: " 🇯🇵" },
    { text: "🇰🇷 text 🇰🇷", prefix: "🇰🇷 ", suffix: " 🇰🇷" },
    { text: "🇫🇷 text 🇫🇷", prefix: "🇫🇷 ", suffix: " 🇫🇷" },
    { text: "🇩🇪 text 🇩🇪", prefix: "🇩🇪 ", suffix: " 🇩🇪" },
    { text: "🇮🇹 text 🇮🇹", prefix: "🇮🇹 ", suffix: " 🇮🇹" },
    { text: "🇪🇸 text 🇪🇸", prefix: "🇪🇸 ", suffix: " 🇪🇸" },
    { text: "🇧🇷 text 🇧🇷", prefix: "🇧🇷 ", suffix: " 🇧🇷" },
    { text: "🇲🇽 text 🇲🇽", prefix: "🇲🇽 ", suffix: " 🇲🇽" },
    { text: "🇦🇷 text 🇦🇷", prefix: "🇦🇷 ", suffix: " 🇦🇷" },
    { text: "🇸🇬 text 🇸🇬", prefix: "🇸🇬 ", suffix: " 🇸🇬" },
    { text: "🇵🇭 text 🇵🇭", prefix: "🇵🇭 ", suffix: " 🇵🇭" },
    { text: "🇹🇭 text 🇹🇭", prefix: "🇹🇭 ", suffix: " 🇹🇭" },
    { text: "🇵🇸 text 🇵🇸", prefix: "🇵🇸 ", suffix: " 🇵🇸" }
  ]
};

// Page-specific decorations (window.UTG_DECORATIONS) are MERGED over the
// defaults rather than replacing them — so a game page can register one extra
// tab (e.g. `ff`) while keeping the Symbols / Minimal / Emoji defaults, with no
// duplicated data. Existing override pages are unaffected: their tab keys line
// up 1:1 with their own buttons, so the added default keys are simply
// unreachable, and any key they redefine (frames, dividers, minimal…) still
// wins because it is applied last.
if (PREVIEW_WORDS[PAGE_LANG]) {
  Object.keys(DEFAULT_DECORATIONS).forEach((tab) => {
    DEFAULT_DECORATIONS[tab].forEach((d) => {
      if (d.text === d.prefix + "text" + d.suffix) d.text = d.prefix + PREVIEW_WORDS[PAGE_LANG] + d.suffix;
    });
  });
}
const decorations = window.UTG_DECORATIONS
  ? Object.assign({}, DEFAULT_DECORATIONS, window.UTG_DECORATIONS)
  : DEFAULT_DECORATIONS;

  /* ===================
     STATE
     =================== */
  const currentFamily = (window.UTG_FAMILY || "all").toLowerCase();
  const currentGroup = (window.UTG_GROUP || "all").toLowerCase();
  
  // Category URL pattern for detecting category pages
  const CATEGORY_URL_PATTERN = /^\/category\/([^\/]+)\/?/;
  
  // Detect category from URL if on a category page
  const categoryMatch = window.location.pathname.match(CATEGORY_URL_PATTERN);
  // On family-scoped pages (window.UTG_FAMILY) the default "popular" category
  // may not intersect the family at all, leaving the grid empty on load —
  // start unfiltered there so the family's styles render immediately.
  let currentCategory = categoryMatch ? categoryMatch[1] : (currentFamily !== "all" ? null : "popular");
  
  // The tab the page opened on, set at init (after a ?style= link may have
  // cleared "popular").
  let initialCategory = currentCategory;
  // The page's curated slug list, read at init (page scripts that set one run
  // first). A page filter (context tab, mood tab, preset) puts another list in
  // window.UTG_FONT_SLUGS. Not read at first render: that can be a tab press.
  let initialSlugs = null;

  let currentDecoTab = window.UTG_DEFAULT_DECO_TAB || "symbols";
  let selectedDecoration = null;
  let searchQuery = "";
  let fontCategories = null;
  let categoryFontMap = {};

  // Saved styles (return-driving mechanic). The store itself moved to
  // /js/saved/saved-items.js (2026-09-05), which is typed — a saved font
  // style and a saved symbol are both records now — and shared with the
  // library and symbol pages. This file only ever wants the style-shaped
  // view of it, which is what savedStyleNames() returns.
  function savedStyleNames() {
    return UTG.saved ? UTG.saved.all("style").map((r) => r.value) : [];
  }

  // Emphasis scope — how much of the input gets styled. Persisted per device.
  //   'whole'      → style the entire input (default; best for bios/usernames)
  //   'first-line' → style only the first line, leave the rest plain text.
  //                  This is the accessibility-friendly pattern for social
  //                  posts: the hook stands out while the body stays plain
  //                  (readable by search and screen readers).
  // The visitor's text between reloads: this tab only, this page only.
  // Never the URL (see persistDraft in bindEvents).
  const DRAFT_KEY = "utg_draft:" + window.location.pathname;

  // A ?q= the page arrived with (a shared link) is read once at init. As soon
  // as the box no longer shows that text, the ?q= describes nothing the
  // visitor sees, so it leaves the address bar; ?style= and every other param
  // stay. A synthetic "input" that only re-renders (mood tabs) changes no text
  // and keeps it.
  function dropInboundQuery(current) {
    try {
      const params = new URLSearchParams(window.location.search);
      const inbound = params.get("q");
      if (inbound === null) return;
      // Init trims a long ?q= to the box's maxlength, so "unchanged" means
      // the box holds exactly that trimmed prefix.
      const max = el.mainInput && el.mainInput.maxLength > 0 ? el.mainInput.maxLength : 500;
      if (current && current === inbound.slice(0, max)) return;
      params.delete("q");
      const qs = params.toString();
      history.replaceState(history.state, "", window.location.pathname + (qs ? "?" + qs : "") + window.location.hash);
    } catch (err) { /* no history API: nothing to tidy */ }
  }

  const SCOPE_KEY = "utg_scope_pref";
  const SCOPE_VALUES = ["whole", "first-line"];
  let currentScope = loadScopePref();

  // Format marks — optional combining underline / strikethrough layered on top
  // of whatever style is generated. Opt-in per page via window.UTG_FORMAT_MARKS
  // so the control only surfaces where the job calls for it (e.g. the bold
  // italic page, where users explicitly search "bold italic underline").
  // Persisted per device so the choice survives reloads.
  const FORMAT_KEY = "utg_format_marks";
  let formatMarks = loadFormatMarks();

  // Safe mode (F2) — cross-device render-safety. Opt-in per device, default
  // OFF so the normal experience is untouched and nothing is classified until
  // a user turns it on. When on, every style card carries a badge saying
  // whether the style is likely to show as blank boxes (▯) for the *recipient*
  // — the "blank boxes for other people" frustration, distinct from the
  // existing device probe (which tests the visitor's OWN device).
  const SAFE_MODE_KEY = "utg_safe_mode";
  let safeMode = loadSafeMode();

  // Demo text rendered through every style while the input is empty, so the
  // first paint shows the whole catalog styled instead of placeholder rows.
  // Two lines on purpose: the first-line scope and heading use cases read
  // naturally. Precedence: window.UTG_DEMO_TEXT (per-page override, set by
  // some pages explicitly and must keep winning) → window.UTG_I18N.ui.demoText
  // (locale default) → hardcoded English (final fallback).
  function computeDemoText() {
    return window.UTG_DEMO_TEXT ||
      uiText("demoText", "Welcome to UltraTextGen.\nType anything. Make it ultra.");
  }
  let DEMO_TEXT = computeDemoText();

  // Per-style copy counts + last-used timestamps, persisted per device.
  // Most-copied styles float to the top of the grid on the next render.
  const USAGE_KEY = "utg_style_usage";
  let styleUsage = loadStyleUsage();

  // Result-level sharing — the URL identifies a creation as ?q=<input> +
  // ?style=<slug> (the registry's stable per-style slug, never a translated
  // display name). When a visitor arrives on such a link, sharedStyleName
  // holds the registry key of that style so its card can be emphasized.
  const SHARE_STYLE_PARAM = "style";
  let sharedStyleName = null;

  /* What a shared link must carry besides ?q= and ?style= for the recipient to
     see the same text: the frame, the underline / strikethrough layer and the
     first-line scope. Only settings that change the result are named; a link
     without one means the sender had it off. */
  function shareStateParams() {
    const state = {};
    if (selectedDecoration) state.frame = selectedDecoration.text;
    const marks = (formatMarks.underline ? "u" : "") + (formatMarks.strike ? "s" : "");
    if (marks) state.marks = marks;
    if (currentScope === "first-line" && el.mainInput && el.mainInput.value.indexOf("\n") !== -1) {
      state.scope = currentScope;
    }
    return state;
  }

  /* The read side, for a shared result (?q= with ?style=) only: the link
     decides these three, over whatever this device last used. Nothing is
     saved to the recipient's preferences here. */
  function restoreSharedState() {
    const params = new URLSearchParams(window.location.search);
    if (!params.get("q") || !params.get("style")) return;

    currentScope = params.get("scope") === "first-line" ? "first-line" : "whole";
    const marks = params.get("marks") || "";
    formatMarks = { underline: marks.indexOf("u") !== -1, strike: marks.indexOf("s") !== -1 };

    // A frame is accepted only when this page offers it; the raw value is
    // never rendered.
    const frame = params.get("frame");
    if (!frame) return;
    const buttons = $$(".decoration-tab");
    const tabs = [currentDecoTab].concat(buttons.map((b) => b.dataset.decoTab), Object.keys(decorations));
    for (const tab of tabs) {
      // Links shared before the preview word was localized carry "text".
      const match = (decorations[tab] || []).find((d) => d.text === frame || d.prefix + "text" + d.suffix === frame);
      if (!match) continue;
      selectedDecoration = match;
      currentDecoTab = tab;
      if (buttons.some((b) => b.dataset.decoTab === tab)) {
        buttons.forEach((b) => b.classList.toggle("active", b.dataset.decoTab === tab));
      }
      return;
    }
  }

  /* ===================
     ELEMENTS
     =================== */
  const el = {
    mainInput: $("#mainInput"),
    charCount: $("#charCount"),
    charCountWrapper: $("#charCountWrapper"),
    inputClearBtn: $("#inputClearBtn"),
    searchInput: $("#searchInput"),
    resultsGrid: $("#resultsGrid"),
    decorationGrid: $("#decorationGrid"),
    darkModeBtn: $("#darkModeBtn"),
    copyToast: $("#copyToast")
  };

  /* ===================
     HELPERS
     =================== */
  // Every caller writes the result inside a double-quoted attribute, and the
  // parser decodes entities there. Escaping only " let typed "&lt;3 &amp;"
  // reach the clipboard as "<3 &" (2026-11-08 audit): the card showed one
  // text and Copy delivered another. & goes first so nothing is escaped twice.
  function safeAttr(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  // Escape converted text before it lands in innerHTML. Styles that don't
  // remap ASCII (decorators, redact) pass < > & through verbatim, so a
  // crafted ?q= link could otherwise inject markup into every card.
  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function loadScopePref() {
    try {
      const saved = localStorage.getItem(SCOPE_KEY);
      return SCOPE_VALUES.indexOf(saved) !== -1 ? saved : "whole";
    } catch (err) {
      return "whole";
    }
  }

  function persistScopePref() {
    try {
      localStorage.setItem(SCOPE_KEY, currentScope);
    } catch (err) {
      // Storage may be unavailable — fail silently
    }
  }

  function loadFormatMarks() {
    const fallback = { underline: false, strike: false };
    try {
      const raw = localStorage.getItem(FORMAT_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== "object") return fallback;
      return { underline: !!parsed.underline, strike: !!parsed.strike };
    } catch (err) {
      return fallback;
    }
  }

  function persistFormatMarks() {
    try {
      localStorage.setItem(FORMAT_KEY, JSON.stringify(formatMarks));
    } catch (err) {
      // Storage may be unavailable — fail silently
    }
  }

  function loadSafeMode() {
    try {
      return localStorage.getItem(SAFE_MODE_KEY) === "true";
    } catch (err) {
      return false;
    }
  }

  function persistSafeMode() {
    try {
      localStorage.setItem(SAFE_MODE_KEY, safeMode ? "true" : "false");
    } catch (err) {
      // Storage may be unavailable — fail silently
    }
  }

  function loadStyleUsage() {
    try {
      const parsed = JSON.parse(localStorage.getItem(USAGE_KEY) || "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (err) {
      return {};
    }
  }

  function recordStyleUsage(name) {
    if (!name || !stylesRegistry[name]) return;
    const entry = styleUsage[name] || { c: 0, t: 0 };
    entry.c += 1;
    entry.t = Date.now();
    styleUsage[name] = entry;
    try {
      localStorage.setItem(USAGE_KEY, JSON.stringify(styleUsage));
    } catch (err) {
      // Storage may be unavailable — fail silently
    }
  }

  function usageCount(name) {
    return styleUsage[name] ? styleUsage[name].c || 0 : 0;
  }

  function usageLast(name) {
    return styleUsage[name] ? styleUsage[name].t || 0 : 0;
  }

  function isSaved(name) {
    return !!UTG.saved && UTG.saved.has("style", name);
  }

  // `want` is the state the visitor asked for: the opposite of what the
  // pressed control SHOWED. Never a flip of the store. A star painted before
  // another tab (or another surface on this page) saved the same style reads
  // "Save"; flipping the store from there removed the style the visitor had
  // just asked to keep. UTG.saved.set() is a no-op when storage already
  // matches, and the repaint below corrects the stale control either way.
  function setSaved(name, want) {
    // The registry guard stays: this page's unit of content is a style, and
    // only a real one may be saved from here. The store itself accepts other
    // types (a symbol, a collection) from the pages that own them.
    if (!name || !stylesRegistry[name] || !UTG.saved) return;
    // The saved grid is rebuilt below, which destroys the focused Save button
    // and drops a keyboard user to <body>; put focus on its replacement.
    // Compared by dataset, never by a selector built from the style name.
    const focused = document.activeElement && document.activeElement.closest
      ? document.activeElement.closest(".save-btn") : null;
    const inSaved = !!(focused && focused.closest("#savedGrid"));
    const paintsBefore = savedUiPaints;
    UTG.saved.set({ type: "style", value: name, label: name }, want);
    // A real change announces utg:savedchange, whose listener repaints. A
    // no-op (the store already matched) announces nothing, and the control
    // that was pressed is exactly the one that was stale.
    if (savedUiPaints === paintsBefore) syncSavedUi();
    if (focused) {
      const again = Array.prototype.filter.call(document.querySelectorAll(".save-btn"), (b) => b.dataset.style === name);
      const next = again.find((b) => !!b.closest("#savedGrid") === inSaved) || again[0];
      if (next) next.focus({ preventScroll: true });
    }
  }

  // Paint every Save control from the store, in place. The results grid is
  // not rebuilt for this: a rebuild costs every card and drops focus, and a
  // star is the only part of a card that depends on the saved state.
  function repaintSaveButtons() {
    $$(".save-btn").forEach((btn) => {
      const saved = isSaved(btn.dataset.style || "");
      btn.classList.toggle("is-saved", saved);
      btn.setAttribute("aria-pressed", String(saved));
      btn.title = saved ? STR.unsaveTitle : STR.saveTitle;
      const icon = $(".save-icon", btn);
      if (icon) icon.textContent = saved ? "★" : "☆";
      const label = $(".save-label", btn);
      if (label) label.textContent = saved ? STR.saved : STR.save;
    });
  }

  let savedUiPaints = 0;
  function syncSavedUi() {
    savedUiPaints += 1;
    renderSavedStyles();
    repaintSaveButtons();
  }

  // The store announces every change, including one made in another tab
  // (saved-items.js re-emits the storage event as utg:savedchange) or by
  // another surface on this page. Before this listener the generator only
  // repainted after its own clicks, so its stars went stale.
  document.addEventListener("utg:savedchange", syncSavedUi);

  // Grapheme splitter (native) keeps a base char and its combining marks
  // together, so interleave never slices an accent off its letter.
  const flairSeg =
    typeof Intl !== "undefined" && Intl.Segmenter
      ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
      : null;
  function graphemes(str) {
    return flairSeg ? Array.from(flairSeg.segment(str), (s) => s.segment) : Array.from(str);
  }

  // Kashida (tatweel, U+0640) is not a free separator: it lengthens the stroke
  // between two Arabic letters that already connect. Anywhere else (after alef,
  // dal, reh or waw, at a space, in Latin text or digits) it prints as a stray
  // dash. So it goes only where the letter before joins forward and the letter
  // after joins backward, and never between lam and alef, which form one shape.
  // The block between the markers is evaluated by script.kashida.test.js.
  /* @kashida:begin */
  const KASHIDA = "\u0640";
  // Arabic-script letters that connect to the following letter (dual-joining).
  const JOINS_FORWARD_RE = /^[\u0626\u0628\u062A-\u062E\u0633-\u063F\u0641-\u0647\u0649\u064A\u066E\u066F\u0678-\u0687\u069A-\u06BF\u06C1\u06C2\u06CC\u06CE\u06D0\u06D1\u06FA-\u06FC\u06FF]/;
  // Letters that connect to the preceding letter: every Arabic letter but hamza.
  const JOINS_BACKWARD_RE = /^(?![\u0621\u0640\u0674])(?=\p{L})[\u0622-\u064A\u066E-\u06D3\u06D5\u06EE\u06EF\u06FA-\u06FF]/u;
  const LAM_ALEF_RE = /^[\u0622\u0623\u0625\u0627\u0671]/;
  function addKashida(clusters) {
    return clusters
      .map((c, i) => {
        const next = clusters[i + 1];
        const joins =
          next !== undefined &&
          JOINS_FORWARD_RE.test(c) &&
          !c.includes("\u200C") && // a typed non-joiner stays a break
          JOINS_BACKWARD_RE.test(next) &&
          !(c.startsWith("\u0644") && LAM_ALEF_RE.test(next));
        return joins ? c + KASHIDA : c;
      })
      .join("");
  }
  /* @kashida:end */

  // Apply the selected flair to a rendered string.
  //   mode "wrap"       (default): prefix + text + suffix
  //   mode "space"      : also replace ASCII spaces with `fill` (an invisible
  //                       or decorative char) — for games that reject a plain
  //                       space in the name field (Free Fire, PUBG…)
  //   mode "interleave" : insert `sep` between graphemes, per line
  // Output is always paste-safe Unicode — no images, fonts, or dependencies.
  function applyDecoration(text) {
    if (!selectedDecoration || !text) return text;
    const d = selectedDecoration;
    let body = text;
    if (d.mode === "space") {
      body = body.replace(/ /g, d.fill || "ㅤ"); // U+3164 Hangul filler (invisible)
    } else if (d.mode === "interleave") {
      const sep = d.sep || "";
      const thread = sep === KASHIDA ? addKashida : (parts) => parts.join(sep);
      body = body.split("\n").map((line) => thread(graphemes(line))).join("\n");
    }
    return (d.prefix || "") + body + (d.suffix || "");
  }

  // Bridge for the game name-checker (game-rules.js): the string a player will
  // actually paste is the typed name plus whatever flair is selected. Expose it
  // and fire an event on change, so the checker counts what really ships — a
  // frame like ꧁༒…༒꧂ that pushes a "fits" name over the limit now shows up.
  UTG.flairedMainInput = function () {
    return applyDecoration(el.mainInput ? el.mainInput.value : "");
  };
  function notifyFlairChange() {
    try {
      document.dispatchEvent(new CustomEvent("utg:flairchange"));
    } catch (e) {
      /* CustomEvent unsupported — checker falls back to the raw name */
    }
  }
  /* ===================
     RESULT SHARING
     =================== */
  // Moved to /js/share/share-core.js (2026-09-05) so that every surface
  // offering Copy can offer Share without loading this 120KB file. That
  // module owns buildShareUrl / shareCreation / shareCreationAsImage, the
  // button factories, the ?style= reader and both delegated click handlers,
  // and publishes them on the same window.UltraTextGen namespace this file
  // already used — so every call site below is unchanged. Pages that load
  // script.js must also load share-core.js; scripts/check-share-save-tags.js
  // gates that.

  // Layer combining strikethrough (U+0336) and/or underline (U+0332) onto every
  // rendered glyph. One mark per user-perceived character (grapheme cluster):
  // a mark added per code point landed inside emoji (between a base and its
  // ZWJ, VS16 or keycap) and between a letter and its own accent. A cluster
  // that already carries a mark does not get it again, so pasted or re-marked
  // text is not doubled. Newlines, tabs and invisible format characters get no
  // mark: there is nothing for it to sit on. Spaces are marked so the line runs
  // continuously, matching what people expect from a real underline.
  // No toggles active -> returns the text untouched, so other pages are unaffected.
  // The block between the markers is evaluated by script.format-marks.test.js.
  /* @format-marks:begin */
  const FORMAT_MARK_SEG =
    typeof Intl !== "undefined" && Intl.Segmenter
      ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
      : null;
  // Without Intl.Segmenter: code points, with combining marks, joiners and
  // variation selectors kept on the character before them.
  function formatMarkClusters(text) {
    if (FORMAT_MARK_SEG) return Array.from(FORMAT_MARK_SEG.segment(text), (s) => s.segment);
    const out = [];
    for (const cp of text) {
      const last = out.length ? out[out.length - 1] : "";
      if (last && (/^[\p{M}\u200D\uFE0E\uFE0F]$/u.test(cp) || last.endsWith("\u200D"))) {
        out[out.length - 1] = last + cp;
      } else {
        out.push(cp);
      }
    }
    return out;
  }
  function applyFormatMarks(text) {
    if (!text || (!formatMarks.underline && !formatMarks.strike)) return text;
    const marks = (formatMarks.strike ? "\u0336" : "") + (formatMarks.underline ? "\u0332" : "");
    return formatMarkClusters(text)
      .map((c) => {
        if (/^[\p{Cc}\p{Cf}]+$/u.test(c)) return c;
        let add = "";
        for (const m of marks) if (!c.includes(m)) add += m;
        return c + add;
      })
      .join("");
  }
  /* @format-marks:end */

  // Render input through a style, honoring the current emphasis scope.
  // 'first-line' styles only the first line and leaves the remaining lines as
  // plain text — the recommended pattern for social posts (the hook pops while
  // the body stays searchable and screen-reader friendly). Single-line input
  // falls back to styling the whole thing. `method` names the renderer
  // function (default renderAny; the formula card passes "renderFormula").
  function applyScope(text, style, method) {
    const fn = method || "renderAny";
    if (!text || !Render || typeof Render[fn] !== "function") return "";
    if (currentScope === "first-line") {
      const nlIndex = text.indexOf("\n");
      if (nlIndex === -1) return Render[fn](text, style);
      const firstLine = text.slice(0, nlIndex);
      const rest = text.slice(nlIndex); // original newline(s) + body, untouched
      return Render[fn](firstLine, style) + rest;
    }
    return Render[fn](text, style);
  }

   function isStyleInFamily(style, familyKey) {
    if (!familyKey || familyKey === "all") return true;
    const slug = style.familySlug || "";
    if (Array.isArray(slug)) {
      return slug.includes(familyKey);
    }
    return slug === familyKey;
}
   
  function isStyleInCategory(name, categoryKey) {
    // Dynamic category filtering based on fonts.json
    if (!fontCategories || !categoryKey) return true;
    
    // Check if the font name is in the current category's font list
    const categoryFonts = categoryFontMap[categoryKey];
    if (!categoryFonts) return true;
    
    return categoryFonts.includes(name);
  }

  function isStyleInGroup(style, groupKey) {
    if (!groupKey || groupKey === "all") return true;
    return (style.groupSlug || "") === groupKey;
  }

  function isStyleMatchingSearch(name, q) {
    if (!q) return true;
    return String(name).toLowerCase().includes(String(q).toLowerCase());
  }

  // Where a style works, surfaced on each result card (opt-in per page via
  // window.UTG_SHOW_PLATFORMS). Reads the style's own `platforms` array.
  const PLATFORM_LABELS = {
    instagram: "IG", x: "X", discord: "Discord", tiktok: "TikTok",
    whatsapp: "WhatsApp", facebook: "Facebook", telegram: "Telegram",
    youtube: "YouTube", snapchat: "Snapchat", linkedin: "LinkedIn"
  };

  function platformChipsHtml(style) {
    if (!window.UTG_SHOW_PLATFORMS) return "";
    const list = Array.isArray(style && style.platforms) ? style.platforms : null;
    if (!list || !list.length) return "";
    if (list.includes("all")) {
      const allLabel = uiText("platformChips.all", "Works everywhere");
      return `<div class="style-platforms"><span class="plat-chip is-all">${escapeHtml(allLabel)}</span></div>`;
    }
    const chips = list
      .map(p => PLATFORM_LABELS[p])
      .filter(Boolean)
      .map(lbl => `<span class="plat-chip">${lbl}</span>`)
      .join("");
    return chips ? `<div class="style-platforms">${chips}</div>` : "";
  }

  // Which typed letters this card's style left plain or changed the case of
  // ("Q stays a regular letter here."), read from the generated per-style
  // table in js/style-coverage.js (npm run build:style-coverage). Opt-in per
  // page via window.UTG_COVERAGE_LINE; without it, or without the table, the
  // card gets nothing. Shown only when it names something; a locale page
  // whose locale file has no ui.coverageLine strings gets nothing, never
  // English. The block between the markers is sliced and evaluated by
  // script.coverage-line.test.js: move the markers with the code.
  /* @coverage-line:begin */
  const COVERAGE_LINE_EN = {
    keptLetter: "{chars} stays a regular letter here.",
    keptLetters: "{chars} stay regular letters here.",
    keptCharacter: "{chars} stays a regular character here.",
    keptCharacters: "{chars} stay regular characters here.",
    lowerOne: "{chars} becomes lowercase here.",
    lowerMany: "{chars} become lowercase here.",
    upperOne: "{chars} becomes a capital here.",
    upperMany: "{chars} become capitals here."
  };

  // Typed characters, one per user-perceived character, so a letter carrying
  // an accent or a keycap is not read as the plain letter.
  function coverageGraphemes(text) {
    if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
      return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment);
    }
    return Array.from(text);
  }

  function coverageJoin(items, lang) {
    try {
      if (typeof Intl !== "undefined" && typeof Intl.ListFormat === "function") {
        return new Intl.ListFormat(lang, { style: "long", type: "conjunction" }).format(items);
      }
    } catch (err) { /* unknown language tag: fall through */ }
    return items.join(", ");
  }

  // `strings` holds the eight sentences; a missing one means no line.
  function coverageLineText(text, slug, table, strings, lang) {
    if (!text || !slug || !table || !table.states || !strings) return "";
    if (Array.isArray(table.contextual) && table.contextual.indexOf(slug) !== -1) return "";
    const row = table.states[slug];
    const chars = table.chars;
    if (typeof row !== "string" || typeof chars !== "string" || row.length !== chars.length) return "";
    const kept = [];
    const lower = [];
    const upper = [];
    const seen = new Set();
    coverageGraphemes(text).forEach((g) => {
      if (g.length !== 1 || seen.has(g)) return;
      const i = chars.indexOf(g);
      if (i === -1) return;
      seen.add(g);
      if (row[i] === "p") kept.push(g);
      else if (row[i] === "k") (g !== g.toLowerCase() ? lower : upper).push(g);
    });
    const sentences = [];
    const say = (list, one, many) => {
      if (!list.length) return true;
      const tpl = list.length === 1 ? strings[one] : strings[many];
      if (typeof tpl !== "string" || tpl.indexOf("{chars}") === -1) return false;
      sentences.push(tpl.replace("{chars}", coverageJoin(list, lang)));
      return true;
    };
    const lettersOnly = kept.every((c) => /[A-Za-z]/.test(c));
    const ok = say(kept, lettersOnly ? "keptLetter" : "keptCharacter", lettersOnly ? "keptLetters" : "keptCharacters") &&
      say(lower, "lowerOne", "lowerMany") &&
      say(upper, "upperOne", "upperMany");
    return ok ? sentences.join(" ") : "";
  }
  /* @coverage-line:end */

  function coverageLineHtml(style, isDemo) {
    if (!window.UTG_COVERAGE_LINE || isDemo || !style || !el.mainInput) return "";
    let text = el.mainInput.value || "";
    // First-line scope styles the first line only; the rest is plain by choice.
    if (currentScope === "first-line" && text.indexOf("\n") !== -1) text = text.slice(0, text.indexOf("\n"));
    const strings = PAGE_LANG === "en"
      ? Object.assign({}, COVERAGE_LINE_EN, uiText("coverageLine", null) || {})
      : uiText("coverageLine", null);
    const line = coverageLineText(text, style.slug, window.UTG_STYLE_COVERAGE, strings, PAGE_LANG);
    return line ? `<p class="style-coverage">${escapeHtml(line)}</p>` : "";
  }

  /* ===================
     RENDER SAFETY
     =================== */
  // Does the visitor's own device have a glyph for this character? Compares
  // the canvas rasterization against characters that are guaranteed to have no
  // glyph: an identical bitmap means the font fell back to the same
  // missing-glyph box. Results are cached per character — the check runs once
  // per style.
  //
  // The references must be code points that really draw a box. The previous
  // reference, U+E01ED, is VARIATION SELECTOR-254: a default-ignorable that
  // draws nothing, so every box was read as "supported". Measured in headless
  // Chromium 155 over about 67,000 code points, that probe flagged 4 of 47,696
  // unsupported code points (Ubuntu 24.04 fonts); U+0378 alone flags 47,692, and
  // U+0378 plus U+FFFF flag all of them, with no false alarms.
  // Known limit: a platform that draws a different placeholder per character
  // (GNU Unifont's hex-code boxes, Apple's Last Resort glyphs per block) cannot
  // be caught by comparing bitmaps; there this probe still answers "supported".
  const glyphSupportCache = {};
  const GLYPH_PROBE_REFERENCES = ["\u0378", "\uFFFF"]; // unassigned / noncharacter: no font maps them
  let glyphCtx = null;
  function deviceRendersGlyph(ch) {
    if (!ch) return true;
    if (ch in glyphSupportCache) return glyphSupportCache[ch];
    let supported = true;
    try {
      if (!glyphCtx) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 24;
        glyphCtx = canvas.getContext("2d", { willReadFrequently: true });
      }
      const draw = (c) => {
        glyphCtx.clearRect(0, 0, 24, 24);
        glyphCtx.font = "18px sans-serif";
        glyphCtx.fillText(c, 2, 18);
        return glyphCtx.getImageData(0, 0, 24, 24).data.join(",");
      };
      const bitmap = draw(ch);
      supported = !GLYPH_PROBE_REFERENCES.some((ref) => draw(ref) === bitmap);
    } catch (err) {
      supported = true; // canvas unavailable → don't cry wolf
    }
    glyphSupportCache[ch] = supported;
    return supported;
  }

  // A representative converted character for a style (astral-safe), used to
  // probe device support for the style's Unicode block. A style's map is
  // usually one string of astral characters, and `for…in` over a string yields
  // UTF-16 code units, so the first "character" used to be a lone surrogate
  // (U+D835) for 24 styles. Iterate code points instead.
  function sampleGlyph(style) {
    const maps = [style && style.upper, style && style.lower, style && style.nums];
    for (const map of maps) {
      if (!map) continue;
      if (typeof map === "string") {
        const first = [...map].find((c) => c.trim() !== "");
        if (first) return first;
        continue;
      }
      for (const key in map) {
        if (map[key]) return [...String(map[key])][0];
      }
    }
    return "";
  }

  /* ===================
     SAFE MODE (F2) — cross-device render classification
     ===================
     "Will this show as blank boxes (▯) for the person I paste it to?" — asked
     on every style page, so the logic lives here in the shared script and
     surfaces on all ~350 generator pages (opt-in; only runs when safe mode is
     on).

     Classification REUSES game-rules.js as the single source of truth for what
     counts as "safe Unicode": on game / nickname pages, where that engine is
     loaded, we call its classifyChar() directly (classifyCharSafe below), so
     there is exactly one active definition. game-rules.js is not on the other
     ~350 generator pages, so there we fall back to a lean classifier over the
     SAME styled-Unicode ranges — a deliberate, kept-in-sync mirror of
     game-rules' STYLED_RANGES, scoped to the characters our styles actually
     emit (alphabets), NOT a second, rival "what's safe" table. The gaming
     SAFE_SYMBOLS ornament allow-list is intentionally not mirrored: those
     glyphs (꧁ ༒ …) genuinely box for a general recipient, so leaving them to
     classify as risky here is the honest read, and copying that table would be
     the wasteful duplication we're avoiding. If game-rules is ever refactored,
     both should read one shared module. */

  // Mirror of game-rules.js STYLED_RANGES — kept identical on purpose. Blocks
  // whose letters render on essentially all *modern* devices, but can still box
  // on very old / low-Unicode Android system fonts.
  const SAFE_MODE_STYLED_RANGES = [
    [0x1d400, 0x1d7ff], [0x1d100, 0x1d1ff], [0x2460, 0x24ff],
    [0x1f100, 0x1f1ff], [0xff00, 0xffef], [0x1e00, 0x1eff],
    [0x0100, 0x024f], [0x0400, 0x04ff], [0x0250, 0x02af],
    [0x1d00, 0x1d7f], [0x02b0, 0x02ff], [0x1d2c, 0x1d6a],
    [0x2070, 0x209f], [0x0300, 0x036f], [0x3040, 0x30ff],
    [0x0e00, 0x0e7f], [0x0600, 0x06ff]
  ];
  // Additional widely-supported alphabet blocks that the general style
  // generator legitimately emits but game nicknames don't, so game-rules'
  // gaming-tuned list never needed them: Letterlike Symbols (script letters
  // ℯ ℊ ℬ ℰ …), Latin Extended-D (small-cap ꜰ ꜱ), Greek, and Currency. This is
  // a deliberate SUPERSET of game-rules' ranges — it only ever adds "safe"
  // blocks, never re-labels anything game-rules calls safe as risky, so it
  // cannot contradict game-rules. Without it, mainstream Script and Small Caps
  // would raise a false "may box" alarm on the very hub this cluster targets.
  const SAFE_MODE_EXTRA_RANGES = [
    [0x00a0, 0x00ff], // Latin-1 Supplement (superscript ¹²³, accents, £ ¥, ª º)
    [0x2100, 0x214f], // Letterlike Symbols (script-letter fallbacks, ™ ℠)
    [0xa720, 0xa7ff], // Latin Extended-D (small-caps ꜰ ꜱ and more)
    [0x0370, 0x03ff], // Greek and Coptic
    [0x20a0, 0x20bf]  // Currency Symbols
  ];
  function safeModeWideBlock(cp) {
    let i;
    for (i = 0; i < SAFE_MODE_STYLED_RANGES.length; i++) {
      if (cp >= SAFE_MODE_STYLED_RANGES[i][0] && cp <= SAFE_MODE_STYLED_RANGES[i][1]) return true;
    }
    for (i = 0; i < SAFE_MODE_EXTRA_RANGES.length; i++) {
      if (cp >= SAFE_MODE_EXTRA_RANGES[i][0] && cp <= SAFE_MODE_EXTRA_RANGES[i][1]) return true;
    }
    return false;
  }

  // Lean local classifier — returns the same class vocabulary
  // game-rules.classifyChar produces ("ascii" | "space" | "safe" | "styled" |
  // "emoji" | "unknown"), restricted to the branches a style's OUTPUT can hit.
  // Used only when the game-rules engine isn't on the page.
  function classifyCharLocal(ch) {
    const cp = ch.codePointAt(0);
    // All printable Basic Latin is universal for a *render-safety* question
    // (broader than game-rules' name-field isAsciiWord, which is a charset
    // policy, not a rendering one — punctuation like $ or & renders everywhere
    // even where a game name field would reject it).
    if (cp >= 0x20 && cp <= 0x7e) return "ascii";
    if (safeModeWideBlock(cp)) return "styled";
    if (cp >= 0x1f000 && cp <= 0x1faff) return "emoji";
    if (cp >= 0x2190 && cp <= 0x2bff) return "safe"; // arrows / geometry / blocks
    return "unknown";
  }
  function classifyCharSafe(ch) {
    // Reuse game-rules' engine as the shared classifier when it's on the page.
    if (UTG.gameRules && typeof UTG.gameRules.classifyChar === "function") {
      const cls = UTG.gameRules.classifyChar(ch);
      // game-rules' ranges are gaming-tuned and omit a few universally-supported
      // alphabet blocks the general generator emits (Latin-1 superscript ¹²³,
      // Letterlike script letters, small-cap ꜰ ꜱ). Rescue only a would-be
      // "unknown" into "styled" so the badge is calibrated identically on every
      // page — never downgrading anything game-rules already calls safe.
      if (cls === "unknown") {
        const cp = ch.codePointAt(0);
        if ((cp >= 0x20 && cp <= 0x7e) || safeModeWideBlock(cp)) return "styled";
      }
      return cls;
    }
    return classifyCharLocal(ch);
  }

  // Worst render-safety severity of a style's own output, 0..3. Deterministic
  // per style, so cached — the classification never runs on the default
  // (safe-mode-off) path. A mixed probe exercises the letter + digit maps.
  //   0 universal  — plain ASCII only (case converters): renders literally everywhere
  //   1 wide       — remapped Unicode alphabets: renders on modern devices, may box on very old phones
  //   2 emoji      — contains emoji: can look different / box on old devices
  //   3 risk       — contains rare characters that may show as boxes for some people
  const SAFE_MODE_PROBE = "Sample Text 123";
  const coverageCache = {};
  function styleCoverage(name, style) {
    if (name in coverageCache) return coverageCache[name];
    let worst = 0;
    try {
      const out = (Render && typeof Render.renderAny === "function")
        ? String(Render.renderAny(SAFE_MODE_PROBE, style) || "")
        : "";
      for (const ch of out) {
        if (ch === " " || ch === "\n" || ch === "\t") continue;
        const cls = classifyCharSafe(ch);
        const sev = cls === "unknown" ? 3 : cls === "emoji" ? 2
          : (cls === "styled" || cls === "safe") ? 1 : 0;
        if (sev > worst) worst = sev;
        if (worst === 3) break;
      }
    } catch (err) {
      worst = 1; // couldn't classify → treat as ordinary Unicode, don't cry wolf
    }
    coverageCache[name] = worst;
    return worst;
  }

  // The safe-mode coverage badge. Quiet, muted states for the common cases
  // (reusing .ts-pill-safe, borderless on cards) so there's no alarm-fatigue;
  // the genuine box-risk states keep the prominent boxed .ts-pill-risk.
  function coverageBadgeHtml(name, style) {
    const w = styleCoverage(name, style);
    if (w >= 3) {
      const title = uiText("safetyBadges.boxesWarningTitle", "This style uses rare Unicode characters that some phones and older devices don't include a glyph for. It can show as boxes (▯) for the person you paste it to. Prefer a plain or wide-support style if your audience may be on older devices.");
      const label = uiText("safetyBadges.boxesWarning", "⚠ May show as boxes for some people");
      return `<span class="ts-pill ts-pill-risk" title="${safeAttr(title)}">${escapeHtml(label)}</span>`;
    }
    if (w === 2) {
      const title = uiText("safetyBadges.emojiWarningTitle", "This style includes emoji. Emoji render on modern devices but can look different, or show as boxes, on very old phones.");
      const label = uiText("safetyBadges.emojiWarning", "⚠ Uses emoji — may vary on old devices");
      return `<span class="ts-pill ts-pill-risk" title="${safeAttr(title)}">${escapeHtml(label)}</span>`;
    }
    if (w === 1) {
      const title = uiText("safetyBadges.modernDevicesTitle", "These styled Unicode letters display on all current phones and computers. On very old Android (roughly pre-2016) or minimal system fonts, a few may still show as boxes (▯). Test first if your audience uses older devices.");
      const label = uiText("safetyBadges.modernDevices", "Renders on modern devices");
      return `<span class="ts-pill ts-pill-safe" title="${safeAttr(title)}">${escapeHtml(label)}</span>`;
    }
    const title = uiText("safetyBadges.rendersEverywhereTitle", "This style is plain text — it renders everywhere, with no risk of boxes on any device.");
    const label = uiText("safetyBadges.rendersEverywhere", "✓ Renders everywhere");
    return `<span class="ts-pill ts-pill-safe" title="${safeAttr(title)}">${escapeHtml(label)}</span>`;
  }

  // Compact per-card trust signal built from the style's own `platforms`
  // data plus the device glyph probe. Tooltips carry the honest caveats no
  // competitor surfaces (platform filters, screen readers, tofu boxes).
  function safetyPillHtml(name, style, untouched) {
    if (!style) return "";
    // The style left the text exactly as typed (Bengali, Tamil or any script
    // it has no letters for): nothing on the card was styled, so a verdict on
    // the style's characters would describe output that is not there.
    if (untouched) return "";
    const glyph = sampleGlyph(style);
    if (glyph && !deviceRendersGlyph(glyph)) {
      const title = uiText("safetyBadges.deviceWarningTitle", "Your device's fonts can't display this style — it may show as boxes (□). It can still look fine on other devices.");
      const label = uiText("safetyBadges.deviceWarning", "⚠ May not show on your device");
      return `<span class="ts-pill ts-pill-risk" title="${safeAttr(title)}">${escapeHtml(label)}</span>`;
    }
    // Safe mode on → answer the cross-device "will this box for others?"
    // question with a coverage badge (supersedes the platform hints below,
    // which it subsumes). Off → nothing changes here.
    if (safeMode) {
      return coverageBadgeHtml(name, style);
    }
    const platforms = Array.isArray(style.platforms) ? style.platforms : null;
    // Pages that render the platform chip row already say where a style
    // works — only the device warning above adds signal there.
    if (window.UTG_SHOW_PLATFORMS && platforms && platforms.length) return "";
    if (platforms && platforms.includes("all")) {
      const title = uiText("safetyBadges.safeAnywhereTitle", "Renders on all major platforms. Heads up: screen readers may spell styled letters out character by character, so keep body text plain.");
      const label = uiText("safetyBadges.safeAnywhere", "✓ Safe anywhere");
      return `<span class="ts-pill ts-pill-safe" title="${safeAttr(title)}">${escapeHtml(label)}</span>`;
    }
    if (platforms && platforms.length) {
      const names = platforms.map((p) => PLATFORM_LABELS[p]).filter(Boolean).join(", ");
      const label = uiText("safetyBadges.worksBestOn", "⚠ Works best on {platforms}").replace("{platforms}", names);
      const title = uiText("safetyBadges.worksBestOnTitle", "Best on: {platforms}. Other platforms may strip or garble it — paste a test first.").replace("{platforms}", names);
      return `<span class="ts-pill ts-pill-risk" title="${safeAttr(title)}">${escapeHtml(label)}</span>`;
    }
    return "";
  }

  // `untouched`: the style returned the text as typed, so the card carries no
  // styled characters to make a claim about.
  function createStyleCard(name, convertedText, decoratedText, style, isDemo, untouched) {
    const card = document.createElement("div");
    card.className = "style-card";

    const fullText = isDemo ? "" : decoratedText || convertedText;
    const safeText = safeAttr(fullText);
    const previewText = decoratedText && isDemo ? decoratedText : convertedText;

    let decoHtml = "";
    if (selectedDecoration && convertedText && !isDemo) {
      decoHtml = `<div class="style-decoration">${escapeHtml(decoratedText)}</div>`;
    }

    const saved = isSaved(name);
    const safeName = safeAttr(name);

    // Result-level sharing: every card carries its own Share, bound to this
    // exact creation (input + this style) via the style's stable registry
    // slug — never a generic page link. Disabled alongside Copy on demo cards.
    // What each button does on this browser, in the page language: Share
    // through the OS sheet, or Copy link / Download image where there is no
    // sheet or no file sharing. share-core.js owns the rule (2026-11-01).
    const shareText = UTG.shareButtonText
      ? UTG.shareButtonText({ name })
      : {
        action: "share",
        label: uiText("shareResult.label", "Share"),
        title: uiText("shareResult.title", "Share this result — the link opens with your text in this style"),
        aria: uiText("shareResult.ariaLabel", "Share {style} result").replace("{style}", name)
      };
    const shareLabel = shareText.label;
    const shareTitle = shareText.title;
    const shareAria = shareText.aria;
    const imageText = UTG.shareImageButtonText
      ? UTG.shareImageButtonText({ name })
      : {
        action: "image",
        title: uiText("shareResult.imageTitle", "Share as an image"),
        aria: uiText("shareResult.imageAriaLabel", "Share {style} result as an image").replace("{style}", name)
      };
    const shareId = (style && style.slug) || "";
    const shareState = JSON.stringify(shareStateParams());
    const shareStateAttr = shareState === "{}" ? "" : ` data-share-params="${safeAttr(shareState)}"`;
    // Preview's visible label is hidden below 640px, which left the 👁 as the
    // button's whole accessible name; the same label names it at every width.
    const previewLabel = uiText("stylePreview.title", "Preview");

    // A style's note is its English one unless the locale file carries
    // ui.styleNotes.<slug>: on /de/gross-und-kleinschreibung/ every card
    // explained itself in English under German prose. Locales without the
    // key keep the English note, exactly as before.
    const localNote = style && style.slug ? uiText("styleNotes." + style.slug, null) : null;
    const noteHtml = localNote ? escapeHtml(localNote) : (style && style.note) || "";

    card.innerHTML = `
      <div class="style-info">
        <p class="style-name">${name}</p>
         ${noteHtml ? `<p class="style-note">${noteHtml}</p>` : ""}
        <p class="style-preview ${!convertedText ? "placeholder" : ""}">${convertedText ? escapeHtml(convertedText) : STR.empty}</p>
        ${decoHtml}
        ${safetyPillHtml(name, style, !isDemo && !!untouched)}
        ${platformChipsHtml(style)}${coverageLineHtml(style, isDemo)}
      </div>
      <div class="style-actions-stack">
        <div class="style-actions">
          <button class="copy-btn" data-text="${safeText}" data-style="${safeName}" ${!fullText ? "disabled" : ""} title="${STR.copyTitle}">${ICONS.copy}<span class="copy-label">${STR.copy}</span> <kbd class="copy-kbd">↵</kbd></button>
          <button class="preview-btn" data-style="${safeName}" type="button" title="${safeAttr(uiText("stylePreview.dialogAriaLabel", "Platform preview"))}" aria-label="${safeAttr(previewLabel)}">👁 <span class="preview-label">${escapeHtml(previewLabel)}</span></button>
          <button class="save-btn ${saved ? "is-saved" : ""}" data-style="${safeName}" type="button" aria-pressed="${saved}" title="${saved ? STR.unsaveTitle : STR.saveTitle}"><span class="save-icon" aria-hidden="true">${saved ? "★" : "☆"}</span><span class="save-label">${saved ? STR.saved : STR.save}</span></button>
        </div>
        <div class="result-share-row">
          <button class="share-result-btn" data-style="${safeName}" data-share-id="${safeAttr(shareId)}" data-share-name="${safeName}" data-share-surface="generator"${shareStateAttr} data-share-action="${shareText.action}" type="button" ${!fullText ? "disabled" : ""} title="${safeAttr(shareTitle)}" aria-label="${safeAttr(shareAria)}">
            ${shareText.action === "copy_link" ? ICONS.link : ICONS.share}<span class="share-result-label">${escapeHtml(shareLabel)}</span>
          </button>
          <button class="share-image-btn" data-share-id="${safeAttr(shareId)}" data-share-name="${safeName}" data-share-surface="generator"${shareStateAttr} data-share-action="${imageText.action}" type="button" ${!fullText ? "disabled" : ""} title="${safeAttr(imageText.title)}" aria-label="${safeAttr(imageText.aria)}">${ICONS.image}</button>
        </div>
      </div>
    `;

    UTG.markSharedCard(card, shareId);
    return card;
  }

  // The "Chemical formula" card. Opt-in per page via window.UTG_FORMULA_MODE
  // (the English subscript and superscript pages). It follows the card of a
  // style that carries formula signs and shows the same text read as a
  // formula by renderer.js renderFormula: element symbols as typed, counts
  // lowered, charges raised (NaCl stays NaCl, Ca2+ becomes Ca²⁺). The style's
  // own card above it is unchanged. Copy only: it is not a registry style, so
  // it has nothing to save, preview or share by slug. Its copies are counted
  // under style_name "Chemical formula".
  const FORMULA_CARD_ID = "Chemical formula";
  function createFormulaCard(style, text, isDemo) {
    const converted = applyFormatMarks(applyScope(text, style, "renderFormula"));
    const decorated = selectedDecoration && converted ? applyDecoration(converted) : "";
    const fullText = isDemo ? "" : decorated || converted;
    const card = document.createElement("div");
    card.className = "style-card formula-card";
    card.innerHTML = `
      <div class="style-info">
        <p class="style-name">${escapeHtml(uiText("formulaCard.name", FORMULA_CARD_ID))}</p>
        <p class="style-note">${escapeHtml(uiText("formulaCard.note", "Reads your text as a formula: element symbols stay as typed, counts go down, charges go up."))}</p>
        <p class="style-preview ${!converted ? "placeholder" : ""}">${converted ? escapeHtml(converted) : STR.empty}</p>
        ${decorated && !isDemo ? `<div class="style-decoration">${escapeHtml(decorated)}</div>` : ""}
      </div>
      <div class="style-actions-stack">
        <div class="style-actions">
          <button class="copy-btn" data-text="${safeAttr(fullText)}" data-style="${safeAttr(FORMULA_CARD_ID)}" ${!fullText ? "disabled" : ""} title="${STR.copyTitle}">${ICONS.copy}<span class="copy-label">${STR.copy}</span> <kbd class="copy-kbd">↵</kbd></button>
        </div>
      </div>
    `;
    return card;
  }

  /* ===================
     RENDER: Decorations
     =================== */
  // Translated label for a category tab, with English fallback. Reads the
  // object i18n.js stores on window.UTG_I18N once its locale fetch resolves
  // (see i18n.js's "utg:i18nready" event) — on the English site that fetch
  // never happens, window.UTG_I18N stays undefined, and category.label (the
  // English text from fonts.json) is used unchanged.
  function getCategoryTabLabel(key, category) {
    const i18n = window.UTG_I18N;
    const translated = i18n && i18n.ui && i18n.ui.categoryTabs && i18n.ui.categoryTabs[key];
    return translated || category.label;
  }

  function categoryTabText(key, category) {
    const label = getCategoryTabLabel(key, category);
    return category.icon ? `${category.icon} ${label}` : label;
  }

  function renderCategoryTabs() {
    const tabsContainer = $("#categoryTabs");
    if (!tabsContainer || !fontCategories) return;

    // Detect category mode from URL
    const categoryMatch = window.location.pathname.match(CATEGORY_URL_PATTERN);
    const isCategoryMode = !!categoryMatch;
    const urlCategorySlug = categoryMatch ? categoryMatch[1] : null;

    tabsContainer.innerHTML = "";

    // A page scoped to one family or group (UTG_FAMILY / UTG_GROUP, without a
    // curated UTG_FONT_SLUGS list) starts unfiltered and every category tab
    // INTERSECTS that family. Rendered unconditionally, 16-17 of the 19 tabs
    // returned "no styles found" and none was active, so a visitor who tapped
    // one saw the results vanish (measured on /id/tulisan-kecil, /fr/calligraphie,
    // /ja/hikkitai). Here a tab is shown only when it narrows the family to a
    // non-empty, smaller set; tapping the active tab again clears the filter;
    // and the row is hidden when no tab would do anything.
    const familyScoped = !isCategoryMode && !window.UTG_FONT_SLUGS &&
      (currentGroup !== "all" || currentFamily !== "all");
    const familyNames = familyScoped
      ? Object.entries(stylesRegistry)
          .filter(([, style]) => style && (currentGroup !== "all"
            ? isStyleInGroup(style, currentGroup)
            : isStyleInFamily(style, currentFamily)))
          .map(([name]) => name)
      : null;

    // Render tabs from the loaded categories
    Object.entries(fontCategories.categories).forEach(([key, category]) => {
      if (familyScoped) {
        const inFamily = (categoryFontMap[key] || []).filter((n) => familyNames.includes(n)).length;
        if (inFamily === 0 || inFamily >= familyNames.length) return;
      }
      let tab;
      const isActive = isCategoryMode ? (key === urlCategorySlug) : (key === currentCategory);
      const tabText = categoryTabText(key, category);

      if (isCategoryMode) {
        // Category mode: render as <a> elements
        tab = document.createElement("a");
        tab.className = "category-tab";

        if (isActive) {
          tab.classList.add("active");
          // Active tab should not be clickable - don't set href
        } else {
          // Other tabs navigate to their category pages. "popular" has no page
          // of its own: its view is the homepage, which opens on that tab.
          tab.href = key === "popular" ? "/" : `/category/${key}/`;
        }

        tab.dataset.categoryId = key;
        tab.textContent = tabText;
      } else {
        // Homepage mode: render as buttons with click handlers
        tab = document.createElement("button");
        tab.className = "category-tab";
        if (isActive) {
          tab.classList.add("active");
        }
        tab.dataset.category = key;
        tab.dataset.categoryId = key;
        tab.textContent = tabText;

        tab.addEventListener("click", () => {
          const clearing = familyScoped && currentCategory === key;
          $$(".category-tab").forEach((t) => t.classList.remove("active"));
          if (!clearing) tab.classList.add("active");
          currentCategory = clearing ? null : key;
          renderResults();
        });
      }

      tabsContainer.appendChild(tab);
    });

    if (familyScoped) {
      const section = tabsContainer.closest(".category-section") || tabsContainer;
      section.hidden = !tabsContainer.querySelector(".category-tab");
    }

    // Defer collapse logic so layout is ready
    setTimeout(() => {
      collapseCategoryTabs();
    }, 0);
  }

  // i18n.js's translation fetch is async and may resolve after this page has
  // already rendered category tabs once with the English fallback labels.
  // Rather than tearing the tabs down and rebuilding them (which would drop
  // the collapse/"More" state and cause a jarring re-flow), just swap each
  // existing tab's text in place once the translations land.
  function updateCategoryTabLabels() {
    if (!fontCategories) return;
    const tabsContainer = $("#categoryTabs");
    if (!tabsContainer) return;

    $$(".category-tab[data-category-id]", tabsContainer).forEach((tab) => {
      const key = tab.dataset.categoryId;
      const category = fontCategories.categories[key];
      if (!category) return;
      tab.textContent = categoryTabText(key, category);
    });
  }

  // On English pages i18n.js returns early and never fetches, so this event
  // never fires and tabs stay exactly as rendered (English) — zero behavior
  // change there.
  document.addEventListener("utg:i18nready", updateCategoryTabLabels);

  // Collapse overflowing category tabs into two visible rows on desktop,
  // hide the rest and render a "More" button to expand and show all.
  function collapseCategoryTabs() {
    const tabsContainer = $("#categoryTabs");
    if (!tabsContainer) return;

    // Cleanup any previous "More" button
    const prevMore = tabsContainer.querySelector(".category-more");
    if (prevMore) prevMore.remove();

    // Reset any previously hidden tabs
    $$(".category-tab", tabsContainer).forEach(t => {
      t.style.display = "";
      t.removeAttribute("aria-hidden");
      t.classList.remove("hidden-category");
    });
    tabsContainer.classList.remove("expanded");

    // Only apply desktop behavior (leave mobile/tablet as-is)
    if (window.innerWidth < 641) return;

    const tabs = Array.from(tabsContainer.querySelectorAll(".category-tab"));
    if (tabs.length === 0) return;

    // Determine unique row top offsets (order-preserving)
    const uniqueTops = [];
    for (const t of tabs) {
      const top = t.offsetTop;
      if (!uniqueTops.includes(top)) {
        uniqueTops.push(top);
      }
      if (uniqueTops.length > 2) break;
    }

    // If there are 2 or fewer rows, nothing to collapse
    if (uniqueTops.length <= 2) return;

    const secondRowTop = uniqueTops[1];

    // Find tabs that are beyond the second row
    const hiddenTabs = [];
    let lastVisibleIndex = -1;
    for (let i = 0; i < tabs.length; i++) {
      const t = tabs[i];
      if (t.offsetTop > secondRowTop) {
        hiddenTabs.push(t);
      } else {
        lastVisibleIndex = i;
      }
    }

    if (hiddenTabs.length === 0) return;

    // Hide overflowing tabs
    hiddenTabs.forEach(h => {
      h.style.display = "none";
      h.setAttribute("aria-hidden", "true");
      h.classList.add("hidden-category");
    });

    // Create the More button and insert it after the last visible tab
    const moreBtn = document.createElement("button");
    moreBtn.className = "category-more";
    moreBtn.type = "button";
    moreBtn.textContent = uiText("categoryTabsToggle.more", "More");
    moreBtn.setAttribute("aria-expanded", "false");
    moreBtn.addEventListener("click", () => {
      const isExpanded = tabsContainer.classList.contains("expanded");
      if (isExpanded) {
        // Collapse: re-run the collapse logic from scratch
        collapseCategoryTabs();
      } else {
        // Expand: reveal all hidden tabs and switch button to "Less"
        hiddenTabs.forEach(h => {
          h.style.display = "";
          h.removeAttribute("aria-hidden");
          h.classList.remove("hidden-category");
        });
        moreBtn.textContent = uiText("categoryTabsToggle.less", "Less");
        moreBtn.setAttribute("aria-expanded", "true");
        tabsContainer.classList.add("expanded");
      }
    });

    // Insert after last visible tab; if lastVisibleIndex is last element, append to end
    const insertBeforeEl = tabs[lastVisibleIndex + 1] || null;
    tabsContainer.insertBefore(moreBtn, insertBeforeEl);
  }

  // Debounce helper for resize
  function debounce(fn, wait = 120) {
    let t = null;
    return (...args) => {
      if (t) clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
  }

  function createSkeletonCard() {
    const card = document.createElement("div");
    card.className = "skeleton-card";
    card.setAttribute("aria-hidden", "true");
    card.innerHTML = `
      <div class="style-info">
        <div class="skeleton skeleton-line" style="width:28%"></div>
        <div class="skeleton skeleton-line" style="width:65%"></div>
      </div>
      <div class="skeleton skeleton-btn"></div>
    `;
    return card;
  }

  function showLoadingState() {
    const tabsContainer = $("#categoryTabs");
    if (tabsContainer) {
      tabsContainer.innerHTML = "";
      [80, 60, 92, 68, 76, 52, 84, 64].forEach(w => {
        const s = document.createElement("span");
        s.className = "category-tab skeleton skeleton-tab";
        s.style.width = w + "px";
        s.setAttribute("aria-hidden", "true");
        tabsContainer.appendChild(s);
      });
    }

    if (el.resultsGrid) {
      const keptAds = clearGridKeepingAds(el.resultsGrid);
      const skeletons = [];
      for (let i = 0; i < 8; i++) {
        skeletons.push(createSkeletonCard());
      }
      appendAroundAds(el.resultsGrid, keptAds, skeletons);
    }
  }

  async function loadFontCategories() {
    try {
      const response = await fetch('/fonts.json');
      if (!response.ok) {
        throw new Error(`Failed to load fonts.json: ${response.statusText}`);
      }
      fontCategories = await response.json();
      
      // Build a map for quick lookup
      Object.entries(fontCategories.categories).forEach(([key, category]) => {
        categoryFontMap[key] = category.fonts || [];
      });
      
      renderCategoryTabs();
      renderResults();
    } catch (error) {
      console.error("Error loading font categories:", error);
      // Fallback: show error message and render all fonts
      const tabsContainer = $("#categoryTabs");
      if (tabsContainer) {
        const failMsg = uiText("categoryLoad.failed", "Failed to load categories. Showing all fonts.");
        tabsContainer.innerHTML =
          '<div class="category-load-error">' + escapeHtml(failMsg) + '</div>';
      }
      renderResults();
    }
  }

  /* ===================
     RENDER: Decorations
     =================== */
  function renderDecorations() {
    if (window.UTG_VERTICAL_MODE) return;
    if (window.UTG_ZALGO_MODE) return;
    if (window.UTG_DECORATOR_MODE) return;
    if (window.UTG_TATTOO_MODE) return;
    if (window.UTG_SCROLL_MODE) return;
    if (window.UTG_REPEAT_MODE) return;
    if (window.UTG_CURSIVE_MODE) return;
    if (window.UTG_EVENT_MODE) return;
    if (!el.decorationGrid) return;

    const grid = el.decorationGrid;
    grid.innerHTML = "";

    // Real <button>s, not spans: a span with a click handler cannot be
    // reached with Tab or pressed with Enter/Space, and a screen reader does
    // not announce it as a control. Each chip is a toggle (pressing the
    // selected one clears it), so it carries aria-pressed; "None" is a plain
    // action. The CSS reset on these classes keeps the span look.
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "clear-decoration";
    clearBtn.textContent = "✕ " + uiText("decorationsNone", "None");
    clearBtn.addEventListener("click", () => {
      selectedDecoration = null;
      $$(".decoration-item").forEach((i) => {
        i.classList.remove("selected");
        i.setAttribute("aria-pressed", "false");
      });
      renderResults();
      notifyFlairChange();
    });
    grid.appendChild(clearBtn);

    const list = decorations[currentDecoTab] || [];
    list.forEach((deco) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "decoration-item";
      const isSelected = !!(selectedDecoration && selectedDecoration.text === deco.text);
      if (isSelected) item.classList.add("selected");
      item.setAttribute("aria-pressed", String(isSelected));
      // Only the label shows the sample word in the page's language; deco.text
      // stays the key that share links and the selection compare against.
      item.textContent = deco.text.replace(/\btext\b/, () => uiText("decorationSample", "text"));
      item.addEventListener("click", () => {
        const isSame = selectedDecoration && selectedDecoration.text === deco.text;

        $$(".decoration-item").forEach((i) => {
          i.classList.remove("selected");
          i.setAttribute("aria-pressed", "false");
        });

        if (isSame) {
          selectedDecoration = null;
        } else {
          selectedDecoration = deco;
          item.classList.add("selected");
          item.setAttribute("aria-pressed", "true");
        }
        renderResults();
        notifyFlairChange();
      });
      grid.appendChild(item);
    });
  }

  /* ===================
     RENDER: Scope control
     =================== */
  // Lazily inject the "Apply style to" control row directly above the results
  // grid. Injected from JS so it appears on every generator page without
  // editing each HTML file (skipped on the dedicated vertical/zalgo pages,
  // which run their own controllers).
  function ensureScopeControl() {
    if (window.UTG_VERTICAL_MODE || window.UTG_ZALGO_MODE || window.UTG_DECORATOR_MODE || window.UTG_TATTOO_MODE || window.UTG_CURSIVE_MODE || window.UTG_EVENT_MODE || window.UTG_SCROLL_MODE || window.UTG_REPEAT_MODE) return null;
    if (!el.resultsGrid) return null;

    let control = $("#scopeControl");
    if (control) return control;

    const host = el.resultsGrid.parentElement;
    if (!host) return null;

    control = document.createElement("div");
    control.className = "scope-control";
    control.id = "scopeControl";
    const scopeLabel = uiText("scopeControl.label", "Apply style to");
    const scopeAriaLabel = uiText("scopeControl.ariaLabel", "Choose how much text to style");
    const wholeText = uiText("scopeControl.whole", "Whole text");
    const wholeTitle = uiText("scopeControl.wholeTitle", "Style every line of your text.");
    const firstLineText = uiText("scopeControl.firstLine", "First line only");
    const firstLineTag = uiText("scopeControl.firstLineTag", "for posts");
    const firstLineTitle = uiText("scopeControl.firstLineTitle", "Style only the first line (your headline or hook) and leave the rest as plain, readable text — ideal for social posts.");
    // Sharing is a per-result action now (each card's own Share button, see
    // createStyleCard) — the scope row stays focused on how much text gets
    // styled, so the old page-level Share button is gone by design.
    control.innerHTML = `
      <span class="scope-control-label">${escapeHtml(scopeLabel)}</span>
      <div class="scope-chips" role="group" aria-label="${safeAttr(scopeAriaLabel)}">
        <button class="scope-chip${currentScope === "whole" ? " active" : ""}" type="button" data-scope="whole" title="${safeAttr(wholeTitle)}">${escapeHtml(wholeText)}</button>
        <button class="scope-chip${currentScope === "first-line" ? " active" : ""}" type="button" data-scope="first-line" title="${safeAttr(firstLineTitle)}">${escapeHtml(firstLineText)} <span class="scope-chip-tag">${escapeHtml(firstLineTag)}</span></button>
      </div>
    `;
    host.insertBefore(control, el.resultsGrid);

    $$(".scope-chip", control).forEach((chip) => {
      chip.addEventListener("click", () => {
        const scope = chip.getAttribute("data-scope");
        if (!scope || scope === currentScope || SCOPE_VALUES.indexOf(scope) === -1) return;
        currentScope = scope;
        persistScopePref();
        $$(".scope-chip", control).forEach((c) => c.classList.toggle("active", c === chip));

        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: "set_scope", scope: currentScope });

        renderSavedStyles();
        renderResults();
      });
    });

    return control;
  }

  // Lazily inject the "Add formatting" control (underline / strikethrough)
  // directly above the results grid. Opt-in per page via window.UTG_FORMAT_MARKS
  // so it only appears where the job calls for it — searchers explicitly want
  // "bold italic underline" / "bold italic strikethrough", a layer no
  // competitor generator serves cleanly. The toggles stack on top of whichever
  // style is generated, so every card in the grid gains the formatting at once.
  function ensureFormatControl() {
    if (!window.UTG_FORMAT_MARKS) return null;
    if (window.UTG_VERTICAL_MODE || window.UTG_ZALGO_MODE || window.UTG_DECORATOR_MODE || window.UTG_TATTOO_MODE || window.UTG_CURSIVE_MODE || window.UTG_EVENT_MODE || window.UTG_SCROLL_MODE || window.UTG_REPEAT_MODE) return null;
    if (!el.resultsGrid) return null;

    let control = $("#formatControl");
    if (control) return control;

    const host = el.resultsGrid.parentElement;
    if (!host) return null;

    control = document.createElement("div");
    control.className = "format-control";
    control.id = "formatControl";
    control.innerHTML = `
      <span class="format-control-label">${escapeHtml(uiText("formatControl.label", "Add formatting"))}</span>
      <div class="format-chips" role="group" aria-label="${safeAttr(uiText("formatControl.groupAriaLabel", "Layer underline or strikethrough on every style"))}">
        <button class="format-chip${formatMarks.underline ? " active" : ""}" type="button" data-format="underline" aria-pressed="${formatMarks.underline}"><span class="format-chip-demo">U̲n̲d̲e̲r̲l̲i̲n̲e̲</span></button>
        <button class="format-chip${formatMarks.strike ? " active" : ""}" type="button" data-format="strike" aria-pressed="${formatMarks.strike}"><span class="format-chip-demo">S̶t̶r̶i̶k̶e̶</span></button>
      </div>
    `;
    // Sit alongside the scope control if present, otherwise straight above the grid.
    const scopeControl = $("#scopeControl");
    if (scopeControl && scopeControl.parentElement === host) {
      host.insertBefore(control, scopeControl.nextSibling);
    } else {
      host.insertBefore(control, el.resultsGrid);
    }

    $$(".format-chip", control).forEach((chip) => {
      chip.addEventListener("click", () => {
        const key = chip.getAttribute("data-format");
        if (key !== "underline" && key !== "strike") return;
        formatMarks[key] = !formatMarks[key];
        persistFormatMarks();
        chip.classList.toggle("active", formatMarks[key]);
        chip.setAttribute("aria-pressed", String(formatMarks[key]));

        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: "set_format_mark", mark: key, on: formatMarks[key] });

        renderSavedStyles();
        renderResults();
      });
    });

    return control;
  }

  // Lazily inject the "Safe mode" toggle (F2) above the results grid. Present
  // on every standard generator page (same gating as the scope control) via
  // this JS injection — no per-page HTML edit, the same "build once in the
  // shared script, appears everywhere" pattern as the scope / format / word
  // counter rows. Default OFF, so cards render exactly as before until toggled.
  function ensureSafeModeControl() {
    if (window.UTG_VERTICAL_MODE || window.UTG_ZALGO_MODE || window.UTG_DECORATOR_MODE || window.UTG_TATTOO_MODE || window.UTG_CURSIVE_MODE || window.UTG_EVENT_MODE || window.UTG_SCROLL_MODE || window.UTG_REPEAT_MODE) return null;
    if (!el.resultsGrid) return null;

    let control = $("#safeModeControl");
    if (control) return control;

    const host = el.resultsGrid.parentElement;
    if (!host) return null;

    control = document.createElement("div");
    control.className = "safemode-control";
    control.id = "safeModeControl";
    const safeModeLabel = uiText("safeMode.label", "Paste safety");
    const safeModeAriaLabel = uiText("safeMode.ariaLabel", "Check which styles render on other people's devices");
    const safeModeToggleLabel = uiText("safeMode.toggleLabel", "Safe mode");
    const safeModeHint = uiText("safeMode.hint", "Flags styles that may show as boxes (▯) on other people's older phones.");
    control.innerHTML = `
      <span class="safemode-control-label">${escapeHtml(safeModeLabel)}</span>
      <div class="safemode-chips" role="group" aria-label="${safeAttr(safeModeAriaLabel)}">
        <button class="safemode-chip${safeMode ? " active" : ""}" type="button" data-safemode aria-pressed="${safeMode}">
          <span class="safemode-chip-dot" aria-hidden="true"></span><span class="safemode-chip-label">${escapeHtml(safeModeToggleLabel)}</span>
        </button>
      </div>
      <span class="safemode-hint">${escapeHtml(safeModeHint)}</span>
    `;
    // Sit after the format control if present, else after the scope control,
    // else straight above the grid.
    const formatControl = $("#formatControl");
    const scopeControl = $("#scopeControl");
    const anchor = (formatControl && formatControl.parentElement === host && formatControl) ||
      (scopeControl && scopeControl.parentElement === host && scopeControl) || null;
    if (anchor) {
      host.insertBefore(control, anchor.nextSibling);
    } else {
      host.insertBefore(control, el.resultsGrid);
    }

    const chip = $(".safemode-chip", control);
    if (chip) {
      chip.addEventListener("click", () => {
        safeMode = !safeMode;
        persistSafeMode();
        chip.classList.toggle("active", safeMode);
        chip.setAttribute("aria-pressed", String(safeMode));

        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: "set_safe_mode", on: safeMode });

        renderSavedStyles();
        renderResults();
      });
    }

    return control;
  }

  // Live word/character stats under the main input. charCount/charCountWrapper
  // already show a bare "n/max" limit indicator inside the box (kept as-is);
  // this adds the word count competitors bundle next to their font tools
  // (see word-counter / character-counter search demand) as one small line
  // right under the input, on every page that shares this generator — no
  // per-page markup needed since it's anchored off #mainInput itself.
  function ensureTextStats() {
    if (!el.mainInput) return null;
    let bar = $("#textStatsBar");
    if (bar) return bar;

    const anchor = el.mainInput.parentElement;
    if (!anchor || !anchor.parentNode) return null;

    bar = document.createElement("div");
    bar.className = "text-stats-bar";
    bar.id = "textStatsBar";
    bar.hidden = true;
    const zeroWords = uiText("textStats.wordPlural", "{n} words").replace("{n}", "0");
    const zeroChars = uiText("textStats.charPlural", "{n} characters").replace("{n}", "0");
    bar.innerHTML =
      `<span id="textStatsWords">${escapeHtml(zeroWords)}</span>` +
      '<span class="text-stats-sep" aria-hidden="true">·</span>' +
      `<span id="textStatsChars">${escapeHtml(zeroChars)}</span>`;
    anchor.parentNode.insertBefore(bar, anchor.nextSibling);

    el.textStatsBar = bar;
    el.textStatsWords = $("#textStatsWords", bar);
    el.textStatsChars = $("#textStatsChars", bar);
    return bar;
  }

  function applyTextStats(val) {
    if (!el.textStatsBar) return;
    const trimmed = val.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const chars = Array.from(val).length;
    el.textStatsBar.hidden = chars === 0;
    el.textStatsWords.textContent = words === 1
      ? uiText("textStats.wordSingular", "1 word")
      : uiText("textStats.wordPlural", "{n} words").replace("{n}", String(words));
    el.textStatsChars.textContent = chars === 1
      ? uiText("textStats.charSingular", "1 character")
      : uiText("textStats.charPlural", "{n} characters").replace("{n}", String(chars));
  }

  /* ===================
     RENDER: Saved styles
     =================== */
  // The hint promises the list outlives the visit. When the browser refused
  // the write (blocked site data, private mode, a full quota) the store keeps
  // it for this page only, so an English page says that instead. No locale
  // ships this sentence, so a translated page keeps its hint as it was.
  const UNSAVED_HINT_EN = "This browser blocked storage, so these are kept only until you leave this page.";
  function savedHintText() {
    if (PAGE_LANG === "en" && UTG.saved && UTG.saved.unsaved && UTG.saved.unsaved()) return UNSAVED_HINT_EN;
    return uiText("savedStyles.hint", "Saved on this device — they'll be waiting here when you come back.");
  }

  // Lazily build the "Your saved styles" section above the results grid.
  function ensureSavedSection() {
    if (!el.resultsGrid) return null;
    let section = $("#savedSection");
    if (section) return section;

    const host = el.resultsGrid.closest("main") || el.resultsGrid.parentElement;
    if (!host) return null;

    section = document.createElement("section");
    section.className = "saved-section";
    section.id = "savedSection";
    section.setAttribute("aria-label", uiText("savedStyles.ariaLabel", "Your saved styles"));
    section.hidden = true;
    const savedHeading = uiText("savedStyles.heading", "Your saved styles");
    const savedClearAll = uiText("savedStyles.clearAll", "Clear all");
    const savedHint = savedHintText();
    section.innerHTML = `
      <div class="saved-header">
        <h2 class="saved-title">★ ${escapeHtml(savedHeading)}</h2>
        <button class="saved-clear" id="savedClearBtn" type="button">${escapeHtml(savedClearAll)}</button>
      </div>
      <p class="saved-hint">${escapeHtml(savedHint)}</p>
      <div class="results-grid saved-grid" id="savedGrid"></div>
    `;
    host.insertBefore(section, host.firstChild);

    const clearBtn = $("#savedClearBtn", section);
    if (clearBtn) {
      clearBtn.addEventListener("click", (e) => {
        if (UTG.saved) UTG.saved.clear("style");
        renderSavedStyles();
        renderResults();
        // Clearing hides the panel that holds this button. A keyboard press
        // (detail 0) goes back to the text box; a tap stays put, so a phone
        // does not open its keyboard.
        if (e.detail === 0 && section.hidden && el.mainInput) el.mainInput.focus();
      });
    }
    return section;
  }

  function renderSavedStyles() {
    if (window.UTG_VERTICAL_MODE) return;
    if (window.UTG_ZALGO_MODE) return;
    if (window.UTG_DECORATOR_MODE) return;
    if (window.UTG_TATTOO_MODE) return;
    if (window.UTG_SCROLL_MODE) return;
    if (window.UTG_REPEAT_MODE) return;
    if (window.UTG_CURSIVE_MODE) return;
    if (window.UTG_EVENT_MODE) return;
    if (!el.resultsGrid) return;

    const section = ensureSavedSection();
    if (!section) return;

    const grid = $("#savedGrid", section);
    if (!grid) return;

    const names = savedStyleNames();
    const valid = names.filter((name) => stylesRegistry[name]);

    // Drop any saved names that no longer exist in the registry. An empty
    // registry means styles.js did not load, not that every style is gone.
    if (valid.length !== names.length && UTG.saved && Object.keys(stylesRegistry).length) {
      names.forEach((name) => {
        if (!stylesRegistry[name]) UTG.saved.set({ type: "style", value: name, label: name }, false);
      });
    }

    if (valid.length === 0) {
      section.hidden = true;
      grid.innerHTML = "";
      return;
    }

    section.hidden = false;
    const hint = $(".saved-hint", section);
    if (hint) {
      hint.textContent = savedHintText();
      // No locale ships the "blocked storage" sentence, and the locale hint
      // promises the list will be here next visit, which is then untrue.
      hint.hidden = PAGE_LANG !== "en" && !!(UTG.saved && UTG.saved.unsaved && UTG.saved.unsaved());
    }
    const keptAds = clearGridKeepingAds(grid);

    const inputText = el.mainInput ? el.mainInput.value : "";
    const isDemo = !inputText;
    const asTyped = applyFormatMarks(inputText || DEMO_TEXT);
    const cards = [];
    valid.forEach((name) => {
      const style = stylesRegistry[name];
      const converted = applyFormatMarks(applyScope(inputText || DEMO_TEXT, style));
      const decorated = converted ? applyDecoration(converted) : "";
      cards.push(createStyleCard(name, converted, selectedDecoration ? decorated : null, style, isDemo, converted === asTyped));
    });
    appendAroundAds(grid, keptAds, cards);
  }

  /* ===================
     RENDER: Results
     =================== */
  /* ===================
     AD-SAFE GRID CLEARING
     =================== */
  // AdSense Auto Ads inserts its in-page units as <div class="google-auto-placed">
  // (wrapping an <ins class="adsbygoogle">) BETWEEN the cards of #resultsGrid:
  // the grid is the largest block of content on a generator page, so it takes
  // the first placements. Wiping the grid with innerHTML = "" on every input
  // event destroyed those units, and Auto Ads never re-placed them. Measured
  // on the live homepage (mobile, 2026-09-20): 2 of the 6 in-page units sat
  // inside #resultsGrid before typing and 0 after, with the survivors 3,800px
  // and further below the fold in the FAQ. A destroyed unit is an ad request
  // spent on an impression nobody could view, on the one page region the
  // visitor actually scrolls. So a re-render keeps every auto-placed node
  // exactly where it was, ordinally, and rebuilds the cards around it.
  //
  // The kept node is never detached and re-inserted: moving an <iframe>
  // reloads it, which would blank a filled ad. Cards are inserted around it.
  function isAutoPlacedAd(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.classList.contains("google-auto-placed")) return true;
    return node.tagName === "INS" && node.classList.contains("adsbygoogle");
  }

  // Removes every child of `grid` except auto-placed ad nodes. Returns those
  // nodes together with the number of non-ad children that preceded each, so
  // appendAroundAds() can restore the same ordinal position.
  function clearGridKeepingAds(grid) {
    const kept = [];
    let seen = 0;
    Array.from(grid.childNodes).forEach((child) => {
      if (isAutoPlacedAd(child)) {
        kept.push({ node: child, before: seen });
      } else {
        if (child.nodeType === 1) seen += 1;
        grid.removeChild(child);
      }
    });
    return kept;
  }

  // Inserts `nodes` into `grid` so that each kept ad still has the same number
  // of cards before it as it had before the clear (or ends up last when the
  // new set is shorter).
  function appendAroundAds(grid, kept, nodes) {
    let k = 0;
    nodes.forEach((node, i) => {
      while (k < kept.length && kept[k].before <= i) k += 1;
      grid.insertBefore(node, k < kept.length ? kept[k].node : null);
    });
  }

  // Script-aware order (2026-11-07). The registry's map fonts (bold, script,
  // bubble and the rest: 50 of 114 styles) have glyphs for Latin letters only,
  // so text typed with no Latin letter at all comes back from them unchanged.
  // On the Popular tab that was 9 of 11 cards on the ru, ar, ja, hi, ko and th
  // homes, each a Copy button that copies the visitor's own text back. For that
  // input the cards are ranked by what the style actually did to it, measured
  // on the output, so no style list has to be kept in step with the registry:
  //   0 frame or wrap: every letter kept, in order (꧁༺ … ༻꧂, ❨word❩)
  //   1 case change: same letters, other case (Cyrillic, Greek, Armenian)
  //   2 mark overlay: combining strike/underline marks (rendering varies by
  //     script, so after the frames)
  //   3 everything else that changed it: reversed, redacted, partly flipped
  //   4 unchanged
  // Mixed input ("Jane Привет") is left in the usual order: the fonts still
  // style its Latin part.
  const NON_LATIN_TIER_UNCHANGED = 4;
  function isNonLatinLetterInput(text) {
    return /\p{L}/u.test(text) && !/\p{Script=Latin}/u.test(text);
  }
  function nonLatinTier(input, output) {
    if (!output || output === input) return NON_LATIN_TIER_UNCHANGED;
    const noMarks = (s) => s.normalize("NFD").replace(/\p{M}/gu, "");
    if (noMarks(output) === noMarks(input)) return 2;
    const letters = (s) => (s.match(/[\p{L}\p{M}\p{N}]/gu) || []).join("");
    const inLetters = letters(input);
    if (letters(output) === inLetters) return 0;
    if (letters(output).toLocaleLowerCase() === inLetters.toLocaleLowerCase()) return 1;
    return 3;
  }

  function renderResults() {
    if (window.UTG_VERTICAL_MODE) return;
    if (window.UTG_ZALGO_MODE) return;
    if (window.UTG_DECORATOR_MODE) return;
    if (window.UTG_TATTOO_MODE) return;
    if (window.UTG_SCROLL_MODE) return;
    if (window.UTG_REPEAT_MODE) return;
    if (window.UTG_CURSIVE_MODE) return;
    if (window.UTG_EVENT_MODE) return;
    if (!el.resultsGrid) return;

    const grid = el.resultsGrid;
    const inputText = el.mainInput ? el.mainInput.value : "";

    const keptAds = clearGridKeepingAds(grid);

    const entries = Object.entries(stylesRegistry);

    // Apply family/group filtering with priority logic:
    // If UTG_GROUP is set, show only that group
    // Else if UTG_FAMILY is set, show only that family
    // Else show all
    let familyGroupFiltered = entries;
    if (currentGroup !== "all") {
      // Group filter takes priority
      familyGroupFiltered = entries.filter(([name, style]) => {
        return style && isStyleInGroup(style, currentGroup);
      });
    } else if (currentFamily !== "all") {
      // Family filter if no group specified
      familyGroupFiltered = entries.filter(([name, style]) => {
        return style && isStyleInFamily(style, currentFamily);
      });
    }

   // Slug-based filtering (for usecase pages that curate specific fonts)
    const allowedSlugs = window.UTG_FONT_SLUGS || null;
    if (allowedSlugs) {
      familyGroupFiltered = familyGroupFiltered.filter(([name, style]) => {
        return style && style.slug && allowedSlugs.includes(style.slug);
      });
    }

    // Apply remaining filters
    const filtered = familyGroupFiltered.filter(([name, style]) => {
      if (!style) return false;
      if (!allowedSlugs && !isStyleInCategory(name, currentCategory)) return false;
      if (!isStyleMatchingSearch(name, searchQuery)) return false;
      return true;
    });

    // Most-copied styles first (recency breaks ties); untouched styles keep
    // registry order thanks to stable sort. Copying doesn't rerender, so
    // cards never jump around mid-session — the order upgrades on return.
    filtered.sort((a, b) =>
      usageCount(b[0]) - usageCount(a[0]) || usageLast(b[0]) - usageLast(a[0])
    );

    // Text with no Latin letter: rank by what each style did to it (see
    // nonLatinTier). The sort is stable, so the usage order above survives
    // inside each tier. On the untouched default Popular tab, a card that would
    // copy the text back unchanged gives its place to a registry style that
    // frames, re-cases or marks it. The number of cards stays the same; each
    // card now carries the safety pill that only unchanged cards omit, which
    // is the grid a Latin-input visitor already gets.
    let ordered = filtered;
    if (inputText && isNonLatinLetterInput(inputText)) {
      const tierOf = new Map();
      const tier = (entry) => {
        if (!tierOf.has(entry[0])) tierOf.set(entry[0], nonLatinTier(inputText, applyScope(inputText, entry[1])));
        return tierOf.get(entry[0]);
      };
      ordered = filtered.slice().sort((a, b) => tier(a) - tier(b));
      const defaultPopular = currentCategory === "popular" && !searchQuery && !allowedSlugs &&
        currentGroup === "all" && currentFamily === "all";
      if (defaultPopular) {
        const keep = ordered.filter((entry) => tier(entry) < NON_LATIN_TIER_UNCHANGED);
        const shown = new Set(keep.map((entry) => entry[0]));
        // The tab's own working cards stay; only the freed places are filled.
        const extra = entries
          .filter(([name, style]) => style && !shown.has(name) && tier([name, style]) <= 2)
          .sort((a, b) => tier(a) - tier(b))
          .slice(0, Math.max(0, filtered.length - keep.length));
        ordered = keep.concat(extra).sort((a, b) => tier(a) - tier(b));
      }
    }

    // A ?style= link must show the style it names. A saved card can be shared
    // from a page whose family or slug list leaves that style out, and the
    // recipient then opened the link to a grid without it. Only on the view
    // the page opened with: a tab, a search or a page filter is the visitor's
    // own choice, and Facebook's name mode must keep the style out.
    if (sharedStyleName && currentCategory === initialCategory && !searchQuery &&
        allowedSlugs === initialSlugs &&
        !ordered.some(([name]) => name === sharedStyleName)) {
      ordered = [[sharedStyleName, stylesRegistry[sharedStyleName]]].concat(ordered);
    }

    const isDemo = !inputText;
    const asTyped = applyFormatMarks(inputText || DEMO_TEXT);
    let count = 0;

    const cards = [];
    ordered.forEach(([name, style]) => {
      const converted = applyFormatMarks(applyScope(inputText || DEMO_TEXT, style));
      const decorated = converted ? applyDecoration(converted) : "";
      cards.push(createStyleCard(name, converted, selectedDecoration ? decorated : null, style, isDemo, converted === asTyped));
      count += 1;
      if (window.UTG_FORMULA_MODE === true && style.signs) cards.push(createFormulaCard(style, inputText || DEMO_TEXT, isDemo));
    });
    appendAroundAds(grid, keptAds, cards);

    if (ordered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "style-card";
      empty.innerHTML = `
        <div class="style-info">
          <p class="style-preview placeholder">${STR.noStyles}</p>
        </div>
      `;
      grid.appendChild(empty);
    }

    UTG.revealSharedCard(grid);
  }

  /* ===================
     PLATFORM PREVIEW
     =================== */
  // "See it before you paste it" — renders the styled text inside lightweight
  // CSS mockups of real platform UIs. One shared modal, built on first use.
  const PREVIEW_PLATFORMS = [
    { key: "instagram", label: "Instagram" },
    { key: "linkedin", label: "LinkedIn" },
    { key: "discord", label: "Discord" },
    { key: "x", label: "X" },
    { key: "whatsapp", label: "WhatsApp" },
    { key: "tiktok", label: "TikTok" }
  ];

  // Aliases for English platform hubs whose path segment is not the key.
  const PREVIEW_SEGMENT_ALIASES = { twitter: "x" };
  // The frame a page with no verified destination opens on. Not a tab: it
  // stands for no platform, so no tab is shown as selected while it is up.
  const PREVIEW_GENERIC = "generic";

  function previewKeyForPath(path) {
    const seg = (String(path || "").split("/")[1] || "").toLowerCase();
    const key = PREVIEW_SEGMENT_ALIASES[seg] || seg;
    return PREVIEW_PLATFORMS.some((p) => p.key === key) ? key : "";
  }

  function defaultPreviewPlatform() {
    const forced = (window.UTG_PREVIEW_PLATFORM || "").toLowerCase();
    if (PREVIEW_PLATFORMS.some((p) => p.key === forced)) return forced;
    const own = previewKeyForPath(window.location.pathname);
    if (own) return own;
    // A locale page's own slug is translated (/id/font-tiktok/, /id/font-wa/),
    // so the first path segment is the locale code and never matched: those
    // pages opened on Instagram while a TikTok or WhatsApp mockup existed.
    // The page's English parent names the platform.
    const enLink = document.querySelector('link[rel="alternate"][hreflang="en"]');
    if (enLink) {
      try {
        const parent = previewKeyForPath(new URL(enLink.getAttribute("href"), window.location.origin).pathname);
        if (parent) return parent;
      } catch (err) { /* malformed href: fall through */ }
    }
    /* No verified destination. The homepage and each locale homepage keep the
       Instagram frame they have always opened on: which frame a homepage
       should show is still an open owner decision (2026-11-10), so it
       is left exactly as it was. Every other page used to fall through to
       Instagram as well, which showed a Facebook or category page's text in a
       fake Instagram profile. Those pages now open on a plainly generic frame
       labelled as such, and the tabs still offer every real mockup. */
    if (isHomePath(window.location.pathname)) return "instagram";
    return PREVIEW_GENERIC;
  }
  // "/" or "/<the page's own language>/": the site's homepages, and nothing
  // else (a two-letter directory that is not this page's language is not one).
  function isHomePath(path) {
    const p = String(path || "/").replace(/index\.html$/, "").toLowerCase();
    if (p === "/") return true;
    const lang = (document.documentElement.getAttribute("lang") || "").toLowerCase();
    return !!lang && (p === "/" + lang + "/" || p === "/" + lang);
  }

  let previewPlatform = defaultPreviewPlatform();
  let previewStyleName = "";
  let previewLastFocus = null;

  // Each mockup takes the styled text as a plain string; it is inserted with
  // textContent (never innerHTML), so no escaping gymnastics are needed.
  /* The mockup chrome is deliberately LANGUAGE-NEUTRAL: icons, numbers and
     neutral placeholder bars, never prose.

     This modal renders on 29 locales, and its chrome depicts a THIRD-PARTY
     product's interface rather than this site's own copy — so the correct
     German for Instagram's "followers" is whatever Instagram itself says,
     which is a fact about Instagram, not a translation we may author. It is
     also not harvestable: measured 2026-09-10, `Follower` appears on 0 of the
     site's German pages and フォロワー on 0 of its Japanese ones, and the one
     word that IS in locales/*.json (a display name) exists in only 15 of 31
     files. Both harvests land half-and-half, which ships a mockup that is
     half English on every locale — worse than either extreme.

     So the labels are dropped instead of guessed. X and WhatsApp were already
     built this way (`💬 12`, `🔁 34`, `9:41 ✓✓`); this applies the mockups'
     own existing convention to the other four. The user's styled text is the
     content here — it goes in .pv-text — and everything else is scaffolding
     whose job is to make the frame recognisable, which layout, colour and the
     avatar do without a single word. */
  function buildMockup(platform) {
    const av = `<span class="pv-avatar" aria-hidden="true"></span>`;
    const name = `<span class="pv-ph pv-ph-name" aria-hidden="true"></span>`;
    const sub = `<span class="pv-ph pv-ph-sub" aria-hidden="true"></span>`;
    switch (platform) {
      case "instagram":
        return `
          <div class="pv-mock pv-instagram">
            <div class="pv-ig-head">${av}<div class="pv-ig-stats"><span><b>128</b> 📷</span><span><b>3,410</b> 👥</span><span><b>512</b> 👤</span></div></div>
            <div class="pv-ig-name">${name}</div>
            <div class="pv-text pv-ig-bio"></div>
            <div class="pv-ig-btn">✎</div>
          </div>`;
      case "linkedin":
        return `
          <div class="pv-mock pv-linkedin">
            <div class="pv-li-head">${av}<div><div class="pv-li-name">${name}</div><div class="pv-li-sub">${sub}</div><div class="pv-li-sub">2h · 🌐</div></div></div>
            <div class="pv-text pv-li-body"></div>
            <div class="pv-li-actions"><span>👍</span><span>💬</span><span>↗</span></div>
          </div>`;
      case "discord":
        return `
          <div class="pv-mock pv-discord">
            <div class="pv-dc-row">${av}<div><span class="pv-dc-name">${name}</span><span class="pv-dc-time">09:41</span><div class="pv-text pv-dc-msg"></div></div></div>
          </div>`;
      case "x":
        return `
          <div class="pv-mock pv-x">
            <div class="pv-x-head">${av}<div><span class="pv-x-name">${name}</span> <span class="pv-x-handle">${sub} · 2h</span></div></div>
            <div class="pv-text pv-x-body"></div>
            <div class="pv-x-actions"><span>💬 12</span><span>🔁 34</span><span>♥ 208</span></div>
          </div>`;
      case "whatsapp":
        return `
          <div class="pv-mock pv-whatsapp">
            <div class="pv-wa-bubble"><div class="pv-text pv-wa-msg"></div><span class="pv-wa-meta">9:41 ✓✓</span></div>
          </div>`;
      case "tiktok":
        return `
          <div class="pv-mock pv-tiktok">
            <div class="pv-tt-row">${av}<div><div class="pv-tt-name">${name}</div><div class="pv-text pv-tt-msg"></div><div class="pv-tt-meta">2h · 💬</div></div><span class="pv-tt-like">♥<br>1.2K</span></div>
          </div>`;
      case PREVIEW_GENERIC:
        return `
          <div class="pv-mock pv-generic">
            <div class="pv-gen-head">${av}<div>${name}</div></div>
            <div class="pv-text pv-gen-body"></div>
            <p class="pv-gen-note">${escapeHtml(uiText("stylePreview.illustrative", "Generic preview, not a specific app"))}</p>
          </div>`;
      default:
        return `<div class="pv-mock"><div class="pv-text"></div></div>`;
    }
  }

  function ensurePreviewModal() {
    let modal = $("#previewModal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.className = "preview-modal";
    modal.id = "previewModal";
    modal.hidden = true;
    modal.innerHTML = `
      <div class="preview-backdrop" data-preview-close></div>
      <div class="preview-dialog" role="dialog" aria-modal="true" aria-label="${safeAttr(uiText("stylePreview.dialogAriaLabel", "Platform preview"))}">
        <div class="preview-head">
          <span class="preview-title" id="previewTitle">${escapeHtml(uiText("stylePreview.title", "Preview"))}</span>
          <button class="preview-close" type="button" data-preview-close aria-label="${safeAttr(uiText("stylePreview.closeAriaLabel", "Close preview"))}">✕</button>
        </div>
        <div class="preview-tabs" role="tablist">
          ${PREVIEW_PLATFORMS.map((p) =>
            `<button class="preview-tab" type="button" role="tab" data-platform="${p.key}">${p.label}</button>`
          ).join("")}
        </div>
        <div class="preview-body" id="previewBody"></div>
        <!-- No caveat line here on purpose. It used to read "Simulated look —
             fonts can differ slightly per device and app version." in English
             on all 29 locales, and its content is already delivered TRANSLATED:
             safetyPillHtml() renders a per-style device-variation badge on
             every card (ui.safetyBadges.*, present in all 30 locale files), on
             the very card whose Preview button opened this modal. The modal's
             own title is already the word "preview" in the reader's language,
             which is what carried "simulated". -->
      </div>
    `;
    document.body.appendChild(modal);

    // Tab wraps inside the dialog (first <-> last) as a second guard; the page
    // behind is also made inert while it is open (setPageInert).
    modal.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const items = Array.prototype.filter.call(
        modal.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])"),
        (n) => !n.disabled && !n.hidden
      );
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });

    modal.addEventListener("click", (e) => {
      if (e.target.closest("[data-preview-close]")) closePreview();
      const tab = e.target.closest(".preview-tab");
      if (tab) {
        previewPlatform = tab.dataset.platform || previewPlatform;
        renderPreviewBody();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !modal.hidden) closePreview();
    });

    return modal;
  }

  function previewTextFor(styleName) {
    const style = stylesRegistry[styleName];
    if (!style) return "";
    const source = (el.mainInput && el.mainInput.value) || DEMO_TEXT;
    const converted = applyFormatMarks(applyScope(source, style));
    return selectedDecoration ? applyDecoration(converted) : converted;
  }

  function renderPreviewBody() {
    const modal = ensurePreviewModal();
    const body = $("#previewBody", modal);
    const title = $("#previewTitle", modal);
    if (!body) return;

    $$(".preview-tab", modal).forEach((t) =>
      t.classList.toggle("active", t.dataset.platform === previewPlatform)
    );
    if (title) {
      title.textContent = previewStyleName
        ? uiText("stylePreview.titleFor", "{style} preview").replace("{style}", previewStyleName)
        : uiText("stylePreview.title", "Preview");
    }

    body.innerHTML = buildMockup(previewPlatform);
    const textEl = $(".pv-text", body);
    if (textEl) textEl.textContent = previewTextFor(previewStyleName);
  }

  /* While the dialog is open the rest of the page is inert: not focusable, not
     clickable, hidden from assistive tech. Only what this sets is undone on
     close, so an element that was already inert stays that way. */
  let previewInerted = [];
  function setPageInert(on) {
    if (on) {
      previewInerted = [];
      Array.prototype.forEach.call(document.body.children, (n) => {
        if (n.nodeType !== 1 || n.id === "previewModal") return;
        if (/^(SCRIPT|STYLE|LINK|NOSCRIPT)$/.test(n.tagName) || n.hasAttribute("inert")) return;
        n.setAttribute("inert", "");
        previewInerted.push(n);
      });
    } else {
      previewInerted.forEach((n) => n.removeAttribute("inert"));
      previewInerted = [];
    }
  }

  function openPreview(styleName) {
    if (!stylesRegistry[styleName]) return;
    previewStyleName = styleName;
    previewLastFocus = document.activeElement;
    const modal = ensurePreviewModal();
    renderPreviewBody();
    modal.hidden = false;
    document.body.classList.add("preview-open");
    setPageInert(true);
    const closeBtn = $(".preview-close", modal);
    if (closeBtn) closeBtn.focus();

    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: "preview_open",
      preview_platform: previewPlatform,
      style_name: styleName
    });
  }

  function closePreview() {
    const modal = $("#previewModal");
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove("preview-open");
    setPageInert(false);
    if (previewLastFocus && typeof previewLastFocus.focus === "function") {
      previewLastFocus.focus();
    }
  }

  /* ===================
     EVENTS
     =================== */
  function bindEvents() {
    let urlSyncTimer = null;

    // Analytics: one generate_text per page session, ~800ms after the visitor
    // stops typing. The generator renders on every keystroke, so the event has
    // to mean "someone used it", not "renderResults() ran".
    let generateEventSent = false;
    const queueGenerateEvent = debounce(() => {
      const len = el.mainInput.value.trim().length;
      if (generateEventSent || len < 2) return;
      generateEventSent = true;

      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: "generate_text",
        input_length: len,
        locale: PAGE_LANG
      });
    }, 800);

    // Only a real change to the text counts. A ?q= link fills the field before
    // any listener is bound, and several pages dispatch a synthetic "input" on
    // #mainInput purely to force a re-render (the mood tabs on
    // category/classified and usecase/bio-font, before-after-emoji's arc
    // switcher) — neither is generator use. Quick-fill chips, which do change
    // the text, still count.
    let lastTrackedValue = el.mainInput ? el.mainInput.value : "";
    function trackGenerateUse() {
      const val = el.mainInput.value;
      if (generateEventSent || val === lastTrackedValue) return;
      lastTrackedValue = val;
      if (val.trim().length >= 2) queueGenerateEvent();
    }

    // A paste longer than the room left under the box's maxlength is cut by
    // the browser at a UTF-16 unit, which can split an emoji: a family emoji
    // pasted with three characters to spare left "man + zero-width joiner"
    // (measured in Chromium, 2026-11-15). Paste only the whole graphemes
    // that fit instead; a paste that fits is left to the browser.
    if (el.mainInput && el.mainInput.maxLength > 0) {
      el.mainInput.addEventListener("paste", (e) => {
        const box = el.mainInput;
        const data = e.clipboardData ? e.clipboardData.getData("text/plain") : "";
        const start = box.selectionStart;
        const end = box.selectionEnd;
        if (!data || start == null || end == null) return;
        const room = box.maxLength - (box.value.length - (end - start));
        if (data.length <= room) return;
        e.preventDefault();
        let fit = "";
        for (const g of graphemes(data)) {
          if (fit.length + g.length > room) break;
          fit += g;
        }
        if (!fit) return;
        box.setRangeText(fit, start, end, "end");
        box.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }

    function syncInputUI() {
      const val = el.mainInput.value;
      const len = val.length;
      if (el.charCount) el.charCount.textContent = String(len);
      if (el.charCountWrapper) el.charCountWrapper.hidden = len === 0;
      if (el.inputClearBtn) el.inputClearBtn.hidden = len === 0;
      applyTextStats(val);
    }
    // Typed text stays on the device (2026-11-07). This used to write the
    // input into ?q= on every pause, so a typed name sat in the address bar,
    // in the page_location of every analytics event that followed, and in
    // the request line of every reload, while the FAQ on / and 16 locale
    // homes says nothing you type is sent to a server. Now a draft lives in
    // this tab's sessionStorage (it survives reload and Back, and dies with
    // the tab, as the URL copy did), and the URL carries text only when the
    // visitor shares on purpose (UTG.buildShareUrl). An inbound ?q= link
    // still opens filled; the first edit drops the stale ?q= from the bar.
    function persistDraft() {
      const val = el.mainInput.value;
      try {
        if (val) sessionStorage.setItem(DRAFT_KEY, val);
        else sessionStorage.removeItem(DRAFT_KEY);
      } catch (err) { /* storage blocked: the draft simply does not survive a reload */ }
      dropInboundQuery(val);
    }

    // A keystroke paints before the cards are rebuilt (2026-12-19). Real-user
    // speed data named #mainInput as the slowest interaction on the site, and
    // most of each keystroke's wait was the rebuild below running before the
    // browser could show the typed letter (on a phone-class CPU, 12x slower
    // than a desktop, the worst keystroke on /id/usecase/nama-keren/ took
    // 368 ms to paint, 168 ms with this change). A typed change now updates
    // the box and its counters at once and rebuilds the cards just after
    // that frame is painted, once however many keystrokes arrived in
    // between. A synthetic input (the clear button, a paste trimmed to fit, a
    // page's own mode tabs) still rebuilds at once, because the code that
    // sent it may read the grid next.
    let resultsFrame = 0;
    let resultsTimer = 0;
    function renderResultsNow() {
      if (resultsFrame) cancelAnimationFrame(resultsFrame);
      clearTimeout(resultsTimer);
      resultsFrame = 0;
      resultsTimer = 0;
      renderSavedStyles();
      renderResults();
    }
    function renderResultsAfterPaint() {
      if (resultsFrame || resultsTimer) return;
      resultsFrame = requestAnimationFrame(() => {
        resultsFrame = 0;
        resultsTimer = setTimeout(renderResultsNow, 0);
      });
    }
    function resultsPending() {
      return Boolean(resultsFrame || resultsTimer);
    }

    if (el.mainInput) {
      el.mainInput.addEventListener("input", (e) => {
        syncInputUI();
        trackGenerateUse();
        clearTimeout(urlSyncTimer);
        urlSyncTimer = setTimeout(persistDraft, 400);
        if (e.isTrusted) renderResultsAfterPaint();
        else renderResultsNow();
      });

      // Ctrl/Cmd+Enter copies the top result (saved styles first) without
      // leaving the input — plain Enter still inserts a newline.
      el.mainInput.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || (!e.ctrlKey && !e.metaKey)) return;
        // The last keystroke's cards may not be built yet: build them, so
        // the copy is of the text in the box.
        if (resultsPending()) renderResultsNow();
        const topBtn = $("#savedGrid .copy-btn:not([disabled])") ||
          $("#resultsGrid .copy-btn:not([disabled])");
        if (!topBtn) return;
        e.preventDefault();
        topBtn.click();
      });
    }

    if (el.inputClearBtn && CLEAR_INPUT_LABELS[PAGE_LANG] &&
        el.inputClearBtn.getAttribute("aria-label") === "Clear input") {
      el.inputClearBtn.setAttribute("aria-label", CLEAR_INPUT_LABELS[PAGE_LANG]);
    }

    if (el.inputClearBtn && el.mainInput) {
      el.inputClearBtn.addEventListener("click", () => {
        el.mainInput.value = "";
        // A real input event, so every listener on the box (the accent
        // notice, the gothic live preview, the name checker mirror) sees the
        // clear. Setting .value fires nothing, which left the accent notice
        // on screen above an empty box.
        el.mainInput.dispatchEvent(new Event("input", { bubbles: true }));
        clearTimeout(urlSyncTimer);
        persistDraft();
        el.mainInput.focus();
      });
    }

    if (el.searchInput) {
      el.searchInput.addEventListener("input", (e) => {
        searchQuery = e.target.value || "";
        renderResults();
      });
    }

    $$(".decoration-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        $$(".decoration-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        currentDecoTab = tab.dataset.decoTab || "symbols";
        selectedDecoration = null;
        renderDecorations();
        renderResults();
        notifyFlairChange();
      });
    });

    // "Surprise" — one tap generates a full ready-to-paste name: a random flair
    // from the active tab applied across the grid, then a random styled card
    // copied to the clipboard (reusing the normal copy path + toast). Generative
    // selection, deterministic paste-safe output.
    const surpriseBtn = $("#surpriseBtn");
    if (surpriseBtn) {
      surpriseBtn.addEventListener("click", () => {
        const list = decorations[currentDecoTab] || [];
        if (list.length) {
          selectedDecoration =
            UTG.flair && UTG.flair.pickRandom
              ? UTG.flair.pickRandom(list)
              : list[Math.floor(Math.random() * list.length)];
          renderDecorations();
        }
        renderResults();
        notifyFlairChange();
        // Copy a random result so one tap yields a finished name. Falls back
        // silently when the input is empty (every card is a disabled demo).
        const copyable = $$("#resultsGrid .copy-btn:not([disabled])");
        if (copyable.length) {
          const pick = copyable[Math.floor(Math.random() * copyable.length)];
          if (pick.scrollIntoView) pick.scrollIntoView({ block: "center", behavior: "smooth" });
          const card = pick.closest(".style-card");
          if (card) {
            card.classList.add("surprise-hit");
            setTimeout(() => card.classList.remove("surprise-hit"), 1200);
          }
          pick.click();
        }
      });
    }

$$(".faq-question").forEach((q) => {
      q.addEventListener("click", () => {
        q.parentElement.classList.toggle("open");
      });
    });



// Per-result Share — delegated like copy/save, so it needs no per-card
// listeners, carries no IDs, and survives every rerender. The card only
// provides the creation state (its style via data-style, the live input);
// UTG.shareCreation owns the act of sharing.



document.addEventListener("click", async (e) => {
  const btn = e.target.closest ? e.target.closest(".glyph-copy") : null;
  if (!btn) return;

  const text = btn.dataset.text || btn.textContent || "";
  if (!text) return;

  try {
    await writeClipboard(text);
    btn.classList.remove("copy-error");

    // header.js owns the copy-identity helper (it loads on every page this
    // does); the guard keeps the copy working if it is ever absent.
    if (window.UltraTextGen && window.UltraTextGen.trackCopy) {
      window.UltraTextGen.trackCopy("glyph", text);
    } else {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ event: "copy_text", copy_method: "glyph" });
    }

    btn.classList.add("copied");
    showCopyToast();
    announceCopyResult(true);
    setTimeout(() => btn.classList.remove("copied"), 1200);
  } catch (err) {
    console.error("Copy failed:", err);
    showCopyFailed(btn);
  }
});

document.addEventListener("click", (e) => {
  const btn = e.target.closest ? e.target.closest(".save-btn") : null;
  if (!btn) return;
  const name = btn.dataset.style || "";
  if (!name) return;
  // The press means what the control showed: "Save" saves, "Saved" removes.
  setSaved(name, btn.getAttribute("aria-pressed") !== "true");
});

document.addEventListener("click", (e) => {
  const btn = e.target.closest ? e.target.closest(".preview-btn") : null;
  if (!btn) return;
  const name = btn.dataset.style || "";
  if (!name) return;
  openPreview(name);
});

// The one manual-copy listener on this page. symbol-explorer.js has its own
// for the library and symbol pages that load it without this file; it stands
// down when countsManualCopies is set, so a page that loads both records one
// row per copy. UTG.programmaticCopy is set by symbol-explorer's textarea
// fallback, whose native copy event is the site's own, not the visitor's.
UTG.countsManualCopies = true;
document.addEventListener("copy", () => {
  if (programmaticCopy || UTG.programmaticCopy) return;
  const selection = window.getSelection()?.toString();
  if (selection && selection.length > 0) {
    if (window.UltraTextGen && window.UltraTextGen.trackCopy) {
      window.UltraTextGen.trackCopy("manual", selection);
    } else {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ event: "copy_text", copy_method: "manual" });
    }
  }
});
     }

  /* ===================
     RUNTIME I18N PATCH-ON-ARRIVAL
     =================== */
  // Everything else in this file that's hardcoded English, beyond the
  // per-category tab labels getCategoryTabLabel/updateCategoryTabLabels
  // already handle above (left untouched). Same reasoning as that pair:
  // i18n.js's locale fetch is async, so anything already painted before it
  // resolves used the English fallback via uiText()/computeStr()/
  // computeDemoText() above. The scope control, safe-mode control, and
  // saved-styles section are singleton controls built once and never torn
  // down (their ensure*() functions no-op on repeat calls), so they need
  // their static text patched in place here. The results grid, saved grid,
  // and decoration chips are already fully torn down and rebuilt on almost
  // every user interaction elsewhere in this file (scope/format/safe-mode
  // toggles, typing, decoration picks), so a plain re-render is enough for
  // those — no special-case DOM patching needed, and it picks up the
  // localized copy/save button chrome, safety badges, empty/no-styles
  // placeholders, and demo text all at once.
  //
  // On the English site window.UTG_I18N is never set and this event never
  // fires (see i18n.js's init(), which returns early for lang === "en"), so
  // none of this ever runs there — zero behavior change.
  function applyRuntimeI18nUpdates() {
    STR = computeStr();
    DEMO_TEXT = computeDemoText();

    // Share buttons built before the locale JSON arrived (static surfaces —
    // the zalgo page — never rebuild their cards, so relabel them in place).
    // share-core.js owns the words (Share, or Copy link where there is no
    // share sheet); the loops below are the pre-2026-11-01 fallback for a
    // page still serving an older cached share-core.js.
    if (UTG.relabelShareButtons) {
      UTG.relabelShareButtons();
    } else {
      $$(".share-result-btn").forEach((btn) => {
        const label = $(".share-result-label", btn);
        if (label && !btn.classList.contains("copied")) {
          label.textContent = uiText("shareResult.label", "Share");
        }
        btn.title = uiText("shareResult.title", "Share this result — the link opens with your text in this style");
      });
      $$(".share-image-btn").forEach((btn) => {
        btn.title = uiText("shareResult.imageTitle", "Share as an image");
      });
    }

    const scopeControl = $("#scopeControl");
    if (scopeControl) {
      const label = $(".scope-control-label", scopeControl);
      if (label) label.textContent = uiText("scopeControl.label", "Apply style to");
      const chipsGroup = $(".scope-chips", scopeControl);
      if (chipsGroup) chipsGroup.setAttribute("aria-label", uiText("scopeControl.ariaLabel", "Choose how much text to style"));
      const wholeBtn = $('[data-scope="whole"]', scopeControl);
      if (wholeBtn) {
        wholeBtn.title = uiText("scopeControl.wholeTitle", "Style every line of your text.");
        wholeBtn.textContent = uiText("scopeControl.whole", "Whole text");
      }
      const firstLineBtn = $('[data-scope="first-line"]', scopeControl);
      if (firstLineBtn) {
        firstLineBtn.title = uiText("scopeControl.firstLineTitle",
          "Style only the first line (your headline or hook) and leave the rest as plain, readable text — ideal for social posts.");
        const firstTextNode = Array.from(firstLineBtn.childNodes).find((n) => n.nodeType === Node.TEXT_NODE);
        if (firstTextNode) firstTextNode.textContent = uiText("scopeControl.firstLine", "First line only") + " ";
        const tag = $(".scope-chip-tag", firstLineBtn);
        if (tag) tag.textContent = uiText("scopeControl.firstLineTag", "for posts");
      }
    }

    // ensureFormatControl() runs at init, before i18n.js's locale fetch
    // resolves, and unlike the results grid its markup is never rebuilt — so
    // without this the label and its group aria-label stay English for the
    // whole session on every locale page. Same shape as the scope and
    // safe-mode controls immediately above and below.
    const formatControl = $("#formatControl");
    if (formatControl) {
      const label = $(".format-control-label", formatControl);
      if (label) label.textContent = uiText("formatControl.label", "Add formatting");
      const chipsGroup = $(".format-chips", formatControl);
      if (chipsGroup) {
        chipsGroup.setAttribute("aria-label",
          uiText("formatControl.groupAriaLabel", "Layer underline or strikethrough on every style"));
      }
    }

    // The preview modal is built once, on the first .preview-btn click. That is
    // normally after the locale fetch resolves, but it is not guaranteed, and
    // its chrome is never rebuilt either. Its title is read at open time and
    // needs nothing here.
    const previewModal = $("#previewModal");
    if (previewModal) {
      const dialog = $(".preview-dialog", previewModal);
      if (dialog) dialog.setAttribute("aria-label", uiText("stylePreview.dialogAriaLabel", "Platform preview"));
      const closeBtn = $(".preview-close", previewModal);
      if (closeBtn) closeBtn.setAttribute("aria-label", uiText("stylePreview.closeAriaLabel", "Close preview"));
    }

    const safeModeControl = $("#safeModeControl");
    if (safeModeControl) {
      const label = $(".safemode-control-label", safeModeControl);
      if (label) label.textContent = uiText("safeMode.label", "Paste safety");
      const chipsGroup = $(".safemode-chips", safeModeControl);
      if (chipsGroup) chipsGroup.setAttribute("aria-label", uiText("safeMode.ariaLabel", "Check which styles render on other people's devices"));
      const chip = $(".safemode-chip", safeModeControl);
      if (chip) {
        // The label has its own span. Patching "the first text node" here hit
        // the whitespace before the dot, so localized pages read
        // "Mode aman ● Safe mode": the translation was added, the English kept.
        const labelEl = $(".safemode-chip-label", chip);
        if (labelEl) labelEl.textContent = uiText("safeMode.toggleLabel", "Safe mode");
      }
      const hint = $(".safemode-hint", safeModeControl);
      if (hint) hint.textContent = uiText("safeMode.hint", "Flags styles that may show as boxes (▯) on other people's older phones.");
    }

    const savedSection = $("#savedSection");
    if (savedSection) {
      savedSection.setAttribute("aria-label", uiText("savedStyles.ariaLabel", "Your saved styles"));
      const title = $(".saved-title", savedSection);
      if (title) title.textContent = "★ " + uiText("savedStyles.heading", "Your saved styles");
      const clearBtn = $("#savedClearBtn", savedSection);
      if (clearBtn) clearBtn.textContent = uiText("savedStyles.clearAll", "Clear all");
      const hint = $(".saved-hint", savedSection);
      if (hint) hint.textContent = savedHintText();
    }

    if (el.textStatsBar) {
      applyTextStats(el.mainInput ? el.mainInput.value : "");
    }

    const moreBtn = $("#categoryTabs .category-more");
    if (moreBtn) {
      const tabsContainer = $("#categoryTabs");
      const expanded = tabsContainer && tabsContainer.classList.contains("expanded");
      moreBtn.textContent = expanded
        ? uiText("categoryTabsToggle.less", "Less")
        : uiText("categoryTabsToggle.more", "More");
    }

    // Re-render the pieces that are already idempotently rebuilt elsewhere in
    // this file — picks up the localized "None" chip, copy/save button
    // chrome, safety badges, empty/no-styles placeholders, and demo text.
    renderDecorations();
    renderSavedStyles();
    renderResults();
  }

  document.addEventListener("utg:i18nready", applyRuntimeI18nUpdates);

  /* ===================
     INIT
     =================== */
  // The generator input carries a placeholder and nothing else on ~630 pages, so
  // a screen reader announces an unnamed text box. Name it from the placeholder
  // unless the page already did; i18n.js keeps the name in step with a
  // translated placeholder (data-autolabel marks the ones this function owns).
  function labelMainInput() {
    const input = el.mainInput;
    if (!input || input.hasAttribute("aria-label") || input.hasAttribute("aria-labelledby")) return;
    if (input.id && document.querySelector('label[for="' + input.id + '"]')) return;
    const text = input.getAttribute("placeholder");
    if (!text) return;
    input.setAttribute("aria-label", text);
    input.setAttribute("data-autolabel", "");
  }

  function init() {
    // Headless mode: pages that opt in via window.UTG_HEADLESS (currently the
    // zalgo pages) load this file only for the shared result-sharing core and
    // the document-level delegated handlers. Their own controllers own the
    // input, rendering, and URL state, so none of the main generator's UI
    // (scope/format controls, decorations, the results grid, saved styles)
    // may be injected — the anchors those helpers target belong to a
    // different tool on such pages.
    if (window.UTG_HEADLESS) return;

    labelMainInput();

    // Restore input text: a shared ?q= link wins, then this tab's draft from
    // before a reload or Back (persistDraft; the URL no longer carries it).
    if (el.mainInput) {
      const urlQ = new URLSearchParams(window.location.search).get("q");
      let draft = null;
      if (!urlQ) {
        try { draft = sessionStorage.getItem(DRAFT_KEY); } catch (err) { draft = null; }
      }
      const restore = urlQ || draft;
      if (restore) {
        // A programmatic assignment bypasses the textarea's maxlength, so a
        // long ?q= used to open a page tens of thousands of pixels tall.
        el.mainInput.value = restore.slice(0, el.mainInput.maxLength > 0 ? el.mainInput.maxLength : 500);
      }
    }

    // Restore the shared style from the URL ?style= param (result-level share
    // links). Matched against the registry's stable slugs only — an unknown or
    // stale identifier is simply ignored (the generator opens normally), and
    // the raw param value is never rendered into the page.
    const slug = UTG.sharedStyleId();
    if (slug) {
      for (const [name, style] of Object.entries(stylesRegistry)) {
        if (style && style.slug && String(style.slug).toLowerCase().replace(/_/g, "-") === slug) {
          sharedStyleName = name;
          break;
        }
      }
      // The homepage's default "Popular" tab could filter the shared card out
      // of the grid entirely — start unfiltered there (same as family-scoped
      // pages already do) so the shared result is guaranteed to render.
      if (sharedStyleName && !categoryMatch && currentCategory === "popular") {
        currentCategory = null;
      }
    }

    initialCategory = currentCategory;
    initialSlugs = window.UTG_FONT_SLUGS || null;

    restoreSharedState();

    ensureTextStats();
    bindEvents();

    if (el.charCount && el.mainInput) {
      const initVal = el.mainInput.value;
      const initLen = initVal.length;
      el.charCount.textContent = String(initLen);
      if (el.charCountWrapper) el.charCountWrapper.hidden = initLen === 0;
      if (el.inputClearBtn) el.inputClearBtn.hidden = initLen === 0;
      applyTextStats(initVal);
    }

    renderDecorations();
    if (selectedDecoration) notifyFlairChange();
    ensureScopeControl();
    ensureFormatControl();
    ensureSafeModeControl();
    renderSavedStyles();

    // Show skeleton placeholders while fonts.json loads
    showLoadingState();

    // Load font categories and render tabs
    loadFontCategories();

    // Expose rerender hook for context-specific pages that adjust filters
    window.UTG_RENDER_RESULTS = renderResults;

    // collapse/expand behavior should respond to resize on desktop
    window.addEventListener('resize', debounce(() => {
      collapseCategoryTabs();
    }, 150));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  /* ═══════════════════════════════════════════════════════════════
     DELEGATED DOCUMENT-LEVEL HANDLERS — registered unconditionally.
     These lived inside bindEvents() for a long time, which silently
     meant a headless page (window.UTG_HEADLESS — the zalgo pages) got
     share BUTTONS but no click handling: init() returns early there,
     so bindEvents never ran. They are document-level and page-agnostic
     by design (no IDs, state read from the clicked card), so they
     belong here, outside any init path.
     ═══════════════════════════════════════════════════════════════ */

  /* The copy toast is also how a screen reader hears that Copy worked. It is
     static markup carrying the page's own localized message, so it is made a
     polite live region here rather than in each HTML file. A live region
     announces a change to its text, not an element fading into view, so the
     message is in it only while it is shown: taken out now (the toast is
     transparent until the first copy, so nothing on screen changes), written
     back on each copy, and taken out again once the fade-out is over. */
  const COPY_TOAST_CLEAR_MS = 400; // longer than .copy-toast's 0.2s opacity fade
  const copyToastText = prepareCopyToast(el.copyToast);
  function prepareCopyToast(toast) {
    if (!toast) return "";
    const text = toast.textContent;
    toast.textContent = "";
    if (!toast.hasAttribute("role")) toast.setAttribute("role", "status");
    if (!toast.hasAttribute("aria-live")) toast.setAttribute("aria-live", "polite");
    if (!toast.hasAttribute("aria-atomic")) toast.setAttribute("aria-atomic", "true");
    return text;
  }

  let toastTimer = null;
  let toastClearTimer = null;
  // Built on the first refused tile copy on a page with no #copyToast. It is
  // hidden from screen readers: announceCopyResult already speaks there.
  let failToastEl = null;
  function showCopyToast(failed) {
    let toast = el.copyToast;
    if (!toast) {
      if (!failed) {
        // A later copy that worked takes the "Failed" message down.
        if (failToastEl) failToastEl.classList.remove("is-visible");
        return;
      }
      if (!failToastEl) {
        failToastEl = document.createElement("div");
        failToastEl.className = "copy-toast";
        failToastEl.setAttribute("aria-hidden", "true");
        document.body.appendChild(failToastEl);
      }
      toast = failToastEl;
    }
    clearTimeout(toastClearTimer);
    toast.textContent = failed ? STR.failed : copyToastText;
    toast.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("is-visible");
      toastClearTimer = setTimeout(() => { toast.textContent = ""; }, COPY_TOAST_CLEAR_MS);
    }, 1800);
  }

  /* Most pages that load this file have no copy toast, so a copy there was
     confirmed only by the button's label swap, which assistive tech does not
     announce, and a refused copy said nothing at all. On those pages one
     hidden polite status region, created on first use, says "Copied" or
     "Failed" once the clipboard has answered. Pages with the toast keep it
     as their announcement, unchanged, so nothing is said twice. */
  let copyStatusEl = null;
  function announceCopyResult(ok) {
    if (el.copyToast) return;
    if (!copyStatusEl) {
      copyStatusEl = document.createElement("div");
      copyStatusEl.className = "sr-only";
      copyStatusEl.setAttribute("role", "status");
      copyStatusEl.setAttribute("aria-live", "polite");
      copyStatusEl.setAttribute("aria-atomic", "true");
      document.body.appendChild(copyStatusEl);
    }
    const msg = ok ? STR.copied : STR.failed;
    // Emptied first so a second copy of the same word is announced again.
    copyStatusEl.textContent = "";
    setTimeout(() => { copyStatusEl.textContent = msg; }, 50);
  }

  /* A tile is its glyph, so it has no label to swap for "Failed". A refused
     tile copy turns the tile red and says the failed word in the toast.
     Exported for the other tiles of this kind (gothic-tools.js, the bio-font
     chips, the censor bars). */
  function showCopyFailed(tile) {
    if (tile) {
      clearTimeout(tile._copyFailTimer);
      tile.classList.remove("copied", "is-copied");
      tile.classList.add("copy-error");
      tile._copyFailTimer = setTimeout(() => tile.classList.remove("copy-error"), 1500);
    }
    showCopyToast(true);
    announceCopyResult(false);
  }

  function clearCopyFailed(tile) {
    if (tile) tile.classList.remove("copy-error");
    const toast = el.copyToast || failToastEl;
    if (toast && toast.textContent === STR.failed) toast.classList.remove("is-visible");
  }

  UTG.showCopyFailed = showCopyFailed;
  // The page's own "Copied", for a tile that confirms by colour alone. The
  // toast's markup is the localized word where a page has one.
  UTG.copiedWord = copyToastText || STR.copied;
  UTG.clearCopyFailed = clearCopyFailed;

// Update a copy button's visible label. Decorated buttons keep their icon and
// ↵ hint intact; undecorated ones (other controllers' plain buttons) fall back
// to the old whole-button swap.
function setCopyBtnLabel(btn, text) {
  const label = $(".copy-label", btn);
  if (label) label.textContent = text;
  else btn.textContent = text;
}

document.addEventListener("click", async (e) => {
  const btn = e.target.closest ? e.target.closest(".copy-btn") : null;
  if (!btn || btn.disabled) return;

  const text = btn.dataset.text || "";

  try {
    await writeClipboard(text);

    const styleName = btn.dataset.style || "";
    recordStyleUsage(styleName);

    if (window.UltraTextGen && window.UltraTextGen.trackCopy) {
      window.UltraTextGen.trackCopy("button", text, { style_name: styleName });
    } else {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: "copy_text",
        copy_method: "button",
        style_name: styleName
      });
    }

    setCopyBtnLabel(btn, STR.copied);
    btn.classList.add("copied");
    showCopyToast();
    announceCopyResult(true);
    setTimeout(() => {
      setCopyBtnLabel(btn, STR.copy);
      btn.classList.remove("copied");
    }, 1500);

    // Copy is the "I like this one" moment — briefly point the same card's
    // Share label at sharing this exact creation. Label-only swap, no new
    // elements, so the card's layout doesn't move.
    const copiedCard = btn.closest(".style-card");
    if (copiedCard) nudgeShareAfterCopy(copiedCard);
  } catch (err) {
    console.error("Copy failed:", err);
    setCopyBtnLabel(btn, STR.failed);
    btn.classList.add("copy-error");
    announceCopyResult(false);
    setTimeout(() => {
      setCopyBtnLabel(btn, STR.copy);
      btn.classList.remove("copy-error");
    }, 1500);
  }
});

function nudgeShareAfterCopy(card) {
  const shareBtn = $(".share-result-btn", card);
  if (!shareBtn || shareBtn.disabled || shareBtn.classList.contains("copied")) return;
  const label = $(".share-result-label", shareBtn);
  if (!label) return;
  label.textContent = uiText("shareResult.afterCopy", "Share this style");
  setTimeout(() => {
    if (!label.isConnected || shareBtn.classList.contains("copied")) return;
    // Back to what the button does here (Share, or Copy link), not to "Share".
    label.textContent = UTG.idleShareLabel ? UTG.idleShareLabel(shareBtn) : uiText("shareResult.label", "Share");
  }, 2500);
}

// The delegated .share-result-btn / .share-image-btn click handlers moved to
// /js/share/share-core.js with the rest of the share core. They read their
// creation state from the card and from data-share-* on the button, so they
// keep working for the cards this file builds.


})();
