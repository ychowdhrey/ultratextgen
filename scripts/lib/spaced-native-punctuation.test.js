'use strict';
/*
 * spaced-native-punctuation.test.js: punctuation typed against a run of
 * letters the spaced styles do not map stays against that run.
 *
 * The spaced path keeps a non-Latin run whole (spaced-native-runs.test.js),
 * but used to space the punctuation around it: "привет, друг!" came out as
 * "привет , друг !" and "こんにちは、東京。" as "こんにちは 、 東京 。".
 *
 * Run: node scripts/lib/spaced-native-punctuation.test.js
 */
const assert = require('assert');
const path = require('path');

global.window = {};
require(path.join(__dirname, '..', '..', 'styles.js'));
global.textStyles = window.textStyles;
require(path.join(__dirname, '..', '..', 'renderer.js'));
const R = window.UltraTextGenRender;
const S = window.textStyles;

const SPACED = Object.keys(S).filter((k) => {
  const s = S[k];
  return s && (s.groupSlug === 'spaced' || String(s.slug || '').endsWith('-spaced'));
});
assert.ok(SPACED.length >= 2, 'expected the spaced styles in the registry');

// Native text with punctuation passes through exactly as typed.
const AS_TYPED = [
  'привет, друг!', 'привет?!', 'Жан-Поль', '(привет)', '«привет»', 'привет\nдруг,',
  'こんにちは、東京。', '新年快乐！', '안녕하세요, 친구!',
  'عيد مبارك، صديقي!', 'שלום, חבר.', 'नमस्ते। दोस्त', 'สวัสดี!',
  'привет , друг' // spaces the user typed stay
];
let n = 0;
for (const key of SPACED) {
  for (const t of AS_TYPED) {
    const out = R.renderAny(t, S[key]);
    assert.strictEqual(out, t, `${key}: "${t}" must pass through as typed, got "${out}"`);
    n += 1;
  }
  // Mixed input: the Latin part keeps the style's spacing, the native part
  // keeps its punctuation.
  const mixed = R.renderAny('Ana, привет!', S[key]);
  assert.ok(mixed.endsWith(' привет!'), `${key}: mixed input ends "привет!", got "${mixed}"`);
  n += 1;
  // Latin punctuation is unchanged by this rule: it is still spaced.
  const latin = R.renderAny('Hi, Maya!', S[key]);
  assert.ok(/ ,/.test(latin) && / !$/.test(latin), `${key}: Latin punctuation stays spaced, got "${latin}"`);
  n += 1;
}
console.log(`spaced-native-punctuation: ${n} assertions passed across ${SPACED.length} spaced styles`);
