import type { ContentColor } from '../../ui/Bits';

/**
 * Files' colour tags, as Finder's: seven colours, any number on a file or folder, a place in the sidebar for each that
 * lists everything wearing it. Kept on this computer by path (as Favourites are); renaming or moving in Files takes
 * them along, the Trash takes them away. The files themselves are never changed.
 */
export const TAGS = [
  { id: 'red', name: 'Red', tone: 'red' },
  { id: 'orange', name: 'Orange', tone: 'amber' },
  { id: 'yellow', name: 'Yellow', tone: 'yellow' },
  { id: 'green', name: 'Green', tone: 'green' },
  { id: 'blue', name: 'Blue', tone: 'blue' },
  { id: 'purple', name: 'Purple', tone: 'violet' },
  { id: 'grey', name: 'Gray', tone: 'stone' },
] as const satisfies readonly { id: string; name: string; tone: ContentColor | 'red' }[];

export type TagColour = (typeof TAGS)[number]['id'];
/** Each tagged path's colours (in TAGS order) and whether it is a folder. */
export type Tagged = Readonly<Record<string, { tags: readonly TagColour[]; folder?: boolean }>>;

export const TAGS_KEY = 'mobius.files.tags';
const IDS = new Set<string>(TAGS.map((t) => t.id));
const order = (tags: Iterable<TagColour>): TagColour[] => TAGS.map((t) => t.id).filter((id) => [...tags].includes(id));

export const tagOf = (id: TagColour) => TAGS.find((t) => t.id === id)!;

/** What was kept, with anything unknown left out. */
export function readTags(raw: string | null): Tagged {
  try {
    const v: unknown = JSON.parse(raw ?? '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, { tags: TagColour[]; folder?: boolean }> = {};
    for (const [path, rec] of Object.entries(v as Record<string, unknown>)) {
      if (!path || !rec || typeof rec !== 'object') continue;
      const r = rec as { tags?: unknown; folder?: unknown };
      const tags = Array.isArray(r.tags) ? order(r.tags.filter((t): t is TagColour => typeof t === 'string' && IDS.has(t))) : [];
      if (tags.length) out[path] = r.folder === true ? { tags, folder: true } : { tags };
    }
    return out;
  } catch {
    return {};
  }
}

/** `colour` on `path` if it was off, off if it was on. */
export function toggleTag(t: Tagged, path: string, colour: TagColour, folder: boolean): Tagged {
  const had = t[path]?.tags ?? [];
  const tags = had.includes(colour) ? had.filter((x) => x !== colour) : order([...had, colour]);
  const next = { ...t };
  if (tags.length) next[path] = folder ? { tags, folder: true } : { tags };
  else delete next[path];
  return next;
}

/** Every path at or inside `path`. */
const within = (p: string, path: string) => p === path || p.startsWith(`${path}/`);

/** After `from` was renamed or moved to `to`: its tags, and those of everything inside it, follow. */
export function movedTags(t: Tagged, from: string, to: string): Tagged {
  if (from === to || !Object.keys(t).some((p) => within(p, from))) return t;
  const next: Record<string, Tagged[string]> = {};
  for (const [p, rec] of Object.entries(t)) next[within(p, from) ? to + p.slice(from.length) : p] = rec;
  return next;
}

/** After `path` went to the Trash: its tags, and those inside it, go too. */
export function forgetTags(t: Tagged, path: string): Tagged {
  if (!Object.keys(t).some((p) => within(p, path))) return t;
  return Object.fromEntries(Object.entries(t).filter(([p]) => !within(p, path)));
}

/** Everything wearing `colour`: folders first, then by name. */
export function taggedWith(t: Tagged, colour: TagColour): { path: string; folder: boolean }[] {
  const name = (p: string) => p.slice(p.lastIndexOf('/') + 1);
  return Object.entries(t)
    .filter(([, r]) => r.tags.includes(colour))
    .map(([path, r]) => ({ path, folder: r.folder === true }))
    .sort((a, b) => (a.folder !== b.folder ? (a.folder ? -1 : 1) : name(a.path).localeCompare(name(b.path), undefined, { numeric: true, sensitivity: 'base' })));
}

/** How many things wear each colour. */
export function tagCounts(t: Tagged): Record<TagColour, number> {
  const out = Object.fromEntries(TAGS.map((x) => [x.id, 0])) as Record<TagColour, number>;
  for (const r of Object.values(t)) for (const c of r.tags) out[c] += 1;
  return out;
}
