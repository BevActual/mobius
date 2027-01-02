/** The person maker's expressions: whole looks to begin with, and what each part of the face does. */
import { Slider } from '../../ui';
import { EXPRESS, LOOKS, lookNamed, type Look } from './scene-express';
import { lookOf, type Person } from './scene-people';

const NONE = 'none', part = (v: number) => `${Math.round(v * 100)}%`, plain = (k: string) => k.replace(/:[lr]$/, '');
/** The person with this on their face, or nothing. */
export function withLook(p: Person, look: Look | undefined): Person { const { mood: _mood, ...rest } = p, { express: _was, ...real } = p.real!; return { ...rest, real: look && Object.keys(look).length ? { ...real, express: look } : real }; }

export function ExpressionOf({ p, set, region, onRegion, apart }: { p: Person; set: (p: Person, drag?: string) => void; region: string | null; onRegion: (id: string) => void; apart: boolean }) {
  const look: Look = lookOf(p) ?? {}, named = Object.keys(look).length ? lookNamed(look) : NONE, here = region && region in EXPRESS ? region : 'mouth', has = EXPRESS[here]!.has;
  const give = (k: string, v: number) => set(withLook(p, Object.fromEntries([...Object.entries(look).filter(([x]) => x !== k && (k.includes(':') || plain(x) !== k)), ...(v || k.includes(':') ? [[k, v]] : [])])), `express ${k}`);
  return (
    <>
      <div className="person-moods" role="radiogroup" aria-label="Expression">{[[NONE, 'At ease'], ...Object.entries(LOOKS).map(([k, l]) => [k, l.name])].map(([k, name]) => <button key={k} type="button" role="radio" aria-checked={named === k} onClick={() => set(withLook(p, k === NONE ? undefined : LOOKS[k!]!.face))}>{name}</button>)}</div>
      <h3>Part by part</h3>
      <div className="person-chips" role="radiogroup" aria-label="Part of the face">{Object.entries(EXPRESS).map(([id, g]) => <button key={id} type="button" role="radio" aria-checked={here === id} data-touched={Object.keys(look).some((k) => plain(k) in g.has) || undefined} onClick={() => onRegion(id)}>{g.name}</button>)}</div>
      {Object.entries(has).flatMap(([k, e]) => (e.sides && apart ? (['l', 'r'] as const).map((side) => ({ k: `${k}:${side}`, name: `${e.name}, ${side === 'l' ? 'left' : 'right'}`, v: look[`${k}:${side}`] ?? look[k] ?? 0, up: e.up })) : [{ k, name: e.name, v: look[k] ?? look[`${k}:l`] ?? 0, up: e.up }]))
        .map((s) => <Slider key={s.k} label={s.name} value={s.v} min={s.up ? 0 : -1} max={1} step={0.02} origin={0} reset={0} format={part} onChange={(v) => give(s.k, v)} />)}
    </>
  );
}
