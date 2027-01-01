/**
 * What commands print, as a terminal shows it: colours and styles from ANSI escape codes (SGR: the 16 colours, the
 * 256-colour table and 24-bit colour, bold, dim, italic, underline, inverse, strike), a carriage return that writes
 * over its line (progress bars), a backspace that takes back a character, and every other escape code left out.
 */

export interface AnsiStyle { fg?: string; bg?: string; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean; inverse?: boolean; strike?: boolean }
export interface AnsiRun { text: string; style: AnsiStyle }

/**
 * The 16 colours, the same as Shell's real terminals have (THEME in TerminalShell.tsx), light enough to read on the
 * terminal's own dark screen; black is lifted to a grey so text printed in it can still be read there.
 */
const BASIC = ['#6e6e73', '#ff6961', '#7ad67a', '#e6c15a', '#6aa7ff', '#d38fff', '#5fd0d6', '#d1d1d6', '#8e8e93', '#ff8a80', '#9be89b', '#f5d77a', '#8fbfff', '#e3b0ff', '#86e3e8', '#ffffff'];

const hex = (n: number) => n.toString(16).padStart(2, '0');
/** One of the 256-colour table's colours. */
export function color256(n: number): string {
  if (n < 16) return BASIC[n]!;
  if (n < 232) {
    const i = n - 16, steps = [0, 95, 135, 175, 215, 255];
    return `#${hex(steps[Math.floor(i / 36)]!)}${hex(steps[Math.floor(i / 6) % 6]!)}${hex(steps[i % 6]!)}`;
  }
  const g = 8 + (n - 232) * 10;
  return `#${hex(g)}${hex(g)}${hex(g)}`;
}

/** A style changed by one SGR sequence's numbers. */
function apply(style: AnsiStyle, codes: number[]): AnsiStyle {
  let s = { ...style };
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i]!;
    if (c === 0) s = {};
    else if (c === 1) s.bold = true;
    else if (c === 2) s.dim = true;
    else if (c === 3) s.italic = true;
    else if (c === 4) s.underline = true;
    else if (c === 7) s.inverse = true;
    else if (c === 9) s.strike = true;
    else if (c === 22) { delete s.bold; delete s.dim; }
    else if (c === 23) delete s.italic;
    else if (c === 24) delete s.underline;
    else if (c === 27) delete s.inverse;
    else if (c === 29) delete s.strike;
    else if (c >= 30 && c <= 37) s.fg = BASIC[c - 30];
    else if (c >= 90 && c <= 97) s.fg = BASIC[c - 90 + 8];
    else if (c === 39) delete s.fg;
    else if (c >= 40 && c <= 47) s.bg = BASIC[c - 40];
    else if (c >= 100 && c <= 107) s.bg = BASIC[c - 100 + 8];
    else if (c === 49) delete s.bg;
    else if (c === 38 || c === 48) {
      const key = c === 38 ? 'fg' : 'bg';
      if (codes[i + 1] === 5 && codes[i + 2] !== undefined) { s[key] = color256(Math.max(0, Math.min(255, codes[i + 2]!))); i += 2; }
      else if (codes[i + 1] === 2 && codes[i + 4] !== undefined) { s[key] = `#${hex(Math.min(255, codes[i + 2]!))}${hex(Math.min(255, codes[i + 3]!))}${hex(Math.min(255, codes[i + 4]!))}`; i += 4; }
    }
  }
  return s;
}

const same = (a: AnsiStyle, b: AnsiStyle) => JSON.stringify(a) === JSON.stringify(b);
// CSI sequences, OSC (ended by BEL or ST), and two-character escapes.
const ESCAPE = /\x1b\[([0-9;:?]*)([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

/**
 * The runs of styled text in what was printed. Within each line a carriage return goes back to the line's start, so
 * what is written after it covers what was there (a progress bar ends as its last state).
 */
export function ansiRuns(text: string): AnsiRun[] {
  const out: AnsiRun[] = [];
  let style: AnsiStyle = {};
  // The line being written, as cells with their style, so \r and \b can write over it.
  let line: { ch: string; style: AnsiStyle }[] = [];
  let col = 0;
  const flushLine = (end: string) => {
    for (const cell of line) {
      const last = out[out.length - 1];
      if (last && same(last.style, cell.style)) last.text += cell.ch;
      else out.push({ text: cell.ch, style: cell.style });
    }
    if (end) {
      const last = out[out.length - 1];
      if (last && same(last.style, {})) last.text += end; else out.push({ text: end, style: {} });
    }
    line = [];
    col = 0;
  };
  const put = (ch: string) => {
    if (col < line.length) line[col] = { ch, style };
    else line.push({ ch, style });
    col++;
  };
  let at = 0;
  ESCAPE.lastIndex = 0;
  const plain = (s: string) => {
    for (const ch of s) {
      if (ch === '\n') flushLine('\n');
      else if (ch === '\r') col = 0;
      else if (ch === '\b') col = Math.max(0, col - 1);
      else if (ch === '\t' || ch >= ' ') put(ch);
    }
  };
  for (let m = ESCAPE.exec(text); m; m = ESCAPE.exec(text)) {
    plain(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[2] === 'm') style = apply(style, (m[1] || '0').split(/[;:]/).map((x) => (x === '' ? 0 : Number(x))).filter((x) => Number.isFinite(x)));
    else if (m[2] === 'K' && (m[1] === '' || m[1] === '0')) line.length = col; // Erase to the end of the line.
  }
  plain(text.slice(at));
  flushLine('');
  return out.filter((r) => r.text !== '');
}

/** What was printed with its escape codes taken out, as `ansiRuns` would show it: for copying and searching. */
export function plainText(text: string): string {
  return ansiRuns(text).map((r) => r.text).join('');
}

/** A run's look as CSS: inverse swaps its colours (the screen's own when it has none). */
export function ansiCss(s: AnsiStyle): Record<string, string> {
  const css: Record<string, string> = {};
  // The screen is dark: its own text is light on it.
  const fg = s.inverse ? s.bg ?? '#1c1c1e' : s.fg;
  const bg = s.inverse ? s.fg ?? '#e5e5ea' : s.bg;
  if (fg) css.color = fg;
  if (bg) css.backgroundColor = bg;
  if (s.bold) css.fontWeight = '600';
  if (s.dim) css.opacity = '0.65';
  if (s.italic) css.fontStyle = 'italic';
  const lines = [s.underline ? 'underline' : '', s.strike ? 'line-through' : ''].filter(Boolean).join(' ');
  if (lines) css.textDecoration = lines;
  return css;
}
