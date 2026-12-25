import { describe, expect, it } from 'vitest';
import { gradientCircle, gradientCss, parseDesign, writeDesign, type Gradient } from './design-format';
import { addStop, asKind, between, fading, moveStop, paintStop, removeStop, reversed } from './design-gradient';
import { frameSvg } from './design-svg';
import { usedColors } from './design-used';

const sky: Gradient = { angle: 180, from: '#101040', to: '#ffd0a0', mid: [{ color: '#a04080', at: 0.5 }] };

describe('gradients of several colors', () => {
  it('adds, moves, paints and takes away the colors between its ends, in order', () => {
    const added = addStop(sky, 0.25, '#401060')!;
    expect(added.index).toBe(0);
    expect(added.gradient.mid!.map((m) => m.at)).toEqual([0.25, 0.5]);
    expect(moveStop(added.gradient, 0, 0.9).mid![0]!.at).toBe(0.5);
    expect(moveStop(added.gradient, 1, 0.9).mid![1]!.at).toBe(0.9);
    expect(paintStop(sky, 0, '#000000').mid![0]!.color).toBe('#000000');
    expect(removeStop(sky, 0)).toEqual({ angle: 180, from: '#101040', to: '#ffd0a0' });
    let full: Gradient = sky;
    for (let i = 0; i < 7; i++) full = addStop(full, 0.6, '#ffffff')!.gradient;
    expect(addStop(full, 0.6, '#ffffff')).toBeNull();
  });

  it('turns round and back, reverses, fades and mixes', () => {
    const round = { ...asKind(sky, true), cx: 0.2 };
    expect(gradientCss(round, [])).toBe('radial-gradient(circle farthest-corner at 20% 50%, #101040, #a04080 50%, #ffd0a0)');
    expect(asKind(round, false)).toEqual(sky);
    expect(reversed({ ...sky, mid: [{ color: '#a04080', at: 0.2 }] })).toEqual({ angle: 180, from: '#ffd0a0', to: '#101040', mid: [{ color: '#a04080', at: 0.8 }] });
    expect(fading('#12345680')).toEqual({ angle: 180, from: '#12345680', to: '#12345600' });
    expect(between('#000000', '#ffffff00', 0.5)).toBe('#80808080');
    expect(gradientCircle({ ...round, cx: 0 }, 30, 80)).toEqual({ x: 0, y: 40, r: 50 });
  });

  it('is kept by a save, drawn in SVG and counted among the colors used', () => {
    const at = parseDesign(JSON.stringify({ version: 1, styles: [], frames: [{ id: 'f', name: 'F', w: 100, h: 100, children: [
      { id: 'a', type: 'rect', x: 0, y: 0, w: 60, h: 80, gradient: { ...sky, radial: true, cy: 0, mid: [{ color: '#a04080', at: 0.7 }, { color: '#222222', at: 0.3 }] } }] }] }));
    if ('error' in at) throw new Error(at.error);
    const g = at.doc.frames[0]!.children[0]!.gradient!;
    expect(g).toEqual({ ...sky, radial: true, cy: 0, mid: [{ color: '#222222', at: 0.3 }, { color: '#a04080', at: 0.7 }] });
    const again = parseDesign(writeDesign(at.doc));
    expect('doc' in again && again.doc.frames[0]!.children[0]!.gradient).toEqual(g);
    const svg = frameSvg(at.doc, at.doc.frames[0]!, {}, () => 0);
    expect(svg).toMatch(/<radialGradient [^>]*cx="30" cy="0" r="85.44"/);
    expect(svg.match(/<stop /g)).toHaveLength(4);
    expect(usedColors(at.doc).map((c) => c.color)).toEqual(expect.arrayContaining(['#a04080', '#222222', '#101040']));
  });
});
