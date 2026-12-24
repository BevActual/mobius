import { describe, expect, it } from 'vitest';
import { wavOf } from './capture';
import { phoneName, readCode } from './link';

const key = '5ab1'.repeat(16);
describe('the phone page', () => {
  it('reads a code from Settings, and nothing else', () => {
    const code = (over: Record<string, string> = {}) => `https://mobiusworkspace.com/phone/#${new URLSearchParams({ c: key, w: '0123456789ab', r: 'https://relay.example/', ...over }).toString()}`;
    expect(readCode(code())).toEqual({ computer: key, code: '0123456789ab', relay: 'https://relay.example/' });
    for (const bad of ['', 'https://example.com', code({ c: 'x' }), code({ w: '' }), code({ r: 'javascript:alert(1)' }), code({ r: 'http://relay.example/' }), code({ r: 'nope' })]) expect(readCode(bad)).toBeNull();
  });

  it('names the phone in words', () => {
    expect(phoneName('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)')).toBe('iPhone');
    expect(phoneName('Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro) AppleWebKit')).toBe('Pixel 10 Pro');
    expect(phoneName('Mozilla/5.0 (Linux; Android 10; K)')).toBe('Android phone');
  });

  it('writes what the computer listens to: one channel, 16 bits, 16 kHz', async () => {
    const v = new DataView(await wavOf(new Float32Array([0, 1, -2])).arrayBuffer());
    expect([v.byteLength, v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true), v.getInt16(46, true), v.getInt16(48, true)]).toEqual([50, 1, 16000, 16, 32767, -32767]);
  });
});
