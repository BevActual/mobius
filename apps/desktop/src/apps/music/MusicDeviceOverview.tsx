import type { RefObject } from 'react';
import { Button } from '../../ui';

/**
 * A track's devices at a glance, above its Device View: one chip per device in the order the notes and sound go through
 * them (MIDI effects, the instrument, the chosen drum pad's own effects, audio effects, then the modulators), dimmed
 * when off. A chip brings its device into view and chooses its title, as Live's Device View selector lists a track's
 * devices to go to (Live 12 manual, 25.3); Fold all and Show all fold every device to its title strip, or open them
 * again (23.1).
 */

export interface OverviewDevice { name: string; on: boolean; group: 'midi' | 'instrument' | 'pad' | 'audio' | 'mod' }

const GROUP_NAMES: Record<OverviewDevice['group'], string> = { midi: 'MIDI effects', instrument: 'Instrument', pad: 'The chosen drum pad’s effects', audio: 'Audio effects', mod: 'Modulators' };

/** The top-level devices in a Device View, in the order shown: what `devices` lists, one for one. */
export const DEVICE_SELECTOR = '.studio-dev-lock > .ui-device, .studio-dev-lock > .studio-fx-chain > .ui-chain > .ui-device, .studio-dev-lock > .studio-mods > .ui-device';

const reduced = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

export function DeviceOverview({ devices, row, folded, onFoldAll }: {
  devices: readonly OverviewDevice[];
  /** The Device View the chips bring devices into view in. */
  row: RefObject<HTMLElement | null>;
  /** Whether every device is folded now. */
  folded: boolean;
  onFoldAll: (fold: boolean) => void;
}) {
  const go = (i: number) => {
    const el = row.current?.querySelectorAll<HTMLElement>(DEVICE_SELECTOR)[i];
    if (!el) return;
    el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'nearest', inline: 'nearest' });
    el.querySelector<HTMLElement>('.ui-device-title')?.focus({ preventScroll: true });
  };
  return (
    <nav className="studio-dev-overview" aria-label="Devices on this track">
      <ol className="studio-dev-overview-list">
        {devices.map((d, i) => (
          <li key={i} data-group={d.group} data-first={i === 0 || devices[i - 1]!.group !== d.group || undefined}>
            <button type="button" className="studio-dev-chip" data-off={!d.on || undefined} title={`${GROUP_NAMES[d.group]}: go to ${d.name}${d.on ? '' : ' (off)'}`} onClick={() => go(i)}>
              <span className="studio-dev-chip-dot" aria-hidden="true" />
              {d.name}
            </button>
          </li>
        ))}
      </ol>
      {devices.length > 1 && <Button kind="quiet" onClick={() => onFoldAll(!folded)}>{folded ? 'Show all' : 'Fold all'}</Button>}
    </nav>
  );
}
