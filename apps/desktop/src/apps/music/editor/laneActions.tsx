/** The editor's keys, and the lines that move a setting along the song. */
import type { Track } from '../song-format';
import { addTake } from '../music-takes';
import { type AutoChoice, autoChoices, setAuto, fromLane, toLane, laneEmpty } from '../music-auto';
import { type AutomationPoint, replaceStretch, takeStretch, type LineShape, shapePoints, laneValueAt, simplify, LINE_SHAPES, LINE_SHAPE_NAMES } from '../../../ui';
import type { ContextMenuItem } from '../../../common/basics/ContextMenu';
import type { WithSavingSong } from './savingSong';

export function laneActions(w: WithSavingSong) {
  const {
    pageKeys, capture, exportWav, view, recordJam, record, setShowAuto, track, setTrack, setLoop, showAuto, editing,
    detail, noSide, aside, setDraw, lanePick, setLanePick, laneKey, drumView, others, setFocusOthers, setClick, setEditing, setDetail,
    setView, page, range, timeCommand, timePiece, clip, clipAt, duplicateClip, deleteClip, groupChosen, chosenRows,
    song, ungroupChosen, deleteGroupNamed, setGroup, duplicateTrack, deleteTrack, openNotes, autoLane, autoLine,
    setAutoLane, setAutoLine, bw, cycle, perBar, total, setLaneCopy, laneCopy, setSelected, setMenu, draw,
  } = w;
  pageKeys.current = (e, t) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (!mod && !e.altKey && e.shiftKey && e.key === 'F9') { capture(); return true; }
    if (mod && e.shiftKey && !e.altKey && k === 'e') { void exportWav(); return true; }
    if (!mod && !e.altKey && e.key === 'F9') { if (view === 'session') recordJam(); else record(); return true; }
    if (!mod && !e.altKey && k === 'a' && view === 'arrange') { setShowAuto((a) => !a); return true; }
    // Take lanes (Live's keys): Ctrl+Alt+U shows or hides the chosen track's, Shift+Alt+T adds one.
    if (mod && e.altKey && !e.shiftKey && k === 'u' && view === 'arrange' && track?.takes?.length) { setTrack(track.id, (v) => { if (v.takesShown) delete v.takesShown; else v.takesShown = true; }); return true; }
    if (!mod && e.altKey && e.shiftKey && k === 't' && view === 'arrange' && track && !track.frozen) { setTrack(track.id, (v) => { addTake(v); v.takesShown = true; }); return true; }
    if (!mod && !e.altKey && k === 'l') { setLoop((l) => !l); return true; }
    if (!mod && !e.altKey && k === 'b' && showAuto && view === 'arrange' && !(editing && detail === 'notes' && t.closest('.studio-roll'))) { setDraw((d) => !d); return true; }
    if (e.key === 'Escape' && lanePick) { setLanePick(null); return true; }
    if (lanePick && laneKey.current?.(e, k, mod)) return true;
    if (!mod && !e.altKey && k === 'b' && editing && detail === 'notes' && drumView !== 'steps') { setDraw((d) => !d); return true; }
    if (!mod && !e.altKey && k === 'n' && editing && detail === 'notes' && others.length > 0) { setFocusOthers((f) => !f); return true; }
    if (!mod && !e.altKey && k === 'k') { setClick((c) => !c); return true; }
    // Alt+1 and Alt+2 switch between Session and Arrange from anywhere; Tab does too while the focus is on the page or
    // the timeline itself, not on a clip or a control (where Tab moves on as usual).
    // Clip View and Device View (Live 12, 23.1: Ctrl+Alt+3 and Ctrl+Alt+4), for the selected track.
    if (mod && e.altKey && !e.shiftKey && (e.code === 'Digit3' || e.code === 'Digit4') && track) { setEditing(true); setDetail(e.code === 'Digit3' ? 'notes' : 'device'); return true; }
    // The mixer, where it is one of the foot's places; on its second press the chosen track's sound is back.
    if (noSide && !aside.mixer && mod && e.altKey && !e.shiftKey && k === 'm') { setEditing(true); setDetail((d) => (d === 'mixer' ? 'sound' : 'mixer')); return true; }
    if (e.altKey && !mod && !e.shiftKey && (e.key === '1' || e.key === '2')) { setView(e.key === '1' ? 'session' : 'arrange'); return true; }
    if (e.key === 'Tab' && !e.shiftKey && !mod && !e.altKey && (t === page.current || t.classList.contains('studio-arrange'))) { setView((v) => (v === 'session' ? 'arrange' : 'session')); return true; }
    // Shift+Tab switches the bottom area between the chosen track's notes and its devices, opening it if it's shut.
    if (e.key === 'Tab' && e.shiftKey && !mod && !e.altKey && track) { if (!editing) { setEditing(true); setDetail('device'); } else setDetail((d) => (d === 'notes' ? (noSide ? 'sound' : 'device') : 'notes')); return true; }
    // Time commands on the bars looped (Live 12, 6.6), in Arrange.
    if (view === 'arrange' && range && mod && !e.altKey) {
      if (!e.shiftKey && k === 'i') { timeCommand('insert'); return true; }
      if (e.shiftKey && k === 'd') { timeCommand('duplicate'); return true; }
      if (e.shiftKey && (e.key === 'Delete' || e.key === 'Backspace')) { timeCommand('delete'); return true; }
      if (e.shiftKey && k === 'x') { timeCommand('cut'); return true; }
      if (e.shiftKey && k === 'c') { timeCommand('copy'); return true; }
    }
    if (view === 'arrange' && timePiece && mod && e.shiftKey && !e.altKey && k === 'v') { timeCommand('paste'); return true; }
    if (track && clip && clipAt !== null && t.closest('.studio-session')) {
      if (mod && k === 'd') { duplicateClip(track.id, clipAt); return true; }
      if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) { deleteClip(track.id, clipAt); return true; }
    }
    if (t.closest('.studio-tracks')) {
      if (mod && !e.shiftKey && !e.altKey && k === 'g') { groupChosen(); return true; }
      // A group chosen on its own: its keys, as a track's.
      const g = chosenRows.size === 1 ? song.groups?.find((x) => chosenRows.has(x.id)) : undefined;
      if (g && t.closest('.studio-group-track')) {
        if (mod && e.shiftKey && k === 'g') { ungroupChosen(g.id); return true; }
        if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) { deleteGroupNamed(g.id); return true; }
        if (!mod && k === 'm') { setGroup(g.id, (v) => { if (v.muted) delete v.muted; else v.muted = true; }); return true; }
        if (!mod && k === 's') { setGroup(g.id, (v) => { if (v.solo) delete v.solo; else v.solo = true; }); return true; }
        return false;
      }
      if (mod && e.shiftKey && k === 'g' && track?.group) { ungroupChosen(track.group); return true; }
    }
    if (!track || !t.closest('.studio-tracks')) return false;
    if (mod && k === 'd') { duplicateTrack(track.id); return true; }
    if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) { deleteTrack(track.id); return true; }
    if (!mod && k === 'm') { setTrack(track.id, (v) => { v.muted = !v.muted; }); return true; }
    if (!mod && k === 's') { setTrack(track.id, (v) => { v.solo = !v.solo; }); return true; }
    if (!mod && e.key === 'Enter' && t.tagName !== 'BUTTON') { openNotes(track.id); return true; }
    return false;
  };
  // A track's automation lines: the ones chosen, or those that move (four at most), or Volume.
  const lanesOf = (t: Track): AutoChoice[] => {
    const choices = autoChoices(t, song.returns);
    const shown = (autoLane[t.id] ?? []).flatMap((n) => choices.find((c) => c.name === n) ?? []);
    if (shown.length) return shown;
    const drawn = choices.filter((c) => t.auto?.[c.name]?.length).slice(0, 4);
    return drawn.length ? drawn : [choices[0]!];
  };
  /** The line of a track that the pointer draws. */
  const lineOf = (t: Track): string => { const all = lanesOf(t); return (all.find((l) => l.name === autoLine[t.id]) ?? all[0]!).name; };
  const showLanes = (id: string, names: string[], draws?: string) => { setAutoLane((m) => ({ ...m, [id]: names })); if (draws) setAutoLine((m) => ({ ...m, [id]: draws })); };
  const moreLines = (t: Track, shown: readonly AutoChoice[]): ContextMenuItem[] => {
    const now = shown.map((l) => l.name);
    const left = autoChoices(t, song.returns).filter((c) => !now.includes(c.name));
    const drawn = left.filter((c) => t.auto?.[c.name]?.length);
    return [
      ...(drawn.length > 1 ? [{ label: `Every line that moves (${drawn.length} more)`, run: () => showLanes(t.id, [...now, ...drawn.map((c) => c.name)]) }] : []),
      ...left.map((c, i) => ({ label: `${c.label}${t.auto?.[c.name]?.length ? ' •' : ''}`, separated: i === 0 && drawn.length > 1, run: () => showLanes(t.id, [...now, c.name], c.name) })),
    ];
  };
  const setLane = (id: string, lane: AutoChoice, next: readonly AutomationPoint[], tag = '') => setTrack(id, (x) => setAuto(x, lane.name, fromLane(next, x.auto?.[lane.name] ?? [], lane)), tag);
  // Steps of a beat, or of a quarter of one zoomed in far enough to place them.
  const laneGrid = bw >= 48 ? 0.25 : 1;
  /** What a lane's menu and keys work on: the stretch picked in it, else the bars looped, else the bar pressed on. */
  const laneStretch = (id: string, beat: number) => {
    if (lanePick?.lane === id) return lanePick;
    if (range && cycle) return cycle;
    const from = Math.floor(beat / perBar) * perBar;
    return { from, to: Math.min(total, from + perBar) };
  };
  const laneDo = (t: Track, lane: AutoChoice, from: number, to: number) => {
    const line = toLane(t.auto?.[lane.name] ?? [], lane), empty = laneEmpty(lane);
    const put = (a: number, b: number, inner: AutomationPoint[]) => setLane(t.id, lane, replaceStretch(line, a, b, inner, empty));
    const paste = (piece: { points: AutomationPoint[]; beats: number }, at: number) => { const b = Math.min(total, at + piece.beats); if (b > at) put(at, b, takeStretch(piece.points, 0, b - at).map((p) => ({ ...p, beat: p.beat + at }))); };
    const cut = { points: takeStretch(line, from, to, empty), beats: to - from };
    return {
      line,
      shape: (s: LineShape) => put(from, to, shapePoints(s, from, to, laneValueAt(line, from, empty), laneValueAt(line, to, empty))),
      copy: () => setLaneCopy(cut),
      paste: () => { if (laneCopy) paste(laneCopy, from); },
      duplicate: () => { paste(cut, to); if (to < total) setLanePick({ lane: `${t.id} ${lane.name}`, from: to, to: Math.min(total, to + to - from) }); },
      simplify: () => { const part = takeStretch(line, from, to, empty); put(from, to, simplify(part, 0.02).map((p) => ({ ...p, beat: p.beat + from }))); },
      // Taken out, the line runs straight across from where it was before to where it is after.
      clear: () => { const kept = line.filter((p) => p.beat < from - 1e-6 || p.beat > to + 1e-6); setLane(t.id, lane, kept); },
    };
  };
  const laneMenu = (t: Track, lane: AutoChoice, at: { x: number; y: number; beat: number }) => {
    const { from, to } = laneStretch(`${t.id} ${lane.name}`, at.beat);
    const act = laneDo(t, lane, from, to);
    setSelected(t.id);
    setLanePick({ lane: `${t.id} ${lane.name}`, from, to });
    setMenu({ x: at.x, y: at.y, label: `${lane.label} line`, items: [
      ...LINE_SHAPES.map((s) => ({ label: LINE_SHAPE_NAMES[s], separated: s === 'sine', run: () => act.shape(s) })),
      { label: 'Copy', keys: 'Ctrl+C', separated: true, run: act.copy },
      { label: 'Paste', keys: 'Ctrl+V', disabled: !laneCopy, run: act.paste },
      { label: 'Duplicate', keys: 'Ctrl+D', disabled: to >= total, run: act.duplicate },
      { label: 'Simplify', disabled: act.line.length < 3, run: act.simplify },
      { label: draw ? 'Turn draw mode off' : 'Turn draw mode on', keys: 'B', separated: true, run: () => setDraw((d) => !d) },
      { label: 'Take out these points', keys: 'Delete', separated: true, disabled: !act.line.some((p) => p.beat >= from && p.beat <= to), run: act.clear },
      { label: 'Take out the whole line', disabled: act.line.length === 0, run: () => setLane(t.id, lane, []) },
    ] });
  };
  laneKey.current = (e, k, mod) => {
    if (!lanePick || e.altKey || e.shiftKey) return false;
    const [id, ...rest] = lanePick.lane.split(' ');
    const t = song.tracks.find((x) => x.id === id);
    const lane = t && autoChoices(t, song.returns).find((c) => c.name === rest.join(' '));
    if (!t || !lane) return false;
    const act = laneDo(t, lane, lanePick.from, lanePick.to);
    if (mod && k === 'c') act.copy(); else if (mod && k === 'x') { act.copy(); act.clear(); } else if (mod && k === 'v') act.paste(); else if (mod && k === 'd') act.duplicate();
    else if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) act.clear(); else return false;
    return true;
  };
  const ticks = Math.max(1, [1, 2, 4, 8, 16].find((n) => n * perBar * bw >= (noSide ? 110 : 56)) ?? 16);
  return {
    lanesOf, lineOf, showLanes, moreLines, setLane, laneGrid, laneDo, laneMenu, ticks,
  };
}

export type WithLaneActions = WithSavingSong & ReturnType<typeof laneActions>;
