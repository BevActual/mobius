import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { barIcon, FootTools, Menu, Segmented, useOneBarShell, type BarTool, type MenuEntry, type PanelSpec } from '../../ui';
import { PARTS, SCENE_ICONS, sceneTools, type SceneBar, type ScenePart } from './ThreeDBar';
import type { Vec3 } from './scene-format';

/**
 * 3D's tools over the view, with the Desk on (docs/design/apps-and-the-desk.md): what is held in the hand upright at the
 * left, the ways of working and the objects one press away beside it, and at the foot the view, the camera and the
 * picture. They are the bar's own tools (ThreeDBar.tsx) in another place.
 */
const LAYERS = barIcon('M3.500 7.300 10 4l6.500 3.300L10 10.600zM3.500 10.300 10 13.600l6.500-3.300M3.500 13.200 10 16.500l6.500-3.300');
const DONE = barIcon('M4.500 10.500 8.300 14.300 15.500 6');

function Tool({ tool: t }: { tool: BarTool }) {
  const button = (
    <button type="button" className="one-tool" aria-label={t.name ?? t.label} title={t.title ?? t.label} disabled={t.disabled}
      {...(t.pressed === undefined ? {} : { 'aria-pressed': t.pressed })} onClick={t.menu ? undefined : t.run}>{t.icon}</button>
  );
  return t.menu ? <Menu label={t.name ?? t.label} entries={t.menu} trigger={button} /> : button;
}

/** While corners are edited or a shape is sculpted, the tools for that stand here in place of the rest. */
export function SceneCapsule(bar: SceneBar) {
  const panels = useOneBarShell().panels, { hands, groups } = sceneTools(bar), { part, onPart, mode, act } = bar;
  const isOpen = (id: string) => !!panels?.panels.some((p) => p.id === id && p.shown), tools = isOpen('tools');
  // Look and Render are only their tools: with those put away the view is for building again. Animate has its timeline.
  useEffect(() => { if (panels && !tools && (part === 'look' || part === 'render')) onPart('build'); }, [tools]); // eslint-disable-line react-hooks/exhaustive-deps
  const openAt = (at: ScenePart) => { if (tools && (part === 'look') === (at === 'look')) { panels?.toggle('tools'); return; } if ((part === 'look') !== (at === 'look')) onPart(at); if (!tools) panels?.toggle('tools'); };
  const held = mode === 'sculpt' ? [] : hands;
  const rest: BarTool[] = mode ? [
    ...groups.build.flat().filter((t) => t.label !== 'Edit' && t.label !== 'Sculpt'),
    { label: 'Done', title: 'Back to objects (Tab)', icon: DONE, run: act[mode].run },
  ] : [
    { label: 'Tools', title: 'Build, animate and render: every tool', icon: SCENE_ICONS.choose, pressed: tools && part !== 'look', run: () => openAt('build') },
    { label: 'Look', title: 'Look: light and materials', icon: SCENE_ICONS.brush, pressed: tools && part === 'look', run: () => openAt('look') },
    { label: 'Objects', title: 'Everything in the scene, by name', icon: LAYERS, pressed: isOpen('objects'), run: () => panels?.toggle('objects') },
  ];
  return (
    <div className="scene-capsule glass-over" role="toolbar" aria-label="Tools" data-mode={mode ?? undefined}>
      {held.map((t) => <Tool key={t.label} tool={t} />)}
      {held.length > 0 && mode && <i aria-hidden="true" />}
      {rest.map((t) => <Tool key={t.label} tool={t} />)}
    </div>
  );
}

/** The four ways of working with each one's tools by name, for the panel beside the capsule. */
function ToolsPanel({ bar, light }: { bar: SceneBar; light: MenuEntry }) {
  const { part, onPart } = bar, { groups } = sceneTools(bar);
  const row = (t: BarTool) => {
    const button = (
      <button type="button" className="scene-tool" aria-label={t.name ?? t.label} title={t.title ?? t.label} disabled={t.disabled} {...(t.pressed === undefined ? {} : { 'aria-pressed': t.pressed })} onClick={t.menu ? undefined : t.run}>
        {t.icon}<span>{t.label}</span>{t.menu && <svg className="scene-tool-more" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5.500l4.500 4.500L8 14.500" /></svg>}
      </button>
    );
    return t.menu ? <Menu key={t.label} label={t.name ?? t.label} entries={t.menu} trigger={button} /> : <span key={t.label}>{button}</span>;
  };
  return (
    <div className="scene-tools">
      <Segmented<ScenePart> label="Work on" wide value={part} onChange={onPart} choices={PARTS.map((p) => ({ value: p.id, label: p.label, title: p.title }))} />
      {groups[part].map((g, i) => <div key={i} className="scene-tools-group" role="group">{g.map(row)}</div>)}
      {part === 'look' && <div className="scene-tools-group" role="group">{row({ label: light.label, title: light.detail, icon: SCENE_ICONS.lit, run: light.run! })}</div>}
    </div>
  );
}
export const toolsPanel = (bar: SceneBar, light: MenuEntry): PanelSpec => ({ id: 'tools', name: 'Tools', dock: 'left', group: 'side', over: '', render: () => <ToolsPanel bar={bar} light={light} /> });

/** At the foot: where the view looks from, the scene's camera, and the picture. */
export function SceneFoot({ views, camera, busy, onPicture }: { views: readonly MenuEntry[]; camera: { on: boolean; run: () => void }; /** One is being made. */ busy: boolean; onPicture: () => void }) {
  return (
    <FootTools label="The view" tools={[
      { label: 'View from', title: 'View from the front (1), the right (3) or the top (7), or frame what is chosen (F)', icon: barIcon('M10 3 16 6v7l-6 3-6-3V6zM4 6l6 3 6-3M10 9v7'), menu: views },
      { label: 'Camera', title: 'Look through the scene’s camera (0)', icon: SCENE_ICONS.camera, pressed: camera.on, run: camera.run },
    ]}>
      <button type="button" className="scene-take" aria-label="Take the picture" title="Take the picture, through the scene’s camera (F12)" disabled={busy} onClick={onPicture}><span>Take the </span><span>picture</span></button>
    </FootTools>
  );
}

/** With Move in the hand: an arrow along each axis from the middle of what is chosen, to drag it along that one alone. */
export function MoveArrows({ at, reach, toScreen, onGrab, onSized }: { /** The view has another size: draw again. */ onSized: () => void; at: Vec3; /** How long an arrow is, in metres. */ reach: number; toScreen: (p: Vec3) => [number, number]; onGrab: (axis: 0 | 1 | 2, e: ReactPointerEvent) => void }) {
  const box = useRef<SVGSVGElement>(null), sized = useRef(onSized);
  sized.current = onSized;
  useEffect(() => { if (!box.current) return undefined; const watch = new ResizeObserver(() => sized.current()); watch.observe(box.current); return () => watch.disconnect(); }, []);
  const [x, y] = toScreen(at);
  return (
    <svg ref={box} className="scene-arrows" aria-hidden="true">
      {([0, 1, 2] as const).map((axis) => {
        const [a, b] = toScreen(at.map((v, i) => v + (i === axis ? reach : 0)) as Vec3), long = Math.hypot(a - x, b - y);
        // Seen end on there is nothing to drag along.
        if (!Number.isFinite(long) || long < 14) return null;
        // It begins outside the middle: a press there moves the thing over the floor, not along whichever arrow lies on top.
        const from = Math.min(0.6, 14 / long), [c, d] = [x + (a - x) * from, y + (b - y) * from];
        const turned = (Math.atan2(b - y, a - x) * 180) / Math.PI;
        return (
          <g key={axis} data-axis={axis} onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); e.stopPropagation(); onGrab(axis, e); } }}>
            <line className="scene-arrow-reach" x1={c} y1={d} x2={a} y2={b} />
            <line x1={x} y1={y} x2={a} y2={b} pointerEvents="none" />
            <path d="M-9-6 0 0-9 6" transform={`translate(${a} ${b}) rotate(${turned})`} />
          </g>
        );
      })}
      <circle cx={x} cy={y} r="5" />
    </svg>
  );
}
