import { type Parcel } from '../../common/between/handing';
import { parcelOf } from '../../common/between/work-picture';
import { appOf } from '../../things';

/** Something kept in the workspace, by its path, in every form its app's card says it gives: a film, a sound and a shape beside its picture. */
export function workParcel(path: string, called?: string): Parcel {
  const app = appOf(path), inside = path.slice(path.indexOf('/') + 1), base = parcelOf(path, called), { title } = base.from;
  if (app === 'video') return { from: base.from, film: async (how) => { const m = await import('../../apps/video/video-give'); return m.cutFilm(inside, await m.cutOf(inside), how); } };
  if (app === 'motion') return { from: base.from, film: async (how) => { const m = await import('../../apps/video/motion/motion-give'); return m.motionFilm(inside, await m.motionOf(inside), title, how); } };
  if (app === 'studio') return { from: base.from, sound: async () => { const m = await import('../../apps/music/music-give'); return m.songSound(inside, await m.songOf(inside), title); } };
  if (app === 'scene') {
    return { ...base,
      film: async (how) => { const m = await import('../../apps/3d/scene-give'); return m.sceneFilm(inside, await m.sceneOf(inside), title, how); },
      shape: async () => { const m = await import('../../apps/3d/scene-give'); return m.sceneShape(inside, await m.sceneOf(inside), title); } };
  }
  if (app === 'cad') return { ...base, shape: async () => (await import('../../apps/cad/cad-give')).partShape(inside, await textOf('cad', inside), title) };
  if (app === 'rooms') {
    const home = async () => { const m = await import('../../apps/rooms/rooms-give'); return { m, doc: m.homeScene(await textOf('rooms', inside)) }; };
    return { from: base.from, picture: async () => { const { m, doc } = await home(); return m.homePicture(doc, title); }, shape: async () => { const { m, doc } = await home(); return m.homeShape(doc, title); } };
  }
  return base;
}

async function textOf(kind: 'cad' | 'rooms', path: string): Promise<string> {
  const got = await window.mobius[kind]?.read(path);
  if (!got || !('content' in got)) throw new Error('It could not be read.');
  return got.content;
}
