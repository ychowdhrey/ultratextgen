/* Run: npm run test:repeat-strings
   A localised repeat page falls back to English for any key it leaves out, so
   a missing one is silent. This reads the controller's default keys, shape ids
   and divider ids and fails when a localised page does not cover them. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const ROOT = path.join(__dirname, "..", "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const window = {};
["js/scroll/scrollData.js", "js/scroll/scrollBuilders.js", "js/repeat/repeatData.js", "js/repeat/repeatShapes.js"]
  .forEach((p) => vm.runInNewContext(read(p), { window }));

const block = read("js/repeat/repeatPageController.js").match(/const T = Object\.assign\(\{([\s\S]*?)\}, OWN\);/);
assert(block, "default string table not found in the controller");
const keys = [...block[1].matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]);
assert(keys.includes("copy") && keys.includes("output"), "default keys not parsed");

const dividers = window.UTG_SCROLL_DATA.DIVIDERS;
const namedDividers = Object.values(dividers).flat().filter((d) => /[A-Za-z]/.test(d.label));
const placeholders = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join();
const defaults = Object.fromEntries([...block[1].matchAll(/^ {4}(\w+): (".*"),?/gm)].map((m) => [m[1], JSON.parse(m[2].replace(/,$/, ""))]));

["kk/matin-qaitalau/index.html"].forEach((page) => {
  const script = read(page).match(/window\.UTG_REPEAT_I18N = (\{[\s\S]*?\});\s*<\/script>/);
  assert(script, page + ": no UTG_REPEAT_I18N");
  const own = JSON.parse(script[1]);
  keys.forEach((k) => assert(own[k] != null, page + ": missing string " + k));
  Object.keys(defaults).forEach((k) => assert.strictEqual(placeholders(own[k]), placeholders(defaults[k]), page + ": placeholders differ in " + k));
  window.UTG_REPEAT_SHAPES.SHAPES.forEach((s) => assert(own.shapes[s.id] && own.shapes[s.id].label && own.shapes[s.id].description, page + ": missing shape " + s.id));
  Object.keys(dividers).forEach((t) => assert(own.dividerTabs[t], page + ": missing divider tab " + t));
  namedDividers.forEach((d) => assert(own.dividerLabels[d.id], page + ": missing divider label " + d.id));
});
console.log("repeat strings: ok (" + keys.length + " keys)");
