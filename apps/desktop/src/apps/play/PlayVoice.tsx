/** Whose voice somebody has, as sentences whose words are pressed to change them, and hearing it. */
import { useEffect, useRef, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { bytesOf } from '../../common/media/bytes-of';
import { Button, OPEN_SPEAKING_SETTINGS } from '../../ui';
import { type Game, type Patch, type Texts } from './play-format';
import { Amount, Pick } from './PlayPanels';
import { LIKE, VOICES, aloud, linesOf, setVoice, type Voice } from './play-voices';

const SILENT = '', ITSELF = '';
const NAMES: [string, string][] = [[SILENT, 'no voice, only words'], ...VOICES.map((v): [string, string] => [v.id, `${v.name}, ${v.about}`])];

/** The lines of a game that still have no sound are made one after another, a moment after the last change; what nobody says any more goes as the game opens. */
export function useVoices(path: string, game: Game | null, texts: Texts | null, files: { data: Readonly<Record<string, string>>; keep: (file: string, base64: string | null) => Promise<string | null> }) {
  const [ready, setReady] = useState<boolean | null>(null), [left, setLeft] = useState(0), now = useRef({ path, game, texts, files }), tried = useRef(new Set<string>()), making = useRef(false), tidied = useRef('');
  now.current = { path, game, texts, files };
  const any = !!game && [...game.kinds.values()].some((k) => k.voice);
  useEffect(() => {
    if (!any) return undefined;
    const ask = () => void window.mobius.play?.voiceReady?.().then((got) => setReady(!isNotesFailure(got) && got.ready)).catch(() => setReady(false));
    ask();
    // It may have been set up in Settings meanwhile.
    window.addEventListener('focus', ask);
    const off = window.mobius.voice?.onDevice?.(ask);
    return () => { window.removeEventListener('focus', ask); off?.(); };
  }, [any]);
  useEffect(() => {
    if (!game || !texts) return undefined;
    const wait = window.setTimeout(() => void (async () => {
      if (tidied.current !== path) {
        tidied.current = path;
        const said = new Set(aloud(game, texts).map((l) => l.file));
        for (const file of Object.keys(files.data)) if (file.startsWith('voices/') && !said.has(file) && now.current.path === path) await now.current.files.keep(file, null);
      }
      if (!ready || making.current) return;
      making.current = true;
      try {
        for (;;) {
          const { path: at, game: g, texts: t, files: f } = now.current, todo = g && t ? aloud(g, t).filter((l) => !f.data[l.file] && !tried.current.has(`${at} ${l.file}`)) : [], next = todo[0];
          setLeft(todo.length);
          if (!next) break;
          tried.current.add(`${at} ${next.file}`);
          const got = await window.mobius.play?.voice?.(next.words, next.voice).catch(() => null);
          if (got && !isNotesFailure(got) && now.current.path === at) await now.current.files.keep(got.file, got.base64);
        }
      } finally { making.current = false; setLeft(0); }
    })(), 1200);
    return () => window.clearTimeout(wait);
  }, [path, game, texts, files.data, ready]);
  return { ready, left };
}

export function VoicePanel({ game: g, texts, kind, data, ready, left, onChange }: { game: Game; texts: Texts; kind: string; data: Readonly<Record<string, string>>; /** Whether Mobius's voice is here; null until it is known. */ ready: boolean | null; /** How many lines are still being made. */ left: number; onChange: (patch: Patch) => void }) {
  const you = kind === g.file.play, voice = g.kinds.get(kind)?.voice, [heard, setHeard] = useState<'waits' | 'goes' | null>(null), sound = useRef<HTMLAudioElement | null>(null), [wrong, setWrong] = useState<string | null>(null);
  useEffect(() => () => sound.current?.pause(), []);
  const lines = linesOf(g, texts).filter((l) => l.kind === kind);
  if (!voice && !lines.length) return null;
  const set = (to: Partial<Voice>) => onChange(setVoice(texts, kind, { ...voice!, ...to }));
  const hear = async () => {
    if (!voice) return;
    if (heard) { sound.current?.pause(); setHeard(null); return; }
    setHeard('waits'); setWrong(null);
    const words = lines[0]?.words ?? 'Hello. It is good to see you.', file = aloud(g, texts).find((l) => l.words === words && l.voice === voice)?.file;
    const got = file && data[file] ? data[file] : await window.mobius.play?.voice?.(words, voice).then((v) => { if (isNotesFailure(v)) { setWrong(v.message); return null; } return v.base64; }).catch(() => null);
    if (!got) { setHeard(null); return; }
    const all = new Audio(URL.createObjectURL(new Blob([bytesOf(got)], { type: 'audio/ogg' }))), done = () => { URL.revokeObjectURL(all.src); setHeard(null); };
    sound.current = all; all.onended = done; all.onerror = done;
    setHeard('goes');
    await all.play().catch(done);
  };
  return (
    <div className="play-group play-voice" role="group" aria-label="Voice">
      <div className="play-says">
        <p>{you ? 'You speak' : 'It speaks'} with <Pick label="Voice" value={voice?.of ?? SILENT} choices={NAMES} shown={voice ? `${VOICES.find((v) => v.id === voice.of)?.name ?? voice.of}’s voice` : 'no voice'} onPick={(of) => onChange(setVoice(texts, kind, of === SILENT ? null : { ...voice, of }))} />{voice && <>, <Pick label="Like" value={voice.like ?? ITSELF} choices={[[ITSELF, 'as it is'] as const, ...LIKE.map((l) => [l.id, `like ${l.name}`] as const)]} onPick={(like) => set({ like: like || undefined })} /></>}.</p>
      </div>
      {voice && <>
        <Amount label="Higher" value={voice.high ?? 0} min={-6} max={6} step={0.5} format={(v) => (v === 0 ? 'as it is' : `${v > 0 ? '+' : '−'}${Math.abs(v)}`)} onSet={(high) => set({ high })} />
        <Amount label="Quick" value={voice.pace ?? 1} min={0.5} max={2} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onSet={(pace) => set({ pace: Math.round(pace * 100) / 100 })} />
        {ready === false ? <><p className="muted">Lines are read until Mobius’s voice is set up on this computer.</p><div className="play-buttons"><Button onClick={() => window.dispatchEvent(new CustomEvent(OPEN_SPEAKING_SETTINGS))}>Set up the voice</Button></div></>
          : <div className="play-buttons"><Button onClick={() => void hear()} disabled={heard === 'waits' || ready === null}>{heard === 'waits' ? 'Making it…' : heard ? 'Stop' : 'Hear it'}</Button>{left > 0 && heard !== 'waits' && <span className="muted" role="status">{left === 1 ? 'Making one line' : `Making ${left} lines`}</span>}</div>}
        {wrong && <p className="muted" role="alert">{wrong}</p>}
      </>}
    </div>
  );
}
