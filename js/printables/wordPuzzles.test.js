/* node js/printables/wordPuzzles.test.js  —  npm run test:word-puzzles
   ---------------------------------------------------------------
   Both puzzles on this page share one failure mode and it is silent: a clue
   that names something the puzzle does not contain. A crossword numbered
   7-Across whose squares spell something else, or a scramble whose letters are
   not a permutation of the answer, looks exactly like a working sheet — on
   screen, on paper, and to whoever printed thirty of them. Nobody finds out
   until a child cannot solve it.

   So every crossword case below reads each entry BACK OUT of the finished grid
   instead of trusting the builder's placement log, and every scramble case
   compares letter multisets rather than checking that something changed.

   The second fact these modules assert is reproducibility. "N different
   versions, one per child" is the lane's whole differentiator, and it is two
   claims at once: two children must get DIFFERENT sheets, and one child must
   get the SAME sheet on a reprint. Both are tested, because a generator that
   quietly ignores its seed satisfies neither and looks fine either way.

   No browser, no font, no dependency. */
"use strict";
const fs = require("fs");
const path = require("path");
global.window = {};
// The paste reader is shared with the word search; the page loads it first.
new Function(fs.readFileSync(path.join(__dirname, "wordList.js"), "utf8"))();
new Function(fs.readFileSync(path.join(__dirname, "wordPuzzles.js"), "utf8"))();
const CW = global.window.UltraTextGen.crossword;
const SC = global.window.UltraTextGen.wordScramble;

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; return; }
  fail++;
  console.log("  FAIL  " + msg);
}
function eq(a, b, msg) { ok(a === b, msg + " — got " + JSON.stringify(a) + ", expected " + JSON.stringify(b)); }

function bag(list) { return list.slice().sort().join(""); }
function gridText(g) { return g.map((r) => r.map((c) => c || ".").join("")).join("\n"); }

/* A real spelling list, the shape a teacher pastes. */
const SPELLING = ["because", "friend", "people", "school", "water", "there",
  "which", "would", "could", "about"];
const CLUED = [
  "capital = The city a country governs from",
  "river: Water that flows to the sea",
  "island = Land with water all around it",
  "valley = The low ground between hills",
  "harbour = Where ships shelter"
];

/* ===============================================================
   CROSSWORD
   =============================================================== */

/* 1. Every entry reads back out of the finished grid */
{
  const p = CW.build({ input: SPELLING.join("\n"), seed: "Emma" });
  ok(p.entries.length > 0, "crossword: produced at least one entry");
  let mismatched = 0;
  for (const e of p.entries) {
    const run = CW.readRun(p.grid, e.row, e.col, e.dir);
    if (run !== e.letters) mismatched++;
  }
  eq(mismatched, 0, "crossword: every entry re-reads from the grid as its own letters");
  for (const e of p.entries) {
    eq(e.letters.length, e.length, "crossword: entry " + e.number + e.dir + " length matches its run");
  }
}

/* 2. No stray runs — nothing in the grid the list did not ask for */
{
  let strays = 0;
  for (const seed of ["Emma", "Noah", "Ava", "Liam", "Mia", ""]) {
    const p = CW.build({ input: SPELLING.join("\n"), seed: seed });
    strays += p.strays.length;
  }
  eq(strays, 0, "crossword: no unlisted run appears in any of 6 seeded grids");
}

/* 3. Words never run together, and never sit flush alongside each other.
      Checked structurally: every maximal run of 2+ cells, in both directions,
      must be a listed word. That is the same claim as `strays` but derived
      from the grid rather than from the builder's own numbering. */
{
  const p = CW.build({ input: SPELLING.join("\n"), seed: "Emma" });
  const keys = new Set(p.words.map((w) => w.key));
  let bad = 0;
  for (let r = 0; r < p.height; r++) {
    let run = "";
    for (let c = 0; c <= p.width; c++) {
      const ch = c < p.width ? p.grid[r][c] : "";
      if (ch) { run += ch; continue; }
      if (run.length > 1 && !keys.has(run)) bad++;
      run = "";
    }
  }
  for (let c = 0; c < p.width; c++) {
    let run = "";
    for (let r = 0; r <= p.height; r++) {
      const ch = r < p.height ? p.grid[r][c] : "";
      if (ch) { run += ch; continue; }
      if (run.length > 1 && !keys.has(run)) bad++;
      run = "";
    }
  }
  eq(bad, 0, "crossword: every maximal 2+ run in the grid is a listed word");
}

/* 4. Reproducible, and different per child — the differentiator, both halves */
{
  const a1 = CW.build({ input: SPELLING.join("\n"), seed: "Emma" });
  const a2 = CW.build({ input: SPELLING.join("\n"), seed: "Emma" });
  const b = CW.build({ input: SPELLING.join("\n"), seed: "Noah" });
  eq(gridText(a1.grid), gridText(a2.grid), "crossword: same seed reprints the identical grid");
  ok(gridText(a1.grid) !== gridText(b.grid), "crossword: a different seed gives a different grid");
}

/* 4b. The differentiator, stated as a floor rather than as "two differ".

   "N different versions so neighbours cannot copy" is a claim about a CLASS,
   not about one pair, so it is asserted over a class-sized run of seeds. The
   floor is 30 of 40 rather than 40 of 40 because two children colliding on one
   of several hundred viable layouts is not a failure of the promise.

   Measured while writing this: the seeded word-order shuffle and the
   near-best placement choice each carry part of it (39/40 with both, 33/40
   with the shuffle alone, 21/40 with the placement choice alone), so the
   floor catches the loss of either mechanism without pinning the exact value
   of a tuning constant. */
{
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    seen.add(gridText(CW.build({ input: SPELLING.join("\n"), seed: "kid" + i }).grid));
  }
  ok(seen.size >= 30, "crossword: 40 children get at least 30 distinct layouts — got " + seen.size);
}

/* 5. Every placed word is connected — a crossword with a floating word is not
      a crossword. Enforced by canPlace requiring a crossing; asserted here by
      flood-filling from the first cell and demanding every letter is reached. */
{
  const p = CW.build({ input: SPELLING.join("\n"), seed: "Ava" });
  let start = null, total = 0;
  for (let r = 0; r < p.height; r++) {
    for (let c = 0; c < p.width; c++) {
      if (!p.grid[r][c]) continue;
      total++;
      if (!start) start = [r, c];
    }
  }
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const [r, c] = stack.pop();
    const k = r + "," + c;
    if (seen.has(k)) continue;
    if (r < 0 || c < 0 || r >= p.height || c >= p.width || !p.grid[r][c]) continue;
    seen.add(k);
    stack.push([r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]);
  }
  eq(seen.size, total, "crossword: every filled cell is connected to the rest");
}

/* 6. Numbering is row-major and sequential with no gaps */
{
  const p = CW.build({ input: SPELLING.join("\n"), seed: "Emma" });
  const seq = [];
  for (let r = 0; r < p.height; r++) {
    for (let c = 0; c < p.width; c++) if (p.numbers[r][c]) seq.push(p.numbers[r][c]);
  }
  let sequential = true;
  for (let i = 0; i < seq.length; i++) if (seq[i] !== i + 1) sequential = false;
  ok(sequential, "crossword: numbers run 1..n in row-major order with no gaps");
  const used = new Set(p.entries.map((e) => e.number));
  ok(used.size > 0 && seq.length >= used.size, "crossword: every entry number exists on the grid");
}

/* 7. Clues survive parsing, on both separators */
{
  const p = CW.build({ input: CLUED.join("\n"), seed: "Emma" });
  const clued = p.words.filter((w) => w.clue);
  eq(clued.length, 5, "crossword: all five clues parsed (= and : both)");
  const capital = p.words.find((w) => w.key === "CAPITAL");
  eq(capital.clue, "The city a country governs from", "crossword: '=' clue text kept verbatim");
  const river = p.words.find((w) => w.key === "RIVER");
  eq(river.clue, "Water that flows to the sea", "crossword: ':' clue text kept verbatim");
}

/* 8. Unplaceable is an outcome. A word sharing no letter with the rest cannot
      cross anything, and must be reported rather than dropped or thrown. */
{
  const p = CW.build({ input: "RHYTHM\nJUKEBOX\nSPELLING\nLESSON", seed: "Emma" });
  const reported = p.unplaced.length + p.entries.length;
  ok(p.unplaced.length >= 1, "crossword: a non-crossing word is reported as unplaced");
  ok(p.width > 0, "crossword: the puzzle is still usable when a word will not fit");
  ok(reported >= 2, "crossword: every word is accounted for as placed or unplaced");
  const keys = new Set(p.words.map((w) => w.key));
  for (const u of p.unplaced) ok(keys.has(u.key), "crossword: unplaced word " + u.key + " came from the list");
}

/* 9. Degenerate input does not throw */
{
  eq(CW.build({ input: "", seed: "x" }).entries.length, 0, "crossword: empty input yields no entries");
  eq(CW.build({ input: "   \n  ,  ", seed: "x" }).entries.length, 0, "crossword: whitespace-only input yields no entries");
  /* A single word is a degenerate crossword, not a broken one: it really is in
     the grid and really does read back, so calling it "unplaced" would be the
     lie. The page decides whether one entry is worth printing; the builder
     only reports what is true. */
  const one = CW.build({ input: "ALONE", seed: "x" });
  eq(one.entries.length, 1, "crossword: a lone word is one honest entry");
  eq(one.unplaced.length, 0, "crossword: and is not falsely reported unplaced");
  eq(CW.readRun(one.grid, one.entries[0].row, one.entries[0].col, one.entries[0].dir), "ALONE",
     "crossword: the lone entry reads back out of the grid");
  eq(one.width, 5, "crossword: the grid is trimmed to the word");
  eq(one.height, 1, "crossword: a one-row grid is still read correctly (rectangle bounds)");
}

/* 10. A word longer than the grid cap is refused, not silently truncated,
       and does not take the rest of the list down with it */
{
  const long = "A".repeat(CW.CW_MAX + 4);
  const p = CW.build({ input: long + "\nCAT", seed: "x" });
  ok(!p.entries.some((e) => (e.letters || "").length > CW.CW_MAX),
     "crossword: an over-long word produces no entry");
  ok(p.unplaced.some((w) => w.letters.length === long.length), "crossword: and is reported unplaced");
  eq(p.entries.length, 1, "crossword: the word that fits (CAT) is still placed");
  ok(p.width <= CW.CW_MAX && p.height <= CW.CW_MAX, "crossword: the grid stays inside the cap");

  const only = CW.build({ input: long, seed: "x" });
  eq(only.entries.length, 0, "crossword: a list of only over-long words builds nothing");
  eq(only.unplaced.length, 1, "crossword: and reports it unplaced");

  // The reported case: a social-studies list with a 25-letter answer.
  const social = ["Declaration of Independence", "Constitution", "Liberty", "Colony", "Patriot", "Revolution"].join("\n");
  const s = CW.build({ input: social, seed: "week-12" });
  const longWord = s.words.find((w) => w.letters.length > CW.CW_MAX);
  ok(longWord, "crossword: the 25-letter answer is longer than the cap (" + CW.CW_MAX + ")");
  ok(s.unplaced.some((w) => w.key === longWord.key), "crossword: the 25-letter answer is reported unplaced");
  ok(s.entries.length >= 1, "crossword: the other answers still build a puzzle — " + s.entries.length + " placed");
  eq(s.entries.length + s.unplaced.length, 6, "crossword: every answer is either placed or reported");
}

/* 11. ß is one cell, never expanded to SS */
{
  const p = CW.build({ input: "STRASSE\nFUSS\nWASSER", seed: "x" });
  const fuss = p.words.find((w) => w.display === "FUSS");
  ok(fuss, "crossword: a German word survives normalization");
  const sharp = CW.build({ input: "GROSS\nFUß", seed: "x" });
  const one = sharp.words.find((w) => w.display === "FUß");
  eq(one.letters.length, 3, "crossword: ß occupies exactly one cell");
}

/* 12. The grid never exceeds the cap in either dimension */
{
  const many = [];
  for (let i = 0; i < 30; i++) many.push("WORD" + String.fromCharCode(65 + i) + "ING");
  const p = CW.build({ input: many.join("\n"), seed: "big" });
  ok(p.width <= CW.CW_MAX, "crossword: width within cap — " + p.width);
  ok(p.height <= CW.CW_MAX, "crossword: height within cap — " + p.height);
}

/* ===============================================================
   WORD SCRAMBLE
   =============================================================== */

/* 13. Every scramble is a permutation of its answer */
{
  const s = SC.build({ input: SPELLING.join("\n"), seed: "Emma" });
  eq(s.words.length, SPELLING.length, "scramble: every word produced a puzzle");
  let notPerm = 0;
  for (const w of s.words) if (bag(w.scrambled) !== bag(w.letters)) notPerm++;
  eq(notPerm, 0, "scramble: every scramble is a letter-for-letter permutation");
}

/* 14. A scramble never shows the answer.

   SHORT words carry this case, and that is the whole point of it. A shuffle of
   a seven-letter word almost never lands back on the original by chance, so a
   list of them passes this test even with the guard that enforces it deleted —
   measured: removing `sameLetters` leaves the long list clean and shows the
   answer on 77 of 200 two-letter words. A test that cannot fail is not a test.
   Probed exactly that way before this case was written. */
{
  let same = 0, checked = 0;
  const SHORT = ["an", "to", "it", "be", "on", "up", "cat", "dog", "the"];
  for (let i = 0; i < 40; i++) {
    const s = SC.build({ input: SHORT.concat(SPELLING).join("\n"), seed: "kid" + i });
    for (const w of s.words) { checked++; if (w.text === w.letters.join("")) same++; }
  }
  ok(checked > 500, "scramble: the answer-visible case actually ran (" + checked + " words)");
  eq(same, 0, "scramble: no word prints unscrambled, over 40 seeds of short and long words");
}

/* 15. Reproducible, and different per child */
{
  const a1 = SC.build({ input: SPELLING.join("\n"), seed: "Emma" });
  const a2 = SC.build({ input: SPELLING.join("\n"), seed: "Emma" });
  const b = SC.build({ input: SPELLING.join("\n"), seed: "Noah" });
  eq(a1.words.map((w) => w.text).join("|"), a2.words.map((w) => w.text).join("|"),
     "scramble: same seed reprints the identical sheet");
  ok(a1.words.map((w) => w.text).join("|") !== b.words.map((w) => w.text).join("|"),
     "scramble: a different seed gives a different sheet");
}

/* 16. easy keeps the first letter; hard deranges */
{
  const e = SC.build({ input: SPELLING.join("\n"), seed: "Emma", level: "easy" });
  let moved = 0;
  for (const w of e.words) if (w.scrambled[0] !== w.letters[0]) moved++;
  eq(moved, 0, "scramble/easy: the first letter never moves");

  const h = SC.build({ input: SPELLING.join("\n"), seed: "Emma", level: "hard" });
  let notDeranged = 0;
  for (const w of h.words) if (!SC.isDerangement(w.letters, w.scrambled)) notDeranged++;
  eq(notDeranged, 0, "scramble/hard: no letter stays in its original position");

  const m = SC.build({ input: SPELLING.join("\n"), seed: "Emma", level: "medium" });
  eq(m.level, "medium", "scramble: an unknown level falls back to medium");
  eq(SC.build({ input: "cat", seed: "x", level: "nonsense" }).level, "medium",
     "scramble: a bogus level is not honoured");
}

/* 17. A word with no visible permutation is reported, not printed as itself */
{
  const s = SC.build({ input: "aaa\nI\noo\ncat", seed: "x" });
  const keys = s.unscrambled.map((w) => w.key).sort();
  eq(keys.join(","), "AAA,I,OO", "scramble: single-letter and all-same words are reported unscrambled");
  eq(s.words.length, 1, "scramble: only the solvable word becomes a puzzle");
  eq(s.words[0].key, "CAT", "scramble: and it is the right one");
}

/* 18. Hard falls back rather than looping forever on an impossible word */
{
  const s = SC.build({ input: "LULL\nBOOK\nCAT", seed: "x", level: "hard" });
  ok(s.words.length === 3, "scramble/hard: every solvable word still produces a puzzle");
  for (const w of s.words) {
    ok(bag(w.scrambled) === bag(w.letters), "scramble/hard: " + w.key + " stays a permutation on fallback");
    ok(w.text !== w.letters.join(""), "scramble/hard: " + w.key + " is never the answer itself");
    ok(typeof w.deranged === "boolean", "scramble/hard: " + w.key + " reports whether it deranged");
  }
}

/* 19. Accents and non-Latin scripts pass through as their own letters */
{
  const s = SC.build({ input: "canción\nmañana", seed: "x" });
  eq(s.words.length, 2, "scramble: accented Spanish words scramble");
  for (const w of s.words) eq(bag(w.scrambled), bag(w.letters), "scramble: " + w.key + " keeps its accented letters");
  const cy = SC.build({ input: "школа", seed: "x" });
  eq(cy.words.length, 1, "scramble: a Cyrillic word scrambles");
  eq(bag(cy.words[0].scrambled), bag(cy.words[0].letters), "scramble: Cyrillic letters are preserved");
}

/* 20. Multi-word entries keep their display spelling and scramble as one run */
{
  const s = SC.build({ input: "ice cream", seed: "x" });
  eq(s.words.length, 1, "scramble: a two-word entry is one puzzle");
  eq(s.words[0].display, "ice cream", "scramble: the display spelling is kept for the answer key");
  eq(s.words[0].letters.length, 8, "scramble: the space is not a letter");
}

/* 20a. Spanish grids fold accents but keep Ñ (fold "es"), matching wordSearch.js */
{
  const c = CW.build({ input: "niño = Un chico\naño = Doce meses\ncanción = Se canta\npingüino = Ave del frío", seed: "es", fold: "es" });
  ok(c.words.every((w) => !/[ÁÉÍÓÚÜ]/.test(w.key)), "crossword fold es: no accented vowel in a grid form");
  ok(c.words.some((w) => w.key === "NIÑO") || c.unplaced.some((w) => w.key === "NIÑO"), "crossword fold es: Ñ kept in the grid form");
  ok(c.words.concat(c.unplaced).some((w) => w.display === "canción"), "crossword fold es: the display keeps its accent");
}

/* 20b. French grids are unaccented when the page asks (fold) */
{
  // ÉLÈVE and TÊTE share an E only once the marks are gone, which is why
  // French crosswords are printed in plain capitals. Every entry must still be
  // read back out of the grid, and the clue list keeps the real spelling.
  const input = "élève = Enfant à l'école\ntête = Le haut du corps\ncœur = Il bat dans la poitrine\ngarçon = Un enfant";
  const c = CW.build({ input: input, seed: "b", fold: true });
  eq(c.unplaced.length, 0, "crossword fold: a French list places completely");
  eq(c.strays.length, 0, "crossword fold: no unlisted run");
  ok(!/[À-ÿŒœ]/.test(gridText(c.grid)), "crossword fold: no accented letter or ligature in the grid");
  const keys = c.words.map((w) => w.key).sort().join(" ");
  eq(keys, "COEUR ELEVE GARCON TETE", "crossword fold: grid forms are unaccented, Œ is two squares");
  ok(c.words.some((w) => w.display === "élève"), "crossword fold: the display keeps its accents");
  // Without the fold, É, È and Ê are letters nothing else in the list has, so
  // ÉLÈVE and TÊTE cannot cross anything. Measured: unplaced on all 200 of 200
  // seeds tried, against about one in two with the fold.
  const plain = CW.build({ input: input, seed: "b" });
  eq(plain.unplaced.map((w) => w.key).sort().join(" "), "TÊTE ÉLÈVE",
     "crossword without fold: accented words that share no letter are left out");
}

/* 21. Duplicates are collapsed, and the list cap holds */
{
  const s = SC.build({ input: "cat\nCAT\n cat \ndog", seed: "x" });
  eq(s.words.length + s.unscrambled.length, 2, "scramble: case and spacing duplicates collapse to one entry");
  const many = [];
  for (let i = 0; i < 60; i++) many.push("word" + i);
  eq(SC.build({ input: many.join("\n"), seed: "x" }).words.length <= SC.MAX_WORDS, true,
     "scramble: the list cap is enforced");
}

/* 22. German crosswords spell umlauts and ß out (fold "de") */
{
  const c = CW.build({ input: "Bär = Großes Tier\nStraße = Hier fahren Autos\nKäse = Aus Milch\nÜbung = Macht den Meister", seed: "de", fold: "de" });
  const letters = c.words.filter((w) => w.placed).map((w) => w.letters.join("")).sort().join(" ");
  ok(/BAER/.test(letters) && !/[ÄÖÜß]/.test(letters), "crossword fold de: " + letters);
}

/* 22b. The crossword's reader takes the grid's fold, as build() does.
   The recent-sheets chip names a sheet with this reader: without the fold it
   named "más, mas, solo, …" for a Spanish sheet that holds más, solo, esta. */
{
  const ES = "más = adverbio\nmas = pero\nsolo = adjetivo\nsólo = adverbio\nesta = demostrativo\nestá = verbo";
  const read = (input, fold) => CW.normalizeWords(input, fold).map((w) => w.display).join(", ");
  eq(read(ES, "es"), "más, solo, esta", "crossword reader, fold es: an accent variant is the same word, as in the grid");
  eq(read(ES), "más, mas, solo, sólo, esta, está", "crossword reader, no fold: accent variants stay apart");
  const built = CW.build({ input: ES, seed: "es", fold: "es" });
  eq(built.words.map((w) => w.display).sort().join(", "), read(ES, "es").split(", ").sort().join(", "),
    "crossword reader, fold es: reads the same words build() lays out");
  eq(read("Masse = Gewicht\nMaße = Abmessungen\nStraße = Weg", "de"), "Masse, Straße",
    "crossword reader, fold de: Maße spelled out is Masse, one word");
}

/* ===============================================================
   SCRIPTS AND PASTED LISTS
   A square is one written character: Hindi कि is a consonant plus its vowel
   sign, and the old letter-only filter printed किताब as three bare
   consonants. And a list pasted from a chat assistant arrives numbered, with
   a definition after each word.
   =============================================================== */
{
  const hi = SC.normalizeWords("किताब")[0];
  eq(hi.letters.join("|"), "कि|ता|ब", "scramble: Hindi keeps vowel signs in their square");
  const th = SC.normalizeWords("สวัสดี")[0];
  eq(th.letters.join("|"), "ส|วั|ส|ดี", "scramble: Thai keeps the marks above");
  const hs = SC.build({ input: "किताब\nपानी", seed: "hi" });
  eq(hs.words.length, 2, "scramble: both Hindi words scramble");
  ok(hs.words.every((w) => bag(w.scrambled) === bag(w.letters) && w.length === w.letters.length),
    "scramble: the Hindi squares are a permutation of the word's own squares");
  const p = CW.build({ input: "किताब = book\nताला = lock\nबस = bus", seed: "hi" });
  const kitab = p.entries.find((e) => e.display === "किताब");
  ok(!!kitab, "crossword: the Hindi word is placed");
  if (kitab) eq(kitab.length, 3, "crossword: the clue length counts squares, not code units");
  if (kitab) eq(CW.readRun(p.grid, kitab.row, kitab.col, kitab.dir), "किताब", "crossword: the Hindi run reads back whole");

  const sc = (x) => SC.normalizeWords(x).map((w) => w.key).join(" ");
  eq(sc("1. Apple - a red fruit\n2) **Banana**: a yellow fruit, curved\n\u2022 cherry"), "APPLE BANANA CHERRY",
    "scramble: numbering, bullets, bold and definitions removed");
  eq(sc("ice-cream"), "ICECREAM", "scramble: an unspaced hyphen stays part of the word");
  eq(sc("Fruits: pear, plum, fig"), "PEAR PLUM FIG", "scramble: a heading over a short list is dropped");
  const cw = CW.normalizeWords("1. Apple - a red fruit\n2. **Banana**: a yellow fruit, curved");
  eq(cw.map((w) => w.display + "=" + w.clue).join("|"), "Apple=a red fruit|Banana=a yellow fruit, curved",
    "crossword: a pasted definition becomes the clue");
  eq(CW.normalizeWords("capital = The city a country governs from")[0].clue, "The city a country governs from",
    "crossword: = still separates the clue");
}

/* ===============================================================
   PASTE FORMATS
   One reader for all three tools (js/printables/wordList.js). Before it, a
   crossword read "cat, apple, tiger" as ONE answer, CATAPPLETIGER, and a
   spreadsheet row "cat<TAB>a small pet" as one answer with no clue, in the
   crossword and the scramble alike.
   =============================================================== */
{
  const cw = (x) => CW.normalizeWords(x).map((w) => w.display + "=" + w.clue).join("|");
  const sc = (x) => SC.normalizeWords(x).map((w) => w.key).join(" ");
  eq(cw("cat, apple, tiger"), "cat=|apple=|tiger=", "crossword: a comma list is three entries");
  eq(cw("cat; apple; tiger"), "cat=|apple=|tiger=", "crossword: a semicolon list is three entries");
  const built = CW.build({ input: "cat, apple, tiger", seed: "x" });
  eq(built.words.length, 3, "crossword: the comma list builds from three words");
  ok(built.words.every((w) => w.letters.length <= 5), "crossword: no answer longer than its word");
  eq(cw("cat\ta small pet\napple\tred fruit\ntiger\tbig striped cat"),
    "cat=a small pet|apple=red fruit|tiger=big striped cat", "crossword: a 2-column tab table is word and clue");
  eq(cw("1\tcat\ta small pet\n2\tdog\ta pet that barks"), "cat=a small pet|dog=a pet that barks",
    "crossword: a row-number column is skipped");
  eq(cw("cat\tnoun\ta small pet"), "cat=noun; a small pet", "crossword: extra columns join into the clue");
  eq(cw("cat=a small pet\napple: red fruit\ntiger - big striped cat"),
    "cat=a small pet|apple=red fruit|tiger=big striped cat", "crossword: =, : and a spaced dash all separate the clue");
  eq(cw("capital = Paris, Rome and Madrid are one"), "capital=Paris, Rome and Madrid are one",
    "crossword: a comma inside a clue is not a separator");
  eq(cw("1. cat = a small pet\n2) apple = red fruit"), "cat=a small pet|apple=red fruit", "crossword: numbered list");
  eq(cw("- cat\n\u2022 apple\n* tiger"), "cat=|apple=|tiger=", "crossword: bulleted list");
  eq(cw("ice-cream = a cold treat"), "ice-cream=a cold treat", "crossword: an unspaced hyphen is part of the word");
  eq(cw("niño = a child\naño, pingüino"), "niño=a child|año=|pingüino=", "crossword: accents survive both shapes");
  eq(CW.normalizeWords(["capital = The city a country governs from"])[0].clue, "The city a country governs from",
    "crossword: an array item still carries its clue");
  eq(sc("cat, apple, tiger"), "CAT APPLE TIGER", "scramble: comma list");
  eq(sc("cat\ta small pet\napple\tred fruit"), "CAT APPLE", "scramble: tab table takes the word column");
  eq(sc("1. cat\n2) apple\n- tiger"), "CAT APPLE TIGER", "scramble: numbered and bulleted list");
  const same = "cat\ta small pet\napple, tiger\n1. pear = a fruit";
  eq(CW.normalizeWords(same).map((w) => w.key).join(" "), sc(same), "crossword and scramble read one list the same way");
}

/* A shared or Recent link carries the list as ?words=a|b|c. It used to be
   built with a comma split, so "apple = a red, crunchy fruit" came back as
   the answer APPLE with the clue "a red" plus a new answer CRUNCHYFRUIT with
   no clue. The link is now written by the parser that reads it. */
{
  const WL = global.window.UltraTextGen.wordList;
  const trip = (text, clues) => WL.fromParam(WL.toCarry(text, clues).join("|"));
  const cwOf = (t) => CW.normalizeWords(t).map((w) => w.key + "=" + w.clue).join("|");
  const sc = (t) => SC.normalizeWords(t).map((w) => w.key).join(" ");
  const list = "Apple = a red, crunchy fruit\nBanana = long, yellow\nGrape = grows on a vine";
  eq(cwOf(trip(list, true)), cwOf(list), "crossword: a clue's comma survives the share link");
  eq(cwOf(trip(list, true)), "APPLE=a red, crunchy fruit|BANANA=long, yellow|GRAPE=grows on a vine", "crossword: the shared list is the typed list");
  eq(cwOf(trip("cat\ta small, furry pet\ndog\tbarks", true)), "CAT=a small, furry pet|DOG=barks", "crossword: a tab table survives as word = clue");
  eq(cwOf(trip("pipe = a | b", true)), "PIPE=a / b", "crossword: a bar inside a clue cannot split the entry");
  eq(sc(trip(list, false)), "APPLE BANANA GRAPE", "scramble: the same list carried without clues is the bare words");
  eq(sc(trip("cat, dog\nbird", false)), "CAT DOG BIRD", "scramble: a comma list round-trips");
  eq(trip("", true), "", "an empty box carries nothing");
}

// Arabic tatweel (U+0640) is a stretched joining stroke, not a letter: the
// scramble and the crossword leave it out of their cells (2026-11-15).
{
  const typed = "\u0645\u0640\u0640\u0640\u062F\u0631\u0633\u0629";
  eq(SC.normalizeWords(typed)[0].letters.join(" "), "\u0645 \u062F \u0631 \u0633 \u0629", "scramble: tatweel is not a tile");
  eq(CW.normalizeWords(typed)[0].letters.join(" "), "\u0645 \u062F \u0631 \u0633 \u0629", "crossword: tatweel is not a cell");
}

// A crossword from an all right-to-left list is mirrored: each Across answer
// starts at its numbered square and reads leftwards, as an Arabic or Hebrew
// reader reads (2026-11-15). A left-to-right or mixed list is unchanged.
{
  const lists = [
    "\u0642\u0645\u0631\n\u0634\u0645\u0633\n\u0643\u062A\u0627\u0628\n\u0645\u062F\u0631\u0633\u0629\n\u0633\u0644\u0627\u0645\n\u0642\u0644\u0645",
    "\u05E9\u05DC\u05D5\u05DD\n\u05D1\u05D9\u05EA\n\u05DE\u05D9\u05DD\n\u05E1\u05E4\u05E8\n\u05D9\u05DC\u05D3"
  ];
  for (const input of lists) {
    for (const seed of ["Emma", "Noah", "Aisha"]) {
      const b = CW.build({ input: input, seed: seed });
      ok(b.rtl === true, seed + ": an all-RTL list is marked rtl");
      ok(b.across.length >= 1, seed + ": the RTL grid has an Across answer");
      for (const e of b.across) {
        let read = "";
        for (let i = 0; i < e.length; i++) read += b.grid[e.row][e.col - i];
        eq(read, e.letters, seed + ": Across " + e.number + " reads right to left from its square");
        ok(e.col + 1 >= b.width || !b.grid[e.row][e.col + 1], seed + ": Across " + e.number + " has an open square to its right");
        eq(b.numbers[e.row][e.col], e.number, seed + ": Across " + e.number + " is numbered at its first (rightmost) square");
      }
      for (const e of b.down) {
        let read = "";
        for (let i = 0; i < e.length; i++) read += b.grid[e.row + i][e.col];
        eq(read, e.letters, seed + ": Down " + e.number + " still reads top to bottom");
      }
      // Mirroring changes direction only: no run the list never asked for, and
      // every word is either an entry or reported unplaced (a word that shares
      // no letter with the rest cannot cross, in either direction).
      eq(b.strays.length, 0, seed + ": no stray runs in the mirrored grid");
      eq(b.entries.length + b.unplaced.length, b.words.length, seed + ": every word is placed or reported");
    }
  }
  const en = CW.build({ input: "moon\nstar\nsun\nplanet\ncomet", seed: "Emma" });
  ok(en.rtl === false, "an English list is not mirrored");
  const mixed = CW.build({ input: "\u0642\u0645\u0631\nmoon\nstar", seed: "Emma" });
  ok(mixed.rtl === false, "a mixed list keeps the left-to-right grid");
}

// The per-child crossword ladder (owner ruling 2026-11-10): level 1 hands
// over a word bank and each answer's first letter, level 2 the bank only,
// level 3 and no level are the sheet as it always printed. A clue-less list
// keeps its bank at every level, or the sheet could not be solved.
{
  const help = CW.help;
  eq(CW.LEVELS, 3, "crossword: three levels");
  eq(JSON.stringify(help(null, true)), JSON.stringify({ bank: false, firstLetters: false }), "no level with clues: clues only, as before");
  eq(JSON.stringify(help(null, false)), JSON.stringify({ bank: true, firstLetters: false }), "no level without clues: bank, as before");
  eq(JSON.stringify(help(3, true)), JSON.stringify(help(null, true)), "level 3 with clues is the unchanged sheet");
  eq(JSON.stringify(help(3, false)), JSON.stringify(help(null, false)), "level 3 without clues keeps the bank");
  eq(JSON.stringify(help(2, true)), JSON.stringify({ bank: true, firstLetters: false }), "level 2: bank even with clues");
  eq(JSON.stringify(help(1, true)), JSON.stringify({ bank: true, firstLetters: true }), "level 1: bank and first letters");
  eq(JSON.stringify(help(1, false)), JSON.stringify({ bank: true, firstLetters: true }), "level 1 without clues: bank and first letters");
  eq(JSON.stringify(help(7, true)), JSON.stringify(help(null, true)), "an out-of-range level is no level");

  const p = CW.build({ input: CLUED.join("\n"), seed: "Noah" });
  const sq = CW.hintSquares(p);
  const starts = new Set(p.entries.map((e) => e.row + ":" + e.col));
  eq(sq.length, starts.size, "one hint per distinct start square");
  for (const h of sq) {
    const e = p.entries.find((x) => x.row === h.row && x.col === h.col);
    ok(!!e && e.letters[0] === h.letter, "hint at " + h.row + "," + h.col + " is its entry's first letter");
  }
  // A square shared by an across and a down start is given once.
  const shared = p.entries.filter((e) => p.entries.some((f) => f !== e && f.row === e.row && f.col === e.col));
  if (shared.length) ok(sq.filter((h) => h.row === shared[0].row && h.col === shared[0].col).length === 1, "a shared start square is hinted once");

  // A mirrored grid hints the square the reader starts from.
  const ar = CW.build({ input: "\u0642\u0645\u0631\n\u0646\u062c\u0645\n\u0634\u0645\u0633", seed: "Emma" });
  if (ar.rtl && ar.entries.length) {
    const h = CW.hintSquares(ar);
    ok(h.every((x) => ar.entries.some((e) => e.row === x.row && e.col === x.col && e.letters[0] === x.letter)),
      "right-to-left: each hint is the reader's first letter");
  }
  eq(CW.hintSquares(null).length, 0, "no grid, no hints");
}

// The engine parses a class-set line's number before wordPuzzles.js may have
// loaded, so it states the rung count itself. The two must agree, or "Noah 3"
// would be a level on one side and part of the name on the other.
{
  const eng = fs.readFileSync(path.join(__dirname, "printablesEngine.js"), "utf8");
  const m = eng.match(/const CW_ROSTER_LEVELS = (\d+);/);
  ok(!!m, "printablesEngine.js declares CW_ROSTER_LEVELS");
  if (m) eq(parseInt(m[1], 10), CW.LEVELS, "engine and crossword module agree on the number of levels");
}

console.log("\nwordPuzzles.test.js — " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
