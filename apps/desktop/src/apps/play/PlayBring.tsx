/** "From 3D": something made in 3D, or a model file, chosen to go in the game. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FoundEntry } from '@mobius/shared';
import { fileAsBase64, workspaceFile } from '../../common/between/file-out';
import { WorkTiles } from '../../common/between/PickFromMobius';
import { shownName } from '../../common/library/files-view';
import { appOf } from '../../things';
import { Button, Dialog } from '../../ui';
import type { MoveName } from '../3d/scene-character';
import type { Game } from './play-format';
import type { Brought } from './play-model';

/** What is in the games already is not offered again. */
const model = (path: string) => appOf(path) !== 'play' && (/\.glb$/i.test(path) || (appOf(path) === 'scene' && /\.json$/i.test(path)));
const SHOWN = 60;
/** What someone made in 3D can do in a game: more than they do in their scene, for what the game may ask of them. */
const BRINGS: readonly MoveName[] = ['stand', 'walk', 'run', 'jump', 'punch', 'sword', 'roll', 'push', 'talk', 'sit', 'wave', 'dance', 'fall'];

/** The model of a scene as 3D gives it to a game, its people with their moves, or a file as it is. */
async function read(path: string): Promise<{ title: string; bytes: Uint8Array }> {
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.(json|glb)$/i, '');
  if (/\.glb$/i.test(path)) return { title, bytes: new Uint8Array(await (await workspaceFile(path)).arrayBuffer()) };
  const { sceneGlb, sceneOf } = await import('../3d/scene-give'), inside = path.slice(path.indexOf('/') + 1);
  return { title, bytes: await sceneGlb(inside, await sceneOf(inside), title, undefined, { moves: BRINGS }) };
}

export function PlayBring({ game, files, onBring, onClose }: { game: Game; /** The models it has. */ files: readonly string[]; onBring: (brought: Brought, base64: string) => Promise<string | null>; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [all, setAll] = useState<FoundEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null), file = useRef<HTMLInputElement>(null), closed = useRef(false);
  useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);
  useEffect(() => {
    void window.mobius.files?.recent?.(500).then((got) => { if (!closed.current) setAll('entries' in got ? got.entries.filter((e) => e.type === 'file' && model(e.path)) : []); }).catch(() => setAll([]));
  }, []);
  const q = query.trim().toLowerCase();
  const list = useMemo(() => (all ?? []).filter((e) => shownName(e).toLowerCase().includes(q)).slice(0, SHOWN), [all, q]);
  const use = async (from: () => Promise<{ title: string; bytes: Uint8Array }>) => {
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const { title, bytes } = await from(), { modelKind } = await import('./play-model');
      const brought = modelKind(game, title, bytes, files);
      const wrong = closed.current ? null : await onBring(brought, await fileAsBase64(new File([brought.bytes as Uint8Array<ArrayBuffer>], brought.file)));
      if (wrong) throw new Error(wrong);
    } catch (e) {
      if (!closed.current) { setProblem(e instanceof Error ? e.message : 'That could not be read.'); setBusy(false); }
    }
  };
  return (
    <Dialog open wide className="pick-mobius" title="Bring in from 3D" initialFocus={field} onOpenChange={(o) => { if (!o) onClose(); }}
      actions={<><Button disabled={busy} onClick={() => file.current?.click()}>From this computer…</Button><Button onClick={onClose}>Cancel</Button></>}>
      <input ref={file} type="file" accept=".glb" hidden aria-label="A model from this computer" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void use(async () => ({ title: f.name.replace(/\.glb$/i, ''), bytes: new Uint8Array(await f.arrayBuffer()) })); }} />
      <input ref={field} type="search" className="side-search" aria-label="Search what is made in 3D" placeholder="Search what is made in 3D" value={query} onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && q && list[0]) { e.preventDefault(); const { path } = list[0]; void use(() => read(path)); } else if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }} />
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {busy && <p className="muted" role="status">Getting it ready…</p>}
      <WorkTiles label={q ? 'Found' : 'Made in 3D'} list={list} busy={busy} loading={all === null} field={field} onPress={(path) => void use(() => read(path))} />
      {all !== null && list.length === 0 && <p className="note-empty">{q ? `Nothing in 3D is called “${query.trim()}”.` : 'Nothing is made in 3D yet. A .glb file from this computer can come in too.'}</p>}
    </Dialog>
  );
}
