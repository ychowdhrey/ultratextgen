#!/usr/bin/env node
'use strict';

/**
 * copy-fallback.test.js: what counts as a copy fallback that throws away
 * execCommand's answer, tested on source text with no browser.
 *
 * Every DISCARD case is a shape that confirms a copy without knowing it
 * happened; every READ case is a shape that keeps the answer. The first
 * discard case is the 404 page's fallback as it stood until 2026-12-08.
 *
 *   node scripts/lib/copy-fallback.test.js
 */

const C = require('./copy-fallback.js');

let pass = 0;
const fails = [];
function ok(label, cond) { if (cond) pass++; else fails.push(label); }
function eq(label, got, want) {
  ok(`${label} (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`, JSON.stringify(got) === JSON.stringify(want));
}

/** The discard flag of every copy call in a .js source, in order. */
const flags = (src) => C.callsIn(src).calls.map((c) => c.discards);
const one = (label, src, want) => eq(label, flags(src), [want]);

// ── discards: the answer is thrown away ─────────────────────────────────────
one('the 404 fallback: a bare call in a try block',
  'try { document.execCommand("copy"); } catch (error) { /* silent */ }', true);
one('a bare statement', 'document.execCommand("copy");', true);
one('no semicolon, next statement on the next line (ASI)',
  'document.execCommand("copy")\nshowCopied();', true);
one('the last statement of a block, no semicolon', 'function f() { document.execCommand("copy") }', true);
one('the body of an if with no braces', 'if (ta) document.execCommand("copy");\nlabel.textContent = "Copied";', true);
one('the body of an else', 'if (navigator.clipboard) go(); else document.execCommand("copy");', true);
one('void says so', 'void document.execCommand("copy");', true);
one('await is looked through', 'async function f() { await document.execCommand("copy"); }', true);
one('a case clause', 'switch (k) { case "a": document.execCommand("copy"); break; }', true);
one('a default clause', 'switch (k) { default: document.execCommand("copy"); }', true);
one('a statement label', 'retry: document.execCommand("copy");', true);
one('the first operand of a comma statement', 'document.execCommand("copy"), done();', true);
one('a do body', 'do document.execCommand("copy"); while (false);', true);
one('the command name in another case', 'document.execCommand("COPY");', true);
one('the command name in single quotes', "document.execCommand('copy');", true);
one('the command name as a template literal', 'document.execCommand(`copy`);', true);
one('optional call', 'document.execCommand?.("copy");', true);
one('optional member', 'document?.execCommand("copy");', true);
one('a longer callee', 'window.top.document.execCommand("copy", false, null);', true);
one('a callee through a call', 'getDoc().execCommand("copy");', true);
one('a callee through an index', 'frames[0].document.execCommand("copy");', true);
one('after a line comment', '// fall back\ndocument.execCommand("copy");', true);
one('after a block comment on the same line', '/* fall back */ document.execCommand("copy");', true);
one('after a statement ending in a string (ASI)', 'const s = "x"\ndocument.execCommand("copy")', true);
one('after a statement ending in a regex (ASI)', 'const re = /copy/g\ndocument.execCommand("copy")', true);
one('after x++ (ASI)', 'i++\ndocument.execCommand("copy")', true);
one('an arrow body in braces', 'btn.onclick = () => { ta.select(); document.execCommand("copy"); };', true);
one('a call split over lines', 'document\n  .execCommand(\n    "copy"\n  );', true);

// ── reads: the answer is kept ───────────────────────────────────────────────
one('assigned', 'ok = document.execCommand("copy");', false);
one('coerced and assigned', 'try { ok = !!document.execCommand("copy"); } catch (e) { ok = false; }', false);
one('declared', 'const ok = document.execCommand("copy");', false);
one('compared', 'copied = document.execCommand("copy") === true;', false);
one('negated in a condition', 'if (!document.execCommand("copy")) throw new Error("refused");', false);
one('a condition', 'if (document.execCommand("copy")) show();', false);
one('returned', 'function f() { return document.execCommand("copy"); }', false);
one('returned and tested', 'return document.execCommand("copy") ? done() : fail();', false);
one('the left of &&', 'document.execCommand("copy") && showCopied();', false);
one('the right of ||', 'ok = ok || document.execCommand("copy");', false);
one('the left of ?:', 'document.execCommand("copy") ? a() : b();', false);
one('the middle of ?:', 'x = c ? document.execCommand("copy") : false;', false);
one('the right of ?:', 'x = c ? false : document.execCommand("copy");', false);
one('the right of ?: inside a case clause',
  'switch (k) { case 1: x = c ? a : document.execCommand("copy"); }', false);
one('the right of ?: after a?.b', 'x = a?.b ? 1 : document.execCommand("copy");', false);
one('an argument', 'resolve(document.execCommand("copy"));', false);
one('an arrow body', 'const copy = () => document.execCommand("copy");', false);
one('an object property', 'report({ ok: document.execCommand("copy") });', false);
one('an object property after another', 'report({ via: "fallback", ok: document.execCommand("copy") });', false);
one('an array element', 'list = [document.execCommand("copy")];', false);
one('a template interpolation', 'log(`copied: ${document.execCommand("copy")}`);', false);
one('a logical assignment', 'ok ||= document.execCommand("copy");', false);
one('an await that is assigned', 'const ok = await document.execCommand("copy");', false);
one('thrown', 'throw document.execCommand("copy");', false);

// ── not a copy call at all ──────────────────────────────────────────────────
eq('another command', flags('document.execCommand("selectAll");'), []);
eq('a command held in a variable (out of scope by construction)', flags('document.execCommand(cmd);'), []);
eq('a feature test', flags('if (typeof document.execCommand === "function") go();'), []);
eq('a bound reference', flags('const ex = document.execCommand.bind(document);'), []);
eq('a line comment', flags('// document.execCommand("copy");'), []);
eq('a block comment', flags('/* old:\n document.execCommand("copy");\n*/'), []);
eq('a regex that mentions it', C.callsIn('const re = /execCommand/;').calls, []);
eq('queryCommandSupported', flags('document.queryCommandSupported("copy");'), []);

// ── literals that mention a copy call: not read, and said so ─────────────────
{
  const lit = 'const help = "call document.execCommand(\'copy\') yourself";';
  const r = C.callsIn(lit);
  eq('a string that mentions a copy call is not a call', r.calls, []);
  eq('a string that mentions a copy call reads as UNKNOWN', r.unknown.length, 1);
  const moved = C.callsIn(`\n\n\n${lit}`);
  eq('an UNKNOWN that only moved has the same key', moved.unknown.map(C.keyOf), r.unknown.map(C.keyOf));
  eq('an UNKNOWN that only moved is not new', C.newFindings(r.unknown, moved.unknown), []);
}

// ── the lexer: literals that hide or fake a call ─────────────────────────────
// The call shares the regex's line: a string cannot cross a line break, so a
// misread on a line of its own would heal at the newline and hide.
{
  const r = C.callsIn('const q = /["\']/g; document.execCommand("copy");');
  eq('a regex with a quote in it does not open a string', r.calls.map((c) => c.discards), [true]);
  eq('a regex with a quote in it leaves the source clean', r.unknown, []);
  const s = C.callsIn('const r = /[/"]+/; document.execCommand("copy");');
  eq('a regex with a slash and a quote in a class', s.calls.map((c) => c.discards), [true]);
  eq('a regex with a slash in a class leaves the source clean', s.unknown, []);
}
eq('division is not a regex',
  flags('const h = a / 2 / b;\nok = document.execCommand("copy");'), [false]);
eq('a template with nested braces in an interpolation',
  flags('const t = `${ {a: 1}.a } and ${ f(`inner ${x}`) }`;\ndocument.execCommand("copy");'), [true]);
eq('a call inside a template interpolation is read',
  flags('const t = `${ (() => { document.execCommand("copy"); return 1; })() }`;'), [true]);
eq('an escaped quote inside a string',
  flags('const s = "say \\"hi\\"";\ndocument.execCommand("copy");'), [true]);
eq('a URL in a string with //',
  flags('const u = "https://example.com";\ndocument.execCommand("copy");'), [true]);
{
  const r = C.callsIn('const s = "unterminated;\ndocument.execCommand("copy");\n{');
  ok('an unbalanced source reads as UNKNOWN, not as a clean pass', r.unknown.some((u) => u.key === 'unclean'));
}

// ── line, column and the call key ───────────────────────────────────────────
{
  const r = C.callsIn('a();\n\n  document.execCommand( "copy" );\n');
  eq('line', r.calls[0].line, 3);
  eq('column', r.calls[0].column, 12);
  eq('the key is the call expression, whitespace collapsed', C.keyOf(r.calls[0]), 'document.execCommand( "copy" )');
}

// ── HTML: inline scripts and handlers ────────────────────────────────────────
{
  const html = [
    '<!doctype html><html><head>',
    '<script src="/x.js">document.execCommand("copy");</script>',
    '<script type="application/ld+json">{"a": "document.execCommand(\\"copy\\")"}</script>',
    '<!-- <script>document.execCommand("copy");</script> -->',
    '</head><body>',
    '<p>İstanbul İzmir</p>',
    '<script>',
    '  ta.select();',
    '  document.execCommand("copy");',
    '</script>',
    '<SCRIPT TYPE="module">ok = document.execCommand("copy");</SCRIPT>',
    '<button onclick="document.execCommand(&quot;copy&quot;)">Copy</button>',
    '<button onclick=\'ok = document.execCommand("copy")\'>Copy</button>',
    '<pre>document.execCommand("copy"); shown as text</pre>',
    '</body></html>',
  ].join('\n');
  const r = C.findingsIn('page/index.html', html);
  eq('HTML: script src, JSON-LD, comments and prose are not read; handlers are',
    r.calls.map((c) => [c.line, c.discards]), [[9, true], [11, false], [12, true], [13, false]]);
  eq('HTML: no UNKNOWN', r.unknown, []);
  // Lower-cased, İ is two code units: an index into a lower-cased copy points
  // past the tag it found. 375 inline scripts on the Turkish pages were misread
  // that way while this module was being written.
  const turkish = `<p>${'İ'.repeat(40)}</p>\n<script>x = 1;</script>\n<p>İ</p><script type="application/ld+json">{}</script>\n<script>\ndocument.execCommand("copy");\n</script>`;
  eq('inlineScripts index the original text, not a lower-cased copy',
    C.inlineScripts(turkish).map((s) => [s.line, s.text]), [[2, 'x = 1;'], [4, '\ndocument.execCommand("copy");\n']]);
  eq('a call after Turkish text is read on its own line',
    C.findingsIn('tr/x/index.html', turkish).calls.map((c) => [c.line, c.discards]), [[5, true]]);
}

// ── scope ───────────────────────────────────────────────────────────────────
ok('a root module is in scope', C.inScope('404.js'));
ok('a page is in scope', C.inScope('usecase/before-after-emoji/index.html'));
ok('a build script is not', !C.inScope('scripts/check-copy-fallback.js'));
ok('a test is not', !C.inScope('js/printables/qr.test.js'));
ok('the middleware is not', !C.inScope('functions/_middleware.js'));
ok('a stylesheet is not', !C.inScope('style.css'));

// ── the delta ───────────────────────────────────────────────────────────────
{
  const discards = (src) => C.callsIn(src).calls.filter((c) => c.discards);
  const base = discards('function a() {\n  try { document.execCommand("copy"); } catch (e) {}\n}');
  const moved = discards('// moved\n\n\nfunction a() {\n  try { document.execCommand("copy"); } catch (e) { /* edited */ }\n}');
  eq('a discarding call that moved, with its line edited around it, is not new', C.newFindings(base, moved), []);
  const added = discards('try { document.execCommand("copy"); } catch (e) {}\nif (x) document.execCommand("copy");');
  eq('a second discarding call is new', C.newFindings(base, added).length, 1);
  const fixed = discards('try { ok = document.execCommand("copy"); } catch (e) { ok = false; }');
  eq('a fixed call leaves nothing new', C.newFindings(base, fixed), []);
  const flipped = discards('document.execCommand("copy");');
  eq('a call that stopped reading its answer is new', C.newFindings([], flipped).length, 1);
}

console.log(`copy-fallback: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log(`  FAIL ${f}`);
process.exit(fails.length ? 1 : 0);
