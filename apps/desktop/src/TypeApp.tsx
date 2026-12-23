/**
 * Type (docs/design/new-apps.md): draw the letters of a typeface, space and kern them, and export a font that
 * installs. A typeface is `type/<folder>/<family>.json` (type-format.ts); Export writes `<family>.ttf` (type-ttf.ts)
 * or a `<family>.ufo` folder (type-ufo.ts) beside it, and Bring in reads a UFO from Glyphs, FontLab or RoboFont.
 * Glyphs is the letters with the one chosen drawn large (select and move points, or draw with the pen); Kerning is
 * the pairs; Info is the vertical metrics. The test line under every view is set in the font itself, compiled as you
 * draw, so what it shows is what the exported font will do.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NotesSidebar, newItemIn, type SidebarWords } from './NotesSidebar';
import { EmptyState } from './EmptyState';
import type { NotesState } from './useNotes';
import { useUndo } from './useUndo';
import { useUndoKeys } from './undo-keys';
import { AppMenu, BAR_ICONS, barIcon, Button, Dialog, OneBarEnd, OneBarTools, OneTool, Segmented, ToolbarControls, ToolbarUndoFrom, useOneBar, type MenuEntry } from './ui';

const SELECT = barIcon('M5 3.500 15 9l-4.500 1.200L13 15.500l-1.800.8-2.400-5.200L5 14z');
const PEN = barIcon('m4 16 1.200-5L11.500 4.500l4 4L9 14.800zM4 16l4.500-4.500');
import {
  ACCENTED, accentPlan, correctDirections, decompose, familyOf, glyphFor, hasOutline, layoutLine, makeAccented, MARKS, nameFor, nameOk, onCurve, outlineOf, parseFace, pathOf, shiftGlyph, sideBearings, writeFace,
  type Contour, type Face, type Glyph, type Pt,
} from './type-format';
import { compileOtf, compileTtf } from './type-ttf';
import { readUfo, writeUfo } from './type-ufo';
import './type-app.css';

export const TYPE_WORDS: SidebarWords = {
  app: 'Type', group: 'folder', groups: 'Folders', item: 'typeface', items: 'typefaces', defaultGroup: 'Fonts',
  about: 'A typeface is its letters, drawn as outlines, with their spacing and kerning; export makes a font that installs.',
};

export function TypeSidebar(props: { faces: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('./SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { faces, ...rest } = props;
  return <NotesSidebar notes={faces} words={TYPE_WORDS} {...rest} />;
}

type View = 'glyphs' | 'kerning' | 'info';
type Tool = 'select' | 'pen';

/** What Mobius is asked when the person says what they want drawn, with what it needs to start. */
export function typePrompt(words: string, path: string, face: Face): string {
  const drawn = face.glyphs.map((g) => g.chars ?? g.name).join('');
  return [
    `Help with this typeface: "${words.trim()}".`,
    `Read skills.read app:type for the format. The typeface is type/${path}, ${face.unitsPerEm} units to the em, with ${face.glyphs.length} glyphs (${drawn.slice(0, 120)}).`,
    'Draw new glyphs in the style of the ones there: the same stem widths, curves, overshoot and side bearings. Keep the names and points of glyphs you leave alone.',
  ].join('\n');
}
export const TYPE_IDEAS = [
  'Draw the rest of the lower case in this style',
  'Draw the digits 0 to 9',
  'Add kerning for the common pairs',
  'Draw the capitals A to Z',
];

/** The letters most fonts start with, offered as faint tiles until they are drawn. */
const STARTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?\'"-()&'];

export function TypeView({ faces: notes, onAsk }: { faces: NotesState; onAsk?: (prompt: string) => void }) {
  const path = notes.page?.path ?? null;
  const parsed = useMemo(() => parseFace(notes.text), [notes.text]);
  const face = 'face' in parsed ? parsed.face : null;
  const one = useOneBar();
  const [view, setView] = useState<View>('glyphs');
  const [tool, setTool] = useState<Tool>('select');
  const [chosen, setChosen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [accenting, setAccenting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const lastEdit = useRef<string | null>(null);

  useEffect(() => { setNote(null); lastEdit.current = null; setChosen(null); }, [path]);
  useEffect(() => { if (!note) return undefined; const t = setTimeout(() => setNote(null), 5000); return () => clearTimeout(t); }, [note]);

  const history = useUndo('type', path, notes.text, notes.edit);
  const change = useCallback((next: Face, typing?: string) => {
    const text = writeFace(next);
    if (text === notes.text) return;
    history.record(notes.text, text, !!typing && typing === lastEdit.current);
    lastEdit.current = typing ?? null;
    notes.edit(text);
  }, [notes, history]);
  const undo = useCallback(() => { lastEdit.current = null; history.undo(); }, [history]);
  const redo = useCallback(() => { lastEdit.current = null; history.redo(); }, [history]);
  useUndoKeys('.type-view', undo, redo);

  if (!notes.page || !path) {
    return (
      <section className="type-view type-empty-view" aria-label="Type">
        <EmptyState waiting={!notes.arrived} app="type" label="No typeface open" title={notes.notebooks.some((n) => n.pages.length) ? 'No typeface open' : 'No typefaces yet'} line="Draw the letters of your own font, space and kern them, and export a font that installs." action={{ label: 'New typeface', run: () => newItemIn(notes, null, TYPE_WORDS.defaultGroup), keys: 'Ctrl+N' }} />
      </section>
    );
  }
  if (!face) return <section className="type-view" aria-label="Type"><p className="type-problem" role="alert">{'problem' in parsed ? parsed.problem : 'This typeface could not be read.'}</p></section>;
  const family = familyOf(face, path);
  const glyph = face.glyphs.find((g) => g.name === chosen) ?? face.glyphs.find(hasOutline) ?? face.glyphs[0] ?? null;

  const addGlyph = (chars: string) => {
    const made: Glyph[] = [];
    for (const ch of [...new Set([...chars])]) {
      if (glyphFor(face, ch) || made.some((g) => g.chars === ch)) continue;
      const lower = ch !== ch.toUpperCase();
      made.push({ name: nameFor({ ...face, glyphs: [...face.glyphs, ...made] }, ch), chars: ch, advance: Math.round(face.unitsPerEm * (ch === ' ' ? 0.26 : lower ? 0.55 : 0.65)), contours: [] });
    }
    if (!made.length) { const g = glyphFor(face, [...chars][0] ?? ''); if (g) setChosen(g.name); return; }
    change({ ...face, glyphs: [...face.glyphs, ...made] });
    setChosen(made[0]!.name);
    setView('glyphs');
  };
  const setGlyph = (name: string, next: Glyph, typing?: string) => {
    const renamed = next.name !== name;
    change({
      ...face,
      // A renamed glyph stays a part of the glyphs it is drawn into.
      glyphs: face.glyphs.map((g) => (g.name === name ? next : renamed && g.components?.some((c) => c.glyph === name) ? { ...g, components: g.components.map((c) => (c.glyph === name ? { ...c, glyph: next.name } : c)) } : g)),
      kerning: renamed ? face.kerning.map((k) => ({ ...k, left: k.left === name ? next.name : k.left, right: k.right === name ? next.name : k.right })) : face.kerning,
    }, typing);
    if (renamed) setChosen(next.name);
  };
  const removeGlyph = (name: string) => {
    // Glyphs that drew this one in keep its shape, as outlines of their own.
    const glyphs = face.glyphs.filter((g) => g.name !== name).map((g) => (g.components?.some((c) => c.glyph === name) ? decompose(face, g) : g));
    change({ ...face, glyphs, kerning: face.kerning.filter((k) => k.left !== name && k.right !== name) });
    setChosen(null);
  };

  /** Compiles and saves the font beside the typeface; its file name, or null when it was not saved (and says why). */
  const saveFont = async (kind: 'ttf' | 'otf', quiet = false): Promise<string | null> => {
    try {
      const { bytes, problems } = kind === 'otf' ? compileOtf(face, family) : compileTtf(face, family);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const file = `${family}.${kind}`;
      const r = await window.mobius.type?.exportFont(path, file, btoa(bin));
      if (!r || ('ok' in r && r.ok === false)) { setNote(`The font was not saved${r && 'message' in r ? `: ${r.message}` : '.'}`); return null; }
      if (!quiet) setNote(`Saved ${file} beside the typeface.${kind === 'otf' ? ' Its curves are kept as drawn.' : ''} Install puts it in your fonts.${problems.length ? ` ${problems[0]}` : ''}`);
      return file;
    } catch (e) { setNote(`The font was not made: ${e instanceof Error ? e.message : String(e)}`); return null; }
  };
  const exportFont = (kind: 'ttf' | 'otf' = 'ttf') => saveFont(kind);
  const installFont = async () => {
    const file = await saveFont('ttf', true);
    if (!file) return;
    const full = face.style && face.style !== 'Regular' ? `${family} ${face.style}` : family;
    const r = await window.mobius.type?.installFont?.(path, file, full);
    setNote(!r ? 'Installing fonts is not available here.' : r.ok ? `${full} is installed. Other apps have it now; some show it after they restart.` : r.message);
  };
  const exportUfo = async () => {
    const r = await window.mobius.type?.exportUfo(path, `${family}.ufo`, writeUfo(face, family));
    setNote(!r || ('ok' in r && r.ok === false) ? `The UFO was not saved${r && 'message' in r ? `: ${r.message}` : '.'}` : `Saved ${family}.ufo beside the typeface, for Glyphs, FontLab or RoboFont.`);
  };
  const bringIn = async () => {
    const r = await window.mobius.type?.readUfo();
    if (!r || 'cancelled' in r) return;
    if (!('files' in r)) { setNote(r.message); return; }
    const read = readUfo(r.files);
    if ('problem' in read) { setNote(read.problem); return; }
    const folder = path.split('/')[0]!;
    const made = await notes.createPage(folder, read.family ?? r.name, writeFace(read.face));
    setNote(made ? `Brought in ${read.face.glyphs.length} glyphs${read.problems.length ? `. ${read.problems[0]}` : '.'}` : 'The UFO could not be brought in.');
  };
  const makeAccents = (chars: string[]) => {
    let next = face;
    const made: string[] = [];
    for (const ch of chars) {
      const plan = accentPlan(next, ch);
      if (!('base' in plan) || glyphFor(next, ch)) continue;
      const g = makeAccented(next, plan);
      next = { ...next, glyphs: [...next.glyphs, g] };
      made.push(g.name);
    }
    if (!made.length) return;
    change(next);
    setChosen(made[0]!);
    setNote(`Made ${made.length} accented letter${made.length === 1 ? '' : 's'} from their letters and accents. Change a letter or an accent and they follow.`);
  };
  const addMarks = (spacing: string[]) => {
    const made: Glyph[] = [];
    for (const ch of spacing) {
      if (glyphFor(face, ch)) continue;
      const m = MARKS.find((k) => k.spacing === ch);
      const name = ch === '\u0131' ? 'dotlessi' : ch === '\u0237' ? 'dotlessj' : m?.name ?? nameFor(face, ch);
      made.push({ name: face.glyphs.some((g) => g.name === name) ? nameFor(face, ch) : name, chars: ch, advance: Math.round(face.unitsPerEm * (m ? 0.33 : 0.25)), contours: [] });
    }
    if (!made.length) return;
    change({ ...face, glyphs: [...face.glyphs, ...made] });
    setChosen(made[0]!.name);
    setView('glyphs');
  };
  const tidy = () => { if (glyph) setGlyph(glyph.name, { ...glyph, contours: correctDirections(glyph.contours) }); };

  const saves: MenuEntry[] = [
    { label: 'Install font', run: () => { void installFont(); } },
    { label: 'Export font (.ttf)', run: () => { void exportFont('ttf'); }, separated: true },
    { label: 'Export font (.otf)', run: () => { void exportFont('otf'); } },
    { label: 'Export UFO', run: () => { void exportUfo(); } },
  ];
  const menu: MenuEntry[] = [
    ...(onAsk ? [{ label: 'Type with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'Add glyphs…', run: () => setAdding(true), separated: !!onAsk },
    { label: 'Accented letters…', run: () => setAccenting(true) },
    ...saves.map((m, i) => ({ ...m, separated: i === 0 })),
    { label: 'Bring in a UFO…', run: () => { void bringIn(); } },
    ...(glyph ? [
      { label: 'Correct path directions', run: tidy, separated: true },
      { label: `Delete glyph ${glyph.name}`, run: () => removeGlyph(glyph.name) },
    ] : []),
  ];

  return (
    <section className="type-view" aria-label={`Type: ${notes.page.title}`}>
      <ToolbarUndoFrom undo={undo} redo={redo} />
      {one && <>
        <OneBarTools app="type" first={{ label: 'Add glyphs', title: 'Add glyphs for the characters you type', icon: BAR_ICONS.add, run: () => setAdding(true) }}
          modes={{ label: 'Show', now: view, choose: (v) => setView(v as View), items: [{ id: 'glyphs', label: `Glyphs ${face.glyphs.length}` }, { id: 'kerning', label: `Kerning ${face.kerning.length}` }, { id: 'info', label: 'Info' }] }}
          groups={view === 'glyphs' ? [[
            { label: 'Select', title: 'Choose and move points', icon: SELECT, pressed: tool === 'select', run: () => setTool('select') },
            { label: 'Pen', title: 'Draw an outline, point by point', icon: PEN, pressed: tool === 'pen', run: () => setTool('pen') },
          ]] : []}
          name={menu.filter((m) => m.label !== 'Add glyphs…')} />
        <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: install the font, or export it', icon: BAR_ICONS.share, menu: saves }} /></OneBarEnd>
      </>}
      {!one && <>
      <ToolbarControls label="Add">
        <button type="button" className="strip-btn bar-tool-btn" title="Add glyphs for the characters you type" onClick={() => setAdding(true)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>Glyph</span>
        </button>
        {view === 'glyphs' && <Segmented<Tool> label="Tool" value={tool} onChange={setTool} choices={[{ value: 'select', label: 'Select' }, { value: 'pen', label: 'Pen' }]} />}
        <button type="button" className="strip-btn bar-tool-btn" title="Export a TrueType font (.ttf) beside the typeface; ⋯ has .otf" onClick={() => { void exportFont('ttf'); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v10M6 9l4 4 4-4M4 16h12" /></svg><span>Export</span>
        </button>
        <button type="button" className="strip-btn bar-tool-btn" title="Install the font on this computer, for you, so every app can use it" onClick={() => { void installFont(); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15.5h12M7 4h6l1 8H6z" /><path d="M10 7v3" /></svg><span>Install</span>
        </button>
      </ToolbarControls>
      <ToolbarControls label="Show" place="view">
        <Segmented<View> label="Show" value={view} onChange={setView} choices={[{ value: 'glyphs', label: `Glyphs ${face.glyphs.length}` }, { value: 'kerning', label: `Kerning ${face.kerning.length}` }, { value: 'info', label: 'Info' }]} />
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius">
        <button type="button" className="strip-btn bar-text-btn" title="Mobius draws glyphs in your style, or kerns pairs" onClick={() => setAsking(true)}>With Mobius…</button>
      </ToolbarControls>}
      <AppMenu label="Type" entries={menu} />
      </>}

      <div className="type-main">
        {view === 'glyphs' ? (
          <div className="type-glyphs-page">
            <GlyphGrid face={face} chosen={glyph?.name ?? null} onChoose={setChosen} onAdd={addGlyph} />
            {glyph ? <GlyphEditor key={glyph.name} face={face} glyph={glyph} tool={tool} onChange={(g, typing) => setGlyph(glyph.name, g, typing)} onTool={setTool} />
              : <div className="type-editor type-faint-center"><p>Add a glyph to start drawing.</p></div>}
            {glyph && <GlyphInspector face={face} glyph={glyph} onChange={(g, typing) => setGlyph(glyph.name, g, typing)} />}
          </div>
        ) : view === 'kerning' ? <Kerning face={face} onChange={change} /> : <Info face={face} path={path} onChange={change} />}
        <TestLine face={face} family={family} path={path} />
      </div>
      {note && <p className="type-note" role="status">{note}</p>}
      {accenting && <AccentsDialog face={face} onClose={() => setAccenting(false)} onMake={(chars) => { setAccenting(false); makeAccents(chars); }} onDraw={(chars) => { setAccenting(false); addMarks(chars); }} />}
      <AddDialog open={adding} onOpenChange={setAdding} onAdd={(chars) => { setAdding(false); addGlyph(chars); }} />
      <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => { setAsking(false); onAsk?.(typePrompt(words, path, face)); }} />
    </section>
  );
}

/** A glyph drawn small: its outline in the em, baseline and side bearings included. */
function GlyphPicture({ face, glyph, size = 56 }: { face: Face; glyph: Glyph; size?: number }) {
  const h = face.ascender - face.descender;
  const w = Math.max(glyph.advance, h * 0.3);
  return (
    <svg className="type-mini" viewBox={`${(glyph.advance - w) / 2} ${-face.ascender} ${w} ${h}`} width={size} height={size} aria-hidden="true">
      <path d={pathOf(outlineOf(face, glyph))} transform="scale(1,-1)" />
    </svg>
  );
}

function GlyphGrid({ face, chosen, onChoose, onAdd }: { face: Face; chosen: string | null; onChoose: (n: string) => void; onAdd: (chars: string) => void }) {
  const missing = STARTERS.filter((ch) => !glyphFor(face, ch));
  return (
    <div className="type-grid-pane">
      <ul className="type-grid" aria-label="Glyphs">
        {face.glyphs.map((g) => (
          <li key={g.name}>
            <button type="button" className="type-tile" aria-pressed={g.name === chosen} aria-label={`Glyph ${g.name}`} onClick={() => onChoose(g.name)}>
              <GlyphPicture face={face} glyph={g} />
              <span className="type-tile-name">{g.chars && g.chars !== ' ' ? g.chars : g.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {missing.length > 0 && (
        <>
          <h3 className="type-grid-head">Not drawn yet</h3>
          <ul className="type-grid type-grid-missing" aria-label="Not drawn yet">
            {missing.map((ch) => (
              <li key={ch}><button type="button" className="type-tile type-tile-missing" aria-label={`Add ${ch}`} title={`Add a glyph for ${ch}`} onClick={() => onAdd(ch)}>{ch}</button></li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

type Sel = { c: number; i: number };
const key = (s: Sel): string => `${s.c}:${s.i}`;
/** A point being placed with the pen: where it is and, when dragged out, its handles. */
type Node = { x: number; y: number; out?: [number, number] };

/** The pen's nodes as a closed contour: a line between plain nodes, a curve where a node was dragged out. */
export function contourOfNodes(nodes: Node[]): Contour {
  const out: Contour = [];
  nodes.forEach((n, i) => {
    const prev = nodes[(i - 1 + nodes.length) % nodes.length]!;
    if (prev.out || n.out) {
      const a = prev.out ?? [prev.x, prev.y];
      const b: [number, number] = n.out ? [2 * n.x - n.out[0], 2 * n.y - n.out[1]] : [n.x, n.y];
      out.push([Math.round(a[0]), Math.round(a[1]), 'o'], [Math.round(b[0]), Math.round(b[1]), 'o']);
    }
    out.push(n.out ? [Math.round(n.x), Math.round(n.y), 's'] : [Math.round(n.x), Math.round(n.y)]);
  });
  // start on the first node: move the control points that lead into it to the end
  const lead = out.findIndex(onCurve);
  return [...out.slice(lead), ...out.slice(0, lead)];
}

function GlyphEditor({ face, glyph, tool, onChange, onTool }: { face: Face; glyph: Glyph; tool: Tool; onChange: (g: Glyph, typing?: string) => void; onTool: (t: Tool) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Glyph | null>(null); // the glyph while a drag is under way
  const [nodes, setNodes] = useState<Node[]>([]);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const drag = useRef<{ kind: 'points' | 'box' | 'pen'; x: number; y: number; base: Glyph; moved: boolean } | null>(null);
  const shown = draft ?? glyph;
  const pad = face.unitsPerEm * 0.15;
  const top = Math.max(face.ascender, face.capHeight) + pad;
  const bottom = Math.min(face.descender, 0) - pad;
  const left = -pad;
  const width = Math.max(shown.advance, face.unitsPerEm * 0.3) + 2 * pad;

  useEffect(() => { if (tool === 'select' && nodes.length) setNodes([]); }, [tool, nodes.length]);

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const s = svg.current!; const m = s.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [Math.round(p.x), Math.round(-p.y)];
  };
  const finishPen = useCallback((close: boolean) => {
    if (close && nodes.length >= 2) onChange({ ...glyph, contours: correctDirections([...glyph.contours, contourOfNodes(nodes)]) });
    setNodes([]);
  }, [nodes, glyph, onChange]);

  /** Moves the chosen points by dx, dy; a point on the outline takes its control points with it. */
  const moved = (base: Glyph, picked: Set<string>, dx: number, dy: number): Glyph => ({
    ...base,
    contours: base.contours.map((c, ci) => {
      const n = c.length;
      const go = new Set<number>();
      c.forEach((p, i) => {
        if (!picked.has(key({ c: ci, i }))) return;
        go.add(i);
        if (onCurve(p)) for (const j of [(i + 1) % n, (i - 1 + n) % n]) if (!onCurve(c[j]!)) go.add(j);
      });
      return c.map((p, i): Pt => (go.has(i) ? (p[2] ? [p[0] + dx, p[1] + dy, p[2]] : [p[0] + dx, p[1] + dy]) : p));
    }),
  });

  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const [x, y] = at(e);
    svg.current?.setPointerCapture(e.pointerId);
    if (tool === 'pen') {
      const first = nodes[0];
      const near = 10 / (svg.current?.getScreenCTM()?.a || 1); // ten pixels, in font units
      if (first && nodes.length >= 2 && Math.hypot(first.x - x, first.y - y) < near) { finishPen(true); return; }
      setNodes([...nodes, { x, y }]);
      drag.current = { kind: 'pen', x, y, base: glyph, moved: false };
      return;
    }
    const hit = (e.target as Element).closest('[data-pt]')?.getAttribute('data-pt');
    if (hit) {
      const next = e.shiftKey ? new Set(sel) : sel.has(hit) ? sel : new Set<string>();
      if (e.shiftKey && sel.has(hit)) next.delete(hit); else next.add(hit);
      setSel(next);
      drag.current = { kind: 'points', x, y, base: glyph, moved: false };
    } else {
      if (!e.shiftKey) setSel(new Set());
      drag.current = { kind: 'box', x, y, base: glyph, moved: false };
      setBox({ x0: x, y0: y, x1: x, y1: y });
    }
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = at(e);
    d.moved = d.moved || x !== d.x || y !== d.y;
    if (d.kind === 'pen') {
      if (d.moved) setNodes((ns) => ns.map((n, i) => (i === ns.length - 1 ? { ...n, out: [x, y] } : n)));
    } else if (d.kind === 'points') {
      setDraft(moved(d.base, sel, x - d.x, y - d.y));
    } else {
      setBox({ x0: d.x, y0: d.y, x1: x, y1: y });
    }
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'points' && draft) { onChange(draft); setDraft(null); }
    if (d.kind === 'box' && box) {
      const [x0, x1] = [Math.min(box.x0, box.x1), Math.max(box.x0, box.x1)]; const [y0, y1] = [Math.min(box.y0, box.y1), Math.max(box.y0, box.y1)];
      const next = new Set(sel);
      glyph.contours.forEach((c, ci) => c.forEach((p, i) => { if (p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1) next.add(key({ c: ci, i })); }));
      setSel(next); setBox(null);
    }
  };
  const toggleSmooth = (e: React.MouseEvent) => {
    const hit = (e.target as Element).closest('[data-pt]')?.getAttribute('data-pt');
    if (!hit || tool !== 'select') return;
    const [c, i] = hit.split(':').map(Number) as [number, number];
    const p = glyph.contours[c]?.[i];
    if (!p || !onCurve(p)) return;
    onChange({ ...glyph, contours: glyph.contours.map((con, ci) => (ci !== c ? con : con.map((q, qi): Pt => (qi !== i ? q : q[2] === 's' ? [q[0], q[1]] : [q[0], q[1], 's'])))) });
  };
  const keyDown = (e: React.KeyboardEvent) => {
    if (tool === 'pen' && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); finishPen(e.key === 'Enter'); if (e.key === 'Escape') onTool('select'); return; }
    if (!sel.size) return;
    const step = e.shiftKey ? 10 : 1;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const a = arrows[e.key];
    if (a) { e.preventDefault(); onChange(moved(glyph, sel, a[0], a[1]), `nudge:${[...sel].join(',')}`); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      const contours = glyph.contours.map((c, ci) => c.filter((_, i) => !sel.has(key({ c: ci, i })))).filter((c) => c.some(onCurve) && c.length >= 2);
      onChange({ ...glyph, contours }); setSel(new Set());
    }
    if (e.key === 'Escape') setSel(new Set());
  };

  const lines: Array<[number, string]> = [[face.ascender, 'Ascender'], [face.capHeight, 'Cap height'], [face.xHeight, 'x-height'], [0, 'Baseline'], [face.descender, 'Descender']];
  const stroke = (width / 600).toFixed(2);
  const r = width / 140;
  const penPath = nodes.length ? pathOf([contourOfNodes(nodes)]).replace(/Z$/, '') : '';

  return (
    <div className="type-editor" data-tool={tool}>
      <svg ref={svg} className="type-canvas" role="application" aria-label={`Drawing ${glyph.name}`} tabIndex={0}
        viewBox={`${left} ${-top} ${width} ${top - bottom}`} preserveAspectRatio="xMidYMid meet"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={toggleSmooth} onKeyDown={keyDown}>
        {lines.map(([y, label]) => (
          <g key={label} className="type-metric">
            <line x1={left} x2={left + width} y1={-y} y2={-y} strokeWidth={stroke} />
            <text x={left + width - r} y={-y - r} fontSize={r * 2.4} textAnchor="end">{label}</text>
          </g>
        ))}
        <line className="type-side" x1={0} x2={0} y1={-top} y2={-bottom} strokeWidth={stroke} />
        <line className="type-side" x1={shown.advance} x2={shown.advance} y1={-top} y2={-bottom} strokeWidth={stroke} />
        <g transform="scale(1,-1)">
          {shown.components?.length ? <path className="type-part" d={pathOf(outlineOf(face, { ...shown, contours: [] }))} /> : null}
          <path className="type-fill" d={pathOf(shown.contours)} strokeWidth={stroke} />
          {penPath && <path className="type-pen-path" d={penPath} strokeWidth={stroke} />}
          {shown.contours.map((c, ci) => c.map((p, i) => {
            if (onCurve(p)) return null;
            const n = c.length;
            const prev = c[(i - 1 + n) % n]!; const next = c[(i + 1) % n]!;
            const to = onCurve(prev) ? prev : next;
            return <line key={`h${ci}:${i}`} className="type-handle" x1={p[0]} y1={p[1]} x2={to[0]} y2={to[1]} strokeWidth={stroke} />;
          }))}
          {shown.contours.map((c, ci) => c.map((p, i) => {
            const k = key({ c: ci, i }); const on = sel.has(k);
            return p[2] === 'o' ? <circle key={k} data-pt={k} className="type-pt type-pt-off" data-on={on || undefined} cx={p[0]} cy={p[1]} r={r * 0.75} strokeWidth={stroke} />
              : p[2] === 's' ? <circle key={k} data-pt={k} className="type-pt" data-on={on || undefined} cx={p[0]} cy={p[1]} r={r} strokeWidth={stroke} />
              : <rect key={k} data-pt={k} className="type-pt" data-on={on || undefined} x={p[0] - r} y={p[1] - r} width={r * 2} height={r * 2} strokeWidth={stroke} />;
          }))}
          {nodes.map((n, i) => <rect key={`n${i}`} className="type-pt" data-on x={n.x - r} y={n.y - r} width={r * 2} height={r * 2} strokeWidth={stroke} />)}
        </g>
        {box && <rect className="type-box" x={Math.min(box.x0, box.x1)} y={-Math.max(box.y0, box.y1)} width={Math.abs(box.x1 - box.x0)} height={Math.abs(box.y1 - box.y0)} strokeWidth={stroke} />}
      </svg>
      <p className="type-hint">{tool === 'pen'
        ? nodes.length ? 'Click to add a corner, drag for a curve. Click the first point or press Enter to close; Esc to stop.' : 'Click to place the first point of a new contour.'
        : 'Drag points to move them, or drag round several. Arrows nudge, Shift by 10. Double-click a point to make it smooth or a corner.'}</p>
    </div>
  );
}

/** A number input that writes as it is typed, one undo step a field. */
function Num({ label, value, onChange, min = -32768, max = 32767 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <label className="type-field">
      <span>{label}</span>
      <input type="number" value={text} min={min} max={max} onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v)) onChange(Math.max(min, Math.min(max, Math.round(v)))); }} />
    </label>
  );
}

function GlyphInspector({ face, glyph, onChange }: { face: Face; glyph: Glyph; onChange: (g: Glyph, typing?: string) => void }) {
  const sb = sideBearings({ ...glyph, contours: outlineOf(face, glyph) });
  const [name, setName] = useState(glyph.name);
  useEffect(() => setName(glyph.name), [glyph.name]);
  const nameProblem = name !== glyph.name && (!nameOk(name) ? 'No spaces; letters, digits and . _ - only.' : face.glyphs.some((g) => g.name === name) ? 'Another glyph has that name.' : null);
  return (
    <aside className="type-inspector" aria-label="Glyph">
      <label className="type-field">
        <span>Name</span>
        <input value={name} maxLength={63} onChange={(e) => setName(e.target.value)} onBlur={() => { if (name !== glyph.name && !nameProblem) onChange({ ...glyph, name }); else setName(glyph.name); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} aria-invalid={!!nameProblem || undefined} />
      </label>
      {nameProblem && <p className="type-field-problem">{nameProblem}</p>}
      <label className="type-field">
        <span>Characters</span>
        <input value={glyph.chars ?? ''} maxLength={8} onChange={(e) => { const chars = [...new Set([...e.target.value])].join(''); const g = { ...glyph }; if (chars) g.chars = chars; else delete g.chars; onChange(g, `chars:${glyph.name}`); }} />
      </label>
      <Num label="Width" value={glyph.advance} min={0} max={65535} onChange={(v) => onChange({ ...glyph, advance: v }, `width:${glyph.name}`)} />
      {sb && <>
        <Num label="Left side" value={sb.left} onChange={(v) => { const g = shiftGlyph(glyph, v - sb.left); onChange({ ...g, advance: Math.max(0, glyph.advance + v - sb.left) }, `left:${glyph.name}`); }} />
        <Num label="Right side" value={sb.right} onChange={(v) => onChange({ ...glyph, advance: Math.max(0, glyph.advance + v - sb.right) }, `right:${glyph.name}`)} />
      </>}
      <p className="type-faint">{glyph.contours.length} contour{glyph.contours.length === 1 ? '' : 's'}, {glyph.contours.reduce((s, c) => s + c.length, 0)} points</p>
      <Parts face={face} glyph={glyph} onChange={onChange} />
    </aside>
  );
}

/** Other glyphs drawn into this one (an accented letter's letter and accent), each moved by x and y. */
function Parts({ face, glyph, onChange }: { face: Face; glyph: Glyph; onChange: (g: Glyph, typing?: string) => void }) {
  const parts = glyph.components ?? [];
  const others = face.glyphs.filter((g) => g.name !== glyph.name && hasOutline(g));
  const set = (i: number, next: Partial<{ x: number; y: number }>) => onChange({ ...glyph, components: parts.map((c, k) => (k === i ? { ...c, ...next } : c)) }, `part:${glyph.name}:${i}:${Object.keys(next).join()}`);
  const remove = (i: number) => { const rest = parts.filter((_, k) => k !== i); const g: Glyph = { ...glyph, components: rest }; if (!rest.length) delete g.components; onChange(g); };
  return (
    <section className="type-parts" aria-label="Parts">
      <h3>Parts</h3>
      {parts.length === 0 && <p className="type-faint">Draw another glyph in, such as an accent over a letter.</p>}
      {parts.map((c, i) => (
        <div key={i} className="type-part-row">
          <span className="type-part-name">{c.glyph}</span>
          <Num label="x" value={c.x} onChange={(v) => set(i, { x: v })} />
          <Num label="y" value={c.y} onChange={(v) => set(i, { y: v })} />
          <button type="button" className="type-x" aria-label={`Remove part ${c.glyph}`} onClick={() => remove(i)}>×</button>
        </div>
      ))}
      <label className="type-field">
        <span>Add a part</span>
        <select value="" onChange={(e) => { if (e.target.value) onChange({ ...glyph, components: [...parts, { glyph: e.target.value, x: 0, y: 0 }] }); }}>
          <option value="">Choose a glyph…</option>
          {others.map((g) => <option key={g.name} value={g.name}>{g.chars ? `${[...g.chars][0]} ${g.name}` : g.name}</option>)}
        </select>
      </label>
      {parts.length > 0 && <Button kind="quiet" onClick={() => onChange(decompose(face, glyph))}>Make parts into outlines</Button>}
    </section>
  );
}

function Kerning({ face, onChange }: { face: Face; onChange: (f: Face, typing?: string) => void }) {
  const [pair, setPair] = useState('');
  const [chosen, setChosen] = useState(0);
  const chars = [...pair];
  const l = chars[0] ? glyphFor(face, chars[0]) : undefined; const r = chars[1] ? glyphFor(face, chars[1]) : undefined;
  const problem = pair && chars.length !== 2 ? 'Type two characters, such as AV.' : pair && (!l || !r) ? `There is no glyph for ${!l ? chars[0] : chars[1]} yet.` : null;
  const add = () => {
    if (!l || !r || problem) return;
    const at = face.kerning.findIndex((k) => k.left === l.name && k.right === r.name);
    if (at >= 0) { setChosen(at); setPair(''); return; }
    onChange({ ...face, kerning: [...face.kerning, { left: l.name, right: r.name, value: -Math.round(face.unitsPerEm * 0.04) }] });
    setChosen(face.kerning.length); setPair('');
  };
  const show = face.kerning[chosen] ?? face.kerning[0];
  const label = (n: string): string => { const g = face.glyphs.find((x) => x.name === n); return g?.chars && g.chars !== ' ' ? [...g.chars][0]! : n; };
  return (
    <div className="type-kerning">
      <div className="type-kern-list">
        <form className="type-kern-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input aria-label="Pair to kern" placeholder="Pair, such as AV" value={pair} maxLength={4} onChange={(e) => setPair(e.target.value)} />
          <Button kind="primary" disabled={!l || !r || !!problem} onClick={add}>Add pair</Button>
        </form>
        {problem && <p className="type-field-problem">{problem}</p>}
        {face.kerning.length === 0 ? <p className="type-faint">No pairs yet. Kern the pairs that look too far apart or too close, such as AV, To or LT.</p> : (
          <ul aria-label="Pairs">
            {face.kerning.map((k, i) => (
              <li key={`${k.left} ${k.right}`} className="type-kern-row" aria-current={k === show || undefined}>
                <button type="button" className="type-kern-pair" onClick={() => setChosen(i)}>{label(k.left)}{label(k.right)}</button>
                <Num label={`Kerning ${label(k.left)}${label(k.right)}`} value={k.value} onChange={(v) => onChange({ ...face, kerning: face.kerning.map((x, j) => (j === i ? { ...x, value: v } : x)) }, `kern:${k.left} ${k.right}`)} />
                <button type="button" className="type-kern-remove" aria-label={`Remove ${label(k.left)}${label(k.right)}`} onClick={() => { onChange({ ...face, kerning: face.kerning.filter((_, j) => j !== i) }); setChosen(0); }}>×</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="type-kern-show">
        {show && <Outlines face={face} text={`${label(show.left)}${label(show.right)}`} height={220} />}
      </div>
    </div>
  );
}

/** A line set from the outlines themselves, kerning included. */
function Outlines({ face, text, height }: { face: Face; text: string; height: number }) {
  const placed = layoutLine(face, text);
  const last = placed[placed.length - 1];
  const w = last ? last.x + last.glyph.advance : face.unitsPerEm;
  const h = face.ascender - face.descender;
  return (
    <svg className="type-outlines" viewBox={`0 ${-face.ascender} ${w} ${h}`} style={{ height, width: (height * w) / h }} role="img" aria-label={text}>
      <g transform="scale(1,-1)">{placed.map((p, i) => <path key={i} d={pathOf(outlineOf(face, p.glyph))} transform={`translate(${p.x} 0)`} />)}</g>
    </svg>
  );
}

function Info({ face, path, onChange }: { face: Face; path: string; onChange: (f: Face, typing?: string) => void }) {
  return (
    <div className="type-info">
      <label className="type-field">
        <span>Family</span>
        <input value={face.family ?? ''} placeholder={familyOf({ ...face, family: undefined }, path)} maxLength={63} onChange={(e) => { const f = { ...face }; if (e.target.value.trim()) f.family = e.target.value; else delete f.family; onChange(f, 'family'); }} />
      </label>
      <label className="type-field">
        <span>Style</span>
        <input value={face.style ?? ''} placeholder="Regular" maxLength={63} onChange={(e) => { const f = { ...face }; if (e.target.value.trim()) f.style = e.target.value; else delete f.style; onChange(f, 'style'); }} />
      </label>
      <Num label="Ascender" value={face.ascender} onChange={(v) => onChange({ ...face, ascender: v }, 'ascender')} />
      <Num label="Cap height" value={face.capHeight} onChange={(v) => onChange({ ...face, capHeight: v }, 'capHeight')} />
      <Num label="x-height" value={face.xHeight} onChange={(v) => onChange({ ...face, xHeight: v }, 'xHeight')} />
      <Num label="Descender" value={face.descender} onChange={(v) => onChange({ ...face, descender: v }, 'descender')} />
      <p className="type-faint">{face.unitsPerEm} units to the em. Ascender and descender set the line height of the exported font.</p>
    </div>
  );
}

let fontCount = 0;
/** The test line, set in the font compiled from what is drawn now. */
function TestLine({ face, family, path }: { face: Face; family: string; path: string }) {
  const [text, setText] = useState(() => { try { return window.localStorage.getItem(`mobius.type.test:${path}`) ?? ''; } catch { return ''; } });
  const [loaded, setLoaded] = useState<{ name: string; problem?: string } | null>(null);
  const sample = text || face.glyphs.filter((g) => g.chars && hasOutline(g)).map((g) => [...g.chars!][0]).join('').slice(0, 40) || 'Type here';
  useEffect(() => {
    let live = true; let added: FontFace | null = null;
    const t = setTimeout(() => {
      try {
        const { bytes } = compileTtf(face, family);
        const name = `mobius-type-${(fontCount += 1)}`;
        const ff = new FontFace(name, bytes.buffer as ArrayBuffer);
        void ff.load().then((f) => { if (!live) return; document.fonts.add(f); added = f; setLoaded({ name }); }, (e: unknown) => { if (live) setLoaded({ name: '', problem: e instanceof Error ? e.message : 'the font did not load' }); });
      } catch (e) { setLoaded({ name: '', problem: e instanceof Error ? e.message : String(e) }); }
    }, 250);
    return () => { live = false; clearTimeout(t); if (added) document.fonts.delete(added); };
  }, [face, family]);
  return (
    <div className="type-test">
      <input className="type-test-input" aria-label="Test line" placeholder={`Type to try ${family}`} value={text}
        onChange={(e) => { setText(e.target.value); try { window.localStorage.setItem(`mobius.type.test:${path}`, e.target.value); } catch { /* not kept */ } }} />
      {loaded?.problem ? <p className="type-field-problem" role="alert">The font does not load yet: {loaded.problem}</p>
        : <p className="type-test-line" data-ready={loaded ? 'true' : undefined} style={loaded ? { fontFamily: `"${loaded.name}", "Adobe NotDef"` } : { visibility: 'hidden' }}>{sample}</p>}
    </div>
  );
}

/**
 * Accented letters from parts: which of Latin-1's and Latin Extended-A's can be built now from drawn letters and
 * accents (made as components, so they follow the letter and the accent), and which accents are still to draw.
 */
function AccentsDialog({ face, onClose, onMake, onDraw }: { face: Face; onClose: () => void; onMake: (chars: string[]) => void; onDraw: (chars: string[]) => void }) {
  const plans = useMemo(() => ACCENTED.filter((ch) => !glyphFor(face, ch)).map((ch) => accentPlan(face, ch)), [face]);
  const ready = plans.filter((p) => 'base' in p).map((p) => p.ch);
  const needs = [...new Set(plans.flatMap((p) => ('needs' in p ? p.needs : [])))];
  // Letters themselves are drawn from the grid; here only the accents (and dotless i and j) are offered.
  const marks = needs.filter((ch) => MARKS.some((m) => m.spacing === ch) || ch === '\u0131' || ch === '\u0237');
  const have = ACCENTED.filter((ch) => glyphFor(face, ch)).length;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} wide title="Accented letters"
      description="Built from a letter and its accent, so they change when either does. Each accent sits centered over the letter; move it under Parts."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ready.length} onClick={() => onMake(ready)}>{ready.length ? `Make ${ready.length}` : 'Make'}</Button></>}>
      <p className="type-faint" role="status">{ready.length ? `${ready.length} can be made now` : 'None can be made yet'}{have ? ` · ${have} already here` : ''}</p>
      {ready.length > 0 && <p className="type-accent-list" aria-label="Can be made">{ready.join(' ')}</p>}
      {marks.length > 0 && (
        <div className="type-accent-needs">
          <p>{ready.length ? 'More can be made once these are drawn:' : 'Draw the accents first:'} <span className="type-accent-list">{marks.join(' ')}</span></p>
          <Button onClick={() => onDraw(marks)}>Add {marks.length === 1 ? 'it' : `these ${marks.length}`} to draw</Button>
        </div>
      )}
    </Dialog>
  );
}

function AddDialog({ open, onOpenChange, onAdd }: { open: boolean; onOpenChange: (o: boolean) => void; onAdd: (chars: string) => void }) {
  const [chars, setChars] = useState('');
  useEffect(() => { if (open) setChars(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add glyphs" description="Type the characters to draw; each gets a glyph of its own."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!chars} onClick={() => onAdd(chars)}>Add</Button></>}>
      <label className="type-field">
        <span>Characters</span>
        <input value={chars} maxLength={200} placeholder="abcdefg" onChange={(e) => setChars(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && chars) { e.preventDefault(); onAdd(chars); } }} />
      </label>
    </Dialog>
  );
}

function AskDialog({ open, onOpenChange, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Type with Mobius" description="Say what to draw or kern. What Mobius changes waits for you to keep."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="type-field type-words">
        <span>What would you like?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="Draw the rest of the lower case in this style" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="type-ideas" role="group" aria-label="Ideas">
        {TYPE_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}

