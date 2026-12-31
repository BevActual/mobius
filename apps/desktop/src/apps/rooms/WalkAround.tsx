import { useEffect, useMemo, useRef, useState } from 'react';
import { FOV, VIEWS, framing } from '../cad/cad-view';
import { SceneRenderer, geometryCache } from '../3d/scene-view';
import type { Vec3 } from '../3d/scene-format';
import type { Home } from './rooms-format';
import { atHour } from './rooms-day';
import { toScene, wallsInTheWay } from './rooms-scene';
import { surfacePicture } from './rooms-surfaces';

const LOOK = { yaw: VIEWS['3d'].yaw, pitch: (50 * Math.PI) / 180 };
/** In the evening, with its lamps on, on the dark of the picture's own edge. */
const EVENING = 18, GROUND = '#14161b';

/**
 * The home in 3D as one small still picture beside the plan; a press goes into 3D. It is drawn once the home has been
 * left alone for a moment, never while something is dragged, and waits longer on a computer that is slow at it.
 */
export function WalkAround({ home, busy, geometry, onOpen }: { home: Home; /** Something is being moved or drawn. */ busy: boolean; geometry: ReturnType<typeof geometryCache>; onOpen: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), view = useRef<SceneRenderer | null>(null), took = useRef(0);
  const [state, setState] = useState<'waiting' | 'drawn' | 'none'>('waiting');
  useEffect(() => () => { view.current?.dispose(); view.current = null; }, []);
  const side = useMemo(() => Math.round((LOOK.yaw * 180) / Math.PI / 15) * 15, []);
  useEffect(() => {
    if (busy || state === 'none') return undefined;
    let idle = 0;
    const draw = () => {
      const el = canvas.current;
      if (!el) return;
      const from = performance.now();
      try {
        if (!view.current) { const v = new SceneRenderer(el); v.look = 'lit'; v.clean = true; v.pictures = surfacePicture; view.current = v; }
        const doc = atHour(toScene(home, { cut: wallsInTheWay(home, side), ground: GROUND }), EVENING);
        const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
        for (const o of doc.objects) { if (o.id === 'ground') continue; const p = o.mesh?.positions ?? []; for (let i = 0; i < p.length; i++) { const k = i % 3; min[k] = Math.min(min[k]!, p[i]!); max[k] = Math.max(max[k]!, p[i]!); } }
        if (min[0] === Infinity) return;
        el.width = Math.round(el.clientWidth * devicePixelRatio); el.height = Math.round(el.clientHeight * devicePixelRatio);
        const cam = framing(min, max, LOOK, el.width / Math.max(1, el.height), 4);
        view.current.draw(doc, geometry, { ...cam, dist: cam.dist * 0.88 }, FOV);
        setState('drawn');
      } catch { setState('none'); }
      took.current = performance.now() - from;
    };
    const wait = window.setTimeout(() => { if (window.requestIdleCallback) idle = window.requestIdleCallback(draw, { timeout: 1000 }); else draw(); }, Math.min(10_000, Math.max(500, took.current * 6)));
    return () => { window.clearTimeout(wait); if (idle) window.cancelIdleCallback?.(idle); };
  }, [home, busy, geometry, side, state === 'none']); // eslint-disable-line react-hooks/exhaustive-deps
  if (state === 'none') return null;
  return (
    <button type="button" className="rooms-around" data-drawn={state === 'drawn' || undefined} title="See the home in 3D" onClick={onOpen}>
      <canvas ref={canvas} aria-hidden="true" /><span>Walk around</span>
    </button>
  );
}
