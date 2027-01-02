import { cardInk, shotLength, titleBox, type Shot } from './cut-format';

/**
 * A shot's title as it is drawn over the picture: in the viewer and in the exported film alike, on a canvas. Each style
 * is a way of setting the words (and the smaller line under them), each way in a movement at its start; a title that
 * moves in also fades out over the shot's last moment.
 */
export type TitleStyle = 'cinema' | 'story' | 'name' | 'poster' | 'outline' | 'glow';
export type TitleIn = 'fade' | 'rise' | 'spread' | 'focus' | 'type';
export const TITLE_STYLES: readonly { id: TitleStyle | ''; name: string }[] = [
  { id: '', name: 'Plain' }, { id: 'cinema', name: 'Cinema' }, { id: 'story', name: 'Story' }, { id: 'name', name: 'Name' }, { id: 'poster', name: 'Poster' }, { id: 'outline', name: 'Outline' }, { id: 'glow', name: 'Glow' },
];
export const TITLE_INS: readonly { id: TitleIn | ''; name: string }[] = [
  { id: '', name: 'At once' }, { id: 'fade', name: 'Fade' }, { id: 'rise', name: 'Rise' }, { id: 'spread', name: 'Draw together' }, { id: 'focus', name: 'Come into focus' }, { id: 'type', name: 'Type out' },
];
/** How long a title takes to come in and go, in seconds: never more than a third of a short shot each. */
export const IN_SECONDS = 1.1;
export const OUT_SECONDS = 0.5;

const SYSTEM = '-apple-system, "SF Pro Display", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';
const INTER = `"Inter Variable", Inter, ${SYSTEM}`;
const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif';
interface Setting {
  font: (px: number) => string; under: (px: number) => string;
  /** The words' size against the plain title's, and the line under them against the words. */
  size: number; small: number;
  /** Space between letters, in ems. */
  space: number; underSpace: number;
  caps?: boolean; underCaps?: boolean; left?: boolean;
}
const SET: Record<TitleStyle | '', Setting> = {
  '': { font: (p) => `700 ${p}px ${SYSTEM}`, under: (p) => `500 ${p}px ${SYSTEM}`, size: 1, small: 0.5, space: 0, underSpace: 0 },
  cinema: { font: (p) => `500 ${p}px ${INTER}`, under: (p) => `400 ${p}px ${INTER}`, size: 0.78, small: 0.4, space: 0.36, underSpace: 0.3, caps: true, underCaps: true },
  story: { font: (p) => `italic 400 ${p}px ${SERIF}`, under: (p) => `500 ${p}px ${INTER}`, size: 1.25, small: 0.26, space: -0.01, underSpace: 0.28, underCaps: true },
  name: { font: (p) => `650 ${p}px ${INTER}`, under: (p) => `400 ${p}px ${INTER}`, size: 0.72, small: 0.62, space: -0.01, underSpace: 0, left: true },
  poster: { font: (p) => `800 ${p}px ${INTER}`, under: (p) => `600 ${p}px ${INTER}`, size: 1.15, small: 0.34, space: -0.03, underSpace: 0.04, caps: true },
  outline: { font: (p) => `800 ${p}px ${INTER}`, under: (p) => `500 ${p}px ${INTER}`, size: 2, small: 0.2, space: -0.02, underSpace: 0.3, caps: true, underCaps: true },
  glow: { font: (p) => `600 ${p}px ${INTER}`, under: (p) => `500 ${p}px ${INTER}`, size: 1.2, small: 0.36, space: 0.02, underSpace: 0.16 },
};
/** The color a style uses beside white, unless the shot has its own. */
export const TITLE_COLOURS: Record<TitleStyle, string> = { cinema: '#ffffff', story: '#ffffff', name: '#ffb000', poster: '#ffffff', outline: '#ffffff', glow: '#ff5fa2' };
/** The styles that show a color of their own: Name's line, Poster's box and Glow's light. */
export const TINTED: readonly TitleStyle[] = ['name', 'poster', 'glow'];

const out3 = (p: number) => 1 - (1 - Math.min(1, Math.max(0, p))) ** 3;
/** How far a title has come in (0 to 1) and how much of it shows as it goes (1 to 0), `dt` seconds into its shot. */
export function titleTime(shot: Shot, dt: number): { come: number; stay: number } {
  if (!shot.titleIn) return { come: 1, stay: 1 };
  const len = shotLength(shot), a = Math.min(IN_SECONDS, len / 3), b = Math.min(OUT_SECONDS, len / 3);
  return { come: Math.min(1, Math.max(0, dt / a)), stay: Math.min(1, Math.max(0, (len - dt) / b)) };
}

/** What a title stands on: how light the picture is there (0 to 1), and whether something in it would hide some of the words. */
export interface Ground { light: number; mixed: boolean }
export const PLAIN_GROUND: Ground = { light: 0, mixed: false };
/** How light a picture is under a title before its words are dark. */
const LIGHT = 0.58;
/**
 * What is under a title, from how light each bit of it is (0 to 1), in rows of `across`. It is looked at a letter at a
 * time (`letter` bits wide), as one dark button hides one word however plain the rest is: one letter with much of the
 * words' own shade under it is enough, and so are small words or texture under a quarter of them. White words have a
 * shadow, so they bear more than dark ones do.
 */
export function groundFrom(bits: ArrayLike<number>, across: number, letter: number): Ground {
  const down = Math.floor(bits.length / across), count = Math.max(1, Math.round(across / Math.max(1, letter)));
  let sum = 0;
  for (let i = 0; i < bits.length; i++) sum += bits[i]!;
  const light = sum / Math.max(1, bits.length), dark = light > LIGHT, much = dark ? 0.15 : 0.35, busy = dark ? 0.095 : 0.2;
  let hidden = false, textured = 0;
  for (let n = 0; n < count; n++) {
    const from = Math.floor((n * across) / count), to = Math.floor(((n + 1) * across) / count), all = Math.max(1, (to - from) * down);
    let near = 0, total = 0, squares = 0;
    for (let y = 0; y < down; y++) for (let x = from; x < to; x++) {
      const v = bits[y * across + x]!;
      total += v; squares += v * v;
      if (dark ? v < 0.5 : v > 0.7) near++;
    }
    if (near / all >= much) hidden = true;
    if (Math.sqrt(Math.max(0, squares / all - (total / all) ** 2)) > busy) textured++;
  }
  return { light, mixed: hidden || textured / count >= 0.25 };
}
/** What `g`'s frame has where the shot's title goes: about as wide as its words, and as tall as their letters. */
export function lightUnder(g: CanvasRenderingContext2D, shot: Shot, w: number, h: number): Ground {
  const box = titleBox(shot), set = SET[shot.titleStyle ?? ''], asked = Math.min(h * box.size, w * box.size * 0.8) * set.size, each = 0.56 + Math.max(0, set.space) + (set.caps ? 0.1 : 0);
  const long = Math.min(w * 0.88, Math.max(asked * 2, shot.title.length * each * asked, shot.titleUnder ? shot.titleUnder.length * (0.56 + set.underSpace) * asked * set.small : 0));
  const px = Math.min(asked, (w * 0.88) / Math.max(1, shot.title.length * each)), top = Math.max(0, Math.round(h * box.y - px * 0.85 - (shot.titleUnder ? px * 0.5 : 0))), left = Math.round(set.left ? w * 0.065 : (w - long) / 2);
  const across = Math.max(1, Math.min(w - left, Math.round(long))), { data } = g.getImageData(left, top, across, Math.max(1, Math.min(h - top, Math.round(px * (shot.titleUnder ? 1.9 : 1.15)))));
  return groundFrom(Array.from({ length: data.length / 4 }, (_, i) => (0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!) / 255), across, px * 0.8);
}

interface Line { text: string; font: string; px: number; space: number; y: number; from: number; to: number }

/** Draws the shot's title `dt` seconds in, over a frame of `w` × `h`; `alpha` is what its fades leave of it, `ground` what the picture has under it (`titleGround`). */
export function drawTitle(g: CanvasRenderingContext2D, shot: Shot, dt: number, w: number, h: number, alpha = 1, ground = PLAIN_GROUND): void {
  if (!shot.title && !shot.titleUnder) return;
  const style = shot.titleStyle ?? '', set = SET[style], box = titleBox(shot), { come, stay } = titleTime(shot, dt);
  if (alpha * stay <= 0) return;
  const onLight = !shot.card && ground.light > LIGHT, ink = shot.card ? cardInk(shot.card) : onLight ? '#111111' : '#ffffff', tint = shot.titleColor ?? (style ? TITLE_COLOURS[style] : '#ffffff');
  const words = set.caps ? shot.title.toUpperCase() : shot.title, below = shot.titleUnder ? (set.underCaps ? shot.titleUnder.toUpperCase() : shot.titleUnder) : '';
  g.save();
  g.textBaseline = 'alphabetic';
  g.globalAlpha *= alpha * stay;
  const spaced = (em: number, px: number) => { (g as { letterSpacing?: string }).letterSpacing = `${em * px}px`; };
  const wide = (text: string, font: string, px: number, em: number) => { g.font = font; spaced(em, px); const v = g.measureText(text).width - em * px; spaced(0, px); return v; };
  // As large as asked, or as fits across the picture.
  const most = w * (set.left ? 0.86 : 0.88), asked = Math.round(Math.max(14, Math.min(h * box.size, w * box.size * 0.8) * set.size));
  const px = words ? Math.min(asked, (asked * most) / Math.max(1, wide(words, set.font(asked), asked, set.space))) : asked;
  let small = Math.max(11, asked * set.small);
  if (below) small = Math.min(small, (small * most) / Math.max(1, wide(below, set.under(small), small, set.underSpace)));
  const gap = small * (style === 'poster' ? 1.9 : 1.55);
  // With a second line the pair keeps its place: the words go up by part of what was added.
  const y = h * box.y - (below ? gap * (shot.titleAt === 'top' ? 0 : shot.titleAt === 'middle' ? 0.5 : 0.75) : 0);
  const lines: Line[] = [];
  if (words) lines.push({ text: words, font: set.font(px), px, space: set.space, y, from: 0, to: below ? 0.8 : 1 });
  if (below) lines.push({ text: below, font: set.under(small), px: small, space: set.underSpace, y: words ? y + gap : y, from: words ? 0.35 : 0, to: 1 });
  const left = w * 0.065;

  if (style === 'name') {
    // A line of color beside the name, drawn from the bottom up as it comes in.
    const top = y - px * 0.86, end = lines[lines.length - 1]!.y + (below ? small : px) * 0.22, k = out3(come * 1.8);
    const shade = g.createLinearGradient(0, 0, w * 0.6, 0);
    const under = onLight ? '255, 255, 255' : '0, 0, 0';
    shade.addColorStop(0, `rgba(${under}, ${ground.mixed ? 0.8 : 0.42})`);
    shade.addColorStop(1, `rgba(${under}, 0)`);
    if (!shot.card) { g.save(); g.globalAlpha *= k; g.fillStyle = shade; g.fillRect(0, top - px * 0.7, w * 0.6, end - top + px * 1.4); g.restore(); }
    g.fillStyle = tint;
    g.fillRect(left, end - (end - top) * k, Math.max(2, h * 0.005), (end - top) * k);
  }
  // Over a picture that would hide some of the words, a soft plate holds them apart from it.
  if (!shot.card && ground.mixed && style !== 'name' && style !== 'poster' && lines.length) {
    const first = lines[0]!, last = lines[lines.length - 1]!, half = Math.max(...lines.map((l) => wide(l.text, l.font, l.px, l.space))) / 2 + first.px * 0.45;
    const top = first.y - first.px * 1.15, end = last.y + last.px * 0.5;
    g.save();
    g.globalAlpha *= out3(come * 2);
    g.fillStyle = g.shadowColor = onLight ? 'rgba(255, 255, 255, 0.82)' : 'rgba(0, 0, 0, 0.5)';
    g.shadowBlur = first.px * 0.3;
    g.beginPath();
    g.roundRect(w / 2 - half, top, half * 2, end - top, first.px * 0.3);
    g.fill();
    g.restore();
  }
  for (const [n, line] of lines.entries()) {
    const p = Math.min(1, Math.max(0, (come - line.from) / (line.to - line.from))), e = out3(p);
    if (p <= 0) continue;
    g.save();
    let space = line.space;
    if (shot.titleIn === 'spread') { space += (1 - e) * 0.55; g.globalAlpha *= p; }
    if (shot.titleIn === 'fade') g.globalAlpha *= p * p * (3 - 2 * p);
    if (shot.titleIn === 'focus') { g.globalAlpha *= p; if (p < 1) g.filter = `blur(${((1 - e) * line.px * 0.35).toFixed(2)}px)`; }
    const full = wide(line.text, line.font, line.px, space), x = set.left ? left + h * 0.022 : (w - full) / 2;
    g.font = line.font;
    spaced(space, line.px);
    g.textAlign = 'left';
    const boxed = style === 'poster' && n === 0;
    if (boxed) {
      const padX = line.px * 0.26, over = line.px * 0.98, under = line.px * 0.26, k = shot.titleIn === 'rise' || shot.titleIn === 'type' ? out3(p * 1.6) : 1;
      g.fillStyle = tint;
      g.fillRect(x - padX, line.y - over, (full + padX * 2) * k, over + under);
    }
    g.fillStyle = boxed ? cardInk(tint) : ink;
    if (n > 0 && !boxed) g.globalAlpha *= 0.86;
    if (style === 'glow') { g.shadowColor = tint; g.shadowBlur = line.px * 0.55; }
    else if (!shot.card && !boxed && style !== 'outline') { g.shadowColor = onLight ? 'rgba(255, 255, 255, 0.7)' : 'rgba(0, 0, 0, 0.6)'; g.shadowBlur = line.px * 0.4; g.shadowOffsetY = onLight ? 0 : line.px * 0.06; }
    const put = (text: string, tx: number, ty: number) => {
      if (style === 'outline' && n === 0) {
        g.strokeStyle = ink;
        g.lineWidth = Math.max(1, line.px * 0.018);
        g.lineJoin = 'round';
        g.strokeText(text, tx, ty);
        return;
      }
      // A light is brighter than one shadow draws it: laid down three times.
      for (let k = style === 'glow' ? 3 : 1; k > 0; k--) g.fillText(text, tx, ty);
    };
    if (shot.titleIn === 'rise') {
      // Word after word, each up from behind its own line.
      const parts = line.text.split(/(?<=\s)/), step = 0.5 / Math.max(1, parts.length);
      let at = '';
      for (const [i, part] of parts.entries()) {
        const q = out3((p - i * step) / (1 - (parts.length - 1) * step)), tx = x + (at ? g.measureText(at).width : 0);
        at += part;
        if (q <= 0) continue;
        g.save();
        g.beginPath();
        g.rect(tx - line.px, line.y - line.px * 1.3, g.measureText(part).width + line.px * 2, line.px * 1.62);
        g.clip();
        g.globalAlpha *= Math.min(1, q * 1.6);
        put(part, tx, line.y + (1 - q) * line.px * 1.15);
        g.restore();
      }
    } else if (shot.titleIn === 'type') {
      const chars = [...line.text], shown = Math.ceil(p * chars.length);
      put(chars.slice(0, shown).join(''), x, line.y);
    } else put(line.text, x, line.y);
    g.restore();
  }
  g.restore();
}

/** The colors a title style can take in place of its own. */
export const TITLE_TINTS: readonly { value: string; name: string }[] = [
  { value: '#ffffff', name: 'White' }, { value: '#ffb000', name: 'Amber' }, { value: '#ff5a36', name: 'Orange red' }, { value: '#ff5fa2', name: 'Pink' },
  { value: '#8b7bff', name: 'Violet' }, { value: '#2ec4ff', name: 'Blue' }, { value: '#2fd6a0', name: 'Mint' }, { value: '#111111', name: 'Black' },
];

/** The bundled letters read in the weights the film's titles use: a canvas does not wait for them by itself. */
export async function titleFonts(shots: readonly Shot[]): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts || !shots.some((s) => s.titleStyle)) return;
  await Promise.all([400, 500, 600, 650, 800].map((w) => document.fonts.load(`${w} 40px "Inter Variable"`).catch(() => [])));
}
