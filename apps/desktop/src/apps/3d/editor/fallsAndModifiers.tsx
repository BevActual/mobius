/** Things that fall and hang, and modifiers. */
import { type SceneDoc, type ModifierType, MAX_MODIFIERS } from '../scene-format';
import { applyModifiers } from '../scene-modifiers';
import { solidsReady, solidProblem } from '../scene-solids';
import { withoutFall, posed } from '../scene-anim';
import { startsHanging, hangers, keptHanging } from '../scene-cloth';
import { fallsReady, withFalls, keptAsKeys, fallers } from '../scene-falls';
import { withModifier } from './inspector';
import type { WithAddingAndTime } from './useAddingAndTime';
import type { Later } from './later';

export function fallsAndModifiers(had: WithAddingAndTime, later: Later) {
  const {
    saved, shaped, setNote, playFall, anim, setPushing, setPlaying, setFrameNo, chosen, frameNo, keysToView, doc, edit,
    asBuilt,
  } = had;
 // eslint-disable-line react-hooks/exhaustive-deps
  /** The chosen shapes falling when it plays, or not. */
  const setFalls = (ids: readonly string[], on: boolean) => {
    const { changeNow } = later;
    const people = new Set((saved?.characters ?? []).map((c) => c.name)), ones = (saved?.objects ?? []).filter((o) => ids.includes(o.id) && shaped(o) && !(o.group && people.has(o.group)));
    if (!ones.length) { setNote(ids.length ? 'A character moves by its bones: things bounce off it, but it does not fall.' : 'Choose a shape first.'); return; }
    const which = new Set(ones.map((o) => o.id));
    playFall.current = on;
    // It falls from where it is at the start.
    changeNow.current((d) => { d.objects = d.objects.map((o) => { if (!which.has(o.id)) return o; if (!on) return withoutFall(o); const from = posed(saved!.objects.find((x) => x.id === o.id)!, anim.start); return { ...withoutFall(o), at: from.at, turn: from.turn, scale: from.scale, falls: o.falls ?? { made: 'wood' } }; }); });
    setPushing(null);
    if (!on) { setPlaying(false); setFrameNo(anim.start); }
  };
  /** The chosen shapes hanging like cloth, or like rope, when it plays. Upright they start held at the top; level, by nothing, so that they lie down over what is under them. */
  const setHangs = (ids: readonly string[]) => {
    const { changeNow } = later;
    const people = new Set((saved?.characters ?? []).map((c) => c.name)), which = new Set((saved?.objects ?? []).filter((o) => ids.includes(o.id) && shaped(o) && !o.person && !(o.group && people.has(o.group))).map((o) => o.id));
    if (!which.size) { setNote(ids.length ? 'A character moves by its bones, so it cannot hang. A shape beside it can, held where it touches it.' : 'Choose a shape first.'); return; }
    playFall.current = true;
    changeNow.current((d) => { d.objects = d.objects.map((o) => (which.has(o.id) && !o.hangs ? { ...withoutFall(o), hangs: startsHanging(saved!.objects.find((x) => x.id === o.id)!) } : o)); });
    setPushing(null);
  };
  /** The chosen cloths and ropes kept as they hang now: shapes that no longer move. */
  const keepHanging = async () => {
    const { changeNow } = later;
    if (!saved) return;
    const problem = await fallsReady(saved), run = withFalls(saved).run, ones = new Set(hangers(saved).filter((o) => chosen.includes(o.id)).map((o) => o.id));
    if (problem || !run?.cloths) { setNote(problem ?? 'How it hangs is still being worked out.'); return; }
    const kept = new Map(keptHanging(saved, run, frameNo, ones).objects.map((o) => [o.id, o]));
    setPlaying(false);
    changeNow.current((d) => { d.objects = d.objects.map((o) => (ones.has(o.id) ? { ...kept.get(o.id)! } : o)); });
    setNote('It keeps this shape now, and no longer moves.');
  };
  const keptHangingNow = (d: SceneDoc) => keptHanging(d, d.run, frameNo);
  const playAgain = () => { setPushing(null); setFrameNo(anim.start); setPlaying(true); };
  /** Every fall made into keys, which the things then follow. */
  const keepFalls = async () => {
    const { changeNow } = later;
    if (!saved) return;
    const problem = await fallsReady(saved), run = withFalls(saved).run;
    if (problem || !run) { setNote(problem ?? 'How it falls is still being worked out.'); return; }
    const kept = new Map(keptAsKeys({ ...saved, run }).objects.map((o) => [o.id, o])), many = fallers(saved).length;
    setPlaying(false);
    changeNow.current((d) => { d.objects = d.objects.map((o) => (o.falls ? { ...kept.get(o.id)!, at: o.at, turn: o.turn } : o)); });
    keysToView();
    setNote(many > 1 ? `${many} things follow keys now, as they fell.` : 'It follows its keys now, as it fell.');
  };

  const addModifier = (type: Exclude<ModifierType, 'combine'>) => {
    const ids = chosen.filter((id) => doc?.objects.some((o) => o.id === id && shaped(o) && (o.modifiers?.length ?? 0) < MAX_MODIFIERS));
    if (!ids.length) return;
    edit(ids, (o) => withModifier(o, type));
  };
  /** Apply: the modifiers down to number `i` made part of the object's mesh. */
  const applyModifier = async (id: string, i: number) => {
    const { changeNow } = later;
    const seen = doc?.objects.find((x) => x.id === id), o = seen && asBuilt(seen);
    if (!o) return;
    await solidsReady({ ...doc!, objects: [o] });
    const problem = solidProblem(o);
    if (problem) { setNote(problem); return; }
    const made = applyModifiers(o, i);
    if (!made) { setNote('That would make too big a mesh to keep'); return; }
    changeNow.current((d) => { d.objects = d.objects.map((x) => (x.id === id ? made : x)); });
    keysToView();
  };
  return {
    setFalls, setHangs, keepHanging, keptHangingNow, playAgain, keepFalls, addModifier, applyModifier,
  };
}

export type WithFallsAndModifiers = WithAddingAndTime & ReturnType<typeof fallsAndModifiers>;
