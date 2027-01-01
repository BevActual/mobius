/** Draws what is in a file as a picture, for its card: a picture's address, or null when there is nothing in it to see. */
export type DrawsCover = (text: string, size: readonly [number, number]) => string | null;

/** The apps that draw their own files, by the folder those are in, each loaded when a card first needs it. */
const own = new Map<string, () => Promise<DrawsCover>>();

/** An app says how its files are drawn (`src/covers.ts` does, for each), so that what is common knows no app. */
export function drawsOwn(top: string, load: () => Promise<DrawsCover>): void { own.set(top, load); }

export const drawsItself = (path: string): boolean => own.has(path.slice(0, Math.max(0, path.indexOf('/')))) && /\.json$/i.test(path);

/** A card shows a file at about half this, so it stays sharp. */
const SIZE = [480, 300] as const;

/** `path` from its app's folder down ("studio/Songs/Night Drive.json"). */
export async function drawOwn(path: string): Promise<string | null> {
  const at = path.indexOf('/'), top = path.slice(0, at), load = own.get(top);
  const files = (window.mobius as unknown as Record<string, { read?: (path: string) => Promise<object> } | undefined>)[top];
  if (!load || !files?.read) return null;
  const got = await files.read(path.slice(at + 1));
  return 'content' in got && typeof got.content === 'string' ? (await load())(got.content, SIZE) : null;
}

/** Lines and shapes as a picture's address. */
export const svgUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
