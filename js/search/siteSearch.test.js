/**
 * siteSearch.test.js — node js/search/siteSearch.test.js
 *
 * Assertions for the header search's ranking (js/search/site-search.js) and
 * for the generated index it reads (js/search/index/<locale>.json).
 *
 * Same idiom as js/saved/savedItems.test.js: no framework, no dependencies.
 * It evaluates the shipped file itself rather than a copy of its logic. The
 * ranking asserts something a visual check cannot: a query that silently
 * returns the wrong page, or none, looks exactly like a working search box.
 */

'use strict';

const fs = require('fs');
const path = require('path');

let pass = 0;
const failures = [];

function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { pass++; return; }
  failures.push(`${label}\n      expected ${e}\n      actual   ${a}`);
}

function ok(cond, label) { eq(!!cond, true, label); }

/* ---- load the shipped module ------------------------------------------ */

const ROOT = path.resolve(__dirname, '..', '..');
const window = {};
new Function('window', fs.readFileSync(path.join(__dirname, 'site-search.js'), 'utf8'))(window);
const S = window.UTGSiteSearch;
ok(S && typeof S.search === 'function', 'site-search.js exposes UTGSiteSearch.search');

const titles = (entries, q) => S.search(entries, q, 8).map((e) => e.title);

/* ---- ranking on fixed rows -------------------------------------------- */

const rows = [
  ['/category/bubble-fonts/', 'Bubble Fonts Generator', 'Bubble letters A–Z.', 'fonts'],
  ['/printables/bubble-letters/', 'Printable Bubble Letters A–Z & 0–9', 'Pick a letter.', 'printables'],
  ['/printables/bubble-letters/letter-a/', 'Bubble Letter A', 'A puffy letter A.', 'printables'],
  ['/printables/bubble-letters/letter-b/', 'Bubble Letter B', 'A puffy letter B.', 'printables'],
  ['/printables/bubble-letters/letter-c/', 'Bubble Letter C', 'A puffy letter C.', 'printables'],
  ['/printables/bubble-letters/letter-d/', 'Bubble Letter D', 'A puffy letter D.', 'printables'],
  ['/library/star-symbols/', 'Star Symbol Collection', 'Stars to copy.', 'library'],
  ['/learn/when-to-start/', 'When Should a Child Start Handwriting?', 'Age guidance.', 'learn'],
  ['/library/heart-symbols/', 'Heart Symbol Collection', 'Hearts for love notes.', 'library'],
  ['/fr/library/symboles-coeur/', 'Symboles cœur à copier', 'Cœurs élégants.', 'library'],
  ['/th/library/heart/', 'สัญลักษณ์หัวใจ', 'รวมหัวใจ', 'library'],
  ['/ja/library/heart/', 'ハート記号', 'ハートをコピー', 'library'],
];
const entries = S.prepare(rows);

eq(titles(entries, ''), [], 'an empty query returns nothing');
eq(titles(entries, '   '), [], 'a blank query returns nothing');
eq(titles(entries, 'zzzq'), [], 'a query matching nothing returns nothing');

// A pasted symbol or emoji is matched as a character (titles first).
const symbolRows = S.prepare([
  ['/library/trademark-symbol/', 'Trademark Symbol (\u2122)', 'Copy the mark.', 'library'],
  ['/library/heart-symbols/', 'Heart Symbol Collection', 'Copy \u2764 and more.', 'library'],
  ['/library/math-symbols/', 'Equals Sign (=)', 'Copy =.', 'library'],
]);
eq(titles(symbolRows, '\u2122'), ['Trademark Symbol (\u2122)'], 'a symbol finds the page titled with it');
eq(titles(symbolRows, ' \u2764\ufe0f '), ['Heart Symbol Collection'], 'a variation selector is ignored');
eq(titles(symbolRows, '\u2260'), [], 'not-equal does not match the equals page');
eq(titles(symbolRows, '.'), [], 'ASCII punctuation alone finds nothing');

eq(titles(entries, 'star'), ['Star Symbol Collection', 'When Should a Child Start Handwriting?'],
  'an exact word outranks a word that merely starts with it (the visitor may still be typing)');
eq(titles(entries, 'tar'), [], 'a match must begin at a word start, not mid-word');
eq(titles(entries, 'sta')[0], 'Star Symbol Collection',
  'a prefix still finds the page while the visitor is mid-word');

eq(titles(entries, 'heart love'), ['Heart Symbol Collection'],
  'every typed word must match, title or description');
eq(titles(entries, 'heart xyz'), [], 'one unmatched word drops the page');

eq(titles(entries, 'BUBBLE fonts')[0], 'Bubble Fonts Generator', 'matching ignores case');
eq(titles(entries, 'symboles'), ['Symboles cœur à copier'], 'a French word matches its own page');
eq(titles(entries, 'elegants'), ['Symboles cœur à copier'], 'Latin accents fold: "elegants" finds "élégants"');

// A locale homepage stays ahead of its own subpages: it keeps a step over its
// top-level pages, and uncapped /xx/library/ pages do not push it down.
{
  const de = [
    ['/de/', 'Schrift zum Kopieren', 'Der Umwandler.', 'home'],
    ['/de/handschrift/', 'Schrift', 'Kurz.', 'fonts'],
  ];
  const paths = (r, q) => S.search(S.prepare(r), q, 8).map((e) => e.path);
  eq(paths(de, 'schrift'), ['/de/', '/de/handschrift/'], 'a locale homepage outranks its top-level page');
  const many = de.concat(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    .map((c) => [`/de/library/${c}/`, `Schrift ${c}`, 'Kurz.', 'library']));
  const got = paths(many, 'schrift');
  eq([got[0], got.length], ['/de/', 8], 'a locale homepage keeps first place when library pages fill the list');
  const low = many.map((r) => (r[0] === '/de/' ? ['/de/', 'Umwandler für jede Schrift zum Kopieren', r[2], r[3]] : r));
  eq(paths(low, 'schrift').indexOf('/de/'), 3,
    'a homepage ranked low keeps the place it had with two pages per library folder');

  // 글꼴 is aliased to 폰트, which the homepage row does not write.
  const ko = S.prepare([
    ['/ko/', '글씨체 변환', '변환기.', 'home'],
    ['/ko/discord/', '디스코드 폰트 변환', '폰트.', 'fonts'],
  ]);
  eq(S.suggest(ko, null, '글꼴 변환', 8).results.map((e) => e.path), ['/ko/', '/ko/discord/'],
    'an alias match does not drop the homepage the typed words listed');
}

// Arabic: the article and its clitics are written onto the noun (القلب, والقمر).
{
  const ar = S.prepare([
    ['/ar/symbol/ramz-alqalb/', 'رمز القلب', 'رمز فئة ورق لعب.', 'library'],
    ['/ar/library/heart-symbols/', 'مجموعة رموز القلوب', 'رموز القلوب وإيموجي القلب.', 'library'],
    ['/ar/library/stars/', 'رموز النجوم', 'نجوم والقمر.', 'library'],
    ['/ar/y2k/', 'رموز Y2K', 'طابع Y2K.', 'fonts'],
  ]);
  const paths = (q) => S.search(ar, q, 8).map((e) => e.path);
  eq(paths('قلب'), ['/ar/symbol/ramz-alqalb/', '/ar/library/heart-symbols/'],
    'Arabic: the bare noun finds القلب in a title first, then in a description');
  eq(paths('القلب')[0], '/ar/symbol/ramz-alqalb/', 'Arabic: the noun typed with its article still matches');
  eq(paths('قمر'), ['/ar/library/stars/'], 'Arabic: a clitic + article (والقمر) is stripped too');
  eq(paths('لب'), [], 'Arabic: stripping the article does not open mid-word matches');
  eq(paths('رموز').length, 3, 'Arabic: a word with no article matches as before');
}

eq(titles(entries, 'หัวใจ'), ['สัญลักษณ์หัวใจ'], 'Thai matches inside a spaceless title');
eq(titles(entries, 'ハート'), ['ハート記号'], 'Japanese matches inside a spaceless title');

const bubble = titles(entries, 'bubble');
eq(bubble[0], 'Bubble Fonts Generator', 'a hub outranks the per-letter pages under it');
ok(bubble.includes('Printable Bubble Letters A–Z & 0–9'),
  'the printables hub is not pushed off the list by its own letters');
eq(bubble.filter((t) => /^Bubble Letter [A-Z]$/.test(t)).length, 2,
  'at most two pages come from one deep folder');

eq(S.tokenize('Love & Heart, kaomoji!'), ['love', 'heart', 'kaomoji'], 'tokenize splits on punctuation');

/* ---- the second pass: when no page holds every word -------------------- */

{
  const relaxed = (q) => S.relaxedSearch(entries, q, 8).map((e) => e.title);
  eq(relaxed('heart xyz')[0], 'Heart Symbol Collection',
    'second pass: a word no page holds no longer empties the list');
  eq(relaxed('heart symbol zzz')[0], 'Heart Symbol Collection',
    'second pass: the page holding the most of the words leads');
  eq(relaxed('zzzq qqq'), [], 'second pass: a query matching nothing still returns nothing');
  // A word most pages share ("symbols", "nama", "para") must not pull every one
  // of those pages in beside the one page that holds the rare word.
  const common = S.prepare(['moon', 'star', 'heart', 'arrow', 'music', 'flower', 'cross', 'check']
    .map((w) => [`/library/${w}-symbols/`, `${w} symbols`, `Copy ${w} symbols.`, 'library'])
    .concat([['/symbol/crescent/', 'Crescent Moon Emoji', 'The crescent.', 'symbols']]));
  eq(S.relaxedSearch(common, 'crescent symbols zzz', 8).map((e) => e.path), ['/symbol/crescent/'],
    'second pass: pages holding only a common word stay out beside a page holding the rare one');
  eq(relaxed(''), [], 'second pass: an empty query returns nothing');

  // A spaceless query is one token to search(), so it had to appear whole.
  ok(typeof Intl === 'object' && typeof Intl.Segmenter === 'function',
    'the test runtime has Intl.Segmenter (the spaceless cases below need it)');
  const spaceless = S.prepare([
    ['/zh-tw/usecase/aov/', '傳說對決暱稱特殊符號產生器', '把傳說對決的暱稱套上框飾。', 'use-cases'],
    ['/zh-tw/library/heart/', '愛心符號', '複製愛心。', 'library'],
    ['/th/library/heart/', 'สัญลักษณ์หัวใจ', 'รวมหัวใจ', 'library'],
  ]);
  const both = (q) => [S.search(spaceless, q, 8).length, S.relaxedSearch(spaceless, q, 8).map((e) => e.path)];
  eq(both('傳說對決特殊字體'), [0, ['/zh-tw/usecase/aov/']],
    'Chinese: a query of four words, three on the page, finds it in the second pass only');
  eq(both('หัวใจสวยๆ'), [0, ['/th/library/heart/']],
    'Thai: "pretty heart" finds the heart page once the run is split into words');
}

{
  const strictPaths = (q) => S.search(entries, q, 8).map((e) => e.path);
  const a = S.suggest(entries, null, 'heart');
  eq([a.match, a.results.map((e) => e.path)], ['all_words', strictPaths('heart')],
    'suggest: a query some page fully matches shows the every-word list, untouched');
  const b = S.suggest(entries, null, 'heart xyz');
  eq([b.match, (b.results[0] || {}).title], ['some_words', 'Heart Symbol Collection'],
    'suggest: only when no page holds every word does the second pass answer');
  eq(S.suggest(entries, null, 'zzzq').results, [], 'suggest: nonsense still gets an empty list');

  const fr = S.prepare([['/fr/library/symboles-coeur/', 'Symboles cœur à copier', 'Cœurs élégants.', 'library']]);
  const en = S.prepare(rows.filter((r) => !/^\/(fr|th|ja)\//.test(r[0])), true);
  eq(S.suggest(fr, en, 'heart xyz').results.map((e) => e.path)[0], '/library/heart-symbols/',
    'suggest: on a locale page with no own match, English pages still fill the list');
  eq(S.suggest(fr, en, 'symboles xyz').results.map((e) => e.path)[0], '/fr/library/symboles-coeur/',
    'suggest: the locale page leads the second pass as it leads the first');
}

/* ---- locale folders, kana and query aliases ------------------------------ */

{
  // /ko/library/x/ is as deep as /library/x/: the per-folder cap is for
  // per-letter families, not for a locale's library.
  const loc = S.prepare([
    ['/ko/library/a/', '하트 모음 1', '', 'library'],
    ['/ko/library/b/', '하트 모음 2', '', 'library'],
    ['/ko/library/c/', '하트 모음 3', '', 'library'],
    ['/zh-tw/library/a/', '愛心 1', '', 'library'],
    ['/zh-tw/library/b/', '愛心 2', '', 'library'],
    ['/zh-tw/library/c/', '愛心 3', '', 'library'],
    ['/ko/printables/bubble-letters/letter-a/', 'Letter A', '', 'printables'],
    ['/ko/printables/bubble-letters/letter-b/', 'Letter B', '', 'printables'],
    ['/ko/printables/bubble-letters/letter-c/', 'Letter C', '', 'printables'],
  ]);
  eq(S.search(loc, '하트', 8).length, 3, 'a locale library is not capped at two pages');
  eq(S.search(loc, '愛心', 8).length, 3, 'nor under a locale folder with a region');
  eq(S.search(loc, 'letter', 8).length, 2, 'a locale per-letter family still is');

  const ja = S.prepare([
    ['/ja/library/heart-kaomoji/', 'ハート顔文字', '', 'library'],
    ['/ja/symbol/hoshi-kigou/', '星の記号', '', 'symbol'],
    ['/ja/library/arrow-symbols/', '矢印', '', 'library'],
    ['/ja/library/music-symbols/', '音符', '', 'library'],
  ]);
  eq(titles(ja, 'はーと'), ['ハート顔文字'], 'hiragana finds a katakana title');
  eq(titles(ja, 'ほし'), ['星の記号'], 'the reading ほし finds 星');
  eq(titles(ja, 'ホシ'), ['星の記号'], 'and so does its katakana spelling');
  eq(titles(ja, 'やじるし'), ['矢印'], 'an alias key with dakuten matches (矢印)');
  eq(titles(ja, 'きごう'), ['星の記号'], 'an alias key with dakuten matches (記号)');
  eq(titles(ja, 'おんぷ'), ['音符'], 'an alias key with handakuten matches (音符)');

  const ko = S.prepare([['/ko/font-byeonhwan/', '폰트 변환', '', '']]);
  eq(titles(ko, '글꼴'), ['폰트 변환'], '글꼴 is read as 폰트');
  eq(titles(ko, '글꼴 변환'), ['폰트 변환'], 'also beside another word');
  eq(titles(S.prepare([['/x/', 'Constructor', '', '']]), 'constructor'), ['Constructor'],
    'an Object.prototype name is not read as an alias');
}

/* ---- combining marks stay inside their word ----------------------------- */

eq(S.tokenize('バブル'), ['ばぶる'.normalize('NFD')], 'dakuten do not split a Japanese word');
eq(S.tokenize('फूल दिल'), ['फूल', 'दिल'], 'vowel signs do not split a Hindi word');
eq(S.tokenize('❤️ 1️⃣'), ['1'], 'an emoji variation selector is not a word');
{
  const marks = S.prepare([
    ['/ja/category/bubble/', 'バブル文字', '丸い文字。', 'fonts'],
    ['/ja/library/alt/', 'ハ行フランス語ルーン', 'ハ、フ、ル。', 'library'],
    ['/hi/library/flowers/', 'फूल के प्रतीक', 'फूल कॉपी करें।', 'library'],
    ['/hi/library/arrows/', 'फल और लकड़ी', 'तीर।', 'library'],
    ['/ar/library/heart/', 'رمز القلب', 'قلب.', 'library'],
  ]);
  const paths = (q) => S.search(marks, q, 8).map((e) => e.path);
  eq(paths('バブル'), ['/ja/category/bubble/'], 'バブル finds the bubble page, not every page holding ハ, フ and ル');
  eq(paths('फूल'), ['/hi/library/flowers/'], 'फूल finds the flower page, not every page holding फ and ल');
  eq(paths('قَلْب'), ['/ar/library/heart/'], 'Arabic typed with harakat matches the unvowelled word');
}

/* ---- letters typed without their stroke, dot or ligature ---------------- */

{
  const plain = S.prepare([
    ['/tr/a/', 'Yapıştır', 'x', 'fonts'], ['/vi/b/', 'Điều', 'x', 'fonts'], ['/pl/c/', 'Ładne', 'x', 'fonts'],
    ['/da/d/', 'Indsæt', 'x', 'fonts'], ['/de/e/', 'Süße Weiß', 'x', 'fonts'], ['/no/f/', 'Kjøp', 'x', 'fonts'],
  ]);
  for (const [q, p] of [['yapistir', '/tr/a/'], ['yapıştır', '/tr/a/'], ['dieu', '/vi/b/'], ['ladne', '/pl/c/'],
    ['indsaet', '/da/d/'], ['süsse', '/de/e/'], ['weiss', '/de/e/'], ['weiß', '/de/e/'], ['kjop', '/no/f/']]) {
    eq(S.search(plain, q, 8).map((e) => e.path), [p], `"${q}" finds its page`);
  }
}

/* ---- width variants ------------------------------------------------------ */

{
  const wide = S.prepare([['/ja/library/discord/', 'Discordのハート記号', 'x', 'library']]);
  for (const q of ['ｄｉｓｃｏｒｄ', 'ﾊｰﾄ']) {
    eq(S.search(wide, q, 8).map((e) => e.path), ['/ja/library/discord/'], `"${q}" matches its normal-width spelling`);
  }
}

/* ---- site_search_no_results: one row per settled zero-result query ----- */

eq(S.noResultsPayload('  zzzq  ', 'fr'),
  { event: 'site_search_no_results', search_term: 'zzzq', locale: 'fr', search_surface: 'header' },
  'the payload names the term, locale and surface');
eq(S.noResultsPayload('x'.repeat(300), 'en').search_term.length, 100, 'the term is capped at 100 characters');
eq(Object.keys(S.noResultsPayload('a', undefined)).sort(),
  ['event', 'locale', 'search_surface', 'search_term'], 'every key is present even when locale is unknown');

function fakeClock() {
  const q = [];
  let now = 0;
  return {
    set: (fn, ms) => { q.push({ fn, at: now + ms, live: true }); return q.length - 1; },
    clear: (id) => { if (q[id]) q[id].live = false; },
    advance: (ms) => { now += ms; q.filter((x) => x.live && x.at <= now).forEach((x) => { x.live = false; x.fn(); }); }
  };
}
function reporter() {
  const clock = fakeClock();
  const rows = [];
  const r = S.createNoResultsReporter((term) => rows.push(term), 800, clock);
  return { r, rows, advance: clock.advance };
}

{
  const { r, rows, advance } = reporter();
  r.miss('z'); advance(300); r.miss('zz'); advance(300); r.miss('zzq');
  advance(799);
  eq(rows, [], 'nothing is sent before the visitor has stopped typing');
  advance(1);
  eq(rows, ['zzq'], 'a run of keystrokes sends one row, with the settled term');
}
{
  const { r, rows, advance } = reporter();
  r.miss('zzq'); advance(800);
  r.miss('zzq'); advance(2000);
  r.miss('  zzq '); advance(2000);
  eq(rows, ['zzq'], 'the same settled term is never sent twice in a row');
}
{
  const { r, rows, advance } = reporter();
  r.miss('zzq'); advance(800);
  r.hit();
  r.miss('zzq'); advance(800);
  eq(rows, ['zzq', 'zzq'], 'after results appear (or the box is emptied) the same term is a new search');
}
{
  const { r, rows, advance } = reporter();
  r.miss('zzq'); advance(400);
  r.hit(); advance(2000);
  eq(rows, [], 'a query that finds results before the window closes sends nothing');
}
{
  const { r, rows, advance } = reporter();
  r.miss('   '); advance(2000);
  eq(rows, [], 'a blank query is not a search');
}

/* ---- the generated index ---------------------------------------------- */

const INDEX_DIR = path.join(ROOT, 'js', 'search', 'index');
const files = fs.existsSync(INDEX_DIR) ? fs.readdirSync(INDEX_DIR).filter((f) => f.endsWith('.json')) : [];
ok(files.includes('en.json'), 'js/search/index/en.json exists (run npm run build:search-index -- --write)');

let checked = 0;
const missing = [];
for (const f of files) {
  const data = JSON.parse(fs.readFileSync(path.join(INDEX_DIR, f), 'utf8'));
  const locale = f.replace(/\.json$/, '');
  eq(data.v, 1, `${f}: format version`);
  eq(data.locale, locale, `${f}: locale field matches its filename`);
  ok(Array.isArray(data.pages) && data.pages.length > 0, `${f}: has pages`);
  for (const row of data.pages) {
    checked++;
    if (row.length !== 4 || !row[1]) { failures.push(`${f}: malformed row ${JSON.stringify(row)}`); continue; }
    const file = path.join(ROOT, row[0], 'index.html');
    if (!fs.existsSync(file)) missing.push(`${f}: ${row[0]}`);
    if (locale !== 'en' && !row[0].startsWith(`/${locale}/`)) {
      failures.push(`${f}: ${row[0]} is not under /${locale}/`);
    }
  }
}
eq(missing.slice(0, 10), [], 'every indexed path is a page in this tree (stale index? rebuild it)');

/* ---- the live English index answers real queries ---------------------- */

if (files.includes('en.json')) {
  const en = S.prepare(JSON.parse(fs.readFileSync(path.join(INDEX_DIR, 'en.json'), 'utf8')).pages);
  const top = (q) => (S.search(en, q, 8)[0] || {}).path;
  eq(top('bold'), '/category/bold-fonts/', 'live: "bold" opens the bold fonts generator');
  ok(S.search(en, 'heart', 8).some((e) => e.path === '/library/heart-symbols/'),
    'live: "heart" lists the heart symbol collection');
  ok(S.search(en, 'bubble', 8).some((e) => e.path === '/printables/bubble-letters/'),
    'live: "bubble" lists the bubble letters printables hub');
  // Three spellings that reached no page: the common "kamoji" and the plurals
  // of kaomoji, which the word-prefix matcher could not see (2,281 Google
  // impressions in July 2026 arrived on exactly these words).
  const kaomoji = (q) => S.search(en, q, 8).some((e) => /kaomoji/.test(e.path));
  ok(kaomoji('kaomoji'), 'live: "kaomoji" finds a kaomoji page');
  ok(kaomoji('kamoji'), 'live: "kamoji" finds a kaomoji page');
  ok(kaomoji('kamojis'), 'live: "kamojis" finds a kaomoji page');
  ok(kaomoji('kaomojis'), 'live: "kaomojis" finds a kaomoji page');
  ok(kaomoji('sad kamoji'), 'live: "sad kamoji" finds a kaomoji page');
  eq(S.search(en, 'zzzs', 8).length, 0, 'live: a plural fallback does not invent matches for nonsense');
  eq(top('bold'), '/category/bold-fonts/', 'live: the plural fallback leaves an exact match on top');
}

/* ---- the live indexes answer the queries visitors actually type -------- */
// Each query below reached the site from Google in November or December 2026
// and got an empty list from search(), because no page holds every word.

{
  const load = (l) => S.prepare(JSON.parse(fs.readFileSync(path.join(INDEX_DIR, `${l}.json`), 'utf8')).pages);
  const enRows = load('en');
  const extras = enRows.map((x) => Object.assign({}, x, { extra: true }));
  const box = (l, q) => {
    const own = l === 'en' ? enRows : load(l);
    return S.suggest(own, l === 'en' ? null : extras, q);
  };
  // In the first three rather than first: a page added later may rightly
  // outrank these, and this whole-tree test should not go red for it.
  const top3 = (l, q) => box(l, q).results.slice(0, 3).map((e) => e.path);
  const lists = (l, q, p, label) => ok(top3(l, q).includes(p), `${label} (got ${JSON.stringify(top3(l, q))})`);

  lists('id', 'tanda love', '/id/library/simbol-love/', 'live: "tanda love" lists the love symbols page');
  lists('id', 'ganti nama tiktok', '/id/usecase/nama-tiktok-keren/', 'live: "ganti nama tiktok" lists the TikTok names page');
  lists('en', 'vertical font generator', '/usecase/vertical-text/', 'live: "vertical font generator" lists the vertical text tool');
  lists('es', 'letras en diferentes idiomas', '/es/letras-en-otros-idiomas/',
    'live: "letras en diferentes idiomas" lists the letters-in-other-languages page');
  lists('zh-tw', '傳說對決特殊字體', '/zh-tw/usecase/chuanshuo-duijue-mingzi-fuhao/',
    'live: an Arena of Valor query written without spaces lists the Arena of Valor names page');
  eq(box('en', 'qzxjvk').results, [], 'live: nonsense still gets an empty list, so its no-results row is still sent');

  // The second pass never touches a list the first pass already fills.
  const kept = [];
  for (const [l, q] of [['en', 'bold'], ['en', 'heart'], ['en', 'sad kamoji'], ['en', 'cursive'],
    ['id', 'simbol love'], ['id', 'nama ff'], ['es', 'letras'], ['zh-tw', '特殊符號']]) {
    const own = l === 'en' ? enRows : load(l);
    const strict = S.search(own, q, 8);
    const merged = strict.length >= 8 || l === 'en' ? strict : strict.concat(S.search(extras, q, 8 - strict.length));
    const got = box(l, q);
    if (!merged.length || got.match !== 'all_words'
      || JSON.stringify(got.results.map((e) => e.path)) !== JSON.stringify(merged.map((e) => e.path))) kept.push(`${l}: ${q}`);
  }
  eq(kept, [], 'live: a query some page fully matches keeps exactly the list it had');

  const buried = [['es', 'letras'], ['de', 'Schrift'], ['ko', '글씨체'], ['ko', '변환'], ['it', 'copiare'], ['ko', '글꼴 변환']]
    .filter(([l, q]) => !top3(l, q).includes(`/${l}/`)).map(([l, q]) => `${l}: ${q}`);
  eq(buried, [], 'live: a locale homepage still lists near the top for its own head words');
}

/* ---- the box's keys ----------------------------------------------------- */

// attach() on a minimal fake DOM, typed into and keyed like the real box.
async function box(query) {
  const listeners = {};
  let items = [];
  const list = {
    hidden: true,
    set innerHTML(html) {
      items = (html.match(/class="site-search-item"/g) || []).map((_, i) => ({
        id: 'siteSearchOpt' + i, selected: false, scrollIntoView() {},
        setAttribute(n, v) { if (n === 'aria-selected') this.selected = v === 'true'; }
      }));
    },
    setAttribute() {}, addEventListener() {},
    querySelectorAll: () => items
  };
  const input = {
    value: '', dataset: {},
    parentNode: { appendChild() {}, contains: () => true },
    setAttribute() {}, removeAttribute() {},
    addEventListener: (type, fn) => { listeners[type] = fn; }
  };
  const win = { location: { href: '' } };
  const doc = { createElement: () => list, addEventListener() {}, activeElement: null };
  const fetchRows = async () => ({ ok: true, json: async () => ({ pages: rows }) });
  new Function('window', 'document', 'fetch', fs.readFileSync(path.join(__dirname, 'site-search.js'), 'utf8'))(win, doc, fetchRows);
  win.UTGSiteSearch.attach(input, { locale: 'en' });
  input.value = query;
  listeners.input();
  await new Promise((r) => setTimeout(r, 0));
  return {
    win, list, input,
    key: (key, extra) => listeners.keydown(Object.assign({ key, preventDefault() {} }, extra)),
    selected: () => items.findIndex((i) => i.selected),
    count: () => items.length
  };
}

(async function () {
{
  const b = await box('heart');
  b.key('ArrowDown', { isComposing: true, keyCode: 229 });
  eq(b.selected(), -1, 'IME: an arrow used by the input method does not move the selection');
  b.key('Enter', { isComposing: true, keyCode: 229 });
  b.key('Enter', { keyCode: 229 });
  eq(b.win.location.href, '', 'IME: the Enter that confirms a conversion does not navigate');
  b.key('Enter', {});
  ok(b.win.location.href, 'a plain Enter still opens the first result');
}
{
  const b = await box('bubble');
  ok(b.count() > 2, 'the fixture query lists several pages');
  b.key('ArrowUp');
  eq(b.selected(), b.count() - 1, 'the first ArrowUp selects the last result');
}
{
  const b = await box('heart');
  b.key('Escape');
  ok(b.list.hidden, 'Escape closes the list');
  b.key('Enter');
  eq(b.win.location.href, '', 'Enter after Escape does not navigate');
}
/* BOXTESTS */

/* ---- report ------------------------------------------------------------ */

if (failures.length) {
  console.error(`siteSearch.test.js: ${failures.length} FAILED, ${pass} passed\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log(`siteSearch.test.js: all ${pass} assertions passed (${checked} index rows checked)`);
})();
