/** Draws what is in a file as a picture, for its card: a picture's address, or null when there is nothing in it to see. */
export type DrawsCover = (text: string, size: readonly [number, number]) => string | null;

/** The apps that draw their own files, by the folder those are in, each loaded when a card first needs it. */
const own = new Map<string, { read: ReadsFile; load: () => Promise<DrawsCover> }>();
/** Reads one of the app's files, by its path in the app's folder; nothing where Mobius runs without that app. */
type ReadsFile = (path: string) => Promise<object> | undefined;

/** An app says how its files are drawn (`src/covers.ts` does, for each), so that what is common knows no app. */
export function drawsOwn(top: string, read: ReadsFile, load: () => Promise<DrawsCover>): void { own.set(top, { read, load }); }

export const drawsItself = (path: string): boolean => own.has(path.slice(0, Math.max(0, path.indexOf('/')))) && /\.json$/i.test(path);

/** A card shows a file at about half this, so it stays sharp. */
const SIZE = [480, 300] as const;

/** `path` from its app's folder down ("studio/Songs/Night Drive.json"). */
export async function drawOwn(path: string): Promise<string | null> {
  const at = path.indexOf('/'), app = own.get(path.slice(0, at));
  const got = await app?.read(path.slice(at + 1));
  return app && got && 'content' in got && typeof got.content === 'string' ? (await app.load())(got.content, SIZE) : null;
}

/** Lines and shapes as a picture's address. */
export const svgUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
