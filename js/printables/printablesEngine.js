/*
 * printablesEngine.js — shared, config-driven controller for /printables/ pages.
 *
 * One engine powers every printables page (bubble-letters, cursive-alphabet,
 * block-letters, name-tracing). A page declares window.UTG_PRINTABLE = {...}
 * and includes whichever mount points it wants; the engine builds only the
 * sections whose mounts exist on the page. This generalizes the two original
 * per-page controllers (js/bubble/bubbleExplorer.js and
 * js/cursive/cursivePageController.js) into reusable primitives:
 *   - a letter / number picker strip
 *   - a selected-character detail panel (big glyph + print + PNG + variants)
 *   - a printable alphabet grid (print the whole A–Z / 0–9 sheet)
 *   - a ruled practice sheet (model + trace rows)
 *   - a personalized name / word tracing worksheet
 *
 * Three render modes:
 *   - "outline": white-fill + rounded dark-stroke shapes (bubble, block) —
 *     traceable / colorable. Needs no font registry.
 *   - "glyph":   Unicode style glyphs from the registry (cursive) via
 *     window.UltraTextGenRender. Copy-paste variants are available in this mode.
 *   - "dots":    a single character as a numbered dot-to-dot (dot-to-dot-alphabet),
 *     via singleDotSVG()/addDotWordSVG() — the same tracer the coloring-page-maker
 *     designer's dot-to-dot mode uses, locked to CFG.dotDifficulty/CFG.dotHint
 *     instead of exposing a live picker (see the "Single-character dot-to-dot"
 *     comment near singleDotSVG for why the difficulty picker is skipped).
 *
 * Self-contained IIFE. Document-level .copy-btn / .glyph-copy clipboard
 * delegation from the shared script.js is reused via the data-text contract;
 * copy inside the panel uses a local fallback so the engine works standalone.
 *
 * Mount points (all optional except the print surface, which is required for
 * any print action):
 *   #pt-strip            character picker
 *   #pt-panel            selected-character detail
 *   #pt-alphabet-grid    printable alphabet grid
 *   #pt-alphabet-print   button: print the full alphabet (works with or without
 *                        the grid; CFG.alphabetPrint: "book" prints one character
 *                        per page instead of the compact sheet — see
 *                        printAlphabetBook. Sheet-mode pages get an auto-added
 *                        secondary book button beside it)
 *   #pt-book-print       optional extra button (e.g. on a promo card) that
 *                        prints the one-page-per-character alphabet book
 *   #pt-practice-print   button: print ruled practice sheet
 *   #pt-name-input       name / word field  (+ #pt-name-print, #pt-name-png,
 *                        #pt-name-preview, #pt-name-rows)
 *   #pt-banner-input     phrase field for the banner maker (+ #pt-banner-print,
 *                        #pt-banner-png, #pt-banner-preview, #pt-banner-meta)
 *   #pt-stroke-toggle    checkbox: overlay a numbered start-dot + direction
 *                        arrows on traceable letters (off by default). Reads
 *                        window.UTG_STROKE_DIRECTION_DATA (js/printables/
 *                        strokeDirectionData.js) — a page must load that
 *                        script for the toggle to draw anything.
 *   #pt-print-root       hidden print surface (REQUIRED to print)
 */
(function () {
  "use strict";

  const CFG = window.UTG_PRINTABLE;
  if (!CFG) return;

  /* CFG.nameRoute -- where a personal name goes on a page that no longer
     takes one (owner decision 2026-09-22: one working job per page). The
     alphabet and fixed-word pages used to carry a name box, so share links,
     saved sheets and "recent sheets" written before the split still arrive
     here with ?name= or ?roster=. Without this they would open the alphabet
     with the name silently dropped. They are forwarded, query intact, to the
     page that now owns the name job. Only when the page has no name box of its
     own, so a page that still takes a name can never bounce. */
  if (CFG.nameRoute && !document.getElementById("pt-name-input")) {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get("name") || q.get("text") || q.get("q") || q.get("roster")) {
        window.location.replace(CFG.nameRoute + window.location.search);
        return;
      }
    } catch (err) { /* no URLSearchParams: the page simply opens as it is */ }
  }

  /* ---------------------------------------------------------------
     Localization. All engine-injected UI text flows through T, keyed
     off the page's language (html lang="…", or an explicit CFG.lang).
     English is the default and its values are the original strings, so
     existing English pages render byte-for-byte the same. New locales
     add a block here and only need to set <html lang> + a translated
     UTG_PRINTABLE config (noun, howto, headings) on the page itself.
     --------------------------------------------------------------- */
  const LANG = String(CFG.lang || document.documentElement.getAttribute("lang") || "en")
    .slice(0, 2).toLowerCase();
  /* Case conversion follows the page's language where the language has its
     own rules. Turkish is the one that matters here: "i" uppercases to "İ" and
     "I" lowercases to "ı", so the default toUpperCase() prints "ISTANBUL" for
     "istanbul" and pairs "I" with "i" on an alphabet sheet. For every other
     language "en" gives exactly what toUpperCase()/toLowerCase() gave before. */
  const CASE_LOCALE = LANG === "tr" ? "tr" : "en";
  /* A right-to-left page (an `ar` page sets <html dir="rtl">) passes
     direction:rtl into every inline SVG, and SVG reads text-anchor "start" as
     the END of an RTL run. The engine positions words with "start" at a
     measured x, so each repeat of a word moved left by its own width and the
     last one fell off the sheet. Sheet geometry is LTR coordinates, so the
     root class lets style.css hold SVG text to LTR on these pages only. The
     browser still shapes and orders Arabic inside each run; only the anchor
     semantics change. LTR pages never get the class. */
  if (getComputedStyle(document.documentElement).direction === "rtl") {
    document.documentElement.classList.add("pt-rtl-doc");
  }
  /* Puzzle grids in French are set in unaccented capitals (É, È, Ê are all E;
     Œ takes two squares), which is how every French crossword and mots mêlés
     is printed. The word-search and crossword modules strip the marks from the
     grid only when asked; the word list and clues keep the real spelling.
     Languages without a rule below keep their letters, as the English pages
     promise. */
  /* Spanish sopas de letras drop the written accent as well but keep Ñ, a
     letter of its own ("es" mode in wordSearch.js / wordPuzzles.js). */
  /* German grids spell Ä Ö Ü as AE OE UE and ß as SS ("de" mode), the
     newspaper Kreuzworträtsel rule. Portuguese, Italian and Dutch puzzles are
     printed without accents, as French ones are (Ç is C; Dutch IJ stays two
     squares, I and J, which each page says). Polish keeps Ą Ć Ę Ł Ń Ó Ś Ź Ż:
     they are letters of its alphabet, not letters with marks. */
  const FOLD_GRID = CFG.foldAccents != null
    ? (CFG.foldAccents === "es" || CFG.foldAccents === "de" ? CFG.foldAccents : !!CFG.foldAccents)
    : (LANG === "es" ? "es" : LANG === "de" ? "de"
      : (LANG === "fr" || LANG === "pt" || LANG === "it" || LANG === "nl") ? true : false);
  const I18N = {
    en: {
      letterWord: "letter", numberWord: "number",
      copied: "Copied!",
      downloadPng: "Download PNG",
      copyPaste: "Copy-paste", copy: "Copy", howToDraw: "How to draw it", lowerSuffix: " · lower",
      level: "Level", nameLabel: "Name:", dateLabel: "Date:", space: "space",
      dotToDot: "dot to dot", bannerFlag: "Banner flag:",
      dotsCount: "dots", dotNumbers: "Numbered dots",
      dotLadderTitle: "Practice ladder",
      dotLadderText: "Start easy and add dots as it gets comfortable. Mastered Expert? Turn the numbers off, then try drawing it freehand.",
      pdfHint: "Tip: Print → “Save as PDF” downloads this sheet as a PDF.",
      /* Word search maker. Seven locales ship this page besides English, each
         with its own block. The merge with English (T, below) is shallow, so a locale
         block must carry every key the page reads: es lacked overCap, and a
         Spanish list over the cap threw instead of saying what was left out.
         A new string is harvested per docs/em-dash-policy.md's sibling rule
         and attested with npm run audit:locale-attestation. */
      wordSearch: {
        heading: "Word Search",
        findAll: "Find all",
        wordsWord: "words",
        findOne: "Find the word",
        answerKey: "Answer key",
        forWhom: "for",
        tooLong: "Too long for the grid:",
        overCap: "Only the first {n} words are used. Left out:",
        needWords: "Type a few words to build a grid.",
        gridOf: "Word search grid",
        lettersBy: "letters by",
        versions: "different grids, one per name",
        oneGrid: "One grid",
        duplicates: "Listed once (repeated):",
        noLetters: "Skipped (no letters):",
        oneLetter: "One letter, so it appears all over the grid:",
        ambiguous: "Also appears inside another word:",
        layout: "Layout {n}",
        sizeIs: "{n} × {n} grid",
        largeHint: "Large print keeps the grid to 12 squares across; turn it off for longer words.",
        maxLetters: "The longest word a grid can hold is {n} letters; try splitting a phrase into words."
      },
      /* Crossword and word scramble, under the same rule as wordSearch
         above: a locale that ships the page carries the whole block. The
         scramble page exists in English and es (the es block was added on
         2026-10-27; until then that page printed this English block); nl and
         tr carry a block with no page yet. */
      crossword: {
        heading: "Crossword",
        across: "Across",
        down: "Down",
        answerKey: "Answer key",
        forWhom: "for",
        clueBlank: "(write your own clue)",
        wordBank: "Word bank",
        noFit: "No room in the grid for:",
        needWords: "Type a few words that share some letters.",
        needCross: "Add at least two words that share a letter to build a crossword.",
        gridOf: "Crossword grid",
        cellsBy: "squares by",
        versions: "different layouts, one per name",
        oneGrid: "One layout"
      },
      scramble: {
        heading: "Word Scramble",
        unscramble: "Unscramble each word.",
        answerKey: "Answer key",
        forWhom: "for",
        startsWith: "starts with",
        noScramble: "Too short to scramble:",
        needWords: "Type a few words to scramble.",
        versions: "different sheets, one per name",
        oneSheet: "One sheet",
        easy: "Easy", medium: "Medium", hard: "Hard"
      },
      /* Spelling worksheet generator. English only, under the same rule as
         the word-list tools above: no locale build of the page exists. */
      spelling: {
        forWhom: "for",
        trace: { title: "Trace, Write, Remember", note: "Trace each word, saying the sounds. Fold the page back along the dashed line, write the word from memory, then unfold and check.", noteCopy: "Read each word and say the sounds. Fold the page back along the dashed line, write the word from memory, then unfold and check." },
        lcwc: { title: "Look, Say, Cover, Write, Check", note: "Look at the word and say it. Cover it. Write it. Check it. If it was wrong, fix it.", look: "Look and say", write: "Cover and write", check: "Check", fix: "Fix it", again: "Test me again on" },
        missing: { title: "Missing Letters", note: "Fill in the missing letters. Then write the whole word on the line." },
        abc: { title: "ABC Order", note: "Write the words in ABC order.", fold: "Fold the list away. Write three of the words from memory." },
        shapes: { title: "Word Shapes", note: "Write each word in the boxes that match its shape." },
        search: { title: "Word Search", note: "Find each spelling word in the grid. Words go across, down and diagonally.", pick: "Word search (puzzle)" },
        scramble: { title: "Word Scramble", note: "Unscramble the letters to spell each word. Write it on the line.", pick: "Word scramble (puzzle)" },
        searchKey: { title: "Word Search Answers" },
        answers: { title: "Answers", missing: "Missing letters", abc: "ABC order", shapes: "Word shapes", scramble: "Word scramble" },
        newVersion: "New puzzle version",
        pageOf: "Page {i} of {n}",
        bank: "Word bank",
        needWords: "Type a few words to build the sheets.",
        needSheet: "Pick at least one sheet.",
        words: "words", word: "word", sheets: "sheets", pages: "pages", page: "page",
        perChild: "for each child",
        tooLong: "Left out (letters only, up to 20):",
        notLetters: "Left out (one word of letters only, no digits, spaces or symbols):",
        overLength: "Left out (longer than 20 letters):",
        overCap: "Only the first {n} words are used. Left out:"
      },
      printOpts: { settings: "PDF settings", paper: "Paper", letter: "US Letter", a4: "A4", legal: "Legal", orientation: "Orientation", portrait: "Portrait", landscape: "Landscape", margins: "Margins", normal: "Normal", narrow: "Narrow", inkSaver: "Ink saver (lighter lines)", savePdf: "Download PDF", pdfToast: "In the print dialog, choose Save as PDF as the destination.", share: "Share", shareImage: "Share as image", copyLink: "Copy link", linkCopied: "Link copied", pinterest: "Pin on Pinterest", recent: "Your recent sheets", clear: "Clear", madeAt: "Made at" },
      printBook: "Save as a book: one page per letter",
      save: "Save",
      saved: "Saved",
      nameStyleLabel: "Style", nameFillLabel: "Fill", nameStrokeLabel: "Outline",
      nameSolidLabel: "Colour it in now (solid fill)",
      pngTransparent: "PNG (transparent)",
      classSet: "Class set: one sheet per name", sheets: "sheets",
      classSetPngHint: "PNG downloads the current name; use Save as PDF for the whole set.",
      sheetsPerPage: "Sheets per page",
      set: { which: "Which letters?", all: "All {n}", letters: "Letters", pick: "Pick letters", pickLabel: "Type the letters you want", pickHint: "For example A-E, or B D P Q.", order: "Prints in alphabet order:", notHere: "Not on this page:", empty: "Type at least one letter from this page.", perPage: "{n} per page", tall: "about {h} tall" },
      bannerInstr: "Cut each flag along its dashed line, punch a hole at each dot, then thread string or ribbon through in order (1, 2, 3…) to spell it out.",
      puzzleCut: "Cut along the dashed lines to separate each letter piece.",
      puzzleTitle: "{name}’s Name Puzzle",
      usLetter: "US Letter",
      bannerFlagsLabel: "banner flags", ofWord: "of",
      flagCount: { one: "flag", other: "flags" },
      pageCount: { one: "page", other: "pages" },
      alphabetWord: "alphabet",
      practiceTitle: "{Noun} practice sheet",
      caseUpper: "Uppercase", caseLower: "Lowercase",
      modelCount: { one: "model", other: "model" },
      traceCount: { one: "trace", other: "trace" },
      blankCount: { one: "blank", other: "blank" },
      trace: {
        solid:    { label: "Solid model", hint: "Full dark letters: trace right on top" },
        "bold-dot": { label: "Bold dotted", hint: "Thick, closely-spaced dots to join" },
        "fine-dot": { label: "Fine dotted", hint: "Thinner dots with a little more space" },
        dashed:   { label: "Dashed", hint: "Broken dashes: more line to complete" },
        faded:    { label: "Faded ghost", hint: "Light gray letters to write over" },
        faint:    { label: "Faint guide", hint: "Barely-there outline: almost solo" },
        blank:    { label: "Blank line", hint: "No guide: write it from memory" }
      },
      dot: {
        easy:   { label: "Easy", hint: "Big gaps, few dots: the youngest kids" },
        medium: { label: "Medium", hint: "A balanced connect-the-dots" },
        hard:   { label: "Hard", hint: "More dots and finer letter detail" },
        expert: { label: "Expert", hint: "Lots of dots: a real challenge" }
      },
      size: {
        label: "Print size",
        full:   { label: "Full page", hint: "One big letter per sheet: today's default" },
        medium: { label: "Medium (~4 in)", hint: "Several letters per sheet: good for posters" },
        small:  { label: "Small (~2 in)", hint: "Many letters per sheet: great for bulletin boards" }
      },
      practice: {
        label: "Practice style",
        repeat: { label: "Repeat tracing", hint: "Fill each line with traceable copies." },
        trace_write: { label: "Trace then write", hint: "Trace once, then practise on your own." },
        trace_write_check: { label: "Trace, write, check", hint: "Trace, practise, then compare with the model." },
        write_check: { label: "Write then check", hint: "Write from memory, then compare with the model." }
      }
    },
    fr: {
      letterWord: "lettre", numberWord: "chiffre",
      copied: "Copié !",
      downloadPng: "Télécharger le PNG",
      copyPaste: "Copier-coller", copy: "Copier", howToDraw: "Comment la dessiner", lowerSuffix: " · min.",
      level: "Niveau", nameLabel: "Prénom :", dateLabel: "Date :", space: "espace",
      dotToDot: "point à point", bannerFlag: "Fanion —",
      dotsCount: "points", dotNumbers: "Points numérotés",
      dotLadderTitle: "Échelle de difficulté",
      dotLadderText: "Commencez facile, puis ajoutez des points. Niveau Expert maîtrisé ? Retirez les numéros, puis essayez de dessiner à main levée.",
      pdfHint: "Astuce : Imprimer → « Enregistrer au format PDF » télécharge la feuille en PDF.",
      usLetter: "Lettre US",
      printOpts: { settings: "Réglages du PDF", paper: "Papier", letter: "Lettre US", a4: "A4", legal: "Legal", orientation: "Orientation", portrait: "Portrait", landscape: "Paysage", margins: "Marges", normal: "Normales", narrow: "Étroites", inkSaver: "Économie d'encre (traits plus clairs)", savePdf: "Télécharger le PDF", pdfToast: "Dans la boîte d'impression, choisissez Enregistrer au format PDF comme destination.", share: "Partager", shareImage: "Partager en image", copyLink: "Copier le lien", linkCopied: "Lien copié", pinterest: "Épingler sur Pinterest", recent: "Vos fiches récentes", clear: "Effacer", madeAt: "Créé sur" },
      printBook: "Enregistrer en livret — une page par lettre",
      pageCount: { one: "page", other: "pages" },
      ofWord: "sur",
      practiceTitle: "Fiche d'entraînement · {Noun}",
      modelCount: { one: "ligne modèle", other: "lignes modèles" },
      traceCount: { one: "ligne à tracer", other: "lignes à tracer" },
      blankCount: { one: "ligne vierge", other: "lignes vierges" },
      alphabetWord: "alphabet",
      caseUpper: "Majuscules", caseLower: "Minuscules",
      save: "Enregistrer",
      saved: "Enregistré",
      nameStyleLabel: "Style", nameFillLabel: "Remplissage", nameStrokeLabel: "Contour",
      nameSolidLabel: "Colorier maintenant (remplissage plein)",
      pngTransparent: "PNG (transparent)",
      classSet: "Série pour la classe — une feuille par prénom", sheets: "feuilles",
      classSetPngHint: "Le PNG télécharge le prénom affiché ; utilisez Enregistrer en PDF pour toute la série.",
      sheetsPerPage: "Feuilles par page",
      set: { which: "Quelles lettres ?", all: "Les {n}", letters: "Lettres", pick: "Choisir des lettres", pickLabel: "Tapez les lettres que vous voulez", pickHint: "Par exemple A-E, ou B D P Q.", order: "Impression dans l'ordre alphabétique :", notHere: "Absent de cette page :", empty: "Tapez au moins une lettre de cette page.", perPage: "{n} par page", tall: "environ {h} de haut" },
      bannerInstr: "Découpez chaque fanion le long de sa ligne pointillée, percez un trou à chaque point, puis passez une ficelle ou un ruban dans l'ordre (1, 2, 3…) pour former le mot.",
      puzzleCut: "Découpez le long des lignes pointillées pour séparer chaque pièce-lettre.",
      puzzleTitle: "Le puzzle de {name}",
      wordSearch: {
        heading: "Mots mêlés",
        findAll: "Retrouve les",
        wordsWord: "mots",
        answerKey: "Corrigé",
        forWhom: "pour",
        tooLong: "Trop long pour la grille :",
        overCap: "Seuls les {n} premiers mots sont utilisés. Laissés de côté :",
        needWords: "Tape quelques mots pour créer une grille.",
        gridOf: "Grille de mots mêlés",
        lettersBy: "lettres sur",
        versions: "grilles différentes, une par prénom",
        oneGrid: "Une grille",
        colon: "\u00a0:"
      },
      crossword: {
        heading: "Mots croisés",
        across: "Horizontalement",
        down: "Verticalement",
        answerKey: "Corrigé",
        forWhom: "pour",
        clueBlank: "(écris ta propre définition)",
        wordBank: "Liste des mots",
        noFit: "Pas de place dans la grille pour :",
        needWords: "Tape quelques mots qui ont des lettres en commun.",
        gridOf: "Grille de mots croisés",
        cellsBy: "cases sur",
        versions: "grilles différentes, une par prénom",
        oneGrid: "Une grille"
      },
      trace: {
        solid:    { label: "Modèle plein", hint: "Lettres pleines et foncées — tracez par-dessus" },
        "bold-dot": { label: "Pointillé épais", hint: "Points épais et rapprochés à relier" },
        "fine-dot": { label: "Pointillé fin", hint: "Points plus fins, un peu plus espacés" },
        dashed:   { label: "Tirets", hint: "Tirets espacés — plus de trait à compléter" },
        faded:    { label: "Fantôme pâle", hint: "Lettres gris clair à repasser" },
        faint:    { label: "Guide léger", hint: "Contour à peine visible — presque en autonomie" },
        blank:    { label: "Ligne vierge", hint: "Aucun guide — à écrire de mémoire" }
      },
      dot: {
        easy:   { label: "Facile", hint: "Grands écarts, peu de points — les plus jeunes" },
        medium: { label: "Moyen", hint: "Un point à point équilibré" },
        hard:   { label: "Difficile", hint: "Plus de points et de détails dans la lettre" },
        expert: { label: "Expert", hint: "Beaucoup de points — un vrai défi" }
      },
      size: {
        label: "Taille d'impression",
        full:   { label: "Pleine page", hint: "Une grande lettre par feuille — le réglage par défaut" },
        medium: { label: "Moyenne (~10 cm)", hint: "Plusieurs lettres par feuille — pratique pour des affiches" },
        small:  { label: "Petite (~5 cm)", hint: "Beaucoup de lettres par feuille — idéal pour un panneau d'affichage" }
      },
      practice: {
        label: "Type d'exercice",
        repeat: { label: "Repasser en série", hint: "Remplir chaque ligne de modèles à repasser." },
        trace_write: { label: "Repasser puis écrire", hint: "Repasser une fois, puis s'entraîner seul." },
        trace_write_check: { label: "Repasser, écrire, vérifier", hint: "Repasser, s'entraîner, puis comparer au modèle." },
        write_check: { label: "Écrire puis vérifier", hint: "Écrire de mémoire, puis comparer au modèle." }
      }
    },
    es: {
      letterWord: "letra", numberWord: "número",
      copied: "¡Copiado!",
      downloadPng: "Descargar PNG",
      copyPaste: "Copiar y pegar", copy: "Copiar", howToDraw: "Cómo dibujarla", lowerSuffix: " · min.",
      level: "Nivel", nameLabel: "Nombre:", dateLabel: "Fecha:", space: "espacio",
      dotToDot: "unir los puntos", bannerFlag: "Banderín —",
      dotsCount: "puntos", dotNumbers: "Puntos numerados",
      dotLadderTitle: "Escalera de dificultad",
      dotLadderText: "Empieza en fácil y añade puntos poco a poco. ¿Dominas el nivel experto? Quita los números y prueba a dibujar a mano alzada.",
      pdfHint: "Consejo: Imprimir → «Guardar como PDF» descarga la hoja en PDF.",
      usLetter: "Carta",
      printOpts: { settings: "Ajustes del PDF", paper: "Papel", letter: "Carta", a4: "A4", legal: "Oficio", orientation: "Orientación", portrait: "Vertical", landscape: "Horizontal", margins: "Márgenes", normal: "Normales", narrow: "Estrechos", inkSaver: "Ahorro de tinta (líneas más claras)", savePdf: "Descargar PDF", pdfToast: "En el cuadro de impresión, elige Guardar como PDF como destino.", share: "Compartir", shareImage: "Compartir como imagen", copyLink: "Copiar enlace", linkCopied: "Enlace copiado", pinterest: "Guardar en Pinterest", recent: "Tus hojas recientes", clear: "Borrar", madeAt: "Hecho en" },
      printBook: "Guardar como libro — una página por letra",
      pageCount: { one: "página", other: "páginas" },
      practiceTitle: "Hoja de práctica · {Noun}",
      modelCount: { one: "renglón modelo", other: "renglones modelo" },
      traceCount: { one: "renglón para trazar", other: "renglones para trazar" },
      blankCount: { one: "renglón vacío", other: "renglones vacíos" },
      ofWord: "de",
      alphabetWord: "alfabeto",
      caseUpper: "Mayúsculas", caseLower: "Minúsculas",
      save: "Guardar",
      saved: "Guardado",
      nameStyleLabel: "Estilo", nameFillLabel: "Relleno", nameStrokeLabel: "Contorno",
      nameSolidLabel: "Colorear ahora (relleno sólido)",
      pngTransparent: "PNG (transparente)",
      classSet: "Juego para la clase — una hoja por nombre", sheets: "hojas",
      classSetPngHint: "El PNG descarga el nombre actual; usa Guardar como PDF para el juego completo.",
      sheetsPerPage: "Hojas por página",
      set: { which: "¿Qué letras?", all: "Las {n}", letters: "Letras", pick: "Elegir letras", pickLabel: "Escribe las letras que quieras", pickHint: "Por ejemplo A-E, o B D P Q.", order: "Se imprimen en orden alfabético:", notHere: "No están en esta página:", empty: "Escribe al menos una letra de esta página.", perPage: "{n} por página", tall: "unos {h} de alto" },
      bannerInstr: "Recorta cada banderín por su línea punteada, haz un agujero en cada punto y pasa un cordel o cinta en orden (1, 2, 3…) para formar la palabra.",
      puzzleCut: "Recorta por las líneas punteadas para separar cada pieza-letra.",
      puzzleTitle: "El rompecabezas de {name}",
      crossword: {
        heading: "Crucigrama",
        across: "Horizontales",
        down: "Verticales",
        answerKey: "Soluciones",
        forWhom: "para",
        clueBlank: "(escribe tu propia pista)",
        wordBank: "Lista de palabras",
        noFit: "No hay sitio en la cuadrícula para:",
        needWords: "Escribe algunas palabras que compartan letras.",
        gridOf: "Cuadrícula de crucigrama",
        cellsBy: "casillas por",
        versions: "crucigramas distintos, uno por nombre",
        oneGrid: "Un crucigrama"
      },
      wordSearch: {
        heading: "Sopa de letras",
        findAll: "Encuentra las",
        wordsWord: "palabras",
        answerKey: "Soluciones",
        forWhom: "para",
        tooLong: "Demasiado larga para la cuadrícula:",
        overCap: "Solo se usan las primeras {n} palabras. Quedan fuera:",
        needWords: "Escribe algunas palabras para crear la sopa de letras.",
        gridOf: "Cuadrícula de sopa de letras",
        lettersBy: "letras por",
        versions: "cuadrículas distintas, una por nombre",
        oneGrid: "Una cuadrícula"
      },
      /* Word scramble: es/imprimibles/palabras-desordenadas exists, so the
         English block above was printing on it. Each string is built from
         words the es pages already publish (npm run audit:locale-attestation:
         attested); the level names are that page's own. */
      scramble: {
        heading: "Palabras desordenadas",
        unscramble: "Ordena las letras de cada palabra.",
        answerKey: "Soluciones",
        forWhom: "para",
        startsWith: "empieza por",
        noScramble: "Demasiado corta para desordenar:",
        needWords: "Escribe algunas palabras para desordenarlas.",
        versions: "fichas distintas, una por nombre",
        oneSheet: "Una ficha",
        easy: "Fácil", medium: "Medio", hard: "Difícil"
      },
      trace: {
        solid:    { label: "Modelo sólido", hint: "Letras oscuras y llenas — traza justo encima" },
        "bold-dot": { label: "Punteado grueso", hint: "Puntos gruesos y juntos para unir" },
        "fine-dot": { label: "Punteado fino", hint: "Puntos más finos con un poco más de espacio" },
        dashed:   { label: "Discontinuo", hint: "Guiones discontinuos — más línea que completar" },
        faded:    { label: "Fantasma tenue", hint: "Letras gris claro para repasar" },
        faint:    { label: "Guía tenue", hint: "Contorno apenas visible — casi solo" },
        blank:    { label: "Línea en blanco", hint: "Sin guía — escríbela de memoria" }
      },
      dot: {
        easy:   { label: "Fácil", hint: "Huecos grandes, pocos puntos — los más pequeños" },
        medium: { label: "Medio", hint: "Un unir-los-puntos equilibrado" },
        hard:   { label: "Difícil", hint: "Más puntos y más detalle en la letra" },
        expert: { label: "Experto", hint: "Muchos puntos — todo un reto" }
      },
      size: {
        label: "Tamaño de impresión",
        full:   { label: "Página completa", hint: "Una letra grande por hoja — la opción por defecto" },
        medium: { label: "Mediano (~10 cm)", hint: "Varias letras por hoja — ideal para pósteres" },
        small:  { label: "Pequeño (~5 cm)", hint: "Muchas letras por hoja — ideal para un mural" }
      },
      practice: {
        label: "Tipo de práctica",
        repeat: { label: "Repasar varias veces", hint: "Llenar cada línea con copias para repasar." },
        trace_write: { label: "Repasar y escribir", hint: "Repasar una vez y luego practicar solo." },
        trace_write_check: { label: "Repasar, escribir, comprobar", hint: "Repasar, practicar y comparar con el modelo." },
        write_check: { label: "Escribir y comprobar", hint: "Escribir de memoria y comparar con el modelo." }
      }
    },
    pt: {
      letterWord: "letra", numberWord: "número",
      copied: "Copiado!",
      downloadPng: "Baixar PNG",
      copyPaste: "Copiar e colar", copy: "Copiar", howToDraw: "Como desenhar", lowerSuffix: " · min.",
      level: "Nível", nameLabel: "Nome:", dateLabel: "Data:", space: "espaço",
      dotToDot: "ligar os pontos", bannerFlag: "Bandeirinha —",
      dotsCount: "pontos", dotNumbers: "Pontos numerados",
      dotLadderTitle: "Escada de dificuldade",
      dotLadderText: "Comece no fácil e adicione pontos aos poucos. Dominou o nível especialista? Desligue os números e tente desenhar à mão livre.",
      pdfHint: "Dica: Imprimir → “Salvar como PDF” baixa a folha em PDF.",
      usLetter: "Carta",
      printOpts: { settings: "Configurações do PDF", paper: "Papel", letter: "Carta", a4: "A4", legal: "Ofício", orientation: "Orientação", portrait: "Retrato", landscape: "Paisagem", margins: "Margens", normal: "Normais", narrow: "Estreitas", inkSaver: "Economia de tinta (linhas mais claras)", savePdf: "Baixar PDF", pdfToast: "Na caixa de impressão, escolha Salvar como PDF como destino.", share: "Compartilhar", shareImage: "Compartilhar como imagem", copyLink: "Copiar link", linkCopied: "Link copiado", pinterest: "Salvar no Pinterest", recent: "Suas folhas recentes", clear: "Limpar", madeAt: "Feito em" },
      printBook: "Salvar como livro — uma página por letra",
      practiceTitle: "Folha de treino · {Noun}",
      modelCount: { one: "linha modelo", other: "linhas modelo" },
      traceCount: { one: "linha para cobrir", other: "linhas para cobrir" },
      blankCount: { one: "linha vazia", other: "linhas vazias" },
      pageCount: { one: "página", other: "páginas" },
      ofWord: "de",
      alphabetWord: "alfabeto",
      caseUpper: "Maiúsculas", caseLower: "Minúsculas",
      save: "Salvar",
      saved: "Salvo",
      nameStyleLabel: "Estilo", nameFillLabel: "Preenchimento", nameStrokeLabel: "Contorno",
      nameSolidLabel: "Colorir agora (preenchimento sólido)",
      pngTransparent: "PNG (transparente)",
      classSet: "Conjunto para a turma — uma folha por nome", sheets: "folhas",
      classSetPngHint: "O PNG baixa o nome atual; use Salvar como PDF para o conjunto completo.",
      sheetsPerPage: "Folhas por página",
      set: { which: "Quais letras?", all: "As {n}", letters: "Letras", pick: "Escolher letras", pickLabel: "Digite as letras que você quer", pickHint: "Por exemplo A-E, ou B D P Q.", order: "Impressas em ordem alfabética:", notHere: "Não estão nesta página:", empty: "Digite pelo menos uma letra desta página.", perPage: "{n} por página", tall: "cerca de {h} de altura" },
      bannerInstr: "Recorte cada bandeirinha na linha pontilhada, faça um furo em cada ponto e passe um barbante ou fita na ordem (1, 2, 3…) para formar a palavra.",
      puzzleCut: "Recorte nas linhas pontilhadas para separar cada peça-letra.",
      puzzleTitle: "O quebra-cabeça de {name}",
      wordSearch: {
        heading: "Caça-palavras",
        findAll: "Encontre as",
        wordsWord: "palavras",
        answerKey: "Respostas",
        forWhom: "para",
        tooLong: "Comprida demais para a grade:",
        overCap: "Só as primeiras {n} palavras entram. Ficaram de fora:",
        needWords: "Digite algumas palavras para montar o caça-palavras.",
        gridOf: "Grade do caça-palavras",
        lettersBy: "letras por",
        versions: "grades diferentes, uma por nome",
        oneGrid: "Uma grade"
      },
      crossword: {
        heading: "Palavras cruzadas",
        across: "Horizontais",
        down: "Verticais",
        answerKey: "Respostas",
        forWhom: "para",
        clueBlank: "(escreva a sua dica)",
        wordBank: "Banco de palavras",
        noFit: "Não coube na grade:",
        needWords: "Digite algumas palavras que tenham letras em comum.",
        gridOf: "Grade de palavras cruzadas",
        cellsBy: "quadradinhos por",
        versions: "grades diferentes, uma por nome",
        oneGrid: "Uma grade"
      },
      trace: {
        solid:    { label: "Modelo cheio", hint: "Letras escuras e cheias — trace por cima" },
        "bold-dot": { label: "Pontilhado grosso", hint: "Pontos grossos e juntos para ligar" },
        "fine-dot": { label: "Pontilhado fino", hint: "Pontos mais finos, um pouco mais espaçados" },
        dashed:   { label: "Tracejado", hint: "Traços interrompidos — mais linha para completar" },
        faded:    { label: "Fantasma claro", hint: "Letras cinza-claro para cobrir" },
        faint:    { label: "Guia leve", hint: "Contorno quase invisível — quase sozinho" },
        blank:    { label: "Linha em branco", hint: "Sem guia — escreva de memória" }
      },
      dot: {
        easy:   { label: "Fácil", hint: "Espaços grandes, poucos pontos — os menores" },
        medium: { label: "Médio", hint: "Um ligar-os-pontos equilibrado" },
        hard:   { label: "Difícil", hint: "Mais pontos e mais detalhe na letra" },
        expert: { label: "Expert", hint: "Muitos pontos — um baita desafio" }
      },
      size: {
        label: "Tamanho de impressão",
        full:   { label: "Página inteira", hint: "Uma letra grande por folha — o padrão de hoje" },
        medium: { label: "Médio (~10 cm)", hint: "Várias letras por folha — bom para cartazes" },
        small:  { label: "Pequeno (~5 cm)", hint: "Muitas letras por folha — ótimo para mural" }
      },
      practice: {
        label: "Tipo de prática",
        repeat: { label: "Repetir o traçado", hint: "Encher cada linha com cópias para traçar." },
        trace_write: { label: "Traçar e escrever", hint: "Traçar uma vez e depois praticar sozinho." },
        trace_write_check: { label: "Traçar, escrever, conferir", hint: "Traçar, praticar e comparar com o modelo." },
        write_check: { label: "Escrever e conferir", hint: "Escrever de memória e comparar com o modelo." }
      }
    },
    it: {
      letterWord: "lettera", numberWord: "numero",
      copied: "Copiato!",
      downloadPng: "Scarica PNG",
      copyPaste: "Copia e incolla", copy: "Copia", howToDraw: "Come disegnarla", lowerSuffix: " · min.",
      level: "Livello", nameLabel: "Nome:", dateLabel: "Data:", space: "spazio",
      dotToDot: "unisci i puntini", bannerFlag: "Bandierina – ",
      dotsCount: "punti", dotNumbers: "Punti numerati",
      dotLadderTitle: "Scala di difficoltà",
      dotLadderText: "Inizia dal facile e aggiungi punti man mano. Livello esperto superato? Togli i numeri e prova a disegnare a mano libera.",
      pdfHint: "Suggerimento: Stampa → “Salva come PDF” scarica il foglio in PDF.",
      usLetter: "Letter",
      printOpts: { settings: "Impostazioni PDF", paper: "Carta", letter: "Letter", a4: "A4", legal: "Legal", orientation: "Orientamento", portrait: "Verticale", landscape: "Orizzontale", margins: "Margini", normal: "Normali", narrow: "Stretti", inkSaver: "Risparmio inchiostro (linee più chiare)", savePdf: "Scarica PDF", pdfToast: "Nella finestra di stampa scegli Salva come PDF come destinazione.", share: "Condividi", shareImage: "Condividi come immagine", copyLink: "Copia link", linkCopied: "Link copiato", pinterest: "Salva su Pinterest", recent: "I tuoi fogli recenti", clear: "Cancella", madeAt: "Creato su" },
      practiceTitle: "Scheda di esercizio · {Noun}",
      modelCount: { one: "riga modello", other: "righe modello" },
      traceCount: { one: "riga da tracciare", other: "righe da tracciare" },
      blankCount: { one: "riga vuota", other: "righe vuote" },
      printBook: "Salva come libretto – una pagina per lettera",
      pageCount: { one: "pagina", other: "pagine" },
      ofWord: "di",
      alphabetWord: "alfabeto",
      caseUpper: "Maiuscole", caseLower: "Minuscole",
      save: "Salva",
      saved: "Salvato",
      nameStyleLabel: "Stile", nameFillLabel: "Riempimento", nameStrokeLabel: "Contorno",
      nameSolidLabel: "Colora adesso (riempimento pieno)",
      pngTransparent: "PNG (trasparente)",
      classSet: "Set per la classe – un foglio per nome", sheets: "fogli",
      classSetPngHint: "Il PNG scarica il nome corrente; usa Salva come PDF per l'intero set.",
      sheetsPerPage: "Fogli per pagina",
      set: { which: "Quali lettere?", all: "Tutte le {n}", letters: "Lettere", pick: "Scegli le lettere", pickLabel: "Scrivi le lettere che vuoi", pickHint: "Per esempio A-E, oppure B D P Q.", order: "Stampate in ordine alfabetico:", notHere: "Non presenti in questa pagina:", empty: "Scrivi almeno una lettera di questa pagina.", perPage: "{n} per pagina", tall: "circa {h} di altezza" },
      bannerInstr: "Ritaglia ogni bandierina lungo la linea tratteggiata, fai un foro su ogni punto, poi infila uno spago o un nastro in ordine (1, 2, 3…) per comporre la parola.",
      puzzleCut: "Ritaglia lungo le linee tratteggiate per separare ogni pezzo-lettera.",
      puzzleTitle: "Il puzzle di {name}",
      wordSearch: {
        heading: "Crucipuzzle",
        findAll: "Trova le",
        wordsWord: "parole",
        answerKey: "Soluzioni",
        forWhom: "per",
        tooLong: "Troppo lunga per la griglia:",
        overCap: "Si usano solo le prime {n} parole. Escluse:",
        needWords: "Scrivi qualche parola per creare la griglia.",
        gridOf: "Griglia del crucipuzzle",
        lettersBy: "lettere per",
        versions: "griglie diverse, una per nome",
        oneGrid: "Una griglia"
      },
      crossword: {
        heading: "Cruciverba",
        across: "Orizzontali",
        down: "Verticali",
        answerKey: "Soluzioni",
        forWhom: "per",
        clueBlank: "(scrivi tu la definizione)",
        wordBank: "Elenco delle parole",
        noFit: "Non c'è posto nella griglia per:",
        needWords: "Scrivi qualche parola con lettere in comune.",
        gridOf: "Griglia del cruciverba",
        cellsBy: "caselle per",
        versions: "schemi diversi, uno per nome",
        oneGrid: "Uno schema"
      },
      trace: {
        solid:    { label: "Modello pieno", hint: "Lettere piene e scure – ricalca sopra" },
        "bold-dot": { label: "Puntinato spesso", hint: "Punti spessi e ravvicinati da unire" },
        "fine-dot": { label: "Puntinato fine", hint: "Punti più sottili e un po' più distanziati" },
        dashed:   { label: "Tratteggiato", hint: "Trattini spezzati – più linea da completare" },
        faded:    { label: "Fantasma chiaro", hint: "Lettere grigio chiaro da ripassare" },
        faint:    { label: "Guida leggera", hint: "Contorno appena visibile – quasi da solo" },
        blank:    { label: "Riga vuota", hint: "Nessuna guida – scrivila a memoria" }
      },
      dot: {
        easy:   { label: "Facile", hint: "Spazi ampi, pochi punti – i più piccoli" },
        medium: { label: "Medio", hint: "Un unisci-i-puntini equilibrato" },
        hard:   { label: "Difficile", hint: "Più punti e più dettaglio nella lettera" },
        expert: { label: "Esperto", hint: "Tanti punti – una vera sfida" }
      },
      size: {
        label: "Formato di stampa",
        full:   { label: "Pagina intera", hint: "Una grande lettera per foglio – l'opzione predefinita" },
        medium: { label: "Medio (~10 cm)", hint: "Diverse lettere per foglio – comodo per i poster" },
        small:  { label: "Piccolo (~5 cm)", hint: "Tante lettere per foglio – ideale per una bacheca" }
      },
      practice: {
        label: "Tipo di esercizio",
        repeat: { label: "Ripassa più volte", hint: "Riempi ogni riga di copie da ripassare." },
        trace_write: { label: "Ripassa e scrivi", hint: "Ripassa una volta, poi esercitati da solo." },
        trace_write_check: { label: "Ripassa, scrivi, controlla", hint: "Ripassa, esercitati e confronta con il modello." },
        write_check: { label: "Scrivi e controlla", hint: "Scrivi a memoria, poi confronta con il modello." }
      }
    },
    pl: {
      letterWord: "litera", numberWord: "cyfra",
      copied: "Skopiowano!",
      downloadPng: "Pobierz PNG",
      copyPaste: "Kopiuj i wklej", copy: "Kopiuj", howToDraw: "Jak ją narysować", lowerSuffix: " · mała",
      level: "Poziom", nameLabel: "Imię:", dateLabel: "Data:", space: "spacja",
      dotToDot: "połącz kropki", bannerFlag: "Chorągiewka —",
      dotsCount: "kropek", dotNumbers: "Ponumerowane kropki",
      dotLadderTitle: "Drabinka trudności",
      dotLadderText: "Zacznij od łatwego poziomu i stopniowo dodawaj kropki. Opanowane? Wyłącz numery i spróbuj narysować odręcznie.",
      pdfHint: "Wskazówka: Drukuj → „Zapisz jako PDF”, aby pobrać arkusz w PDF.",
      printOpts: { settings: "Ustawienia PDF", paper: "Papier", letter: "Letter", a4: "A4", legal: "Legal", orientation: "Orientacja", portrait: "Pionowa", landscape: "Pozioma", margins: "Marginesy", normal: "Normalne", narrow: "Wąskie", inkSaver: "Oszczędzanie tuszu (jaśniejsze linie)", savePdf: "Pobierz PDF", pdfToast: "W oknie drukowania wybierz Zapisz jako PDF jako miejsce docelowe.", share: "Udostępnij", shareImage: "Udostępnij jako obraz", copyLink: "Kopiuj link", linkCopied: "Link skopiowany", pinterest: "Zapisz na Pintereście", recent: "Twoje ostatnie arkusze", clear: "Wyczyść", madeAt: "Utworzono na" },
      printBook: "Zapisz jako książeczkę — jedna strona na literę",
      save: "Zapisz",
      saved: "Zapisano",
      nameStyleLabel: "Styl", nameFillLabel: "Wypełnienie", nameStrokeLabel: "Kontur",
      nameSolidLabel: "Pokoloruj od razu (pełne wypełnienie)",
      pngTransparent: "PNG (przezroczyste tło)",
      classSet: "Zestaw dla klasy — jedna karta na imię", sheets: "kart",
      classSetPngHint: "PNG pobiera bieżące imię; użyj Zapisz jako PDF dla całego zestawu.",
      sheetsPerPage: "Kart na stronę",
      set: { which: "Które litery?", all: "Wszystkie ({n})", letters: "Litery", pick: "Wybierz litery", pickLabel: "Wpisz litery, które chcesz", pickHint: "Na przykład A-E albo B D P Q.", order: "Drukowane w kolejności alfabetycznej:", notHere: "Nie ma na tej stronie:", empty: "Wpisz co najmniej jedną literę z tej strony.", perPage: "{n} na stronę", tall: "około {h} wysokości" },
      bannerInstr: "Wytnij każdą chorągiewkę wzdłuż przerywanej linii, zrób dziurkę w każdym punkcie, a następnie przewlecz sznurek lub wstążkę po kolei (1, 2, 3…), aby ułożyć napis.",
      puzzleCut: "Tnij wzdłuż przerywanych linii, aby oddzielić każdy element-literę.",
      puzzleTitle: "Puzzle z imieniem: {name}",
      wordSearch: {
        heading: "Wykreślanka",
        findAll: "Do znalezienia:",
        wordsWord: "",
        colon: "",
        answerKey: "Rozwiązanie",
        forWhom: "·",
        tooLong: "Za długie do diagramu:",
        overCap: "Użyto tylko pierwszych {n} słów. Pominięte:",
        needWords: "Wpisz kilka słów, aby utworzyć diagram.",
        gridOf: "Diagram wykreślanki",
        lettersBy: "liter na",
        versions: "różnych diagramów, jeden na imię",
        oneGrid: "Jeden diagram"
      },
      crossword: {
        heading: "Krzyżówka",
        across: "Poziomo",
        down: "Pionowo",
        answerKey: "Rozwiązanie",
        forWhom: "·",
        clueBlank: "(wpisz własne pytanie)",
        wordBank: "Lista słów",
        noFit: "Nie zmieściło się w diagramie:",
        needWords: "Wpisz kilka słów, które mają wspólne litery.",
        gridOf: "Diagram krzyżówki",
        cellsBy: "kratek na",
        versions: "różnych układów, jeden na imię",
        oneGrid: "Jeden układ"
      },
      practiceTitle: "Karta pracy · {Noun}",
      modelCount: { one: "wiersz ze wzorem", few: "wiersze ze wzorem", many: "wierszy ze wzorem" },
      traceCount: { one: "wiersz do pisania", few: "wiersze do pisania", many: "wierszy do pisania" },
      blankCount: { one: "pusty wiersz", few: "puste wiersze", many: "pustych wierszy" },
      usLetter: "US Letter",
      bannerFlagsLabel: "chorągiewki", ofWord: "z",
      flagCount: { one: "chorągiewka", few: "chorągiewki", many: "chorągiewek" },
      pageCount: { one: "strona", few: "strony", many: "stron" },
      alphabetWord: "alfabet",
      caseUpper: "Wielkie litery", caseLower: "Małe litery",
      trace: {
        solid:    { label: "Pełny wzór", hint: "Ciemne, pełne litery — pisz po śladzie" },
        "bold-dot": { label: "Grube kropki", hint: "Grube, gęsto rozmieszczone kropki do połączenia" },
        "fine-dot": { label: "Drobne kropki", hint: "Cieńsze kropki z nieco większym odstępem" },
        dashed:   { label: "Kreski", hint: "Przerywane kreski — więcej linii do uzupełnienia" },
        faded:    { label: "Blady cień", hint: "Jasnoszare litery do pisania po śladzie" },
        faint:    { label: "Lekki wzór", hint: "Ledwo widoczny kontur — prawie samodzielnie" },
        blank:    { label: "Pusta linia", hint: "Bez wzoru — napisz z pamięci" }
      },
      dot: {
        easy:   { label: "Łatwy", hint: "Duże odstępy, mało kropek — dla najmłodszych" },
        medium: { label: "Średni", hint: "Zrównoważone łączenie kropek" },
        hard:   { label: "Trudny", hint: "Więcej kropek i drobniejsze szczegóły litery" },
        expert: { label: "Ekspert", hint: "Mnóstwo kropek — prawdziwe wyzwanie" }
      },
      size: {
        label: "Rozmiar wydruku",
        full:   { label: "Cała strona", hint: "Jedna duża litera na kartkę — dzisiejsze ustawienie domyślne" },
        medium: { label: "Średni (~10 cm)", hint: "Kilka liter na kartkę — dobre na plakaty" },
        small:  { label: "Mały (~5 cm)", hint: "Wiele liter na kartkę — świetne na tablicę ogłoszeń" }
      },
      practice: {
        label: "Rodzaj ćwiczenia",
        repeat: { label: "Powtarzaj po śladzie", hint: "Wypełnij każdy wiersz wzorami do obrysowania." },
        trace_write: { label: "Po śladzie, potem samodzielnie", hint: "Obrysuj raz, potem ćwicz samodzielnie." },
        trace_write_check: { label: "Po śladzie, napisz, sprawdź", hint: "Obrysuj, poćwicz i porównaj ze wzorem." },
        write_check: { label: "Napisz i sprawdź", hint: "Napisz z pamięci, potem porównaj ze wzorem." }
      }
    },
    de: {
      letterWord: "Buchstabe", numberWord: "Zahl",
      copied: "Kopiert!",
      downloadPng: "PNG herunterladen",
      copyPaste: "Kopieren", copy: "Kopieren", howToDraw: "So wird er gezeichnet", lowerSuffix: " · klein",
      level: "Stufe", nameLabel: "Name:", dateLabel: "Datum:", space: "Leerzeichen",
      dotToDot: "Punkte verbinden", bannerFlag: "Wimpel – ",
      dotsCount: "Punkte", dotNumbers: "Nummerierte Punkte",
      dotLadderTitle: "Schwierigkeitsleiter",
      dotLadderText: "Leicht anfangen, dann Punkte dazunehmen. Experte geschafft? Zahlen ausblenden und frei zeichnen.",
      practiceTitle: "Übungsblatt · {Noun}",
      pdfHint: "Tipp: Drucken → „Als PDF speichern“ lädt das Blatt als PDF herunter.",
      printOpts: { settings: "PDF-Einstellungen", paper: "Papier", letter: "US Letter", a4: "A4", legal: "Legal", orientation: "Ausrichtung", portrait: "Hochformat", landscape: "Querformat", margins: "Ränder", normal: "Normal", narrow: "Schmal", inkSaver: "Tintensparmodus (hellere Linien)", savePdf: "PDF herunterladen", pdfToast: "Wähle im Druckdialog Als PDF speichern als Ziel.", share: "Teilen", shareImage: "Als Bild teilen", copyLink: "Link kopieren", linkCopied: "Link kopiert", pinterest: "Auf Pinterest merken", recent: "Deine letzten Blätter", clear: "Löschen", madeAt: "Erstellt auf" },
      printBook: "Als Heft speichern \u2013 eine Seite pro Buchstabe",
      pageCount: { one: "Seite", other: "Seiten" },
      ofWord: "von",
      alphabetWord: "Alphabet",
      caseUpper: "Großbuchstaben", caseLower: "Kleinbuchstaben",
      save: "Speichern",
      saved: "Gespeichert",
      nameStyleLabel: "Stil", nameFillLabel: "Füllung", nameStrokeLabel: "Kontur",
      nameSolidLabel: "Jetzt ausmalen (volle Füllung)",
      pngTransparent: "PNG (transparent)",
      classSet: "Klassensatz – ein Blatt pro Name", sheets: "Blätter",
      classSetPngHint: "PNG lädt den aktuellen Namen; für den ganzen Satz Als PDF speichern verwenden.",
      sheetsPerPage: "Blätter pro Seite",
      set: { which: "Welche Buchstaben?", all: "Alle {n}", letters: "Buchstaben", pick: "Buchstaben wählen", pickLabel: "Tippe die Buchstaben ein, die du willst", pickHint: "Zum Beispiel A-E oder B D P Q.", order: "Gedruckt in alphabetischer Reihenfolge:", notHere: "Nicht auf dieser Seite:", empty: "Tippe mindestens einen Buchstaben von dieser Seite ein.", perPage: "{n} pro Seite", tall: "etwa {h} hoch" },
      bannerInstr: "Schneide jeden Wimpel entlang der gestrichelten Linie aus, stich an jedem Punkt ein Loch und fädle eine Schnur oder ein Band der Reihe nach (1, 2, 3…) durch, um das Wort zu bilden.",
      puzzleCut: "Schneide entlang der gestrichelten Linien, um jedes Buchstaben-Teil zu trennen.",
      puzzleTitle: "Namenspuzzle von {name}",
      wordSearch: {
        heading: "Suchsel",
        findAll: "Finde alle",
        wordsWord: "Wörter",
        findOne: "Finde das Wort",
        answerKey: "Lösung",
        forWhom: "für",
        tooLong: "Zu lang für das Gitter:",
        overCap: "Nur die ersten {n} Wörter werden verwendet. Weggelassen:",
        needWords: "Tippe ein paar Wörter ein, um ein Suchsel zu erstellen.",
        gridOf: "Suchsel-Gitter",
        lettersBy: "Buchstaben mal",
        versions: "verschiedene Gitter, eines pro Name",
        oneGrid: "Ein Gitter"
      },
      crossword: {
        heading: "Kreuzworträtsel",
        across: "Waagerecht",
        down: "Senkrecht",
        answerKey: "Lösung",
        forWhom: "für",
        clueBlank: "(schreib deine eigene Frage)",
        wordBank: "Wörterliste",
        noFit: "Kein Platz im Gitter für:",
        needWords: "Tippe ein paar Wörter ein, die Buchstaben gemeinsam haben.",
        gridOf: "Kreuzworträtsel-Gitter",
        cellsBy: "Kästchen mal",
        versions: "verschiedene Rätsel, eines pro Name",
        oneGrid: "Ein Rätsel"
      },
      usLetter: "US Letter",
      modelCount: { one: "Vorlagenzeile", other: "Vorlagenzeilen" },
      traceCount: { one: "Nachspurzeile", other: "Nachspurzeilen" },
      blankCount: { one: "Leerzeile", other: "Leerzeilen" },
      trace: {
        solid:    { label: "Volle Vorlage", hint: "Dunkle, volle Buchstaben – direkt nachfahren" },
        "bold-dot": { label: "Dick gepunktet", hint: "Dicke, eng gesetzte Punkte zum Verbinden" },
        "fine-dot": { label: "Fein gepunktet", hint: "Dünnere Punkte mit etwas mehr Abstand" },
        dashed:   { label: "Gestrichelt", hint: "Unterbrochene Striche – mehr Linie zu ergänzen" },
        faded:    { label: "Blasser Schatten", hint: "Hellgraue Buchstaben zum Überschreiben" },
        faint:    { label: "Leichte Hilfe", hint: "Kaum sichtbarer Umriss – fast allein" },
        blank:    { label: "Leere Linie", hint: "Keine Hilfe – aus dem Gedächtnis schreiben" }
      },
      dot: {
        easy:   { label: "Leicht", hint: "Große Abstände, wenige Punkte – die Jüngsten" },
        medium: { label: "Mittel", hint: "Ausgewogenes Punkte-Verbinden" },
        hard:   { label: "Schwer", hint: "Mehr Punkte und feinere Details" },
        expert: { label: "Experte", hint: "Viele Punkte – eine echte Herausforderung" }
      },
      size: {
        label: "Druckgröße",
        full:   { label: "Ganze Seite", hint: "Ein großer Buchstabe pro Blatt – die heutige Standardeinstellung" },
        medium: { label: "Mittel (~10 cm)", hint: "Mehrere Buchstaben pro Blatt – gut für Poster" },
        small:  { label: "Klein (~5 cm)", hint: "Viele Buchstaben pro Blatt – ideal für eine Pinnwand" }
      },
      practice: {
        label: "Übungsform",
        repeat: { label: "Mehrfach nachspuren", hint: "Jede Zeile mit Vorlagen zum Nachspuren füllen." },
        trace_write: { label: "Nachspuren, dann schreiben", hint: "Einmal nachspuren, dann selbst üben." },
        trace_write_check: { label: "Nachspuren, schreiben, prüfen", hint: "Nachspuren, üben und mit der Vorlage vergleichen." },
        write_check: { label: "Schreiben, dann prüfen", hint: "Aus dem Gedächtnis schreiben, dann mit der Vorlage vergleichen." }
      }
    }
,
    /* Indonesian. Sizes are metric (like de/fr/es/pt, unlike en's inches).
       "mading" (majalah dinding) is the Indonesian school wall-display that
       does the job en calls a bulletin board. Indonesian marks no plural, so
       every count form deliberately repeats one word. */
    id: {
      letterWord: "huruf", numberWord: "angka",
      copied: "Tersalin!",
      downloadPng: "Unduh PNG",
      copyPaste: "Salin-tempel", copy: "Salin", howToDraw: "Cara menulisnya", lowerSuffix: " \u00b7 kecil",
      level: "Tingkat", nameLabel: "Nama:", dateLabel: "Tanggal:", space: "spasi",
      dotToDot: "sambung titik", bannerFlag: "Bendera banner \u2014",
      dotsCount: "titik", dotNumbers: "Titik bernomor",
      dotLadderTitle: "Tangga latihan",
      dotLadderText: "Mulai dari yang mudah, lalu tambah titiknya begitu sudah terbiasa. Sudah lancar di tingkat Ahli? Matikan nomornya, lalu coba gambar sendiri tanpa panduan.",
      pdfHint: "Tips: Cetak \u2192 \u201cSimpan sebagai PDF\u201d akan mengunduh lembar ini sebagai PDF.",
      printOpts: { settings: "Pengaturan PDF", paper: "Kertas", letter: "Letter", a4: "A4", legal: "Legal", orientation: "Orientasi", portrait: "Potret", landscape: "Lanskap", margins: "Margin", normal: "Normal", narrow: "Sempit", inkSaver: "Hemat tinta (garis lebih tipis)", savePdf: "Unduh PDF", pdfToast: "Di dialog cetak, pilih Simpan sebagai PDF sebagai tujuan.", share: "Bagikan", shareImage: "Bagikan sebagai gambar", copyLink: "Salin tautan", linkCopied: "Tautan disalin", pinterest: "Simpan ke Pinterest", recent: "Lembar terbaru Anda", clear: "Hapus", madeAt: "Dibuat di" },
      printBook: "Simpan sebagai buku \u2014 satu halaman per huruf",
      save: "Simpan",
      saved: "Tersimpan",
      nameStyleLabel: "Gaya", nameFillLabel: "Warna isi", nameStrokeLabel: "Garis tepi",
      nameSolidLabel: "Langsung diwarnai (isi penuh)",
      pngTransparent: "PNG (transparan)",
      classSet: "Set kelas \u2014 satu lembar per nama", sheets: "lembar",
      classSetPngHint: "PNG mengunduh nama yang sedang tampil; pakai Simpan sebagai PDF untuk seluruh setnya.",
      sheetsPerPage: "Lembar per halaman",
      set: { which: "Huruf yang mana?", all: "Semua ({n})", letters: "Huruf", pick: "Pilih huruf", pickLabel: "Ketik huruf yang kamu mau", pickHint: "Contoh: A-E, atau B D P Q.", order: "Dicetak urut abjad:", notHere: "Tidak ada di halaman ini:", empty: "Ketik minimal satu huruf dari halaman ini.", perPage: "{n} per halaman", tall: "tinggi sekitar {h}" },
      practiceTitle: "Lembar latihan · {Noun}",
      bannerInstr: "Gunting tiap bendera mengikuti garis putus-putus, lubangi di setiap titik, lalu masukkan tali atau pita berurutan (1, 2, 3\u2026) sampai membentuk katanya.",
      puzzleCut: "Gunting mengikuti garis putus-putus untuk memisahkan tiap kepingan huruf.",
      puzzleTitle: "Puzzle nama {name}",
      usLetter: "US Letter",
      bannerFlagsLabel: "bendera banner", ofWord: "dari",
      flagCount: { one: "bendera", other: "bendera" },
      pageCount: { one: "halaman", other: "halaman" },
      alphabetWord: "alfabet",
      caseUpper: "Huruf besar", caseLower: "Huruf kecil",
      modelCount: { one: "contoh", other: "contoh" },
      traceCount: { one: "tebalkan", other: "tebalkan" },
      blankCount: { one: "kosong", other: "kosong" },
      trace: {
        solid:    { label: "Contoh penuh", hint: "Huruf gelap utuh \u2014 langsung ditebalkan di atasnya" },
        "bold-dot": { label: "Titik tebal", hint: "Titik besar dan rapat sehingga mudah dihubungkan" },
        "fine-dot": { label: "Titik halus", hint: "Titik lebih tipis dengan jarak sedikit lebih renggang" },
        dashed:   { label: "Garis putus-putus", hint: "Garis terputus \u2014 lebih banyak yang harus dilengkapi" },
        faded:    { label: "Bayangan samar", hint: "Huruf abu-abu muda untuk ditimpa" },
        faint:    { label: "Panduan tipis", hint: "Garis nyaris tak terlihat \u2014 hampir tanpa bantuan" },
        blank:    { label: "Garis kosong", hint: "Tanpa panduan \u2014 tulis dari ingatan" }
      },
      dot: {
        easy:   { label: "Mudah", hint: "Jarak lebar, titik sedikit \u2014 untuk anak paling kecil" },
        medium: { label: "Sedang", hint: "Sambung titik yang seimbang" },
        hard:   { label: "Sulit", hint: "Lebih banyak titik dan detail hurufnya lebih halus" },
        expert: { label: "Ahli", hint: "Titiknya banyak \u2014 tantangan sungguhan" }
      },
      size: {
        label: "Ukuran cetak",
        full:   { label: "Satu halaman penuh", hint: "Satu huruf besar per lembar \u2014 setelan bawaan saat ini" },
        medium: { label: "Sedang (~10 cm)", hint: "Beberapa huruf per lembar \u2014 cocok untuk poster" },
        small:  { label: "Kecil (~5 cm)", hint: "Banyak huruf per lembar \u2014 pas untuk mading" }
      },
      practice: {
        label: "Jenis latihan",
        repeat: { label: "Tebalkan berulang", hint: "Isi setiap baris dengan contoh untuk ditebalkan." },
        trace_write: { label: "Tebalkan lalu tulis", hint: "Tebalkan sekali, lalu berlatih sendiri." },
        trace_write_check: { label: "Tebalkan, tulis, periksa", hint: "Tebalkan, berlatih, lalu bandingkan dengan contohnya." },
        write_check: { label: "Tulis lalu periksa", hint: "Tulis dari ingatan, lalu bandingkan dengan contohnya." }
      }
    },
    /* Dutch (2026-09-25, owner: "fix the Dutch part"). Until now nl had no
       row at all and its one printables page ran every control in English.
       Translated and checked against the site's own 21 Dutch pages first
       (their words win: "vel", "printen", "blokletter") and native teacher,
       worksheet and software pages for the domain terms. Informal "je", as
       the site's Dutch copy uses. */
    nl: {
      "letterWord": "letter",
      "numberWord": "cijfer",
      "copied": "Gekopieerd!",
      "downloadPng": "PNG downloaden",
      "copyPaste": "Kopiëren en plakken",
      "copy": "Kopieer",
      "howToDraw": "Zo teken je hem",
      "lowerSuffix": " · klein",
      "level": "Niveau",
      "nameLabel": "Naam:",
      "dateLabel": "Datum:",
      "space": "spatie",
      "dotToDot": "stip tot stip",
      "bannerFlag": "Vlaggetje:",
      "dotsCount": "stippen",
      "dotNumbers": "Genummerde stippen",
      "dotLadderTitle": "Stap voor stap",
      "dotLadderText": "Begin makkelijk en neem er stippen bij zodra het goed gaat. Expert gelukt? Zet de cijfers uit en teken hem daarna uit de losse hand.",
      "pdfHint": "Tip: Printen → „Opslaan als pdf” downloadt dit vel als PDF.",
      "wordSearch": {
        "heading": "Woordzoeker",
        "findAll": "Zoek alle",
        "wordsWord": "woorden",
        "answerKey": "Oplossing",
        "forWhom": "voor",
        "tooLong": "Te lang voor het rooster:",
        "overCap": "Alleen de eerste {n} woorden worden gebruikt. Weggelaten:",
        "needWords": "Typ een paar woorden om een rooster te maken.",
        "gridOf": "Woordzoekerrooster",
        "lettersBy": "letters bij",
        "versions": "verschillende roosters, één per naam",
        "oneGrid": "Eén rooster"
      },
      "crossword": {
        "heading": "Kruiswoordpuzzel",
        "across": "Horizontaal",
        "down": "Verticaal",
        "answerKey": "Oplossing",
        "forWhom": "voor",
        "clueBlank": "(schrijf zelf een omschrijving)",
        "wordBank": "Woordenlijst",
        "noFit": "Geen plek in het rooster voor:",
        "needWords": "Typ een paar woorden die letters gemeen hebben.",
        "gridOf": "Kruiswoordrooster",
        "cellsBy": "vakjes bij",
        "versions": "verschillende indelingen, één per naam",
        "oneGrid": "Eén indeling"
      },
      "scramble": {
        "heading": "Husselwoorden",
        "unscramble": "Zet de letters van elk woord in de goede volgorde.",
        "answerKey": "Oplossing",
        "forWhom": "voor",
        "startsWith": "begint met",
        "noScramble": "Te kort om te husselen:",
        "needWords": "Typ een paar woorden om te husselen.",
        "versions": "verschillende vellen, één per naam",
        "oneSheet": "Eén vel",
        "easy": "Makkelijk",
        "medium": "Gemiddeld",
        "hard": "Moeilijk"
      },
      "printOpts": {
        "settings": "PDF-instellingen",
        "paper": "Papier",
        "letter": "US Letter",
        "a4": "A4",
        "legal": "Legal",
        "orientation": "Afdrukstand",
        "portrait": "Staand",
        "landscape": "Liggend",
        "margins": "Marges",
        "normal": "Normaal",
        "narrow": "Smal",
        "inkSaver": "Inkt besparen (lichtere lijnen)",
        "savePdf": "PDF downloaden",
        "pdfToast": "Kies in het printvenster Opslaan als pdf als bestemming.",
        "share": "Delen",
        "shareImage": "Delen als afbeelding",
        "copyLink": "Link kopiëren",
        "linkCopied": "Link gekopieerd",
        "pinterest": "Bewaren op Pinterest",
        "recent": "Je recente vellen",
        "clear": "Wissen",
        "madeAt": "Gemaakt op"
      },
      "printBook": "Opslaan als boekje: één pagina per letter",
      "save": "Opslaan",
      "saved": "Bewaard",
      "nameStyleLabel": "Stijl",
      "nameFillLabel": "Vulling",
      "nameStrokeLabel": "Omtrek",
      "nameSolidLabel": "Nu al inkleuren (volledig gevuld)",
      "pngTransparent": "PNG (transparant)",
      "classSet": "Klassenset: één vel per naam",
      "sheets": "vellen",
      "classSetPngHint": "PNG downloadt de huidige naam; gebruik Opslaan als pdf voor de hele set.",
      "sheetsPerPage": "Werkbladen per pagina",
      "set": {"which": "Welke letters?", "all": "Alle {n}", "letters": "Letters", "pick": "Letters kiezen", "pickLabel": "Typ de letters die je wilt", "pickHint": "Bijvoorbeeld A-E, of B D P Q.", "order": "Afgedrukt in alfabetische volgorde:", "notHere": "Niet op deze pagina:", "empty": "Typ minstens één letter van deze pagina.", "perPage": "{n} per pagina", "tall": "ongeveer {h} hoog"},
      "bannerInstr": "Knip elk vlaggetje uit langs de stippellijn, prik bij elke stip een gaatje en rijg er op volgorde (1, 2, 3…) een touwtje of lint door, zodat het woord verschijnt.",
      "puzzleCut": "Knip langs de stippellijnen om de letterstukjes los te maken.",
      "puzzleTitle": "Naampuzzel van {name}",
      "usLetter": "US Letter",
      "bannerFlagsLabel": "letterslinger",
      "ofWord": "van",
      "flagCount": {
        "one": "vlaggetje",
        "other": "vlaggetjes"
      },
      "pageCount": {
        "one": "pagina",
        "other": "pagina's"
      },
      "alphabetWord": "alfabet",
      "practiceTitle": "Oefenblad · {Noun}",
      "caseUpper": "Hoofdletters",
      "caseLower": "Kleine letters",
      "modelCount": {
        "one": "voorbeeldregel",
        "other": "voorbeeldregels"
      },
      "traceCount": {
        "one": "overtrekregel",
        "other": "overtrekregels"
      },
      "blankCount": {
        "one": "lege regel",
        "other": "lege regels"
      },
      "trace": {
        "solid": {
          "label": "Volledig voorbeeld",
          "hint": "Donkere, volle letters: direct overtrekken"
        },
        "bold-dot": {
          "label": "Dik gestippeld",
          "hint": "Dikke stippen dicht bij elkaar om te verbinden"
        },
        "fine-dot": {
          "label": "Fijn gestippeld",
          "hint": "Dunnere stippen met wat meer ruimte ertussen"
        },
        "dashed": {
          "label": "Gestreept",
          "hint": "Losse streepjes: meer lijn om zelf aan te vullen"
        },
        "faded": {
          "label": "Lichte schaduw",
          "hint": "Lichtgrijze letters om overheen te schrijven"
        },
        "faint": {
          "label": "Vage omtrek",
          "hint": "Nauwelijks zichtbare omtrek: bijna zelfstandig"
        },
        "blank": {
          "label": "Lege regel",
          "hint": "Geen hulp: uit je hoofd schrijven"
        }
      },
      "dot": {
        "easy": {
          "label": "Makkelijk",
          "hint": "Grote afstanden, weinig stippen: voor de jongsten"
        },
        "medium": {
          "label": "Gemiddeld",
          "hint": "Een evenwichtige stip-tot-stiptekening"
        },
        "hard": {
          "label": "Moeilijk",
          "hint": "Meer stippen en fijnere details in de letter"
        },
        "expert": {
          "label": "Expert",
          "hint": "Heel veel stippen: een echte uitdaging"
        }
      },
      "size": {
        "label": "Printformaat",
        "full": {
          "label": "Hele pagina",
          "hint": "Eén grote letter per vel: de standaardinstelling"
        },
        "medium": {
          "label": "Middel (~10 cm)",
          "hint": "Meerdere letters per vel: goed voor posters"
        },
        "small": {
          "label": "Klein (~5 cm)",
          "hint": "Veel letters per vel: ideaal voor een prikbord"
        }
      },
      "practice": {
        "label": "Oefenvorm",
        "repeat": {
          "label": "Herhaald overtrekken",
          "hint": "Elke regel vullen met letters om over te trekken."
        },
        "trace_write": {
          "label": "Overtrekken, dan schrijven",
          "hint": "Eén keer overtrekken, dan zelf oefenen."
        },
        "trace_write_check": {
          "label": "Overtrekken, schrijven, controleren",
          "hint": "Overtrekken, oefenen en dan vergelijken met het voorbeeld."
        },
        "write_check": {
          "label": "Schrijven, dan controleren",
          "hint": "Uit je hoofd schrijven, dan vergelijken met het voorbeeld."
        }
      }
    },
    /* Turkish (2026-09-25, first tr printables page). Informal "sen", as the
       site's own Turkish pages write ("kopyaladığın", "yaz"); their words win
       for the shared actions ("Kopyala", "Kopyalandı!", "indir", "Temizle").
       Worksheet terms follow Turkish teacher resource sites: "çalışma
       sayfası" for a drill sheet, "harf kalıbı" for a cut-out outline letter,
       "noktaları birleştir" for dot-to-dot. */
    tr: {
      letterWord: "harf", numberWord: "rakam",
      copied: "Kopyalandı!",
      downloadPng: "PNG indir",
      copyPaste: "Kopyala yapıştır", copy: "Kopyala", howToDraw: "Nasıl çizilir", lowerSuffix: " · küçük",
      level: "Seviye", nameLabel: "Ad:", dateLabel: "Tarih:", space: "boşluk",
      dotToDot: "noktaları birleştir", bannerFlag: "Bayrak:",
      dotsCount: "nokta", dotNumbers: "Numaralı noktalar",
      dotLadderTitle: "Adım adım",
      dotLadderText: "Kolaydan başla, rahatladıkça nokta ekle. Uzman seviyesini bitirdin mi? Rakamları kapat, sonra harfi serbest elle çizmeyi dene.",
      pdfHint: "İpucu: Yazdır → “PDF olarak kaydet” bu sayfayı PDF olarak indirir.",
      wordSearch: {
        heading: "Kelime Avı",
        findAll: "Bulunacak",
        wordsWord: "kelime",
        answerKey: "Cevap anahtarı",
        forWhom: "·",
        tooLong: "Tabloya sığmayacak kadar uzun:",
        overCap: "Yalnızca ilk {n} kelime kullanılır. Dışarıda kalanlar:",
        needWords: "Tablo oluşturmak için birkaç kelime yaz.",
        gridOf: "Kelime avı tablosu",
        lettersBy: "x",
        versions: "farklı tablo, her isim için bir tane",
        oneGrid: "Tek tablo"
      },
      crossword: {
        heading: "Bulmaca",
        across: "Soldan sağa",
        down: "Yukarıdan aşağıya",
        answerKey: "Cevap anahtarı",
        forWhom: "·",
        clueBlank: "(ipucunu sen yaz)",
        wordBank: "Kelime listesi",
        noFit: "Tabloda yer kalmadı:",
        needWords: "Ortak harfleri olan birkaç kelime yaz.",
        gridOf: "Bulmaca tablosu",
        cellsBy: "x",
        versions: "farklı yerleşim, her isim için bir tane",
        oneGrid: "Tek yerleşim"
      },
      scramble: {
        heading: "Karışık Harfler",
        unscramble: "Her kelimenin harflerini doğru sıraya koy.",
        answerKey: "Cevap anahtarı",
        forWhom: "·",
        startsWith: "şununla başlar:",
        noScramble: "Karıştırmak için çok kısa:",
        needWords: "Karıştırmak için birkaç kelime yaz.",
        versions: "farklı sayfa, her isim için bir tane",
        oneSheet: "Tek sayfa",
        easy: "Kolay", medium: "Orta", hard: "Zor"
      },
      printOpts: { settings: "PDF ayarları", paper: "Kâğıt", letter: "US Letter", a4: "A4", legal: "Legal", orientation: "Yön", portrait: "Dikey", landscape: "Yatay", margins: "Kenar boşlukları", normal: "Normal", narrow: "Dar", inkSaver: "Mürekkep tasarrufu (daha açık çizgiler)", savePdf: "PDF indir", pdfToast: "Yazdırma penceresinde hedef olarak PDF olarak kaydet'i seç.", share: "Paylaş", shareImage: "Görsel olarak paylaş", copyLink: "Bağlantıyı kopyala", linkCopied: "Bağlantı kopyalandı", pinterest: "Pinterest'e kaydet", recent: "Son sayfaların", clear: "Temizle", madeAt: "Hazırlandığı yer:" },
      printBook: "Kitapçık olarak kaydet: her harf için bir sayfa",
      save: "Kaydet",
      saved: "Kaydedildi",
      nameStyleLabel: "Stil", nameFillLabel: "Dolgu", nameStrokeLabel: "Kontur",
      nameSolidLabel: "Şimdi boya (tam dolgu)",
      pngTransparent: "PNG (şeffaf)",
      /* `sheets` counts one child's worksheet and `pageCount` a side of
         paper; both were "sayfa", so a class of three read "3 sayfa · 3
         sayfa". "çalışma sayfası" is the drill-sheet term above, the one the
         tr pages print, and the word sheetsPerPage already abbreviates. */
      classSet: "Sınıf seti: her isim için bir sayfa", sheets: "çalışma sayfası",
      classSetPngHint: "PNG yalnızca şu anki ismi indirir; setin tamamı için PDF olarak kaydet'i kullan.",
      sheetsPerPage: "Sayfa başına çalışma",
      bannerInstr: "Her bayrağı kesikli çizgisinden kes, her noktaya bir delik aç, sonra ipi ya da kurdeleyi sırayla (1, 2, 3…) geçir; kelime ortaya çıksın.",
      puzzleCut: "Harf parçalarını ayırmak için kesikli çizgilerden kes.",
      puzzleTitle: "{name} için isim yapbozu",
      usLetter: "US Letter",
      bannerFlagsLabel: "harf bayrağı", ofWord: "/",
      flagCount: { one: "bayrak", other: "bayrak" },
      pageCount: { one: "sayfa", other: "sayfa" },
      /* "alfabesi", not "alfabe": every use builds "<noun> <alphabetWord>"
         ("Grafiti alfabesi", "Harf kalıbı alfabesi"), a Turkish compound
         that takes the possessive suffix. */
      alphabetWord: "alfabesi",
      /* The batch picker's labels. Missing until 2026-10-05, so every tr
         alphabet page showed "Which letters?" and "All 39" in English. */
      set: { which: "Hangi harfler?", all: "Tümü ({n})", letters: "Harfler", pick: "Harf seç", pickLabel: "İstediğin harfleri yaz", pickHint: "Örneğin A-E ya da B D P Q.", order: "Alfabe sırasıyla basılır:", notHere: "Bu sayfada yok:", empty: "Bu sayfadaki harflerden en az birini yaz.", perPage: "sayfa başına {n}", tall: "yaklaşık {h} boyunda" },
      practiceTitle: "Çalışma sayfası · {Noun}",
      caseUpper: "Büyük harf", caseLower: "Küçük harf",
      modelCount: { one: "örnek satır", other: "örnek satır" },
      traceCount: { one: "üzerinden geçme satırı", other: "üzerinden geçme satırı" },
      blankCount: { one: "boş satır", other: "boş satır" },
      trace: {
        solid:    { label: "Tam örnek", hint: "Koyu, dolu harfler: doğrudan üzerinden geç" },
        "bold-dot": { label: "Kalın noktalı", hint: "Birleştirmek için sık ve kalın noktalar" },
        "fine-dot": { label: "İnce noktalı", hint: "Arası biraz daha açık, ince noktalar" },
        dashed:   { label: "Kesikli", hint: "Kesik çizgiler: tamamlanacak daha çok yer" },
        faded:    { label: "Soluk", hint: "Üzerine yazmak için açık gri harfler" },
        faint:    { label: "Hafif iz", hint: "Zor görülen bir iz: neredeyse tek başına" },
        blank:    { label: "Boş satır", hint: "İz yok: ezberden yaz" }
      },
      dot: {
        easy:   { label: "Kolay", hint: "Geniş aralık, az nokta: en küçükler için" },
        medium: { label: "Orta", hint: "Dengeli bir noktaları birleştirme" },
        hard:   { label: "Zor", hint: "Daha çok nokta, harfte daha ince ayrıntı" },
        expert: { label: "Uzman", hint: "Çok sayıda nokta: gerçek bir meydan okuma" }
      },
      size: {
        label: "Baskı boyutu",
        full:   { label: "Tam sayfa", hint: "Her sayfaya tek büyük harf: varsayılan ayar" },
        medium: { label: "Orta (~10 cm)", hint: "Sayfa başına birkaç harf: afişler için uygun" },
        small:  { label: "Küçük (~5 cm)", hint: "Sayfa başına çok harf: sınıf panosu için ideal" }
      },
      practice: {
        label: "Çalışma şekli",
        repeat: { label: "Tekrar tekrar üzerinden geç", hint: "Her satırı üzerinden geçilecek örneklerle doldur." },
        trace_write: { label: "Üzerinden geç, sonra yaz", hint: "Bir kez üzerinden geç, sonra kendin çalış." },
        trace_write_check: { label: "Geç, yaz, kontrol et", hint: "Üzerinden geç, çalış, sonra örnekle karşılaştır." },
        write_check: { label: "Yaz, sonra kontrol et", hint: "Ezberden yaz, sonra örnekle karşılaştır." }
      }
    }
  };
  /* Shallow-merged over English rather than replaced, so a key a locale block
     does not define falls back instead of being undefined. `T.pageCount` was
     missing from five of the eight blocks, and the first read of `.one`
     threw before buildPrintOptions ran -- which took the settings panel, the
     share row and the print-to-PDF relabelling down with it, on every German,
     Spanish, French, Italian and Portuguese printables page at once. Nothing
     could see it: the markup was valid, every gate passed, and a page whose
     init aborted looks exactly like a page that never had those features.
     The merge is shallow on purpose -- each locale's own plural `forms`
     objects are complete units and must not be merged key-by-key with
     English's. CFG.text, merged last, lets one page rename what its sheets
     are made of (the numbers-only page says "numbers 0 to 9", not
     "alphabet"); a page that does not set it gets exactly the table above. */
  const T = Object.assign({}, I18N.en, I18N[LANG] || {}, CFG.text || {});

  // Locale-aware pluralizer for the small count labels below (banner flags/
  // pages, handwriting model/trace/blank rows). English deliberately keeps
  // its labels invariant ("3 trace", not "3 traces" — a byte-for-byte-
  // preserved stylistic choice, not an oversight), so its `forms` objects
  // just repeat the same word for `one` and `other`. German only needs a
  // one/other split. Polish needs a real one/few(2-4)/many(5+, excluding
  // 12-14) split, per standard Polish cardinal-number agreement.
  function plural(n, forms) {
    if (LANG === "pl") {
      if (n === 1) return forms.one;
      const mod10 = n % 10, mod100 = n % 100;
      if (forms.few && mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return forms.few;
      return forms.many || forms.other || forms.one;
    }
    return n === 1 ? forms.one : (forms.other || forms.one);
  }

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const SVGNS = "http://www.w3.org/2000/svg";

  /* Typed text as it is drawn. A decomposed spelling handed to <text> or the
     canvas is shaped piece by piece by a face that cannot compose it, so every
     box whose text reaches a sheet is read through here. Compatibility
     ideographs stay as typed: NFC would swap the glyph in a name. */
  const COMPAT_IDEOGRAPH_RE = /([\uF900-\uFAFF\u{2F800}-\u{2FA1F}])/u;
  function composed(s) {
    return String(s).split(COMPAT_IDEOGRAPH_RE).map((run, i) => (i % 2 ? run : run.normalize("NFC"))).join("");
  }

  /* The letters of typed text, one per piece, flag or trace cell, as a reader
     counts them. Text pasted from a macOS file name or a PDF can arrive
     decomposed, and splitting by code point cut "ë" into e and a loose umlaut,
     민 into three jamo, and a family or flag emoji into its parts. */
  let graphemeSegmenter;
  function typedLetters(s) {
    const text = String(s).normalize("NFC");
    if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return Array.from(text);
    graphemeSegmenter = graphemeSegmenter || new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(graphemeSegmenter.segment(text), (x) => x.segment);
  }

  // Is the first letter Hebrew, Arabic, Syriac, Thaana or N'Ko? Such a name is
  // read, and so assembled, from the right.
  function readsRightToLeft(s) {
    const first = String(s).match(/\p{L}/u);
    return !!first && /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.test(first[0]);
  }

  const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  const DIGITS = "0123456789".split("");
  // CFG.chars lets a page hand the engine an explicit, ordered character set
  // instead of the default English A-Z (+0-9) — e.g. the 27-letter Spanish
  // alphabet, which inserts Ñ between N and O. Purely additive: every page
  // that doesn't set CFG.chars keeps computing CHARS exactly as before.
  /* The letters a language's own alphabet adds to A-Z, in the order a
     classroom chart prints them. A Spanish or German page that never set
     CFG.chars offered no Ñ, or no Ä Ö Ü ß, in its letter picker or on its
     alphabet sheet, though its word field accepted them. A page's explicit
     CFG.chars still wins. Dot-to-dot keeps A-Z: its dots are laid out per
     letter, and a letter without a layout would print an empty frame. */
  const RENDER_FOR_CHARS = CFG.render || "outline";
  /* Letters a language adds to A-Z, each listed after the letter it follows
     in that alphabet. Polish has nine, at eight places (A Ą ... Z Ź Ż); its
     school alphabet charts keep Q, V and X for borrowed words, so they stay. */
  const LANG_LETTERS = {
    es: [["N", ["Ñ"]]],
    de: [["Z", ["Ä", "Ö", "Ü", "ß"]]],
    pl: [["A", ["Ą"]], ["C", ["Ć"]], ["E", ["Ę"]], ["L", ["Ł"]], ["N", ["Ń"]], ["O", ["Ó"]], ["S", ["Ś"]], ["Z", ["Ź", "Ż"]]]
  };
  function langLetters() {
    const extra = LANG_LETTERS[LANG];
    if (!extra || RENDER_FOR_CHARS === "dots") return LETTERS.slice();
    const out = LETTERS.slice();
    extra.forEach(([after, add]) => out.splice(out.indexOf(after) + 1, 0, ...add));
    return out;
  }
  const CHARS = (Array.isArray(CFG.chars) && CFG.chars.length)
    ? CFG.chars.slice()
    : (CFG.charset === "alnum") ? langLetters().concat(DIGITS) : langLetters();

  const RENDER = CFG.render || "outline";           // "outline" | "glyph"
  /* A script page (RENDER === "glyph") prints its letter as solid ink, which
     is a CHART -- you can read it, you cannot trace or colour it. `traceable`
     draws the same letter pair hollow through the word surface instead, so the
     page keeps its Unicode variants, its A-Z strip and its upper/lower pair
     and gains an outline a child can work inside.

     Measured before it was offered, at outlineSVG's font-size of 210, on the
     narrowest 10% of ink runs (the stems the stroke has to fit inside):

       Playwrite US Trad   400   stem 18   channel 14 at stroke 4
       UnifrakturMaguntia  400   stem  8   channel  4 at stroke 4, -1 at 9

     So the default stroke of 9 CLOSES blackletter's hairline connectors to
     solid black, and a script page must set strokeWidth with the face in view
     rather than inherit it. Quicksand 700 on /printables/letter-tracing/ ships
     at stroke 4 with a channel of 19, which is the working reference. */
  const TRACEABLE = CFG.traceable === true;
  /* Handwriting guidelines on the name/word rows. Opt-in per page, never
     global: a ruled row is right for a child practising a name and wrong for
     the teenager making graffiti name art on /printables/graffiti-letters/,
     which this file already records as a framing mistake worth not repeating.
     Where it IS on, WHICH ruling is the page language's own -- rulingKey()
     already answers Seyes for fr and Lineatur for de. */
  const RULED_ROWS = CFG.ruledRows === true;
  // Mutable (not const): pages that set CFG.scriptOptions let the visitor
  // switch the active font at runtime (e.g. choosing which German school
  // handwriting standard to practice). Every render function below reads
  // FONT fresh on each call, so reassigning it here is enough to repaint
  // every surface (preview, print sheet, PNG) in the new script — no other
  // function needs to change. Pages that don't set scriptOptions never call
  // setGenScript(), so FONT stays exactly as constant as it always was.
  let FONT = CFG.font || "'Plus Jakarta Sans', 'Segoe UI Symbol', sans-serif";
  /* The weight every outline surface asks FONT for. 700 is the historical
     hardcode and stays the default, but it is wrong for a face that ships one
     weight: the browser then SYNTHESISES bold by smearing the 400 outline, and
     a synthetic smear is both non-deterministic across engines and additive to
     the stroke this file draws on top of it.

     Measured at font-size 210 (outlineSVG's own unit), narrowest 10% of ink
     runs, real 400 file vs the synthetic 700 the code was asking for:

       Playwrite US Trad   400 -> stem 18   |  "700" -> 25
       UnifrakturMaguntia  400 -> stem  8   |  "700" -> 15

     Unifraktur is the case that matters. Its hairline connectors are 6-8 units
     at the 5th percentile, so the default 9-unit stroke centred on the contour
     closes them to solid black -- the letter stops being an outline exactly
     where blackletter is most recognisable. A page whose face ships one weight
     declares it here and gets the real file. Mutable for the same reason FONT
     is: a charStyles or scriptOptions entry may swap in a face with a
     different weight, and every surface reads it fresh. */
  const DEFAULT_FONT_WEIGHT = CFG.fontWeight || 700;
  let FONT_WEIGHT = DEFAULT_FONT_WEIGHT;
  /* A style's own weight, or the page's when it names none. Resetting matters:
     the weight is shared state, so a style that asks for 400 must not leave
     the next style, which says nothing, on 400. */
  function styleWeight(style) {
    return style && style.fontWeight != null ? style.fontWeight : DEFAULT_FONT_WEIGHT;
  }
  const SCRIPT_OPTIONS = Array.isArray(CFG.scriptOptions) && CFG.scriptOptions.length
    ? CFG.scriptOptions
    : null;
  let genScriptKey = SCRIPT_OPTIONS ? SCRIPT_OPTIONS[0].key : null;
  /* Letterform picker for the SINGLE-CHARACTER surface (CFG.charStyles).
     Mutable for the same reason FONT is: the A-Z picker, the alphabet sheet
     and the tiled batch all read FONT / STROKE / LETTER_SPACING fresh on
     every call, so reassigning them here repaints all three. Pages that do
     not set CFG.charStyles never call setCharStyle(), so these stay exactly
     as constant as they have always been.

     Why it exists: /printables/graffiti-letters/ shipped with CFG.font set
     to Fredoka, which is /printables/bubble-letters/'s own face. The first
     thing a visitor met on a graffiti page was therefore a bubble letter,
     while the page's four real graffiti faces were already loading and were
     bound to the name input alone. `charStyles: true` reuses that same
     nameStyles array rather than restating it, so the two surfaces cannot
     drift apart. */
  const CHAR_STYLES = CFG.charStyles === true
    ? (Array.isArray(CFG.nameStyles) && CFG.nameStyles.length ? CFG.nameStyles : null)
    : (Array.isArray(CFG.charStyles) && CFG.charStyles.length ? CFG.charStyles : null);
  let charStyleKey = CHAR_STYLES ? CHAR_STYLES[0].key : null;
  let STROKE = CFG.strokeWidth || 9;
  const NOUN = CFG.noun || "letter";                // "bubble letter", "block letter"…
  // Extra space between letters in multi-letter (word/name) output, expressed
  // as a fraction of the font size (em). Puffy, non-connecting outlines
  // (bubble, block) read better with a little breathing room so each letter
  // can be traced and colored on its own; connected glyphs (cursive) leave
  // this at 0 so their joins stay intact.
  let LETTER_SPACING = Number(CFG.letterSpacing) || 0;
  const PNG_PREFIX = CFG.pngPrefix || "printable";
  const GLYPH_STYLE = CFG.glyphStyle || "";         // primary registry style (glyph mode)
  /* The noun the copy-paste variant section uses, which is NOT always the
     page's own noun. /printables/graffiti-letters/ headed that section
     "Copy-paste graffiti letter A" over twenty-one circled and parenthesised
     Unicode letters, none of which is graffiti. A page sets variantNoun: ""
     to drop the adjective, leaving "Copy-paste letter A" -- true, and built
     from charLabel(), so it needs no new string in any of the eight
     languages this engine ships in. */
  const VARIANT_NOUN = CFG.variantNoun != null ? CFG.variantNoun : (CFG.noun || "letter");
  function joinWords(parts) { return parts.filter((x) => x != null && x !== "").join(" "); }

  /* A style may declare `skew` in degrees. SVG's skewX shears about the
     origin, so a glyph set on a baseline at y moves left by y*tan(skew); the
     translate puts the anchor back where it was, leaving a slant instead of a
     slide. Used by the graffiti Blockbuster face, which was rendering Archivo
     Black upright -- /printables/block-letters/'s own typeface, under a
     graffiti style name. A blockbuster piece is heavy block capitals set on a
     slant, so the slant is the part that was missing, not the weight. */
  function skewTransform(deg, anchorY) {
    const d = Number(deg) || 0;
    if (!d) return null;
    const shift = -anchorY * Math.tan(d * Math.PI / 180);
    return "translate(" + shift.toFixed(2) + ",0) skewX(" + d + ")";
  }
  const INK = "#1a1a2e";

  const el = {
    strip: $("#pt-strip"),
    charStyles: $("#pt-char-styles"),
    panel: $("#pt-panel"),
    alphaGrid: $("#pt-alphabet-grid"),
    alphaPrint: $("#pt-alphabet-print"),
    bookPrint: $("#pt-book-print"),
    sizeControl: $("#pt-size-control"),
    practicePrint: $("#pt-practice-print"),
    nameInput: $("#pt-name-input"),
    nameRoster: $("#pt-name-roster"),
    namePrint: $("#pt-name-print"),
    namePng: $("#pt-name-png"),
    namePngT: $("#pt-name-png-transparent"),
    namePreview: $("#pt-name-preview"),
    nameRows: $("#pt-name-rows"),
    nameStyles: $("#pt-name-styles"),
    nameFill: $("#pt-name-fill"),
    nameStroke: $("#pt-name-stroke"),
    nameSolid: $("#pt-name-solid"),
    strokeToggle: $("#pt-stroke-toggle"),
    // Difficulty generator (handwriting-worksheet-generator)
    genInput: $("#pt-gen-input"),
    genPreview: $("#pt-gen-preview"),
    genPreviewMeta: $("#pt-gen-preview-meta"),
    genSlider: $("#pt-gen-slider"),
    genLevels: $("#pt-gen-levels"),
    genLevel: $("#pt-gen-level"),
    genHint: $("#pt-gen-hint"),
    genPresets: $("#pt-gen-presets"),
    genRows: $("#pt-gen-rows"),
    genCase: $("#pt-gen-case"),
    genModel: $("#pt-gen-model"),
    genPrint: $("#pt-gen-print"),
    genPng: $("#pt-gen-png"),
    genScript: $("#pt-gen-script"),
    genRoster: $("#pt-gen-roster"),
    genWordSets: $("#pt-gen-wordsets"),
    // Ready-made picks: one Download per word set, above the generator.
    genPicks: $("#pt-gen-picks"),
    genLadder: $("#pt-gen-ladder"),
    // Coloring-sheet designer (optional; gated on its own mounts)
    designInput: $("#pt-design-input"),
    designInput2: $("#pt-design-input2"),
    designCount: $("#pt-design-count"),
    designFillNote: $("#pt-design-fill-note"),
    designPreviewMeta: $("#pt-design-preview-meta"),
    designSettingsMount: $("#pt-design-settings-mount"),
    designHeading: $("#pt-design-heading"),
    designRoster: $("#pt-design-roster"),
    designFill: $("#pt-design-fill"),
    designBorder: $("#pt-design-border"),
    designFillGroup: $("#pt-design-fill-group"),
    designBorderGroup: $("#pt-design-border-group"),
    designFooter: $("#pt-design-footer"),
    // Dot-to-dot mode (optional; gated on #pt-design-mode-group)
    designModeGroup: $("#pt-design-mode-group"),
    designFillField: $("#pt-design-fill-field"),
    designDotsOptions: $("#pt-design-dots-options"),
    designDensityGroup: $("#pt-design-density-group"),
    designDensityNote: $("#pt-design-density-note"),
    designHint: $("#pt-design-hint"),
    designPreview: $("#pt-design-preview"),
    designPrint: $("#pt-design-print"),
    designLadder: $("#pt-design-ladder"),
    designPng: $("#pt-design-png"),
    // Banner maker (optional; gated on its own mounts)
    bannerInput: $("#pt-banner-input"),
    bannerPreview: $("#pt-banner-preview"),
    bannerMeta: $("#pt-banner-meta"),
    bannerPrint: $("#pt-banner-print"),
    bannerPng: $("#pt-banner-png"),
    // Name puzzle maker (optional; gated on its own mounts)
    puzzleInput: $("#pt-puzzle-input"),
    puzzleRoster: $("#pt-puzzle-roster"),
    puzzleHeading: $("#pt-puzzle-heading"),
    puzzleBorderGroup: $("#pt-puzzle-border-group"),
    puzzleFooter: $("#pt-puzzle-footer"),
    puzzlePreview: $("#pt-puzzle-preview"),
    puzzlePrint: $("#pt-puzzle-print"),
    puzzlePng: $("#pt-puzzle-png"),
    // Word search maker (optional; gated on its own mounts)
    searchInput: $("#pt-search-input"),
    searchRoster: $("#pt-search-roster"),
    searchHeading: $("#pt-search-heading"),
    searchLevelGroup: $("#pt-search-level"),
    searchAnswer: $("#pt-search-answer"),
    searchPreview: $("#pt-search-preview"),
    searchMeta: $("#pt-search-meta"),
    searchPrint: $("#pt-search-print"),
    searchPng: $("#pt-search-png"),
    searchLadder: $("#pt-search-ladder"),
    searchSize: $("#pt-search-size"),
    searchLarge: $("#pt-search-large"),
    searchShuffle: $("#pt-search-shuffle"),
    cwInput: $("#pt-cw-input"),
    cwRoster: $("#pt-cw-roster"),
    cwHeading: $("#pt-cw-heading"),
    cwAnswer: $("#pt-cw-answer"),
    cwPreview: $("#pt-cw-preview"),
    cwMeta: $("#pt-cw-meta"),
    cwPrint: $("#pt-cw-print"),
    cwPng: $("#pt-cw-png"),
    scInput: $("#pt-sc-input"),
    scRoster: $("#pt-sc-roster"),
    scHeading: $("#pt-sc-heading"),
    scLevelGroup: $("#pt-sc-level"),
    scHint: $("#pt-sc-hint"),
    scAnswer: $("#pt-sc-answer"),
    scPreview: $("#pt-sc-preview"),
    scMeta: $("#pt-sc-meta"),
    scPrint: $("#pt-sc-print"),
    scPng: $("#pt-sc-png"),
    scLadder: $("#pt-sc-ladder"),
    spInput: $("#pt-sp-input"),
    spRoster: $("#pt-sp-roster"),
    spHeading: $("#pt-sp-heading"),
    spSheets: $("#pt-sp-sheets"),
    spTrace: $("#pt-sp-trace"),
    spSize: $("#pt-sp-size"),
    spBlank: $("#pt-sp-blank"),
    spBank: $("#pt-sp-bank"),
    spAnswer: $("#pt-sp-answer"),
    spTabs: $("#pt-sp-tabs"),
    spPreview: $("#pt-sp-preview"),
    spMeta: $("#pt-sp-meta"),
    spPrint: $("#pt-sp-print"),
    printRoot: $("#pt-print-root")
  };

  /* ---------------------------------------------------------------
     Small helpers
     --------------------------------------------------------------- */

  function charLabel(ch) { return /[0-9]/.test(ch) ? (T.numberWord + " " + ch) : (T.letterWord + " " + ch); }
  /* The noun and the character together: "Bubble letter A". A noun that is,
     or ends in, the word "letter" already says what charLabel() would repeat,
     and joining the two printed "Letter letter A" (Lettre lettre, Letra letra,
     "Mewarnai huruf huruf A"). */
  function isLetterWord(word) {
    return String(word).toLocaleLowerCase(CASE_LOCALE) === String(T.letterWord).toLocaleLowerCase(CASE_LOCALE);
  }
  function nounCharLabel(noun, ch) {
    const label = charLabel(ch);
    if (isLetterWord(noun)) return label.charAt(0).toLocaleUpperCase(CASE_LOCALE) + label.slice(1);
    if (!/[0-9]/.test(ch) && isLetterWord(noun.split(" ").pop())) return noun + " " + ch;
    return noun + " " + label;
  }
  // The same rule for a page's own wording: "Memakai huruf {ch}".
  function fillChar(text, ch) {
    const before = text.split("{ch}")[0].trim().split(" ").pop();
    return text.replace("{ch}", !/[0-9]/.test(ch) && isLetterWord(before) ? ch : charLabel(ch));
  }
  // ASCII-safe slug for the Latin letters in CFG.chars sets with no plain a-z
  // form (Ñ from the Spanish alphabet; Ç Ğ İ Ö Ş Ü from the Turkish one; Ä ß
  // from the German one), so
  // PNG filenames and #hash anchors stay ASCII. "I" and "İ" are two Turkish
  // letters and get two slugs. Every other letter is unaffected.
  const CHAR_SLUGS = { "Ñ": "enye", "Ç": "c-cedilla", "Ğ": "g-breve", "İ": "i-dot", "Ö": "o-umlaut", "Ş": "s-cedilla", "Ü": "u-umlaut", "Ä": "a-umlaut", "ß": "eszett" };
  function charSlug(ch) {
    if (/[0-9]/.test(ch)) return "number-" + ch;
    const special = CHAR_SLUGS[String(ch).toUpperCase()] || CHAR_SLUGS[ch];
    if (special) return "letter-" + special;
    return "letter-" + ch.toLowerCase();
  }
  /* Filenames keep the Latin name the visitor typed. [^a-z0-9] dropped
     every accented letter, so "José" saved as block-jos.pdf and "Zoë" as
     block-zo.pdf. Accents now come off first (NFD, drop the marks), so they
     save as jose and zoe. The result stays ASCII on purpose: a non-ASCII
     a.download name is replaced by a bare "download" with no extension in
     some browsers, which is worse than the generic name a non-Latin name
     already falls back to. */
  function slugify(s) {
    // Lowercase before decomposing: in Turkish, İ lowercases to i, but its
    // decomposed I + dot would lowercase to the dotless ı.
    return String(s || "").toLocaleLowerCase(CASE_LOCALE).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d").replace(/ł/g, "l").replace(/ß/g, "ss").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/ı/g, "i")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }
  function primaryFontName() {
    // "Fredoka, '…', sans-serif" -> "Fredoka" (for document.fonts.load)
    return (FONT.split(",")[0] || "").replace(/['"]/g, "").trim();
  }
  function registry() { return window.textStyles || {}; }

  function renderGlyph(text, styleKey) {
    const style = registry()[styleKey || GLYPH_STYLE];
    const R = window.UltraTextGenRender;
    if (!style || !R || typeof R.renderAny !== "function") return text;
    try { return R.renderAny(text, style); } catch (e) { return text; }
  }

  // Copy-paste Unicode variants of a single character. A page may supply an
  // explicit curated list of registry style keys (CFG.variantStyles) — useful
  // when the set spans more than one familySlug (e.g. calligraphy = blackletter
  // + elegant script) — otherwise all map styles in CFG.variantFamily are used.
  function familyStyles() {
    const reg = registry();
    if (Array.isArray(CFG.variantStyles) && CFG.variantStyles.length) {
      const out = [];
      CFG.variantStyles.forEach((name) => {
        const s = reg[name];
        if (s && s.type === "map") out.push({ name: name, style: s });
      });
      return out;
    }
    if (!CFG.variantFamily) return [];
    const out = [];
    Object.keys(reg).forEach((name) => {
      const s = reg[name];
      if (!s || s.type !== "map") return;
      const fam = s.familySlug;
      const inFam = fam === CFG.variantFamily || (Array.isArray(fam) && fam.indexOf(CFG.variantFamily) !== -1);
      if (inFam) out.push({ name: name, style: s });
    });
    return out;
  }

  // The word a copy-paste card shows when nothing reached the clipboard.
  // English lives here; every other language is copied from
  // locales/<lang>.json (ui.copyButtons.failed) by
  // `npm run sync:explorer-strings`, and `check:explorer-strings` fails when
  // they drift. One entry per language whose pages mount the card grid.
  // Never hand-author an entry.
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
  const COPY_STR = UI_STRINGS[LANG] || UI_STRINGS.en;

  // Resolves only when the text reached the clipboard; rejects when nothing
  // did. script.js publishes the site's helper with this contract
  // (UltraTextGen.writeClipboard) and is used where a page loads it; the
  // printables pages do not, so the same contract is kept here: writeText,
  // then a textarea fallback that reads execCommand's own answer instead of
  // assuming it worked.
  function writeClipboard(text) {
    const ns = window.UltraTextGen;
    if (ns && typeof ns.writeClipboard === "function") return ns.writeClipboard(text);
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
      try { ok = !!document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (focused && typeof focused.focus === "function") focused.focus();
      return ok ? Promise.resolve() : Promise.reject(new Error("copy refused"));
    };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(legacy);
    return legacy();
  }

  // "Copied!" only once the clipboard has the text, the failed word otherwise
  // (2026-11-23: a refused copy said "Copied!"). Copies from this grid record
  // no copy_text row, before or after this change.
  function copyText(value, btn) {
    const show = (label, ok) => {
      if (!btn) return;
      // Only the first click of a burst reads the label (a second click would
      // otherwise save "Copied" as the text to restore).
      if (btn._copyTimer) clearTimeout(btn._copyTimer); else btn._copyPrev = btn.textContent;
      btn.classList.toggle("is-copied", ok);
      btn.classList.toggle("is-copy-failed", !ok);
      btn.textContent = label;
      btn._copyTimer = setTimeout(() => { btn.textContent = btn._copyPrev; btn.classList.remove("is-copied", "is-copy-failed"); btn._copyTimer = 0; }, 1400);
    };
    writeClipboard(value).then(() => show(T.copied, true), () => show(COPY_STR.failed, false));
  }

  /* ---------------------------------------------------------------
     Glyph builders (SVG for outline mode, text for glyph mode)
     --------------------------------------------------------------- */

  /* The set a tiled sheet shares a baseline across. Digits are in it because
     the alphabet books print 0-9 alongside A-Z on the same grid. A page's own
     letters outside A-Z join it too (Ñ; Ç Ğ İ Ö Ş Ü): measured only on A-Z,
     the Turkish small sheet centred a cap-height grid and cut the breve off Ğ
     and the dot off İ at the top of their cells, which on a cut-out template
     turns them into G and I. An A-Z page adds nothing, so its sheets render
     exactly as before. */
  const TILE_BASELINE_SET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789" +
    CHARS.filter((c) => !/^[A-Za-z0-9]$/.test(c))
      .map((c) => c.toLocaleUpperCase(CASE_LOCALE) + c.toLocaleLowerCase(CASE_LOCALE)).join("");

  // A single character as a rounded, traceable SVG outline (outline mode).
  /* OUT-15 -- bridged stencils.

     /printables/block-letters/ is titled "Block Letters & Letter Stencils",
     its how-to step 2 says "cut along the border for a reusable stencil", and
     cutting along the border of A B D O P Q R 0 4 6 8 9 drops the counter on
     the floor. Twelve of its thirty-six characters could not be made into the
     thing the page is named after.

     The bridges are found from the glyph, by js/printables/stencil.js, rather
     than from a per-letter table: a table would be tuned to one typeface and
     silently wrong for the next, and a page here can choose its own face.

     ADDITIVE AND OFF BY DEFAULT. This page is the site's largest single
     revenue URL and its registry action is PROTECT/additive-only, so the
     ordinary outline is byte-for-byte what it was and the stencil is a second
     mode behind a control the visitor has to turn on.

     Geometry is mapped INK BOX TO INK BOX, never by assuming the two
     rasterisers agree about baselines: canvas has no equivalent of SVG's
     dominant-baseline:central, so the mask is measured from its own pixels
     and the stencil variant places its text by an explicitly computed ink
     box. That is also why the stencil variant sits fractionally differently
     from the plain outline -- it is centred on its ink rather than on the
     font's central axis. */
  const STENCIL_TYPE_PX = 200;        // canvas type size the mask is drawn at
  const STENCIL_BRIDGE_EM = 0.055;    // strip width, as a fraction of ink height
  let stencilOnFlag = false;
  let stencilWarned = false;

  function stencilModule() {
    const ns = window.UltraTextGen && window.UltraTextGen.stencil;
    if (!ns && !stencilWarned) {
      stencilWarned = true;
      console.warn("[printables] js/printables/stencil.js has not loaded; the stencil mode draws the plain outline, with no bridges.");
    }
    return ns || null;
  }
  function loadStencilModule() {
    if (window.UltraTextGen && window.UltraTextGen.stencil) return;
    if (document.querySelector("script[data-pt-stencil]")) return;
    const sc = document.createElement("script");
    sc.src = "/js/printables/stencil.js";
    sc.async = true;
    sc.setAttribute("data-pt-stencil", "");
    /* A shared link with ?st=1 ticks the box during init, before this async
       script has arrived, so the first draw falls back to the plain outline
       and nothing drew it again: the box said "bridged" and the letter had no
       bridges. Redraw once the module is here, only if the mode is on. */
    sc.onload = () => {
      if (!stencilOn()) return;
      withFont(() => {
        paintAlphabetGrid();
        if (activeChar) selectChar(activeChar, { silent: true });
      });
    };
    sc.onerror = () => console.warn("[printables] js/printables/stencil.js failed to load; the stencil mode draws the plain outline.");
    document.head.appendChild(sc);
  }
  function stencilOn() { return stencilOnFlag && CFG.stencil === true && RENDER === "outline"; }

  /* The glyph as a bitmap, plus the ink box measured from the bitmap itself
     and the type metrics the caller needs to place the same glyph elsewhere.
     Returns null for a character with no ink (a space) or before the face has
     loaded, and the caller then draws the plain outline. */
  function stencilMask(ch) {
    const probe = document.createElement("canvas").getContext("2d");
    if (!probe) return null;
    const M = STENCIL_TYPE_PX;
    probe.font = FONT_WEIGHT + " " + M + "px " + FONT;
    const m = probe.measureText(ch);
    const left = -m.actualBoundingBoxLeft, right = m.actualBoundingBoxRight;
    const top = -m.actualBoundingBoxAscent, bottom = m.actualBoundingBoxDescent;
    const iw = right - left, ih = bottom - top;
    if (!(iw > 1 && ih > 1)) return null;
    const pad = Math.ceil(Math.max(iw, ih) * 0.1) + 4;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(iw) + pad * 2;
    canvas.height = Math.ceil(ih) + pad * 2;
    const g = canvas.getContext("2d");
    g.font = FONT_WEIGHT + " " + M + "px " + FONT;
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.fillStyle = "#000000";
    g.fillText(ch, pad - left, pad - top);
    const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
    const mask = new Uint8Array(canvas.width * canvas.height);
    let minX = canvas.width, minY = canvas.height, maxX = -1, maxY = -1;
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      if (data[i + 3] <= 128) continue;
      mask[j] = 1;
      const x = j % canvas.width, y = (j - x) / canvas.width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (maxX < 0) return null;
    return {
      mask: mask, w: canvas.width, h: canvas.height,
      box: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
      M: M, left: left, right: right, top: top, bottom: bottom
    };
  }

  /* Bridge rectangles in a destination ink box. strokePx is the outline's own
     stroke weight in destination units, so the strip is wide enough to cover
     the cut line on both sides of the wall rather than leaving two hairlines
     the scissors follow anyway. */
  function stencilRects(geo, dst, strokePx) {
    const sten = stencilModule();
    if (!sten || !geo) return [];
    const toDst = dst.h / geo.box.h;
    const width = Math.max(2, Math.round(dst.h * STENCIL_BRIDGE_EM / toDst));
    const pad = Math.max(1, Math.round((strokePx || 0) / toDst));
    const rects = sten.findBridges(geo.mask, geo.w, geo.h, { width: width, pad: pad });
    const sx = dst.w / geo.box.w, sy = dst.h / geo.box.h;
    return rects.map((r) => ({
      x: dst.x + (r.x - geo.box.x) * sx,
      y: dst.y + (r.y - geo.box.y) * sy,
      w: r.w * sx,
      h: r.h * sy
    }));
  }

  /* Size and shared-baseline set for a tile, so its ink stays inside the
     200 x 240 box.

     Every tile draws at font-size 210, and a tiled sheet centres the union of
     TILE_BASELINE_SET on one shared baseline (the R-005 note below). In the
     graffiti Tag face (Sedgwick Ave Display) and the Spray face that union,
     lowercase descenders under accented capitals, is taller than the cell.
     Centring it pushed the baseline up and cut the tops off the capitals the
     sheet prints: the default Tag sheet printed de Ä Ö Ü as A O U, es Ñ as N
     and tr Ğ as G, and flattened the top of a plain G. Rendered 2026-10-05.

     So a plan changes only a tile that would otherwise lose ink. If every
     character the sheet prints (TILE_FIT_SET) sits inside the cell at the old
     placement, the old placement stands, byte for byte. Otherwise the cell
     centres on TILE_FIT_SET, the characters it actually prints, and the type
     shrinks only as far as that span needs. A single big letter centres on its
     own ink already and only ever shrinks. Stroke-overlay and stencil tiles
     place geometry against size 210 and never take a plan. Cached per face,
     cleared with glyphMetrics' own cache when the webfonts arrive. */
  const TILE_FIT_SET = CHARS.join("");
  const tileFitCache = new Map();
  function setExtents(GM, set, size, weight) {
    let top = Infinity, bottom = -Infinity;
    const chars = Array.from(set);
    for (let k = 0; k < chars.length; k++) {
      const i = GM.ink(chars[k], FONT, size, weight);
      if (!i) continue;
      if (i.top < top) top = i.top;
      if (i.bottom > bottom) bottom = i.bottom;
    }
    return top < Infinity ? { top: top, bottom: bottom } : null;
  }
  function tilePlan(GM, ch, small, weight) {
    const key = FONT + "|" + weight + "|" + STROKE + "|" + (small ? "\u0000set" : ch);
    if (tileFitCache.has(key)) return tileFitCache.get(key);
    const TILE = { w: 200, h: 240 };
    // The stroke is centred on the outline, so half of it lies outside the ink.
    const pad = STROKE / 2 + 2;
    let plan = { size: 210, set: TILE_BASELINE_SET };
    const own = setExtents(GM, small ? TILE_FIT_SET : ch, 210, weight);
    if (own) {
      const baseline = small
        ? GM.centreOffsets("H", FONT, 210, TILE, weight, { shareBaselineWith: TILE_BASELINE_SET }).baselineY
        : TILE.h / 2 - (own.top + own.bottom) / 2;
      const clips = baseline + own.top - pad < 0 || baseline + own.bottom + pad > TILE.h;
      if (clips) {
        const k = Math.min(1, (TILE.h - 2 * pad - 4) / (own.bottom - own.top));
        plan = { size: Math.round(210 * k * 100) / 100, set: TILE_FIT_SET };
      }
    }
    tileFitCache.set(key, plan);
    return plan;
  }

  function outlineSVG(ch, opts) {
    const o = opts || {};
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 200 240");
    svg.setAttribute("class", "bubble-outline" + (o.small ? " is-small" : ""));
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", nounCharLabel(NOUN, ch));
    const text = document.createElementNS(SVGNS, "text");
    /* Place the letter by its visible INK, not by the font's em box.

       x=100 / y=128 / dominant-baseline=central centred two things that are
       not the letter: the advance width (which carries asymmetric side
       bearings) and the ascent-to-descent box (which reserves descender space
       a capital never uses). Measured across three tools, every capital sat
       13.0-15.3 units below the tile centre with the top gap about twice the
       bottom, "E" landed 3.5-4.5 units right of centre and "Q" 6.7, and
       "g", "p" and "Q" bottomed out at y=239.7 in a 240-unit box -- 0.3 units
       from the edge. Audit 2026-09-17, R-005.

       `o.small` is the tiled sheet, where every cell must share one baseline
       or the grid visibly jitters; a single big letter centres on its own ink.
       Without glyphMetrics the old attributes stand, so a page serving a
       cached script degrades to the previous rendering rather than to nothing. */
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    const TILE = { w: 200, h: 240 };
    const fitEligible = !o.overlay && !(o.stencil != null ? o.stencil : stencilOn());
    let place = null;
    let size = 210;
    if (GM) {
      const plan = fitEligible ? tilePlan(GM, ch, !!o.small, FONT_WEIGHT) : { size: 210, set: TILE_BASELINE_SET };
      size = plan.size;
      place = GM.centreOffsets(ch, FONT, size, TILE, FONT_WEIGHT,
        o.small ? { shareBaselineWith: plan.set } : null);
    }
    if (fitEligible) text.setAttribute("data-fit", "1");
    if (place && place.ink) {
      text.setAttribute("x", String(+(100 + place.dx).toFixed(2)));
      text.setAttribute("y", String(+place.baselineY.toFixed(2)));
    } else {
      text.setAttribute("x", "100");
      text.setAttribute("y", "128");
      text.setAttribute("dominant-baseline", "central");
    }
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("font-family", FONT);
    text.setAttribute("font-weight", String(FONT_WEIGHT));
    text.setAttribute("font-size", String(+size.toFixed(2)));
    text.setAttribute("fill", "#ffffff");
    text.setAttribute("stroke", INK);
    /* o.strokeScale thins the outline as the printed glyph gets physically
       smaller. In vector terms it would not need to: the SVG scales as a
       unit, so a stroke held at a fixed fraction of the type never closes a
       counter. The sheet is rasterised though, and a 2in tile gets a quarter
       of the pixels an 8in single letter does, so the two walls of a narrow
       counter anti-alias into one another and fill. Measured on
       block-letters' G, whose spur notch went solid on the tiled sheet while
       staying clean at single-letter size in both render paths. The floor of
       4 is the weight the old binary `small` branch settled on and is where
       the outline stops reading as an outline. */
    const strokeScale = o.strokeScale != null ? o.strokeScale : (o.small ? (STROKE > 6 ? (STROKE - 2) / STROKE : 1) : 1);
    text.setAttribute("stroke-width", String(Math.max(4, STROKE * strokeScale)));
    text.setAttribute("stroke-linejoin", "round");
    text.setAttribute("paint-order", "stroke");
    const skew = skewTransform(o.skew != null ? o.skew : CFG.skew, 120);
    if (skew) text.setAttribute("transform", skew);
    text.textContent = ch;
    svg.appendChild(text);
    /* The stencil variant re-places the glyph on its own ink box so the
       bridges can be mapped onto it exactly, and then breaks the cut line
       where the walls are thinnest. A character with no counter gets no
       rects, which is why nothing had to enumerate which twelve they are. */
    const wantStencil = o.stencil != null ? o.stencil : stencilOn();
    let stencilled = false;
    if (wantStencil && !skew) {
      const geo = stencilMask(ch);
      if (geo) {
        const k = 210 / geo.M;
        const dst = {
          w: (geo.right - geo.left) * k,
          h: (geo.bottom - geo.top) * k,
          x: 0, y: 0
        };
        dst.x = 100 - dst.w / 2;
        dst.y = 120 - dst.h / 2;
        text.setAttribute("text-anchor", "start");
        text.setAttribute("dominant-baseline", "alphabetic");
        text.setAttribute("x", String(dst.x - geo.left * k));
        text.setAttribute("y", String(dst.y - geo.top * k));
        stencilled = true;
        const sw = Math.max(4, STROKE * strokeScale);
        stencilRects(geo, dst, sw).forEach((r) => {
          const rect = document.createElementNS(SVGNS, "rect");
          rect.setAttribute("x", String(r.x));
          rect.setAttribute("y", String(r.y));
          rect.setAttribute("width", String(r.w));
          rect.setAttribute("height", String(r.h));
          rect.setAttribute("fill", "#ffffff");
          svg.appendChild(rect);
        });
      }
    }
    if (o.overlay) {
      /* This tile places the letter by its own measured ink (see the R-005
         note above), so the overlay is fitted to exactly that placement
         rather than to the recipe's nominal 100/128. The stencil branch
         above re-anchors the same <text> on its own mask, so a stencilled
         tile is no longer at `place` and falls back to the unfitted paths
         rather than to a fit of where the letter used to be. */
      const fitted = (!stencilled && place && place.ink)
        ? overlayStrokesFor(ch, OUTLINE_SVG_FONT, 100 + place.dx, place.baselineY)
        : null;
      addStrokeOverlay(svg, ch, fitted);
    }
    return svg;
  }

  /* Re-place every tile already in the DOM from freshly measured metrics.
     Used once, after the real face loads; see the note in init(). Reads the
     same recipe outlineSVG() writes, so the two cannot disagree about where a
     letter belongs. */
  function reflowGlyphTiles() {
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    if (!GM) return;
    const TILE = { w: 200, h: 240 };
    document.querySelectorAll("svg.bubble-outline").forEach((svg) => {
      /* Letter tiles only. The dot-to-dot sheet shares the bubble-outline
         class (800x960, circles plus number labels), and its first <text> is
         the label "1": this pass re-centred that label as if it were a
         200x240 letter, dragging it 84-807 units off its dot on 24 of the 26
         uppercase dot-to-dot pages, on screen only (the PNG/PDF export draws
         from the layout and was right). Measured 2026-09-23. A tile is what
         outlineSVG() builds: that viewBox and no dots. */
      if (svg.getAttribute("viewBox") !== "0 0 200 240" || svg.querySelector("circle")) return;
      const t = svg.querySelector("text");
      if (!t) return;
      const ch = t.textContent;
      if (!ch) return;
      const small = /is-small/.test(svg.getAttribute("class") || "");
      const plan = t.hasAttribute("data-fit") ? tilePlan(GM, ch, small, 700) : { size: 210, set: TILE_BASELINE_SET };
      const size = plan.size;
      const place = GM.centreOffsets(ch, FONT, size, TILE, 700,
        small ? { shareBaselineWith: plan.set } : null);
      if (!place || !place.ink) return;
      if (t.hasAttribute("data-fit")) t.setAttribute("font-size", String(+size.toFixed(2)));
      t.setAttribute("x", String(+(100 + place.dx).toFixed(2)));
      t.setAttribute("y", String(+place.baselineY.toFixed(2)));
      t.removeAttribute("dominant-baseline");
    });
  }

  // A whole word as one rounded outline SVG (used by the name worksheet in
  // outline mode). Width scales with the word so long names stay readable.
  // opts.font / opts.spacing / opts.fill / opts.strokeColor / opts.strokeWidth
  // override the page defaults — the name-style designer path; every default
  /* The word-outline surface's size and its resolved paint, in one place.

     The SVG preview and the PNG export are the same picture, and a visitor
     judges the file from the screen. Each function used to carry its own
     fallbacks instead, and they disagreed on both axes (audit 2026-09-17):

       R-008  the preview stroked #8b93a7 and the export INK from the SAME
              control state, so a mid-grey outline on screen downloaded as a
              near-black one. Measured on bubble-letters, block-letters and
              name-tracing; graffiti-letters was the one tool internally
              consistent, because it passes an explicit strokeColor.
       R-009  the preview viewBox grew with the word (200x200 for "I" up to
              1037x200 for "Christopher") while the canvas stayed 1600x520 for
              every input, so "I" previewed square and exported as a wide
              banner with the letter adrift in it, and a set of name cards came
              out with letters differing in size by a third.

     Both are the same defect: two renderers of one picture, each deciding for
     itself. Neither number below is new -- they are the SVG's own, lifted out
     so the canvas can read them rather than restate them. */
  const WORD_OUTLINE_H = 200;       // the viewBox height both surfaces use
  const WORD_OUTLINE_FS = 150;      // the font-size the SVG draws at
  const WORD_OUTLINE_PAD = 80;      // breathing room around the word
  const WORD_OUTLINE_ANCHOR_Y = 112;
  const WORD_TRACE_STROKE = "#8b93a7";

  /* The word surface draws its <text> with dominant-baseline="central" at
     WORD_OUTLINE_ANCHOR_Y, so the baseline is NOT that number -- central
     aligns the FONT's em box, and the baseline sits half the ascent/descent
     difference below its centre. glyphMetrics exposes emAscent/emDescent for
     exactly this caller (see its own comment). Without them, 0.3em is the
     conventional (0.8 - 0.2) / 2 and is only ever a degraded fallback. */
  function wordBaselineY(font, fontSize, anchorY) {
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    const im = GM ? GM.ink("Hxbgp", font, fontSize, FONT_WEIGHT) : null;
    if (!im || im.emAscent == null || im.emDescent == null) return anchorY + fontSize * 0.3;
    return anchorY + (im.emAscent - im.emDescent) / 2;
  }
  /* Which band a ruling is measured against depends on the ruling, and the two
     answers are not interchangeable.

     `standard` IS the face: its lines are the baseline, the x-height and the
     ascender (rulingGuides reads them), so its band has to be the face's own
     ascender or the lines land somewhere the letters are not. Measured on the
     English name sheet: cap top 62 against an ascender line at 57, x-height
     top 87 against a midline at 87 -- exact.

     Seyes and Lineatur are national standards whose zones are fixed fractions
     of the band because the exercise book says so, not because of the type set
     between them. Deriving their band from the face instead put the German
     Mittelband at 112.5 while the x-height sat at 87, so the shaded zone
     covered the bottom half of the lowercase letters. They take the trace
     surface's own band-to-type ratio, so one Lineatur is drawn on both
     surfaces rather than two that disagree. */
  function wordRulingGeom(font, fontSize, anchorY) {
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    const r = ruling();
    let band;
    if (r.faceDerived) {
      const fm = GM && GM.faceMetrics(font, fontSize, FONT_WEIGHT);
      band = (fm && fm.exact && fm.ascender) ? fm.ascender : fontSize * 0.75;
    } else {
      band = fontSize * (TRACE_BASE - TRACE_TOP) / TRACE_FONT_SIZE;
    }
    return { base: wordBaselineY(font, fontSize, anchorY), band: band, fontPx: fontSize };
  }

  const FIT_CLIP_TOL = 6;   // units of overflow below which fitIfClipped leaves the box alone
  /* One name drawn on its own (the preview above the buttons and the PNG) grows
     its box to the ink when a script face overflows the fixed 200 units. */
  function fitToOwnInk(opts, word) {
    return Object.assign({ fitInk: word, fitTop: true, fitIfClipped: true }, opts);
  }
  function wordOutlineGeom(word, opts) {
    const o = opts || {};
    const font = o.font || FONT;
    const chars = typedLetters(word);
    const spacing = WORD_OUTLINE_FS * ((o.spacing != null ? o.spacing : LETTER_SPACING) + spacingBoost);
    /* Size the box from the text, not from a per-character constant.

       `chars.length * 118 + 80` reserved 118 units for every character
       whatever it was. "W" and "M" are wider than that, so the text ran
       outside the viewBox and an SVG root clips by default: "WMWMWM" spanned
       -43 to 831 in a 788-unit box on block-letters, losing 43 units off both
       ends. The same constant over-reserved in the other direction -- a fifth
       of the sheet width was padding on "Christopher". Audit 2026-09-17,
       R-006.

       Measuring the INK rather than the advance matters here: a tail like "Q"
       and an italic skew both put ink outside the advance, which is exactly
       the case a width estimate cannot see. */
    const GMW = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    const im = GMW ? GMW.ink(String(word), font, WORD_OUTLINE_FS, FONT_WEIGHT) : null;
    const track = Math.max(0, chars.length - 1) * spacing;
    /* `model` is the ink the word actually occupies; `w` is the box drawn
       around it. They were one number, and that is RF-015: the box was the
       word, so the ROW was the word, so a short name made a near-square row
       and six of them were taller than the paper. The composer below places
       models inside a box the PAGE decides, which is why the two are
       separate now. */
    const inkLeft = im ? Math.min(0, im.left) : 0;
    const model = im
      ? Math.ceil(Math.max(im.right, im.advance) - inkLeft + track)
      : chars.length * 118 + track;
    let w = Math.max(200, model + WORD_OUTLINE_PAD);
    // A ruled row hands its own box width in, measured from the row's place
    // on the page. It is a FLOOR, never a cap: a name wider than the line
    // still gets its full box rather than being clipped.
    if (o.rowVW) w = Math.max(w, o.rowVW);
    const hc = highContrastOn();
    /* o.strokeWidth arrives quoted in outlineSVG()'s units (font-size 210) --
       it comes from CFG.strokeWidth or a nameStyles entry, the same field the
       single-letter surface reads. This surface draws at font-size 150, so the
       number has to be converted or the same style renders a stroke 40% fatter
       relative to the type on a name than on a letter. */
    /* A physical ruling puts the row in a viewBox about twice as large as the
       one the weights were chosen in (o.ruleK), so the outline is carried in
       millimetres like the ruling's own lines: a hollow letter whose outline
       halves with the scale is thinner than the rule behind it. */
    const wordStroke = (o.strokeWidth != null ? o.strokeWidth * WORD_OUTLINE_FS / OUTLINE_SVG_FONT : 3) * (o.ruleK || 1);
    /* A ruled row is taller than an unruled one only where the ruling itself
       reaches below the baseline -- German Lineatur carries a fourth line for
       the Unterlange that a three-line rule does not, which is the same reason
       traceRowHeight() exists on the trace surface. Without this the line is
       drawn outside the viewBox and an SVG root clips by default. */
    const gRul = o.guides ? wordRulingGeom(font, WORD_OUTLINE_FS, WORD_OUTLINE_ANCHOR_Y) : null;
    // A physical ruling hands its stroke scale through (layoutPracticeRow).
    if (gRul && o.ruleK) gRul.strokeK = o.ruleK;
    let h = WORD_OUTLINE_H;
    if (gRul) {
      const r = ruling();
      h = Math.max(h, Math.ceil(gRul.base + (r.extra || 0) * gRul.band + 10));
    }
    /* o.fitInk: grow the box until the lowest ink is inside it. A script
       descender hangs well below the baseline -- Playwrite's g, j, p, q, y
       and f reach past the ruling -- and an SVG root clips, so the letter
       pair on the cursive alphabet's single-letter print and every tile of
       its A-Z grid lost its tails (seen on the rendered PDF, 2026-09-25).
       Opt-in, used only by glyphPairOutline(): the ruled practice rows size
       their box from the page (layoutPracticeRow) and are left alone. */
    /* The depth is measured on o.fitInk -- the whole set's lowercase, not
       this word -- so every tile of a grid reserves the same room and the
       ruling lines up across a row. Measured per pair, a "G g" tile came out
       taller than "H h" beside it and printed its lines lower. */
    const fit = o.fitInk && GMW ? GMW.ink(String(o.fitInk), font, WORD_OUTLINE_FS, FONT_WEIGHT) : null;
    /* o.fitTop: the same, upward, so the box starts above y = 0 (y0 < 0).
       Playwrite ID stands 1.43em above its baseline: its S, U, T, l and h,
       and the top rule drawn at that height, sit above the box's top edge.
       Unfitted, the row letterboxed and the overflow happened to land in the
       spare room; fitted below, the row fills its band and the tops were cut
       off the page, the T's crossbar entirely. Only the routed sheets ask for
       it (nameRow), and a face whose ink already starts inside the box (US
       Trad) gets y0 = 0 and an unchanged row. */
    let y0 = 0;
    if (fit && fit.exact && im) {
      const base = gRul ? gRul.base
        : (im.emAscent != null ? WORD_OUTLINE_ANCHOR_Y + (im.emAscent - im.emDescent) / 2 : null);
      if (base != null) {
        const needBottom = base + Math.max(im.bottom, fit.bottom) + wordStroke;
        /* o.fitIfClipped: grow only when the INK really overflows the box the row
           will have, by more than FIT_CLIP_TOL units. Neither the 8-unit safety
           margin below nor a ruling line drawn outside the box is a reason to
           resize a face that fits: Quicksand's descenders end within 1-4 units of
           200 (stroke width and rounding, nothing visible is cut) and the margin
           alone would shrink every print name page's letters by about 5%. A cut
           script glyph is 13-78 units over. "The box the row will have" matters on
           a physical ruling (the French Seyes row): the page hands it a box far
           taller than 200 (o.rowVH), centred on the drawing, so ink that is past
           200 is still inside it and nothing is cut. */
        const boxH = o.rowVH ? Math.max(h, o.rowVH) : h;
        const boxTop = -(boxH - h) / 2, boxBottom = boxTop + boxH;
        if (!o.fitIfClipped || needBottom > boxBottom + FIT_CLIP_TOL) h = Math.max(h, Math.ceil(needBottom + 8));
        if (o.fitTop) {
          const inkTop = base + Math.min(im.top, fit.top) - wordStroke - 8;
          const ruleTop = gRul ? gRul.base - gRul.band * Math.max.apply(null, ruling().lines.map((l) => l.at)) - 4 : 0;
          const needTop = base + Math.min(im.top, fit.top) - wordStroke;   // ink only, not the ruling
          if (!o.fitIfClipped || needTop < boxTop - FIT_CLIP_TOL) y0 = Math.min(0, Math.floor(Math.min(inkTop, ruleTop)));
        }
      }
    }
    /* A physical ruling asks for a taller box than the drawing (o.rowVH, the
       row's own height at the standard's scale). The drawing stays where it
       was relative to itself and is centred in that box, so the ruled row
       sits in the middle of the row the page gave it. Absent, vy and vh are
       y0 and h - y0, which is what the viewBox has always been. */
    const contentH = h - y0;
    const vh = o.rowVH ? Math.max(contentH, o.rowVH) : contentH;
    const vy = y0 - (vh - contentH) / 2;
    return {
      w: w, h: h, y0: y0, vy: vy, vh: vh, model: model, inkLeft: inkLeft,
      fontSize: WORD_OUTLINE_FS, font: font, spacing: spacing,
      anchorY: WORD_OUTLINE_ANCHOR_Y, guides: gRul,
      fill: o.solid ? (o.fill || INK) : "#ffffff",
      /* The name-tracing family draws its rows here rather than through
         levelSpec, so high contrast has to be applied again: its trace outline
         is #8b93a7 at width 3, which is exactly the light grey a copier
         dithers away. Only the hollow rows change -- a solid model row is
         already INK. */
      stroke: o.solid ? (o.strokeColor || "none") : (hc ? CONTRAST_INK : (o.strokeColor || WORD_TRACE_STROKE)),
      strokeWidth: o.solid
        ? (o.strokeColor ? (o.strokeWidth != null ? wordStroke : 4) : 0)
        : (hc ? contrastStroke(WORD_OUTLINE_FS, wordStroke) : wordStroke)
    };
  }

  /* ---------------------------------------------------------------
     Practice style -- one row composition primitive
     ---------------------------------------------------------------
     A practice style is how the MODEL and the INDEPENDENT WRITING SPACE are
     arranged across one ruled handwriting row. It is not a property of short
     names: a row is composed the same way whether it carries a letter, a
     short word or a name, and the same composer runs for the preview, the
     print surface, the PNG and the PDF so those four cannot disagree.

     Everything here is in the row SVG's own units, so it is independent of
     paper size, locale and page markup. The caller supplies the box width the
     PAGE decided (see practiceRowVW); this function never reads the DOM and
     never asks how many characters the word has -- "WWW" and "iii" are three
     characters and two different lines, which is why every decision below is
     made from measured ink.  */
  const PRACTICE_STYLES = ["repeat", "trace_write", "trace_write_check", "write_check"];
  const PRACTICE_DEFAULT = "repeat";
  let practiceStyle = PRACTICE_DEFAULT;

  // The writing margin every mode starts from, so a model and the blank line
  // beside it begin at the same x on every row of the sheet.
  function practiceMargin() { return WORD_OUTLINE_PAD / 2; }
  // Minimum air between two models, in type units rather than pixels so it
  // holds at any paper size.
  function practiceGap(fontSize) { return Math.max(1, fontSize * 0.55); }

  /* Returns the x of each model's INK, left to right. An empty practice area
     is simply ruled row with nothing on it -- never an underscore glyph, and
     never a partial copy of the word. */
  function practiceCompose(style, boxW, modelW, fontSize) {
    if (!(modelW > 0) || !(boxW > 0)) return [];
    const pad = practiceMargin();
    const gap = practiceGap(fontSize);
    const start = pad;
    const end = Math.max(pad, boxW - pad - modelW);
    const usable = Math.max(0, boxW - 2 * pad);
    if (style === "trace_write") return [start];
    if (style === "write_check") return [end];
    if (style === "trace_write_check") {
      // Two models need room for a practice area between them that is worth
      // writing in; otherwise the row honestly carries one.
      return usable >= 2 * modelW + gap * 2 ? [start, end] : [start];
    }
    /* repeat: whole copies only. The count comes from the measured model
       width, so a copy is never clipped and never half-drawn; the remainder
       is then spread between them rather than left as a gutter on the right. */
    const n = Math.max(1, Math.floor((usable + gap) / (modelW + gap)));
    if (n <= 1) return [start];
    const step = (usable - modelW) / (n - 1);
    const xs = [];
    for (let i = 0; i < n; i++) xs.push(start + step * i);
    return xs;
  }

  /* Whether the four styles produce different rows AT ALL on this input.
     This is what decides if the control is shown: a selector that is
     visibly inert is this engine's own documented defect. Computed by
     composing all four and comparing, not by a width heuristic. */
  function practiceStylesDiffer(boxW, modelW, fontSize) {
    const key = (st) => practiceCompose(st, boxW, modelW, fontSize)
      .map((x) => Math.round(x)).join(",");
    const first = key(PRACTICE_STYLES[0]);
    return PRACTICE_STYLES.some((st) => key(st) !== first);
  }

  /* The row's box, read from the PAGE. This is RF-015's fix in one function:
     the viewBox is given the row's own aspect, so the ruled line is the same
     line whatever is written on it, and the sheet's height stops depending on
     the name. The row's height is set in CSS -- a flex share of the fitted
     page on a sheet, a fixed band in the preview -- so this measurement is
     never circular. A name wider than the line still widens the box, because
     the floor in wordOutlineGeom is a floor: clipping a child's name is worse
     than a slightly short page. */
  function practiceRowVW(row, vbH) {
    const r = row.getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0)) return 0;
    return Math.max(1, Math.round(r.width * vbH / r.height));
  }

  function layoutPracticeRow(row) {
    const d = row.__ptPractice;
    if (!d) return;
    const old = row.querySelector(":scope > svg.pt-word-outline");
    if (!old) return;
    const g = wordOutlineGeom(d.word, d.opts);
    /* A physical ruling (Seyes) measures the row in millimetres instead of
       fitting the band to it: see physicalRowBox. The box it returns already
       holds the whole drawing, so g.w is a floor on its width and g.h - g.y0
       on its height. */
    const phys = g.guides
      ? physicalRowBox(row, row.getBoundingClientRect(), g.guides.band, g.w, g.h - g.y0)
      : null;
    const vw = phys ? phys.vw : practiceRowVW(row, g.h - g.y0);
    if (!vw) return;
    const o = Object.assign({}, d.opts, { rowVW: vw });
    if (phys) { o.rowVH = phys.vh; o.ruleK = phys.rule.strokeK; }
    if (!d.opts.blank) o.practice = practiceStyle;
    row.replaceChild(wordOutlineSVG(d.word, o), old);
  }

  /* Run wherever the row has just been given its box: after the sheet is
     built, and again inside the PDF and print states, where the surface is
     laid out at the chosen paper's width rather than the screen's. A sheet
     measured on screen and rasterised at Legal is the "preview is not the
     PDF" failure this engine has already recorded once. */
  function layoutPracticeRows(root) {
    if (!root || !root.querySelectorAll) return;
    $$(".pt-name-row", root).forEach(layoutPracticeRow);
    $$(".pt-practice-fit", root).forEach(fitPracticeSheet);
    // The generator's trace rows are laid out only for a physical ruling; a
    // proportional one is fitted by the CSS letterbox, as it always was.
    if (physicalBandMm()) $$(".pt-gen-row", root).forEach(layoutGenRow);
  }

  /* A glyph practice sheet is ONE page, and its type takes its size from the
     page rather than the page taking its length from the type.

     The sheet used to be a flowed column of 26 rows at a fixed 1.6rem. A
     script face's line box is 50-73px at that size, so the column was
     1,300-1,900px against a 960px page and the PDF cut it into two or three,
     while every one of these pages says "an A-Z page". The rows are now two
     columns of 13 (A-M, N-Z) whose tracks are an equal share of the fitted
     page, and this scales the type until the tallest row's content fits its
     track. Measured, not estimated: the page's own title, name/date line and
     credit claim their natural height in the flex column, and what is left is
     whatever the paper and margins leave, so nothing here knows a paper size.
     Run inside the state being measured -- the surface is display:none outside
     it and every rect reads zero, in which case this leaves the sheet alone. */
  const PRACTICE_FIT_MIN_K = 0.5;     // below half size the sheet stops being a model to copy
  function fitPracticeSheet(sheet) {
    sheet.style.removeProperty("--pt-practice-k");
    const rows = Array.from(sheet.querySelectorAll(".cursive-print-row"));
    let k = 1;
    for (let pass = 0; pass < 4; pass++) {
      let worst = 0;
      rows.forEach((row) => {
        const room = row.getBoundingClientRect().height;
        if (!(room > 0)) return;
        const cs = getComputedStyle(row);
        const chrome = (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
        let need = 0;
        Array.from(row.children).forEach((c) => { need = Math.max(need, c.getBoundingClientRect().height); });
        worst = Math.max(worst, (need + chrome) / room);
      });
      if (worst <= 1.001) break;
      k = Math.max(PRACTICE_FIT_MIN_K, k / worst * 0.99);
      sheet.style.setProperty("--pt-practice-k", k.toFixed(4));
      if (k <= PRACTICE_FIT_MIN_K) break;
    }
  }

  /* A trace row on the generator sheet, for a physical ruling.

     traceWordSVG() draws in a viewBox sized from the word and lets the CSS box
     letterbox it, which is why the band was whatever the row's height made it.
     Here the row's box is read and the drawing is rebuilt in a viewBox that
     holds that box at the standard's scale (physicalRowBox). The pristine
     viewBox is put back before measuring, because on a row whose height is
     `auto` (the on-screen preview) the box depends on the viewBox, and a layout
     that read its own previous answer would not be the same layout twice. */
  function layoutGenRow(row) {
    // The spelling sheet carries its own fold line in a viewBox it widened.
    if (row.classList.contains("pt-sp-row")) return;
    const old = row.querySelector(":scope > svg.pt-trace-svg");
    const d = old && old.__ptTrace;
    if (!d) return;
    old.setAttribute("viewBox", d.vb0);
    const phys = physicalRowBox(row, old.getBoundingClientRect(), traceBand(), d.w, d.h);
    if (!phys) return;
    row.replaceChild(traceWordSVG(d.word, d.level, Object.assign({}, d.opts, { phys: phys })), old);
  }

  /* The miniature is the same composition the sheet will use, drawn small --
     an illustration of the real thing, not a decoration. It uses a fixed
     one-letter sample rather than the typed name on purpose: the four
     pictures exist to show how the four styles differ, and a name that fills
     the line makes all four identical, which would teach the opposite of the
     truth. The words are the explanation; this is the second cue. */
  const PRACTICE_MINI = { w: 420, h: 100, model: 48, sample: "A" };
  function practiceMiniature(style) {
    const M = PRACTICE_MINI, pad = 14;
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 " + M.w + " " + M.h);
    svg.setAttribute("class", "pt-practice-mini");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    [[0.22, true], [0.55, false], [0.88, true]].forEach((row) => {
      const y = M.h * row[0], solid = row[1];
      const l = document.createElementNS(SVGNS, "line");
      l.setAttribute("x1", String(pad));
      l.setAttribute("x2", String(M.w - pad));
      l.setAttribute("y1", String(y));
      l.setAttribute("y2", String(y));
      l.setAttribute("stroke", "currentColor");
      l.setAttribute("stroke-width", solid ? "3" : "2");
      l.setAttribute("opacity", solid ? "0.5" : "0.3");
      if (!solid) l.setAttribute("stroke-dasharray", "8 9");
      svg.appendChild(l);
    });
    practiceCompose(style, M.w, M.model, M.model * 1.5).forEach((x) => {
      const t = document.createElementNS(SVGNS, "text");
      t.setAttribute("x", String(x));
      t.setAttribute("y", String(M.h * 0.88));
      t.setAttribute("font-size", String(M.h * 0.66));
      t.setAttribute("font-weight", "700");
      t.setAttribute("fill", "currentColor");
      t.textContent = M.sample;
      svg.appendChild(t);
    });
    return svg;
  }

  /* One control, mounted by the engine rather than authored into 20 pages in
     7 languages. Same reason the print-size control is built here: the markup
     is identical everywhere, and a runtime mount keeps a UI control out of
     the parity, locale-translation and em-dash gates. It names what the
     LEARNER does, never what the renderer does. */
  function mountPracticeControl() {
    /* Anchored on the name INPUT, not on the rows select: only 7 of the 20
       ruled pages declare `#pt-name-rows`, so anchoring there mounted the
       control on a third of them and left the rest with a default they could
       not change. Every page with a name sheet has the input. */
    if (!RULED_ROWS || !el.nameInput || $("#pt-practice-style")) return;
    const field = document.createElement("div");
    field.className = "pt-practice-field";
    field.id = "pt-practice-style";
    field.hidden = true;                     // syncPracticeControl() decides
    const lab = document.createElement("p");
    lab.className = "pt-practice-label";
    lab.textContent = T.practice.label;
    field.appendChild(lab);
    const group = document.createElement("div");
    group.className = "pt-choice-row pt-practice-row";
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", T.practice.label);
    PRACTICE_STYLES.forEach((key) => {
      const copy = (T.practice && T.practice[key]) || { label: key, hint: "" };
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-choice pt-practice-choice";
      const on = key === practiceStyle;
      b.classList.toggle("is-active", on);
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", on ? "true" : "false");
      const name = document.createElement("span");
      name.className = "pt-practice-name";
      name.textContent = copy.label;
      b.appendChild(name);
      b.appendChild(practiceMiniature(key));
      const small = document.createElement("small");
      small.textContent = copy.hint;
      b.appendChild(small);
      b.addEventListener("click", () => {
        practiceStyle = key;
        $$(".pt-practice-choice", group).forEach((o) => {
          const isOn = o === b;
          o.classList.toggle("is-active", isOn);
          o.setAttribute("aria-checked", isOn ? "true" : "false");
        });
        // A control with no visible consequence is indistinguishable from a
        // control that does nothing, so this repaints both previews.
        renderNamePreview();
        paintPaperPreview();
      });
      group.appendChild(b);
    });
    field.appendChild(group);
    const anchor = el.nameRows || el.nameInput;
    const host = anchor.closest(".pt-field, .pt-opt, .pt-name-rows-field, .pt-name-field")
      || anchor.parentElement;
    host.insertAdjacentElement("afterend", field);
  }

  /* Progressive disclosure. The selector is shown only where the four styles
     actually produce different rows, decided from the composed geometry of a
     real row rather than from a letter count. */
  function syncPracticeControl() {
    const field = $("#pt-practice-style");
    if (field) field.hidden = !practiceControlMeaningful();
  }

  // Does THIS page's current name produce four different rows? Measured on a
  // real row, so it answers for the paper and the face in use.
  function practiceControlMeaningful() {
    const probe = $(".pt-name-row", el.namePreview) || $(".pt-name-row", el.printRoot);
    if (!probe || !probe.__ptPractice) return false;
    const d = probe.__ptPractice;
    const g = wordOutlineGeom(d.word, d.opts);
    const vw = practiceRowVW(probe, g.h - g.y0);
    if (!vw) return false;
    /* Asked of the SHEET, not of the preview card. The two are real rows built
       by the same code, but they are not the same width -- a preview card is
       810px on a laptop and 330px on a phone while the paper is 720px either
       way -- and the question here is whether the setting changes the
       WORKSHEET. Deciding it from the card would hide the control on a phone
       for a name whose sheet does change, and show it on a laptop for one
       whose sheet does not. The row's height is the same band in both, so the
       print width is all that has to be carried across. */
    // A physical ruling knows the sheet's line in millimetres, so the width
    // the sheet's row holds is the printable line at the standard's scale.
    const rule = g.guides ? physicalRule(g.guides.band) : null;
    if (rule) return practiceStylesDiffer(Math.max(printableWidthMm() * rule.upm, g.w), g.model, g.fontSize);
    const r = probe.getBoundingClientRect();
    const full = paperFull();
    const marginIn = parseFloat(MARGINS[printPrefs.margin] || MARGINS.normal) || 0.5;
    const printW = Math.max(1, (full.w - 2 * marginIn) * 96);
    const sheetVW = r.width > 0 ? vw * (printW / r.width) : vw;
    return practiceStylesDiffer(Math.max(sheetVW, g.w), g.model, g.fontSize);
  }

  // preserves the original behaviour for pages without a designer.
  function wordOutlineSVG(word, opts) {
    const o = opts || {};
    /* Geometry and paint both come from wordOutlineGeom, so this preview and
       the PNG export of the same word cannot disagree about either. */
    const g = wordOutlineGeom(word, o);
    const w = g.w, fontSize = g.fontSize, spacing = g.spacing;
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 " + g.vy + " " + w + " " + g.vh);
    svg.setAttribute("class", "pt-word-outline");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", word);
    /* Guides go down FIRST so the letters read over them, the same order
       addRuling already relies on for its shaded Mittelband. */
    if (g.guides) addRuling(svg, w, g.guides);
    /* A blank practice row wants the ruling and no word, at the same width as
       the rows above it -- so it is this function with the text left off,
       never a bare <div> that would carry a different rule. */
    if (o.blank) {
      svg.setAttribute("aria-hidden", "true");
      svg.removeAttribute("role");
      svg.removeAttribute("aria-label");
      return svg;
    }
    /* One model, centred, is the composition every surface but a ruled
       practice row uses, and it is left exactly as it was. A ruled row asks
       for a composition instead and gets one <text> per model, all sharing
       this baseline, this font size and this stroke -- the second model in
       "trace, write, check" is a reference point, so it has to be the same
       drawing as the first, not a smaller echo of it. */
    const xs = o.practice
      ? practiceCompose(o.practice, w, g.model, fontSize)
      : null;
    /* A cursive row with a writing route draws the ROUTE, not the letter: see
       cursiveRouteFor(). The route is in em units from the text origin on the
       baseline, so it is placed exactly where the <text> below would have put
       its glyphs -- centred on the advance, or with its ink starting at x. */
    const route = o.route ? cursiveRouteFor(word) : null;
    const routeBase = route ? wordBaselineY(g.font, fontSize, g.anchorY) : 0;
    const model = (x) => {
      if (route) {
        const ox = x == null ? w / 2 - route.advance * fontSize / 2 : x - g.inkLeft;
        drawCursiveRoute(svg, route, ox, routeBase, fontSize, o.route);
        return;
      }
      const text = document.createElementNS(SVGNS, "text");
      if (x == null) {
        text.setAttribute("x", String(w / 2));
        text.setAttribute("text-anchor", "middle");
      } else {
        // Place the INK at x: a tail or an italic overhang puts ink left of
        // the advance origin, and g.inkLeft is how far.
        text.setAttribute("x", String(x - g.inkLeft));
        text.setAttribute("text-anchor", "start");
      }
      text.setAttribute("y", String(g.anchorY));
      text.setAttribute("dominant-baseline", "central");
      text.setAttribute("font-family", g.font);
      text.setAttribute("font-weight", String(FONT_WEIGHT));
      text.setAttribute("font-size", String(fontSize));
      text.setAttribute("fill", g.fill);
      text.setAttribute("stroke", g.stroke);
      text.setAttribute("stroke-width", String(g.strokeWidth));
      text.setAttribute("stroke-linejoin", "round");
      text.setAttribute("paint-order", "stroke");
      if (spacing) {
        text.setAttribute("letter-spacing", String(spacing));
        // Nudge the anchor left by half a letter-gap so the trailing space SVG
        // adds after the final glyph doesn't push the centered word off-center.
        // A start-anchored model has that space on its right, where it is the
        // gap rather than an offset, so it takes no nudge.
        if (x == null) text.setAttribute("dx", String(-spacing / 2));
      }
      const wskew = skewTransform(o.skew, 112);
      if (wskew) text.setAttribute("transform", wskew);
      text.textContent = word;
      svg.appendChild(text);
      /* wordCellCentres puts the advance box's left edge at
         totalW / 2 - advance / 2, so a box of 2x + model centres it on this
         model. Derived rather than guessed so the stroke arrows land on the
         letters of EVERY copy, not just the first. */
      if (o.overlay) {
        addWordStrokeOverlay(svg, word, fontSize, spacing, 112, "central",
          x == null ? w : 2 * (x - g.inkLeft) + g.model);
      }
    };
    if (xs) xs.forEach(model); else model(null);
    return svg;
  }

  // The big figure for the detail panel: outline SVG, a script-glyph pair, or
  // (RENDER === "dots") a single-character numbered dot-to-dot.
  /* The on-screen preview as a sheet of the paper that was chosen.

     Print settings used to change the @page rule and nothing a visitor could
     see: the preview card rendered the same 518x622 figure whether you picked
     US Letter portrait or Legal landscape, so the only way to find out what
     the settings did was to print. Measured before the change — the preview
     was byte-identical at 518x622 before and after switching to Legal /
     Landscape / Narrow.

     Now the card IS the page: it takes the chosen paper's aspect ratio, its
     margin, and the ink-saver setting, and the letter fills it the way it will
     fill the sheet. Landscape is short and wide on screen because it is short
     and wide on paper. The caption underneath names the same settings in
     words, composed only from strings the print-settings panel already ships
     translated — nothing new was authored for it. */
  let paperPreviewNode = null;
  function paperCaption() {
    // "auto" is no longer selectable and a saved one migrates to a real paper,
    // so the fallback names a real sheet rather than a mode that is gone.
    const paperLabel = { letter: PO.letter, a4: PO.a4, legal: PO.legal }[printPrefs.paper] || PO.letter;
    const parts = [
      paperLabel,
      printPrefs.orient === "landscape" ? PO.landscape : PO.portrait,
      printPrefs.margin === "narrow" ? PO.narrow : PO.normal
    ];
    if (printPrefs.ink === "saver") parts.push(PO.inkSaver);
    // English-only like the control itself; printPrefs.buildPanel resets a
    // stored "contrast" on any other locale, so this can never be the one
    // English word in a translated caption.
    if (printPrefs.ink === "contrast") parts.push("High contrast");
    return parts.join(" · ");
  }
  /* The name puzzle's preview head is authored in the page ("A4 · cut-ready"),
     so it named a paper the PDF was not written on. Only a leading single paper
     name is swapped for the live one; the rest of the line is the page's own,
     and a line naming two papers ("A4 o carta") is left as written. */
  function syncPuzzlePreviewMeta() {
    if (!el.puzzlePreview || !PP || !PP.paperLabel) return;
    const card = el.puzzlePreview.closest(".pt-studio-preview");
    const meta = card && card.querySelector(".pt-preview-meta");
    if (!meta) return;
    // Read the authored line once: the names written back are localized
    // ("Lettre US"), so the rewritten line cannot be matched again.
    if (meta.dataset.paperRest === undefined) {
      const m = meta.textContent.match(/^\s*(?:US Letter|A4|Legal)( ·[\s\S]*)$/);
      meta.dataset.paperRest = m ? m[1].replace(/\s+$/, "") : "";
    }
    if (meta.dataset.paperRest) meta.textContent = PP.paperLabel() + meta.dataset.paperRest;
  }
  function paintPaperPreview() {
    // The designer's own "paper" strip is repainted from here too, so one
    // panel change updates every surface that names the paper.
    if (typeof syncDesignPreviewMeta === "function") syncDesignPreviewMeta();
    syncPuzzlePreviewMeta();
    // So is the letter-set block: its counts, heights and icons are the paper's.
    updateBatch();
    paintPreviewInk();
    /* The designed sheet takes the paper's aspect (sheetGeom), so a paper or
       orientation change re-lays it out — and a preview that did not repaint
       would be a control with no visible consequence, which is the exact
       report this whole panel was rebuilt for. */
    if (el.designPreview && typeof renderDesignPreview === "function") renderDesignPreview();
    if (el.bannerMeta && typeof syncBannerMeta === "function") syncBannerMeta();
    // No isConnected guard: paperPreview() paints once while the holder is
    // still detached (selectChar appends it afterwards), and an isConnected
    // check there silently skipped that first paint — the sheet took the
    // default aspect and the caption rendered EMPTY. A stale node cannot be
    // painted anyway, because paperPreviewNode is reassigned on every
    // selectChar. Caught by driving a browser; nothing else could see it.
    const node = paperPreviewNode;
    if (!node) return;
    const full = paperFull();
    const sheet = $(".pt-paper-sheet", node);
    // One custom property carries both the shape and the on-screen size: the
    // sheet is capped by HEIGHT, so a landscape page spreads across the panel
    // instead of being held to a portrait page's width.
    if (sheet) {
      sheet.style.setProperty("--pt-paper-aspect", (full.w / full.h).toFixed(4));
      // The preview's glyph scale comes from the SAME constant the print uses
      // (see .pt-paper-inner .pt-glyph-figure in style.css). Publishing it
      // rather than repeating 0.34 in CSS is what keeps a cursive preview and
      // a cursive printout the same shape.
      sheet.style.setProperty("--pt-glyph-ratio", String(GLYPH_RATIO));
    }
    node.classList.toggle("is-ink-saver", printPrefs.ink === "saver");
    node.classList.toggle("is-high-contrast", printPrefs.ink === "contrast");
    node.classList.toggle("is-narrow", printPrefs.margin === "narrow");
    const cap = $(".pt-paper-caption", node);
    if (cap) cap.textContent = paperCaption();
  }

  /* Ink saver used to change the PDF and nothing on screen: its rules were
     scoped to body.is-printing and body.pt-pdf-rendering, so a visitor could
     not see that the setting worked. Measured on coloring-page-maker: the PDF
     went from a darkest pixel of luminance 28 to 90 while the preview stayed
     at stroke #1a1a2e, 5px, unchanged. The setting works and is invisible,
     which is the same class of defect the panel was rebuilt for on 2026-09-13
     when paper, orientation and margin were wired to the preview and this one
     was left behind. Audit 2026-09-17, R-014.

     The paper thumbnail above already carries these classes; this puts them on
     the big previews too. 0.72 is the print path's own number, not a new one,
     so what the screen dims by is what the page dims by. */
  function paintPreviewInk() {
    const saver = printPrefs.ink === "saver";
    const contrast = printPrefs.ink === "contrast";
    [el.designPreview, el.genPreview, el.namePreview, el.puzzlePreview].forEach((n) => {
      if (!n) return;
      n.classList.toggle("is-ink-saver", saver);
      n.classList.toggle("is-high-contrast", contrast);
    });
  }
  function paperPreview(ch) {
    const holder = document.createElement("div");
    holder.className = "pt-paper";
    const sheet = document.createElement("div");
    sheet.className = "pt-paper-sheet";
    // The figure sits in its own absolutely-positioned box, not directly in
    // the sheet. Percentage heights need a DEFINITE containing height and an
    // aspect-ratio box does not give one, so a figure placed straight into
    // the sheet fell back to its intrinsic aspect at full width and made the
    // sheet 893px tall where the ratio called for 461. Same trap as the print
    // surface, second instance in one change.
    const inner = document.createElement("div");
    inner.className = "pt-paper-inner";
    inner.appendChild(figureNode(ch));
    sheet.appendChild(inner);
    holder.appendChild(sheet);
    const caption = document.createElement("p");
    caption.className = "pt-paper-caption";
    holder.appendChild(caption);
    paperPreviewNode = holder;
    paintPaperPreview();
    return holder;
  }

  function figureNode(ch) {
    if (RENDER === "glyph") {
      /* Same guides as the printed sheet: a preview that drops them is the
         defect the Print settings panel already taught this file. */
      if (TRACEABLE) return glyphPairOutline(ch, { guides: RULED_ROWS });
      const p = document.createElement("p");
      p.className = "pt-glyph-figure";
      const u = renderGlyph(ch.toLocaleUpperCase(CASE_LOCALE));
      const l = renderGlyph(ch.toLocaleLowerCase(CASE_LOCALE));
      p.textContent = /[0-9]/.test(ch) ? u : (u + " " + l);
      return p;
    }
    if (RENDER === "dots") return singleDotSVG(ch);
    return outlineSVG(ch, { overlay: strokeOverlayOn() });
  }

  /* ---------------------------------------------------------------
     Stroke-direction overlay ("Show stroke direction" toggle)
     ---------------------------------------------------------------
     Occupational-therapy guidance: tracing without a numbered start-dot and
     a direction arrow can teach poor motor plans. window.UTG_STROKE_DIRECTION_DATA
     (js/printables/strokeDirectionData.js) hand-authors, per letter, a
     numbered start-dot + 1-4 short arrow strokes in the SAME 200x240 /
     font-size-210 / x=100,y=128 / dominant-baseline:central coordinate
     space that outlineSVG() already draws letters in — so for a single
     letter (outlineSVG) the overlay drops straight on top with no math.
     For a whole traced word/name (wordOutlineSVG, traceWordSVG) the word is
     still rendered as ONE unbroken <text> node exactly as before — visual
     output is byte-for-byte unchanged when the toggle is off — and the
     overlay is added as a separate layer whose per-letter groups are placed
     using Canvas-measured advance widths (the same "measure with a hidden
     canvas" technique already used elsewhere in this file, e.g. wordPNG).
     Off by default; gated entirely on the optional #pt-stroke-toggle mount,
     so pages that don't add it are completely unaffected. The word and
     single-letter PNG exports carry the overlay too (strokeOverlayImage).
     --------------------------------------------------------------- */

  const STROKE_COLOR = "#2451c9";     // legible on white, distinct from the ink-black glyph
  const STROKE_BASELINE_UNIT_Y = 200; // where the type baseline falls inside outlineSVG's own
                                       // 200x240 / font-size-210 / central-baseline box
  let strokeOverlayUid = 0;
  let strokeMeasureCtx = null;

  function strokeOverlayOn() { return !!(el.strokeToggle && el.strokeToggle.checked && !el.strokeToggle.disabled); }

  function strokeDataFor(ch) {
    const table = window.UTG_STROKE_DIRECTION_DATA;
    return (table && table[ch]) ? table[ch] : null;
  }

  /* Whether the overlay can draw `ch`: it has its own route, or it is a
     routed base letter under marks this engine can place (é, ñ, ü). */
  function hasStrokes(ch) {
    if (strokeDataFor(ch)) return true;
    const parts = Array.from(ch.normalize("NFD"));
    return parts.length > 1 && !!strokeDataFor(parts[0]) && canPlaceMarks(parts.slice(1));
  }

  // Fitted paths for the overlay: the letter's own route, or base plus marks.
  function overlayStrokesFor(ch, fontPx, cx, baselineY) {
    if (strokeDataFor(ch)) return fittedStrokesFor(ch, fontPx, cx, baselineY, "advance");
    return hasStrokes(ch) ? decomposedStrokesFor(ch, fontPx, cx, baselineY) : null;
  }

  /* Where one character's INK sits, in whatever space the caller is drawing
     in. `anchor` says what `cx` means, and the two callers mean different
     things by it: a single tile centres the letter's own ink on cx, while a
     word overlay places each letter by its ADVANCE centre because that is
     where the one unbroken <text> node actually put it.

     Returns null when the face has not loaded or the browser has no ink
     metrics, and every caller falls back to what it drew before. */
  function glyphInkBox(ch, fontPx, cx, baselineY, anchor) {
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    if (!GM) return null;
    const i = GM.ink(ch, FONT, fontPx, 700);
    if (!i || !i.exact || !(i.width > 0)) return null;
    const originX = anchor === "ink" ? cx - (i.left + i.right) / 2 : cx - i.advance / 2;
    return {
      x: originX + i.left, y: baselineY + i.top,
      w: i.width, h: i.height
    };
  }

  /* The skeleton for `ch`, fitted onto that character's rendered ink.

     strokeDirectionData.js is authored against a generic sans, and no shipped
     face lands on its numbers, so dropping the paths on unfitted is what left
     7 of 12 start dots off the glyph (audit 2026-09-17, R-010). Fitting is
     measured: across all 52 letters against Quicksand 700, 99.3% of each
     route lands on the letter, nothing below 90%. */
  function fittedStrokesFor(ch, fontPx, cx, baselineY, anchor) {
    const data = strokeDataFor(ch);
    if (!data || !data.strokes || !data.strokes.length) return null;
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    if (!GM || !GM.fitSkeleton) return null;
    const box = glyphInkBox(ch, fontPx, cx, baselineY, anchor);
    if (!box) return null;
    const fit = GM.fitSkeleton(data.strokes, box, { inset: GM.stemWidth(FONT, fontPx, 700) / 2 });
    return fit ? fit.d : null;
  }

  /* A <text dominant-baseline="central"> is aligned on the FONT's em box, so
     its baseline sits below the anchor by half the box's imbalance. Needed to
     place anything against wordOutlineSVG's word, which still draws that way. */
  function centralBaselineY(anchorY, fontPx, font) {
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    const i = GM && GM.ink("H", font || FONT, fontPx, 700);
    if (!i || i.emAscent == null || i.emDescent == null) return null;
    return anchorY + (i.emAscent - i.emDescent) / 2;
  }

  /* The numeral badge, and the rule that keeps two of them apart.

     A badge is a disc of radius BADGE_R, so two of them are legible only
     while their centres are at least 2*BADGE_R apart. Drawn on the start
     point, they are not: measured across all 52 letters fitted to Quicksand
     700, ELEVEN pairs collide, and on A B D P R and p the two strokes start
     at exactly the same point, so badge 2 covered badge 1 completely — the
     sheet showed a "2" and no "1" at all, which teaches the wrong order
     rather than none.

     Six of those were self-inflicted. B D P R and "a" used to carry a
     lead-in segment in strokeDirectionData.js whose only job was to hold the
     two start dots apart; 2026-09-19 removed it because it drew a spur off
     the letter, and the occlusion came back with it. Moving the authored
     start point is not available either: it is the claim the overlay exists
     to make.

     So the START DOT stays exactly where the stroke starts and the NUMERAL
     moves — the split every published stroke-order chart makes. The numeral
     slides ALONG ITS OWN STROKE, which is the one direction that cannot put
     it off the letter (the route is on the glyph by construction: 99.4% of
     it, per js/printables/strokeRoute.test.html) and which labels the stroke
     it belongs to rather than floating beside it. */
  /* @stroke-badges:begin — js/printables/strokeRoute.test.html slices this
     block out and drives the real functions, the technique
     scripts/lib/zalgo-engine.js and scripts/lib/collection-grid-engine.js
     already use. A copy of this geometry in the test would drift from the
     one that ships, and the defect it guards has now been introduced,
     removed and reintroduced here three times. Keep the markers with the
     code if it moves. */
  const BADGE_R = 8.5;
  const BADGE_GAP = 1;                 // white between two rings, so they read as two
  const BADGE_SLIDE_STEP = 0.5;
  const BADGE_SLIDE_CAP = 40;          // worst real requirement is A at 28.5 units
  const BADGE_SLIDE_FRAC = 0.35;       // ...and never more than this much of a short stroke
  /* The arrowhead has its own length (overlayMetrics().head), so the tail only
     has to carry it. On a row that already draws the route, every unit of tail
     is a unit of the child's dotted guide painted over — measured on "E",
     whose arms are ~55 units fitted, a 28-unit tail plus the badge covered 65%
     of the arm. Short tail, thin line, and the head does the talking. */
  const ARROW_TAIL = 18;
  const ARROW_TAIL_FRAC = 0.34;        // ...or this much of a short stroke, whichever is less

  /* Polylines for a fitted stroke list, in the coordinates they are drawn in.
     glyphMetrics owns path flattening; a second copy here would drift from
     it, which is the failure this file records in four other places. */
  function strokePolylines(paths) {
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    if (!GM || !GM.flattenStrokes) return null;
    const runs = paths.map((d) => GM.flattenStrokes([d], 2)[0] || []);
    return runs.some((r) => r.length < 2) ? null : runs;
  }

  function polyLength(P) {
    let n = 0;
    for (let i = 1; i < P.length; i++) n += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    return n;
  }

  // The point `s` units of arc from the start of polyline P.
  function pointAt(P, s) {
    let acc = 0;
    for (let i = 1; i < P.length; i++) {
      const seg = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
      if (acc + seg >= s) {
        const f = seg ? (s - acc) / seg : 0;
        return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f];
      }
      acc += seg;
    }
    return P[P.length - 1];
  }

  // The last `want` units of P, as an SVG path — the arrow on its own, for
  // rows that already draw the route and must not have it drawn over.
  function tailPath(P, want) {
    const total = polyLength(P);
    const from = Math.max(0, total - Math.min(want, total * ARROW_TAIL_FRAC));
    const pts = [pointAt(P, from)];
    let acc = 0;
    for (let i = 1; i < P.length; i++) {
      acc += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
      if (acc > from) pts.push(P[i]);
    }
    if (pts.length < 2) return null;
    return "M" + pts.map((q) => q[0].toFixed(2) + "," + q[1].toFixed(2)).join(" L");
  }

  /* Slide the numerals along their own strokes until no two discs overlap.
     Greedy and deterministic: repeatedly take the worst-overlapping pair and
     advance whichever of the two has moved least, so the displacement is
     shared rather than loaded onto one badge. Returns one point per stroke —
     the start point itself wherever nothing collided, which is every stroke
     on 41 of the 52 letters. */
  function badgePositions(polys, radius) {
    if (!polys || polys.length < 2) return (polys || []).map((P) => P[0]);
    const need = 2 * (radius || BADGE_R) + BADGE_GAP;
    const caps = polys.map((P) => Math.min(BADGE_SLIDE_CAP, polyLength(P) * BADGE_SLIDE_FRAC));
    const off = polys.map(() => 0);
    const at = () => off.map((s, k) => pointAt(polys[k], s));
    const worst = (pts) => {
      let ov = 0, a = -1, b = -1;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const gap = need - Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
          if (gap > ov) { ov = gap; a = i; b = j; }
        }
      }
      return { ov: ov, a: a, b: b };
    };
    let pts = at(), w = worst(pts), guard = 0;
    while (w.ov > 0 && guard++ < 400) {
      const k = off[w.a] <= off[w.b] ? w.a : w.b;
      const other = k === w.a ? w.b : w.a;
      // Whichever can still move; if neither can, stop rather than spin.
      const pick = off[k] + BADGE_SLIDE_STEP <= caps[k] ? k
        : (off[other] + BADGE_SLIDE_STEP <= caps[other] ? other : -1);
      if (pick === -1) break;
      off[pick] += BADGE_SLIDE_STEP;
      pts = at();
      w = worst(pts);
    }
    return pts;
  }

  /* @stroke-badges:end */

  /* How big each part of the guide is, as a share of the face's own stem.

     The overlay is drawn in the 200 x 240 box at font-size 210, so every number
     below is a share of that box and scales with the tile for free. What it
     must follow is the STEM, because the route is only readable while it sits
     inside the white channel between the two walls of the outline: measured on
     Quicksand 700 the stem is 26 units and the outline stroke 4, so the channel
     is 22. The first cut drew a 6-unit line at 0.9 opacity and 22-unit badges:
     the line was a band a quarter of the channel wide, and the badge was the
     whole channel, so it sat on the outline and, on a tile, the numerals and
     the line together read as a smear over the letter.

     A school stroke-order model is a thin guide down the centre of each stem,
     a small dot where the pencil goes down, and one clear arrowhead where it
     lifts. So the line is ~12% of the stem, the badge a little under a third of
     it (a disc that leaves a clear margin either side inside the channel), the
     head ~3.5 line widths long. Each is capped by the channel actually left
     after the page's own outline stroke, so a heavier outline never swallows the
     guide. Falls back to the Quicksand numbers when the face cannot be
     measured. */
  function overlayMetrics() {
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    const measured = GM && GM.stemWidth ? GM.stemWidth(FONT, OUTLINE_SVG_FONT, 700) : 0;
    const stem = measured > 8 ? measured : 26;
    const k = Math.max(0.75, Math.min(1.5, stem / 26));
    const channel = Math.max(8, stem - STROKE);
    const line = Math.min(3.0 * k, 0.2 * channel);
    const radius = Math.min(BADGE_R * k, 0.4 * channel);
    return {
      line: line,
      radius: radius,
      head: line * 3.6,               // arrowhead length
      headHalf: line * 1.55,          // half its width
      dot: line * 1.15,               // the start dot, under its badge or left behind when the badge slides
      font: radius * 1.4,
      ring: Math.max(0.8, line * 0.45)
    };
  }

  // The part of polyline P between arc distances s0 and s1, as points.
  function subPolyline(P, s0, s1) {
    const out = [pointAt(P, s0)];
    let acc = 0;
    for (let i = 1; i < P.length; i++) {
      acc += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
      if (acc > s0 && acc < s1) out.push(P[i]);
    }
    out.push(pointAt(P, s1));
    return out;
  }

  const pointsToPath = (pts) => "M" + pts.map((q) => q[0].toFixed(2) + "," + q[1].toFixed(2)).join(" L");

  /* How much of a stroke's end to give up so that its arrowhead lands clear of
     every numeral. Two things used to hide the head: on a closed stroke (O, 0,
     o, Q, 8) the end IS the start, so badge 1 sat on the arrow, and where one
     stroke begins where the last one ends (L, E, T, Z) badge 2 sat on stroke
     1's arrow. The head is the one thing a stroke needs at its end, so the
     route stops short of the numeral instead. Never more than a third of the
     stroke. */
  function endClearance(P, centres, m, others) {
    const total = polyLength(P);
    const cap = total * 0.34;
    const needBadge = m.radius + m.headHalf * 0.6 + 1.5;
    /* A stroke that ends ON another stroke (the bowl of a B back at its stem,
       the arm of an H at the far stem) puts its head on that stroke's own
       arrow or line. The head stops one head-width short instead. */
    const needLine = m.headHalf + m.line * 0.5 + 1;
    const samples = [];
    (others || []).forEach((Q) => {
      const ql = polyLength(Q);
      for (let s = 0; s <= ql; s += 1.5) samples.push(pointAt(Q, s));
    });
    let cut = 0;
    while (cut < cap) {
      const e = pointAt(P, total - cut);
      let clear = true;
      for (let k = 0; k < centres.length && clear; k++) {
        if (centres[k] && Math.hypot(e[0] - centres[k][0], e[1] - centres[k][1]) < needBadge) clear = false;
      }
      for (let k = 0; k < samples.length && clear; k++) {
        if (Math.hypot(e[0] - samples[k][0], e[1] - samples[k][1]) < needLine) clear = false;
      }
      if (clear) break;
      cut += 0.5;
    }
    return cut;
  }

  // Numbered start-dot + direction arrow for every stroke of one letter,
  // drawn directly into `parent`'s own coordinate space (the 200x240 unit
  // box, or a <g> already transformed into an equivalent local box).
  // opts.routeDrawn: the caller has ALREADY drawn these exact paths as the
  // letter the child traces, so only the arrow and the numbering are added.
  function addStrokeOverlay(parent, ch, fitted, opts) {
    const o = opts || {};
    const data = strokeDataFor(ch);
    /* Fitted paths when the caller could measure the glyph, the authored ones
       otherwise — a page serving a cached script, or a browser with no ink
       metrics, keeps exactly the rendering it had. An accented letter has no
       authored route, so it is drawn only from a fit. */
    const paths = data
      ? ((fitted && fitted.length === data.strokes.length) ? fitted : data.strokes)
      : fitted;
    if (!paths || !paths.length) return;
    const g = svgMake("g", { class: "pt-stroke-overlay", "aria-hidden": "true" }, parent);
    const m = overlayMetrics();
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;

    /* The drawn line is flattened finely (the badge logic only needs a coarse
       one). A browser with no ink metrics has neither, and draws the authored
       path with a marker exactly as it always did. */
    const polys = strokePolylines(paths);
    const fine = polys && GM ? paths.map((d, i) => (GM.flattenStrokes([d], 24)[0] || polys[i])) : null;
    /* Read the start off the polyline where there is one, so the dot and the
       badge it sits under cannot disagree by a rounding step; the regex is
       the fallback for a browser with no ink metrics, which never reaches
       badgePositions either. */
    const starts = polys ? polys.map((P) => P[0]) : paths.map((d) => {
      const mm = /M\s*([\d.\-]+)[,\s]+([\d.\-]+)/.exec(d);
      return mm ? [parseFloat(mm[1]), parseFloat(mm[2])] : null;
    });
    const badges = polys ? badgePositions(polys, m.radius) : starts;

    if (!fine) {
      const uid = "ptsd" + (++strokeOverlayUid);
      const defs = svgMake("defs", null, g);
      const markerId = "ptArrow" + uid;
      // markerUnits defaults to "strokeWidth"; pin it so the head size is fixed.
      const marker = svgMake("marker", {
        id: markerId, viewBox: "0 0 10 10", refX: 8, refY: 5, markerUnits: "userSpaceOnUse",
        markerWidth: m.head * 1.4, markerHeight: m.head * 1.4, orient: "auto"
      }, defs);
      svgMake("path", { d: "M0,0 L10,5 L0,10 Z", fill: STROKE_COLOR }, marker);
      paths.forEach((d) => {
        svgMake("path", {
          d: d, fill: "none", stroke: STROKE_COLOR, "stroke-width": m.line,
          "stroke-linecap": "round", "stroke-linejoin": "round", "marker-end": "url(#" + markerId + ")"
        }, g);
      });
    } else {
      /* Strokes first, then heads, then every dot, then every numeral, so a
         later stroke can never be painted across an earlier letter's badge. */
      const heads = [];
      fine.forEach((P, idx) => {
        const total = polyLength(P);
        // A mark shorter than its own head (the dot of an i, a j) is just its numeral.
        if (total < m.head * 1.3) return;
        const end = total - endClearance(P, badges, m, fine.filter((_, j) => j !== idx));
        if (end < m.head * 1.3) return;
        const tip = pointAt(P, end);
        const back = pointAt(P, end - m.head * 0.9);
        const dx = tip[0] - back[0], dy = tip[1] - back[1];
        const dl = Math.hypot(dx, dy) || 1;
        const ux = dx / dl, uy = dy / dl;
        const base = [tip[0] - ux * m.head, tip[1] - uy * m.head];
        const from = o.routeDrawn ? Math.max(0, end - m.head - Math.min(ARROW_TAIL, total * ARROW_TAIL_FRAC)) : 0;
        const bodyEnd = Math.max(from, end - m.head * 0.7);
        if (bodyEnd - from > 0.4) {
          svgMake("path", {
            d: pointsToPath(subPolyline(P, from, bodyEnd)), fill: "none", stroke: STROKE_COLOR,
            "stroke-width": m.line, "stroke-linecap": "round", "stroke-linejoin": "round"
          }, g);
        }
        heads.push("M" + tip[0].toFixed(2) + "," + tip[1].toFixed(2) +
          " L" + (base[0] - uy * m.headHalf).toFixed(2) + "," + (base[1] + ux * m.headHalf).toFixed(2) +
          " L" + (base[0] + uy * m.headHalf).toFixed(2) + "," + (base[1] - ux * m.headHalf).toFixed(2) + " Z");
      });
      heads.forEach((d) => svgMake("path", { d: d, fill: STROKE_COLOR, stroke: STROKE_COLOR, "stroke-width": m.line * 0.35, "stroke-linejoin": "round" }, g));
    }
    /* The truth of the overlay: where the pencil goes down. Drawn for every
       stroke, and invisible under its own badge wherever the badge did not
       have to move. */
    starts.forEach((p) => {
      if (p) svgMake("circle", { cx: p[0], cy: p[1], r: m.dot, fill: STROKE_COLOR }, g);
    });
    badges.forEach((p, i) => {
      if (!p) return;
      svgMake("circle", { cx: p[0], cy: p[1], r: m.radius, fill: STROKE_COLOR, stroke: "#ffffff", "stroke-width": m.ring }, g);
      const label = svgMake("text", {
        x: p[0], y: p[1] + 0.4, "text-anchor": "middle", "dominant-baseline": "central",
        "font-family": "'Plus Jakarta Sans', sans-serif", "font-weight": 700,
        "font-size": m.font, fill: "#ffffff"
      }, g);
      label.textContent = String(i + 1);
    });
  }

  function getStrokeMeasureCtx() {
    if (!strokeMeasureCtx) strokeMeasureCtx = document.createElement("canvas").getContext("2d");
    return strokeMeasureCtx;
  }

  // Per-character center-x offsets (0-based, left edge at 0) for `word` when
  // rendered at `fontPx`, using the SAME technique wordPNG/genWordPNG already
  // use to size text on Canvas — real per-glyph advance widths, reconciled
  // so they sum to the actual measured word width (covers minor
  // kerning/rounding drift between the per-char and whole-word measurements).
  function charAdvanceCenters(word, fontPx) {
    const ctx = getStrokeMeasureCtx();
    ctx.font = FONT_WEIGHT + " " + fontPx + "px " + FONT;
    const chars = typedLetters(word);
    const widths = chars.map((c) => ctx.measureText(c).width);
    const rawTotal = widths.reduce((a, b) => a + b, 0) || 1;
    const measuredTotal = ctx.measureText(word).width;
    const scale = measuredTotal / rawTotal;
    let x = 0;
    const centers = chars.map((c, i) => {
      const w = widths[i] * scale;
      const cx = x + w / 2;
      x += w; // any letter-spacing gap is added by the caller, not here
      return { ch: c, cx: cx };
    });
    return { centers: centers, total: measuredTotal };
  }

  // Draws one letter's stroke overlay, scaled + translated from its 200x240
  // authoring box into a destination slot centered at (cx, anchorY) with an
  // em-size of `emPx`. `mode` picks which point of the authoring box maps to
  // (cx, anchorY): "central" (box center, matching wordOutlineSVG's own
  // dominant-baseline:central text) or "alphabetic" (the type baseline,
  // matching traceWordSVG's default alphabetic-baseline text).
  function letterOverlayCell(parent, ch, cx, anchorY, emPx, mode, opts) {
    if (!hasStrokes(ch)) return;
    const scale = emPx / 210;
    const anchorUnitY = mode === "alphabetic" ? STROKE_BASELINE_UNIT_Y : 128;
    const tx = cx - 100 * scale;
    const ty = anchorY - anchorUnitY * scale;
    const g = svgMake("g", { transform: "translate(" + tx.toFixed(2) + "," + ty.toFixed(2) + ") scale(" + scale.toFixed(4) + ")" }, parent);
    /* Fit inside the authoring box, not in the row: the dot radius, the label
       and the arrowhead are all sized in 210-unit terms, so the <g> above has
       to stay. The box is measured at 210 for the same reason. */
    const unitBaseline = mode === "alphabetic"
      ? STROKE_BASELINE_UNIT_Y
      : centralBaselineY(anchorUnitY, OUTLINE_SVG_FONT);
    const fitted = unitBaseline == null
      ? null
      : overlayStrokesFor(ch, OUTLINE_SVG_FONT, 100, unitBaseline);
    addStrokeOverlay(g, ch, fitted, opts);
  }

  // Overlays every letter of a word/name rendered as a single centered
  // <text> (wordOutlineSVG / traceWordSVG) without touching that <text>
  // node itself. `spacingPx` mirrors the `letter-spacing` attribute those
  // functions may set so the overlay tracks the same extra gaps.
  /* Where each character of a centred one-node word actually sits. Shared by
     the stroke overlay and the dotted tracing route so the two can never
     disagree about a letter's position. */
  function wordCellCentres(word, fontPx, spacingPx, totalW) {
    const measured = charAdvanceCenters(word, fontPx);
    const extra = spacingPx ? spacingPx * (measured.centers.length - 1) : 0;
    const leftEdge = totalW / 2 - (measured.total + extra) / 2;
    let runningExtra = 0;
    return measured.centers.map((c) => {
      const cx = leftEdge + c.cx + runningExtra;
      if (spacingPx) runningExtra += spacingPx;
      return { ch: c.ch, cx: cx };
    });
  }

  function addWordStrokeOverlay(svg, word, fontPx, spacingPx, anchorY, mode, totalW, opts) {
    wordCellCentres(word, fontPx, spacingPx, totalW).forEach((c) => {
      // A character with no route (and no base letter with one) is a no-op
      // inside letterOverlayCell.
      letterOverlayCell(svg, c.ch, c.cx, anchorY, fontPx, mode, opts);
    });
  }

  const STROKE_TOGGLE_LS_KEY = "utg-pt-stroke-overlay";

  function initStrokeToggle() {
    if (!el.strokeToggle) return;
    /* A link that states it wins over this device's memory, without replacing it. */
    const linked = presetGet("strokes");
    try {
      if (linked === "1" || (linked !== "0" && localStorage.getItem(STROKE_TOGGLE_LS_KEY) === "1")) el.strokeToggle.checked = true;
    } catch (e) { /* noop — storage unavailable, default unchecked */ }
    el.strokeToggle.addEventListener("change", () => {
      try { localStorage.setItem(STROKE_TOGGLE_LS_KEY, el.strokeToggle.checked ? "1" : "0"); } catch (e) { /* noop */ }
      if (el.nameInput || el.namePreview) renderNamePreview();
      if (el.genInput || el.genPreview) renderGenPreview();
      /* The single-letter paper preview and the letter-set preview draw the
         same overlay the sheet prints, so they repaint with the switch: a
         toggle whose consequence only appears in the PDF is the control with
         no visible effect this panel already learned not to ship. */
      if (paperPreviewNode && activeChar != null) {
        const inner = paperPreviewNode.querySelector(".pt-paper-inner");
        if (inner && inner.firstChild) inner.replaceChild(figureNode(activeChar), inner.firstChild);
      }
      if (typeof updateBatch === "function") updateBatch();
    });
  }

  /* ---------------------------------------------------------------
     PNG export (Canvas)
     --------------------------------------------------------------- */

  /* Every sheet on this site is drawn in a Google Font fetched at runtime
     (Baloo 2, Archivo Black, Fredoka, Quicksand, Playwrite). The build-time
     preview PNGs are rasterised with the real face and can never fail; the
     live tool can, and when it does the browser substitutes a system sans
     with no error and no visible difference except the letterform itself.
     A visitor on a blocked, filtered or offline connection then prints a
     sheet that is not the sheet the page shows a picture of -- and nothing
     anywhere recorded that it had happened. Reproduced accidentally while
     auditing this engine on 2026-09-13, which is the only reason it is known
     to be reachable at all.

     Deliberately not a warning banner: the sheet is still usable, the CSS
     stack already names sensible fallbacks, and inventing a caveat string in
     eight languages to describe a font substitution most visitors cannot see
     would cost more than it returns. What was missing is that the state was
     unobservable, so it is made observable instead -- a root class for CSS or
     a future decision to hang off, and one event so the rate is a number
     rather than a guess. */
  let fontFallbackReported = false;
  function reportFontFallback(fam, reason) {
    if (fontFallbackReported) return;
    fontFallbackReported = true;
    document.documentElement.classList.add("pt-font-fallback");
    trackPrintableEvent("printable_font_fallback", { printable_font: fam, printable_font_reason: reason });
  }

  function noteFontAvailability(fam) {
    if (fontFallbackReported || !fam) return;
    if (!document.fonts || !document.fonts.check) return;
    let loaded = true;
    try { loaded = document.fonts.check('700 200px "' + fam + '"'); } catch (err) { return; }
    if (loaded) return;
    reportFontFallback(fam, "not_loaded");
  }

  /* The family-name check above cannot see the real failure on a glyph-mode
     page. There the letterform is a Unicode math alphanumeric produced by
     renderGlyph(), and it is set in the page's body font -- Plus Jakarta
     Sans, which always loads. So document.fonts.check() answers "yes" about a
     font containing not one of the codepoints actually on the sheet, and
     printable_font_fallback could never fire on the 69 pages whose letterform
     is 100% substitution. A check that reports nothing is indistinguishable
     from a check that passes.

     What the platform does expose is an advance width. Measure the glyph in
     the declared stack, then in a bare generic: if the two agree, the
     generic's own fallback drew it both times and the declared family
     contributed nothing. Reported with its own reason so a transient network
     failure and a page that never had a face for its letterform stay two
     different numbers. */
  let measureCtx = null;
  function glyphAdvance(text, family) {
    if (!measureCtx) {
      const c = document.createElement("canvas");
      measureCtx = c.getContext ? c.getContext("2d") : null;
    }
    if (!measureCtx) return null;
    measureCtx.font = "700 200px " + family;
    try { return measureCtx.measureText(text).width; } catch (err) { return null; }
  }

  function noteGlyphCoverage(sample, fam) {
    if (fontFallbackReported || !sample) return;
    const declared = glyphAdvance(sample, fam);
    const generic = glyphAdvance(sample, "sans-serif");
    if (declared == null || generic == null) return;
    // A tolerance, not equality: sub-pixel metric differences are normal even
    // when the same physical face draws both.
    if (Math.abs(declared - generic) > 0.5) return;
    reportFontFallback(fam, "no_coverage");
  }

  /* The family is QUOTED. An unquoted family name is only valid CSS when every
     part is an identifier, and "Baloo 2" is not one: a bare word may not start
     with a digit. document.fonts.load("700 200px Baloo 2") therefore throws a
     SyntaxError, the .catch below fires immediately, and the callback runs as
     if the face had loaded when nothing had even been requested.

     That was silent because both callers treat it as best-effort: the fallback
     telemetry below simply recorded nothing, and once glyphMetrics started
     measuring here it re-measured the FALLBACK face and cached that. Measured
     on alphabet-coloring-pages/letter-a, whose face is Baloo 2 -- ink top read
     -145 against the real -129, placing every tile 9 units low. Quicksand and
     Fredoka pages were unaffected, which is why it survived: a single-word
     family name quotes identically either way. */
  function withFont(cb, famOverride) {
    const fam = famOverride || primaryFontName();
    if (fam && document.fonts && document.fonts.load) {
      const done = () => { noteFontAvailability(fam); cb(); };
      /* The sample text matters. A face split by unicode-range (latin,
         latin-ext, ...) loads only the subsets that text touches, and with no
         text that is the basic latin file alone. Ğ and İ live in latin-ext, so
         the Turkish graffiti sheet measured them in the fallback face and its
         Tag Ğ still lost the top of its breve (rendered 2026-10-05). The page's
         own letters, both cases, load every subset a tile will draw from. */
      document.fonts.load('700 200px "' + fam + '"', TILE_BASELINE_SET).then(done).catch(done);
    } else {
      cb();
    }
  }

  // Printable output telemetry lives in header.js (window.UltraTextGen.
  // trackPrintable) because crossStitchEngine.js and monogramEngine.js are
  // separate IIFEs on pages that do not load this file, and three copies of
  // one event's shape would drift. The guard keeps printing working if the
  // helper is ever absent.
  function trackPrintable(action, sheet) {
    if (window.UltraTextGen && window.UltraTextGen.trackPrintable) {
      window.UltraTextGen.trackPrintable(action, sheet);
    }
  }

  // Extra printables events (printable_generate, print_dialog_closed) go
  // through the same header.js helper family so the payload shape stays in
  // one place; the guard keeps the engine working if header.js is older.
  function trackPrintableEvent(name, params) {
    if (window.UltraTextGen && window.UltraTextGen.trackPrintableEvent) {
      window.UltraTextGen.trackPrintableEvent(name, params);
    }
  }

  /* printable_engage -- which controls a page's visitors actually touch, and
     which sections they reach, before any of them is simplified away (owner
     decision 2026-09-22: /printables/block-letters/ is frozen until this is
     measured). printable_output already says which surface EXPORTED; this says
     which ones were used or seen without exporting.

     Deliberately coarse: once per control and value per page view, so a
     visitor tapping through all 36 letters is one letter_pick row, not 36.
     printable_value is a letter-vs-number kind, a size preset key or a section
     heading id -- never the character and never anything typed, under the
     same PII rule as trackPrintable in header.js. */
  const ENGAGED = new Set();
  function trackEngage(control, value) {
    const key = control + ":" + value;
    if (ENGAGED.has(key)) return;
    ENGAGED.add(key);
    trackPrintableEvent("printable_engage", { printable_control: control, printable_value: String(value) });
  }
  function charKind(ch) { return /[0-9]/.test(ch) ? "number" : "letter"; }
  function watchSectionReach() {
    if (!("IntersectionObserver" in window)) return;
    const sections = $$("main section[aria-labelledby]");
    if (!sections.length) return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        trackEngage("section_view", en.target.getAttribute("aria-labelledby"));
        io.unobserve(en.target);
      });
    }, { threshold: 0.25 });
    sections.forEach((sec) => io.observe(sec));
  }

  /* ---------------------------------------------------------------
     Print settings, presets and sharing (2026-09-10).
     Every sheet on this site used to print with whatever paper size the
     browser dialog defaulted to, and the only way to a PDF was to know that
     the dialog can save one. Teachers' own workflow language ("print on
     Letter", "A4", "black ink only", "here is the sheet I made") is what the
     block below serves: a per-device print-settings panel, a Save as PDF
     button that opens the dialog with the sheet already sized, a preset URL
     for every sheet so it can be sent to a colleague or a parent and
     reopened exactly, and a small "recent sheets" memory. All native APIs;
     nothing leaves the browser except what the user explicitly shares.
     --------------------------------------------------------------- */
  const PO = Object.assign({}, I18N.en.printOpts, (I18N[LANG] && I18N[LANG].printOpts) || {});
  /* The print verbs each locale's own page labels actually open with, longest
     first so "Imprimir el" is tried before "Imprimir". Harvested from the
     printables pages in that language (the survey behind the 2026-09-15
     change), never guessed: only a leading verb is swapped, so German -- which
     puts "drucken" last ("Arbeitsblatt drucken") -- deliberately has none and
     those labels are left for the i18n table to set outright. */
  const PRINT_VERBS = {
    en: ["Print"], fr: ["Imprimer"], es: ["Imprimir"], pt: ["Imprimir"],
    it: ["Stampa"], pl: ["Wydrukuj", "Drukuj"], id: ["Cetak"], de: [], nl: [], tr: []
  };
  /* ONE roster for the whole pillar, not one per URL. It was keyed on
     location.pathname, so a class typed on /printables/name-tracing/ was
     invisible on the puzzle, sight-word, coloring and dot-to-dot tools that
     mount the same control -- a teacher retyped thirty names to move between
     two sheets of the same class. The per-path key is read once as a
     migration source, exactly as saved-items.js absorbed utg_saved_styles and
     printPrefs absorbed "auto", so nobody's typed roster disappears. */
  const ROSTER_KEY = "utg_printables_roster";
  const ROSTER_KEY_LEGACY = "utg_printables_roster:" + window.location.pathname;
  function readRoster() {
    try {
      const shared = localStorage.getItem(ROSTER_KEY);
      if (shared) return shared;
      const legacy = localStorage.getItem(ROSTER_KEY_LEGACY);
      if (legacy) { localStorage.setItem(ROSTER_KEY, legacy); return legacy; }
    } catch (err) { /* private mode: no roster memory, which is not an error */ }
    return null;
  }
  function writeRoster(value) {
    try {
      if (value && value.trim()) localStorage.setItem(ROSTER_KEY, value);
      else localStorage.removeItem(ROSTER_KEY);
      // The legacy key is not kept in step: it exists only to be read once.
      localStorage.removeItem(ROSTER_KEY_LEGACY);
    } catch (err) { /* optional */ }
  }
  /* A WORD list is not a class. The handwriting generator's spelling list
     (data-roster-kind="words") shared ROSTER_KEY with the name tools, so a
     remembered class filled it on load and "cat" printed as one sheet per
     child (three names, three pages), and a spelling list typed there came
     back as "names" on name-tracing. A word list keeps its own memory, per
     page, cleared by emptying its box. A curated-word page (CFG.fixedWords)
     keeps none; it used to write its list into the class key on every print. */
  const WORDLIST_KEY = "utg_printables_wordlist:" + window.location.pathname;
  function rosterIsWordList(mount) {
    const details = mount && mount.closest ? mount.closest("details.pt-roster-field") : null;
    return !!(details && details.dataset.rosterKind === "words");
  }
  function readRosterFor(mount) {
    if (!rosterIsWordList(mount)) return readRoster();
    try { return localStorage.getItem(WORDLIST_KEY); } catch (err) { return null; }
  }
  function writeRosterFor(mount, value) {
    if (!rosterIsWordList(mount)) { writeRoster(value); return; }
    try {
      if (value && value.trim()) localStorage.setItem(WORDLIST_KEY, value);
      else localStorage.removeItem(WORDLIST_KEY);
    } catch (err) { /* optional */ }
  }
  /* Sheet setup (paper, orientation, margins, ink saver, render scale) is
     owned by js/printables/printPrefs.js, so this engine, monogramEngine and
     crossStitchEngine cannot disagree about what page a sheet is written on.
     The names below are the local aliases the rest of this file already uses;
     `printPrefs` is a REFERENCE to the shared object, never a copy, so a panel
     edit is visible to every reader of it immediately. */
  const PP = window.UltraTextGen && window.UltraTextGen.printPrefs;
  if (!PP) {
    // Never fail silently: without the module every sheet would quietly fall
    // back to one hardcoded page size, which looks exactly like a working
    // panel whose controls do nothing.
    console.warn("[printables] printPrefs.js has not loaded; sheet setup is unavailable. Check that /js/printables/printPrefs.js is tagged before this engine.");
  }
  const PAPERS = PP ? PP.PAPERS : { letter: { css: "letter", w: 7.5, h: 10.0 } };
  const MARGINS = PP ? PP.MARGINS : { normal: "0.5in", narrow: "0.25in" };
  const printPrefs = PP ? PP.values : { paper: "letter", orient: "portrait", margin: "normal", ink: "normal", quality: "normal" };
  const paperFull = PP ? PP.paperFull : (() => ({ w: 8.5, h: 11.0 }));
  const savePrintPrefs = PP ? PP.save : (() => {});
  const renderScale = PP ? PP.scale : (() => 2);
  // The @page rule is injected only for the duration of a print job, so a
  // visitor's saved preference never leaks into another page's print CSS.
  const pageStyleCss = PP ? PP.pageStyleCss : (() => "@page { margin: 0.5in; }");
  function applyPageStyle() {
    removePageStyle();
    const st = document.createElement("style");
    st.id = "pt-page-style";
    st.textContent = pageStyleCss();
    document.head.appendChild(st);
  }
  function removePageStyle() {
    const old = document.getElementById("pt-page-style");
    if (old) old.remove();
  }
  // Usable page area for the tiled/bulletin print, following the chosen
  // paper and orientation (landscape swaps the two).
  function printArea() {
    // PAPERS.auto was removed with the "Automatic" option, so this fallback
    // resolved to undefined and threw on the next property read instead of
    // degrading. letter is the module's own documented default.
    const paper = PAPERS[printPrefs.paper] || PAPERS.letter;
    const a = printPrefs.orient === "landscape" ? { w: paper.h, h: paper.w } : { w: paper.w, h: paper.h };
    // Every printed page carries a credit footer now (attachCredit), so the
    // tile budget has to leave room for it. Without this the "Small" (2in)
    // alphabet run fits four rows by the old arithmetic, 8.75in of tiles plus
    // 1.6in of title and footer, which runs past a Letter page and costs a
    // whole extra sheet. The width is untouched: PAPERS keeps its deliberately
    // conservative figures there, which is what makes "auto" safe on Letter
    // and A4 at once.
    return { w: a.w, h: Math.max(1.5, a.h - PRINT_CREDIT_BAND_IN) };
  }

  // "ultratextgen.com/printables/name-tracing": the credit every printed or
  // exported sheet carries, so a sheet that travels (a class set going home,
  // a PNG forwarded to a colleague) points back at the exact tool.
  function siteCredit() {
    if (window.UltraTextGen && window.UltraTextGen.printableCredit) return window.UltraTextGen.printableCredit();
    const path = String(window.location.pathname || "/").replace(/index\.html$/, "").replace(/\/$/, "");
    return "ultratextgen.com" + (path || "");
  }
  /* The same page as a real URL, for the QR code and the PDF link annotation.
     siteCredit() strips the trailing slash for display; putting it back keeps
     a scan off a redirect hop.

     Deliberately the PAGE path and not presetUrl(), even though a scan that
     reopened this exact sheet would be the nicer trick. A preset carrying a
     class roster runs to 200+ characters, which is a version-9 symbol: 53
     modules plus its quiet zone across the same 0.95in is 0.39mm per module,
     under what a phone can read. A QR that works every time beats one that
     works until someone types a long name. The Share row is where the preset
     link lives, and the text credit beside the QR matches what it encodes. */
  function creditUrl() { return "https://" + siteCredit() + "/"; }

  /* How much of the chosen sheet a printed figure may occupy, in inches.
     Everything in the Print settings panel feeds this: paper, orientation and
     margin.

     Before it existed, the single-letter and book prints hardcoded 8.4in and
     8.2in figure heights regardless of what the visitor had chosen, so the
     panel changed the @page rule and nothing else. Choosing Landscape then
     asked for a figure taller than the page: measured across all eight
     paper/orientation/margin combinations, every portrait one printed a
     letter on 1 sheet and every landscape one on 3. That is the "Print this
     letter renders 3 pages" report, and it is the same defect as "the print
     settings do not change anything" seen from the other end.

     printAlphabetTiled already derived its grid from printArea(); this is
     that idea applied to the two layouts that did not. */
  const PRINT_PADDING_IN = 0.34;   // #pt-print-root's 1rem top+bottom under @media print
  /* Two heights, because the layouts need different things and only one of
     them can be exact.

     --pt-page-h is the real printable height and involves no guessing: paper,
     minus the chosen margins, minus the print root's own padding. The single
     and book prints are flex columns that take that height and let the title
     and the credit footer claim their natural space, so the figure gets
     whatever is left. Nothing there has to know how tall a heading is.

     --pt-body-h is for the layouts that set a min-height instead (the name
     and puzzle sheets), which cannot self-size that way. It subtracts a
     deliberately GENEROUS chrome allowance. Measured at a 7.5in page width:
     a 0.4in title, a 0.95in credit band (the QR sets that height) and its
     0.25in margin, so 1.6in on a layout carrying all three; 1.9in leaves a
     sheet slightly short of the bottom. That direction is the safe one -- a
     min-height that overshoots spills onto a second page, one that
     undershoots just does not stretch to the edge.

     The first attempt at this did the arithmetic for every layout and was
     wrong by 0.11in, which printed a letter on 2 pages instead of 1. Measured
     after the change, the flex wrap lands on exactly --pt-page-h (9.66in on
     Letter portrait) with the figure absorbing 8.14in of it, which is the
     point: nothing had to know the title is 0.4in tall. Measure, or let the
     layout measure itself; do not estimate where you can avoid it. */
  const PRINT_CHROME_IN = 1.9;
  // What the credit footer costs a layout that budgets its own page (the
  // tiled alphabet run), measured: a 0.95in QR plus its 0.25in margin.
  const PRINT_CREDIT_BAND_IN = 1.2;
  // .pt-glyph-print shipped 2.8in type inside an 8.2in box; keeping the ratio
  // means a cursive sheet scales with the paper like an outline one does.
  const GLYPH_RATIO = 0.34;
  function sheetMetrics() {
    const full = paperFull();
    const marginIn = parseFloat(MARGINS[printPrefs.margin] || MARGINS.normal) || 0.5;
    // Floor these rather than letting a tiny page produce a negative height:
    // a cramped sheet is recoverable, a broken one is not.
    const page = Math.max(2, full.h - 2 * marginIn - PRINT_PADDING_IN);
    const body = Math.max(1.4, page - PRINT_CHROME_IN);
    /* What a sheet that SHARES its page with the credit footer may claim.
       printArea() has budgeted for that footer since attachCredit shipped --
       "the tile budget has to leave room for it" -- but the sheet layouts
       never did: they were sized to a whole page and the credit was appended
       below, so the unit came out a credit band taller than the paper and
       printablePdf.js scaled the whole sheet down to fit. Measured on
       coloring-page-maker at Letter/normal: figure 927.4px (the full
       --pt-page-h) + credit 91.2px + 23.9px gap = 1042.5px against a 960px
       page, i.e. 115.1px over, against PRINT_CREDIT_BAND_IN's 115.2px. The
       constant was already right; nothing was applying it here. */
    const sheet = Math.max(1.4, page - PRINT_CREDIT_BAND_IN);
    // Width is not published: every figure is width:100% with the SVG's own
    // preserveAspectRatio, so a landscape sheet letterboxes rather than
    // overflowing, and a property nothing reads is a property that goes stale.
    return { page: page, body: body, sheet: sheet };
  }
  // Published to the print CSS as custom properties, so one measurement
  // drives every print layout instead of each one carrying its own constant.
  function applySheetMetrics(node) {
    if (!node) return;
    const m = sheetMetrics();
    node.style.setProperty("--pt-page-h", m.page.toFixed(2) + "in");
    node.style.setProperty("--pt-body-h", m.body.toFixed(2) + "in");
    node.style.setProperty("--pt-sheet-h", m.sheet.toFixed(2) + "in");
    node.style.setProperty("--pt-glyph-size", (m.body * GLYPH_RATIO).toFixed(2) + "in");
  }

  /* The footer every printed sheet and PDF page now carries: the exact page
     this sheet came from, as text AND as a QR code.

     Printed paper has no other way back. The text credit alone is a URL a
     parent has to retype, and a PNG cannot carry a link at all — a QR is the
     only route back from an image or from a sheet that has been printed. Only
     the tiled alphabet print carried any credit before this; the
     single-letter and book prints named nothing at all. */
  function creditNode() {
    const wrap = document.createElement("div");
    wrap.className = "pt-credit";
    const qrNs = qrModule();
    const url = creditUrl();
    if (qrNs) {
      // A symbol too long to encode returns null rather than a broken one, so
      // an unusually long preset URL degrades to the text credit alone.
      const svg = qrNs.qrSvg(url, { px: 56, title: url });
      if (svg) { svg.setAttribute("class", "pt-credit-qr"); wrap.appendChild(svg); }
    }
    const a = document.createElement("a");
    a.className = "pt-credit-text";
    a.href = url;
    a.textContent = siteCredit();
    wrap.appendChild(a);
    return wrap;
  }

  // printablePdf.js's renderPages rasterises explicit page elements one
  // canvas each and DROPS everything outside them, so a footer appended to
  // the wrap would print from the browser dialog and silently vanish from the
  // PDF. Give each page unit its own; the wrap gets one only when there are
  // none. Same selector as that module's own PAGES, kept in step by name.
  const PT_PAGE_UNITS = ".pt-sheet-page, .bubble-print-book-page, .pt-tile-page, .pt-banner-page";

  /* One sheet is still a page, and it has to SAY so.

     renderPages() has two branches: explicit page units become one canvas
     each, and a body with none is measured as a flowed column and cut at
     page height. Every tool here wrapped its class set in .pt-sheet-page and
     its single sheet in nothing, so the single sheet took the flow branch,
     where attachCredit's ~92px credit block is part of the measured column.
     Measured on the coloring page maker: the sheet is 952px inside a 960px
     box, the credit takes it to 1068px, and 11.3% is past the 6% single-page
     tolerance -- so a PDF of one coloring page came out as two, the second
     carrying nothing but the credit. Same arithmetic on the dot-to-dot name
     sheet (1068px), the name worksheet (1053px) and the handwriting
     generator sheet (1114px); the name puzzle sheet escaped at 999px only
     because it is shorter than the tolerance, not because it differs. */
  /* A page unit whose content is a column of shrinkable ruled rows can be
     fitted to the paper; one sized by its own content (a puzzle grid, a tiled
     alphabet, a design sheet) cannot, and is left exactly as it was. See
     `.pt-sheet-page.is-fitted` in style.css for the measurements. */
  /* A `.pt-name-sheet` qualifies for the same reason a `.pt-gen-sheet` does,
     and until now it did not carry the class: its rows are ruled practice
     rows that can share whatever height the page has, so the sheet is fitted
     to the paper instead of being drawn at its content's height and
     rasterised down. That is the other half of RF-015 -- the row stops being
     sized by the word here, and stops being sized by its own SVG there. */
  function markFittedPage(page, node) {
    const cl = node && node.classList;
    if (!cl) return page;
    /* A name sheet qualifies only where its rows are RULED. An unruled name
       row is capped at 120px and is not a shrinkable band, and the 27 pages
       that build one were measured as unaffected by RF-015 -- fitting their
       page would be a 2% size change to sheets that are already correct, for
       no reason. Scoped rather than applied to every `.pt-name-sheet`. */
    if (cl.contains("pt-gen-sheet") || (cl.contains("pt-name-sheet") && RULED_ROWS)) {
      page.classList.add("is-fitted");
    }
    return page;
  }
  function sheetPageNode(node) {
    const page = document.createElement("div");
    page.className = "pt-sheet-page";
    page.appendChild(node);
    return markFittedPage(page, node);
  }
  /* An actual-size check bar, on the sheets whose ruling is a size in
     millimetres (Seyes: physicalBandMm). A printer's "fit to page" shrinks the
     8 mm ruling without saying so, and nothing on the sheet could show it; a
     bar of stated length that measures short does. The geometry is
     printPrefs.calibrationBar, the same bar the tiled wall letters print.

     Only a fitted page unit whose rows are laid out at the standard's scale
     carries it: a generator trace row (not the spelling row, which keeps its
     own viewBox) or a ruled name row. It sits in the credit row, beside the
     0.95in QR and shorter than it, so the credit band keeps its height and the
     fitted column does not lose a millimetre to it. The label is a numeral and
     a unit ("2 cm"), the same in every language: no translated sentence for
     "print at actual size" is attested on this site. */
  function wantsCalibration(page) {
    return !!(physicalBandMm() > 0 && PP && PP.calibrationBar &&
      page.classList.contains("is-fitted") &&
      page.querySelector(".pt-gen-row:not(.pt-sp-row), .pt-name-row"));
  }
  function calibrationNode() {
    const bar = PP.calibrationBar("cm");
    const node = document.createElement("span");
    node.className = "pt-credit-cal";
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("class", "pt-credit-cal-bar");
    svg.setAttribute("viewBox", "0 0 " + bar.lengthIn + " " + bar.heightIn);
    svg.setAttribute("width", bar.lengthIn + "in");
    svg.setAttribute("height", bar.heightIn + "in");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    bar.rects(0, bar.heightIn).forEach((q) => {
      const r = document.createElementNS(SVGNS, "rect");
      r.setAttribute("x", String(q[0]));
      r.setAttribute("y", String(q[1]));
      r.setAttribute("width", String(q[2]));
      r.setAttribute("height", String(q[3]));
      r.setAttribute("fill", "currentColor");
      svg.appendChild(r);
    });
    node.appendChild(svg);
    const t = document.createElement("span");
    t.className = "pt-credit-cal-text";
    t.textContent = bar.label;
    node.appendChild(t);
    return node;
  }
  function attachCredit(wrap) {
    const pages = $$(PT_PAGE_UNITS, wrap).filter((p) => !p.parentElement.closest(PT_PAGE_UNITS));
    if (pages.length) {
      pages.forEach((p) => {
        const credit = creditNode();
        if (wantsCalibration(p)) credit.insertBefore(calibrationNode(), credit.firstChild);
        p.appendChild(credit);
      });
      return pages;
    }
    wrap.appendChild(creditNode());
    return [];
  }

  function showToast(msg) {
    let t = document.getElementById("pt-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "pt-toast";
      t.className = "pt-toast";
      t.setAttribute("role", "status");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add("is-visible");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove("is-visible"), 4500);
  }

  // Export mode for the canvas builders: "download" (the Download PNG
  // buttons) or "share" (the Share as image button hands the same PNG to the
  // native share sheet). Set by the caller right before invoking a builder
  // and reset by exportCanvas, so every builder stays a one-liner.
  let exportMode = "download";
  let pdfMode = false;
  let pngMode = false;

  // Preset URL: the page's own inputs as query parameters, so "here is the
  // sheet I made" is a link that reopens the same sheet. The parameters are
  // read back by applyPresetInputs()/applyPresetState() on load. Nothing
  // typed here is ever sent to analytics (see header.js trackPrintable).
  function firstEl(list) { return list.filter(Boolean)[0] || null; }
  function primaryInput() { return firstEl([el.nameInput, el.genInput, el.designInput, el.bannerInput, el.puzzleInput]); }
  function primaryRoster() { return firstEl([el.nameRoster, el.genRoster, el.designRoster, el.puzzleRoster, el.searchRoster, el.cwRoster, el.scRoster, el.spRoster]); }
  /* presetParams() is defined above the word-search section, so it reaches the
     module through this rather than through searchBuild(). The fallback keeps a
     share link working (minus its word list) if the module has not arrived. */
  function WS_NS() {
    const ns = window.UltraTextGen && window.UltraTextGen.wordList && window.UltraTextGen.wordSearch;
    return ns || { normalizeWords: () => [] };
  }
  /* The tool's word list as a link carries it, serialised by the parser the
     tool reads it with (wordList.toCarry): the crossword keeps "word = clue",
     spelling keeps its fr[ie]nd brackets, the others keep the word. Empty
     when the box is empty, so a demo list never travels. Without the parser
     (it has not arrived) a line is an entry, which still keeps every clue. */
  function carriedWordList() {
    const P = window.UltraTextGen && window.UltraTextGen.wordList;
    const box = firstEl([el.cwInput, el.scInput, el.spInput, el.searchInput].filter((x) => x && x.value.trim()));
    if (!box) return [];
    if (!P || !P.toCarry) return box.value.split(/\r?\n/).map((x) => x.replace(/\|/g, "/").trim()).filter(Boolean);
    return P.toCarry(box.value, box === el.cwInput);
  }
  /* A link never carries a class list unless the visitor asks for it.
     The pages say names never leave the device, and a ?roster= link is
     children's names in every log, chat preview and analytics row it passes
     through. The word-search branch below was the first to stop (2026-10-31);
     this extends it to every tool. What still travels: one typed name (the
     "same name, another sheet" carry), a word list (a roster box marked
     data-roster-kind="words" is spelling words, not people), and the
     settings. The share row offers an explicit, off-by-default tick for the
     teacher who means to send a colleague the class (shareRosterOptIn); the
     recent strip and Share-as-image never carry it. Old links that do carry
     ?roster= still open the class as before. */
  let shareRosterOptIn = false;
  /* The sheet options that are plain tick boxes. A link names one only when it
     differs from the page's own default (recorded on load by
     applyPresetState), so the recipient gets the sender's sheet. */
  function presetToggles() {
    return [
      ["lefty", $("#pt-lefty")],
      ["solid", el.nameSolid],
      ["model", el.genModel],
      ["dothint", el.designHint],
      ["footer", moreRefs.word && moreRefs.word.check],
      ["lfooter", moreRefs.letters && moreRefs.letters.check],
      ["answer", firstEl([el.searchAnswer, el.cwAnswer, el.scAnswer, el.spAnswer])],
      ["hint", el.scHint],
      ["bank", el.spBank]
    ].filter((t) => t[1]);
  }
  function presetParams(opts) {
    const p = {};
    const input = primaryInput();
    if (input && input.value.trim()) p.name = input.value.trim();
    const roster = primaryRoster();
    const rosterList = roster ? rosterNames(roster) : [];
    const rosterIsWords = !!roster && rosterIsWordList(roster);
    if (rosterList.length && (rosterIsWords || (opts && opts.includeRoster))) p.roster = rosterList.join("|");
    if (el.genSlider || el.genLevels) p.level = genLevel();
    if (genWordSet && genWordSet.key) p.wset = genWordSet.key;
    const rows = firstEl([el.nameRows, el.genRows]);
    if (rows && rows.value) p.rows = rows.value;
    if (el.genCase && el.genCase.value && el.genCase.value !== "as-typed") p.case = el.genCase.value;
    if (typeof nameStyleKey !== "undefined" && nameStyleKey) p.style = nameStyleKey;
    /* CFG.scriptParamOptional: the first option is the page's own default,
       so a link to it carries no script and reads exactly as it did before
       the picker existed. Pages without the flag always name the script. */
    if (typeof genScriptKey !== "undefined" && genScriptKey &&
        !(CFG.scriptParamOptional === true && SCRIPT_OPTIONS && genScriptKey === SCRIPT_OPTIONS[0].key)) p.script = genScriptKey;
    if (CHAR_STYLES && charStyleKey) p.cstyle = charStyleKey;
    if (nameCase !== "as-typed") p.ncase = nameCase;
    if (nUp > 1) p.nup = String(nUp);
    if (spacingKey !== "normal") p.sp = spacingKey;
    if (stencilOnFlag) p.st = "1";
    if (el.sizeControl && alphaSizeKey !== batchDefaultSize) p.size = alphaSizeKey;
    if (batch.btn && setKey !== "all") {
      p.letters = setKey;
      if (setKey === "pick" && setPickText.trim()) p.pick = setPickText.trim().slice(0, 40);
    }
    const heading = firstEl([el.designHeading, el.puzzleHeading, el.searchHeading, el.cwHeading, el.scHeading, el.spHeading]);
    if (heading && heading.value.trim()) p.heading = heading.value.trim();
    if (el.searchInput && el.searchInput.value.trim()) {
      p.words = WS_NS().normalizeWords(el.searchInput.value).map((w) => w.display).join("|");
      if (searchState.level !== "medium") p.wslevel = searchState.level;
      if (searchState.size) p.wssize = String(searchState.size);
      if (searchState.large) p.wslarge = "1";
      if (searchState.variant) p.wsv = String(searchState.variant);
    }
    /* A word-search link never carries the class list (2026-10-31). Visitors
       asked whether their puzzles would become public, and a roster in a URL
       is children's names in every log and analytics row the link passes
       through. The roster stays on this device (it is remembered there); the
       link carries the words and the settings, which is what reproduces the
       puzzle. Old links that do carry ?roster= still open as before. */
    if (el.searchRoster && roster === el.searchRoster) delete p.roster;
    /* Crossword and scramble carry their word list too. Only the word-search
       branch above existed, so a shared crossword or scramble link reopened an
       EMPTY tool -- and the share row those two pages were missing until
       2026-09-22 is what made that invisible. Each list is serialised by the
       parser its own tool reads it with (carriedWordList), never by a comma
       split: "apple = a red, crunchy fruit" came back from a crossword link as
       two answers, the second CRUNCHYFRUIT with no clue. */
    if (!p.words) {
      const list = carriedWordList();
      if (list.length) p.words = list.join("|");
    }
    if (el.strip && activeChar && !CFG.initialChar) p.ch = activeChar;
    /* Paper travels, but only as a suggestion -- see the read side, which
       ignores it for a visitor who has chosen their own. The old guard tested
       for "auto", a value printPrefs.js removed, so it was dead and every
       shared link carried the sender's paper unconditionally. */
    p.paper = printPrefs.paper;
    if (printPrefs.orient !== "portrait") p.orient = printPrefs.orient;
    presetToggles().forEach(([key, box]) => {
      const value = box.checked ? "1" : "0";
      if (box.dataset.ptDefault && !box.disabled && value !== box.dataset.ptDefault) p[key] = value;
    });
    /* Stroke numbers are remembered per device, so a link states both ways. */
    if (el.strokeToggle && !el.strokeToggle.disabled) p.strokes = el.strokeToggle.checked ? "1" : "0";
    return p;
  }
  function presetUrl(opts) {
    const params = new URLSearchParams();
    const p = presetParams(opts);
    Object.keys(p).forEach((k) => { if (p[k] !== "" && p[k] != null) params.set(k, String(p[k])); });
    const qs = params.toString();
    return window.location.origin + window.location.pathname + (qs ? "?" + qs : "");
  }
  let presetQuery = null;
  try { presetQuery = new URLSearchParams(window.location.search); } catch (err) { presetQuery = null; }
  function presetGet(k) { return presetQuery ? presetQuery.get(k) : null; }
  // Phase 1 (before the sections initialise): fill the inputs.
  function applyPresetInputs() {
    if (!presetQuery) return;
    const name = presetGet("name") || presetGet("text") || presetGet("q");
    const input = primaryInput();
    if (name && input) {
      const before = input.value;
      input.value = String(name).slice(0, input.maxLength > 0 ? input.maxLength : 60);
      // A <select> (CFG.fixedWords) given an unlisted word selects nothing; keep the word it had.
      if (!input.value && input.tagName === "SELECT") input.value = before;
    }
    const roster = presetGet("roster");
    const rosterEl = primaryRoster();
    if (roster && rosterEl) {
      // ROSTER_CAP, not 40: a 41-name class lost its tail on the round trip
      // and nothing said so.
      rosterEl.value = String(roster).split("|").map((x) => x.trim()).filter(Boolean).filter(allowedWord).slice(0, ROSTER_CAP).join("\n");
      const field = rosterEl.closest("details"); if (field) field.open = true;
    }
    const rows = presetGet("rows"); const rowsEl = firstEl([el.nameRows, el.genRows]);
    if (rows && rowsEl && /^[1-8]$/.test(rows)) rowsEl.value = rows;
    const cs = presetGet("case");
    if (cs && el.genCase && ["as-typed", "upper", "lower", "title"].indexOf(cs) !== -1) el.genCase.value = cs;
    const words = presetGet("words");
    const wordsEl = firstEl([el.searchInput, el.cwInput, el.scInput, el.spInput]);
    if (words && wordsEl) {
      wordsEl.value = String(words).split("|").map((x) => x.trim()).filter(Boolean).join("\n");
    }
    restoreWordList();
    const wslevel = presetGet("wslevel");
    if (wslevel && ["easy", "medium", "hard"].indexOf(wslevel) !== -1) searchState.level = wslevel;
    const wssize = parseInt(presetGet("wssize"), 10);
    if (wssize >= 8 && wssize <= 22) searchState.size = wssize;
    if (presetGet("wslarge") === "1") searchState.large = true;
    const wsv = parseInt(presetGet("wsv"), 10);
    if (wsv > 0 && wsv < 10000) searchState.variant = wsv;
    const heading = presetGet("heading"); const headingEl = firstEl([el.designHeading, el.puzzleHeading, el.searchHeading, el.cwHeading, el.scHeading, el.spHeading]);
    if (heading && headingEl) headingEl.value = String(heading).slice(0, 60);
    /* A link's paper seeds a visitor who has never chosen, and never
       overrides one who has. Paper is a property of the recipient's printer,
       not of the sheet: an A4 teacher opening a US colleague's link was being
       handed a US Letter page box, silently, on a sheet they were about to
       print and cut. Orientation below is the sender's design decision and
       does travel. */
    const paper = presetGet("paper");
    if (paper && PAPERS[paper] && !(PP && PP.hasStored && PP.hasStored())) printPrefs.paper = paper;
    const orient = presetGet("orient"); if (orient === "landscape" || orient === "portrait") printPrefs.orient = orient;
    if (!roster && rosterEl && !rosterEl.value.trim() && !fixedWordSet()) {
      // Roster memory: a teacher's class list stays on the device between
      // visits (this device only, never sent anywhere).
      const remembered = readRosterFor(rosterEl); if (remembered) rosterEl.value = remembered;
    }
  }
  // Phase 2 (after the sections initialise): apply state that has setters.
  function applyPresetState() {
    if (!presetQuery) return;
    const level = parseInt(presetGet("level"), 10);
    if (level && typeof setGenLevel === "function" && (el.genSlider || el.genLevels)) setGenLevel(level);
    const wset = presetGet("wset");
    if (wset && el.genWordSets) {
      const wb = $$(".pt-gen-wordset", el.genWordSets).find((b) => b.dataset.set === wset);
      if (wb) setGenWordSet(wb);
    }
    const style = presetGet("style");
    if (style && typeof setNameStyle === "function" && typeof NAME_STYLES !== "undefined" && NAME_STYLES && NAME_STYLES.some((x) => x.key === style)) setNameStyle(style);
    const script = presetGet("script");
    if (script && typeof setGenScript === "function" && typeof SCRIPT_OPTIONS !== "undefined" && SCRIPT_OPTIONS && SCRIPT_OPTIONS.some((x) => x.key === script)) setGenScript(script);
    const ncase = presetGet("ncase");
    if (ncase === "upper" || ncase === "lower") {
      const chip = $("#pt-name-case [data-case=\"" + ncase + "\"]");
      if (chip) chip.click();
    }
    if (presetGet("st") === "1") {
      const stBox = $("#pt-stencil");
      if (stBox) { stBox.checked = true; stencilOnFlag = true; }
    }
    const sp = presetGet("sp");
    if (sp && SPACING_STEPS.some((x) => x.key === sp)) setSpacing(sp, { quiet: true });
    const nup = parseInt(presetGet("nup"), 10);
    if (NUP_CHOICES.indexOf(nup) !== -1) setNUp(nup);
    const cstyle = presetGet("cstyle");
    if (cstyle && typeof setCharStyle === "function" && CHAR_STYLES && CHAR_STYLES.some((x) => x.key === cstyle)) setCharStyle(cstyle);
    const size = presetGet("size");
    if (batch.btn) {
      const letters = presetGet("letters");
      if (letters === "pick") {
        setPickText = String(presetGet("pick") || "").slice(0, 40);
        if (batch.pickInput) batch.pickInput.value = setPickText;
      }
      if (letters) setBatchLetters(letters, { quiet: true });
      if (size) setBatchSize(size, { quiet: true });
    } else if (size && el.sizeControl && SIZE_PRESETS.some((x) => x.key === size)) {
      alphaSizeKey = size;
      $$(".pt-size-row .pt-choice", el.sizeControl).forEach((o, i) => {
        const on = SIZE_PRESETS[i] && SIZE_PRESETS[i].key === size;
        o.classList.toggle("is-active", on); o.setAttribute("aria-checked", on ? "true" : "false");
      });
    }
    const ch = presetGet("ch");
    if (ch && el.strip && CHARS.indexOf(String(ch).toLocaleUpperCase(CASE_LOCALE)) !== -1) selectChar(String(ch).toLocaleUpperCase(CASE_LOCALE), { silent: true });
    presetToggles().forEach(([key, box]) => {
      box.dataset.ptDefault = box.checked ? "1" : "0";
      const value = presetGet(key);
      if ((value !== "1" && value !== "0") || value === box.dataset.ptDefault) return;
      box.checked = value === "1";
      // The box's own listeners carry the state into the preview.
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.dispatchEvent(new Event("change", { bubbles: true }));
    });
    [typeof renderNamePreview === "function" && el.nameInput ? renderNamePreview : null,
     typeof renderGenPreview === "function" && el.genInput ? renderGenPreview : null,
     typeof renderDesignPreview === "function" && el.designInput ? renderDesignPreview : null,
     typeof renderBannerPreview === "function" && el.bannerInput ? renderBannerPreview : null,
     typeof renderPuzzlePreview === "function" && el.puzzleInput ? renderPuzzlePreview : null
    ].forEach((fn) => { if (fn) { try { fn(); } catch (err) { /* section not mounted */ } } });
  }

  // "Recent sheets" memory (this device): the last few sheets made here,
  // as preset links, so a teacher who printed Emma's sheet last week finds
  // it without retyping. The list and both strips are printPrefs.js's since
  // 2026-09-25, so the monogram and cross-stitch tools read the same record;
  // this engine passes its own strings, exactly as it did.
  /* The word tools have no name box, so their recent chip read the page
     title, and three spelling lists were three identical "Spelling Worksheet
     Generator" chips. The chip names the list instead: its first words as
     the tool reads them, with the tool's own reader and the fold its build
     uses. The crossword, the scramble and the word search read a list with
     their normalizeWords(): wordList.parse() (PR #1158), clues on for the
     crossword, then the tool's two rules, that an entry needs a letter or a
     digit and that a repeat is one word. The crossword and the word search
     fold accents as their grids do (FOLD_GRID), so on a Spanish page "más"
     and "mas" are one word; the scramble builds without a fold and reads
     without one. Spelling reads it with wordList.spelling(), as
     pdfFilename() names that sheet's file. So a crossword's "apple = a red,
     crunchy fruit" is "apple", a table's "|:---|:---|" rule or a "======"
     underline is no word, and fr[ie]nd is "friend". The layout can still
     leave a word off the sheet (one too short to scramble, too long for the
     grid, or crossing nothing); the chip names the list, not the layout.
     With the parser but not yet the tool's module, parse() and the two
     rules stand in, without the fold. Before the parser arrives a line is
     one entry, split at commas only when it has no clue (the parser's "=",
     ":", a tab, or a spaced hyphen, en dash or em dash), so a clue is never
     split. */
  const LABEL_CLUE_RE = /\s*[=:\t]\s*|\s+[-\u2013\u2014]\s+/;
  function wordListLabel() {
    const box = firstEl([el.cwInput, el.scInput, el.spInput, el.searchInput].filter((x) => x && x.value.trim()));
    if (!box) return "";
    const U = window.UltraTextGen || {};
    const P = U.wordList;
    const tool = !P ? null
      : box === el.cwInput ? U.crossword
      : box === el.scInput ? U.wordScramble
      : box === el.searchInput ? U.wordSearch : null;
    let words;
    if (box === el.spInput && spListNs()) words = spParse().words.map((w) => w.word);
    else if (tool && tool.normalizeWords) {
      words = (box === el.searchInput ? tool.normalizeWords(box.value, FOLD_GRID, Infinity)
        : box === el.cwInput ? tool.normalizeWords(box.value, FOLD_GRID)
        : tool.normalizeWords(box.value)).map((w) => w.display);
    } else {
      let typed;
      if (P && P.parse) typed = P.parse(box.value, box === el.cwInput).map((e) => e.display);
      else {
        typed = [];
        box.value.split(/\r\n|[\r\n\u2028\u2029]/).forEach((line) => {
          if (LABEL_CLUE_RE.test(line)) typed.push(line.split(LABEL_CLUE_RE)[0]);
          else typed.push(...line.split(/[,;|\uFF0C\uFF1B\u3001\u060C]/));
        });
        typed = typed.map((x) => x.replace(/^\s*(?:\d{1,3}[.)]|[-*\u2022])\s*/, ""));
      }
      // The tools' two rules, on a key close to their grids' letters: a mark
      // stays with its letter (Hindi काल is not कल), and a letter is
      // uppercased only where it stays one letter (Straße is not Strasse).
      // The accent fold is the tool module's, so it waits for that module.
      const seen = new Set();
      words = typed.map((x) => x.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim()).filter((x) => {
        const key = Array.from(x.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]/gu, ""), (c) => {
          const u = c.toLocaleUpperCase();
          return Array.from(u).length === 1 ? u : c;
        }).join("");
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    words = words.filter(Boolean);
    if (!words.length) return "";
    return words.slice(0, 3).join(", ") + (words.length > 3 ? ", \u2026" : "");
  }
  function rememberSheet(sheet) {
    const input = primaryInput();
    const label = (input && input.value.trim()) || wordListLabel() || (el.strip ? charLabel(activeChar) : "") || document.title.split("|")[0].trim();
    if (PP && PP.rememberRecent) {
      PP.rememberRecent({ href: presetUrl(), label: label, page: (document.title || "").split("|")[0].trim(), sheet: sheet });
    }
    const roster = primaryRoster();
    if (roster && !fixedWordSet()) writeRosterFor(roster, roster.value);
    rememberWordList();
    renderRecent();
  }
  let recentMount = null;
  function renderRecent() {
    if (recentMount && PP && PP.renderRecentInto) PP.renderRecentInto(recentMount, { recent: PO.recent, clear: PO.clear });
  }

  /* Saved sheets, from the shared store rather than this page's own recency
     key. Without it Save had nowhere to lead: the button remembered its own
     state and the record was invisible until the visitor happened back onto
     the same URL. This strip is cross-page and cross-surface by construction
     -- a sheet saved on the coloring hub shows up on block-letters -- which
     is the whole reason the record went into js/saved/saved-items.js instead
     of another private key.

     No copy was authored for it: the heading is T.saved and the button is
     PO.clear, both already translated in all eight locales. */
  let savedMount = null;
  function renderSaved() {
    if (savedMount && PP && PP.renderSavedInto) PP.renderSavedInto(savedMount, { saved: T.saved, clear: PO.clear });
  }
  // saved-items.js fires this on every write, including one made by another
  // surface on the same page, so the strip and the Save button cannot drift.
  document.addEventListener("utg:savedchange", () => { renderSaved(); });

  /* The image a pin should carry: the SHEET preview, never the branded OG
     card. The rule and its history now live in printPrefs.js, which all three
     printables engines load -- this copy was the only one that had it, so the
     monogram and cross-stitch pages went on pinning a 1200x630 landscape brand
     card to the one platform that is vertical-first for nine days after it was
     fixed here. Delegating rather than keeping a second copy is the same
     "one owner" rule the module header states. The inline fallback covers a
     printPrefs that failed to load; it is not a second implementation to
     maintain, it is this function's own last resort. */
  function previewImageUrl() {
    if (PP && PP.sheetPreviewUrl) return PP.sheetPreviewUrl();
    const og = $('meta[property="og:image"]');
    return og ? og.getAttribute("content") : "";
  }
  /* The page's primary PNG builder, reused by "Share as image": whichever
     section this page mounts decides what the sheet is.

     Split into a predicate and an action on 2026-09-22. The share row has to
     ask "is there a PNG builder here?" BEFORE it renders the button, and the
     only way to ask used to be to call this and let it export -- so the gate
     asked a different question instead (`primaryInput() || el.panel`), which
     is not the same set. The word-search, crossword and scramble surfaces have
     a PNG builder and are absent from `primaryInput()` by design, because that
     function feeds `p.name` and their input is a word LIST. */
  function pngExportTarget() {
    if (el.namePng && typeof wordPNG === "function") return el.namePng;
    if (el.genPng) return el.genPng;
    if (el.designPng) return el.designPng;
    if (el.bannerPng) return el.bannerPng;
    if (el.puzzlePng) return el.puzzlePng;
    if (el.searchPng) return el.searchPng;
    if (el.cwPng) return el.cwPng;
    if (el.scPng) return el.scPng;
    if (el.panel && typeof letterPNG === "function") return el.panel;
    return null;
  }
  function primaryPngExport() {
    const target = pngExportTarget();
    if (!target) return false;
    if (target === el.panel) { letterPNG(activeChar); return true; }
    target.click();
    return true;
  }
  function makeBtn(cls, text, onClick) {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls; b.textContent = text;
    b.addEventListener("click", onClick);
    return b;
  }
  // Mount the print-settings panel, the share row and the recent-sheets
  // strip once per page, above the first print action the page carries (or
  // into an explicit #pt-print-options mount).
  /* The page's first action surface in DOCUMENT order.

     Until 2026-09-22 buildPrintOptions() anchored on
     `firstEl([alphaPrint, practicePrint, namePrint, genPrint, designPrint,
     bannerPrint, puzzlePrint])` -- a hand-ordered preference list, which is not
     the order a visitor meets the page in. Two failures followed, both measured
     in a browser rather than read out of the source:

     1. On a page mounting several surfaces the panel was inserted above
        whichever of those ranked highest in the LIST, so it landed BELOW the
        row the visitor reaches first on 8 of the 27 EN families (44 pages once
        locale mirrors are counted) -- by 56px on coloring-page-maker and by
        1,097px on name-tracing, a paper control a thousand pixels under the
        button it governs.
     2. The list omitted searchPrint/cwPrint/scPrint entirely, so the three
        puzzle makers matched nothing, `anchor` resolved to null and the
        function returned at its first line -- taking the share row, the saved
        strip and the recent strip with it, since all four are mounted here.
        Those pages shipped 2026-09-19/20 with no print settings and no share
        row at all, and nothing could see it: every gate in this repo reads
        markup the engine had not written yet.

     Document order cannot drift from what the page renders the way a hand-kept
     list can, which is the actual repair -- adding three ids to the old list
     would have fixed today's pages and left the next surface to rediscover it. */
  function firstActionSurface() {
    const rows = [el.alphaPrint, el.practicePrint, el.namePrint, el.genPrint,
      el.designPrint, el.bannerPrint, el.puzzlePrint, el.searchPrint, el.cwPrint,
      el.scPrint, el.spPrint, el.bookPrint, el.genPicks]
      .filter(Boolean)
      .map((b) => b.closest(".bubble-actions, .pt-actions, .pt-preview-actions") || b);
    /* The character surface's own action row is built by selectChar(), which
       has not run when this is called, so #pt-panel stands in for it. It is
       also the container of that row, so the containment branch below keeps it
       either way. */
    if (el.panel) rows.push(el.panel);
    return rows.reduce((first, node) => {
      if (!first || node.contains(first)) return node;
      if (first === node || first.contains(node)) return first;
      return (first.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING) ? node : first;
    }, null);
  }
  function buildPrintOptions() {
    // An explicit mount is a page's own deliberate placement and still wins.
    const explicit = $("#pt-print-options");
    const anchor = explicit || firstActionSurface();
    if (!anchor) return;
    if (document.getElementById("pt-print-settings")) return;
    const wrap = document.createElement("div");
    wrap.className = "pt-print-tools";
    wrap.id = "pt-print-settings";

    /* The panel itself is built by printPrefs.js so the two standalone tools
       (monogram, cross-stitch) get the identical control set instead of no
       panel at all. Labels stay this engine's own strings -- nothing is
       translated at the module boundary. Every edit repaints the preview:
       without that the panel is a set of controls with no visible
       consequence, which is the report it was rebuilt for on 2026-09-13. */
    if (PP) wrap.appendChild(PP.buildPanel({ labels: PO, onChange: paintPaperPreview }));
    syncPuzzlePreviewMeta();

    if (explicit) explicit.appendChild(wrap);
    else anchor.parentNode.insertBefore(wrap, anchor);

    /* Share sits AFTER the sheet, not before it (audit 2026-09-13, question d).
       Print settings is a pre-print decision and stays above; sharing is a
       post-completion act, and it shipped 2026-09-12 above the sheet -- four
       full-width buttons asking a visitor to endorse something they had not
       seen yet, each of them visually heavier than the "Print this letter"
       button below. presetUrl() also serialises the generator's state, so on
       a hub before a letter is picked, or a name tool before a name is typed,
       the link being offered is the emptiest it will ever be. */
    const shareWrap = document.createElement("div");
    shareWrap.className = "pt-share-tools";
    shareWrap.id = "pt-share-tools";

    // The share row is share-core's (js/share/share-core.js buildShareRow),
    // the same builder the monogram and cross-stitch engines use, so the
    // three surfaces cannot drift. Labels are this engine's own strings.
    const UTGns = window.UltraTextGen;
    if (UTGns && UTGns.buildShareRow) {
      shareWrap.appendChild(UTGns.buildShareRow({
        className: "pt-share-row",
        url: () => presetUrl({ includeRoster: shareRosterOptIn }),
        surface: "printables",
        itemType: "printable",
        labels: { share: PO.share, shareImage: PO.shareImage, copyLink: PO.copyLink, linkCopied: PO.linkCopied, pinterest: PO.pinterest },
        // Only where the OS can actually take the file. Without that this
        // button downloads a PNG, which every printables sheet already offers
        // as "Download PNG" a few pixels above -- two labels, one action, and
        // no way for the visitor to tell which is which.
        onShareImage: (pngExportTarget() && UTGns.canShareFiles && UTGns.canShareFiles())
          ? () => { exportMode = "share"; if (!primaryPngExport()) exportMode = "download"; }
          : null,
        pinMedia: previewImageUrl,
        onShared: () => rememberSheet("share")
      }));
    } else if (!(window.UltraTextGen && window.UltraTextGen.buildShareRow)) {
      // Never fail silently. This branch means js/share/share-core.js did not
      // execute before this engine did -- almost always a tag-order change --
      // and the visible symptom is simply no share row, which looks identical
      // to a page that never had one. Say so (2026-09-13).
      console.warn("[printables] share-core.js has not loaded; the share row is not rendered. Check that /js/share/share-core.js is tagged before this engine.");
    }

    mountShareRosterOptIn(shareWrap);

    savedMount = document.createElement("div");
    savedMount.className = "pt-recent pt-saved-strip";
    savedMount.hidden = true;
    shareWrap.appendChild(savedMount);
    renderSaved();

    recentMount = document.createElement("div");
    recentMount.className = "pt-recent";
    recentMount.hidden = true;
    shareWrap.appendChild(recentMount);
    renderRecent();

    // After the sheet, and after the spoke's batch block when it has one, so
    // the order on a page is always: choose -> see -> get -> share.
    const after = $(".pt-spoke-batch") || el.panel || anchor;
    if (after && after.parentNode) after.parentNode.insertBefore(shareWrap, after.nextSibling);
    else wrap.appendChild(shareWrap);
  }
  /* Every sheet action writes a PDF; the browser print dialog is the fallback
     only (owner decision 2026-09-15).

     Until now each section carried BOTH a "Print ..." button and a "Save as
     PDF" button that worked by clicking it -- two buttons, one outcome, and
     the print dialog's own "Save as PDF" destination as a third route to the
     same file. The print path itself is unchanged and still runs when
     pdfFromWrap() cannot write the file (a tainted canvas on Safari); what
     goes away is the UI that offered it as a separate, equal choice.

     The buttons are CONVERTED IN PLACE rather than rewritten in the pages:
     the label lives in 102 page files across 8 languages in ~55 spellings
     ("Print the worksheet", "Print the sheet", "Print worksheet" are all the
     same action in English alone), so relabelling from this file's own i18n
     table both removes the print wording and settles that drift. No page
     HTML changes, so no locale page is "touched" for the parity, translation
     or em-dash gates. */
  function convertPrintButtonsToPdf() {
    [el.alphaPrint, el.practicePrint, el.namePrint, el.genPrint, el.designPrint, el.bannerPrint, el.puzzlePrint, el.searchPrint, el.cwPrint, el.scPrint, el.spPrint].filter(Boolean).forEach((btn) => {
      if (btn.dataset.ptPdf) return;
      btn.dataset.ptPdf = "1";
      btn.textContent = PO.savePdf;
      btn.classList.add("bubble-btn-primary");
      // A stale "Save as PDF" sibling from an earlier build would now be a
      // duplicate of the button beside it.
      const sib = btn.nextElementSibling;
      if (sib && sib.classList && sib.classList.contains("pt-pdf-btn")) sib.remove();
    });
    /* The alphabet and practice sheets get the Download PNG their siblings
       already have. Injected here rather than added to 57 page files: the
       button is identical on every one of them, and a runtime injection keeps
       this out of the parity, locale-translation and em-dash gates exactly as
       the 2026-09-15 relabelling did. Multi-sheet actions are deliberately
       excluded below -- a 36-page A-Z book is not a PNG. */
    [[el.alphaPrint, "alphabet_sheet", "pt-alphabet-png"], [el.practicePrint, "practice_sheet", "pt-practice-png"]].forEach((pair) => {
      const btn = pair[0];
      if (!btn || btn.dataset.ptPng) return;
      btn.dataset.ptPng = "1";
      const png = document.createElement("button");
      png.type = "button";
      png.className = "bubble-btn";
      // The id every other section's PNG button carries in page HTML, so this
      // one is addressable by the same convention even though it is injected.
      if (!document.getElementById(pair[2])) png.id = pair[2];
      png.textContent = T.downloadPng;
      png.addEventListener("click", () => { pngMode = true; btn.click(); });
      btn.insertAdjacentElement("afterend", png);
    });
    // The multi-sheet actions keep their own object ("all 7 levels", "the
    // A-Z + 0-9 book") and swap only the verb, per the owner's rule that
    // "Print all 7 levels" reads "Save all 7 levels".
    [el.bookPrint, el.genLadder, el.designLadder, el.searchLadder, el.scLadder].filter(Boolean).forEach((btn) => {
      if (btn.dataset.ptPdf) return;
      btn.dataset.ptPdf = "1";
      btn.textContent = saveVerbLabel(btn.textContent);
    });
  }
  /* Swap a print verb for this locale's own save verb, leaving the rest of
     the label alone. Both words come from this file's i18n table for the
     active locale -- nothing is translated here. Returns the label unchanged
     when the verb is not recognised, which is the safe direction: a label
     that still says "Print" is wrong but readable, an invented translation is
     neither. */
  function saveVerbLabel(label) {
    const text = String(label || "").trim();
    const verbs = PRINT_VERBS[LANG] || PRINT_VERBS.en;
    for (const verb of verbs) {
      const re = new RegExp("^" + verb.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i");
      if (re.test(text)) return text.replace(re, T.save);
    }
    return text;
  }
  // Delegated on document in the CAPTURE phase so it runs before the click
  // handler the section wired on the button itself, whichever order the two
  // were registered in.
  document.addEventListener("click", (e) => {
    const t = e.target;
    const btn = t && t.closest ? t.closest("[data-pt-pdf]") : null;
    if (btn) pdfMode = true;
  }, true);
  // A new press starts in download mode: a Share as image press that built no
  // sheet (an empty word list) must not turn the next Download PNG into a
  // share. The engine's own re-clicks are untrusted events and keep the mode.
  document.addEventListener("click", (e) => { if (e.isTrusted) exportMode = "download"; }, true);
  // printable_generate: the visitor typed something (count only, never the
  // text). Debounced per input, throttled so a long session is one event
  // per half minute at most.
  function wireGenerateEvents() {
    let last = 0;
    [["name_worksheet", el.nameInput], ["generator_sheet", el.genInput], ["design", el.designInput], ["banner", el.bannerInput], ["puzzle", el.puzzleInput]].forEach((pair) => {
      const input = pair[1];
      if (!input) return;
      let timer = null;
      input.addEventListener("input", () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          const now = Date.now();
          if (now - last < 30000) return;
          last = now;
          trackPrintableEvent("printable_generate", { printable_sheet: pair[0] });
        }, 1500);
      });
    });
    const roster = primaryRoster();
    if (roster && !fixedWordSet()) {
      let t2 = null;
      roster.addEventListener("input", () => { clearTimeout(t2); t2 = setTimeout(() => writeRosterFor(roster, roster.value), 800); });
    }
  }

  function downloadCanvas(canvas, filename, sheet) {
    const mode = exportMode;
    exportMode = "download";
    canvas.toBlob((blob) => {
      if (!blob) return;
      if (mode === "share") {
        shareBlob(blob, filename, sheet);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      trackPrintable("download_png", sheet);
      rememberSheet(sheet);
    }, "image/png");
  }

  // Share a rendered sheet as a PNG file through the native share sheet,
  // with the preset link riding along as text. share-core owns the act
  // (js/share/share-core.js shareImageBlob); a plain download is the fallback
  // if the module is somehow absent.
  async function shareBlob(blob, filename, sheet) {
    rememberSheet(sheet);
    const UTGns = window.UltraTextGen;
    if (UTGns && UTGns.shareImageBlob) {
      await UTGns.shareImageBlob(blob, { filename: filename, title: document.title, text: presetUrl(), surface: "printables", itemType: "printable" });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Small, low-contrast site credit near the bottom edge — the same
  // sheet-like-printable convention used elsewhere in this engine (print
  // titles, other PNG exports). Not drawn for RENDER === "glyph" (cursive/
  // calligraphy pages): those are typed-word art the visitor downloads to
  // use as-is, not a practice/coloring sheet, so they stay clean by design.
  /* The credit on an exported PNG: the page path as text, and the same URL as
     a QR code beside it.

     A PNG cannot carry a link — that is the whole reason the QR is here
     rather than only in the PDF. An image forwarded to a colleague, or
     printed and handed to a class, has no other route back to the tool than
     retyping what it says, and the QR removes that step for anyone holding a
     phone. Scaled off the canvas rather than fixed, because this same
     function signs a 1024px square letter and a 1600x520 word strip. */
  /* Height of the credit strip appended below a sheet that fills its own
     canvas edge to edge.

     drawCredit() puts the QR in the bottom-right CORNER, which is right for a
     single big glyph but lands on the furniture of a full sheet: on the
     coloring sheet the corner box (x 838-958, y 1238-1358) covers the end of
     the Date rule and two symbols of the bottom border row. So those sheets
     get a strip below them instead, which is also what the PRINTED page looks
     like -- attachCredit() appends its credit block beneath the sheet rather
     than inside it. 170 clears the 162 units drawCredit reserves (a 120 QR
     plus its 42 pad) with a little air above. */
  const PNG_CREDIT_BAND = 170;
  const PNG_CREDIT_MIN_W = 660; // fits a banner page URL in 22px

  const CREDIT_FONT = "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
  function drawCredit(ctx, w, h, light) {
    const url = creditUrl();
    const qrNs = qrModule();
    /* Floored at 120px, from the print case rather than from taste. A credit
       URL is a version-5 symbol: 37 modules plus an 8-module quiet zone is 45
       across, and a phone needs about 0.5mm per module. A 1024px sheet
       printed 8in wide therefore needs 45 * 0.0197in * 1024 / 8 = 113px of
       QR, so 120 leaves a little room. The 7% term only matters on a canvas
       larger than ~1700px, where it takes over from the floor. */
    const qrSize = Math.max(120, Math.round(Math.min(w, h) * 0.07));
    const pad = Math.round(qrSize * 0.35);
    let drewQr = false;
    if (qrNs) {
      drewQr = qrNs.drawQrOnCanvas(ctx, url, w - qrSize - pad, h - qrSize - pad, qrSize, {
        dark: light ? "#7d8494" : INK,
        light: "#ffffff"
      });
    }
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    /* The credit is an address to be READ and retyped, not a specimen, so on a
       glyph-mode page it does not take the page's own face. OUT-06 made FONT a
       joined school hand on the cursive pages and a blackletter on the
       calligraphy ones, and a URL set in blackletter cannot be retyped off
       paper -- which is the whole job this line has when the QR is out of
       reach. The same holds where the letterform picker swaps FONT for a
       display face (graffiti). Every other family keeps the face it had. */
    ctx.font = (light ? "18px " : "22px ") + (RENDER === "glyph" || CHAR_STYLES ? CREDIT_FONT : FONT);
    ctx.fillStyle = light ? "#c9ced8" : "#aeb4c0";
    // The page path, not just the domain: a sheet that gets forwarded should
    // open the same tool (2026-09-10 share pass). It stays centred on the
    // canvas rather than moving to make room for the QR — the QR sits in the
    // corner, and re-centring the text on the remaining width would shift the
    // credit line on every existing export for no gain.
    ctx.fillText(siteCredit(), w / 2, h - 24);
    ctx.restore();
    return drewQr;
  }

  /* ---------------------------------------------------------------
     Canvas outlines: the one rule, so a PNG cannot drift from its sheet
     ---------------------------------------------------------------
     outlineSVG() draws every hollow letter at font-size 210 with
     stroke-width STROKE and paint-order="stroke". Two things follow from
     that, and a canvas export has to reproduce BOTH or it stops being the
     sheet it previews:

       1. The width is a RATIO of the type, not of the canvas. STROKE is
          quoted against font-size 210, so at canvas font size F the
          equivalent is F * STROKE / 210.
       2. paint-order="stroke" puts the stroke UNDER the fill, so only its
          outer half is visible and the counters stay open. Canvas has no
          paint-order: the same result is a stroke pass followed by a fill
          pass on top. This is exactly what the build-time preview renderer
          (a cairosvg script, retired 2026-09-23 for a capture of this
          engine's own PDF) already did, which is why its PNGs were right
          while these were not.

     Shipped 2026-09-10 and found 2026-09-13: letterPNG used a fixed 4.5% of
     the CANVAS size against a 66% font size (6.8% of the type, 3.6x the
     alphabet-coloring sheet's 1.9%) and stroked OVER the fill, doubling the
     visible band again. Measured on letter A: 9.35% dark pixels against the
     preview's 1.83% on a larger glyph, about 10x the ink. The download was a
     solid black letter with a sliver of white in it -- not a coloring page.
     wordPNG (6%), the design sheet (STROKE as raw px) and the puzzle strip
     (6%) all carried a version of the same divergence.

     Every canvas outline in this file goes through these two functions. */
  const OUTLINE_SVG_FONT = 210;   // outlineSVG()'s font-size: the unit STROKE is quoted in
  // wordOutlineSVG() draws at font-size 150 with stroke-width 3 (2% of the
  // type). Restated in outlineSVG's 210 units so both go through one helper.
  const WORD_OUTLINE_STROKE = 3 / 150 * OUTLINE_SVG_FONT;   // 4.2

  function outlineLineWidth(fontSizePx, strokeUnits) {
    const units = strokeUnits == null ? STROKE : strokeUnits;
    return Math.max(1, fontSizePx * units / OUTLINE_SVG_FONT);
  }

  // paint-order="stroke" on a canvas: stroke first, fill over it. opts:
  // strokeWidth (in outlineSVG units) / strokeColor / fill / hollow (skip the
  // fill entirely -- a transparent sticker export keeps a real hole, so both
  // halves of the stroke read as ink and the outer silhouette still matches).
  function paintOutlineText(ctx, text, x, y, fontSizePx, opts) {
    const o = opts || {};
    ctx.lineJoin = "round";
    ctx.lineWidth = outlineLineWidth(fontSizePx, o.strokeWidth);
    ctx.strokeStyle = o.strokeColor || INK;
    // maxWidth condenses a run that would leave the canvas; undefined is no limit.
    ctx.strokeText(text, x, y, o.maxWidth);
    if (!o.hollow) {
      ctx.fillStyle = o.fill || "#ffffff";
      ctx.fillText(text, x, y, o.maxWidth);
    }
  }

  // Single character -> square PNG.
  function letterPNG(ch) {
    withFont(() => {
      const size = 1024;
      const canvas = document.createElement("canvas");
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      if (RENDER === "dots") {
        // Same generous ~9% margin as singleDotSVG so number labels near the
        // box edges (e.g. a wide M/W) don't clip against the canvas edge.
        const pad = Math.round(size * 0.0875);
        drawDotWordCanvas(ctx, dotCase(ch), dotPageState.level, { x: pad, y: pad, w: size - pad * 2, h: size - pad * 2 }, CFG.dotHint !== false, dotPageState.numbers);
        drawCredit(ctx, size, size);
        downloadCanvas(canvas, PNG_PREFIX + "-" + charSlug(ch) + "-" + dotPageState.level + (dotPageState.numbers ? "" : "-no-numbers") + ".png", "character");
        return;
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      const glyph = RENDER === "glyph"
        ? (/[0-9]/.test(ch) ? renderGlyph(ch.toLocaleUpperCase(CASE_LOCALE)) : (renderGlyph(ch.toLocaleUpperCase(CASE_LOCALE)) + renderGlyph(ch.toLocaleLowerCase(CASE_LOCALE))))
        : ch;
      let letterFs = Math.round(size * (RENDER === "glyph" ? 0.4 : 0.66));
      ctx.font = FONT_WEIGHT + " " + letterFs + "px " + FONT;
      // A script face's loops and wide pairs can reach past the square: shrink to keep them on it.
      const ink = ctx.measureText(glyph);
      const reach = Math.max(ink.actualBoundingBoxAscent, ink.actualBoundingBoxDescent,
        ink.actualBoundingBoxLeft, ink.actualBoundingBoxRight);
      if (reach > size * 0.46) {
        letterFs = Math.floor(letterFs * size * 0.46 / reach);
        ctx.font = FONT_WEIGHT + " " + letterFs + "px " + FONT;
      }
      if (RENDER === "outline" || TRACEABLE) {
        paintOutlineText(ctx, glyph, size / 2, size * 0.5, letterFs);
        /* The PNG is the one artifact that leaves the site, so a stencil
           downloaded as an image has to carry its bridges too. The ink box is
           read from measureText under the SAME textAlign/textBaseline the
           glyph was drawn with, so this needs no assumption about where
           "middle" puts the em box -- it maps ink box to ink box exactly as
           the SVG path does. */
        if (stencilOn()) {
          const geo = stencilMask(glyph);
          if (geo) {
            const mm = ctx.measureText(glyph);
            const dst = {
              x: size / 2 - mm.actualBoundingBoxLeft,
              y: size * 0.5 - mm.actualBoundingBoxAscent,
              w: mm.actualBoundingBoxLeft + mm.actualBoundingBoxRight,
              h: mm.actualBoundingBoxAscent + mm.actualBoundingBoxDescent
            };
            ctx.fillStyle = "#ffffff";
            stencilRects(geo, dst, outlineLineWidth(letterFs)).forEach((r) => {
              ctx.fillRect(r.x, r.y, r.w, r.h);
            });
          }
        }
      } else {
        ctx.fillStyle = INK;
        ctx.fillText(glyph, size / 2, size * 0.54);
      }
      drawCredit(ctx, size, size, RENDER === "glyph");
      const finish = () => downloadCanvas(canvas, PNG_PREFIX + "-" + charSlug(ch) + ".png", "character");
      /* The stroke-direction switch is on the single-letter pages now, so the
         download carries it like the sheet does. The canvas drew this glyph on
         textBaseline "middle"; the overlay is placed on the alphabetic baseline
         that put it on, read back from the canvas itself. */
      if (RENDER === "outline" && strokeOverlayOn() && hasStrokes(ch)) {
        // H has a flat foot, so its ink descent below "middle" IS the distance to the baseline.
        const baseY = size * 0.5 + ctx.measureText("H").actualBoundingBoxDescent;
        if (isFinite(baseY)) {
          strokeOverlayImage(ch, size, size, letterFs, 0, baseY, "alphabetic")
            .then((img) => { if (img) ctx.drawImage(img, 0, 0, size, size); finish(); })
            .catch(finish);
          return;
        }
      }
      finish();
    });
  }

  /* PR-10, second half: carry the stroke-order overlay into the PNG.

     strokeDirectionData.js has shipped on 13 pages since 2026-09-05 and
     addWordStrokeOverlay() draws it into SVG only, so the numbered start dots
     and arrows were on the screen and on the printed sheet and absent from
     the PNG -- the one artifact that leaves the site. Those 13 pages were all
     name or word tools, so the WORD export came first. The single-character
     export followed once /printables/letter-tracing/ became a page that both
     renders one character and loads the stroke data.

     The overlay is rasterised from the engine's OWN addWordStrokeOverlay()
     rather than redrawn against Canvas primitives. A second copy of that
     geometry would drift from the first, which is the failure this file
     documents in four other places, and the SVG path data is the only source
     of the stroke shapes anyway. */
  // `totalW` is the box the word is CENTRED IN, which is the canvas unless the
  // caller left-aligned the word inside a narrower one; the SVG is still the
  // full `width` so the overlay lands where the canvas drew the letters.
  function strokeOverlayImage(word, width, height, fontSize, spacingPx, anchorY, mode, opts, totalW) {
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("xmlns", SVGNS);
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    addWordStrokeOverlay(svg, word, fontSize, spacingPx, anchorY, mode || "central",
                         totalW == null ? width : totalW, opts);
    if (!svg.querySelector("path")) return Promise.resolve(null);
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    return new Promise((res) => {
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); res(img); };
      // A failed overlay must not cost the visitor the sheet itself.
      img.onerror = () => { URL.revokeObjectURL(url); res(null); };
      img.src = url;
    });
  }

  // A word / name -> wide PNG. opts (all optional — the name-style designer
  // path): font / spacing / fill / strokeColor / solid / transparent.
  function wordPNG(text, opts) {
    const o = opts || {};
    const fam = o.font || FONT;
    const spacingEm = (o.spacing != null ? o.spacing : LETTER_SPACING) + spacingBoost;
    withFont(() => {
      const out = RENDER === "glyph" ? renderGlyph(text) : text;
      /* The canvas is the preview's own box, scaled. It used to be a fixed
         1600x520 whatever the word was, so "I" previewed square and exported
         as a wide banner with the letter adrift in it, and a set of name cards
         came out with letters differing in size by a third because the ink
         filled between 60.6% and 90.5% of a constant canvas. Audit
         2026-09-17, R-009.

         Scaling by HEIGHT rather than width is what makes the letters one
         size across a set: the type is WORD_OUTLINE_FS * PNG_SCALE in every
         export, and only the canvas gets wider for a longer name. */
      const g = wordOutlineGeom(out, fitToOwnInk(o, out));
      const PNG_SCALE = 2.6;                       // 150 -> 390px type
      const width = Math.round(g.w * PNG_SCALE);
      const height = Math.round(g.vh * PNG_SCALE);
      const canvasH = o.transparent ? height : height + PNG_CREDIT_BAND;
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = canvasH;
      const ctx = canvas.getContext("2d");
      if (!o.transparent) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, canvasH);
      }
      ctx.textAlign = "center";
      ctx.lineJoin = "round";
      const fontSize = g.fontSize * PNG_SCALE;
      ctx.font = FONT_WEIGHT + " " + fontSize + "px " + fam;
      // Match the on-screen/print letter spacing (em fraction of the font size).
      if (spacingEm && "letterSpacing" in ctx) ctx.letterSpacing = (fontSize * spacingEm) + "px";
      /* The SVG anchors on dominant-baseline="central", which aligns the
         FONT's em box rather than the alphabetic baseline, so the canvas has
         to be told where that put the baseline instead of guessing with
         textBaseline="middle". */
      // g.vy is below 0 when the box grew upward for tall ink.
      const anchorY = (g.anchorY - g.vy) * PNG_SCALE;
      const central = centralBaselineY(anchorY, fontSize, fam);
      ctx.textBaseline = central == null ? "middle" : "alphabetic";
      const baseY = central == null ? anchorY : central;
      if (o.solid) {
        ctx.fillStyle = g.fill;
        ctx.fillText(out, width / 2, baseY);
        if (g.stroke && g.stroke !== "none" && g.strokeWidth) {
          ctx.lineWidth = g.strokeWidth * PNG_SCALE;
          ctx.strokeStyle = g.stroke;
          ctx.strokeText(out, width / 2, baseY);
        }
      } else if (RENDER === "outline" || TRACEABLE) {
        /* Hollow outline, matching wordOutlineSVG(). Both take their colour
           and weight from wordOutlineGeom now: each function used to carry its
           own fallback, and they disagreed -- the preview stroked #8b93a7 and
           this export stroked INK from the same control state, so a mid-grey
           outline on screen downloaded near-black (R-008). On a transparent
           canvas a white interior would read as a white slab, so the fill is
           skipped and the interior stays a real hole. */
        ctx.lineWidth = Math.max(1, g.strokeWidth * PNG_SCALE);
        ctx.strokeStyle = g.stroke === "none" ? INK : g.stroke;
        ctx.strokeText(out, width / 2, baseY);
        if (!o.transparent) {
          ctx.fillStyle = g.fill;
          ctx.fillText(out, width / 2, baseY);
        }
      } else {
        ctx.fillStyle = INK;
        ctx.fillText(out, width / 2, baseY);
      }
      if (!o.transparent) drawCredit(ctx, width, canvasH, RENDER === "glyph");
      const finish = () => downloadCanvas(canvas, PNG_PREFIX + "-" + (slugify(text) || "word") + ".png", "word");
      if (RENDER === "outline" && strokeOverlayOn()) {
        /* baseY is the ALPHABETIC baseline whenever the face could be measured,
           so the overlay is anchored on it, not on the central anchor: passing
           it with the default "central" mode put every start dot and arrow a
           third of a letter below the letters of the name it numbers. */
        strokeOverlayImage(out, width, canvasH, fontSize, spacingEm ? fontSize * spacingEm : 0, baseY,
                           central == null ? "central" : "alphabetic")
          .then((img) => { if (img) ctx.drawImage(img, 0, 0, width, canvasH); finish(); })
          .catch(finish);
      } else {
        finish();
      }
    }, o.font ? String(o.font).split(",")[0].trim().replace(/^['"]|['"]$/g, "") : null);
  }

  /* ---------------------------------------------------------------
     Print surface
     --------------------------------------------------------------- */

  // js/printables/printablePdf.js is fetched the first time a PDF is asked
  // for, never on page load: the writer is only needed by the visitors who
  // click Save as PDF, and the sheet engines stay the size they are.
  let pdfModulePromise = null;
  function loadPdfModule() {
    if (window.UltraTextGen && window.UltraTextGen.pdf) return Promise.resolve(window.UltraTextGen.pdf);
    if (pdfModulePromise) return pdfModulePromise;
    pdfModulePromise = new Promise((resolve, reject) => {
      const sc = document.createElement("script");
      sc.src = "/js/printables/printablePdf.js";
      sc.async = true;
      sc.onload = () => resolve(window.UltraTextGen && window.UltraTextGen.pdf);
      sc.onerror = () => { pdfModulePromise = null; reject(new Error("pdf module failed to load")); };
      document.head.appendChild(sc);
    });
    return pdfModulePromise;
  }
  /* Sheets whose subject is a letter set, not the typed text. Named only by
     the typed name, the single-letter, A-Z and practice sheets all saved as
     block-luna.pdf beside the name sheet, and the browser numbered them
     (1), (2). They lead with their kind; the name, when there is one, is
     the suffix it personalises them with. */
  const LETTER_SHEETS = { character: 1, alphabet_sheet: 1, alphabet_tiled: 1, alphabet_book: 1, practice_sheet: 1 };
  /* The file is named after what it holds. Three cases used to come out
     wrong: a class set took the one typed name ("tracing-zoe-jose.pdf" for
     five children); a word list took nothing ("handwriting-generator-sheet.pdf"
     for five spelling words, "spelling-spelling-worksheet.pdf" with the slug
     twice); and the kind repeated the prefix whenever the sheet id began with
     it. Only the file name changes; nothing in the PDF does. */
  function listFileStem(words) {
    const clean = words.map((w) => slugify(String(w).replace(/[=:].*$/, "").trim())).filter(Boolean);
    if (!clean.length) return "";
    const head = clean.slice(0, 2).join("-");
    return clean.length > 2 ? head + "-plus-" + (clean.length - 2) : head;
  }
  function filenameKind(sheet) {
    let kind = (sheet || "sheet").replace(/_/g, "-");
    if (kind === PNG_PREFIX) return "";
    if (kind.indexOf(PNG_PREFIX + "-") === 0) kind = kind.slice(PNG_PREFIX.length + 1);
    return kind;
  }
  function pdfFilenameFrozen(sheet) {
    const input = primaryInput();
    const base = input && input.value.trim() ? slugify(input.value.trim()) : "";
    const kind = (sheet || "sheet").replace(/_/g, "-");
    if (sheet && LETTER_SHEETS[sheet]) return PNG_PREFIX + "-" + kind + (base ? "-" + base : "") + ".pdf";
    return PNG_PREFIX + "-" + (base || kind) + ".pdf";
  }
  function pdfFilename(sheet) {
    // The frozen block-letters page keeps every output exactly as it was.
    if (BATCH_FROZEN) return pdfFilenameFrozen(sheet);
    const join = (parts) => parts.filter(Boolean).join("-") + ".pdf";
    const kind = filenameKind(sheet);
    const roster = primaryRoster();
    const rosterWords = !!roster && rosterIsWordList(roster);
    const entries = roster ? rosterNames(roster) : [];
    // A class set: one sheet per child.
    if (roster && !rosterWords && entries.length >= 2) return join([PNG_PREFIX, kind, "class-of-" + entries.length]);
    // A word list: the handwriting generator's list, or a word tool's box.
    const listBox = firstEl([el.spInput, el.searchInput, el.cwInput, el.scInput].filter((x) => x && x.value.trim()));
    // Spelling names the file from the words it prints, not the entries it
    // reported as left out.
    const words = rosterWords && entries.length ? entries
      : (listBox && listBox === el.spInput && spListNs() ? spParse().words.map((w) => w.word)
        : (listBox ? carriedWordList() : []));
    const listStem = words.length ? listFileStem(words) : "";
    if (listStem && !(LETTER_SHEETS[sheet])) return join([PNG_PREFIX, listStem]);
    const input = primaryInput();
    const base = input && input.value.trim() ? slugify(input.value.trim()) : "";
    if (sheet && LETTER_SHEETS[sheet]) return join([PNG_PREFIX, kind, base]);
    return join([PNG_PREFIX, base || kind]);
  }
  // Rasterise the mounted print surface and write the PDF. Resolves true on
  // success; false means "use the print dialog instead" (module missing,
  // an unsupported browser, a tainted canvas on Safari).
  /* One canvas for the whole sheet, not one per page: a PNG of a worksheet
     is the worksheet, so pagination is deliberately defeated by handing the
     rasteriser a page height nothing can exceed. Returns false when the
     writer cannot run (a tainted canvas on Safari), and the caller then falls
     back to the same PDF hint every other export path uses -- rather than
     failing silently, which looks exactly like a button that does nothing. */
  /* Chromium and Safari both refuse a canvas dimension past 32,767px, and a
     refused canvas comes back unusable rather than throwing where you can see
     it. Held just under. */
  const MAX_CANVAS_PX = 32000;

  function stitchCanvases(pages) {
    const w = Math.max(...pages.map((c) => c.width));
    const h = pages.reduce((t, c) => t + c.height, 0);
    const out = document.createElement("canvas");
    out.width = w; out.height = h;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    let y = 0;
    pages.forEach((c) => { ctx.drawImage(c, 0, y); y += c.height; });
    return out;
  }

  async function pngFromWrap(wrap, sheet, share) {
    let P = null;
    try { P = await loadPdfModule(); } catch (err) { return false; }
    if (!P || !P.supported()) return false;
    const full = paperFull();
    const marginIn = PP ? PP.marginIn() : 0.5;
    const widthPx = Math.round((full.w - 2 * marginIn) * 96);
    document.body.classList.add("pt-pdf-rendering");
    document.body.classList.toggle("pt-ink-saver", printPrefs.ink === "saver");
    document.body.classList.toggle("pt-high-contrast", printPrefs.ink === "contrast");
    el.printRoot.style.width = widthPx + "px";
    let pages = null;
    try {
      /* The page height has to be the real content height, measured INSIDE
         the rendering state -- the print surface is display:none outside it
         and every rectangle reads zero. It cannot simply be a large number:
         renderPages allocates a canvas pageHeightPx * scale tall in every
         branch, so asking for 100000 asked Chromium for a 200,000px canvas,
         which it refuses. That failed silently and returned no pages, which
         is indistinguishable from a button that does nothing.
         For a sheet built from explicit page units (the tiled alphabet) the
         tallest unit is the page height; for ordinary flow content it is the
         whole wrap, which yields exactly one canvas. */
      // The rows take their box from the page, so they are composed HERE --
      // the surface is display:none outside this state and every rectangle
      // reads zero, which is the same reason contentH is measured here.
      layoutPracticeRows(wrap);
      const units = wrap.querySelectorAll(PT_PAGE_UNITS);
      let contentH = 0;
      if (units.length) units.forEach((u) => { contentH = Math.max(contentH, Math.ceil(u.getBoundingClientRect().height)); });
      else contentH = Math.ceil(wrap.getBoundingClientRect().height);
      const maxH = Math.floor(MAX_CANVAS_PX / renderScale());
      const pageHeightPx = Math.max(200, Math.min(contentH, maxH));
      pages = await P.renderPages(wrap, { widthPx: widthPx, pageHeightPx: pageHeightPx, scale: renderScale() });
    } catch (err) {
      pages = null;
    } finally {
      document.body.classList.remove("pt-pdf-rendering");
      document.body.classList.remove("pt-ink-saver");
      document.body.classList.remove("pt-high-contrast");
      el.printRoot.style.width = "";
    }
    if (!pages || !pages.length) return false;
    /* The tiled alphabet ("bulletin board" sizes) renders explicit .pt-tile-page
       units, so it comes back as several canvases however tall a page we ask
       for. Taking pages[0] would hand the visitor a PNG missing most of its
       letters and say nothing, so the pages are stitched into one tall image
       instead -- which is what a PNG of a multi-page sheet is. */
    const stitchedH = pages.reduce((t, c) => t + c.height, 0);
    if (pages.length > 1 && stitchedH > MAX_CANVAS_PX) return false;
    const canvas = pages.length === 1 ? pages[0] : stitchCanvases(pages);
    await new Promise((resolve) => {
      canvas.toBlob((blob) => {
        if (!blob) { resolve(); return; }
        // Same name as the PDF of this sheet, which already says what it holds
        // and never repeats the slug ("word-search-word-search.png").
        const filename = BATCH_FROZEN
          ? PNG_PREFIX + "-" + sheet.replace(/_/g, "-") + ".png"
          : sheetPdfName(sheet).replace(/\.pdf$/, ".png");
        // share-core records the share, so no download row here.
        if (share) { shareBlob(blob, filename, sheet); resolve(); return; }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        trackPrintable("download_png", sheet);
        rememberSheet(sheet);
        resolve();
      }, "image/png");
    });
    return true;
  }

  async function pdfFromWrap(wrap, sheet) {
    let P = null;
    try { P = await loadPdfModule(); } catch (err) { return false; }
    if (!P || !P.supported()) return false;
    // The PDF knows its exact sheet, so it lays out on the real page box
    // (paper minus the chosen margin), not the conservative "auto" area the
    // tile layout budgets for unknown paper. That is what the print dialog
    // gives the same sheet, so the file and the printout paginate alike.
    const full = paperFull();
    const marginIn = parseFloat(MARGINS[printPrefs.margin] || MARGINS.normal) || 0.5;
    const area = { w: full.w - 2 * marginIn, h: full.h - 2 * marginIn };
    const widthPx = Math.round(area.w * 96);
    const pageHPx = Math.round(area.h * 96);
    document.body.classList.add("pt-pdf-rendering");
    document.body.classList.toggle("pt-ink-saver", printPrefs.ink === "saver");
    document.body.classList.toggle("pt-high-contrast", printPrefs.ink === "contrast");
    el.printRoot.style.width = widthPx + "px";
    let pages = null;
    let links = [];
    try {
      layoutPracticeRows(wrap);
      pages = await P.renderPages(wrap, { widthPx: widthPx, pageHeightPx: pageHPx, scale: renderScale() });
      // Measure the credit blocks HERE, inside the rendering state: the print
      // surface is display:none the moment pt-pdf-rendering comes off, and
      // every rectangle then reads zero. The rects are computed by the PDF
      // module's own rectOnCanvas, against the placement it recorded while
      // rasterising — the alternative is reimplementing its page-cut logic
      // out here, which is the drift this file keeps paying for elsewhere.
      if (pages && P.rectOnCanvas) {
        const credits = $$(".pt-credit", wrap);
        pages.forEach((canvas, i) => {
          credits.forEach((credit) => {
            const rect = P.rectOnCanvas(canvas, credit);
            if (rect) links.push({ page: i, rect: rect, url: creditUrl() });
          });
        });
      }
    } catch (err) {
      pages = null;
    } finally {
      document.body.classList.remove("pt-pdf-rendering");
      document.body.classList.remove("pt-ink-saver");
      document.body.classList.remove("pt-high-contrast");
      el.printRoot.style.width = "";
    }
    if (!pages || !pages.length) return false;
    try {
      /* A multi-page PDF gets an outline, derived from the page units' own
         headings rather than passed in by each caller: renderPages records
         which element produced each canvas, so the 36-page A-Z book names its
         letters and the level ladders name their levels without any of them
         having to know about bookmarks. A single-page file gets none -- an
         outline with one entry is clutter. */
      const marks = [];
      if (pages.length > 1) {
        pages.forEach((c, i) => {
          const src = c.ptPlacement && c.ptPlacement.mode === "explicit" && c.ptPlacement.el;
          if (!src) return;
          /* A flashcard page carries several headings, so the bookmark names
             all of them: the first in full, then each further card's last
             word, giving "Dot-to-dot letter A · B" rather than a list of
             four near-identical sentences -- or, worse, only the first card,
             which makes half the book unreachable from the outline. */
          const hs = [...src.querySelectorAll(".bubble-print-title, .pt-sheet-title, h2, h3")]
            .map((h) => h.textContent.trim()).filter(Boolean);
          if (!hs.length) return;
          const rest = hs.slice(1).map((t) => t.split(/\s+/).pop());
          marks.push({ page: i, title: rest.length ? hs[0] + " \u00b7 " + rest.join(" \u00b7 ") : hs[0] });
        });
      }
      const blob = await P.fromCanvases(pages, {
        paperIn: full,
        marginIn: { x: marginIn, y: marginIn },
        title: document.title,
        links: links,
        bookmarks: marks
      });
      P.download(blob, sheetPdfName(sheet));
    } catch (err) {
      return false;
    }
    trackPrintable("download_pdf", sheet);
    trackPrintableEvent("printable_output", { printable_action: "pdf_saved", printable_sheet: sheet || "sheet", printable_pages: pages.length });
    return true;
  }

  // Every rendered copy of the PDF fallback hint, so the reveal reaches the
  // one on screen whichever section mounted it.
  const pdfHints = [];
  let pdfFellBack = false;
  function makePdfHint() {
    const p = document.createElement("p");
    p.className = "pt-pdf-hint";
    p.textContent = T.pdfHint;
    p.hidden = !pdfFellBack;
    pdfHints.push(p);
    return p;
  }
  function markPdfFallback() {
    pdfFellBack = true;
    pdfHints.forEach((p) => { p.hidden = false; });
  }

  /* The dialog path lays out under @media print, which is a different box
     from the screen. beforeprint fires with those rules applied, so the rows
     are composed against the paper rather than against the last thing the
     screen happened to be. */
  let practiceBeforePrintBound = false;
  function bindPracticeBeforePrint() {
    if (practiceBeforePrintBound || !(RULED_ROWS || physicalBandMm())) return;
    practiceBeforePrintBound = true;
    window.addEventListener("beforeprint", () => {
      if (el.printRoot) layoutPracticeRows(el.printRoot);
    });
  }

  function printWrap(titleText, bodyNode, sheet) {
    bindPracticeBeforePrint();
    /* The PNG button works by re-clicking the section's own PDF button, and
       that button carries [data-pt-pdf], whose capture-phase handler sets
       pdfMode on the way through. So both flags are set on a PNG click and
       the precedence is stated here rather than left to branch order. */
    const wantPng = pngMode;
    const wantPdf = pdfMode && !wantPng;
    pdfMode = false;
    pngMode = false;
    /* "Share as image" reaches a DOM-rendered sheet through this PNG path, not
       through downloadCanvas(), so the export mode is read and reset here
       too. Read now: rasterising below is asynchronous. */
    const shareAsImage = wantPng && exportMode === "share";
    if (wantPng) exportMode = "download";
    /* Only a real print attempt counts as "print". Until 2026-09-15 this line
       sat above the pdfMode read and fired for PDF clicks too -- the PDF
       button works by invoking this same path -- so `print` counted prints
       plus every Save as PDF, which is the exact split register #111 exists
       to read. `download_pdf` (pdfFromWrap) and the dialog outcomes carry the
       PDF side. Now that the UI offers no print button, a `print` event means
       the PDF writer handed off to the dialog: a fallback rate, which is the
       number worth watching. */
    if (!wantPdf && !wantPng) trackPrintable("print", sheet);
    rememberSheet(sheet);
    if (!el.printRoot) { applyPageStyle(); window.print(); removePageStyle(); return; }
    el.printRoot.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "bubble-print-wrap";
    // The one-figure sheets fill the page by flexing rather than by a
    // computed figure height. Marked here because CSS cannot ask "does this
    // wrap contain a single-character print".
    if (sheet === "character") wrap.classList.add("pt-fill-page");
    wrap.appendChild(bodyNode);
    if (titleText) {
      const h = document.createElement("h2");
      h.className = "bubble-print-title";
      h.textContent = titleText;
      /* renderPages rasterises explicit page units and drops everything
         outside them, so on a job that is exactly one page the title has to
         live inside the unit or it prints from the dialog and is missing
         from the PDF. Scoped to the single-unit case on purpose: a multi-page
         job's title placement is unchanged, so no existing PDF moves. */
      const units = $$(PT_PAGE_UNITS, wrap).filter((u) => !u.parentElement.closest(PT_PAGE_UNITS));
      if (units.length === 1) units[0].insertBefore(h, units[0].firstChild);
      else {
        /* On a job of SEVERAL page units the title is chrome the PDF never
           carries: printablePdf.js rasterises each explicit unit and drops
           everything outside them, so the two export paths disagreed about
           this one element. That was invisible while the units overflowed;
           once a unit is exactly one page tall, the title's height ahead of
           the first one pushes that unit's tail over the boundary -- measured
           on the 7-level ladder through the print dialog, sheet 1's credit
           block and QR landed alone on an 8th page. Hidden in print, and
           never for a job with ONE unit (the title sits inside it and does
           print) nor for a wrap with NO units (the writer cuts the wrap
           itself, so the title is the document's own heading).
           Nothing is lost: every sheet carries its own credit line and URL. */
        if (units.length > 1) h.classList.add("is-multipage-label");
        wrap.insertBefore(h, wrap.firstChild);
      }
    }
    // Size the sheet to the paper the visitor chose, then sign it. Both have
    // to happen before anything measures or rasterises the surface.
    applySheetMetrics(el.printRoot);
    const creditedPages = attachCredit(wrap);
    if (bodyNode.dataset && bodyNode.dataset.ptPageNumbers) numberCreditPages(creditedPages);
    el.printRoot.appendChild(wrap);
    layoutPracticeRows(wrap);

    /* Download PNG for the sheets that have no canvas builder of their own
       (the A-Z alphabet sheet and the practice sheet). Every other section
       rasterises a word or a letter it drew itself; these two only ever
       existed as DOM handed to printWrap, which is why they shipped as the
       only two jobs on the site offering one output where their siblings
       offer two. The rasteriser that writes the PDF turns the same DOM into
       a canvas, so the PNG comes from it rather than from a second drawing
       path that could drift from the printed sheet. */
    if (wantPng) {
      pngFromWrap(wrap, sheet, shareAsImage).then((ok) => {
        el.printRoot.innerHTML = "";
        if (!ok) { markPdfFallback(); showToast(PO.pdfToast); }
      });
      return;
    }

    // Save as PDF writes the file itself (printablePdf.js); the browser's
    // print dialog is the fallback, with the destination named in a toast.
    if (wantPdf) {
      pdfFromWrap(wrap, sheet).then((ok) => {
        if (ok) { el.printRoot.innerHTML = ""; return; }
        markPdfFallback();
        showToast(PO.pdfToast);
        openPrintDialog(sheet, true);
      });
      return;
    }
    openPrintDialog(sheet, false);
  }

  /* Everything the printed page must not carry, hidden inline at the same
     priority the thing hiding from us uses.

     style.css's `body.is-printing > *:not(#pt-print-root)` rule covers only
     DIRECT children of <body>, and a stylesheet `!important` LOSES to an
     inline `!important` -- which is how a bottom-anchored ad unit styles
     itself. Measured in Chromium: an in-content ad is hidden correctly, while
     a body child carrying inline `display:block !important` renders at
     1280x90 and a node appended to <html> at 1280x60, both landing in the
     printed sheet. CSS cannot win that cascade, so the hide is inline here
     and unwound when the dialog closes. */
  // Print isolation is header.js's (UltraTextGen.hideForPrint/restorePrint),
  // shared with the cursive, kana and huruf print surfaces so the four cannot
  // drift. See that file for why the hide has to be inline rather than CSS.
  function hideEverythingButPrintRoot() {
    const ns = window.UltraTextGen;
    if (ns && ns.hideForPrint) ns.hideForPrint(el.printRoot);
  }
  function restoreAfterPrint() {
    const ns = window.UltraTextGen;
    if (ns && ns.restorePrint) ns.restorePrint();
  }
  function openPrintDialog(sheet, wantPdf) {
    applyPageStyle();
    document.body.classList.add("is-printing");
    hideEverythingButPrintRoot();
    document.body.classList.toggle("pt-ink-saver", printPrefs.ink === "saver");
    document.body.classList.toggle("pt-high-contrast", printPrefs.ink === "contrast");

    // Tear the print surface down when the dialog closes, not when
    // window.print() returns: on desktop the two coincide, on iOS/Android
    // print() can return before the preview is composed, and tearing down
    // synchronously there printed the whole page. afterprint is the primary
    // signal; the user coming back to the page is the fallback; a long timer
    // is the last resort so the page can never stay hidden.
    const started = Date.now();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener("afterprint", finish);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      document.body.classList.remove("is-printing");
      document.body.classList.remove("pt-ink-saver");
      document.body.classList.remove("pt-high-contrast");
      restoreAfterPrint();
      removePageStyle();
      el.printRoot.innerHTML = "";
      trackPrintableEvent("printable_output", { printable_action: wantPdf ? "pdf_dialog_closed" : "print_dialog_closed", printable_sheet: sheet || "sheet", printable_dialog_ms: Date.now() - started });
    };
    const onVisible = () => { if (document.visibilityState !== "hidden") setTimeout(finish, 300); };
    window.addEventListener("afterprint", finish);
    const t0 = Date.now();
    window.print();
    // Desktop browsers block in print(); if we are back within a tick and
    // afterprint has not fired, the dialog is already closed.
    if (Date.now() - t0 > 250) { setTimeout(finish, 50); return; }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    setTimeout(finish, 60000);
  }

  /* ---------------------------------------------------------------
     Section: detail panel
     --------------------------------------------------------------- */

  let activeChar = "A";

  /* Switch the letterform the single-character surface draws in. Reassigns
     the shared FONT / STROKE / LETTER_SPACING, so the detail panel, the
     printable alphabet sheet, the tiled batch and every PNG repaint in the
     new face without any of them knowing this function exists. Mirrors
     setGenScript() exactly; the chips are page-authored inside
     #pt-char-styles so they stay crawlable and translated, same as the
     handwriting script picker and the name-style designer. */
  function activeCharStyle() {
    if (!CHAR_STYLES) return null;
    return CHAR_STYLES.find((s) => s.key === charStyleKey) || CHAR_STYLES[0];
  }

  function setCharStyle(key, opts) {
    if (!CHAR_STYLES) return;
    const style = CHAR_STYLES.find((s) => s.key === key) || CHAR_STYLES[0];
    charStyleKey = style.key;
    if (style.font) FONT = style.font;
    FONT_WEIGHT = styleWeight(style);
    if (style.strokeWidth != null) STROKE = style.strokeWidth;
    if (style.letterSpacing != null) LETTER_SPACING = style.letterSpacing;
    CFG.skew = style.skew;
    if (el.charStyles) {
      $$(".pt-char-style-opt", el.charStyles).forEach((b) => {
        const on = b.dataset.style === charStyleKey;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    // The alphabet sheet is built once at init and cached in the DOM, so it
    // has to be rebuilt rather than merely repainted.
    if (!(opts && opts.quiet)) {
      withFont(() => {
        paintAlphabetGrid();
        if (activeChar) selectChar(activeChar);
      });
    }
  }

  function selectChar(ch, opts) {
    activeChar = ch;
    $$(".pt-chip", el.strip).forEach((b) => {
      const on = b.dataset.char === ch;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (!el.panel) return;

    el.panel.innerHTML = "";
    const stage = document.createElement("div");
    stage.className = "bubble-stage";

    // Left — big figure + print + PNG.
    const figure = document.createElement("div");
    figure.className = "bubble-outline-card";
    figure.appendChild(paperPreview(ch));

    const actions = document.createElement("div");
    actions.className = "bubble-actions";
    // One primary action, and it writes a PDF. The print dialog is still the
    // fallback inside printWrap(); it is no longer offered as its own button
    // (owner decision 2026-09-15).
    const printBtn = document.createElement("button");
    printBtn.type = "button";
    printBtn.className = "bubble-btn bubble-btn-primary pt-pdf-btn";
    // A page can name the object the button saves ("Download outline 7").
    printBtn.textContent = T.charPdf ? T.charPdf.replace("{ch}", ch) : PO.savePdf;
    printBtn.addEventListener("click", () => {
      pdfMode = true;
      const holder = document.createElement("div");
      holder.className = "bubble-print-single";
      holder.appendChild(RENDER === "glyph" ? bigGlyphForPrint(ch) : (RENDER === "dots" ? singleDotSVG(ch) : outlineSVG(ch, { overlay: strokeOverlayOn() })));
      // First in the holder: the figure is absolutely placed to fill the
      // page, so the line sits under the title whichever way it is added.
      if (moreFooterOn("letters", false)) holder.insertBefore(nameDateRow(), holder.firstChild);
      printWrap(withName(moreTitle("letters"), "") || nounCharLabel(cap(NOUN), ch), holder, "character");
    });
    const pngBtn = document.createElement("button");
    pngBtn.type = "button";
    pngBtn.className = "bubble-btn";
    pngBtn.textContent = T.downloadPng;
    pngBtn.addEventListener("click", () => letterPNG(ch));
    /* Two actions, not four (user decision, 2026-09-13).

       The row shipped as Print this letter / Save as PDF / Download PNG /
       Save — four equal-weight pills, two of them labelled Save, meaning
       different things. The second Save was the weaker one: presetUrl() has
       nothing to encode on a per-letter spoke (CFG.initialChar is set, so no
       ?ch=), so it bookmarked the page the visitor was already looking at,
       and its only in-viewport feedback was the word changing — the saved
       strip that confirms it renders 303px further down the page. Measured,
       not assumed: it did write to the shared store.

       Save as PDF went with it, on the reasoning that a PDF was one step
       away through the print dialog's own Save as PDF destination, that the
       credit line on that sheet is a real <a> so the browser's own writer
       makes it clickable, and that the other printable families kept their
       own print buttons.

       Superseded 2026-09-15 (owner decision; see CLAUDE.md, "Print settings
       drive the printed sheet"). Every sheet action writes a PDF and the
       print dialog is the fallback only. So the pair that survives here is
       Save as PDF + Download PNG rather than Print + PNG, no printable
       family offers a print button any more, and the helper that added them
       to the other families no longer exists. The paragraph above is the
       record of what was decided on 09-13, not a description of this row. */
    actions.appendChild(printBtn);
    actions.appendChild(pngBtn);
    figure.appendChild(actions);

    // The PDF hint describes the FALLBACK, so it only appears once the
    // fallback is used. printablePdf.js (2026-09-10) writes the file directly
    // on browsers that support it, but this line shipped unconditionally, so
    // every coloring page rendered "Tip: Print -> Save as PDF downloads this
    // sheet" in eight languages directly under a one-click Save as PDF
    // button, describing the site's own working feature as a workaround.
    // markPdfFallback() reveals it the first time a PDF attempt has to hand
    // off to the print dialog.
    figure.appendChild(makePdfHint());

    // Right — copy-paste variants (glyph mode) and/or how-to steps.
    const detail = document.createElement("div");
    detail.className = "bubble-detail";

    const variants = (CFG.variantStyles || CFG.variantFamily) ? buildVariants(ch) : null;
    if (variants) {
      const title = document.createElement("h3");
      title.className = "bubble-detail-title";
      title.textContent = joinWords([T.copyPaste, VARIANT_NOUN, charLabel(ch)]);
      detail.appendChild(title);
      detail.appendChild(variants);
    }

    if (CFG.howto && CFG.howto.steps) {
      const how = document.createElement("div");
      how.className = "bubble-howto";
      const ht = document.createElement("h3");
      ht.className = "bubble-detail-title";
      ht.textContent = fillChar(CFG.howto.title || T.howToDraw, ch);
      how.appendChild(ht);
      const ol = document.createElement("ol");
      ol.className = "bubble-howto-steps";
      CFG.howto.steps.forEach((s) => {
        const li = document.createElement("li");
        li.textContent = fillChar(s, ch);
        ol.appendChild(li);
      });
      how.appendChild(ol);
      if (CFG.howto.tip) {
        const tip = document.createElement("p");
        tip.className = "bubble-howto-tip";
        tip.textContent = CFG.howto.tip;
        how.appendChild(tip);
      }
      detail.appendChild(how);
    }

    // Static dot-to-dot pages carry the live practice ladder (difficulty +
    // numbers toggle) — the differentiator vs a fixed-PDF competitor page.
    if (RENDER === "dots") detail.appendChild(dotControlsNode());

    stage.appendChild(figure);
    // .bubble-stage is a two-column grid whose second track holds the detail
    // panel (copy-paste variants, how-to steps, the dot ladder). A page whose
    // config supplies none of those never appends it, and the 1fr track stayed
    // reserved: on alphabet-coloring the sheet was pinned to 320px inside an
    // 852px panel with 508px (60%) of dead space beside it. Seven families
    // rendered that way -- alphabet-coloring, coloring-page-maker,
    // cursive-alphabet, dot-to-dot-name, handwriting-worksheet-generator,
    // sight-word-tracing, name-puzzle-maker. Collapsing the grid when there is
    // nothing to put in the second column is the whole fix (audit 2026-09-13).
    const hasDetail = detail.childNodes.length > 0;
    if (hasDetail) stage.appendChild(detail);
    else stage.classList.add("is-solo");
    el.panel.appendChild(stage);

    if ((!opts || !opts.silent) && window.history && window.history.replaceState) {
      window.history.replaceState(null, "", "#" + charSlug(ch));
    }
  }

  /* The saved-sheets strip stays; the Save button that fed it does not
     (2026-09-13). buildSaveButton() lived only in the per-character action
     row, and on a spoke it saved the page the visitor was already on — see
     that row's own note. renderSaved() is kept because the store is shared
     across the whole site (js/saved/saved-items.js): a visitor who saved
     sheets before this change still sees them, and deleting the strip would
     orphan their records rather than tidy anything. */

  function cap(s) { return String(s).charAt(0).toLocaleUpperCase(CASE_LOCALE) + String(s).slice(1); }

  /* The upper/lower pair a script page shows, drawn hollow. It goes through
     wordOutlineSVG rather than outlineSVG because outlineSVG draws ONE
     character in a 200x240 tile, and losing the lowercase is not a trade worth
     making on a cursive page -- lowercase joined script is the thing people
     practise. INK rather than the word surface's grey default: this is the
     colouring-book outline, not a trace ghost. */
  function glyphPairOutline(ch, opts) {
    const o = opts || {};
    const u = renderGlyph(ch.toLocaleUpperCase(CASE_LOCALE));
    const l = renderGlyph(ch.toLocaleLowerCase(CASE_LOCALE));
    const pair = /[0-9]/.test(ch) ? u : (u + " " + l);
    /* Fit to the whole set's capitals as well as its lowercase, and upward
       too: a school script such as Playwrite FR or Playwrite ID stands well
       above y = 0, so with lowercase-only fitting and no fitTop every tall
       capital (and b d h k l) was cut flat at the top of the panel, the PDF
       and the A-Z book. A face whose ink already starts inside the box gets
       y0 = 0, so the other cursive pages are unchanged. */
    const svg = wordOutlineSVG(pair, {
      solid: false, strokeColor: INK, strokeWidth: STROKE, guides: !!o.guides,
      fitInk: CHARS.map((c) => renderGlyph(c.toLocaleUpperCase(CASE_LOCALE)) + renderGlyph(c.toLocaleLowerCase(CASE_LOCALE))).join(""),
      fitTop: true
    });
    svg.setAttribute("aria-label", nounCharLabel(NOUN, ch));
    return svg;
  }

  function bigGlyphForPrint(ch) {
    if (TRACEABLE) return glyphPairOutline(ch, { guides: RULED_ROWS });
    const p = document.createElement("p");
    p.className = "pt-glyph-print";
    const u = renderGlyph(ch.toLocaleUpperCase(CASE_LOCALE));
    const l = renderGlyph(ch.toLocaleLowerCase(CASE_LOCALE));
    p.textContent = /[0-9]/.test(ch) ? u : (u + " " + l);
    return p;
  }

  function buildVariants(ch) {
    const list = document.createElement("div");
    list.className = "bubble-variants";
    const cases = /[0-9]/.test(ch) ? ["upper"] : ["upper", "lower"];
    let any = false;
    /* One character cannot show the difference between a style and its Spaced
       sibling, and a case-identical style renders its upper and lower cases
       the same. Both produced real, byte-identical duplicate cards: the
       graffiti page shipped 21 of which 14 were repeats. Deduplicating on the
       rendered value fixes it wherever it occurs rather than per page, and it
       cannot hide a genuine variant, because two cards that copy the same
       characters ARE the same card to the visitor. */
    const seen = new Set();
    familyStyles().forEach(({ name, style }) => {
      cases.forEach((kind) => {
        const src = kind === "upper" ? ch.toLocaleUpperCase(CASE_LOCALE) : ch.toLocaleLowerCase(CASE_LOCALE);
        const rendered = renderGlyph(src, name);
        if (!rendered || rendered === src) return;
        if (seen.has(rendered)) return;
        seen.add(rendered);
        any = true;
        const row = document.createElement("button");
        row.type = "button";
        row.className = "bubble-variant glyph-copy";
        row.dataset.text = rendered;
        // One label, read once: the aria-label used the raw registry key while
        // the visible chip stripped the "Ultra " prefix, so a screen reader
        // heard a different style name than the page showed.
        const label = name.replace(/^Ultra /, "");
        row.setAttribute("aria-label", joinWords([T.copy, label, VARIANT_NOUN, charLabel(src)]));
        const glyph = document.createElement("span");
        glyph.className = "bubble-variant-glyph";
        glyph.textContent = rendered;
        const meta = document.createElement("span");
        meta.className = "bubble-variant-name";
        meta.textContent = label + (kind === "upper" ? "" : T.lowerSuffix);
        const cta = document.createElement("span");
        cta.className = "bubble-variant-copy";
        cta.textContent = T.copy;
        row.appendChild(glyph); row.appendChild(meta); row.appendChild(cta);
        row.addEventListener("click", () => copyText(rendered, cta));
        list.appendChild(row);
      });
    });
    return any ? list : null;
  }

  /* ---------------------------------------------------------------
     Section: picker strip
     --------------------------------------------------------------- */

  /* A tap on a strip chip only recoloured it: on a phone the letter it opened
     sits far below the strip, so the tap looked like it did nothing. After a
     tap (never on load) the panel is scrolled up under the header when its
     top is in the lower 40% of the screen, instantly under reduced motion.
     The frozen block-letters page keeps its behaviour (BATCH_FROZEN). */
  function revealPanel() {
    if (BATCH_FROZEN || !el.panel) return;
    const top = el.panel.getBoundingClientRect().top;
    if (top <= window.innerHeight * 0.6) return;
    const headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--utg-header-h")) || 0;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: Math.max(0, window.scrollY + top - headerH - 8), behavior: reduce ? "auto" : "smooth" });
  }

  function buildStrip() {
    if (!el.strip) return;
    const make = (ch) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-chip bubble-chip";
      b.dataset.char = ch;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", "false");
      b.setAttribute("aria-label", nounCharLabel(cap(NOUN), ch));
      b.textContent = ch;
      b.addEventListener("click", (e) => {
        selectChar(ch);
        trackEngage("letter_pick", charKind(ch));
        if (e.isTrusted) revealPanel();
      });
      return b;
    };
    const letterRow = document.createElement("div");
    letterRow.className = "bubble-strip-row";
    // Read from CHARS (not the fixed LETTERS constant) so a page that sets
    // CFG.chars — e.g. the 27-letter Spanish alphabet — gets every one of
    // its letters in the picker too. For every existing page CHARS's letter
    // portion is exactly LETTERS, so this filter reproduces the prior output
    // byte-for-byte; digits (alnum charset) still come from the row below.
    CHARS.filter((ch) => !/[0-9]/.test(ch)).forEach((ch) => letterRow.appendChild(make(ch)));
    // A numbers-only page (CFG.chars is 0-9) has no letters: skip the empty row
    // rather than leave a blank band above the digits. Every letter page still
    // appends its row exactly as before.
    if (letterRow.childNodes.length) el.strip.appendChild(letterRow);
    if (CFG.charset === "alnum") {
      const digitRow = document.createElement("div");
      digitRow.className = "bubble-strip-row bubble-strip-digits";
      DIGITS.forEach((ch) => digitRow.appendChild(make(ch)));
      el.strip.appendChild(digitRow);
    }
  }

  /* ---------------------------------------------------------------
     Section: printable alphabet grid (outline mode)
     --------------------------------------------------------------- */

  // "Print the alphabet" has two print layouts:
  //   - "sheet" (default): the original compact grid — the whole set on as
  //     few pages as possible, for a single-sheet reference/center activity.
  //   - "book"  (CFG.alphabetPrint === "book"): every character on its own
  //     full printed page, in order, so the print dialog's "Save as PDF"
  //     produces a ready-made alphabet workbook.
  // Book-mode pages print the book from the main #pt-alphabet-print button;
  // sheet-mode pages keep the sheet there and get an auto-added secondary
  // book button beside it. An optional #pt-book-print button anywhere else
  // on the page (e.g. a promo card) triggers the same book print.
  /* Which characters the A-Z book prints. The whole set is the default and
     the historical behaviour; the control below narrows it.

     This is the one thing a PDF makes newly possible that the print dialog
     never did well -- "just the vowels", "just the letters in my name" -- and
     the forum-evidenced ask behind it is a parent who wants five pages, not
     thirty-six. A print dialog's page range cannot do it, because the reader
     does not know which page carries which letter.

     Every VISIBLE string in the control is character data (A-Z, 0-9, a typed
     run of letters), so it needs no translation in any of the eight languages
     these pages ship in. The accessible name is T.letterWord, which is
     already translated in all of them. Nothing here is authored copy. */
  let bookRange = null;   // null = the whole set
  /* Cards per page. 1 is the book (the historical behaviour); 2 and 4 turn the
     same pages into flashcards, which is the forum-evidenced ask this reuses
     the book for rather than building a separate sheet type. The chips are
     numerals, so nothing about it needs translating, and the cut instruction
     is T.puzzleCut -- the sentence the name-puzzle sheet already ships in all
     eight languages, about cutting along the dashed lines to separate each
     letter piece, which is exactly what these are. */
  let bookPerPage = 1;

  function bookChars() {
    if (!bookRange) return CHARS;
    const want = new Set(bookRange);
    const picked = CHARS.filter((ch) => want.has(ch.toLocaleUpperCase(CASE_LOCALE)));
    // Never render an empty book: an unmatched filter falls back to the whole
    // set rather than producing a zero-page PDF, which reads as a broken button.
    return picked.length ? picked : CHARS;
  }

  /* Accept anything this page actually prints, not [A-Z0-9]: CFG.chars takes
     an arbitrary array, so a lowercase or symbol page is config rather than
     code, and a hardcoded class would silently reject every character such a
     page is about.

     Ranges ("A-E", "M-P") are parsed as well as plain runs ("ABC", "MIA"),
     which is what makes arbitrary letter GROUPS possible without a chip for
     each one. A chip needs a label, and "consonants" is a word this site has
     in no language -- a typed range needs none, works for any group a teacher
     actually wants, and the separator may be a hyphen or an en dash because
     both are what people type. Endpoints are resolved against CHARS order, so
     "A-E" means the first five characters THIS page prints rather than five
     codepoints it may not have. */
  function parseRange(text) {
    const order = CHARS.map((c) => c.toLocaleUpperCase(CASE_LOCALE));
    const printable = new Set(order);
    const raw = String(text || "").toLocaleUpperCase(CASE_LOCALE);
    const set = [];
    const add = (ch) => { if (printable.has(ch) && !set.includes(ch)) set.push(ch); };
    let i = 0;
    while (i < raw.length) {
      const ch = raw[i];
      const sep = raw[i + 1];
      const end = raw[i + 2];
      if (printable.has(ch) && (sep === "-" || sep === "\u2013") && end && printable.has(end)) {
        let a = order.indexOf(ch), b = order.indexOf(end);
        if (a > b) { const t = a; a = b; b = t; }
        for (let k = a; k <= b; k++) add(order[k]);
        i += 3;
        continue;
      }
      add(ch);
      i += 1;
    }
    return set.length ? set : null;
  }

  /* ---------------------------------------------------------------
     "Print a set of letters": the batch block, redesigned 2026-09-25.

     It asked three questions for one answer. Print size (Full page / Medium /
     Small), a row of 1 / 2 / 4 chips and a separate "Save as a book" button
     each decided how many letters share a page, and whichever button was
     pressed silently ignored some of them. Rendered on
     /printables/alphabet-coloring-pages/: vowels + 4 + Medium, then Download
     PDF, printed all 36 characters on 9 pages; on a per-letter page, Medium
     dropped the chosen letters from the book and printed all 26. Of 15
     control-and-button pairs, 8 ignored or misused the choice, and under all
     of it there were only three kinds of printed page.

     Now it asks in the order a visitor decides: which letters, then print
     size, then the shared More section, then ONE button that names the pages
     it is about to spend. Every output reads the same two answers.

     - Sizes are counts. Full page is one letter per page; Medium is a 2x2
       grid and Small 4x4 (3x2 and 6x3 in landscape). The count is what a
       parent pays for in paper, so it is what stays true on every paper. On
       outline pages the tile also shows the letter height, derived from the
       page and the face (see formatHeight for how close it lands).
     - 2 per page is gone. Portrait 2-up printed the same 2.0in letters as
       4-up on twice the paper (measured), the geometry the N-per-sheet note
       below already records for class sets.
     - Keys stay "full" / "medium" / "small", so ?size= links and the
       printable_engage "size" values keep their meaning.
     - Each page opens on what its batch button printed before: the compact
       sheet (16 per page on Letter) is Small on sheet-mode hubs, the book is
       Full page everywhere else. docs/decisions/printables-scope.md, "the
       defaults are what each sheet already printed".

     /printables/block-letters/ keeps the previous control untouched. It is
     frozen until its printable_engage size readout lands (owner decision
     2026-09-22, see trackEngage above), and a different control mid-way would
     corrupt that readout. Delete BATCH_FROZEN and the legacy path when the
     freeze lifts.
     --------------------------------------------------------------- */
  const BATCH_FROZEN = /^\/printables\/block-letters\/?$/.test(window.location.pathname || "");
  const SET_GRIDS = {
    portrait:  { full: [1, 1], medium: [2, 2], small: [4, 4] },
    landscape: { full: [1, 1], medium: [3, 2], small: [6, 3] }
  };
  /* Small is not offered on dot-to-dot pages: at 16 per page the dot numbers
     print at 2.7pt, which nobody can follow. */
  const SET_SIZE_KEYS = RENDER === "dots" ? ["full", "medium"] : ["full", "medium", "small"];
  /* Vowels in the page's own language, kept to the characters the page
     prints. A chip labelled AEIOU on a Polish page would miss Ą, Ę, Ó and Y.
     Turkish has eight, two of them the dotted/dotless I pair, so its letters
     are matched through CASE_LOCALE: an English uppercase turns "i" into "I"
     and would put the wrong one of the pair on the sheet. */
  const SET_VOWELS = {
    en: "AEIOU", es: "AEIOU", pt: "AEIOU", it: "AEIOU", id: "AEIOU", nl: "AEIOU",
    fr: "AEIOUY", de: "AEIOUÄÖÜ", pl: "AĄEĘIOÓUY", tr: "AEIİOÖUÜ"
  };
  // What a set page spends on things that are not letter, in inches,
  // measured on the print surface (US Letter, normal margins): title + credit
  // on a full page (0.31 + 0.17 + 0.95), title + cut hint + credit on a grid
  // page (0.24 + 0.10 + 0.19 + 0.08 + 0.95), a card's padding and border, and
  // the Name/Date row. The heights do not depend on the paper, so the same
  // subtraction holds on A4 and in landscape. Only the height LABEL reads
  // these; the page itself is laid out by flex.
  const SET_CHROME = { full: 1.43, grid: 1.56, card: 0.26, nameDate: 0.55 };

  const batch = { btn: null, tiles: [], chips: [], pick: null, pickInput: null, pickEcho: null, summary: null, preview: null };
  let batchDefaultSize = "full";
  let setKey = "all";
  let setPickText = "";
  let setOptsCache = null;

  function setOptions() {
    if (setOptsCache) return setOptsCache;
    const isDigit = (c) => /[0-9]/.test(c);
    const letters = CHARS.filter((c) => !isDigit(c));
    const digits = CHARS.filter(isDigit);
    const opts = [{ key: "all", label: T.set.all.replace("{n}", String(CHARS.length)), chars: CHARS }];
    if (letters.length && digits.length) {
      const isAZ = letters.map((c) => c.toUpperCase()).join("") === LETTERS.join("");
      opts.push({ key: "az", label: isAZ ? "A–Z" : T.set.letters, chars: letters });
      opts.push({ key: "num", label: digits[0] + "–" + digits[digits.length - 1], chars: digits });
    }
    const vowelSet = (SET_VOWELS[LANG] || SET_VOWELS.en).split("");
    const up = (c) => c.toLocaleUpperCase(CASE_LOCALE);
    const vowels = CHARS.filter((c) => vowelSet.indexOf(up(c)) !== -1);
    if (vowels.length >= 2 && vowels.length < letters.length) {
      opts.push({ key: "vow", label: vowels.map(up).join(""), chars: vowels });
    }
    opts.push({ key: "pick", label: T.set.pick + "…", chars: null });
    setOptsCache = opts;
    return opts;
  }

  /* A typed set prints in the page's own order and once per character, as
     the book always has: "MIA" prints A, I, M. Spelling a name in order is
     the Coloring Page Maker's job, and the readback says which order this
     one uses. Unlike the old field, nothing matched means nothing printed
     and the block says so; it used to fall back to all 36 in silence. */
  function parsePick(text) {
    const got = parseRange(text) || [];
    const want = new Set(got);
    const chars = CHARS.filter((c) => want.has(c.toUpperCase()));
    const printable = new Set(CHARS.map((c) => c.toUpperCase()));
    const bad = [];
    String(text || "").toUpperCase().split("").forEach((ch) => {
      if (/[\s,;.\-–]/.test(ch) || printable.has(ch) || bad.indexOf(ch) !== -1) return;
      bad.push(ch);
    });
    return { chars: chars, bad: bad };
  }

  function setChars() {
    if (setKey === "pick") return parsePick(setPickText).chars;
    const o = setOptions().filter((x) => x.key === setKey)[0];
    return o && o.chars ? o.chars : CHARS;
  }

  function setGrid(sizeKey) {
    const table = printPrefs.orient === "landscape" ? SET_GRIDS.landscape : SET_GRIDS.portrait;
    const g = table[sizeKey] || table.full;
    return { cols: g[0], rows: g[1], per: g[0] * g[1] };
  }

  // The box one letter's figure gets on paper, in inches.
  function setCellIn(sizeKey) {
    const full = paperFull();
    const marginIn = parseFloat(MARGINS[printPrefs.margin] || MARGINS.normal) || 0.5;
    const g = setGrid(sizeKey);
    let h = sheetMetrics().page - (g.per > 1 ? SET_CHROME.grid : SET_CHROME.full);
    if (moreFooterOn("letters", false)) h -= SET_CHROME.nameDate;
    const pad = g.per > 1 ? SET_CHROME.card : 0;
    return {
      w: Math.max(0.5, (full.w - 2 * marginIn) / g.cols - pad),
      h: Math.max(0.5, h / g.rows - pad)
    };
  }

  // Glyph-mode type size for one grid cell: the full-page ratio, capped by
  // the cell's width so an "A a" pair never runs past its card.
  function setGlyphSizeIn(cell) {
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    const pair = GM ? GM.ink(renderGlyph("A") + " " + renderGlyph("a"), FONT, 100, FONT_WEIGHT) : null;
    const perEm = pair && pair.width ? pair.width / 100 : 1.6;
    return Math.max(0.2, Math.min(cell.h * 0.62, (cell.w * 0.92) / perEm));
  }

  /* Printed height of a capital at this size, from the face's own cap height
     and the 200 x 240 box it is fitted into. Outline letters only (formatHeight
     records how close it lands).
     A script pair, a dot figure or a Unicode glyph does not follow that box
     (the same formula said 4.5in for a cursive A that printed 3.1in), so
     those pages show the count alone rather than a height nobody measured. */
  const SET_SHOWS_HEIGHT = RENDER === "outline";
  function setLetterHeightIn(sizeKey) {
    const g = setGrid(sizeKey);
    const cell = setCellIn(sizeKey);
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    const scale = Math.min(cell.w / 200, cell.h / 240);
    const fm = GM ? GM.faceMetrics(FONT, 210, FONT_WEIGHT) : null;
    const capH = fm && fm.capHeight ? fm.capHeight : 147;
    const stroke = Math.max(4, STROKE * (g.per > 1 ? tileStrokeScale(cell.h) : 1));
    // A face too tall for its tile prints smaller (tilePlan).
    const fit = GM && g.per > 1 && !stencilOn() ? tilePlan(GM, "", true, FONT_WEIGHT).size / 210 : 1;
    return (capH * fit + stroke) * scale;
  }

  // "4½ in" on English pages, "11,5 cm" everywhere else, to the nearest step
  // and always read with "about". Measured at print resolution against the
  // capitals actually printed (coloring, bubble, tracing and Spanish-chart
  // faces; full, medium and small; Letter, A4 and landscape): within 0.1in.
  // The graffiti page is the outlier, 0.2-0.4in above its printed capitals
  // (up to 15% at Medium), because its letters print shorter than the face's
  // measured cap height; a median over its letters did not close the gap.
  function formatHeight(inches) {
    if (LANG === "en") {
      const q = Math.max(1, Math.round(inches * 4));
      const whole = Math.floor(q / 4), frac = ["", "¼", "½", "¾"][q % 4];
      return (whole ? String(whole) : "") + frac + " in";
    }
    const cm = Math.max(0.5, Math.round(inches * 2.54 * 2) / 2);
    let num;
    try { num = new Intl.NumberFormat(LANG, { maximumFractionDigits: 1 }).format(cm); } catch (err) { num = String(cm); }
    return num + " cm";
  }

  function sizeName(key) {
    // "Medium (~4 in)" -> "Medium": the tile states the real height itself.
    return String((T.size[key] && T.size[key].label) || key).replace(/\s*\([^)]*\)\s*$/, "");
  }

  // A picture of the page: the paper's own shape, the grid, tiny letters.
  function setIcon(sizeKey) {
    const full = paperFull();
    const w = 40, h = Math.round(40 * full.h / full.w);
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "pt-set-icon");
    const page = document.createElementNS(SVGNS, "rect");
    page.setAttribute("x", "0.5"); page.setAttribute("y", "0.5");
    page.setAttribute("width", String(w - 1)); page.setAttribute("height", String(h - 1));
    page.setAttribute("rx", "2"); page.setAttribute("class", "pt-set-icon-page");
    svg.appendChild(page);
    const g = setGrid(sizeKey);
    const x0 = 3, y0 = 4, gw = w - 6, gh = h - 8;
    const cw = gw / g.cols, ch = gh / g.rows;
    const fs = Math.min(cw * 1.05, ch * 0.95);
    for (let i = 0; i < g.per; i++) {
      const c = i % g.cols, r = Math.floor(i / g.cols);
      const t = document.createElementNS(SVGNS, "text");
      t.setAttribute("x", (x0 + cw * (c + 0.5)).toFixed(1));
      t.setAttribute("y", (y0 + ch * (r + 0.5) + fs * 0.36).toFixed(1));
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("font-size", fs.toFixed(1));
      t.setAttribute("font-family", FONT);
      t.setAttribute("font-weight", String(FONT_WEIGHT));
      t.setAttribute("class", "pt-set-icon-glyph");
      t.textContent = LETTERS[i % LETTERS.length];
      svg.appendChild(t);
    }
    for (let c = 1; c < g.cols; c++) {
      const l = document.createElementNS(SVGNS, "line");
      l.setAttribute("x1", (x0 + cw * c).toFixed(1)); l.setAttribute("x2", (x0 + cw * c).toFixed(1));
      l.setAttribute("y1", String(y0)); l.setAttribute("y2", String(y0 + gh));
      l.setAttribute("class", "pt-set-icon-cut");
      svg.appendChild(l);
    }
    for (let r = 1; r < g.rows; r++) {
      const l = document.createElementNS(SVGNS, "line");
      l.setAttribute("y1", (y0 + ch * r).toFixed(1)); l.setAttribute("y2", (y0 + ch * r).toFixed(1));
      l.setAttribute("x1", String(x0)); l.setAttribute("x2", String(x0 + gw));
      l.setAttribute("class", "pt-set-icon-cut");
      svg.appendChild(l);
    }
    return svg;
  }

  /* Native radios in a fieldset, styled as the site's chips: the group gets
     its name from the legend, arrow keys move within it, and nothing has to
     re-implement a radio group. The old rows were role="radio" buttons with
     no arrow keys, one nested inside the other, named "letter" and "page". */
  function setRadio(name, value, checked, cls) {
    const lab = document.createElement("label");
    lab.className = cls + (checked ? " is-active" : "");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = name;
    input.value = value;
    input.checked = checked;
    input.className = "sr-only";
    lab.appendChild(input);
    return { label: lab, input: input };
  }
  function setActive(list, key) {
    list.forEach((it) => {
      const on = it.key === key;
      it.label.classList.toggle("is-active", on);
      if (it.input.checked !== on) it.input.checked = on;
    });
  }

  function buildSetLettersStep() {
    const fs = document.createElement("fieldset");
    fs.className = "pt-set-step";
    const lg = document.createElement("legend");
    lg.className = "pt-set-legend";
    lg.textContent = T.set.which;
    fs.appendChild(lg);
    const row = document.createElement("div");
    row.className = "pt-choice-row pt-set-letters";
    setOptions().forEach((o) => {
      const r = setRadio("pt-set-letters", o.key, o.key === setKey, "pt-choice pt-choice-sm");
      r.label.appendChild(document.createTextNode(o.label));
      r.input.addEventListener("change", () => { if (r.input.checked) setBatchLetters(o.key); });
      batch.chips.push({ key: o.key, label: r.label, input: r.input });
      row.appendChild(r.label);
    });
    fs.appendChild(row);

    const pick = document.createElement("div");
    pick.className = "pt-set-pick";
    pick.hidden = setKey !== "pick";
    const pl = document.createElement("label");
    pl.className = "pt-set-pick-label";
    pl.htmlFor = "pt-set-pick-input";
    pl.textContent = T.set.pickLabel;
    const hint = document.createElement("p");
    hint.className = "pt-set-hint";
    hint.id = "pt-set-pick-hint";
    hint.textContent = T.set.pickHint;
    const input = document.createElement("input");
    input.type = "text";
    input.id = "pt-set-pick-input";
    input.className = "pt-set-pick-input";
    input.maxLength = 40;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("autocapitalize", "characters");
    input.setAttribute("autocorrect", "off");
    input.setAttribute("aria-describedby", "pt-set-pick-hint pt-set-pick-echo");
    input.value = setPickText;
    input.addEventListener("input", () => { setPickText = input.value; updateBatch(); });
    const echo = document.createElement("p");
    echo.className = "pt-set-echo";
    echo.id = "pt-set-pick-echo";
    pick.appendChild(pl);
    pick.appendChild(hint);
    pick.appendChild(input);
    pick.appendChild(echo);
    fs.appendChild(pick);
    batch.pick = pick;
    batch.pickInput = input;
    batch.pickEcho = echo;
    return fs;
  }

  function buildSetSizeStep() {
    const fs = document.createElement("fieldset");
    fs.className = "pt-set-step";
    const lg = document.createElement("legend");
    lg.className = "pt-set-legend";
    lg.textContent = T.size.label;
    fs.appendChild(lg);
    const row = document.createElement("div");
    row.className = "pt-choice-row pt-set-sizes";
    SET_SIZE_KEYS.forEach((key) => {
      const r = setRadio("pt-set-size", key, key === alphaSizeKey, "pt-choice pt-set-tile");
      const icon = document.createElement("span");
      icon.className = "pt-set-tile-icon";
      const name = document.createElement("span");
      name.className = "pt-set-tile-name";
      name.textContent = sizeName(key);
      const count = document.createElement("small");
      const size = SET_SHOWS_HEIGHT ? document.createElement("small") : null;
      r.label.appendChild(icon);
      r.label.appendChild(name);
      r.label.appendChild(count);
      if (size) r.label.appendChild(size);
      r.input.addEventListener("change", () => { if (r.input.checked) setBatchSize(key); });
      batch.tiles.push({ key: key, label: r.label, input: r.input, icon: icon, count: count, size: size });
      row.appendChild(r.label);
    });
    fs.appendChild(row);
    return fs;
  }

  function buildSetResult() {
    const box = document.createElement("div");
    box.className = "pt-set-result";
    const preview = document.createElement("div");
    preview.className = "pt-set-preview";
    preview.setAttribute("aria-hidden", "true");
    const text = document.createElement("div");
    text.className = "pt-set-result-text";
    const summary = document.createElement("p");
    summary.className = "pt-set-summary";
    summary.setAttribute("aria-live", "polite");
    const settings = document.createElement("button");
    settings.type = "button";
    settings.className = "pt-set-settings";
    settings.textContent = PO.settings;
    settings.addEventListener("click", openPrintSettings);
    text.appendChild(summary);
    text.appendChild(settings);
    box.appendChild(preview);
    box.appendChild(text);
    batch.summary = summary;
    batch.preview = preview;
    return box;
  }

  // Paper, orientation and margins live in one panel for the whole page, so
  // the block points there instead of growing a second copy of them.
  function openPrintSettings() {
    const host = document.getElementById("pt-print-settings");
    if (!host) return;
    const d = host.querySelector("details");
    if (d) d.open = true;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    host.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    const s = d && d.querySelector("summary");
    if (s) s.focus({ preventScroll: true });
  }

  function setBatchLetters(key, opts) {
    if (!setOptions().some((o) => o.key === key)) return;
    setKey = key;
    setActive(batch.chips, key);
    if (batch.pick) batch.pick.hidden = key !== "pick";
    if (!(opts && opts.quiet)) trackEngage("letters", key);
    updateBatch();
  }
  function setBatchSize(key, opts) {
    if (SET_SIZE_KEYS.indexOf(key) === -1) return;
    alphaSizeKey = key;
    setActive(batch.tiles, key);
    if (!(opts && opts.quiet)) trackEngage("size", key);
    updateBatch();
  }

  function paintSetPreview(chars, g) {
    const host = batch.preview;
    if (!host) return;
    host.innerHTML = "";
    const full = paperFull();
    host.style.aspectRatio = full.w + " / " + full.h;
    const bar = document.createElement("span");
    bar.className = "pt-set-preview-title";
    host.appendChild(bar);
    const grid = document.createElement("span");
    grid.className = "pt-set-preview-grid" + (g.per > 1 ? " is-cut" : "");
    grid.style.gridTemplateColumns = "repeat(" + g.cols + ", minmax(0, 1fr))";
    grid.style.gridTemplateRows = "repeat(" + g.rows + ", minmax(0, 1fr))";
    chars.slice(0, g.per).forEach((ch) => {
      const cell = document.createElement("span");
      cell.className = "pt-set-preview-cell";
      cell.appendChild(RENDER === "glyph" ? smallGlyphCell(ch) : (RENDER === "dots" ? singleDotSVG(ch, { small: true }) : outlineSVG(ch, { small: true, overlay: strokeOverlayOn() })));
      grid.appendChild(cell);
    });
    host.appendChild(grid);
  }

  function updateBatch() {
    if (BATCH_FROZEN || !batch.btn) return;
    const chars = setChars();
    const g = setGrid(alphaSizeKey);
    const pages = chars.length ? Math.ceil(chars.length / g.per) : 0;

    batch.tiles.forEach((t) => {
      const tg = setGrid(t.key);
      t.icon.innerHTML = "";
      t.icon.appendChild(setIcon(t.key));
      t.count.textContent = T.set.perPage.replace("{n}", String(tg.per));
      if (t.size) {
        const hIn = setLetterHeightIn(t.key);
        t.size.textContent = T.set.tall.replace("{h}", formatHeight(hIn));
        // The unrounded estimate, for a render check to compare with the ink.
        t.size.dataset.heightIn = hIn.toFixed(3);
      }
    });

    if (batch.pickEcho) {
      batch.pickEcho.textContent = "";
      if (setKey === "pick" && setPickText.trim()) {
        const res = parsePick(setPickText);
        if (res.chars.length) {
          batch.pickEcho.appendChild(document.createTextNode(T.set.order + " "));
          const b = document.createElement("b");
          b.textContent = res.chars.map((c) => c.toUpperCase()).join(" ");
          batch.pickEcho.appendChild(b);
        }
        if (res.bad.length) {
          const w = document.createElement("span");
          w.className = "pt-set-warn";
          w.textContent = (res.chars.length ? " · " : "") + T.set.notHere + " " + res.bad.join(" ");
          batch.pickEcho.appendChild(w);
        }
      }
    }

    const pageWord = pages + " " + plural(pages, T.pageCount);
    batch.btn.textContent = pages ? PO.savePdf + " · " + pageWord : PO.savePdf;
    batch.btn.disabled = !pages;
    const png = el.alphaPrint === batch.btn ? document.getElementById("pt-alphabet-png") : null;
    if (png) png.hidden = pages !== 1;

    if (batch.summary) {
      const paper = PP && PP.paperLabel ? PP.paperLabel() : "";
      const orient = printPrefs.orient === "landscape" ? PO.landscape : PO.portrait;
      batch.summary.textContent = pages
        ? [pageWord, paper, orient].filter(Boolean).join(" · ")
        : T.set.empty;
      batch.summary.classList.toggle("is-empty", !pages);
    }
    paintSetPreview(chars, g);
  }

  function batchFigure(ch, cell, sizeKey) {
    const g = setGrid(sizeKey);
    if (RENDER === "glyph") return bigGlyphForPrint(ch);
    if (RENDER === "dots") return singleDotSVG(ch, { small: g.per > 1 && cell.h <= 2.2 });
    return outlineSVG(ch, g.per > 1 ? { small: true, strokeScale: tileStrokeScale(cell.h), overlay: strokeOverlayOn() } : { overlay: strokeOverlayOn() });
  }

  /* One print path for every size. Full page is the book page exactly as it
     always printed; the grids reuse the same page unit, so the PDF writer,
     the credit footer and the page-unit gates treat them the same way. The
     grid sits absolutely inside a flex child, which is what gives its rows a
     definite height to divide (.claude/rules/css.md). The credit is a flex
     row of the page, not a grid cell, so it spans the page instead of
     wrapping inside one column as the old 4-up cards did. */
  function printLetterSet() {
    const chars = setChars();
    if (!chars.length) {
      if (batch.pickInput) batch.pickInput.focus();
      return;
    }
    if (alphaSizeKey === "full" || SET_SIZE_KEYS.indexOf(alphaSizeKey) === -1) {
      printAlphabetBook(chars, 1);
      return;
    }
    const sizeKey = alphaSizeKey;
    const g = setGrid(sizeKey);
    const cell = setCellIn(sizeKey);
    const total = Math.ceil(chars.length / g.per);
    const own = withName(moreTitle("letters"), "");
    const book = document.createElement("div");
    book.className = "bubble-print-book";
    for (let i = 0, pi = 0; i < chars.length; i += g.per, pi++) {
      const page = document.createElement("div");
      page.className = "bubble-print-book-page is-grid";
      const title = document.createElement("h3");
      title.className = "bubble-print-title";
      title.textContent = (own || cap(NOUN) + " " + T.alphabetWord) +
        (total > 1 ? " · " + T.pageCount.one + " " + (pi + 1) + " " + T.ofWord + " " + total : "");
      page.appendChild(title);
      const box = document.createElement("div");
      box.className = "pt-set-grid";
      const grid = document.createElement("div");
      grid.className = "pt-set-grid-cells";
      grid.style.gridTemplateColumns = "repeat(" + g.cols + ", minmax(0, 1fr))";
      grid.style.gridTemplateRows = "repeat(" + g.rows + ", minmax(0, 1fr))";
      if (RENDER === "glyph") grid.style.setProperty("--pt-glyph-size", setGlyphSizeIn(cell).toFixed(2) + "in");
      chars.slice(i, i + g.per).forEach((ch) => {
        const card = document.createElement("div");
        card.className = "pt-card";
        const figure = document.createElement("div");
        figure.className = "bubble-figure";
        figure.appendChild(batchFigure(ch, cell, sizeKey));
        card.appendChild(figure);
        grid.appendChild(card);
      });
      box.appendChild(grid);
      page.appendChild(box);
      const cut = document.createElement("p");
      cut.className = "pt-cut-hint";
      cut.textContent = T.puzzleCut;
      page.appendChild(cut);
      if (moreFooterOn("letters", false)) page.appendChild(nameDateRow());
      book.appendChild(page);
    }
    printWrap("", book, "alphabet_tiled");
  }

  /* Builds the steps into the page's print-size mount (or one made in front
     of the action row), and the result line in front of that row. mountMore()
     runs later and puts the shared More section straight after the mount, so
     the block reads: which letters, print size, More, pages + paper, button. */
  function buildBatchControl(btn) {
    let host = btn.closest(".bubble-actions, .pt-actions, .pt-preview-actions");
    /* The Spanish alphabet chart and its six mirrors put the button in the
       section's heading row, a flex row with the heading on the left. The
       steps cannot live in that row, so the button gets an action row of its
       own under the heading and the block stacks: steps, More, result, button. */
    const head = !host && btn.parentElement && btn.parentElement.classList.contains("bubble-alphabet-head") ? btn.parentElement : null;
    if (head) {
      host = document.createElement("div");
      host.className = "bubble-actions pt-batch-actions";
      head.insertAdjacentElement("afterend", host);
      host.appendChild(btn);
    }
    if (!host) host = btn;
    if (!el.sizeControl) {
      const field = document.createElement("div");
      field.className = "pt-size-field";
      const mount = document.createElement("div");
      mount.id = "pt-size-control";
      field.appendChild(mount);
      host.insertAdjacentElement("beforebegin", field);
      el.sizeControl = mount;
    }
    const field = el.sizeControl.closest(".pt-size-field");
    /* The steps come before the button they feed: a field authored after the
       button, or inside the heading row, moves in front of it. Otherwise
       "Download PDF" would sit above the questions that decide what it prints. */
    const stepsNode = field || el.sizeControl;
    const after = host.compareDocumentPosition(stepsNode) & Node.DOCUMENT_POSITION_FOLLOWING;
    if ((after || (head && head.contains(stepsNode))) && !host.contains(stepsNode)) {
      host.insertAdjacentElement("beforebegin", stepsNode);
    }
    // The authored "Print size" label and the paragraph under it described
    // the old three-way control; each step carries its own legend now.
    if (field) $$(".pt-size-field-label, .pt-size-hint", field).forEach((n) => { if (!el.sizeControl.contains(n)) n.remove(); });
    el.sizeControl.classList.add("pt-set-control");
    batchDefaultSize = (el.alphaPrint && btn === el.alphaPrint && CFG.alphabetPrint !== "book") ? "small" : "full";
    if (SET_SIZE_KEYS.indexOf(batchDefaultSize) === -1) batchDefaultSize = "full";
    alphaSizeKey = batchDefaultSize;
    batch.btn = btn;
    el.sizeControl.appendChild(buildSetLettersStep());
    el.sizeControl.appendChild(buildSetSizeStep());
    host.insertAdjacentElement("beforebegin", buildSetResult());
    updateBatch();
  }

  const BOOK_PRESETS = [
    { key: "all", label: "A\u2013Z 0\u20139", chars: null },
    { key: "az",  label: "A\u2013Z", chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("") },
    { key: "num", label: "0\u20139", chars: "0123456789".split("") },
    { key: "vow", label: "AEIOU", chars: ["A", "E", "I", "O", "U"] },
    // Not a letter group in itself -- it is the hint that the field beside it
    // takes one. "A-E" is the shape a teacher types for "this week's letters".
    { key: "first5", label: "A\u2013E", chars: ["A", "B", "C", "D", "E"] }
  ];

  function buildBookRangeControl(bookBtn) {
    if (!bookBtn || document.getElementById("pt-book-range")) return;
    /* Only offer presets this page can actually honour. "A-Z" on a page whose
       charset is punctuation is a button that does nothing, and the whole
       control is pointless when only "everything" is left. */
    const have = new Set(CHARS.map((c) => c.toLocaleUpperCase(CASE_LOCALE)));
    const presets = BOOK_PRESETS.filter((pr) => !pr.chars || pr.chars.some((c) => have.has(c)));
    if (presets.length < 2) return;
    const wrap = document.createElement("div");
    wrap.className = "pt-choice-row pt-book-range";
    wrap.id = "pt-book-range";
    wrap.setAttribute("role", "radiogroup");
    wrap.setAttribute("aria-label", T.letterWord);
    const custom = document.createElement("input");
    const chips = [];
    const select = (key) => {
      chips.forEach((c) => {
        const on = c.dataset.key === key;
        c.classList.toggle("is-active", on);
        c.setAttribute("aria-checked", on ? "true" : "false");
      });
    };
    presets.forEach((preset) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-choice pt-choice-sm";
      b.dataset.key = preset.key;
      b.textContent = preset.label;
      b.setAttribute("role", "radio");
      const on = preset.key === "all";
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.addEventListener("click", () => { bookRange = preset.chars; custom.value = ""; select(preset.key); });
      chips.push(b);
      wrap.appendChild(b);
    });
    custom.type = "text";
    custom.className = "pt-book-range-input";
    custom.maxLength = 40;
    custom.placeholder = "A-E";
    // An input with only a placeholder is an unlabelled form control, which is
    // one of the accessibility gate's blocking classes. This is its real name.
    custom.setAttribute("aria-label", T.letterWord);
    custom.addEventListener("input", () => {
      bookRange = parseRange(custom.value);
      select(custom.value.trim() ? null : "all");
    });
    wrap.appendChild(custom);

    /* Cards per page, its own radiogroup so the two axes are not conflated.
       Its accessible name is T.pageCount.one -- the locale's own word for
       "page", already translated in all eight. */
    const perWrap = document.createElement("div");
    perWrap.className = "pt-choice-row pt-book-per";
    perWrap.setAttribute("role", "radiogroup");
    perWrap.setAttribute("aria-label", T.pageCount.one);
    const perChips = [];
    [1, 2, 4].forEach((n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-choice pt-choice-sm";
      b.textContent = String(n);
      b.setAttribute("role", "radio");
      const on = n === 1;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.addEventListener("click", () => {
        bookPerPage = n;
        perChips.forEach((c) => {
          const sel = c === b;
          c.classList.toggle("is-active", sel);
          c.setAttribute("aria-checked", sel ? "true" : "false");
        });
      });
      perChips.push(b);
      perWrap.appendChild(b);
    });
    wrap.appendChild(perWrap);
    bookBtn.parentNode.insertBefore(wrap, bookBtn);
  }

  // With no arguments this is the legacy book (the frozen page's range and
  // 1 / 2 / 4 control); printLetterSet() passes its own set at one per page.
  // The legacy buttons register this directly as a click listener, so the
  // first argument can be the click event: only an array counts as a set.
  function printAlphabetBook(charsArg, perArg) {
    const book = document.createElement("div");
    book.className = "bubble-print-book";
    const chars = Array.isArray(charsArg) ? charsArg : bookChars();
    const per = typeof perArg === "number" ? perArg : bookPerPage;
    for (let i = 0; i < chars.length; i += per) {
      const page = document.createElement("div");
      page.className = "bubble-print-book-page" + (per > 1 ? " is-" + per + "up" : "");
      chars.slice(i, i + per).forEach((ch) => {
        // At one per page the card IS the page, so the single-page layout is
        // byte-for-byte what it always was and needs no new CSS to hold up.
        const card = per > 1 ? document.createElement("div") : page;
        if (per > 1) card.className = "pt-card";
        const t = document.createElement("h3");
        t.className = "bubble-print-title";
        // The credit lives in the footer block now (attachCredit), with a QR
        // beside it, so the heading stops repeating the URL.
        const own = withName(moreTitle("letters"), "");
        t.textContent = own ? own + " \u00b7 " + charLabel(ch) : nounCharLabel(cap(NOUN), ch);
        card.appendChild(t);
        // The figure gets its own box so the page can flex: title and credit
        // take their natural height, this absorbs the rest. Same reason the
        // single-character print has one — see .pt-fill-page in style.css.
        const figure = document.createElement("div");
        figure.className = "bubble-figure";
        figure.appendChild(RENDER === "glyph" ? bigGlyphForPrint(ch) : (RENDER === "dots" ? singleDotSVG(ch) : outlineSVG(ch, { overlay: strokeOverlayOn() })));
        card.appendChild(figure);
        if (per > 1) page.appendChild(card);
      });
      if (per > 1) {
        const cut = document.createElement("p");
        cut.className = "pt-cut-hint";
        cut.textContent = T.puzzleCut;
        page.appendChild(cut);
      }
      if (moreFooterOn("letters", false)) page.appendChild(nameDateRow());
      book.appendChild(page);
    }
    printWrap("", book, "alphabet_book");
  }

  function printAlphabetSheet() {
    const sheet = document.createElement("div");
    sheet.className = "bubble-print-sheet";
    CHARS.forEach((ch) => sheet.appendChild(RENDER === "glyph" ? bigGlyphForPrint(ch) : (RENDER === "dots" ? singleDotSVG(ch) : outlineSVG(ch, { small: true, overlay: strokeOverlayOn() }))));
    // Above the letters, not below: this sheet flows across pages with no
    // page units, so a line at the end would land on the last page only.
    let body = sheet;
    if (moreFooterOn("letters", false)) {
      body = document.createElement("div");
      body.appendChild(nameDateRow());
      body.appendChild(sheet);
    }
    // The credit is in the footer block now (attachCredit), with a QR beside
    // it, so the heading stops carrying a second copy of the domain.
    // T.alphabetWord, as the tiled print's title already uses: this read
    // " alphabet" in English on every locale page until 2026-09-23.
    printWrap(withName(moreTitle("letters"), "") || cap(NOUN) + " " + T.alphabetWord, body, "alphabet_sheet");
  }

  /* ---------------------------------------------------------------
     "Print size" — bulletin-board / poster tiling for the full A–Z
     alphabet print (forum-evidenced pain: "letters for bulletin board!!",
     large display letters at 2–4in, not one more fixed-size sheet).
     "full" is the default and pre-selected option and maps straight to the
     print handler `buildAlphabetGrid` already wires (printAlphabetSheet or
     printAlphabetBook per CFG.alphabetPrint) — completely unchanged output.
     Only "medium"/"small" branch into printAlphabetTiled() below, and that
     branch only exists at all on pages that add the optional
     #pt-size-control mount (see buildSizeControl). Pages that don't add the
     mount never build this control and never see the new code path.
     --------------------------------------------------------------- */
  const SIZE_PRESETS = [
    { key: "full",   heightIn: null, label: T.size.full.label,   hint: T.size.full.hint },
    { key: "medium", heightIn: 4,    label: T.size.medium.label, hint: T.size.medium.hint },
    { key: "small",  heightIn: 2,    label: T.size.small.label,  hint: T.size.small.hint }
  ];
  let alphaSizeKey = "full";

  // Conservative usable print area, safe across both US Letter (8.5x11in)
  // and A4 (8.27x11.69in) with room left for default browser print margins
  // plus the page title line — the same portrait budget printAlphabetBook's
  // own fixed 8.2in single-letter height already assumes.
  // Historical defaults; the live values follow the print-settings panel
  // (printArea()) so a "4 in" letter tiles correctly on A4 or Letter,
  // portrait or landscape.
  const TILE_GAP_IN = 0.25;

  // How tall a rendered character is relative to its width, per render mode
  // — used to size each tile's grid column so a "4 in" letter really is
  // ~4in tall on paper, not just labeled that way.
  function tileAspect() {
    if (RENDER === "glyph") return 1.6; // "A a" pair (glyph mode) is wider than tall
    return 200 / 240; // outlineSVG / singleDotSVG's own viewBox ratio
  }

  // How many CHARS fit on one tiled page at a given letter height, and the
  // grid geometry to lay them out — the floor() below guarantees the tiles
  // never overflow the safe usable area even when the division isn't exact.
  function tileLayout(heightIn) {
    const cellW = heightIn * tileAspect();
    const area = printArea();
    const cols = Math.max(1, Math.floor((area.w + TILE_GAP_IN) / (cellW + TILE_GAP_IN)));
    const rows = Math.max(1, Math.floor((area.h + TILE_GAP_IN) / (heightIn + TILE_GAP_IN)));
    return { cols: cols, rows: rows, perPage: cols * rows, cellW: cellW };
  }

  // The whole A–Z (or A–Z + 0–9) run, tiled several-per-page at a fixed real
  // letter height, paginated across as many sheets as needed — the
  // "bulletin board" size option. Reuses the exact same per-character figure
  // the compact sheet/book prints already draw (outlineSVG / singleDotSVG /
  // bigGlyphForPrint) and the same printWrap print call as every other
  // multi-page job in this file — just a new size-driven grid layout, no new
  // render primitive and no new print mechanism.
  /* Reference height for a printed single letter: one glyph on a portrait
     sheet inside the default margins. A tile at that height keeps the page's
     own stroke; anything smaller is thinned on a square-root curve, which
     holds visual weight far better than scaling linearly while still opening
     the counters back up. 2in -> 0.5, 4in -> 0.71, 8in -> 1. */
  const TILE_STROKE_REF_IN = 8;
  function tileStrokeScale(heightIn) {
    const h = Math.max(0.5, Number(heightIn) || TILE_STROKE_REF_IN);
    return Math.min(1, Math.sqrt(h / TILE_STROKE_REF_IN));
  }

  function printAlphabetTiled(sizeKey) {
    const preset = SIZE_PRESETS.filter((p) => p.key === sizeKey)[0] || SIZE_PRESETS[1];
    const heightIn = preset.heightIn || 4;
    const layout = tileLayout(heightIn);
    const small = heightIn <= 2;
    const pages = [];
    for (let i = 0; i < CHARS.length; i += layout.perPage) pages.push(CHARS.slice(i, i + layout.perPage));

    const root = document.createElement("div");
    root.className = "pt-tile-set";
    pages.forEach((chunk, pi) => {
      const page = document.createElement("div");
      page.className = "pt-tile-page";
      const title = document.createElement("h3");
      title.className = "bubble-print-title";
      /* Same: the per-page footer carries the credit, so it comes off the
         heading. Every word here is now the locale's own: NOUN from the
         page config, preset.label from T.size, and alphabetWord /
         pageCount.one / ofWord from the i18n table. Until 2026-09-16 this
         read "alphabet ... page 1 of 3" in English on all 16 non-EN pages
         that offer tiled printing. The separator is the middle dot the
         table already uses in lowerSuffix, never an em dash. */
      const own = withName(moreTitle("letters"), "");
      title.textContent = (own || cap(NOUN) + " " + T.alphabetWord + " \u00b7 " + preset.label) +
        " \u00b7 " + T.pageCount.one + " " + (pi + 1) + " " + T.ofWord + " " + pages.length;
      page.appendChild(title);

      const grid = document.createElement("div");
      grid.className = "pt-tile-grid";
      grid.style.gridTemplateColumns = "repeat(" + layout.cols + ", " + layout.cellW.toFixed(2) + "in)";
      grid.style.gap = TILE_GAP_IN.toFixed(2) + "in";
      chunk.forEach((ch) => {
        const cell = document.createElement("div");
        cell.className = "pt-tile-cell";
        cell.style.height = heightIn.toFixed(2) + "in";
        cell.appendChild(RENDER === "glyph" ? bigGlyphForPrint(ch) : (RENDER === "dots" ? singleDotSVG(ch, { small: small }) : outlineSVG(ch, { small: small, strokeScale: tileStrokeScale(heightIn), overlay: strokeOverlayOn() })));
        grid.appendChild(cell);
      });
      page.appendChild(grid);
      if (moreFooterOn("letters", false)) page.appendChild(nameDateRow());
      root.appendChild(page);
    });
    printWrap("", root, "alphabet_tiled");
  }

  // "Print size" radiogroup (#pt-size-control). A page may declare the mount
  // itself; a page that prints an alphabet sheet and does not declare it gets
  // one created at runtime (see below), so this is not opt-in. "Full page" is
  // pre-selected, so the default output is unchanged until the visitor
  // actively picks Medium or Small.
  function buildSizeControl() {
    /* Mount it for a page that prints an alphabet and never declared the hook.
       All 24 English landings gained the control on 2026-09-13; sixteen locale
       pages that print the same A-Z sheet did not, among them
       es/imprimibles/moldes-de-letras, the third-largest Bing click page on
       the site. Created here rather than added to sixteen files for the reason
       the injected PNG button already records: the markup is identical on
       every one of them, and a runtime mount keeps a UI control out of the
       parity, locale-translation and em-dash gates. The control labels itself
       from T.size.label, which ships in all eight languages, so this adds no
       string anywhere. Only where alphaPrint exists -- a size control on a
       page with no alphabet sheet would be a control with no consequence. */
    /* The book button counts too (2026-09-25): dot-to-dot-alphabet and its
       Spanish mirror print the A-Z only as a book, so the "bulletin board"
       sizes had no way in there. The book button now routes to the tiled
       print exactly as the alphabet button does. */
    const batchBtn = el.alphaPrint || el.bookPrint;
    if (!el.sizeControl && batchBtn) {
      const field = document.createElement("div");
      field.className = "pt-size-field";
      const mount = document.createElement("div");
      mount.id = "pt-size-control";
      field.appendChild(mount);
      const host = batchBtn.closest(".bubble-actions, .pt-actions") || batchBtn;
      host.insertAdjacentElement("beforebegin", field);
      el.sizeControl = mount;
    }
    if (!el.sizeControl) return;
    // Label itself when the page did not supply one. T.size.label ships
    // translated in all eight locales, so a hub only has to declare the bare
    // mount and nothing about print size has to be authored per language.
    // Pages that already carry a .pt-size-field-label (the EN hubs, the six
    // Spanish-alphabet pages) keep theirs and get no second heading.
    const field = el.sizeControl.parentNode;
    if (field && !field.querySelector(".pt-size-field-label")) {
      const lab = document.createElement("p");
      lab.className = "pt-size-field-label";
      lab.textContent = T.size.label;
      field.insertBefore(lab, el.sizeControl);
    }
    const group = document.createElement("div");
    group.className = "pt-choice-row pt-size-row";
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", T.size.label);
    SIZE_PRESETS.forEach((preset) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-choice";
      const on = preset.key === alphaSizeKey;
      b.classList.toggle("is-active", on);
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.appendChild(document.createTextNode(preset.label));
      const small = document.createElement("small");
      small.textContent = preset.hint;
      b.appendChild(small);
      b.addEventListener("click", () => {
        alphaSizeKey = preset.key;
        trackEngage("size", preset.key);
        $$(".pt-choice", group).forEach((o) => {
          const isOn = o === b;
          o.classList.toggle("is-active", isOn);
          o.setAttribute("aria-checked", isOn ? "true" : "false");
        });
        updateSheetCost();
      });
      group.appendChild(b);
    });
    el.sizeControl.appendChild(group);
  }

  /* A per-letter spoke is a dead end without this (audit 2026-09-13).
     /printables/alphabet-coloring-pages/letter-a/ mounts #pt-panel and
     #pt-print-root and nothing else: you could print A, and to print the
     alphabet -- the job a teacher actually arrived with -- you had to notice
     the A-Z list further down, click through to the hub and find its batch
     button. The 223 spokes are 73% of the printables estate and earned about
     $0.50 between them in 18 days; a dead end is part of why.

     Built in JS from strings the engine already ships in all eight locales
     (T.printBook, T.size.*), so 223 pages in 8 languages gain the batch print
     without one line of new copy or one hand-edited page. Only ever added
     where the page has a sheet panel, no strip and no batch button of its own
     -- a hub keeps exactly the markup it declares. */
  /* Hubs too, since 2026-09-25 (owner: print size is a standard option on
     every letter page). The cursive and calligraphy alphabets and six
     Indonesian hubs had a letter picker and a single-letter print, and no
     way to print the alphabet as a whole -- so print size had nothing to act
     on. A hub with its own alphabet or book button still keeps exactly the
     markup it declares; only a hub with neither gets this section. */
  function buildSpokeBatch() {
    if (!el.panel || el.alphaPrint || el.bookPrint) return;
    if (!Array.isArray(CHARS) || CHARS.length < 2) return;

    const wrap = document.createElement("section");
    wrap.className = "pt-spoke-batch";

    const field = document.createElement("div");
    field.className = "pt-size-field";   // buildSizeControl() adds the label
    const mount = document.createElement("div");
    mount.id = "pt-size-control";
    field.appendChild(mount);
    el.sizeControl = mount;
    wrap.appendChild(field);

    const actions = document.createElement("div");
    actions.className = "bubble-actions pt-batch-actions";
    const book = document.createElement("button");
    book.type = "button";
    // Secondary: "Print this letter" in the card above is this page's primary
    // job, and two purple buttons in one column read as two primaries.
    book.className = "bubble-btn";
    book.dataset.ptPdf = "1";
    book.textContent = PO.savePdf;
    book.addEventListener("click", printLetterSet);
    actions.appendChild(book);
    wrap.appendChild(actions);
    wrap.appendChild(makePdfHint());

    el.panel.insertAdjacentElement("afterend", wrap);
    buildBatchControl(book);
  }

  function buildAlphabetGrid() {
    if (!BATCH_FROZEN) {
      const btn = el.alphaPrint || el.bookPrint;
      if (btn) {
        [el.alphaPrint, el.bookPrint].filter(Boolean).forEach((b) => b.addEventListener("click", printLetterSet));
        buildBatchControl(btn);
      }
      paintAlphabetGrid();
      return;
    }
    buildSizeControl();
    if (el.bookPrint) {
      el.bookPrint.addEventListener("click", () => {
        if (el.sizeControl && alphaSizeKey !== "full") { printAlphabetTiled(alphaSizeKey); return; }
        printAlphabetBook();
      });
      buildBookRangeControl(el.bookPrint);
    }
    if (el.alphaPrint) {
      const bookMode = CFG.alphabetPrint === "book";
      const printDefault = bookMode ? printAlphabetBook : printAlphabetSheet;
      el.alphaPrint.addEventListener("click", () => {
        if (el.sizeControl && alphaSizeKey !== "full") { printAlphabetTiled(alphaSizeKey); return; }
        printDefault();
      });
      if (!bookMode) {
        const bookBtn = document.createElement("button");
        bookBtn.type = "button";
        bookBtn.className = "bubble-btn";
        bookBtn.dataset.ptPdf = "1";
        bookBtn.textContent = T.printBook;
        bookBtn.addEventListener("click", printAlphabetBook);
        el.alphaPrint.insertAdjacentElement("afterend", bookBtn);
        buildBookRangeControl(bookBtn);
      }
    }
    paintAlphabetGrid();
  }

  /* The cells alone, separated from the one-time wiring above so a letterform
     change can repaint them. buildAlphabetGrid() binds click handlers to
     #pt-alphabet-print and inserts the book button next to it, so calling the
     whole thing twice would double-bind the print action and grow a second
     button; this half clears first and is safe to call on every repaint. */
  function paintAlphabetGrid() {
    if (!el.alphaGrid) return;
    el.alphaGrid.innerHTML = "";
    CHARS.forEach((ch) => {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "bubble-alpha-cell";
      cell.setAttribute("aria-label", nounCharLabel(cap(NOUN), ch) + " — open");
      cell.appendChild(RENDER === "glyph" ? smallGlyphCell(ch) : (RENDER === "dots" ? singleDotSVG(ch, { small: true }) : outlineSVG(ch, { small: true })));
      cell.addEventListener("click", () => {
        selectChar(ch);
        trackEngage("grid_pick", charKind(ch));
        if (el.panel) el.panel.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      el.alphaGrid.appendChild(cell);
    });
  }

  function smallGlyphCell(ch) {
    const s = document.createElement("span");
    s.className = "pt-glyph-cell";
    s.textContent = renderGlyph(ch.toLocaleUpperCase(CASE_LOCALE)) + " " + renderGlyph(ch.toLocaleLowerCase(CASE_LOCALE));
    return s;
  }

  /* ---------------------------------------------------------------
     Section: ruled practice sheet (model + trace + baseline rows)
     --------------------------------------------------------------- */

  function buildPracticeSheet() {
    const overlayOn = strokeOverlayOn();
    const sheet = document.createElement("div");
    sheet.className = "cursive-print-sheet" + (overlayOn ? " pt-stroke-on" : "") + (RENDER === "glyph" ? " pt-practice-glyph" : "");
    CHARS.forEach((ch) => {
      const row = document.createElement("div");
      row.className = "cursive-print-row";
      const model = document.createElement("span");
      model.className = "cursive-print-model";
      const trace = document.createElement("span");
      trace.className = "cursive-print-trace";
      if (RENDER === "glyph") {
        model.textContent = renderGlyph(ch.toLocaleUpperCase(CASE_LOCALE)) + " " + renderGlyph(ch.toLocaleLowerCase(CASE_LOCALE));
        trace.textContent = renderGlyph(ch.toLocaleUpperCase(CASE_LOCALE)) + " " + renderGlyph(ch.toLocaleLowerCase(CASE_LOCALE));
      } else {
        // Model column only ever shows the uppercase letter (CHARS is A-Z +
        // 0-9), so the overlay's uppercase coverage lines up exactly here.
        model.appendChild(outlineSVG(ch, { small: true, overlay: overlayOn }));
        model.classList.add("pt-model-svg");
        trace.textContent = /[0-9]/.test(ch) ? ch : (ch + " " + ch.toLocaleLowerCase(CASE_LOCALE));
      }
      const line = document.createElement("span");
      line.className = "cursive-print-line";
      row.appendChild(model); row.appendChild(trace); row.appendChild(line);
      sheet.appendChild(row);
    });
    /* Localized 2026-09-23: this was cap(NOUN) + " practice sheet" on every
       page, so the Spanish, French, Italian, Polish and Portuguese cursive
       sheets printed "Cursiva practice sheet" at the top of the PDF. The
       wording is each locale's own, harvested from its pages. */
    const practiceTitle = withName(moreTitle("letters"), "") || T.practiceTitle.replace("{Noun}", cap(NOUN));
    if (RENDER === "glyph") {
      /* One page, two columns, type sized to the paper: see fitPracticeSheet().
         The outline-mode sheet keeps flowing, because its model is a 100px
         letter tile and 36 rows of those do not shrink to a page and stay a
         letter to trace. */
      sheet.classList.add("pt-practice-fit");
      sheet.style.setProperty("--pt-practice-rows", String(Math.ceil(CHARS.length / 2)));
      const page = document.createElement("div");
      page.className = "pt-sheet-page is-fitted pt-practice-page";
      page.appendChild(sheet);
      if (moreFooterOn("letters", false)) page.appendChild(nameDateRow());
      printWrap(practiceTitle, page, "practice_sheet");
      return;
    }
    if (moreFooterOn("letters", false)) sheet.appendChild(nameDateRow());
    printWrap(practiceTitle, sheet, "practice_sheet");
  }

  /* ---------------------------------------------------------------
     Section: personalized name / word worksheet
     --------------------------------------------------------------- */

  const NAME_DEMO = CFG.nameDemo || "Alex";

  // Optional style/colour designer for the name tool (CFG.nameStyles — the
  // graffiti-generator pages). Each entry: { key, font, strokeWidth,
  // letterSpacing }; the buttons themselves are page-authored (crawlable,
  // translated) inside #pt-name-styles, same pattern as the handwriting
  // script picker. Absent config leaves every existing page untouched.
  const NAME_STYLES = Array.isArray(CFG.nameStyles) && CFG.nameStyles.length ? CFG.nameStyles : null;
  let nameStyleKey = NAME_STYLES ? NAME_STYLES[0].key : null;

  function activeNameStyle() {
    if (!NAME_STYLES) return null;
    return NAME_STYLES.find((s) => s.key === nameStyleKey) || NAME_STYLES[0];
  }

  function nameSolidOn() { return !!(el.nameSolid && el.nameSolid.checked); }

  // Render options for one name row/preview. kind: "preview" | "model" |
  // "trace". Without a designer this returns the legacy opts unchanged.
  function nameRenderOpts(kind) {
    const style = activeNameStyle();
    if (!style) return { solid: kind === "model" };
    const o = {
      font: style.font,
      spacing: style.letterSpacing != null ? style.letterSpacing : LETTER_SPACING,
      skew: style.skew
    };
    const solid = nameSolidOn();
    if (kind === "trace") {
      // Trace rows stay the light guide regardless of colour choices —
      // they exist to be drawn over.
      o.solid = false;
      return o;
    }
    if (solid) {
      o.solid = true;
      o.fill = el.nameFill ? el.nameFill.value : INK;
      o.strokeColor = el.nameStroke ? el.nameStroke.value : INK;
      o.strokeWidth = Math.max(3, Math.round((style.strokeWidth != null ? style.strokeWidth : STROKE) / 2));
    } else if (kind === "model") {
      o.solid = true;
    } else {
      // Hollow preview: the page's fat colour-it-in outline, in the chosen
      // style's own weight, outline colour still user-pickable.
      o.solid = false;
      o.strokeColor = el.nameStroke ? el.nameStroke.value : INK;
      o.strokeWidth = style.strokeWidth != null ? style.strokeWidth : STROKE;
    }
    return o;
  }

  function setNameStyle(key) {
    if (!NAME_STYLES) return;
    const style = NAME_STYLES.find((s) => s.key === key) || NAME_STYLES[0];
    nameStyleKey = style.key;
    FONT_WEIGHT = styleWeight(style);
    if (el.nameStyles) {
      $$(".pt-name-style-opt", el.nameStyles).forEach((b) => {
        const on = b.dataset.style === nameStyleKey;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    withFont(renderNamePreview, nameFontFamily());
  }

  // First family name of the active style, for document.fonts.load.
  function nameFontFamily() {
    const style = activeNameStyle();
    if (!style || !style.font) return null;
    const first = String(style.font).split(",")[0].trim();
    return first.replace(/^['"]|['"]$/g, "");
  }

  /* Case on the name sheet (PR-17). The three generator tools have carried a
     case control since they shipped and the name tool never did, so a teacher
     could not print EMMA for a child still learning capitals, or emma for one
     who has moved on -- while applyCase() sat right there, reading a select
     the name tool does not have.

     Two toggle chips rather than a four-option select, because a select needs
     "As typed" and "Title Case" in eight languages and neither exists in the
     table, while T.caseUpper and T.caseLower are already there and already
     harvested. Pressing the active chip releases it, so all three outcomes
     are reachable from two translated words. The visible chip is the
     letterform itself, which needs no translation; the accessible name is
     this locale's own word. Same pattern, and the same reasoning, as the
     dot-to-dot page's case chips. */
  let nameCase = "as-typed";
  /* PR-19 -- the same word, on another kind of sheet.

     One name could become a tracing sheet, a coloring page, a dot-to-dot, a
     puzzle and a banner, and nothing on any of those pages offered the next
     one: the journey map's own arrows existed as a diagram and as zero links.
     Preset URLs already make it a link rather than a build, so this carries
     whatever is typed into the sibling tool that takes a word.

     ENGLISH ONLY, and that is a requirement rather than a shortcut: every
     destination is an English tool, and linking one from a locale page is
     exactly what the locale-native internal linking rule forbids. The labels
     are read from the page's own rendered footer, so they cannot drift from
     the site's own names for these tools and nothing is authored here.

     Runtime rather than static markup, unlike the /learn/ bridge: the href
     carries a word that only exists once someone types it, so there is no
     crawlable link to lose.

     Revised 2026-10-16: the English-only bail was right for English
     destinations, and the locale pages now link to their own name sheets
     instead (printPrefs.js NAME_KIT). This list is what the frozen
     block-letters page still renders; every other page reads
     printPrefs.js NAME_SHEETS_EN, which adds the monogram and label tools. */
  const CARRY_TOOLS = [
    "/printables/name-tracing/", "/printables/cursive-name/",
    "/printables/handwriting-worksheet-generator/",
    "/printables/coloring-page-maker/", "/printables/dot-to-dot-name/",
    "/printables/name-puzzle-maker/", "/printables/banner-maker/",
    "/printables/bubble-name/", "/printables/graffiti-name/", "/printables/calligraphy-name/"
  ];
  /* letter-tracing and sight-word-tracing left this list on 2026-09-22: one
     practises letters only (CFG.genLetters) and the other prints only its own
     Dolch and Fry words (CFG.fixedWords), so a name carried to either would
     arrive as something that page does not make. The four name pages joined
     it, which needs their links in the footer's Generators column, where the
     labels are read from. */
  /* PR-12 -- "how many sheets will this cost me?" was unanswerable before
     pressing the button, on a family whose own community evidence is
     "we can only afford printer ink a couple times a year". Every number here
     is already computed: the roster length for a class set, tileLayout()'s
     perPage for a tiled alphabet. This only displays what the engine knows.
     T.sheets and T.pageCount ship in all eight languages, so it needs no
     string; the paper is named by printPrefs rather than the hardcoded
     "US Letter" the meta line used to print in every locale. */
  function sheetCostText(count, pages) {
    const bits = [];
    if (count > 1) bits.push(count + " " + T.sheets);
    if (pages > 1) bits.push(pages + " " + plural(pages, T.pageCount));
    // The paper qualifies a count; on its own it is not a cost, and a line
    // reading only "US Letter" under a button is noise.
    if (bits.length && PP && PP.paperLabel) bits.push(PP.paperLabel());
    return bits.join(" \u00b7 ");
  }
  function updateSheetCost() {
    const host = $("#pt-sheet-cost");
    if (!host) return;
    const roster = primaryRoster();
    const n = roster ? rosterEntries(roster).length : 0;
    // A roster's own page count, which the line never reported: at 1 it is
    // the number every teacher was already paying, and it is what makes the
    // N chips above legible without a sentence.
    let pages = n > 1 ? Math.ceil(n / (nUp > 1 ? nUp : 1)) : 0;
    const job = listJobPages(n);
    if (job != null) pages = job;
    if (BATCH_FROZEN && el.sizeControl && alphaSizeKey !== "full") {
      const preset = SIZE_PRESETS.filter((x) => x.key === alphaSizeKey)[0];
      if (preset && preset.heightIn) {
        const per = tileLayout(preset.heightIn).perPage;
        if (per > 0) pages = Math.ceil(CHARS.length / per);
      }
    }
    const text = sheetCostText(n, pages);
    host.textContent = text;
    host.hidden = !text;
    syncNUpField(n);
  }
  /* The chips stay on the page from the start, so a visitor sees that a class
     set can share paper before typing a list, and are switched off until the
     list holds two entries, which is when N-per-sheet changes anything. The
     one-line hint is English only (NUP_HINT); every other language shows the
     label and the switched-off chips, both already in its own words. */
  const NUP_HINT = { en: "Works once the list has two or more lines." };
  function syncNUpField(n) {
    const field = $(".pt-nup-field");
    if (!field) return;
    const off = n < 2;
    // The frozen block-letters page keeps the old rule: hidden below two.
    if (BATCH_FROZEN) { field.hidden = off; return; }
    $$(".pt-nup-row .pt-choice", field).forEach((b) => { b.disabled = off; });
    const row = $(".pt-nup-row", field);
    if (row) row.setAttribute("aria-disabled", off ? "true" : "false");
    field.classList.toggle("is-off", off);
    const hint = $(".pt-nup-hint", field);
    if (hint) hint.hidden = !off;
  }
  /* The word-list tools print more than one page per child, and the line
     counted one: a 3-name spelling class set read "3 sheets · 3 pages" over a
     12-page PDF. These count the pages the print functions below emit, in
     the same order: spelling chunks every child's whole plan through
     appendSheetPages(), and the puzzles add one key page per sheet. null on
     any other page, which keeps the roster count above. */
  function listJobPages(n) {
    const per = nUp > 1 ? nUp : 1;
    const sets = n >= 2 ? n : 1;
    if (el.spInput && el.spPreview) {
      const parsed = spParse();
      const plan = parsed.words.length ? spPlan(parsed.words) : [];
      return Math.ceil(sets * plan.length / per);
    }
    const answer = el.searchInput ? searchAnswerOn() : (el.cwInput ? cwAnswerOn() : (el.scInput ? scAnswerOn() : null));
    if (answer == null) return null;
    const sheets = n >= 2 ? Math.ceil(n / per) : 1;
    return answer ? sheets * 2 : sheets;
  }
  /* PR-33 -- "give students fewer items per page or line" is a named
     accommodation (Understood.org states it twice), and the row count was the
     only density lever on these sheets while every select started at 2. One
     row is a real setting for a child who cannot face a full page, and it is
     one <option> whose label is a digit, so it needs no translating. Added at
     runtime rather than to each page's HTML for the same reason the size
     control is: identical markup everywhere, and it keeps a UI change out of
     the copy gates. */
  function addLowDensityOption(sel) {
    if (!sel || sel.querySelector('option[value="1"]')) return;
    const o = document.createElement("option");
    o.value = "1";
    o.textContent = "1";
    sel.insertBefore(o, sel.firstChild);
  }

  /* PR-11 -- N-per-sheet. A 30-name class set cost 30 sheets of paper, on a
     family whose own community evidence is "we can only afford printer ink a
     couple times a year". Every sheet builder below already emitted one
     .pt-sheet-page per item, so grouping them is the whole feature.

     1 and 4, never 2, and that is geometry rather than an omission. A portrait
     sheet dropped unrotated into half a portrait page scales by 0.5 -- the
     same factor a 2x2 grid uses -- so unrotated 2-up prints the SAME letter
     size on twice the paper and is strictly dominated by 4-up. A 2-up worth
     offering has to rotate the sheet 90 degrees and derive its scale from
     printArea(); that is its own piece of work, not a third chip here.

     The chips are digits, so this adds no string in any language -- the same
     reasoning addLowDensityOption already records. What explains them is the
     sheet-cost line directly beneath, which is already localized and now
     reports a roster's page count at whatever N is selected: 30 sheets / 30
     pages at 1, 30 sheets / 8 pages at 4. */
  const NUP_CHOICES = [1, 4];
  let nUp = 1;

  function appendSheetPages(container, items, makeNode) {
    const per = nUp > 1 ? nUp : 1;
    for (let i = 0; i < items.length; i += per) {
      const chunk = items.slice(i, i + per);
      const page = document.createElement("div");
      page.className = "pt-sheet-page";
      if (per === 1) {
        const only = makeNode(chunk[0], i);
        page.appendChild(only);
        markFittedPage(page, only);
      } else {
        page.classList.add("is-nup", "is-nup-" + per);
        /* The cells live in their own grid rather than directly on the page,
           because the page also carries chrome it does not control: printWrap
           inserts the job title into the unit when a job is exactly one page,
           and attachCredit appends the credit to every unit. Both were landing
           in grid cells -- measured, the title took cell 1 and pushed the
           fourth sheet into the credit's auto row at 0px tall, and its
           min-content width split the columns 504/205 instead of in half.
           A flex column with the grid as its one growing child lets the title
           and the credit claim their natural height and the sheets take what
           is left, so nothing here has to know how tall a heading is. */
        const grid = document.createElement("div");
        grid.className = "pt-nup-grid";
        chunk.forEach((it, j) => {
          const cell = document.createElement("div");
          cell.className = "pt-nup-cell";
          cell.appendChild(makeNode(it, i + j));
          grid.appendChild(cell);
        });
        page.appendChild(grid);
      }
      container.appendChild(page);
    }
  }

  function setNUp(n) {
    nUp = NUP_CHOICES.indexOf(n) === -1 ? 1 : n;
    const row = $("#pt-nup-row");
    if (row) $$(".pt-choice", row).forEach((b) => {
      const on = Number(b.dataset.nup) === nUp;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    updateSheetCost();
  }

  /* Only where a roster exists: N-per-sheet changes nothing on a page that
     prints one sheet, and a control with no consequence is the defect the
     print-settings panel already records. Named by T.classSet, which ships in
     all eight languages and is the thing being configured.

     "A roster exists" was read as "the textarea exists", which is true the
     moment the page loads. So a visitor who had typed nothing met two bare
     digits, 1 and 4, with no label and — because the sheet-cost line that is
     their entire explanation only appears at two names or more — nothing
     under them either. The chips followed the same rule as the line they are
     explained by: hidden until the roster holds enough names for N-per-sheet
     to change anything. updateSheetCost() owns both.

     Revised 2026-11-01: hidden meant a visitor never learned the control
     existed until a list was typed. The field now shows from the start with
     its chips switched off below two entries (syncNUpField), so what the
     chips DO is unchanged; only their visibility moved. */
  function mountNUp() {
    if ($("#pt-nup-row") || !primaryRoster()) return;
    const host = $("#pt-sheet-cost");
    if (!host) return;
    /* The chips shipped as two bare digits with no visible label, on the
       reasoning that digits need no translating and the sheet-cost line below
       them is the explanation. The line is a consequence, not a name: it reads
       "30 sheets · 8 pages · US Letter" and never says what the 1 and the 4
       are. T.classSet, the group's old accessible name, is worse than nothing
       here — "Class set: one sheet per name" contradicts the 4 chip.

       T.sheetsPerPage is what the control actually sets, in this engine's own
       vocabulary: `sheets` is what it already calls one child's worksheet and
       `pageCount` is what it already calls a side of paper, so the label and
       the line beneath it use one word for one thing. Every word of all eight
       is attested on this site's own pages in that language (audit:locale-
       attestation, 2026-09-20), and the prepositions were taken from each
       locale's existing classSet string rather than chosen. */
    const field = document.createElement("div");
    field.className = "pt-nup-field";
    const lab = document.createElement("span");
    lab.className = "pt-field-label";
    lab.id = "pt-nup-label";
    lab.textContent = T.sheetsPerPage;
    field.appendChild(lab);
    const row = document.createElement("div");
    row.id = "pt-nup-row";
    row.className = "pt-choice-row pt-nup-row";
    // The visible label names the group, so a screen reader and the page say
    // the same thing rather than two different ones.
    row.setAttribute("role", "radiogroup");
    row.setAttribute("aria-labelledby", lab.id);
    NUP_CHOICES.forEach((n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-choice";
      b.dataset.nup = String(n);
      b.textContent = String(n);
      b.setAttribute("role", "radio");
      const on = n === nUp;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
      b.addEventListener("click", () => setNUp(n));
      row.appendChild(b);
    });
    field.appendChild(row);
    if (NUP_HINT[LANG] && !BATCH_FROZEN) {
      const hint = document.createElement("p");
      hint.className = "pt-nup-hint pt-field-hint";
      hint.id = "pt-nup-hint";
      hint.textContent = NUP_HINT[LANG];
      field.appendChild(hint);
      row.setAttribute("aria-describedby", hint.id);
    }
    host.insertAdjacentElement("beforebegin", field);
    syncNUpField(0);
  }

  function mountSheetCost() {
    if ($("#pt-sheet-cost")) return;
    const btn = el.namePrint || el.genPrint || el.designPrint || el.puzzlePrint || el.searchPrint || el.cwPrint || el.scPrint || el.spPrint || el.alphaPrint;
    if (!btn) return;
    const out = document.createElement("p");
    out.id = "pt-sheet-cost";
    out.className = "pt-sheet-cost";
    out.setAttribute("aria-live", "polite");
    out.hidden = true;
    /* .pt-preview-actions was missing from this list, so on the six tools that
       use it — coloring-page-maker, dot-to-dot-name, handwriting-worksheet-
       generator, letter-tracing, name-puzzle-maker, sight-word-tracing —
       closest() returned null and the line (and the N chips mountNUp puts
       above it) landed after the Download PDF BUTTON, wedged between two
       buttons in the middle of the action row. name-tracing looked right only
       because it happens to use .bubble-actions. */
    (btn.closest(".bubble-actions, .pt-actions, .pt-preview-actions") || btn)
      .insertAdjacentElement("afterend", out);
    const roster = primaryRoster();
    if (roster) roster.addEventListener("input", () => updateSheetCost());
    updateSheetCost();
  }

  /* The name kit (2026-10-16): the row now reaches every locale that has these
     sheets, plus the monogram and name-label tools, through printPrefs.js's
     mountNameCarry(), which the monogram and label engines call too. Each
     locale links only to its own pages, so the internal-linking rule that
     kept this English-only still holds. The frozen block-letters page keeps
     the row it had, built by the original code below with the original list,
     so its markup does not change while the freeze is on. */
  function mountCarryRow() {
    if (BATCH_FROZEN) return mountCarryRowFrozen();
    const input = primaryInput();
    if (!input || $("#pt-carry-row") || !PP || !PP.mountNameCarry) return null;
    return PP.mountNameCarry({
      word: () => input.value,
      watch: [input],
      place: (row) => {
        const host = input.closest(".pt-field, .pt-name-field") || input.parentElement;
        (host.closest("section") || host).appendChild(row);
      }
    });
  }
  function mountCarryRowFrozen() {
    const lang = (document.documentElement.getAttribute("lang") || "en").slice(0, 2).toLowerCase();
    if (lang !== "en") return null;
    const input = primaryInput();
    if (!input || $("#pt-carry-row")) return null;
    const here = window.location.pathname.replace(/\/?$/, "/");
    const links = [];
    $$("footer .footer-link").forEach((a) => {
      const href = (a.getAttribute("href") || "").replace(/\/?$/, "/");
      if (href === here || CARRY_TOOLS.indexOf(href) === -1) return;
      if (links.some((l) => l.href === href)) return;
      links.push({ href: href, label: a.textContent.trim() });
    });
    if (links.length < 2) return null;
    const row = document.createElement("div");
    row.id = "pt-carry-row";
    row.className = "pt-carry-row";
    const lab = document.createElement("span");
    lab.className = "pt-carry-label";
    lab.textContent = "Same word, another sheet:";
    row.appendChild(lab);
    links.forEach((l) => {
      const a = document.createElement("a");
      a.className = "pt-carry-link";
      a.href = l.href;
      a.textContent = l.label;
      a.dataset.carry = l.href;
      row.appendChild(a);
    });
    const host = input.closest(".pt-field, .pt-name-field") || input.parentElement;
    (host.closest("section") || host).appendChild(row);
    updateCarryRow();
    input.addEventListener("input", () => updateCarryRow());
    return row;
  }
  function updateCarryRow() {
    const row = $("#pt-carry-row");
    const input = primaryInput();
    if (!row || !input) return;
    const word = (input.value || "").trim().slice(0, 40);
    $$(".pt-carry-link", row).forEach((a) => {
      a.href = a.dataset.carry + (word ? "?name=" + encodeURIComponent(word) : "");
    });
  }

  /* "Same list, another activity" -- the word-list half of the carry row.

     A teacher types this week's list into the spelling generator, and its own
     copy sends them to the word search for "the same list as a puzzle"; the
     word search opened empty, so the list was typed again on every tool. All
     four word tools and the handwriting generator already read a list from
     their URL (?words= fills the list box, ?roster= the handwriting Word
     list), so this row only writes those links.

     Each link is serialised by wordList.toCarry(), the parser the receiving
     tool reads with: "word = clue" travels intact to the crossword and as the
     bare word everywhere else, and spelling's fr[ie]nd brackets travel only
     to spelling. What travels is the WORD list. A class
     list never goes into a link: children's names stay on this device.

     English pages only: the labels are written here, because the footer does
     not list these tools, and a locale gets the row when its labels exist. */
  const WORD_CARRY_EN = [
    { href: "/printables/spelling-worksheet-generator/", label: "Spelling worksheets", kind: "spelling" },
    { href: "/printables/word-search-maker/", label: "Word search", kind: "words" },
    { href: "/printables/word-scramble-maker/", label: "Word scramble", kind: "words" },
    { href: "/printables/crossword-maker/", label: "Crossword", kind: "clues" },
    { href: "/printables/handwriting-worksheet-generator/", label: "Handwriting worksheets", kind: "roster" }
  ];
  const WORD_CARRY_LABEL = { en: "Same list, another activity:" };
  function wordListBox() {
    return firstEl([el.spInput, el.searchInput, el.scInput, el.cwInput]);
  }
  /* The href for one destination, or the bare page when the box is empty (a
     demo list never travels). */
  function wordCarryHref(dest, box) {
    const P = window.UltraTextGen && window.UltraTextGen.wordList;
    if (!box.value.trim() || !P || !P.carryFor) return dest.href;
    // The crossword gets the paste as the crossword reads it, clues and all,
    // whichever tool it was typed on; every other tool gets the bare words.
    const list = P.carryFor(box.value, dest.kind === "roster" ? "words" : dest.kind);
    if (!list.length) return dest.href;
    const key = dest.kind === "roster" ? "roster" : "words";
    return dest.href + "?" + key + "=" + encodeURIComponent(list.slice(0, ROSTER_CAP).join("|"));
  }
  function mountWordCarry() {
    const label = WORD_CARRY_LABEL[LANG];
    const box = wordListBox();
    if (!label || !box || $("#pt-word-carry-row")) return null;
    const here = window.location.pathname.replace(/\/?$/, "/");
    if (!WORD_CARRY_EN.some((d) => d.href === here)) return null;
    const row = document.createElement("div");
    row.id = "pt-word-carry-row";
    row.className = "pt-carry-row";
    const lab = document.createElement("span");
    lab.className = "pt-carry-label";
    lab.textContent = label;
    row.appendChild(lab);
    const links = WORD_CARRY_EN.filter((d) => d.href !== here).map((d) => {
      const a = document.createElement("a");
      a.className = "pt-carry-link";
      a.href = d.href;
      a.textContent = d.label;
      a.dataset.carry = d.href;
      row.appendChild(a);
      return { a: a, dest: d };
    });
    const update = () => links.forEach((x) => { x.a.href = wordCarryHref(x.dest, box); });
    /* Under the preview and its Download PDF button, not under the list box:
       the moment a list is wanted as another activity is after this one is
       printed, and the list box sits on the first screen of a phone, where a
       row of five links would push the sheet choices down. */
    const studio = box.closest(".pt-studio");
    const preview = studio && studio.querySelector(".pt-studio-preview");
    if (preview) preview.appendChild(row);
    else (box.closest(".pt-field") || box.parentElement).insertAdjacentElement("afterend", row);
    update();
    let timer = null;
    box.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(update, 160); });
    /* The parser is fetched at init, so a list that arrived filled (a link, or
       this device's memory) is serialised once it lands, and again on the way
       out so a link is never a keystroke behind the box. */
    if (document.readyState !== "complete") window.addEventListener("load", update, { once: true });
    row.addEventListener("pointerdown", update);
    row.addEventListener("focusin", update);
    return row;
  }

  /* The four word tools remember their list per page, the way the
     handwriting generator's Word list already does (WORDLIST_KEY): a teacher
     returning on Wednesday finds Monday's list, and emptying the box forgets
     it. A link's ?words= wins over the memory, and the memory is written only
     from typing or a download, so a carried list is not saved until it is
     used. The curated-word pages (CFG.fixedWords) have no free list box. */
  function wordListMemoryOn() { return !!wordListBox() && !fixedWordSet(); }
  function rememberWordList() {
    const box = wordListBox();
    if (!box || !wordListMemoryOn()) return;
    try {
      if (box.value.trim()) localStorage.setItem(WORDLIST_KEY, box.value);
      else localStorage.removeItem(WORDLIST_KEY);
    } catch (err) { /* private mode: no list memory, which is not an error */ }
  }
  function restoreWordList() {
    const box = wordListBox();
    if (!box || !wordListMemoryOn() || box.value.trim() || presetGet("words")) return;
    try {
      const v = localStorage.getItem(WORDLIST_KEY);
      if (v) box.value = v;
    } catch (err) { /* optional */ }
  }
  function wireWordListMemory() {
    const box = wordListBox();
    if (!box || !wordListMemoryOn()) return;
    let timer = null;
    box.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(rememberWordList, 800); });
  }

  function mountNameCase() {
    if (!el.nameInput || $("#pt-name-case")) return;
    const row = document.createElement("div");
    row.id = "pt-name-case";
    row.className = "pt-choice-row pt-name-case";
    row.setAttribute("aria-label", T.letterWord);
    const chips = [];
    [["upper", "AA", T.caseUpper], ["lower", "aa", T.caseLower]].forEach((spec) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-choice pt-choice-sm";
      b.textContent = spec[1];
      b.dataset.case = spec[0];
      b.setAttribute("aria-pressed", "false");
      b.setAttribute("aria-label", spec[2]);
      b.addEventListener("click", () => {
        nameCase = nameCase === spec[0] ? "as-typed" : spec[0];
        chips.forEach((x) => {
          const on = x.dataset.case === nameCase;
          x.classList.toggle("is-active", on);
          x.setAttribute("aria-pressed", on ? "true" : "false");
        });
        renderNamePreview();
      });
      chips.push(b);
      row.appendChild(b);
    });
    const host = el.nameInput.closest(".pt-field, .pt-name-field") || el.nameInput.parentElement;
    host.insertAdjacentElement("afterend", row);
  }
  function applyNameCase(word) {
    if (nameCase === "upper") return String(word).toLocaleUpperCase(CASE_LOCALE);
    if (nameCase === "lower") return String(word).toLocaleLowerCase(CASE_LOCALE);
    return word;
  }
  /* A page that offers its phrase in more than one fixed form (CFG.nameForms,
     "Happy Birthday" / "happy birthday") is told which one is in use by a
     document event its form picker raises (js/printables/cursiveDemo.js).
     Only a listed form is taken: this chooses between ready-made sheets, it
     is not a text field by another route. A page that also has a text field
     (the Indonesian sibling keeps one: no Indonesian page takes a name in
     cursive yet) has the field follow the picker while it holds a form or
     nothing; text the visitor typed is theirs and stays. */
  const NAME_FORMS = Array.isArray(CFG.nameForms) ? CFG.nameForms.map(String) : [];
  let nameForm = null;
  if (NAME_FORMS.length) {
    document.addEventListener("utg:cursive-form", (e) => {
      const w = e && e.detail ? String(e.detail.word) : "";
      if (NAME_FORMS.indexOf(w) === -1) return;
      const before = nameValue();
      nameForm = w;
      if (el.nameInput) {
        const typed = el.nameInput.value.trim();
        if (!typed || NAME_FORMS.indexOf(typed) !== -1) el.nameInput.value = w;
      }
      if (nameValue() !== before) renderNamePreview();
    });
  }
  function nameValue() {
    const raw = el.nameInput ? composed(el.nameInput.value) : "";
    return applyNameCase((raw && raw.trim()) ? raw.trim().slice(0, 40) : (nameForm || NAME_DEMO));
  }

  function renderNamePreview() {
    if (!el.namePreview) return;
    const name = nameValue();
    el.namePreview.innerHTML = "";
    if (RENDER === "glyph" && !TRACEABLE) {
      const p = document.createElement("p");
      p.className = "pt-glyph-figure pt-name-glyph";
      p.textContent = renderGlyph(name);
      el.namePreview.appendChild(p);
    } else if (RULED_ROWS) {
      /* A ruled page previews ONE REAL ROW, built by nameRow() and composed
         by layoutPracticeRows() -- the same two functions the sheet, the PNG
         and the PDF go through. It was a bare word SVG capped at 120px, which
         is why a practice style could not be previewed at all, and why
         RF-015 was invisible on screen for as long as it was: the card
         measured 154px tall for "A" and for "Christopher" alike while the
         printed sheet did not. A preview that cannot be wrong about this is
         worth more than a preview that is prettier. */
      const sheet = document.createElement("div");
      sheet.className = "pt-name-sheet is-preview";
      sheet.appendChild(nameRow(name, "trace"));
      el.namePreview.appendChild(sheet);
      layoutPracticeRows(sheet);
      syncPracticeControl();
    } else if (NAME_STYLES) {
      const o = nameRenderOpts("preview");
      o.overlay = strokeOverlayOn();
      o.guides = RULED_ROWS;
      el.namePreview.appendChild(wordOutlineSVG(name, fitToOwnInk(o, name)));
    } else {
      el.namePreview.appendChild(wordOutlineSVG(name, fitToOwnInk({
        solid: false, guides: RULED_ROWS, overlay: strokeOverlayOn()
      }, name)));
    }
    renderSheetThumb();
  }

  /* The preview above is one bare outline, and Download PDF prints a whole
     practice sheet: the name solid, rows to trace, blank rows and a Name and
     Date line. Nothing on screen said so (rendering audit 2026-10-03). The
     owner chose a picture over a sentence (2026-10-07): a small copy of the
     sheet, built by nameSheetNode() -- the function the PDF itself uses -- so
     it follows the typed name, the row count and the footer toggle and cannot
     describe a sheet that is not the one printed. Ruled pages already preview
     a real sheet row and glyph pages print text, so both are left alone. */
  const SHEET_THUMB_I18N = {
    en: "What \u201c{btn}\u201d prints",
    es: "Lo que imprime \u00ab{btn}\u00bb",
    fr: "Ce qu\u2019imprime \u00ab\u00a0{btn}\u00a0\u00bb",
    pl: "Co drukuje \u201e{btn}\u201d",
    it: "Cosa stampa \u00ab{btn}\u00bb",
    de: "Das druckt \u201e{btn}\u201c",
    pt: "O que \u201c{btn}\u201d imprime",
    id: "Hasil cetak \u201c{btn}\u201d",
    nl: "Wat \u2018{btn}\u2019 afdrukt",
    tr: "\u201c{btn}\u201d ile yazd\u0131r\u0131lan sayfa"
  };
  function renderSheetThumb() {
    if (!el.namePreview || !el.namePrint || RULED_ROWS || (RENDER === "glyph" && !TRACEABLE)) return;
    let fig = document.getElementById("pt-sheet-thumb");
    if (!fig) {
      fig = document.createElement("figure");
      fig.id = "pt-sheet-thumb";
      fig.className = "pt-sheet-thumb";
      const paper = document.createElement("div");
      paper.className = "pt-sheet-thumb-paper";
      paper.setAttribute("aria-hidden", "true");
      const page = document.createElement("div");
      page.className = "pt-sheet-thumb-page";
      paper.appendChild(page);
      const cap = document.createElement("figcaption");
      cap.textContent = (SHEET_THUMB_I18N[LANG] || SHEET_THUMB_I18N.en)
        .replace("{btn}", PO.savePdf);
      fig.append(paper, cap);
      el.namePreview.insertAdjacentElement("afterend", fig);
    }
    const page = fig.querySelector(".pt-sheet-thumb-page");
    page.textContent = "";
    page.appendChild(nameSheetNode());
  }

  // The full name worksheet as a DOM node — one primitive behind the single
  // print and the class-set print, so every sheet in a set matches the solo
  // one. `nameOverride` lets the roster path build one sheet per child.
  /* A Name and Date line on the sheets that get handed out and collected
     (PR-04). #pt-design-footer and #pt-puzzle-footer have existed since those
     tools shipped, and the four sheets a teacher actually collects -- name
     tracing, letter tracing, handwriting, sight words -- had none, so thirty
     finished worksheets came back with nothing on them saying whose they were.
     Every competitor the 2026-09-16 audit fetched offers this.

     No toggle and no new string: T.nameLabel and T.dateLabel already ship in
     all eight languages, and a practice sheet carrying a name line is the
     field norm rather than a decoration. The design and puzzle sheets keep
     their toggles, because those are display pieces where a name line is a
     choice. */
  function nameDateRow() {
    const row = document.createElement("div");
    row.className = "pt-sheet-footer";
    [T.nameLabel, T.dateLabel].forEach((label) => {
      const f = document.createElement("span");
      f.className = "pt-sheet-footer-field";
      const l = document.createElement("span");
      l.className = "pt-sheet-footer-label";
      l.textContent = label;
      f.appendChild(l);
      const rule = document.createElement("span");
      rule.className = "pt-sheet-footer-rule";
      f.appendChild(rule);
      row.appendChild(f);
    });
    return row;
  }

  function nameSheetNode(nameOverride) {
    const name = nameOverride != null ? String(nameOverride).slice(0, 40) : nameValue();
    const rows = document.createElement("div");
    rows.className = "pt-name-sheet";

    // Solid model row.
    rows.appendChild(nameRow(name, "model"));
    if (cursiveRouteFor(name)) {
      /* A phrase with a writing route: bold dots, fine dots, then start marks
         only -- the same six rows as the outline sheet, stepping from tracing
         the path to writing it from where each stroke begins. */
      ROUTE_TRACE_LEVELS.forEach((lv) => rows.appendChild(nameRow(name, "trace", lv)));
      rows.appendChild(nameRow(name, "start"));
    } else {
      // Trace rows (hollow / faded).
      const traceCount = Math.max(1, Math.min(6, parseInt((el.nameRows && el.nameRows.value) || "3", 10) || 3));
      for (let i = 0; i < traceCount; i++) rows.appendChild(nameRow(name, "trace"));
    }
    // Blank ruled rows for free practice.
    for (let i = 0; i < 2; i++) rows.appendChild(nameRow(name, "blank"));
    if (moreFooterOn("word", true)) rows.appendChild(nameDateRow());
    return rows;
  }

  function buildNameWorksheet() {
    const names = rosterNames(el.nameRoster);
    if (names.length >= 2) {
      const set = document.createElement("div");
      set.className = "pt-class-set";
      appendSheetPages(set, names, (n) => nameSheetNode(applyNameCase(n)));
      const own = moreTitle("word");
      if (own) stampSheetTitles(set, names.map((n) => withName(own, applyNameCase(n))));
      printWrap(own ? "" : joinWords([names.length + " " + T.sheets, "·", cap(NOUN)]), set, "name_worksheet");
      return;
    }
    /* "<name> - tracing worksheet" was hardcoded English on all eight
       languages, and it framed the sheet as handwriting practice on
       /printables/graffiti-letters/, whose reader is a teenager making name
       art rather than a child learning letters. CFG.noun is already the
       page's own word in its own language ("Graffiti", "kolorowanka",
       "tracing"), so the title is composed from it and needs nothing
       translated here. The separator is the middle dot printAlphabetTiled
       already uses, never an em dash. */
    printWrap(withName(moreTitle("word"), nameValue()) || joinWords([nameValue(), "·", cap(NOUN)]), sheetPageNode(nameSheetNode()), "name_worksheet");
  }

  /* The labels of the four sheet options that shipped English-only --
     left-handed, letter spacing, bridged stencil and (in printPrefs.js) high
     contrast -- each held back for want of an attested word. The owner asked
     for them everywhere (2026-09-25); each was translated and checked against
     native worksheet, teaching and software pages, and the evidence is kept
     with the research, not here. A language with no row still does not
     get the control: an English label on a Dutch page is the thing the
     original rule was right about. */
  const OPTIONS_I18N = {
    en: { lefty: "Left-handed (model on both sides)", spacing: "Letter spacing", normal: "Normal", wide: "Wide", widest: "Extra wide", stencil: "Bridged stencil (counters stay attached when cut)" },
    de: { lefty: "Für Linkshänder (Vorlage auf beiden Seiten)", spacing: "Buchstabenabstand", normal: "Normal", wide: "Weit", widest: "Sehr weit", stencil: "Schablone mit Stegen (Innenteile fallen beim Ausschneiden nicht heraus)" },
    it: { lefty: "Per mancini (modello su entrambi i lati)", spacing: "Spaziatura tra le lettere", normal: "Normale", wide: "Ampia", widest: "Extra larga", stencil: "Stencil con ponticelli (le parti interne restano attaccate quando ritagli)" },
    pl: { lefty: "Dla leworęcznych (wzór po obu stronach)", spacing: "Odstępy między literami", normal: "Normalne", wide: "Duże", widest: "Bardzo duże", stencil: "Szablon z mostkami (środki liter nie wypadają po wycięciu)" },
    fr: { lefty: "Pour gauchers (modèle des deux côtés)", spacing: "Espacement des lettres", normal: "Normal", wide: "Large", widest: "Très large", stencil: "Pochoir avec ponts (l'intérieur des lettres reste attaché à la découpe)" },
    es: { lefty: "Para zurdos (modelo en los dos extremos)", spacing: "Espaciado entre letras", normal: "Normal", wide: "Amplio", widest: "Muy amplio", stencil: "Plantilla con puentes (el interior de las letras no se cae al recortar)" },
    pt: { lefty: "Para canhotos (modelo nos dois lados)", spacing: "Espaçamento entre letras", normal: "Normal", wide: "Largo", widest: "Muito largo", stencil: "Estêncil com pontes (o miolo das letras não cai ao recortar)" },
    id: { lefty: "Untuk anak kidal (contoh di kedua sisi)", spacing: "Jarak antar huruf", normal: "Normal", wide: "Lebar", widest: "Sangat lebar", stencil: "Stensil dengan jembatan (bagian tengah huruf tidak lepas saat digunting)" },
    nl: {"lefty": "Voor linkshandigen (voorbeeld aan beide kanten)", "spacing": "Letterafstand", "normal": "Normaal", "wide": "Breed", "widest": "Extra breed", "stencil": "Sjabloon met bruggetjes (binnenstukjes blijven vastzitten als je uitknipt)"},
    tr: { lefty: "Solaklar için (örnek iki tarafta)", spacing: "Harf aralığı", normal: "Normal", wide: "Geniş", widest: "Çok geniş", stencil: "Köprülü şablon (kesince harflerin içi düşmez)" }
  };
  const OL = OPTIONS_I18N[LANG] || null;

  /* PR-09 -- left-handed mode. A right-handed child writing left to right
     keeps the model at the start of the line in view the whole way across; a
     left-handed child's own hand covers it. Two practitioners state the same
     concrete remedy independently -- Learning Without Tears: "Pages should
     provide letter models on the left and right, so left-handed children can
     always see the model they are copying"; The OT Toolbox: "ensure that the
     model/example is on the right side of the page". LWT's both-sides
     formulation is the one implemented, because a right-only model breaks
     right-handers. Not one of the 43 generators the 2026-09-16 audit fetched
     has this toggle.

     It states what it changes and makes no medical claim: paper tilt, grip
     and seating are the writer's, not the sheet's.

     ENGLISH ONLY for now. The label needs a word in eight languages and
     `npm run audit:locale-attestation` reports "Linkshänder", "gaucher" and
     "mancini" attested on this site's own de, fr and it pages while "zurdos",
     "leworęczni", "canhotos" and "kidal" are not. This repo does not invent a
     locale string, so those four wait for a native reader rather than a
     guess. */
  let leftHanded = false;
  function mountLeftHanded() {
    if (!OL) return;
    const rows = el.nameRows || el.genRows;
    /* CFG.leftHanded: a name page whose sheet has trace rows but no rows
       select (graffiti-name prints a model, three hollow trace rows and two
       blank rows). The option goes under the page's own name designer. */
    const anchor = rows || (CFG.leftHanded === true && el.namePrint ? $(".pt-name-designer") : null);
    if (!anchor || $("#pt-lefty")) return;
    const wrap = document.createElement("label");
    wrap.className = "pt-lefty-field";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = "pt-lefty";
    box.addEventListener("change", () => {
      leftHanded = box.checked;
      if (el.nameInput || el.namePreview) renderNamePreview();
      if (el.genInput || el.genPreview) renderGenPreview();
    });
    wrap.appendChild(box);
    wrap.appendChild(document.createTextNode(" " + OL.lefty));
    const host = rows ? (rows.closest(".pt-field, .pt-opt, .pt-name-rows-field") || rows.parentElement) : anchor;
    host.insertAdjacentElement("afterend", wrap);
  }
  /* PR-31 -- letter spacing as a control.

     CFG.letterSpacing has always existed as a per-page config value and was
     exposed nowhere, so the one formatting change with primary evidence behind
     it could not be made by the person printing the sheet. The steps are the
     British Dyslexia Association Style Guide's own quantification: tracking
     "ideally around 35% of the average letter width".

     It is offered as A FORMATTING OPTION AND NOTHING ELSE. No label, hint or
     aria string here names a condition, a reading outcome or a study; this
     site is not qualified to make that claim and the audit that asked for the
     control said so in the same sentence that asked for it.

     A boost added to whatever the active style says, never a replacement for
     it: setCharStyle() and the name-style designer both write LETTER_SPACING /
     opts.spacing, and overwriting either would silently undo a chosen
     letterform's own tracking.

     English only, the same bail mountLeftHanded takes (and mountCarryRow
     took until it gained locale strings on 2026-10-16). "Letter spacing" is a new string and the site's own corpus does not
     attest a translation of it in six of the seven other locales (de, it and
     pl have none at all; fr, es and pt have one page each), so there is
     nothing to harvest and nothing here will be invented. */
  const SPACING_STEPS = [
    { key: "normal", em: 0, label: (OL || OPTIONS_I18N.en).normal },
    { key: "wide", em: 0.12, label: (OL || OPTIONS_I18N.en).wide },
    { key: "widest", em: 0.35, label: (OL || OPTIONS_I18N.en).widest }
  ];
  let spacingBoost = 0;
  let spacingKey = "normal";

  function repaintWordSurfaces() {
    if (el.nameInput || el.namePreview) renderNamePreview();
    if (el.genInput || el.genPreview) renderGenPreview();
  }

  function setSpacing(key, opts) {
    const step = SPACING_STEPS.filter((x) => x.key === key)[0] || SPACING_STEPS[0];
    spacingKey = step.key;
    spacingBoost = step.em;
    const row = $("#pt-spacing-row");
    if (row) $$(".pt-choice", row).forEach((b) => {
      const on = b.dataset.spacing === spacingKey;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    if (!(opts && opts.quiet)) repaintWordSurfaces();
  }

  function mountSpacing() {
    if (!OL) return;
    const rows = el.nameRows || el.genRows;
    if (!rows || $("#pt-spacing-row")) return;
    const field = document.createElement("div");
    field.className = "pt-spacing-field";
    const lab = document.createElement("span");
    lab.className = "pt-field-label";
    lab.textContent = OL.spacing;
    field.appendChild(lab);
    const row = document.createElement("div");
    row.id = "pt-spacing-row";
    row.className = "pt-choice-row pt-spacing-row";
    row.setAttribute("role", "radiogroup");
    row.setAttribute("aria-label", OL.spacing);
    SPACING_STEPS.forEach((step) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-choice";
      b.dataset.spacing = step.key;
      // The chip IS the demonstration: the same two letters at the tracking
      // it sets, so the difference is visible before anything is printed.
      const demo = document.createElement("span");
      demo.className = "pt-sp-demo is-sp-" + step.key;
      demo.textContent = "Aa";
      b.appendChild(demo);
      b.setAttribute("role", "radio");
      b.setAttribute("aria-label", step.label);
      const on = step.key === spacingKey;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
      b.addEventListener("click", () => setSpacing(step.key));
      row.appendChild(b);
    });
    field.appendChild(row);
    const host = rows.closest(".pt-field, .pt-opt, .pt-name-rows-field") || rows.parentElement;
    host.insertAdjacentElement("afterend", field);
  }

  /* OUT-15's control. ENGLISH ONLY, the same bail mountLeftHanded
     takes: "bridged stencil" is a new string and neither the
     engine's I18N table nor locales/*.json carries a word for a stencil
     bridge in any of the eight, so the four locale siblings keep today's
     behaviour until a native reading exists. Per the owner's decision of
     2026-09-17 on the label-blocked items. Off by default on a PROTECT page. */
  function mountStencilToggle() {
    if (!OL || CFG.stencil !== true || RENDER !== "outline") return;
    const host = el.sizeControl ? el.sizeControl.parentNode : (el.alphaPrint && el.alphaPrint.closest(".bubble-actions, .pt-actions"));
    if (!host || $("#pt-stencil")) return;
    const wrap = document.createElement("label");
    wrap.className = "pt-stencil-field";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = "pt-stencil";
    box.addEventListener("change", () => {
      stencilOnFlag = box.checked;
      withFont(() => {
        paintAlphabetGrid();
        if (activeChar) selectChar(activeChar);
      });
    });
    wrap.appendChild(box);
    wrap.appendChild(document.createTextNode(" " + OL.stencil));
    host.insertAdjacentElement("afterend", wrap);
  }

  /* A small second copy of the model at the right-hand end of a trace row.
     `node` may be null, which reserves the column without drawing anything —
     the rows that get no model still have to end where the ones that do end,
     or the sheet prints with a ragged right margin. Measured on the printed
     PDF before that: 6.12in lines on the model and blank rows against 5.19in
     on the three trace rows, a 0.92in step three times down the page. */
  function leftyModel(node) {
    const aside = document.createElement("span");
    aside.className = "pt-lefty-model";
    aside.setAttribute("aria-hidden", "true");
    if (node) aside.appendChild(node);
    return aside;
  }

  /* A script page used to take the first branch here and render its trace rows
     as a <span> of solid text at 0.85 grey. That is a faded letter, not a
     hollow one: there is nothing to write INSIDE, which is what a page titled
     "name tracing" promises. It also skipped the left-handed model below, so
     PR-09 silently did nothing on every cursive and calligraphy page.

     TRACEABLE sends those pages down the same wordOutlineSVG path every other
     printables page uses, so one surface renders every name and the two cannot
     drift. RULED_ROWS is separate on purpose -- hollow letters and handwriting
     guidelines answer different jobs, and graffiti name art wants the first
     without the second. */
  /* A ruled row is composed, not just drawn: it records what it is made of so
     layoutPracticeRow() can rebuild it once the page has given it a box, and
     again when the practice style changes. An unruled row keeps exactly the
     markup it has always had -- the 27 pages that do not rule their rows are
     not part of this. */
  function stashPracticeRow(row, word, opts) {
    if (RULED_ROWS) row.__ptPractice = { word: word, opts: opts };
    return row;
  }

  /* ---------------------------------------------------------------
     Cursive writing route -- a script word traced as one pen path
     ---------------------------------------------------------------
     A cursive trace row used to be the word's hollow OUTLINE: two edges per
     stroke, no start and no order, which is R-001 all over again -- the
     print pages stopped teaching the perimeter of a letter on 2026-09-17,
     and every cursive sheet kept doing it because the print fix is a
     per-letter skeleton and cursive letters are joined.

     So a cursive route belongs to a PHRASE: js/printables/cursiveRouteData.js,
     built by scripts/build-cursive-routes.js from the phrase's own rendered
     ink and verified on it. It exists only for exact strings in one face at
     one weight, so a page opts in (CFG.cursiveRoute) and every other word,
     face, weight or tracking falls back to the outline it always had.

     A trace row draws the route dotted, with the same dot machinery the print
     route uses (routeDotDashes resolves a stroke that doubles back over itself
     the way it resolves two strokes meeting), and a numbered start mark on
     every pen stroke. A "start" row draws only the marks: where to put the
     pencil down, and in what order, with the letters left to the child. */
  const ROUTE_TRACE_LEVELS = [2, 3];      // bold dots, then fine dots
  const ROUTE_START_FILL = "#2b8a3e";     // a start mark reads as "go"
  const ROUTE_BADGE_R = 8.5;              // word-surface units (type drawn at 150)

  function cursiveRouteFor(word) {
    if (CFG.cursiveRoute !== true || RENDER !== "glyph") return null;
    // Tracking moves every glyph after the first; the route was measured at none.
    if ((LETTER_SPACING + spacingBoost) !== 0) return null;
    const all = window.UTG_CURSIVE_ROUTE_DATA;
    const face = all && all[primaryFontName()];
    const key = String(word);
    const r = face && Object.prototype.hasOwnProperty.call(face, key) ? face[key] : null;
    if (!r || (r.weight != null && r.weight !== FONT_WEIGHT)) return null;
    return r;
  }

  /* "M x y L x y ..." in em from the origin -> the same path in this SVG's units. */
  function routePathAt(d, ox, by, fs) {
    const nums = String(d).match(/-?\d*\.?\d+(?:e-?\d+)?/g) || [];
    const out = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      out.push((i ? "L" : "M") + (+(ox + Number(nums[i]) * fs).toFixed(2)) + " " + (+(by + Number(nums[i + 1]) * fs).toFixed(2)));
    }
    return out.join(" ");
  }

  function drawCursiveRoute(svg, route, ox, by, fs, ro) {
    const g = document.createElementNS(SVGNS, "g");
    g.setAttribute("class", "pt-cursive-route");
    const mode = ro && ro.mode === "start" ? "start" : "trace";
    const lines = [];
    const starts = [];
    route.strokes.forEach((s) => {
      if (s.kind === "dot") {
        starts.push({ x: ox + s.x * fs, y: by + s.y * fs, dot: true });
        return;
      }
      const d = routePathAt(s.d, ox, by, fs);
      const m = /^M(-?[\d.]+) (-?[\d.]+)/.exec(d);
      if (!m) return;
      lines.push(d);
      starts.push({ x: Number(m[1]), y: Number(m[2]), dot: false });
    });
    if (mode === "trace") {
      /* The trace levels are quoted at the trace surface's type size (132);
         this surface draws at `fs`, so every length scales by k. */
      const k = fs / TRACE_FONT_SIZE;
      const spec = levelSpec(ro.level || ROUTE_TRACE_LEVELS[0]);
      const sw = spec.routeSw * k;
      const dots = routeDotDashes(lines, spec.routeDash, spec.routeSw, k);
      const wrap = document.createElementNS(SVGNS, "g");
      if (spec.opacity != null && spec.opacity !== 1) wrap.setAttribute("opacity", String(spec.opacity));
      lines.forEach((d, i) => {
        if (dots && !dots[i]) return;   // every dot of this stroke is already drawn
        const p = document.createElementNS(SVGNS, "path");
        p.setAttribute("d", d);
        p.setAttribute("fill", "none");
        p.setAttribute("stroke", spec.stroke);
        p.setAttribute("stroke-width", String(+sw.toFixed(2)));
        if (dots) {
          p.setAttribute("stroke-dasharray", dots[i].dash.map((n) => +n.toFixed(3)).join(" "));
          if (dots[i].offset) p.setAttribute("stroke-dashoffset", String(+dots[i].offset.toFixed(3)));
        } else {
          p.setAttribute("stroke-dasharray", String(spec.routeDash).split(/\s+/).map((n) => +(Number(n) * k).toFixed(3)).join(" "));
        }
        p.setAttribute("stroke-linecap", spec.cap || "round");
        p.setAttribute("stroke-linejoin", "round");
        wrap.appendChild(p);
      });
      // The tittle is one mark: drawn once, the size of a trace dot.
      starts.filter((s) => s.dot).forEach((s) => {
        const c = document.createElementNS(SVGNS, "circle");
        c.setAttribute("cx", String(+s.x.toFixed(2)));
        c.setAttribute("cy", String(+s.y.toFixed(2)));
        c.setAttribute("r", String(+(sw / 2).toFixed(2)));
        c.setAttribute("fill", spec.stroke);
        wrap.appendChild(c);
      });
      g.appendChild(wrap);
    }
    starts.forEach((s, i) => {
      const c = document.createElementNS(SVGNS, "circle");
      c.setAttribute("cx", String(+s.x.toFixed(2)));
      c.setAttribute("cy", String(+s.y.toFixed(2)));
      c.setAttribute("r", String(ROUTE_BADGE_R));
      c.setAttribute("fill", ROUTE_START_FILL);
      g.appendChild(c);
      const t = document.createElementNS(SVGNS, "text");
      t.setAttribute("x", String(+s.x.toFixed(2)));
      t.setAttribute("y", String(+(s.y + 0.5).toFixed(2)));
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("dominant-baseline", "central");
      t.setAttribute("font-family", "'Plus Jakarta Sans', 'Segoe UI', sans-serif");
      t.setAttribute("font-weight", "700");
      t.setAttribute("font-size", "11");
      t.setAttribute("fill", "#ffffff");
      t.textContent = String(i + 1);
      g.appendChild(t);
    });
    svg.appendChild(g);
  }

  function nameRow(name, kind, level) {
    const row = document.createElement("div");
    row.className = "pt-name-row pt-name-" + kind + (RULED_ROWS ? " has-guides" : "");
    /* A sheet with a writing route reserves the face's descenders in every
       row. The ruled rows otherwise end a few units under the baseline and an
       SVG root clips, so the loops of p and y -- half of what a cursive route
       asks the child to trace -- were cut off on the model row and on every
       trace row (measured on the Happy Birthday PDF, 2026-09-25). The same
       fitInk the cursive alphabet's letter pairs already use, and fitTop for a
       face whose capitals rise past the box (Playwrite ID); every row of the
       sheet takes both, blank rows included, so the ruling lines up down the
       page. */
    const routedSheet = !!cursiveRouteFor(name);
    /* Every name row fits its box to the name's own ink, routed or not (R-023,
       2026-10-24). Until then only a routed sheet did, so the other cursive and
       calligraphy name pages cut off the bottom of the glyph -- a cedilla, a
       descender, an ogonek -- and the top of a capital's accent, in the preview and
       in the PDF (the PNG draws on its own canvas and was never affected). An
       unrouted page asks for fitIfClipped, so the box grows only when the ink
       really overflows it and a face that already fits keeps its viewBox. A page with name styles composes its own
       rows through nameRenderOpts() and stays as it was, blank rows included, so
       the ruling still lines up down the sheet. */
    const fitName = routedSheet || !NAME_STYLES;
    const fitUnrouted = !routedSheet;
    if (kind === "blank") {
      if (RULED_ROWS) {
        const o = { blank: true, guides: true };
        if (fitName && (routedSheet || fitUnrouted)) { o.fitInk = name; o.fitTop = true; if (!routedSheet) o.fitIfClipped = true; }
        row.appendChild(wordOutlineSVG(name, o));
        stashPracticeRow(row, name, o);
      }
      return row;
    }
    if (RENDER === "glyph" && !TRACEABLE) {
      const span = document.createElement("span");
      span.className = "pt-name-word" + (kind === "trace" ? " is-trace" : "");
      span.textContent = renderGlyph(name);
      row.appendChild(span);
    } else if (NAME_STYLES) {
      const o = nameRenderOpts(kind);
      o.overlay = strokeOverlayOn();
      o.guides = RULED_ROWS;
      if (RULED_ROWS) o.practice = practiceStyle;
      row.appendChild(wordOutlineSVG(name, o));
      stashPracticeRow(row, name, o);
    } else {
      const o = {
        solid: kind === "model", guides: RULED_ROWS, overlay: strokeOverlayOn()
      };
      if (RULED_ROWS) o.practice = practiceStyle;
      if (fitName && (routedSheet || fitUnrouted)) {
        o.fitInk = name;
        o.fitTop = true;
        if (!routedSheet) o.fitIfClipped = true;   // routed sheets keep their always-fit behaviour (R-023)
      }
      if (routedSheet) {
        if (kind === "trace" || kind === "start") {
          o.route = { mode: kind, level: level || ROUTE_TRACE_LEVELS[0] };
          o.overlay = false;   // the route's own start marks are the overlay
        }
      }
      row.appendChild(wordOutlineSVG(name, o));
      stashPracticeRow(row, name, o);
    }
    if (leftHanded && kind === "trace" && !(RENDER === "glyph" && !TRACEABLE)) {
      // The model in the sheet's own letterform: a styled page's model row is
      // drawn through nameRenderOpts(), so its lefty copy is too.
      row.appendChild(leftyModel(wordOutlineSVG(name, NAME_STYLES ? nameRenderOpts("model") : { solid: true })));
    }
    return row;
  }

  /* ---------------------------------------------------------------
     Section: adjustable-difficulty tracing generator
     ---------------------------------------------------------------
     One difficulty slider is the source of truth (7 steps). Age presets
     are shortcuts that snap the slider to a sensible starting level; the
     user can nudge from there. Each level is a coherent combination of the
     three knobs a teacher thinks in — thickness (stroke width), nearness
     (dash gap) and intensity (ink / opacity) — driven from one control.
     All native SVG (stroke-dasharray / stroke-width / opacity); no fonts
     bundled, no server render.
     --------------------------------------------------------------- */

  const GHOST = "#c3c9d6";
  const FAINT = "#d7dbe4";
  const GUIDE = "#9aa2b1";
  const GUIDE_MID = "#c7ccd8";

  // Level 1 (easiest) → 7 (hardest). Round caps + a near-zero dash render
  // the stroke as a row of dots; longer dashes read as a broken guideline.
  /* `sw`/`dash` draw the glyph's CONTOUR and are the fallback. `routeSw`/
     `routeDash` draw the writing centreline and are what a page with stroke
     data actually renders (see traceRoutePaths).

     The centreline is heavier because it carries half the ink: a contour
     crosses a stem twice per scanline and a centreline once, so holding the
     old width would have halved the visible trail. Gaps grow with the dots so
     the dot COUNT along a stroke stays what it was; at the old 11-unit period
     an 11-wide dot would have closed up into a line. */
  const TRACE_LEVELS = [
    { key: "solid",    label: T.trace.solid.label,      hint: T.trace.solid.hint,
      fill: INK,   stroke: "none", sw: 0, dash: "",        cap: "round", opacity: 1 },
    { key: "bold-dot", label: T.trace["bold-dot"].label, hint: T.trace["bold-dot"].hint,
      fill: "none", stroke: INK,   sw: 8, dash: "0.1 11",  cap: "round", opacity: 1,
      routeSw: 11, routeDash: "0.1 17" },
    { key: "fine-dot", label: T.trace["fine-dot"].label, hint: T.trace["fine-dot"].hint,
      fill: "none", stroke: INK,   sw: 5, dash: "0.1 16",  cap: "round", opacity: 0.92,
      routeSw: 7, routeDash: "0.1 19" },
    { key: "dashed",   label: T.trace.dashed.label,     hint: T.trace.dashed.hint,
      fill: "none", stroke: INK,   sw: 4, dash: "15 15",   cap: "butt",  opacity: 0.85,
      routeSw: 6, routeDash: "14 12" },
    { key: "faded",    label: T.trace.faded.label,      hint: T.trace.faded.hint,
      fill: GHOST,  stroke: "none", sw: 0, dash: "",        cap: "round", opacity: 1 },
    { key: "faint",    label: T.trace.faint.label,      hint: T.trace.faint.hint,
      fill: "none", stroke: FAINT, sw: 2, dash: "0.1 22",  cap: "round", opacity: 1,
      routeSw: 3, routeDash: "0.1 22" },
    { key: "blank",    label: T.trace.blank.label,      hint: T.trace.blank.hint,
      blank: true }
  ];

  /* PR-13 / PR-32 -- the photocopy case is the OPPOSITE of the ink saver, and
     the two had been treated as one axis. A copier smooths light shades toward
     white and renders grey only by dithering, so the rungs that survive the
     machine a classroom actually uses are pure black at a real line weight.
     Every guide colour on these sheets is grey -- FAINT #d7dbe4, GUIDE
     #9aa2b1, GUIDE_MID #c7ccd8, GHOST #c3c9d6 -- and the faint rung is 2 units
     wide with a 0.1/22 dash, which is the first thing a copier drops.

     Applied at levelSpec() and addGuide() rather than by CSS selector, because
     what has to change differs per rung: a GHOST FILL cannot simply go black
     (a child would be tracing over a solid letter), so it is redrawn as the
     outline of the same letter, while a stroked rung keeps its own dash and
     only gains colour and a weight floor. The solid model row is INK already
     and is left alone. */
  function highContrastOn() { return printPrefs.ink === "contrast"; }
  const CONTRAST_INK = "#000000";
  /* ~3 units at the 132-unit trace type size, held as a FRACTION of type size
     so the same weight lands on the word surface, which draws at 150. On a
     7in-wide sheet whose viewBox is ~552 units, one unit is about 0.9pt, so
     this is the 1-2pt line the guidance asks for rather than a number picked
     to look right on screen. A floor, never a rewrite: a rung already heavier
     than this keeps its own weight. */
  const CONTRAST_MIN_EM = 3 / 132;
  function contrastStroke(fontSize, sw) {
    return Math.max(fontSize * CONTRAST_MIN_EM, Number(sw) || 0);
  }

  function contrastSpec(spec) {
    if (spec.blank) return spec;
    const out = Object.assign({}, spec);
    out.opacity = 1;
    if (spec.fill && spec.fill !== "none" && spec.fill !== INK) {
      out.fill = "none";
      out.stroke = CONTRAST_INK;
      out.sw = contrastStroke(TRACE_FONT_SIZE, spec.sw);
      out.cap = spec.cap || "round";
    } else if (spec.stroke && spec.stroke !== "none") {
      out.stroke = CONTRAST_INK;
      out.sw = contrastStroke(TRACE_FONT_SIZE, spec.sw);
    }
    return out;
  }

  function levelSpec(level) {
    const i = Math.max(0, Math.min(TRACE_LEVELS.length - 1, (level || 1) - 1));
    const spec = TRACE_LEVELS[i];
    return highContrastOn() ? contrastSpec(spec) : spec;
  }

  // Ruled guideline (top / midline / baseline) inside a worksheet SVG.
  /* PR-21 -- ruled-line models.

     These sheets shipped ONE ruling into every market. France and Germany both
     have a national school ruling, and a French or German worksheet drawn on a
     US three-line rule is the wrong exercise book, not a style preference --
     which is why this follows the page's own language rather than sitting
     behind a control. It also means it needs no label in any language: there
     was no word to harvest for "Seyes", "Lineatur" or "standard ruling", and
     a control is not what the finding asked for.

     Both models are sourced, not eyeballed:

     SEYES (fr) -- Wikipedia, "Ruled paper": heavy lines 8 mm apart with
     "three lighter lines ... spaced 2 mm apart between each pair of heavy
     lines", plus the heavy verticals at the same 8 mm pitch. So the ascender
     band IS the 8 mm unit and 2 mm is a quarter of it.

     LINEATUR 1 (de) -- the Klasse-1 Schreiblernlineatur: "vier Linien pro
     Zeile, je 5 mm Abstand" (Staehlin, Grundschul-Guide), marking three equal
     zones -- Oberlange, Mittelband, Unterlange -- with a Kontrastlineatur
     shading "der Bereich zwischen Grund- und Mittellinie", the band small
     letters live in. Equal 5 mm zones map to equal half-bands here, and the
     row grows downward because a Lineatur row carries a fourth line for the
     Unterlange that a three-line rule does not.

     Everything else keeps the ruling it has: Spain, Poland and the rest have
     their own conventions and this had no source for them, and inventing one
     would be worse than the single rule it replaces. CFG.ruling overrides the
     language default on any page that wants to. */
  function rulingKey() {
    if (CFG.ruling && RULINGS[CFG.ruling]) return CFG.ruling;
    const lang = (document.documentElement.getAttribute("lang") || "en").slice(0, 2).toLowerCase();
    if (lang === "fr") return "seyes";
    if (lang === "de") return "lineatur";
    return "standard";
  }
  /* `at` is measured UPWARD from the baseline as a fraction of the ascender
     band, so one table serves the SVG sheet and the canvas PNG, which do not
     share a coordinate system. `extra` is how far below the baseline the row
     has to grow, in the same units. */
  const RULINGS = {
    standard: {
      lines: [{ at: 0 }, { at: 0.5, faint: true, dashed: true }, { at: 1 }],
      /* The three `at` values above are the fallback for a browser with no ink
         metrics; rulingGuides() reads the face instead wherever it can. */
      faceDerived: true,
      band: null, verticals: 0, extra: 0
    },
    seyes: {
      lines: [{ at: 0 }, { at: 0.25, faint: true }, { at: 0.5, faint: true },
              { at: 0.75, faint: true }, { at: 1 }],
      /* `physicalBandMm` is what makes this a national STANDARD rather than a
         shape: the source gives millimetres (8 mm between heavy lines, so a
         2 mm interline), and the ruled-row layout uses it to put the band on
         the paper at that size. A ruling without it keeps the proportional
         behaviour it had -- the band is whatever the row's box makes it. */
      band: null, verticals: 1, extra: 0, physicalBandMm: 8
    },
    lineatur: {
      lines: [{ at: 1 }, { at: 0.5, faint: true, dashed: true }, { at: 0 }, { at: -0.5 }],
      band: { from: 0, to: 0.5 }, verticals: 0, extra: 0.5
    }
  };
  function ruling() { return RULINGS[rulingKey()] || RULINGS.standard; }

  /* A ruling that is a physical standard (Seyes: 8 mm between heavy lines).

     Every other ruling here is proportional: its band is a fraction of
     whatever box the row is drawn in, which is right for a face-derived rule
     and wrong for an exercise book, whose lines are a fixed distance apart on
     the paper whatever the sheet. Measured on A4 before this existed, rows
     laid out the old way printed Seyes at a 16.2 mm main-line pitch and a
     4.06 mm interline -- 2.03x the standard -- because the band was sized from
     the viewBox and the viewBox was fitted to the row.

     So a physical ruling asks the row what a millimetre is. The row's box is
     measured in CSS pixels, a pixel is turned into paper through
     sheetPxPerMm(), and the viewBox is made as many units wide and tall as
     that box holds at `band units = physicalBandMm`. The drawing inside --
     type, ruling, route, dots -- keeps every coordinate it had and simply sits
     in a larger box, so the type stays in proportion to the band it was
     designed against (a letter that fills the band is an 8 mm letter, not a
     16 mm letter on an 8 mm ruling). */
  function physicalBandMm() { return ruling().physicalBandMm || 0; }
  /* One base stroke unit (the "2" and "1.5" addGuide draws) in millimetres,
     as it printed when the band was 108 units in a 16.2 mm box. Held in
     millimetres so the lines keep the weight they had on paper instead of
     halving with the scale: a 0.15 mm Seyes interline is below what a
     photocopier keeps. */
  const RULE_STROKE_MM = 0.15;
  function physicalRule(bandUnits) {
    const mm = physicalBandMm();
    if (!(mm > 0) || !(bandUnits > 0)) return null;
    const upm = bandUnits / mm;               // viewBox units per millimetre of paper
    return { upm: upm, strokeK: upm * RULE_STROKE_MM };
  }
  /* Width of the printable line on the chosen paper, in millimetres. */
  function printableWidthMm() {
    const full = paperFull();
    const marginIn = parseFloat(MARGINS[printPrefs.margin] || MARGINS.normal) || 0.5;
    return Math.max(1, (full.w - 2 * marginIn) * 25.4);
  }
  /* CSS pixels per millimetre of PAPER for a node on a sheet.

     On the print surface (the PDF, PNG and print-dialog states) a CSS pixel
     is 1/96 in by definition, so the answer is exact. On screen the preview
     is the same sheet drawn at whatever width its card has, so a millimetre
     is that width over the printable line -- the preview then shows the
     proportion the paper will have, which is what a preview is for. 0 when
     the node has no measurable sheet (display:none). */
  function sheetPxPerMm(node) {
    if (el.printRoot && el.printRoot.contains(node)) return 96 / 25.4;
    const sheet = node.closest(".pt-name-sheet, .pt-gen-sheet");
    const w = sheet ? sheet.getBoundingClientRect().width : 0;
    if (!(w > 0)) return 0;
    /* A card 300px wide holding a 184 mm line would draw an 8 mm band 13px
       tall, and a dotted name in it could not be read. So the preview has a
       floor on the band, and below it the card shows the left end of the line
       at a readable zoom rather than the whole line at thumbnail size. The
       proportions are the standard's either way (8 mm band, 2 mm interline,
       square 8 mm cells); only the zoom differs, which it always does between
       a card and a sheet. */
    return Math.max(w / printableWidthMm(), PREVIEW_MIN_BAND_PX / (physicalBandMm() || 8));
  }
  const PREVIEW_MIN_BAND_PX = 44;
  /* The viewBox a physical ruling needs for a row whose box is `rect`, or null
     when the ruling is proportional or the row cannot be measured. `needW` and
     `needH` are the drawing's own extent in viewBox units; if the box holds
     less than that at the standard's scale, the box grows uniformly and the
     band comes out under 8 mm -- the same "floor, never a cap" the rows
     already follow, because clipping a child's name is worse than a ruling a
     little under standard. */
  function physicalRowBox(node, rect, bandUnits, needW, needH) {
    const rule = physicalRule(bandUnits);
    if (!rule || !(rect.width > 0) || !(rect.height > 0)) return null;
    const P = sheetPxPerMm(node);
    if (!(P > 0)) return null;
    const vw0 = rect.width / P * rule.upm;
    const vh0 = rect.height / P * rule.upm;
    const k = Math.max(1, needW / vw0, needH / vh0);
    const r2 = (n) => Math.round(n * 100) / 100;
    return { vw: r2(vw0 * k), vh: r2(vh0 * k), rule: rule };
  }

  /* `faint` and `dashed` are separate properties. The house three-line rule
     draws its midline dashed, but a Seyes interline is lighter and SOLID --
     the source calls them "three lighter lines", not broken ones -- and
     drawing them dashed made the French ruling look like three midlines. */
  /* How far past the viewBox the practice rules are drawn, in viewBox units.

     A trace row is `<svg viewBox="0 0 w 210">` with `width:100%` and a
     max-height, and w is measured from the WORD. So the row's aspect is the
     word's, and on a sheet wider than that aspect the height cap wins and
     preserveAspectRatio letterboxes the whole thing — including the ruled
     lines, which then stop well short of the paper. Measured on the printed
     PDF for "Emma": the practice rules span 3.07in of an 8.5in page, 41% of
     the 7.5in printable width, on a sheet whose purpose is writing space.
     (R-013 recorded 3.61in of 7.5in on the same defect and it was left open.)

     A root <svg> clips to its VIEWPORT, not to its viewBox, so content drawn
     outside the viewBox still paints across the letterboxed margin and is cut
     off at the element's own edge — which is exactly the paper's writing
     width. A horizontal rule extended horizontally is still a horizontal
     rule, so nothing is distorted and, crucially, the word's size and
     position do not move: this widens the lines without shrinking the
     letters, which choosing a wider viewBox aspect would have done.

     1600 units covers the widest case this can meet — a landscape sheet at
     narrow margins, where the viewport is about 6.7x the row height, i.e.
     1411 units against a 522-unit box for a four-letter name.

     Raised to 6000 on 2026-10-08 for the ready word sets, which put 12 to 14
     rows on one sheet: a row is then about 0.5in tall, the viewport about
     21x the row height on US Letter portrait (some 4,400 units), and at 1600
     the rules of every short word stopped mid-line. The overhang is clipped
     at the element's edge, so the larger number draws nothing new where the
     old one already reached. */
  const RULE_OVERHANG = 6000;

  /* `k` scales the stroke only, for a ruling drawn in a viewBox that is not
     at the scale the weights were chosen at (see physicalRule). Omitted, the
     strings are the ones this function has always written. */
  function addGuide(svg, w, y, dashed, faint, bleed, k) {
    const over = bleed ? RULE_OVERHANG : 0;
    const l = document.createElementNS(SVGNS, "line");
    l.setAttribute("x1", String(8 - over));
    l.setAttribute("x2", String(w - 8 + over));
    l.setAttribute("y1", String(y));
    l.setAttribute("y2", String(y));
    const hc = highContrastOn();
    const light = dashed || faint;
    l.setAttribute("stroke", hc ? CONTRAST_INK : (light ? GUIDE_MID : GUIDE));
    const sw = hc ? (light ? 2 : 2.5) : (light ? 1.5 : 2);
    l.setAttribute("stroke-width", k ? String(Math.round(sw * k * 100) / 100) : String(sw));
    if (dashed) l.setAttribute("stroke-dasharray", "6 8");
    svg.appendChild(l);
  }

  // The band a ruling is measured against: baseline up to the top line.
  function traceBand() { return TRACE_BASE - TRACE_TOP; }
  // How tall one row has to be for the active ruling. A Lineatur row carries a
  // fourth line below the baseline that a three-line rule does not, so the row
  // grows rather than the Unterlange falling off the bottom of the viewBox.
  function traceRowHeight() {
    const r = ruling();
    return Math.max(TRACE_H, Math.round(TRACE_BASE + r.extra * traceBand() + 10));
  }

  /* `geo` lets a surface that is not the trace row draw the SAME ruling in its
     own coordinate space: {base, band, fontPx}. Omitted, it is the trace row's
     own geometry and every existing caller is unchanged. One owner, because a
     Seyes rule drawn two ways is two rules. */
  function addRuling(svg, w, geo) {
    const r = ruling();
    const band = geo && geo.band != null ? geo.band : traceBand();
    const BASE = geo && geo.base != null ? geo.base : TRACE_BASE;
    const FPX = geo && geo.fontPx != null ? geo.fontPx : TRACE_FONT_SIZE;
    const over = RULE_OVERHANG;
    // A physical ruling's stroke scale, from the row layout; undefined otherwise.
    const sk = geo && geo.strokeK ? geo.strokeK : 0;
    const y = (at) => BASE - at * band;
    // The shaded Mittelband goes down first so every line still reads over it.
    if (r.band) {
      const top = y(r.band.to), bottom = y(r.band.from);
      const rect = document.createElementNS(SVGNS, "rect");
      rect.setAttribute("x", String(8 - over));
      rect.setAttribute("y", String(top));
      rect.setAttribute("width", String(Math.max(0, w - 16 + over * 2)));
      rect.setAttribute("height", String(Math.max(0, bottom - top)));
      rect.setAttribute("fill", GUIDE_MID);
      rect.setAttribute("opacity", highContrastOn() ? "0.28" : "0.16");
      svg.appendChild(rect);
    }
    if (r.verticals) {
      const step = r.verticals * band;
      const hc = highContrastOn();
      /* Same phase as before — anchored on 8 + step — continued out to the
         overhang in both directions so a Lineatur's slant guides reach the
         paper's edge with its rules rather than stopping with the word. */
      const first = 8 + step - Math.ceil((over + step) / step) * step;
      for (let x = first; x < w - 8 + over; x += step) {
        const l = document.createElementNS(SVGNS, "line");
        l.setAttribute("x1", String(x));
        l.setAttribute("x2", String(x));
        l.setAttribute("y1", String(y(1)));
        l.setAttribute("y2", String(y(r.extra ? -r.extra : 0)));
        l.setAttribute("stroke", hc ? CONTRAST_INK : GUIDE_MID);
        const vsw = hc ? 2 : 1.5;
        l.setAttribute("stroke-width", sk ? String(Math.round(vsw * sk * 100) / 100) : String(vsw));
        svg.appendChild(l);
      }
    }
    rulingGuides(BASE, band, FPX)
      .forEach((line) => addGuide(svg, w, line.y, line.dashed, line.faint, true, sk));
  }

  // A word rendered at a difficulty level, on a ruled baseline. The single
  // primitive behind both the live preview and every printed row.
  const TRACE_FONT_SIZE = 132;
  const TRACE_BASE = 158, TRACE_MID = 104, TRACE_TOP = 50, TRACE_H = 210;

  /* Where the three ruled lines actually go.

     TRACE_MID and TRACE_TOP above are a fixed 2:1 split of a 108-unit band,
     chosen with no reference to the face being written between them, and the
     type is a fixed 132 chosen with no reference to the lines. Only the
     baseline agreed. Measured on Quicksand 700 at 132 (audit 2026-09-17,
     R-002):

       capitals   ink top 65.0-65.5   top rule 50    15.0-15.5 units SHORT
       ascenders  ink top 60.3        top rule 50    10.3 units SHORT
       x-height   ink top 86.0-87.3   midline 104    17-18 units OVER
       baseline   ink bottom ~158     baseline 158   correct

     So nothing ever touched the top rule, and lowercase was a third too tall
     for the band the midline marked out -- on a sheet whose whole purpose is
     teaching a child which line a letter reaches.

     The lines are derived from the face instead. The baseline and the font
     size both stay put, because the band height is what a child writes in and
     shrinking the type to fit a guessed band would trade one wrong number for
     a smaller letter; what moves is the two lines that were describing
     nothing. The top rule goes to the ascender rather than the cap height:
     ascenders are the taller class in every face here, and a rule that
     capitals overshoot would be worse than one they fall just under. */
  function traceGuides(baseY, fontPx, bandPx) {
    const base = baseY == null ? TRACE_BASE : baseY;
    const size = fontPx == null ? TRACE_FONT_SIZE : fontPx;
    const band = bandPx == null ? traceBand() : bandPx;
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    const fm = GM && GM.faceMetrics(FONT, size, FONT_WEIGHT);
    if (!fm || !fm.exact || !fm.xHeight || !fm.ascender) {
      return { top: base - band, mid: base - band * 0.5, base: base };
    }
    const top = base - fm.ascender;
    const mid = base - fm.xHeight;
    /* A face with an unusually tall ascender could push the top rule off the
       row; keep it inside and never let the two rules cross. */
    const safeTop = Math.max(base - band * 1.5, top);
    return { top: safeTop, mid: Math.max(safeTop + band * 0.074, mid), base: base };
  }

  /* Where one ruling's lines go, in whatever space the caller draws in.

     The house three-line rule is derived from the FACE: its lines ARE the
     baseline, the x-height and the ascender, which is the whole of R-002.
     Seyes and Lineatur are national standards whose geometry is defined as
     fractions of the band rather than by the type set between them -- a Seyes
     interline is a quarter of the band because the exercise book says so --
     so those keep the fractions and only `standard` reads the face. */
  function rulingGuides(baseY, bandPx, fontPx) {
    const r = ruling();
    if (!r.faceDerived) {
      return r.lines.map((l) => ({
        y: baseY - l.at * bandPx, dashed: !!l.dashed, faint: !!l.faint
      }));
    }
    const G = traceGuides(baseY, fontPx, bandPx);
    return [
      { y: G.base, dashed: false, faint: false },
      { y: G.mid, dashed: true, faint: true },
      { y: G.top, dashed: false, faint: false }
    ];
  }

  /* The writing route for a whole word, in the row's own coordinates.

     R-001: both dotted levels were produced by stroking the glyph OUTLINE with
     a near-zero dash, and stroke-dasharray walks the contour. A bold face has
     two contour edges per stem, so every stem got two parallel columns of dots
     and none down its middle, and a closed letter became two concentric rings
     with nothing to say which one to follow. Measured on "minimum" at the
     x-height: 15 real stems, 22 dot runs, stem 1 dotted at x=183 and x=199 and
     nothing at 191. A child connecting those dots draws the perimeter of a
     bubble letter, which is the opposite of the motor path a tracing sheet
     exists to teach. Audit 2026-09-17.

     Accented letters (2026-10-03). The route table covers 0-9, A-Z and a-z,
     and this used to return null for the whole word when any character had no
     route, so "Jürgen Weiß", "Łucja", "Begoña" or "Hélène" printed EVERY letter
     as contour dots: on the German default level a near-solid blob. Now a
     letter that decomposes (NFD) into a routed base plus marks this file can
     draw is traced on its base route, with the mark drawn as its own short
     centreline strokes, so the row stays one rendering. A character with no
     base route (ß, ł, ø, æ) is the only thing left as a contour; the result's
     `contour` list says which, and the callers draw just those glyphs the old
     way. Null only when nothing in the word is routable.

     ß (2026-10-16). A contour on a dotted rung is a dot on both edges of
     every stroke, so on the German sheets "Straße" printed five clean dotted
     letters around a dense double ring of dots where the ß should be, and
     ẞ did the same. A character with no route now takes its centreline from
     its own glyph (glyphCharStrokes, the same thinning a joined script uses),
     so it prints as one dotted line like its neighbours. Only when that
     cannot run (centreline.js not loaded yet, the face not loaded yet) does
     the character fall back to the contour, and the module is fetched so the
     next paint has it. A word with only routed letters never reaches this,
     so A-Z, a-z and 0-9 rows are unchanged. */
  function traceRoutePaths(word, fontPx, spacingPx, baselineY, totalW) {
    if (!window.UTG_STROKE_DIRECTION_DATA) return null;
    const cells = wordCellCentres(word, fontPx, spacingPx, totalW);
    const out = [];
    const contour = [];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (/\s/.test(c.ch)) continue;
      const d = fittedStrokesFor(c.ch, fontPx, c.cx, baselineY, "advance") ||
        decomposedStrokesFor(c.ch, fontPx, c.cx, baselineY) ||
        glyphCharStrokes(c.ch, fontPx, c.cx, baselineY);
      if (!d) { contour.push({ ch: c.ch, cx: c.cx }); continue; }
      for (let k = 0; k < d.length; k++) out.push(d[k]);
    }
    if (!out.length) return null;
    out.contour = contour;
    return out;
  }

  /* One character's centreline from its own glyph, centred on its advance
     cell like the contour glyph it replaces. Strokes are cached per (face,
     size, character) relative to the cell centre and the baseline, so the
     preview, the sheet and the PNG (which pass different sizes) each trace
     once. */
  const CHAR_CENTRELINE_CACHE = new Map();
  let charCentrelineLoading = false;
  function loadCentrelineModule() {
    if (charCentrelineLoading || (window.UltraTextGen && window.UltraTextGen.centreline)) return;
    if (document.querySelector('script[src="/js/printables/centreline.js"]')) return;
    charCentrelineLoading = true;
    const sc = document.createElement("script");
    sc.src = "/js/printables/centreline.js";
    sc.async = true;
    sc.onload = () => {
      CHAR_CENTRELINE_CACHE.clear();
      withFont(repaintTraceRows);
    };
    sc.onerror = () => console.warn("[printables] js/printables/centreline.js failed to load; characters with no writing route keep the contour.");
    document.head.appendChild(sc);
  }
  function repaintTraceRows() {
    if (el.nameInput || el.namePreview) renderNamePreview();
    if (el.genInput || el.genPreview) renderGenPreview();
  }
  /* A face split by unicode-range loads a subset only when text needs it, so
     ẞ (latin-ext) can still be missing when its row is drawn. Ask for that
     subset once per character and repaint when it arrives; until then the
     row shows the contour. */
  const CHAR_FONT_REQUESTED = new Set();
  function requestCharFont(spec, ch) {
    const key = spec + "\u0001" + ch;
    if (CHAR_FONT_REQUESTED.has(key) || !document.fonts || !document.fonts.load) return;
    CHAR_FONT_REQUESTED.add(key);
    document.fonts.load(spec, ch).then(() => {
      if (document.fonts.check(spec, ch)) repaintTraceRows();
    }).catch(() => {});
  }
  function glyphCharStrokes(ch, fontPx, cx, baselineY) {
    const CL = window.UltraTextGen && window.UltraTextGen.centreline;
    if (!CL) { loadCentrelineModule(); return null; }
    if (!(fontPx > 0)) return null;
    const primary = FONT_WEIGHT + " " + fontPx + "px \"" + primaryFontName() + "\"";
    if (document.fonts && document.fonts.check && !document.fonts.check(primary, ch)) {
      requestCharFont(primary, ch);
      return null;
    }
    const key = [FONT_WEIGHT, FONT, fontPx, ch].join("\u0001");
    let rel = CHAR_CENTRELINE_CACHE.get(key);
    if (rel === undefined) {
      rel = null;
      const S = CENTRELINE_SCALE;
      const probe = document.createElement("canvas").getContext("2d");
      if (probe) {
        probe.font = FONT_WEIGHT + " " + (fontPx * S) + "px " + FONT;
        const m = probe.measureText(ch);
        const asc = Math.ceil(m.actualBoundingBoxAscent || fontPx * S);
        const desc = Math.ceil(m.actualBoundingBoxDescent || 0);
        const half = Math.ceil(Math.max(m.width, (m.actualBoundingBoxLeft || 0) + (m.actualBoundingBoxRight || 0)) / 2);
        const pad = Math.ceil(fontPx * 0.1 * S);
        const canvas = document.createElement("canvas");
        canvas.width = (half + pad) * 2;
        canvas.height = asc + desc + pad * 2;
        const g = canvas.getContext("2d");
        if (g && canvas.width > 0 && canvas.height > 0) {
          g.font = probe.font;
          g.textAlign = "center";
          g.textBaseline = "alphabetic";
          g.fillStyle = "#000000";
          const ox = canvas.width / 2, oy = pad + asc;
          g.fillText(ch, ox, oy);
          const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
          const mask = new Uint8Array(canvas.width * canvas.height);
          for (let i = 0, j = 0; i < data.length; i += 4, j++) if (data[i + 3] > 128) mask[j] = 1;
          const res = CL.centrelines(mask, canvas.width, canvas.height);
          if (res && res.strokes && res.strokes.length) {
            rel = res.strokes.map((P) => P.map((p) => [(p[0] - ox) / S, (p[1] - oy) / S]));
          }
        }
      }
      if (CHAR_CENTRELINE_CACHE.size > 200) CHAR_CENTRELINE_CACHE.clear();
      CHAR_CENTRELINE_CACHE.set(key, rel);
    }
    if (!rel) return null;
    return rel.map((P) => "M" + P.map((p) => (+(p[0] + cx).toFixed(2)) + "," + (+(p[1] + baselineY).toFixed(2))).join(" L"));
  }

  /* A joined school script traces its OWN centreline, not the print route.

     The route table above is US manuscript print, one skeleton per letter
     cell. Under a joined script that is the wrong exercise: rendered on
     de/zum-ausdrucken/schreibschrift with Schulausgangsschrift selected
     (2026-10-05, main ba007635d), the model line read "Sonne und Mond" in
     joined SAS and every dotted, dashed and faint row under it printed
     separate print letters, no joins, with the M squeezed into a print cell.
     The glyph contour is no better on these rungs (R-001: a dot on both edges
     of every stroke, a smudged double row on a thin script).

     So a script option marked `joined: true` (or a page with CFG.joinedScript)
     takes its route from the glyph: the word is rasterised in its own face at
     the row's own placement, js/printables/centreline.js thins the ink to a
     skeleton and walks it into strokes, and those strokes go through the same
     routeDotDashes() as the print route. The joins come out joined because
     the ink is joined. Pages and scripts without the flag are untouched. */
  // True for a centreline path that is a mark rather than a stroke: a
  // two-point segment shorter than the rung's own line weight. A one-pixel
  // mark comes out of centreline.js at 0.25 units, a two-pixel one at about
  // 1-2; either is a dot on the page, never a stroke to dash.
  function markPath(d, maxLen) {
    const n = String(d).match(/-?\d*\.?\d+/g);
    if (!n || n.length !== 4) return false;
    return Math.hypot(n[2] - n[0], n[3] - n[1]) < maxLen;
  }
  function joinedScriptOn() {
    if (SCRIPT_OPTIONS) {
      const opt = SCRIPT_OPTIONS.find((s) => s.key === genScriptKey);
      return !!(opt && opt.joined);
    }
    return CFG.joinedScript === true;
  }
  let centrelineWarned = false;
  const CENTRELINE_CACHE = new Map();
  /* Raster px per row unit. 1.5 leaves a SAS stem ~15px thick, which thins
     cleanly; 2 doubled the cost for no visible change (a 50-character line
     took ~320ms to trace at 2, measured 2026-10-05). */
  const CENTRELINE_SCALE = 1.5;
  /* The trace is computed once per (face, size, spacing, word) at the word's
     own origin and shifted onto each row. Keying it on the row's width made
     one keystroke trace the same line two or three times (preview rows,
     difficulty legend, left-handed model), ~0.8s per keystroke. */
  function wordCentreline(word, fontPx, spacingPx, baselineY) {
    const fontSpec = FONT_WEIGHT + " " + fontPx + "px " + FONT;
    const key = [fontSpec, spacingPx, baselineY, word].join("\u0001");
    if (CENTRELINE_CACHE.has(key)) return CENTRELINE_CACHE.get(key);
    const CL = window.UltraTextGen.centreline;
    const S = CENTRELINE_SCALE;
    const probe = document.createElement("canvas").getContext("2d");
    if (!probe) return null;
    probe.font = FONT_WEIGHT + " " + (fontPx * S) + "px " + FONT;
    if ("letterSpacing" in probe) probe.letterSpacing = (spacingPx * S) + "px";
    const m = probe.measureText(word);
    const pad = Math.ceil(fontPx * 0.25 * S);
    const inkL = Math.ceil(m.actualBoundingBoxLeft || 0);
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(Math.max(m.width, (m.actualBoundingBoxRight || 0) + inkL)) + pad * 2 + inkL;
    canvas.height = Math.ceil(traceRowHeight() * S);
    const g = canvas.getContext("2d");
    if (!g || !(canvas.width > 0)) return null;
    g.font = probe.font;
    if ("letterSpacing" in g) g.letterSpacing = probe.letterSpacing;
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.fillStyle = "#000000";
    const originX = pad + inkL;            // raster x of the word's pen origin
    g.fillText(word, originX, baselineY * S);
    const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
    const mask = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0, j = 0; i < data.length; i += 4, j++) if (data[i + 3] > 128) mask[j] = 1;
    const res = CL.centrelines(mask, canvas.width, canvas.height);
    // Row units, relative to the pen origin; advance is the SVG-comparable width.
    const out = {
      advance: m.width / S,
      strokes: res.strokes.map((P) => P.map((p) => [(p[0] - originX) / S, p[1] / S]))
    };
    if (CENTRELINE_CACHE.size > 200) CENTRELINE_CACHE.clear();
    CENTRELINE_CACHE.set(key, out);
    return out;
  }
  function glyphCentrelinePaths(word, fontPx, spacingPx, baselineY, totalW) {
    const CL = window.UltraTextGen && window.UltraTextGen.centreline;
    if (!CL) {
      if (!centrelineWarned) {
        centrelineWarned = true;
        console.warn("[printables] js/printables/centreline.js has not loaded; the joined script's trace rows fall back to the glyph contour.");
      }
      return null;
    }
    // Before the face has loaded, canvas would trace the fallback font and the
    // cache would keep it. Return null (the contour fallback) and let the
    // withFont() repaint ask again.
    // Check the PRIMARY family only. check() on the whole list ("VA, SAS,
    // cursive") is false until every listed face has loaded, so switching to
    // VA before SAS had ever loaded left every trace row on the fallback.
    const primary = FONT_WEIGHT + " " + fontPx + "px \"" + primaryFontName() + "\"";
    if (document.fonts && document.fonts.check && !document.fonts.check(primary, word)) return null;
    const wc = wordCentreline(word, fontPx, spacingPx, baselineY);
    if (!wc || !wc.strokes.length) return null;
    /* The SVG row sets the word with text-anchor:middle at totalW/2 and pulls
       back half the trailing letter-spacing (dx). Both the SVG advance and
       measureText's width include that trailing gap, so the pen origin is
       totalW/2 - advance/2 - spacing/2. */
    const left = totalW / 2 - wc.advance / 2 - spacingPx / 2;
    const routed = wc.strokes.map((P) => "M" + P.map((p) => (+(p[0] + left).toFixed(2)) + "," + (+p[1].toFixed(2))).join(" L"));
    routed.contour = [];
    return routed;
  }

  /* The same centreline at another scale: traced in row units (the size the
     raster and the cache are built for) and mapped onto a canvas whose type
     is k times larger and whose baseline sits at baseY. The PNG export sets
     the word much larger than a row, and tracing it there would clip it to
     the row-height raster. */
  function scaledCentrelinePaths(word, k, baseY, totalW) {
    const P = glyphCentrelinePaths(word, TRACE_FONT_SIZE, 0, TRACE_BASE, totalW / k);
    if (!P) return null;
    const out = P.map((d) => String(d).replace(/(-?\d*\.?\d+),(-?\d*\.?\d+)/g,
      (m, x, y) => (+(x * k).toFixed(2)) + "," + (+((y - TRACE_BASE) * k + baseY).toFixed(2))));
    out.contour = [];
    return out;
  }

  /* Diacritics as centreline strokes, in the unit box of the space the mark
     occupies (x 0..1 left to right, y 0..1 top to bottom). Dots are short
     segments, the same device the route table uses for the tittle of i/j. */
  const MARK_STROKES = {
    "\u0300": ["M0.30,0.15 L0.70,0.85"],                                   // grave
    "\u0301": ["M0.70,0.15 L0.30,0.85"],                                   // acute
    "\u0302": ["M0.15,0.85 L0.50,0.15 L0.85,0.85"],                        // circumflex
    "\u0303": ["M0.10,0.70 C0.25,0.15 0.45,0.20 0.50,0.50 C0.55,0.80 0.75,0.85 0.90,0.30"], // tilde
    "\u0304": ["M0.15,0.50 L0.85,0.50"],                                   // macron
    "\u0306": ["M0.15,0.20 C0.25,0.95 0.75,0.95 0.85,0.20"],               // breve
    "\u0307": ["M0.50,0.40 L0.50,0.60"],                                   // dot above
    "\u0308": ["M0.28,0.40 L0.28,0.60", "M0.72,0.40 L0.72,0.60"],          // diaeresis
    "\u030A": ["M0.50,0.10 C0.85,0.10 0.85,0.90 0.50,0.90 C0.15,0.90 0.15,0.10 0.50,0.10"], // ring
    "\u030B": ["M0.45,0.15 L0.20,0.85", "M0.85,0.15 L0.60,0.85"],          // double acute
    "\u030C": ["M0.15,0.15 L0.50,0.85 L0.85,0.15"],                        // caron
    "\u0327": ["M0.55,0.05 L0.50,0.35 C0.85,0.35 0.85,0.95 0.30,0.90"],    // cedilla (below)
    "\u0328": ["M0.60,0.05 C0.20,0.30 0.25,0.95 0.75,0.85"]                // ogonek (below)
  };
  const MARKS_BELOW = { "\u0327": 1, "\u0328": 1 };

  /* The numbered overlay draws one mark above and one below at most: each side
     has one measured box. Two marks on a side (ế, ấ, ǖ) would be drawn on top
     of each other with wrong arrows and numbers, and how a face stacks them
     (beside or above) is not something the two boxes can tell, so those letters
     get no overlay. The dotted and dashed trace rows do not use this rule. */
  function canPlaceMarks(marks) {
    const below = marks.filter((m) => MARKS_BELOW[m]).length;
    return marks.every((m) => MARK_STROKES[m]) && below <= 1 && marks.length - below <= 1;
  }

  function decomposedStrokesFor(ch, fontPx, cx, baselineY) {
    const parts = Array.from(ch.normalize("NFD"));
    if (parts.length < 2) return null;
    const base = parts[0];
    const marks = parts.slice(1);
    if (!marks.every((m) => MARK_STROKES[m])) return null;
    let d = fittedStrokesFor(base, fontPx, cx, baselineY, "advance");
    if (!d) return null;
    d = d.slice();
    // An accent replaces the tittle: fit the whole i/j skeleton (so the stem
    // keeps its fitted proportions) and drop the dot stroke, which is first.
    if ((base === "i" || base === "j") && marks.some((m) => !MARKS_BELOW[m])) d.shift();
    const whole = glyphInkBox(ch, fontPx, cx, baselineY, "advance");
    const plain = glyphInkBox(base === "i" ? "\u0131" : base === "j" ? "\u0237" : base, fontPx, cx, baselineY, "advance") ||
      glyphInkBox(base, fontPx, cx, baselineY, "advance");
    if (!whole || !plain) return null;
    const gap = fontPx * 0.04;
    for (const m of marks) {
      const below = !!MARKS_BELOW[m];
      const top = below ? plain.y + plain.h + gap : whole.y;
      const bottom = below ? whole.y + whole.h : plain.y - gap;
      if (!(bottom - top > fontPx * 0.03)) return null;   // the face drew no room for it
      // The mark's own width, centred on the base letter's ink.
      const mw = Math.min(plain.w, fontPx * 0.32);
      const left = plain.x + plain.w / 2 - mw / 2;
      MARK_STROKES[m].forEach((unit) => {
        d.push(unit.replace(/(-?\d*\.?\d+),(-?\d*\.?\d+)/g, (_, x, y) =>
          (+(left + parseFloat(x) * mw).toFixed(2)) + "," + (+(top + parseFloat(y) * (bottom - top)).toFixed(2))));
      });
    }
    return d;
  }

  /* @route-dots:begin — js/printables/strokeRoute.test.html slices this block
     (together with @stroke-badges, whose polyLength/pointAt it uses) and
     rasterises every character on every dotted rung. The defects it guards
     were all invisible to a count of dots: a dot the browser silently did not
     draw, a stem that lost every station, an "a" that read as "o". Keep the
     markers with the code if it moves. */
  /* One dot per place on the page, wherever two strokes meet.

     Each stroke of the route is its own path, dotted by its own dash
     pattern, so where two strokes touch -- B's bowls on the stem, the arches
     of m and n rising out of theirs, the bowl of d reaching its stem, the
     start of every E arm -- both paths put a dot there. Measured in Chromium
     on the bold-dot row, 2026-09-23: 38 of 52 letters carried two dots whose
     centres were 0.1-9 units apart, against an 11-unit dot. They print as
     one smudged blob, or as two dots where the child sees one to join.

     The fix keeps the design -- a <path> per stroke with a dasharray, which
     the canvas export, the PDF raster and the stroke overlay all rely on --
     and only changes WHICH dots each path draws. Every stroke proposes
     stations (routeDotStations), the whole letter's stations are resolved
     at once by priority, gaps are refilled, and each path gets an explicit
     dash sequence that draws exactly its survivors.

     Priority is what keeps the letter legible, and it was learned the hard
     way. "First stroke wins" printed "a" as "o": the bowl's two ends sit on
     the stem, 8.6 units from the stem's own tips, so the tips lost -- and the
     tips sticking out above and below the bowl are the ONLY thing that tells
     an "a" from an "o". So:
       3  a free stroke tip, a corner, a lone mark (the tittle of i) -- the
          silhouette of the letter;
       2  an ordinary dot along a stroke;
       1  a stroke end that lands ON another stroke (bowl ends on a stem,
          the n arch leaving its stem, T's stem under its bar). The other
          stroke marks that spot already, so this one yields first.

     Dot patterns only ("0.1 17" and the like). The dashed rung draws
     strokes, not dots, and a dash meeting a dash reads as a joint. Returns
     null when it cannot measure, so the caller keeps the plain pattern. An
     entry of null means "draw nothing on this path": every dot it had is
     already on the page. */

  /* Where the dots of ONE stroke go: on both ends, on every corner, and
     evenly between, at the spacing closest to the pattern's period. Each
     station says what it is -- "end", "corner", "mid" or "mark".

     A plain dash pattern puts a dot every `period` from the start and none
     where the stroke actually ends or turns. At the point of V, W, M, 1, 4
     and 7 that left two dots a few units apart on either side of the turn
     (measured: 7.3 units on "v" against an 11-unit dot) and no dot ON the
     turn, which is the one place a child needs to see where to change
     direction. A turn is a vertex where the path bends by more than
     ROUTE_DOT_CORNER; a smooth curve, flattened finely, never does. */
  const ROUTE_DOT_CORNER = 40 * Math.PI / 180;
  function routeDotStations(P, period, minGap) {
    const cuts = [0];
    let acc = 0;
    for (let i = 1; i < P.length; i++) {
      const ax = P[i][0] - P[i - 1][0], ay = P[i][1] - P[i - 1][1];
      const seg = Math.hypot(ax, ay);
      acc += seg;
      if (i < P.length - 1 && seg > 0) {
        const bx = P[i + 1][0] - P[i][0], by = P[i + 1][1] - P[i][1];
        const nb = Math.hypot(bx, by);
        if (nb > 0) {
          const cos = (ax * bx + ay * by) / (seg * nb);
          if (Math.acos(Math.max(-1, Math.min(1, cos))) > ROUTE_DOT_CORNER) cuts.push(acc);
        }
      }
    }
    /* A stroke shorter than about half a period is a mark, not a line: the
       tittle of i and j is authored as a 4-unit stroke, and two dots 2.3
       units apart on it printed as one oval blob. One dot, in its middle. */
    if (acc < period * 0.6) return [{ s: acc / 2, kind: "mark" }];
    cuts.push(acc);
    const out = [{ s: 0, kind: "end" }];
    for (let c = 1; c < cuts.length; c++) {
      const a = cuts[c - 1], len = cuts[c] - a;
      if (len <= 1e-6) continue;
      /* Never closer than minGap, or a 1.5-period segment split in two puts
         its own dots 0.75 periods apart -- under the clearance every other
         pair is held to. */
      const n = Math.max(1, Math.min(Math.round(len / period), Math.floor(len / (minGap || 1e-9))));
      for (let j = 1; j <= n; j++) {
        out.push({ s: a + len * j / n, kind: j < n ? "mid" : (c < cuts.length - 1 ? "corner" : "end") });
      }
    }
    return out;
  }

  // Arc position and distance of the point of polyline P nearest (x, y).
  function nearestOnPoly(P, x, y) {
    let best = { s: 0, d: Infinity };
    let acc = 0;
    for (let i = 1; i < P.length; i++) {
      const ax = P[i - 1][0], ay = P[i - 1][1];
      const vx = P[i][0] - ax, vy = P[i][1] - ay;
      const len2 = vx * vx + vy * vy;
      const seg = Math.sqrt(len2);
      const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len2)) : 0;
      const d = Math.hypot(ax + vx * t - x, ay + vy * t - y);
      if (d < best.d) best = { s: acc + seg * t, d: d };
      acc += seg;
    }
    return best;
  }

  const ROUTE_DOT_CLEAR = 1.3;          // x the dot's diameter...
  const ROUTE_DOT_PERIOD_CLEAR = 0.45;  // ...or x the pattern's period, whichever is larger. 0.6 dropped
                                        // the first dot of F's top arm on the faint rung, whose 3-unit
                                        // dots 10 units apart never touch; size, not spacing, decides.
  const ROUTE_DOT_ON_STROKE = 1.5;      // a stroke end this close to another stroke's path is a junction
  function routeDotDashes(paths, dashStr, dotW, scale) {
    const k = scale || 1;
    const parts = String(dashStr || "").split(/[\s,]+/).filter(Boolean).map(Number);
    if (parts.length !== 2 || !(parts[0] < 1) || !(parts[1] > 0)) return null;
    const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    if (!GM || !GM.flattenStrokes) return null;
    const runs = paths.map((d) => GM.flattenStrokes([d], 24)[0] || []);
    if (runs.some((r) => r.length < 2)) return null;
    const dot = parts[0] * k;
    const period = (parts[0] + parts[1]) * k;
    const clear = Math.max(dotW * k * ROUTE_DOT_CLEAR, period * ROUTE_DOT_PERIOD_CLEAR);
    const lens = runs.map(polyLength);
    /* Bounding boxes, so a dot is only measured against strokes near it: a
       word's route is every stroke of every letter, and a class set renders
       it for up to 60 names per sheet run. */
    const boxes = runs.map((P) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      P.forEach((p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
      return [x0, y0, x1, y1];
    });
    const nearBox = (ri, x, y, r) => {
      const b = boxes[ri];
      return x >= b[0] - r && x <= b[2] + r && y >= b[1] - r && y <= b[3] + r;
    };
    /* A dash that STARTS at the path's end is not drawn -- Chromium ends the
       pattern there -- and the flattened length can overshoot the browser's
       own by a fraction of a unit. With the end station exactly on L, every
       stroke lost its last dot: the foot of the "a" and "u" stems, the whole
       arch of "r". Every station is kept a hair inside the path, and BEFORE
       the clearance test: moving it afterwards closed a checked 9.2-unit pair
       to 8.0. */
    const clampS = (ri, s) => {
      const L = lens[ri], inset = Math.min(0.6 * k, L / 2);
      return Math.max(inset < L / 2 ? 0 : L / 2, Math.min(s, L - inset));
    };
    const onOther = (ri, q) => runs.some((P, rj) => rj !== ri &&
      nearBox(rj, q[0], q[1], ROUTE_DOT_ON_STROKE * k) &&
      nearestOnPoly(P, q[0], q[1]).d < ROUTE_DOT_ON_STROKE * k);

    // 1. Every stroke's stations, ranked.
    const cands = [];
    runs.forEach((P, ri) => {
      routeDotStations(P, period, clear).forEach((st) => {
        const s = clampS(ri, st.s);
        const q = pointAt(P, s);
        let pri = 2;
        if (st.kind === "corner" || st.kind === "mark") pri = 3;
        else if (st.kind === "end") pri = onOther(ri, q) ? 1 : 3;
        cands.push({ x: q[0], y: q[1], run: ri, s: s, pri: pri });
      });
    });

    // 2. Resolve the whole letter at once: best first, stroke order breaking ties.
    const kept = [];
    /* One rule for every pair, same stroke or not. Stations are spaced at
       least `clear` apart along a stroke (routeDotStations), so a stroke's
       own neighbours pass it; what it catches on the same stroke is a loop
       closing on its own start (o, O, 0, 8) and the two sides of a sharp
       turn (v, 2, Q's tail). An earlier version exempted same-stroke
       neighbours, and a dot sliding along its stroke then landed 9.5 units
       from its neighbour on the base of "2". */
    const blocked = (q) => kept.some((o) => Math.hypot(o.x - q[0], o.y - q[1]) < clear);
    /* An ordinary dot that is blocked slides along its own stroke, up to a
       third of a period either way, before it is given up. The arch of "r"
       is short: its middle dot sat 14.08 units from the stem's top dot
       against a 14.3 clearance and was dropped, leaving the arch as one dot
       floating off the stem. Tips, corners and marks never move -- where they
       sit is the letter. */
    const place = (c) => {
      if (!blocked([c.x, c.y])) return c;
      if (c.pri !== 2) return null;
      const P = runs[c.run], step = period * 0.05;
      for (let m = 1; m * step <= period * 0.35; m++) {
        for (const sg of [1, -1]) {
          const s = clampS(c.run, c.s + sg * m * step);
          const q = pointAt(P, s);
          if (!blocked(q)) return { x: q[0], y: q[1], run: c.run, s: s, pri: 2 };
        }
      }
      return null;
    };
    cands.sort((a, b) => (b.pri - a.pri) || (a.run - b.run) || (a.s - b.s));
    cands.forEach((c) => { const got = place(c); if (got) kept.push(got); });

    /* 3. Refill. Dropping is not enough on its own: a stroke can lose a run
       of stations to another that merely passes near, and a gap wider than
       the pattern reads as a break in the letter. Walk each stroke with every
       dot that lies ON it -- its own and other strokes' within a dot-width of
       the path -- and wherever two consecutive ones are more than 1.5
       periods apart, fill the gap evenly. */
    runs.forEach((P, ri) => {
      const L = lens[ri];
      const onPath = [0, L];
      kept.forEach((o) => {
        if (o.run === ri) { onPath.push(o.s); return; }
        if (!nearBox(ri, o.x, o.y, dotW * k)) return;
        const pr = nearestOnPoly(P, o.x, o.y);
        if (pr.d < dotW * k) onPath.push(pr.s);
      });
      onPath.sort((a, b) => a - b);
      for (let i = 1; i < onPath.length; i++) {
        const a = onPath[i - 1], gap = onPath[i] - a;
        if (gap <= period * 1.5) continue;
        const n = Math.round(gap / period);
        for (let j = 1; j < n; j++) {
          const s = clampS(ri, a + gap * j / n);
          const q = pointAt(P, s);
          const got = place({ x: q[0], y: q[1], run: ri, s: s, pri: 2 });
          if (got) kept.push(got);
        }
      }
    });

    // 4. One explicit dash sequence per stroke.
    return runs.map((P, ri) => {
      const L = lens[ri];
      const mine = kept.filter((o) => o.run === ri).map((o) => o.s).sort((a, b) => a - b);
      if (!mine.length) return null;
      const dash = [];
      for (let i = 0; i < mine.length; i++) {
        dash.push(dot);
        // The last gap outruns the path, so the pattern never repeats on it.
        dash.push(i < mine.length - 1 ? Math.max(0.001, mine[i + 1] - mine[i] - dot) : L + period + mine[0]);
      }
      /* A pattern starts with a dash at s=0. When that dot was dropped, start
         the pattern inside its long final gap instead, so the first dash lands
         at mine[0]. A positive offset, because every engine supports one. */
      const total = dash.reduce((x, y) => x + y, 0);
      return { dash: dash, offset: mine[0] > 0 ? total - mine[0] : 0 };
    });
  }
  /* @route-dots:end */

  function traceWordSVG(word, level, opts) {
    const o = opts || {};
    const spec = levelSpec(level);
    const chars = typedLetters(word);
    // The trace rows had no tracking at all, so a spacing choice that moved
    // the name preview would have left the sheet under it unchanged. The
    // viewBox grows with the gap, or a wider word is clipped instead of set.
    // track:false opts out, which the difficulty-ladder legend takes: those
    // samples illustrate fill, stroke and dash, and are built once at init,
    // so a spacing change must neither move them nor leave them stale.
    const trackPx = o.track === false ? 0 : TRACE_FONT_SIZE * spacingBoost;
    /* Measured, not counted -- the same defect as wordOutlineSVG's box, in a
       second copy: `chars.length * 116 + 120` reserves the same width for "W"
       and "i". The tracking is added on top of the measured ink, the way the
       count-based estimate added it on top of the count. */
    const GMT = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    const tm = GMT ? GMT.ink(String(word), FONT, TRACE_FONT_SIZE, 700) : null;
    const track = Math.max(0, chars.length - 1) * trackPx;
    const w = tm
      ? Math.max(360, Math.ceil(Math.max(tm.right, tm.advance) - Math.min(0, tm.left) + track + 120))
      : Math.max(360, chars.length * (116 + trackPx) + 120);
    const svg = document.createElementNS(SVGNS, "svg");
    const rowH = traceRowHeight();
    const vb0 = "0 0 " + w + " " + rowH;
    /* A physical ruling asks for a box of its own (o.phys, from layoutGenRow):
       the drawing keeps its coordinates and is centred in a taller, wider
       viewBox. Without it the viewBox is the word's, as it has always been. */
    const phys = o.phys || null;
    svg.setAttribute("viewBox", phys ? "0 " + (rowH - phys.vh) / 2 + " " + phys.vw + " " + phys.vh : vb0);
    /* What layoutGenRow needs to lay this row out again: the pristine box and
       the inputs that built it. A property, not an attribute, so the markup of
       every row is what it was. */
    if (o.guides !== false) {
      const base = Object.assign({}, o);
      delete base.phys;
      svg.__ptTrace = { word: word, level: level, opts: base, vb0: vb0, w: w, h: rowH };
    }
    svg.setAttribute("class", "pt-trace-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", word + " — " + spec.label);
    if (o.guides !== false) {
      /* The word starts at the left of the line it is written on, the way a
         child writes and the way every ruled exercise book is laid out.

         It could not, while the box was centred. `w` is measured from the
         WORD, and R-013's fix draws the rules past that box out to the
         element's own edge — so the rules reached the paper and the word
         stayed in the middle of them, leaving practice space stranded on
         BOTH sides of a short name. Measured on the printed PDF for "Emma":
         1.4in of blank line before the word and 1.4in after it.

         xMinYMid puts the viewBox against the left of the viewport instead of
         centring it, which moves the word, its route and its stroke overlay
         together and costs the type nothing — they are all positioned in
         these same coordinates. What is left in front of the word is the
         box's own padding, about 0.45in on Letter, which is the indent a
         ruled page starts with anyway.

         Ruled rows only. The difficulty-ladder chips and the left-handed
         model pass guides:false, they are sized to their own box rather than
         letterboxed inside a wider one, and centring is right for both. */
      svg.setAttribute("preserveAspectRatio", "xMinYMid meet");
      addRuling(svg, w, phys ? { strokeK: phys.rule.strokeK } : undefined);
    }
    /* R-001: the stroked levels draw the writing centreline, not the glyph
       contour. traceRoutePaths routes accented letters on their base letter
       plus a drawn mark, and returns the few characters it cannot route
       (ß, ł, ...) in `routed.contour`, drawn below as contour glyphs alone. */
    // A joined script traces its own centreline (glyphCentrelinePaths); when
    // that cannot run, it falls to the glyph contour below, never back to the
    // print route, which would put print letters under a cursive model.
    const joined = joinedScriptOn();
    const routed = (!spec.blank && spec.fill === "none" && spec.routeSw)
      ? (joined ? glyphCentrelinePaths(word, TRACE_FONT_SIZE, trackPx, TRACE_BASE, w)
                : traceRoutePaths(word, TRACE_FONT_SIZE, trackPx, TRACE_BASE, w))
      : null;
    if (routed) {
      const g = document.createElementNS(SVGNS, "g");
      g.setAttribute("class", "pt-trace-route");
      if (spec.opacity != null && spec.opacity !== 1) g.setAttribute("opacity", String(spec.opacity));
      const dots = routeDotDashes(routed, spec.routeDash, spec.routeSw, 1);
      routed.forEach((d, k) => {
        if (dots && !dots[k]) return;   // every dot of this stroke is already drawn
        const path = document.createElementNS(SVGNS, "path");
        path.setAttribute("d", d);
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", spec.stroke);
        path.setAttribute("stroke-width", String(spec.routeSw));
        /* A centreline mark (an umlaut dot, the dot of an i) is a segment
           half a unit long. A dash pattern draws next to nothing on it: on
           the dashed rung both dots of "ä" and "ü" all but vanished. It is
           drawn as one round dot instead, on every rung. */
        if (joined && markPath(d, spec.routeSw)) {
          path.setAttribute("stroke-linecap", "round");
          g.appendChild(path);
          return;
        }
        if (dots) {
          path.setAttribute("stroke-dasharray", dots[k].dash.map((n) => +n.toFixed(3)).join(" "));
          if (dots[k].offset) path.setAttribute("stroke-dashoffset", String(+dots[k].offset.toFixed(3)));
        } else {
          path.setAttribute("stroke-dasharray", spec.routeDash);
        }
        path.setAttribute("stroke-linecap", spec.cap || "round");
        path.setAttribute("stroke-linejoin", "round");
        g.appendChild(path);
      });
      svg.appendChild(g);
      // Characters with no route (ß, ł, ...) keep the contour rendering, each
      // at its own advance centre, instead of dragging the whole word with it.
      (routed.contour || []).forEach((c) => {
        const t = document.createElementNS(SVGNS, "text");
        t.setAttribute("x", String(c.cx));
        t.setAttribute("y", String(TRACE_BASE));
        t.setAttribute("text-anchor", "middle");
        t.setAttribute("font-family", FONT);
        t.setAttribute("font-weight", String(FONT_WEIGHT));
        t.setAttribute("font-size", String(TRACE_FONT_SIZE));
        t.setAttribute("fill", spec.fill);
        t.setAttribute("stroke", spec.stroke);
        t.setAttribute("stroke-width", String(spec.sw));
        if (spec.dash) t.setAttribute("stroke-dasharray", spec.dash);
        t.setAttribute("stroke-linecap", spec.cap || "round");
        t.setAttribute("stroke-linejoin", "round");
        if (spec.opacity != null && spec.opacity !== 1) t.setAttribute("opacity", String(spec.opacity));
        t.setAttribute("class", "pt-trace-contour");
        t.textContent = c.ch;
        svg.appendChild(t);
      });
      /* routeDrawn: the dotted/dashed letter above IS the overlay's own
         skeleton, fitted by the same call. Drawing the route again on top of
         it — solid, 6 units wide, at 0.9 opacity — did not annotate the
         letter, it ERASED it: at level 3 the fine dots the child is meant to
         join were completely covered by a blue line of the same shape. The
         arrow and the numbering are what this row still needs. */
      // The overlay's arrows and numbers are print-route data; on a joined
      // script they would number print letters over cursive ones.
      if (o.overlay && !joined) {
        addWordStrokeOverlay(svg, word, TRACE_FONT_SIZE, trackPx, TRACE_BASE, "alphabetic", w,
                             { routeDrawn: true });
      }
      return svg;
    }
    if (!spec.blank) {
      const t = document.createElementNS(SVGNS, "text");
      t.setAttribute("x", String(w / 2));
      t.setAttribute("y", String(TRACE_BASE));
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("font-family", FONT);
      t.setAttribute("font-weight", String(FONT_WEIGHT));
      t.setAttribute("font-size", String(TRACE_FONT_SIZE));
      if (trackPx) {
        // dx pulls back half the trailing gap letter-spacing adds after the
        // final glyph, so a centred word stays centred -- the same correction
        // wordOutlineSVG already makes.
        t.setAttribute("letter-spacing", String(trackPx));
        t.setAttribute("dx", String(-trackPx / 2));
      }
      t.setAttribute("fill", spec.fill);
      if (spec.stroke && spec.stroke !== "none") {
        t.setAttribute("stroke", spec.stroke);
        t.setAttribute("stroke-width", String(spec.sw));
        if (spec.dash) t.setAttribute("stroke-dasharray", spec.dash);
        t.setAttribute("stroke-linecap", spec.cap || "round");
        t.setAttribute("stroke-linejoin", "round");
      }
      if (spec.opacity != null && spec.opacity !== 1) t.setAttribute("opacity", String(spec.opacity));
      t.textContent = word;
      svg.appendChild(t);
      if (o.overlay && !joined) addWordStrokeOverlay(svg, word, TRACE_FONT_SIZE, trackPx, TRACE_BASE, "alphabetic", w);
    }
    return svg;
  }

  const GEN_DEMO = CFG.genDemo || "Emma";
  /* How much of the typed text the generator keeps. It was 42, one short of
     "The quick brown fox jumps over the lazy dog" (43), so the sentence every
     handwriting page reaches for printed as "...over the lazy do", on pages
     that invite "a short sentence". The row is a viewBox scaled to the paper
     width, so a longer line sets smaller rather than running off; 50 keeps
     the pangram plus a few characters while the type stays writable. The
     field's maxlength is set from this at mount, and a counter appears near
     the limit so a pasted line is never cut in silence. */
  const GEN_MAX_CHARS = 50;

  /* Title case capitalises the first letter of each word. It used \b\w,
     which only knows ASCII, so every accented letter counted as a word break:
     "müller" printed as "MüLler" and "élève" as "éLèVe" on the 17 tracing and
     handwriting pages that offer the case control. A word now starts after
     anything that is not a letter, mark, digit or apostrophe (so "don't" and
     Dutch "'t" stay lowercase after the apostrophe), and Dutch keeps the IJ
     digraph together ("ijsselmeer" -> "IJsselmeer"). */
  const TITLE_START = /(^|[^\p{L}\p{M}\p{N}'\u2019])(\p{L})/gu;
  const NL_IJ_START = /(^|[^\p{L}\p{M}\p{N}'\u2019])Ij/gu;
  function titleCase(text) {
    const out = text.replace(TITLE_START, (m, pre, c) => pre + c.toLocaleUpperCase(CASE_LOCALE));
    return LANG === "nl" ? out.replace(NL_IJ_START, "$1IJ") : out;
  }
  function applyCase(word) {
    const mode = el.genCase ? el.genCase.value : "as-typed";
    if (mode === "upper") return word.toLocaleUpperCase(CASE_LOCALE);
    if (mode === "lower") return word.toLocaleLowerCase(CASE_LOCALE);
    if (mode === "title") return titleCase(word);
    return word;
  }
  function genValue() {
    const raw = el.genInput ? composed(el.genInput.value) : "";
    /* An empty box with a list in use (a carried ?roster= list, a remembered
       word list, or a class) shows the list's first entry, not the demo: the
       preview is the first page of the file. It showed "The cat sat" above a
       five-word list, and a one-entry list printed the demo. */
    const listFirst = (!raw || !raw.trim()) && el.genRoster ? (rosterEntries(el.genRoster)[0] || null) : null;
    const v = (raw && raw.trim()) ? raw.trim().slice(0, GEN_MAX_CHARS)
      : (listFirst ? String(listFirst.name).slice(0, GEN_MAX_CHARS) : GEN_DEMO);
    /* A letter-row page splits the text into single letters first, so title
       case read every letter as a word and printed "Emma" as E M M A, and
       Dutch "ijsje" as I J S J E. On those pages title case now runs on the
       words as typed and the letters are split afterwards: E m m a, and
       I J s j e with the IJ digraph kept together. The other modes give the
       same letters in either order and are left as they were. */
    if (CFG.genLetters === true && el.genCase && el.genCase.value === "title") {
      return lettersOnly(titleCase(v));
    }
    return applyCase(CFG.genLetters === true ? lettersOnly(v) : v);
  }
  /* CFG.genLetters -- the builder on /printables/letter-tracing/ practises
     LETTERS AND NUMBERS (owner decision 2026-09-22 for letters; numbers added
     2026-10-08): names belong to name-tracing and words to the handwriting
     generator. So what is typed is reduced to its letters and numbers and set
     apart one by one -- "bdp" and "b, d, p" both print as b d p, "1, 2, 3"
     prints as 1 2 3, and a name typed here prints as the letters it is made
     of rather than as a word to write. A run of digits stays whole, so 10
     prints as ten and not as 1 0 (and 12345 is one number, not five). \p{L} keeps accented
     letters for any locale page that opts in; [0-9] keeps ASCII digits only,
     because the trace font and the stroke data cover those and no other
     numeral set. Nothing else is kept. */
  function lettersOnly(v) {
    let parts;
    // NFC first: \p{L} skips combining marks, so a decomposed "Zoë" lost its
    // diaeresis and a decomposed 민 split into three jamo.
    v = String(v).normalize("NFC");
    try { parts = String(v).match(/\p{L}|[0-9]+/gu); } catch (err) { parts = String(v).match(/[A-Za-z]|[0-9]+/g); }
    if (!parts || !parts.length) return GEN_DEMO;
    // Stop at a whole item rather than cutting a number in half at the cap.
    let out = "";
    for (const part of parts) {
      const next = out ? out + " " + part : part;
      if (next.length > 42) break;
      out = next;
    }
    return out || String(parts[0]).slice(0, 42);
  }

  // Difficulty is one internal source of truth (1..7). The level buttons
  // (authored as crawlable HTML) and the age presets both set it; an optional
  // slider stays in sync when a page still ships one.
  let genLevelState = 2;
  function clampLevel(v) { return Math.max(1, Math.min(TRACE_LEVELS.length, v || 2)); }
  function genLevel() {
    if (el.genSlider) return clampLevel(parseInt(el.genSlider.value, 10));
    return clampLevel(genLevelState);
  }
  function setGenLevel(v) {
    genLevelState = clampLevel(v);
    if (el.genSlider) el.genSlider.value = String(genLevelState);
    renderGenPreview();
  }
  function genRowCount() {
    return Math.max(1, Math.min(8, parseInt((el.genRows && el.genRows.value) || "3", 10) || 3));
  }
  function genModelOn() { return !el.genModel || el.genModel.checked; }

  /* Ready word sets: "Days of the week", "Months of the year". A set is a
     short, fixed list a class practises as ONE sheet, so it is not a roster:
     a roster prints one sheet per line, and it is also the class list this
     device remembers across the pillar, which a set must never overwrite.
     The words are page-authored in data-words ("Monday|Tuesday|..."), in the
     page's own language, so the list is crawlable HTML and nothing here
     translates. One click shows the set in the preview and every action
     (PDF, PNG, all levels) prints it; typing a word, or clicking the set
     again, goes back to the typed word.

     The sheet is one trace row per word at the chosen level, each followed
     by a blank ruled line to write it from memory. Twelve months with a
     blank line each would be 24 rows, too short for a child's letters, so a
     set longer than GEN_SET_PRACTICE_MAX words drops the blank lines. The
     model-row and trace-rows controls describe a one-word sheet; they are
     disabled while a set is shown rather than left with no consequence. */
  const GEN_SET_PRACTICE_MAX = 7;
  let genWordSet = null;
  function setGenWordSet(btn) {
    const words = btn ? String(btn.dataset.words || "").split("|").map((w) => w.trim()).filter(Boolean) : [];
    genWordSet = words.length ? { key: btn.dataset.set || "", title: btn.dataset.title || words.join(" "), words: words, file: btn.dataset.file || "" } : null;
    [el.genRows, el.genModel].forEach((c) => { if (c) c.disabled = !!genWordSet; });
    renderGenPreview();
  }
  /* A word set that names its own file (data-file on its button) saves under
     that name, so the three ready number sets download as three different
     files instead of one name the browser numbers (1), (2). Every other sheet
     keeps pdfFilename(). */
  function sheetPdfName(sheet) {
    if (sheet === "generator_sheet" && genWordSet && genWordSet.file) return PNG_PREFIX + "-" + genWordSet.file + ".pdf";
    return pdfFilename(sheet);
  }
  function genSetSheetNode(level) {
    const sheet = document.createElement("div");
    sheet.className = "pt-gen-sheet";
    const lefty = leftHanded && RENDER !== "glyph" && !levelSpec(level).blank;
    const practice = genWordSet.words.length <= GEN_SET_PRACTICE_MAX && level !== TRACE_LEVELS.length;
    genWordSet.words.forEach((w) => {
      const word = applyCase(String(w).slice(0, GEN_MAX_CHARS));
      sheet.appendChild(genRow(word, level, "trace", lefty));
      if (practice) sheet.appendChild(genRow(word, TRACE_LEVELS.length, "blank", lefty));
    });
    if (moreFooterOn("word", true)) sheet.appendChild(nameDateRow());
    return sheet;
  }
  /* Nothing typed and a level that draws no letters: the sheet is ruling
     only, so the demo word is on no line of it. The heading and the file
     name used to be built from genValue() anyway, which falls back to the
     demo -- a blank French sheet printed under "Le chat dort · Ligne
     vierge". `withModel` is false for the PNG, which has no model row. */
  function genRulingOnly(withModel) {
    if (genWordSet) return false;
    const typed = el.genInput && el.genInput.value && el.genInput.value.trim();
    if (typed || !levelSpec(genLevel()).blank) return false;
    return !(withModel && genModelOn());
  }
  // The word a sheet's own heading names: none on a ruling-only sheet.
  function genTitleWord() {
    if (genWordSet) return genWordSet.title;
    return genRulingOnly(true) ? "" : genValue();
  }
  function genHeading(label) {
    const word = genTitleWord();
    return word ? joinWords([word, "\u00b7", label]) : label;
  }

  // Script picker (CFG.scriptOptions only, e.g. choosing between real German
  // school handwriting standards). Reassigns the shared FONT so every render
  // path — live preview, print sheet, PNG — repaints in the new script.
  function setGenScript(key) {
    if (!SCRIPT_OPTIONS) return;
    const opt = SCRIPT_OPTIONS.find((o) => o.key === key) || SCRIPT_OPTIONS[0];
    genScriptKey = opt.key;
    FONT = opt.font;
    /* The option's own weight, or the page's when it names none. Only setting
       it when an option names one left a single-weight cursive's 400 on the
       print face after switching back, so Print came back thinner than it
       loaded. */
    FONT_WEIGHT = styleWeight(opt);
    /* The stroke-direction arrows are the print route; a joined script never
       draws them (traceWordSVG skips the overlay), so the checkbox says so by
       being unavailable rather than doing nothing. */
    if (el.strokeToggle) el.strokeToggle.disabled = !!opt.joined;
    if (el.genScript) {
      $$(".pt-gen-script-opt", el.genScript).forEach((b) => {
        const on = b.dataset.script === genScriptKey;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    withFont(renderGenPreview);
  }

  // A pasted class roster (one name per line) turns one print job into one
  // sheet per child — the workflow every teacher-facing worksheet generator
  // is expected to support. Capped so a stray paste can't build 500 sheets;
  // 60 leaves room for the whole Dolch primer list (52 words) as one packet.
  const ROSTER_CAP = 60;
  /* A roster line may carry its own difficulty: "Noah 2" prints Noah's sheet
     at level 2 while the rest of the class stays on the level the picker
     shows. This is the site's answer to the best-evidenced pain in the
     printables corpus -- a mixed-ability class needs one sheet per child AT
     THAT CHILD'S LEVEL, and the only way to get it was to set the level, print
     one child, change the level and print again. genSheetNode(word, level)
     has always taken both arguments; only the class-set loop passed one.

     A trailing number, because a number needs no translating: the level names
     ship in eight languages and a syntax built on them would work in one. The
     number must be separated by whitespace and be within the ladder, so
     "Anna 2" is a level and "R2D2" is a name. Anything else is the whole line.
     A line with no number gets the picker's level, which is what every line
     got before. */
  function rosterEntries(mount, rungs) {
    // "One sheet" keeps the list on the page and out of the job: the names
    // stay typed for next time, and nothing prints them until "Whole class".
    if (!mount || rosterIsOff(mount)) return [];
    const top = rungs || TRACE_LEVELS.length;
    return composed(mount.value).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, ROSTER_CAP)
      .map((line) => {
        const m = line.match(/^(.*\S)\s+(\d{1,2})$/);
        if (m) {
          const lv = parseInt(m[2], 10);
          if (lv >= 1 && lv <= top) return { name: m[1], level: lv };
        }
        return { name: line, level: null };
      })
      .filter((e) => allowedWord(e.name));
  }
  function rosterNames(mount) {
    return rosterEntries(mount).map((e) => e.name);
  }

  /* CFG.fixedWords -- a curated-word page (sight-word-tracing; owner decision
     2026-09-22: a quick-print page offers a bounded set that belongs to its
     own job, never free text). The allowed set is read from the page's own
     markup -- the options of the #pt-gen-input picker plus every word a
     .pt-roster-preset list button carries -- so the list has one owner, the
     HTML a crawler also reads, and nothing here has to be kept in step.

     Three doors let arbitrary text in besides typing, and each is closed:
     a ?name= preset (the picker is a <select>, so an unlisted value simply
     selects nothing and the demo word stands), a ?roster= preset, and the
     remembered class roster, which is shared across the whole pillar and
     would otherwise print a teacher's thirty names as "sight words". */
  let FIXED_WORDS = null;
  function fixedWordSet() {
    if (CFG.fixedWords !== true) return null;
    if (FIXED_WORDS) return FIXED_WORDS;
    const set = new Set();
    const pick = document.getElementById("pt-gen-input");
    if (pick && pick.options) {
      Array.prototype.forEach.call(pick.options, (o) => { if (o.value) set.add(o.value.toLowerCase()); });
    }
    $$(".pt-roster-preset").forEach((b) => {
      String(b.dataset.words || "").split("|").forEach((w) => { if (w.trim()) set.add(w.trim().toLowerCase()); });
    });
    FIXED_WORDS = set;
    return set;
  }
  function allowedWord(w) {
    const set = fixedWordSet();
    return !set || set.has(String(w).trim().toLowerCase());
  }

  /* One class-set control, everywhere a roster is a class (2026-09-25).

     The coloring-page maker asked "Who is this for?" with a visible One sheet /
     Whole class switch; nine other tools did the same job behind a collapsed
     "Class set" disclosure, and three of the locale mirrors took the
     coloring-page switch too. A teacher who met the switch on one tool read the
     other nine as not having the feature, which is how it was reported. So
     every roster now takes the switch, built here from the page's own
     disclosure rather than re-authored into each page: the textarea, its hint
     and its placeholder move across untouched, and only the summary line is
     replaced by the question.

     The strings are the ones the coloring-page maker already ships in
     English, German, Italian and Polish, copied from those pages; fr, es, pt
     and id were translated and checked for this (owner, 2026-09-25). A
     language with no row keeps the disclosure. A roster that is a WORD list rather than a class (the handwriting
     generator's spelling list, the sight-word lists) is marked
     data-roster-kind="words" in its page and keeps its disclosure too:
     "Whole class" is the wrong question to ask about a spelling list.

     The state lives on the textarea (data-pt-audience), and rosterEntries()
     is the one place that reads it, so every surface -- preview, PDF, PNG,
     sheet count, N-up chips, share link -- follows the switch without being
     told about it. A roster that arrives filled (a ?roster= link, or the
     class list this device remembers) opens on "Whole class", which is what
     the disclosure did: a filled list printed the whole class whether its box
     was open or not. */
  const AUDIENCE_I18N = {
    en: { label: "Who is this for?", group: "How many sheets", one: "One sheet", oneHint: "Just this name", all: "Whole class", allHint: "One sheet per child" },
    de: { label: "Für wen ist das?", group: "Wie viele Blätter", one: "Ein Blatt", oneHint: "Nur dieser Name", all: "Ganze Klasse", allHint: "Ein Blatt pro Kind" },
    it: { label: "Per chi è?", group: "Quanti fogli", one: "Un foglio", oneHint: "Solo questo nome", all: "Tutta la classe", allHint: "Un foglio per bambino" },
    pl: { label: "Dla kogo to jest?", group: "Ile kart", one: "Jedna karta", oneHint: "Tylko to imię", all: "Cała klasa", allHint: "Jedna karta na dziecko" },
    /* fr/es/pt/id: translated 2026-09-25 on the owner's instruction and
       checked against the site's own pages and native worksheet sites.
       "Toute la classe : une fiche par enfant" / "Juego de clase: una ficha
       por niño" / "turma inteira" / "Untuk siapa" were already on the site. */
    fr: { label: "Pour qui ?", group: "Nombre de fiches", one: "Une fiche", oneHint: "Seulement ce prénom", all: "Toute la classe", allHint: "Une fiche par enfant" },
    es: { label: "¿Para quién es?", group: "Número de hojas", one: "Una hoja", oneHint: "Solo este nombre", all: "Toda la clase", allHint: "Una hoja por niño" },
    pt: { label: "Para quem é?", group: "Quantas folhas", one: "Uma folha", oneHint: "Só este nome", all: "Turma inteira", allHint: "Uma folha por criança" },
    id: { label: "Untuk siapa?", group: "Berapa lembar", one: "Satu lembar", oneHint: "Hanya nama ini", all: "Seluruh kelas", allHint: "Satu lembar per anak" },
    nl: {label: "Voor wie is dit?", group: "Hoeveel vellen", one: "Eén vel", oneHint: "Alleen deze naam", all: "Hele klas", allHint: "Eén vel per kind"},
    tr: { label: "Kimin için?", group: "Kaç sayfa", one: "Tek sayfa", oneHint: "Yalnızca bu isim", all: "Tüm sınıf", allHint: "Her çocuğa bir sayfa" }
  };
  // The word-list tools print one sheet from a LIST, not from a name, so
  // "Just this name" would describe a sheet they do not make.
  const AUDIENCE_LIST_ROSTERS = ["pt-search-roster", "pt-cw-roster", "pt-sc-roster", "pt-sp-roster"];
  function rosterIsOff(mount) {
    return !!(mount && mount.dataset && mount.dataset.ptAudience === "one");
  }
  function setRosterAudience(mount, value, opts) {
    mount.dataset.ptAudience = value;
    const box = mount.closest(".pt-audience-field");
    if (box) {
      $$(".pt-choice", box).forEach((b) => {
        const on = b.dataset.value === value;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-checked", on ? "true" : "false");
      });
      const fields = mount.closest(".pt-class-fields");
      if (fields) fields.hidden = value !== "class";
    }
    // Every surface already re-renders on the roster's own input event.
    if (!(opts && opts.quiet)) mount.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function audienceChoice(value, text, hint) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pt-choice";
    b.dataset.value = value;
    b.setAttribute("role", "radio");
    b.appendChild(document.createTextNode(text));
    if (hint) {
      const small = document.createElement("small");
      small.textContent = hint;
      b.appendChild(small);
    }
    return b;
  }
  function mountAudience(mount) {
    if (!mount || mount.dataset.ptAudienceWired) return;
    let box = mount.closest(".pt-audience-field");
    if (!box) {
      const L = AUDIENCE_I18N[LANG];
      const details = mount.closest("details.pt-roster-field");
      if (!L || !details || details.dataset.rosterKind === "words" || fixedWordSet()) return;
      box = document.createElement("div");
      box.className = "pt-field pt-audience-field";
      const label = document.createElement("span");
      label.className = "pt-field-label";
      label.textContent = L.label;
      box.appendChild(label);
      const group = document.createElement("div");
      group.className = "pt-choice-row";
      group.setAttribute("role", "radiogroup");
      group.setAttribute("aria-label", L.group);
      const listTool = AUDIENCE_LIST_ROSTERS.indexOf(mount.id) !== -1;
      group.appendChild(audienceChoice("one", L.one, listTool ? "" : L.oneHint));
      group.appendChild(audienceChoice("class", L.all, L.allHint));
      box.appendChild(group);
      const fields = document.createElement("div");
      fields.className = "pt-class-fields";
      Array.prototype.slice.call(details.childNodes).forEach((n) => {
        if (n.nodeName !== "SUMMARY") fields.appendChild(n);
      });
      box.appendChild(fields);
      details.replaceWith(box);
      mountRosterClear(mount, fields);
    }
    mount.dataset.ptAudienceWired = "1";
    $$(".pt-choice", box).forEach((b) => {
      b.addEventListener("click", () => setRosterAudience(mount, b.dataset.value));
    });
    /* A list that arrives in a ?roster= link opens on "Whole class": the
       sender meant the class. A list this device remembered from an earlier
       visit opens on "One sheet" and waits behind "Whole class", which says
       how many names are saved: restoring it on "Whole class" made an
       untouched Download print last week's class under the name on screen
       (name-tracing: preview "Emma", PDF five pages). Nothing has been typed
       yet when this runs, so a filled box with no ?roster= is the memory.
       The frozen block-letters page keeps its behaviour (BATCH_FROZEN). */
    const filled = !!mount.value.trim();
    const remembered = filled && !presetGet("roster") && !BATCH_FROZEN;
    setRosterAudience(mount, filled && !remembered ? "class" : "one", { quiet: true });
    if (remembered) markSavedRoster(mount, box);
  }
  /* A remembered class waits behind "Whole class" rather than reopening on
     it (see mountAudience). It used to say so only as "3 saved names" in
     small type inside the chip, which read as the class set being off: the
     visitor saw "One sheet" lit and no sign their list was still there. So
     the switch says it in a sentence under the choices, naming the choice
     that uses it, in the languages that have the string; elsewhere it says
     nothing extra, as before. It goes with the first edit of the list, with
     "Clear names", or once "Whole class" is chosen. */
  const AUDIENCE_SAVED_I18N = {
    en: (n) => "Your class list is saved on this device (" + (n === 1 ? "1 name" : n + " names") + "). Choose Whole class to use it."
  };
  function markSavedRoster(mount, box) {
    const fmt = AUDIENCE_SAVED_I18N[LANG];
    const row = box && box.querySelector(".pt-choice-row");
    if (!fmt || !row) return;
    const n = mount.value.split(/\r?\n/).filter((s) => s.trim()).length;
    const note = document.createElement("p");
    note.className = "pt-roster-hint pt-audience-saved";
    note.textContent = fmt(n);
    row.insertAdjacentElement("afterend", note);
    const drop = () => { note.remove(); mount.removeEventListener("input", drop); };
    mount.addEventListener("input", drop);
  }
  /* "Clear names": the roster is remembered on this device between visits
     (readRoster/writeRoster), and until now the only way to forget a class on
     a shared school computer was to know that clearing the box and printing
     once overwrote it. The button empties the box, removes the stored key and
     tells the sheet count, so what is on screen and what is stored cannot
     disagree. It shows only while there is something to clear.

     English pages only for now: the label has no translation yet, and this
     file's own rule is that a control is mounted in a language only when its
     label exists there. /printables/block-letters/ is left alone (BATCH_FROZEN,
     above) for the same reason mountAudience leaves its control alone. */
  /* The one way a class list reaches a share link: a tick under the share
     row, off on every load, that says what it does. Only where a class list
     exists (a word-list box is not one, and the word search keeps its own
     never-carry rule), and only in English until the label is translated:
     a control's label exists in every language the page ships, or the
     control is not mounted there. */
  function mountShareRosterOptIn(host) {
    const roster = primaryRoster();
    if (LANG !== "en" || BATCH_FROZEN || !host || !roster) return;
    if (rosterIsWordList(roster) || roster === el.searchRoster) return;
    const wrap = document.createElement("label");
    wrap.className = "pt-share-roster";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = false;
    box.addEventListener("change", () => { shareRosterOptIn = box.checked; });
    wrap.appendChild(box);
    wrap.appendChild(document.createTextNode(" Include the class names in the link (anyone with the link sees them)"));
    const sync = () => { wrap.hidden = rosterNames(roster).length === 0; if (wrap.hidden) { box.checked = false; shareRosterOptIn = false; } };
    roster.addEventListener("input", sync);
    host.appendChild(wrap);
    sync();
  }
  function mountRosterClear(mount, fields) {
    if (LANG !== "en" || BATCH_FROZEN || !mount || !fields) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pt-roster-clear";
    btn.textContent = "Clear names";
    btn.setAttribute("aria-label", "Clear the saved class list from this device");
    const sync = () => { btn.hidden = !mount.value.trim(); };
    mount.addEventListener("input", sync);
    btn.addEventListener("click", () => {
      mount.value = "";
      writeRoster("");
      /* The class also sits in "Your recent sheets": each entry is a link
         that carries roster=Emma|Noah|Ava. Clearing the box and leaving
         those would forget the list in one place and keep it in another. */
      if (PP && PP.scrubRecent) PP.scrubRecent(["roster"]);
      renderRecent();
      mount.dispatchEvent(new Event("input", { bubbles: true }));
      setRosterAudience(mount, "one", { quiet: true });
      sync();
      mount.focus();
    });
    fields.appendChild(btn);
    sync();
  }
  function mountAudiences() {
    [el.nameRoster, el.genRoster, el.designRoster, el.puzzleRoster, el.searchRoster, el.cwRoster, el.scRoster, el.spRoster]
      .forEach(mountAudience);
    /* The sheet count is bound to the roster's input event, and a list that
       arrives filled (?roster= or remembered) never fires one, so a shared
       class link opened with no "3 sheets · 3 pages" line under the button
       -- on main before this change too. Counted once here, after the fill. */
    updateSheetCost();
  }

  /* The sheet's own "More" section: a title and a name-and-date line, the
     same two controls on every sheet (owner decision 2026-09-25).

     They existed on four tools (the coloring and dot-to-dot designers and the
     name puzzle as switches, the three word puzzles as a title field and an
     always-on line), and nowhere else: a teacher could not title a tracing
     sheet or put a name line on an A-Z coloring sheet. One section now, built
     here so a page does not author it, in two scopes -- "letters" (the
     single-letter print, the A-Z sheet, book and grid, the practice sheet)
     and "word" (the one typed-word tool a page has).

     The defaults are what each sheet already printed, so nothing changes
     until someone asks: the tracing sheets and the word puzzles print the
     name line (the 2026-09-16 decision, now with an off switch), the
     letters, designers and banner do not. An empty title keeps the sheet's
     own title, and a sheet that printed none still prints none.

     Where a page authored its own title field (the designers, the puzzles),
     that field is moved into the section rather than duplicated, and the
     coloring maker's hand-written section is adopted as it is.

     The strings and the DOM builders live in printPrefs.js, so the monogram
     and cross-stitch engines mount the identical section. de/it/pl are the
     site's own coloring-page wording; fr/es/pt/id were translated and
     checked against native worksheet and software sites (2026-09-25). */
  // The strings and the builders are printPrefs.js's (all three engines
  // share them). null on a page whose language has no row: no section there.
  const ML = PP && PP.moreLabels ? PP.moreLabels() : null;
  const NAME_TOKEN = "{name}";
  const moreRefs = {};   // scope -> { title: <input>|null, check: <input>|null }

  function moreTitle(scope) {
    const r = moreRefs[scope];
    return r && r.title ? composed(r.title.value).trim().slice(0, 60) : "";
  }
  // No section on the page means the sheet's own default, never "off".
  function moreFooterOn(scope, dflt) {
    const r = moreRefs[scope];
    return r && r.check ? r.check.checked : dflt;
  }
  /* One cut piece or banner flag holds one character, uppercased. The test
     was /[a-z]/i, which left every accented letter lowercase: "Sofía" cut as
     SOFíA, "Jürgen" as JüRGEN, and ñ stayed ñ. Any letter whose uppercase is
     still one character is uppercased now; ß (-> SS) keeps its own form,
     because two letters in one piece would break the puzzle. */
  function pieceChar(ch) {
    const up = String(ch).toLocaleUpperCase(CASE_LOCALE);
    return [...up].length === [...String(ch)].length ? up : ch;
  }
  // {name} becomes this sheet's name; on a sheet with no name it is dropped.
  function withName(text, name) {
    if (!text || text.indexOf(NAME_TOKEN) === -1) return text;
    return text.split(NAME_TOKEN).join(name || "").replace(/\s{2,}/g, " ").trim();
  }
  function printTitleEl(text, tag) {
    const h = document.createElement(tag || "h2");
    h.className = "bubble-print-title";
    h.textContent = text;
    return h;
  }
  /* One title per sheet of a multi-sheet job. printWrap() puts a job title
     inside the unit only when the job is one page; a class set's title was
     screen chrome the PDF never carried. With a typed title each child's
     sheet gets its own, at the top of its page -- or of its cell when
     several share a page. */
  function stampSheetTitles(container, texts) {
    let k = 0;
    $$(".pt-sheet-page", container).forEach((page) => {
      const cells = $$(".pt-nup-cell", page);
      if (cells.length) {
        cells.forEach((c) => { const t = texts[k++]; if (t) c.insertBefore(printTitleEl(t, "h3"), c.firstChild); });
      } else {
        const t = texts[k++];
        if (t) page.insertBefore(printTitleEl(t), page.firstChild);
      }
    });
  }

  function moreDetails() { return PP.moreDetails(ML); }
  function moreTitleField(scope, placeholder, withHint) { return PP.moreTitleField(ML, scope, placeholder, withHint); }
  function moreCheckField(scope, checked) { return PP.moreCheckField(ML, scope, checked); }

  function lettersDefaultTitle() { return cap(NOUN) + " " + T.alphabetWord; }
  function wordDefaultTitle() {
    if (el.nameInput || el.namePrint) return joinWords([nameValue(), "·", cap(NOUN)]);
    if (el.genInput) return genHeading(levelSpec(genLevel()).label);
    return "";
  }

  function mountMore() {
    if (!ML) return;
    /* Letters: under the print-size control, above the A-Z actions, which is
       where every letter page now has one (buildSpokeBatch covers the hubs
       and spokes that had no batch button of their own). */
    // A hub may declare the bare mount without the .pt-size-field wrapper
    // (letter-tracing and its four mirrors), so the mount itself is the anchor.
    const sizeField = el.sizeControl && (el.sizeControl.closest(".pt-size-field") || el.sizeControl);
    if (sizeField && !moreRefs.letters) {
      const d = moreDetails();
      const t = moreTitleField("letters", lettersDefaultTitle(), false);
      const c = moreCheckField("letters", false);
      d.appendChild(t.field);
      d.appendChild(c.field);
      sizeField.insertAdjacentElement("afterend", d);
      moreRefs.letters = { title: t.input, check: c.input };
    }

    /* Word: one tool per page. A tool that authored a title field keeps it,
       moved into the section. */
    if (moreRefs.word) return;
    const authored = firstEl([el.designHeading, el.puzzleHeading, el.searchHeading, el.cwHeading, el.scHeading, el.spHeading]);
    const ownCheck = el.designHeading ? el.designFooter : (el.puzzleHeading ? el.puzzleFooter : null);
    const hasRoster = !!primaryRoster() && !fixedWordSet();
    if (authored) {
      const existing = authored.closest("details.pt-more-field");
      if (existing) { moreRefs.word = { title: authored, check: ownCheck }; return; }
      const titleField = authored.closest(".pt-field") || authored.parentElement;
      const d = moreDetails();
      titleField.insertAdjacentElement("beforebegin", d);
      d.appendChild(titleField);
      // The standard label, so every tool names the field the same way.
      const lab = titleField.querySelector("label[for='" + authored.id + "']");
      if (lab) {
        lab.textContent = ML.title + " ";
        const opt = document.createElement("span");
        opt.className = "pt-field-opt";
        opt.textContent = ML.optional;
        lab.appendChild(opt);
      }
      if (hasRoster && !titleField.querySelector(".pt-field-hint")) {
        const hint = document.createElement("p");
        hint.className = "pt-field-hint";
        hint.textContent = ML.nameHint;
        titleField.appendChild(hint);
      }
      let check = ownCheck;
      if (check) {
        const cf = check.closest(".pt-field") || check.parentElement;
        d.appendChild(cf);
      } else {
        // The word puzzles always printed the line; now it is a switch, on.
        const c = moreCheckField("word", true);
        d.appendChild(c.field);
        check = c.input;
      }
      moreRefs.word = { title: authored, check: check };
      return;
    }
    const input = firstEl([el.nameInput, el.genInput, el.bannerInput]);
    const preview = firstEl([el.namePreview, el.genPreview, el.bannerPreview]);
    if (!input && !el.namePrint) return;
    const d = moreDetails();
    const t = moreTitleField("word", wordDefaultTitle(), hasRoster);
    const c = moreCheckField("word", !el.bannerInput);
    d.appendChild(t.field);
    d.appendChild(c.field);
    const controls = input && input.closest(".pt-studio-controls");
    if (controls) controls.appendChild(d);
    else if (preview) preview.insertAdjacentElement("beforebegin", d);
    else return;
    moreRefs.word = { title: t.input, check: c.input };
    // The placeholder is the title the sheet will get, so it follows the word.
    const follow = () => { t.input.placeholder = wordDefaultTitle(); };
    [el.nameInput, el.genInput].forEach((i) => { if (i) i.addEventListener("input", follow); });
  }
  /* Surfaces whose preview draws the title or the line repaint with them. */
  function wireMoreRepaint() {
    const r = moreRefs.word;
    if (!r) return;
    const repaint = () => {
      [typeof renderSearchPreview === "function" && el.searchPreview ? renderSearchPreview : null,
       typeof renderCwPreview === "function" && el.cwPreview ? renderCwPreview : null,
       typeof renderScPreview === "function" && el.scPreview ? renderScPreview : null,
       typeof renderSpPreview === "function" && el.spPreview ? renderSpPreview : null,
       typeof renderGenPreview === "function" && el.genPreview ? renderGenPreview : null
      ].forEach((fn) => { if (fn) { try { fn(); } catch (err) { /* surface absent */ } } });
    };
    if (r.check && !el.designHeading && !el.puzzleHeading) r.check.addEventListener("change", repaint);
  }

  /* Mount a class roster on a page that wants one but does not author the
     markup (CFG.roster === true). Seven English tools ship a roster and none
     of their locale siblings did, while T.classSet and T.classSetPngHint have
     shipped translated in all eight languages the whole time: a mount gap, not
     a translation gap. Every string here is one of those, so nothing is
     authored or translated at the call site, and the sample names in the
     placeholder are the same Emma/Noah/Ava the English and German pages
     already use. A page that authors its own roster is left alone. */
  function mountRoster(kind) {
    const input = $("#pt-" + kind + "-input");
    if (!input || $("#pt-" + kind + "-roster")) return null;
    const field = document.createElement("details");
    field.className = "pt-roster-field";
    const summary = document.createElement("summary");
    summary.textContent = T.classSet;
    field.appendChild(summary);
    const ta = document.createElement("textarea");
    ta.id = "pt-" + kind + "-roster";
    ta.className = "main-input";
    ta.rows = 5;
    ta.placeholder = "Emma\nNoah\nAva";
    ta.setAttribute("aria-label", T.classSet);
    field.appendChild(ta);
    const hint = document.createElement("p");
    hint.className = "pt-roster-hint";
    hint.textContent = T.classSetPngHint;
    field.appendChild(hint);
    const host = input.closest(".pt-field, .pt-name-field, .bubble-field") || input.parentElement;
    host.insertAdjacentElement("afterend", field);
    return ta;
  }

  /* Append a level to the sample names already in a roster placeholder, so the
     syntax is visible without a sentence. Idempotent, and it leaves the first
     sample bare so both forms are shown: a line with a level and a line
     without. Lines that are not plain sample names (the leading "one name per
     line" instruction, which every locale writes its own way) are recognised
     by already containing a space, and left alone. */
  function annotateRosterPlaceholder(mount, rungs) {
    if (!mount || !mount.placeholder || /\s\d+$/m.test(mount.placeholder)) return;
    const top = rungs || TRACE_LEVELS.length;
    const mid = Math.max(2, Math.min(top, 2));
    const high = Math.max(mid + 1, Math.min(top, 5));
    let sample = 0;
    mount.placeholder = mount.placeholder.split("\n").map((line) => {
      const t = line.trim();
      if (!t || /\s/.test(t)) return line;
      sample++;
      if (sample === 2) return line + " " + mid;
      if (sample === 3) return line + " " + high;
      return line;
    }).join("\n");
  }

  // Word-list preset buttons (page-authored, crawlable): a .pt-roster-preset
  // carries its whole list in data-words ("word|word|…") and one click fills
  // the roster textarea with it — the "print the whole Dolch list in one job"
  // path. Wired against whichever roster mount the page ships.
  function wireRosterPresets(mount, onFill) {
    if (!mount) return;
    $$(".pt-roster-preset").forEach((b) => {
      b.addEventListener("click", () => {
        const words = String(b.dataset.words || "").split("|").map((s) => s.trim()).filter(Boolean);
        if (!words.length) return;
        mount.value = words.join("\n");
        const field = mount.closest("details");
        if (field) field.open = true;
        if (onFill) onFill();
      });
    });
  }

  /* Ready word lists on the four word tools (word search, scramble, crossword,
     spelling). Page-authored like the roster presets above, so the lists are
     in the HTML a crawler reads and a page without the markup (every locale
     mirror) mounts nothing. A chip REPLACES the box and then fires the box's
     own input event, so the tool updates, remembers and counts exactly as it
     does for typed words; no second update path. The chip stays lit until
     the box is edited by hand. Each page's lists are chunked to that tool's
     own cap in its markup, so a chip never fills past what the tool reads. */
  function wireWordListPresets() {
    $$(".pt-wordlist-presets[data-list-for]").forEach((wrap) => {
      const box = document.getElementById(wrap.dataset.listFor);
      if (!box) return;
      const chips = $$(".pt-gen-wordset", wrap);
      let filling = false;
      const light = (on) => chips.forEach((c) => {
        const lit = c === on;
        c.classList.toggle("is-active", lit);
        c.setAttribute("aria-pressed", lit ? "true" : "false");
      });
      chips.forEach((b) => b.addEventListener("click", () => {
        const words = String(b.dataset.words || "").split("|").map((s) => s.trim()).filter(Boolean);
        if (!words.length) return;
        box.value = words.join("\n");
        filling = true;
        box.dispatchEvent(new Event("input", { bubbles: true }));
        filling = false;
        light(b);
      }));
      box.addEventListener("input", () => { if (!filling) light(null); });
    });
  }

  // The full worksheet as a DOM node — the SINGLE primitive behind both the
  // live paper preview and the printed sheet, so what you see is what prints.
  // `wordOverride` lets the class-set print path build one sheet per roster
  // name without touching the input field; `levelOverride` lets the ladder
  // pack build one sheet per difficulty level the same way.
  function genSheetNode(wordOverride, levelOverride) {
    if (wordOverride == null && genWordSet) return genSetSheetNode(levelOverride != null ? levelOverride : genLevel());
    const word = wordOverride != null ? applyCase(String(wordOverride).slice(0, GEN_MAX_CHARS)) : genValue();
    const level = levelOverride != null ? levelOverride : genLevel();
    const sheet = document.createElement("div");
    sheet.className = "pt-gen-sheet";
    // A solid model row on top so the target is always visible (unless the
    // chosen level already IS the solid model, or the user turned it off).
    /* Whether this sheet reserves the left-handed model column at all. Decided
       once, here, because the answer is a property of the sheet rather than of
       a row: only the trace rows carry a model, they are all at `level`, and
       at level 7 they are blank — so a level-7 sheet would otherwise give up
       14% of every line's writing width to a column that never shows
       anything. */
    const lefty = leftHanded && RENDER !== "glyph" && !levelSpec(level).blank;
    if (genModelOn() && level !== 1) sheet.appendChild(genRow(word, 1, "model", lefty));
    const traceCount = genRowCount();
    for (let i = 0; i < traceCount; i++) sheet.appendChild(genRow(word, level, "trace", lefty));
    // Finish on blank ruled lines for independent writing (skip if already blank).
    const blanks = level === TRACE_LEVELS.length ? 0 : 2;
    for (let i = 0; i < blanks; i++) sheet.appendChild(genRow(word, TRACE_LEVELS.length, "blank", lefty));
    if (moreFooterOn("word", true)) sheet.appendChild(nameDateRow());
    return sheet;
  }

  /* `kind` is what the row is FOR, which the level alone does not say: the
     same level 1 builds the model row on top and every trace row when level 1
     is what the visitor picked, and TRACE_LEVELS.length builds both the
     closing blank lines and the trace rows at level 7. nameRow() has always
     taken it; genRow() did not, which is the reason the left-handed model
     below could not be attached here. */
  function genRow(word, level, kind, lefty) {
    const row = document.createElement("div");
    row.className = "pt-gen-row";
    row.appendChild(traceWordSVG(word, level, { guides: true, overlay: strokeOverlayOn() }));
    /* A left-hander writing left to right covers what they have just written,
       so the model at the START of the line is under their hand by the time
       they need it. The second copy at the right-hand end is the whole point
       of the setting, and until now genRow() never read the flag — the
       checkbox mounted on this tool, re-rendered the preview and changed
       nothing, which is the "control with no consequence" this engine's own
       comments call a defect (R-019, R-014). nameRow() has carried it since
       the setting shipped and style.css has always carried the .pt-gen-row
       rule for it; only this line was missing.

       Trace rows only, and never a blank one: a row whose whole job is
       writing from memory must not be handed a model. Every OTHER row still
       reserves the column, empty, so all seven lines end at the same x. */
    if (lefty) {
      const show = kind === "trace";
      row.classList.add("has-lefty");
      row.appendChild(leftyModel(show ? traceWordSVG(word, 1, { guides: false, track: false }) : null));
    }
    return row;
  }

  /* One print job, one row geometry.

     A sheet's row count is not constant across a job: genSheetNode drops the
     model row at level 1 (the trace rows ARE the model) and the two closing
     blank lines at level 7 (the trace rows are already blank), and a roster
     carrying per-child levels does the same sheet by sheet. Now that the rows
     share the page rather than overflowing it, a sheet with FEWER rows gives
     each of them more height -- so one ladder pack would print the same word
     at three sizes, which is the one thing a graded ladder must not do: only
     the guide is meant to change between sheets. Measured on the 7-level PDF
     before the page-fit change, from the other direction: levels 1 and 7 came
     out at band 218px and levels 2-6 at 187px.

     Padding every sheet up to the job's own maximum with blank ruled lines
     makes the geometry identical, and the rows it adds are practice space on
     a sheet that had room for them.

     The maximum is read back off the built DOM rather than re-derived from the
     level rules. A second copy of that arithmetic is one that drifts from
     genSheetNode(), which is the failure this file documents against its own
     generators more than any other. */
  function padSheetRows(root, words) {
    const sheets = $$(".pt-gen-sheet", root);
    if (sheets.length < 2) return;
    const counts = sheets.map((s) => $$(".pt-gen-row", s).length);
    const max = Math.max.apply(null, counts);
    sheets.forEach((s, i) => {
      // insertBefore(node, null) appends, so a sheet with no footer still works.
      const footer = $(".pt-sheet-footer", s);
      /* The padding row takes its own sheet's left-handed state, not the
         job's: `lefty` is already per-sheet (level 7 turns it off), and a row
         that disagreed with its neighbours would end at a different x. */
      const lefty = !!$(".pt-gen-row.has-lefty", s);
      const word = words && words[i] != null ? String(words[i]) : "";
      for (let k = counts[i]; k < max; k++) {
        s.insertBefore(genRow(word, TRACE_LEVELS.length, "blank", lefty), footer);
      }
    });
  }

  // A small inline sample of a level's look, injected into each level button
  // so the ladder shows — not just tells — dotted vs dashed vs faded.
  function levelSampleSVG(level) {
    if (levelSpec(level).blank) {
      const svg = document.createElementNS(SVGNS, "svg");
      svg.setAttribute("viewBox", "0 0 120 60");
      svg.setAttribute("class", "pt-level-sample");
      svg.setAttribute("aria-hidden", "true");
      addGuide(svg, 120, 42, false);
      return svg;
    }
    const svg = traceWordSVG("Aa", level, { guides: false, track: false });
    svg.setAttribute("class", "pt-trace-svg pt-level-sample");
    svg.setAttribute("aria-hidden", "true");
    return svg;
  }

  function updateGenUI() {
    const level = genLevel();
    const spec = levelSpec(level);
    if (el.genLevel) el.genLevel.textContent = T.level + " " + level + " · " + spec.label;
    if (el.genHint) el.genHint.textContent = spec.hint;
    // Level ladder buttons.
    $$(".pt-level", el.genLevels || document).forEach((b) => {
      const on = parseInt(b.dataset.level, 10) === level;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
    // Age presets are shortcuts; light up the one that matches the level.
    if (el.genPresets) {
      $$(".pt-gen-preset", el.genPresets).forEach((b) => {
        const on = parseInt(b.dataset.level, 10) === level;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    if (el.genWordSets) {
      $$(".pt-gen-wordset", el.genWordSets).forEach((b) => {
        const on = !!genWordSet && b.dataset.set === genWordSet.key;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    if (el.genPreviewMeta && genWordSet) {
      const n = genWordSet.words.length;
      const parts = [n + " " + plural(n, T.traceCount)];
      if (n <= GEN_SET_PRACTICE_MAX && level !== TRACE_LEVELS.length) parts.push(n + " " + plural(n, T.blankCount));
      el.genPreviewMeta.textContent = parts.join(" \u00b7 ") + " \u00b7 " + (PP && PP.paperLabel ? PP.paperLabel() : T.usLetter);
    } else if (el.genPreviewMeta) {
      const parts = [];
      if (genModelOn() && level !== 1) parts.push("1 " + plural(1, T.modelCount));
      parts.push(genRowCount() + " " + plural(genRowCount(), T.traceCount));
      if (level !== TRACE_LEVELS.length) parts.push("2 " + plural(2, T.blankCount));
      const rosterN = rosterNames(el.genRoster).length;
      if (rosterN >= 2) parts.push(rosterN + " " + T.sheets);
      el.genPreviewMeta.textContent = parts.join(" \u00b7 ") + " \u00b7 " + (PP && PP.paperLabel ? PP.paperLabel() : T.usLetter);
    }
    if (SCRIPT_OPTIONS) {
      const active = SCRIPT_OPTIONS.find((o) => o.key === genScriptKey) || SCRIPT_OPTIONS[0];
      const hintEl = $("#pt-gen-script-hint");
      if (hintEl) hintEl.textContent = active.hint || "";
    }
  }

  function renderGenPreview() {
    updateGenUI();
    if (!el.genPreview) return;
    el.genPreview.innerHTML = "";
    el.genPreview.appendChild(genSheetNode());
    // A physical ruling is sized from the card it is in; a no-op otherwise.
    layoutPracticeRows(el.genPreview);
  }

  function buildGeneratorSheet() {
    const spec = levelSpec(genLevel());
    const entries = rosterEntries(el.genRoster);
    if (entries.length >= 2) {
      const set = document.createElement("div");
      set.className = "pt-class-set";
      appendSheetPages(set, entries, (e) => genSheetNode(e.name, e.level));
      padSheetRows(set, entries.map((e) => e.name));
      const own = moreTitle("word");
      if (own) {
        stampSheetTitles(set, entries.map((e) => withName(own, e.name)));
        printWrap("", set, "generator_sheet");
        return;
      }
      // A mixed set has no one level to name, so the title says how many
      // sheets rather than asserting a level that is only true of some.
      const mixed = entries.some((e) => e.level != null && e.level !== genLevel());
      printWrap(joinWords([entries.length + " " + T.sheets, "\u00b7", mixed ? "" : spec.label, "\u00b7", siteCredit()]), set, "generator_sheet");
      return;
    }
    printWrap(withName(moreTitle("word"), genTitleWord()) || genHeading(spec.label), sheetPageNode(genSheetNode()), "generator_sheet");
  }

  // The whole difficulty ladder as one print job — one sheet per level,
  // easiest to hardest, same word. The graded progression is the thing the
  // level engine can batch that a static-PDF sheet never can.
  function buildGeneratorLadder() {
    // With a word set shown, each level is the whole set on one sheet.
    const word = genWordSet ? genWordSet.title : genValue();
    const set = document.createElement("div");
    set.className = "pt-class-set";
    appendSheetPages(set, TRACE_LEVELS, (spec, i) => genSheetNode(genWordSet ? null : word, i + 1));
    padSheetRows(set, TRACE_LEVELS.map(() => word));
    const own = withName(moreTitle("word"), word);
    if (own) stampSheetTitles(set, TRACE_LEVELS.map((spec) => own + " \u00b7 " + spec.label));
    printWrap(own ? "" : joinWords([word, "\u00b7", TRACE_LEVELS.length + " " + T.sheets, "\u00b7", siteCredit()]), set, "generator_ladder");
  }

  // Word at a level -> wide PNG (mirrors the SVG spec on Canvas).
  function genWordPNG(word, level) {
    const spec = levelSpec(level);
    const rulingOnly = genRulingOnly(false);
    withFont(() => {
      /* `height` is the ruled strip; the canvas adds PNG_CREDIT_BAND below
         it. drawCredit() puts the QR in the bottom-right corner, and on a
         460px strip that corner IS the end of the ruling, so the white chip
         erased the last line and the last vertical. The other full-width
         exports already sign a band under the sheet the same way. */
      const width = 1600, height = 460, pad = 96;
      const canvasH = height + PNG_CREDIT_BAND;
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = canvasH;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, canvasH);

      let fontSize = 300;
      ctx.font = FONT_WEIGHT + " " + fontSize + "px " + FONT;
      const measured = ctx.measureText(word).width;
      if (measured > width - pad * 2) {
        fontSize = Math.max(60, Math.floor(fontSize * (width - pad * 2) / measured));
      }
      const base = Math.round(height * 0.72);
      // Ruled guides.
      const drawGuide = (y, dashed, faint) => {
        const light = dashed || faint;
        ctx.beginPath();
        ctx.setLineDash(dashed ? [6, 8] : []);
        ctx.lineWidth = light ? 1.5 : 2;
        ctx.strokeStyle = highContrastOn() ? CONTRAST_INK : (light ? GUIDE_MID : GUIDE);
        ctx.moveTo(pad * 0.5, y); ctx.lineTo(width - pad * 0.5, y); ctx.stroke();
      };
      // Same RULINGS table as the SVG sheet, so a French PNG and a French
      // printout cannot disagree about what a French exercise book looks like.
      const gBand = Math.round(fontSize * 0.74);
      const gr = ruling();
      const gy = (at) => Math.round(base - at * gBand);
      if (gr.band) {
        ctx.save();
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = GUIDE_MID;
        ctx.fillRect(pad * 0.5, gy(gr.band.to), width - pad, gy(gr.band.from) - gy(gr.band.to));
        ctx.restore();
      }
      if (gr.verticals) {
        const step = gr.verticals * gBand;
        ctx.save();
        ctx.setLineDash([]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = highContrastOn() ? CONTRAST_INK : GUIDE_MID;
        for (let x = pad * 0.5 + step; x < width - pad * 0.5; x += step) {
          ctx.beginPath();
          ctx.moveTo(x, gy(1));
          ctx.lineTo(x, gy(gr.extra ? -gr.extra : 0));
          ctx.stroke();
        }
        ctx.restore();
      }
      /* The house three-line rule reads its two upper lines from the FACE
         (R-002), through the same traceGuides() the SVG row uses, so the
         downloaded PNG and the preview cannot rule their lines differently.
         The 0.52/0.74 ratios that used to sit here were approximations of
         exactly those two numbers, and close ones for Quicksand (0.538 and
         0.742 measured) -- the export's guides were nearer the truth than the
         preview's fixed 104/50, so the two paths disagreed and the one nobody
         was looking at was the better of them. */
      rulingGuides(base, gBand, fontSize).forEach((g) => drawGuide(g.y, g.dashed, g.faint));

      let routedPng = null;
      /* The row is left-aligned here for the same reason it is on the sheet:
         the rules span the canvas and a centred short word strands practice
         space on both sides of itself. traceRoutePaths and the stroke overlay
         both place the word from the total width they are handed, so the
         three agree by being given ONE box — a virtual width whose centre
         puts the word's left edge a pad past the rules' left end. */
      const wordBoxW = (function () {
        ctx.font = FONT_WEIGHT + " " + fontSize + "px " + FONT;
        return Math.min(width, 2 * (pad * 1.5) + ctx.measureText(word).width);
      })();
      if (!spec.blank) {
        ctx.font = FONT_WEIGHT + " " + fontSize + "px " + FONT;
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        ctx.lineJoin = "round";
        const scale = fontSize / TRACE_FONT_SIZE;
        ctx.globalAlpha = spec.opacity == null ? 1 : spec.opacity;
        if (spec.fill && spec.fill !== "none") {
          ctx.fillStyle = spec.fill;
          ctx.fillText(word, wordBoxW / 2, base);
        }
        if (spec.stroke && spec.stroke !== "none") {
          /* The export draws whatever the preview drew. traceRoutePaths works
             in the coordinates it is handed, so the same call that produced
             the SVG row produces canvas-space paths here; Path2D strokes them
             without this file owning a second path parser. Falling back to
             strokeText keeps the old contour rendering for a word the route
             cannot cover, exactly as the preview does. */
          /* A joined script traces its own centreline here too, as the sheet
             row does. The print route under a cursive word put separate
             print letters in the PNG while the preview and the PDF were
             joined. When the centreline cannot run, the contour below is the
             fallback, never the print route. */
          routedPng = (spec.fill === "none" && spec.routeSw && typeof Path2D !== "undefined")
            ? (joinedScriptOn() ? scaledCentrelinePaths(word, scale, base, wordBoxW)
                                : traceRoutePaths(word, fontSize, 0, base, wordBoxW))
            : null;
          ctx.strokeStyle = spec.stroke;
          ctx.lineCap = spec.cap || "round";
          const dashOf = (str) => (str || "").split(/\s+/).filter(Boolean)
            .map((n) => Math.max(0.01, parseFloat(n) * scale));
          if (routedPng) {
            ctx.lineWidth = Math.max(1, spec.routeSw * scale);
            const rd = dashOf(spec.routeDash);
            // Same survivors as the preview row, in canvas units.
            const dots = routeDotDashes(routedPng, spec.routeDash, spec.routeSw, scale);
            const joinedMarks = joinedScriptOn();
            routedPng.forEach((d, k) => {
              if (dots && !dots[k]) return;
              // A centreline mark (the dot of an i) prints as one round dot,
              // as it does on the sheet row; a dash pattern can miss it.
              if (joinedMarks && markPath(d, spec.routeSw * scale)) {
                const cap = ctx.lineCap;
                ctx.setLineDash([]);
                ctx.lineCap = "round";
                ctx.stroke(new Path2D(d));
                ctx.lineCap = cap;
                return;
              }
              ctx.setLineDash(dots ? dots[k].dash : (rd.length ? rd : []));
              ctx.lineDashOffset = dots ? dots[k].offset : 0;
              ctx.stroke(new Path2D(d));
            });
            ctx.lineDashOffset = 0;
            // Same leftovers as the preview row: only the unrouted glyphs
            // fall back to the contour, at their own centres.
            if (routedPng.contour && routedPng.contour.length) {
              ctx.lineWidth = Math.max(1, spec.sw * scale);
              const cdash = dashOf(spec.dash);
              ctx.setLineDash(cdash.length ? cdash : []);
              routedPng.contour.forEach((c) => ctx.strokeText(c.ch, c.cx, base));
            }
          } else {
            ctx.lineWidth = Math.max(1, spec.sw * scale);
            const dash = dashOf(spec.dash);
            ctx.setLineDash(dash.length ? dash : []);
            ctx.strokeText(word, wordBoxW / 2, base);
          }
          ctx.setLineDash([]);
        }
        ctx.globalAlpha = 1;
      }
      /* Every other PNG this engine exports carries the credit block, and a
         printed worksheet with no route back to the site is the case the
         QR exists for. This path never called it. */
      drawCredit(ctx, width, canvasH);
      const fileWord = rulingOnly ? slugify(spec.label) : slugify(word);
      const save = () => downloadCanvas(canvas,
        (PNG_PREFIX || "handwriting") + "-" + (fileWord || "word") + "-L" + level + ".png",
        "generator_word");
      /* The overlay was on the screen and on the printed sheet and absent
         from the PNG — the one artifact that leaves the site. wordPNG was
         given it when the export was added; this export, on the page whose
         whole subject is stroke order, was missed. Same geometry the canvas
         above just drew: alphabetic baseline at `base`, no tracking. */
      if (!spec.blank && strokeOverlayOn()) {
        strokeOverlayImage(word, width, height, fontSize, 0, base, "alphabetic",
                           { routeDrawn: !!routedPng }, wordBoxW)
          .then((img) => { if (img) ctx.drawImage(img, 0, 0, width, height); save(); })
          .catch(save);
      } else {
        save();
      }
    });
  }

  /* A visible "used / max" budget on a capped text field, in the field's own
     label, the way the coloring word field already shows one. maxlength
     alone stops the typing and cuts a paste without a word, so a heading
     printed as "...Grade 202" and the pangram as "...lazy do" with nothing on
     screen saying a limit existed. Counts code points, as the engine's
     slices do, and is purely additive: no field's value or cap changes. */
  function attachCharCount(input, max) {
    if (!input || !input.id || input.tagName !== "INPUT") return;
    const label = document.querySelector('label[for="' + input.id + '"]');
    if (!label || label.querySelector(".pt-field-count")) return;
    const count = document.createElement("span");
    count.className = "pt-field-count";
    count.setAttribute("aria-live", "polite");
    label.appendChild(document.createTextNode(" "));
    label.appendChild(count);
    const sync = () => {
      const used = [...input.value].length;
      count.textContent = used + " / " + max;
      count.classList.toggle("is-full", used >= max);
    };
    input.addEventListener("input", sync);
    sync();
  }

  function initGenerator() {
    if (!el.genInput && !el.genSlider && !el.genLevels) return;
    /* A free-text field only: sight-word-tracing mounts a <select> under this
       id, and letter-tracing (CFG.genLetters) reduces input to letters with
       its own budget. */
    if (el.genInput && el.genInput.tagName === "INPUT" && CFG.genLetters !== true) {
      el.genInput.setAttribute("maxlength", String(GEN_MAX_CHARS));
      attachCharCount(el.genInput, GEN_MAX_CHARS);
    }
    if (el.genInput) {
      let timer = null;
      el.genInput.addEventListener("input", () => {
        if (timer) clearTimeout(timer);
        // Typing a word is choosing the typed word over a ready set.
        if (genWordSet) { setGenWordSet(null); return; }
        timer = setTimeout(renderGenPreview, 120);
      });
    }
    if (el.genSlider) el.genSlider.addEventListener("input", () => setGenLevel(parseInt(el.genSlider.value, 10)));
    if (el.genCase) el.genCase.addEventListener("change", renderGenPreview);
    if (el.genRows) el.genRows.addEventListener("change", renderGenPreview);
    if (el.genModel) el.genModel.addEventListener("change", renderGenPreview);
    if (el.genScript && SCRIPT_OPTIONS) {
      $$(".pt-gen-script-opt", el.genScript).forEach((b) => {
        b.addEventListener("click", () => setGenScript(b.dataset.script));
      });
      setGenScript(genScriptKey);
    }
    // Level ladder — buttons authored in HTML (crawlable); wire + add samples.
    if (el.genLevels) {
      $$(".pt-level", el.genLevels).forEach((b) => {
        const lvl = parseInt(b.dataset.level, 10);
        const slot = b.querySelector(".pt-level-sample-slot");
        if (slot) slot.appendChild(levelSampleSVG(lvl));
        b.addEventListener("click", () => setGenLevel(lvl));
      });
    }
    if (el.genPresets) {
      $$(".pt-gen-preset", el.genPresets).forEach((b) => {
        b.addEventListener("click", () => setGenLevel(parseInt(b.dataset.level, 10)));
      });
    }
    if (el.genRoster) {
      /* Teach the per-line level by example rather than by sentence. The
         placeholder already lists sample names in the page's own language;
         appending a level to two of them shows the syntax with no word that
         needs translating, and it stays in step with whatever each of the
         eight locales wrote.

         Only a roster whose page shows a ladder gets it. That set grew on
         2026-09-22: the word search and word scramble each ship an
         easy/medium/hard picker, so their rosters cross with it and are
         annotated at their own three rungs. The puzzle, design and name
         rosters still have no ladder of any kind -- name-puzzle-maker,
         coloring-page-maker, dot-to-dot-name, name-tracing -- and must not
         imply one; nor does the crossword, whose build takes no level. The
         test is whether the page has a ladder, never how the roster is
         spelled. */
      annotateRosterPlaceholder(el.genRoster);
      let rosterTimer = null;
      el.genRoster.addEventListener("input", () => {
        if (rosterTimer) clearTimeout(rosterTimer);
        rosterTimer = setTimeout(updateGenUI, 150);
      });
      wireRosterPresets(el.genRoster, updateGenUI);
    }
    if (el.genPrint) el.genPrint.addEventListener("click", buildGeneratorSheet);
    if (el.genLadder) el.genLadder.addEventListener("click", buildGeneratorLadder);
    /* The PNG strip draws one word; a word set is a whole sheet, so it is
       rasterised from the DOM that prints, as the puzzle sheets are. */
    if (el.genPng) el.genPng.addEventListener("click", () => {
      if (genWordSet) { pngMode = true; buildGeneratorSheet(); return; }
      genWordPNG(genValue(), genLevel());
    });
    if (el.genWordSets) {
      $$(".pt-gen-wordset", el.genWordSets).forEach((b) => {
        b.addEventListener("click", () => setGenWordSet(genWordSet && genWordSet.key === b.dataset.set ? null : b));
      });
    }
    /* A ready pick selects its word set (so the builder below shows what was
       saved) and writes that sheet in one click. */
    if (el.genPicks && el.genWordSets) {
      $$(".pt-gen-pick", el.genPicks).forEach((b) => {
        b.addEventListener("click", () => {
          const set = $$(".pt-gen-wordset", el.genWordSets).find((w) => w.dataset.set === b.dataset.set);
          if (!set) return;
          if (!genWordSet || genWordSet.key !== set.dataset.set) setGenWordSet(set);
          buildGeneratorSheet();
        });
      });
    }
    if (el.genSlider) genLevelState = clampLevel(parseInt(el.genSlider.value, 10));
    renderGenPreview();
    /* A physical ruling is sized from the card's width, so a narrower window is
       a different card. The name preview re-composes on resize for the same
       reason; this is its generator twin, and does nothing for a proportional
       ruling, whose letterbox already follows the card. */
    if (el.genPreview && physicalBandMm()) {
      let resizeTimer = null;
      window.addEventListener("resize", () => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => layoutPracticeRows(el.genPreview), 160);
      });
    }
  }

  /* ---------------------------------------------------------------
     Section: coloring-sheet designer
     Type a word/name -> a decorated, colorable, print-ready sheet with
     an optional heading, a signature/date footer, a decorative symbol
     border, and a multi-color interior fill (dots / stripes / hearts /
     stars) so a child colors many small regions (fine-motor practice).
     Everything is one self-contained SVG (native, client-side) so the
     preview, the print sheet, and the PNG stay in sync. Gated on
     #pt-design-input + #pt-design-preview so other pages are untouched.
     --------------------------------------------------------------- */

  const DESIGN = CFG.designer || {};
  const DESIGN_DEMO = DESIGN.demo || CFG.nameDemo || "Hello";

  /* Character budgets. Measured on the printed sheet (US Letter portrait,
     1 SVG unit = 0.175mm), not chosen by eye:

       chars   colourable interior (median)   verdict
         1-7            6.9 - 8.8 mm          a crayon tip (6-8mm) fits
           9                  3.6 mm          pencil only
       14-24            2.0 - 2.9 mm          a line to trace, not a region

     The interior HALVES between 7 and 9 characters, so `maxChars` caps the
     word where the sheet still does the job it claims to. Separately, the
     interior fill pattern tile is a fixed 8.41mm regardless of letter size,
     so past ~8 characters a letter is narrower than one tile and "Hearts"
     renders heart fragments rather than hearts -- `fillMaxChars` is that
     tighter, second limit on the same field. `headingMaxChars` is the width
     the heading band actually fits (~26 at 62px on a 1000-unit sheet); the
     field used to allow 48 and ran off both edges of the paper.
     All three are per-page config; the defaults keep every page that has not
     opted in rendering exactly as before. */
  const DESIGN_MAX = Math.max(1, DESIGN.maxChars || 24);
  const DESIGN_FILL_MAX = Math.max(1, DESIGN.fillMaxChars || DESIGN_MAX);
  const DESIGN_HEADING_MAX = Math.max(1, DESIGN.headingMaxChars || 48);
  // A roster heading carries this token where each child's name goes.
  const DESIGN_NAME_TOKEN = "{name}";
  const FILL_KINDS = ["plain", "dots", "stripes", "hearts", "stars"];
  const BORDER_SETS = Object.assign({
    none: "",
    stars: "★",
    hearts: "♥",
    dots: "●",
    flowers: "✿",
    party: "★ ♥ ✿"
  }, DESIGN.borders || {});

  let designUid = 0;
  // Selection state for the swatch button groups (fill + border). Buttons are
  // authored in HTML (crawlable) and drive this; falls back to <select> values
  // for any page still shipping selects.
  //   mode:    "outline" (colorable letters) | "dots" (numbered dot-to-dot)
  //   density: dot-to-dot difficulty key (see DOT_LEVELS)
  //   hint:    show the faint guide line through the dots
  /* CFG.designer.mode fixes the sheet type on a page with no mode picker.
     dot-to-dot-name carried a Coloring-outline / Dot-to-dot choice until
     2026-09-22 (owner decision: one mechanic per page; the coloring page is
     coloring-page-maker's job). With the picker gone the mode has to come from
     config, because the default below is the coloring outline. A page that
     still ships #pt-design-mode-group overrides this from its active chip. */
  const designState = { fill: "plain", border: "none", mode: DESIGN.mode === "dots" ? "dots" : "outline", density: "medium", hint: true };

  function svgMake(tag, attrs, parent) {
    const node = document.createElementNS(SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => { if (attrs[k] !== "" && attrs[k] != null) node.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(node);
    return node;
  }

  function starPath(cx, cy, outer, inner, points) {
    let d = "";
    const step = Math.PI / points;
    for (let i = 0; i < points * 2; i++) {
      const r = (i % 2 === 0) ? outer : inner;
      const a = -Math.PI / 2 + i * step;
      d += (i === 0 ? "M" : "L") + (cx + r * Math.cos(a)).toFixed(1) + " " + (cy + r * Math.sin(a)).toFixed(1);
    }
    return d + "Z";
  }
  function heartPath(cx, cy, s) {
    const y = cy - s * 0.55;
    return "M" + cx + " " + (y + s * 0.35) +
      " C" + cx + " " + y + " " + (cx - s) + " " + y + " " + (cx - s) + " " + (y + s * 0.5) +
      " C" + (cx - s) + " " + (y + s * 1.05) + " " + cx + " " + (y + s * 1.35) + " " + cx + " " + (y + s * 1.65) +
      " C" + cx + " " + (y + s * 1.35) + " " + (cx + s) + " " + (y + s * 1.05) + " " + (cx + s) + " " + (y + s * 0.5) +
      " C" + (cx + s) + " " + y + " " + cx + " " + y + " " + cx + " " + (y + s * 0.35) + " Z";
  }

  /* The word field is authored either as one <textarea> holding up to two
     lines, or (older pages) as two separate <input>s. Both shapes resolve
     here so the rest of the designer never has to know which it is: two
     fields labelled "Name or word" and "Second line" were two answers to one
     question, which is the repetition this field set was collapsed to remove. */
  /* DESIGN_MAX is the length the sheet is DESIGNED around, not a content
     limit, and slicing to it here threw text away twice over. The field
     accepts DESIGN_MAX*2+1 characters (two lines plus a newline), so a
     26-character single line was legal input that rendered as 14 characters
     with no ellipsis, no warning and no layout cue -- 12 characters gone.
     It also silently disarmed the budget counter above, which reads its
     "used" number from this function and therefore could never display a
     figure above DESIGN_MAX however much was typed.

     The hard cap that remains is a sanity bound on pathological paste, far
     above anything the sheet lays out; overflow past DESIGN_MAX is handled
     where it belongs, by wrapping to the second line and then by measured
     compression. Audit 2026-09-17, R-003. */
  const DESIGN_HARD_MAX = DESIGN_MAX * 4;
  function designLines() {
    const raw = el.designInput ? composed(el.designInput.value) : "";
    const parts = (el.designInput && el.designInput.tagName === "TEXTAREA")
      ? String(raw).split(/\r?\n/)
      : [raw, el.designInput2 ? composed(el.designInput2.value) : ""];
    return parts.map((x) => String(x || "").trim().slice(0, DESIGN_HARD_MAX)).filter(Boolean).slice(0, 2);
  }
  function designText() {
    const lines = designLines();
    return lines.length ? lines[0] : DESIGN_DEMO;
  }
  // Optional second line ("Happy Birthday" / "Emma"): empty string when the
  // page has no second line or it is blank.
  function designLine2() {
    const lines = designLines();
    return lines.length > 1 ? lines[1] : "";
  }
  function designHeadingText() {
    return el.designHeading ? composed(el.designHeading.value).trim().slice(0, DESIGN_HEADING_MAX) : "";
  }
  // The heading a given sheet carries. On a class set the heading is a
  // per-child string, not a constant: typing "Emma's Coloring Page" (which is
  // exactly what the placeholder suggested) and pasting a roster used to
  // print every child's sheet headed "Emma's". A {name} token wins where the
  // author used one; otherwise the Step-1 word is substituted, which is the
  // case a placeholder-follower actually lands in.
  function headingForName(heading, name) {
    if (!heading) return heading;
    // A single sheet has no roster name, but the token still means the name
    // on the sheet: the Step-1 word. It used to print "{name}" itself.
    if (!name) return heading.indexOf(DESIGN_NAME_TOKEN) !== -1 ? heading.split(DESIGN_NAME_TOKEN).join(designText()) : heading;
    if (heading.indexOf(DESIGN_NAME_TOKEN) !== -1) return heading.split(DESIGN_NAME_TOKEN).join(name);
    const word = designText();
    if (!word) return heading;
    const esc = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return heading.replace(new RegExp(esc, "gi"), name);
  }
  function designFillKind() {
    const v = el.designFillGroup ? designState.fill : (el.designFill ? el.designFill.value : "plain");
    return FILL_KINDS.indexOf(v) === -1 ? "plain" : v;
  }
  function designBorderKey() {
    return el.designBorderGroup ? designState.border : (el.designBorder ? el.designBorder.value : "none");
  }
  function designBorderSym() {
    return BORDER_SETS[designBorderKey()] || "";
  }

  // Mini swatch previews injected into the fill / border option buttons so the
  // choices are visible (not hidden inside a <select>).
  function fillSwatchSVG(kind) {
    const svg = svgMake("svg", { viewBox: "0 0 44 44", class: "pt-swatch-svg", "aria-hidden": "true" });
    const defs = svgMake("defs", null, svg);
    // White base so the swatch reads the same in light and dark mode…
    svgMake("rect", { x: 4, y: 4, width: 36, height: 36, rx: 9, fill: "#ffffff", stroke: INK, "stroke-width": 2.5 }, svg);
    // …then the tiled fill pattern on top for the non-plain kinds.
    if (kind !== "plain") {
      svgMake("rect", { x: 5, y: 5, width: 34, height: 34, rx: 8, fill: addFillPattern(defs, kind, "sw-" + kind), stroke: "none" }, svg);
    }
    return svg;
  }
  function borderSwatchSVG(key) {
    const sym = BORDER_SETS[key] || "";
    const svg = svgMake("svg", { viewBox: "0 0 44 44", class: "pt-swatch-svg", "aria-hidden": "true" });
    svgMake("rect", { x: 4, y: 4, width: 36, height: 36, rx: 9, fill: "#ffffff", stroke: "#d7dbe4", "stroke-width": 2 }, svg);
    const symbols = sym.split(" ").filter(Boolean);
    if (!symbols.length) {
      const dash = svgMake("text", { x: 22, y: 22, "text-anchor": "middle", "dominant-baseline": "central", "font-family": FONT, "font-size": 18, fill: "#c8ccd6" }, svg);
      dash.textContent = "—";
      return svg;
    }
    [10, 22, 34].forEach((x, i) => {
      const t = svgMake("text", { x: x, y: 12, "text-anchor": "middle", "dominant-baseline": "central", "font-family": FONT, "font-size": 11, fill: "#aab0bd" }, svg);
      t.textContent = symbols[i % symbols.length];
    });
    const big = svgMake("text", { x: 22, y: 27, "text-anchor": "middle", "dominant-baseline": "central", "font-family": FONT, "font-size": 17, fill: "#8b93a7" }, svg);
    big.textContent = symbols[0];
    return svg;
  }
  function designFooterOn() { return !!(el.designFooter && el.designFooter.checked); }

  // A tiled pattern of small outline shapes. Applied as the glyph's own
  // fill (fill="url(#pattern)") so it paints only inside the letters —
  // no clipPath needed (text-as-clip is unreliable across renderers).
  // Each little shape is a region a child colors -> multi-color / fine-motor.
  /* `anchor` is the artwork's own ink centre {cx, cy}, and `scale` sizes the
     motif against the type rather than against nothing.

     Both arguments are the fix for R-004 (audit 2026-09-17). patternUnits
     "userSpaceOnUse" with no transform ties the tile lattice to (0,0) of the
     1000x1400 sheet, so the decoration a letter received was decided by where
     that letter happened to land: the identical letter "A" took tile phase
     4.6 / 33.2 / 13.8 / 0.2 as the word grew from one A to four, the two A's
     in "AA" were decorated differently from each other, and hearts were cut at
     whatever point the glyph edge crossed a lattice line.

     Translating the lattice so a motif centre lands on the artwork's ink
     centre makes the decoration symmetric about the letters and stable for a
     given input. One <text> node shares one pattern, so per-letter alignment
     would mean one node per letter — which loses kerning and the textLength
     compression, and is not worth it; centring the set is the proportionate
     fix. Scaling with the type is what stops a 360px letter and a 104px letter
     getting the same 48-unit motif. */
  function addFillPattern(defs, kind, uid, anchor, scale) {
    const isStripe = kind === "stripes";
    const k = Math.max(0.55, Math.min(1.6, scale || 1));
    const base = isStripe ? 30 : 48;
    const T = Math.round(base * k);
    const half = T / 2;
    /* Put a motif centre on the anchor: the lattice origin goes half a tile
       before it. Without an anchor this is a no-op and the old page-origin
       behaviour stands, so a caller that cannot measure degrades rather than
       breaks. */
    let xf = "";
    if (anchor && isFinite(anchor.cx) && isFinite(anchor.cy)) {
      xf = "translate(" + (anchor.cx - half).toFixed(2) + " " + (anchor.cy - half).toFixed(2) + ")";
    }
    if (isStripe) xf = (xf ? xf + " " : "") + "rotate(45)";
    const pat = svgMake("pattern", {
      id: "ptpat" + uid, patternUnits: "userSpaceOnUse",
      width: T, height: T, patternTransform: xf
    }, defs);
    const col = "#9aa3b2", sw = Math.max(2, 3 * k);
    const c = half;
    if (kind === "dots") svgMake("circle", { cx: c, cy: c, r: 12 * k, fill: "none", stroke: col, "stroke-width": sw }, pat);
    else if (kind === "stripes") svgMake("line", { x1: c, y1: 0, x2: c, y2: T, stroke: col, "stroke-width": 6 * k }, pat);
    else if (kind === "hearts") svgMake("path", { d: heartPath(c, c, 13 * k), fill: "none", stroke: col, "stroke-width": sw }, pat);
    else if (kind === "stars") svgMake("path", { d: starPath(c, c + k, 15 * k, 7 * k, 5), fill: "none", stroke: col, "stroke-width": sw }, pat);
    return "url(#ptpat" + uid + ")";
  }

  function addBorderRow(svg, symbols, y) {
    const count = 11, W = 1000, gap = (W - 120) / (count - 1);
    for (let i = 0; i < count; i++) {
      const t = svgMake("text", { x: 60 + i * gap, y: y, "text-anchor": "middle", "font-size": 34, fill: "#c8ccd6", "font-family": FONT }, svg);
      t.textContent = symbols[i % symbols.length];
    }
  }

  /* `sheetW` is the sheet this footer is being drawn on. The x positions are
     shares of the original 1000-unit sheet, so the name and date rules stay
     where they were on a portrait sheet and spread properly on a wider one
     rather than being stranded mid-page. */
  function addFooter(svg, y, sheetW) {
    const W = sheetW || 1000;
    const at = (u) => Math.round(W * u / 1000);
    const field = (x, label, lineEnd) => {
      const t = svgMake("text", { x: at(x), y: y, "font-family": FONT, "font-size": 30, "font-weight": 600, fill: INK }, svg);
      t.textContent = label;
      svgMake("line", { x1: at(x) + 110, y1: y + 6, x2: at(lineEnd), y2: y + 6, stroke: "#9aa3b2", "stroke-width": 2 }, svg);
    };
    field(90, T.nameLabel, 470);
    field(560, T.dateLabel, 910);
  }

  /* ---------------------------------------------------------------
     Dot-to-dot engine
     ---------------------------------------------------------------
     Type a name -> a numbered connect-the-dots version of it. There is no
     glyph path data in this project (letters are drawn via SVG/Canvas <text>
     with a font-family), so "points along the outline" are recovered by
     RASTERIZING each letter to an offscreen canvas, reading the pixels back
     with getImageData, and walking the ink boundary with Moore-neighbor
     contour tracing. The traced boundary is then resampled at even arc-length
     into the dots. Pure native Canvas — no path library, no server render.

     Design decisions (documented for future maintainers):
       * Per-LETTER rasterization (not one big word bitmap). Guarantees one
         clean silhouette per letter regardless of the font's letter-spacing,
         so adjacent letters never merge into an unreadable blob.
       * OUTER silhouette only (largest connected component per letter). A
         name reads fine from letter silhouettes; tracing counters/holes would
         need extra sub-sequences and hurt legibility. Uppercase is forced in
         the UI because capital silhouettes (A L E X) are far more iconic than
         lowercase counters (a e o), but the tracer itself is case-agnostic.
       * Disconnected accents (the tittle of i / j, or any smaller component)
         become a SINGLE dot at their centroid, numbered right after the main
         loop of the same letter — so "i" is a little stem plus one dot on top.
       * Numbering RESTARTS at 1 for each letter. A single 1..N run across a
         whole name forces long "pen-up" diagonals between letters and giant
         numbers on long names; per-letter closed loops render each letter as a
         self-contained, recognizable connect-the-dots shape — which is exactly
         how printable name dot-to-dots work.
       * Dot COUNT is allocated from a difficulty target total, shared across
         letters by outline perimeter and clamped, so the sheet stays legible
         whatever the name's length (fewer, bigger-gap dots = easier).
     --------------------------------------------------------------- */

  // Difficulty ladder: more dots = harder / more detail. `total` is the
  // whole-name target dot budget, shared out across the letters. `single` is
  // the per-character dot count used when the text is exactly one character —
  // the whole-word budgets all exceed the per-letter clamp for one character,
  // so without it every level would render a single letter identically (which
  // is why the per-letter pages historically hid the picker).
  /* Difficulty is DOTS PER LETTER, not dots per word, and that distinction is
     the whole fix. `total` was a whole-word budget divided across the letters
     while DOT_MIN floored each letter at 5, so on a long word the floor beat
     the budget and the levels collapsed into each other: measured, Easy and
     Medium rendered BYTE-IDENTICAL sheets from 11 characters up, and all four
     levels sat within 4% of each other by 20. The same arithmetic inverted
     the labels, since Easy on a 24-letter word produced 120 dots against
     Expert's 76 on a 4-letter one. Per-letter figures are calibrated to what
     each level drew for a 4-letter name before this change, so a short name
     looks the way it always did. `single` still drives the one-character
     pages, which were never affected. `total` is kept for any caller that
     still wants the old whole-word reading. */
  const DOT_LEVELS = [
    /* MERGE 2026-09-16 (PR #891 x PR #889): both sides changed this table for
       different surfaces and both changes are kept.

       `perLetter` is #891's: the shared whole-word `total` made the levels
       indistinguishable on long words (within 4% of each other by 20
       characters) and inverted the labels, so a word now gets a per-letter
       budget instead. `single` is #889's, and its easy value is the measured
       one: at 12 dots, 16 of 62 glyphs reproduced worse than 10% of their
       height and m, s and a were visibly mangled -- m lost a whole stem. 14
       fixes all three while staying clearly below medium's 16, so the ladder
       still means something; 15 was tried and rejected for sitting one dot
       under medium. #891 did not touch `single` (its own note says the
       one-character pages "were never affected"), so taking #889's numbers
       here loses nothing from either side. */
    { key: "easy",   label: T.dot.easy.label,   total: 26, perLetter: 7,  single: 14, hint: T.dot.easy.hint },
    { key: "medium", label: T.dot.medium.label, total: 42, perLetter: 10, single: 16, hint: T.dot.medium.hint },
    { key: "hard",   label: T.dot.hard.label,   total: 60, perLetter: 14, single: 19, hint: T.dot.hard.hint },
    { key: "expert", label: T.dot.expert.label, total: 84, perLetter: 19, single: 22, hint: T.dot.expert.hint }
  ];
  /* The smallest number face worth printing, in sheet units. A sheet unit is
     0.175mm on US Letter, so 17 units is about 8.5pt -- the point below which
     a dot-to-dot stops being usable by the child it is drawn for. Measured
     before this change: the old code let the face fall to its 12-unit clamp
     (6.0pt) with dots 1.12mm across and 0.83mm apart, i.e. overlapping. The
     count is now reduced until the numbers fit, rather than the numbers being
     shrunk until they do not. */
  const DOT_NUM_MIN = 17;
  /* TWO numbers, and conflating them is what broke this.

     `dotOutlineBudgetFor` is the BUDGET: how many dots the outline gets, the
     level's nominal floored up to the glyph's corner count. It is what
     dotBudgetFor() hands the geometry.

     `dotCountFor` is the LABEL: how many dots the sheet actually draws, which
     is that outline plus every counter, second shape and accent laid on top
     of it. It is what the picker prints and nothing else reads.

     They were one function after the #889/#891 merge, so the total came back
     as the budget and the geometry added the counters to it a second time.
     The merge note reasoned about the corner floor, where max(max(n,c),c) ===
     max(n,c) really does make the two agree, and did not notice that #889 had
     also made the same function additive. Measured on the merged main: the
     picker said 23 on O where the sheet drew 36, on 26 of the 36 characters
     and at three of the four levels.

     The label counts the geometry the sheet is drawn from rather than working
     out again which contours survive. A parallel copy of that selection is
     what it used to be, and it drifted the moment the render path carried a
     branch the copy did not: a tittle is not a contour, it is an accent dot
     placed at the component's centroid and numbered like any other, so
     lowercase i and j drew one more dot than the picker promised. Counting
     the real geometry cannot go out of step with it.

     Both memoised per character and font because they trace, and the trace is
     the expensive half of a render. */
  const dotBudgetCache = new Map();
  function dotOutlineBudgetFor(ch, nominal) {
    const key = String(ch) + "|" + FONT;
    let corners = dotBudgetCache.get(key);
    if (corners === undefined) {
      corners = 0;
      try {
        const R = dotRasterChar(ch);
        const cc = dotComponents(R.mask, R.w, R.h);
        const minArea = Math.max(24, R.w * R.h * 0.00035);
        const kept = cc.comps.filter((c) => c.area >= minArea).sort((a, b) => b.area - a.area);
        if (kept.length) {
          const main = kept[0];
          let sx = -1, sy = -1;
          for (let y = main.miny; y <= main.maxy && sy < 0; y++) {
            for (let x = main.minx; x <= main.maxx; x++) {
              if (cc.labels[y * R.w + x] === main.label) { sx = x; sy = y; break; }
            }
          }
          if (sx >= 0) corners = dotCornerIndices(dotMooreTrace(cc.labels, R.w, R.h, main.label, sx, sy), DOT_CORNER_DEGS[1]).length;
        }
      } catch (err) { corners = 0; }
      dotBudgetCache.set(key, corners);
    }
    return Math.max(DOT_MIN, Math.min(DOT_MAX, Math.max(nominal, corners)));
  }

  const dotCountCache = new Map();
  function dotCountFor(ch, nominal) {
    const key = String(ch) + "|" + FONT + "|" + nominal;
    if (dotCountCache.has(key)) return dotCountCache.get(key);
    const budget = dotOutlineBudgetFor(ch, nominal);
    let n = budget;
    try {
      // Exactly the plan dotBudgetFor() builds for a one-character sheet:
      // budget, perLetterMode false, singleMode true.
      const g = dotWordGeometry(String(ch), budget, false, true);
      const drawn = g.letters.reduce((t, L) => t + L.loops.reduce((s, lp) => s + lp.length, 0) + L.accentPts.length, 0);
      if (drawn > 0) n = drawn;
    } catch (err) { n = budget; }
    dotCountCache.set(key, n);
    return n;
  }

  function dotLevel(key) {
    for (let i = 0; i < DOT_LEVELS.length; i++) if (DOT_LEVELS[i].key === key) return DOT_LEVELS[i];
    return DOT_LEVELS[1];
  }

  // Raster geometry constants (offscreen, per letter). A shared baseline and
  // height keep every letter's y-coordinates comparable so the word sits on
  // one line with ascenders/descenders in the right place.
  const DOT_FS = 240, DOT_BASELINE = 270, DOT_CANVAS_H = 390, DOT_TRACKING = 0.14;
  const DOT_MIN = 5, DOT_MAX = 22;
  // Fewest dots a single contour may get, so a counter stays a recognisable ring.
  const DOT_LOOP_MIN = 5;
  // 8-neighbourhood in clockwise order (E, SE, S, SW, W, NW, N, NE).
  const DOT_N8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  function dotDirIndex(dx, dy) { for (let i = 0; i < 8; i++) if (DOT_N8[i][0] === dx && DOT_N8[i][1] === dy) return i; return 4; }

  // Rasterize one character to a black-on-white bitmap and return an ink mask.
  // Rasters are pure functions of the character and the font, and the ceiling
  // search below lays the same word out several times, so cache them.
  const dotRasterCache = Object.create(null);
  function dotRasterChar(ch) {
    if (dotRasterCache[ch]) return dotRasterCache[ch];
    const probe = document.createElement("canvas").getContext("2d");
    probe.font = FONT_WEIGHT + " " + DOT_FS + "px " + FONT;
    const adv = Math.max(DOT_FS * 0.28, probe.measureText(ch).width);
    const padX = Math.round(DOT_FS * 0.22);
    const w = Math.round(adv + padX * 2), h = DOT_CANVAS_H;
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#000000";
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.font = FONT_WEIGHT + " " + DOT_FS + "px " + FONT;
    ctx.fillText(ch, padX, DOT_BASELINE);
    const data = ctx.getImageData(0, 0, w, h).data;
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) mask[i] = data[i * 4] < 128 ? 1 : 0;
    dotRasterCache[ch] = { mask: mask, w: w, h: h, adv: adv };
    return dotRasterCache[ch];
  }

  // Label 8-connected ink components (flood fill). Returns labels + per-component
  // area, bbox and centroid.
  function dotComponents(mask, w, h) {
    const labels = new Int32Array(w * h);
    const comps = [];
    const stack = [];
    let cur = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (!mask[p] || labels[p]) continue;
      cur++;
      let minx = x, miny = y, maxx = x, maxy = y, area = 0, sx = 0, sy = 0;
      stack.length = 0; stack.push(p); labels[p] = cur;
      while (stack.length) {
        const q = stack.pop();
        const qx = q % w, qy = (q / w) | 0;
        area++; sx += qx; sy += qy;
        if (qx < minx) minx = qx; if (qx > maxx) maxx = qx;
        if (qy < miny) miny = qy; if (qy > maxy) maxy = qy;
        for (let k = 0; k < 8; k++) {
          const nx = qx + DOT_N8[k][0], ny = qy + DOT_N8[k][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const np = ny * w + nx;
          if (mask[np] && !labels[np]) { labels[np] = cur; stack.push(np); }
        }
      }
      comps.push({ label: cur, area: area, minx: minx, miny: miny, maxx: maxx, maxy: maxy, cx: sx / area, cy: sy / area });
    }
    return { labels: labels, comps: comps };
  }

  // Moore-neighbor boundary tracing (clockwise) with Jacob's stopping
  // criterion. Returns the ordered outer-boundary pixels of one component.
  function dotMooreTrace(labels, w, h, label, startX, startY) {
    const ink = (x, y) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === label;
    const boundary = [];
    let px = startX, py = startY, bx = startX - 1, by = startY;
    const first = [px, py];
    let second = null;
    boundary.push([px, py]);
    const maxG = w * h * 8;
    for (let guard = 0; guard < maxG; guard++) {
      const startIdx = dotDirIndex(bx - px, by - py);
      let foundIdx = -1;
      for (let k = 1; k <= 8; k++) {
        const ni = (startIdx + k) % 8;
        if (ink(px + DOT_N8[ni][0], py + DOT_N8[ni][1])) { foundIdx = ni; break; }
      }
      if (foundIdx === -1) break; // isolated pixel
      const prevIdx = (foundIdx + 7) % 8;
      bx = px + DOT_N8[prevIdx][0]; by = py + DOT_N8[prevIdx][1];
      px = px + DOT_N8[foundIdx][0]; py = py + DOT_N8[foundIdx][1];
      if (px === first[0] && py === first[1]) {
        if (second === null) break;
        const s2 = dotDirIndex(bx - px, by - py);
        let nxt = null;
        for (let k = 1; k <= 8; k++) {
          const ni = (s2 + k) % 8, ax = px + DOT_N8[ni][0], ay = py + DOT_N8[ni][1];
          if (ink(ax, ay)) { nxt = [ax, ay]; break; }
        }
        if (nxt && nxt[0] === second[0] && nxt[1] === second[1]) break;
      }
      if (second === null) second = [px, py];
      boundary.push([px, py]);
    }
    return boundary;
  }

  /* Resample a closed polyline into n points.

     CORNERS FIRST, then even arc length between them. The original was pure
     even-arc-length, which is optimal for a circle and wrong for a letter: it
     places dots wherever the spacing falls, so every corner of the letterform
     lands BETWEEN two dots and joining the dots cuts it off. Measured on the
     shipped tracer at medium (16 dots), against the real traced outline:

       E  12 corners, 9 with no dot within 4% of letter height, arms visibly
          tilted because the horizontals were being cut diagonally
       M  10 of 13 corners missed, outline off by 16.9% of letter height
       W  10 of 13 missed, 16.5%          A  6 of 8 missed, the crossbar
                                             notch skipped entirely
       O  0 corners, 1.6% -- already perfect, and must stay that way

     A dot-to-dot is drawn by a child joining the dots with a ruler or a
     freehand line, so a corner with no dot on it cannot be drawn at all. That
     makes corner placement correctness, not polish. Curves are unaffected:
     with no corners detected this falls through to the original even spacing,
     byte for byte. */
  /* Which candidate sampling wins is DECIDED, not assumed. Forcing a dot onto
     every corner is right for a letter built from straight strokes and can be
     wrong for a mostly-round one: on S it spent dots on two gentle turns and
     starved the curves, making the outline worse than plain even spacing
     (10.4% -> 11.4%). So three samplings are built and scored against the real
     traced boundary, and the best one is returned. That makes a regression
     impossible by construction rather than by threshold-tuning, and it costs
     about 13k float ops for a 22-dot letter. */
  function dotWorstDeviation(boundary, dots) {
    let worst = 0;
    for (let i = 0; i < boundary.length; i++) {
      const p = boundary[i];
      let best = Infinity;
      for (let k = 0; k < dots.length; k++) {
        const a = dots[k], b = dots[(k + 1) % dots.length];
        const vx = b[0] - a[0], vy = b[1] - a[1];
        const L2 = vx * vx + vy * vy;
        let t = L2 ? ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2 : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const d = Math.hypot(p[0] - (a[0] + vx * t), p[1] - (a[1] + vy * t));
        if (d < best) best = d;
      }
      if (best > worst) worst = best;
    }
    return worst;
  }

  function dotResampleClosed(pts, n) {
    const m = pts.length;
    if (m < 2 || n < 1) return pts.slice(0, Math.max(1, n));
    const candidates = [dotEvenClosed(pts, n)];
    for (const deg of DOT_CORNER_DEGS) {
      const c = dotCornerClosed(pts, n, deg);
      if (c && c.length) candidates.push(c);
    }
    let best = candidates[0], bestErr = dotWorstDeviation(pts, candidates[0]);
    for (let i = 1; i < candidates.length; i++) {
      const err = dotWorstDeviation(pts, candidates[i]);
      if (err < bestErr) { bestErr = err; best = candidates[i]; }
    }
    return best;
  }

  const DOT_CORNER_WIN = 8;    // +/- boundary samples the turning angle spans
  const DOT_CORNER_DEGS = [45, 55, 75];  // corner thresholds to try, in degrees
  const DOT_CORNER_GAP = 10;   // min samples between two kept corners

  // Turning angle at every boundary sample, then local maxima above the
  // threshold, thinned so one physical corner yields one index.
  function dotCornerIndices(pts, minDeg) {
    const m = pts.length;
    if (m < DOT_CORNER_WIN * 2 + 1) return [];
    const deg = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const a = pts[(i - DOT_CORNER_WIN + m) % m], p = pts[i], b = pts[(i + DOT_CORNER_WIN) % m];
      const a1 = Math.atan2(p[1] - a[1], p[0] - a[0]);
      const a2 = Math.atan2(b[1] - p[1], b[0] - p[0]);
      let d = Math.abs(a2 - a1);
      if (d > Math.PI) d = 2 * Math.PI - d;
      deg[i] = d * 180 / Math.PI;
    }
    const picked = [];
    for (let i = 0; i < m; i++) {
      if (deg[i] < minDeg) continue;
      let top = true;
      for (let k = -6; k <= 6; k++) { if (deg[(i + k + m) % m] > deg[i]) { top = false; break; } }
      if (!top) continue;
      if (picked.some((j) => Math.min(Math.abs(j - i), m - Math.abs(j - i)) < DOT_CORNER_GAP)) continue;
      picked.push(i);
    }
    return picked.map((i) => ({ i: i, deg: deg[i] }));
  }

  function dotCumulative(pts) {
    const m = pts.length;
    const cum = new Float64Array(m + 1);
    for (let i = 1; i <= m; i++) {
      const a = pts[i - 1], b = pts[i % m];
      cum[i] = cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return cum;
  }

  function dotPointAtArc(pts, cum, t) {
    const m = pts.length;
    let lo = 0, hi = m;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] <= t) lo = mid + 1; else hi = mid; }
    const i = Math.max(1, lo) - 1;
    const segLen = (cum[i + 1] - cum[i]) || 1;
    const f = (t - cum[i]) / segLen;
    const a = pts[i % m], b = pts[(i + 1) % m];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }

  // The original algorithm, kept intact as the no-corner path.
  function dotEvenClosed(pts, n) {
    const m = pts.length;
    const cum = dotCumulative(pts);
    const total = cum[m] || 1;
    const out = [];
    for (let k = 0; k < n; k++) out.push(dotPointAtArc(pts, cum, (k / n) * total));
    return out;
  }

  function dotCornerClosed(pts, n, minDeg) {
    const m = pts.length;
    let corners = dotCornerIndices(pts, minDeg);
    // More corners than the budget: keep the sharpest, so a low difficulty
    // still spends every dot it has on the most letter-defining turns.
    if (corners.length > n) {
      corners = corners.slice().sort((a, b) => b.deg - a.deg).slice(0, n).sort((a, b) => a.i - b.i);
    }
    if (!corners.length) return null;

    const cum = dotCumulative(pts);
    const total = cum[m] || 1;
    const keep = corners.map((c) => c.i);
    const gaps = keep.map((a, gi) => {
      const b = keep[(gi + 1) % keep.length];
      return { a: a, len: (b > a ? cum[b] - cum[a] : total - cum[a] + cum[b]) };
    });
    // Share the leftover dots across the gaps by arc length, largest-remainder
    // so the count comes out exactly n and a hairline gap gets none.
    const remain = n - keep.length;
    const spanTotal = gaps.reduce((t, g) => t + g.len, 0) || 1;
    const exact = gaps.map((g) => remain * g.len / spanTotal);
    const extra = exact.map(Math.floor);
    let used = extra.reduce((t, v) => t + v, 0);
    const byFrac = exact.map((e, i) => ({ i: i, frac: e - Math.floor(e) })).sort((x, y) => y.frac - x.frac);
    for (let k = 0; used < remain && byFrac.length; k++, used++) extra[byFrac[k % byFrac.length].i]++;

    const out = [];
    gaps.forEach((g, gi) => {
      out.push([pts[g.a][0], pts[g.a][1]]);
      const k = extra[gi];
      for (let sIdx = 1; sIdx <= k; sIdx++) {
        out.push(dotPointAtArc(pts, cum, (cum[g.a] + g.len * sIdx / (k + 1)) % total));
      }
    });
    return out;
  }

  /* ---- multi-contour tracing (2026-09-16) ----------------------------
     Until now the tracer kept the OUTER SILHOUETTE of the largest connected
     component and nothing else, which cost two different things:

       * counters. O lost 65.6% of its area to a hole that was never drawn,
         Q 56.2%, D 53.6%, o 44.2%, 0 43.8% -- so a dot-to-dot O was a disc.
         20 glyphs have a counter, the smallest being e at 13.3%.
       * second shapes. "=" is two bars and the second one IS 100% of the
         first, so half the glyph became a single centroid dot; "%" lost two
         circles at 99.9% and 74.7%.

     Both are now traced as their own closed loops. The thresholds come from
     that measurement rather than taste: a second component is a SHAPE at
     >= 50% of the main (= and % sit at 74.7-100) and a DOT below it (the i
     tittle is 18.9%, j 12.9%, ? 16.6%, ! 29%), and a hole counts at >= 5%
     (every real counter is >= 13.3%, and nothing at all falls between 1% and
     13.3%, so the cut is unambiguous). */
  const DOT_SHAPE_RATIO = 0.50;   // second component this big is traced, not dotted
  const DOT_HOLE_RATIO  = 0.05;   // hole this big relative to the main is a counter

  // Background reachable from the border. Anything not ink and not reached is
  // inside a counter.
  function dotOuterBackground(mask, w, h) {
    const seen = new Uint8Array(w * h);
    const st = [];
    for (let x = 0; x < w; x++) { st.push(x); st.push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { st.push(y * w); st.push(y * w + w - 1); }
    while (st.length) {
      const q = st.pop();
      if (seen[q] || mask[q]) continue;
      seen[q] = 1;
      const x = q % w, y = (q / w) | 0;
      if (x > 0) st.push(q - 1);
      if (x < w - 1) st.push(q + 1);
      if (y > 0) st.push(q - w);
      if (y < h - 1) st.push(q + w);
    }
    return seen;
  }

  /* The counters of one glyph, as traced boundaries. Each hole is labelled as
     if it were ink and handed to the same Moore tracer the outline uses, so
     there is one boundary walker in this file rather than two that could
     disagree. */
  function dotHoleBoundaries(mask, w, h, minArea) {
    const outside = dotOuterBackground(mask, w, h);
    const hl = new Int32Array(w * h);
    const out = [];
    let n = 0;
    for (let i = 0; i < w * h; i++) {
      if (mask[i] || outside[i] || hl[i]) continue;
      n++;
      let area = 0, sx = -1, sy = -1;
      const st = [i];
      hl[i] = n;
      while (st.length) {
        const q = st.pop();
        area++;
        const x = q % w, y = (q / w) | 0;
        if (sy < 0 || y < sy || (y === sy && x < sx)) { sx = x; sy = y; }
        const nb = [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, y > 0 ? q - w : -1, y < h - 1 ? q + w : -1];
        for (const nq of nb) { if (nq < 0 || mask[nq] || outside[nq] || hl[nq]) continue; hl[nq] = n; st.push(nq); }
      }
      if (area >= minArea && sx >= 0) out.push(dotMooreTrace(hl, w, h, n, sx, sy));
    }
    return out;
  }

  function dotPerimeter(pts) {
    let p = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      p += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return p;
  }

  // Trace a whole word into per-letter dot sets laid out on a shared baseline.
  // Returns { letters:[{loops,accentPts,cx,cy}], bbox } in raster units, where
  // loops is the outline plus any counters and second shapes.
  /* A single fixed dot count cannot serve both O and m. O has no corners and
     is drawn perfectly by 8; lowercase m has about twenty and is a zigzag at
     twelve. Measured across all 62 glyphs at the old easy budget of 12, 16 of
     them reproduced worse than 10% of their height, worst W at 23.0% and m at
     21.1%.

     Raising the whole ladder was the obvious fix and the wrong one: 15 dots
     gets easy to 4 glyphs over 10%, but the ladder is 12/16/19/22, so easy
     would then sit one dot below medium and the difficulty picker would stop
     meaning anything.

     So the level sets a FLOOR, not a fixed count, and a letter gets at least
     as many dots as it has corners (capped at DOT_MAX). Easy now means "the
     fewest dots that still draw this letter" rather than "twelve dots
     whatever the letter is". A round letter is unchanged; only corner-rich
     ones lift, and they lift exactly as far as they need to.

     Single characters only. For a word the budget is shared out by perimeter
     and a per-letter floor would blow it.

     MEASURED 2026-09-16: with the shipped font this floor never fires. The
     most cornered glyph in the charset is 13 (M, W, w) and the lowest level
     is now 14, so every level already clears every letter. It is kept rather
     than deleted because FONT is mutable at runtime (CFG.scriptOptions lets a
     page switch script), and a different face has different corner counts --
     which is also why dotCountCache keys on FONT. Do not read a passing sheet
     as evidence that this code path works; it is currently unreachable. */
  /* MERGE 2026-09-16: the third parameter meant different things on the two
     sides and both are needed, so both are here. `perLetterMode` (#891) gives
     each letter of a WORD its own budget; `singleMode` (#889) applies the
     corner floor above, and only ever to a ONE-character sheet -- as #889's
     note says, a per-letter floor would blow a shared word budget. They are
     mutually exclusive by construction: dotBudgetFor() sets one or the other.
     `singleMode` is last so dotCeiling()'s existing 4-argument call still
     reads correctly. */
  function dotWordGeometry(text, budget, perLetterMode, singleMode) {
    const chars = typedLetters(text);
    const raw = [];
    let xoff = 0;
    const wantExtra = !!singleMode;
    chars.forEach((ch) => {
      if (ch === " ") { xoff += DOT_FS * 0.34; return; }
      const R = dotRasterChar(ch);
      const cc = dotComponents(R.mask, R.w, R.h);
      const minArea = Math.max(24, R.w * R.h * 0.00035);
      const kept = cc.comps.filter((c) => c.area >= minArea).sort((a, b) => b.area - a.area);
      if (!kept.length) { xoff += R.adv * (1 + DOT_TRACKING); return; }
      const main = kept[0];
      let sx = -1, sy = -1;
      for (let y = main.miny; y <= main.maxy && sy < 0; y++) {
        for (let x = main.minx; x <= main.maxx; x++) { if (cc.labels[y * R.w + x] === main.label) { sx = x; sy = y; break; } }
      }
      const boundary = dotMooreTrace(cc.labels, R.w, R.h, main.label, sx, sy);
      const contours = [boundary];
      /* Counters, then any second component big enough to be a shape rather
         than a tittle. Everything below that ratio stays a single centroid
         dot, which is what an i/j tittle and the dot of a ! or ? should be. */
      /* Counters and second shapes are for a SINGLE-character sheet only.
         Measured: on a word they roughly double the dot density in a layout
         that is already tight, and "BOB" at medium went from 42 dots to 71 and
         stopped reading as a word -- several letters share the page width
         there, so a counter ring sits a few millimetres inside an already
         small O. On a per-letter page the glyph fills the sheet and the ring
         has room. Typing a single "=" into the name tool still counts as
         single, which is how that glyph gets both of its bars. */
      if (wantExtra && CFG.dotHoles !== false) {
        dotHoleBoundaries(R.mask, R.w, R.h, main.area * DOT_HOLE_RATIO).forEach((b) => contours.push(b));
      }
      const accents = [];
      kept.slice(1).forEach((cmp) => {
        if (wantExtra && cmp.area >= main.area * DOT_SHAPE_RATIO) {
          let ax = -1, ay = -1;
          for (let y = cmp.miny; y <= cmp.maxy && ay < 0; y++) {
            for (let x = cmp.minx; x <= cmp.maxx; x++) { if (cc.labels[y * R.w + x] === cmp.label) { ax = x; ay = y; break; } }
          }
          if (ax >= 0) {
            contours.push(dotMooreTrace(cc.labels, R.w, R.h, cmp.label, ax, ay));
            if (CFG.dotHoles !== false) {
              // "%" carries a counter inside each of its circles.
              dotHoleBoundaries(R.mask, R.w, R.h, cmp.area * DOT_HOLE_RATIO)
                .filter((hb) => hb.some((pt) => pt[0] >= cmp.minx && pt[0] <= cmp.maxx && pt[1] >= cmp.miny && pt[1] <= cmp.maxy))
                .forEach((hb) => { if (!contours.some((c) => c[0][0] === hb[0][0] && c[0][1] === hb[0][1])) contours.push(hb); });
            }
            return;
          }
        }
        accents.push(cmp);
      });
      const perims = contours.map(dotPerimeter);
      const perim = perims.reduce((t, v) => t + v, 0);
      raw.push({ boundary: boundary, contours: contours, perims: perims, perim: perim, xoff: xoff, main: main, accents: accents });
      xoff += R.adv * (1 + DOT_TRACKING);
    });
    const totalPerim = raw.reduce((s, r) => s + r.perim, 0) || 1;
    // Per-letter mode shares the budget around the MEAN letter, so a letter
    // with more outline than its neighbours still gets proportionally more
    // dots while the average stays at the level the visitor picked.
    const meanPerim = totalPerim / (raw.length || 1);
    const letters = [];
    raw.forEach((r) => {
      let n = perLetterMode
        ? Math.round(budget * (r.perim / meanPerim))
        : Math.round((r.perim / totalPerim) * budget);
      // #889's corner floor: a letter gets at least as many dots as it has
      // corners, so easy means "the fewest dots that still draw this letter".
      if (singleMode) n = Math.max(n, dotCornerIndices(r.boundary, DOT_CORNER_DEGS[1]).length);
      n = Math.max(DOT_MIN, Math.min(DOT_MAX, n));
      /* The level's count is the OUTLINE's count, and every further contour
         gets dots ON TOP of it rather than a share of it.

         Sharing was tried first and is a real regression, which is why this is
         written down: at 16 dots an O came out as an 11-dot outer ring around a
         5-dot inner one and read worse than the filled disc it replaced, and B
         split three ways into something unrecognisable. That is exactly the
         cost the original tracer's comment predicted when it chose outer
         silhouette only. Additive keeps the outline byte-for-byte what it was
         before counters existed, so nothing that works today gets worse. A
         counter is scaled by its own perimeter against the outline's, floored
         at DOT_LOOP_MIN so it stays a ring rather than a triangle. */
      const loops = [];
      const outerN = n;
      loops.push(dotResampleClosed(r.contours[0], outerN).map((p) => [p[0] + r.xoff, p[1]]));
      const basePerim = r.perims[0] || 1;
      for (let ci = 1; ci < r.contours.length; ci++) {
        const k = Math.max(DOT_LOOP_MIN, Math.min(DOT_MAX, Math.round(outerN * r.perims[ci] / basePerim)));
        loops.push(dotResampleClosed(r.contours[ci], k).map((p) => [p[0] + r.xoff, p[1]]));
      }
      const accentPts = r.accents.map((c) => [c.cx + r.xoff, c.cy]);
      letters.push({ loops: loops, accentPts: accentPts, cx: r.main.cx + r.xoff, cy: r.main.cy });
    });
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    letters.forEach((L) => {
      L.loops.reduce((a, l) => a.concat(l), []).concat(L.accentPts).forEach((p) => {
        if (p[0] < minx) minx = p[0]; if (p[0] > maxx) maxx = p[0];
        if (p[1] < miny) miny = p[1]; if (p[1] > maxy) maxy = p[1];
      });
    });
    if (!letters.length) return { letters: letters, bbox: { minx: 0, miny: 0, maxx: 1, maxy: 1 } };
    return { letters: letters, bbox: { minx: minx, miny: miny, maxx: maxx, maxy: maxy } };
  }

  // Fit the traced geometry into a target box and produce final, output-ready
  // dots (with numbers) + closed hint loops. Consumed by both SVG and Canvas
  // so the preview, print and PNG stay identical.
  /* One pass at a given budget. Split out of layoutDotWord so the budget can
     be reduced and the pass re-run until the printed numbers are legible --
     see DOT_NUM_MIN. `med` is returned because it is what decides that.

     MERGE 2026-09-16: #889's own layoutDotWord() is superseded by this plus
     dotBudgetFor() below, which already branches on a one-character sheet.
     Keeping both definitions would have left two functions of the same name
     in one scope, the second silently shadowing the first. #889's behaviour
     is not lost -- its single-character branch is dotBudgetFor's `drawn <= 1`
     case and its corner floor rides `singleMode` into dotWordGeometry. */
  function layoutDotWordAt(text, budget, perLetterMode, box, singleMode, startAt) {
    const geom = dotWordGeometry(text, budget, perLetterMode, singleMode);
    const b = geom.bbox;
    const bw = Math.max(1, b.maxx - b.minx), bh = Math.max(1, b.maxy - b.miny);
    const scale = Math.min(box.w / bw, box.h / bh);
    const ox = box.x + (box.w - bw * scale) / 2 - b.minx * scale;
    const oy = box.y + (box.h - bh * scale) / 2 - b.miny * scale;
    const tx = (p) => [p[0] * scale + ox, p[1] * scale + oy];
    const letters = [];
    const all = [];
    /* ONE sequence for the whole word, not one per letter. A name restarting
       at 1 on every letter cannot be solved as a name: the child finishes E,
       finds a second 1 somewhere to the right and has no way to know it comes
       next. Numbering already ran on across the contours WITHIN a letter for
       exactly this reason; it simply stopped at the letter boundary. A
       single-character sheet is unaffected, because it has one letter. */
    let num = startAt || 1;
    geom.letters.forEach((L) => {
      const cpt = tx([L.cx, L.cy]);
      // One closed loop per contour: the outline, then any counter, then any
      // second shape. Numbering runs on across them, so the child finishes one
      // ring, lifts the pen and starts the next at the following number.
      const loops = L.loops.map((lp) => lp.map(tx));
      const dots = [];
      loops.forEach((lp) => {
        lp.forEach((p) => { dots.push({ x: p[0], y: p[1], label: num++, accent: false, cx: cpt[0], cy: cpt[1] }); all.push(p); });
      });
      L.accentPts.map(tx).forEach((p) => { dots.push({ x: p[0], y: p[1], label: num++, accent: true, cx: cpt[0], cy: cpt[1] }); all.push(p); });
      letters.push({ loops: loops, dots: dots });
    });
    // Adaptive dot / number size from the MEDIAN nearest-neighbour distance
    // (median, not min, so a single coincident pair doesn't shrink everything).
    const nn = [];
    for (let i = 0; i < all.length; i++) {
      let best = 1e9;
      for (let j = 0; j < all.length; j++) {
        if (i === j) continue;
        const d = Math.hypot(all[i][0] - all[j][0], all[i][1] - all[j][1]);
        if (d < best) best = d;
      }
      if (best < 1e8) nn.push(best);
    }
    nn.sort((a, b2) => a - b2);
    const med = nn.length ? nn[Math.floor(nn.length / 2)] : 40;
    const dotR = Math.max(3.2, Math.min(11, med * 0.17));
    const numF = Math.max(12, Math.min(30, med * 0.6));
    return { letters: letters, dotR: dotR, numF: numF, med: med, nextLabel: num };
  }

  /* The most dots per letter this word can carry in this box before the
     printed numbers fall below DOT_NUM_MIN. Computed ONCE per word, not per
     level, and that is the point: the first version searched down from each
     level's own starting budget and the search was not monotonic, so at ten
     characters Medium and Hard switched off while Expert came back with MORE
     dots than either. A single ceiling every level is clamped against cannot
     invert. Spacing is inversely proportional to the count, so one corrective
     step from a reference layout lands close and a second refines it. */
  const dotCeilCache = { key: "", value: 0 };
  function dotCeiling(text, box) {
    const key = text + "|" + [box.x, box.y, box.w, box.h].join(",");
    if (dotCeilCache.key === key) return dotCeilCache.value;
    const need = DOT_NUM_MIN / 0.6;
    let per = DOT_MAX;
    // Every pass must make progress, or a Newton step that rounds back to
    // where it started stalls and the search returns a budget it has not
    // actually shown to be legible -- which is how Hard still printed 7.4pt
    // numbers after the first version of this loop said it was fine.
    for (let pass = 0; pass < 8 && per > DOT_MIN; pass++) {
      const trial = layoutDotWordAt(text, per, true, box);
      if (trial.med >= need) break;
      const step = Math.floor(per * (trial.med / need));
      per = Math.max(DOT_MIN, Math.min(per - 1, step));
    }
    dotCeilCache.key = key;
    dotCeilCache.value = per;
    return per;
  }

  /* What a given level actually delivers here. Returned separately from the
     layout so the UI can switch off a level it cannot draw instead of
     silently rendering a sheet identical to the level below. */
  function dotBudgetFor(text, level, box) {
    const lvl = dotLevel(level);
    const chars = typedLetters(text).filter((c) => c !== " ");
    const drawn = chars.length;
    if (drawn <= 1) {
      /* The one-character branch hands over the FLOORED count rather than
         the nominal one, so the outline gets at least as many dots as the
         glyph has corners. dotWordGeometry applies the same floor again via
         singleMode, and max(max(n,c),c) === max(n,c), so the two agree by
         construction instead of by coincidence.

         It must be the BUDGET, never the picker's label: the label is that
         budget plus the counters and accents the geometry lays on top, and
         feeding it back in here made the geometry add them a second time.
         See dotOutlineBudgetFor / dotCountFor for the measurement. */
      const budget = dotOutlineBudgetFor(chars[0] || CHARS[0], lvl.single);
      return { budget: budget, perLetterMode: false, singleMode: true, capped: false, wanted: lvl.single };
    }
    const wanted = lvl.perLetter;
    const budget = Math.max(DOT_MIN, Math.min(wanted, dotCeiling(text, box)));
    return { budget: budget, perLetterMode: true, singleMode: false, capped: budget < wanted, wanted: wanted };
  }

  function layoutDotWord(text, level, box, startAt) {
    const plan = dotBudgetFor(text, level, box);
    const lay = layoutDotWordAt(text, plan.budget, plan.perLetterMode, box, plan.singleMode, startAt);
    lay.budget = plan.budget;
    lay.capped = plan.capped;
    return lay;
  }

  // Offset a number label radially outward from its letter centroid so it sits
  // clear of the outline where possible.
  function dotLabelPos(dot, dotR, numF, angleDeg) {
    let vx = dot.x - dot.cx, vy = dot.y - dot.cy;
    const vl = Math.hypot(vx, vy) || 1; vx /= vl; vy /= vl;
    if (angleDeg) {
      const a = angleDeg * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
      const rx = vx * c - vy * sn, ry = vx * sn + vy * c;
      vx = rx; vy = ry;
    }
    const off = dotR + numF * 0.62;
    return { x: dot.x + vx * off, y: dot.y + vy * off + numF * 0.34 };
  }

  /* Place every number once, for the whole sheet, avoiding the ones already
     placed. Each label is pushed outward from its own letter's centroid, and
     two dots from neighbouring letters can push their labels into the same
     spot: measured on "EMMA", the 5 of one letter and the 13 of the next
     printed as "513", which reads as a dot to visit after 512. Continuous
     numbering makes two-digit labels arrive sooner, so this is the other half
     of that fix rather than a separate polish.

     The search only rotates the outward direction, never moves a label off
     its dot, so a number always sits on the ring it belongs to. A label that
     cannot be placed anywhere keeps its first position -- an overlap is worse
     than a wrong-looking gap, but a missing number is worse than both. */
  /* A dot-to-dot word is fitted to the band by width, so a long name is drawn
     small: measured on /printables/dot-to-dot-name/, "Alexander" reaches 86%
     of the sheet width and 6.6% of its height, which is the geometry of nine
     letters in a row on a portrait page rather than a layout defect. Splitting
     a long single-line name across the two stacked bands the designer already
     builds for a deliberate two-line entry roughly doubles the letter size.

     Only when it genuinely helps: the split is taken when the longer half is
     meaningfully shorter than the whole, so a short name is never broken up
     and a visitor who typed their own second line is never overridden. The
     break prefers a space, so "Anna Marie" splits where a person would. */
  const DOT_WRAP_MIN = 6;
  function dotAutoLines(text, lines) { return autoWrapLines(text, lines, DOT_WRAP_MIN); }

  /* Split one over-long line across the sheet's two bands, at a space when
     there is a usable one and mid-string when there is not. Shared by the
     dot-to-dot band and the outline band so the two cannot disagree about
     where a name breaks. */
  function autoWrapLines(text, lines, minLen) {
    if (lines.length !== 1) return lines;
    const str = String(text).normalize("NFC");
    const chars = typedLetters(str);
    if (chars.length < minLen) return lines;
    const sp = chars.lastIndexOf(" ", Math.ceil(chars.length / 2) + 2);
    const cut = sp > 0 && sp < chars.length - 1 ? sp : Math.ceil(chars.length / 2);
    const a = chars.slice(0, cut).join("").trim();
    const b = chars.slice(sp > 0 ? cut + 1 : cut).join("").trim();
    if (!a || !b) return lines;
    // Two half-bands are each a little under half the full band, so the split
    // has to buy more than a 2x reduction in line length to be worth taking.
    const longer = Math.max([...a].length, [...b].length);
    return longer * 2 <= chars.length + 1 ? [a, b] : lines;
  }

  const DOT_LABEL_ANGLES = [0, 28, -28, 56, -56, 84, -84, 112, -112, 140, -140, 168];
  function placeDotLabels(lay) {
    const placed = [];
    const hits = (r) => placed.some((q) =>
      Math.abs(r.x - q.x) * 2 < (r.w + q.w) && Math.abs(r.y - q.y) * 2 < (r.h + q.h));
    lay.letters.forEach((L) => {
      L.dots.forEach((d) => {
        const digits = String(d.label).length;
        // Advance of a bold numeral is close to 0.6em; the white halo the
        // painters stroke around it adds a little on every side.
        const w = lay.numF * 0.62 * digits + lay.numF * 0.2;
        const h = lay.numF * 1.02;
        let chosen = null;
        for (let i = 0; i < DOT_LABEL_ANGLES.length; i++) {
          const pos = dotLabelPos(d, lay.dotR, lay.numF, DOT_LABEL_ANGLES[i]);
          const rect = { x: pos.x, y: pos.y - lay.numF * 0.34, w: w, h: h };
          if (i === 0) chosen = { pos: pos, rect: rect };
          if (!hits(rect)) { chosen = { pos: pos, rect: rect }; break; }
        }
        placed.push(chosen.rect);
        d.labelPos = chosen.pos;
      });
    });
    return lay;
  }

  // Render the dot-to-dot word into an SVG within the given box.
  // `numbers` (default true) toggles the printed dot numbers — turning them
  // off is the ladder's final stage before drawing freehand.
  /* Returns the next unused number, so a name split across two bands numbers
     straight on from one line to the next. Two DELIBERATE lines are two words
     and each starts at 1; an auto-wrapped name is one word on two rows and
     must not, or the second row looks like a second puzzle. */
  function addDotWordSVG(svg, text, level, box, hint, numbers, startAt) {
    const lay = placeDotLabels(layoutDotWord(text, level, box, startAt));
    const numbered = numbers !== false;
    lay.letters.forEach((L) => {
      if (hint) {
        L.loops.forEach((lp) => {
          if (lp.length < 2) return;
          svgMake("polygon", {
            points: lp.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" "),
            fill: "none", stroke: "#c7bdf0", "stroke-width": 2.2, "stroke-dasharray": "5 7", "stroke-linejoin": "round"
          }, svg);
        });
      }
      L.dots.forEach((d) => {
        svgMake("circle", { cx: d.x.toFixed(1), cy: d.y.toFixed(1), r: (d.accent ? lay.dotR * 0.9 : lay.dotR).toFixed(1), fill: INK }, svg);
        if (!numbered) return;
        const lp = d.labelPos;
        const t = svgMake("text", {
          x: lp.x.toFixed(1), y: lp.y.toFixed(1), "text-anchor": "middle",
          "font-family": FONT, "font-weight": 700, "font-size": lay.numF.toFixed(1),
          fill: INK, stroke: "#ffffff", "stroke-width": (lay.numF * 0.16).toFixed(1), "paint-order": "stroke"
        }, svg);
        t.textContent = String(d.label);
      });
    });
    return lay.nextLabel;
  }

  // Render the dot-to-dot word onto a Canvas within the given box.
  function drawDotWordCanvas(ctx, text, level, box, hint, numbers, startAt) {
    const lay = placeDotLabels(layoutDotWord(text, level, box, startAt));
    const numbered = numbers !== false;
    ctx.save();
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    lay.letters.forEach((L) => {
      if (hint) {
        L.loops.forEach((lp) => {
          if (lp.length < 2) return;
          ctx.beginPath();
          lp.forEach((p, i) => { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
          ctx.closePath();
          ctx.setLineDash([5, 7]); ctx.lineWidth = 2.2; ctx.strokeStyle = "#c7bdf0"; ctx.stroke();
          ctx.setLineDash([]);
        });
      }
      L.dots.forEach((d) => {
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.accent ? lay.dotR * 0.9 : lay.dotR, 0, Math.PI * 2);
        ctx.fillStyle = INK; ctx.fill();
        if (!numbered) return;
        const lp = d.labelPos;
        ctx.font = FONT_WEIGHT + " " + lay.numF.toFixed(1) + "px " + FONT;
        ctx.lineWidth = lay.numF * 0.16; ctx.strokeStyle = "#ffffff"; ctx.lineJoin = "round";
        ctx.strokeText(String(d.label), lp.x, lp.y);
        ctx.fillStyle = INK; ctx.fillText(String(d.label), lp.x, lp.y);
      });
    });
    ctx.restore();
    return lay.nextLabel;
  }

  /* ---------------------------------------------------------------
     Single-character dot-to-dot (RENDER === "dots")
     ---------------------------------------------------------------
     Static per-letter pages (e.g. /printables/dot-to-dot-alphabet/letter-a/)
     reuse the exact same addDotWordSVG/drawDotWordCanvas primitives the
     coloring-page-maker designer uses above — a single letter is just a
     1-character "word". No second tracer, no duplicated geometry.

     Single-letter pages get their own live difficulty picker (mirroring the
     designer's Easy/Medium/Hard/Expert ladder) because DOT_LEVELS.single
     gives each level a distinct per-character dot count (12/16/19/22) —
     see layoutDotWord. CFG.dotDifficulty (defaults to "medium") only seeds
     the initial level. The picker also carries a "numbered dots" toggle:
     numbers-off is the progression's final printable stage before drawing
     the letter freehand, so one static page serves the whole practice
     ladder instead of one fixed sheet. CFG.dotHint (defaults on) mirrors
     the designer's "Show faint guide lines" default for this same audience.
     --------------------------------------------------------------- */
  const dotPageState = {
    level: CFG.dotDifficulty || "medium",
    numbers: true,
    /* "upper" | "lower". The tracer has always force-uppercased, because a
       capital silhouette (A L E X) is far more iconic than a lowercase one --
       but a child learning to write learns lowercase second, and the tracer
       handles it: measured after the corner fix, 24 of 26 lowercase letters
       reproduce within 8% of their height at medium, and the two that do not
       (m, s) are the same shape problem their capitals have at easy.

       This is a toggle on the existing page rather than a lowercase PAGE, and
       that was a measured call, not a preference: Semrush US puts "lowercase
       dot to dot" at 0/mo and "dot to dot lowercase letters" at 20, against
       110 for the head term this page already owns. It fails the site's own
       spoke test on standalone demand, so a separate URL would have been a
       thin page competing with its own parent. */
    case: "upper"
  };
  // Applied at the RENDER boundary only. CHARS, the picker, every data-char
  // and the book range all stay uppercase, so nothing that addresses a
  // character by name has to know about this.
  function dotCase(ch) {
    return dotPageState.case === "lower" ? String(ch).toLocaleLowerCase(CASE_LOCALE) : String(ch).toLocaleUpperCase(CASE_LOCALE);
  }
  // viewBox is 4x outlineSVG's 200x240 (same 5:6 aspect; on-screen size is
  // unchanged since CSS scales the SVG to width:100%). dotR/numF are clamped
  // to an ABSOLUTE unit range (see layoutDotWord), so a small viewBox makes
  // the numbers huge relative to the box and clips their labels at the
  // edges for wide letters (M, W); a bigger internal coordinate space keeps
  // the same clamp comfortably inside a generous margin instead.
  function singleDotSVG(ch, opts) {
    const o = opts || {};
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 800 960");
    svg.setAttribute("class", "bubble-outline" + (o.small ? " is-small" : ""));
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", T.dotToDot + " " + charLabel(ch));
    addDotWordSVG(svg, dotCase(ch), dotPageState.level, { x: 70, y: 70, w: 660, h: 820 }, CFG.dotHint !== false, dotPageState.numbers);
    return svg;
  }

  // Difficulty picker + numbers toggle + practice-ladder note for the static
  // per-letter dot-to-dot pages. Rebuilt on every selectChar so the active
  // states always match dotPageState.
  function dotControlsNode() {
    const wrap = document.createElement("div");
    wrap.className = "bubble-howto pt-dot-controls";

    const title = document.createElement("h3");
    title.className = "bubble-detail-title";
    title.textContent = T.dotLadderTitle;
    wrap.appendChild(title);

    const group = document.createElement("div");
    group.className = "pt-choice-row";
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", T.dotLadderTitle);
    DOT_LEVELS.forEach((lvl) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-choice";
      const on = lvl.key === dotPageState.level;
      b.classList.toggle("is-active", on);
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.appendChild(document.createTextNode(lvl.label));
      const small = document.createElement("small");
      // The real count for THIS character, not the level's floor: the control
      // is rebuilt on every selectChar, so it can be specific. A picker that
      // said "12 dots" while the sheet drew 20 would be the same class of
      // defect as a setting with no visible consequence.
      small.textContent = dotCountFor(dotCase(activeChar || CHARS[0]), lvl.single) + " " + T.dotsCount;
      b.appendChild(small);
      b.addEventListener("click", () => {
        dotPageState.level = lvl.key;
        selectChar(activeChar, { silent: true });
      });
      group.appendChild(b);
    });
    wrap.appendChild(group);

    /* Case. Both chips are the character itself, so the control needs no
       translated label in any of the eight languages; the group takes its
       accessible name from T.letterWord, which every locale already ships.
       Digits have no case, so the toggle is hidden on a digits-only page. */
    if (CHARS.some((c) => /[a-z]/i.test(c))) {
      const caseRow = document.createElement("div");
      caseRow.className = "pt-choice-row pt-dot-case";
      caseRow.setAttribute("role", "radiogroup");
      caseRow.setAttribute("aria-label", T.letterWord);
      const caseChips = [];
      [["upper", "A"], ["lower", "a"]].forEach((pair) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pt-choice pt-choice-sm";
        b.textContent = pair[1];
        b.setAttribute("role", "radio");
        /* The visible chip is the character itself, which needs no
           translation; the ACCESSIBLE name is this locale's own word, so a
           screen-reader user hears "Kleinbuchstaben" rather than a bare "a"
           under a group vaguely labelled "letter". Every one of the sixteen
           words is harvested from that locale's own pages -- Kleinbuchstaben
           94 uses, minuscules 492, minúsculas 645, huruf kecil 368 -- not
           authored here.

           Checked against native children's-worksheet publishers as well,
           because harvesting proves a word is not invented and nothing more
           (2026-09-16): de Grundschulkönig and Twinkl.de use "Groß und
           Kleinbuchstaben" on tracing sheets; fr Nathan, Tipirate and
           Caboucadin use "lettres majuscules et minuscules"; it
           PianetaBambini and Maestra Chiara use "lettere maiuscole /
           minuscole", which settles the one form that was a judgement call
           here -- plural feminine, agreeing with lettere; pl childdevelop.pl
           uses "wielkie i małe litery"; id lembarkerjaanak.com titles a sheet
           "Menebalkan Huruf Besar dan Kecil A-Z", the same phrase as this
           site's own id/printables/menebalkan-huruf/. es and pt were not
           searched: mayúsculas / minúsculas and maiúsculas / minúsculas are
           unambiguous and already carry 645 and 294 uses here. */
        b.setAttribute("aria-label", pair[0] === "upper" ? T.caseUpper : T.caseLower);
        const on = pair[0] === dotPageState.case;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-checked", on ? "true" : "false");
        b.addEventListener("click", () => {
          dotPageState.case = pair[0];
          caseChips.forEach((x) => {
            const sel = x === b;
            x.classList.toggle("is-active", sel);
            x.setAttribute("aria-checked", sel ? "true" : "false");
          });
          selectChar(activeChar, { silent: true });
        });
        caseChips.push(b);
        caseRow.appendChild(b);
      });
      wrap.appendChild(caseRow);
    }

    const toggle = document.createElement("label");
    toggle.className = "pt-dot-numbers-toggle";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = dotPageState.numbers;
    cb.addEventListener("change", () => {
      dotPageState.numbers = cb.checked;
      selectChar(activeChar, { silent: true });
    });
    toggle.appendChild(cb);
    toggle.appendChild(document.createTextNode(" " + T.dotNumbers));
    wrap.appendChild(toggle);

    const note = document.createElement("p");
    note.className = "bubble-howto-tip";
    note.textContent = T.dotLadderText;
    wrap.appendChild(note);
    return wrap;
  }

  function designModeIsDots() { return designState.mode === "dots"; }

  /* Sheet geometry. The decorative border's bottom row and the credit line
     both used to be placed by a hand-picked y, and they collided: measured on
     the live preview, the border glyphs spanned 1320.5-1358.8 and the credit
     text 1355.7-1380.5, with a border symbol sitting at x=500 directly on top
     of the centred URL. The relationship is expressed here instead so it
     cannot drift again -- the border row is derived FROM the credit band. */
  /* The sheet was authored at a fixed 1000x1400 and fitted to whatever page
     box the visitor chose, so on a landscape page it was fitted by HEIGHT and
     choosing landscape made the artwork smaller. Measured on the rendered PDF
     (coloring-page-maker, "Emma"): Letter portrait left 1.90in / right 1.88in
     and 30.5% ink coverage; Letter landscape left 3.74in / right 3.72in and
     17.1%. Three and a half inches of wasted paper on each side of an 11-inch
     page, from a setting that is offered, is honoured by the page box, and
     makes the output worse. Audit 2026-09-17, R-007.

     The sheet now takes the PAPER's aspect, so every orientation and every
     paper size re-lays-out rather than letterboxing. Area is held at the
     original 1000x1400, which is what keeps the type the same PHYSICAL size
     across settings: a landscape Letter sheet is 1366x1025 units on a 10x7.5in
     box, so a unit is 0.00732in against portrait's 0.00714 — under 3% — and
     the absolute font sizes below need no scaling. What does scale is the
     vertical rhythm, by H/1400, so the heading band, the artwork band and the
     footer keep their proportions on a shorter page. */
  const SHEET_BASE_W = 1000, SHEET_BASE_H = 1400;
  const SHEET_AREA = SHEET_BASE_W * SHEET_BASE_H;

  function sheetGeom() {
    const PP = window.UltraTextGen && window.UltraTextGen.printPrefs;
    let aspect = SHEET_BASE_W / SHEET_BASE_H;
    if (PP && PP.paperFull) {
      const p = PP.paperFull();
      const m = PP.marginIn ? PP.marginIn() : 0.5;
      const cw = p.w - m * 2, ch = p.h - m * 2;
      if (cw > 0.5 && ch > 0.5) aspect = cw / ch;
    }
    const W = Math.round(Math.sqrt(SHEET_AREA * aspect));
    const H = Math.round(Math.sqrt(SHEET_AREA / aspect));
    const k = H / SHEET_BASE_H;          // vertical rhythm
    const kw = W / SHEET_BASE_W;         // horizontal rhythm
    const creditBase = H - Math.round(24 * k);
    // Measured ascent of the credit face at font-size 22: 0.92em above baseline.
    const creditTop = creditBase - CREDIT_FS * 0.92;
    return {
      W: W, H: H, k: k,
      M: Math.round(70 * kw),
      creditBase: creditBase,
      creditTop: creditTop,
      /* Measured descent of the border face at font-size 34 is about 0.20em
         below the baseline, but the face varies with the page's own font
         stack, so the daylight allowance is 12 units rather than a hairline:
         at 6 the measured clearance came out at 4 units (0.7mm), which is
         closer than a decorative row should ever sit to the line that carries
         the page address. The SVG sheet no longer draws that line, but the PNG
         export still does, at this same baseline, so the band stays reserved
         for both. */
      borderBottomY: Math.round(creditTop - BORDER_FS * 0.20 - 12),
      borderTopY: Math.round(78 * k),
      headingY: Math.round(168 * k),
      footerY: H - Math.round(150 * k),
      /* Every band and cap below is the portrait number scaled by k, so a
         portrait sheet of the original proportion renders exactly as before
         and every other paper keeps the same proportions. */
      dotCy: function (heading) { return Math.round((heading ? 720 : 690) * k); },
      dotPad: function (heading) { return Math.round((heading ? 250 : 200) * k); },
      dotFloor: function (footer) { return H - Math.round((footer ? 250 : 150) * k); },
      inkCy: function (heading) { return Math.round((heading ? 740 : 700) * k); },
      bandH: function (two) { return Math.round((two ? 260 : 470) * k); },
      fsCap: function (two) { return Math.round((two ? 230 : 360) * k); },
      fsFloor: function (two) { return Math.round((two ? 90 : 110) * k); }
    };
  }

  const CREDIT_FS = 22;
  const BORDER_FS = 34;

  // Exact text width on the sheet, in sheet units, via the same Canvas
  // measurer the PNG path already uses -- so the SVG heading and the PNG
  // heading can never disagree about whether a title fits.
  let sheetProbe = null;
  function sheetTextWidth(str, weight, fs) {
    if (!sheetProbe) sheetProbe = document.createElement("canvas").getContext("2d");
    sheetProbe.font = weight + " " + fs + "px " + FONT;
    return sheetProbe.measureText(String(str)).width;
  }

  // The whole designed sheet as one portrait SVG (1000x1400). `textOverride`
  // is the class-set print path (one roster name per sheet — always a single
  // line); interactive use reads the input fields, including the optional
  // second line.
  /* The lines one child's sheet carries. A class set used to print the
     roster name INSTEAD of the typed design, so "Happy Birthday / Emma" with
     a class of three printed three sheets reading only "Noah", "Ava", "Liam":
     one of the two typed lines was dropped from every sheet. The name now
     takes ONE line and the other stays: the line that holds the {name}
     token, else the line that already is a name (a roster entry or the demo
     name), else the first line, which is the field's "word or name" line. */
  function designLinesFor(name) {
    const child = String(name).slice(0, DESIGN_MAX);
    const typed = designLines();
    if (typed.length < 2) return [child];
    if (typed.some((l) => l.indexOf(DESIGN_NAME_TOKEN) !== -1)) {
      return typed.map((l) => l.split(DESIGN_NAME_TOKEN).join(child));
    }
    const known = rosterNames(el.designRoster).concat([DESIGN_DEMO]).map((n) => String(n).toLowerCase());
    let at = typed.findIndex((l) => known.indexOf(l.toLowerCase()) !== -1);
    if (at === -1) at = 0;
    return typed.map((l, i) => (i === at ? child : l));
  }

  function designSheetSVG(textOverride) {
    const classLines = textOverride != null ? designLinesFor(textOverride) : null;
    const text = classLines ? classLines[0] : designText();
    const line2 = classLines ? (classLines[1] || "") : designLine2();
    let lines = line2 ? [text, line2] : [text];
    let wrapped = false;
    const heading = headingForName(designHeadingText(), textOverride != null ? String(textOverride) : null);
    const fill = designFillKind();
    const borderSym = designBorderSym();
    const footer = designFooterOn();
    const uid = ++designUid;
    const G = sheetGeom();
    const W = G.W, H = G.H, M = G.M;

    const svg = svgMake("svg", { viewBox: "0 0 " + W + " " + H, class: "pt-design-sheet-svg", role: "img", "aria-label": (heading || lines.join(" ")) + (LANG === "en" ? " coloring sheet" : "") });
    const defs = svgMake("defs", null, svg);

    svgMake("rect", { x: 18, y: 18, width: W - 36, height: H - 36, rx: 26, fill: "#ffffff", stroke: "#e2e6ee", "stroke-width": 3 }, svg);

    if (borderSym) {
      const strip = borderSym.split(" ").filter(Boolean);
      addBorderRow(svg, strip, G.borderTopY);
      addBorderRow(svg, strip, G.borderBottomY);
    }

    if (heading) {
      const hFs = 62;
      const attrs = { x: W / 2, y: G.headingY, "text-anchor": "middle", "font-family": FONT, "font-weight": 700, "font-size": hFs, fill: INK };
      // The heading band is capped at DESIGN_HEADING_MAX characters, but a
      // run of wide glyphs can still overrun it, so compress rather than let
      // the title walk off the edge of the paper the way it used to.
      if (sheetTextWidth(heading, 700, hFs) > W - M * 2) {
        attrs.textLength = W - M * 2;
        attrs.lengthAdjust = "spacingAndGlyphs";
      }
      const h = svgMake("text", attrs, svg);
      h.textContent = heading;
    }

    const availW = W - M * 2;

    if (designModeIsDots()) {
      const before = lines.length;
      lines = dotAutoLines(text, lines);
      wrapped = lines.length !== before;
      // Dot-to-dot: numbered dots along each letter's outline (uppercased for
      // iconic silhouettes). Sits in the same central band the outline would;
      // with a second line the band is split into two stacked half-bands.
      const cy = G.dotCy(heading);
      const half = Math.min(cy - G.dotPad(heading), G.dotFloor(footer) - cy);
      if (lines.length === 2) {
        const bandH = half - 18;
        const next = addDotWordSVG(svg, String(lines[0]).toLocaleUpperCase(CASE_LOCALE), designState.density, { x: M, y: cy - half, w: availW, h: bandH }, designState.hint);
        addDotWordSVG(svg, String(lines[1]).toLocaleUpperCase(CASE_LOCALE), designState.density, { x: M, y: cy + 18, w: availW, h: bandH }, designState.hint, undefined, wrapped ? next : 1);
      } else {
        addDotWordSVG(svg, String(text).toLocaleUpperCase(CASE_LOCALE), designState.density, { x: M, y: cy - half, w: availW, h: half * 2 }, designState.hint);
      }
    } else {
      // Interior: plain white (open to color), or a tiled pattern painted as
      // the glyph fill. Plain keeps stroke under fill (thin clean edge); a
      // pattern draws stroke on top so the letter boundary stays crisp.
      const cy = G.inkCy(heading);
      /* A single line longer than the band is designed for goes to the second
         band rather than off the end of the string. */
      lines = autoWrapLines(text, lines, DESIGN_MAX + 1);
      /* Size the type by measuring it, not by a character count.

         `availW * 1.3 / maxLen` assumed every glyph is the same width and then
         clamped into a three-step ladder -- 360 for one or two characters, 280
         for four, 110 for eleven -- so "Emma" printed at 280 and "Christopher"
         at 110, a 2.5x cliff with nothing in between, and a single "I" covered
         4.4% of the sheet. sheetTextWidth() is the same hidden-canvas probe the
         heading above already trusts, and width scales linearly with size, so
         one measurement gives the exact fit. Audit 2026-09-17, R-013. */
      const two = lines.length === 2;
      const cap = G.fsCap(two);
      const floor = G.fsFloor(two);
      const bandH = G.bandH(two);
      const fit = (str) => {
        const probe = 100;
        const w = sheetTextWidth(str, 700, probe);
        return w > 0 ? (availW / w) * probe : cap;
      };
      const fs = Math.max(floor, Math.min(cap, Math.min(bandH,
        Math.floor(Math.min.apply(null, lines.map(fit))))));
      /* Place the type by its INK rather than by its em box, and work out
         where that ink lands BEFORE building the pattern, so the pattern can
         be anchored to it (R-004) rather than to the corner of the page.

         dominant-baseline="central" centres the font's ascent-to-descent box,
         which reserves descender space a word like "Emma" never uses, so the
         artwork sat low in its band. glyphMetrics measures the real thing;
         where it is unavailable the old attribute is kept, so an uncached page
         degrades to the previous rendering instead of to nothing. */
      const GM = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
      const rows = lines.length === 2 ? lines : [text];
      const yOf = (i) => rows.length === 2 ? (cy + (i === 0 ? -fs * 0.68 : fs * 0.68)) : cy;

      let anchor = null;
      const placed = rows.map((str, i) => {
        const bandCentre = yOf(i);
        if (!GM) return { str: str, x: W / 2, y: bandCentre, central: true };
        const m = GM.ink(str, FONT, fs, 700);
        if (!m) return { str: str, x: W / 2, y: bandCentre, central: true };
        /* centreOffsets wants a box; the band here is a point, so centre the
           ink on that point directly. */
        const baselineY = bandCentre - (m.top + m.bottom) / 2;
        const dx = -((m.left + m.right) / 2 - m.advance / 2);
        return { str: str, x: W / 2 + dx, y: baselineY, central: false, m: m, bandCentre: bandCentre };
      });
      if (GM && placed.every((p) => !p.central)) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        placed.forEach((p) => {
          x0 = Math.min(x0, p.x + p.m.left - p.m.advance / 2);
          x1 = Math.max(x1, p.x + p.m.right - p.m.advance / 2);
          y0 = Math.min(y0, p.y + p.m.top);
          y1 = Math.max(y1, p.y + p.m.bottom);
        });
        anchor = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
      }
      const fillRef = (fill !== "plain")
        ? addFillPattern(defs, fill, uid, anchor, fs / 280)
        : "#ffffff";

      placed.forEach((p) => {
        const fontAttrs = {
          x: p.x, y: p.y, "text-anchor": "middle",
          "font-family": FONT, "font-weight": 700, "font-size": fs, "stroke-linejoin": "round"
        };
        if (p.central) fontAttrs["dominant-baseline"] = "central";
        // Guarantee the word fits the width; only compress when it would overflow.
        const wide = p.m ? p.m.advance > availW : ([...p.str].length * fs * 0.66 > availW);
        if (wide) { fontAttrs.textLength = availW; fontAttrs.lengthAdjust = "spacingAndGlyphs"; }
        /* paint-order:stroke keeps the outline under the fill so only its outer
           half shows — a thin, clean edge. It used to be dropped for patterned
           fills, which made the same letter's outline visibly heavier the
           moment a pattern was chosen. The pattern is strokes on transparency,
           so there is nothing for the outline to hide behind and no reason to
           treat the two cases differently. */
        const outline = svgMake("text", Object.assign({}, fontAttrs, {
          fill: fillRef, stroke: INK, "stroke-width": Math.max(4, STROKE),
          "paint-order": "stroke"
        }), svg);
        outline.textContent = p.str;
      });
    }

    if (footer) addFooter(svg, G.footerY, W);

    /* No credit line inside the sheet. attachCredit() puts the real one on
       every printed page unit, as the page path plus the same URL as a QR,
       so a printed sheet carried the address FOUR times: this line, the
       credit block's text, its link href and the QR payload. The block is
       the one that scans and the one the PDF lays a /Link annotation over,
       so this is the copy that goes. The PNG export is a different artifact
       and draws its own credit at the same y (designPNG), which is why
       sheetGeom().creditTop still reserves the band and the border row still
       clears it. */
    return svg;
  }

  // The band the dot-to-dot word is laid into, mirroring designSheetSVG's own
  // arithmetic so a difficulty judged deliverable here is the one that is
  // actually drawn there.
  function designDotBox() {
    const heading = !!designHeadingText();
    const footer = designFooterOn();
    const twoLine = !!designLine2();
    const G = sheetGeom();
    const cy = G.dotCy(heading);
    const half = Math.min(cy - G.dotPad(heading), G.dotFloor(footer) - cy);
    // A second line splits the band in two, so each line gets half the height.
    return { x: G.M, y: cy - half, w: G.W - G.M * 2, h: twoLine ? half - 18 : half * 2 };
  }

  /* The exact string the dot sheet draws. designSheetSVG uppercases the word
     for the iconic silhouette, so anything that judges how many dots fit has
     to measure the SAME string: measuring "Benjamin" while the sheet drew
     "BENJAMIN" made the difficulty pass and the renderer disagree, and two
     levels that rendered identical sheets both stayed switched on. With a
     second line the longer of the two is what binds. */
  function designDotText() {
    const a = String(designText()).toLocaleUpperCase(CASE_LOCALE);
    const b = String(designLine2() || "").toLocaleUpperCase(CASE_LOCALE);
    return ([...b].length > [...a].length) ? b : a;
  }

  /* A difficulty level that cannot draw more dots than the level below it is
     not a difficulty level, it is a button that does nothing -- which is
     exactly what Easy and Medium became at 11 characters. Rather than keep
     rendering four identical sheets, the levels this word cannot carry are
     switched off and the page's own sentence says why. */
  function syncDesignDensity() {
    if (!el.designDensityGroup) return false;
    const text = designDotText();
    const box = designDotBox();
    const delivered = {};
    DOT_LEVELS.forEach((lvl) => { delivered[lvl.key] = dotBudgetFor(text, lvl.key, box).budget; });
    const enabled = {};
    let floor = 0;
    DOT_LEVELS.forEach((lvl) => {
      const ok = delivered[lvl.key] > floor;
      enabled[lvl.key] = ok;
      if (ok) floor = delivered[lvl.key];
    });
    const anyOff = DOT_LEVELS.some((lvl) => !enabled[lvl.key]);
    if (el.designDensityNote) el.designDensityNote.hidden = !anyOff;
    let moved = false;
    if (!enabled[designState.density]) {
      const best = DOT_LEVELS.filter((lvl) => enabled[lvl.key]).pop();
      if (best) { designState.density = best.key; moved = true; }
    }
    $$(".pt-choice", el.designDensityGroup).forEach((b) => {
      const off = enabled[b.dataset.value] === false;
      b.disabled = off;
      b.classList.toggle("is-disabled", off);
      b.setAttribute("aria-disabled", off ? "true" : "false");
      const on = !off && b.dataset.value === designState.density;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
    return moved;
  }

  function renderDesignPreview() {
    if (!el.designPreview) return;
    if (designModeIsDots()) syncDesignDensity();
    // In class mode the preview is the FIRST CHILD'S sheet, not the Step-1
    // word: it is the only place the per-child heading is visible before 30
    // sheets are committed to paper, and showing the typed word there is how
    // a roster of 30 used to print silently headed with one child's name.
    const names = designIsClassMode() ? rosterNames(el.designRoster) : [];
    el.designPreview.innerHTML = "";
    el.designPreview.appendChild(names.length >= 2 ? designSheetSVG(names[0]) : designSheetSVG());
  }

  function printDesign() {
    const holder = document.createElement("div");
    holder.className = "pt-design-print-holder";
    const names = designIsClassMode() ? rosterNames(el.designRoster) : [];
    if (names.length >= 2) {
      holder.classList.add("pt-class-set");
      appendSheetPages(holder, names, (n) => designSheetSVG(n));
      printWrap("", holder, "design");
      return;
    }
    holder.appendChild(sheetPageNode(designSheetSVG()));
    printWrap("", holder, "design");
  }

  // Dot-to-dot difficulty ladder as one print job — the same word at every
  // density, easy to expert. designSheetSVG reads designState.density, so the
  // loop swaps it per page and restores the picked value afterwards.
  function printDesignLadder() {
    const holder = document.createElement("div");
    holder.className = "pt-design-print-holder pt-class-set";
    const picked = designState.density;
    // Only the levels this word can actually carry. Printing all four for a
    // nine-letter name used to hand back four sheets that were identical
    // apart from the label on the page you never see.
    const box = designDotBox();
    const text = designDotText();
    let floor = 0;
    const levels = DOT_LEVELS.filter((lvl) => {
      const got = dotBudgetFor(text, lvl.key, box).budget;
      if (got <= floor) return false;
      floor = got;
      return true;
    });
    appendSheetPages(holder, levels, (lvl) => {
      designState.density = lvl.key;
      return designSheetSVG();
    });
    designState.density = picked;
    printWrap("", holder, "design_ladder");
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // PNG mirrors the sheet layout via Canvas text (outline + heading +
  // border + footer). Interior fill patterns are print-only; the PNG
  // saves the clean outline, which is what most "download" users reuse.
  function designPNG() {
    withFont(() => {
      const G = sheetGeom();
      const W = G.W, H = G.H, scale = 2;
      // The sheet keeps its own 1000x1400 geometry; the canvas is taller by
      // the credit strip, so nothing on the sheet moves and the PNG carries
      // the same QR the printed page and every other export already do.
      const canvasH = H + PNG_CREDIT_BAND;
      const canvas = document.createElement("canvas");
      canvas.width = W * scale; canvas.height = canvasH * scale;
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale);
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, canvasH);
      ctx.strokeStyle = "#e2e6ee"; ctx.lineWidth = 3;
      roundRectPath(ctx, 18, 18, W - 36, H - 36, 26); ctx.stroke();

      // The same heading the preview and the PDF carry: {name} becomes the
      // Step-1 name here too (it printed literally in the PNG).
      const text = designText(), line2 = designLine2(), heading = headingForName(designHeadingText(), null);
      let lines = line2 ? [text, line2] : [text];
    let wrapped = false;
      const fileStem = lines.join(" ");
      const borderSym = designBorderSym();
      ctx.textAlign = "center"; ctx.textBaseline = "middle";

      if (borderSym) {
        const strip = borderSym.split(" ").filter(Boolean);
        const count = 11, gap = (W - 120) / (count - 1);
        ctx.font = BORDER_FS + "px " + FONT; ctx.fillStyle = "#c8ccd6";
        for (let i = 0; i < count; i++) {
          ctx.fillText(strip[i % strip.length], 60 + i * gap, G.borderTopY);
          ctx.fillText(strip[i % strip.length], 60 + i * gap, G.borderBottomY);
        }
      }

      const hasHeading = !!heading;
      if (hasHeading) {
        ctx.font = "700 62px " + FONT; ctx.fillStyle = INK;
        // fillText's maxWidth condenses the glyphs, which is the Canvas
        // equivalent of the SVG path's lengthAdjust="spacingAndGlyphs".
        ctx.fillText(heading, W / 2, G.headingY, W - G.M * 2);
      }

      if (designModeIsDots()) {
        const beforeC = lines.length;
        lines = dotAutoLines(text, lines);
        wrapped = lines.length !== beforeC;
        const footerOn = designFooterOn();
        const cyD = G.dotCy(hasHeading);
        const half = Math.min(cyD - G.dotPad(hasHeading), G.dotFloor(footerOn) - cyD);
        const availD = W - G.M * 2;
        if (lines.length === 2) {
          const bandH = half - 18;
          const next = drawDotWordCanvas(ctx, String(lines[0]).toLocaleUpperCase(CASE_LOCALE), designState.density, { x: G.M, y: cyD - half, w: availD, h: bandH }, designState.hint);
          drawDotWordCanvas(ctx, String(lines[1]).toLocaleUpperCase(CASE_LOCALE), designState.density, { x: G.M, y: cyD + 18, w: availD, h: bandH }, designState.hint, undefined, wrapped ? next : 1);
        } else {
          drawDotWordCanvas(ctx, String(text).toLocaleUpperCase(CASE_LOCALE), designState.density, { x: G.M, y: cyD - half, w: availD, h: half * 2 }, designState.hint);
        }
      } else {
        const cy = G.inkCy(hasHeading);
        // Break an over-long line exactly where the preview and PDF break it.
        lines = autoWrapLines(text, lines, DESIGN_MAX + 1);
        /* The same measured fit the SVG sheet uses. This branch kept the
           character-count ladder R-013 replaced there — `(W-140)*1.3/maxLen`
           clamped into three steps — so the downloaded PNG and the preview
           sized the same word differently, which is the one thing an export
           must never do. */
        const twoP = lines.length === 2;
        const availP = W - G.M * 2;
        const fitP = (str) => {
          const w0 = sheetTextWidth(str, 700, 100);
          return w0 > 0 ? (availP / w0) * 100 : G.fsCap(twoP);
        };
        const fs = Math.max(G.fsFloor(twoP), Math.min(G.fsCap(twoP), Math.min(G.bandH(twoP),
          Math.floor(Math.min.apply(null, lines.map(fitP))))));
        ctx.font = FONT_WEIGHT + " " + fs + "px " + FONT;
        ctx.lineJoin = "round";
        const drawLine = (str, y) => paintOutlineText(ctx, str, W / 2, y, fs, { maxWidth: availP });
        if (lines.length === 2) {
          drawLine(lines[0], cy - fs * 0.68);
          drawLine(lines[1], cy + fs * 0.68);
        } else {
          drawLine(text, cy);
        }
      }

      if (designFooterOn()) {
        ctx.textAlign = "left"; ctx.font = "600 30px " + FONT; ctx.fillStyle = INK;
        const fy = G.footerY;
        /* The footer's own x positions were absolute in a 1000-unit sheet, so
           a wider sheet left the rules stranded mid-page. Expressed as shares
           of W, they land in the same place on every paper. */
        const fx = (u) => Math.round(W * u / 1000);
        ctx.fillText(T.nameLabel, fx(90), fy); ctx.fillText(T.dateLabel, fx(560), fy);
        ctx.strokeStyle = "#9aa3b2"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(fx(200), fy + 16); ctx.lineTo(fx(470), fy + 16);
        ctx.moveTo(fx(670), fy + 16); ctx.lineTo(fx(910), fy + 16); ctx.stroke();
        ctx.textAlign = "center";
      }

      drawCredit(ctx, W, canvasH);
      downloadCanvas(canvas, PNG_PREFIX + "-" + (slugify(fileStem) || "sheet") + ".png", "design");
    });
  }

  // Wire one swatch button group: inject each swatch preview, set the active
  // state, and re-render on click. `state` is the plain object the group
  // drives (e.g. designState / puzzleState) and `field` is its key; `onChange`
  // re-renders whatever preview that state feeds. Generalized (rather than
  // hardcoded to the coloring designer) so other mounts — e.g. the name
  // puzzle maker's border picker — can reuse the exact same swatch UI.
  function wireSwatchGroup(group, field, swatchFor, state, onChange) {
    if (!group) return;
    const buttons = $$(".pt-swatch", group);
    const preset = buttons.filter((b) => b.classList.contains("is-active"))[0] || buttons[0];
    if (preset) state[field] = preset.dataset.value;
    buttons.forEach((b) => {
      const slot = b.querySelector(".pt-swatch-art");
      if (slot) slot.appendChild(swatchFor(b.dataset.value));
      b.setAttribute("aria-checked", b === preset ? "true" : "false");
      b.classList.toggle("is-active", b === preset);
      b.addEventListener("click", () => {
        state[field] = b.dataset.value;
        buttons.forEach((o) => {
          const on = o === b;
          o.classList.toggle("is-active", on);
          o.setAttribute("aria-checked", on ? "true" : "false");
        });
        onChange();
      });
    });
  }

  // Wire a plain label-only button radiogroup (.pt-choice) that drives a
  // designState field. `after` runs after the state changes, before re-render.
  function wireChoiceGroup(group, field, after) {
    if (!group) return;
    const buttons = $$(".pt-choice", group);
    const preset = buttons.filter((b) => b.classList.contains("is-active"))[0] || buttons[0];
    if (preset) designState[field] = preset.dataset.value;
    buttons.forEach((b) => {
      b.setAttribute("aria-checked", b === preset ? "true" : "false");
      b.classList.toggle("is-active", b === preset);
      b.addEventListener("click", () => {
        designState[field] = b.dataset.value;
        buttons.forEach((o) => {
          const on = o === b;
          o.classList.toggle("is-active", on);
          o.setAttribute("aria-checked", on ? "true" : "false");
        });
        if (after) after();
        renderDesignPreview();
      });
    });
  }

  // Show the dot-to-dot options and hide the (irrelevant) letter-fill picker
  // when in dot mode, and vice-versa.
  function syncDesignMode() {
    const dots = designModeIsDots();
    if (el.designDotsOptions) el.designDotsOptions.hidden = !dots;
    if (el.designFillField) el.designFillField.hidden = dots;
  }

  // Longest line the sheet has to render, which is what every budget below
  // is actually about: a two-line sheet is sized by its longer line.
  function designLongestLine() {
    const lines = designLines();
    return lines.length ? Math.max.apply(null, lines.map((x) => [...x].length)) : 0;
  }

  /* The word field carries a visible budget rather than silently truncating
     at maxlength, and the patterned fills switch off past their own tighter
     limit with the page's own sentence saying why. Both numbers are measured
     (see DESIGN_MAX): a control that quietly stops working is the failure
     this whole pass exists to remove. */
  function syncDesignBudget() {
    const used = designLongestLine();
    if (el.designCount) {
      el.designCount.textContent = used + " / " + DESIGN_MAX;
      el.designCount.classList.toggle("is-full", used >= DESIGN_MAX);
    }
    if (!el.designFillGroup) return;
    const gated = used > DESIGN_FILL_MAX;
    if (el.designFillNote) el.designFillNote.hidden = !gated;
    let forced = false;
    $$(".pt-swatch", el.designFillGroup).forEach((b) => {
      const off = gated && b.dataset.value !== "plain";
      b.disabled = off;
      b.classList.toggle("is-disabled", off);
      b.setAttribute("aria-disabled", off ? "true" : "false");
      if (off && b.classList.contains("is-active")) forced = true;
    });
    if (forced) {
      designState.fill = "plain";
      $$(".pt-swatch", el.designFillGroup).forEach((b) => {
        const on = b.dataset.value === "plain";
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-checked", on ? "true" : "false");
      });
    }
  }

  // "One sheet" vs "Whole class" is an audience, not a step: steps 1-3 are
  // the same work for a parent and a teacher, and only the batch is extra.
  // The switch itself is mountAudience()'s, shared with every other roster.
  function designIsClassMode() {
    return !rosterIsOff(el.designRoster);
  }

  /* The strip above the sheet used to read a hardcoded "US Letter", so
     choosing A4 in the print-settings panel left the tool asserting the paper
     the visitor had just changed away from. paperCaption() is the same
     composer the per-character paper preview already uses, built from the
     panel's own localized strings, so the label cannot drift from the setting
     or need a translation of its own. */
  function syncDesignPreviewMeta() {
    if (el.designPreviewMeta) el.designPreviewMeta.textContent = paperCaption();
  }

  function buildDesigner() {
    if (!el.designInput || !el.designPreview) return;
    let timer = null;
    const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(renderDesignPreview, 120); };
    const onWordInput = () => { syncDesignBudget(); schedule(); };
    if (DESIGN.maxChars) el.designInput.setAttribute("maxlength", String(DESIGN_MAX * 2 + 1));
    el.designInput.addEventListener("input", onWordInput);
    if (el.designInput2) el.designInput2.addEventListener("input", onWordInput);
    if (el.designHeading) {
      if (DESIGN.headingMaxChars) {
        el.designHeading.setAttribute("maxlength", String(DESIGN_HEADING_MAX));
        attachCharCount(el.designHeading, DESIGN_HEADING_MAX);
      }
      el.designHeading.addEventListener("input", schedule);
    }
    wireSwatchGroup(el.designFillGroup, "fill", fillSwatchSVG, designState, renderDesignPreview);
    wireSwatchGroup(el.designBorderGroup, "border", borderSwatchSVG, designState, renderDesignPreview);
    // Dot-to-dot mode toggle + difficulty ladder + hint switch (all optional).
    wireChoiceGroup(el.designModeGroup, "mode", syncDesignMode);
    wireChoiceGroup(el.designDensityGroup, "density");
    if (el.designRoster) el.designRoster.addEventListener("input", schedule);
    if (el.designHint) {
      designState.hint = el.designHint.checked;
      el.designHint.addEventListener("change", () => { designState.hint = el.designHint.checked; renderDesignPreview(); });
    }
    [el.designFill, el.designBorder, el.designFooter].forEach((c) => { if (c) c.addEventListener("change", renderDesignPreview); });
    if (el.designPrint) el.designPrint.addEventListener("click", printDesign);
    if (el.designLadder) el.designLadder.addEventListener("click", printDesignLadder);
    if (el.designPng) el.designPng.addEventListener("click", designPNG);
    syncDesignMode();
    syncDesignBudget();
    syncDesignPreviewMeta();
    renderDesignPreview();
  }

  /* ---------------------------------------------------------------
     Section: banner maker
     Type a word/phrase -> a printable letter banner: one pennant flag
     per letter, each with a dashed cut line and two string-hole
     markers. Long phrases don't fit one sheet, so the flags are laid
     out into fixed-size pages (BANNER_PER_PAGE each) in strict reading
     order, and each page break is a real CSS page break — cut and
     string the flags in page order, left-to-right, top-to-bottom, and
     they spell the phrase. bannerPagesNode() is the single primitive
     behind both the live on-screen preview and the printed sheet, and
     the geometry constants below are shared with the Canvas flag
     drawer used for the PNG export, so all three stay in sync.
     Gated on #pt-banner-input + #pt-banner-preview so other pages are
     untouched.
     --------------------------------------------------------------- */

  // 3 columns x 2 rows keeps a page's title + instructions + footer + six
  // flags comfortably inside one US Letter sheet with margin to spare
  // (measured against actual Chromium print output — a 3x3 grid overflowed
  // onto a second physical sheet before its own page-break-after fired).
  const BANNER_COLS = 3, BANNER_ROWS = 2;
  const BANNER_PER_PAGE = BANNER_COLS * BANNER_ROWS;
  const BANNER_DEMO = CFG.bannerDemo || CFG.nameDemo || "HAPPY BIRTHDAY";

  // Flag geometry, in SVG viewBox units — the single source of truth for both
  // the SVG flag (screen + print) and the Canvas flag (PNG export).
  const FLAG_W = 220, FLAG_H = 260;
  const FLAG_TOP = 16, FLAG_LEFT = 16, FLAG_RIGHT = 204;
  const FLAG_APEX_X = 110, FLAG_APEX_Y = 248;
  const FLAG_HOLE_L = [42, 46], FLAG_HOLE_R = [178, 46], FLAG_HOLE_R_PX = 7;
  const FLAG_TEXT_Y = 100, FLAG_TEXT_SIZE = 104;

  function bannerValue() {
    const raw = el.bannerInput ? composed(el.bannerInput.value) : "";
    return (raw && raw.trim()) ? raw.trim().slice(0, 40) : BANNER_DEMO;
  }

  // A phrase -> an ordered list of "cards": one per non-space character
  // (a flag to cut) plus one per space (a gap card — no flag, just a visual
  // placeholder so word breaks stay visible in reading order). Letters are
  // uppercased to match the classic bunting-banner look; digits and
  // punctuation are kept as typed.
  function bannerCards(phraseRaw) {
    const phrase = String(phraseRaw || "").trim().replace(/\s+/g, " ");
    const cards = [];
    let n = 0;
    typedLetters(phrase).forEach((ch) => {
      if (/\s/.test(ch)) { cards.push({ type: "gap" }); return; }
      n++;
      cards.push({ type: "flag", ch: pieceChar(ch), index: n });
    });
    return cards;
  }

  function bannerFlagTotal(cards) {
    return cards.reduce((sum, c) => sum + (c.type === "flag" ? 1 : 0), 0);
  }

  // Chunk cards into fixed-size pages, in order — this (not organic CSS
  // reflow) is what guarantees each printed sheet holds an exact, predictable
  // run of the phrase, so assembly order is never in doubt.
  function bannerPages(cards) {
    const pages = [];
    for (let i = 0; i < cards.length; i += BANNER_PER_PAGE) pages.push(cards.slice(i, i + BANNER_PER_PAGE));
    return pages.length ? pages : [[]];
  }

  /* The one letter size a banner is set in, in viewBox units. A pennant
     narrows downwards, so a wide letter (W, M) at FLAG_TEXT_SIZE crossed its
     dashed cut lines. Every flag takes the size the widest one needs, so the
     letters stay level with each other across the string. */
  const FLAG_TEXT_GAP = 8;        // clear of the cut line, viewBox units
  function flagTextSize(cards) {
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.font = "800 " + FLAG_TEXT_SIZE + "px " + FONT;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const taper = (FLAG_RIGHT - FLAG_LEFT) / 2 / (FLAG_APEX_Y - FLAG_TOP); // half width lost per unit down
    const room = taper * (FLAG_APEX_Y - FLAG_TEXT_Y) - FLAG_TEXT_GAP;
    let scale = 1;
    cards.forEach((card) => {
      if (card.type !== "flag") return;
      const m = ctx.measureText(card.ch);
      const half = Math.max(m.actualBoundingBoxLeft || 0, m.actualBoundingBoxRight || 0);
      const need = half + taper * Math.max(0, m.actualBoundingBoxDescent || 0);
      if (need > 0) scale = Math.min(scale, room / need);
    });
    return Math.floor(FLAG_TEXT_SIZE * scale);
  }

  // One flag: a dashed-outline pennant with two dashed string-hole markers
  // near the top corners and the letter set in the wide part of the flag.
  function flagSVG(ch, size) {
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 " + FLAG_W + " " + FLAG_H);
    svg.setAttribute("class", "pt-banner-flag");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", T.bannerFlag + " " + ch);

    const shape = document.createElementNS(SVGNS, "polygon");
    shape.setAttribute("points", FLAG_LEFT + "," + FLAG_TOP + " " + FLAG_RIGHT + "," + FLAG_TOP + " " + FLAG_APEX_X + "," + FLAG_APEX_Y);
    shape.setAttribute("fill", "#ffffff");
    shape.setAttribute("stroke", INK);
    shape.setAttribute("stroke-width", "3");
    shape.setAttribute("stroke-dasharray", "10 7");
    shape.setAttribute("stroke-linejoin", "round");
    svg.appendChild(shape);

    [FLAG_HOLE_L, FLAG_HOLE_R].forEach((pt) => {
      const hole = document.createElementNS(SVGNS, "circle");
      hole.setAttribute("cx", String(pt[0]));
      hole.setAttribute("cy", String(pt[1]));
      hole.setAttribute("r", String(FLAG_HOLE_R_PX));
      hole.setAttribute("fill", "none");
      hole.setAttribute("stroke", INK);
      hole.setAttribute("stroke-width", "2.5");
      hole.setAttribute("stroke-dasharray", "3 4");
      svg.appendChild(hole);
    });

    const text = document.createElementNS(SVGNS, "text");
    text.setAttribute("x", String(FLAG_W / 2));
    text.setAttribute("y", String(FLAG_TEXT_Y));
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("dominant-baseline", "central");
    text.setAttribute("font-family", FONT);
    text.setAttribute("font-weight", "800");
    text.setAttribute("font-size", String(size));
    text.setAttribute("fill", INK);
    text.textContent = ch;
    svg.appendChild(text);
    return svg;
  }

  // The whole banner as paginated page nodes — used identically for the live
  // preview and the printed sheet, so what you see is exactly what prints.
  function bannerPagesNode(phraseRaw) {
    const phrase = phraseRaw || BANNER_DEMO;
    const cards = bannerCards(phrase);
    const total = bannerFlagTotal(cards);
    const pages = bannerPages(cards);
    const size = flagTextSize(cards);
    const root = document.createElement("div");
    root.className = "pt-banner-pages";
    pages.forEach((pageCards, pi) => {
      const page = document.createElement("div");
      page.className = "pt-banner-page";

      const head = document.createElement("div");
      head.className = "pt-banner-page-head";
      const title = document.createElement("p");
      title.className = "pt-banner-page-title";
      const own = withName(moreTitle("word"), "");
      title.textContent = (own ? own + " \u00b7 " : phrase.toLocaleUpperCase(CASE_LOCALE) + " — " + T.bannerFlagsLabel + " — ") +
        T.pageCount.one + " " + (pi + 1) + " " + T.ofWord + " " + pages.length;
      head.appendChild(title);
      if (pi === 0) {
        const instr = document.createElement("p");
        instr.className = "pt-banner-instructions";
        instr.textContent = T.bannerInstr;
        head.appendChild(instr);
      }
      page.appendChild(head);

      const grid = document.createElement("div");
      grid.className = "pt-banner-grid";
      pageCards.forEach((card) => {
        if (card.type === "gap") {
          const gap = document.createElement("div");
          gap.className = "pt-banner-gap";
          const label = document.createElement("span");
          label.textContent = T.space;
          gap.appendChild(label);
          grid.appendChild(gap);
          return;
        }
        const cell = document.createElement("div");
        cell.className = "pt-banner-cell";
        const idx = document.createElement("span");
        idx.className = "pt-banner-index";
        idx.textContent = card.index + " / " + total;
        cell.appendChild(idx);
        cell.appendChild(flagSVG(card.ch, size));
        grid.appendChild(cell);
      });
      page.appendChild(grid);

      // No credit line of its own: attachCredit() adds the one with the QR.
      if (moreFooterOn("word", false)) page.appendChild(nameDateRow());

      root.appendChild(page);
    });
    return root;
  }

  function renderBannerPreview() {
    if (!el.bannerPreview) return;
    const phrase = bannerValue();
    const cards = bannerCards(phrase);
    const total = bannerFlagTotal(cards);
    const pages = bannerPages(cards);
    el.bannerPreview.innerHTML = "";
    el.bannerPreview.appendChild(bannerPagesNode(phrase));
    syncBannerMeta(total, pages.length);
    // The letter size is measured, so measure again once the face has arrived.
    const face = "800 " + FLAG_TEXT_SIZE + "px " + FONT;
    const letters = cards.map((c) => c.ch || "").join("");
    if (document.fonts && document.fonts.check && !document.fonts.check(face, letters)) {
      document.fonts.load(face, letters).then((got) => { if (got.length) renderBannerPreview(); }).catch(() => {});
    }
  }
  /* The line under the banner names the paper the PDF is written on. It
     printed T.usLetter, a constant, so after choosing A4 or landscape it still
     read "US Letter", in English on the Polish page. It now names the live
     paper and orientation the way the letter-set summary does, from strings
     the print panel already ships in every language, and the panel repaints it. */
  let bannerCounts = null;
  function syncBannerMeta(total, pageCount) {
    if (!el.bannerMeta) return;
    if (total != null) bannerCounts = { total: total, pages: pageCount };
    if (!bannerCounts) return;
    const paper = PP && PP.paperLabel ? PP.paperLabel() : T.usLetter;
    const orient = printPrefs.orient === "landscape" ? PO.landscape : PO.portrait;
    el.bannerMeta.textContent = [
      bannerCounts.total + " " + plural(bannerCounts.total, T.flagCount),
      bannerCounts.pages + " " + plural(bannerCounts.pages, T.pageCount),
      paper, orient
    ].filter(Boolean).join(" · ");
  }

  function printBanner() {
    printWrap("", bannerPagesNode(bannerValue()), "banner");
  }

  // Canvas equivalent of flagSVG, scaled from the same geometry constants —
  // used only for the PNG export (a single continuous strip; PNG has no
  // concept of pages, so it is not paginated the way print is).
  function drawFlagCanvas(ctx, x, y, w, ch, size) {
    const s = w / FLAG_W;
    const leftX = x + FLAG_LEFT * s, rightX = x + FLAG_RIGHT * s, apexX = x + FLAG_APEX_X * s;
    const topY = y + FLAG_TOP * s, apexY = y + FLAG_APEX_Y * s;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(leftX, topY);
    ctx.lineTo(rightX, topY);
    ctx.lineTo(apexX, apexY);
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1.5, 3 * s);
    ctx.strokeStyle = INK;
    ctx.setLineDash([10 * s, 7 * s]);
    ctx.stroke();

    [FLAG_HOLE_L, FLAG_HOLE_R].forEach((pt) => {
      ctx.beginPath();
      ctx.setLineDash([3 * s, 4 * s]);
      ctx.lineWidth = Math.max(1, 2.5 * s);
      ctx.strokeStyle = INK;
      ctx.arc(x + pt[0] * s, y + pt[1] * s, FLAG_HOLE_R_PX * s, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "800 " + Math.round(size * s) + "px " + FONT;
    ctx.fillText(ch, x + (FLAG_W / 2) * s, y + FLAG_TEXT_Y * s);
    ctx.restore();
  }

  function bannerPNG(phraseRaw) {
    const phrase = phraseRaw || BANNER_DEMO;
    const cards = bannerCards(phrase);
    if (!cards.length) return;
    withFont(() => {
      const flagW = 260, gapW = 130, gap = 22, pad = 60;
      const flagH = Math.round(flagW * (FLAG_H / FLAG_W));
      const widths = cards.map((c) => (c.type === "flag" ? flagW : gapW));
      const flagsW = Math.round(pad * 2 + widths.reduce((a, b) => a + b, 0) + gap * (cards.length - 1));
      // A one-letter strip is narrower than the credit URL, which was cut off.
      const totalW = Math.max(flagsW, PNG_CREDIT_MIN_W);
      // The QR sits in the bottom-right corner, so it gets a band of its own
      // under the flags instead of covering the last one.
      const height = flagH + pad + PNG_CREDIT_BAND;
      const size = flagTextSize(cards);
      const canvas = document.createElement("canvas");
      canvas.width = totalW; canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, totalW, height);

      let x = pad + (totalW - flagsW) / 2;
      cards.forEach((card, i) => {
        const w = widths[i];
        if (card.type === "flag") {
          drawFlagCanvas(ctx, x, pad, flagW, card.ch, size);
        } else {
          ctx.save();
          ctx.strokeStyle = "#c3c9d6";
          ctx.setLineDash([6, 6]);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x + w / 2, pad + flagH * 0.15);
          ctx.lineTo(x + w / 2, pad + flagH * 0.75);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = "#94a3b8";
          ctx.font = "600 20px " + FONT;
          ctx.textAlign = "center";
          ctx.fillText(T.space, x + w / 2, pad + flagH + 30);
          ctx.restore();
        }
        x += w + gap;
      });
      drawCredit(ctx, totalW, height);
      downloadCanvas(canvas, [PNG_PREFIX, slugify(phrase)].filter(Boolean).join("-") + ".png", "banner");
    });
  }

  function buildBanner() {
    if (!el.bannerInput || !el.bannerPreview) return;
    let timer = null;
    el.bannerInput.addEventListener("input", () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(renderBannerPreview, 120);
    });
    if (el.bannerPrint) el.bannerPrint.addEventListener("click", printBanner);
    if (el.bannerPng) el.bannerPng.addEventListener("click", () => bannerPNG(bannerValue()));
    renderBannerPreview();
  }

  /* ---------------------------------------------------------------
     Section: name puzzle maker
     Type a name -> each letter becomes a big outline "puzzle piece" in a
     row, with a dashed cut line between every pair of pieces, an optional
     custom heading, an optional Name/Date footer line, and an optional
     decorative shape-frame border. The border reuses the exact BORDER_SETS /
     addBorderRow / borderSwatchSVG primitives the coloring-sheet designer
     already ships — no second border system. Letters reuse outlineSVG(ch),
     the same per-character primitive buildAlphabetGrid lays out in a grid,
     just arranged in a single row here. Gated on #pt-puzzle-input +
     #pt-puzzle-preview so other pages are untouched.
     --------------------------------------------------------------- */

  const PUZZLE_DEMO = CFG.puzzleDemo || CFG.nameDemo || "Alex";
  const puzzleState = { border: "none" };

  function puzzleValue() {
    const raw = el.puzzleInput ? composed(el.puzzleInput.value) : "";
    return (raw && raw.trim()) ? raw.trim().slice(0, 20) : PUZZLE_DEMO;
  }
  function puzzleHeadingText() {
    return el.puzzleHeading ? composed(el.puzzleHeading.value).trim().slice(0, 48) : "";
  }
  function puzzleBorderKey() {
    return el.puzzleBorderGroup ? puzzleState.border : "none";
  }
  function puzzleBorderSym() {
    return BORDER_SETS[puzzleBorderKey()] || "";
  }
  function puzzleFooterOn() {
    return !!(el.puzzleFooter && el.puzzleFooter.checked);
  }

  // One row of symbols reusing the coloring designer's own border primitive
  // (addBorderRow draws across a fixed 0..1000 viewBox, so a dedicated
  // 1000x60 strip drops straight in).
  function puzzleBorderStripSVG(symbols) {
    const svg = svgMake("svg", { viewBox: "0 0 1000 60", class: "pt-puzzle-border-strip", "aria-hidden": "true" });
    addBorderRow(svg, symbols, 40);
    return svg;
  }

  function puzzleFooterRow() {
    const row = document.createElement("div");
    row.className = "pt-puzzle-footer-row";
    const field = (label) => {
      const f = document.createElement("span");
      f.className = "pt-puzzle-footer-field";
      const l = document.createElement("span");
      l.textContent = label;
      const line = document.createElement("span");
      line.className = "pt-puzzle-footer-line";
      f.appendChild(l); f.appendChild(line);
      return f;
    };
    row.appendChild(field(T.nameLabel));
    row.appendChild(field(T.dateLabel));
    return row;
  }

  // The row of cut-apart letter pieces. Each non-space character becomes an
  // outlineSVG(ch) piece with a dashed cut line on its trailing edge (pure
  // CSS border, so it prints identically to the screen preview); spaces
  // become a narrower gap column with no piece and no cut line. Column
  // widths are set directly (not via a CSS custom property + repeat()) so
  // any letter count — 3 or 13 — always fits the sheet width; long names
  // just render smaller pieces instead of overflowing.
  function puzzleRowNode(word) {
    const row = document.createElement("div");
    row.className = "pt-puzzle-row";
    // Set both ways: a Latin name on a right-to-left page still reads from the left.
    row.dir = readsRightToLeft(word) ? "rtl" : "ltr";
    const cols = [];
    typedLetters(word).forEach((rawCh) => {
      if (rawCh === " ") {
        const gap = document.createElement("div");
        gap.className = "pt-puzzle-gap";
        row.appendChild(gap);
        cols.push("0.6fr");
        return;
      }
      const ch = pieceChar(rawCh);
      const piece = document.createElement("div");
      piece.className = "pt-puzzle-piece";
      piece.appendChild(outlineSVG(ch));
      row.appendChild(piece);
      cols.push("1fr");
    });
    row.style.gridTemplateColumns = cols.join(" ");
    return row;
  }

  // The whole puzzle as one DOM sheet — the single primitive behind both the
  // live preview and the printed page, so what's on screen is what prints.
  // `wordOverride` lets the class-set print path build one puzzle per roster
  // name; a typed heading (if any) applies to every sheet, while the default
  // heading stays per-name.
  function puzzleSheetNode(wordOverride) {
    const word = wordOverride != null ? String(wordOverride).slice(0, 20) : puzzleValue();
    const heading = puzzleHeadingText();
    const strip = puzzleBorderSym().split(" ").filter(Boolean);
    const footer = puzzleFooterOn();

    const sheet = document.createElement("div");
    sheet.className = "pt-puzzle-sheet";

    if (strip.length) sheet.appendChild(puzzleBorderStripSVG(strip));

    const h = document.createElement("h3");
    h.className = "pt-puzzle-heading-text";
    h.textContent = withName(heading, word) || withName(T.puzzleTitle, word);
    sheet.appendChild(h);

    sheet.appendChild(puzzleRowNode(word));

    const cap = document.createElement("p");
    cap.className = "pt-puzzle-caption";
    cap.textContent = T.puzzleCut;
    sheet.appendChild(cap);

    if (footer) sheet.appendChild(puzzleFooterRow());
    if (strip.length) sheet.appendChild(puzzleBorderStripSVG(strip));

    /* No credit line inside the sheet, for the reason designSheetSVG already
       records: attachCredit() puts the real one on every printed page unit,
       as the page path plus the same URL as a QR, and the PDF lays a /Link
       annotation over that block. Carrying both printed the address twice on
       one sheet -- once under the cut instruction and again beside the QR at
       the foot of the page. The block is the one that scans, so this is the
       copy that goes. Audit 2026-09-17, R-015; same treatment the design
       sheet had on 2026-09-13, applied to the surface that was missed.

       The PNG export is a different artifact and draws its own credit
       (puzzlePNG), which is why nothing about that path changes here. */
    return sheet;
  }

  function renderPuzzlePreview() {
    if (!el.puzzlePreview) return;
    el.puzzlePreview.innerHTML = "";
    el.puzzlePreview.appendChild(puzzleSheetNode());
  }

  function printPuzzle() {
    const holder = document.createElement("div");
    holder.className = "pt-puzzle-print-holder";
    const names = rosterNames(el.puzzleRoster);
    if (names.length >= 2) {
      holder.classList.add("pt-class-set");
      appendSheetPages(holder, names, (n) => puzzleSheetNode(n));
      printWrap("", holder, "puzzle");
      return;
    }
    holder.appendChild(sheetPageNode(puzzleSheetNode()));
    printWrap("", holder, "puzzle");
  }

  // Word -> wide PNG mirroring the sheet: border strips, heading, a row of
  // outlined letter pieces with dashed cut lines between them, and an
  // optional Name/Date footer. Canvas has no CSS grid, so column widths and
  // cut-line x-positions are computed with the same weighting (space = 0.6,
  // letter = 1) as puzzleRowNode's grid-template-columns.
  function puzzlePNG() {
    const word = puzzleValue();
    const heading = puzzleHeadingText();
    const strip = puzzleBorderSym().split(" ").filter(Boolean);
    const footer = puzzleFooterOn();
    withFont(() => {
      const chars = typedLetters(word);
      const W = Math.max(1000, chars.length * 140 + 240);
      const H = 900;
      const pad = 70;
      // Same as the coloring sheet: the puzzle keeps its own geometry and the
      // canvas is taller by the credit strip, so the QR has somewhere to sit
      // that is not on top of the Name and Date rules.
      const canvasH = H + PNG_CREDIT_BAND;
      const canvas = document.createElement("canvas");
      canvas.width = W; canvas.height = canvasH;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, canvasH);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";

      if (strip.length) {
        const count = 11, gap = (W - 120) / (count - 1);
        ctx.font = "34px " + FONT; ctx.fillStyle = "#c8ccd6";
        for (let i = 0; i < count; i++) {
          ctx.fillText(strip[i % strip.length], 60 + i * gap, 60);
          ctx.fillText(strip[i % strip.length], 60 + i * gap, H - 40);
        }
      }

      ctx.font = "700 48px " + FONT;
      ctx.fillStyle = INK;
      ctx.fillText(withName(heading, word) || withName(T.puzzleTitle, word), W / 2, 130);

      const rowTop = 190, rowBottom = 620, rowH = rowBottom - rowTop;
      const availW = W - pad * 2;
      const weights = chars.map((c) => (c === " " ? 0.6 : 1));
      const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
      const rtl = readsRightToLeft(word);
      let used = 0;
      const boundaries = [];
      chars.forEach((rawCh, i) => {
        const w = availW * (weights[i] / totalWeight);
        const x = rtl ? W - pad - used - w : pad + used;
        if (rawCh !== " ") {
          const ch = pieceChar(rawCh);
          const cx = x + w / 2, cy = rowTop + rowH / 2;
          const fs = Math.min(rowH * 0.8, w * 0.85);
          ctx.font = FONT_WEIGHT + " " + Math.round(fs) + "px " + FONT;
          paintOutlineText(ctx, ch, cx, cy, fs);
          if (used > 0) boundaries.push(rtl ? x + w : x);
        }
        used += w;
      });
      ctx.setLineDash([12, 10]);
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 3;
      boundaries.forEach((bx) => {
        ctx.beginPath();
        ctx.moveTo(bx, rowTop); ctx.lineTo(bx, rowBottom); ctx.stroke();
      });
      ctx.setLineDash([]);

      if (footer) {
        ctx.textAlign = "left";
        ctx.font = "600 30px " + FONT;
        ctx.fillStyle = INK;
        const fy = 700;
        ctx.fillText(T.nameLabel, pad, fy);
        ctx.fillText(T.dateLabel, W / 2 + 40, fy);
        ctx.strokeStyle = "#9aa3b2"; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pad + 110, fy + 12); ctx.lineTo(W / 2 - 40, fy + 12);
        ctx.moveTo(W / 2 + 150, fy + 12); ctx.lineTo(W - pad, fy + 12);
        ctx.stroke();
        ctx.textAlign = "center";
      }

      drawCredit(ctx, W, canvasH);

      downloadCanvas(canvas, [PNG_PREFIX, slugify(word)].filter(Boolean).join("-") + ".png", "puzzle");
    });
  }

  function buildPuzzle() {
    if (!el.puzzleInput || !el.puzzlePreview) return;
    let timer = null;
    const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(renderPuzzlePreview, 120); };
    el.puzzleInput.addEventListener("input", schedule);
    if (el.puzzleHeading) el.puzzleHeading.addEventListener("input", schedule);
    if (el.puzzleFooter) el.puzzleFooter.addEventListener("change", renderPuzzlePreview);
    wireSwatchGroup(el.puzzleBorderGroup, "border", borderSwatchSVG, puzzleState, renderPuzzlePreview);
    if (el.puzzlePrint) el.puzzlePrint.addEventListener("click", printPuzzle);
    if (el.puzzlePng) el.puzzlePng.addEventListener("click", puzzlePNG);
    renderPuzzlePreview();
  }

  /* ---------------------------------------------------------------
     Section: word search maker
     A teacher pastes her own spelling list and gets one grid — or, with a
     class roster, ONE DIFFERENT GRID PER CHILD from the same list, so
     neighbours cannot copy. That last part is the whole reason this page
     exists; every competitor found offers the grid and none offers the batch.

     Almost nothing here is new machinery. The roster, its per-device memory,
     N-up, multi-page printing, the PDF writer, the QR credit and the sheet-cost
     line were all already shipped and are simply composed: the roster stops
     meaning "one sheet per name" and starts meaning "one SEED per name", which
     is the same loop pointed at a different output.

     The grid itself is js/printables/wordSearch.js — pure, seeded and tested
     (wordSearch.test.js), because a clue list naming a word the grid does not
     contain is an unsolvable sheet that looks exactly like a solvable one.

     No canvas painter. printWrap's pngFromWrap() rasterises this same DOM, so
     the PNG cannot drift from the printed page — see the comment there.

     Gated on #pt-search-input + #pt-search-preview, so no other page changes.
     --------------------------------------------------------------- */

  const SEARCH_DEMO = CFG.searchDemo
    || "because\nfriend\npeople\nschool\nwater\nthere\nwhich\nwould\ncould\nabout";
  /* size 0 is "fit the list" (gridSize()); large caps the grid so the
     letters print big, and is kept separate from difficulty so a hard puzzle
     can also be a readable one. variant is "New layout": 0 is the grid this
     page has always produced, so every reprint from before it existed still
     matches, and any other number reproduces from a link. */
  const searchState = { level: "medium", size: 0, large: false, variant: 0 };
  const LARGE_PRINT_MAX = 12;

  /* The puzzle tools present three rungs, where the tracing family presents
     five. Both read the same trailing-number roster syntax, so the number a
     line carries is clamped to the ladder the page actually shows: rosterEntries
     takes the rung count rather than assuming the tracing one, and a line whose
     number falls outside it keeps the picker's level instead of being silently
     re-ranked. One parser, two ladders -- a second copy would drift from the
     first, which is the failure this file already documents. */
  const PUZZLE_LEVELS = ["easy", "medium", "hard"];
  function puzzleLevelKey(entry, fallback) {
    return (entry && entry.level) ? PUZZLE_LEVELS[entry.level - 1] : fallback;
  }

  let wsWarned = false;
  function wordSearchModule() {
    const ns = window.UltraTextGen && window.UltraTextGen.wordList && window.UltraTextGen.wordSearch;
    if (!ns && !wsWarned) {
      wsWarned = true;
      console.warn("[printables] js/printables/wordSearch.js has not loaded; the grid cannot be built.");
    }
    return ns || null;
  }
  /* The three word-list tools read a paste through one parser,
     js/printables/wordList.js, which each builder calls at run time. It is
     inserted ahead of the builder with async off: dynamically inserted
     scripts with async = false run in insertion order, so the parser is
     always there before the first build, without a second round trip.

     A tag that failed is taken out of <head> again, so the next preview or
     print asks for the file afresh; left in place it stopped every later
     attempt until a reload. Waiting prints are dropped with it, so a retry
     that succeeds does not open one dialog per earlier click. */
  function dropFailedModule(sc, src) {
    sc.remove();
    spPuzzleWaiters.length = 0;
    console.warn("[printables] " + src + " failed to load.");
  }
  function loadWordListParser() {
    if (window.UltraTextGen && window.UltraTextGen.wordList) return;
    if (document.querySelector("script[data-pt-wordlist]")) return;
    const sc = document.createElement("script");
    sc.src = "/js/printables/wordList.js";
    sc.async = false;
    sc.setAttribute("data-pt-wordlist", "");
    sc.onload = () => {
      const U = window.UltraTextGen || {};
      if (U.wordSearch) renderSearchPreview();
      if (U.crossword) { renderCwPreview(); renderScPreview(); }
      renderSpPreview();
    };
    sc.onerror = () => dropFailedModule(sc, "js/printables/wordList.js");
    document.head.appendChild(sc);
  }
  function loadWordSearchModule() {
    if (!el.searchInput || !el.searchPreview) return;
    loadWordListParser();
    if (window.UltraTextGen && window.UltraTextGen.wordSearch) return;
    if (document.querySelector("script[data-pt-wordsearch]")) return;
    const sc = document.createElement("script");
    sc.src = "/js/printables/wordSearch.js";
    sc.async = false;
    sc.setAttribute("data-pt-wordsearch", "");
    sc.onload = () => { renderSearchPreview(); };
    sc.onerror = () => dropFailedModule(sc, "js/printables/wordSearch.js");
    document.head.appendChild(sc);
  }

  function searchWordsText() {
    const raw = el.searchInput ? el.searchInput.value : "";
    return (raw && raw.trim()) ? raw : SEARCH_DEMO;
  }
  function searchHeadingText() {
    return el.searchHeading ? composed(el.searchHeading.value).trim().slice(0, 48) : "";
  }
  function searchAnswerOn() {
    return !!(el.searchAnswer && el.searchAnswer.checked);
  }

  /* One grid. `seed` is what makes two children's sheets differ — a name from
     the roster, or the word list itself when there is no roster, so the
     preview is stable while the visitor types options rather than words. */
  function searchBuild(seed, level) {
    const ns = wordSearchModule();
    if (!ns) return null;
    const text = searchWordsText();
    const base = seed || text;
    return ns.build({
      words: text, level: level || searchState.level,
      seed: searchState.variant ? base + "#" + searchState.variant : base,
      size: searchState.size || undefined,
      maxSize: searchState.large ? LARGE_PRINT_MAX : undefined,
      fold: FOLD_GRID
    });
  }

  // A list of only emoji or punctuation places no word: there is no puzzle to
  // show, print or download, only the note saying what was skipped.
  function searchHasPuzzle(built) {
    return !!built && built.words.some((w) => w.placed);
  }

  function searchGridNode(built, showAnswer) {
    const grid = document.createElement("div");
    grid.className = "pt-search-grid" + (showAnswer ? " is-answer" : "");
    grid.style.setProperty("--pt-search-cols", String(built.size));
    /* role="img" with a label, deliberately. A word search is a visual puzzle
       and cannot be solved from a linear reading, so announcing 484 random
       letters one by one is hostile rather than accessible. The clue list
       below is the page's real content and is fully readable. */
    grid.setAttribute("role", "img");
    grid.setAttribute("aria-label",
      T.wordSearch.gridOf + ", " + built.size + " " + T.wordSearch.lettersBy + " " + built.size);
    for (let r = 0; r < built.size; r++) {
      for (let c = 0; c < built.size; c++) {
        const cell = document.createElement("span");
        cell.className = "pt-search-cell";
        if (showAnswer && !built.solution[r][c]) cell.classList.add("is-fill");
        cell.textContent = built.grid[r][c];
        grid.appendChild(cell);
      }
    }
    return grid;
  }

  function searchWordListNode(built) {
    const list = document.createElement("ul");
    list.className = "pt-search-words";
    built.words.forEach((w) => {
      if (!w.placed) return;
      const li = document.createElement("li");
      li.textContent = w.display;
      list.appendChild(li);
    });
    return list;
  }

  /* The whole sheet as one DOM node — the single primitive behind the live
     preview, the print, the PDF and the PNG, so what is on screen is what
     prints. `seedName` is the child this copy belongs to. */
  function searchSheetNode(seedName, showAnswer, level) {
    const built = searchBuild(seedName, level);
    const sheet = document.createElement("div");
    sheet.className = "pt-search-sheet" + (searchState.large ? " is-large" : "");
    if (!searchHasPuzzle(built)) return sheet;

    const h = document.createElement("h3");
    h.className = "pt-search-heading-text";
    const title = searchHeadingText() || T.wordSearch.heading;
    h.textContent = title.indexOf(NAME_TOKEN) !== -1
      ? withName(title, seedName || "")
      : (seedName ? title + " " + T.wordSearch.forWhom + " " + seedName : title);
    if (showAnswer) h.textContent += " · " + T.wordSearch.answerKey;
    sheet.appendChild(h);

    sheet.appendChild(searchGridNode(built, showAnswer));

    const placed = built.words.filter((w) => w.placed).length;
    const note = document.createElement("p");
    note.className = "pt-search-note";
    /* Polish counts with case endings ("12 słów", "3 słowa"), so its strings
       put the number last ("Do znalezienia: 12") and leave wordsWord and colon
       empty; an empty colon must stay empty, hence != null, not ||.
       One placed word printed "Find all 1 words:", so a locale with a
       singular sentence (findOne) uses it, without the count, at one. */
    const findText = placed === 1 && T.wordSearch.findOne
      ? T.wordSearch.findOne
      : T.wordSearch.findAll + " " + placed + " " + T.wordSearch.wordsWord;
    note.textContent = findText.trim()
      + (T.wordSearch.colon != null ? T.wordSearch.colon : ":");
    sheet.appendChild(note);

    sheet.appendChild(searchWordListNode(built));

    if (moreFooterOn("word", true)) sheet.appendChild(footerRow("pt-search-footer-row"));
    return sheet;
  }

  /* What the visitor cannot see from the grid: a word that did not fit. It is
     reported rather than dropped — a list quietly one word short is the same
     class of silent failure the module's own test exists for. */
  function renderSearchMeta(built) {
    if (!el.searchMeta) return;
    const bits = [];
    const puzzle = searchHasPuzzle(built);
    if (!puzzle) bits.push(T.wordSearch.needWords);
    if (built) {
      if (puzzle) {
        const names = rosterNames(el.searchRoster);
        bits.push(names.length >= 2
          ? names.length + " " + T.wordSearch.versions
          : T.wordSearch.oneGrid);
      }
      /* Past the module's word cap the extra entries never reach the grid.
         The roster box takes 60 names and the word list 40, so a class of 49
         pasted here printed "Find all 40 words" with nine children missing
         and nothing on screen saying so. */
      const ns = wordSearchModule();
      const cap = ns && ns.MAX_WORDS;
      if (cap && el.searchInput && el.searchInput.value.trim()) {
        const typed = ns.normalizeWords(el.searchInput.value, FOLD_GRID, Infinity);
        if (typed.length > cap) {
          bits.push(T.wordSearch.overCap.replace("{n}", String(cap)) + " " +
            typed.slice(cap).map((w) => w.display).join(", "));
        }
      }
      if (built.unplaced.length) {
        bits.push(T.wordSearch.tooLong + " " + built.unplaced.map((w) => w.display).join(", "));
        trackEngage("ws_unplaced", searchState.large ? "large" : "standard");
        if (searchState.large && T.wordSearch.largeHint && built.unplaced.some((w) => w.letters.length > built.size)) {
          bits.push(T.wordSearch.largeHint);
        } else if (!searchState.large && T.wordSearch.maxLetters && built.unplaced.some((w) => w.letters.length > built.size)) {
          // Say what would fit, not only what did not (the fix, not just the fault).
          bits.push(T.wordSearch.maxLetters.replace("{n}", String(ns ? ns.MAX_SIZE : built.size)));
        }
      }
      /* What the paste turned into, reported where this locale has the words
         for it (English today). A locale without the strings keeps the
         behaviour it had: nothing about the grid depends on these lines. */
      const W = T.wordSearch;
      if (el.searchInput && el.searchInput.value.trim() && ns && ns.inspectList) {
        const info = ns.inspectList(el.searchInput.value, FOLD_GRID);
        if (W.duplicates && info.duplicates.length) bits.push(W.duplicates + " " + info.duplicates.join(", "));
        if (W.noLetters && info.noLetters.length) bits.push(W.noLetters + " " + info.noLetters.join(", "));
        if (W.oneLetter && info.oneLetter.length) bits.push(W.oneLetter + " " + info.oneLetter.join(", "));
        const amb = (built.ambiguous || []).filter((w) => info.oneLetter.indexOf(w.display) === -1);
        if (W.ambiguous && amb.length) bits.push(W.ambiguous + " " + amb.map((w) => w.display).join(", "));
      }
      if (puzzle) {
        if (W.layout && searchState.variant) bits.push(W.layout.replace("{n}", String(searchState.variant + 1)));
        if (W.sizeIs) bits.push(W.sizeIs.replace(/\{n\}/g, String(built.size)));
      }
    }
    el.searchMeta.textContent = bits.join(" · ");
  }

  function renderSearchPreview() {
    if (!el.searchPreview) return;
    loadWordSearchModule();
    const built = searchBuild(null);
    el.searchPreview.innerHTML = "";
    if (searchHasPuzzle(built)) el.searchPreview.appendChild(searchSheetNode(null, false));
    renderSearchMeta(built);
    updateSheetCost();
  }

  function printSearch() {
    // pngMode is set by the PNG button just before this: clear it, or the next
    // print would be written as a PNG.
    if (!searchHasPuzzle(searchBuild(null))) { pngMode = false; loadWordSearchModule(); return; }
    const holder = document.createElement("div");
    holder.className = "pt-search-print-holder";
    const answer = searchAnswerOn();
    const entries = rosterEntries(el.searchRoster, PUZZLE_LEVELS.length);
    if (entries.length >= 2) {
      // A count bucket only, never a name: class-set use is otherwise
      // indistinguishable from a single sheet in printable_output.
      trackEngage("ws_classset", entries.length <= 10 ? "2-10" : entries.length <= 30 ? "11-30" : "31-60");
      holder.classList.add("pt-class-set");
      /* Each child's puzzle, then — when asked for — every answer key after
         them. The keys are grouped at the end rather than interleaved because
         a teacher prints the stack once and keeps the keys; a key behind each
         child's sheet is a key handed to that child.

         A line carrying its own level gets that grid; a line without one gets
         the picker's. The answer key is built at the same level as the puzzle
         it answers, which is why the level is read per entry in both loops
         rather than once for the job. */
      appendSheetPages(holder, entries, (e) => searchSheetNode(e.name, false, puzzleLevelKey(e, searchState.level)));
      if (answer) appendSheetPages(holder, entries, (e) => searchSheetNode(e.name, true, puzzleLevelKey(e, searchState.level)));
      printWrap("", holder, "word_search");
      return;
    }
    holder.appendChild(sheetPageNode(searchSheetNode(null, false)));
    if (answer) holder.appendChild(sheetPageNode(searchSheetNode(null, true)));
    printWrap("", holder, "word_search");
  }

  /* Every level as one job -- the same word list at easy, medium and hard,
     then each key after the three puzzles when the key is on. The generator
     ladder and the dot-to-dot ladder already did this; the two puzzle makers
     had the three levels and no way to print them together, so a teacher
     differentiating one list for a mixed class printed it three times.

     Each sheet names its level in its heading. The word is the level button's
     own label in this page's markup, so nothing is authored or translated
     here, and a stack that comes off the printer out of order can still be
     sorted. The ladder ignores the roster, as the generator's does: it is one
     list at every level, not one child at every level. */
  function puzzleLevelLabel(group, key) {
    const b = group && group.querySelector('.pt-choice[data-level="' + key + '"]');
    return b ? b.textContent.trim() : key;
  }
  function puzzleLadderPages(holder, group, sheetFor, answer) {
    const levelSheet = (key, showAnswer) => {
      const node = sheetFor(key, showAnswer);
      const h = node.querySelector(".pt-search-heading-text");
      if (h) h.textContent += " \u00b7 " + puzzleLevelLabel(group, key);
      return node;
    };
    appendSheetPages(holder, PUZZLE_LEVELS, (key) => levelSheet(key, false));
    if (answer) appendSheetPages(holder, PUZZLE_LEVELS, (key) => levelSheet(key, true));
  }
  function printSearchLadder() {
    if (!searchHasPuzzle(searchBuild(null))) { loadWordSearchModule(); return; }
    const holder = document.createElement("div");
    holder.className = "pt-search-print-holder pt-class-set";
    puzzleLadderPages(holder, el.searchLevelGroup, (key, ans) => searchSheetNode(null, ans, key), searchAnswerOn());
    printWrap("", holder, "word_search_ladder");
  }

  function wireSearchLevel() {
    const group = el.searchLevelGroup;
    if (!group) return;
    const buttons = $$(".pt-choice", group);
    const paint = () => buttons.forEach((b) => {
      const on = b.dataset.level === searchState.level;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    buttons.forEach((b) => b.addEventListener("click", () => {
      if (!b.dataset.level) return;
      searchState.level = b.dataset.level;
      trackEngage("ws_level", searchState.level);
      paint();
      renderSearchPreview();
    }));
    paint();
  }

  /* Grid size, large print and New layout exist on the English page only;
     every other locale mounts without them and builds exactly as before. */
  function wireSearchOptions() {
    if (el.searchSize) {
      el.searchSize.value = String(searchState.size || 0);
      el.searchSize.addEventListener("change", () => {
        searchState.size = parseInt(el.searchSize.value, 10) || 0;
        trackEngage("ws_size", searchState.size || "auto");
        renderSearchPreview();
      });
    }
    if (el.searchLarge) {
      el.searchLarge.checked = !!searchState.large;
      el.searchLarge.addEventListener("change", () => {
        searchState.large = !!el.searchLarge.checked;
        trackEngage("ws_large", searchState.large ? "on" : "off");
        renderSearchPreview();
      });
    }
    if (el.searchShuffle) {
      el.searchShuffle.addEventListener("click", () => {
        searchState.variant += 1;
        trackEngage("ws_layout", "new");
        renderSearchPreview();
      });
    }
  }

  function buildSearch() {
    if (!el.searchInput || !el.searchPreview) return;
    let timer = null;
    const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(renderSearchPreview, 160); };
    el.searchInput.addEventListener("input", schedule);
    if (el.searchHeading) el.searchHeading.addEventListener("input", schedule);
    if (el.searchRoster) {
      annotateRosterPlaceholder(el.searchRoster, PUZZLE_LEVELS.length);
      el.searchRoster.addEventListener("input", schedule);
    }
    if (el.searchAnswer) el.searchAnswer.addEventListener("change", renderSearchPreview);
    wireSearchLevel();
    wireSearchOptions();
    if (el.searchPrint) el.searchPrint.addEventListener("click", printSearch);
    if (el.searchLadder) el.searchLadder.addEventListener("click", printSearchLadder);
    // The PNG comes from the same DOM the print does (pngFromWrap), so there is
    // no second drawing path to drift.
    if (el.searchPng) el.searchPng.addEventListener("click", () => { pngMode = true; printSearch(); });
    renderSearchPreview();
  }

  /* ---------------------------------------------------------------
     Crossword and word scramble
     ---------------------------------------------------------------
     Two more puzzles over the same word list, and deliberately the same
     shape as the word search above: one seeded builder, one sheet node, one
     print path, and the PNG rasterised from the very DOM that prints so the
     two cannot drift.

     The differentiator is identical too -- a roster gives one sheet per
     child, seeded by their name, so neighbours cannot copy and a reprint
     matches. It is honest about its own limit: a word list whose words share
     almost no letters admits only one crossword, and every seed then returns
     it. The grid varies where the list allows variation, which is why the
     page's copy does not promise more than that.

     The generators are js/printables/wordPuzzles.js -- pure, seeded and
     tested (wordPuzzles.test.js), because a clue naming a word the grid does
     not contain is an unsolvable sheet that looks exactly like a solvable one.

     Gated on their own mount points, so no other page changes.
     --------------------------------------------------------------- */

  const CW_DEMO = CFG.crosswordDemo
    || "island = Land with water all around it\nvalley = The low ground between hills\nharbour = Where ships shelter\ncapital = The city a country governs from\nriver = Water that flows to the sea\ndesert = Land that gets almost no rain";
  const SC_DEMO = CFG.scrambleDemo
    || "because\nfriend\npeople\nschool\nwater\nthere\nwhich\nwould";
  const scrambleState = { level: "medium" };

  let wpWarned = false;
  function puzzleNs(name) {
    const ns = window.UltraTextGen && window.UltraTextGen.wordList && window.UltraTextGen[name];
    if (!ns && !wpWarned) {
      wpWarned = true;
      console.warn("[printables] js/printables/wordPuzzles.js has not loaded; the puzzle cannot be built.");
    }
    return ns || null;
  }
  function loadWordPuzzlesModule() {
    if (!(el.cwInput && el.cwPreview) && !(el.scInput && el.scPreview)) return;
    loadWordListParser();
    if (window.UltraTextGen && window.UltraTextGen.crossword) return;
    if (document.querySelector("script[data-pt-wordpuzzles]")) return;
    const sc = document.createElement("script");
    sc.src = "/js/printables/wordPuzzles.js";
    sc.async = false;
    sc.setAttribute("data-pt-wordpuzzles", "");
    sc.onload = () => { renderCwPreview(); renderScPreview(); };
    sc.onerror = () => dropFailedModule(sc, "js/printables/wordPuzzles.js");
    document.head.appendChild(sc);
  }

  function headingOf(input, fallback) {
    const typed = input ? composed(input.value).trim().slice(0, 48) : "";
    return typed || fallback;
  }
  function sheetTitle(text, seedName, forWhom, showAnswer, answerKey) {
    let out = text.indexOf(NAME_TOKEN) !== -1
      ? withName(text, seedName || "")
      : (seedName ? text + " " + forWhom + " " + seedName : text);
    if (showAnswer) out += " · " + answerKey;
    return out;
  }
  function footerRow(className) {
    const row = document.createElement("div");
    row.className = className;
    [T.nameLabel, T.dateLabel].forEach((label) => {
      const f = document.createElement("span");
      f.className = "pt-search-footer-field";
      const l = document.createElement("span");
      l.textContent = label;
      const line = document.createElement("span");
      line.className = "pt-search-footer-line";
      f.appendChild(l); f.appendChild(line);
      row.appendChild(f);
    });
    return row;
  }

  /* ---- crossword ---- */

  function cwWordsText() {
    const raw = el.cwInput ? el.cwInput.value : "";
    return (raw && raw.trim()) ? raw : CW_DEMO;
  }
  function cwAnswerOn() { return !!(el.cwAnswer && el.cwAnswer.checked); }

  // The crossword ladder's rung count (crossword.LEVELS in wordPuzzles.js),
  // stated here because the roster is parsed before that module may load.
  const CW_ROSTER_LEVELS = 3;

  function cwBuild(seed) {
    const ns = puzzleNs("crossword");
    if (!ns) return null;
    const text = cwWordsText();
    return ns.build({ input: text, seed: seed || text, fold: FOLD_GRID });
  }

  /* The grid is a table of squares: a filled square carries its letter (or,
     on the puzzle copy, nothing but its number) and a blank square is a
     spacer. role="img" for the same reason the word search grid uses it -- a
     crossword is solved visually and reading 200 squares aloud one at a time
     is hostile rather than accessible. The clue list below is the real
     content and is fully readable. */
  function cwGridNode(built, showAnswer, hints) {
    const hinted = Object.create(null);
    (hints || []).forEach((h) => { hinted[h.row + ":" + h.col] = true; });
    const grid = document.createElement("div");
    grid.className = "pt-cw-grid" + (showAnswer ? " is-answer" : "");
    grid.style.setProperty("--pt-cw-cols", String(built.width));
    grid.setAttribute("role", "img");
    grid.setAttribute("aria-label",
      T.crossword.gridOf + ", " + built.width + " " + T.crossword.cellsBy + " " + built.height);
    for (let r = 0; r < built.height; r++) {
      for (let c = 0; c < built.width; c++) {
        const box = document.createElement("span");
        const letter = built.grid[r][c];
        box.className = "pt-cw-cell" + (letter ? "" : " is-blank");
        if (letter) {
          const num = built.numbers[r][c];
          if (num) {
            const n = document.createElement("i");
            n.className = "pt-cw-num";
            n.textContent = String(num);
            box.appendChild(n);
          }
          if (showAnswer || hinted[r + ":" + c]) {
            const g = document.createElement("b");
            g.className = "pt-cw-letter";
            g.textContent = letter;
            box.appendChild(g);
          }
        }
        grid.appendChild(box);
      }
    }
    return grid;
  }

  function cwClueListNode(built, dir, label) {
    const entries = dir === "across" ? built.across : built.down;
    if (!entries.length) return null;
    const wrap = document.createElement("div");
    wrap.className = "pt-cw-clues";
    const h = document.createElement("h4");
    h.className = "pt-cw-clues-title";
    h.textContent = label;
    wrap.appendChild(h);
    const list = document.createElement("ol");
    list.className = "pt-cw-clue-list";
    entries.forEach((e) => {
      const li = document.createElement("li");
      li.value = e.number;
      li.textContent = e.clue ? e.clue : T.crossword.clueBlank;
      const len = document.createElement("span");
      len.className = "pt-cw-len";
      len.textContent = " (" + e.length + ")";
      li.appendChild(len);
      list.appendChild(li);
    });
    wrap.appendChild(list);
    return wrap;
  }

  /* A word bank, but only when the list carried no clues at all. With clues
     it would hand the solver every answer; without them the sheet would be
     unsolvable, and "fill the grid from the bank" is the standard classroom
     format for a spelling list that has no definitions attached. */
  function cwWordBankNode(built, force) {
    if (!force && built.entries.some((e) => e.clue)) return null;
    const wrap = document.createElement("div");
    wrap.className = "pt-cw-bank";
    const h = document.createElement("h4");
    h.className = "pt-cw-clues-title";
    h.textContent = T.crossword.wordBank;
    wrap.appendChild(h);
    const list = document.createElement("ul");
    list.className = "pt-search-words";
    built.words.filter((w) => w.placed).slice()
      .sort((a, b) => a.key.localeCompare(b.key))
      .forEach((w) => {
        const li = document.createElement("li");
        li.textContent = w.display;
        list.appendChild(li);
      });
    wrap.appendChild(list);
    return wrap;
  }

  /* level: a class-set line's own number ("Noah 2"), or null for the sheet the
     tool has always printed. What each level hands the child is
     crossword.help() in wordPuzzles.js, where it is tested. */
  function cwSheetNode(seedName, showAnswer, level) {
    const built = cwBuild(seedName);
    const sheet = document.createElement("div");
    sheet.className = "pt-search-sheet pt-cw-sheet";
    if (!built || !built.entries.length) return sheet;

    const h = document.createElement("h3");
    h.className = "pt-search-heading-text";
    h.textContent = sheetTitle(headingOf(el.cwHeading, T.crossword.heading), seedName,
      T.crossword.forWhom, showAnswer, T.crossword.answerKey);
    sheet.appendChild(h);

    const ns = puzzleNs("crossword");
    const help = (ns && ns.help) ? ns.help(level, built.entries.some((e) => e.clue))
      : { bank: false, firstLetters: false };
    sheet.appendChild(cwGridNode(built, showAnswer,
      help.firstLetters && !showAnswer && ns.hintSquares ? ns.hintSquares(built) : null));

    const bank = cwWordBankNode(built, help.bank);
    if (bank) sheet.appendChild(bank);

    const cols = document.createElement("div");
    cols.className = "pt-cw-clue-cols";
    [["across", T.crossword.across], ["down", T.crossword.down]].forEach((pair) => {
      const node = cwClueListNode(built, pair[0], pair[1]);
      if (node) cols.appendChild(node);
    });
    sheet.appendChild(cols);
    if (moreFooterOn("word", true)) sheet.appendChild(footerRow("pt-search-footer-row"));
    return sheet;
  }

  /* What the visitor cannot see from the grid: a word that would not cross
     anything. Reported rather than dropped, because a list quietly one word
     short is the same silent failure the module's own test exists for. */
  function renderCwMeta(built) {
    if (!el.cwMeta) return;
    const bits = [];
    if (built && built.entries.length) {
      const names = rosterNames(el.cwRoster);
      bits.push(names.length >= 2 ? names.length + " " + T.crossword.versions : T.crossword.oneGrid);
      if (!cwBuildable(built)) bits.push(cwBlockedReason());
      if (built.unplaced.length) {
        bits.push(T.crossword.noFit + " " + built.unplaced.map((w) => w.display).join(", "));
      }
    } else {
      bits.push(T.crossword.needWords);
    }
    el.cwMeta.textContent = bits.join(" · ");
  }

  /* One entry is a strip, not a crossword: a list whose words share no
     letter places its longest word and nothing crosses it, and that exported
     as a single row of squares with one clue. Download stays off until a
     second word crosses, and the meta line says why. The English reason is
     its own string; a locale block without one gives its own needWords
     ("type a few words that share some letters"), which is the same reason in
     that page's language, so no locale page shows English. */
  function cwBuildable(built) {
    return !!(built && built.entries.length >= 2);
  }
  function cwBlockedReason() {
    return T.crossword.needCross || T.crossword.needWords;
  }
  function syncCwActions(built) {
    const off = !cwBuildable(built);
    [el.cwPrint, el.cwPng].forEach((b) => {
      if (!b) return;
      b.disabled = off;
      b.setAttribute("aria-disabled", off ? "true" : "false");
      if (off) {
        b.title = cwBlockedReason();
        if (el.cwMeta) b.setAttribute("aria-describedby", el.cwMeta.id);
      } else {
        b.removeAttribute("title");
        b.removeAttribute("aria-describedby");
      }
    });
  }

  function renderCwPreview() {
    if (!el.cwPreview) return;
    loadWordPuzzlesModule();
    const built = cwBuild(null);
    el.cwPreview.innerHTML = "";
    if (built && built.entries.length) el.cwPreview.appendChild(cwSheetNode(null, false));
    renderCwMeta(built);
    syncCwActions(built);
    updateSheetCost();
  }

  function printCrossword() {
    if (!cwBuildable(cwBuild(null))) { pngMode = false; renderCwPreview(); return; }
    const holder = document.createElement("div");
    holder.className = "pt-search-print-holder";
    const answer = cwAnswerOn();
    const entries = rosterEntries(el.cwRoster, CW_ROSTER_LEVELS);
    if (entries.length >= 2) {
      holder.classList.add("pt-class-set");
      /* Keys grouped after the whole class, not behind each child: a teacher
         prints the stack once and keeps the keys, and a key behind a child's
         sheet is a key handed to that child. A line carrying its own number
         ("Noah 1") gets that much help; a bare line gets the sheet as it
         always printed. The key is built at the child's level too, so a
         level-2 key carries the bank the child's sheet had. */
      appendSheetPages(holder, entries, (e) => cwSheetNode(e.name, false, e.level));
      if (answer) appendSheetPages(holder, entries, (e) => cwSheetNode(e.name, true, e.level));
      printWrap("", holder, "crossword");
      return;
    }
    holder.appendChild(sheetPageNode(cwSheetNode(null, false)));
    if (answer) holder.appendChild(sheetPageNode(cwSheetNode(null, true)));
    printWrap("", holder, "crossword");
  }

  function buildCrosswordSurface() {
    if (!el.cwInput || !el.cwPreview) return;
    let timer = null;
    const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(renderCwPreview, 160); };
    el.cwInput.addEventListener("input", schedule);
    if (el.cwHeading) el.cwHeading.addEventListener("input", schedule);
    if (el.cwRoster) {
      annotateRosterPlaceholder(el.cwRoster, CW_ROSTER_LEVELS);
      el.cwRoster.addEventListener("input", schedule);
    }
    if (el.cwAnswer) el.cwAnswer.addEventListener("change", renderCwPreview);
    if (el.cwPrint) el.cwPrint.addEventListener("click", printCrossword);
    if (el.cwPng) el.cwPng.addEventListener("click", () => { pngMode = true; printCrossword(); });
    renderCwPreview();
  }

  /* ---- word scramble ---- */

  function scWordsText() {
    const raw = el.scInput ? el.scInput.value : "";
    return (raw && raw.trim()) ? raw : SC_DEMO;
  }
  function scAnswerOn() { return !!(el.scAnswer && el.scAnswer.checked); }
  function scHintOn() { return !!(el.scHint && el.scHint.checked); }

  function scBuild(seed, level) {
    const ns = puzzleNs("wordScramble");
    if (!ns) return null;
    const text = scWordsText();
    return ns.build({ input: text, level: level || scrambleState.level, seed: seed || text });
  }

  function scListNode(built, showAnswer) {
    const list = document.createElement("ol");
    list.className = "pt-sc-list";
    built.words.forEach((w) => {
      const li = document.createElement("li");
      li.className = "pt-sc-item";

      const puzzle = document.createElement("span");
      puzzle.className = "pt-sc-scrambled";
      /* Spaced letters, not a run. A scramble printed as one word reads as a
         misspelling; spacing the letters is what makes it read as loose tiles
         to rearrange, and it is how every paper worksheet sets it. */
      puzzle.textContent = w.scrambled.join(" ");
      li.appendChild(puzzle);

      if (showAnswer) {
        const ans = document.createElement("b");
        ans.className = "pt-sc-answer";
        ans.textContent = w.display;
        li.appendChild(ans);
      } else {
        const line = document.createElement("span");
        line.className = "pt-sc-line";
        if (scHintOn()) {
          const hint = document.createElement("i");
          hint.className = "pt-sc-hint-letter";
          hint.textContent = w.first;
          line.appendChild(hint);
        }
        li.appendChild(line);
      }
      list.appendChild(li);
    });
    return list;
  }

  function scSheetNode(seedName, showAnswer, level) {
    const built = scBuild(seedName, level);
    const sheet = document.createElement("div");
    sheet.className = "pt-search-sheet pt-sc-sheet";
    if (!built || !built.words.length) return sheet;

    const h = document.createElement("h3");
    h.className = "pt-search-heading-text";
    h.textContent = sheetTitle(headingOf(el.scHeading, T.scramble.heading), seedName,
      T.scramble.forWhom, showAnswer, T.scramble.answerKey);
    sheet.appendChild(h);

    const note = document.createElement("p");
    note.className = "pt-search-note";
    note.textContent = showAnswer ? T.scramble.answerKey : T.scramble.unscramble;
    sheet.appendChild(note);

    sheet.appendChild(scListNode(built, showAnswer));
    if (moreFooterOn("word", true)) sheet.appendChild(footerRow("pt-search-footer-row"));
    return sheet;
  }

  function renderScMeta(built) {
    if (!el.scMeta) return;
    const bits = [];
    if (built && built.words.length) {
      const names = rosterNames(el.scRoster);
      bits.push(names.length >= 2 ? names.length + " " + T.scramble.versions : T.scramble.oneSheet);
      if (built.unscrambled.length) {
        bits.push(T.scramble.noScramble + " " + built.unscrambled.map((w) => w.display).join(", "));
      }
    } else {
      bits.push(T.scramble.needWords);
    }
    el.scMeta.textContent = bits.join(" · ");
  }

  function renderScPreview() {
    if (!el.scPreview) return;
    loadWordPuzzlesModule();
    const built = scBuild(null);
    el.scPreview.innerHTML = "";
    if (built && built.words.length) el.scPreview.appendChild(scSheetNode(null, false));
    renderScMeta(built);
    updateSheetCost();
  }

  function printScramble() {
    if (!scBuild(null)) { pngMode = false; renderScPreview(); return; }
    const holder = document.createElement("div");
    holder.className = "pt-search-print-holder";
    const answer = scAnswerOn();
    const entries = rosterEntries(el.scRoster, PUZZLE_LEVELS.length);
    if (entries.length >= 2) {
      holder.classList.add("pt-class-set");
      /* Per-entry level, for the same reason as the word search above: a line
         carrying its own number gets that scramble, a bare line gets the
         picker's, and the key is built at the level of the sheet it answers. */
      appendSheetPages(holder, entries, (e) => scSheetNode(e.name, false, puzzleLevelKey(e, scrambleState.level)));
      if (answer) appendSheetPages(holder, entries, (e) => scSheetNode(e.name, true, puzzleLevelKey(e, scrambleState.level)));
      printWrap("", holder, "word_scramble");
      return;
    }
    holder.appendChild(sheetPageNode(scSheetNode(null, false)));
    if (answer) holder.appendChild(sheetPageNode(scSheetNode(null, true)));
    printWrap("", holder, "word_scramble");
  }

  function printScrambleLadder() {
    if (!scBuild(null)) { renderScPreview(); return; }
    const holder = document.createElement("div");
    holder.className = "pt-search-print-holder pt-class-set";
    puzzleLadderPages(holder, el.scLevelGroup, (key, ans) => scSheetNode(null, ans, key), scAnswerOn());
    printWrap("", holder, "word_scramble_ladder");
  }

  function wireScrambleLevel() {
    const group = el.scLevelGroup;
    if (!group) return;
    const buttons = $$(".pt-choice", group);
    const paint = () => buttons.forEach((b) => {
      const on = b.dataset.level === scrambleState.level;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    buttons.forEach((b) => b.addEventListener("click", () => {
      if (!b.dataset.level) return;
      scrambleState.level = b.dataset.level;
      paint();
      renderScPreview();
    }));
    paint();
  }

  function buildScrambleSurface() {
    if (!el.scInput || !el.scPreview) return;
    let timer = null;
    const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(renderScPreview, 160); };
    el.scInput.addEventListener("input", schedule);
    if (el.scHeading) el.scHeading.addEventListener("input", schedule);
    if (el.scRoster) {
      annotateRosterPlaceholder(el.scRoster, PUZZLE_LEVELS.length);
      el.scRoster.addEventListener("input", schedule);
    }
    if (el.scAnswer) el.scAnswer.addEventListener("change", renderScPreview);
    if (el.scHint) el.scHint.addEventListener("change", renderScPreview);
    wireScrambleLevel();
    if (el.scPrint) el.scPrint.addEventListener("click", printScramble);
    if (el.scLadder) el.scLadder.addEventListener("click", printScrambleLadder);
    if (el.scPng) el.scPng.addEventListener("click", () => { pngMode = true; printScramble(); });
    renderScPreview();
  }

  /* ---- spelling worksheet generator ----

     One word list, five practice sheets, printed as one PDF (owner decision
     2026-09-30). The sheets are ordered by how well each one builds spelling
     memory, and the two that on their own only look at a word -- tracing and
     ABC order -- each end with a step that asks for the word from memory:
     tracing helps a child form letters but does little for remembering a
     spelling, and writing it from memory and then checking it is what does
     (Berninger et al. 1997; Jones et al. 2016; UK DfE writing framework 2025).
     Word shapes is kept and labelled a puzzle: nothing supports learning a
     spelling from its outline.

     A class set gives every child the same words in a different order, drawn
     from the child's name, so a reprint later is the identical sheet and the
     answer page still matches. */

  const SP_DEMO = CFG.spellingDemo
    || "friend\nbecause\nanswer\nlaugh\nwould\npeople\nthought\nbefore\nlittle\nfavorite";
  const SP_SHEETS = ["trace", "lcwc", "missing", "abc", "shapes", "search", "scramble"];
  /* The two puzzles a spelling packet borrows from the puzzle makers. Their
     builders (wordSearch.js, wordPuzzles.js) are fetched only once one is
     picked, so a packet without puzzles costs nothing it did not before. */
  const SP_PUZZLES = ["search", "scramble"];
  /* "New puzzle version" bumps this, and only the puzzles read it: every
     other sheet stays the reprint it always was. 0 is the sheet a child's
     name (or the list itself) has always given. */
  let spVersion = 0;
  const SP_MAX_WORDS = 20;
  const SP_TRACE_LEVEL = { dotted: 2, faded: 5, copy: 1 };
  /* The page's own ladder, in the order its hint gives it: "step down from
     dotted to faded to copying as the letters get steadier". A class-set line
     "Noah 3" reads its number against these three rungs (rosterEntries), so
     Noah's Trace, write, remember page is the copy rung while the class keeps
     the one the picker shows. Only that sheet has a rung; every other page of
     the packet is the same for every child. */
  const SP_TRACE_RUNGS = ["dotted", "faded", "copy"];
  const SP_ROWS = { large: 5, medium: 7, small: 9 };
  const spState = { sheets: ["trace", "lcwc", "missing"], trace: "dotted", size: "medium", blank: "tricky", tab: "trace" };
  /* The spelling patterns a child usually gets wrong, longest first so
     "ough" wins over "ou". A teacher who knows better marks the part in
     brackets, fr[ie]nd, and that always wins. */
  const SP_GRAPHEMES = ["ough", "augh", "eigh", "igh", "tch", "dge", "ai", "ay", "ea", "ee", "ie", "ei",
    "oa", "oo", "ou", "ow", "ue", "ew", "au", "aw", "oi", "oy", "ar", "er", "ir", "or", "ur",
    "ck", "ph", "wh", "kn", "wr", "mb", "gh"];

  // mulberry32 over an FNV-1a hash of the seed string: the same small,
  // engine-independent generator js/printables/wordPuzzles.js uses.
  function spRng(seed) {
    let h = 2166136261;
    const s = String(seed);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    let a = h >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let r = Math.imul(a ^ (a >>> 15), 1 | a);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }
  function spShuffle(list, seed) {
    const r = spRng(seed);
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  /* The paste is read by js/printables/wordList.js, the parser the word
     search, the scramble and the crossword already share, so one list is the
     same words on all four tools: "1. Apple - a fruit" and a spreadsheet row
     "Banana<TAB>yellow fruit" were 0 words here and 2 on the word search.
     wordList.spelling() adds spelling's own two rules on top (the fr[ie]nd
     brackets and one word per entry) and names the words past
     SP_MAX_WORDS instead of dropping them: 25 typed used to read "20 words"
     with nothing saying which five were gone. The parser is fetched at init
     and the preview paints when it arrives (loadWordListParser). */
  function spListNs() {
    const p = window.UltraTextGen && window.UltraTextGen.wordList;
    return p && p.spelling ? p : null;
  }
  function spParse() {
    const raw = el.spInput && el.spInput.value.trim() ? el.spInput.value : SP_DEMO;
    const p = spListNs();
    return p ? p.spelling(raw, SP_MAX_WORDS, 20) : { words: [], skipped: [], over: [] };
  }
  function spTricky(w) {
    if (w.tricky) return w.tricky;
    const low = w.word.toLowerCase();
    let best = null;
    SP_GRAPHEMES.forEach((g) => {
      const i = low.indexOf(g, 1);
      if (i > 0 && (!best || g.length > best[1] - best[0])) best = [i, i + g.length];
    });
    if (!best) {
      const d = low.match(/(\p{L})\1/u);
      if (d) best = [d.index, d.index + 2];
    }
    if (!best) {
      const v = low.slice(1).search(/[aeiouy]/);
      best = v >= 0 ? [v + 1, v + 2] : [Math.min(1, low.length - 1), Math.min(2, low.length)];
    }
    return best;
  }
  function spBlanks(w, seed) {
    if (spState.blank === "tricky") {
      const t = spTricky(w);
      const out = new Set();
      for (let i = t[0]; i < t[1]; i++) out.add(i);
      return out;
    }
    const chars = [...w.word];
    const idx = chars.map((c, i) => i).filter((i) => /\p{L}/u.test(chars[i]));
    if (spState.blank === "one") {
      const pool = idx.length > 2 ? idx.slice(1) : idx;
      return new Set([pool[Math.floor(spRng(seed + "|" + w.word)() * pool.length)]]);
    }
    const n = Math.max(2, Math.round(idx.length * 0.45));
    return new Set(spShuffle(idx, seed + "|" + w.word).slice(0, n));
  }
  function spBankOn() { return !!(el.spBank && el.spBank.checked); }
  function spAnswerOn() { return !!(el.spAnswer && el.spAnswer.checked); }
  function spSelected() { return SP_SHEETS.filter((k) => spState.sheets.indexOf(k) !== -1); }

  function spHead(sheet, key, seedName, note) {
    const L = T.spelling;
    const typed = el.spHeading ? composed(el.spHeading.value).trim().slice(0, 48) : "";
    const title = key === "answers" ? L.answers.title : L[key].title;
    const h = document.createElement("h3");
    h.className = "pt-search-heading-text";
    h.textContent = sheetTitle(typed ? typed + ": " + title : title, seedName, L.forWhom, false, "");
    sheet.appendChild(h);
    if (note) {
      const p = document.createElement("p");
      p.className = "pt-search-note";
      p.textContent = note;
      sheet.appendChild(p);
    }
  }
  function spBankNode(words) {
    const box = document.createElement("div");
    box.className = "pt-sp-bank";
    const t = document.createElement("span");
    t.className = "pt-sp-bank-title";
    t.textContent = T.spelling.bank;
    box.appendChild(t);
    const ul = document.createElement("ul");
    words.forEach((w) => {
      const li = document.createElement("li");
      li.textContent = w.word;
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }
  function spSorted(words) {
    return words.slice().sort((a, b) => a.word.localeCompare(b.word, LANG, { sensitivity: "base" }));
  }
  function spLine(className) {
    const s = document.createElement("span");
    s.className = className || "pt-sc-line";
    return s;
  }

  /* Trace, write, remember. A .pt-gen-sheet, so the page fits it the way it
     fits every tracing sheet: the rows share what the page has left.

     Each row is ONE traced-word SVG on its own ruling, with the fold line
     drawn inside it. Two SVGs side by side were tried first and printed with
     their rules at different heights: each is letterboxed ("meet") on its own
     aspect ratio, so a narrower cell scales its ruling down. Here every row of
     the job gets the same viewBox width -- room for the longest word traced
     and written once, then the fold -- so every row scales the same and the
     fold line lands at one x down the whole page. The rules already bleed
     past the viewBox (RULE_OVERHANG), so widening it never shortens a line. */
  function spTraceGeometry(allWords, level) {
    let widest = 360;
    allWords.forEach((w) => {
      const vb = traceWordSVG(w.word, level, { guides: true }).getAttribute("viewBox").split(/\s+/);
      widest = Math.max(widest, parseFloat(vb[2]) || 0);
    });
    /* The traced word, then the fold, then a memory side at least as wide as
       the traced side. An earlier version also asked for the word to be
       copied once before the fold: three copies of a word on one line left
       the letters at about a third of the height the row had, and copying is
       the step the research says adds least. */
    const fold = Math.round(widest + 40);
    return { fold: fold, width: Math.round(fold / 0.5) };
  }
  function spTraceSheet(words, seedName, part, parts, allWords, traceKey) {
    const L = T.spelling.trace;
    const level = SP_TRACE_LEVEL[traceKey || spState.trace] || 2;
    const geo = spTraceGeometry(allWords || words, level);
    const sheet = document.createElement("div");
    sheet.className = "pt-gen-sheet pt-sp-trace";
    spHead(sheet, "trace", seedName, level === 1 ? L.noteCopy : L.note);
    words.forEach((w) => {
      const row = document.createElement("div");
      row.className = "pt-gen-row pt-sp-row";
      const svg = traceWordSVG(w.word, level, { guides: true });
      const vb = svg.getAttribute("viewBox").split(/\s+/);
      const h = parseFloat(vb[3]) || traceRowHeight();
      svg.setAttribute("viewBox", "0 0 " + geo.width + " " + h);
      /* The rules bleed RULE_OVERHANG past the word's own box, which a viewBox
         this much wider can outrun on a long word, so they are carried to the
         new edge -- a memory side with no lines to write on is no use. */
      Array.prototype.forEach.call(svg.querySelectorAll("line"), (ln) => {
        if (ln.getAttribute("y1") !== ln.getAttribute("y2")) return;
        const x2 = parseFloat(ln.getAttribute("x2"));
        if (x2 < geo.width + RULE_OVERHANG) ln.setAttribute("x2", String(geo.width + RULE_OVERHANG));
      });
      const line = document.createElementNS(SVGNS, "line");
      line.setAttribute("x1", String(geo.fold));
      line.setAttribute("x2", String(geo.fold));
      line.setAttribute("y1", String(Math.round(h * 0.08)));
      line.setAttribute("y2", String(Math.round(h * 0.92)));
      line.setAttribute("stroke", "#9aa3b2");
      line.setAttribute("stroke-width", "3");
      line.setAttribute("stroke-dasharray", "12 9");
      line.setAttribute("class", "pt-sp-fold-line");
      svg.appendChild(line);
      row.appendChild(svg);
      sheet.appendChild(row);
    });
    if (moreFooterOn("word", true)) sheet.appendChild(nameDateRow());
    if (parts > 1) sheet.dataset.part = part + "/" + parts;
    return sheet;
  }
  function spPuzzleSheet(key, seedName) {
    const sheet = document.createElement("div");
    sheet.className = "pt-search-sheet pt-sp-sheet pt-sp-" + key;
    return sheet;
  }
  function spLcwcSheet(words, seedName) {
    const L = T.spelling.lcwc;
    const sheet = spPuzzleSheet("lcwc", seedName);
    spHead(sheet, "lcwc", seedName, L.note);
    const table = document.createElement("table");
    table.className = "pt-sp-table";
    const thead = document.createElement("thead");
    const hr = document.createElement("tr");
    [L.look, L.write, L.check, L.fix].forEach((txt) => {
      const th = document.createElement("th");
      th.textContent = txt;
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);
    const tb = document.createElement("tbody");
    spShuffle(words, seedName + "|lcwc").forEach((w) => {
      const tr = document.createElement("tr");
      const td0 = document.createElement("td");
      td0.className = "pt-sp-word";
      td0.textContent = w.word;
      const td1 = document.createElement("td");
      const td2 = document.createElement("td");
      td2.className = "pt-sp-checkcell";
      const box = document.createElement("span");
      box.className = "pt-sp-checkbox";
      td2.appendChild(box);
      const td3 = document.createElement("td");
      [td0, td1, td2, td3].forEach((td) => tr.appendChild(td));
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    sheet.appendChild(table);
    const again = document.createElement("p");
    again.className = "pt-sp-again";
    again.appendChild(document.createTextNode(L.again + " "));
    again.appendChild(spLine("pt-sp-again-line"));
    sheet.appendChild(again);
    if (moreFooterOn("word", true)) sheet.appendChild(footerRow("pt-search-footer-row"));
    return sheet;
  }
  function spMissingSheet(words, seedName) {
    const sheet = spPuzzleSheet("missing", seedName);
    spHead(sheet, "missing", seedName, T.spelling.missing.note);
    if (spBankOn() || spState.blank === "several") sheet.appendChild(spBankNode(spSorted(words)));
    const seed = seedName + "|missing|" + spState.blank;
    const ol = document.createElement("ol");
    ol.className = "pt-sc-list pt-sp-list";
    spShuffle(words, seed).forEach((w) => {
      const li = document.createElement("li");
      li.className = "pt-sc-item";
      const gap = document.createElement("span");
      gap.className = "pt-sp-gapword";
      const blanks = spBlanks(w, seed);
      [...w.word].forEach((c, i) => {
        const s = document.createElement("span");
        if (blanks.has(i)) { s.className = "pt-sp-gap"; s.textContent = " "; }
        else { s.className = "pt-sp-letter"; s.textContent = c; }
        gap.appendChild(s);
      });
      li.appendChild(gap);
      li.appendChild(spLine());
      ol.appendChild(li);
    });
    sheet.appendChild(ol);
    if (moreFooterOn("word", true)) sheet.appendChild(footerRow("pt-search-footer-row"));
    return sheet;
  }
  function spAbcSheet(words, seedName) {
    const L = T.spelling.abc;
    const sheet = spPuzzleSheet("abc", seedName);
    spHead(sheet, "abc", seedName, L.note);
    const bank = spBankNode(spShuffle(words, seedName + "|abc"));
    bank.classList.add("is-mixed");
    sheet.appendChild(bank);
    const ol = document.createElement("ol");
    ol.className = "pt-sp-lines";
    words.forEach(() => {
      const li = document.createElement("li");
      li.appendChild(spLine());
      ol.appendChild(li);
    });
    sheet.appendChild(ol);
    const fold = document.createElement("div");
    fold.className = "pt-sp-fold";
    const ft = document.createElement("p");
    ft.className = "pt-search-note";
    ft.textContent = L.fold;
    fold.appendChild(ft);
    const three = document.createElement("div");
    three.className = "pt-sp-three";
    for (let i = 0; i < 3; i++) three.appendChild(spLine());
    fold.appendChild(three);
    sheet.appendChild(fold);
    if (moreFooterOn("word", true)) sheet.appendChild(footerRow("pt-search-footer-row"));
    return sheet;
  }
  function spShapesSheet(words, seedName) {
    const sheet = spPuzzleSheet("shapes", seedName);
    spHead(sheet, "shapes", seedName, T.spelling.shapes.note);
    sheet.appendChild(spBankNode(spSorted(words)));
    const ol = document.createElement("ol");
    ol.className = "pt-sp-shapes";
    spShuffle(words, seedName + "|shapes").forEach((w) => {
      const li = document.createElement("li");
      const shape = document.createElement("span");
      shape.className = "pt-sp-shape";
      [...w.word].forEach((c) => {
        const b = document.createElement("span");
        const tall = /[bdfhklt]/.test(c) || (c !== c.toLowerCase());
        const tail = /[gjpqy]/.test(c);
        b.className = "pt-sp-box" + (tall ? " is-tall" : (tail ? " is-tail" : ""));
        shape.appendChild(b);
      });
      li.appendChild(shape);
      ol.appendChild(li);
    });
    sheet.appendChild(ol);
    if (moreFooterOn("word", true)) sheet.appendChild(footerRow("pt-search-footer-row"));
    return sheet;
  }
  /* The packet's word search and scramble: the puzzle makers' own builders
     and their own grid and list nodes, fed the packet's words. Seeded by the
     child's name, as on the puzzle makers, so every child in a class set gets
     a different grid and a reprint is the same one; with no name the list
     itself is the seed. "New puzzle version" adds spVersion to the seed. */
  function spPuzzleSeed(words, seedName, kind) {
    const base = seedName || words.map((w) => w.word).join("|");
    return base + "|sp-" + kind + (spVersion ? "|v" + spVersion : "");
  }
  function spSearchBuilt(words, seedName) {
    const ns = window.UltraTextGen && window.UltraTextGen.wordSearch;
    if (!ns) return null;
    return ns.build({ words: words.map((w) => w.word), level: "medium", seed: spPuzzleSeed(words, seedName, "search"), fold: FOLD_GRID });
  }
  function spScrambleBuilt(words, seedName) {
    const ns = window.UltraTextGen && window.UltraTextGen.wordScramble;
    if (!ns) return null;
    return ns.build({ words: words.map((w) => w.word), level: "medium", seed: spPuzzleSeed(words, seedName, "scramble") });
  }
  function spSearchSheet(words, seedName, showAnswer) {
    const sheet = spPuzzleSheet(showAnswer ? "searchKey" : "search", seedName);
    const built = spSearchBuilt(words, seedName);
    spHead(sheet, showAnswer ? "searchKey" : "search", seedName, showAnswer ? "" : T.spelling.search.note);
    if (!built) return sheet;
    sheet.appendChild(searchGridNode(built, showAnswer));
    sheet.appendChild(searchWordListNode(built));
    if (!showAnswer && moreFooterOn("word", true)) sheet.appendChild(footerRow("pt-search-footer-row"));
    return sheet;
  }
  function spScrambleSheet(words, seedName) {
    const sheet = spPuzzleSheet("scramble", seedName);
    spHead(sheet, "scramble", seedName, T.spelling.scramble.note);
    const built = spScrambleBuilt(words, seedName);
    if (!built) return sheet;
    sheet.appendChild(scListNode(built, false));
    if (moreFooterOn("word", true)) sheet.appendChild(footerRow("pt-search-footer-row"));
    return sheet;
  }

  // One answer page per child, matching that child's own order.
  function spAnswerSheet(words, seedName, keys) {
    const L = T.spelling.answers;
    const sheet = spPuzzleSheet("answers", seedName);
    spHead(sheet, "answers", seedName, "");
    const cols = document.createElement("div");
    cols.className = "pt-sp-answer-cols";
    keys.forEach((k) => {
      let list;
      if (k === "scramble") {
        // The scramble keeps the list's order; its key is that order, unscrambled.
        const built = spScrambleBuilt(words, seedName);
        list = built ? built.words.map((w) => ({ word: w.display })) : [];
      } else {
        list = k === "abc" ? spSorted(words)
          : spShuffle(words, seedName + (k === "missing" ? "|missing|" + spState.blank : "|shapes"));
      }
      const col = document.createElement("div");
      const t = document.createElement("h4");
      t.className = "pt-cw-clues-title";
      t.textContent = L[k];
      col.appendChild(t);
      const ol = document.createElement("ol");
      ol.className = "pt-cw-clue-list";
      list.forEach((w) => { const li = document.createElement("li"); li.textContent = w.word; ol.appendChild(li); });
      col.appendChild(ol);
      cols.appendChild(col);
    });
    sheet.appendChild(cols);
    return sheet;
  }

  /* Every page one child gets, in sheet order: the trace sheet splits into
     as many pages as the handwriting size needs, the others are one page
     each, and the answer page (when asked for) covers the sheets that have
     answers. */
  function spPlan(words) {
    const out = [];
    spSelected().forEach((k) => {
      if (k === "trace") {
        const per = SP_ROWS[spState.size] || 7;
        const parts = Math.max(1, Math.ceil(words.length / per));
        for (let i = 0; i < parts; i++) out.push({ key: k, words: words.slice(i * per, i * per + per), part: i + 1, parts: parts, all: words });
      } else {
        out.push({ key: k, words: words });
      }
    });
    const keys = spSelected().filter((k) => k === "missing" || k === "abc" || k === "shapes" || k === "scramble");
    if (spAnswerOn() && keys.length) out.push({ key: "answers", words: words, keys: keys });
    // A word search is answered by its grid, so its key is a page of its own.
    if (spAnswerOn() && spSelected().indexOf("search") !== -1) out.push({ key: "searchKey", words: words });
    return out;
  }
  function spNode(item, seedName, traceKey) {
    const seed = seedName || "";
    switch (item.key) {
      case "trace": return spTraceSheet(item.words, seed, item.part, item.parts, item.all, traceKey);
      case "lcwc": return spLcwcSheet(item.words, seed);
      case "missing": return spMissingSheet(item.words, seed);
      case "abc": return spAbcSheet(item.words, seed);
      case "shapes": return spShapesSheet(item.words, seed);
      case "search": return spSearchSheet(item.words, seed, false);
      case "searchKey": return spSearchSheet(item.words, seed, true);
      case "scramble": return spScrambleSheet(item.words, seed);
      default: return spAnswerSheet(item.words, seed, item.keys || []);
    }
  }

  function renderSpTabs(plan) {
    if (!el.spTabs) return;
    el.spTabs.innerHTML = "";
    const seen = [];
    plan.forEach((it) => { if (seen.indexOf(it.key) === -1) seen.push(it.key); });
    if (seen.indexOf(spState.tab) === -1) spState.tab = seen[0] || "trace";
    seen.forEach((k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-choice" + (k === spState.tab ? " is-active" : "");
      b.setAttribute("aria-pressed", k === spState.tab ? "true" : "false");
      b.textContent = k === "answers" ? T.spelling.answers.title : T.spelling[k].title;
      b.addEventListener("click", () => { spState.tab = k; renderSpPreview(); });
      el.spTabs.appendChild(b);
    });
    el.spTabs.hidden = seen.length < 2;
  }
  function renderSpMeta(parsed, plan) {
    if (!el.spMeta) return;
    const L = T.spelling;
    const bits = [];
    if (!parsed.words.length) bits.push(L.needWords);
    else if (!plan.length) bits.push(L.needSheet);
    else {
      const names = rosterNames(el.spRoster);
      bits.push(parsed.words.length + " " + (parsed.words.length === 1 && L.word ? L.word : L.words));
      bits.push(plan.length + " " + (plan.length === 1 ? L.page : L.pages) + (names.length >= 2 ? " " + L.perChild : ""));
      if (names.length >= 2) bits.push(names.length + " " + T.scramble.versions);
    }
    if (parsed.over.length) bits.push(L.overCap.replace("{n}", String(SP_MAX_WORDS)) + " " + parsed.over.join(", "));
    /* Two reasons, said apart. "word1 ... word22" were all reported under
       one label that named both rules, so a teacher could not tell that the
       digits, not the length, were the problem. A locale without the two
       split strings keeps the combined one. */
    if (parsed.skipped.length) {
      if (L.notLetters && L.overLength) {
        const isLetters = /^[\p{L}\[\]'-]+$/u;
        const symbols = parsed.skipped.filter((w) => !isLetters.test(w));
        const long = parsed.skipped.filter((w) => isLetters.test(w));
        if (symbols.length) bits.push(L.notLetters + " " + symbols.join(", "));
        if (long.length) bits.push(L.overLength + " " + long.join(", "));
      } else bits.push(L.tooLong + " " + parsed.skipped.join(", "));
    }
    el.spMeta.textContent = bits.join(" · ");
  }
  function renderSpPreview() {
    if (!el.spPreview) return;
    if (!spListNs()) { loadWordListParser(); return; }
    const parsed = spParse();
    const plan = parsed.words.length ? spPlan(parsed.words) : [];
    renderSpTabs(plan);
    el.spPreview.innerHTML = "";
    const first = plan.filter((it) => it.key === spState.tab)[0];
    if (first) el.spPreview.appendChild(spNode(first, null));
    renderSpMeta(parsed, plan);
    updateSheetCost();
  }

  function printSpelling() {
    if (!spListNs()) { loadWordListParser(); return; }
    const parsed = spParse();
    const plan = parsed.words.length ? spPlan(parsed.words) : [];
    if (!plan.length) return;
    // A puzzle picked a moment ago may still be fetching its builder; print
    // once it is here rather than print an empty puzzle page.
    if (!spPuzzlesReady()) { loadSpPuzzles(printSpelling); return; }
    const holder = document.createElement("div");
    holder.className = "pt-search-print-holder pt-sp-print-holder";
    const entries = rosterEntries(el.spRoster, SP_TRACE_RUNGS.length);
    const items = [];
    (entries.length >= 2 ? entries : [null]).forEach((e) => plan.forEach((it) => items.push({
      it: it, name: e ? e.name : null, trace: e && e.level ? SP_TRACE_RUNGS[e.level - 1] : null
    })));
    if (entries.length >= 2) holder.classList.add("pt-class-set");
    appendSheetPages(holder, items, (x) => spNode(x.it, x.name, x.trace));
    holder.dataset.ptPageNumbers = "1";
    printWrap("", holder, "spelling_worksheet");
  }
  function spPuzzlesWanted() { return spSelected().some((k) => SP_PUZZLES.indexOf(k) !== -1); }
  function spPuzzlesReady() {
    const U = window.UltraTextGen || {};
    return !spPuzzlesWanted() || !!(U.wordSearch && U.wordScramble);
  }
  /* Both builders, behind the list parser the page already fetched, with
     async off so they run in insertion order. `then` runs once both are in. */
  const spPuzzleWaiters = [];
  function loadSpPuzzles(then) {
    if (then && spPuzzleWaiters.indexOf(then) === -1) spPuzzleWaiters.push(then);
    const U = window.UltraTextGen || {};
    const done = () => {
      const V = window.UltraTextGen || {};
      if (!(V.wordSearch && V.wordScramble)) return;
      spPuzzleWaiters.splice(0).forEach((fn) => fn());
    };
    if (U.wordSearch && U.wordScramble) { done(); return; }
    loadWordListParser();
    [["wordSearch", "/js/printables/wordSearch.js", "data-pt-wordsearch"],
     ["wordScramble", "/js/printables/wordPuzzles.js", "data-pt-wordpuzzles"]].forEach((m) => {
      if (U[m[0]]) return;
      let sc = document.querySelector("script[" + m[2] + "]");
      if (!sc) {
        sc = document.createElement("script");
        sc.src = m[1];
        sc.async = false;
        sc.setAttribute(m[2], "");
        const tag = sc;
        sc.onerror = () => dropFailedModule(tag, m[1].slice(1));
        document.head.appendChild(sc);
      }
      sc.addEventListener("load", done);
    });
  }
  /* "Page 2 of 6" in each page's credit line, for the packets that run to
     several pages: a class set of 25 is a 100-page stack, and a page that
     drops out of it said nothing about where it went. In the credit line
     rather than above it, so no sheet loses a millimetre of its own height. */
  function numberCreditPages(pages) {
    if (pages.length < 2) return;
    pages.forEach((page, i) => {
      const credit = page.querySelector(":scope > .pt-credit");
      if (!credit) return;
      const n = document.createElement("span");
      n.className = "pt-credit-page";
      n.textContent = "\u00b7 " + T.spelling.pageOf.replace("{i}", String(i + 1)).replace("{n}", String(pages.length));
      credit.appendChild(n);
    });
  }

  function wireSpChoices(group, key, attr) {
    if (!group) return;
    const buttons = $$(".pt-choice", group);
    const paint = () => buttons.forEach((b) => {
      const on = b.dataset[attr] === spState[key];
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    buttons.forEach((b) => b.addEventListener("click", () => {
      if (!b.dataset[attr]) return;
      spState[key] = b.dataset[attr];
      paint();
      renderSpPreview();
    }));
    paint();
  }
  /* The two puzzle sheets join the picker at runtime, in the markup the page
     already authors for its five, so the page's copy is untouched; they start
     off, so the default packet is the one it always was. */
  function addSpPuzzleChoices(group) {
    SP_PUZZLES.forEach((k) => {
      if (group.querySelector('.pt-choice[data-sheet="' + k + '"]')) return;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pt-choice";
      b.dataset.sheet = k;
      b.setAttribute("aria-pressed", "false");
      b.textContent = T.spelling[k].pick;
      group.appendChild(b);
    });
    if ($("#pt-sp-reseed")) return;
    const again = document.createElement("button");
    again.type = "button";
    again.id = "pt-sp-reseed";
    again.className = "pt-choice pt-choice-sm";
    again.textContent = T.spelling.newVersion;
    again.hidden = true;
    again.addEventListener("click", () => { spVersion++; renderSpPreview(); });
    group.insertAdjacentElement("afterend", again);
  }
  function syncSpReseed() {
    const b = $("#pt-sp-reseed");
    if (b) b.hidden = !spPuzzlesWanted();
  }
  function wireSpSheets() {
    const group = el.spSheets;
    if (!group) return;
    addSpPuzzleChoices(group);
    const buttons = $$(".pt-choice", group);
    const paint = () => buttons.forEach((b) => {
      const on = spState.sheets.indexOf(b.dataset.sheet) !== -1;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    buttons.forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.sheet;
      if (!k) return;
      const i = spState.sheets.indexOf(k);
      if (i === -1) { spState.sheets.push(k); spState.tab = k; }
      else spState.sheets.splice(i, 1);
      paint();
      syncSpReseed();
      if (!spPuzzlesReady()) loadSpPuzzles(renderSpPreview);
      renderSpPreview();
    }));
    paint();
    syncSpReseed();
  }

  function buildSpellingSurface() {
    if (!el.spInput || !el.spPreview) return;
    let timer = null;
    const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(renderSpPreview, 160); };
    el.spInput.addEventListener("input", schedule);
    if (el.spHeading) el.spHeading.addEventListener("input", schedule);
    if (el.spRoster) {
      annotateRosterPlaceholder(el.spRoster, SP_TRACE_RUNGS.length);
      el.spRoster.addEventListener("input", schedule);
    }
    if (el.spBank) el.spBank.addEventListener("change", renderSpPreview);
    if (el.spAnswer) el.spAnswer.addEventListener("change", renderSpPreview);
    wireSpSheets();
    wireSpChoices(el.spTrace, "trace", "trace");
    wireSpChoices(el.spSize, "size", "size");
    wireSpChoices(el.spBlank, "blank", "blank");
    if (el.spPrint) el.spPrint.addEventListener("click", printSpelling);
    renderSpPreview();
  }

  /* ---------------------------------------------------------------
     Wiring
     --------------------------------------------------------------- */

  /* js/printables/qr.js is fetched by this engine rather than tagged on all
     293 printables pages, the same ownership loadPdfModule() already uses for
     printablePdf.js. The difference is WHEN: a PDF is wanted only by the
     visitor who asks for one, but the QR is stamped on every print and every
     PNG, and both build their markup synchronously — so this one loads at
     init, not on demand.

     creditNode() and drawCredit() both degrade to the plain text credit if it
     has not arrived (a click within the first few hundred ms of a very slow
     connection). That degradation is announced rather than silent: a sheet
     that quietly loses its QR looks exactly like one that never had it. */
  let qrWarned = false;
  function qrModule() {
    const ns = window.UltraTextGen && window.UltraTextGen.qr;
    if (!ns && !qrWarned) {
      qrWarned = true;
      console.warn("[printables] js/printables/qr.js has not loaded; this sheet carries the text credit without a QR code.");
    }
    return ns || null;
  }
  function loadQrModule() {
    if (window.UltraTextGen && window.UltraTextGen.qr) return;
    if (document.querySelector('script[data-pt-qr]')) return;
    const sc = document.createElement("script");
    sc.src = "/js/printables/qr.js";
    sc.async = true;
    sc.setAttribute("data-pt-qr", "");
    sc.onerror = () => console.warn("[printables] js/printables/qr.js failed to load; sheets will carry the text credit only.");
    document.head.appendChild(sc);
  }

  /* Browser Print (Ctrl+P) without Download PDF: the note, its ten-language
     table and the mount live in printPrefs.js (mountPrintNote), the one
     module every engine loads. This engine passes its own page language and
     its own Download PDF label so the note names the button the visitor sees. */
  function mountPrintNote() {
    if (PP && PP.mountPrintNote) {
      PP.mountPrintNote({ lang: LANG, button: T.printOpts && T.printOpts.savePdf });
    }
  }

  function init() {
    mountPrintNote();
    loadQrModule();
    loadWordSearchModule();
    loadWordPuzzlesModule();
    if (el.spInput && el.spPreview) loadWordListParser();
    /* OUT-06 -- publish the page's own face to the glyph surfaces.

       CFG.font reached the SVG paths and the canvas export, and NEVER reached
       .pt-glyph-figure / .pt-glyph-print, which are plain <p> elements styled
       by style.css and so inherited Plus Jakarta Sans. That is the whole
       mechanism behind the finding that these 69 pages showed "identical
       advance width in all 5 declared stacks": the declared stack was not
       being applied at all, so the Unicode script characters fell to whatever
       the OS happened to have. It also meant the PNG export and the page
       disagreed, because the export already used FONT.

       Published as a custom property rather than set on each element, so the
       three creation sites -- and any fourth -- pick it up without knowing
       this exists, the way --pt-glyph-ratio and --pt-paper-aspect already do. */
    if (RENDER === "glyph" && CFG.font) {
      document.documentElement.style.setProperty("--pt-glyph-family", CFG.font);
    }
    /* Before applyPresetInputs(), which fills a roster from ?roster= and
       therefore has to find one. el is built at module scope, so a roster
       created here is written back onto it rather than re-queried everywhere. */
    mountNameCase();
    mountLeftHanded();
    mountPracticeControl();
    mountSpacing();
    if (CFG.stencil === true) loadStencilModule();
    mountStencilToggle();
    [el.nameRows, el.genRows].forEach(addLowDensityOption);
    /* After load, not here: footer.js is deferred and sits AFTER this file in
       document order, so at init() the footer this reads its labels from does
       not exist yet. The same deferred-script trap symbol-explorer.js hit with
       readyState, in its other form. */
    if (document.readyState === "complete") mountCarryRow();
    else window.addEventListener("load", mountCarryRow, { once: true });
    /* A typed NAME makes a class set on every page, so the name tool mounts
       its roster unless the page opts out with CFG.roster === false (a
       fixed-phrase page such as id/printables/tulisan-selamat-ulang-tahun).
       Twenty-eight locale hubs kept a name section with no class list after
       their English parents' name tools moved to pages that author one
       (2026-09-25). The other tools still mount theirs only on
       CFG.roster === true: a generator's list is often words, not children. */
    const rosterKinds = CFG.roster === true ? ["name", "gen", "design", "puzzle"]
      : (CFG.roster === false ? [] : ["name"]);
    rosterKinds.forEach((kind) => {
      const made = mountRoster(kind);
      if (made) el[kind + "Roster"] = made;
    });
    /* AFTER mountRoster, not before it. Both of these read primaryRoster():
       the cost line binds its input listener to one, and the N chips exist
       only where one does. el.*Roster is captured at module scope, so on the
       nine locale pages that take CFG.roster === true it is still null when
       init starts -- which left those pages with a cost line that never
       updated as you typed, and would have left them with no N control at
       all. Measured on de/zum-ausdrucken/namen-schreiben before the move. */
    mountSheetCost();
    mountNUp();
    applyPresetInputs();
    // After the roster is filled, so a list that arrives filled opens on it.
    mountAudiences();
    initStrokeToggle();
    /* Before the first paint, not after: setCharStyle() reassigns the FONT
       every surface below reads, so wiring it here means the picker and the
       alphabet sheet are drawn in the chosen letterform once instead of
       drawn in the page default and then repainted. `quiet` skips the
       repaint for exactly that reason. */
    if (CHAR_STYLES && el.charStyles) {
      $$(".pt-char-style-opt", el.charStyles).forEach((b) => {
        b.addEventListener("click", () => setCharStyle(b.dataset.style));
      });
      setCharStyle(charStyleKey, { quiet: true });
    }
    buildStrip();
    buildAlphabetGrid();
    buildSpokeBatch();
    /* Again, now that a single-letter page has its print-size field: the
       first call above found no host there, so the 36 block-letter pages got
       no tick box. Idempotent, and a no-op on a page without CFG.stencil. */
    mountStencilToggle();
    initGenerator();
    buildDesigner();
    buildBanner();
    buildPuzzle();
    buildSearch();
    buildCrosswordSurface();
    buildScrambleSurface();
    buildSpellingSurface();
    wireWordListPresets();
    mountWordCarry();
    wireWordListMemory();
    mountMore();
    wireMoreRepaint();
    if (moreRefs.letters && moreRefs.letters.check) moreRefs.letters.check.addEventListener("change", updateBatch);

    if (el.practicePrint) el.practicePrint.addEventListener("click", buildPracticeSheet);

    if (el.nameInput) {
      let timer = null;
      el.nameInput.addEventListener("input", () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(renderNamePreview, 120);
      });
      renderNamePreview();
      /* The row composes itself from the box it is given, so a narrower
         window is a different row -- on a phone a name that repeats four
         times on a laptop repeats twice. Re-composed rather than left as the
         desktop answer scaled down, and debounced because the preview is one
         row and this is not worth a frame budget. */
      if (RULED_ROWS && el.namePreview) {
        let rTimer = null;
        window.addEventListener("resize", () => {
          if (rTimer) clearTimeout(rTimer);
          rTimer = setTimeout(() => {
            layoutPracticeRows(el.namePreview);
            syncPracticeControl();
          }, 160);
        });
      }
    }
    if (el.namePrint) el.namePrint.addEventListener("click", buildNameWorksheet);
    const namePngOpts = (transparent) => {
      if (!NAME_STYLES) return transparent ? { transparent: true } : undefined;
      const o = nameRenderOpts("preview");
      o.transparent = !!transparent;
      return o;
    };
    if (el.namePng) el.namePng.addEventListener("click", () => wordPNG(nameValue(), namePngOpts(false)));
    if (el.namePngT) el.namePngT.addEventListener("click", () => wordPNG(nameValue(), namePngOpts(true)));

    // Name-style designer (CFG.nameStyles pages): style chips + colour
    // inputs + the solid-fill toggle all repaint the live preview.
    if (NAME_STYLES && el.nameStyles) {
      $$(".pt-name-style-opt", el.nameStyles).forEach((b) => {
        b.addEventListener("click", () => setNameStyle(b.dataset.style));
      });
      setNameStyle(nameStyleKey);
    }
    [el.nameFill, el.nameStroke, el.nameSolid].forEach((c) => {
      if (c) c.addEventListener("input", renderNamePreview);
    });

    if (el.strip || el.panel) {
      // CFG.initialChar locks a page to a single letter on load (spoke pages);
      // falls back to CHARS[0] when unset so existing pages are unaffected.
      let initial = CHARS[0];
      if (CFG.initialChar && CHARS.indexOf(String(CFG.initialChar).toLocaleUpperCase(CASE_LOCALE)) !== -1) {
        initial = String(CFG.initialChar).toLocaleUpperCase(CASE_LOCALE);
      }
      const h = (window.location.hash || "").replace(/^#/, "");
      const match = CHARS.filter((c) => charSlug(c) === h)[0];
      if (match) initial = match;
      selectChar(initial, { silent: true });
    }

    buildPrintOptions();
    convertPrintButtonsToPdf();
    wireGenerateEvents();
    watchSectionReach();
    applyPresetState();
    // convertPrintButtonsToPdf() relabelled the batch button and added its PNG.
    updateBatch();

    /* Canvas measureText does NOT trigger webfont loading.

       glyphMetrics places every letter from the face's real ink extents, and
       on first paint that face has usually not arrived: the SVG text in the
       DOM starts the download, but the canvas probe answers immediately from
       whatever is already available, which is the fallback. The letter is then
       positioned with the wrong font's metrics and stays there.

       Measured on alphabet-coloring-pages/letter-q, whose face is Fredoka: the
       tile was placed for a baseline of 174 and rendered its ink 22 units off,
       because the numbers behind that 174 were Plus Jakarta Sans's. Every
       cap-height letter looked fine, which is what makes this worth a comment
       -- only a glyph whose descender differs between the two faces shows it.

       withFont() already asks for the face explicitly (it exists for the
       fallback telemetry below). Once it resolves, drop the cache and redraw:
       the second measurement is the real one. Cheap, because every render
       function here is already idempotent and re-run on each input change. */
    const GMI = window.UltraTextGen && window.UltraTextGen.glyphMetrics;
    if (GMI) {
      withFont(() => {
        GMI.reset();
        tileFitCache.clear();
        /* Tiles are re-placed in the DOM rather than rebuilt. The single-letter
           figure is assembled inside selectChar(), which also moves scroll and
           history, so calling it again to fix a coordinate would be the wrong
           tool. Every tile is the same 200x240 recipe whatever built it, so
           recomputing x/y covers all of them at once. */
        reflowGlyphTiles();
        /* The word surfaces do need a rebuild: their viewBox width is measured
           too, so a re-measure changes the box and not just the text inside it. */
        [renderNamePreview, renderGenPreview, renderDesignPreview,
         renderBannerPreview, renderPuzzlePreview, updateBatch].forEach((fn) => {
          if (typeof fn === "function") { try { fn(); } catch (e) { /* surface absent on this page */ } }
        });
        /* The single-letter figure is a word surface too: glyphPairOutline()
           sizes its viewBox from measured ink. Built before the face arrived,
           it kept the fallback's box, so on Playwrite FR and ID (tall, wide
           school scripts) the capital's top and the joined lowercase were cut
           off in the panel. Swap only the figure inside the paper preview;
           selectChar() is not re-run, so scroll and history stay put. */
        if (paperPreviewNode && activeChar != null) {
          const inner = paperPreviewNode.querySelector(".pt-paper-inner");
          if (inner && inner.firstChild) {
            try {
              inner.replaceChild(figureNode(activeChar), inner.firstChild);
              paintPaperPreview();
            } catch (e) { /* keep the figure already shown */ }
          }
        }
      });
    }

    /* Glyph-mode pages draw a Unicode math alphanumeric, so their letterform
       is whatever the OS substitutes; the family-name check can never see it.
       Once after the declared faces have settled, measure whether the family
       draws the codepoint at all. See noteGlyphCoverage(). */
    if (RENDER === "glyph" && document.fonts && document.fonts.ready) {
      const sample = renderGlyph("A");
      if (sample && sample !== "A") {
        document.fonts.ready
          .then(() => noteGlyphCoverage(sample, primaryFontName()))
          .catch(() => { /* measurement is best-effort */ });
      }
    }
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
  /* The row composer, published so the geometry can be exercised without a
     worksheet. It lives in this file rather than in a module of its own for
     one reason: a module needs a <script> tag, and that would be a hand edit
     to 20 pages in 7 languages -- the localization cost this whole feature is
     built to avoid. One implementation, one place, and the tests drive the
     real one rather than a copy that can drift from it. */
  window.UltraTextGen = window.UltraTextGen || {};
  window.UltraTextGen.practiceRow = {
    STYLES: PRACTICE_STYLES.slice(),
    DEFAULT: PRACTICE_DEFAULT,
    compose: practiceCompose,
    differ: practiceStylesDiffer,
    margin: practiceMargin,
    gap: practiceGap,
    get style() { return practiceStyle; },
    set style(v) { if (PRACTICE_STYLES.indexOf(v) >= 0) practiceStyle = v; }
  };

  if (document.readyState === "complete") {
    init();
  } else {
    document.addEventListener("DOMContentLoaded", init);
  }
})();
