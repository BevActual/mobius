import { describe, expect, it } from 'vitest';
import type { VideoFollower } from '@mobius/shared';
import { cannotFollow, followerKey, secondsWords } from './scene-finish';

const grok: VideoFollower = { gateway: 'xai', gatewayName: 'xAI', model: 'grok-imagine-video', label: 'Grok Imagine', longest: 8.7, second: 0.08, pictures: 0 };

describe('Finish this shot', () => {
  it('says why a model cannot follow a film, and nothing when it can', () => {
    expect(cannotFollow(grok, 4)).toBeNull();
    expect(cannotFollow(grok, 8.7)).toBeNull();
    expect(cannotFollow(grok, 0.5)).toContain('shorter than a second');
    expect(cannotFollow(grok, 10)).toBe('Grok Imagine follows up to 8.7 s, and this animation is 10 s. Make it shorter, or choose another below.');
  });
  it('writes seconds plainly, and tells one service’s model from another’s', () => {
    expect(secondsWords(4)).toBe('4 s');
    expect(secondsWords(95 / 24)).toBe('4 s');
    expect(secondsWords(8.72)).toBe('8.7 s');
    expect(followerKey(grok)).toBe('xai|grok-imagine-video');
  });
});
