/** A track's menus and its row, frozen tracks, and what each changed track says. */
import { flattenTrack } from '../studio-clip-edit';
import { type Track, trackNotes, type GroupTrack, heard as isHeard, meterOf } from '../song-format';
import type { CSSProperties } from 'react';
import { addTake } from '../studio-takes';
import { soundInputs, chooseInput, engineReady } from '../studio-engine';
import { leaveGroup, tracksIn, soloInside } from '../studio-groups';
import { clipsOf, notesDiffer, soundChanges, position } from '../studio-view';
import { tempoChanges, secondsAt } from '../studio-tempo';
import { reEnable } from '../studio-auto';
import type { FreezeTrack } from './parts';
import type { WithTimelineActions } from './timelineActions';

export function trackMenus(w: WithTimelineActions) {
  const {
    setExported, setHeardInput, heardInput, setTrack, song, setMenu, songs, freezing, setFreezing, change, openNotes,
    duplicateTrack, chosenRows, groupChosen, deleteTrack, changed, wasSong, perBar, marks, chooseRow, setRows,
    groupMenu, setGroup, total, bw, beat, view,
  } = w;
  /** A track's menu, from a right-click on its header: the same things as its buttons. */
  /** An audio track's input, as Live's Audio From chooser (19.1): the computer's default or one of its inputs. A choice
   *  that isn't plugged in stays chosen, and is used once it is. */
  const inputMenu = async (t: Track, x: number, y: number) => {
    const found = await soundInputs();
    if (!found) { setExported({ text: 'Choosing an input needs the Mobius desktop app.', kind: 'note' }); return; }
    const pick = (name: string | null) => chooseInput(name, setHeardInput);
    const missing = found.using !== null && !found.inputs.some((i) => i.name === found.using);
    // Its channels (Live's Input Channel chooser): the first two as a pair, or any one alone on both sides.
    const channels = Math.min(8, heardInput?.channels || found.inputs.find((i) => i.name === found.using)?.channels || found.inputs[0]?.channels || 2);
    const channel = (c: number | null) => setTrack(t.id, (x) => { delete x.resample; delete x.audioFrom; if (c === null) delete x.input; else x.input = c; });
    // Another track of the song (Live's Audio From a track): what it sends to Main, recorded as it plays.
    const others = song.tracks.filter((o) => o.id !== t.id);
    setMenu({ x, y, label: 'Audio from', items: [
      { label: 'Computer default', checked: found.using === null, run: () => pick(null) },
      ...found.inputs.map((i, n) => ({ label: i.name, checked: found.using === i.name, separated: n === 0, run: () => pick(i.name) })),
      ...(missing ? [{ label: `${found.using} (not connected)`, checked: true, disabled: true, separated: true, run: () => {} }] : []),
      { label: channels > 1 ? 'Inputs 1/2' : 'Input 1', checked: !t.resample && !t.audioFrom && t.input === undefined, separated: true, run: () => channel(null) },
      ...Array.from({ length: channels > 1 ? channels : 0 }, (_, c) => ({ label: `Input ${c + 1}`, checked: !t.resample && !t.audioFrom && t.input === c, run: () => channel(c) })),
      // Live's Resampling: what Main plays, recorded as it plays; the track hears no input, so nothing feeds back.
      { label: 'Resampling (what Main plays)', checked: t.resample === true, separated: true, run: () => setTrack(t.id, (x) => { x.resample = true; delete x.audioFrom; }) },
      ...others.map((o, n) => ({ label: o.name, checked: !t.resample && t.audioFrom === o.id, separated: n === 0, run: () => setTrack(t.id, (x) => { delete x.resample; x.audioFrom = o.id; }) })),
      // A channel chosen on an input with more of them stays chosen, and is used once that input is back.
      ...(t.input !== undefined && t.input >= Math.max(channels, 2) ? [{ label: `Input ${t.input + 1} (not on this input)`, checked: true, disabled: true, run: () => {} }] : []),
      ...monitorItems(t),
    ] });
  };
  /** Renders a track through the engine into Samples/Processed/Freeze and plays that in its place in Arrange. */
  const freeze = async (trackId: string) => {
    if (!songs.page || freezing) return;
    const engine = (await engineReady()) ? (window.mobius?.music as (NonNullable<typeof window.mobius>['music'] & { freeze?: FreezeTrack }) | undefined) : undefined;
    if (!engine?.freeze) { setExported({ text: engine ? 'Freezing needs a newer Mobius desktop app.' : 'Freezing needs the Mobius desktop app.', kind: 'note' }); return; }
    const name = song.tracks.find((t) => t.id === trackId)?.name ?? 'track';
    setFreezing(trackId);
    setExported({ text: `Freezing “${name}”…`, kind: 'busy' });
    try {
      const done = await engine.freeze(songs.page.path, trackId, song);
      if (!done.ok) { setExported({ text: `Couldn’t freeze “${name}”: ${done.message}`, kind: 'note' }); return; }
      setTrack(trackId, (t) => { t.frozen = { file: done.file, ...(done.seconds ? { seconds: done.seconds } : {}) }; });
      setExported(null);
    } catch (err) {
      setExported({ text: `Couldn’t freeze “${name}”: ${err instanceof Error ? err.message : String(err)}`, kind: 'note' });
    } finally { setFreezing(null); }
  };
  const unfreeze = (trackId: string) => setTrack(trackId, (t) => { delete t.frozen; });
  /** Flatten (Live 12, 38.1.4): the frozen track becomes an audio track playing its freeze file; Undo brings it back. */
  const flatten = (trackId: string) => {
    let name = '';
    change((s) => { const flat = flattenTrack(s, trackId); if (flat) name = flat.name; });
    if (name) setExported({ text: `“${name}” is an audio track now. Undo (Ctrl+Z) brings back its instrument and clips.`, kind: 'note' });
  };
  /** An audio track's Monitor choices (Live 12, 19.2): Auto hears its input while armed, In always and in place of
   *  its clips, Off never (armed, it still records). A track recording the song itself has no input to hear. */
  const monitorItems = (t: Track) => t.kind !== 'audio' || t.resample || t.audioFrom ? [] : (['in', undefined, 'off'] as const).map((m, n) => ({
    label: m === 'in' ? 'Monitor In' : m === 'off' ? 'Monitor Off' : 'Monitor Auto', checked: t.monitor === m, separated: n === 0,
    run: () => setTrack(t.id, (v) => { if (m) v.monitor = m; else delete v.monitor; }),
  }));
  const trackMenu = (t: Track, x: number, y: number) => setMenu({ x, y, label: t.name, items: [
    { label: 'Edit notes', keys: 'Enter', disabled: !!t.frozen, run: () => openNotes(t.id) },
    // Freeze (Live 12, 38.1.4): renders the track and plays that, to spare the computer; its mix stays live.
    ...(t.frozen ? [{ label: 'Flatten track', disabled: !t.frozen.seconds, run: () => flatten(t.id) }] : []),
    t.frozen ? { label: 'Unfreeze track', run: () => unfreeze(t.id) } : { label: 'Freeze track', disabled: freezing !== null || (t.kind === 'audio' && t.clips.length === 0), run: () => void freeze(t.id) },
    { action: 'duplicate', keys: 'Ctrl+D', separated: true, run: () => duplicateTrack(t.id) },
    { label: chosenRows.size > 1 && chosenRows.has(t.id) ? 'Group tracks' : 'Group track', keys: 'Ctrl+G', run: groupChosen },
    ...(t.group ? [{ label: 'Take out of group', run: () => change((s) => { leaveGroup(s, t.id); }) }] : []),
    { label: t.muted ? 'Unmute' : 'Mute', keys: 'M', run: () => setTrack(t.id, (v) => { v.muted = !v.muted; }) },
    { label: t.solo ? 'Unsolo' : 'Solo', keys: 'S', run: () => setTrack(t.id, (v) => { v.solo = !v.solo; }) },
    ...(t.autoOff?.length ? [{ label: 'Re-enable automation', separated: true, run: () => setTrack(t.id, (v) => reEnable(v)) }] : []),
    // Take lanes (Live 12's comping): each recorded pass, to pick the best parts of.
    { label: t.takesShown ? 'Hide take lanes' : 'Show take lanes', keys: 'Ctrl+Alt+U', separated: true, disabled: !t.takes?.length, run: () => setTrack(t.id, (v) => { if (v.takesShown) delete v.takesShown; else v.takesShown = true; }) },
    { label: 'Add take lane', keys: 'Shift+Alt+T', disabled: !!t.frozen, run: () => setTrack(t.id, (v) => { addTake(v); v.takesShown = true; }) },
    ...monitorItems(t),
    { action: 'delete', label: 'Delete track', keys: 'Delete', danger: true, separated: true, run: () => deleteTrack(t.id) },
  ] });
  // What Mobius changed, by track and where: "Pad idea, bars 13 to 24", or how it sounds: "Pad: cutoff 4.2 kHz → 1.1 kHz".
  const names = [...changed].flatMap((id) => {
    const t = song.tracks.find((x) => x.id === id);
    if (!t) return [id];
    const was = wasSong?.tracks.find((x) => x.id === id);
    const parts: string[] = [];
    const clips = clipsOf(trackNotes(t), song.bars, perBar);
    if (notesDiffer(was, t) && clips.length > 0) {
      const at = was && marks.find((m) => m.id === id)?.stretches;
      const from = at?.length ? Math.floor(at[0]!.from / perBar) + 1 : clips[0]!.from + 1, to = at?.length ? Math.ceil(at[at.length - 1]!.to / perBar) : clips[clips.length - 1]!.to;
      parts.push(`${t.name}, ${from === to ? `bar ${from}` : `bars ${from} to ${to}`}`);
    }
    const moved = soundChanges(was, t);
    if (moved.length) parts.push(`${t.name}: ${moved.slice(0, 3).map((c) => c.text).join(', ')}${moved.length > 3 ? ` and ${moved.length - 3} more` : ''}`);
    if (parts.length) return parts;
    const words = marks.find((m) => m.id === id)?.words;
    return [words ? `${t.name}: ${words}` : t.name];
  });
  /**
   * A group track's row in Arrange (Live 12, 18.3): its fold, name, mute and solo, and in its lane an overview of the
   * clips of the tracks in it, so a folded group still shows where they play.
   */
  const groupRow = (g: GroupTrack, depth: number) => {
    const inside = tracksIn(song, g.id);
    const half = soloInside(song, g);
    return (
      <div key={g.id} role="listitem" aria-label={`${g.name} group`} tabIndex={-1} className="studio-track studio-group-track" style={{ '--tc': `var(--c-${g.color})`, '--depth': depth } as CSSProperties}
        data-picked={chosenRows.has(g.id) || undefined} data-folded={g.folded || undefined} data-muted={g.muted || (!g.solo && !half && !inside.some((t) => isHeard(song, t))) || undefined}
        onClick={(e) => chooseRow(g.id, e)}>
        <div className="studio-track-head" onContextMenu={(e) => { e.preventDefault(); setRows(new Set([g.id])); groupMenu(g, e.clientX, e.clientY); }}>
          <button type="button" className="studio-group-fold" aria-label={g.folded ? `Unfold ${g.name}` : `Fold ${g.name}`} title={g.folded ? 'Unfold group: show its tracks' : 'Fold group: hide its tracks'} aria-expanded={!g.folded}
            onClick={(e) => { e.stopPropagation(); setGroup(g.id, (v) => { if (v.folded) delete v.folded; else v.folded = true; }); }}>
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <input className="studio-track-name" aria-label="Group name" value={g.name} maxLength={60} onChange={(e) => setGroup(g.id, (x) => { x.name = e.target.value; }, `name:${g.id}`)} />
          <span className="studio-track-sub">{inside.length === 1 ? '1 track' : `${inside.length} tracks`}</span>
          <div className="studio-track-buttons" data-on={g.muted || g.solo || half || undefined}>
            <button type="button" className="studio-ms" aria-label={`Mute ${g.name}`} title="Mute everything in it (M)" aria-pressed={!!g.muted} onClick={(e) => { e.stopPropagation(); setGroup(g.id, (x) => { if (x.muted) delete x.muted; else x.muted = true; }); }}>M</button>
            <button type="button" className="studio-ms" aria-label={`Solo ${g.name}`} title={half ? 'Something in it is soloed. Solo the whole group (S)' : 'Solo everything in it (S)'} aria-pressed={!!g.solo} data-half={half || undefined} onClick={(e) => { e.stopPropagation(); setGroup(g.id, (x) => { if (x.solo) delete x.solo; else x.solo = true; }); }}>S</button>
          </div>
        </div>
        <div className="studio-lane studio-group-lane" style={{ width: total * bw }} aria-hidden="true">
          {inside.flatMap((t, k) => t.clips.filter((c) => c.start < total).map((c) => (
            <span key={`${t.id}:${c.id}`} className="studio-group-clip" style={{ left: c.start * bw, width: Math.max(2, Math.min(c.length, total - c.start) * bw - 1), top: `${8 + (k % 4) * 6}px`, '--tc': `var(--c-${t.color})` } as CSSProperties} data-muted={c.muted || undefined} />
          )))}
        </div>
      </div>
    );
  };
  const pos = position(beat, song.tempo, meterOf(song), view === 'arrange' && tempoChanges(song) ? secondsAt(song, beat) : undefined);
  return {
    inputMenu, unfreeze, flatten, trackMenu, names, groupRow, pos,
  };
}

export type WithTrackMenus = WithTimelineActions & ReturnType<typeof trackMenus>;
