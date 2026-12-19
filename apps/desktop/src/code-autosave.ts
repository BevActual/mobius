/**
 * Auto save for Code (Settings › Code › Auto save, or the editor's right-click menu): off, a second after typing stops,
 * or when the editor loses focus (another tab, another app, another window). Kept on this computer.
 */
import { useEffect, useRef, useState } from 'react';
import { APP_SETTING_EVENT } from './settings/app-settings';

export const AUTOSAVE_KEY = 'mobius.code.autoSave';
export type AutoSave = 'off' | 'pause' | 'leave';
export const AUTOSAVE_CHOICES: readonly { id: AutoSave; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'pause', label: 'After a pause in typing' },
  { id: 'leave', label: 'When you leave the file' },
];
/** How long typing has to stop before a pause saves. */
export const AUTOSAVE_PAUSE_MS = 1000;

export function readAutoSave(): AutoSave {
  try {
    const v = window.localStorage.getItem(AUTOSAVE_KEY);
    return v === 'pause' || v === 'leave' ? v : 'off';
  } catch { return 'off'; }
}

export function setAutoSave(mode: AutoSave): void {
  try { if (mode === 'off') window.localStorage.removeItem(AUTOSAVE_KEY); else window.localStorage.setItem(AUTOSAVE_KEY, mode); } catch { /* Not kept. */ }
  window.dispatchEvent(new CustomEvent(APP_SETTING_EVENT, { detail: AUTOSAVE_KEY }));
}

/** The auto save choice, following changes made anywhere (Settings, another editor). */
export function useAutoSaveMode(): AutoSave {
  const [mode, setMode] = useState(readAutoSave);
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<string>).detail === AUTOSAVE_KEY) setMode(readAutoSave()); };
    window.addEventListener(APP_SETTING_EVENT, on);
    return () => window.removeEventListener(APP_SETTING_EVENT, on);
  }, []);
  return mode;
}

/**
 * Saves the open file on its own as the choice says. `dirty` is whether it has unsaved typing, `blocked` when it must
 * not be written now (it changed on disk, it has conflicts to settle); `draft` changing restarts the pause.
 */
export function useAutoSave(mode: AutoSave, file: string | null, draft: string, dirty: boolean, blocked: boolean, save: () => unknown, editor: () => HTMLElement | null): void {
  const now = useRef({ dirty, blocked, save });
  now.current = { dirty, blocked, save };
  const ready = () => now.current.dirty && !now.current.blocked;
  // A pause in typing.
  useEffect(() => {
    if (mode !== 'pause' || !dirty || blocked) return undefined;
    const t = window.setTimeout(() => { if (ready()) void now.current.save(); }, AUTOSAVE_PAUSE_MS);
    return () => window.clearTimeout(t);
  }, [mode, draft, dirty, blocked, file]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving: focus goes out of the editor, or the window goes to the background.
  useEffect(() => {
    if (mode !== 'leave') return undefined;
    const out = (e: FocusEvent) => {
      const el = editor();
      if (!el || !(e.target instanceof Node) || !el.contains(e.target)) return;
      if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
      if (ready()) void now.current.save();
    };
    const away = () => { if (ready()) void now.current.save(); };
    document.addEventListener('focusout', out, true);
    window.addEventListener('blur', away);
    return () => { document.removeEventListener('focusout', out, true); window.removeEventListener('blur', away); };
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
}
