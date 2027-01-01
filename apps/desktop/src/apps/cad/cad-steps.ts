/** How a part is made, said in plain words: each step with its size, the sizes worth a slider, and whether it is ready to print. */
import { copiesOf, isFinish, type PartMesh, type PrintCheck, type Shape } from './cad-format';
import { dimsOf } from './cad-dims';

const r = (n: number) => String(Math.round(n * 100) / 100);
const EDGES = { all: '', top: ', at the top', bottom: ', at the bottom', upright: ', the upright edges' } as const;
type Heights = Pick<PartMesh, 'min' | 'max'>;

/** Whether a round or square cut goes from the part's top right down through its floor. */
function through(s: Shape, whole: Heights | null): boolean {
  const h = s.kind === 'box' ? s.size?.[2] : s.h;
  return !!whole && s.op === 'cut' && !s.turn && h !== undefined && !s.down && s.at[2] <= whole.min[2] + 0.01 && s.at[2] + h >= whole.max[2] - 0.01;
}
function own(s: Shape, all: boolean): string {
  switch (s.kind) {
    case 'box': case 'mesh': case 'step': {
      const [w, d, h] = (s.size ?? [20, 20, 20]).map((v) => r(v * (s.kind === 'mesh' ? s.scale ?? 1 : 1)));
      return all ? `${w} × ${d} mm` : `${w} × ${d} × ${h} mm`;
    }
    case 'cylinder': {
      const wide = 2 * (s.r ?? 10), top = s.r2 === undefined ? wide : 2 * s.r2;
      return `Ø ${r(wide)}${top === wide ? '' : ` to ${r(top)}`}${all ? '' : ` × ${r(s.h ?? 20)}`} mm`;
    }
    case 'sphere': return `Ø ${r(2 * (s.r ?? 10))} mm`;
    case 'torus': return `Ø ${r(2 * ((s.r ?? 15) + (s.tube ?? 4)))} mm, ${r(2 * (s.tube ?? 4))} mm thick`;
    case 'gear': return `${s.teeth ?? 20} teeth, ${r(s.h ?? 10)} mm thick`;
    case 'prism': return `${r(s.h ?? 10)} mm ${s.down ? 'deep' : 'high'}`;
    case 'turned': {
      const points = s.points ?? [], z = points.map((p) => p[1]);
      return points.length ? `Ø ${r(2 * Math.max(...points.map((p) => p[0])))} × ${r(Math.max(...z) - Math.min(...z))} mm` : 'No outline yet';
    }
    case 'fillet': return `${r(s.r ?? 1)} mm${EDGES[s.edges ?? 'all']}`;
    case 'chamfer': return `${r(s.d ?? 1)} mm${EDGES[s.edges ?? 'all']}`;
    case 'shell': return `${r(s.t ?? 2)} mm walls, open at the ${s.open ?? 'top'}`;
  }
}
/** A step's size in plain words: "100 × 60 × 7 mm", "Ø 26 mm, all through", "23 mm high, on both sides". */
export function stepSays(s: Shape, whole: Heights | null): string {
  const all = through(s, whole);
  const cut = isFinish(s) || s.op === 'add' ? '' : s.op === 'keep' ? ', keeps what is inside it' : all ? ', all through' : ', cut out';
  const many = isFinish(s) ? 1 : copiesOf(s).length;
  return `${own(s, all)}${cut}${many === 1 ? '' : many === 2 && s.mirror?.length === 1 ? ', on both sides' : `, ${many} of them`}`;
}

export interface MainSize { label: string; value: number; set: (s: Shape, v: number) => void }
/** The sizes that say most about a step, for a strip with room for a few. */
export function mainSizes(s: Shape): MainSize[] {
  if (s.kind === 'fillet') return [{ label: 'Radius', value: s.r ?? 1, set: (x, v) => { x.r = v; } }];
  if (s.kind === 'chamfer') return [{ label: 'Bevel', value: s.d ?? 1, set: (x, v) => { x.d = v; } }];
  if (s.kind === 'shell') return [{ label: 'Wall thickness', value: s.t ?? 2, set: (x, v) => { x.t = v; } }];
  return dimsOf(s).map(({ label, value, set }) => ({ label, value, set }));
}

/** Where a size's slider ends: room to grow to nearly twice what it is, on a round number. */
export function sliderEnd(value: number, most = 1000): number {
  const want = Math.max(Math.abs(value), 0.5) * 1.6;
  for (let ten = 1; ten <= 1e6; ten *= 10) for (const k of [1, 1.5, 2, 3, 4, 5, 6, 8]) if (k * ten >= want) return Math.min(most, k * ten);
  return most;
}
export const sliderStep = (end: number): number => (end <= 5 ? 0.1 : end <= 30 ? 0.5 : 1);

/** What the checks come to, in a line and a few words. Plastic is the part's own volume as solid PLA: how a slicer fills it, and how long a printer takes, CAD can't know. */
export function readySays(checks: readonly PrintCheck[], grams: number, missing = 0): { ok: boolean; title: string; detail: string } {
  // A step that could not be built is not in what was checked, so nothing here can call the part ready.
  if (missing) return { ok: false, title: missing === 1 ? 'One step could not be built' : `${missing} steps could not be built`, detail: 'What is wrong stands over the tools. Printed now, the part would come out without it.' };
  const wrong = checks.filter((c) => !c.ok);
  const plastic = grams > 0 ? `About ${grams >= 10 ? Math.round(grams) : Math.round(grams * 10) / 10} g of PLA if printed solid.` : '';
  if (!wrong.length) return { ok: true, title: 'Ready to print', detail: `No supports needed. ${plastic}`.trim() };
  return { ok: false, title: wrong.length === 1 ? wrong[0]!.title : `${wrong.length} things to look at first`, detail: `${wrong.length === 1 ? wrong[0]!.detail : `${wrong.map((c) => c.title).join(', ')}.`} ${plastic}`.trim() };
}
