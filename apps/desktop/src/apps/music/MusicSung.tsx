import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeviceSoundStatus, MadeSong, SongMaker, SongStem } from '@mobius/shared';
import './studio-sung.css';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { byWords, costWords, madeWords, partSpanOf, wordsOf } from './song-made';
import type { SungSong } from './song-format';
import { SoundSetup } from './StudioMake';
import { Button, Segmented, Select } from '../../ui';

/**
 * A whole song with singing from words (docs/design/looks 97-make, 3-song-from-words): what to ask in Make, the card to
 * hear it by and keep it, and its words beside the tracks, where one part can be sung again with other words.
 */

const STORE = 'mobius.music.song';
type Voice = '' | 'a woman singing' | 'a man singing' | 'several voices singing together';
interface Form { prompt: string; words: string; voice: Voice; seconds: number; with: string }
const FORM: Form = { prompt: '', words: '', voice: '', seconds: 0, with: '' };
const VOICES: { value: Voice; label: string }[] = [{ value: '', label: 'As it suits' }, { value: 'a woman singing', label: 'A woman' }, { value: 'a man singing', label: 'A man' }, { value: 'several voices singing together', label: 'Several voices' }];
const LENGTHS = [[0, 'As it suits'], [60, '1 minute'], [120, '2 minutes'], [180, '3 minutes'], [240, '4 minutes']] as const;
const HERE = 'device';

export interface SongAsk { with: string; prompt: string; words: string; seconds?: number }
type Step = 'making' | 'splitting' | 'listening';
const STEPS: Record<Step, string> = { making: 'Making the song…', splitting: 'Splitting it into tracks…', listening: 'Finding the verses…' };

function load(): Form {
  try { return { ...FORM, ...(JSON.parse(window.localStorage.getItem(STORE) ?? 'null') as Partial<Form> | null) }; } catch { return FORM; }
}

/** Making a song goes on while the Browser is closed or another panel is open, so the song's page holds it. */
export function useSongMaker(path: string | null, time: () => { tempo?: number; key?: string; signature?: readonly [number, number] }, onMade: (made: MadeSong, ask: SongAsk) => void) {
  const music = window.mobius?.music;
  const [who, setWho] = useState<{ here: boolean; makers: SongMaker[] } | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const open = useRef(path);
  open.current = path;
  const seed = useRef(Math.floor(Math.random() * 900_000) + 1);
  const load = useCallback(async () => { const r = await music?.songMakers?.().catch(() => null); setWho(r?.ok ? r : { here: false, makers: [] }); }, [music]);
  useEffect(() => { void load(); return window.mobius?.providers?.onChanged(() => void load()); }, [load]);
  useEffect(() => { setProblem(null); }, [path]);
  useEffect(() => music?.onSongMaking?.((now) => { if (now.path === open.current) setStep((s) => (s === null ? s : now.step)); }), [music]);
  /** Runs one piece of work; what comes back for a song that is no longer open is left in its Samples, under Made. */
  const work = async <T extends { ok: boolean }>(run: (path: string) => Promise<T> | undefined, done: (got: Extract<T, { ok: true }>) => void) => {
    const of = path;
    if (!of || step !== null) return;
    setStep('making');
    setProblem(null);
    try {
      const got = await run(of);
      if (open.current !== of) return;
      if (!got) setProblem('Making songs needs the Mobius desktop app.');
      else if (got.ok) done(got as Extract<T, { ok: true }>);
      else setProblem((got as unknown as { message: string }).message);
    } catch (e) {
      if (open.current === of) setProblem(e instanceof Error ? e.message : String(e));
    } finally { setStep(null); }
  };
  return {
    who, step, problem, load,
    make: (ask: SongAsk) => work((p) => music?.makeSong?.(p, { ...ask, ...time(), seed: seed.current++ }), (made) => onMade(made, ask)),
    /** One part sung again. */
    sing: (sung: SungSong, part: number, words: string, song: { tempo: number; key: string; signature: readonly [number, number] }, done: (got: { file: string; stems: { stem: SongStem; file: string }[] }) => void) =>
      work((p) => music?.singAgain?.(p, { file: sung.file, prompt: sung.prompt, words: wordsOf(sung.parts.map((x, i) => (i === part ? { ...x, words } : x))), ...partSpanOf(sung, part), ...song, seed: seed.current++, stems: sung.stems }), done),
    /** A song that is one track taken apart, once the splitter is here. */
    split: (made: MadeSong, done: (stems: MadeSong['stems']) => void) =>
      work((p) => { setStep('splitting'); return music?.separateStems?.(p, { file: made.file, start: 0, seconds: made.seconds, name: made.name }); }, (got) => done(got.stems)),
  };
}
export type SongMaking = ReturnType<typeof useSongMaker>;

/** What to sing, in Make. */
export function SongForm({ making, empty, onServices }: { making: SongMaking; /** Nothing is in the song yet, so the made one chooses its own tempo and key. */ empty: boolean; onServices?: (() => void) | undefined }) {
  const [form, setForm] = useState<Form>(load);
  useEffect(() => { try { window.localStorage.setItem(STORE, JSON.stringify(form)); } catch { /* not kept */ } }, [form]);
  const { who, step, problem } = making;
  const set = (change: Partial<Form>) => setForm((f) => ({ ...f, ...change }));
  const choices = [...(who?.here ? [{ value: HERE, label: 'This computer', group: 'Free' }] : []), ...(who?.makers ?? []).map((m) => ({ value: m.with, label: m.label, group: m.service }))];
  const chosen = choices.find((c) => c.value === form.with) ?? choices[0];
  const maker = who?.makers.find((m) => m.with === chosen?.value);
  const { load: again } = making;
  const ready = useCallback(() => void again(), [again]);
  const go = () => {
    if (!chosen || !form.prompt.trim() || step) return;
    void making.make({ with: chosen.value, prompt: [form.prompt.trim(), form.voice].filter(Boolean).join(', '), words: form.words.trim(), ...(form.seconds ? { seconds: form.seconds } : {}) });
  };
  return (
    <form className="studio-song-form" aria-label="Make a song" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <label><span>What it is</span><textarea rows={2} maxLength={900} value={form.prompt} placeholder="A warm folk song about where two oceans meet, slow" onChange={(e) => set({ prompt: e.target.value })} /></label>
      <label><span>Words</span><textarea rows={4} maxLength={5000} value={form.words} placeholder={'Leave this empty and they are written for you.\n\n[Verse]\n…\n[Chorus]\n…'} onChange={(e) => set({ words: e.target.value })} /></label>
      <div className="studio-song-row"><span>Voice</span><Select hideLabel label="Voice" value={form.voice} choices={VOICES} onChange={(v) => set({ voice: v as Voice })} /></div>
      <div className="studio-song-row"><span>Length</span><Select hideLabel label="Length" value={String(form.seconds)} choices={LENGTHS.map(([v, label]) => ({ value: String(v), label }))} onChange={(v) => set({ seconds: Number(v) })} /></div>
      {chosen && choices.length > 1 && <div className="studio-song-row"><span>Made by</span><Select hideLabel label="Made by" value={chosen.value} choices={choices} onChange={(v) => set({ with: v })} /></div>}
      {who && !who.here && <SoundSetup kind="loop" what="songs" onReady={ready} />}
      {who && choices.length === 0 && <>
        <p className="studio-make-note">OpenRouter and Google Gemini make songs too, for about $0.10 each.</p>
        {onServices && <Button onClick={onServices}>Connect a service…</Button>}
      </>}
      {maker && <p className="studio-make-note">Through your {maker.service}. What you wrote is sent there.</p>}
      {!empty && choices.length > 0 && <p className="studio-make-note">In this song’s tempo and key, from the next bar.</p>}
      {step ? <p className="studio-make-note" role="status">{STEPS[step]} It can take a few minutes. You can go on working.</p> : problem && <p className="studio-make-note" role="alert">{problem}</p>}
      {choices.length > 0 && <Button type="submit" kind="primary" disabled={!!step || !form.prompt.trim()}>{step ? 'Making…' : maker ? `Make it · about ${costWords(maker.song)}` : 'Make it'}</Button>}
    </form>
  );
}

/** The splitter's one-time set-up, on the card of a song that is one track for want of it. */
function SplitIt({ busy, onSplit }: { busy: boolean; onSplit: () => void }) {
  const music = window.mobius?.music;
  const [status, setStatus] = useState<DeviceSoundStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = useRef(false);
  const go = useRef(onSplit);
  go.current = onSplit;
  const loading = status?.state === 'downloading';
  useEffect(() => {
    let live = true;
    const ask = () => void music?.stemsStatus?.().then((r) => { if (live && r && 'state' in r) setStatus(r); }, () => undefined);
    ask();
    const stop = music?.onStems?.((next) => { if (live) setStatus(next); });
    const tick = loading ? window.setInterval(ask, 1000) : undefined;
    return () => { live = false; stop?.(); window.clearInterval(tick); };
  }, [music, loading]);
  useEffect(() => { if (status?.state === 'ready' && waiting.current) { waiting.current = false; go.current(); } }, [status?.state]);
  if (!status || (!status.available && status.state !== 'ready')) return null;
  const set = async () => {
    if (status.state === 'ready') { onSplit(); return; }
    waiting.current = true;
    setProblem(null);
    const r = await music?.stemsSetup?.().catch(() => null);
    if (r && 'state' in r) setStatus(r); else { waiting.current = false; setProblem(r?.message ?? 'It could not be set up.'); }
  };
  return (
    <div className="studio-song-split">
      <p>{loading ? 'Getting the splitter…' : 'It is one track. Mobius can take it apart into voice, drums, bass and the rest.'}</p>
      {loading && <progress max={status.total || 1} value={status.done ?? 0} aria-label="Downloading the splitter" />}
      {problem && <p role="alert">{problem}</p>}
      {!loading && <Button disabled={busy} onClick={() => void set()}>{status.state === 'ready' ? 'Split it into tracks' : `Set that up (${Math.max(1, Math.round(status.bytes / 1_000_000))} MB, free)`}</Button>}
    </div>
  );
}

/** The song as it came out, in the corner until it is kept: what was asked, play, its takes, and the answers. */
export function SongCard({ takes, at, ask, making, maker, playing, onPlay, onTake, onWords, onKeep, onDiscard, onAnother, onSplit }: {
  takes: readonly MadeSong[]; at: number; ask: SongAsk; making: SongMaking; maker: SongMaker | undefined;
  playing: boolean; onPlay: () => void; onTake: (i: number) => void; onWords: () => void; onKeep: () => void; onDiscard: () => void; onAnother: () => void; onSplit: () => void;
}) {
  const made = takes[at]!;
  const busy = making.step !== null;
  return (
    <div className="studio-compare studio-song-card" role="group" aria-label="The song Mobius made">
      <p className="studio-compare-ask" title={ask.prompt}><MobiusMark size={14} /><span>You asked: {ask.prompt}</span></p>
      <p className="studio-compare-said">{madeWords(made)}</p>
      <div className="studio-compare-hear">
        <button type="button" className="studio-compare-play" aria-label={playing ? 'Stop listening' : 'Listen to the song'} onClick={onPlay}>
          <svg viewBox="0 0 20 20" aria-hidden="true">{playing ? <path d="M6.5 4.5h2.4v11H6.5zM11.1 4.5h2.4v11h-2.4z" /> : <path d="M7 4.2v11.600l9-5.800z" />}</svg>
        </button>
        {takes.length > 1 && <Segmented label="Take" choices={takes.map((_, i) => ({ value: String(i), label: `Take ${i + 1}` }))} value={String(at)} onChange={(v) => onTake(Number(v))} />}
        <span className="studio-compare-from">{byWords(made)}</span>
      </div>
      {made.stems.length === 0 && <SplitIt key={made.file} busy={busy} onSplit={onSplit} />}
      {busy ? <p className="studio-compare-what" role="status">{STEPS[making.step!]}</p> : making.problem && <p className="studio-compare-what" role="alert">{making.problem}</p>}
      <div className="studio-compare-answers">
        {made.sections.some((p) => p.words) && <button type="button" className="review-btn" data-kind="edit" onClick={onWords}>Edit the words</button>}
        <button type="button" className="review-btn" onClick={onDiscard}>Discard</button>
        <button type="button" className="review-btn" disabled={busy || takes.length >= 4} onClick={onAnother}>{maker ? `Try another · ${costWords(maker.song)}` : 'Try another'}</button>
        <button type="button" className="review-btn" data-kind="keep" disabled={busy} onClick={onKeep}>Keep</button>
      </div>
    </div>
  );
}

/** The words, part by part. The one being sung is lit; one can be changed and only it is sung again. */
export function SongWords({ sung, now, making, onGo, onSing }: { sung: SungSong; /** The part the playhead is in, or -1. */ now: number; making: SongMaking; onGo: (part: number) => void; onSing: (part: number, words: string) => void }) {
  const [edit, setEdit] = useState<{ part: number; words: string } | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setEdit(null); }, [sung.file]);
  const editing = edit?.part;
  useEffect(() => { if (editing !== undefined) field.current?.focus(); }, [editing]);
  const here = making.who?.here ?? false;
  const { load: again } = making;
  const ready = useCallback(() => void again(), [again]);
  const changed = edit && edit.words.trim() && edit.words.trim() !== sung.parts[edit.part]?.words;
  return (
    <div className="studio-words">
      {sung.parts.map((p, i) => (p.words || p.name !== 'Intro') && (
        <section key={i} aria-label={p.name} aria-current={i === now || undefined}>
          <header>
            <button type="button" className="studio-words-name" title="Go to this part" onClick={() => onGo(i)}>{p.name}</button>
            {p.words && edit?.part !== i && <button type="button" className="studio-words-change" aria-label={`Change the words of ${p.name}`} disabled={making.step !== null} onClick={() => setEdit({ part: i, words: p.words })}>Change</button>}
          </header>
          {edit?.part === i ? (
            <form onSubmit={(e) => { e.preventDefault(); if (changed && here) onSing(i, edit.words.trim()); }}>
              <textarea ref={field} aria-label={`Words of ${p.name}`} rows={p.words.split('\n').length} value={edit.words} maxLength={2000} disabled={making.step !== null} onChange={(e) => setEdit({ part: i, words: e.target.value })} />
              <p>Only this part is made again, its music too. The rest stays as it is.</p>
              {!here && <><p>That happens on this computer.</p><SoundSetup kind="loop" what="songs" onReady={ready} /></>}
              {making.step ? <p role="status">{making.step === 'making' ? 'Singing it again…' : STEPS[making.step]}</p> : making.problem && <p role="alert">{making.problem}</p>}
              <div><Button kind="quiet" disabled={making.step !== null} onClick={() => setEdit(null)}>Cancel</Button><Button type="submit" kind="primary" disabled={!changed || !here || making.step !== null}>Sing it again</Button></div>
            </form>
          ) : p.words && <p>{p.words}</p>}
        </section>
      ))}
    </div>
  );
}
