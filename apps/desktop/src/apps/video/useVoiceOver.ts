import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { encodeWav } from '../../bridge/wav';
import { toBase64 } from '../../common/media/video-export';
import { meetingRecording } from '../../mobius/speak-when';
import { heardFrom } from '../../common/media/sound-devices';

const MIME = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

/** What was recorded as a WAV, which every part of Video reads as a sound and knows the length of. */
async function asWav(blob: Blob): Promise<{ wav: Blob; seconds: number }> {
  const ctx = new AudioContext();
  try {
    const got = await ctx.decodeAudioData(await blob.arrayBuffer());
    return { wav: new Blob([encodeWav(got.getChannelData(0), got.sampleRate)], { type: 'audio/wav' }), seconds: got.duration };
  } finally { void ctx.close(); }
}

/** Why the microphone could not be used, in words. */
function whyNot(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotFoundError') return 'No microphone was found.';
  if (name === 'NotAllowedError') return 'Mobius may not use the microphone. Allow it in your computer’s privacy settings.';
  if (name === 'NotReadableError') return 'Another app is using the microphone.';
  return 'The microphone could not be used.';
}

export interface VoiceOver {
  /** Seconds recorded so far; null while it does not record. */
  seconds: number | null;
  start: () => void;
  stop: () => void;
}

/**
 * A voice spoken over the film: the microphone, until it is stopped, kept as a clip of the project. `begun` is told once
 * the microphone is open; `done` gets the project, the clip's name and how long it is.
 */
export function useVoiceOver(project: string | null, begun: () => void, done: (project: string, clip: string, seconds: number) => void, problem: (why: string) => void): VoiceOver {
  const [seconds, setSeconds] = useState<number | null>(null);
  const now = useRef({ begun, done, problem });
  now.current = { begun, done, problem };
  const recorder = useRef<MediaRecorder | null>(null);
  const opening = useRef(false);
  const recording = seconds !== null;
  // While it records, Mobius keeps its own voice out of it.
  useEffect(() => (recording ? meetingRecording() : undefined), [recording]);
  const stop = useCallback(() => { if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop(); }, []);
  // Another project, or Video closed: what was said until then is kept in the project it was said for.
  useEffect(() => stop, [project, stop]);

  const start = useCallback(() => {
    const video = window.mobius?.video;
    if (!video || !project || recorder.current || opening.current) return;
    opening.current = true;
    void (async () => {
      let mic: MediaStream | null = null;
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: heardFrom() });
        const mimeType = MIME.find((m) => MediaRecorder.isTypeSupported(m));
        const rec = new MediaRecorder(mic, mimeType ? { mimeType } : undefined), parts: Blob[] = [], from = performance.now();
        const said = () => Math.round((performance.now() - from) / 10) / 100;
        const clock = window.setInterval(() => setSeconds(said()), 100);
        const tracks = mic.getTracks();
        rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
        rec.onstop = () => {
          window.clearInterval(clock);
          tracks.forEach((t) => t.stop());
          recorder.current = null;
          setSeconds(null);
          if (!parts.length) { now.current.problem('Nothing was recorded.'); return; }
          void asWav(new Blob(parts, { type: rec.mimeType })).then(async ({ wav, seconds: long }) => {
            const got = await video.addClip(project, 'Voice.wav', await toBase64(wav));
            if (isNotesFailure(got)) now.current.problem(got.message); else now.current.done(got.project, got.clip, long);
          }).catch(() => now.current.problem('The recording could not be kept.'));
        };
        recorder.current = rec;
        rec.start(1000);
        setSeconds(0);
        now.current.begun();
      } catch (e) {
        mic?.getTracks().forEach((t) => t.stop());
        now.current.problem(whyNot(e));
      } finally { opening.current = false; }
    })();
  }, [project]);
  return { seconds, start, stop };
}
