/** Things made by rule, as the engine makes them (crates/mobius-play/world/src/make.rs): a kind says only what it is and how it is set. */
import { addThing, apply, changeKind, freeName, readGame, type Game, type Kind, type Patch, type Texts, type V3 } from './play-format';
import { MAKERS, makerOf, type MakerSet, type Recipe } from './play-makers';
import { freeKindName } from './play-pieces';

export const settingOf = (k: Kind | undefined, s: MakerSet): number => k?.look?.made?.set?.[s.id] ?? s.is;
const near = (v: number, to: number) => Math.round(v * to) / to;
/** How a setting is told: as long as it is, as many as there are, or how much. */
export function settingWords(s: MakerSet, v: number): string {
  if (s.unit === 'cm' || (s.unit === 'm' && v < 1)) return `${near(v * 100, s.unit === 'cm' ? 10 : 1)} cm`;
  if (s.unit === 'm') return `${near(v, 100)} m`;
  if (s.unit === '%') return `${Math.round(v * 100)}%`;
  return `${near(v, 1)}${s.unit === '°' ? '°' : ''}`;
}
/** How far apart its steps are, on a slider. */
export const stepOf = (s: MakerSet): number => (s.unit === 'cm' ? 0.005 : s.unit === 'm' ? 0.01 : s.unit === '%' ? 0.01 : 1);

/** How far one reaches from its middle along the ground, at its usual size times how large it is set. */
export function madeReach(k: Kind | undefined): number | null {
  const m = makerOf(k);
  if (!m) return null;
  const of = (id: string | undefined) => { const s = m.set.find((x) => x.id === id); return s ? settingOf(k, s) : null; };
  const sides = [of(m.long), of(m.wide)].filter((v) => v !== null);
  return sides.length ? Math.max(...sides) / 2 : (of(m.high) ?? 1) * 0.5;
}

/** What is pulled at on the picture: which of its settings, and to what. */
export interface Pulled { id: string; set: string; to: number; done: boolean }
/** Another one of them. */
const chance = () => 1 + Math.floor(Math.random() * 99_999);
/** A kind of its own, as it usually is, and one of it at a place. */
export function newMade(texts: Texts, g: Game, what: string, at: V3 | null, way = 0, another = chance()): { kind: string; id: string | null; patch: Patch } {
  const m = MAKERS.find((x) => x.id === what)!, kind = freeName(m.id, (n) => g.kinds.has(n));
  const patch: Patch = { [`kinds/${kind}.json`]: '{"version":1}' }, own = { version: 1, name: freeKindName(g, m.name), look: { made: { what, another } }, body: m.as === 'falls' ? { as: 'falls' as const, kg: m.kg } : { as: 'stays' as const } };
  Object.assign(patch, changeKind(apply(texts, patch), kind, (k) => { Object.assign(k, own); }));
  const now = readGame(apply(texts, patch), [], g.level);
  if (!at || 'problem' in now) return { kind, id: null, patch };
  // Its front is to whoever looks.
  const turn = ((Math.round((way * 180) / Math.PI) - 90 + 540) % 360) - 180, more = addThing(now, { kind, at, ...(turn !== 0 && { turn: [0, 0, turn] as V3 }) });
  return { kind, id: more.id, patch: { ...patch, ...more.patch } };
}
const change = (texts: Texts, kind: string, to: (made: Recipe) => void): Patch => changeKind(texts, kind, (k) => { const made = k.look?.made; if (made) to(made); });
/** What is set as it usually is, is not written. */
export const setMade = (texts: Texts, kind: string, id: string, v: number): Patch => change(texts, kind, (made) => {
  const s = MAKERS.find((m) => m.id === made.what)?.set.find((x) => x.id === id);
  if (!s) return;
  const set = { ...made.set, [id]: near(Math.min(s.to, Math.max(s.from, v)), 1000) };
  if (set[id] === s.is) delete set[id];
  if (Object.keys(set).length) made.set = set; else delete made.set;
});
export const anotherMade = (texts: Texts, kind: string, another = chance()): Patch => change(texts, kind, (made) => { made.another = another; });
/** All as it usually is again, and the same one. */
export const asUsual = (texts: Texts, kind: string): Patch => change(texts, kind, (made) => { delete made.set; });
