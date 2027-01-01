import { useId, useRef, useState } from 'react';
import type { DbChoice } from '@mobius/shared';
import { Button, Dialog } from '../../ui';
import { CHOICE_COLOURS, MAX_CHOICES, nextChoiceColour } from './db-view';
import type { Along, Step } from './DbParts';

const COLOUR_NAMES: Record<DbChoice['colour'], string> = { blue: 'Blue', green: 'Green', amber: 'Orange', violet: 'Purple', red: 'Red', teal: 'Teal', pink: 'Pink', yellow: 'Yellow', coral: 'Coral', stone: 'Gray' };
/** A choice's colour as CSS. */
export const choiceColour = (c: DbChoice['colour']) => (c === 'red' ? 'var(--red)' : `var(--c-${c})`);

/** A choice as a pill in its colour, as Airtable and Notion show a single select. */
export function ChoiceChip({ choice }: { choice: DbChoice }) {
  return <span className="db-choice" style={{ '--choice': choiceColour(choice.colour) } as React.CSSProperties}>{choice.name}</span>;
}

/**
 * A pick-list cell being changed: its choices listed under it, narrowed as you type. Up and Down move through them,
 * Enter picks one (or adds what was typed as a new choice), Escape puts the cell back, and an empty pick empties it.
 */
export function ChoiceInput({ start, typed: first, steps, choices, onDone }: Along & { start: string; choices: readonly DbChoice[]; onDone: (text: string | null, byKey: boolean, added?: DbChoice, step?: Step) => void }) {
  const [typed, setTyped] = useState(first ?? '');
  const shown = choices.filter((c) => c.name.toLowerCase().includes(typed.trim().toLowerCase()));
  const exact = choices.some((c) => c.name.toLowerCase() === typed.trim().toLowerCase());
  const adds = typed.trim() !== '' && !exact && choices.length < MAX_CHOICES;
  const options: ({ kind: 'pick'; choice: DbChoice } | { kind: 'add' } | { kind: 'clear' })[] = [...shown.map((choice) => ({ kind: 'pick' as const, choice })), ...(adds ? [{ kind: 'add' as const }] : []), ...(start && !typed ? [{ kind: 'clear' as const }] : [])];
  const [at, setAt] = useState(() => Math.max(0, shown.findIndex((c) => c.name === start)));
  const done = useRef(false);
  const list = useId();
  const finish = (text: string | null, byKey = false, added?: DbChoice, step?: Step) => { if (!done.current) { done.current = true; onDone(text, byKey, added, step); } };
  const take = (o: (typeof options)[number] | undefined, byKey: boolean, step?: Step) => {
    if (!o) { finish(null, byKey, undefined, step); return; }
    if (o.kind === 'pick') finish(o.choice.name, byKey, undefined, step);
    else if (o.kind === 'clear') finish('', byKey, undefined, step);
    else { const choice = { name: typed.trim(), colour: nextChoiceColour(choices) }; finish(choice.name, byKey, choice, step); }
  };
  const pickAt = Math.min(at, options.length - 1);
  return (
    <div className="db-choose">
      <input className="db-cell-input" size={1} autoFocus aria-label="Cell value" role="combobox" aria-expanded="true" aria-controls={list} aria-autocomplete="list"
        aria-activedescendant={options.length ? `${list}-${pickAt}` : undefined} placeholder={start || 'Pick or type'} value={typed}
        onChange={(e) => { setTyped(e.target.value); setAt(0); }}
        onBlur={() => finish(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(options.length - 1, i + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
          else if (e.key === 'Enter') { e.preventDefault(); take(options[pickAt], true); }
          else if (e.key === 'Tab' && (steps || typed.trim())) { if (steps) e.preventDefault(); take(typed.trim() ? options[pickAt] : undefined, !!steps, steps ? (e.shiftKey ? -1 : 1) : undefined); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null, true); }
        }} />
      <ul className="db-choose-list" id={list} role="listbox" aria-label="Choices">
        {options.map((o, i) => (
          <li key={o.kind === 'pick' ? o.choice.name : o.kind} id={`${list}-${i}`} role="option" aria-selected={i === pickAt} data-on={i === pickAt || undefined}
            onMouseDown={(e) => { e.preventDefault(); take(o, false); }} onMouseEnter={() => setAt(i)}>
            {o.kind === 'pick' ? <ChoiceChip choice={o.choice} /> : o.kind === 'add' ? <>Add <ChoiceChip choice={{ name: typed.trim(), colour: nextChoiceColour(choices) }} /></> : <span className="db-choose-clear">Empty</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A pick-list column's choices: each one's colour and name (renaming a choice renames it in every row), taken out,
 * or a new one added. Done keeps the list.
 */
export function ChoicesDialog({ column, choices, onDone, onClose }: { column: string; choices: readonly DbChoice[]; onDone: (choices: DbChoice[], renames: [string, string][]) => void; onClose: () => void }) {
  const [rows, setRows] = useState(() => choices.map((c) => ({ ...c, was: c.name })));
  const [fresh, setFresh] = useState('');
  const names = rows.map((r) => r.name.trim());
  const clash = names.some((n, i) => n === '' || names.indexOf(n) !== i);
  const add = () => {
    const name = fresh.trim();
    if (!name || names.includes(name) || rows.length >= MAX_CHOICES) return;
    setRows([...rows, { name, colour: nextChoiceColour(rows), was: '' }]);
    setFresh('');
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={`Choices for ${column}`} wide className="db-choices-dialog"
      description="Each cell in this column picks one. Renaming a choice renames it in every row."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={clash} onClick={() => onDone(rows.map((r) => ({ name: r.name.trim(), colour: r.colour })), rows.filter((r) => r.was && r.was !== r.name.trim()).map((r) => [r.was, r.name.trim()]))}>Done</Button></>}>
      <ul className="db-choices-list" aria-label="Choices">
        {rows.map((r, i) => (
          <li key={i} className="db-choices-row">
            <span className="db-choices-tones" role="radiogroup" aria-label={`Color of ${r.name || 'choice'}`}>
              {CHOICE_COLOURS.map((c) => (
                <button key={c} type="button" role="radio" className="db-choices-tone" aria-checked={r.colour === c} aria-label={COLOUR_NAMES[c]} title={COLOUR_NAMES[c]} style={{ background: choiceColour(c) }}
                  onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, colour: c } : x)))} />
              ))}
            </span>
            <input className="db-choices-name" aria-label={`Name of choice ${i + 1}`} value={r.name} maxLength={100} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <Button kind="quiet" aria-label={`Remove ${r.name}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Button>
          </li>
        ))}
      </ul>
      <form className="db-choices-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input aria-label="New choice" placeholder="New choice" value={fresh} maxLength={100} onChange={(e) => setFresh(e.target.value)} />
        <Button type="submit" disabled={!fresh.trim() || names.includes(fresh.trim()) || rows.length >= MAX_CHOICES}>Add</Button>
      </form>
      {clash && <p className="field-error" role="alert">Each choice needs a name of its own.</p>}
    </Dialog>
  );
}
