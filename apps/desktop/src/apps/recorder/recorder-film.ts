import type { RecordedClick, RecordedWords, Recording, RecordingAbout, RecordingFilm } from '@mobius/shared';
import { backgroundOf, MAX_OVERLAYS, shotStart, speedOf, shotLength, type Cut, type Overlay, type Shot } from '../../common/media/cut-format';
import { framed, type MovePoint } from '../../common/media/cut-points';
import { pausesIn, takeOut, type Span } from '../video/film-cuts';
import { captionsFrom } from '../video/video-words';

/**
 * How a recording becomes a finished film: worked out from what was recorded (where the mouse was pressed, what was
 * said) and what is switched on. The recording itself is never changed, so every switch can go back.
 */

/** Which track the film is made of. */
export const mainTrack = (kind: Recording['kind']): string => (kind === 'camera' ? 'Camera.webm' : kind === 'voice' ? 'Voice.webm' : 'Screen.webm');

/** How it is finished when nothing was chosen: zooms, the camera and a background are on. Captions and cuts wait for a listen. */
export const filmOf = (about: RecordingAbout): Required<RecordingFilm> => ({
  zoom: about.film?.zoom ?? true,
  captions: about.film?.captions ?? false,
  pauses: about.film?.pauses ?? false,
  camera: about.film?.camera ?? 'br',
  background: about.film?.background ?? 'sunset',
});

/** One zoom: the picture goes in, stays while there are presses near by, and comes back out. */
export interface Zoom { from: number; to: number; clicks: RecordedClick[] }

/** How far in, how long it takes to get there, and how long it stays after the last press (seconds). */
const IN = 1.8;
const GLIDE = 0.7;
const BEFORE = 0.25;
const STAY = 1.8;
/** Presses closer together than this are one visit: going out and in again would make a viewer dizzy. */
const TOGETHER = 3.2;
/** Presses closer than this on the picture need no move between them. */
const NEAR = 0.12;
/** The most zooms, so their points always fit a shot. */
const MOST = 20;

/** The zooms a recording's presses ask for. A few seconds at least from the start and the end stay whole. */
export function zoomsOf(clicks: readonly RecordedClick[], seconds: number): Zoom[] {
  const out: Zoom[] = [];
  const last = seconds - GLIDE - 0.2;
  for (const c of [...clicks].sort((a, b) => a.at - b.at)) {
    if (!(c.at >= 0.3) || c.at > last) continue;
    const now = out.at(-1);
    if (now && c.at - now.clicks.at(-1)!.at <= TOGETHER) now.clicks.push(c);
    else out.push({ from: 0, to: 0, clicks: [c] });
  }
  for (const [i, z] of out.entries()) {
    const before = out[i - 1]?.to ?? 0;
    z.from = Math.max(before, z.clicks[0]!.at - BEFORE - GLIDE);
    z.to = Math.min(seconds, z.clicks.at(-1)!.at + STAY + GLIDE, (out[i + 1]?.clicks[0]!.at ?? Infinity) - BEFORE - GLIDE);
  }
  return out.slice(0, MOST);
}

/** The points the picture moves by, for Video's own moves. */
export function zoomPoints(zooms: readonly Zoom[]): MovePoint[] {
  const points: MovePoint[] = [];
  const put = (at: number, zoom: number, x: number, y: number) => {
    const f = framed({ zoom, x, y });
    const r = (n: number) => Math.round(n * 1000) / 1000;
    const time = Math.round(at * 100) / 100;
    if (points.at(-1) && time <= points.at(-1)!.at) return;
    points.push({ at: time, zoom: r(f.zoom), x: r(f.x), y: r(f.y) });
  };
  for (const z of zooms) {
    const first = z.clicks[0]!;
    put(z.from, 1, 0.5, 0.5);
    put(Math.max(z.from + 0.3, first.at - BEFORE), IN, first.x, first.y);
    let at = first;
    for (const c of z.clicks.slice(1, 4)) {
      if (Math.hypot(c.x - at.x, c.y - at.y) < NEAR || c.at - at.at < GLIDE) continue;
      put(Math.max(at.at + 0.1, c.at - BEFORE - GLIDE), IN, at.x, at.y);
      put(c.at - BEFORE, IN, c.x, c.y);
      at = c;
    }
    put(z.to - GLIDE, IN, at.x, at.y);
    put(z.to, 1, 0.5, 0.5);
  }
  return points;
}

/** What is quiet in the recording, longest first when there are more than the film has room for. */
export function pausesOfRecording(about: RecordingAbout, seconds: number, room = MAX_OVERLAYS - 1): Span[] {
  if (!about.spoken?.length) return [];
  const all = pausesIn({ id: 's1', clip: '', in: 0, out: seconds, title: '' }, about.spoken);
  return [...all].sort((a, b) => b[1] - b[0] - (a[1] - a[0])).slice(0, room).sort((a, b) => a[0] - b[0]);
}

/** The camera beside each piece of the film, at the same moment of the recording. */
export function besideShots(cut: Cut, clip: string, place: Overlay['place']): Overlay[] {
  return cut.shots.map((s, i): Overlay => ({
    id: `v${i + 1}`, clip, at: Math.round(shotStart(cut, i) * 100) / 100, in: s.in, out: Math.round((s.in + shotLength(s) * speedOf(s)) * 100) / 100, place, volume: 0, round: true,
  })).slice(0, MAX_OVERLAYS);
}

/** The finished film of a recording. */
export function filmFrom(rec: Pick<Recording, 'kind' | 'clips' | 'about'>, seconds: number): Cut {
  const clip = mainTrack(rec.kind);
  const how = filmOf(rec.about);
  const shot: Shot = { id: 's1', clip, in: 0, out: Math.round(Math.max(0.1, seconds) * 100) / 100, title: '' };
  if (rec.kind === 'screen' && how.zoom) {
    const points = zoomPoints(zoomsOf(rec.about.clicks ?? [], seconds));
    if (points.length) shot.points = points;
  }
  let cut: Cut = { version: 1, shots: [shot] };
  if (rec.kind === 'screen' && backgroundOf(how.background)) cut.background = backgroundOf(how.background)!.id;
  if (how.pauses) cut = takeOut(cut, new Map([[shot.id, pausesOfRecording(rec.about, seconds)]])).cut;
  if (rec.kind === 'screen' && how.camera !== 'off' && rec.clips.includes('Camera.webm')) cut.overlays = besideShots(cut, 'Camera.webm', how.camera);
  if (how.captions && rec.about.said?.length) {
    const captions = captionsFrom(cut, new Map([[clip, rec.about.said]]));
    if (captions.length) cut.captions = captions;
  }
  return cut;
}

/** "9 pauses, 14 seconds". */
export function pauseWords(pauses: readonly Span[]): string {
  const total = Math.round(pauses.reduce((n, [a, b]) => n + b - a, 0));
  return pauses.length ? `${pauses.length === 1 ? '1 pause' : `${pauses.length} pauses`}, ${total === 1 ? '1 second' : `${total} seconds`}` : 'No pauses found';
}

/** The first words said, for the library. */
export function firstWords(said: readonly RecordedWords[] | undefined, most = 60): string {
  const all = (said ?? []).map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
  return all.length <= most ? all : `${all.slice(0, all.lastIndexOf(' ', most) > 0 ? all.lastIndexOf(' ', most) : most)}…`;
}

export const lengthWords = (seconds: number): string => {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
};
