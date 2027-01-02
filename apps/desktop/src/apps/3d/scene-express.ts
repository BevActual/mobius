/**
 * What a lifelike face does: a few sliders a person would name, each made of the head's own small movements (face.bin,
 * `moves`), and the looks that are made of them. 0 is a face at rest; most sliders go to 1, some also to -1. One with two
 * sides may be given for one side alone, as `smile:l`, its own left.
 */
export interface Express { name: string; /** Only from 0 on. */ up?: true; sides?: true; /** What it takes, to each end: a name ending in `*` stands for the left and the right one. */ plus: Record<string, number>; minus?: Record<string, number> }
export interface Part { name: string; has: Record<string, Express> }
export const EXPRESS: Record<string, Part> = {
  brows: { name: 'Brows', has: {
    browsUp: { name: 'Brows', sides: true, plus: { 'outer_brow_raiser*': 1, 'inner_brow_raiser*': 0.8 }, minus: { 'brow_lowerer*': 1 } },
    browsInner: { name: 'Inner', sides: true, up: true, plus: { 'inner_brow_raiser*': 1 } },
  } },
  lids: { name: 'Eyes', has: {
    eyesAcross: { name: 'Sideways', plus: { 'eyes_look_left*': 1 }, minus: { 'eyes_look_right*': 1 } },
    eyesUp: { name: 'Up, down', plus: { 'eyes_look_up*': 1, 'upper_lid_raiser*': 0.45 }, minus: { 'eyes_look_down*': 1 } },
    lids: { name: 'Lids', sides: true, plus: { 'upper_lid_raiser*': 1 }, minus: { 'eyes_closed*': 1 } },
    squint: { name: 'Squint', sides: true, up: true, plus: { 'lid_tightener*': 1, 'cheek_raiser*': 0.7 } },
  } },
  cheeks: { name: 'Nose and cheeks', has: {
    wrinkle: { name: 'Wrinkle', sides: true, up: true, plus: { 'nose_wrinkler*': 1 } },
    puff: { name: 'Cheeks', sides: true, plus: { 'cheek_puff*': 1 }, minus: { 'cheek_suck*': 1 } },
  } },
  mouth: { name: 'Mouth', has: {
    smile: { name: 'Smile', sides: true, plus: { 'lip_corner_puller*': 1, 'cheek_raiser*': 0.35 }, minus: { 'lip_corner_depressor*': 1 } },
    wide: { name: 'Stretch', sides: true, up: true, plus: { 'lip_stretcher*': 1 } },
    dimple: { name: 'Dimples', sides: true, up: true, plus: { 'dimpler*': 1 } },
    upperLip: { name: 'Upper lip', sides: true, up: true, plus: { 'upper_lip_raiser*': 1 } },
    lowerLip: { name: 'Lower lip', sides: true, up: true, plus: { 'lower_lip_depressor*': 1 } },
    pucker: { name: 'Pucker', up: true, plus: { 'lip_pucker*': 1 } },
    round: { name: 'Round', up: true, plus: { lip_funneler_lb: 1, lip_funneler_lt: 1, lip_funneler_rb: 1, lip_funneler_rt: 1 } },
    press: { name: 'Press', up: true, plus: { 'lip_pressor*': 1, 'lip_tightener*': 0.6 } },
    rollIn: { name: 'Lips in', up: true, plus: { lip_suck_lb: 1, lip_suck_lt: 1, lip_suck_rb: 1, lip_suck_rt: 1 } },
    mouthAcross: { name: 'Sideways', plus: { mouth_left: 1 }, minus: { mouth_right: 1 } },
  } },
  jaw: { name: 'Jaw', has: {
    open: { name: 'Open', up: true, plus: { jaw_drop: 1, tongue_down: 0.6 } },
    shut: { name: 'Lips closed', up: true, plus: { lips_toward: 1 } },
    jawAcross: { name: 'Sideways', plus: { jaw_sideways_left: 1 }, minus: { jaw_sideways_right: 1 } },
    jawOut: { name: 'Forward', up: true, plus: { jaw_thrust: 1 } },
    chin: { name: 'Chin up', up: true, plus: { chin_raiser_b: 1, chin_raiser_t: 0.6 } },
  } },
  tongue: { name: 'Tongue', has: {
    tongue: { name: 'Out', up: true, plus: { tongue_out: 1 } },
    tongueUp: { name: 'Up, down', plus: { tongue_up: 1 }, minus: { tongue_down: 1 } },
    tongueAcross: { name: 'Sideways', plus: { tongue_left: 1 }, minus: { tongue_right: 1 } },
  } },
};
const ALL = new Map(Object.values(EXPRESS).flatMap((p) => Object.entries(p.has)));
export type Look = Readonly<Record<string, number>>;
/** Whole looks, each a place to begin. No face is the same on its left and right: those that would look stiff lean a little. */
export const LOOKS: Record<string, { name: string; face: Look }> = {
  smile: { name: 'Smile', face: { 'smile:l': 0.62, 'smile:r': 0.55, squint: 0.3, dimple: 0.15 } },
  laugh: { name: 'Laugh', face: { smile: 0.95, squint: 0.4, open: 0.38, upperLip: 0.25, browsInner: 0.15 } },
  serious: { name: 'Serious', face: { browsUp: -0.45, press: 0.35, lids: -0.08 } },
  angry: { name: 'Angry', face: { browsUp: -1, squint: 0.1, wrinkle: 0.4, press: 0.6, chin: 0.25, lids: 0.6 } },
  sad: { name: 'Sad', face: { browsInner: 0.85, smile: -0.55, chin: 0.35, lids: -0.08, eyesUp: -0.25 } },
  surprised: { name: 'Surprised', face: { browsUp: 0.9, lids: 0.75, open: 0.4, round: 0.15 } },
  afraid: { name: 'Afraid', face: { browsUp: 0.45, browsInner: 0.7, lids: 0.85, wide: 0.6, open: 0.2, lowerLip: 0.25 } },
  disgusted: { name: 'Disgusted', face: { wrinkle: 0.85, upperLip: 0.5, browsUp: -0.5, smile: -0.35, squint: 0.05, chin: 0.3 } },
  doubting: { name: 'Doubting', face: { 'browsUp:l': 0.85, 'browsUp:r': -0.45, 'smile:l': -0.2, mouthAcross: 0.25, press: 0.25 } },
  thinking: { name: 'Thinking', face: { eyesAcross: 0.55, eyesUp: 0.5, browsUp: 0.2, pucker: 0.25, mouthAcross: -0.3 } },
  wink: { name: 'Wink', face: { 'lids:l': -1, 'squint:l': 0.75, 'squint:r': 0.15, 'smile:l': 0.75, 'smile:r': 0.4 } },
  kiss: { name: 'Kiss', face: { pucker: 0.9, lids: -0.45, browsInner: 0.2 } },
  asleep: { name: 'Eyes closed', face: { lids: -1 } },
};
/** Which of `LOOKS` this is, when it is one. */
export const lookNamed = (look: Look | undefined): string | null => (look ? Object.keys(LOOKS).find((k) => { const a = LOOKS[k]!.face, keys = Object.keys(look); return keys.length === Object.keys(a).length && keys.every((x) => a[x] === look[x]); }) ?? null : null);
/** How far anyone awake holds their upper lids up: the head as it was made looks a little sleepy. A lid that shuts lets go of it. */
export const AWAKE = 0.16;
/** The head's own movements that make up what the sliders say. */
export function movesFor(look: Look | undefined, awake = AWAKE): Map<string, number> {
  const out = new Map<string, number>(), add = (name: string, v: number) => out.set(name, (out.get(name) ?? 0) + v);
  for (const k of new Set(Object.keys(look ?? {}).map((x) => x.replace(/:[lr]$/, '')))) {
    const e = ALL.get(k); if (!e) continue;
    for (const side of ['l', 'r'] as const) {
      const v = (e.sides ? look![`${k}:${side}`] : undefined) ?? look![k] ?? 0, of = v < 0 ? e.minus : e.plus; if (!v || !of) continue;
      for (const [name, share] of Object.entries(of)) if (name.endsWith('*')) add(`${name.slice(0, -1)}_${side}`, share * Math.abs(v)); else if (side === 'l') add(name, share * Math.abs(v));
    }
  }
  if (awake) for (const side of ['l', 'r'] as const) { const open = awake * Math.max(0, 1 - (out.get(`eyes_closed_${side}`) ?? 0)); if (open) add(`upper_lid_raiser_${side}`, open); }
  // A movement has an end, whoever asks for it.
  for (const [name, v] of out) out.set(name, Math.min(1, v));
  return out;
}
/** What is kept of a look read from a file or a model: a name of `LOOKS`, or sliders. */
export function readLook(v: unknown): Look | undefined {
  if (typeof v === 'string') return Object.hasOwn(LOOKS, v) ? LOOKS[v]!.face : undefined;
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v)) { const e = ALL.get(k.replace(/:[lr]$/, '')); if (!e || (k.includes(':') && !e.sides) || typeof x !== 'number' || !Number.isFinite(x)) continue; const n = Math.round(Math.min(1, Math.max(e.minus && !e.up ? -1 : 0, x)) * 1000) / 1000; if (n || k.includes(':')) out[k] = n; }
  return Object.keys(out).length ? out : undefined;
}
export const expressOf = (k: string): Express | undefined => ALL.get(k.replace(/:[lr]$/, ''));
/** How far the eyes are turned, in radians: to its own left, and up. */
export const gazeOf = (look: Look | undefined): [number, number] => { const a = look?.eyesAcross ?? 0, u = look?.eyesUp ?? 0; return [a * 0.56, u * (u > 0 ? 0.42 : 0.5)]; };
