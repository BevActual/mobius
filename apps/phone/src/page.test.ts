import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { freeFrom, weekOf } from './calendar';
import { wavOf } from './capture';
import { whenOf } from './here';
import { tooOld } from './keep';
import { phoneName, readCode, relaysFor } from './link';
import { unquoted } from './mail';
import { columns } from './notes';
import { NoteWords, plain } from './words';

const key = '5ab1'.repeat(16);
describe('the phone page', () => {
  it('reads a code from Settings, and nothing else', () => {
    const code = (over: Record<string, string> = {}) => `https://mobiusworkspace.com/phone/#${new URLSearchParams({ c: key, w: '0123456789ab', r: 'https://relay.example/', ...over }).toString()}`;
    expect(readCode(code())).toEqual({ computer: key, code: '0123456789ab', relay: 'https://relay.example/' });
    for (const bad of ['', 'https://example.com', code({ c: 'x' }), code({ w: '' }), code({ r: 'javascript:alert(1)' }), code({ r: 'http://relay.example/' }), code({ r: 'nope' })]) expect(readCode(bad)).toBeNull();
  });

  it('calls through every relay of ours once one moves, and a person’s own relay alone', () => {
    const ours = ['https://old.example', 'https://new.example'];
    expect(relaysFor('https://old.example./', ours)).toEqual(['https://old.example./', 'https://new.example']);
    expect(relaysFor('https://new.example/', ours)).toEqual(['https://new.example/', 'https://old.example']);
    expect(relaysFor('https://home.example/', ours)).toEqual(['https://home.example/']);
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

describe('the apps on the phone', () => {
  it('keeps the copy small: the newest pages, and none from over a month ago', () => {
    const day = 86_400_000;
    expect(tooOld([{ key: 'a', at: 100 * day }, { key: 'b', at: 60 * day }, { key: 'c', at: 99 * day }, { key: 'd', at: 98 * day }], 100 * day, 2)).toEqual(['d', 'b']);
  });

  it('knows a week, and when a day is free', () => {
    expect([weekOf('2026-12-31', 1), weekOf('2026-12-31', 0), weekOf('2027-01-03', 1)]).toEqual(['2026-12-28', '2026-12-27', '2026-12-28']);
    const now = new Date(2026, 11, 31, 9, 0), at = (end: string) => ({ end: `2026-12-31T${end}` });
    expect(freeFrom([at('14:00'), at('16:30')], '2026-12-31', now)).toMatch(/^Free from (4:30|16:30)$/);
    expect([freeFrom([], '2026-12-31', now), freeFrom([at('08:00')], '2026-12-31', now), freeFrom([], '2026-12-30', now)]).toEqual(['Nothing planned', '', '']);
  });

  it('parts what an email says from what it quotes', () => {
    expect(unquoted('Yes.\n\nOn Wed, Dec 30, Ana <a@example.com> wrote:\n> Hi\n> there')).toEqual({ now: 'Yes.', before: 'On Wed, Dec 30, Ana <a@example.com> wrote:\n> Hi\n> there' });
    expect(unquoted('On the road again.\nBack Monday.').before).toBe('');
  });

  it('puts notes in two columns that end near each other', () => {
    const card = (path: string, n: number) => ({ path, title: path, lines: Array.from({ length: n }, () => ({ kind: 'text' as const, text: 'x' })), more: 0, picture: null, locked: false, at: 0 });
    expect(columns([card('a', 9), card('b', 1), card('c', 1), card('d', 1)]).map((c) => c.map((x) => x.path))).toEqual([['a'], ['b', 'c', 'd']]);
  });

  it('shows a note with its boxes, each on its own line of the note', () => {
    const html = renderToStaticMarkup(NoteWords({ text: '---\nkind: x\n---\n# Trip\n\n- [ ] **Blue** bag\n- [x] Map\n1. First\n\n<script>x</script>', onTick: () => undefined, picture: () => null }));
    expect(html).toContain('<h1>Trip</h1>');
    expect(html.match(/aria-checked="(true|false)"/g)).toEqual(['aria-checked="false"', 'aria-checked="true"']);
    expect(html).toContain('&lt;script&gt;');
    expect(plain('**Blue** [bag](x.md)')).toBe('Blue bag');
  });

  it('dates by how long ago', () => {
    const now = new Date(2026, 11, 31, 21, 0);
    expect([whenOf(new Date(2026, 11, 29, 9).getTime(), now), whenOf(new Date(2026, 11, 3, 9).getTime(), now)]).toEqual([new Date(2026, 11, 29).toLocaleDateString(undefined, { weekday: 'short' }), new Date(2026, 11, 3).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })]);
  });
});
