import { useRef, useState } from 'react';
import { boundsOf, glyphFor, hasOutline, kernOf, outlineOf, pathOf, type Face } from './type-format';
import { Button, Popover, PopoverTitle, TextRow, ValueRow } from '../../../ui';

/** What a glyph is written as: its letter, or its name where it has none. */
const letterOf = (face: Face, name: string): string => { const g = face.glyphs.find((x) => x.name === name); return g?.chars && g.chars !== ' ' ? [...g.chars][0]! : name; };

/** Two letters as they stand together. */
function PairPicture({ face, left, right, size }: { face: Face; left: string; right: string; size: number }) {
  const a = face.glyphs.find((g) => g.name === left), b = face.glyphs.find((g) => g.name === right);
  if (!a || !b) return null;
  const x = a.advance + kernOf(face, left, right), h = face.ascender - face.descender, w = x + b.advance;
  return (
    <svg className="type-mini" viewBox={`0 ${-face.ascender} ${w} ${h}`} style={{ width: (size * w) / h, height: size }} role="img" aria-label={`${letterOf(face, left)}${letterOf(face, right)}`}>
      <g transform="scale(1,-1)"><path d={pathOf(outlineOf(face, a))} /><path d={pathOf(outlineOf(face, b))} transform={`translate(${x} 0)`} /></g>
    </svg>
  );
}

/**
 * Spacing: the pairs that need more or less room between them than their letters bring (kerning). The chosen one stands
 * large, and dragging it across moves its second letter; every pair set is a card below.
 */
export function TypeSpacing({ face, onChange, onRest }: { face: Face; onChange: (f: Face, typing?: string) => void; onRest?: () => void }) {
  const [pair, setPair] = useState('');
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState(0);
  const chars = [...pair];
  const l = chars[0] ? glyphFor(face, chars[0]) : undefined, r = chars[1] ? glyphFor(face, chars[1]) : undefined;
  const problem = pair && chars.length !== 2 ? 'Type two letters, such as AV.' : pair && (!l || !r) ? `${!l ? chars[0] : chars[1]} is not drawn yet.` : null;
  const at = Math.min(chosen, face.kerning.length - 1), show = face.kerning[at];
  const add = () => {
    if (!l || !r || problem) return;
    const there = face.kerning.findIndex((k) => k.left === l.name && k.right === r.name);
    if (there < 0) onChange({ ...face, kerning: [...face.kerning, { left: l.name, right: r.name, value: -Math.round(face.unitsPerEm * 0.04) }] });
    setChosen(there >= 0 ? there : face.kerning.length); setPair(''); setAdding(false);
  };
  const set = (i: number, value: number) => { const k = face.kerning[i]!; onChange({ ...face, kerning: face.kerning.map((x, j) => (j === i ? { ...x, value } : x)) }, `kern:${k.left} ${k.right}`); };
  const another = (
    <Popover label="Another pair" side="top" align="end" open={adding} onOpenChange={setAdding} trigger={<Button>Another pair</Button>}>
      <PopoverTitle>Another pair</PopoverTitle>
      <form className="type-pair-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input aria-label="Pair to kern" placeholder="AV" value={pair} maxLength={4} autoFocus onChange={(e) => setPair(e.target.value)} />
        <Button kind="primary" disabled={!l || !r || !!problem} onClick={add}>Add pair</Button>
      </form>
      {problem && <p className="type-problem-line">{problem}</p>}
    </Popover>
  );
  return (
    <div className="type-spacing">
      {show ? <PairStage key={`${show.left} ${show.right}`} face={face} left={show.left} right={show.right} value={show.value} onValue={(v) => set(at, v)} />
        : <div className="type-spacing-none"><h2>No pairs set yet</h2><p className="type-faint">Some pairs look too far apart or too close whatever their letters’ own space, such as AV, To or LT.</p></div>}
      <div className="type-pairs">
        <div className="type-pairs-head"><strong>Pairs you set</strong>{another}{onRest && <Button onClick={onRest}>Space the rest with Mobius</Button>}</div>
        <ul aria-label="Pairs">
          {face.kerning.map((k, i) => {
            const a = letterOf(face, k.left), b = letterOf(face, k.right);
            return (
              <li key={`${k.left} ${k.right}`} className="type-pair" aria-current={i === at || undefined}>
                <button type="button" className="type-pair-show" aria-label={`Show ${a}${b}`} onClick={() => setChosen(i)}><PairPicture face={face} left={k.left} right={k.right} size={84} /></button>
                <ValueRow label={`${a} then ${b}`} value={k.value} min={-1000} max={1000} step={1} onChange={(v) => set(i, Math.round(v))} />
                <button type="button" className="type-x" aria-label={`Remove ${a}${b}`} title="Remove" onClick={() => { onChange({ ...face, kerning: face.kerning.filter((_, j) => j !== i) }); setChosen(0); }}>×</button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function PairStage({ face, left, right, value, onValue }: { face: Face; left: string; right: string; value: number; onValue: (v: number) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; from: number } | null>(null);
  // The page keeps still while the letter is dragged, so it goes with the pointer.
  const [still, setStill] = useState<number | null>(null);
  const a = face.glyphs.find((g) => g.name === left), b = face.glyphs.find((g) => g.name === right);
  if (!a || !b) return null;
  // A letter after them, faint, to see the pair in a word.
  const after = ['n', 'o', 'H', 'O'].map((c) => glyphFor(face, c)).find((g) => g && hasOutline(g) && g.name !== right);
  const x = a.advance + value, end = x + b.advance;
  const inkA = boundsOf(outlineOf(face, a)), inkB = boundsOf(outlineOf(face, b));
  const g0 = inkA?.xMax ?? a.advance, g1 = x + (inkB?.xMin ?? 0);
  const top = Math.max(face.ascender, face.capHeight) + face.unitsPerEm * 0.12, h = top + face.unitsPerEm * 0.24;
  const mid = (still ?? end) / 2, u = h / 440;
  const clamp = (v: number) => Math.round(Math.max(-1000, Math.min(1000, v)));
  const gap = (g0 + g1) / 2;
  return (
    <div className="type-pair-stage" role="slider" tabIndex={0} aria-label={`Space between ${letterOf(face, left)} and ${letterOf(face, right)}`} aria-valuenow={value} aria-valuemin={-1000} aria-valuemax={1000}
      onKeyDown={(e) => { const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (by) { e.preventDefault(); onValue(clamp(value + by * (e.shiftKey ? 10 : 1))); } }}
      onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, from: value }; setStill(end); }}
      onPointerMove={(e) => { const d = drag.current; if (d) onValue(clamp(d.from + (e.clientX - d.x) / (svg.current?.getScreenCTM()?.a || 1))); }}
      onPointerUp={() => { drag.current = null; setStill(null); }} onPointerCancel={() => { drag.current = null; setStill(null); }}>
      <svg ref={svg} viewBox={`${mid - h * 0.8} ${-top} ${h * 1.6} ${h}`} aria-hidden="true">
        <line className="type-metric-line" x1={mid - h * 9} x2={mid + h * 9} y1={0} y2={0} strokeWidth={u} />
        <rect className="type-space" x={Math.min(g0, g1)} y={-face.capHeight} width={Math.max(u * 2, Math.abs(g1 - g0))} height={face.capHeight} />
        <g transform="scale(1,-1)">
          <path d={pathOf(outlineOf(face, a))} /><path d={pathOf(outlineOf(face, b))} transform={`translate(${x} 0)`} />
          {after && <path className="type-near" d={pathOf(outlineOf(face, after))} transform={`translate(${end} 0)`} />}
        </g>
        <g transform={`translate(${gap} ${28 * u}) scale(${u})`} className="type-pill">
          <path d="M-38 -6-44 0-38 6M38 -6 44 0 38 6" className="type-pill-pull" />
          <rect x={-28} y={-14} width={56} height={28} rx={14} /><text textAnchor="middle" y={5} fontSize={14}>{value > 0 ? `+${value}` : String(value).replace('-', '−')}</text>
        </g>
      </svg>
    </div>
  );
}

/** The typeface's own facts: its name, and the heights every letter is drawn to, shown on letters of its own. */
export function TypeAbout({ face, path, familyHint, onChange }: { face: Face; path: string; familyHint: string; onChange: (f: Face, typing?: string) => void }) {
  const shown = ['H', 'x', 'p', 'n', 'o', 'O'].map((c) => ({ c, g: glyphFor(face, c) }));
  const pick = [...shown.filter((s) => s.g && hasOutline(s.g)).slice(0, 3)];
  const heights: [keyof Face & ('ascender' | 'capHeight' | 'xHeight' | 'descender'), string][] = [['ascender', 'Ascender'], ['capHeight', 'Capitals'], ['xHeight', 'Small letters'], ['descender', 'Descender']];
  const h = (face.ascender - face.descender) * 1.15, top = face.ascender * 1.08;
  return (
    <div className="type-about">
      <svg className="type-about-face" viewBox={`0 ${-top} ${h * 2.1} ${h}`} aria-hidden="true">
        {heights.map(([k, label]) => <g key={k}><line className="type-metric-line" x1={0} x2={h * 2.1} y1={-face[k]} y2={-face[k]} strokeWidth={h / 420} /><text className="type-metric-name" x={0} y={-face[k] - h / 70} fontSize={h / 30}>{label}</text></g>)}
        <line className="type-metric-line" x1={0} x2={h * 2.1} y1={0} y2={0} strokeWidth={h / 420} />
        <g transform={`translate(${h * 0.42} 0) scale(1,-1)`}>{pick.map((s, i) => <path key={s.c} d={pathOf(outlineOf(face, s.g!))} transform={`translate(${pick.slice(0, i).reduce((x, p) => x + p.g!.advance, 0)} 0)`} />)}</g>
      </svg>
      <div className="type-about-rows">
        <TextRow label="Family" value={face.family ?? ''} placeholder={familyHint} maxLength={63} onChange={(v) => { const f = { ...face }; if (v.trim()) f.family = v; else delete f.family; onChange(f, 'family'); }} />
        <TextRow label="Style" value={face.style ?? ''} placeholder="Regular" maxLength={63} onChange={(v) => { const f = { ...face }; if (v.trim()) f.style = v; else delete f.style; onChange(f, 'style'); }} />
        {heights.map(([k, label]) => <ValueRow key={`${path}${k}`} label={label} value={face[k]} min={-32768} max={32767} onChange={(v) => onChange({ ...face, [k]: Math.round(v) }, k)} />)}
        <p className="type-faint">{face.unitsPerEm} units to the em. The ascender and descender set the font’s line height.</p>
      </div>
    </div>
  );
}
