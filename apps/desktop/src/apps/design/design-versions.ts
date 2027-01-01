import type { NoteVersion } from '@mobius/shared';
import type { DesignDoc } from './design-format';

/**
 * Version history for Design: what a kept version holds that the design now does not, in words, and what each version
 * is called in the list (its name, or where it came from).
 */

export interface VersionChanges { frames: { added: number; removed: number }; layers: { added: number; removed: number; changed: number } }

/** From the design now to an earlier version: what restoring it would bring back, take away and change. */
export function versionChanges(now: DesignDoc, then: DesignDoc): VersionChanges {
  const nowFrames = new Map(now.frames.map((f) => [f.id, f]));
  const thenFrames = new Map(then.frames.map((f) => [f.id, f]));
  // Layers are counted in the frames both have: a frame that comes back or goes counts once, with its layers.
  const layersOf = (d: DesignDoc) => new Map(d.frames.filter((f) => nowFrames.has(f.id) && thenFrames.has(f.id)).flatMap((f) => f.children.map((c) => [`${f.id}/${c.id}`, JSON.stringify(c)] as const)));
  const a = layersOf(now), b = layersOf(then);
  let added = 0, removed = 0, changed = 0;
  for (const [id, json] of b) { const was = a.get(id); if (was === undefined) added++; else if (was !== json) changed++; }
  for (const id of a.keys()) if (!b.has(id)) removed++;
  // A frame's own look (its fill, size, layout) counts as one layer changed.
  for (const [id, f] of thenFrames) {
    const n = nowFrames.get(id);
    if (n && JSON.stringify({ ...n, children: [] }) !== JSON.stringify({ ...f, children: [] })) changed++;
  }
  return {
    frames: { added: [...thenFrames.keys()].filter((id) => !nowFrames.has(id)).length, removed: [...nowFrames.keys()].filter((id) => !thenFrames.has(id)).length },
    layers: { added, removed, changed },
  };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What restoring would do, in words: "1 frame comes back, 3 layers change". */
export function changesSummary(c: VersionChanges): string {
  const parts = [
    c.frames.added ? `${count(c.frames.added, 'frame comes', 'frames come')} back` : '',
    c.frames.removed ? `${count(c.frames.removed, 'frame goes', 'frames go')}` : '',
    c.layers.added ? `${count(c.layers.added, 'layer comes', 'layers come')} back` : '',
    c.layers.removed ? `${count(c.layers.removed, 'layer goes', 'layers go')}` : '',
    c.layers.changed ? `${count(c.layers.changed, 'layer changes', 'layers change')}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'The same as the design now';
}

/** What a version is called in the list: its name, else where it came from. */
export function versionLabel(v: Pick<NoteVersion, 'name' | 'source'>): string {
  return v.name ?? (v.source === 'checkpoint' ? 'Before Mobius changed it' : 'Autosaved');
}
