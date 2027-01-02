/** What a thing's parts are made of, chosen from a gallery and seen on the thing before it is taken. */
import { useEffect, useRef, useState } from 'react';
import { Button, Menu, Popover, TextField } from '../../ui';
import { nameOf, partsOf, type Game, type Paper, type Part, type Texts } from './play-format';
import { asWords, bumpWords, madeSurface, ownSurfaces, shineWords, surfaceName, surfaceOf, SURFACES } from './play-surfaces';
import { Amount, ColourOf, rounded } from './PlayPanels';

const BALLS = Object.fromEntries(Object.entries(import.meta.glob<string>('../../assets/surfaces/*.webp', { eager: true, query: '?url', import: 'default' })).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -5), url]));
const GROUPS = [...new Set(SURFACES.map((s) => s.group))];
const HAS = 'In this game', MOST_PARTS = 8;
const fileName = (path: string) => asWords(path.slice(path.lastIndexOf('/') + 1).replace(/\.[a-z]+$/i, ''));
const made = (p: Part, texts: Texts): string => (p.madeOf ? madeSurface(texts, p.madeOf)?.name ?? surfaceName(p.madeOf) : p.picture ? fileName(p.picture) : 'Plain color');

interface Choice { key: string; name: string; group: string; look: string | undefined; to: Paper }

export function Surfaces({ game: g, kind, texts, data, onPaper, onTry, onColour, onPicture, onMake }: { game: Game; kind: string; texts: Texts; /** The game's pictures, by their files. */ data: Readonly<Record<string, string>>; onPaper: (part: string, to: Paper) => void; /** It is looked at on the thing, and nothing is changed by it. */ onTry: (part: string, to: Paper | null) => void; /** A part has another color. */ onColour: (part: string, colour: string) => void; /** One from Mobius or this computer is chosen for it. */ onPicture: (part: string, from: 'mobius' | 'computer') => void; /** A surface is made for it, or the one it has is changed. */ onMake: (part: string, change: string | null) => void }) {
  const parts = partsOf(g, kind).slice(0, MOST_PARTS), [open, setOpen] = useState<string | null>(null), [last, setLast] = useState<string | null>(null);
  if (!parts.length) return null;
  const pictured = (file: string) => `data:image/${file.endsWith('.svg') ? 'svg+xml' : file.endsWith('.png') ? 'png' : 'jpeg'};base64,${data[file]}`;
  const files = Object.keys(data), own: Choice[] = [
    ...ownSurfaces(files, texts).map(({ id, file, name, metres }) => ({ key: id, name, group: HAS, look: pictured(file), to: { madeOf: id, ...(metres && { across: metres }) } })),
    ...files.filter((f) => f.startsWith('pictures/')).map((f) => ({ key: f, name: fileName(f), group: HAS, look: pictured(f), to: { picture: f } })),
  ];
  const all = [...own, ...SURFACES.map((s) => ({ key: s.id, name: s.name, group: s.group, look: BALLS[s.id], to: { madeOf: s.id } }))];
  const nameOfPart = (p: Part) => p.name || nameOf(g, kind), covered = (p: Part) => Boolean(p.madeOf || p.picture);
  // What is set is set of one part: the one that was changed last, or the first there is anything to set of.
  const now = parts.find((p) => p.name === last && covered(p)) ?? parts.find(covered);
  return (
    <div className="play-group play-surfaces">
      <h3>What it is made of</h3>
      {parts.map((p) => {
        const name = nameOfPart(p), is = p.madeOf ?? p.picture, look = all.find((c) => c.key === is)?.look;
        return (
          <div key={p.name} className="play-surface">
            <span>{name}</span>
            <div>{!is && <ColourOf label={`Color of ${name.toLowerCase()}`} value={p.colour} onSet={(c) => onColour(p.name, c)} />}
              <Popover label={`What ${name.toLowerCase()} is made of`} className="play-gallery" side="left" open={open === p.name} onOpenChange={(o) => { setOpen(o ? p.name : null); if (o) setLast(p.name); }}
                trigger={<button type="button" className="play-pick" aria-label={`${name} is made of: ${made(p, texts).toLowerCase()}`}>{made(p, texts)}</button>}>
                <Gallery all={all} is={is} onTry={(to) => onTry(p.name, to)} onPicture={(from) => { setOpen(null); onPicture(p.name, from); }} onMake={() => { setOpen(null); onMake(p.name, null); }} onPick={(to) => { setOpen(null); onPaper(p.name, to); }} />
              </Popover>
              {look && <img className="play-ball" src={look} alt="" draggable={false} data-flat={!surfaceOf(is) || undefined} />}</div>
          </div>
        );
      })}
      {now && <div className="play-surface-set" role="group" aria-label={`${made(now, texts)}, on ${nameOfPart(now).toLowerCase()}`}>
        {parts.length > 1 && <h3>{`${made(now, texts)}, on ${nameOfPart(now).toLowerCase()}`}</h3>}
        <Amount label="One picture covers" value={now.across} min={0.1} max={20} step={0.1} scale="log" format={(v) => `${rounded(v)} m`} onSet={(v) => onPaper(now.name, { across: rounded(v) })} />
        {now.madeOf && <>
          <Amount label="Bumps" value={now.bumps ?? 1} min={0} max={2} step={0.1} format={bumpWords} onSet={(v) => onPaper(now.name, { bumps: rounded(v, 10) })} />
          <Amount label="Shine" value={now.shine ?? 1} min={0} max={2} step={0.1} format={shineWords} onSet={(v) => onPaper(now.name, { shine: rounded(v, 10) })} />
          <div className="play-surface"><span>Tint</span><div><ColourOf label={`Tint of ${nameOfPart(now).toLowerCase()}`} value={now.tint ?? '#ffffff'} onSet={(tint) => onPaper(now.name, { tint })} /></div></div>
          {madeSurface(texts, now.madeOf) && <Button onClick={() => onMake(now.name, now.madeOf)}>{`Change ${made(now, texts).toLowerCase()}…`}</Button>}
        </>}
      </div>}
    </div>
  );
}

/** How long one rests on a surface before it is seen on the thing, in milliseconds. */
const RESTS = 140;
function Gallery({ all, is, onPick, onTry, onPicture, onMake }: { all: readonly Choice[]; is: string | null; onPick: (to: Paper) => void; onTry: (to: Paper | null) => void; onPicture: (from: 'mobius' | 'computer') => void; onMake: () => void }) {
  const [find, setFind] = useState(''), wait = useRef<number | undefined>(undefined), leave = useRef(onTry);
  leave.current = onTry;
  const rest = (to: Paper | null) => { window.clearTimeout(wait.current); wait.current = window.setTimeout(() => leave.current(to), RESTS); };
  useEffect(() => () => { window.clearTimeout(wait.current); leave.current(null); }, []);
  const said = find.trim().toLowerCase(), shown = all.filter((c) => !said || `${c.name} ${c.group}`.toLowerCase().includes(said));
  return (
    <>
      <div className="play-balls" onPointerLeave={() => rest(null)}>
        {[HAS, ...GROUPS].filter((group) => shown.some((c) => c.group === group)).map((group) => (
          <section key={group} aria-label={group}><h3>{group}</h3>
            <div>{shown.filter((c) => c.group === group).map((c) => <button key={c.key} type="button" aria-pressed={c.key === is} onPointerEnter={() => rest(c.to)} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) rest(c.to); }} onClick={() => onPick(c.to)}><img src={c.look} alt="" draggable={false} data-flat={c.group === HAS || undefined} /><span>{c.name}</span></button>)}</div>
          </section>
        ))}
        {!shown.length && <p className="muted">Nothing here is called that.</p>}
      </div>
      <footer>
        <TextField label="Find a surface" hideLabel placeholder="Find a surface" value={find} onChange={setFind} />
        <button type="button" onClick={onMake}>Make a new one…</button>
        <button type="button" onClick={() => onPick({ picture: null })}>A plain color</button>
        <Menu label="A picture of mine" entries={[{ label: 'From Mobius…', run: () => onPicture('mobius') }, { label: 'From this computer…', run: () => onPicture('computer') }]} trigger={<button type="button">A picture of mine…</button>} />
      </footer>
    </>
  );
}
