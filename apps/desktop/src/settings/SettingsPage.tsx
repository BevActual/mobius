import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { pageIn } from '../common/basics/motion';
import { createPortal } from 'react-dom';
import { SETTINGS, findSection, placeOf, searchSettings, sectionsUnder, type SectionId, type SettingsSubpage } from './manifest';
import { isInstalled } from '../apps';
import { AboutSection, AdvancedSection, AppearanceSection, BrowserSection, KeyboardSection, NotificationsSection, ModelSection, SafetySection, SessionsSection, type SectionProps } from './sections';
import { LocalModelsSection } from './LocalModels';
import { ProvidersSection } from './ProviderKeys';
import { ForesightSection } from './Foresight';
import { HelpersSection } from './Helpers';
import { SchedulesSection } from './Schedules';
import { keepSettingsPlace, settingsPlace } from './settings-place';
import { PageBoundary } from './PageBoundary';
import { UsageSection } from './Usage';
import { ExtensionsSettings, GeneralSection, MemorySection, PrivacySection, VoiceSection } from './Voice';
import { afterPaint } from '../ui/frame';
import { AppSidebar, KeyCaps, OneTool, SidebarRow, SidebarSection, ToolbarControls } from '../ui';
import { SectionIcon } from './icons';
import { GLYPH } from '../common/library/file-icons';
import './settings.css';
import { MailAccountsSettings } from '../apps/mail/MailAccounts';
import { ConnectionsList } from './AccountsPage';
import { CalendarAccountsSettings } from '../apps/calendar/CalendarAccounts';
import { ContactsAccountsSettings } from '../apps/contacts/ContactsAccounts';
import { MessagesAccountsSettings } from '../apps/messages/MessagesAccounts';
import { AppsSettings } from './AppsPage';
import { LauncherSection } from './LauncherSettings';
import { Phones } from './Phones';
import { ServerSyncSettings } from './ServerSync';
import { YourComputers } from './YourComputers';

type Passed = Omit<SectionProps, 'subpage' | 'highlight' | 'detail' | 'onOpen'>;

// The same glyphs as Files' Back and Forward, so the two toolbars match.
const BACK = <svg viewBox="0 0 20 20" aria-hidden="true">{GLYPH.back}</svg>;
const FORWARD = <svg viewBox="0 0 20 20" aria-hidden="true">{GLYPH.forward}</svg>;
const MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

/** Whether a key press lands in a field being typed in: Escape there leaves the field, not Settings. */
export function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
  if (el.tagName !== 'INPUT') return false;
  return ['text', 'search', 'email', 'url', 'password', 'number', 'tel', ''].includes((el as HTMLInputElement).type);
}

/** A place in Settings, for Back and Forward. */
/** A place in Settings: a section's page, and (Accounts) one account's own page. */
interface Place { section: SectionId; subpage: string; detail?: string }

const VIEWS: Record<SectionId, (props: SectionProps) => React.JSX.Element> = {
  connections: ({ subpage, onGo, onOpenApp, detail, onOpen }) => <ConnectionsList card={subpage === 'plans' || subpage === 'connectors' ? subpage : 'accounts'} onGo={onGo ?? (() => {})} detail={detail ?? null} onOpen={onOpen ?? (() => {})} {...(onOpenApp ? { onOpenApp } : {})} />,
  general: GeneralSection,
  memory: MemorySection,
  privacy: PrivacySection,
  extensions: ExtensionsSettings,
  appearance: AppearanceSection,
  model: ModelSection,
  local: ({ subpage, highlight }) => <LocalModelsSection subpage={subpage} highlight={highlight} />,
  voice: VoiceSection,
  providers: ProvidersSection,
  safety: SafetySection,
  schedules: SchedulesSection,
  foresight: ForesightSection,
  helpers: HelpersSection,
  browser: BrowserSection,
  // Mail's accounts (from the Mail app).
  mail: ({ highlight }) => <MailAccountsSettings highlight={highlight === 'mail-accounts'} />,
  // Calendar's accounts (from the Calendar app).
  calendar: ({ highlight }) => <CalendarAccountsSettings highlight={highlight === 'calendar-accounts'} />,
  // Contacts' address books on a CardDAV server.
  contacts: ({ highlight }) => <ContactsAccountsSettings highlight={highlight === 'contacts-accounts'} />,
  // Messages' accounts (from the Messages app).
  messages: ({ highlight }) => <MessagesAccountsSettings highlight={highlight === 'messages-accounts'} />,
  // Docs and Notes on every computer, through a Mobius server; and every setting in one file.
  storage: AdvancedSection,
  sync: (props) => (props.subpage === 'computers' ? <><YourComputers highlight={props.highlight} /><Phones highlight={props.highlight === 'phones'} /></> : <ServerSyncSettings highlight={props.highlight} />),
  apps: (props) => <AppsSettings {...props} />,
  launcher: (props) => <LauncherSection {...props} />,
  notifications: NotificationsSection,
  sessions: SessionsSection,
  keyboard: KeyboardSection,
  usage: UsageSection,
  advanced: AdvancedSection,
  about: AboutSection,
};

export function SettingsPage({ onClose, initial, initialSubpage, initialRow, initialDetail, initialKey, sidebar = null, ownsNav = false, onTitle, ...rest }: Passed & { onClose: () => void; initial?: SectionId; initialSubpage?: string; /** A setting to mark, and the app page it is on, as a search found it (the launcher). */ initialRow?: string; initialDetail?: string; /** Changes each time the same place is asked for again. */ initialKey?: number; /** The app's sidebar: Settings' search and sections go there, as an app's own list does. */ sidebar?: HTMLElement | null; /** The sections are a panel of their own: while it is hidden, they are not drawn in the page. */ ownsNav?: boolean; /** The page's name, for the window's title row. */ onTitle?: (title: string) => void }) {
  // Mail, Calendar, Contacts and Messages accounts are on their app's page (manifest FOLDED_INTO_APP).
  const [first] = useState(() => {
    const left = settingsPlace();
    return left ? placeOf(left.section, left.subpage, undefined, left.detail, isInstalled) : placeOf(initial ?? 'general', initialSubpage, initialRow, initialDetail, isInstalled);
  });
  const [section, setSection] = useState<SectionId>(first.section);
  const [subpage, setSubpage] = useState<string>(() => first.subpage ?? findSection(first.section)?.subpages[0]?.id ?? '');
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(first.row ?? null);
  // An account's own page under Accounts, as System Settings opens one from Internet Accounts.
  const [detail, setDetail] = useState<string | null>(first.detail ?? null);
  useEffect(() => keepSettingsPlace({ section, subpage, ...(detail ? { detail } : {}) }), [section, subpage, detail]);
  // Bumped on every move to a page, so the page is scrolled to even when it is the one already open.
  const [moved, setMoved] = useState(0);
  // Back and Forward, as in System Settings: every section visited, and where in that list Settings is now.
  const [trail, setTrail] = useState<{ places: Place[]; at: number }>(() => ({ places: [{ section, subpage }], at: 0 }));
  const root = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLUListElement>(null);
  const current = findSection(section);
  const parent = current?.parent ? findSection(current.parent) : undefined;
  const under = sectionsUnder(section, isInstalled).filter((s) => !current?.subpages.some((page) => page.leadsTo === s.id));
  const hits = useMemo(() => searchSettings(query), [query]);
  const View = VIEWS[section];
  // Another section, page or account turns the page: it rises out of a light fade, as System Settings does.
  const shownPage = useRef(`${section}|${subpage}|${detail ?? ''}`);
  useLayoutEffect(() => {
    const now = `${section}|${subpage}|${detail ?? ''}`;
    if (shownPage.current === now) return;
    shownPage.current = now;
    pageIn(content.current);
  }, [section, subpage, detail]);
  useEffect(() => { onTitle?.(query.trim() ? 'Search' : current?.label ?? 'Settings'); }, [onTitle, query, current?.label]);
  // The app sidebar (zone 2), from the shared pieces: search, then the sections under their headings, as in System Settings.
  const nav = (
    <AppSidebar label="Sections">
      <p className="settings-side-title" aria-hidden="true">Settings</p>
      <label className="settings-search">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM10.3 10.3 13.5 13.5" /></svg>
        <input type="search" aria-label="Search settings" title="Search settings (Ctrl+F)" placeholder="Search settings" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery(''); }
          else if (e.key === 'Enter' && hits[0]) go(hits[0].section, hits[0].subpage, hits[0].row, hits[0].detail);
          // Down goes into the results, as in System Settings' search.
          else if (e.key === 'ArrowDown' && hits[0]) { e.preventDefault(); results.current?.querySelector<HTMLElement>('button')?.focus(); }
        }} />
        {!query && <span aria-hidden="true"><KeyCaps keys="Ctrl+F" /></span>}
      </label>
      <nav className="settings-nav" aria-label="Settings sections">
        {[...new Set(SETTINGS.flatMap((item) => item.group ?? []))].map((group) => (
          <SidebarSection key={group} title={group}>
            {SETTINGS.filter((item) => item.group === group).map((item) => (
              // A page under another keeps the one it is under marked.
              <SidebarRow key={item.id} icon={<SectionIcon id={item.id} />} label={item.label} current={item.id === (current?.parent ?? section) && !query.trim()} onSelect={() => openSection(item.id)} />
            ))}
          </SidebarSection>
        ))}
      </nav>
    </AppSidebar>
  );

  useEffect(() => {
    const search = (sidebar ?? root.current)?.querySelector<HTMLElement>('input[type="search"]');
    search?.focus();
    // Ctrl+K gives the keyboard back to where it was as it closes: here it was asked for Settings.
    return afterPaint(() => { if (![sidebar, root.current].some((el) => el?.contains(document.activeElement))) search?.focus(); });
  }, [sidebar]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const search = event.target instanceof HTMLInputElement && event.target.type === 'search' && event.target.closest('.settings-search');
      if (event.key === 'Escape' && !event.defaultPrevented) {
        // While typing, Escape only leaves the field, so a half-filled form is not lost; the next Escape closes.
        if (!search && typingIn(event.target)) { (event.target as HTMLElement).blur(); return; }
        onClose();
      }
      // Ctrl+F finds a setting, as in every settings window.
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.code === 'KeyF') { event.preventDefault(); (sidebar ?? root.current)?.querySelector<HTMLElement>('input[type="search"]')?.focus(); }
    };
    // Alt+Left and Alt+Right go Back and Forward, as in a browser (Command-[ and Command-] too on a Mac); typing keeps
    // the arrows for moving by word. Caught first, so the app under Settings (the Browser's own Back) does not take them too.
    const onArrow = (event: KeyboardEvent) => {
      const arrows = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !typingIn(event.target);
      const brackets = event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && (event.code === 'BracketLeft' || event.code === 'BracketRight');
      if (!arrows && !brackets) return;
      event.preventDefault();
      step(event.key === 'ArrowLeft' || event.code === 'BracketLeft' ? -1 : 1);
    };
    // The mouse's own Back and Forward buttons.
    const onMouse = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      step(event.button === 3 ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onArrow, true);
    window.addEventListener('mouseup', onMouse, true);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keydown', onArrow, true); window.removeEventListener('mouseup', onMouse, true); };
  }); // eslint-disable-line react-hooks/exhaustive-deps -- reads the latest trail
  // Each move lands where it was going: the setting a search found, the page asked for (Appearance's Layout from the
  // View menu), or the top of the section, not wherever the last section had been scrolled to.
  useEffect(() => {
    const find = () => (highlight ? root.current?.querySelector(`[data-setting$=".${highlight}"]`) : null);
    const row = find();
    const first = findSection(section)?.subpages[0]?.id;
    const page = subpage && subpage !== first && root.current?.querySelector(`[data-subpage="${subpage}"]`);
    if (row) row.scrollIntoView({ block: 'center' });
    else if (page) page.scrollIntoView({ block: 'start' });
    else content.current?.scrollTo?.({ top: 0 });
    // A row that loads after the page (a gateway Accounts opened) is scrolled to when it comes, for a moment.
    if (row || !highlight || !root.current || typeof MutationObserver === 'undefined') return;
    const watch = new MutationObserver(() => { const late = find(); if (late) { watch.disconnect(); late.scrollIntoView({ block: 'center' }); } });
    watch.observe(root.current, { childList: true, subtree: true });
    const stop = window.setTimeout(() => watch.disconnect(), 3000);
    return () => { watch.disconnect(); window.clearTimeout(stop); };
  }, [moved]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Shows a place without adding it to Back and Forward. */
  const show = (id: SectionId, sub: string, row?: string, page?: string) => {
    setSection(id);
    setSubpage(sub);
    setDetail(page ?? null);
    setHighlight(row ?? null);
    setQuery('');
    setMoved((n) => n + 1);
  };
  /** Opens a section, at one of its pages and one of its settings when given; Back returns to where it was. */
  const go = (asked: SectionId, askedSub?: string, askedRow?: string, askedOpen?: string) => {
    const { section: id, subpage: sub, row, detail: open } = placeOf(asked, askedSub, askedRow, askedOpen, isInstalled);
    const page = sub ?? findSection(id)?.subpages[0]?.id ?? '';
    setTrail((t) => {
      const here = t.places[t.at];
      if (here && here.section === id && here.subpage === page && here.detail === open) return t;
      const places = [...t.places.slice(0, t.at + 1), { section: id, subpage: page, ...(open ? { detail: open } : {}) }];
      return { places, at: places.length - 1 };
    });
    show(id, page, row, open);
  };
  /** One place back (-1) or forward (1). */
  const step = (by: -1 | 1) => {
    const at = trail.at + by;
    const place = trail.places[at];
    if (!place) return;
    setTrail({ ...trail, at });
    show(place.section, place.subpage, undefined, place.detail);
  };
  const openSection = (id: SectionId) => go(id);
  // The section showing is kept in sight in the Sections list (opened at About from Ctrl+, or a search result, the list
  // showed its top). Only the list's own scroller moves: scrollIntoView would also scroll the panels it sits in.
  useEffect(() => {
    const el = (sidebar ?? root.current)?.querySelector<HTMLElement>('.settings-nav [aria-current="page"]');
    if (!el) return;
    let box: HTMLElement | null = el.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (!box) return;
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.top < b.top) box.scrollTop -= b.top - r.top + 8;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 8;
  }, [section, query, sidebar]);
  // Opened again at another section while it is open (Help › Keyboard Shortcuts, View › Layout), it goes there.
  const asked = useRef(`${initial ?? ''}.${initialSubpage ?? ''}.${initialRow ?? ''}.${initialDetail ?? ''}.${initialKey ?? ''}`);
  useEffect(() => {
    const now = `${initial ?? ''}.${initialSubpage ?? ''}.${initialRow ?? ''}.${initialDetail ?? ''}.${initialKey ?? ''}`;
    if (now === asked.current) return;
    asked.current = now;
    if (initial) go(initial, initialSubpage, initialRow, initialDetail);
  }, [initial, initialSubpage, initialRow, initialDetail, initialKey]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Up and down move through the search results; up from the first goes back to the search field. */
  const stepResults = (e: React.KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = [...(results.current?.querySelectorAll<HTMLElement>('button.hit') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const next = buttons[at + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) next.focus();
    else if (e.key === 'ArrowUp') (sidebar ?? root.current)?.querySelector<HTMLElement>('input[type="search"]')?.focus();
  };
  const split = current?.linksAfter ?? current?.subpages.length;
  const group = (page: SettingsSubpage) => current && (
    <section key={page.id} className="settings-group" aria-label={page.label} data-subpage={page.id}>
    {!page.bare && (current.subpages.length > 1 || page.label !== current.label) && !(page.rows.length === 1 && page.rows[0]!.label === page.label) && <h3 className="settings-group-title">{page.leadsTo ? <button type="button" className="settings-group-link" onClick={() => go(page.leadsTo!)}><span>{page.label}</span><svg className="settings-link-go" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.500 3 7.500 6 4.500 9" /></svg></button> : page.label}</h3>}
    <div className="settings-card"><PageBoundary key={`${section}.${page.id}`}><View subpage={page.id} highlight={highlight} onGo={(id, sub, row) => go(id, sub, row)} onOpen={(next) => { if (next) go(section, page.id, undefined, next); }} {...rest} /></PageBoundary></div>
  </section>
  );
  /** The rows that lead to the pages under this one. */
  const links = current && under.length > 0 && (
    <section className="settings-group" aria-label={`More in ${current.label}`}>
      {current.linksLabel && <h3 className="settings-group-title">{current.linksLabel}</h3>}
      <ul role="list" className="settings-card settings-links">
        {under.map((item) => (
          <li key={item.id}>
            <button type="button" className="settings-link" onClick={() => go(item.id)}>
              <SectionIcon id={item.id} />
              <span className="settings-link-words">
                <span className="srow-title">{item.label}</span>
                <span className="srow-desc">{item.description}</span>
              </span>
              <svg className="settings-link-go" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 3 7.5 6 4.5 9" /></svg>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <section ref={root} className="settings-page" role="region" aria-label="Settings">
      {/* At the page's own corner: Settings has no tool row to put them in. */}
      <ToolbarControls label="Settings">
          <div className="one-group">
            <OneTool tool={{ label: 'Back', title: `Back (${MAC ? 'Cmd+[' : 'Alt+Left'})`, icon: BACK, disabled: trail.at === 0, run: () => step(-1) }} />
            <OneTool tool={{ label: 'Forward', title: `Forward (${MAC ? 'Cmd+]' : 'Alt+Right'})`, icon: FORWARD, disabled: trail.at >= trail.places.length - 1, run: () => step(1) }} />
          </div>
        </ToolbarControls>
      <div className="settings-body">
        {sidebar ? createPortal(nav, sidebar) : ownsNav ? null : nav}
        <div ref={content} className="settings-content">
          <div className="settings-column">
          {query.trim() ? (
            hits.length === 0 ? (
              <p className="srow-empty">No settings match “{query.trim()}”.</p>
            ) : (
              <ul ref={results} className="slist" aria-label="Search results" onKeyDown={stepResults}>
                {hits.map((hit) => (
                  <li key={`${hit.section}.${hit.subpage}.${hit.detail ?? ''}.${hit.row}`}>
                    <button type="button" className="hit" onClick={() => go(hit.section, hit.subpage, hit.row, hit.detail)}>
                      <span className="hit-title">{hit.label}</span>
                      <span className="hit-where">{hit.where}</span>
                      <span className="hit-desc">{hit.description}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            current && detail && (section === 'connections' || section === 'apps') ? (
              // An account's page draws its own crumb and heading: they name the account.
              <PageBoundary key={`account.${detail}`}><View subpage={subpage} highlight={highlight} detail={detail} onOpen={(next) => (next ? go(section, subpage, undefined, next) : step(-1))} onGo={(id, sub, row) => go(id, sub, row)} {...rest} /></PageBoundary>
            ) : current && (
              <>
                {/* The name, one quiet line on what it is for, then each of its pages as a group: a small grey heading over
                    one rounded card of rows. A page under another says which, and leads back to it. */}
                {parent && <p className="settings-crumb"><button type="button" className="settings-up" onClick={() => go(parent.id)}>{parent.label}</button> › {current.label}</p>}
                <h2 className="settings-heading">{current.label}</h2>
                <p className="settings-lede">{current.description}</p>
                {current.subpages.slice(0, split).map(group)}
                {links}
                {current.subpages.slice(split).map(group)}
              </>
            )
          )}
          </div>
        </div>
      </div>
    </section>
  );
}
