/**
 * Type (docs/design/new-apps.md): draw the letters of a typeface, space and kern them, and export a font that
 * installs. A typeface is `type/<folder>/<family>.json` (type-format.ts); Export writes `<family>.ttf` (type-ttf.ts)
 * or a `<family>.ufo` folder (type-ufo.ts) beside it, and Bring in reads a UFO from Glyphs, FontLab or RoboFont.
 * Letters is a line of words set large and the whole alphabet, the letters still to draw faint (TypeLetters.tsx); one
 * opened is drawn large, to move its points and its space or draw with the pen. Spacing is the pairs and About the
 * name and heights (TypeSpacing.tsx). The words are set in the font itself, compiled as you draw, so what they show is
 * what the exported font will do.
 */
import { withSteps } from '@mobius/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { newItemIn } from '../../../common/library/NotesSidebar';
import { TYPE_WORDS } from '../../../common/people/guest-words';
import { EmptyState } from '../../../common/basics/EmptyState';
import type { NotesState } from '../../../common/library/useNotes';
import { useUndo } from '../../../common/basics/useUndo';
import { useUndoKeys } from '../../../common/basics/undo-keys';
import { AppMenu, BAR_ICONS, barIcon, Button, Dialog, FootTools, Menu, OneBarEnd, OneBarTools, OneTool, PanelTab, Segmented, TextRow, ToolbarControls, ToolbarUndoFrom, useNoSide, useOneBar, useStepBack, ValueRow, type BarTool, type MenuEntry } from '../../../ui';

const SELECT = barIcon('M5 3.500 15 9l-4.500 1.200L13 15.500l-1.800.8-2.400-5.200L5 14z');
const PEN = barIcon('m4 16 1.200-5L11.500 4.500l4 4L9 14.800zM4 16l4.500-4.500');
import {
  ACCENTED, accentPlan, correctDirections, decompose, familyOf, glyphFor, hasOutline, makeAccented, MARKS, nameFor, nameOk, onCurve, outlineOf, parseFace, pathOf, shiftGlyph, sideBearings, writeFace,
  type Contour, type Face, type Glyph, type Pt,
} from './type-format';
import { LetterGrid, LettersDone, LetterPicture, WordsLine, glyphWords, useTestWords } from './TypeLetters';
import { TypeAbout, TypeSpacing } from './TypeSpacing';
import { compileOtf, compileTtf } from './type-ttf';
import { readUfo, writeUfo } from './type-ufo';
import './type-app.css';

type View = 'letters' | 'spacing' | 'about';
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

export function TypeView({ faces: notes, onAsk }: { faces: NotesState; onAsk?: (prompt: string) => void }) {
  const path = notes.page?.path ?? null;
  const parsed = useMemo(() => parseFace(notes.text), [notes.text]);
  const face = 'face' in parsed ? parsed.face : null;
  const one = useOneBar();
  /** The Desk is on: the drawing tools stand at the letter's foot, and its settings beside it. */
  const foot = useNoSide();
  const [view, setView] = useState<View>('letters');
  const [tool, setTool] = useState<Tool>('select');
  const [chosen, setChosen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [accenting, setAccenting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /** Another letter shown faint behind the open one, to compare them. */
  const [words, setWords] = useTestWords(face, path ?? '');
  const [behind, setBehind] = useState<string | null>(null);
  const lastEdit = useRef<string | null>(null);

  useEffect(() => { setNote(null); lastEdit.current = null; setChosen(null); setBehind(null); }, [path]);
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
  const letterOpen = view === 'letters' && !!face?.glyphs.some((g) => g.name === chosen);
  useStepBack('type', foot && letterOpen ? { label: 'Letters', run: () => setChosen(null) } : null);

  if (!notes.page || !path) {
    return (
      <section className="type-view type-empty-view" aria-label="Type">
        <EmptyState waiting={!notes.arrived} app="type" label="No typeface open" title={notes.notebooks.some((n) => n.pages.length) ? 'No typeface open' : 'No typefaces yet'} line="Draw the letters of your own font, space and kern them, and export a font that installs." action={{ label: 'New typeface', run: () => newItemIn(notes, null, TYPE_WORDS.defaultGroup), keys: 'Ctrl+N' }} />
      </section>
    );
  }
  if (!face) return <section className="type-view" aria-label="Type"><p className="type-problem" role="alert">{'problem' in parsed ? parsed.problem : 'This typeface could not be read.'}</p></section>;
  const family = familyOf(face, path);
  /** The letter that is open; none while all of them are shown. */
  const glyph = view === 'letters' ? face.glyphs.find((g) => g.name === chosen) ?? null : null;
  // A letter with nothing in it opens with the pen in hand.
  const open = (name: string) => { setChosen(name); setView('letters'); setTool(face.glyphs.some((g) => g.name === name && hasOutline(g)) ? 'select' : 'pen'); };

  const addGlyph = (chars: string) => {
    const made: Glyph[] = [];
    for (const ch of [...new Set([...chars])]) {
      if (glyphFor(face, ch) || made.some((g) => g.chars === ch)) continue;
      const lower = ch !== ch.toUpperCase();
      made.push({ name: nameFor({ ...face, glyphs: [...face.glyphs, ...made] }, ch), chars: ch, advance: Math.round(face.unitsPerEm * (ch === ' ' ? 0.26 : lower ? 0.55 : 0.65)), contours: [] });
    }
    if (!made.length) { const g = glyphFor(face, [...chars][0] ?? ''); if (g) open(g.name); return; }
    change({ ...face, glyphs: [...face.glyphs, ...made] });
    setChosen(made[0]!.name);
    setView('letters'); setTool('pen');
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
    setView('letters');
  };
  const askFor = (words: string) => onAsk?.(withSteps(words, typePrompt(words, path, face)));
  const tidy = () => { if (glyph) setGlyph(glyph.name, { ...glyph, contours: correctDirections(glyph.contours) }); };

  const tools: BarTool[] = [
    { label: 'Select', title: 'Move points: drag one, or round several; arrows nudge, Shift by 10. Double-click one to make it smooth or a corner', icon: SELECT, pressed: tool === 'select', run: () => setTool('select') },
    { label: 'Pen', title: 'Draw: click for a corner, drag for a curve. Click the first point or press Enter to close, Esc to stop', icon: PEN, pressed: tool === 'pen', run: () => setTool('pen') },
  ];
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

  const settings = (g: Glyph) => <GlyphInspector face={face} glyph={g} behind={behind} onBehind={setBehind} onChange={(next, typing) => setGlyph(g.name, next, typing)} />;

  return (
    <section className="type-view" aria-label={`Type: ${notes.page.title}`}>
      <ToolbarUndoFrom undo={undo} redo={redo} canUndo={history.canUndo} canRedo={history.canRedo} />
      {one && <>
        <OneBarTools app="type" first={{ label: 'Add glyphs', title: 'Add glyphs for the characters you type', icon: BAR_ICONS.add, run: () => setAdding(true) }}
          {...(foot && glyph ? {} : { modes: { label: 'Show', now: view, choose: (v: string) => { setView(v as View); setChosen(null); }, items: [{ id: 'letters', label: 'Letters' }, { id: 'spacing', label: 'Spacing' }, { id: 'about', label: 'About' }] } })}
          groups={glyph && !foot ? [tools] : []} tools={glyph && foot ? [{ label: 'Draw', entries: tools.map((t) => ({ label: t.label, icon: t.icon, checked: !!t.pressed, run: t.run! })) }] : []}
          name={menu.filter((m) => m.label !== 'Add glyphs…')} />
        <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: install the font, or export it', icon: BAR_ICONS.share, menu: saves }} /></OneBarEnd>
      </>}
      {!one && <>
      <ToolbarControls label="Add">
        <button type="button" className="strip-btn bar-tool-btn" title="Add glyphs for the characters you type" onClick={() => setAdding(true)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>Glyph</span>
        </button>
        {glyph && <Segmented<Tool> label="Tool" value={tool} onChange={setTool} choices={[{ value: 'select', label: 'Select' }, { value: 'pen', label: 'Pen' }]} />}
        <button type="button" className="strip-btn bar-tool-btn" title="Export a TrueType font (.ttf) beside the typeface; ⋯ has .otf" onClick={() => { void exportFont('ttf'); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v10M6 9l4 4 4-4M4 16h12" /></svg><span>Export</span>
        </button>
        <button type="button" className="strip-btn bar-tool-btn" title="Install the font on this computer, for you, so every app can use it" onClick={() => { void installFont(); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15.5h12M7 4h6l1 8H6z" /><path d="M10 7v3" /></svg><span>Install</span>
        </button>
      </ToolbarControls>
      <ToolbarControls label="Show" place="view">
        <Segmented<View> label="Show" value={view} onChange={(v) => { setView(v); setChosen(null); }} choices={[{ value: 'letters', label: 'Letters' }, { value: 'spacing', label: 'Spacing' }, { value: 'about', label: 'About' }]} />
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius">
        <button type="button" className="strip-btn bar-text-btn" title="Mobius draws glyphs in your style, or kerns pairs" onClick={() => setAsking(true)}>With Mobius…</button>
      </ToolbarControls>}
      <AppMenu label="Type" entries={menu} />
      </>}

      <div className="type-main">
        {view === 'spacing' ? <TypeSpacing face={face} onChange={change} onRest={onAsk && (() => askFor('Add kerning for the common pairs that need it, and leave the pairs already set as they are'))} />
          : view === 'about' ? <TypeAbout face={face} path={path} familyHint={familyOf({ ...face, family: undefined }, path)} onChange={change} />
          : glyph ? (
            <div className="type-letter-page" data-foot={foot || undefined}>
              <div className="type-letter">
                {!foot && <button type="button" className="type-back" title="All letters" onClick={() => setChosen(null)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.500 7 10l5.500 5.500" /></svg>All letters</button>}
                <GlyphEditor key={glyph.name} face={face} glyph={glyph} tool={tool} behind={behind} onChange={(g, typing) => setGlyph(glyph.name, g, typing)} onTool={setTool} onClose={() => setChosen(null)} foot={foot && <FootTools label="Draw" tools={tools} />} />
                <div className="type-foot">
                  <LetterGrid face={face} chosen={glyph.name} onChoose={open} onAdd={addGlyph} size={52} />
                  <WordsLine face={face} family={family} words={words} onWords={setWords} size={44} least={20} />
                </div>
              </div>
              {foot ? <PanelTab id="inspector" name="Inspector" shown beside={glyphWords(glyph)}>{settings(glyph)}</PanelTab> : settings(glyph)}
            </div>
          ) : (
            <div className="type-letters-page">
              <WordsLine face={face} family={family} words={words} onWords={setWords} size={150} least={48} />
              <LetterGrid face={face} chosen={null} onChoose={open} onAdd={addGlyph} size={84} />
              <LettersDone face={face} onRest={onAsk && (() => askFor('Draw the rest of the letters, digits and punctuation in this style'))} />
            </div>
          )}
      </div>
      {note && <p className="type-note" role="status">{note}</p>}
      {accenting && <AccentsDialog face={face} onClose={() => setAccenting(false)} onMake={(chars) => { setAccenting(false); makeAccents(chars); }} onDraw={(chars) => { setAccenting(false); addMarks(chars); }} />}
      <AddDialog open={adding} onOpenChange={setAdding} onAdd={(chars) => { setAdding(false); addGlyph(chars); }} />
      <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => { setAsking(false); onAsk?.(withSteps(words, typePrompt(words, path, face))); }} />
    </section>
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

function GlyphEditor({ face, glyph, tool, behind, onChange, onTool, onClose, foot }: { /** The tools at the foot of the letter, with the Desk on. */ foot?: ReactNode; face: Face; glyph: Glyph; tool: Tool; behind: string | null; onClose: () => void; onChange: (g: Glyph, typing?: string) => void; onTool: (t: Tool) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Glyph | null>(null); // the glyph while a drag is under way
  const [nodes, setNodes] = useState<Node[]>([]);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const drag = useRef<{ kind: 'points' | 'box' | 'pen'; x: number; y: number; base: Glyph; moved: boolean } | null>(null);
  const shown = draft ?? glyph;
  // The view fills the page: the letter in the middle, its neighbors running off either side.
  const [size, setSize] = useState<[number, number]>([800, 500]);
  useEffect(() => {
    const el = svg.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => { if (el.clientWidth && el.clientHeight) setSize([el.clientWidth, el.clientHeight]); });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  /** The width it is centered by, kept while a side is dragged so that the letter goes with the pointer. */
  const [still, setStill] = useState<number | null>(null);
  const top = Math.max(face.ascender, face.capHeight) + face.unitsPerEm * 0.1;
  const bottom = Math.min(face.descender, 0) - face.unitsPerEm * 0.06;
  const across = still ?? glyph.advance;
  const room = foot ? 64 : 0; // The tools' place, kept clear under the letter.
  const u = Math.max((top - bottom) / Math.max(1, size[1] - room), (across + face.unitsPerEm * 0.3) / size[0]); // font units to a pixel
  const width = size[0] * u, height = size[1] * u;
  const left = across / 2 - width / 2, over = (top + bottom) / 2 + height / 2 - (room * u) / 2;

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
    if (tool === 'pen' && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); const going = !!penPath; finishPen(e.key === 'Enter'); if (e.key === 'Escape') { if (going || hasOutline(glyph)) onTool('select'); else onClose(); } return; }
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
    if (e.key === 'Escape') { if (sel.size) setSel(new Set()); else onClose(); }
  };

  const lines: Array<[number, string]> = [[face.ascender, 'Ascender'], [face.capHeight, 'Capitals'], [face.xHeight, 'Small letters'], [0, 'Baseline'], [face.descender, 'Descender']];
  const stroke = (1.5 * u).toFixed(2);
  const r = 5 * u;
  const near = (list: string[]) => list.map((c) => glyphFor(face, c)).find((g) => g && hasOutline(g) && g.name !== glyph.name) ?? null;
  const before = near(['n', 'H', 'O', 'o']), after = near(['o', 'O', 'H', 'n']);
  const compare = behind && behind !== glyph.name ? face.glyphs.find((g) => g.name === behind) : undefined;
  const sides = sideBearings({ ...shown, contours: outlineOf(face, shown) });
  const empty = !hasOutline(shown) && !nodes.length;
  /** A side's space, dragged by its number under the letter. */
  const side = (which: 'left' | 'right') => {
    if (!sides) return null;
    const v = sides[which], x0 = which === 'left' ? 0 : shown.advance - v;
    return (
      <g className="type-side-space" data-side={which}>
        <rect className="type-space" x={Math.min(x0, x0 + v)} y={-face.capHeight} width={Math.abs(v)} height={face.capHeight} />
        <g className="type-pill" data-drag="" transform={`translate(${x0 + v / 2} ${24 * u}) scale(${u})`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            const el = e.currentTarget, x = e.clientX;
            el.setPointerCapture(e.pointerId);
            setStill(glyph.advance);
            const go = (m: PointerEvent) => { const d = Math.round((m.clientX - x) * u); onChange(withSide(glyph, which, v + (which === 'left' ? -d : d), v), `${which}:${glyph.name}`); };
            const end = () => { el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); setStill(null); };
            el.addEventListener('pointermove', go); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
          }}>
          <rect x={-21} y={-13} width={42} height={26} rx={13} /><text textAnchor="middle" y={4.5} fontSize={13}>{String(v).replace('-', '−')}</text>
        </g>
      </g>
    );
  };
  const penPath = nodes.length ? pathOf([contourOfNodes(nodes)]).replace(/Z$/, '') : '';

  return (
    <div className="type-editor" data-tool={tool}>
      {foot}
      <svg ref={svg} className="type-canvas" role="application" aria-label={`Drawing ${glyph.name}`} tabIndex={0}
        viewBox={`${left} ${-over} ${width} ${height}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={toggleSmooth} onKeyDown={keyDown}>
        {lines.map(([y, label]) => (
          <g key={label}>
            <line className="type-metric-line" x1={left} x2={left + width} y1={-y} y2={-y} strokeWidth={u} />
            <text className="type-metric-name" x={left + 16 * u} y={-y - 6 * u} fontSize={11.5 * u}>{label}</text>
          </g>
        ))}
        <g transform="scale(1,-1)">
          {before && <path className="type-near" d={pathOf(outlineOf(face, before))} transform={`translate(${-before.advance} 0)`} />}
          {after && <path className="type-near" d={pathOf(outlineOf(face, after))} transform={`translate(${shown.advance} 0)`} />}
        </g>
        {side('left')}{side('right')}
        {empty && glyph.chars && glyph.chars !== ' ' && <text className="type-stand-in" x={shown.advance / 2} y={0} textAnchor="middle" fontSize={face.capHeight / 0.727}>{[...glyph.chars][0]}</text>}
        <g transform="scale(1,-1)">
          {shown.components?.length ? <path className="type-part" d={pathOf(outlineOf(face, { ...shown, contours: [] }))} /> : null}
          <path className="type-fill" d={pathOf(shown.contours)} strokeWidth={stroke} />
          {compare && <path className="type-behind" d={pathOf(outlineOf(face, compare))} strokeWidth={stroke} />}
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
    </div>
  );
}

/** The glyph with a side's space set to `to` (it was `was`). */
function withSide(glyph: Glyph, which: 'left' | 'right', to: number, was: number): Glyph {
  const g = which === 'left' ? shiftGlyph(glyph, to - was) : glyph;
  return { ...g, advance: Math.max(0, glyph.advance + to - was) };
}

const Num = ({ label, value, onChange, min = -32768, max = 32767 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) => <ValueRow label={label} value={value} min={min} max={max} onChange={(v) => onChange(Math.round(v))} />;

/** Letters worth comparing with: the ones that share most with it, then the first drawn. */
function compareWith(face: Face, glyph: Glyph): Glyph[] {
  const alike = ['HITLEFN', 'OCGQDU', 'VAWXYZMNK', 'nhmru', 'oecdbpqg', 'iljtf', 'vwxyzk', 'BPRDS', '0689', '1457'].filter((s) => glyph.chars && s.includes(glyph.chars)).join('');
  const all = [...new Set([...alike, ...'HOnoTEl'])].map((c) => glyphFor(face, c)).filter((g): g is Glyph => !!g && hasOutline(g) && g.name !== glyph.name);
  return all.slice(0, 5);
}

function GlyphInspector({ face, glyph, behind, onBehind, onChange }: { face: Face; glyph: Glyph; behind: string | null; onBehind: (name: string | null) => void; onChange: (g: Glyph, typing?: string) => void }) {
  const sb = sideBearings({ ...glyph, contours: outlineOf(face, glyph) });
  const [name, setName] = useState(glyph.name);
  useEffect(() => setName(glyph.name), [glyph.name]);
  const nameProblem = name !== glyph.name && (!nameOk(name) ? 'No spaces; letters, digits and . _ - only.' : face.glyphs.some((g) => g.name === name) ? 'Another letter has that name.' : null);
  const points = glyph.contours.reduce((s, c) => s + c.length, 0), shapes = glyph.contours.length;
  const others = compareWith(face, glyph);
  return (
    <aside className="type-inspector" aria-label="Glyph">
      <header className="type-inspector-head"><LetterPicture face={face} glyph={glyph} size={72} /><div><h2 data-own-name>{glyphWords(glyph)}</h2><p className="type-faint">{points ? `${points} points, ${shapes === 1 ? 'one shape' : `${shapes} shapes`}` : glyph.components?.length ? 'Built from parts' : 'Not drawn yet'}</p></div></header>
      <section aria-label="Space">
        <h3>Space</h3>
        {sb && <>
          <Num label="Left" value={sb.left} onChange={(v) => onChange(withSide(glyph, 'left', v, sb.left), `left:${glyph.name}`)} />
          <Num label="Right" value={sb.right} onChange={(v) => onChange(withSide(glyph, 'right', v, sb.right), `right:${glyph.name}`)} />
        </>}
        <Num label="Width" value={glyph.advance} min={0} max={65535} onChange={(v) => onChange({ ...glyph, advance: v }, `width:${glyph.name}`)} />
      </section>
      {others.length > 0 && (
        <section aria-label="Compare with">
          <h3>Compare with</h3>
          <div className="type-compare">{others.map((g) => <button key={g.name} type="button" aria-pressed={behind === g.name} aria-label={`Compare with ${glyphWords(g)}`} onClick={() => onBehind(behind === g.name ? null : g.name)}><LetterPicture face={face} glyph={g} size={40} /></button>)}</div>
        </section>
      )}
      <Parts face={face} glyph={glyph} onChange={onChange} />
      <section aria-label="Name">
        <h3>In the font</h3>
        <TextRow label="Draws" value={glyph.chars ?? ''} maxLength={8} onChange={(v) => { const chars = [...new Set([...v])].join(''); const g = { ...glyph }; if (chars) g.chars = chars; else delete g.chars; onChange(g, `chars:${glyph.name}`); }} />
        <TextRow label="Name" value={name} maxLength={63} aria-invalid={!!nameProblem || undefined} onChange={setName} onBlur={() => { if (name !== glyph.name && !nameProblem) onChange({ ...glyph, name }); else setName(glyph.name); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        {nameProblem && <p className="type-problem-line">{nameProblem}</p>}
      </section>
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
      <h3>Built from</h3>
      {parts.length === 0 && <p className="type-faint">{glyph.contours.length ? 'Drawn by hand' : 'Nothing yet'}</p>}
      {parts.map((c, i) => (
        <div key={i} className="type-part-row">
          <div className="type-part-head"><span className="type-part-name">{c.glyph}</span><button type="button" className="type-x" aria-label={`Remove part ${c.glyph}`} title="Remove" onClick={() => remove(i)}>×</button></div>
          <Num label="Across" value={c.x} onChange={(v) => set(i, { x: v })} />
          <Num label="Up" value={c.y} onChange={(v) => set(i, { y: v })} />
        </div>
      ))}
      <div className="type-parts-do">
        <Menu label="Add a part" entries={others.map((g) => ({ label: g.chars ? `${[...g.chars][0]}  ${glyphWords(g)}` : g.name, run: () => onChange({ ...glyph, components: [...parts, { glyph: g.name, x: 0, y: 0 }] }) }))} trigger={<Button disabled={!others.length}>Add a part</Button>} />
        {parts.length > 0 && <Button kind="quiet" onClick={() => onChange(decompose(face, glyph))}>Make parts into outlines</Button>}
      </div>
    </section>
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

