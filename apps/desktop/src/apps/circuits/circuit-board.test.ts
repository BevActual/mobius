import { describe, expect, it } from 'vitest';
import type { CircuitBoardLook } from '@mobius/shared';
import { bands, roomOf, strings, turned } from './CircuitBoard';
import { parseCircuit, writeCircuit, type Circuit } from './circuit-format';
import { rename } from './circuit-route';

type Placed = CircuitBoardLook['parts'][number];
const pad = (x: number, net: string | null, name: string) => ({ at: [x, 0], size: [1, 1.4], round: false, drill: 0, net, name }) as Placed['pads'][number];
const placed = (id: string, at: [number, number], nets: [string | null, string | null], turn: Placed['turn'] = 0): Placed => ({ id, at, turn, package: '0805', words: '0805', flat: true, round: false, body: [[-1, -0.6], [1, 0.6]], packages: [], pads: [pad(-1, nets[0], '1'), pad(1, nets[1], '2')], print: [], marks: 0, title: null });

describe('a circuit’s board', () => {
  it('turns places clockwise and knows a part’s room as it stands', () => {
    expect([0, 90, 180, 270].map((t) => turned([2, 1], t).map((n) => n + 0))).toEqual([[2, 1], [-1, 2], [-2, -1], [1, -2]]);
    expect(roomOf(placed('R1', [10, 5], [null, null]))).toEqual([[8.5, 4.3], [11.5, 5.7]]);
    expect(roomOf(placed('R1', [10, 5], [null, null], 90))).toEqual([[9.3, 3.5], [10.7, 6.5]]);
  });

  it('strings a held part to the nearest pad of each of its wires', () => {
    const held = placed('R1', [0, 0], ['A', 'B']);
    const look = { parts: [held, placed('R2', [10, 0], ['B', null]), placed('R3', [20, 0], ['B', 'C'])] } as unknown as CircuitBoardLook;
    expect(strings(look, held)).toEqual([[[1, 0], [9, 0]]]);
  });

  it('rings a resistor as its value is read', () => {
    const rings = (value: number) => bands({ id: 'R1', kind: 'resistor', at: [0, 0], turn: 0, value });
    expect(rings(4700)).toEqual(['#e3c02c', '#7e4aa0', '#c8372d', '#c9a23a']);
    expect(rings(330).slice(0, 3)).toEqual(['#e07b28', '#e07b28', '#7a4a23']);
    expect(rings(0)).toHaveLength(1);
  });

  it('keeps its board through a save and gives a renamed part its place', () => {
    const c: Circuit = { parts: [{ id: 'R1', kind: 'resistor', at: [0, 0], turn: 0 }], joints: [], wires: [], rest: { board: { size: [30, 20], parts: [{ id: 'R1', at: [5, 5], turn: 90 }], tracks: [{ net: 'R1.2', side: 'front', width: 0.3, points: [[1, 1], [2, 1]] }], vias: [{ net: 'R1.1', at: [3, 3] }] } } };
    const back = parseCircuit(writeCircuit(c));
    expect('circuit' in back && back.circuit).toEqual(c);
    expect(rename(c, 'R1', 'R9')).toBe(true);
    expect(c.rest.board).toMatchObject({ parts: [{ id: 'R9', at: [5, 5] }], tracks: [{ net: 'R9.2' }], vias: [{ net: 'R9.1' }] });
  });
});
