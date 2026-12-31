import type { CSSProperties } from 'react';
import { LOOKS, lookFilter, type Adjust, type Look, type Shot } from '../../common/media/cut-format';
import { FILM_LOOKS, ZONES } from '../../common/media/video-grade';

export const set100 = (s: Shot, a: Adjust) => { if (a.brightness === 100 && a.contrast === 100 && a.saturation === 100) delete s.adjust; else s.adjust = a; };
export const FULL: Adjust = { brightness: 100, contrast: 100, saturation: 100 };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const wears = (s: Shot, l: (typeof FILM_LOOKS)[number]) => !s.look && Boolean(s.grade) && ZONES.every((z) => same(s.grade![z.id], l.grade[z.id])) && (s.grade!.temp ?? 0) === (l.grade.temp ?? 0) && (s.grade!.tint ?? 0) === (l.grade.tint ?? 0);
const wearing = (l: (typeof FILM_LOOKS)[number]): Pick<Shot, 'grade' | 'adjust' | 'look'> => ({ look: undefined, grade: l.grade, adjust: { brightness: 100, contrast: l.contrast ?? 100, saturation: l.saturation ?? 100 } });

/** Every look a shot can start from, on its own picture, and which one it wears: `none` as shot, null when graded by hand. */
export function looksOf(shot: Shot, still: string | undefined, set: (tag: string, change: (s: Shot) => void) => void) {
  const on = (as: Shot) => (still ? { backgroundImage: `url(${still})`, filter: lookFilter(as) } : undefined);
  const shown = (as: Shot) => (still ? { '--still': `url(${still})`, '--look': lookFilter(as) } as CSSProperties : undefined);
  const plain = { ...shot, look: undefined, adjust: undefined, grade: undefined };
  const all = [
    { id: 'none', name: 'As shot', as: plain, put: (s: Shot) => { delete s.look; delete s.grade; delete s.adjust; } },
    ...FILM_LOOKS.map((l) => ({ id: `film-${l.id}`, name: l.name, as: { ...shot, ...wearing(l) }, put: (s: Shot) => { const w = wearing(l); delete s.look; s.grade = w.grade; set100(s, w.adjust!); } })),
    ...LOOKS.filter((l) => l.id).map((l) => ({ id: l.id as string, name: l.name, as: { ...plain, look: l.id as Look }, put: (s: Shot) => { s.look = l.id as Look; delete s.grade; } })),
  ];
  const film = FILM_LOOKS.find((l) => wears(shot, l));
  return {
    choices: all.map((l) => ({ id: l.id, name: l.name, style: on(l.as as Shot), shown: shown(l.as as Shot) })),
    value: !shot.look && !shot.grade ? 'none' : shot.look ?? (film ? `film-${film.id}` : null),
    onPick: (id: string) => { const l = all.find((x) => x.id === id); if (l) set('look', l.put); },
  };
}

/** What Mobius is asked about the chosen shot. */
export const shotPrompt = (words: string, project: string, index: number, shot: { id: string; clip: string }): string =>
  `In the film ${project}, change shot ${index + 1} (id ${shot.id}, from ${shot.clip}): "${words}". Read skills.read app:video for the file format, then change video/${project}/cut.json. Leave the other shots as they are unless the change needs them, and never change the clips.`;
