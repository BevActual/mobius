import type { SectionId } from './manifest';

/** The page Settings showed last. Settings opens at its first page, but the way back from the Desk leads to this one. */
interface LastPlace { section: SectionId; subpage: string; detail?: string }
let last: LastPlace | null = null;
let again = false;
export const keepSettingsPlace = (place: LastPlace): void => { last = place; again = false; };
/** The next opening is at the page left. */
export const settingsAgain = (): void => { again = true; };
export const settingsPlace = (): LastPlace | null => (again ? last : null);
