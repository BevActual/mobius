/**
 * Setup (docs/getting-started/first-run.md): six screens, one question each, for a new person; opened again from the Mobius menu or
 * the launcher ("Set up Mobius").
 */
export const SETUP_STEPS = [
  { id: 'welcome', title: 'Welcome to Mobius' },
  { id: 'look', title: 'Pick a look' },
  { id: 'things', title: 'Bring your things' },
  { id: 'ai', title: 'Choose the AI behind Mobius' },
  { id: 'work', title: 'How should Mobius work with you?' },
  { id: 'ready', title: 'You’re ready' },
] as const;
export type SetupStepId = (typeof SETUP_STEPS)[number]['id'];

/** Whether setup opens by itself: only for someone new, with no model ever chosen here and setup not yet seen. */
export function setupOpens(preferences: { loaded: boolean; setupDone: boolean }, model: { configured: boolean; baseUrl: string } | null): boolean {
  return preferences.loaded && !preferences.setupDone && model !== null && !model.configured && !model.baseUrl;
}

/** A plan by the name people know it by: "Claude subscription" is "Your Claude plan". */
export function planName(name: string): string {
  return `Your ${name.replace(/\s+(subscription|plan|code)$/i, '')} plan`;
}

/** What the free model costs in room, once known: its real size, never a guess. */
export function freeModelLine(found: { here: boolean; size: string | null } | null): string {
  const base = 'Runs on this computer, so what you type stays here.';
  if (!found) return base;
  if (found.here) return `${base} Already downloaded.`;
  return found.size ? `${base} A ${found.size} download.` : base;
}
