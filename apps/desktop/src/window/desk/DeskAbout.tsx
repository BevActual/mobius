import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ContextItem, MadeCard } from '@mobius/shared';
import type { Item } from '../../mobius/conversation';
import { ticked } from '../../common/made/made-format';
import { changedCard, growOut } from './about';

/** A card on the Desk that can be asked about: one kept as a widget, or the one Mobius made. */
export interface AboutCard {
  /** Its `data-glide`. */
  key: string;
  title: string;
  /** What goes along with the question. */
  item: ContextItem;
  /** Its card, for one Mobius made; a widget of an app's own has none, and can't be changed by an answer. */
  card?: MadeCard;
  /** All of it under its title, live, or another version of its card, which can be ticked before it is taken. */
  body: (as?: MadeCard, onTick?: (row: number, done: boolean) => void) => ReactNode;
  /** Puts another version in its place. */
  put?: (card: MadeCard) => void | Promise<unknown>;
}

/**
 * The card an answer is about, grown out of its place on the Desk: whole and live at the top of the answer. When the answer
 * changes it, it changes here first, and is the person's to take or leave.
 */
export function DeskAbout({ about, items, busy, left, onLeave, onPut }: { about: AboutCard; items: readonly Item[]; busy: boolean; /** The version that was turned down. */ left: string | null; onLeave: (version: string) => void; onPut: (card: MadeCard) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => growOut(box.current, about.key), [about.key]);
  const changed = about.put ? changedCard(items, about.title, about.card) : null, version = changed && JSON.stringify(changed);
  /** The change with the ticks set in it. */
  const [edited, setEdited] = useState<{ version: string; card: MadeCard } | null>(null);
  const shown = version === left ? null : edited?.version === version ? edited.card : changed;
  return (
    <div ref={box} className="dk-about" role="group" aria-label={about.title} data-changed={shown ? '' : undefined}>
      <div className="dk-about-card">
        <b>{about.title}</b>
        <div className="dk-about-body">{shown && version ? about.body(shown, (row, done) => setEdited({ version, card: ticked(shown, row, done) })) : about.body()}</div>
        {shown && !busy && (
          <div className="dk-made-foot">
            <button type="button" className="dk-pill" data-keep onClick={() => onPut(shown)}>Change the card</button>
            <button type="button" className="dk-pill" onClick={() => version && onLeave(version)}>Leave it as it was</button>
          </div>
        )}
      </div>
    </div>
  );
}
