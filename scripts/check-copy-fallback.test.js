#!/usr/bin/env node
'use strict';

/**
 * check-copy-fallback.test.js: the gate's own mechanics, run on scratch git
 * repositories: its exit codes, file names as bytes, the versions it reads
 * (committed, staged, working tree), renames, comment edits near a standing
 * call, scripts a page starts running (directly, through another script, or
 * through an import), errors, and the audit's answer to which page runs a
 * script. What counts as a discarding call is tested in
 * lib/copy-fallback.test.js.
 *
 *   node scripts/check-copy-fallback.test.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const SCRIPTS = __dirname;
const NODE_MODULES = path.resolve(__dirname, '..', 'node_modules');
// a git variable from the caller (a hook, a worktree) must not point these repositories elsewhere
const env = { ...process.env };
for (const k of Object.keys(env)) if (/^GIT_/.test(k)) delete env[k];

let pass = 0;
const fails = [];
const eq = (label, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else fails.push(`${label} (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`);
};

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-fallback-gate-'));
const git = (args) => execFileSync('git', ['-c', 'user.email=gate@example.invalid', '-c', 'user.name=gate', '-c', 'commit.gpgsign=false',
  '-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
const write = (rel, text) => {
  const abs = Buffer.isBuffer(rel) ? Buffer.concat([Buffer.from(root + path.sep), rel]) : path.join(root, rel);
  fs.mkdirSync(path.dirname(abs.toString()), { recursive: true });
  fs.writeFileSync(abs, text);
};
/** Run the gate on the repository as it stands: { code, out }. */
const gate = (args = ['--base', 'main']) => {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'check-copy-fallback.js'), ...args], { cwd: root, env, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const audit = () => {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'audit-copy-fallback.js')], { cwd: root, env, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
/** The report line after the one naming a finding: its reason. */
const reasonFor = (out, where) => {
  const lines = out.split('\n');
  const k = lines.findIndex((l) => l.includes(where));
  return k < 0 ? null : (lines[k + 1] || '').trim();
};
/** The report line naming a finding. */
const lineFor = (out, where) => out.split('\n').find((l) => l.includes(where)) || '';
/** A fresh branch from main with a clean tree. */
const branch = (name) => {
  git(['checkout', '-q', '-f', '-B', name, 'main']);
  git(['clean', '-fdq']);
};

try {
  fs.mkdirSync(path.join(root, 'scripts', 'lib'), { recursive: true });
  fs.copyFileSync(path.join(SCRIPTS, 'check-copy-fallback.js'), path.join(root, 'scripts', 'check-copy-fallback.js'));
  fs.copyFileSync(path.join(SCRIPTS, 'lib', 'copy-fallback.js'), path.join(root, 'scripts', 'lib', 'copy-fallback.js'));
  fs.copyFileSync(path.join(SCRIPTS, 'audit-copy-fallback.js'), path.join(root, 'scripts', 'audit-copy-fallback.js'));
  fs.symlinkSync(NODE_MODULES, path.join(root, 'node_modules'));
  write('.gitignore', 'node_modules\n');
  write('js/standing.js', [
    'function legacy(ta) {',
    '  ta.select()',
    "  document.execCommand('copy')",
    '',
    '  // a note about the textarea',
    '  ta.blur()',
    '}',
    '',
  ].join('\n'));
  write('js/dormant.js', 'function dormant() { document.execCommand("copy"); }\n');
  write('js/loader.js', 'window.load = function (src) { var s = document.createElement("script"); s.src = src; document.head.appendChild(s); };\n');
  write('js/unused-loader.js', 'window.later = function () {};\n');
  write('scripts/tool.js', 'function tool() { document.execCommand("copy"); }\n');
  write('index.html', '<!doctype html><title>t</title><script src="/js/standing.js"></script><script src="/js/loader.js"></script>\n');
  git(['init', '-q']);
  git(['symbolic-ref', 'HEAD', 'refs/heads/main']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'base']);

  branch('clean');
  eq('a branch that changes nothing passes', gate().code, 0);

  branch('new-discard');
  write('js/new.js', 'document.execCommand("copy");\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'x']);
  const nd = gate();
  eq('a new module that drops the answer fails', [nd.code, nd.out.includes('js/new.js')], [1, true]);

  branch('reads');
  write('js/ok.js', 'const ok = document.execCommand("copy");\nreport(ok);\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'x']);
  eq('a new module that reads the answer passes', gate().code, 0);

  branch('latin1');
  let latin1 = true;
  try {
    write(Buffer.from('js/caf\xe9.js', 'latin1'), 'btn.addEventListener("click", function () { ta.select(); document.execCommand("copy"); showCopied(); });\n');
  } catch {
    latin1 = false; // a file system that refuses the name: said below, never silently passed
  }
  if (latin1) eq('DW2-05: an untracked module named in Latin-1 that drops the answer fails', gate().code, 1);
  else fails.push('DW2-05: this file system refuses a Latin-1 file name, so the byte-path case did not run');

  branch('staged');
  write('js/staged.js', 'document.execCommand("copy");\n');
  git(['add', '-A']);
  write('js/staged.js', 'const ok = document.execCommand("copy");\n');
  eq('a discarding call staged under a working tree that reads it still fails', gate().code, 1);

  branch('comment');
  write('js/standing.js', fs.readFileSync(path.join(root, 'js/standing.js'), 'utf8').replace('a note about', 'a note, edited, about'));
  git(['commit', '-q', '-am', 'x']);
  eq('FP2-06: an edit to a comment below a standing semicolon-less call passes', gate().code, 0);

  branch('rename');
  git(['mv', 'js/standing.js', 'js/legacy.js']);
  git(['commit', '-q', '-m', 'x']);
  eq('a renamed file keeps its standing call standing', gate().code, 0);

  branch('loads');
  write('index.html', '<!doctype html><title>t</title><script src="/js/standing.js"></script><script src="/js/dormant.js"></script>\n');
  git(['commit', '-q', '-am', 'x']);
  const ld = gate();
  eq('a page that starts loading a script no page loaded brings in its discarding call', [ld.code, ld.out.includes('js/dormant.js')], [1, true]);

  branch('imports');
  write('index.html', '<!doctype html><title>t</title><script src="/js/standing.js"></script><script type="module">import "/js/dormant.js";</script>\n');
  git(['commit', '-q', '-am', 'x']);
  eq('FN2-02: a page that starts importing it does too', gate().code, 1);

  branch('srcdoc');
  write('index.html', '<!doctype html><title>t</title><script src="/js/standing.js"></script><iframe srcdoc="<script src=\'/js/dormant.js\'></script>"></iframe>\n');
  git(['commit', '-q', '-am', 'x']);
  eq('FN2-02: so does a srcdoc document that loads it', gate().code, 1);

  branch('literal');
  write('js/help.js', 'const help = "call document.execCommand(\'copy\') yourself";\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'x']);
  eq('a position the module cannot read is UNKNOWN', gate().code, 2);

  // GM2-01: a script runs on a page when a script the page runs loads it
  branch('lazy');
  write('js/loader.js', fs.readFileSync(path.join(root, 'js/loader.js'), 'utf8') + 'window.load("/js/dormant.js");\n');
  git(['commit', '-q', '-am', 'x']);
  const lz = gate();
  eq('GM2-01: a script every page runs that starts lazily loading the dormant module fails, naming the chain',
    [lz.code, reasonFor(lz.out, 'js/dormant.js:1:') || ''], [1, 'an expression statement drops its answer; a page runs it on this branch (index.html → js/loader.js → js/dormant.js) and none did at the merge base']);
  const la = audit();
  eq('GM2-01: the audit says which page runs a lazily loaded script', (reasonFor(la.out, 'js/dormant.js:1:') || '').includes('runs on index.html (through js/loader.js)'), true);

  branch('inline-create');
  write('index.html', '<!doctype html><title>t</title><script src="/js/standing.js"></script><script>var s = document.createElement("script"); s.src = "/js/dormant.js"; document.head.appendChild(s);</script>\n');
  git(['commit', '-q', '-am', 'x']);
  eq('GM2-01: an inline script that creates a script element for it fails', gate().code, 1);

  branch('inline-write');
  write('index.html', '<!doctype html><title>t</title><script src="/js/standing.js"></script><script>document.write(\'<script src="/js/dormant.js"><\\/script>\');</script>\n');
  git(['commit', '-q', '-am', 'x']);
  eq('GM2-01: an inline document.write of a script element for it fails', gate().code, 1);

  branch('module-file');
  write('js/boot.mjs', 'import "/js/dormant.js";\n');
  write('index.html', '<!doctype html><title>t</title><script src="/js/standing.js"></script><script type="module" src="/js/boot.mjs"></script>\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'x']);
  eq('GM2-01: a module file a page loads that imports it fails', gate().code, 1);

  branch('dead-loader');
  write('js/unused-loader.js', 'window.later = function () { window.load("/js/dormant.js"); };\n');
  git(['commit', '-q', '-am', 'x']);
  eq('GM2-01 control: a script no page runs that starts loading it passes (it still runs nowhere)', gate().code, 0);

  branch('clean-load');
  write('js/clean.js', 'window.clean = 1;\n');
  write('js/loader.js', fs.readFileSync(path.join(root, 'js/loader.js'), 'utf8') + 'window.load("/js/clean.js");\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'x']);
  eq('GM2-01 control: lazily loading a script with no copy fallback passes', gate().code, 0);

  // GM2-02 and GM2-03: a version is answered for as a whole tree
  branch('wired-repaired');
  write('index.html', '<!doctype html><title>t</title><script src="/js/standing.js"></script><script src="/js/dormant.js"></script>\n');
  git(['commit', '-q', '-am', 'x']);
  write('js/dormant.js', 'function dormant() { return document.execCommand("copy"); }\n');
  const wr = gate();
  eq('GM2-02: a committed wiring still fails under an uncommitted repair of the module, labelled by the versions that hold it',
    [wr.code, lineFor(wr.out, 'js/dormant.js:1:').trim()], [1, '✗ js/dormant.js:1:31   function dormant() { document.execCommand("copy"); } [committed, staged only]']);

  branch('wired-moved');
  write('index.html', '<!doctype html><title>t</title><script src="/js/standing.js"></script><script src="/js/dormant.js"></script>\n');
  git(['commit', '-q', '-am', 'x']);
  write('js/dormant.js', '// an uncommitted note\nfunction dormant() { document.execCommand("copy"); }\n');
  const wm = gate();
  eq('GM2-03: each version is charged at its own line',
    [wm.code, lineFor(wm.out, 'js/dormant.js:1:').endsWith('[committed, staged only]'), lineFor(wm.out, 'js/dormant.js:2:').endsWith('[working tree only]')], [1, true, true]);

  branch('deleted-uncommitted');
  fs.unlinkSync(path.join(root, 'js/dormant.js'));
  const du = gate();
  eq('a module deleted only in the working tree passes, its standing call still listed for the versions that hold it',
    [du.code, lineFor(du.out, 'js/dormant.js:1').trim()], [0, '· js/dormant.js:1   function dormant() { document.execCommand("copy"); }']);

  // GM2-04: a staged copy is compared as git diff --cached pairs it
  branch('staged-copy');
  git(['mv', 'js/dormant.js', 'js/explorer.js']);
  git(['commit', '-q', '-m', 'x']);
  git(['checkout', 'main', '--', 'js/dormant.js']);
  eq('GM2-04: restoring the old path in the index makes the renamed file an added one there, and its call new', gate().code, 1);

  // GM2-05: git pairs one destination with each path a plain mv left
  branch('mv-cp');
  fs.renameSync(path.join(root, 'js/dormant.js'), path.join(root, 'js/x.js'));
  fs.copyFileSync(path.join(root, 'js/x.js'), path.join(root, 'js/y.js'));
  const mc = gate();
  eq('GM2-05: mv then cp: the copy is added, as git will record it, and its call is new', [mc.code, mc.out.includes('js/y.js:1:')], [1, true]);

  // GM2-07: a file that was not browser runtime brings its calls in new
  branch('into-scope');
  git(['mv', 'scripts/tool.js', 'js/tool.js']);
  git(['commit', '-q', '-m', 'x']);
  const is = gate();
  eq('GM2-07: a build script moved into browser runtime brings its call in new', [is.code, is.out.includes('js/tool.js:1:')], [1, true]);

  // GM2-09: an error is UNKNOWN, never the exit that means a discarding call.
  // The branch changes no page, so only the pages read to see what runs where
  // need the missing parser: the gate still names it.
  branch('no-cheerio');
  write('js/extra.js', 'var extra = 1;\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'x']);
  fs.renameSync(path.join(root, 'node_modules'), path.join(root, 'node_modules-off'));
  try {
    const nc = gate();
    eq('GM2-09: a missing dependency is UNKNOWN (2), not 1, and the gate names it',
      [nc.code, /cheerio, the build-time dependency that parses pages, could not be loaded/.test(nc.out), /Cannot find module/.test(nc.out)], [2, true, true]);
    const na = audit();
    eq('GM2-09: the audit says so too', [na.code, /cheerio, the build-time dependency that parses pages, could not be loaded/.test(na.out)], [2, true]);
  } finally {
    fs.renameSync(path.join(root, 'node_modules-off'), path.join(root, 'node_modules'));
  }

  // GM2-09: a corrupt index is UNKNOWN too
  branch('corrupt-index');
  const indexFile = path.join(root, '.git', 'index');
  const savedIndex = fs.readFileSync(indexFile);
  fs.writeFileSync(indexFile, 'not an index\n');
  try {
    const ci = gate();
    eq('GM2-09: a corrupt index is UNKNOWN (2), not 1', [ci.code, /could not list the files that differ from the merge base/.test(ci.out)], [2, true]);
  } finally {
    fs.writeFileSync(indexFile, savedIndex);
  }

  // A page's object missing at the merge base (a corrupt or blobless clone):
  // git grep says so on stderr and exits 1, "no match". Read as no match, no
  // page would run anything there. The branch changes no page, so only the
  // search for what runs where reads the merge base's pages.
  branch('missing-object');
  write('js/extra.js', 'var extra = 1;\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'x']);
  const pageSha = git(['rev-parse', 'main:index.html']).toString().trim();
  const objectFile = path.join(root, '.git', 'objects', pageSha.slice(0, 2), pageSha.slice(2));
  const savedObject = fs.readFileSync(objectFile);
  fs.rmSync(objectFile, { force: true });
  try {
    const mo = gate();
    eq('an object git grep cannot read at the merge base is UNKNOWN (2), not a pass',
      [mo.code, /the check stopped on an error before it could answer: git grep: error: .*unable to read/.test(mo.out)], [2, true]);
  } finally {
    fs.writeFileSync(objectFile, savedObject);
  }

  // The audit's search, through a git whose grep cannot read an object
  branch('grep-error');
  const shim = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-fallback-git-'));
  const realGit = (process.env.PATH || '').split(path.delimiter).map((d) => path.join(d, 'git')).find((f) => fs.existsSync(f));
  fs.writeFileSync(path.join(shim, 'git'), `#!/bin/sh\nfor a in "$@"; do if [ "$a" = grep ]; then echo "error: 'index.html': unable to read 0123456789ab" >&2; exit 1; fi; done\nexec '${realGit}' "$@"\n`, { mode: 0o755 });
  try {
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'audit-copy-fallback.js')], {
      cwd: root, env: { ...env, PATH: `${shim}${path.delimiter}${env.PATH || ''}` }, encoding: 'utf8' });
    const ga = { code: r.status, out: `${r.stdout}${r.stderr}` };
    eq('the audit: a script whose pages git grep could not read is UNKNOWN (2), not "runs on no page"',
      [ga.code, /\? js\/standing\.js {3}whether a page runs it could not be read: git grep: error/.test(ga.out), /runs on no page yet/.test(lineFor(ga.out, 'js/standing.js') + (reasonFor(ga.out, 'js/standing.js:3:') || ''))], [2, true, false]);
  } finally {
    fs.rmSync(shim, { recursive: true, force: true });
  }

  // GM2-10: in a sparse checkout the audit still reads the pages that run a script
  branch('sparse');
  git(['sparse-checkout', 'set', '--no-cone', '/js/', '/scripts/']);
  try {
    const sp = audit();
    eq('GM2-10: in a sparse checkout the audit reads a page that is not on disk from the index',
      [fs.existsSync(path.join(root, 'index.html')), (reasonFor(sp.out, 'js/standing.js:3:') || '').includes('runs on index.html')], [false, true]);
  } finally {
    git(['sparse-checkout', 'disable']);
  }

  branch('args');
  eq('an unknown argument is UNKNOWN', gate(['--nope']).code, 2);
  eq('a base that is not a commit is UNKNOWN', gate(['--base', 'no-such-ref']).code, 2);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

console.log(`check-copy-fallback: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log(`  FAIL ${f}`);
process.exit(fails.length ? 1 : 0);
