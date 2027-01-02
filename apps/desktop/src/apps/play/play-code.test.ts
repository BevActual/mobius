import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Do } from './play-format';
import { codeOf, pieces, SAYS, stepsOf } from './play-code';

const STEPS: Do[] = [{ speaks: { who: 'it', words: 'It’s \\ me' } }, { speaks: { who: 'you', words: 'Oh' } }, { light: 'it' }, { count: 'keys' }, { choose: { if: { counted: { what: 'keys', reaches: 3 } }, yes: [{ take: { what: 'keys', how_many: 3 } }, { say: 'It’s “open”\n\\o/ it\'s' }], no: [{ choose: { if: { lit: 'it' }, yes: ['shake'], no: [] } }, { wait: 1.5 }] } },
  { choose: { if: { chance: 0.25 }, yes: [], no: ['win'] } }, { choose: { if: { hearts_left: 1 }, yes: [{ runs_away: 'it' }], no: [] } }, { choose: { if: { all_lit: 'lamp' }, yes: [{ go_to: 'snow' }, { vanish: 'gate' }, { dark: 'lamp' }, { play: 'chime' }], no: [] } },
  'go_back', 'back_to_start', 'keep', 'lose_heart', 'gain_heart'];

describe('a rule as code', () => {
  it('is steps again, word for word', () => {
    expect(stepsOf(codeOf(STEPS))).toEqual(STEPS);
    expect(codeOf(STEPS.slice(2, 5))).toBe("light(it);\nadd('keys');\nif (count('keys') >= 3) {\n  take('keys', 3);\n  say('It’s “open”\\n\\\\o/ it\\'s');\n} else {\n  if (isLit(it)) {\n    shake();\n  }\n  wait(1.5);\n}\n");
  });
  it('stays code where it says more, and while it is half written', () => {
    for (const code of ['let a = 1', 'light(you)', '// why\nshake()', 'shake(', "say('a' + 1)", 'if (hearts() < 2) { shake() }', "add('keys', 2)", 'wait()', "say('a", 'light(it', 'if (isLit(it)) shake()']) expect(stepsOf(code), code).toBeNull();
    expect(stepsOf('shake()\nwin()')).toEqual(['shake', 'win']);
    expect(stepsOf('')).toEqual([]);
  });
  it('is colored without losing a letter', () => {
    const text = 'for (const x of all("a")) { /* so\n */ put(x, {x: 1.5}); } // é §\n`a ${b}` \'open';
    expect(pieces(text).map((p) => p.text).join('')).toBe(text);
    expect(pieces('for (let i = it) play(2)').filter((p) => p.look).map((p) => p.look)).toEqual(['kw', 'kw', 'it', 'fn', 'num']);
  });
  it('writes what comes and what is hurt, and reads it again', () => {
    const steps = [{ hurt: 'it' }, { make: { what: 'coin', at: 'it' } }, { make: { what: 'slime', at: 'gate', most: 8 } }] satisfies Do[];
    expect(stepsOf(codeOf(steps))).toEqual(steps);
    const moods: Do[] = ['it', 'you', 'guard'].map((who) => ({ feels: { who, mood: 'angry' } }));
    expect(codeOf(moods)).toBe("feel(it, 'angry');\nfeel(you, 'angry');\nfeel('guard', 'angry');\n");
    expect(stepsOf(codeOf(moods))).toEqual(moods);
    expect(stepsOf("if (howMany('slime') < 8) { make('coin', it); }")).toBeNull();
  });
  it('shows words the engine has, all of them', () => {
    const engine = [...readFileSync(fileURLToPath(new URL('../../../../../crates/mobius-play/world/src/code/mod.rs', import.meta.url)), 'utf8').matchAll(/\("(\w+)", Word::/g)].map((m) => m[1]!);
    const shown = new Set(SAYS.flatMap((s) => s.all.map(([c]) => /^\w+/.exec(c)![0])));
    expect([...shown].filter((w) => w !== 'it' && w !== 'you' && !engine.includes(w))).toEqual([]);
    expect(engine.filter((w) => !shown.has(w) && w !== 'exists')).toEqual([]);
  });
});
