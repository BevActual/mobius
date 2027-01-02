/** The person maker's skin: how it is all over, makeup, what is put on it by hand, and the nails. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Segmented, Slider, TextField } from '../../ui';
import { USUAL, stubbleOf, type Real } from './scene-face';
import { toneOf, type Person } from './scene-people';
import { MAKEUP, MAKEUP_START, MARKS, SCARS, type Makeup, type Mark, type MarkKind } from './scene-skin';
import { TATTOOS } from './scene-tattoos';

/** What the next click puts on the skin, or the next stroke draws. */
export interface Placing { mark: Omit<Mark, 'on' | 'at'>; draw?: true }
const part = (v: number) => `${Math.round(v * 100)}%`, length = (v: number) => (v < 0.01 ? `${(v * 1000).toFixed(1)} mm` : `${(v * 100).toFixed(1)} cm`);
const called = (m: Mark) => (m.kind === 'tattoo' ? (m.words ? `“${m.words}”` : m.lines ? 'Drawn by hand' : TATTOOS[m.what ?? 'rose']!.name) : m.kind === 'scar' && m.what ? `${SCARS[m.what]} scar` : MARKS[m.kind].name);

/** One tattoo in ink, small. */
function Ink({ what }: { what: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = canvas.current!, x = c.getContext('2d')!; c.width = c.height = 96; x.translate(48, 48); x.scale(0.86, 0.86); x.strokeStyle = x.fillStyle = getComputedStyle(c).color; x.lineWidth = 1.7; x.lineCap = x.lineJoin = 'round'; TATTOOS[what]!.draw(x as unknown as OffscreenCanvasRenderingContext2D); }, [what]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

export function SkinOf({ p, set, eyes, placing, onPlacing, chosen, onChosen, onMarks, onWhole }: { p: Person; set: (more: Partial<Person>, drag?: string) => void; eyes: ReactNode; placing: Placing | null; onPlacing: (v: Placing | null) => void; chosen: number | null; onChosen: (i: number | null) => void; onMarks: (m: Mark[], drag?: string) => void; onWhole: (v: boolean) => void }) {
  const [page, setPage] = useState<'skin' | 'makeup' | 'marks' | 'nails'>('skin'), [kind, setKind] = useState<MarkKind>('tattoo'), [words, setWords] = useState(''), [scar, setScar] = useState('thin');
  const age = <Slider label="Age" value={p.age} min={18} max={90} step={1} onChange={(v) => set({ age: v }, 'age')} />, real = p.real;
  if (!real) return <>{age}{eyes}</>;
  const give = (more: Partial<Real>, drag?: string) => set({ real: { ...real, ...more } }, drag), marks = real.marks ?? [], mark = chosen === null ? undefined : marks[chosen];
  const own = (label: string, key: keyof typeof USUAL) => <Slider label={label} value={real[key] ?? USUAL[key]} origin={USUAL[key]} min={0} max={1} step={0.02} format={part} onChange={(v) => give({ [key]: v }, key)} />;
  const makeup = (key: keyof typeof MAKEUP, now: Makeup[keyof Makeup] | null) => { const next = { ...real.makeup }; if (now) next[key] = now; else delete next[key]; return Object.keys(next).length ? { makeup: next } : { makeup: undefined }; };
  const change = (more: Partial<Mark>, drag?: string) => onMarks(marks.map((m, i) => (i === chosen ? { ...m, ...more } : m)), drag);
  const pick = (k: MarkKind) => { setKind(k); onPlacing(k === 'tattoo' ? null : k === 'scar' ? { mark: { kind: k, size: MARKS[k].size, ...(scar === 'thin' ? {} : { what: scar }) }, ...(scar === 'burn' ? {} : { draw: true as const }) } : { mark: { kind: k, size: MARKS[k].size } }); };
  const ink = (more: Partial<Mark>, draw?: true): Placing => ({ mark: { kind: 'tattoo', size: MARKS.tattoo.size, ...more }, ...(draw ? { draw } : {}) }), now = placing?.mark;
  return (
    <>
      <Segmented label="What of the skin" value={page} choices={[{ value: 'skin', label: 'Skin' }, { value: 'makeup', label: 'Makeup' }, { value: 'marks', label: 'Marks' }, { value: 'nails', label: 'Nails' }]} onChange={(v) => { setPage(v); onPlacing(null); onChosen(null); if (v !== 'skin') onWhole(v === 'nails'); }} />
      {page === 'skin' && <>
        <Slider label="Color" value={real.skin} min={0} max={1} step={0.01} format={part} onChange={(skin) => set({ tone: toneOf(skin), real: { ...real, skin } }, 'skin')} />
        {age}
        {own('Redness', 'red')}
        <Slider label="Freckles" value={real.freckles ?? 0} min={0} max={1} step={0.02} format={part} onChange={(freckles) => give({ freckles }, 'freckles')} />
        {own('Moles', 'moles')}{own('Pores', 'pores')}{own('Shine', 'oil')}{own('Under eyes', 'tired')}
        <Slider label="Stubble" value={stubbleOf(real, p.sex >= 0.5)} min={0} max={1} step={0.02} format={part} onChange={(stubble) => give({ stubble }, 'stubble')} />
        {eyes}
      </>}
      {page === 'makeup' && (Object.keys(MAKEUP) as (keyof typeof MAKEUP)[]).map((k) => { const m = real.makeup?.[k], start = MAKEUP_START[k]; return (
        <div key={k} className="person-paint">
          <input type="color" aria-label={`Color of the ${MAKEUP[k].toLowerCase()}`} value={m?.colour ?? start.colour} onChange={(e) => give(makeup(k, { ...(m ?? start), colour: e.target.value }), `paint ${k}`)} />
          <Slider label={MAKEUP[k]} value={m?.much ?? 0} min={0} max={1} step={0.02} format={part} onChange={(much) => give(makeup(k, much ? { ...(m ?? start), much } : null), `paint ${k}`)} />
          {k === 'lips' && m && <Slider label="Gloss" value={m.gloss ?? 0} min={0} max={1} step={0.02} format={part} onChange={(gloss) => give(makeup(k, { ...m, gloss }), 'gloss')} />}
        </div>); })}
      {page === 'nails' && <div className="person-paint">
        <input type="color" aria-label="Color of the polish" value={real.nails?.colour ?? '#a3182d'} onChange={(e) => give({ nails: { much: 1, ...real.nails, colour: e.target.value } }, 'nails')} />
        <Slider label="Polish" value={real.nails?.much ?? 0} min={0} max={1} step={0.02} format={part} onChange={(much) => give({ nails: much ? { colour: '#a3182d', ...real.nails, much } : undefined }, 'nails')} />
      </div>}
      {page === 'marks' && <>
        <div className="person-chips" role="radiogroup" aria-label="What to add">{(Object.keys(MARKS) as MarkKind[]).reverse().map((k) => <button key={k} type="button" role="radio" aria-checked={kind === k && (k === 'tattoo' ? !mark : !!placing)} onClick={() => pick(k)}>{MARKS[k].name}</button>)}</div>
        {kind === 'tattoo' && !mark && <>
          <div className="person-inks">{Object.entries(TATTOOS).map(([k, t]) => <button key={k} type="button" aria-label={t.name} title={t.name} aria-pressed={now?.what === k} onClick={() => onPlacing(ink({ what: k }))}><Ink what={k} /></button>)}
            <button type="button" aria-label="Draw your own" title="Draw your own" aria-pressed={!!placing?.draw} onClick={() => onPlacing(ink({}, true))}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16l1-4 8.500-8.500 3 3L8 15ZM11.500 5.500l3 3" /></svg></button></div>
          <form className="person-words" onSubmit={(e) => { e.preventDefault(); if (words.trim()) onPlacing(ink({ words: words.trim() })); }}><TextField label="Words" hideLabel value={words} maxLength={60} placeholder="Or words of your own" onChange={(v) => { setWords(v); onPlacing(v.trim() ? ink({ words: v.trim() }) : null); }} /></form>
        </>}
        {kind === 'scar' && !mark && <Segmented label="Kind of scar" value={scar} choices={Object.entries(SCARS).map(([value, label]) => ({ value, label }))} onChange={(v) => { setScar(v); onPlacing({ mark: { kind: 'scar', size: MARKS.scar.size, ...(v === 'thin' ? {} : { what: v }) }, ...(v === 'burn' ? {} : { draw: true as const }) }); }} />}
        {marks.length > 0 && <div className="person-marks" role="listbox" aria-label="On the skin">{marks.map((m, i) => <button key={i} type="button" role="option" aria-selected={i === chosen} onClick={() => { onPlacing(null); onChosen(i === chosen ? null : i); }}>{called(m)}</button>)}</div>}
        {mark && <>
          {!mark.lines && <Slider label="Size" value={mark.size} min={MARKS[mark.kind].least} max={MARKS[mark.kind].most} step={0.0005} format={length} onChange={(size) => change({ size }, 'mark size')} />}
          <Slider label="Turn" value={mark.turn ?? 0} min={-180} max={180} origin={0} step={1} format={(v) => `${v}°`} onChange={(turn) => change({ turn }, 'mark turn')} />
          <Slider label="Strength" value={mark.much ?? MARKS[mark.kind].much} min={0.05} max={1} step={0.01} format={part} onChange={(much) => change({ much }, 'mark much')} />
          {mark.kind !== 'scar' && <label className="person-ink"><span>Color</span><input type="color" value={mark.colour ?? MARKS[mark.kind].colour} onChange={(e) => change({ colour: e.target.value }, 'mark colour')} /></label>}
          <button type="button" className="person-away" onClick={() => { onMarks(marks.filter((_, i) => i !== chosen)); onChosen(null); }}>Take it away</button>
        </>}
      </>}
    </>
  );
}
