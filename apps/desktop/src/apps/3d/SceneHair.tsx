import { HAIRS, HAIR_KINDS, HAIR_LIMITS, newHair, type Hair } from './scene-hair';
import { Button, Slider, Switch } from '../../ui';

const long = (v: number) => (v < 0.01 ? `${Math.round(v * 10000) / 10} mm` : v < 1 ? `${Math.round(v * 1000) / 10} cm` : `${Math.round(v * 100) / 100} m`);
const part = (v: number) => `${Math.round(v * 100)}%`;

/** What hair is like: how long, how it falls and curls. */
export function HairLines<H extends Omit<Hair, 'colour'>>({ hair: h, most = 3, change }: { hair: H; /** The longest it can be made here, in metres. */ most?: number; change: (to: Partial<Omit<Hair, 'colour'>>, drag: string) => void }) {
  return <>
    <Slider label="Length" value={h.long} min={HAIR_LIMITS.long[0]} max={most} step={0.001} scale="log" format={long} onChange={(v) => change({ long: v }, 'hair long')} />
    <Slider label="Strands" value={h.many} min={HAIR_LIMITS.many[0]} max={HAIR_LIMITS.many[1]} step={100} scale="log" format={(v) => v.toLocaleString('en')} onChange={(v) => change({ many: Math.round(v) }, 'hair many')} />
    <Slider label="Thick" value={h.thick} min={0.0002} max={0.05} step={0.0001} scale="log" format={long} onChange={(v) => change({ thick: v }, 'hair thick')} />
    {([['Curl', 'curl'], ['Tufts', 'tuft'], ['Hangs', 'hang'], ['Lies flat', 'flat'], ['Uneven', 'vary']] as const).map(([label, k]) => <Slider key={k} label={label} value={h[k]} min={0} max={1} step={0.01} format={part} onChange={(v) => change({ [k]: v }, `hair ${k}`)} />)}
  </>;
}

/** Hair and fur on what is chosen: four to begin with, and what it is like. */
export function HairGroup({ hair, size, edit }: { hair: Hair | undefined; /** How wide the shape is, at its widest. */ size: number; edit: (fn: (had: Hair | undefined) => Hair | undefined, drag?: string) => void }) {
  return (
    <div className="scene-group" role="group" aria-label="Hair and fur">
      <strong>Hair and fur</strong>
      <div className="scene-made" role="group" aria-label="Kinds of hair">
        {HAIR_KINDS.map((k) => <button key={k} type="button" data-made={`hair-${k}`} onClick={() => edit((had) => newHair(k, size, had?.colour))}><i aria-hidden="true" /><span>{HAIRS[k].label}</span></button>)}
      </div>
      {hair && <>
        <label className="scene-line"><span>Hair color</span><input type="color" aria-label="Hair color" value={hair.colour} onChange={(e) => { const colour = e.target.value; edit((had) => had && { ...had, colour }, 'hair colour'); }} /></label>
        <HairLines hair={hair} change={(to, drag) => edit((had) => had && { ...had, ...to }, drag)} />
        <Switch label="Only on top" checked={!!hair.top} onChange={(on) => edit((had) => { if (!had) return had; const { top: _top, ...rest } = had; return on ? { ...rest, top: true } : rest; })} />
        <div className="scene-row"><Button kind="quiet" onClick={() => edit(() => undefined)}>Take it off</Button></div>
      </>}
    </div>
  );
}
