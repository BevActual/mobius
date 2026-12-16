import { useCallback, useEffect, useRef, useState } from 'react';
import { encodeWav, LISTENING_RATE } from '../bridge/wav';
import { startTalk, talkStep, PRE_ROLL_MS, type TalkState } from './talk';

/** How often the microphone's level is read, in milliseconds. */
const TICK_MS = 50;
/** Samples taken from the microphone at a time. */
const BLOCK = 1024;

export type TalkStatus = 'off' | 'listening' | 'hearing';

/**
 * Talk mode: listen until it is turned off (or a minute passes with nobody speaking), and hand each stretch of speech,
 * as words, to `onSaid` in the order it was spoken. The sound is taken as it comes, already at the 16 kHz listening
 * on this computer takes, and handed over as a WAV the moment a pause ends the stretch: nothing has to be decoded or
 * sent twice. `onHeard` is told when someone starts speaking (Mobius stops talking then). Nothing is kept.
 */
export function useTalk(onSaid: (text: string) => void, onHeard?: () => void): { status: TalkStatus; level: number; problem: string | null; toggle: () => void; stop: () => void } {
  const [status, setStatus] = useState<TalkStatus>('off');
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const said = useRef(onSaid);
  said.current = onSaid;
  const heard = useRef(onHeard);
  heard.current = onHeard;
  const session = useRef<{ stream: MediaStream; context: AudioContext; processor: ScriptProcessorNode; timer: number; blocks: Float32Array[]; talk: TalkState } | null>(null);
  // Words come back in the order the stretches were spoken, however long each takes to turn into text.
  const chain = useRef<Promise<void>>(Promise.resolve());

  const send = useCallback((blocks: Float32Array[], rate: number) => {
    const length = blocks.reduce((n, b) => n + b.length, 0);
    const samples = new Float32Array(length);
    let at = 0;
    for (const b of blocks) { samples.set(b, at); at += b.length; }
    const wav = encodeWav(samples, rate);
    chain.current = chain.current.then(async () => {
      const result = await window.mobius.agent.transcribe(wav, 'audio/wav').catch(() => null);
      if (result?.ok) { if (result.text.trim()) said.current(result.text.trim()); } else setProblem(result && !result.ok ? result.error : 'Mobius could not turn that into words.');
    });
  }, []);

  const stop = useCallback(() => {
    const now = session.current;
    session.current = null;
    if (!now) return;
    window.clearInterval(now.timer);
    now.processor.onaudioprocess = null;
    // A stretch still being spoken when Talk is turned off is sent; silence is not.
    if (now.talk.began !== null && now.blocks.length > 0) send(now.blocks, now.context.sampleRate);
    now.stream.getTracks().forEach((track) => track.stop());
    void now.context.close().catch(() => undefined);
    setLevel(0);
    setStatus('off');
  }, [send]);

  const start = useCallback(async () => {
    setProblem(null);
    // The voice models on this computer start loading now, while the person draws breath.
    void window.mobius.voice?.warm?.().catch(() => undefined);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      // At the rate listening takes, where the computer can; otherwise the host asks for it converted.
      let context: AudioContext;
      try { context = new AudioContext({ sampleRate: LISTENING_RATE }); } catch { context = new AudioContext(); }
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const processor = context.createScriptProcessor(BLOCK, 1, 1);
      source.connect(processor);
      processor.connect(context.destination);
      const preRoll = Math.ceil((PRE_ROLL_MS / 1000) * context.sampleRate / BLOCK);
      processor.onaudioprocess = (event) => {
        const now = session.current;
        if (!now) return;
        now.blocks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
        // While nobody speaks only the last moment is kept, so the start of a word isn't cut off.
        if (now.talk.began === null && now.blocks.length > preRoll) now.blocks.splice(0, now.blocks.length - preRoll);
      };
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
        const wasQuiet = now.talk.began === null;
        const step = talkStep(now.talk, loudness, at);
        now.talk = step.state;
        setStatus(step.state.began === null ? 'listening' : 'hearing');
        if (wasQuiet && step.state.began !== null) heard.current?.();
        if (step.action === 'end') { stop(); return; }
        if (step.action === 'cut' || step.action === 'drop') {
          const blocks = now.blocks;
          now.blocks = [];
          if (step.action === 'cut') send(blocks, now.context.sampleRate);
        }
      };
      session.current = { stream, context, processor, timer: window.setInterval(tick, TICK_MS), blocks: [], talk: startTalk(begun) };
      setStatus('listening');
    } catch {
      setStatus('off');
      setProblem('Mobius could not use the microphone. Check that one is connected and that Mobius is allowed to use it.');
    }
  }, [send, stop]);

  const toggle = useCallback(() => { if (session.current) stop(); else void start(); }, [start, stop]);

  useEffect(() => () => stop(), [stop]);

  return { status, level, problem, toggle, stop };
}
