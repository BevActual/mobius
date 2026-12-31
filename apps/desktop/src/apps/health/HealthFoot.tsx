import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useDictation } from '../../composer/useDictation';
import { FootField } from '../../ui';
import { HealthIcon } from './health-parts';

/** The one field at the foot of each page of Health, with its microphone. `camera` stands before it on Today. */
export function HealthFoot({ label, example, icon, focus = 0, value, onChange, onEnter, above, onPhoto }: { label: string; example: string; icon?: 'add' | 'find'; /** Counts up when the field is asked for. */ focus?: number; value: string; onChange: (v: string) => void; onEnter: () => void; above?: ReactNode; onPhoto?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const now = useRef(value);
  now.current = value;
  useEffect(() => { if (focus) input.current?.focus(); }, [focus]);
  const heard = useCallback((words: string) => { onChange(now.current.trim() ? `${now.current.trim()} ${words.trim()}` : words.trim()); input.current?.focus(); }, [onChange]);
  const { state, toggle, problem, clearProblem } = useDictation(heard);
  const on = state === 'recording';
  return (
    <FootField label={label} example={on ? 'Listening…' : state === 'transcribing' ? 'Writing down what you said…' : example} {...(icon ? { icon } : {})} inputRef={input} value={value}
      onChange={(v) => { clearProblem(); onChange(v); }} onEnter={onEnter} onEscape={() => input.current?.blur()} above={above ?? (problem ? <p className="health-foot-problem" role="alert">{problem}</p> : undefined)}
      end={<>
        {onPhoto && <button type="button" className="health-foot-tool" aria-label="Photo of a meal" title="Photo of a meal: Mobius says what is on it, and you put it right" onClick={onPhoto}><HealthIcon name="camera" /></button>}
        <button type="button" className="health-foot-tool" aria-pressed={on} aria-label={on ? 'Stop listening' : 'Say it'} title={on ? 'Stop listening' : 'Say it instead of typing'} disabled={state === 'transcribing'} onClick={toggle}><HealthIcon name="mic" /></button>
      </>} />
  );
}
/** A question for Mobius about what a card shows. */
export function AskLine({ example, onAsk }: { example: string; onAsk: (words: string) => void }) {
  const [text, setText] = useState('');
  return (
    <form className="health-ask" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onAsk(text.trim()); setText(''); } }}>
      <input aria-label="Ask Mobius" placeholder={example} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="submit" aria-label="Send" disabled={!text.trim()}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 15.500v-11M5.500 9 10 4.500 14.500 9" /></svg></button>
    </form>
  );
}
