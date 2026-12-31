import type { CSSProperties } from 'react';
import { BAR_ICONS as I, barIcon, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry, type ToolList } from '../../ui';
import { SLIDE_FONTS, type BoxKind, type SlideFont } from './slides-format';
import { FONT_NAMES } from './slides-theme';

/**
 * Slides' tools in the one-row bar (docs/design/guide.md, The top bar): Add with a slide of each layout and everything
 * that goes on one, text, shapes and a picture one press away, Format's panel, and Play and Share at the end. A picked
 * box brings its own tools in their place, or with no side bar has them beside it (SlidesBeside.tsx), and the bar keeps
 * only Add and Play: Format is under the deck's name. A slide is copied, moved, skipped and deleted from its picture in the list.
 * Slides.tsx gives each tool what it does.
 */
const ICONS = {
  text: barIcon('M5 6V4.5h10V6M10 4.5v11M8 15.5h4'),
  shape: barIcon('M3.5 9.5v-6h6v3', <circle cx="12" cy="12" r="4.5" />),
  format: barIcon('M4 6h7M15 6h1M4 14h1M9 14h7', <><circle cx="13" cy="6" r="2" /><circle cx="7" cy="14" r="2" /></>),
  play: barIcon('M6.5 4.5v11l9-5.5z'),
  chart: barIcon('M4 16V9M8.5 16V5M13 16v-5M3 16.5h14'),
  video: barIcon('m13 9 4-2v6l-4-2', <rect x="3" y="5.5" width="10" height="9" rx="1.5" />),
  smaller: barIcon('M3.5 14.5 7 6l3.5 8.5M4.7 11.5h4.6M12.5 10h4.5'),
  bigger: barIcon('M3.5 14.5 7 6l3.5 8.5M4.7 11.5h4.6M12.5 10H17M14.75 7.75v4.5'),
  words: I.write,
  crop: barIcon('M6 2.5V14h11.5M2.5 6H14v11.5'),
  whole: barIcon('M3.5 7V3.5H7M13 3.5h3.5V7M16.5 13v3.5H13M7 16.5H3.5V13'),
  align: barIcon('M4 3.5v13M7 6h8v3H7zM7 11.5h5v3H7z'),
};

const Swatch = ({ value }: { value: string | undefined }) => <span className="slides-bar-swatch" style={{ '--swatch': value ?? 'transparent' } as CSSProperties} data-none={value === undefined || undefined} />;

/** What the picked box offers. */
export interface BoxTools {
  kind: BoxKind;
  /** How many boxes are picked. */
  count: number;
  /** Its words' font, their size in points and whether they are bold: in the capsule beside it (SlidesBeside.tsx). */
  font: { value: SlideFont; pick: (font: SlideFont) => void } | null;
  points: { value: number; pick: (points: number) => void } | null;
  bold: { on: boolean; toggle: () => void } | null;
  /** Its words as "Use in…" takes them, when it has any and nothing of its own offers that. */
  out: MenuEntry | null;
  /** Asks Mobius about its words. */
  ask: (() => void) | null;
  colors: { label: string; value: string | undefined; choices: readonly { name: string; value: string }[]; pick: (value: string | undefined) => void } | null;
  /** Table: rows, columns and cells. Chart: its kinds and its numbers. Video: how it plays. Picture: cropping it. */
  own: readonly MenuEntry[];
  words: { smaller: (() => void) | null; bigger: (() => void) | null; edit: (() => void) | null } | null;
  arrange: readonly MenuEntry[];
  remove: () => void;
}
const OWN: Partial<Record<BoxKind, { label: string; title: string; icon: BarTool['icon'] }>> = {
  table: { label: 'Rows and columns', title: 'Rows, columns and cells of this table', icon: I.table },
  chart: { label: 'Chart', title: 'What kind of chart, and its numbers', icon: ICONS.chart },
  video: { label: 'Playback', title: 'How this clip plays', icon: ICONS.video },
  line: { label: 'Direction', title: 'Which way the line runs', icon: I.replace },
};

export function boxTools(b: BoxTools): BarTool[][] {
  const own = OWN[b.kind];
  const color = b.colors;
  return [
    b.kind === 'picture' ? b.own.map((e, i) => ({ label: e.label, title: i === 0 ? 'Choose the part of the picture that shows (double-click it)' : 'Take the crop off', icon: i === 0 ? ICONS.crop : ICONS.whole, pressed: e.checked, run: e.run }))
      : own && b.own.length > 0 ? [{ ...own, ...(b.own.length === 1 ? { label: b.own[0]!.label, title: b.own[0]!.label, run: b.own[0]!.run } : { menu: b.own }) }] : [],
    [
      ...(color ? [{ label: color.label, icon: <Swatch value={color.value} />, panel: (close: () => void) => (
        <div className="slides-bar-colors" role="group" aria-label={color.label}>
          <button type="button" aria-label="Automatic" title="The color the slide's style gives it" aria-pressed={color.value === undefined} onClick={() => { close(); color.pick(undefined); }}><Swatch value={undefined} /></button>
          {color.choices.map((c) => <button key={c.value} type="button" aria-label={c.name} title={c.name} aria-pressed={color.value === c.value} onClick={() => { close(); color.pick(c.value); }}><Swatch value={c.value} /></button>)}
        </div>) }] : []),
      ...(b.words ? [
        { label: 'Smaller', title: 'Make the words smaller', icon: ICONS.smaller, disabled: !b.words.smaller, run: b.words.smaller ?? (() => undefined) },
        { label: 'Bigger', title: 'Make the words bigger', icon: ICONS.bigger, disabled: !b.words.bigger, run: b.words.bigger ?? (() => undefined) },
        ...(b.words.edit ? [{ label: 'Edit words', title: 'Type in this box (Enter)', icon: ICONS.words, run: b.words.edit }] : []),
      ] : []),
    ],
    [{ label: 'Arrange', title: 'Line boxes up, and bring one forward or back', icon: ICONS.align, menu: b.arrange }, { label: 'Delete box', title: 'Take it off the slide (Delete)', icon: I.trash, run: b.remove }],
  ];
}

export function SlidesBar({ strip = false, layouts, boxes, picture, video, background, format, box, onPlay, name, share, tools }: {
  /** The app has no side bar: Play stands out as the one black button. */
  strip?: boolean;
  /** A new slide, and one of each layout. */
  layouts: readonly MenuEntry[];
  /** Text box, shapes, chart and table, by kind. */
  boxes: readonly (MenuEntry & { kind: BoxKind })[];
  /** Putting a picture on the slide, or changing the one it has. */
  picture: readonly MenuEntry[];
  video: MenuEntry | null;
  background: readonly MenuEntry[];
  format: { open: boolean; toggle: () => void };
  box: BoxTools | null;
  onPlay: () => void;
  name: readonly MenuEntry[];
  share: readonly MenuEntry[];
  tools: readonly ToolList[];
}) {
  const plain = ({ kind: _kind, ...e }: MenuEntry & { kind: BoxKind }): MenuEntry => e;
  const of = (...kinds: BoxKind[]) => boxes.filter((b) => kinds.includes(b.kind));
  const text = of('text')[0];
  const shapes = of('rect', 'ellipse', 'line').map(plain);
  const add: MenuEntry[] = [...layouts, ...boxes.map((b, i) => ({ ...plain(b), separated: i === 0 })), ...picture, ...(video ? [video] : []), ...background];
  const place: BarTool[] = [
    ...(text ? [{ label: 'Text', title: 'Put a text box on this slide', icon: ICONS.text, run: text.run }] : []),
    { label: 'Shape', title: 'Put a shape on this slide', icon: ICONS.shape, menu: shapes },
    ...(picture.length ? [{ label: 'Picture', title: "This slide's picture", icon: I.picture, menu: picture }] : []),
  ];
  const own: ToolList[] = !box ? [] : [{ label: 'Box', entries: strip ? besideRows(box) : [...box.own, ...box.arrange] }];
  return <>
    <OneBarEnd>{strip ? <button type="button" className="slides-bar-play" title="Play (Ctrl+Enter)" onClick={onPlay}>{ICONS.play}<span>Play</span></button> : <OneTool tool={{ label: 'Play', title: 'Play (Ctrl+Enter)', icon: ICONS.play, run: onPlay }} />}</OneBarEnd>
    {share.length > 0 && <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: export or print', icon: I.share, menu: share }} /></OneBarEnd>}
    <OneBarTools app="slides" add={add} fixed={strip ? [] : [{ label: 'Format', title: 'Format: the slide\u2019s style and layout, and the deck\u2019s theme', icon: ICONS.format, pressed: format.open, run: format.toggle }]}
      groups={strip ? [] : box ? boxTools(box) : [place]} name={strip ? [{ label: 'Format', checked: format.open, run: format.toggle }, ...name] : name} tools={[...own, ...tools]} />
  </>;
}

/** Every tool of the capsule beside the picked box by name, for Ctrl+K. */
function besideRows(b: BoxTools): MenuEntry[] {
  const { colors, words, bold, font } = b;
  return [
    ...(font ? SLIDE_FONTS.map((f) => ({ label: `${FONT_NAMES[f]} font`, checked: font.value === f, run: () => font.pick(f) })) : []),
    ...(words ? [{ label: 'Smaller words', disabled: !words.smaller, run: () => words.smaller?.() }, { label: 'Bigger words', disabled: !words.bigger, run: () => words.bigger?.() }] : []),
    ...(bold ? [{ label: 'Bold words', checked: bold.on, run: bold.toggle }] : []),
    ...(colors ? [...colors.choices.map((c) => ({ label: `${colors.label}: ${c.name}`, checked: colors.value === c.value, run: () => colors.pick(c.value) })), { label: `${colors.label}: Automatic`, checked: colors.value === undefined, run: () => colors.pick(undefined) }] : []),
    ...b.own, ...(words?.edit ? [{ label: 'Edit words', run: words.edit }] : []), ...(b.out ? [b.out] : []), ...b.arrange, { label: 'Delete box', run: b.remove },
  ];
}
