// The lines beside History's commits: which lane each commit sits in, and the lines that join it to the commits it was
// made from. Commits come newest first, so a lane is "waiting" for the next commit down that it leads to.
import type { CodeCommit } from '@mobius/shared';

/** A line across half a row, from one lane to another. `colour` stays the same along a branch. */
export interface GraphLine { from: number; to: number; colour: number }
/** One commit's row: its own lane, the lines that come into it from above, and those that leave it below. */
export interface GraphRow { lane: number; colour: number; above: GraphLine[]; below: GraphLine[] }

interface Lane { waits: string; colour: number }

/** The same commits with every one above those it was made from. Git goes by the clock, so commits made in the same
 * second (a rebase's, say) can come the wrong way round; otherwise its order stays. */
export function childrenFirst<C extends Pick<CodeCommit, 'id' | 'parents'>>(commits: readonly C[]): C[] {
  const children = new Map(commits.map((c) => [c.id, 0]));
  for (const c of commits) for (const p of c.parents ?? []) if (children.has(p)) children.set(p, children.get(p)! + 1);
  const left = [...commits];
  const out: C[] = [];
  while (left.length > 0) {
    const [next] = left.splice(Math.max(0, left.findIndex((c) => children.get(c.id) === 0)), 1);
    out.push(next!);
    for (const p of next!.parents ?? []) if (children.has(p)) children.set(p, children.get(p)! - 1);
  }
  return out;
}

export function graphRows(commits: readonly Pick<CodeCommit, 'id' | 'parents'>[]): GraphRow[] {
  const lanes: (Lane | null)[] = [];
  const drawn = new Set<string>();
  let colours = 0;
  const free = () => { const i = lanes.indexOf(null); return i < 0 ? lanes.length : i; };
  return commits.map(({ id, parents = [] }) => {
    const mine = lanes.findIndex((l) => l?.waits === id);
    const lane = mine < 0 ? free() : mine;
    const colour = lanes[lane]?.colour ?? colours++;
    const above = lanes.flatMap((l, i): GraphLine[] => (l ? [{ from: i, to: l.waits === id ? lane : i, colour: l.colour }] : []));
    for (let i = 0; i < lanes.length; i += 1) if (lanes[i]?.waits === id) lanes[i] = null;
    const below = lanes.flatMap((l, i): GraphLine[] => (l ? [{ from: i, to: i, colour: l.colour }] : []));
    drawn.add(id);
    // The first parent carries on in the commit's own lane; a merge's others join the lane that leads to them, or open one.
    if (mine < 0 && lane === lanes.length) lanes.push(null);
    parents.forEach((parent, n) => {
      if (drawn.has(parent)) return; // Clocks that disagree can put a parent first: there is nowhere down to go.
      const there = n === 0 ? -1 : lanes.findIndex((l) => l?.waits === parent);
      const to = n === 0 ? lane : there < 0 ? free() : there;
      const kept = lanes[to] ?? { waits: parent, colour: n === 0 ? colour : colours++ };
      lanes[to] = kept;
      below.push({ from: lane, to, colour: kept.colour });
    });
    while (lanes.length > 0 && lanes[lanes.length - 1] === null) lanes.pop();
    return { lane, colour, above, below };
  });
}

/** How many lanes the rows use. */
export function lanesIn(rows: readonly GraphRow[]): number {
  return rows.reduce((most, r) => Math.max(most, r.lane + 1, ...r.above.map((l) => l.from + 1), ...r.below.map((l) => l.to + 1)), 0);
}

/** The commits the branch checked out holds, among those listed; null when the list does not reach that branch. */
export function onThisBranch(commits: readonly Pick<CodeCommit, 'id' | 'parents' | 'refs'>[]): Set<string> | null {
  const here = commits.find((c) => c.refs?.some((r) => r.here));
  if (!here) return null;
  const by = new Map(commits.map((c) => [c.id, c]));
  const found = new Set<string>();
  const left = [here.id];
  for (let id = left.pop(); id !== undefined; id = left.pop()) {
    if (found.has(id)) continue;
    found.add(id);
    left.push(...(by.get(id)?.parents ?? []));
  }
  return found;
}
