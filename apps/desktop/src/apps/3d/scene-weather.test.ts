import { describe, expect, it } from 'vitest';
import { parseScene, writeScene, type SceneDoc } from './scene-format';
import { posedScene } from './scene-anim';
import { clouded, hourOf, lightAround, lightAt, setHour, setWeather, sunThrough, weatherOf } from './scene-weather';
import { dayLight, skyPicture } from './scene-trace';

const scene = (): SceneDoc => ({ version: 1, world: { colour: '#30343c', strength: 1 }, objects: [] });
const read = (doc: SceneDoc) => parseScene(writeScene(doc))!;

describe('the time of day', () => {
  it('sets the one sun and the sky, is known again from the file, and keeps the weather', () => {
    const doc = scene();
    expect(hourOf(doc)).toBeNull();
    setHour(doc, 12); setWeather(doc, 'rain');
    for (const h of [5.5, 6.75, 8, 12, 15.25, 18, 19.75, 22]) { setHour(doc, h); expect(hourOf(read(doc))).toBe(h); }
    expect(weatherOf(doc.world)).toBe('rain');
    expect(doc.objects.filter((o) => o.kind === 'light')).toHaveLength(1);
    // An agent may write only the hour.
    const asked = parseScene('{"version":1,"world":{"hour":18,"clouds":0.5},"objects":[]}')!;
    expect([hourOf(asked), asked.world.clouds, asked.objects.length, writeScene(asked).includes('hour')]).toEqual([18, 0.5, 1, false]);
    doc.objects[0]!.turn = [10, 0, 0];
    expect(hourOf(doc)).toBeNull();
  });
  it('goes over the sky without a leap while the sun is up', () => {
    for (let h = 5.5; h < 20; h += 0.25) { const a = lightAt(h), b = lightAt(h + 0.25); expect(Math.abs(a.sun.turn[0] - b.sun.turn[0])).toBeLessThan(5); expect(Math.abs(a.sun.power - b.sun.power)).toBeLessThanOrEqual(1); expect(b.sun.turn[0]).toBeLessThan(90); }
    expect([lightAt(0).world.sky, lightAt(12).world.sky, lightAt(23).world.sky]).toEqual([undefined, 'day', undefined]);
  });
});

describe('the weather', () => {
  it('takes its clouds, what falls and its mist with it, and leaves the person’s own mist', () => {
    const doc = scene();
    setWeather(doc, 'snow');
    expect(read(doc).world).toMatchObject({ falls: { what: 'snow' }, mist: 0.2 });
    setWeather(doc, 'clear');
    expect(doc.world).toEqual(scene().world);
    doc.world.mist = 0.8;
    setWeather(doc, 'rain'); setWeather(doc, 'clear');
    expect(doc.world.mist).toBe(0.8);
  });
  it('dims the sun behind clouds and grays the light all round', () => {
    const at = (clouds: number) => ({ colour: '#a8cdf0', strength: 1, clouds });
    expect([0, 0.3, 1].map((c) => sunThrough(at(c)))).toEqual([1, 1, expect.closeTo(0.06)]);
    const spread = (v: readonly number[]) => (Math.max(...v) - Math.min(...v)) / Math.max(...v);
    expect(spread(lightAround(at(1)))).toBeLessThan(spread(lightAround(at(0))) / 2);
  });
  it('falls by the film’s clock, which is never in the file', () => {
    const doc = scene();
    setWeather(doc, 'rain');
    const now = posedScene(doc, 48);
    expect(now.world.second).toBe(2);
    expect(writeScene(now)).toBe(writeScene(doc));
  });
  it('leaves a clear sky as it is, and covers it all when overcast', () => {
    const sun = [0.5, 0.2, 0.84] as [number, number, number], up = [0.1, 0.1, 0.99] as [number, number, number], clear = dayLight(up, sun);
    expect(clouded(clear, up, sun, 0)).toBe(clear);
    const all = clouded(clear, up, sun, 1);
    expect((Math.max(...all) - Math.min(...all)) / Math.max(...all)).toBeLessThan(0.1);
  });
  it('reads a day’s sky from few places as it is worked out in each', () => {
    const sun = [0.6, -0.5, 0.62] as [number, number, number], l = Math.hypot(...sun), s = sun.map((v) => v / l) as typeof sun, sky = skyPicture({ colour: '#ffffff', strength: 1, sky: 'day' }, s);
    for (const [x, y] of [[10, 40], [300, 100], [480, 126], [450, 70], [200, 180]] as const) {
      const a = ((x + 0.5) / 512) * Math.PI * 2, b = ((y + 0.5) / 256) * Math.PI, d = dayLight([Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), Math.cos(b)], s);
      d.forEach((v, k) => expect(Math.abs(sky[(y * 512 + x) * 4 + k]! / v - 1)).toBeLessThan(0.03));
    }
  });
});
