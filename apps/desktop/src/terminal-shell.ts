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
