import { useState } from 'react';
import { Button, Dialog, Select, TextField } from '../../ui';
import { manyRenameProblem, renamedAll, type ManyRename } from '../../common/library/files-view';

type Kind = ManyRename['kind'];
type Where = 'before' | 'after';

/**
 * Rename Items, as Finder's: replace words in every name, add words before or after them, or name them all alike with
 * a number. Extensions stay. The new names show before anything changes; Rename does them all at once.
 */
export function RenameManyDialog({ items, others, onRename, onClose }: {
  /** What is being renamed, in the order shown. */
  items: readonly { name: string; folder: boolean }[];
  /** Every other name in the folder, so a new name never lands on one of them. */
  others: readonly string[];
  onRename: (names: string[]) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<Kind>('replace');
  const [find, setFind] = useState('');
  const [put, setPut] = useState('');
  const [text, setText] = useState('');
  const [where, setWhere] = useState<Where>('after');
  const [base, setBase] = useState(() => items[0]?.name.replace(/\.[^.]*$/, '').replace(/[\s_-]*\d+$/, '') ?? '');
  const [start, setStart] = useState('1');
  const how: ManyRename = kind === 'replace' ? { kind, find, with: put } : kind === 'add' ? { kind, text, where } : { kind, base, start: Math.max(0, Math.floor(Number(start) || 0)), where };
  const next = renamedAll(items, how);
  const changed = next.some((n, i) => n !== items[i]!.name);
  const problem = changed ? manyRenameProblem(next, items.map((i) => i.name), others) : null;
  const WHERE = [{ value: 'before' as const, label: 'Before the name' }, { value: 'after' as const, label: 'After the name' }];
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={`Rename ${items.length} items`} className="files-rename-many"
      description="Change every name at once. File extensions stay as they are."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!changed || problem !== null} onClick={() => { onRename(next); onClose(); }}>Rename</Button></>}>
      <form className="files-rename-many-form" aria-label="How to rename" onSubmit={(e) => { e.preventDefault(); if (changed && !problem) { onRename(next); onClose(); } }}>
        <Select label="Change" value={kind} onChange={setKind} choices={[{ value: 'replace', label: 'Replace words' }, { value: 'add', label: 'Add words' }, { value: 'number', label: 'Name and number' }]} />
        {kind === 'replace' && <>
          <TextField label="Find" value={find} onChange={setFind} spellCheck={false} autoFocus />
          <TextField label="Replace with" value={put} onChange={setPut} spellCheck={false} />
        </>}
        {kind === 'add' && <>
          <TextField label="Words" value={text} onChange={setText} spellCheck={false} autoFocus />
          <Select label="Where" value={where} onChange={setWhere} choices={WHERE} />
        </>}
        {kind === 'number' && <>
          <TextField label="Name" value={base} onChange={setBase} spellCheck={false} autoFocus />
          <TextField label="Start at" value={start} onChange={setStart} inputMode="numeric" />
          <Select label="Number goes" value={where} onChange={setWhere} choices={WHERE} />
        </>}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
      <ol className="files-rename-many-preview" aria-label="New names">
        {items.slice(0, 4).map((it, i) => (
          <li key={it.name}><span className="files-rename-many-old">{it.name}</span><span aria-hidden="true"> → </span><span className="files-rename-many-new">{next[i]}</span></li>
        ))}
        {items.length > 4 && <li className="files-rename-many-more">and {items.length - 4} more</li>}
      </ol>
      <p className="files-rename-many-problem" role="status">{problem ?? ''}</p>
    </Dialog>
  );
}
