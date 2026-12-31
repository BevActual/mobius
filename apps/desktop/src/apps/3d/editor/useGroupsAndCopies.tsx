/** Moves for people, groups, joining solids, copies and deleting. */
import { useRef } from 'react';
import { withGroups, freshGroup, type SceneObject, type SolidOp, MAX_MODIFIERS, type Vec3, freshId, freshName, groupsOf, writeScene } from '../scene-format';
import { partOf, solidsReady, solidProblem, partOut } from '../scene-solids';
import { posedScene } from '../scene-anim';
import { cornersOf, freshCharacter, joinedTo, guessFor, type Character, type MoveName, withMove, characterAt, putOn } from '../scene-character';
import { partId } from '../scene-people';
import type { WithWorlds } from './useWorlds';

export function useGroupsAndCopies(had: WithWorlds) {
  const {
    doc, chosen, shaped, addPerson, setPart, change, setChosen, setBones, setNote, clip, changePerson, anim, saved,
    setFrameNo, setPlaying, frameNo, built, edit, keysToView, asBuilt, wrap, through, setThrough, history, scene,
    startModal,
  } = had;
 // eslint-disable-line react-hooks/exhaustive-deps
  /** Bones for what is chosen: worked out from where its shapes are, standing upright and facing the front. */
  const makePerson = () => {
    if (!doc) return;
    const ids = withGroups(doc.objects, chosen), ones = doc.objects.filter((o) => ids.includes(o.id) && shaped(o)), points = cornersOf(ones);
    if (!points.length) { addPerson(); setPart('animate'); return; }
    const already = ones.every((o) => o.group && o.group === ones[0]!.group) ? ones[0]!.group! : null, name = already ?? freshCharacter(doc.objects, ones.length === 1 ? ones[0]!.name : 'Character');
    change((d) => {
      for (const o of d.objects) if (ids.includes(o.id)) { o.group = name; delete o.keys; }
      d.characters = [...(d.characters ?? []), { name, joints: joinedTo(guessFor(ones), (p) => p), moves: [], poses: [] }];
    });
    setChosen(doc.objects.filter((o) => ids.includes(o.id)).map((o) => o.id));
    setBones(true);
    setPart('animate');
    setNote(`${name} has bones now. Choose a move, or drag a hand.`);
  };
  /** A ready move for a character: in place of the one chosen on the timeline, or after what it does already; the scene runs on to its end. */
  const giveMove = (c: Character, move: MoveName) => {
    const at = clip !== null && c.moves[clip] ? clip : null;
    if (at !== null) { changePerson(c.name, (x) => { x.moves[at]!.move = move; }); return; }
    const next = withMove(c, move, anim), first = !c.moves.length;
    change((d) => { d.characters = d.characters?.map((x) => (x.name === c.name ? next.character : x)); if (next.end > anim.end || (first && !saved?.animation)) d.animation = { ...anim, end: next.end }; });
    setFrameNo(next.character.moves.at(-1)!.start);
    setPlaying(true);
  };

  // ---- Groups, and shapes joined or cut out of each other. ----
  const groupNow = () => {
    if (!doc || chosen.length < 2) { setNote('Choose two or more things to group: Shift+click adds one.'); return; }
    // Things chosen with a character are put on it, where it stands now, and go with its bones.
    const wearer = saved?.characters?.find((c) => doc.objects.some((o) => chosen.includes(o.id) && o.group === c.name));
    if (wearer) {
      const { bones: now, joints } = characterAt(doc, wearer, frameNo, anim);
      change((d) => { d.objects = d.objects.map((o) => (chosen.includes(o.id) && o.group !== wearer.name ? { ...(built ? o : putOn(o, now, joints)), group: wearer.name } : o)); });
      setNote(`Put on ${wearer.name}: it goes with its bones.`);
      return;
    }
    const name = freshGroup(doc.objects);
    edit(chosen, (o) => { o.group = name; });
    setNote('Grouped. Double-click one thing to change it alone.');
  };
  const ungroupNow = () => { if (doc?.objects.some((o) => chosen.includes(o.id) && o.group)) { edit(chosen, (o) => { delete o.group; }); keysToView(); } };
  /** The chosen shapes that can be joined or cut, the one it is done to last. */
  const solidOnes = () => chosen.map((id) => doc?.objects.find((o) => o.id === id)).filter((o): o is SceneObject => !!o && shaped(o) && !o.hidden).map(asBuilt);
  /** The other chosen shapes joined to the one chosen last, or cut out of it: they go into it, and can be taken out again. */
  const combineNow = async (op: SolidOp) => {
    const ones = solidOnes(), body = ones.at(-1), others = ones.slice(0, -1);
    if (!doc || !body || !others.length) { setNote('Choose two or more shapes first: Shift+click adds one.'); return; }
    if ((body.modifiers?.length ?? 0) >= MAX_MODIFIERS) { setNote('It has as many modifiers as it can hold: apply one first.'); return; }
    const next: SceneObject = { ...body, modifiers: [...(body.modifiers ?? []), { type: 'combine', op, with: others.map((o) => partOf(body, o)), from: body.scale.map((v) => Math.abs(v)) as Vec3 }] };
    // Tried first: shapes that cannot be put together are left as they were.
    await solidsReady({ ...doc, objects: [next] });
    const problem = solidProblem(next);
    if (problem) { setNote(problem); return; }
    const gone = new Set(others.map((o) => o.id));
    changeNow.current((d) => { d.objects = d.objects.filter((o) => !gone.has(o.id)).map((o) => (o.id === body.id ? { ...o, modifiers: next.modifiers } : o)); });
    setChosen([body.id]);
    wrap.current?.focus({ preventScroll: true });
    setNote(op === 'join' ? 'Joined. Each part can be taken out again at the right.' : op === 'cut' ? 'Cut out. The hole can be taken out again at the right.' : 'Kept where they overlap. The parts can be taken out again at the right.');
  };
  const changeNow = useRef(change);
  changeNow.current = change;
  /** A part of a join or a cut back in the scene as a shape of its own, where it was, and chosen. */
  const takeOut = (id: string, mod: number, part: number) => {
    const seen = doc?.objects.find((o) => o.id === id), body = seen && asBuilt(seen), m = body?.modifiers?.[mod];
    if (!doc || !body || m?.type !== 'combine' || !m.with[part]) return;
    const out: SceneObject = { ...partOut(body, m.with[part]!, m.from), id: freshId(doc.objects), name: freshName(doc.objects, m.with[part]!.name) };
    change((d) => {
      const b = d.objects.find((o) => o.id === id), into = b?.modifiers?.[mod];
      if (!b || into?.type !== 'combine') return;
      into.with.splice(part, 1);
      if (!into.with.length) b.modifiers!.splice(mod, 1);
      if (!b.modifiers!.length) delete b.modifiers;
      d.objects.push(out);
    });
    setChosen([out.id]);
    keysToView();
  };
  const remove = (ids: readonly string[]) => {
    if (!ids.length) return;
    change((d) => { d.objects = d.objects.filter((o) => !ids.includes(o.id)); if (d.camera && ids.includes(d.camera)) delete d.camera; });
    setChosen([]);
    if (through && ids.includes(through)) setThrough(null);
    // Its row is gone: the keys stay with the view.
    wrap.current?.focus({ preventScroll: true });
  };
  /** Copies of the chosen objects, chosen in their place and following the pointer at once (Shift+D). */
  const duplicate = (ids: readonly string[], grab = true) => {
    if (!doc || !saved || !ids.length) return;
    const next = structuredClone(saved);
    const made: string[] = [];
    // Copies of a whole group are a group of their own; a copy of one thing in it stays in the group.
    const copied = new Map(groupsOf(saved.objects).filter((g) => saved.objects.every((o) => o.group !== g || ids.includes(o.id))).map((g) => [g, '']));
    for (const g of copied.keys()) copied.set(g, freshGroup([...saved.objects, ...[...copied.values()].filter(Boolean).map((group) => ({ group }) as SceneObject)], g));
    for (const id of ids) {
      const o = next.objects.find((x) => x.id === id);
      // A place is copied whole, by its rules; one of its trees is not a thing of its own.
      if (!o || (o.place && !copied.get(o.place.of))) continue;
      const copy = { ...structuredClone(o), id: freshId(next.objects), name: freshName(next.objects, o.name) };
      if (copy.group) copy.group = copied.get(copy.group) || copy.group;
      if (copy.person && copy.group) copy.id = partId(copy.group, copy.person.part);
      if (copy.place && copy.group) { copy.place = { ...copy.place, of: copy.group }; copy.id = `${copy.group}/${o.id.slice(o.id.indexOf('/') + 1)}`; }
      next.objects.push(copy);
      made.push(copy.id);
    }
    if (!made.length) return;
    // What stands on a place stays with the first one.
    const places = (saved.worlds ?? []).flatMap((w) => (copied.get(w.name) ? [{ ...structuredClone(w), name: copied.get(w.name)!, hand: { ...structuredClone(w.hand), yours: [] } }] : []));
    if (places.length) next.worlds = [...(next.worlds ?? []), ...places];
    // A copied character has the same bones and moves.
    const twins = (saved.characters ?? []).flatMap((c) => (copied.get(c.name) ? [{ ...structuredClone(c), name: copied.get(c.name)! }] : []));
    if (twins.length) next.characters = [...(next.characters ?? []), ...twins];
    const text = writeScene(next);
    history.record(scene.text, text);
    scene.edit(text);
    setChosen(made);
    if (grab) startModal('move', made, posedScene(next, frameNo));
  };
  return {
    makePerson, giveMove, groupNow, ungroupNow, combineNow, changeNow, takeOut, remove, duplicate,
  };
}

export type WithGroupsAndCopies = WithWorlds & ReturnType<typeof useGroupsAndCopies>;
