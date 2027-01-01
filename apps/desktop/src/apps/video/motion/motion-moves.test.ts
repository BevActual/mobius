import { describe, expect, it } from 'vitest';
import { applyPreset, defaultStage, newLayer, parseComposition, PRESETS, type Layer } from './motion-format';
import { bounceOf, clearMove, curveOf, LEAST_BOUNCE, limitsOf, moveOf, MOVES, moveWords, presence, retime, setBounce, setMove, type Phase } from './motion-moves';

const stage = defaultStage();
const layer = (kind: Layer['kind'] = 'text') => newLayer({ version: 1, stage, layers: [] }, kind, { x: 960, y: 500, w: 400, h: 200 });

describe('a move is read back from its keys', () => {
  for (const kind of ['text', 'rect', 'ellipse'] as const) {
    for (const phase of ['in', 'mid', 'out'] as Phase[]) {
      it(`${kind}, ${phase}: each one is itself again, and taking it away leaves the layer as it was`, () => {
        for (const { kind: move } of MOVES[phase]) {
          const l = layer(kind), was = structuredClone(l.props);
          setMove(stage, l, phase, move, 'left');
          const got = moveOf(l, phase);
          expect(got?.kind ?? 'none').toBe(move);
          if (move === 'slide' || move === 'drift') expect(got?.going).toBe('left');
          for (const other of (['in', 'mid', 'out'] as Phase[]).filter((p) => p !== phase)) expect(moveOf(l, other), `${move} read as ${other}`).toBeNull();
          clearMove(l, phase);
          expect(l.props).toEqual(was);
        }
      });
    }
  }
  it('knows the ready-made moves, and says them in words', () => {
    const words = PRESETS.map((p) => { const l = layer(); applyPreset(stage, l, p.id, p.id === 'fade-out' ? 3 : 1); const phase = p.id === 'fade-out' ? 'out' : 'in'; const m = moveOf(l, phase); return m && moveWords(phase, m); });
    expect(words).toEqual(['Fades in', 'Slides up', 'Slides down', 'Slides left', 'Slides right', 'Pops in', 'Spins in', 'Fades out']);
  });
});

describe('moves together', () => {
  it('coming in, moving and going out stand side by side, and one goes without the others', () => {
    const l = layer();
    setMove(stage, l, 'in', 'slide', 'up');
    setMove(stage, l, 'out', 'fade');
    setMove(stage, l, 'mid', 'drift', 'up');
    expect((['in', 'mid', 'out'] as Phase[]).map((p) => moveOf(l, p)?.kind)).toEqual(['slide', 'drift', 'fade']);
    setMove(stage, l, 'in', 'none');
    expect((['in', 'mid', 'out'] as Phase[]).map((p) => moveOf(l, p)?.kind)).toEqual([undefined, 'drift', 'fade']);
    setMove(stage, l, 'mid', 'none');
    expect(l.props.y).toBe(500);
    expect(moveOf(l, 'out')?.kind).toBe('fade');
  });
  it('a pop past its size then a spin out keep apart', () => {
    const l = layer();
    setMove(stage, l, 'in', 'pop');
    setMove(stage, l, 'out', 'spin');
    expect([moveOf(l, 'in')?.kind, moveOf(l, 'mid'), moveOf(l, 'out')?.kind]).toEqual(['pop', null, 'spin']);
  });
  it('is put at another time with its own keys, in the room the others leave', () => {
    const l = layer();
    setMove(stage, l, 'in', 'pop');
    setMove(stage, l, 'out', 'fade');
    retime(stage, l, 'in', 1, 1.4);
    expect(moveOf(l, 'in')).toMatchObject({ kind: 'pop', start: 1, len: 1.4 });
    expect((l.props.scale as { t: number }[]).map((k) => k.t)).toEqual([1, 2, 2.4]);
    expect(limitsOf(stage, l, 'in')).toEqual([0, 3.5]);
    expect(limitsOf(stage, l, 'out')).toEqual([2.4, 4]);
  });
});

it('keys that make no move we know stay as they are', () => {
  const got = parseComposition(JSON.stringify({ stage, layers: [{ id: 'a', kind: 'rect', name: 'A', props: { fill: [{ t: 0, v: '#ff0000' }, { t: 1, v: '#00ff00' }] } }] }));
  const l = 'comp' in got ? got.comp.layers[0]! : null;
  expect((['in', 'mid', 'out'] as Phase[]).map((p) => moveOf(l!, p))).toEqual([null, null, null]);
  const was = structuredClone(l);
  clearMove(l!, 'in');
  expect(l).toEqual(was);
});

it('a layer’s line is at the foot before it comes in and at rest after', () => {
  const l = layer();
  setMove(stage, l, 'in', 'pop');
  const at = presence(l);
  expect(at(0)).toBe(0);
  expect(at(0.5)).toBeGreaterThan(1);
  expect(at(2)).toBe(1);
});

describe('how far a pop bounces', () => {
  for (const phase of ['in', 'out'] as Phase[]) {
    it(`${phase}: is set and read back, keeps its time and size, and stays a pop`, () => {
      const l = layer('ellipse');
      setMove(stage, l, phase, 'pop');
      const was = moveOf(l, phase)!;
      for (const share of [0.4, 0.05, 0]) {
        setBounce(l, phase, share);
        expect(bounceOf(l, phase)).toBeCloseTo(Math.max(LEAST_BOUNCE, share), 2);
        expect(moveOf(l, phase)).toEqual(was);
      }
      // Its line passes its size by as much, and starts and ends where it should.
      setBounce(l, phase, 0.4);
      const at = curveOf(l, phase)!, all = Array.from({ length: 101 }, (_, i) => at(i / 100));
      expect(Math.max(...all)).toBeGreaterThan(1.3);
      expect([at(0), at(1)].map((v) => Math.round(v * 100) / 100)).toEqual(phase === 'in' ? [0, 1] : [1, 0]);
    });
  }
  it('a move that does not bounce has none to set', () => {
    const l = layer();
    setMove(stage, l, 'in', 'fade');
    const was = structuredClone(l.props);
    setBounce(l, 'in', 0.3);
    expect(bounceOf(l, 'in')).toBeNull();
    expect(l.props).toEqual(was);
  });
});
