import { useState, type ReactNode } from 'react';
import { describeCombo } from '@mobius/shared';
import { PointMenu } from '../../ui';

/** New's shortcut, as this computer writes it: shown beside every sidebar's New. */
export const newKeys = (): string => describeCombo('mod+n', window.mobius?.platform ?? '');

/** A way to start with Mobius: words put in the message box for the person to finish and send. */
export interface Start {
  label: string;
  prompt: string;
}

interface Props {
  /** "event", "list"…: the row reads "New event". */
  item: string;
  onNew: () => void;
  disabled?: boolean;
  title?: string;
  /** Mobius's starts under the row; nothing is sent until the person sends it. */
  starts?: readonly Start[];
  onStart?: (prompt: string) => void;
  /** False where Ctrl+N makes something else (in Tasks it is a task, not a list). */
  keys?: boolean;
  /** Other things this list keeps (guest-pages.ts), made from the arrow at the row's end. */
  others?: readonly { label: string; icon: ReactNode; run: () => void; separated?: boolean }[];
}

/**
 * The first row of an app's sidebar list: New. Mobius's starts are no longer drawn here (a sidebar holds places, not
 * suggestions): the panel's empty chat offers what is worth asking. `starts` and `onStart` are still accepted, so
 * sidebars that pass them need no change.
 */
export function SideNew({ item, onNew, disabled = false, title, keys = true, others }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div className="side-new" data-others={others ? true : undefined}>
      <button type="button" className="side-new-row" title={title ?? `New ${item}`} disabled={disabled} onClick={onNew}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>
        <span>New {item}</span>
        {keys && !others && <kbd className="side-keys" aria-hidden="true">{newKeys()}</kbd>}
      </button>
      {others && (
        <button type="button" className="strip-btn side-new-others" aria-label="New, something else" title="Something else" aria-haspopup="menu" aria-expanded={menu !== null}
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4 }); }}>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg>
        </button>
      )}
      {others && menu && <PointMenu x={menu.x} y={menu.y} label="New" onClose={() => setMenu(null)} entries={others} />}
    </div>
  );
}
