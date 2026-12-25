import { describe, expect, it } from 'vitest';
import { addOverlay, changeOverlay, overlayRect, overlayTimeAt, overlaysAt, parseCut, removeOverlay, writeCut } from '../../common/media/cut-format';

const base = () => parseCut(JSON.stringify({ version: 1, shots: [{ id: 's1', clip: 'a.mp4', in: 0, out: 10 }] }));

describe('overlays, the second picture track', () => {
  it('reads and writes overlays, filling the place and a silent volume, and leaving bad ones out', () => {
    const cut = parseCut(JSON.stringify({ version: 1, shots: [], overlays: [
      { id: 'v1', clip: 'drone.mp4', at: 2, in: 1, out: 4, place: 'tr', volume: 0.5 },
      { clip: 'b.mp4', at: 1, place: 'sideways' },
      { id: 'v1', clip: 'c.mp4' },
      { at: 3 },
    ] }));
    expect(cut.overlays).toEqual([
      { id: 'v1', clip: 'drone.mp4', at: 2, in: 1, out: 4, place: 'tr', volume: 0.5 },
      { id: 'v2', clip: 'b.mp4', at: 1, in: 0, out: 3, place: 'full', volume: 0 },
      { id: 'v1-2', clip: 'c.mp4', at: 0, in: 0, out: 3, place: 'full', volume: 0 },
    ]);
    expect(parseCut(writeCut(cut))).toEqual(cut);
    expect(writeCut(base())).not.toContain('overlays');
  });

  it('is added at the playhead, changed within its clip, found at a moment and removed', () => {
    const got = addOverlay(base(), 'drone.mp4', 2, 6)!;
    expect(got.id).toBe('v1');
    let cut = got.cut;
    expect(cut.overlays).toEqual([{ id: 'v1', clip: 'drone.mp4', at: 2, in: 0, out: 6, place: 'full', volume: 0 }]);
    cut = changeOverlay(cut, 'v1', { out: 9, place: 'bl', volume: 2 }, 6);
    expect(cut.overlays![0]).toMatchObject({ out: 6, place: 'bl', volume: 1 });
    const v = cut.overlays![0]!;
    expect(overlayTimeAt(v, 1.9)).toBeNull();
    expect(overlayTimeAt(v, 3)).toBe(1);
    expect(overlayTimeAt(v, 8)).toBeNull();
    expect(overlaysAt(cut, 4).map((x) => x.id)).toEqual(['v1']);
    expect(removeOverlay(cut, 'v1').overlays).toBeUndefined();
  });

  it('sits over the whole picture as large as fits, or a third of the width in its corner', () => {
    expect(overlayRect('full', 16 / 9, 1920, 1080)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    expect(overlayRect('full', 1, 1920, 1080)).toEqual({ x: 420, y: 0, w: 1080, h: 1080 });
    const tr = overlayRect('tr', 16 / 9, 1920, 1080);
    expect(Math.round(tr.w)).toBe(653);
    expect(Math.round(tr.x + tr.w)).toBe(1920 - 54);
    expect(Math.round(tr.y)).toBe(54);
    const bl = overlayRect('bl', 9 / 16, 1920, 1080);
    expect(bl.h).toBe(540);
    expect(Math.round(bl.y + bl.h)).toBe(1080 - 54);
  });
});
