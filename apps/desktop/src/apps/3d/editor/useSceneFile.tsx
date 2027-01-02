/** The scene as it is kept: its pictures, its history, and every change to it. */
import { useRef, useState, useCallback, useEffect } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { onCommand } from '../../../common/basics/commands';
import { useUndo } from '../../../common/basics/useUndo';
import { type SceneDoc, writeScene } from '../scene-format';
import { DEFAULT_ANIMATION, movedFrom, setKey } from '../scene-anim';
import { ourPicture } from '../scene-people';
import { MADE } from '../scene-made';
import { MadeForView } from '../scene-make';
import type { WithSceneState } from './useSceneState';

export function useSceneFile(had: WithSceneState) {
  const {
    path, setChosen, setModal, setThrough, setEditing, setPicked, setSculpting, setStroke, setTrying, setClip,
    setPushing, setPlaying, setFrameNo, saved, note, setNote, scene, doc, asBuilt, frameNo, canvas,
  } = had;
  /** Moves on when a join or a cut has been worked out: the view is drawn again with it. */
  /** Pictures on materials, loaded from the scene's files as they are first needed; the view is drawn again as each comes. */
  const pictures = useRef(new Map<string, HTMLImageElement | 'loading' | 'failed'>());
  const [picturesIn, setPicturesIn] = useState(0);
  // Those of made materials are worked out, again and again while one is being changed.
  const made = useRef<MadeForView | null>(null);
  useEffect(() => { if (doc?.objects.some((o) => o.material?.made)) (made.current ??= new MadeForView(() => setPicturesIn((n) => n + 1))).only(doc.objects.flatMap((o) => (o.material?.made ? [o.material.texture!] : []))); }, [doc]);
  const pictureOf = useCallback((ref: string): HTMLImageElement | OffscreenCanvas | null => {
    if (MADE.test(ref)) return (made.current ??= new MadeForView(() => setPicturesIn((n) => n + 1))).get(ref);
    const had = pictures.current.get(ref);
    if (had instanceof HTMLImageElement) return had;
    const ours = ref.startsWith('data:') ? ref : ourPicture(ref);
    if (!had && path && (ours || window.mobius.scene?.asset)) {
      pictures.current.set(ref, 'loading');
      // A model not kept yet has its picture with it.
      void (ours ? Promise.resolve(ours).then((dataUrl) => ({ dataUrl })) : window.mobius.scene!.asset!(path, ref)).then((got) => {
        if (isNotesFailure(got)) { pictures.current.set(ref, 'failed'); return; }
        const img = new Image();
        img.onload = () => { pictures.current.set(ref, img); setPicturesIn((n) => n + 1); };
        img.onerror = () => { pictures.current.set(ref, 'failed'); };
        img.src = got.dataUrl;
      }).catch(() => { pictures.current.set(ref, 'failed'); });
    }
    return null;
  }, [path]);
  const texPicker = useRef<HTMLInputElement>(null);
  useEffect(() => { pictures.current.clear(); setChosen([]); setModal(null); setThrough(null); setEditing(null); setPicked([]); setSculpting(null); setStroke(null); setTrying(null); setClip(null); setPushing(null); setPlaying(false); setFrameNo(saved?.animation?.start ?? DEFAULT_ANIMATION.start); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 4000); return () => window.clearTimeout(t); }, [note]);

  const lastDrag = useRef({ of: '', at: 0 });
  const history = useUndo('scene', path, scene.text, scene.edit);
  /**
   * A change to the scene. It starts from the scene at the frame shown; an animated object moved, turned or scaled
   * there gets a key at this frame (as Blender's auto keying), and the rest keep their place in the file as it was.
   */
  const change = useCallback((fn: (d: SceneDoc) => void, drag?: string, /** Part of the change before it, to be taken back with it. */ joined = false) => {
    if (!doc || !saved) return;
    const { run: _run, ...plain } = doc, base: SceneDoc = { ...plain, objects: doc.objects.map(asBuilt), ...(saved.characters ? { characters: saved.characters } : {}) };
    const next = structuredClone(base);
    fn(next);
    const before = new Map(base.objects.map((o) => [o.id, o]));
    const raw = new Map(saved.objects.map((o) => [o.id, o]));
    for (const o of next.objects) {
      const was = before.get(o.id), file = raw.get(o.id);
      if (!was?.keys?.length || !o.keys?.length || !file || was.falls || asBuilt(was) !== was) continue;
      if (movedFrom(o, was)) o.keys = setKey(o.keys, frameNo, o);
      else { o.at = file.at; o.turn = file.turn; o.scale = file.scale; }
    }
    // A place goes with its land.
    if (next.worlds) { next.worlds = next.worlds.filter((w) => next.objects.some((o) => o.place?.of === w.name && o.place.part === 'land')); if (!next.worlds.length) delete next.worlds; }
    // A character goes with the last of its things.
    if (next.characters) { next.characters = next.characters.filter((c) => next.objects.some((o) => o.group === c.name)); if (!next.characters.length) delete next.characters; }
    const text = writeScene(next);
    // A slider's drag is one step: its changes a moment apart are taken back together.
    const now = performance.now(), was = lastDrag.current;
    history.record(scene.text, text, joined || (!!drag && drag === was.of && (drag.startsWith('paint ') || now - was.at < 700)));
    lastDrag.current = { of: drag ?? '', at: now };
    scene.edit(text);
  }, [doc, saved, frameNo, scene, history, asBuilt]);
  const historyNow = useRef(history);
  historyNow.current = history;
  useEffect(() => {
    const offUndo = onCommand('undo', () => { historyNow.current.undo(); });
    const offRedo = onCommand('redo', () => { historyNow.current.redo(); });
    return () => { offUndo(); offRedo(); };
  }, []);

  const size = () => { const el = canvas.current; return { w: el?.clientWidth || 1, h: el?.clientHeight || 1 }; };
  return {
    pictures, picturesIn, pictureOf, texPicker, lastDrag, history, change, historyNow, size,
  };
}

export type WithSceneFile = WithSceneState & ReturnType<typeof useSceneFile>;
