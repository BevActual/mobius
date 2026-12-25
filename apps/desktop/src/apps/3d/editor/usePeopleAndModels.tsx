/** People, and models made from a picture. */
import { useEffect } from 'react';
import { isNotesFailure } from '@mobius/shared';
import type { Vec3 } from '../scene-format';
import { framing } from '../../cad/cad-view';
import { intoScene } from '../scene-model';
import { type Character, jointsIn } from '../scene-character';
import { newFigure } from '../scene-figure';
import { newPerson, type Person, withPerson } from '../scene-people';
import { round } from './parts';
import type { WithFallsAndModifiers } from './fallsAndModifiers';
import type { Later } from './later';

export function usePeopleAndModels(had: WithFallsAndModifiers, later: Later) {
  const {
    live, change, viewCam, doc, shaped, boxOf, saved, setChosen, setBones, keysToView, look, setLook, trial,
    setTrialAt, size, setPlaying, setThrough, following, setCam, path, trialAt, models, setPart, setNote, showTab,
  } = had;
  // ---- Characters: a group with bones in it. ----
  const personNamed = (name: string | null | undefined) => (name ? live?.characters?.find((c) => c.name === name) ?? null : null);
  const changePerson = (name: string, fn: (c: Character) => void, drag?: string) => change((d) => { const c = d.characters?.find((x) => x.name === name); if (c) fn(c); }, drag && `${drag} ${name}`);
  /** A ready-made character standing in the middle of the view, chosen. */
  /** In the middle of the view, or as near beside it as there is room to stand for something this much to each side of its middle. */
  const roomFor = (across: number, deep: number): Vec3 => {
    const x = round(viewCam.target[0], 0.01), y = round(viewCam.target[1], 0.01), boxes = (doc?.objects ?? []).filter((o) => shaped(o) && !o.hidden).map((o) => boxOf([o])!).filter((b) => b.max[2] > 0.1 && b.min[2] < 1.6);
    const free = (at: number) => boxes.every((b) => at + across < b.min[0] || at - across > b.max[0] || y + deep < b.min[1] || y - deep > b.max[1]);
    return [Array.from({ length: 40 }, (_, i) => round(x + Math.ceil(i / 2) * (i % 2 ? 0.4 : -0.4), 0.01)).find(free) ?? x, y, 0];
  };
  const addFigure = () => {
    if (!saved) return;
    const made = newFigure(saved.objects, roomFor(0.6, 0.3));
    change((d) => { d.objects.push(...made.objects); d.characters = [...(d.characters ?? []), made.character]; });
    setChosen(made.objects.map((o) => o.id));
    setBones(true);
    keysToView();
  };
  const addPerson = () => {
    if (!saved) return;
    const made = newPerson(saved.objects, roomFor(0.6, 0.3));
    change((d) => { d.objects.push(...made.objects); d.characters = [...(d.characters ?? []), { name: made.name, joints: jointsIn(made.objects)!, moves: [], poses: [] }]; });
    setChosen(made.objects.map((o) => o.id));
    if (look === 'solid') setLook('lit');
    keysToView();
  };
  /** Another build, another face, other clothes: its parts are made again, and it stays chosen. */
  const remakePerson = (name: string, p: Person, drag?: string) => {
    if (!saved) return;
    const next = withPerson(saved.objects, name, p);
    change((d) => { d.objects = withPerson(d.objects, name, p); }, drag && `person ${drag} ${name}`);
    setChosen(next.filter((o) => o.group === name).map((o) => o.id));
  };
  // ---- Make a model: from a picture, on this computer. ----
  // A made model stands where there is room, in the look that shows its colors, with the view on it.
  const trialId = trial?.take.id ?? null;
  useEffect(() => {
    const { showLight } = later;
    if (!trial) { setTrialAt(null); return; }
    const [w, d, h] = trial.model.size, at = roomFor(w / 2 + 0.1, d / 2 + 0.1), s = size();
    setTrialAt(at);
    setPlaying(false);
    setThrough(null);
    following.current = false;
    showLight();
    setCam(framing([at[0] - w * 0.9, at[1] - d * 0.9, 0], [at[0] + w * 0.9, at[1] + d * 0.9, h * 1.15], { yaw: viewCam.yaw, pitch: viewCam.pitch }, s.w / s.h, 0.5));
  }, [trialId, path]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The made model kept: an object like any other, its picture with the scene's files. */
  const keepModel = async () => {
    if (!trial || !trialAt || !path) return;
    const of = trial, refs = new Map<string, string>();
    for (const url of new Set(of.model.objects.flatMap((o) => (o.material?.texture ? [o.material.texture] : [])))) {
      const m = /^data:([^;,]*);base64,(.*)$/.exec(url), got = m && (await window.mobius.scene?.attach?.(path, `${of.name.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.${m[1] === 'image/jpeg' ? 'jpg' : 'png'}`, m[2]!).catch(() => null));
      if (!got || isNotesFailure(got)) { models.setProblem(got?.message ?? 'Its picture could not be kept with the scene.'); return; }
      refs.set(url, got.ref);
    }
    let ids: string[] = [];
    change((d) => {
      const { objects, character } = intoScene(of.model, of.name, trialAt, of.take.bones, d.objects, refs);
      ids = objects.map((o) => o.id);
      d.objects.push(...objects);
      if (character) d.characters = [...(d.characters ?? []), character];
    });
    setChosen(ids);
    if (of.take.bones) { setBones(true); setPart('animate'); }
    setNote(of.take.bones ? `${of.name} is in the scene, with bones. Choose a move, or drag a hand.` : `${of.name} is in the scene.`);
    await models.forget(of.take.id);
    showTab('inspector');
    keysToView();
  };
  const openModel = () => { setPlaying(false); showTab('model'); };
  return {
    personNamed, changePerson, addFigure, addPerson, remakePerson, keepModel, openModel,
  };
}

export type WithPeopleAndModels = WithFallsAndModifiers & ReturnType<typeof usePeopleAndModels>;
