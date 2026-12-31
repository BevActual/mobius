import { OPEN_SPEAKING_SETTINGS } from '../../ui/Listen';
import { useSpeech } from '../../mobius/useSpeech';
import { BRIEF_TITLE } from './brief';

/** Play on the morning brief: it reads it aloud with whoever is chosen to speak; pressed again, or Esc, it stops. */
export function BriefPlay({ id, text }: { id: string; text: string }) {
  const { speech, speak, stop, dismiss } = useSpeech('page');
  const mine = speech.state !== 'idle' && speech.id === id;
  const loading = mine && speech.state === 'loading';
  const playing = mine && (speech.state === 'speaking' || loading);
  return (
    <>
      <button type="button" className="desk-act" data-primary aria-label={playing ? `Stop reading ${BRIEF_TITLE}` : `Play ${BRIEF_TITLE}`} aria-pressed={playing} aria-busy={loading || undefined} title={playing ? 'Stop (Esc)' : 'Read it aloud'} onClick={() => (playing ? stop() : void speak(id, text))}>
        {loading ? 'Getting the voice…' : playing ? 'Stop' : 'Play'}
      </button>
      {mine && speech.state === 'failed' && (
        <span className="listen-problem desk-brief-problem" role="alert">
          {speech.error}
          {speech.setup && <> <button type="button" className="link-btn" onClick={() => { dismiss(); window.dispatchEvent(new CustomEvent(OPEN_SPEAKING_SETTINGS)); }}>Set up speaking</button></>}
          <button type="button" className="link-btn" aria-label="Dismiss" onClick={dismiss}>×</button>
        </span>
      )}
    </>
  );
}
