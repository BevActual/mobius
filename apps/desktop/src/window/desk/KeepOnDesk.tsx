import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { MadeCard } from '@mobius/shared';
import { DocListPart } from '../../apps/docs/DocKept';
import { CellsPart } from '../../apps/sheets/SheetKept';
import { keepWidget, widgetsPath } from '../../apps/database/views/Views';
import { parseView } from '../../apps/database/views/views-format';
import { UndoToast } from '../../ui';

/** The live parts apps bring to the Desk themselves (docs/design/apps-and-the-desk.md). */
export const APP_PARTS: Readonly<Record<string, (props: { of: string }) => ReactNode>> = { 'docs/list': DocListPart, 'sheets/cells': CellsPart };

const SHOWN_MS = 8000;
interface Said { text: string; undo?: () => Promise<void> }

/** Whether this very thing is on that Desk already. */
async function there(space: string, card: MadeCard): Promise<boolean> {
  const path = widgetsPath(space), got = path && (card.shows || card.compared) ? await window.mobius.views?.read(path) : null;
  const read = got && 'content' in got ? parseView(got.content) : null;
  return !!read && 'view' in read && read.view.tiles.some((t) => (card.compared ? JSON.stringify(t.card?.compared?.asked) === JSON.stringify(card.compared.asked) : t.card?.shows?.from === card.shows!.from && t.card.shows.of === card.shows!.of));
}

/** Keeping something of an app's on the Desk, from inside the app: on the Desk of the space the window is in. `said` is what it says, with Undo. */
export function useKeepOnDesk(space: string, name: string | undefined, /** To the Desk; not there when it shows. */ onDesk: (() => void) | undefined): { keep: (card: MadeCard) => void; said: ReactNode } {
  const [said, setSaid] = useState<Said | null>(null);
  useEffect(() => {
    if (!said) return undefined;
    const t = window.setTimeout(() => setSaid(null), SHOWN_MS);
    return () => window.clearTimeout(t);
  }, [said]);
  const desk = name ? `${name}’s Desk` : 'the Desk';
  const keep = useCallback((card: MadeCard) => void (async () => {
    if (await there(space, card)) { setSaid({ text: `“${card.title}” is on ${desk} already` }); return; }
    const undo = await keepWidget(space, name ?? 'Widgets', card);
    setSaid(undo ? { text: `“${card.title}” is on ${desk}`, undo } : { text: `“${card.title}” could not be kept` });
  })(), [space, name, desk]);
  const shown = useMemo(() => said && (
    <UndoToast text={said.text} onOpen={onDesk && (() => { setSaid(null); onDesk(); })} onDismiss={() => setSaid(null)}
      {...(said.undo ? { onUndo: () => { setSaid(null); void said.undo!(); } } : {})} />
  ), [said, onDesk]);
  return { keep, said: shown };
}
