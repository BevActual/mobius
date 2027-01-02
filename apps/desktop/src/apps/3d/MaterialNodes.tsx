/** A material's nodes: each shows what it makes, and wires carry it on to the next, until the material at the end. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button, IconButton, Menu, PatchCanvas, barIcon, type PatchSelection, type PortInfo } from '../../ui';
import { Dye, Turned } from './maker-parts';
import type { Recipe } from './scene-made';
import { seenOf } from './scene-make';
import { keepGroup, keptGroups, letGroup } from './kept-groups';
import { LAST, MOST_NODES, NODES, colourOf, comesFrom, copiesOf, countOf, fits, framesOf, grouped, inFrame, insOf, isEnd, isOver, isRule, levelAt, newNode, onFront, putBetween, shownBy, specOf, turnedInto, turnedTo, ungrouped, valueOf, withLevel, without, type Carries, type MadeNode, type NodeSpec } from './scene-nodes';

const GROUPS = { pattern: ['Patterns', 'blue'], change: ['Changes', 'violet'], colour: ['Colors', 'amber'], material: ['Materials', 'green'] } as const;
const WIRE = { number: 'stone', colour: 'amber', material: 'green' } as const;
const SEEN = 176, WIDE = 210;
const ORDER = Object.entries(NODES).filter(([k]) => k !== LAST).sort(([, a], [, b]) => Object.keys(GROUPS).indexOf(a.group) - Object.keys(GROUPS).indexOf(b.group));
/** Clear of the bar, the two cards at the right and the foot. */
const CLEAR = [52, 346, 70, 0] as const;
const carries = (k: PortInfo['kind']) => k as Carries;
const titleOf = (x: MadeNode, s: NodeSpec) => { const how = s.settings.find((t) => t.pick && t.id === 'how'); return x.kind === 'math' && how ? `Math, ${how.pick![x.values[0]!]!.toLowerCase()}` : s.name; };

/** What each makes by itself, drawn as it comes. */
function usePeeks(recipe: Recipe, path: readonly string[]) {
  const slots = useRef(new Map<string, HTMLCanvasElement>()), last = useRef(new Map<string, ImageData>());
  const shows = useMemo(() => shownBy(recipe.nodes!, path), [recipe.nodes, path]), now = useRef(shows); now.current = shows;
  const key = JSON.stringify(recipe, (k, v: unknown) => (k === 'x' || k === 'y' ? undefined : v));
  const draw = (id: string, el: HTMLCanvasElement | undefined) => { const d = last.current.get(now.current.get(id) ?? ''); if (el) { if (d) el.getContext('2d')!.putImageData(d, 0, 0); else if (!now.current.has(id)) el.getContext('2d')!.clearRect(0, 0, SEEN, SEEN); } };
  useEffect(() => {
    let wanted = true;
    const put = (id: string, d: ImageData) => { if (!wanted) return; last.current.set(id, d); for (const [slot, el] of slots.current) if (now.current.get(slot) === id) el.getContext('2d')!.putImageData(d, 0, 0); };
    const t = window.setTimeout(() => { void seenOf(recipe, SEEN, put, () => wanted).catch(() => undefined); }, 30);
    return () => { wanted = false; window.clearTimeout(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // A group may now show another of those in it, with nothing else about the material changed.
  useEffect(() => { for (const [id, el] of slots.current) draw(id, el); }, [shows]); // eslint-disable-line react-hooks/exhaustive-deps
  return (id: string) => (el: HTMLCanvasElement | null) => { if (!el) slots.current.delete(id); else { slots.current.set(id, el); draw(id, el); } };
}

export interface Adding { /** One that is to become another kind, and the kind it is. */ instead?: string; was?: string; at: { x: number; y: number } | null; seen: { x: number; y: number } | null; from: PortInfo | null }
/** The list of what can be added; only what fits, when a wire waits for it. */
function AddNode({ adding, onPick, onClose }: { adding: Adding; onPick: (kind: string, kept?: MadeNode) => void; onClose: () => void }) {
  const [words, setWords] = useState(''), [at, setAt] = useState(0), box = useRef<HTMLDivElement>(null), from = adding.from;
  const yours = useMemo(() => (adding.instead ? [] : keptGroups()), [adding.instead]), list = useMemo<[string, NodeSpec, MadeNode?][]>(() => [...ORDER, ...yours.map((g): [string, NodeSpec, MadeNode] => [`yours-${g.name}`, specOf(g), g])], [yours]), headOf = (e: [string, NodeSpec, MadeNode?]) => (e[2] ? 'Yours' : GROUPS[e[1].group][0]);
  const fit = list.filter(([kind, s]) => kind !== adding.was && (!from || (from.side === 'out' ? insOf(s) : s.outs).some((p) => (from.side === 'out' ? fits(carries(from.kind), p.carries) : fits(p.carries, carries(from.kind))))) && s.name.toLowerCase().includes(words.trim().toLowerCase()));
  useEffect(() => { const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); }; window.addEventListener('pointerdown', away, true); return () => window.removeEventListener('pointerdown', away, true); }, [onClose]);
  useEffect(() => { box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const place = adding.seen ? { left: Math.max(8, Math.min(window.innerWidth - 268, adding.seen.x)), top: Math.max(56, Math.min(window.innerHeight - 408, adding.seen.y - 20)) } : { left: 'calc(50% - 130px)', bottom: 76 };
  return (
    <div ref={box} className="maker-card maker-adding" style={place} role="dialog" aria-label={adding.instead ? 'Change it to' : 'Add a node'}>
      <input type="text" autoFocus role="combobox" aria-expanded="true" aria-controls="maker-adding" aria-activedescendant={fit[at] ? `maker-add-${fit[at][0]}` : undefined} aria-label="Find a node" placeholder={adding.instead ? 'Change it to' : from ? 'Find what it goes with' : 'Find a node'} value={words} onChange={(e) => { setWords(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((v) => Math.min(fit.length - 1, Math.max(0, v + (e.key === 'ArrowDown' ? 1 : -1)))); }
          else if (e.key === 'Enter' && fit[at]) { e.preventDefault(); onPick(fit[at][0], fit[at][2]); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
        }} />
      <ul id="maker-adding" role="listbox" aria-label="Nodes">
        {fit.map(([kind, s, kept], i) => <li key={kind}>
          {(!i || headOf(fit[i - 1]!) !== headOf(fit[i]!)) && <span className="maker-adding-group">{headOf(fit[i]!)}</span>}
          <button type="button" id={`maker-add-${kind}`} role="option" aria-selected={i === at} tabIndex={-1} data-group={s.group} onPointerEnter={() => setAt(i)} onClick={() => onPick(kind, kept)}>{s.name}</button></li>)}
      </ul>
      {!fit.length && <p>Nothing by that name.</p>}
    </div>
  );
}

/** What a frame, a group or a way into one is called, changed as one leaves it or presses Enter. */
function Called({ name, label, onName }: { name: string; label: string; onName: (to: string) => void }) {
  const [words, setWords] = useState(name), done = () => { if (words.trim() && words.trim() !== name) onName(words.trim()); else setWords(name); };
  return <input type="text" className="maker-frame" aria-label={label} maxLength={36} value={words} onChange={(e) => setWords(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

const CARRY = [['material', 'Material'], ['colour', 'Color'], ['number', 'Value']] as const;
/** A group's way in or out: what goes through it, added, named and taken away. */
function Ways({ node, onPut }: { node: MadeNode; onPut: (x: MadeNode, drag?: string) => void }) {
  const ports = node.ports!, add = (as: Carries, name: string) => { let i = ports.length + 1; while (ports.some((p) => p.id === `${node.kind[0]}${i}`)) i++; let called = name; for (let k = 2; ports.some((p) => p.name === called); k++) called = `${name} ${k}`; onPut({ ...node, ports: [...ports, { id: `${node.kind[0]}${i}`, name: called, carries: as }] }); };
  return <>
    <p className="maker-hint">{node.kind === 'in' ? 'What comes into the group.' : 'What the group gives.'}</p>
    {ports.map((p) => <div key={p.id} className="maker-way"><Called key={p.name} name={p.name} label={`Name of ${p.name}`} onName={(name) => onPut({ ...node, ports: ports.map((o) => (o === p ? { ...o, name } : o)) })} />
      <IconButton label={`Take ${p.name} away`} icon={barIcon('M6 6l8 8M14 6l-8 8')} onClick={() => onPut({ ...node, ports: ports.filter((o) => o !== p), wires: Object.fromEntries(Object.entries(node.wires).filter(([to]) => to !== p.id)) })} /></div>)}
    {ports.length < 12 && <Menu label="Add one" entries={CARRY.map(([as, name]) => ({ label: name, run: () => add(as, name) }))} trigger={<button type="button" className="maker-add">{barIcon('M10 4.500v11M4.500 10h11')}<span>Add one</span></button>} />}
  </>;
}

export function MaterialNodes({ recipe, path, onPath, adding, onAdding, onChange: onAll, preview }: {
  /** With its nodes. */ recipe: Recipe; /** The groups that are open, one in the other. */ path: readonly string[]; onPath: (to: string[]) => void; adding: Adding | null; onAdding: (a: Adding | null) => void;
  /** `drag` names what is being dragged, so one drag is one step back. */ onChange: (nodes: MadeNode[], drag?: string) => void;
  preview: ReactNode;
}) {
  const whole = recipe.nodes!, nodes = levelAt(whole, path) as MadeNode[], room = MOST_NODES - countOf(whole), onChange = (to: MadeNode[], drag?: string) => onAll(withLevel(whole, path, to), drag), [ids, setIds] = useState<string[]>([]), [cable, setCable] = useState<string | null>(null), peek = usePeeks(recipe, path), all = useMemo(() => ids.filter((id) => nodes.some((x) => x.id === id)), [ids, nodes]);
  const frames = useMemo(() => framesOf(nodes), [nodes]), frame = all.length > 0 ? frames.find((f) => f.boxes.length === all.length && f.boxes.every((id) => all.includes(id))) : undefined;
  const chosen: PatchSelection = cable ? { kind: 'cable', id: cable } : all.length === 1 ? { kind: 'box', id: all[0]! } : null;
  const setChosen = (c: PatchSelection) => { setIds(c?.kind === 'box' ? [c.id] : []); setCable(c?.kind === 'cable' ? c.id : null); };
  const some = all.filter((id) => !isEnd(nodes.find((x) => x.id === id)!));
  // Out of a group, it is chosen; into one, nothing is.
  const was = useRef(path); useEffect(() => { const before = was.current; was.current = path; if (before.join('/') !== path.join('/')) { setCable(null); setIds(before.length > path.length ? [before[path.length]!] : []); } }, [path]);
  const node = all.length === 1 ? nodes.find((x) => x.id === all[0]) : undefined, s = node && specOf(node);
  const put = (id: string, to: Partial<MadeNode>, drag?: string) => onChange(nodes.map((x) => (x.id === id ? { ...x, ...to } : x)), drag && `${id} ${drag}`), swap = (x: MadeNode, drag?: string) => put(x.id, x, drag);
  const into = path.length ? levelAt(whole, path.slice(0, -1)).find((x) => x.id === path.at(-1))! : undefined;
  const front = (id: string, name: string) => { if (into && node) onAll(withLevel(whole, path.slice(0, -1), levelAt(whole, path.slice(0, -1)).map((x) => (x === into ? onFront(x, node.id, id, name) : x)))); };
  const ticked = (id: string) => !!into?.front!.some((f) => f.of === node?.id && f.id === id);
  const Tick = (id: string, name: string) => into && node && !isEnd(node) && <IconButton className="maker-tick" label={`${name} on the front of ${into.name}`} pressed={ticked(id)} icon={barIcon(ticked(id) ? 'M5 10.500l3.500 3.500L15 6.500' : 'M10 5v10M5 10h10')} onClick={() => front(id, name)} />;
  const boxes = useMemo(() => nodes.map((x) => { const is = specOf(x), port = (p: { id: string; name: string; carries: Carries }) => ({ id: p.id, label: p.name, kind: p.carries });
    return { id: x.id, x: x.x, y: x.y, title: titleOf(x, is), ...(x.off ? { off: true } : {}), ...(x.kind === 'group' ? { several: true, named: true } : {}), color: GROUPS[is.group][1], inputs: insOf(is).map(port), outputs: is.outs.map(port), ...(x.kind === 'in' || x.kind === 'out' ? { named: true } : { children: <canvas ref={peek(x.id)} width={SEEN} height={SEEN} aria-hidden="true" onDoubleClick={x.kind === 'group' ? () => onPath([...path, x.id]) : undefined} /> }) }; }), [nodes, path]); // eslint-disable-line react-hooks/exhaustive-deps
  const cables = useMemo(() => nodes.flatMap((x) => Object.entries(x.wires).map(([to, [of, out]]) => ({ id: `${x.id} ${to}`, from: { box: of, port: out }, to: { box: x.id, port: to }, color: WIRE[specOf(nodes.find((n) => n.id === of)!).outs.find((o) => o.id === out)!.carries] }))), [nodes]);
  const cut = (id: string) => { const [box, to] = id.split(' ') as [string, string]; const x = nodes.find((n) => n.id === box); if (x) put(box, { wires: Object.fromEntries(Object.entries(x.wires).filter(([k]) => k !== to)) }); };
  const cutAll = (gone: string[]) => onChange(nodes.map((x) => ({ ...x, wires: Object.fromEntries(Object.entries(x.wires).filter(([to]) => !gone.includes(`${x.id} ${to}`))) })));
  const freeId = () => { let i = nodes.length + 1; while (nodes.some((x) => x.id === `n${i}`)) i++; return `n${i}`; };
  const freeAt = (x: number, y: number) => { let to = y; while (nodes.some((o) => Math.abs(o.x - x) < WIDE && Math.abs(o.y - to) < 200)) to += 40; return { x, y: to }; };
  const add = (kind: string, kept?: MadeNode) => {
    if (adding?.instead) { onChange(turnedInto(nodes, adding.instead, kind)); onAdding(null); return; }
    const from = adding?.from, near = node ?? nodes.find((x) => x.kind === LAST || x.kind === 'out')!, id = freeId(), to = adding?.at ?? freeAt(near.x + (near.kind === LAST || near.kind === 'out' ? -WIDE - 40 : WIDE + 40), near.y + 40);
    const x = Math.round(from?.side === 'in' ? to.x - WIDE : to.x), y = Math.round(to.y - 20), made: MadeNode = kept ? { ...kept, id, x, y, wires: {} } : newNode(kind, id, x, y, 1 + Math.floor(Math.random() * 9999)), is = specOf(made);
    if (countOf([made]) > room) { onAdding(null); return; } let all = nodes;
    if (from?.side === 'out') { const ports = insOf(is), p = ports.find((q) => q.carries === from.kind) ?? ports.find((q) => fits(carries(from.kind), q.carries)); if (p) made.wires[p.id] = [from.box, from.id]; }
    if (from?.side === 'in') { const p = is.outs.find((q) => q.carries === from.kind) ?? is.outs.find((q) => fits(q.carries, carries(from.kind))); if (p) all = nodes.map((x) => (x.id === from.box ? { ...x, wires: { ...x.wires, [from.id]: [id, p.id] as const } } : x)); }
    onChange([...all, made]); setChosen({ kind: 'box', id }); onAdding(null);
  };
  const take = (id: string) => { const gone = some.includes(id) ? some : [id]; const left = gone.reduce<MadeNode[]>((l, x) => without(l, x), nodes); if (left.length < nodes.length) onChange(left); setChosen(null); };
  const off = () => { if (!some.length) return; const to = some.some((id) => !nodes.find((x) => x.id === id)!.off); onChange(nodes.map(({ off: _was, ...x }) => (some.includes(x.id) ? { ...x, ...(to ? { off: true as const } : {}) } : { ...x, ...(_was ? { off: _was } : {}) }))); };
  const copy = () => {
    if (!some.length || room <= 0) return;
    const at = some.map((id) => nodes.find((x) => x.id === id)!), top = Math.min(...at.map((x) => x.y)), x = Math.min(...at.map((o) => o.x)), tall = Math.max(...at.map((o) => o.y)) - top, to = freeAt(x + 30, top + tall + 200);
    const { nodes: next, made } = copiesOf(nodes, some, [to.x - x, to.y - top]); if (made.length) { onChange(next); setCable(null); setIds(made); }
  };
  const group = () => { const to = some.length ? grouped(nodes, some, frame?.name, path.length) : null; if (to) { onChange(to.nodes); setCable(null); setIds([to.id]); } };
  const apart = (id: string) => { const to = ungrouped(nodes, id); onChange(to.nodes); setCable(null); setIds(to.made); };
  const keys = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, select, textarea, [role="slider"]')) return;
    const k = e.key.toLowerCase(), held = e.ctrlKey || e.metaKey, go = (does: () => void) => { e.preventDefault(); e.stopPropagation(); does(); };
    if (held && k === 'd') go(copy); else if (held && k === 'g' && e.shiftKey) go(() => node?.kind === 'group' && apart(node.id)); else if (held && k === 'g') go(group);
     else if (held && k === 'a') go(() => { setCable(null); setIds(nodes.map((x) => x.id)); }); else if (!held && !e.altKey && k === 'm' && some.length) go(off);
    else if ((k === 'delete' || k === 'backspace') && some.length > 1) go(() => take(some[0]!)); else if (k === 'escape' && all.length > 1) go(() => setChosen(null));
  };
  const between = (id: string, w: string) => { const [box, port] = w.split(' ') as [string, string]; return putBetween(nodes, id, box, port); };
  const chancy = node && (isRule(node.kind) || isOver(node.kind) || (s!.group === 'pattern')), open = node?.kind === 'group', [keptNow, setKept] = useState(0), kept = useMemo(() => (open && node ? keptGroups().some((g) => JSON.stringify([g.name, g.inside, g.front]) === JSON.stringify([node.name, node.inside, node.front])) : false), [node, open, keptNow]);
  const from = (id: string) => { const w = node?.wires[id]; if (!w) return null; const of = nodes.find((x) => x.id === w[0])!; return <div key={id} className="maker-wired"><span>{insOf(s!).find((p) => p.id === id)!.name}</span><em>from {titleOf(of, specOf(of))}</em><Button kind="quiet" onClick={() => cut(`${node!.id} ${id}`)}>Cut</Button></div>; };
  return (
    <div className="maker-nodes" onKeyDownCapture={keys}>
      <PatchCanvas key={path.join('/')} label={into ? `Nodes in ${into.name}` : 'Nodes'} boxes={boxes} cables={cables} selected={chosen} onSelect={setChosen} chosen={all} frames={frames} onChoose={(to) => { setCable(null); setIds(to); }}
        onMoveAll={(to) => onChange(nodes.map((x) => { const at = to.find((o) => o.id === x.id); return at ? { ...x, x: at.x, y: at.y } : x; }), `${to.map((o) => o.id).join()} move`)}
        canInsert={(id, w) => !!between(id, w)} onInsert={(id, w) => { const next = between(id, w); if (next) onChange(next, `${id} move`); }} onCut={cutAll}
        onRewire={(w, to) => { const [box, port] = w.split(' ') as [string, string], was = nodes.find((x) => x.id === box)?.wires[port]; if (!was) return; const end = to && ('port' in to ? to.port : to.param); onChange(nodes.map((x) => { const left = x.id === box ? Object.fromEntries(Object.entries(x.wires).filter(([k]) => k !== port)) : x.wires; return x.id === to?.box ? { ...x, wires: { ...left, [end!]: was } } : { ...x, wires: left }; })); }} clear={CLEAR} onRemove={take} onDisconnect={cut}
        canConnect={(a, b) => a.box !== b.box && fits(carries(a.kind), carries(b.kind)) && !comesFrom(nodes, a.box, b.box)}
        onMove={(id, x, y) => put(id, { x, y }, 'move')} onEmpty={(at, seen, of) => room > 0 && onAdding({ at, seen, from: of })}
        onConnect={(a, b) => { const to = 'port' in b ? b.port : b.param; put(b.box, { wires: { ...nodes.find((x) => x.id === b.box)!.wires, [to]: [a.box, a.port] } }); }} />
      <div className="maker-beside">
        {preview}
        {node && s && <section className="maker-card maker-turns" aria-label={titleOf(node, s)}>
          {open ? <Called key={node.id} label="Name of the group" name={node.name!} onName={(name) => swap({ ...node, name })} /> : <h2>{titleOf(node, s)}</h2>}
          {into && !isEnd(node) && (s.settings.length > 0 || s.colours.length > 0) && <p className="maker-hint">A tick puts it on the front of {into.name}.</p>}
          {node.ports && <Ways node={node} onPut={swap} />}
          {!node.ports && s.ins.map((p) => (s.colours.some((d) => d.id === p.id) ? null : from(p.id)))}
          {s.settings.map((t) => ((node.kind === 'math' && ((t.id === 'x' && node.wires.a) || (t.id === 'y' && node.wires.b))) || (node.kind === LAST && !node.wires.height) ? null : from(t.id) ?? <div key={t.id} className="maker-turn"><Turned turn={t} value={valueOf(node, t.id)} onChange={(v) => swap(turnedTo(node, t.id, v), t.id)} />{Tick(t.id, t.name)}</div>))}
          {s.colours.some((d) => node.wires[d.id]) && s.colours.map((d) => from(d.id))}
          {!(node.kind === LAST && node.wires.all) && s.colours.some((d) => !node.wires[d.id]) && <><h3>{s.colours.length > 1 ? 'Colors' : 'Color'}</h3><div className="maker-dyes">{s.colours.map((d) => (node.wires[d.id] ? null : <span key={d.id} className="maker-turn"><Dye name={d.name} value={colourOf(node, d.id)} onChange={(v) => swap(turnedTo(node, d.id, v), d.name)} />{Tick(d.id, d.name)}</span>))}</div></>}
          {open && !s.settings.length && !s.colours.length && !s.ins.length && <p className="maker-hint">Nothing is on its front yet. Open it and tick what should be.</p>}
          {open && <div className="maker-pair"><Button kind="primary" onClick={() => onPath([...path, node.id])}>Open it</Button><Button onClick={() => { if (kept) letGroup(node.name!); else keepGroup(node); setKept((v) => v + 1); }}>{kept ? 'Forget it' : 'Keep for later'}</Button><Button keys="Ctrl+Shift+G" onClick={() => apart(node.id)}>Ungroup</Button><Button keys="M" pressed={!!node.off} onClick={off}>{node.off ? 'Switch on' : 'Switch off'}</Button><Button keys="Ctrl+D" onClick={copy}>Copy</Button><Button onClick={() => take(node.id)}>Take away</Button></div>}
          {node.kind === LAST && <p className="maker-hint">What comes in here is the material. Wire a color, height, roughness or metal to put it in place of the material’s own.</p>}
          {!open && !isEnd(node) && <div className="maker-pair">{chancy && <Button onClick={() => put(node.id, { own: 1 + Math.floor(Math.random() * 9999) })}>Another one</Button>}<Button onClick={() => onAdding({ instead: node.id, was: node.kind, at: null, seen: null, from: null })}>Change to…</Button><Button keys="M" pressed={!!node.off} onClick={off}>{node.off ? 'Switch on' : 'Switch off'}</Button><Button keys="Ctrl+D" onClick={copy}>Copy</Button><Button keys="Ctrl+G" onClick={group}>Group</Button><Button onClick={() => take(node.id)}>Take away</Button></div>}
        </section>}
        {!all.length && !cable && <section className="maker-card maker-turns" aria-label="How nodes are handled"><p className="maker-hint">Press a node to change it. Shift and drag chooses several, Ctrl and drag cuts wires. Let a node go on a wire to put it in.</p></section>}
        {all.length > 1 && <section className="maker-card maker-turns" aria-label={frame ? frame.name : `${all.length} nodes`}>
          <h2>{all.length} nodes</h2>
          {frame && <Called key={frame.boxes.join()} label="Name of the frame" name={frame.name} onName={(name) => onChange(inFrame(nodes, all, name))} />}
          <div className="maker-pair"><Button kind="primary" keys="Ctrl+G" onClick={group}>Group</Button><Button onClick={() => onChange(inFrame(nodes, all, frame ? null : 'Frame'))}>{frame ? 'Without the frame' : 'In a frame'}</Button><Button keys="Ctrl+D" onClick={copy}>Copy</Button><Button onClick={off}>{some.every((id) => nodes.find((x) => x.id === id)!.off) ? 'Switch on' : 'Switch off'}</Button><Button onClick={() => take(some[0] ?? '')}>Take away</Button></div>
        </section>}
      </div>
      {adding && <AddNode adding={adding} onPick={add} onClose={() => onAdding(null)} />}
    </div>
  );
}
