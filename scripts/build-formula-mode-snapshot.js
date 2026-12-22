#!/usr/bin/env node
/* build-formula-mode-snapshot.js — record what every style renders on every
   page that loads renderer.js, so renderer.case.test.js can prove formula
   mode (window.UTG_FORMULA_MODE) leaves every style's own output unchanged:
   byte-identical on the pages that do not opt in, and on the cards of the two
   pages that do.

   Usage:
     node scripts/build-formula-mode-snapshot.js --ref <git ref>   # write the fixture from a ref's renderer.js and styles.js
     node scripts/build-formula-mode-snapshot.js --diff <git ref>  # print every style and input whose output differs from the ref

   The fixture holds one sha256 per page group (lang | data-case-policy) over
   every registry style and the whole corpus. Regenerate it only when a
   style's output is meant to change, and say so in the PR. */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ROOT, loadRenderer } = require('./lib/case-policy-harness');
const {
  FIXTURE, DIGEST_CORPUS, sha, listRendererPages, renderAll, environments,
} = require('./lib/formula-mode-pages');

function show(ref, file) {
  return execFileSync('git', ['show', `${ref}:${file}`], { cwd: ROOT, encoding: 'utf8' });
}

// The renderer and registry as they stood at `ref`.
function refRenderer(ref) {
  return loadRenderer(show(ref, 'renderer.js'), show(ref, 'styles.js'));
}

function main() {
  const args = process.argv.slice(2);
  const refIdx = args.indexOf('--ref');
  const diffIdx = args.indexOf('--diff');
  const envs = environments(listRendererPages());
  if (!envs.length) {
    console.error('UNKNOWN: no tracked page loads renderer.js, so there is nothing to record.');
    return 2;
  }
  if (refIdx >= 0 && args[refIdx + 1]) {
    const ref = args[refIdx + 1];
    const r = refRenderer(ref);
    const memo = new Map();
    const out = {
      note: 'Every registry style over the corpus, per page group (lang | data-case-policy). See scripts/build-formula-mode-snapshot.js.',
      source_ref: execFileSync('git', ['rev-parse', ref], { cwd: ROOT, encoding: 'utf8' }).trim(),
      corpus_sha256: sha(DIGEST_CORPUS),
      styles: Object.keys(r.styles).length,
      by_env: Object.fromEntries(envs.map((e) => [e.key, sha(renderAll(r, e.page, false, memo))])),
    };
    fs.writeFileSync(FIXTURE, JSON.stringify(out, null, 1) + '\n');
    console.log(`wrote ${path.relative(ROOT, FIXTURE)}: ${envs.length} page groups, ${out.styles} styles, ${DIGEST_CORPUS.length} inputs`);
    return 0;
  }
  if (diffIdx >= 0 && args[diffIdx + 1]) {
    const a = refRenderer(args[diffIdx + 1]);
    const b = loadRenderer();
    const memoA = new Map();
    const memoB = new Map();
    let n = 0;
    for (const e of envs) {
      for (const flag of e.flags) {
        const was = renderAll(a, e.page, false, memoA);
        const now = renderAll(b, e.page, flag, memoB);
        for (const name of new Set(Object.keys(was).concat(Object.keys(now)))) {
          DIGEST_CORPUS.forEach((t, i) => {
            const x = (was[name] || [])[i];
            const y = (now[name] || [])[i];
            if (x === y) return;
            n += 1;
            console.log(`${e.key}${flag ? ' (formula mode)' : ''} | ${name} | ${JSON.stringify(t)}\n  was ${JSON.stringify(x)}\n  now ${JSON.stringify(y)}`);
          });
        }
      }
    }
    console.log(n ? `${n} output(s) differ` : 'no differences');
    return n ? 1 : 0;
  }
  console.error('usage: build-formula-mode-snapshot.js --ref <git ref> | --diff <git ref>');
  return 2;
}

process.exit(main());
