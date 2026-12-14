// SPDX-License-Identifier: MPL-2.0
// Pawn numbers that are not written as plain numbers, for the import: #define and const values, hexadecimal, sums and
// products, the float functions of float.inc (floatadd, floatsin...) and simple for loops that create items with an offset.
// It is a small reader of its own that never runs the code (no eval): what it cannot work out is left as it was.

const MAX_LOOP = 2000;              // turns of one loop
const MAX_TURNS = 20000;            // turns of all the loops of a file
const MAX_OUT = 16 * 1024 * 1024;   // size of the text with the loops written out

// ---------------------------------------------------------------- expressions
// A value is { v: number, f: true when it is a Float }
const FAIL = Symbol('fail');
const fail = () => { throw FAIL; };
const F = (v) => (Number.isFinite(v) ? { v, f: true } : fail());
const I = (v) => (Number.isFinite(+v) ? { v: +v | 0, f: false } : fail());
const BUILTIN = {
  true: 1, false: 0, radian: 0, degrees: 1, grades: 2, cellmax: 2147483647, cellmin: -2147483648,
  floatround_round: 0, floatround_floor: 1, floatround_ceil: 2, floatround_tozero: 3, floatround_unbiased: 4,
};
const TOKEN_RE = /\s*(?:(0x[0-9a-f_]+|0b[01_]+|\d[\d_]*\.\d[\d_]*(?:e[+-]?\d+)?|\d[\d_]*)(?![\w@.])|([A-Za-z_@][\w@]*)(\s*:(?!:))?|'(\\[^']{1,4}|[^'\\])'|(>>>|<<|>>|<=|>=|==|!=|&&|\|\||[-+*/%()&|^~!<>,]))/iy;
const ESCAPES = { n: 10, t: 9, r: 13, a: 7, b: 8, e: 27, f: 12, v: 11, 0: 0, '\\': 92, "'": 39, '"': 34 };

function tokenize(s) {
  const out = [];
  let pos = 0;
  while (pos < s.length) {
    TOKEN_RE.lastIndex = pos;
    const m = TOKEN_RE.exec(s);
    if (!m) { if (!s.slice(pos).trim()) break; return null; }
    pos = TOKEN_RE.lastIndex;
    if (m[1] !== undefined) {
      const t = m[1].replace(/_/g, '').toLowerCase();
      if (t.startsWith('0x')) out.push({ t: 'n', v: parseInt(t.slice(2), 16) | 0, f: false });
      else if (t.startsWith('0b')) out.push({ t: 'n', v: parseInt(t.slice(2), 2) | 0, f: false });
      else if (t.includes('.')) out.push({ t: 'n', v: parseFloat(t), f: true });
      else out.push({ t: 'n', v: parseInt(t, 10) | 0, f: false });
    } else if (m[2] !== undefined) out.push({ t: m[3] ? 'tag' : 'id', s: m[2] });
    else if (m[4] !== undefined) {
      const c = m[4];
      const v = c[0] !== '\\' ? c.charCodeAt(0) : (ESCAPES[c[1]] ?? (/^\\x[0-9a-f]+;?$/i.test(c) ? parseInt(c.slice(2), 16) : (/^\\\d+;?$/.test(c) ? parseInt(c.slice(1), 10) : c.charCodeAt(1))));
      out.push({ t: 'n', v, f: false });
    } else out.push({ t: 'op', s: m[5] });
  }
  return out;
}

const LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '<=', '>', '>='], ['<<', '>>', '>>>'], ['+', '-'], ['*', '/', '%']];

function apply(op, a, b) {
  const fl = a.f || b.f;
  switch (op) {
    case '+': return fl ? F(a.v + b.v) : I(a.v + b.v);
    case '-': return fl ? F(a.v - b.v) : I(a.v - b.v);
    case '*': return fl ? F(a.v * b.v) : I(Math.imul(a.v, b.v));
    case '/': if (!b.v) fail(); return fl ? F(a.v / b.v) : I(Math.floor(a.v / b.v)); // Pawn rounds the integer division down
    case '%': if (fl || !b.v) fail(); return I(a.v - b.v * Math.floor(a.v / b.v));
    case '==': return I(a.v === b.v); case '!=': return I(a.v !== b.v);
    case '<': return I(a.v < b.v); case '<=': return I(a.v <= b.v);
    case '>': return I(a.v > b.v); case '>=': return I(a.v >= b.v);
    case '&&': return I(!!a.v && !!b.v); case '||': return I(!!a.v || !!b.v);
  }
  if (fl) fail();
  switch (op) {
    case '&': return I(a.v & b.v); case '|': return I(a.v | b.v); case '^': return I(a.v ^ b.v);
    case '<<': return I(a.v << b.v); case '>>': return I(a.v >> b.v); case '>>>': return I(a.v >>> b.v);
  }
  return fail();
}

// The angle of the trigonometry functions in the chosen unit (radian, degrees, grades), and back
const toRad = (v, mode) => (mode === 1 ? v * Math.PI / 180 : mode === 2 ? v * Math.PI / 200 : v);
const fromRad = (v, mode) => (mode === 1 ? v * 180 / Math.PI : mode === 2 ? v * 200 / Math.PI : v);
function roundBy(v, method) {
  switch (method) {
    case 1: return Math.floor(v);
    case 2: return Math.ceil(v);
    case 3: return Math.trunc(v);
    case 4: { const r = Math.round(v); return Math.abs(v % 1) === 0.5 && r % 2 ? r - 1 : r; }
    default: return Math.sign(v) * Math.round(Math.abs(v));
  }
}

function call(name, args) {
  const a = (i) => (args[i] ? args[i].v : fail());
  const mode = (i) => (args[i] ? args[i].v | 0 : 0);
  switch (name) {
    case 'float': return F(a(0));
    case 'floatabs': return F(Math.abs(a(0)));
    case 'floatadd': return F(a(0) + a(1));
    case 'floatsub': return F(a(0) - a(1));
    case 'floatmul': return F(a(0) * a(1));
    case 'floatdiv': return a(1) ? F(a(0) / a(1)) : fail();
    case 'floatsqroot': return a(0) >= 0 ? F(Math.sqrt(a(0))) : fail();
    case 'floatpower': return F(Math.pow(a(0), a(1)));
    case 'floatlog': return F(Math.log(a(0)) / Math.log(args[1] ? a(1) : 10));
    case 'floatsin': return F(Math.sin(toRad(a(0), mode(1))));
    case 'floatcos': return F(Math.cos(toRad(a(0), mode(1))));
    case 'floattan': return F(Math.tan(toRad(a(0), mode(1))));
    case 'floatasin': return F(fromRad(Math.asin(a(0)), mode(1)));
    case 'floatacos': return F(fromRad(Math.acos(a(0)), mode(1)));
    case 'floatatan': return F(fromRad(Math.atan(a(0)), mode(1)));
    case 'floatatan2': return F(fromRad(Math.atan2(a(0), a(1)), mode(2)));
    case 'floatfract': return F(a(0) - Math.trunc(a(0)));
    case 'floatround': return I(roundBy(a(0), mode(1)));
    case 'floatcmp': return I(Math.sign(a(0) - a(1)));
    case 'min': return a(0) <= a(1) ? args[0] : args[1];
    case 'max': return a(0) >= a(1) ? args[0] : args[1];
    case 'clamp': { const lo = args[1] ? a(1) : -2147483648, hi = args[2] ? a(2) : 2147483647; return a(0) < lo ? args[1] : a(0) > hi ? args[2] : args[0]; }
    case 'abs': return args[0].f ? F(Math.abs(a(0))) : I(Math.abs(a(0)));
  }
  return fail();
}

function evalTokens(toks, look) {
  let i = 0;
  const isOp = (s) => toks[i] && toks[i].t === 'op' && toks[i].s === s;
  const expect = (s) => (isOp(s) ? i++ : fail());
  const bin = (level) => {
    if (level >= LEVELS.length) return unary();
    let a = bin(level + 1);
    while (toks[i] && toks[i].t === 'op' && LEVELS[level].includes(toks[i].s)) {
      const op = toks[i++].s;
      a = apply(op, a, bin(level + 1));
    }
    return a;
  };
  const unary = () => {
    const tk = toks[i] || fail();
    if (tk.t === 'op' && (tk.s === '-' || tk.s === '+' || tk.s === '!' || tk.s === '~')) {
      i++;
      const v = unary();
      if (tk.s === '-') return v.f ? F(-v.v) : I(-v.v);
      if (tk.s === '+') return v;
      if (tk.s === '!') return I(!v.v);
      return v.f ? fail() : I(~v.v);
    }
    // A tag (Float:, _:) does not change the value
    if (tk.t === 'tag') { i++; return unary(); }
    return primary();
  };
  const primary = () => {
    const tk = toks[i++] || fail();
    if (tk.t === 'n') return tk;
    if (tk.t === 'op' && tk.s === '(') { const v = bin(0); expect(')'); return v; }
    if (tk.t !== 'id') fail();
    if (isOp('(')) {
      i++;
      const args = [];
      if (!isOp(')')) { args.push(bin(0)); while (isOp(',')) { i++; args.push(bin(0)); } }
      expect(')');
      return call(tk.s, args);
    }
    if (BUILTIN[tk.s] !== undefined && (tk.s === 'true' || tk.s === 'false')) return I(BUILTIN[tk.s]);
    const v = look ? look(tk.s) : undefined;
    if (v) return v;
    if (v === undefined && BUILTIN[tk.s] !== undefined) return I(BUILTIN[tk.s]);
    return fail();
  };
  const v = bin(0);
  if (i !== toks.length) fail();
  return v;
}

// Value of a Pawn expression, or null when it is not a number that can be worked out.
// look(name) gives the value of a name: {v, f}, null when it is known not to be a number, undefined when it is unknown
export function evalPawnValue(text, look) {
  const toks = tokenize(String(text ?? ''));
  if (!toks || !toks.length) return null;
  try { return evalTokens(toks, look); } catch (err) { if (err === FAIL) return null; throw err; }
}
export function evalPawn(text, look) {
  const r = evalPawnValue(text, look);
  return r ? r.v : null;
}

// ---------------------------------------------------------------- reading the code
const IDENT = /[A-Za-z_@][\w@]*/y;
const isIdStart = (c) => /[A-Za-z_@]/.test(c || '');
const isIdChar = (c) => /[\w@]/.test(c || '');

// Skips a string or a character at i (masked text: the comments are spaces already); returns the index after it, or i
function skipQuoted(t, i) {
  const q = t[i];
  if (q !== '"' && q !== "'") return i;
  for (let j = i + 1; j < t.length; j++) {
    if (t[j] === '\\') { j++; continue; }
    if (t[j] === q || t[j] === '\n') return j + 1;
  }
  return t.length;
}
function matchClose(t, i) {
  const open = t[i], close = { '(': ')', '{': '}', '[': ']' }[open];
  let depth = 0;
  for (let j = i; j < t.length; j++) {
    const c = t[j];
    if (c === '"' || c === "'") { j = skipQuoted(t, j) - 1; continue; }
    if (c === open) depth++;
    else if (c === close && --depth === 0) return j;
  }
  return -1;
}
// The next ';' at the same depth (or the end of the range)
function semicolonAt(t, i, end) {
  let depth = 0;
  for (let j = i; j < end; j++) {
    const c = t[j];
    if (c === '"' || c === "'") { j = skipQuoted(t, j) - 1; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (--depth < 0) return j; }
    else if (c === ';' && depth === 0) return j;
  }
  return end;
}
// Splits by the commas (or ;) at the top level
function splitTop(s, sep = ',') {
  const out = [];
  let depth = 0, cur = 0;
  for (let j = 0; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'") { j = skipQuoted(s, j) - 1; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === sep && depth === 0) { out.push(s.slice(cur, j)); cur = j + 1; }
  }
  out.push(s.slice(cur));
  return out;
}
const wordAt = (t, i) => { IDENT.lastIndex = i; const m = IDENT.exec(t); return m && !isIdChar(t[i - 1]) ? m[0] : ''; };
const skipWs = (t, i) => { while (i < t.length && /\s/.test(t[i])) i++; return i; };

// One declaration "new Float:a = 1.0, b[3], c" -> [{ name, init (text or null), array, start (index of the name) }]
const DECLARATOR = /^(\s*)(?:const\s+)?(?:[A-Za-z_@][\w@]*\s*:\s*)?([A-Za-z_@][\w@]*)\s*(\[)?/;
function declarators(text, offset) {
  const out = [];
  let at = 0;
  for (const part of splitTop(text)) {
    const m = DECLARATOR.exec(part);
    if (m) {
      const eq = splitTop(part, '=');
      out.push({ name: m[2], init: eq.length > 1 ? eq.slice(1).join('=') : null, array: !!m[3], start: offset + at + part.indexOf(m[2], m[1].length), float: /Float\s*:/.test(part.slice(0, part.indexOf(m[2], m[1].length))) });
    }
    at += part.length + 1;
  }
  return out;
}

// The numbers named in the file: #define NAME value and const NAME = value (they never change).
// The globals with a starting value that are never changed again are kept apart (they are hidden by a local of the same name).
function collectNames(masked) {
  const texts = new Map(), clash = new Set();
  const put = (name, text) => {
    if (texts.has(name) && texts.get(name).replace(/\s+/g, '') !== text.replace(/\s+/g, '')) clash.add(name);
    texts.set(name, text);
  };
  for (const m of masked.matchAll(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_@][\w@]*)(?![\w@(])[ \t]*([^\r\n]*)/gm)) {
    const v = m[2].trim();
    if (v && !v.endsWith('\\')) put(m[1], v);
  }
  for (const m of masked.matchAll(/(?<![\w@.])const\s+/g)) {
    const end = semicolonAt(masked, m.index + m[0].length, Math.min(masked.length, m.index + 4000));
    if (masked[end] !== ';') continue; // a parameter (const name[]) ends with ")" instead
    for (const d of declarators(masked.slice(m.index + m[0].length, end), 0)) if (d.init !== null && !d.array) put(d.name, d.init.trim());
  }
  // Globals: "new" or "static" at the top level, with a value, that no other line assigns
  const globals = new Map();
  let depth = 0;
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i];
    if (c === '"' || c === "'") { i = skipQuoted(masked, i) - 1; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 0 && isIdStart(c) && !isIdChar(masked[i - 1])) {
      const w = wordAt(masked, i);
      if ((w === 'new' || w === 'static') && !/^\s*(stock|const)\b/.test(masked.slice(i + w.length, i + w.length + 12))) {
        const end = semicolonAt(masked, i + w.length, masked.length);
        for (const d of declarators(masked.slice(i + w.length, end), 0)) if (!d.array) globals.set(d.name, globals.has(d.name) ? null : { text: d.init === null ? (d.float ? '0.0' : '0') : d.init.trim(), init: d.init !== null });
        i = end;
      } else i += w.length - 1;
    }
  }
  // The starting value of a global counts as its one assignment: one more (or ++) anywhere makes it a variable
  const sets = new Map();
  if (globals.size) for (const m of masked.matchAll(/(?<![\w@.])([A-Za-z_@][\w@]*)\s*(?:(?:[-+*/%&|^]|<<|>>>?)?=(?!=)|\+\+|--)|(?:\+\+|--)\s*([A-Za-z_@][\w@]*)/g)) {
    const name = m[1] || m[2];
    if (globals.has(name)) sets.set(name, (sets.get(name) || 0) + 1);
  }
  for (const [name, g] of globals) {
    if (!g || (sets.get(name) || 0) > (g.init ? 1 : 0)) globals.delete(name);
    else globals.set(name, g.text);
  }
  return { texts, clash, globals };
}

// Looks up the named numbers, working each one out once (a name may use another one)
function makeLookup(texts, clash) {
  const done = new Map(), busy = new Set();
  const look = (name) => {
    if (done.has(name)) return done.get(name);
    if (!texts.has(name) || clash.has(name) || busy.has(name)) return undefined;
    busy.add(name);
    const v = evalPawnValue(texts.get(name), look);
    busy.delete(name);
    done.set(name, v || undefined);
    return v || undefined;
  };
  return look;
}

// The constants of a file only (#define and const), for reading numbers without writing the loops out
export function pawnConstants(masked) {
  const { texts, clash } = collectNames(masked);
  return makeLookup(texts, clash);
}

// ---------------------------------------------------------------- writing the loops out
class Scope {
  constructor(parent = null) { this.vars = new Map(); this.parent = parent; }
  child() { return new Scope(this); }
  get(name) { for (let s = this; s; s = s.parent) if (s.vars.has(name)) return s.vars.get(name); return undefined; }
  declare(name, v) { this.vars.set(name, v); }
  assign(name, v) { for (let s = this; s; s = s.parent) if (s.vars.has(name)) { s.vars.set(name, v); return; } }
}
const CREATES = /\b(?:\w*_)?(?:Create\w*Object|CreateVehicle|AddStaticVehicle|CreateDynamic\w+|CreateActor|CreatePickup|Create3DTextLabel|RemoveBuilding)\w*\s*\(/;
// What the import reads in a loop without creating (the textures of the objects of another loop): those loops are written out too
const READS = /\b(?:\w*_)?(?:\w*Object(?:Material\w*|ToVehicle|ToObject)|Move\w*Object|TextDraw\w+|PlayerTextDraw\w+|GangZone\w+|\w*Actor\w*|AddVehicleComponent|ChangeVehicle\w+|SetPlayer(?:MapIcon|\w*Checkpoint))\s*\(/;
const ASSIGN_OP = /^\s*(?:[-+*/%&|^]|<<|>>>?)?=(?!=)/;
const literal = (val) => {
  let s = val.f ? String(Math.abs(val.v) < 1e-12 ? 0 : +val.v.toPrecision(15)) : String(val.v);
  if (val.f && !/[.e]/i.test(s)) s += '.0';
  return val.v < 0 ? `(${s})` : s;
};

class Walker {
  constructor(orig, masked, look, globals) {
    this.orig = orig; this.t = masked; this.look = look;
    this.loops = 0; this.stuck = 0; this.turns = 0; this.size = 0;
    this.root = new Scope();
    const lookRoot = (name) => { const v = this.root.get(name); return v !== undefined ? v : look(name); };
    for (const [name, text] of globals) this.root.declare(name, evalPawnValue(text, lookRoot));
  }
  lookIn(scope) { return (name) => { const v = scope.get(name); return v !== undefined ? v : this.look(name); }; }
  value(text, scope) { return evalPawnValue(text, this.lookIn(scope)); }

  run() {
    const t = this.t;
    let out = '', from = 0;
    // Code pasted without a function around it (a loop, its variables, the calls that create the items) is read in order, as the
    // body of a function would be
    const top = this.root.child();
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (c === '"' || c === "'") { i = skipQuoted(t, i) - 1; continue; }
      if (c === '#' && /^[ \t]*$/.test(t.slice(t.lastIndexOf('\n', i - 1) + 1, i))) {
        // A preprocessor line (and its continuation lines) is never read as code
        while (i < t.length && t[i] !== '\n') { if (t[i] === '\\' && t[i + 1] === '\r' && t[i + 2] === '\n') i += 2; else if (t[i] === '\\' && t[i + 1] === '\n') i++; i++; }
        continue;
      }
      if (isIdStart(c) && !isIdChar(t[i - 1]) && this.statementStart(i)) {
        const w = wordAt(t, i), kind = this.looseStatement(i, w);
        if (kind) {
          const e = this.stmtEnd(i, t.length);
          out += this.orig.slice(from, i) + (kind === 'block' ? this.walk(i, e, top) : this.statement(i, e, top));
          from = e;
          i = e - 1;
          continue;
        }
        i += w.length - 1;
        continue;
      }
      if (c !== '{') continue;
      const close = matchClose(t, i);
      if (close < 0) break;
      // A function body comes after the ")" of its parameters (an array value or an enum comes after "=" or a name)
      let k = i - 1;
      while (k >= 0 && /\s/.test(t[k])) k--;
      if (t[k] !== ')') { i = close; continue; }
      const open = this.openOf(k);
      const scope = this.root.child();
      if (open >= 0) for (const d of declarators(t.slice(open + 1, k), 0)) scope.declare(d.name, null);
      out += this.orig.slice(from, i + 1) + this.walk(i + 1, close, scope) + '}';
      from = close + 1;
      i = close;
    }
    return out + this.orig.slice(from);
  }
  // Outside the functions: the start of a statement (after ; { } or a preprocessor line, or at the start of the text)
  statementStart(i) {
    const t = this.t;
    let k = i - 1;
    while (k >= 0 && /\s/.test(t[k])) k--;
    if (k < 0 || t[k] === ';' || t[k] === '}' || t[k] === '{') return true;
    return /^[ \t]*#/.test(t.slice(t.lastIndexOf('\n', k) + 1, k + 1));
  }
  // A statement outside the functions that is read as code: 'block' (for, while, do, if), 'stmt' (a variable with its value, an
  // assignment, a call that ends with ";"), or '' (a function, forward, native, enum and the like, left as they are)
  looseStatement(i, w) {
    const t = this.t;
    if (w === 'for' || w === 'while' || w === 'if' || w === 'do') return 'block';
    const after = skipWs(t, i + w.length);
    if (w === 'new' || w === 'static') return /^(?:stock|public|forward|native)\b/.test(t.slice(after, after + 8)) ? '' : 'stmt';
    if (t[after] === '(') {
      const c = matchClose(t, after);
      return c > 0 && t[skipWs(t, c + 1)] === ';' ? 'stmt' : '';
    }
    if (ASSIGN_OP.test(t.slice(after, after + 4)) || t.startsWith('++', after) || t.startsWith('--', after)) return 'stmt';
    return '';
  }
  openOf(closeIdx) {
    let depth = 0;
    for (let j = closeIdx; j >= 0; j--) {
      if (this.t[j] === ')') depth++;
      else if (this.t[j] === '(' && --depth === 0) return j;
    }
    return -1;
  }
  // End of the statement that starts at i (a block, a control statement with its body, or up to its ";")
  stmtEnd(i, end) {
    const t = this.t;
    i = skipWs(t, i);
    if (i >= end) return end;
    if (t[i] === '{') { const c = matchClose(t, i); return c < 0 ? end : c + 1; }
    const w = wordAt(t, i);
    if (w === 'for' || w === 'while' || w === 'if' || w === 'switch') {
      const o = skipWs(t, i + w.length);
      if (t[o] === '(') {
        const c = matchClose(t, o);
        if (c < 0) return end;
        let e = this.stmtEnd(c + 1, end);
        if (w === 'if') { const e2 = skipWs(t, e); if (wordAt(t, e2) === 'else') e = this.stmtEnd(e2 + 4, end); }
        return e;
      }
    }
    if (w === 'else') return this.stmtEnd(i + 4, end);
    if (w === 'do') {
      let e = this.stmtEnd(i + 2, end);
      const e2 = skipWs(t, e);
      if (wordAt(t, e2) === 'while') { const o = skipWs(t, e2 + 5); const c = t[o] === '(' ? matchClose(t, o) : -1; if (c > 0) { const s = skipWs(t, c + 1); e = t[s] === ';' ? s + 1 : c + 1; } }
      return e;
    }
    const s = semicolonAt(t, i, end);
    return Math.min(end, s + 1);
  }
  // The names a stretch of code changes: after it they are unknown (a branch that may or may not run, a loop not written out)
  forget(a, b, scope) {
    const text = this.t.slice(a, b);
    for (const m of text.matchAll(/(?:\+\+|--)\s*([A-Za-z_@][\w@]*)|(?<![\w@.])([A-Za-z_@][\w@]*)\s*(?:\[[^\]]*\]\s*)?(?:(?:[-+*/%&|^]|<<|>>>?)?=(?!=)|\+\+|--)/g)) scope.assign(m[1] || m[2], null);
    // Passed to a Get... function, a name may come back changed (GetPlayerPos(playerid, x, y, z))
    for (const m of text.matchAll(/\bGet\w*\s*\(([^;]*)\)/g)) for (const a of splitTop(m[1])) { const n = a.trim(); if (/^[A-Za-z_@][\w@]*$/.test(n)) scope.assign(n, null); }
  }
  // The code of a range with the known names written as numbers
  subst(a, b, scope, protect = null) {
    const t = this.t;
    let out = '', from = a;
    const getCall = /\bGet\w*\s*\(/.test(t.slice(a, b));
    for (let i = a; i < b; i++) {
      const c = t[i];
      if (c === '"' || c === "'") { i = skipQuoted(t, i) - 1; continue; }
      if (/\d/.test(c) && !isIdChar(t[i - 1])) { while (i + 1 < b && /[\w.]/.test(t[i + 1])) i++; continue; }
      if (!isIdStart(c) || isIdChar(t[i - 1])) continue;
      const w = wordAt(t, i);
      const after = skipWs(t, i + w.length), before = t.slice(Math.max(a, i - 3), i).replace(/\s+$/, '');
      const val = scope.get(w);
      const skip = !val || (protect && protect.has(i)) || getCall || before.endsWith('.') || before.endsWith('++') || before.endsWith('--') ||
        t[after] === '(' || (t[after] === ':' && t[after + 1] !== ':') || ASSIGN_OP.test(t.slice(after, after + 4)) || t.startsWith('++', after) || t.startsWith('--', after);
      if (!skip) { out += this.orig.slice(from, i) + literal(val); from = i + w.length; }
      i += w.length - 1;
    }
    return out + this.orig.slice(from, b);
  }
  grow(s) { this.size += s.length; if (this.size > MAX_OUT) throw FAIL; return s; }

  walk(a, b, scope) {
    const t = this.t;
    let out = '', p = a;
    while (p < b) {
      const q = skipWs(t, p);
      out += this.orig.slice(p, Math.min(q, b));
      p = q;
      if (p >= b) break;
      const c = t[p];
      if (c === '{') {
        const close = matchClose(t, p);
        const e = close < 0 || close >= b ? b : close;
        out += '{' + this.walk(p + 1, e, scope.child()) + (close < 0 || close >= b ? '' : '}');
        p = e + 1;
        continue;
      }
      if (c === '#') { const e = t.indexOf('\n', p); const end = e < 0 || e > b ? b : e; out += this.orig.slice(p, end); p = end; continue; }
      const w = isIdStart(c) ? wordAt(t, p) : '';
      if (w === 'for' || w === 'while' || w === 'if' || w === 'switch') {
        const o = skipWs(t, p + w.length);
        const close = t[o] === '(' ? matchClose(t, o) : -1;
        if (close > 0 && close < b) {
          const bodyStart = close + 1;
          let bodyEnd = this.stmtEnd(bodyStart, b);
          let elseAt = -1;
          if (w === 'if') {
            // The body of the if alone; its else is read as a statement of its own afterwards
            bodyEnd = this.stmtEndNoElse(bodyStart, b);
            const e2 = skipWs(t, bodyEnd);
            if (wordAt(t, e2) === 'else') elseAt = e2;
          }
          if (w === 'for') {
            const unrolled = this.unroll(o, close, bodyStart, bodyEnd, scope);
            if (unrolled !== null) { out += unrolled; p = bodyEnd; continue; }
            if (CREATES.test(t.slice(bodyStart, bodyEnd)) && !/\bsizeof\b/.test(t.slice(o, close))) this.stuck++;
            this.forget(o, bodyEnd, scope);
            out += this.orig.slice(p, bodyStart) + this.walk(bodyStart, bodyEnd, scope.child());
            this.forget(o, bodyEnd, scope);
            p = bodyEnd;
            continue;
          }
          if (w === 'while') this.forget(o, bodyEnd, scope);
          out += this.subst(p, bodyStart, scope) + this.walk(bodyStart, bodyEnd, scope.child());
          this.forget(bodyStart, bodyEnd, scope);
          p = bodyEnd;
          if (elseAt >= 0) {
            out += this.orig.slice(p, elseAt + 4);
            const e = this.stmtEnd(elseAt + 4, b);
            out += this.walk(elseAt + 4, e, scope.child());
            this.forget(elseAt + 4, e, scope);
            p = e;
          }
          continue;
        }
      }
      if (w === 'do' || w === 'else') {
        const e = this.stmtEnd(p + w.length, b);
        this.forget(p, e, scope);
        out += this.orig.slice(p, p + w.length) + this.walk(p + w.length, e, scope.child());
        p = e;
        continue;
      }
      if (w === 'case' || w === 'default') {
        let e = p + w.length;
        while (e < b && !(t[e] === ':' && t[e + 1] !== ':')) e++;
        out += this.orig.slice(p, Math.min(b, e + 1));
        p = e + 1;
        continue;
      }
      const e = Math.min(b, semicolonAt(t, p, b) + 1);
      out += this.statement(p, e, scope);
      p = e;
    }
    return this.grow(out);
  }
  stmtEndNoElse(i, end) {
    const t = this.t;
    i = skipWs(t, i);
    if (t[i] === '{') { const c = matchClose(t, i); return c < 0 ? end : c + 1; }
    const w = wordAt(t, i);
    if (w === 'if') {
      const o = skipWs(t, i + 2);
      const c = t[o] === '(' ? matchClose(t, o) : -1;
      if (c > 0) { let e = this.stmtEndNoElse(c + 1, end); const e2 = skipWs(t, e); if (wordAt(t, e2) === 'else') e = this.stmtEnd(e2 + 4, end); return e; }
    }
    return this.stmtEnd(i, end);
  }
  statement(a, b, scope) {
    const t = this.t, text = t.slice(a, b);
    // A declaration: each name gets its value (or 0, as Pawn does), in order
    const decl = /^(\s*)(?:new|static)\s+(?:const\s+)?|^(\s*)const\s+/.exec(text);
    if (decl) {
      const bodyAt = a + decl[0].length;
      const semi = text.trimEnd().endsWith(';') ? a + text.lastIndexOf(';') : b;
      const list = declarators(t.slice(bodyAt, semi), bodyAt);
      const out = this.subst(a, b, scope, new Set(list.map(d => d.start)));
      for (const d of list) {
        if (d.array) { scope.declare(d.name, null); continue; }
        scope.declare(d.name, d.init === null ? (d.float ? { v: 0, f: true } : { v: 0, f: false }) : this.value(d.init, scope));
      }
      return out;
    }
    // name = value, name += value, name++, ++name
    let m = /^\s*([A-Za-z_@][\w@]*)\s*((?:[-+*/%&|^]|<<|>>>?)?)=(?!=)([\s\S]*?);?\s*$/.exec(text);
    const out = this.subst(a, b, scope);
    if (m && scope.get(m[1]) !== undefined) {
      const rhs = this.value(m[3], scope), cur = scope.get(m[1]);
      scope.assign(m[1], !rhs ? null : !m[2] ? rhs : (!cur ? null : (() => { try { return apply(m[2], cur, rhs); } catch { return null; } })()));
      return out;
    }
    m = /^\s*(?:(\+\+|--)\s*([A-Za-z_@][\w@]*)|([A-Za-z_@][\w@]*)\s*(\+\+|--))\s*;?\s*$/.exec(text);
    if (m) {
      const name = m[2] || m[3], cur = scope.get(name);
      if (cur !== undefined) scope.assign(name, cur ? (cur.f ? F(cur.v + ((m[1] || m[4]) === '++' ? 1 : -1)) : I(cur.v + ((m[1] || m[4]) === '++' ? 1 : -1))) : null);
      return out;
    }
    this.forget(a, b, scope);
    return out;
  }
  // for (new i = a; i < b; i++) with values that can be worked out: the body is written once for each turn
  unroll(open, close, bodyStart, bodyEnd, scope) {
    const t = this.t;
    const parts = splitTop(t.slice(open + 1, close), ';');
    const body = t.slice(bodyStart, bodyEnd), creates = CREATES.test(body);
    if (!creates && !READS.test(body)) return null;
    if (parts.length !== 3 || parts.some(p => p.length > 400) || /\b(?:break|continue|return|goto)\b/.test(body)) return null;
    const init = /^\s*(new\s+)?(?:[A-Za-z_@][\w@]*\s*:\s*)?([A-Za-z_@][\w@]*)\s*(?:=\s*([\s\S]+?))?\s*$/.exec(parts[0]);
    if (!init || (!init[1] && !init[3]) || (!init[1] && scope.get(init[2]) === undefined)) return null;
    const name = init[2];
    let cond = /^\s*([A-Za-z_@][\w@]*)\s*(<=|>=|<|>|!=)\s*([\s\S]+?)\s*$/.exec(parts[1]);
    if (!cond || cond[1] !== name) {
      const r = /^\s*([\s\S]+?)\s*(<=|>=|<|>|!=)\s*([A-Za-z_@][\w@]*)\s*$/.exec(parts[1]);
      if (!r || r[3] !== name) return null;
      cond = [r[0], name, { '<': '>', '>': '<', '<=': '>=', '>=': '<=', '!=': '!=' }[r[2]], r[1]];
    }
    const step = /^\s*(?:(\+\+|--)\s*([A-Za-z_@][\w@]*)|([A-Za-z_@][\w@]*)\s*(\+\+|--)|([A-Za-z_@][\w@]*)\s*([-+])=\s*([\s\S]+?)|([A-Za-z_@][\w@]*)\s*=\s*([A-Za-z_@][\w@]*)\s*([-+])\s*([\s\S]+?))\s*$/.exec(parts[2]);
    if (!step) return null;
    const stepName = step[2] || step[3] || step[5] || step[8];
    if (stepName !== name || (step[9] && step[9] !== name)) return null;
    // The body may not change the counter, the limit or the step
    const changed = new Set();
    for (const mm of body.matchAll(/(?:\+\+|--)\s*([A-Za-z_@][\w@]*)|(?<![\w@.])([A-Za-z_@][\w@]*)\s*(?:(?:[-+*/%&|^]|<<|>>>?)?=(?!=)|\+\+|--)/g)) changed.add(mm[1] || mm[2]);
    const uses = (s) => [...s.matchAll(/[A-Za-z_@][\w@]*/g)].some(x => changed.has(x[0]));
    if (changed.has(name) || uses(cond[3]) || (step[7] && uses(step[7])) || (step[11] && uses(step[11]))) return null;
    // "new i" alone starts at 0, as in Pawn
    const startVal = init[3] !== undefined ? this.value(init[3], scope) : (init[1] ? { v: 0, f: /Float\s*:/.test(parts[0]) } : scope.get(name));
    const limit = this.value(cond[3], scope);
    let delta;
    if (step[1] || step[4]) delta = { v: (step[1] || step[4]) === '++' ? 1 : -1, f: false };
    else {
      const d = this.value(step[7] ?? step[11], scope);
      if (!d) return null;
      delta = (step[6] ?? step[10]) === '-' ? (d.f ? F(-d.v) : I(-d.v)) : d;
    }
    if (!startVal || !limit || !delta.v) return null;
    // The game counts in 32-bit floats: the number of turns follows them (0.1 ten times passes 1.0 there), the values are written clean
    const f32 = (x) => (x.f ? { v: Math.fround(x.v), f: true } : x);
    const end = f32(limit), by = f32(delta);
    const test = (v) => { try { return !!apply(cond[2], v, end).v; } catch { return false; } };
    const values = [];
    for (let v = startVal, turn = f32(startVal); test(turn); v = apply('+', v, delta), turn = f32(apply('+', turn, by))) {
      if (values.length >= MAX_LOOP || this.turns + values.length >= MAX_TURNS) return null;
      values.push(v);
    }
    this.turns += values.length;
    if (creates) this.loops++;
    const pieces = [];
    let last = startVal;
    for (const v of values) {
      const inner = scope.child();
      if (init[1]) inner.declare(name, v); else scope.assign(name, v);
      const piece = this.walk(bodyStart, bodyEnd, inner), k = pieces.length - 1;
      // The turns one under the other, without empty lines between them when the body starts on a line of its own
      if (k >= 0) pieces[k] = /^[ \t]*\r?\n/.test(piece) ? pieces[k].trimEnd() : pieces[k] + '\n';
      pieces.push(piece);
      last = v;
    }
    if (!init[1]) scope.assign(name, values.length ? apply('+', last, delta) : startVal);
    return pieces.join('');
  }
}

// The text of a Pawn file with its simple for loops written out turn by turn and the variables with a known value written
// as numbers inside the functions; look(name) gives the #define and const values for the rest of the reading.
// Returns { text, look, loops (written out), stuck (loops that create items and could not be written out) }
export function expandPawn(source, mask) {
  const masked = mask(source);
  const { texts, clash, globals } = collectNames(masked);
  const look = makeLookup(texts, clash);
  const res = { text: source, look, loops: 0, stuck: 0 };
  if (!/\bfor\s*\(/.test(masked) && !/\b(?:new|static|const)\s+(?:[A-Za-z_@][\w@]*\s*:\s*)?[A-Za-z_@][\w@]*\s*=(?!=)/.test(masked)) return res;
  let w = null;
  try {
    w = new Walker(source, masked, look, globals);
    res.text = w.run();
    res.loops = w.loops;
    res.stuck = w.stuck;
  } catch (err) {
    // Too much text to write out: every loop stays as it was, and the import says so
    if (w) res.stuck = w.stuck + w.loops;
    if (err !== FAIL) console.warn('Pawn expressions:', err);
  }
  return res;
}
