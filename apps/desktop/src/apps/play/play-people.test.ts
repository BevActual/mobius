import { describe, expect, it } from 'vitest';
import { changeKind } from './play-format';
import { fileOf, isNow, unmade, type MadePerson } from './play-people';

const ana = { sex: 0, age: 30, hair: { style: 'bob' } };
const texts = (look: object) => ({ 'game.json': '{}', 'kinds/ana.json': JSON.stringify({ version: 1, name: 'Ana', mind: { does: 'stand' }, look }), 'kinds/rock.json': '{"version":1,"name":"Rock"}' });

describe('people of a game', () => {
  it('have a model named after who they are', () => {
    expect(fileOf(ana)).toBe(fileOf(JSON.parse(JSON.stringify(ana))));
    expect(fileOf(ana)).not.toBe(fileOf({ ...ana, age: 31 }));
    expect(fileOf(ana)).toMatch(/^models\/person-[a-z0-9]+\.glb$/);
  });
  it('are made when they are written, and again when they are written anew', () => {
    expect(unmade(texts({ person: ana }))).toEqual(['ana']);
    const made = texts({ person: ana, model: fileOf(ana) });
    expect(unmade(made)).toEqual([]);
    expect(unmade({ ...made, ...changeKind(made, 'ana', (k) => { k.look!.person = { ...ana, age: 70 }; }) })).toEqual(['ana']);
  });
  it('stay what else they are', () => {
    const made: MadePerson = { file: fileOf(ana), bytes: new Uint8Array(), look: { person: ana, model: fileOf(ana), moves: { walk: 1.4 } }, body: { as: 'stays', solid: [] }, reach: 0.4 };
    const now = JSON.parse(isNow(texts({ person: ana, stiff: true }), 'ana', made)['kinds/ana.json']!) as Record<string, unknown>;
    expect(now).toMatchObject({ name: 'Ana', mind: { does: 'stand' }, look: { stiff: true, model: fileOf(ana), moves: { walk: 1.4 } }, body: { as: 'stays', solid: [] } });
  });
});
