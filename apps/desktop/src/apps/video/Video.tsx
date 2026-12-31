import { FromMobius } from '../../common/between/FromMobius';
import { ELSEWHERE_WORDS, openElsewhere, windowPlays } from '../../common/media/clip-play';
import { EmptyState } from '../../common/basics/EmptyState';
import { SideNew } from '../../common/library/SideNew';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type DragEvent, type FormEvent, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ContextMenu, type ContextMenuItem } from '../../common/basics/ContextMenu';
import { MAX_OVERLAYS, PLACES, addOverlay, changeDrawn, changeOverlay, removeOverlay, overlayLength, overlayTimeAt, type Overlay } from '../../common/media/cut-format';
import { MAX_ZOOM, framingAt, pointNear, setFraming, type Framing } from '../../common/media/cut-points';
import { backgroundCss, FILM_SIZES, MOVES, moveAt, moveToPoints, clipTimeAt, type FilmSize, type Move, CARD_COLOURS, MAX_CARD, MAX_SOUNDS, addSound, changeSound, removeSound, soundLength, soundTimeAt, type Sound, SHAPES, SPEEDS, cardInk, isCard, changedShots, cutLength, fadeAt, locate, lookFilter, musicGain, parseCut, shapeRatio, shotLength, shotStart, shotTimeAt, speedOf, timecode, MAX_DISSOLVE, type Cut, type Shape, type Shot, type TitleAt, type TitleSize } from '../../common/media/cut-format';
import { useFileReview } from '../../review/useFileReview';
import type { VideoState } from './useVideo';
import { ReviewActions, WhyThis } from '../../review/ReviewBar';
import { onCommand } from '../../common/basics/commands';
import { emptyHistory, recorded, redone, undone, type History } from '../photo/photo-view';
import { dropIndex, duplicateShot, filmstrip, insertCard, insertClip, moveShot, nextEdit, parseTimecode, removeShot, rulerLabel, rulerMarks, splitAt, trimShot } from './video-view';
import { audible, useWaves, waveBars, type Wave } from './video-wave';
import { useCaptionWriter } from './useCaptionWriter';
import { PARTS, VideoBar, VideoFoot, type VideoPart } from './VideoBar';
import { VideoShotQuick } from './VideoShotQuick';
import { useVoiceOver } from './useVoiceOver';
import { Painted, VideoColour } from './VideoColour';
import { DrawnBox, DrawnDetails, useDrawn, usePaintThumb } from './VideoDrawn';
import { drawPicture, drawSmall, soundsUnder } from '../../common/media/clip-picture';
import { clipLabel, paintClip, paintOf } from '../../common/media/paint-link';
import { VideoRange } from './VideoRange';
import { FromScene, MakeShot } from './VideoMake';
import { draftOf, keepDraft, lengthAt, tryTake, useShots } from './video-shots';
import { money } from '../../common/media/photo-make';
import { drawOver } from '../../common/media/video-grade';
import { BETWEENS, drawBetween } from '../../common/media/video-between';
import { IN_SECONDS, TINTED, TITLE_COLOURS, TITLE_INS, TITLE_STYLES, drawTitle, titleFonts, TITLE_TINTS, type TitleIn } from '../../common/media/video-title';
import { addCaption, captionAt, changeCaption, parseSrt, removeCaption, toSrt, withCaptions } from '../../common/media/cut-captions';
import { cardSize, drawBars, drawCaption, drawFrame, exportFormat, exportName, exportSize, recordFilm, recorderSupports, renderCut, toBase64, type Over } from '../../common/media/video-export';
import { isNotesFailure, type ShotTake } from '@mobius/shared';
import { movedTo, type Piece } from './film-cuts';
import { closeUp, filmPlaces } from './film-motion';
import { filmLines, putBack, takeOutLines } from './film-words';
import { useFilmWords } from './useFilmWords';
import { usePauseCutter } from './usePauseCutter';
import { WordsPanel } from './WordsPanel';
import { AppSidebar, BAR_ICONS, PanelLayout, PanelTab, SidebarRow, SidebarSearch, SidebarSection, ToolbarControls, ToolbarItem, ToolbarUndoFrom, useContextualTab, useInspector, useNoSide, useOneBar, useShowPanelTab, useToolbarTabs, type PanelSpec } from '../../ui';
import { GuestList } from '../../common/people/GuestList';
import { makeGuest, type Guest } from '../../common/people/guest-pages';
import { FilmStatus, FilmStrip, filmSpeaks } from './FilmPlan';
import { planLength } from './film-plan';
import { useFilm } from './useFilm';
import { useInEntry } from '../../common/between/handing';
import { cutFilm } from './video-give';
import { useGiven } from './useGiven';
import './video.css';
import './video-foot.css';
import { afterPaint } from '../../ui/frame';

const Icon = ({ d, fill }: { d: string; fill?: boolean }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true" data-fill={fill || undefined}><path d={d} /></svg>
);
const PLUS = 'M10 4v12M4 10h12';
const PLAY = 'M6.5 4.5v11l9-5.5z';
const PAUSE = 'M6 4.5h3v11H6zM11 4.5h3v11h-3z';
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);
const CLIP_TYPE = 'application/x-mobius-clip';
const SHOT_TYPE = 'application/x-mobius-shot';
/** A clip that goes over the shots rather than among them: a drawing from Paint. */
const OVER_TYPE = 'application/x-mobius-over';
const FRAME_W = 80;
const FPS = 30;
const MOD = () => (window.mobius?.platform === 'darwin' ? '⌘' : 'Ctrl+');
const FULL = 'M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4';
const EXIT_FULL = 'M8 4v4H4M12 4v4h4M8 16v-4H4M12 16v-4h4';
/** Sound clips take a colour from the shared content palette, so they read as the person's material, not the frame. */
const CLIP_COLOURS = ['var(--c-teal)', 'var(--c-blue)', 'var(--c-amber)', 'var(--c-green)', 'var(--c-pink)', 'var(--c-coral)'];

/** The cut without its music. */
const withoutMusic = (cut: Cut): Cut => { const { music: _music, ...rest } = cut; return rest; };

/** A menu where it was asked for, over everything (a glass sidebar would otherwise clip it). */
type MenuAt = { x: number; y: number; label: string; items: ContextMenuItem[] };
function Menu({ menu, onClose }: { menu: MenuAt | null; onClose: () => void }) {
  return menu ? createPortal(<ContextMenu x={menu.x} y={menu.y} label={menu.label} items={menu.items} onClose={onClose} />, document.body) : null;
}

/** A time in a shot, typed as timecode (1:05.3) or seconds: kept as typed until Enter or leaving the field, Escape puts it back. */
function TimeField({ label, value, title, onCommit }: { label: string; value: number; title: string; onCommit: (secs: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? timecode(value);
  const bad = draft !== null && parseTimecode(draft) === null;
  const commit = () => { if (draft === null) return; const got = parseTimecode(draft); setDraft(null); if (got !== null && got !== value) onCommit(got); };
  return (
    <label className="video-field" title={title}>
      <span>{label}</span>
      <input aria-label={label} inputMode="decimal" spellCheck={false} value={shown} aria-invalid={bad || undefined}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { e.preventDefault(); setDraft(null); } }} />
    </label>
  );
}

/**
 * Frames from the clips, for the filmstrips and the footage list: read once with a hidden player, a clip at a time,
 * and kept while the window is open.
 */
const FRAMES = new Map<string, string>();
const WANTED = new Map<string, number[]>();
const BUSY = new Set<string>();
let listeners: (() => void)[] = [];
function useFrames(video: VideoState): (clip: string, t: number) => string | undefined {
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    listeners.push(bump);
    return () => { listeners = listeners.filter((l) => l !== bump); };
  }, []);
  const project = video.project;
  const read = useCallback(async (key: string, clip: string) => {
    if (BUSY.has(key)) return;
    BUSY.add(key);
    const el = document.createElement('video');
    // The clip is served from another address than the window (on Windows), and its picture is read back.
    el.crossOrigin = 'anonymous';
    el.muted = true;
    el.preload = 'auto';
    const canvas = document.createElement('canvas');
    try {
      el.setAttribute('src', await video.playable(clip));
      await new Promise<void>((ok, fail) => { el.onloadeddata = () => ok(); el.onerror = () => fail(new Error('unreadable')); });
      while ((WANTED.get(key) ?? []).length > 0) {
        const t = WANTED.get(key)!.shift()!;
        const name = `${key}@${t}`;
        if (FRAMES.has(name)) continue;
        el.currentTime = t;
        await new Promise<void>((ok) => { el.onseeked = () => ok(); window.setTimeout(ok, 1500); });
        const w = 320, h = Math.round(320 * (el.videoHeight || 9) / (el.videoWidth || 16));
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d')?.drawImage(el, 0, 0, w, h);
        try { FRAMES.set(name, canvas.toDataURL('image/jpeg', 0.7)); } catch { FRAMES.set(name, ''); }
        listeners.forEach((l) => l());
      }
    } catch {
      for (const t of WANTED.get(key) ?? []) FRAMES.set(`${key}@${t}`, '');
      WANTED.set(key, []);
    } finally {
      el.removeAttribute('src');
      BUSY.delete(key);
    }
  }, [video]);
  return (clip, t) => {
    if (!project) return undefined;
    const key = `${project}/${clip}`;
    const name = `${key}@${t}`;
    const got = FRAMES.get(name);
    if (got !== undefined) return got || undefined;
    const want = WANTED.get(key) ?? [];
    if (!want.includes(t)) { want.push(t); WANTED.set(key, want); }
    void read(key, clip);
    return undefined;
  };
}

/** One of Paint's animations in the list, to put over the shots or drag there. */
function AnimationRow({ name, seconds, modified, disabled, onPut }: { name: string; seconds: number; modified: number; disabled: boolean; onPut: () => void }) {
  const thumb = usePaintThumb(name, modified);
  return (
    <li className="video-clip" draggable={!disabled} title={disabled ? `${name}\nPut a shot in the film first; drawings go over the shots` : `${name}\nDrag it over the shots, or put it at the playhead`}
      onDragStart={(e) => { e.dataTransfer.setData(OVER_TYPE, paintClip(name)); e.dataTransfer.effectAllowed = 'copy'; }}>
      <span className="video-clip-thumb" data-loading={!thumb || undefined} aria-hidden="true">{thumb ? <img src={thumb} alt="" draggable={false} /> : null}</span>
      <span className="video-clip-text"><span className="video-clip-name">{name}</span><span className="video-clip-len">{timecode(seconds)}</span></span>
      <button type="button" className="strip-btn" aria-label={`Put ${name} over the shots`} title="Put over the shots at the playhead" disabled={disabled} onClick={onPut}><Icon d={PLUS} /></button>
    </li>
  );
}

/** Video projects, and the open project's footage: clips to add to the cut, or to drag into it. */
const PART_HINTS: Record<VideoPart, string> = {
  quick: 'Everything for the whole film. Choose a shot in the timeline for its own.',
  cut: 'Choose a shot in the timeline to trim it, change its speed or move it.', look: 'Choose a shot in the timeline to change its color, let it move or fade it.',
  titles: 'Choose a shot in the timeline to put a title over it.', sound: 'Choose a shot in the timeline to change how loud it is.',
};
const VIDEO_TABS = [{ id: 'home', label: 'Edit', key: 'E' }] as const;
const shotIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.5h13v9h-13zM7 5.5v9M13 5.5v9" /></svg>;
function VideoTabs({ shot }: { shot: boolean }) {
  useToolbarTabs(VIDEO_TABS);
  useContextualTab({ id: 'shot', label: 'Shot', icon: shotIcon, key: 'J', when: shot });
  return null;
}
const barText = (label: string, title: string, onClick: () => void, disabled = false) => (
  <button type="button" className="strip-btn bar-text-btn" title={title} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{label}</button>
);

export function VideoSidebar({ video, pin, changed, animations, onVideo }: { video: VideoState; pin?: ReactNode; changed?: ReadonlySet<string>; /** Motion's animations, listed under the projects. */ animations?: Guest; /** Given while an animation is on screen: a project brings Video back. */ onVideo?: () => void }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const frame = useFrames(video);
  const submit = async (e: FormEvent) => { e.preventDefault(); if (await video.createProject(name.trim() || 'Project')) { setNaming(false); setName(''); onVideo?.(); } };
  const openProject = (project: string) => { onVideo?.(); void video.open(project); };
  const addShot = (clip: string) => { onVideo?.(); video.change(insertClip(video.cut, clip, video.lengthOf(clip))); };
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const clipMenu = (clip: string) => (e: ReactMouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, label: clip, items: [
      { label: 'Add to the end of the cut', run: () => addShot(clip) },
      { label: video.cut.music?.clip === clip ? 'Stop using as music' : 'Use as music', run: () => video.change(video.cut.music?.clip === clip ? withoutMusic(video.cut) : { ...video.cut, music: { clip, volume: video.cut.music?.volume ?? 0.6, fadeOut: video.cut.music?.fadeOut ?? 2 } }) },
      { action: 'reveal', label: 'Show in folder', run: () => void video.showFolder(), separated: true },
    ] });
  };
  const [folderNaming, setFolderNaming] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const addFootage = () => files.current?.click();
  // Search matches a project's name or a clip's, as every app's list search does.
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shownProjects = q ? video.projects.filter((p) => p.name.toLowerCase().includes(q)) : video.projects;
  const shownDrawn = q ? video.animations.filter((a) => a.name.toLowerCase().includes(q)) : video.animations;
  const putOver = (clip: string) => { onVideo?.(); if (video.place.current) video.place.current(clip); else { const got = addOverlay(video.cut, clip, 0, video.lengthOf(clip), 'full', video.drawnAs(clip)); if (got) video.change(got.cut); } };
  const shownClips = q ? video.clips.filter((c) => c.name.toLowerCase().includes(q)) : video.clips;
  return (
    <AppSidebar label="Videos" className="video-side">
      <SideNew item="project" onNew={() => setNaming(true)} others={animations && [
        { label: 'New animation', icon: animations.icon, run: () => void makeGuest(animations, animations.showing ? animations.state.page?.path.split('/')[0] : undefined) },
        { label: 'New folder for animations…', icon: BAR_ICONS.newFolder, run: () => setFolderNaming(true), separated: true },
      ]} />
      <SidebarSearch label="Search videos" value={query} onChange={setQuery} />
      {naming && (
        <form className="notes-name" onSubmit={(e) => void submit(e)}>
          <input autoFocus aria-label="Project name" placeholder="Project name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false); }} />
          <button type="submit" className="btn primary">Create</button>
        </form>
      )}
      <SidebarSection title="Projects" action={pin}>
        {video.projects.length === 0 && !naming && <li className="side-empty">No projects yet.</li>}
        {q && video.projects.length > 0 && shownProjects.length === 0 && <li className="side-empty">No projects match.</li>}
        {shownProjects.map((p) => (
          <SidebarRow key={p.name} label={p.name} count={p.clips.length} current={!onVideo && video.project === p.name}
            proposed={changed?.has(p.name) === true} title={changed?.has(p.name) ? 'Cut changed by Mobius in its last turn' : undefined}
            onSelect={() => openProject(p.name)} />
        ))}
      </SidebarSection>
      {animations && <GuestList guest={animations} title="Animations" query={query} naming={folderNaming} onNamed={() => setFolderNaming(false)} onFolder={() => setFolderNaming(true)} />}
      {video.project && (
        <SidebarSection title="Footage" action={<button type="button" className="strip-btn" aria-label="Add footage" title="Add footage" onClick={addFootage}><Icon d={PLUS} /></button>}>
          {video.clips.length === 0 && (
            <li className="side-empty">
              <span>No footage yet.</span>
              <button type="button" className="btn" onClick={addFootage}>Add footage…</button>
            </li>
          )}
          {q && video.clips.length > 0 && shownClips.length === 0 && <li className="side-empty">No footage matches.</li>}
          {shownClips.map((c) => {
            const i = video.clips.indexOf(c);
            const len = video.lengthOf(c.name);
            const poster = c.kind === 'video' && len ? frame(c.name, Math.round(Math.min(len / 2, 1) * 4) / 4) : undefined;
            return (
              <li key={c.name} className="video-clip" draggable title={`${c.name}\nDrag into the timeline, or add it to the end`}
                onContextMenu={clipMenu(c.name)}
                onDragStart={(e) => { e.dataTransfer.setData(CLIP_TYPE, c.name); e.dataTransfer.effectAllowed = 'copy'; }}>
                <span className="video-clip-thumb" data-kind={c.kind} data-loading={c.kind === 'video' && !poster ? true : undefined} style={{ '--clip': CLIP_COLOURS[i % CLIP_COLOURS.length] } as CSSProperties} aria-hidden="true">{poster ? <img src={poster} alt="" draggable={false} /> : null}</span>
                <span className="video-clip-text">
                  <span className="video-clip-name">{c.name}</span>
                  <span className="video-clip-len">{len ? timecode(len) : c.kind === 'audio' ? 'Sound' : ''}</span>
                </span>
                <button type="button" className="strip-btn" aria-label={`Add ${c.name} to the cut`} title="Add to the end of the cut" onClick={() => addShot(c.name)}><Icon d={PLUS} /></button>
              </li>
            );
          })}
        </SidebarSection>
      )}
      {video.project && shownDrawn.length > 0 && (
        <SidebarSection title="Drawn in Paint">
          {shownDrawn.map((a) => <AnimationRow key={a.name} name={a.name} seconds={a.animation!} modified={a.modified} disabled={!video.cut.shots.length || (video.cut.overlays?.length ?? 0) >= MAX_OVERLAYS} onPut={() => putOver(paintClip(a.name))} />)}
        </SidebarSection>
      )}
      <input ref={files} type="file" hidden multiple accept="video/*,audio/*" onChange={(e) => { const got = [...(e.target.files ?? [])]; e.target.value = ''; if (got.length) void video.addFiles(got); }} />
      <FromMobius items={video.projects.filter((p) => changed?.has(p.name)).map((p) => ({ key: p.name, name: p.name, current: !onVideo && video.project === p.name, onOpen: () => openProject(p.name) }))} />
      <Menu menu={menu} onClose={() => setMenu(null)} />
    </AppSidebar>
  );
}

/** A sound's shape as thin bars: from its middle, or `up` from the foot. */
function WaveBars({ bars, className, up }: { bars: readonly number[]; className: string; up?: boolean }) {
  return (
    <svg className={className} viewBox={`0 0 ${bars.length * 3} 100`} preserveAspectRatio="none" aria-hidden="true" data-bars={bars.length}>
      {bars.map((h, i) => (up ? <rect key={i} x={i * 3} y={100 - Math.max(4, h * 96)} width={2} height={Math.max(4, h * 96)} /> : <rect key={i} x={i * 3} y={50 - Math.max(1, h * 46)} width={2} height={Math.max(2, h * 92)} />))}
    </svg>
  );
}

/** One shot in the timeline: its filmstrip, its title above it, and handles at its ends to trim it. */
function ShotBlock({ shot, index, width, wave, selected, playing, proposed, frame, onSelect, onPoint, onTrim, onDragStart, onMenu }: {
  shot: Shot; index: number; width: number; /** Its clip's sound, drawn along its foot. */ wave?: Wave | undefined; selected: boolean; playing: boolean; proposed: boolean;
  frame: (clip: string, t: number) => string | undefined;
  onSelect: () => void; /** Go to a point of its move (clip seconds). */ onPoint: (at: number) => void; onTrim: (edge: 'in' | 'out') => (e: ReactPointerEvent) => void; onDragStart: (e: DragEvent) => void;
  onMenu: (e: ReactMouseEvent) => void;
}) {
  const card = isCard(shot);
  const times = card ? [] : filmstrip(shot, width, FRAME_W);
  const heard = !card && audible(wave) ? waveBars(wave, shot.in, shot.out, Math.max(1, Math.floor(width / 3))) : [];
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      aria-label={`Shot ${index + 1}: ${shot.making ? 'to make' : card ? 'title card' : shot.clip}, ${timecode(shotLength(shot))}${shot.title ? `, titled ${shot.title}` : ''}`}
      className="video-shot"
      data-card={card || undefined}
      data-sound={heard.length > 0 || undefined}
      data-muted={shot.volume === 0 || undefined}
      data-proposed={proposed || undefined}
      data-draft={shot.draft || undefined}
      data-making={shot.making ? true : undefined}
      data-playing={playing || undefined}
      style={{ width }}
      draggable
      onDragStart={onDragStart}
      onClick={onSelect}
      onContextMenu={onMenu}
    >
      <span className="video-shot-film" aria-hidden="true" style={card ? { background: shot.card, color: cardInk(shot.card!) } : undefined}>
        {card && <span className="video-shot-card">{shot.title || (shot.making ? 'To make' : 'Title card')}</span>}
        {times.map((t, i) => { const src = frame(shot.clip, t); return <span key={i} className="video-shot-frame">{src ? <img src={src} alt="" draggable={false} style={{ filter: lookFilter(shot) }} /> : null}</span>; })}
      </span>
      {heard.length > 0 && <WaveBars className="video-shot-wave" bars={heard} up />}
      {selected && shot.points?.filter((p) => p.at >= shot.in && p.at <= shot.out).map((p) => <span key={p.at} className="video-shot-point" aria-hidden="true" title={`Move point at ${timecode(p.at)}`} style={{ left: `${((p.at - shot.in) / (shot.out - shot.in)) * 100}%` }} onClick={(e) => { e.stopPropagation(); onPoint(p.at); }} />)}
      {shot.title && !card && <span className="video-shot-title" aria-hidden="true">{shot.title}</span>}
      <span className="video-shot-label" aria-hidden="true"><span className="video-shot-num">{index + 1}</span>{width > 70 ? (card ? 'Title card' : shot.clip.replace(/\.[^.]+$/, '')) : ''}{shot.speed && shot.speed !== 1 ? <span className="video-shot-speed">{`${shot.speed}×`}</span> : null}{shot.volume === 0 ? <span className="video-shot-speed">Muted</span> : null}</span>
      {selected && <>
        <span className="video-trim" data-edge="in" title="Drag to trim the start" onPointerDown={onTrim('in')} />
        <span className="video-trim" data-edge="out" title="Drag to trim the end" onPointerDown={onTrim('out')} />
      </>}
    </button>
  );
}

/** The cut: a viewer that plays its shots in order, the shots as a timeline to trim, split and arrange, and the chosen shot's details. */
export function VideoEditor({ video, review, listPanels = [], onOpenVoice, onOpenPaint, onServices, onOpenScene }: { /** Opens the 3D scene a shot was made from. */ onOpenScene?: (path: string) => void; /** Settings, AI services: where a service that makes shots is connected. */ onServices?: () => void; /** Opens one of Paint's pictures there. */ onOpenPaint?: (name: string) => void; video: VideoState; review?: { conversation: string } | null; /** Opens Settings where who listens is chosen. */ onOpenVoice?: () => void; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[] }) {
  const player = useRef<HTMLVideoElement>(null);
  const musicPlayer = useRef<HTMLAudioElement>(null);
  const page = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement | null>(null);
  // The timeline is a panel that can be hidden and shown again: its width is watched on whichever element is there.
  const [stripEl, setStripEl] = useState<HTMLDivElement | null>(null);
  const stripRef = useCallback((el: HTMLDivElement | null) => { strip.current = el; setStripEl(el); }, []);
  const [index, setIndex] = useState(0);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  // A sound in the sounds lane, chosen to move, trim or make softer (a shot and a sound are not chosen at once).
  const [soundSel, setSoundSel] = useState<string | null>(null);
  useEffect(() => { if (selected) setSoundSel(null); }, [selected]);
  // A clip over the shots, in the lane above them, chosen the same way (one thing chosen at a time).
  const [overlaySel, setOverlaySel] = useState<string | null>(null);
  useEffect(() => { if (selected || soundSel) setOverlaySel(null); }, [selected, soundSel]);
  const [unplayable, setUnplayable] = useState(false);
  const [elsewhereNote, setElsewhereNote] = useState('');
  const [zoom, setZoom] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [width, setWidth] = useState(900);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [full, setFull] = useState(false);
  const [aspect, setAspect] = useState(16 / 9);
  const viewer = useRef<HTMLDivElement>(null);
  // Export: how far along (0 to 1) while the film is made, then where it was saved.
  const [exporting, setExporting] = useState<number | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  /** What the film just saved was made without, as it couldn't be read. */
  const [without, setWithout] = useState<string[]>([]);
  const [exportError, setExportError] = useState('');
  /** What the film just saved lacks, if anything. */
  const [exportMissed, setExportMissed] = useState('');
  const stopExport = useRef<AbortController | null>(null);
  const titleField = useRef<HTMLInputElement>(null);
  // The chosen shot's details: a tab in the right panel, before Mobius.
  const showTab = useShowPanelTab();
  // The new look's four ways to work on the film: each shows its own part of the Shot panel.
  const one = useOneBar();
  // Without a side bar (docs/design/apps-and-the-desk.md): what is chosen has a card beside the film, and the tools and
  // play stand over the timeline. The parts are pages of that card, after the first with what is used most.
  const foot = useNoSide();
  const [chosenPart, setPart] = useState<VideoPart>('quick');
  const part = !foot && chosenPart === 'quick' ? 'cut' : chosenPart;
  const inPart = (...parts: VideoPart[]) => !one || parts.includes(part);
  const beside = useInspector();
  // Make a shot and Words are in the card once they are asked for, until it is put away.
  const [asked, setAsked] = useState<'make-shot' | 'words' | null>(null), front = asked !== null && beside.open && beside.active === asked;
  const wasFront = useRef(false);
  useEffect(() => { if (wasFront.current && !beside.open) setAsked(null); wasFront.current = front; }, [front, beside.open]);
  const clipsInput = useRef<HTMLInputElement>(null);
  const frame = useFrames(video);
  const { cut } = video;
  const file = video.project ? `video/${video.project}/cut.json` : null;
  const { before, keep, discard } = useFileReview(review, file, video.base);
  const changed = useMemo(() => (before === undefined ? new Set<string>() : changedShots(before === null ? null : parseCut(before), cut)), [before, cut]);
  const total = cutLength(cut);
  // A film Mobius planned, shown over the timeline until it is made.
  const planned = useFilm(video.project);
  const spread = planned.plan?.state === 'plan' && !planned.making ? Math.max(total, planLength(planned.plan)) : total;
  const shot: Shot | undefined = cut.shots[index];
  // The words showing now, at the bottom of the picture.
  const captionNow = captionAt(cut, t);

  // Undo for the cut, as long as the project is open. Typing in a field or dragging a handle undoes as one.
  const history = useRef<History<Cut>>(emptyHistory());
  const [, setVersion] = useState(0);
  const edit = (next: Cut, tag = '') => {
    if (next === cut) return;
    history.current = recorded(history.current, cut, tag, Date.now());
    setVersion((v) => v + 1);
    video.change(next);
  };
  const undo = () => { const got = undone(history.current, live.current.cut); if (got) { history.current = got.history; setVersion((v) => v + 1); video.change(got.value); } };
  useGiven(video, (next) => edit(next));
  const redo = () => { const got = redone(history.current, live.current.cut); if (got) { history.current = got.history; setVersion((v) => v + 1); video.change(got.value); } };
  const live = useRef({ cut, project: video.project, undo, redo, index, cue: (_i: number, _c: number, _p: boolean) => undefined as void, paintBetween: () => undefined as void });
  live.current = { cut, project: video.project, undo, redo, index, cue: (i, c, p) => cue(i, c, p), paintBetween: () => paintBetween() };

  // Show a shot at a time in its clip.
  // A title card has no clip to play: a clock runs it, from `from` seconds into it at `at` (performance time).
  const cardClock = useRef<{ at: number; from: number } | null>(null);
  // One shot giving way to the next while playing: the last frame of the shot before, laid over the new one as its
  // transition has it. The clock runs once the new shot's own picture is there.
  const dissolveLayer = useRef<HTMLCanvasElement>(null);
  const between = useRef<{ was: HTMLCanvasElement; id: string; ready: boolean; spent: number; last: number } | null>(null);
  const endBetween = () => { between.current = null; if (dissolveLayer.current) dissolveLayer.current.style.opacity = '0'; };
  const paintBetween = () => {
    const b = between.current, layer = dissolveLayer.current, el = player.current, s = cut.shots[index];
    if (!b || !layer || !s) return;
    if (s.id !== b.id) return;
    const now = performance.now(), d = Math.min(s.dissolve ?? 0, shotLength(s)), w = layer.width, h = layer.height, g = layer.getContext('2d');
    if (b.ready) b.spent += (now - b.last) / 1000;
    b.last = now;
    if (!g || d <= 0 || b.spent >= d) { endBetween(); return; }
    try {
      if (b.ready) drawFrame(g, isCard(s) ? null : el, s, t - shotStart(cut, index), w, h, overlaysShown(), null, cut.background);
      drawBetween(g, s.between, 1 - b.spent / d, b.was, w, h);
      if (cut.bars) drawBars(g, w, h);
    } catch { endBetween(); }
  };
  const dissolveFrom = (i: number) => {
    const layer = dissolveLayer.current, el = player.current, was = cut.shots[i - 1], s = cut.shots[i];
    if (!layer || !el || !was || !s?.dissolve) return;
    const w = Math.max(2, Math.round(Math.min(1920, layer.clientWidth * devicePixelRatio))), h = Math.max(2, Math.round((w * layer.clientHeight) / Math.max(1, layer.clientWidth)));
    const still = document.createElement('canvas');
    still.width = layer.width = w; still.height = layer.height = h;
    const g = still.getContext('2d'), on = layer.getContext('2d');
    if (!g || !on) return;
    try { drawFrame(g, isCard(was) ? null : el, was, shotLength(was), w, h, undefined, null, cut.background); on.drawImage(still, 0, 0); if (cut.bars) drawBars(on, w, h); } catch { return; }
    between.current = { was: still, id: s.id, ready: isCard(s), spent: 0, last: performance.now() };
    layer.style.opacity = '1';
  };
  // Small pictures for the transitions and the titles to be drawn on.
  const pictures = useRef(new Map<string, HTMLImageElement>());
  const [, setSeen] = useState(0);
  // The bundled letters, read before the titles that use them are drawn.
  const styled = cut.shots.some((s) => s.titleStyle) || part === 'titles';
  useEffect(() => { if (styled) void titleFonts([{ titleStyle: 'cinema' } as Shot]).then(() => setSeen((n) => n + 1)); }, [styled]);
  const cue = (i: number, clipTime: number, play: boolean) => {
    const el = player.current;
    const s = cut.shots[i];
    if (!el || !s) return;
    // Playing on into a shot that dissolves in: the shot before shows over it for a moment. Anything else ends one.
    if (play && i === index + 1 && i > 0 && s.dissolve) dissolveFrom(i);
    else endBetween();
    setIndex(i);
    if (isCard(s)) {
      el.pause();
      cardClock.current = play ? { at: performance.now(), from: Math.max(0, clipTime - s.in) } : null;
      return;
    }
    cardClock.current = null;
    void video.playable(s.clip).then((src) => {
      const go = () => { el.currentTime = clipTime; el.addEventListener('seeked', () => { if (between.current?.id === s.id) { between.current.ready = true; between.current.last = performance.now(); } }, { once: true }); el.playbackRate = speedOf(s); el.volume = s.volume ?? 1; if (play) void el.play().catch(() => setPlaying(false)); };
      if (el.getAttribute('src') === src && el.readyState >= 1) { go(); return; }
      if (el.getAttribute('src') !== src) el.setAttribute('src', src);
      el.addEventListener('loadedmetadata', go, { once: true });
    });
  };
  useEffect(() => {
    setIndex(0); setT(0); setPlaying(false); setSelected(null); setSoundSel(null); setOverlaySel(null); player.current?.pause();
    history.current = emptyHistory();
    if (cut.shots[0]) cue(0, cut.shots[0].in, false);
  }, [video.project]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!playing && cut.shots.length > 0) { const at = locate(cut, Math.min(t, total)); if (at) cue(at.index, at.clipTime, false); } }, [cut]); // eslint-disable-line react-hooks/exhaustive-deps

  // A shot's speed and loudness change as they are set, without waiting for the next cue.
  useEffect(() => { const el = player.current; if (el && shot) { el.playbackRate = speedOf(shot); el.volume = shot.volume ?? 1; } }, [shot?.speed, shot?.volume, shot?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // While playing, the time follows every frame (the player's own updates come four times a second), so fades are smooth.
  useEffect(() => {
    if (!playing) return undefined;
    let raf = 0;
    const step = () => {
      const el = player.current; const now = live.current; const s = now.cut.shots[now.index];
      if (s && isCard(s)) {
        // A card's time is the clock's; at its end the next shot plays, or the film stops.
        const clock = cardClock.current;
        if (clock) {
          const dt = clock.from + (performance.now() - clock.at) / 1000;
          const len = shotLength(s);
          setT(shotStart(now.cut, now.index) + Math.min(dt, len));
          if (dt >= len) {
            if (now.index + 1 < now.cut.shots.length) now.cue(now.index + 1, now.cut.shots[now.index + 1]!.in, true);
            else { cardClock.current = null; setPlaying(false); }
          }
        }
      } else if (el && s) setT(shotStart(now.cut, now.index) + shotTimeAt(s, el.currentTime));
      live.current.paintBetween();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  // The music plays along with the film, at the film's time, softer at its end.
  useEffect(() => {
    const m = musicPlayer.current;
    if (!m) return;
    if (!cut.music || !playing) { m.pause(); return; }
    const want = m.duration > 0 ? t % m.duration : t;
    if (Math.abs(m.currentTime - want) > 0.3) m.currentTime = want;
    m.volume = Math.max(0, Math.min(1, musicGain(cut.music, t, total)));
    if (m.paused) void m.play().catch(() => undefined);
  }, [playing, t, cut.music, total]);
  // Sounds placed in the film: each its own player, kept in step with the film's time while it plays.
  const soundPlayers = useRef(new Map<string, HTMLAudioElement>());
  const [soundSrc, setSoundSrc] = useState<Record<string, string>>({});
  const drawnOf = useDrawn(cut.overlays);
  /** Every sound of the film: those in the lane, and the ones under drawings from Paint. */
  const heard = [...(cut.sounds ?? []), ...(cut.overlays ?? []).flatMap((v) => { const pic = drawnOf(v); return pic ? soundsUnder(v, pic).filter((a) => a.at < t + 2 && a.at + soundLength(a) > t - 1) : []; })];
  const soundClips = [...new Set((cut.sounds ?? []).map((a) => a.clip))].join('\n');
  useEffect(() => {
    let live = true;
    void Promise.all(soundClips.split('\n').filter(Boolean).map(async (c) => [c, await video.playable(c)] as const)).then((got) => { if (live) setSoundSrc(Object.fromEntries(got)); });
    return () => { live = false; };
  }, [soundClips, video.project]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each sound's shape, drawn in its block in the lane, as every editor shows audio.
  const waves = useWaves(video.project, [...new Set([...cut.shots.filter((s) => !isCard(s)).map((s) => s.clip), ...soundClips.split('\n').filter(Boolean), ...(foot && cut.music ? [cut.music.clip] : [])])]);
  useEffect(() => {
    for (const a of heard) {
      const el = soundPlayers.current.get(a.id);
      if (!el) continue;
      const want = playing ? soundTimeAt(a, t) : null;
      if (want === null) { if (!el.paused) el.pause(); continue; }
      if (el.paused || Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
      el.volume = a.volume;
      if (el.paused) void el.play().catch(() => undefined);
    }
  }, [playing, t, cut.sounds, cut.overlays]); // eslint-disable-line react-hooks/exhaustive-deps
  // The second picture track: each overlay its own (muted unless given a volume) player over the picture, kept to the
  // film's time; while stopped it shows the frame under the playhead, so scrubbing shows it too.
  const overlayPlayers = useRef(new Map<string, HTMLVideoElement>());
  const [overlaySrc, setOverlaySrc] = useState<Record<string, string>>({});
  const overlayClips = [...new Set((cut.overlays ?? []).map((v) => v.clip).filter((c) => !paintOf(c)))].join('\n');
  useEffect(() => {
    let live = true;
    void Promise.all(overlayClips.split('\n').filter(Boolean).map(async (c) => [c, await video.playable(c)] as const)).then((got) => { if (live) setOverlaySrc(Object.fromEntries(got)); });
    return () => { live = false; };
  }, [overlayClips, video.project]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    for (const v of cut.overlays ?? []) {
      const el = overlayPlayers.current.get(v.id);
      if (!el) continue;
      const want = overlayTimeAt(v, t);
      if (want === null) { if (!el.paused) el.pause(); continue; }
      el.volume = v.volume;
      el.muted = v.volume === 0;
      if (!playing) { if (!el.paused) el.pause(); if (Math.abs(el.currentTime - want) > 0.05) el.currentTime = want; continue; }
      if (el.paused || Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
      if (el.paused) void el.play().catch(() => undefined);
    }
  }, [playing, t, cut.overlays]);
  /** The overlays showing at the playhead with their players, for a still frame. */
  const overlaysShown = (): Over[] => (cut.overlays ?? []).flatMap((v): Over[] => { const at = overlayTimeAt(v, t), pic = drawnOf(v); if (pic && at !== null) return [{ pic, at, overlay: v }]; const el = overlayPlayers.current.get(v.id); return el && overlayTimeAt(v, t) !== null ? [{ el, overlay: v }] : []; });
  const [musicSrc, setMusicSrc] = useState('');
  useEffect(() => { if (cut.music) void video.playable(cut.music.clip).then(setMusicSrc); else setMusicSrc(''); }, [cut.music?.clip, video.project]); // eslint-disable-line react-hooks/exhaustive-deps
  const onTime = () => {
    const el = player.current;
    if (!el || !shot || isCard(shot)) return;
    setT(shotStart(cut, index) + shotTimeAt(shot, el.currentTime));
    // On to the next shot as it plays. Stopped at the end of one (to look at it, or at its last move point), it stays.
    if (playing && el.currentTime >= shot.out - 0.04) {
      if (index + 1 < cut.shots.length) cue(index + 1, cut.shots[index + 1]!.in, playing);
      else { el.pause(); setPlaying(false); }
    }
  };
  const toggle = () => {
    const el = player.current;
    if (!el || !shot) return;
    if (playing) { el.pause(); cardClock.current = null; setPlaying(false); return; }
    setPlaying(true);
    const at = t >= total - 0.05 ? { index: 0, clipTime: cut.shots[0]!.in } : locate(cut, t);
    if (at) cue(at.index, at.clipTime, true);
  };
  const seek = (to: number) => { const at = Math.max(0, Math.min(total, to)); const where = locate(cut, at); setT(at); if (where) cue(where.index, where.clipTime, playing); };
  const split = () => { const got = splitAt(cut, t); if (got) { edit(got.cut); setSelected(got.id); } };
  const remove = (id: string) => { edit(removeShot(cut, id)); setSelected(null); };
  const format = useMemo(() => exportFormat(recorderSupports), []);
  const exportFilm = async () => {
    if (!format || !video.project || exporting !== null) return;
    if (playing) { player.current?.pause(); setPlaying(false); }
    const stop = new AbortController();
    stopExport.current = stop;
    setExported(null); setExportError(''); setExportMissed(''); setExporting(0);
    await titleFonts(cut.shots);
    const project = video.project;
    let missed = '';
    try {
      // MP4 first; if this window's MP4 recorder fails part way, the film is made again as WebM.
      const left = new Set<string>();
      const { film, format: made } = await recordFilm(recorderSupports, (f, again) => { left.clear(); return renderCut(cut, video.playable, f, (done) => setExporting(done), stop.signal, (clip) => left.add(clip.startsWith('blob:') ? 'a sound of a drawing' : clipLabel(clip)), (what) => { missed = what; }, again); });
      const saved = await video.saveExport(exportName(project, made), await toBase64(film));
      if (!saved) throw new Error('Video is not available here.');
      if (isNotesFailure(saved)) throw new Error(saved.message);
      setWithout([...left]);
      setExported(saved.file);
      setExportMissed(missed);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setExportError(e instanceof Error ? e.message : String(e));
    } finally {
      stopExport.current = null;
      setExporting(null);
    }
  };
  useEffect(() => () => stopExport.current?.abort(), []);
  // Save still frame: the picture at the playhead as the film shows it (look, fade, title), as a PNG in Exports.
  const saveStill = async () => {
    const el = player.current;
    if (!el || !shot || !video.project || (el.videoWidth === 0 && !isCard(shot))) return;
    setExported(null); setExportError('');
    const size = el.videoWidth > 0 ? exportSize(el.videoWidth, el.videoHeight, shapeRatio(cut.shape), cut.size ?? 1080) : cardSize(shapeRatio(cut.shape), cut.size ?? 1080);
    const canvas = document.createElement('canvas');
    canvas.width = size.width; canvas.height = size.height;
    const g = canvas.getContext('2d');
    if (!g) return;
    drawFrame(g, isCard(shot) ? null : el, shot, t - shotStart(cut, index), size.width, size.height, overlaysShown(), null, cut.background);
    if (cut.bars) drawBars(g, size.width, size.height);
    if (captionNow) drawCaption(g, captionNow.text, size.width, size.height);
    try {
      const png = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('The frame could not be drawn.'))), 'image/png'));
      const saved = await video.saveExport(`${video.project} ${timecode(t).replace(':', '-')}.png`, await toBase64(png));
      if (!saved) throw new Error('Video is not available here.');
      if (isNotesFailure(saved)) throw new Error(saved.message);
      setExported(saved.file);
    } catch (e) { setExportError(e instanceof Error ? e.message : String(e)); }
  };
  useEffect(() => { stopExport.current?.abort(); setExported(null); setExportError(''); }, [video.project]);
  const duplicate = (id: string) => { const got = duplicateShot(cut, id); if (got) { edit(got.cut); setSelected(got.id); } };
  // Make a shot: one that arrives while the film is open is tried in it at once, unless another is being tried.
  const shots = useShots(video.project, (take, place) => { video.refresh(); void tryIt(take, place.after, place.like, true); });
  /** Make a shot is showing: choosing a shot then says where the new one goes, and leaves it open. */
  const making = useRef(false);
  const tryIt = async (take: ShotTake, after: string | null, like = false, arrived = false) => {
    if (!take.clip) return;
    const project = video.project, long = video.lengthOf(take.clip) || await video.playable(take.clip).then(lengthAt, () => 0);
    // The film can have changed, or another take be tried, while the clip was opened.
    const now = live.current.cut;
    if (live.current.project !== project || (arrived && draftOf(now))) return;
    const got = tryTake(now, take, after, like, long);
    if (!got) return;
    if (playing) { player.current?.pause(); setPlaying(false); }
    edit(got.cut);
    setSelected(got.id);
    setT(shotStart(got.cut, got.cut.shots.findIndex((x) => x.id === got.id)) + 0.01);
  };
  /** A newer finished shot of the same scene, put in the place of the one in the film. */
  const replaceFrom = async (id: string, take: ShotTake) => {
    if (!video.project || !take.from) return;
    const got = await window.mobius.scene?.takeTo?.(take.from.scene, take.id, video.project);
    if (!got?.ok || !got.take.clip) { video.setMessage(got && !got.ok ? got.message : 'The shot could not be brought here.'); return; }
    const clip = got.take.clip, now = live.current.cut;
    edit({ ...now, shots: now.shots.map((s) => (s.id === id ? { ...s, clip, in: Math.min(s.in, take.seconds), out: Math.min(s.out, take.seconds) } : s)) });
    void video.refresh();
  };
  const openMake = (from?: 'words' | 'join') => { if (from) shots.setForm({ from }); setAsked('make-shot'); showTab('make-shot'); afterPaint(() => page.current?.ownerDocument.querySelector<HTMLTextAreaElement>('.video-make-words')?.focus()); };
  const nameIt = (id: string) => { setSelected(id); setPart('titles'); showTab('shot'); afterPaint(() => titleField.current?.focus()); };
  // Full screen: the viewer with its transport, as QuickTime and iMovie play.
  const fullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void viewer.current?.requestFullscreen().catch(() => undefined);
  };
  useEffect(() => {
    const look = () => setFull(document.fullscreenElement !== null && document.fullscreenElement === viewer.current);
    document.addEventListener('fullscreenchange', look);
    return () => document.removeEventListener('fullscreenchange', look);
  }, []);
  /** A shot's right-click menu: the timeline's tools for that one shot, with their keys. */
  const shotMenu = (s: Shot, i: number) => (e: ReactMouseEvent) => {
    e.preventDefault();
    setSelected(s.id);
    const start = shotStart(cut, i);
    const inside = t > start && t < start + shotLength(s);
    setMenu({ x: e.clientX, y: e.clientY, label: `Shot ${i + 1}`, items: [
      { label: 'Split at the playhead', keys: 'S', disabled: !inside || splitAt(cut, t) === null, run: split },
      { label: 'Cut the pauses', disabled: isCard(s) || pauses.working !== null, run: () => { setExported(null); pauses.start(s.id); } },
      { action: 'rename', label: s.title ? 'Edit title' : 'Add title', run: () => nameIt(s.id) },
      { action: 'duplicate', keys: `${MOD()}D`, run: () => duplicate(s.id) },
      { label: 'Make a shot after this…', disabled: s.draft === true, run: () => openMake('words') },
      { label: 'Make a shot to the next…', disabled: s.draft === true || isCard(s) || !cut.shots[i + 1] || isCard(cut.shots[i + 1]!), run: () => openMake('join') },
      { label: 'Move earlier', disabled: i === 0, run: () => edit(moveShot(cut, s.id, i - 1)), separated: true },
      { label: 'Move later', disabled: i === cut.shots.length - 1, run: () => edit(moveShot(cut, s.id, i + 1)) },
      { action: 'delete', label: 'Remove shot', keys: 'Delete', danger: true, separated: true, run: () => remove(s.id) },
    ] });
  };
  /** The page a thing has its settings on; with a card beside what is chosen, it has them in the card already. */
  const partFor = (p: VideoPart) => { if (!foot) setPart(p); };
  const setShot = (id: string, tag: string, fn: (s: Shot) => void) => edit({ ...cut, shots: cut.shots.map((s) => { if (s.id !== id) return s; const n = { ...s }; fn(n); n.out = Math.max(n.in + 0.1, n.out); return n; }) }, `${tag}:${id}`);
  const playheadIn = (id: string) => cut.shots[index]?.id === id && player.current && !isCard(cut.shots[index]!) ? Math.round(player.current.currentTime * 100) / 100 : null;
  /** A title card after the chosen shot, else at the end; chosen, its title ready to type. */
  const addCard = () => {
    const at = selected ? cut.shots.findIndex((x) => x.id === selected) + 1 : cut.shots.length;
    const got = insertCard(cut, at > 0 ? at : cut.shots.length);
    // The playhead goes to the card, so the viewer shows it (the cut's change cues it there).
    if (playing) { player.current?.pause(); cardClock.current = null; setPlaying(false); }
    setT(shotStart(got.cut, got.cut.shots.findIndex((x) => x.id === got.id)) + 0.01);
    edit(got.cut);
    setSelected(got.id);
    setPart('titles');
    showTab('shot');
    afterPaint(() => { titleField.current?.focus(); titleField.current?.select(); });
  };

  // Keys, as in other editors: Space plays, arrows step a frame (a second with Shift), Up and Down go between edits.
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (!page.current?.isConnected || e.defaultPrevented || typing(e.target) || document.querySelector('[aria-modal="true"]') || stopExport.current) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key === 'y') { e.preventDefault(); redo(); return; }
    const sel = selected && cut.shots.find((s) => s.id === selected);
    if (mod && (e.key === 'd' || e.key === 'D') && !e.shiftKey) { if (sel) { e.preventDefault(); duplicate(sel.id); } return; }
    if (mod || e.altKey) return;
    if (e.key === ' ' || e.key === 'k') { if (e.target instanceof HTMLButtonElement && e.key === ' ') return; e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); seek(t + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : 1 / FPS)); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const to = nextEdit(cut, t, e.key === 'ArrowDown' ? 1 : -1); if (to !== null) seek(to); }
    else if (e.key === 'Home') { e.preventDefault(); seek(0); }
    else if (e.key === 'End') { e.preventDefault(); seek(total); }
    else if (e.key === 's' || e.key === 'S') { e.preventDefault(); split(); }
    else if (e.key === 't' || e.key === 'T') { e.preventDefault(); addCard(); }
    else if (e.key === 'f' || e.key === 'F') { if (shot) { e.preventDefault(); fullScreen(); } }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); remove(sel.id); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && soundSel) { e.preventDefault(); edit(removeSound(cut, soundSel)); setSoundSel(null); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && overlaySel) { e.preventDefault(); edit(removeOverlay(cut, overlaySel)); setOverlaySel(null); }
    else if ((e.key === 'i' || e.key === 'o') && sel) { const at = playheadIn(sel.id); if (at !== null) { e.preventDefault(); setShot(sel.id, e.key, (s) => { if (e.key === 'i') s.in = at; else s.out = at; }); } }
    else if (e.key === 'Escape' && sel) setSelected(null);
    else if (e.key === 'Escape' && soundSel) setSoundSel(null);
    else if (e.key === 'Escape' && overlaySel) setOverlaySel(null);
    else if (e.key === 'Escape' && foot && captionSel) setCaptionSel(null);
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', down);
    const stopUndo = onCommand('undo', () => { if (page.current?.isConnected) live.current.undo(); });
    const stopRedo = onCommand('redo', () => { if (page.current?.isConnected) live.current.redo(); });
    return () => { window.removeEventListener('keydown', down); stopUndo(); stopRedo(); };
  }, []);

  // The timeline fits the cut until zoomed.
  useEffect(() => {
    const el = stripEl;
    if (!el) return;
    const look = () => setWidth(el.clientWidth);
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    // Ctrl and the wheel zoom the timeline, as in every editor.
    const wheel = (e: WheelEvent) => { if (!(e.ctrlKey || e.metaKey) || !e.deltaY) return; e.preventDefault(); zoomBy.current(Math.exp(-e.deltaY / 400)); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { watch.disconnect(); el.removeEventListener('wheel', wheel); };
  }, [stripEl]);
  const fit = spread > 0 ? Math.max(14, Math.min(160, (width - 32) / spread)) : 40;
  const pxPerSec = zoom ?? fit;
  const zoomBy = useRef<(by: number) => void>(() => undefined);
  zoomBy.current = (by) => setZoom(Math.min(240, Math.max(10, pxPerSec * by)));

  // Scrubbing: the ruler, or the playhead itself.
  const scrub = useRef(false);
  const timeAt = (clientX: number) => { const box = strip.current?.querySelector('.video-track')?.getBoundingClientRect(); return box ? (clientX - box.left) / pxPerSec : 0; };
  const scrubDown = (e: ReactPointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    scrub.current = true;
    if (playing) { player.current?.pause(); setPlaying(false); }
    seek(timeAt(e.clientX));
  };
  const scrubMove = (e: ReactPointerEvent) => { if (scrub.current) seek(timeAt(e.clientX)); };
  const scrubUp = () => { scrub.current = false; };

  // Trimming: a handle drags one end of the chosen shot.
  const trimming = useRef<{ id: string; edge: 'in' | 'out'; x: number; start: Cut; from: number; tag: string } | null>(null);
  const trimDown = (id: string) => (edge: 'in' | 'out') => (e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const s = cut.shots.find((x) => x.id === id);
    if (!s) return;
    trimming.current = { id, edge, x: e.clientX, start: cut, from: edge === 'in' ? s.in : s.out, tag: `trim-${Date.now()}` };
  };
  const trimMove = (e: ReactPointerEvent) => {
    const d = trimming.current;
    if (!d) return;
    const s = d.start.shots.find((x) => x.id === d.id);
    if (!s) return;
    edit(trimShot(d.start, d.id, d.edge, d.from + ((e.clientX - d.x) / pxPerSec) * speedOf(s), isCard(s) ? s.in + MAX_CARD : video.lengthOf(s.clip)), d.tag);
  };
  const trimUp = () => { trimming.current = null; };

  // Sounds: dragged along the lane to start earlier or later, or by an end to trim.
  const soundDrag = useRef<{ id: string; edge: 'move' | 'in' | 'out'; x: number; start: Cut; from: Sound; tag: string } | null>(null);
  const soundDown = (a: Sound, edge: 'move' | 'in' | 'out') => (e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSoundSel(a.id); setSelected(null);
    soundDrag.current = { id: a.id, edge, x: e.clientX, start: cut, from: a, tag: `sound-${Date.now()}` };
  };
  const soundMove = (e: ReactPointerEvent) => {
    const d = soundDrag.current;
    if (!d) return;
    const dt = (e.clientX - d.x) / pxPerSec;
    if (Math.abs(e.clientX - d.x) < 2) return;
    const patch = d.edge === 'move' ? { at: d.from.at + dt } : d.edge === 'in' ? { in: d.from.in + dt, at: d.from.at + Math.max(-d.from.in, Math.min(dt, soundLength(d.from) - 0.1)) } : { out: d.from.out + dt };
    edit(changeSound(d.start, d.id, patch, video.lengthOf(d.from.clip)), d.tag);
  };
  const soundUp = () => { soundDrag.current = null; };
  // Overlays: dragged along their lane the same way.
  const overlayDrag = useRef<{ id: string; edge: 'move' | 'in' | 'out'; x: number; start: Cut; from: Overlay; tag: string } | null>(null);
  const overlayDown = (v: Overlay, edge: 'move' | 'in' | 'out') => (e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSelected(null); setSoundSel(null); setOverlaySel(v.id);
    overlayDrag.current = { id: v.id, edge, x: e.clientX, start: cut, from: v, tag: `overlay-${Date.now()}` };
  };
  const overlayMove = (e: ReactPointerEvent) => {
    const d = overlayDrag.current;
    if (!d || Math.abs(e.clientX - d.x) < 2) return;
    const dt = (e.clientX - d.x) / pxPerSec;
    const patch = d.edge === 'move' ? { at: d.from.at + dt } : d.edge === 'in' ? { in: d.from.in + dt, at: d.from.at + Math.max(-d.from.in, Math.min(dt, overlayLength(d.from) - 0.1)) } : { out: d.from.out + dt };
    edit(changeOverlay(d.start, d.id, patch, d.from.loop ? undefined : video.lengthOf(d.from.clip)), d.tag);
  };
  const overlayUp = () => { overlayDrag.current = null; };

  /** A clip put over the shots at `at`, chosen: a drawing falls on them with a shadow. */
  const putOverlay = (clip: string, at = t) => { const got = addOverlay(cut, clip, at, video.lengthOf(clip), 'full', video.drawnAs(clip)); if (got) { edit(got.cut); setSelected(null); setSoundSel(null); setOverlaySel(got.id); partFor('cut'); } };
  useEffect(() => { video.playhead.current = t; video.place.current = putOverlay; return () => { video.place.current = null; }; });

  // Dragging: shots to rearrange, clips from Footage to add, files from outside to bring in.
  const dragOver = (e: DragEvent) => {
    const types = [...e.dataTransfer.types];
    if (types.includes(OVER_TYPE)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; return; }
    if (!types.includes(CLIP_TYPE) && !types.includes(SHOT_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = types.includes(SHOT_TYPE) ? 'move' : 'copy';
    setDropAt(dropIndex(cut, timeAt(e.clientX) * pxPerSec, pxPerSec));
  };
  const dropOnTimeline = (e: DragEvent) => {
    const at = dropIndex(cut, timeAt(e.clientX) * pxPerSec, pxPerSec);
    setDropAt(null);
    const over = e.dataTransfer.getData(OVER_TYPE);
    if (over) { e.preventDefault(); e.stopPropagation(); putOverlay(over, timeAt(e.clientX)); return; }
    const clip = e.dataTransfer.getData(CLIP_TYPE);
    const id = e.dataTransfer.getData(SHOT_TYPE);
    if (!clip && !id) return;
    e.preventDefault();
    e.stopPropagation();
    if (clip) edit(insertClip(cut, clip, video.lengthOf(clip), at));
    else { const from = cut.shots.findIndex((s) => s.id === id); edit(moveShot(cut, id, from >= 0 && from < at ? at - 1 : at)); }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const files = [...e.dataTransfer.files].filter((f) => /^(video|audio)\//.test(f.type));
    if (files.length) void video.addFiles(files);
  };

  // The chosen caption and the .srt picker. Here, as no hook may come after the returns below: with a project opening
  // after the app, React would stop and leave the window blank.
  const [captionSel, setCaptionSel] = useState<string | null>(null);
  const srtInput = useRef<HTMLInputElement>(null);
  const writer = useCaptionWriter(video.project, live, (captions) => { edit(withCaptions(live.current.cut, captions)); setCaptionSel(null); });
  // Cut the pauses: the pieces start where they were, with the quiet gone from between them, and close up.
  const closing = useRef<(() => void) | null>(null);
  const closeWith = (next: Cut, pieces: readonly Piece[]) => {
    const track = strip.current?.querySelector<HTMLElement>('.video-track');
    const were = filmPlaces(track, live.current.cut);
    closing.current = () => closeUp(track, next, pieces, were);
    if (playing) { player.current?.pause(); cardClock.current = null; setPlaying(false); }
    setT(movedTo(pieces, next, t));
    edit(next);
  };
  const pauses = usePauseCutter(video.project, live, closeWith);
  // The film as its words: a phrase taken out goes the same way, and one put back is where the film goes to.
  const film = useFilmWords(video.project, live);
  // A voice spoken over the film while it plays, kept as a sound from where it began.
  const voiceFrom = useRef(0);
  const voice = useVoiceOver(video.project, () => { voiceFrom.current = t; setExportError(''); if (!playing && cut.shots.length > 0) toggle(); }, (project, clip, seconds) => {
    if (live.current.project !== project) return;
    void video.refresh();
    player.current?.pause(); cardClock.current = null; setPlaying(false);
    const got = addSound(live.current.cut, clip, voiceFrom.current, seconds);
    if (got) { edit(got.cut); setSelected(null); setSoundSel(got.id); } else video.setMessage(`The film has as many sounds as it can hold. ${clip} is in the project.`);
  }, (why) => video.setMessage(why));
  useLayoutEffect(() => { closing.current?.(); closing.current = null; }, [cut]);
  // Once the film has changed again, its Undo would take back something else.
  const pausesCut = pauses.said?.cut;
  useEffect(() => { if (pausesCut && cut !== pausesCut) pauses.forget(); }, [cut]); // eslint-disable-line react-hooks/exhaustive-deps
  // The picture held in the viewer to place it (a shot's own move).
  const grab = useRef<{ x: number; y: number; from: Framing; moved: boolean } | null>(null);
  const grabbed = useRef(false);
  if (!video.available) return <PanelLayout app="video" panels={listPanels}><section className="video-page empty" aria-label="Video"><EmptyState app="video" title="Video is not available here" /></section></PanelLayout>;
  if (!video.project) return <PanelLayout app="video" panels={listPanels}><section className="video-page empty" aria-label="Video"><EmptyState app="video" label="No project open" title={video.projects.length ? 'No project open' : 'No projects yet'} line="A project is a folder of clips and its cut. The clips are never changed." action={{ label: 'New project', run: () => void video.createProject('Project') }} /></section></PanelLayout>;
  const sel = cut.shots.find((s) => s.id === selected) ?? null;
  const selIndex = sel ? cut.shots.indexOf(sel) : -1;
  const selSound = !sel ? (cut.sounds ?? []).find((a) => a.id === soundSel) ?? null : null;
  const selOverlay = !sel && !selSound ? (cut.overlays ?? []).find((v) => v.id === overlaySel) ?? null : null;
  const pictureClips = video.clips.filter((c) => c.kind === 'video');
  const drawnSel = selOverlay ? paintOf(selOverlay.clip) : null;
  const overlayDetails = selOverlay && (
    <>
      <header className="video-inspector-head"><h2 data-own-name>{drawnSel ?? 'Over the shots'}</h2><span title={selOverlay.clip}>{drawnSel ? 'Drawn in Paint' : selOverlay.clip}</span></header>
      {drawnSel && <DrawnDetails overlay={selOverlay} pic={drawnOf(selOverlay)} onOpen={onOpenPaint && (() => onOpenPaint(drawnSel))}
        onChange={(patch, tag) => { const long = video.lengthOf(selOverlay.clip); const next = changeDrawn(cut, selOverlay.id, patch);
          // Played once it ends with its last drawing, so what looping had added goes.
          edit(patch.loop === false && long ? changeOverlay(next, selOverlay.id, { out: Math.min(selOverlay.out, Math.max(long, selOverlay.in + 0.1)) }) : next, tag); }} />}
      <section className="video-group" aria-label="Timing">
        <h3>Timing</h3>
        <div className="video-fields">
          <label className="video-field"><span>Starts at</span>
            <input type="number" className="video-text" aria-label="Starts at (seconds)" min={0} step={0.1} value={selOverlay.at} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) edit(changeOverlay(cut, selOverlay.id, { at: v }), 'overlay-at'); }} />
          </label>
          <label className="video-field"><span>Shows for</span>
            <input type="number" className="video-text" aria-label="Shows for (seconds)" min={0.1} step={0.1} value={Math.round(overlayLength(selOverlay) * 100) / 100} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) edit(changeOverlay(cut, selOverlay.id, { out: selOverlay.in + v }, selOverlay.loop ? undefined : video.lengthOf(selOverlay.clip)), 'overlay-length'); }} />
          </label>
        </div>
        <button type="button" className="btn" title="Start it where the playhead is" onClick={() => edit(changeOverlay(cut, selOverlay.id, { at: t }))}>Start at the playhead</button>
      </section>
      {!drawnSel && <><section className="video-group" aria-label="Place">
        <h3>Place</h3>
        <div className="video-looks" role="radiogroup" aria-label="Place">
          {PLACES.map((p) => <button key={p.id} type="button" role="radio" aria-checked={selOverlay.place === p.id} className="video-look" onClick={() => edit(changeOverlay(cut, selOverlay.id, { place: p.id }))}>{p.name}</button>)}
        </div>
        <p className="video-note">{selOverlay.place === 'full' ? 'A cutaway: it covers the shot while it shows, and the shot goes on underneath.' : 'Picture in picture: small in its corner, over the shot.'}</p>
      </section>
</>}
      {(!drawnSel || !!drawnOf(selOverlay)?.sounds.length) && <>      <section className="video-group" aria-label="Its sound">
        <h3>Its sound</h3>
        <label className="video-field video-slider"><span>Volume</span>
          <VideoRange aria-label="Overlay volume" min={0} max={100} step={5} value={Math.round(selOverlay.volume * 100)} onChange={(e) => edit(changeOverlay(cut, selOverlay.id, { volume: Number(e.target.value) / 100 }), 'overlay-volume')} />
          <output>{selOverlay.volume ? `${Math.round(selOverlay.volume * 100)}%` : 'Silent'}</output>
        </label>
      </section></>}
      <button type="button" className="video-remove" onClick={() => { edit(removeOverlay(cut, selOverlay.id)); setOverlaySel(null); }}>Remove from over the shots</button>
    </>
  );
  const audioClips = video.clips.filter((c) => c.kind === 'audio');
  // Captions: written here at the playhead, or read in from an .srt, and saved out as one beside the film.
  const captionHere = () => {
    const got = addCaption(cut, t, '');
    // Drawn now, not at the next frame, so the first letters typed after the click land in it.
    flushSync(() => { edit(got.cut); setCaptionSel(got.id); setPart('titles'); setSoundSel(null); setOverlaySel(null); showTab('shot'); });
    document.querySelector<HTMLTextAreaElement>(`[data-caption-text="${got.id}"]`)?.focus();
  };
  const readSrt = async (file: File) => {
    const found = parseSrt(await file.text());
    if (!found.length) { setExportError(`${file.name} has no captions Mobius can read (an .srt or .vtt file).`); return; }
    setExportError('');
    edit(withCaptions(cut, found));
  };
  const saveSrt = async () => {
    if (!video.project || !cut.captions?.length) return;
    const bytes = new TextEncoder().encode(toSrt(cut.captions));
    const saved = await video.saveExport(`${video.project}.srt`, await toBase64(new Blob([bytes], { type: 'application/x-subrip' })));
    if (saved && !isNotesFailure(saved)) setExported(saved.file);
    else setExportError(saved && isNotesFailure(saved) ? saved.message : 'Video is not available here.');
  };
  const putSound = (clip: string) => { const got = addSound(cut, clip, t, video.lengthOf(clip)); if (got) { edit(got.cut); setSelected(null); setSoundSel(got.id); partFor('sound'); } };
  const soundDetails = selSound && (
    <>
      <header className="video-inspector-head"><h2 data-own-name>Sound</h2><span title={selSound.clip}>{selSound.clip}</span></header>
      <section className="video-group" aria-label="Timing">
        <h3>Timing</h3>
        <div className="video-fields">
          <label className="video-field"><span>Starts at</span>
            <input type="number" className="video-text" aria-label="Starts at (seconds)" min={0} step={0.1} value={selSound.at} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) edit(changeSound(cut, selSound.id, { at: v }), 'sound-at'); }} />
          </label>
          <label className="video-field"><span>Plays for</span>
            <input type="number" className="video-text" aria-label="Plays for (seconds)" min={0.1} step={0.1} value={Math.round(soundLength(selSound) * 100) / 100} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) edit(changeSound(cut, selSound.id, { out: selSound.in + v }, video.lengthOf(selSound.clip)), 'sound-length'); }} />
          </label>
        </div>
        <button type="button" className="btn" title="Start the sound where the playhead is" onClick={() => edit(changeSound(cut, selSound.id, { at: t }))}>Start at the playhead</button>
      </section>
      <section className="video-group" aria-label="Sound volume">
        <h3>Volume</h3>
        <label className="video-field video-slider"><span>Volume</span>
          <VideoRange aria-label="Sound volume" min={0} max={100} step={5} value={Math.round(selSound.volume * 100)} onChange={(e) => edit(changeSound(cut, selSound.id, { volume: Number(e.target.value) / 100 }), 'sound-volume')} />
          <output>{`${Math.round(selSound.volume * 100)}%`}</output>
        </label>
      </section>
      <button type="button" className="video-remove" onClick={() => { edit(removeSound(cut, selSound.id)); setSoundSel(null); }}>Remove sound</button>
    </>
  );
  // The chosen shot's own move: the picture is framed at the playhead, by the sliders or by hand in the viewer.
  const seekPoint = (i: number, at: number) => { const s = cut.shots[i]!; seek(shotStart(cut, i) + Math.max(0, Math.min(shotLength(s) - 0.02, shotTimeAt(s, at)))); };
  const pointTime = sel?.points && selIndex === index ? clipTimeAt(sel, t - shotStart(cut, selIndex)) : null;
  const framing = sel?.points && pointTime !== null ? framingAt(sel.points, pointTime) : null;
  const point = sel?.points && pointTime !== null ? pointNear(sel.points, pointTime) : null;
  const reframe = (change: Partial<Framing>) => { if (sel && pointTime !== null) setShot(sel.id, `points-${Math.round(pointTime * 10)}`, (s) => { s.points = setFraming(s.points ?? [], pointTime, change); }); };
  const framingHands = framing && !playing ? {
    onPointerDown: (e: ReactPointerEvent<HTMLVideoElement>) => { if (e.button !== 0) return; grab.current = { x: e.clientX, y: e.clientY, from: framing, moved: false }; grabbed.current = false; e.currentTarget.setPointerCapture(e.pointerId); },
    onPointerMove: (e: ReactPointerEvent<HTMLVideoElement>) => {
      // Its place before it is zoomed and moved: the whole frame, or what of it stands on a background.
      const g = grab.current, box = { width: e.currentTarget.offsetWidth, height: e.currentTarget.offsetHeight };
      if (!g || !box.width || !box.height) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.moved && Math.hypot(dx, dy) < 4) return;
      g.moved = true;
      grabbed.current = true;
      reframe({ x: g.from.x - dx / box.width / g.from.zoom, y: g.from.y - dy / box.height / g.from.zoom });
    },
    onPointerUp: () => { grab.current = null; },
    onPointerCancel: () => { grab.current = null; },
    onWheel: (e: ReactWheelEvent<HTMLVideoElement>) => { if (e.deltaY) reframe({ zoom: framing.zoom * Math.exp(-e.deltaY / 600) }); },
  } : {};
  // The chosen shot's own picture, for its looks and moves to be seen on.
  const stillOf = (s: Shot) => frame(s.clip, Math.round(((s.in + s.out) / 2) * 4) / 4);
  const still = sel && !isCard(sel) && (part === 'look' || part === 'titles') ? stillOf(sel) : undefined;
  const others = sel && !isCard(sel) && inPart('look') ? cut.shots.flatMap((s, i) => (s.id === sel.id || isCard(s) ? [] : [{ name: `Shot ${i + 1}`, shot: s, still: stillOf(s) }])) : [];
  const pictured = (src: string | undefined): HTMLImageElement | null => {
    if (!src) return null;
    let img = pictures.current.get(src);
    if (!img) { img = new Image(); img.onload = () => setSeen((n) => n + 1); img.src = src; pictures.current.set(src, img); }
    return img.complete && img.naturalWidth > 0 ? img : null;
  };
  const small = (s: Shot, w: number, h: number): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d')!, img = isCard(s) ? null : pictured(stillOf(s));
    g.fillStyle = s.card ?? '#000';
    g.fillRect(0, 0, w, h);
    if (img) { const k = Math.max(w / img.naturalWidth, h / img.naturalHeight), iw = img.naturalWidth * k, ih = img.naturalHeight * k; g.filter = lookFilter(s); g.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih); g.filter = 'none'; }
    return c;
  };
  const madeFrom = sel && !isCard(sel) ? shots.madeFrom(sel.clip) : undefined;
  const shotLabel = (i: number) => `Shot ${i + 1}`;
  const cardDetails = sel && isCard(sel) && (
            <section className="video-group" aria-label="Card">
              <h3>Card</h3>
              <div className="video-card-colours" role="radiogroup" aria-label="Card color">
                {CARD_COLOURS.map((c) => <button key={c.value} type="button" role="radio" className="video-card-colour" aria-checked={sel.card === c.value} aria-label={c.name} title={c.name} style={{ background: c.value }} onClick={() => setShot(sel.id, 'card', (x) => { x.card = c.value; })} />)}
              </div>
              <div className="video-fields">
                <TimeField key={`len-${sel.id}`} label="Length" value={sel.out - sel.in} title={`How long the card shows: 0:03.0, or seconds (up to ${MAX_CARD})`} onCommit={(v) => setShot(sel.id, 'length', (x) => { x.out = Math.round((x.in + Math.min(MAX_CARD, Math.max(0.5, v))) * 100) / 100; })} />
              </div>
            </section>
  );
  const partHead = <header className="video-inspector-head" data-page><button type="button" className="strip-btn" aria-label="Back to the shot" title="Back" onClick={() => setPart('quick')}><Icon d="M12.5 4.5 7 10l5.5 5.5" /></button><h2>{PARTS.find((p) => p.id === part)?.label}</h2></header>;
  /** The film's own settings: with no side bar they are all in one card, when nothing is chosen. */
  const inFilm = (p: VideoPart) => inPart(p) || (foot && !sel && part === 'quick');
  const inspector = (
    <section className="video-inspector" aria-label="Shot">
      {sel ? (
        <>
          {foot && part !== 'quick' ? partHead : <header className="video-inspector-head" data-quick={foot || undefined}>
            <h2 data-own-name>{shotLabel(selIndex)}</h2>
            <span title={sel.clip}>{foot ? `${(Math.round(shotLength(sel) * 10) / 10).toString()} seconds, ${isCard(sel) ? 'title card' : sel.clip.replace(/\.[^.]+$/, '')}` : isCard(sel) ? 'Title card' : sel.clip}</span>
          </header>}
          {foot && part === 'quick' && <VideoShotQuick cut={cut} index={selIndex} set={(tag, change) => setShot(sel.id, tag, change)} setNext={(tag, change) => setShot(cut.shots[selIndex + 1]!.id, tag, change)} onPart={setPart} card={cardDetails} />}
          {inPart('cut', 'titles') && cardDetails}
          {!isCard(sel) && <>
          {inPart('cut') && madeFrom && <section className="video-group" aria-label="Made by Mobius">
            <h3>Made by Mobius</h3>
            {madeFrom.words && <p className="video-note">{madeFrom.words}</p>}
            <p className="video-note">{`${madeFrom.label}${typeof madeFrom.cost === 'number' ? `, ${money(madeFrom.cost)}` : ''}`}</p>
            {madeFrom.from && <FromScene key={sel.id} take={madeFrom} onOpen={onOpenScene} onUse={(take) => void replaceFrom(sel.id, take)} />}
          </section>}
          {inPart('cut') && <section className="video-group" aria-label="Trim">
            <h3>Trim</h3>
            <div className="video-fields">
              <TimeField key={`in-${sel.id}`} label="In" value={sel.in} title="Where the shot starts in its clip: 0:02.5, or seconds" onCommit={(v) => setShot(sel.id, 'in', (s) => { s.in = Math.max(0, Math.min(v, s.out - 0.1)); })} />
              <TimeField key={`out-${sel.id}`} label="Out" value={sel.out} title="Where the shot ends in its clip: 0:06.0, or seconds" onCommit={(v) => setShot(sel.id, 'out', (s) => { s.out = Math.min(video.lengthOf(s.clip) || Infinity, v); })} />
            </div>
            <div className="video-pair">
              <button type="button" className="btn" disabled={playheadIn(sel.id) === null} title="Start the shot at the playhead (I)" onClick={() => { const at = playheadIn(sel.id); if (at !== null) setShot(sel.id, 'in', (s) => { s.in = at; }); }}>Start here</button>
              <button type="button" className="btn" disabled={playheadIn(sel.id) === null} title="End the shot at the playhead (O)" onClick={() => { const at = playheadIn(sel.id); if (at !== null) setShot(sel.id, 'out', (s) => { s.out = at; }); }}>End here</button>
            </div>
            <p className="video-note">{`${timecode(shotLength(sel))} of ${video.lengthOf(sel.clip) ? timecode(video.lengthOf(sel.clip)!) : 'the clip'}`}</p>
          </section>}
          {inPart('cut', 'sound') && <section className="video-group" aria-label={!one ? 'Speed and sound' : part === 'cut' ? 'Speed' : 'Shot volume'}>
            <h3>{!one ? 'Speed and sound' : part === 'cut' ? 'Speed' : 'This shot'}</h3>
            <div className="video-fields">
              {inPart('cut') && <label className="video-field"><span>Speed</span>
                <select aria-label="Speed" value={speedOf(sel)} onChange={(e) => setShot(sel.id, 'speed', (s) => { const v = Number(e.target.value); if (v === 1) delete s.speed; else s.speed = v; })}>
                  {SPEEDS.map((v) => <option key={v} value={v}>{`${v}×`}</option>)}
                </select>
              </label>}
              {inPart('sound') && <label className="video-field video-slider"><span>Volume</span>
                <VideoRange aria-label="Volume" min={0} max={100} step={5} value={Math.round((sel.volume ?? 1) * 100)} onChange={(e) => setShot(sel.id, 'volume', (s) => { const v = Number(e.target.value) / 100; if (v === 1) delete s.volume; else s.volume = v; })} />
                <output>{sel.volume === 0 ? 'Muted' : `${Math.round((sel.volume ?? 1) * 100)}%`}</output>
              </label>}
            </div>
          </section>}
          {inPart('look') && <VideoColour key={sel.id} shot={sel} still={still} others={others} set={(tag, change) => setShot(sel.id, tag, change)}
            every={others.length > 0 ? () => edit({ ...cut, shots: cut.shots.map((s) => { if (isCard(s) || s.id === sel.id) return s; const { look: _l, adjust: _a, grade: _g, ...rest } = s; return { ...rest, ...(sel.look ? { look: sel.look } : {}), ...(sel.adjust ? { adjust: sel.adjust } : {}), ...(sel.grade ? { grade: sel.grade } : {}) }; }) }) : null} />}
          {inPart('look') && <section className="video-group" aria-label="Move">
            <h3>Move</h3>
            <div className="video-looks" role="radiogroup" aria-label="Move">
              {MOVES.map((m) => <button key={m.id} type="button" role="radio" aria-checked={!sel.points && (sel.move ?? '') === m.id} className="video-look" data-picture={still ? true : undefined} data-move={m.id || 'none'} style={still ? { '--still': `url(${still})`, '--look': lookFilter(sel) } as CSSProperties : undefined} onClick={() => setShot(sel.id, 'move', (s) => { delete s.points; if (m.id) s.move = m.id as Move; else delete s.move; })}>{m.name}</button>)}
              <button type="button" role="radio" aria-checked={Boolean(sel.points)} className="video-look" data-picture={still ? true : undefined} data-move="own" style={still ? { '--still': `url(${still})`, '--look': lookFilter(sel) } as CSSProperties : undefined} onClick={() => { if (!sel.points) setShot(sel.id, 'move', (s) => { s.points = moveToPoints(s); delete s.move; }); }}>Your own</button>
            </div>
            {!sel.points && <p className="video-note">A slow push or pan over the shot, eased at both ends.</p>}
            {sel.points && <>
              <p className="video-note">{framing ? 'Go to a moment, then zoom and place the picture. It glides from point to point. In the viewer, scroll to zoom and drag to move.' : 'Put the playhead in this shot to place the picture.'}</p>
              {([['zoom', 'Zoom', 1, MAX_ZOOM], ['x', 'Left to right', 0, 1], ['y', 'Top to bottom', 0, 1]] as const).map(([k, label, lo, hi]) => {
                const v = framing?.[k] ?? (k === 'zoom' ? 1 : 0.5);
                // How far across the picture can go at this zoom is the slider's whole length.
                const half = 0.5 / (framing?.zoom ?? 1);
                const share = half >= 0.5 ? 0.5 : (v - half) / (1 - 2 * half);
                return (
                  <label key={k} className="video-field video-slider"><span>{label}</span>
                    <VideoRange aria-label={k === 'zoom' ? 'Picture zoom' : label} min={lo} max={hi} step={0.01} value={k === 'zoom' ? v : share} disabled={!framing || (k !== 'zoom' && half >= 0.5)}
                      onChange={(e) => { const n = Number(e.target.value); reframe({ [k]: k === 'zoom' ? n : half + n * (1 - 2 * half) }); }} />
                    <output>{`${Math.round((k === 'zoom' ? v : share) * 100)}%`}</output>
                  </label>
                );
              })}
              <div className="video-points" role="group" aria-label="Points">
                {sel.points.filter((p) => p.at >= sel.in && p.at <= sel.out).map((p) => <button key={p.at} type="button" className="video-look" aria-pressed={point === p} title="Go to this point" onClick={() => seekPoint(selIndex, p.at)}>{timecode(shotTimeAt(sel, p.at))}</button>)}
              </div>
              <button type="button" className="btn" disabled={!framing} onClick={() => { if (!point) { reframe({}); return; } setShot(sel.id, 'point-remove', (s) => { const left = (s.points ?? []).filter((p) => p.at !== point.at); if (left.length) s.points = left; else delete s.points; }); }}>{point ? 'Remove this point' : 'Add a point here'}</button>
            </>}
          </section>}
          </>}
          {inPart('look') && selIndex > 0 && <section className="video-group" aria-label="Transition">
            <h3>From the shot before</h3>
            <div className="video-looks video-betweens" role="radiogroup" aria-label="Transition">
              <button type="button" role="radio" aria-checked={!sel.dissolve} className="video-look" data-painted onClick={() => setShot(sel.id, 'between', (s) => { delete s.dissolve; delete s.between; })}><Painted className="video-small" paint={(g, w, h) => { g.drawImage(small(sel, w, h), 0, 0); g.save(); g.beginPath(); g.rect(0, 0, w / 2, h); g.clip(); g.drawImage(small(cut.shots[selIndex - 1]!, w, h), 0, 0); g.restore(); g.fillStyle = '#fff'; g.fillRect(w / 2 - 1, 0, 2, h); }} />Cut</button>
              {BETWEENS.map((b) => <button key={b.id} type="button" role="radio" aria-checked={Boolean(sel.dissolve) && (sel.between ?? '') === b.id} className="video-look" data-painted onClick={() => setShot(sel.id, 'between', (s) => { s.dissolve ??= 1; if (b.id) s.between = b.id; else delete s.between; })}>
                <Painted className="video-small" paint={(g, w, h) => { g.drawImage(small(sel, w, h), 0, 0); drawBetween(g, b.id || undefined, b.id === 'white' || b.id === 'black' ? 0.7 : 0.5, small(cut.shots[selIndex - 1]!, w, h), w, h); }} />{b.name}</button>)}
            </div>
            {Boolean(sel.dissolve) && <label className="video-field video-slider"><span>Lasts</span>
              <VideoRange aria-label="Transition length" min={0.2} max={MAX_DISSOLVE} step={0.1} value={sel.dissolve} onChange={(e) => setShot(sel.id, 'dissolve', (s) => { s.dissolve = Number(e.target.value); })} />
              <output>{`${sel.dissolve!.toFixed(1)} s`}</output>
            </label>}
          </section>}
          {inPart('look') && <section className="video-group" aria-label="Fades">
            <h3>Fades</h3>
            <div className="video-fields">
              {(['fadeIn', 'fadeOut'] as const).map((k) => (
                <label key={k} className="video-field"><span>{k === 'fadeIn' ? 'Fade in' : 'Fade out'}</span>
                  <select aria-label={k === 'fadeIn' ? 'Fade in' : 'Fade out'} value={sel[k] ?? 0} onChange={(e) => setShot(sel.id, k, (s) => { const v = Number(e.target.value); if (v) s[k] = v; else delete s[k]; })}>
                    {[0, 0.5, 1, 2].map((v) => <option key={v} value={v}>{v ? `${v} s` : 'None'}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </section>}
          {inPart('titles') && <section className="video-group" aria-label="Title">
            <h3>Title</h3>
            <input ref={titleField} className="video-text" aria-label="Title" value={sel.title} maxLength={200} placeholder="None" onChange={(e) => setShot(sel.id, 'title', (s) => { s.title = e.target.value; })} />
            {(sel.title || sel.titleUnder) && <input className="video-text" aria-label="Second line" value={sel.titleUnder ?? ''} maxLength={200} placeholder="A smaller line under it" onChange={(e) => setShot(sel.id, 'titleUnder', (s) => { if (e.target.value) s.titleUnder = e.target.value; else delete s.titleUnder; })} />}
            {(sel.title || sel.titleUnder) && (
              <div className="video-looks video-styles" role="radiogroup" aria-label="Title style">
                {TITLE_STYLES.map((o) => <button key={o.id} type="button" role="radio" aria-checked={(sel.titleStyle ?? '') === o.id} className="video-look" data-painted onClick={() => setShot(sel.id, 'titleStyle', (s) => { if (o.id) s.titleStyle = o.id; else delete s.titleStyle; delete s.titleColor; })}>
                  <Painted className="video-small" scale={2} paint={(g, w, h) => { g.drawImage(small(sel, w, h), 0, 0); drawTitle(g, { ...sel, titleStyle: o.id || undefined, titleIn: undefined, titleColor: undefined, titleAt: 'middle', titleSize: 'l' }, 0, w, h); }} />{o.name}</button>)}
              </div>
            )}
            {sel.titleStyle && TINTED.includes(sel.titleStyle) && (
              <div className="video-card-colours" role="radiogroup" aria-label="Title color">
                {TITLE_TINTS.map((c) => <button key={c.value} type="button" role="radio" className="video-card-colour" aria-checked={(sel.titleColor ?? TITLE_COLOURS[sel.titleStyle!]) === c.value} aria-label={c.name} title={c.name} style={{ background: c.value }} onClick={() => setShot(sel.id, 'titleColor', (s) => { if (c.value === TITLE_COLOURS[s.titleStyle!]) delete s.titleColor; else s.titleColor = c.value; })} />)}
              </div>
            )}
            {(sel.title || sel.titleUnder) && (
              <div className="video-fields">
                <label className="video-field"><span>Comes in</span>
                  <select aria-label="How the title comes in" value={sel.titleIn ?? ''} onChange={(e) => setShot(sel.id, 'titleIn', (s) => { if (e.target.value) s.titleIn = e.target.value as TitleIn; else delete s.titleIn; })}>
                    {TITLE_INS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                </label>
                <label className="video-field"><span>Place</span>
                  <select aria-label="Title place" value={sel.titleAt ?? 'bottom'} onChange={(e) => setShot(sel.id, 'titleAt', (s) => { const v = e.target.value as TitleAt; if (v === 'bottom') delete s.titleAt; else s.titleAt = v; })}>
                    <option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Lower third</option>
                  </select>
                </label>
                <label className="video-field"><span>Size</span>
                  <select aria-label="Title size" value={sel.titleSize ?? 'm'} onChange={(e) => setShot(sel.id, 'titleSize', (s) => { const v = e.target.value as TitleSize; if (v === 'm') delete s.titleSize; else s.titleSize = v; })}>
                    <option value="s">Small</option><option value="m">Medium</option><option value="l">Large</option>
                  </select>
                </label>
              </div>
            )}
          </section>}
          {inPart('cut') && <section className="video-group" aria-label="Order">
            <h3>Order</h3>
            <div className="video-pair">
              <button type="button" className="btn" disabled={selIndex <= 0} title="Move the shot earlier" onClick={() => edit(moveShot(cut, sel.id, selIndex - 1))}>Earlier</button>
              <button type="button" className="btn" disabled={selIndex >= cut.shots.length - 1} title="Move the shot later" onClick={() => edit(moveShot(cut, sel.id, selIndex + 1))}>Later</button>
            </div>
          </section>}
          {inPart('cut') && <button type="button" className="video-remove" onClick={() => remove(sel.id)}>Remove shot</button>}
        </>
      ) : selSound ? soundDetails : selOverlay ? overlayDetails : null}
      {/* The film's own: with nothing chosen, and in Titles and Sound beside the shot's. */}
      {((!sel && !selSound && !selOverlay) || (sel && one && (part === 'titles' || part === 'sound'))) && (
        <>
          <header className="video-inspector-head" data-second={sel ? true : undefined}><h2 data-own-name={!sel || undefined}>Film</h2><span>{timecode(total)}</span></header>
          {!sel && <p className="video-inspector-empty">{!one ? 'Choose a shot in the timeline to trim, speed up, color or title it.' : PART_HINTS[part]}</p>}
          {inFilm('cut') && <section className="video-group" aria-label="Shape">
            <h3>Shape</h3>
            <div className="video-looks" role="radiogroup" aria-label="Shape" title="Pictures of another shape sit inside it, with black around">
              {SHAPES.map((sh) => <button key={sh.id} type="button" role="radio" aria-checked={(cut.shape ?? '') === sh.id} className="video-look" data-shape={sh.id || 'own'} onClick={() => { if (sh.id) edit({ ...cut, shape: sh.id as Shape }); else { const { shape: _shape, ...rest } = cut; edit(rest); } }}>{sh.name}</button>)}
            </div>
            <label className="video-check"><input type="checkbox" checked={Boolean(cut.bars)} onChange={(e) => { if (e.target.checked) edit({ ...cut, bars: true }); else { const { bars: _bars, ...rest } = cut; edit(rest); } }} />Cinema bars</label>
          </section>}
          {inFilm('sound') && <section className="video-group" aria-label="Music">
            <h3>Music</h3>
            <select className="video-text" aria-label="Music" value={cut.music?.clip ?? ''} onChange={(e) => { const clip = e.target.value; edit(clip ? { ...cut, music: { clip, volume: cut.music?.volume ?? 0.6, fadeOut: cut.music?.fadeOut ?? 2 } } : withoutMusic(cut)); }}>
              <option value="">None</option>
              {video.clips.filter((c) => c.kind === 'audio' || c.name === cut.music?.clip).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            {cut.music && (
              <div className="video-fields">
                <label className="video-field video-slider"><span>Volume</span>
                  <VideoRange aria-label="Music volume" min={0} max={100} step={5} value={Math.round(cut.music.volume * 100)} onChange={(e) => edit({ ...cut, music: { ...cut.music!, volume: Number(e.target.value) / 100 } }, 'music-volume')} />
                  <output>{`${Math.round(cut.music.volume * 100)}%`}</output>
                </label>
                <label className="video-field"><span>Fade out</span>
                  <select aria-label="Music fade out" value={cut.music.fadeOut} onChange={(e) => edit({ ...cut, music: { ...cut.music!, fadeOut: Number(e.target.value) } })}>
                    {[0, 1, 2, 4].map((v) => <option key={v} value={v}>{v ? `${v} s` : 'None'}</option>)}
                  </select>
                </label>
              </div>
            )}
            {!cut.music && video.clips.every((c) => c.kind !== 'audio') && <p className="video-note">Add a sound file to Footage for music, a voice or an effect.</p>}
          </section>}
          {inFilm('sound') && (audioClips.length > 0 || (cut.sounds?.length ?? 0) > 0) && <section className="video-group" aria-label="Sounds">
            <h3>Sounds</h3>
            <select className="video-text" aria-label="Add a sound at the playhead" value="" disabled={(cut.sounds?.length ?? 0) >= MAX_SOUNDS} onChange={(e) => { if (e.target.value) putSound(e.target.value); }}>
                <option value="">Add a sound at {timecode(t)}…</option>
                {audioClips.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            {(cut.sounds?.length ?? 0) > 0 && <p className="video-note">{cut.sounds!.length === 1 ? '1 sound' : `${cut.sounds!.length} sounds`} in the lane under the shots. Choose one to move, trim or make it softer.</p>}
          </section>}
          {inFilm('titles') && <section className="video-group" aria-label="Captions">
            <h3>Captions</h3>
            {cut.shots.length > 0 && (writer.working === null ? (
              <button type="button" className="btn video-write" onClick={writer.write}>{cut.captions?.length ? 'Write them again' : 'Write captions'}</button>
            ) : (
              <div className="video-writing" role="status" aria-label="Writing captions">
                <span className="video-progress" aria-hidden="true"><span style={{ width: `${Math.round(writer.working * 100)}%` }} /></span>
                <span>{`Listening, ${Math.round(writer.working * 100)}%`}</span>
                <button type="button" className="btn" onClick={writer.stop}>Stop</button>
              </div>
            ))}
            {writer.said && (
              <p className="video-note" role="status">
                {writer.said.text}
                {writer.said.settings && onOpenVoice && <> <button type="button" className="video-link" onClick={onOpenVoice}>Voice settings</button></>}
              </p>
            )}
            {cut.shots.length > 0 && writer.away && !writer.said && <p className="video-note">{`Writing them sends the film’s sound to ${writer.away}, which may charge for it.`} {onOpenVoice && <button type="button" className="video-link" onClick={onOpenVoice}>Listen on this computer instead</button>}</p>}
            <div className="video-caption-tools">
              <button type="button" className="btn" onClick={captionHere}>{`Add at ${timecode(t)}`}</button>
              <button type="button" className="btn" onClick={() => srtInput.current?.click()}>Import .srt…</button>
              {!!cut.captions?.length && <button type="button" className="btn" onClick={() => void saveSrt()}>Save .srt</button>}
            </div>
            {cut.captions?.length ? (
              <ol className="video-captions" aria-label="Caption list">
                {cut.captions.map((c) => (
                  <li key={c.id} data-current={captionNow?.id === c.id || undefined} data-chosen={captionSel === c.id || undefined}>
                    <button type="button" className="video-caption-time" title="Go to this caption" onClick={() => { setCaptionSel(c.id); seek(c.at); }}>{timecode(c.at)}</button>
                    <textarea data-caption-text={c.id} aria-label={`Caption at ${timecode(c.at)}`} rows={1} maxLength={300} value={c.text} placeholder="Words…"
                      onFocus={() => setCaptionSel(c.id)} onChange={(e) => edit(changeCaption(cut, c.id, { text: e.target.value }), `caption:${c.id}`)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); } }} />
                    <span className="video-caption-ends">
                      <TimeField label="From" value={c.at} title="When the words come" onCommit={(at) => edit(changeCaption(cut, c.id, { at, end: Math.max(at + 0.2, c.end + (at - c.at)) }))} />
                      <TimeField label="To" value={c.end} title="When they go" onCommit={(end) => edit(changeCaption(cut, c.id, { end }))} />
                      <button type="button" className="video-link" aria-label={`Remove the caption at ${timecode(c.at)}`} onClick={() => { edit(removeCaption(cut, c.id)); setCaptionSel(null); }}>Remove</button>
                    </span>
                  </li>
                ))}
              </ol>
            ) : <p className="video-note">Words at the bottom of the picture, for watching with the sound off. Mobius can write them from what is said.</p>}
          </section>}
          {inFilm('cut') && <section className="video-group" aria-label="Over the shots">
            <h3>Over the shots</h3>
            {pictureClips.length > 0 || video.animations.length > 0 ? (
              <select className="video-text" aria-label="Put a clip over the shots at the playhead" value="" disabled={(cut.overlays?.length ?? 0) >= MAX_OVERLAYS} onChange={(e) => { if (e.target.value) putOverlay(e.target.value); }}>
                <option value="">Put a clip over the shots at {timecode(t)}…</option>
                {pictureClips.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                {video.animations.length > 0 && <optgroup label="Drawn in Paint">{video.animations.map((a) => <option key={a.name} value={paintClip(a.name)}>{a.name}</option>)}</optgroup>}
              </select>
            ) : <p className="video-note">Add a video to Footage, or animate a picture in Paint, to show it over the shots.</p>}
            <p className="video-note">{(cut.overlays?.length ?? 0) > 0 ? `${cut.overlays!.length === 1 ? '1 clip' : `${cut.overlays!.length} clips`} in the lane above the shots. Choose one to move, trim or put it in a corner.` : 'For a cutaway, or a picture in a corner. The shots’ own sound plays on.'}</p>
          </section>}
          {inFilm('cut') && <section className="video-group" aria-label="Export size">
            <h3>Export size</h3>
            <div className="video-looks" role="radiogroup" aria-label="Export size" title="Never larger than the footage, unless a shape is chosen">
              {FILM_SIZES.map((z) => <button key={z.id} type="button" role="radio" aria-checked={(cut.size ?? 1080) === z.id} className="video-look" onClick={() => { if (z.id === 1080) { const { size: _size, ...rest } = cut; edit(rest); } else edit({ ...cut, size: z.id as FilmSize }); }}>{z.name}</button>)}
            </div>
          </section>}
        </>
      )}
    </section>
  );
  const names = [...changed].map((id) => { const i = cut.shots.findIndex((s) => s.id === id); return i >= 0 ? `shot ${i + 1}` : id; });
  const ruler = rulerMarks(Math.max(spread, width / pxPerSec), foot ? pxPerSec / 2 : pxPerSec);
  const canSplit = splitAt(cut, t) !== null;
  // The music under the film: its shape, over again for as long as the film is.
  const musicWave = foot && cut.music ? waves[cut.music.clip] : undefined;
  const musicBars = musicWave && musicWave.duration > 0 ? (() => {
    const all = waveBars(musicWave, 0, musicWave.duration, Math.max(1, Math.min(4000, Math.round((musicWave.duration * pxPerSec) / 3))));
    return Array.from({ length: Math.max(1, Math.min(4000, Math.floor((total * pxPerSec) / 3))) }, (_, k) => all[k % all.length]!);
  })() : [];
  const status = exported
    ? null
    : sel
      ? isCard(sel) ? `Title card · ${timecode(shotLength(sel))}. Drag its end to make it longer or shorter.` : `${sel.clip} · in ${timecode(sel.in)} · out ${timecode(sel.out)} · ${timecode(shotLength(sel))}. Drag an edge to trim, S splits at the playhead.`
      : drawnSel ? `${drawnSel} · drawn in Paint · ${timecode(overlayLength(selOverlay!))} · from ${timecode(selOverlay!.at)}`
      : `${cut.shots.length} ${cut.shots.length === 1 ? 'shot' : 'shots'} · ${timecode(total)}${video.saved ? '' : ' · Saving…'}`;
  // The timeline (bottom dock, as in every editor): the ruler, the shots as filmstrips, and the playhead.
  const timelinePanel: PanelSpec = { id: 'timeline', name: 'Timeline', dock: 'bottom', shown: true, size: 220, render: () => (
    <div ref={stripRef} className="video-timeline" onDragOver={dragOver} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(null); }} onDrop={dropOnTimeline}
      onPointerMove={(e) => { scrubMove(e); trimMove(e); soundMove(e); overlayMove(e); }} onPointerUp={() => { scrubUp(); trimUp(); soundUp(); overlayUp(); }} onPointerCancel={() => { scrubUp(); trimUp(); soundUp(); overlayUp(); }}>
      <div className="video-track-wrap" style={{ width: Math.max(spread * pxPerSec, width - 32) + 1 }}>
        <div className="video-ruler" aria-hidden="true" onPointerDown={scrubDown}>
          {ruler.marks.map((m) => <span key={m} className="video-mark" style={{ left: m * pxPerSec }}>{rulerLabel(m)}</span>)}
        </div>
        {(cut.overlays?.length ?? 0) > 0 && (
          <div className="video-sounds video-overlays" role="listbox" aria-label="Over the shots" onClick={(e) => { if (e.target === e.currentTarget) setOverlaySel(null); }}>
            {cut.overlays!.map((v) => (
              <div key={v.id} role="option" tabIndex={0} aria-selected={overlaySel === v.id} className="video-sound video-overlay-block" data-past={v.at >= total || undefined}
                data-drawn={paintOf(v.clip) ? true : undefined} data-missing={(paintOf(v.clip) && drawnOf(v) === null) || undefined} aria-label={`${clipLabel(v.clip)} at ${timecode(v.at)}${paintOf(v.clip) && drawnOf(v) === null ? ", can't be read" : ''}`} title={paintOf(v.clip) && drawnOf(v) === null ? `${clipLabel(v.clip)} can't be read from Paint, so the film is without it` : `${clipLabel(v.clip)} · from ${timecode(v.at)} for ${timecode(overlayLength(v))}. Drag to move it, or an end to trim it.`}
                style={{ left: v.at * pxPerSec, width: Math.max(10, overlayLength(v) * pxPerSec) }}
                onPointerDown={overlayDown(v, 'move')} onFocus={() => { setSelected(null); setSoundSel(null); setOverlaySel(v.id); partFor('cut'); }}>
                {drawnOf(v) && <Painted className="video-overlay-thumb" paint={(g, w, h) => drawSmall(g, drawnOf(v)!, (v.in + v.out) / 2, w, h)} />}
                <span className="video-sound-name">{clipLabel(v.clip)}{paintOf(v.clip) && drawnOf(v) === null && ' · missing'}</span>
                {overlaySel === v.id && <>
                  <span className="video-trim" data-edge="in" title="Drag to trim the start" onPointerDown={overlayDown(v, 'in')} />
                  <span className="video-trim" data-edge="out" title="Drag to trim the end" onPointerDown={overlayDown(v, 'out')} />
                </>}
              </div>
            ))}
          </div>
        )}
        {planned.plan?.state === 'plan' && !planned.making && <FilmStrip plan={planned.plan} pxPerSec={pxPerSec} frame={frame} />}
        <div className="video-track" role="listbox" aria-label="Timeline" onClick={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
          {cut.shots.map((s, i) => (
            <ShotBlock key={s.id} shot={s} index={i} wave={waves[s.clip]} width={Math.max(12, shotLength(s) * pxPerSec)} selected={selected === s.id} playing={index === i} proposed={changed.has(s.id)} frame={frame}
              onSelect={() => { setSelected(s.id); seek(shotStart(cut, i)); if (foot && !sel) setPart('quick'); if (!making.current && !(foot && beside.active === 'shot')) showTab('shot'); }}
              onPoint={(at) => seekPoint(i, at)}
              onTrim={trimDown(s.id)}
              onDragStart={(e) => { e.dataTransfer.setData(SHOT_TYPE, s.id); e.dataTransfer.effectAllowed = 'move'; }}
              onMenu={shotMenu(s, i)} />
          ))}
          {dropAt !== null && <span className="video-drop" style={{ left: shotStart(cut, dropAt) * pxPerSec }} aria-hidden="true" />}
        </div>
        {foot && cut.music && total > 0 && (
          <div className="video-sounds" role="group" aria-label="Music under the film">
            <button type="button" className="video-sound video-music" style={{ left: 0, width: total * pxPerSec }} title={`${cut.music.clip} plays under the whole film. Press for how loud it is.`}
              onClick={() => { setSelected(null); setSoundSel(null); setOverlaySel(null); setPart('sound'); showTab('shot'); }}>
              {musicBars.length > 0 && <WaveBars className="video-sound-wave" bars={musicBars} />}
              <span className="video-sound-name">{cut.music.clip}</span>
            </button>
          </div>
        )}
        {(cut.sounds?.length ?? 0) > 0 && (
          <div className="video-sounds" role="listbox" aria-label="Sounds" onClick={(e) => { if (e.target === e.currentTarget) setSoundSel(null); }}>
            {cut.sounds!.map((a) => (
              <div key={a.id} role="option" tabIndex={0} aria-selected={soundSel === a.id} className="video-sound" data-past={a.at >= total || undefined}
                aria-label={`${a.clip} at ${timecode(a.at)}`} title={`${a.clip} · from ${timecode(a.at)} for ${timecode(soundLength(a))}. Drag to move it, or an end to trim it.`}
                style={{ left: a.at * pxPerSec, width: Math.max(10, soundLength(a) * pxPerSec) }}
                onPointerDown={soundDown(a, 'move')} onFocus={() => { setSoundSel(a.id); setSelected(null); partFor('sound'); }}>
                {(() => {
                  const wave = waves[a.clip];
                  const width = Math.max(10, soundLength(a) * pxPerSec);
                  const bars = wave ? waveBars(wave, a.in, a.out, Math.max(1, Math.floor(width / 3))) : [];
                  return bars.length > 0 && <WaveBars className="video-sound-wave" bars={bars} />;
                })()}
                <span className="video-sound-name">{a.clip}</span>
                {soundSel === a.id && <>
                  <span className="video-trim" data-edge="in" title="Drag to trim the start" onPointerDown={soundDown(a, 'in')} />
                  <span className="video-trim" data-edge="out" title="Drag to trim the end" onPointerDown={soundDown(a, 'out')} />
                </>}
              </div>
            ))}
          </div>
        )}
        {(cut.captions?.length ?? 0) > 0 && (
          <div className="video-sounds video-caption-lane" role="listbox" aria-label="Captions">
            {cut.captions!.map((c) => (
              <div key={c.id} role="option" tabIndex={0} aria-selected={captionSel === c.id} className="video-sound video-caption-block" aria-label={`Caption at ${timecode(c.at)}: ${c.text || 'empty'}`}
                title={`${timecode(c.at)}–${timecode(c.end)} · ${c.text}`} style={{ left: c.at * pxPerSec, width: Math.max(6, (c.end - c.at) * pxPerSec) }}
                onClick={() => { setCaptionSel(c.id); setSelected(null); setSoundSel(null); setPart('titles'); if (foot) showTab('shot'); seek(c.at); }}>
                <span className="video-sound-name">{c.text || '…'}</span>
              </div>
            ))}
          </div>
        )}
        <span className="video-playhead" style={{ left: t * pxPerSec }} aria-hidden="true" onPointerDown={scrubDown} />
      </div>
    </div>
  ) };
  // Split, duplicate and remove: on Edit, and on Shot, which comes forward when a shot is chosen.
  const cutTools = (
    <div className="ui-toolbar-group video-cut-tools">
      <button type="button" className="strip-btn" aria-label="Split at the playhead" title="Split at the playhead (S)" disabled={!canSplit} onClick={split}><Icon d="M10 3v14M6 6l-3 4 3 4M14 6l3 4-3 4" /></button>
      <button type="button" className="strip-btn" aria-label="Duplicate shot" title={`Duplicate the chosen shot (${MOD()}D)`} disabled={!sel} onClick={() => sel && duplicate(sel.id)}><Icon d="M4 4h9v9H4zM7 7h9v9H7z" /></button>
      <button type="button" className="strip-btn" aria-label="Remove shot" title="Remove the chosen shot (Delete)" disabled={!sel} onClick={() => sel && remove(sel.id)}><Icon d="M5 6h10M8 6V4.5h4V6M6.5 6l.7 9.5h5.6l.7-9.5" /></button>
      <button type="button" className="strip-btn" aria-label="Title card" title={sel ? 'Put a title card after the chosen shot (T)' : 'Put a title card at the end (T)'} onClick={addCard}><Icon d="M3.5 5h13v10h-13zM7 8.5h6M10 8.5v4" /></button>
    </div>
  );
  const trimHere = (end: 'in' | 'out') => { if (!sel) return; const at = playheadIn(sel.id); if (at !== null) setShot(sel.id, end, (x) => { x[end] = at; }); };
  const stillFrame = <button type="button" className="strip-btn" aria-label="Save still frame" title="Save the frame at the playhead as a picture" disabled={!shot || (unplayable && !isCard(shot))} onClick={() => void saveStill()}><Icon d="M3.5 6.5h3l1.5-2h4l1.5 2h3v9h-13zM10 13.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" /></button>;
  const exportingNow = exporting !== null && (
    <span className="video-exporting" role="status" aria-label="Exporting">
      <span className="video-progress" aria-hidden="true"><span style={{ width: `${Math.round(exporting * 100)}%` }} /></span>
      <span>{`${Math.round(exporting * 100)}%`}</span>
      <button type="button" className="btn" onClick={() => stopExport.current?.abort()}>Stop</button>
    </span>
  );
  const zoomGroup = (
    <div className="ui-toolbar-group video-zoom-group">
      <label className="video-zoom" title="Zoom the timeline">
        <Icon d="M4 10h12" />
        <VideoRange aria-label="Zoom" min={10} max={240} step={1} value={Math.round(pxPerSec)} onChange={(e) => setZoom(Number(e.target.value))} />
        <Icon d="M4 10h12M10 4v12" />
      </label>
      <button type="button" className="btn" disabled={zoom === null} onClick={() => setZoom(null)} title="Fit the cut to the timeline">Fit</button>
    </div>
  );
  // Export stays on every tab.
  const exportButton = (
        <div className="ui-toolbar-group">
          {exporting === null && stillFrame}
          {exporting === null ? (
            <button type="button" className="btn primary video-export" disabled={!format || cut.shots.length === 0} onClick={() => void exportFilm()}
              title={format ? 'Export the film to the project’s Exports folder' : 'This window cannot record video'}>
              Export…
            </button>
          ) : (
            exportingNow
          )}
        </div>
  );
  const tools: ComponentProps<typeof VideoFoot> = {
    part: part,
    onPart: (p: VideoPart) => { setPart(p); setSoundSel(null); setOverlaySel(null); showTab('shot'); },
    mod: MOD(),
    shot: sel && { duplicate: () => duplicate(sel.id), remove: () => remove(sel.id), title: () => nameIt(sel.id),
          earlier: selIndex > 0 ? () => edit(moveShot(cut, sel.id, selIndex - 1)) : null, later: selIndex < cut.shots.length - 1 ? () => edit(moveShot(cut, sel.id, selIndex + 1)) : null },
    onSplit: canSplit ? split : null,
    onStart: sel && playheadIn(sel.id) !== null ? () => trimHere('in') : null,
    onEnd: sel && playheadIn(sel.id) !== null ? () => trimHere('out') : null,
    onTitleCard: addCard,
    onCaption: captionHere,
    onWrite: cut.shots.length > 0 && writer.working === null ? () => { setPart('titles'); setSoundSel(null); setOverlaySel(null); showTab('shot'); writer.write(); } : null,
    footage: (foot ? pictureClips : video.clips).map((c) => ({ label: c.name, run: () => { if (c.kind === 'audio') putSound(c.name); else edit(insertClip(cut, c.name, video.lengthOf(c.name))); } })),
    onAddClips: () => clipsInput.current?.click(),
    onWords: () => { setAsked('words'); showTab('words'); },
    onMake: () => openMake(),
    look: sel && (sel.look || sel.adjust || sel.grade) ? () => setShot(sel.id, 'look-reset', (s) => { delete s.look; delete s.adjust; delete s.grade; }) : null,
    sound: sel && !isCard(sel) ? { muted: sel.volume === 0, toggle: () => setShot(sel.id, 'mute', (s) => { if (s.volume === 0) delete s.volume; else s.volume = 0; }) } : null,
    onPauses: cut.shots.length > 0 && pauses.working === null && (!sel || !isCard(sel)) ? () => { setExported(null); pauses.start(sel?.id ?? null); } : null,
    onExport: format && cut.shots.length > 0 ? () => void exportFilm() : null,
    exportTitle: format ? 'Export the film to the project’s Exports folder' : 'This window cannot record video',
    exporting: exportingNow || null,
    more: [useInEntry(() => { const project = video.project; return project ? { from: { title: project, path: `video/${project}` }, film: (how) => cutFilm(project, cut, how, video.playable) } : null; }, { detail: 'The film: on a slide, in a note or in another film', disabled: cut.shots.length === 0 }), { label: 'Save still frame', disabled: !shot || (unplayable && !isCard(shot)), run: () => void saveStill() }, { label: 'Fit the timeline', disabled: zoom === null, run: () => setZoom(null) }],
    sounds: audioClips.map((c) => ({ label: c.name, run: () => putSound(c.name) })),
    over: [...pictureClips.map((c) => ({ label: `${c.name} over the shots`, run: () => putOverlay(c.name) })), ...video.animations.map((a) => ({ label: `${a.name}, drawn in Paint`, run: () => putOverlay(paintClip(a.name)) }))]
      .map((e) => ({ ...e, disabled: cut.shots.length === 0 || (cut.overlays?.length ?? 0) >= MAX_OVERLAYS })),
    voice, onEditTitle: sel ? () => nameIt(sel.id) : null,
  };
  const wordsKnown = foot && filmLines(cut, film.words).length > 0;
  const nameRows = [
    { label: 'Film settings…', run: () => { setSelected(null); setSoundSel(null); setOverlaySel(null); setPart('quick'); showTab('shot'); } },
    { label: 'Full screen', keys: 'F', disabled: !shot, run: fullScreen },
    ...tools.more,
    { label: 'Zoom in on the timeline', run: () => zoomBy.current(1.5) }, { label: 'Zoom out', run: () => zoomBy.current(1 / 1.5) },
    { label: 'Add clips from this computer…', separated: true, run: tools.onAddClips },
  ];
  // What to say about the film: where it was saved, what is being listened to. The rest is in its card.
  const saying = exported ? (
      <span className="video-done" role="status">
        <span>{exported.endsWith('.png') ? `Saved the frame as ${exported}.` : exported.endsWith('.srt') ? `Saved the captions as ${exported}.` : `Saved the film as ${exported}${without.length ? `, without ${without.join(' and ')}, which can't be read` : ''}.${exportMissed ? ` ${exportMissed}` : ''}`}</span>
        <button type="button" className="video-link" onClick={() => void video.showExports()}>Show in folder</button>
        <button type="button" className="video-link" onClick={() => setExported(null)}>Done</button>
      </span>
    ) : pauses.working !== null ? (
      <span className="video-done" role="status" aria-label="Listening for pauses">
        <span>{`Listening for pauses, ${Math.round(pauses.working * 100)}%`}</span>
        <button type="button" className="video-link" onClick={pauses.stop}>Stop</button>
      </span>
    ) : pauses.said ? (
      <span className="video-done" role="status">
        <span>{pauses.said.text}</span>
        {pauses.said.cut && <button type="button" className="video-link" onClick={undo}>Undo</button>}
        <button type="button" className="video-link" onClick={pauses.forget}>Done</button>
      </span>
    ) : filmSpeaks(planned) && video.project ? <FilmStatus project={video.project} film={planned} /> : null;
  return (
    <section ref={page} className="video-page" aria-label="Video" data-foot={foot || undefined} data-beside={(foot && beside.open) || undefined} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      {/* Undo and Redo are the shell's: they press the cut's own. */}
      <ToolbarUndoFrom undo={undo} redo={redo} canUndo={history.current.past.length > 0} canRedo={history.current.future.length > 0} />
      {one ? <VideoBar {...tools} foot={foot} name={nameRows} /> : <>
      <ToolbarControls label="Edit">
        {/* Each group on its own, so a short toolbar moves them into the ⋯ menu: zoom first, then the
            cut's tools. Export always stays. */}
        <ToolbarItem menu={[
          { label: 'Split at the playhead', keys: 'S', disabled: !canSplit, run: split },
          { label: 'Cut the pauses', disabled: cut.shots.length === 0 || pauses.working !== null, run: () => { setExported(null); pauses.start(sel?.id ?? null); } },
          { label: 'Duplicate shot', keys: `${MOD()}D`, disabled: !sel, run: () => { if (sel) duplicate(sel.id); } },
          { label: 'Remove shot', keys: 'Delete', disabled: !sel, run: () => { if (sel) remove(sel.id); } },
          { label: 'Title card', keys: 'T', run: addCard },
        ]}>
        {cutTools}
        </ToolbarItem>
        <ToolbarItem priority="low" menu={[
          { label: 'Zoom in', run: () => setZoom(Math.min(240, Math.round(pxPerSec * 1.5))) },
          { label: 'Zoom out', run: () => setZoom(Math.max(10, Math.round(pxPerSec / 1.5))) },
          { label: 'Fit the cut', disabled: zoom === null, run: () => setZoom(null) },
        ]}>
        {zoomGroup}
        </ToolbarItem>
        <ToolbarItem priority="keep">{exportButton}</ToolbarItem>
      </ToolbarControls>
      <VideoTabs shot={sel !== null} />
      {/* Shot, while one is chosen: trim it to the playhead, move it, title it. */}
      {sel && (
        <>
          <ToolbarControls label="Cut" tab="shot">{cutTools}</ToolbarControls>
          {!isCard(sel) && <ToolbarControls label="Trim" tab="shot">
            {barText('Start at playhead', 'Start the shot at the playhead (I)', () => { const at = playheadIn(sel.id); if (at !== null) setShot(sel.id, 'in', (x) => { x.in = at; }); }, playheadIn(sel.id) === null)}
            {barText('End at playhead', 'End the shot at the playhead (O)', () => { const at = playheadIn(sel.id); if (at !== null) setShot(sel.id, 'out', (x) => { x.out = at; }); }, playheadIn(sel.id) === null)}
          </ToolbarControls>}
          <ToolbarControls label="Order" tab="shot">
            {barText('Move earlier', 'Move the shot earlier', () => edit(moveShot(cut, sel.id, selIndex - 1)), selIndex <= 0)}
            {barText('Move later', 'Move the shot later', () => edit(moveShot(cut, sel.id, selIndex + 1)), selIndex >= cut.shots.length - 1)}
          </ToolbarControls>
          <ToolbarControls label="Shot title" tab="shot">
            {barText(sel.title ? 'Edit title' : 'Add title', 'A title over the shot', () => nameIt(sel.id))}
          </ToolbarControls>
          <ToolbarControls label="Export" tab="shot">{exportButton}</ToolbarControls>
        </>
      )}
      </>}
      <PanelLayout app="video" panels={[...listPanels, timelinePanel]}>
      <div className="video-main">
      <div ref={viewer} className="video-viewer" data-full={full || undefined}>
        <div className="video-screen">
          {/* The picture's own box, its clip's shape, as large as fits: the title sits on the picture, not the page. */}
          <div className="video-frame" data-shape={cut.shape} style={{ '--ar': shapeRatio(cut.shape) ?? aspect, ...(cut.background && shot && !isCard(shot) ? { background: backgroundCss(cut.background) } : {}) } as CSSProperties}>
            <div className="video-stand" data-on={(cut.background !== undefined && shot && !isCard(shot)) || undefined} style={{ '--clip': aspect } as CSSProperties}>
            <video ref={player} className="video-player" aria-label="Viewer" playsInline onTimeUpdate={onTime} onEnded={onTime} onError={() => setUnplayable(true)}
              style={{ filter: shot ? lookFilter(shot) : undefined, ...(shot?.move || shot?.points ? moveStyle(moveAt(shot, t - shotStart(cut, index))) : {}) }}
              onLoadedMetadata={(e) => { setUnplayable(false); const v = e.currentTarget; if (v.videoWidth > 0 && v.videoHeight > 0) setAspect(v.videoWidth / v.videoHeight); }}
              data-framing={(framing && !playing) || undefined} {...framingHands} onClick={() => { if (grabbed.current) { grabbed.current = false; return; } toggle(); }} />
            {shot && !isCard(shot) && (shot.grade?.vignette || shot.grade?.grain) ? <Painted className="video-over" paint={(g, w, h) => drawOver(g, shot.grade, t - shotStart(cut, index), w, h)} /> : null}
            </div>
            {shot && isCard(shot) && <div className="video-card" aria-hidden="true" style={{ background: shot.card }} />}
            {(cut.overlays ?? []).map((v) => paintOf(v.clip) ? (drawnOf(v) && overlayTimeAt(v, t) !== null ? <Painted key={v.id} className="video-over" paint={(g, w, h) => drawPicture(g, { pic: drawnOf(v)!, at: overlayTimeAt(v, t)!, overlay: v }, w, h)} /> : null) : <video key={v.id} ref={(el) => { if (el) overlayPlayers.current.set(v.id, el); else overlayPlayers.current.delete(v.id); }} className="video-overlay" data-place={v.place} data-round={(v.round && v.place !== 'full') || undefined} data-overlay={v.id} hidden={overlayTimeAt(v, t) === null} src={overlaySrc[v.clip] || undefined} preload="auto" playsInline muted={v.volume === 0} aria-hidden="true" />)}
            {shot && fadeAt(shot, t - shotStart(cut, index)) > 0 && <div className="video-fade" aria-hidden="true" style={{ opacity: fadeAt(shot, t - shotStart(cut, index)) }} />}
            {shot && (shot.title || shot.titleUnder) && <>
              <Painted className="video-over" paint={(g, w, h) => drawTitle(g, shot, Math.max(t - shotStart(cut, index), !playing && part === 'titles' ? IN_SECONDS : 0), w, h, 1 - fadeAt(shot, t - shotStart(cut, index)))} />
              <div className="video-title">{shot.title}{shot.titleUnder && <span>{shot.titleUnder}</span>}</div>
            </>}
            <canvas ref={dissolveLayer} className="video-over" data-between aria-hidden="true" style={{ opacity: 0 }} />
            {drawnSel && !playing && drawnOf(selOverlay!) && overlayTimeAt(selOverlay!, t) !== null && <DrawnBox overlay={selOverlay!} pic={drawnOf(selOverlay!)!} at={overlayTimeAt(selOverlay!, t)!} aspect={shapeRatio(cut.shape) ?? aspect} onChange={(patch, tag) => edit(changeDrawn(cut, selOverlay!.id, patch), tag)} />}
            {cut.bars && <Painted className="video-over" paint={drawBars} />}
            {captionNow && <div className="video-caption" aria-live="off" data-caption={captionNow.id}>{captionNow.text.split('\n').map((l, i) => <span key={i}>{l}</span>)}</div>}
          </div>
          <audio ref={musicPlayer} src={musicSrc || undefined} loop preload="auto" aria-hidden="true" />
          {heard.map((a) => <audio key={a.id} ref={(el) => { if (el) soundPlayers.current.set(a.id, el); else soundPlayers.current.delete(a.id); }} src={(a.clip.startsWith('blob:') ? a.clip : soundSrc[a.clip]) || undefined} preload="auto" aria-hidden="true" data-sound={a.id} />)}
          {cut.shots.length === 0 && <p className="video-empty">No shots yet. Drag a clip from Footage into the timeline, or make a shot.</p>}
          {shot && !isCard(shot) && (unplayable || !windowPlays(shot.clip)) && (
            <div className="video-empty video-elsewhere" role="status">
              <p>{windowPlays(shot.clip) ? 'This clip cannot be played in this window. Its file is untouched, and the cut still works.' : ELSEWHERE_WORDS}</p>
              {video.project && <button type="button" className="btn" onClick={() => { setElsewhereNote(''); void openElsewhere(video.project!, shot.clip).then((r) => setElsewhereNote(r.ok ? 'Opened in your player.' : r.message ?? '')); }}>Open in your player</button>}
              {elsewhereNote && <p className="video-note">{elsewhereNote}</p>}
            </div>
          )}
        </div>
        <div className="video-transport" role="toolbar" aria-label="Transport">
          <div className={foot ? 'video-capsule glass-over' : 'video-row'}>
          <span className="video-time" aria-label="Time">{timecode(t)}</span>
          <span className="video-buttons">
            <button type="button" className="strip-btn" aria-label="Previous edit" title="Previous edit (↑)" disabled={!shot} onClick={() => { const to = nextEdit(cut, t, -1); seek(to ?? 0); }}><Icon d={foot ? 'M12.5 5l-5 5 5 5' : 'M5 5v10M15.5 5.5 8 10l7.5 4.5z'} /></button>
            <button type="button" className="video-play" aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'} (Space)`} disabled={!shot} onClick={toggle}><Icon d={playing ? PAUSE : PLAY} fill /></button>
            <button type="button" className="strip-btn" aria-label="Next edit" title="Next edit (↓)" disabled={!shot} onClick={() => { const to = nextEdit(cut, t, 1); if (to !== null) seek(to); }}><Icon d={foot ? 'M7.5 5l5 5-5 5' : 'M15 5v10M4.5 5.5 12 10l-7.5 4.5z'} /></button>
            {(!foot || full) && <button type="button" className="strip-btn" aria-label={full ? 'Exit full screen' : 'Full screen'} title={`${full ? 'Exit full screen' : 'Full screen'} (F)`} disabled={!shot} onClick={fullScreen}><Icon d={full ? EXIT_FULL : FULL} /></button>}
          </span>
          {foot && <span className="video-of" aria-hidden="true">of</span>}
          <span className="video-time video-length" aria-label="Length">{timecode(total)}</span>
          </div>
          {foot && !full && <VideoFoot {...tools} />}
          {one && !foot && !full && <span className="video-timeline-tools">{stillFrame}{zoomGroup}</span>}
        </div>
      </div>
      {video.message && <p className="tasks-message" role="alert">{video.message}</p>}
      {changed.size > 0 && (
        <div className="studio-review" role="group" aria-label="Mobius's change">
          <span className="review-dot" aria-hidden="true" />
          <span>{`Mobius ${before === null ? 'made the cut' : `changed ${names.join(', ')}`}${one ? ', marked' : '; dashed'} below. The clips are untouched.`}{review && <WhyThis conversation={review.conversation} />}</span>
          <ReviewActions onKeep={keep} onDiscard={discard} />
        </div>
      )}
      {exportError && <p className="tasks-message" role="alert">{`That could not be saved: ${exportError}`}</p>}
      {(!foot || saying) && <footer className="video-status">{saying ?? <span>{status}</span>}</footer>}
      </div>
      </PanelLayout>
      <input ref={srtInput} type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" hidden aria-label="Caption file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readSrt(f); }} />
      <input ref={clipsInput} type="file" accept="video/*,audio/*" multiple hidden aria-label="Clips to add" onChange={(e) => { const found = [...e.target.files ?? []]; e.target.value = ''; if (found.length) void video.addFiles(found); }} />
      <Menu menu={menu} onClose={() => setMenu(null)} />
      <PanelTab id="shot" name={foot && !sel && !selSound && !selOverlay ? 'Film' : 'Shot'} beside={sel ? shotLabel(selIndex) : selSound ? 'Sound' : selOverlay ? drawnSel ?? 'Over the shots' : null}>{inspector}</PanelTab>
      {(!foot || asked === 'make-shot') && <PanelTab id="make-shot" name="Make a shot">
        <MakeShot showing={making} video={video} shots={shots} cut={cut} index={selIndex >= 0 ? selIndex : index} t={t} aspect={aspect} frame={frame} onServices={onServices}
          onTry={(take) => void tryIt(take, cut.shots[selIndex >= 0 ? selIndex : index]?.id ?? null)}
          onKeep={(take) => { edit(keepDraft(cut)); void shots.keep(take.id); }}
          onDiscard={(take) => { const d = draftOf(cut); if (d) { edit({ ...cut, shots: cut.shots.filter((x) => x.id !== d.id) }); setSelected(null); } void shots.forget(take.id); }} />
      </PanelTab>}
      {/* Beside the film it is there once what was said is known, or when it is asked for. */}
      {(!foot || asked === 'words' || wordsKnown) && <PanelTab id="words" name="Words">
        <WordsPanel key={video.project} beside={foot} cut={cut} film={film} t={t} playing={playing} away={writer.away} onOpenVoice={onOpenVoice} onSeek={seek} onPlay={() => { if (!playing) toggle(); }}
          onTakeOut={(lines) => {
            const got = takeOutLines(cut, film.words, lines);
            if (!got) { setExported(null); setExportError('The film has as many shots as it can hold, so nothing more can be cut out of its middle.'); return; }
            if (got.gone > 0) closeWith(got.cut, got.pieces);
          }}
          onPutBack={(lines) => { if (playing) toggle(); setT(lines[0]!.at); edit(putBack(cut, film.words, lines)); }} />
      </PanelTab>}
    </section>
  );
}

/** A slow move as the viewer draws it: the picture enlarged about its centre and moved across, as the export draws it. */
function moveStyle(m: { scale: number; x: number; y: number }): CSSProperties {
  return { transform: `translate(${m.x * 100}%, ${m.y * 100}%) scale(${m.scale})`, transformOrigin: '50% 50%' };
}
