import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { posedScene } from './scene-anim';
import { parseScene, writeScene } from './scene-format';
import { NEW_PERSON, STARTERS, WORN, setPart, startFrom } from './scene-people';
import { blinkAt, faceNow, lookAt, mouthAt, readTalk, saidAt, sayLong, withWords, type HeldLook } from './scene-speech';

beforeAll(() => { for (const name of ['body', 'face', 'shapes', 'grows', ...Object.keys(WORN)]) { const b = readFileSync(new URL(`../../assets/people/${name}.bin`, import.meta.url)); setPart(name, b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer); } });
const most = (words: string, name: string, from = 0, to = 1) => { let m = 0; for (let t = from; t <= to; t += 0.005) m = Math.max(m, mouthAt(words, t).shape.get(name) ?? 0); return m; };
describe('a face that talks', () => {
  it('closes its lips for m, b and p, rounds them for oo, and opens for ah', () => {
    expect(most('mama', 'lip_pressor_l')).toBeGreaterThan(0.35); expect(most('mama', 'jaw_drop')).toBeGreaterThan(0.25);
    expect(most('see', 'lip_pressor_l')).toBe(0); expect(most('see', 'lip_stretcher_l')).toBeGreaterThan(0.3);
    expect(most('you', 'lip_pucker_l')).toBeGreaterThan(0.5); expect(most('father', 'jaw_drop')).toBeGreaterThan(most('tea', 'jaw_drop') * 2);
    // While the lips are shut for the second m, the jaw is nearly up.
    let shut = 0, jaw = 1; for (let t = 0.3; t < 0.7; t += 0.005) { const { shape } = mouthAt('mama', t); if ((shape.get('lip_pressor_l') ?? 0) > shut) { shut = shape.get('lip_pressor_l')!; jaw = shape.get('jaw_drop') ?? 0; } } expect(jaw).toBeLessThan(0.1);
  });
  it('takes about as long as people do, and goes smoothly from sound to sound', () => {
    const words = 'The quick brown fox jumps over the lazy dog, and then it sleeps.'; expect(sayLong(words)).toBeGreaterThan(3); expect(sayLong(words)).toBeLessThan(5.5);
    const frames = Math.round(sayLong(words) * 30); let jump = 0; for (let f = 1; f <= frames; f++) { const a = mouthAt(words, (f - 1) / frames).shape, b = mouthAt(words, f / frames).shape; for (const k of new Set([...a.keys(), ...b.keys()])) jump = Math.max(jump, Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0))); } expect(jump).toBeLessThan(0.45);
    expect(mouthAt(words, -0.2).shape.size + mouthAt(words, 1.2).shape.size).toBe(0);
  });
  it('comes over to an expression before its frame, keeps it, and blinks now and then', () => {
    const looks: HeldLook[] = [{ frame: 30, look: { smile: 0.8 } }, { frame: 90, look: { 'smile:l': 0.2, browsUp: 1 } }];
    expect(lookAt(looks, {}, 10, 30)).toEqual({}); expect(lookAt(looks, {}, 30, 30)).toEqual({ smile: 0.8 }); expect(lookAt(looks, {}, 60, 30)).toEqual({ smile: 0.8 });
    const mid = lookAt(looks, {}, 85, 30); expect(mid['smile:r']).toBeLessThan(0.8); expect(mid['smile:r']).toBeGreaterThan(0); expect(mid.smile).toBeUndefined();
    let blinks = 0, was = 0; for (let t = 0; t < 60; t += 1 / 30) { const b = blinkAt(t, 3); if (b > 0.5 && was <= 0.5) blinks++; was = b; } expect(blinks).toBeGreaterThan(12); expect(blinks).toBeLessThan(20);
    expect(faceNow({ looks, lively: false }, {}, 60, 30, 1).moves.get('lip_corner_puller_l')).toBe(0.8);
  });
  it('is read from a few words, one line after another', () => {
    const t = readTalk({ says: ['Hello there.', { words: 'How are you?', start: 100 }, { words: ' ' }, 7], looks: [{ frame: 10, look: 'smile' }, { look: 'sad' }] }, 30, 10000);
    expect(t.says!.map((s) => s.start)).toEqual([1, 100]); expect(t.says![0]!.end).toBeGreaterThan(15); expect(t.looks).toHaveLength(1); expect(t.looks![0]!.look.squint).toBe(0.3); expect(readTalk({}, 30, 100)).toEqual({});
  });
  it('waits its turn when a line is put between others', () => {
    const line = (words: string, start: number, end: number) => ({ words, start, end }), all = [line('One', 1, 20), line('New', 10, 40), line('Two', 30, 50), line('Far', 90, 99)];
    expect(withWords(all, 1).map((s) => [s.start, s.end])).toEqual([[1, 20], [21, 51], [52, 72], [90, 99]]); expect(all[2]!.start).toBe(30);
    expect([saidAt(all, 5), saidAt(all, 70), saidAt(all, 90)]).toEqual([0, -1, 3]);
  });
  it('moves a lifelike person’s jaw and teeth in the scene, and is kept in its file', () => {
    const person = startFrom(NEW_PERSON, STARTERS[1]!.person);
    const text = JSON.stringify({ mobius: 'scene', version: 1, objects: [], animation: { start: 1, end: 60, fps: 24 }, characters: [{ name: 'Sam', at: [0, 0, 0], person, moves: [], says: [{ words: 'Father', start: 5, end: 25, much: 1.2 }], looks: [{ frame: 50, look: 'smile' }], lively: false }] });
    const doc = parseScene(text), kept = JSON.parse(writeScene(doc)).characters[0]; expect(kept).toMatchObject({ says: [{ words: 'Father', start: 5, end: 25, much: 1.2 }], looks: [{ frame: 50 }], lively: false });
    const at = (frame: number) => new Map(posedScene(doc, frame).objects.filter((o) => o.person).map((o) => [o.person!.part, o.mesh!.positions])), rest = at(1), wide = at(11), smiling = at(55);
    const most = (a: Map<string, number[]>, part: string) => { const P = a.get(part)!, Q = rest.get(part)!; expect(P.length).toBe(Q.length); return P.reduce((m, v, i) => Math.max(m, Math.abs(v - Q[i]!)), 0); };
    for (const part of ['face', 'mouth']) { expect(most(wide, part), part).toBeGreaterThan(0.003); expect(most(wide, part), part).toBeLessThan(0.05); }
    expect(most(smiling, 'face')).toBeGreaterThan(0.003);
  });
});
