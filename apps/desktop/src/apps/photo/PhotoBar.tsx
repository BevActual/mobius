import type { ReactNode } from 'react';
import type { Tab } from './editor/parts';
import { BAR_ICONS as I, barIcon, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry } from '../../ui';

/**
 * Photo's tools in the one-row bar (docs/design/guide.md, The top bar). Over a photo: the five ways to edit it, as groups
 * to switch between, the shown one's own tools, and the few that are there in all of them. Over an album: adding and the
 * slideshow, or what can be done with the photos picked. Which photos show, their order and their size stand over the
 * photos themselves (`PhotoOver`); what is done to the whole photo or album is under its name; Export is at the end.
 */
export type EditTab = Tab;
export const PHOTO_ICONS = {
  adjust: barIcon('M4 6h6M14 6h2M4 14h2M10 14h6', <><circle cx="12" cy="6" r="2" /><circle cx="8" cy="14" r="2" /></>),
  filters: barIcon('', <><circle cx="10" cy="7.5" r="3.7" /><circle cx="7.3" cy="12" r="3.7" /><circle cx="12.7" cy="12" r="3.7" /></>),
  crop: barIcon('M6 3.500V14h10.500M3.500 6H14v10.500'),
  retouch: barIcon('m5.500 11.500 6-6a2.120 2.120 0 0 1 3 3l-6 6a2.120 2.120 0 0 1-3-3zM8 9l3 3M15.500 13v3M14 14.500h3'),
  fill: barIcon('M5.500 4h-1.500v1.500M9 4h2M14.500 4H16v1.500M4 9v2M16 9v.5M4 14.500V16h1.500M9 16h.5M13.500 11.500l.9 2.100 2.100.9-2.100.9-.9 2.100-.9-2.100-2.100-.9 2.100-.9z'),
  compare: barIcon('M10 3.500v13', <rect x="3.5" y="5" width="13" height="10" rx="1.5" />),
  star: barIcon('m10 3.800 1.900 3.900 4.300.6-3.100 3 .7 4.300L10 13.500l-3.800 2.100.7-4.300-3.100-3 4.300-.6z'),
  album: barIcon('M6 4.500h8M5 7h10', <rect x="3.5" y="9.5" width="13" height="6.500" rx="1.500" />),
  play: barIcon('M8.500 7.500v5l4-2.500z', <rect x="3.500" y="4.500" width="13" height="11" rx="1.500" />),
  make: barIcon('m3.500 13.500 3.500-3 3 2.500M9.500 4.500h-6v11h13V11M14.500 3l.9 2.600 2.600.9-2.600.9-.9 2.600-.9-2.600-2.600-.9 2.600-.9z'),
  back: barIcon('M11.500 5 6.500 10l5 5'),
  auto: barIcon('m4 16 7.500-7.500M10 7l3 3M13.500 3v3M12 4.500h3M16 10.500v2M15 11.500h2M6.500 4v2M5.500 5h2'),
  paste: barIcon('M7.500 5H5v11h10V5h-2.500M7.500 9.500h5M7.500 12.500h3', <rect x="7.500" y="3.500" width="5" height="3" rx="1" />),
  pick: barIcon('M5.500 17V3.500h8l-1.500 3 1.500 3h-8'),
  turn: barIcon('M4 4v3.500h3.500M4.300 7.300A6.500 6.500 0 1 1 3.500 11'),
  flip: barIcon('M10 3.500v13M7.500 6.500 3.500 14h4zM12.500 6.500l4 7.500h-4z'),
  revert: I.putBack,
} satisfies Record<string, ReactNode>;

const EDITS: readonly { id: Exclude<EditTab, 'snapshots'>; label: string; title: string }[] = [
  { id: 'adjust', label: 'Adjust', title: 'Light, color and layers' }, { id: 'filters', label: 'Filters', title: 'Looks for the whole photo' },
  { id: 'crop', label: 'Crop', title: 'Crop, straighten and turn' }, { id: 'retouch', label: 'Retouch', title: 'Clean up spots' }, { id: 'fill', label: 'Fill', title: 'Take something out or put something in' },
];
const plain = (entries: readonly MenuEntry[]): MenuEntry[] => entries.map(({ separated: _line, ...e }) => e);
const entry = (t: BarTool): MenuEntry => ({ label: t.name ?? t.label, icon: t.icon, run: t.run!, ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }) });
const nothing = () => undefined;

/** Export, at the bar's end where every app has what leaves it: it opens with the settings as they were last time. */
function ExportTool({ name, exportAs, busy, run }: { name: string; exportAs: string; busy: boolean; run: (() => void) | null }) {
  return <OneBarEnd last><OneTool align="end" tool={{ label: 'Export', name, title: `${name}, with the edits: ${exportAs}`, icon: I.share, disabled: busy || !run, run: run ?? nothing }} /></OneBarEnd>;
}

export function PhotoEditBar({ tab, onTab, auto, turn, comparing, onCompare, onCopy, onChooseCopy, onPaste, pasteTitle, onRevert, onExport, exportAs, share, make, desk }: {
  tab: EditTab;
  onTab: (tab: EditTab) => void;
  /** Adjust's own tool: light and color set by Photo, on or off. */
  auto: { on: boolean; toggle: () => void };
  /** Crop's own tools. */
  turn: { left: () => void; flip: () => void; flipped: boolean };
  comparing: boolean;
  onCompare: () => void;
  onCopy: () => void;
  onChooseCopy: () => void;
  /** Null until some edits have been copied. */
  onPaste: (() => void) | null;
  pasteTitle: string;
  /** Null when there is nothing to take back. */
  onRevert: (() => void) | null;
  /** Null until the picture has loaded. */
  onExport: (() => void) | null;
  /** The export settings in a few words, for the button's tip. */
  exportAs: string;
  /** Where else the photo can go: copied, into another app, on an email. */
  share: readonly MenuEntry[];
  /** The Photo menu: a copy, a slideshow, a print, an HDR... */
  make: readonly MenuEntry[];
  /** Where Photo has no side bar, the ways to edit stand in the card beside the photo: the bar has them only while that is put `away`. */
  desk?: { note: string; picked: boolean; onPick: () => void; away: boolean };
}) {
  const autoTool: BarTool = { label: 'Auto', title: 'Auto: let Photo set the light and color', icon: PHOTO_ICONS.auto, pressed: auto.on, run: auto.toggle };
  const turns: BarTool[] = [
    { label: 'Rotate left', title: 'Rotate left (R)', icon: PHOTO_ICONS.turn, run: turn.left },
    { label: 'Flip', title: 'Flip left to right', icon: PHOTO_ICONS.flip, pressed: turn.flipped, run: turn.flip },
  ];
  const compare: BarTool = { label: 'Compare', name: 'Compare before and after', title: 'Compare before and after (Y)', icon: PHOTO_ICONS.compare, pressed: comparing, run: onCompare };
  const carry: BarTool[] = [
    { label: 'Copy edits', title: 'Copy edits to paste on other photos (Ctrl+Shift+C)', icon: I.copy, run: onCopy },
    { label: 'Paste edits', title: pasteTitle, icon: PHOTO_ICONS.paste, disabled: !onPaste, run: onPaste ?? nothing },
  ];
  // Under the photo's name, in words: as an icon at the bar's end it read as a second Undo.
  const revert: MenuEntry = { label: 'Revert to original', icon: PHOTO_ICONS.revert, disabled: !onRevert, separated: true, run: onRevert ?? nothing };
  const own = tab === 'adjust' ? [autoTool] : tab === 'crop' ? turns : [];
  const pick: BarTool[] = desk ? [{ label: 'Pick', title: 'Pick: one of the best (P)', icon: PHOTO_ICONS.pick, pressed: desk.picked, run: desk.onPick }] : [];
  const modes = { label: 'Edit', now: tab, items: EDITS, choose: (id: string) => onTab(id as EditTab) };
  const choose: MenuEntry = { label: 'Choose which edits to copy…', separated: true, run: onChooseCopy };
  return <>
    <OneBarTools app="photo" {...(!desk || desk.away ? { modes } : {})} {...(desk?.note ? { note: desk.note } : {})} groups={desk ? [[compare, ...pick]] : [own, [compare], carry]} name={[...make, ...(desk ? carry.map((t, i) => ({ ...entry(t), separated: i === 0 })) : []), choose, revert]}
      tools={[{ label: 'Edit', entries: [...EDITS.map((t) => ({ label: t.label, icon: PHOTO_ICONS[t.id], checked: tab === t.id, run: () => onTab(t.id) })), ...[autoTool, ...turns, compare, ...pick, ...carry].map(entry)] },
        { label: 'Photo', entries: [{ label: 'Export…', icon: I.share, disabled: !onExport, run: onExport ?? nothing }] }]} />
    <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: export, copy, use in another app or email', icon: I.share, menu: [{ label: 'Export…', detail: exportAs, disabled: !onExport, run: onExport ?? nothing }, ...share] }} /></OneBarEnd>
  </>;
}

/** Making pictures has its own page, so its bar has only the way back; everything else is in the box and the panel. */
export function PhotoMakeBar({ onBack }: { onBack: () => void }) {
  const back: BarTool = { label: 'Back to photos', title: 'Back to photos (Esc)', icon: PHOTO_ICONS.back, run: onBack };
  return <OneBarTools app="photo" groups={[[back]]} tools={[{ label: 'Album', entries: [entry(back)] }]} />;
}

export function PhotoLibraryBar({ onAdd, onMake, show, sort, picked, onEmpty, exporting, exportAs, make, size }: {
  /** Null where pictures cannot be added: a smart album, Recently Deleted. */
  onAdd: (() => void) | null;
  /** Make pictures from words. */
  onMake: (() => void) | null;
  /** Which photos show, their order and their size: over the photos, and here for Ctrl+K. */
  show: readonly MenuEntry[];
  sort: readonly MenuEntry[];
  size: readonly MenuEntry[];
  /** The photos Ctrl+clicked, and what can be done with them. */
  picked: { count: number; onCompare: () => void; onRate: (stars: number) => void; albums: readonly string[]; onMove: (album: string) => void; onTrash: () => void; onClear: () => void } | null;
  /** Recently Deleted, with something in it. */
  onEmpty: { count: number; run: () => void } | null;
  exporting: { count: number; busy: boolean; run: () => void } | null;
  exportAs: string;
  make: readonly MenuEntry[];
}) {
  const photos = (n: number) => (n === 1 ? '1 photo' : `${n} photos`);
  const add: BarTool | null = onAdd && { label: 'Add', name: 'Add photos', title: 'Add photos, or drop them on the window', icon: barIcon('M10 4.500v11M4.500 10h11'), run: onAdd };
  const makeNew: BarTool[] = onMake ? [{ label: 'Make pictures', title: 'Make pictures from words', icon: PHOTO_ICONS.make, run: onMake }] : [];
  const play = make.find((e) => e.label === 'Play slideshow');
  const looking: BarTool[] = play && !play.disabled ? [{ label: 'Play slideshow', title: 'Play slideshow (Ctrl+Enter)', icon: PHOTO_ICONS.play, run: play.run }] : [];
  const many: BarTool[] = picked ? [
    { label: 'Compare', name: 'Compare the photos picked', title: picked.count < 2 ? 'Ctrl+click another photo to compare them' : 'Compare them side by side (N)', icon: PHOTO_ICONS.compare, disabled: picked.count < 2, run: picked.onCompare },
    { label: 'Rate', title: 'Rate them', icon: PHOTO_ICONS.star, menu: [5, 4, 3, 2, 1, 0].map((n) => ({ label: n === 0 ? 'No stars' : n === 1 ? '1 star' : `${n} stars`, separated: n === 0, run: () => picked.onRate(n) })) },
    ...(picked.albums.length ? [{ label: 'Move', name: 'Move to an album', icon: I.move, menu: picked.albums.map((a) => ({ label: a, icon: PHOTO_ICONS.album, run: () => picked.onMove(a) })) }] : []),
    { label: 'Delete', name: `Delete ${photos(picked.count)}`, title: `Delete ${photos(picked.count)}: they wait in Recently Deleted`, icon: I.trash, run: picked.onTrash },
  ] : [];
  const clear: BarTool[] = picked ? [{ label: 'Clear', name: 'Clear: pick none', title: 'Pick none (Esc)', icon: I.cross, run: picked.onClear }] : [];
  const empty: BarTool[] = onEmpty ? [{ label: 'Empty', name: 'Empty Recently Deleted', icon: I.trash, menu: [{ label: `Delete ${photos(onEmpty.count)} for good`, danger: true, run: onEmpty.run }] }] : [];
  return <>
    <OneBarTools app="photo" {...(add ? { first: add } : {})} {...(picked ? { note: `${picked.count} picked` } : {})} groups={picked ? [many, clear] : [makeNew, looking, empty]} name={make}
      tools={[
        ...(picked ? [{ label: `${picked.count} picked`, entries: many.filter((t) => t.run).map(entry) }] : []),
        { label: 'Album', entries: [...(add ? [entry(add)] : []), ...makeNew.map(entry), ...(exporting ? [{ label: `Export ${photos(exporting.count)}…`, icon: I.share, disabled: exporting.busy, run: exporting.run }] : [])] },
        { label: 'Show', entries: plain(show) }, { label: 'Sort by', entries: plain(sort) }, { label: 'Size', entries: plain(size) },
      ]} />
    {exporting && <ExportTool name={`Export ${photos(exporting.count)}`} exportAs={exportAs} busy={exporting.busy} run={exporting.run} />}
  </>;
}

/** Over the photos: where you are on the left, how they show on the right. */
export function PhotoOver({ children }: { children: ReactNode }) {
  return <div className="photo-over">{children}</div>;
}
