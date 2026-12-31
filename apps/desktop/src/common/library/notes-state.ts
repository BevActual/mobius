/** Pure decisions for the Notes app, kept apart so they can be tested without a window. */
export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'conflict' | 'error';

/**
 * Something changed a page on disk. A change to another page only refreshes the list. A change by the assistant to the
 * page that is open is loaded at once when nothing is waiting to be saved; otherwise the person chooses, so neither
 * version is lost. A save by the person or another app may be this window's own, or the same page edited in another
 * window or program: 'check' reads the page and acts only when it is not the version this window last saved.
 */
export function onPageChanged(status: SaveStatus, isOpenPage: boolean, by: 'person' | 'assistant' | 'another app' | 'undo'): 'reload' | 'ask' | 'check' | 'list-only' {
  if (!isOpenPage) return 'list-only';
  if (by !== 'assistant' && by !== 'undo') return 'check';
  return status === 'saved' ? 'reload' : 'ask';
}

/** What the status line says. Empty when there is nothing worth saying. */
export function statusText(status: SaveStatus): string {
  switch (status) {
    case 'saving': return 'Saving…';
    case 'unsaved': return 'Edited';
    case 'conflict': return 'Changed elsewhere';
    case 'error': return 'Not saved';
    default: return 'Saved';
  }
}

const LOOKS = [/^<span style="[^"]*">((?:(?!<span).)+)<\/span>$/, /^\*\*(?!\*)((?:(?!\*\*).)+)\*\*$/, /^~~((?:(?!~~).)+)~~$/, /^==((?:(?!==).)+)==$/, /^\+\+((?:(?!\+\+).)+)\+\+$/, /^\*([^*]+|\*\*.+\*\*)\*$/, /^_([^_]+)_$/];

/** A title's words when all of it was given a look (italic, a color): `without_look` in notes.rs does the same. */
function withoutLook(title: string): string {
  let t = title.trim();
  for (let m = LOOKS.map((r) => r.exec(t)).find(Boolean); m; m = LOOKS.map((r) => r.exec(t)).find(Boolean)) t = m[1]!.trim();
  return t;
}

/** The title shown for a page while it is edited: its first `# ` heading, else what the list calls it. */
export function liveTitle(content: string, fallback: string): string {
  for (const line of content.split('\n')) {
    const t = line.trim();
    const title = t.startsWith('# ') ? withoutLook(t.slice(2)) : '';
    if (title) return title.slice(0, 200);
  }
  return fallback;
}

/**
 * A deck's title: its file's name, as given. A deck nobody has named yet ("Untitled deck 2") is called what its first
 * slide says instead (deck_title in notes.rs does the same for the list).
 */
export function deckTitle(content: string, path: string, fallback: string): string {
  const stem = path.split('/').pop()?.replace(/\.md$/, '') ?? '';
  if (!/^Untitled( deck)?( \d+)?$/.test(stem)) return fallback;
  const first = /^##? +(\S.*)$/m.exec(content.split(/^---[ \t]*$/m).find((c) => c.trim() !== '') ?? '');
  return first ? first[1]!.trim().slice(0, 200) : stem;
}

/** The notebook that holds the dated notes Today's note makes. */
export const JOURNAL = 'Journal';

/** Today's note's title: the day as 2026-11-19, which sorts by date and reads the same everywhere. */
export function todayNoteTitle(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Today's note in the Journal, if it was made already. */
export function findTodayNote<P extends { title: string; path: string }>(notebooks: readonly { name: string; pages: readonly P[] }[], now: Date = new Date()): P | undefined {
  const title = todayNoteTitle(now);
  return notebooks.find((nb) => nb.name === JOURNAL)?.pages.find((pg) => pg.title === title);
}

/**
 * The page to open when the open one has gone from disk (Undo took away a page Mobius made, or another app deleted
 * it): the one now where it was in its notebook, else the one before it, else the first page of the first notebook
 * that has one. Null when no page is left. `before` is the list as it was while the page was there.
 */
export function nearestPage<P extends { path: string }>(before: readonly { name: string; pages: readonly P[] }[],
  after: readonly { name: string; pages: readonly P[] }[], gone: string): P | null {
  const notebook = gone.split('/')[0];
  const was = before.find((nb) => nb.name === notebook)?.pages.findIndex((pg) => pg.path === gone) ?? -1;
  const left = after.find((nb) => nb.name === notebook)?.pages.filter((pg) => pg.path !== gone) ?? [];
  if (left.length) return left[Math.min(Math.max(was, 0), left.length - 1)] ?? null;
  return after.flatMap((nb) => nb.pages).find((pg) => pg.path !== gone) ?? null;
}

/** A copy's title: "Plan copy", then "Plan copy 2" and on while that is taken. */
export function copyTitle(title: string, taken: readonly string[]): string {
  const base = `${title.replace(/ copy( \d+)?$/, '')} copy`;
  const used = new Set(taken.map((t) => t.toLocaleLowerCase()));
  if (!used.has(base.toLocaleLowerCase())) return base;
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`.toLocaleLowerCase())) return `${base} ${n}`;
}

/** A note's words for its copy: its first `# ` heading becomes the copy's title, or the title goes on top. */
export function retitled(content: string, title: string): string {
  const lines = content.split('\n');
  const at = lines.findIndex((l) => /^#\s+\S/.test(l.trim()));
  if (at >= 0) { lines[at] = `# ${title}`; return lines.join('\n'); }
  return `# ${title}\n\n${content}`;
}
