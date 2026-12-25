import { useMemo, useState } from 'react';
import { Button, Checkbox, Dialog, TextField } from '../../ui';
import './find-replace.css';

/** One place a word was found: its name, where it is, and how many times it is there. */
export interface FoundPlace { key: string; label: string; where?: string; count: number }

/**
 * Find and replace across a whole file (a design's layers, a notebook's cells): the word, what replaces it, Match case,
 * how many there are and where (a row shows that place), and Replace all, which the app makes one undoable change.
 */
export function FindReplaceDialog({ title = 'Find and replace', description, unit = ['layer', 'layers'], search, onReplace, onShow, onClose }: {
  title?: string;
  description: string;
  /** What a place is called, one and many: a layer, a cell. */
  unit?: readonly [string, string];
  search: (find: string, matchCase: boolean) => FoundPlace[];
  onReplace: (find: string, replace: string, matchCase: boolean) => void;
  onShow: (key: string) => void;
  onClose: () => void;
}) {
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const found = useMemo(() => search(find, matchCase), [search, find, matchCase]);
  const count = found.reduce((n, f) => n + f.count, 0);
  const places = found.length;
  const status = !find ? '' : count === 0 ? 'No matches.' : `${count} ${count === 1 ? 'match' : 'matches'} in ${places} ${places === 1 ? unit[0] : unit[1]}`;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={title} className="find-replace-dialog" description={description}
      actions={<><Button onClick={onClose}>Close</Button><Button kind="primary" disabled={count === 0} onClick={() => onReplace(find, replace, matchCase)}>Replace all</Button></>}>
      <form className="find-replace-form" aria-label={title} onSubmit={(e) => { e.preventDefault(); if (count) onReplace(find, replace, matchCase); }}>
        <TextField label="Find" value={find} onChange={setFind} spellCheck={false} autoFocus />
        <TextField label="Replace with" value={replace} onChange={setReplace} spellCheck={false} />
        <Checkbox label="Match case" checked={matchCase} onChange={setMatchCase} />
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
      <p className="find-replace-status" role="status">{status}</p>
      {found.length > 0 && (
        <ul className="find-replace-list" aria-label="Found in">
          {found.map((f) => (
            <li key={f.key}>
              <button type="button" className="find-replace-row" onClick={() => onShow(f.key)}>
                <span>{f.label}</span><span className="find-replace-where">{f.where ?? ''}{f.count > 1 ? `${f.where ? ' · ' : ''}${f.count}` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
