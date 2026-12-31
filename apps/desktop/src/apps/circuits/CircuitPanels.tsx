/** The panels beside a circuit: a part's values, what the checks found, and what goes on while it runs. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Select, Slider, Switch, TextField } from '../../ui';
import { inWords, kindOf, numberOf, pinsOf, readValue, settingOf, type Circuit, type Part, type Setting } from './circuit-format';
import { lastsWords, litOf, measure, measureWords, netWords, oftenWords, speedWords, WINDOW, type Look, type Measure, type Problem, type Runner } from './circuit-run';

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const wrote = (s: Setting, v: number) => inWords(v, s.unit ?? '', 6);

/** A value typed as people write it ("4k7", "10u"); Up and Down go to the next usual one. */
function ValueField({ s, value, onValue }: { s: Setting; value: number; onValue: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const typed = text === null ? value : s.none && !text.trim() ? 0 : readValue(text);
  const ok = typed !== null && typed >= (s.min ?? -Infinity) && typed <= (s.max ?? Infinity);
  const say = s.min !== undefined && s.max !== undefined ? `Between ${wrote(s, s.min)} and ${wrote(s, s.max)}` : 'A number, like 10k or 4.7';
  const done = () => { if (text !== null && ok && typed !== value) onValue(typed!); setText(null); };
  return (
    <TextField label={s.label} value={text ?? (s.none && !value ? '' : wrote(s, value))} {...(s.none ? { placeholder: s.none } : {})} spellCheck={false} {...(text !== null && !ok ? { error: `${say}.` } : {})} onChange={setText} onBlur={done}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { done(); e.currentTarget.select(); } else if (e.key === 'Escape') setText(null);
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const next = usual(value, e.key === 'ArrowUp' ? 1 : -1); if (next >= (s.min ?? -Infinity) && next <= (s.max ?? Infinity)) { onValue(next); setText(null); } }
      }} />
  );
}
/** The values resistors and capacitors are sold in: twelve to each tenfold. */
const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
export function usual(v: number, by: -1 | 0 | 1): number {
  if (!(v > 0)) return by > 0 ? 1 : 0;
  const ten = 10 ** Math.floor(Math.log10(v) + 1e-9), all = [-1, 0, 1].flatMap((d) => E12.map((e) => Number((e * ten * 10 ** d).toPrecision(2))));
  if (by === 0) return all.reduce((a, b) => (Math.abs(Math.log(b / v)) < Math.abs(Math.log(a / v)) ? b : a));
  return by > 0 ? all.find((x) => x > v * 1.001)! : all.findLast((x) => x < v * 0.999)!;
}

/** One of a part's settings, by what kind of thing it is. */
function SettingField({ p, s, onValue }: { p: Part; s: Setting; onValue: (v: number | string | boolean) => void }) {
  const v = settingOf(p, s.key);
  if (typeof s.default === 'boolean') return <Switch label={s.label} checked={v === true} onChange={onValue} />;
  if (s.options) return <Select label={s.label} value={String(v)} choices={s.options.map((o) => ({ value: o, label: cap(o) }))} onChange={onValue} />;
  if (typeof s.default === 'string') return <WordField label={s.label} value={String(v)} onValue={onValue} />;
  if (s.live) return <Slider label={s.label} value={Number(v)} min={s.min ?? 0} max={s.max ?? 1} step={s.unit ? 1 : 0.01} format={(x) => (s.unit ? inWords(x, s.unit) : `${Math.round(x * 100)}%`)} onChange={onValue} />;
  return <ValueField s={s} value={Number(v)} onValue={onValue} />;
}
function WordField({ label, value, onValue, max = 40 }: { label: string; value: string; onValue: (v: string) => void; max?: number }) {
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);
  const done = () => { const now = text.trim(); if (now && now !== value) onValue(now); else setText(value); };
  return <TextField label={label} value={text} maxLength={max} spellCheck={false} onChange={setText} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') { done(); e.currentTarget.select(); } }} />;
}

/** What a part is and is set to. A push button's and a switch's "on" is how the circuit starts. */
export function PartInspector({ part: p, onEdit, onPins, onRename, onTurn, onMirror, onDelete }: { part: Part; onEdit: (fn: (p: Part) => void) => void; onPins: (pins: string[]) => void; onRename: (name: string) => void; onTurn: () => void; onMirror: () => void; onDelete: () => void }) {
  const k = kindOf(p.kind)!;
  // A slider dragged is one change, made when it is let go.
  const [moving, setMoving] = useState<{ key: string; value: number } | null>(null);
  const shown = moving ? { ...p, [moving.key]: moving.value } : p;
  return (
    <div className="circ-inspector" aria-label={`This ${k.name.toLowerCase()}`}>
      <header data-own-name=""><strong>{k.quiet ? k.name : p.id}</strong>{!k.quiet && <span className="muted">{k.name}</span>}</header>
      {k.settings.map((s) => (s.live && typeof s.default === 'number'
        ? <Slider key={s.key} label={s.label} value={numberOf(shown, s.key)} min={s.min ?? 0} max={s.max ?? 1} step={s.unit ? 1 : 0.01} format={(x) => (s.unit ? inWords(x, s.unit) : `${Math.round(x * 100)}%`)}
            onChange={(value) => setMoving({ key: s.key, value })} onCommit={(value) => { setMoving(null); onEdit((x) => { x[s.key] = value; }); }} />
        : p.kind === 'button' ? null
        : <SettingField key={s.key} p={p} s={s} onValue={(v) => onEdit((x) => { x[s.key] = v; })} />))}
      {k.named && <Pins pins={p.pins ?? []} onPins={onPins} />}
      {!k.quiet && <WordField label="Called" value={p.id} max={12} onValue={onRename} />}
      <div className="circ-group"><h3>What it is</h3><p>{k.about}</p></div>
      <div className="circ-buttons">{p.kind !== 'label' && <><Button onClick={onTurn}>Turn</Button><Button onClick={onMirror}>Mirror</Button></>}<Button danger onClick={onDelete}>Delete</Button></div>
    </div>
  );
}
function Pins({ pins, onPins }: { pins: readonly string[]; onPins: (pins: string[]) => void }) {
  const [text, setText] = useState(pins.join(', '));
  useEffect(() => { setText(pins.join(', ')); }, [pins]);
  const read = text.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  const bad = read.some((x) => /[\s.]/.test(x)) ? 'A pin’s name has no space or point in it.' : new Set(read).size < read.length ? 'Two pins have the same name.' : read.length > 200 ? 'At most 200 pins.' : null;
  return <TextField label="Pins, down the left and up the right" value={text} spellCheck={false} {...(bad ? { error: bad } : {})} onChange={setText}
    onBlur={() => { if (!bad && read.join() !== pins.join()) onPins(read); else if (bad) setText(pins.join(', ')); }} onKeyDown={(e) => { if (e.key === 'Enter' && !bad && read.join() !== pins.join()) onPins(read); }} />;
}

export const TICK = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.500 10.500 3.500 3.500 7.500-8" /></svg>;
const MARK = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.500 17.500 16h-15zM10 8.500v3.500M10 14v.01" /></svg>;
export function Checks({ problems, empty, known, fine = 'Everything is connected', onShow }: { problems: readonly Problem[]; /** What is said when there is nothing to put right. */ fine?: string | undefined; empty: boolean; /** There is something here that can check it. */ known: boolean; onShow: (p: Problem) => void }) {
  if (empty || !known) return null;
  return (
    <section className="circ-checks" aria-label="Checks">
      <h3>Checks</h3>
      {problems.length === 0 ? <p className="circ-fine">{TICK}{fine}</p>
        : <ul>{problems.map((p, i) => <li key={`${i}${p.says}`}><button type="button" className="circ-row circ-found" data-stops={p.stops || undefined} onClick={() => onShow(p)}>{MARK}<span>{p.says}</span></button></li>)}</ul>}
    </section>
  );
}

export function CircuitInspector({ circuit: c, chosen, onDelete, onTry, canTry, checks, more }: { circuit: Circuit; chosen: number; onDelete: () => void; /** What else can be done with what is chosen, where no bar has it. */ more?: ReactNode; onTry: () => void; canTry: boolean; checks: ReactNode }) {
  const parts = c.parts.filter((p) => !kindOf(p.kind)?.quiet).length;
  if (chosen > 0) return (
    <div className="circ-inspector" aria-label="What is chosen">
      <header data-own-name=""><strong>{chosen === 1 ? 'Wire' : `${chosen} chosen`}</strong></header>
      <p className="muted">{chosen === 1 ? 'Drag it to move that piece of it. Drag from a pin or another wire onto it to join them.' : 'Drag one to move them all. R turns them, Ctrl+D makes them again beside.'}</p>
      <div className="circ-buttons">{chosen > 1 && more}<Button danger onClick={onDelete}>Delete</Button></div>
    </div>
  );
  return (
    <div className="circ-inspector" aria-label="This circuit">
      <header><strong>This circuit</strong><span className="muted">{parts ? `${parts} ${parts === 1 ? 'part' : 'parts'}` : 'Empty so far'}</span></header>
      {checks}
      {canTry && <div className="circ-buttons"><Button kind="primary" onClick={onTry}>Try it</Button></div>}
      <div className="circ-group"><h3>Drawing</h3><p>Drag from a pin to a pin to wire them. Put a part down on a wire and it goes into it. R turns a part, and typing a value like 4k7 or 10u works as you would write it.</p></div>
    </div>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => <div className="circ-fact"><dt>{name}</dt><dd>{children}</dd></div>;

/** What goes through a part and what is across it, now. */
export function PartFacts({ part: p, runner: r, look }: { part: Part; runner: Runner; look: Look }) {
  const k = kindOf(p.kind)!, pins = pinsOf(p);
  if (k.quiet) return null;
  const got = r.past({ part: p.id }, r.window()), through = k.named ? null : measure(got.t, got.v);
  const across = pins.length === 2 && p.kind !== 'supply' ? (() => { const [a, b] = pins.map((q) => look.nets.findIndex((n) => n.pins.includes(`${p.id}.${q.id}`))); if (a! < 0 || b! < 0) return null; const [va, vb] = [r.past({ net: a! }, r.window()), r.past({ net: b! }, r.window())]; return measure(va.t, va.v.map((x, i) => x - (vb.v[i] ?? 0))); })() : null;
  return <>
    {through && <Fact name={p.kind === 'supply' ? 'Gives' : p.kind === 'led' || p.kind === 'lamp' ? 'Light' : 'Current'}>{p.kind === 'led' && litOf(p, through.most) === 0 ? 'Off' : measureWords(through, 'A')}</Fact>}
    {across && <Fact name="Voltage across it">{measureWords(across, 'V')}</Fact>}
  </>;
}
/** Every wire with its voltage; pressed, it is on the graph. */
export function Wires({ circuit: c, look, colors, measure: ofNet, probe, traces, onNet }: { circuit: Circuit; look: Look; colors: ReadonlyMap<string, string>; measure: (net: number) => Measure; probe: string | null; traces: readonly string[]; onNet: (name: string) => void }) {
  return (
    <section className="circ-group" aria-label="Wires">
      <h3>Wires</h3>
      <ul>{look.nets.map((n, i) => (n.pins.length < 2 && !n.ground ? null : (
        <li key={n.name}><button type="button" className="circ-row circ-net-row" aria-pressed={traces.includes(n.name)} data-selected={probe === n.name || undefined} disabled={n.ground} title={n.ground ? undefined : traces.includes(n.name) ? 'Take off the graph' : 'Put on the graph'} onClick={() => onNet(n.name)}>
          <span className="circ-swatch" style={{ background: colors.get(n.name) }} /><span className="circ-row-name">{netWords(n, c)}</span><span className="circ-row-value">{n.ground ? '0 V' : measureWords(ofNet(i), 'V')}</span>
        </button></li>)))}</ul>
    </section>
  );
}

/** While it runs: the chosen part to change and what goes through it, what the lights do, and each wire's voltage. */
export function TryPanel({ circuit: c, part: p, runner: r, look, colors, measure: ofNet, probe, traces, held, onDraft, onDone, onSet, onHold, onNet }: {
  circuit: Circuit; part: Part | null; runner: Runner | null; look: Look; colors: ReadonlyMap<string, string>; measure: (net: number) => Measure; probe: string | null; traces: readonly string[]; held: string | null;
  onDraft: (id: string, key: string, value: number) => void; onDone: () => void; onSet: (id: string, key: string, value: number | string | boolean) => void; onHold: (id: string | null) => void; onNet: (name: string) => void;
}) {
  const k = p && kindOf(p.kind);
  const amps = (id: string, seconds = r?.window() ?? 0) => { const got = r?.past({ part: id }, seconds) ?? { t: [], v: [] }; return measure(got.t, got.v); };
  // The first light or buzzer that goes on and off says how fast the circuit goes round.
  const beating = (seconds?: number) => c.parts.filter((x) => x.kind === 'led' || x.kind === 'lamp' || x.kind === 'buzzer').map((x) => ({ x, m: amps(x.id, seconds) })).find(({ m }) => m.period !== null);
  // Just after a change there is no whole turn to measure yet: the last ones are still told.
  const beats = beating() ?? (r && r.at - r.since < 3 * r.speed ? beating(WINDOW * r.speed) : undefined);
  return (
    <div className="circ-inspector circ-try" aria-label="Running">
      <header><strong>{!r ? 'Try it' : r.paused ? 'Paused' : 'Running'}</strong><span className="muted">{p ? `${p.id}, ${k!.name}` : 'Choose a part to change it and watch what happens'}</span></header>
      {p && k && <TryPart key={p.id} p={p} held={held === p.id} onDraft={onDraft} onDone={onDone} onSet={onSet} onHold={onHold} />}
      <dl className="circ-facts">
        {p && r && <PartFacts part={p} runner={r} look={look} />}
        {beats && <><Fact name={beats.m.period! > 0.05 ? 'Blinks' : 'Goes on and off'}>{oftenWords(beats.m.period!)}</Fact>{beats.m.on !== null && <Fact name="On, off">{`${lastsWords(beats.m.on)}, ${lastsWords(beats.m.period! - beats.m.on)}`}</Fact>}</>}
        {r && r.speed !== 1 && <Fact name="Shown">{speedWords(r.speed)}</Fact>}
      </dl>
      {r && look.nets.length > 0 && <Wires circuit={c} look={look} colors={colors} measure={ofNet} probe={probe} traces={traces} onNet={onNet} />}
    </div>
  );
}

/** The chosen part's value to slide, from a tenth to ten times what it was when it was chosen; what is turned by hand, turned. */
export function TryPart({ p, named, held, onDraft, onDone, onSet, onHold }: { p: Part; /** Beside others: each is called by its part. */ named?: boolean; held: boolean; onDraft: (id: string, key: string, value: number) => void; onDone: () => void; onSet: (id: string, key: string, value: number | string | boolean) => void; onHold: (id: string | null) => void }) {
  const k = kindOf(p.kind)!;
  const from = useRef(numberOf(p, 'value')).current;
  const says = <T extends Setting>(s: T): T => (named ? { ...s, label: p.name ?? p.id } : s);
  if (p.kind === 'button') return <Button aria-pressed={held} onPointerDown={() => onHold(p.id)} onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onHold(p.id); } }} onKeyUp={() => onHold(null)} onBlur={() => onHold(null)}>{held ? 'Pressed' : named ? `Hold to press ${p.name ?? p.id}` : 'Hold to press'}</Button>;
  return <>{k.settings.map((set) => {
    const s = says(set);
    if (typeof s.default !== 'number') return s.live || s.options ? <SettingField key={s.key} p={p} s={s} onValue={(v) => onSet(p.id, s.key, v)} /> : null;
    const v = numberOf(p, s.key), send = (x: number) => onDraft(p.id, s.key, x);
    if (s.live) return <Slider key={s.key} label={s.label} value={v} min={s.min ?? 0} max={s.max ?? 1} step={s.unit ? 1 : 0.01} format={(x) => (s.unit ? inWords(x, s.unit) : `${Math.round(x * 100)}%`)} onChange={send} onCommit={onDone} />;
    // What a sensor or a knob is made as is not what is turned while it runs.
    if ((s.key !== 'value' && s.key !== 'hz') || k.settings.some((x) => x.live)) return null;
    if (s.unit === 'V') { const top = Math.max(12, from * 2); return <Slider key={s.key} label={s.label} value={v} min={0} max={top} step={0.1} format={(x) => inWords(x, 'V')} onChange={send} onCommit={onDone} />; }
    // By twelfths of a tenfold, the values parts are sold in.
    const middle = Math.log10(s.key === 'value' ? from : v);
    return <LogSlider key={s.key} s={s} value={v} start={middle} onChange={send} onCommit={onDone} />;
  })}</>;
}
function LogSlider({ s, value, start, onChange, onCommit }: { s: Setting; value: number; start: number; onChange: (v: number) => void; onCommit: () => void }) {
  const middle = useRef(start).current;
  const [lo, hi] = [Math.max(Math.log10(s.min ?? 1e-12), middle - 1), Math.min(Math.log10(s.max ?? 1e12), middle + 1)];
  const at = (n: number) => usual(10 ** (lo + ((hi - lo) * n) / 100), 0);
  return <Slider label={s.label} value={Math.round(((Math.log10(value || 1e-15) - lo) / (hi - lo)) * 100)} min={0} max={100} format={() => inWords(value, s.unit ?? '')} onChange={(n) => onChange(at(n))} onCommit={onCommit} />;
}
