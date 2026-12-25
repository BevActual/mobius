// What PaintCanvas is given, and what one part of it needs from a part that comes after.
import type { PaintingStyle } from '../paint-by-hand';
import type { FilterKind } from '../paint-filter';
import type { ToVideo } from '../PaintToVideo';
import type { PaintLayer, PaintState } from '../usePaint';

export interface PaintCanvasGiven {
  paint: PaintState;
  toVideo: ToVideo | undefined;
  onNew: () => void;
  onOpen: () => void;
  onPictures: () => void;
}

/** Filled once every part has run, so it is only read by what happens after: a press, a key, an effect. */
export interface Later {
  cloned: (mask: HTMLCanvasElement, c: { from: HTMLCanvasElement; dx: number; dy: number; }) => HTMLCanvasElement;
  filt: { kind: FilterKind; amount: number; layer: PaintLayer; before: ImageData; inside: Uint8ClampedArray | null; } | null;
  repaint: { style: PaintingStyle; detail: number; progress: number | null; } | null;
}
