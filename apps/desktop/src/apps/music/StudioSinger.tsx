import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { MyVoice } from '@mobius/shared';
import { Button } from '../../ui';
import { SetUp, useStatus } from './StudioSing';
import { StudioNewSinger } from './StudioNewSinger';
import { curvePath, loadPitch, type PitchAnalysis } from './studio-pitch';
import { lyricWords, noteLyrics, wordsOnNotes, type SungNote } from './studio-sing';
import { clipKey, drawOver, keptPrints, rays, reachOf, reachWords, singerCards, singerOf, singing, stretchTo, sungView, timeOfWords, tryName, wholeWord, type SingerCard, type VoicePrint, type Words } from './studio-singer';
import type { ArrangeClip, Sung } from './song-format';
import './studio-singer.css';

/** A singer's picture: how loud each part of the voice is, low to high, round a circle. */
export function SingerPicture({ print, color, size = 62, play }: { print?: VoicePrint | undefined; color: string; size?: number; play?: 'play' | 'stop' }) {
  const mid = size / 2, inner = mid * 0.44;
  return (
    <svg className="singer-picture" viewBox={`0 0 ${size} ${size}`} aria-hidden="true" style={{ '--sc': color.startsWith('var') || color.startsWith('color-mix') ? color : `var(--c-${color})`, '--size': `${size}px` } as CSSProperties}>
      <circle cx={mid} cy={mid} r={inner - size / 21} />
      {rays(print).map((v, i, all) => {
        const a = (i / all.length) * 2 * Math.PI - Math.PI / 2, out = inner + mid * (0.08 + v * 0.44);
        const p = (r: number) => `${(mid + Math.cos(a) * r).toFixed(1)} ${(mid + Math.sin(a) * r).toFixed(1)}`;
        return <path key={i} d={`M${p(inner + 1)}L${p(out)}`} strokeWidth={size / 34} opacity={0.5 + 0.5 * v} />;
      })}
      {play === 'play' && <path className="singer-picture-play" d={`M${mid - inner * 0.24} ${mid - inner * 0.38}L${mid + inner * 0.42} ${mid}L${mid - inner * 0.24} ${mid + inner * 0.38}Z`} />}
      {play === 'stop' && <rect className="singer-picture-play" x={mid - inner * 0.28} y={mid - inner * 0.28} width={inner * 0.56} height={inner * 0.56} rx="1.5" />}
    </svg>
  );
}

/** A take's own pitch line, read once by the engine; null until it is, or where there is no engine. */
function useTake(songPath: string, file: string | undefined): PitchAnalysis | null {
  const [got, setGot] = useState<{ file: string; pitch: PitchAnalysis | null } | null>(null);
  useEffect(() => {
    if (!file) return;
    let live = true;
    void loadPitch(songPath, file).then((pitch) => { if (live) setGot({ file, pitch }); });
    return () => { live = false; };
  }, [songPath, file]);
  // The last line stays up while a new take's is read, so choosing between tries does not blink.
  return got?.pitch ?? null;
}

function TryLine({ songPath, file, span, range }: { songPath: string; file: string; span: { from: number; to: number }; range: { lo: number; hi: number } }) {
  const take = useTake(songPath, file);
  return (
    <svg className="singer-try-line" viewBox={`0 0 120 ${range.hi - range.lo + 1}`} preserveAspectRatio="none" aria-hidden="true">
      {take && <path d={curvePath(take, span.from, Math.max(0.05, span.to - span.from), range, 120)} />}
    </svg>
  );
}

/**
 * Who sings a sung clip, in the place an instrument has on other tracks: the row of singers, the words on their notes
 * with the line really sung, and, once words are chosen, tries of only those words to pick from.
 */
export function StudioSinger({ clip, trackId, songPath, notesNow, onHear }: {
  clip: ArrangeClip & { sung: Sung };
  trackId: string;
  songPath: string;
  /** The notes of the clip it was sung from as they are now, when that clip is still there. */
  notesNow: SungNote[] | null;
  /** Plays the song over this stretch of the clip, in seconds from its start. */
  onHear: (from: number, to: number) => void;
}) {
  const { sung } = clip;
  const key = clipKey(songPath, trackId, clip.id);
  useSyncExternalStore(singing.subscribe, singing.all);
  const now = singing.get(key);
  const music = window.mobius?.music;
  const [mine, setMine] = useState<readonly MyVoice[]>([]);
  const [prints, setPrints] = useState(keptPrints);
  const [making, setMaking] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [line, setLine] = useState<{ at: number; pitch: number }[]>([]);
  const [status, setStatus] = useStatus(true, music?.singStatus, music?.onSing);
  useEffect(() => {
    let live = true;
    void window.mobius?.preferences?.get().then((p) => { if (live) setMine(p.myVoices ?? []); }, () => {});
    const stop = window.mobius?.preferences?.onChange?.((p) => { if (live) { setMine(p.myVoices ?? []); setPrints(keptPrints()); } });
    return () => { live = false; stop?.(); };
  }, []);
  // Another clip: nothing half written or drawn comes along.
  useEffect(() => { setWriting(null); setDrawing(false); setLine([]); }, [key]);

  const cards = useMemo(() => singerCards(mine, prints), [mine, prints]);
  const current = singerOf(cards, sung);
  const card = cards.find((c) => c.id === now.singer) ?? current;
  const reach = reachOf(card);
  const needs = !!status?.available && status.state !== 'ready';
  const view = useMemo(() => sungView(sung), [sung]);
  const take = useTake(songPath, sung.file);
  const wordsId = useId();
  const words = now.words;
  const part = notesNow?.length ? notesNow : sung.notes;

  // The singer it has is in view when the card opens, and once another is made.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { row.current?.querySelector('[aria-checked="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [card?.id, !!words]); // eslint-disable-line react-hooks/exhaustive-deps

  const sing = (as: SingerCard | null = card) => {
    if (!as) return;
    const next = wordsOnNotes(part, writing ?? noteLyrics(sung.notes));
    setWriting(null);
    void singing.whole(key, songPath, { ...sung, notes: next }, as, baseName(clip, sung));
  };
  const choose = (next: Words | undefined) => {
    if (now.working) return;
    setDrawing(false);
    setLine([]);
    if (next) singing.set(key, { words: next, tries: [], chosen: 0, problem: undefined });
    else singing.set(key, { words: undefined, tries: [], chosen: 0, problem: undefined });
  };
  const again = () => {
    if (!words) return;
    setDrawing(false);
    void singing.words(key, songPath, sung, words, baseName(clip, sung), line).then(() => setLine([]));
  };
  const pick = (i: number) => {
    const t = now.tries[i];
    if (!t || !words) return;
    if (i !== now.chosen) singing.set(key, { chosen: i, arrived: { ...sung, file: t.file } });
    const span = timeOfWords(sung.notes, words);
    onHear(Math.max(0, span.from - 0.4), span.to + 0.2);
  };
  /** Leaves the words as they were, whichever try was being heard. */
  const leave = () => {
    if (now.tries[0] && now.chosen > 0) singing.set(key, { arrived: { ...sung, file: now.tries[0].file } });
    choose(undefined);
  };
  const tries = words ? (now.tries.length ? now.tries : [{ file: sung.file, seed: sung.seed }]) : [];

  return (
    <section className="singer-card" aria-label="Singer" data-words={words ? true : undefined}
      onKeyDown={(e) => { if (e.key === 'Escape' && words && !now.working) { e.stopPropagation(); leave(); } }}>
      <header className="singer-head">
        {words && card ? <><SingerPicture print={current?.print} color={current?.color ?? card.color} size={28} /><h4>{sung.name || current?.name}</h4></> : <h4>Singer</h4>}
        {reach && <span className="singer-reach">{reachWords(reach)}</span>}
      </header>
      {!words && (
        <div className="singer-row">
          <div ref={row} className="singer-row-list" role="radiogroup" aria-label="Singer" onKeyDown={(e) => moveChoice(e, cards, card, (id) => singing.set(key, { singer: id, problem: undefined }))}>
            {cards.map((c) => (
              <button key={c.id} type="button" role="radio" className="singer-one" aria-checked={c === card} tabIndex={c === card || (!card && c === cards[0]) ? 0 : -1} aria-label={c.trait ? `${c.name}, ${c.trait}` : c.name} disabled={!!now.working}
                onClick={() => singing.set(key, { singer: c.id, problem: undefined })}>
                <SingerPicture print={c.print} color={c.color} />
                <span className="singer-name">{c.name}</span>
                <span className="singer-trait">{c.trait}</span>
              </button>
            ))}
          </div>
          <button type="button" className="singer-one singer-new" onClick={() => setMaking(true)}>
            <span className="singer-plus" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20"><path d="M10 4v12M4 10h12" /></svg></span>
            <span className="singer-name">New singer</span>
          </button>
        </div>
      )}
      <Sheet view={view} take={take} words={words} writing={writing !== null} drawing={drawing} line={line} onLine={setLine} onWords={choose} busy={!!now.working} />
      {writing !== null && (
        <div className="singer-write">
          <label htmlFor={wordsId} className="sr-only">Words</label>
          <textarea id={wordsId} className="ui-field-input" rows={2} maxLength={4000} spellCheck autoFocus value={writing} placeholder="One word a note. A dash holds the word before." onChange={(e) => setWriting(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setWriting(null); } }} />
        </div>
      )}
      {words && (
        <div className="singer-tries">
          <div className="singer-tries-list" role="radiogroup" aria-label="Tries of the chosen words">
            {tries.map((t, i) => (
              <button key={t.file} type="button" role="radio" className="singer-try" aria-checked={i === now.chosen} aria-label={`${tryName(i)}${t.drawn ? ', to your line' : ''}: use and hear it`} onClick={() => pick(i)}>
                <span className="singer-try-play" aria-hidden="true"><svg viewBox="0 0 10 10" width="10" height="10"><path d="M2.5 1.2v7.6L8.8 5z" /></svg></span>
                <span>{tryName(i)}</span>
                <TryLine songPath={songPath} file={t.file} span={timeOfWords(sung.notes, words)} range={view.range} />
              </button>
            ))}
          </div>
        </div>
      )}
      {now.working && <div className="singer-working"><progress aria-label={now.working} /><span aria-live="polite">{now.working} A minute of singing takes a few minutes.</span></div>}
      {now.problem && <p className="field-error" role="alert">{now.problem}</p>}
      {needs && status && <SetUp status={status} what="singing" onSetup={() => void music?.singSetup?.().then((r) => { if (r && 'state' in r) setStatus(r); }, () => {})} onStop={() => void music?.singCancel?.()} />}
      <footer className="singer-foot">
        {words ? <>
          <Button disabled={!!now.working || needs || (drawing && line.length < 2)} onClick={again}>{line.length > 1 ? 'Sing the line' : 'Try again'}</Button>
          <Button disabled={!!now.working || needs} aria-pressed={drawing} onClick={() => { setDrawing(!drawing); setLine([]); }}>{drawing ? 'Stop drawing' : 'Draw the line'}</Button>
          <span className="singer-note">{drawing ? 'Draw over the notes how the voice should move.' : 'Only the chosen words are sung again. The rest stays as it was.'}</span>
          <Button kind="primary" disabled={!!now.working} onClick={() => choose(undefined)}>Keep</Button>
        </> : <>
          <Button kind="primary" disabled={!!now.working || needs || !card} onClick={() => sing()}>{card && card !== current ? `Sing it as ${card.name}` : 'Sing it again'}</Button>
          {writing === null
            ? <Button disabled={!!now.working} onClick={() => setWriting(noteLyrics(sung.notes))}>Write words</Button>
            : <Button kind="quiet" onClick={() => setWriting(null)}>Leave the words</Button>}
          <span className="singer-note">{writing !== null ? wordsCount(lyricWords(writing), part.length) : take ? `The line is what ${sung.name || 'the voice'} sang` : ''}</span>
        </>}
      </footer>
      {making && <StudioNewSinger current={card} cards={cards} canSing={!needs} onClose={() => setMaking(false)}
        onKept={(voice, singNow) => {
          setPrints(keptPrints());
          setMine((m) => [...m.filter((x) => x.name !== voice.name), voice]);
          setMaking(false);
          singing.set(key, { singer: `mine:${voice.name}`, problem: undefined });
          if (singNow) sing({ id: `mine:${voice.name}`, name: voice.name, trait: 'made by you', color: 'teal', voice: voice.voice, tune: voice.tune });
        }} />}
    </section>
  );
}

const wordsCount = (words: number, notes: number): string =>
  words === 0 ? `${notes} ${notes === 1 ? 'note' : 'notes'}, sung to “la” with no words` : words > notes ? `${words} words for ${notes} notes: the last ${words - notes === 1 ? 'one is' : `${words - notes} are`} left out` : `${words} of ${notes} notes have words`;
/** What the take is a take of, for its file's name: the clip's name without its singer. */
const baseName = (clip: ArrangeClip, sung: Sung): string => (clip.name ?? 'Vocal').replace(` (${sung.name}`, '\u0000').split('\u0000')[0]!.trim().slice(0, 50) || 'Vocal';

function moveChoice(e: KeyboardEvent<HTMLDivElement>, cards: readonly SingerCard[], card: SingerCard | null, choose: (id: string) => void) {
  const by = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  if (!by) return;
  e.preventDefault();
  const at = Math.min(cards.length - 1, Math.max(0, (card ? cards.indexOf(card) : 0) + by));
  choose(cards[at]!.id);
  const row = e.currentTarget;
  requestAnimationFrame(() => { const one = row.querySelectorAll<HTMLElement>('[role="radio"]')[at]; one?.focus(); one?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); });
}

/** The notes as sung with their words under them, the take's own line over them, and the words chosen. */
function Sheet({ view, take, words, writing, drawing, line, onLine, onWords, busy }: {
  view: ReturnType<typeof sungView>;
  take: PitchAnalysis | null;
  words: Words | undefined;
  writing: boolean;
  drawing: boolean;
  line: readonly { at: number; pitch: number }[];
  onLine: (line: { at: number; pitch: number }[]) => void;
  onWords: (words: Words) => void;
  busy: boolean;
}) {
  const { notes, range, seconds } = view;
  const rows = range.hi - range.lo + 1;
  const plot = useRef<HTMLDivElement>(null);
  const press = useRef<Words | null>(null);
  const [reaching, setReaching] = useState<Words | null>(null);
  const stroke = useRef<{ at: number; pitch: number }[] | null>(null);
  const x = (s: number) => `${(s / seconds) * 100}%`;
  const span = (w: Words) => timeOfWords(notes, w);
  const chosen = reaching ?? words;
  const box = chosen && span(chosen);
  const where = (e: PointerEvent) => {
    const r = plot.current!.getBoundingClientRect();
    return { at: Math.min(seconds, Math.max(0, ((e.clientX - r.left) / Math.max(1, r.width)) * seconds)), pitch: Math.min(range.hi, Math.max(range.lo, range.hi + 0.5 - ((e.clientY - r.top) / Math.max(1, r.height)) * rows)) };
  };
  const noteAt = (at: number) => { let i = 0; notes.forEach((n, k) => { if (n.start <= at + 1e-6) i = k; }); return i; };
  const draw = (e: PointerEvent) => {
    if (!stroke.current || !words) return;
    const p = where(e), s = span(words);
    if (p.at < s.from || p.at > s.to) return;
    // Between two looks at a quick hand, the line goes straight.
    const last = stroke.current[stroke.current.length - 1];
    if (last) for (let k = 1, n = Math.floor(Math.abs(p.at - last.at) / 0.02); k < n; k++) stroke.current.push({ at: last.at + ((p.at - last.at) * k) / n, pitch: last.pitch + ((p.pitch - last.pitch) * k) / n });
    stroke.current.push(p);
    onLine(drawOver(line, stroke.current));
  };
  const drawn = line.map((p, i) => `${i && p.at - line[i - 1]!.at < 0.25 ? 'L' : 'M'}${((p.at / seconds) * 1000).toFixed(1)} ${(range.hi - p.pitch + 0.5).toFixed(3)}`).join('');
  return (
    <div className="singer-sheet" data-drawing={drawing || undefined} data-busy={busy || undefined}>
      <div ref={plot} className="singer-plot"
        onPointerDown={(e) => {
          if (e.button !== 0 || writing || busy) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          if (drawing) { stroke.current = []; draw(e); return; }
          const at = wholeWord(notes, noteAt(where(e).at));
          press.current = e.shiftKey && words ? words : at;
          setReaching(stretchTo(press.current, at));
        }}
        onPointerMove={(e) => { if (stroke.current) draw(e); else if (press.current) setReaching(stretchTo(press.current, wholeWord(notes, noteAt(where(e).at)))); }}
        onPointerUp={() => { stroke.current = null; if (press.current && reaching) onWords(reaching); press.current = null; setReaching(null); }}
        onPointerCancel={() => { stroke.current = null; press.current = null; setReaching(null); }}>
        {box && <div className="singer-chosen" style={{ left: x(box.from), width: x(box.to - box.from) }} />}
        {notes.map((n, i) => <div key={i} className="singer-note-bar" style={{ left: x(n.start), width: x(n.length), top: `${((range.hi - n.pitch) / rows) * 100}%`, height: `${100 / rows}%` }} />)}
        <svg viewBox={`0 0 1000 ${rows}`} preserveAspectRatio="none" aria-hidden="true">
          {take && <path className="singer-line" data-under={line.length > 0 || undefined} d={curvePath(take, 0, seconds, range, 1000)} />}
          {drawn && <path className="singer-line singer-line-drawn" d={drawn} />}
        </svg>
      </div>
      {!writing && (
        <div className="singer-words" role="group" aria-label="Words">
          {notes.map((n, i) => {
            if (!n.word && notes.some((o) => o.word)) return null;
            const w = wholeWord(notes, i);
            const on = !!words && w.from >= words.from && w.to <= words.to;
            const next = notes[w.to + 1];
            return <button key={i} type="button" className="singer-word" aria-pressed={on} disabled={busy} title={on ? undefined : 'Sing only this again. Shift+click for more words'} style={{ left: x(n.start), maxWidth: x((next?.start ?? seconds) - n.start) }}
              onClick={(e) => onWords(e.shiftKey && words ? stretchTo(words, w) : w)}>{n.word ?? 'la'}</button>;
          })}
        </div>
      )}
    </div>
  );
}

/** Puts a finished take in the song, whichever track is looked at by then. */
export function SungArrivals({ songPath, onSung }: { songPath: string; onSung: (track: string, clip: string, sung: Sung, tag: string) => void }) {
  const all = useSyncExternalStore(singing.subscribe, singing.all);
  useEffect(() => {
    for (const [key, going] of all) {
      if (!going.arrived || !key.startsWith(`${songPath}#`)) continue;
      const [track, clip] = key.slice(songPath.length + 1).split('/');
      singing.set(key, { arrived: undefined });
      onSung(track!, clip!, going.arrived, going.words ? `sing-try:${clip}` : 'sing');
      return;
    }
  }, [all, songPath, onSung]);
  return null;
}
