import { useState } from 'react';
import { AutomationLane, Button, Menu, Segmented, Select, type AutomationPoint } from '../../ui';
import { SHAPER_LANES, type AutoPoint, type Effect, type ShaperLane } from './song-format';
import { READY_CURVES, SHAPER_NAMES, SHAPER_REST, TIME_REST, timeAtRest } from './studio-shaper';

/**
 * Beat Shaper's panel: one round of the beat to draw on, for one thing at a time (its volume, filter, place, width, drive
 * or which moment is heard), with curves to start from. A dot marks each thing with a curve.
 */

type Shaper = Extract<Effect, { kind: 'beatshaper' }>;

const ROUNDS = [{ value: '1', label: '1/16' }, { value: '2', label: '1/8' }, { value: '4', label: '1/4' }, { value: '8', label: '1/2' }, { value: '16', label: '1 Bar' }, { value: '32', label: '2 Bars' }, { value: '64', label: '4 Bars' }];
const BANDS = [{ value: 'all', label: 'All of it' }, { value: 'low', label: 'Lows' }, { value: 'mid', label: 'Middle' }, { value: 'high', label: 'Highs' }] as const;
/** How far the drawing is wide, in the lane's own beats, whatever the round's length: its points are kept from 0 to 1. */
const SPAN = 4;

/** Knobs that do nothing as it is set: Resonance with no filter curve, and the splits its band has no edge at. */
export const shaperIdle = (e: Shaper, k: string) => (k === 'resonance' && !e.curves.filter) || (k === 'lowFreq' && e.band !== 'low' && e.band !== 'mid') || (k === 'highFreq' && e.band !== 'high' && e.band !== 'mid');

const side = (v: number) => Math.round(Math.abs(v - 0.5) * 200);
/** A curve's value in words. */
function words(lane: ShaperLane, v: number): string {
  if (lane === 'filter') return side(v) < 3 ? 'Open' : v < 0.5 ? `${side(v)}% closed` : `${side(v)}% thinner`;
  if (lane === 'pan') return side(v) < 1 ? 'Center' : `${side(v)}% ${v < 0.5 ? 'left' : 'right'}`;
  if (lane === 'width') return `${Math.round(v * 200)}%`;
  if (lane === 'time') return `${Math.round(v * 100)}% of the way`;
  return `${Math.round(v * 100)}%`;
}

export function ShaperPanel({ effect, onChange }: { effect: Shaper; onChange: (fn: (e: Effect) => void, tag?: string) => void }) {
  // Opens on what is drawn.
  const [lane, setLane] = useState<ShaperLane>(() => SHAPER_LANES.find((l) => effect.curves[l]) ?? 'volume');
  const [draw, setDraw] = useState(false);
  const drawn = effect.curves[lane];
  const points = (drawn ?? (lane === 'time' ? TIME_REST : [])).map((p) => ({ ...p, beat: p.beat * SPAN }));
  const put = (next: readonly AutoPoint[] | undefined, tag: string) => onChange((e) => {
    const s = e as Shaper, curves = { ...s.curves };
    if (!next?.length || (lane === 'time' && timeAtRest(next))) delete curves[lane]; else curves[lane] = next.map((p) => ({ ...p }));
    s.curves = curves;
  }, tag);
  const move = (next: AutomationPoint[]) => put(next.map((p) => ({ ...p, beat: Math.round((p.beat / SPAN) * 1e6) / 1e6 })), `fx:curve:${lane}`);
  const round = ROUNDS.some((r) => Number(r.value) === effect.rate) ? ROUNDS : [...ROUNDS, { value: String(effect.rate), label: `${Number(effect.rate.toFixed(2))}/16` }];
  return <>
    <Segmented label="Moves" value={lane} choices={SHAPER_LANES.map((l) => ({ value: l, label: SHAPER_NAMES[l], icon: effect.curves[l] ? <span className="studio-shaper-dot" /> : undefined }))} onChange={setLane} />
    <AutomationLane className="studio-shaper-lane" label={`${SHAPER_NAMES[lane]} curve`} points={points} beats={SPAN} pxPerBeat={105} grid={0.25} beatsPerBar={1} head={false}
      empty={lane === 'time' ? 0 : SHAPER_REST[lane]} draw={draw} format={(v) => words(lane, v)} onChange={move} />
    <div className="studio-shaper-row">
      <Select label="Goes round every" value={String(effect.rate)} choices={round} onChange={(v) => onChange((e) => { (e as Shaper).rate = Number(v); }, 'fx:rate')} />
      <Menu label="Ready curves" entries={Object.entries(READY_CURVES[lane]).map(([name, curve]) => ({ label: name, run: () => put(curve, 'preset') }))} trigger={<Button kind="quiet">Ready curves</Button>} />
      <Button kind="quiet" pressed={draw} onClick={() => setDraw(!draw)}>Draw steps</Button>
      <Button kind="quiet" disabled={!drawn} onClick={() => put(undefined, 'preset')}>Clear</Button>
    </div>
  </>;
}

/** Which part of the sound the curves act on: all of it, or only its lows, middle or highs. */
export function ShaperBand({ effect, onChange }: { effect: Shaper; onChange: (fn: (e: Effect) => void, tag?: string) => void }) {
  return <Segmented label="Part of the sound" value={effect.band} choices={BANDS} onChange={(v) => onChange((e) => { (e as Shaper).band = v; }, 'fx:band')} />;
}
