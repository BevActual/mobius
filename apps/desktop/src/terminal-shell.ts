import type { TerminalSession } from '@mobius/shared';

/** Where the shell chosen for new terminals is kept ('' = this computer's usual one). */
export const shellKey = 'mobius.terminal.shell';
/** The text sizes Ctrl+= and Ctrl+- step through. */
export const TERMINAL_FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20, 24] as const;
/** The terminal's text size, as last set (13 at first). */
export function terminalFontSize(): number {
  const v = Number(typeof localStorage === 'undefined' ? NaN : localStorage.getItem('mobius.terminal.fontSize'));
  return (TERMINAL_FONT_SIZES as readonly number[]).includes(v) ? v : 13;
}

/** A shell's short name: "pwsh.exe" → "PowerShell", "/bin/zsh" → "zsh". */
export function shellName(shell: string): string {
  const base = shell.split(/[\\/]/).pop()!.replace(/\.exe$/i, '');
  const known: Record<string, string> = { pwsh: 'PowerShell', powershell: 'Windows PowerShell', cmd: 'Command Prompt', wsl: 'WSL', bash: 'bash', zsh: 'zsh', fish: 'fish', sh: 'sh', nu: 'Nushell' };
  return known[base.toLowerCase()] ?? base;
}

/** A terminal tab's name: its shell and the folder it started in ("zsh · notes"). */
export function sessionTitle(s: Pick<TerminalSession, 'shell' | 'cwd'>): string {
  const folder = s.cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || 'Workspace';
  return `${shellName(s.shell)} · ${folder}`;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The part of an output event not yet drawn: `drawn` is how many bytes the terminal has drawn in all, the event's `end`
 * how many it printed up to the event's last byte. Counted in bytes as the pty gives them, so a split letter is kept whole.
 */
export function newPart(o: { data: string; end: number }, drawn: number): string {
  if (o.end <= drawn) return '';
  const bytes = encoder.encode(o.data);
  const start = o.end - bytes.length;
  if (start >= drawn) return o.data;
  let from = drawn - start;
  // Not inside a letter: skip continuation bytes.
  while (from < bytes.length && (bytes[from]! & 0xc0) === 0x80) from += 1;
  return decoder.decode(bytes.subarray(from));
}

type KeyTarget = { addEventListener(type: 'keyup', fn: (e: { key: string }) => void, capture: boolean): void; removeEventListener(type: 'keyup', fn: (e: { key: string }) => void, capture: boolean): void };

/**
 * Gives the terminal the keys back only once `key` is up (or after `wait` ms), as closing find with Esc does. A terminal
 * that takes the keys mid-press can pass that Esc on to the program, and PowerShell then reads the next letter typed
 * as Alt+letter and loses it.
 */
export function focusAfterKeyUp(target: KeyTarget, key: string, focus: () => void, wait = 500): void {
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    target.removeEventListener('keyup', up, true);
    clearTimeout(timer);
    focus();
  };
  const up = (e: { key: string }) => { if (e.key === key) go(); };
  target.addEventListener('keyup', up, true);
  const timer = setTimeout(go, wait);
}

/**
 * Whether what the terminal sends is its own answer to a question from the program (a cursor position report
 * `ESC [ row ; col R`, a device attributes or status reply), not a key: those are not sent on while old output is drawn again.
 */
export function isTerminalReply(data: string): boolean {
  return /^\x1b\[[?>=]?[\d;]*[Rcn]$/.test(data) || /^\x1b\[\?[\d;]*\$y$/.test(data) || /^\x1b[P\]].*(\x1b\\|\x07)$/s.test(data);
}

/**
 * A backlog split where its questions stop being answered: `answered` is how many bytes the terminal had printed when
 * keys last went in, `end` how many it has printed in all, `data` the last of them. Questions in `old` were answered
 * then (drawing them again must not answer them again); those in `fresh` still wait for an answer (ConPTY's first
 * cursor question does, and the shell waits on it).
 */
export function splitAnswered(data: string, end: number, answered: number): { old: string; fresh: string } {
  const bytes = encoder.encode(data);
  const start = end - bytes.length;
  let cut = Math.max(0, Math.min(bytes.length, answered - start));
  // Not inside a letter.
  while (cut < bytes.length && (bytes[cut]! & 0xc0) === 0x80) cut += 1;
  return { old: decoder.decode(bytes.subarray(0, cut)), fresh: decoder.decode(bytes.subarray(cut)) };
}
