import { useState } from 'react';
import type { SpeakTune } from '@mobius/shared';

/** The voice in use, changed by saying so. The change is heard at once and can be undone, or kept as a voice of its own;
 * the voice it started from stays as it was. */
export function ChangeVoice({ tune, speed, onChange, onHear, onKeep }: { tune: SpeakTune; speed: number; onChange: (tune: SpeakTune, speed: number) => void; onHear: () => void; onKeep: (words: string) => Promise<string> }) {
  const [asked, setAsked] = useState('');
  const [before, setBefore] = useState<{ tune: SpeakTune; speed: number } | null>(null);
  const [said, setSaid] = useState<{ text: string; problem?: boolean } | null>(null);
  const change = async () => {
    const r = await window.mobius.voice?.change?.(asked.trim(), tune, speed).catch(() => null);
    if (!r?.ok) { setSaid({ text: r?.error ?? 'Mobius could not change the voice.', problem: true }); return; }
    setBefore(before ?? { tune, speed });
    setSaid({ text: r.summary });
    setAsked('');
    onChange(r.speakTune, r.speakSpeed);
    onHear();
  };
  const undo = () => { if (before) onChange(before.tune, before.speed); setBefore(null); setSaid(null); };
  const keep = async () => {
    const name = await onKeep((said?.text ?? 'changed').replace(/\..*$/, '').toLowerCase());
    setBefore(null);
    setSaid({ text: `Kept as ${name}.` });
  };
  return (
    <div className="voice-change" role="group" aria-label="Change this voice">
      <form className="voice-box-ask" onSubmit={(e) => { e.preventDefault(); if (asked.trim()) void change(); }}>
        <input type="text" aria-label="Say what to change" value={asked} placeholder="Change it: warmer and a bit slower" maxLength={400} onChange={(e) => setAsked(e.target.value)} />
        <button type="submit" className="btn" disabled={!asked.trim()}>Change</button>
      </form>
      {(said || before) && (
        <p className={said?.problem ? 'field-error voice-change-said' : 'srow-text voice-change-said'} role={said?.problem ? 'alert' : 'status'}>
          {said?.text}
          {before && <><button type="button" className="link-btn" onClick={undo}>Undo</button><button type="button" className="link-btn" onClick={() => void keep()}>Keep as a new voice</button></>}
        </p>
      )}
    </div>
  );
}
