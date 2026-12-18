import { MAX_CAPTIONS, type Caption, type Cut } from './cut-format';

/** `00:01:02,500` (SubRip) or `01:02.500` (WebVTT) in seconds, or null. */
export function srtTime(text: string): number | null {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})$/.exec(text.trim());
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, '0')) / 1000;
}

/** Seconds as SubRip writes them: `00:01:02,500`. */
export function srtStamp(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}`;
}

/** The captions of an .srt or .vtt file, in order; numbering, styling tags and cue settings are left out. */
export function parseSrt(text: string): Caption[] {
  const out: Caption[] = [];
  const blocks = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [from, rest] = lines[at]!.split('-->');
    const start = srtTime(from ?? '');
    const end = srtTime((rest ?? '').trim().split(/\s+/)[0] ?? '');
    const words = lines.slice(at + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '').trim().slice(0, 300);
    if (start === null || end === null || !words) continue;
    out.push({ id: `c${out.length + 1}`, at: Math.round(start * 100) / 100, end: Math.round(Math.max(start + 0.2, end) * 100) / 100, text: words });
    if (out.length >= MAX_CAPTIONS) break;
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Captions as an .srt file. */
export function toSrt(captions: readonly Caption[]): string {
  return captions.map((c, i) => `${i + 1}\n${srtStamp(c.at)} --> ${srtStamp(c.end)}\n${c.text}\n`).join('\n');
}

/** The words shown `t` seconds into the film, if any (the later caption when two meet). */
export function captionAt(cut: Cut, t: number): Caption | null {
  let found: Caption | null = null;
  for (const c of cut.captions ?? []) {
    if (c.at > t) break;
    if (t < c.end) found = c;
  }
  return found;
}

const newId = (cut: Cut) => { let n = (cut.captions?.length ?? 0) + 1; while (cut.captions?.some((c) => c.id === `c${n}`)) n += 1; return `c${n}`; };
const sorted = (list: Caption[]): Caption[] => [...list].sort((a, b) => a.at - b.at);
const tidy = (c: Caption): Caption => {
  const at = Math.round(Math.max(0, c.at) * 100) / 100;
  return { ...c, at, end: Math.round(Math.max(at + 0.2, c.end) * 100) / 100, text: c.text.replace(/\r/g, '').slice(0, 300) };
};

/** A new caption at `at`, two seconds long or up to the next one; answers the cut and its id. */
export function addCaption(cut: Cut, at: number, text = ''): { cut: Cut; id: string } {
  const id = newId(cut);
  const next = (cut.captions ?? []).find((c) => c.at > at + 0.2);
  const caption = tidy({ id, at, end: next ? Math.min(at + 2, next.at) : at + 2, text });
  return { cut: { ...cut, captions: sorted([...(cut.captions ?? []), caption]).slice(0, MAX_CAPTIONS) }, id };
}

export function changeCaption(cut: Cut, id: string, change: Partial<Omit<Caption, 'id'>>): Cut {
  return { ...cut, captions: sorted((cut.captions ?? []).map((c) => (c.id === id ? tidy({ ...c, ...change }) : c))) };
}

export function removeCaption(cut: Cut, id: string): Cut {
  const captions = (cut.captions ?? []).filter((c) => c.id !== id);
  const next: Cut = { ...cut, captions };
  if (!captions.length) delete next.captions;
  return next;
}

/** The cut with these captions in place of its own (an .srt read in). */
export function withCaptions(cut: Cut, captions: readonly Caption[]): Cut {
  const next: Cut = { ...cut, captions: sorted(captions.map(tidy)).slice(0, MAX_CAPTIONS) };
  if (!next.captions!.length) delete next.captions;
  return next;
}
