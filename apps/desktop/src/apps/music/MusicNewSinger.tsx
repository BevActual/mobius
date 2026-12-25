import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MOBIUS_VOICE, NANO_BASE_VOICES, type MyVoice, type NanoBaseVoice } from '@mobius/shared';
import { Button, Segmented, Select, Slider } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { SingerPicture } from './StudioSinger';
import { keepPrint, mixPrints, printOf, type SingerCard, type VoicePrint } from './studio-singer';
import { VOICE_PRINTS } from './studio-voice-prints';
import { DeviceModelSetup, useDeviceModel } from '../../settings/DeviceModelSetup';
import { addVoice } from '../../settings/my-voices';
import { SCRIPT, useRecorder } from '../../settings/RecordedVoice';
import { bestPart, readRecording, VOICE_RATE, wavText } from '../../settings/recorded-voice';
import { TAKES, voiceTakes, type Take } from '../../settings/voice-takes';
import { soundUrl } from '../../mobius/useSpeech';

type How = 'words' | 'recording' | 'blend';
const NTH = ['first', 'second', 'third'];
const COLORS = ['teal', 'violet', 'coral'];
const LINE = 'Leave a light on for me, I’ll be home before the morning.';

/** One sound at a time: pressed again, or when the window closes, it stops. */
function useHearing(): { playing: string | null; hear: (id: string, sound: () => Promise<string | null>) => void; stop: () => void } {
  const [playing, setPlaying] = useState<string | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const turn = useRef(0);
  const stop = () => { turn.current++; player.current?.pause(); player.current = null; setPlaying(null); };
  useEffect(() => () => { turn.current++; player.current?.pause(); }, []);
  const hear = (id: string, sound: () => Promise<string | null>) => {
    const same = playing === id;
    stop();
    if (same) return;
    const mine = turn.current;
    setPlaying(id);
    void sound().then((data) => {
      if (turn.current !== mine) return;
      if (!data) { setPlaying(null); return; }
      // The window's content rules let sound play from blob: but not data: addresses.
      const url = soundUrl(data);
      const next = new Audio(url);
      player.current = next;
      const done = () => { if (url.startsWith('blob:')) URL.revokeObjectURL(url); if (player.current === next) { player.current = null; setPlaying(null); } };
      next.onended = done;
      next.onpause = done;
      next.play().catch(done);
    });
  };
  return { playing, hear, stop };
}

const readUrl = async (data: string) => readRecording(await (await fetch(soundUrl(data))).arrayBuffer());
const printed = (samples: Float32Array | null | undefined): VoicePrint | null => (samples ? printOf(samples, VOICE_RATE) : null);

/** How the blend leans, in words. */
export const leaning = (a: string, b: string, amount: number): string => (amount < 0.02 ? `Only ${a}` : amount < 0.42 ? `Mostly ${a}` : amount <= 0.58 ? 'As much of each' : amount < 0.98 ? `Mostly ${b}` : `Only ${b}`);

/** A new singer for the row: from a description, from someone talking, or two of the voices mixed. It joins the person's own voices, and Mobius goes on speaking in the one it had. */
export function StudioNewSinger({ current, cards, canSing, onClose, onKept }: {
  current: SingerCard | null;
  cards: readonly SingerCard[];
  canSing: boolean;
  onClose: () => void;
  /** The singer was kept; `singNow` when it was asked to be heard singing at once. */
  onKept: (voice: MyVoice, singNow: boolean) => void;
}) {
  const [how, setHow] = useState<How>('words');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { playing, hear, stop } = useHearing();
  const [encoder] = useDeviceModel('nano-encoder');
  const [designer] = useDeviceModel('designer');

  // From words
  const made = useSyncExternalStore(voiceTakes.subscribe, voiceTakes.get);
  const [asks, setAsks] = useState(made.asked);
  const [chosen, setChosen] = useState(0);
  const [prints, setPrints] = useState<Record<string, VoicePrint>>({});
  useEffect(() => {
    for (const t of made.takes) if (!prints[t.voice]) void readUrl(t.sample).then((s) => { const p = printed(s); if (p) setPrints((all) => ({ ...all, [t.voice]: p })); }, () => {});
  }, [made.takes]); // eslint-disable-line react-hooks/exhaustive-deps
  const take: Take | undefined = made.takes[chosen];

  // From a recording
  const [heard, setHeard] = useState<{ name: string; samples: Float32Array; from: number; kept: Float32Array } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const read = async (sound: Blob, name: string) => {
    setProblem(null);
    const samples = await sound.arrayBuffer().then(readRecording).catch(() => null);
    if (!samples) { setProblem('Mobius could not play that file.'); return; }
    const best = bestPart(samples);
    if (!best) { setProblem('There is too little talking in it. Five seconds or more works best.'); return; }
    setHeard({ name, samples, ...best });
  };
  const { recording, record, stop: stopRecording } = useRecorder((s) => void read(s, 'My voice'), setProblem);

  // A blend: anyone who can be mixed on the left, one of Mobius's own voices on the right.
  const mixable = cards.filter((c) => c.voice && !c.tune?.blend);
  const [left, setLeft] = useState(() => (mixable.find((c) => c.id === current?.id) ?? mixable[0])?.id ?? MOBIUS_VOICE);
  const [right, setRight] = useState<string>(() => (left === 'nano:victor' ? 'zoe' : 'victor'));
  const [amount, setAmount] = useState(0.4);
  const a = cards.find((c) => c.id === left);
  const b = cards.find((c) => c.id === `nano:${right}`);
  const blend = { ...a?.tune, blend: { with: right as NanoBaseVoice, amount } };
  const mixed = a?.print && b?.print ? mixPrints(a.print, b.print, amount) : a?.print ?? b?.print;

  const keep = async (called: string, voice: { voice: string; tune: MyVoice['tune'] }, print: VoicePrint | null | undefined, singNow = false) => {
    stop();
    setBusy(true);
    const kept = await addVoice(called, voice);
    setBusy(false);
    if (!kept) { setProblem('Mobius could not keep that singer.'); return; }
    if (print && voice.voice.startsWith('nano:mine-')) keepPrint(voice.voice, print);
    onKept(kept, singNow);
  };
  const keepTake = async () => {
    if (!take) return;
    voiceTakes.kept(take.voice, made.asked.split(/[,.;]/)[0]!);
    await keep(made.asked.split(/[,.;]/)[0]!, { voice: take.voice, tune: take.tune }, prints[take.voice]);
  };
  const keepRecording = async () => {
    if (!heard) return;
    setBusy(true);
    setProblem(null);
    const got = await window.mobius.voice?.fromRecording?.(wavText(heard.kept)).catch(() => null);
    setBusy(false);
    if (!got?.ok) { setProblem(got?.error ?? 'Mobius could not make a voice from it.'); return; }
    await keep(heard.name, { voice: got.voice, tune: {} }, printed(heard.kept), canSing);
  };
  const needsDesigner = !!designer && designer.state !== 'ready';
  const needsEncoder = !!encoder && encoder.state !== 'ready';
  const make = () => { setProblem(null); setChosen(0); stop(); void voiceTakes.make(asks.trim()); };
  const fresh = made.takes.length > 0 && asks.trim() === made.asked;

  return (
    <Dialog open wide className="new-singer" title="New singer" onOpenChange={(next) => { if (!next && !busy) onClose(); }}
      actions={<>
        {how === 'words' && fresh && <Button className="new-singer-first" disabled={busy || made.making > 0} onClick={make}>Three more</Button>}
        {how === 'recording' && heard && <Button className="new-singer-first" disabled={busy} onClick={() => file.current?.click()}>Another file</Button>}
        {how === 'blend' && a && b && <span className="new-singer-first new-singer-lean">{leaning(a.name, b.name, amount)}</span>}
        <Button kind="quiet" disabled={busy} onClick={onClose}>Cancel</Button>
        {how === 'words' && (fresh
          ? <Button kind="primary" disabled={busy || !take || !!take.kept} onClick={() => void keepTake()}>{`Keep the ${NTH[chosen] ?? 'one'}`}</Button>
          : <Button kind="primary" disabled={busy || made.making > 0 || !asks.trim() || !designer || needsDesigner} onClick={make}>Make three</Button>)}
        {how === 'recording' && <Button kind="primary" disabled={busy || !heard || needsEncoder} onClick={() => void keepRecording()}>{canSing ? 'Hear it sing' : 'Keep this singer'}</Button>}
        {how === 'blend' && <Button kind="primary" disabled={busy || !a?.voice || !b || a === b} onClick={() => a?.voice && b && void keep(`${a.name} and ${b.name}`, { voice: a.voice, tune: blend }, null)}>Keep this singer</Button>}
      </>}>
      <Segmented label="How to make a singer" className="new-singer-how" value={how} onChange={(h) => { stop(); setProblem(null); setHow(h); }}
        choices={[{ value: 'words', label: 'From words' }, { value: 'recording', label: 'From a recording' }, { value: 'blend', label: 'A blend' }]} />
      {how === 'words' && <>
        <textarea className="ui-field-input new-singer-asks" aria-label="Describe the singer" rows={2} maxLength={400} value={asks} placeholder="A husky woman, a little tired, close to the microphone" onChange={(e) => setAsks(e.target.value)} />
        {needsDesigner && designer.available && <DeviceModelSetup model="designer" name="the voice maker" />}
        {(made.takes.length > 0 || made.making > 0) && <>
          <p className="studio-make-note">Each one says a line. Press to hear it.</p>
          <div className="new-singer-takes" role="radiogroup" aria-label="Singers made from your words">
            {Array.from({ length: TAKES }, (_, i) => {
              const t = made.takes[i];
              return (
                <button key={i} type="button" role="radio" className="new-singer-take" aria-checked={!!t && i === chosen} disabled={!t} data-waiting={!t || undefined} onClick={() => { if (t) { setChosen(i); hear(t.voice, () => Promise.resolve(t.sample)); } }}>
                  <SingerPicture print={t && prints[t.voice]} color={COLORS[i]!} size={88} play={t ? (playing === t.voice ? 'stop' : 'play') : undefined} />
                  <span>{t ? `${NTH[i]![0]!.toUpperCase()}${NTH[i]!.slice(1)}` : made.making === i + 1 ? 'Making…' : ' '}</span>
                </button>
              );
            })}
          </div>
          {made.making > 0 && <p className="studio-make-note" role="status">{`Making ${made.making} of ${TAKES}. Each takes about a minute.`}</p>}
        </>}
        {made.problem && fresh && <p className="field-error" role="alert">{made.problem}</p>}
      </>}
      {how === 'recording' && <>
        {heard ? <Wave samples={heard.samples} from={heard.from} length={heard.kept.length} /> : recording
          ? <p className="new-singer-script" role="status">Read this aloud, or sing it: “{SCRIPT}”</p>
          : <p className="studio-make-note">Someone talking for five seconds or more. A quiet room and one voice work best.</p>}
        {!heard && <div className="studio-make-row">
          {recording ? <Button onClick={stopRecording}>Done reading</Button> : <><Button onClick={() => file.current?.click()}>Choose a sound file</Button><Button onClick={() => void record()}>Record</Button></>}
        </div>}
        <input ref={file} type="file" accept="audio/*,video/mp4,video/webm" hidden aria-label="Sound file to make a singer from" onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          if (picked) void read(picked, picked.name.replace(/\.[^.]+$/, '').trim() || 'My voice');
        }} />
        {needsEncoder && encoder.available && <DeviceModelSetup model="nano-encoder" name="copying a voice" />}
        <p className="studio-make-note">{heard ? 'The clearest five seconds are used. ' : ''}You’re making a voice from a recording. What you do with it is your responsibility.</p>
      </>}
      {how === 'blend' && a && b && <>
        <div className="new-singer-blend">
          <div className="new-singer-side"><SingerPicture print={a.print} color={a.color} size={86} /><Select label="First voice" hideLabel value={left} choices={mixable.map((c) => ({ value: c.id, label: c.name }))} onChange={setLeft} /></div>
          <button type="button" className="new-singer-mix" aria-label={playing === 'blend' ? 'Stop' : `Hear ${a.name} and ${b.name} mixed`} onClick={() => hear('blend', async () => {
            const r = await window.mobius.voice?.say?.(LINE, a.voice!, blend).catch(() => null);
            if (!r?.ok) setProblem(r?.error ?? 'Mobius could not say a line in that voice.');
            return r?.ok ? r.audio : null;
          })}>
            <SingerPicture print={mixed} color={`color-mix(in oklab, var(--c-${b.color}) ${Math.round(amount * 100)}%, var(--c-${a.color}))`} size={124} play={playing === 'blend' ? 'stop' : 'play'} />
          </button>
          <div className="new-singer-side"><SingerPicture print={b.print} color={b.color} size={86} /><Select label="Second voice" hideLabel value={right} choices={NANO_BASE_VOICES.filter((v) => VOICE_PRINTS[v.id]).map((v) => ({ value: v.id, label: v.label.replace(/ \(.*$/, '') }))} onChange={setRight} /></div>
        </div>
        <Slider label="How much of each" hideLabel hideValue value={amount} min={0} max={1} step={0.01} bigStep={0.1} origin={0} reset={0.5} format={(v) => leaning(a.name, b.name, v)} onChange={setAmount} />
      </>}
      {busy && <progress aria-label="Making the singer" />}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </Dialog>
  );
}

/** A recording's shape, the stretch the voice is made from in color. */
function Wave({ samples, from, length }: { samples: Float32Array; from: number; length: number }) {
  const bars = 110, each = Math.max(1, Math.floor(samples.length / bars));
  const loud = Array.from({ length: bars }, (_, i) => { let m = 0; for (let k = i * each; k < Math.min(samples.length, (i + 1) * each); k += 8) m = Math.max(m, Math.abs(samples[k]!)); return m; });
  const top = Math.max(1e-4, ...loud);
  return (
    <svg className="new-singer-wave" viewBox={`0 0 ${bars * 4} 60`} preserveAspectRatio="none" role="img" aria-label="The recording, with the five seconds that are used in color">
      {loud.map((v, i) => { const h = 2 + (v / top) * 54; return <rect key={i} x={i * 4} y={30 - h / 2} width="2.4" height={h} rx="1.2" data-used={(i + 0.5) * each >= from && (i + 0.5) * each < from + length ? true : undefined} />; })}
    </svg>
  );
}
