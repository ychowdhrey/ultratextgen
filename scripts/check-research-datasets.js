#!/usr/bin/env node
'use strict';

/**
 * check-research-datasets.js — whole-tree state gate: every research study that
 * shows its data files declares a schema.org Dataset a dataset search engine can
 * list, and every Dataset on the site carries the required name and description
 * and lists files that exist.
 *
 * The definition (what a study page is, what counts as a data file, each defect)
 * is scripts/lib/research-datasets.js. STATE, not delta: the site stood at zero
 * when this was added, and there are eight study pages, so a whole-tree read is
 * cheap and also catches a study that drifts when a later change edits its data
 * table without touching its markup.
 *
 * Usage:
 *   npm run check:research-datasets
 *   node scripts/check-research-datasets.js --root <dir>   (tests)
 *
 * Exit 0 = clean, 1 = a defect, 2 = UNKNOWN (the tree could not be listed, no
 * study page was found, or a block on a checked page does not parse).
 */

const path = require('path');
const { scanTree } = require('./lib/research-datasets.js');

const args = process.argv.slice(2);
const i = args.indexOf('--root');
const root = path.resolve(i !== -1 && args[i + 1] ? args[i + 1] : path.join(__dirname, '..'));

function main() {
  let scan;
  try {
    scan = scanTree(root);
  } catch (err) {
    console.error(`UNKNOWN: ${err.message}`);
    console.error('Nothing was checked. This is not a pass.');
    return 2;
  }
  let defects = 0;
  let unknown = 0;
  for (const r of scan.results) {
    const label = r.study ? `${r.rel} (${r.dataFiles.length} data file(s) shown, ${r.datasets} Dataset node(s))` : r.rel;
    if (!r.defects.length && !r.unknown.length) {
      console.log(`  ok   ${label}`);
      continue;
    }
    console.log(`  FAIL ${label}`);
    for (const u of r.unknown) { console.log(`       UNKNOWN ${u}`); unknown++; }
    for (const d of r.defects) { console.log(`       ${d}`); defects++; }
  }
  console.log(`\n${scan.studies} study page(s), ${scan.results.length} page(s) checked: ${defects} defect(s), ${unknown} unreadable block(s).`);
  if (unknown) {
    console.error('UNKNOWN: a JSON-LD block on a checked page does not parse, so its Dataset could not be read.');
    return 2;
  }
  if (defects) {
    console.error('Fix the markup: Google lists a dataset only with a name and a 50-5,000 character description.');
    return 1;
  }
  return 0;
}

process.exit(main());
