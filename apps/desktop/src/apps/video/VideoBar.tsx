import type { ReactNode } from 'react';
import { BAR_ICONS as I, barIcon, FootTools, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry } from '../../ui';

/**
 * Video's tools in the one-row bar (docs/design/guide.md, The top bar): four ways to work on the film as words to switch
 * between, each with its own part of the Shot panel and its own tools, then what is done to the chosen shot in all of
 * them. Playing, the still frame and the timeline's zoom are in the row between the picture and the timeline.
 *
 * Without a side bar (docs/design/apps-and-the-desk.md) the bar has only the film's name and Export: the tools stand
 * over the timeline (`VideoFoot`), the four parts are pages of the chosen shot's card, and Ctrl+K finds every one.
 */
/** `quick`: without a side bar, what a shot is changed by most, before one of the four. */
export type VideoPart = 'quick' | 'cut' | 'look' | 'titles' | 'sound';
const ICONS = {
  split: barIcon('M10 3.500v13M6.500 7 3.500 10l3 3M13.500 7l3 3-3 3'),
  start: barIcon('M6 4v12M16 10H9.500M12 7l-3 3 3 3'),
  end: barIcon('M14 4v12M4 10h6.500M8 7l3 3-3 3'),
  pauses: barIcon('M3.500 8.500v3M6 6v8M14 6v8M16.500 8.500v3M8.500 10h.010M10 10h.010M11.500 10h.010'),
  words: barIcon('M3.500 5.500h13M3.500 9h5M12 9h4.500M3.500 12.500h9M3.500 16h6'),
  reset: barIcon('M5.500 14.500l9-9', <circle cx="10" cy="10" r="6.500" />),
  title: barIcon('M7 8.500h6M10 8.500v4', <rect x="3.500" y="5" width="13" height="10" rx="1.500" />),
  caption: barIcon('M6 12h4M12 12h2', <rect x="3.500" y="5" width="13" height="10" rx="1.500" />),
  write: barIcon('M10 3.500v13M6.500 6.500v7M13.500 6.500v7M3.500 9v2M16.500 9v2'),
  loud: barIcon('M4 8v4h2.500L10 15V5L6.500 8zM12.500 7.500a3.500 3.500 0 0 1 0 5M14.500 5.500a6.300 6.300 0 0 1 0 9'),
  mute: barIcon('M4 8v4h2.500L10 15V5L6.500 8zM13 8l4 4M17 8l-4 4'),
  clips: barIcon('M7 5v10M13 5v10M3.500 10H7M13 10h3.500', <rect x="3.500" y="5" width="13" height="10" rx="1.500" />),
  kept: barIcon('M3.500 15V5.500h4.500l1.500 2h7V15z'),
  make: barIcon('M13.500 11.500v3.500h-10V7h5M16.500 13.500l-3-1.700M14.500 3l.9 2.600 2.600.9-2.600.9-.9 2.600-.9-2.600-2.600-.9 2.600-.9z'),
  scissors: barIcon('M7.200 7.500 16 14.500M7.200 12.500 16 5.500', <><circle cx="5.500" cy="6" r="2" /><circle cx="5.500" cy="14" r="2" /></>),
  text: barIcon('M5 7V5h10v2M10 5v10M8 15h4'),
  mic: barIcon('M5.500 10a4.500 4.500 0 0 0 9 0M10 14.500V17', <rect x="7.700" y="3" width="4.600" height="9" rx="2.300" />),
  plus: barIcon('M10 4.500v11M4.500 10h11'),
  sound: barIcon('M8 14.500v-9l7-1.500v8.500', <><circle cx="6.300" cy="14.500" r="1.700" /><circle cx="13.300" cy="12.500" r="1.700" /></>),
};
export const PARTS: readonly { id: Exclude<VideoPart, 'quick'>; label: string; title: string }[] = [
  { id: 'cut', label: 'Cut', title: 'Cut: trim, split and order the shots' }, { id: 'look', label: 'Look', title: 'Look: color, movement and fades' },
  { id: 'titles', label: 'Titles', title: 'Titles, title cards and captions' }, { id: 'sound', label: 'Sound', title: 'Sound: music, sounds and how loud a shot is' },
];
const row = (t: BarTool): MenuEntry => ({ label: t.name ?? t.label, icon: t.icon, run: t.run!, ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }) });
const nothing = () => undefined;
/** The two ways a file of one's own comes into the film. */
const bringing = (film: { onAddClips: () => void; onFromMobius: () => void }): MenuEntry[] => [
  { label: 'From this computer…', detail: 'Films, pictures and sounds', icon: ICONS.clips, run: film.onAddClips },
  { label: 'From Mobius…', detail: 'A picture, film or sound kept here', icon: ICONS.kept, run: film.onFromMobius },
];

export interface VideoTools {
  part: VideoPart;
  onPart: (part: VideoPart) => void;
  /** What can be done to the chosen shot; null while none is chosen. */
  shot: { duplicate: () => void; remove: () => void; earlier: (() => void) | null; later: (() => void) | null; title: () => void } | null;
  /** Each null while it can do nothing: the playhead is not inside a shot. */
  onSplit: (() => void) | null;
  onStart: (() => void) | null;
  onEnd: (() => void) | null;
  onTitleCard: () => void;
  onCaption: () => void;
  /** Null while captions are being written, or there is nothing to listen to. */
  onWrite: (() => void) | null;
  /** Null while it is listening, or a title card is chosen. */
  onPauses: (() => void) | null;
  /** Shows the film as its words, to cut by. */
  onWords: () => void;
  /** Shows Make a shot. */
  onMake: () => void;
  /** The project's own clips, to put in the film from here too. */
  footage: readonly MenuEntry[];
  onAddClips: () => void;
  /** Work kept in Mobius, picked to go in the film. */
  onFromMobius: () => void;
  /** Null when the chosen shot looks as it was filmed. */
  look: (() => void) | null;
  /** The chosen shot's own sound, on or off; null for a title card or no shot. */
  sound: { muted: boolean; toggle: () => void } | null;
  onExport: (() => void) | null;
  exportTitle: string;
  /** How far an export is, and stopping it. */
  exporting: ReactNode;
  more: readonly MenuEntry[];
  mod: string;
}
/** Every tool there is, wherever it stands. */
function toolsOf({ shot, onSplit, onStart, onEnd, onTitleCard, onCaption, onWrite, onPauses, onWords, onMake, look, sound, mod }: VideoTools) {
  const split: BarTool = { label: 'Split', name: 'Split at the playhead', title: 'Split at the playhead (S)', icon: ICONS.split, disabled: !onSplit, run: onSplit ?? nothing };
  const starts: BarTool = { label: 'Start here', name: 'Start at playhead', title: 'Start the shot at the playhead (I)', icon: ICONS.start, disabled: !onStart, run: onStart ?? nothing };
  const ends: BarTool = { label: 'End here', name: 'End at playhead', title: 'End the shot at the playhead (O)', icon: ICONS.end, disabled: !onEnd, run: onEnd ?? nothing };
  const pauses: BarTool = { label: 'Cut the pauses', title: shot ? 'Cut the pauses in the chosen shot: every quiet stretch goes and the rest closes up' : 'Cut the pauses: every quiet stretch in the film goes and the rest closes up', icon: ICONS.pauses, disabled: !onPauses, run: onPauses ?? nothing };
  const words: BarTool = { label: 'Words', name: 'Cut by its words', title: 'Words: read what is said, and cut the film by it', icon: ICONS.words, run: onWords };
  const make: BarTool = { label: 'Make a shot', title: 'Make a shot: from words, from a picture, or to join two shots', icon: ICONS.make, run: onMake };
  const card: BarTool = { label: 'Title card', title: shot ? 'Put a title card after the chosen shot (T)' : 'Put a title card at the playhead (T)', icon: ICONS.title, run: onTitleCard };
  const caption: BarTool = { label: 'Caption', name: 'Add a caption here', title: 'Add a caption at the playhead', icon: ICONS.caption, run: onCaption };
  const write: BarTool = { label: 'Write captions', title: 'Write captions from what is said', icon: ICONS.write, disabled: !onWrite, run: onWrite ?? nothing };
  const plainLook: BarTool = { label: 'Reset look', title: 'Reset look: as it was filmed', icon: ICONS.reset, disabled: !look, run: look ?? nothing };
  const mute: BarTool = { label: 'Mute shot', title: 'Mute the chosen shot’s own sound', icon: sound?.muted ? ICONS.mute : ICONS.loud, pressed: sound?.muted ?? false, disabled: !sound, run: sound?.toggle ?? nothing };
  const own: Record<Exclude<VideoPart, 'quick'>, BarTool[]> = { cut: [split, starts, ends, pauses, words, make], look: [plainLook], titles: [card, caption, write], sound: [mute] };
  const chosen: BarTool[] = [
    { label: 'Duplicate shot', title: `Duplicate the chosen shot (${mod}D)`, icon: I.copy, disabled: !shot, run: shot?.duplicate ?? nothing },
    { label: 'Remove shot', title: 'Remove the chosen shot (Delete)', icon: I.trash, disabled: !shot, run: shot?.remove ?? nothing },
  ];
  return { split, starts, ends, pauses, words, make, card, caption, write, plainLook, mute, own, chosen };
}

export function VideoBar({ name, ...film }: VideoTools & { /** What the film's name offers there. */ name: readonly MenuEntry[] }) {
  const { part, onPart, shot, onAddClips, onFromMobius, onMake, onTitleCard, onCaption, footage, more, onExport, exportTitle, exporting } = film;
  const { split, starts, ends, pauses, words, make, write, plainLook, mute, chosen } = toolsOf(film);
  const add: MenuEntry[] = [
    ...bringing({ onAddClips, onFromMobius }),
    { label: 'Title card', keys: 'T', icon: ICONS.title, run: onTitleCard }, { label: 'Make a shot…', icon: ICONS.make, run: onMake }, { label: 'Caption at the playhead', icon: ICONS.caption, run: onCaption },
    ...footage.map((f, i) => ({ ...f, separated: i === 0 })),
  ];
  return <>
    <OneBarTools app="video" name={name}
      tools={[
        { label: 'Add', entries: add },
        { label: 'Shot', entries: [split, starts, ends, pauses, words, make, plainLook, mute, ...chosen].map(row).concat(shot ? [
          { label: 'Edit title', run: shot.title }, { label: 'Move earlier', disabled: !shot.earlier, run: shot.earlier ?? nothing }, { label: 'Move later', disabled: !shot.later, run: shot.later ?? nothing }] : []) },
        { label: 'Edit', entries: PARTS.map((p) => ({ label: p.label, checked: p.id === part, run: () => onPart(p.id) })) },
        { label: 'Film', entries: [row(write), ...more, { label: 'Export…', icon: I.share, disabled: !onExport, run: onExport ?? nothing }] },
      ]} />
    <OneBarEnd last>{exporting ?? <OneTool align="end" tool={{ label: 'Export', title: exportTitle, icon: I.share, disabled: !onExport, run: onExport ?? nothing }} />}</OneBarEnd>
  </>;
}

/** The tools over the timeline's right end: cut, words, voice and add. */
export function VideoFoot({ over, sounds, voice, onEditTitle, ...film }: VideoTools & {
  /** Clips and drawings to lay over the shots at the playhead. */
  over: readonly MenuEntry[];
  /** The project's sounds, to put under the film at the playhead. */
  sounds: readonly MenuEntry[];
  voice: { seconds: number | null; start: () => void; stop: () => void };
  onEditTitle: (() => void) | null;
}) {
  const { split, pauses, words, make, card, caption, write } = toolsOf(film), { seconds } = voice;
  const said: MenuEntry[] = [
    { label: 'Title card', keys: 'T', icon: ICONS.title, run: card.run! }, { label: 'Title on this shot', icon: ICONS.text, disabled: !onEditTitle, run: onEditTitle ?? nothing },
    { label: 'Caption at the playhead', icon: ICONS.caption, run: caption.run! }, { ...row(write), label: 'Write captions from what is said' },
    { ...row(words), separated: true }, row(pauses),
  ];
  const put: MenuEntry[] = [
    ...bringing(film), { label: 'Title card', keys: 'T', icon: ICONS.title, run: card.run! }, { ...row(make), label: 'Make a shot…' },
    ...film.footage.map((f, i) => ({ ...f, icon: ICONS.clips, separated: i === 0 })), ...sounds.map((f, i) => ({ ...f, icon: ICONS.sound, separated: i === 0 })), ...over.map((f, i) => ({ ...f, separated: i === 0 })),
  ];
  return (
    <FootTools label="Edit the film" tools={[
      { ...split, icon: ICONS.scissors }, { label: 'Words', title: 'Titles, captions and what is said', icon: ICONS.text, menu: said },
      { label: 'Voice', name: seconds === null ? 'Speak over the film' : 'Stop recording', title: seconds === null ? 'Speak over the film, from the playhead' : 'Stop recording', icon: ICONS.mic, pressed: seconds !== null, run: seconds === null ? voice.start : voice.stop },
      { label: 'Add', name: 'Add to the film', title: 'Add clips, pictures, sounds and drawings', icon: ICONS.plus, menu: put },
    ]}>{seconds !== null && <span className="video-voice" role="status" aria-label="Recording your voice">{`${seconds.toFixed(1)} s`}</span>}</FootTools>
  );
}
