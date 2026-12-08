import { describe, expect, it } from 'vitest';
import { flatten, freshName, geometryOf, hitObject, lookOf, newObject, parseScene, pickObject, starterScene, worldBox, writeScene, type SceneObject, type Vec3 } from './scene-format';
import { turnAbout, turnMatrix, turnOf } from './scene-turn';
import { cameraFrame, geometryKey, throughCamera, weldedNormals } from './scene-view';

const close = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.forEach((x, i) => expect(Math.abs(x - b[i]!)).toBeLessThan(eps));

describe('scene files', () => {
  it('reads back what it writes, and the starter is Blender’s cube, light and camera', () => {
    const doc = starterScene();
    const again = parseScene(writeScene(doc));
    expect(again).toEqual(doc);
    expect(again.objects.map((o) => o.kind)).toEqual(['cube', 'light', 'camera']);
    expect(again.camera).toBe('camera');
  });

  it('leaves out what it does not know and mends what is wrong', () => {
    const doc = parseScene(JSON.stringify({ objects: [
      { id: 'a', kind: 'teapot' },
      { id: 'b', kind: 'cube', at: [1, 'x', 3], material: { colour: 'red', metal: 4 } },
      { id: 'b', kind: 'light', light: { type: 'laser' } },
      { kind: 'mesh', mesh: { positions: [0, 0, 0, 1, 0, 0], indices: [0, 1] } },
    ], camera: 'b' }));
    expect(doc.objects.map((o) => o.kind)).toEqual(['cube', 'light']);
    expect(doc.objects[0]!.at).toEqual([1, 0, 3]);
    expect(doc.objects[0]!.material).toEqual({ colour: '#c8c8c8', metal: 1, rough: 0.5 });
    expect(doc.objects[1]!.id).not.toBe('b');
    expect(doc.objects[1]!.light?.type).toBe('sun');
    expect(doc.camera).toBeUndefined();
    expect(parseScene('not json').objects).toEqual([]);
  });

  it('numbers new names as Blender does', () => {
    const objects = [{ name: 'Cube' }, { name: 'Cube.001' }];
    expect(freshName(objects, 'Cube')).toBe('Cube.002');
    expect(freshName(objects, 'Cube.001')).toBe('Cube.002');
    expect(freshName(objects, 'Sphere')).toBe('Sphere');
    const made = newObject(starterScene().objects, 'cube', [0, 0, 1]);
    expect(made.name).toBe('Cube.001');
  });
});

describe('scene geometry', () => {
  it('makes a cube 2 m across, a plane flat on its floor, and boxes them in the world', () => {
    const cube = newObject([], 'cube', [0, 0, 1]);
    const g = geometryOf(cube)!;
    expect(g.indices.length).toBe(36);
    expect(worldBox(cube, g)).toEqual({ min: [-1, -1, 0], max: [1, 1, 2] });
    const plane = newObject([], 'plane');
    const pb = worldBox(plane, geometryOf(plane));
    expect(pb.min[2]).toBe(0);
    expect(pb.max[2]).toBe(0);
    const big: SceneObject = { ...cube, scale: [2, 1, 0.5] };
    expect(worldBox(big, g)).toEqual({ min: [-2, -1, 0.5], max: [2, 1, 1.5] });
  });

  it('finds the nearest object under a ray, and lights by a small ball', () => {
    const a = { ...newObject([], 'cube', [0, 0, 1]), id: 'a' };
    const b = { ...newObject([], 'sphere', [0, 5, 1]), id: 'b' };
    const ray = { o: [0, -10, 1] as Vec3, d: [0, 1, 0] as Vec3 };
    expect(hitObject(a, geometryOf(a), ray)).toBeCloseTo(9, 5);
    expect(pickObject([a, b], geometryOf, ray)?.id).toBe('a');
    expect(pickObject([{ ...a, hidden: true }, b], geometryOf, ray)?.id).toBe('b');
    const lamp = newObject([], 'light', [0, 0, 3]);
    expect(hitObject(lamp, null, { o: [0, -5, 3], d: [0, 1, 0] })).toBeCloseTo(5, 5);
    expect(hitObject(lamp, null, { o: [0, -5, 4], d: [0, 1, 0] })).toBeNull();
  });

  it('winds every shape’s triangles counter-clockwise from outside, so other apps see their fronts', () => {
    for (const kind of ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane'] as const) {
      for (const smooth of [false, true]) {
        const g = geometryOf({ ...newObject([], kind), smooth })!;
        const wound = flatten(g);
        // Each triangle's own normal (from its winding) agrees with the normals the shape gives its corners.
        for (let t = 0; t < g.indices.length; t += 3) {
          const i = g.indices[t]! * 3;
          const dot = wound.normals[t * 3]! * g.normals[i]! + wound.normals[t * 3 + 1]! * g.normals[i + 1]! + wound.normals[t * 3 + 2]! * g.normals[i + 2]!;
          expect(dot, `${kind} ${smooth ? 'smooth' : 'flat'} triangle ${t / 3}`).toBeGreaterThan(-0.01);
        }
      }
    }
  });

  it('shares one normal per corner for the chosen edge', () => {
    const g = geometryOf(newObject([], 'cube'))!;
    const n = weldedNormals(g);
    // Every corner of a cube points out along its diagonal.
    for (let i = 0; i < n.length; i += 3) close([Math.abs(n[i]!), Math.abs(n[i + 1]!), Math.abs(n[i + 2]!)], [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)]);
  });

  it('keys meshes by what they hold, so a scene read again keeps its buffers', () => {
    const m = (positions: number[]): SceneObject => ({ id: 'm', name: 'M', kind: 'mesh', at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], mesh: { positions, indices: [0, 1, 2] } });
    expect(geometryKey(m([0, 0, 0, 1, 0, 0, 0, 1, 0]))).toBe(geometryKey(m([0, 0, 0, 1, 0, 0, 0, 1, 0])));
    expect(geometryKey(m([0, 0, 0, 1, 0, 0, 0, 2, 0]))).not.toBe(geometryKey(m([0, 0, 0, 1, 0, 0, 0, 1, 0])));
    expect(geometryKey(newObject([], 'cube'))).toBe('cubef');
  });
});

describe('turning', () => {
  it('reads a turn back from its matrix', () => {
    for (const t of [[10, 20, 30], [-45, 80, 170], [0, 0, 0], [90, 0, -90]] as Vec3[]) close(turnOf(turnMatrix(t)), t, 1e-6);
  });

  it('turns about z by adding to z, and about x the way a matrix would', () => {
    expect(turnAbout([10, 20, 30], [0, 0, 1], 15)).toEqual([10, 20, 45]);
    close(turnAbout([0, 0, 0], [1, 0, 0], 30), [30, 0, 0]);
    // Turned 90° about z (its x axis to world y), then 90° about world x (y to z): its x axis ends up pointing up.
    const m = turnMatrix(turnAbout([0, 0, 90], [1, 0, 0], 90));
    close([m[0], m[3], m[6]], [0, 0, 1]);
  });
});

describe('cameras', () => {
  it('looks through a camera the way it points, and Blender’s starter camera looks at the cube', () => {
    const cam = starterScene().objects.find((o) => o.kind === 'camera')!;
    const d = lookOf(cam);
    const toCube = [-cam.at[0], -cam.at[1], 1 - cam.at[2]];
    const l = Math.hypot(...toCube);
    close(d, toCube.map((x) => x / l), 0.01);
    const c = throughCamera(cam);
    close(c.target.map((x, i) => x - d[i]! * c.dist), cam.at, 1e-9);
    // A 16:9 frame in a wide view: as tall as the view, and the view as tall as the frame's height takes in.
    const wide = cameraFrame(50, 2000, 900);
    expect(wide.frame.h).toBe(900);
    expect(wide.frame.w).toBeCloseTo(1600, 6);
    expect(wide.fov).toBeCloseTo(2 * Math.atan((18 / 50) * (900 / 1600)), 6);
    // In a narrow view the frame is as wide as the view, with room above and below.
    const narrow = cameraFrame(50, 400, 800);
    expect(narrow.frame.w).toBe(400);
    expect(narrow.frame.y).toBeCloseTo((800 - 225) / 2, 6);
  });
});
