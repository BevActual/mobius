import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { soundUrl } from '../mobius/useSpeech';
import { TAKES, voiceTakes, type Take } from './voice-takes';
import { playAloud } from '../common/media/sound-devices';

/** The takes of a new voice: press one to hear it, and Keep the one to have. */
export function VoiceTakes({ onKeep }: { onKeep: (take: Take, asked: string) => Promise<string> }) {
  const { asked, takes, making, stopping, problem } = useSyncExternalStore(voiceTakes.subscribe, voiceTakes.get);
  const [playing, setPlaying] = useState<string | null>(null);
  const [keeping, setKeeping] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const hear = (take: Take) => {
    audio.current?.pause();
    if (playing === take.voice) { setPlaying(null); return; }
    // The window's content rules let sound play from blob: but not data: addresses.
    const url = soundUrl(take.sample);
    const player = new Audio(url);
    audio.current = player;
    const done = () => { if (url.startsWith('blob:')) URL.revokeObjectURL(url); if (audio.current === player) setPlaying(null); };
    player.onended = done;
    player.onpause = done;
    setPlaying(take.voice);
    playAloud(player).catch(done);
  };
  const keep = async (take: Take) => {
    setKeeping(true);
    voiceTakes.kept(take.voice, await onKeep(take, asked));
    setKeeping(false);
  };
  if (!making && takes.length === 0 && !problem) return null;
  return (
    <div className="voice-takes" role="group" aria-label={`Takes of ${asked}`}>
      {takes.length > 0 && (
        <div className="voice-cards-grid">
          {takes.map((t, i) => (
            <div key={t.voice} className="voice-card voice-take" data-playing={playing === t.voice || undefined}>
              <button type="button" className="voice-take-hear" aria-label={`${playing === t.voice ? 'Stop' : 'Hear'} take ${i + 1}`} onClick={() => hear(t)}>
                <span className="voice-card-name">Take {i + 1}</span>
                <span className="voice-card-note">{t.kept ? `Kept as ${t.kept}` : playing === t.voice ? 'Playing' : 'Hear it'}</span>
              </button>
              {!t.kept && <button type="button" className="btn" aria-label={`Keep take ${i + 1}`} disabled={keeping} onClick={() => void keep(t)}>Keep</button>}
            </div>
          ))}
        </div>
      )}
      {making > 0 && (
        <p className="srow-text voice-takes-making" role="status">
          {stopping ? 'Finishing the one on its way…' : `Making take ${making} of ${TAKES}. Each takes about a minute, and Mobius can’t speak meanwhile.`}
          {!stopping && <button type="button" className="link-btn" onClick={() => voiceTakes.stop()}>Stop after this one</button>}
        </p>
      )}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </div>
  );
}
