'use strict';
/**
 * copy-fallback.js: the one definition of a copy fallback that cannot know
 * whether it copied.
 *
 * `document.execCommand("copy")` answers whether it copied: true, or false
 * when the browser refused. A fallback that throws that answer away goes on
 * to confirm, count or report regardless, so a refused copy reads as a
 * success. Most of the false "Copied" confirmations repaired in 2026-11 and
 * 2026-12 had that shape (docs/architecture/copy-share-save.md).
 *
 * Every execCommand("copy") call gets one of three verdicts.
 *
 *   READ     the answer reaches something that can act on it: assigned,
 *            declared, returned, thrown, yielded, passed as an argument,
 *            tested (if, while, switch, the left of && or ||, the test of
 *            ?:, a for loop's test), kept in an array or object, used as an
 *            object or a function, interpolated into a template, or returned
 *            from an arrow function to a caller this module cannot see.
 *   DISCARD  nothing can see it. Looking through await, !, ~, unary + and -,
 *            parentheses, binary operators, ??, the right of && and ||, a
 *            branch of ?: and the last operand of a comma, the answer ends
 *            as an expression statement, a for loop's init or update, a
 *            comma operand before the last, the operand of void, typeof or
 *            delete, the body of an arrow function the platform calls and
 *            ignores (a listener, a timer, an observer, forEach, finally,
 *            an on<event> property), or the return value of an inline
 *            handler, which only cancels the default action. A .then or
 *            .catch callback's answer is followed into the promise it
 *            settles.
 *   UNKNOWN  this module cannot tell, and says so rather than guess: a
 *            source it cannot tokenize cleanly, a statement it cannot parse,
 *            a position it does not classify, or a copy call written inside
 *            a string, template or regex literal.
 *
 * Reading the answer is necessary, not sufficient: `ok = execCommand(...)`
 * followed by an unconditional "Copied" is READ here. Only
 * check:runtime-smoke, which presses the control with both paths refused,
 * catches that. Data flow is not followed either: an answer returned from a
 * function is READ whatever its caller does.
 *
 * How a source is read. JavaScript is tokenized by the ECMAScript lexical
 * grammar (Unicode and escaped identifiers, every line terminator, Annex B
 * HTML-like comments outside modules, regex-versus-division by the token
 * context that acorn's tokenizer uses, extended with the colon and ASI cases
 * it leaves to its parser), then the statement holding each call is parsed
 * with operator precedence. HTML is parsed by parse5 through cheerio, the
 * declared build-time dependency, so a script is what a browser would run:
 * an inline classic or module script by the HTML standard's type rules
 * (exact JavaScript MIME essence, so "text/javascript; charset=utf-8" does
 * not run), the text of a script whose src is a data: URL, SVG scripts with
 * entities and CDATA decoded, every on* attribute as a function body,
 * javascript: URLs, and iframe srcdoc documents. A command name is a string
 * or template literal, cooked, compared case-insensitively.
 *
 * Out of scope by construction, and absent from the tree on 2026-12-08: a
 * command name that is not a literal (a variable, a concatenation), an
 * execCommand reached through an alias or a bound copy, and a copy call
 * inside a string that is later evaluated (reported UNKNOWN when the string
 * spells the call).
 *
 * Callers: scripts/audit-copy-fallback.js (whole site) and
 * scripts/check-copy-fallback.js (the gate, new findings only).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

// Paths that never run in a visitor's browser: build scripts, the Pages
// middleware, tests, dependencies, and the Node scripts a study publishes in
// research/<study>/data/ so a reader can reproduce it (a study page's own
// script sits beside its index.html and stays in scope).
const NOT_BROWSER = [/^scripts\//, /^functions\//, /^node_modules\//, /^\.github\//, /^research\/[^/]+\/data\//,
  /\.(?:test|spec)\.m?js$/];
const JS_FILE = /\.m?js$/i;
const HTML_FILE = /\.html?$/i;

/** Whether a repo-relative path is browser runtime this module reads. */
function inScope(rel) {
  const p = rel.split(path.sep).join('/');
  if (!JS_FILE.test(p) && !HTML_FILE.test(p)) return false;
  return !NOT_BROWSER.some((re) => re.test(p));
}
const isHtml = (rel) => HTML_FILE.test(rel);

// ── the prefilter ──────────────────────────────────────────────────────────
// A source can only hold a call if, once every encoding this module undoes is
// undone, it spells execCommand. The encodings: HTML character references
// (attribute values, SVG script text), percent-encoding and base64 (data: and
// javascript: URLs), and JavaScript escapes (\u and \u{} in identifiers;
// \x, octal and line continuations in a computed member's string). Undoing
// all of them, twice for one nested in another, over-approximates, so the
// prefilter never skips a source the reader would find a call in.
const NAMED = { amp: '&', bsol: '\\', lpar: '(', rpar: ')', quot: '"', apos: "'", grave: '`', percnt: '%', num: '#' };
const cp = (n) => (n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd');
function mayMention(text) {
  if (text.includes('execCommand')) return true;
  if (!/[&\\%]|base64/i.test(text)) return false;
  let t = text;
  for (let pass = 0; pass < 2; pass++) {
    t = t.replace(/data:[^,]{0,200}?;\s*base64\s*,([A-Za-z0-9+/=%\s]+)/gi, (m, b) => {
      try { return Buffer.from(b.replace(/%([0-9a-f]{2})/gi, (x, h) => String.fromCharCode(parseInt(h, 16))), 'base64').toString('utf8'); } catch { return m; }
    });
    t = t.replace(/&#(?:[xX]([0-9a-fA-F]{1,8})|([0-9]{1,9}));?|&([a-zA-Z]+);|%([0-9a-fA-F]{2})/g, (m, h, d, name, pct) => {
      if (h !== undefined) return cp(parseInt(h, 16));
      if (d !== undefined) return cp(Number(d));
      if (name !== undefined) return NAMED[name] ?? NAMED[name.toLowerCase()] ?? m;
      return String.fromCharCode(parseInt(pct, 16));
    });
    t = t.replace(/\\u\{([0-9a-fA-F]{1,8})\}|\\u([0-9a-fA-F]{4})|\\x([0-9a-fA-F]{2})|\\([0-7]{1,3})|\\(?:\r\n|[\r\n\u2028\u2029])/g,
      (m, b, u, x, o) => (b !== undefined ? cp(parseInt(b, 16)) : u !== undefined ? cp(parseInt(u, 16))
        : x !== undefined ? cp(parseInt(x, 16)) : o !== undefined ? cp(parseInt(o, 8)) : ''));
    if (t.includes('execCommand')) return true;
  }
  return false;
}

// ── tokenizer ──────────────────────────────────────────────────────────────
// Token types: name (identifier or keyword; v = cooked name), priv (#name),
// num, str (v = cooked value), tpl (a template with no substitution; v =
// cooked or null), tplH / tplM / tplT (a template's head, middles and tail
// around `${ }`), re, p (punctuator; v = its text).
// Every token carries: s, e (source offsets), nl (a line terminator before
// it), ex (an expression may start here), parent (index of the innermost
// enclosing bracket token, -1 at top level). Brackets carry pair; `{` carries
// blk ('stat' | 'expr' | 'fnexpr'); `:` carries colon ('ternary' | 'prop' |
// 'case' | 'label' | 'other'); names carry prop (after . or ?.) and esc.

const RESERVED = new Set(['break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete',
  'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in',
  'instanceof', 'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var',
  'void', 'while', 'with']);
const LITERAL_WORDS = new Set(['this', 'super', 'null', 'true', 'false']);
const BEFORE_EXPR_WORDS = new Set(['case', 'default', 'do', 'else', 'return', 'throw', 'new', 'extends', 'in',
  'instanceof', 'typeof', 'void', 'delete']);
const P4 = new Set(['>>>=']);
const P3 = new Set(['...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=']);
const P2 = new Set(['=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '%=', '&=',
  '|=', '^=', '<<', '>>', '**']);
const P1 = new Set('{}()[];,<>+-*%&|^!~?:=.@'.split(''));
const BEFORE_EXPR_P = new Set(['[', '{', '(', ',', ';', ':', '?', '=>', '...', '=', '+=', '-=', '*=', '/=', '%=',
  '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=', '??=', '!', '~', '||', '&&', '|', '^', '&', '==',
  '!=', '===', '!==', '<', '>', '<=', '>=', '<<', '>>', '>>>', '+', '-', '%', '*', '/', '**', '??']);

// Token contexts, after acorn's tokenizer: what a `{` or `(` opened decides
// whether an expression may follow its closer, so whether `/` starts a regex.
const B_STAT = { k: '{', x: false };
const B_EXPR = { k: '{', x: true };
const B_TMPL = { k: '${', x: false };
const P_STAT = { k: '(', x: false };
const P_EXPR = { k: '(', x: true };
const F_STAT = { k: 'fn', x: false };
const F_EXPR = { k: 'fn', x: true };

const isLT = (c) => c === 10 || c === 13 || c === 0x2028 || c === 0x2029;
const ZS = /\p{Zs}/u;
const isWS = (c) => c === 9 || c === 11 || c === 12 || c === 32 || c === 0xa0 || c === 0xfeff || (c > 127 && ZS.test(String.fromCharCode(c)));
const ID_START = /\p{ID_Start}/u;
const ID_PART = /\p{ID_Continue}/u;
const isIdStart = (c) => (c < 128
  ? (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 36 || c === 95
  : ID_START.test(String.fromCodePoint(c)));
const isIdPart = (c) => (c < 128
  ? (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 36 || c === 95
  : c === 0x200c || c === 0x200d || ID_PART.test(String.fromCodePoint(c)));
const isDigit = (c) => c >= 48 && c <= 57;
const HEX = /^[0-9a-fA-F]+$/;
const NUM = /(?:0[xX][0-9a-fA-F_]*|0[oO][0-7_]*|0[bB][01_]*|(?:[0-9][0-9_]*(?:\.[0-9_]*)?|\.[0-9][0-9_]*)(?:[eE][+-]?[0-9_]+)?)n?/y;

const isP = (t, v) => !!t && t.t === 'p' && t.v === v;
const isKw = (t, v) => !!t && t.t === 'name' && !t.esc && !t.prop && t.v === v;
const isWord = (t, v) => !!t && t.t === 'name' && !t.esc && !t.prop && t.v === v;

/** One escape sequence at src[j] === '\\': { v: cooked text or null (invalid), next }. */
function cookEscape(src, j, inTemplate) {
  const d = src[j + 1];
  if (d === undefined) return { v: null, next: j + 1 };
  switch (d) {
    case 'n': return { v: '\n', next: j + 2 };
    case 't': return { v: '\t', next: j + 2 };
    case 'r': return { v: '\r', next: j + 2 };
    case 'b': return { v: '\b', next: j + 2 };
    case 'f': return { v: '\f', next: j + 2 };
    case 'v': return { v: '\v', next: j + 2 };
    case '\r': return { v: '', next: src[j + 2] === '\n' ? j + 3 : j + 2 };
    case '\n': case '\u2028': case '\u2029': return { v: '', next: j + 2 };
    case 'x': {
      const h = src.slice(j + 2, j + 4);
      return h.length === 2 && HEX.test(h) ? { v: String.fromCharCode(parseInt(h, 16)), next: j + 4 } : { v: null, next: j + 2 };
    }
    case 'u': {
      if (src[j + 2] === '{') {
        const e = src.indexOf('}', j + 3);
        const h = e < 0 ? '' : src.slice(j + 3, e);
        if (!h || !HEX.test(h) || parseInt(h, 16) > 0x10ffff) return { v: null, next: e < 0 ? j + 2 : e + 1 };
        return { v: String.fromCodePoint(parseInt(h, 16)), next: e + 1 };
      }
      const h = src.slice(j + 2, j + 6);
      return h.length === 4 && HEX.test(h) ? { v: String.fromCharCode(parseInt(h, 16)), next: j + 6 } : { v: null, next: j + 2 };
    }
    default: break;
  }
  if (d >= '0' && d <= '7') {
    if (d === '0' && !isDigit(src.charCodeAt(j + 2))) return { v: '\0', next: j + 2 };
    if (inTemplate) return { v: null, next: j + 2 };
    let k = j + 1;
    let s = '';
    while (k < j + 4 && src[k] >= '0' && src[k] <= '7' && parseInt(s + src[k], 8) <= 255) s += src[k++];
    return { v: String.fromCharCode(parseInt(s, 8)), next: k };
  }
  if (d === '8' || d === '9') return inTemplate ? { v: null, next: j + 2 } : { v: d, next: j + 2 };
  const c = String.fromCodePoint(src.codePointAt(j + 1));
  return { v: c, next: j + 1 + c.length };
}

/** An identifier name at src[pos]: { v, end, esc, bad } or null when none starts there. */
function readIdent(src, pos) {
  let j = pos;
  let v = '';
  let esc = false;
  let bad = false;
  while (j < src.length) {
    const c = src.codePointAt(j);
    if (c === 92) {
      if (src[j + 1] !== 'u') { bad = true; break; }
      const r = cookEscape(src, j, false);
      const ch = r.v === null ? null : r.v.codePointAt(0);
      if (ch === null || ch === undefined || !(v ? isIdPart(ch) : isIdStart(ch))) { bad = true; break; }
      v += r.v;
      esc = true;
      j = r.next;
      continue;
    }
    if (!(v ? isIdPart(c) : isIdStart(c))) break;
    const ch = String.fromCodePoint(c);
    v += ch;
    j += ch.length;
  }
  if (!v) return bad ? { v: '', end: j, esc, bad } : null;
  return { v, end: j, esc, bad };
}

/**
 * Tokenize a JavaScript source. `goal` is 'script' (Annex B HTML-like
 * comments allowed) or 'module'. Returns { tokens, problems }: a problem is
 * anything that makes the reading doubtful (an unterminated literal or
 * comment, an unexpected character, a bracket that does not match).
 */
function tokenize(src, goal = 'script') {
  const T = [];
  const problems = [];
  const n = src.length;
  let pos = 0;
  let nl = false;
  let lineStart = true;
  let exprAllowed = true;
  const ctx = [B_STAT];
  const open = []; // { i: bracket token index, q: pending `?`, caseOpen }
  const topLevel = { i: -1, q: 0, caseOpen: false };
  const level = () => (open.length ? open[open.length - 1] : topLevel);
  const cur = () => ctx[ctx.length - 1];
  const problem = (at, reason) => problems.push({ at, reason });
  const last = () => (T.length ? T[T.length - 1] : null);
  const lineEnd = (from) => {
    let j = from;
    while (j < n && !isLT(src.charCodeAt(j))) j++;
    return j;
  };
  const push = (tok) => {
    const prev = last();
    tok.nl = nl;
    tok.ex = exprAllowed;
    // `i++` can be neither called nor indexed, so a `(`, `[` or template after
    // a postfix operator starts an expression (after ASI), though `/` there
    // is still division.
    if (prev && prev.t === 'p' && (prev.v === '++' || prev.v === '--') && !prev.ex
      && ((tok.t === 'p' && (tok.v === '(' || tok.v === '[')) || tok.t === 'tpl' || tok.t === 'tplH')) tok.ex = true;
    tok.parent = level().i;
    T.push(tok);
    nl = false;
    lineStart = false;
    return T.length - 1;
  };
  const openBracket = (i) => open.push({ i, q: 0, caseOpen: false });
  // Close the innermost bracket of the wanted kind with token i; returns the opener or -1.
  const closeBracket = (i, want) => {
    const tok = T[i];
    for (let k = open.length - 1; k >= 0; k--) {
      const o = T[open[k].i];
      const fits = want === 'tpl' ? (o.t === 'tplH' || o.t === 'tplM') : (o.t === 'p' && o.v === want);
      if (!fits) continue;
      if (k !== open.length - 1) problem(tok.s, `${tok.t === 'p' ? tok.v : '}'} closes a bracket opened before the innermost one`);
      const oi = open[k].i;
      open.length = k;
      o.pair = i;
      tok.pair = oi;
      tok.parent = o.parent;
      return oi;
    }
    problem(tok.s, `an unmatched ${tok.t === 'p' ? tok.v : '}'}`);
    return -1;
  };
  const tokBeforeExpr = (t) => {
    if (!t) return false;
    if (t.t === 'p') return BEFORE_EXPR_P.has(t.v);
    if (t.t === 'name') return !t.esc && !t.prop && BEFORE_EXPR_WORDS.has(t.v);
    return false;
  };
  const endsOperandTok = (t) => !!t && (['num', 'str', 're', 'tpl', 'tplT', 'priv'].includes(t.t)
    || (t.t === 'name' && (t.prop || t.esc || !RESERVED.has(t.v) || LITERAL_WORDS.has(t.v)) && t.v !== 'await' && t.v !== 'yield')
    || (t.t === 'p' && (t.v === ')' || t.v === ']' || t.v === '}')));
  const braceIsBlock = (prev, braceNl) => {
    const parent = cur();
    if (parent === F_EXPR || parent === F_STAT) return true;
    if (!prev) return true;
    if (isP(prev, ':')) return prev.colon === 'label' || prev.colon === 'case';
    if (isKw(prev, 'return') || (prev.t === 'name' && !prev.prop && exprAllowed && (prev.v === 'yield' || prev.v === 'of' || prev.v === 'await'))) return braceNl;
    if (isP(prev, ';')) return cur() !== P_STAT; // in a for head, `;` separates expressions
    if (isKw(prev, 'else') || isKw(prev, 'do') || isKw(prev, 'try') || isKw(prev, 'finally') || isKw(prev, 'catch')
      || isP(prev, ')') || isP(prev, '=>')) return true;
    if (isWord(prev, 'static')) return true;
    if (isP(prev, '{')) return parent === B_STAT;
    if (endsOperandTok(prev) && braceNl) return true; // ASI, then a block
    if (isKw(prev, 'var') || isKw(prev, 'const') || prev.t === 'name') return false;
    return !exprAllowed;
  };
  // Template text from src[from] to the closing backtick or the next `${`.
  const readTemplate = (from) => {
    let j = from;
    let v = '';
    while (j < n) {
      const ch = src[j];
      if (ch === '`') return { end: j + 1, head: false, v, ok: true };
      if (ch === '$' && src[j + 1] === '{') return { end: j + 2, head: true, v, ok: true };
      if (ch === '\\') {
        const r = cookEscape(src, j, true);
        if (v !== null) v = r.v === null ? null : v + r.v;
        j = r.next;
        continue;
      }
      if (ch === '\r') { if (v !== null) v += '\n'; j += src[j + 1] === '\n' ? 2 : 1; continue; }
      if (v !== null) v += ch;
      j++;
    }
    return { end: n, head: false, v, ok: false };
  };

  if (src.startsWith('#!')) pos = lineEnd(0);
  while (pos < n) {
    const c = src.charCodeAt(pos);
    if (isLT(c)) { pos += c === 13 && src.charCodeAt(pos + 1) === 10 ? 2 : 1; nl = true; lineStart = true; continue; }
    if (isWS(c)) { pos++; continue; }
    if (c === 47 && src.charCodeAt(pos + 1) === 47) { pos = lineEnd(pos); continue; }
    if (c === 47 && src.charCodeAt(pos + 1) === 42) {
      const e = src.indexOf('*/', pos + 2);
      if (e < 0) { problem(pos, 'an unterminated block comment'); pos = n; break; }
      if (/[\n\r\u2028\u2029]/.test(src.slice(pos, e))) { nl = true; lineStart = true; }
      pos = e + 2;
      continue;
    }
    if (goal !== 'module') {
      // Annex B: `<!--` starts a single-line comment anywhere a token could;
      // `-->` does at the start of a line.
      if (c === 60 && src.startsWith('<!--', pos)) { pos = lineEnd(pos); continue; }
      if (c === 45 && lineStart && src.startsWith('-->', pos)) { pos = lineEnd(pos); continue; }
    }
    const start = pos;
    const prev = last();

    if (c === 92 || isIdStart(src.codePointAt(pos))) {
      const r = readIdent(src, pos);
      if (!r) { problem(pos, 'a stray backslash'); pos++; continue; }
      if (r.bad) problem(r.end, 'an invalid escape in an identifier');
      if (!r.v) { pos = Math.max(r.end, pos + 1); continue; }
      pos = r.end;
      const prop = isP(prev, '.') || isP(prev, '?.');
      const tok = T[push({ t: 'name', v: r.v, s: start, e: pos, esc: r.esc, prop })];
      if (!tok.esc && !prop && RESERVED.has(tok.v)) {
        if (tok.v === 'function' || tok.v === 'class') {
          const asExpr = tokBeforeExpr(prev) && !isKw(prev, 'else')
            && !(isP(prev, ';') && cur() !== P_STAT)
            && !(isKw(prev, 'return') && tok.nl)
            && !(isP(prev, ':') && (prev.colon === 'label' || prev.colon === 'case'))
            && !(isP(prev, '{') && cur() === B_STAT);
          ctx.push(asExpr ? F_EXPR : F_STAT);
          exprAllowed = false;
        } else {
          if (tok.v === 'case' || tok.v === 'default') level().caseOpen = true;
          exprAllowed = BEFORE_EXPR_WORDS.has(tok.v);
        }
      } else if (!prop && !tok.esc && ((tok.v === 'of' && !tok.ex) || tok.v === 'yield' || tok.v === 'await')) {
        exprAllowed = true;
      } else {
        exprAllowed = false;
      }
      continue;
    }
    if (c === 35) { // #
      const r = readIdent(src, pos + 1);
      if (!r || !r.v) { problem(pos, 'a stray #'); pos++; continue; }
      pos = r.end;
      push({ t: 'priv', v: r.v, s: start, e: pos });
      exprAllowed = false;
      continue;
    }
    if (isDigit(c) || (c === 46 && isDigit(src.charCodeAt(pos + 1)))) {
      NUM.lastIndex = pos;
      const m = NUM.exec(src);
      pos += m ? m[0].length : 1;
      push({ t: 'num', v: null, s: start, e: pos });
      exprAllowed = false;
      continue;
    }
    if (c === 34 || c === 39) {
      let j = pos + 1;
      let v = '';
      let ok = false;
      while (j < n) {
        const ch = src[j];
        if (ch === src[pos]) { ok = true; j++; break; }
        if (ch === '\n' || ch === '\r') break;
        if (ch === '\\') {
          const r = cookEscape(src, j, false);
          if (v !== null) v = r.v === null ? null : v + r.v;
          j = r.next;
          continue;
        }
        if (v !== null) v += ch;
        j++;
      }
      if (!ok) problem(pos, 'an unterminated string');
      pos = Math.min(j, n);
      push({ t: 'str', v, s: start, e: pos });
      exprAllowed = false;
      continue;
    }
    if (c === 96) {
      const r = readTemplate(pos + 1);
      if (!r.ok) problem(pos, 'an unterminated template');
      pos = r.end;
      const i = push({ t: r.head ? 'tplH' : 'tpl', v: r.v, s: start, e: pos });
      T[i].tstart = i;
      if (r.head) { openBracket(i); ctx.push(B_TMPL); exprAllowed = true; } else exprAllowed = false;
      continue;
    }
    if (c === 125 && open.length && (T[level().i].t === 'tplH' || T[level().i].t === 'tplM')) {
      const r = readTemplate(pos + 1);
      if (!r.ok) problem(pos, 'an unterminated template');
      pos = r.end;
      const i = push({ t: r.head ? 'tplM' : 'tplT', v: r.v, s: start, e: pos });
      const oi = closeBracket(i, 'tpl');
      T[i].tstart = oi >= 0 ? T[oi].tstart : i;
      if (cur() === B_TMPL) ctx.pop();
      if (r.head) { openBracket(i); ctx.push(B_TMPL); exprAllowed = true; } else exprAllowed = false;
      continue;
    }
    if (c === 47) { // `/`: a regex where an expression may start, else division
      if (exprAllowed) {
        let j = pos + 1;
        let inClass = false;
        let ok = false;
        while (j < n) {
          const ch = src.charCodeAt(j);
          if (isLT(ch)) break;
          if (ch === 92) { if (j + 1 < n && isLT(src.charCodeAt(j + 1))) break; j += 2; continue; }
          if (ch === 91) inClass = true;
          else if (ch === 93) inClass = false;
          else if (ch === 47 && !inClass) { ok = true; j++; break; }
          j++;
        }
        if (!ok) problem(pos, 'an unterminated regular expression');
        while (ok && j < n && isIdPart(src.codePointAt(j))) j += String.fromCodePoint(src.codePointAt(j)).length;
        pos = Math.min(j, n);
        push({ t: 're', v: null, s: start, e: pos });
        exprAllowed = false;
        continue;
      }
      const v = src[pos + 1] === '=' ? '/=' : '/';
      pos += v.length;
      push({ t: 'p', v, s: start, e: pos });
      exprAllowed = true;
      continue;
    }

    let v = null;
    if (P4.has(src.substr(pos, 4))) v = src.substr(pos, 4);
    else if (P3.has(src.substr(pos, 3))) v = src.substr(pos, 3);
    else if (P2.has(src.substr(pos, 2))) v = src.substr(pos, 2);
    else if (P1.has(src[pos])) v = src[pos];
    if (v === '?.' && isDigit(src.charCodeAt(pos + 2))) v = '?'; // a ? .5 : b
    if (!v) {
      const ch = String.fromCodePoint(src.codePointAt(pos));
      problem(pos, `an unexpected character ${JSON.stringify(ch)}`);
      pos += ch.length;
      continue;
    }
    const braceNl = nl; // a brace's kind is decided before the token joins the stream
    pos += v.length;
    const i = push({ t: 'p', v, s: start, e: pos });
    const tok = T[i];
    switch (v) {
      case '(': {
        const head = isKw(prev, 'if') || isKw(prev, 'for') || isKw(prev, 'while') || isKw(prev, 'with')
          || (isWord(prev, 'await') && isKw(T[i - 2], 'for'));
        if (head) tok.ex = false; // `for await (` opens a loop head, not an expression
        ctx.push(head ? P_STAT : P_EXPR);
        openBracket(i);
        exprAllowed = true;
        break;
      }
      case '[':
        openBracket(i);
        exprAllowed = true;
        break;
      case '{': {
        const block = braceIsBlock(prev, braceNl);
        tok.blk = block ? (cur() === F_EXPR ? 'fnexpr' : 'stat') : 'expr';
        ctx.push(block ? B_STAT : B_EXPR);
        openBracket(i);
        exprAllowed = true;
        break;
      }
      case ')': case '}': {
        closeBracket(i, v === ')' ? '(' : '{');
        if (ctx.length === 1) { exprAllowed = true; break; }
        let out = ctx.pop();
        if (out === B_STAT && cur().k === 'fn') out = ctx.pop();
        exprAllowed = !out.x;
        break;
      }
      case ']':
        closeBracket(i, '[');
        exprAllowed = false;
        break;
      case ':': {
        const L = level();
        const o = L.i >= 0 ? T[L.i] : null;
        if (L.q > 0) { L.q--; tok.colon = 'ternary'; } else if (o && isP(o, '{') && o.blk === 'expr') tok.colon = 'prop';
        else if (L.caseOpen) { L.caseOpen = false; tok.colon = 'case'; } else if (!o || (isP(o, '{') && o.blk !== 'expr')) tok.colon = 'label';
        else tok.colon = 'other';
        if (cur().k === 'fn') ctx.pop();
        exprAllowed = true;
        break;
      }
      case '?':
        level().q++;
        exprAllowed = true;
        break;
      case ';':
        level().q = 0;
        level().caseOpen = false;
        exprAllowed = true;
        break;
      case '++': case '--':
        break; // unchanged: after a postfix operator an operand has ended
      default:
        exprAllowed = BEFORE_EXPR_P.has(v);
    }
  }
  for (const L of open) problem(T[L.i].s, `an unclosed ${T[L.i].t === 'p' ? T[L.i].v : '${'}`);
  return { tokens: T, problems };
}

// ── parsing the statement around a call ────────────────────────────────────
class ParseStop extends Error {}
const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=', '??=']);
const BIN_PREC = {
  '??': 1, '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '===': 6, '!==': 6,
  '<': 7, '>': 7, '<=': 7, '>=': 7, instanceof: 7, in: 7, '<<': 8, '>>': 8, '>>>': 8,
  '+': 9, '-': 9, '*': 10, '/': 10, '%': 10, '**': 11,
};
const LOGICAL = new Set(['&&', '||', '??']);
const PREFIX_P = new Set(['!', '~', '+', '-', '++', '--']);
const PREFIX_WORDS = new Set(['typeof', 'void', 'delete', 'await']);

/**
 * An expression parser over tokens[from, to). Bracketed contents are not
 * parsed: a group, an array or object literal, a call's arguments and a
 * function's body are each one unit, so the tree holds the structure of one
 * bracket level, which is all a verdict needs. Node: { k, s, e, kids, ... }
 * with s and e the first and last token index.
 */
function parser(T, from, to) {
  let i = from;
  const at = (k = 0) => (i + k < to ? T[i + k] : null);
  const stop = (why) => { throw new ParseStop(why); };
  const closeOf = (j) => {
    const c = T[j].pair;
    if (typeof c !== 'number' || c < j || c >= to) stop('an unclosed bracket');
    return c;
  };
  const skipGroup = () => { const c = closeOf(i); i = c + 1; return c; };
  const skipTemplate = () => {
    if (at().t === 'tpl') { i++; return i - 1; }
    let j = i;
    while (T[j] && T[j].t !== 'tplT') {
      const c = T[j].pair;
      if (typeof c !== 'number' || c <= j || c >= to) stop('an unclosed template');
      j = c;
    }
    if (!T[j]) stop('an unclosed template');
    i = j + 1;
    return j;
  };
  const node = (k, s, e, kids = [], extra = {}) => ({ k, s, e, kids, ...extra });

  function expression() {
    const first = assign();
    if (!isP(at(), ',')) return first;
    const kids = [first];
    while (isP(at(), ',')) { i++; kids.push(assign()); }
    return node('seq', first.s, kids[kids.length - 1].e, kids);
  }
  function assign() {
    const t = at();
    if (!t) stop('the end of the statement');
    if (isP(t, '...')) { const s = i; i++; const arg = assign(); return node('spread', s, arg.e, [arg]); }
    if (isWord(t, 'yield')) {
      const s = i;
      i++;
      if (isP(at(), '*')) i++;
      const nx = at();
      if (!nx || nx.nl || (nx.t === 'p' && [')', ']', '}', ',', ';', ':'].includes(nx.v))) return node('yield', s, i - 1);
      const arg = assign();
      return node('yield', s, arg.e, [arg]);
    }
    const arrow = tryArrow();
    if (arrow) return arrow;
    const left = conditional();
    const op = at();
    if (op && op.t === 'p' && ASSIGN_OPS.has(op.v)) {
      i++;
      const right = assign();
      return node('assign', left.s, right.e, [left, right], { op: op.v });
    }
    return left;
  }
  function tryArrow() {
    const s = i;
    let j = i;
    if (isWord(at(), 'async')) {
      const nx = at(1);
      if (nx && !nx.nl && (nx.t === 'name' || isP(nx, '('))) j = i + 1;
    }
    const p = j < to ? T[j] : null;
    if (!p) return null;
    let arrowAt;
    if (p.t === 'name' && !p.prop && (p.esc || !RESERVED.has(p.v))) arrowAt = j + 1;
    else if (isP(p, '(') && typeof p.pair === 'number' && p.pair < to) arrowAt = p.pair + 1;
    else return null;
    if (arrowAt >= to || !isP(T[arrowAt], '=>') || T[arrowAt].nl) return null;
    i = arrowAt + 1;
    if (isP(at(), '{')) { const c = skipGroup(); return node('arrow', s, c, [], { block: true }); }
    const body = assign();
    return node('arrow', s, body.e, [body], { block: false });
  }
  function conditional() {
    const test = binary(1);
    if (!isP(at(), '?')) return test;
    i++;
    const cons = assign();
    if (!isP(at(), ':')) stop('a ?: with no :');
    i++;
    const alt = assign();
    return node('cond', test.s, alt.e, [test, cons, alt]);
  }
  function binPrec(t) {
    if (!t) return null;
    if (t.t === 'p') return BIN_PREC[t.v] ?? null;
    if (isKw(t, 'in') || isKw(t, 'instanceof')) return BIN_PREC[t.v];
    return null;
  }
  function binary(minPrec) {
    let left = unary();
    for (;;) {
      const t = at();
      const prec = binPrec(t);
      if (prec === null || prec < minPrec) return left;
      i++;
      const right = binary(t.v === '**' ? prec : prec + 1);
      left = node(LOGICAL.has(t.v) ? 'logic' : 'bin', left.s, right.e, [left, right], { op: t.v });
    }
  }
  function unary() {
    const t = at();
    if (!t) stop('the end of the statement');
    if ((t.t === 'p' && PREFIX_P.has(t.v)) || (t.t === 'name' && !t.esc && !t.prop && PREFIX_WORDS.has(t.v))) {
      const s = i;
      i++;
      const arg = unary();
      return node(t.v === '++' || t.v === '--' ? 'update' : 'unary', s, arg.e, [arg], { op: t.v });
    }
    const e = callMember(true);
    const nx = at();
    if (nx && nx.t === 'p' && (nx.v === '++' || nx.v === '--') && !nx.nl) { i++; return node('update', e.s, i - 1, [e], { op: nx.v }); }
    return e;
  }
  function callMember(allowCalls) {
    let e;
    if (isKw(at(), 'new')) {
      const s = i;
      i++;
      if (isP(at(), '.')) {
        i += 2; // new.target
        e = node('id', s, i - 1);
      } else {
        const callee = callMember(false);
        let args = null;
        if (isP(at(), '(')) { args = i; skipGroup(); }
        e = node('new', s, i - 1, [callee], { args });
      }
    } else {
      e = primary();
    }
    for (;;) {
      const t = at();
      if (!t) return e;
      if (isP(t, '.')) {
        i++;
        const nm = at();
        if (!nm || (nm.t !== 'name' && nm.t !== 'priv')) stop('a member name');
        i++;
        e = node('member', e.s, i - 1, [e], { name: nm.t === 'name' ? nm.v : null });
        continue;
      }
      if (isP(t, '?.')) {
        if (!allowCalls) return e;
        i++;
        const nm = at();
        if (nm && (nm.t === 'name' || nm.t === 'priv')) { i++; e = node('member', e.s, i - 1, [e], { name: nm.t === 'name' ? nm.v : null }); continue; }
        if (isP(nm, '(')) { const a = i; const c = skipGroup(); e = node('call', e.s, c, [e], { args: a }); continue; }
        if (isP(nm, '[')) { const c = skipGroup(); e = node('member', e.s, c, [e], { name: null }); continue; }
        stop('?.');
      }
      if (isP(t, '[')) { const c = skipGroup(); e = node('member', e.s, c, [e], { name: null }); continue; }
      if (isP(t, '(')) {
        if (!allowCalls) return e;
        const a = i;
        const c = skipGroup();
        e = node('call', e.s, c, [e], { args: a });
        continue;
      }
      if (t.t === 'tpl' || t.t === 'tplH') { const c = skipTemplate(); e = node('tagged', e.s, c, [e]); continue; }
      return e;
    }
  }
  function primary() {
    const t = at();
    if (!t) stop('the end of the statement');
    const s = i;
    switch (t.t) {
      case 'num': case 'str': case 're': case 'tpl': case 'priv':
        i++;
        return node('lit', s, s);
      case 'tplH': {
        const c = skipTemplate();
        return node('tpl', s, c);
      }
      case 'name': {
        if (t.esc || t.prop || !RESERVED.has(t.v) || LITERAL_WORDS.has(t.v) || t.v === 'import') {
          if (!t.esc && t.v === 'async' && isKw(at(1), 'function') && !at(1).nl) { i++; return fn(s); }
          i++;
          return node('id', s, s, [], { name: t.v });
        }
        if (t.v === 'function') return fn(s);
        if (t.v === 'class') {
          i++;
          if (at() && at().t === 'name' && !isKw(at(), 'extends')) i++;
          let heritage = null;
          if (isKw(at(), 'extends')) { i++; heritage = callMember(true); }
          if (!isP(at(), '{')) stop('a class body');
          const c = skipGroup();
          return node('class', s, c, heritage ? [heritage] : []);
        }
        return stop(`the keyword ${t.v}`);
      }
      case 'p':
        if (t.v === '(') { const c = skipGroup(); return node('paren', s, c); }
        if (t.v === '[') { const c = skipGroup(); return node('arr', s, c); }
        if (t.v === '{') { const c = skipGroup(); return node('obj', s, c); }
        return stop(`the punctuator ${t.v}`);
      default:
        return stop('a token that starts no expression');
    }
  }
  function fn(s) {
    i++; // function
    if (isP(at(), '*')) i++;
    if (at() && at().t === 'name') i++;
    if (!isP(at(), '(')) stop('function parameters');
    skipGroup();
    if (!isP(at(), '{')) stop('a function body');
    const c = skipGroup();
    return node('fn', s, c);
  }
  return {
    expression,
    assign,
    get pos() { return i; },
  };
}

/** The path from `root` to the first node `pred` accepts, or null. */
function pathTo(root, pred) {
  const trail = [];
  const visit = (nd) => {
    trail.push(nd);
    if (pred(nd)) return true;
    for (const k of nd.kids) if (k && visit(k)) return true;
    trail.pop();
    return false;
  };
  return visit(root) ? trail : null;
}

// ── classification ─────────────────────────────────────────────────────────
// Calls whose callback's return value the platform ignores.
const IGNORES_RETURN = new Set(['addEventListener', 'removeEventListener', 'setTimeout', 'setInterval',
  'requestAnimationFrame', 'queueMicrotask', 'requestIdleCallback', 'forEach', 'finally',
  'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'PerformanceObserver']);
// Calls whose callback's return value settles the promise they return.
const SETTLES_PROMISE = new Set(['then', 'catch']);
const CONTINUE_P = new Set(['.', '?.', '(', '[', ',', '?', ':', '=>', '||', '&&', '??', '|', '^', '&', '==', '!=',
  '===', '!==', '<', '>', '<=', '>=', '<<', '>>', '>>>', '+', '-', '*', '/', '%', '**', ...ASSIGN_OPS]);
const RESTRICTED = new Set(['return', 'break', 'continue', 'throw', 'yield']);

function endsOperand(t) {
  if (!t) return false;
  switch (t.t) {
    case 'num': case 'str': case 're': case 'tpl': case 'tplT': case 'priv': return true;
    case 'name': return (t.prop || t.esc || !RESERVED.has(t.v) || LITERAL_WORDS.has(t.v)) && t.v !== 'await' && t.v !== 'yield';
    case 'p': return t.v === ')' || t.v === ']' || t.v === '}' || ((t.v === '++' || t.v === '--') && !t.ex);
    default: return false;
  }
}
function continues(t) {
  // `(`, `[` and a template continue the previous expression as a call,
  // member or tag, unless an expression starts there (after `i++`).
  if (isP(t, '(') || isP(t, '[') || t.t === 'tpl' || t.t === 'tplH') return !t.ex;
  if (t.t === 'p') return CONTINUE_P.has(t.v);
  return isKw(t, 'in') || isKw(t, 'instanceof');
}
const closesHead = (T, o) => ['if', 'for', 'while', 'with'].some((w) => isKw(T[o - 1], w))
  || (isWord(T[o - 1], 'await') && isKw(T[o - 2], 'for'));

/** Where the statement holding token `k` (at the level inside bracket B) starts. */
function statementStart(T, B, k) {
  let j = k;
  for (;;) {
    const q = j - 1;
    if (q < 0 || q === B) return j;
    const tq = T[q];
    const tj = T[j];
    if (isP(tq, ';')) return j;
    if (isP(tq, ':') && (tq.colon === 'label' || tq.colon === 'case')) return j;
    if (isKw(tq, 'else') || isKw(tq, 'do')) return j;
    if (tq.t === 'name' && !tq.esc && !tq.prop && RESTRICTED.has(tq.v) && tj.nl) return j;
    if (tq.t === 'tplT') {
      if (tj.nl && !continues(tj)) return j;
      j = tq.tstart;
      continue;
    }
    if (isP(tq, ')') || isP(tq, ']') || isP(tq, '}')) {
      const o = tq.pair;
      if (typeof o !== 'number') return j;
      if (isP(tq, '}') && T[o].blk === 'stat') return j;
      if (isP(tq, ')') && closesHead(T, o)) return j;
      if (tj.nl && !continues(tj)) return j;
      j = o;
      continue;
    }
    if (endsOperand(tq) && tj.nl && !continues(tj)) return j;
    j = q;
  }
}

/** The ranges [a, b) of bracket B's content split by its own commas. */
function items(T, B, a, b) {
  const out = [];
  let s = a;
  for (let k = a; k < b; k++) if (T[k].parent === B && isP(T[k], ',')) { out.push([s, k]); s = k + 1; }
  out.push([s, b]);
  return out;
}

/** What bracket B's content is. */
function roleOf(T, B) {
  if (B < 0) return 'stmts';
  const o = T[B];
  if (o.t === 'tplH' || o.t === 'tplM') return 'interp';
  if (o.v === '{') return o.blk === 'expr' ? 'object' : 'stmts';
  if (o.v === '[') return o.ex ? 'array' : 'computed';
  const after = typeof o.pair === 'number' ? T[o.pair + 1] : null;
  if (after && isP(after, '=>')) return 'params';
  if (o.ex) return 'group';
  const prev = T[B - 1];
  if (['if', 'while', 'switch', 'with'].some((w) => isKw(prev, w))) return 'test';
  if (isKw(prev, 'for') || (isWord(prev, 'await') && isKw(T[B - 2], 'for'))) return 'for';
  if (isKw(prev, 'catch') || isKw(prev, 'function') || isP(prev, '*')) return 'params';
  if (prev && prev.t === 'name' && isKw(T[B - 2], 'function')) return 'params';
  // a method: name(params) {, but not a class heritage: extends mixin(Base) {
  if (after && isP(after, '{') && !after.nl && !isKw(T[chainStart(T, B) - 1], 'extends')) return 'params';
  return 'args';
}

/** Whether the `{` at k opens a function or method body. */
function isFunctionBody(T, k) {
  const prev = T[k - 1];
  if (isP(prev, '=>')) return true;
  if (!isP(prev, ')') || typeof prev.pair !== 'number') return false;
  return roleOf(T, prev.pair) === 'params' && !isKw(T[prev.pair - 1], 'catch');
}
/** Whether bracket B lies inside a function body, so a `return` there leaves that function. */
function insideFunction(T, B) {
  for (let k = B; k >= 0; k = T[k].parent) if (isP(T[k], '{') && isFunctionBody(T, k)) return true;
  return false;
}

/** The name a call's argument list belongs to: `x.then(` → 'then'. */
function calleeName(T, B) {
  let j = B - 1;
  if (isP(T[j], '?.')) j--;
  const t = T[j];
  if (!t) return null;
  if (t.t === 'name') return t.v;
  if (isP(t, ']') && t.pair === j - 2 && (T[j - 1].t === 'str' || T[j - 1].t === 'tpl')) return T[j - 1].v;
  return null;
}

/** Whether an assignment target is an on<event> handler property. */
const isHandlerTarget = (nd) => (nd.k === 'member' || nd.k === 'id') && typeof nd.name === 'string' && /^on[a-z]+$/.test(nd.name);

/**
 * Follow a value up one parsed range. Returns { v: 'read' | 'discard' |
 * 'unknown', why } when a node decides, or { v: 'root', mode } when the value
 * reaches the range's top. mode is 'answer' (the call's answer) or 'function'
 * (an arrow function whose concise body is the answer).
 */
function climb(trail, mode) {
  for (let d = trail.length - 1; d > 0; d--) {
    const child = trail[d];
    const up = trail[d - 1];
    if (mode === 'function') {
      if (up.k === 'assign' && child === up.kids[1] && isHandlerTarget(up.kids[0])) {
        return { v: 'discard', why: 'the body of an arrow function set as an on<event> property, which ignores its answer' };
      }
      return { v: 'read', why: 'returned from an arrow function to its caller' };
    }
    switch (up.k) {
      case 'member': case 'call': case 'tagged': case 'new':
        return { v: 'read', why: 'its answer is used as an object or a function' };
      case 'unary':
        if (up.op === 'void' || up.op === 'typeof' || up.op === 'delete') return { v: 'discard', why: `${up.op} throws its answer away` };
        continue;
      case 'update':
        return { v: 'unknown', why: 'the operand of ++ or --' };
      case 'bin':
        continue;
      case 'logic':
        if (up.op !== '??' && child === up.kids[0]) return { v: 'read', why: `${up.op} tests its answer` };
        continue;
      case 'cond':
        if (child === up.kids[0]) return { v: 'read', why: '?: tests its answer' };
        continue;
      case 'assign':
        if (child === up.kids[1]) return { v: 'read', why: 'its answer is assigned' };
        return { v: 'unknown', why: 'an assignment target' };
      case 'seq':
        if (child !== up.kids[up.kids.length - 1]) return { v: 'discard', why: 'a comma expression drops every operand but the last' };
        continue;
      case 'spread':
        return { v: 'read', why: 'its answer is spread' };
      case 'class':
        return { v: 'read', why: 'its answer is extended by a class' };
      case 'yield':
        return { v: 'read', why: 'its answer is yielded' };
      case 'arrow':
        mode = 'function';
        continue;
      default:
        return { v: 'unknown', why: `a position inside ${up.k}` };
    }
  }
  return { v: 'root', mode };
}

const DECL_WORDS = new Set(['var', 'let', 'const']);
/** Whether the statement at token s declares: var, const, or let followed by a binding. */
function declares(T, s) {
  const w = T[s];
  if (!w || w.t !== 'name' || w.esc || w.prop || !DECL_WORDS.has(w.v)) return false;
  if (w.v !== 'let') return true;
  const nx = T[s + 1];
  return !!nx && (nx.t === 'name' || isP(nx, '[') || isP(nx, '{'));
}

/**
 * The verdict for one execCommand("copy") call, given the index of its
 * argument list's `(`. Returns { verdict, why, lo, hi } with lo..hi the
 * token range the verdict was read from.
 */
function classify(T, argsAt, goal) {
  let pred = (nd) => (nd.k === 'call' || nd.k === 'new') && nd.args === argsAt;
  let anchor = argsAt;
  let mode = 'answer';
  let lo = argsAt;
  let hi = typeof T[argsAt].pair === 'number' ? T[argsAt].pair : argsAt;
  const done = (v, why) => ({ verdict: v, why, lo, hi });
  for (let hop = 0; hop < 64; hop++) {
    const B = T[anchor].parent;
    const end = B < 0 ? T.length : T[B].pair;
    if (typeof end !== 'number') return done('unknown', 'an unclosed bracket around the call');
    const role = roleOf(T, B);
    let range;
    let kind = role;
    if (role === 'stmts') {
      let s = statementStart(T, B, anchor);
      kind = 'expr';
      if (isKw(T[s], 'return')) { kind = 'return'; s++; } else if (isKw(T[s], 'throw')) { kind = 'throw'; s++; } else if (isKw(T[s], 'case')) { kind = 'case'; s++; } else if (isKw(T[s], 'export')) {
        s++;
        if (isKw(T[s], 'default')) { kind = 'export'; s++; }
      }
      if (declares(T, s)) { kind = 'decl'; s++; } else if (isWord(T[s], 'static') && T[s + 1] && !isP(T[s + 1], '=') && !isP(T[s + 1], '(')) s++;
      range = [s, end];
    } else if (role === 'for') {
      const semis = [];
      for (let k = B + 1; k < end; k++) if (T[k].parent === B && isP(T[k], ';')) semis.push(k);
      if (semis.length === 2) {
        const clauses = [[B + 1, semis[0]], [semis[0] + 1, semis[1]], [semis[1] + 1, end]];
        const idx = clauses.findIndex(([a, b]) => anchor >= a && anchor < b);
        range = clauses[idx];
        kind = ['forInit', 'forTest', 'forUpdate'][idx];
        if (idx === 0 && declares(T, range[0])) { kind = 'decl'; range = [range[0] + 1, range[1]]; }
      } else {
        let k = B + 1;
        while (k < end && !(T[k].parent === B && (isKw(T[k], 'in') || isWord(T[k], 'of')))) k++;
        if (k >= end || anchor < k) return done('unknown', 'a for…in or for…of head');
        range = [k + 1, end];
        kind = 'forOf';
      }
    } else if (role === 'object' || role === 'args' || role === 'array' || role === 'params') {
      const it = items(T, B, B + 1, end).find(([a, b]) => anchor >= a && anchor < b);
      if (!it) return done('unknown', 'a position this module does not place');
      range = it;
      if (role === 'object') {
        let k = it[0];
        while (k < it[1] && !(T[k].parent === B && isP(T[k], ':') && T[k].colon === 'prop')) k++;
        if (k < it[1] && anchor > k) { range = [k + 1, it[1]]; kind = 'propValue'; } else kind = 'objectItem';
      }
    } else {
      range = [B + 1, end];
    }

    const [a, b] = range;
    lo = Math.min(lo, a);
    if (a > anchor) return done('unknown', 'the call could not be placed in its statement');
    const P = parser(T, a, b);
    const single = role === 'args' || role === 'array' || role === 'params' || kind === 'propValue' || kind === 'objectItem' || kind === 'forOf';
    let root;
    try {
      root = single ? P.assign() : P.expression();
    } catch (e) {
      if (e instanceof ParseStop) return done('unknown', `a statement this module cannot parse (${e.message})`);
      throw e;
    }
    hi = Math.max(hi, Math.min(P.pos, T.length - 1));
    const trail = pathTo(root, pred);
    if (!trail) return done('unknown', 'the call could not be placed in its statement');
    const r = climb(trail, mode);
    if (r.v !== 'root') return done(r.v, r.why);
    mode = r.mode;
    if (single || role !== 'stmts') {
      if (P.pos < b) return done('unknown', 'a position this module does not parse to its end');
    }

    if (mode === 'function') {
      if (role === 'group') { pred = (nd) => nd.k === 'paren' && nd.s === B; anchor = B; continue; }
      if (role === 'args') {
        const name = calleeName(T, B);
        if (IGNORES_RETURN.has(name)) {
          // the callee decides, so its call is part of the deciding statement
          lo = Math.min(lo, chainStart(T, B));
          if (typeof T[B].pair === 'number') hi = Math.max(hi, T[B].pair);
          return done('discard', `the body of an arrow function passed to ${name}, which ignores its answer`);
        }
        if (SETTLES_PROMISE.has(name)) {
          mode = 'answer';
          pred = (nd) => nd.k === 'call' && nd.args === B;
          anchor = B;
          continue;
        }
      }
      return done('read', 'returned from an arrow function to its caller');
    }

    switch (kind) {
      case 'expr': {
        const ended = P.pos >= b || isP(T[P.pos], ';') || T[P.pos].nl;
        if (!ended) return done('unknown', 'a statement that does not end where this module expects');
        return done('discard', 'an expression statement drops its answer');
      }
      case 'return':
        if (goal === 'handler' && !insideFunction(T, B)) return done('discard', "an inline handler's return value only cancels the default action");
        return done('read', 'its answer is returned');
      case 'throw': return done('read', 'its answer is thrown');
      case 'case': return done('read', 'its answer is compared by switch');
      case 'export': return done('read', 'its answer is exported');
      case 'decl': return done('unknown', 'a declaration with no initializer');
      case 'forInit': return done('discard', "a for loop's init drops its answer");
      case 'forUpdate': return done('discard', "a for loop's update drops its answer");
      case 'forTest': return done('read', "a for loop's test reads its answer");
      case 'forOf': return done('read', 'its answer is iterated by for…in or for…of');
      case 'propValue': return done('read', 'its answer is kept in an object');
      case 'objectItem': return done('unknown', 'an object key or method');
      case 'args': return done('read', 'its answer is an argument');
      case 'array': return done('read', 'its answer is kept in an array');
      case 'params': return done('unknown', 'a parameter position');
      case 'test': return done('read', 'its answer is tested');
      case 'computed': return done('read', 'its answer is a computed key');
      case 'interp': return done('read', 'its answer is interpolated');
      case 'group':
        pred = (nd) => nd.k === 'paren' && nd.s === B;
        anchor = B;
        continue;
      default:
        return done('unknown', `a ${kind} position`);
    }
  }
  return done('unknown', 'nested more deeply than this module follows');
}

// ── finding the calls ──────────────────────────────────────────────────────
/** The cooked, lower-cased literal an argument range holds, or null. */
function literalOf(T, range) {
  let [a, b] = range;
  while (b - a >= 2 && isP(T[a], '(') && T[a].pair === b - 1) { a++; b--; }
  if (b - a !== 1) return null;
  const t = T[a];
  return (t.t === 'str' || t.t === 'tpl') && typeof t.v === 'string' ? t.v.toLowerCase() : null;
}
/** Whether tokens [a, b) are a plain callee chain: names, dots, member and call brackets. */
function simpleChain(T, a, b) {
  if (a >= b) return false;
  for (let k = a; k < b; k++) {
    const t = T[k];
    if (t.t === 'name' || t.t === 'priv' || isP(t, '.') || isP(t, '?.')) continue;
    if ((isP(t, '[') || isP(t, '(')) && typeof t.pair === 'number' && t.pair < b && !t.ex) { k = t.pair; continue; }
    if (isP(t, '(') && t.ex && t.pair === b - 1) return simpleChain(T, k + 1, b - 1);
    return false;
  }
  return true;
}
/** Every execCommand call in a token stream whose command is the literal "copy": [{ at, args }]. */
function copyCalls(T) {
  const out = [];
  for (let k = 0; k < T.length; k++) {
    const t = T[k];
    let after;
    if (t.t === 'name' && t.v === 'execCommand') {
      if (isKw(T[k - 1], 'function')) continue;
      after = k + 1;
    } else if ((t.t === 'str' || t.t === 'tpl') && t.v === 'execCommand' && isP(T[k - 1], '[') && !T[k - 1].ex && isP(T[k + 1], ']')) {
      after = k + 2;
    } else continue;
    let x = after;
    while (isP(T[x], ')') && typeof T[x].pair === 'number' && T[T[x].pair].ex && simpleChain(T, T[x].pair + 1, x)) x++;
    let args = null;
    let which = 'direct';
    if (isP(T[x], '(') && !T[x].ex) args = x;
    else if (isP(T[x], '?.') && isP(T[x + 1], '(')) args = x + 1;
    else if (x === after && (isP(T[x], '.') || isP(T[x], '?.')) && T[x + 1] && T[x + 1].t === 'name' && (T[x + 1].v === 'call' || T[x + 1].v === 'apply')) {
      let y = x + 2;
      if (isP(T[y], '?.')) y++;
      if (isP(T[y], '(')) { args = y; which = T[x + 1].v; }
    }
    if (args === null || typeof T[args].pair !== 'number') continue;
    const list = items(T, args, args + 1, T[args].pair);
    let cmd = null;
    if (which === 'apply') {
      const it = list[1];
      if (it && isP(T[it[0]], '[') && T[it[0]].ex && T[it[0]].pair === it[1] - 1) cmd = literalOf(T, items(T, it[0], it[0] + 1, it[1] - 1)[0]);
    } else {
      const it = list[which === 'call' ? 1 : 0];
      if (it) cmd = literalOf(T, it);
    }
    if (cmd === 'copy') out.push({ at: k, args });
  }
  return out;
}
/** Where the callee chain ending at token k starts, for a call's key and display. */
function chainStart(T, k) {
  let i = k;
  if (T[k].t !== 'name' && isP(T[k - 1], '[')) i = k - 1;
  const startOf = (j) => {
    const t = T[j];
    if (!t) return -1;
    if ((isP(t, ')') || isP(t, ']')) && typeof t.pair === 'number') return t.pair;
    if (t.t === 'tplT' || t.t === 'tpl') return t.tstart;
    if (t.t === 'name' || t.t === 'priv' || t.t === 'str' || t.t === 'num') return j;
    return -1;
  };
  for (let guard = 0; guard < 100000; guard++) {
    const p = T[i - 1];
    if (!p) return i;
    let j = -1;
    if (isP(p, '.') || isP(p, '?.')) j = startOf(i - 2);
    else if ((isP(T[i], '(') || isP(T[i], '[') || T[i].t === 'tpl' || T[i].t === 'tplH') && !T[i].ex) j = startOf(i - 1);
    if (j < 0) return i;
    i = j;
  }
  return i;
}

const squash = (s) => s.replace(/\s+/g, ' ').trim();
// A copy call spelled inside a literal: real code a misreading would hide, or
// a string evaluated later. Either way it is not read, and says so.
const LITERAL_CALL = /execCommand\s*(?:\?\.\s*)?\(\s*\(?\s*['"`]?\s*copy\b/i;
const LITERAL_TYPES = new Set(['str', 'tpl', 're', 'tplH', 'tplM', 'tplT']);

function lineIndex(src) {
  const starts = [0];
  for (let k = src.indexOf('\n'); k >= 0; k = src.indexOf('\n', k + 1)) starts.push(k + 1);
  return starts;
}
function lineOf(starts, off) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= off) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/**
 * Every execCommand("copy") call in a JavaScript source.
 *
 * Returns { calls, unknown }:
 *   calls:   [{ line, column, verdict, discards, why, call, text, lines }]:
 *            verdict 'read' | 'discard' | 'unknown'; `call` is the call
 *            expression (callee to closing parenthesis), `text` its source
 *            line for display, `lines` the [first, last] lines the verdict
 *            was read from;
 *   unknown: [{ line, reason, key, lines }]: a position this module cannot
 *            read with confidence, a call whose verdict is UNKNOWN included.
 *            `key` carries no line number, so a reading that only moved
 *            compares equal.
 * opts: { line: the source's first line in its file (1), col: its first
 * column (1), goal: 'script' | 'module' | 'handler' }.
 */
function callsIn(src, opts = {}) {
  const goal = opts.goal || 'script';
  const out = { calls: [], unknown: [] };
  if (!mayMention(src)) return out;
  const { tokens: T, problems } = tokenize(src, goal === 'module' ? 'module' : 'script');
  const starts = lineIndex(src);
  const lineBase = opts.line || 1;
  const colBase = opts.col || 1;
  // [line, column] of a source offset: in the file the source came from when
  // the caller says how (an HTML page), else counted from the bases.
  const at = opts.at || ((off) => {
    const l = lineOf(starts, off);
    return [lineBase + l, off - starts[l] + 1 + (l === 0 ? colBase - 1 : 0)];
  });
  const lineAt = (off) => at(off)[0];
  const colAt = (off) => at(off)[1];
  // a source whose positions are approximate (a data: or javascript: URL)
  // answers for every line it spans
  const widen = (lines) => (opts.span ? [Math.min(lines[0], opts.span[0]), Math.max(lines[1], opts.span[1])] : lines);
  const textAt = (off) => {
    const l = lineOf(starts, off);
    const e = l + 1 < starts.length ? starts[l + 1] : src.length;
    return src.slice(starts[l], e).trim();
  };
  if (problems.length) {
    out.unknown.push({
      line: lineAt(problems[0].at),
      reason: `this source does not tokenize cleanly (${problems[0].reason}), so a call in it may be misread or hidden`,
      key: `unclean: ${problems[0].reason}`,
      lines: widen([lineAt(0), lineAt(src.length)]),
    });
  }
  for (const t of T) {
    if (!LITERAL_TYPES.has(t.t)) continue;
    const raw = src.slice(t.s, t.e);
    const cooked = typeof t.v === 'string' ? t.v : '';
    if (!raw.includes('execCommand') && !cooked.includes('execCommand')) continue;
    if (!LITERAL_CALL.test(raw.replace(/\\/g, '')) && !LITERAL_CALL.test(cooked)) continue;
    out.unknown.push({
      line: lineAt(t.s),
      reason: 'execCommand("copy") written inside a string, template or regex literal: code this module does not read',
      key: `literal: ${squash(raw).slice(0, 160)}`,
      lines: widen([lineAt(t.s), lineAt(Math.max(t.s, t.e - 1))]),
    });
  }
  for (const c of copyCalls(T)) {
    const close = T[c.args].pair;
    const start = chainStart(T, c.at);
    const r = classify(T, c.args, goal);
    const call = squash(src.slice(T[start].s, T[close].e));
    const first = Math.min(r.lo, start);
    const last = Math.min(Math.max(r.hi, close), T.length - 1);
    const finding = {
      line: lineAt(T[c.at].s),
      column: colAt(T[c.at].s),
      verdict: r.verdict,
      discards: r.verdict === 'discard',
      why: r.why,
      call,
      text: textAt(T[c.at].s),
      lines: widen([lineAt(T[first].s), lineAt(Math.max(T[last].s, T[last].e - 1))]),
    };
    out.calls.push(finding);
    if (r.verdict === 'unknown') {
      out.unknown.push({ line: finding.line, reason: `execCommand("copy") in ${r.why}`, key: `call: ${call}`, lines: finding.lines });
    }
  }
  return out;
}

// ── HTML ───────────────────────────────────────────────────────────────────
const SVG_NS = 'http://www.w3.org/2000/svg';
// The HTML standard's JavaScript MIME type essences: a script element runs as
// a classic script only when its type is one of these exactly (ASCII case
// aside), so a parameter ("; charset=utf-8") stops it running.
const JS_MIME = new Set(['application/ecmascript', 'application/javascript', 'application/x-ecmascript',
  'application/x-javascript', 'text/ecmascript', 'text/javascript', 'text/javascript1.0', 'text/javascript1.1',
  'text/javascript1.2', 'text/javascript1.3', 'text/javascript1.4', 'text/javascript1.5', 'text/jscript',
  'text/livescript', 'text/x-ecmascript', 'text/x-javascript']);
const asciiLower = (s) => s.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
const trimAscii = (s) => s.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');

/** What a script element runs as: 'script', 'module' or null (it does not run). */
function scriptGoal(attribs) {
  const type = attribs.type;
  const lang = attribs.language;
  let typeString;
  if ((type === undefined && lang === undefined) || type === '' || (type === undefined && lang === '')) typeString = 'text/javascript';
  else if (type !== undefined) typeString = trimAscii(type);
  else typeString = `text/${lang}`;
  const t = asciiLower(typeString);
  if (JS_MIME.has(t)) return 'script';
  if (t === 'module') return 'module';
  return null;
}

function percentDecode(s) {
  const bytes = [];
  for (let k = 0; k < s.length; k++) {
    if (s[k] === '%' && /^[0-9a-fA-F]{2}$/.test(s.slice(k + 1, k + 3))) { bytes.push(parseInt(s.slice(k + 1, k + 3), 16)); k += 2; continue; }
    const ch = String.fromCodePoint(s.codePointAt(k));
    for (const byte of Buffer.from(ch, 'utf8')) bytes.push(byte);
    k += ch.length - 1;
  }
  return Buffer.from(bytes);
}
/** The text of a data: URL a script element would run, or null. */
function dataUrlScript(url, goal) {
  const m = /^[\t\n\f\r ]*data:([^,]*),([\s\S]*)$/i.exec(url);
  if (!m) return null;
  const meta = m[1];
  const essence = asciiLower(trimAscii(meta.split(';')[0])) || 'text/plain';
  if (goal === 'module' ? !JS_MIME.has(essence) : (/^(?:audio|image|video)\//.test(essence) || essence === 'text/csv')) return null;
  const body = percentDecode(m[2]);
  if (/;[\t\n\f\r ]*base64[\t\n\f\r ]*$/i.test(meta)) return Buffer.from(body.toString('latin1').replace(/[\t\n\f\r ]/g, ''), 'base64').toString('utf8');
  return body.toString('utf8');
}
/** The script of a javascript: URL, or null. */
function javascriptUrl(value) {
  const v = value.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+/, '');
  if (!/^javascript:/i.test(v)) return null;
  return percentDecode(v.slice('javascript:'.length)).toString('utf8');
}
const textOf = (nd) => (nd.children || []).map((c) => (typeof c.data === 'string' ? c.data : textOf(c))).join('');

/**
 * Map offsets in decoded text (an attribute value, an element's text) back to
 * the raw markup it came from: decoded offset → raw offset. Character
 * references, CDATA markers and the CR of a CR LF are stepped over; should the
 * two stop agreeing, every later offset maps to where they parted.
 */
function rawOffsets(raw, decoded) {
  const map = new Int32Array(decoded.length + 1);
  let k = 0;
  let j = 0;
  while (j < decoded.length) {
    map[j] = k;
    if (raw[k] === decoded[j]) { j++; k++; continue; }
    if (raw.startsWith('<![CDATA[', k)) { k += 9; continue; }
    if (raw.startsWith(']]>', k)) { k += 3; continue; }
    if (raw[k] === '\r') { k++; continue; }
    const ref = raw[k] === '&' ? /^&(?:#[xX][0-9a-fA-F]+;?|#[0-9]+;?|[A-Za-z][A-Za-z0-9]*;?)/.exec(raw.slice(k, k + 48)) : null;
    if (!ref) break;
    const c = decoded.charCodeAt(j);
    k += ref[0].length;
    if (c >= 0xd800 && c <= 0xdbff && j + 1 < decoded.length) { map[j + 1] = map[j]; j += 2; } else j++;
  }
  for (; j <= decoded.length; j++) map[j] = Math.min(k, raw.length);
  return map;
}
/** Where an attribute's value lies in the raw markup: { start, end } offsets. */
function valueBounds(html, at) {
  const raw = html.slice(at.startOffset, at.endOffset);
  const m = /^[^=]*=[\t\n\f\r ]*(["']?)/.exec(raw);
  if (!m) return { start: at.endOffset, end: at.endOffset };
  const start = at.startOffset + m[0].length;
  return { start, end: Math.max(start, at.endOffset - (m[1] && raw.length > m[0].length && raw.endsWith(m[1]) ? 1 : 0)) };
}

/**
 * Every piece of JavaScript an HTML document runs, as a browser would read
 * it: [{ text, goal, where, off, range }]. off(o) is the offset in `html` of
 * offset o in text; range, when present, is the [start, end) of markup whose
 * text is decoded too far from the markup to map (a data: or javascript: URL).
 */
function htmlSources(html, depth = 0) {
  const cheerio = require('cheerio');
  const $ = cheerio.load(html, { sourceCodeLocationInfo: true });
  const out = [];
  $('script').each((_, el) => {
    const attribs = el.attribs || {};
    const goal = scriptGoal(attribs);
    if (!goal) return;
    const loc = el.sourceCodeLocation || {};
    const svg = el.namespace === SVG_NS;
    let srcName = null;
    if (svg) srcName = attribs.href !== undefined ? 'href' : (attribs['xlink:href'] !== undefined ? 'xlink:href' : null);
    else if (attribs.src !== undefined) srcName = 'src';
    if (srcName) {
      const text = dataUrlScript(attribs[srcName], goal);
      if (text === null) return;
      const at = loc.attrs && loc.attrs[srcName];
      const b = at ? valueBounds(html, at) : { start: loc.startOffset || 0, end: loc.endOffset || 0 };
      out.push({ text, goal, where: 'a data: URL script', off: () => b.start, range: [b.start, b.end] });
      return;
    }
    const st = loc.startTag || loc;
    const from = typeof st.endOffset === 'number' ? st.endOffset : 0;
    const to = loc.endTag && typeof loc.endTag.startOffset === 'number' ? loc.endTag.startOffset
      : (typeof loc.endOffset === 'number' ? loc.endOffset : html.length);
    const text = textOf(el);
    const map = rawOffsets(html.slice(from, to), text);
    out.push({ text, goal, where: 'an inline script', off: (o) => from + map[Math.min(Math.max(o, 0), text.length)] });
  });
  $('*').each((_, el) => {
    const attribs = el.attribs || {};
    const locs = (el.sourceCodeLocation && el.sourceCodeLocation.attrs) || {};
    for (const name of Object.keys(attribs)) {
      const value = attribs[name];
      const at = locs[name];
      const b = at ? valueBounds(html, at) : { start: 0, end: 0 };
      const mapped = () => {
        const map = rawOffsets(html.slice(b.start, b.end), value);
        return (o) => b.start + map[Math.min(Math.max(o, 0), value.length)];
      };
      if (/^on/i.test(name)) {
        out.push({ text: value, goal: 'handler', where: `an ${name} handler`, off: mapped() });
        continue;
      }
      const js = javascriptUrl(value);
      if (js !== null) { out.push({ text: js, goal: 'script', where: `a javascript: URL in ${name}`, off: () => b.start, range: [b.start, b.end] }); continue; }
      if (name === 'srcdoc' && depth < 3 && mayMention(value)) {
        const outer = mapped();
        for (const s of htmlSources(value, depth + 1)) {
          out.push({ ...s, where: `${s.where} in an iframe srcdoc`, off: (o) => outer(s.off(o)), range: s.range ? s.range.map(outer) : undefined });
        }
      }
    }
  });
  return out;
}

/**
 * Every execCommand("copy") call in one file's text. A .js or .mjs file is
 * read whole (an .mjs as a module); an .html or .htm file is read as a
 * browser would run it.
 */
function findingsIn(rel, text) {
  const out = { calls: [], unknown: [] };
  if (!mayMention(text)) return out;
  if (!isHtml(rel)) return callsIn(text, { goal: /\.mjs$/i.test(rel) ? 'module' : 'script' });
  const starts = lineIndex(text);
  const pos = (off) => {
    const l = lineOf(starts, off);
    return [l + 1, off - starts[l] + 1];
  };
  for (const s of htmlSources(text)) {
    if (!mayMention(s.text)) continue;
    const span = s.range ? [pos(s.range[0])[0], pos(Math.max(s.range[0], s.range[1] - 1))[0]] : null;
    const r = callsIn(s.text, { goal: s.goal, at: (o) => pos(s.off(o)), span });
    out.calls.push(...r.calls);
    out.unknown.push(...r.unknown);
  }
  return out;
}

// ── reading bytes ──────────────────────────────────────────────────────────
/**
 * A source file's bytes decoded as a browser decodes this site's scripts and
 * pages: a byte order mark decides (UTF-8, UTF-16LE, UTF-16BE), else UTF-8.
 * Returns { text, bad }: bad says why the bytes are not text this module can
 * read (a NUL byte with no byte order mark: UTF-16 without one, or binary),
 * or is null.
 */
function decodeSource(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return { text: buf.toString('utf8', 3), bad: null };
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return { text: buf.toString('utf16le', 2, buf.length - (buf.length % 2)), bad: null };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const le = Buffer.from(buf.subarray(2, buf.length - (buf.length % 2)));
    return { text: le.swap16().toString('utf16le'), bad: null };
  }
  if (buf.includes(0)) return { text: '', bad: 'a NUL byte and no byte order mark: UTF-16 without one, or not text' };
  return { text: buf.toString('utf8'), bad: null };
}

/**
 * findingsIn for a file's bytes. Bytes this module cannot decode are one
 * UNKNOWN over the whole file, never an empty result.
 */
function sourceFindings(rel, buf) {
  const { text, bad } = decodeSource(buf);
  if (!bad) return findingsIn(rel, text);
  let lines = 1;
  for (const byte of buf) if (byte === 10) lines++;
  return { calls: [], unknown: [{ line: 1, reason: `the file is not readable as text (${bad}), so a call in it would be hidden`, key: `unreadable: ${bad}`, lines: [1, lines] }] };
}

function readText(rel) {
  return decodeSource(fs.readFileSync(path.join(ROOT, rel))).text;
}

// ── what is new ────────────────────────────────────────────────────────────
/**
 * What a finding is compared by across two versions of a file: the call
 * expression, whitespace collapsed, or an UNKNOWN's key.
 */
function keyOf(finding) {
  return finding.key || finding.call;
}

/**
 * The line alignment between two versions of a source, by longest common
 * subsequence of lines split on \n (as findings count lines). Returns
 * { changed(line), baseLine(line) } over 1-based head lines: whether the
 * branch wrote that line, and for a line it did not write, the base line it
 * was. A changed middle larger than `limit` cells counts as written whole,
 * the direction that reports more, never less.
 */
function alignLines(baseText, headText, limit = 16e6) {
  const A = baseText.split('\n');
  const B = headText.split('\n');
  const toBase = new Int32Array(B.length + 2); // 0 = written by the branch
  let p = 0;
  while (p < A.length && p < B.length && A[p] === B[p]) { toBase[p + 1] = p + 1; p++; }
  let s = 0;
  while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) { toBase[B.length - s] = A.length - s; s++; }
  const n = A.length - p - s;
  const m = B.length - p - s;
  if (n > 0 && m > 0 && n * m <= limit) {
    // dir[i * m + j]: 1 = the lines match, 2 = drop a base line, 3 = take a head line
    const dir = new Uint8Array(n * m);
    let next = new Int32Array(m + 1);
    let row = new Int32Array(m + 1);
    for (let i = n - 1; i >= 0; i--) {
      row[m] = 0;
      for (let j = m - 1; j >= 0; j--) {
        if (A[p + i] === B[p + j]) { row[j] = next[j + 1] + 1; dir[i * m + j] = 1; } else if (next[j] >= row[j + 1]) { row[j] = next[j]; dir[i * m + j] = 2; } else { row[j] = row[j + 1]; dir[i * m + j] = 3; }
      }
      [next, row] = [row, next];
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      const d = dir[i * m + j];
      if (d === 1) { toBase[p + j + 1] = p + i + 1; i++; j++; } else if (d === 2) i++; else j++;
    }
  }
  return {
    changed: (line) => line >= 1 && line <= B.length && toBase[line] === 0,
    baseLine: (line) => (line >= 1 && line <= B.length ? toBase[line] : 0),
  };
}

/**
 * The head findings a branch is answerable for. With no base version (an
 * added file), all of them. Otherwise a finding is new when the branch wrote
 * any line of the statement that decides it, or when the base held no
 * finding with the same key and verdict at the line and column it came from:
 * a call this branch repaired does not license a new one, a standing call is
 * blamed on no one for moving down the file, and a call whose verdict the
 * branch changed from elsewhere is new.
 */
function freshFindings(base, head, align) {
  if (!align) return head.slice();
  const slot = (f, line) => `${line}:${f.column || 0}:${f.verdict || 'unknown'}:${keyOf(f)}`;
  const left = new Map();
  for (const g of base) left.set(slot(g, g.line), (left.get(slot(g, g.line)) || 0) + 1);
  return head.filter((f) => {
    for (let l = f.lines[0]; l <= f.lines[1]; l++) if (align.changed(l)) return true;
    const k = slot(f, align.baseLine(f.line));
    const n = left.get(k) || 0;
    if (!n) return true;
    left.set(k, n - 1);
    return false;
  });
}

// ── which scripts a page loads ─────────────────────────────────────────────
const SITE_ORIGINS = new Set(['https://ultratextgen.com', 'https://www.ultratextgen.com']);
/**
 * The repo paths of the scripts a page loads from this site, by the same
 * script type rules as htmlSources: relative to the page's directory, or
 * to its <base href>. Other origins and data: URLs are not repo files.
 */
function scriptSrcs(html, rel) {
  const cheerio = require('cheerio');
  const $ = cheerio.load(html);
  const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/') + 1) : '';
  let pageUrl = `https://ultratextgen.com/${dir}`;
  const baseHref = $('base[href]').first().attr('href');
  if (baseHref !== undefined) {
    try { pageUrl = new URL(trimAscii(baseHref), pageUrl).href; } catch { /* the page's own directory stands */ }
  }
  const out = new Set();
  $('script').each((_, el) => {
    const attribs = el.attribs || {};
    if (!scriptGoal(attribs)) return;
    const svg = el.namespace === SVG_NS;
    const src = svg ? (attribs.href !== undefined ? attribs.href : attribs['xlink:href']) : attribs.src;
    if (src === undefined || /^[\t\n\f\r ]*data:/i.test(src)) return;
    let u;
    try { u = new URL(trimAscii(src), pageUrl); } catch { return; }
    if (!SITE_ORIGINS.has(u.origin)) return;
    let p;
    try { p = decodeURIComponent(u.pathname); } catch { p = u.pathname; }
    p = p.replace(/^\/+/, '');
    if (p) out.add(p);
  });
  return [...out].sort();
}

module.exports = {
  ROOT,
  inScope,
  isHtml,
  mayMention,
  tokenize,
  callsIn,
  htmlSources,
  scriptSrcs,
  findingsIn,
  decodeSource,
  sourceFindings,
  keyOf,
  alignLines,
  freshFindings,
  readText,
};
