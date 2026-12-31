/** Land, towns and what grows on them. */
import { useEffect, useRef } from 'react';
import { type SceneDoc, type SceneObject, groupChosen, freshGroup, type Vec3 } from '../scene-format';
import { type Place, type Grown, groundFor, newGrown, patterns } from '../scene-places';
import { setHour } from '../scene-weather';
import { type World, newWorld, partsOfWorld, madeWorld, thingAt, groundAt, movedGround } from '../scene-worlds';
import { round } from './parts';
import type { WithPeopleAndModels } from './usePeopleAndModels';

export function useWorlds(had: WithPeopleAndModels) {
  const {
    look, setLook, change, setChosen, keysToView, saved, doc, chosen, setNote, asBuilt, shaped, boxOf, setRule, thing,
    setThing, worldNow, modal, lastDrag, solids, frameNow,
  } = had;
  // ---- Places: what grows over the ground. ----
  /** The sun, the sky and mist only show in the Lit and Rendered looks. */
  const showLight = () => { if (look === 'solid') setLook('lit'); };
  const changePlace = (name: string, fn: (p: Place, d: SceneDoc) => void, drag?: string) => change((d) => { const p = d.places?.find((x) => x.name === name); if (p) fn(p, d); }, drag && `${drag} ${name}`);
  const growOn = (made: { objects: SceneObject[]; places: Place[] }, ids: string[], also?: (d: SceneDoc) => void) => { change((d) => { d.objects.push(...made.objects); d.places = [...(d.places ?? []), ...made.places]; also?.(d); }); setChosen(ids); showLight(); keysToView(); };
  /** Pines, grass, flowers or stones over the ground: what is chosen, or the widest thing there is. */
  const grow = (what: Grown) => {
    if (!saved || !doc) return;
    const ground = groundFor(doc, chosen);
    if (!ground) { setNote('There is no ground to grow on yet. Add a plane, or a forest on a hill.'); return; }
    // A path kept clear before is kept clear again.
    const off = saved.places?.findLast((p) => p.on === ground.id && p.off)?.off, made = newGrown(saved, what, asBuilt(ground), off ? saved.objects.find((o) => o.id === off.id) ?? null : null);
    growOn({ objects: made.objects, places: [made.place] }, made.objects.map((o) => o.id));
  };
  /** What is chosen, over the ground in many copies: things on their own are each a kind, a group is one whole. */
  const growChosen = () => {
    if (!saved || !doc) return;
    const grows = patterns(saved), people = new Set((saved.characters ?? []).map((c) => c.name)), ones = saved.objects.filter((o) => chosen.includes(o.id) && shaped(o) && !(o.group && (grows.has(o.group) || people.has(o.group))));
    const ground = groundFor({ ...doc, objects: doc.objects.filter((o) => !ones.some((x) => x.id === o.id)) });
    if (!ones.length || !ground) { setNote(ones.length ? 'There is no ground to grow on yet. Add a plane under it.' : 'Choose a shape or a group first.'); return; }
    const group = groupChosen(saved.objects, ones.map((o) => o.id)), name = group ?? freshGroup(saved.objects, ones[0]!.name), box = boxOf(ones)!, wide = Math.max(0.05, box.max[0] - box.min[0], box.max[1] - box.min[1]) / (group ? 1 : ones.length);
    change((d) => {
      for (const o of d.objects) if (ones.some((x) => x.id === o.id)) { o.group = name; delete o.falls; delete o.hangs; delete o.keys; }
      d.places = [...(d.places ?? []), { name, on: ground.id, many: 40, apart: round(wide * 1.1, 0.01), vary: 0.2, lean: 0, ...(group || ones.length < 2 ? {} : { kinds: ones.map((o) => [o.id]) }) }];
    });
    setChosen(ones.map((o) => o.id));
    keysToView();
  };
  // ---- Places made by rule: land, water, paths and what grows, from a few numbers. ----
  const changeWorld = (name: string, fn: (w: World) => void, drag?: string) => change((d) => { const w = d.worlds?.find((x) => x.name === name); if (w) fn(w); }, drag && `${drag} ${name}`);
  const addWorld = () => {
    if (!saved || !doc) return;
    // Beside another place; round what is there when there is none.
    const box = saved.worlds?.length ? boxOf(doc.objects.filter((o) => shaped(o) && !o.hidden)) : null, w = newWorld(saved, box ? [round(box.max[0] + 70, 0.1), 0, 0] : [0, 0, 0]), parts = partsOfWorld(w);
    change((d) => { d.worlds = [...(d.worlds ?? []), w]; d.objects.push(...parts); setHour(d, 18); });
    setChosen(parts.map((o) => o.id));
    setRule(null);
    showLight();
    keysToView();
    frameWhenMade.current = w.name;
  };
  /** The tree or stone of a place that stands where one of its things was pressed. */
  const thingOf = (o: SceneObject, p: Vec3): string | null => {
    const w = saved?.worlds?.find((x) => x.name === o.place?.of), m = w && madeWorld(w, saved!.objects);
    return w && m && !['land', 'side', 'water'].includes(o.place!.part) ? thingAt(w, m, p[0], p[1], 5, o.place!.part)?.id ?? null : null;
  };
  const takeThing = () => { const id = thing; setThing(null); if (id && worldNow.current) changeWorld(worldNow.current.name, (w) => { delete w.hand.moved[id]; if (!w.hand.gone.includes(id)) w.hand.gone.push(id); }); };
  /** Something of the scene stood on a place's ground, where it is seen from above; its whole group with it. */
  const standOn = (w: World, id: string) => {
    const o = saved?.objects.find((x) => x.id === id), m = madeWorld(w, saved?.objects ?? []);
    if (!o || !m || !doc) return;
    const all = doc.objects.filter((x) => x.id === id || (o.group && x.group === o.group)), box = boxOf(all);
    if (!box) return;
    const half = ((m.across - 1) * m.step) / 2, mid = [0, 1].map((k) => (box.min[k]! + box.max[k]!) / 2) as [number, number];
    // Beside the place, it is brought to its middle.
    const by = [0, 1].map((k) => (Math.abs(mid[k]! - w.at[k]!) > half ? w.at[k]! - mid[k]! : 0)) as [number, number], z = groundAt(w, m, o.at[0] + by[0], o.at[1] + by[1]) ?? w.at[2];
    change((d) => {
      for (const x of d.objects) if (all.some((y) => y.id === x.id)) x.at = [x.at[0] + by[0], x.at[1] + by[1], x.at[2] + z - box.min[2]];
      d.worlds?.find((x) => x.name === w.name)?.hand.yours.push({ id, r: round(Math.max(0.3, Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1]) / 2), 0.01), z });
    });
  };
  // What stands on a place goes up and down with its ground when a rule changes, in the same step to take back.
  useEffect(() => {
    if (!saved?.worlds?.length || modal) return;
    const moved = movedGround(saved);
    if (moved.length) change((d) => { for (const m of moved) { const o = d.objects.find((x) => x.id === m.id), y = d.worlds?.find((w) => w.name === m.world)?.hand.yours.find((x) => x.id === m.id); if (!o || !y) continue; for (const x of d.objects) if (x.id === o.id || (o.group && x.group === o.group)) x.at = [x.at[0], x.at[1], x.at[2] + m.by]; y.z = m.z; } }, lastDrag.current.of || undefined, true);
  }, [saved, solids, modal]); // eslint-disable-line react-hooks/exhaustive-deps
  /** A place just added, to be seen whole once it is there. */
  const frameWhenMade = useRef<string | null>(null);
  useEffect(() => {
    const w = frameWhenMade.current && saved?.worlds?.find((x) => x.name === frameWhenMade.current);
    if (w && madeWorld(w, saved!.objects, false)) { frameWhenMade.current = null; frameNow.current('3d'); }
  }, [doc]);
  return {
    showLight, changePlace, grow, growChosen, changeWorld, addWorld, thingOf, takeThing, standOn,
  };
}

export type WithWorlds = WithPeopleAndModels & ReturnType<typeof useWorlds>;
