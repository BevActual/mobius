import type { CSSProperties } from 'react';
import type { DeckTheme, Palette, SlideFont, SlideStyle } from './slides-format';

/** One slide style's look in a palette: its background (a colour or a gradient) and its words' colour. */
interface Look { bg: string; ink: string }
/** A palette names the look of each of the four slide styles. Classic is the look decks had before themes. */
export const PALETTE_LOOKS: Record<Palette, Record<SlideStyle, Look>> = {
  classic: {
    light: { bg: '#fff8f0', ink: '#1d1a2e' },
    dark: { bg: '#1d1a2e', ink: '#ffffff' },
    warm: { bg: 'linear-gradient(160deg, #f2c29a, #8a6e8e)', ink: '#ffffff' },
    accent: { bg: 'linear-gradient(160deg, #5856d6, #2c2a6e)', ink: '#ffffff' },
  },
  paper: {
    light: { bg: '#ffffff', ink: '#1f2328' },
    dark: { bg: '#1f2328', ink: '#f6f8fa' },
    warm: { bg: 'linear-gradient(160deg, #f6f1e7, #e2d3b8)', ink: '#2b2520' },
    accent: { bg: 'linear-gradient(160deg, #0f62fe, #0a3d9c)', ink: '#ffffff' },
  },
  ocean: {
    light: { bg: '#f2f8fb', ink: '#0d2a3a' },
    dark: { bg: '#0b2533', ink: '#e8f4fa' },
    warm: { bg: 'linear-gradient(160deg, #7fd1c7, #2a7f9e)', ink: '#ffffff' },
    accent: { bg: 'linear-gradient(160deg, #0077b6, #023e8a)', ink: '#ffffff' },
  },
  forest: {
    light: { bg: '#f5f3ea', ink: '#1f2e24' },
    dark: { bg: '#1b2a20', ink: '#eef2e6' },
    warm: { bg: 'linear-gradient(160deg, #d8c690, #6b7f4f)', ink: '#ffffff' },
    accent: { bg: 'linear-gradient(160deg, #2d6a4f, #1b4332)', ink: '#ffffff' },
  },
  ember: {
    light: { bg: '#fff6ef', ink: '#2a1712' },
    dark: { bg: '#24120e', ink: '#fbe9df' },
    warm: { bg: 'linear-gradient(160deg, #ffb37a, #c2410c)', ink: '#ffffff' },
    accent: { bg: 'linear-gradient(160deg, #e85d2a, #8f1d14)', ink: '#ffffff' },
  },
  mono: {
    light: { bg: '#fafafa', ink: '#111111' },
    dark: { bg: '#111111', ink: '#fafafa' },
    warm: { bg: 'linear-gradient(160deg, #e5e5e5, #a3a3a3)', ink: '#111111' },
    accent: { bg: 'linear-gradient(160deg, #404040, #0a0a0a)', ink: '#ffffff' },
  },
};
export const PALETTE_NAMES: Record<Palette, string> = { classic: 'Classic', paper: 'Paper', ocean: 'Ocean', forest: 'Forest', ember: 'Ember', mono: 'Mono' };
export const FONT_NAMES: Record<SlideFont, string> = { sans: 'Sans', serif: 'Serif', mono: 'Mono' };
/** Serif falls back through faces Windows and macOS ship, so a deck reads the same offline. */
export const FONT_STACKS: Record<SlideFont, string> = {
  sans: 'var(--font)',
  serif: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif',
  mono: 'var(--font-mono)',
};
/** Accent colours offered beside the palette's own. */
export const ACCENT_COLOURS: { name: string; value: string }[] = [
  { name: 'Blue', value: '#0a84ff' }, { name: 'Indigo', value: '#5856d6' }, { name: 'Purple', value: '#af52de' }, { name: 'Pink', value: '#ff2d55' },
  { name: 'Red', value: '#e5484d' }, { name: 'Orange', value: '#f76b15' }, { name: 'Green', value: '#30a46c' }, { name: 'Teal', value: '#12a594' },
];

/** Dark words on a light accent, white on the rest (WCAG relative luminance, split where both contrast the same). */
export function inkOn(hex: string): string {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  return l > 0.179 ? '#111111' : '#ffffff';
}

/** The theme as CSS variables on a slide face; slides.css draws each style and font from them. */
export function themeVars(theme: DeckTheme): CSSProperties {
  const looks = PALETTE_LOOKS[theme.palette];
  const vars: Record<string, string> = {};
  for (const style of Object.keys(looks) as SlideStyle[]) {
    vars[`--slide-${style}-bg`] = looks[style].bg;
    vars[`--slide-${style}-ink`] = looks[style].ink;
  }
  if (theme.accent) {
    vars['--slide-accent-bg'] = `linear-gradient(160deg, ${theme.accent}, color-mix(in srgb, ${theme.accent} 55%, #000))`;
    vars['--slide-accent-ink'] = inkOn(theme.accent);
  }
  vars['--slide-heading-font'] = FONT_STACKS[theme.heading];
  vars['--slide-body-font'] = FONT_STACKS[theme.body];
  return vars as CSSProperties;
}
