/* ==========================================================
   counterFrequency.test.js
   Assertions for the frequency counter's engine
   (js/counter/counterFrequency.js, /character-counter/frequency/):
   letters with accents and case, characters as graphemes (a ZWJ family, a
   flag, a skin tone, a combining mark), words in a spaced script and in
   two unspaced ones (Japanese, Thai), the sort, the share, the plain-text
   and CSV output, and the worked example the page prints in static HTML.

   No DOM, no dependencies, no runner:
       node js/counter/counterFrequency.test.js
   Prints every assertion and exits non-zero if any fails. Runs inside
   `npm run test:counter`, which CI gates on.
   ========================================================== */
const fs = require("fs");
const path = require("path");

global.window = {};
const SRC = fs.readFileSync(path.join(__dirname, "counterFrequency.js"), "utf8");
new Function(SRC)();
const F = window.UltraTextGen.counterFrequency;

let fail = 0;
const t = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log((ok ? "PASS " : "FAIL ") + name + "  got=" + JSON.stringify(got) + (ok ? "" : " want=" + JSON.stringify(want)));
};
const pairs = (r) => r.rows.map((row) => [row.item, row.count]);
const countOf = (r, item) => {
  const row = r.rows.find((x) => x.item === item);
  return row ? row.count : 0;
};

const EN = { lang: "en" };

// --- letters: case and accents ---
// É, é, a decomposed e + U+0301, and the plain E and e.
const accents = "\u{C9}\u{E9} Ee e\u{301}";
t("letters: capitals fold into small letters, accents kept", pairs(F.letters(accents, EN)), [["\u{E9}", 3], ["e", 2]]);
t("letters: a separate accent mark joins its letter (NFC)", countOf(F.letters("e\u{301}\u{E9}", EN), "\u{E9}"), 2);
t("letters: keep case apart", pairs(F.letters(accents, { lang: "en", keepCase: true })), [["\u{E9}", 2], ["e", 1], ["E", 1], ["\u{C9}", 1]]);
t("letters: count \u{E9} as e", pairs(F.letters(accents, { lang: "en", foldAccents: true })), [["e", 5]]);
t("letters: both options", pairs(F.letters(accents, { lang: "en", foldAccents: true, keepCase: true })), [["e", 3], ["E", 2]]);
t("letters: \u{DF}, \u{F8} and \u{142} have no separate accent and stay", pairs(F.letters("\u{DF}\u{F8}\u{142}", { lang: "en", foldAccents: true })).map((p) => p[0]).sort(), ["\u{DF}", "\u{F8}", "\u{142}"].sort());
// Vowel signs and voicing marks are not accents: Hindi, Thai and kana keep theirs.
const OTHER = "\u{915}\u{93F} \u{915}\u{941} \u{304C}\u{304B} \u{E01}\u{E34}";
t("letters: folding leaves other scripts alone", pairs(F.letters(OTHER, { lang: "en", foldAccents: true })), pairs(F.letters(OTHER, EN)));
t("letters: digits, punctuation, spaces and emoji are left out", F.letters("a1, b! \u{1F44D}\u{1F3FD} 2", EN).total, 2);
t("letters: Cyrillic capitals fold too", pairs(F.letters("\u{414}\u{434}", EN)), [["\u{434}", 2]]);
t("letters: empty and nullish text", [F.letters("", EN).total, F.letters(null, EN).total, F.letters(undefined, EN).total], [0, 0, 0]);

// --- characters: graphemes ---
const FAMILY = "\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}\u{200D}\u{1F466}";
const FLAG = "\u{1F1EF}\u{1F1F5}";
const THUMB = "\u{1F44D}\u{1F3FD}";
const QTILDE = "q\u{303}";
const g = F.characters(FAMILY + FAMILY + FLAG + THUMB + QTILDE, EN);
t("characters: a ZWJ family is one character", countOf(g, FAMILY), 2);
t("characters: a flag is one character", countOf(g, FLAG), 1);
t("characters: a skin-toned emoji is one character", countOf(g, THUMB), 1);
t("characters: a letter with a combining mark is one character", countOf(g, QTILDE), 1);
t("characters: total and distinct", [g.total, g.distinct], [5, 4]);
t("letters: only the letter with its mark counts as a letter there", pairs(F.letters(FAMILY + FLAG + THUMB + QTILDE, EN)), [[QTILDE, 1]]);
t("letters: the mark goes with count \u{E9} as e", pairs(F.letters(QTILDE, { lang: "en", foldAccents: true })), [["q", 1]]);
t("characters: case is kept", pairs(F.characters("Aa", EN)).length, 2);
t("characters: spaces and line breaks left out by default", F.characters("a b\nb", EN).total, 3);
const ws = F.characters("a b\nb", { lang: "en", includeWhitespace: true });
t("characters: spaces and line breaks counted when asked", [ws.total, countOf(ws, " "), countOf(ws, "\n"), countOf(ws, "b")], [5, 1, 1, 2]);
t("characters: a zero-width space counts even with whitespace off", countOf(F.characters("a\u{200B}b", EN), "\u{200B}"), 1);

// --- words: a spaced script and two unspaced ones ---
t("words: compared in lower case", pairs(F.words("The cat and the hat. THE end.", EN)), [["the", 3], ["and", 1], ["cat", 1], ["end", 1], ["hat", 1]]);
t("words: keep case apart", countOf(F.words("The the THE", { lang: "en", keepCase: true }), "The"), 1);
t("words: punctuation is not a word", F.words("Hello , world !", EN).total, 2);
t("words: a hyphen splits, an apostrophe does not", pairs(F.words("well-known don't", EN)).map((p) => p[0]), ["don't", "known", "well"]);
t("words: a decimal number is one word", pairs(F.words("3.5 3.5", EN)), [["3.5", 2]]);
const ja = F.words("\u{732B}\u{304C}\u{597D}\u{304D}\u{3002}\u{732B}\u{304C}\u{597D}\u{304D}\u{3002}", EN);
t("words: Japanese splits without spaces", [ja.total, ja.distinct, countOf(ja, "\u{732B}"), countOf(ja, "\u{597D}\u{304D}")], [6, 3, 2, 2]);
const th = F.words("\u{E41}\u{E21}\u{E27}\u{E01}\u{E34}\u{E19}\u{E1B}\u{E25}\u{E32} \u{E41}\u{E21}\u{E27}\u{E19}\u{E2D}\u{E19}", EN);
t("words: Thai splits without spaces", [th.total, countOf(th, "\u{E41}\u{E21}\u{E27}")], [5, 2]);
t("words: the segmenter flag is set", ja.segmented, true);

// --- the fallback where a browser has no Intl.Segmenter ---
const fbw = F.words("Hello hello", { lang: "en", segmenter: false });
t("fallback: words still count a spaced script", [pairs(fbw), fbw.segmented], [[["hello", 2]], false]);
t("fallback: a combining mark with no ready-made letter stays with its letter", pairs(F.characters("q\u{303}x", { lang: "en", segmenter: false })), [["q\u{303}", 1], ["x", 1]]);

// --- sort: count, then alphabetical ---
t("sort: ties listed alphabetically", pairs(F.letters("cba", EN)).map((p) => p[0]), ["a", "b", "c"]);
t("sort: count first", pairs(F.letters("abb", EN)).map((p) => p[0]), ["b", "a"]);
t("sort: the same text always gives the same order", JSON.stringify(F.characters("\u{200B}\u{2060}\u{FEFF}ab", EN).rows) === JSON.stringify(F.characters("\u{FEFF}\u{2060}\u{200B}ba", EN).rows), true);

// --- share ---
t("share: one decimal", [F.formatShare(1, 8), F.formatShare(1, 3), F.formatShare(2, 3)], ["12.5%", "33.3%", "66.7%"]);
t("share: a row that occurs never shows 0.0%", F.formatShare(1, 20000), "<0.1%");
t("share: empty", F.formatShare(0, 0), "0%");
t("share: CSV keeps two decimals and no <", [F.csvShare(1, 3), F.csvShare(1, 20000)], ["33.33%", "0.01%"]);
t("share: rows add up to the total", (() => { const r = F.words("a b a c a", EN); return r.rows.reduce((s, x) => s + x.count, 0) === r.total; })(), true);

// --- labels, plain text and CSV ---
t("label: blank characters are named", [F.itemLabel(" "), F.itemLabel("\n"), F.itemLabel("\t"), F.itemLabel("\u{A0}")], ["[space]", "[line break]", "[tab]", "[no-break space]"]);
t("label: an invisible character shows its code", F.itemLabel("\u{200B}"), "[U+200B]");
t("label: a visible character is itself", [F.itemLabel("a"), F.itemLabel(FAMILY)], ["a", FAMILY]);
t("plain text: header and tab-separated rows", F.toPlainText(F.letters("aab", EN)), "Letter\tCount\tShare\na\t2\t66.7%\nb\t1\t33.3%");
t("plain text: a space is named, never a raw blank", F.toPlainText(F.characters("a a", { lang: "en", includeWhitespace: true })).split("\n")[2], "[space]\t1\t33.3%");
t("csv: header, CRLF rows, quoting", F.toCsv(F.characters("\",\"", EN)), "Character,Count,Share\r\n\"\"\"\",2,66.67%\r\n\",\",1,33.33%\r\n");
t("csv: a formula-looking cell is defused", F.csvCell("=1+1"), "'=1+1");
t("csv: a lone = or - is a character and stays", [F.csvCell("="), F.csvCell("-")], ["=", "-"]);
t("csv: the header names the tab", ["letters", "characters", "words"].map((k) => F.toCsv(F.count(k, "a", EN)).split("\r\n")[0]), ["Letter,Count,Share", "Character,Count,Share", "Word,Count,Share"]);

// --- the worked example the page prints in static HTML ---
const PAGE = path.join(__dirname, "..", "..", "character-counter", "frequency", "index.html");
let html = "";
try { html = fs.readFileSync(PAGE, "utf8"); } catch (e) { /* reported as a FAIL below */ }
const exMatch = html.match(/data-freq-example>([^<]+)</);
t("page: carries its worked example text", !!exMatch, true);
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'");
const example = exMatch ? decode(exMatch[1]) : "";
const tableMatch = html.match(/<table class="comparison-table" data-freq-example-table="letters">([\s\S]*?)<\/table>/);
const printed = tableMatch
  ? Array.from(tableMatch[1].matchAll(/<tr><td>([^<]*)<\/td><td class="num">([^<]*)<\/td><td class="num">([^<]*)<\/td><\/tr>/g)).map((m) => [decode(m[1]), m[2], m[3]])
  : [];
const computed = F.letters(example, EN);
t("page: the example table is the engine's letters table, row for row",
  printed,
  computed.rows.map((r) => [F.itemLabel(r.item), r.count.toLocaleString("en"), F.formatShare(r.count, computed.total)]));
const totals = html.match(/data-freq-example-total>([^<]+)</);
t("page: the example's totals line", totals ? totals[1] : null, computed.total + " letters, " + computed.distinct + " different");
// The sentence under the example table states these three facts.
const exChars = F.characters(example, EN);
t("page: in Characters the capital S has its own row and s ties with e at 7", [countOf(exChars, "S"), countOf(exChars, "s"), countOf(exChars, "e")], [1, 7, 7]);
const exWords = F.words(example, EN);
t("page: in Words sea is the only word twice, 2 of 8, 25.0%", [exWords.rows.filter((r) => r.count > 1).map((r) => r.item), exWords.total, F.formatShare(countOf(exWords, "sea"), exWords.total)], [["sea"], 8, "25.0%"]);

// --- nothing typed leaves the page ---
const code = SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
t("privacy: the module never touches storage, the URL or the dataLayer",
  ["localStorage", "sessionStorage", "indexedDB", "document.cookie", "history.", "location", "dataLayer", "URLSearchParams"].filter((w) => code.includes(w)),
  []);

if (fail) {
  console.log("\n" + fail + " frequency counter assertion(s) FAILED");
  process.exit(1);
}
console.log("\nAll frequency counter assertions passed");
