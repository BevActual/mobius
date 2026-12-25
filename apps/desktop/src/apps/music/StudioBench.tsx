import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { addPart, connect, disconnect, removePart, renamePart, setControl, setSetting, type Edited } from './device-edit';
import { kindsFor, PART_KINDS, type Device, type PartKindName, type PartSetting } from './device-format';
import type { TrackColour } from './song-format';
import { PART_NAMES, benchBoxHeight, benchPatch, unusedStep } from './studio-bench';
import type { AutoChoice } from './studio-auto';
import { deviceSettingText } from './studio-view';
import { Button, Knob, Menu, PatchCanvas, Port, Select, Switch, TextField, layoutFlow, type PatchBox, type PatchLevels, type PatchSelection } from '../../ui';

/** The kinds of part a device can have added (its one input and output are already there). */
const addable = (device: Device) => kindsFor(device).filter((k) => k !== 'input' && k !== 'output');
const words = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pct = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}%`;
const MISSING = '__missing';
/** A map moved to another setting, keeping its amount as the same share of the new setting's range. */
function retarget(device: Device, part: string, next: AutoChoice, span: number): Edited {
  const p = device.parts.find((x) => x.id === part);
  const share = p ? Number(p.amount) / span : 0.25;
  const moved = setSetting(device, part, 'target', next.name);
  return 'error' in moved ? moved : setSetting(moved.device, part, 'amount', Math.round(share * (next.hi - next.lo) * 1e4) / 1e4);
}

/** How often the cables' levels are read while the song plays: about 30 times a second. */
const LEVEL_EVERY_MS = 33;

/**
 * The Workbench: one of the track's devices opened up, its parts as boxes and its cables between them, each cable
 * showing how loud the sound on it is while the song plays. A device of the song's own can be edited: add parts, wire
 * them (drag from an out to an in or a setting's port), take parts and cables out (Delete), and change the chosen
 * part's settings below, choosing which show as knobs on the track. Each change is heard at once and is one Undo step;
 * a change the device format refuses is not made, and says why. A built-in effect is edited as a copy.
 */
export function StudioWorkbench({ device, color, on, builtIn, levelOf, onClose, onChange, onCopy, onSave, targets }: {
  device: Device;
  color: TrackColour;
  /** The device is switched on; when off, nothing flows through it. */
  on: boolean;
  /** One of Music's four effects, shown as the device it is made of. */
  builtIn: boolean;
  /** How loud a part's output is now, in dB, or null when nothing is playing through it. */
  levelOf: (part: string) => number | null;
  onClose: () => void;
  /** The device changed in the Workbench; left out, it can only be looked at. */
  onChange?: (device: Device) => void;
  /** A built-in effect swapped for an editable device that sounds the same. */
  onCopy?: () => void;
  /** The track's settings a control device's maps can move. */
  targets?: readonly AutoChoice[];
  /** Keeps a copy in the library (Devices), so it can go on any track; says how that went. */
  onSave?: (device: Device) => Promise<string>;
}) {
  const editable = !builtIn && !!onChange;
  const [selected, setSelected] = useState<PatchSelection>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const apply = (r: Edited) => {
    if ('error' in r) { setProblem(r.error); return false; }
    setProblem(null);
    onChange?.(r.device);
    return true;
  };
  // Built-in effects are made into a device on each render, so the picture is kept until the device itself changes.
  const shape = JSON.stringify(device);
  const patch = useMemo(() => benchPatch(device), [shape]); // eslint-disable-line react-hooks/exhaustive-deps
  const boxes = useMemo<PatchBox[]>(() => {
    const at = layoutFlow(patch.boxes, patch.cables, { column: 240, gap: 24, height: (b) => benchBoxHeight(patch.boxes.find((x) => x.id === b.id)!) });
    return patch.boxes.map((b) => ({
      id: b.id, title: b.title, color, inputs: b.inputs, outputs: b.outputs, ...at[b.id]!,
      children: b.settings.length > 0 || b.kindName ? (
        <div className="studio-bench-box">
          {b.kindName && <span className="studio-bench-kind">{b.kindName}</span>}
          {b.settings.map((s) => (
            <span key={s.key} className="studio-bench-setting">
              {s.moves ? <Port id={s.key} label={s.name} kind="control" /> : <span className="studio-bench-dot" aria-hidden="true" />}
              <span className="studio-bench-name">{s.name}</span>
              <span className="studio-bench-value">{s.text}</span>
            </span>
          ))}
        </div>
      ) : undefined,
    }));
  }, [patch, color]);

  // The cables' levels, read from the playing song and handed to the canvas without a re-render.
  const levels = useRef<PatchLevels>(null);
  const read = useRef(levelOf);
  read.current = levelOf;
  useEffect(() => {
    let frame = 0;
    let last = 0;
    let live = false;
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      if (now - last < LEVEL_EVERY_MS) return;
      last = now;
      let heard = false;
      for (const c of patch.cables) {
        const db = read.current(patch.source[c.id]!);
        if (db === null) continue;
        heard = true;
        levels.current?.set(c.id, db);
      }
      if (live && !heard) levels.current?.reset();
      live = heard;
    };
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); levels.current?.reset(); };
  }, [patch]);

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); onClose(); }
  };
  const cableIndex = (id: string) => Number(id.replace(/^c/, ''));
  const part = selected?.kind === 'box' ? device.parts.find((p) => p.id === selected.id) ?? null : null;
  const own = part && (part.kind === 'input' || part.kind === 'output');
  const settings = part ? (Object.entries(PART_KINDS[part.kind].settings) as [string, PartSetting][]).filter(([key]) => !unusedStep(part, key)) : [];
  const mapTarget = part?.kind === 'map' ? targets?.find((c) => c.name === part.target) : undefined;
  const mapSpan = mapTarget ? mapTarget.hi - mapTarget.lo : 1;
  return (
    <div className="studio-bench" role="region" aria-label={`Workbench: ${device.name}`} onKeyDown={keys}>
      <div className="studio-bench-head">
        <Button kind="quiet" onClick={onClose} keys="Esc">Back to devices</Button>
        <h3 className="studio-bench-title">{device.name}</h3>
        {builtIn && <span className="studio-bench-tag">Built in</span>}
        {!on && <span className="studio-bench-tag">Off</span>}
        {device.about && <p className="studio-bench-about">{device.about}</p>}
        <span className="studio-bench-gap" />
        {saved && <span className="studio-bench-saved" role="status">{saved}</span>}
        {builtIn && onCopy && <Button kind="quiet" title="Swap it for a device of this song's own, which sounds the same and can be changed" onClick={onCopy}>Edit a copy</Button>}
        {!builtIn && onSave && <Button kind="quiet" title="Keep a copy in the Browser's Devices, to put on any track" onClick={() => { setSaved(null); void onSave(device).then(setSaved); }}>Save to library</Button>}
        {editable && (
          <Menu label="Add part" trigger={<Button kind="quiet">Add part</Button>}
            entries={addable(device).map((k) => ({
              label: PART_NAMES[k], detail: PART_KINDS[k].about,
              run: () => { const r = addPart(device, k as PartKindName); if (apply(r) && r.id) setSelected({ kind: 'box', id: r.id }); },
            }))} />
        )}
      </div>
      {problem && <p className="studio-bench-problem" role="alert">{problem}</p>}
      <div className="studio-bench-body">
        <PatchCanvas className="studio-bench-canvas" label={`${device.name} parts and cables`} boxes={boxes} cables={patch.cables} levels={levels}
          readOnly={!editable} selected={selected} onSelect={setSelected}
          onConnect={(from, to) => { apply(connect(device, from.box, 'param' in to ? { part: to.box, param: to.param } : { part: to.box, port: to.port })); }}
          onDisconnect={(id) => { if (apply(disconnect(device, cableIndex(id)))) setSelected(null); }}
          onRemove={(id) => { if (apply(removePart(device, id))) setSelected(null); }} />
        {editable && part && (
          <div className="studio-bench-inspector" role="group" aria-label={`${part.id} settings`}>
            <div className="studio-bench-inspector-head">
            {own ? <span className="studio-bench-part-name">{PART_NAMES[part.kind]}</span> : (
              <TextField label="Name" hideLabel key={part.id} defaultValue={part.id} maxLength={24}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = part.id; e.currentTarget.blur(); } }}
                onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v === part.id) return; const r = renamePart(device, part.id, v); if (apply(r) && 'device' in r) setSelected({ kind: 'box', id: r.device.parts[device.parts.indexOf(part)]!.id }); else e.currentTarget.value = part.id; }} />
            )}
            {!own && <span className="studio-bench-part-about">{PART_NAMES[part.kind]}: {PART_KINDS[part.kind].about}</span>}
            </div>
            <div className="studio-bench-inspector-controls">
            {settings.map(([key, st]) => 'choices' in st && st.anyTarget ? (
              // A map moves one of the track's settings, chosen by name.
              <Select key={key} label="Moves" value={mapTarget ? String(part[key]) : MISSING} choices={[...(targets ?? []).map((c) => ({ value: c.name, label: c.label })), ...(mapTarget ? [] : [{ value: MISSING, label: 'A setting no longer on the track' }])]}
                onChange={(v) => { const next = targets?.find((c) => c.name === v); if (next) apply(retarget(device, part.id, next, mapSpan)); }} />
            ) : part.kind === 'map' && key === 'amount' ? (
              // By how much, as a share of the setting's range (stored in its own units, as a modulator's is).
              <span key={key} className="studio-bench-knob">
                <Knob label="Amount" value={Math.max(-1, Math.min(1, Number(part.amount) / mapSpan))} min={-1} max={1} step={0.01} origin={0} reset={0.25} format={pct}
                  onChange={(v) => apply(setSetting(device, part.id, 'amount', Math.round(v * mapSpan * 1e4) / 1e4))} />
              </span>
            ) : 'choices' in st ? (
              <Select key={key} inline label={words(key)} value={String(part[key] ?? st.start)} choices={st.choices.map((c) => ({ value: c, label: words(c) }))} onChange={(v) => apply(setSetting(device, part.id, key, v))} />
            ) : (
              <span key={key} className="studio-bench-knob">
                <Knob label={words(key)} value={Number(part[key] ?? st.start)} min={st.lo} max={st.hi} step={st.step ?? (st.hi - st.lo) / 1000} reset={st.start}
                  scale={st.unit === 'Hz' ? 'log' : 'linear'} format={(v) => deviceSettingText(st, v)} onChange={(v) => apply(setSetting(device, part.id, key, v))} />
                <span className="studio-bench-show" title="Show on the track"><Switch label={`Show ${words(key)} on the track`} hideLabel checked={device.controls.some((c) => c.part === part.id && c.param === key)}
                  onChange={(shown) => apply(setControl(device, part.id, key, shown))} /></span>
              </span>
            ))}
            {!own && <Button kind="quiet" danger title="Take this part out, with its cables" keys="Delete" onClick={() => { if (apply(removePart(device, part.id))) setSelected(null); }}>Remove</Button>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
