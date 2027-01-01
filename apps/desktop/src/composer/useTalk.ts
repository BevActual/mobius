import { useCallback, useEffect, useRef, useState } from 'react';
import { encodeWav, LISTENING_RATE } from '../bridge/wav';
import { pauseFor, startTalk, talkStep, PEEK_MS, PRE_ROLL_MS, type TalkState } from './talk';
import { heardFrom } from '../common/media/sound-devices';

/** How often the microphone's level is read, in milliseconds. */
const TICK_MS = 50;
/** Samples taken from the microphone at a time. */
const BLOCK = 1024;

/** `muted`: Live stays on, but the microphone hears nothing until it is unmuted (the Live bar's Mute). */
export type TalkStatus = 'off' | 'listening' | 'hearing' | 'muted';

/**
 * Talk mode: listen until it is turned off (or a minute passes with nobody speaking and Mobius not working), and hand each stretch of speech,
 * as words, to `onSaid` in the order it was spoken. The sound is taken as it comes, already at the 16 kHz listening
 * on this computer takes, and handed over as a WAV the moment a pause ends the stretch: nothing has to be decoded or
 * sent twice. `onHeard` is told when someone starts speaking (Mobius stops talking then). Nothing is kept.
 */
export function useTalk(onSaid: (text: string) => void, onHeard?: () => void, working = false): { status: TalkStatus; level: number; problem: string | null; toggle: () => void; stop: () => void; setMuted: (muted: boolean) => void } {
  const [status, setStatus] = useState<TalkStatus>('off');
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const said = useRef(onSaid);
  said.current = onSaid;
  const heard = useRef(onHeard);
  heard.current = onHeard;
  // While Mobius works, Talk stays on however long nobody speaks (talkStep).
  const busy = useRef(working);
  busy.current = working;
  /**
   * `peek`: what the stretch so far was turned into during its pause, by the moment the speech before it ended, so it
   * is used only while nothing more was said; `peeking`: that moment, from when its words are asked for, so a pause
   * is written down once.
   */
  const session = useRef<{ stream: MediaStream; context: AudioContext; processor: ScriptProcessorNode; timer: number; blocks: Float32Array[]; talk: TalkState; peek: { lastLoud: number; text: string } | null; peeking: number | null; muted?: boolean } | null>(null);
  // Words come back in the order the stretches were spoken, however long each takes to turn into text.
  const chain = useRef<Promise<void>>(Promise.resolve());

  const wavOf = (blocks: Float32Array[], rate: number): ArrayBuffer => {
    const length = blocks.reduce((n, b) => n + b.length, 0);
    const samples = new Float32Array(length);
    let at = 0;
    for (const b of blocks) { samples.set(b, at); at += b.length; }
    return encodeWav(samples, rate);
  };

  /** Words already written down for the stretch (a peek nothing was said after) are sent as they are. */
  const sendText = useCallback((text: string) => {
    chain.current = chain.current.then(() => { if (text.trim()) said.current(text.trim()); });
  }, []);

  const send = useCallback((blocks: Float32Array[], rate: number) => {
    const wav = wavOf(blocks, rate);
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
      const stream = await navigator.mediaDevices.getUserMedia({ audio: heardFrom({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }) });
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
        if (!now || now.muted) return;
        now.blocks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
        // While nobody speaks only the last moment is kept, so the start of a word isn't cut off.
        if (now.talk.began === null && now.blocks.length > preRoll) now.blocks.splice(0, now.blocks.length - preRoll);
      };
      const data = new Uint8Array(analyser.fftSize);
      const begun = Date.now();
      let ticks = 0;
      const tick = () => {
        const now = session.current;
        // Muted, nothing is heard, and the quiet that would end Talk is not counted.
        if (!now || now.muted) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        const loudness = Math.min(1, Math.sqrt(sum / data.length) * 3);
        // For what shows it, every other time is often enough (the meters ease between), in steps none shows less than:
        // the small sounds of a quiet room redraw nothing.
        ticks += 1;
        if (ticks % 2 === 0) setLevel(Math.round(loudness * 20) / 20);
        const at = Date.now();
        const wasQuiet = now.talk.began === null;
        const step = talkStep(now.talk, loudness, at, busy.current);
        now.talk = step.state;
        setStatus(step.state.began === null ? 'listening' : 'hearing');
        if (wasQuiet && step.state.began !== null) heard.current?.();
        if (step.action === 'end') { stop(); return; }
        if (step.action === 'cut' || step.action === 'drop') {
          const blocks = now.blocks;
          const peek = now.peek;
          now.blocks = [];
          now.peek = null;
          now.peeking = null;
          if (step.action === 'cut') {
            if (peek && peek.lastLoud === step.state.lastLoud) sendText(peek.text);
            else send(blocks, now.context.sampleRate);
          }
          return;
        }
        // A pause has begun: write down what was said so far now, while it goes on. The words decide how long the
        // pause has to be, and are sent as they are if nothing more is said.
        const pausedFor = at - step.state.lastLoud;
        if (step.state.began !== null && pausedFor >= PEEK_MS && now.peeking !== step.state.lastLoud) {
          const moment = step.state.lastLoud;
          now.peeking = moment;
          const wav = wavOf(now.blocks, now.context.sampleRate);
          void window.mobius.agent.transcribe(wav, 'audio/wav').then((result) => {
            const live = session.current;
            if (!live || live.peeking !== moment) return;
            // `peeking` stays: one peek for each pause, also when its words could not be had.
            if (!result.ok || live.talk.lastLoud !== moment || live.talk.began === null) return;
            live.peek = { lastLoud: moment, text: result.text };
            live.talk = { ...live.talk, wait: pauseFor(result.text) };
          }, () => undefined);
        }
      };
      session.current = { stream, context, processor, timer: window.setInterval(tick, TICK_MS), blocks: [], talk: startTalk(begun), peek: null, peeking: null };
      setStatus('listening');
    } catch {
      setStatus('off');
      setProblem('Mobius could not use the microphone. Check that one is connected and that Mobius is allowed to use it.');
    }
  }, [send, sendText, stop]);

  const toggle = useCallback(() => { if (session.current) stop(); else void start(); }, [start, stop]);

  /** Muted, the microphone's sound is switched off at its source and what was half said is dropped; unmuted, listening starts afresh. */
  const setMuted = useCallback((muted: boolean) => {
    const now = session.current;
    if (!now || !!now.muted === muted) return;
    now.muted = muted;
    now.stream.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    now.blocks = [];
    now.peek = null;
    now.peeking = null;
    now.talk = startTalk(Date.now());
    setLevel(0);
    setStatus(muted ? 'muted' : 'listening');
  }, []);

  useEffect(() => () => stop(), [stop]);

  return { status, level, problem, toggle, stop, setMuted };
}
