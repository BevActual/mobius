import type { SkillInfo } from '@mobius/shared';

/**
 * The "/" picker: a message that starts with /<name> asks for that Ability (the core's skills prompt says so), so
 * typing "/" at the start of the box lists them, narrowed as the name is typed.
 */

/** Rows shown at once: enough to choose from, few enough to read at a glance. */
export const SLASH_MAX = 8;

/** What is typed after the "/" while the picker is open: only at the start of the box, before any space or line. */
export function slashQuery(draft: string, caret: number): string | null {
  if (!draft.startsWith('/') || caret < 1) return null;
  const typed = draft.slice(1, caret);
  if (/\s/.test(typed)) return null;
  // The caret must end the name: "/pla|n trip" is editing a name already chosen, not choosing one.
  const after = draft.slice(caret).match(/^\S*/)?.[0] ?? '';
  return after ? null : typed.toLowerCase();
}

/** The Abilities that match: names that start with what was typed first, then names or descriptions that hold it. */
export function slashMatches(skills: readonly SkillInfo[], query: string): SkillInfo[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...skills].sort((a, b) => b.modified - a.modified || a.name.localeCompare(b.name)).slice(0, SLASH_MAX);
  const starts = skills.filter((s) => s.name.startsWith(q));
  const holds = skills.filter((s) => !s.name.startsWith(q) && (s.name.includes(q) || s.description.toLowerCase().includes(q)));
  const byName = (a: SkillInfo, b: SkillInfo) => a.name.localeCompare(b.name);
  return [...starts.sort(byName), ...holds.sort(byName)].slice(0, SLASH_MAX);
}

/** The box once an Ability is chosen: its /name in place of what was typed, then whatever followed, after one space. */
export function withSlash(draft: string, name: string): string {
  const rest = draft.replace(/^\/\S*/, '').replace(/^\s+/, '');
  return `/${name} ${rest}`;
}
