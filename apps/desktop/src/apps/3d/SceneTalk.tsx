/** What a character says and how its face looks over time: in the Inspector, and on the timeline. */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { MAX_FRAME, type Animation } from './scene-anim';
import { LOOKS, lookNamed, type Look } from './scene-express';
import { saidAt, sayLong, withWords, type HeldLook, type Says, type Talk } from './scene-speech';
import { Button, Slider, Switch } from '../../ui';

const EASE = 'At ease';
/** What a look is called: a ready one, or the person's own. */
const calledOf = (look: Look): string => (Object.keys(look).length ? LOOKS[lookNamed(look) ?? '']?.name ?? 'Its own' : EASE);
type ChangeTalk = (fn: (c: Talk) => void, drag?: string) => void;

export function TalkOf({ talk, own, frame, anim, change, onFrame, onSee }: { talk: Talk; /** How its face is before any look on the timeline. */ own: Look; frame: number; anim: Animation; change: ChangeTalk; onFrame: (f: number) => void; /** The view goes to the face, or back to all of them. */ onSee: (face: boolean) => void }) {
  const says = talk.says ?? [], i = saidAt(says, frame), now = says[i], fps = anim.fps;
  const [words, setWords] = useState(now?.words ?? '');
  // The box holds the line at this frame, or a new one.
  useEffect(() => setWords(now?.words ?? ''), [i]); // eslint-disable-line react-hooks/exhaustive-deps
  const held = talk.looks?.filter((k) => k.frame <= frame).at(-1), here = held?.frame === frame, called = calledOf(held?.look ?? own), long = (w: string) => Math.max(2, Math.round(sayLong(w) * fps));
  const write = (w: string) => { setWords(w); if (now && w.trim()) change((c) => { const s = c.says![i]!, usual = s.end - s.start === long(s.words); s.words = w.trim(); if (usual) s.end = s.start + long(w); c.says = withWords(c.says!, i); }, `words ${i}`); };
  const say = () => { const line: Says = { words: words.trim(), start: frame, end: Math.min(MAX_FRAME, frame + long(words)) }; change((c) => { const all = [...(c.says ?? []), line].sort((a, b) => a.start - b.start); c.says = withWords(all, all.indexOf(line)); }); };
  const looksLike = (look: Look) => change((c) => { c.looks = [...(c.looks ?? []).filter((k) => k.frame !== frame), { frame, look }].sort((a, b) => a.frame - b.frame); });
  return (
    <>
      <div className="scene-row"><Button kind="quiet" onClick={() => onSee(true)}>See the face</Button><Button kind="quiet" onClick={() => onSee(false)}>See all of them</Button></div>
      <div className="scene-group" role="group" aria-label="What it says">
        {says.length > 0 && <ul className="scene-said">{says.map((s, n) => <li key={n}><button type="button" aria-current={n === i || undefined} onClick={() => onFrame(s.start)}><span>{s.words}</span><span className="muted">{((s.start - anim.start) / fps).toFixed(1)} s</span></button></li>)}</ul>}
        <label className="scene-words"><span>{now ? 'Says now' : 'Says from here'}</span>
          <textarea rows={2} value={words} maxLength={2000} placeholder="Nice to see you again." onChange={(e) => write(e.target.value)} /></label>
        {now ? <>
          <Slider label="Takes" value={Math.round(((now.end - now.start) / fps) * 10) / 10} min={0.2} max={Math.max(4, Math.ceil(sayLong(now.words) * 3))} step={0.1} reset={Math.round(sayLong(now.words) * 10) / 10} format={(v) => `${v} s`} onChange={(v) => change((c) => { const s = c.says![i]!; s.end = s.start + Math.max(2, Math.round(v * fps)); c.says = withWords(c.says!, i); }, `long ${i}`)} />
          <Slider label="Mouth" value={now.much ?? 1} min={0.2} max={1.6} step={0.05} origin={1} reset={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => change((c) => { const s = c.says![i]!; if (v === 1) delete s.much; else s.much = v; }, `much ${i}`)} />
          <Button kind="primary" className="scene-big" onClick={() => onFrame(Math.min(MAX_FRAME, now.end + Math.round(fps * 0.3)))}>Say more after it</Button><div className="scene-row"><Button kind="quiet" onClick={() => change((c) => { c.says!.splice(i, 1); if (!c.says!.length) delete c.says; })}>Delete</Button></div>
        </> : <Button kind="primary" className="scene-big" disabled={!words.trim()} onClick={say}>Say it here</Button>}
      </div>
      <div className="scene-group">
        <span className="muted" id="scene-look-from">Expression from here on</span>
        <div className="person-moods" role="radiogroup" aria-labelledby="scene-look-from">{[[EASE, {}] as const, ...Object.values(LOOKS).map((l) => [l.name, l.face] as const)].map(([name, face]) => <button key={name} type="button" role="radio" aria-checked={called === name} onClick={() => looksLike({ ...face })}>{name}</button>)}</div>
        {here && <div className="scene-row"><Button kind="quiet" onClick={() => change((c) => { c.looks = c.looks!.filter((k) => k.frame !== frame); if (!c.looks.length) delete c.looks; })}>Take {called} away here</Button></div>}
        <Switch label="Blinks and small looks" checked={talk.lively !== false} onChange={(yes) => change((c) => { if (yes) delete c.lively; else c.lively = false; })} />
      </div>
    </>
  );
}

/** Its words and its expressions under its moves. A drag moves one; words are made longer or shorter at their end. */
export function TalkClips({ talk, name, anim, frame, change, onPick }: { talk: Talk; name: string; anim: Animation; frame: number; change: ChangeTalk; /** One was pressed: the scene goes there. */ onPick: (frame: number) => void }) {
  const row = useRef<HTMLDivElement>(null), [trial, setTrial] = useState<Talk | null>(null), span = Math.max(1, anim.end - anim.start), { says, looks } = { ...talk, ...trial };
  const pc = (f: number) => `${((f - anim.start) / span) * 100}%`;
  const drag = (to: (d: number) => Talk, press: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const x = e.clientX, per = span / (row.current?.clientWidth || 1); let last: Talk | null = null;
    const move = (ev: PointerEvent) => { const d = Math.round((ev.clientX - x) * per); if (!d && !last) return; last = to(d); setTrial(last); };
    const up = () => { window.removeEventListener('pointermove', move); setTrial(null); if (last) { const kept = last; change((c) => Object.assign(c, kept)); } else onPick(press); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };
  const ofWords = (i: number, end: boolean) => { const s = talk.says![i]!, before = talk.says![i - 1]?.end ?? 0, after = talk.says![i + 1]?.start ?? MAX_FRAME, long = s.end - s.start; return drag((d) => { const start = end ? s.start : Math.min(after - long, Math.max(before, s.start + d)); return { says: talk.says!.map((k, n) => (n === i ? { ...k, start, end: end ? Math.min(after, Math.max(s.start + 2, s.end + d)) : start + long } : k)) }; }, s.start); };
  const ofLook = (i: number) => { const k = talk.looks![i]!, before = (talk.looks![i - 1]?.frame ?? -1) + 1, after = (talk.looks![i + 1]?.frame ?? MAX_FRAME + 1) - 1; return drag((d) => ({ looks: talk.looks!.map((l, n): HeldLook => (n === i ? { ...l, frame: Math.min(after, Math.max(before, k.frame + d)) } : l)) }), k.frame); };
  const gone = (what: 'says' | 'looks', i: number) => (e: React.KeyboardEvent, at: number) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onPick(at); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); change((c) => { c[what]!.splice(i, 1); if (!c[what]!.length) delete c[what]; }); }
  };
  return (
    <div ref={row} className="scene-talk">
      {says && <div className="scene-clips" data-words role="group" aria-label={`Words of ${name}`}>{says.map((s, i) => <button key={i} type="button" className="scene-clip" title={s.words} aria-pressed={frame >= s.start && frame <= s.end} aria-label={`Says ${s.words}, frames ${s.start} to ${s.end}`} style={{ left: pc(s.start), width: `calc(${((s.end - s.start) / span) * 100}% - 2px)` }} onPointerDown={ofWords(i, false)} onKeyDown={(e) => gone('says', i)(e, s.start)}><span>{s.words}</span><i aria-hidden="true" onPointerDown={ofWords(i, true)} /></button>)}</div>}
      {looks && <div className="scene-looks-row" role="group" aria-label={`Expressions of ${name}`}>{looks.map((k, i) => <button key={i} type="button" title={calledOf(k.look)} aria-pressed={k.frame === frame} aria-label={`${calledOf(k.look)} from frame ${k.frame}`} style={{ left: pc(k.frame), width: `calc(${(((looks[i + 1]?.frame ?? anim.end) - k.frame) / span) * 100}% - 2px)` }} data-ease={!Object.keys(k.look).length || undefined} onPointerDown={ofLook(i)} onKeyDown={(e) => gone('looks', i)(e, k.frame)}>{calledOf(k.look)}</button>)}</div>}
    </div>
  );
}
