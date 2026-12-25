/** The Rendered look's shapes prepared off the page's thread, so the window stays live meanwhile (see scene-render.ts). */
import type { Geometry } from './scene-format';
import { traceShapes, type Part, type Shapes } from './scene-trace';

/** A scene to prepare: its parts, and the shapes among them that were not sent before. */
export interface TraceAsk { parts: Part[]; shapes: [string, Geometry][] }
export type TraceAnswer = { traced: Shapes } | { problem: string };

/** The last scene's shapes, so only what is new has to be sent. */
let had = new Map<string, Geometry>();
self.onmessage = (e: MessageEvent<TraceAsk>) => {
  const { parts, shapes } = e.data, to = self as unknown as Worker, sent = new Map(shapes);
  try {
    had = new Map([...new Set(parts.map((p) => p.shape))].map((k) => [k, sent.get(k) ?? had.get(k)!]));
    const traced = traceShapes(parts, had);
    to.postMessage({ traced } satisfies TraceAnswer, [traced.places.buffer, traced.shading.buffer, traced.boxes.buffer]);
  } catch (error) { to.postMessage({ problem: error instanceof Error ? error.message : String(error) } satisfies TraceAnswer); }
};
