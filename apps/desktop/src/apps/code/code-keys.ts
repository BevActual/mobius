/**
 * The editor's own keyboard shortcuts, and the person's changes to them. A changed command answers its new keys only:
 * a key press is turned into the command's usual keys before the editor reads it, so the editor keeps one list.
 */
import type { KeyboardEvent } from 'react';

export const KEYS_KEY = 'mobius.code.keys';
export const KEYS_EVENT = 'mobius:code-keys';

/** The commands whose keys can be changed, with their usual keys (Mod is Ctrl, or ⌘ on a Mac). */
export const KEY_COMMANDS: readonly { id: string; label: string; keys: string }[] = [
  { id: 'save', label: 'Save', keys: 'Mod+S' },
  { id: 'find', label: 'Find', keys: 'Mod+F' },
  { id: 'replace', label: 'Replace', keys: 'Mod+H' },
  { id: 'line', label: 'Go to line', keys: 'Mod+G' },
  { id: 'symbol', label: 'Go to symbol in the file', keys: 'Mod+Shift+O' },
  { id: 'projectSymbol', label: 'Go to symbol in the project', keys: 'Mod+T' },
  { id: 'definition', label: 'Go to definition', keys: 'F12' },
  { id: 'references', label: 'Find references', keys: 'Shift+F12' },
  { id: 'implementation', label: 'Go to implementation', keys: 'Mod+F12' },
  { id: 'callers', label: 'Show callers', keys: 'Shift+Alt+H' },
  { id: 'rename', label: 'Rename', keys: 'F2' },
  { id: 'quickFix', label: 'Quick fix', keys: 'Mod+.' },
  { id: 'nextProblem', label: 'Next problem', keys: 'F8' },
  { id: 'format', label: 'Format', keys: 'Shift+Alt+F' },
  { id: 'organize', label: 'Organize imports', keys: 'Shift+Alt+O' },
  { id: 'inline', label: 'Edit with Mobius', keys: 'Mod+I' },
  { id: 'comment', label: 'Comment lines', keys: 'Mod+/' },
  { id: 'indent', label: 'Indent', keys: 'Mod+]' },
  { id: 'outdent', label: 'Outdent', keys: 'Mod+[' },
  { id: 'nextMatch', label: 'Select the next match', keys: 'Mod+D' },
  { id: 'selectLine', label: 'Select the line', keys: 'Mod+L' },
  { id: 'deleteLine', label: 'Delete the line', keys: 'Mod+Shift+K' },
  { id: 'fold', label: 'Fold', keys: 'Mod+Shift+[' },
  { id: 'unfold', label: 'Unfold', keys: 'Mod+Shift+]' },
  { id: 'breakpoint', label: 'Breakpoint', keys: 'F9' },
];

export type KeyMap = Record<string, string>;

const CODES: Record<string, string> = { '/': 'Slash', '.': 'Period', ',': 'Comma', '[': 'BracketLeft', ']': 'BracketRight', ';': 'Semicolon', "'": 'Quote', '`': 'Backquote', '-': 'Minus', '=': 'Equal', '\\': 'Backslash' };
const KEY_OF_CODE: Record<string, string> = Object.fromEntries(Object.entries(CODES).map(([k, c]) => [c, k]));

/** A key press as keys are written here: `Mod+Shift+K`, `Shift+Alt+F`, `F12`; null for a modifier alone. */
export function chordOf(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>, mac: boolean): string | null {
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return null;
  // The key by where it is (so Shift+[ is still [), letters as capitals.
  const fromCode = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? KEY_OF_CODE[e.code];
  const key = fromCode ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  const parts: string[] = [];
  if (mac ? e.metaKey : e.ctrlKey) parts.push('Mod');
  if (mac && e.ctrlKey) parts.push('Ctrl');
  if (e.shiftKey) parts.push('Shift');
  if (e.altKey) parts.push('Alt');
  parts.push(key);
  return parts.join('+');
}

/** The same keys however they were typed: Shift, Alt and Mod in one order. */
export function normalChord(text: string): string {
  const parts = text.split('+').map((p) => p.trim()).filter(Boolean);
  const key = parts.pop() ?? '';
  const has = (m: string) => parts.some((p) => p.toLowerCase() === m.toLowerCase() || (m === 'Mod' && /^(cmd|command|⌘)$/i.test(p)));
  return [has('Mod') && 'Mod', has('Ctrl') && 'Ctrl', has('Shift') && 'Shift', has('Alt') && 'Alt', key.length === 1 ? key.toUpperCase() : key].filter(Boolean).join('+');
}

/** What a key press is to the editor with the person's keys: itself, a command's usual keys, or nothing (null). */
export function mapChord(chord: string, map: KeyMap): string | null {
  for (const c of KEY_COMMANDS) if (map[c.id] && normalChord(map[c.id]!) === chord) return normalChord(c.keys);
  // A command's usual keys do nothing once it has others (unless another command was given them).
  if (KEY_COMMANDS.some((c) => map[c.id] && normalChord(c.keys) === chord)) return null;
  return chord;
}

/** The person's keys, as kept. */
export function readKeyMap(): KeyMap {
  try { const v = JSON.parse(window.localStorage.getItem(KEYS_KEY) ?? '{}') as unknown; return v && typeof v === 'object' ? v as KeyMap : {}; } catch { return {}; }
}
export function writeKeyMap(map: KeyMap): void {
  try { window.localStorage.setItem(KEYS_KEY, JSON.stringify(map)); } catch { /* Not kept. */ }
  window.dispatchEvent(new Event(KEYS_EVENT));
}

/** A key press as the editor should read it: the same event, one standing for other keys, or null to ignore it. */
export function mapKeyEvent<E extends KeyboardEvent>(e: E, map: KeyMap, mac: boolean): E | null {
  if (Object.keys(map).length === 0) return e;
  const chord = chordOf(e, mac);
  if (!chord) return e;
  const to = mapChord(chord, map);
  if (to === null) return null;
  if (to === chord) return e;
  const parts = to.split('+');
  const key = parts.pop()!;
  const code = /^[A-Z]$/.test(key) ? `Key${key}` : /^\d$/.test(key) ? `Digit${key}` : CODES[key] ?? key;
  const mod = parts.includes('Mod');
  const fields = {
    key: key.length === 1 ? key.toLowerCase() : key, code,
    ctrlKey: mac ? parts.includes('Ctrl') : mod, metaKey: mac ? mod : false, shiftKey: parts.includes('Shift'), altKey: parts.includes('Alt'),
  };
  const out = Object.create(e) as E;
  for (const [k, v] of Object.entries(fields)) Object.defineProperty(out, k, { value: v });
  return out;
}
