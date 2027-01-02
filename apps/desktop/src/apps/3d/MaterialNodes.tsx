/** A material's nodes: each shows what it makes, and wires carry it on to the next, until the material at the end. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, PatchCanvas, type PatchSelection, type PortInfo } from '../../ui';
import { Dye, Turned } from './maker-parts';
import type { Recipe } from './scene-made';
import { seenOf } from './scene-make';
import { LAST, MOST_NODES, NODES, comesFrom, fits, insOf, isOver, isRule, newNode, without, type Carries, type MadeNode, type NodeSpec } from './scene-nodes';

const GROUPS = { pattern: ['Patterns', 'blue'], change: ['Changes', 'violet'], colour: ['Colors', 'amber'], material: ['Materials', 'green'] } as const;
const WIRE = { number: 'stone', colour: 'amber', material: 'green' } as const;
const SEEN = 176, WIDE = 210;
const ORDER = Object.entries(NODES).filter(([k]) => k !== LAST).sort(([, a], [, b]) => Object.keys(GROUPS).indexOf(a.group) - Object.keys(GROUPS).indexOf(b.group));
/** Clear of the bar, the two cards at the right and the foot. */
const CLEAR = [52, 346, 70, 0] as const;
const carries = (k: PortInfo['kind']) => k as Carries;
const titleOf = (x: MadeNode, s: NodeSpec) => { const how = s.settings.find((t) => t.pick && t.id === 'how'); return x.kind === 'math' && how ? `Math, ${how.pick![x.values[0]!]!.toLowerCase()}` : s.name; };

/** What each makes by itself, drawn as it comes. */
function usePeeks(recipe: Recipe) {
  const slots = useRef(new Map<string, HTMLCanvasElement>()), last = useRef(new Map<string, ImageData>());
  const key = JSON.stringify({ ...recipe, nodes: recipe.nodes!.map(({ x: _x, y: _y, ...n }) => n) });
  useEffect(() => {
    let wanted = true;
    const put = (id: string, d: ImageData) => { if (!wanted) return; last.current.set(id, d); slots.current.get(id)?.getContext('2d')?.putImageData(d, 0, 0); };
    const t = window.setTimeout(() => { void seenOf(recipe, SEEN, put, () => wanted).catch(() => undefined); }, 30);
    return () => { wanted = false; window.clearTimeout(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (id: string) => (el: HTMLCanvasElement | null) => { if (!el) { slots.current.delete(id); return; } slots.current.set(id, el); const d = last.current.get(id); if (d) el.getContext('2d')?.putImageData(d, 0, 0); };
}

export interface Adding { at: { x: number; y: number } | null; seen: { x: number; y: number } | null; from: PortInfo | null }
/** The list of what can be added; only what fits, when a wire waits for it. */
function AddNode({ adding, onPick, onClose }: { adding: Adding; onPick: (kind: string) => void; onClose: () => void }) {
  const [words, setWords] = useState(''), [at, setAt] = useState(0), box = useRef<HTMLDivElement>(null), from = adding.from;
  const fit = ORDER.filter(([, s]) => (!from || (from.side === 'out' ? insOf(s) : s.outs).some((p) => (from.side === 'out' ? fits(carries(from.kind), p.carries) : fits(p.carries, carries(from.kind))))) && s.name.toLowerCase().includes(words.trim().toLowerCase()));
  useEffect(() => { const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); }; window.addEventListener('pointerdown', away, true); return () => window.removeEventListener('pointerdown', away, true); }, [onClose]);
  useEffect(() => { box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const place = adding.seen ? { left: Math.max(8, Math.min(window.innerWidth - 268, adding.seen.x)), top: Math.max(56, Math.min(window.innerHeight - 408, adding.seen.y - 20)) } : { left: 'calc(50% - 130px)', bottom: 76 };
  return (
    <div ref={box} className="maker-card maker-adding" style={place} role="dialog" aria-label="Add a node">
      <input type="text" autoFocus role="combobox" aria-expanded="true" aria-controls="maker-adding" aria-activedescendant={fit[at] ? `maker-add-${fit[at][0]}` : undefined} aria-label="Find a node" placeholder={from ? 'Find what it goes with' : 'Find a node'} value={words} onChange={(e) => { setWords(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((v) => Math.min(fit.length - 1, Math.max(0, v + (e.key === 'ArrowDown' ? 1 : -1)))); }
          else if (e.key === 'Enter' && fit[at]) { e.preventDefault(); onPick(fit[at][0]); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
        }} />
      <ul id="maker-adding" role="listbox" aria-label="Nodes">
        {fit.map(([kind, s], i) => <li key={kind}>
          {fit[i - 1]?.[1].group !== s.group && <span className="maker-adding-group">{GROUPS[s.group][0]}</span>}
          <button type="button" id={`maker-add-${kind}`} role="option" aria-selected={i === at} tabIndex={-1} data-group={s.group} onPointerEnter={() => setAt(i)} onClick={() => onPick(kind)}>{s.name}</button></li>)}
      </ul>
      {!fit.length && <p>Nothing by that name.</p>}
    </div>
  );
}

export function MaterialNodes({ recipe, adding, onAdding, onChange, preview }: {
  /** With its nodes. */ recipe: Recipe; adding: Adding | null; onAdding: (a: Adding | null) => void;
  /** `drag` names what is being dragged, so one drag is one step back. */ onChange: (nodes: MadeNode[], drag?: string) => void;
  preview: ReactNode;
}) {
  const nodes = recipe.nodes!, [chosen, setChosen] = useState<PatchSelection>(null), peek = usePeeks(recipe);
  const node = chosen?.kind === 'box' ? nodes.find((x) => x.id === chosen.id) : undefined, s = node && NODES[node.kind]!;
  const put = (id: string, to: Partial<MadeNode>, drag?: string) => onChange(nodes.map((x) => (x.id === id ? { ...x, ...to } : x)), drag && `${id} ${drag}`);
  const boxes = useMemo(() => nodes.map((x) => { const is = NODES[x.kind]!, port = (p: { id: string; name: string; carries: Carries }) => ({ id: p.id, label: p.name, kind: p.carries });
    return { id: x.id, x: x.x, y: x.y, title: titleOf(x, is), color: GROUPS[is.group][1], inputs: insOf(is).map(port), outputs: is.outs.map(port), children: <canvas ref={peek(x.id)} width={SEEN} height={SEEN} aria-hidden="true" /> }; }), [nodes]); // eslint-disable-line react-hooks/exhaustive-deps
  const cables = useMemo(() => nodes.flatMap((x) => Object.entries(x.wires).map(([to, [of, out]]) => ({ id: `${x.id} ${to}`, from: { box: of, port: out }, to: { box: x.id, port: to }, color: WIRE[NODES[nodes.find((n) => n.id === of)!.kind]!.outs.find((o) => o.id === out)!.carries] }))), [nodes]);
  const cut = (id: string) => { const [box, to] = id.split(' ') as [string, string]; const x = nodes.find((n) => n.id === box); if (x) put(box, { wires: Object.fromEntries(Object.entries(x.wires).filter(([k]) => k !== to)) }); };
  const freeId = () => { let i = nodes.length + 1; while (nodes.some((x) => x.id === `n${i}`)) i++; return `n${i}`; };
  const freeAt = (x: number, y: number) => { let to = y; while (nodes.some((o) => Math.abs(o.x - x) < WIDE && Math.abs(o.y - to) < 200)) to += 40; return { x, y: to }; };
  const add = (kind: string) => {
    const from = adding?.from, near = node ?? nodes.find((x) => x.kind === LAST)!, id = freeId(), to = adding?.at ?? freeAt(near.x + (near.kind === LAST ? -WIDE - 40 : WIDE + 40), near.y + 40);
    const made = newNode(kind, id, Math.round(from?.side === 'in' ? to.x - WIDE : to.x), Math.round(to.y - 20), 1 + Math.floor(Math.random() * 9999)), is = NODES[kind]!; let all = nodes;
    if (from?.side === 'out') { const ports = insOf(is), p = ports.find((q) => q.carries === from.kind) ?? ports.find((q) => fits(carries(from.kind), q.carries)); if (p) made.wires[p.id] = [from.box, from.id]; }
    if (from?.side === 'in') { const p = is.outs.find((q) => q.carries === from.kind) ?? is.outs.find((q) => fits(q.carries, carries(from.kind))); if (p) all = nodes.map((x) => (x.id === from.box ? { ...x, wires: { ...x.wires, [from.id]: [id, p.id] as const } } : x)); }
    onChange([...all, made]); setChosen({ kind: 'box', id }); onAdding(null);
  };
  const take = (id: string) => { if (nodes.find((x) => x.id === id)?.kind === LAST) return; onChange(without(nodes, id)); setChosen(null); };
  const copy = () => { if (!node || node.kind === LAST || nodes.length >= MOST_NODES) return; const id = freeId(); onChange([...nodes, { ...node, id, ...freeAt(node.x + 30, node.y + 200) }]); setChosen({ kind: 'box', id }); };
  const chancy = node && (isRule(node.kind) || isOver(node.kind) || NODES[node.kind]!.group === 'pattern');
  const from = (id: string) => { const w = node?.wires[id]; if (!w) return null; const of = nodes.find((x) => x.id === w[0])!; return <div key={id} className="maker-wired"><span>{insOf(s!).find((p) => p.id === id)!.name}</span><em>from {titleOf(of, NODES[of.kind]!)}</em><Button kind="quiet" onClick={() => cut(`${node!.id} ${id}`)}>Cut</Button></div>; };
  return (
    <div className="maker-nodes" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); copy(); } }}>
      <PatchCanvas label="Nodes" boxes={boxes} cables={cables} selected={chosen} onSelect={setChosen} clear={CLEAR} onRemove={take} onDisconnect={cut}
        canConnect={(a, b) => a.box !== b.box && fits(carries(a.kind), carries(b.kind)) && !comesFrom(nodes, a.box, b.box)}
        onMove={(id, x, y) => put(id, { x, y }, 'move')} onEmpty={(at, seen, of) => nodes.length < MOST_NODES && onAdding({ at, seen, from: of })}
        onConnect={(a, b) => { const to = 'port' in b ? b.port : b.param; put(b.box, { wires: { ...nodes.find((x) => x.id === b.box)!.wires, [to]: [a.box, a.port] } }); }} />
      <div className="maker-beside">
        {preview}
        {node && s && <section className="maker-card maker-turns" aria-label={titleOf(node, s)}>
          <h2>{titleOf(node, s)}</h2>
          {s.ins.map((p) => (s.colours.some((d) => d.id === p.id) ? null : from(p.id)))}
          {s.settings.map((t, i) => ((node.kind === 'math' && ((t.id === 'x' && node.wires.a) || (t.id === 'y' && node.wires.b))) || (node.kind === LAST && !node.wires.height) ? null : from(t.id) ?? <Turned key={t.id} turn={t} value={node.values[i]!} onChange={(v) => put(node.id, { values: node.values.map((o, k) => (k === i ? v : o)) }, t.id)} />))}
          {s.colours.some((d) => node.wires[d.id]) && s.colours.map((d) => from(d.id))}
          {!(node.kind === LAST && node.wires.all) && s.colours.some((d) => !node.wires[d.id]) && <><h3>{s.colours.length > 1 ? 'Colors' : 'Color'}</h3><div className="maker-dyes">{s.colours.map((d, i) => (node.wires[d.id] ? null : <Dye key={d.id} name={d.name} value={node.colours[i]!} onChange={(v) => put(node.id, { colours: node.colours.map((o, k) => (k === i ? v : o)) }, d.name)} />))}</div></>}
          {node.kind === LAST ? <p className="maker-hint">What comes in here is the material. Wire a color, height, roughness or metal to put it in place of the material’s own.</p>
            : <div className="maker-pair">{chancy && <Button onClick={() => put(node.id, { own: 1 + Math.floor(Math.random() * 9999) })}>Another one</Button>}<Button onClick={copy}>Copy</Button><Button onClick={() => take(node.id)}>Take away</Button></div>}
        </section>}
      </div>
      {adding && <AddNode adding={adding} onPick={add} onClose={() => onAdding(null)} />}
    </div>
  );
}
