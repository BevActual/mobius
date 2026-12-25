// Seeing each other work where a file is no text (docs/design/mobius-server.md, "Sharing", 3c): Whiteboard, Design,
// Sheets and Slides. Each app says where this person is (a Place) and draws where the others are; what they share is
// here: the room of one open file, the initials in the bar, the pointers and the outlines. With nobody else in the
// file nothing is drawn and no pointer is sent.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react';
import type { SharedPresence } from '@mobius/shared';
import { QUIET_AFTER, SAY_EVERY, myName } from './shared-presence';
import { OneBarEnd } from './ui';
import './shared-people.css';

/** Where someone is in a file, in the app's own words. */
export interface Place {
  /** The part of the file shown: a design's page, a sheet, a slide's number. */
  on?: string;
  /** The things chosen, by id. */
  ids?: readonly string[];
  /** The cells chosen: first row and column, last row and column. */
  cells?: readonly [number, number, number, number];
  /** The pointer, on the canvas. */
  at?: readonly [number, number];
}
export interface Person extends Place { session: string; name: string; color: string }

/** More chosen than this is shown as this many; the word stays small enough to pass on (`PLACE_MOST`, presence.rs). */
const MOST_IDS = 24;
const PLACE_MOST = 800;
/** How often a pointer on the move is told, at most. */
const EVERY = 120;

const text = (v: unknown): v is string => typeof v === 'string' && v.length < 200;
const numbers = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));

/** A place as it goes to the others. */
export function writePlace(p: Place): string {
  for (let most = Math.min(MOST_IDS, p.ids?.length ?? 0); ; most = Math.floor(most / 2)) {
    const said = JSON.stringify({ ...(p.on !== undefined ? { on: p.on } : {}), ...(most ? { ids: p.ids!.slice(0, most) } : {}), ...(p.cells ? { cells: p.cells } : {}), ...(p.at ? { at: p.at.map(Math.round) } : {}) });
    if (new TextEncoder().encode(said).length <= PLACE_MOST) return said;
    if (most === 0) return '{}';
  }
}

/** A place as another computer said it: only what has the right shape. */
export function readPlace(said: string | null | undefined): Place {
  let v: unknown;
  try { v = JSON.parse(said || '{}'); } catch { return {}; }
  if (!v || typeof v !== 'object') return {};
  const { on, ids, cells, at } = v as Record<string, unknown>;
  return {
    ...(text(on) ? { on } : {}),
    ...(Array.isArray(ids) ? { ids: ids.filter(text).slice(0, MOST_IDS) } : {}),
    ...(numbers(cells, 4) ? { cells: cells as unknown as [number, number, number, number] } : {}),
    ...(numbers(at, 2) ? { at: at as unknown as [number, number] } : {}),
  };
}

/** Who is in the file now: the newest word from each, none gone quiet, by name. */
export function peopleIn(heard: readonly SharedPresence[], path: string, now = Date.now()): Person[] {
  const newest = new Map<string, SharedPresence>();
  for (const p of heard) { const had = newest.get(p.session); if (!had || p.at >= had.at) newest.set(p.session, p); }
  return [...newest.values()].filter((p) => p.path === path && now - p.at < QUIET_AFTER)
    .sort((a, b) => a.name.localeCompare(b.name) || a.session.localeCompare(b.session))
    .map((p) => ({ ...readPlace(p.place), session: p.session, name: p.name, color: p.color }));
}

/** One open file and the others in it. Kept out of the app's state, so another person's pointer redraws only itself. */
export class Room {
  people: readonly Person[] = [];
  private seen = '[]';
  private heard: SharedPresence[] = [];
  private listeners = new Set<() => void>();
  private place: Place = {};
  private point: readonly [number, number] | undefined;
  private said = '';
  private lastSaid = 0;
  private timer: number | null = null;
  /** Whether the file is in a shared folder, as the host answered last. */
  private shared = true;

  constructor(private readonly path: string) {}

  readonly subscribe = (f: () => void): (() => void) => { this.listeners.add(f); return () => this.listeners.delete(f); };
  readonly now = (): readonly Person[] => this.people;

  /** Listens and says where this person is until the answer is called. */
  enter(): () => void {
    const api = window.mobius?.serverSync;
    if (!api?.present || !api.onPresence) return () => undefined;
    const off = api.onPresence((p) => {
      // By this computer's clock: another's can be minutes off, and that is not being quiet.
      this.heard = [...this.heard.filter((h) => h.session !== p.session), { ...p, at: Date.now() }];
      const before = new Set(this.people.map((x) => x.session));
      this.look();
      // Someone just came: they hear at once who is here already.
      if (this.people.some((x) => !before.has(x.session))) this.say(true);
    });
    const tick = window.setInterval(() => { this.look(); this.say(true); }, SAY_EVERY);
    this.say(true);
    return () => {
      off();
      window.clearInterval(tick);
      if (this.timer !== null) { window.clearTimeout(this.timer); this.timer = null; }
      this.heard = [];
      this.look();
      // In the folder, not in a file of it: the others stop showing this person here.
      if (this.shared) void api.present?.(this.path.split('/').slice(0, -1).join('/'), 0, 0, myName()).catch(() => undefined);
    };
  }

  /** What is shown and chosen here. */
  put(place: Place): void { this.place = place; this.say(); }
  /** Where the pointer is on the canvas, or that it left. It is told only while someone is there to see it. */
  readonly move = (x?: number, y?: number): void => {
    this.point = x === undefined || y === undefined ? undefined : [x, y];
    if (this.people.length) this.say();
  };

  private look(): void {
    const people = peopleIn(this.heard, this.path);
    const seen = JSON.stringify(people);
    if (seen === this.seen) return;
    this.seen = seen;
    this.people = people;
    this.listeners.forEach((f) => f());
  }

  /** `again`: although nothing changed, and to a folder that was not shared last time. */
  private say(again = false): void {
    if (!again && !this.shared) return;
    if (again) this.said = '';
    if (this.timer !== null) return;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      const place = writePlace({ ...this.place, ...(this.point && this.people.length ? { at: this.point } : {}) });
      if (place === this.said) return;
      this.said = place;
      this.lastSaid = Date.now();
      void window.mobius.serverSync?.present?.(this.path, 0, 0, myName(), place).then((r) => { this.shared = 'shared' in r && r.shared; }).catch(() => undefined);
    }, Math.max(0, EVERY - (Date.now() - this.lastSaid)));
  }
}

const NOBODY: readonly Person[] = [];
const nobody = () => NOBODY;
/** The room of the open file. `path` is its workspace path. */
export function useRoom(path: string | null, place: Place): Room | null {
  const room = useMemo(() => (path ? new Room(path) : null), [path]);
  // Before entering, so the first word already says where; again whenever it changes.
  const said = writePlace(place);
  useEffect(() => { room?.put(readPlace(said)); }, [room, said]);
  useEffect(() => room?.enter(), [room]);
  return room;
}
export function usePeople(room: Room | null): readonly Person[] {
  return useSyncExternalStore(room ? room.subscribe : () => () => undefined, room ? room.now : nobody, room ? room.now : nobody);
}

const who = (p: Person): CSSProperties => ({ '--who': p.color }) as CSSProperties;
const initial = (name: string) => ([...name.trim()][0] ?? '?').toUpperCase();

/** One person's initial on their colour: in the bar, on a sheet's tab, on a slide in the list. */
export function Initial({ person, says }: { person: Person; says?: string }) {
  return <span className="who-initial" style={who(person)} role="img" aria-label={says ?? `${person.name} is here`} title={says ?? person.name}>{initial(person.name)}</span>;
}

/** Shown in the bar one by one up to this many; past it the last says how many more. */
const IN_BAR = 4;
/** Who else is in the file, first at the bar's right end; a press goes to where they are. Nothing when alone. */
export function HereNow({ room, onGo }: { room: Room | null; onGo: (p: Person) => void }) {
  const people = usePeople(room);
  if (!people.length) return null;
  const shown = people.length > IN_BAR ? people.slice(0, IN_BAR - 1) : people;
  const more = people.slice(shown.length);
  return (
    <OneBarEnd>
      <span className="who-here" role="group" aria-label="Here now">
        {shown.map((p) => <button key={p.session} type="button" className="who-initial" style={who(p)} aria-label={`Go to ${p.name}`} title={`Go to ${p.name}`} onPointerDown={(e) => e.preventDefault()} onClick={() => onGo(p)}>{initial(p.name)}</button>)}
        {more.length > 0 && <span className="who-more" title={more.map((p) => p.name).join(', ')}>+{more.length}</span>}
      </span>
    </OneBarEnd>
  );
}

export interface Box { x: number; y: number; w: number; h: number }
/** The others on a canvas, drawn in its own measure (inside what pans and zooms): what each has chosen, and their pointer. */
export function PeopleOnCanvas({ room, zoom, on, boxOf }: { room: Room | null; zoom: number; /** The page shown: only who is on it. */ on?: string; boxOf: (id: string) => Box | null }) {
  const people = usePeople(room).filter((p) => p.on === on);
  if (!people.length) return null;
  return (
    <div className="who-layer" style={{ '--zoom': zoom } as CSSProperties}>
      {people.map((p) => {
        const boxes = (p.ids ?? []).flatMap((id) => { const b = boxOf(id); return b ? [{ id, b }] : []; });
        return (
          <div key={p.session} style={who(p)} data-who={p.name}>
            {boxes.map(({ id, b }, i) => (
              <div key={id} className="who-box" style={{ left: b.x, top: b.y, width: b.w, height: b.h }}>{i === 0 && !p.at && <span className="who-name">{p.name}</span>}</div>
            ))}
            {p.at && (
              <div className="who-pointer" role="img" aria-label={`${p.name}'s pointer`} style={{ transform: `translate(${p.at[0]}px, ${p.at[1]}px)` }}>
                <div><svg viewBox="0 0 18 20" aria-hidden="true"><path d="M2 1.5 15.5 11 9 12.2 5.8 18Z" /></svg><span>{p.name}</span></div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Outlines over things the app has on the page: `find` answers the element inside `within` a person has chosen. */
export function PeopleOver({ people, within, find, bare = false, below }: { people: readonly Person[]; within: RefObject<HTMLElement | null>; find: (p: Person, root: HTMLElement) => Element[]; /** The app draws the outline itself: only the name here. */ bare?: boolean; /** The name goes under it: nothing is above to hold it. */ below?: (p: Person) => boolean }) {
  const [marks, setMarks] = useState<{ key: string; p: Person; b: Box; first: boolean }[]>([]);
  const latest = useRef(() => undefined as void);
  latest.current = () => {
    const root = within.current;
    if (!root) return;
    const r = root.getBoundingClientRect();
    const next = people.flatMap((p) => find(p, root).map((el, i) => {
      const e = el.getBoundingClientRect();
      return { key: `${p.session}-${i}`, p, first: i === 0, b: { x: e.left - r.left - root.clientLeft + root.scrollLeft, y: e.top - r.top - root.clientTop + root.scrollTop, w: e.width, h: e.height } };
    }));
    setMarks((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
  };
  // Not a layout effect: `within`, further out, has its element only after this one's have run.
  useEffect(() => { latest.current(); });
  const some = people.length > 0;
  useEffect(() => {
    const root = within.current;
    if (!some || !root || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(() => latest.current());
    watch.observe(root);
    if (root.firstElementChild) watch.observe(root.firstElementChild);
    return () => watch.disconnect();
  }, [some, within]);
  if (!some) return null;
  return <>{marks.map((m) => (
    <div key={m.key} className="who-box" data-bare={bare || undefined} data-who={m.p.name} style={{ ...who(m.p), left: m.b.x, top: m.b.y, width: m.b.w, height: m.b.h }}>{m.first && <span className="who-name" data-end={!bare || undefined} data-below={below?.(m.p) || undefined}>{m.p.name}</span>}</div>
  ))}</>;
}
