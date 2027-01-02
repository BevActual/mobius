/**
 * One rule, as deep as one wants to go: as words, or as steps that hang together with the way it last took lit. It lies
 * at the foot over the game, which goes on. What is changed here is in the game at once, as anywhere in Play.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, IconButton, Menu, Popover, Segmented, Select, Slider, Switch, TextField, ValueRow, type MenuEntry } from '../../ui';
import { PlayCode } from './PlayCode';
import { KEYS } from './play-fight';
import { MOODS } from './play-moods';
import { cap, keyName, ifWords, ruleWords, type Do, type Game, type Rule, type When } from './play-format';
import { asksFor, changed, isChoice, laid, ranWords, saidOf, stepsFor, went, type Card, type Offer, type Ran, type Way } from './play-rules';

const WIDE = 196, GAP = 46, HIGH = 62, ROW = 88;
const CLOSE = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.500 4.500 7 7M11.500 4.500l-7 7" /></svg>;
const PLUS = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.500v9M3.500 8h9" /></svg>;
export type Depth = 'words' | 'steps' | 'code';
const DEPTHS = [{ value: 'words' as const, label: 'Words' }, { value: 'steps' as const, label: 'Steps' }, { value: 'code' as const, label: 'Code' }];

/** Two that say the same but for the number or the words in them. */
const alike = (a: unknown, b: unknown): boolean => {
  const plain = (v: unknown): string => JSON.stringify(v, (k, x: unknown) => (['how_many', 'reaches', 'every', 'wait', 'chance', 'hearts_left', 'say', 'mood', 'words'].includes(k) ? 0 : k === 'most' ? undefined : x));
  return plain(a) === plain(b);
};
function Pick<T extends Do | When>({ label, offers, value, words, onPick }: { label: string; offers: readonly Offer<T>[]; value: T; words: string; onPick: (v: T) => void }) {
  const now = offers.findIndex((o) => alike(o.value, value));
  return <Select label={label} value={String(now)} choices={[...(now < 0 ? [{ value: '-1', label: words }] : []), ...offers.map((o, i) => ({ value: String(i), label: o.words, ...(o.group && { group: o.group }) }))]} onChange={(i) => { const o = offers[Number(i)]; if (o) onPick(o.value); }} />;
}
function Amount({ label, value, min = 1, max = 9999, step = 1, unit, onSet }: { label: string; value: number; min?: number; max?: number; step?: number; unit?: string; onSet: (v: number) => void }) {
  const [moving, setMoving] = useState<number | null>(null);
  return <ValueRow label={label} value={moving ?? value} min={min} max={max} step={step} {...(unit && { unit })} onChange={(v, live) => { if (live) setMoving(v); else { setMoving(null); if (v !== value) onSet(step === 1 ? Math.round(v) : v); } }} />;
}
function Said({ value, onSet }: { value: string; onSet: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const done = () => { const now = text.trim(); if (now && now !== value) onSet(now); else setText(value); };
  return <TextField label="What it says" value={text} maxLength={120} onChange={setText} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done(); }} />;
}
/** What is asked, and the number in it. */
function Asked({ game, rule, value, onSet }: { game: Game; rule: Rule; value: When; onSet: (v: When) => void }) {
  return (
    <>
      <Pick label="What is asked" offers={asksFor(game, rule)} value={value} words={ifWords(game, value)} onPick={onSet} />
      {'counted' in value && <Amount label="How many, or more" value={value.counted.reaches} onSet={(reaches) => onSet({ counted: { ...value.counted, reaches } })} />}
      {'hearts_left' in value && <Amount label="Hearts left, or fewer" value={value.hearts_left} max={Math.max(1, game.file.hearts ?? 1)} onSet={(hearts_left) => onSet({ hearts_left })} />}
      {'chance' in value && <Lucky value={value.chance} onSet={(chance) => onSet({ chance })} />}
    </>
  );
}
function Lucky({ value, onSet }: { value: number; onSet: (v: number) => void }) {
  const [moving, setMoving] = useState<number | null>(null);
  return <Slider label="How often" value={moving ?? value} min={0.05} max={0.95} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={setMoving} onCommit={(v) => { setMoving(null); onSet(Math.round(v * 100) / 100); }} />;
}

export function PlaySteps({ game, rule, ran, depth, code, problem, onCode, onDepth, onRule, onHear, onSay, onClose }: {
  game: Game; rule: Rule;
  /** What it did the last time it had its turn. */
  ran: Ran | null;
  /** What it does as code. */
  code: string; onCode: (text: string) => void;
  /** What the game says is wrong with it. */
  problem: string | null;
  depth: Depth; onDepth: (d: Depth) => void;
  onRule: (rule: Rule) => void;
  onHear: (sound: string) => void;
  onSay?: ((words: string) => void) | undefined;
  onClose: () => void;
}) {
  const [words, setWords] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [fresh, setFresh] = useState(true);
  useEffect(() => { setFresh(true); const t = window.setTimeout(() => setFresh(false), 6000); return () => window.clearTimeout(t); }, [ran]);
  const all = useMemo(() => laid(game, rule), [game, rule]), offers = useMemo(() => stepsFor(game, rule), [game, rule]);
  const heard = (d: Do) => { if (typeof d === 'object' && 'play' in d) onHear(d.play); };
  const set = (way: Way, n: number, to: Do) => { heard(to); onRule(changed(rule, way, (steps) => { steps[n] = to; })); };
  const add = (way: Way, n: number): MenuEntry[] => {
    const put = (d: Do) => () => { heard(d); onRule(changed(rule, way, (steps) => { steps.splice(n, 0, d); })); setOpen(null); };
    const first = asksFor(game, rule)[0]!.value, sounds = offers.filter((o) => typeof o.value === 'object' && 'play' in o.value);
    let group = '';
    return [
      { label: 'Ask something first', detail: 'If it is so, one thing happens; if not, another', run: put({ choose: { if: first, yes: [], no: [] } }) },
      ...offers.filter((o) => !sounds.includes(o)).map((o) => { const heading = o.group !== group ? { heading: o.group } : {}; group = o.group; return { label: o.words, run: put(o.value), ...heading }; }),
      ...(sounds[0] ? [{ label: 'Play a sound', heading: 'Sounds', run: put(sounds.find((o) => typeof o.value === 'object' && 'play' in o.value && o.value.play === 'coin')?.value ?? sounds[0].value) }] : []),
    ];
  };
  const stepAt = (way: Way, n: number): Do | undefined => { let d: Do[] = rule.do; for (const [i, side] of way) { const c = d[i]; d = isChoice(c) ? c.choose[side] ?? [] : []; } return d[n]; };
  /** What is changed about a card. */
  const form = (of: Card['of'], way: Way, n: number): ReactNode => {
    const w = rule.when, d = of === 'do' || of === 'if' ? stepAt(way, n) : undefined;
    if (of === 'when') return (
      <div className="play-step-form">
        {'touches' in w && <Switch label="Only the first time" checked={!!w.touches.first_time} onChange={(on) => onRule({ ...rule, when: { touches: { what: w.touches.what, ...(on && { first_time: true }) } } })} />}
        {'counted' in w && <Amount label="How many" value={w.counted.reaches} onSet={(reaches) => onRule({ ...rule, when: { counted: { ...w.counted, reaches } } })} />}
        {'every' in w && <Amount label="Every" value={w.every} min={0.1} max={3600} step={0.1} unit="s" onSet={(every) => onRule({ ...rule, when: { every } })} />}
        {'pressed' in w && <Select label="The key" value={w.pressed} choices={KEYS.map((k) => ({ value: k, label: cap(keyName(k)) }))} onChange={(pressed) => onRule({ ...rule, when: { pressed } })} />}
        {!rule.if && <Button onClick={() => { onRule({ ...rule, if: asksFor(game, rule)[0]!.value }); setOpen('only'); }}>Only if…</Button>}
      </div>
    );
    if (of === 'only' && rule.if) return (
      <div className="play-step-form">
        <Asked game={game} rule={rule} value={rule.if} onSet={(v) => onRule({ ...rule, if: v })} />
        <div className="play-buttons"><Button danger onClick={() => { const { if: _, ...rest } = rule; setOpen(null); onRule(rest); }}>Take away</Button></div>
      </div>
    );
    if (!d) return null;
    if (typeof d === 'object' && 'run' in d) return <div className="play-step-form"><p className="muted">This says more than steps can, so it is written as code.</p><div className="play-buttons"><Button onClick={() => { setOpen(null); onDepth('code'); }}>Show the code</Button></div></div>;
    return (
      <div className="play-step-form">
        {isChoice(d) ? <Asked game={game} rule={rule} value={d.choose.if} onSet={(v) => set(way, n, { choose: { ...d.choose, if: v } })} /> : <>
          <Pick label="What happens" offers={offers} value={d} words={laid(game, { ...rule, do: [d] }).cards.at(-1)!.words} onPick={(v) => set(way, n, v)} />
          {typeof d === 'object' && 'say' in d && <Said value={d.say} onSet={(say) => set(way, n, { say })} />}
          {typeof d === 'object' && 'speaks' in d && <Said value={d.speaks.words} onSet={(words) => set(way, n, { speaks: { ...d.speaks, words } })} />}
          {typeof d === 'object' && 'wait' in d && <Amount label="How long" value={d.wait} min={0.1} max={3600} step={0.1} unit="s" onSet={(wait) => set(way, n, { wait })} />}
          {typeof d === 'object' && 'feels' in d && <Select label="How" value={d.feels.mood} choices={MOODS.map((m) => ({ value: m.id, label: m.name }))} onChange={(mood) => set(way, n, { feels: { ...d.feels, mood } })} />}
          {typeof d === 'object' && 'make' in d && <Amount label="Never more than" value={d.make.most ?? 20} max={400} onSet={(most) => set(way, n, { make: { ...d.make, most } })} />}
          {typeof d === 'object' && 'take' in d && <Amount label="How many" value={d.take.how_many} onSet={(how_many) => set(way, n, { take: { ...d.take, how_many } })} />}
        </>}
        <div className="play-buttons">
          <Menu label="What comes after it" entries={add(way, n + 1)} trigger={<Button>Add after</Button>} />
          <Button danger onClick={() => { setOpen(null); onRule(changed(rule, way, (steps) => { steps.splice(n, 1); })); }}>Take away</Button>
        </div>
      </div>
    );
  };
  const pop = (key: string, of: Card['of'], way: Way, n: number, trigger: React.ReactElement, label: string) => <Popover key={key} label={label} className="play-step-pop" trigger={trigger} open={open === key} onOpenChange={(o) => setOpen(o ? key : null)}>{form(of, way, n)}</Popover>;
  const lit = (line: typeof all.lines[number]) => went(line, ran), on = new Set(['when', ...all.lines.filter(lit).map((l) => l.to)]);
  const left = (x: number) => x * (WIDE + GAP), mid = (y: number) => y * ROW + HIGH / 2;
  const by = new Map(all.cards.map((c) => [c.key, c]));
  /** Where a list ends, one more can come. */
  const ends = all.cards.filter((c) => c.of === 'do' && !stepAt(c.way, c.n + 1));
  const title = ruleWords(game, rule);
  return (
    <section className="play-steps" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <Segmented label="Show it as" choices={DEPTHS} value={depth} onChange={onDepth} />
        <IconButton label="Close" icon={CLOSE} onClick={onClose} />
      </header>
      {depth === 'steps' ? (
        <div className="play-steps-lie">
          <div style={{ width: left(all.wide) + 40, height: all.high * ROW - (ROW - HIGH) }}>
            <svg aria-hidden="true">{[...all.lines].sort((a, b) => Number(lit(a)) - Number(lit(b))).map((l) => {
              const a = by.get(l.from)!, b = by.get(l.to)!, x = left(a.x) + WIDE, to = left(b.x), y = mid(a.y), end = mid(b.y), c = Math.min((to - x) / 2, 40);
              // Past what the other side still does, straight on and then over.
              return <path key={`${l.from} ${l.to}`} data-went={lit(l) || undefined} d={`M${x} ${y}H${to - GAP}C${to - GAP + c} ${y} ${to - c} ${end} ${to} ${end}`} />;
            })}</svg>
            {all.cards.map((c) => {
              const card = (
                <button key={c.key} type="button" className="play-step" data-of={c.of} data-side={c.side ?? undefined} data-went={(ran && on.has(c.key)) || undefined} aria-label={`${c.tag}: ${c.words}`} style={{ left: left(c.x), top: c.y * ROW, width: WIDE, height: HIGH }}>
                  <b>{c.tag}</b><span>{c.words}</span>
                </button>
              );
              return c.of === 'none' ? <Menu key={c.key} label={`What happens if ${c.side === 'yes' ? 'so' : 'not'}`} entries={add(c.way, 0)} trigger={card} /> : pop(c.key, c.of, c.way, c.n, card, `${c.tag}: ${c.words}`);
            })}
            {ends.map((c) => <Menu key={`${c.key}+`} label="What else happens" entries={add(c.way, c.n + 1)} trigger={<button type="button" className="play-step-add" aria-label={`Add after: ${c.words}`} style={{ left: left(c.x) + WIDE + 8, top: mid(c.y) - 12 }}>{PLUS}</button>} />)}
            {!rule.do.length && <Menu label="What happens" entries={add([], 0)} trigger={<button type="button" className="play-step-add" aria-label="Add what happens" style={{ left: left(all.wide - 1) + WIDE + 8, top: mid(0) - 12 }}>{PLUS}</button>} />}
          </div>
        </div>
      ) : depth === 'code' ? <PlayCode text={code} lines={ran?.lines ?? []} problem={problem} onText={onCode} /> : (
        <ol className="play-steps-words">{saidOf(game, rule).map((l, i) => (
          <li key={i} style={{ marginInlineStart: l.deep * 22 }} data-of={l.of}>{l.of === 'none' ? <span>{l.words}</span> : pop(`w${i}`, l.of, l.way, l.n, <button type="button">{l.words}</button>, l.words)}</li>
        ))}<li><Menu label="What else happens" entries={add([], rule.do.length)} trigger={<button type="button" className="play-more">Add what happens</button>} /></li></ol>
      )}
      {problem ? <p className="play-steps-ran" role="alert">{problem.replace(/^scripts\/.*?\.js, l/, 'L')}</p> : ran && <p className="play-steps-ran" role="status">{ranWords(game, rule, ran, fresh)}</p>}
      {onSay && <form className="play-steps-say" onSubmit={(e) => { e.preventDefault(); if (words.trim()) { onSay(words); setWords(''); } }}>
        <input aria-label="Say what should be different" placeholder="Say what should be different" value={words} onChange={(e) => setWords(e.target.value)} />
        {words.trim() && <Button type="submit" kind="primary">Change it</Button>}
      </form>}
    </section>
  );
}
