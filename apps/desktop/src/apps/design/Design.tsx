import { useInEntry } from '../../common/between/handing';
import { createPortal } from 'react-dom';
import { type PointerEvent as ReactPointerEvent, type ReactNode, type CSSProperties, useEffect, useId, useState, useRef } from 'react';
import { type SidebarWords, NotesSidebar, newItemIn } from '../../common/library/NotesSidebar';
import { type NotesState, newestPage } from '../../common/library/useNotes';
import { ToolbarUndoFrom, BAR_ICONS, ToolbarControls, PanelLayout, useToolbarTabs, FootTools, PanelTab, useShowPanelTab, useStepBack, type BarTool, type MenuEntry, type PanelSpec } from '../../ui';
import { DesignBar } from './DesignBar';
import { EmptyState } from '../../common/basics/EmptyState';
import { RowCover, useWall, hasWork, WorkWall } from '../../common/library/WorkWall';
import { addPage, inMode, gradientCss, resolveColor, isMask, componentOf, lineFrom, lineEnds, pageOf, type DesignNode, type DesignDoc, type DesignFrame, masksOf, type Gradient, gradientStops, gradientCircle, gradientLine, withOverride } from './design-format';
import type { Guest } from '../../common/people/guest-pages';
import { WhyThis, ReviewActions } from '../../review/ReviewBar';
import { ContextMenu } from '../../common/basics/ContextMenu';
import { gridBoxes, distances, unturn, HANDLES, rulerStep } from './design-view';
import { pieces } from './design-text';
import { outlined, movePathPoint, segsD, pointSegs, type PathPoint, placedSegs, shapeSegs, type BoolOp, boundsOf } from './design-path';
import { Present } from './design-present';
import { SiteStage } from './DesignSite';
import { DesignHistory } from './design-history';
import { FindReplaceDialog } from '../../common/pages/FindReplace';
import { findText, replaceAllText } from './design-find';
import { CommentPins, freshCommentId } from './design-comments';
import { Icon, ICON, CULL_FROM, effectCss, KIND, findNode, strokeStyle, placedPoints, type Tool } from './canvas/parts';
import './design.css';
import { useDesignState } from './canvas/useDesignState';
import { useDesignFile } from './canvas/useDesignFile';
import { useZoom } from './canvas/useZoom';
import { useDrawing } from './canvas/useDrawing';
import { usePlacing } from './canvas/usePlacing';
import { useEditing } from './canvas/useEditing';
import { canvasPresses } from './canvas/canvasPresses';
import { exportsAndComponents } from './canvas/exportsAndComponents';
import { canvasMenus } from './canvas/canvasMenus';
import { assetsList } from './canvas/assetsList';
import { chosenPrompt } from './canvas/ChosenCard';
import { inspectorPanels } from './canvas/inspectorPanels';
import { layersTree } from './canvas/layersTree';
import type { Later } from './canvas/later';

export const DESIGN_WORDS: SidebarWords = { app: 'Design', group: 'folder', groups: 'Folders', item: 'design', items: 'designs', about: 'Designs are kept as JSON files in your workspace, frames and their layers, so the agent can read and change them too.', defaultGroup: 'Designs' };

export function DesignSidebar(props: { designs: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void; /** Typefaces, in the same folders. */ guests?: readonly Guest[]; icon?: ReactNode; onHost?: () => void }) {
  const { designs, ...rest } = props;
  return <NotesSidebar notes={designs} words={DESIGN_WORDS} picture={(p) => <RowCover kind="designs" app="design" path={p.path} modified={p.modified} way={p.way} />} {...rest} />;
}

/** Below this zoom, on such a page, frames are drawn as a picture each. */
const THUMB_BELOW = 0.3;

/** A text layer's words: with parts set apart, each in a span of its look. */
function TextBody({ node, doc }: { node: DesignNode; doc: DesignDoc }) {
  if (!node.runs?.length) return <>{node.text}</>;
  return <>{pieces(node.text, node.runs).map((p) => <span key={p.from} style={{ ...(p.weight ? { fontWeight: p.weight } : {}), ...(p.italic ? { fontStyle: 'italic' } : {}), ...(p.color ? { color: resolveColor(p.color, doc.styles) } : {}), ...(p.decoration ? { textDecoration: p.decoration === 'strike' ? 'line-through' : 'underline' } : {}) }}>{p.text}</span>)}</>;
}

const TOOL_NAME: Record<Exclude<Tool, 'move' | 'pen' | 'comment'>, string> = { frame: 'a frame', rect: 'a rectangle', ellipse: 'an ellipse', polygon: 'a polygon (Shift keeps it even)', star: 'a star (Shift keeps it even)', line: 'a line (Shift keeps it to 45°)', text: 'a text box' };

const DESIGN_TABS = [{ id: 'home', label: 'Draw', key: 'D' }, { id: 'prototype', label: 'Prototype', key: 'P' }, { id: 'handoff', label: 'Hand off', key: 'H' }] as const;

function DesignTabs() {
  useToolbarTabs(DESIGN_TABS);
  return null;
}

const barText = (label: string, title: string, onClick: () => void, disabled = false, pressed?: boolean) => (
  <button type="button" className="strip-btn bar-text-btn" title={title} disabled={disabled}
    {...(pressed === undefined ? {} : { 'aria-pressed': pressed })} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{label}</button>
);

/**
 * The mask over a layer as a CSS clip in its own box: the mask's outline moved, and turned back, into the layer's box.
 * CSS takes one clip, so the innermost mask; exports clip by every mask a layer is under.
 */
function maskClip(f: Pick<DesignFrame, 'groups' | 'children'>, n: DesignNode, place: (m: DesignNode) => DesignNode = (m) => m): CSSProperties {
  const m = masksOf(f, n)[0];
  if (!m) return {};
  const a = (-(n.rotate ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), cx = n.w / 2, cy = n.h / 2;
  const local = placedSegs(place(m)).map((sg) => {
    const p: number[] = [];
    for (let i = 0; i < sg.p.length; i += 2) {
      const x = sg.p[i]! - n.x - cx, y = sg.p[i + 1]! - n.y - cy;
      p.push(cx + x * cos - y * sin, cy + x * sin + y * cos);
    }
    return { c: sg.c, p };
  });
  return { clipPath: `path('${segsD(local)}')` };
}

/**
 * One design, as Sketch and Figma work: frames on a canvas, layers drawn with a tool (V, F, R, O, T) or added from the
 * toolbar, picked with a click, Shift-click or a box, moved with smart guides, sized from any edge, lined up from the
 * inspector, copied and duplicated, text typed on the canvas, and Mobius's changes dashed to keep or discard.
 */
/** No list of the shell's to show at the left (the app shown on its own). */
const NO_LISTS: readonly PanelSpec[] = [];

type DesignProps = { /** Opens a file of the workspace where it belongs: a web page in the Browser. */ onOpenFile?: (path: string) => void; /** Asks Mobius about the open design, with pictures for it to look at (a screenshot to rebuild as layers). */ onAskMobius?: (label: string, prompt: string, images: string[]) => void; designs: NotesState; review?: { conversation: string } | null; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[]; /** Open as React in Code: a frame's component file, put in the open Code project (or a new one) and opened there; says what went wrong, or null. */ onOpenInCode?: (file: string, text: string, design: string) => Promise<string | null> };

export function DesignEditor(props: DesignProps) {
  const { designs } = props;
  const wall = useWall(designs.page?.path);
  // With nothing open (a first visit, or the open design deleted), the newest design opens.
  const newest = newestPage(designs.notebooks.flatMap((n) => n.pages));
  useEffect(() => {
    if (!designs.page && newest) designs.openIfIdle(newest.path, newest.title);
  }, [designs.page, newest?.path]); // eslint-disable-line react-hooks/exhaustive-deps
  if (designs.page && !wall.open) return <OpenDesign {...props} onAll={wall.show} />;
  // Design opens on a design: the last one (useNotes remembers it), else the newest. Its designs as pictures stand here
  // when All designs is asked for; with none at all, New design is right there, as Notes and Sheets have it.
  return (
    <PanelLayout app="design" panels={props.listPanels ?? NO_LISTS}>
      <section className="design-page empty" data-wall={hasWork(designs) || undefined} aria-label="Design">
        {hasWork(designs)
          ? <WorkWall notes={designs} app="design" item="design" items="designs" onNew={() => newItemIn(designs, null, DESIGN_WORDS.defaultGroup)} onOpen={(f) => { wall.hide(); void designs.open(f.path, f.title); }} cover="designs" />
          : <EmptyState waiting={!designs.loaded} icon={<path d={ICON.frame} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />} title="No designs yet" line="A design is frames and their layers, kept as a file Mobius can read and change too." action={{ label: 'New design', run: () => newItemIn(designs, null, DESIGN_WORDS.defaultGroup) }} />}
      </section>
    </PanelLayout>
  );
}

function OpenDesign({ designs, review, listPanels = [], onOpenFile, onOpenInCode, onAskMobius, onAll }: DesignProps & { /** Every design there is, on the wall. */ onAll: () => void }) {
  const later = {} as Later;
  const before1 = { designs, review, listPanels, onOpenFile, onOpenInCode, onAskMobius, onAll };
  const w1 = { ...before1, ...useDesignState(before1, later) };
  const w2 = { ...w1, ...useDesignFile(w1) };
  const w3 = { ...w2, ...useZoom(w2) };
  const w4 = { ...w3, ...useDrawing(w3, later) };
  const w5 = { ...w4, ...usePlacing(w4) };
  const w6 = { ...w5, ...useEditing(w5, later) };
  const showPanel = useShowPanelTab();
  // The page as a website is a place inside the design: the way back is at the top left.
  useStepBack('design', w6.foot && w6.siteOn ? { label: 'Design', run: () => w6.setPart('draw') } : null);
  const {
    doc, parsed,
  } = w6;
 // eslint-disable-line react-hooks/exhaustive-deps

  if (!designs.page) return null;
  if (!doc) {
    return (
      <section className="design-page empty" aria-label="Design">
        <p className="note-empty">This design could not be read ({parsed && 'error' in parsed ? parsed.error : 'unknown'}). Fix the file, or put back what Mobius changed.</p>
      </section>
    );
  }
  const before7 = { ...w6, doc };
  const w7 = { ...before7, ...canvasPresses(before7) };
  const w8 = { ...w7, ...exportsAndComponents(w7) };
  const w9 = { ...w8, ...canvasMenus(w8) };
  const w10 = { ...w9, ...assetsList(w9) };
  const w11 = { ...w10, ...inspectorPanels(w10) };
  const w = { ...w11, ...layersTree(w11) };
  Object.assign(later, w);
  const {
    selected, one, zoomTo, zoom, fit, history, newLook, part, setPart, pickedGroup, rulers, setRulers, showGrids,
    setShowGrids, tool, setTool, add, pickFile, ungroupPicked, groupPicked, picked, maskPicked, createComponent,
    present, presentStart, asReact, arrange, siteWidth, setSiteWidth, trySite, site, setVersionsOpen, versionsOpen,
    change, setPageId, reactFile, setFindOpen, frameParcel, exportPng, exportAs, shownFrames, pages, page, aside, at, importReact,
    placePictures, layersPanel, assets, panels, siteOn, setNotice, notice, view, space, drag, onCanvasDown, pen,
    setPen, toWorld, measureAt, setMeasureTo, openMenu, frameAt, setPan, pan, setZoom, commentDraft, live, viewSize,
    isPicked, editing, changed, takes, keepTake, dropTake, startMove, setRenaming, thumbOf, nodeStyle, setEditing,
    setSelected, setPointsOf, pictures, editingNode, setDrag, measureTo, handleBox, pointsOf, pickBox, showResolved,
    commentOpen, setCommentOpen, setCommentDraft, showReview, keep, discard, findOpen, shownPage, showBox, presenting,
    setPresenting, menu, menuItems, setMenu, foot, inspector, beside,
  } = w;
  // The frames picked (not layers in them): what Hand off exports.
  const pickedFrames = selected.filter((id) => doc.frames.some((f) => f.id === id));
  const oneFrame = one !== null && pickedFrames.includes(one);
  const noFrames = doc.frames.length === 0;
  /** The frame that is handed off or exported: the picked one, and with the Desk on also the one a picked layer is in. */
  const outOf = oneFrame ? one : foot ? at?.frame.id ?? null : null;
  const hands: BarTool[] = [
    { label: 'Move', title: 'Move (V)', icon: <Icon d={ICON.move} />, pressed: tool === 'move', run: () => setTool('move') },
    { label: 'Frame', title: 'Frame (F): click to add one, or press F and drag on the canvas', icon: <Icon d={ICON.frame} />, pressed: tool === 'frame', run: () => add('frame') },
    { label: 'Pen', title: 'Pen (P): click to add points, drag for curves', icon: <Icon d={ICON.pen} />, pressed: tool === 'pen', disabled: noFrames, run: () => setTool('pen') },
    { label: 'Text', title: 'Text (T): click to add one, or press T and drag', icon: <Icon d={ICON.text} />, pressed: tool === 'text', disabled: noFrames, run: () => add('text') },
    { label: 'Image', title: 'Image (Ctrl+Shift+K): pick a picture, or paste or drop one on a frame', icon: <Icon d={ICON.image} />, disabled: noFrames, run: () => pickFile.current?.click() },
    { label: 'Comment', title: 'Comment (C): click where it should go', icon: <Icon d={ICON.comment} />, pressed: tool === 'comment', run: () => setTool(tool === 'comment' ? 'move' : 'comment') },
  ];
  const shapes: (MenuEntry & { label: string })[] = ([['rect', 'Rectangle', 'R'], ['ellipse', 'Ellipse', 'O'], ['polygon', 'Polygon'], ['star', 'Star'], ['line', 'Line', 'L']] as const).map(([id, label, keys]) => ({ label, icon: <Icon d={ICON[id]} />, disabled: noFrames, checked: tool === id, ...(keys ? { keys } : {}), run: () => (id === 'polygon' || id === 'star' ? setTool(id) : add(id)) }));
  const hand = (label: string): BarTool => hands.find((t) => t.label === label)!;
  const shape = (label: string): BarTool => { const e = shapes.find((x) => x.label === label)!; return { label, title: `${label} (${e.keys}): click to add one, or press ${e.keys} and drag`, icon: e.icon, pressed: !!e.checked, disabled: noFrames, run: e.run }; };
  const newPage: MenuEntry = { label: 'Page', icon: BAR_ICONS.snippet, run: () => { let made = ''; change((d) => { made = addPage(d); }); setPageId(made); } };
  const picture: MenuEntry = { label: 'Picture…', keys: 'Ctrl+Shift+K', icon: <Icon d={ICON.image} />, disabled: noFrames, run: () => pickFile.current?.click() };
  const component: MenuEntry = { label: 'React component…', separated: true, run: () => reactFile.current?.click() };
  const viewRows: MenuEntry[] = [{ label: rulers ? 'Hide rulers' : 'Show rulers', keys: 'Shift+R', run: () => setRulers((r) => !r) }, { label: showGrids ? 'Hide layout grids' : 'Show layout grids', keys: 'Ctrl+Shift+4', run: () => setShowGrids((g) => !g) },
    ...(foot ? [{ label: 'Zoom in', keys: 'Ctrl+=', run: () => zoomTo(zoom * 1.25) }, { label: 'Zoom out', keys: 'Ctrl+−', run: () => zoomTo(zoom * 0.8) }] : []),
    { label: 'Zoom to fit', keys: 'Shift+1', run: fit }, { label: 'Actual size', keys: 'Shift+0', ...(foot ? { detail: `Now ${Math.round(zoom * 100)}%` } : {}), run: () => zoomTo(1) }];
  const act = { group: { run: pickedGroup(doc) ? ungroupPicked : groupPicked, off: !pickedGroup(doc) && picked.length === 0 }, mask: { run: maskPicked, off: picked.length < 2 && !pickedGroup(doc) },
    component: { run: createComponent, off: !picked.some((x) => x.node.type !== 'instance') }, present: { run: present, off: !presentStart() },
    react: { run: () => { if (outOf) void asReact(outOf, 'copy'); }, off: !outOf }, code: { run: () => { if (outOf) void asReact(outOf, 'code'); }, off: !outOf || !onOpenInCode } };
  const own: MenuEntry[] = [{ label: 'All designs', run: onAll }, { label: 'Find and replace…', keys: 'Ctrl+F', disabled: noFrames, run: () => setFindOpen(true) }, ...(window.mobius.designs?.versions ? [{ label: 'Version history', run: () => setVersionsOpen(true) }] : [])];
  const share: MenuEntry[] = [useInEntry(() => (outOf ? frameParcel(outOf) : null), { detail: 'The picked frame, as a picture', disabled: !outOf }), { label: 'Export frame as PNG', disabled: !outOf, run: () => { if (outOf) void exportPng(outOf, 'png'); } }, { label: 'Export frame as SVG', disabled: !outOf, run: () => { if (outOf) void exportAs('svg', [outOf]); } },
    { label: pickedFrames.length ? 'Export picked frames as PDF' : 'Export page as PDF', disabled: shownFrames.length === 0, run: () => void exportAs('pdf', pickedFrames.length ? pickedFrames : shownFrames.map((f) => f.id), pages.find((x) => x.id === page)?.name) },
    { label: 'Copy frame as React', separated: true, disabled: !outOf, run: () => { if (outOf) void asReact(outOf, 'copy'); } }];
  const said = doc.comments?.filter((c) => !c.done).length ?? 0;
  const zoomTools = <>
    <button type="button" className="strip-btn design-tool" aria-label="Zoom out" title="Zoom out (Ctrl+−)" onClick={() => zoomTo(zoom * 0.8)}><Icon d="M5 10h10" /></button>
    <button type="button" className="design-zoom" aria-label="Zoom" title="Actual size (Shift+0)" onClick={() => zoomTo(1)}>{Math.round(zoom * 100)}%</button>
    <button type="button" className="strip-btn design-tool" aria-label="Zoom in" title="Zoom in (Ctrl+=)" onClick={() => zoomTo(zoom * 1.25)}><Icon d="M5 10h10M10 5v10" /></button>
    <button type="button" className="strip-btn design-tool" aria-label="Fit" title="Fit everything (Shift+1)" onClick={fit}><Icon d={ICON.fit} /></button>
  </>;
  return (
    <section className="design-page" aria-label="Design">
      <ToolbarUndoFrom canUndo={history.canUndo} canRedo={history.canRedo} />
      {newLook ? <DesignBar part={part} onPart={setPart} grouped={!!pickedGroup(doc)} view={viewRows} draw={hands} shapes={shapes} act={act} site={{ width: siteWidth, onWidth: setSiteWidth, open: { run: () => void trySite(), off: !site.site?.pages.length || site.busy } }}
        arrange={[{ label: 'Bring to front', keys: 'Ctrl+Alt+]', disabled: picked.length === 0, run: () => arrange('front') }, { label: 'Send to back', keys: 'Ctrl+Alt+[', disabled: picked.length === 0, run: () => arrange('back') }]}
        versions={window.mobius.designs?.versions ? { run: () => setVersionsOpen((o) => !o), on: versionsOpen } : null}
        add={[{ label: 'Frame', keys: 'F', icon: <Icon d={ICON.frame} />, run: () => add('frame') }, newPage, picture, component]}
        name={foot ? [...pages.map((x) => ({ label: x.name, checked: x.id === page && !siteOn, run: () => { setPart('draw'); setPageId(x.id); } })), { ...newPage, label: 'New page' }, { label: 'Colors', separated: true, run: () => { setSelected([]); setPart('draw'); showPanel('inspector'); } },
          { label: 'Copy as React', disabled: act.react.off, run: act.react.run }, { label: 'Open in Code', disabled: act.code.off, run: act.code.run }, { label: 'Make it a website', checked: siteOn, run: () => setPart(siteOn ? 'draw' : 'site') },
          ...own.map((e, i) => ({ ...e, ...(i === 0 ? { label: 'Designs as pictures' } : {}), separated: i === 0 })), ...viewRows.filter((e) => !/^Zoom (in|out)/.test(e.label)).map((e, i) => ({ ...e, separated: i === 0 }))] : own}
        share={share} desk={foot ? { comments: said > 0 ? { label: 'Comments', title: `Comments: ${said}`, icon: BAR_ICONS.comment, count: said, run: () => { setSelected([]); showPanel('inspector'); } } : undefined } : undefined} /> : <>
      <DesignTabs />
      {/* Draw: the tools, how the picked layers sit, and the zoom. */}
      <ToolbarControls label="Designs">
        {barText('Designs', 'Show your designs, to open another one', aside.show)}
        <button type="button" className="strip-btn design-tool" aria-label="Find and replace" title="Find and replace text in every layer of this design" disabled={doc.frames.length === 0} onClick={() => setFindOpen(true)}><Icon d={ICON.find} /></button>
      </ToolbarControls>
      <ToolbarControls label="Tools">
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'move'} aria-label="Move" title="Move (V)" onClick={() => setTool('move')}><Icon d={ICON.move} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'frame'} aria-label="Frame" title="Frame (F): click to add one, or press F and drag on the canvas" onClick={() => add('frame')}><Icon d={ICON.frame} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'rect'} aria-label="Rectangle" title="Rectangle (R): click to add one, or press R and drag" disabled={doc.frames.length === 0} onClick={() => add('rect')}><Icon d={ICON.rect} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'ellipse'} aria-label="Ellipse" title="Ellipse (O): click to add one, or press O and drag" disabled={doc.frames.length === 0} onClick={() => add('ellipse')}><Icon d={ICON.ellipse} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'polygon'} aria-label="Polygon" title="Polygon: click or drag on a frame (Shift keeps it even); set its sides on the right" disabled={doc.frames.length === 0} onClick={() => setTool('polygon')}><Icon d={ICON.polygon} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'star'} aria-label="Star" title="Star: click or drag on a frame (Shift keeps it even); set its points on the right" disabled={doc.frames.length === 0} onClick={() => setTool('star')}><Icon d={ICON.star} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'line'} aria-label="Line" title="Line (L): click to add one, or press L and drag; Shift keeps it to 45°" disabled={doc.frames.length === 0} onClick={() => add('line')}><Icon d={ICON.line} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'pen'} aria-label="Pen" title="Pen (P): click to add points, drag for curves" disabled={doc.frames.length === 0} onClick={() => setTool('pen')}><Icon d={ICON.pen} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'text'} aria-label="Text" title="Text (T): click to add one, or press T and drag" disabled={doc.frames.length === 0} onClick={() => add('text')}><Icon d={ICON.text} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'comment'} aria-label="Comment" title="Comment (C): click where it should go" onClick={() => setTool(tool === 'comment' ? 'move' : 'comment')}><Icon d={ICON.comment} /></button>
        <button type="button" className="strip-btn design-tool" aria-label="Image" title="Image (Ctrl+Shift+K): pick a picture, or paste or drop one on a frame" disabled={doc.frames.length === 0} onClick={() => pickFile.current?.click()}><Icon d={ICON.image} /></button>
      </ToolbarControls>
      <ToolbarControls label="Arrange">
        {pickedGroup(doc)
          ? barText('Ungroup', 'Ungroup (Ctrl+Shift+G)', ungroupPicked)
          : barText('Group', 'Group the picked layers (Ctrl+G)', groupPicked, picked.length === 0)}
        {barText('Use as mask', 'The back layer clips the others (Ctrl+Alt+M)', maskPicked, picked.length < 2 && !pickedGroup(doc))}
        {barText('Bring to front', 'Bring to front (Ctrl+Alt+])', () => arrange('front'), picked.length === 0)}
        {barText('Send to back', 'Send to back (Ctrl+Alt+[)', () => arrange('back'), picked.length === 0)}
        {barText('Make component', 'The picked layers become a component (Ctrl+Alt+K)', createComponent, !picked.some((x) => x.node.type !== 'instance'))}
      </ToolbarControls>
      <ToolbarControls label="Zoom">
        {zoomTools}
      </ToolbarControls>
      {/* Prototype: play the design; a layer's link and transition are set in its panel. */}
      <ToolbarControls label="Play" tab="prototype">
        {barText('Present', 'Present (Ctrl+Alt+Enter): play the design, its links clickable', present, !presentStart())}
      </ToolbarControls>
      <ToolbarControls label="Links" tab="prototype">
        <span className="design-tab-note">{one && at?.node && at.node.type !== 'line' ? 'Set where this layer goes on click under Prototype, in the panel on the right.' : 'Pick a layer, then set where it goes on click in the panel on the right.'}</span>
      </ToolbarControls>
      {/* Hand off: export, code, and the design's versions. */}
      <ToolbarControls label="Export" tab="handoff">
        {barText('PNG', 'Export the picked frame as PNG', () => { if (one) void exportPng(one, 'png'); }, !oneFrame)}
        {barText('SVG', 'Export the picked frame as SVG', () => { if (one) void exportAs('svg', [one]); }, !oneFrame)}
        {barText('PDF', 'Export the picked frames, or the page, as PDF (a page each)', () => void exportAs('pdf', pickedFrames.length ? pickedFrames : shownFrames.map((f) => f.id), pages.find((x) => x.id === page)?.name), shownFrames.length === 0)}
      </ToolbarControls>
      <ToolbarControls label="Code" tab="handoff">
        {barText('Copy as React', 'Copy the picked frame as a React component', () => { if (one) void asReact(one, 'copy'); }, !oneFrame)}
        {barText('Open in Code', 'Open the picked frame as React in Code', () => { if (one) void asReact(one, 'code'); }, !oneFrame || !onOpenInCode)}
      </ToolbarControls>
      {window.mobius.designs?.versions && (
        <ToolbarControls label="Versions" tab="handoff">
          {barText('Version history', 'Version history: name this version, look back at earlier ones and restore one', () => setVersionsOpen((o) => !o), false, versionsOpen)}
        </ToolbarControls>
      )}
      </>}
      <input ref={reactFile} type="file" accept=".tsx,.jsx,.js,.ts" hidden aria-hidden="true" tabIndex={-1} data-testid="react-file" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void file.text().then((t) => importReact(t, file.name.replace(/\.[jt]sx?$/i, ''))); }} />
      <input ref={pickFile} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" multiple hidden aria-hidden="true" tabIndex={-1} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void placePictures(files); }} />
      <PanelLayout app="design" mode="edit" panels={[...aside.panels, layersPanel, assets, ...panels]}>
      <div className="design-body" data-foot={foot || undefined}>
        {siteOn && <SiteStage state={site} width={siteWidth} onWidth={setSiteWidth} say={setNotice} />}
        {siteOn && notice && <span className="design-tool-hint" role="status" data-bad>{notice}</span>}
        {newLook && !foot && !siteOn && <div className="design-zoom-over" role="group" aria-label="Zoom">{zoomTools}</div>}
        <div
          className="design-view"
          hidden={siteOn}
          ref={view}
          role="application"
          aria-label="Canvas"
          tabIndex={0}
          data-tool={tool}
          data-panning={space || drag?.kind === 'pan' || undefined}
          onPointerDown={onCanvasDown} onPointerMove={(e) => { if (pen && !drag) setPen({ ...pen, hover: toWorld(e.clientX, e.clientY) }); measureAt(e); }} onPointerLeave={() => setMeasureTo(null)}
          onContextMenu={(e) => { const p = toWorld(e.clientX, e.clientY); openMenu(e, frameAt(doc, p.x, p.y)?.id ?? null); }}
          onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
          onDrop={(e) => { const files = [...e.dataTransfer.files]; if (files.length === 0) return; e.preventDefault(); void placePictures(files, toWorld(e.clientX, e.clientY)); }}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              const rect = e.currentTarget.getBoundingClientRect();
              const z = Math.max(0.05, Math.min(8, zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
              const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
              setPan({ x: cx - ((cx - pan.x) * z) / zoom, y: cy - ((cy - pan.y) * z) / zoom });
              setZoom(Math.round(z * 100) / 100);
            } else setPan((p) => ({ x: p.x - (e.shiftKey ? e.deltaY : e.deltaX), y: p.y - (e.shiftKey ? 0 : e.deltaY) }));
          }}
        >
          {notice && tool === 'move' && <span className="design-tool-hint" role="status" data-bad>{notice}</span>}
          {tool === 'pen' && <span className="design-tool-hint" role="status">{pen ? 'Click to add points, drag for a curve · click the first point to close · Enter to finish' : 'Click on a frame to start a path, drag for a curve'}</span>}
          {tool === 'comment' && !commentDraft && <span className="design-tool-hint" role="status">Click where the comment should go · Esc to stop</span>}
          {tool !== 'move' && tool !== 'pen' && tool !== 'comment' && <span className="design-tool-hint" role="status">Drag on {tool === 'frame' ? 'the canvas' : 'a frame'} to draw {TOOL_NAME[tool]} · Esc to stop</span>}
          <div className="design-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, ['--z' as string]: zoom }}>
            {shownFrames.map((f) => {
              const p = live(f);
              // Far outside the view (half a view's margin all round), a frame is drawn without its layers, unless something in it is being worked on.
              const away = viewSize.w > 0 && shownFrames.length > CULL_FROM && !isPicked(f.id) && at?.frame.id !== f.id && !(editing && f.children.some((c) => c.id === editing)) && !changed.has(f.id)
                && (p.x + p.w < (-pan.x - viewSize.w / 2) / zoom || p.y + p.h < (-pan.y - viewSize.h / 2) / zoom || p.x > (-pan.x + viewSize.w * 1.5) / zoom || p.y > (-pan.y + viewSize.h * 1.5) / zoom);
              // Seen from far out on a big page, a frame is one picture of itself until something in it is picked or it is zoomed into.
              const far = !away && zoom < THUMB_BELOW && shownFrames.length > CULL_FROM && !isPicked(f.id) && at?.frame.id !== f.id && !(editing && f.children.some((c) => c.id === editing)) && !changed.has(f.id);
              // Its colour styles as its mode shows them.
              const fd = inMode(doc, f.mode);
              const inThis = one !== null && at?.frame.id === f.id;
              return (
                <div key={f.id} className="design-frame" data-selected={isPicked(f.id) || undefined} data-proposed={changed.has(f.id) || undefined} aria-label={`Frame ${f.name}`} style={{ left: p.x, top: p.y, width: p.w, height: p.h, background: f.gradient ? gradientCss(f.gradient, fd.styles) : resolveColor(f.fill, fd.styles), borderRadius: f.radius, ...effectCss(f, fd) }}>
                  {takes.length > 1 && takes.includes(f.id) && (
                    <div className="design-take" role="group" aria-label={`Take ${f.name}`} style={{ top: `calc(100% + ${8 / zoom}px)`, transform: `scale(${1 / zoom})` }} onPointerDown={(e) => e.stopPropagation()}>
                      <button type="button" className="review-btn" data-kind="keep" onClick={() => keepTake(f.id)}>Keep this one</button>
                      <button type="button" className="review-btn" onClick={() => dropTake(f.id)}>Discard</button>
                    </div>
                  )}
                  <span className="design-frame-name" style={{ fontSize: 12 / zoom, top: -18 / zoom, maxWidth: p.w, ...(p.w * zoom < 24 ? { visibility: 'hidden' as const } : {}) }} onPointerDown={(e) => startMove(e, f.id, null)} onDoubleClick={() => setRenaming(f.id)} onContextMenu={(e) => openMenu(e, f.id)}>{f.name}</span>
                  <div className="design-clip" style={{ borderRadius: f.radius }} data-away={away || undefined}>
                    {far && !away && <img className="design-thumb" src={thumbOf(f)} alt="" draggable={false} />}
                    {(away || far ? [] : f.children).filter((n) => !n.hidden).map((n) => {
                      const bool = n.group ? f.groups?.find((g) => g.id === n.group && g.op) : undefined;
                      const inBool = !!bool && outlined(n.type);
                      return [
                      inBool && f.children.find((c) => c.group === bool.id && !c.hidden && outlined(c.type)) === n && <BoolShape key={`bool-${bool.id}`} frame={{ ...f, children: f.children.map((c) => ({ ...c, ...live(c) })) }} group={bool.id} op={bool.op!} doc={fd} clip={maskClip(f, { ...n, x: 0, y: 0, w: f.w, h: f.h, rotate: 0 }, (m) => ({ ...m, ...live(m) }))} />,
                      <div key={n.id} className="design-node" data-type={n.type} data-in-bool={inBool || undefined} data-mask={isMask(f, n) || undefined} data-locked={n.locked || undefined} data-selected={isPicked(n.id) || undefined} data-proposed={changed.has(n.id) || undefined} data-editing={editing === n.id || undefined} aria-label={`${KIND[n.type]} ${n.name}`} style={{ ...(inBool || isMask(f, n) ? { ...nodeStyle(n, fd), background: undefined, backgroundImage: undefined, boxShadow: undefined, filter: undefined, outline: undefined } : nodeStyle(n, fd)), ...maskClip(f, { ...n, ...live(n) }, (m) => ({ ...m, ...live(m) })) }} onPointerDown={(e) => startMove(e, n.id, f.id)} onContextMenu={(e) => openMenu(e, n.id)} onDoubleClick={() => { if (n.type === 'text' && editing !== n.id) setEditing(n.id); if (n.type === 'path') { setSelected([n.id]); setPointsOf(n.id); } }}>
                        {n.type === 'text' && editing !== n.id ? <TextBody node={n} doc={fd} /> : null}
                        {n.type === 'instance' && <CopyView copy={n} main={componentOf(doc, n)} styleOf={(x) => nodeStyle(x, fd)} doc={fd} pictures={pictures} />}
                        {(n.type === 'image' || n.type === 'line') && <NodeArt node={{ ...n, ...live(n) }} doc={fd} pictures={pictures} hit={12 / zoom} />}
                        {n.type === 'path' && !inBool && !isMask(f, n) && <PathArt node={{ ...n, ...live(n) }} doc={fd} />}
                      </div>,
                      ];
                    })}
                    {editingNode?.node && editingNode.frame.id === f.id && (
                      <TextOnCanvas key={editingNode.node.id} node={editingNode.node} style={nodeStyle(editingNode.node)} onDone={(text) => { const id = editing; setEditing(null); if (text !== null && id) change((d) => { const n = findNode(d, id)?.node; if (n) n.text = text; }); }} />
                    )}
                  </div>
                  {f.strokeWidth > 0 && f.stroke !== 'transparent' && <div className="design-frame-stroke" aria-hidden="true" style={{ borderRadius: f.radius, ...strokeStyle(f, fd) }} />}
                  {showGrids && f.grids?.length ? (
                    <div className="design-grids" aria-hidden="true" style={{ borderRadius: f.radius }}>
                      {f.grids.map((g, gi) => g.type === 'grid'
                        ? <div key={gi} className="design-grid-squares" style={{ backgroundSize: `${g.size}px ${g.size}px` }} />
                        : gridBoxes(g, f.w, f.h).map((b, bi) => <div key={`${gi}-${bi}`} className="design-grid-band" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />))}
                    </div>
                  ) : null}
                  {f.guides?.map((g, gi) => (drag?.kind === 'guide' && drag.frame === f.id && drag.index === gi ? null : (
                    <span key={gi} className="design-ruler-guide" data-axis={g.axis} role="separator" aria-orientation={g.axis === 'x' ? 'vertical' : 'horizontal'} aria-label={`Guide at ${g.at}`} style={g.axis === 'x' ? { left: g.at } : { top: g.at }}
                      onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); const p = toWorld(e.clientX, e.clientY); setDrag({ kind: 'guide', axis: g.axis, frame: f.id, index: gi, x: Math.round(p.x), y: Math.round(p.y) }); }} />
                  )))}
                  {measureTo?.frame === f.id && inThis && at?.node && distances(at.node, measureTo.box).map((m, mi) => (
                    <span key={mi} className="design-measure" data-axis={m.axis} style={m.axis === 'x' ? { left: m.from, top: m.at, width: m.to - m.from } : { top: m.from, left: m.at, height: m.to - m.from }}>
                      <span className="design-measure-label" style={{ fontSize: 11 / zoom }}>{Math.round(m.to - m.from)}</span>
                    </span>
                  ))}
                  {drag?.kind === 'move' && drag.frame === f.id && drag.guides.map((g, i) => <span key={i} className="design-guide" data-axis={g.axis} style={g.axis === 'x' ? { left: g.at, top: g.from, height: g.to - g.from } : { top: g.at, left: g.from, width: g.to - g.from }} />)}
                  {selected.filter((id) => f.children.some((c) => c.id === id)).length > 1 && f.children.filter((c) => isPicked(c.id)).map((c) => <div key={c.id} className="design-handles" data-many style={handleBox(c, true)} />)}
                  {pointsOf && inThis && at?.node?.id === pointsOf && at.node.type === 'path' && (() => {
                    const n = at.node;
                    const pts = drag?.kind === 'point' && drag.id === n.id ? movePathPoint(placedPoints(n), drag.i, drag.part, ...unturn(n.rotate, drag.dx, drag.dy)) : placedPoints(n);
                    const grab = (e: ReactPointerEvent, i: number, part: 0 | 1 | 2) => { if (e.button !== 0) return; e.stopPropagation(); setDrag({ kind: 'point', id: n.id, i, part, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0 }); };
                    return (
                      <svg className="design-line design-points" role="group" aria-label="Path points" width={1} height={1} onPointerDown={(e) => e.stopPropagation()}>
                        <g transform={n.rotate ? `rotate(${n.rotate} ${n.x + n.w / 2} ${n.y + n.h / 2})` : undefined}>
                        <path d={segsD(pointSegs(pts, !!n.closed))} strokeWidth={1 / zoom} />
                        {pts.map((q, i) => (
                          <g key={i}>
                            {q.length === 6 && <>
                              <line x1={q[2]} y1={q[3]} x2={q[4]} y2={q[5]} strokeWidth={1 / zoom} />
                              <circle data-handle aria-label={`Point ${i + 1} in handle`} cx={q[2]} cy={q[3]} r={3 / zoom} strokeWidth={1 / zoom} onPointerDown={(e) => grab(e, i, 1)} />
                              <circle data-handle aria-label={`Point ${i + 1} out handle`} cx={q[4]} cy={q[5]} r={3 / zoom} strokeWidth={1 / zoom} onPointerDown={(e) => grab(e, i, 2)} />
                            </>}
                            <rect aria-label={`Point ${i + 1}`} x={q[0] - 4 / zoom} y={q[1] - 4 / zoom} width={8 / zoom} height={8 / zoom} strokeWidth={1 / zoom} onPointerDown={(e) => grab(e, i, 0)} />
                          </g>
                        ))}
                        </g>
                      </svg>
                    );
                  })()}
                  {((inThis && at?.node) || one === f.id) && (() => {
                    const t = at!.node ?? at!.frame;
                    const q = live(t);
                    return (
                      <div className="design-handles" style={handleBox(t, at!.node !== null)}>
                        {pointsOf !== t.id && HANDLES.filter((h) => handleShown(h, q.w * zoom, q.h * zoom)).map((h) => <span key={h} className="design-handle" data-handle={h} onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); setDrag({ kind: 'resize', id: t.id, handle: h, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, keep: e.shiftKey }); }} aria-hidden="true" />)}
                        {(foot || drag?.kind === 'move' || drag?.kind === 'resize') && <span className="design-size">{drag?.kind === 'move' ? `${q.x}, ${q.y}` : `${q.w} × ${q.h}`}</span>}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
            {drag?.kind === 'guide' && <span className="design-ruler-guide" data-axis={drag.axis} data-draft style={drag.axis === 'x' ? { left: drag.x, top: -100000, height: 200000 } : { top: drag.y, left: -100000, width: 200000 }} />}
            {drag?.kind === 'move' && drag.frame === null && drag.guides.map((g, i) => <span key={i} className="design-guide" data-axis={g.axis} style={g.axis === 'x' ? { left: g.at, top: g.from, height: g.to - g.from } : { top: g.at, left: g.from, width: g.to - g.from }} />)}
            {pickBox && !(drag?.kind === 'draw' && drag.tool === 'line') && <div className="design-pick" data-draw={drag?.kind === 'draw' ? drag.tool : undefined} style={{ left: pickBox.x, top: pickBox.y, width: pickBox.w, height: pickBox.h }} />}
            {at?.node?.link && at.node.link !== 'back' && (() => {
              const to = shownFrames.find((f) => f.id === at.node!.link);
              if (!to) return null;
              const n = at.node, x0 = at.frame.x + n.x + n.w, y0 = at.frame.y + n.y + n.h / 2, x1 = to.x, y1 = to.y + Math.min(to.h / 2, 120);
              const bend = Math.max(40, Math.abs(x1 - x0) / 2);
              return (
                <svg className="design-line design-link" aria-hidden="true" width={1} height={1}>
                  <path d={`M${x0} ${y0}C${x0 + bend} ${y0} ${x1 - bend} ${y1} ${x1} ${y1}`} strokeWidth={1.5 / zoom} />
                  <circle cx={x0} cy={y0} r={3 / zoom} />
                  <path className="design-link-head" d={`M${x1} ${y1}l${-8 / zoom} ${-4 / zoom}v${8 / zoom}z`} />
                </svg>
              );
            })()}
            {pen && (() => {
              const pts: PathPoint[] = pen.hover && !drag ? [...pen.points, [pen.hover.x, pen.hover.y]] : pen.points;
              return (
                <svg className="design-line design-pen" aria-hidden="true" width={1} height={1}>
                  <path d={segsD(pointSegs(pts, false))} strokeWidth={1.5 / zoom} />
                  {pen.points.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={(i === 0 && pen.points.length > 2 ? 5 : 3.5) / zoom} strokeWidth={1.5 / zoom} />)}
                </svg>
              );
            })()}
            {drag?.kind === 'draw' && drag.tool === 'line' && (() => { const l = lineFrom(drag.x0, drag.y0, drag.x1, drag.y1, drag.snap); const e = lineEnds(l); return <svg className="design-line design-line-draft" aria-hidden="true" style={{ left: l.x, top: l.y }} width={Math.max(1, l.w)} height={Math.max(1, l.h)}><line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} strokeWidth={2} /></svg>; })()}
          </div>
          <CommentPins doc={doc} pan={pan} zoom={zoom} resolved={showResolved} open={commentOpen} draft={commentDraft} onOpen={setCommentOpen}
            onPost={(text) => { const d0 = commentDraft; if (!d0) return; change((d) => { const id = freshCommentId(d); (d.comments ??= []).push({ id, ...d0, text, at: new Date().toISOString() }); }); setCommentDraft(null); setTool('move'); }}
            onCancelDraft={() => setCommentDraft(null)}
            onEdit={(id, text) => change((d) => { const c = d.comments?.find((x) => x.id === id); if (c) c.text = text; })}
            onResolve={(id, done) => { change((d) => { const c = d.comments?.find((x) => x.id === id); if (c) { if (done) c.done = true; else delete c.done; } }); if (done && !showResolved) setCommentOpen(null); }}
            onDelete={(id) => { change((d) => { d.comments = (d.comments ?? []).filter((x) => x.id !== id); if (!d.comments.length) delete d.comments; }); setCommentOpen(null); }} />
          {rulers && <Rulers pan={pan} zoom={zoom} onGuide={(axis, e) => { e.stopPropagation(); const p = toWorld(e.clientX, e.clientY); setDrag({ kind: 'guide', axis, frame: null, index: null, x: Math.round(p.x), y: Math.round(p.y) }); }} />}
          {showReview && (
            <div className="design-review" role="group" aria-label="Mobius's change" onPointerDown={(e) => e.stopPropagation()}>
              <span className="review-dot" aria-hidden="true" />
              <span>{changed.size === 1 ? 'Mobius changed one layer here, dashed.' : `Mobius changed ${changed.size} layers here, dashed.`}{review && <WhyThis conversation={review.conversation} />}</span>
              <ReviewActions onKeep={keep} onDiscard={discard} />
            </div>
          )}
        </div>
        {foot && !siteOn && <FootTools label="Draw" tools={[hand('Move'), hand('Frame'), shape('Rectangle'), shape('Ellipse'), hand('Pen'), hand('Text'),
          { label: 'More', title: 'More to add: a picture, a comment, other shapes', icon: BAR_ICONS.add, menu: [picture, { label: 'Comment', keys: 'C', icon: <Icon d={ICON.comment} />, checked: tool === 'comment', run: hand('Comment').run! },
            ...shapes.filter((e) => ['Polygon', 'Star', 'Line'].includes(e.label)).map((e, i) => ({ ...e, separated: i === 0 })), component], ...(['polygon', 'star', 'line', 'comment'].includes(tool) ? { pressed: true } : {}) }]} />}
      </div>
      </PanelLayout>
      {foot && <PanelTab id="inspector" name={beside === null ? 'Colors' : 'Inspector'} shown beside={beside}
        onSay={onAskMobius && one && at ? (words) => onAskMobius(words, chosenPrompt(words, at.frame, at.node), []) : undefined}>{inspector()}</PanelTab>}
      {versionsOpen && designs.page && (
        <DesignHistory path={designs.page.path} doc={doc} pictures={pictures} flush={designs.flush}
          onRestore={(content) => { history.record(designs.text, content); designs.edit(content); setSelected([]); setVersionsOpen(false); setNotice('Restored that version. Undo puts the design back as it was.'); }}
          onClose={() => setVersionsOpen(false)} />
      )}
      {findOpen && (
        <FindReplaceDialog description="Text in every layer of this design, on every page, and in copies of components."
          search={(find, matchCase) => findText(doc, find, matchCase).map((f) => { const fr = doc.frames.find((x) => x.id === f.frame); return { key: `${f.frame}/${f.layer}/${f.override ?? ''}`, label: fr?.children.find((n) => n.id === f.layer)?.name ?? '', where: fr?.name, count: f.count }; })}
          onReplace={(find, repl, matchCase) => { let done = { count: 0, layers: 0 }; change((d) => { done = replaceAllText(d, find, repl, matchCase); }); setNotice(`Replaced ${done.count} in ${done.layers} ${done.layers === 1 ? 'layer' : 'layers'}. Undo puts them back.`); setFindOpen(false); }}
          onShow={(key) => { const [frame, layer] = key.split('/') as [string, string]; const f = doc.frames.find((x) => x.id === frame); if (f && pageOf(doc, f) !== page) { shownPage.current = pageOf(doc, f); setPageId(pageOf(doc, f)); } setSelected([layer]); if (f) showBox(f, 2); setFindOpen(false); }}
          onClose={() => setFindOpen(false)} />
      )}
      {presenting && <Present doc={doc} start={presenting} order={shownFrames.filter((f) => !f.component).map((f) => f.id)} pictures={pictures} onClose={() => setPresenting(null)} />}
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={one && at ? (at.node?.name ?? at.frame.name) : selected.length ? `${selected.length} selected` : 'Canvas'} items={menuItems()} onClose={() => setMenu(null)} />, document.body)}
    </section>
  );
}

/** Rulers along the canvas's top and left, in canvas px at the zoom; dragging from one makes a guide (top: across, left: down). */
function Rulers({ pan, zoom, onGuide }: { pan: { x: number; y: number }; zoom: number; onGuide: (axis: 'x' | 'y', e: ReactPointerEvent) => void }) {
  const step = rulerStep(zoom);
  const marks = (offset: number, length: number) => {
    const out: number[] = [];
    for (let v = Math.ceil(-offset / zoom / step) * step; v * zoom + offset < length && out.length < 200; v += step) out.push(v);
    return out;
  };
  const span = 4000;
  return (
    <>
      <div className="design-ruler" data-axis="x" role="presentation" title="Drag down onto a frame for a guide" onPointerDown={(e) => { if (e.button === 0) onGuide('y', e); }}>
        {marks(pan.x, span).map((v) => <span key={v} style={{ left: pan.x + v * zoom }}>{v}</span>)}
      </div>
      <div className="design-ruler" data-axis="y" role="presentation" title="Drag across onto a frame for a guide" onPointerDown={(e) => { if (e.button === 0) onGuide('x', e); }}>
        {marks(pan.y, span).map((v) => <span key={v} style={{ top: pan.y + v * zoom }}>{v}</span>)}
      </div>
    </>
  );
}

/**
 * What an image or a line draws inside its layer: the picture filling the box and cropped to it, or the line from
 * corner to corner with its arrowheads. A line also has a wider, unseen stroke to pick it by (`hit`, on the canvas).
 */
function NodeArt({ node, doc, pictures, hit }: { node: DesignNode; doc: DesignDoc; pictures: Readonly<Record<string, string>>; hit?: number }) {
  const marker = useId().replace(/:/g, '');
  if (node.type === 'image') {
    const url = node.src ? pictures[node.src] : undefined;
    return url ? <img className="design-image" src={url} alt="" draggable={false} style={node.fit === 'contain' || node.fit === 'stretch' ? { objectFit: node.fit === 'stretch' ? 'fill' : 'contain' } : undefined} /> : <span className="design-image-missing" aria-hidden="true"><Icon d={ICON.image} /></span>;
  }
  const { x1, y1, x2, y2 } = lineEnds(node);
  const colour = resolveColor(node.stroke, doc.styles);
  const width = Math.max(0, node.strokeWidth);
  const ends = node.ends ?? 'none';
  return (
    <svg className="design-line" aria-hidden="true" width={Math.max(1, node.w)} height={Math.max(1, node.h)}>
      {ends !== 'none' && (
        <defs>
          <marker id={`arrow${marker}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
            <path d="M0 1 9 5 0 9z" fill={colour} />
          </marker>
        </defs>
      )}
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={colour} strokeWidth={width} strokeLinecap={ends === 'none' ? 'round' : 'butt'} strokeDasharray={node.dash ? `${width * 3} ${width * 2}` : undefined}
        markerEnd={ends !== 'none' ? `url(#arrow${marker})` : undefined} markerStart={ends === 'both' ? `url(#arrow${marker})` : undefined} />
      {hit !== undefined && <line className="design-line-hit" x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={Math.max(hit, width + hit / 2)} />}
    </svg>
  );
}

/** A gradient for an SVG fill, running across the box at its angle as CSS draws it. */
function SvgGradient({ id, g, box, doc }: { id: string; g: Gradient; box: { x: number; y: number; w: number; h: number }; doc: DesignDoc }) {
  const stops = gradientStops(g).map((s, i) => <stop key={i} offset={s.at} stopColor={resolveColor(s.color, doc.styles)} />);
  if (g.radial) {
    const c = gradientCircle(g, box.w, box.h);
    return <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={box.x + c.x} cy={box.y + c.y} r={c.r}>{stops}</radialGradient>;
  }
  const l = gradientLine(g.angle, box.w, box.h);
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={box.x + l.x0} y1={box.y + l.y0} x2={box.x + l.x1} y2={box.y + l.y1}>
      {stops}
    </linearGradient>
  );
}

/**
 * A border inside a boolean group's edge: its shape worn away by the border's width, and what was worn away drawn in
 * the border's colour, so only the outline the group makes has one (not the edges of its layers inside it).
 */
function BorderFilter({ id, width, color, w, h }: { id: string; width: number; color: string; w: number; h: number }) {
  return (
    <filter id={id} filterUnits="userSpaceOnUse" x={0} y={0} width={w} height={h}>
      <feMorphology in="SourceAlpha" operator="erode" radius={width} result="inner" />
      <feComposite in="SourceAlpha" in2="inner" operator="out" result="ring" />
      <feFlood floodColor={color} />
      <feComposite in2="ring" operator="in" />
    </filter>
  );
}

/** A path layer: filled when closed, and stroked along its line. */
function PathArt({ node, doc }: { node: DesignNode; doc: DesignDoc }) {
  const id = `grad${useId().replace(/:/g, '')}`;
  const fill = node.gradient ? `url(#${id})` : node.fill === 'transparent' ? 'none' : resolveColor(node.fill, doc.styles);
  return (
    <svg className="design-line" aria-hidden="true" width={Math.max(1, node.w)} height={Math.max(1, node.h)}>
      {node.gradient && <defs><SvgGradient id={id} g={node.gradient} box={{ x: 0, y: 0, w: node.w, h: node.h }} doc={doc} /></defs>}
      {node.fills?.map((p, i) => 'gradient' in p && <defs key={i}><SvgGradient id={`${id}-${i}`} g={p.gradient} box={{ x: 0, y: 0, w: node.w, h: node.h }} doc={doc} /></defs>)}
      <path d={segsD(shapeSegs(node))} fill={fill} stroke={node.fills?.length || node.strokeWidth <= 0 ? 'none' : resolveColor(node.stroke, doc.styles)} strokeWidth={node.strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
      {node.fills?.map((p, i) => <path key={i} d={segsD(shapeSegs(node))} fill={'gradient' in p ? `url(#${id}-${i})` : resolveColor(p.color, doc.styles)} stroke="none" />)}
      {!!node.fills?.length && node.strokeWidth > 0 && <path d={segsD(shapeSegs(node))} fill="none" stroke={resolveColor(node.stroke, doc.styles)} strokeWidth={node.strokeWidth} strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}

/**
 * A boolean group, drawn as one shape in its back-most layer's fill and effects: together (union), the others taken
 * away from it (subtract), only where all overlap (intersect), or where an odd number do (exclude).
 */
function BoolShape({ frame, group, op, doc, clip }: { frame: DesignFrame; group: string; op: BoolOp; doc: DesignDoc; clip?: CSSProperties }) {
  const id = useId().replace(/:/g, '');
  const nodes = frame.children.filter((c) => c.group === group && !c.hidden && outlined(c.type));
  const base = nodes[0];
  if (!base) return null;
  const ds = nodes.map((n) => segsD(placedSegs(n)));
  const box = boundsOf(nodes);
  const edge = base.strokeWidth > 0 && base.stroke !== 'transparent';
  const fill = base.gradient ? `url(#g${id})` : resolveColor(base.fill, doc.styles);
  const [first, ...rest] = ds;
  let body: ReactNode;
  if (op === 'union') body = <g fill={fill}>{ds.map((d, i) => <path key={i} d={d} />)}</g>;
  else if (op === 'exclude') body = <path d={ds.join('')} fill={fill} fillRule="evenodd" />;
  else if (op === 'subtract') body = <path d={first} fill={fill} mask={`url(#m${id})`} />;
  else body = rest.reduce<ReactNode>((inner, _d, i) => <g clipPath={`url(#c${id}-${i})`}>{inner}</g>, <path d={first} fill={fill} />);
  return (
    <svg className="design-line design-bool" aria-hidden="true" width={Math.max(1, frame.w)} height={Math.max(1, frame.h)} style={{ stroke: 'none', opacity: base.opacity, ...effectCss({ type: 'path', shadow: base.shadow, blur: base.blur }, doc), ...clip }}>
      <defs>
        {base.gradient && <SvgGradient id={`g${id}`} g={base.gradient} box={box} doc={doc} />}
        {op === 'subtract' && <mask id={`m${id}`} maskUnits="userSpaceOnUse" x={box.x - 1} y={box.y - 1} width={box.w + 2} height={box.h + 2}><path d={first} fill="white" />{rest.map((d, i) => <path key={i} d={d} fill="black" />)}</mask>}
        {op === 'intersect' && rest.map((d, i) => <clipPath key={i} id={`c${id}-${i}`}><path d={d} /></clipPath>)}
        {edge && <BorderFilter id={`b${id}`} width={base.strokeWidth} color={resolveColor(base.stroke, doc.styles)} w={frame.w} h={frame.h} />}
      </defs>
      {body}
      {edge && <g filter={`url(#b${id})`}>{body}</g>}
    </svg>
  );
}

/**
 * A copy of a component on the canvas: the component's layers as they are now, scaled to the copy's box, with the
 * copy's own text and colours. A copy whose component was removed says so.
 */
function CopyView({ copy, main, styleOf, doc, pictures, depth = 0 }: { copy: DesignNode; main: DesignFrame | null; styleOf: (n: DesignNode) => CSSProperties; doc: DesignDoc; pictures: Readonly<Record<string, string>>; depth?: number }) {
  if (!main) return <span className="design-copy-missing">Missing component</span>;
  if (depth > 4) return null;
  return (
    <div className="design-copy" aria-hidden="true" style={{ width: main.w, height: main.h, transform: `scale(${copy.w / (main.w || 1)}, ${copy.h / (main.h || 1)})`, background: main.fill === 'transparent' ? undefined : resolveColor(main.fill, doc.styles), borderRadius: main.radius }}>
      {main.children.map((c) => {
        const shown = withOverride(c, copy);
        if (shown.hidden || isMask(main, c)) return null;
        if (shown.type === 'instance') return <div key={c.id} className="design-node" data-type="instance" style={{ left: c.x, top: c.y, width: c.w, height: c.h }}><CopyView copy={shown} main={componentOf(doc, shown)} styleOf={styleOf} doc={doc} pictures={pictures} depth={depth + 1} /></div>;
        return <div key={c.id} className="design-node" data-type={c.type} style={{ ...styleOf(shown), left: c.x, top: c.y, width: c.w, height: c.h, ...maskClip(main, c) }}>{c.type === 'text' ? <TextBody node={shown} doc={doc} /> : null}{(c.type === 'image' || c.type === 'line') && <NodeArt node={shown} doc={doc} pictures={pictures} />}{c.type === 'path' && <PathArt node={shown} doc={doc} />}</div>;
      })}
    </div>
  );
}

/**
 * Whether a handle is drawn for a layer this big on screen. On a small layer the middle handles would sit over the
 * layer itself and catch the press meant for it, so, as in Figma, only the corners stay.
 */
function handleShown(h: string, w: number, height: number): boolean {
  if (h === 'n' || h === 's') return w >= 40 && height >= 24;
  if (h === 'e' || h === 'w') return height >= 40 && w >= 24;
  return true;
}

/** Text typed straight on the canvas (double-click a text layer, or Enter): Escape or a click away keeps it. */
function TextOnCanvas({ node, style, onDone }: { node: DesignNode; style: CSSProperties; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(node.text);
  const done = useRef(false);
  const finish = (value: string | null) => { if (done.current) return; done.current = true; onDone(value); };
  return (
    <textarea
      className="design-node design-typing"
      aria-label={`Text of ${node.name}`}
      autoFocus
      value={text}
      style={{ ...style, background: 'transparent', minHeight: style.height }}
      onFocus={(e) => e.target.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(text)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); finish(text); }
      }}
    />
  );
}
