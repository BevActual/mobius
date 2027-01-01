import { describe, expect, it } from 'vitest';
import type { VideoModelChoice } from '@mobius/shared';
import { parseCut, writeCut, type Cut } from '../../common/media/cut-format';
import { draftOf, joined, keepDraft, nearestSeconds, shotsCost, shotShape, tryTake } from './video-shots';

const cut: Cut = { version: 1, shots: [{ id: 's1', clip: 'a.mp4', in: 0, out: 3, title: '', look: 'warm' }, { id: 's2', clip: 'b.mp4', in: 1, out: 4, title: '' }, { id: 'c1', clip: '', card: '#1d2b53', in: 0, out: 2, title: 'End' }] };
const fast: VideoModelChoice = { gateway: 'openrouter', gatewayName: 'OpenRouter', model: 'google/veo-3.1-fast', label: 'Veo 3.1 Fast', seconds: [4, 6, 8], shapes: ['16:9', '9:16'], silent: 0.08, sound: 0.1, ends: true };

describe('Make a shot', () => {
  it('tries a take after the shot it was asked from, then another in its place, and keeps it', () => {
    const one = tryTake(cut, { clip: 'x.mp4', seconds: 6 }, 's1', true, 5.8)!;
    expect(one.cut.shots.map((s) => s.clip)).toEqual(['a.mp4', 'x.mp4', 'b.mp4', '']);
    expect(draftOf(one.cut)).toMatchObject({ id: one.id, out: 5.8, look: 'warm', draft: true });
    // It is still being tried when the film is opened again.
    expect(draftOf(parseCut(writeCut(one.cut))!)?.clip).toBe('x.mp4');
    const two = tryTake(one.cut, { clip: 'y.mp4', seconds: 4 }, null, false)!;
    expect(two.cut.shots.map((s) => s.clip)).toEqual(['a.mp4', 'y.mp4', 'b.mp4', '']);
    expect(writeCut(keepDraft(two.cut))).not.toContain('draft');
    expect(tryTake({ version: 1, shots: [] }, { clip: 'x.mp4', seconds: 6 }, null, false)!.cut.shots).toHaveLength(1);
    expect(tryTake(cut, { seconds: 6 }, null, false)).toBeNull();
  });
  it('joins two shots that are both clips', () => {
    expect(joined(cut, 0)).toMatchObject({ a: { id: 's1' }, b: { id: 's2' } });
    expect(joined(cut, 1)).toBeNull();
    expect(joined(cut, -1)).toBeNull();
  });
  it('asks in the film\u2019s shape, for a length the model makes, and says what it costs', () => {
    expect([shotShape({ version: 1, shots: [] }, 1), shotShape(cut, 0.56), shotShape(cut, 1), shotShape({ ...cut, shape: '1:1' }, 1.78)]).toEqual(['16:9', '9:16', '1:1', '1:1']);
    expect([nearestSeconds(fast, 15), nearestSeconds(fast, 5)]).toEqual([8, 4]);
    expect(shotsCost(fast, 4, true, 2)).toBeCloseTo(0.8);
  });
});
