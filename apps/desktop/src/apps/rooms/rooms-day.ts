import type { SceneDoc, SceneObject, Vec3 } from '../3d/scene-format';

/**
 * The light on a home at a time of day: a sun that rises in the east, stands in the south at noon and sets in the west,
 * warm and long when it is low, and the home's own lamps, lit from late afternoon.
 */
export const FIRST_LIGHT = 6, LAST_LIGHT = 21;
const SUNRISE = 6, SUNSET = 19;

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: readonly number[], b: readonly number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);
const hex = (c: readonly number[]) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;

export interface Daylight {
  /** The way to the sun: round from east (90 is north, -90 south) and up, in degrees. */
  round: number; up: number;
  sun: { power: number; colour: string };
  sky: { strength: number; colour: string };
  /** How far the lamps are up, 0 to 1. */
  lamps: number;
}

export function daylight(hour: number): Daylight {
  const t = Math.max(0, Math.min(1, (hour - SUNRISE) / (SUNSET - SUNRISE))), up = 58 * Math.sin(Math.PI * t), high = smooth(2, 32, up), there = smooth(0, 7, up);
  const night = 1 - smooth(-0.5, 8, up + (hour > SUNSET ? -(hour - SUNSET) * 4 : 0));
  return {
    round: -180 * t, up: Math.max(3, up),
    sun: { power: Math.round(there * (2.2 + 2.6 * high) * 100) / 100, colour: hex(mix([255, 150, 84], [255, 244, 226], high)) },
    sky: { strength: Math.round((0.2 + 0.62 * there * (0.45 + 0.55 * high)) * 1000) / 1000, colour: hex(mix(mix([112, 132, 190], [255, 214, 190], there), [226, 236, 250], high)) },
    lamps: Math.round((hour < 12 ? night : Math.max(night, smooth(16, 18.5, hour))) * 100) / 100,
  };
}

/** The turn (degrees, XYZ) of a sun shining from `round` and `up`: a light looks down its own z. */
export const sunTurn = (round: number, up: number): Vec3 => [Math.round((90 - up) * 100) / 100, 0, Math.round((round + 90) * 100) / 100];

/** The home's scene in the light of an hour. */
export function atHour(doc: SceneDoc, hour: number): SceneDoc {
  const d = daylight(hour), turn = sunTurn(d.round, d.up);
  return {
    ...doc,
    world: { ...doc.world, colour: d.sky.colour, strength: d.sky.strength },
    objects: doc.objects.map((o): SceneObject => {
      if (o.light?.type === 'sun') return { ...o, turn, light: { ...o.light, power: d.sun.power, colour: d.sun.colour, size: 1.2 }, ...(d.sun.power ? {} : { hidden: true }) };
      if (o.light) return { ...o, light: { ...o.light, power: Math.round(o.light.power * d.lamps * 100) / 100 }, ...(d.lamps ? {} : { hidden: true }) };
      return o.material?.emit ? { ...o, material: { ...o.material, emit: Math.round((0.12 + o.material.emit * d.lamps) * 100) / 100 } } : o;
    }),
  };
}

/** "7:30 PM", as this computer writes the time. */
export const hourWords = (hour: number) => new Date(2026, 5, 21, Math.floor(hour), Math.round((hour % 1) * 60)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
