import { describe, expect, it } from 'vitest';
import { keptLine, siteName, wants } from './site-permissions';

describe('site permission wording', () => {
  it('names what a site wants in one plain sentence ending', () => {
    expect(wants(['camera'])).toBe('use your camera');
    expect(wants(['camera', 'microphone'])).toBe('use your camera and microphone');
    expect(wants(['camera', 'microphone', 'screen'])).toBe('use your camera, microphone and screen');
    expect(wants(['notifications'])).toBe('show notifications');
    expect(wants(['location', 'notifications'])).toBe('use your location and show notifications');
  });

  it('shows the site by its host, keeping a port', () => {
    expect(siteName('https://meet.example.com')).toBe('meet.example.com');
    expect(siteName('http://127.0.0.1:8080')).toBe('127.0.0.1:8080');
    expect(siteName('not a url')).toBe('not a url');
  });

  it('sums up a site kept choices in a fixed order', () => {
    expect(keptLine({ location: false, camera: true })).toBe('Camera allowed · Location blocked');
    expect(keptLine({})).toBe('');
  });
});
