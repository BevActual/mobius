import type { Material, SceneObject, Vec3 } from './scene-format';
import { madeName } from './scene-made';
import { SURFACE } from './scene-surface';

/** The materials to pick from at a click: a color with the finish it is known by. */
export const SCENE_MATERIALS: readonly { name: string; colour: string; metal: number; rough: number; glass?: number; coat?: number }[] = [
  { name: 'Black', colour: '#1d2430', metal: 0, rough: 0.4 }, { name: 'Brass', colour: '#b08a45', metal: 1, rough: 0.3 }, { name: 'Stone', colour: '#b3aa9b', metal: 0, rough: 0.9 },
  { name: 'Silver', colour: '#d5d8de', metal: 1, rough: 0.25 }, { name: 'Clay', colour: '#a8483b', metal: 0, rough: 0.8 }, { name: 'Green', colour: '#35604f', metal: 0, rough: 0.5 },
  { name: 'Blue', colour: '#4a559c', metal: 0, rough: 0.5 }, { name: 'Cream', colour: '#e3d4b8', metal: 0, rough: 0.6 }, { name: 'Gray', colour: '#707275', metal: 0, rough: 0.6 }, { name: 'White', colour: '#f4f4f2', metal: 0, rough: 0.5 },
  { name: 'Gold', colour: '#e8b04a', metal: 1, rough: 0.15 }, { name: 'Copper', colour: '#c8744f', metal: 1, rough: 0.2 }, { name: 'Chrome', colour: '#eef0f2', metal: 1, rough: 0.03 }, { name: 'Red lacquer', colour: '#a3121f', metal: 0, rough: 0.45, coat: 1 }, { name: 'Glass', colour: '#f2f8f7', metal: 0, rough: 0, glass: 1 },
];
export const isMaterial = (m: Material, s: (typeof SCENE_MATERIALS)[number]): boolean => m.colour.toLowerCase() === s.colour && m.metal === s.metal && m.rough === s.rough && (m.glass ?? 0) === (s.glass ?? 0) && (m.coat ?? 0) === (s.coat ?? 0);
/** What a finish is called: its surface, the ball it is, or what it is most like once it was changed. */
export const materialName = (m: Material): string => (m.made ? madeName(m.made) : m.surface ? SURFACE[m.surface.kind].name : SCENE_MATERIALS.find((s) => isMaterial(m, s))?.name ?? ((m.glass ?? 0) > 0.5 ? 'Glass' : m.metal > 0.5 ? 'Metal' : 'A finish of your own'));

/** An object's size in words: "12 × 12 × 18 cm", or in meters once a side is a meter or more. */
export function sizeWords(box: { min: Vec3; max: Vec3 }): string {
  const sides = [0, 1, 2].map((i) => Math.max(0, box.max[i]! - box.min[i]!));
  const small = Math.max(...sides) < 1;
  return `${sides.map((s) => (small ? Math.round(s * 1000) / 10 : Math.round(s * 100) / 100)).join(' × ')} ${small ? 'cm' : 'm'}`;
}

/** How large it is as one number (the middle of its three scales), and the scale that makes it `size`, its proportions kept. */
export const sizeOf = (o: Pick<SceneObject, 'scale'>): number => Math.cbrt(Math.abs(o.scale[0] * o.scale[1] * o.scale[2])) || 1;
export function sized(o: Pick<SceneObject, 'scale'>, size: number): Vec3 {
  const k = size / sizeOf(o);
  return o.scale.map((v) => Math.round(v * k * 1e4) / 1e4) as Vec3;
}

/** The background the view is drawn on, as CSS, and whether it is a light one (dark words on it). */
export function stageOf(world: { colour: string; strength: number } | null): { colour: string; light: boolean } {
  if (!world) return { colour: '#2b2e35', light: false };
  const lit = [1, 3, 5].map((i) => { const c = parseInt(world.colour.slice(i, i + 2), 16) / 255; const l = (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * world.strength; return (l / (1 + l)) ** (1 / 2.2); });
  return { colour: `rgb(${lit.map((v) => Math.round(v * 255)).join(' ')})`, light: 0.299 * lit[0]! + 0.587 * lit[1]! + 0.114 * lit[2]! > 0.6 };
}

/** A color as how light it is, and the same color lighter or darker: never quite black or white, so it finds its way back. */
const partsOfColour = (hex: string): [number, number, number] => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number], hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
  return [d ? (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 : 0, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
};
const MOST_LIGHT = 0.95;
export const lightOf = (hex: string): number => Math.min(1, Math.max(0, (partsOfColour(hex)[2] - 1 + MOST_LIGHT) / (2 * MOST_LIGHT - 1)));
export function withLight(hex: string, light: number): string {
  const [h, s] = partsOfColour(hex), l = 1 - MOST_LIGHT + light * (2 * MOST_LIGHT - 1), a = s * Math.min(l, 1 - l);
  return `#${[0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }).join('')}`;
}
export const shadesOf = (hex: string): string => `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((v) => withLight(hex, v)).join(', ')})`;
