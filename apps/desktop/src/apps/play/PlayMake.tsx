/** What is made by rule: how one is set, seen as it is moved; and all there is to make, with a picture of each. */
import { useState } from 'react';
import { Button, Slider, Switch } from '../../ui';
import type { Kind, Patch, Texts } from './play-format';
import { anotherMade, asUsual, setMade, settingOf, settingWords, stepOf } from './play-make';
import { MAKERS, MAKER_GROUPS, makerOf } from './play-makers';

const STILLS = Object.fromEntries(Object.entries(import.meta.glob<string>('../../assets/makers/*.webp', { eager: true, query: '?url', import: 'default' })).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -5), url]));
/** What one of them looks like as it usually is. */
export const Still = ({ what }: { what: string }) => (STILLS[what] ? <img className="play-look" src={STILLS[what]} alt="" draggable={false} /> : null);

/** All there is to make, with one press. */
export function Makers({ find, onMake }: { /** Only those whose name has this in it. */ find: string; onMake: (what: string) => void }) {
  const said = find.trim().toLowerCase(), shown = MAKERS.filter((m) => !said || m.name.toLowerCase().includes(said));
  return MAKER_GROUPS.filter((group) => shown.some((m) => m.group === group)).map((group) => (
    <section key={group} aria-label={group} style={said ? undefined : { gridColumn: `span ${MAKERS.filter((m) => m.group === group).length}` }}><h3>{group}</h3>
      <div>{shown.filter((m) => m.group === group).map((m) => <button key={m.id} type="button" title={`${m.name}: set how it is once it is in`} onClick={() => onMake(m.id)}><Still what={m.id} /><span>{m.name}</span></button>)}</div>
    </section>
  ));
}

/** How one is made, a slider for each thing there is to set of it. */
export function MadePanel({ texts, kind, is, onTry, onChange }: { texts: Texts; kind: string; is: Kind; /** It is seen so, and nothing is changed by it. */ onTry: (to: Patch | null) => void; onChange: (to: Patch) => void }) {
  const m = makerOf(is), [moving, setMoving] = useState<{ id: string; v: number } | null>(null);
  if (!m) return null;
  const set = (id: string, v: number) => { setMoving(null); onTry(null); onChange(setMade(texts, kind, id, v)); };
  return (
    <div className="play-group play-recipe" role="group" aria-label="How it is made">
      <h3>How it is made</h3>
      {m.set.map((s) => {
        const v = moving?.id === s.id ? moving.v : settingOf(is, s);
        return s.unit === 'yes' ? <Switch key={s.id} label={s.name} checked={v > 0.5} onChange={(on) => set(s.id, on ? 1 : 0)} />
          : <Slider key={s.id} label={s.name} value={v} min={s.from} max={s.to} step={stepOf(s)} {...(s.from > 0 && s.unit?.endsWith('m') && { scale: 'log' as const })} format={(x) => settingWords(s, x)} onChange={(x) => { setMoving({ id: s.id, v: x }); onTry(setMade(texts, kind, s.id, x)); }} onCommit={(x) => { if (x === settingOf(is, s)) { setMoving(null); onTry(null); } else set(s.id, x); }} />;
      })}
      <div className="play-buttons"><Button onClick={() => onChange(anotherMade(texts, kind))} title="Set the same, and no two alike">Another like it</Button>{is.look?.made?.set && <Button onClick={() => onChange(asUsual(texts, kind))}>As it usually is</Button>}</div>
    </div>
  );
}
