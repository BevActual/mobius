/** The making of: a space's files read as they grew, each made into a piece of the film, and the film kept in Video. */
import { isNotesFailure, type NotesFailure, type ProjectInfo } from '@mobius/shared';
import type { AppId } from '../../apps';
import { freshShotId, parseCut, writeCut } from '../../common/media/cut-format';
import { drawFilm, FILM_FPS, shotsOf, type Film, type Piece, type Shape } from './making-film';
import { pagePiece, picturePiece, sheetPiece, slidesPiece, withoutAmounts, type Step } from './making-pieces';
import { recordDrawn } from '../../apps/video/motion/motion-render';
import { madeTitle } from '../../common/work/Projects';
import { pathOfRef } from '../../common/work/projects-view';
import { toBase64 } from '../../common/media/video-export';
import type { CoverKind } from '../../common/library/work-cover';

/** The app each folder of the workspace is, of those the film can show. */
const APPS: Partial<Record<string, AppId>> = { docs: 'docs', notes: 'notes', slides: 'slides', sheets: 'sheets', designs: 'design', boards: 'board', scene: 'scene', cad: 'cad', research: 'research', reading: 'reader', photos: 'photo' };
const PICTURE = /\.(png|jpe?g|webp)$/i;

/** One file of the space, with what it held at each point. */
export interface Grown { path: string; app: AppId; name: string; steps: readonly Step[] }

/** What the space holds and what Mobius made in its threads, as it grew. Files the film can't show are left out. */
export async function gather(project: ProjectInfo): Promise<Grown[]> {
  const api = window.mobius.projects;
  const listed = await api?.made?.(project.id).catch(() => null), made = Array.isArray(listed) ? listed : [];
  const names = new Map<string, string>();
  for (const i of project.items ?? []) { const path = pathOfRef(i.ref); if (path) names.set(path, i.label); }
  for (const path of made) if (!names.has(path)) names.set(path, madeTitle(path));
  // A page's comments and an app's own records are not files of the person's.
  const paths = [...names.keys()].filter((p) => APPS[p.split('/')[0]!] && !p.split('/').some((x) => x.startsWith('.')));
  const got = await api?.growth?.(paths.filter((p) => !PICTURE.test(p)));
  if (!got || isNotesFailure(got)) throw new Error(got?.message ?? 'What this space holds could not be read.');
  const of = (path: string, steps: readonly Step[]): Grown => ({ path, app: APPS[path.split('/')[0]!]!, name: names.get(path) ?? madeTitle(path), steps });
  return [...got.files.map((f) => of(f.path, f.steps)), ...paths.filter((p) => PICTURE.test(p)).map((p) => of(p, []))];
}

const image = (src: string) => new Promise<HTMLImageElement | null>((done) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = () => done(null);
  img.src = src;
});

/** A file as a piece of the film; null when there is nothing in it to show. */
export async function pieceOf(file: Grown, hide: boolean): Promise<Piece | null> {
  const steps = hide && file.app !== 'sheets' ? file.steps.map((s) => ({ ...s, content: withoutAmounts(s.content) })) : file.steps;
  const inside = file.path.slice(file.path.indexOf('/') + 1);
  switch (file.app) {
    case 'sheets': {
      const [workbook, sheet] = inside.replace(/\.csv$/i, '').split('/');
      const got = workbook && sheet ? await window.mobius.sheets?.read(workbook, sheet).catch(() => null) : null;
      return sheetPiece(file, steps, got && !isNotesFailure(got) ? got.values : [], hide);
    }
    case 'slides': return slidesPiece(file, steps);
    case 'design': case 'board': case 'scene': case 'cad': {
      const { drawGrowth } = await import('../../common/library/work-cover-draw');
      return picturePiece(file, await drawGrowth(file.path.split('/')[0] as CoverKind, inside, steps));
    }
    case 'photo': {
      const peek = await window.mobius.files?.peek?.(file.path).catch(() => null);
      const img = peek?.kind === 'image' ? await image(peek.src) : null;
      return img && picturePiece(file, [{ when: ('modified' in peek! && typeof peek.modified === 'number' ? peek.modified : Date.now()), image: img }]);
    }
    default: return pagePiece(file, steps);
  }
}

const CUT_SHAPE = { wide: '16:9', tall: '9:16', square: '1:1' } as const satisfies Record<Shape, string>;

function ok<T>(r: T | NotesFailure): T {
  if (isNotesFailure(r)) throw new Error(r.message || 'Video could not keep the film.');
  return r as T;
}

/** Writes the film and keeps it as a Video project, cut into a shot for each piece. Gives the project's name. */
export async function keepFilm(film: Film, shape: Shape, name: string, progress: (u: number) => void, signal: AbortSignal): Promise<string> {
  const video = window.mobius.video;
  if (!video) throw new Error('Video is not available here.');
  const [width, height] = film.size;
  const made = await recordDrawn({ width, height, fps: FILM_FPS, seconds: film.seconds, draw: (g, t) => drawFilm(g, film, t) }, progress, signal);
  const data = await toBase64(made.blob);
  const listed = await video.projects(), taken = new Set(isNotesFailure(listed) ? [] : listed.map((p) => p.name.toLowerCase()));
  let title = `The making of ${name}`;
  for (let n = 2; taken.has(title.toLowerCase()); n++) title = `The making of ${name} ${n}`;
  const project = ok<{ name: string }>(await video.createProject(title)).name;
  const { clip } = ok<{ clip: string }>(await video.addClip(project, `${title}.${made.ext}`, data));
  const read = ok<{ text: string | null; modified: number | null }>(await video.readCut(project)), cut = parseCut(read.text);
  cut.shape = CUT_SHAPE[shape];
  for (const s of shotsOf(film)) cut.shots.push({ id: freshShotId(cut), clip, in: Math.round(s.from * 100) / 100, out: Math.round(s.to * 100) / 100, title: '' });
  ok(await video.saveCut(project, writeCut(cut), read.modified));
  return project;
}
