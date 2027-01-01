import { describe, expect, it } from 'vitest';
import sky from './data/sky.json';
import { compass, farKm, fromSky, lens, lightWords, moon, moonsOfJupiter, night, risesAndSets, roundTheSun, starVector, toSky, turned, turnOf, underTheSun, whereInSky, whereWords } from './maps-sky';
import { milkyWay, type SkyData } from './SkyView';

const LA = { lat: 34.05, lon: -118.24 };
/** 8 PM in Los Angeles on the last day of 2026. */
const EVE = new Date('2027-01-01T04:00:00Z');

describe('the sky over a place', () => {
  it('has the pole star as high as the place is north', () => {
    const polaris = (sky.stars as (number | string)[][]).find((s) => s[4] === 'Polaris')!;
    for (const hour of [0, 7, 13]) {
      const at = toSky(turned(turnOf(LA, new Date(+EVE + hour * 3_600_000)), starVector(polaris[0] as number, polaris[1] as number)));
      expect(Math.abs(at.alt - 34.05)).toBeLessThan(0.8);
      expect(Math.min(at.az, 360 - at.az)).toBeLessThan(1);
    }
  });
  it('has the winter evening’s stars where they are', () => {
    expect(whereInSky('Saturn', LA, EVE).alt).toBeGreaterThan(20);
    const orion = sky.constellations.find((c) => c.name === 'Orion')!, at = toSky(turned(turnOf(LA, EVE), starVector(orion.at[0]!, orion.at[1]!)));
    expect(['east', 'southeast']).toContain(compass(at.az));
    expect(at.alt).toBeGreaterThan(15);
  });
  it('knows sunset, and a summer with no night', () => {
    const sun = risesAndSets('Sun', LA, new Date('2026-12-31T20:00:00Z'));
    // The almanac says 4:54 PM.
    expect(Math.abs(+sun.sets! - +new Date('2027-01-01T00:54:00Z'))).toBeLessThan(2 * 60_000);
    expect(risesAndSets('Sun', { lat: 78, lon: 15 }, new Date('2026-06-21T12:00:00Z'))).toMatchObject({ up: true, sets: null });
  });
  it('points the way a person would', () => {
    expect([whereWords({ az: 170, alt: 45 }), whereWords({ az: 91, alt: 5 }), whereWords({ az: 0, alt: 80 }), whereWords({ az: 0, alt: -5 })]).toEqual(['Halfway up in the south', 'Low in the east', 'Nearly overhead', 'Below the horizon']);
  });
});

it('a picture of the sky can be gone back from, and has east on the left when looking south', () => {
  const l = lens({ az: 180, alt: 30, fov: 90 }, 1200, 800);
  expect(l.to(fromSky({ az: 180, alt: 30 }))!.map(Math.round)).toEqual([600, 400]);
  expect(l.to(fromSky({ az: 150, alt: 30 }))![0]).toBeLessThan(600);
  expect(l.to(fromSky({ az: 180, alt: 50 }))![1]).toBeLessThan(400);
  const p = l.to(fromSky({ az: 205, alt: 12 }))!, back = toSky(l.from(p[0], p[1]));
  expect([back.az, back.alt].map((n) => n.toFixed(3))).toEqual(['205.000', '12.000']);
  expect(l.to(fromSky({ az: 0, alt: -30 }))).toBeNull();
});

describe('planets, moons and the Sun', () => {
  it('are as far as the almanac has them', () => {
    expect(roundTheSun('Earth', new Date('2027-01-03T00:00:00Z')).r).toBeCloseTo(0.9833, 3);
    expect(roundTheSun('Neptune', EVE).r).toBeGreaterThan(29.7);
    expect(farKm('Moon', EVE)).toBeGreaterThan(356_000);
    expect(farKm('Moon', EVE)).toBeLessThan(407_000);
    expect([lightWords(384_400), lightWords(149.6e6), lightWords(1.405e9)]).toEqual(['1.3 s', '8 min', '1 h 18 min']);
  });
  it('the Moon is full when it was', () => { expect(moon(new Date('2026-12-24T01:28:00Z'))).toMatchObject({ name: 'Full moon' }); expect(moon(new Date('2027-01-07T20:24:00Z')).lit).toBeLessThan(0.01); });
  it('Jupiter’s moons keep to their distances', () => { const m = moonsOfJupiter(EVE); expect(m).toHaveLength(4); expect(Math.abs(m[0]!.x)).toBeLessThan(3.2); expect(Math.hypot(m[3]!.x, m[3]!.y)).toBeLessThan(13.6); });
  it('it is noon where the Sun is overhead, and night on the other side', () => {
    const noon = underTheSun(new Date('2026-06-21T12:02:00Z'));
    expect(noon.lat).toBeCloseTo(23.43, 1);
    expect(Math.abs(noon.lon)).toBeLessThan(1);
    const ring = night(new Date('2026-06-21T12:02:00Z'));
    expect(Math.min(...ring.map((p) => p[1]))).toBeLessThan(-60);
    for (const [lon, lat] of ring.filter((_, i) => i % 30 === 0)) expect(Math.abs(whereInSky('Sun', { lat, lon }, new Date('2026-06-21T12:02:00Z')).alt)).toBeLessThan(1.2);
  });
});
describe('the Milky Way', () => {
  it('lies where it is in the sky: bright in Sagittarius, through Cassiopeia, and not at the galaxy’s poles', async () => {
    const data = (await import('./data/sky.json')).default as unknown as SkyData, t = performance.now(), all = milkyWay(data.milky), took = performance.now() - t;
    const light = (ra: number, dec: number) => { const v = starVector(ra, dec); return Math.max(0, ...all.filter((p) => p.v[0] * v[0] + p.v[1] * v[1] + p.v[2] * v[2] > Math.cos((3 * Math.PI) / 180)).map((p) => p.light)); };
    expect(light(-90, -28)).toBeGreaterThanOrEqual(3);
    expect(light(10, 62)).toBeGreaterThanOrEqual(1);
    expect(light(-167, 27)).toBe(0);
    expect(light(13, -27)).toBe(0);
    expect(took).toBeLessThan(1500);
  });
});
