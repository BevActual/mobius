import type { SpeakReplies } from '@mobius/shared';
import { ChoiceMenu, type Choice } from '../ui/Popover';
import { SpeakerIcon } from '../ui/SpeakerIcon';

/** When Mobius speaks, in the words the message box and Settings share. */
export const SPEAK_CHOICES: readonly Choice<SpeakReplies>[] = [
  { value: 'auto', label: 'Automatic', meaning: 'Speaks when you do, quiet when you type' },
  { value: 'always', label: 'Always speak', meaning: 'Reads every reply aloud' },
  { value: 'never', label: 'Stay quiet', meaning: 'Answers in writing only' },
];

/** The speaker in the message box: when Mobius speaks out loud, without going to Settings. */
export function SpeakerMenu({ value, onChange, onOpenVoice }: { value: SpeakReplies; onChange: (value: SpeakReplies) => void; onOpenVoice?: () => void }) {
  const now = SPEAK_CHOICES.find((c) => c.value === value) ?? SPEAK_CHOICES[0]!;
  return (
    <ChoiceMenu
      label="Speak out loud"
      title="Speak out loud"
      value={now.value}
      onChange={onChange}
      choices={SPEAK_CHOICES}
      align="end"
      {...(onOpenVoice ? { footer: [{ label: 'Choose a voice…', run: onOpenVoice }] } : {})}
      trigger={<button type="button" className="round ghost composer-speaker" data-choice={now.value} aria-label={`Speak out loud: ${now.label}`} title={`Speak out loud: ${now.label}. ${now.meaning}`}><SpeakerIcon state={now.value} /></button>}
    />
  );
}
