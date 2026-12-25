import type { FilmPart, FilmPlan, VideoFollower, VideoModelChoice } from '@mobius/shared';
import { MAX_CARD, freshShotId, parseCut, writeCut, type Cut, type Shot, type Sound } from '../../common/media/cut-format';
import { followerKey } from '../3d/scene-finish';
import { nearestSeconds, shotsCost } from './video-shots';

/**
 * A whole film from one ask (docs/design/film-from-one-ask.md): what each part of the plan is, what it costs with what
 * is connected here, and the cut it becomes. Making it is film-maker.ts's.
 */

/** What can make parts here: what is connected, set up and chosen. */
export interface FilmMeans {
  model: VideoModelChoice | null;
  followers: readonly VideoFollower[];
  songs: { here: boolean; makers: readonly { with: string; label: string; song: number }[] };
  /** Sounds are made on this computer only. */
  sounds: boolean;
  /** Who reads: a voice on this computer, one on an account, or none. */
  voice: 'here' | 'account' | 'none';
}

/** Who makes a part and what it costs. `cost` is in US dollars, null when it goes by the person's own plan; `cannot` says why it can't be made. */
export interface Quote { how: string; cost: number | null; cannot?: string }

export const HEARD: readonly FilmPart['kind'][] = ['song', 'line', 'sound'];
export const isShown = (p: FilmPart): boolean => !HEARD.includes(p.kind);
/** How long a shown part lasts in the film. */
export const lengthOf = (p: FilmPart): number => p.seconds ?? 4;
/** How long the planned film is. */
export const planLength = (plan: Pick<FilmPlan, 'parts'>): number => kept(plan).filter(isShown).reduce((n, p) => n + lengthOf(p), 0);
export const kept = (plan: Pick<FilmPlan, 'parts'>): FilmPart[] => plan.parts.filter((p) => !p.out);

/** The model that follows a scene's film, the one able to follow it that costs least. */
export const followerFor = (means: FilmMeans, seconds: number): VideoFollower | null =>
  [...means.followers].filter((f) => seconds <= f.longest).sort((a, b) => a.second - b.second)[0] ?? null;
/** Who makes the song: this computer, else the maker that costs least. */
export const songMaker = (means: FilmMeans): { with: string; label: string; song: number } | null =>
  means.songs.here ? { with: 'device', label: 'this computer', song: 0 } : [...means.songs.makers].sort((a, b) => a.song - b.song)[0] ?? null;

export function quoteOf(p: FilmPart, means: FilmMeans): Quote {
  const sentence = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  switch (p.kind) {
    case 'footage': return { how: 'Cut from your footage', cost: 0 };
    case 'title': return { how: 'A title card in Video', cost: 0 };
    case 'picture': return { how: 'Your picture, with a slow move', cost: 0 };
    case 'animation': return { how: 'Animated in Motion', cost: 0 };
    case 'scene': {
      if (!p.real) return { how: 'Built and filmed in 3D', cost: 0 };
      const by = followerFor(means, lengthOf(p));
      if (!by) return { how: 'Staged in 3D, then made real', cost: 0, cannot: means.followers.length ? 'It is longer than any model follows. Show it as it is, or make it shorter.' : 'Making it real needs Google Gemini or xAI connected. It can be shown as it is.' };
      return { how: `Staged in 3D, then made real by ${by.label}`, cost: by.second * lengthOf(p) };
    }
    case 'new': {
      const what = p.joins ? 'Starts and ends on the pictures beside it' : sentence(p.words ?? '');
      if (!means.model) return { how: what, cost: 0, cannot: 'No video model is connected.' };
      return { how: what, cost: shotsCost(means.model, nearestSeconds(means.model, lengthOf(p)), false, 1) };
    }
    case 'song': {
      const by = songMaker(means), what = `${sentence((p.words ?? '').replace(/[.\s]+$/, ''))}. Opens in Music`;
      return by ? { how: what, cost: by.song } : { how: what, cost: 0, cannot: 'Songs need the song maker set up in Music, or a connected service.' };
    }
    case 'line':
      if (means.voice === 'none') return { how: 'Read aloud', cost: 0, cannot: 'Mobius’s voice is off. Choose one in Settings, Voice.' };
      return { how: 'In the voice you chose for Mobius', cost: means.voice === 'here' ? 0 : null };
    case 'sound': return means.sounds ? { how: 'Made on this computer', cost: 0 } : { how: 'A sound', cost: 0, cannot: 'Sounds need the sound maker, set up in Music under Make.' };
  }
}

/** The parts that would be made if the person said so now. */
export const willMake = (plan: Pick<FilmPlan, 'parts'>, means: FilmMeans): FilmPart[] => kept(plan).filter((p) => !quoteOf(p, means).cannot);
export function totalOf(plan: Pick<FilmPlan, 'parts'>, means: FilmMeans): { cost: number; more: boolean } {
  const quotes = willMake(plan, means).map((p) => quoteOf(p, means));
  return { cost: quotes.reduce((n, q) => n + (q.cost ?? 0), 0), more: quotes.some((q) => q.cost === null) };
}
export const paidParts = (plan: Pick<FilmPlan, 'parts'>, means: FilmMeans): FilmPart[] => willMake(plan, means).filter((p) => (quoteOf(p, means).cost ?? 0) > 0);
export const priceWords = (cost: number | null): string => (cost === null ? 'On your plan' : cost <= 0 ? 'Free' : `$${Math.max(0.01, cost).toFixed(2)}`);

/** The plan's rows, as they are read: footage, lines and sounds each together, everything else by itself. */
export interface FilmRow { key: string; name: string; how: string; parts: FilmPart[] }
export function rowsOf(plan: Pick<FilmPlan, 'parts'>, means: FilmMeans): FilmRow[] {
  const rows: FilmRow[] = [];
  for (const p of plan.parts) {
    const together = p.kind === 'footage' || p.kind === 'line' || p.kind === 'sound';
    const row = together ? rows.find((r) => r.parts[0]!.kind === p.kind) : undefined;
    if (row) row.parts.push(p);
    else rows.push({ key: p.id, name: p.name, how: quoteOf(p, means).how, parts: [p] });
  }
  for (const r of rows) {
    const n = r.parts.length, p = r.parts[0]!;
    if (p.kind === 'footage') r.name = n === 1 ? '1 shot' : `${n} shots`;
    if (p.kind === 'line') { r.name = 'Your words, read'; r.how = `${r.how}, ${n === 1 ? '1 line' : `${n} lines`}`; }
    if (p.kind === 'sound') { r.name = n === 1 ? '1 sound' : `${n} sounds`; r.how = r.parts.map((x, i) => (i === 0 ? x.name.charAt(0).toUpperCase() + x.name.slice(1) : x.name)).join(', '); }
    if (p.kind === 'song') r.name = `A song${p.lyrics ? ' with singing' : ''}`;
    if (p.kind === 'new') r.name = `${p.name}, ${Math.round(lengthOf(p) * 10) / 10} s`;
  }
  return rows;
}

const TO_MAKE = '#1c1c20';
/** The film the plan becomes, with a card standing in for each shot still to be made. */
export function planCut(plan: FilmPlan, parts: readonly FilmPart[]): Cut {
  const cut: Cut = { version: 1, shots: [] };
  if (plan.shape) cut.shape = plan.shape;
  for (const p of parts) {
    if (!isShown(p)) continue;
    const id = freshShotId(cut), long = Math.round(lengthOf(p) * 100) / 100;
    const shot: Shot = p.kind === 'footage' ? { id, clip: p.clip ?? '', in: p.in ?? 0, out: Math.round(((p.in ?? 0) + long) * 100) / 100, title: p.title ?? '' }
      : p.kind === 'title' ? { id, clip: '', in: 0, out: Math.min(MAX_CARD, long), title: p.title ?? p.name, card: p.color ?? '#1d2b53' }
        : { id, clip: '', in: 0, out: Math.min(MAX_CARD, long), title: '', card: TO_MAKE, making: p.id };
    cut.shots.push(shot);
  }
  return cut;
}

/** A shot that was made, in the place of the card standing for it. Where that card was taken out, the film stays as it is. */
export function putShot(cut: Cut, part: FilmPart, clip: string, long: number): Cut {
  return { ...cut, shots: cut.shots.map((s) => {
    if (s.making !== part.id) return s;
    const { card: _card, making: _making, ...rest } = s;
    // It fills the time planned for it, or what there is of it.
    return { ...rest, clip, in: 0, out: Math.round(Math.min(long || lengthOf(part), Math.max(lengthOf(part), 0.5)) * 100) / 100, title: s.title || part.title || '' };
  }) };
}
/** The cards of parts that will not be made, taken out. */
export const withoutCards = (cut: Cut, ids: readonly string[]): Cut => ({ ...cut, shots: cut.shots.filter((s) => !s.making || !ids.includes(s.making)) });

export function putSound(cut: Cut, part: FilmPart, clip: string, long: number): Cut {
  const have = cut.sounds ?? [];
  let n = have.length + 1;
  while (have.some((s) => s.id === `a${n}`)) n++;
  const sound: Sound = { id: `a${n}`, clip, at: part.at ?? 0, in: 0, out: Math.round((long || part.seconds || 3) * 100) / 100, volume: part.kind === 'line' ? 1 : 0.5 };
  return { ...cut, sounds: [...have, sound] };
}
/** The song under the film, quieter where words are read over it. */
export const putMusic = (cut: Cut, clip: string, read: boolean): Cut => ({ ...cut, music: { clip, volume: read ? 0.3 : 0.6, fadeOut: 2 } });

/** Changes one part of a plan. */
export const withPart = (plan: FilmPlan, id: string, change: Partial<FilmPart>): FilmPlan => ({ ...plan, parts: plan.parts.map((p) => (p.id === id ? { ...p, ...change } : p)) });
/** The parts asked for that did not come: not reached before Mobius closed, or refused. */
export const unfinished = (plan: FilmPlan): FilmPart[] => kept(plan).filter((p) => p.state && p.state !== 'made');
/** What the cut was, as text to put back; null when there was no film. */
export const beforeOf = (text: string | null): string | null => (text && parseCut(text).shots.length ? writeCut(parseCut(text)) : null);
export { followerKey };
