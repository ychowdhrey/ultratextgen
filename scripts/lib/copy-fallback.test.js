#!/usr/bin/env node
'use strict';

/**
 * copy-fallback.test.js: what counts as a copy fallback that throws away
 * execCommand's answer, how a source is read, and which findings a branch is
 * answerable for, tested on source text with no browser.
 *
 * Every DISCARD case is a shape that confirms a copy without knowing it
 * happened; every READ case keeps the answer; every UNKNOWN case is one this
 * module says it cannot tell. The first discard case is the 404 page's
 * fallback as it stood until 2026-12-08. The cases marked FN- and FP- are the
 * false negatives and false positives an adversarial review found in the
 * first version of this module, each now pinned.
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

/** The verdict of every copy call in a source, in order. */
const verdicts = (src, opts) => C.callsIn(src, opts).calls.map((c) => c.verdict);
const one = (label, src, want, opts) => eq(label, verdicts(src, opts), [want]);
const all = []; // every source given to callsIn here, for the prefilter check
const D = (label, src, opts) => { all.push(src); one(label, src, 'discard', opts); };
const R = (label, src, opts) => { all.push(src); one(label, src, 'read', opts); };
const U = (label, src, opts) => { all.push(src); one(label, src, 'unknown', opts); };

// ── DISCARD: nothing can see the answer ─────────────────────────────────────
D('the 404 fallback: a bare call in a try block', 'try { document.execCommand("copy"); } catch (error) { /* silent */ }');
D('a bare statement', 'document.execCommand("copy");');
D('no semicolon, next statement on the next line (ASI)', 'document.execCommand("copy")\nshowCopied();');
D('the last statement of a block, no semicolon', 'function f() { document.execCommand("copy") }');
D('the body of an if with no braces', 'if (ta) document.execCommand("copy");\nlabel.textContent = "Copied";');
D('the body of an else', 'if (navigator.clipboard) go(); else document.execCommand("copy");');
D('void says so', 'void document.execCommand("copy");');
D('typeof', 'typeof document.execCommand("copy");');
D('void inside an assignment throws the answer away', 'ok = void document.execCommand("copy");');
D('typeof inside an assignment reads a type, not the answer', 'ok = typeof document.execCommand("copy");');
D('await is looked through', 'async function f() { await document.execCommand("copy"); }');
D('a case clause', 'switch (k) { case "a": document.execCommand("copy"); break; }');
D('a default clause', 'switch (k) { default: document.execCommand("copy"); }');
D('a statement label', 'retry: document.execCommand("copy");');
D('the first operand of a comma statement', 'document.execCommand("copy"), done();');
D('a comma operand before the last, in an assignment', 'x = (document.execCommand("copy"), true);');
D('a do body', 'do document.execCommand("copy"); while (false);');
D('the command name in another case', 'document.execCommand("COPY");');
D('the command name in single quotes', "document.execCommand('copy');");
D('the command name as a template literal', 'document.execCommand(`copy`);');
D('the command name with escapes', 'document.execCommand("\\x63o\\u0070y");');
D('the command name in parentheses', 'document.execCommand(("copy"));');
D('optional call', 'document.execCommand?.("copy");');
D('optional member', 'document?.execCommand("copy");');
D('a computed member', "document['execCommand']('copy');");
D('a parenthesized callee', '(document.execCommand)("copy");');
D('an escaped name', 'document.exec\\u0043ommand("copy");');
D('through .call', 'document.execCommand.call(document, "copy");');
D('through optional .call', 'document.execCommand?.call(document, "copy");');
D('through .apply', 'document.execCommand.apply(document, ["copy", false, null]);');
D('a longer callee', 'window.top.document.execCommand("copy", false, null);');
D('a callee through a call', 'getDoc().execCommand("copy");');
D('a callee through an index', 'frames[0].document.execCommand("copy");');
D('after a line comment', '// fall back\ndocument.execCommand("copy");');
D('after a block comment on the same line', '/* fall back */ document.execCommand("copy");');
D('after a statement ending in a string (ASI)', 'const s = "x"\ndocument.execCommand("copy")');
D('after a statement ending in a regex (ASI)', 'const re = /copy/g\ndocument.execCommand("copy")');
D('after x++ (ASI)', 'i++\ndocument.execCommand("copy")');
D('after x++, in parentheses (ASI: i++ cannot be called)', 'i++\n(document.execCommand("copy"))');
D('an arrow body in braces', 'btn.onclick = () => { ta.select(); document.execCommand("copy"); };');
D('a call split over lines', 'document\n  .execCommand(\n    "copy"\n  );');
D("a for loop's init", 'for (document.execCommand("copy"); i < 1; i++) {}');
D("a for loop's update", 'for (;;document.execCommand("copy")) break;');
D('FN-01: a .catch callback awaited as a statement',
  'async function copy(t) { await navigator.clipboard.writeText(t).catch(() => document.execCommand("copy")); showCopied(); }');
D('FN-01: an arrow listener', 'btn.addEventListener("click", () => document.execCommand("copy"));');
D('a timer', 'setTimeout(() => document.execCommand("copy"), 0);');
D('forEach ignores what its callback returns', 'list.forEach((x) => document.execCommand("copy"));');
D('finally ignores what its callback returns', 'p.finally(() => document.execCommand("copy"));');
D('an on<event> property', 'el.onclick = () => document.execCommand("copy");');
D('a .then callback whose promise is dropped', 'p.then(() => document.execCommand("copy"));');
D('an observer', 'new MutationObserver(() => document.execCommand("copy"));');
D('an inline handler returns only to cancel the default action', 'return document.execCommand("copy");', { goal: 'handler' });
D('an inline handler: a return inside an if', 'if (c) return document.execCommand("copy");', { goal: 'handler' });
D('an inline handler: a return inside a block', 'try { return document.execCommand("copy"); } finally {}', { goal: 'handler' });
D('an inline handler: an expression statement', 'document.execCommand("copy"); return false;', { goal: 'handler' });

// ── READ: the answer is kept ────────────────────────────────────────────────
R('assigned', 'ok = document.execCommand("copy");');
R('coerced and assigned', 'try { ok = !!document.execCommand("copy"); } catch (e) { ok = false; }');
R('declared', 'const ok = document.execCommand("copy");');
R('compared', 'copied = document.execCommand("copy") === true;');
R('negated in a condition', 'if (!document.execCommand("copy")) throw new Error("refused");');
R('a condition', 'if (document.execCommand("copy")) show();');
R('a while condition', 'while (!document.execCommand("copy")) retry();');
R('returned', 'function f() { return document.execCommand("copy"); }');
R('returned and tested', 'return document.execCommand("copy") ? done() : fail();');
R('the left of &&', 'document.execCommand("copy") && showCopied();');
R('the right of ||', 'ok = ok || document.execCommand("copy");');
R('the left of ?:', 'document.execCommand("copy") ? a() : b();');
R('the middle of ?:', 'x = c ? document.execCommand("copy") : false;');
R('the right of ?:', 'x = c ? false : document.execCommand("copy");');
R('the right of ?: inside a case clause', 'switch (k) { case 1: x = c ? a : document.execCommand("copy"); }');
R('the right of ?: after a?.b', 'x = a?.b ? 1 : document.execCommand("copy");');
R('an argument', 'resolve(document.execCommand("copy"));');
R('a promise resolved with it', 'new Promise((r) => r(document.execCommand("copy")));');
R('an arrow body returned to a caller this module cannot see', 'const copy = () => document.execCommand("copy");');
R('a .catch callback whose promise is returned', 'function f() { return p.catch(() => document.execCommand("copy")); }');
R('a .then callback whose promise is chained', 'p.then(() => document.execCommand("copy")).then(report);');
R('an object property', 'report({ ok: document.execCommand("copy") });');
R('an object property after another', 'report({ via: "fallback", ok: document.execCommand("copy") });');
R('an array element', 'list = [document.execCommand("copy")];');
R('a template interpolation', 'log(`copied: ${document.execCommand("copy")}`);');
R('a logical assignment', 'ok ||= document.execCommand("copy");');
R('an await that is assigned', 'const ok = await document.execCommand("copy");');
R('thrown', 'throw document.execCommand("copy");');
R('yielded', 'function* g() { yield document.execCommand("copy"); }');
R('spread', 'f(...[document.execCommand("copy")]);');
R("a for loop's test", 'for (; !document.execCommand("copy");) retry();');
R('iterated by for…of', 'for (const v of [document.execCommand("copy")]) use(v);');
R('iterated by for await…of', 'async function g() { for await (const v of document.execCommand("copy")) use(v); }');
R('a class heritage', 'class X extends f(document.execCommand("copy")) {}');
R('exported', 'export default document.execCommand("copy");', { goal: 'module' });
R('an object literal after ; in a for head', 'for (;{ k: document.execCommand("copy") };) break;');
R('an inline handler: a nested function returns to its caller', 'x = function () { return document.execCommand("copy"); };', { goal: 'handler' });
R('an inline handler: an assignment', 'ok = document.execCommand("copy"); if (!ok) fail();', { goal: 'handler' });

// ── UNKNOWN: this module cannot tell, and says so ────────────────────────────
U('the operand of ++', 'let n = 0;\n++document.execCommand("copy");');
U('a for…in head', 'for (document.execCommand("copy").x in o) {}');
{
  const r = C.callsIn('const s = "unterminated;\ndocument.execCommand("copy");\n{');
  ok('an unbalanced source reads as UNKNOWN, not as a clean pass', r.unknown.some((u) => u.key.startsWith('unclean: ')));
  eq('an unclean source covers its whole range', r.unknown.find((u) => u.key.startsWith('unclean: ')).lines, [1, 3]);
}
{
  const lit = 'const help = "call document.execCommand(\'copy\') yourself";';
  all.push(lit);
  const r = C.callsIn(lit);
  eq('a string that mentions a copy call is not a call', r.calls, []);
  eq('a string that mentions a copy call reads as UNKNOWN', r.unknown.map((u) => u.key.slice(0, 8)), ['literal:']);
}

// ── not a copy call at all ──────────────────────────────────────────────────
eq('another command', verdicts('document.execCommand("selectAll");'), []);
eq('a command held in a variable (out of scope by construction)', verdicts('document.execCommand(cmd);'), []);
eq('a feature test', verdicts('if (typeof document.execCommand === "function") go();'), []);
eq('a bound reference', verdicts('const ex = document.execCommand.bind(document);'), []);
eq('a declaration named execCommand', verdicts('function execCommand(cmd) { return cmd; }'), []);
eq('a line comment', verdicts('// document.execCommand("copy");'), []);
eq('a block comment', verdicts('/* old:\n document.execCommand("copy");\n*/'), []);
eq('a regex that mentions it', C.callsIn('const re = /execCommand/;').calls, []);
eq('queryCommandSupported', verdicts('document.queryCommandSupported("copy");'), []);
eq('an HTML-like comment in a classic script', verdicts('<!-- document.execCommand("copy");\nx();'), []);
eq('--> at the start of a line in a classic script', verdicts('x();\n--> document.execCommand("copy");'), []);
eq('an HTML-like comment is not one in a module', verdicts('x = a <!--b;\ndocument.execCommand("copy");', { goal: 'module' }), ['discard']);

// ── the tokenizer: what hides or fakes a call ────────────────────────────────
// Each call shares a line with the trap: a string cannot cross a line break,
// so a misread on a line of its own would heal at the newline and hide.
{
  const r = C.callsIn('const q = /["\']/g; document.execCommand("copy");');
  eq('a regex with a quote in it does not open a string', r.calls.map((c) => c.verdict), ['discard']);
  eq('a regex with a quote in it leaves the source clean', r.unknown, []);
  const s = C.callsIn('const r = /[/"]+/; document.execCommand("copy");');
  eq('a regex with a slash and a quote in a class', s.calls.map((c) => c.verdict), ['discard']);
  eq('a regex with a slash in a class leaves the source clean', s.unknown, []);
}
eq('division is not a regex', verdicts('const h = a / 2 / b;\nok = document.execCommand("copy");'), ['read']);
eq('FP-05: a regex after an if head', verdicts('if (s) /"/.test(s) && document.execCommand("copy");'), ['discard']);
eq('FP-06: division after a postfix ++', verdicts('x = i++ / 2; y = "/"; document.execCommand("copy");'), ['discard']);
eq('FP-03: division after a keyword used as a property', verdicts('x = a.return / 2; y = "/"; document.execCommand("copy");'), ['discard']);
eq('FP-16: a private field', verdicts('class K { #ok = false; m() { this.#ok = document.execCommand("copy"); } }'), ['read']);
eq('FP-07: a CRLF line continuation in a string', verdicts('const s = "a\\\r\nb"; document.execCommand("copy");'), ['discard']);
eq('a template with nested braces in an interpolation',
  verdicts('const t = `${ {a: 1}.a } and ${ f(`inner ${x}`) }`;\ndocument.execCommand("copy");'), ['discard']);
eq('a call inside a template interpolation is read',
  verdicts('const t = `${ (() => { document.execCommand("copy"); return 1; })() }`;'), ['discard']);
eq('an escaped quote inside a string', verdicts('const s = "say \\"hi\\"";\ndocument.execCommand("copy");'), ['discard']);
eq('a URL in a string with //', verdicts('const u = "https://example.com";\ndocument.execCommand("copy");'), ['discard']);
eq('a U+2028 ends a line comment', verdicts('// note document.execCommand("copy");'), ['discard']);
eq('CR alone ends a line', verdicts('// note\rdocument.execCommand("copy")\rshow();'), ['discard']);
{
  const t = C.tokenize('a = b\n/re/g.test(s)');
  eq('a newline does not make / a regex after an operand', t.tokens.filter((k) => k.t === 're').length, 0);
  eq('the tokenizer reports no problem for clean code', t.problems, []);
  eq('an unterminated template is a problem', C.tokenize('x = `abc').problems.map((p) => p.reason), ['an unterminated template']);
}

// ── line, column and the call key ───────────────────────────────────────────
{
  const r = C.callsIn('a();\n\n  document.execCommand( "copy" );\n');
  eq('line', r.calls[0].line, 3);
  eq('column', r.calls[0].column, 12);
  eq('the key is the call expression, whitespace collapsed', C.keyOf(r.calls[0]), 'document.execCommand( "copy" )');
  eq('the lines span is the deciding statement', r.calls[0].lines, [3, 3]);
}

// ── HTML: what a browser runs ────────────────────────────────────────────────
const page = (html) => C.findingsIn('page/index.html', html).calls.map((c) => [c.line, c.verdict]);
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
  eq('HTML: a script with src, JSON-LD, comments and prose are not run; scripts and handlers are',
    page(html), [[9, 'discard'], [11, 'read'], [12, 'discard'], [13, 'read']]);
  eq('HTML: no UNKNOWN', C.findingsIn('page/index.html', html).unknown, []);
  const turkish = `<p>${'İ'.repeat(40)}</p>\n<script>x = 1;</script>\n<p>İ</p><script type="application/ld+json">{}</script>\n<script>\ndocument.execCommand("copy");\n</script>`;
  eq('a call after Turkish text is read on its own line', page(turkish), [[5, 'discard']]);
}
const call = 'document.execCommand("copy");';
eq('a script type with a parameter does not run', page(`<script type="text/javascript; charset=utf-8">${call}</script>`), []);
eq('a legacy JavaScript MIME type runs', page(`<script type="application/x-javascript">${call}</script>`), [[1, 'discard']]);
eq('text/livescript runs', page(`<script type="text/livescript">${call}</script>`), [[1, 'discard']]);
eq('a language attribute runs', page(`<script language="javascript">${call}</script>`), [[1, 'discard']]);
eq('an empty type runs', page(`<script type="">${call}</script>`), [[1, 'discard']]);
eq('a type with spaces around it runs', page(`<script type=" text/javascript ">${call}</script>`), [[1, 'discard']]);
eq('text/plain does not run', page(`<script type="text/plain">${call}</script>`), []);
eq('a data: URL script runs', page('<script src="data:text/javascript,document.execCommand(%22copy%22)"></script>'), [[1, 'discard']]);
eq('a base64 data: URL script runs',
  page(`<script src="data:text/javascript;base64,${Buffer.from(call).toString('base64')}"></script>`), [[1, 'discard']]);
eq('a javascript: URL runs', page('<a href="javascript:document.execCommand(\'copy\')">copy</a>'), [[1, 'discard']]);
eq('an iframe srcdoc runs', page('<iframe srcdoc="<script>document.execCommand(&quot;copy&quot;)</script>"></iframe>'), [[1, 'discard']]);
eq('an SVG script runs, CDATA and entities decoded',
  page('<svg><script><![CDATA[ document.execCommand("copy"); ]]></script><script>ok = document.execCommand(&quot;copy&quot;)</script></svg>'),
  [[1, 'discard'], [1, 'read']]);
eq('a script inside noscript does not run', page(`<noscript><script>${call}</script></noscript>`), []);
eq('an attribute with no space before it is still a handler', page('<button id="b"onclick="document.execCommand(\'copy\')">x</button>'), [[1, 'discard']]);
{
  const r = C.findingsIn('page/index.html', [
    '<!doctype html>',
    '<p>Share</p><button id="b">Copy</button><script>document.getElementById("b").onclick=function(){document.execCommand("copy");};</script>',
    '<div><button onclick="var t=1; document.execCommand(\'copy\');">x</button></div>',
  ].join('\n'));
  eq('GM-15: columns are columns of the HTML line', r.calls.map((c) => [c.line, c.column]), [[2, 106], [3, 41]]);
  const refs = C.findingsIn('page/index.html', '<b>x</b>\n<button onclick="a=&quot;x&quot;;&#10;b=1; document.execCommand(\'copy\')">x</button>');
  eq('a character reference before the call, an encoded newline among them: the markup\'s line and column',
    refs.calls.map((c) => [c.line, c.column]), [[2, 53]]);
  const crlf = C.findingsIn('page/index.html', '<p>a</p>\r\n<script>\r\n  x();\r\n  document.execCommand("copy");\r\n</script>\r\n');
  eq('a CRLF page: the markup\'s line and column', crlf.calls.map((c) => [c.line, c.column]), [[4, 12]]);
  const multi = C.findingsIn('page/index.html', '<a href="javascript:void(0);\ndocument.execCommand(\'copy\')">x</a>');
  eq('a javascript: URL answers for every line it spans', multi.calls.map((c) => c.lines), [[1, 2]]);
}
ok('.htm is HTML', C.isHtml('a/b.htm'));
eq('an .mjs file is read as a module', C.findingsIn('js/a.mjs', 'x = a <!--b;\ndocument.execCommand("copy");').calls.map((c) => c.verdict), ['discard']);

// ── reading bytes ───────────────────────────────────────────────────────────
{
  const src = '(function(){ document.execCommand("copy"); })();';
  eq('UTF-8 with a byte order mark', C.decodeSource(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(src)])).text, src);
  eq('GM-13: UTF-16LE with a byte order mark', C.decodeSource(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(src, 'utf16le')])).text, src);
  eq('UTF-16BE with a byte order mark', C.decodeSource(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(src, 'utf16le').swap16()])).text, src);
  const r = C.sourceFindings('js/x.js', Buffer.from(src, 'utf16le'));
  eq('GM-13: UTF-16 with no byte order mark is UNKNOWN, never empty', r.unknown.map((u) => u.key.slice(0, 11)), ['unreadable:']);
  eq('sourceFindings reads a UTF-16 file with a byte order mark', C.sourceFindings('js/x.js', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(src, 'utf16le')])).calls.map((c) => c.verdict), ['discard']);
}

// ── the prefilter never skips a source the reader would find something in ───
for (const src of all) ok(`mayMention is a superset: ${JSON.stringify(src).slice(0, 60)}`, C.mayMention(src));
ok('the prefilter sees through an escaped identifier', C.mayMention('document.exec\\u0043ommand("copy")'));
ok('the prefilter sees through a character reference', C.mayMention('onclick="document.&#101;xecCommand(\'copy\')"'));
ok('the prefilter sees through percent-encoding', C.mayMention('javascript:document.%65xecCommand(%27copy%27)'));
ok('the prefilter sees through base64', C.mayMention(`data:text/javascript;base64,${Buffer.from(call).toString('base64')}`));
ok('the prefilter skips what cannot hold a call', !C.mayMention('const a = 1; copy(text);'));

// ── scope ───────────────────────────────────────────────────────────────────
ok('a root module is in scope', C.inScope('404.js'));
ok('a page is in scope', C.inScope('usecase/before-after-emoji/index.html'));
ok('an .mjs module is in scope', C.inScope('js/a.mjs'));
ok('an .htm page is in scope', C.inScope('a/b.htm'));
ok('a build script is not', !C.inScope('scripts/check-copy-fallback.js'));
ok('a test is not', !C.inScope('js/printables/qr.test.js'));
ok('the middleware is not', !C.inScope('functions/_middleware.js'));
ok('a dependency is not', !C.inScope('node_modules/x/index.js'));
ok('a stylesheet is not', !C.inScope('style.css'));
ok('a study\'s reproduction script is not', !C.inScope('research/name-tracing-accent-study/data/scripts/capture.mjs'));
ok('a study\'s data harness is not', !C.inScope('research/unicode-rendering-support-study/data/harness/utg_styles_dump.js'));
ok('a study page\'s own script is in scope', C.inScope('research/unicode-rendering-support-study/study.js'));
ok('a study page is in scope', C.inScope('research/name-tracing-accent-study/index.html'));
ok('a page named data under research is in scope', C.inScope('research/data/index.html'));

// ── which scripts a page loads ──────────────────────────────────────────────
eq('script sources: root-relative, page-relative, query strings, other origins, types',
  C.scriptSrcs([
    '<script src="/js/a.js?v=2"></script>',
    '<script src="b.js"></script>',
    '<script src="../c.js#x"></script>',
    '<script src="https://ultratextgen.com/js/d.js"></script>',
    '<script src="https://cdn.example.com/e.js"></script>',
    '<script type="text/plain" src="/f.js"></script>',
    '<script src="data:text/javascript,x"></script>',
    '<script type="module" src="/js/g.mjs"></script>',
  ].join(''), 'category/bold-fonts/index.html'),
  ['category/bold-fonts/b.js', 'category/c.js', 'js/a.js', 'js/d.js', 'js/g.mjs']);
eq('script sources follow <base href>', C.scriptSrcs('<base href="/js/"><script src="a.js"></script>', 'x/index.html'), ['js/a.js']);
eq('a root page resolves against the root', C.scriptSrcs('<script src="404.js"></script>', '404.html'), ['404.js']);

// ── what is new ─────────────────────────────────────────────────────────────
{
  const disc = (src) => C.callsIn(src).calls.filter((c) => c.verdict === 'discard');
  const fresh = (a, b) => C.freshFindings(disc(a), disc(b), C.alignLines(a, b)).map((c) => c.line);
  const base = 'function a() {\n  try { document.execCommand("copy"); } catch (e) {}\n}\nfunction b() {}\n';
  eq('an unchanged file has nothing new', fresh(base, base), []);
  eq('GM-09: a call inserted above a standing one is the new one, the standing one moved down is not',
    fresh(base, `function z() {\n  document.execCommand("copy");\n}\n${base}`), [2]);
  eq('a deletion above a standing call leaves it standing', fresh(`x();\ny();\n${base}`, `x();\n${base}`), []);
  eq('GM-02: a call repaired does not license a new one',
    fresh(base, `${base.replace('try { document', 'try { ok = document')}function c() { document.execCommand("copy"); }\n`), [5]);
  eq('GM-07: an edit of the standing call\'s own line makes it the branch\'s',
    fresh(base, base.replace('catch (e) {}', 'catch (e) { /* edited */ }')), [2]);
  eq('an edit to another line of the deciding statement makes the call the branch\'s',
    fresh('btn.addEventListener("click",\n  () => document.execCommand("copy"));\n', 'btn.addEventListener("keydown",\n  () => document.execCommand("copy"));\n'), [2]);
  eq('an edit outside the deciding statement does not',
    fresh('x();\nbtn.addEventListener("click",\n  () => document.execCommand("copy"));\n', 'y();\nbtn.addEventListener("click",\n  () => document.execCommand("copy"));\n'), []);
  eq('a call whose answer the branch stopped reading, from another line, is new',
    fresh('ok =\n  document.execCommand("copy");\n', '\n  document.execCommand("copy");\n'), [2]);
  eq('an added file: everything is new', C.freshFindings([], disc(base), null).map((c) => c.line), [2]);
  const lit = 'const help = "call document.execCommand(\'copy\') yourself";';
  const u0 = C.callsIn(lit).unknown;
  const u1 = C.callsIn(`\n\n\n${lit}`).unknown;
  eq('an UNKNOWN that only moved down is not new', C.freshFindings(u0, u1, C.alignLines(lit, `\n\n\n${lit}`)), []);
  const big = C.alignLines('a\nb\nc', 'a\nx\nc', 0);
  eq('past the cell limit the changed middle counts as written', [big.changed(1), big.changed(2), big.changed(3)], [false, true, false]);
  const al = C.alignLines('a\nb\nc\nd\n', 'a\nX\nb\nc\nY\n');
  eq('alignLines maps unwritten lines and marks written ones',
    [1, 2, 3, 4, 5, 6].map((l) => (al.changed(l) ? 'W' : al.baseLine(l))), [1, 'W', 2, 3, 'W', 5]);
}

// ── the module's surface ────────────────────────────────────────────────────
for (const name of ['inScope', 'isHtml', 'mayMention', 'tokenize', 'callsIn', 'htmlSources', 'scriptSrcs', 'findingsIn',
  'decodeSource', 'sourceFindings', 'keyOf', 'alignLines', 'freshFindings', 'readText']) {
  ok(`exports ${name}`, typeof C[name] === 'function');
}

console.log(`copy-fallback: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log(`  FAIL ${f}`);
process.exit(fails.length ? 1 : 0);
