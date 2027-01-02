#!/usr/bin/env node
'use strict';

/**
 * check-research-datasets.test.js: the gate on scratch git repositories. Each
 * case writes one study page (and its tracked data files), runs
 * scripts/check-research-datasets.js --root on it, and checks the exit code
 * and the reason it gives. Defect cases must exit 1 for the reason named;
 * the negative controls must exit 0; an unanswerable tree must exit 2.
 *
 *   node scripts/check-research-datasets.test.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const GATE = path.join(__dirname, 'check-research-datasets.js');
// a git variable from the caller (a hook, a worktree) must not point these repositories elsewhere
const env = { ...process.env };
for (const k of Object.keys(env)) if (/^GIT_/.test(k)) delete env[k];

let pass = 0;
const fails = [];
const ORIGIN = 'https://ultratextgen.com';
const PAGE = `${ORIGIN}/research/s/`;
const DESC = 'Data behind a study: one row per tested case, with the measured result and its evidence.';

function dataset(over = {}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    '@id': `${PAGE}#dataset`,
    name: 'Study data, December 2026',
    description: DESC,
    url: `${PAGE}#data`,
    isAccessibleForFree: true,
    distribution: [{ '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${PAGE}data/a.csv` }],
    ...over,
  };
}

function page({ blocks = [dataset()], links = ['/research/s/data/a.csv'], raw = null } = {}) {
  const ld = blocks.map((b) => `<script type="application/ld+json">\n${JSON.stringify(b, null, 2)}\n</script>`).join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head>
<link rel="canonical" href="${PAGE}">
${ld}
${raw || ''}
</head><body><h1>Study</h1>
<section id="data"><table>
${links.map((l) => `<tr><td><a href="${l}">${path.basename(l)}</a></td><td>Contents</td></tr>`).join('\n')}
</table></section>
</body></html>
`;
}

/** A fresh repository holding `files` (path -> text), all tracked. */
function repo(files, { git = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'research-datasets-'));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  if (git) {
    const run = (args) => execFileSync('git', args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    run(['init', '-q']);
    run(['add', '-A']);
  }
  return root;
}

function gate(root) {
  const r = spawnSync(process.execPath, [GATE, '--root', root], { env, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

function expect(label, files, code, reason, opts) {
  const root = repo(files, opts);
  const r = gate(root);
  fs.rmSync(root, { recursive: true, force: true });
  if (r.code !== code) { fails.push(`${label}: exit ${r.code}, want ${code}\n${r.out}`); return; }
  if (reason && !r.out.includes(reason)) { fails.push(`${label}: exit ${code} but output does not name "${reason}"\n${r.out}`); return; }
  pass++;
}

const study = (html, extra = {}) => ({ 'research/s/index.html': html, 'research/s/data/a.csv': 'x\n1\n', ...extra });

// clean
expect('a valid Dataset listing the one file shown', study(page()), 0);
expect('a description of exactly 50 characters', study(page({ blocks: [dataset({ description: 'x'.repeat(50) })] })), 0);

// defects, each a different shape
expect('a study that shows data and declares no Dataset', study(page({ blocks: [] })), 1, 'declares no schema.org Dataset');
expect('a Dataset with no description', study(page({ blocks: [dataset({ description: undefined })] })), 1, 'no description (required');
expect('a Dataset with no name', study(page({ blocks: [dataset({ name: '' })] })), 1, 'no name (required)');
expect('a 49-character description', study(page({ blocks: [dataset({ description: 'x'.repeat(49) })] })), 1, 'description is 49 characters');
expect('a 5,001-character description', study(page({ blocks: [dataset({ description: 'x'.repeat(5001) })] })), 1, 'description is 5001 characters');
expect('a character reference in the description', study(page({ blocks: [dataset({ description: `${DESC} Fonts &amp; browsers.` })] })), 1,
  'description carries markup or a character reference');
expect('markup in the name', study(page({ blocks: [dataset({ name: 'Study <b>data</b>' })] })), 1, 'name carries markup');
expect('a file the page shows that no DataDownload lists',
  study(page({ links: ['/research/s/data/a.csv', '/research/s/data/b.json'] }), { 'research/s/data/b.json': '{}' }), 1,
  'shows /research/s/data/b.json and no DataDownload lists it');
expect('a contentUrl to a file that is not tracked', study(page({ blocks: [dataset({ distribution: [
  { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${PAGE}data/a.csv` },
  { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${PAGE}data/gone.csv` }] })] })), 1,
  'contentUrl /research/s/data/gone.csv is not a tracked file');
expect('a wrong encodingFormat', study(page({ blocks: [dataset({ distribution: [
  { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${PAGE}data/a.csv` }] })] })), 1, 'expected text/csv');
expect('a distribution entry that is not a DataDownload', study(page({ blocks: [dataset({ distribution: [
  { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${PAGE}data/a.csv` }, { contentUrl: `${PAGE}data/a.csv` }] })] })), 1,
  'a distribution entry is not a DataDownload');
expect('a url fragment with no matching id', study(page({ blocks: [dataset({ url: `${PAGE}#downloads` })] })), 1,
  'url fragment #downloads names no element');
expect('a url on another page', study(page({ blocks: [dataset({ url: `${ORIGIN}/research/other/#data` })] })), 1, 'is not this page');
expect('a bad Dataset on a page that is not a study', {
  'research/s/index.html': page({ links: [], blocks: [] }),
  'guide/x/index.html': page({ links: [], blocks: [dataset({ description: 'short' })] }),
}, 1, 'description is 5 characters');

// negative controls: must not fire
expect('a study that shows no data files and declares no Dataset', study(page({ links: [], blocks: [] })), 0);
expect('a Dataset nested in the Article as isBasedOn', study(page({ blocks: [{
  '@context': 'https://schema.org', '@type': 'Article', headline: 'Study', isBasedOn: (({ '@context': _c, ...d }) => d)(dataset()),
}] })), 0);
expect('code and its manifests under data/scripts/ are not data',
  study(page({ links: ['/research/s/data/a.csv', '/research/s/data/scripts/package.json', '/research/s/data/report.pdf'] }),
    { 'research/s/data/scripts/package.json': '{}', 'research/s/data/report.pdf': '%PDF' }), 0);
expect('a data link inside a script or a comment is not shown', study(page({ raw:
  '<!-- <a href="/research/s/data/hidden.csv">x</a> --><script>const s = \'<a href="/research/s/data/b.csv">\';</script>' })), 0);
expect('a gzip file listed as gzip', study(page({ links: ['/research/s/data/a.csv.gz'], blocks: [dataset({ distribution: [
  { '@type': 'DataDownload', encodingFormat: 'application/gzip', contentUrl: `${PAGE}data/a.csv.gz` }] })] }),
{ 'research/s/data/a.csv.gz': 'gz' }), 0);

// unanswerable: never 0
expect('a JSON-LD block that does not parse', study(page({ raw: '<script type="application/ld+json">{"@type": "Dataset",}</script>' })), 2,
  'does not parse');
expect('a tree with no study page', { 'guide/x/index.html': page({ links: [], blocks: [] }) }, 2, 'no research/<slug>/index.html study page');
expect('a directory that is not a repository', study(page()), 2, 'UNKNOWN', { git: false });

if (fails.length) {
  console.error(`${fails.length} failing, ${pass} passing:\n- ${fails.join('\n- ')}`);
  process.exit(1);
}
console.log(`check-research-datasets: ${pass} cases pass`);
