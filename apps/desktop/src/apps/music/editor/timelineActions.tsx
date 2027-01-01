/** The ruler above the song: the loop, places marked in it, and its sections. */
import type { PointerEvent as ReactPointerEvent } from 'react';
import { sectionsOf, deleteSection, moveSection, sectionName, copySection, addSection } from '../studio-sections';
import { pasteTime, copyTime, type TimePiece, cutTime, insertSilence, deleteTime, duplicateTime } from '../studio-time';
import { addLocator, previousLocator, nextLocator, renameLocator, loopToNext, removeLocator } from '../studio-locators';
import { cycleOf } from '../studio-view';
import type { WithTrackActions } from './trackActions';
import type { Later } from './later';

export function timelineActions(w: WithTrackActions, later: Later) {
  const {
    cycleFor, song, range, perBar, timePiece, beat, change, setRange, setTimePiece, setLoop, lastZonePress, loopDrag,
    bw, seek, total, playing, showAuto, track, setLanePick, setMenu, setNaming,
  } = w;
  const cycle = cycleFor(song);
  const loopWords = cycle && range ? (Math.abs(cycle.to - cycle.from - perBar) < 1e-9 ? `bar ${Math.round(cycle.from / perBar) + 1}` : `bars ${Math.round(cycle.from / perBar) + 1} to ${Math.round(cycle.to / perBar)}`) : 'the whole song';
  /**
   * Arrange's time commands (Live 12, 6.6: Insert Silence, Delete Time, Duplicate Time) on the bars looped: every track
   * at once, with automation and locators. Duplicate time moves the loop on to the copy, as Live moves the selection.
   */
  const timeCommand = (kind: 'insert' | 'delete' | 'duplicate' | 'cut' | 'copy' | 'paste') => {
    // Paste time goes in at the start of the playhead's bar, the loop or none.
    if (kind === 'paste') {
      const piece = timePiece;
      if (!piece) return;
      const at = Math.floor(beat / perBar) * perBar;
      change((s) => { pasteTime(s, piece, at); }, 'time:paste');
      setRange({ a: Math.round(at / perBar), b: Math.round((at + piece.beats) / perBar) - 1 });
      return;
    }
    if (!range) return;
    if (kind === 'copy') { const cy = cycleOf(range.a, range.b, song.bars, perBar); setTimePiece(copyTime(song, cy.from, cy.to)); return; }
    if (kind === 'cut') {
      const cy = cycleOf(range.a, range.b, song.bars, perBar);
      let piece: TimePiece | null = null;
      change((s) => { piece = cutTime(s, cy.from, cy.to); }, 'time:cut');
      setTimePiece(piece);
      setRange(null); setLoop(false);
      return;
    }
    const cy = cycleOf(range.a, range.b, song.bars, perBar);
    const len = cy.to - cy.from, bars = Math.round(len / perBar);
    change((s) => { if (kind === 'insert') insertSilence(s, cy.from, len); else if (kind === 'delete') deleteTime(s, cy.from, cy.to); else duplicateTime(s, cy.from, cy.to); }, `time:${kind}`);
    if (kind === 'duplicate') setRange({ a: Math.max(range.a, range.b) + 1, b: Math.max(range.a, range.b) + bars });
    if (kind === 'delete') { setRange(null); setLoop(false); }
  };
  /** A press on the ruler: along its top it picks the bars to loop (twice quickly loops the whole song); below, it moves the playhead. */
  const onRulerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    if (e.clientY - r.top < 11) {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (lastZonePress.current && e.timeStamp - lastZonePress.current < 500) { lastZonePress.current = 0; loopDrag.current = null; setRange(null); setLoop(true); return; }
      lastZonePress.current = 0;
      const bar = Math.max(0, Math.min(song.bars - 1, Math.floor(x / (perBar * bw))));
      loopDrag.current = { a: bar, moved: false };
      setRange({ a: bar, b: bar });
      setLoop(true);
      return;
    }
    seek(Math.max(0, Math.min(total - 1, Math.floor(x / bw))));
  };
  const onRulerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = loopDrag.current;
    if (!d) return;
    const r = e.currentTarget.getBoundingClientRect();
    const bar = Math.max(0, Math.min(song.bars - 1, Math.floor((e.clientX - r.left) / (perBar * bw))));
    if (bar !== d.a) d.moved = true;
    setRange((was) => (was && was.a === d.a && was.b === bar ? was : { a: d.a, b: bar }));
  };
  const jumpTo = (beat: number) => seek(Math.max(0, Math.min(total - 1, beat)));
  const setLocator = (beat: number) => change((s) => { addLocator(s, beat); });
  const stepLocator = (back: boolean) => {
    const to = back ? previousLocator(song.locators, beat, playing) : nextLocator(song.locators, beat);
    if (to) jumpTo(to.beat);
  };
  // Its sections run from one named place to the next (studio-sections.ts).
  const sections = sectionsOf(song);
  const sectionAt = Math.max(0, sections.findLastIndex((x) => x.from <= beat + 1e-6));
  const goToSection = (i: number) => {
    const { lanesOf, lineOf } = later;
    const s = sections[i];
    if (!s) return;
    jumpTo(s.from);
    // With the lines showing, a section pressed is also the stretch a shape is put on.
    const lane = showAuto && track ? lanesOf(track).find((l) => l.name === lineOf(track)) : null;
    if (lane) setLanePick({ lane: `${track!.id} ${lane.name}`, from: s.from, to: s.to });
  };
  const nameSection = (i: number, name: string) => change((s) => { const x = sectionsOf(s)[i]; if (!x) return; addLocator(s, x.from); renameLocator(s, x.from, name); });
  const loopSection = (i: number) => { const x = sections[i]; if (!x) return; setRange(loopToNext(song, x.from)); setLoop(true); };
  const sectionKey = (i: number, key: 'delete' | 'left' | 'right') => change((s) => { if (key === 'delete') deleteSection(s, i); else moveSection(s, i, key === 'left' ? i - 1 : i + 2); });
  const sectionMenu = (i: number, x: number, y: number) => {
    const here = sections[i]!;
    setMenu({ x, y, label: sectionName(sections, i), items: [
      { label: 'Go to its start', run: () => jumpTo(here.from) },
      { label: 'Rename', keys: 'F2', run: () => setNaming(i) },
      { label: 'Loop it', run: () => loopSection(i) },
      { label: 'Play it again after itself', separated: true, run: () => change((s) => { copySection(s, i); }) },
      { label: 'Copy to the end', disabled: i === sections.length - 1, run: () => change((s) => { copySection(s, i, sections[sections.length - 1]!.to); }) },
      { label: 'Move earlier', keys: 'Alt+Left', disabled: i === 0, run: () => sectionKey(i, 'left') },
      { label: 'Move later', keys: 'Alt+Right', disabled: i === sections.length - 1, run: () => sectionKey(i, 'right') },
      { label: 'Join to the one before', separated: true, disabled: i === 0, run: () => change((s) => { removeLocator(s, here.from); }) },
      { label: 'Delete with its music', keys: 'Delete', disabled: sections.length < 2, run: () => sectionKey(i, 'delete') },
    ] });
  };
  const addSectionMenu = (x: number, y: number) => {
    const last = sections.length - 1, here = Math.floor(beat / perBar) * perBar;
    setMenu({ x, y, label: 'Add a section', items: [
      { label: 'Empty, 8 bars', run: () => change((s) => { addSection(s); }) },
      { label: `Copy of ${sectionName(sections, last)}`, run: () => change((s) => { copySection(s, last); }) },
      { label: `Start one at bar ${Math.floor(beat / perBar) + 1}`, separated: true, disabled: here <= 0 || sections.some((x) => Math.abs(x.from - here) < 1e-6), run: () => setLocator(here) },
    ] });
  };
  return {
    cycle, loopWords, timeCommand, onRulerDown, onRulerMove, setLocator, stepLocator, sections, sectionAt, goToSection,
    nameSection, sectionKey, sectionMenu, addSectionMenu,
  };
}

export type WithTimelineActions = WithTrackActions & ReturnType<typeof timelineActions>;
