import { useMemo, type CSSProperties } from 'react';
import type { LabAnswer, LabWord } from '@mobius/shared';
import { COLUMNS, isHeadOff, LAYERS, looksWords, numberAt, percent, ROWS, shown, weightOf, type LabPage, type Nudge } from './lab-format';

/** How strongly something is colored, for the style sheet. */
const strong = (v: number) => ({ '--v': v.toFixed(3) }) as CSSProperties;
type Piece = { text: string; word: number };
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** What it would say next after each layer, at every word: the last column is its answer taking shape. */
export function SentenceView({ pieces, layers, grid, nudge, target, onWord, onCell, onLayer }: {
  pieces: readonly Piece[]; /** At the last piece, after each layer. */ layers: readonly LabWord[][]; /** At every piece, once that is worked out. */ grid: readonly LabWord[][] | null;
  nudge: Nudge | undefined; target: { layer: number; word: number } | null; onWord: (word: number) => void; onCell: (layer: number, word: number) => void; onLayer: (layer: number) => void;
}) {
  const last = pieces.length - 1;
  return (
    <div className="lab-sentence">
      <p>What it would say next, after each layer. The bluer, the surer; a blank says the same as above, or is not sure.</p>
      <div className="lab-grid" style={{ gridTemplateColumns: `52px repeat(${last}, minmax(0, 1fr)) minmax(112px, 1.35fr)` }}>
        <span />
        {pieces.map((p, i) => <button key={i} type="button" className="lab-word" aria-pressed={p.word === target?.word} title={`Change what it holds for “${p.text.trim()}”`} onClick={() => onWord(p.word)}>{p.text.trim() || '·'}</button>)}
        {layers.map((at, l) => {
          const layer = l + 1;
          return [
            <button key={`n${l}`} type="button" className="lab-layer-name" aria-label={`Go into layer ${layer}`} onClick={() => onLayer(layer)}>{layer === 1 ? 'Layer 1' : layer % 7 === 0 ? layer : <i>{layer}</i>}</button>,
            ...pieces.map((p, i) => {
              const answer = i === last, got = answer ? at[0] : grid?.[l]?.[i], was = answer && l > 0 ? layers[l - 1]?.[0] : undefined;
              const says = answer && got && got[1] > 0.12 && (!was || was[0] !== got[0] || was[1] <= 0.12);
              return <button key={`${l}.${i}`} type="button" tabIndex={-1} className="lab-cell" data-answer={answer || undefined} data-sure={(answer && (got?.[1] ?? 0) > 0.6) || undefined} data-nudged={(nudge && nudge.layer === layer && nudge.word === p.word) || undefined} style={strong(got?.[1] ?? 0)} title={got ? `Layer ${layer}, after “${p.text.trim()}”: ${shown(got[0])}, ${percent(got[1])}` : undefined} onClick={() => onCell(layer, p.word)}>{says ? shown(got[0]) : ''}</button>;
            }),
          ];
        })}
      </div>
    </div>
  );
}

/** Every layer as a slab, bluer the more this answer needs it. */
export function ModelView({ about, matter, sentence, page, onLayer }: { about: LabAnswer<'about'> | null; matter: LabAnswer<'matter'> | null; sentence: string; page: LabPage; onLayer: (layer: number) => void }) {
  const word = matter ? shown(matter.word) : '';
  return (
    <div className="lab-model">
      <h2>{LAYERS} layers{about ? `, ${Math.round(about.numbers / 1e6)} million numbers` : ''}</h2>
      <p>{matter ? `Bluer layers matter more to this answer: without them, “${word}” becomes less likely.` : 'Working out which layers this answer needs…'}</p>
      <div className="lab-slabs" role="group" aria-label="Layers">
        {range(LAYERS).map((l) => <button key={l} type="button" data-changed={page.changes.some((c) => c.layer === l + 1) || undefined} style={strong(matter ? weightOf(matter.chance, matter.without[l] ?? 0) : 0)} aria-label={`Layer ${l + 1}${matter ? `. Without it, ${word}: ${percent(matter.without[l] ?? 0)}` : ''}`} title={matter ? `Layer ${l + 1}. Without it, “${word}” is ${percent(matter.without[l] ?? 0)} likely.` : `Layer ${l + 1}`} onClick={() => onLayer(l + 1)}><span>{l === 0 || (l + 1) % 7 === 0 ? l + 1 : ''}</span></button>)}
      </div>
      <p className="lab-ends"><span>{sentence}</span><b>{word}</b></p>
    </div>
  );
}

/** One head: a line from the last word to each word before it, as thick as it looks there. */
export function LayerView({ layer, head, pieces, heads, matter, page, onLayer, onNumbers }: { layer: number; head: number; pieces: readonly Piece[]; heads: number[][][] | null; matter: LabAnswer<'matter'> | null; page: LabPage; onLayer: (layer: number) => void; onNumbers: () => void }) {
  const n = pieces.length, row = heads?.[head - 1]?.[n - 1], off = isHeadOff(page, layer, head), W = 1000 / n, at = (i: number) => W * (i + 0.5), end = at(n - 1);
  return (
    <div className="lab-layer">
      <h2>Layer {layer}, head {head}</h2>
      <p>{off ? 'This head is turned off: it still looks, and brings nothing.' : row ? looksWords(row, pieces) : ' '} <button type="button" className="lab-link" onClick={onNumbers}>See its numbers</button></p>
      <div className="lab-looks" data-off={off || undefined}>
        <svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">
          {row?.slice(0, n - 1).map((v, i) => { const far = end - at(i), up = 290 - 40 - far * 0.28; return <path key={i} d={`M${end} 290C${end - far * 0.12} ${up},${at(i) + far * 0.12} ${up},${at(i)} 290`} vectorEffect="non-scaling-stroke" style={{ strokeOpacity: 0.12 + v * 0.88, strokeWidth: 1.5 + v * 20 }} />; })}
        </svg>
        <ol style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>{pieces.map((p, i) => <li key={i}><b>{p.text.trim() || '·'}</b><span>{row ? percent(row[i] ?? 0) : ''}</span></li>)}</ol>
      </div>
      <div className="lab-strip" role="group" aria-label="Layers">{range(LAYERS).map((l) => <button key={l} type="button" aria-pressed={l + 1 === layer} aria-label={`Layer ${l + 1}`} title={`Layer ${l + 1}`} style={strong(matter ? weightOf(matter.chance, matter.without[l] ?? 0) : 0)} onClick={() => onLayer(l + 1)}>{l + 1 === layer || l === 0 || l === LAYERS - 1 ? l + 1 : ''}</button>)}</div>
    </div>
  );
}

/** A corner of the table that decides where a head looks, one square a number. */
export function NumbersView({ layer, head, values, page, cell, onCell }: { layer: number; head: number; values: number[][] | null; page: LabPage; cell: { row: number; column: number }; onCell: (cell: { row: number; column: number }) => void }) {
  const rows = values?.length ?? 40, columns = values?.[0]?.length ?? 60;
  // The squares are one picture: thousands of buttons would be slow to draw and to move through.
  const squares = useMemo(() => values?.flatMap((line, r) => line.map((given, c) => {
    const v = numberAt(page, { layer, head, row: r + 1, column: c + 1 }) ?? given;
    return <rect key={`${r}.${c}`} x={c} y={r} width={1} height={1} data-under={v < 0 || undefined} style={{ fillOpacity: 0.03 + Math.min(1, Math.abs(v) / 0.12) * 0.9 }} />;
  })), [values, page, layer, head]);
  const move = (row: number, column: number) => onCell({ row: Math.min(rows, Math.max(1, row)), column: Math.min(columns, Math.max(1, column)) });
  return (
    <div className="lab-numbers">
      <h2>Where head {head} looks, as numbers</h2>
      <p>Layer {layer}. A corner of the table: {(rows * columns).toLocaleString('en-US')} of {(ROWS * COLUMNS).toLocaleString('en-US')} numbers. Blue is above zero, amber below.</p>
      <svg viewBox={`0 0 ${columns} ${rows}`} role="application" tabIndex={0} aria-label={`Numbers. Row ${cell.row}, column ${cell.column}. Arrows go from one to the next.`}
        onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); move(Math.floor(((e.clientY - box.top) / box.height) * rows) + 1, Math.floor(((e.clientX - box.left) / box.width) * columns) + 1); }}
        onKeyDown={(e) => { const by = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key]; if (by) { e.preventDefault(); move(cell.row + by[0]!, cell.column + by[1]!); } }}>
        {squares}<rect className="lab-chosen" x={cell.column - 1} y={cell.row - 1} width={1} height={1} />
      </svg>
    </div>
  );
}
