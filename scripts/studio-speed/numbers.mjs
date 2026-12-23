// What run.mjs saw, in numbers a person can use.

const at = (sorted, part) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] ?? 0;
const round = (n) => Math.round(n * 10) / 10;

/** Frames and pictures over `ms`: how many a second, the slow end of them, and the longest wait. */
export function frames({ frames, drawn, long }, ms) {
  const gaps = (times) => times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
  const f = gaps(frames), d = gaps(drawn);
  return {
    fps: round((frames.length * 1000) / ms), slowFrame: round(at(f, 0.95)), longestFrame: round(at(f, 1)),
    // A page that draws on the plain canvas has no pictures from the graphics card to count.
    ...(drawn.length > 1 ? { pictures: round((drawn.length * 1000) / ms), longestPicture: round(at(d, 1)) } : {}),
    held: Math.round(long.reduce((a, b) => a + b, 0)),
  };
}

const seconds = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

/** The results as lines to read. */
export const sheet = (results) => results.map((r) => `${r.app.padEnd(9)} ${r.what}: ${
  r.ms !== undefined ? seconds(r.ms)
  : r.over !== undefined ? `not done after ${seconds(r.over)}`
  : r.each !== undefined ? `${r.each} a second`
  : `${r.fps} frames a second, longest wait ${seconds(r.longestFrame)}${r.pictures !== undefined ? `; ${r.pictures} pictures a second` : ''}`}`).join('\n');
