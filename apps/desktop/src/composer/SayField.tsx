import { useCallback, useRef, type ComponentProps } from 'react';
import { FootField } from '../ui';
import { useDictation } from './useDictation';

const MIC = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.5" y="3" width="5" height="8.5" rx="2.5" /><path d="M4.8 9.5a5.2 5.2 0 0 0 10.4 0M10 14.7V17" /></svg>;

/** The one field at the foot of an app's page (FootField), with the microphone at its end: what is said is put after what is typed. */
export function SayField(props: Omit<ComponentProps<typeof FootField>, 'end'>) {
  const now = useRef(props);
  now.current = props;
  const heard = useCallback((said: string) => {
    const { value, onChange, inputRef } = now.current;
    onChange((value.trim() ? `${value.trimEnd()} ${said.trim()}` : said).trim());
    if (inputRef && typeof inputRef === 'object') inputRef.current?.focus();
  }, []);
  const { state, problem, toggle, clearProblem } = useDictation(heard);
  const listening = state === 'recording';
  return (
    <FootField {...props} example={listening ? 'Listening…' : state === 'transcribing' ? 'Writing down what you said…' : props.example}
      onChange={(v) => { clearProblem(); props.onChange(v); }}
      above={problem ? <><p className="ui-foot-problem" role="alert">{problem}</p>{props.above}</> : props.above}
      end={<button type="button" className="ui-foot-mic" aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Say it'} title={listening ? 'Stop listening' : 'Say it instead of typing'} disabled={state === 'transcribing'} onClick={toggle}>{MIC}</button>} />
  );
}
