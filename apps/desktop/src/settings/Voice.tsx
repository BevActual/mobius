import { startWordCanListen } from '../composer/start-word';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { KOKORO_VOICES, MOBIUS_VOICE, NANO_BASE_VOICES, SPEAK_MOODS, SUPERTONIC_VOICES, isVoiceUrl, type DeviceModel, type DeviceVoiceStatus, type ListenModel, type ListenWith, type MyVoice, type PreferencesSettings, type NanoBaseVoice, type SpeakMood, type SpeakTune, type SpeakWith } from '@mobius/shared';
import { deviceText, localStatusText, megabytes } from './voice-status';
import { RecordedVoice } from './RecordedVoice';
import { VoiceTakes } from './VoiceTakes';
import { ChangeVoice } from './ChangeVoice';
import { voiceTakes } from './voice-takes';
import { Fold, VoiceCards, voiceCards, type VoiceCard } from './VoicePicker';
import { settingPath } from './manifest';
import { Row } from './primitives';
import { Select } from '../ui';
import { Slider } from '../ui/Slider';
import { useSpeech } from '../useSpeech';
import { AdvancedSection, AppearanceSection, RemoveDataRow, SafetySection, Toggle, type SectionProps } from './sections';

const LISTEN: ReadonlyArray<{ id: ListenWith; label: string }> = [
  { id: 'device', label: 'This computer (free)' },
  { id: 'chat', label: 'Chat server' },
  { id: 'local', label: 'Speech server on this computer' },
  { id: 'elevenlabs', label: 'ElevenLabs' },
  { id: 'off', label: 'Off' },
];
const SPEAK: ReadonlyArray<{ id: SpeakWith; label: string }> = [
  { id: 'device', label: 'This computer (free)' },
  { id: 'studio', label: 'Studio voice on this computer (free, NVIDIA)' },
  { id: 'local', label: 'Speech server on this computer' },
  { id: 'elevenlabs', label: 'ElevenLabs' },
  { id: 'off', label: 'Off' },
];

/** Servers the chat model can run on that do not turn speech into text, so dictation through them cannot work. */
export function chatCannotListen(baseUrl: string): string | null {
  const url = baseUrl.trim().toLowerCase();
  if (!url) return 'No chat model is set up yet.';
  if (url.includes('anthropic.com')) return 'Anthropic does not turn speech into text.';
  if (url.startsWith('claude-code://') || url.startsWith('chatgpt://')) return 'A plan you sign in to does not turn speech into text here.';
  if (/^https?:\/\/(127\.0\.0\.1|localhost):8080\b/.test(url)) return 'A llama.cpp server does not turn speech into text.';
  return null;
}

const MODELS: ReadonlyArray<{ id: ListenModel; label: string }> = [
  { id: 'moonshine', label: 'Quick and light (Moonshine)' },
  { id: 'base.en', label: 'Whisper base' },
  { id: 'small.en', label: 'Whisper small' },
  { id: 'parakeet-v3', label: 'Most accurate (Parakeet)' },
];

/** A choice in the voice box, named on the left like its sliders. */
function BoxRow({ name, children }: { name: string; children: ReactNode }) {
  return <div className="voice-box-row"><span className="ui-slider-name" aria-hidden="true">{name}</span><div className="voice-box-pick">{children}</div></div>;
}

/** The listener's own name, as Settings shows it. */
export const listenerName = (model: ListenModel): string => (model === 'parakeet-v3' ? 'Parakeet' : model === 'moonshine' ? 'Moonshine' : 'Whisper');

/** Kokoro's voice for a saved name: the name itself when it is one of Kokoro's, otherwise Heart, the default. */
export const kokoroVoice = (saved: string): string => (KOKORO_VOICES.some((v) => v.id === saved) ? saved : 'af_heart');

/** The voice model on this computer for a saved voice: Kokoro or Supertonic for one of their voices, otherwise
 * Mobius's own voice (Nano), the default. The host falls back to whichever is set up. */
export const deviceVoiceModel = (saved: string): 'nano' | 'kokoro' | 'supertonic' =>
  KOKORO_VOICES.some((v) => v.id === saved) ? 'kokoro' : SUPERTONIC_VOICES.some((v) => v.id === saved) ? 'supertonic' : 'nano';

/** A voice made from a recording, as the host names it. */
const recorded = (voice: string): boolean => voice.startsWith('nano:mine-');
/** Mobius's base voice for a saved name: `nano:<id>` for a base voice or one made here, otherwise its own. */
const baseVoice = (saved: string): string => (recorded(saved) || NANO_BASE_VOICES.some((v) => `nano:${v.id}` === saved) ? saved : MOBIUS_VOICE);
const BLEND_WITH: ReadonlyArray<{ id: NanoBaseVoice | 'none'; label: string }> = [{ id: 'none', label: 'Nobody' }, ...NANO_BASE_VOICES];

/** Supertonic's voice for a saved name: the name itself when it is one of Supertonic's, otherwise Woman 2, the default. */
export const supertonicVoice = (saved: string): string => (SUPERTONIC_VOICES.some((v) => v.id === saved) ? saved : 'st_f2');

const DEVICE_VOICE_MODELS: ReadonlyArray<{ id: 'nano' | 'kokoro' | 'supertonic'; label: string }> = [
  { id: 'nano', label: "Mobius's voice (expressive)" },
  { id: 'supertonic', label: 'Supertonic (lighter)' },
  { id: 'kokoro', label: 'Kokoro' },
];

const DEVICE_VOICE_NAMES = { nano: "Mobius's voice", supertonic: 'Supertonic', kokoro: 'Kokoro' } as const;
const DEVICE_VOICE_FIRST = { nano: MOBIUS_VOICE, supertonic: 'st_f2', kokoro: 'af_heart' } as const;

/** The voice box knobs, with their ranges, the words at each end, and the group they show in. */
type Knob = { key: Exclude<keyof SpeakTune, 'mood' | 'blend'>; label: string; min: number; max: number; step: number; origin: number; ends: [string, string]; format: (v: number) => string };
const percent = (v: number) => `${Math.round(v * 100)}%`;
const either = (low: string, high: string) => (v: number) => (v === 0 ? 'As made' : `${Math.round(Math.abs(v) * 100)}% ${v > 0 ? high : low}`);
const TUNE_GROUPS: ReadonlyArray<{ label: string; knobs: ReadonlyArray<Knob> }> = [
  { label: 'Delivery', knobs: [
    { key: 'expressive', label: 'Expression', min: 0, max: 1, step: 0.05, origin: 0.4, ends: ['Steady', 'Lively'], format: percent },
    { key: 'range', label: 'Pitch range', min: -1, max: 1, step: 0.05, origin: 0, ends: ['Flat', 'Animated'], format: either('flatter', 'more animated') },
    { key: 'pauses', label: 'Pauses', min: -1, max: 1, step: 0.05, origin: 0, ends: ['Tight', 'Relaxed'], format: either('tighter', 'more relaxed') },
  ] },
  { label: 'Sound', knobs: [
    { key: 'pitch', label: 'Pitch', min: -12, max: 12, step: 0.5, origin: 0, ends: ['Lower', 'Higher'], format: (v) => `${v > 0 ? '+' : ''}${v} semitones` },
    { key: 'size', label: 'Size', min: -1, max: 1, step: 0.05, origin: 0, ends: ['Smaller', 'Bigger'], format: either('smaller', 'bigger') },
    { key: 'warmth', label: 'Tone', min: -1, max: 1, step: 0.05, origin: 0, ends: ['Brighter', 'Warmer'], format: either('brighter', 'warmer') },
    { key: 'breath', label: 'Breath', min: 0, max: 1, step: 0.05, origin: 0, ends: ['Clear', 'Airy'], format: percent },
    { key: 'presence', label: 'Presence', min: 0, max: 1, step: 0.05, origin: 0, ends: ['As made', 'Broadcast'], format: percent },
    { key: 'room', label: 'Room', min: 0, max: 1, step: 0.05, origin: 0, ends: ['Close', 'In a room'], format: percent },
  ] },
  { label: 'Character', knobs: [
    { key: 'layers', label: 'Deeper layers', min: 0, max: 1, step: 0.05, origin: 0, ends: ['None', 'Many voices'], format: percent },
    { key: 'mask', label: 'Mask', min: 0, max: 1, step: 0.05, origin: 0, ends: ['None', 'In a helmet'], format: percent },
    { key: 'breathing', label: 'Mask breathing', min: 0, max: 1, step: 0.05, origin: 0, ends: ['None', 'Heavy'], format: percent },
    { key: 'robot', label: 'Robot', min: 0, max: 1, step: 0.05, origin: 0, ends: ['Human', 'Machine'], format: percent },
    { key: 'radio', label: 'Radio', min: 0, max: 1, step: 0.05, origin: 0, ends: ['Clear', 'Crackly'], format: percent },
    { key: 'echo', label: 'Echo', min: 0, max: 1, step: 0.05, origin: 0, ends: ['None', 'Great hall'], format: percent },
  ] },
];
const TUNE_KNOBS = TUNE_GROUPS.flatMap((g) => g.knobs);
const MOOD_LABELS: Record<SpeakMood, string> = { calm: 'Calm', friendly: 'Friendly', excited: 'Excited', serious: 'Serious' };
const MOODS: ReadonlyArray<{ id: SpeakMood | 'none'; label: string }> = [{ id: 'none', label: 'As recorded' }, ...SPEAK_MOODS.map((id) => ({ id, label: MOOD_LABELS[id] }))];

const same = (a: SpeakTune, b: SpeakTune) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
type Change = (change: Partial<PreferencesSettings>) => void;

/** Keeps a voice just made under a name, and uses it. Making one can take a minute, so it joins the voices saved by
 * then, even if Settings was left meanwhile. */
async function keepMade(onChange: Change, mine: readonly MyVoice[], made: string, called: string, tune: SpeakTune = {}, speed = 1): Promise<string> {
  const now = (await window.mobius.preferences.get().catch(() => null))?.myVoices ?? mine;
  const short = called.slice(0, 36).replace(/\p{Cc}/gu, ' ').trim() || 'My voice';
  let kept = short;
  for (let n = 2; now.some((m) => m.name === kept); n++) kept = `${short} ${n}`;
  onChange({ speakWith: 'device', speakVoice: made, speakTune: tune, speakSpeed: speed, myVoices: [...now.slice(-99), { name: kept, voice: made, tune, speed }] });
  return kept;
}

/** Descriptions to start from: what is on the button, and what it asks for. */
const IDEAS: ReadonlyArray<{ name: string; asks: string }> = [
  { name: 'Calm narrator', asks: 'A calm man in his forties, deep and warm, reading slowly' },
  { name: 'Bright friend', asks: 'A bright young woman, friendly and quick, close to laughing' },
  { name: 'Old storyteller', asks: 'An old wizard, gentle and a bit husky, telling a story' },
  { name: 'Masked villain', asks: 'A masked villain, very deep, slow and menacing' },
];

/** A new voice, from a description or a recording. With the voice maker set up, a description makes a few takes from
 * nothing to choose from; without it, the closest of Mobius's voices is tuned to fit, and the maker is offered. */
function NewVoice({ mine, onChange }: { mine: readonly MyVoice[]; onChange: Change }) {
  const { asked, making } = useSyncExternalStore(voiceTakes.subscribe, voiceTakes.get);
  const [description, setDescription] = useState(asked);
  const [tuned, setTuned] = useState<string | null>(null);
  const [encoder] = useDeviceModel('nano-encoder');
  const [designer] = useDeviceModel('designer');
  const closest = async () => {
    const r = await window.mobius.voice?.design?.(description.trim()).catch(() => null);
    if (r?.ok) onChange({ speakWith: 'device', speakVoice: r.speakVoice, speakTune: r.speakTune, ...(r.speakSpeed ? { speakSpeed: r.speakSpeed } : {}) });
    setTuned(!r ? 'Making a voice from a description is not available here.' : r.ok ? r.summary : r.error);
  };
  const make = () => {
    if (!description.trim() || making > 0) return;
    setTuned(null);
    void (designer?.state === 'ready' ? voiceTakes.make(description.trim()) : closest());
  };
  return (
    <div className="voice-box" data-testid="new-voice">
      <form className="voice-box-ask" onSubmit={(e) => { e.preventDefault(); make(); }}>
        <input type="text" aria-label="Describe a voice" value={description} placeholder="A calm man, deep and a bit husky" maxLength={400} onChange={(e) => setDescription(e.target.value)} />
        <button type="submit" className="btn" disabled={making > 0 || !designer || !description.trim()}>Make</button>
      </form>
      {!description && (
        <div className="voice-ideas" role="group" aria-label="Ideas">
          <span className="srow-text" aria-hidden="true">Try</span>
          {IDEAS.map((i) => <button key={i.name} type="button" className="link-btn" onClick={() => setDescription(i.asks)}>{i.name}</button>)}
        </div>
      )}
      {tuned && <p className="srow-text" role="status">{tuned}</p>}
      <VoiceTakes onKeep={(take, words) => keepMade(onChange, mine, take.voice, words.split(/[,.;]/)[0]!, take.tune)} />
      {designer && designer.state !== 'ready' && designer.available && <BoxRow name="Make brand new voices"><DeviceModelSetup model="designer" name="the voice maker" /></BoxRow>}
      {encoder?.state === 'ready'
        ? <RecordedVoice onVoice={(voice, called) => void keepMade(onChange, mine, voice, called)} />
        : encoder?.available && <BoxRow name="Copy a voice from a recording"><DeviceModelSetup model="nano-encoder" name="copying a voice" /></BoxRow>}
    </div>
  );
}

/** The voice box: each knob saved when let go, and a name to keep the voice under. Absent knobs read as their resting
 * value. */
function VoiceBox({ voice, tune, speed, mine, onChange }: { voice: string; tune: SpeakTune; speed: number; mine: readonly MyVoice[]; onChange: Change }) {
  const [shown, setShown] = useState(tune);
  useEffect(() => setShown(tune), [tune]);
  const [name, setName] = useState('');
  const save = () => {
    const kept = { name: name.trim(), voice: baseVoice(voice), tune, speed };
    onChange({ myVoices: [...mine.filter((m) => m.name !== kept.name), kept] });
    setName('');
  };
  const resting = (k: string) => (k === 'mood' || k === 'blend' ? undefined : TUNE_KNOBS.find((t) => t.key === k)?.origin ?? 0);
  const commit = (next: SpeakTune) => onChange({ speakTune: Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== undefined && v !== resting(k))) as SpeakTune });
  return (
    <div className="voice-box" data-testid="voice-box">
      <BoxRow name="Blend in"><PopUp label="Blend in" value={shown.blend?.with ?? 'none'} options={BLEND_WITH} onChange={(w) => { const next = { ...shown, blend: w === 'none' ? undefined : { with: w, amount: shown.blend?.amount ?? 0.4 } }; setShown(next); commit(next); }} /></BoxRow>
      {shown.blend && (
        <Slider label="Blend amount" value={shown.blend.amount} min={0} max={1} step={0.05} bigStep={0.2} origin={0} reset={0.4} format={percent} ends={['A little', 'Mostly']}
          onChange={(amount) => setShown({ ...shown, blend: shown.blend && { ...shown.blend, amount } })} onCommit={(amount) => commit({ ...shown, blend: shown.blend && { ...shown.blend, amount } })} />
      )}
      {TUNE_GROUPS.map((g) => (
        <div key={g.label} className="voice-box-group" role="group" aria-label={g.label}>
          <p className="voice-box-head">{g.label}</p>
          {g.label === 'Delivery' && (
            <BoxRow name="Mood"><PopUp label="Mood" value={shown.mood ?? 'none'} options={MOODS} onChange={(m) => { const next = { ...shown, mood: m === 'none' ? undefined : m }; setShown(next); commit(next); }} /></BoxRow>
          )}
          {g.knobs.map((k) => (
            <Slider key={k.key} label={k.label} value={shown[k.key] ?? k.origin} min={k.min} max={k.max} step={k.step} bigStep={k.step * 4} origin={k.origin} reset={k.origin} format={k.format} ends={k.ends}
              onChange={(v) => setShown({ ...shown, [k.key]: v })} onCommit={(v) => commit({ ...shown, [k.key]: v })} />
          ))}
        </div>
      ))}
      <form className="voice-box-ask" onSubmit={(e) => { e.preventDefault(); if (name.trim()) save(); }}>
        <input type="text" aria-label="Name this voice" value={name} placeholder="Name this voice to keep it" maxLength={40} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn" disabled={!name.trim()}>{mine.some((m) => m.name === name.trim()) ? 'Replace' : 'Save voice'}</button>
      </form>
    </div>
  );
}

/** A model on this computer and how its setting up is going, kept up to date. Null until it is known. */
function useDeviceModel(model: DeviceModel): [DeviceVoiceStatus | null, (status: DeviceVoiceStatus) => void] {
  const [status, setStatus] = useState<DeviceVoiceStatus | null>(null);
  useEffect(() => {
    let live = true;
    setStatus(null);
    const fetch = () => void window.mobius.voice?.deviceStatus?.(model).then((r) => { if (live && r && 'state' in r) setStatus(r); }).catch(() => undefined);
    fetch();
    // Another model set up or removed can bring or take the program, which changes what this one would download. News
    // of this one's own progress doesn't say who speaks meanwhile, so that is kept.
    const stop = window.mobius.voice?.onDevice?.((next) => {
      if (next.model === model) setStatus((was) => (next.state === 'ready' ? next : { ...next, meanwhile: was?.meanwhile }));
      if (next.state === 'ready' || next.state === 'absent') fetch();
    });
    return () => { live = false; stop?.(); };
  }, [model]);
  return [status, setStatus];
}

/** A model on this computer (Whisper to listen, Kokoro to speak): set up (a one-time download), its progress, and Remove. */
function DeviceModelSetup({ model, name }: { model: DeviceModel; name: string }) {
  const [status, setStatus] = useDeviceModel(model);
  const [problem, setProblem] = useState<string | null>(null);
  if (!status) return null;
  const answer = (r: { ok: false; error: string } | DeviceVoiceStatus | { ok: true } | undefined | null) => {
    if (r && 'state' in r) setStatus(r);
    else if (r && 'error' in r) setProblem(r.error);
  };
  const setUp = async () => { setProblem(null); answer(await window.mobius.voice?.deviceSetup?.(model).catch(() => null)); };
  const remove = async () => {
    setProblem(null);
    const r = await window.mobius.voice?.deviceRemove?.(model).catch(() => null);
    if (r?.ok) setStatus({ ...status, state: 'absent' });
    else answer(r);
  };
  const failed = status.state === 'failed';
  return (
    <div className="inline-form device-voice">
      {status.state === 'downloading' && <progress max={status.total || 1} value={status.done ?? 0} aria-label={`Downloading ${name}`} />}
      <p className={failed ? 'field-error' : 'srow-text'} role={failed ? 'alert' : 'status'} data-testid={model === 'kokoro' ? 'voice-device-speak' : model === 'speakers' ? 'voice-device-speakers' : model === 'studio' ? 'voice-device-studio' : model === 'nano' || model === 'nano-encoder' || model === 'designer' ? `voice-device-${model}` : 'voice-device'}>{deviceText(status)}</p>
      {status.state !== 'ready' && status.meanwhile && <p className="srow-note" role="note">{DEVICE_VOICE_NAMES[status.meanwhile]} is speaking until you set this up.</p>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {status.available && (status.state === 'absent' || failed) && (
        <button type="button" className="btn" onClick={() => void setUp()}>{failed ? 'Try again' : `Set up (${megabytes(status.bytes)})`}</button>
      )}
      {status.state === 'ready' && <button type="button" className="link-btn" onClick={() => void remove()}>Remove from this computer</button>}
    </div>
  );
}

/** A choice of several, as a pop-up. */
function PopUp<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (value: T) => void }) {
  return (
    <Select label={label} hideLabel value={value} onChange={onChange} choices={options.map((o) => ({ value: o.id, label: o.label }))} />
  );
}

/** A text setting that saves itself when you press Return or leave it, once it is valid; it says what is wrong. */
function TextField({ label, value, valid, problem, onSave, placeholder }: { label: string; value: string; valid: (v: string) => boolean; problem: string; onSave: (v: string) => void; placeholder?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const ok = valid(text);
  return (
    <form className="inline-form" onSubmit={(e) => { e.preventDefault(); if (ok && text !== value) onSave(text); }}>
      <input type="text" aria-label={label} value={text} placeholder={placeholder} spellCheck={false} autoComplete="off" onChange={(e) => setText(e.target.value)} onBlur={() => { if (ok && text !== value) onSave(text); }} />
      {!ok && <span className="field-error" role="alert">{problem}</span>}
    </form>
  );
}

/** Words the voice says wrongly, each with how to say it: added with Return, tried with Hear it, removed with ×. */
function SayAs({ rules, off, onRules }: { rules: { word: string; say: string }[]; off: boolean; onRules: (rules: { word: string; say: string }[]) => void }) {
  const [word, setWord] = useState('');
  const [say, setSay] = useState('');
  const { speech, speak, stop } = useSpeech('page');
  const fits = (s: string, most: number) => s.trim().length > 0 && [...s.trim()].length <= most && !/[\u0000-\u001f\u007f]/.test(s);
  const ok = fits(word, 40) && fits(say, 80) && rules.length < 100;
  const add = () => {
    if (!ok) return;
    const w = word.trim();
    onRules([...rules.filter((r) => r.word.toLowerCase() !== w.toLowerCase()), { word: w, say: say.trim() }]);
    setWord('');
    setSay('');
  };
  const hear = (id: string, text: string) => (speech.state !== 'idle' && speech.state !== 'failed' ? stop() : void speak(id, text));
  return (
    <>
      {rules.length > 0 && (
        <ul className="say-as" aria-label="Words said differently">
          {rules.map((r) => (
            <li key={r.word}>
              <span className="say-as-word">{r.word}</span>
              <span className="say-as-arrow" aria-hidden="true">→</span>
              <span className="say-as-say">{r.say}</span>
              <button type="button" className="btn link" disabled={off} aria-label={`Hear ${r.word}`} onClick={() => hear(`say-as-${r.word}`, r.word)}>Hear it</button>
              <button type="button" className="btn link" aria-label={`Remove ${r.word}`} onClick={() => onRules(rules.filter((x) => x.word !== r.word))}>×</button>
            </li>
          ))}
        </ul>
      )}
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input type="text" aria-label="Word or name" placeholder="Word or name" value={word} spellCheck={false} autoComplete="off" onChange={(e) => setWord(e.target.value)} />
        <input type="text" aria-label="Say it as" placeholder="Say it as" value={say} spellCheck={false} autoComplete="off" onChange={(e) => setSay(e.target.value)} />
        <button type="submit" className="btn" disabled={!ok}>Add</button>
      </form>
      {speech.state === 'failed' && <p className="srow-note" role="note">{speech.error}</p>}
    </>
  );
}

function TestButton({ job, label }: { job: 'listen' | 'speak'; label: string }) {
  const [state, setState] = useState<{ ok: boolean; text: string } | 'trying' | null>(null);
  const run = async () => {
    setState('trying');
    const r = await window.mobius.voice?.test(job).catch(() => null);
    setState(!r ? { ok: false, text: 'Voice is not available here.' } : r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
  };
  return (
    <div className="inline-form">
      <button type="button" className="btn" disabled={state === 'trying'} onClick={() => void run()}>{label}</button>
      {state === 'trying' && <span className="srow-text" role="status">Trying…</span>}
      {state && state !== 'trying' && <span className={state.ok ? 'field-ok' : 'field-error'} role={state.ok ? 'status' : 'alert'}>{state.text}</span>}
    </div>
  );
}

/** One line under the address: Ready, or Not running with how to start one. Checked when the address changes, and on asking. */
function LocalStatus({ job, url }: { job: 'listen' | 'speak'; url: string }) {
  const [status, setStatus] = useState<{ ready: boolean; url: string } | 'checking' | null>(null);
  const check = useCallback(async () => {
    setStatus('checking');
    const r = await window.mobius.voice?.local?.(job).catch(() => null);
    setStatus(r && r.ok ? { ready: r.ready, url: r.url } : null);
  }, [job]);
  useEffect(() => { void check(); }, [check, url]);
  if (status === null) return null;
  return (
    <div className="inline-form">
      {status === 'checking'
        ? <span className="srow-text" role="status">Checking…</span>
        : <span className={status.ready ? 'field-ok' : 'field-error'} role="status" data-testid={`voice-local-${job}`}>{localStatusText(job, status.ready, status.url)}</span>}
      {status !== 'checking' && !status.ready && <button type="button" className="link-btn" onClick={() => void check()}>Check again</button>}
    </div>
  );
}

/**
 * Models by task, for voice: who listens and who speaks, beside the chat and quick models. The servers, voices and
 * fallbacks stay in Voice; these are the same choices.
 */
export function VoiceModelRows({ subpage, highlight, settings, preferences, onPreferences }: SectionProps) {
  const path = (row: string) => settingPath('model', subpage, row);
  const cannot = preferences.listenWith === 'chat' ? chatCannotListen(settings?.baseUrl ?? '') : null;
  const listening = preferences.listenWith === 'off' ? null : preferences.listenWith === 'elevenlabs' ? 'ElevenLabs Scribe' : preferences.listenWith === 'device' ? `${listenerName(preferences.listenModel)}${preferences.listenModel === 'parakeet-v3' ? '' : ` ${preferences.listenModel}`}, on this computer` : preferences.dictationModel;
  const chosen = deviceVoiceModel(preferences.speakVoice);
  const [status] = useDeviceModel(chosen);
  // The voice heard: the one chosen, or the one that speaks until it is set up.
  const deviceModel = status?.meanwhile ?? chosen;
  const onDevice = deviceModel === 'nano' ? "Mobius's voice"
    : deviceModel === 'kokoro'
    ? `Kokoro, ${KOKORO_VOICES.find((v) => v.id === kokoroVoice(preferences.speakVoice))?.label ?? ''}`
    : `Supertonic, ${SUPERTONIC_VOICES.find((v) => v.id === supertonicVoice(preferences.speakVoice))?.label ?? ''}`;
  const speaking = preferences.speakWith === 'off' ? null : preferences.speakWith === 'elevenlabs' ? 'ElevenLabs' : preferences.speakWith === 'device' ? `${onDevice}, on this computer` : preferences.speakWith === 'studio' ? 'Studio voice, on this computer' : `${preferences.speakModel}${preferences.speakVoice ? `, ${preferences.speakVoice}` : ''}`;
  return (
    <>
      <Row path={path('listen')} title="Listen" description="Turns your speech into text when you dictate and in meetings. Its server, model and fallback are under Listening." highlight={highlight === 'listen'}>
        <PopUp label="Listen runs on" value={preferences.listenWith} options={LISTEN} onChange={(listenWith) => void onPreferences({ listenWith })} />
        {listening && <p className="srow-text">Model: {listening}</p>}
        {cannot && <p className="srow-note" role="note">{cannot} Choose This computer or ElevenLabs.</p>}
      </Row>
      <Row path={path('speak')} title="Speak" description="Reads replies and pages aloud when you press Listen. Its voice and fallback are under Speaking." highlight={highlight === 'speak'}>
        <PopUp label="Speak runs on" value={preferences.speakWith} options={SPEAK} onChange={(speakWith) => void onPreferences({ speakWith })} />
        {speaking && <p className="srow-text">Voice: {speaking}</p>}
      </Row>
    </>
  );
}

/** What "Hear it" reads: short, with a question and a list, so the voice's pace and turns can be judged. */
const PREVIEW = "Hi, I'm Mobius. I've read your three new messages: two can wait, and one needs an answer today. Shall I draft it?";

/** The speed slider, kept as it moves and saved when let go, and a button to hear the voice at that speed. */
function SpeedAndPreview({ speed, off, onSpeed }: { speed: number; off: boolean; onSpeed: (speed: number) => void }) {
  const [shown, setShown] = useState(speed);
  useEffect(() => setShown(speed), [speed]);
  const { speech, speak, stop } = useSpeech('page');
  const playing = speech.state === 'loading' || speech.state === 'speaking';
  return (
    <div className="voice-speed">
      <Slider label="Speed" hideLabel value={shown} min={0.5} max={2} step={0.05} bigStep={0.25} origin={1} reset={1} format={(v) => `${v.toFixed(2)}×`} ends={['Slower', 'Faster']} onChange={setShown} onCommit={onSpeed} />
      <button type="button" className="btn" disabled={off} onClick={() => (playing ? stop() : void speak('voice-preview', PREVIEW))}>{speech.state === 'loading' ? 'Getting ready…' : playing ? 'Stop' : 'Hear it'}</button>
      {speech.state === 'failed' && <p className="srow-note" role="note">{speech.error}</p>}
    </div>
  );
}

/** The rows under Advanced: search opens it when it lands on one. */
const ADVANCED_SPEAKING = ['speak-with', 'speak-device-model', 'speak-device', 'speak-studio', 'speak-model', 'speak-voice', 'speak-url', 'speak-check', 'speak-say-as', 'speak-fallback', 'speak-test'];
const ADVANCED_LISTENING = ['listen-with', 'listen-accuracy', 'listen-model', 'listen-url', 'listen-fallback', 'listen-test'];

/** What a voice of the person's own says when it is picked, as Mobius's voices do in their samples. */
const HELLO = 'You have two new messages. Shall I read them to you?';

/** The voices, with one line for whatever stops them being heard. Picking one takes off the last one's tuning, which can
 * be put back. */
function PickVoice({ preferences, own, status, onChange }: { preferences: PreferencesSettings; own: boolean; status: DeviceVoiceStatus | null; onChange: SectionProps['onPreferences'] }) {
  const mine = preferences.myVoices ?? [];
  const tune = preferences.speakTune ?? {};
  const { speech, speak } = useSpeech('page');
  const [before, setBefore] = useState<SpeakTune | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const voice = baseVoice(preferences.speakVoice);
  const using = mine.find((m) => m.voice === voice && m.speed === preferences.speakSpeed && same(m.tune, tune)) ?? (recorded(voice) ? mine.find((m) => m.voice === voice) : undefined);
  const ready = status?.state === 'ready';
  const pick = (card: VoiceCard) => {
    setBefore(!using && Object.keys(tune).length > 0 ? tune : null);
    return (saving.current = Promise.resolve(onChange({ speakWith: 'device', speakVoice: card.voice, speakTune: card.mine?.tune ?? {}, ...(card.mine ? { speakSpeed: card.mine.speed } : {}) })));
  };
  const remove = (gone: MyVoice) => {
    const left = mine.filter((m) => m !== gone);
    const last = recorded(gone.voice) && !left.some((m) => m.voice === gone.voice);
    void onChange({ myVoices: left, ...(last ? { speakVoice: MOBIUS_VOICE, speakTune: {} } : {}) });
    // The copy of the person's voice goes with the last voice made from it.
    if (last) void window.mobius.voice?.forget?.(gone.voice).catch(() => undefined);
  };
  const other = preferences.speakWith === 'off' ? 'Speaking is off. Pick a voice to turn it on.'
    : own ? null
    : `${preferences.speakWith === 'device' ? DEVICE_VOICE_NAMES[deviceVoiceModel(preferences.speakVoice)] : SPEAK.find((o) => o.id === preferences.speakWith)?.label ?? 'Another voice'} is speaking. Pick a voice to change that.`;
  return (
    <div className="voice-box" data-testid="voice-picker">
      <VoiceCards mine={mine} picked={own ? (using ? `yours:${using.name}` : voice) : null} waiting={own && status !== null && !ready} onPick={pick}
        onHear={(card) => { if (ready || !own) void saving.current.then(() => speak('voice-preview', `Hi, I'm ${card.name}. ${HELLO}`)); }} />
      {other && <p className="srow-text" role="status">{other}</p>}
      {speech.state === 'loading' && <p className="srow-text" role="status">Getting ready…</p>}
      {speech.state === 'failed' && <p className="srow-note" role="note">{speech.error}</p>}
      {before && own && !using && Object.keys(tune).length === 0 && (
        <button type="button" className="link-btn" onClick={() => { void onChange({ speakTune: before }); setBefore(null); }}>Put back my fine-tuning</button>
      )}
      {own && ready && (
        <ChangeVoice key={voice} tune={tune} speed={preferences.speakSpeed} onHear={() => { void saving.current.then(() => speak('voice-preview', HELLO)); }}
          onChange={(speakTune, speakSpeed) => { saving.current = Promise.resolve(onChange({ speakTune, speakSpeed })); }}
          onKeep={(words) => keepMade(onChange, mine, voice, `${using?.name ?? voiceCards([], voice, true).find((c) => c.voice === voice)?.name ?? 'My voice'}, ${words}`, tune, preferences.speakSpeed)} />
      )}
      {own && using && <button type="button" className="link-btn" onClick={() => remove(using)}>Remove {using.name}</button>}
    </div>
  );
}

/** Who listens when you dictate, and who speaks answers aloud: each with its own service and a fallback. */
export function VoiceSection({ subpage, highlight, settings, preferences, onPreferences }: SectionProps) {
  const path = (row: string) => settingPath('model', subpage, row);
  const set = (change: Partial<PreferencesSettings>) => void onPreferences(change);
  const [voiceStatus] = useDeviceModel(deviceVoiceModel(preferences.speakVoice));
  const urlProblem = 'Use an address starting with http:// or https://, with no spaces.';
  if (subpage === 'speaking') {
    const local = preferences.speakWith === 'local' || preferences.speakFallback === 'local';
    const device = preferences.speakWith === 'device' || preferences.speakFallback === 'device';
    const studio = preferences.speakWith === 'studio' || preferences.speakFallback === 'studio';
    const served = [preferences.speakWith, preferences.speakFallback].some((w) => w === 'local' || w === 'elevenlabs');
    const model = deviceVoiceModel(preferences.speakVoice);
    const own = preferences.speakWith === 'device' && model === 'nano';
    // The voice box and listening back change Mobius's voice, so they wait until it is the one speaking.
    const tunable = own && voiceStatus?.state === 'ready';
    // One voice: the Studio voice is now Mobius's own voice on this computer, so it is offered only to whoever chose it.
    const speakOptions = SPEAK.filter((o) => o.id !== 'studio' || studio);
    const setUp = device && (
      <Row path={path('speak-device')} title={tunable ? `${DEVICE_VOICE_NAMES[model]} on this computer` : `Set up ${DEVICE_VOICE_NAMES[model]}`} description="A one-time download. Free, and nothing read aloud leaves this computer." highlight={highlight === 'speak-device'}>
        <DeviceModelSetup key={model} model={model} name={DEVICE_VOICE_NAMES[model]} />
        {tunable && <p className="srow-text">Chatterbox Nano by Resemble AI (MIT), speaking in voices made for Mobius.</p>}
        {model === 'supertonic' && <p className="srow-text">Supertonic 3 by Supertone: its code under MIT, its voice model under OpenRAIL-M.</p>}
      </Row>
    );
    const waiting = device && voiceStatus !== null && voiceStatus.state !== 'ready';
    return (
      <>
        <Row path={path('speak-pick')} title="Voice" highlight={highlight === 'speak-pick'}>
          <PickVoice preferences={preferences} own={own} status={voiceStatus} onChange={onPreferences} />
        </Row>
        {waiting && setUp}
        {tunable && (
          <Row path={path('speak-new')} title="New voice" description="Describe one, or copy one from a recording." highlight={highlight === 'speak-new'}>
            <NewVoice mine={preferences.myVoices ?? []} onChange={set} />
          </Row>
        )}
        <Row path={path('speak-speed')} title="Speed" {...(preferences.speakWith === 'studio' ? { description: 'The Studio voice keeps its own pace.' } : preferences.speakWith === 'elevenlabs' ? { description: 'ElevenLabs goes from 0.7 to 1.2 times.' } : {})} highlight={highlight === 'speak-speed'}>
          <SpeedAndPreview speed={preferences.speakSpeed} off={preferences.speakWith === 'off'} onSpeed={(speakSpeed) => set({ speakSpeed })} />
        </Row>
        <Row path={path('read-aloud')} title="Read replies aloud" description="Each new reply is read as it arrives. Esc, or a new message, stops it. Off, nothing is read until you press Read aloud or Listen." highlight={highlight === 'read-aloud'}>
          <Toggle label="Read replies aloud" checked={preferences.readAloud} onChange={(readAloud) => set({ readAloud })} />
        </Row>
        {tunable && (
          <Fold title="Fine-tune" open={highlight === 'speak-tune'}>
            <Row path={path('speak-tune')} title="Voice box" description="Changes how the picked voice speaks and sounds. Hear it, above, tries it." highlight={highlight === 'speak-tune'}>
              <VoiceBox voice={preferences.speakVoice} tune={preferences.speakTune ?? {}} speed={preferences.speakSpeed} mine={preferences.myVoices ?? []} onChange={set} />
            </Row>
          </Fold>
        )}
        <Fold title="Advanced" open={ADVANCED_SPEAKING.includes(highlight ?? '')}>
          <Row path={path('speak-with')} title="Speak with" description="This computer for free, a speech server you run, ElevenLabs, or off." highlight={highlight === 'speak-with'}>
          <PopUp label="Speak with" value={preferences.speakWith} options={speakOptions} onChange={(speakWith) => set({ speakWith })} />
          {(preferences.speakWith === 'elevenlabs' || preferences.speakFallback === 'elevenlabs') && <p className="srow-text">ElevenLabs needs its key, added in Gateways.</p>}
        </Row>
          {device && (
            <Row path={path('speak-device-model')} title="Voice on this computer" description="Mobius's voice laughs, sighs and pauses where a reply asks it to, and can be tuned; it takes about 600 MB of memory while it speaks. Supertonic is lighter and Kokoro the plainest; neither reads expressions." highlight={highlight === 'speak-device-model'}>
            <PopUp label="Voice on this computer" value={model} options={DEVICE_VOICE_MODELS} onChange={(m) => set({ speakVoice: DEVICE_VOICE_FIRST[m] })} />
          </Row>
          )}
          {!waiting && setUp}
          {studio && (
            <Row path={path('speak-studio')} title="Studio voice on this computer" description="One natural voice, made for Mobius, on an NVIDIA card with 8 GB or more. It loads when first used and rests after two quiet minutes; Kokoro reads meanwhile when it's the fallback." highlight={highlight === 'speak-studio'}>
            <DeviceModelSetup model="studio" name="the Studio voice" />
          </Row>
          )}
          {served && (
            <Row path={path('speak-model')} title="Voice model" description="The model asked for when speaking." highlight={highlight === 'speak-model'}>
            <TextField label="Voice model" value={preferences.speakModel} valid={(v) => v.length >= 1 && v.length <= 200 && !/\n/.test(v)} problem="Use a model name of 1 to 200 characters." onSave={(speakModel) => set({ speakModel })} />
          </Row>
          )}
        {preferences.speakWith !== 'studio' && !(preferences.speakWith === 'device' && model === 'nano') && <Row path={path('speak-voice')} title="Voice" description={preferences.speakWith === 'device' ? `One of ${model === 'kokoro' ? "Kokoro's" : "Supertonic's"} voices on this computer.` : "The voice to speak with. Empty uses the server's own."} highlight={highlight === 'speak-voice'}>
          {preferences.speakWith === 'device'
            ? (model === 'kokoro'
              ? <PopUp label="Voice" value={kokoroVoice(preferences.speakVoice)} options={KOKORO_VOICES} onChange={(speakVoice) => set({ speakVoice })} />
              : <PopUp label="Voice" value={supertonicVoice(preferences.speakVoice)} options={SUPERTONIC_VOICES} onChange={(speakVoice) => set({ speakVoice })} />)
            : <TextField label="Voice" value={preferences.speakVoice} valid={(v) => v.length <= 100 && !/\n/.test(v)} problem="Up to 100 characters." placeholder="The server's own" onSave={(speakVoice) => set({ speakVoice })} />}
        </Row>}
          {local && (
            <Row path={path('speak-url')} title="Speech server on this computer" description="Its address, in OpenAI's audio format, as Kokoro serves it." highlight={highlight === 'speak-url'}>
            <TextField label="Speaking server address" value={preferences.speakUrl} valid={isVoiceUrl} problem={urlProblem} onSave={(speakUrl) => set({ speakUrl })} />
            <LocalStatus job="speak" url={preferences.speakUrl} />
          </Row>
          )}
          {tunable && (
            <Row path={path('speak-check')} title="Listen back before speaking" description="Mobius listens to each line before playing it and reads it again if a word came out wrong. Uses Moonshine, when Mobius listens on this computer with it; a corrected line takes a second or two longer." highlight={highlight === 'speak-check'}>
            <Toggle label="Listen back before speaking" checked={preferences.speakCheck ?? true} onChange={(speakCheck) => set({ speakCheck })} />
          </Row>
          )}
          <Row path={path('speak-say-as')} title="Say words as" description="Names and words the voice gets wrong, with how to say them (Nguyen as Win). Used whatever voice speaks." highlight={highlight === 'speak-say-as'}>
          <SayAs rules={preferences.speakSayAs ?? []} off={preferences.speakWith === 'off'} onRules={(speakSayAs) => set({ speakSayAs })} />
        </Row>
          <Row path={path('speak-fallback')} title="If that cannot speak" description="What to try next." highlight={highlight === 'speak-fallback'}>
          <PopUp label="If that cannot speak" value={preferences.speakFallback} options={speakOptions} onChange={(speakFallback) => set({ speakFallback })} />
        </Row>
          <Row path={path('speak-test')} title="Try speaking" description="Ask the chosen server whether it answers." highlight={highlight === 'speak-test'}>
          <TestButton job="speak" label="Try speaking" />
        </Row>
        </Fold>
      </>
    );
  }
  const cannot = preferences.listenWith === 'chat' ? chatCannotListen(settings?.baseUrl ?? '') : null;
  const local = preferences.listenWith === 'local' || preferences.listenFallback === 'local';
  const device = preferences.listenWith === 'device' || preferences.listenFallback === 'device';
  const served = [preferences.listenWith, preferences.listenFallback].some((w) => w === 'chat' || w === 'local');
  return (
    <>
      {preferences.listenWith !== 'device' && (
        <p className="srow-note" role="note">{preferences.listenWith === 'off' ? 'Listening is off.' : `${LISTEN.find((o) => o.id === preferences.listenWith)?.label} is listening.`} <button type="button" className="link-btn" onClick={() => set({ listenWith: 'device' })}>Listen on this computer</button></p>
      )}
      {device && (
        <Row path={path('listen-device')} title={`${listenerName(preferences.listenModel)} on this computer`} description="Free and private: a one-time download, then nothing you say leaves this computer." highlight={highlight === 'listen-device'}>
          <DeviceModelSetup model={preferences.listenModel} name={listenerName(preferences.listenModel)} />
          {preferences.listenModel === 'parakeet-v3' && <p className="srow-text">Parakeet TDT 0.6B v3 by NVIDIA, under CC-BY-4.0. It hears 25 European languages and finds the language itself.</p>}
          {preferences.listenModel === 'moonshine' && <p className="srow-text">Moonshine v2 by Moonshine AI, under MIT. English, about 140 MB; it writes a sentence down about four times sooner than Whisper base.</p>}
        </Row>
      )}
      <Row path={path('listen-start-word')} title="Start Mobius Live by saying “Hey Mobius”" description="While Live is off, Mobius keeps the microphone open and writes down short things said near it, on this computer only, to hear its name. What follows the name is the first thing it hears. Nothing is kept." highlight={highlight === 'listen-start-word'}>
        <Toggle label="Start Mobius Live by saying Hey Mobius" checked={!!preferences.liveStartWord} disabled={!startWordCanListen(preferences.listenWith, preferences.listenFallback)} onChange={(liveStartWord) => set({ liveStartWord })} />
        {!startWordCanListen(preferences.listenWith, preferences.listenFallback) && <p className="srow-note" role="note">Needs listening on this computer, for both Listen with and If that cannot listen, so nothing said near the computer is sent anywhere.</p>}
      </Row>
      {device && (
        <Row path={path('listen-speakers')} title="Who spoke, in meeting notes" description="A meeting's transcript reads in turns, Speaker 1, Speaker 2 and on, the same names all through the meeting. Set up to turn it on; remove to turn it off." highlight={highlight === 'listen-speakers'}>
          <DeviceModelSetup model="speakers" name="Speaker labels" />
        </Row>
      )}
      <Fold title="Advanced" open={ADVANCED_LISTENING.includes(highlight ?? '')}>
        <Row path={path('listen-with')} title="Listen with" description="Speech to text: Moonshine, Whisper or Parakeet on this computer for free, the chat model's server, a speech server you run, or ElevenLabs." highlight={highlight === 'listen-with'}>
        <PopUp label="Listen with" value={preferences.listenWith} options={LISTEN} onChange={(listenWith) => set({ listenWith })} />
        {cannot && <p className="srow-note" role="note">{cannot} Dictation will not work this way: choose This computer or ElevenLabs.</p>}
        {(preferences.listenWith === 'elevenlabs' || preferences.listenFallback === 'elevenlabs') && <p className="srow-text">ElevenLabs needs its key, added in Gateways.</p>}
      </Row>
        {device && (
          <Row path={path('listen-accuracy')} title="Accuracy" description="Moonshine is the quickest and lightest, and suits dictation, Talk and meetings in English. Whisper is the older choice. Most accurate is Parakeet, about 670 MB, with 25 languages." highlight={highlight === 'listen-accuracy'}>
          <PopUp label="Accuracy" value={preferences.listenModel} options={MODELS} onChange={(listenModel) => set({ listenModel })} />
        </Row>
        )}
        {served && (
          <Row path={path('listen-model')} title="Speech model" description="The model asked for when you dictate." highlight={highlight === 'listen-model'}>
          <TextField label="Speech model" value={preferences.dictationModel} valid={(v) => v.length >= 1 && v.length <= 200 && !/\n/.test(v)} problem="Use a model name of 1 to 200 characters." onSave={(dictationModel) => set({ dictationModel })} />
        </Row>
        )}
        {local && (
          <Row path={path('listen-url')} title="Speech server on this computer" description="Its address, in OpenAI's audio format, as faster-whisper serves it." highlight={highlight === 'listen-url'}>
          <TextField label="Listening server address" value={preferences.listenUrl} valid={isVoiceUrl} problem={urlProblem} onSave={(listenUrl) => set({ listenUrl })} />
          <LocalStatus job="listen" url={preferences.listenUrl} />
        </Row>
        )}
        <Row path={path('listen-fallback')} title="If that cannot listen" description="What to try next." highlight={highlight === 'listen-fallback'}>
        <PopUp label="If that cannot listen" value={preferences.listenFallback} options={LISTEN} onChange={(listenFallback) => set({ listenFallback })} />
      </Row>
        <Row path={path('listen-test')} title="Try listening" description="Ask the chosen server whether it answers." highlight={highlight === 'listen-test'}>
        <TestButton job="listen" label="Try listening" />
      </Row>
      </Fold>
    </>
  );
}

/** General: how Mobius starts, and the computer while it works. */
export function GeneralSection(props: SectionProps) {
  return (
    <>
      <AppearanceSection {...props} subpage="general" />
      <AdvancedSection {...props} subpage="desktop" />
    </>
  );
}

export const MemorySection = (props: SectionProps) => <SafetySection {...props} subpage="memory" />;
export const PrivacySection = (props: SectionProps) => <><SafetySection {...props} subpage="privacy" /><RemoveDataRow subpage="privacy" highlight={props.highlight} /></>;

/** Extensions has an app of its own: Settings opens it rather than repeating its pages. */
export function ExtensionsSettings({ highlight, onOpenApp }: SectionProps) {
  return (
    <Row path={settingPath('extensions', 'open', 'extensions-app')} title="Open Store" description="Add and remove apps, and install, update and turn off skills, connectors and plugins." highlight={highlight === 'extensions-app'}>
      <button type="button" className="btn" disabled={!onOpenApp} onClick={() => onOpenApp?.('skills')}>Open Store</button>
    </Row>
  );
}
