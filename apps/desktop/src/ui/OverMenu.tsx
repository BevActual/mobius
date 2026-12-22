import type { ReactNode } from 'react';
import { Menu, type MenuEntry } from './Menu';

/**
 * A choice about how the work shows (Show, Sort), standing over the work itself in the new look: its words say what is
 * chosen now, and `on` marks it while it is not the usual one, so nobody wonders where the rest went.
 */
export function OverMenu({ label, now, name, entries, on = false }: { label: string; now: ReactNode; /** Spoken: "Sort by: Name". */ name: string; entries: readonly MenuEntry[]; on?: boolean }) {
  return (
    <Menu label={label} align="end" entries={entries} trigger={(
      <button type="button" className="over-menu" data-on={on || undefined} aria-label={name} title={label}>
        {now}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.500l3 3 3-3" /></svg>
      </button>
    )} />
  );
}
