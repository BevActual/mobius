import { cutLength, isCard, MAX_CAPTIONS, shotLength, speedOf, type Caption, type Cut } from '../../common/media/cut-format';

/** Captions written from what is said: which parts of which clips to listen to, and the words back on the film. */

/** Words said from `start` to `end` seconds of their clip. */
export interface Said { start: number; end: number; text: string }
/** A part of a clip the film plays with its sound on, in the clip's own time. */
export interface Part { clip: string; from: number; to: number }

/** The parts of clips the film is heard to play, each once however often it is used: shots and the sounds under them. */
export function partsHeard(cut: Cut): Part[] {
  const all: Part[] = [
    ...cut.shots.filter((s) => !isCard(s) && (s.volume ?? 1) > 0).map((s) => ({ clip: s.clip, from: s.in, to: s.out })),
    ...(cut.sounds ?? []).filter((s) => s.volume > 0).map((s) => ({ clip: s.clip, from: s.in, to: s.out })),
  ];
  const clips = [...new Set(all.map((p) => p.clip))];
  return clips.flatMap((clip) => {
    const out: Part[] = [];
    for (const p of all.filter((x) => x.clip === clip && x.to > x.from).sort((a, b) => a.from - b.from)) {
      const last = out.at(-1);
      if (last && p.from <= last.to) last.to = Math.max(last.to, p.to);
      else out.push({ ...p });
    }
    return out;
  });
}

/** The most letters shown at once: two lines, as subtitles are read. */
const MOST = 84;

/** Words split where a reader would pause: at the ends of sentences, then at commas, then between words. */
export function readable(text: string, most = MOST): string[] {
  const words = text.replace(/\s+/g, ' ').trim();
  if (words.length <= most) return words ? [words] : [];
  const head = words.slice(0, most + 1);
  // Not so early that a word or two stand alone.
  const after = (marks: RegExp) => { let at = -1; for (const m of head.matchAll(marks)) if (m.index >= most / 4) at = m.index + m[0].length; return at; };
  let at = after(/[.!?…]["”’)]?(?= )/g);
  if (at < 0) at = after(/[,;:](?= )/g);
  if (at < 0) at = head.lastIndexOf(' ');
  if (at <= 0) at = most;
  return [words.slice(0, at).trim(), ...readable(words.slice(at), most)].filter(Boolean);
}

/** What a listener writes for a sound that is not speech, such as "[Music]" or "(applause)". */
const noise = (text: string) => !/[\p{L}\p{N}]/u.test(text.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ''));
/** The words a listener wrote, tidy; empty when it only heard a sound. */
export const wordsOf = (text: string): string => (noise(text) ? '' : text.replace(/\s+/g, ' ').trim());

/**
 * One stretch of a clip as written down: each piece at its own time where the listener gave times, else the words
 * shared out over the stretch by their length.
 */
export function saidIn(from: number, to: number, heard: { text: string; segments?: readonly Said[] }): Said[] {
  const pieces = heard.segments?.length ? heard.segments.map((s) => ({ start: from + s.start, end: Math.min(to, from + s.end), text: s.text })) : [{ start: from, end: to, text: heard.text }];
  return pieces.filter((p) => p.end > p.start && !noise(p.text)).flatMap((p) => {
    const lines = readable(p.text);
    const letters = lines.reduce((n, l) => n + l.length, 0);
    let at = p.start;
    return lines.map((text) => {
      const start = at;
      at += ((p.end - p.start) * text.length) / letters;
      return { start, end: at, text };
    });
  });
}

/** The least time words stay up, when nothing follows them. */
const LEAST = 1;

/** What was said, at the moments the film says it. Words belong to the shot or sound that plays most of them. */
export function captionsFrom(cut: Cut, said: ReadonlyMap<string, readonly Said[]>): Caption[] {
  const out: Omit<Caption, 'id'>[] = [];
  const total = cutLength(cut);
  const place = (clip: string, from: number, to: number, at: number, speed: number) => {
    for (const s of said.get(clip) ?? []) {
      const middle = (s.start + s.end) / 2;
      if (middle < from || middle >= to) continue;
      const start = at + (Math.max(from, s.start) - from) / speed;
      if (start < total) out.push({ at: start, end: Math.min(total, at + (Math.min(to, s.end) - from) / speed), text: s.text });
    }
  };
  let at = 0;
  for (const s of cut.shots) {
    if (!isCard(s) && (s.volume ?? 1) > 0) place(s.clip, s.in, s.out, at, speedOf(s));
    at += shotLength(s);
  }
  for (const s of cut.sounds ?? []) if (s.volume > 0) place(s.clip, s.in, s.out, s.at, 1);
  out.sort((a, b) => a.at - b.at);
  return out.slice(0, MAX_CAPTIONS).map((c, i) => ({ ...c, id: `c${i + 1}`, end: Math.max(c.end, Math.min(c.at + LEAST, out[i + 1]?.at ?? total)) }));
}

/** Video's calls, or Recorder's: whoever keeps the clip. */
type Bridge = Pick<NonNullable<Window['mobius']['video']>, 'spoken' | 'writeDown' | 'doneListening'>;
/** `setup`: nobody listens yet, so Settings is where to go. */
export class CannotListen extends Error { constructor(message: string, readonly setup: boolean) { super(message); } }

/** What the host says when a stretch held sound but no words. */
const NOTHING = 'No speech was heard.';

/** Listens to every part and answers what was said in each clip. `progress` goes from 0 to 1; stops when told. */
export async function listenTo(video: Bridge, project: string, parts: readonly Part[], progress: (done: number) => void, stop: AbortSignal): Promise<Map<string, Said[]>> {
  if (!video.spoken || !video.writeDown) throw new CannotListen('This version of Mobius cannot write captions.', false);
  const said = new Map<string, Said[]>();
  const all = parts.reduce((n, p) => n + p.to - p.from, 0);
  let before = 0;
  let unheard = '';
  let heardOne = false;
  try {
    for (const part of parts) {
      stop.throwIfAborted();
      const found = await video.spoken(project, part.clip, part.from, part.to);
      stop.throwIfAborted();
      // One clip with no sound (a screen recording, a picture) does not stop the rest.
      if (!('stretches' in found)) unheard ||= found.message;
      else {
        heardOne = true;
        for (const [from, to] of found.stretches) {
          const got = await video.writeDown(project, part.clip, from, to);
          stop.throwIfAborted();
          if (got.ok) said.set(part.clip, [...(said.get(part.clip) ?? []), ...saidIn(from, to, got)]);
          else if (got.error !== NOTHING) throw new CannotListen(got.error ?? got.message ?? 'Mobius could not listen.', !!got.setup);
          progress((before + to - part.from) / all);
        }
      }
      before += part.to - part.from;
      progress(before / all);
    }
  } finally {
    void video.doneListening?.();
  }
  if (!heardOne && unheard) throw new CannotListen(unheard, false);
  return said;
}

/** Who a clip's sound goes to when it leaves this computer, for saying so before it does; null when it stays. */
export function listensAway(first: string, fallback: string): string | null {
  const away = [first, fallback].map((w) => (w === 'elevenlabs' ? 'ElevenLabs' : w === 'chat' ? 'your chat model’s server' : null)).filter((w) => w !== null);
  return away.length ? [...new Set(away)].join(' or ') : null;
}
