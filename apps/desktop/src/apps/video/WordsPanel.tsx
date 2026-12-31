import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { timecode, type Cut } from '../../common/media/cut-format';
import { filmLines, paragraphs, stretchOf, toHear, type Line } from './film-words';
import type { FilmWords } from './useFilmWords';

/**
 * Video's Words: the film to read, a phrase at a time. A phrase chosen is where the film goes; taken out, the film
 * closes up and its words stay here crossed out, to be put back. Choosing works as in text: drag, or Shift, for more.
 */
export function WordsPanel({ beside = false, cut, film, t, playing, away, onOpenVoice, onSeek, onPlay, onTakeOut, onPutBack }: {
  /** In the card beside the film, which says what it is for. */
  beside?: boolean;
  cut: Cut;
  film: FilmWords;
  /** Where the film is, in seconds. */
  t: number;
  playing: boolean;
  /** Where the sound is sent to be written down, when that is not this computer. */
  away: string | null;
  onOpenVoice?: (() => void) | undefined;
  onSeek: (t: number) => void;
  onPlay: () => void;
  onTakeOut: (lines: Line[]) => void;
  onPutBack: (lines: Line[]) => void;
}) {
  const lines = useMemo(() => filmLines(cut, film.words), [cut, film.words]);
  const blocks = useMemo(() => paragraphs(lines), [lines]);
  const left = useMemo(() => toHear(cut, film.words).length > 0, [cut, film.words]);
  // The phrases chosen: from the one first pressed to the one last reached.
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const drawing = useRef(false);
  const place = (key: string | undefined) => (key === undefined ? -1 : lines.findIndex((l) => l.key === key));
  const a = place(range?.from), b = place(range?.to);
  const [first, last] = a < 0 || b < 0 ? [-1, -1] : a < b ? [a, b] : [b, a];
  const chosen = first < 0 ? [] : lines.slice(first, last + 1);
  const inFilm = chosen.filter((l) => !l.out);
  const now = lines.findIndex((l) => !l.out && t >= l.at - 0.01 && t < l.end);
  useEffect(() => {
    const el = playing && now >= 0 ? list.current?.querySelector<HTMLElement>(`[data-line="${now}"]`) : null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [now, playing]);

  const choose = (i: number, more: boolean) => {
    const l = lines[i];
    if (!l) return;
    setRange((was) => ({ from: more && was && place(was.from) >= 0 ? was.from : l.key, to: l.key }));
    if (!more) onSeek(l.at);
  };
  const at = (target: EventTarget | null) => { const el = target instanceof Element ? target.closest<HTMLElement>('[data-line]') : null; return el ? Number(el.dataset.line) : -1; };
  const down = (e: PointerEvent) => {
    const i = at(e.target);
    if (e.button !== 0 || i < 0) return;
    drawing.current = true;
    choose(i, e.shiftKey);
  };
  const over = (e: PointerEvent) => {
    if (!drawing.current || !(e.buttons & 1)) { drawing.current = false; return; }
    const i = at(document.elementFromPoint(e.clientX, e.clientY));
    const key = lines[i]?.key;
    if (key !== undefined && key !== range?.to) setRange((was) => (was ? { ...was, to: key } : was));
  };
  const change = () => {
    if (!chosen.length) return;
    // What is chosen next is the phrase after, so one can go on reading from there.
    if (inFilm.length) onTakeOut(inFilm); else onPutBack(chosen);
    list.current?.focus();
  };
  const press = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.key === 'a' || e.key === 'A') && lines.length && !e.altKey) { e.preventDefault(); setRange({ from: lines[0]!.key, to: lines.at(-1)!.key }); }
      return;
    }
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    const from = place(range?.to);
    if (step) { e.preventDefault(); choose(from < 0 ? Math.max(0, now) : Math.min(lines.length - 1, Math.max(0, from + step)), e.shiftKey); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); choose(e.key === 'Home' ? 0 : lines.length - 1, e.shiftKey); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && inFilm.length) { e.preventDefault(); onTakeOut(inFilm); }
    else if (e.key === 'Delete' || e.key === 'Backspace') e.preventDefault();
    else if (e.key === 'Enter') { e.preventDefault(); change(); }
    else if (e.key === 'Escape' && range) { e.preventDefault(); setRange(null); }
  };
  useEffect(() => {
    const el = b >= 0 ? list.current?.querySelector<HTMLElement>(`[data-line="${b}"]`) : null;
    if (document.activeElement === list.current) el?.scrollIntoView({ block: 'nearest' });
  }, [b]);

  const seconds = inFilm.reduce((n, l) => { const [from, to] = stretchOf(film.words, l.clip, l.phrase); return n + (to - from) * ((l.end - l.at) / Math.max(0.01, l.phrase.to - l.phrase.from)); }, 0);
  const sent: ReactNode = away && <p className="video-note">{`This sends the film’s sound to ${away}, which may charge for it.`} {onOpenVoice && <button type="button" className="video-link" onClick={onOpenVoice}>Listen on this computer instead</button>}</p>;
  const listening = film.working !== null && (
    <div className="video-writing" role="status" aria-label="Listening to the film">
      <span className="video-progress" aria-hidden="true"><span style={{ width: `${Math.round(film.working * 100)}%` }} /></span>
      <span>{`Listening, ${Math.round(film.working * 100)}%`}</span>
      <button type="button" className="btn" onClick={film.stop}>Stop</button>
    </div>
  );
  const told = film.said && <p className="video-note" role="status">{film.said.text}{film.said.settings && onOpenVoice && <> <button type="button" className="video-link" onClick={onOpenVoice}>Voice settings</button></>}</p>;

  return (
    <section className="video-words" aria-label="Words">
      {lines.length === 0 ? (
        <div className="video-words-start">
          <h2>Cut by reading</h2>
          <p>Mobius writes down what is said in the film. Take a phrase out of the words and it is gone from the film too.</p>
          {listening || <button type="button" className="btn primary" disabled={!left} onClick={film.listen}>Write down what is said</button>}
          {told}
          {!left && !film.said && <p className="video-note">{cut.shots.length ? 'Nobody was heard speaking in this film.' : 'Add a clip where someone speaks first.'}</p>}
          {left && !listening && !film.said && sent}
        </div>
      ) : (
        <>
          {beside && <p className="video-words-say">Cross out words to cut them</p>}
          <div ref={list} className="video-words-text" role="listbox" aria-label="What is said" aria-multiselectable="true" tabIndex={0}
            aria-activedescendant={b >= 0 ? `film-line-${b}` : undefined} onKeyDown={press} onPointerDown={down} onPointerMove={over} onPointerUp={() => { drawing.current = false; }}
            onDoubleClick={(e) => { if (at(e.target) >= 0) onPlay(); }}>
            {blocks.map((block) => (
              <div key={block[0]!.key} className="video-words-block" role="group" aria-label={`From ${timecode(block[0]!.at)}`}>
                <span className="video-words-time" aria-hidden="true">{timecode(block[0]!.at)}</span>
                <p>{block.map((l) => { const i = lines.indexOf(l); return (
                  <span key={l.key}><span id={`film-line-${i}`} data-line={i} role="option" aria-selected={i >= first && i <= last && first >= 0} className="video-phrase"
                    aria-label={l.out ? `${l.phrase.text} (taken out)` : undefined} data-out={l.out ? true : undefined} data-now={i === now || undefined}>{l.phrase.text}</span>{' '}</span>
                ); })}</p>
              </div>
            ))}
          </div>
          <footer className="video-words-foot">
            {listening || told}
            {chosen.length > 0 ? (
              <div className="video-words-do">
                <span>{inFilm.length ? `${inFilm.length === 1 ? '1 phrase' : `${inFilm.length} phrases`}, ${seconds.toFixed(1)} s` : 'Taken out'}</span>
                <button type="button" className="btn" title={inFilm.length ? 'Take it out of the film, which closes up (Delete)' : 'Put it back where it was (Enter)'} onClick={change}>{inFilm.length ? 'Take out' : 'Put back'}</button>
              </div>
            ) : !listening && !film.said && (left ? (
              <><div className="video-words-do"><span>Some shots are not written down yet.</span><button type="button" className="btn" onClick={film.listen}>Write them down</button></div>{sent}</>
            ) : <p className="video-note">Choose a phrase to go there. Delete takes it out of the film.</p>)}
          </footer>
        </>
      )}
    </section>
  );
}
