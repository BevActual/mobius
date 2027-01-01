/**
 * The card beside a circuit while it runs, with the Desk on (docs/design/circuits.md, The card beside it): what it does in a
 * sentence, the voltage at one place, and the few values that make it so. With a part chosen, that part's.
 */
import { useRef, useState } from 'react';
import { IconButton, Menu, type MenuEntry } from '../../ui';
import type { Circuit, Part } from './circuit-format';
import { Checks, PartFacts, TICK, TryPart, Wires } from './CircuitPanels';
import { CircuitWave } from './CircuitScope';
import { speedWords, type Look, type Measure, type Problem, type Runner } from './circuit-run';
import { batteryWords, doesWords, netAt, shownPart, whatMatters, whereWords } from './circuit-says';

const CLOCK = <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.500" /><path d="M10 6.500V10l2.500 1.500" /></svg>;
const DOWN = <svg viewBox="0 0 20 20" className="circ-down" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg>;
/** Pause, Start again, Graph: the tools of a run, which stand in the bar with the Desk off. */
export interface RunTool { label: string; title?: string; icon: React.ReactNode; pressed?: boolean; disabled?: boolean; run?: () => void; menu?: readonly MenuEntry[] }

export function CircuitCard({ circuit: c, part: p, runner: r, look, colors, measure: of, shape, probe, traces, held, problems, tools, onDraft, onDone, onSet, onHold, onNet, onShow }: {
  circuit: Circuit; part: Part | null; runner: Runner; look: Look; colors: ReadonlyMap<string, string>; measure: (net: number) => Measure; /** The parts and what joins them: when that changes, other values matter. */ shape: string;
  /** The wire pressed on the page. */ probe: string | null; traces: readonly string[]; held: string | null; problems: readonly Problem[]; tools: readonly RunTool[];
  onDraft: (id: string, key: string, value: number) => void; onDone: () => void; onSet: (id: string, key: string, value: number | string | boolean) => void; onHold: (id: string | null) => void; onNet: (name: string) => void; onShow: (p: Problem) => void;
}) {
  const [wires, setWires] = useState(false);
  // Chosen when there is something to go by, and kept: a slider must not go from under the hand that moves it.
  const kept = useRef<{ shape: string; ids: string[]; sure: boolean }>({ shape: '', ids: [], sure: false });
  if (kept.current.shape !== shape || !kept.current.sure) kept.current = { shape, ids: whatMatters(look, c, of), sure: r.at > 3 * r.speed };
  const sliders = p ? [] : kept.current.ids.flatMap((id) => c.parts.filter((x) => x.id === id));
  const about = p ?? shownPart(c), pressed = probe ? look.nets.findIndex((n) => n.name === probe) : -1;
  const net = pressed >= 0 ? pressed : about ? netAt(look, c, about.id, of) : look.nets.findIndex((n) => n.name === traces[0]);
  const does = doesWords(c, look, r), lasts = batteryWords(c, r);
  const turning = { onDraft, onDone, onSet, onHold };
  return (
    <div className="circ-inspector circ-card" aria-label="While it runs">
      <div className="circ-does">
        <strong role="status">{does ?? 'Switching it on…'}</strong>
        {net !== null && net >= 0 && <span className="muted">{whereWords(look, c, net)}</span>}
      </div>
      {net !== null && net >= 0 && <CircuitWave key={shape} runner={r} trace={{ net, name: look.nets[net]!.name, words: whereWords(look, c, net), color: colors.get(look.nets[net]!.name) ?? 'currentColor' }} />}
      <div className="circ-run-tools" role="group" aria-label="The run">
        {tools.map((t) => (t.menu
          ? <Menu key={t.label} label={t.label} entries={t.menu} trigger={<button type="button" className="circ-speed" title="How fast it is shown" disabled={t.disabled}>{r.speed === 1 ? 'Real speed' : speedWords(r.speed)}{DOWN}</button>} />
          : <IconButton key={t.label} label={t.label} title={t.title ?? t.label} icon={t.icon} {...(t.pressed === undefined ? {} : { pressed: t.pressed })} disabled={t.disabled} onClick={t.run} />))}
      </div>
      {p ? <TryPart key={p.id} p={p} held={held === p.id} {...turning} /> : sliders.map((x) => <TryPart key={x.id} p={x} named held={held === x.id} {...turning} />)}
      {p && <dl className="circ-facts"><PartFacts part={p} runner={r} look={look} /></dl>}
      {problems.length > 0 ? <Checks problems={problems} empty={false} known onShow={onShow} />
        : r.at > 0 && <p className="circ-line-of">{TICK}Nothing gets too hot</p>}
      {lasts && <p className="circ-line-of" data-quiet="">{CLOCK}{lasts}</p>}
      <button type="button" className="circ-more" aria-expanded={wires} onClick={() => setWires(!wires)}>{DOWN}Every wire</button>
      {wires && <Wires circuit={c} look={look} colors={colors} measure={of} probe={probe} traces={traces} onNet={onNet} />}
    </div>
  );
}
