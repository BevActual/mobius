import type { FormEvent, ReactNode } from 'react';
import { Menu } from './Menu';
import type { BarTool } from './OneBar';

/**
 * What floats at the foot of an app's work (docs/design/apps-and-the-desk.md, The parts): the tools that make a thing on a
 * canvas, or the one field an app takes words in. The app's view is the box they stand in, and its last rows end above
 * them (`--foot-room`).
 */

/**
 * The tools for making something, at the foot of a canvas: Whiteboard's note and arrow, Design's frame, Circuits'
 * resistor. `words` puts each one's name under it, for things few people know by their picture. They are the tools of
 * the bar in another place, so an app that has these leaves them out of its bar's `groups` and keeps them in `tools`,
 * where Ctrl+K finds them.
 */
export function FootTools({ label, tools, words, children }: {
  label: string;
  tools: readonly BarTool[];
  words?: boolean;
  /** After the tools: how the one in hand works (its color, its size), when that is one or two things. */
  children?: ReactNode;
}) {
  return (
    <div className="ui-foot-tools glass-over" role="toolbar" aria-label={label} data-words={words || undefined}>
      {tools.map((t) => {
        const button = (
          <button key={t.label} type="button" aria-label={t.name ?? t.label} title={t.title ?? t.name ?? t.label} disabled={t.disabled}
            {...(t.pressed === undefined ? {} : { 'aria-pressed': t.pressed })} onClick={t.menu ? undefined : t.run}>
            {t.icon}{words && <span aria-hidden="true">{t.label}</span>}
          </button>
        );
        return t.menu ? <Menu key={t.label} label={t.name ?? t.label} entries={t.menu} trigger={button} /> : button;
      })}
      {children && <span className="ui-foot-own">{children}</span>}
    </div>
  );
}

const FIND = <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5" /><path d="m12.800 12.800 3.700 3.700" /></svg>;
const PLUS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.500v11M4.500 10h11" /></svg>;

/**
 * The one field an app takes words in, at the foot of its page: what to do in Tasks, what to find in Files. Its
 * placeholder is an example of what can be said, not its name. `above` shows what the words were understood as, or
 * what they found, over the field.
 */
export function FootField({ label, example, icon = 'add', value, onChange, onEnter, onEscape, above, end, inputRef }: {
  label: string;
  /** "Call the bank tomorrow at 9". */
  example: string;
  icon?: 'add' | 'find';
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  onEscape?: () => void;
  above?: ReactNode;
  /** At its end: the microphone. */
  end?: ReactNode;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const enter = (e: FormEvent) => { e.preventDefault(); onEnter?.(); };
  return (
    <form className="ui-foot-field glass-over" role={icon === 'find' ? 'search' : undefined} aria-label={label} onSubmit={enter}>
      {above && <div className="ui-foot-above">{above}</div>}
      <div className="ui-foot-line">
        {icon === 'find' ? FIND : PLUS}
        <input ref={inputRef} type="text" aria-label={label} placeholder={example} value={value} onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key !== 'Escape' || (!value && !onEscape)) return; e.preventDefault(); e.stopPropagation(); if (value) onChange(''); else onEscape?.(); }} />
        {end}
      </div>
    </form>
  );
}
