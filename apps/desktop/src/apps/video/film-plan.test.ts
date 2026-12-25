import type { FilmPart, FilmPlan } from '@mobius/shared';
import { describe, expect, it } from 'vitest';
import { parseCut, writeCut } from '../../common/media/cut-format';
import { beforeOf, paidParts, planCut, putMusic, putShot, putSound, quoteOf, rowsOf, totalOf, unfinished, willMake, withoutCards, type FilmMeans } from './film-plan';

const MODEL = { gateway: 'openrouter', gatewayName: 'OpenRouter', model: 'veo', label: 'Veo', seconds: [4, 6, 8], shapes: ['16:9'], silent: 0.1, sound: 0.15, ends: true } as unknown as NonNullable<FilmMeans['model']>;
const follower = (label: string, longest: number, second: number) => ({ gateway: 'g', gatewayName: 'G', model: label, label, longest, second, pictures: 0 });
const ALL: FilmMeans = { model: MODEL, followers: [follower('Long', 15, 0.07), follower('Cheap', 8, 0.05)], songs: { here: true, makers: [] }, sounds: true, voice: 'here' };
const NONE: FilmMeans = { model: null, followers: [], songs: { here: false, makers: [] }, sounds: false, voice: 'none' };
const part = (p: Partial<FilmPart> & Pick<FilmPart, 'id' | 'kind'>): FilmPart => ({ name: p.id, ...p });
const PLAN: FilmPlan = { version: 1, at: 1, state: 'plan', says: '', shape: '16:9', parts: [
  part({ id: 'p1', kind: 'title', title: 'Cape', seconds: 2, color: '#112233' }),
  part({ id: 'p2', kind: 'footage', clip: 'a.mp4', in: 1, seconds: 3 }),
  part({ id: 'p3', kind: 'new', words: 'waves', seconds: 5 }),
  part({ id: 'p4', kind: 'scene', file: 'scene/S.json', words: 'a real camera', real: true, seconds: 10 }),
  part({ id: 'p5', kind: 'footage', clip: 'b.mp4', seconds: 4 }),
  part({ id: 'p6', kind: 'song', words: 'slow guitar.', seconds: 24 }),
  part({ id: 'p7', kind: 'line', text: 'South.', at: 3 }),
  part({ id: 'p8', kind: 'sound', words: 'waves', at: 1, seconds: 2 }),
] };

describe('a planned film', () => {
  it('prices each part with what is connected, and adds them up', () => {
    const cost = (id: string, m = ALL) => quoteOf(PLAN.parts.find((p) => p.id === id)!, m).cost;
    // A 5 second shot is asked for as 4, and a 10 second scene is past what the cheaper model follows.
    expect([cost('p1'), cost('p2'), cost('p3'), cost('p6'), cost('p8')]).toEqual([0, 0, 0.4, 0, 0]);
    expect(cost('p4')).toBeCloseTo(0.7);
    expect(totalOf(PLAN, ALL).cost).toBeCloseTo(1.1);
    expect(paidParts(PLAN, ALL).map((p) => p.id)).toEqual(['p3', 'p4']);
    expect(totalOf(PLAN, { ...ALL, voice: 'account' }).more).toBe(true);
  });
  it('leaves out what cannot be made here, and says why', () => {
    expect(willMake(PLAN, NONE).map((p) => p.id)).toEqual(['p1', 'p2', 'p5']);
    expect(quoteOf(PLAN.parts[2]!, NONE).cannot).toBe('No video model is connected.');
    expect(quoteOf({ ...PLAN.parts[3]!, real: false }, NONE)).toEqual({ how: 'Built and filmed in 3D', cost: 0 });
    expect(quoteOf({ ...PLAN.parts[3]!, seconds: 20 }, ALL).cannot).toContain('longer than any model follows');
  });
  it('reads as rows, footage together', () => {
    expect(rowsOf(PLAN, ALL).map((r) => r.name)).toEqual(['p1', '2 shots', 'p3, 5 s', 'p4', 'A song', 'Your words, read', '1 sound']);
  });
  it('becomes a film with a card for each shot to make, kept in its file, and each part takes its place', () => {
    let cut = planCut(PLAN, willMake(PLAN, ALL));
    cut = parseCut(writeCut(cut));
    expect(cut.shots.map((s) => [s.clip || s.card, s.in, s.out, s.making])).toEqual([['#112233', 0, 2, undefined], ['a.mp4', 1, 4, undefined], ['#1c1c20', 0, 5, 'p3'], ['#1c1c20', 0, 10, 'p4'], ['b.mp4', 0, 4, undefined]]);
    // Four seconds came for the five wanted.
    cut = putShot(cut, PLAN.parts[2]!, 'waves.mp4', 4);
    expect(cut.shots[2]).toEqual({ id: cut.shots[2]!.id, clip: 'waves.mp4', in: 0, out: 4, title: '' });
    // One whose card was taken out of the film leaves it alone.
    expect(putShot(withoutCards(cut, ['p4']), PLAN.parts[3]!, 'x.mp4', 10).shots.map((s) => s.clip)).toEqual(['', 'a.mp4', 'waves.mp4', 'b.mp4']);
    cut = putMusic(putSound(cut, PLAN.parts[6]!, 'said.wav', 1.5), 'song.wav', true);
    expect(cut.sounds).toEqual([{ id: 'a1', clip: 'said.wav', at: 3, in: 0, out: 1.5, volume: 1 }]);
    expect(cut.music).toEqual({ clip: 'song.wav', volume: 0.3, fadeOut: 2 });
  });
  it('knows what is unfinished, and what there was before', () => {
    expect(unfinished({ ...PLAN, parts: [part({ id: 'a', kind: 'new', state: 'failed' }), part({ id: 'b', kind: 'new', state: 'failed', out: true }), part({ id: 'c', kind: 'new', state: 'made' }), part({ id: 'd', kind: 'new', state: 'making' })] }).map((p) => p.id)).toEqual(['a', 'd']);
    expect([beforeOf(null), beforeOf('{"version":1,"shots":[]}')]).toEqual([null, null]);
    expect(beforeOf('{"shots":[{"clip":"a.mp4","in":0,"out":2}]}')).toContain('a.mp4');
  });
});
