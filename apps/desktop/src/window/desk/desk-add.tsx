import { useEffect, useState } from 'react';
import type { DbInfo } from '@mobius/shared';
import { addWidget } from '../../apps/database/views/Views';
import { tileKind, tileTitle, type Tile, type TileKind } from '../../apps/database/views/views-format';
import type { MenuEntry } from '../../ui';
import { DeskIcon } from './DeskParts';
import type { DeskNeeds } from './useDeskNeeds';

/** What each app brings to the Desk (docs/design/apps-and-the-desk.md), in the order they are offered. What is kept from inside an app is not here: it is kept there. */
const OFFERED: readonly { label: string; kind: TileKind; fields: Partial<Omit<Tile, 'id' | 'kind'>> }[] = [
  { label: 'Mail to answer', kind: 'mail', fields: { show: 'answer' } },
  { label: 'Unread mail', kind: 'mail', fields: { show: 'unread' } },
  { label: 'Events today', kind: 'calendar', fields: { show: 'today' } },
  { label: 'Events in the next 7 days', kind: 'calendar', fields: { show: 'week' } },
  { label: 'Tasks for today', kind: 'tasks', fields: { show: 'today' } },
  { label: 'Flagged tasks', kind: 'tasks', fields: { show: 'flagged' } },
  { label: 'Newest notes', kind: 'notes', fields: {} },
];
const TABLES = 6;

/** The rows of Add a widget: a press puts it on this Desk, with Undo. */
export function useAddWidgets(space: string, name: string, needs: DeskNeeds, onProblem: (said: string) => void): readonly MenuEntry[] {
  const [databases, setDatabases] = useState<readonly DbInfo[]>([]);
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api) return undefined;
    let live = true;
    const load = () => void api.list().then((all) => { if (live && Array.isArray(all)) setDatabases(all); }).catch(() => undefined);
    load();
    const off = api.onChanged(load);
    return () => { live = false; off(); };
  }, []);
  const add = async (kind: TileKind, fields: Partial<Omit<Tile, 'id' | 'kind'>>) => {
    const title = tileTitle({ id: '', size: 'small', kind, ...fields });
    const undo = await addWidget(space, name, kind, fields);
    if (undo) needs.setUndo({ text: `Added “${title}”`, undo }); else onProblem(`“${title}” could not be added.`);
  };
  const tables = databases.flatMap((d) => d.tables.map((t) => ({ database: d.name, table: t.name }))).slice(0, TABLES);
  return [
    ...OFFERED.map((o, i): MenuEntry => ({ label: o.label, icon: <DeskIcon app={tileKind(o.kind).app} size={18} />, separated: i > 0 && OFFERED[i - 1]!.kind !== o.kind, run: () => void add(o.kind, o.fields) })),
    ...tables.map((t, i): MenuEntry => ({ label: `${t.table}, in ${t.database}`, icon: <DeskIcon app="database" size={18} />, separated: i === 0, run: () => void add('database', t) })),
  ];
}
