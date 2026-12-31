import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Playing, SlideFace } from './Slides';
import { blankSlide, type Slide, type Transition } from './slides-format';
import { clock, jumpTarget, pace, playOrder } from './slides-view';

/**
 * Play, as Keynote plays: the slide full screen, fading from one to the next. Arrows, Space and a click go on (a click
 * on the left third goes back), a number and Return jumps, B blacks the screen, P shows the presenter's view with the
 * next slide, the notes and the clock, L turns the pointer into a laser dot, and Esc stops.
 */
export function Play({ slides, start, strip, minutes, onClose }: { slides: Slide[]; start: number; /** No side bar: the presenter's view has the slides at its foot. */ strip: boolean; /** The time set for the talk. */ minutes: number | undefined; onClose: () => void }) {
  // The slides that play, by their number in the deck: skipped ones are left out (all of them play if every one is skipped).
  const shown = useMemo(() => { const s = playOrder(slides); return s.length ? s : slides.map((_, i) => i); }, [slides]);
  const [at, setAtRaw] = useState(() => shown.find((i) => i >= start) ?? shown[shown.length - 1] ?? 0);
  // The slide going away and how, while the next one comes in.
  const [leaving, setLeaving] = useState<{ slide: Slide; move: Transition; back: boolean; key: number } | null>(null);
  const reduce = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
  const atNow = useRef(at);
  const setAt = useCallback((next: number | ((n: number) => number)) => {
    const n = atNow.current;
    const to = typeof next === 'function' ? next(n) : next;
    if (to === n) return;
    const back = to < n;
    const kind: Transition = reduce ? 'none' : ((back ? slides[to] : slides[n])?.transition ?? 'dissolve');
    setLeaving(kind === 'push' || kind === 'move-in' ? { slide: slides[n] ?? blankSlide(), move: kind, back, key: Date.now() } : null);
    setMove({ kind, back });
    atNow.current = to;
    setAtRaw(to);
  }, [slides, reduce]);
  const [move, setMove] = useState<{ kind: Transition; back: boolean }>({ kind: 'none', back: false });
  const [presenter, setPresenter] = useState(false);
  const [black, setBlack] = useState(false);
  // The laser: a bright dot where the pointer is, the pointer itself hidden.
  const [laser, setLaser] = useState(false);
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const [typed, setTyped] = useState('');
  const [began] = useState(() => Date.now());
  const [from] = useState(at);
  const [now, setNow] = useState(() => Date.now());
  const [idle, setIdle] = useState(false);
  const pos = Math.max(0, shown.indexOf(at));
  const first = shown[0] ?? 0;
  const last = shown[shown.length - 1] ?? 0;
  // On a slide that builds, how many of its bullets are in: going on brings the next one before the next slide, going
  // back takes the last one away; a slide come back to from after it shows them all.
  const bulletsOf = useCallback((i: number) => (slides[i]?.build ? slides[i]!.bullets.filter((b) => b.trim()).length : 0), [slides]);
  const [built, setBuiltRaw] = useState(0);
  const builtNow = useRef(0);
  const setBuilt = (n: number) => { builtNow.current = n; setBuiltRaw(n); };
  const go = useCallback((by: number) => {
    setBlack(false);
    const n = atNow.current;
    const all = bulletsOf(n);
    if (by > 0 && builtNow.current < all) { setBuilt(builtNow.current + 1); return; }
    if (by < 0 && all > 0 && builtNow.current > 0) { setBuilt(builtNow.current - 1); return; }
    const i = shown.indexOf(n);
    const to = shown[Math.max(0, Math.min(shown.length - 1, (i < 0 ? 0 : i) + by))] ?? n;
    if (to === n) return;
    setBuilt(by > 0 ? 0 : bulletsOf(to));
    setAt(to);
  }, [shown, setAt, bulletsOf]);
  // Jumps (a number, Home, End) show a slide's bullets all in.
  const jump = useCallback((to: number) => { setBuilt(bulletsOf(to)); setAt(to); }, [setAt, bulletsOf]);
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, []);
  // The hint and the pointer go after a moment without the mouse moving, as in Keynote.
  useEffect(() => {
    let timer = window.setTimeout(() => setIdle(true), 2500);
    const wake = () => { setIdle(false); window.clearTimeout(timer); timer = window.setTimeout(() => setIdle(true), 2500); };
    window.addEventListener('mousemove', wake);
    return () => { window.clearTimeout(timer); window.removeEventListener('mousemove', wake); };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const k = e.key;
      if (/^\d$/.test(k)) { setTyped((t) => (t + k).slice(-3)); e.preventDefault(); return; }
      if (k === 'Enter' && typed) { const to = jumpTarget(typed, slides.length); if (to !== null) { setBlack(false); jump(to); } setTyped(''); e.preventDefault(); return; }
      setTyped('');
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter', 'n'].includes(k)) { go(1); e.preventDefault(); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { go(-1); e.preventDefault(); }
      else if (k === 'Home') { jump(first); e.preventDefault(); }
      else if (k === 'End') { jump(last); e.preventDefault(); }
      else if (k === 'Escape') { onClose(); e.preventDefault(); }
      else if (k.toLowerCase() === 'b') { setBlack((v) => !v); e.preventDefault(); }
      else if (k.toLowerCase() === 'p') { setPresenter((v) => !v); e.preventDefault(); }
      else if (k.toLowerCase() === 'l') { setLaser((v) => !v); e.preventDefault(); }
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [slides.length, first, last, go, onClose, typed, jump]);
  const slide = slides[at] ?? blankSlide();
  const next = slides[shown[pos + 1] ?? -1];
  const spent = now - began;
  const talk = strip && minutes ? pace({ slides, shown, from, at, minutes, spent }) : null;
  const whole = talk ? Math.max(1, Math.round(talk.total / 60_000)) : 0;
  const strips = useRef<HTMLElement>(null);
  useEffect(() => { strips.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [at, presenter]);
  return createPortal(
    <div className="slide-play" role="dialog" aria-modal="true" aria-label={`Playing slide ${at + 1} of ${slides.length}`} data-idle={idle || undefined} data-presenter={presenter || undefined} data-laser={laser || undefined}
      onPointerMove={(e) => { if (laser) setDot({ x: e.clientX, y: e.clientY }); }}
      onClick={(e) => { if (presenter) return; go(e.clientX < window.innerWidth / 3 ? -1 : 1); }}>
      {presenter ? (
        <div className="slide-presenter" data-strip={strip || undefined}>
          {strip && (
            <div className="slide-presenter-top">
              <span><button type="button" title="Stop (Esc)" onClick={onClose}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" /></svg>Stop</button></span>
              <span><b aria-label="Time presenting">{clock(spent)}</b>{talk && ` of ${from === first ? '' : 'about '}${whole === 1 ? '1 minute' : `${whole} minutes`}`}</span>
              <span>
                <button type="button" aria-label="Back" title="Back (←)" onClick={() => go(-1)} disabled={at === first}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 5-5 5 5 5" /></svg></button>
                {pos + 1} of {shown.length}
                <button type="button" aria-label="Next" title="Next (→)" onClick={() => go(1)} disabled={at === last}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg></button>
              </span>
            </div>
          )}
          <div className="slide-presenter-now">{!strip && <span className="slide-presenter-label">Now · {at + 1} of {slides.length}</span>}<div className="slide-play-stage"><SlideFace slide={slide} upTo={slide.build ? built : undefined} /></div>
            {talk && <><div className="slide-presenter-time" aria-hidden="true"><span style={{ width: `${Math.min(100, (spent / talk.total) * 100)}%` }} /></div><p className="slide-presenter-pace">{talk.words}</p></>}
          </div>
          <div className="slide-presenter-side">
            {!strip && <span className="slide-presenter-clock" aria-label="Time presenting">{clock(spent)}</span>}
            <span className="slide-presenter-label">Next</span>
            {next ? <div className="slide-presenter-next"><Playing.Provider value={false}><SlideFace slide={next} /></Playing.Provider></div> : <p className="slide-presenter-end">End of the deck</p>}
            {!strip && <span className="slide-presenter-label">Notes</span>}
            <p className="slide-presenter-notes">{slide.notes || 'No notes on this slide.'}</p>
            {!strip && <div className="slide-presenter-go">
              <button type="button" onClick={() => go(-1)} disabled={at === first}>Back</button>
              <button type="button" onClick={() => go(1)} disabled={at === last}>Next</button>
            </div>}
          </div>
          {strip && (
            <nav ref={strips} className="slide-presenter-strip" aria-label="Slides">
              <Playing.Provider value={false}>
                {shown.map((i) => <button key={i} type="button" aria-label={`Slide ${i + 1}: ${slides[i]!.title || 'Untitled'}`} aria-current={i === at ? 'true' : undefined} onClick={() => { setBlack(false); jump(i); }}><SlideFace slide={slides[i]!} /></button>)}
              </Playing.Provider>
            </nav>
          )}
        </div>
      ) : (
        <div className="slide-play-frame">
          {leaving && <div className="slide-play-stage leaving" key={`out-${leaving.key}`} data-move={leaving.move} data-back={leaving.back || undefined} onAnimationEnd={() => setLeaving(null)}><Playing.Provider value={false}><SlideFace slide={leaving.slide} /></Playing.Provider></div>}
          <div className="slide-play-stage" key={at} data-move={move.kind} data-back={move.back || undefined}><SlideFace slide={slide} upTo={slide.build ? built : undefined} /></div>
        </div>
      )}
      {black && <div className="slide-play-black" aria-label="Screen blacked out" />}
      {laser && dot && <span className="slide-play-laser" role="img" aria-label="Laser pointer" style={{ left: dot.x, top: dot.y }} />}
      {typed && <span className="slide-play-typed" role="status">Go to slide {typed}</span>}
      <div className="slide-play-progress" aria-hidden="true"><span style={{ width: `${((pos + 1) / shown.length) * 100}%` }} /></div>
      <span className="slide-play-hint">{pos + 1} / {shown.length} · arrows to move · P presenter view · L laser · B black · Esc to stop</span>
    </div>,
    document.body,
  );
}
