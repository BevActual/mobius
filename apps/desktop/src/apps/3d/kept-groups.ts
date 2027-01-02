/** Groups of nodes one keeps, to put into any material: on this computer, newest first. */
import { readGroup, type MadeNode } from './scene-nodes';

const KEY = 'mobius.3d.groups', MOST = 40;
export function keptGroups(): MadeNode[] {
  try { const all = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown; return Array.isArray(all) ? all.slice(0, MOST).flatMap((g) => readGroup(g) ?? []) : []; } catch { return []; }
}
const save = (all: MadeNode[]) => { try { localStorage.setItem(KEY, JSON.stringify(all.slice(0, MOST))); } catch { /* No room: it stays in its material. */ } };
/** One of the same name makes way for it. */
export const keepGroup = (g: MadeNode) => save([{ ...g, wires: {} }, ...keptGroups().filter((o) => o.name !== g.name)]);
export const letGroup = (name: string) => save(keptGroups().filter((o) => o.name !== name));
