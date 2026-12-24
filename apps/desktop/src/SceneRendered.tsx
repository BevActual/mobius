import './scene-rendered.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Camera } from './cad-view';
import type { SceneDoc, SceneObject } from './scene-format';
import { SceneRender, renderShape, type Pictures } from './scene-render';
import { geometryCache } from './scene-view';

/** How deep the view goes before it rests. */
const DEEP = 400;
/** The most pixels drawn at once: a larger view is drawn at this many and shown a little larger. */
const MOST = 3.2e6;
/** After a change, how long the plain Lit look may stand in for a picture that is not there yet. */
const PATIENCE = 90;

/**
 * The Rendered look under the view (scene-trace-gl.ts). While the view is turned, a small quick picture follows it;
 * once it stands still, the full one takes over and grows cleaner. `onPicture` says whether there is a picture of what
 * is asked for now: until there is, the view shows the Lit look over this one, so nothing ever waits for it.
 */
export function SceneRendered({ doc, cam, fov, camera, pictures, picturesIn, busy, paused, onPicture, onFail }: {
  doc: SceneDoc; cam: Camera; fov: number;
  /** The camera looked through: its lens, blur and exposure. */
  camera: SceneObject['camera'] | null;
  pictures: Pictures; picturesIn: number;
  /** Something is being changed by the moment (dragged, sculpted, played): the picture waits until it is done. */
  busy: boolean;
  /** A picture or film is being made: the graphics card is left to it. */
  paused: boolean;
  onPicture: (there: boolean) => void; onFail: (why: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const geometry = useMemo(() => geometryCache(renderShape), []);
  const [done, setDone] = useState(0);
  const now = useRef({ doc, cam, fov, camera, pictures, busy, paused, onPicture, onFail });
  now.current = { doc, cam, fov, camera, pictures, busy, paused, onPicture, onFail };
  /** When the scene, and when the eye, last changed. */
  const since = useRef({ doc: 0, eye: 0, put: false });
  useEffect(() => { since.current.doc = performance.now(); since.current.put = false; }, [doc, picturesIn]);
  useEffect(() => { since.current.eye = performance.now(); }, [cam, fov, camera]);

  useEffect(() => {
    const el = canvas.current!;
    let render: SceneRender, raf = 0, there = false, shown = 0, last = 0, quick = false, eye = '', told = -1;
    const say = (v: boolean) => { if (v !== there) { there = v; now.current.onPicture(v); } };
    try { render = new SceneRender(el); } catch (e) { now.current.onFail(e instanceof Error ? e.message : String(e)); return undefined; }
    const tell = (v: number) => { const p = Math.floor(v * 20) / 20; if (p !== told) { told = p; setDone(p); } };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const n = now.current, t = performance.now(), T = render.tracer;
      try {
        if (T.lost) throw new Error('The graphics card stopped the Rendered look. Choose it again to go on.');
        if (n.busy) { say(false); return; }
        if (n.paused) return;
        // The shapes are prepared once the last change is a moment old, not for every step of a slider.
        if (!since.current.put) { if (t - since.current.doc < 60 && there) return; render.put(n.doc, geometry, n.pictures); since.current.put = true; shown = 0; since.current.doc = performance.now(); }
        if (!render.ready) return;
        const w0 = Math.max(1, el.clientWidth), h0 = Math.max(1, el.clientHeight), dpr = window.devicePixelRatio || 1, k = Math.min(dpr, Math.sqrt(MOST / (w0 * h0)));
        const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k)), key = JSON.stringify([n.cam, n.fov, n.camera, w, h]);
        render.from(n.cam, n.fov, w, h, n.camera);
        if (key !== eye) { eye = key; shown = 0; quick = true; }
        const moving = t - since.current.eye < 160;
        if (quick) {
          // A third of the size, a few samples: enough to follow the view.
          const s = T.step('quick', Math.ceil(w / 3), Math.ceil(h / 3), 6);
          if (s > shown) { shown = s; T.show('quick', w, h); say(true); last = t; }
          else if (!shown && t - Math.max(since.current.eye, since.current.doc) > PATIENCE) say(false);
          if (s >= 6 || (s > 0 && !moving)) { if (!moving) { quick = false; shown = 0; } }
          return;
        }
        const s = T.step('fine', w, h, DEEP);
        tell(T.progress('fine') / DEEP);
        if (s > shown && (s === DEEP || shown < 2 || t - last > Math.max(12 * T.showing, Math.min(1500, 120 * Math.sqrt(s))))) { shown = s; T.show('fine'); say(true); last = t; }
      } catch (e) { cancelAnimationFrame(raf); say(false); n.onFail(e instanceof Error ? e.message : String(e)); }
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); if (there) now.current.onPicture(false); render.dispose(); };
  }, [geometry]);
  return (
    <>
      <canvas ref={canvas} className="scene-rendered" aria-hidden="true" />
      {done > 0 && done < 1 && !paused && !busy && <div className="scene-refining" role="progressbar" aria-label="Refining the picture" aria-valuenow={Math.round(done * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${done * 100}%` }} /></div>}
    </>
  );
}
