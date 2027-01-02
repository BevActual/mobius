/** The person maker's hair: on the head, on the face, and on the rest of the body. */
import { useState, type ReactNode } from 'react';
import { Segmented, Slider } from '../../ui';
import { BEARDS, GROWS, type Growth, type GrowsOn } from './scene-face';
import type { Person } from './scene-people';

const ON: Record<'face' | 'body', GrowsOn[]> = { face: ['beard', 'moustache'], body: ['chest', 'arms', 'legs'] };
const part = (v: number) => `${Math.round(v * 100)}%`, length = (v: number) => (v < 0.01 ? `${(v * 1000).toFixed(1)} mm` : `${(v * 100).toFixed(1)} cm`);

export function AllHair({ p, set, head }: { p: Person; set: (more: Partial<Person>, drag?: string) => void; head: ReactNode }) {
  const [page, setPage] = useState<'head' | 'face' | 'body'>('head'), real = p.real;
  if (!real) return head;
  const give = (id: GrowsOn, g: Growth | null, drag?: string) => { const next = { ...real.grows }; if (g) next[id] = g; else delete next[id]; set({ real: { ...real, grows: Object.keys(next).length ? next : undefined } }, drag); };
  return (
    <>
      <Segmented label="Hair on" value={page} choices={[{ value: 'head', label: 'Head' }, { value: 'face', label: 'Face' }, { value: 'body', label: 'Body' }]} onChange={setPage} />
      {page === 'head' ? head : ON[page].map((id) => { const of = GROWS[id], g = real.grows?.[id], now = g ?? of.start; return (
        <div key={id} className="person-paint">
          <input type="color" aria-label={`Color of the ${of.name.toLowerCase()} hair`} value={now.colour ?? p.hair?.colour ?? '#4a3527'} onChange={(e) => give(id, { ...now, colour: e.target.value }, `hair ${id}`)} />
          <Slider label={of.name} value={g?.much ?? 0} min={0} max={1} step={0.02} format={part} onChange={(much) => give(id, much ? { ...now, much } : null, `hair ${id}`)} />
          {g && <>
            {id === 'beard' && <Segmented label="Cut of the beard" value={g.cut ?? 'full'} choices={Object.entries(BEARDS).map(([value, label]) => ({ value, label }))} onChange={(v) => { const { cut: _cut, ...rest } = g; give(id, v === 'full' ? rest : { ...rest, cut: v }); }} />}
            <Slider label="Length" value={g.long} min={0.002} max={of.longest} step={0.001} scale="log" format={length} onChange={(long) => give(id, { ...g, long }, `long ${id}`)} />
            <Slider label="Curl" value={g.curl ?? 0} min={0} max={1} step={0.02} format={part} onChange={(curl) => give(id, { ...g, curl }, `curl ${id}`)} />
          </>}
        </div>); })}
    </>
  );
}
