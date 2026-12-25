import balls from '../../assets/surfaces.webp?url';
import { SURFACE, SURFACES, type Surface, type SurfaceKind } from './scene-surface';
import { Segmented, Slider } from '../../ui';

const long = (v: number) => (v < 0.01 ? `${Math.round(v * 10000) / 10} mm` : v < 1 ? `${Math.round(v * 1000) / 10} cm` : `${Math.round(v * 100) / 100} m`);

/** The surfaces to pick from, each a ball made of it. */
export function SurfaceBalls({ now, onPick }: { now: SurfaceKind | undefined; onPick: (kind: SurfaceKind) => void }) {
  return (
    <div className="scene-swatches">
      {SURFACES.map((kind, i) => <button key={kind} type="button" className="scene-swatch scene-surface" aria-label={SURFACE[kind].name} title={SURFACE[kind].name} aria-pressed={now === kind}
        style={{ backgroundImage: `url(${balls})`, backgroundSize: `${SURFACES.length * 100}% 100%`, backgroundPosition: `${(i / (SURFACES.length - 1)) * 100}% 0` }} onClick={() => onPick(kind)} />)}
    </div>
  );
}

/** What the surface chosen is like: its other color, how large, how deep, and which way it runs. */
export function SurfaceLines({ surface: s, onSurface }: { surface: Surface; onSurface: (to: Partial<Surface>, drag: string) => void }) {
  const about = SURFACE[s.kind];
  return (
    <>
      {s.kind !== 'ripples' && <label className="scene-line"><span>Second color</span><input type="color" aria-label="Second color" value={s.colour} onChange={(e) => onSurface({ colour: e.target.value }, 'second colour')} /></label>}
      <Slider label="Size" value={s.size} min={about.size / 20} max={about.size * 20} step={about.size / 100} scale="log" reset={about.size} format={long} onChange={(size) => onSurface({ size }, 'surface size')} />
      {s.kind !== 'marble' && s.kind !== 'checks' && <Slider label="Depth" value={s.depth} min={0} max={1} step={0.05} reset={about.depth} hideValue onChange={(depth) => onSurface({ depth }, 'surface depth')} />}
      {about.grain && <Segmented<'x' | 'y' | 'z'> label="The way its grain runs" wide value={s.along ?? 'x'} onChange={(along) => onSurface({ along }, 'surface along')} choices={[{ value: 'x', label: 'Along X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Up' }]} />}
    </>
  );
}
