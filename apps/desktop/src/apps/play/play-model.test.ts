import { describe, expect, it } from 'vitest';
import { newObject, parseScene, writeScene, type SceneDoc } from '../3d/scene-format';
import { fromGltf, readGltfFile } from '../3d/scene-gltf';
import { sceneGlb } from '../3d/scene-give';
import { canBePlayed, freeName, readGame, type Game } from './play-format';
import { modelKind } from './play-model';

const game = (): Game => readGame({ 'game.json': '{"version":1,"name":"Isle","play":"fox","start":[0,0,0]}', 'rules.json': '{"rules":[]}', 'kinds/fox.json': '{"version":1,"name":"Fox","look":{"objects":[]}}' }, []) as Game;
const scene = (objects: SceneDoc['objects']): SceneDoc => ({ ...parseScene(writeScene({ version: 1, objects } as unknown as SceneDoc)) });
const box = (at: [number, number, number], scale: [number, number, number]) => ({ ...newObject([], 'cube'), at, scale });

describe('a model in a game', () => {
  it('stands on the ground, is solid as it looks, and looks the way the game does', async () => {
    const glb = await sceneGlb('', scene([box([0, -2, 3], [0.5, 1, 1])]), 'Old Tower', undefined, {});
    const got = modelKind(game(), 'Old Tower', glb, ['models/old-tower.glb']);
    expect([got.kind, got.file, got.said]).toEqual(['old-tower-2', 'models/old-tower-2.glb', null]);
    const kind = JSON.parse(got.patch['kinds/old-tower-2.json']!) as { body: { as: string; solid: { mesh: { positions: number[] } }[] } };
    const p = kind.body.solid[0]!.mesh.positions, side = (k: number) => { const v = p.filter((_, i) => i % 3 === k); return [Math.min(...v), Math.max(...v)]; };
    // Two metres along 3D's front is two metres ahead.
    expect([side(0), side(1), side(2)]).toEqual([[1, 3], [-0.5, 0.5], [0, 2]]);
    const [o] = fromGltf(got.bytes).objects;
    expect(o!.at[2]).toBeCloseTo(1);
  });
  it('comes in at a size one can meet', async () => {
    const got = modelKind(game(), 'Chair', await sceneGlb('', scene([box([0, 0, 90], [40, 40, 90])]), 'Chair', undefined, {}), []);
    expect(got.said).toContain('180 m');
    expect(fromGltf(got.bytes).objects[0]!.scale).toBeDefined();
    expect(readGltfFile(got.bytes).buffers[0]!.length).toBeGreaterThan(0);
  });
  it('says what it cannot be', () => {
    expect(() => modelKind(game(), 'x', new TextEncoder().encode('not a model at all, this'), [])).toThrow('.glb');
    expect(freeName('Élan & Co', () => false)).toBe('elan-co');
  });
  it('can be played when it can walk', () => {
    const g = game();
    expect(canBePlayed({ ...g, kinds: new Map([...g.kinds, ['a', { name: 'A', look: { moves: { idle: 0, walk: 1.4 } } }]]) }, 'a')).toBe(true);
    expect(canBePlayed({ ...g, kinds: new Map([...g.kinds, ['a', { name: 'A', look: { moves: { spin: 0 } } }]]) }, 'a')).toBe(false);
  });
});
