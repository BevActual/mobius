/**
 * Ways into Motion (docs/design/motion.md, part 3): a slide made into an animation, its words and shapes as layers
 * that come in one after another, and what Mobius is asked when someone describes a move in words.
 */
import { PALETTE_LOOKS, inkOn } from '../../slides/slides-theme';
import type { DeckTheme, Slide } from '../../slides/slides-format';
import { applyPreset, freshId, toFrame, type Composition, type Layer, type Stage } from './motion-format';

const r = Math.round;
/** The first colour of a slide background (a gradient's first stop). */
const firstColour = (bg: string, fallback: string) => /#[0-9a-f]{6}/i.exec(bg)?.[0]?.toLowerCase() ?? fallback;

/** Words broken into lines of about `width` letters, at most `most` lines. */
export function wrap(words: string, width: number, most = 4): string {
  const lines: string[] = [];
  let line = '';
  for (const word of words.split(/\s+/).filter(Boolean)) {
    if (line && (line + ' ' + word).length > width) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  if (lines.length > most) { lines.length = most; lines[most - 1] = `${lines[most - 1]}…`; }
  return lines.join('\n');
}

/**
 * A slide as layers on `stage`: its kicker, title, bullets and text, and its text boxes and shapes, each coming in
 * a little after the one before (the title slides up, the rest fade or pop). Charts, tables, clips, lines and the
 * slide's picture don't come over; `left` counts them.
 */
export function fromSlide(slide: Slide, theme: DeckTheme | undefined, stage: Stage, base: Composition): { layers: Layer[]; background: string; left: number } {
  const look = PALETTE_LOOKS[theme?.palette ?? 'classic'][slide.style];
  const ink = firstColour(look.ink, '#1d1a2e');
  const background = slide.style === 'accent' && theme?.accent ? theme.accent : firstColour(look.bg, '#ffffff');
  const accent = theme?.accent ?? '#5856d6';
  const comp: Composition = { ...base, layers: [...base.layers] };
  const layers: Layer[] = [];
  const { w, h } = stage;
  const body = r(h * 0.04);
  const add = (kind: Layer['kind'], name: string, at: { x: number; y: number; w: number; h: number }, more: Partial<Layer> = {}, fill = ink): Layer => {
    const layer: Layer = { id: freshId(comp), kind, name, in: 0, out: stage.duration, props: { x: r(at.x), y: r(at.y), w: Math.max(1, r(at.w)), h: Math.max(1, r(at.h)), scale: 1, rotation: 0, opacity: 1, fill }, ...more };
    comp.layers.push(layer);
    layers.push(layer);
    return layer;
  };
  const font = (which: 'heading' | 'body'): Layer['font'] => { const f = theme?.[which] ?? 'sans'; return f === 'sans' ? undefined : f; };
  let at = 0.2;
  const next = (gap = 0.25) => { const t = toFrame(stage, Math.min(stage.duration - 0.5, at)); at += gap; return t; };

  // The shapes behind, then the words over them.
  let left = (slide.picture ? 1 : 0);
  for (const box of slide.boxes) {
    const place = { x: ((box.x + box.w / 2) / 100) * w, y: ((box.y + box.h / 2) / 100) * h, w: (box.w / 100) * w, h: (box.h / 100) * h };
    if (box.kind === 'rect' || box.kind === 'ellipse') {
      const l = add(box.kind, box.kind === 'rect' ? 'Shape' : 'Circle', place, {}, box.fill ?? accent);
      applyPreset(stage, l, 'pop', next(0.15));
      if (box.text) { const t = add('text', box.text.slice(0, 40), place, { text: wrap(box.text, 24), size: r(body * (box.size ?? 1)), font: font('body') }, box.color ?? firstColour(inkOn(box.fill ?? accent), '#ffffff')); applyPreset(stage, t, 'fade-in', toFrame(stage, at - 0.05)); }
    } else if (box.kind === 'text' && box.text) {
      const t = add('text', box.text.slice(0, 40), place, { text: wrap(box.text, Math.max(8, r((place.w / (body * (box.size ?? 1))) * 1.7))), size: r(body * (box.size ?? 1)), font: font('body') }, box.color ?? ink);
      applyPreset(stage, t, 'fade-in', next(0.15));
    } else left++;
  }

  const words = [slide.bullets.join('\n'), slide.text].filter(Boolean).join('\n');
  const hasBody = !!words;
  const titleY = hasBody ? 0.36 : 0.5;
  if (slide.kicker) {
    const k = add('text', 'Kicker', { x: w / 2, y: h * (titleY - 0.11), w: 1, h: 1 }, { text: wrap(slide.kicker, 60, 1), size: r(h * 0.04), font: font('heading') }, ink);
    applyPreset(stage, k, 'fade-in', next(0.2));
  }
  if (slide.title) {
    const lines = wrap(slide.title, 28, 3);
    const t = add('text', 'Title', { x: w / 2, y: h * titleY, w: 1, h: 1 }, { text: lines, size: r(h * 0.075), bold: true, font: font('heading') }, ink);
    applyPreset(stage, t, 'slide-up', next(0.45));
  }
  if (hasBody) {
    const lines = words.split('\n').slice(0, 7);
    lines.forEach((line, i) => {
      const l = add('text', line.slice(0, 40) || 'Line', { x: w / 2, y: h * 0.56 + i * body * 1.5, w: 1, h: 1 }, { text: wrap(line, 56, 1), size: body, font: font('body') }, ink);
      applyPreset(stage, l, 'fade-in', next(0.15));
    });
  }
  return { layers, background, left };
}

/** What Mobius is asked to animate, in the person's words, with where the playhead is and what is chosen. */
export function animatePrompt(words: string, comp: Composition, chosen: Layer | null, time: number): string {
  const names = comp.layers.map((l) => `${l.name} (${l.kind}, id ${l.id})`).join(', ') || 'none yet';
  return [
    `Animate this: "${words.trim()}".`,
    `The animation is ${comp.stage.w}×${comp.stage.h}, ${comp.stage.duration} s at ${comp.stage.fps} frames a second; its layers, back to front: ${names}.`,
    chosen ? `The chosen layer is ${chosen.name} (id ${chosen.id}).` : '',
    `The playhead is at ${Math.round(time * 100) / 100} s.`,
    'Read skills.read app:motion for the file format, then change the keys in the file: add or move layers only if asked. Keep each move short and eased (out for things arriving, in for things leaving); keep everything else as it is.',
  ].filter(Boolean).join(' ');
}

/** Ready ideas for the Animate with Mobius box. */
export const ANIMATE_IDEAS = [
  'Bring everything in one after another, then hold',
  'Make the title slide in and settle with a small bounce',
  'Fade it all out over the last half second',
  'Loop the logo with a gentle pulse',
] as const;
