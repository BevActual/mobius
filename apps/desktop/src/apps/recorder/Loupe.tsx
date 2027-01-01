import { useLayoutEffect, useRef } from 'react';

/** How many of the picture's points are shown each way, and how big each is. */
const SEEN = 15, TIMES = 8;

/**
 * A magnifier beside the pointer while a part is chosen: the points around it, the one under it framed, so an edge is
 * met exactly. `at` is that point in the picture; `x` and `y` are the same place as shares of what it is shown in.
 */
export function Loupe({ picture, width, height, at, x, y }: { picture: CanvasImageSource; width: number; height: number; at: { x: number; y: number }; x: number; y: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const px = Math.min(width - 1, Math.max(0, Math.floor(at.x))), py = Math.min(height - 1, Math.max(0, Math.floor(at.y)));
  useLayoutEffect(() => {
    const g = canvas.current?.getContext('2d');
    if (!g) return;
    const half = (SEEN - 1) / 2, size = SEEN * TIMES;
    g.fillStyle = '#17181c';
    g.fillRect(0, 0, size, size);
    g.imageSmoothingEnabled = false;
    g.drawImage(picture, px - half, py - half, SEEN, SEEN, 0, 0, size, size);
    g.lineWidth = 1;
    g.strokeStyle = '#fff';
    g.strokeRect(half * TIMES - 0.5, half * TIMES - 0.5, TIMES + 1, TIMES + 1);
    g.strokeStyle = '#000';
    g.strokeRect(half * TIMES - 1.5, half * TIMES - 1.5, TIMES + 3, TIMES + 3);
  }, [picture, px, py]);
  return (
    <div className="rec-loupe" aria-hidden="true" data-x={x > 0.7 ? 'left' : 'right'} data-y={y > 0.65 ? 'above' : 'below'} style={{ left: `${x * 100}%`, top: `${y * 100}%` }}>
      <canvas ref={canvas} width={SEEN * TIMES} height={SEEN * TIMES} />
      <span>{px}, {py}</span>
    </div>
  );
}
