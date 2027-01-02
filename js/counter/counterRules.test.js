/* ==========================================================
   counterRules.test.js
   Assertions for the pure half of the counter: the counting modes, the
   GSM-7 encoding flips per language, every reducer, trimToFit's boundary
   behaviour, and the integrity of the LIMITS table itself.

   No DOM, no dependencies, no runner:
       node js/counter/counterRules.test.js
   Exits non-zero on the first failure, and prints every assertion.

   The DOM half — picker, live count, inspect line, fix bar, undo, fit grid
   — lives in counter.test.html, because it needs a real browser.

   This file exists because a page whose entire value proposition is
   numerical correctness had shipped a wrong number: Bluesky was billing
   code points while the page's own reference table said graphemes, so a
   family emoji cost 7 instead of 1. A visual check never catches that.
   ========================================================== */
const fs = require("fs");
global.window = {};
new Function(fs.readFileSync(__dirname + "/counterRules.js","utf8"))();
new Function(fs.readFileSync(__dirname + "/counterReduce.js","utf8"))();
const { counterRules: R, counterCounts: C, counterReduce: D } = window.UltraTextGen;

let fail = 0;
const t = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log((ok ? "PASS " : "FAIL ") + name + "  got=" + JSON.stringify(got) + (ok ? "" : " want=" + JSON.stringify(want)));
};

// --- counting modes ---
t("x-weighted: url = 23", R.measure("https://example.com/a/very/long/path/indeed", "x-post"), 23);
t("x-weighted: emoji = 2", R.measure("🙂", "x-post"), 2);
t("x-weighted: ascii = 1", R.measure("hello", "x-post"), 5);
t("bluesky counts graphemes", R.measure("👨‍👩‍👧‍👦", "bluesky-post"), 1);
t("utf8 bytes of CJK", C.utf8Bytes("漢字"), 6);
t("utf16 of styled letter", C.utf16Units("𝗔"), 2);

// --- Korean portal byte convention (Hangul = 2, ASCII = 1; the older EUC-KR / CP949 way) ---
t("hangul2: syllables are 2", C.hangul2Bytes("한글"), 4);
t("hangul2: ascii and space are 1", C.hangul2Bytes("ab 1"), 4);
t("hangul2: mixed", C.hangul2Bytes("자기소개서 AB 12"), 5 * 2 + 1 + 2 + 1 + 2);
t("hangul2: empty and nullish", [C.hangul2Bytes(""), C.hangul2Bytes(null), C.hangul2Bytes(undefined)], [0, 0, 0]);
t("hangul2: one code point outside the BMP counts once (2), not per surrogate", C.hangul2Bytes("𝗔"), 2);
t("hangul2: hanja are 2", C.hangul2Bytes("漢字"), 4);
t("hangul2: 600 syllables are 1200 bytes", C.hangul2Bytes("가".repeat(600)), 1200);
t("utf8 of hangul unchanged (3 per syllable)", C.utf8Bytes("한글"), 6);

// --- SMS ---
const gsmPlain = C.gsmInfo("Hello there, this is a plain message.");
t("plain sms is GSM-7", gsmPlain.encoding, "GSM-7");
t("plain sms 1 segment", gsmPlain.segments, 1);
const gsmEmoji = C.gsmInfo("Hello 🙂");
t("emoji flips to UCS-2", gsmEmoji.encoding, "UCS-2");
t("umlaut stays GSM-7", C.gsmInfo("Grüße schön").encoding, "GSM-7");
t("cyrillic flips to UCS-2", C.gsmInfo("Привет").encoding, "UCS-2");
t("polish diacritic flips", C.gsmInfo("zażółć").encoding, "UCS-2");

// --- reducers ---
t("toPlain: styled -> ascii", D.toPlain("𝗕𝗼𝗹𝗱 𝓼𝓬𝓻𝓲𝓹𝓽"), "Bold script");
t("toPlain: keeps accents", D.toPlain("café niño"), "café niño");
t("toPlain: keeps CJK", D.toPlain("漢字テスト"), "漢字テスト");
t("toPlain: small caps", D.toPlain("ʜᴇʟʟᴏ"), "hello");
// Real letters of other scripts and ordinals stay as written: "Convert fancy text
// to plain" once turned хорошо into xорошо and 3º into 3o.
t("toPlain: keeps Russian х", D.toPlain("хорошо"), "хорошо");
t("toPlain: keeps a Russian sentence", D.toPlain("Привет, хорошо!"), "Привет, хорошо!");
t("toPlain: keeps Macedonian dze", D.toPlain("Ѕлава ѕвезда"), "Ѕлава ѕвезда");
t("toPlain: keeps Spanish ordinals", D.toPlain("3º piso, nº 5"), "3º piso, nº 5");
t("toPlain: keeps feminine ordinal", D.toPlain("1ª"), "1ª");
t("toPlain: keeps trademark", D.toPlain("Brand™"), "Brand™");
t("toPlain: keeps Navajo ǫ", D.toPlain("hózhǫ́"), "hózhǫ́");
t("toPlain: borrowed letters un-style inside a styled word", D.toPlain("ʜᴇʟʟᴏ ѕᴍᴀʟʟ ᴄᴀᴘѕ"), "hello small caps");
t("toPlain: Cyrillic м is not borrowed", D.toPlain("ѕмᴀʟʟ"), "sмall");
t("toPlain: ǫ in small caps", D.toPlain("ǫᴜɪᴄᴋ"), "quick");
t("toPlain: mixed line keeps the real word", D.toPlain("ʜᴇʟʟᴏ хорошо"), "hello хорошо");
t("toPlain: styled digits still fold", D.toPlain("𝟓 ① ﬁle"), "5 1 file");
t("inspect: Russian and ordinals hold no styled letters", D.inspect("Привет, хорошо! 3º nº 5 Brand™").styled, 0);
t("inspect: counts the styled word only", D.inspect("ʜᴇʟʟᴏ хорошо").styled, 5);
t("gsmSafe recovers GSM-7", C.gsmInfo(D.gsmSafe("“Hello” — it’s 🙂 fine")).encoding, "GSM-7");

// --- R-02: fancy -> plain is offered on code-point destinations too ---
// A styled letter is one code point, so the saving there is 0; before this the
// button was hidden on 15 of 17 destination families while the page reported
// "N styled Unicode letters".
(function () {
  const styledName = "𝗕𝗼𝗹𝗱 𝓃𝒶𝓂𝑒";
  const ids = R.LIMITS ? R.LIMITS.map(l => l.id) : [];
  let missing = ids.filter(id => !D.suggest(styledName, id).some(s => s.id === "plain"));
  t("plain offered on every destination for styled text", missing, []);
  t("plain never offered on plain ASCII", ids.filter(id => D.suggest("plain name", id).some(s => s.id === "plain")), []);
  t("plain saving is never negative", ids.every(id => D.suggest(styledName, id).every(s => s.saved >= 0)), true);
})();

// --- suggest() only offers real savings ---
const sug = D.suggest("Just plain ascii text with no problems at all.", "x-post");
t("clean text: no suggestions", sug.length, 0);
const sug2 = D.suggest("𝗕𝗼𝗹𝗱 text 🙂  with  gaps #tag", "x-post").map(s => s.id + ":" + s.saved);
console.log("     suggestions on messy text ->", sug2.join(", "));
t("messy text: every saving > 0", sug2.every(s => Number(s.split(":")[1]) > 0), true);

// --- join wrapped lines (email / PDF paste) ---
// The fixtures the build brief names first, then the edges around them.
{
  const J = D.joinWrappedLines;
  const offered = (text, limit) => D.suggest(text, limit || "x-post").some((s) => s.id === "joinlines");
  t("join: a single break inside a paragraph becomes a space, the paragraph break stays",
    J("line one\nline two\n\nnext paragraph"), "line one line two\n\nnext paragraph");
  t("join: letter + hyphen + lowercase joins with no space and no hyphen", J("infor-\nmation"), "information");
  t("join: a capital after the hyphen keeps the hyphen and gets a space", J("Well-\nKnown"), "Well- Known");
  t("join: a three-item list keeps its breaks", J("- eggs\n- milk\n- bread"), "- eggs\n- milk\n- bread");
  t("join: CRLF gives the same output as LF",
    J("line one\r\nline two\r\n\r\nnext paragraph"), J("line one\nline two\n\nnext paragraph"));
  t("join: text with no single break comes back unchanged", J("para one\n\npara two"), "para one\n\npara two");
  t("join: ... and is not offered", offered("para one\n\npara two"), false);
  t("join: offered when it changes the text, at a saving of 0", D.suggest("line one\nline two", "x-post")
    .filter((s) => s.id === "joinlines").map((s) => [s.saved, s.result]), [[0, "line one line two"]]);

  // paragraph breaks are kept exactly as they were
  t("join: a run of three breaks is kept as three", J("a\nb\n\n\nc\nd"), "a b\n\n\nc d");
  t("join: a whitespace-only line counts as a paragraph break", J("a\nb\n  \nc"), "a b\n  \nc");
  t("join: CRLF paragraph breaks keep their count", J("a\r\nb\r\n\r\n\r\nc"), "a b\n\n\nc");
  t("join: CRLF text with nothing to join keeps its CR", J("para one\r\n\r\npara two"), "para one\r\n\r\npara two");
  t("join: a lone CR is a break", J("a\rb"), "a b");
  t("join: the spaces and tabs around a joined break collapse to one space", J("one  \t\n   two"), "one two");
  t("join: a joined result holds no CR", /\r/.test(J("a\r\nb\r\nc")), false);

  // lists
  t("join: numbered items with . or ) keep their breaks", J("1. one\n2) two\n10. ten"), "1. one\n2) two\n10. ten");
  t("join: the break before a list keeps the list apart", J("Bring:\n- eggs\n- milk"), "Bring:\n- eggs\n- milk");
  t("join: the break after a list item keeps it apart from prose", J("- eggs\nThanks"), "- eggs\nThanks");
  t("join: * and • are list markers too", J("* one\n• two"), "* one\n• two");
  t("join: a decimal at a line start is not a list", J("rose by\n2.5 percent"), "rose by 2.5 percent");

  // hyphens
  t("join: a hyphen after a digit is not a word break", J("2020-\n2021"), "2020- 2021");
  t("join: U+2010 HYPHEN joins like -", J("infor‐\nmation"), "information");
  t("join: a soft hyphen at a line end joins and goes", J("infor­\nmation"), "information");
  t("join: a letter with a combining mark before the hyphen still joins", J("ü-\nber"), "über");
  t("join: trailing spaces after the hyphen do not stop the join", J("infor-  \nmation"), "information");
  t("join: a spaced dash is not a hyphen", J("this -\nthat"), "this - that");

  // scripts: never a space inside Chinese, Japanese or Thai text, always one in Korean
  t("join: Chinese lines join with no space", J("中文段落的第一行\n第二行繼續"), "中文段落的第一行第二行繼續");
  t("join: Japanese lines join with no space", J("これは長い文の\n続きです。"), "これは長い文の続きです。");
  t("join: Thai lines join with no space", J("สวัสดี\nครับ"), "สวัสดีครับ");
  t("join: a space the writer put at the break is kept in Chinese", J("中文 \n文本"), "中文 文本");
  t("join: Korean lines join with a space", J("안녕하세요\n반갑습니다"), "안녕하세요 반갑습니다");
  t("join: Latin next to Chinese gets a space", J("Hello\n世界"), "Hello 世界");

  // graphemes: nothing is cut, so every cluster survives whole
  const fam = "\u{1F468}‍\u{1F469}‍\u{1F467}";
  t("join: an emoji sequence at a line end stays whole", J(fam + "\n" + fam), fam + " " + fam);
  t("join: a flag at a line start stays whole", J("go\n\u{1F1F0}\u{1F1F7}"), "go \u{1F1F0}\u{1F1F7}");

  // nothing to do
  t("join: empty and nullish", [J(""), J(null), J(undefined)], ["", "", ""]);
  t("join: one line comes back as the same string", J("just one line"), "just one line");
  t("join: not offered for one line", offered("just one line"), false);
  t("join: joining twice changes nothing (the button goes after one press)",
    J(J("a\nb\nc\n\nd\ne")), J("a\nb\nc\n\nd\ne"));
  t("join: ... so the joined text is not offered again", offered(J("a\nb\nc\n\nd\ne")), false);

  // savings are honest in the destination's own unit
  t("join: a hyphen join saves 2 on a code-point field",
    D.suggest("infor-\nmation", "x-post").find((s) => s.id === "joinlines").saved, 2);
  const joined = D.suggest("line one\nline two", "x-post").find((s) => s.id === "joinlines");
  t("join: the count after the fix is the count of the visible result",
    R.measure(joined.result, "x-post"), Array.from("line one line two").length);

  // the shape of everything else is unchanged
  t("join: the eight older reducers keep their ids, order, labels and hints",
    D.TRANSFORMS.slice(0, 8).map((x) => [x.id, x.label, x.hint]), [
      ["plain", "Convert fancy text to plain", "Styled Unicode letters cost 2 units each in most fields."],
      ["invisible", "Remove invisible characters", "Zero-width and filler characters you cannot see but the field counts."],
      ["combining", "Remove stacked diacritics", "Glitch/zalgo marks add a character each."],
      ["emoji", "Remove emoji", "Emoji cost 2 on X and flip an SMS to 70-character segments."],
      ["quotes", "Straighten quotes and dashes", "Curly quotes and em dashes are what usually breaks GSM-7 on SMS."],
      ["spaces", "Collapse double spaces", "Repeated spaces and trailing whitespace."],
      ["blanklines", "Collapse blank lines", "Three or more line breaks in a row."],
      ["hashtags", "Remove hashtags", "Move them to a comment instead."]
    ]);
  t("join: the new reducer is last", D.TRANSFORMS.map((x) => x.id).indexOf("joinlines"), D.TRANSFORMS.length - 1);
  const older = D.suggest("\u{1D5D5}old  text \u{1F642}\n#tag\nnext line", "x-post").filter((s) => s.id !== "joinlines");
  t("join: older suggestions carry no new keys",
    older.every((s) => !("tag" in s) && !("noEnglishFallback" in s)), true);
  t("join: the new suggestion is flagged so a translated page without its strings never shows it",
    D.suggest("a\nb", "x-post").find((s) => s.id === "joinlines").noEnglishFallback, true);
}

// --- trimToFit ---
const long = "word ".repeat(120).trim();          // 599 chars
const trimmed = D.trimToFit(long, "x-post", { ellipsis: true });
t("trim gets under 280", R.measure(trimmed, "x-post") <= 280, true);
t("trim stays close to 280", R.measure(trimmed, "x-post") > 260, true);
t("trim ends on word boundary", /(\w|…)$/.test(trimmed) && !/wor…$/.test(trimmed), true);
t("trim is a prefix of input", long.startsWith(trimmed.replace(/…$/, "").trim()), true);
t("trim leaves short text alone", D.trimToFit("short", "x-post", {}), "short");
const oneWord = "a".repeat(60);
t("trim cuts inside a single overlong word", D.trimToFit(oneWord, "x-name", {}).length <= 50, true);

// --- inspect ---
const ins = D.inspect("𝗔𝗕 ​ n\u0310\u0350");
t("inspect finds styled", ins.styled, 2);
t("inspect finds invisible", ins.invisible, 1);
t("inspect finds combining", ins.combining, 2);
const strip = D.TRANSFORMS.find((x) => x.id === "combining").fn;
const accents = "Ti\u1EBFng Vi\u1EC7t, caf\u00E9, \u0439".normalize("NFD");
t("decomposed accents are not stacked marks", [D.inspect(accents).combining, strip(accents)], [0, accents]);
const keycaps = "1\u20E3 2\uFE0F\u20E3 #\uFE0F\u20E3";
t("keycap emoji are not stacked marks", [D.inspect(keycaps).combining, strip(keycaps)], [0, keycaps]);
t("stacked marks go, the keycap stays", strip("z\u0310\u0350\u0357 1\uFE0F\u0310\u0350\u20E3"), "z 1\uFE0F\u20E3");
t("single struck, underlined and slashed letters are still cleaned",
  ["h\u0336i\u0336", "h\u0332i\u0332", "h\u0338i\u0338", "cafe\u0301\u0336"].map(strip),
  ["hi", "hi", "hi", "cafe\u0301"]);

// --- the fold (the second budget) ---
const f1 = R.foldInfo("a".repeat(200), "li-post");
t("fold: cut point is the mobile fold", f1.at, 140);
t("fold: desktop fold reported too", f1.desktop, 210);
t("fold: label is digits only (no English to leak into locales)", /^[0-9\u2013-]+$/.test(f1.label), true);
t("fold: label spans both devices", f1.label, "140\u2013210");
t("fold: shown/hidden split", [f1.shown, f1.hidden, f1.truncated], [140, 60, true]);
t("fold: preview is exactly the visible part", f1.preview, "a".repeat(140));
t("fold: hiddenText is the rest, losslessly", f1.preview + f1.hiddenText, "a".repeat(200));
const f2 = R.foldInfo("short", "li-post");
t("fold: under the cut reports remaining", [f2.truncated, f2.remaining], [false, 135]);
t("fold: no fold on a username", R.foldInfo("x".repeat(50), "ig-username"), null);
t("fold: no fold on an X post", R.foldInfo("x".repeat(50), "x-post"), null);
t("fold: single-fold platform has no desktop split", R.foldInfo("x".repeat(200), "ig-caption").desktop, null);
t("fold: instagram cuts at 125", R.foldInfo("x".repeat(200), "ig-caption").at, 125);
// the cut must never split a grapheme cluster
const fam = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}";
const f3 = R.foldInfo(fam.repeat(200), "li-post");
t("fold: cuts on grapheme boundaries", f3.preview, fam.repeat(140));
t("fold: grapheme cut is lossless", f3.preview + f3.hiddenText, fam.repeat(200));
t("foldsAll covers exactly the folding rules",
  R.foldsAll("hi").length, R.LIMITS.filter((r) => r.visibleAt).length);
t("foldsAll entries all carry their rule", R.foldsAll("hi").every((f) => f && f.rule && f.rule.id), true);

// --- rule table integrity ---
const ids = R.LIMITS.map(r => r.id);
t("no duplicate rule ids", ids.length, new Set(ids).size);
t("every rule has a live platform", R.LIMITS.every(r => R.PLATFORMS.some(p => p.id === r.platform)), true);
t("every platform has >=1 rule", R.PLATFORMS.every(p => R.LIMITS.some(r => r.platform === p.id)), true);
t("every rule has a positive limit", R.LIMITS.every(r => r.limit > 0), true);
t("fitsAll covers every rule", R.fitsAll("hi").length, R.LIMITS.length);
/* The picker is two-tier (platform -> field), so two rules sharing one
   (platform, field) pair would make the second unreachable in the UI. */
const pf = R.LIMITS.map(r => r.platform + " " + r.field);
t("no duplicate platform+field pair", pf.length, new Set(pf).size);

// --- Telegram's paid tier (Rich Text Editor, 2026-07-14) ---
const tgFree = R.LIMITS.find(r => r.id === "telegram-message");
const tgPrem = R.LIMITS.find(r => r.id === "telegram-message-premium");
t("telegram free message stays 4096", tgFree.limit, 4096);
t("telegram premium message is 32768", tgPrem.limit, 32768);
t("telegram premium is exactly 8x free", tgPrem.limit / tgFree.limit, 8);

// --- Pinterest pin description: 800 in Pinterest's help and in its API ---
// (500 is the profile bio and alt text limit, and the counter had carried it.)
t("pinterest pin description is 800", R.LIMITS.find(r => r.id === "pinterest-description").limit, 800);
t("pinterest pin title stays 100", R.LIMITS.find(r => r.id === "pinterest-title").limit, 100);
t("801 characters do not fit a pin description", R.analyze("a".repeat(801), "pinterest-description").fits, false);
t("800 characters fit a pin description", R.analyze("a".repeat(800), "pinterest-description").fits, true);
/* WhatsApp About: "an emoji and up to 50 characters of text"
   (faq.whatsapp.com/752120927696324, verified 2026-11-15); was 139. Every
   counter page's limit table states the same number as this rule. */
t("whatsapp about is 50", R.LIMITS.find(r => r.id === "whatsapp-about").limit, 50);
t("51 characters do not fit a WhatsApp About", R.analyze("a".repeat(51), "whatsapp-about").fits, false);
t("50 characters fit a WhatsApp About", R.analyze("a".repeat(50), "whatsapp-about").fits, true);
{
  const path = require("path");
  const root = path.join(__dirname, "..", "..");
  const ru = fs.readFileSync(path.join(root, "ru", "schetchik-slov-i-simvolov", "counter-ru.js"), "utf8");
  t("the Russian counter's own WhatsApp row says 50", /id: "whatsapp-about"[^}]*limit: 50\b/.test(ru), true);
  const pages = ["character-counter", "ar/addad-al-huruf-wal-kalimat", "de/woerter-zeichen-zaehlen", "es/contador-de-palabras-y-caracteres", "fi/merkkilaskuri",
    "fr/compteur-de-mots-et-de-caracteres", "id/penghitung-kata-dan-karakter", "it/contatore-di-parole-e-caratteri", "ja/mojisu-kaunto",
    "ko/geuljasu-segi", "nl/woorden-en-tekens-tellen", "pl/licznik-slow-i-znakow", "pt/contador-de-palavras-e-caracteres",
    "ru/schetchik-slov-i-simvolov", "th/nap-kham-lae-tua-akson", "tr/karakter-sayaci", "vi/dem-tu-dem-ky-tu", "zh-tw/zishu-tongji"];
  const stale = pages.filter((pg) => {
    const html = fs.readFileSync(path.join(root, pg, "index.html"), "utf8");
    const row = html.split("\n").find((l) => /<tr><td>.*(WhatsApp|왓츠앱|واتساب)/.test(l) && /class="num"/.test(l));
    return !row || !/<td class="num">50<\/td>/.test(row);
  });
  t("every counter page's WhatsApp About row says 50", stale.join(","), "");
}

/* ---------- The verdict counts in the destination's own unit ----------
   measure() honoured a rule's countMode while analyze() and fitsAll(), which
   drive the badge, the live count and the "where else does it fit" grid,
   counted code points for every rule. So a Bluesky post was judged in code
   points under a table that says graphemes, and a TikTok caption in code
   points under a limit TikTok states in UTF-16 units. */
const famBsky = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}"; // 7 code points, 25 UTF-8 bytes
t("bluesky analyze: 100 family emoji are 100 graphemes", R.analyze(famBsky.repeat(100), "bluesky-post").glyphs, 100);
t("bluesky analyze: 100 family emoji fit a post", R.analyze(famBsky.repeat(100), "bluesky-post").fits, true);
t("bluesky fitsAll: the grid counts graphemes too",
  R.fitsAll(famBsky.repeat(100)).find(r => r.rule.id === "bluesky-post").used, 100);
t("bluesky bio: 40 family emoji are 40 of 256", R.analyze(famBsky.repeat(40), "bluesky-bio").glyphs, 40);
t("analyze agrees with measure on every rule but SMS",
  R.LIMITS.filter(r => r.countMode !== "gsm").filter(r => R.analyze(famBsky + "\u{1D5D4}", r.id).glyphs !== R.measure(famBsky + "\u{1D5D4}", r.id)).map(r => r.id), []);

/* Bluesky's second axis. The lexicon gives every text field two caps, and
   both bind: app.bsky.feed.post text is maxGraphemes 300 AND maxLength 3000
   (UTF-8 bytes); app.bsky.actor.profile description is 256 AND 2560. A zalgo
   letter is one grapheme carrying dozens of bytes, so 300 of them pass the
   grapheme count and are refused on bytes. */
const zalgoGlyph = "a" + Array.from({ length: 26 }, (_, i) => String.fromCodePoint(0x300 + i)).join(""); // 1 grapheme, 53 bytes
const zalgo300 = zalgoGlyph.repeat(300);
t("bluesky post carries a 3000-byte cap", R.ruleById("bluesky-post").maxBytes, 3000);
t("bluesky bio carries a 2560-byte cap", R.ruleById("bluesky-bio").maxBytes, 2560);
t("zalgo: 300 graphemes", R.analyze(zalgo300, "bluesky-post").glyphs, 300);
t("zalgo: 15,900 UTF-8 bytes", R.analyze(zalgo300, "bluesky-post").bytes, 15900);
t("zalgo: 300 graphemes over the byte cap do not fit", R.analyze(zalgo300, "bluesky-post").fits, false);
t("zalgo: the byte cap is reported as the binding one", R.analyze(zalgo300, "bluesky-post").binding, "bytes");
t("zalgo: remaining is counted in bytes when bytes bind", R.analyze(zalgo300, "bluesky-post").remaining, 3000 - 15900);
t("zalgo: the fit grid says over too", R.fitsAll(zalgo300).find(r => r.rule.id === "bluesky-post").fits, false);
t("zalgo: 256 graphemes over the bio's 2560 bytes do not fit", R.analyze(zalgoGlyph.repeat(256), "bluesky-bio").fits, false);
t("plain: 300 letters fit a post, bytes reported", [R.analyze("a".repeat(300), "bluesky-post").fits, R.analyze("a".repeat(300), "bluesky-post").bytes], [true, 300]);
t("plain: 301 letters bind on graphemes", [R.analyze("a".repeat(301), "bluesky-post").fits, R.analyze("a".repeat(301), "bluesky-post").binding], [false, "limit"]);
t("no byte cap on a rule that has none", R.analyze("hi", "x-bio").bytes, undefined);
const zTrim = D.trimToFit(zalgoGlyph.repeat(301), "bluesky-post", {}); // one 301-grapheme word: cut inside it
t("trim: a zalgo post is cut under the byte cap", [C.utf8Bytes(zTrim) <= 3000, C.utf8Bytes(zTrim) > 3000 - 53], [true, true]);
t("trim: and the trimmed post fits", R.analyze(zTrim, "bluesky-post").fits, true);

/* TikTok caption: "The maximum length is 2200 in UTF-16 runes" (Content
   Posting API). A mathematical bold letter is one code point and two UTF-16
   units, so a bold caption was being counted at half its size. */
t("tiktok caption: a surrogate pair counts 2", R.analyze("\u{1D5D4}", "tiktok-caption").glyphs, 2);
t("tiktok caption: measure agrees", R.measure("\u{1D5D4}", "tiktok-caption"), 2);
t("tiktok caption: 1,100 bold letters fit (2,200 units)", R.analyze("\u{1D5D4}".repeat(1100), "tiktok-caption").fits, true);
t("tiktok caption: 1,101 bold letters do not", R.analyze("\u{1D5D4}".repeat(1101), "tiktok-caption").fits, false);
t("tiktok caption: plain letters unchanged", R.analyze("abc", "tiktok-caption").glyphs, 3);

/* Hidden-character list: which invisible character, and where. The cases are
   the ones people search for: a narrow no-break space a chat model wrote for
   a space, a CHAR(160) in a spreadsheet cell, a zero-width space in code. */
const hid = (str) => D.listHidden(str).map(h => h.code + "@" + h.line + ":" + h.col);
t("hidden: narrow no-break space located", hid("a\u202Fb"), ["U+202F@1:2"]);
t("hidden: zero width space on line 2", hid("x\ny\u200Bz"), ["U+200B@2:2"]);
t("hidden: plain text has none", hid("plain text, 2 lines\nok"), []);
t("hidden: emoji joiner is not listed", hid("👨\u200D👩\u200D👧"), []);
t("hidden: stray joiner is listed", hid("a\u200Db"), ["U+200D@1:2"]);
t("hidden: braille blank and hangul filler", hid("\u2800\u3164"), ["U+2800@1:1", "U+3164@1:2"]);
t("hidden: kinds", D.listHidden("\u00A0\u200B\u202E").map(h => h.kind), ["space", "invisible", "direction"]);
t("clean: odd spaces become spaces, the rest go", D.cleanHidden("a\u00A0b\u202Fc\u200Bd\u202Ee"), "a b cde");
t("clean: emoji joiner kept", D.cleanHidden("👨\u200D👩"), "👨\u200D👩");
// The joiner must survive when U+FE0F or a skin-tone modifier sits before it (the cleaner used to remove it).
[["rainbow flag", "\u{1F3F3}\uFE0F\u200D\u{1F308}"], ["heart on fire", "\u2764\uFE0F\u200D\u{1F525}"],
 ["man astronaut, medium skin", "\u{1F468}\u{1F3FD}\u200D\u{1F680}"], ["eye in speech bubble", "\u{1F441}\uFE0F\u200D\u{1F5E8}\uFE0F"],
 ["kiss, two skin tones", "\u{1F9D1}\u{1F3FB}\u200D\u2764\uFE0F\u200D\u{1F48B}\u200D\u{1F9D1}\u{1F3FF}"]
].forEach(([name, seq]) => t("clean: " + name + " keeps its joiners", D.cleanHidden(seq), seq));
t("clean: a joiner after a modifier but before a letter is still removed", D.cleanHidden("\u{1F3FD}\u200Da"), "\u{1F3FD}a");

/* The "remove invisible characters" button, the inspect chip and the hidden
   list used to disagree: the button knew 13 code points, the list knew 39.
   Every invisible and direction entry of HIDDEN must now be stripped, and the
   things that must NOT go (emoji joiner, braille word space) must stay. */
const stripInv = D.TRANSFORMS.find(x => x.id === "invisible").fn;
const hiddenCps = [0x00AD, 0x034F, 0x061C, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x180E, 0x200B, 0x200C,
  0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064,
  0x2066, 0x2067, 0x2068, 0x2069, 0x2800, 0x3164, 0xFEFF, 0xFFA0];
t("invisible: every invisible/direction code point is stripped",
  hiddenCps.filter(cp => stripInv("a" + String.fromCodePoint(cp) + "b") !== "ab").map(cp => cp.toString(16)), []);
t("invisible: inspect counts the same set", D.inspect("a\u200Eb\u2062c\u061C").invisible, 3);
t("invisible: emoji joiner kept", stripInv("👨\u200D👩"), "👨\u200D👩");
t("invisible: braille word space kept beside braille cells", stripInv("\u2801\u2800\u2803"), "\u2801\u2800\u2803");
t("invisible: blank-name U+2800 alone is stripped", stripInv("a\u2800"), "a");

/* Script-aware: the zero-width non-joiner is a spelling character in Persian
   (mi-khaham, "I want"), Hindi and Bengali, and the bidi marks fix number and
   punctuation order in Arabic and Hebrew. Stripping them broke the word, so
   they stay in that context and still go from Latin text. */
const faWant = "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645"; // می‌خواهم
t("invisible: Persian ZWNJ kept", stripInv(faWant), faWant);
t("hidden: Persian ZWNJ not listed", hid(faWant), []);
t("clean: Persian ZWNJ kept", D.cleanHidden(faWant), faWant);
t("inspect: Persian ZWNJ not counted", D.inspect(faWant).invisible, 0);
const hiZwnj = "\u0915\u094D\u200C\u0937"; // क्‌ष, half-form request
t("invisible: Devanagari ZWNJ after virama kept", stripInv(hiZwnj), hiZwnj);
t("invisible: ZWNJ in Latin text still stripped", stripInv("ab\u200Ccd"), "abcd");
t("invisible: ZWNJ at a Persian word edge stripped", stripInv("\u200C" + faWant), faWant);
const arRlm = "\u0627\u0644\u0633\u0639\u0631 \u200F100\u200F \u0631\u064A\u0627\u0644";
t("invisible: RLM kept in Arabic text", stripInv(arRlm), arRlm);
const heLrm = "\u05E9\u05DC\u05D5\u05DD \u200Eabc\u200E";
t("invisible: LRM kept in Hebrew text", stripInv(heLrm), heLrm);
t("hidden: RLM in Arabic text not listed", hid(arRlm), []);
t("invisible: RLM in Latin-only text stripped", stripInv("a\u200Fb\u200Ec"), "abc");
t("invisible: RLO stripped even in Arabic text", stripInv("\u0627\u202E\u0628"), "\u0627\u0628");
t("invisible: emoji ZWJ still kept beside Persian", stripInv(faWant + " 👨\u200D👩"), faWant + " 👨\u200D👩");

/* The zero-width joiner is spelling too: it picks the conjunct, half or chillu
   form after a virama, asks for ya-phalaa before one (Bengali), and forces a
   joining shape in Arabic script. Those stay in all three consumers. A joiner
   with no such neighbour is hidden junk and goes from all three. */
[["Sinhala rakar", "\u0DC1\u0DCA\u200D\u0DBB\u0DD3"],
 ["Sinhala yansaya standing alone", " \u0DCA\u200D\u0DBA"],
 ["Sinhala touching letters", "\u0D9A\u200D\u0DCA\u0D9A"],
 ["Bengali ra with ya-phalaa", "\u09B0\u200D\u09CD\u09AF"],
 ["Bengali legacy khanda ta at word end", "\u09B8\u09CE \u09A4\u09CD\u200D"],
 ["Malayalam legacy chillu at word end", "\u0D05\u0D35\u0D28\u0D4D\u200D."],
 ["Devanagari half form", "\u0915\u094D\u200D\u0937"],
 ["Devanagari eyelash ra", "\u0926\u0930\u094D\u200D\u092F\u093E"],
 ["Arabic heh in initial form, word end", "\u0647\u200D "],
 ["Persian joiner before a letter", " \u200D\u06CC"],
 ["Arabic joiner after a vowel mark", "\u0647\u064E\u200D"]
].forEach(([name, word]) => {
  t("hidden: " + name + " joiner not listed", hid(word), []);
  t("clean: " + name + " joiner kept", D.cleanHidden(word), word);
  t("invisible: " + name + " joiner kept", stripInv(word), word);
  t("inspect: " + name + " joiner not counted", D.inspect(word).invisible, 0);
});
[["Latin", "a\u200Db", "ab"], ["alone", "\u200D", ""], ["between spaces", "a \u200D b", "a  b"],
 ["in Hangul", "\uAC00\u200D\uB098", "\uAC00\uB098"], ["in CJK", "\u4E2D\u200D\u6587", "\u4E2D\u6587"],
 ["in Sinhala with no virama", "\u0DC1\u200D\u0DBB", "\u0DC1\u0DBB"],
 ["after an emoji with nothing to join", "\u{1F600}\u200D a", "\u{1F600} a"],
 ["repeated after Devanagari virama", "\u0915\u094D\u200D\u200D\u200D\u0937", "\u0915\u094D\u200D\u0937"],
 ["repeated after an Arabic letter", "\u0647\u200D\u200D\u200D", "\u0647\u200D"]
].forEach(([name, dirty, want]) => {
  t("clean: stray joiner " + name + " removed", D.cleanHidden(dirty), want);
  t("invisible: stray joiner " + name + " removed", stripInv(dirty), want);
});
const mlZwnj = "\u0D28\u0D4D\u200C "; // explicit virama at a word end
t("invisible: ZWNJ after a word-final virama kept", stripInv(mlZwnj), mlZwnj);
t("hidden: ZWNJ after a word-final virama not listed", hid(mlZwnj), []);

/* trimToFit cuts on a user-perceived character. A code-point cut left
   a family emoji ending in a dangling joiner, and split flags. */
const family = "👨\u200D👩\u200D👧\u200D👦";
const cut = D.trimToFit(family.repeat(3), "discord-nick", { limit: 9 });
t("trim: never ends on a joiner", /\u200D$/.test(cut), false);
t("trim: only whole family emoji remain", cut.length % family.length, 0);
const flags = D.trimToFit("🇫🇷🇩🇪🇯🇵🇧🇷🇺🇸", "discord-nick", { limit: 5 });
t("trim: flag pairs stay whole", Array.from(flags).length % 2, 0);

/* SMS: accents that GSM-7 lacks fold to plain letters only when that brings the
   text back to 160 per segment; accents GSM-7 has are never touched. */
const smsOffer = (txt) => D.suggest(txt, "sms").find(x => x.id === "gsm-safe");
t("sms: Polish text gets the SMS-safe offer", smsOffer("Zażółć gęślą jaźń").result, "Zazolc gesla jazn");
t("sms: offer returns to one GSM-7 segment", smsOffer("Zażółć gęślą jaźń").segmentsAfter, 1);
t("sms: Czech, Turkish, Vietnamese fold", [D.gsmSafe("říšžťčýů"), D.gsmSafe("Şçığ"), D.gsmSafe("áạ")], ["risztcyu", "Scig", "aa"]);
t("sms: GSM-7 accents survive, others fold", D.gsmSafe("café Ñandú über crème ù ł"), "café Ñandu über crème ù l");
t("sms: text already GSM-7 is never folded", D.gsmSafe("café über"), "café über");
t("sms: a disclosed fold says so", /spelling/.test(smsOffer("Zażółć gęślą jaźń").hint), true);
t("sms: curly quotes still fixed with no fold", smsOffer("Hello \u201Cworld\u201D \ud83d\ude00").hint.indexOf("spelling"), -1);

/* Word count for scripts written without spaces: sliced out of the shipped
   controller (never a second copy), the same technique the zalgo tests use. */
const ctrl = fs.readFileSync(__dirname + "/counterController.js", "utf8");
const wcStart = ctrl.indexOf("  const UNSPACED_RE");
const wcEnd = ctrl.indexOf("  function countSentences");
if (wcStart < 0 || wcEnd < 0) throw new Error("countWords markers missing in counterController.js");
global.document = { documentElement: { lang: "th" } };
const countWords = new Function(ctrl.slice(wcStart, wcEnd) + "; return countWords;")();
t("words: English unchanged", countWords("one two  three\nfour"), 4);
t("words: empty is 0", countWords("   "), 0);
t("words: Thai sentence is not 1", countWords("ฉันอยากไปกินข้าวที่ร้านอาหารใกล้บ้าน") > 5, true);
document.documentElement.lang = "ja";
t("words: Japanese sentence is not 1", countWords("私は昨日友達と一緒に東京で映画を見ました") > 5, true);
document.documentElement.lang = "zh-TW";
t("words: Traditional Chinese sentence is not 1", countWords("我昨天和朋友一起在台北看了一部電影") > 5, true);
t("words: Latin words beside Thai are each counted", countWords("iPhone 15 ราคา") >= 3, true);

/* ---------- Remove emoji: whole sequences, not the pictographs inside them ----------
   The reducer once left a stray zero width joiner behind a skin-toned person inside a
   ZWJ sequence, left every flag and keycap in place, and left the invisible tag run of
   the England flag. Each case below is a sequence a reader would call "one emoji". */
const stripE = D.TRANSFORMS.find(x => x.id === "emoji").fn;
const gone = (name, emoji) => t("emoji removal: " + name, stripE("a " + emoji + " b"), "a b");
gone("toned technologist", "\u{1F469}\u{1F3FD}\u200D\u{1F4BB}");
gone("two toned people shaking hands", "\u{1FAF1}\u{1F3FB}\u200D\u{1FAF2}\u{1F3FF}");
gone("toned couple with heart and kiss", "\u{1F469}\u{1F3FB}\u200D\u2764\uFE0F\u200D\u{1F48B}\u200D\u{1F468}\u{1F3FF}");
gone("toned swimmer with VS16 gender sign", "\u{1F3CA}\u{1F3FD}\u200D\u2640\uFE0F");
gone("family", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}");
gone("rainbow flag", "\u{1F3F3}\uFE0F\u200D\u{1F308}");
gone("heart on fire", "\u2764\uFE0F\u200D\u{1F525}");
gone("country flag", "\u{1F1FA}\u{1F1F8}");
gone("keycap one", "1\uFE0F\u20E3");
gone("keycap hash", "#\uFE0F\u20E3");
gone("England flag (tag sequence)", "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}");
gone("lone skin tone", "\u{1F3FD}");
t("emoji removal: nothing but emoji leaves nothing", stripE("\u{1F469}\u{1F3FD}\u200D\u{1F4BB}\u{1F1E9}\u{1F1EA}"), "");
t("emoji removal: digits, hash and asterisk stay", stripE("#1 *a* 2025"), "#1 *a* 2025");
t("emoji removal: a joiner between non-emoji letters stays", stripE("\u0915\u094D\u200D\u0937 ok"), "\u0915\u094D\u200D\u0937 ok");
t("emoji removal: a single regional indicator is not a flag", stripE("a\u{1F1FA}b"), "a\u{1F1FA}b");

// Provenance: a limit is a claim, so each rule says where it comes from.
// Either the platform's own page and the date it was read, or a reason it has
// none yet. Never both, never neither.
{
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const today = new Date().toISOString().slice(0, 10);
  const bad = R.LIMITS.filter((r) => {
    const sourced = typeof r.source === "string" && /^https:\/\//.test(r.source) &&
      typeof r.verified === "string" && iso.test(r.verified) && r.verified <= today;
    const unsourced = typeof r.unsourced === "string" && r.unsourced.trim().length > 0;
    return sourced === unsourced;
  }).map((r) => r.id);
  t("every rule is sourced (https source + past ISO date) or says why not, never both", bad.join(", "), "");
}

// X counts every emoji as 2, however many code points build it.
{
  t("x: a plain emoji is 2", C.xWeightedLength("\u{1F600}"), 2);
  t("x: a family emoji (4 people, 3 joiners) is 2, not 11", C.xWeightedLength("\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}"), 2);
  t("x: a flag is 2, not 4", C.xWeightedLength("\u{1F1E9}\u{1F1EA}"), 2);
  t("x: a skin-toned emoji is 2, not 4", C.xWeightedLength("\u{1F44D}\u{1F3FD}"), 2);
  t("x: a keycap is 2, not 5", C.xWeightedLength("1\uFE0F\u20E3"), 2);
  t("x: a heart with the emoji selector is 2, not 4", C.xWeightedLength("\u2764\uFE0F"), 2);
  t("x: two emoji and a word", C.xWeightedLength("hi \u{1F600}\u{1F1E9}\u{1F1EA}"), 7);
  t("x: a bare copyright sign is still 1", C.xWeightedLength("\u00A9"), 1);
  t("x: a CJK character is still 2", C.xWeightedLength("\u5B57\u6578"), 4);
  t("x: a styled letter is still 2", C.xWeightedLength("\u{1D400}"), 2);
  t("x: an accent typed as a separate mark counts once, as X normalises to NFC first", C.xWeightedLength("e\u0301"), 1);
  t("x: a URL is still 23", C.xWeightedLength("https://example.com/a/very/long/path?x=1"), 23);
  t("x: 140 flags fit a 280 post", R.analyze("\u{1F1E9}\u{1F1EA}".repeat(140), "x-post").fits, true);
}

// X weighs NFC text (twitter-text parseTweet; docs.x.com "Counting characters",
// read 2026-11-28). Expectations follow the library's algorithm: NFC first, then
// U+0000-U+10FF and three punctuation ranges weigh 1, everything else 2.
{
  const W = C.xWeightedLength;
  t("x nfc: e + combining acute is é, 1", W("e\u0301"), 1);
  t("x nfc: the same as a precomposed é", W("\u00E9"), 1);
  t("x nfc: Hangul jamo that compose to one syllable weigh 2, as the syllable does", [W("\u1112\u1161\u11AB"), W("\uD55C")], [2, 2]);
  t("x nfc: a jamo that composes with nothing stays 2", W("\u1112"), 2);
  t("x nfc: a mark with no precomposed letter stays 1 + 1 (x + macron)", W("x\u0304"), 2);
  t("x nfc: a mark outside U+10FF with no precomposed form is 1 + 2", W("a\u20D7"), 3);
  t("x nfc: the angstrom sign normalises to Å and weighs 1", W("\u212B"), 1);
  t("x nfc: a compatibility ideograph is still 2 after it normalises", W("\uF900"), 2);
  t("x nfc: a decomposed letter in a long post (twitter-text conformance: 282 chars, Á decomposed)",
    W("282 chars-" + "xxxxxxxxxx-".repeat(24) + "xxxxxA\u0301x"), 281);
}

// X weighs every link its autolinker finds as 23, with or without a protocol.
// Cases from twitter-text's conformance/extract.yml and validate.yml, plus the
// ones the X page states.
{
  const W = C.xWeightedLength;
  const links = (s) => C.xUrlRanges(s).map((r) => s.slice(r[0], r[1]));
  t("x url: a bare domain is a link", W("example.com"), 23);
  t("x url: a bare domain with a path is a link", W("example.com/path"), 23);
  t("x url: www. is a link", W("www.example.com"), 23);
  t("x url: a ccTLD under a domain (foo.co.jp) is a link", W("foo.co.jp"), 23);
  t("x url: t.co/abc is a link", W("t.co/abc"), 23);
  t("x url: a TLD X does not know is not a link, even with https://", W("https://x.y"), 11);
  t("x url: file.txt is not a link", W("file.txt"), 8);
  t("x url: .md is Moldova's TLD, so notes.md is a link", W("notes.md"), 23);
  t("x url: an email address is not a link", W("name@example.com"), 16);
  t("x url: inside parentheses only the domain is the link", [W("(example.com)"), links("(example.com)")], [25, ["example.com"]]);
  t("x url: a full stop after a domain is text", [W("example.com."), links("example.com.")], [24, ["example.com"]]);
  t("x url: a comma after a domain is text", W("example.com, and"), 28);
  t("x url: a full stop after a path is text", [W("see https://example.com/path."), links("see https://example.com/path.")], [28, ["https://example.com/path"]]);
  t("x url: query strings stay in the link", links("text http://google.com/#search?q=iphone%20-filter%3Alinks"), ["http://google.com/#search?q=iphone%20-filter%3Alinks"]);
  t("x url: balanced parentheses in a path stay in the link", links("text http://en.wikipedia.org/wiki/Primer_(film)"), ["http://en.wikipedia.org/wiki/Primer_(film)"]);
  t("x url: hashtags, mentions and cashtags are not links", [W("#test.com"), W("@test.com"), W("$twitter.com")], [9, 9, 12]);
  t("x url: a file name with an unknown TLD is not a link", W("test.tar.bz2"), 12);
  t("x url: a domain followed by @ is not a link", W("john.doe.gov@mail.com"), 21);
  t("x url: no TLD, no link", W("http://no-tld"), 13);
  t("x url: a 64-character label is not a link (twitter-text conformance)", W("randomurl".repeat(7) + "s.com"), 68);
  t("x url: Hi + a link (twitter-text conformance)", W("Hi http://test.co"), 26);
  t("x url: ten links of 29 characters weigh 240 (twitter-text conformance)", W("https://www.twitter.com/aloha ".repeat(10)), 240);
  t("x url: several bare domains in a row", links("foo.com foo.net foo.org foo.edu foo.gov"), ["foo.com", "foo.net", "foo.org", "foo.edu", "foo.gov"]);
  t("x url: an IDN host with protocol is a link", links("http://\u3042\u3042.com"), ["http://\u3042\u3042.com"]);
  t("x url: a t.co slug over 40 characters is not a link", links("I really like http://t.co/abcdefghijklmnopqrstuvwxyz012345678901234"), []);
}

// The visitor's own limit: an application box, a job form, a database column.
// It is a rule like any other to the engine, and it is NOT a row of LIMITS,
// because the pages count LIMITS and cite it as published platform claims.
{
  t("own limit: not a row of the published table", R.LIMITS.some((r) => r.id === R.CUSTOM_ID), false);
  t("own limit: 4000 with spaces is accepted", R.setCustomLimit(4000, "codepoint").limit, 4000);
  t("own limit: fits exactly at the limit", R.analyze("a".repeat(4000), "custom").fits, true);
  t("own limit: one over does not fit", R.analyze("a".repeat(4001), "custom").remaining, -1);
  t("own limit: an emoji is one character, not two units", R.measure("ab\u{1F600}", "custom"), 3);
  R.setCustomLimit(10, "nospace");
  t("own limit: spaces, tabs and line breaks are not counted in that unit", R.measure("ab cd\tef\ngh", "custom"), 8);
  t("own limit: full-width space is not counted either", R.measure("\u5B57\u3000\u6578", "custom"), 2);
  R.setCustomLimit(6, "utf8");
  t("own limit: bytes unit counts a Chinese character as 3", R.measure("\u5B57\u6578", "custom"), 6);
  t("own limit: bytes unit, 6 bytes fit in 6", R.analyze("\u5B57\u6578", "custom").fits, true);
  t("own limit: zero is refused", R.setCustomLimit(0, "codepoint"), null);
  t("own limit: text is refused", R.setCustomLimit("abc", "codepoint"), null);
  t("own limit: a refused value leaves the last good limit", R.ruleById("custom").limit, 6);
  t("own limit: an unknown unit keeps the current one", R.setCustomLimit(50, "words").countMode, "utf8");
  R.setCustomLimit(12, "codepoint");
  t("own limit: trim to fit cuts at a word boundary inside it", D.trimToFit("one two three four", "custom"), "one two");
  R.setCustomLimit(7, "nospace");
  t("own limit: trim to fit measures in the chosen unit", D.trimToFit("ab cd ef gh", "custom"), "ab cd ef");
  t("own limit: has no fold", R.foldInfo("x".repeat(500), "custom"), null);
  t("own limit: fit grid still lists only published rows", R.fitsAll("x").length, R.LIMITS.length);
  t("an unknown id still falls back to the first rule", R.ruleById("nope").id, R.LIMITS[0].id);
}

// Sentences, paragraphs and lines, sliced out of the shipped controller. The
// sentence counter opts in to the Chinese and Japanese end marks; every other
// page keeps . ! ? only, and these assert both, so a change to one shows.
{
  const sStart = ctrl.indexOf("  const SENTENCE_RE = ");
  const sEnd = ctrl.indexOf("  /* Locale overrides.");
  if (sStart < 0 || sEnd < 0) throw new Error("sentence markers missing in counterController.js");
  const sc = new Function(ctrl.slice(sStart, sEnd) + "; return { countSentences, countParagraphs, countLines };")();
  t("sentences: three marks, three sentences", sc.countSentences("One. Two! Three?"), 3);
  t("sentences: text after the last mark counts", sc.countSentences("One. Two"), 2);
  t("sentences: no mark is one sentence", sc.countSentences("no end mark here"), 1);
  t("sentences: empty and blank are 0", [sc.countSentences(""), sc.countSentences("  \n ")], [0, 0]);
  t("sentences: a run of marks ends one sentence", sc.countSentences("Wait... what?! Really."), 3);
  t("sentences: an abbreviation ends one (stated on the page)", sc.countSentences("Dr. Smith arrived."), 2);
  t("sentences: a decimal point ends one (stated on the page)", sc.countSentences("It costs 3.5 dollars."), 2);
  const zh = "\u4ECA\u5929\u5929\u6C23\u5F88\u597D\u3002\u6211\u5011\u53BB\u770B\u96FB\u5F71\uFF01\u4F60\u5462\uFF1F";
  t("sentences: without the opt-in, Chinese marks end nothing (every other page)", sc.countSentences(zh), 1);
  t("sentences: with the opt-in, \u3002 \uFF01 \uFF1F each end one", sc.countSentences(zh, true), 3);
  t("sentences: the opt-in leaves English counts alone", sc.countSentences("One. Two! Three?", true), 3);
  t("sentences: mixed English and Chinese with the opt-in", sc.countSentences("Hello. \u4F60\u597D\u3002 Bye", true), 3);
  t("paragraphs: blank lines are skipped", sc.countParagraphs("a\n\n\nb\nc"), 3);
  t("paragraphs: a line of spaces is not a paragraph", sc.countParagraphs("a\n   \nb"), 2);
  t("lines: blank lines count", sc.countLines("a\n\nb"), 3);
  const poem = Array.from({ length: 4 }, () => "l\nl\nl\nl").join("\n\n");
  t("lines and paragraphs: four verses of four lines (the page's FAQ)", [sc.countLines(poem), sc.countParagraphs(poem)], [19, 16]);
}

// Script counts for the Chinese counters (2026-11-28): Han characters, Chinese
// punctuation and everything else, walked in graphemes so a sequence a reader
// sees as one character is one character in exactly one bucket.
{
  const sc = (s) => { const r = C.scriptCounts(s); return [r.han, r.punct, r.other]; };
  t("script: Han, full-width punctuation and Latin apart", sc("漢字，Hello！"), [2, 2, 5]);
  t("script: Traditional and Simplified are both Han", sc("繁體简体"), [4, 0, 0]);
  t("script: a character outside the BMP (Extension B) is one Han character", sc("\u{20000}"), [1, 0, 0]);
  t("script: a Han character with a variation selector is one", sc("葛\u{E0100}"), [1, 0, 0]);
  t("script: iteration and zero marks are Han", sc("々〇"), [2, 0, 0]);
  t("script: CJK brackets and marks are punctuation", sc("「」『』《》〈〉【】、。；：？！（）～"), [0, 19, 0]);
  t("script: the marks Chinese shares with English are punctuation", sc("“”‘’—…·‧"), [0, 8, 0]);
  t("script: spaces, the full-width space and line breaks are in no bucket", sc("字 \u3000\n\t字"), [2, 0, 0]);
  t("script: full-width letters and digits are other", sc("ＡＢ１"), [0, 0, 3]);
  t("script: kana, hangul and bopomofo are other", sc("あア한ㄅ"), [0, 0, 4]);
  t("script: half-width punctuation is other", sc("a, b."), [0, 0, 4]);
  t("script: a ZWJ family emoji is one other character", sc("\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}"), [0, 0, 1]);
  t("script: a flag is one other character", sc("\u{1F1F9}\u{1F1FC}"), [0, 0, 1]);
  t("script: a skin-toned emoji is one other character", sc("\u{1F44D}\u{1F3FD}"), [0, 0, 1]);
  t("script: a letter with a combining mark next to Han is one other character", sc("e\u0301字"), [1, 0, 1]);
  t("script: empty and nullish", [sc(""), sc(null), sc(undefined)], [[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
  const mixed = "我們明天去台北，看電影 🎬 at 7pm！\n\u{1F468}\u200D\u{1F469}\u200D\u{1F467} e\u0301";
  const r = C.scriptCounts(mixed);
  const visible = C.graphemes(mixed.replace(/\s/g, ""));
  t("script: the three buckets add up to the visible non-space graphemes", r.han + r.punct + r.other, visible);
}

// Words by segmentation: the browser's dictionary, not spaces.
{
  t("segmented words: a Traditional Chinese sentence", C.segmentedWords("今天天氣很好", "zh-TW"), 3);
  t("segmented words: a Simplified Chinese sentence", C.segmentedWords("我喜欢学习中文。", "zh"), 4);
  t("segmented words: Latin words beside Chinese are each counted", C.segmentedWords("Hello 世界，你好！", "zh"), 3);
  t("segmented words: empty is 0", C.segmentedWords("  ", "zh"), 0);
  const realIntl = global.Intl;
  global.Intl = Object.assign({}, realIntl, { Segmenter: undefined });
  t("segmented words: no Intl.Segmenter reads null, so the tile can be dropped", C.segmentedWords("今天天氣很好", "zh-TW"), null);
  global.Intl = realIntl;
}

// The three counter events, sliced out of the shipped controller (never a
// second copy). A row carries ids and a verdict word only.
{
  const start = ctrl.indexOf("  /* @counter-events:begin */");
  const end = ctrl.indexOf("  /* @counter-events:end */");
  if (start < 0 || end < 0) throw new Error("@counter-events markers missing in counterController.js");
  const ev = new Function(ctrl.slice(start, end) + "; return { counterPayload, fitVerdict, createSettler, COUNTER_EVENT_KEYS };")();
  const KEYS = ["event", "counter_rule", "counter_unit", "counter_fix", "counter_fit", "counter_fit_via", "locale"];
  const row = ev.counterPayload("counter_fix_applied", { counter_rule: "x-post", counter_fix: "emoji", counter_fit: "fits" }, "en");
  t("events: a row carries exactly the declared keys", Object.keys(row), KEYS);
  t("events: an absent key is pushed as undefined", row.counter_unit === undefined && "counter_unit" in row, true);
  t("events: ids pass through", [row.counter_rule, row.counter_fix, row.counter_fit, row.locale], ["x-post", "emoji", "fits", "en"]);
  const typed = "Qxtestname 漢字 hello";
  const leak = ev.counterPayload("counter_fit_reached", { counter_rule: typed, counter_fix: typed, counter_fit: typed, counter_fit_via: typed, counter_unit: "4000" }, typed);
  t("events: text in any field is dropped, never pushed", JSON.stringify(leak).indexOf("Qxtestname"), -1);
  t("events: a typed value in an id slot becomes undefined", [leak.counter_rule, leak.counter_fix, leak.locale], [undefined, undefined, undefined]);
  t("events: a long id is refused", ev.counterPayload("e", { counter_rule: "a".repeat(41) }).counter_rule, undefined);
  t("events: zh-tw locale is kept", ev.counterPayload("e", {}, "zh-tw").locale, "zh-tw");
  t("events: non-string values are dropped", ev.counterPayload("e", { counter_rule: 4000, counter_fit: true }).counter_rule, undefined);
  t("events: every reducer id survives the id filter (joinlines included)",
    D.TRANSFORMS.map((x) => ev.counterPayload("counter_fix_applied", { counter_fix: x.id }).counter_fix), D.TRANSFORMS.map((x) => x.id));

  t("events: verdict for empty text", ev.fitVerdict(R, "", "x-post"), "empty");
  t("events: verdict for a short post", ev.fitVerdict(R, "hello", "x-post"), "fits");
  t("events: verdict over the limit", ev.fitVerdict(R, "a".repeat(281), "x-post"), "over");
  t("events: verdict past the fold", ev.fitVerdict(R, "a".repeat(200), "ig-caption"), "past_fold");
  t("events: 140 Chinese characters fit an X post exactly", ev.fitVerdict(R, "字".repeat(140), "x-post"), "fits");
  t("events: 141 Chinese characters do not", ev.fitVerdict(R, "字".repeat(141), "x-post"), "over");

  // Fake timers: a burst of keystrokes is one row, the same verdict twice is one row.
  let now = 0;
  const queue = [];
  const timers = {
    set: (fn, ms) => { queue.push({ fn, at: now + ms, id: queue.length + 1 }); return queue.length; },
    clear: (id) => { const q = queue.find((x) => x.id === id); if (q) q.fn = null; }
  };
  const advance = (ms) => { now += ms; queue.filter((q) => q.fn && q.at <= now).forEach((q) => { const f = q.fn; q.fn = null; f(); }); };
  const pushed = [];
  const s1 = ev.createSettler(800, (f) => pushed.push(f), timers);
  ["over", "over", "over", "fits", "fits"].forEach((v, i) => { s1.observe("x-post|" + v, { v, i }); advance(100); });
  t("settler: nothing is pushed while typing continues", pushed.length, 0);
  advance(800);
  t("settler: a settled burst pushes once, with the last verdict", pushed.map((p) => p.v), ["fits"]);
  s1.observe("x-post|fits", { v: "fits" }); advance(900);
  t("settler: the same verdict again pushes nothing", pushed.length, 1);
  s1.observe("x-post|over", { v: "over" }); advance(900);
  t("settler: a changed verdict pushes", pushed.map((p) => p.v), ["fits", "over"]);
  s1.observe(null, { v: "empty" }); advance(900);
  t("settler: a null key (empty text) pushes nothing", pushed.length, 2);
  const chosen = [];
  const s2 = ev.createSettler(800, (f) => chosen.push(f), timers);
  s2.baseline("x-post|");
  s2.observe("x-post|", { r: "x-post" }); advance(900);
  t("settler: the page's own starting limit is a baseline, not a choice", chosen.length, 0);
  s2.observe("ig-caption|", { r: "ig-caption" }); advance(100);
  s2.observe("ig-bio|", { r: "ig-bio" }); advance(900);
  t("settler: platform then field records the field only", chosen.map((c) => c.r), ["ig-bio"]);

  // One writer: no other shipped file pushes these names.
  const path = require("path");
  const repo = path.join(__dirname, "..", "..");
  const SKIP = new Set(["node_modules", ".git", "assets", "docs", "data"]);
  const ALLOWED = new Set([
    path.join("js", "counter", "counterController.js"),
    path.join("js", "counter", "counterRules.test.js"),
    path.join("scripts", "smoke-runtime.js")
  ]);
  const offenders = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || SKIP.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!/\.(js|html)$/.test(entry.name)) continue;
      const rel = path.relative(repo, full);
      if (ALLOWED.has(rel)) continue;
      const src = fs.readFileSync(full, "utf8");
      if (/counter_(limit_chosen|fix_applied|fit_reached)/.test(src)) offenders.push(rel);
    }
  })(repo);
  t("events: counterController.js is the only writer of the three counter events", offenders, []);
}

t("decomposed Hangul counts as syllables", [C.codePoints("안녕".normalize("NFD")), C.hangul2Bytes("안녕".normalize("NFD"))], [2, 4]);
t("decomposed accents are left as typed", C.codePoints("e\u0301"), 2);
console.log(fail ? "\n" + fail + " FAILURES" : "\nall green");
process.exit(fail ? 1 : 0);
