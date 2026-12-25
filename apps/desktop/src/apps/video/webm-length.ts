/**
 * How long a WebM's picture track plays (seconds), read from the times of its pictures: the window's recorder writes no
 * length in the file. Null when it cannot be read so, or holds no pictures.
 */
export function webmSeconds(bytes: Uint8Array): number | null {
  const SEGMENT = 0x18538067, INFO = 0x1549a966, SCALE = 0x2ad7b1, TRACKS = 0x1654ae6b, TRACK = 0xae, NUMBER = 0xd7, KIND = 0x83;
  const CLUSTER = 0x1f43b675, CLUSTER_TIME = 0xe7, GROUP = 0xa0, BLOCK = 0xa1, SIMPLE = 0xa3;
  const VIDEO = 1;
  /** Read into, not over: what holds the rest. One of unknown size (as a recorder writes them) runs to the end. */
  const holds = new Set([SEGMENT, INFO, TRACKS, TRACK, CLUSTER, GROUP]);
  let at = 0;
  /** A number as EBML writes it: its first byte's leading zeros say how many bytes follow. */
  const varint = (keepMark: boolean): number | null => {
    const first = bytes[at];
    if (first === undefined || first === 0) return null;
    const size = Math.clz32(first) - 23;
    if (at + size > bytes.length) return null;
    let value = keepMark ? first : first & ((1 << (8 - size)) - 1);
    for (let i = 1; i < size; i++) value = value * 256 + bytes[at + i]!;
    at += size;
    return value;
  };
  const whole = (from: number, size: number) => { let v = 0; for (let i = 0; i < size; i++) v = v * 256 + (bytes[from + i] ?? 0); return v; };
  let scale = 1_000_000, cluster = 0, track = 0, video: number | null = null;
  let first: number | null = null, last = 0, pictures = 0;
  while (at < bytes.length) {
    const id = varint(true);
    const size = id === null ? null : varint(false);
    if (id === null || size === null) break;
    if (holds.has(id)) continue;
    const from = at;
    if (from + size > bytes.length) break;
    if (id === SCALE) scale = whole(from, size);
    else if (id === NUMBER) track = whole(from, size);
    else if (id === KIND) { if (whole(from, size) === VIDEO) video ??= track; }
    else if (id === CLUSTER_TIME) cluster = whole(from, size);
    else if (id === SIMPLE || id === BLOCK) {
      const of = varint(false);
      if (of !== null && of === video && at + 2 <= bytes.length) {
        const time = cluster + ((whole(at, 2) << 16) >> 16);
        first = first === null ? time : Math.min(first, time);
        last = Math.max(last, time);
        pictures++;
      }
    }
    at = from + size;
  }
  if (first === null) return null;
  // The last picture shows for as long as the others do.
  const span = last - first;
  return ((span + (pictures > 1 ? span / (pictures - 1) : 0)) * scale) / 1e9;
}
