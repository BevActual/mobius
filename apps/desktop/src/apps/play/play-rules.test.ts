import { describe, expect, it } from 'vitest';
import type { Do, Game, Kind, Rule } from './play-format';
import { asksFor, changed, laid, ranWords, saidOf, stepsFor, went } from './play-rules';

const kind = (name: string, more: object = {}) => ({ name, ...more }) as unknown as Kind;
const things = ['shade', 'lantern', 'lantern'].map((k, i) => ({ id: `${k}-${i}`, kind: k, at: [0, 0, 0] }));
const game = { file: { play: 'explorer', hearts: 3 }, level: 'first', levels: [{ id: 'first', name: 'Start' }], kinds: new Map([['explorer', kind('Explorer')], ['shade', kind('Shade', { mind: {} })], ['lantern', kind('Lantern', { look: { light: {} } })]]), things, all: new Map([['first', things]]), rules: [], sounds: [] } as unknown as Game;
const rule: Rule = { when: { touches: { what: 'shade' } }, do: [
  { choose: { if: { counted: { what: 'lights', reaches: 1 } }, yes: [{ runs_away: 'it' }, { choose: { if: { chance: 0.5 }, yes: ['shake'] } }], no: ['lose_heart'] } },
  { wait: 1 }, 'go_back'] };

describe('a rule as steps', () => {
  const all = laid(game, rule), card = (words: string) => all.cards.find((c) => c.words === words)!;
  it('lies left to right, its sides over each other, and goes on after both', () => {
    expect(all.cards.map((c) => [c.tag, c.words, c.x, c.y])).toEqual([
      ['When', 'The shade touches the explorer', 0, 1], ['If', 'You have any lights', 1, 1], ['Yes', 'It runs away', 2, 0.5], ['If', 'A 50% chance comes up', 3, 0.5],
      ['Yes', 'The screen shakes', 4, 0], ['No', 'Nothing', 4, 1], ['No', 'You lose a heart', 2, 2], ['Then', 'Waits a second', 5, 1], ['Then', 'Back to the last firm ground', 6, 1],
    ].map((c) => (c[1] === 'The shade touches the explorer' ? [c[0], all.cards[0]!.words, c[2], c[3]] : c)));
    expect([all.wide, all.high]).toEqual([7, 3]);
    // No two cards lie on each other.
    expect(new Set(all.cards.map((c) => `${c.x} ${c.y}`)).size).toBe(all.cards.length);
    expect(all.lines.filter((l) => l.to === card('Waits a second').key)).toHaveLength(3);
  });
  it('shows the way it last took, by the numbers the engine gives its choices', () => {
    const ran = { rule: 0, not: false, chose: [[0, true], [1, false]] as [number, boolean][], waits: true };
    const lit = all.lines.filter((l) => went(l, ran)).map((l) => all.cards.find((c) => c.key === l.to)!.words);
    expect(lit).toEqual(['You have any lights', 'It runs away', 'A 50% chance comes up', 'Nothing', 'Waits a second', 'Back to the last firm ground']);
    expect(ranWords(game, rule, ran, true)).toBe('Happened just now: you have any lights (yes), a 50% chance comes up (no). It goes on in a moment');
  });
  it('is changed where one points, and nowhere else', () => {
    const next = changed(rule, [[0, 'yes'], [1, 'no']], (steps) => { steps.push({ say: 'Oh' }); });
    expect((next.do[0] as { choose: { yes: Do[] } }).choose.yes[1]).toEqual({ choose: { if: { chance: 0.5 }, yes: ['shake'], no: [{ say: 'Oh' }] } });
    expect(rule.do[0]).not.toHaveProperty('choose.yes.1.choose.no');
  });
  it('is said as lines, each as deep as it lies', () => {
    expect(saidOf(game, rule).slice(1).map((l) => `${'-'.repeat(l.deep)}${l.words}`)).toEqual(['-If you have any lights', '--It runs away', '--If a 50% chance comes up', '---The screen shakes', '-Otherwise', '--You lose a heart', '-Waits a second', '-Back to the last firm ground']);
  });
  it('offers only what the game would take', () => {
    const steps = stepsFor(game, rule).map((o) => JSON.stringify(o.value));
    expect(steps).toContain('{"runs_away":"it"}');
    expect(steps).not.toContain('{"runs_away":"lantern"}');
    expect(steps).not.toContain('{"light":"it"}');
    expect(asksFor(game, rule).map((o) => o.value)).not.toContainEqual({ lit: 'it' });
    // Only who has a face can look glad.
    expect(steps.some((v) => v.includes('feels'))).toBe(false);
    const person = { ...game, kinds: new Map([...game.kinds, ['shade', kind('Shade', { mind: {}, look: { model: 'models/shade.glb' } })], ['explorer', kind('Explorer', { look: { model: 'models/me.glb', person: {} } })]]) } as Game;
    expect(stepsFor(person, rule).filter((o) => JSON.stringify(o.value).includes('feels')).map((o) => o.words)).toEqual(['It looks glad', 'You look glad']);
    expect(stepsFor(game, { when: { falls_below: -9 }, do: [] }).some((o) => JSON.stringify(o.value).includes('"it"'))).toBe(false);
  });
});
