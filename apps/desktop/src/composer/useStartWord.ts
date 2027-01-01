import { useEffect, useRef } from 'react';
import { encodeWav, LISTENING_RATE } from '../bridge/wav';
import { PAUSE_MS, PRE_ROLL_MS, SPEAKING_LEVEL } from './talk';
import { afterStartWord, LONGEST_START_MS, SHORTEST_START_MS } from './start-word';
import { heardFrom } from '../common/media/sound-devices';

const TICK_MS = 50;
const BLOCK = 1024;
/** Only one start word listens at a time, however many message boxes the window shows. */
let claimed: symbol | null = null;

/**
 * Listens for the start word while `on` (the option is chosen, listening is on this computer and Live is off), and
 * calls `onStart` with what was said after it. Only short stretches are written down; a long one is dropped unheard.
 * Nothing is kept: each stretch is let go once it has been looked at.
 */
export function useStartWord(on: boolean, onStart: (after: string) => void): void {
  const started = useRef(onStart);
  started.current = onStart;
  useEffect(() => {
    if (!on || claimed) return;
    const me = Symbol('start word');
    claimed = me;
    let stopped = false;
    let teardown: (() => void) | null = null;
    void (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: heardFrom({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }) });
      } catch { return; }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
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
      let blocks: Float32Array[] = [];
      let began: number | null = null;
      let lastLoud = 0;
      let busy = false;
      processor.onaudioprocess = (event) => {
        blocks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
        if (began === null && blocks.length > preRoll) blocks.splice(0, blocks.length - preRoll);
      };
      const data = new Uint8Array(analyser.fftSize);
      const timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        const loud = Math.min(1, Math.sqrt(sum / data.length) * 3) > SPEAKING_LEVEL;
        const at = Date.now();
        if (loud) { lastLoud = at; if (began === null) began = at; }
        if (began === null) return;
        const length = lastLoud - began;
        // Too long to be the word and a short ask: someone talking, not to Mobius. Dropped unheard until they stop.
        if (at - began > LONGEST_START_MS) { if (at - lastLoud >= PAUSE_MS) { began = null; blocks = []; } return; }
        if (at - lastLoud < PAUSE_MS) return;
        const stretch = blocks;
        began = null;
        blocks = [];
        if (length < SHORTEST_START_MS || busy) return;
        busy = true;
        const total = stretch.reduce((n, b) => n + b.length, 0);
        const samples = new Float32Array(total);
        let p = 0;
        for (const b of stretch) { samples.set(b, p); p += b.length; }
        void window.mobius.agent.transcribe(encodeWav(samples, context.sampleRate), 'audio/wav').then((result) => {
          busy = false;
          if (stopped || !result.ok) return;
          const after = afterStartWord(result.text);
          if (after !== null) started.current(after);
        }, () => { busy = false; });
      }, TICK_MS);
      teardown = () => {
        window.clearInterval(timer);
        processor.onaudioprocess = null;
        stream.getTracks().forEach((t) => t.stop());
        void context.close().catch(() => undefined);
      };
    })();
    return () => {
      stopped = true;
      teardown?.();
      if (claimed === me) claimed = null;
    };
  }, [on]);
}
