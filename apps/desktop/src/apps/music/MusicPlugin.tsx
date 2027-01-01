import { useEffect, useRef, useState } from 'react';
import type { PluginWindowNote } from '@mobius/shared';
import { allEffects, type Effect, type PluginEffect, type PluginInstrument, type PluginParam, type PluginRef, type Song, type Track } from './song-format';
import { Button, DeviceFrame, type DeviceEdit, IconButton, Knob, ParamGrid } from '../../ui';
import { apartId } from '../../common/basics/apart-id';

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;

/**
 * Plug-in effects in a chain, and plug-in instruments on tracks (docs/design/plugins.md, step 2). Each runs in a
 * program of its own: started here when the song has it, ended when the song no longer does. Its device shows the
 * plug-in's parameters as knobs, and says when the plug-in stopped working or isn't installed on this computer.
 */

/** The most knobs a plug-in device shows; the rest are still reached through automation and the MIDI map. */
export const SHOWN_PARAMS = 32;

type Status = 'absent' | 'running' | 'late' | 'stopped' | 'missing' | 'failed';

/** Every plug-in effect in the song: tracks', returns' and Main's, and inside stacks. */
export function pluginEffects(song: Song): PluginEffect[] {
  const lists: (readonly Effect[] | undefined)[] = [...song.tracks.map((t) => t.fx), ...(song.returns ?? []).map((r) => r.fx), ...(song.groups ?? []).map((g) => g.fx), song.main?.fx];
  return lists.flatMap((fx) => allEffects(fx ?? [])).filter((e): e is PluginEffect => e.kind === 'plugin');
}

/** The engine's name for track `track`'s plug-in instrument (a plug-in effect's is its effect id). */
export const instrumentKey = (track: string) => `${track}:instrument`;

/** Every plug-in the song runs, effects and instruments, by the name the engine knows it by. */
function running(song: Song): { id: string; plugin: PluginRef; info: PluginParam[] }[] {
  const instruments = song.tracks.flatMap((t) => (t.kind === 'plugin' && t.plugin ? [{ id: instrumentKey(t.id), plugin: t.plugin.plugin, info: t.plugin.info }] : []));
  return [...pluginEffects(song).map((e) => ({ id: e.id, plugin: e.plugin, info: e.info })), ...instruments];
}

/** What the plug-in said about its parameters, as the song keeps it. */
export function infoOf(params: readonly { id: number; name: string; min: number; max: number; default: number; stepped: boolean }[]): PluginParam[] {
  return params.filter((p) => Number.isFinite(p.min) && Number.isFinite(p.max) && p.max >= p.min)
    .map((p) => ({ id: p.id, name: p.name.slice(0, 80) || `Parameter ${p.id}`, min: p.min, max: p.max, start: Math.min(p.max, Math.max(p.min, Number.isFinite(p.default) ? p.default : p.min)), ...(p.stepped ? { stepped: true as const } : {}) }));
}

/**
 * Where plug-in `fx` (an effect id or [`instrumentKey`]) keeps its parameters and state in `song`: its effect, or its
 * track's instrument. Null when the song no longer has it.
 */
export function pluginHome(song: Song, fx: string): { plugin: PluginRef; params: Record<string, number>; info: PluginParam[] } | null {
  const effect = pluginEffects(song).find((e) => e.id === fx);
  if (effect) return effect;
  return song.tracks.find((t) => t.plugin && instrumentKey(t.id) === fx)?.plugin ?? null;
}

/** A parameter turned in plug-in `fx`'s own window, kept in `song` within its range. Says whether it was kept. */
export function applyWindowParam(song: Song, fx: string, id: number, value: number): boolean {
  const home = pluginHome(song, fx);
  const p = home?.info.find((i) => i.id === id);
  if (!home || !p || !Number.isFinite(value)) return false;
  const v = Math.min(p.max, Math.max(p.min, value));
  home.params[String(id)] = p.stepped ? Math.round(v) : v;
  return true;
}

const failures = new Map<string, string>();
/** Plug-ins whose own window is open. */
const windows = new Set<string>();
const windowListeners = new Set<() => void>();
const windowsChanged = () => windowListeners.forEach((f) => f());
/** Effects whose program has been started from this window (by adding them, or by the song having them). */
const started = new Set<string>();
const listeners = new Set<() => void>();
const told = () => listeners.forEach((f) => f());

/**
 * Starts each plug-in's program once, and ends the ones the song has dropped. `onStarted` gets what the plug-in said
 * about its parameters, by effect id or [`instrumentKey`], so the song keeps their names (the first time, and when the
 * plug-in changed them).
 */
export function usePlugins(song: Song | null, onStarted: (fx: string, info: PluginParam[]) => void, onEdit: (fn: (s: Song) => void, tag: string) => void): void {
  const report = useRef(onStarted);
  report.current = onStarted;
  const edit = useRef(onEdit);
  edit.current = onEdit;
  // What is done in a plug-in's own window comes back to the song: a parameter turned there moves its knob (one
  // undo step for one turn), and a change to its state, or the window closing, keeps its state again.
  useEffect(() => window.mobius?.music?.onPlugin?.((note: PluginWindowNote) => {
    if (!started.has(note.fx)) return;
    if (note.event === 'param') {
      edit.current((s) => { applyWindowParam(s, note.fx, note.id, note.value); }, `plugin:window:${note.fx}:${note.id}`);
      return;
    }
    if (note.event === 'closed') { windows.delete(note.fx); windowsChanged(); }
    void window.mobius?.music?.pluginSave?.(note.fx).then((res) => {
      if (res?.ok && res.state) edit.current((s) => { const home = pluginHome(s, note.fx); if (home) home.plugin.state = res.state; }, `plugin:state:${note.fx}`);
    });
  }), []);
  useEffect(() => {
    const music = window.mobius?.music;
    if (!song || !music?.pluginStart) return;
    const now = running(song);
    const ids = new Set(now.map((e) => e.id));
    for (const id of [...started]) {
      if (!ids.has(id)) { started.delete(id); failures.delete(id); windows.delete(id); void music.pluginStop?.(id); }
    }
    for (const e of now) {
      if (started.has(e.id)) continue;
      started.add(e.id);
      void startPlugin(e.id, e.plugin).then((res) => { if (res && JSON.stringify(res.info) !== JSON.stringify(e.info)) report.current(e.id, res.info); });
    }
  }, [song]);
  // The song closed: its plug-ins end.
  useEffect(() => () => { for (const id of started) void window.mobius?.music?.pluginStop?.(id); started.clear(); failures.clear(); windows.clear(); windowsChanged(); }, []);
}

/** An id for a new plug-in effect, apart from every other plug-in effect in the song (the engine finds a running
 *  plug-in by its effect's id alone). */
export function freshPluginId(song: Song): string {
  const taken = new Set(pluginEffects(song).map((e) => e.id));
  return apartId('plug', 1, { has: (id) => taken.has(id) || started.has(id) });
}

/** What a plug-in dragged from the Browser's Plug-ins place carries: the FoundPlugin, as JSON. */
export const PLUGIN_DRAG = 'application/x-mobius-plugin';
/** The plug-in a drag carries, or null. */
export function draggedPlugin(text: string): FoundPlugin | null {
  try {
    const p = JSON.parse(text) as Partial<FoundPlugin>;
    return typeof p.file === 'string' && typeof p.id === 'string' && typeof p.name === 'string' ? { file: p.file, id: p.id, name: p.name, vendor: typeof p.vendor === 'string' ? p.vendor : '', features: Array.isArray(p.features) ? p.features.filter((f): f is string => typeof f === 'string') : [] } : null;
  } catch { return null; }
}

/** One plug-in found on this computer. */
export interface FoundPlugin { file: string; id: string; name: string; vendor: string; features: string[] }

/** The plug-ins on this computer, effects and instruments apart, read once a window has Music open (and again with
 *  `rescan`). */
export function usePluginList(): { all: FoundPlugin[]; found: FoundPlugin[]; instruments: FoundPlugin[]; message: string | null; rescan: () => void } {
  const [all, setAll] = useState<FoundPlugin[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const read = (fresh: boolean) => {
    const music = window.mobius?.music;
    if (!music?.plugins) return;
    void music.plugins(fresh).then((res) => {
      if (res.ok) { setAll(res.plugins); setMessage(null); } else setMessage(res.message);
    });
  };
  useEffect(() => read(false), []);
  const byMaker = (a: FoundPlugin, b: FoundPlugin) => a.vendor.localeCompare(b.vendor) || a.name.localeCompare(b.name);
  return { all, found: all.filter((p) => !isInstrument(p)).sort(byMaker), instruments: all.filter(isInstrument).sort(byMaker), message, rescan: () => read(true) };
}

/** Whether a found plug-in plays notes (the "instrument" feature word; a VST3 "Instrument" subcategory becomes it too). */
export const isInstrument = (p: FoundPlugin) => p.features.includes('instrument');
/** Whether a found plug-in is a VST3 one (the host adds "vst3" to its feature words). */
export const isVst3 = (p: FoundPlugin) => p.features.includes('vst3');

/** Starts `found` as `key` and reads its parameters and state, for the song to keep; or why not. */
async function startNew(key: string, found: FoundPlugin): Promise<PluginInstrument | string> {
  const music = window.mobius?.music;
  if (!music?.pluginStart) return 'Plug-ins need Mobius’s own window.';
  const res = await music.pluginStart(key, found.file, found.id);
  if (!res.ok) return res.message;
  started.add(key);
  failures.delete(key);
  told();
  const saved = await music.pluginSave?.(key);
  const params = Object.fromEntries(res.params.map((p) => [String(p.id), p.value]));
  return { plugin: { file: found.file, id: found.id, name: (res.name || found.name).slice(0, 80), vendor: found.vendor.slice(0, 80), ...(saved?.ok && saved.state ? { state: saved.state } : {}) }, params, info: infoOf(res.params) };
}

/** Track `track`'s new plug-in instrument `found`, its program started; or why not. */
export function newPluginInstrument(track: string, found: FoundPlugin): Promise<PluginInstrument | string> {
  return startNew(instrumentKey(track), found);
}

/** Puts `instrument` on `t` in place of its own: its notes now play the plug-in. */
export function putPluginInstrument(t: Track, instrument: PluginInstrument): void {
  t.kind = 'plugin';
  t.plugin = instrument;
  delete t.stack; delete t.sound; delete t.kit; delete t.pads; delete t.string; delete t.mallet; delete t.breath; delete t.electric; delete t.wavetable; delete t.fm; delete t.analog; delete t.recorded; delete t.device; delete t.sampler;
}

/** Takes a plug-in instrument off `t`: it plays its own instrument again. */
export function dropPluginInstrument(t: Track): void {
  if (t.kind === 'plugin') delete t.kind;
  delete t.plugin;
}

/** A new plug-in effect `fx` for `found`, its program started and its parameters and state read; or why not. */
export async function newPluginEffect(fx: string, found: FoundPlugin): Promise<PluginEffect | string> {
  const made = await startNew(fx, found);
  return typeof made === 'string' ? made : { id: fx, kind: 'plugin', on: true, ...made };
}

/** Starts (or restarts) one plug-in as `id`; what it said, or null when it couldn't start. */
async function startPlugin(id: string, plugin: PluginRef): Promise<{ info: PluginParam[] } | null> {
  const music = window.mobius?.music;
  if (!music?.pluginStart) return null;
  const res = await music.pluginStart(id, plugin.file, plugin.id, plugin.state);
  if (!res.ok) {
    failures.set(id, res.missing ? 'missing' : res.message);
    told();
    return null;
  }
  failures.delete(id);
  told();
  return { info: infoOf(res.params) };
}

/** Whether plug-in `id`'s own window is open, and a way to open or close it (or why it couldn't). */
function usePluginWindow(id: string, title: string): { open: boolean; problem: string | null; toggle: () => void } {
  const [open, setOpen] = useState(() => windows.has(id));
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const seen = () => setOpen(windows.has(id));
    seen();
    windowListeners.add(seen);
    return () => { windowListeners.delete(seen); };
  }, [id]);
  const toggle = () => {
    const want = !windows.has(id);
    setProblem(null);
    void window.mobius?.music?.pluginWindow?.(id, want, title).then((res) => {
      if (!res) return;
      if (!res.ok) { setProblem(res.message); return; }
      if (want) windows.add(id); else windows.delete(id);
      windowsChanged();
    });
  };
  return { open, problem, toggle };
}

/** How effect `id`'s plug-in is doing, asked again every second while shown. */
function usePluginStatus(id: string): Status {
  const [status, setStatus] = useState<Status>('absent');
  useEffect(() => {
    let live = true;
    const ask = async () => {
      const failed = failures.get(id);
      if (failed) { if (live) setStatus(failed === 'missing' ? 'missing' : 'failed'); return; }
      const res = await window.mobius?.music?.pluginStatus?.([id]);
      if (live && res?.ok) setStatus(res.status[id] ?? 'absent');
    };
    void ask();
    listeners.add(ask);
    const timer = window.setInterval(() => void ask(), 1000);
    return () => { live = false; listeners.delete(ask); window.clearInterval(timer); };
  }, [id]);
  return status;
}

const NOTES: Partial<Record<Status, string>> = {
  absent: 'Starting…',
  stopped: 'Stopped working.',
  missing: 'Not installed here. Its settings are kept.',
  failed: 'Couldn’t start.',
};

/** A number for a knob's readout: whole for stepped parameters, three figures otherwise. */
const shown = (p: PluginParam, v: number) => (p.stepped ? String(Math.round(v)) : Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(3));

export function PluginBlock({ effect, at, folded, onFold, onChange, onRemove, onEdit, proposed }: {
  effect: PluginEffect; at: number;
  folded: boolean; onFold: (folded: boolean) => void;
  onChange: (fn: (e: Effect) => void, tag?: string) => void;
  onRemove: () => void;
  onEdit?: (action: DeviceEdit) => void;
  proposed?: ReadonlySet<string>;
}) {
  const name = effect.plugin.name || effect.plugin.id;
  return (
    <DeviceFrame className="studio-fx studio-fx-plugin" title={name} index={at} onRemove={onRemove} onEdit={onEdit} on={effect.on} proposed={proposed?.has(`fx:${effect.id}`)}
      onToggle={(on) => onChange((e) => { e.on = on; })} collapsed={folded} onCollapse={onFold}
      actions={<span className="studio-dev-more"><IconButton label={`Remove ${name}`} icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={onRemove} /></span>}>
      <div className="studio-fx-body">
        <PluginBody id={effect.id} plugin={effect.plugin} params={effect.params} info={effect.info} proposed={proposed} aim={(p) => `fx:${effect.id}:p${p}`}
          onSet={(id, v) => onChange((e) => { if (e.kind === 'plugin') e.params[String(id)] = v; }, `fx:p${id}`)} />
      </div>
    </DeviceFrame>
  );
}

/**
 * What a plug-in device shows, an effect's or an instrument's (`id` is the engine's name for it): its maker, how it is
 * doing, and its first parameters as knobs. `aim` names a parameter as proposals mark it.
 */
export function PluginBody({ id, plugin, params, info, proposed, aim, onSet }: {
  id: string; plugin: PluginRef; params: Record<string, number>; info: readonly PluginParam[];

  proposed?: ReadonlySet<string>; aim: (param: number) => string;
  onSet: (param: number, value: number) => void;
}) {
  const status = usePluginStatus(id);
  const name = plugin.name || plugin.id;
  const reload = async () => {
    await window.mobius?.music?.pluginStop?.(id);
    failures.delete(id);
    await startPlugin(id, plugin);
  };
  const knobs = info.slice(0, SHOWN_PARAMS);
  const note = NOTES[status];
  const own = usePluginWindow(id, name);
  const live = status === 'running' || status === 'late';
  return (
    <>
      <div className="studio-plugin-head">
        {plugin.vendor && <p className="studio-plugin-vendor">{plugin.vendor}</p>}
        {(live || own.open) && window.mobius?.music?.pluginWindow && (
          <Button kind="quiet" aria-pressed={own.open} title={own.open ? `Close ${name}'s own window` : `Open ${name}'s own window`} onClick={own.toggle}>
            {own.open ? 'Close window' : 'Open window'}
          </Button>
        )}
      </div>
      {own.problem && <p className="studio-plugin-note" role="status">{own.problem}</p>}
      {note && (
        <div className="studio-plugin-note" role="status">
          <span>{note}</span>
          {(status === 'stopped' || status === 'failed') && <Button kind="quiet" onClick={() => void reload()}>Reload</Button>}
        </div>
      )}
      {knobs.length > 0 && <ParamGrid label={`${name} settings`} columns={4}>
        {knobs.map((p) => {
          const v = params[String(p.id)] ?? p.start;
          return <Knob key={p.id} label={p.name} value={Math.min(p.max, Math.max(p.min, v))} min={p.min} max={p.max} step={p.stepped ? 1 : (p.max - p.min) / 1000} reset={p.start}
            format={(x) => shown(p, x)} proposed={proposed?.has(aim(p.id))} onChange={(x) => onSet(p.id, p.stepped ? Math.round(x) : x)} />;
        })}
      </ParamGrid>}
      {info.length > SHOWN_PARAMS && <p className="studio-plugin-vendor">{info.length - SHOWN_PARAMS} more settings reach automation and the MIDI map.</p>}
    </>
  );
}
