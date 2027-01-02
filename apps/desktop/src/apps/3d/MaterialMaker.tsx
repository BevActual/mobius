/** The material maker: pick what to start from, change it with sliders, lay things on it, and ask for more like it. */
import './material-maker.css';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import balls from '../../assets/materials.webp?url';
import { Button, IconButton, Menu, Segmented, Slider, WindowButtons, barIcon } from '../../ui';
import { FOV, type Camera } from '../cad/cad-view';
import { MaterialNodes, type Adding } from './MaterialNodes';
import { Dye, Turned, length, part } from './maker-parts';
import { levelAt, nodesOf, pathIn, rowOf } from './scene-nodes';
import { closeBall, stageOf, type Shown } from './made-stage';
import { MOST_OVER, OVER, OVERS, RULE, STARTS, another, madeName, newOver, readRecipe, type Over, type Recipe } from './scene-made';
import { usePictures } from './pictures';
import { shapeOf } from './scene-modifiers';
import { SceneRendered } from './SceneRendered';
import { SceneRenderer, geometryCache } from './scene-view';
import type { SceneObject } from './scene-format';

/** A start's ball, or nothing of its own: cut from the sheet they are all on. */
export const ballOf = (i: number): CSSProperties => ({ backgroundImage: `url(${balls})`, backgroundSize: `${STARTS.length * 100}% 100%`, backgroundPosition: `${(i / (STARTS.length - 1)) * 100}% 0` });
export const startOf = (r: Recipe): number => Math.max(0, STARTS.findIndex((s) => s.name === madeName({ ...r, over: [] }) || (s.recipe.rule === r.rule && !s.recipe.over.length)));

/** It, as it will look: turned with a drag, nearer with the wheel. */
function Stage({ recipe, shown, own, close = false }: { recipe: Recipe; shown: Shown; own: SceneObject | null; /** The ball by itself, filling a small view. */ close?: boolean }) {
  const geometry = useMemo(() => geometryCache(shapeOf), []), { doc, cam: first } = useMemo(() => { const s = stageOf(recipe, shown, own, geometry); return close && shown === 'ball' ? { doc: { ...s.doc, objects: s.doc.objects.filter((o) => o.id !== 'floor') }, cam: closeBall(recipe) } : s; }, [recipe, shown, own, geometry, close]);
  const [turned, setTurned] = useState<{ of: Shown; cam: Camera } | null>(null), cam = turned?.of === shown ? turned.cam : first;
  const { pictures, come } = usePictures(doc), canvas = useRef<HTMLCanvasElement>(null), view = useRef<SceneRenderer | null>(null);
  const [there, setThere] = useState(false), [failed, setFailed] = useState(false), [size, setSize] = useState(0);
  useEffect(() => {
    try { view.current = new SceneRenderer(canvas.current!); view.current.look = 'lit'; view.current.clean = true; } catch { return undefined; }
    const watch = new ResizeObserver(() => setSize((v) => v + 1)); watch.observe(canvas.current!);
    const of = canvas.current!;
    // A large view's memory is given back at once, not when the browser comes round to it.
    return () => { watch.disconnect(); view.current?.dispose(); view.current = null; window.setTimeout(() => { if (!of.isConnected) of.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext(); }); };
  }, []);
  useEffect(() => { const v = view.current; if (!v) return; v.pictures = pictures; v.draw(doc, geometry, cam); }, [doc, cam, come, size, geometry, pictures]);
  const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const box = e.currentTarget, from = cam, x = e.clientX, y = e.clientY;
    box.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => setTurned({ of: shown, cam: { ...from, yaw: from.yaw - (m.clientX - x) * 0.006, pitch: Math.min(1.5, Math.max(0.03, from.pitch + (m.clientY - y) * 0.006)) } });
    const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up); };
    box.addEventListener('pointermove', move); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  };
  return (
    <div className="maker-stage" role="img" aria-label={`${madeName(recipe)}, as it will look`} onPointerDown={drag} onWheel={(e) => setTurned({ of: shown, cam: { ...cam, dist: Math.min(first.dist * 3, Math.max(first.dist * 0.35, cam.dist * Math.exp(e.deltaY * 0.001))) } })}>
      {!failed && <SceneRendered doc={doc} cam={cam} fov={FOV} camera={null} pictures={pictures} picturesIn={come} busy={false} paused={false} keep onPicture={setThere} onFail={() => setFailed(true)} />}
      <canvas ref={canvas} style={there && !failed ? { visibility: 'hidden' } : undefined} />
    </div>
  );
}

/** Several of them at once, each on a ball of its own. */
function Balls({ recipes, names, pressed, onPick }: { recipes: readonly Recipe[]; names: readonly string[]; pressed: ReadonlySet<number>; onPick: (i: number) => void }) {
  const geometry = useMemo(() => geometryCache(shapeOf), []), scenes = useMemo(() => recipes.map((r) => { const s = stageOf(r, 'ball', null, geometry); return { ...s, doc: { ...s.doc, objects: s.doc.objects.filter((o) => o.id !== 'floor') }, cam: closeBall(r) }; }), [recipes, geometry]);
  const all = useMemo(() => ({ ...scenes[0]!.doc, objects: scenes.flatMap((s) => s.doc.objects) }), [scenes]), { pictures, come } = usePictures(all, 512), slots = useRef<(HTMLCanvasElement | null)[]>([]);
  useEffect(() => {
    const canvas = document.createElement('canvas'); let view: SceneRenderer;
    try { view = new SceneRenderer(canvas); } catch { return undefined; }
    view.look = 'lit'; view.clean = true; view.pictures = pictures;
    scenes.forEach((s, i) => { const to = slots.current[i]; if (!to || !pictures(s.doc.objects[0]!.material!.texture!)) return; view.draw(s.doc, geometry, s.cam, FOV, [to.width, to.height]); to.getContext('2d')!.drawImage(canvas, 0, 0); });
    view.dispose(); canvas.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext();
    return undefined;
  }, [scenes, come, geometry, pictures]);
  return <div className="maker-eight">{scenes.map((_, i) => <button key={i} type="button" aria-label={names[i]} aria-pressed={pressed.has(i)} onClick={() => onPick(i)}><canvas ref={(el) => { slots.current[i] = el; }} width={360} height={360} /></button>)}</div>;
}

export function MaterialMaker({ start, own, here, home = 'Scene', onUse, onClose, onSay, onSave }: {
  /** The one to change; without it, a start is picked first. */ start: Recipe | null;
  /** What it is for, to be shown on. */ own: SceneObject | null;
  /** Those already there. */ here: readonly Recipe[];
  /** Where one came from and goes back to: Play says "Game". */ home?: string;
  onUse: (r: Recipe) => void; onClose: () => void;
  /** Words on what it should be, for Mobius. */ onSay?: ((words: string, now: Recipe | null) => void) | undefined;
  onSave?: ((r: Recipe) => Promise<string>) | undefined;
}) {
  const [now, setNow] = useState<Recipe | null>(start), [layer, setLayer] = useState(-1), [shown, setShown] = useState<Shown>('ball');
  const [eight, setEight] = useState<{ of: Recipe; by: number; round: number; picked: number } | null>(null), [words, setWords] = useState(''), [note, setNote] = useState('');
  const [wired, setWired] = useState(!!start?.nodes), [adding, setAdding] = useState<Adding | null>(null), row = now?.nodes ? rowOf(now.nodes) : null, asNodes = useMemo(() => (now && wired ? { ...now, nodes: nodesOf(now) } : null), [now, wired]);
  const [opened, setPath] = useState<string[]>([]), path = useMemo(() => (asNodes ? pathIn(asNodes.nodes, opened) : []), [asNodes, opened]);
  const past = useRef<Recipe[]>([]), ahead = useRef<Recipe[]>([]), last = useRef({ of: '', at: 0 }), box = useRef<HTMLDivElement>(null);
  const change = (to: Partial<Recipe>, drag = '') => {
    if (!now) return;
    const t = performance.now(), same = !!drag && drag === last.current.of && t - last.current.at < 700;
    if (!same) { past.current.push(now); ahead.current = []; }
    last.current = { of: drag, at: t };
    setNow(readRecipe({ ...now, ...to }));
  };
  const step = (from: Recipe[], to: Recipe[]) => { const r = from.pop(); if (!r || !now) return; to.push(now); last.current.of = ''; setNow(r); if (r.nodes) setWired(true); setLayer((l) => Math.min(l, r.over.length - 1)); };
  const how = (to: string) => { if (!now) return; if (to === 'nodes') setWired(true); else if (!now.nodes) setWired(false); else if (row) { change({ ...row, nodes: undefined as never }); setWired(false); setLayer(-1); } setAdding(null); };
  const back = () => { if (eight) setEight(null); else if (path.length) setPath(path.slice(0, -1)); else if (now && !start) { setNow(null); past.current = []; ahead.current = []; } else onClose(); };
  useEffect(() => { box.current?.focus(); }, []);
  // What had the keys may be gone with the change (a wire just cut): the maker takes them, so undo still works.
  useEffect(() => { if (document.activeElement === document.body) box.current?.focus({ preventScroll: true }); });
  const over = now?.over[layer] ?? null, setOver = (to: Partial<Over>, drag: string) => now && change({ over: now.over.map((o, i) => (i === layer ? { ...o, ...to } : o)) }, `${layer} ${drag}`);
  const more = useMemo(() => (eight ? Array.from({ length: 8 }, () => another(eight.of, eight.by)) : []), [eight?.of, eight?.by, eight?.round]); // eslint-disable-line react-hooks/exhaustive-deps
  const say = (e: { preventDefault: () => void }) => { e.preventDefault(); if (words.trim()) onSay?.(words.trim(), now); };
  const Field = (example: string) => onSay && <form className="maker-say" onSubmit={say}><input type="text" aria-label="Describe a material" placeholder={example} value={words} maxLength={500} onChange={(e) => setWords(e.target.value)} /></form>;
  let body: ReactNode;
  if (eight) body = (
    <div className="maker-page">
      <h1>Eight more like it</h1><p>{madeName(eight.of)}, made again. Pick the one you want.</p>
      <Balls recipes={more} names={more.map((_, i) => `Number ${i + 1}`)} pressed={new Set([eight.picked])} onPick={(picked) => setEight({ ...eight, picked })} />
      <div className="maker-eight-foot"><Slider label="How different" value={eight.by} min={0} max={1} step={0.05} reset={0.35} format={part} onChange={(by) => setEight({ ...eight, by, picked: -1 })} />
        <Button onClick={() => setEight({ ...eight, round: eight.round + 1, picked: -1 })}>Eight others</Button><Button kind="primary" disabled={eight.picked < 0} onClick={() => { change(more[eight.picked]!); setEight(null); }}>Keep</Button></div>
    </div>
  );
  else if (!now) body = (
    <div className="maker-page">
      <h1>What would you like to make?</h1><p>Start from any of these. Everything about it can change.</p>
      {here.length > 0 && <div className="maker-here"><span>In this {home.toLowerCase()}</span>{here.map((r, i) => <button key={i} type="button" onClick={() => setNow(r)}><i style={ballOf(startOf(r))} aria-hidden="true" />{madeName(r)}</button>)}</div>}
      <div className="maker-starts">{STARTS.map((s, i) => <button key={s.name} type="button" onClick={() => { setNow(s.recipe); setLayer(s.recipe.over.length - 1); }}><i style={ballOf(i)} aria-hidden="true" />{s.name}</button>)}</div>
      {Field('Or describe it: an old harbor wall, salt stains, moss near the bottom')}
    </div>
  );
  else {
    const about = RULE[now.rule], shownOn = <Segmented<Shown> label="Shown on" value={shown} onChange={setShown} choices={[{ value: 'ball', label: 'Ball' }, { value: 'flat', label: 'Flat' }, ...(own ? [{ value: 'object' as const, label: own.name.length > 12 ? 'My object' : own.name }] : [])]} />;
    body = (
      <>
        {asNodes ? <MaterialNodes recipe={asNodes} path={path} onPath={(to) => { setPath(to); setAdding(null); }} adding={adding} onAdding={setAdding} onChange={(nodes, drag) => change({ nodes }, drag)} preview={<div className="maker-card maker-peek"><div><Stage recipe={now} shown={shown} own={own} close /></div>{shownOn}</div>} /> : <>
        <Stage recipe={now} shown={shown} own={own} />
        <section className="maker-card maker-made-of" aria-label="What it is made of">
          <h2>What it is made of</h2>
          <ul>
            {now.over.map((o, i) => [o, i] as const).reverse().map(([o, i]) => <li key={i}><button type="button" aria-pressed={layer === i} onClick={() => setLayer(i)}><i style={{ background: o.colour }} aria-hidden="true" /><span>{OVER[o.kind].name}</span><em>{part(o.much)}</em></button></li>)}
            <li><button type="button" aria-pressed={layer < 0} onClick={() => setLayer(-1)}><i style={ballOf(startOf(now))} aria-hidden="true" /><span>{about.name}</span></button></li>
          </ul>
          {now.over.length < MOST_OVER && <Menu label="Put something on it" entries={OVERS.map((k) => ({ label: OVER[k].name, icon: <i className="maker-dot" style={{ background: OVER[k].colour }} />, run: () => { change({ over: [...now.over, newOver(k)] }); setLayer(now.over.length); } }))} trigger={<button type="button" className="maker-add">{barIcon('M10 4.500v11M4.500 10h11')}<span>Put something on it</span></button>} />}
        </section>
        <section className="maker-card maker-turns" aria-label={over ? OVER[over.kind].name : about.name}>
          {over ? <>
            <h2>{OVER[over.kind].name}</h2>
            <Slider label="How much" value={over.much} min={0} max={1} step={0.01} reset={OVER[over.kind].much} format={part} onChange={(much) => setOver({ much }, 'much')} />
            <Slider label={OVER[over.kind].size} value={over.size} min={OVER[over.kind].sized[0]} max={OVER[over.kind].sized[1]} step={0.005} scale="log" reset={OVER[over.kind].sized[2]} format={length} onChange={(size) => setOver({ size }, 'size')} />
            {OVER[over.kind].deep && <Slider label={over.kind === 'edges' || over.kind === 'dirt' ? 'How far in' : 'Thick'} value={over.deep} min={OVER[over.kind].deep![0]} max={OVER[over.kind].deep![1]} step={0.0005} scale="log" reset={OVER[over.kind].deep![2]} format={length} onChange={(deep) => setOver({ deep }, 'deep')} />}
            <h3>Color</h3><div className="maker-dyes"><Dye name="Color" value={over.colour} onChange={(colour) => setOver({ colour }, 'colour')} /></div>
            <div className="maker-pair">{layer > 0 && <Button onClick={() => { const o = [...now.over]; [o[layer - 1], o[layer]] = [o[layer]!, o[layer - 1]!]; change({ over: o }); setLayer(layer - 1); }}>Under the next</Button>}<Button onClick={() => { change({ over: now.over.filter((_, i) => i !== layer) }); setLayer(layer - 1); }}>Take it off</Button></div>
          </> : <>
            <h2>{about.name}</h2>
            {about.turns.map((t, i) => (now.rule === 'metal' && i === 1 && !now.values[0] ? null : <Turned key={t.name} turn={t} value={now.values[i]!} onChange={(v) => change({ values: now.values.map((x, k) => (k === i ? v : x)) }, t.name)} />))}
            <h3>Colors</h3><div className="maker-dyes">{about.colours.map((name, i) => (now.rule === 'cloth' && i === 3 ? null : <Dye key={name} name={name} value={now.colours[i]!} onChange={(v) => change({ colours: now.colours.map((x, k) => (k === i ? v : x)) }, name)} />))}</div>
            <Slider label="Felt" value={now.felt} min={0} max={3} step={0.05} reset={1} format={part} onChange={(felt) => change({ felt }, 'felt')} />
            <Slider label="Repeats after" value={now.metres} min={about.metres[0]} max={about.metres[1]} step={0.01} scale="log" format={length} onChange={(metres) => change({ metres }, 'metres')} />
          </>}
          <div className="maker-pair"><Button onClick={() => change({ seed: Math.floor(Math.random() * 99999) })}>Another one</Button><Button onClick={() => setEight({ of: now, by: 0.35, round: 0, picked: -1 })}>Show eight</Button></div>
        </section>
        </>}
        <div className="maker-foot" role="toolbar" aria-label="How it is made and shown">
          {asNodes ? <button type="button" className="maker-plus" aria-haspopup="dialog" aria-expanded={!!adding} onClick={() => setAdding({ at: null, seen: null, from: null })}>{barIcon('M10 4.500v11M4.500 10h11')}Add</button> : shownOn}
          <Segmented<string> label="How it is made" value={wired ? 'nodes' : 'sliders'} onChange={how} choices={[{ value: 'sliders', label: 'Sliders', ...(now.nodes && !row ? { disabled: true, hint: 'It is wired by hand now. Its sliders are on its nodes.' } : {}) }, { value: 'nodes', label: 'Nodes' }]} />
          <button type="button" className="maker-use" onClick={() => onUse(now)}>Use it</button>
        </div>
        {note && <p className="maker-note" role="status">{note}</p>}
      </>
    );
  }
  return createPortal(
    <div ref={box} className="maker" role="dialog" aria-modal="true" aria-label="Material maker" tabIndex={-1} data-page={!now || !!eight || undefined}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); back(); }
        const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
        if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) step(ahead.current, past.current); else step(past.current, ahead.current); }
        if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); step(ahead.current, past.current); }
      }}>
      {body}
      <div className="maker-bar" data-tauri-drag-region>
        <button type="button" className="maker-back" onClick={back}>{barIcon('M12 5l-5 5 5 5')}{eight ? madeName(eight.of) : path.length ? 'Back' : now && !start ? 'Materials' : home}</button>
        {now && !eight && <><input className="maker-name" type="text" aria-label="Name" key={madeName(now)} defaultValue={madeName(now)} maxLength={60} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== madeName(now)) change({ name }); }} />
          {path.length > 0 && <nav className="maker-path" aria-label="Open groups">{path.map((id, i) => <span key={id + String(i)}>{barIcon('M8 5l5 5-5 5')}<button type="button" aria-current={i === path.length - 1 ? 'page' : undefined} onClick={() => setPath(path.slice(0, i + 1))}>{levelAt(asNodes!.nodes, path.slice(0, i)).find((x) => x.id === id)!.name}</button></span>)}</nav>}
          <IconButton label="Undo" disabled={!past.current.length} onClick={() => step(past.current, ahead.current)} icon={barIcon('M7 5 3.500 8.500 7 12M3.500 8.500H12a4 4 0 0 1 0 8H9')} /><IconButton label="Redo" disabled={!ahead.current.length} onClick={() => step(ahead.current, past.current)} icon={barIcon('M13 5l3.500 3.500L13 12M16.500 8.500H8a4 4 0 0 0 0 8h3')} />
          {onSave && <Button kind="quiet" onClick={() => { setNote('Saving its pictures…'); void onSave(now).then(setNote, (e: unknown) => setNote(e instanceof Error ? e.message : String(e))); }}>Save its pictures</Button>}</>}
        <span data-tauri-drag-region /><WindowButtons />
      </div>
    </div>, document.body);
}
