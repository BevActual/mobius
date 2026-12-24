import { isNotesFailure } from '@mobius/shared';
import type { CoverKind } from './work-cover';
import { parseBoard } from './board-format';
import { boardSvg } from './canvas-export';
import { parsePart, readMesh, type Vec3 } from './cad-format';
import { lookOfComponent } from './cad-assembly';
import { FOV, PartView, VIEWS, framing, hex } from './cad-view';
import { parseCircuit } from './circuit-format';
import { circuitSvg } from './circuit-picture';
import { drawFrame, loadPictures } from './design-export';
import { parseDesign } from './design-format';
import { parseScene, worldBox } from './scene-format';
import { shapeOf } from './scene-modifiers';
import { PICTURE, SceneRenderer, cameraFrame, geometryCache, throughCamera } from './scene-view';

/** A cover's longest sides, twice what a tile shows it at. */
const SIZE: [number, number] = [480, 300];

/** Loaded once the covers are first needed: the drawing code of five apps, which Mobius's start does without. */
export async function drawCover(kind: CoverKind, path: string): Promise<string | null> {
  const got = await window.mobius[kind]?.read(path);
  if (!got || isNotesFailure(got)) return null;
  if (kind === 'designs') return design(path, got.content);
  if (kind === 'boards') return board(path, got.content);
  if (kind === 'cad') return part(path, got.content);
  if (kind === 'circuits') return circuit(got.content);
  return scene(path, got.content);
}

const picture = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/webp', 0.85);

/** The pictures a file uses, as data: addresses by the name the file knows them by; one that cannot be read is left out. */
async function used(kind: CoverKind, path: string, names: readonly string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of new Set(names)) {
    const got = await window.mobius[kind]?.asset?.(path, name).catch(() => null);
    if (got && !isNotesFailure(got)) out[name] = got.dataUrl;
  }
  return out;
}

const image = (src: string) => new Promise<HTMLImageElement | null>((done) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = () => done(null);
  img.src = src;
});

/** A design by its first frame with something in it. */
async function design(path: string, text: string): Promise<string | null> {
  const read = parseDesign(text);
  if ('error' in read) return null;
  const frame = read.doc.frames.find((f) => f.children.length > 0);
  if (!frame) return null;
  const pictures = await loadPictures(await used('designs', path, frame.children.flatMap((n) => (n.type === 'image' && n.src ? [n.src] : []))));
  const scale = Math.min(SIZE[0] / frame.w, SIZE[1] / frame.h);
  return picture(drawFrame(read.doc, frame, scale, getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif', pictures));
}

/** A board from edge to edge of what is on it. */
async function board(path: string, text: string): Promise<string | null> {
  const read = parseBoard(text);
  if ('error' in read) return null;
  const pictures = await used('boards', path, read.board.items.flatMap((i) => (i.type === 'image' ? [i.src] : [])));
  return drawing(boardSvg(read.board, new Map(Object.entries(pictures)), 24));
}

/** A circuit as it is printed. */
async function circuit(text: string): Promise<string | null> {
  const read = parseCircuit(text);
  return 'problem' in read || !read.circuit.parts.length ? null : drawing(circuitSvg(read.circuit));
}

/** A picture made of lines, at a cover's size. */
async function drawing(svg: string | null): Promise<string | null> {
  const img = svg && await image(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  if (!img) return null;
  const scale = Math.min(SIZE[0] / img.width, SIZE[1] / img.height, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return picture(canvas);
}

/** The window may hold only so many 3D pictures at once: each is given back as soon as it is drawn. */
function giveBack(canvas: HTMLCanvasElement) {
  (canvas.getContext('webgl2') ?? canvas.getContext('webgl'))?.getExtension('WEBGL_lose_context')?.loseContext();
}

/** A part from its corner, in its own color. */
async function part(path: string, text: string): Promise<string | null> {
  const read = parsePart(text);
  if ('problem' in read || !read.part.shapes.length) return null;
  const got = await window.mobius.cad?.mesh?.(text, path);
  if (!got || isNotesFailure(got)) return null;
  const mesh = readMesh(got);
  if (!mesh.triangles.length) return null;
  const canvas = document.createElement('canvas');
  const view = new PartView(canvas);
  try {
    const looks = new Map((mesh.components ?? [{ id: '' }]).map((c) => { const l = lookOfComponent(read.part, c.id); return [c.id, { ...l, colour: hex(l.colour) }]; }));
    view.looks = (id) => looks.get(id)!;
    view.section = read.part.section ?? null;
    view.setMesh(mesh);
    const cam = framing(mesh.min, mesh.max, VIEWS['3d'], SIZE[0] / SIZE[1], 0.5);
    view.draw({ ...cam, dist: cam.dist * 0.92 }, SIZE);
    return picture(canvas);
  } finally { view.dispose(); giveBack(canvas); }
}

/** A scene through its own camera, lit; from its corner when it has none. */
async function scene(path: string, text: string): Promise<string | null> {
  const doc = parseScene(text);
  const things = doc.objects.filter((o) => !o.hidden && o.kind !== 'camera' && o.kind !== 'light');
  if (!things.length) return null;
  const textures = await used('scene', path, things.flatMap((o) => (o.material?.texture ? [o.material.texture] : [])));
  const loaded = new Map<string, HTMLImageElement>();
  for (const [name, url] of Object.entries(textures)) { const img = await image(url); if (img) loaded.set(name, img); }
  const geometry = geometryCache(shapeOf);
  const own = doc.objects.find((o) => o.id === doc.camera) ?? doc.objects.find((o) => o.kind === 'camera');
  const size: [number, number] = [SIZE[0], Math.round((SIZE[0] * PICTURE[1]) / PICTURE[0])];
  const boxes = things.map((o) => worldBox(o, geometry(o)));
  const edge = (pick: (...of: number[]) => number, side: 'min' | 'max') => [0, 1, 2].map((k) => pick(...boxes.map((b) => b[side][k]!))) as Vec3;
  const cam = own ? throughCamera(own) : framing(edge(Math.min, 'min'), edge(Math.max, 'max'), VIEWS['3d'], size[0] / size[1], 0.5);
  const canvas = document.createElement('canvas');
  const view = new SceneRenderer(canvas);
  try {
    view.look = 'lit';
    view.clean = true;
    view.pictures = (ref) => loaded.get(ref) ?? null;
    view.draw(doc, geometry, cam, own ? cameraFrame(own.camera?.lens ?? 50, ...size).fov : FOV, size);
    return picture(canvas);
  } finally { view.dispose(); giveBack(canvas); }
}
