import type { SpeakReplies } from '@mobius/shared';

/** The speaker, by when Mobius speaks: waves for always, one wave for automatic, a cross for never. */
export function SpeakerIcon({ state }: { state: SpeakReplies }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2.5 6v4h2.4L8.5 13V3L4.9 6z" />
      {state === 'never' ? <path d="M11 6.2l3.5 3.6M14.5 6.2L11 9.8" /> : <path d="M10.8 6a3 3 0 0 1 0 4" />}
      {state === 'always' && <path d="M12.7 4.2a5.6 5.6 0 0 1 0 7.6" />}
    </svg>
  );
}
