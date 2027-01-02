// The inspector: numbers, material, modifiers, editing, sculpting and the world.
import { useState, type ReactNode, type CSSProperties, useRef, useEffect } from 'react';
import { AllSettings, Slider, Button, Switch, Segmented, Select, Menu } from '../../../ui';
import { SCENE_MATERIALS, isMaterial, materialName, sizeOf, sized } from '../scene-materials';
import { ballOf, startOf } from '../MaterialMaker';
import { type Vec3, type SceneObject, DEFAULT_MATERIAL, KIND_NAMES, type LightKind, lightSize, type Letters, MAX_LETTERS, LETTER_STYLES, type LetterStyle, type ModifierType, newModifier, IN_METRES, type Modifier, MAX_MODIFIERS, MODIFIER_NAMES, MAX_SUBDIVIDE, type SolidOp, SOLID_NAMES, type SceneDoc, type SkyKind } from '../scene-format';
import { shapeOf } from '../scene-modifiers';
import { letterProblem } from '../scene-letters';
import { MAX_SEGMENTS } from '../scene-bevel';
import { type Topology, type EditMode, chosenFaces, chosenEdges, middleOf } from '../scene-edit';
import { type Brush, BRUSHES, MAX_SCULPT_CORNERS } from '../scene-sculpt';
import { LineGroup } from '../SceneLine';
import { modifierEntries, ReshapeLines } from '../SceneReshape';
import { SurfaceBalls, SurfaceLines } from '../SceneSurface';
import { withSurface } from '../scene-surface';
import { HairGroup } from '../SceneHair';
import { hourWords } from '../scene-weather';
import { type Light, HourSlider, LightAndWeather } from '../ScenePlaces';
import { AXES, nameOfRef, round, Icon } from './parts';


export function NumberField({ label, short, value, onChange, step = 0.1, min, max }: { label: string; short?: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number }) {
  return (
    <label className="scene-field">
      <span aria-hidden={short ? true : undefined}>{short ?? label}</span>
      <input type="number" aria-label={label} value={Math.round(value * 1000) / 1000} step={step} min={min} max={max}
        onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v))); }} />
    </label>
  );
}
export function Triple({ legend, unit, value, onChange, step, min }: { legend: string; unit: string; value: Vec3; onChange: (v: Vec3) => void; step?: number; min?: number }) {
  return (
    <fieldset className="scene-triple">
      <legend>{legend} <span className="muted">{unit}</span></legend>
      {[0, 1, 2].map((i) => <NumberField key={i} label={`${legend} ${AXES[i]}`} short={AXES[i]} value={value[i]!} step={step} min={min} max={100000} onChange={(v) => { const n = [...value] as Vec3; n[i] = v; onChange(n); }} />)}
    </fieldset>
  );
}

/** A group's name: kept when it is left, or on Enter, since every keystroke would be a new group. */
export function GroupName({ group }: { group: { name: string; names: string[]; rename: (name: string) => void } }) {
  const [name, setName] = useState(group.name);
  const taken = name.trim() !== group.name && group.names.includes(name.trim());
  const keep = () => { const n = name.trim().slice(0, 80); if (n && n !== group.name && !taken) group.rename(n); else setName(group.name); };
  return <input type="text" className="scene-name" aria-label="Name of the group" value={name} maxLength={80} aria-invalid={taken || undefined} title={taken ? 'Another group has this name' : undefined}
    onChange={(e) => setName(e.target.value)} onBlur={keep} onKeyDown={(e) => { if (e.key === 'Enter') keep(); }} />;
}

/** Exact numbers shown or put away: kept for the next object chosen, on this device. */
export const NUMBERS = 'mobius.scene.numbers';
/** Every setting of what is chosen shown in its card, or only the first few. */
const ALL = 'mobius.scene.all';
const allOpen = () => { try { return localStorage.getItem(ALL) === '1'; } catch { return false; } };
export const numbersOpen = () => { try { return localStorage.getItem(NUMBERS) === '1'; } catch { return false; } };

/** What is chosen, short: its name and size, what it is made of, how it stands; exact numbers under one heading. */
export function ObjectInspector({ o, linePoint, count, size, sidesOf, isCamera, animate, edit, editOne, onUseCamera, onDelete, onApply, frame, onKey, onUnkey, onPicture, focus, onTakeOut, problem, group, falls, onMaker, light = null }: {
  /** The scene's light, where the settings are a card beside what is chosen (docs/design/apps-and-the-desk.md): the card has the name, the finish and the light, and the rest once All settings is pressed. */ light?: Light | null;
  /** What it does when the scene plays, while animating. */ falls: ReactNode; /** How large one is along its own x, y and z. */ sidesOf: (o: SceneObject) => Vec3;
  /** Every part of one group is chosen: its name, and how to let its parts go. */ group: { name: string; names: string[]; rename: (name: string) => void; ungroup: () => void } | null;
  /** A part of a join or a cut back as a shape of its own. */ onTakeOut: (mod: number, part: number) => void; /** Why its joins and cuts cannot be done. */ problem: string | null;
  /** The point chosen of a line. */ linePoint: number | null;
  /** Opens the material maker. */ onMaker?: (() => void) | undefined;
  o: SceneObject; count: number; size: string | null; isCamera: boolean; animate: boolean; edit: (fn: (o: SceneObject) => void, drag?: string) => void; editOne: (fn: (o: SceneObject) => void, drag?: string) => void; onUseCamera: () => void; onDelete: () => void; onApply: (i: number) => void;
  frame: number; onKey: () => void; onUnkey: () => void; onPicture: () => void; /** The object chosen beside a camera, and how far in front of it it is. */ focus: { name: string; far: number } | null;
}) {
  const focusOn = focus?.far ?? null, focusName = focus?.name;
  const keyNow = o.keys?.find((k) => k.frame === frame);
  const mat = o.material ?? DEFAULT_MATERIAL;
  const [numbers, setNumbers] = useState(numbersOpen);
  const showNumbers = (on: boolean) => { setNumbers(on); try { localStorage.setItem(NUMBERS, on ? '1' : '0'); } catch { /* not remembered */ } };
  const [all, setAll] = useState(allOpen);
  /** Left out of the short card (three-d-app.css). */
  const full = { 'data-full': true };
  const showAll = (on: boolean) => { setAll(on); try { localStorage.setItem(ALL, on ? '1' : '0'); } catch { /* not remembered */ } };
  const finish = (label: string, value: number, max: number, set: (m: SceneObject['material'] & object, v: number) => void) => (
    <Slider label={label} value={value} min={0} max={max} step={0.05} {...(light && max === 1 ? { format: (v: number) => `${Math.round(v * 100)}%` } : { hideValue: true })} onChange={(v) => edit((x) => { if (x.material) set(x.material, v); }, label)} />
  );
  return (
    <div className="scene-inspector" aria-label={`About ${o.name}`} data-short={(light && !all) || undefined}>
      <div className="scene-title">
        {group ? <GroupName key={group.name} group={group} /> : <input type="text" className="scene-name" aria-label="Name" value={o.name} maxLength={80} onChange={(e) => editOne((x) => { x.name = e.target.value.slice(0, 80) || KIND_NAMES[x.kind]; }, 'name')} />}
        {light && o.material && !group && count === 1 && <p className="scene-made-of muted">{materialName(mat)}</p>}
        <p className="muted"{...full}>{group ? `Group of ${count}. Material changes go to all of them; double-click one to change it alone.` : count > 1 ? `${count} chosen. Material changes go to all of them.` : size ?? KIND_NAMES[o.kind]}</p>
      </div>
      {!group && o.line && <LineGroup line={o.line} chosen={linePoint} onLine={(fn, drag) => editOne((x) => { if (x.line) fn(x.line); }, drag)} />}
      {falls}
      {o.material && (
        <div className="scene-group" role="group" aria-label="Material">
          <strong>Material</strong>
          {onMaker && <div className="scene-made">{mat.made ? <><i style={ballOf(startOf(mat.made))} aria-hidden="true" /><span>{materialName(mat)}</span></> : <span>Brick, rock, cloth…</span>}<Button kind="quiet" onClick={onMaker}>{mat.made ? 'Change it…' : 'Make a material…'}</Button></div>}
          <div className="scene-swatches">
            {SCENE_MATERIALS.map((m) => (
              <button key={m.name} type="button" className="scene-swatch" aria-label={m.name} title={m.name} aria-pressed={isMaterial(mat, m)} data-metal={m.metal > 0.5 || undefined} data-glass={m.glass ? true : undefined} style={{ '--ball': m.colour } as CSSProperties}
                onClick={() => edit((x) => { if (x.material?.made) x.material = { ...DEFAULT_MATERIAL }; if (x.material) { x.material.colour = m.colour; x.material.metal = m.metal; x.material.rough = m.rough; if (m.glass) x.material.glass = m.glass; else delete x.material.glass; if (m.coat) x.material.coat = m.coat; else delete x.material.coat; delete x.material.surface; delete x.material.soft; } })} />
            ))}
          </div>
          <div className="scene-more" {...full}><SurfaceBalls now={mat.surface?.kind} onPick={(kind) => edit((x) => {
            if (!x.material) return;
            x.material = withSurface(x.material, kind, sidesOf(x));
          })} />
          {!mat.made && <label className="scene-line"><span>Color</span><input type="color" aria-label="Color" value={mat.colour} onChange={(e) => edit((x) => { if (x.material) x.material.colour = e.target.value; }, 'colour')} /></label>}</div>
          {mat.surface && <SurfaceLines surface={mat.surface} onSurface={(to, drag) => edit((x) => { if (x.material?.surface) x.material.surface = { ...x.material.surface, ...to }; }, drag)} />}
          <div className="scene-line" {...full}><span>Picture</span>
            {mat.texture && !mat.made ? <span className="scene-picture">
              <span className="scene-picture-name" title={nameOfRef(mat.texture)}>{nameOfRef(mat.texture)}</span>
              <Button kind="quiet" onClick={onPicture}>Change…</Button>
              <Button kind="quiet" onClick={() => edit((x) => { if (x.material) delete x.material.texture; })}>Remove picture</Button>
            </span> : <Button kind="quiet" onClick={onPicture} title="A picture over its surface, tinted by its color">Add a picture…</Button>}
          </div>
          {mat.texture && !mat.surface && !mat.made && finish('Relief', mat.relief ?? 0, 1, (m, v) => { if (v > 0) m.relief = v; else delete m.relief; })}
        </div>
      )}
      {o.material && (
        <div className="scene-group" role="group" aria-label="Finish">
          <strong>Finish</strong>
          {!mat.made && <>{finish('Rough', mat.rough, 1, (m, v) => { m.rough = v; })}
          {finish('Metal', mat.metal, 1, (m, v) => { m.metal = v; })}</>}
          <div className="scene-more" {...full}>{!mat.made && <>{finish('Glass', mat.glass ?? 0, 1, (m, v) => { if (v > 0) m.glass = v; else delete m.glass; })}
          {finish('Soft', mat.soft ?? 0, 1, (m, v) => { if (v > 0) m.soft = v; else delete m.soft; })}</>}
          {finish('Coat', mat.coat ?? 0, 1, (m, v) => { if (v > 0) m.coat = v; else delete m.coat; })}
          {finish('Glow', mat.emit ?? 0, 10, (m, v) => { if (v > 0) m.emit = v; else delete m.emit; })}
          <Switch label="Shade smooth" checked={!!o.smooth} onChange={(on) => edit((x) => { if (on) x.smooth = true; else delete x.smooth; })} /></div>
        </div>
      )}
      {!group && o.material && !o.person && !animate && <div className="scene-more" {...full}><HairGroup hair={o.hair} size={Math.max(...sidesOf(o))} edit={(fn, drag) => edit((x) => { const hair = fn(x.hair); if (hair) x.hair = hair; else delete x.hair; }, drag)} /></div>}
      {!group && o.letters && <LettersGroup key={o.id} o={o} letters={o.letters} editOne={editOne} />}
      {o.light && (
        <div className="scene-group" role="group" aria-label="Light">
          <strong>Light</strong>
          <Segmented<LightKind> label="Kind of light" wide value={o.light.type} onChange={(type) => editOne((x) => { if (x.light) { x.light.type = type; x.light.power = type === 'sun' ? 3 : type === 'area' ? 300 : 1000; delete x.light.size; } })}
            choices={[{ value: 'point', label: 'Point' }, { value: 'sun', label: 'Sun' }, { value: 'spot', label: 'Spot' }, { value: 'area', label: 'Soft box' }]} />
          <div className="scene-row">
            <NumberField label={o.light.type === 'sun' ? 'Strength' : 'Power (W)'} value={o.light.power} min={0} max={1e6} step={o.light.type === 'sun' ? 0.5 : 100} onChange={(v) => editOne((x) => { if (x.light) x.light.power = v; })} />
            <label className="scene-field scene-colour"><span>Color</span><input type="color" aria-label="Light color" value={o.light.colour} onChange={(e) => editOne((x) => { if (x.light) x.light.colour = e.target.value; }, 'light')} /></label>
          </div>
          {o.light.type === 'sun'
            ? <Slider label="Softness" value={lightSize(o.light)} min={0} max={20} step={0.1} origin={0.5} reset={0.5} format={(v) => `${v}°`} onChange={(v) => editOne((x) => { if (x.light) x.light.size = v; }, 'softness')} />
            : <Slider label={o.light.type === 'area' ? 'Width' : 'Softness'} value={lightSize(o.light)} min={0.01} max={10} step={0.01} scale="log" format={(v) => `${Math.round(v * 100) / 100} m`} onChange={(v) => editOne((x) => { if (x.light) x.light.size = v; }, 'softness')} />}
        </div>
      )}
      {o.camera && (
        <div className="scene-group" role="group" aria-label="Camera">
          <strong>Camera</strong>
          <NumberField label="Lens (mm)" value={o.camera.lens} min={1} max={500} step={5} onChange={(v) => editOne((x) => { if (x.camera) x.camera.lens = v; })} />
          <Slider label="Blur" value={o.camera.fstop ? round(16 / o.camera.fstop, 0.01) : 0} min={0} max={16} step={0.1} reset={0} format={(v) => (v ? `f/${Math.round((16 / v) * 10) / 10}` : 'Off')}
            onChange={(v) => editOne((x) => { if (x.camera) { if (v > 0) x.camera.fstop = Math.round((16 / v) * 100) / 100; else delete x.camera.fstop; } }, 'blur')} />
          <Slider label="Movement blur" value={o.camera.shutter ?? 0} min={0} max={1} step={0.05} reset={0} format={(v) => (v ? `${Math.round(v * 360)}°` : 'Off')}
            onChange={(v) => editOne((x) => { if (x.camera) { if (v > 0) x.camera.shutter = v; else delete x.camera.shutter; } }, 'shutter')} />
          {!!o.camera.fstop && <div className="scene-line"><span>Focus</span><span className="scene-picture">{o.camera.focus ? `${Math.round(o.camera.focus * 100) / 100} m` : 'What is in the middle'}
            {focusOn !== null && <Button kind="quiet" title="Keep it sharp as far away as the object chosen before the camera" onClick={() => editOne((x) => { if (x.camera) x.camera.focus = focusOn; })}>Use {focusName}</Button>}
            {!!o.camera.focus && <Button kind="quiet" onClick={() => editOne((x) => { if (x.camera) delete x.camera.focus; })}>Middle</Button>}</span></div>}
          <Slider label="Exposure" value={o.camera.exposure ?? 0} min={-5} max={5} step={0.1} reset={0} onChange={(v) => editOne((x) => { if (x.camera) { if (v) x.camera.exposure = v; else delete x.camera.exposure; } }, 'exposure')} />
          <p className="muted scene-empty-line">Blur and exposure show in the Rendered look, through this camera.</p>
          {!isCamera && <Button onClick={onUseCamera}>Take pictures through this camera</Button>}
        </div>
      )}
      {group && <div className="scene-row" {...full}><Button keys="Ctrl+Shift+G" onClick={group.ungroup}>Ungroup</Button></div>}
      {!group && <div className="scene-group" role="group" aria-label="Place" {...full}>
        <strong>Place</strong>
        {o.kind !== 'light' && o.kind !== 'camera' && <>
          <Slider label="Turn" value={round(((o.turn[2] + 180) % 360 + 360) % 360 - 180, 0.1)} min={-180} max={180} format={(v) => `${v}°`} onChange={(v) => editOne((x) => { x.turn[2] = v; }, 'turn')} />
          <Slider label="Size" value={round(sizeOf(o), 0.01)} min={0.05} max={20} step={0.01} origin={1} reset={1} scale="log" format={(v) => `${Math.round(v * 100) / 100}×`} onChange={(v) => editOne((x) => { x.scale = sized(x, v); }, 'size')} />
        </>}
        <details className="scene-numbers" open={numbers} onToggle={(e) => showNumbers(e.currentTarget.open)}>
          <summary>Exact numbers</summary>
          <Triple legend="Place" unit="m" value={o.at} onChange={(v) => editOne((x) => { x.at = v; })} />
          <Triple legend="Turn" unit="degrees" step={5} value={o.turn} onChange={(v) => editOne((x) => { x.turn = v; })} />
          {o.kind !== 'light' && o.kind !== 'camera' && <Triple legend="Scale" unit="×" value={o.scale} min={0.001} onChange={(v) => editOne((x) => { x.scale = v; })} />}
        </details>
      </div>}
      {!group && o.material && !!o.modifiers?.length && <Modifiers o={o} editOne={editOne} onApply={onApply} onTakeOut={onTakeOut} problem={problem} />}
      {animate && !o.falls && <div className="scene-group" role="group" aria-label="Animation" data-first>
        <strong>Animation <span className="muted">{o.keys?.length ? `${o.keys.length} key${o.keys.length === 1 ? '' : 's'}, frames ${o.keys[0]!.frame} to ${o.keys.at(-1)!.frame}` : 'no keys'}</span></strong>
        {keyNow ? <>
          <Segmented<'smooth' | 'linear'> label="From this key" wide value={keyNow.ease ?? 'smooth'} onChange={(v) => editOne((x) => { const k = x.keys?.find((y) => y.frame === frame); if (k) { if (v === 'linear') k.ease = 'linear'; else delete k.ease; } })}
            choices={[{ value: 'smooth', label: 'Ease in and out' }, { value: 'linear', label: 'Straight' }]} />
          <Button kind="quiet" keys="Alt+I" onClick={onUnkey}>Delete key at frame {frame}</Button>
        </> : <>
          {o.keys?.length ? <p className="muted scene-empty-line">Moving it here keys frame {frame} by itself.</p> : null}
          <Button keys="I" onClick={onKey}>Key at frame {frame}</Button>
        </>}
      </div>}
      {light && o.material && <div className="scene-group scene-hour" role="group" aria-label="Light">
        <div className="scene-line"><strong>Light</strong>{light.hour !== null && <span className="muted">{hourWords(light.hour)}</span>}</div>
        <HourSlider {...light} />
      </div>}
      {light && <AllSettings all={all} onAll={showAll} />}
      <div className="scene-row" {...full}>
        <Button kind="quiet" onClick={onDelete}>Delete</Button>
      </div>
    </div>
  );
}

/** The words of a letters object, their font, and how tall, deep and round they are. */
export function LettersGroup({ o, letters, editOne }: { o: SceneObject; letters: Letters; editOne: (fn: (o: SceneObject) => void, drag?: string) => void }) {
  const change = (fn: (l: Letters) => void, drag?: string) => editOne((x) => { if (x.letters) fn(x.letters); }, drag);
  const [text, setText] = useState(letters.text);
  const seen = useRef(letters.text);
  // Undo, or Mobius changing the file, shows here too.
  useEffect(() => { if (letters.text !== seen.current) { seen.current = letters.text; setText(letters.text); } }, [letters.text]);
  const problem = letterProblem(letters);
  const cm = (v: number) => (v < 1 ? `${Math.round(v * 1000) / 10} cm` : `${Math.round(v * 100) / 100} m`);
  return (
    <div className="scene-group" role="group" aria-label="Letters">
      <strong>Letters</strong>
      <textarea className="scene-letters" aria-label={`What ${o.name} says`} rows={Math.min(4, text.split('\n').length)} maxLength={MAX_LETTERS} value={text}
        onChange={(e) => { const said = e.target.value; setText(said); if (said.trim()) { seen.current = said; change((l) => { l.text = said; }, 'words'); } }} />
      <Select label="Font" value={letters.style} choices={LETTER_STYLES} onChange={(v) => change((l) => { l.style = v as LetterStyle; })} />
      <Slider label="Height" value={letters.height} min={0.02} max={20} step={0.01} scale="log" reset={1} format={cm} onChange={(v) => change((l) => { l.height = v; }, 'letter height')} />
      <Slider label="Depth" value={letters.depth} min={0.002} max={5} step={0.001} scale="log" reset={0.25} format={cm} onChange={(v) => change((l) => { l.depth = v; }, 'letter depth')} />
      <Slider label="Rounded edges" value={letters.round ?? 0} min={0} max={0.1} step={0.001} reset={0.02} format={(v) => (v ? cm(v) : 'Off')} onChange={(v) => change((l) => { if (v) l.round = v; else delete l.round; }, 'letter edges')} />
      {problem && <p className="scene-problem-line" role="alert">{problem}</p>}
    </div>
  );
}

/** The object's modifiers, top first, as Blender's modifier tab: each can be switched off, moved up, applied or taken away. */
/** How long a shape is, its modifiers left out, in metres. */
export const sidesOf = (o: SceneObject): Vec3 => { const g = shapeOf({ ...o, modifiers: undefined }), s: Vec3 = [0, 0, 0]; if (g) for (let k = 0; k < 3; k++) { let lo = Infinity, hi = -Infinity; for (let i = k; i < g.positions.length; i += 3) { lo = Math.min(lo, g.positions[i]!); hi = Math.max(hi, g.positions[i]!); } s[k] = hi > lo ? (hi - lo) * Math.abs(o.scale[k]!) : 0; } return s; };
export const reachOf = (o: SceneObject) => Math.max(...sidesOf(o)) || 1;
/** One more modifier on it. What is bent is shaded smooth, but for its sharp edges. */
export function withModifier(o: SceneObject, type: Exclude<ModifierType, 'combine'>) {
  o.modifiers = [...(o.modifiers ?? []), newModifier(type, sidesOf(o))];
  if (IN_METRES.has(type)) o.smooth = true;
}
export function Modifiers({ o, editOne, onApply, onTakeOut, problem }: { onTakeOut: (mod: number, part: number) => void; problem: string | null; o: SceneObject; editOne: (fn: (o: SceneObject) => void, drag?: string) => void; onApply: (i: number) => void }) {
  const mods = o.modifiers ?? [];
  const change = (i: number, fn: (m: Modifier) => void, drag?: string) => editOne((x) => { const m = x.modifiers?.[i]; if (m) fn(m); }, drag && `${drag} ${i}`);
  const reach = reachOf(o);
  const drop = (i: number) => editOne((x) => { x.modifiers = (x.modifiers ?? []).filter((_, k) => k !== i); if (!x.modifiers.length) delete x.modifiers; });
  const up = (i: number) => editOne((x) => { const l = x.modifiers ?? []; if (i > 0) [l[i - 1], l[i]] = [l[i]!, l[i - 1]!]; });
  const add = (type: Exclude<ModifierType, 'combine'>) => editOne((x) => withModifier(x, type));
  return (
    <div className="scene-group" role="group" aria-label="Modifiers">
      <div className="scene-group-head">
        <strong>Modifiers</strong>
        {mods.length < MAX_MODIFIERS && <Menu label="Add modifier" entries={modifierEntries(MODIFIER_NAMES, false, add)}
          trigger={<Button kind="quiet" title="Add a modifier">Add ▾</Button>} />}
      </div>
      {mods.map((m, i) => (
        <div key={i} className="scene-mod" role="group" aria-label={`${MODIFIER_NAMES[m.type]} modifier`} data-off={m.on === false || undefined}>
          <div className="scene-mod-head">
            <strong>{MODIFIER_NAMES[m.type]}</strong>
            <span className="scene-mod-actions">
              <button type="button" className="scene-eye" aria-label={`${m.on === false ? 'Use' : 'Stop using'} ${MODIFIER_NAMES[m.type]}`} aria-pressed={m.on === false} title={m.on === false ? 'Use it' : 'Leave it out for now'}
                onClick={() => change(i, (x) => { if (x.on === false) delete x.on; else x.on = false; })}>
                <Icon>{m.on === false ? <path d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5zM4 4l12 12" /> : <><path d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" /><circle cx="10" cy="10" r="2" /></>}</Icon>
              </button>
              {i > 0 && <button type="button" className="scene-eye" aria-label={`Move ${MODIFIER_NAMES[m.type]} up`} title="Move up: modifiers work top first" onClick={() => up(i)}><Icon><path d="M10 15V5M5 10l5-5 5 5" /></Icon></button>}
              <button type="button" className="scene-eye" aria-label={`Remove ${MODIFIER_NAMES[m.type]}`} title="Take it away" onClick={() => drop(i)}><Icon><path d="M5 5l10 10M15 5L5 15" /></Icon></button>
            </span>
          </div>
          {m.type === 'mirror' && <>
            <div className="scene-axes" role="group" aria-label="Mirror across">
              {AXES.map((a, k) => <button key={a} type="button" className="scene-axis" aria-pressed={m.axes[k]} aria-label={`Mirror across ${a}`} onClick={() => change(i, (x) => { if (x.type === 'mirror') x.axes[k] = !x.axes[k]; })}>{a}</button>)}
            </div>
            <Switch label="Join at the middle" checked={m.merge} onChange={(on) => change(i, (x) => { if (x.type === 'mirror') x.merge = on; })} />
          </>}
          {m.type === 'array' && <>
            <NumberField label="Count" value={m.count} min={1} max={100} step={1} onChange={(v) => change(i, (x) => { if (x.type === 'array') x.count = Math.round(v); })} />
            <Segmented<'row' | 'ring'> label="How they stand" wide value={m.ring ? 'ring' : 'row'} choices={[{ value: 'row', label: 'In a row' }, { value: 'ring', label: 'In a ring' }]}
              onChange={(v) => change(i, (x) => { if (x.type === 'array') { if (v === 'row') delete x.ring; else { x.ring = 3; if (x.count < 3) x.count = 6; } } })} />
            {m.ring ? <NumberField label="Radius (m)" value={m.ring} min={0.01} max={1000} step={0.1} onChange={(v) => change(i, (x) => { if (x.type === 'array') x.ring = v; })} />
              : <Triple legend="Offset" unit="× its size" value={m.offset} onChange={(v) => change(i, (x) => { if (x.type === 'array') x.offset = v; })} />}
          </>}
          {m.type === 'subdivide' && <NumberField label="Levels" value={m.levels} min={0} max={MAX_SUBDIVIDE} step={1} onChange={(v) => change(i, (x) => { if (x.type === 'subdivide') x.levels = Math.round(v); })} />}
          {m.type === 'solidify' && <NumberField label="Thickness (m)" value={m.thickness} min={-10} max={10} step={0.01} onChange={(v) => change(i, (x) => { if (x.type === 'solidify') x.thickness = v; })} />}
          {m.type === 'bevel' && <>
            <NumberField label="Width (m)" value={m.width} min={0} max={10} step={0.01} onChange={(v) => change(i, (x) => { if (x.type === 'bevel') x.width = v; })} />
            <NumberField label="Segments" value={m.segments} min={1} max={MAX_SEGMENTS} step={1} onChange={(v) => change(i, (x) => { if (x.type === 'bevel') x.segments = Math.round(v); })} />
            <NumberField label="Edges sharper than (°)" value={m.angle} min={0} max={180} step={5} onChange={(v) => change(i, (x) => { if (x.type === 'bevel') x.angle = v; })} />
          </>}
          <ReshapeLines m={m} reach={reach} set={(fn, drag) => change(i, fn, drag)} />
          {m.type === 'combine' && <>
            <Segmented<SolidOp> label="What it does" wide value={m.op} onChange={(op) => change(i, (x) => { if (x.type === 'combine') x.op = op; })}
              choices={[{ value: 'join', label: 'Join' }, { value: 'cut', label: 'Cut out' }, { value: 'overlap', label: 'Overlap' }]} />
            <ul className="scene-parts" aria-label={SOLID_NAMES[m.op]}>{m.with.map((p, k) => (
              <li key={k}><span>{p.name}</span><Button kind="quiet" title="Back in the scene as a shape of its own, to move or change it" onClick={() => onTakeOut(i, k)}>Take out</Button></li>
            ))}</ul>
            {problem && <p className="scene-problem-line" role="alert">{problem}</p>}
          </>}
          <Button kind="quiet" title={i === 0 ? 'Make it part of the mesh' : 'Make this and the ones above it part of the mesh'} onClick={() => onApply(i)}>Apply</Button>
        </div>
      ))}
    </div>
  );
}

export function EditInspector({ o, topo, world, picked, mode, onMiddle, onExtrude, onInset, onLoopCut, onBevel, onMerge, onDelete, onLeave }: {
  o: SceneObject; topo: Topology; world: Vec3[]; picked: number[]; mode: EditMode; onMiddle: (to: Vec3) => void; onExtrude: () => void; onInset: () => void; onLoopCut: () => void; onBevel: () => void; onMerge: () => void; onDelete: () => void; onLeave: () => void;
}) {
  const set = new Set(picked);
  const faces = chosenFaces(topo, set).length, edges = chosenEdges(topo, set).length;
  const mid = picked.length ? middleOf(picked.map((i) => world[i]).filter((p): p is Vec3 => !!p)) : null;
  return (
    <div className="scene-inspector" aria-label={`Editing ${o.name}`}>
      <strong>Editing {o.name}</strong>
      <dl className="scene-facts">
        <div><dt>Corners</dt><dd>{world.length}</dd></div>
        <div><dt>Edges</dt><dd>{topo.edges.length}</dd></div>
        <div><dt>Faces</dt><dd>{topo.faceCorners.length}</dd></div>
      </dl>
      <p className="muted">{picked.length ? `Chosen: ${picked.length} corner${picked.length === 1 ? '' : 's'}, ${edges} edge${edges === 1 ? '' : 's'}, ${faces} face${faces === 1 ? '' : 's'}.` : `Click a ${mode === 'corner' ? 'corner' : mode === 'edge' ? 'edge' : 'face'} to choose it; Shift+click for more; A for all.`}</p>
      {mid && <Triple legend="Middle of chosen" unit="m" value={mid.map((v) => Math.round(v * 1e4) / 1e4) as Vec3} onChange={onMiddle} />}
      <div className="scene-row">
        <Button kind="quiet" disabled={!picked.length} onClick={onDelete}>Delete</Button>
      </div>
      <Button kind="quiet" onClick={onLeave}>Back to objects (Tab)</Button>
    </div>
  );
}

export function SculptInspector({ o, brush, size, strength, both, onBoth, adding, onAdding, onMask, onBrush, onSize, onStrength, onSmooth, onFiner, onLeave }: {
  o: SceneObject; brush: Brush; size: number; strength: number; onBrush: (b: Brush) => void; onSize: (px: number) => void; onStrength: (s: number) => void; onSmooth: (on: boolean) => void; onFiner: () => void; onLeave: () => void;
  both: boolean; onBoth: (on: boolean) => void; adding: boolean; onAdding: (on: boolean) => void; onMask: (way: 'other' | 'none') => void;
}) {
  const corners = (o.mesh?.positions.length ?? 0) / 3;
  const about = BRUSHES.find((b) => b.id === brush)!;
  return (
    <div className="scene-inspector" aria-label={`Sculpting ${o.name}`}>
      <strong>Sculpting {o.name}</strong>
      <div className="scene-brushes" role="group" aria-label="Brushes">
        {BRUSHES.map((b) => <Button key={b.id} kind="secondary" aria-pressed={b.id === brush} title={`${b.about} (${b.key})`} onClick={() => onBrush(b.id)}>{b.label}</Button>)}
      </div>
      <p className="muted">{about.about}. Shift smooths with any brush.</p>
      <div className="scene-row">
        <NumberField label="Brush radius in pixels" short="Radius px" value={size} min={5} max={400} step={5} onChange={(v) => onSize(Math.round(v))} />
        <NumberField label="Brush strength" short="Strength" value={strength} min={0.05} max={1} step={0.05} onChange={onStrength} />
      </div>
      <Switch label="Both sides at once" checked={both} onChange={onBoth} />
      <Switch label="Add detail where you work" checked={adding} onChange={onAdding} />
      <Switch label="Shade smooth" checked={!!o.smooth} onChange={onSmooth} />
      {(brush === 'mask' || o.mesh?.masked) && <div className="scene-row">
        <Button title="What is masked may move, and the rest may not" onClick={() => onMask('other')}>Swap mask</Button>
        <Button disabled={!o.mesh?.masked} onClick={() => onMask('none')}>Clear mask</Button>
      </div>}
      <dl className="scene-facts">
        <div><dt>Corners</dt><dd>{corners.toLocaleString('en')}</dd></div>
        <div><dt>Triangles</dt><dd>{((o.mesh?.indices.length ?? 0) / 3).toLocaleString('en')}</dd></div>
      </dl>
      <Button disabled={corners * 4 > MAX_SCULPT_CORNERS} onClick={onFiner}>More detail</Button>
      <Button kind="quiet" onClick={onLeave}>Back to objects (Tab)</Button>
    </div>
  );
}

export function WorldInspector({ doc, light, onWorld }: { doc: SceneDoc; light: Light; onWorld: (w: SceneDoc['world']) => void }) {
  return (
    <div className="scene-inspector" aria-label="This scene">
      <strong className="scene-name">This scene</strong>
      <div className="scene-group" role="group" aria-label="World">
        <strong>Light all round</strong>
        <div className="scene-row">
          <label className="scene-field scene-colour"><span>Color</span><input type="color" aria-label="World color" value={doc.world.colour} onChange={(e) => onWorld({ ...doc.world, colour: e.target.value })} /></label>
          <NumberField label="Strength" value={doc.world.strength} min={0} max={2} step={0.1} onChange={(v) => onWorld({ ...doc.world, strength: v })} />
        </div>
        <Segmented<SkyKind> label="What is all round" wide value={doc.world.sky ?? 'plain'} onChange={(sky) => { const { sky: _, ...w } = doc.world; onWorld(sky === 'plain' ? w : { ...w, sky }); }}
          choices={[{ value: 'plain', label: 'Plain' }, { value: 'studio', label: 'Studio' }, { value: 'day', label: 'Sky' }]} />
        <p className="muted scene-empty-line">{{ plain: 'The same color from every side.', studio: 'Soft boxes all round, shown in what shines, before the color. In the Rendered look.', day: 'A blue day, or a red evening when the scene’s sun is low. In the Rendered look.' }[doc.world.sky ?? 'plain']}</p>
      </div>
      <LightAndWeather {...light} />
    </div>
  );
}
