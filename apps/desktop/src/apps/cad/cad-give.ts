import { isNotesFailure } from '@mobius/shared';
import { glbOf, type GlbMesh } from '../../common/between/glb';
import { fileNamed } from '../../common/between/handing';
import { lookOfComponent } from './cad-assembly';
import { parsePart, readMesh, writePart, type Part, type PartMesh } from './cad-format';
import { meshBuffers } from './cad-view';

/** A part's millimetres in metres. */
const METRES = 0.001;

/** A part as other 3D apps have it: in metres with y up, each piece of an assembly on its own, its sharp edges sharp. */
export function partGlb(part: Part, mesh: PartMesh, title: string): Uint8Array<ArrayBuffer> {
  const pieces = mesh.components?.filter((c) => c.count > 0) ?? [{ id: '', first: 0, count: mesh.triangles.length / 3 }];
  return glbOf(pieces.map((c): GlbMesh => {
    const { tris } = meshBuffers({ positions: mesh.positions, triangles: mesh.triangles.subarray(c.first * 3, (c.first + c.count) * 3) });
    const positions: number[] = [], normals: number[] = [], indices = new Uint32Array(tris.length / 6), had = new Map<string, number>();
    for (let i = 0; i < indices.length; i++) {
      const [x, y, z, nx, ny, nz] = tris.subarray(i * 6, i * 6 + 6) as unknown as [number, number, number, number, number, number];
      // One corner for all the triangles that are smooth together there, so the shape stays smooth and its edges sharp.
      const key = [x, y, z, nx, ny, nz].map((v) => Math.round(v * 1000)).join();
      let at = had.get(key);
      if (at === undefined) { at = had.size; had.set(key, at); positions.push(x * METRES, z * METRES, -y * METRES); normals.push(nx, nz, -ny); }
      indices[i] = at;
    }
    const look = lookOfComponent(part, c.id);
    return { name: part.components?.find((o) => o.id === c.id)?.name ?? title, positions: new Float32Array(positions), normals: new Float32Array(normals), indices, colour: look.colour, metal: look.metal, rough: look.rough };
  }));
}

/** The part as a shape for another app ("Use in…"), built from `text` by the engine: whole, also while it is cut away to look inside. */
export async function partShape(path: string, text: string, title: string): Promise<File> {
  const read = parsePart(text);
  if ('problem' in read) throw new Error(read.problem);
  const got = await window.mobius.cad?.mesh?.(read.part.section ? writePart({ ...read.part, section: undefined }) : text, path);
  if (!got || isNotesFailure(got)) throw new Error(got?.message || 'The part could not be built.');
  const mesh = readMesh(got);
  if (!mesh.triangles.length) throw new Error(`There is nothing in “${title}” yet.`);
  return new File([partGlb(read.part, mesh, title)], fileNamed(title, 'glb', 'Part'), { type: 'model/gltf-binary' });
}
