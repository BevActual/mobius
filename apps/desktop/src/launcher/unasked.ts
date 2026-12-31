const KEY = 'mobius.unasked';

/**
 * What was asked before an AI was chosen: one question, kept until it is asked, changed or put away with Esc. It stands
 * in the field again after setup, after Settings, and after Mobius was opened again.
 */
export const UNASKED = {
  get current(): string { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } },
  set current(words: string) { try { if (words) localStorage.setItem(KEY, words); else localStorage.removeItem(KEY); } catch { /* not kept */ } },
};
