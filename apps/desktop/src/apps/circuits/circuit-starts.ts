/** What a new circuit can start from. Each is run by a test (circuit-starts.test.ts) and by the solver's own. */
import { freshId, writeCircuit, type Circuit, type Part, type Turn, type Vec2 } from './circuit-format';

type Put = [id: string, kind: string, x: number, y: number, turn?: Turn, more?: Partial<Part>];
function circuit(parts: readonly Put[], joints: Record<string, Vec2>, wires: readonly string[]): Circuit {
  return {
    parts: parts.map(([id, kind, x, y, turn = 0, more = {}]) => ({ id, kind, at: [x, y] as Vec2, turn, ...more })),
    joints: Object.entries(joints).map(([id, at]) => ({ id, at })),
    // "R1.2 D1.A": from one end to the other, through as many joints as are named.
    wires: wires.flatMap((run) => { const ends = run.split(' '); return ends.slice(1).map((to, i) => ({ from: ends[i]!, to })); }).reduce<Circuit['wires']>((all, w) => [...all, { id: freshId(all.map((x) => x.id), 'w'), ...w }], []),
    rest: {},
  };
}
export interface CircuitStart { id: string; name: string; circuit: Circuit }

const POWER = { value: 5, name: 'Power' };

export const CIRCUIT_STARTS: readonly CircuitStart[] = [
  { id: 'blinker', name: 'Blinker', circuit: circuit([
    ['J1', 'supply', 0, 8, 0, POWER], ['U1', 'timer', 20, 12, 0, { name: 'Timer' }],
    ['R1', 'resistor', 7, 4, 90, { value: 10_000 }], ['R2', 'resistor', 7, 11, 90, { value: 68_000 }], ['R3', 'resistor', 30, 10, 0, { value: 330 }],
    ['C1', 'electrolytic', 7, 17, 90, { value: 0.000_01 }], ['C2', 'capacitor', 29, 19, 90, { value: 1e-8 }], ['C3', 'capacitor', 34, 4, 90, { value: 1e-7 }],
    ['D1', 'led', 35, 13, 90, { color: 'red', name: 'Light' }],
    ['GND1', 'ground', 0, 13], ['GND2', 'ground', 7, 21], ['GND3', 'ground', 20, 21], ['GND4', 'ground', 29, 22], ['GND5', 'ground', 35, 17], ['GND6', 'ground', 34, 7],
  ], { j1: [7, 0], j2: [18, 0], j3: [22, 0], j4: [7, 8], j5: [7, 14], j6: [11, 14] }, [
    'J1.+ j1 j2 j3 C3.1', 'j1 R1.1', 'j2 U1.RST', 'j3 U1.VCC', 'C3.2 GND6.1', 'J1.- GND1.1', 'U1.GND GND3.1',
    'R1.2 j4 R2.1', 'j4 U1.DIS', 'R2.2 j5 C1.+', 'j5 j6 U1.THR', 'j6 U1.TRG', 'C1.- GND2.1',
    'U1.OUT R3.1', 'R3.2 D1.A', 'D1.K GND5.1', 'U1.CTL C2.1', 'C2.2 GND4.1',
  ]) },
  { id: 'button', name: 'Light with a button', circuit: circuit([
    ['J1', 'supply', 0, 6, 0, POWER], ['S1', 'button', 6, 0], ['R1', 'resistor', 13, 0, 0, { value: 330 }], ['D1', 'led', 18, 5, 90, { color: 'green', name: 'Light' }],
    ['GND1', 'ground', 0, 11], ['GND2', 'ground', 18, 11],
  ], {}, ['J1.+ S1.1', 'S1.2 R1.1', 'R1.2 D1.A', 'D1.K GND2.1', 'J1.- GND1.1']) },
  { id: 'night-light', name: 'Night light', circuit: circuit([
    ['J1', 'supply', 0, 9, 0, POWER], ['R1', 'resistor', 7, 4, 90, { value: 100_000 }], ['R2', 'light-sensor', 7, 17, 90, { name: 'Light sensor' }],
    ['R3', 'resistor', 14, 4, 90, { value: 220 }], ['D1', 'led', 14, 9, 90, { color: 'white', name: 'Light' }], ['Q1', 'npn', 13, 14],
    ['GND1', 'ground', 0, 14], ['GND2', 'ground', 7, 21], ['GND3', 'ground', 14, 18],
  ], { j1: [7, 0], j2: [7, 14] }, ['J1.+ j1 R3.1', 'j1 R1.1', 'R1.2 j2 R2.1', 'j2 Q1.B', 'R3.2 D1.A', 'D1.K Q1.C', 'Q1.E GND3.1', 'R2.2 GND2.1', 'J1.- GND1.1']) },
  { id: 'amplifier', name: 'Amplifier', circuit: circuit([
    ['V1', 'signal', 2, 11, 0, { value: 0.1, hz: 1000, offset: 0.4 }], ['U1', 'opamp', 12, 6], ['R1', 'resistor', 2, 5, 0, { value: 1000 }], ['R2', 'resistor', 12, -3, 0, { value: 10_000 }],
    ['R3', 'resistor', 20, 9, 90, { value: 10_000 }], ['J1', 'supply', 28, 9, 0, { value: 9, name: 'Power' }],
    ['N1', 'label', 12, 1, 0, { net: '9V' }], ['N2', 'label', 28, 4, 0, { net: '9V' }],
    ['GND1', 'ground', 2, 16], ['GND2', 'ground', -2, 7], ['GND3', 'ground', 12, 11], ['GND4', 'ground', 20, 13], ['GND5', 'ground', 28, 14],
  ], { j1: [7, 5], j2: [17, 6] }, ['V1.+ U1.+', 'V1.- GND1.1', 'R1.2 j1 U1.-', 'R1.1 GND2.1', 'j1 R2.1', 'U1.OUT j2 R2.2', 'j2 R3.1', 'R3.2 GND4.1', 'N1.1 U1.V+', 'U1.V- GND3.1', 'N2.1 J1.+', 'J1.- GND5.1']) },
];
export const startText = (s: CircuitStart): string => writeCircuit(s.circuit);
