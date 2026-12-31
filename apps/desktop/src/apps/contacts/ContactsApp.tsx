/**
 * Contacts (docs/design/contacts-app.md, docs/apps/browse-and-find.md#contacts): the address book Mail, Calendar and
 * Mobius already use, as an app of its own. People in a list with the chosen one's card beside it; books (a CardDAV
 * account's books among them) and groups in the sidebar, with birthdays coming up and likely duplicates. Cards are
 * vCards in `contacts/<book>/`, so phones and servers read them as they are.
 */
import { useArrivals } from '../../common/basics/arrive';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { isNotesFailure, type CalendarEvent, type Contact, type ContactDraft, type ContactValue, type MailMessage } from '@mobius/shared';
import type { ContactsState } from './contacts-state';
import type { ContactsPlace } from '../../common/people/contacts-logic';
import {
  callThem, birthdaysSoon, changedFields, daysToBirthday, draftOf, duplicates, groupsOf, keeperOf, keyOf, letterOf, nameFromEmail, shownIn, subOf, suggestionsFrom, timeThere, turning,
  type Correspondent,
} from '../../common/people/contacts-logic';
import { useMeetingsWith } from '../../common/people/ContactPanel';
import { localDate } from '../../common/time/calendar-view';
import { EmptyState } from '../../common/basics/EmptyState';
import { onFindKey, onNewKey } from '../../ui/find-box';
import { AppSidebar, BAR_ICONS, Button, Confirm, Dialog, Menu, PointMenu, SidebarRow, SidebarSearch, SidebarSection, ToolbarControls, ToolbarUndoFrom, useListFolded, useNoSide, useOneBar, type MenuEntry } from '../../ui';
import { hueOf } from '../../common/people/Face';
import { emailFile } from '../../common/between/email-file';
import { ContactsBar } from './ContactsBar';
import { Avatar, Details, ICON, labelWords, svg } from './card-parts';
import { useLately } from './lately';
import { PersonCard, useChats } from './PersonCard';
import './contacts-app.css';

const LABELS: Record<'emails' | 'phones' | 'addresses' | 'urls' | 'related', string[]> = {
  related: ['', 'spouse', 'partner', 'child', 'parent', 'sibling', 'friend', 'assistant', 'manager', 'other'],
  emails: ['', 'work', 'home', 'other'],
  phones: ['', 'cell', 'work', 'home', 'main', 'other'],
  addresses: ['', 'home', 'work', 'other'],
  urls: ['', 'work', 'home', 'profile', 'other'],
};

export function ContactsSidebar({ c }: { c: ContactsState }) {
  const [adding, setAdding] = useState(false);
  const now = new Date();
  const people = c.people ?? [];
  const soon = birthdaysSoon(people, now).length;
  const dupes = duplicates(people).length;
  const groups = groupsOf(people);
  const counts = (book: string) => people.filter((p) => p.book === book).length;
  const suggested = useSuggestions(people).length;
  return (
    <AppSidebar label="Contacts" className="ct-side">
      <SidebarSearch label="Search contacts" value={c.query} onChange={c.setQuery} />
      <SidebarSection title="People">
        <SidebarRow label="Everyone" count={people.length} current={c.place === 'all'} onSelect={() => c.setPlace('all')} />
        <SidebarRow label="Birthdays soon" count={soon} current={c.place === 'birthdays'} onSelect={() => c.setPlace('birthdays')} />
        {(dupes > 0 || c.place === 'duplicates') && <SidebarRow label="Duplicates" count={dupes} current={c.place === 'duplicates'} onSelect={() => c.setPlace('duplicates')} />}
        {(suggested > 0 || c.place === 'suggested') && <SidebarRow label="From Mail" sub="People you write to" count={suggested} current={c.place === 'suggested'} onSelect={() => c.setPlace('suggested')} />}
      </SidebarSection>
      <SidebarSection title="Address books" action={<button type="button" className="strip-btn" aria-label="New address book" title="New address book" onClick={() => setAdding(true)}>{svg(ICON.plus)}</button>}>
        {c.books.map((b) => <SidebarRow key={b} label={b} count={counts(b)} current={c.place === `book:${b}`} onSelect={() => c.setPlace(`book:${b}`)} />)}
      </SidebarSection>
      {groups.length > 0 && (
        <SidebarSection title="Groups">
          {groups.map((g) => <SidebarRow key={g.name} label={g.name} count={g.count} current={c.place.toLowerCase() === `group:${g.name.toLowerCase()}`} onSelect={() => c.setPlace(`group:${g.name}`)} />)}
        </SidebarSection>
      )}
      <NameDialog open={adding} title="New address book" field="Name" action="Make it" onClose={() => setAdding(false)} onDone={(name) => c.addBook(name)} />
    </AppSidebar>
  );
}

function NameDialog({ open, title, field, action, onClose, onDone }: { open: boolean; title: string; field: string; action: string; onClose: () => void; onDone: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => { if (open) { setName(''); setProblem(''); } }, [open]);
  const go = async () => {
    const p = await onDone(name.trim());
    if (p) setProblem(p); else onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }} title={title}
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!name.trim()} onClick={() => void go()}>{action}</Button></>}>
      <label className="ct-field"><span>{field}</span><input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) void go(); }} /></label>
      {problem && <p className="ct-problem" role="alert">{problem}</p>}
    </Dialog>
  );
}

/** With more people than this, letters stand between them in the calm list too. */
const LETTERS = 40;

export function ContactsView({ c, onEmail, onOpenMail, onOpenEvent, onMeet }: {
  /** Starts an event with someone already invited. */ onMeet?: (invite: string) => void;
  c: ContactsState;
  onEmail: (address: string) => void;
  onOpenMail: (id: string, subject: string) => void;
  onOpenEvent: (event: CalendarEvent) => void;
}) {
  const one = useOneBar();
  // With the Desk on: the calm card, and the people used lately first (docs/design/contacts-app.md).
  const calm = useNoSide() && one;
  const people = c.people;
  const fromMail = useSuggestions(people ?? NOBODY).length;
  const now = useMemo(() => new Date(), [people]);
  const found = useMemo(() => shownIn(people ?? [], c.place, c.query, now), [people, c.place, c.query, now]);
  const used = useLately(people, calm), chats = useChats(calm);
  const recent = useMemo(() => (c.place !== 'all' || c.query.trim() ? [] : (used ?? []).flatMap((k) => found.find((p) => keyOf(p) === k) ?? [])), [used, found, c.place, c.query]);
  const shown = useMemo(() => (recent.length ? [...recent, ...found.filter((p) => !recent.includes(p))] : found), [recent, found]);
  // In a small window the list and the card take turns: a person chosen shows their card, and Back the list.
  const [reading, setReading] = useState(false);
  const byItself = useRef<string | null>(null);
  useEffect(() => { if (c.chosen && c.chosen !== byItself.current) setReading(true); }, [c.chosen]);
  const [finding, setFinding] = useState(false);
  const findField = useRef<HTMLInputElement>(null);
  // Drawn at once, so what is typed right after Ctrl+F is in the field.
  const find = () => { flushSync(() => { setReading(false); setFinding(true); }); findField.current?.focus(); };
  const findNow = useRef(find);
  findNow.current = find;
  useEffect(() => (calm ? onFindKey(() => document.querySelector('.ct-view'), () => findNow.current()) : undefined), [calm]);
  const chosen = people?.find((p) => keyOf(p) === c.chosen) ?? null;
  const picked = (people ?? []).filter((p) => c.picked.has(keyOf(p)));
  const [editing, setEditing] = useState<{ before: Contact | null; book: string } | null>(null);
  // Finding brings the list back while it lasts.
  const folded = useListFolded('contacts', calm && !finding && !c.query && (chosen !== null || editing !== null));
  const [asking, setAsking] = useState<Contact[] | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  useArrivals(list, `${c.place} ${c.query}`, c.made, 'row', (root, key) => root.querySelector(`[data-row="${CSS.escape(key)}"]`));
  const anchor = useRef<string | null>(null);
  const placeBook = c.place.startsWith('book:') ? c.place.slice(5) : '';

  // A place without the chosen one in it chooses its first person.
  useEffect(() => {
    if (!people || used === null || editing || c.place === 'duplicates' || c.place === 'suggested') return;
    if (!c.chosen || !shown.some((p) => keyOf(p) === c.chosen)) { byItself.current = shown[0] ? keyOf(shown[0]) : null; c.setChosen(byItself.current); }
  }, [shown, people, used, editing, c]);

  useEffect(() => { if (!c.message) return undefined; const t = window.setTimeout(() => c.setMessage(''), 6000); return () => window.clearTimeout(t); }, [c, c.message]);

  // Ctrl+N makes a person from anywhere in the app, not only with the keyboard in the list.
  const newNow = useRef<() => void>(() => undefined);
  useEffect(() => onNewKey(() => document.querySelector('.ct-view'), () => newNow.current()), []);
  // Whoever is chosen from elsewhere (a sender's name in Mail) is in sight in the list too.
  const listed = people !== null && used !== null;
  useEffect(() => { list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, [c.chosen, listed]);
  if (!people || used === null) return <section className="ct-view" aria-label="Contacts" />;

  const startNew = () => { setReading(true); setEditing({ before: null, book: placeBook || c.books[0] || 'Contacts' }); };
  newNow.current = startNew;
  const pick = (p: Contact, e: ReactMouseEvent) => {
    const key = keyOf(p);
    setEditing(null);
    if (e.shiftKey && anchor.current) {
      const keys = shown.map(keyOf);
      const from = keys.indexOf(anchor.current);
      const to = keys.indexOf(key);
      if (from >= 0) { c.setPicked(new Set(keys.slice(Math.min(from, to), Math.max(from, to) + 1))); return; }
    }
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(c.picked);
      if (next.has(key)) next.delete(key); else next.add(key);
      const [only] = next;
      // Down to one: that is the person who is open.
      if (next.size === 1 && only) c.setChosen(only); else c.setPicked(next);
      anchor.current = key;
      return;
    }
    anchor.current = key;
    setReading(true);
    c.setChosen(key);
  };
  const bringIn = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    for (const f of files) await c.bringIn(placeBook || 'Contacts', await f.text());
  };
  const exportName = picked.length === 1 && picked[0] ? picked[0].name : placeBook || (c.place.startsWith('group:') ? c.place.slice(6) : 'Contacts');
  const exportWho = picked.length > 1 ? picked : shown;
  const emailThem = (list: readonly Contact[]) => onEmail(list.flatMap((p) => p.emails.slice(0, 1).map((m) => m.value)).join(', '));
  const call = (phone: string) => void callThem(phone).then((said) => { if (said) c.setMessage(said); });
  const editOne = (p: Contact) => { setReading(true); setEditing({ before: p, book: p.book }); };
  // Whom the bar's tools act on: everyone chosen, or the person who is open. Nobody while looking at duplicates or suggestions.
  const acting = c.place === 'duplicates' || c.place === 'suggested' ? [] : picked.length > 1 ? picked : chosen ? [chosen] : [];
  const manyEntries = (list: Contact[]): MenuEntry[] => { const [first] = list; return [
    ...(list.some((p) => p.emails.length) ? [{ label: list.length > 1 ? 'Email them' : 'Email', run: () => emailThem(list) }] : []),
    ...(list.length === 1 && first ? [{ label: 'Edit', run: () => editOne(first) }] : []),
    ...(list.length > 1 ? [{ label: `Merge ${list.length} into one`, run: () => void c.merge(list) }] : []),
    { label: list.length > 1 ? `Export ${list.length} as vCard` : 'Export as vCard', run: () => void c.exportCards(list, list.length === 1 && first ? first.name : exportName) },
    ...c.books.filter((b) => list.some((p) => p.book !== b)).map((b, i) => ({ label: `Move to ${b}`, separated: i === 0, run: () => void c.move(list, b) })),
    { label: list.length > 1 ? `Delete ${list.length} contacts` : 'Delete', danger: true, separated: true, run: () => setAsking(list) },
  ]; };
  const rowMenu = (p: Contact) => (e: ReactMouseEvent) => {
    e.preventDefault();
    const list = c.picked.has(keyOf(p)) && picked.length > 1 ? picked : [p];
    if (!c.picked.has(keyOf(p))) c.setChosen(keyOf(p));
    setMenu({ x: e.clientX, y: e.clientY, entries: manyEntries(list) });
  };
  const listKeys = (e: ReactKeyboardEvent) => {
    const i = shown.findIndex((p) => keyOf(p) === c.chosen);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = shown[Math.max(0, Math.min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) { byItself.current = keyOf(next); c.setChosen(keyOf(next)); anchor.current = keyOf(next); }
    } else if (e.key === 'Delete' && picked.length) { e.preventDefault(); setAsking(picked); }
    else if (e.key === 'Enter' && chosen) {
      e.preventDefault();
      // With the card out of sight, Enter shows it; beside the list it changes their details, as ever.
      if (pane.current && pane.current.getClientRects().length === 0) setReading(true); else editOne(chosen);
    }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); c.setPicked(new Set(shown.map(keyOf))); }
  };

  // Where to look, under the name: the address books and every group are in the list that opens from there too.
  const place = (label: string, to: ContactsPlace): MenuEntry => ({ label, checked: c.place.toLowerCase() === to.toLowerCase(), run: () => { setReading(false); c.setPlace(to); } });
  const places: MenuEntry[] = !calm ? [] : [
    place('Everyone', 'all'), place('Birthdays soon', 'birthdays'),
    ...(duplicates(people).length ? [place('Duplicates', 'duplicates')] : []), ...(fromMail ? [place('From Mail', 'suggested')] : []),
    ...groupsOf(people).slice(0, 8).map((g, i) => ({ ...place(g.name, `group:${g.name}`), separated: i === 0 })),
  ];
  const emailCard = async () => {
    const [who] = acting;
    if (!who) return;
    const made = await window.mobius.contacts?.exportCards(who.name, [[who.book, who.id]]).catch(() => null);
    if (!made || isNotesFailure(made)) c.setMessage(made?.message ?? 'The card could not be made.'); else emailFile({ file: made.path, title: who.name });
  };
  const back = <button type="button" className="btn ct-back" onClick={() => setReading(false)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5" /></svg>People</button>;
  const placeName = c.place === 'birthdays' ? 'Birthdays soon' : c.place.startsWith('group:') ? c.place.slice(6) : placeBook;

  const toolbar = (
    <>
      {one ? (
        <ContactsBar calm={calm ? { onFind: find, places, onSaveCard: () => void c.exportCards(acting, acting[0]?.name ?? 'Contact'), onEmailCard: () => void emailCard() } : null} onAdd={startNew} onBringIn={() => filePicker.current?.click()} onExport={exportWho.length ? () => void c.exportCards(exportWho, exportName) : null}
          exportWords={exportWho.length === 1 ? 'Export 1 person' : `Export ${exportWho.length} people`}
          picked={editing || !acting.length ? null : {
            count: acting.length, onEmail: acting.some((p) => p.emails.length) ? () => emailThem(acting) : null,
            onEdit: acting.length === 1 && acting[0] ? () => editOne(acting[0]!) : null, onMerge: acting.length > 1 ? () => void c.merge(acting) : null,
            books: c.books.filter((b) => acting.some((p) => p.book !== b)), onMove: (b) => void c.move(acting, b), onDelete: () => setAsking(acting), onClear: () => c.setPicked(new Set()),
          }} />
      ) : (
      <ToolbarControls label="Add">
        <button type="button" className="strip-btn bar-tool-btn" title="Add a person (Ctrl+N)" onClick={startNew}>{svg(ICON.person)}<span>Person</span></button>
        <button type="button" className="strip-btn bar-tool-btn" title="Bring in contacts from a .vcf file (from a phone, Google or Outlook)" onClick={() => filePicker.current?.click()}>{svg(ICON.bringIn)}<span>Bring in</span></button>
        <button type="button" className="strip-btn bar-tool-btn" title="Save the chosen people, or everyone shown, as one .vcf file in Exports" disabled={!exportWho.length} onClick={() => void c.exportCards(exportWho, exportName)}>{svg(ICON.exportCards)}<span>Export</span></button>
      </ToolbarControls>
      )}
      <ToolbarUndoFrom undo={() => void c.undo()} redo={() => void c.redo()} canUndo={c.canUndo} canRedo={c.canRedo} />
      <input ref={filePicker} type="file" accept=".vcf,.vcard,text/vcard,text/x-vcard" multiple hidden aria-label="vCard files to bring in" onChange={(e) => void bringIn(e)} />
    </>
  );


  if (people.length === 0 && !editing && c.place !== 'suggested') {
    return (
      <section className="ct-view" aria-label="Contacts">
        {toolbar}
        {fromMail > 0
          ? <EmptyState app="contacts" title="No contacts yet" line={fromMail === 1 ? 'Mail knows someone you write to. Start with them.' : `Mail knows ${fromMail} people you write to. Add the ones you want to keep.`} action={{ label: 'Add people from Mail', run: () => c.setPlace('suggested') }} also={{ label: 'New contact', run: startNew }} />
          : <EmptyState app="contacts" title="No contacts yet" line="Add people, bring in a .vcf from your phone, or connect a CardDAV account in Settings." action={{ label: 'New contact', run: startNew, keys: 'Ctrl+N' }} />}
        {c.message && <p className="ct-toast" role="status">{c.message}</p>}
      </section>
    );
  }

  let letter = '';
  return (
    <section className="ct-view" aria-label="Contacts" data-calm={calm || undefined} data-poster={(!calm && !editing && picked.length < 2 && !!chosen && c.place !== 'duplicates' && c.place !== 'suggested') || undefined}>
      {toolbar}
      {c.place === 'duplicates' ? <Duplicates c={c} /> : c.place === 'suggested' ? <Suggestions c={c} /> : (
        <div className="ct-body" data-list-folded={folded || undefined} data-reading={(calm && reading) || undefined}>
          <div className="ct-people">
          {calm && (finding || c.query) && <div className="ct-find"><SidebarSearch label="Search contacts" value={c.query} onChange={c.setQuery} field={findField} onEnter={() => list.current?.focus()} /><button type="button" className="strip-btn" aria-label="Close search" title="Close search" onClick={() => { c.setQuery(''); setFinding(false); }}>{BAR_ICONS.cross}</button></div>}
          {calm && placeName && <div className="ct-place"><h2>{placeName}</h2><button type="button" className="ct-link" onClick={() => c.setPlace('all')}>Everyone</button></div>}
          <ul ref={list} className="ct-list" role="listbox" aria-label="People" aria-multiselectable="true" tabIndex={0} onKeyDown={listKeys}>
            {shown.length === 0 && <li className="ct-empty">{c.query ? 'Nobody matches.' : c.place === 'birthdays' ? 'No birthdays in the next 30 days.' : 'Nobody here yet.'}</li>}
            {shown.map((p, i) => {
              const lately = i < recent.length;
              const l = !lately && (!calm || found.length > LETTERS) && (c.place === 'all' || c.place.startsWith('book:')) ? letterOf(p.name) : '';
              const head = l && l !== letter ? (letter = l) : '';
              const group = !recent.length ? '' : i === 0 ? 'Lately' : i === recent.length ? 'Everyone' : '';
              const days = c.place === 'birthdays' || (calm && daysToBirthday(p.birthday, now) === 0) ? daysToBirthday(p.birthday, now) : null;
              return (
                <li key={keyOf(p)} role="presentation">
                  {group && <div className="ct-group" aria-hidden="true">{group}</div>}
                  {head && <div className="ct-letter" aria-hidden="true">{head}</div>}
                  <div role="option" aria-selected={c.picked.has(keyOf(p))} aria-current={c.chosen === keyOf(p) || undefined} className="ct-row" data-row={keyOf(p)} onClick={(e) => pick(p, e)} onContextMenu={rowMenu(p)}>
                    <Avatar c={p} {...(calm ? { size: 42 } : {})} />
                    <span className="ct-row-text"><span className="ct-row-name">{p.name}</span><span className="ct-row-sub">{days !== null ? (days === 0 ? (calm ? 'Birthday today' : 'Today') : days === 1 ? 'Tomorrow' : `In ${days} days`) : subOf(p)}</span></span>
                  </div>
                </li>
              );
            })}
          </ul>
          </div>
          <div ref={pane} className="ct-pane">
            {calm && (editing || picked.length > 1 || !chosen) && back}
            {editing ? (
              <EditCard key={editing.before ? keyOf(editing.before) : 'new'} before={editing.before} books={c.books} book={editing.book} groups={groupsOf(people).map((g) => g.name)}
                onCancel={() => setEditing(null)}
                onSave={async (book, fields) => {
                  const saved = await c.save(book, editing.before, fields);
                  if (typeof saved === 'string') return saved;
                  setEditing(null);
                  c.setChosen(keyOf(saved));
                  return null;
                }} />
            ) : picked.length > 1 ? (
              <div className="ct-many" aria-label="Chosen people">
                <h2>{picked.length} people chosen</h2>
                <div className="ct-many-faces">{picked.slice(0, 8).map((p) => <Avatar key={keyOf(p)} c={p} size={40} />)}</div>
                {!one && <div className="ct-actions">{manyEntries(picked).filter((e) => !e.danger && !e.label.startsWith('Move')).map((e) => <Button key={e.label} onClick={e.run}>{e.label}</Button>)}
                  <Button onClick={() => setAsking(picked)}>Delete</Button></div>}
              </div>
            ) : chosen && calm ? (
              <PersonCard key={keyOf(chosen)} p={chosen} now={now} people={people} chats={chats} back={back} onPick={(p) => c.setChosen(keyOf(p))} onEmail={onEmail} onCall={call} onMeet={onMeet} onOpenMail={onOpenMail} onOpenEvent={onOpenEvent}
                onGroup={(g) => { setReading(false); c.setPlace(`group:${g}`); }} more={manyEntries([chosen]).filter((e) => e.label !== 'Email')} />
            ) : chosen ? (
              <CardView p={chosen} now={now} people={people} onPick={(p) => c.setChosen(keyOf(p))} onEdit={() => editOne(chosen)} tools={!one} onEmail={onEmail} onCall={call} onOpenMail={onOpenMail} onOpenEvent={onOpenEvent} onMeet={onMeet} more={manyEntries([chosen]).filter((e) => e.label !== 'Edit' && e.label !== 'Email')} onGroup={(g) => c.setPlace(`group:${g}`)} />
            ) : null}
          </div>
        </div>
      )}
      {c.message && <p className="ct-toast" role="status">{c.message}</p>}
      {menu && <PointMenu x={menu.x} y={menu.y} label="Contact" entries={menu.entries} onClose={() => setMenu(null)} />}
      <Confirm open={!!asking} title={asking && asking.length > 1 ? `Delete ${asking.length} contacts?` : `Delete ${asking?.[0]?.name ?? 'this contact'}?`}
        description="Undo puts them back. A synced address book deletes them on the server too." action={asking && asking.length > 1 ? `Delete ${asking.length} contacts` : 'Delete'}
        onConfirm={() => { const list = asking ?? []; setAsking(null); void c.remove(list); }} onCancel={() => setAsking(null)} />
    </section>
  );
}

function CardView({ p, now, people, onPick, onEdit, onEmail, onCall, onMeet, onOpenMail, onOpenEvent, more, onGroup, tools }: {
  /** Email, Edit and the rest beside the name; in the one-row bar otherwise. */ tools: boolean;
  onMeet: ((invite: string) => void) | undefined;
  p: Contact; now: Date; people: readonly Contact[]; onPick: (p: Contact) => void; onEdit: () => void; onEmail: (a: string) => void; onCall: (phone: string) => void; onOpenMail: (id: string, subject: string) => void; onOpenEvent: (e: CalendarEvent) => void; more: MenuEntry[]; onGroup: (g: string) => void;
}) {
  const email = p.emails[0]?.value ?? '';
  const meetings = useMeetingsWith(email);
  const mail = useMailWith(p.emails.map((e) => e.value));
  const days = daysToBirthday(p.birthday, now);
  const age = turning(p.birthday, now);
  const phone = p.phones[0]?.value ?? '';
  const there = timeThere(p.phones, now);
  // Your meetings and mail with them come first, as that is what you came to see.
  const lately = (
    <>
      {meetings.length > 0 && (
        <section className="ct-with" aria-label={`Meetings with ${p.name}`}>
          <h3>Meetings</h3>
          {meetings.map((e) => (
            <button key={`${e.calendar}/${e.id}/${e.start}`} type="button" className="ct-with-row" onClick={() => onOpenEvent(e)}>
              <span>{e.title || '(no title)'}</span><span className="ct-faint">{localDate(e.start).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
            </button>
          ))}
        </section>
      )}
      {mail.length > 0 && (
        <section className="ct-with" aria-label={`Mail with ${p.name}`}>
          <h3>Mail</h3>
          {mail.map((m) => (
            <button key={m.id} type="button" className="ct-with-row" onClick={() => onOpenMail(m.id, m.subject)}>
              <span>{m.subject || '(no subject)'}</span><span className="ct-faint">{new Date(m.dateMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
            </button>
          ))}
        </section>
      )}
    </>
  );
  return (
    <article className="ct-card" aria-label={p.name}>
      <header className="ct-poster" style={{ '--hue': hueOf(p.name) } as CSSProperties}>
        {p.photo && <img className="ct-poster-photo" src={p.photo} alt="" aria-hidden="true" onError={(e) => { e.currentTarget.hidden = true; }} />}
        <Avatar c={p} size={112} />
        <h2>{p.name}</h2>
        {p.nickname && <p className="ct-nickname">“{p.nickname}”</p>}
        {(p.title || p.org) && <p>{[p.title, p.org].filter(Boolean).join(', ')}</p>}
        {there && <p className="ct-there" title="From the country of their phone number">{there} for them</p>}
        <div className="ct-acts">
          {email && <button type="button" className="ct-act" aria-label={`Email ${p.name}`} onClick={() => onEmail(email)}><i>{svg(ICON.mail)}</i>Email</button>}
          {phone && <button type="button" className="ct-act" aria-label={`Call ${p.name}`} title={phone} onClick={() => onCall(phone)}><i>{svg(ICON.phone)}</i>Call</button>}
          {email && onMeet && <button type="button" className="ct-act" aria-label={`Meet with ${p.name}`} title="A new event with them invited" onClick={() => onMeet(`${p.name} <${email}>`)}><i>{svg(ICON.meet)}</i>Meet</button>}
          {p.urls[0] && <a className="ct-act" aria-label={`${p.name}’s website`} href={p.urls[0].value} target="_blank" rel="noreferrer noopener"><i>{svg(ICON.web)}</i>Website</a>}
        </div>
        {tools && <div className="ct-actions">
          <Button onClick={onEdit}>Edit</Button>
          <Menu label="More for this contact" entries={more} trigger={<button type="button" className="btn ct-more" aria-label="More for this contact">⋯</button>} />
        </div>}
      </header>
      <div className="ct-about">
      {days !== null && days <= 30 && <p className="ct-bday">{svg(ICON.gift)}<span><b>{days === 0 ? 'Birthday today' : days === 1 ? 'Birthday tomorrow' : `Birthday in ${days} days`}</b>{age ? `, turning ${age}` : ''}</span></p>}
      {(meetings.length > 0 || mail.length > 0) && <div className="ct-lately">{lately}</div>}
      <Details p={p} now={now} people={people} onPick={onPick} onEmail={onEmail} onCall={onCall} />
      {p.groups.length > 0 && <div className="ct-chips" aria-label="Groups">{p.groups.map((g) => <button key={g} type="button" className="ct-chip" onClick={() => onGroup(g)}>{g}</button>)}</div>}
      {p.note && <p className="ct-note">{p.note}</p>}
      </div>
    </article>
  );
}

/** The latest mail from or to any of someone's addresses, newest first. */
function useMailWith(addresses: readonly string[]): MailMessage[] {
  const [found, setFound] = useState<MailMessage[]>([]);
  const key = addresses.join(',').toLowerCase();
  useEffect(() => {
    const mail = window.mobius.mail;
    if (!mail || !key) { setFound([]); return undefined; }
    let live = true;
    const asks = key.split(',').slice(0, 3).flatMap((a) => [`from:${a}`, `to:${a}`]).map((q) => mail.list('all', 'all', q).catch(() => []));
    void Promise.all(asks).then((lists) => {
      if (!live) return;
      const seen = new Map<string, MailMessage>();
      for (const l of lists) if (!isNotesFailure(l as never)) for (const m of l as MailMessage[]) seen.set(m.id, m);
      setFound([...seen.values()].sort((a, b) => b.dateMs - a.dateMs).slice(0, 6));
    });
    return () => { live = false; };
  }, [key]);
  return found;
}

type Many = 'emails' | 'phones' | 'addresses' | 'urls' | 'related';
const MANY: { key: Many; one: string; type: string; placeholder: string }[] = [
  { key: 'emails', one: 'Email', type: 'email', placeholder: 'name@example.com' },
  { key: 'phones', one: 'Phone', type: 'tel', placeholder: '+1 555 0100' },
  { key: 'addresses', one: 'Address', type: 'text', placeholder: 'Street\nTown and postcode\nCountry' },
  { key: 'urls', one: 'Website', type: 'url', placeholder: 'https://' },
  { key: 'related', one: 'Related person', type: 'text', placeholder: 'Their name' },
];

/** A day and month, with the year when known: `YYYY-MM-DD`, or `--MM-DD` without one; empty when not set. */
function DateParts({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const m = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(value);
  const [year, month, day] = m ? [m[1] === '-' ? '' : m[1] ?? '', String(Number(m[2])), String(Number(m[3]))] : ['', '', ''];
  const set = (y: string, mo: string, da: string) => {
    if (!mo || !da) { onChange(''); return; }
    const mm = mo.padStart(2, '0');
    const dd = da.padStart(2, '0');
    onChange(/^\d{4}$/.test(y) ? `${y}-${mm}-${dd}` : `--${mm}-${dd}`);
  };
  return (
    <fieldset className="ct-many-field">
      <legend>{label}</legend>
      <div className="ct-birthday">
        <select aria-label={`${label} month`} value={month} onChange={(e) => set(year, e.target.value, day || '1')}>
          <option value="">—</option>{MONTHS.map((mo, i) => <option key={mo} value={String(i + 1)}>{mo}</option>)}
        </select>
        <select aria-label={`${label} day`} value={day} onChange={(e) => set(year, month || '1', e.target.value)}>
          <option value="">—</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}
        </select>
        <input aria-label={`${label} year`} inputMode="numeric" placeholder="Year" maxLength={4} value={year} onChange={(e) => set(e.target.value.replace(/\D/g, ''), month, day)} />
      </div>
    </fieldset>
  );
}

// ---- people you write to, from Mail ---------------------------------------------------------------------------------

const NOT_NOW = 'mobius.contacts.notNow';
const readNotNow = (): string[] => { try { const v = JSON.parse(window.localStorage.getItem(NOT_NOW) ?? '[]') as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
let found: Correspondent[] = [];
let notNow: string[] = readNotNow();
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());
let asked = 0;
/** Mail's people you write to, read again when Contacts opens and when Mail changes, at most once in a few seconds. */
const ASK_MS = 5000;
let later: number | undefined;
function askMail() {
  const wait = asked + ASK_MS - Date.now();
  if (wait > 0) { later ??= window.setTimeout(() => { later = undefined; if (heard.size) askMail(); }, wait); return; }
  asked = Date.now();
  void window.mobius.mail?.correspondents?.().then((got) => { if (Array.isArray(got)) { found = got; tell(); } });
}

/** A book with only a few people in it takes anyone written to once; a fuller one, those written to twice. */
const FEW = 20;
const NOBODY: readonly Contact[] = [];
/** The people from Mail to suggest: written to, on no card, not put aside. */
// Asking is itself said as a change by the person (bridge/people.rs), so one said right after an ask is that ask.
function useSuggestions(people: readonly Contact[]): Correspondent[] {
  const [, setTick] = useState(0);
  useEffect(() => { const f = () => setTick((n) => n + 1); heard.add(f); askMail(); const off = window.mobius.mail?.onChanged((change) => { if (change.by !== 'person' || Date.now() - asked > 1000) askMail(); }); return () => { heard.delete(f); off?.(); }; }, []);
  return useMemo(() => suggestionsFrom(found, people, notNow, people.length < FEW ? 1 : 2), [people, found, notNow]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Suggestions({ c }: { c: ContactsState }) {
  const list = useSuggestions(c.people ?? []);
  const [busy, setBusy] = useState<string | null>(null);
  const putAside = (email: string) => {
    notNow = [...notNow, email.toLowerCase()];
    try { window.localStorage.setItem(NOT_NOW, JSON.stringify(notNow.slice(-2000))); } catch { /* Not kept. */ }
    tell();
  };
  const add = async (s: Correspondent) => {
    setBusy(s.email);
    const saved = await c.save(c.books[0] ?? 'Contacts', null, { name: nameFromEmail(s), emails: [{ value: s.email, label: '' }] });
    setBusy(null);
    if (typeof saved === 'string') { c.setMessage(saved); return; }
    c.setMessage(`${saved.name} added.`);
  };
  return (
    <div className="ct-suggest" role="region" aria-label="People you write to">
      <p className="ct-faint ct-suggest-line">People you have emailed who are not in your contacts. Add them, or put them aside with Not now.</p>
      {list.length === 0 && <p className="ct-empty">Everyone you write to is in your contacts.</p>}
      <ul className="ct-suggest-list" aria-label="Suggested people">
        {list.map((s) => (
          <li key={s.email} className="ct-suggest-row">
            <Avatar c={{ name: nameFromEmail(s), photo: '' }} />
            <span className="ct-row-text"><span className="ct-row-name">{nameFromEmail(s)}</span><span className="ct-row-sub">{s.email} · written to {s.count === 1 ? 'once,' : `${s.count} times, last`} {new Date(s.lastMs).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span></span>
            <Button kind="primary" disabled={busy === s.email} onClick={() => void add(s)} aria-label={`Add ${nameFromEmail(s)}`}>Add</Button>
            <Button onClick={() => putAside(s.email)} aria-label={`Not now: ${nameFromEmail(s)}`}>Not now</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: 'long' }));

function EditCard({ before, books, book: startBook, groups, onCancel, onSave }: {
  before: Contact | null; books: string[]; book: string; groups: string[];
  onCancel: () => void; onSave: (book: string, fields: ContactDraft) => Promise<string | null>;
}) {
  const blank: Contact = { book: startBook, id: '', name: '', emails: [], phones: [], org: '', title: '', note: '', birthday: '', addresses: [], urls: [], groups: [], photo: '', nickname: '', anniversary: '', related: [], version: '' };
  const [d, setD] = useState(() => draftOf(before ?? blank));
  const [book, setBook] = useState(startBook);
  const [groupText, setGroupText] = useState((before?.groups ?? []).join(', '));
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const photoPicker = useRef<HTMLInputElement>(null);
  const list = (k: Many): ContactValue[] => d[k];
  const setList = (k: Many, next: ContactValue[]) => setD({ ...d, [k]: next });
  const save = async () => {
    const tidy = (v: ContactValue[]) => v.map((x) => ({ value: x.value.trim(), label: x.label })).filter((x) => x.value);
    const groupsNow = groupText.split(',').map((g) => g.trim()).filter(Boolean);
    const urls = tidy(d.urls).map((u) => ({ ...u, value: /^https?:\/\//i.test(u.value) ? u.value : `https://${u.value}` }));
    const next = { ...d, name: d.name.trim(), emails: tidy(d.emails), phones: tidy(d.phones), addresses: tidy(d.addresses), urls, related: tidy(d.related), groups: groupsNow, org: d.org.trim(), title: d.title.trim(), nickname: d.nickname.trim() };
    if (!next.name && !next.emails.length) { setProblem('Give a name or an email address.'); return; }
    const fields = before ? changedFields(before, next) : Object.fromEntries(Object.entries(next).filter(([, v]) => (Array.isArray(v) ? v.length : v))) as ContactDraft;
    if (before && Object.keys(fields).length === 0) { onCancel(); return; }
    setBusy(true);
    const p = await onSave(book, fields);
    setBusy(false);
    if (p) setProblem(p);
  };
  const choosePhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const url = await squarePhoto(f).catch(() => null);
    if (url) setD({ ...d, photo: url }); else setProblem('That picture could not be read.');
  };
  return (
    <form className="ct-edit" aria-label={before ? `Edit ${before.name}` : 'New contact'} onSubmit={(e) => { e.preventDefault(); void save(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) { e.preventDefault(); void save(); } }}>
      <div className="ct-edit-head">
        <button type="button" className="ct-photo-btn" title="Choose a photo" aria-label="Choose a photo" onClick={() => photoPicker.current?.click()}><Avatar c={{ name: d.name || '?', photo: d.photo }} size={72} /></button>
        <div className="ct-edit-names">
          <div className="ct-two">
            <label className="ct-field"><span>Name</span><input autoFocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
            <label className="ct-field"><span>Nickname</span><input value={d.nickname} maxLength={200} onChange={(e) => setD({ ...d, nickname: e.target.value })} /></label>
          </div>
          <div className="ct-two">
            <label className="ct-field"><span>Job title</span><input value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} /></label>
            <label className="ct-field"><span>Company</span><input value={d.org} onChange={(e) => setD({ ...d, org: e.target.value })} /></label>
          </div>
          {d.photo && <button type="button" className="ct-link ct-small" onClick={() => setD({ ...d, photo: '' })}>Remove photo</button>}
        </div>
        <input ref={photoPicker} type="file" accept="image/*" hidden aria-label="Photo" onChange={(e) => void choosePhoto(e)} />
      </div>
      {MANY.map(({ key, one, type, placeholder }) => (
        <fieldset key={key} className="ct-many-field">
          <legend>{one === 'Address' ? 'Addresses' : one === 'Related person' ? 'Related people' : `${one}s`}</legend>
          {list(key).map((v, i) => (
            <div key={i} className="ct-value">
              <select aria-label={`${one} ${i + 1} kind`} value={v.label} onChange={(e) => setList(key, list(key).map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}>
                {[...new Set([...LABELS[key], v.label])].map((l) => <option key={l} value={l}>{labelWords(l, '—')}</option>)}
              </select>
              {key === 'addresses'
                ? <textarea aria-label={`${one} ${i + 1}`} rows={3} placeholder={placeholder} value={v.value} onChange={(e) => setList(key, list(key).map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                : <input aria-label={`${one} ${i + 1}`} type={type} placeholder={placeholder} value={v.value} onChange={(e) => setList(key, list(key).map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />}
              <button type="button" className="ct-remove" aria-label={`Remove ${one.toLowerCase()} ${i + 1}`} onClick={() => setList(key, list(key).filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          <button type="button" className="ct-link ct-small" onClick={() => setList(key, [...list(key), { value: '', label: '' }])}>Add {one.toLowerCase()}</button>
        </fieldset>
      ))}
      <DateParts label="Birthday" value={d.birthday} onChange={(v) => setD({ ...d, birthday: v })} />
      <DateParts label="Anniversary" value={d.anniversary} onChange={(v) => setD({ ...d, anniversary: v })} />
      <label className="ct-field"><span>Groups</span><input list="ct-groups" placeholder="Family, Book club" value={groupText} onChange={(e) => setGroupText(e.target.value)} /></label>
      <datalist id="ct-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
      <label className="ct-field"><span>Note</span><textarea rows={4} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} /></label>
      {!before && books.length > 1 && (
        <label className="ct-field"><span>Address book</span><select value={book} onChange={(e) => setBook(e.target.value)}>{books.map((b) => <option key={b}>{b}</option>)}</select></label>
      )}
      {problem && <p className="ct-problem" role="alert">{problem}</p>}
      <div className="ct-actions ct-edit-actions">
        <Button onClick={onCancel}>Cancel</Button>
        <Button kind="primary" type="submit" disabled={busy}>{before ? 'Save' : 'Add contact'}</Button>
      </div>
    </form>
  );
}

/** A picture cut to a 256-pixel square from its middle, as a JPEG data URL: small enough to keep in the card. */
async function squarePhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no canvas');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 256, 256);
  g.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.86);
}

function Duplicates({ c }: { c: ContactsState }) {
  const sets = duplicates(c.people ?? []);
  return (
    <div className="ct-dupes" aria-label="Duplicates">
      <h2>Likely the same person</h2>
      <p className="ct-faint">Cards that share an email address, a phone number or a full name. Merge keeps the fullest card and adds everything the others have; Undo splits them again.</p>
      {sets.length === 0 && <p className="ct-empty">No duplicates.</p>}
      {sets.map((set) => {
        const keep = keeperOf(set);
        return (
          <div key={set.map(keyOf).join('|')} className="ct-dupe" aria-label={`Duplicates of ${keep.name}`}>
            <div className="ct-dupe-cards">
              {set.map((p) => (
                <div key={keyOf(p)} className="ct-dupe-card">
                  <Avatar c={p} size={28} />
                  <span className="ct-row-text"><span className="ct-row-name">{p.name}</span><span className="ct-row-sub">{[p.emails[0]?.value, p.phones[0]?.value, p.book].filter(Boolean).join(' · ')}</span></span>
                </div>
              ))}
            </div>
            <Button onClick={() => void c.merge(set)}>Merge</Button>
          </div>
        );
      })}
    </div>
  );
}
