import { useEffect, useRef, useState } from 'react';
import { voiceWav } from './recorded-voice';
import { heardFrom } from '../common/media/sound-devices';

/** What to read aloud: about ten seconds, with a spread of sounds. */
export const SCRIPT = 'I had a lovely walk this morning. The river was high, the bridge was closed, and a small brown dog followed me all the way back to the garden gate.';
const LONGEST_MS = 20_000;

/** The microphone, recorded until it is stopped or `LONGEST_MS` is up. Nothing is kept when the page it is on goes away. */
export function useRecorder(onSound: (sound: Blob) => void, onProblem: (words: string | null) => void): { recording: boolean; record: () => Promise<void>; stop: () => void } {
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const here = useRef(true);
  const heard = useRef(onSound);
  heard.current = onSound;
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      if (recorder.current?.state === 'recording') recorder.current.stop();
    };
  }, []);
  const record = async () => {
    onProblem(null);
    let media: MediaStream;
    try {
      // As the room sounds: cleaning meant for calls would be copied into the voice.
      media = await navigator.mediaDevices.getUserMedia({ audio: heardFrom({ echoCancellation: false, noiseSuppression: false, autoGainControl: false }) });
    } catch {
      onProblem('Mobius could not use the microphone.');
      return;
    }
    const release = () => media.getTracks().forEach((t) => t.stop());
    if (!here.current) { release(); return; }
    const chunks: Blob[] = [];
    const next = new MediaRecorder(media);
    next.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    next.onstop = () => { release(); clearTimeout(limit); if (!here.current) return; setRecording(false); heard.current(new Blob(chunks, { type: next.mimeType })); };
    const limit = setTimeout(() => { if (next.state === 'recording') next.stop(); }, LONGEST_MS);
    recorder.current = next;
    next.start();
    setRecording(true);
  };
  return { recording, record, stop: () => recorder.current?.stop() };
}

/** Makes a voice from someone talking: read a few lines into the microphone, or choose a sound file. */
export function RecordedVoice({ onVoice }: { onVoice: (voice: string, name: string) => void }) {
  const [state, setState] = useState<'idle' | 'making'>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const here = useRef(true);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const make = async (sound: Blob, name: string, spoken = false) => {
    if (!here.current) return;
    setState('making');
    // Stopped at once, the microphone's recording has no sound in it to play.
    const wav = await sound.arrayBuffer().then(voiceWav).catch(() => (spoken ? null : undefined));
    const made = wav ? await window.mobius.voice?.fromRecording?.(wav).catch(() => null) : null;
    if (!here.current) return;
    setState('idle');
    if (made?.ok) onVoice(made.voice, name);
    else if (wav === undefined) setProblem('Mobius could not play that file.');
    else if (wav === null) setProblem('There is too little talking in it. Five seconds or more works best.');
    else setProblem(made?.error ?? 'Mobius could not make a voice from it.');
  };

  const { recording, record, stop } = useRecorder((sound) => void make(sound, 'My voice', true), (words) => setProblem(words));

  return (
    <div className="voice-box-recording">
      <div className="voice-box-ask">
        {recording
          ? <button type="button" className="btn" onClick={stop}>Done reading</button>
          : <button type="button" className="btn" disabled={state === 'making'} onClick={() => { setProblem(null); void record(); }}>Record a voice</button>}
        {state === 'idle' && !recording && <button type="button" className="btn" onClick={() => file.current?.click()}>Choose a sound file</button>}
        <input ref={file} type="file" accept="audio/*,video/mp4,video/webm" hidden aria-label="Sound file to make a voice from" onChange={(e) => {
          const chosen = e.target.files?.[0];
          e.target.value = '';
          if (chosen) { setProblem(null); void make(chosen, chosen.name.replace(/\.[^.]+$/, '').trim() || 'My voice'); }
        }} />
      </div>
      {recording && <p className="voice-box-script" role="status">Read this aloud, the way you would like it to sound: “{SCRIPT}”</p>}
      {state === 'making' && <p className="srow-text" role="status">Making the voice…</p>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </div>
  );
}
