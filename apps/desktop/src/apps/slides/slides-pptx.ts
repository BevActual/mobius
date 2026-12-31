import { titleAtTop, type DeckTheme, type Slide, type SlideFont } from './slides-format';
import { PALETTE_LOOKS, inkOn } from './slides-theme';

/** A slide as PowerPoint gets it (pptx.rs reads this): its colours worked out from the deck's theme, fonts by name. */
export interface PptxSlide {
  bg: { from: string; to?: string; angle?: number };
  ink: string;
  heading: string;
  body: string;
  kicker: string;
  title: string;
  bullets: string[];
  text: string;
  notes: string;
  picture: string;
  /** A picture behind the whole slide, in place of its colour: a link into the deck's files. */
  background?: string;
  fit: '' | 'side' | 'full';
  /** Its title stands at the top, over a chart or a table. */
  top?: boolean;
  skip: boolean;
  transition: string;
  /** Its bullets come in one click at a time (PowerPoint: a fade on each paragraph of the body). */
  build: boolean;
  boxes: Record<string, unknown>[];
}

/** Faces every copy of PowerPoint and Keynote has, nearest to the deck's own. */
export const PPTX_FONTS: Record<SlideFont, string> = { sans: 'Arial', serif: 'Georgia', mono: 'Consolas' };

/** `#a` or `linear-gradient(160deg, #a, #b)` as a background PowerPoint can draw. */
export function readBackground(css: string): PptxSlide['bg'] {
  const m = /linear-gradient\(\s*(-?[\d.]+)deg\s*,\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\)/i.exec(css);
  if (m) return { from: m[2]!.toLowerCase(), to: m[3]!.toLowerCase(), angle: Number(m[1]) };
  const hex = /#[0-9a-f]{6}/i.exec(css);
  return { from: (hex?.[0] ?? '#ffffff').toLowerCase() };
}

/** `hex` mixed with black, `keep` (0 to 1) of it kept: as `color-mix(in srgb, hex 55%, #000)` draws. */
export function darker(hex: string, keep: number): string {
  return `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * keep).toString(16).padStart(2, '0')).join('')}`;
}

/** Where the slide's picture goes: beside its words, or filling a slide with none (as Slides draws it). */
const fitOf = (s: Slide): PptxSlide['fit'] => (!s.picture ? '' : s.title.trim() || s.kicker.trim() || s.text.trim() || s.bullets.some((b) => b.trim()) ? 'side' : 'full');

/** The deck as pptx.rs wants it. `posters` holds each clip's first frame (PNG, base64) by `slide:box`. */
export function pptxDeck(slides: readonly Slide[], theme: DeckTheme, title: string, posters: ReadonlyMap<string, string> = new Map()): { title: string; slides: PptxSlide[] } {
  const looks = PALETTE_LOOKS[theme.palette];
  return {
    title,
    slides: slides.map((s, i) => {
      const own = s.style === 'accent' && theme.accent;
      const bg = own ? { from: theme.accent!, to: darker(theme.accent!, 0.55), angle: 160 } : readBackground(looks[s.style].bg);
      return {
        bg,
        ink: own ? inkOn(theme.accent!) : looks[s.style].ink,
        heading: PPTX_FONTS[theme.heading],
        body: PPTX_FONTS[theme.body],
        kicker: s.kicker,
        title: s.title,
        bullets: s.bullets.filter((b) => b.trim()),
        text: s.text,
        notes: s.notes,
        picture: s.picture,
        ...(s.background ? { background: s.background } : {}),
        fit: fitOf(s),
        ...(titleAtTop(s) ? { top: true } : {}),
        skip: s.skip,
        transition: s.transition,
        build: Boolean(s.build) && s.bullets.some((b) => b.trim()),
        boxes: s.boxes.map((b, j) => {
          // A clip takes its poster frame with it (PowerPoint shows it until the clip plays).
          const png = b.kind === 'video' ? posters.get(`${i}:${j}`) : undefined;
          return { ...b, ...(b.font ? { font: PPTX_FONTS[b.font] } : {}), ...(png ? { png } : {}) };
        }),
      };
    }),
  };
}
