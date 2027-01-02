/* ==========================================================
   counterReduce.js
   "Your text is 34 characters too long" is where every other counter
   stops. This is the part that fixes it.

   Each reducer is a pure string transform. The controller asks this
   module which reducers would actually save something FOR THE ACTIVE
   DESTINATION — savings are measured in that destination's own counting
   unit, so removing one emoji reports −2 on X (weighted) and −1 almost
   everywhere else, and straightening a curly quote reports the real
   win on SMS (it can take the whole message back from 70-character
   Unicode segments to 160-character GSM-7).

   The reducer this site is uniquely able to offer is `plain`: we are the
   site whose generator produces the styled Unicode that overflows these
   fields in the first place, so we are the one tool that can hand it
   back as plain text on one click.

   API: UltraTextGen.counterReduce
     .TRANSFORMS            [{ id, label, hint, fn, always?, tag?, noEnglishFallback? }]
     .suggest(text, limitId)  -> [{ id, label, hint, result, saved, tag?, noEnglishFallback? }]
     .joinWrappedLines(text) -> text with hard-wrapped lines rejoined
     .trimToFit(text, limitId, opts) -> string
     .inspect(text)         -> { invisible, nonGsm, styled, combining }
     .listHidden(text)      -> [{ cp, code, name, kind, index, line, col }]
     .cleanHidden(text)     -> text with odd spaces normalised, the rest removed
   ========================================================== */
(function () {
  "use strict";

  const ns = (window.UltraTextGen = window.UltraTextGen || {});

  /* ---------- fancy Unicode → plain ----------
     Most decorative alphabets (Mathematical Alphanumeric Symbols,
     fullwidth forms, circled letters) carry a Unicode compatibility
     decomposition, so NFKD returns the plain letter. Applied per
     character and only kept when the result is pure ASCII, so accented
     Latin (é → e + combining acute, not ASCII) and every non-Latin
     script are left untouched. Small caps and a few IPA-derived letters
     have no decomposition and need the explicit map below. */
  const SMALL_CAPS = {
    "ᴀ": "a", "ʙ": "b", "ᴄ": "c", "ᴅ": "d", "ᴇ": "e", "ꜰ": "f", "ɢ": "g",
    "ʜ": "h", "ɪ": "i", "ᴊ": "j", "ᴋ": "k", "ʟ": "l", "ᴍ": "m", "ɴ": "n",
    "ᴏ": "o", "ᴘ": "p", "ǫ": "q", "ʀ": "r", "ѕ": "s", "ᴛ": "t", "ᴜ": "u",
    "ᴠ": "v", "ᴡ": "w", "х": "x", "ʏ": "y", "ᴢ": "z"
  };

  /* Three entries of SMALL_CAPS are real letters of other scripts that
     small-caps generators borrow: Cyrillic х (Russian, Ukrainian…), ѕ
     (Macedonian dze) and ǫ (Navajo, Lithuanian). They are mapped only
     inside a word that also holds another styled letter, so "ʜᴇʟʟᴏ ѕᴍᴀʟʟ"
     un-styles while "хорошо" and "hǫ́ǫ́" stay as written. */
  const BORROWED = { "ѕ": 1, "х": 1, "ǫ": 1 };
  /* Ordinary text that NFKD would fold: Spanish, Portuguese, Italian and
     French ordinals (3º, nº 5, 1ª) and the trademark sign. No UTG style
     emits them, so folding them un-styles nothing and corrupts real text. */
  const KEEP = { "º": 1, "ª": 1, "™": 1 };
  const WORD_RE = /[\p{L}\p{M}]+|[^\p{L}\p{M}]+/gu;
  const LETTERISH = /[\p{L}\p{M}]/u;

  function foldChar(ch) {
    if (ch.codePointAt(0) < 128 || KEEP[ch]) return ch;
    const nfkd = ch.normalize("NFKD");
    return /^[A-Za-z0-9]+$/.test(nfkd) ? nfkd : ch;
  }

  function isStyled(ch) {
    if (BORROWED[ch]) return false;
    if (SMALL_CAPS[ch]) return true;
    return ch.codePointAt(0) >= 128 && foldChar(ch) !== ch;
  }

  /* Calls emit(original, plain) once per character. inspect() counts with
     the same walk, so the "N styled letters" line and the button agree. */
  function walkPlain(str, emit) {
    for (const part of str.match(WORD_RE) || []) {
      const chars = Array.from(part);
      if (!LETTERISH.test(chars[0])) {        // digits, spaces, punctuation: per character
        for (const ch of chars) emit(ch, foldChar(ch));
        continue;
      }
      const styledWord = chars.some(isStyled); // a real word is left whole
      for (const ch of chars) emit(ch, styledWord ? (SMALL_CAPS[ch] || foldChar(ch)) : ch);
    }
  }

  function toPlain(str) {
    if (!str) return "";
    let out = "";
    walkPlain(str, (ch, plain) => { out += plain; });
    return out;
  }

  /* ---------- emoji ---------- */
  let EMOJI_RE = null;
  try {
    // One element: a pictograph, its optional VS16, an optional skin tone, and an
    // optional tag run (the England/Scotland/Wales flags). A sequence is elements
    // joined by ZWJ, so a toned person inside a profession or a couple is still
    // consumed whole. Flags (two regional indicators) and keycaps are their own
    // shapes: none of their code points is Extended_Pictographic.
    const EL = "\\p{Extended_Pictographic}\\uFE0F?\\p{Emoji_Modifier}?(?:[\\u{E0020}-\\u{E007E}]+\\u{E007F})?";
    EMOJI_RE = new RegExp(
      "[0-9#*]\\uFE0F?\\u20E3|\\p{Regional_Indicator}{2}|" + EL + "(?:\\u200D" + EL + ")*|\\p{Emoji_Modifier}",
      "gu"
    );
  } catch (e) {
    EMOJI_RE = /[‼-㊙\u{1F000}-\u{1FAFF}]/gu;
  }

  function stripEmoji(str) {
    if (!str) return "";
    const out = str.replace(EMOJI_RE, "");
    if (out === str) return str;
    // Only tidy the gaps the removal itself opened — never claim the
    // space-collapsing win, that is its own reducer with its own label.
    return out.replace(/ {2,}/g, " ").replace(/ +$/gm, "");
  }

  /* ---------- smart punctuation → GSM-safe ASCII ---------- */
  const PUNCT = {
    "‘": "'", "’": "'", "‚": "'", "‛": "'",
    "“": '"', "”": '"', "„": '"', "‟": '"',
    "–": "-", "—": "-", "―": "-", "−": "-",
    "…": "...", "•": "*", "·": "*",
    "«": '"', "»": '"', "‹": "'", "›": "'",
    " ": " ", " ": " ", " ": " ", " ": " ",
    " ": " ", " ": " ", " ": " ", " ": " ",
    " ": " ", " ": " ", "　": " ", "‑": "-",
    "™": "TM", "®": "(R)", "©": "(c)"
  };

  function straighten(str) {
    if (!str) return "";
    let out = "";
    for (const ch of str) out += (PUNCT[ch] != null ? PUNCT[ch] : ch);
    return out;
  }

  /* ---------- whitespace ---------- */
  function collapseSpaces(str) {
    if (!str) return "";
    return str
      .split("\n")
      .map((line) => line.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+$/g, ""))
      .join("\n")
      .replace(/^\s+|\s+$/g, "");
  }

  function collapseBlankLines(str) {
    if (!str) return "";
    return str.replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
  }

  /* ---------- invisible characters ----------
     Built from the HIDDEN table further down, so the remove button, the inspect
     chip and the hidden-character list agree on what is invisible (before this
     the button knew 13 code points and the list knew 39). Left alone on purpose:
     the zero-width joiner inside an emoji sequence (joinsEmoji) or where it
     shapes Indic and Arabic-script writing (keepsMeaning); and U+2800, which is the word space inside braille text, so it goes
     only from text that holds no other braille cell. Spaces (NBSP, thin space)
     are not removed here: cleanHidden() turns them into normal spaces.
     Also kept, by keepsMeaning() below: a zero-width non-joiner between two
     letters of a script that spells with it (Persian, Hindi, Bengali) or after a
     virama, and the
     left-to-right, right-to-left and Arabic letter marks in text that holds
     Arabic or Hebrew letters, where they fix the order of numbers and
     punctuation. In Latin text all of these are noise and still go. */
  let invisibleRe = null;
  const BRAILLE_CELL_RE = /[\u2801-\u28FF]/;
  const RTL_LETTER_RE = /(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
  const JOINING_LETTER_RE = /[\p{L}\p{M}]/u;
  const LATIN_RE = /\p{Script=Latin}/u;

  function isScriptLetter(ch) {
    return !!ch && JOINING_LETTER_RE.test(ch) && !LATIN_RE.test(ch);
  }

  // Viramas (combining class 9) of the Indic and related scripts. A joiner
  // beside one chooses the written form: Sinhala rakar, Bengali ya-phalaa,
  // Devanagari half form and eyelash ra, the legacy Malayalam chillu.
  const VIRAMA_RE = /[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA\u1039\u103A\u17D2\u1A60\u1B44\u1BAA\u1BAB\uA8C4\uA953\uA9C0\uAAF6\uABED\u{11046}\u{110B9}\u{11133}\u{111C0}\u{11235}\u{1134D}\u{11442}\u{114C2}\u{115BF}\u{1163F}\u{116B6}]/u;
  // Cursive scripts, where a joiner asks for a joining shape even at a word edge.
  const CURSIVE_RE = /[\p{Script_Extensions=Arabic}\p{Script_Extensions=Syriac}\p{Script_Extensions=Nko}\p{Script_Extensions=Mongolian}\p{Script_Extensions=Adlam}]/u;
  const LETTER_RE = /\p{L}/u;
  const MARK_RE = /\p{M}/u;

  function isCursiveLetter(ch) {
    return !!ch && LETTER_RE.test(ch) && CURSIVE_RE.test(ch);
  }

  /** A joiner that changes how the writing next to it is shaped. Only the direct
      neighbours count, so a run of joiners keeps at most the meaningful one. */
  function joinsScript(chars, i) {
    const prev = chars[i - 1], next = chars[i + 1];
    if (prev && VIRAMA_RE.test(prev)) return true;
    // Khmer writes a joiner before the register shifters MUUSIKATOAN and TRIISAP.
    if ((next === "\u17C9" || next === "\u17CA") && isScriptLetter(prev)) return true;
    if (next && VIRAMA_RE.test(next) && isScriptLetter(prev)) return true;
    let j = i - 1;
    while (j >= 0 && MARK_RE.test(chars[j])) j--;
    return isCursiveLetter(chars[j]) || isCursiveLetter(next);
  }

  /** True when the hidden character at chars[i] is part of the writing, not
      noise: ZWJ or ZWNJ that shapes a non-Latin word, or a bidi mark in
      right-to-left text. */
  function keepsMeaning(chars, i, hasRtl) {
    const cp = chars[i].codePointAt(0);
    if (cp === 0x200D) return joinsScript(chars, i);
    if (cp === 0x200C) {
      return VIRAMA_RE.test(chars[i - 1] || "") ||
        (isScriptLetter(chars[i - 1]) && isScriptLetter(chars[i + 1]));
    }
    if (cp === 0x200E || cp === 0x200F || cp === 0x061C) return hasRtl;
    return false;
  }

  function invisibleRegex() {
    if (!invisibleRe) {
      const cps = Object.keys(HIDDEN).map(Number).filter((cp) =>
        HIDDEN[cp][1] !== "space");
      invisibleRe = new RegExp("[" + cps.map((cp) => "\\u{" + cp.toString(16) + "}").join("") + "]", "gu");
    }
    return invisibleRe;
  }

  function stripInvisible(str) {
    const s = str || "";
    const re = invisibleRegex();
    re.lastIndex = 0;
    if (!re.test(s)) return s;
    const keepBlank = BRAILLE_CELL_RE.test(s);
    const hasRtl = RTL_LETTER_RE.test(s);
    const chars = Array.from(s);
    let out = "";
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      re.lastIndex = 0;
      if (!re.test(ch) || (keepBlank && ch === "\u2800") ||
          (ch === "\u200D" && joinsEmoji(chars, i)) || keepsMeaning(chars, i, hasRtl)) out += ch;
    }
    return out;
  }

  function countInvisible(str) {
    const s = str || "";
    return Array.from(s).length - Array.from(stripInvisible(s)).length;
  }

  /* ---------- zalgo / stacked diacritics ---------- */
  const COMBINING_RE = /[̀-ͯ҃-҉᪰-᫿᷀-᷿⃐-⃰︠-︯]/g;

  const MARK_RUN_RE = /([^\p{M}]?)(\p{M}+)/gu;
  const KEYCAP_BASE_RE = /^[0-9#*]$/;
  // Lines drawn over or under a letter (struck, underlined, slashed text) are
  // decoration even one at a time; no language's spelling composes with them.
  const LINE_MARK_RE = /[\u0305\u0332-\u0338]/g;

  /* Stacked means two or more of these marks left on one character after NFC has
     composed what it can, so accented text typed as base + mark (Vietnamese,
     French, Russian) is not stacked. U+20E3 on a digit, # or * is a keycap
     emoji, not a diacritic. */
  function stripCombining(str) {
    return (str || "").replace(MARK_RUN_RE, (run, base, marks) => {
      const keycap = KEYCAP_BASE_RE.test(base);
      const isMark = (m) => !(keycap && m === "\u20E3");
      const left = (run.normalize("NFC").match(COMBINING_RE) || []).filter(isMark);
      // Below two marks, only the drawn lines go; an accent stays.
      if (left.length < 2) return run.replace(LINE_MARK_RE, "");
      return base + marks.replace(COMBINING_RE, (m) => (isMark(m) ? "" : m));
    });
  }

  /* ---------- hard-wrapped lines ----------
     Text pasted from an email or a PDF arrives with a line break at the end of
     every printed line. This rejoins those lines into paragraphs and keeps
     everything the writer meant as structure:
       - a run of two or more breaks (a paragraph break) stays exactly as it
         was, and so does a break next to a line holding only whitespace;
       - a break next to a list line (one starting with -, * or •, or with a
         number followed by . or ) and a space) stays, on either side, so a
         list item never merges into the prose around it;
       - any other break becomes one space, taking the spaces and tabs around
         it; between two letters of a script written without spaces (Chinese,
         Japanese, Thai...) it becomes nothing, unless the writer had a space
         there;
       - a line ending in a letter and a hyphen joins the next line with no
         space and the hyphen removed, but only when the next line starts with
         a lowercase letter: "infor-/mation" is one word, "Well-/Known" keeps
         its hyphen.
     \r\n and a lone \r count as one break. When no line is joined, the input
     comes back untouched (CR included), so the button is never offered for a
     text that has nothing to join. Nothing is cut: the only characters removed
     are line breaks, the spaces and tabs beside a joined break, and a hyphen
     (each one UTF-16 unit), so no grapheme cluster can be split. */
  const LIST_LINE_RE = /^[ \t]*(?:[-*•]|\d+[.)](?=[ \t]|$))/u;
  const WRAP_HYPHEN_RE = /\p{L}\p{M}*[-‐­]$/u;
  const LOWER_START_RE = /^\p{Ll}/u;
  const UNSPACED_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}　-〿＀-￯]/u;
  const LAST_CP_RE = /[\s\S]$/u;
  const FIRST_CP_RE = /^[\s\S]/u;

  function isBlankLine(line) {
    return !/\S/.test(line);
  }

  function trimLineEnd(line) {
    let end = line.length;
    while (end > 0 && (line.charCodeAt(end - 1) === 32 || line.charCodeAt(end - 1) === 9)) end--;
    return line.slice(0, end);
  }

  function trimLineStart(line) {
    let start = 0;
    while (start < line.length && (line.charCodeAt(start) === 32 || line.charCodeAt(start) === 9)) start++;
    return line.slice(start);
  }

  function joinWrappedLines(str) {
    const src = str || "";
    if (src.indexOf("\n") === -1 && src.indexOf("\r") === -1) return src;
    const lines = src.replace(/\r\n?/g, "\n").split("\n");
    // glue[i] replaces the break before lines[i]: null keeps the break, "-"
    // marks a hyphen join, any other value is the joining string (" " or "").
    const glue = new Array(lines.length).fill(null);
    let joins = 0;
    for (let i = 1; i < lines.length; i++) {
      const a = lines[i - 1];
      const b = lines[i];
      if (isBlankLine(a) || isBlankLine(b) || LIST_LINE_RE.test(a) || LIST_LINE_RE.test(b)) continue;
      const head = trimLineEnd(a);
      const tail = trimLineStart(b);
      joins++;
      if (WRAP_HYPHEN_RE.test(head) && LOWER_START_RE.test(tail)) { glue[i] = "-"; continue; }
      const spaced = head.length !== a.length || tail.length !== b.length;
      const last = (LAST_CP_RE.exec(head) || [""])[0];
      const first = (FIRST_CP_RE.exec(tail) || [""])[0];
      glue[i] = !spaced && UNSPACED_RE.test(last) && UNSPACED_RE.test(first) ? "" : " ";
    }
    if (!joins) return src;
    let out = "";
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i];
      if (i > 0 && glue[i] !== null) line = trimLineStart(line);
      if (i + 1 < lines.length && glue[i + 1] !== null) {
        line = trimLineEnd(line);
        if (glue[i + 1] === "-") line = line.slice(0, -1);
      }
      if (i > 0) out += glue[i] === null ? "\n" : glue[i] === "-" ? "" : glue[i];
      out += line;
    }
    return out;
  }

  /* ---------- hashtags ---------- */
  function stripHashtags(str) {
    if (!str) return "";
    const out = str.replace(/(^|\s)#[^\s#]+/g, "$1");
    if (out === str) return str;
    return out.replace(/ {2,}/g, " ").replace(/ +$/gm, "").replace(/\s+$/, "");
  }

  const TRANSFORMS = [
    // `always`: offered whenever it changes the text, even at a saving of 0.
    // A styled letter is one code point, so on every code-point destination
    // the saving is 0 — yet a field that rejects or mangles styled letters
    // is exactly why someone wants plain text back.
    { id: "plain", label: "Convert fancy text to plain", hint: "Styled Unicode letters cost 2 units each in most fields.", fn: toPlain, always: true },
    { id: "invisible", label: "Remove invisible characters", hint: "Zero-width and filler characters you cannot see but the field counts.", fn: stripInvisible },
    { id: "combining", label: "Remove stacked diacritics", hint: "Glitch/zalgo marks add a character each.", fn: stripCombining },
    { id: "emoji", label: "Remove emoji", hint: "Emoji cost 2 on X and flip an SMS to 70-character segments.", fn: stripEmoji },
    { id: "quotes", label: "Straighten quotes and dashes", hint: "Curly quotes and em dashes are what usually breaks GSM-7 on SMS.", fn: straighten },
    { id: "spaces", label: "Collapse double spaces", hint: "Repeated spaces and trailing whitespace.", fn: collapseSpaces },
    { id: "blanklines", label: "Collapse blank lines", hint: "Three or more line breaks in a row.", fn: collapseBlankLines },
    { id: "hashtags", label: "Remove hashtags", hint: "Move them to a comment instead.", fn: stripHashtags },
    // Last, so on a tie it never pushes an older fix out of the four the bar
    // shows. A join usually saves nothing (one break becomes one space), so it
    // is offered whenever it changes the text, and `tag` is what its button
    // shows at a saving of 0. `noEnglishFallback`: a translated page shows it
    // only when it carries this id's label and hint (counterController.js).
    { id: "joinlines", label: "Join wrapped lines", hint: "Rejoins lines broken by an email or PDF, keeping paragraph breaks.", fn: joinWrappedLines, always: true, tag: "\u21B5\u00A0\u2192\u00A0\u2423", noEnglishFallback: true }
  ];

  /* Letters with no GSM-7 form that fold to one that has: Polish ł, Czech ů,
     Turkish ş, Vietnamese ạ. GSM-7 keeps é è ù ì ò ç Ñ ñ Ä Ö Ü ä ö ü ß and the
     Scandinavian å ø æ, so those are never touched. The fold changes spelling
     (łódź becomes lodz), so it only runs when the text would otherwise stay in
     70-character Unicode segments, and the button says so. */
  const ACCENT_FOLD = {
    "ł": "l", "Ł": "L", "đ": "d", "Đ": "D", "ð": "d", "Ð": "D", "ħ": "h", "Ħ": "H",
    "ı": "i", "œ": "oe", "Œ": "OE", "þ": "th", "Þ": "Th"
  };

  function isGsm7(str) {
    const counts = ns.counterCounts;
    return counts ? counts.gsmInfo(str).encoding === "GSM-7" : true;
  }

  function foldAccents(str) {
    const memo = {};
    let out = "";
    for (const ch of str || "") {
      if (!(ch in memo)) {
        let folded = ch;
        if (!isGsm7(ch)) {
          const candidate = ACCENT_FOLD[ch] || ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
          if (candidate !== ch && candidate && isGsm7(candidate)) folded = candidate;
        }
        memo[ch] = folded;
      }
      out += memo[ch];
    }
    return out;
  }

  /** straighten + strip the things that force UCS-2, in one move. Accents are
      folded only when everything else still leaves the text in Unicode mode. */
  function gsmSafe(str, opts) {
    const base = collapseSpaces(stripEmoji(stripInvisible(toPlain(straighten(str || "")))));
    if (opts && opts.accents === false) return base;
    return isGsm7(base) ? base : collapseSpaces(foldAccents(base));
  }

  /** User-perceived characters, so a cut never lands inside an emoji sequence
      (a family emoji cut at a joiner), a flag pair or a base + combining mark. */
  const clusterSegmenter = (typeof Intl !== "undefined" && Intl.Segmenter)
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

  function clusters(str) {
    if (!clusterSegmenter) return Array.from(str || "");
    return Array.from(clusterSegmenter.segment(str || ""), (x) => x.segment);
  }

  function measureFor(text, limitId) {
    const rules = ns.counterRules;
    return rules ? rules.measure(text, limitId) : Array.from(text || "").length;
  }

  /**
   * Which reducers actually help, for this text and this destination.
   * Ordered by how much each saves. Only non-zero savings are returned,
   * so the UI never offers a button that would do nothing — except an
   * `always` reducer, which is returned whenever it changes the text
   * (saved: 0 when the destination does not charge extra for it).
   */
  function suggest(text, limitId) {
    const base = measureFor(text, limitId);
    const out = [];

    // SMS special case: individual reducers can each save nothing while the
    // combination is worth real money — one non-GSM character anywhere holds
    // the whole message in 70-character Unicode segments.
    const rules = ns.counterRules;
    if (rules && (rules.ruleById(limitId).countMode === "gsm")) {
      const info = ns.counterCounts.gsmInfo(text || "");
      if (info.encoding === "UCS-2") {
        const fixed = gsmSafe(text);
        const after = ns.counterCounts.gsmInfo(fixed);
        if (after.encoding === "GSM-7") {
          const folded = fixed !== gsmSafe(text, { accents: false });
          out.push({
            id: "gsm-safe",
            label: "Make it SMS-safe (back to 160 per segment)",
            hint: (folded
              ? "Swaps accented letters for plain ones (ł becomes l), which changes the spelling, and removes what else forces Unicode mode: "
              : "Removes the characters forcing Unicode mode: ") + info.flipChars.slice(0, 5).join(" "),
            result: fixed,
            saved: Math.max(0, base - measureFor(fixed, limitId)),
            segmentsBefore: info.segments,
            segmentsAfter: after.segments
          });
        }
      }
    }
    TRANSFORMS.forEach((t) => {
      let result;
      try { result = t.fn(text); } catch (e) { return; }
      if (result === text) return;
      const saved = base - measureFor(result, limitId);
      if (!(saved > 0 || t.always)) return;
      const s = { id: t.id, label: t.label, hint: t.hint, result, saved: Math.max(0, saved) };
      // Only the reducers that declare them carry these keys, so every other
      // suggestion keeps exactly the shape it had.
      if (t.tag) s.tag = t.tag;
      if (t.noEnglishFallback) s.noEnglishFallback = true;
      out.push(s);
    });
    return out.sort((a, b) => b.saved - a.saved);
  }

  /**
   * Cut to the limit on a word boundary (never mid-word), measured in the
   * destination's own counting unit. `ellipsis` appends "…" inside budget.
   */
  function trimToFit(text, limitId, opts) {
    const options = opts || {};
    const suffix = options.ellipsis ? "…" : "";
    if (!text) return "";

    const rules = ns.counterRules;
    const rule = rules ? rules.ruleById(limitId) : null;
    // SMS is segment-based: the meaningful target is one segment, and which
    // segment size applies depends on the encoding the text currently forces.
    let limit = options.limit;
    if (!limit && rule) {
      limit = rule.limit;
      if (rule.countMode === "gsm" && rules) limit = rules.analyze(text, limitId).limit;
    }
    if (!limit) return text;
    /* A rule with a second cap in UTF-8 bytes (Bluesky) fits only inside both. */
    const maxBytes = !options.limit && rule && rule.maxBytes;
    const over = (s) => measureFor(s, limitId) > limit ||
      (maxBytes ? ns.counterCounts.utf8Bytes(s) > maxBytes : false);
    if (!over(text)) return text;

    const words = text.split(/(\s+)/);
    let acc = "";
    for (let i = 0; i < words.length; i++) {
      const next = acc + words[i];
      if (over(next + suffix)) break;
      acc = next;
    }
    acc = acc.replace(/\s+$/, "");
    if (!acc) {
      // A single word longer than the whole limit — cut inside it.
      const chars = clusters(text);
      let built = "";
      for (let i = 0; i < chars.length; i++) {
        if (over(built + chars[i] + suffix)) break;
        built += chars[i];
      }
      acc = built;
    }
    return acc + (acc && suffix ? suffix : "");
  }

  /* ---------- hidden-character list ----------
     The inspect line says HOW MANY invisible characters a text holds. This
     says WHICH ones and WHERE, because the people who search for it are
     debugging: a zero-width space that broke their code, a narrow no-break
     space a chat model wrote instead of a space, a CHAR(160) that makes an
     Excel lookup miss. Three kinds, because they need different fixes:
       space     — a non-standard space; cleaned to a normal space
       invisible — renders as nothing; cleaned by removing it
       direction — a bidi control; cleaned by removing it
     A zero-width joiner between two emoji is part of the emoji (family,
     profession sequences) and is never listed or removed. Nor is a character
     keepsMeaning() says belongs to the writing (ZWNJ in Persian, a bidi mark
     in Arabic or Hebrew text). */
  const HIDDEN = {
    0x00A0: ["No-Break Space", "space"],
    0x00AD: ["Soft Hyphen", "invisible"],
    0x034F: ["Combining Grapheme Joiner", "invisible"],
    0x061C: ["Arabic Letter Mark", "direction"],
    0x115F: ["Hangul Choseong Filler", "invisible"],
    0x1160: ["Hangul Jungseong Filler", "invisible"],
    0x17B4: ["Khmer Vowel Inherent Aq", "invisible"],
    0x17B5: ["Khmer Vowel Inherent Aa", "invisible"],
    0x180E: ["Mongolian Vowel Separator", "invisible"],
    0x2000: ["En Quad", "space"],
    0x2001: ["Em Quad", "space"],
    0x2002: ["En Space", "space"],
    0x2003: ["Em Space", "space"],
    0x2004: ["Three-Per-Em Space", "space"],
    0x2005: ["Four-Per-Em Space", "space"],
    0x2006: ["Six-Per-Em Space", "space"],
    0x2007: ["Figure Space", "space"],
    0x2008: ["Punctuation Space", "space"],
    0x2009: ["Thin Space", "space"],
    0x200A: ["Hair Space", "space"],
    0x200B: ["Zero Width Space", "invisible"],
    0x200C: ["Zero Width Non-Joiner", "invisible"],
    0x200D: ["Zero Width Joiner", "invisible"],
    0x200E: ["Left-to-Right Mark", "direction"],
    0x200F: ["Right-to-Left Mark", "direction"],
    0x202A: ["Left-to-Right Embedding", "direction"],
    0x202B: ["Right-to-Left Embedding", "direction"],
    0x202C: ["Pop Directional Formatting", "direction"],
    0x202D: ["Left-to-Right Override", "direction"],
    0x202E: ["Right-to-Left Override", "direction"],
    0x202F: ["Narrow No-Break Space", "space"],
    0x205F: ["Medium Mathematical Space", "space"],
    0x2060: ["Word Joiner", "invisible"],
    0x2061: ["Function Application", "invisible"],
    0x2062: ["Invisible Times", "invisible"],
    0x2063: ["Invisible Separator", "invisible"],
    0x2064: ["Invisible Plus", "invisible"],
    0x2066: ["Left-to-Right Isolate", "direction"],
    0x2067: ["Right-to-Left Isolate", "direction"],
    0x2068: ["First Strong Isolate", "direction"],
    0x2069: ["Pop Directional Isolate", "direction"],
    0x2800: ["Braille Pattern Blank", "invisible"],
    0x3000: ["Ideographic Space", "space"],
    0x3164: ["Hangul Filler", "invisible"],
    0xFEFF: ["Zero Width No-Break Space (BOM)", "invisible"],
    0xFFA0: ["Halfwidth Hangul Filler", "invisible"]
  };
  const PICTO_RE = /\p{Extended_Pictographic}/u;
  const EMOJI_MOD_RE = /\p{Emoji_Modifier}/u;

  /** A joiner inside an emoji sequence. The character before it is often not the
      pictograph itself: U+FE0F (rainbow flag, heart on fire) or a skin-tone
      modifier (a toned astronaut) sits between the two, so look back past those. */
  function joinsEmoji(chars, i) {
    let j = i - 1;
    while (j >= 0 && (chars[j] === "\uFE0F" || EMOJI_MOD_RE.test(chars[j]))) j--;
    return j >= 0 && i < chars.length - 1 && PICTO_RE.test(chars[j]) && PICTO_RE.test(chars[i + 1]);
  }

  function hexCp(cp) {
    return "U+" + cp.toString(16).toUpperCase().padStart(4, "0");
  }

  /** Every hidden character, in order: { cp, code, name, kind, index, line, col }.
      index/col count code points from 1, the way an editor's column does. */
  function listHidden(text) {
    const chars = Array.from(text || "");
    const out = [];
    const hasRtl = RTL_LETTER_RE.test(text || "");
    let line = 1, col = 0;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (ch === "\n") { line++; col = 0; continue; }
      col++;
      const cp = ch.codePointAt(0);
      const hit = HIDDEN[cp];
      if (!hit) continue;
      if (cp === 0x200D && joinsEmoji(chars, i)) continue;
      if (keepsMeaning(chars, i, hasRtl)) continue;
      out.push({ cp: cp, code: hexCp(cp), name: hit[0], kind: hit[1], index: i + 1, line: line, col: col });
    }
    return out;
  }

  /** The same text with every listed character fixed: odd spaces become a
      normal space, everything else is removed. Meaningful joiners are kept. */
  function cleanHidden(text) {
    const chars = Array.from(text || "");
    const hits = {};
    listHidden(text).forEach(function (h) { hits[h.index - 1] = h; });
    let out = "";
    for (let i = 0; i < chars.length; i++) {
      const h = hits[i];
      if (!h) out += chars[i];
      else if (h.kind === "space") out += " ";
    }
    return out;
  }

  /** What is in this text that the user cannot see but the field counts. */
  function inspect(text) {
    const s = text || "";
    const invisible = countInvisible(s);
    const combining = s.length - stripCombining(s).length;
    let styled = 0;
    walkPlain(s, (ch, plain) => { if (plain !== ch) styled++; });
    const counts = ns.counterCounts;
    const nonGsm = counts ? counts.gsmInfo(s).flipChars : [];
    return { invisible, combining, styled, nonGsm };
  }

  ns.counterReduce = { TRANSFORMS, suggest, trimToFit, inspect, toPlain, gsmSafe, listHidden, cleanHidden, joinWrappedLines };
})();
