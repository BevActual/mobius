import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { DEFAULT_ANIMATION, MAX_FRAME, type Animation } from './scene-anim';
import {
  BONE_PAIRS, HANDLES, MOVES, MOVE_NAMES, blendOf, dragPose, mirrored, moveAt, moveInPlace, pathOf, type Character, type Joint, type Joints, type Move, type MoveName, type Pose,
} from './scene-character';
import { FIGURE } from './scene-figure';
import type { Vec3 } from './scene-format';
import { Button, Segmented, Slider, Switch } from '../../ui';

/** Where a point of the world lands on the view, in CSS pixels. */
type ToScreen = (p: Vec3) => [number, number];
const HANDLE_NAMES: Partial<Record<Joint, string>> = {
  wristL: 'left hand', wristR: 'right hand', elbowL: 'left elbow', elbowR: 'right elbow', ankleL: 'left foot', ankleR: 'right foot', kneeL: 'left knee', kneeR: 'right knee', hips: 'hips', neck: 'chest', head: 'head',
};
/** What follows a joint that is dragged, shown in the drag's color. */
const FOLLOWS: Partial<Record<Joint, readonly Joint[]>> = {
  wristL: ['elbowL', 'wristL', 'handL'], wristR: ['elbowR', 'wristR', 'handR'], elbowL: ['elbowL'], elbowR: ['elbowR'], ankleL: ['kneeL', 'ankleL', 'toeL'], ankleR: ['kneeR', 'ankleR', 'toeR'], kneeL: ['kneeL'], kneeR: ['kneeR'],
  hips: ['kneeL', 'ankleL', 'kneeR', 'ankleR'], neck: ['chest', 'neck'], head: ['head'],
};

/** The bones over a character in the view, with a handle at each joint that can be dragged, and the places of its path. */
export function BonesLayer({ character, joints, way, pose, toScreen, onFloor, facing, onTry, onKeep, onPath, quiet }: {
  character: Character; joints: Joints; way: { at: Vec3; turn: number }; pose: Pose; toScreen: ToScreen;
  /** Where the pointer is on the plane through `p` that faces the eye, and on the floor at `p`'s height. */
  facing: (clientX: number, clientY: number, p: Vec3) => Vec3; onFloor: (clientX: number, clientY: number, p: Vec3) => Vec3 | null;
  onTry: (pose: Pose | null) => void; onKeep: (pose: Pose) => void; onPath: (path: [number, number][], done: boolean) => void;
  /** Playing, or something else is being done: shown, not to be held. */
  quiet: boolean;
}) {
  const [held, setHeld] = useState<Joint | null>(null);
  const [near, setNear] = useState<Joint | null>(null);
  const drag = (e: ReactPointerEvent, begin: (ev: PointerEvent) => void, end: (moved: boolean) => void) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const x = e.clientX, y = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => { moved ||= Math.hypot(ev.clientX - x, ev.clientY - y) > 2; if (moved) begin(ev); };
    const up = () => { window.removeEventListener('pointermove', move); end(moved); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };
  const take = (joint: Joint) => (e: ReactPointerEvent) => {
    const from = joints[joint], grab = facing(e.clientX, e.clientY, from);
    let last: Pose | null = null;
    setHeld(joint);
    drag(e, (ev) => {
      const at = facing(ev.clientX, ev.clientY, from);
      last = dragPose(character, pose, way, joint, [from[0] + at[0] - grab[0], from[1] + at[1] - grab[1], from[2] + at[2] - grab[2]]);
      onTry(last);
    }, (moved) => { setHeld(null); if (moved && last) onKeep(last); onTry(null); });
  };
  const lit = new Set(FOLLOWS[held ?? near ?? 'hips'] ?? []), showing = held ?? near;
  const path = character.path, floor = character.joints.ankleL[2] - 0.06 * (character.joints.head[2] - character.joints.ankleL[2]);
  const takePlace = (i: number) => (e: ReactPointerEvent) => {
    let last = path!;
    const put = (ev: PointerEvent) => { const p = onFloor(ev.clientX, ev.clientY, [path![i]![0], path![i]![1], floor]); if (p) { last = path!.map((q, k) => (k === i ? [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100] : q)); onPath(last, false); } };
    drag(e, put, (moved) => { if (moved) onPath(last, true); });
  };
  return (
    <svg className="scene-bones" aria-label={`Bones of ${character.name}`} data-quiet={quiet || undefined}>
      {!!path?.length && <polyline className="scene-path" points={pathOf(character).map((p) => toScreen([p[0], p[1], floor]).map((v) => v.toFixed(1)).join(',')).join(' ')} />}
      {BONE_PAIRS.map(([a, b]) => {
        const [x0, y0] = toScreen(joints[a]), [x1, y1] = toScreen(joints[b]), dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy), w = Math.min(7, l * 0.12);
        const nx = l ? (-dy / l) * w : 0, ny = l ? (dx / l) * w : 0, mx = x0 + dx * 0.18, my = y0 + dy * 0.18;
        return <path key={`${a}${b}`} className="scene-bone" data-lit={(showing && lit.has(b)) || undefined} d={`M${x0} ${y0}L${mx + nx} ${my + ny}L${x1} ${y1}L${mx - nx} ${my - ny}Z`} />;
      })}
      {HANDLES.map((j) => {
        const [x, y] = toScreen(joints[j]), name = HANDLE_NAMES[j]!;
        return <g key={j} className="scene-joint" data-held={held === j || undefined} transform={`translate(${x} ${y})`} role="button" aria-label={`Drag the ${name}`} onPointerDown={quiet ? undefined : take(j)} onPointerEnter={() => setNear(j)} onPointerLeave={() => setNear(null)}>
          <circle r={13} className="scene-joint-reach" /><circle r={showing === j ? 7 : 4.5} className="scene-joint-dot" />
        </g>;
      })}
      {path?.map((p, i) => { const [x, y] = toScreen([p[0], p[1], floor]); return <g key={`p${i}`} className="scene-joint" transform={`translate(${x} ${y})`} role="button" aria-label={`Place ${i + 1} on the path`} onPointerDown={quiet ? undefined : takePlace(i)}><circle r={13} className="scene-joint-reach" /><circle r={6} className="scene-place-dot" /></g>; })}
      {showing && !quiet && (() => { const [x, y] = toScreen(joints[showing]); const words = HANDLE_NAMES[showing]!; return <text className="scene-bone-hint" x={x} y={y - 22} textAnchor="middle">Drag the {words}{/hand$/.test(words) ? ', the body follows' : ''}</text>; })()}
    </svg>
  );
}

/** A frame of each move that says what it is, for its little picture. */
const SHOWN: Record<MoveName, number> = {
  stand: 1, walk: 0.02, run: 0.02, sprint: 0.1, sneak: 0.4, jump: 0.6, wave: 0.2, point: 1, look: 0.7, talk: 1.2, sit: 2, crouch: 1, dance: 0.75, pick: 0.4, reach: 0.8, push: 0.5, kneel: 2.5, punch: 0.3, sword: 0.6, roll: 0.5, swim: 0.4, fall: 1.2,
};
/** A person of ordinary build for the pictures: the ready character's head is too large to see its arms by. */
const PLAIN: Joints = { ...FIGURE, neck: [0, 0, 1.08], head: [0, 0, 1.24] };
function MoveFigure({ move }: { move: MoveName }) {
  const d = useMemo(() => {
    const j = moveInPlace(PLAIN, move, SHOWN[move]), yaw = move === 'walk' || move === 'run' || move === 'sit' || move === 'point' ? 1.05 : 0.25;
    const at = (p: Vec3) => `${(12 + (p[0] * Math.cos(yaw) - p[1] * Math.sin(yaw)) * 16).toFixed(1)} ${(23 - (p[2] - (move === 'jump' ? 0.12 : 0)) * 16).toFixed(1)}`;
    const line = (...k: Joint[]) => `M${k.map((x) => at(j[x])).join('L')}`;
    return { lines: line('hips', 'neck') + line('neck', 'elbowL', 'wristL') + line('neck', 'elbowR', 'wristR') + line('hips', 'kneeL', 'ankleL', 'toeL') + line('hips', 'kneeR', 'ankleR', 'toeR'), head: at([j.head[0], j.head[1], j.head[2]]).split(' ') };
  }, [move]);
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d.lines} /><circle cx={d.head[0]} cy={d.head[1]} r="2.5" /></svg>;
}

export type CharacterTab = 'pose' | 'moves' | 'face';
/** A character in the Inspector: how it moves, and how it holds itself at this frame. */
export function CharacterInspector({ character: c, frame, anim, clip, onClip, tab, onTab, tabs, face, change, onMove, pose, onPose, onUnpose, onAsk, onTake }: {
  /** The row of a whole person's settings, to go back to them. */ tabs?: ReactNode;
  character: Character; frame: number; anim: Animation; /** The move chosen on the timeline. */ clip: number | null; onClip: (i: number | null) => void; tab: CharacterTab; onTab: (t: CharacterTab) => void; /** What its face does, for a lifelike person. */ face?: ReactNode;
  change: (fn: (c: Character) => void, drag?: string) => void; /** A ready move put at the end, or in place of the chosen one. */ onMove: (move: MoveName) => void;
  pose: Pose; onPose: (pose: Pose, drag?: string) => void; onUnpose: () => void; onAsk?: (words: string) => void; /** Its bones taken out again. */ onTake: () => void;
}) {
  const [words, setWords] = useState('');
  const on = clip !== null ? c.moves[clip] ?? null : null, now = on ?? moveAt(c, frame), at = now ? c.moves.indexOf(now) : -1;
  const held = c.poses.some((h) => h.frame === frame);
  const turnOf = (label: string, part: 'head' | 'spine', k: 0 | 1 | 2, most: number) => <Slider label={label} value={Math.round(pose[part][k])} min={-most} max={most} origin={0} reset={0} format={(v) => `${v}°`}
    onChange={(v) => { const next: Vec3 = [...pose[part]]; next[k] = v; onPose({ ...pose, [part]: next }, `${part}${k}`); }} />;
  return (
    <div className="scene-inspector" aria-label={c.name}>
      <div className="scene-title"><strong className="scene-name">{c.name}</strong><span className="muted">Character, {BONE_PAIRS.length} bones</span></div>
      {tabs}
      <Segmented<CharacterTab> label="Pose or moves" wide value={tab} onChange={onTab} choices={[{ value: 'pose', label: 'Pose' }, { value: 'moves', label: 'Moves' }, ...(c.person ? [{ value: 'face' as const, label: 'Talk' }] : [])]} />
      {tab === 'face' && c.person ? face ?? <p className="muted scene-empty-line">Only a lifelike face can talk. Make this one lifelike in the person maker, under Build.</p> : tab === 'moves' ? <>
        <div className="scene-moves" role="group" aria-label="Ready moves">
          {MOVES.map((m) => <button key={m} type="button" aria-pressed={now?.move === m} title={on ? `Make the chosen move ${MOVE_NAMES[m]}` : `${MOVE_NAMES[m]}, after what it does already`} onClick={() => onMove(m)}><MoveFigure move={m} /><span>{MOVE_NAMES[m]}</span></button>)}
        </div>
        {onAsk && <div className="scene-group">
          <label className="scene-words"><span className="muted">Or say how it moves</span>
            <textarea rows={2} value={words} maxLength={1000} placeholder="Walks in, stops, and waves as if it has just seen a friend" onChange={(e) => setWords(e.target.value)} /></label>
          <Button disabled={!words.trim()} onClick={() => { onAsk(words); setWords(''); }}>Make the move</Button>
        </div>}
        <div className="scene-group" role="group" aria-label="How it moves">
          {now && <>
            <Slider label="Speed" value={now.speed ?? 1} min={0.25} max={3} step={0.05} origin={1} reset={1} format={(v) => `${v}×`} onChange={(v) => change((x) => { const m = x.moves[at]; if (m) { if (v === 1) delete m.speed; else m.speed = v; } }, 'speed')} />
            {!c.path?.length && <Slider label="Turn" value={now.turn ?? 0} min={-180} max={180} origin={0} reset={0} format={(v) => `${v}°`} onChange={(v) => change((x) => { const m = x.moves[at]; if (m) { if (v) m.turn = v; else delete m.turn; } }, 'way')} />}
          </>}
          <Slider label="Blend in" value={blendOf(c)} min={0} max={2} step={0.05} reset={0.3} format={(v) => `${v} s`} onChange={(v) => change((x) => { if (v === 0.3) delete x.blend; else x.blend = v; }, 'blend')} />
          <Switch label="Feet stay on the floor" checked={!c.float} onChange={(yes) => change((x) => { if (yes) delete x.float; else x.float = true; })} />
          <Switch label="Look at the camera" checked={!!c.watch} onChange={(yes) => change((x) => { if (yes) x.watch = true; else delete x.watch; })} />
          <Switch label="Follow a path" checked={!!c.path?.length} onChange={(yes) => change((x) => { if (!yes) { delete x.path; return; } const [hx, hy] = x.joints.hips, l = x.joints.head[2] - x.joints.ankleL[2]; x.path = ([[0.1, -1.2], [1, -2.2], [2.4, -2.4]] as const).map(([a, b]) => [Math.round((hx + a * l) * 100) / 100, Math.round((hy + b * l) * 100) / 100]); })} />
          {!!c.path?.length && <div className="scene-row"><Button kind="quiet" onClick={() => change((x) => { const p = x.path!, a = p.at(-2) ?? [x.joints.hips[0], x.joints.hips[1]], b = p.at(-1)!; p.push([Math.round((2 * b[0] - a[0]) * 100) / 100, Math.round((2 * b[1] - a[1]) * 100) / 100]); })}>Add a place</Button>
            <Button kind="quiet" disabled={c.path.length < 2} onClick={() => change((x) => { x.path!.pop(); })}>Remove the last</Button></div>}
        </div>
        {on && <div className="scene-row"><Button kind="quiet" onClick={() => { change((x) => { x.moves.splice(clip!, 1); }); onClip(null); }}>Delete {MOVE_NAMES[on.move]}</Button></div>}
      </> : <>
        <p className="muted scene-empty-line">{held ? `Held like this at frame ${frame}.` : 'Drag a hand, a foot or the head in the view. It is held there at this frame.'}</p>
        <div className="scene-group" role="group" aria-label="Pose">
          {turnOf('Head turn', 'head', 1, 80)}{turnOf('Head nod', 'head', 0, 45)}{turnOf('Body turn', 'spine', 1, 60)}{turnOf('Body lean', 'spine', 0, 80)}{turnOf('Body tip', 'spine', 2, 45)}
        </div>
        <div className="scene-row">
          <Button keys="I" onClick={() => onPose(pose)}>Hold here</Button>
          <Button kind="quiet" title="Left and right changed over" onClick={() => onPose(mirrored(pose))}>Mirror</Button>
          {held && <Button kind="quiet" keys="Alt+I" onClick={onUnpose}>Let go</Button>}
        </div>
        <div className="scene-row"><Button kind="quiet" title="Its shapes stay, as they were built" onClick={onTake}>Take the bones out</Button></div>
      </>}
    </div>
  );
}

/** A character's moves on the timeline, one after another: a drag moves one, a drag at its end makes it longer. */
export function MoveClips({ character: c, anim = DEFAULT_ANIMATION, frame, clip, onClip, onChange, onDelete }: {
  character: Character; anim?: Animation; frame: number; clip: number | null; onClip: (i: number | null) => void; onChange: (moves: Move[], done: boolean) => void; onDelete: () => void;
}) {
  const row = useRef<HTMLDivElement>(null), span = Math.max(1, anim.end - anim.start);
  const pc = (f: number) => `${((f - anim.start) / span) * 100}%`;
  useEffect(() => { if (clip !== null && clip >= c.moves.length) onClip(null); }, [clip, c.moves.length, onClip]);
  const take = (i: number, end: boolean) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onClip(i);
    const x = e.clientX, per = span / (row.current?.clientWidth || 1), m = c.moves[i]!, before = c.moves[i - 1]?.end ?? 0, after = c.moves[i + 1]?.start ?? MAX_FRAME, long = m.end - m.start;
    let last: Move[] | null = null;
    const move = (ev: PointerEvent) => {
      const d = Math.round((ev.clientX - x) * per);
      if (!d && !last) return;
      const start = end ? m.start : Math.min(after - long, Math.max(before, m.start + d)), to = end ? Math.min(after, Math.max(m.start + 2, m.end + d)) : start + long;
      last = c.moves.map((k, n) => (n === i ? { ...k, start, end: to } : k));
      onChange(last, false);
    };
    const up = () => { window.removeEventListener('pointermove', move); if (last) onChange(last, true); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };
  return (
    <div ref={row} className="scene-clips" role="group" aria-label={`Moves of ${c.name}`}>
      {c.moves.map((m, i) => (
        <button key={i} type="button" className="scene-clip" aria-pressed={clip === i} aria-label={`${MOVE_NAMES[m.move]}, frames ${m.start} to ${m.end}`} style={{ left: pc(m.start), width: `calc(${((m.end - m.start) / span) * 100}% - 2px)` }}
          onPointerDown={take(i, false)} onClick={() => onClip(i)} onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); onClip(i); onDelete(); } }}>
          <span>{MOVE_NAMES[m.move]}</span><i aria-hidden="true" onPointerDown={take(i, true)} />
        </button>
      ))}
      {c.poses.filter((h) => h.frame >= anim.start && h.frame <= anim.end).map((h) => <span key={h.frame} className="scene-tl-key" data-now={h.frame === frame || undefined} style={{ left: pc(h.frame) }} title={`Held at frame ${h.frame}`} />)}
    </div>
  );
}

/** What Mobius is asked when the person says how a character moves. */
export const movePrompt = (words: string, c: Character): string => `Make ${c.name} move like this: "${words.trim()}". It is a character in this scene, with bones: change its moves and poses in "characters" in the scene's file (skills.read app:scene says how), and make the animation long enough. Leave its shapes and everything else as they are. Then look at it with scene.look at two or three frames of it, and fix what does not look right.`;
