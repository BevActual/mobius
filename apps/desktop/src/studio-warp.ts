// Warp markers on an audio clip (Ableton Live 12 manual, 9.2 "Warp Markers"): each pins a frame of the file to a beat
// of the clip, and the engine stretches the sound between them (mobius-audio sample.rs `Placed::new` reads them the
// same way). With two or more, the stretch between the first two carries on before them and the last two's after them;
// with one, the file plays on either side of it at its own tempo; with none, from its offset at its tempo.

import type { ClipAudio } from './song-format';

export interface Marker { sample: number; beat: number }

/** The markers in beat order, as the engine sorts them, with duplicates of a beat dropped. */
function sorted(markers: readonly Marker[]): Marker[] {
  const list = [...markers].filter((m) => Number.isFinite(m.beat) && Number.isFinite(m.sample)).sort((a, b) => a.beat - b.beat);
  return list.filter((m, i) => i === 0 || Math.abs(m.beat - list[i - 1]!.beat) > 1e-9);
}

/** The straight lines the engine plays: each a beat and the file's frame on it. */
function lines(a: ClipAudio, rate: number, tempo: number): Marker[] {
  const perBeat = (bpm: number) => (60 / bpm) * rate;
  const bpm = a.bpm && a.bpm > 0 ? a.bpm : tempo;
  const start = Math.max(0, a.offset ?? 0) * rate;
  const markers = sorted(a.markers ?? []);
  if (!a.warp) return [{ beat: 0, sample: start }, { beat: 1, sample: start + perBeat(tempo) }];
  if (markers.length >= 2) return markers;
  if (markers.length === 1) return [markers[0]!, { beat: markers[0]!.beat + 1, sample: markers[0]!.sample + perBeat(bpm) }];
  return [{ beat: 0, sample: start }, { beat: 1, sample: start + perBeat(bpm) }];
}

/** The file's frame (at `rate`) that plays on `beat` of the clip. */
export function frameAt(a: ClipAudio, beat: number, rate: number, tempo: number): number {
  const map = lines(a, rate, tempo);
  let i = map.findIndex((m) => m.beat > beat);
  i = i < 0 ? map.length - 1 : Math.max(1, i);
  const p = map[i - 1]!, q = map[i]!;
  return p.sample + ((beat - p.beat) / (q.beat - p.beat)) * (q.sample - p.sample);
}

/**
 * A marker added at `beat` (a double-click on the strip), pinning the frame that plays there now, so nothing moves
 * until it is dragged. The first one also pins the clip's start, so dragging it stretches the sound before it rather
 * than sliding the whole clip (as Live puts one at the start).
 */
export function addMarker(a: ClipAudio, beat: number, rate: number, tempo: number): Marker[] {
  const markers = sorted(a.markers ?? []);
  const pin = (b: number): Marker => ({ beat: b, sample: Math.max(0, Math.round(frameAt(a, b, rate, tempo))) });
  const next = markers.length === 0 && beat > 1e-6 ? [pin(0), pin(beat)] : [...markers, pin(beat)];
  return sorted(next);
}

/** The marker at `index` (in beat order) moved to `beat`, kept between its neighbours (a sixty-fourth note clear). */
export function moveMarker(markers: readonly Marker[], index: number, beat: number): Marker[] {
  const list = sorted(markers);
  const gap = 1 / 16;
  const lo = index > 0 ? list[index - 1]!.beat + gap : -Infinity;
  const hi = index < list.length - 1 ? list[index + 1]!.beat - gap : Infinity;
  if (!list[index]) return list;
  list[index] = { ...list[index]!, beat: Math.min(hi, Math.max(lo, beat)) };
  return list;
}

/** The marker at `index` taken out. */
export function removeMarker(markers: readonly Marker[], index: number): Marker[] {
  return sorted(markers).filter((_, i) => i !== index);
}

/** The markers in beat order, for drawing. */
export function markersOf(a: ClipAudio): Marker[] {
  return sorted(a.markers ?? []);
}
