import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePart, writePart, type Part, type Shape } from './cad-format';
import { applyExprs, resolveParams } from './cad-params';

/** A case for a circuit board as the host makes it (crates/mobius-workspace/src/cad_case.rs keeps this file up to date). */
const text = readFileSync(new URL('../../../../../crates/mobius-workspace/src/testdata/boards/busy-case.json', import.meta.url), 'utf8');
const read = (t: string): Part => { const got = parsePart(t); if ('problem' in got) throw new Error(got.problem); return got.part; };
const named = (p: Part, name: string): Shape => p.shapes.find((s) => s.name === name)!;

describe('a case for a circuit board', () => {
  it('reads and writes whole, and its sums come to the numbers it has', () => {
    const part = read(text);
    expect(part.shapes).toHaveLength((JSON.parse(text) as { shapes: unknown[] }).shapes.length);
    expect(resolveParams(part.params!).problems).toEqual({});
    const again = structuredClone(part);
    expect(applyExprs(again.shapes, again.params!)).toEqual([]);
    expect(writePart(again)).toBe(writePart(part));
    expect(read(writePart(part))).toEqual(part);
    expect(part.components!.filter((c) => c.fit).map((c) => c.id)).toEqual(['board', 'parts']);
  });

  it('takes thicker walls outward: the board keeps its room and the lid still covers it', () => {
    const part = read(text), was = read(text);
    part.params!.find((p) => p.name === 'wall')!.expr = '3';
    applyExprs(part.shapes, part.params!);
    expect(named(part, 'Inside').size).toEqual(named(was, 'Inside').size);
    expect(named(part, 'Outside').size![0]).toBe(named(was, 'Outside').size![0] + 2);
    expect(named(part, 'Plate').size!.slice(0, 2)).toEqual(named(part, 'Outside').size!.slice(0, 2));
    expect(named(part, 'Lip').size).toEqual(named(was, 'Lip').size);
  });
});
