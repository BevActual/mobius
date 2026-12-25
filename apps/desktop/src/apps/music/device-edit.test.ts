import { describe, expect, it } from 'vitest';
import { addPart, connect, disconnect, removePart, renamePart, setControl, setSetting } from './device-edit';
import { parseDevice, type Device } from './device-format';

const base = (): Device => {
  const r = parseDevice({ name: 'Echo', parts: [{ id: 'in', kind: 'input' }, { id: 'echo', kind: 'delay' }, { id: 'out', kind: 'output' }], cables: [['in', 'echo'], ['echo', 'out']], controls: [{ label: 'Time', part: 'echo', param: 'time' }] });
  if (!('device' in r)) throw new Error(r.error);
  return r.device;
};
const ok = (r: { device: Device } | { error: string }) => { if ('error' in r) throw new Error(r.error); return r.device; };

describe('editing a device in the Workbench', () => {
  it('adds a part of a kind with its settings at their start, named after its kind', () => {
    const r = addPart(base(), 'filter');
    expect(r.id).toBe('filter');
    expect(ok(r).parts.at(-1)).toMatchObject({ id: 'filter', kind: 'filter', type: 'lowpass', cutoff: 1000 });
    expect(addPart(ok(r), 'filter').id).toBe('filter2');
    expect(addPart(base(), 'input')).toHaveProperty('error');
  });

  it('wires a part in, into a named input, or onto a setting; a loop needs a delay', () => {
    let d = ok(addPart(base(), 'filter'));
    d = ok(connect(d, 'echo', { part: 'filter', port: 'in' }));
    expect(d.cables).toContainEqual(['echo', 'filter']);
    d = ok(addPart(d, 'mix'));
    d = ok(connect(d, 'filter', { part: 'mix', port: 'wet' }));
    expect(d.cables).toContainEqual(['filter', 'mix.wet']);
    d = ok(addPart(d, 'lfo'));
    d = ok(connect(d, 'lfo', { part: 'filter', param: 'cutoff' }));
    expect(d.cables).toContainEqual(['lfo', 'filter.cutoff']);
    // An LFO only moves settings; a loop without a delay is refused with why.
    expect(connect(d, 'lfo', { part: 'mix', port: 'dry' })).toHaveProperty('error');
    const g = ok(addPart(d, 'gain'));
    const looped = ok(connect(g, 'filter', { part: 'gain' }));
    expect((connect(looped, 'gain', { part: 'filter' }) as { error: string }).error).toMatch(/loop with no delay/);
    expect(ok(connect(looped, 'gain', { part: 'echo' })).cables).toContainEqual(['gain', 'echo']);
  });

  it('takes out a cable, or a part with its cables and knobs; never the input or output', () => {
    const d = base();
    expect(ok(disconnect(d, 0)).cables).toEqual([['echo', 'out']]);
    const r = ok(removePart(d, 'echo'));
    expect([r.parts.map((p) => p.id), r.cables, r.controls]).toEqual([['in', 'out'], [], []]);
    expect(removePart(d, 'in')).toHaveProperty('error');
  });

  it('changes settings in range, renames parts with their cables, and chooses the knobs on the track', () => {
    const d = base();
    expect(ok(setSetting(d, 'echo', 'time', 99)).parts[1]!.time).toBe(4);
    expect(setSetting(d, 'echo', 'nope', 1)).toHaveProperty('error');
    const f = ok(addPart(d, 'filter'));
    expect(ok(setSetting(f, 'filter', 'type', 'highpass')).parts.at(-1)!.type).toBe('highpass');
    expect(setSetting(f, 'filter', 'type', 'wobbly')).toHaveProperty('error');
    const named = ok(renamePart(d, 'echo', 'Tape Echo'));
    expect([named.parts[1]!.id, named.cables, named.controls[0]!.part]).toEqual(['tape-echo', [['in', 'tape-echo'], ['tape-echo', 'out']], 'tape-echo']);
    expect(renamePart(d, 'echo', 'out')).toHaveProperty('error');
    expect(renamePart(d, 'echo', '9')).toHaveProperty('error');
    const off = ok(setControl(d, 'echo', 'time', false));
    expect(off.controls).toEqual([]);
    expect(ok(setControl(off, 'echo', 'time', true)).controls).toEqual([{ label: 'Time', part: 'echo', param: 'time' }]);
  });
});
