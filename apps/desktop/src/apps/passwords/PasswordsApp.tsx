/**
 * Passwords (docs/design/new-apps.md, docs/apps/browse-and-find.md#passwords): a vault of your own, in the KeePass
 * format. Locked, it asks for the main password (or makes a vault); open, it lists entries by group with one entry's
 * details beside them. A password is shown only when asked, and copied from the host, never through this page.
 * Mobius has no part here: nothing on this page is sent to it.
 */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import type { PasswordImportRead, PasswordVersion } from '@mobius/shared';
import type { CopyField, PasswordsState } from './passwords-state';
import { openAndSignIn, pageOf } from './passwords-open';
import {
  DEFAULT_GENERATOR, entryTitle, findEntries, generate, groupAndBelow, issueChip, issueRank, issuesOf, siteOf, strengthBits, strengthWords, usedLately,
  type EntryChange, type GeneratorChoice, type PasswordEntry, type PasswordGroup,
} from './passwords-format';
import { onFindKey } from '../../ui/find-box';
import { AppMenu, AppSidebar, BAR_ICONS, barIcon, Button, Checkbox, Confirm, Dialog, OneBarEnd, OneBarTools, OneTool, PointMenu, SidebarRow, SidebarSearch, SidebarSection, ToolbarControls, useListFolded, useNoSide, useOneBar, type BarTool, type MenuEntry } from '../../ui';
import { hueOf } from '../../common/people/Face';
import './passwords-app.css';

export function PasswordsSidebar({ pw }: { pw: PasswordsState }) {
  const [menu, setMenu] = useState<{ x: number; y: number; label: string; entries: MenuEntry[] } | null>(null);
  const noSide = useNoSide();
  const v = pw.vaults;
  const c = pw.contents;
  const vaultMenu = (i: number, name: string) => (e: ReactMouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, label: name, entries: [
      { label: 'Show the file', run: () => void window.mobius.passwords?.showFile(i) },
      ...(v?.vaults[i]?.synced ? [] : [{ label: 'Sync with your other computers', run: () => void pw.syncVault(i) }]),
      { label: 'Take off this list', run: () => void pw.forget(i), separated: true },
    ] });
  };
  const depth = (g: PasswordGroup, all: readonly PasswordGroup[]): number => { let d = 0; let p = g.parent; while (p && d < 8) { d++; p = all.find((x) => x.id === p)?.parent ?? null; } return d; };
  const ordered = useMemo(() => {
    const groups = c?.groups ?? [];
    const out: PasswordGroup[] = [];
    const walk = (parent: string | null) => { for (const g of groups.filter((x) => x.parent === parent).sort((a, b) => a.name.localeCompare(b.name))) { out.push(g); walk(g.id); } };
    walk(null);
    return out;
  }, [c?.groups]);
  return (
    <AppSidebar label="Passwords" className="pw-side">
      {c && <SidebarSearch label="Search passwords" value={pw.query} onChange={pw.setQuery} />}
      {c && (
        <SidebarSection title={c.name}>
          <SidebarRow label="All entries" count={c.entries.length} current={pw.place === 'all'} onSelect={() => pw.setPlace('all')} />
          <SidebarRow label="One-time codes" count={c.entries.filter((e) => e.hasOtp).length} current={pw.place === 'otp'} onSelect={() => pw.setPlace('otp')} />
          {ordered.map((g) => (
            <SidebarRow key={g.id} label={`${'\u2003'.repeat(depth(g, ordered))}${g.name}`} count={c.entries.filter((e) => e.group === g.id).length} current={pw.place === `group:${g.id}`} onSelect={() => pw.setPlace(`group:${g.id}`)} />
          ))}
        </SidebarSection>
      )}
      {c && (
        <SidebarSection title="Keep safe">
          <SidebarRow label="Security check" count={[...pw.checks.values()].filter((k) => issueRank(k) > 0).length} current={pw.place === 'check'} onSelect={() => pw.setPlace('check')} />
          <SidebarRow label="Recycle bin" count={pw.binned.length} current={pw.place === 'bin'} onSelect={() => pw.setPlace('bin')} />
        </SidebarSection>
      )}
      {v && !v.vaults.length && <p className="side-empty">No vaults yet.</p>}
      {!!v?.vaults.length && <SidebarSection title="Vaults">
        {v.vaults.map((vault, i) => (
          <SidebarRow key={vault.path} label={vault.name} sub={`${!vault.there ? 'Not there now' : v.open === i ? 'Open' : 'Locked'}${vault.synced ? ' · Synced' : ''}`} title={vault.path} current={v.open === i} onSelect={() => { if (noSide && v.open !== i) void pw.askFor(i); }} onContextMenu={vaultMenu(i, vault.name)} />
        ))}
      </SidebarSection>}
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.label} entries={menu.entries} onClose={() => setMenu(null)} />}
    </AppSidebar>
  );
}

const LOCK_ICON = barIcon('M7 9V6.500a3 3 0 0 1 6 0V9', <rect x="4.500" y="9" width="11" height="7.500" rx="1.500" />);
const LOCK_CHOICES = [1, 5, 10, 15, 30, 60, 240];

/** The least width, in pixels, the list and a login stand beside each other in. Under it there is one or the other. */
const BESIDE = 760;

/** Whether an element has at least that room, measured on itself: in a split the window says nothing about it. */
function useRoom(least: number): [(node: HTMLElement | null) => void, boolean] {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [roomy, setRoomy] = useState(true);
  useLayoutEffect(() => {
    if (!node) return undefined;
    const measure = () => { if (node.clientWidth) setRoomy(node.clientWidth >= least); };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(measure);
    sizes.observe(node);
    return () => sizes.disconnect();
  }, [node, least]);
  return [setNode, roomy];
}

const PLACE_NAMES = { otp: 'One-time codes', check: 'Weak or used twice', bin: 'Recycle bin' } as const;

export function PasswordsView({ pw }: { pw: PasswordsState }) {
  const one = useOneBar();
  // With the Desk on (docs/design/apps-and-the-desk.md): the list and one login, and what stood in the side bar is under the name.
  const desk = useNoSide() && one;
  const [body, roomy] = useRoom(BESIDE);
  const [finding, setFinding] = useState(false);
  const findBox = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<EntryChange | null>(null);
  const [naming, setNaming] = useState(false);
  const [lockTime, setLockTime] = useState(false);
  const [bringing, setBringing] = useState<PasswordImportRead | null>(null);
  useEffect(() => { if (!pw.message) return undefined; const t = setTimeout(() => pw.setMessage(''), 5000); return () => clearTimeout(t); }, [pw.message, pw]);
  // Locking puts away anything half-written.
  useEffect(() => { if (!pw.contents) setEditing(null); }, [pw.contents]);

  const c = pw.contents;
  const shown = useMemo(() => {
    if (!c) return [];
    const within = pw.place.startsWith('group:') ? groupAndBelow(c.groups, pw.place.slice(6)) : null;
    if (pw.place === 'check') return findEntries(c.entries.filter((e) => issueRank(pw.checks.get(e.id)) > 0), pw.query).sort((a, b) => issueRank(pw.checks.get(b.id)) - issueRank(pw.checks.get(a.id)));
    const list = c.entries.filter((e) => (pw.place === 'otp' ? e.hasOtp : within ? e.group !== null && within.has(e.group) : true));
    return findEntries(list, pw.query);
  }, [c, pw.place, pw.query, pw.checks]);
  const [emptying, setEmptying] = useState(false);
  const picked = c?.entries.find((e) => e.id === pw.chosen) ?? null;
  const sections = useMemo(() => {
    if (!desk || pw.query || pw.place === 'check') return [{ title: null, entries: shown }];
    const { lately, rest } = usedLately(shown);
    if (!lately.length) return [{ title: null, entries: rest }];
    return [{ title: 'Used lately', entries: lately }, ...(rest.length ? [{ title: 'Everything else', entries: rest }] : [])];
  }, [desk, shown, pw.query, pw.place]);
  // Beside the list there is always a login to see. In a small window the list comes first.
  const chosen = picked ?? (desk && roomy ? sections[0]?.entries[0] ?? null : null);
  const alone = desk && !roomy;
  // Finding brings the list back while it lasts, and what a check found stays in sight.
  const folded = useListFolded('passwords', desk && roomy && !finding && !pw.query && pw.place !== 'bin' && pw.place !== 'check' && (chosen !== null || editing !== null));
  const list = useRef<HTMLUListElement>(null);
  const leave = () => {
    const was = pw.chosen;
    pw.setChosen(null);
    setEditing(null);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(was ?? '')}"]`)?.focus());
  };
  const find = () => {
    if (alone) { pw.setChosen(null); setEditing(null); }
    if (pw.place === 'bin') pw.setPlace('all');
    setFinding(true);
    requestAnimationFrame(() => { findBox.current?.focus(); findBox.current?.select(); });
  };
  const findNow = useRef(find);
  findNow.current = find;
  const isOpen = c !== null;
  useEffect(() => (desk && isOpen ? onFindKey(() => document.querySelector('.pw-view'), () => findNow.current()) : undefined), [desk, isOpen]);
  useEffect(() => { if (!isOpen) setFinding(false); }, [isOpen]);
  // What was used since stands in its new place when the person comes back, not while they are looking at the list.
  const { refresh } = pw;
  const wasOpen = useRef(isOpen);
  useEffect(() => { if (desk && wasOpen.current) void refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const newEntry = () => setEditing({ title: '', username: '', password: generate(DEFAULT_GENERATOR), url: '', notes: '', tags: [], group: pw.place.startsWith('group:') ? pw.place.slice(6) : null });

  if (!pw.vaults) return <section className="pw-view" aria-label="Passwords" />;
  if (!c) return <section className="pw-view pw-locked-view" aria-label="Passwords"><LockedScreen pw={pw} />{pw.message && <p className="pw-toast" role="status">{pw.message}</p>}</section>;

  const bringIn = async () => {
    const got = await window.mobius.passwords?.importRead();
    if (!got || 'cancelled' in got) return;
    if (!got.ok) { pw.setMessage(got.message); return; }
    setBringing(got);
  };
  const open = pw.vaults?.open;
  const menu: MenuEntry[] = [
    { label: 'New entry', run: newEntry },
    { label: 'New group…', run: () => setNaming(true) },
    { label: 'Bring in from another app…', run: () => void bringIn() },
    { label: 'Lock after…', run: () => setLockTime(true), separated: true },
    ...(open !== null && open !== undefined && !pw.vaults?.vaults[open]?.synced ? [{ label: 'Sync with your other computers', run: () => void pw.syncVault(open) }] : []),
    { label: 'Show the vault file', run: () => { if (pw.vaults?.open !== null && pw.vaults?.open !== undefined) void window.mobius.passwords?.showFile(pw.vaults.open); } },
    { label: 'Lock', run: () => void pw.lock(), separated: true },
  ];

  const lockTool: BarTool = { label: 'Lock', name: 'Lock the vault', title: 'Lock the vault now', icon: LOCK_ICON, run: () => void pw.lock() };
  const findTool: BarTool = { label: 'Search', name: 'Search passwords', title: 'Search passwords (Ctrl+F)', icon: BAR_ICONS.find, run: find };
  const go = (place: PasswordsState['place']) => () => { pw.setPlace(place); pw.setChosen(null); setEditing(null); };
  const named: MenuEntry[] = [
    ...pw.vaults.vaults.map((vault, i): MenuEntry => ({ label: vault.name, checked: open === i, run: () => { if (open !== i) void pw.askFor(i); } })),
    { label: 'Make a new vault…', run: () => void pw.askFor('new') },
    { label: 'Open a KeePass vault…', run: () => void pw.addVault() },
    { label: 'All logins', checked: pw.place === 'all', run: go('all'), separated: true },
    { label: PLACE_NAMES.otp, checked: pw.place === 'otp', run: go('otp') },
    { label: PLACE_NAMES.check, checked: pw.place === 'check', run: go('check') },
    { label: PLACE_NAMES.bin, checked: pw.place === 'bin', run: go('bin') },
  ];
  const own = menu.filter((m) => !['New entry', 'New group…', 'Lock'].includes(m.label)).map((m, i) => ({ ...m, separated: desk && i === 0 }));
  const placeName = pw.place.startsWith('group:') ? c.groups.find((g) => `group:${g.id}` === pw.place)?.name ?? '' : pw.place === 'all' ? '' : PLACE_NAMES[pw.place as keyof typeof PLACE_NAMES];

  const placeHead = <div className="pw-place"><h3>{placeName}</h3><button type="button" className="pw-text-btn" onClick={go('all')}>All logins</button></div>;

  return (
    <section ref={body} className="pw-view" aria-label={`Passwords: ${c.name}`} data-desk={desk || undefined} data-alone={alone ? (editing || chosen ? 'login' : 'list') : undefined}>
      {desk && <>
        <OneBarTools app="passwords" add={[{ label: 'Entry', run: newEntry }, { label: 'Group…', run: () => setNaming(true) }]} fixed={[findTool]} name={[...named, ...own]}
          tools={[{ label: 'Passwords', entries: [lockTool, findTool].map((t) => ({ label: t.name!, icon: t.icon, run: t.run! })) }]} />
        <OneBarEnd last><OneTool align="end" tool={lockTool} /></OneBarEnd>
      </>}
      {one && !desk && <OneBarTools app="passwords" add={[{ label: 'Entry', run: newEntry }, { label: 'Group…', run: () => setNaming(true) }]}
        fixed={[lockTool]} name={own} />}
      {!one && <>
      <ToolbarControls label="Add">
        <button type="button" className="strip-btn bar-tool-btn" title="Add an entry to this vault" onClick={newEntry}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>Entry</span>
        </button>
        <button type="button" className="strip-btn bar-tool-btn" title="Lock the vault now" onClick={() => void pw.lock()}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="1.5" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg><span>Lock</span>
        </button>
        <button type="button" className="strip-btn bar-tool-btn" title="Bring in sign-ins exported from another password manager (CSV)" onClick={() => void bringIn()}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9M6 8.5 10 12.5l4-4M4 15.5h12" /></svg><span>Bring in</span>
        </button>
      </ToolbarControls>
      <AppMenu label="Passwords" entries={menu} />
      </>}
      {pw.place === 'check' && (
        <div className="pw-check-head" role="region" aria-label="Security check">
          <p>
            {shown.length === 0 ? 'Every password passes: none is weak or used twice' : `${shown.length} ${shown.length === 1 ? 'entry needs' : 'entries need'} a new password`}
            {pw.breachesChecked ? (shown.length === 0 ? ', and none is in a known breach.' : '.') : '. Breaches are not checked yet.'}
          </p>
          <p className="pw-faint">Check for breaches looks each password up in Have I Been Pwned's list of leaked passwords. Only the first 5 characters of a fingerprint of each password are sent; the password, and even its whole fingerprint, never leave this computer.</p>
          <Button kind={pw.breachesChecked ? 'secondary' : 'primary'} disabled={pw.checking} onClick={() => void pw.checkBreaches()}>{pw.checking ? 'Checking…' : pw.breachesChecked ? 'Check again' : 'Check for breaches'}</Button>
        </div>
      )}
      {pw.place === 'bin' ? (
        <div className="pw-body" data-bin>
          <div className="pw-side-list">
          {desk && placeHead}
          <ul className="pw-list" aria-label="Recycle bin">
            {pw.binned.length === 0 && <li className="pw-empty">Deleted entries wait here until you empty the bin.</li>}
            {pw.binned.map((e) => (
              <li key={e.id} className="pw-bin-row">
                <SiteMark name={e.title || siteOf(e.url) || '?'} />
                <span className="pw-row-text"><span className="pw-row-title">{e.title || siteOf(e.url) || 'Untitled'}</span><span className="pw-row-sub">{[e.username, e.from ? `from ${e.from}` : null].filter(Boolean).join(' · ')}</span></span>
                <Button kind="quiet" onClick={() => void pw.restore(e.id)} aria-label={`Restore ${e.title || 'entry'}`}>Restore</Button>
              </li>
            ))}
          </ul>
          </div>
          <div className="pw-detail">
            {pw.binned.length > 0
              ? <div className="pw-bin-side"><p className="pw-faint">Entries in the Recycle bin are not filled in or checked. KeePassXC and other KeePass apps show the same bin.</p><Button onClick={() => setEmptying(true)}>Empty recycle bin</Button></div>
              : <p className="pw-empty pw-pick">The Recycle bin is empty.</p>}
          </div>
          <Confirm open={emptying} title="Empty the Recycle bin?" description={`${pw.binned.length} ${pw.binned.length === 1 ? 'entry is' : 'entries are'} deleted for good, with their history.`} action="Empty recycle bin" permanent onCancel={() => setEmptying(false)} onConfirm={() => { setEmptying(false); void pw.emptyBin(); }} />
        </div>
      ) : (
      <div className="pw-body" data-list-folded={folded || undefined}>
        <div className="pw-side-list">
          {desk && (finding || pw.query) && (
            <input ref={findBox} type="search" className="side-search pw-find" aria-label="Search passwords" placeholder="Search" value={pw.query} onChange={(e) => pw.setQuery(e.target.value)} onBlur={() => { if (!pw.query) setFinding(false); }}
              onKeyDown={(e) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); if (pw.query) pw.setQuery(''); else setFinding(false); }} />
          )}
          {desk && placeName && placeHead}
          <ul ref={list} className="pw-list" aria-label="Entries">
            {shown.length === 0 && <li className="pw-empty">{pw.query ? 'Nothing matches.' : pw.place === 'check' ? 'Nothing needs attention.' : pw.place === 'otp' ? 'No entries with one-time codes.' : 'No entries here yet. Add one with Entry, or Bring in sign-ins exported from another password manager.'}</li>}
            {sections.map((part) => (
              <Fragment key={part.title ?? ''}>
                {part.title && <li className="pw-list-title"><h3>{part.title}</h3></li>}
                {part.entries.map((e) => (
                  <li key={e.id}>
                    <button type="button" className="pw-row" data-id={e.id} aria-current={chosen?.id === e.id || undefined} onClick={() => { pw.setChosen(e.id); setEditing(null); }}>
                      <SiteMark name={entryTitle(e)} />
                      <span className="pw-row-text"><span className="pw-row-title">{entryTitle(e)}</span><span className="pw-row-sub">{e.username || siteOf(e.url)}</span></span>
                      {pw.place === 'check' ? <span className="pw-chip pw-chip-warn" title={issuesOf(pw.checks.get(e.id)).join(' · ')}>{issueChip(pw.checks.get(e.id))}</span> : !desk && e.hasOtp && <span className="pw-chip" title="Has a one-time code">Code</span>}
                    </button>
                  </li>
                ))}
              </Fragment>
            ))}
          </ul>
        </div>
        <div className="pw-detail">
          {alone && (editing || chosen) && <button type="button" className="pw-back" autoFocus={!editing} onClick={leave}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5 7 10l5 5" /></svg>{placeName || c.name}</button>}
          {editing ? <EntryForm pw={pw} start={editing} groups={c.groups} onDone={(id) => { setEditing(null); if (id) pw.setChosen(id); }} />
            : chosen ? <EntryCard key={chosen.id} pw={pw} entry={chosen} groups={c.groups} onEdit={() => setEditing({ id: chosen.id, title: chosen.title, username: chosen.username, url: chosen.url, notes: chosen.notes, tags: chosen.tags, group: chosen.group })} />
            : <p className="pw-empty pw-pick">{pw.place === 'check' ? 'Choose an entry to see what the check found.' : 'Choose an entry to see it.'}</p>}
        </div>
      </div>
      )}
      {pw.message && <p className="pw-toast" role="status">{pw.message}</p>}
      <GroupDialog open={naming} onClose={() => setNaming(false)} pw={pw} />
      <LockDialog open={lockTime} onClose={() => setLockTime(false)} pw={pw} />
      {bringing && <ImportDialog read={bringing} pw={pw} onClose={() => setBringing(null)} />}
    </section>
  );
}

/** A site's mark: its first letter on a colour of its own. Its real icon is not fetched, so no site learns what is kept here. */
function SiteMark({ name, big = false }: { name: string; big?: boolean }) {
  return <span className={big ? 'pw-mark pw-mark-big' : 'pw-mark'} aria-hidden="true" style={{ '--hue': hueOf(name) } as CSSProperties}>{name.slice(0, 1).toUpperCase()}</span>;
}

/** A shown password with its digits and symbols coloured, so an l is not taken for a 1. */
function Spelled({ text }: { text: string }) {
  return <>{[...text].map((ch, i) => <span key={i} data-ch={/\p{L}/u.test(ch) ? undefined : /\d/.test(ch) ? 'digit' : 'symbol'}>{ch}</span>)}</>;
}

function LockedScreen({ pw }: { pw: PasswordsState }) {
  const vaults = pw.vaults!.vaults;
  const start = typeof pw.asked === 'number' && pw.asked < vaults.length ? pw.asked : 0;
  const [making, setMaking] = useState(vaults.length === 0 || pw.asked === 'new');
  const [which, setWhich] = useState(start);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [name, setName] = useState('Passwords');
  const [withKey, setWithKey] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A key file is asked about only once the password alone did not open it, or its key file was taken away.
  const [tried, setTried] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { setMaking(vaults.length === 0 || pw.asked === 'new'); if (typeof pw.asked === 'number') setWhich(start); }, [vaults.length, pw.asked, start]);
  useEffect(() => { setPassword(''); setAgain(''); setProblem(null); field.current?.focus(); }, [making]);
  const bits = strengthBits(password);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (making) {
      if (password !== again) { setProblem('The two passwords are not the same.'); return; }
      if (password.length < 8) { setProblem('Use at least 8 characters; a few words together is easiest to remember.'); return; }
    }
    setBusy(true);
    const p = making ? await pw.create(name, password, withKey) : await pw.unlock(which, password);
    setBusy(false);
    setPassword('');
    setAgain('');
    setProblem(p);
    if (p) { setTried(true); field.current?.focus(); }
  };

  return (
    <form className="pw-lock" data-making={making || undefined} data-wrong={!!problem || undefined} data-busy={busy || undefined} onSubmit={(e) => void submit(e)} aria-label={making ? 'Make a vault' : 'Unlock'}>
      <span className="pw-lock-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path className="pw-shackle" d="M7 9.5V6.5a3 3 0 0 1 6 0v3" /><rect x="4.5" y="9" width="11" height="8" rx="1.5" /></svg></span>
      {making ? (
        <>
          <h2>Make a vault</h2>
          <p className="pw-faint">One main password opens it. Nobody can get it back for you, Mobius included, so choose one you will remember.</p>
          <label className="pw-field"><span>Name</span><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
          <label className="pw-field"><span>Main password</span><input ref={field} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          {password && <Strength bits={bits} />}
          <label className="pw-field"><span>Again</span><input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></label>
          <Checkbox label="Also lock it with a key file (kept apart, on a USB stick say)" checked={withKey} onChange={setWithKey} />
          {withKey && <p className="pw-faint">You choose where the key file goes. Without it, the vault cannot be opened, even with the password, so keep a copy somewhere safe.</p>}
        </>
      ) : (
        <>
          <h2>{vaults[which]?.name ?? 'Vault'} is locked</h2>
          {vaults.length > 1 && (
            <label className="pw-field"><span>Vault</span>
              <select value={which} onChange={(e) => { setWhich(Number(e.target.value)); setProblem(null); }}>{vaults.map((v, i) => <option key={v.path} value={i}>{v.name}</option>)}</select>
            </label>
          )}
          <label className="pw-field pw-main"><span>Main password</span><input ref={field} autoFocus placeholder="Main password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <div className="pw-keyfile" role="group" aria-label="Key file">
            {vaults[which]?.keyFile ? (
              <>
                <span className="pw-keyfile-name" data-missing={vaults[which]?.keyFileThere === false || undefined}>
                  Key file: {vaults[which]!.keyFile}{vaults[which]?.keyFileThere === false ? ' (not there now)' : ''}
                </span>
                <button type="button" className="pw-link" onClick={() => void pw.chooseKeyFile(which).then(setProblem)}>Change…</button>
                <button type="button" className="pw-link" onClick={() => { setTried(true); void pw.forgetKeyFile(which).then(setProblem); }}>None</button>
              </>
            ) : tried && <button type="button" className="pw-link" onClick={() => void pw.chooseKeyFile(which).then(setProblem)}>It needs a key file too…</button>}
          </div>
        </>
      )}
      {problem && <p className="pw-problem" role="alert">{problem}</p>}
      <button type="submit" className="btn primary" disabled={busy || !password}>{busy ? (making ? 'Making…' : 'Opening…') : making ? 'Make vault' : 'Unlock'}</button>
      <div className="pw-lock-more">
        {vaults.length > 0 && <button type="button" className="pw-link" onClick={() => setMaking(!making)}>{making ? 'Open a vault instead' : 'Make a new vault'}</button>}
        <button type="button" className="pw-link" onClick={() => void pw.addVault()}>Open a KeePass vault…</button>
      </div>
    </form>
  );
}

function Strength({ bits }: { bits: number }) {
  const words = strengthWords(bits);
  return (
    <div className="pw-strength" data-strength={words}>
      <meter min={0} max={100} low={45} high={64} optimum={100} value={Math.min(bits, 100)} aria-label="Strength" />
      <span>{words}</span>
    </div>
  );
}

function CopyButton({ label, onCopy }: { label: string; onCopy: () => void }) {
  return (
    <button type="button" className="pw-icon-btn" aria-label={label} title={label} onClick={onCopy}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="7" width="9" height="10" rx="1.5" /><path d="M4 13V4.5A1.5 1.5 0 0 1 5.5 3H13" /></svg>
    </button>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="pw-row-field"><dt>{label}</dt><dd>{children}</dd></div>;
}

/** One line of a login with the Desk on: what it is over what it says, and what can be done with it at the end. */
function Line({ label, acts, children }: { label: string; acts?: ReactNode; children: ReactNode }) {
  return <div className="pw-line"><dt>{label}</dt><dd><span className="pw-value">{children}</span>{acts}</dd></div>;
}

function EntryCard({ pw, entry, groups, onEdit }: { pw: PasswordsState; entry: PasswordEntry; groups: readonly PasswordGroup[]; onEdit: () => void }) {
  const [shown, setShown] = useState<string | null>(null);
  // Shown passwords go away again on their own.
  useEffect(() => { if (shown === null) return undefined; const t = setTimeout(() => setShown(null), 20_000); return () => clearTimeout(t); }, [shown]);
  const reveal = async () => {
    if (shown !== null) { setShown(null); return; }
    const got = await window.mobius.passwords?.reveal(entry.id);
    if (got && 'password' in got) setShown(got.password); else if (got) pw.setMessage(got.message);
  };
  const group = groups.find((g) => g.id === entry.group);
  const desk = useNoSide();
  const page = pageOf(entry.url);
  const signIn = async () => { if (page && !(await openAndSignIn(entry.id, page))) pw.setMessage('The page could not be opened.'); };
  const findings = issuesOf(pw.checks.get(entry.id));
  const secret = (
    <span className="pw-value pw-secret" aria-label={shown === null ? 'Hidden password' : 'Password'}>{shown === null ? '••••••••••••' : <Spelled text={shown} />}</span>
  );
  const about = findings.length > 0 && (
    <p className="pw-findings" role="note"><strong>{findings.join(' · ')}.</strong> Change it on the site, then here with Edit (a strong one is made for you).</p>
  );
  const changed = entry.modified && new Date(entry.modified).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const history = window.mobius.passwords?.history && <EntryHistory key={`${entry.id} ${entry.modified ?? ''}`} pw={pw} entry={entry} />;
  const foot = <div className="pw-card-foot"><Button kind="quiet" onClick={() => void pw.remove(entry.id)}>Delete entry</Button></div>;
  if (desk) {
    const copy = (label: string, field: CopyField) => <button type="button" className="pw-pill" aria-label={label} onClick={() => void pw.copy(entry.id, field)}>Copy</button>;
    return (
      <article className="pw-card pw-login" aria-label={entryTitle(entry)}>
        <header className="pw-card-head">
          <SiteMark name={entryTitle(entry)} big />
          <div><h2>{entryTitle(entry)}</h2><p className="pw-faint">{[siteOf(entry.url), group?.name].filter(Boolean).join(' · ')}</p></div>
        </header>
        <div className="pw-login-do">
          {page && <button type="button" className="pw-main-btn" title="Opens the page and fills in what is saved here. You press Sign in there." onClick={() => void signIn()}>Open and sign in</button>}
          <button type="button" className="pw-pill" onClick={onEdit}>Edit</button>
        </div>
        {about}
        <dl className="pw-lines">
          {entry.username && <Line label="User name" acts={copy('Copy user name', 'username')}>{entry.username}</Line>}
          {entry.hasPassword && (
            <Line label="Password" acts={<><button type="button" className="pw-pill" onClick={() => void reveal()}>{shown === null ? 'Show' : 'Hide'}</button>{copy('Copy password', 'password')}</>}>{secret}</Line>
          )}
          {entry.hasOtp && <Line label="Code" acts={copy('Copy code', 'otp')}><OtpCode pw={pw} id={entry.id} plain /></Line>}
          {entry.notes && <Line label="Note" acts={copy('Copy note', 'notes')}><span className="pw-notes">{entry.notes}</span></Line>}
          {entry.url && <Line label="Website">{entry.url}</Line>}
          {entry.tags.length > 0 && <Line label="Tags">{entry.tags.join(', ')}</Line>}
        </dl>
        <div className="pw-login-end">
          {changed && <p className="pw-faint">Changed {changed}</p>}
          {history}
          {foot}
        </div>
      </article>
    );
  }
  return (
    <article className="pw-card" aria-label={entryTitle(entry)}>
      <header className="pw-card-head">
        <SiteMark name={entryTitle(entry)} big />
        <div><h2>{entryTitle(entry)}</h2><p className="pw-faint">{[siteOf(entry.url), group?.name].filter(Boolean).join(' · ')}</p></div>
        <Button onClick={onEdit}>Edit</Button>
      </header>
      {about}
      {entry.hasOtp && <div className="pw-code"><OtpCode pw={pw} id={entry.id} /></div>}
      <dl className="pw-fields">
        {entry.username && <Row label="User name"><span className="pw-value">{entry.username}</span><CopyButton label="Copy user name" onCopy={() => void pw.copy(entry.id, 'username')} /></Row>}
        {entry.hasPassword && (
          <Row label="Password">
            {secret}
            <button type="button" className="pw-text-btn" onClick={() => void reveal()}>{shown === null ? 'Show' : 'Hide'}</button>
            <CopyButton label="Copy password" onCopy={() => void pw.copy(entry.id, 'password')} />
          </Row>
        )}
        {entry.url && <Row label="Website"><span className="pw-value">{entry.url}</span></Row>}
        {entry.notes && <Row label="Notes"><span className="pw-value pw-notes">{entry.notes}</span></Row>}
        {entry.tags.length > 0 && <Row label="Tags"><span className="pw-value">{entry.tags.join(', ')}</span></Row>}
        {changed && <Row label="Changed"><span className="pw-value pw-faint">{changed}</span></Row>}
      </dl>
      {history}
      {foot}
    </article>
  );
}

/** An entry's earlier versions, asked for when the person opens them: when each was made, what changed, and an old
 * password shown on Show (and hidden again on its own). */
function EntryHistory({ pw, entry }: { pw: PasswordsState; entry: PasswordEntry }) {
  const [versions, setVersions] = useState<PasswordVersion[] | null>(null);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<{ index: number; password: string } | null>(null);
  useEffect(() => { if (!shown) return undefined; const t = setTimeout(() => setShown(null), 20_000); return () => clearTimeout(t); }, [shown]);
  const toggle = async () => {
    if (open) { setOpen(false); setShown(null); return; }
    const got = await window.mobius.passwords?.history?.(entry.id);
    if (got && 'versions' in got) { setVersions(got.versions); setOpen(true); } else if (got && 'message' in got) pw.setMessage(got.message);
  };
  const show = async (index: number) => {
    if (shown?.index === index) { setShown(null); return; }
    const got = await window.mobius.passwords?.revealOld?.(entry.id, index);
    if (got && 'password' in got) setShown({ index, password: got.password }); else if (got) pw.setMessage(got.message);
  };
  const date = (at: string | null) => (at ? new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Unknown date');
  return (
    <section className="pw-history" aria-label="Earlier versions">
      <button type="button" className="pw-text-btn" aria-expanded={open} onClick={() => void toggle()}>{open ? 'Hide earlier versions' : 'Earlier versions'}</button>
      {open && versions && (versions.length === 0 ? <p className="pw-faint">No earlier versions. One is kept each time this entry changes.</p> : (
        <ol className="pw-versions">
          {versions.map((v) => {
            const was = [v.title !== entry.title && v.title && `Title ${v.title}`, v.username !== entry.username && v.username && `User ${v.username}`, v.url !== entry.url && v.url && `Site ${v.url}`].filter(Boolean).join(' · ');
            return (
              <li key={v.index} className="pw-version">
                <span className="pw-version-when">{date(v.modified)}{v.passwordChanged && <span className="pw-tag">Password changed after</span>}{was && <small className="pw-faint">{was}</small>}</span>
                {v.hasPassword && <>
                  <span className="pw-value pw-secret" aria-label={shown?.index === v.index ? 'Old password' : 'Hidden old password'}>{shown?.index === v.index ? <Spelled text={shown.password} /> : '••••••••'}</span>
                  <button type="button" className="pw-text-btn" aria-label={`${shown?.index === v.index ? 'Hide' : 'Show'} the password from ${date(v.modified)}`} onClick={() => void show(v.index)}>{shown?.index === v.index ? 'Hide' : 'Show'}</button>
                </>}
              </li>
            );
          })}
        </ol>
      ))}
    </section>
  );
}

function OtpCode({ pw, id, plain = false }: { pw: PasswordsState; id: string; /** The code and its seconds in words, for a line that has a Copy of its own. */ plain?: boolean }) {
  const [code, setCode] = useState<{ code: string; until: number; period: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    const get = async () => {
      const got = await window.mobius.passwords?.otp(id);
      if (!live) return;
      if (got && 'code' in got) {
        setCode({ code: got.code, until: Date.now() + got.left * 1000, period: got.period });
        timer = window.setTimeout(() => void get(), Math.max(1, got.left) * 1000 + 50);
      } else if (got && 'message' in got) pw.setMessage(got.message);
    };
    void get();
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { live = false; window.clearTimeout(timer); window.clearInterval(tick); };
  }, [id, pw]);
  if (!code) return <span className="pw-faint">…</span>;
  const left = Math.max(0, Math.ceil((code.until - now) / 1000));
  const words = `${left} ${left === 1 ? 'second' : 'seconds'} left`;
  if (plain) return <><span className="pw-otp" aria-label="Code">{code.code.replace(/^(\d{3})(\d{3})$/, '$1 $2')}</span><span className="pw-otp-words">{words}</span></>;
  return (
    <>
      <span className="pw-value pw-otp" aria-label="Code">{code.code.replace(/^(\d{3})(\d{3})$/, '$1 $2')}</span>
      <span className="pw-otp-left" title={`${left} seconds left`} aria-label={`${left} seconds left`} style={{ '--left': left / code.period } as React.CSSProperties}>{left}</span>
      <CopyButton label="Copy code" onCopy={() => void pw.copy(id, 'otp')} />
    </>
  );
}

function EntryForm({ pw, start, groups, onDone }: { pw: PasswordsState; start: EntryChange; groups: readonly PasswordGroup[]; onDone: (id: string | null) => void }) {
  const [draft, setDraft] = useState<EntryChange>(start);
  const [tags, setTags] = useState((start.tags ?? []).join(', '));
  const [gen, setGen] = useState<GeneratorChoice>(DEFAULT_GENERATOR);
  const [showGen, setShowGen] = useState(!start.id);
  const [visible, setVisible] = useState(!start.id);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof EntryChange) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const regenerate = (choice = gen) => { setGen(choice); setDraft((d) => ({ ...d, password: generate(choice) })); setVisible(true); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const change: EntryChange = { ...draft, tags: tags.split(',').map((t) => t.trim()).filter(Boolean) };
    // Editing: an untouched password field keeps the password.
    if (start.id && !change.password) delete change.password;
    if (change.otp === undefined || (start.id && change.otp === '' && start.otp === undefined)) delete change.otp;
    const id = await pw.save(change);
    setBusy(false);
    if (id) onDone(id);
  };
  const bits = strengthBits(draft.password ?? '');
  return (
    <form className="pw-card pw-form" aria-label={start.id ? 'Edit entry' : 'New entry'} onSubmit={(e) => void submit(e)}>
      <h2>{start.id ? 'Edit entry' : 'New entry'}</h2>
      <label className="pw-field"><span>Title</span><input autoFocus value={draft.title ?? ''} onChange={set('title')} placeholder="Bank" /></label>
      <label className="pw-field"><span>User name</span><input value={draft.username ?? ''} onChange={set('username')} autoComplete="off" /></label>
      <div className="pw-field">
        <label htmlFor="pw-password">Password</label>
        <div className="pw-inline">
          <input id="pw-password" type={visible ? 'text' : 'password'} autoComplete="new-password" value={draft.password ?? ''} placeholder={start.id ? 'Unchanged' : ''} onChange={set('password')} spellCheck={false} />
          <button type="button" className="pw-text-btn" onClick={() => setVisible(!visible)}>{visible ? 'Hide' : 'Show'}</button>
          <button type="button" className="pw-text-btn" onClick={() => { setShowGen(true); regenerate(); }}>Generate</button>
        </div>
        {draft.password && <Strength bits={bits} />}
      </div>
      {showGen && (
        <fieldset className="pw-gen">
          <legend>Generator</legend>
          <div className="pw-inline">
            <label><input type="radio" name="pw-kind" checked={gen.kind === 'characters'} onChange={() => regenerate({ ...gen, kind: 'characters', length: 20 })} /> Characters</label>
            <label><input type="radio" name="pw-kind" checked={gen.kind === 'words'} onChange={() => regenerate({ ...gen, kind: 'words', length: 6 })} /> Words</label>
          </div>
          <label className="pw-inline">Length <input type="range" min={gen.kind === 'words' ? 3 : 8} max={gen.kind === 'words' ? 12 : 64} value={gen.length} onChange={(e) => regenerate({ ...gen, length: Number(e.target.value) })} aria-label="Length" /> <span>{gen.length}</span></label>
          <div className="pw-inline">
            <label><input type="checkbox" checked={gen.digits} onChange={(e) => regenerate({ ...gen, digits: e.target.checked })} /> Digits</label>
            <label><input type="checkbox" checked={gen.symbols} onChange={(e) => regenerate({ ...gen, symbols: e.target.checked })} /> {gen.kind === 'words' ? 'Dashes' : 'Symbols'}</label>
          </div>
        </fieldset>
      )}
      <label className="pw-field"><span>Website</span><input value={draft.url ?? ''} onChange={set('url')} placeholder="https://" /></label>
      <label className="pw-field"><span>One-time code</span><input value={draft.otp ?? ''} onChange={set('otp')} placeholder={start.id ? 'Unchanged (paste a new setup key to change it)' : 'The setup key or otpauth:// address, if the site gives one'} autoComplete="off" spellCheck={false} /></label>
      <label className="pw-field"><span>Group</span>
        <select value={draft.group ?? ''} onChange={(e) => setDraft((d) => ({ ...d, group: e.target.value || null }))}>
          <option value="">(Top of the vault)</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </label>
      <label className="pw-field"><span>Tags</span><input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="work, shared" /></label>
      <label className="pw-field"><span>Notes</span><textarea rows={3} value={draft.notes ?? ''} onChange={set('notes')} /></label>
      <div className="pw-actions"><Button onClick={() => onDone(null)}>Cancel</Button><button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
    </form>
  );
}

function GroupDialog({ open, onClose, pw }: { open: boolean; onClose: () => void; pw: PasswordsState }) {
  const [name, setName] = useState('');
  useEffect(() => { if (open) setName(''); }, [open]);
  const parent = pw.place.startsWith('group:') ? pw.place.slice(6) : null;
  const make = async () => { if (!name.trim()) return; const id = await pw.addGroup(name.trim(), parent); onClose(); if (id) pw.setPlace(`group:${id}`); };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }} title="New group" description={parent ? 'It goes inside the group that is open.' : undefined}
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!name.trim()} onClick={() => void make()}>Make group</Button></>}>
      <label className="pw-field"><span>Name</span><input autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void make(); } }} /></label>
    </Dialog>
  );
}

function LockDialog({ open, onClose, pw }: { open: boolean; onClose: () => void; pw: PasswordsState }) {
  const minutes = pw.vaults?.lockMinutes ?? 10;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }} title="Lock after" description="The vault locks by itself when it has not been used for this long, and always when Mobius quits."
      actions={<Button kind="primary" onClick={onClose}>Done</Button>}>
      <label className="pw-field"><span>Lock after</span>
        <select value={minutes} onChange={(e) => void pw.setLockMinutes(Number(e.target.value))}>
          {LOCK_CHOICES.map((m) => <option key={m} value={m}>{m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : `${m / 60} hour${m === 60 ? '' : 's'}`}</option>)}
        </select>
      </label>
    </Dialog>
  );
}

/**
 * Bringing in another password manager's export: the host has read the list; this shows what is in it (never a
 * password), brings it in on the person's word, then offers to delete the file, which holds every password in plain text.
 */
function ImportDialog({ read, pw, onClose }: { read: PasswordImportRead; pw: PasswordsState; onClose: () => void }) {
  const [done, setDone] = useState<{ added: number; group: string; codesLeftOut: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);
  const api = window.mobius.passwords;
  const cancel = () => { if (!done) void api?.importCancel(); onClose(); };
  const bring = async () => {
    setBusy(true);
    const got = await api?.importApply();
    setBusy(false);
    if (!got) return;
    if (!got.ok) { setProblem(got.message); return; }
    setDone(got);
    await pw.refresh();
    pw.setPlace(`group:${got.group}`);
  };
  const remove = async () => {
    const got = await api?.removeList();
    if (got && !got.ok) { setProblem(got.message); return; }
    setDeleted(true);
  };
  const already = read.count - read.new;
  const from = read.source.startsWith('a ') ? 'the list' : read.source;
  if (done) {
    return (
      <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={`${done.added} ${done.added === 1 ? 'entry' : 'entries'} brought in`}
        description={`They are in the group From ${from.replace(/^the list$/, 'password list')}.${done.codesLeftOut ? ` ${done.codesLeftOut} one-time code${done.codesLeftOut === 1 ? ' was' : 's were'} not in a form this vault can use, and ${done.codesLeftOut === 1 ? 'was' : 'were'} left out.` : ''}`}
        actions={deleted ? <Button kind="primary" onClick={onClose}>Done</Button> : <><Button onClick={onClose}>Keep the file</Button><Button kind="primary" onClick={() => void remove()}>Delete {read.file}</Button></>}>
        <p className="pw-import-warn">{deleted ? `${read.file} is deleted.` : `${read.file} holds every password in plain text, for anyone who opens it. Now that they are in the vault, it is safest to delete it.`}</p>
        {problem && <p className="pw-problem" role="alert">{problem}</p>}
      </Dialog>
    );
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o) cancel(); }} wide title={`Bring in ${read.file}`}
      description={`A list from ${from}. Each comes in with its password and one-time code; only the names are shown here.`}
      actions={<><Button onClick={cancel}>Cancel</Button><Button kind="primary" disabled={busy || read.new === 0} onClick={() => void bring()}>{`Bring in ${read.new}`}</Button></>}>
      <p className="pw-import-count" role="status">{`${read.new} to bring in${already ? ` · ${already} already in this vault` : ''}`}</p>
      <div className="pw-import-scroll">
        <table className="pw-import-table" aria-label="What comes in">
          <thead><tr><th>Title</th><th>User name</th><th>Site</th><th>Folder</th></tr></thead>
          <tbody>
            {read.rows.map((r, i) => (
              <tr key={i} data-already={r.already || undefined}>
                <td>{r.title}{r.hasOtp && <span className="pw-chip">Code</span>}</td>
                <td>{r.username}</td>
                <td>{siteOf(r.url)}</td>
                <td>{r.already ? 'Already here' : r.folder}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {read.count > read.rows.length && <p className="pw-import-count">{`And ${read.count - read.rows.length} more.`}</p>}
      </div>
      {problem && <p className="pw-problem" role="alert">{problem}</p>}
    </Dialog>
  );
}
