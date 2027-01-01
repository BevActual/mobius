import { useEffect, useState } from 'react';
import type { LabAnswer, LabChange, LabWord } from '@mobius/shared';
import { Button, Slider } from '../../ui';
import { changeWords, isHeadOff, percent, shown, type LabPage, type Nudge, type Place } from './lab-format';

/** The likeliest next words, each with a bar as long as it is likely. */
function Words({ words }: { words: readonly LabWord[] }) {
  return <ul className="lab-words" aria-label="Likeliest next words">{words.slice(0, 5).map(([word, chance], i) => <li key={`${word}${i}`}><b>{shown(word)}</b><i style={{ inlineSize: `${Math.max(1, chance * 100)}%` }} /><span>{percent(chance)}</span></li>)}</ul>;
}
export function Rows({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return <dl className="lab-rows">{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

export function NextCard({ next, before, words, page, target, by, onToward, onDrag, onLetGo, onTakeOut, onPutBack, onKeep }: {
  next: readonly LabWord[]; before: readonly LabWord[]; words: readonly string[]; /** As it is kept: a drag is in `by`. */ page: LabPage; target: Omit<Nudge, 'by' | 'kind'> | null; by: number;
  onToward: (word: string) => void; onDrag: (by: number) => void; onLetGo: () => void; onTakeOut: (c: LabChange) => void; onPutBack: () => void; onKeep: () => void;
}) {
  const word = target ? words[target.word] ?? '' : '', [toward, setToward] = useState(target?.toward ?? '');
  useEffect(() => setToward(target?.toward ?? ''), [target?.toward, target?.word]);
  const settle = () => { const said = toward.trim().split(/\s+/)[0] ?? ''; if (said !== target?.toward) onToward(said); };
  const others = page.changes.filter((c) => c.kind !== 'nudge');
  return (
    <div className="lab-inspector">
      <Words words={next} />
      {before[0] && before[0][0] !== next[0]?.[0] && <p>As it came, it says “{shown(before[0][0])}”.</p>}
      {target && word && <section>
        <h3>Change its mind</h3>
        <p>Nudge what layer {target.layer} holds for “{word}” toward another word.</p>
        <label className="lab-toward"><span>Toward</span><input type="text" value={toward} maxLength={40} placeholder="Another word" onChange={(e) => setToward(e.target.value)} onBlur={settle} onKeyDown={(e) => { if (e.key === 'Enter') settle(); }} /></label>
        <Slider label={target.toward ? `From ${word} to ${target.toward}` : 'How far'} value={Math.round(by * 100)} onChange={(v) => onDrag(v / 100)} onCommit={onLetGo} min={0} max={100} step={5} format={(v) => `${v}%`} disabled={!target.toward} />
      </section>}
      {others.length > 0 && <section><h3>Also changed</h3><ul className="lab-changes">{others.map((c, i) => <li key={i}><span>{changeWords(c, words)}</span><button type="button" aria-label={`Put back: ${changeWords(c, words)}`} onClick={() => onTakeOut(c)}>Put back</button></li>)}</ul></section>}
      {page.changes.length > 0 && <div className="lab-acts"><Button onClick={onPutBack}>{page.changes.length > 1 ? 'Put all back' : 'Put back'}</Button><Button onClick={onKeep}>Keep as a copy</Button></div>}
    </div>
  );
}

export function ModelCard({ about, size }: { about: LabAnswer<'about'> | null; size: string }) {
  const many = (n: number | undefined) => n?.toLocaleString('en-US') ?? '';
  return <div className="lab-inspector"><Rows rows={[['Made by', 'Qwen'], ['License', 'Apache 2.0'], ['Size', size], ['Layers', many(about?.layers)], ['Heads in each', many(about?.heads)], ['Words it knows', many(about?.words)]]} /><p>Press a layer to go into it. What you change is worked out as it reads, and the model’s own file stays as it came.</p></div>;
}

export function HeadsCard({ layer, head, heads, page, onHead, onOff, next }: { layer: number; head: number; heads: number[][][] | null; page: LabPage; onHead: (head: number) => void; onOff: (off: boolean) => void; next: LabWord | undefined }) {
  const off = isHeadOff(page, layer, head);
  return (
    <div className="lab-inspector">
      <div className="lab-heads" role="radiogroup" aria-label={`Heads of layer ${layer}`}>
        {Array.from({ length: 16 }, (_, i) => i + 1).map((h) => (
          <button key={h} type="button" role="radio" aria-checked={h === head} tabIndex={h === head ? 0 : -1} aria-label={`Head ${h}${isHeadOff(page, layer, h) ? ', off' : ''}`} data-off={isHeadOff(page, layer, h) || undefined} onClick={() => onHead(h)}
            onKeyDown={(e) => { const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key]; if (!by) return; e.preventDefault(); const to = Math.min(16, Math.max(1, h + by)); onHead(to); (e.currentTarget.parentElement?.children[to - 1] as HTMLElement | undefined)?.focus(); }}>
            <HeadPicture rows={heads?.[h - 1] ?? null} /><span>{h}</span>
          </button>
        ))}
      </div>
      <p>Each square is one head. A row is a word, and the dark spot is the word it looks at.</p>
      <div className="lab-acts"><Button onClick={() => onOff(!off)}>{off ? `Turn head ${head} on` : `Turn head ${head} off`}</Button></div>
      {next && <p role="status">It says “{shown(next[0])}” next, {percent(next[1])} sure.</p>}
    </div>
  );
}
function HeadPicture({ rows }: { rows: number[][] | null }) {
  const n = rows?.length ?? 5;
  return <svg viewBox={`0 0 ${n} ${n}`} aria-hidden="true">{rows?.flatMap((row, a) => row.slice(0, a + 1).map((v, b) => <rect key={`${a}.${b}`} x={b + 0.06} y={a + 0.06} width={0.88} height={0.88} rx={0.12} style={{ fillOpacity: 0.08 + v * 0.9 }} />))}</svg>;
}

const four = (n: number) => n.toFixed(4).replace('-', '−');
export function NumberCard({ place, given, now, next, before, onDrag, onLetGo, onPutBack }: { place: Place; given: number | undefined; now: number | undefined; next: LabWord | undefined; before: LabWord | undefined; onDrag: (to: number) => void; onLetGo: () => void; onPutBack: () => void }) {
  if (given === undefined) return <div className="lab-inspector"><p>Press a number to see it.</p></div>;
  const value = now ?? given;
  return (
    <div className="lab-inspector">
      <p className="lab-number">{four(value)}</p>
      <p>{now === undefined ? `Row ${place.row}, column ${place.column}, head ${place.head} of layer ${place.layer}` : `Was ${four(given)}`}</p>
      <Slider label="Change it" value={value} onChange={(v) => onDrag(Number(v.toFixed(4)))} onCommit={onLetGo} min={Math.min(-1, value)} max={Math.max(1, value)} step={0.001} origin={given} format={four} hideValue />
      <p role="status">{now === undefined || !next || !before ? 'One number on its own rarely changes an answer.' : next[0] === before[0] ? `It still says “${shown(next[0])}”: ${percent(before[1])} before, ${percent(next[1])} now.` : `It said “${shown(before[0])}” before, and says “${shown(next[0])}” now.`}</p>
      {now !== undefined && <div className="lab-acts"><Button onClick={onPutBack}>Put back</Button></div>}
    </div>
  );
}
