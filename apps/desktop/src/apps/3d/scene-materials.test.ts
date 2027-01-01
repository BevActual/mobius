import { describe, expect, it } from 'vitest';
import { sizeOf, sizeWords, sized, stageOf } from './scene-materials';

describe('Scene’s panel for what is chosen', () => {
  it('says a small size in centimeters and a larger one in meters', () => {
    expect(sizeWords({ min: [0, 0, 0], max: [0.12, 0.12, 0.18] })).toBe('12 × 12 × 18 cm');
    expect(sizeWords({ min: [-1, -1, 0], max: [1, 1, 0.5] })).toBe('2 × 2 × 0.5 m');
  });
  it('sizes an object with its proportions kept', () => {
    expect(sizeOf({ scale: [2, 2, 2] })).toBeCloseTo(2);
    expect(sized({ scale: [1, 2, 4] }, 4)).toEqual([2, 4, 8]);
    expect(sized({ scale: [0, 1, 1] }, 2)).toEqual([0, 2, 2]);
  });
  it('knows the color behind the view, as the view draws it, and whether words on it are dark', () => {
    expect(stageOf(null).light).toBe(false);
    expect(stageOf({ colour: '#30343c', strength: 1 })).toEqual({ colour: 'rgb(51 54 61)', light: false });
    expect(stageOf({ colour: '#ffffff', strength: 2 }).light).toBe(true);
  });
});
