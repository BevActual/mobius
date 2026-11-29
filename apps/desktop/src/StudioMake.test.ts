import { describe, expect, it } from 'vitest';
import { newestFirst } from './StudioMake';

describe('newestFirst', () => {
  it('lists later takes of the same words first', () => {
    expect(newestFirst(['Samples/Made/rain 2.wav', 'Samples/Made/kick.wav', 'Samples/Made/rain.wav', 'Samples/Made/rain 10.wav'])).toEqual(['Samples/Made/kick.wav', 'Samples/Made/rain 10.wav', 'Samples/Made/rain 2.wav', 'Samples/Made/rain.wav']);
  });
});
