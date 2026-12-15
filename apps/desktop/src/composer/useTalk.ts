import { useCallback, useEffect, useRef, useState } from 'react';
import { startTalk, talkStep, type TalkState } from './talk';

/** How often the microphone's level is read, in milliseconds. */
const TICK_MS = 50;
/** While nobody speaks, the recording so far is thrown away this often, so a stretch carries no long silence before it. */
const FRESH_MS = 4000;

export type TalkStatus = 'off' | 'listening' | 'hearing';

/**
 * Talk mode: listen until it is turned off (or a minute passes with nobody speaking), and hand each stretch of speech,
 * as words, to `onSaid` in the order it was spoken. The recording goes to the speech model the person chose, as
 * dictation does, and nothing is kept.
 */
export function useTalk(onSaid: (text: string) => void): { status: TalkStatus; level: number; problem: string | null; toggle: () => void; stop: () => void } {
  const [status, setStatus] = useState<TalkStatus>('off');
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const said = useRef(onSaid);
  said.current = onSaid;
  const session = useRef<{ stream: MediaStream; context: AudioContext; timer: number; recorder: MediaRecorder | null; startedAt: number; talk: TalkState } | null>(null);
  // Words come back in the order the stretches were spoken, however long each takes to turn into text.
  const chain = useRef<Promise<void>>(Promise.resolve());

  const record = useCallback((stream: MediaStream): MediaRecorder => {
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const parts: Blob[] = [];
    let keep = false;
    recorder.ondataavailable = (event) => { if (event.data.size > 0) parts.push(event.data); };
    recorder.onstop = () => {
      if (!keep || parts.length === 0) return;
      const blob = new Blob(parts, { type: parts[0]?.type || 'audio/webm' });
      chain.current = chain.current.then(async () => {
        const result = await window.mobius.agent.transcribe(await blob.arrayBuffer(), blob.type).catch(() => null);
        if (result?.ok) { if (result.text.trim()) said.current(result.text.trim()); } else setProblem(result && !result.ok ? result.error : 'Mobius could not turn that into words.');
      });
    };
    (recorder as MediaRecorder & { keep?: () => void }).keep = () => { keep = true; };
    recorder.start();
    return recorder;
  }, []);

  const stop = useCallback(() => {
    const now = session.current;
    session.current = null;
    if (!now) return;
    window.clearInterval(now.timer);
    if (now.recorder && now.recorder.state !== 'inactive') {
      // A stretch still being spoken when Talk is turned off is sent; silence is not.
      if (now.talk.began !== null) (now.recorder as MediaRecorder & { keep?: () => void }).keep?.();
      now.recorder.stop();
    }
    now.stream.getTracks().forEach((track) => track.stop());
    void now.context.close().catch(() => undefined);
    setLevel(0);
    setStatus('off');
  }, []);

  const start = useCallback(async () => {
    setProblem(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const begun = Date.now();
      const tick = () => {
        const now = session.current;
        if (!now) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        const loudness = Math.min(1, Math.sqrt(sum / data.length) * 3);
        setLevel(loudness);
        const at = Date.now();
        const step = talkStep(now.talk, loudness, at);
        now.talk = step.state;
        setStatus(step.state.began === null ? 'listening' : 'hearing');
        if (step.action === 'end') { stop(); return; }
        if (step.action === 'cut' || step.action === 'drop' || (step.state.began === null && at - now.startedAt >= FRESH_MS)) {
          const done = now.recorder;
          if (step.action === 'cut') (done as MediaRecorder & { keep?: () => void } | null)?.keep?.();
          done?.stop();
          now.recorder = record(now.stream);
          now.startedAt = at;
        }
      };
      session.current = { stream, context, timer: window.setInterval(tick, TICK_MS), recorder: record(stream), startedAt: begun, talk: startTalk(begun) };
      setStatus('listening');
    } catch {
      setStatus('off');
      setProblem('Mobius could not use the microphone. Check that one is connected and that Mobius is allowed to use it.');
    }
  }, [record, stop]);

  const toggle = useCallback(() => { if (session.current) stop(); else void start(); }, [start, stop]);

  useEffect(() => () => stop(), [stop]);

  return { status, level, problem, toggle, stop };
}
