/* node js/width/widthConverter.test.js
 *
 * Assertions for the pure half of the width converter — same idiom as
 * js/counter/counterRules.test.js: no DOM, no dependencies, exit 1 on failure.
 * The kana/jamo tables assert conversion FACTS, which is exactly the class of
 * page the Testing section says deserves a test file.
 */
"use strict";
global.window = {};
global.document = { querySelectorAll: () => [], readyState: "complete", addEventListener: () => {} };
require("./width-converter.js");
const W = window.UTGWidth;
const ALL = { alnum: true, punct: true, space: true, kana: true, jamo: true };

let pass = 0, fail = 0;
function eq(name, got, want) {
  if (got === want) { pass++; }
  else { fail++; console.error("FAIL " + name + "\n  got  " + JSON.stringify(got) + "\n  want " + JSON.stringify(want)); }
}

// ASCII <-> fullwidth, both directions
eq("ascii toFull", W.convert("Hello World 123!", { direction: "full", classes: ALL }), "Ｈｅｌｌｏ　Ｗｏｒｌｄ　１２３！");
eq("ascii toHalf", W.convert("Ｈｅｌｌｏ　Ｗｏｒｌｄ　１２３！", { direction: "half", classes: ALL }), "Hello World 123!");

// Voiced/semi-voiced kana fuse toFull and split toHalf
eq("kana fuse", W.convert("ﾃﾞｼﾞﾀﾙｶﾒﾗ ﾊﾟｽﾜｰﾄﾞ ｳﾞｧｲｵﾘﾝ", { direction: "full", classes: ALL }), "デジタルカメラ　パスワード　ヴァイオリン");
eq("kana split", W.convert("デジタルカメラ　パスワード　ヴァイオリン", { direction: "half", classes: ALL }), "ﾃﾞｼﾞﾀﾙｶﾒﾗ ﾊﾟｽﾜｰﾄﾞ ｳﾞｧｲｵﾘﾝ");

// Kana punctuation rides the kana class
eq("kana punct", W.convert("｢ﾃｽﾄ｣｡", { direction: "full", classes: ALL }), "「テスト」。");

// Class selection: only checked classes convert
eq("selective", W.convert("ABC ｶﾞｷﾞ 123", { direction: "full", classes: { alnum: false, punct: false, space: false, kana: true, jamo: false } }), "ABC ガギ 123");

// Letters and digits sit inside the ASCII punctuation range: with "Letters &
// digits" off and "Punctuation" on, only the punctuation may convert.
const PUNCT_ONLY = { alnum: false, punct: true, space: false, kana: false, jamo: false };
const ALNUM_ONLY = { alnum: true, punct: false, space: false, kana: false, jamo: false };
eq("punct only toFull", W.convert("Abc 12! (x)", { direction: "full", classes: PUNCT_ONLY }), "Abc 12！ （x）");
eq("punct only toHalf", W.convert("Ａｂｃ　１２！（ｘ）", { direction: "half", classes: PUNCT_ONLY }), "Ａｂｃ　１２!(ｘ)");
eq("alnum only toFull", W.convert("Abc 12! (x)", { direction: "full", classes: ALNUM_ONLY }), "Ａｂｃ １２! (ｘ)");
eq("alnum only toHalf", W.convert("Ａｂｃ　１２！（ｘ）", { direction: "half", classes: ALNUM_ONLY }), "Abc　12！（x）");
eq("punct range edges toFull", W.convert("!/:@[`{~09AZaz", { direction: "full", classes: PUNCT_ONLY }), "！／：＠［｀｛～09AZaz");

// Hangul: compatibility jamo, not conjoining (renders standalone)
eq("jamo toFull", W.convert("ﾡﾢﾣ", { direction: "full", classes: ALL }), "ㄱㄲㄳ");
eq("jamo toHalf", W.convert("ㄱㄲㄳ", { direction: "half", classes: ALL }), "ﾡﾢﾣ");

// No halfwidth form -> unchanged in both directions; hiragana/kanji untouched
eq("passthrough", W.convert("日本語はそのまま ヮヵヶ", { direction: "half", classes: ALL }), "日本語はそのまま ヮヵヶ");

// Currency
eq("yen toFull", W.convert("¥1000", { direction: "full", classes: ALL }), "￥１０００");
eq("yen toHalf", W.convert("￥１０００", { direction: "half", classes: ALL }), "¥1000");

// Full katakana round-trip is lossless for every mappable char
const KAT = "アイウエオカガキギクグケゲコゴサザシジスズセゼソゾタダチヂツヅテデトドナニヌネノハバパヒビピフブプヘベペホボポマミムメモヤユヨラリルレロワヲンァィゥェォャュョッーヴ。「」、・";
eq("katakana round-trip", W.convert(W.convert(KAT, { direction: "half", classes: ALL }), { direction: "full", classes: ALL }), KAT);

// Every halfwidth-forms codepoint agrees with Unicode NFKC on the fullwidth side
let nfkcBad = 0;
for (let cp = 0xff61; cp <= 0xffdc; cp++) {
  const h = String.fromCodePoint(cp);
  if (W.convert(h, { direction: "full", classes: ALL }).normalize("NFKC") !== h.normalize("NFKC")) nfkcBad++;
}
eq("NFKC equivalence sweep", nfkcBad, 0);

// Opt-in large-kana option (half-width output only). Default output keeps small kana.
const LK = { alnum: true, punct: true, space: true, kana: true, jamo: true, largekana: true };
eq("small kana default unchanged", W.convert("キョウコ ガッコウ", { direction: "half", classes: ALL }), "ｷｮｳｺ ｶﾞｯｺｳ");
eq("largekana full->half yoon", W.convert("キョウコ ジュンコ ヒャク", { direction: "half", classes: LK }), "ｷﾖｳｺ ｼﾞﾕﾝｺ ﾋﾔｸ");
eq("largekana sokuon", W.convert("ガッコウ", { direction: "half", classes: LK }), "ｶﾞﾂｺｳ");
eq("largekana small vowels", W.convert("ァィゥェォ", { direction: "half", classes: LK }), "ｱｲｳｴｵ");
eq("largekana already-half small kana", W.convert("ｷｮｳｺ ｯ ｧｨｩｪｫ", { direction: "half", classes: LK }), "ｷﾖｳｺ ﾂ ｱｲｳｴｵ");
eq("largekana ignored toFull", W.convert("ｷｮｳｺ", { direction: "full", classes: LK }), "キョウコ");
eq("largekana needs kana class", W.convert("キョウコ", { direction: "half", classes: { alnum: true, kana: false, largekana: true } }), "キョウコ");
eq("largekana leaves ヮ and hiragana", W.convert("ヮゃっ", { direction: "half", classes: LK }), "ヮゃっ");
eq("largekana leaves full-size kana alone", W.convert("ヤユヨツ", { direction: "half", classes: LK }), "ﾔﾕﾖﾂ");
eq("largekana round trip stays full-size", W.convert(W.convert("キョウコ", { direction: "half", classes: LK }), { direction: "full", classes: ALL }), "キヨウコ");

// Width census
const c = W.counts("ABCあいう１２３");
eq("counts.half", c.half, 3);
eq("counts.full", c.full, 6);
eq("counts.bytes", c.bytes, 15);

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
