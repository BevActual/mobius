/**
 * The pictures of a flat game: each is drawn in Paint, or comes from one in Mobius or on this computer. What is painted
 * is in the game again as soon as it is kept there.
 */
import { useEffect, useRef } from 'react';
import { pickFromMobius } from '../../common/between/PickFromMobius';
import { onPaint } from '../../common/media/paint-link';
import type { From } from './PlayFlat';
import { beside, changeLayers, drawnKind, isFlat, layersOf, movesOf, painted, setStrip, type Strip } from './play-flat';
import { addThing, apply, changeKind, freeName, nameOf, type Game, type Patch, type Texts, type Thing } from './play-format';
import { addressOf, drawingsIn, fromPaint, onPage, sawPaint, seenPaint, toPaint } from './play-paint';
import { pictureFor, pictureHere } from './play-picture';

interface Open { path: string; title: string; game: Game | null; texts: Texts | null; thing: Thing | null;
  /** The files as they are when a picture has come, which takes a moment. */
  latest: { readonly current: { path: string; texts: Texts | null; data: Readonly<Record<string, string>>; keep: (file: string, base64: string) => Promise<string | null>; change: (patch: Patch) => void } };
  depths: { layer: number | null } | null; away: boolean; openPaint: (name: string) => void; onLayers: (n: number) => void; onAdded: (made: { kind: string; id: string }) => void; onSaid: (words: string) => void }

export function usePlayDrawn({ path, title, game, texts, thing, latest, depths, away, openPaint, onLayers, onAdded, onSaid }: Open) {
  const now = useRef({ game, texts });
  now.current = { game, texts };
  const aPicture = async (from: From) => (from === 'mobius' ? (await pickFromMobius({ accept: 'picture' }))[0] : await pictureHere());
  /** A picture is kept beside the game, and what it is for is changed once it is there. */
  const keepPicture = async (file: File, then: (at: string, t: Texts) => Patch | undefined) => {
    const { path: at, base64 } = await pictureFor(file, Object.keys(latest.current.data));
    if (latest.current.path !== path) return;
    const wrong = await latest.current.keep(at, base64), { texts: t } = latest.current;
    if (wrong) throw new Error(wrong);
    const patch = t && then(at, t);
    if (patch) latest.current.change(patch);
  };
  const said = (e: unknown) => onSaid(e instanceof Error ? e.message : 'That picture could not be read.');
  /** Opens where a picture of the game is painted, which is made the first time. */
  const inPaint = async (strip: Strip, name: string, link: (name: string, t: Texts) => Patch) => {
    try {
      const all = strip.paint ? await window.mobius.paint?.list() : null;
      if (strip.paint && Array.isArray(all) && all.some((p) => p.name === strip.paint)) { openPaint(strip.paint); return; }
      const base64 = latest.current.data[strip.picture];
      if (!base64) throw new Error('That picture is not in the game any more.');
      const made = await toPaint(name, strip, addressOf(strip.picture, base64)), { texts: t } = latest.current;
      sawPaint(path, made.name, made.modified);
      if (t && latest.current.path === path) latest.current.change(link(made.name, t));
      openPaint(made.name);
    } catch (e) { said(e); }
  };
  const onDrawn = async (kind: string, move: string, from: From) => {
    const k = game?.kinds.get(kind), drawn = k?.look?.drawn, moves = movesOf(k), had = drawn?.moves[move], first = moves[0];
    if (!game || !drawn || !first) return;
    // What it does for the first time is drawn from how it stands.
    if (from === 'paint') { await inPaint(had ?? first[1], `${title}, ${nameOf(game, kind)} ${move}`, (paint, t) => setStrip(t, kind, move, { ...(had ?? { ...first[1] }), paint })); return; }
    const file = await aPicture(from);
    if (!file) return;
    try {
      const seen = await createImageBitmap(file).catch(() => null);
      if (!seen) throw new Error('That picture could not be read.');
      const alone = moves.length === 1 && had !== undefined, ratio = drawn.wide / drawn.high, n = drawingsIn(seen.width, seen.height, alone ? null : ratio), own = seen.width / n / seen.height;
      seen.close();
      await keepPicture(alone || n > 1 ? file : await onPage(file, ratio), (picture, t) => {
        const next = setStrip(t, kind, move, { picture, drawings: n, a_second: n > 1 ? had?.a_second ?? 8 : undefined, paint: undefined } as Partial<Strip>);
        // The only picture of it says what shape it is.
        return alone ? setSize(apply(t, next), kind, drawn.high * own) : next;
      });
    } catch (e) { said(e); }
  };
  const setSize = (t: Texts, kind: string, wide: number) => changeKind(t, kind, (k) => { if (k.look?.drawn) k.look.drawn.wide = Math.round(wide * 100) / 100; });
  const onGround = async (kind: string, from: From) => {
    const tiles = game?.kinds.get(kind)?.look?.ground;
    if (!game || !tiles) return;
    const link = (to: { picture?: string; paint?: string | undefined }) => (t: Texts) => changeKind(t, kind, (k) => { Object.assign(k.look!.ground!, to); });
    if (from === 'paint') { await inPaint({ picture: tiles.picture, ...(tiles.paint && { paint: tiles.paint }) }, `${title}, ${nameOf(game, kind)}`, (paint, t) => link({ paint })(t)); return; }
    const file = await aPicture(from);
    if (file) await keepPicture(file, (picture, t) => link({ picture, paint: undefined })(t)).catch(said);
  };
  const layers = game && texts && isFlat(game) ? layersOf(texts, game.level) : [], layer = depths && depths.layer !== null ? layers[depths.layer] ?? null : null;
  const setLayer = (to: Parameters<Parameters<typeof changeLayers>[2]>[0][number] | null, n: number) => (t: Texts) => changeLayers(t, game!.level, (all) => { if (to) all[n] = to; else all.splice(n, 1); });
  const onLayer = async (from: From) => {
    const n = depths?.layer;
    if (!game || !layer || n === null || n === undefined) return;
    if (from === 'paint') { await inPaint({ picture: layer.picture, ...(layer.paint && { paint: layer.paint }) }, `${title}, ${layer.name}`, (paint, t) => setLayer({ ...layer, paint }, n)(t)); return; }
    const file = await aPicture(from), { paint: _, ...bare } = layer;
    if (file) await keepPicture(file, (picture, t) => setLayer({ ...bare, picture }, n)(t)).catch(said);
  };
  const newLayer = async (from: From) => {
    const file = await aPicture(from);
    if (!file || !game) return;
    await keepPicture(file, (picture, t) => changeLayers(t, game.level, (all) => { all.push({ name: file.name.replace(/\.[a-z0-9]+$/i, ''), picture, away: 40, high: 8, low: -2 }); })).then(() => onLayers(layers.length)).catch(said);
  };
  const newDrawn = async (from: From) => {
    const file = await aPicture(from);
    if (!file || !game) return;
    try {
      const seen = await createImageBitmap(file).catch(() => null);
      if (!seen) throw new Error('That picture could not be read.');
      const ratio = seen.width / seen.height, name = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 60);
      seen.close();
      let made: { kind: string; id: string } | null = null;
      await keepPicture(file, (picture) => {
        const k = drawnKind(game, name, picture, ratio), t = addThing(game, { kind: k.kind, at: beside(thing?.at ?? game.file.start, 1.5) });
        made = { kind: k.kind, id: t.id };
        return { ...k.patch, ...t.patch };
      });
      if (made) onAdded(made);
    } catch (e) { said(e); }
  };
  // What was painted since is in the game again: when it is opened, and while both are on the screen.
  const fetched = useRef<Promise<void>>(Promise.resolve());
  const loaded = !!game && !!texts && isFlat(game);
  useEffect(() => {
    if (!loaded) return undefined;
    const look = () => { fetched.current = fetched.current.then(async () => {
      const g = now.current.game, t = now.current.texts, all = g && t ? painted(g, t) : [];
      if (!all.length) return;
      const there = await window.mobius.paint?.list().catch(() => null), seen = seenPaint(path);
      for (const one of Array.isArray(there) ? there : []) {
        const uses = all.filter((a) => a.name === one.name);
        if (!uses.length || one.modified === seen[one.name]) continue;
        const got = seen[one.name] === undefined ? null : await fromPaint(one.name);
        sawPaint(path, one.name, one.modified);
        if (!got || latest.current.path !== path) continue;
        const had = uses[0]!.picture, at = had.endsWith('.png') ? had : `pictures/${freeName(one.name, (n) => latest.current.data[`pictures/${n}.png`] !== undefined)}.png`;
        if (await latest.current.keep(at, got.base64)) continue;
        for (const u of uses) if (latest.current.texts) latest.current.change(u.to({ picture: at, drawings: got.drawings, a_second: got.aSecond })(latest.current.texts));
      }
    }).catch(() => undefined); };
    look();
    return onPaint(look);
  }, [loaded, path, away]);
  return { layers, layer, setLayer, onDrawn, onGround, onLayer, newLayer, newDrawn };
}
