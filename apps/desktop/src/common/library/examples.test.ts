import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePart } from '../../apps/cad/cad-format';
import { EXAMPLES } from './examples';
import { parseEdits, writeEdits } from '../../apps/photo/photo-edit';
import { parseHome } from '../../apps/rooms/rooms-format';
import { parseScene, writeScene } from '../../apps/3d/scene-format';
import { parseSong } from '../../apps/music/song-format';

describe('The example each app opens', () => {
  it('is whole in the app that opens it', async () => {
    const scene = parseScene(await EXAMPLES.scene.content());
    expect(scene.objects.length).toBe(70);
    expect(scene.objects.every((o) => o.kind !== 'mesh' || o.mesh!.indices.length > 0)).toBe(true);
    const part = parsePart(await EXAMPLES.cad.content());
    expect('part' in part && part.part.shapes.length).toBeGreaterThan(10);
    const song = parseSong(await EXAMPLES.studio.content());
    expect('song' in song && song.song.tracks.map((t) => t.clips.length > 0)).toEqual(Array(10).fill(true));
    const home = parseHome(await EXAMPLES.rooms.content());
    expect('home' in home && home.home.furniture.length).toBe(43);
    const photo = readFileSync(new URL('../../examples/above-the-clouds.edits.json', import.meta.url), 'utf8');
    expect(parseEdits(writeEdits(parseEdits(photo))).adjustments.map((a) => a.name)).toEqual(['Light and color', 'Morning sun', 'Rock face', 'Sea of cloud', 'Edges']);
  });
  it('keeps the fine shape of small things when a scene is saved', async () => {
    const scene = parseScene(await EXAMPLES.scene.content());
    const ring = (s: typeof scene) => s.objects.find((o) => o.name === 'Focus ring')!.mesh!.positions;
    const was = ring(scene), kept = ring(parseScene(writeScene(scene)));
    expect(Math.max(...was.map((v, i) => Math.abs(v - kept[i]!)))).toBeLessThan(1e-6);
  });
});
