import { describe, expect, it } from 'vitest';
import { parseDesign, type DesignDoc } from './design-format';
import { changesSummary, versionChanges, versionLabel } from './design-versions';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const frame = (id: string, children: unknown[], fill = '#ffffff') => ({ id, name: id, w: 100, h: 100, fill, children });
const rect = (id: string, x = 0) => ({ id, type: 'rect', x, y: 0, w: 10, h: 10, fill: '#000000' });

describe('version history', () => {
  it('says what restoring a version would bring back, take away and change', () => {
    const now = read({ version: 1, frames: [frame('a', [rect('r1'), rect('r2', 20), rect('new')]), frame('extra', [rect('x')])] });
    const then = read({ version: 1, frames: [frame('a', [rect('r1'), rect('r2', 40), rect('old')], '#eeeeee'), frame('gone', [rect('g'), rect('h')])] });
    const c = versionChanges(now, then);
    expect(c).toEqual({ frames: { added: 1, removed: 1 }, layers: { added: 1, removed: 1, changed: 2 } });
    expect(changesSummary(c)).toBe('1 frame comes back, 1 frame goes, 1 layer comes back, 1 layer goes, 2 layers change');
    expect(changesSummary(versionChanges(now, now))).toBe('The same as the design now');
  });

  it('calls a version by its name, else by where it came from', () => {
    expect(versionLabel({ name: 'Before the redesign', source: 'kept' })).toBe('Before the redesign');
    expect(versionLabel({ source: 'kept' })).toBe('Autosaved');
    expect(versionLabel({ source: 'checkpoint' })).toBe('Before Mobius changed it');
  });
});
