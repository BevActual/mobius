// The explorer you play in Lantern Island: 3D's own character (Add, Character), with its bones and five moves done on
// the spot, as one model. Run from the repository after `npm ci`:
//
//   node crates/mobius-play/maker/explorer.mjs
//
// 3D's export writes one animation of a whole scene, and a game needs each move by its name, so the moves are put in here.
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const src = path.join(root, 'apps/desktop/src');
const out = path.join(root, 'crates/mobius-play/world/games/lantern-island/models/explorer.glb');
const FPS = 30;
/** Each move's name in the game: 3D's move, and its seconds from and to. Rising and dropping are held out of the jump. */
const MOVES = { stand: ['stand', 0, 3.6], run: ['run', 0, 0.66], rise: ['jump', 0.4, 0.56], drop: ['jump', 0.62, 0.8], cheer: ['dance', 0, 4] };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'play-explorer-'));
const file = path.join(tmp, 'scene.mjs');
await build({ stdin: { contents: ["export { newFigure } from './scene-figure'", "export { toGlb, toGl, m3ToQuat } from './scene-gltf'", "export { poseOf, skeleton, BONE_ON } from './scene-character'"].join(';'), resolveDir: src, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'error' });
const { newFigure, toGlb, toGl, m3ToQuat, poseOf, skeleton, BONE_ON } = await import(pathToFileURL(file));

const figure = newFigure([]);
const glb = Buffer.from(toGlb({ version: 1, world: { colour: '#ffffff', strength: 1 }, objects: figure.objects, characters: [figure.character] }, undefined, 'Explorer'));
fs.rmSync(tmp, { recursive: true });
const textLength = glb.readUInt32LE(12);
const json = JSON.parse(glb.subarray(20, 20 + textLength).toString());
const bin = [glb.subarray(28 + textLength)];
let offset = bin[0].length;
const data = (values, type) => {
  const wide = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type], bytes = Buffer.from(new Float32Array(values).buffer);
  json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length });
  json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5126, count: values.length / wide, type, ...(type === 'SCALAR' ? { min: [Math.min(...values)], max: [Math.max(...values)] } : {}) });
  bin.push(bytes);
  offset += bytes.length;
  return json.accessors.length - 1;
};

// A bone's place and turn from the bone it hangs on, in glTF's y-up.
const mul = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));
const flip = (m) => [0, 3, 6, 1, 4, 7, 2, 5, 8].map((k) => m[k]);
const C = [1, 0, 0, 0, 0, 1, 0, -1, 0];
const hung = (bones) => bones.map((b, i) => {
  const on = bones[BONE_ON[i]], back = on && flip(on.turn);
  const d = on ? [0, 1, 2].map((k) => b.p[k] - on.p[k]) : b.p, turn = back ? mul(back, b.turn) : b.turn;
  return { t: toGl(back ? [0, 1, 2].map((r) => back[r * 3] * d[0] + back[r * 3 + 1] * d[1] + back[r * 3 + 2] * d[2]) : d), r: m3ToQuat(mul(mul(C, turn), flip(C))) };
});
const joints = json.skins[0].joints;
json.animations = Object.entries(MOVES).map(([name, [move, from, to]]) => {
  const count = Math.max(2, Math.round((to - from) * FPS) + 1), times = Array.from({ length: count }, (_, i) => (i / (count - 1)) * (to - from));
  const moving = { ...figure.character, moves: [{ move, start: 0, end: 1e6 }] };
  const frames = times.map((t) => {
    const pose = poseOf(moving, from + t, 1);
    // The engine lifts it when it jumps.
    if (move === 'jump') pose.lift = 0;
    return hung(skeleton(moving, pose, { at: [0, 0, 0], turn: 0 }).bones);
  });
  const input = data(times, 'SCALAR'), samplers = [], channels = [];
  const add = (node, path, values, type) => { samplers.push({ input, output: data(values, type), interpolation: 'LINEAR' }); channels.push({ sampler: samplers.length - 1, target: { node, path } }); };
  joints.forEach((node, b) => {
    if (BONE_ON[b] < 0) add(node, 'translation', frames.flatMap((f) => f[b].t), 'VEC3');
    let last = null;
    add(node, 'rotation', frames.flatMap((f) => { let q = f[b].r; if (last && q.reduce((n, v, i) => n + v * last[i], 0) < 0) q = q.map((v) => -v); last = q; return q; }), 'VEC4');
  });
  return { name, samplers, channels };
});
json.buffers = [{ byteLength: offset }];

let text = Buffer.from(JSON.stringify(json));
text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(20), mid = Buffer.alloc(8);
head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + offset, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
mid.writeUInt32LE(offset, 0); mid.writeUInt32LE(0x004e4942, 4);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([head, text, mid, ...bin]));
console.log(`${path.relative(root, out)}: ${Math.round(fs.statSync(out).size / 1024)} KB, ${json.meshes.length} meshes, moves ${json.animations.map((a) => a.name).join(', ')}`);
