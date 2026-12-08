'use strict';
/**
 * copy-fallback.js: the one definition of a copy fallback that cannot know
 * whether it copied.
 *
 * `document.execCommand("copy")` answers whether it copied: true, or false
 * when the browser refused. A fallback that throws that answer away, the call
 * standing alone as a statement, goes on to confirm, count or report
 * regardless, so a refused copy reads as a success. Most of the false
 * "Copied" confirmations repaired in 2026-11 and 2026-12 had that shape
 * (docs/architecture/copy-share-save.md): the 404 page's fallback and the
 * fallbacks that treated "did not throw" as "copied".
 *
 * A call DISCARDS its answer when it is an expression statement of its own:
 * a statement boundary before it and after it. `void` before it discards
 * explicitly, and `await` before it is looked through. Every other position
 * consumes the answer: assigned, negated, compared, returned, an argument, a
 * condition, an operand of && || ?? or ?:, an arrow function's body.
 *
 * Reading the answer is necessary, not sufficient: `ok = execCommand(...)`
 * followed by an unconditional "Copied" passes here. Only
 * check:runtime-smoke, which presses the control with both paths refused,
 * catches that.
 *
 * Out of scope by construction, and absent from the tree on 2026-12-08: a
 * command name held in a variable, an aliased or bound execCommand, and
 * bracket access (document["execCommand"]).
 *
 * Callers: scripts/audit-copy-fallback.js (whole site) and
 * scripts/check-copy-fallback.js (the gate, new findings only).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

// Paths that never run in a visitor's browser: build scripts, the Pages
// middleware, tests, dependencies.
const NOT_BROWSER = [/^scripts\//, /^functions\//, /^node_modules\//, /^\.github\//, /\.test\.js$/, /\.spec\.js$/];

/** Whether a repo-relative path is browser runtime this module reads. */
function inScope(rel) {
  const p = rel.split(path.sep).join('/');
  if (!/\.(?:js|html)$/.test(p)) return false;
  return !NOT_BROWSER.some((re) => re.test(p));
}

// ── lexer ──────────────────────────────────────────────────────────────────
// Each character is code (0), comment (1), string (2), template text (3) or
// regex literal (4). Only code is searched; comments and literals are blanked
// when reading the tokens around a call.
const CODE = 0, COMMENT = 1, STRING = 2, TEMPLATE = 3, REGEX = 4;

const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'instanceof', 'new',
  'void', 'delete', 'throw', 'yield', 'await', 'of']);
const REGEX_AFTER_PUNCT = new Set('(,=:[!&|?{};+-*%<>~^'.split(''));

/**
 * Classify every character of a JavaScript source. Returns { kind, clean },
 * where `clean` is false when the scan ended inside a literal or comment, or
 * with braces or template expressions unbalanced: a source this lexer may
 * have misread, which callers report as UNKNOWN rather than trust.
 */
function scan(src) {
  const n = src.length;
  const kind = new Uint8Array(n);
  const templates = []; // brace depth at which each open `${` began
  let depth = 0;
  let prev = null; // { type: 'punct' | 'word' | 'value', text }
  let i = 0;
  let open = false; // ended inside an unterminated comment or literal
  const mark = (a, b, k) => { for (let j = a; j < b; j++) kind[j] = k; };
  const regexAllowed = () => {
    if (!prev) return true;
    if (prev.type === 'punct') return REGEX_AFTER_PUNCT.has(prev.text);
    if (prev.type === 'word') return REGEX_AFTER_WORD.has(prev.text);
    return false;
  };
  // Template text from `from` (just past a backtick or a closing `}`) to the
  // closing backtick or the next `${`, marked from `markFrom`.
  const templateText = (from, markFrom) => {
    let j = from;
    while (j < n) {
      if (src[j] === '\\') { j += 2; continue; }
      if (src[j] === '`') { mark(markFrom, j + 1, TEMPLATE); prev = { type: 'value', text: 'tpl' }; return j + 1; }
      if (src[j] === '$' && src[j + 1] === '{') {
        mark(markFrom, j + 2, TEMPLATE);
        templates.push(depth);
        prev = { type: 'punct', text: '{' };
        return j + 2;
      }
      j++;
    }
    mark(markFrom, n, TEMPLATE);
    open = true;
    return n;
  };

  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      const e = src.indexOf('\n', i);
      const end = e === -1 ? n : e;
      mark(i, end, COMMENT); i = end; continue;
    }
    if (c === '/' && d === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e === -1) open = true;
      const end = e === -1 ? n : e + 2;
      mark(i, end, COMMENT); i = end; continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; j++; }
      if (j >= n || src[j] !== c) open = true;
      const end = Math.min(n, j + 1);
      mark(i, end, STRING); i = end; prev = { type: 'value', text: 'str' }; continue;
    }
    if (c === '`') { i = templateText(i + 1, i); continue; }
    if (c === '}' && templates.length && templates[templates.length - 1] === depth) {
      templates.pop();
      i = templateText(i + 1, i);
      continue;
    }
    if (c === '/' && regexAllowed()) {
      let j = i + 1;
      let inClass = false;
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) break;
        j++;
      }
      if (j < n && src[j] === '/') {
        j++;
        while (j < n && /[a-z]/i.test(src[j])) j++;
        mark(i, j, REGEX); i = j; prev = { type: 'value', text: 're' }; continue;
      }
      // No closing slash on this line: a division after all.
    }
    if (/\s/.test(c)) { i++; continue; }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < n && /[\w$]/.test(src[j])) j++;
      prev = { type: 'word', text: src.slice(i, j) };
      i = j; continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < n && /[\w.]/.test(src[j])) j++;
      prev = { type: 'value', text: 'num' };
      i = j; continue;
    }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    prev = (c === ')' || c === ']') ? { type: 'value', text: c } : { type: 'punct', text: c };
    i++;
  }
  return { kind, clean: !open && depth === 0 && templates.length === 0 };
}

// ── finding the calls ──────────────────────────────────────────────────────
const KEYWORDS = new Set(['return', 'typeof', 'void', 'await', 'yield', 'throw', 'new', 'delete', 'in', 'of',
  'instanceof', 'case', 'do', 'else', 'if', 'while', 'for', 'switch', 'with', 'catch']);
const isWord = (ch) => /[\w$]/.test(ch);

/** Index of the previous code character before `i`, skipping whitespace and comments. */
function prevSig(src, kind, i) {
  let j = i - 1;
  while (j >= 0 && (kind[j] === COMMENT || (kind[j] === CODE && /\s/.test(src[j])))) j--;
  return j;
}
/** Index of the next code character from `i`, skipping whitespace and comments. */
function nextSig(src, kind, i) {
  let j = i;
  while (j < src.length && (kind[j] === COMMENT || (kind[j] === CODE && /\s/.test(src[j])))) j++;
  return j;
}
/** The identifier ending at index `end` (inclusive), and where it starts. */
function wordBefore(src, kind, end) {
  let s = end;
  while (s > 0 && kind[s - 1] === CODE && isWord(src[s - 1])) s--;
  return { start: s, text: src.slice(s, end + 1) };
}
/** Matching bracket backwards from a `)` or `]` at index `close`, or -1. */
function openerOf(src, kind, close) {
  const want = src[close] === ')' ? '(' : '[';
  let level = 0;
  for (let j = close; j >= 0; j--) {
    if (kind[j] !== CODE) continue;
    if (src[j] === src[close]) level++;
    else if (src[j] === want && --level === 0) return j;
  }
  return -1;
}
/** Matching `)` forwards from a `(` at index `openAt`, or -1. */
function closerOf(src, kind, openAt) {
  let level = 0;
  for (let j = openAt; j < src.length; j++) {
    if (kind[j] !== CODE) continue;
    if (src[j] === '(') level++;
    else if (src[j] === ')' && --level === 0) return j;
  }
  return -1;
}

/** Where the callee expression `a.b().c.execCommand` begins, given `execCommand`'s index. */
function calleeStart(src, kind, at) {
  let i = at;
  for (;;) {
    let j = prevSig(src, kind, i);
    if (j < 0 || src[j] !== '.') return i;
    if (src[j - 1] === '?') j--; // optional chaining
    const p = prevSig(src, kind, j);
    if (p < 0) return i;
    if (isWord(src[p]) && kind[p] === CODE) {
      const w = wordBefore(src, kind, p);
      if (KEYWORDS.has(w.text)) return i;
      i = w.start; continue;
    }
    if (src[p] === ')' || src[p] === ']') {
      const o = openerOf(src, kind, p);
      if (o < 0) return i;
      i = o;
      const q = prevSig(src, kind, o);
      if (q >= 0 && kind[q] === CODE && isWord(src[q])) {
        const w = wordBefore(src, kind, q);
        if (!KEYWORDS.has(w.text)) i = w.start;
      }
      continue;
    }
    return i;
  }
}

/**
 * What precedes the callee: 'boundary' (a statement starts here), 'void'
 * (explicitly discarded) or 'operand' (the value is consumed).
 */
function before(src, kind, start) {
  let p = prevSig(src, kind, start);
  for (;;) {
    if (p < 0) return 'boundary';
    const ch = src[p];
    // Inside `${ }` the value is interpolated; any other literal ends the
    // previous statement (ASI).
    if (kind[p] !== CODE) return kind[p] === TEMPLATE && src[p] === '{' ? 'operand' : 'boundary';
    if (isWord(ch)) {
      const w = wordBefore(src, kind, p);
      if (w.text === 'await') { p = prevSig(src, kind, w.start); continue; }
      if (w.text === 'void') return 'void';
      if (w.text === 'else' || w.text === 'do') return 'boundary';
      if (KEYWORDS.has(w.text)) return 'operand';
      return 'boundary'; // an identifier ending the previous line (ASI)
    }
    if (ch === ';' || ch === '{' || ch === '}' || ch === ')' || ch === ']') return 'boundary';
    if ((ch === '+' || ch === '-') && src[p - 1] === ch) return 'boundary'; // x++ then ASI
    if (ch === ':') return colonStarts(src, kind, p) ? 'boundary' : 'operand';
    return 'operand';
  }
}

/**
 * Whether the `:` at index `p` ends a `case …:` or `default:` label, or a
 * statement label, so what follows starts a statement. A ternary's `:` and an
 * object literal's `key:` do not.
 */
function colonStarts(src, kind, p) {
  let level = 0;
  for (let j = p - 1; j >= 0; j--) {
    if (kind[j] !== CODE) continue;
    const ch = src[j];
    if (ch === ')' || ch === ']' || ch === '}') { level++; continue; }
    if (ch === '(' || ch === '[') { if (level === 0) return false; level--; continue; }
    if (ch === '{') {
      if (level > 0) { level--; continue; }
      // `{ key: … }` is an object literal; `{ label: … }` a block. Only a
      // single identifier directly after a block-opening `{` reads as a label.
      return false;
    }
    if (level) continue;
    if (ch === '?') {
      if (src[j + 1] === '.' && !/[0-9]/.test(src[j + 2] || '')) continue; // a?.b
      if (src[j + 1] === '?' || src[j - 1] === '?') continue; // a ?? b
      return false; // a ternary
    }
    if (ch === ';') return true; // `…; label: stmt`
    if (isWord(ch)) {
      const w = wordBefore(src, kind, j);
      if (w.text === 'case' || w.text === 'default') return true;
      j = w.start;
    }
  }
  return true; // a label at the start of the source
}

/** What follows the call's closing paren: 'end' (the statement ends) or 'operand'. */
function after(src, kind, close) {
  const j = nextSig(src, kind, close + 1);
  if (j >= src.length) return 'end';
  const ch = src[j];
  if (ch === ';' || ch === '}' || ch === ')' || ch === ',') return 'end';
  if (kind[j] !== CODE) return /\n/.test(src.slice(close + 1, j)) ? 'end' : 'operand';
  if (isWord(ch)) {
    const w = src.slice(j).match(/^[\w$]+/)[0];
    if (w === 'in' || w === 'instanceof') return 'operand';
    return 'end'; // a statement on the next line (ASI)
  }
  return 'operand';
}

const CALL = /\bexecCommand\b/g;
const squash = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * Every `execCommand("copy", …)` call in a JavaScript source.
 *
 * Returns { calls, unknown }:
 *   calls:   [{ line, column, discards, call, text }]: `call` is the call
 *            expression itself (callee to closing parenthesis), `text` the
 *            whole source line, for display;
 *   unknown: [{ line, reason, key }]: a position this module cannot read with
 *            confidence. `key` carries no line number, so a reading that only
 *            moved compares equal.
 * `lineBase` places an inline script inside its HTML file.
 */
function callsIn(src, lineBase = 1) {
  const out = { calls: [], unknown: [] };
  if (!src.includes('execCommand')) return out;
  const { kind, clean } = scan(src);
  const lineAt = (idx) => lineBase + (src.slice(0, idx).match(/\n/g) || []).length;
  const lineText = (idx) => {
    const s = src.lastIndexOf('\n', idx) + 1;
    const e = src.indexOf('\n', idx);
    return src.slice(s, e === -1 ? src.length : e).trim();
  };
  let m;
  CALL.lastIndex = 0;
  while ((m = CALL.exec(src))) {
    const at = m.index;
    if (kind[at] !== CODE) {
      // Text in a string, template or regex that reads like a copy call: real
      // code the lexer misread as a literal, or a literal that merely mentions
      // it. Either way it is not read, and says so.
      if (kind[at] !== COMMENT && /^execCommand\s*\(\s*['"`]copy['"`]/i.test(src.slice(at))) {
        out.unknown.push({ line: lineAt(at), reason: 'execCommand("copy") reads as inside a string, template or regex literal: a lexer misread, or a literal that mentions it', key: `literal: ${squash(lineText(at))}` });
      }
      continue;
    }
    let open = nextSig(src, kind, at + m[0].length);
    if (src[open] === '?' && src[open + 1] === '.') open = nextSig(src, kind, open + 2); // execCommand?.(…)
    if (src[open] !== '(') continue; // a property read: typeof, .bind, .call
    const argAt = nextSig(src, kind, open + 1);
    if (argAt >= src.length || (kind[argAt] !== STRING && kind[argAt] !== TEMPLATE)) continue; // not a literal command
    const quote = src[argAt];
    const endQuote = src.indexOf(quote, argAt + 1);
    if (endQuote < 0) continue;
    if (src.slice(argAt + 1, endQuote).toLowerCase() !== 'copy') continue;
    const line = lineAt(at);
    const close = closerOf(src, kind, open);
    if (close < 0) {
      out.unknown.push({ line, reason: 'execCommand("copy") with no closing parenthesis', key: `unclosed: ${squash(lineText(at))}` });
      continue;
    }
    const start = calleeStart(src, kind, at);
    const pre = before(src, kind, start);
    const post = after(src, kind, close);
    out.calls.push({
      line,
      column: at - (src.lastIndexOf('\n', at) + 1) + 1,
      discards: pre === 'void' || (pre === 'boundary' && post === 'end'),
      call: squash(src.slice(start, close + 1)),
      text: lineText(at),
    });
  }
  if (!clean && out.calls.length) {
    out.unknown.push({
      line: out.calls[0].line,
      reason: 'the lexer did not end this source cleanly (unbalanced braces or an unterminated literal), so its calls may be misread',
      key: 'unclean',
    });
  }
  return out;
}

/**
 * The inline scripts of an HTML document: { start, line, text } per classic or
 * module script with no src. HTML comments outside scripts are skipped, so a
 * commented-out script is not read.
 */
function inlineScripts(html) {
  // Searched with case-insensitive patterns on the original text, never on a
  // lower-cased copy: lower-casing is not length-preserving (Turkish İ becomes
  // two code units), and every index after one would point at the wrong place.
  const out = [];
  const OPEN = /<!--|<script(?=[\s/>])/gi;
  const CLOSE = /<\/script/gi;
  let m;
  while ((m = OPEN.exec(html))) {
    if (m[0] === '<!--') {
      const e = html.indexOf('-->', m.index + 4);
      if (e < 0) break;
      OPEN.lastIndex = e + 3;
      continue;
    }
    const tagEnd = html.indexOf('>', m.index);
    if (tagEnd < 0) break;
    CLOSE.lastIndex = tagEnd + 1;
    const close = CLOSE.exec(html);
    if (!close) break;
    OPEN.lastIndex = close.index + 8;
    const attrs = html.slice(m.index + 7, tagEnd);
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const type = (attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i) || [])[1];
    if (type && !/^(?:text\/javascript|application\/javascript|module|text\/ecmascript|application\/ecmascript)$/i.test(type)) continue;
    const start = tagEnd + 1;
    out.push({ start, line: 1 + (html.slice(0, start).match(/\n/g) || []).length, text: html.slice(start, close.index) });
  }
  return out;
}

const ENTITIES = { quot: '"', apos: "'", amp: '&', lt: '<', gt: '>' };
/** Decode the character references an attribute value may use. */
function decodeAttr(v) {
  return v.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
    if (dec) return String.fromCodePoint(Number(dec));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return ENTITIES[name.toLowerCase()] ?? all;
  });
}

/**
 * The inline event-handler attributes of an HTML document (onclick="…" and the
 * like): { line, text } per handler, value decoded. Tags inside comments and
 * inside script or style elements are not read. None stood in the tree on
 * 2026-12-08; read so that the first one is not a blind spot.
 */
function handlerScripts(html) {
  const out = [];
  const SKIP = /<!--[\s\S]*?(?:-->|$)|<(script|style)(?=[\s/>])[\s\S]*?(?:<\/\1\s*>|$)/gi;
  const TAG = /<[a-z][\w:-]*(?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/gi;
  const HANDLER = /\s(on[a-z]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
  const lineAt = (idx) => 1 + (html.slice(0, idx).match(/\n/g) || []).length;
  const skipped = [];
  let m;
  while ((m = SKIP.exec(html))) skipped.push([m.index, m.index + m[0].length]);
  const inSkipped = (i) => skipped.some(([a, b]) => i >= a && i < b);
  while ((m = TAG.exec(html))) {
    if (inSkipped(m.index)) continue;
    let h;
    HANDLER.lastIndex = 0;
    while ((h = HANDLER.exec(m[0]))) {
      const value = h[2] ?? h[3] ?? h[4] ?? '';
      if (!/execCommand/.test(decodeAttr(value))) continue;
      out.push({ line: lineAt(m.index + h.index), text: decodeAttr(value) });
    }
  }
  return out;
}

/**
 * Every execCommand("copy") call in one file's text. `rel` decides how it is
 * read: a .js file whole, an .html file script by script and handler by
 * handler.
 */
function findingsIn(rel, text) {
  if (!text.includes('execCommand')) return { calls: [], unknown: [] };
  if (!rel.endsWith('.html')) return callsIn(text);
  const out = { calls: [], unknown: [] };
  // A script's first line is the line of its opening tag; a handler is read
  // as the function body it is.
  for (const sc of [...inlineScripts(text), ...handlerScripts(text)]) {
    const r = callsIn(sc.text, sc.line);
    out.calls.push(...r.calls);
    out.unknown.push(...r.unknown);
  }
  return out;
}

/**
 * What a call is compared by across two trees: the call expression itself,
 * whitespace collapsed, not its line, so an edit elsewhere on the line (a
 * comment, the catch clause) does not make an old finding new.
 */
function keyOf(finding) {
  return finding.key || finding.call;
}

/**
 * Findings in `head` beyond those in `base`, compared as multisets of keys:
 * a finding that only moved within the file is not new, a second identical
 * one is.
 */
function newFindings(base, head) {
  const left = new Map();
  for (const f of base) left.set(keyOf(f), (left.get(keyOf(f)) || 0) + 1);
  const fresh = [];
  for (const f of head) {
    const k = keyOf(f);
    const n = left.get(k) || 0;
    if (n > 0) left.set(k, n - 1);
    else fresh.push(f);
  }
  return fresh;
}

function readText(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

module.exports = {
  ROOT,
  inScope,
  scan,
  callsIn,
  inlineScripts,
  handlerScripts,
  findingsIn,
  keyOf,
  newFindings,
  readText,
  KIND: { CODE, COMMENT, STRING, TEMPLATE, REGEX },
};
