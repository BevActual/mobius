import { svgUrl } from '../../common/library/app-covers';
import { parseHome } from './rooms-format';
import { planSvg } from './rooms-plan';

/** A home by the plan of its first level with walls, whole and on paper, as it is printed. */
export function homeCover(text: string, [w, h]: readonly [number, number]): string | null {
  const read = parseHome(text);
  if ('problem' in read) return null;
  const level = read.home.levels.find((l) => read.home.walls.some((x) => x.level === l.id));
  if (!level) return null;
  // The printed plan keeps its own scale; here it is fitted to the card, with paper on every side.
  return svgUrl(planSvg(read.home, level.id).replace(/ width="[^"]*mm" height="[^"]*mm"/, ` width="${w}" height="${h}" style="background:#fff"`));
}
