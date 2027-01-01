import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { Knob, type KnobProps } from '../../ui';
import { Picture, type Face } from './StudioFaces';

/**
 * A device as a card (docs/design/looks 96-music, 3-faces and 4-open): its picture, three or four big controls, and an
 * arrow that opens everything else. One card is one instrument or effect; the frame round it (its name, switch, presets
 * and place in the chain) is the shared `DeviceFrame`.
 */

/** Whose devices these are (a track's id), so a card is remembered apart from the same one on another track. */
export const CardPlace = createContext('');
// The cards showing everything, until Mobius closes, whichever track is looked at in between.
let opened: ReadonlySet<string> = new Set();
const listening = new Set<() => void>();
const subscribe = (fn: () => void) => { listening.add(fn); return () => { listening.delete(fn); }; };
function useOpen(id: string): [boolean, (open: boolean) => void] {
  const key = `${useContext(CardPlace)}:${id}`;
  const open = useSyncExternalStore(subscribe, () => opened.has(key), () => false);
  return [open, (on) => { const next = new Set(opened); if (on) next.add(key); else next.delete(key); opened = next; for (const fn of listening) fn(); }];
}

export type RingProps = Omit<KnobProps, 'face'>;

export function SoundCard({ name, kinds, face, picture, rings, id, waiting, onSet, onDone, children }: {
  /** The device's name, for its arrow ("More of Analog"). */
  name: string;
  /** What kind of thing it is (which body, which pipe), over the picture. */
  kinds?: ReactNode;
  face?: Face | null;
  /** A picture that is a control of its own (a kit's pads, an EQ's bands), in place of `face`. */
  picture?: ReactNode;
  rings: readonly RingProps[];
  /** Which device of its track it is, to remember whether it is open. */
  id: string;
  /** Something Mobius changed is among everything else: the card opens by itself, so it is never out of sight. */
  waiting?: boolean;
  onSet?: (patch: Record<string, number>, tag: string) => void;
  onDone?: () => void;
  /** Everything else, in groups; none, and there is no arrow. */
  children?: ReactNode;
}) {
  const [chosen, setOpen] = useOpen(id);
  const open = chosen || !!waiting;
  return (
    <div className="studio-card" data-open={(open && !!children) || undefined}>
      <div className="studio-card-front">
        {kinds && <div className="studio-card-kinds">{kinds}</div>}
        {picture ?? (face && onSet && <Picture face={face} onSet={onSet} onDone={onDone} />)}
        {rings.length > 0 && <div className="studio-card-rings">{rings.map((r) => <Knob key={r.label} {...r} face="ring" />)}</div>}
        {children && (
          <button type="button" className="studio-card-more" aria-expanded={open} aria-label={open ? `Less of ${name}` : `More of ${name}`} title={open ? 'Only the main controls' : 'Everything else'} onClick={() => setOpen(!open)}>
            <svg viewBox="0 0 26 10" aria-hidden="true"><path d="M5 3l8 4.5L21 3" /></svg>
          </button>
        )}
      </div>
      {open && children && <div className="studio-card-rest">{children}</div>}
    </div>
  );
}

/** One group of a card's other settings, under its name. */
export function CardGroup({ name, wide, children }: { name: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className="studio-card-group" data-wide={wide || undefined} aria-label={name}>
      <h4>{name}</h4>
      {children}
    </section>
  );
}
