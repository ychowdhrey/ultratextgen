#!/usr/bin/env node
'use strict';
/* curvedText.test.js: a text-length-driven path must be long enough for wide
   characters, or SVG silently drops them. No canvas in node, so this pins the
   per-character fallback. Run: node js/curved/curvedText.test.js */
global.window = {};
require('./curvedText.js');
const C = window.UltraCurvedText;
let fail = 0;
for (const [shape, text] of [['wave', '안녕하세요'], ['ripple', 'お誕生日おめでとう'], ['wave', 'Ｈａｐｐｙ'], ['zigzag', '안녕하세요']]) {
  const fs = 180;
  const svg = C.build({ text: text, shape: shape, fontSize: fs }).svg;
  const d = svg.match(/<path id="[^"]+" d="M ([\d.]+) [\d.]+/);
  const xs = svg.match(/ d="([^"]+)"/)[1].trim().split(/[^\d.]+/).filter(Boolean).map(Number).filter((n, i) => i % 2 === 0);
  const span = xs[xs.length - 1] - Number(d[1]);
  const need = Array.from(text).length * fs;
  const ok = span >= need;
  if (!ok) fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + shape + ' ' + text + ' span=' + span + ' need>=' + need);
}
// Arch and circle paths must grow with the text at the tightest curve.
const long = 'x'.repeat(100);
for (const [shape, halfTurns] of [['arch', 1], ['valley', 1], ['circle', 2], ['circle-in', 2]]) {
  const svg = C.build({ text: 'a\n' + long, shape: shape, fontSize: 36, intensity: 1 }).svg;
  const r = Number([...svg.matchAll(/ A ([\d.]+) /g)].pop()[1]); // last (innermost) line
  const need = long.length * 36 * 0.62;
  const ok = halfTurns * Math.PI * r >= need;
  if (!ok) fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + shape + ' inner length=' + Math.round(halfTurns * Math.PI * r) + ' need>=' + need);
}
// Fan and Twist draw unit by unit from the left: Hebrew goes in reverse, and an
// Arabic word stays whole so its letters join. Latin is untouched.
for (const shape of ['fan', 'twist']) {
  for (const [text, want] of [
    ['Ab c', ['A', 'b', ' ', 'c']],
    ['שלום', ['ם', 'ו', 'ל', 'ש']],
    ['مرحبا بكم', ['بكم', ' ', 'مرحبا']],
    ['שלום New York 25', ['N', 'e', 'w', ' ', 'Y', 'o', 'r', 'k', ' ', '2', '5', ' ', 'ם', 'ו', 'ל', 'ש']],
    // Brackets carry direction="rtl", which draws each one mirrored.
    ['שלום (Bob) 25', ['2', '5', ' ', ')', 'B', 'o', 'b', '(', ' ', 'ם', 'ו', 'ל', 'ש']],
    ['Hi שלום!', ['H', 'i', ' ', 'ם', 'ו', 'ל', 'ש', '!']],
    ['שלום 50%', ['5', '0', '%', ' ', 'ם', 'ו', 'ל', 'ש']],
    ['שלום $5', ['$', '5', ' ', 'ם', 'ו', 'ל', 'ש']],
  ]) {
    const got = [...C.build({ text: text, shape: shape, fontSize: 36 }).svg.matchAll(/>([^<]*)<\/text>/g)].map((m) => m[1]);
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) fail++;
    console.log((ok ? 'PASS ' : 'FAIL ') + shape + ' ' + text + ' drawn=' + JSON.stringify(got));
  }
}
process.exit(fail ? 1 : 0);
