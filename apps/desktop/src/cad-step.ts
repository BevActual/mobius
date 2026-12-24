/** Bringing a STEP file in: its solids as a shape, or as the components of a machine, each where the file has it. */
import type { CadStepSolid } from '@mobius/shared';
import { freshComponent } from './cad-assembly';
import { plainName } from './cad-parts';
import { MAX_COMPONENTS, MAX_SHAPES, newShape, type Component, type Part, type Shape, type Vec3 } from './cad-format';

/** The furthest a shape can be put from the middle (cad-format's own limit). */
const FAR = 1000;
/** Solids of the same name share a color; the first is plain steel. */
const TONES = ['#c3c7cd', '#8fa3b8', '#c79a4b', '#6f7f8f', '#a98f7a', '#8fb0a0', '#5b6470', '#b7a7c9'];
const mm = (x: number): number => Math.round(x * 1e4) / 1e4;

/** The box round solids. */
export function stepBox(solids: readonly CadStepSolid[]): { min: Vec3; max: Vec3 } {
  const of = (pick: (s: CadStepSolid) => Vec3, best: (...n: number[]) => number) => [0, 1, 2].map((i) => solids.reduce((n, s) => best(n, pick(s)[i]!), pick(solids[0]!)[i]!)) as Vec3;
  return { min: of((s) => s.min, Math.min), max: of((s) => s.max, Math.max) };
}

export interface StepPieces {
  shapes: Shape[];
  /** One for each shape; none when the file comes in as one shape. */
  components: Component[];
  /** Names of solids left out: the file does not close them. */
  left: string[];
  /** The file's solids came in as one shape, as there are too many or they reach too far. */
  joined?: 'many' | 'far';
}

/** What to add to a part for a STEP file's solids, standing on `on` (the middle of what is there, and its top). */
export function stepPieces(part: Part, file: string, name: string, solids: readonly CadStepSolid[], on: Vec3): StepPieces {
  const good = solids.map((s, i) => ({ s, i })).filter(({ s }) => !s.problem);
  const left = solids.flatMap((s, i) => (s.problem ? [s.name || `Solid ${i + 1}`] : []));
  if (!good.length) return { shapes: [], components: [], left };
  const all = stepBox(good.map((g) => g.s)), middle = [0, 1].map((i) => (all.min[i]! + all.max[i]!) / 2);
  const shape = (p: Part, s: CadStepSolid, called: string, at: Vec3, i?: number): Shape => {
    const made = newShape(p, 'step', at);
    made.name = called.slice(0, 80);
    made.file = file;
    made.size = [0, 1, 2].map((k) => mm(s.max[k]! - s.min[k]!)) as Vec3;
    if (i !== undefined) made.solid = i;
    return made;
  };
  if (good.length === 1) return { shapes: [shape(part, good[0]!.s, name, on, solids.length > 1 ? good[0]!.i : undefined)], components: [], left };
  // Room is kept for the component what is there already becomes.
  const many = (part.components?.length || 1) + good.length > MAX_COMPONENTS || part.shapes.length + good.length > MAX_SHAPES;
  const places = good.map(({ s }) => [(s.min[0] + s.max[0]) / 2 - middle[0]! + on[0], (s.min[1] + s.max[1]) / 2 - middle[1]! + on[1], s.min[2] - all.min[2] + on[2]].map(mm) as Vec3);
  const far = places.some((p) => p.some((x) => Math.abs(x) > FAR));
  if (many || far) {
    // A solid that does not close would keep the whole file out.
    if (left.length) return { shapes: [], components: [], left, joined: many ? 'many' : 'far' };
    return { shapes: [shape(part, { name, ...all, volume: 0 }, name, on)], components: [], left, joined: many ? 'many' : 'far' };
  }
  const p: Part = { ...part, shapes: [...part.shapes], components: [...(part.components ?? [])] };
  const tones = new Map<string, string>();
  const shapes: Shape[] = [], components: Component[] = [];
  good.forEach(({ s, i }, n) => {
    const called = (s.name || `Solid ${i + 1}`).slice(0, 80);
    const kind = plainName(called);
    if (!tones.has(kind)) tones.set(kind, TONES[tones.size % TONES.length]!);
    // Named as the file names them, the same name again for the same thing: a parts list counts them together.
    const c: Component = { id: freshComponent(p).id, name: called, finish: 'steel', colour: tones.get(kind)! };
    p.components!.push(c);
    components.push(c);
    const one = { ...shape(p, s, called, places[n]!, i), in: c.id };
    p.shapes.push(one);
    shapes.push(one);
  });
  return { shapes, components, left };
}
