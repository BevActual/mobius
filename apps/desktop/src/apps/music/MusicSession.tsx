import { memo, useDeferredValue, useEffect, useMemo, useRef, type CSSProperties, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import './studio-session.css';
import { Button, IconButton, NumberField, Select, Slider } from '../../ui';
import { FOLLOW_NAMES, type Follow, SIGNATURE_UNITS, barBeats, meterOf, sceneCount, sceneName, type Clip, type Signature, type Song, type SongNote, type Track } from './song-format';
import { SCENE_FOLLOW_NAMES, sceneSettingsOf, sceneSettingsWords } from './studio-scenes';
import type { SessionPlaying, SessionQueued } from './studio-engine';
import { CLIP_DRAG } from './studio-moves';
import { recordsNotes } from './studio-session-record';
import { dbToGain, gainToDb } from './StudioMixer';
import { override } from './studio-auto';
import { Loudness, useSongShape } from './StudioSections';
import { songOfScenes } from './studio-scene-shape';
import { Mark, markOf, playedBy } from './StudioMarks';

/**
 * Music's Session view (docs/design/looks 96-music, 6-session): tracks as rows, as in Arrange, and the song's parts
 * across, each a scene. A clip is a short loop, drawn as a circle of its own notes with a hand that goes round as it
 * plays; it starts on the next bar and goes round until its track is stopped or another clip on it is launched. A
 * scene's block at the top starts every clip under it. The Arrange view is the song from start to end; this is for
 * trying parts against each other, and playing them.
 */
const ICON = (d: string) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
const PLAY = ICON('M7 5l8 5-8 5z');
const ADD = ICON('M10 4.5v11M4.5 10h11');
const STOP = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1.500" /></svg>;
const TEMPO = ICON('M7.5 16.5h5l-1.8-12h-1.4zM10 12.5l3.5-6');
const CLEAR = ICON('M6 6l8 8M14 6l-8 8');
const UNITS = SIGNATURE_UNITS.map((u) => ({ value: String(u), label: String(u) }));

/** A clip's notes round a circle, from the top: how far round is when, how far out is how high. */
const Disc = memo(function Disc({ notes, length }: { notes: readonly SongNote[]; length: number }) {
  const d = useMemo(() => {
    const shown = notes.slice(0, 400), pitches = shown.map((n) => n.pitch), lo = Math.min(...pitches), hi = Math.max(...pitches);
    const at = (r: number, turn: number) => `${(r * Math.sin(turn)).toFixed(2)} ${(-r * Math.cos(turn)).toFixed(2)}`;
    return shown.map((n) => {
      const r = 25 * (0.36 + 0.52 * (hi === lo ? 0.6 : (n.pitch - lo) / (hi - lo)));
      const a = (n.start / length) * 2 * Math.PI, sweep = Math.min(Math.PI * 1.98 - 0.01, Math.max(0.09, (Math.min(n.length, length - n.start) / length) * 2 * Math.PI - 0.04));
      return `M${at(r, a)}A${r.toFixed(2)} ${r.toFixed(2)} 0 ${sweep > Math.PI ? 1 : 0} 1 ${at(r, a + sweep)}`;
    }).join('');
  }, [notes, length]);
  return <><circle className="studio-disc-face" r="25" /><path className="studio-disc-notes" d={d} /></>;
});

/** An audio clip has no notes to draw: a wave round the same circle. */
const WAVE = (() => {
  const n = 72;
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI, h = 2 + 5 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.37));
    return `M${(Math.sin(a) * (16 - h)).toFixed(2)} ${(-Math.cos(a) * (16 - h)).toFixed(2)}L${(Math.sin(a) * (16 + h)).toFixed(2)} ${(-Math.cos(a) * (16 + h)).toFixed(2)}`;
  }).join('');
})();

/** How far round, as a ring: a scene playing, or one waiting for its bar. */
function Ring({ at }: { at: number }) {
  const all = 2 * Math.PI * 8;
  return <svg className="studio-scene-ring" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="8" /><circle cx="11" cy="11" r="8" strokeDasharray={`${(at * all).toFixed(2)} ${all.toFixed(2)}`} transform="rotate(-90 11 11)" /></svg>;
}

export function SessionGrid({ song, selected, chosen, playing, queued, beat, onSelect, onChoose, onCreate, onLaunch, onLaunchScene, onStopAll, onSceneName, onSceneMenu, onAddScene, onClipMenu, onIdea, onTrackMenu, onOpenSound, onTrack, level, songPath, busy, onDropClip, dropDevice, armed = null, take = null, onRecord, armedInputs = [], onArm, sceneTempo = false, onSceneTempo, onSceneSetting }: {
  song: Song;
  selected: string | null;
  /** The chosen clip's slot on the selected track, shown in the bottom area. */
  chosen: number | null;
  playing: SessionPlaying;
  queued: SessionQueued;
  /** Beats since Play, for how far round each playing clip is. */
  beat: number;
  onSelect: (trackId: string) => void;
  onChoose: (trackId: string, slot: number) => void;
  onCreate: (trackId: string, slot: number) => void;
  onLaunch: (trackId: string, slot: number | null) => void;
  onLaunchScene: (slot: number) => void;
  onStopAll: () => void;
  onSceneName: (slot: number, name: string) => void;
  onAddScene: () => void;
  onSceneMenu: (slot: number, x: number, y: number, rename: () => void) => void;
  /** Mobius's own idea for an empty place: a loop that fits the song there. */
  onIdea: (trackId: string, slot: number) => void;
  onTrackMenu: (track: Track, x: number, y: number) => void;
  onOpenSound: (trackId: string) => void;
  /** A change to one track (its level, mute or solo), as one Undo step per `tag`. */
  onTrack: (trackId: string, fn: (t: Track) => void, tag?: string) => void;
  /** How loud a track is now, left and right in dB; null when nothing is heard. */
  level: (trackId: string) => [number, number] | null;
  /** The song's file, to hear how loud each scene is, and whether it is playing (it is not listened to then). */
  songPath: string | undefined;
  busy: boolean;
  onClipMenu: (trackId: string, slot: number, x: number, y: number) => void;
  /** A clip dragged onto a slot: moved there, or copied with Ctrl held (Live 12, 7.4). */
  onDropClip: (from: { trackId: string; slot: number }, to: { trackId: string; slot: number }, copy: boolean) => void;
  /** The armed track (a MIDI track chosen, or an audio track armed): its empty slots get a Clip Record button (Live 12, 19.3.2). */
  /** The audio tracks armed to record their inputs, and arming one (its Arm button, 19.1): an audio track's head has one. */
  armedInputs?: string[];
  /** Arming or disarming one; `several` (Ctrl or Shift held) arms it beside the others. */
  onArm?: (trackId: string, several: boolean) => void;
  armed?: string | null;
  /** The slot a take is going into, shown recording. */
  take?: { trackId: string; slot: number; overdub: boolean } | null;
  onRecord?: (trackId: string, slot: number) => void;
  /** Where a Browser item or a device can be dropped: on a track's column, or (null) in the space after the tracks for a new one (Live 12, 18.2). */
  dropDevice?: (trackId: string | null) => { onDragOver: (e: DragEvent<HTMLElement>) => void; onDrop: (e: DragEvent<HTMLElement>) => void };
  /** Whether the scenes show their tempo and time signature controls (Live 12, 7.2.1: hidden until revealed). */
  sceneTempo?: boolean;
  onSceneTempo?: (shown: boolean) => void;
  /** A scene's tempo or time signature set, or cleared with null. */
  onSceneSetting?: (slot: number, change: { tempo?: number | null; signature?: Signature | null; follow?: Follow | null }) => void;
}) {
  // A slot takes a Session clip dragged onto it; the drop reads which one from the drag's data.
  // A device or Browser item dropped on a slot goes on its track.
  const dropOn = (trackId: string, slot: number) => ({
    onDragOver: (e: DragEvent<HTMLDivElement>) => { if (Array.from(e.dataTransfer.types).includes(CLIP_DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = e.ctrlKey || e.metaKey ? 'copy' : 'move'; } else dropDevice?.(trackId).onDragOver(e); },
    onDrop: (e: DragEvent<HTMLDivElement>) => {
      const raw = e.dataTransfer.getData(CLIP_DRAG);
      if (!raw) { dropDevice?.(trackId).onDrop(e); return; }
      e.preventDefault();
      try { const from = JSON.parse(raw) as { trackId: string; slot: number }; onDropClip(from, { trackId, slot }, e.ctrlKey || e.metaKey); } catch { /* not a clip */ }
    },
  });
  const scenes = sceneCount(song), perBar = barBeats(song);
  const soloed = song.tracks.some((t) => t.solo);
  // How loud each scene is, heard in the background: its clips laid one scene after another.
  const calm = useDeferredValue(song);
  const laid = useMemo(() => songOfScenes(calm), [calm]);
  const shape = useSongShape(songPath && `${songPath}#scenes`, laid?.song ?? null, busy, songPath);
  // Each track's level moves its slider's fill, off React's clock.
  const levels = useRef(new Map<string, HTMLDivElement | null>());
  const heard = useRef({ level, song });
  heard.current = { level, song };
  useEffect(() => {
    let frame = 0;
    const last = new Map<string, number>();
    const tick = () => {
      for (const t of heard.current.song.tracks) {
        const el = levels.current.get(t.id);
        if (!el) continue;
        const m = heard.current.level(t.id), top = (gainToDb(t.volume) + 60) / 60;
        // It falls slowly, so a hit is seen.
        const at = Math.max(m ? Math.min(top, Math.max(0, (Math.max(m[0], m[1]) + 60) / 60)) : 0, (last.get(t.id) ?? 0) - 0.008);
        if (Math.abs(at - (last.get(t.id) ?? -1)) < 0.002) continue;
        last.set(t.id, at);
        el.style.setProperty('--level', `${(at * 100).toFixed(1)}%`);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  const names = useRef(new Map<number, HTMLInputElement | null>());
  const rename = (i: number) => { const el = names.current.get(i); el?.focus(); el?.select(); };
  const until = Math.max(1, Math.ceil(Math.ceil(beat / perBar - 1e-9) * perBar - beat - 1e-9) || perBar);
  const tile = (clip: Clip, t: Track, i: number) => {
    const now = playing[t.id], on = now?.slot === i, waiting = queued[t.id] === i;
    const length = clip.bars * perBar;
    const round = on && now ? (((beat - now.start) % length) + length) % length / length : 0;
    const isChosen = selected === t.id && chosen === i;
    const taking = take?.trackId === t.id && take.slot === i;
    return (
      <div key={i} role="gridcell" className="studio-slot" data-playing={on || undefined} data-recording={taking || undefined} data-queued={waiting || undefined} aria-selected={isChosen} {...dropOn(t.id, i)}
        onContextMenu={(e: ReactMouseEvent) => { e.preventDefault(); onClipMenu(t.id, i, e.clientX, e.clientY); }}>
        <button type="button" className="studio-clip-launch" aria-label={`Launch ${clip.name}, scene ${sceneName(song, i)}`} aria-pressed={on} title={taking ? (take!.overdub ? 'Overdubbing: what you play goes into the loop. Press Session record to stop' : 'Recording: press to stop and loop what you played') : on ? 'Playing: press to start it over' : 'Starts on the next bar'} onClick={() => onLaunch(t.id, i)}>
          <svg viewBox="-25 -25 50 50" aria-hidden="true">
            {clip.audio ? <><circle className="studio-disc-face" r="25" /><path className="studio-disc-notes studio-disc-wave" d={WAVE} /></> : <Disc notes={clip.notes} length={length} />}
            <path className="studio-disc-play" d="M-5 -7.500 8 0-5 7.500Z" />
            {on && <path className="studio-disc-hand" d="M0 -3V-24.500" style={{ rotate: `${(round * 360).toFixed(1)}deg` }} />}
          </svg>
        </button>
        <button type="button" className="studio-clip-body" aria-label={`${clip.name}, ${clip.bars} ${clip.bars === 1 ? 'bar' : 'bars'}${clip.follow ? `, then ${FOLLOW_NAMES[clip.follow.a]}` : ''}`} aria-pressed={isChosen} title="Open its notes" onClick={() => onChoose(t.id, i)}
          draggable onDragStart={(e) => { e.dataTransfer.setData(CLIP_DRAG, JSON.stringify({ trackId: t.id, slot: i })); e.dataTransfer.effectAllowed = 'copyMove'; }}>
          <span className="studio-clip-name">{clip.name}</span>
          {/* It has Follow Actions (Live 12, 16.7): a small arrow, as Live marks such a clip. */}
          {clip.follow && <span className="studio-clip-follow" title={`Then ${FOLLOW_NAMES[clip.follow.a]}${clip.follow.chance < 1 ? ` (${Math.round(clip.follow.chance * 100)}%) or ${FOLLOW_NAMES[clip.follow.b]}` : ''}`} aria-hidden="true">↻</span>}
        </button>
      </div>
    );
  };
  return (
    <div className="studio-session" role="grid" aria-label="Clips" data-scene-tempo={sceneTempo || undefined} style={{ ['--scenes' as string]: scenes }} {...dropDevice?.(null)}>
      <div className="studio-session-row studio-session-heads" role="row">
        <div role="columnheader" aria-label="Tracks" className="studio-session-corner">
          <Button kind="quiet" className="studio-stop-all" icon={STOP} title="Stop every clip at the next bar" onClick={onStopAll}>Stop all</Button>
          {onSceneTempo && <IconButton className="studio-scene-tempo-toggle" label="Scene settings" pressed={sceneTempo} icon={TEMPO}
            title={sceneTempo ? 'Hide scene settings' : 'Show scene settings: a tempo and time signature the song takes when the scene is launched, and what plays after it'} onClick={() => onSceneTempo(!sceneTempo)} />}
        </div>
        {Array.from({ length: scenes }, (_, i) => {
          const set = sceneSettingsOf(song, i), words = sceneSettingsWords(set);
          const own = song.tracks.filter((t) => t.slots?.[i]);
          const on = own.length > 0 && own.every((t) => playing[t.id]?.slot === i);
          const next = own.length > 0 && !on && own.every((t) => queued[t.id] === i || playing[t.id]?.slot === i);
          const bars = Math.max(0, ...own.map((t) => t.slots![i]!.bars));
          const from = Math.max(0, ...own.map((t) => playing[t.id]?.start ?? 0));
          const part = laid?.scenes[i];
          return (
            <div key={i} role="columnheader" className="studio-scene" data-playing={on || undefined} data-queued={next || undefined}
              onContextMenu={(e) => { e.preventDefault(); onSceneMenu(i, e.clientX, e.clientY, () => rename(i)); }}>
              <div className="studio-scene-block" onDoubleClick={() => rename(i)}>
                {shape && part && <Loudness shape={shape} from={part.from} to={part.to} />}
                {/* The whole block launches; its name is typed over in place (double-click, or Rename in its menu). */}
                <button type="button" className="studio-scene-launch" aria-pressed={on} aria-label={`Launch scene ${sceneName(song, i)}${words ? `, ${words}` : ''}`} title={words ? `Launch every clip here on the next bar, at ${words}. Double-click to name it` : 'Launch every clip here on the next bar. Double-click to name it'} onClick={() => onLaunchScene(i)}>
                  {on || next ? <Ring at={on ? (((beat - from) % (bars * perBar)) + bars * perBar) % (bars * perBar) / (bars * perBar) : 1 - until / perBar} /> : PLAY}
                </button>
                <input ref={(el) => { names.current.set(i, el); }} className="studio-scene-name" aria-label={`Scene ${i + 1} name`} placeholder={`Scene ${i + 1}`} value={song.scenes?.[i] ?? ''} maxLength={40}
                  onChange={(e) => onSceneName(i, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); e.currentTarget.blur(); } }} />
                <span className="studio-scene-about">{on ? 'Playing' : next ? `Next, in ${until} beat${until === 1 ? '' : 's'}` : bars ? `${bars} bar${bars === 1 ? '' : 's'}${words ? ` · ${words}` : ''}` : words || 'Empty'}</span>
              </div>
              {sceneTempo && onSceneSetting && (
                  <span className="studio-scene-set" role="group" aria-label={`Scene ${i + 1} settings`}>
                    <span className="studio-scene-field" data-unset={set?.tempo === undefined || undefined}>
                      <NumberField label="Scene tempo" hideLabel value={set?.tempo ?? song.tempo} min={30} max={300} step={1} bigStep={10} decimals={0} width={3}
                        onChange={(v) => onSceneSetting(i, { tempo: v })} />
                    </span>
                    <span className="studio-scene-field" data-unset={!set?.signature || undefined}>
                      <NumberField label="Scene beats in a bar" hideLabel value={(set?.signature ?? meterOf(song))[0]} min={1} max={32} step={1} decimals={0} width={2}
                        onChange={(v) => onSceneSetting(i, { signature: [v, (set?.signature ?? meterOf(song))[1]] })} />
                      <span aria-hidden="true">/</span>
                      <Select label="Scene beat unit" hideLabel quiet value={String((set?.signature ?? meterOf(song))[1])} choices={UNITS}
                        onChange={(u) => onSceneSetting(i, { signature: [(set?.signature ?? meterOf(song))[0], Number(u)] })} />
                    </span>
                    {(() => {
                      // The scene's follow action (16.7): what is launched once it has played a while; Jump by the scene's name.
                      const f = set?.follow;
                      const bar = barBeats(song);
                      const then = f ? (f.a === 'jump' ? `jump:${f.jump ?? 0}` : f.a) : 'none';
                      const choices = [...Object.entries(SCENE_FOLLOW_NAMES).map(([value, label]) => ({ value, label: label! })), ...Array.from({ length: scenes }, (_, k) => ({ value: `jump:${k}`, label: `Scene ${sceneName(song, k)}` }))];
                      const afters = [1, 2, 4, 8, 16].map((b) => ({ value: String(b * bar), label: b === 1 ? '1 bar' : `${b} bars` }));
                      return <>
                        <Select inline label="Then" value={then} choices={choices} onChange={(v) => {
                          if (v === 'none') { onSceneSetting(i, { follow: null }); return; }
                          const time = f?.time ?? 4 * bar;
                          onSceneSetting(i, { follow: v.startsWith('jump:') ? { a: 'jump', b: 'none', chance: 1, time, jump: Number(v.slice(5)) } : { a: v as Follow['a'], b: 'none', chance: 1, time } });
                        }} />
                        {f && <Select inline hideLabel label="Follow after" value={afters.some((a) => Number(a.value) === f.time) ? String(f.time) : String(4 * bar)} choices={afters}
                          onChange={(v) => onSceneSetting(i, { follow: { ...f, time: Number(v) } })} />}
                      </>;
                    })()}
                    {(set?.tempo !== undefined || set?.signature) && <IconButton className="studio-scene-clear" label={`Clear scene ${i + 1} tempo and time signature`} title="Return to default: the scene leaves the song’s tempo and time signature as they are" icon={CLEAR}
                      onClick={() => onSceneSetting(i, { tempo: null, signature: null })} />}
                  </span>
                )}
            </div>
          );
        })}
        <button type="button" className="studio-add-scene" aria-label="Add scene" title="Add scene" onClick={onAddScene}>{ADD}</button>
      </div>
      {song.tracks.map((t, n) => {
        const style = { '--tc': `var(--c-${t.color})` } as CSSProperties;
        const muted = t.muted || (soloed && !t.solo);
        return (
          <div key={t.id} className="studio-session-row" role="row" aria-label={t.name} style={style} data-muted={muted || undefined}>
            <div role="rowheader" className="studio-session-head" aria-current={selected === t.id || undefined} {...dropDevice?.(t.id)}
              onContextMenu={(e) => { e.preventDefault(); onSelect(t.id); onTrackMenu(t, e.clientX, e.clientY); }}>
              <span className="studio-track-no" aria-hidden="true" title={`Track ${n + 1}: ${playedBy(t)}`}><Mark kind={markOf(t)} /></span>
              <button type="button" className="studio-session-name" title="Double-click to open its sound" onClick={() => onSelect(t.id)} onDoubleClick={() => onOpenSound(t.id)}>{t.name}</button>
              {(playing[t.id] || typeof queued[t.id] === 'number') && <IconButton className="studio-clip-stop" label={`Stop ${t.name}`} title="Stop this track's clip at the next bar" icon={STOP} onClick={() => onLaunch(t.id, null)} />}
              {t.kind === 'audio' && onArm && <button type="button" className="studio-ms studio-arm" aria-label={`Arm ${t.name}`} title="Arm to record its input (Ctrl+click to arm several)" aria-pressed={armedInputs.includes(t.id)}
                onClick={(e) => onArm(t.id, e.ctrlKey || e.metaKey || e.shiftKey)}><svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true"><circle cx="5" cy="5" r="4" fill="currentColor" /></svg></button>}
              <button type="button" className="studio-ms" aria-label={`Mute ${t.name}`} title="Mute (M)" aria-pressed={t.muted} onClick={() => onTrack(t.id, (x) => { x.muted = !x.muted; })}>M</button>
              <button type="button" className="studio-ms" aria-label={`Solo ${t.name}`} title="Solo (S)" aria-pressed={t.solo} onClick={() => onTrack(t.id, (x) => { x.solo = !x.solo; })}>S</button>
              <div ref={(el) => { levels.current.set(t.id, el); }} className="studio-session-level">
                <Slider label={`${t.name} volume`} hideLabel hideValue value={gainToDb(t.volume)} min={-60} max={0} step={0.5} origin={-60} reset={gainToDb(0.8)} tint="linear-gradient(to right, var(--tc) var(--level, 0%), var(--level-off) var(--level, 0%))"
                  format={(v) => (v <= -60 ? '−∞ dB' : `${String(v).replace('-', '−')} dB`)} onChange={(v) => onTrack(t.id, (x) => { x.volume = dbToGain(v); override(x, 'volume'); }, 'volume')} />
              </div>
            </div>
            {Array.from({ length: scenes }, (_, i) => {
              const clip = t.slots?.[i] ?? null, where = `${t.name}, scene ${sceneName(song, i)}`;
              if (!clip) {
                const records = (recordsNotes(t) || armed === t.id) && !!onRecord;
                return (
                  <div key={i} role="gridcell" className="studio-slot" data-empty {...dropOn(t.id, i)}>
                    <button type="button" className="studio-slot-empty" aria-label={`New clip on ${where}`} title="New clip, to write its notes" onClick={() => onCreate(t.id, i)} />
                    {t.kind !== 'audio' || records ? <span className="studio-slot-ways">
                      {records && <button type="button" className="studio-clip-record" aria-label={`Record into ${where}`} title={t.kind === 'audio' ? 'Record its input into a new clip here, then press its circle to loop it' : 'Record a new clip here: play it with the computer keyboard, then press its circle to loop it'} onClick={() => onRecord(t.id, i)}>Record</button>}
                      {t.kind !== 'audio' && !t.frozen && <button type="button" aria-label={`Idea for ${where}`} title="A loop that fits here, in the song's key and over this scene's chords" onClick={() => onIdea(t.id, i)}>Idea</button>}
                    </span> : null}
                  </div>
                );
              }
              return tile(clip, t, i);
            })}
          </div>
        );
      })}
    </div>
  );
}
