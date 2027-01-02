/**
 * The game itself, inside the Play app: the engine (crates/mobius-play) drawing in a framed page at an address of its
 * own, so a game runs in a process apart from Mobius's window and reaches nothing of it but these messages. What is
 * asked of it is in crates/mobius-play/src/live.rs; what the page adds is in crates/mobius-play/web/play.js.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Past, Shaped, Texts, V3, View } from './play-format';
import type { Paved, RoadAt } from './play-drive';
import type { Placed } from './play-own';
import type { Box, Dragged } from './play-hold';
import type { Pulled } from './play-make';
import type { Painted } from './play-flat';
import type { Ran } from './play-rules';

/** Chromium takes a scheme's name as a host; the other engines take the scheme itself (as `mediaUrl` does for clips). */
export const engineAddress = (agent: string): string => (/Chrome\//.test(agent) ? 'http://play.localhost/' : 'play://localhost/');

/** A key pressed in the game that is Mobius's. */
interface Key { key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean }
interface SunAt { from: number; height: number }
type Said = { view?: View | null; /** The film look a small picture was taken with. */ look?: string | null; wide?: number; high?: number; dots?: string; here?: true; ready?: true; opened?: string; changed?: boolean; refused?: string; chosen?: string | null; also?: string[]; placed?: Placed[]; menu?: AskedAt; place?: { at: V3; way: number }; you?: true; moved?: { id: string; at: V3 }; sees?: { kind: string; to: number }; /** How large the chosen thing is, and what of what holds it was dragged. */ box?: Box; held?: Dragged; pulled?: Pulled; /** Where the sun was dragged to. */ sun?: SunAt; round?: { id: string; to: V3[] }; shaped?: Shaped; road?: RoadAt | null; paved?: Paved; painted?: Painted; layer?: number | null; scattered?: { what: 'trees' | 'rocks'; at: V3[] }; level?: string; saved?: string; past?: Past; looks?: { at: number; level: string } | null; spots?: [number, number, number][]; won?: boolean; ran?: Ran; wrong?: string; stopped?: string; picture?: string; id?: number; key?: Key; pressed?: true };
/** Where the right button was pressed: on the screen, on what, and where in the game. */
export interface AskedAt { at: [number, number]; id: string | null; place: V3 | null; way: number }
export interface Hears { /** What is chosen, and what besides it. */ chosen: (id: string | null, also: readonly string[]) => void; /** Things were turned, sized or moved together. */ placed: (all: readonly Placed[]) => void; menu: (asked: AskedAt) => void; /** In a flat game: the one you play was pressed. */ you: () => void; moved: (id: string, at: V3) => void; /** How large the chosen thing is, and what of what holds it was dragged. */ box: (box: Box) => void; held: (what: Dragged) => void; /** What was made by rule is pulled at, and let go of when it is done. */ pulled: (what: Pulled) => void; sun: (to: SunAt) => void; /** How far all of a kind see, and the round one of them walks, as dragged on the ground. */ sees: (kind: string, to: number) => void; round: (id: string, to: V3[]) => void; /** What the brush did to the ground, and where it was asked to put things. */ shaped: (what: Shaped) => void; scattered: (what: 'trees' | 'rocks', at: V3[]) => void; /** The road whose points are shown, and what was drawn or bent of one. */ road: (at: RoadAt | null) => void; paved: (what: Paved) => void; /** Squares of a flat game's ground that were painted, and the layer that was pressed, or null for the game's own sheet. */ painted: (what: Painted) => void; layer: (n: number | null) => void; /** Another level of it is shown. */ level: (id: string) => void; /** How far one has come, to go on from another day; null once it is won. */ saved: (how: string | null) => void }
export interface PlayGame {
  frame: ReactNode;
  /** `waiting` until the first picture is drawn; `stopped` when it cannot go on. */
  state: 'waiting' | 'going' | 'stopped';
  /** Why it stopped: `no-webgpu` where the computer cannot draw games, `graphics` when they were taken away while it ran. */
  why: string | null;
  /** What was wrong with the last change, which the game did not take. */
  refused: string | null;
  won: boolean;
  /** Looking back: what there is to go back to, the moment that is shown, and where on the screen one fell. Null while it is played. */
  back: { past: Past; at: number; spots: readonly (readonly [number, number, number])[] } | null;
  /** What each rule did the last time it had its turn, by its number. */
  ran: ReadonlyMap<number, Ran>;
  /** What a script of it ran into, with its file and line. */
  wrong: string | null;
  /** Small pictures of it as it begins, from each view, once `views` was asked. */
  views: Readonly<Partial<Record<View, string>>>;
  /** And as it is seen now, with each film look over it. */
  looks: Readonly<Record<string, string>>;
  ask: (what: Record<string, unknown>) => void;
  /** Gives the keyboard to the game. */
  focus: () => void;
  /** Loads it again from the beginning. */
  restart: () => void;
  /** What is on the screen, as a JPEG in base64. */
  picture: (wide: number) => Promise<string | null>;
  /** While building: where in the game the middle of the picture is, and which way one looks there. */
  place: () => Promise<{ at: V3; way: number } | null>;
}

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
/** Dots as the game draws them (red, green, blue and how solid, a byte each) as a picture a page can show. */
function pictureOf(dots: string, wide: number, high: number): string | null {
  const canvas = Object.assign(document.createElement('canvas'), { width: wide, height: high }), on = canvas.getContext('2d');
  if (!on) return null;
  const all = on.createImageData(wide, high);
  all.data.set(bytesOf(dots).subarray(0, all.data.length));
  on.putImageData(all, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.9);
}
const words = new TextEncoder();

/** Shows the game `texts` and `data` (models and sounds in base64), and carries every change of them into it while it runs. */
interface Files { texts: Texts; data: Readonly<Record<string, string>> }
export function usePlayGame({ name, texts, data, building, brush, paint, depths, snap, sun, lens, resting, covered, hears }: { /** The sun has a handle on the picture. */ sun: boolean; /** The card of its camera is open. */ lens: boolean; /** Things come to rest on squares so wide, in metres; 0 for anywhere. */ snap: number; /** The ground a flat game is being painted with, and whether its layers are looked at from aside, with the chosen one. */ paint: string | null; depths: { layer: number | null } | null; /** What the pointer does to the ground while building; otherwise it chooses and moves things. */ brush: string | null; name: string; texts: Texts | null; data: Readonly<Record<string, string>>; building: boolean; resting: boolean; /** How much of its top lies under the bar. */ covered: number; hears: Hears }): PlayGame {
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<PlayGame['state']>('waiting');
  const [why, setWhy] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [won, setWon] = useState(false);
  const [past, setPast] = useState<Past | null>(null), [at, setAt] = useState<number | null>(null), [spots, setSpots] = useState<readonly (readonly [number, number, number])[]>([]);
  const [ran, setRan] = useState<ReadonlyMap<number, Ran>>(new Map());
  const [wrong, setWrong] = useState<string | null>(null);
  const [views, setViews] = useState<PlayGame['views']>({});
  const [looked, setLooked] = useState<PlayGame['looks']>({});
  const [run, setRun] = useState(0);
  /** The page is loaded and has the game: changes go to it from here on. */
  const [has, setHas] = useState(false);
  const here = useRef(false);
  /** The files as the game has them, and those on their way: it answers each change with whether it took it. */
  const taken = useRef<Files | null>(null);
  const going = useRef<Files[]>([]);
  const pictures = useRef(new Map<number, (got: string | null) => void>());
  const places = useRef<((got: { at: V3; way: number } | null) => void) | null>(null);
  const now = useRef({ texts, data, hears });
  now.current = { texts, data, hears };

  const post = useCallback((message: unknown, move: Transferable[] = []) => frame.current?.contentWindow?.postMessage(message, '*', move), []);
  const ask = useCallback((what: Record<string, unknown>, files?: Record<string, Uint8Array | null>) => post({ ask: JSON.stringify(what), ...(files ? { files } : {}) }), [post]);
  const open = useCallback(() => {
    const { texts: t, data: d } = now.current;
    if (!here.current || taken.current || !t) return;
    taken.current = { texts: t, data: d };
    ask({ do: 'open' }, { ...Object.fromEntries(Object.entries(t).map(([p, text]) => [p, words.encode(text)])), ...Object.fromEntries(Object.entries(d).map(([p, bytes]) => [p, bytesOf(bytes)])) });
    setHas(true);
  }, [ask]);

  useEffect(() => {
    const hear = (e: MessageEvent) => {
      const el = frame.current;
      if (!el || e.source !== el.contentWindow || !e.data || typeof e.data !== 'object') return;
      const said = e.data as Said, h = now.current.hears;
      if (said.here) { here.current = true; open(); }
      if (said.ready) setState((was) => (was === 'stopped' ? was : 'going'));
      if (said.changed) { taken.current = going.current.shift() ?? taken.current; setRefused(null); }
      if (said.refused) { going.current.shift(); setRefused(said.refused); }
      if (said.chosen !== undefined) h.chosen(said.chosen, said.also ?? []);
      if (said.placed) h.placed(said.placed);
      if (said.menu) h.menu(said.menu);
      if (said.place) { places.current?.(said.place); places.current = null; }
      if (said.you) h.you();
      if (said.moved) h.moved(said.moved.id, said.moved.at);
      if (said.box) h.box(said.box);
      if (said.held) h.held(said.held);
      if (said.pulled) h.pulled(said.pulled);
      if (said.sun) h.sun(said.sun);
      if (said.sees) h.sees(said.sees.kind, said.sees.to);
      if (said.round) h.round(said.round.id, said.round.to);
      if (said.shaped) h.shaped(said.shaped);
      if (said.road !== undefined) h.road(said.road);
      if (said.paved) h.paved(said.paved);
      if (said.painted) h.painted(said.painted);
      if (said.layer !== undefined) h.layer(said.layer);
      if (said.scattered) h.scattered(said.scattered.what, said.scattered.at);
      if (said.level) h.level(said.level);
      if (said.saved) h.saved(said.saved);
      if (said.won) h.saved(null);
      if (said.past) setPast(said.past);
      if (said.looks !== undefined) setAt(said.looks?.at ?? null);
      if (said.spots) setSpots(said.spots);
      if (said.won !== undefined) setWon(said.won);
      if (said.ran) { const r = said.ran; setRan((was) => new Map(was).set(r.rule, r)); }
      if (said.view && said.dots && said.wide && said.high) { const v = said.view, got = pictureOf(said.dots, said.wide, said.high); if (got) setViews((was) => ({ ...was, [v]: got })); }
      if (said.look && said.dots && said.wide && said.high) { const l = said.look, got = pictureOf(said.dots, said.wide, said.high); if (got) setLooked((was) => ({ ...was, [l]: got })); }
      if (said.wrong) setWrong(said.wrong);
      if (said.stopped) { setState('stopped'); setWhy(said.stopped); }
      if (said.picture && said.id !== undefined) { pictures.current.get(said.id)?.(said.picture.slice(said.picture.indexOf(',') + 1)); pictures.current.delete(said.id); }
      // The game has the keyboard: what is Mobius's goes on as if it were pressed here.
      if (said.key) el.dispatchEvent(new KeyboardEvent('keydown', { ...said.key, bubbles: true, cancelable: true }));
      if (said.pressed) for (const type of ['pointerdown', 'mousedown']) el.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, [open]);

  // Rules that are others now have not had their turn.
  const rules = texts && Object.entries(texts).filter(([p]) => p === 'rules.json' || p.startsWith('scripts/')).map(([, t]) => t).join('\n');
  useEffect(() => { setRan(new Map()); setWrong(null); }, [rules]);
  useEffect(() => { open(); }, [texts, open]);
  // What is other than the game has it, and only that. One it did not take (half of what is being written) goes along
  // with the next.
  useEffect(() => {
    const had = taken.current, last = going.current.at(-1) ?? had;
    if (!has || !had || !last || !texts || (last.texts === texts && last.data === data)) return;
    const files: Record<string, Uint8Array | null> = {};
    const differ = (was: Texts, is: Texts, bytes: (text: string) => Uint8Array) => { for (const p of new Set([...Object.keys(was), ...Object.keys(is)])) if (was[p] !== is[p]) files[p] = is[p] === undefined ? null : bytes(is[p]); };
    // Beside what is on its way, too: a file changed and changed back is other than that.
    for (const f of [had, ...going.current]) { differ(f.texts, texts, (t) => words.encode(t)); differ(f.data, data, bytesOf); }
    if (!Object.keys(files).length) return;
    going.current.push({ texts, data });
    ask({ do: 'change' }, files);
  }, [has, texts, data, ask]);
  useEffect(() => { if (has) ask({ do: 'remember', on: true }); }, [has, ask]);
  useEffect(() => { if (has) ask({ do: 'build', on: building }); }, [has, building, ask]);
  const brushed = useRef(false);
  useEffect(() => { if (has && (brush || brushed.current)) { brushed.current = true; ask({ do: 'brush', with: brush }); } }, [has, brush, ask]);
  const painted = useRef(false), aside = useRef(false), layer = depths?.layer ?? null, looks = depths !== null;
  useEffect(() => { if (has && (paint || painted.current)) { painted.current = true; ask({ do: 'paint', with: paint }); } }, [has, paint, ask]);
  useEffect(() => { if (has && (looks || aside.current)) { aside.current = true; ask({ do: 'depths', on: looks, layer }); } }, [has, looks, layer, ask]);
  const sunny = useRef(false);
  useEffect(() => { if (has && (sun || sunny.current)) { sunny.current = true; ask({ do: 'sun', on: sun }); } }, [has, sun, ask]);
  const lensed = useRef(false);
  useEffect(() => { if (has && (lens || lensed.current)) { lensed.current = true; ask({ do: 'lens', on: lens }); } }, [has, lens, ask]);
  const snapped = useRef(false);
  useEffect(() => { if (has && (snap || snapped.current)) { snapped.current = true; ask({ do: 'snap', to: snap }); } }, [has, snap, ask]);
  useEffect(() => { if (has) ask({ do: 'rest', on: resting }); }, [has, resting, ask]);
  useEffect(() => { if (has) ask({ do: 'below', top: covered }); }, [has, covered, ask]);

  const restart = useCallback(() => { here.current = false; taken.current = null; going.current = []; setHas(false); setState('waiting'); setWhy(null); setRefused(null); setWon(false); setAt(null); setRun((n) => n + 1); }, []);
  const focus = useCallback(() => { frame.current?.focus(); frame.current?.contentWindow?.focus(); }, []);
  const next = useRef(0);
  const picture = useCallback((wide: number) => new Promise<string | null>((done) => {
    const id = ++next.current;
    pictures.current.set(id, done);
    post({ picture: { wide, id } });
    window.setTimeout(() => { if (pictures.current.delete(id)) done(null); }, 15_000);
  }), [post]);
  const place = useCallback(() => new Promise<{ at: V3; way: number } | null>((done) => {
    places.current?.(null);
    places.current = done;
    ask({ do: 'place' });
    window.setTimeout(() => { if (places.current === done) { places.current = null; done(null); } }, 2500);
  }), [ask]);
  const back = useMemo(() => (past && at !== null ? { past, at, spots } : null), [past, at, spots]);
  return useMemo(() => ({
    frame: <iframe key={run} ref={frame} className="play-frame" title={`${name}, the game`} src={engineAddress(navigator.userAgent)} allow="autoplay; gamepad; fullscreen" />,
    state, why, refused, won, back, ran, wrong, views, looks: looked, ask, focus, restart, picture, place,
  }), [run, name, state, why, refused, won, back, ran, wrong, views, looked, ask, focus, restart, picture, place]);
}

