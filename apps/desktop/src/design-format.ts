/**
 * A design is JSON, so other tools and the agent can read and change it:
 *
 *     { "version": 1,
 *       "styles": [{ "name": "Primary", "color": "#5856d6" }],
 *       "frames": [{ "id": "f1", "name": "Home", "x": 0, "y": 0, "w": 393, "h": 852, "fill": "#ffffff", "radius": 0,
 *         "children": [{ "id": "n1", "type": "text", "name": "Title", "x": 24, "y": 80, "w": 345, "h": 40,
 *           "text": "Lisbon offsite", "size": 28, "weight": 700, "color": "style:Primary" }] }] }
 *
 * Frames sit on the canvas; their layers (rectangles, ellipses and text) are placed inside them, first drawn first. A
 * colour is `#rrggbb` (or `#rrggbbaa`) or `style:<name>`, one of the design's colour styles. A layer can be `"hidden": true`
 * (not drawn) or `"locked": true` (drawn, but not picked or moved on the canvas). A frame or layer can have a border drawn inside its edge:
 * `"stroke": "#rrggbb", "strokeWidth": 2`.
 *
 * Components: a frame with `"component": true` is a component, such as a button. A copy of it, placed in any frame, is
 * a layer `{ "type": "instance", "of": "<component frame id>", "overrides": { "<layer id>": { "text", "fill", "color" } } }`
 * drawn as the component is now, scaled to its own box, with its own text and colours where it overrides them. Changing
 * the component changes every copy.
 *
 * An image is `{ "type": "image", "src": "Home%20files/hero.png" }`: a picture kept beside the design (`<design> files/`),
 * filling its box and cropped to it. A line is `{ "type": "line" }` drawn corner to corner across its box, from the top
 * left (or, with `"flip": true`, from the bottom left), in its `stroke` and `strokeWidth`, with `"dash": true` for a
 * dashed one and `"ends": "end"` or `"both"` for arrowheads. Anything missing takes a plain default,
 * so a hand-written file still opens.
 *
 * Groups: layers of one frame with the same `"group": "<id>"` are picked and moved together; the frame names its
 * groups in `"groups": [{ "id": "g1", "name": "Card" }]`.
 *
 * Text: a text layer can have `"font"` (a family: one of FONTS, or any the computer has), `"lineHeight"` (times its
 * size; 1.25 left out), `"letter"` (spacing in px), `"decoration": "underline" | "strike"` and `"case": "upper" |
 * "lower"`. A text style, `"textStyles": [{ "name": "Heading", "font": "Inter", "size": 28, "weight": 700,
 * "lineHeight": 1.2, "letter": -0.5 }]`, is used by `"textStyle": "Heading"`: the style's type then wins, and changing
 * the style changes every layer using it.
 *
 * Effects: a layer can be turned `"rotate": 15` degrees about its middle, and a layer or frame can have a drop shadow,
 * `"shadow": { "x": 0, "y": 4, "blur": 12, "spread": 0, "color": "#00000033" }`, a `"blur": 4` (px, the layer
 * itself), and a gradient in place of its fill, `"gradient": { "angle": 90, "from": "#ff7a59", "to": "style:Primary" }`
 * (90 runs left to right, 180 top to bottom). A gradient can have more colors between its two, `"mid": [{ "color":
 * "#ffb36b", "at": 0.4 }]` (0 to 1 along it), and `"radial": true` runs from the middle out to the farthest corner, the
 * middle at `"cx": 0.5, "cy": 0.5` (shares of the box).
 *
 * Paths (the pen tool): `{ "type": "path", "points": [[0, 1], [0.5, 0, 0.3, 0, 0.7, 0], [1, 1]], "closed": true }`.
 * Each point is a fraction of the layer's box, so the path stretches with it: `[x, y]` for a corner, or `[x, y, inX,
 * inY, outX, outY]` for a smooth point and its two handles. An open path is drawn in its `stroke`; a closed one is
 * filled too. Boolean groups: a group with `"op": "union" | "subtract" | "intersect" | "exclude"` draws its
 * rectangles, ellipses and paths as one shape, in the fill and effects of its back-most layer (subtract takes the
 * others away from that one).
 *
 * Constraints: a layer's `"pin": { "x": "left" | "right" | "both" | "center" | "scale", "y": "top" | "bottom" | "both" |
 * "center" | "scale" }` says what it keeps when its frame is resized (left and top when left out): its distance from
 * an edge, from both (it stretches), its place in the middle, or its share of the frame.
 *
 * Component properties: a component's layer can be bound to a property of the component by name, with `"bind": {
 * "text": "Label" }` (its text), `"show": "Icon"` (whether it is shown) or `"swap": "Icon"` (on a copy inside the
 * component, which component it is a copy of). A copy sets them with `"props": { "Label": "Book", "Icon": false }`
 * (text and swap take a string, show takes true or false); left out, the bound layer is as the component has it.
 *
 * Variants: component frames with the same `"variant": { "set": "Button", "props": { "State": "Hover" } }` set are
 * one component in different versions; a copy of one can switch to another by its properties.
 *
 * Prototype: a layer with `"link": "<frame id>"` goes to that frame when clicked in Present, and `"link": "back"`
 * goes back to the frame before.
 *
 * Prototype, further: a link can have `"transition": "instant" | "slide" | "slide-up"` (a fade when left out) and
 * `"overlay": true` (its frame shows over this one, which stays dimmed behind it); a frame with `"screen": 852` scrolls,
 * in Present, in a screen that tall.
 *
 * Grids and guides: a frame's `"grids": [{ "type": "columns" | "rows", "count": 4, "gutter": 16, "margin": 16 } |
 * { "type": "grid", "size": 8 }]` are drawn over it and snapped to, as are its `"guides": [{ "axis": "x" | "y", "at": 120 }]`.
 *
 * Masks and fills: a group with `"mask": true` is clipped by its back-most own shape (not drawn); a shape's
 * `"fills": [{ "color" } | { "gradient" }]` paint over its own fill; an image's `"fit"` is `contain` or `stretch`
 * (cropped to fill when left out).
 *
 * Modes: `"modes": ["Light", "Dark"]` gives each colour style a colour per mode, `"modes": { "Dark": "#1c1c1e" }` beside
 * its `color` (the first mode's); a frame with `"mode": "Dark"` shows style colours in that mode.
 *
 * Website (design-site.ts): `"site": { "name", "about", "lang" }` says what the design is called as a website; a layer's
 * `"href"` is the web address, email address or phone number it opens there, and an image's `"alt"` what it shows.
 *
 * Libraries: a design with `"library": true` shares its components and styles; one brought in from it keeps
 * `"from": { "design", "id" }` (see design-library.ts).
 *
 * Pages: `"pages": [{ "id": "p1", "name": "Screens" }, { "id": "p2", "name": "Ideas" }]` splits the design's frames
 * into canvases of their own; a frame with `"page": "p2"` is on that page, and one with none on the first.
 *
 * Auto layout (Figma's): a frame with `"layout": { "dir": "row" | "column", "gap": 8, "pad": 16, "align": "start" |
 * "center" | "end", "hug": true }` places its shown layers one after another in their order, `gap` apart, `pad` in from
 * its edges, lined up across by `align`; a group counts as one. With `hug` the frame fits around them.
 *
 * Nested auto layout: a group can be inside another, `{ "id": "g2", "parent": "g1" }`, and have a `"layout"` of its own
 * with a `"box": "<layer id>"`, one of its layers drawn behind the rest (a card's background): they are placed `pad`
 * inside it, and it hugs them (with `hug`) or keeps its size. A layer or group in an auto layout can have `"stretch":
 * "w" | "h" | "both"` to fill the room the layout gives it on that side.
 */
export type NodeType = 'rect' | 'ellipse' | 'text' | 'instance' | 'image' | 'line' | 'path';
/** Where a line has arrowheads. */
export type LineEnds = 'none' | 'end' | 'both';
/** What a copy of a component changes in one of the component's layers. */
export interface Override { text?: string; fill?: string; color?: string }
/** A component layer's bindings to the component's properties, by property name. */
export interface Bind { text?: string; show?: string; swap?: string }
export type PropKind = keyof Bind;
/** A component property, found from what its layers are bound to, with its value as the component has it. */
export interface ComponentProp { name: string; kind: PropKind; value: string | boolean; layers: string[] }
export type Align = 'left' | 'center' | 'right';
/** A named colour; with modes, `modes` holds its colour in each mode after the first (the first's is `color`). */
export interface DesignStyle { name: string; color: string; modes?: Record<string, string> }
export type Decoration = 'underline' | 'strike';
export type TextCase = 'upper' | 'lower';
/** Part of a text layer's text set apart: from one character to before another, bolder, italic, coloured or underlined. */
export interface TextRun { from: number; to: number; weight?: number; italic?: boolean; color?: string; decoration?: Decoration }
/** How a text layer's box follows its words: as wide as its longest line, or as tall as its lines at its own width. */
export type AutoSize = 'width' | 'height';
/** A text style: the type a text layer takes when it uses it. */
export interface TextStyle { name: string; font: string; size: number; weight: number; lineHeight: number; letter: number }
/** How a text layer is set: its own type, or its text style's. */
export interface Type { font: string; size: number; weight: number; lineHeight: number; letter: number }
/** Fonts every Mobius has (Inter and JetBrains Mono come with it) or nearly every computer does; any other name works where it is installed. */
export const FONTS = ['Inter', 'JetBrains Mono', 'System UI', 'Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Verdana', 'Trebuchet MS', 'Courier New'] as const;
export const DEFAULT_FONT = 'Inter';
export interface DesignNode { id: string; type: NodeType; name: string; x: number; y: number; w: number; h: number; fill: string; radius: number; opacity: number; text: string; size: number; weight: number; color: string; align: Align; stroke: string; strokeWidth: number; hidden?: boolean; locked?: boolean; of?: string; overrides?: Record<string, Override>; src?: string; flip?: boolean; dash?: boolean; ends?: LineEnds; group?: string; font?: string; lineHeight?: number; letter?: number; decoration?: Decoration; case?: TextCase; textStyle?: string; rotate?: number; shadow?: Shadow; blur?: number; gradient?: Gradient; points?: PathPoint[]; closed?: boolean; link?: string; pin?: Pin; stretch?: Stretch; fills?: Paint[]; fit?: Fit; transition?: Transition; overlay?: boolean; bind?: Bind; props?: Record<string, string | boolean>; runs?: TextRun[]; autoSize?: AutoSize; /** Stays where it is inside an auto layout, over the layers it places. */ absolute?: boolean; limits?: Limits; shadows?: Shadow[]; blend?: Blend; /** Blurs what is behind the layer, by this many px (frosted glass). */ backdrop?: number; /** A polygon or star path: its sides, and a star's inner reach. */ shape?: PolyShape; /** A rectangle's corners one by one: top left, top right, bottom right, bottom left. */ corners?: Corners; /** What a picture shows, for people who cannot see it (on a website). */ alt?: string; /** On a website, the web address, email or phone number it opens. */ href?: string; /** What starts its link in Present: a click (when left out) or the pointer coming over it. */ trigger?: 'hover' }
export type PinX = 'left' | 'right' | 'both' | 'center' | 'scale';
export type PinY = 'top' | 'bottom' | 'both' | 'center' | 'scale';
/** What a layer keeps when its frame is resized: see the top of this file. */
export interface Pin { x?: PinX; y?: PinY }
/** A component that is one version of a set: the set's name and its own values for the set's properties. */
export interface Variant { set: string; props: Record<string, string> }
/**
 * How a link's frame comes in, in Present: fading in (when left out), at once, sliding in from the right or from below,
 * or smart: each top-level layer that has the same name in both frames moves and resizes from where it was to where it is.
 */
export type Transition = 'instant' | 'slide' | 'slide-up' | 'smart';
export const TRANSITIONS: readonly Transition[] = ['instant', 'slide', 'slide-up', 'smart'];
/** A fill drawn over a shape's own: a colour or a gradient. */
export type Paint = { color: string } | { gradient: Gradient };
/** How a picture fills its box: all of the box, cropped (cover); all of the picture, with room left (contain); or squeezed to it (stretch). */
export type Fit = 'cover' | 'contain' | 'stretch';
export const FITS: readonly Fit[] = ['cover', 'contain', 'stretch'];
/** Which way a layer (or a group) fills the room its auto layout gives it: its width, its height, or both. */
export type Stretch = 'w' | 'h' | 'both';
const STRETCH: readonly Stretch[] = ['w', 'h', 'both'];
/**
 * A group of a frame's layers. `parent` puts it inside another group; `layout` places its own layers and groups as
 * an auto layout does, inside `box`, one of its layers drawn behind them (a card's background), which hugs them unless
 * the layout says otherwise.
 */
export interface DesignGroup { id: string; name: string; op?: BoolOp; /** Its back-most shape clips the rest, and is not drawn. */ mask?: boolean; parent?: string; layout?: Layout; box?: string; stretch?: Stretch }
/** A drop shadow: offset, blur and spread in px, and its colour (most often see-through). */
export interface Shadow { x: number; y: number; blur: number; spread: number; color: string; /** Drawn inside the edge, as if the shape were pressed in. */ inner?: boolean }
/** How a layer's colours mix with what is under it (CSS's mix-blend-mode). */
export type Blend = 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn' | 'soft-light' | 'hard-light' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity';
export const BLENDS: readonly Blend[] = ['multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'soft-light', 'hard-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
/** Every shadow on a layer or frame, its first and the rest, in the order they are listed. */
export const shadowsOf = (n: { shadow?: Shadow; shadows?: Shadow[] }): Shadow[] => [...(n.shadow ? [n.shadow] : []), ...(n.shadows ?? [])];
/** A color between a gradient's ends, `at` 0 to 1 along it. */
export interface GradientStop { color: string; at: number }
/**
 * A gradient across a fill, from one color to another, with any more between them in order: straight, at `angle` degrees
 * (CSS's: 90 runs left to right), or `radial`, from its middle (`cx`, `cy`, shares of the box) out to the farthest corner.
 */
export interface Gradient { angle: number; from: string; to: string; mid?: GradientStop[]; radial?: boolean; cx?: number; cy?: number }
export const MAX_MID = 8;
export type LayoutAlign = 'start' | 'center' | 'end';
/** A frame's auto layout: see the top of this file. */
export interface Layout { dir: 'row' | 'column'; gap: number; pad: number; align: LayoutAlign; hug?: boolean; /** A row that runs out of width goes on below, `gap` apart. */ wrap?: boolean }
/** The sizes a layer keeps to when an auto layout stretches it. */
export interface Limits { minW?: number; maxW?: number; minH?: number; maxH?: number }
/** Where a component came from: another design (a library, by its path) and the component's id there. */
export interface LibraryRef { design: string; id: string }
/** A layout grid drawn over a frame (and snapped to): columns or rows with gutters and margins, or a square grid. */
export type LayoutGrid = { type: 'columns' | 'rows'; count: number; gutter: number; margin: number } | { type: 'grid'; size: number };
/** A guide line across a frame, dragged from a ruler: vertical at `at` px from its left (x), or horizontal from its top (y). */
export interface FrameGuide { axis: 'x' | 'y'; at: number }
export interface DesignFrame { shadows?: Shadow[]; /** In Present, the height of the screen it scrolls in, when it is taller. */ screen?: number; /** In Present, goes on to another frame by itself. */ after?: AfterDelay; grids?: LayoutGrid[]; guides?: FrameGuide[]; /** The mode its colour styles show in (the first when left out). */ mode?: string; from?: LibraryRef; id: string; name: string; x: number; y: number; w: number; h: number; fill: string; radius: number; stroke: string; strokeWidth: number; component?: boolean; groups?: DesignGroup[]; layout?: Layout; shadow?: Shadow; gradient?: Gradient; page?: string; variant?: Variant; children: DesignNode[] }
export interface DesignPage { id: string; name: string }
/** A note pinned on the canvas: on a frame (x, y inside it, so it moves with it) or, without one, on the canvas. */
export interface DesignComment { id: string; frame?: string; x: number; y: number; text: string; /** Who wrote it: the person (when left out) or Mobius. */ by?: 'mobius'; done?: boolean; at?: string }
/** A frame that goes on to another by itself in Present, after this many ms. */
export interface AfterDelay { ms: number; to: string }
/** How the design is saved as a website: what it is called and said to be in a search. */
export interface DesignSite { name?: string; about?: string; lang?: string }
/** A web address, an email address or a phone number a layer may open on a website. */
export const isAddress = (v: unknown): v is string => typeof v === 'string' && /^(https?:\/\/|mailto:|tel:)\S+$/i.test(v.trim());
/** What a person typed as an address (`example.com`, `name@example.com`, `+1 555 0100`), as a link needs it, or null. */
export function addressOf(typed: string): string | null {
  const t = typed.trim();
  const as = isAddress(t as unknown) ? t : /^[^\s@/]+@[^\s@]+\.[^\s@]+$/.test(t) ? `mailto:${t}` : /^\+?[\d\s().-]{6,}$/.test(t) ? `tel:${t.replace(/[^\d+]/g, '')}` : /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]\S*)?$/u.test(t) ? `https://${t}` : null;
  return as && isAddress(as) ? as : null;
}
function readSite(v: unknown): { site?: DesignSite } {
  if (typeof v !== 'object' || v === null) return {};
  const o = v as Record<string, unknown>, part = (k: string, most: number) => (typeof o[k] === 'string' && (o[k] as string).trim() ? { [k]: (o[k] as string).slice(0, most) } : {});
  const site: DesignSite = { ...part('name', 120), ...part('about', 300), ...part('lang', 20) };
  return Object.keys(site).length ? { site } : {};
}
export interface DesignDoc { version: 1; site?: DesignSite; /** The modes its colour styles have, such as Light and Dark: the first is `color`. */ modes?: string[]; /** Shared with other designs: its components and styles show in their Assets. */ library?: boolean; styles: DesignStyle[]; textStyles?: TextStyle[]; pages?: DesignPage[]; frames: DesignFrame[]; comments?: DesignComment[] }

import type { BoolOp, PathPoint } from './design-path';
import { BOOL_OPS } from './design-path';
import type { Corners, PolyShape } from './design-shapes';
import { readCorners, readShape } from './design-shapes';

const num = (v: unknown, fallback: number, min = -100_000, max = 100_000) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v * 100) / 100)) : fallback);
const str = (v: unknown, fallback: string, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : fallback);
const COLOR = /^(#[0-9a-f]{3}|#[0-9a-f]{6}|#[0-9a-f]{8}|style:.{1,60}|transparent)$/i;
const color = (v: unknown, fallback: string) => (typeof v === 'string' && COLOR.test(v.trim()) ? v.trim() : fallback);
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function readNode(v: unknown, i: number, taken: Set<string>): DesignNode {
  const o = obj(v);
  const points = o.type === 'path' ? readPoints(o.points) : [];
  const type: NodeType = o.type === 'path' && points.length >= 2 ? 'path' : o.type === 'ellipse' || o.type === 'text' || o.type === 'line' ? o.type : o.type === 'instance' && typeof o.of === 'string' && o.of ? 'instance' : o.type === 'image' && typeof o.src === 'string' && o.src ? 'image' : 'rect';
  let id = str(o.id, '', 40) || `n${i + 1}`;
  while (taken.has(id)) id = `${id}-${i}`;
  taken.add(id);
  return {
    id, type, name: str(o.name, NAMES[type], 80),
    // A line can lie flat or stand straight up, so one side of its box may be nothing.
    x: num(o.x, 0), y: num(o.y, 0), w: num(o.w, 100, type === 'line' ? 0 : 1), h: num(o.h, type === 'text' ? 24 : type === 'line' ? 0 : 100, type === 'line' ? 0 : 1),
    fill: color(o.fill, type === 'rect' || type === 'ellipse' || (type === 'path' && o.closed === true) ? '#d9d9de' : 'transparent'), radius: num(o.radius, 0, 0, 10_000), opacity: num(o.opacity, 1, 0, 1),
    text: str(o.text, type === 'text' ? 'Text' : ''), size: num(o.size, 16, 4, 400), weight: num(o.weight, 400, 100, 900), color: color(o.color, '#1d1d1f'),
    align: o.align === 'center' || o.align === 'right' ? o.align : 'left',
    stroke: color(o.stroke, type === 'line' || (type === 'path' && o.closed !== true) ? '#1d1d1f' : 'transparent'), strokeWidth: num(o.strokeWidth, type === 'line' || (type === 'path' && o.closed !== true) ? 2 : 0, 0, 1000),
    ...(o.hidden === true ? { hidden: true } : {}), ...(o.locked === true ? { locked: true } : {}),
    ...(type === 'instance' ? { of: str(o.of, '', 40), overrides: readOverrides(o.overrides), ...readProps(o.props) } : {}),
    ...readBind(o.bind, type),
    ...(type === 'image' ? { src: str(o.src, '', 500) } : {}),
    ...(type === 'path' ? { points, ...(o.closed === true ? { closed: true } : {}), ...(o.closed === true && readShape(o.shape) ? { shape: readShape(o.shape)! } : {}) } : {}),
    ...(type === 'rect' && readCorners(o.corners) ? { corners: readCorners(o.corners)! } : {}),
    ...(type === 'line' ? { ...(o.flip === true ? { flip: true } : {}), ...(o.dash === true ? { dash: true } : {}), ...(o.ends === 'end' || o.ends === 'both' ? { ends: o.ends } : {}) } : {}),
    ...(typeof o.group === 'string' && o.group ? { group: o.group.slice(0, 40) } : {}),
    ...(typeof o.link === 'string' && o.link ? { link: o.link.slice(0, 40), ...(TRANSITIONS.includes(o.transition as Transition) ? { transition: o.transition as Transition } : {}), ...(o.overlay === true && o.link !== 'back' ? { overlay: true } : {}), ...(o.trigger === 'hover' ? { trigger: 'hover' as const } : {}) } : {}),
    ...(isAddress(o.href) ? { href: o.href.trim().slice(0, 500) } : {}), ...(type === 'image' && typeof o.alt === 'string' && o.alt ? { alt: o.alt.slice(0, 500) } : {}),
    ...readPin(o.pin),
    ...(STRETCH.includes(o.stretch as Stretch) ? { stretch: o.stretch as Stretch } : {}),
    ...(o.absolute === true ? { absolute: true } : {}),
    ...readLimits(o.limits),
    ...(type === 'image' && FITS.includes(o.fit as Fit) && o.fit !== 'cover' ? { fit: o.fit as Fit } : {}),
    ...(type === 'rect' || type === 'ellipse' || type === 'path' ? readFills(o.fills) : {}),
    ...(type === 'text' ? readType(o) : {}),
    ...readEffects(o, type !== 'line' && type !== 'text' && type !== 'instance' && type !== 'image'),
    ...(typeof o.rotate === 'number' && Number.isFinite(o.rotate) && o.rotate % 360 !== 0 ? { rotate: num(((o.rotate % 360) + 540) % 360 - 180, 0, -180, 180) } : {}),
    ...(typeof o.blur === 'number' && o.blur > 0 ? { blur: num(o.blur, 0, 0, 500) } : {}),
    ...(BLENDS.includes(o.blend as Blend) ? { blend: o.blend as Blend } : {}),
    ...((type === 'rect' || type === 'ellipse' || type === 'path') && typeof o.backdrop === 'number' && o.backdrop > 0 ? { backdrop: num(o.backdrop, 0, 0, 200) } : {}),
  };
}

const PIN_X: readonly PinX[] = ['left', 'right', 'both', 'center', 'scale'];
const PIN_Y: readonly PinY[] = ['top', 'bottom', 'both', 'center', 'scale'];
function readPin(v: unknown): { pin?: Pin } {
  const o = obj(v);
  const x = PIN_X.includes(o.x as PinX) && o.x !== 'left' ? (o.x as PinX) : undefined;
  const y = PIN_Y.includes(o.y as PinY) && o.y !== 'top' ? (o.y as PinY) : undefined;
  return x || y ? { pin: { ...(x ? { x } : {}), ...(y ? { y } : {}) } } : {};
}

function readVariant(v: unknown): { variant?: Variant } {
  const o = obj(v);
  if (typeof o.set !== 'string' || !o.set.trim()) return {};
  const props = Object.fromEntries(Object.entries(obj(o.props)).filter(([k, x]) => k.trim() && typeof x === 'string').slice(0, 20).map(([k, x]) => [k.slice(0, 40), (x as string).slice(0, 60)]));
  return { variant: { set: o.set.trim().slice(0, 80), props } };
}

/** A path's points: two numbers (a corner) or six (with handles) each, kept to fractions near its box. */
function readPoints(v: unknown): PathPoint[] {
  const f = (x: unknown) => Math.round(Math.min(10, Math.max(-10, x as number)) * 10_000) / 10_000;
  return (Array.isArray(v) ? v : []).slice(0, 5000)
    .filter((p): p is number[] => Array.isArray(p) && (p.length === 2 || p.length === 6) && p.every((x) => typeof x === 'number' && Number.isFinite(x)))
    .map((p) => p.map(f) as PathPoint);
}

/** A shadow, and a gradient where the thing has a fill to put one in. */
function readShadow(v: unknown): Shadow | undefined {
  const sh = obj(v);
  if (!Object.keys(sh).length) return undefined;
  return { x: num(sh.x, 0), y: num(sh.y, 4), blur: num(sh.blur, 12, 0, 1000), spread: num(sh.spread, 0, -1000, 1000), color: color(sh.color, '#00000040'), ...(sh.inner === true ? { inner: true } : {}) };
}

function readEffects(o: Record<string, unknown>, filled: boolean): { shadow?: Shadow; shadows?: Shadow[]; gradient?: Gradient } {
  const out: { shadow?: Shadow; shadows?: Shadow[]; gradient?: Gradient } = {};
  const all = [readShadow(o.shadow), ...(Array.isArray(o.shadows) ? o.shadows.slice(0, 8).map(readShadow) : [])].filter((x): x is Shadow => !!x);
  if (all.length) out.shadow = all[0];
  if (all.length > 1) out.shadows = all.slice(1);
  const g = obj(o.gradient);
  if (filled && Object.keys(g).length) {
    const mid = (Array.isArray(g.mid) ? g.mid : []).slice(0, MAX_MID).map((m) => obj(m)).map((m) => ({ color: color(m.color, '#808080'), at: num(m.at, 0.5, 0, 1) })).sort((a, b) => a.at - b.at);
    const cx = num(g.cx, 0.5, -1, 2), cy = num(g.cy, 0.5, -1, 2);
    out.gradient = {
      angle: num(g.angle, 180, -360, 360), from: color(g.from, '#ffffff'), to: color(g.to, '#000000'),
      ...(mid.length ? { mid } : {}), ...(g.radial === true ? { radial: true, ...(cx !== 0.5 ? { cx } : {}), ...(cy !== 0.5 ? { cy } : {}) } : {}),
    };
  }
  return out;
}

/** A frame's layout grids and guides, where it has them. */
function readGrids(o: Record<string, unknown>): { grids?: LayoutGrid[]; guides?: FrameGuide[] } {
  const grids = (Array.isArray(o.grids) ? o.grids : []).slice(0, 8).map((g) => obj(g)).map((g): LayoutGrid | null => {
    if (g.type === 'grid') return { type: 'grid', size: num(g.size, 8, 1, 1000) };
    if (g.type === 'columns' || g.type === 'rows') return { type: g.type, count: Math.round(num(g.count, 4, 1, 100)), gutter: num(g.gutter, 16, 0, 1000), margin: num(g.margin, 0, 0, 1000) };
    return null;
  }).filter((g): g is LayoutGrid => g !== null);
  const guides = (Array.isArray(o.guides) ? o.guides : []).slice(0, 100).map((g) => obj(g)).filter((g) => (g.axis === 'x' || g.axis === 'y') && typeof g.at === 'number').map((g): FrameGuide => ({ axis: g.axis as 'x' | 'y', at: num(g.at, 0) }));
  return { ...(grids.length ? { grids } : {}), ...(guides.length ? { guides } : {}) };
}

/** Fills over a shape's own, at most eight. */
function readFills(v: unknown): { fills?: Paint[] } {
  const out = (Array.isArray(v) ? v : []).slice(0, 8).map((p) => obj(p)).map((p): Paint | null => {
    if (Object.keys(obj(p.gradient)).length) return { gradient: readEffects({ gradient: p.gradient }, true).gradient! };
    return typeof p.color === 'string' && COLOR.test(p.color.trim()) ? { color: p.color.trim() } : null;
  }).filter((p): p is Paint => p !== null);
  return out.length ? { fills: out } : {};
}

/** A text layer's own type and text style, where they differ from the plain defaults. */
function readType(o: Record<string, unknown>): Partial<DesignNode> {
  const out: Partial<DesignNode> = {};
  if (typeof o.font === 'string' && o.font.trim()) out.font = o.font.trim().slice(0, 60);
  if (typeof o.lineHeight === 'number' && Number.isFinite(o.lineHeight) && o.lineHeight !== 1.25) out.lineHeight = num(o.lineHeight, 1.25, 0.5, 4);
  if (typeof o.letter === 'number' && Number.isFinite(o.letter) && o.letter !== 0) out.letter = num(o.letter, 0, -50, 200);
  if (o.decoration === 'underline' || o.decoration === 'strike') out.decoration = o.decoration;
  if (o.case === 'upper' || o.case === 'lower') out.case = o.case;
  if (typeof o.textStyle === 'string' && o.textStyle) out.textStyle = o.textStyle.slice(0, 60);
  if (o.autoSize === 'width' || o.autoSize === 'height') out.autoSize = o.autoSize;
  const length = typeof o.text === 'string' ? o.text.length : 0;
  const runs = (Array.isArray(o.runs) ? o.runs : []).slice(0, 500).map((r) => obj(r)).flatMap((r): TextRun[] => {
    const from = Math.max(0, Math.floor(num(r.from, 0))), to = Math.min(length, Math.floor(num(r.to, 0)));
    if (to <= from) return [];
    const run: TextRun = { from, to };
    if (typeof r.weight === 'number') run.weight = num(r.weight, 400, 100, 900);
    if (r.italic === true) run.italic = true;
    if (typeof r.color === 'string' && COLOR.test(r.color.trim())) run.color = r.color.trim();
    if (r.decoration === 'underline' || r.decoration === 'strike') run.decoration = r.decoration;
    return Object.keys(run).length > 2 ? [run] : [];
  }).sort((a, b) => a.from - b.from).filter((r, i, all) => i === 0 || r.from >= all[i - 1]!.to);
  if (runs.length) out.runs = runs;
  return out;
}

function readTextStyle(v: unknown): TextStyle | null {
  const o = obj(v);
  if (typeof o.name !== 'string' || !o.name) return null;
  return { name: str(o.name, '', 60), font: str(o.font, DEFAULT_FONT, 60) || DEFAULT_FONT, size: num(o.size, 16, 4, 400), weight: num(o.weight, 400, 100, 900), lineHeight: num(o.lineHeight, 1.25, 0.5, 4), letter: num(o.letter, 0, -50, 200) };
}

/** How a text layer is set: by its text style while it uses one that is there, else by its own type. */
export function typeOf(n: DesignNode, doc: Pick<DesignDoc, 'textStyles'>): Type {
  const s = n.textStyle ? doc.textStyles?.find((t) => t.name === n.textStyle) : undefined;
  if (s) return { font: s.font, size: s.size, weight: s.weight, lineHeight: s.lineHeight, letter: s.letter };
  return { font: n.font ?? DEFAULT_FONT, size: n.size, weight: n.weight, lineHeight: n.lineHeight ?? 1.25, letter: n.letter ?? 0 };
}

/** A family as CSS: quoted, with a fallback of its kind. */
export function fontStack(font: string): string {
  if (font === 'System UI') return 'system-ui, sans-serif';
  const kind = /mono|courier/i.test(font) ? 'monospace' : /georgia|times|serif$/i.test(font) && !/sans/i.test(font) ? 'serif' : 'sans-serif';
  return `"${font.replace(/["\\]/g, '')}", ${kind}`;
}

/** Sets a text layer's type: it no longer follows a text style, and keeps that style's type as its own first. */
export function setType(n: DesignNode, doc: Pick<DesignDoc, 'textStyles'>, part: Partial<Type>): void {
  const t = { ...typeOf(n, doc), ...part };
  delete n.textStyle;
  n.size = t.size;
  n.weight = t.weight;
  if (t.font === DEFAULT_FONT) delete n.font; else n.font = t.font;
  if (t.lineHeight === 1.25) delete n.lineHeight; else n.lineHeight = t.lineHeight;
  if (t.letter === 0) delete n.letter; else n.letter = t.letter;
}

function readLayout(v: unknown): Layout | undefined {
  const o = obj(v);
  if (o.dir !== 'row' && o.dir !== 'column') return undefined;
  return { dir: o.dir, gap: num(o.gap, 0, -10_000, 10_000), pad: num(o.pad, 0, 0, 10_000), align: o.align === 'center' || o.align === 'end' ? o.align : 'start', ...(o.hug === true ? { hug: true } : {}), ...(o.wrap === true && o.dir === 'row' ? { wrap: true } : {}) };
}

/**
 * A frame's groups as it uses them: one for each group its layers name (named, or given a name), those that hold other
 * groups, and none that holds nothing. A group inside one that is not there (or inside itself) is not inside any.
 */
function readGroups(v: unknown, children: DesignNode[]): DesignGroup[] {
  const raw = (Array.isArray(v) ? v : []).slice(0, 1000).map((g) => obj(g)).filter((g) => typeof g.id === 'string' && g.id);
  const byId = new Map(raw.map((g) => [str(g.id, '', 40), g] as const));
  const used = [...new Set(children.map((c) => c.group).filter((g): g is string => !!g))];
  // The groups the layers name, then the groups that hold them, outward.
  const ids: string[] = [];
  for (const first of used) {
    for (let at: string | undefined = first, hops = 0; at && !ids.includes(at) && hops < 50; hops++) {
      ids.push(at);
      const p: unknown = byId.get(at)?.parent;
      at = typeof p === 'string' && byId.has(p.slice(0, 40)) ? p.slice(0, 40) : undefined;
    }
  }
  const groups = ids.map((id, i): DesignGroup => {
    const g = byId.get(id) ?? {};
    const layout = readLayout(g.layout);
    const box = typeof g.box === 'string' && children.some((c) => c.id === g.box && c.group === id) ? g.box : undefined;
    return {
      id, name: str(g.name, '', 80) || `Group ${i + 1}`,
      ...(BOOL_OPS.includes(g.op as BoolOp) ? { op: g.op as BoolOp } : g.mask === true ? { mask: true } : {}),
      ...(typeof g.parent === 'string' && ids.includes(g.parent.slice(0, 40)) ? { parent: g.parent.slice(0, 40) } : {}),
      ...(layout ? { layout } : {}), ...(box ? { box } : {}),
      ...(STRETCH.includes(g.stretch as Stretch) ? { stretch: g.stretch as Stretch } : {}),
    };
  });
  // A loop of groups inside each other is broken where it closes.
  for (const g of groups) {
    const seen = new Set<string>([g.id]);
    for (let p = g.parent; p; p = groups.find((x) => x.id === p)?.parent) {
      if (seen.has(p)) { delete g.parent; break; }
      seen.add(p);
    }
  }
  return groups;
}

const NAMES: Record<NodeType, string> = { path: 'Path', text: 'Text', ellipse: 'Ellipse', instance: 'Copy', rect: 'Rectangle', image: 'Image', line: 'Line' };

function readLimits(v: unknown): { limits?: Limits } {
  const o = obj(v), out: Limits = {};
  for (const k of ['minW', 'maxW', 'minH', 'maxH'] as const) if (typeof o[k] === 'number' && Number.isFinite(o[k]) && (o[k] as number) >= 1) out[k] = Math.round(Math.min(100_000, o[k] as number));
  return Object.keys(out).length ? { limits: out } : {};
}

function readBind(v: unknown, type: NodeType): { bind?: Bind } {
  const o = obj(v), b: Bind = {};
  const name = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, 40) : undefined);
  if (type === 'text' && name(o.text)) b.text = name(o.text);
  if (name(o.show)) b.show = name(o.show);
  if (type === 'instance' && name(o.swap)) b.swap = name(o.swap);
  return Object.keys(b).length ? { bind: b } : {};
}

function readProps(v: unknown): { props?: Record<string, string | boolean> } {
  const out: Record<string, string | boolean> = {};
  for (const [k, x] of Object.entries(obj(v)).slice(0, 50)) if (k.trim() && (typeof x === 'boolean' || typeof x === 'string')) out[k.trim().slice(0, 40)] = typeof x === 'string' ? x.slice(0, 2000) : x;
  return Object.keys(out).length ? { props: out } : {};
}

function readOverrides(v: unknown): Record<string, Override> {
  const out: Record<string, Override> = {};
  for (const [id, raw] of Object.entries(obj(v)).slice(0, 500)) {
    const o = obj(raw), one: Override = {};
    if (typeof o.text === 'string') one.text = o.text.slice(0, 2000);
    if (typeof o.fill === 'string' && COLOR.test(o.fill.trim())) one.fill = o.fill.trim();
    if (typeof o.color === 'string' && COLOR.test(o.color.trim())) one.color = o.color.trim();
    if (Object.keys(one).length) out[id.slice(0, 40)] = one;
  }
  return out;
}

/** The design in a file, or why it cannot be read. */
export function parseDesign(text: string): { doc: DesignDoc } | { error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text || '{}'); } catch (e) { return { error: e instanceof Error ? e.message : 'not JSON' }; }
  const o = obj(raw);
  const taken = new Set<string>();
  const styles = (Array.isArray(o.styles) ? o.styles : []).map((s) => obj(s)).filter((s) => typeof s.name === 'string' && s.name).slice(0, 100).map((s): DesignStyle => {
    const modes = Object.entries(obj(s.modes)).slice(0, 10).filter(([, v]) => typeof v === 'string' && COLOR.test(v.trim()) && !v.startsWith('style:')).map(([k, v]) => [k.slice(0, 40), (v as string).trim()] as const);
    return { name: str(s.name, '', 60), color: color(s.color, '#000000'), ...(modes.length ? { modes: Object.fromEntries(modes) } : {}) };
  });
  const modeNames = [...new Set((Array.isArray(o.modes) ? o.modes : []).filter((m): m is string => typeof m === 'string' && m.trim() !== '').map((m) => m.trim().slice(0, 40)))].slice(0, 10);
  const textStyles = (Array.isArray(o.textStyles) ? o.textStyles : []).slice(0, 100).map(readTextStyle).filter((t): t is TextStyle => t !== null);
  const frames = (Array.isArray(o.frames) ? o.frames : []).slice(0, 200).map((f, i): DesignFrame => {
    const fo = obj(f);
    let id = str(fo.id, '', 40) || `f${i + 1}`;
    while (taken.has(id)) id = `${id}-${i}`;
    taken.add(id);
    return {
      id, name: str(fo.name, `Frame ${i + 1}`, 80), x: num(fo.x, i * 460), y: num(fo.y, 0), w: num(fo.w, 393, 1), h: num(fo.h, 852, 1),
      fill: color(fo.fill, '#ffffff'), radius: num(fo.radius, 0, 0, 10_000), stroke: color(fo.stroke, 'transparent'), strokeWidth: num(fo.strokeWidth, 0, 0, 1000),
      ...(fo.component === true ? { component: true } : {}),
      ...readEffects(fo, true),
      ...(typeof fo.page === 'string' && fo.page ? { page: fo.page.slice(0, 40) } : {}),
      ...readGrids(fo),
      ...(typeof fo.screen === 'number' && fo.screen >= 1 ? { screen: num(fo.screen, 1, 1, 100_000) } : {}),
      ...(typeof obj(fo.after).to === 'string' && obj(fo.after).to && typeof obj(fo.after).ms === 'number' ? { after: { ms: num(obj(fo.after).ms, 1000, 0, 600_000), to: str(obj(fo.after).to, '', 40) } } : {}),
      ...(typeof fo.mode === 'string' && modeNames.length > 1 && modeNames.indexOf(fo.mode) > 0 ? { mode: fo.mode } : {}),
      ...(fo.component === true ? readVariant(fo.variant) : {}),
      ...(fo.component === true && typeof obj(fo.from).design === 'string' && typeof obj(fo.from).id === 'string' ? { from: { design: str(obj(fo.from).design, '', 500), id: str(obj(fo.from).id, '', 40) } } : {}),
      children: (Array.isArray(fo.children) ? fo.children : []).slice(0, 2000).map((n, j) => readNode(n, j, taken)),
    };
  });
  for (const [i, f] of frames.entries()) {
    const fo = obj((o.frames as unknown[])[i]);
    const groups = readGroups(fo.groups, f.children);
    if (groups.length) f.groups = groups;
    const layout = readLayout(fo.layout);
    if (layout) f.layout = layout;
    layoutFrame(f);
  }
  const seen = new Set<string>();
  const pages = (Array.isArray(o.pages) ? o.pages : []).slice(0, 100).map((p) => obj(p)).filter((p) => typeof p.id === 'string' && p.id && !seen.has(p.id) && seen.add(p.id)).map((p, i) => ({ id: str(p.id, '', 40), name: str(p.name, '', 80) || `Page ${i + 1}` }));
  const comments = readComments(o.comments, frames);
  const doc: DesignDoc = { version: 1, ...readSite(o.site), ...(o.library === true ? { library: true } : {}), ...(modeNames.length > 1 ? { modes: modeNames } : {}), styles, ...(textStyles.length ? { textStyles } : {}), ...(pages.length ? { pages } : {}), frames, ...(comments.length ? { comments } : {}) };
  tidyPages(doc);
  return { doc };
}

/** Written back with only what differs from the defaults on each layer, so the file stays short and readable. */
export function writeDesign(doc: DesignDoc): string {
  const node = (n: DesignNode) => {
    const out: Record<string, unknown> = { id: n.id, type: n.type, name: n.name, x: n.x, y: n.y, w: n.w, h: n.h };
    if (n.type === 'rect' || n.type === 'ellipse' || n.type === 'path' || n.fill !== 'transparent') out.fill = n.fill;
    if (n.type === 'image') out.src = n.src;
    if (n.type === 'path') Object.assign(out, { points: n.points }, n.closed ? { closed: true } : {}, n.shape ? { shape: n.shape } : {});
    if (n.corners) out.corners = n.corners;
    if (n.type === 'line') Object.assign(out, { stroke: n.stroke, strokeWidth: n.strokeWidth }, n.flip ? { flip: true } : {}, n.dash ? { dash: true } : {}, n.ends && n.ends !== 'none' ? { ends: n.ends } : {});
    if (n.type === 'instance') Object.assign(out, { of: n.of }, n.overrides && Object.keys(n.overrides).length ? { overrides: n.overrides } : {}, n.props && Object.keys(n.props).length ? { props: n.props } : {});
    if (n.bind && Object.keys(n.bind).length) out.bind = n.bind;
    if (n.radius) out.radius = n.radius;
    if (n.opacity !== 1) out.opacity = n.opacity;
    if (n.type === 'text') Object.assign(out, { text: n.text, size: n.size, weight: n.weight, color: n.color }, n.align !== 'left' ? { align: n.align } : {}, n.font ? { font: n.font } : {}, n.lineHeight !== undefined ? { lineHeight: n.lineHeight } : {}, n.letter ? { letter: n.letter } : {}, n.decoration ? { decoration: n.decoration } : {}, n.case ? { case: n.case } : {}, n.textStyle ? { textStyle: n.textStyle } : {}, n.runs?.length ? { runs: n.runs } : {}, n.autoSize ? { autoSize: n.autoSize } : {});
    if (n.type === 'path' || (n.type !== 'line' && n.strokeWidth > 0 && n.stroke !== 'transparent')) Object.assign(out, { stroke: n.stroke, strokeWidth: n.strokeWidth });
    if (n.hidden) out.hidden = true;
    if (n.locked) out.locked = true;
    if (n.group) out.group = n.group;
    if (n.link) Object.assign(out, { link: n.link }, n.transition ? { transition: n.transition } : {}, n.overlay ? { overlay: true } : {}, n.trigger ? { trigger: n.trigger } : {});
    if (n.href) out.href = n.href;
    if (n.alt) out.alt = n.alt;
    if (n.pin) out.pin = n.pin;
    if (n.stretch) out.stretch = n.stretch;
    if (n.absolute) out.absolute = true;
    if (n.limits && Object.keys(n.limits).length) out.limits = n.limits;
    if (n.fills?.length) out.fills = n.fills;
    if (n.fit && n.fit !== 'cover') out.fit = n.fit;
    if (n.rotate) out.rotate = n.rotate;
    if (n.shadow) out.shadow = n.shadow;
    if (n.shadows?.length) out.shadows = n.shadows;
    if (n.blend) out.blend = n.blend;
    if (n.backdrop) out.backdrop = n.backdrop;
    if (n.blur) out.blur = n.blur;
    if (n.gradient) out.gradient = n.gradient;
    return out;
  };
  const frames = doc.frames.map((f) => ({ id: f.id, ...(f.page ? { page: f.page } : {}), ...(f.mode ? { mode: f.mode } : {}), ...(f.screen ? { screen: f.screen } : {}), ...(f.after ? { after: f.after } : {}), ...(f.grids?.length ? { grids: f.grids } : {}), ...(f.guides?.length ? { guides: f.guides } : {}), name: f.name, x: f.x, y: f.y, w: f.w, h: f.h, fill: f.fill, radius: f.radius, ...(f.strokeWidth > 0 && f.stroke !== 'transparent' ? { stroke: f.stroke, strokeWidth: f.strokeWidth } : {}), ...(f.component ? { component: true } : {}), ...(f.variant ? { variant: f.variant } : {}), ...(f.from ? { from: f.from } : {}), ...(f.groups?.length ? { groups: f.groups } : {}), ...(f.layout ? { layout: f.layout } : {}), ...(f.shadow ? { shadow: f.shadow } : {}), ...(f.shadows?.length ? { shadows: f.shadows } : {}), ...(f.gradient ? { gradient: f.gradient } : {}), children: f.children.map(node) }));
  // One layer per line: readable, and a change shows as the lines of the layers it touched.
  const lines = ['{', '  "version": 1,', ...(doc.site && Object.keys(doc.site).length ? [`  "site": ${JSON.stringify(doc.site)},`] : []), ...(doc.library ? ['  "library": true,'] : []), ...(doc.modes && doc.modes.length > 1 ? [`  "modes": ${JSON.stringify(doc.modes)},`] : []), `  "styles": [${doc.styles.length ? `\n${doc.styles.map((s) => `    ${JSON.stringify(s)}`).join(',\n')}\n  ` : ''}],`, ...(doc.textStyles?.length ? [`  "textStyles": [\n${doc.textStyles.map((t) => `    ${JSON.stringify(t)}`).join(',\n')}\n  ],`] : []), ...(doc.pages?.length ? [`  "pages": ${JSON.stringify(doc.pages)},`] : []), '  "frames": ['];
  frames.forEach((f, i) => {
    const { children, ...head } = f;
    const headText = JSON.stringify(head).slice(0, -1);
    lines.push(`    ${headText}, "children": [${children.length ? '' : ']}'}${i < frames.length - 1 && !children.length ? ',' : ''}`);
    if (children.length) {
      children.forEach((c, j) => lines.push(`      ${JSON.stringify(c)}${j < children.length - 1 ? ',' : ''}`));
      lines.push(`    ]}${i < frames.length - 1 ? ',' : ''}`);
    }
  });
  if (doc.comments?.length) lines.push('  ],', '  "comments": [', ...doc.comments.map((c, i) => `    ${JSON.stringify(c)}${i < doc.comments!.length - 1 ? ',' : ''}`), '  ]', '}', '');
  else lines.push('  ]', '}', '');
  return lines.join('\n');
}

/** Comments read from a file: each needs words; one whose frame is gone stays, on the canvas where it was. */
function readComments(v: unknown, frames: DesignFrame[]): DesignComment[] {
  const ids = new Set(frames.map((f) => f.id));
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).slice(0, 2000).map((c) => obj(c)).filter((c) => typeof c.text === 'string' && c.text.trim() !== '').map((c, i): DesignComment => {
    let id = str(c.id, '', 40) || `c${i + 1}`;
    while (seen.has(id)) id = `${id}-${i}`;
    seen.add(id);
    const frame = typeof c.frame === 'string' && ids.has(c.frame) ? c.frame : undefined;
    return { id, ...(frame ? { frame } : {}), x: num(c.x, 0), y: num(c.y, 0), text: str(c.text, '', 4000), ...(c.by === 'mobius' ? { by: 'mobius' as const } : {}), ...(c.done === true ? { done: true } : {}), ...(typeof c.at === 'string' ? { at: c.at.slice(0, 40) } : {}) };
  });
}

/** A colour as CSS: a style's colour, or the colour itself. */
const modeDocs = new WeakMap<DesignDoc, Map<string, DesignDoc>>();
/**
 * The design as a frame in `mode` shows it: its colour styles take that mode's colours. The design itself when the mode
 * is the first (or there are none). The same object each time for the same design, so it can be compared.
 */
export function inMode(doc: DesignDoc, mode: string | undefined): DesignDoc {
  if (!mode || !doc.modes || doc.modes.indexOf(mode) <= 0) return doc;
  let byMode = modeDocs.get(doc);
  if (!byMode) { byMode = new Map(); modeDocs.set(doc, byMode); }
  let out = byMode.get(mode);
  if (!out) { out = { ...doc, styles: doc.styles.map((s) => ({ name: s.name, color: s.modes?.[mode] ?? s.color })) }; byMode.set(mode, out); }
  return out;
}

/** Another mode for the colour styles (Dark first, as a design starts Light), each style starting with its colour as it is. Returns its name. */
export function addMode(doc: DesignDoc): string {
  const modes = doc.modes && doc.modes.length > 1 ? doc.modes : ['Light'];
  let name = modes.includes('Dark') ? '' : 'Dark';
  for (let n = modes.length + 1; !name; n++) if (!modes.includes(`Mode ${n}`)) name = `Mode ${n}`;
  doc.modes = [...modes, name];
  return name;
}

/** A mode taken away: its colours go, and frames shown in it show in the first. With one left, there are no modes. */
export function removeMode(doc: DesignDoc, name: string): void {
  if (!doc.modes || doc.modes.indexOf(name) <= 0) return;
  doc.modes = doc.modes.filter((m) => m !== name);
  for (const s of doc.styles) if (s.modes) { delete s.modes[name]; if (Object.keys(s.modes).length === 0) delete s.modes; }
  for (const f of doc.frames) if (f.mode === name) delete f.mode;
  if (doc.modes.length < 2) { delete doc.modes; for (const s of doc.styles) delete s.modes; }
}

/** A mode renamed, everywhere it is named. Returns false when the name is taken or empty. */
export function renameMode(doc: DesignDoc, from: string, to: string): boolean {
  const name = to.trim().slice(0, 40);
  if (!doc.modes?.includes(from) || !name || doc.modes.includes(name)) return false;
  doc.modes = doc.modes.map((m) => (m === from ? name : m));
  for (const s of doc.styles) if (s.modes && from in s.modes) { s.modes[name] = s.modes[from]!; delete s.modes[from]; }
  for (const f of doc.frames) if (f.mode === from) f.mode = name;
  return true;
}

/** A style's colour in a mode. */
export const colourIn = (s: DesignStyle, doc: Pick<DesignDoc, 'modes'>, mode: string): string => (doc.modes?.indexOf(mode) ?? 0) > 0 ? s.modes?.[mode] ?? s.color : s.color;

export function resolveColor(c: string, styles: readonly DesignStyle[]): string {
  if (c.startsWith('style:')) return styles.find((s) => s.name === c.slice(6))?.color ?? '#ff00ff';
  return c;
}

/** Ids of frames and layers new in `after` or different from `before`. */
export function changedIds(before: DesignDoc | null, after: DesignDoc): Set<string> {
  const was = new Map<string, string>();
  for (const f of before?.frames ?? []) {
    const { children, ...head } = f;
    was.set(f.id, JSON.stringify(head));
    for (const n of children) was.set(n.id, JSON.stringify(n));
  }
  const out = new Set<string>();
  for (const f of after.frames) {
    const { children, ...head } = f;
    if (was.get(f.id) !== JSON.stringify(head)) out.add(f.id);
    for (const n of children) if (was.get(n.id) !== JSON.stringify(n)) out.add(n.id);
  }
  return out;
}

/** An id not used anywhere in the design yet. */
export function freshId(doc: DesignDoc, prefix: 'f' | 'n' | 'g'): string {
  const used = new Set(doc.frames.flatMap((f) => [f.id, ...f.children.map((c) => c.id), ...(f.groups ?? []).map((g) => g.id)]));
  let n = used.size + 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** The relative luminance contrast of two #rrggbb colours (1 to 21); AA for body text needs 4.5. */
export function contrast(a: string, b: string): number | null {
  const lum = (hex: string) => {
    const m = /^#([0-9a-f]{6})/i.exec(hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex);
    if (!m) return null;
    const [r, g, bl] = [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const x = lum(a), y = lum(b);
  if (x === null || y === null) return null;
  return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100;
}

/** A new frame is placed to the right of the others. */
export function nextFramePlace(doc: DesignDoc): { x: number; y: number } {
  const right = doc.frames.reduce((m, f) => Math.max(m, f.x + f.w), -80);
  return { x: right + 80, y: doc.frames[0]?.y ?? 0 };
}

/**
 * Moves a layer in the layer list: `above` or `below` another layer (the list shows the front-most layer first, so
 * above is in front), or onto a frame, where it goes in front of the rest. A layer moved to another frame keeps its
 * place on the canvas. Returns false when nothing moved.
 */
export function moveLayer(doc: DesignDoc, id: string, target: string, place: 'above' | 'below'): boolean {
  if (id === target) return false;
  const from = doc.frames.find((f) => f.children.some((c) => c.id === id));
  if (!from) return false;
  const toFrame = doc.frames.find((f) => f.id === target) ?? doc.frames.find((f) => f.children.some((c) => c.id === target));
  if (!toFrame) return false;
  const node = from.children.find((c) => c.id === id)!;
  from.children = from.children.filter((c) => c !== node);
  if (from !== toFrame) { node.x += from.x - toFrame.x; node.y += from.y - toFrame.y; }
  const at = toFrame.id === target ? toFrame.children.length : toFrame.children.findIndex((c) => c.id === target) + (place === 'above' ? 1 : 0);
  // Dropped beside a grouped layer it joins that group; anywhere else it leaves its own.
  const beside = toFrame.children.find((c) => c.id === target);
  if (beside?.group) node.group = beside.group; else delete node.group;
  toFrame.children.splice(at, 0, node);
  const named = from.groups?.find((g) => g.id === node.group);
  if (node.group && from !== toFrame && named && !toFrame.groups?.some((g) => g.id === node.group)) toFrame.groups = [...(toFrame.groups ?? []), named];
  if (from.groups) { from.groups = from.groups.filter((g) => from.children.some((c) => c.group === g.id)); if (!from.groups.length) delete from.groups; }
  return true;
}

/** The component a copy is of, if it is still there. */
export function componentOf(doc: DesignDoc, n: DesignNode): DesignFrame | null {
  return n.type === 'instance' ? doc.frames.find((f) => f.id === n.of && f.component) ?? null : null;
}

/** A component's layer as one copy shows it: with that copy's own text and colours. */
export function withOverride(layer: DesignNode, copy: DesignNode): DesignNode {
  const o = copy.overrides?.[layer.id];
  const b = layer.bind, p = copy.props;
  if (!o && !(b && p)) return layer;
  const out = { ...layer };
  if (b && p) {
    const text = b.text !== undefined ? p[b.text] : undefined, show = b.show !== undefined ? p[b.show] : undefined, swap = b.swap !== undefined ? p[b.swap] : undefined;
    if (typeof text === 'string') out.text = text;
    if (typeof show === 'boolean') { if (show) delete out.hidden; else out.hidden = true; }
    if (typeof swap === 'string' && swap) out.of = swap;
  }
  return o ? Object.assign(out, o) : out;
}

/** A component's properties, from its layers' bindings, in layer order; a name bound by two kinds keeps the first. */
export function propsOf(main: Pick<DesignFrame, 'children'>): ComponentProp[] {
  const out: ComponentProp[] = [];
  for (const n of main.children) {
    for (const kind of ['text', 'show', 'swap'] as const) {
      const name = n.bind?.[kind];
      if (!name) continue;
      const had = out.find((p) => p.name === name);
      if (had) { if (had.kind === kind) had.layers.push(n.id); continue; }
      out.push({ name, kind, value: kind === 'text' ? n.text : kind === 'show' ? !n.hidden : n.of ?? '', layers: [n.id] });
    }
  }
  return out;
}

/** The component and the other versions in its variant set: properties are shared across them, by name. */
const propFamily = (doc: DesignDoc, main: DesignFrame) => (main.variant ? doc.frames.filter((f) => f.component && f.variant?.set === main.variant!.set) : [main]);

/** A property renamed on the component (and its variants) and on every copy of them. */
export function renameProp(doc: DesignDoc, mainId: string, from: string, to: string): void {
  const main = doc.frames.find((f) => f.id === mainId);
  const name = to.trim().slice(0, 40);
  if (!main || !name || name === from) return;
  const family = propFamily(doc, main);
  for (const f of family) for (const n of f.children) for (const k of ['text', 'show', 'swap'] as const) if (n.bind?.[k] === from) n.bind[k] = name;
  const ids = new Set(family.map((f) => f.id));
  for (const f of doc.frames) for (const n of f.children) if (n.type === 'instance' && ids.has(n.of ?? '') && n.props && from in n.props) { n.props[name] = n.props[from]!; delete n.props[from]; }
}

/** A layer bound to a property (named, or a fresh name), or let go of one; copies forget a property nothing is bound to. */
export function bindProp(doc: DesignDoc, mainId: string, layerId: string, kind: PropKind, name: string | null): string | null {
  const main = doc.frames.find((f) => f.id === mainId);
  const n = main?.children.find((c) => c.id === layerId);
  if (!main || !n) return null;
  const was = n.bind?.[kind];
  if (name === null) {
    if (n.bind) { delete n.bind[kind]; if (Object.keys(n.bind).length === 0) delete n.bind; }
  } else {
    const other = propsOf(main).find((p) => p.name === name);
    const chosen = other && other.kind !== kind ? freshPropName(main, name) : name.trim().slice(0, 40) || freshPropName(main, n.name);
    n.bind = { ...n.bind, [kind]: chosen };
    name = chosen;
  }
  if (was && was !== name) {
    const family = propFamily(doc, main);
    if (!family.some((f) => propsOf(f).some((p) => p.name === was))) {
      const ids = new Set(family.map((f) => f.id));
      for (const f of doc.frames) for (const c of f.children) if (c.type === 'instance' && ids.has(c.of ?? '') && c.props) { delete c.props[was]; if (Object.keys(c.props).length === 0) delete c.props; }
    }
  }
  return name;
}

/** A property name not yet used by the component, from a wanted one ("Label", "Label 2", …). */
export function freshPropName(main: Pick<DesignFrame, 'children'>, want: string): string {
  const taken = new Set(propsOf(main).map((p) => p.name));
  const base = want.trim().slice(0, 36) || 'Property';
  let name = base, k = 2;
  while (taken.has(name)) name = `${base} ${k++}`;
  return name;
}

/**
 * Turns picked layers of one frame into a component: a new component frame, to the right of the others, holding them
 * (placed from its top left), and one copy of it where they were. Returns the new frame's and copy's ids.
 */
export function makeComponent(doc: DesignDoc, frameId: string, ids: readonly string[], name: string): { component: string; copy: string } | null {
  const from = doc.frames.find((f) => f.id === frameId);
  const picked = from?.children.filter((c) => ids.includes(c.id) && c.type !== 'instance') ?? [];
  if (!from || picked.length === 0) return null;
  const x0 = Math.min(...picked.map((c) => c.x)), y0 = Math.min(...picked.map((c) => c.y));
  const w = Math.max(...picked.map((c) => c.x + c.w)) - x0, h = Math.max(...picked.map((c) => c.y + c.h)) - y0;
  const component = freshId(doc, 'f');
  const place = nextFramePlace(doc);
  doc.frames.push({ id: component, name, ...place, w, h, fill: 'transparent', radius: 0, stroke: 'transparent', strokeWidth: 0, component: true, children: picked.map((c) => ({ ...c, x: c.x - x0, y: c.y - y0 })) });
  const at = from.children.indexOf(picked[picked.length - 1]!);
  const copy = freshId(doc, 'n');
  const node: DesignNode = { id: copy, type: 'instance', name, x: x0, y: y0, w, h, fill: 'transparent', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0, of: component, overrides: {} };
  from.children.splice(at + 1, 0, node);
  from.children = from.children.filter((c) => !picked.includes(c));
  return { component, copy };
}

/** A new copy of a component, its size, placed at (x, y) in a frame. */
export function copyOf(doc: DesignDoc, component: DesignFrame, x: number, y: number): DesignNode {
  return { id: freshId(doc, 'n'), type: 'instance', name: component.name, x: Math.round(x), y: Math.round(y), w: component.w, h: component.h, fill: 'transparent', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0, of: component.id, overrides: {} };
}

/** Turns a copy back into plain layers, as it shows now, in its place. Returns their ids. */
export function detach(doc: DesignDoc, copyId: string): string[] {
  const frame = doc.frames.find((f) => f.children.some((c) => c.id === copyId));
  const copy = frame?.children.find((c) => c.id === copyId);
  const main = copy && componentOf(doc, copy);
  if (!frame || !copy || !main) return [];
  const sx = copy.w / (main.w || 1), sy = copy.h / (main.h || 1);
  const layers = main.children.filter((c) => c.type !== 'instance').map((c) => {
    const shown = withOverride(c, copy);
    return { ...shown, id: freshId(doc, 'n'), x: Math.round(copy.x + c.x * sx), y: Math.round(copy.y + c.y * sy), w: Math.max(1, Math.round(c.w * sx)), h: Math.max(1, Math.round(c.h * sy)) };
  });
  // freshId counts what is used, so each new id is taken before the next is made.
  const ids: string[] = [];
  for (const l of layers) { while (ids.includes(l.id) || doc.frames.some((f) => f.children.some((c) => c.id === l.id))) l.id = `${l.id}x`; ids.push(l.id); }
  const at = frame.children.indexOf(copy);
  frame.children.splice(at, 1, ...layers);
  return ids;
}

/** A line's two ends, in its own box: top left to bottom right, or bottom left to top right when flipped. */
export function lineEnds(n: { w: number; h: number; flip?: boolean }): { x1: number; y1: number; x2: number; y2: number } {
  return n.flip ? { x1: 0, y1: n.h, x2: n.w, y2: 0 } : { x1: 0, y1: 0, x2: n.w, y2: n.h };
}

/**
 * A line drawn from one point to another, as its box and which way it runs. With `snap` (Shift held) it keeps to
 * steps of 45°: flat, straight up, or a true diagonal.
 */
export function lineFrom(x0: number, y0: number, x1: number, y1: number, snap = false): { x: number; y: number; w: number; h: number; flip?: true } {
  let dx = x1 - x0, dy = y1 - y0;
  if (snap) {
    const ax = Math.abs(dx), ay = Math.abs(dy);
    // tan(22.5°): nearer flat than diagonal, or nearer upright.
    if (ay < ax * 0.4142) dy = 0;
    else if (ax < ay * 0.4142) dx = 0;
    else { const m = Math.max(ax, ay); dx = Math.sign(dx) * m; dy = Math.sign(dy) * m; }
  }
  const box = { x: Math.round(Math.min(x0, x0 + dx)), y: Math.round(Math.min(y0, y0 + dy)), w: Math.round(Math.abs(dx)), h: Math.round(Math.abs(dy)) };
  return dx * dy < 0 ? { ...box, flip: true } : box;
}

/** Where a picture of `natural` size sits in `box` when all of it shows (CSS's object-fit: contain), from the box's corner. */
export function containBox(natural: { w: number; h: number }, box: { w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const scale = Math.min(box.w / (natural.w || 1), box.h / (natural.h || 1));
  const w = natural.w * scale, h = natural.h * scale;
  return { x: (box.w - w) / 2, y: (box.h - h) / 2, w, h };
}

/** Where to draw a picture of `natural` size so it fills `box` and is cropped to it, as CSS's object-fit: cover. */
export function coverCrop(natural: { w: number; h: number }, box: { w: number; h: number }): { sx: number; sy: number; sw: number; sh: number } {
  const scale = Math.max(box.w / (natural.w || 1), box.h / (natural.h || 1));
  const sw = box.w / scale, sh = box.h / scale;
  return { sx: (natural.w - sw) / 2, sy: (natural.h - sh) / 2, sw, sh };
}

/** A group and the groups it sits inside, innermost first. */
export function groupChain(f: Pick<DesignFrame, 'groups'>, id: string | undefined): string[] {
  const out: string[] = [];
  for (let at = id; at && !out.includes(at) && out.length < 50; at = f.groups?.find((g) => g.id === at)?.parent) out.push(at);
  return out;
}

/** A group's layers, with those of the groups inside it, in layer order. */
export function membersOf(f: DesignFrame, id: string): DesignNode[] {
  return f.children.filter((c) => groupChain(f, c.group).includes(id));
}

/**
 * The masks over a layer: for each mask group it is in (innermost first), that group's back-most shown shape, which
 * clips the rest. A mask's own shape is not drawn, so it is not counted for itself.
 */
export function masksOf(f: Pick<DesignFrame, 'groups' | 'children'>, n: DesignNode): DesignNode[] {
  const out: DesignNode[] = [];
  for (const g of groupChain(f, n.group)) {
    if (!f.groups?.find((x) => x.id === g)?.mask) continue;
    const m = maskShape(f, g);
    if (m && m !== n) out.push(m);
  }
  return out;
}

/** A mask group's shape: its back-most shown rectangle, ellipse or path of its own. */
export function maskShape(f: Pick<DesignFrame, 'children'>, gid: string): DesignNode | undefined {
  return f.children.find((c) => c.group === gid && !c.hidden && (c.type === 'rect' || c.type === 'ellipse' || c.type === 'path'));
}

/** Whether a layer is a mask's shape, drawn only as the edge of what it clips. */
export const isMask = (f: Pick<DesignFrame, 'groups' | 'children'>, n: DesignNode): boolean => !!n.group && !!f.groups?.find((g) => g.id === n.group)?.mask && maskShape(f, n.group) === n;

/** Groups with nothing in them gone, and what pointed at them let go. */
export function tidyGroups(f: DesignFrame): void {
  if (!f.groups) return;
  f.groups = f.groups.filter((g) => membersOf(f, g.id).length > 0);
  for (const g of f.groups) {
    if (g.parent && !f.groups.some((x) => x.id === g.parent)) delete g.parent;
    if (g.box && !f.children.some((c) => c.id === g.box && c.group === g.id)) delete g.box;
  }
  if (f.groups.length === 0) delete f.groups;
}

/** One thing an auto layout places: a layer alone, or a group (with the groups inside it) as one. */
interface Item { nodes: DesignNode[]; stretch?: Stretch; group?: DesignGroup }

/**
 * What an auto layout places, in layer order: the frame's (with no group given) or the group's own shown layers one by
 * one, and each group just inside it as one. A group's box is drawn behind the rest, not placed among them.
 */
function itemsIn(f: DesignFrame, gid?: string): Item[] {
  const box = gid ? f.groups?.find((g) => g.id === gid)?.box : undefined;
  const items: Item[] = [];
  const byGroup = new Map<string, Item>();
  for (const c of f.children) {
    if (c.hidden || c.id === box) continue;
    const chain = groupChain(f, c.group);
    const at = gid ? chain.indexOf(gid) : chain.length;
    if (at < 0) continue;
    if (at === 0) { if (!c.absolute) items.push({ nodes: [c], ...(c.stretch ? { stretch: c.stretch } : {}) }); continue; }
    const top = chain[at - 1]!;
    const had = byGroup.get(top);
    if (had) { had.nodes.push(c); continue; }
    const group = f.groups?.find((g) => g.id === top);
    const fresh: Item = { nodes: [c], ...(group?.stretch ? { stretch: group.stretch } : {}), ...(group ? { group } : {}) };
    byGroup.set(top, fresh);
    items.push(fresh);
  }
  return items;
}

const boxAround = (nodes: readonly DesignNode[]) => {
  const x = Math.min(...nodes.map((n) => n.x)), y = Math.min(...nodes.map((n) => n.y));
  return { x, y, w: Math.max(...nodes.map((n) => n.x + n.w)) - x, h: Math.max(...nodes.map((n) => n.y + n.h)) - y };
};

type Box = { x: number; y: number; w: number; h: number };

/** Whether an item can take another size: a layer, or a group with a layout of its own to fill it. */
const sizable = (it: Item) => !it.group || !!it.group.layout;

/** An item given a new size: a layer takes it; a group's layout places its layers in that size again (and its box takes it). */
function sizeItem(f: DesignFrame, it: Item, w: number | undefined, h: number | undefined): void {
  if (!it.group) {
    const n = it.nodes[0]!, lim = n.limits ?? {};
    const keep = (v: number, min?: number, max?: number) => Math.max(1, Math.round(Math.min(max ?? Infinity, Math.max(min ?? 1, v))));
    if (w !== undefined) n.w = keep(w, lim.minW, lim.maxW);
    if (h !== undefined) n.h = keep(h, lim.minH, lim.maxH);
    return;
  }
  layoutGroup(f, it.group, { w, h });
}

/**
 * Places items by an auto layout inside `area` (in the frame's own coordinates): one after another along `dir`, `gap`
 * apart and `pad` in, lined up across by `align`. Items that stretch share the room left along, and take all the room
 * across; on a side that hugs there is no room to share, so they keep their size there. Returns the size the items
 * need with the padding, or null when there are none.
 */
function arrange(f: DesignFrame, items: Item[], l: Layout, area: Box, hug: { w: boolean; h: boolean }): { w: number; h: number } | null {
  if (items.length === 0) return null;
  const row = l.dir === 'row';
  const mainKey = row ? 'w' : 'h', crossKey = row ? 'h' : 'w';
  const hugMain = row ? hug.w : hug.h, hugCross = row ? hug.h : hug.w;
  const fills = (it: Item, key: 'w' | 'h') => sizable(it) && (it.stretch === 'both' || it.stretch === key);
  if (l.wrap && row && !hug.w) return wrapRows(items, l, area);
  // Across first (so a stretched group lays itself out at its new width), then along.
  const crossRoom = hugCross
    ? items.filter((it) => !fills(it, crossKey)).reduce((m, it) => Math.max(m, boxAround(it.nodes)[crossKey]), 0)
    : area[crossKey] - l.pad * 2;
  for (const it of items) if (fills(it, crossKey) && crossRoom > 0) sizeItem(f, it, row ? undefined : crossRoom, row ? crossRoom : undefined);
  const growers = hugMain ? [] : items.filter((it) => fills(it, mainKey));
  if (growers.length) {
    const fixed = items.filter((it) => !growers.includes(it)).reduce((t, it) => t + boxAround(it.nodes)[mainKey], 0);
    const each = Math.max(1, (area[mainKey] - l.pad * 2 - (items.length - 1) * l.gap - fixed) / growers.length);
    for (const it of growers) sizeItem(f, it, row ? each : undefined, row ? undefined : each);
  }
  const boxes = items.map((it) => boxAround(it.nodes));
  const across = boxes.reduce((m, b) => Math.max(m, b[crossKey]), 0);
  const along = boxes.reduce((t, b) => t + b[mainKey], 0) + (items.length - 1) * l.gap;
  const need = { w: Math.round((row ? along : across) + l.pad * 2), h: Math.round((row ? across : along) + l.pad * 2) };
  const room = (hugCross ? across : area[crossKey] - l.pad * 2);
  let at = l.pad;
  items.forEach((it, i) => {
    const b = boxes[i]!;
    const c = l.align === 'start' ? l.pad : l.align === 'center' ? l.pad + (room - b[crossKey]) / 2 : l.pad + room - b[crossKey];
    const dx = Math.round(area.x + (row ? at : c)) - b.x, dy = Math.round(area.y + (row ? c : at)) - b.y;
    if (dx || dy) for (const n of it.nodes) { n.x += dx; n.y += dy; }
    at += b[mainKey] + l.gap;
  });
  return need;
}

/**
 * A row that wraps: items one after another, `gap` apart, onto a new line below when the next would pass the right
 * padding. `align` lines each line up (left, middle or right) and its items in it (top, middle or bottom).
 */
function wrapRows(items: Item[], l: Layout, area: Box): { w: number; h: number } {
  const room = area.w - l.pad * 2;
  const boxes = items.map((it) => boxAround(it.nodes));
  const lines: number[][] = [];
  let width = 0;
  boxes.forEach((b, i) => {
    const line = lines[lines.length - 1];
    if (line && width + l.gap + b.w <= room) { line.push(i); width += l.gap + b.w; }
    else { lines.push([i]); width = b.w; }
  });
  let y = l.pad, widest = 0;
  for (const line of lines) {
    const lineW = line.reduce((t, i) => t + boxes[i]!.w, 0) + (line.length - 1) * l.gap;
    const lineH = Math.max(...line.map((i) => boxes[i]!.h));
    widest = Math.max(widest, lineW);
    let x = l.pad + (l.align === 'center' ? (room - lineW) / 2 : l.align === 'end' ? room - lineW : 0);
    for (const i of line) {
      const b = boxes[i]!;
      const down = l.align === 'center' ? (lineH - b.h) / 2 : l.align === 'end' ? lineH - b.h : 0;
      const dx = Math.round(area.x + x) - b.x, dy = Math.round(area.y + y + down) - b.y;
      if (dx || dy) for (const n of items[i]!.nodes) { n.x += dx; n.y += dy; }
      x += b.w + l.gap;
    }
    y += lineH + l.gap;
  }
  return { w: Math.round(widest + l.pad * 2), h: Math.round(y - l.gap + l.pad) };
}

/**
 * Places a group's layers by its auto layout, groups inside it first. With a box, they sit inside it, `pad` in, and
 * it hugs them (with `hug`) or keeps its size. Without one, they are placed from where they start and hug. A size
 * given by the layout around it wins on that side.
 */
function layoutGroup(f: DesignFrame, g: DesignGroup, given: { w?: number; h?: number } = {}): void {
  for (const inner of f.groups ?? []) if (inner.parent === g.id) layoutGroup(f, inner);
  const l = g.layout;
  if (!l) return;
  const items = itemsIn(f, g.id);
  if (items.length === 0) return;
  const box = g.box ? f.children.find((c) => c.id === g.box) : undefined;
  const around = boxAround(items.flatMap((it) => it.nodes));
  const area: Box = box ? { x: box.x, y: box.y, w: given.w ?? box.w, h: given.h ?? box.h } : { x: around.x - l.pad, y: around.y - l.pad, w: given.w ?? around.w + l.pad * 2, h: given.h ?? around.h + l.pad * 2 };
  // A row that wraps keeps its width (that is what it wraps in) and can only hug its height.
  const hug = { w: given.w === undefined && (!box || l.hug === true) && !(l.wrap && box), h: given.h === undefined && (!box || l.hug === true) };
  const need = arrange(f, items, l, area, hug);
  if (!box || !need) return;
  box.w = Math.max(1, Math.round(hug.w ? need.w : area.w));
  box.h = Math.max(1, Math.round(hug.h ? need.h : area.h));
}

/**
 * Places a frame's layers by its auto layout (Figma's), after each group with a layout of its own has placed its
 * layers: one after another along `dir`, `gap` apart and `pad` in from its edges, lined up across by `align`; a group
 * moves as one. With `hug` the frame takes the size around them. A frame without a layout is left as it is.
 */
export function layoutFrame(f: DesignFrame): void {
  for (const g of f.groups ?? []) if (!g.parent) layoutGroup(f, g);
  const l = f.layout;
  if (!l) return;
  const hug = l.hug === true, wraps = !!l.wrap && l.dir === 'row';
  const need = arrange(f, itemsIn(f), l, { x: 0, y: 0, w: f.w, h: f.h }, { w: hug && !wraps, h: hug });
  if (need && hug) { if (!wraps) f.w = Math.max(1, need.w); f.h = Math.max(1, need.h); }
}

/**
 * After a drag: the layers of each auto layout that holds what was dragged (the frame's, or a group's) put in the order
 * of where they now are along it, so the one dragged lands between the two it was dropped between. A group keeps its
 * layers together, and layers that are not placed keep their places in the order.
 */
export function orderByPlace(f: DesignFrame, dragged?: readonly string[]): void {
  const holders: (string | undefined)[] = [...(f.layout ? [undefined] : []), ...(f.groups ?? []).filter((g) => g.layout).map((g) => g.id)];
  for (const gid of holders) {
    const l = gid ? f.groups!.find((g) => g.id === gid)!.layout! : f.layout!;
    const items = itemsIn(f, gid);
    if (dragged && !items.some((it) => it.nodes.every((n) => dragged.includes(n.id)))) continue;
    const centre = (nodes: readonly DesignNode[]) => { const b = boxAround(nodes); return l.dir === 'row' ? b.x + b.w / 2 : b.y + b.h / 2; };
    const sorted = items.map((it, i) => ({ nodes: it.nodes, at: centre(it.nodes), i })).sort((a, b) => a.at - b.at || a.i - b.i).flatMap((it) => it.nodes);
    const slots = new Set(items.flatMap((it) => it.nodes));
    let k = 0;
    f.children = f.children.map((c) => (slots.has(c) ? sorted[k++]! : c));
  }
}

/**
 * Auto layout on picked layers that are one group, or on new group around them (Figma's Shift+A on a selection): a box
 * is drawn behind them, `pad` around, and hugs them. Returns the group's id.
 */
export function stackLayers(doc: DesignDoc, ids: readonly string[], layout: Layout = { dir: 'column', gap: 16, pad: 16, align: 'start', hug: true }): string | null {
  const frame = doc.frames.find((f) => f.children.some((c) => ids.includes(c.id)));
  if (!frame) return null;
  const picked = frame.children.filter((c) => ids.includes(c.id));
  const whole = (frame.groups ?? []).find((g) => { const m = membersOf(frame, g.id); return m.length === picked.length && m.every((c) => ids.includes(c.id)); });
  const gid = whole && !whole.op ? whole.id : groupLayers(doc, ids);
  const g = gid ? frame.groups?.find((x) => x.id === gid) : undefined;
  if (!g) return null;
  g.layout = layout;
  if (!g.box) {
    const members = membersOf(frame, g.id);
    const b = boxAround(members.filter((c) => !c.hidden).length ? members.filter((c) => !c.hidden) : members);
    const id = freshId(doc, 'n');
    const back: DesignNode = { id, type: 'rect', name: 'Background', x: b.x - layout.pad, y: b.y - layout.pad, w: b.w + layout.pad * 2, h: b.h + layout.pad * 2, fill: '#ffffff', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0, group: g.id };
    frame.children.splice(frame.children.indexOf(members[0]!), 0, back);
    g.box = id;
  }
  layoutFrame(frame);
  return g.id;
}

/** The auto layout that places a layer or a group (and so can stretch it): its group's or its frame's, if they have one. */
export function placedBy(f: DesignFrame, item: { node?: DesignNode; group?: string }): Layout | null {
  if (item.node && f.groups?.some((x) => x.box === item.node!.id)) return null;
  const holder = item.node ? item.node.group : f.groups?.find((x) => x.id === item.group)?.parent;
  return holder ? f.groups?.find((x) => x.id === holder)?.layout ?? null : f.layout ?? null;
}

/**
 * Puts layers of one frame in a new group, together in the layer order where the front-most of them was. A group whose
 * layers are all picked goes inside the new one whole; the new group sits inside the group that holds all of them.
 * Returns its id.
 */
export function groupLayers(doc: DesignDoc, ids: readonly string[]): string | null {
  const frame = doc.frames.find((f) => f.children.some((c) => ids.includes(c.id)));
  if (!frame) return null;
  const members = frame.children.filter((c) => ids.includes(c.id));
  if (members.length === 0) return null;
  const all = new Set(members.map((m) => m.id));
  const full = (g: string) => membersOf(frame, g).every((c) => all.has(c.id));
  const id = freshId(doc, 'g');
  const parent = groupChain(frame, members[0]!.group).find((g) => !full(g) && members.every((m) => groupChain(frame, m.group).includes(g)));
  const whole = new Set<string>();
  const loose: DesignNode[] = [];
  for (const m of members) {
    let top: string | undefined;
    for (const g of groupChain(frame, m.group)) { if (g === parent || !full(g)) break; top = g; }
    if (top) whole.add(top); else loose.push(m);
  }
  const at = frame.children.indexOf(members[members.length - 1]!);
  const before = frame.children.slice(0, at + 1).filter((c) => !all.has(c.id));
  const after = frame.children.slice(at + 1);
  for (const m of loose) m.group = id;
  frame.children = [...before, ...members, ...after];
  for (const g of frame.groups ?? []) if (whole.has(g.id)) g.parent = id;
  let n = (frame.groups ?? []).length + 1;
  while (frame.groups?.some((g) => g.name === `Group ${n}`)) n++;
  frame.groups = [...(frame.groups ?? []), { id, name: `Group ${n}`, ...(parent ? { parent } : {}) }];
  // A group whose layers all moved to the new one is gone.
  tidyGroups(frame);
  return id;
}

/** A group undone: its layers and the groups in it go to the group it was in, or to none. Returns its layers' ids. */
export function ungroup(doc: DesignDoc, groupId: string): string[] {
  const out: string[] = [];
  for (const f of doc.frames) {
    const g = f.groups?.find((x) => x.id === groupId);
    if (!g) continue;
    out.push(...membersOf(f, groupId).map((c) => c.id));
    for (const c of f.children) if (c.group === groupId) { if (g.parent) c.group = g.parent; else delete c.group; }
    for (const x of f.groups!) if (x.parent === groupId) { if (g.parent) x.parent = g.parent; else delete x.parent; }
    f.groups = f.groups!.filter((x) => x.id !== groupId);
    tidyGroups(f);
  }
  return out;
}

/** The layers picked together with `id`: those of the outermost group it is in, or just it. */
export function withGroup(doc: DesignDoc, id: string): string[] {
  for (const f of doc.frames) {
    const n = f.children.find((c) => c.id === id);
    if (n) return n.group ? membersOf(f, groupChain(f, n.group).at(-1)!).map((c) => c.id) : [id];
  }
  return [id];
}

/** A gradient as CSS. */
export const gradientCss = (g: Gradient, styles: readonly DesignStyle[]): string => gradientWith(g, (c) => resolveColor(c, styles));
/** The same, its colors written by `color`. */
export function gradientWith(g: Gradient, color: (c: string) => string): string {
  const pct = (v: number) => `${Math.round(v * 10_000) / 100}%`;
  const colors = [color(g.from), ...(g.mid ?? []).map((m) => `${color(m.color)} ${pct(m.at)}`), color(g.to)].join(', ');
  return g.radial ? `radial-gradient(circle farthest-corner at ${pct(g.cx ?? 0.5)} ${pct(g.cy ?? 0.5)}, ${colors})` : `linear-gradient(${g.angle}deg, ${colors})`;
}
/** Every color along a gradient, its ends included. */
export const gradientStops = (g: Gradient): GradientStop[] => [{ color: g.from, at: 0 }, ...(g.mid ?? []), { color: g.to, at: 1 }];
/** A gradient with each of its colors changed by `to`. */
export const recolored = (g: Gradient, to: (c: string) => string): Gradient => ({ ...g, from: to(g.from), to: to(g.to), ...(g.mid ? { mid: g.mid.map((m) => ({ ...m, color: to(m.color) })) } : {}) });
/** A radial gradient's middle and how far it reaches, in a box w by h. */
export function gradientCircle(g: Gradient, w: number, h: number): { x: number; y: number; r: number } {
  const x = (g.cx ?? 0.5) * w, y = (g.cy ?? 0.5) * h;
  return { x, y, r: Math.max(0.01, Math.hypot(Math.max(Math.abs(x), Math.abs(w - x)), Math.max(Math.abs(y), Math.abs(h - y)))) };
}

/**
 * Where a gradient at CSS's `angle` starts and ends across a box w by h, as a canvas draws one: through the middle,
 * long enough that its ends just reach the far corners.
 */
export function gradientLine(angle: number, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } {
  const a = (angle * Math.PI) / 180;
  const dx = Math.sin(a), dy = -Math.cos(a);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  return { x0: w / 2 - dx * half, y0: h / 2 - dy * half, x1: w / 2 + dx * half, y1: h / 2 + dy * half };
}

/** The design's pages: its own, or the one page every design has. */
export function pagesOf(doc: Pick<DesignDoc, 'pages'>): DesignPage[] {
  return doc.pages?.length ? doc.pages : [{ id: 'p1', name: 'Page 1' }];
}

/** The page a frame is on. */
export function pageOf(doc: Pick<DesignDoc, 'pages'>, f: Pick<DesignFrame, 'page'>): string {
  const pages = pagesOf(doc);
  return f.page && pages.some((p) => p.id === f.page) ? f.page : pages[0]!.id;
}

/** Frames on a page they do not name, or on the first, say no page. */
export function tidyPages(doc: DesignDoc): void {
  const first = pagesOf(doc)[0]!.id;
  for (const f of doc.frames) if (f.page && (f.page === first || !doc.pages?.some((p) => p.id === f.page))) delete f.page;
}

/** A new page at the end, named for its place. Returns its id. */
export function addPage(doc: DesignDoc): string {
  const pages = pagesOf(doc).slice();
  let n = pages.length + 1;
  while (pages.some((p) => p.id === `p${n}`)) n++;
  const id = `p${n}`;
  let k = pages.length + 1;
  while (pages.some((p) => p.name === `Page ${k}`)) k++;
  doc.pages = [...pages, { id, name: `Page ${k}` }];
  return id;
}

/** Deletes a page and the frames on it; the last page stays. */
export function deletePage(doc: DesignDoc, id: string): boolean {
  const pages = pagesOf(doc);
  if (pages.length < 2 || !pages.some((p) => p.id === id)) return false;
  // Frames with no page are on the first; when it goes, they go with it, and the next page's frames become the first's.
  doc.frames = doc.frames.filter((f) => pageOf(doc, f) !== id);
  doc.pages = pages.filter((p) => p.id !== id);
  tidyPages(doc);
  return true;
}

/** Moves a frame to another page. */
export function moveToPage(doc: DesignDoc, frameId: string, page: string): void {
  const f = doc.frames.find((x) => x.id === frameId);
  if (!f || !pagesOf(doc).some((p) => p.id === page)) return;
  f.page = page;
  tidyPages(doc);
}

/**
 * A layer's place in a frame resized from `was` to `now`, as its constraints say: kept from the left or right edge,
 * from both (stretched), in the middle, or scaled with the frame.
 */
export function pinned(n: Pick<DesignNode, 'x' | 'y' | 'w' | 'h' | 'pin'>, was: { w: number; h: number }, now: { w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const axis = (at: number, size: number, from: number, to: number, how: string | undefined): [number, number] => {
    if (how === 'right' || how === 'bottom') return [at + to - from, size];
    if (how === 'both') return [at, Math.max(1, size + to - from)];
    if (how === 'center') return [at + (to - from) / 2, size];
    if (how === 'scale') return [(at * to) / (from || 1), Math.max(1, (size * to) / (from || 1))];
    return [at, size];
  };
  const [x, w] = axis(n.x, n.w, was.w, now.w, n.pin?.x);
  const [y, h] = axis(n.y, n.h, was.h, now.h, n.pin?.y);
  const r = (v: number) => Math.round(v * 100) / 100;
  return { x: r(x), y: r(y), w: r(w), h: r(h) };
}

/** The other versions in a component's variant set, itself included, in the design's order. */
export function variantsOf(doc: DesignDoc, main: DesignFrame): DesignFrame[] {
  return main.variant ? doc.frames.filter((f) => f.component && f.variant?.set === main.variant!.set) : [main];
}

/** Each property of a variant set, with the values its versions give it. */
export function variantProps(set: readonly DesignFrame[]): { name: string; values: string[] }[] {
  const out = new Map<string, Set<string>>();
  for (const f of set) for (const [k, v] of Object.entries(f.variant?.props ?? {})) (out.get(k) ?? out.set(k, new Set()).get(k)!).add(v);
  return [...out].map(([name, values]) => ({ name, values: [...values] }));
}

/** The version of a set that has `prop` set to `value` and is otherwise most like `from`. */
export function pickVariant(set: readonly DesignFrame[], from: DesignFrame, prop: string, value: string): DesignFrame | null {
  const want = { ...(from.variant?.props ?? {}), [prop]: value };
  const fits = set.filter((f) => f.variant?.props[prop] === value);
  const score = (f: DesignFrame) => Object.entries(want).filter(([k, v]) => f.variant?.props[k] === v).length;
  return fits.sort((a, b) => score(b) - score(a))[0] ?? null;
}

/**
 * A new version of a component, to the right of its set: a copy of it with new ids, its own value for the set's first
 * property. The first time, the component becomes a set named after it. Returns the new frame's id.
 */
export function addVariant(doc: DesignDoc, frameId: string): string | null {
  const main = doc.frames.find((f) => f.id === frameId && f.component);
  if (!main) return null;
  if (!main.variant) main.variant = { set: main.name, props: { Variant: 'Default' } };
  const set = variantsOf(doc, main);
  const prop = Object.keys(main.variant.props)[0] ?? 'Variant';
  const taken = new Set(set.map((f) => f.variant?.props[prop]));
  let k = set.length + 1;
  while (taken.has(`Variant ${k}`)) k++;
  const copy = structuredClone(main);
  copy.id = freshId(doc, 'f');
  doc.frames.push(copy);
  const ids = new Map<string, string>();
  for (const c of copy.children) { const id = freshId(doc, 'n'); ids.set(c.id, id); c.id = id; }
  for (const g of copy.groups ?? []) { const id = freshId(doc, 'g'); for (const c of copy.children) if (c.group === g.id) c.group = id; g.id = id; }
  copy.variant = { set: main.variant.set, props: { ...main.variant.props, [prop]: `Variant ${k}` } };
  copy.name = `${main.variant.set} / Variant ${k}`;
  const right = Math.max(...set.map((f) => f.x + f.w));
  copy.x = right + 40;
  copy.y = main.y;
  return copy.id;
}

/** A copy switched to another version of its set: its changes kept on the layers of the same name. */
export function swapVariant(copy: DesignNode, from: DesignFrame, to: DesignFrame): void {
  const byName = new Map(to.children.map((c) => [c.name, c.id]));
  const overrides: Record<string, Override> = {};
  for (const [id, o] of Object.entries(copy.overrides ?? {})) {
    const name = from.children.find((c) => c.id === id)?.name;
    const next = name !== undefined ? byName.get(name) : undefined;
    if (next) overrides[next] = o;
  }
  copy.of = to.id;
  copy.overrides = overrides;
}
