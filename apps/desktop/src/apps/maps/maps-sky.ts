/**
 * The sky and the planets, worked out on this computer from the hour and the place (Astronomy Engine, MIT, good to about a
 * minute of arc). Nothing here asks the web.
 */
import { Body, Constellation, Equator, GeoVector, HelioVector, Horizon, Illumination, JupiterMoons, KM_PER_AU, MakeTime, MoonPhase, Observer, RotateVector, RotationAxis, Rotation_EQJ_ECL, Rotation_EQJ_HOR, SearchRiseSet } from 'astronomy-engine';
import type { Spot } from './maps-format';

export type BodyId = 'Sun' | 'Moon' | 'Mercury' | 'Venus' | 'Earth' | 'Mars' | 'Jupiter' | 'Saturn' | 'Uranus' | 'Neptune' | 'Pluto';
export const PLANETS = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'] as const;
/** What can be seen in the sky with bare eyes or a small telescope. */
export const IN_THE_SKY: readonly BodyId[] = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
/** Facts that don't change (NASA's planetary fact sheet): kilometres across, days in a year there, hours from one noon to the next, moons known, and its colors. */
export const FACTS: Record<BodyId, { across: number; year?: number; day?: number; moons?: number; place: string; colors: [string, string, string] }> = {
  Sun: { across: 1_391_400, place: 'Our star', colors: ['#fff6d8', '#ffd76a', '#f59b23'] },
  Moon: { across: 3475, year: 27.32, day: 708.7, place: 'Goes round the Earth', colors: ['#f1efe9', '#c9c6be', '#8f8c86'] },
  Mercury: { across: 4879, year: 87.97, day: 4222.6, moons: 0, place: 'Nearest the Sun', colors: ['#d8cfc4', '#a79c90', '#6d655c'] },
  Venus: { across: 12_104, year: 224.7, day: 2802, moons: 0, place: 'Second from the Sun', colors: ['#fdf0cf', '#e8c98c', '#b28a4c'] },
  Earth: { across: 12_756, year: 365.26, day: 24, moons: 1, place: 'Third from the Sun', colors: ['#cfe6ff', '#4e8fd6', '#1d4a86'] },
  Mars: { across: 6792, year: 686.98, day: 24.7, moons: 2, place: 'Fourth from the Sun', colors: ['#f3b48a', '#cf6e41', '#7f3a20'] },
  Jupiter: { across: 142_984, year: 4332.6, day: 9.9, place: 'Fifth from the Sun', colors: ['#f6e2c6', '#d9a87c', '#8e6243'] },
  Saturn: { across: 120_536, year: 10_759, day: 10.7, place: 'Sixth from the Sun', colors: ['#f8ecc6', '#dcc388', '#97804e'] },
  Uranus: { across: 51_118, year: 30_689, day: 17.2, place: 'Seventh from the Sun', colors: ['#dff6f6', '#9fd6da', '#5b979f'] },
  Neptune: { across: 49_528, year: 60_182, day: 16.1, place: 'Eighth from the Sun', colors: ['#bcd0ff', '#5b80e0', '#2c479a'] },
  Pluto: { across: 2376, year: 90_560, day: 153.3, moons: 5, place: 'A dwarf planet past Neptune', colors: ['#efe0d0', '#c2a68e', '#7b6552'] },
};

const watcher = (at: Spot) => new Observer(at.lat, at.lon, 0);
export interface InSky { az: number; alt: number }
/** Where a body stands over a place: degrees round from north, and up from the horizon as it is seen through the air. */
export function whereInSky(body: BodyId, at: Spot, when: Date): InSky & { ra: number; dec: number } {
  const o = watcher(at), e = Equator(body as Body, when, o, true, true), h = Horizon(when, o, e.ra, e.dec, 'normal');
  return { az: h.azimuth, alt: h.altitude, ra: e.ra * 15, dec: e.dec };
}
export type Turn = readonly [number, number, number, number, number, number, number, number, number];
/** What turns a star's fixed place into north, west and up over a place at an hour: one turn for the whole sky. */
export function turnOf(at: Spot, when: Date): Turn {
  const m = Rotation_EQJ_HOR(MakeTime(when), watcher(at)).rot;
  // Astronomy Engine keeps it [from][to].
  return [m[0]![0]!, m[1]![0]!, m[2]![0]!, m[0]![1]!, m[1]![1]!, m[2]![1]!, m[0]![2]!, m[1]![2]!, m[2]![2]!];
}
const RAD = Math.PI / 180;
export type V3 = [number, number, number];
export const starVector = (ra: number, dec: number): V3 => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];
export const turned = (t: Turn, v: V3): V3 => [t[0] * v[0] + t[1] * v[1] + t[2] * v[2], t[3] * v[0] + t[4] * v[1] + t[5] * v[2], t[6] * v[0] + t[7] * v[1] + t[8] * v[2]];
/** North, west, up from degrees round and up, and back. */
export const fromSky = ({ az, alt }: InSky): V3 => [Math.cos(alt * RAD) * Math.cos(az * RAD), -Math.cos(alt * RAD) * Math.sin(az * RAD), Math.sin(alt * RAD)];
export const toSky = ([n, w, u]: V3): InSky => ({ az: (Math.atan2(-w, n) / RAD + 360) % 360, alt: Math.asin(Math.max(-1, Math.min(1, u))) / RAD });

/** The sky as a flat picture round where one looks: shapes stay as they are, and the middle is the size it seems. */
export interface Look { az: number; alt: number; fov: number }
export function lens(look: Look, w: number, h: number) {
  const f = fromSky(look), a = look.az * RAD, right: V3 = [-Math.sin(a), -Math.cos(a), 0];
  const up: V3 = [f[1] * right[2] - f[2] * right[1], f[2] * right[0] - f[0] * right[2], f[0] * right[1] - f[1] * right[0]].map((v) => -v) as V3;
  const size = Math.min(w, h * 1.6) / 2 / (2 * Math.tan((look.fov * RAD) / 4));
  return {
    size,
    /** Null for what is behind one's back. */
    to(v: V3): [number, number] | null {
      const z = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
      if (z < -0.6) return null;
      const k = (2 * size) / (1 + z);
      return [w / 2 + k * (v[0] * right[0] + v[1] * right[1]), h / 2 - k * (v[0] * up[0] + v[1] * up[1] + v[2] * up[2])];
    },
    from(x: number, y: number): V3 {
      const p = (x - w / 2) / size, q = (h / 2 - y) / size, r = p * p + q * q, z = (4 - r) / (4 + r), k = 4 / (4 + r);
      return [0, 1, 2].map((i) => z * f[i]! + k * (p * right[i]! + q * up[i]!)) as V3;
    },
  };
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const compass = (az: number): string => COMPASS[Math.round((((az % 360) + 360) % 360) / 45) % 8]!;
/** How a person would point at it. */
export function whereWords({ az, alt }: InSky): string {
  if (alt < -0.5) return 'Below the horizon';
  if (alt > 75) return 'Nearly overhead';
  return `${alt < 12 ? 'Low' : alt < 35 ? 'A third of the way up' : alt < 58 ? 'Halfway up' : 'High up'} in the ${compass(az)}`;
}

export interface Seen { up: boolean; rises: Date | null; sets: Date | null }
/** When it next comes up and goes down, within a day and a half. Null where it does neither (the far north, or a star that never sets). */
export function risesAndSets(body: BodyId, at: Spot, when: Date): Seen {
  const o = watcher(at);
  return { up: whereInSky(body, at, when).alt > -0.5, rises: SearchRiseSet(body as Body, o, +1, when, 1.5)?.date ?? null, sets: SearchRiseSet(body as Body, o, -1, when, 1.5)?.date ?? null };
}
/** Kilometres from the Earth. */
export const farKm = (body: BodyId, when: Date): number => (body === 'Earth' ? 0 : GeoVector(body as Body, when, true).Length() * KM_PER_AU);
export const brightness = (body: BodyId, when: Date): number | null => (body === 'Earth' ? null : Illumination(body as Body, when).mag);
export const constellationOf = (body: BodyId, when: Date): string => { const v = GeoVector(body as Body, when, true), r = Math.hypot(v.x, v.y); return Constellation(((Math.atan2(v.y, v.x) / RAD + 360) % 360) / 15, Math.atan2(v.z, r) / RAD).name; };

/** The Moon: how far round it is (0 new, 180 full), how much of it is lit, and what that is called. */
export function moon(when: Date): { turn: number; lit: number; name: string } {
  const turn = MoonPhase(when), lit = Illumination(Body.Moon, when).phase_fraction;
  const name = turn < 6 || turn > 354 ? 'New moon' : turn < 84 ? 'Waxing crescent' : turn < 96 ? 'First quarter' : turn < 174 ? 'Waxing gibbous' : turn < 186 ? 'Full moon' : turn < 264 ? 'Waning gibbous' : turn < 276 ? 'Last quarter' : 'Waning crescent';
  return { turn, lit, name };
}

/** Where a planet is round the Sun, seen from above: distance (AU) and angle, counterclockwise. */
export function roundTheSun(body: BodyId, when: Date): { x: number; y: number; z: number; r: number } {
  if (body === 'Sun') return { x: 0, y: 0, z: 0, r: 0 };
  const v = RotateVector(Rotation_EQJ_ECL(), HelioVector(body as Body, when));
  return { x: v.x, y: v.y, z: v.z, r: Math.hypot(v.x, v.y, v.z) };
}
/** Its whole way round, as points, for the year that `when` is in there. */
export function orbit(body: BodyId, when: Date, points = 300): { x: number; y: number }[] {
  const days = FACTS[body].year ?? 365;
  // The slow ones: a year of theirs can reach past what is known well, so it is centered on now.
  return Array.from({ length: points }, (_, i) => { const p = roundTheSun(body, new Date(+when + (i / points - 0.5) * days * 86_400_000)); return { x: p.x, y: p.y }; });
}
/** Jupiter's four big moons as they stand beside it, in Jupiter's own widths, east to the left as in the sky. */
export function moonsOfJupiter(when: Date): { name: string; x: number; y: number; behind: boolean }[] {
  const all = JupiterMoons(when), to = GeoVector(Body.Jupiter, when, true), r = to.Length();
  const f: V3 = [to.x / r, to.y / r, to.z / r], pole = RotationAxis(Body.Jupiter, when).north;
  const flat = (v: V3): V3 => { const d = v[0] * f[0] + v[1] * f[1] + v[2] * f[2]; const q: V3 = [v[0] - d * f[0], v[1] - d * f[1], v[2] - d * f[2]], l = Math.hypot(...q); return [q[0] / l, q[1] / l, q[2] / l]; };
  const up = flat([pole.x, pole.y, pole.z]), side: V3 = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
  const wide = FACTS.Jupiter.across / KM_PER_AU;
  return ([['Io', all.io], ['Europa', all.europa], ['Ganymede', all.ganymede], ['Callisto', all.callisto]] as const).map(([name, m]) => ({ name, x: (m.x * side[0] + m.y * side[1] + m.z * side[2]) / wide, y: (m.x * up[0] + m.y * up[1] + m.z * up[2]) / wide, behind: m.x * f[0] + m.y * f[1] + m.z * f[2] > 0 }));
}
/** How open Saturn's rings are to us: the sine of their tilt. */
export function ringTilt(when: Date): number {
  const to = GeoVector(Body.Saturn, when, true), n = RotationAxis(Body.Saturn, when).north, r = to.Length();
  return -(to.x * n.x + to.y * n.y + to.z * n.z) / r;
}

/** Where the Sun is straight overhead: day and night on the Earth hang on it. */
export function underTheSun(when: Date): Spot {
  const e = Equator(Body.Sun, when, new Observer(0, 0, 0), true, true), h = Horizon(when, new Observer(90, 0, 0), e.ra, e.dec);
  // Over the north pole, how far round the Sun stands is how far west of Greenwich it is.
  const lon = ((180 - h.azimuth + 540) % 360) - 180;
  return { lat: e.dec, lon };
}
/** The dark half of the Earth, as a ring (longitude first). `below` is how far under the horizon the Sun is on it. */
export function night(when: Date, below = 0.833): [number, number][] {
  const sun = underTheSun(when), lat = -sun.lat, lon = sun.lon + 180, wide = (90 - below) * RAD, out: [number, number][] = [];
  for (let i = 0; i <= 180; i += 1) {
    const b = (i / 180) * 2 * Math.PI, s = Math.asin(Math.sin(lat * RAD) * Math.cos(wide) + Math.cos(lat * RAD) * Math.sin(wide) * Math.cos(b));
    out.push([lon + Math.atan2(Math.sin(b) * Math.sin(wide) * Math.cos(lat * RAD), Math.cos(wide) - Math.sin(lat * RAD) * Math.sin(s)) / RAD, s / RAD]);
  }
  return out;
}
/** A place's own way to say how long light takes. */
export function lightWords(km: number): string {
  const s = km / 299_792.458, m = Math.round(s / 60);
  return s < 60 ? `${s.toFixed(1)} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

