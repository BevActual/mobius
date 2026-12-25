/** Pictures, films and files, out and in. */
import { isNotesFailure } from '@mobius/shared';
import { PictureMaker, renderShape } from '../scene-render';
import { DEFAULT_MATERIAL } from '../scene-format';
import { solidsReady } from '../scene-solids';
import { momentOf, recordScene, base64Of, filmSeconds } from '../scene-film';
import { cutWithClip } from '../../video/motion/motion-render';
import { posedScene, DEFAULT_ANIMATION } from '../scene-anim';
import { FOV } from '../../cad/cad-view';
import { throughCamera, cameraFrame, PICTURE, geometryCache } from '../scene-view';
import { type PictureBytes, toGlb, fromGltf, GLTF_PICTURE } from '../scene-gltf';
import { finishOf } from '../scene-model';
import { ourPicture, asPng } from '../scene-people';
import { grownScene } from '../scene-places';
import { fallen, keptAsKeys } from '../scene-falls';
import { SENT } from '../scene-finish';
import { samples } from './parts';
import type { WithSceneKeys } from './useSceneKeys';

export function savingScene(had: WithSceneKeys) {
  const {
    view, look, path, doc, scene, drawn, geometry, viewCam, canvas, drawNow, setNote, taking, filming, setTaking,
    pictureOf, pictures, saved, frameNo, chosen, shaped, change, setPlaying, setFilming, anim, finish, camera, showTab,
    keptHangingNow, setChosen, frameNow,
  } = had;
  /** A picture through the scene's camera, in the Lit look (or as the view has it, Rendered), saved as a PNG with the scene's files (F12). */
  const savePicture = async () => {
    const api = window.mobius.scene;
    const v = view.current;
    if (look === 'rendered') { await saveRendered(1); return; }
    if (!api?.keep || !path || !v || !doc || !scene.page) return;
    const camId = doc.camera ?? doc.objects.find((o) => o.kind === 'camera')?.id;
    const c = doc.objects.find((o) => o.id === camId);
    await solidsReady(doc);
    v.look = 'lit'; v.clean = true;
    v.draw(drawn!, geometry, c ? throughCamera(c) : viewCam, c ? cameraFrame(c.camera?.lens ?? 50, ...PICTURE).fov : FOV, PICTURE);
    const url = canvas.current!.toDataURL('image/png');
    v.clean = false;
    drawNow.current();
    const got = await api.keep(path, `${scene.page.title}.png`, url.slice(url.indexOf(',') + 1));
    setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this scene’s files${c ? '' : ' (from this view: the scene has no camera)'}.`);
  };
  /** The same picture in the Rendered look, `scale` times as large each way: it takes a while, and Escape stops it. */
  const saveRendered = async (scale: 1 | 2, layers = false) => {
    const api = window.mobius.scene;
    if (!api?.keep || !path || !doc || !scene.page || taking || filming) return;
    const c = doc.objects.find((o) => o.id === (doc.camera ?? doc.objects.find((x) => x.kind === 'camera')?.id)) ?? null;
    const stop = new AbortController(), title = scene.page.title;
    setTaking({ done: 0, stop });
    let maker: PictureMaker | null = null;
    try {
      await solidsReady(doc);
      // The pictures on its materials first: one still on its way would be left out.
      for (const ref of new Set(doc.objects.flatMap((o) => (o.material?.texture && !o.hidden ? [o.material.texture] : [])))) for (let i = 0; i < 100 && !pictureOf(ref) && pictures.current.get(ref) === 'loading'; i++) await new Promise((r) => window.setTimeout(r, 50));
      maker = new PictureMaker([PICTURE[0] * scale, PICTURE[1] * scale], samples(), geometryCache(renderShape), pictureOf);
      const said = (u: number) => setTaking((t) => (t && Math.floor(u * 100) !== Math.floor(t.done * 100) ? { ...t, done: u } : t));
      const moment = c?.camera?.shutter && saved ? momentOf(await fallen(saved), frameNo, c.id) : null;
      if (layers) {
        const got = await maker.layers(chosen.some((id) => doc.objects.some((o) => o.id === id && shaped(o) && !o.hidden)) ? new Set(chosen) : null, doc, c, { cam: viewCam, fov: FOV }, stop.signal, said, null, moment);
        for (const [name, sheet] of [['cut out', got.alone], ['depth', got.depth]] as const) {
          const url = sheet.toDataURL('image/png'), kept = await api.keep(path, `${title} ${name}.png`, url.slice(url.indexOf(',') + 1));
          if (isNotesFailure(kept)) throw new Error(kept.message);
        }
        setNote(`Saved ${title} cut out.png and ${title} depth.png with this scene’s files.`);
        return;
      }
      const made = await maker.take(drawn!, c, { cam: viewCam, fov: FOV }, stop.signal, said, null, moment);
      const url = made.toDataURL('image/png');
      const got = await api.keep(path, `${title}.png`, url.slice(url.indexOf(',') + 1));
      setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this scene’s files${c ? '' : ' (from this view: the scene has no camera)'}.`);
    } catch (e) {
      setNote(e instanceof DOMException && e.name === 'AbortError' ? 'Stopped the picture.' : e instanceof Error ? e.message : 'The picture could not be made.');
    } finally {
      maker?.dispose();
      setTaking(null);
    }
  };
  /** A picture from this computer kept with the scene's files and put on the chosen objects' material. */
  const putPicture = async (file: File) => {
    const api = window.mobius.scene;
    if (!api?.attach || !path) return;
    if (file.size > 32 * 1024 * 1024) { setNote('That picture is too big: 32 MB at most.'); return; }
    const data = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
    const got = await api.attach(path, file.name || 'Picture.png', data.slice(data.indexOf(',') + 1));
    if (isNotesFailure(got)) { setNote(got.message); return; }
    const ids = chosen;
    change((d) => { for (const o of d.objects) if (ids.includes(o.id) && o.material) { if (!o.material.texture && o.material.colour === DEFAULT_MATERIAL.colour) o.material.colour = '#ffffff'; o.material.texture = got.ref; delete o.material.surface; } });
  };
  /**
   * A film of the animation through the scene's camera (Ctrl+F12): recorded as it plays, then kept with the scene's
   * files, or added to the end of a Video project's cut.
   */
  const makeFilm = async (project: string | null = null) => {
    const api = window.mobius.scene;
    if (!api?.keep || !path || !saved || !scene.page || filming || taking) return;
    const camId = saved.camera ?? saved.objects.find((o) => o.kind === 'camera')?.id;
    const cam = saved.objects.find((o) => o.id === camId);
    if (!cam) { setNote('Add a camera first: the film is taken through it.'); return; }
    const stop = new AbortController();
    setPlaying(false);
    setFilming({ done: 0, stop, project });
    try {
      await solidsReady(saved);
      const film = await recordScene(await fallen(saved), anim, cam, geometry, (done) => setFilming((f) => (f ? { ...f, done } : f)), stop.signal, pictureOf, look === 'rendered' ? 'rendered' : 'lit');
      const data = await base64Of(film.blob);
      const name = `${scene.page.title}.${film.ext}`;
      if (project) {
        const video = window.mobius.video;
        if (!video) throw new Error('Video is not here.');
        const added = await video.addClip(project, name, data);
        if (isNotesFailure(added)) throw new Error(added.message || 'Video could not keep the film.');
        const cut = await video.readCut(project);
        if (isNotesFailure(cut)) throw new Error(cut.message || 'The cut could not be read.');
        const kept = await video.saveCut(project, cutWithClip(cut.text, added.clip, filmSeconds(anim)), cut.modified);
        if (isNotesFailure(kept)) throw new Error(kept.message || 'The cut could not be saved.');
        setNote(`Added to the end of ${project}'s cut in Video, as ${added.clip}.`);
      } else {
        const got = await api.keep(path, name, data);
        setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this scene’s files.`);
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote(e instanceof Error ? e.message : 'The film could not be made.');
      else setNote('Stopped the film.');
    } finally {
      setFilming(null);
    }
  };
  /** Finish this shot, Make it real: a plain film of the scene goes to the model chosen, and what comes back stays with the scene. */
  const makeReal = async () => {
    const model = finish.model, asked = finish.form;
    const cam = saved?.objects.find((o) => o.id === camera?.id);
    if (!path || !saved || !model || !cam || filming || taking) return;
    const stop = new AbortController();
    setPlaying(false);
    setFilming({ done: 0, stop, project: null });
    finish.setProblem('');
    try {
      await solidsReady(saved);
      const film = await recordScene(await fallen(saved), anim, cam, geometry, (done) => setFilming((f) => (f ? { ...f, done } : f)), stop.signal, pictureOf, 'lit', SENT);
      if (film.ext !== 'mp4') throw new Error('The film has to be an MP4, and this computer could not make one.');
      await finish.send(path, model, { dataUrl: `data:video/mp4;base64,${await base64Of(film.blob)}`, seconds: filmSeconds(anim), camera: cam.id }, asked);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) finish.setProblem(e instanceof Error ? e.message : 'The film could not be made.');
    } finally {
      setFilming(null);
    }
  };
  /** A finished shot added to the end of a Video project's cut. */
  const sendTake = async (project: string) => {
    const take = finish.shown, video = window.mobius.video;
    if (!take || !path || !video) return;
    const added = await window.mobius.scene?.takeTo?.(path, take.id, project);
    if (!added || !added.ok || !added.take.clip) { setNote(added && !added.ok ? added.message : 'Video could not keep the shot.'); return; }
    const cut = await video.readCut(project);
    const kept = isNotesFailure(cut) ? cut : await video.saveCut(project, cutWithClip(cut.text, added.take.clip, take.seconds), cut.modified);
    setNote(isNotesFailure(kept) ? kept.message || 'The cut could not be saved.' : `Added to the end of ${project}'s cut in Video, as ${added.take.clip}.`);
  };
  const openFinish = () => { setPlaying(false); showTab('finish'); };
  /** The scene as one glTF file (.glb), saved with its files, for Blender, a game engine or the web. */
  const exportGlb = async () => {
    const api = window.mobius.scene;
    if (!api?.keep || !path || !doc || !scene.page) return;
    if (!doc.objects.some((o) => !o.hidden)) { setNote('Add an object first: there is nothing to export yet.'); return; }
    await solidsReady(doc);
    // The pictures materials show, read from the scene's files to go inside the file.
    const kept = new Map<string, PictureBytes>();
    for (const ref of new Set(doc.objects.flatMap((o) => (o.material?.texture && !o.hidden ? [o.material.texture] : [])))) {
      const ours = ourPicture(ref), got = await (ours ? asPng(ours) : api.asset?.(path, ref))?.catch(() => null);
      if (!got || isNotesFailure(got)) continue;
      const m = /^data:([^;,]*)[^,]*;base64,(.*)$/.exec(got.dataUrl);
      if (m) kept.set(ref, { mime: m[1]!, bytes: Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0)) });
    }
    // Characters go out as they were built, with their bones, their weights and every frame of what they do.
    const goes = grownScene(posedScene(keptHangingNow(keptAsKeys(await fallen(saved!))), frameNo, true));
    // Wood, brick and the rest become pictures, so they look the same there.
    const { bakeSurfaces } = await import('../scene-bake');
    const bytes = toGlb(goes, geometry, scene.page.title, (ref) => kept.get(ref) ?? null, await bakeSurfaces(goes, geometry));
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const got = await api.keep(path, `${scene.page.title}.glb`, btoa(bin));
    setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this scene’s files.`);
  };
  /** A glTF file from this computer: its meshes, lights and cameras added to the scene, and chosen. */
  const bringIn = async (file: File) => {
    if (!doc) return;
    if (file.size > 64 * 1024 * 1024) { setNote('That file is too big: 64 MB at most.'); return; }
    try {
      const { objects, skipped, pictures: inside, animation, characters, finishes } = fromGltf(new Uint8Array(await file.arrayBuffer()), doc.objects);
      // How rough and how much of a metal each is, where the file has that as a picture.
      for (const f of finishes) { const o = objects.find((x) => x.id === f.id), read = o?.mesh?.uvs && (await finishOf(f.picture).catch(() => null)); if (o?.material && o.mesh?.uvs && read) Object.assign(o.material, read(o.mesh.uvs)); }
      if (!objects.length) { setNote(skipped.length ? `Nothing could come in: ${skipped.join(', ')}.` : 'That file has nothing in it to bring in.'); return; }
      // Its pictures kept with the scene's files, and the materials pointed at them.
      const refs: (string | null)[] = [];
      for (const pic of inside) {
        let bin = '';
        for (let i = 0; i < pic.bytes.length; i += 0x8000) bin += String.fromCharCode(...pic.bytes.subarray(i, i + 0x8000));
        const got = path && window.mobius.scene?.attach ? await window.mobius.scene.attach(path, pic.name, btoa(bin)).catch(() => null) : null;
        refs.push(got && !isNotesFailure(got) ? got.ref : null);
      }
      for (const o of objects) {
        const t = o.material?.texture;
        if (!t?.startsWith(GLTF_PICTURE)) continue;
        const ref = refs[Number(t.slice(GLTF_PICTURE.length))];
        if (ref) o.material!.texture = ref; else delete o.material!.texture;
      }
      change((d) => {
        d.objects.push(...objects);
        if (characters.length) d.characters = [...(d.characters ?? []), ...characters];
        if (!d.camera) { const cam = objects.find((o) => o.kind === 'camera'); if (cam) d.camera = cam.id; }
        // Its animation plays in full: the scene's run made long enough (keys are at 24 frames a second).
        if (animation) { const had = d.animation ?? DEFAULT_ANIMATION; if (animation.end > had.end) d.animation = { ...had, end: animation.end }; }
      });
      setChosen(objects.filter((o) => o.kind === 'mesh').map((o) => o.id));
      window.setTimeout(() => frameNow.current(null, true), 0);
      setNote(`Brought in ${objects.length} object${objects.length === 1 ? '' : 's'} from ${file.name}${inside.length ? ` with ${inside.length} picture${inside.length === 1 ? '' : 's'}` : ''}${animation ? `, moving over ${animation.end} frames` : ''}${skipped.length ? `; left out ${skipped.join(', ')}` : ''}.`);
    } catch (e) {
      setNote(e instanceof Error && e.message.startsWith('This glTF') ? e.message : `${file.name} could not be read as glTF.`);
    }
  };
  return {
    savePicture, saveRendered, putPicture, makeFilm, makeReal, sendTake, openFinish, exportGlb, bringIn,
  };
}

export type WithSavingScene = WithSceneKeys & ReturnType<typeof savingScene>;
