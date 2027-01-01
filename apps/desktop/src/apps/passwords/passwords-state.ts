/**
 * Passwords' state (docs/design/new-apps.md): the vaults, the open one's entries (never their passwords), and what is
 * chosen. The host keeps the vault open and locks it after the set time; `mobius:passwords-locked` says so here.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PasswordCheck } from '@mobius/shared';
import type { EntryChange, VaultContents, Vaults } from './passwords-format';

/** `all`, `otp` (entries with one-time codes), `check` (the security check), `bin` (the recycle bin), or a group's id. */
export type PasswordsPlace = 'all' | 'otp' | 'check' | 'bin' | `group:${string}`;

export interface BinnedEntry { id: string; title: string; username: string; url: string; from: string | null }

export interface PasswordsState {
  vaults: Vaults | null;
  contents: VaultContents | null;
  place: PasswordsPlace;
  setPlace(place: PasswordsPlace): void;
  query: string;
  setQuery(query: string): void;
  chosen: string | null;
  setChosen(id: string | null): void;
  message: string;
  setMessage(text: string): void;
  refresh(): Promise<void>;
  unlock(index: number, password: string): Promise<string | null>;
  create(name: string, password: string, withKeyFile?: boolean): Promise<string | null>;
  /** Picks the key file a vault opens with; null forgets it (the password alone again). */
  chooseKeyFile(index: number): Promise<string | null>;
  forgetKeyFile(index: number): Promise<string | null>;
  /** Moves the vault into the synced folder, so the person's Mobius server carries it to their other computers. */
  syncVault(index: number): Promise<void>;
  addVault(): Promise<void>;
  forget(index: number): Promise<void>;
  lock(): Promise<void>;
  save(change: EntryChange): Promise<string | null>;
  remove(id: string): Promise<void>;
  /** The security check of the open vault, by entry id; breach counts kept once looked up until the vault locks. */
  checks: ReadonlyMap<string, PasswordCheck>;
  breachesChecked: boolean;
  checking: boolean;
  checkBreaches(): Promise<void>;
  binned: readonly BinnedEntry[];
  restore(id: string): Promise<void>;
  emptyBin(): Promise<void>;
  addGroup(name: string, parent: string | null): Promise<string | null>;
  setLockMinutes(minutes: number): Promise<void>;
  copy(id: string, field: CopyField): Promise<void>;
  /** What the locked screen starts on: a vault by its place in the list, or making a new one. */
  asked: number | 'new' | null;
  /** Another vault, or a new one: the open one locks, and the locked screen asks for that one's main password. */
  askFor(what: number | 'new'): Promise<void>;
}

/** What Copy takes from the host to the clipboard, without it passing through this page. */
export type CopyField = 'password' | 'username' | 'otp' | 'notes';
const COPIED: Record<CopyField, string> = { password: 'Password', username: 'User name', otp: 'Code', notes: 'Note' };

type Failure = { ok: false; message: string; locked?: boolean };
const failed = (r: unknown): r is Failure => !!r && typeof r === 'object' && (r as { ok?: unknown }).ok === false;

export function usePasswords(active: boolean): PasswordsState {
  const api = window.mobius.passwords;
  const [vaults, setVaults] = useState<Vaults | null>(null);
  const [contents, setContents] = useState<VaultContents | null>(null);
  const [place, setPlace] = useState<PasswordsPlace>('all');
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [checks, setChecks] = useState<ReadonlyMap<string, PasswordCheck>>(new Map());
  const [breachesChecked, setBreachesChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [binned, setBinned] = useState<readonly BinnedEntry[]>([]);
  const breached = useRef<Map<string, number>>(new Map());

  const locked = useCallback(() => {
    setContents(null);
    setChecks(new Map());
    setBinned([]);
    breached.current = new Map();
    setBreachesChecked(false);
    setChosen(null);
    setQuery('');
    setVaults((v) => (v ? { ...v, open: null } : v));
  }, []);

  /** A refused call: a lock clears what is shown; anything else is said. */
  const refused = useCallback((r: Failure) => {
    if (r.locked) locked(); else setMessage(r.message);
  }, [locked]);

  /** The quick check (weak, reused) and the bin, read again after each change; breach counts already found stay. */
  const loadChecks = useCallback(async () => {
    const [check, bin] = await Promise.all([api?.check?.(false), api?.bin?.()]);
    if (check && !failed(check)) setChecks(new Map(check.entries.map((e) => [e.id, breached.current.has(e.id) ? { ...e, breached: breached.current.get(e.id)! } : e])));
    if (bin && !failed(bin)) setBinned(bin.entries);
  }, [api]);

  const load = useCallback(async () => {
    const got = await api?.list();
    if (!got) return;
    if (failed(got)) { refused(got); return; }
    setContents(got);
    void loadChecks();
  }, [api, refused, loadChecks]);

  const checkBreaches = useCallback(async () => {
    setChecking(true);
    const got = await api?.check?.(true);
    setChecking(false);
    if (!got) return;
    if (failed(got)) { refused(got); return; }
    breached.current = new Map(got.entries.map((e) => [e.id, e.breached ?? 0]));
    setChecks(new Map(got.entries.map((e) => [e.id, e])));
    setBreachesChecked(true);
  }, [api, refused]);

  const take = useCallback(async (got: Vaults | Failure | { ok: false; cancelled: true } | undefined): Promise<string | null> => {
    if (!got) return 'Passwords is not available.';
    if ('cancelled' in got) return null;
    if (failed(got)) return got.message;
    setVaults(got);
    if (got.open !== null) await load(); else setContents(null);
    return null;
  }, [load]);

  const refresh = useCallback(async () => { await take(await api?.vaults()); }, [api, take]);

  const started = useRef(false);
  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    void refresh();
  }, [active, refresh]);
  useEffect(() => api?.onLocked(() => locked()), [api, locked]);

  const unlock = useCallback(async (index: number, password: string) => take(await api?.unlock(index, password)), [api, take]);
  const create = useCallback(async (name: string, password: string, withKeyFile = false) => take(await api?.create(name, password, withKeyFile)), [api, take]);
  const chooseKeyFile = useCallback(async (index: number) => take(await api?.chooseKeyFile?.(index)), [api, take]);
  const forgetKeyFile = useCallback(async (index: number) => take(await api?.forgetKeyFile?.(index)), [api, take]);
  const syncVault = useCallback(async (index: number) => { const p = await take(await api?.syncVault?.(index)); setMessage(p ?? 'This vault now syncs with your other computers. It opens there with the same main password.'); }, [api, take]);
  const addVault = useCallback(async () => { const p = await take(await api?.addVault()); if (p) setMessage(p); }, [api, take]);
  const forget = useCallback(async (index: number) => { const p = await take(await api?.forget(index)); if (p) setMessage(p); }, [api, take]);
  const [asked, setAsked] = useState<number | 'new' | null>(null);
  const lock = useCallback(async () => { setAsked(vaults?.open ?? null); await api?.lock(); locked(); }, [api, locked, vaults?.open]);
  const askFor = useCallback(async (what: number | 'new') => { await api?.lock(); locked(); setAsked(what); }, [api, locked]);

  const save = useCallback(async (change: EntryChange): Promise<string | null> => {
    const got = await api?.save(change as Record<string, unknown>);
    if (!got) return null;
    if (failed(got)) { refused(got); return null; }
    await load();
    return got.id;
  }, [api, load, refused]);
  const remove = useCallback(async (id: string) => {
    const got = await api?.remove(id);
    if (failed(got)) { refused(got); return; }
    setChosen(null);
    if (got?.binned) setMessage('Moved to the Recycle bin. Restore it from there.');
    await load();
  }, [api, load, refused]);
  const restore = useCallback(async (id: string) => {
    const got = await api?.restore?.(id);
    if (failed(got)) { refused(got); return; }
    setMessage('Restored.');
    await load();
  }, [api, load, refused]);
  const emptyBin = useCallback(async () => {
    const got = await api?.emptyBin?.();
    if (failed(got)) { refused(got); return; }
    await load();
  }, [api, load, refused]);
  const addGroup = useCallback(async (name: string, parent: string | null) => {
    const got = await api?.addGroup(name, parent);
    if (!got) return null;
    if (failed(got)) { refused(got); return null; }
    await load();
    return got.id;
  }, [api, load, refused]);
  const setLockMinutes = useCallback(async (minutes: number) => { await take((await api?.setLockMinutes(minutes)) as Vaults | undefined); }, [api, take]);
  const copy = useCallback(async (id: string, field: CopyField) => {
    // The host copies notes too; the bridge's type names only the first three.
    const got = await api?.copy(id, field as Exclude<CopyField, 'notes'>);
    if (!got) return;
    if (!got.ok) { setMessage(got.message ?? 'That could not be copied.'); return; }
    const what = COPIED[field];
    setMessage(got.clearsIn ? `${what} copied. It leaves the clipboard in ${got.clearsIn} seconds.` : `${what} copied.`);
  }, [api]);

  return {
    vaults, contents, place, setPlace, query, setQuery, chosen, setChosen, message, setMessage,
    refresh, unlock, create, chooseKeyFile, forgetKeyFile, syncVault, addVault, forget, lock, save, remove, addGroup, setLockMinutes, copy,
    checks, breachesChecked, checking, checkBreaches, binned, restore, emptyBin, asked, askFor,
  };
}
