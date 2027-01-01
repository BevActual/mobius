import type { Move } from '../../things';

/** Where what was at `path` in the workspace is after `moves`, one after the other: itself, or in a folder that moved. */
export function placeAfter(path: string, moves: readonly Move[]): string {
  return moves.reduce((at, m) => {
    const low = at.toLowerCase(), was = m.from.toLowerCase();
    return low === was ? m.to : low.startsWith(`${was}/`) ? m.to + at.slice(m.from.length) : at;
  }, path);
}

/** The same for a name in an app's folder ("Work/Plan.md" in `docs`). Null when it is no longer in that folder, or no longer such a file. */
export function nameAfter(folder: string, name: string, moves: readonly Move[], end = ''): string | null {
  const now = placeAfter(`${folder}/${name}${end}`, moves);
  return now.startsWith(`${folder}/`) && now.endsWith(end) ? now.slice(folder.length + 1, now.length - end.length) : null;
}

/** Where what is open went while it was open, for an answer or an editor that still names it by its old place. */
export class Went {
  private readonly to = new Map<string, string>();
  /** The open one went from `was` to `now`. */
  went(was: string, now: string): void {
    if (was === now) return;
    this.to.set(was, now);
    this.to.delete(now);
  }
  /** Another may be opened at `name`: it is that one from here on. */
  opened(name: string): void { this.to.delete(name); }
  now(name: string): string {
    let at = name;
    for (let next = this.to.get(at); next !== undefined; next = this.to.get(at)) at = next;
    return at;
  }
}

/** Tells `listener` of what moved in the workspace, whoever moved it; gives what stops it. */
export const onMoved = (listener: (moves: readonly Move[]) => void): (() => void) | undefined => window.mobius?.files?.onMoved?.(listener);
