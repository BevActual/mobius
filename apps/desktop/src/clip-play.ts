/**
 * Whether this window can play a clip itself. Chromium as Mobius ships it has no H.264 or AAC decoder (those need a
 * codec build, docs/design/cef-window.md), so an MP4 film may not play in the window while the same file plays in the
 * computer's own player. The apps ask before they try, and offer the person's player in place of a blank picture.
 */

/** What the window is asked about for each kind of file: the codecs such a file almost always holds. */
const ASKED: Readonly<Record<string, string>> = {
  mp4: 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',
  m4v: 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',
  mov: 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',
  m4a: 'audio/mp4; codecs="mp4a.40.2"',
  m4b: 'audio/mp4; codecs="mp4a.40.2"',
  aac: 'audio/mp4; codecs="mp4a.40.2"',
};

/** The type the window is asked about for a file name; null for kinds every Chromium plays (WebM, MP3, WAV...). */
export function askedType(name: string): string | null {
  const ending = name.toLowerCase().split(/[?#]/)[0]!.split('.').pop() ?? '';
  return ASKED[ending] ?? null;
}

let probe: HTMLMediaElement | null = null;
/** Chromium drawing without the GPU (it kept crashing, or was turned off): it says it plays H.264, but no picture
 * shows, so films are offered to the person's player as they are without the codec build. Sound still plays. */
let noPicture = false;

/** What the shell says about the engine, once at start (`uiEngine.get`). */
export function noteEngine(state: { running?: string; gpu?: boolean | null } | null | undefined): void {
  noPicture = state?.running === 'chromium' && state.gpu === false;
}
const answers = new Map<string, boolean>();

/** False when the window says it cannot play this kind of file at all; true when it can or may (then it just tries). */
export function windowPlays(name: string): boolean {
  const type = askedType(name);
  if (!type || typeof document === 'undefined') return true;
  if (noPicture && type.includes('avc1')) return false;
  let known = answers.get(type);
  if (known === undefined) {
    probe ??= document.createElement('video');
    known = probe.canPlayType(type) !== '';
    answers.set(type, known);
  }
  return known;
}

/** Words for a clip the window cannot play: says the file is fine and where it can play. */
export const ELSEWHERE_WORDS = 'This window can’t play this kind of film yet. The file is fine, and it plays in your own player.';

/** Opens a clip in the computer's own player; false (with why) when it could not. */
export async function openElsewhere(project: string, clip: string): Promise<{ ok: boolean; message?: string }> {
  const open = typeof window !== 'undefined' ? window.mobius?.video?.openElsewhere : undefined;
  if (!open) return { ok: false, message: 'Your player opens only from the app.' };
  const r = await open(project, clip);
  return r.ok ? { ok: true } : { ok: false, message: r.message };
}
