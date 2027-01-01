import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { engineReady, play, type Player } from './studio-engine';
import { GROOVES, ringsOf, roundOf, setWay, type Groove, type Ring } from './studio-start';
import { exampleStart } from '../../common/library/examples';
import type { NotesState } from '../../common/library/useNotes';
import { barBeats, parseSong, writeSong, type Song } from './song-format';
import { applyOwnTemplate, type OwnTemplate } from './studio-templates';
import { startPage } from '../../common/library/NotesSidebar';

/**
 * Music with no song open (docs/design/looks 96-music, 1-start): six grooves, each a disc of its own notes. Resting on
 * one plays it, pressing it makes it a song of the person's own. Under them, the other ways to begin.
 */

/** How long the pointer rests on a groove before it plays, so crossing the page is silent. */
const REST = 260;
const SIZE = 96;

/** A song's tracks as rings, the first outermost; a line goes round them as it plays. */
function Disc({ rings, line }: { rings: readonly Ring[]; line: (el: SVGPathElement | null) => void }) {
  const inner = SIZE * 0.3, gap = (SIZE - inner) / Math.max(1, rings.length), width = Math.min(9, gap * 0.62);
  const at = (r: number, turn: number) => `${(r * Math.sin(turn * 2 * Math.PI)).toFixed(2)} ${(-r * Math.cos(turn * 2 * Math.PI)).toFixed(2)}`;
  return (
    <svg className="studio-spin-disc" viewBox={`${-SIZE - 6} ${-SIZE - 6} ${2 * SIZE + 12} ${2 * SIZE + 12}`} aria-hidden="true">
      {rings.map((ring, i) => {
        const r = SIZE - gap * (i + 0.5);
        // A hair between one sound and the next, however near they are; one all the way round is two halves.
        const arcs = ring.at.flatMap(({ from, to }) => { const end = Math.max(from + 0.004, to - 0.005); return end - from > 0.5 ? [[from, from + 0.5], [from + 0.5, end]] as const : [[from, end]] as const; });
        return (
          <g key={i} style={{ ['--ring' as string]: `var(--c-${ring.color})` }}>
            <circle r={r} strokeWidth={width} />
            <path strokeWidth={width} d={arcs.map(([a, b]) => `M${at(r, a)}A${r} ${r} 0 0 1 ${at(r, b)}`).join('')} />
          </g>
        );
      })}
      <path ref={line} className="studio-spin-line" d={`M0 ${-inner * 0.95}V${-SIZE - 3}`} />
      <circle className="studio-spin-hub" r={inner * 0.72} />
      <path className="studio-spin-play" d="M-5 -7 8 0-5 7Z" />
      <path className="studio-spin-pause" d="M-4 -6V6M4 -6V6" />
    </svg>
  );
}

function GrooveCard({ name, line, tempo, song, part, onOpen, heard, setHeard }: {
  name: string; line: string; tempo: number | null; song: Song | null; part?: Groove['part']; onOpen: () => void;
  /** Which groove is playing, so only one ever is. */
  heard: boolean; setHeard: (on: boolean) => void;
}) {
  const needle = useRef<SVGPathElement | null>(null);
  const rest = useRef(0);
  useEffect(() => () => window.clearTimeout(rest.current), []);
  useEffect(() => {
    if (!heard || !song) return undefined;
    let player: Player | null = null, frame = 0, gone = false;
    const { from, to } = roundOf(song, part);
    void engineReady().then(() => {
      if (gone) return;
      player = play(song, from, { from, to });
      const turn = () => {
        // Round once every four bars, as the rings are drawn.
        const round = ((player!.beat() - from) / (4 * barBeats(song))) % 1;
        needle.current?.style.setProperty('rotate', `${(round * 360).toFixed(2)}deg`);
        frame = requestAnimationFrame(turn);
      };
      turn();
    });
    return () => { gone = true; cancelAnimationFrame(frame); player?.stop(); };
  }, [heard, song]); // eslint-disable-line react-hooks/exhaustive-deps
  const over = () => { window.clearTimeout(rest.current); rest.current = window.setTimeout(() => setHeard(true), REST); };
  const away = () => { window.clearTimeout(rest.current); setHeard(false); };
  return (
    <button type="button" className="studio-spin" data-playing={heard || undefined} aria-label={`${name}: ${line}`} title="Press Space to hear it, Enter to make it yours"
      onPointerEnter={(e) => { if (e.pointerType !== 'touch') over(); }} onPointerLeave={away} onBlur={away}
      onKeyDown={(e) => { if (e.key === ' ') { e.preventDefault(); if (!e.repeat) setHeard(!heard); } }} onKeyUp={(e) => { if (e.key === ' ') e.preventDefault(); }}
      onClick={() => { away(); onOpen(); }}>
      <Disc rings={song ? ringsOf(song, part?.from) : []} line={(el) => { needle.current = el; }} />
      <span className="studio-spin-name">{name}</span>
      <span className="studio-spin-tempo">{tempo ? `${Math.round(tempo)} bpm` : ''}</span>
      <span className="studio-spin-about">{line}</span>
    </button>
  );
}

const ICONS = {
  song: 'M3.500 5h9M3.500 9h6M3.500 13h4M12 15.500a2 2 0 1 1-1-1.700V7.500l5.500-1.500v7.500a2 2 0 1 1-1-1.700',
  hum: 'M10 3a2.6 2.6 0 0 0-2.600 2.600v4a2.600 2.600 0 0 0 5.200 0v-4A2.600 2.600 0 0 0 10 3ZM4.500 9.500a5.500 5.500 0 0 0 11 0M10 15v2.500',
  keys: 'M3 5h14v10H3ZM7.700 5v6M12.300 5v6M7.700 11v4M12.300 11v4', sound: 'M10 3v9M6.500 8.500 10 12l3.500-3.500M4 16h12', empty: 'M10 4v12M4 10h12',
};
function WayIn({ icon, name, line, onClick }: { icon: keyof typeof ICONS; name: string; line: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="studio-way" onClick={onClick}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d={ICONS[icon]} /></svg>
      <span><b>{name}</b><small>{line}</small></span>
    </button>
  );
}

const blank = () => { const s = parseSong(''); return 'song' in s ? s.song : null; };

export function StudioStart({ songs, folder, own }: { songs: NotesState; folder: string; own: readonly OwnTemplate[] }) {
  const [made, setMade] = useState<ReadonlyMap<string, Song>>(new Map());
  const [heard, setHeard] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let gone = false;
    for (const g of GROOVES) void g.song().then((s) => { if (s && !gone) setMade((m) => new Map(m).set(g.id, s)); });
    // Opened now, so the first groove rested on plays at once.
    void engineReady();
    return () => { gone = true; };
  }, []);
  const make = useCallback((name: string, song: Song) => { void startPage(songs, { id: name, name, title: name, content: writeSong(song) }, folder); }, [songs, folder]);
  const hear = (id: string) => (on: boolean) => setHeard((now) => (on ? id : now === id ? null : now));
  const open = (g: Groove) => { if (g.id === 'film') exampleStart('studio', songs, folder).run(); else { const s = made.get(g.id); if (s) make(g.name, s); } };
  const sound = (file: File | undefined) => {
    const s = blank();
    if (!file || !s) return;
    setWay({ kind: 'sound', file });
    make(file.name.replace(/\.[^.]+$/, '') || 'A sound', s);
  };
  const begin = (kind: 'song' | 'hum' | 'keys', name: string) => { const s = blank(); if (s) { setWay({ kind }); make(name, s); } };
  const yours = useMemo(() => own.flatMap((t) => { const s = blank(); return s && applyOwnTemplate(s, t) ? [{ name: t.name, song: s }] : []; }), [own]);
  return (
    <div className="studio-first" data-over={over || undefined}
      onDragOver={(e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); setOver(false); sound(e.dataTransfer.files[0]); }}>
      <header><h2>Start with something that plays</h2><p>Rest on one to hear it. Press it and it is yours to change.</p></header>
      <div className="studio-spins" role="group" aria-label="Grooves to start from">
        {GROOVES.map((g) => <GrooveCard key={g.id} name={g.name} line={g.line} tempo={made.get(g.id)?.tempo ?? null} song={made.get(g.id) ?? null} part={g.part} heard={heard === g.id} setHeard={hear(g.id)} onOpen={() => open(g)} />)}
        {yours.map((t) => <GrooveCard key={`own:${t.name}`} name={t.name} line="Your own template" tempo={t.song.tempo} song={t.song} heard={heard === `own:${t.name}`} setHeard={hear(`own:${t.name}`)} onOpen={() => make(t.name, t.song)} />)}
      </div>
      <div className="studio-ways" role="group" aria-label="Other ways to begin">
        <WayIn icon="song" name="A song from words" line="Sung, on tracks of its own" onClick={() => begin('song', 'New song')} />
        <WayIn icon="hum" name="Hum a tune" line="It becomes notes" onClick={() => begin('hum', 'Hummed tune')} />
        <WayIn icon="keys" name="Play it in" line="With your keys or a keyboard" onClick={() => begin('keys', 'Played tune')} />
        <WayIn icon="sound" name="Drop in a sound" line="A loop, a song, a recording" onClick={() => pick.current?.click()} />
        <WayIn icon="empty" name="Empty song" line="Ctrl+N" onClick={() => { const s = blank(); if (s) make('Untitled', s); }} />
      </div>
      <input ref={pick} type="file" accept="audio/*,.wav,.mid,.midi" hidden aria-hidden="true" onChange={(e) => { sound(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
