import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MOBIUS_VOICE, NANO_BASE_VOICES, type MyVoice } from '@mobius/shared';
import { playAloud } from '../common/media/sound-devices';

/** Each voice saying hello, kept with the app so a press is heard at once, before anything is downloaded. */
const SAMPLES = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../assets/voices/*.mp3', { eager: true, query: '?url', import: 'default' })).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -4), url]),
);

/** A voice to pick: one of Mobius's, or one the person made. */
export type VoiceCard = { key: string; name: string; note: string; voice: string; who: 'yours' | 'women' | 'men'; mine?: MyVoice };

/** "Rose (woman, grandmother, warm)" as a name and what it is like. */
const BASE_CARDS: readonly VoiceCard[] = [
  { key: MOBIUS_VOICE, name: 'Mobius', note: 'Warm, clear', voice: MOBIUS_VOICE, who: 'women' },
  ...NANO_BASE_VOICES.map((v): VoiceCard => {
    const [, name = v.label, kind = '', like = ''] = /^(.+?) \((woman|man), (.+)\)$/.exec(v.label) ?? [];
    return { key: `nano:${v.id}`, name, note: like.charAt(0).toUpperCase() + like.slice(1), voice: `nano:${v.id}`, who: kind === 'man' ? 'men' : 'women' };
  }),
];
/** The ones shown first: far apart from each other, and all easy to listen to. */
const FIRST: readonly string[] = [MOBIUS_VOICE, 'nano:claire', 'nano:ben', 'nano:miles', 'nano:serena', 'nano:walter'];

/** The cards to show: the person's own voices, then the first six (and the one in use), or every voice. */
export function voiceCards(mine: readonly MyVoice[], picked: string | null, all: boolean): VoiceCard[] {
  const yours = mine.map((m): VoiceCard => ({ key: `yours:${m.name}`, name: m.name, note: 'Yours', voice: m.voice, who: 'yours', mine: m }));
  const base = all ? BASE_CARDS : FIRST.flatMap((key) => BASE_CARDS.filter((c) => c.key === key));
  const inUse = BASE_CARDS.filter((c) => c.key === picked && !base.includes(c));
  return [...yours, ...base, ...inUse];
}

/**
 * Voices as cards. Pressing one uses it and plays it: Mobius's own from a sample kept with the app, the person's own by
 * asking for a line in it.
 */
export function VoiceCards({ mine, picked, waiting, onPick, onHear }: { mine: readonly MyVoice[]; picked: string | null; waiting: boolean; onPick: (card: VoiceCard) => Promise<unknown>; onHear: (card: VoiceCard) => void }) {
  const [all, setAll] = useState(false);
  // Shown as picked at once, while it is being saved.
  const [pressed, setPressed] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const hear = (card: VoiceCard) => {
    audio.current?.pause();
    setPlaying(null);
    const sample = card.mine ? undefined : SAMPLES[card.voice.replace(/^nano:/, '')];
    if (!sample) { onHear(card); return; }
    const player = new Audio(sample);
    audio.current = player;
    const done = () => setPlaying((now) => (audio.current === player ? null : now));
    player.onended = done;
    setPlaying(card.key);
    playAloud(player).catch(done);
  };
  const cards = voiceCards(mine, picked, all);
  const groups = all ? [['yours', 'Yours'], ['women', 'Women'], ['men', 'Men']] as const : [['', '']] as const;
  return (
    <div className="voice-cards" role="radiogroup" aria-label="Voice">
      {groups.map(([who, name]) => {
        const shown = who ? cards.filter((c) => c.who === who) : cards;
        return shown.length > 0 && (
          <div key={who} className="voice-cards-group">
            {name && <p className="voice-box-head">{name}</p>}
            <div className="voice-cards-grid">
              {shown.map((c) => (
                <label key={c.key} className="voice-card" data-playing={playing === c.key || undefined}>
                  <input type="radio" name="voice-card" aria-label={c.name} checked={(pressed ?? picked) === c.key} onChange={() => { setPressed(c.key); void onPick(c).finally(() => setPressed(null)); }} onClick={() => hear(c)} />
                  <span className="voice-card-name">{c.name}</span>
                  <span className="voice-card-note">{picked === c.key && waiting ? 'Set up below to use' : c.note}</span>
                </label>
              ))}
            </div>
          </div>
        );
      })}
      <button type="button" className="link-btn voice-cards-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Fewer voices' : 'All voices'}</button>
    </div>
  );
}

/** Settings most people never need, closed until asked for, until search lands on one of them, or while one of them is
 * in use and can need attention (a speech server that stopped). */
export function Fold({ title, open, children }: { title: string; open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  useEffect(() => { if (open) setShown(true); }, [open]);
  return (
    <div className="settings-fold" role="group" aria-label={title}>
      <button type="button" className="settings-fold-title" aria-expanded={shown} onClick={() => setShown(!shown)}>{title}</button>
      {shown && children}
    </div>
  );
}
