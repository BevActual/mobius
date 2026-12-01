import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button, IconButton, Popover, PopoverTitle, TextField } from './ui';
import { defaultsOf, deleteOwnPreset, matches, OWN_PRESETS_KEY, readOwnPresets, saveOwnPreset, type OwnPresets, type Preset, type Settings } from './studio-presets';

/* Your presets, kept on this computer and shared by every picker on screen. */
let own: OwnPresets | null = null;
const listeners = new Set<() => void>();
function ownPresets(): OwnPresets {
  if (!own) {
    try { own = readOwnPresets(JSON.parse(window.localStorage.getItem(OWN_PRESETS_KEY) ?? '{}')); } catch { own = {}; }
  }
  return own;
}
function setOwnPresets(next: OwnPresets) {
  own = next;
  try { window.localStorage.setItem(OWN_PRESETS_KEY, JSON.stringify(next)); } catch { /* not kept */ }
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

const PRESET_ICON = 'M5 4.5h10M5 8.5h10M5 12.5h6M14.5 11.5v5M12 14h5';
const CHECK = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>;

/**
 * A device's presets (Live 12, 5.1 and 23.2): its factory presets and yours, the one its settings match ticked, and the
 * settings shown saved under a name. Opens from the preset button in the device's head, which shows the name of the
 * preset the settings match (as Live's device title bar does), and only the icon once they are changed.
 */
export function PresetPicker({ name, device, factory, current, onApply, children }: {
  /** The device's name ("Reverb"). */
  name: string;
  /** Its preset key: `fx:<kind>`, `instrument:<instrument>` or `midi:<kind>`. */
  device: string;
  factory: readonly Preset[];
  /** Its settings now, to tick the preset they match and to save. */
  current: Settings;
  onApply: (preset: Preset) => void;
  /** More for the device at the foot (A/B copy). */
  children?: ReactNode;
}) {
  const mine = useSyncExternalStore(subscribe, ownPresets, ownPresets)[device] ?? [];
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState('');
  const defaults = defaultsOf(device);
  const chosen = [...factory, ...mine].find((p) => matches(current, p, defaults));
  const icon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d={PRESET_ICON} /></svg>;
  const row = (p: Preset) => {
    const on = matches(current, p, defaults);
    return (
      <li key={`${p.own ? 'own' : 'factory'}:${p.name}`} className="studio-preset">
        <button type="button" className="studio-preset-pick" aria-pressed={on} data-on={on || undefined} onClick={() => { onApply(p); setOpen(false); }}>
          <span className="studio-preset-mark">{on && CHECK}</span>{p.name}
        </button>
        {p.own && <IconButton label={`Delete preset ${p.name}`} icon={<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>} onClick={() => setOwnPresets(deleteOwnPreset(ownPresets(), device, p.name))} />}
      </li>
    );
  };
  const save = () => {
    if (!saving.trim()) return;
    setOwnPresets(saveOwnPreset(ownPresets(), device, saving, current));
    setSaving('');
  };
  return (
    <Popover label={`${name} presets`} open={open} onOpenChange={setOpen} align="end" className="studio-presets"
      trigger={chosen
        ? <Button kind="quiet" className="studio-preset-trigger" icon={icon} aria-label={`${name} presets: ${chosen.name}`} title={`${name} presets: ${chosen.name}`}><span className="studio-preset-name">{chosen.name}</span></Button>
        : <IconButton label={`${name} presets`} icon={icon} />}>
      <PopoverTitle>{name} presets</PopoverTitle>
      <ul className="studio-preset-list" aria-label={`${name} factory presets`}>{factory.map(row)}</ul>
      {mine.length > 0 && <>
        <PopoverTitle>Yours</PopoverTitle>
        <ul className="studio-preset-list" aria-label={`Your ${name} presets`}>{mine.map(row)}</ul>
      </>}
      <form className="studio-preset-save" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <TextField label="Save these settings as" placeholder="Preset name" value={saving} maxLength={60} onChange={setSaving} />
        <Button type="submit" kind="quiet" disabled={!saving.trim()}>Save</Button>
      </form>
      {children}
    </Popover>
  );
}
