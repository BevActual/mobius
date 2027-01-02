import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { apply, paper, partsOf, readGame, type Texts } from './play-format';
import { anotherMade, asUsual, madeReach, newMade, setMade, settingWords } from './play-make';
import { MAKERS } from './play-makers';
import { colourPart, madeOf, reach } from './play-own';
import { SURFACES } from './play-surfaces';

const GAME: Texts = {
  'game.json': '{"version":1,"name":"Yard","play":"you","start":[0,0,0]}', 'rules.json': '{"version":1,"rules":[]}',
  'kinds/you.json': '{"version":1,"name":"You","look":{"model":"models/you.glb"}}', 'squares/0_0.json': '{"version":1,"things":[]}',
};
const game = (t: Texts) => { const g = readGame(t, ['models/you.glb']); if ('problem' in g) throw new Error(g.problem); return g; };
const made = (t: Texts) => (JSON.parse(t['kinds/barrel.json']!) as { look: { made: { what: string; another: number; set?: object; of?: Record<string, object> } } }).look.made;

describe('things made by rule', () => {
  const first = newMade(GAME, game(GAME), 'barrel', [3, 2, 0], Math.PI, 7), now = apply(GAME, first.patch);
  it('puts one in as a kind of its own that says only what it is', () => {
    expect(JSON.parse(now['kinds/barrel.json']!)).toEqual({ version: 1, name: 'Barrel', look: { made: { what: 'barrel', another: 7 } }, body: { as: 'falls', kg: 30 } });
    const g = game(now), t = g.things.find((x) => x.id === first.id)!;
    expect([t.kind, t.at, t.turn]).toEqual(['barrel', [3, 2, 0], [0, 0, 90]]);
    expect(newMade(now, g, 'barrel', null).kind).toBe('barrel-2');
  });
  it('writes only what is set otherwise than usual, and never past its ends', () => {
    const high = apply(now, setMade(now, 'barrel', 'high', 1.2)), over = apply(high, setMade(high, 'barrel', 'hoops', 99)), back = apply(over, setMade(over, 'barrel', 'high', 0.85));
    expect(made(high).set).toEqual({ high: 1.2 });
    expect(made(over).set).toEqual({ high: 1.2, hoops: 8 });
    expect(made(back).set).toEqual({ hoops: 8 });
    expect(made(apply(back, asUsual(back, 'barrel'))).set).toBeUndefined();
    expect(made(apply(now, anotherMade(now, 'barrel', 8))).another).toBe(8);
  });
  it('has its parts made of something else, and keeps the rest of them', () => {
    expect(partsOf(game(now), 'barrel').map((p) => [p.name, p.madeOf])).toEqual([['Wood', 'worn-table'], ['Hoops', 'rust']]);
    const oak = apply(now, paper(now, 'barrel', 'Wood', { madeOf: 'oak' })), dull = apply(oak, paper(oak, 'barrel', 'Hoops', { bumps: 0.5 }));
    expect(made(dull).of).toEqual({ wood: { made_of: 'oak' }, hoops: { made_of: 'rust', shine: 1.3, tint: '#8a8078', bumps: 0.5 } });
    const plain = apply(oak, paper(oak, 'barrel', 'Wood', { picture: null })), red = apply(plain, colourPart(plain, 'barrel', 'Wood', '#aa2222'));
    expect(made(red).of!.wood).toEqual({ colour: '#aa2222' });
    const own = apply(oak, madeOf(oak, 'barrel', 'Wood', { id: 'oak-2', metres: 1, recipe: '{}', was: 'oak' }));
    expect(made(own).of!.wood).toEqual({ made_of: 'oak-2' });
  });
  it('knows how far one reaches, and says its settings in words', () => {
    const fence = newMade(GAME, game(GAME), 'fence', null), g = game(apply(GAME, fence.patch));
    expect([madeReach(g.kinds.get('fence')), reach(g.kinds.get('fence'))]).toEqual([1.2, 1.2]);
    const s = (maker: string, id: string) => MAKERS.find((m) => m.id === maker)!.set.find((x) => x.id === id)!;
    expect([settingWords(s('barrel', 'high'), 0.85), settingWords(s('fence', 'long'), 2.4), settingWords(s('table', 'thick'), 0.035), settingWords(s('chair', 'lean'), 8), settingWords(s('barrel', 'worn'), 0.35)]).toEqual(['85 cm', '2.4 m', '3.5 cm', '8°', '35%']);
  });
  it('is told to Mobius with all there is to set, and has a picture', () => {
    const guide = readFileSync(new URL('../../../../../docs/agent/play.md', import.meta.url), 'utf8');
    for (const m of MAKERS) {
      const line = guide.split('\n').find((l) => l.startsWith(`  \`${m.id}\`: `)) ?? '';
      for (const s of m.set) expect(line, m.id).toContain(`${s.id} ${s.from}-${s.to} (${s.is})`);
      for (const p of m.parts) expect(line, m.id).toContain(p.id);
      expect(existsSync(new URL(`../../assets/makers/${m.id}.webp`, import.meta.url)), m.id).toBe(true);
    }
  });
  it('is made of surfaces that there are, and usual within its ends', () => {
    for (const m of MAKERS) {
      for (const p of m.parts) expect(SURFACES.some((x) => x.id === p.is.made_of), `${m.id} ${p.id}`).toBe(true);
      for (const s of m.set) expect(s.is >= s.from && s.is <= s.to, `${m.id} ${s.id}`).toBe(true);
      for (const id of [m.high, m.wide, m.long]) if (id) expect(m.set.some((s) => s.id === id)).toBe(true);
    }
  });
});
