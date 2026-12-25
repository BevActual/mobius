import type { AppId } from '../apps';
import { changeTarget } from '../common/work/actions';
import { scopeOf } from '../review/ReviewStrip';
import type { HubTarget } from '../common/work/search-hub';

/**
 * Where an app opens when the last turn changed something in it that is still waiting for Keep: on that change, not
 * on whatever was open before. Once per app for each set of changes, so moving away and back is left alone; and not
 * when the app already shows one of them, or the person took over there while Mobius worked (`stay`).
 */
export function openOnChanges(app: AppId, pending: readonly string[], stay: boolean, seen: Set<string>): HubTarget | null {
  const mine = pending.filter((f) => scopeOf(f) === app);
  if (mine.length === 0) return null;
  const key = `${app}|${mine.join('|')}`;
  if (seen.has(key)) return null;
  seen.add(key);
  if (stay) return null;
  for (const file of mine) { const target = changeTarget(file); if (target) return target; }
  return null;
}
