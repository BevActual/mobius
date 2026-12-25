import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { glyphFor, hasOutline, outlineOf, pathOf, type Face, type Glyph } from './type-format';
import { compileTtf } from './type-ttf';

/**
 * Type's letters: a line of words set large in the typeface itself, and every letter most fonts have, the ones still
 * to draw faint. What is faint is Mobius's own Inter, standing in for what is not there yet.
 */

/** The letters most fonts have, in the order they are shown. */
export const STARTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?\'"-()&'];

/** Whether the typeface can draw `ch`. */
export const isDrawn = (face: Face, ch: string): boolean => { const g = glyphFor(face, ch); return !!g && (ch === ' ' || hasOutline(g)); };

/** What a glyph is called where a person reads it: "Capital H", "Small n", "4". */
export function glyphWords(g: Glyph): string {
  const ch = g.chars ? [...g.chars][0]! : '';
  if (!ch) return g.name;
  if (ch === ' ') return 'Space';
  if (ch.toLowerCase() === ch.toUpperCase()) return ch;
  return `${ch === ch.toUpperCase() ? 'Capital' : 'Small'} ${ch}`;
}

const WORDS = ['Violin hotel', 'Hill', 'Lion', 'Violet', 'Onion', 'Noon', 'Hello', 'Hamburg', 'Riverside', 'Good morning', 'Night train', 'Summer', 'Harbour', 'Quiet hours', 'Every letter counts', 'The quick brown fox'];
/** Words to begin with: the ones the typeface can draw most of, the longer first. */
export function firstWords(face: Face): string {
  const of = (w: string) => { const all = [...w].filter((c) => c !== ' '); return { w, share: all.filter((c) => isDrawn(face, c)).length / all.length, n: all.length }; };
  const best = WORDS.map(of).filter((x) => x.share >= 0.7).sort((a, b) => b.share * Math.min(b.n, 10) - a.share * Math.min(a.n, 10))[0];
  return best?.w ?? (STARTERS.filter((c) => isDrawn(face, c)).join('').slice(0, 12) || 'Type here');
}

/** A line cut where drawn letters give way to undrawn ones. */
export function drawnRuns(face: Face, text: string): { text: string; drawn: boolean }[] {
  const out: { text: string; drawn: boolean }[] = [];
  for (const ch of text) {
    const last = out[out.length - 1];
    // A space goes with what stands before it.
    const drawn = ch === ' ' ? last?.drawn ?? true : isDrawn(face, ch);
    if (last && last.drawn === drawn) last.text += ch; else out.push({ text: ch, drawn });
  }
  return out;
}

let fontCount = 0;
/** The typeface as a font this window can set words in, made again as it is drawn. */
export function useFaceFont(face: Face, family: string): { name: string; problem?: string } | null {
  const [loaded, setLoaded] = useState<{ name: string; problem?: string } | null>(null);
  useEffect(() => {
    let live = true; let added: FontFace | null = null;
    const t = setTimeout(() => {
      try {
        const { bytes } = compileTtf(face, family);
        const name = `mobius-type-${(fontCount += 1)}`;
        const ff = new FontFace(name, bytes.buffer as ArrayBuffer);
        void ff.load().then((f) => { if (!live) return; document.fonts.add(f); added = f; setLoaded({ name }); }, (e: unknown) => { if (live) setLoaded({ name: '', problem: e instanceof Error ? e.message : 'the font did not load' }); });
      } catch (e) { setLoaded({ name: '', problem: e instanceof Error ? e.message : String(e) }); }
    }, 250);
    return () => { live = false; clearTimeout(t); if (added) document.fonts.delete(added); };
  }, [face, family]);
  return loaded;
}

const TEST_KEY = 'mobius.type.test:';
/** The words tried in this typeface, kept on this computer. */
export function useTestWords(face: Face | null, path: string): [string, (words: string) => void] {
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => { try { setTyped(window.localStorage.getItem(TEST_KEY + path) || null); } catch { setTyped(null); } }, [path]);
  const there = !!face;
  const first = useMemo(() => (face ? firstWords(face) : ''), [path, there]); // eslint-disable-line react-hooks/exhaustive-deps
  return [typed ?? first, (words) => { setTyped(words); try { window.localStorage.setItem(TEST_KEY + path, words); } catch { /* not kept */ } }];
}

/**
 * Words set in the typeface, to type over in place: a field lies over them unseen, and the caret drawn is where the
 * font itself puts it. A long line sets smaller until it fits.
 */
export function WordsLine({ face, family, words, onWords, size, least }: { face: Face; family: string; words: string; onWords: (words: string) => void; /** Its size in CSS pixels, and the smallest it goes to fit. */ size: number; least: number }) {
  const font = useFaceFont(face, family);
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [at, setAt] = useState<{ from: number; to: number } | null>(null);
  const [px, setPx] = useState(size);
  const [mark, setMark] = useState<{ x: number; w: number } | null>(null);
  const [room, setRoom] = useState(0);
  const runs = drawnRuns(face, words);
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => setRoom(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  /** Where the letter at `i` begins, across the line. */
  const xOf = (i: number): number => {
    const p = line.current;
    if (!p) return 0;
    let left = i;
    for (const span of p.children) {
      const node = span.firstChild as Text | null;
      if (!node) continue;
      if (left <= node.length) { const r = document.createRange(); r.setStart(node, left); r.setEnd(node, left); return r.getBoundingClientRect().left - p.getBoundingClientRect().left; }
      left -= node.length;
    }
    return p.scrollWidth;
  };
  useLayoutEffect(() => {
    const p = line.current;
    if (!p || !room) return;
    const now = parseFloat(getComputedStyle(p).fontSize), wide = [...p.children].reduce((w, c) => w + (c as HTMLElement).offsetWidth, 0);
    setPx(Math.round(Math.max(least, Math.min(size, wide > 0 ? (now * (room - 12)) / wide : size))));
  }, [words, font, room, size, least]);
  useLayoutEffect(() => { setMark(at ? { x: xOf(at.from), w: xOf(at.to) - xOf(at.from) } : null); }, [at, words, font, px]);
  const read = () => { const f = field.current; if (f && document.activeElement === f) setAt({ from: f.selectionStart ?? 0, to: f.selectionEnd ?? 0 }); };
  const indexAt = (clientX: number): number => {
    const x = clientX - (line.current?.getBoundingClientRect().left ?? 0);
    let best = 0;
    for (let i = 1; i <= words.length; i += 1) if (Math.abs(xOf(i) - x) < Math.abs(xOf(best) - x)) best = i;
    return best;
  };
  const from = useRef<number | null>(null);
  const missing = new Set([...words].filter((c) => c !== ' ' && !isDrawn(face, c))).size;
  return (
    <div className="type-words-line" ref={box}>
      <div className="type-words-set">
        {mark && mark.w > 0 && <span className="type-words-picked" style={{ left: mark.x, width: mark.w }} />}
        <p ref={line} className="type-test-line" data-ready={font && !font.problem ? 'true' : undefined} aria-hidden="true"
          style={{ fontSize: px, ...(font?.name ? { fontFamily: `"${font.name}", "Adobe NotDef"` } : { visibility: 'hidden' }) }}>
          {runs.map((r, i) => <span key={i} data-missing={!r.drawn || undefined}>{r.text}</span>)}
        </p>
        {mark && mark.w === 0 && <span className="type-words-caret" key={`${mark.x}`} style={{ left: mark.x }} />}
        <input ref={field} className="type-words-field" aria-label="Test line" value={words} spellCheck={false} autoComplete="off"
          onChange={(e) => { onWords(e.target.value); requestAnimationFrame(read); }} onSelect={read} onKeyUp={read} onFocus={() => requestAnimationFrame(read)} onBlur={() => setAt(null)}
          onPointerDown={(e) => { if (e.button !== 0 || e.detail > 1) return; e.preventDefault(); const f = e.currentTarget; f.focus(); f.setPointerCapture(e.pointerId); const i = indexAt(e.clientX); from.current = i; f.setSelectionRange(i, i); read(); }}
          onPointerMove={(e) => { const a = from.current; if (a === null) return; const i = indexAt(e.clientX); e.currentTarget.setSelectionRange(Math.min(a, i), Math.max(a, i)); read(); }}
          onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }} />
      </div>
      {font?.problem ? <p className="type-problem-line" role="alert">The font does not load yet: {font.problem}</p>
        : <p className="type-faint">{family}, {face.style || 'Regular'}{missing > 0 && ` · ${missing} ${missing === 1 ? 'letter' : 'letters'} in this line ${missing === 1 ? 'is' : 'are'} still to draw`}</p>}
    </div>
  );
}

/** How tall Inter's capitals are, to its size: a letter standing in is set to this typeface's own. */
const INTER_CAPS = 0.727;
/** One letter at the typeface's own scale: drawn, or faint in Inter where it is still to draw. */
export function LetterPicture({ face, glyph, ch, size }: { face: Face; glyph?: Glyph; ch?: string; size: number }) {
  const h = face.ascender - face.descender, w = Math.max(glyph?.advance ?? 0, h);
  const mid = glyph && hasOutline(glyph) ? glyph.advance / 2 : 0;
  return (
    <svg className="type-mini" viewBox={`${mid - w / 2} ${-face.ascender} ${w} ${h}`} style={{ width: (size * w) / h, height: size }} aria-hidden="true">
      {glyph && hasOutline(glyph) ? <path d={pathOf(outlineOf(face, glyph))} transform="scale(1,-1)" />
        : <text className="type-stand-in" x={0} y={0} textAnchor="middle" fontSize={face.capHeight / INTER_CAPS}>{ch ?? glyph?.chars?.[0] ?? ''}</text>}
    </svg>
  );
}

/** Every letter: the usual ones in their places, then what else the typeface holds. */
export function LetterGrid({ face, chosen, onChoose, onAdd, size }: { face: Face; chosen: string | null; onChoose: (name: string) => void; onAdd: (ch: string) => void; size: number }) {
  const usual = new Set(STARTERS.map((ch) => glyphFor(face, ch)?.name));
  const others = face.glyphs.filter((g) => !usual.has(g.name));
  const list = useRef<HTMLUListElement>(null);
  // In the strip under an open letter, the letter stays in sight.
  useEffect(() => {
    const ul = list.current, el = ul?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (ul && el && ul.scrollWidth > ul.clientWidth) ul.scrollTo({ left: el.offsetLeft + el.offsetWidth / 2 - ul.clientWidth / 2 });
  }, [chosen]);
  const tile = (g: Glyph) => (
    <li key={g.name}><button type="button" className="type-tile" aria-pressed={g.name === chosen} aria-label={`Glyph ${g.name}`} title={glyphWords(g)} onClick={() => onChoose(g.name)}>
      {hasOutline(g) || (g.chars && g.chars !== ' ') ? <LetterPicture face={face} glyph={g} size={size} /> : <span className="type-tile-name">{g.name}</span>}
    </button></li>
  );
  return (
    <ul ref={list} className="type-grid" aria-label="Letters">
      {STARTERS.map((ch) => {
        const g = glyphFor(face, ch);
        return g ? tile(g) : <li key={ch}><button type="button" className="type-tile" data-missing="" aria-label={`Add ${ch}`} title={`Draw ${ch}`} onClick={() => onAdd(ch)}><LetterPicture face={face} ch={ch} size={size} /></button></li>;
      })}
      {others.map(tile)}
    </ul>
  );
}

/** How many of the usual letters are drawn, and Mobius to draw the rest. */
export function LettersDone({ face, onRest }: { face: Face; onRest?: () => void }) {
  const done = STARTERS.filter((ch) => isDrawn(face, ch)).length, all = STARTERS.length;
  if (done === all) return null;
  const round = 2 * Math.PI * 10;
  return (
    <div className="type-done glass-over">
      <svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="10" className="type-done-all" /><circle cx="13" cy="13" r="10" className="type-done-now" strokeDasharray={`${(round * done) / all} ${round}`} transform="rotate(-90 13 13)" /></svg>
      <span><strong>{done} of {all}</strong> letters drawn</span>
      {onRest && done > 0 && <button type="button" className="type-done-rest" onClick={onRest}>Draw the rest in this style</button>}
    </div>
  );
}

