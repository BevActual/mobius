import { useState } from 'react';
import { Button, Dialog, PointMenu, TextField, type MenuEntry } from '../../ui';
import { keepSnippets, readSnippets, withSnippet, withoutSnippet, type Snippet } from './mail-snippets';

/** Manage snippets: the list on the left, the chosen one (or a new one) to write on the right. */
export function SnippetsDialog({ start, onClose }: { /** A new snippet's text to begin with (Save as snippet). */ start?: string; onClose: () => void }) {
  const [list, setList] = useState<Snippet[]>(() => readSnippets());
  const [was, setWas] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [body, setBody] = useState(start ?? '');
  const save = () => { const next = withSnippet(list, { name, body }, was ?? undefined); keepSnippets(next); setList(next); setWas(name.trim()); };
  const pick = (s: Snippet) => { setWas(s.name); setName(s.name); setBody(s.body); };
  const fresh = () => { setWas(null); setName(''); setBody(''); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Snippets" wide className="mail-snippets-dialog"
      description="Text you write often, put in a message from Snippets or Ctrl+;. {first name} and {name} take the first person in To."
      actions={<Button kind="primary" onClick={onClose}>Done</Button>}>
      <div className="mail-snippets">
        <div className="mail-snippets-list">
          <ul aria-label="Snippets">
            {list.map((s) => (
              <li key={s.name} data-on={s.name === was || undefined}>
                <button type="button" className="mail-snippet-row" onClick={() => pick(s)}>{s.name}</button>
              </li>
            ))}
          </ul>
          {list.length === 0 && <p className="mail-snippets-none">No snippets yet.</p>}
          <Button kind="quiet" onClick={fresh}>New snippet</Button>
        </div>
        <div className="mail-snippets-edit">
          <TextField label="Name" value={name} maxLength={80} onChange={setName} />
          <textarea className="mail-snippet-body" aria-label="Snippet text" value={body} rows={8} onChange={(e) => setBody(e.target.value)} placeholder={'Hi {first name},\n\nThanks for…'} />
          <div className="mail-snippets-acts">
            {was && <Button kind="quiet" onClick={() => { const next = withoutSnippet(list, was); keepSnippets(next); setList(next); fresh(); }}>Delete</Button>}
            <Button disabled={!name.trim() || !body.trim()} onClick={save}>{was ? 'Save' : 'Add snippet'}</Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** The Snippets menu at a point: each snippet to put in, then Save as snippet and Manage. */
export function SnippetsMenu({ x, y, body, onPut, onManage, onClose }: { x: number; y: number; body: string; onPut: (s: Snippet) => void; onManage: (start?: string) => void; onClose: () => void }) {
  const list = readSnippets();
  const entries: MenuEntry[] = [
    ...list.map((s) => ({ label: s.name, run: () => { onClose(); onPut(s); } })),
    { label: 'Save message as snippet…', separated: list.length > 0, disabled: !body.trim(), run: () => { onClose(); onManage(body); } },
    { label: 'Manage snippets…', run: () => { onClose(); onManage(); } },
  ];
  return <PointMenu x={x} y={y} label="Snippets" onClose={onClose} entries={entries} />;
}
