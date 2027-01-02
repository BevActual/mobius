/** How somebody can feel, as their face shows it (crates/mobius-play/world/moods.json). */
import list from '../../../../../crates/mobius-play/world/moods.json' with { type: 'json' };
import { changeKind, type Patch, type Texts } from './play-format';

export interface Mood { id: string; name: string }
export const MOODS: readonly Mood[] = list;
/** As everybody is who nothing is said of. */
export const CALM = 'calm';
/** Somebody feels this way from the start; calm is as usual, and not kept. */
export const setMood = (texts: Texts, kind: string, mood: string): Patch => changeKind(texts, kind, (k) => { k.look = { ...k.look }; if (mood !== CALM) k.look.mood = mood; else delete k.look.mood; });
