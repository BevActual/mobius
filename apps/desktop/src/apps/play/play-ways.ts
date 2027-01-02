/** The ways people move that come with Play (crates/mobius-play/ways), and how heavy the one you play is. */
import list from '../../../../../crates/mobius-play/ways/ways.json' with { type: 'json' };
import { changeKind, type GameFile, type Patch, type Texts } from './play-format';

export interface Way { id: string; name: string }
export const WAYS: readonly Way[] = list;
/** Someone moves this way from here on; with null, with the moves their model has. */
export const setWay = (texts: Texts, kind: string, way: string | null): Patch => changeKind(texts, kind, (k) => { k.look = { ...k.look }; if (way) k.look.way = way; else delete k.look.way; });

/** How quickly one gets to one's speed and off it, in metres a second each second, and how that feels. */
export const WEIGHTS = [{ quick: 38, name: 'At once' }, { quick: 18, name: 'Lightly' }, { quick: 10, name: 'As people do' }, { quick: 5.5, name: 'Heavily' }] as const;
/** The nearest of them to what a game says. */
export function weightOf(f: GameFile): number {
  const far = (q: number) => Math.abs(Math.log(q / (f.moves?.quick ?? 38)));
  return [...WEIGHTS].sort((a, b) => far(a.quick) - far(b.quick))[0]!.quick;
}
