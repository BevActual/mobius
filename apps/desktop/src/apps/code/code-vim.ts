/**
 * Vim keys for Code's editor (a switch in the status line): Normal, Insert, Visual and Visual line modes, counts,
 * motions, the d c y > < operators, registers, search and a few `:` commands. A pure step: given the text, the caret
 * and the keys so far, what one more key does. The editor applies what comes back, as it would any change.
 */

export type VimMode = 'normal' | 'insert' | 'visual' | 'visual-line';
/** What was yanked or deleted last; `line` when whole lines (p puts them below the caret's line). */
export interface VimReg { text: string; line: boolean }

export interface VimIn {
  text: string;
  /** The caret: in Normal mode it sits on a character (never past a line's last one, unless the line is empty). */
  head: number;
  /** Visual modes: where the selection started. */
  anchor: number;
  mode: VimMode;
  /** Keys typed so far toward a command (`2d`, `f`, `:w`). */
  pending: string;
  reg: VimReg | null;
  /** The last `/` or `?` search, and which way it went. */
  search: { text: string; back: boolean } | null;
  key: string;
  /** One indent level, for > and <. */
  indent?: string;
  /** The column j and k keep to (from the first of a run of them), when there is one. */
  goal?: number | null;
}

export interface VimOut {
  pending: string;
  mode?: VimMode;
  /** The caret (and, in a Visual mode, the anchor) after the key. */
  head?: number;
  anchor?: number;
  /** A change to the text, and where the caret goes after it. */
  edit?: { from: number; to: number; insert: string; caret: number };
  reg?: VimReg;
  search?: { text: string; back: boolean };
  act?: 'undo' | 'redo' | 'save' | 'repeat';
  /** A change `.` can make again: the keys that made it. */
  repeat?: string;
  /** j and k keep to this column. */
  goal?: number | null;
  /** Something to tell the person (a search not found, a command not known). */
  note?: string;
}

const isWord = (c: string) => /[\p{L}\p{N}_]/u.test(c);
const isBlank = (c: string | undefined) => c === ' ' || c === '\t';
/** 0 space, 1 word character, 2 other non-blank; newline is its own (3). */
const cls = (c: string | undefined, big: boolean) => (c === undefined ? -1 : c === '\n' ? 3 : isBlank(c) ? 0 : big ? 1 : isWord(c) ? 1 : 2);

const lineStart = (t: string, p: number) => t.lastIndexOf('\n', p - 1) + 1;
const lineEndAt = (t: string, p: number) => { const n = t.indexOf('\n', p); return n < 0 ? t.length : n; };
const firstNonBlank = (t: string, p: number) => { let i = lineStart(t, p); const e = lineEndAt(t, p); while (i < e && isBlank(t[i])) i += 1; return i; };
/** Where Normal mode's caret may be on the line of `p`: on a character, or the start of an empty line. */
const clampNormal = (t: string, p: number) => { const s = lineStart(t, p); const e = lineEndAt(t, p); return Math.max(s, Math.min(p, e - 1)); };
const lineNo = (t: string, p: number) => { let n = 0; for (let i = t.indexOf('\n'); i >= 0 && i < p; i = t.indexOf('\n', i + 1)) n += 1; return n; };
const startOfLine = (t: string, n: number) => { let p = 0; for (let i = 0; i < n; i += 1) { const q = t.indexOf('\n', p); if (q < 0) return p; p = q + 1; } return p; };
const lineCount = (t: string) => lineNo(t, t.length) + 1;

type Kind = 'exclusive' | 'inclusive' | 'line';
interface Motion { to: number; kind: Kind; goal?: number | null }

function nextWordStart(t: string, p: number, big: boolean): number {
  const c = cls(t[p], big);
  let i = p;
  if (c === 1 || c === 2) while (i < t.length && cls(t[i], big) === c) i += 1;
  else if (c === 3) i += 1;
  // Blanks, and one newline; an empty line is a word of its own.
  while (i < t.length && (isBlank(t[i]) || (t[i] === '\n' && t[i - 1] !== '\n' && i !== p))) {
    if (t[i] === '\n') { i += 1; if (t[i] === '\n') return i; continue; }
    i += 1;
  }
  return i;
}
function wordEnd(t: string, p: number, big: boolean): number {
  let i = p + 1;
  while (i < t.length && (isBlank(t[i]) || t[i] === '\n')) i += 1;
  if (i >= t.length) return Math.max(0, t.length - 1);
  const c = cls(t[i], big);
  while (i + 1 < t.length && cls(t[i + 1], big) === c) i += 1;
  return Math.min(i, t.length - 1);
}
function prevWordStart(t: string, p: number, big: boolean): number {
  let i = p - 1;
  while (i > 0 && (isBlank(t[i]) || t[i] === '\n')) { if (t[i] === '\n' && t[i - 1] === '\n') return i; i -= 1; }
  const c = cls(t[i], big);
  while (i > 0 && cls(t[i - 1], big) === c) i -= 1;
  return Math.max(0, i);
}

/** A motion from `p`, `n` times; null when the keys are not (yet) one. `pend` is true when more keys are needed. */
function motion(t: string, p: number, keys: string, n: number, goal: number | null | undefined): Motion | 'more' | null {
  const col = goal ?? p - lineStart(t, p);
  const toLine = (line: number): Motion => {
    const s = startOfLine(t, Math.max(0, Math.min(lineCount(t) - 1, line)));
    return { to: clampNormal(t, Math.min(s + col, lineEndAt(t, s))), kind: 'line', goal: col };
  };
  const rep = (f: (q: number) => number) => { let q = p; for (let i = 0; i < n; i += 1) q = f(q); return q; };
  switch (keys) {
    case 'h': case 'ArrowLeft': case 'Backspace': return { to: Math.max(lineStart(t, p), p - n), kind: 'exclusive' };
    case 'l': case 'ArrowRight': case ' ': return { to: Math.min(lineEndAt(t, p), p + n), kind: 'exclusive' };
    case 'j': case 'ArrowDown': return toLine(lineNo(t, p) + n);
    case 'k': case 'ArrowUp': return toLine(lineNo(t, p) - n);
    case 'w': return { to: rep((q) => nextWordStart(t, q, false)), kind: 'exclusive' };
    case 'W': return { to: rep((q) => nextWordStart(t, q, true)), kind: 'exclusive' };
    case 'b': return { to: rep((q) => prevWordStart(t, q, false)), kind: 'exclusive' };
    case 'B': return { to: rep((q) => prevWordStart(t, q, true)), kind: 'exclusive' };
    case 'e': return { to: rep((q) => wordEnd(t, q, false)), kind: 'inclusive' };
    case 'E': return { to: rep((q) => wordEnd(t, q, true)), kind: 'inclusive' };
    case '0': case 'Home': return { to: lineStart(t, p), kind: 'exclusive' };
    case '^': return { to: firstNonBlank(t, p), kind: 'exclusive' };
    case '$': case 'End': { const e = lineEndAt(t, n > 1 ? startOfLine(t, lineNo(t, p) + n - 1) : p); return { to: Math.max(lineStart(t, e), e - 1), kind: 'inclusive', goal: 1e9 }; }
    case 'G': return { to: firstNonBlank(t, startOfLine(t, (n > 0 && keysHadCount ? n : lineCount(t)) - 1)), kind: 'line' };
    case 'gg': return { to: firstNonBlank(t, startOfLine(t, (keysHadCount ? n : 1) - 1)), kind: 'line' };
    case 'g': return 'more';
    case '}': return { to: rep((q) => { let i = lineEndAt(t, q); while (i < t.length && t[i + 1] === '\n') i += 1; const blank = t.indexOf('\n\n', i); return blank < 0 ? t.length : blank + 1; }), kind: 'exclusive' };
    case '{': return { to: rep((q) => { let i = lineStart(t, q) - 1; while (i > 0 && t[i - 1] === '\n') i -= 1; const blank = t.lastIndexOf('\n\n', i - 1); return blank < 0 ? 0 : blank + 1; }), kind: 'exclusive' };
    case '%': {
      const e = lineEndAt(t, p);
      let i = p;
      while (i < e && !'()[]{}'.includes(t[i]!)) i += 1;
      if (i >= e) return null;
      const open = '([{'.indexOf(t[i]!);
      const pair = open >= 0 ? ')]}'[open]! : '([{'[')]}'.indexOf(t[i]!)]!;
      const dir = open >= 0 ? 1 : -1;
      let depth = 0;
      for (let j = i; j >= 0 && j < t.length; j += dir) {
        if (t[j] === t[i]) depth += 1;
        else if (t[j] === pair && --depth === 0) return { to: j, kind: 'inclusive' };
      }
      return null;
    }
    default: break;
  }
  if (/^[fFtT]$/.test(keys)) return 'more';
  const m = /^([fFtT])(.)$/u.exec(keys);
  if (m) {
    const [, how, c] = m;
    const s = lineStart(t, p);
    const e = lineEndAt(t, p);
    let q = p;
    for (let i = 0; i < n; i += 1) {
      const from = how === 't' && i === 0 ? q + 2 : how === 'T' && i === 0 ? q - 2 : how === 'f' || how === 't' ? q + 1 : q - 1;
      const at = how === 'f' || how === 't' ? t.indexOf(c!, from) : t.lastIndexOf(c!, from);
      if (at < 0 || at < s || at >= e) return null;
      q = at;
    }
    if (how === 't') q -= 1;
    if (how === 'T') q += 1;
    return { to: q, kind: how === 'f' || how === 't' ? 'inclusive' : 'exclusive' };
  }
  return null;
}
// Whether the keys being read began with a count (G and gg go to that line, not the last or first).
let keysHadCount = false;

/** The span an operator works on, from `a` to a motion's end. */
function span(t: string, a: number, m: Motion): [number, number, boolean] {
  if (m.kind === 'line') {
    const s = lineStart(t, Math.min(a, m.to));
    let e = lineEndAt(t, Math.max(a, m.to));
    if (e < t.length) e += 1;
    return [s, e, true];
  }
  const [x, y] = a <= m.to ? [a, m.to] : [m.to, a];
  return [x, m.kind === 'inclusive' ? Math.min(t.length, y + 1) : y, false];
}

/** Whole lines `a` to `b` (positions on them) shifted by one indent level, in or out. */
function shift(t: string, a: number, b: number, out: boolean, indent: string, n = 1): { from: number; to: number; insert: string } {
  const s = lineStart(t, Math.min(a, b));
  const e = lineEndAt(t, Math.max(a, b));
  const unit = indent.repeat(n);
  const insert = t.slice(s, e).split('\n').map((l) => {
    if (!l.trim()) return l;
    if (!out) return unit + l;
    let cut = 0;
    while (cut < unit.length && (l[cut] === ' ' || l[cut] === '\t')) cut += 1;
    return l.slice(cut);
  }).join('\n');
  return { from: s, to: e, insert };
}

/** One key in Vim's keys. */
export function vimKey(i: VimIn): VimOut {
  const { text: t, key, mode } = i;
  const indent = i.indent ?? '  ';
  if (mode === 'insert') {
    if (key === 'Escape') return { pending: '', mode: 'normal', head: Math.max(lineStart(t, i.head), i.head - 1) };
    return { pending: '' };
  }
  // A `:` command or a search, typed in the status line.
  if (i.pending.startsWith(':') || i.pending.startsWith('/') || i.pending.startsWith('?')) {
    if (key === 'Escape') return { pending: '' };
    if (key === 'Backspace') return { pending: i.pending.length > 1 ? i.pending.slice(0, -1) : '' };
    if (key !== 'Enter') return { pending: key.length === 1 ? i.pending + key : i.pending };
    const typed = i.pending.slice(1);
    if (i.pending[0] === ':') {
      const c = typed.trim();
      if (/^\d+$/.test(c)) { const s = startOfLine(t, Math.max(0, Math.min(lineCount(t), Number(c)) - 1)); return { pending: '', head: firstNonBlank(t, s), mode: 'normal' }; }
      if (c === 'w' || c === 'wq' || c === 'x' || c === 'update') return { pending: '', act: 'save' };
      if (c === 'noh' || c === 'nohlsearch' || c === '') return { pending: '' };
      return { pending: '', note: `Not a command here: :${c}` };
    }
    if (!typed) return i.search ? find(t, i.head, i.search) : { pending: '' };
    return find(t, i.head, { text: typed, back: i.pending[0] === '?' });
  }

  const keys = i.pending + key;
  // Escape ends a Visual mode and drops keys half typed.
  if (key === 'Escape') return mode === 'normal' ? { pending: '' } : { pending: '', mode: 'normal', head: clampNormal(t, i.head) };
  if (key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta') return { pending: i.pending };
  const parsed = /^([1-9]\d*)?([dcy<>]?)([1-9]\d*)?(.*)$/su.exec(keys)!;
  const [, c1 = '', op = '', c2 = '', rest = ''] = parsed;
  const visual = mode === 'visual' || mode === 'visual-line';
  // In a Visual mode an operator acts on the selection at once.
  if (visual && rest === '' && op) return onSelection(i, op, indent);
  if (rest === '') return { pending: keys };
  keysHadCount = c1 !== '' || c2 !== '';
  const n = Math.max(1, Number(c1 || '1')) * Math.max(1, Number(c2 || '1'));

  if (visual && !op) {
    const vOp = ({ x: 'd', d: 'd', y: 'y', c: 'c', s: 'c', '>': '>', '<': '<' } as Record<string, string>)[rest];
    if (vOp) return onSelection(i, vOp, indent);
    if (rest === '~') {
      const [a, b] = selSpan(i);
      const insert = [...t.slice(a, b)].map((ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase())).join('');
      return { pending: '', mode: 'normal', edit: { from: a, to: b, insert, caret: a } };
    }
    if (rest === 'v' || rest === 'V') {
      const next: VimMode = rest === 'v' ? 'visual' : 'visual-line';
      return next === mode ? { pending: '', mode: 'normal', head: clampNormal(t, i.head) } : { pending: '', mode: next };
    }
    if (rest === 'o') return { pending: '', head: i.anchor, anchor: i.head };
  }

  // Operators: doubled (dd, yy, cc, >>, <<) for whole lines, else with a motion.
  if (op) {
    if (rest === op || (op === 'c' && rest === 'c')) {
      const s = lineStart(t, i.head);
      const last = startOfLine(t, Math.min(lineCount(t) - 1, lineNo(t, i.head) + n - 1));
      if (op === '>' || op === '<') { const e = shift(t, s, last, op === '<', indent); return { pending: '', edit: { ...e, caret: firstNonBlank(e.insert, 0) + e.from }, repeat: keys }; }
      let e = lineEndAt(t, last);
      const lines = t.slice(s, e) + '\n';
      if (op === 'y') return { pending: '', reg: { text: lines, line: true }, head: i.head };
      if (op === 'c') { const lead = t.slice(s, firstNonBlank(t, s)); return { pending: '', mode: 'insert', reg: { text: lines, line: true }, edit: { from: s, to: e, insert: lead, caret: s + lead.length } }; }
      // dd: the lines and their newline (the one before, for the last line).
      let from = s;
      if (e < t.length) e += 1; else if (s > 0) from = s - 1;
      const after = t.slice(0, from) + t.slice(e);
      return { pending: '', reg: { text: lines, line: true }, edit: { from, to: e, insert: '', caret: firstNonBlank(after, Math.min(from, after.length)) }, repeat: keys };
    }
    // cw changes to the end of the word, as Vim does.
    const m = motion(t, i.head, op === 'c' && (rest === 'w' || rest === 'W') && !isBlank(t[i.head]) ? (rest === 'w' ? 'e' : 'E') : rest, n, i.goal);
    if (m === 'more') return { pending: keys };
    if (!m) return { pending: '' };
    const [a, b, line] = span(t, i.head, m);
    const cut = t.slice(a, b);
    if (op === 'y') return { pending: '', reg: { text: cut, line }, head: Math.min(i.head, a < i.head ? a : i.head) };
    if (op === '>' || op === '<') { const e = shift(t, a, Math.max(a, b - 1), op === '<', indent); return { pending: '', edit: { ...e, caret: e.from + firstNonBlank(e.insert, 0) }, repeat: keys }; }
    if (op === 'c') {
      const keep = line ? t.slice(a, firstNonBlank(t, a)) : '';
      const to = line && b > a && t[b - 1] === '\n' ? b - 1 : b;
      return { pending: '', mode: 'insert', reg: { text: cut, line }, edit: { from: a, to, insert: keep, caret: a + keep.length } };
    }
    const after = t.slice(0, a) + t.slice(b);
    return { pending: '', reg: { text: cut, line }, edit: { from: a, to: b, insert: '', caret: line ? firstNonBlank(after, Math.min(a, after.length)) : clampNormal(after, a) }, repeat: keys };
  }

  // Commands of their own.
  const here = i.head;
  const e = lineEndAt(t, here);
  switch (rest) {
    case 'i': return { pending: '', mode: 'insert' };
    case 'a': return { pending: '', mode: 'insert', head: Math.min(e, here + (here < e ? 1 : 0)) };
    case 'I': return { pending: '', mode: 'insert', head: firstNonBlank(t, here) };
    case 'A': return { pending: '', mode: 'insert', head: e };
    case 'o': { const lead = t.slice(lineStart(t, here), firstNonBlank(t, here)); return { pending: '', mode: 'insert', edit: { from: e, to: e, insert: `\n${lead}`, caret: e + 1 + lead.length } }; }
    case 'O': { const s = lineStart(t, here); const lead = t.slice(s, firstNonBlank(t, here)); return { pending: '', mode: 'insert', edit: { from: s, to: s, insert: `${lead}\n`, caret: s + lead.length } }; }
    case 'v': return { pending: '', mode: 'visual', anchor: here, head: here };
    case 'V': return { pending: '', mode: 'visual-line', anchor: here, head: here };
    case 'x': case 'Delete': { if (here >= e) return { pending: '' }; const to = Math.min(e, here + n); const after = t.slice(0, here) + t.slice(to); return { pending: '', reg: { text: t.slice(here, to), line: false }, edit: { from: here, to, insert: '', caret: clampNormal(after, here) }, repeat: keys }; }
    case 'X': { const s = lineStart(t, here); const from = Math.max(s, here - n); if (from === here) return { pending: '' }; return { pending: '', reg: { text: t.slice(from, here), line: false }, edit: { from, to: here, insert: '', caret: from }, repeat: keys }; }
    case 'D': return vimKey({ ...i, pending: `${c1}d`, key: '$' });
    case 'C': return vimKey({ ...i, pending: `${c1}c`, key: '$' });
    case 's': return vimKey({ ...i, pending: `${c1}c`, key: 'l' });
    case 'S': return vimKey({ ...i, pending: `${c1}c`, key: 'c' });
    case 'Y': return vimKey({ ...i, pending: `${c1}y`, key: 'y' });
    case 'p': case 'P': {
      const r = i.reg;
      if (!r) return { pending: '' };
      if (r.line) {
        const body = r.text.endsWith('\n') ? r.text : `${r.text}\n`;
        const at = rest === 'p' ? (e < t.length ? e + 1 : e) : lineStart(t, here);
        const insert = rest === 'p' && e >= t.length ? `\n${body.slice(0, -1)}`.repeat(1) + (n > 1 ? `\n${body.slice(0, -1)}`.repeat(n - 1) : '') : body.repeat(n);
        const first = rest === 'p' && e >= t.length ? at + 1 : at;
        const after = t.slice(0, at) + insert + t.slice(at);
        return { pending: '', edit: { from: at, to: at, insert, caret: firstNonBlank(after, first) }, repeat: keys };
      }
      const at = rest === 'p' && here < e ? here + 1 : here;
      const insert = r.text.repeat(n);
      return { pending: '', edit: { from: at, to: at, insert, caret: at + insert.length - 1 }, repeat: keys };
    }
    case 'u': return { pending: '', act: 'undo' };
    case 'Ctrl+r': return { pending: '', act: 'redo' };
    case '.': return { pending: '', act: 'repeat' };
    case 'J': {
      if (e >= t.length) return { pending: '' };
      let next = e + 1;
      while (next < t.length && isBlank(t[next])) next += 1;
      const joint = t[next] === '\n' || next >= t.length ? '' : ' ';
      return { pending: '', edit: { from: e, to: next, insert: joint, caret: e }, repeat: keys };
    }
    case '~': {
      if (here >= e) return { pending: '' };
      const to = Math.min(e, here + n);
      const insert = [...t.slice(here, to)].map((ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase())).join('');
      return { pending: '', edit: { from: here, to, insert, caret: Math.min(to, e - 1) }, repeat: keys };
    }
    case 'r': return { pending: keys };
    case ':': case '/': case '?': return { pending: rest };
    case 'n': case 'N': return i.search ? find(t, here, { text: i.search.text, back: rest === 'N' ? !i.search.back : i.search.back }, false) : { pending: '' };
    case '*': case '#': {
      const [a, b] = wordSpan(t, here);
      if (a === b) return { pending: '' };
      return find(t, here, { text: t.slice(a, b), back: rest === '#' });
    }
    case 'Ctrl+d': case 'Ctrl+u': {
      const m = motion(t, here, rest === 'Ctrl+d' ? 'j' : 'k', 15 * n, i.goal);
      return m && m !== 'more' ? { pending: '', head: m.to, goal: m.goal ?? null } : { pending: '' };
    }
    default: break;
  }
  const r = /^r(.)$/u.exec(rest);
  if (r) {
    if (here + n > e) return { pending: '' };
    return { pending: '', edit: { from: here, to: here + n, insert: r[1]!.repeat(n), caret: here + n - 1 }, repeat: keys };
  }
  // A motion: moves the caret (in a Visual mode, the selection's moving end).
  const m = motion(t, here, rest, n, i.goal);
  if (m === 'more') return { pending: keys };
  if (!m) return { pending: '' };
  const head = visual ? Math.min(m.to, Math.max(0, t.length - (t.endsWith('\n') ? 1 : 0))) : clampNormal(t, m.to);
  return { pending: '', head, goal: m.goal ?? null };
}

/** The selection a Visual mode has: from the anchor to the caret, both characters in (whole lines in Visual line). */
function selSpan(i: VimIn): [number, number] {
  const t = i.text;
  const [a, b] = i.anchor <= i.head ? [i.anchor, i.head] : [i.head, i.anchor];
  if (i.mode === 'visual-line') { let e = lineEndAt(t, b); if (e < t.length) e += 1; return [lineStart(t, a), e]; }
  return [a, Math.min(t.length, b + 1)];
}

function onSelection(i: VimIn, op: string, indent: string): VimOut {
  const t = i.text;
  const line = i.mode === 'visual-line';
  const [a, b] = selSpan(i);
  const cut = t.slice(a, b);
  if (op === 'y') return { pending: '', mode: 'normal', reg: { text: cut, line }, head: a };
  if (op === '>' || op === '<') { const e = shift(t, a, Math.max(a, b - 1), op === '<', indent); return { pending: '', mode: 'normal', edit: { ...e, caret: e.from + firstNonBlank(e.insert, 0) } }; }
  if (op === 'c') { const to = line && t[b - 1] === '\n' ? b - 1 : b; return { pending: '', mode: 'insert', reg: { text: cut, line }, edit: { from: a, to, insert: '', caret: a } }; }
  const after = t.slice(0, a) + t.slice(b);
  return { pending: '', mode: 'normal', reg: { text: cut, line }, edit: { from: a, to: b, insert: '', caret: line ? firstNonBlank(after, Math.min(a, after.length)) : clampNormal(after, Math.min(a, after.length)) } };
}

function wordSpan(t: string, p: number): [number, number] {
  let a = p;
  let b = p;
  while (a > 0 && isWord(t[a - 1]!)) a -= 1;
  while (b < t.length && isWord(t[b]!)) b += 1;
  return [a, b];
}

/** The next place the text is found (wrapping round the file), from just past the caret or before it. */
function find(t: string, p: number, search: { text: string; back: boolean }, keep = true): VimOut {
  const at = search.back
    ? (() => { const before = t.lastIndexOf(search.text, p - 1); return before >= 0 ? before : t.lastIndexOf(search.text); })()
    : (() => { const after = t.indexOf(search.text, p + 1); return after >= 0 ? after : t.indexOf(search.text); })();
  const out: VimOut = { pending: '', ...(keep ? { search } : {}) };
  if (at < 0) return { ...out, note: `Not found: ${search.text}` };
  return { ...out, head: at };
}

/** What the status line says of the mode and the keys typed so far. */
export function vimStatus(mode: VimMode, pending: string): string {
  if (pending.startsWith(':') || pending.startsWith('/') || pending.startsWith('?')) return pending;
  const name = mode === 'insert' ? '-- INSERT --' : mode === 'visual' ? '-- VISUAL --' : mode === 'visual-line' ? '-- VISUAL LINE --' : 'NORMAL';
  return pending ? `${name}  ${pending}` : name;
}
