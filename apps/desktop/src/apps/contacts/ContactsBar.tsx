import { BAR_ICONS as I, barIcon, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry, type ToolList } from '../../ui';

/**
 * Contacts' tools in the one-row bar (docs/design/guide.md, The top bar): adding first, then what can be done with the
 * person who is open or the ones chosen, Email first. Bringing in and exporting are for the whole book, so they are under
 * its name. ContactsApp.tsx gives it what each tool does.
 */
const ICONS = {
  email: barIcon('m4 6.500 6 4.500 6-4.500', <rect x="3.500" y="5" width="13" height="10" rx="1.500" />),
  person: barIcon('M3 16c.6-3 2.800-4.500 5.500-4.500S13.400 13 14 16M15.500 6v5M13 8.500h5', <circle cx="8.5" cy="7" r="3" />),
  bringIn: barIcon('M10 3.500V12M6.500 8.500 10 12l3.500-3.500M4.500 11.500V16h11v-4.500'),
  export: barIcon('M10 12V3.500M6.500 7 10 3.500 13.500 7M4.500 11.500V16h11v-4.500'),
  merge: barIcon('M4 5c3 0 4 5 7 5h5M4 15c3 0 4-5 7-5M13 7l3 3-3 3'),
};

/** What the tools act on: the person who is open, or everyone chosen. */
export interface PeoplePicked {
  count: number;
  /** Null when nobody picked has an address. */
  onEmail: (() => void) | null;
  /** Null for several people. */
  onEdit: (() => void) | null;
  /** Null for one person. */
  onMerge: (() => void) | null;
  /** The other address books they can go to. */
  books: readonly string[];
  onMove: (book: string) => void;
  onDelete: () => void;
  onClear: () => void;
}

/** What the bar has with the Desk on, where the card itself has Email and the rest (docs/design/contacts-app.md). */
export interface CalmBar {
  onFind: () => void;
  /** Everyone, Birthdays soon, the groups: where to look, under the name. */
  places: readonly MenuEntry[];
  onEmailCard: () => void;
  onSaveCard: () => void;
}

export function ContactsBar({ calm, onAdd, onBringIn, onExport, exportWords, picked }: {
  /** Null with the Desk off. */
  calm: CalmBar | null;
  onAdd: () => void;
  onBringIn: () => void;
  /** Null when there is nobody to export. */
  onExport: (() => void) | null;
  /** Who goes into the file: "Export 12 people". */
  exportWords: string;
  picked: PeoplePicked | null;
}) {
  const add: BarTool = { label: 'Add', name: 'Add a person', title: 'Add a person (Ctrl+N)', icon: ICONS.person, run: onAdd };
  const many = picked !== null && picked.count > 1;
  const email: BarTool[] = picked?.onEmail ? [{ label: 'Email', title: many ? 'Email all of them' : 'Email them', icon: ICONS.email, run: picked.onEmail }] : [];
  const act: BarTool[] = picked ? [
    ...(picked.onEdit ? [{ label: 'Edit', title: 'Change their details (Enter)', icon: I.rename, run: picked.onEdit }] : []),
    ...(picked.onMerge ? [{ label: 'Merge', name: `Merge ${picked.count} into one`, title: `Merge ${picked.count} into one`, icon: ICONS.merge, run: picked.onMerge }] : []),
    ...(picked.books.length ? [{ label: 'Move', name: 'Move to an address book', icon: I.move, menu: picked.books.map((b) => ({ label: b, run: () => picked.onMove(b) })) }] : []),
    { label: 'Delete', name: many ? `Delete ${picked.count} contacts` : 'Delete the contact', title: many ? `Delete ${picked.count} contacts` : 'Delete the contact', icon: I.trash, run: picked.onDelete },
  ] : [];
  const files: MenuEntry[] = [
    { label: 'Bring in contacts…', icon: ICONS.bringIn, run: onBringIn },
    { label: exportWords, icon: ICONS.export, disabled: !onExport, run: onExport ?? (() => undefined) },
  ];
  const clear: BarTool[] = picked && many ? [{ label: 'Clear', name: 'Clear: choose none', title: 'Choose none', icon: I.cross, run: picked.onClear }] : [];
  const find: BarTool = { label: 'Search', name: 'Search contacts', title: 'Search contacts (Ctrl+F)', icon: I.find, run: () => calm?.onFind() };
  const share: MenuEntry[] = [
    { label: 'Email this card…', icon: ICONS.email, run: () => calm?.onEmailCard() },
    { label: 'Save this card as a file', icon: ICONS.export, run: () => calm?.onSaveCard() },
  ];
  const entry = (t: BarTool): MenuEntry[] => t.run ? [{ label: t.name ?? t.label, icon: t.icon, run: t.run }] : (t.menu ?? []).map((e) => ({ ...e, label: `Move to ${e.label}` }));
  const tools: ToolList[] = [
    ...(picked ? [{ label: many ? `${picked.count} chosen` : 'Person', entries: [...email, ...act].flatMap(entry) }] : []),
    { label: 'Contacts', entries: [{ label: 'New person', icon: ICONS.person, keys: 'Ctrl+N', run: onAdd }] },
  ];
  if (calm) {
    // One person has their card for the rest; several chosen have the bar, as nothing else is about all of them.
    const named = [...calm.places, ...files.map((e, i) => (i === 0 ? { ...e, separated: true } : e))];
    return <>
      {picked && !many && <OneBarEnd>{picked.onEdit && <OneTool align="end" tool={{ label: 'Edit', title: 'Change their details (Enter)', icon: I.rename, run: picked.onEdit }} />}</OneBarEnd>}
      {picked && !many && <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: email or save this card', icon: I.share, menu: share }} /></OneBarEnd>}
      <OneBarTools app="contacts" first={add} {...(many ? { note: `${picked.count} chosen` } : {})} groups={many ? [email, act, clear] : [[find]]} name={named}
        tools={[...tools, { label: 'Look', entries: [{ label: 'Search contacts', icon: I.find, keys: 'Ctrl+F', run: calm.onFind }] }, ...(picked && !many ? [{ label: 'Share', entries: share }] : [])]} />
    </>;
  }
  return <OneBarTools app="contacts" first={add} {...(many ? { note: `${picked.count} chosen` } : {})} groups={[email, act, clear]} name={files} tools={tools} />;
}
