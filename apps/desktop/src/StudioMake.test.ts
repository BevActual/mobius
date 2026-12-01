import { describe, expect, it } from 'vitest';
import { newestFirst, songTimeWords } from './StudioMake';

describe('newestFirst', () => {
  it('lists later takes of the same words first', () => {
    expect(newestFirst(['Samples/Made/rain 2.wav', 'Samples/Made/kick.wav', 'Samples/Made/rain.wav', 'Samples/Made/rain 10.wav'])).toEqual(['Samples/Made/kick.wav', 'Samples/Made/rain 10.wav', 'Samples/Made/rain 2.wav', 'Samples/Made/rain.wav']);
  });
});

describe('songTimeWords', () => {
  it('says the tempo, key and signature a loop is made in', () => {
    expect(songTimeWords({ tempo: 92.4, key: 'F# minor', signature: [6, 8] })).toBe('92 BPM, F# minor, 6/8');
  });
});
