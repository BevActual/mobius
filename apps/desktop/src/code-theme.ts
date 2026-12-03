import { useCallback, useEffect, useState } from 'react';
import { isNotesFailure, type CodeColorTheme } from '@mobius/shared';

/**
 * The editor's colour theme: Mobius's own (which follows the app's theme), or one from an extension installed from
 * Open VSX (code_extensions.rs reads its colours; only hex colours ever reach here). A theme colours the editor alone,
 * not the rest of Code, the way an editor theme does.
 */

const KEY = 'mobius.code.theme';
const HEX = /^#[0-9a-f]{3,8}$/i;

/** The rules that dress the editor in a theme, under `.code-page[data-editor-theme]`. */
export function themeCss(theme: CodeColorTheme): string {
  const c = Object.fromEntries(Object.entries(theme.colors).filter(([, v]) => typeof v === 'string' && HEX.test(v))) as CodeColorTheme['colors'];
  const bg = c.bg ?? (theme.dark ? '#1e1e1e' : '#ffffff');
  const fg = c.fg ?? (theme.dark ? '#d4d4d4' : '#1f1f1f');
  const mix = (p: number) => `color-mix(in srgb, ${fg} ${p}%, ${bg})`;
  const vars: string[] = [
    `color-scheme: ${theme.dark ? 'dark' : 'light'}`,
    `--paper: ${bg}`, `--code-bg: ${bg}`, `--ink: ${fg}`, `--muted: ${mix(62)}`, `--faint: ${mix(42)}`, `--line: ${mix(16)}`, `--raised: ${mix(7)}`,
    `--sel: ${c.selection ?? mix(18)}`, `--code-gutter: ${c.gutter ?? mix(42)}`,
    `background: ${bg}`, `color: ${fg}`,
  ];
  for (const k of ['kw', 'type', 'fn', 'str', 'num', 'com'] as const) {
    const colour = theme.tokens[k]?.color;
    vars.push(`--tok-${k}: ${colour && HEX.test(colour) ? colour : fg}`);
  }
  const at = '.code-page[data-editor-theme] .ed';
  const rules = [`${at} { ${vars.join('; ')}; }`];
  if (c.selection) rules.push(`${at}[data-focused] .ed-sel { background: ${c.selection}; }`);
  if (c.line) rules.push(`${at} .ed-line[data-current] { background: ${c.line}; }`);
  if (c.cursor) rules.push(`${at} .ed-cursor { background: ${c.cursor}; }`);
  if (c.gutterActive) rules.push(`${at} .ed-gutter .ed-n[data-current] { color: ${c.gutterActive}; }`);
  for (const k of ['kw', 'type', 'fn', 'str', 'num', 'com'] as const) {
    const t = theme.tokens[k];
    if (t) rules.push(`${at} .tok-${k} { font-style: ${t.italic ? 'italic' : 'normal'}; font-weight: ${t.bold ? 'var(--fw-semibold)' : 'normal'}; }`);
  }
  return rules.join('\n');
}

function saved(): string | null {
  try { return window.localStorage.getItem(KEY); } catch { return null; }
}

export interface EditorThemes {
  /** Installed colour themes. */
  themes: CodeColorTheme[];
  /** The one the editor wears, or null for Mobius's own. */
  chosen: CodeColorTheme | null;
  choose: (id: string | null) => void;
  /** Reads the installed themes again (after an install or a removal). */
  reload: () => Promise<void>;
}

export function useEditorThemes(): EditorThemes {
  const api = window.mobius.code;
  const [themes, setThemes] = useState<CodeColorTheme[]>([]);
  const [id, setId] = useState<string | null>(saved);
  const reload = useCallback(async () => {
    const got = await api?.themes?.().catch(() => null);
    if (got && !isNotesFailure(got)) setThemes(got);
  }, [api]);
  useEffect(() => { void reload(); }, [reload]);
  const choose = (next: string | null) => {
    setId(next);
    try { if (next) window.localStorage.setItem(KEY, next); else window.localStorage.removeItem(KEY); } catch { /* Kept for this window only. */ }
  };
  return { themes, chosen: themes.find((t) => t.id === id) ?? null, choose, reload };
}
