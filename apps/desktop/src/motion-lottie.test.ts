import { describe, expect, it } from 'vitest';
import { parseComposition, valueAt, type Composition } from './motion-format';
import { easeOf, fromLottie, reId, toLottie } from './motion-lottie';

const COMP: Composition = {
  version: 1,
  stage: { w: 1920, h: 1080, fps: 30, duration: 4, background: '#101418' },
  layers: [
    { id: 'l1', kind: 'rect', name: 'Band', in: 0, out: 4, radius: 24, props: { x: [{ t: 0, v: 400, ease: 'out' }, { t: 1, v: 960 }], y: 540, w: 1200, h: [{ t: 0, v: 100 }, { t: 0.5, v: 220, ease: 'hold' }, { t: 2, v: 300 }], scale: 1, rotation: 0, opacity: [{ t: 0, v: 0 }, { t: 0.5, v: 1 }], fill: '#7c5cff' } },
    { id: 'l2', kind: 'ellipse', name: 'Dot', in: 0.5, out: 3, props: { x: 200, y: 200, w: 80, h: 80, scale: [{ t: 0.5, v: 0.6, ease: 'inout' }, { t: 1, v: 1 }], rotation: 45, opacity: 1, fill: [{ t: 0, v: '#ff0000' }, { t: 2, v: '#0000ff' }] } },
    { id: 'l3', kind: 'text', name: 'Title', in: 0, out: 4, text: 'Spring\nfair', size: 100, bold: true, font: 'serif', props: { x: 960, y: [{ t: 0, v: 700, ease: 'out' }, { t: 0.5, v: 540 }], w: 1, h: 1, scale: 1, rotation: 0, opacity: 1, fill: '#ffffff' } },
    { id: 'l4', kind: 'picture', name: 'Logo', in: 0, out: 4, src: 'Intro%20files/logo.png', props: { x: 1600, y: 200, w: 300, h: 150, scale: 1, rotation: -10, opacity: 0.8, fill: '#ffffff' } },
  ],
};
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

describe('Lottie export', () => {
  it('writes the stage, layers front first, and a background solid at the bottom', () => {
    const { lottie, left } = toLottie(COMP, 'Intro', { 'Intro%20files/logo.png': PNG });
    expect(left).toBe(0);
    expect(lottie).toMatchObject({ fr: 30, ip: 0, op: 120, w: 1920, h: 1080, nm: 'Intro' });
    const layers = lottie.layers as Record<string, unknown>[];
    expect(layers.map((l) => [l.nm, l.ty])).toEqual([['Logo', 2], ['Title', 5], ['Dot', 4], ['Band', 4], ['Background', 1]]);
    expect(layers.map((l) => l.ind)).toEqual([1, 2, 3, 4, 5]);
    expect(layers[4]).toMatchObject({ sc: '#101418', sw: 1920, sh: 1080 });
    expect(layers[2]).toMatchObject({ ip: 15, op: 90 });
    expect((lottie.assets as unknown[])[0]).toMatchObject({ id: 'image_0', w: 300, h: 150, p: PNG, e: 1 });
    expect((lottie.fonts as { list: unknown[] }).list).toEqual([expect.objectContaining({ fName: 'mobius-serif-bold', fStyle: 'Bold' })]);
  });

  it('keys carry their eases as handles, and a hold as h', () => {
    const band = (toLottie(COMP, 'Intro').lottie.layers as Record<string, any>[]).find((l) => l.nm === 'Band')!;
    expect(band.ks.p.s).toBe(true);
    expect(band.ks.p.x).toEqual({ a: 1, k: [{ t: 0, s: [400], o: { x: [0], y: [0] }, i: { x: [0.58], y: [1] } }, { t: 30, s: [960] }] });
    expect(band.ks.p.y).toEqual({ a: 0, k: 540 });
    expect(band.ks.o.k.map((k: { s: number[] }) => k.s[0])).toEqual([0, 100]);
    const size = band.shapes[0].it[0].s;
    expect(size.k.map((k: { t: number; s: number[]; h?: number }) => [k.t, k.s, k.h])).toEqual([[0, [1200, 100], undefined], [15, [1200, 220], 1], [60, [1200, 300], undefined]]);
    expect(band.shapes[0].it[1].c).toEqual({ a: 0, k: [0.486, 0.361, 1, 1] });
  });

  it('leaves out a picture it has no picture for', () => {
    const { lottie, left } = toLottie(COMP, 'Intro');
    expect(left).toBe(1);
    expect((lottie.layers as { nm: string }[]).some((l) => l.nm === 'Logo')).toBe(false);
  });
});

describe('Lottie import', () => {
  it('brings back what it wrote: kinds, times, values and eases', () => {
    const { lottie } = toLottie(COMP, 'Intro', { 'Intro%20files/logo.png': PNG });
    const back = fromLottie(JSON.parse(JSON.stringify(lottie)));
    if ('problem' in back) throw new Error(back.problem);
    expect(back.left).toBe(0);
    expect(back.stage).toEqual(COMP.stage);
    expect(back.layers.map((l) => [l.kind, l.name, l.in, l.out])).toEqual(COMP.layers.map((l) => [l.kind, l.name, l.in, l.out]));
    const [band, dot, title, logo] = back.layers;
    expect(band!.props.x).toEqual(COMP.layers[0]!.props.x);
    expect(band!.props.opacity).toEqual(COMP.layers[0]!.props.opacity);
    expect(band!.props.h).toEqual(COMP.layers[0]!.props.h);
    expect(band!.radius).toBe(24);
    expect(dot!.props.scale).toEqual(COMP.layers[1]!.props.scale);
    expect(dot!.props.fill).toEqual(COMP.layers[1]!.props.fill);
    expect(dot!.props.rotation).toBe(45);
    expect(title).toMatchObject({ text: 'Spring\nfair', size: 100, bold: true, font: 'serif' });
    expect(title!.props.x).toBe(960);
    expect(title!.props.y).toEqual(COMP.layers[2]!.props.y);
    expect(logo).toMatchObject({ kind: 'picture' });
    expect([logo!.props.x, logo!.props.y, logo!.props.w, logo!.props.h, logo!.props.opacity, logo!.props.rotation]).toEqual([1600, 200, 300, 150, 0.8, -10]);
    expect(back.pictures[logo!.id]).toBe(PNG);
    // And it reads as a composition.
    const text = JSON.stringify({ version: 1, stage: back.stage, layers: back.layers });
    expect('comp' in parseComposition(text)).toBe(true);
  });

  it('reads a file from another tool: positions together, After Effects eases, old end values, and leaves paths out', () => {
    const file = {
      v: '5.5.2', fr: 25, ip: 10, op: 60, w: 512, h: 512, layers: [
        { ty: 4, nm: 'Star', ip: 10, op: 60, ks: { p: { a: 0, k: [256, 256, 0] } }, shapes: [{ ty: 'gr', it: [{ ty: 'sh', ks: {} }, { ty: 'fl', c: { a: 0, k: [1, 1, 0, 1] } }] }] },
        { ty: 4, nm: 'Ball', ip: 10, op: 60, ks: {
          p: { a: 1, k: [{ t: 10, s: [100, 400, 0], e: [400, 100, 0], o: { x: 0.333, y: 0 }, i: { x: 0.667, y: 1 } }, { t: 35 }] },
          a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [50, 50, 100] }, o: { a: 1, k: [{ t: 10, s: [0], o: { x: [0.167], y: [0.167] }, i: { x: [0.833], y: [0.833] } }, { t: 20, s: [100] }] } },
          shapes: [{ ty: 'el', p: { a: 0, k: [10, 0] }, s: { a: 0, k: [60, 60] } }, { ty: 'fl', c: { a: 0, k: [0, 0.5, 1, 1] } }] },
        { ty: 0, nm: 'Precomp', refId: 'comp_0', ip: 10, op: 60, ks: {} },
      ],
    };
    const got = fromLottie(file);
    if ('problem' in got) throw new Error(got.problem);
    expect(got.left).toBe(2);
    expect(got.stage).toMatchObject({ w: 512, h: 512, fps: 25, duration: 2, background: '#ffffff' });
    const [ball] = got.layers;
    expect(ball).toMatchObject({ kind: 'ellipse', name: 'Ball', in: 0, out: 2 });
    expect(ball!.props.x).toEqual([{ t: 0, v: 110, ease: 'inout' }, { t: 1, v: 410 }]);
    expect(ball!.props.y).toEqual([{ t: 0, v: 400, ease: 'inout' }, { t: 1, v: 100 }]);
    expect(ball!.props.scale).toBe(0.5);
    expect(ball!.props.opacity).toEqual([{ t: 0, v: 0 }, { t: 0.4, v: 1 }]);
    expect(ball!.props.fill).toBe('#0080ff');
    expect(valueAt(ball!.props.x, 0.5)).toBeCloseTo(260, 0);
  });

  it('says what is wrong with a file that is not Lottie', () => {
    expect(fromLottie({ hello: 1 })).toEqual({ problem: expect.stringContaining('not a Lottie file') });
    expect(fromLottie(null)).toHaveProperty('problem');
  });

  it('names eases from handles', () => {
    expect(easeOf({ h: 1 })).toBe('hold');
    expect(easeOf({ o: { x: [0], y: [0] }, i: { x: [1], y: [1] } })).toBeUndefined();
    expect(easeOf({ o: { x: [0.42], y: [0] }, i: { x: [1], y: [1] } })).toBe('in');
    expect(easeOf({ o: { x: [0], y: [0] }, i: { x: [0.58], y: [1] } })).toBe('out');
    expect(easeOf({ o: { x: 0.333, y: 0 }, i: { x: 0.667, y: 1 } })).toBe('inout');
  });

  it('gives brought-in layers ids the animation does not use', () => {
    const got = fromLottie(toLottie(COMP, 'Intro', { 'Intro%20files/logo.png': PNG }).lottie);
    if ('problem' in got) throw new Error(got.problem);
    const moved = reId(COMP, got);
    const ids = [...COMP.layers, ...moved.layers].map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.values(moved.pictures)).toEqual([PNG]);
    expect(moved.pictures[moved.layers[3]!.id]).toBe(PNG);
  });
});
