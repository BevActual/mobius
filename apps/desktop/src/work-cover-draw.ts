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
type Size = readonly [number, number];
const SIZE: Size = [480, 300];

/** Loaded once the covers are first needed: the drawing code of five apps, which Mobius's start does without. */
export async function drawCover(kind: CoverKind, path: string): Promise<string | null> {
  const got = await window.mobius[kind]?.read(path);
  if (!got || isNotesFailure(got)) return null;
  return drawn(kind, path, got.content);
}

/** `text` as the file's picture. `within`: what it becomes, whose edges it is drawn to, so it stays still as it grows. */
function drawn(kind: CoverKind, path: string, text: string, size = SIZE, within = text): Promise<string | null> {
  if (kind === 'designs') return design(path, text, size);
  if (kind === 'boards') return board(path, text, size, within);
  if (kind === 'cad') return part(path, text, size);
  if (kind === 'circuits') return circuit(text, size);
  return scene(path, text, size, within);
}

/** Pictures big enough for a film, and the most of one file. */
const FILM_SIZE: Size = [1120, 760];
const MOST_STAGES = 12;

/**
 * A file's pictures as it grew (The making of), from what it held at each point. What it first held is built up one
 * thing at a time, in the order the file keeps them.
 */
export async function drawGrowth(kind: CoverKind, path: string, steps: readonly { whenMs: number; content: string }[]): Promise<{ when: number; image: HTMLImageElement }[]> {
  const last = steps.at(-1);
  if (!last) return [];
  const each = steps.length <= 6 ? steps : steps.filter((_, i) => i % Math.ceil(steps.length / 6) === 0 || i === steps.length - 1);
  const stages = [...builtUp(kind, each[0]!.content, MOST_STAGES - each.length).map((content) => ({ whenMs: each[0]!.whenMs, content })), ...each];
  const out: { when: number; image: HTMLImageElement }[] = [];
  let had = '';
  for (const s of stages) {
    const url = await drawn(kind, path, s.content, FILM_SIZE, last.content).catch(() => null);
    if (!url || url === had) continue;
    had = url;
    const img = await image(url);
    if (img) out.push({ when: s.whenMs, image: img });
  }
  return out;
}

/** The file with its first thing, its first few, and so on, short of all of them. */
function builtUp(kind: CoverKind, text: string, most: number): string[] {
  let raw: { frames?: { children?: unknown[] }[]; items?: unknown[]; objects?: { kind?: string; hidden?: boolean }[] };
  try { raw = JSON.parse(text) as typeof raw; } catch { return []; }
  const aside = (o: { kind?: string }) => o.kind === 'camera' || o.kind === 'light';
  const frame = kind === 'designs' ? raw.frames?.find((f) => (f.children?.length ?? 0) > 0) : undefined;
  const many = kind === 'designs' ? frame?.children?.length ?? 0 : kind === 'boards' ? raw.items?.length ?? 0 : kind === 'scene' ? raw.objects?.filter((o) => !aside(o)).length ?? 0 : 0;
  const stages = Math.min(many - 1, most);
  return Array.from({ length: Math.max(0, stages) }, (_, i) => {
    const n = Math.max(1, Math.round(((i + 1) * many) / (stages + 1)));
    let seen = 0;
    return JSON.stringify(kind === 'designs' ? { ...raw, frames: [{ ...frame, children: frame!.children!.slice(0, n) }] }
      : kind === 'boards' ? { ...raw, items: raw.items!.slice(0, n) }
      : { ...raw, objects: raw.objects!.map((o) => (aside(o) || ++seen <= n ? o : { ...o, hidden: true })) });
  });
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
async function design(path: string, text: string, size: Size): Promise<string | null> {
  const read = parseDesign(text);
  if ('error' in read) return null;
  const frame = read.doc.frames.find((f) => f.children.length > 0);
  if (!frame) return null;
  const pictures = await loadPictures(await used('designs', path, frame.children.flatMap((n) => (n.type === 'image' && n.src ? [n.src] : []))));
  const scale = Math.min(size[0] / frame.w, size[1] / frame.h);
  return picture(drawFrame(read.doc, frame, scale, getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif', pictures));
}

/** A board from edge to edge of what is on it. */
async function board(path: string, text: string, size: Size, within: string): Promise<string | null> {
  const read = parseBoard(text);
  if ('error' in read) return null;
  const whole = within === text ? read : parseBoard(within);
  const pictures = await used('boards', path, read.board.items.flatMap((i) => (i.type === 'image' ? [i.src] : [])));
  return drawing(boardSvg(read.board, new Map(Object.entries(pictures)), 24, 'error' in whole ? read.board : whole.board), size);
}

/** A circuit as it is printed. */
async function circuit(text: string, size: Size): Promise<string | null> {
  const read = parseCircuit(text);
  return 'problem' in read || !read.circuit.parts.length ? null : drawing(circuitSvg(read.circuit), size);
}

/** A picture made of lines, at the size asked for. */
async function drawing(svg: string | null, size: Size): Promise<string | null> {
  const img = svg && await image(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  if (!img) return null;
  const scale = Math.min(size[0] / img.width, size[1] / img.height, 2);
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
async function part(path: string, text: string, size: Size): Promise<string | null> {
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
    const cam = framing(mesh.min, mesh.max, VIEWS['3d'], size[0] / size[1], 0.5);
    view.draw({ ...cam, dist: cam.dist * 0.92 }, [size[0], size[1]]);
    return picture(canvas);
  } finally { view.dispose(); giveBack(canvas); }
}

/** A scene through its own camera, lit; from its corner when it has none. */
async function scene(path: string, text: string, most: Size, within: string): Promise<string | null> {
  const doc = parseScene(text);
  const thingsOf = (d: typeof doc) => d.objects.filter((o) => !o.hidden && o.kind !== 'camera' && o.kind !== 'light');
  const things = thingsOf(doc);
  if (!things.length) return null;
  const textures = await used('scene', path, things.flatMap((o) => (o.material?.texture ? [o.material.texture] : [])));
  const loaded = new Map<string, HTMLImageElement>();
  for (const [name, url] of Object.entries(textures)) { const img = await image(url); if (img) loaded.set(name, img); }
  const geometry = geometryCache(shapeOf);
  const own = doc.objects.find((o) => o.id === doc.camera) ?? doc.objects.find((o) => o.kind === 'camera');
  const size: [number, number] = [most[0], Math.round((most[0] * PICTURE[1]) / PICTURE[0])];
  const boxes = (within === text ? things : thingsOf(parseScene(within))).map((o) => worldBox(o, geometry(o)));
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
