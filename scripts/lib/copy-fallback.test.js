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
 * first version of this module, and FN2- and FP2- those a second review found
 * in the parser that replaced it, each now pinned.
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
D('DW2-04: the left of ?? is looked through', 'document.execCommand("copy") ?? report(false);');
D('DW2-04: --> after an operand is a decrement and a comparison, not a comment', 'while (n --> 0) document.execCommand("copy");');
D('DW2-01: await as an identifier at a line end, inside a function', 'var ok;\nfunction copyFallback() {\n  ok = await\n  document.execCommand("copy")\n  showCopied();\n}');
// a function or class after an await or yield operator is its operand, not a
// declaration, so the statement goes on past it (found by comparing generated
// programs with a reference parser)
D('a function after await is an operand, so the statement goes on', 'async function g() { await function () {} ? 1 : document.execCommand("copy"); }');
D('an async function after await is an operand too', 'async function g() { await async function () {} ? 1 : document.execCommand("copy"); }');
D('a class after await is an operand', 'async function g() { await class {} ? 1 : document.execCommand("copy"); }');
D('a function after await on the next line is still its operand', 'async function g() { await\nfunction () {} ? 1 : document.execCommand("copy"); }');
R('a class after yield is an operand, and the ?: is yielded', 'function* g() { yield class {} ? 1 : document.execCommand("copy"); }');
D('a yield that ends its line has no operand, so a declaration follows', 'function* g() { yield\nfunction f() {} (document.execCommand("copy")); }');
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

// FN2-01: the promise a .then or .catch callback settles is followed to what reads it
D('FN2-01: a .catch fallback whose promise feeds a .then that takes nothing',
  'navigator.clipboard.writeText(t).catch(() => document.execCommand("copy")).then(() => toast("Copied"));');
D('FN2-01: .finally passes the value on to a dropped promise',
  'navigator.clipboard.writeText(t).catch(() => document.execCommand("copy")).finally(() => toast("Copied"));');
D('FN2-01: .catch passes the value on to a dropped promise', 'p.then(() => document.execCommand("copy")).catch(() => {});');
D('FN2-01: .then(() => true) replaces the answer',
  'function copy(t) { return navigator.clipboard.writeText(t).catch(() => document.execCommand("copy")).then(() => true); }');
D('FN2-01: a promise tested by if is always truthy',
  'if (navigator.clipboard.writeText(t).catch(() => document.execCommand("copy"))) toast("Copied");');
D('FN2-01: a promise tested by && is always truthy', 'p.catch(() => document.execCommand("copy")) && toast("Copied");');
D('FN2-01: the review snippet', [
  '(function () {',
  '  const btn = document.getElementById("copy");',
  '  btn.addEventListener("click", () => {',
  '    navigator.clipboard.writeText(btn.dataset.text)',
  '      .catch(() => document.execCommand("copy"))',
  '      .then(() => { btn.textContent = "Copied"; });',
  '  });',
  '})();',
].join('\n'));
D('a block-bodied callback that returns the answer, then a .then that takes nothing',
  'p.catch(() => { return document.execCommand("copy"); }).then(() => { btn.textContent = "Copied"; });');
D('a function callback, then a function that takes nothing',
  'p.catch(function () { return document.execCommand("copy"); }).then(function () { toast("Copied"); });');
D('a .then named by a computed key', 'p.catch(() => document.execCommand("copy"))["then"](() => toast("Copied"));');
D('an optional .then', 'p.catch(() => document.execCommand("copy"))?.then(() => toast("Copied"));');
D('.then with no fulfilment callback passes the value on', 'p.catch(() => document.execCommand("copy")).then(undefined, fail);');
D('a promise interpolated into a template', 'log(`${p.catch(() => document.execCommand("copy"))}`);');
D('a promise awaited as a statement', 'async function f() { await p.catch(() => document.execCommand("copy")); }');
// a function literal's return is followed to whatever holds the function
D('a function expression set as an on<event> property', 'el.onclick = function () { return document.execCommand("copy"); };');
D('a function returned to a timer', 'setTimeout(function () { return document.execCommand("copy"); }, 0);');
D('an async arrow listener with a block body', 'btn.addEventListener("click", async () => { return document.execCommand("copy"); });');
// FN2-03: ASI ends the statement before a line that starts with (
D('FN2-03: a let with no initializer', 'let copied\n(document.execCommand("copy"))\nshowCopied()');
D('FN2-03: the last of several bindings', 'var a, ok\n(document.execCommand("copy"))\nshowCopied()');
D('FN2-03: after break', 'for (;;) { if (done) break\n(document.execCommand("copy"))\n}');
D('FN2-03: after continue', 'for (;;) { if (skip) continue\n(document.execCommand("copy"))\n}');
D('FN2-03: after a break label', 'outer: for (;;) { for (;;) { if (done) break outer\n(document.execCommand("copy"))\n} }');
D('a statement after a break label that starts with an operator', 'outer: for (;;) { if (done) break outer\n-document.execCommand("copy")\n}');
D('FN2-03: after debugger', 'debugger\n(document.execCommand("copy"))');
D('FN2-03: the review snippet',
  'btn.addEventListener("click", function () {\n    let copied\n    (document.execCommand("copy"))\n    btn.textContent = "Copied"\n  });');
// FN2-04: spellings the reader decodes, which the prefilter must not skip
D('FN2-04: an identity escape in a computed member', 'document["exec\\Command"]("copy");');
D('FN2-04: an identity escape in a template key', 'document[`exec\\Command`]("copy");');
D('FN2-04: a \\u{} escape with leading zeros', 'document.\\u{000000065}xecCommand("copy");');
// FN2-09: a computed on<event> property is the same property
D('FN2-09: a computed on<event> property', 'el["onclick"] = () => document.execCommand("copy");');
D('FN2-09: a computed on<event> property, a template key, async', 'el[`onclick`] = async () => document.execCommand("copy");');
// FN2-10 and FP2-04: await outside an async function is an identifier; a block follows a block
D('FN2-10: await as an identifier, then ASI', 'var await = 0, ok;\nok = await\ndocument.execCommand("copy")\nshowCopied();');
D('FP2-04: a block after a function declaration on the same line', 'function prep() {} { document.execCommand("copy"); }');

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
R('an await that is assigned', 'async function f() { const ok = await document.execCommand("copy"); }');
R('an await that is assigned, at the top level of a module', 'const ok = await document.execCommand("copy");', { goal: 'module' });
R('await in an async arrow\'s concise body', 'const f = async () => await document.execCommand("copy");');
R('await in an async method', 'class A { async copy() { const ok = await document.execCommand("copy"); return ok; } }');
R('await in an async method whose body opens on the next line', 'const o = { async copy()\n{ const ok = await document.execCommand("copy"); return ok; } };');
R('a .then callback that takes the settled value', 'p.catch(() => document.execCommand("copy")).then((ok) => ok && toast("Copied"));');
R('a .then function that reads its arguments', 'p.catch(() => document.execCommand("copy")).then(function () { report(arguments[0]); });');
R('a .then with no fulfilment callback, then one that reads', 'p.catch(() => document.execCommand("copy")).then(null, fail).then(report);');
R('a promise awaited and assigned', 'async function f() { const ok = await p.catch(() => document.execCommand("copy")); }');
R('a promise kept in an array', 'Promise.all([p.catch(() => document.execCommand("copy"))]).then(report);');
R('a method returns to its caller', 'const o = { copy() { return document.execCommand("copy"); } };');
R('a block-bodied arrow held in a variable', 'const copy = () => { return document.execCommand("copy"); };');
// FP2-01: a function body earlier in the statement does not end it
R('FP2-01: a ternary of a block-bodied arrow and a concise one', [
  'const copySelection = navigator.clipboard',
  '  ? (text) => { return navigator.clipboard.writeText(text).then(() => true, () => false); }',
  "  : () => document.execCommand('copy');",
].join('\n'));
R('FP2-01: an async function expression in a ternary', 'const f = cond ? async function () { await x(); } : () => document.execCommand("copy");');
R('FP2-01: a block-bodied arrow before a comma', 'const done = () => { report(); }, ok = document.execCommand("copy");');
R('FP2-01: an empty arrow body in a ternary', 'x = flag ? () => {} : document.execCommand("copy");');
// FP2-03: a declared name or a class field is not an on<event> property
R('FP2-03: a const named oncopy', [
  'function copyFromTextarea(ta) {',
  "  const oncopy = () => document.execCommand('copy');",
  '  ta.focus();',
  '  ta.select();',
  '  const ok = oncopy();',
  '  return ok;',
  '}',
].join('\n'));
R('FP2-03: a let named on<event>', 'function f() { let onfallback = () => document.execCommand("copy"); return onfallback(); }');
R('FP2-03: a class field named onclick', 'class CopyButton extends HTMLElement { onclick = () => document.execCommand("copy"); }');
// FP2-04, FP2-05, FP2-09: statement boundaries the tokenizer used to misplace
R('FP2-04: a block after an if block on the same line',
  "if (!navigator.clipboard) { ta.focus(); } { ta.select(); const ok = document.execCommand('copy'); status.textContent = ok ? 'Copied' : 'Press Ctrl+C'; }");
R('FP2-05: debugger with no semicolon', 'function f(ta) {\n  ta.select()\n  debugger\n  const ok = document.execCommand("copy")\n  return ok\n}');
R('FP2-09: an object literal after await and a line break', 'async function f() { const r = await\n{ ok: document.execCommand("copy") }; return r; }');
R('FP2-09: an object literal after of and a line break', 'function f() { for (const k of\n{ ok: document.execCommand("copy") }) use(k); }');
R('FP2-09: an async function expression called on the next line', 'const run = async function (ok) { return ok }\n(document.execCommand("copy"))');
R('yield as an identifier at a line end does not end the statement', 'var yield = 1, ok;\nok = yield\n|| document.execCommand("copy");');
D('a generator\'s yield at a line end ends its statement (a restricted production)', 'function* g() { yield\n(document.execCommand("copy")) }');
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
U('a classic script\'s top-level await is an identifier, so the statement does not parse', 'const ok = await document.execCommand("copy");');
{
  const deeper = `x = ${'!'.repeat(100000)}document.execCommand("copy");`;
  all.push(deeper);
  eq('FP2-08: a nesting deeper than the parser\'s stack is UNKNOWN, not a crash', verdicts(deeper), ['unknown']);
  const deep = `const msg = ${Array.from({ length: 8000 }, (_, i) => `"w${i}"`).join(' + ')} + document.execCommand("copy");`;
  eq('FP2-08: a long operator chain gets a verdict, not a crash', verdicts(deep), ['read']);
}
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
eq('DW2-02: an HTML-like comment is not one in a module', verdicts('x = a <!--b; document.execCommand("copy");', { goal: 'module' }), ['discard']);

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
eq('FN2-08: a block after a block on the same line, then a regex',
  verdicts('var s = "";\nif (s) {} {} /[/*]/.test(s); document.execCommand("copy"); var z = [/*]*/0];\nshowCopied();'), ['discard']);
eq('FN2-08: a prefix ++ on the next line, then a regex',
  verdicts('var a, b;\na = b\n++/[/*]/.lastIndex; document.execCommand("copy"); var z = [/*]*/0];\nshowCopied();'), ['discard']);
eq('FN2-08: yield outside a generator is an identifier, divided',
  verdicts('var yield = 4, x, y;\nx = yield / 2; document.execCommand.call(document, "copy"); y = 1 / 2;\nshowCopied();'), ['discard']);
eq('FN2-10: await outside an async function is an identifier, divided',
  verdicts('var await = 4, x, y;\nx = await / 2; document.execCommand.call(document, "copy"); y = 1 / 2;\nshowCopied();'), ['discard']);
eq('yield in a generator takes a regex', verdicts('function* g() { yield /"/; document.execCommand("copy"); }'), ['discard']);
eq('await in an async function takes a regex', verdicts('async function g() { await /"/; document.execCommand("copy"); }'), ['discard']);
eq('await in a module takes a regex', verdicts('await /"/; document.execCommand("copy");', { goal: 'module' }), ['discard']);
{
  const t0 = process.hrtime.bigint();
  const r = C.callsIn(`const s = \`document.execCommand(${' '.repeat(20000)}x\`;`);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  ok(`FP2-07: white space after execCommand( in a literal reads in linear time (20,000 characters: ${ms.toFixed(0)} ms)`, ms < 1500 && r.unknown.length === 0);
}

// ── line, column and the call key ───────────────────────────────────────────
{
  const r = C.callsIn('a();\n\n  document.execCommand( "copy" );\n');
  eq('line', r.calls[0].line, 3);
  eq('column', r.calls[0].column, 12);
  eq('the key is the call expression, whitespace collapsed', C.keyOf(r.calls[0]), 'document.execCommand( "copy" )');
  eq('the lines span is the deciding statement', r.calls[0].lines, [3, 3]);
}
{
  const r = C.callsIn('function f(ta) {\n  ta.select()\n  document.execCommand("copy")\n\n  // a note\n\n  ta.blur()\n}\n');
  eq('FP2-06: a semicolon-less call\'s deciding statement ends on its own line', r.calls[0].lines, [3, 3]);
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
eq('DW2-02: an .mjs file is read as a module', C.findingsIn('js/a.mjs', 'x = a <!--b; document.execCommand("copy");').calls.map((c) => c.verdict), ['discard']);
// FP2-02: javascript: runs only where a browser navigates to it, srcdoc only on an iframe
eq('FP2-02: a bookmarklet shown in an input value is text',
  page('<input id="bm" readonly size="60" value="javascript:document.execCommand(\'copy\');">'), []);
eq('FP2-02: a title is text', page('<p title="javascript:document.execCommand(\'copy\')">x</p>'), []);
eq('FP2-02: a data-* attribute is text', page('<div data-href="javascript:void document.execCommand(\'copy\')"></div>'), []);
{
  const meta = C.findingsIn('page/index.html', '<meta name="description" content="JavaScript: what document.execCommand(\'copy\') answers">');
  eq('FP2-02: a meta description that starts JavaScript: is text', [meta.calls, meta.unknown], [[], []]);
}
eq('FP2-02: srcdoc on an element that is not an iframe is text',
  page('<img srcdoc="<script>document.execCommand(&quot;copy&quot;)</script>"><template-preview srcdoc="<script>document.execCommand(&quot;copy&quot;)</script>"></template-preview>'), []);
eq('javascript: in an area, a form action and a formaction runs',
  page('<map><area href="javascript:document.execCommand(\'copy\')"></map><form action="javascript:document.execCommand(\'copy\')"><button formaction="javascript:document.execCommand(\'copy\')">x</button></form>'),
  [[1, 'discard'], [1, 'discard'], [1, 'discard']]);
eq('javascript: in an iframe src runs', page('<iframe src="javascript:document.execCommand(\'copy\')"></iframe>'), [[1, 'discard']]);
eq('javascript: in an SVG link runs, href and xlink:href',
  page('<svg><a href="javascript:document.execCommand(\'copy\')"><text>x</text></a><a xlink:href="javascript:document.execCommand(\'copy\')"><text>y</text></a></svg>'),
  [[1, 'discard'], [1, 'discard']]);
// FN2-05: a data: URL as Chromium parses and decodes it
eq('FN2-05: a C0 control before data:', page('<script src="&#1;data:text/javascript,document.execCommand(\'copy\');showCopied()"></script>'), [[1, 'discard']]);
eq('FN2-05: a tab inside the scheme', page('<script src="da&#9;ta:text/javascript,document.execCommand(\'copy\')"></script>'), [[1, 'discard']]);
eq('FN2-05: a line break before the colon', page('<script src="data\n:text/javascript,document.execCommand(\'copy\')"></script>'), [[1, 'discard']]);
eq('a line break in a data: URL body stays, as Chromium keeps it',
  page('<script src="data:text/javascript,x = document.exec\nCommand(\'copy\')"></script>'), []);
eq('FN2-05: a UTF-16LE charset',
  page(`<script src="data:text/javascript;charset=utf-16le;base64,${Buffer.from(call, 'utf16le').toString('base64')}"></script>`), [[1, 'discard']]);
eq('FN2-05: a UTF-16 byte order mark',
  page(`<script src="data:text/javascript;base64,${Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(call, 'utf16le')]).toString('base64')}"></script>`), [[1, 'discard']]);
{
  const be = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(call, 'utf16le').swap16()]);
  const pct = [...be].map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
  eq('a UTF-16BE body, percent-encoded', page(`<script src="data:text/javascript,${pct}"></script>`), [[1, 'discard']]);
}
// FN2-06: a data: URL document a frame renders runs its scripts
eq('FN2-06: a data:text/html document in an iframe',
  page('<iframe src="data:text/html,<script>document.execCommand(\'copy\');parent.postMessage(\'copied\',\'*\')</script>"></iframe>'), [[1, 'discard']]);
eq('FN2-06: in an object', page('<object data="data:text/html,<script>document.execCommand(\'copy\')</script>"></object>'), [[1, 'discard']]);
eq('FN2-06: in an embed', page('<embed src="data:text/html,<script>document.execCommand(\'copy\')</script>">'), [[1, 'discard']]);
eq('a data:text/plain frame is not a document', page('<iframe src="data:text/plain,<script>document.execCommand(\'copy\')</script>"></iframe>'), []);
// FN2-07: the white space Chromium strips from a classic script's type
eq('FN2-07: a type led by U+3000 runs', page(`<script type="　text/javascript">${call}</script>`), [[1, 'discard']]);
eq('FN2-07: a type ended by U+3000 runs', page(`<script type="text/javascript　">${call}</script>`), [[1, 'discard']]);
eq('FN2-07: U+2003, U+205F, U+1680 and U+2028 pad a type too',
  page([' ', ' ', ' ', ' '].map((w) => `<script type="${w}text/javascript">${call}</script>`).join('')), [[1, 'discard'], [1, 'discard'], [1, 'discard'], [1, 'discard']]);
eq('FN2-07: U+00A0 and U+0085 do not', page(`<script type=" text/javascript">${call}</script><script type="\u0085text/javascript">${call}</script>`), []);
eq('FN2-07: U+3000 does not pad a module type', page(`<script type="　module">${call}</script>`), []);
// FN2-04: references the HTML parser decodes, leading zeros included
eq('FN2-04: references with leading zeros',
  page('<button onclick="document.&#x0000000065;xecCommand(\'copy\')">x</button>\n<button onclick="document.&#0000000101;xecCommand(\'copy\')">x</button>'),
  [[1, 'discard'], [2, 'discard']]);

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
ok('FN2-04: the prefilter sees through an identity escape', C.mayMention('document["exec\\Command"]("copy");'));
ok('FN2-04: the prefilter sees through a \\u{} escape with leading zeros', C.mayMention('document.\\u{000000065}xecCommand("copy");'));
ok('FN2-04: the prefilter sees through a hex reference with leading zeros', C.mayMention('onclick="document.&#x0000000065;xecCommand(\'copy\')"'));
ok('FN2-04: the prefilter sees through a decimal reference with leading zeros', C.mayMention('onclick="document.&#0000000101;xecCommand(\'copy\')"'));
ok('the prefilter sees through UTF-16 base64', C.mayMention(`data:text/javascript;charset=utf-16le;base64,${Buffer.from(call, 'utf16le').toString('base64')}`));
ok('the prefilter sees through a tab in a data: scheme', C.mayMention(`da\tta:text/javascript;base64,${Buffer.from(call).toString('base64')}`));
ok('the prefilter sees through a named reference in a data: URL', C.mayMention(`data&colon;text/javascript;base64,${Buffer.from(call).toString('base64')}`));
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
// FN2-02: what else a page loads
eq('FN2-02: a module an inline module imports',
  C.scriptSrcs('<script type="module">import "/js/bubble/bubbleExplorer.js";</script>', 'privacy/index.html'), ['js/bubble/bubbleExplorer.js']);
eq('import from, export from, relative and bare specifiers',
  C.scriptSrcs('<script type="module">import { a } from "./a.js";\nimport * as b from "../b.js";\nexport { c } from "/js/c.js";\nimport d from "lodash";</script>', 'x/index.html'),
  ['b.js', 'js/c.js', 'x/a.js']);
eq('an import whose braces span lines', C.scriptSrcs('<script type="module">import {\n  a,\n  b\n} from "/js/a.js"\nconsole.log(a)</script>', 'x/index.html'), ['js/a.js']);
eq('FN2-02: import() in a classic script', C.scriptSrcs('<script>import("/js/bubble/bubbleExplorer.js");</script>', 'privacy/index.html'), ['js/bubble/bubbleExplorer.js']);
eq('a static import in a classic script does not run, so loads nothing', C.scriptSrcs('<script>import "/js/a.js";</script>', 'x/index.html'), []);
eq('FN2-02: a script in an iframe srcdoc',
  C.scriptSrcs('<iframe srcdoc="<script src=\'/js/bubble/bubbleExplorer.js\'></script>"></iframe>', 'privacy/index.html'), ['js/bubble/bubbleExplorer.js']);
eq('a srcdoc document resolves against its parent\'s base', C.scriptSrcs('<base href="/js/"><iframe srcdoc="<script src=\'a.js\'></script>"></iframe>', 'x/index.html'), ['js/a.js']);
eq('a data: URL document reaches this site by absolute URLs only',
  C.scriptSrcs('<iframe src="data:text/html,<script src=\'/js/a.js\'></script><script src=\'https://ultratextgen.com/js/b.js\'></script>"></iframe>', 'x/index.html'), ['js/b.js']);
eq('FN2-07: a script whose type U+3000 pads is a load', C.scriptSrcs('<script type="　text/javascript" src="/js/a.js"></script>', 'x/index.html'), ['js/a.js']);
// GM2-01: what a script file loads, and what a page's code loads
eq('GM2-01: a loader names its script from the root', C.loadsOf('header.js', 'var s = document.createElement("script"); s.src = "/js/search/site-search.js";'), ['js/search/site-search.js']);
eq('GM2-01: a loader argument names it too', C.loadsOf('js/kana/kanaChart.js', 'P = await loadModule("/js/printables/printablePdf.js", () => ns().pdf);'), ['js/printables/printablePdf.js']);
eq('GM2-01: this site\'s absolute URL is a load, another origin\'s is not',
  C.loadsOf('js/a.js', 'load("https://www.ultratextgen.com/js/b.js"); load("https://cdn.example/js/c.js");'), ['js/b.js']);
eq('GM2-01: a relative URL a script file hands the document names no file (each page resolves it differently)', C.loadsOf('js/a.js', 's.src = "x/y.js";'), []);
eq('GM2-01: a module file\'s relative import resolves against the module', C.loadsOf('js/boot.mjs', 'import "./x.js";\nimport("../y.mjs");'), ['js/x.js', 'y.mjs']);
eq('GM2-01: a .js file loaded as a module may import too', C.loadsOf('js/boot.js', 'import { a } from "./x.js";'), ['js/x.js']);
eq('GM2-01: a URL built at run time names nothing', C.loadsOf('js/a.js', 's.src = "/js/" + name + ".js"; t.src = `/js/${name}.js`;'), []);
eq('GM2-01: a bare name is not a path (GTM\'s event name)', C.loadsOf('x/index.html', '<script>dataLayer.push({ event: "gtm.js" });</script>'), []);
eq('GM2-01: an inline script that creates a script element loads it', C.loadsOf('x/index.html', '<script>var s = document.createElement("script"); s.src = "../js/a.js";</script>'), ['js/a.js']);
eq('GM2-01: document.write of a script element loads it', C.loadsOf('x/index.html', '<script>document.write(\'<script src="/js/a.js"><\\/script>\');</script>'), ['js/a.js']);
eq('GM2-01: an on* handler that loads a script loads it', C.loadsOf('x/index.html', '<button onclick="load(\'/js/a.js\')">go</button>'), ['js/a.js']);
eq('GM2-01: a mention in a comment loads nothing', C.loadsOf('js/a.js', '/* see js/bubble/bubbleExplorer.js and /js/b.js */'), []);
// GM2-01: whether some page runs a script, through any chain
{
  const files = {
    'index.html': ['js/loader.js'],
    'js/loader.js': ['js/lazy.js'],
    'js/unused.js': ['js/orphan.js'],
    'about/index.html': [],
  };
  const mentions = { 'loader.js': ['index.html'], 'lazy.js': ['js/loader.js'], 'orphan.js': ['js/unused.js'], 'unused.js': [], 'mentioned.js': ['about/index.html'], 'broken.js': ['bad/index.html', 'js/loader.js'] };
  const site = {
    mentioning: (name) => mentions[name] || [],
    loadsMany: (rels) => rels.map((r) => (r === 'bad/index.html' ? null : (files[r] || []))),
  };
  eq('GM2-01: a script a page loads runs', C.reached('js/loader.js', site).chain, ['index.html', 'js/loader.js']);
  eq('GM2-01: a script a page\'s script loads runs, through it', C.reached('js/lazy.js', site).chain, ['index.html', 'js/loader.js', 'js/lazy.js']);
  eq('GM2-01: a script only a script no page runs loads runs nowhere', C.reached('js/orphan.js', site).live, false);
  eq('GM2-01: a page that names a script without loading it does not run it', C.reached('js/mentioned.js', site).live, false);
  const br = C.reached('js/broken.js', site);
  eq('GM2-01: a page that could not be read leaves the answer unproven', [br.live, br.unread], [false, ['bad/index.html']]);
}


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
  eq('FP2-06: an edit to a comment below a semicolon-less call does not make it the branch\'s',
    fresh('function f() {\n  document.execCommand("copy")\n\n  // a note\n  x()\n}\n', 'function f() {\n  document.execCommand("copy")\n\n  // a note, edited\n  x()\n}\n'), []);
  eq('a call whose answer the branch stopped reading, from another line, is new',
    fresh('ok =\n  document.execCommand("copy");\n', '\n  document.execCommand("copy");\n'), [2]);
  eq('an added file: everything is new', C.freshFindings([], disc(base), null).map((c) => c.line), [2]);
  const lit = 'const help = "call document.execCommand(\'copy\') yourself";';
  const u0 = C.callsIn(lit).unknown;
  const u1 = C.callsIn(`\n\n\n${lit}`).unknown;
  eq('an UNKNOWN that only moved down is not new', C.freshFindings(u0, u1, C.alignLines(lit, `\n\n\n${lit}`)), []);
  const big = C.alignLines('a\nb\nm\nd\nc', 'a\nx\nm\ny\nc', 0);
  eq('DW2-03: past the cell limit the whole changed middle counts as written, an unchanged line in it too',
    [1, 2, 3, 4, 5].map((l) => big.changed(l)), [false, true, true, true, false]);
  const within = C.alignLines('a\nb\nm\nd\nc', 'a\nx\nm\ny\nc');
  eq('within the cell limit an unchanged line in the middle is not written', [1, 2, 3, 4, 5].map((l) => within.changed(l)), [false, true, false, true, false]);
  const al = C.alignLines('a\nb\nc\nd\n', 'a\nX\nb\nc\nY\n');
  eq('alignLines maps unwritten lines and marks written ones',
    [1, 2, 3, 4, 5, 6].map((l) => (al.changed(l) ? 'W' : al.baseLine(l))), [1, 'W', 2, 3, 'W', 5]);
}

// ── git grep's answer ───────────────────────────────────────────────────────
// git grep reports an object it cannot read and goes on, then exits 1 as if
// nothing matched: that is an error, never "no match"
{
  const r = (status, stdout, stderr) => ({ status, stdout: Buffer.from(stdout), stderr: Buffer.from(stderr) });
  const thrown = (res) => { try { C.grepMatches(res); return null; } catch (e) { return e.message; } };
  eq('git grep: matches are its output', C.grepMatches(r(0, 'a.html\0b.js\0', '')).toString(), 'a.html\0b.js\0');
  eq('git grep: exit 1 with nothing on stderr is no match', C.grepMatches(r(1, '', '')).length, 0);
  eq('git grep: the exit status decides, not stray output: exit 1 is no match', C.grepMatches(r(1, 'a.html\0', '')).length, 0);
  eq('git grep: an object it could not read is an error, though it exits 1',
    thrown(r(1, '', "error: 'HEAD:index.html': unable to read 59dc4cfadd1c\n")), "git grep: error: 'HEAD:index.html': unable to read 59dc4cfadd1c");
  eq('git grep: and when it matched elsewhere', thrown(r(0, 'b.js\0', "error: 'HEAD:index.html': unable to read 59dc4cfadd1c\n")) !== null, true);
  eq('git grep: a fatal exit is an error', thrown(r(128, '', 'fatal: bad revision \'nope\'\n')), "git grep: fatal: bad revision 'nope'");
  eq('git grep: a warning is not', C.grepMatches(r(0, 'a.html\0', 'warning: a note\n')).toString(), 'a.html\0');
  eq('git grep: git that would not start is an error', thrown({ error: new Error('spawn git ENOENT') }), 'spawn git ENOENT');
}

// ── the module's surface ────────────────────────────────────────────────────
for (const name of ['inScope', 'isHtml', 'mayServe', 'mayMention', 'tokenize', 'callsIn', 'htmlSources', 'pageParser', 'grepMatches', 'scriptSrcs', 'loadsOf', 'reached', 'sitePath', 'importSpecifiers', 'findingsIn',
  'decodeSource', 'sourceFindings', 'keyOf', 'alignLines', 'freshFindings', 'readText']) {
  ok(`exports ${name}`, typeof C[name] === 'function');
}

console.log(`copy-fallback: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log(`  FAIL ${f}`);
process.exit(fails.length ? 1 : 0);
