import { useEffect, useRef, useState } from 'react';
import { allEffects, type Effect, type PluginEffect, type PluginParam, type Song } from './song-format';
import { Button, DeviceFrame, type DeviceEdit, IconButton, Knob, ParamGrid } from './ui';

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;

/**
 * Plug-in effects in a chain (docs/design/plugins.md, step 2). Each runs in a program of its own: started here when
 * the song has it, ended when the song no longer does. Its device shows the plug-in's parameters as knobs, and says
 * when the plug-in stopped working or isn't installed on this computer.
 */

/** The most knobs a plug-in device shows; the rest are still reached through automation and the MIDI map. */
export const SHOWN_PARAMS = 32;

type Status = 'absent' | 'running' | 'late' | 'stopped' | 'missing' | 'failed';

/** Every plug-in effect in the song: tracks', returns' and Main's, and inside stacks. */
export function pluginEffects(song: Song): PluginEffect[] {
  const lists: (readonly Effect[] | undefined)[] = [...song.tracks.map((t) => t.fx), ...(song.returns ?? []).map((r) => r.fx), ...(song.groups ?? []).map((g) => g.fx), song.main?.fx];
  return lists.flatMap((fx) => allEffects(fx ?? [])).filter((e): e is PluginEffect => e.kind === 'plugin');
}

/** What the plug-in said about its parameters, as the song keeps it. */
export function infoOf(params: readonly { id: number; name: string; min: number; max: number; default: number; stepped: boolean }[]): PluginParam[] {
  return params.filter((p) => Number.isFinite(p.min) && Number.isFinite(p.max) && p.max >= p.min)
    .map((p) => ({ id: p.id, name: p.name.slice(0, 80) || `Parameter ${p.id}`, min: p.min, max: p.max, start: Math.min(p.max, Math.max(p.min, Number.isFinite(p.default) ? p.default : p.min)), ...(p.stepped ? { stepped: true as const } : {}) }));
}

const failures = new Map<string, string>();
/** Effects whose program has been started from this window (by adding them, or by the song having them). */
const started = new Set<string>();
const listeners = new Set<() => void>();
const told = () => listeners.forEach((f) => f());

/**
 * Starts each plug-in effect's program once, and ends the ones the song has dropped. `onStarted` gets what the plug-in
 * said about its parameters, so the song keeps their names (the first time, and when the plug-in changed them).
 */
export function usePlugins(song: Song | null, onStarted: (fx: string, info: PluginParam[]) => void): void {
  const report = useRef(onStarted);
  report.current = onStarted;
  useEffect(() => {
    const music = window.mobius?.music;
    if (!song || !music?.pluginStart) return;
    const now = pluginEffects(song);
    const ids = new Set(now.map((e) => e.id));
    for (const id of [...started]) {
      if (!ids.has(id)) { started.delete(id); failures.delete(id); void music.pluginStop?.(id); }
    }
    for (const e of now) {
      if (started.has(e.id)) continue;
      started.add(e.id);
      void startPlugin(e).then((res) => { if (res && JSON.stringify(res.info) !== JSON.stringify(e.info)) report.current(e.id, res.info); });
    }
  }, [song]);
  // The song closed: its plug-ins end.
  useEffect(() => () => { for (const id of started) void window.mobius?.music?.pluginStop?.(id); started.clear(); failures.clear(); }, []);
}

/** An id for a new plug-in effect, apart from every other plug-in effect in the song (the engine finds a running
 *  plug-in by its effect's id alone). */
export function freshPluginId(song: Song): string {
  const taken = new Set(pluginEffects(song).map((e) => e.id));
  let n = 1;
  while (taken.has(`plug${n}`) || started.has(`plug${n}`)) n++;
  return `plug${n}`;
}

/** One plug-in found on this computer. */
export interface FoundPlugin { file: string; id: string; name: string; vendor: string; features: string[] }

/** The plug-ins on this computer, read once a window has Music open (and again with `rescan`). */
export function usePluginList(): { found: FoundPlugin[]; message: string | null; rescan: () => void } {
  const [found, setFound] = useState<FoundPlugin[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const read = (fresh: boolean) => {
    const music = window.mobius?.music;
    if (!music?.plugins) return;
    void music.plugins(fresh).then((res) => {
      if (res.ok) { setFound(res.plugins.filter((p) => !p.features.includes('instrument'))); setMessage(null); } else setMessage(res.message);
    });
  };
  useEffect(() => read(false), []);
  return { found, message, rescan: () => read(true) };
}

/** A new plug-in effect `fx` for `found`, its program started and its parameters and state read; or why not. */
export async function newPluginEffect(fx: string, found: FoundPlugin): Promise<PluginEffect | string> {
  const music = window.mobius?.music;
  if (!music?.pluginStart) return 'Plug-ins need Mobius’s own window.';
  const res = await music.pluginStart(fx, found.file, found.id);
  if (!res.ok) return res.message;
  started.add(fx);
  const saved = await music.pluginSave?.(fx);
  const params = Object.fromEntries(res.params.map((p) => [String(p.id), p.value]));
  return { id: fx, kind: 'plugin', on: true, plugin: { file: found.file, id: found.id, name: (res.name || found.name).slice(0, 80), vendor: found.vendor.slice(0, 80), ...(saved?.ok && saved.state ? { state: saved.state } : {}) }, params, info: infoOf(res.params) };
}

/** Starts (or restarts) one plug-in effect; what it said, or null when it couldn't start. */
async function startPlugin(e: PluginEffect): Promise<{ info: PluginParam[] } | null> {
  const music = window.mobius?.music;
  if (!music?.pluginStart) return null;
  const res = await music.pluginStart(e.id, e.plugin.file, e.plugin.id, e.plugin.state);
  if (!res.ok) {
    failures.set(e.id, res.missing ? 'missing' : res.message);
    told();
    return null;
  }
  failures.delete(e.id);
  told();
  return { info: infoOf(res.params) };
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
  const status = usePluginStatus(effect.id);
  const name = effect.plugin.name || effect.plugin.id;
  const set = (id: number, v: number) => onChange((e) => { if (e.kind === 'plugin') e.params[String(id)] = v; }, `fx:p${id}`);
  const reload = async () => {
    await window.mobius?.music?.pluginStop?.(effect.id);
    failures.delete(effect.id);
    await startPlugin(effect);
  };
  const knobs = effect.info.slice(0, SHOWN_PARAMS);
  const note = NOTES[status];
  return (
    <DeviceFrame className="studio-fx studio-fx-plugin" title={name} index={at} onRemove={onRemove} onEdit={onEdit} on={effect.on} proposed={proposed?.has(`fx:${effect.id}`)}
      onToggle={(on) => onChange((e) => { e.on = on; })} collapsed={folded} onCollapse={onFold}
      actions={<span className="studio-dev-more"><IconButton label={`Remove ${name}`} icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={onRemove} /></span>}>
      <div className="studio-fx-body">
        {effect.plugin.vendor && <p className="studio-plugin-vendor">{effect.plugin.vendor}</p>}
        {note && (
          <div className="studio-plugin-note" role="status">
            <span>{note}</span>
            {(status === 'stopped' || status === 'failed') && <Button kind="quiet" onClick={() => void reload()}>Reload</Button>}
          </div>
        )}
        {knobs.length > 0 && <ParamGrid label={`${name} settings`} columns={4}>
          {knobs.map((p) => {
            const v = effect.params[String(p.id)] ?? p.start;
            return <Knob key={p.id} label={p.name} value={Math.min(p.max, Math.max(p.min, v))} min={p.min} max={p.max} step={p.stepped ? 1 : (p.max - p.min) / 1000} reset={p.start}
              format={(x) => shown(p, x)} proposed={proposed?.has(`fx:${effect.id}:p${p.id}`)} onChange={(x) => set(p.id, p.stepped ? Math.round(x) : x)} />;
          })}
        </ParamGrid>}
        {effect.info.length > SHOWN_PARAMS && <p className="studio-plugin-vendor">{effect.info.length - SHOWN_PARAMS} more settings reach automation and the MIDI map.</p>}
      </div>
    </DeviceFrame>
  );
}
