/**
 * A Video project's cut is JSON beside its clips, `cut.json`:
 *
 *     { "version": 1, "shots": [
 *         { "id": "s1", "clip": "terrace.mp4", "in": 2.5, "out": 8, "title": "Day one" },
 *         { "id": "s2", "clip": "sunset.mov", "in": 0, "out": 6.2 } ] }
 *
 * Shots play in order, each the part of its clip from `in` to `out` seconds, with an optional title over it. The
 * clips are never changed. Optional, and left out at their defaults:
 *
 * - a shot's `speed` (0.25 to 4; 2 plays twice as fast, so the shot is half as long) and `volume` (0 to 1; 0 is mute),
 * - its picture `look` (bw, warm, cool, vivid, faded) and `adjust` {brightness, contrast, saturation} in percent (100 is as shot),
 * - `fadeIn` / `fadeOut` from and to black, in seconds,
 * - `dissolve`: seconds over which it comes in through the shot before (a cross dissolve; that shot plays on past its
 *   end meanwhile, where its clip has more, or holds its last frame),
 *   `between` makes that time another way of giving way (video-between.ts): a wipe, a push, a zoom through, light…,
 * - its color `grade` (video-grade.ts): warmth, tint, a wheel each for shadows, midtones and highlights, a vignette and grain,
 * - `titleAt` (top, middle, bottom) and `titleSize` (s, m, l), `titleUnder` (a smaller line under the title), `titleStyle`,
 *   `titleIn` (how it comes in) and `titleColor` (video-title.ts),
 * - a title card in place of a clip: `{"id","card":"#101828","in":0,"out":3,"title":"Day one"}`, a plain colour for
 *   `out` seconds (0.5 to 30) under its title; speed, volume and looks don't apply to it,
 * - a picture is a shot like any other, `{"id","clip":"terrace.jpg","in":0,"out":5}`: shown for `out - in` seconds, as
 *   long as it likes, with the looks and moves of a clip; speed and volume don't apply to it,
 * - `draft`: true on a shot Mobius made that the person is trying in the film (Make a shot): dashed until they keep it,
 * - the cut's `music` {clip, volume, fadeOut}: a sound clip under the whole film, and its `shape` (16:9, 9:16, 1:1;
 *   left out, the first film clip's own shape, or 16:9 when there is none),
 * - the cut's `sounds`: sound clips placed at a moment of the film (a voiceover, an effect), each
 *   `{"id":"a1","clip":"voice.m4a","at":4.5,"in":0,"out":6,"volume":1}` plays its clip from `in` to `out` seconds,
 *   starting `at` seconds into the film, over the shots' own sound and the music,
 * - the cut's `overlays`, a second picture track over the shots: clips placed at a moment of the film, each
 *   `{"id":"v1","clip":"drone.mp4","at":4,"in":0,"out":5,"place":"full","volume":0}` shows its clip from `in` to `out`
 *   seconds, starting `at` seconds in, over the whole picture (`full`, a cutaway) or small in a corner (`tl`, `tr`,
 *   `bl`, `br`, picture in picture), under the shot's title; `volume` is its own sound (0, silent, unless set),
 *   `"round":true` shows a small one as a circle (a face beside a screen recording),
 * - the cut's `background` (sunset, ocean, forest, dusk, paper, graphite): the picture stands on it with rounded corners,
 * - a shot's `move`: a slow push in or pull out, or a pan left or right, over the shot (the Ken Burns effect),
 * - or a shot's `points`, a move of its own (cut-points.ts), in place of `move`: each `{"at":2.5,"zoom":1.8,"x":0.6,"y":0.4}`
 *   has the picture that far in at `at` seconds of its clip, with that part of it in the middle,
 * - the cut's `captions`: words shown at the bottom of the picture from `at` to `end` seconds of the film, each
 *   `{"id":"c1","at":1.5,"end":4,"text":"Welcome to the terrace."}` (as an .srt file has them), drawn into the film,
 * - the cut's `bars`: true for black bars above and below, the wide picture of the cinema (2.39 to 1),
 * - the cut's `size`: the export's height in lines (720, 1080 or 2160; 1080 when left out).
 */
import { framingAt, readPoints, type MovePoint } from './cut-points';
import { gradeFilter, readGrade, type Grade } from './video-grade';
import type { TitleIn, TitleStyle } from './video-title';
import type { Between } from './video-between';
import { apartId } from '../basics/apart-id';

export type Look = 'bw' | 'warm' | 'cool' | 'vivid' | 'faded';
export interface Adjust { brightness: number; contrast: number; saturation: number }
export type TitleAt = 'top' | 'middle' | 'bottom';
export type TitleSize = 's' | 'm' | 'l';
/** A slow move over a shot: push in, pull out, or pan across a little enlarged picture. */
export type Move = 'in' | 'out' | 'left' | 'right';
export const MOVES: readonly { id: Move | ''; name: string }[] = [{ id: '', name: 'None' }, { id: 'in', name: 'Push in' }, { id: 'out', name: 'Pull out' }, { id: 'left', name: 'Pan left' }, { id: 'right', name: 'Pan right' }];
const MOVE_IDS: readonly string[] = ['in', 'out', 'left', 'right'];
/** Words over the film from `at` to `end` seconds (film time). */
export interface Caption { id: string; at: number; end: number; text: string }
export const MAX_CAPTIONS = 2000;
/** The export's height in lines. */
export type FilmSize = 720 | 1080 | 2160;
export const FILM_SIZES: readonly { id: FilmSize; name: string }[] = [{ id: 720, name: '720p' }, { id: 1080, name: '1080p (HD)' }, { id: 2160, name: '4K' }];
export interface Shot {
  /** The clip it plays; '' for a title card. */
  id: string; clip: string; in: number; out: number; title: string;
  /** A title card's colour (`#rrggbb`): the shot is that colour under its title, with no clip. */
  card?: string;
  speed?: number; volume?: number; look?: Look; adjust?: Adjust; fadeIn?: number; fadeOut?: number; dissolve?: number; titleAt?: TitleAt; titleSize?: TitleSize;
  move?: Move;
  /** A move of its own, in place of `move`. */
  points?: MovePoint[];
  grade?: Grade;
  /** A shot being tried in the film: dashed until kept. */
  draft?: boolean;
  /** On a card: it stands for this part of the film's plan (film-plan.ts) until that is made. */
  making?: string;
  /** How the shot before gives way over the `dissolve` seconds, when not by dissolving. */
  between?: Between;
  /** A smaller line under the title, how the words are set and come in, and the style's own color. */
  titleUnder?: string; titleStyle?: TitleStyle; titleIn?: TitleIn; titleColor?: string;
}
export interface Music { clip: string; volume: number; fadeOut: number }
export type Shape = '16:9' | '9:16' | '1:1';
/** A sound clip placed at a moment of the film: its clip from `in` to `out` seconds, starting `at` seconds in. */
export interface Sound { id: string; clip: string; at: number; in: number; out: number; volume: number }
/** Where an overlay sits: over the whole picture, or small in a corner. */
export type Place = 'full' | 'tl' | 'tr' | 'bl' | 'br';
/** A clip over the shots (the second picture track): its clip from `in` to `out` seconds, starting `at` seconds in. */
export interface Overlay { id: string; clip: string; at: number; in: number; out: number; place: Place; volume: number; /** A small one as a circle. */ round?: boolean;
  /** Of a clip drawn in Paint (`@paint/Name`), placed freely: how large it is (1: as large as fits) and how far its middle is from the film's, in shares of the film. */ scale?: number; x?: number; y?: number;
  /** Starts again at its end; falls with a soft shadow; with its still layers too. */ loop?: boolean; shadow?: boolean; whole?: boolean }
export interface Cut { version: 1; shots: Shot[]; music?: Music; shape?: Shape; background?: BackgroundId; sounds?: Sound[]; overlays?: Overlay[]; captions?: Caption[]; size?: FilmSize; bars?: boolean }
/** What a film's picture can stand on: colours from the top left to the bottom right. */
export const BACKGROUNDS = [
  { id: 'sunset', name: 'Sunset', stops: ['#e9a57f', '#a9537c', '#4d4d8f'] },
  { id: 'ocean', name: 'Ocean', stops: ['#8fd0dd', '#3a86b7', '#1e3a6b'] },
  { id: 'forest', name: 'Forest', stops: ['#bcd6a4', '#4f9a7f', '#1d4b4f'] },
  { id: 'dusk', name: 'Dusk', stops: ['#c9b6ee', '#7f6fd0', '#33306f'] },
  { id: 'paper', name: 'Paper', stops: ['#f7f4ee', '#ece7dd', '#ddd5c7'] },
  { id: 'graphite', name: 'Graphite', stops: ['#55585f', '#2f3137', '#17181c'] },
] as const;
export type BackgroundId = (typeof BACKGROUNDS)[number]['id'];
export const backgroundOf = (id: unknown) => BACKGROUNDS.find((b) => b.id === id);
/** The same as CSS, for the viewer and the choices. */
export const backgroundCss = (id: BackgroundId): string => `linear-gradient(135deg, ${backgroundOf(id)!.stops.join(', ')})`;
/** How far in from the film's edge the picture stands on its background, and how round its corners are, as shares of the height. */
export const BACKGROUND_EDGE = 0.065;
export const BACKGROUND_CORNER = 0.018;
export const MAX_SOUNDS = 50;
export const MAX_OVERLAYS = 50;
export const PLACES: readonly { id: Place; name: string }[] = [
  { id: 'full', name: 'Whole picture' }, { id: 'tl', name: 'Top left' }, { id: 'tr', name: 'Top right' }, { id: 'bl', name: 'Bottom left' }, { id: 'br', name: 'Bottom right' },
];
const PLACE_IDS: readonly string[] = PLACES.map((x) => x.id);

export const LOOKS: readonly { id: Look | ''; name: string }[] = [
  { id: '', name: 'None' }, { id: 'bw', name: 'Black & white' }, { id: 'warm', name: 'Warm' }, { id: 'cool', name: 'Cool' }, { id: 'vivid', name: 'Vivid' }, { id: 'faded', name: 'Faded' },
];
export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4] as const;
export const SHAPES: readonly { id: Shape | ''; name: string }[] = [{ id: '', name: 'As shot' }, { id: '16:9', name: 'Wide 16:9' }, { id: '9:16', name: 'Tall 9:16' }, { id: '1:1', name: 'Square 1:1' }];
const BETWEEN_IDS: readonly string[] = ['wipe', 'push', 'zoom', 'iris', 'blur', 'light', 'white', 'black'];
const STYLE_IDS: readonly string[] = ['cinema', 'story', 'name', 'poster', 'outline', 'glow'];
const IN_IDS: readonly string[] = ['fade', 'rise', 'spread', 'focus', 'type'];
const LOOK_IDS: readonly string[] = ['bw', 'warm', 'cool', 'vivid', 'faded'];
/** Colours a title card can take: near black first, as most films use. */
export const CARD_COLOURS: readonly { value: string; name: string }[] = [
  { value: '#0b0b0f', name: 'Black' }, { value: '#ffffff', name: 'White' }, { value: '#1d2b53', name: 'Navy' }, { value: '#7a1f2b', name: 'Wine' },
  { value: '#1f5130', name: 'Forest' }, { value: '#c2410c', name: 'Orange' }, { value: '#f5e6c8', name: 'Cream' },
];
export const MAX_CARD = 30;
const HEX = /^#[0-9a-f]{6}$/i;
/** Whether a shot is a title card rather than part of a clip. */
export const isCard = (s: Shot): boolean => s.card !== undefined;
/** How long a picture shows when it is put in, in seconds. */
export const PICTURE_SECONDS = 5;
/** Whether a clip is a still picture rather than a film or a sound. */
export const isPictureFile = (name: string): boolean => /\.(png|jpe?g|webp|gif)$/i.test(name);
/** Whether a shot is a picture shown for a while. */
export const isPicture = (s: Shot): boolean => s.card === undefined && isPictureFile(s.clip);
/** Whether a shot stands still: a title card or a picture, with nothing to play and no sound, run by the clock. */
export const isStill = (s: Shot): boolean => isCard(s) || isPicture(s);
/** The words' colour on a card: dark on a light card, white on a dark one. */
export function cardInk(card: string): string {
  const n = parseInt(card.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#111111' : '#ffffff';
}
const clampNum = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100 : undefined);

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const secs = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : fallback);

/** What a card and a clip's shot both have beside their title and their start. */
function readDressing(shot: Shot, o: Record<string, unknown>): void {
  if (shot.dissolve && typeof o.between === 'string' && BETWEEN_IDS.includes(o.between)) shot.between = o.between as Between;
  if (typeof o.titleUnder === 'string' && o.titleUnder) shot.titleUnder = o.titleUnder.slice(0, 200);
  if (typeof o.titleStyle === 'string' && STYLE_IDS.includes(o.titleStyle)) shot.titleStyle = o.titleStyle as TitleStyle;
  if (typeof o.titleIn === 'string' && IN_IDS.includes(o.titleIn)) shot.titleIn = o.titleIn as TitleIn;
  if (typeof o.titleColor === 'string' && HEX.test(o.titleColor)) shot.titleColor = o.titleColor.toLowerCase();
}

export function parseCut(text: string | null): Cut {
  let raw: unknown = {};
  try { raw = text ? JSON.parse(text) : {}; } catch { raw = {}; }
  const taken = new Set<string>();
  const shots = (Array.isArray(obj(raw).shots) ? (obj(raw).shots as unknown[]) : []).slice(0, 500).flatMap((v, i): Shot[] => {
    const o = obj(v);
    const card = typeof o.card === 'string' && HEX.test(o.card) ? o.card.toLowerCase() : null;
    if (!card && (typeof o.clip !== 'string' || !o.clip)) return [];
    let id = typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `s${i + 1}`;
    while (taken.has(id)) id = `${id}-${i}`;
    taken.add(id);
    const start = secs(o.in, 0);
    const end = Math.max(start + 0.1, secs(o.out, start + 3));
    const title = typeof o.title === 'string' ? o.title.slice(0, 200) : '';
    if (card) {
      // A card is a colour for a while: it starts at 0, plays at its own pace, and has no sound or look.
      const card_: Shot = { id, clip: '', in: 0, out: Math.round(Math.min(MAX_CARD, Math.max(0.5, end - start)) * 100) / 100, title, card };
      const fi = clampNum(o.fadeIn, 0, 5), fo = clampNum(o.fadeOut, 0, 5);
      if (fi) card_.fadeIn = fi;
      if (fo) card_.fadeOut = fo;
      const dv = clampNum(o.dissolve, 0, MAX_DISSOLVE);
      if (dv) card_.dissolve = dv;
      if (o.titleAt === 'top' || o.titleAt === 'middle') card_.titleAt = o.titleAt;
      if (o.titleSize === 's' || o.titleSize === 'l') card_.titleSize = o.titleSize;
      if (typeof o.making === 'string' && o.making) card_.making = o.making.slice(0, 40);
      readDressing(card_, o);
      return [card_];
    }
    const shot: Shot = { id, clip: (o.clip as string).slice(0, 200), in: start, out: Math.round(end * 100) / 100, title };
    const speed = isPictureFile(shot.clip) ? undefined : clampNum(o.speed, 0.25, 4);
    if (speed !== undefined && speed !== 1) shot.speed = speed;
    const volume = isPictureFile(shot.clip) ? undefined : clampNum(o.volume, 0, 1);
    if (volume !== undefined && volume !== 1) shot.volume = volume;
    if (typeof o.look === 'string' && LOOK_IDS.includes(o.look)) shot.look = o.look as Look;
    const a = obj(o.adjust);
    const adjust = { brightness: clampNum(a.brightness, 0, 200) ?? 100, contrast: clampNum(a.contrast, 0, 200) ?? 100, saturation: clampNum(a.saturation, 0, 200) ?? 100 };
    if (adjust.brightness !== 100 || adjust.contrast !== 100 || adjust.saturation !== 100) shot.adjust = adjust;
    const fadeIn = clampNum(o.fadeIn, 0, 5), fadeOut = clampNum(o.fadeOut, 0, 5);
    if (fadeIn) shot.fadeIn = fadeIn;
    const dissolve = clampNum(o.dissolve, 0, MAX_DISSOLVE);
    if (dissolve) shot.dissolve = dissolve;
    if (fadeOut) shot.fadeOut = fadeOut;
    if (o.titleAt === 'top' || o.titleAt === 'middle') shot.titleAt = o.titleAt;
    if (o.titleSize === 's' || o.titleSize === 'l') shot.titleSize = o.titleSize;
    if (o.draft === true) shot.draft = true;
    readDressing(shot, o);
    const grade = readGrade(o.grade);
    if (grade) shot.grade = grade;
    const points = readPoints(o.points);
    if (points.length) shot.points = points;
    else if (typeof o.move === 'string' && MOVE_IDS.includes(o.move)) shot.move = o.move as Move;
    return [shot];
  });
  const cut: Cut = { version: 1, shots };
  const m = obj(obj(raw).music);
  if (typeof m.clip === 'string' && m.clip) cut.music = { clip: m.clip.slice(0, 200), volume: clampNum(m.volume, 0, 1) ?? 0.6, fadeOut: clampNum(m.fadeOut, 0, 10) ?? 2 };
  const shape = obj(raw).shape;
  if (shape === '16:9' || shape === '9:16' || shape === '1:1') cut.shape = shape;
  const background = backgroundOf(obj(raw).background);
  if (background) cut.background = background.id;
  const soundIds = new Set<string>();
  const sounds = (Array.isArray(obj(raw).sounds) ? (obj(raw).sounds as unknown[]) : []).slice(0, MAX_SOUNDS).flatMap((v, i): Sound[] => {
    const o = obj(v);
    if (typeof o.clip !== 'string' || !o.clip) return [];
    let id = typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `a${i + 1}`;
    while (soundIds.has(id)) id = `${id}-${i}`;
    soundIds.add(id);
    const start = secs(o.in, 0);
    return [{ id, clip: o.clip.slice(0, 200), at: secs(o.at, 0), in: start, out: Math.round(Math.max(start + 0.1, secs(o.out, start + 3)) * 100) / 100, volume: clampNum(o.volume, 0, 1) ?? 1 }];
  });
  if (sounds.length) cut.sounds = sounds;
  const overlayIds = new Set<string>();
  const overlays = (Array.isArray(obj(raw).overlays) ? (obj(raw).overlays as unknown[]) : []).slice(0, MAX_OVERLAYS).flatMap((v, i): Overlay[] => {
    const o = obj(v);
    if (typeof o.clip !== 'string' || !o.clip) return [];
    let id = typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `v${i + 1}`;
    while (overlayIds.has(id)) id = `${id}-${i}`;
    overlayIds.add(id);
    const start = secs(o.in, 0);
    const place = typeof o.place === 'string' && PLACE_IDS.includes(o.place) ? (o.place as Place) : 'full';
    return [{ id, clip: o.clip.slice(0, 200), at: secs(o.at, 0), in: start, out: Math.round(Math.max(start + 0.1, secs(o.out, start + 3)) * 100) / 100, place, volume: clampNum(o.volume, 0, 1) ?? 0, ...(o.round === true && place !== 'full' ? { round: true } : {}), ...placing({ scale: Number(o.scale ?? 1), x: Number(o.x ?? 0), y: Number(o.y ?? 0) }), ...(o.loop === true ? { loop: true } : {}), ...(o.shadow === true ? { shadow: true } : {}), ...(o.whole === true ? { whole: true } : {}) }];
  });
  if (overlays.length) cut.overlays = overlays;
  const captionIds = new Set<string>();
  const captions = (Array.isArray(obj(raw).captions) ? (obj(raw).captions as unknown[]) : []).slice(0, MAX_CAPTIONS).flatMap((v, i): Caption[] => {
    const o = obj(v);
    const text = typeof o.text === 'string' ? o.text.replace(/\r/g, '').trim().slice(0, 300) : '';
    if (!text) return [];
    let id = typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `c${i + 1}`;
    while (captionIds.has(id)) id = `${id}-${i}`;
    captionIds.add(id);
    const at = secs(o.at, 0);
    return [{ id, at, end: Math.round(Math.max(at + 0.2, secs(o.end, at + 2)) * 100) / 100, text }];
  }).sort((a, b) => a.at - b.at);
  if (captions.length) cut.captions = captions;
  const size = obj(raw).size;
  if (size === 720 || size === 2160) cut.size = size;
  if (obj(raw).bars === true) cut.bars = true;
  return cut;
}

/** One shot to a line. */
export function writeCut(cut: Cut): string {
  const line = (s: Shot) => JSON.stringify({
    id: s.id, ...(isCard(s) ? { card: s.card } : { clip: s.clip }), in: s.in, out: s.out, ...(s.title ? { title: s.title } : {}),
    ...(s.speed !== undefined && s.speed !== 1 ? { speed: s.speed } : {}), ...(s.volume !== undefined && s.volume !== 1 ? { volume: s.volume } : {}),
    ...(s.look ? { look: s.look } : {}), ...(s.adjust && (s.adjust.brightness !== 100 || s.adjust.contrast !== 100 || s.adjust.saturation !== 100) ? { adjust: s.adjust } : {}),
    ...(s.fadeIn ? { fadeIn: s.fadeIn } : {}), ...(s.fadeOut ? { fadeOut: s.fadeOut } : {}), ...(s.dissolve ? { dissolve: s.dissolve } : {}),
    ...(s.title && s.titleAt && s.titleAt !== 'bottom' ? { titleAt: s.titleAt } : {}), ...(s.title && s.titleSize && s.titleSize !== 'm' ? { titleSize: s.titleSize } : {}),
    ...(s.dissolve && s.between ? { between: s.between } : {}), ...(s.titleUnder ? { titleUnder: s.titleUnder } : {}),
    ...(s.title || s.titleUnder ? { ...(s.titleStyle ? { titleStyle: s.titleStyle } : {}), ...(s.titleIn ? { titleIn: s.titleIn } : {}), ...(s.titleColor ? { titleColor: s.titleColor } : {}) } : {}),
    ...(!isCard(s) && s.grade ? { grade: s.grade } : {}), ...(s.draft ? { draft: true } : {}), ...(isCard(s) && s.making ? { making: s.making } : {}),
    ...(isCard(s) ? {} : s.points?.length ? { points: s.points } : s.move ? { move: s.move } : {}),
  });
  const body = cut.shots.map((s) => `    ${line(s)}`).join(',\n');
  const sounds = cut.sounds?.length ? `,\n  "sounds": [\n${cut.sounds.map((a) => `    ${JSON.stringify({ id: a.id, clip: a.clip, at: a.at, in: a.in, out: a.out, volume: a.volume })}`).join(',\n')}\n  ]` : '';
  const overlays = cut.overlays?.length ? `,\n  "overlays": [\n${cut.overlays.map((v) => `    ${JSON.stringify({ id: v.id, clip: v.clip, at: v.at, in: v.in, out: v.out, place: v.place, volume: v.volume, ...(v.round && v.place !== 'full' ? { round: true } : {}), ...placing(v), ...(v.loop ? { loop: true } : {}), ...(v.shadow ? { shadow: true } : {}), ...(v.whole ? { whole: true } : {}) })}`).join(',\n')}\n  ]` : '';
  const captions = cut.captions?.length ? `,\n  "captions": [\n${cut.captions.map((c) => `    ${JSON.stringify({ id: c.id, at: c.at, end: c.end, text: c.text })}`).join(',\n')}\n  ]` : '';
  const extra = `${cut.music ? `,\n  "music": ${JSON.stringify(cut.music)}` : ''}${cut.shape ? `,\n  "shape": ${JSON.stringify(cut.shape)}` : ''}${cut.size && cut.size !== 1080 ? `,\n  "size": ${cut.size}` : ''}${cut.bars ? ',\n  "bars": true' : ''}${cut.background ? `,\n  "background": ${JSON.stringify(cut.background)}` : ''}${sounds}${overlays}${captions}`;
  return `{\n  "version": 1,\n  "shots": [${body ? `\n${body}\n  ` : ''}]${extra}\n}\n`;
}

/** How fast a shot plays: 1 unless set. */
export const speedOf = (s: Shot) => s.speed ?? 1;
/** How long a shot plays in the film: its part of the clip, faster or slower. */
export const shotLength = (s: Shot) => Math.max(0, (s.out - s.in) / speedOf(s));
/** The time in its clip `dt` seconds into a shot. */
export const clipTimeAt = (s: Shot, dt: number) => Math.min(s.out, s.in + Math.max(0, dt) * speedOf(s));
/** How far into the shot (film seconds) its clip is at `clipTime`. */
export const shotTimeAt = (s: Shot, clipTime: number) => Math.max(0, (clipTime - s.in) / speedOf(s));

const LOOK_FILTERS: Record<Look, string> = {
  bw: 'grayscale(1) contrast(1.08)',
  warm: 'sepia(0.22) saturate(1.12) hue-rotate(-8deg)',
  cool: 'saturate(0.92) hue-rotate(12deg) brightness(1.02)',
  vivid: 'saturate(1.45) contrast(1.1)',
  faded: 'contrast(0.84) saturate(0.7) brightness(1.08)',
};
/** A shot's look as a CSS filter, the same for the viewer and the export's canvas; 'none' when it is as shot. */
export function lookFilter(s: Shot): string {
  const parts: string[] = [];
  if (s.look) parts.push(LOOK_FILTERS[s.look]);
  const a = s.adjust;
  if (a && a.brightness !== 100) parts.push(`brightness(${a.brightness / 100})`);
  if (a && a.contrast !== 100) parts.push(`contrast(${a.contrast / 100})`);
  if (a && a.saturation !== 100) parts.push(`saturate(${a.saturation / 100})`);
  const grade = gradeFilter(s.grade);
  if (grade) parts.push(grade);
  return parts.length ? parts.join(' ') : 'none';
}

/** How dark the picture is `dt` seconds into a shot from its fades: 0 clear, 1 black. */
/** The longest cross dissolve, in seconds. */
export const MAX_DISSOLVE = 2;
/**
 * How much of the shot before still shows over shot `i` (of `cut`) at `dt` seconds into it: 1 at its start, nothing
 * once its dissolve is over (and never for the first shot, or a dissolve longer than the shot).
 */
export function dissolveAt(cut: Cut, i: number, dt: number): number {
  const s = cut.shots[i];
  const d = s?.dissolve ? Math.min(s.dissolve, shotLength(s)) : 0;
  if (!s || i === 0 || d <= 0 || dt >= d) return 0;
  return Math.max(0, Math.min(1, 1 - dt / d));
}

export function fadeAt(s: Shot, dt: number): number {
  const len = shotLength(s);
  let dark = 0;
  if (s.fadeIn && dt < s.fadeIn) dark = Math.max(dark, 1 - dt / s.fadeIn);
  if (s.fadeOut && dt > len - s.fadeOut) dark = Math.max(dark, 1 - (len - dt) / s.fadeOut);
  return Math.min(1, Math.max(0, dark));
}

/** How loud the music is at `t` in a film of `total` seconds: its volume, falling to nothing over its last seconds. */
export function musicGain(music: Music, t: number, total: number): number {
  const left = total - t;
  return music.fadeOut > 0 && left < music.fadeOut ? music.volume * Math.max(0, left / music.fadeOut) : music.volume;
}

/** How long a sound that runs past the film's end takes to go, in seconds. */
export const SOUND_FADE = 2;
/** How loud a sound is at `t` in a film of `total` seconds: one cut short by the film's end fades out with it. */
export function soundGain(a: Sound, t: number, total: number): number {
  if (a.at + soundLength(a) <= total + 0.05) return a.volume;
  const fade = Math.min(SOUND_FADE, (total - a.at) / 2);
  return fade > 0 ? a.volume * Math.max(0, Math.min(1, (total - t) / fade)) : a.volume;
}

/** Where a title sits, as a share of the picture's height from the top, and its size as a share of the height. */
export function titleBox(s: Shot): { y: number; size: number } {
  const y = s.titleAt === 'top' ? 0.16 : s.titleAt === 'middle' ? 0.52 : 0.82;
  const size = s.titleSize === 's' ? 0.05 : s.titleSize === 'l' ? 0.11 : 0.075;
  return { y, size };
}

/** The film's shape as width over height, or null for the first clip's own. */
export const shapeRatio = (shape: Shape | undefined): number | null => (shape === '16:9' ? 16 / 9 : shape === '9:16' ? 9 / 16 : shape === '1:1' ? 1 : null);
export const cutLength = (cut: Cut) => cut.shots.reduce((sum, s) => sum + shotLength(s), 0);

/** Where a moment of the cut falls: which shot, and the time in its clip. */
export function locate(cut: Cut, t: number): { index: number; clipTime: number } | null {
  let at = 0;
  for (let i = 0; i < cut.shots.length; i++) {
    const s = cut.shots[i]!;
    const len = shotLength(s);
    if (t < at + len || i === cut.shots.length - 1) return { index: i, clipTime: clipTimeAt(s, t - at) };
    at += len;
  }
  return null;
}

/** Where a shot starts in the cut, in seconds. */
export const shotStart = (cut: Cut, index: number) => cut.shots.slice(0, index).reduce((sum, s) => sum + shotLength(s), 0);

/** 1:05.3 */
export function timecode(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/** Ids of shots new or different after a turn. */
export function changedShots(before: Cut | null, after: Cut): Set<string> {
  const was = new Map((before?.shots ?? []).map((s) => [s.id, JSON.stringify(s)]));
  return new Set(after.shots.filter((s) => was.get(s.id) !== JSON.stringify(s)).map((s) => s.id));
}

export function freshShotId(cut: Cut): string {
  const used = new Set(cut.shots.map((s) => s.id));
  return apartId('s', cut.shots.length + 1, used);
}

/** The address the window's player reads a clip from: the shell's `media` scheme. */
export function mediaUrl(project: string, clip: string, platform: string): string {
  const path = `${encodeURIComponent(project)}/${encodeURIComponent(clip)}`;
  return platform === 'win32' ? `http://media.localhost/${path}` : `media://localhost/${path}`;
}

// ---- sounds ---------------------------------------------------------------------------------------------------------

const r2 = (v: number) => Math.round(v * 100) / 100;
export const soundLength = (a: Sound) => a.out - a.in;
/** Where in its clip a sound is at `t` seconds into the film, or null when it is not playing then. */
export function soundTimeAt(a: Sound, t: number): number | null {
  const dt = t - a.at;
  return dt >= 0 && dt < soundLength(a) ? a.in + dt : null;
}
function withSounds(cut: Cut, sounds: Sound[]): Cut {
  const { sounds: _old, ...rest } = cut;
  return sounds.length ? { ...rest, sounds } : rest;
}
/** A clip put in as a sound starting at `at` seconds into the film, all of it (or 10 seconds when its length is not known yet). */
export function addSound(cut: Cut, clip: string, at: number, length: number | undefined): { cut: Cut; id: string } | null {
  const list = cut.sounds ?? [];
  if (list.length >= MAX_SOUNDS) return null;
  const used = new Set(list.map((a) => a.id));
  const id = apartId('a', list.length + 1, used);
  const out = length && length > 0.1 ? r2(length) : 10;
  return { cut: withSounds(cut, [...list, { id, clip, at: r2(Math.max(0, at)), in: 0, out, volume: 1 }]), id };
}
/** A sound changed: moved (`at`), trimmed (`in`/`out`, kept inside its clip of `max` seconds) or made louder or softer. */
export function changeSound(cut: Cut, id: string, patch: Partial<Pick<Sound, 'at' | 'in' | 'out' | 'volume'>>, max?: number): Cut {
  const list = cut.sounds ?? [];
  if (!list.some((a) => a.id === id)) return cut;
  return withSounds(cut, list.map((a) => {
    if (a.id !== id) return a;
    const at = patch.at !== undefined ? r2(Math.max(0, patch.at)) : a.at;
    const end = max && max > 0 ? max : Infinity;
    const start = patch.in !== undefined ? r2(Math.min(Math.max(0, patch.in), a.out - 0.1)) : a.in;
    const out = patch.out !== undefined ? r2(Math.min(end, Math.max(start + 0.1, patch.out))) : a.out;
    const volume = patch.volume !== undefined ? r2(Math.min(1, Math.max(0, patch.volume))) : a.volume;
    return { ...a, at, in: start, out, volume };
  }));
}
export const removeSound = (cut: Cut, id: string): Cut => withSounds(cut, (cut.sounds ?? []).filter((a) => a.id !== id));

// ---- overlays (the second picture track) ----------------------------------------------------------------------------

export const overlayLength = (v: Overlay) => v.out - v.in;
/** Where in its clip an overlay is at `t` seconds into the film, or null when it is not showing then. */
export function overlayTimeAt(v: Overlay, t: number): number | null {
  const dt = t - v.at;
  return dt >= 0 && dt < overlayLength(v) ? v.in + dt : null;
}
/** The overlay showing at `t`: the last one placed wins where two meet in the same place. */
export function overlaysAt(cut: Cut, t: number): Overlay[] {
  return (cut.overlays ?? []).filter((v) => overlayTimeAt(v, t) !== null);
}
function withOverlays(cut: Cut, overlays: Overlay[]): Cut {
  const { overlays: _old, ...rest } = cut;
  return overlays.length ? { ...rest, overlays } : rest;
}
/** A clip put over the shots at `at` seconds, all of it (or 5 seconds when its length is not known yet), over the whole picture and silent. */
export function addOverlay(cut: Cut, clip: string, at: number, length: number | undefined, place: Place = 'full', more: Partial<Pick<Overlay, 'shadow' | 'loop' | 'whole' | 'volume'>> = {}): { cut: Cut; id: string } | null {
  const list = cut.overlays ?? [];
  if (list.length >= MAX_OVERLAYS) return null;
  const used = new Set(list.map((v) => v.id));
  const id = apartId('v', list.length + 1, used);
  const out = length && length > 0.1 ? r2(length) : 5;
  return { cut: withOverlays(cut, [...list, { id, clip, at: r2(Math.max(0, at)), in: 0, out, place, volume: 0, ...more }]), id };
}
/** An overlay changed: moved, trimmed (kept inside its clip of `max` seconds), placed elsewhere, or louder or softer. */
export function changeOverlay(cut: Cut, id: string, patch: Partial<Pick<Overlay, 'at' | 'in' | 'out' | 'volume' | 'place'>>, max?: number): Cut {
  const list = cut.overlays ?? [];
  if (!list.some((v) => v.id === id)) return cut;
  return withOverlays(cut, list.map((v) => {
    if (v.id !== id) return v;
    const at = patch.at !== undefined ? r2(Math.max(0, patch.at)) : v.at;
    const end = max && max > 0 ? max : Infinity;
    const start = patch.in !== undefined ? r2(Math.min(Math.max(0, patch.in), v.out - 0.1)) : v.in;
    const out = patch.out !== undefined ? r2(Math.min(end, Math.max(start + 0.1, patch.out))) : v.out;
    const volume = patch.volume !== undefined ? r2(Math.min(1, Math.max(0, patch.volume))) : v.volume;
    return { ...v, at, in: start, out, volume, place: patch.place ?? v.place };
  }));
}
export const removeOverlay = (cut: Cut, id: string): Cut => withOverlays(cut, (cut.overlays ?? []).filter((v) => v.id !== id));

/** A corner picture's width, as a share of the film's, and its margin from the edges, as a share of the height. */
export const CORNER_WIDTH = 0.34;
export const CORNER_MARGIN = 0.05;
/**
 * Where an overlay of `ratio` (its width over height) is drawn in a frame of `w` × `h`: over the whole picture as
 * large as fits, or a third of the width in its corner, its own shape, kept off the edges.
 */
export function overlayRect(place: Place, ratio: number, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const r = ratio > 0 ? ratio : 16 / 9;
  if (place === 'full') {
    const scale = Math.min(w / r, h);
    const dw = r * scale, dh = scale;
    return { x: (w - dw) / 2, y: (h - dh) / 2, w: dw, h: dh };
  }
  let ow = w * CORNER_WIDTH, oh = ow / r;
  if (oh > h * 0.5) { oh = h * 0.5; ow = oh * r; }
  const m = h * CORNER_MARGIN;
  return { x: place === 'tl' || place === 'bl' ? m : w - m - ow, y: place === 'tl' || place === 'tr' ? m : h - m - oh, w: ow, h: oh };
}

export const MIN_SCALE = 0.05;
export const MAX_SCALE = 4;
/** A drawn overlay's size and place as the cut keeps them: in range, and left out where they are the plain ones. */
export function placing(v: Pick<Overlay, 'scale' | 'x' | 'y'>): Pick<Overlay, 'scale' | 'x' | 'y'> {
  const near = (n: number | undefined, lo: number, hi: number, plain: number) => (Number.isFinite(n) ? Math.round(Math.min(hi, Math.max(lo, n!)) * 10000) / 10000 : plain);
  const scale = near(v.scale, MIN_SCALE, MAX_SCALE, 1), x = near(v.x, -2, 2, 0), y = near(v.y, -2, 2, 0);
  return { ...(scale !== 1 ? { scale } : {}), ...(x ? { x } : {}), ...(y ? { y } : {}) };
}
/** An overlay drawn in Paint changed: its size and place, and how it plays. */
export function changeDrawn(cut: Cut, id: string, patch: Partial<Pick<Overlay, 'scale' | 'x' | 'y' | 'loop' | 'shadow' | 'whole'>>): Cut {
  return withOverlays(cut, (cut.overlays ?? []).map((v) => {
    if (v.id !== id) return v;
    const { scale, x, y, loop, shadow, whole, ...rest } = { ...v, ...patch };
    return { ...rest, ...placing({ scale, x, y }), ...(loop ? { loop } : {}), ...(shadow ? { shadow } : {}), ...(whole ? { whole } : {}) };
  }));
}
/** Where a drawn overlay's whole picture (of `ratio`) goes in a frame of `w` × `h`. */
export function drawnRect(v: Pick<Overlay, 'scale' | 'x' | 'y'>, ratio: number, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const fit = overlayRect('full', ratio, w, h), k = v.scale ?? 1;
  const dw = fit.w * k, dh = fit.h * k;
  return { x: w / 2 + (v.x ?? 0) * w - dw / 2, y: h / 2 + (v.y ?? 0) * h - dh / 2, w: dw, h: dh };
}
/**
 * A drawn overlay made larger or smaller by a corner of `box` (the painted part, in shares of its picture) pulled by
 * `dx`, `dy` pixels: the corner across from it stays where it is, and its shape is kept.
 */
export function pullCorner(v: Overlay, ratio: number, box: { x: number; y: number; w: number; h: number }, corner: 'tl' | 'tr' | 'bl' | 'br', dx: number, dy: number, w: number, h: number): Pick<Overlay, 'scale' | 'x' | 'y'> {
  const r = drawnRect(v, ratio, w, h), was = v.scale ?? 1;
  const sx = corner.endsWith('r') ? 1 : -1, sy = corner.startsWith('b') ? 1 : -1;
  const bw = box.w * r.w * sx, bh = box.h * r.h * sy;
  const across = bw * bw + bh * bh;
  if (across <= 0) return placing(v);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, was * (1 + (dx * bw + dy * bh) / across)));
  // The corner across from it, from the picture's middle, in shares of the picture.
  const ax = box.x + (sx > 0 ? 0 : box.w) - 0.5, ay = box.y + (sy > 0 ? 0 : box.h) - 0.5;
  const k = scale / was;
  return placing({ scale, x: (v.x ?? 0) + (ax * r.w * (1 - k)) / w, y: (v.y ?? 0) + (ay * r.h * (1 - k)) / h });
}

/** A round overlay's circle: a little larger than a corner picture is high, so a face reads well. */
export function roundRect(place: Place, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const size = Math.min(w, h) * 0.25, m = h * CORNER_MARGIN;
  return { x: place === 'tl' || place === 'bl' ? m : w - m - size, y: place === 'tl' || place === 'tr' ? m : h - m - size, w: size, h: size };
}

/** How far a shot's slow move is drawn `dt` seconds in: its scale, and how far its centre has moved (fractions of the frame). */
export function moveAt(s: Shot, dt: number): { scale: number; x: number; y: number } {
  if (s.points?.length) {
    const f = framingAt(s.points, clipTimeAt(s, dt));
    return { scale: f.zoom, x: (0.5 - f.x) * f.zoom, y: (0.5 - f.y) * f.zoom };
  }
  if (!s.move) return { scale: 1, x: 0, y: 0 };
  const p = Math.min(1, Math.max(0, dt / Math.max(0.1, shotLength(s))));
  // Eased at both ends, as a camera move is.
  const e = p * p * (3 - 2 * p);
  const ZOOM = 0.12;
  if (s.move === 'in') return { scale: 1 + ZOOM * e, x: 0, y: 0 };
  if (s.move === 'out') return { scale: 1 + ZOOM * (1 - e), x: 0, y: 0 };
  // A pan across a picture enlarged enough that its edge never shows.
  const shift = (ZOOM / 2) * (2 * e - 1);
  return { scale: 1 + ZOOM, x: s.move === 'left' ? shift : -shift, y: 0 };
}

/** The points a shot's own move starts from: its ready-made move's two ends, or the whole picture held. */
export function moveToPoints(s: Shot): MovePoint[] {
  const end = (dt: number, at: number): MovePoint => { const m = moveAt(s, dt); return { at, zoom: m.scale, x: 0.5 - m.x / m.scale, y: 0.5 - m.y / m.scale }; };
  return readPoints(s.move ? [end(0, s.in), end(shotLength(s), s.out)] : [end(0, s.in)]);
}
