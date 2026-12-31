import { useEffect, useRef, useState, type FormEvent } from 'react';
import { onCommand } from '../../common/basics/commands';
import { Button, Checkbox, Dialog } from '../../ui';
import { IMPORT_CSV } from './DbTools';
import type { DatabasesState } from './useDatabases';

/** The list at the left names new databases and tables itself while it is on the page. */
let lists = 0;
export function useListAnswers(): void {
  useEffect(() => { lists += 1; return () => { lists -= 1; }; }, []);
}

/** Making a database or a table, and choosing a file to import, asked over the page where the app has no list beside it (the Desk on). */
export function DbStart({ db }: { db: DatabasesState }) {
  const [asking, setAsking] = useState<'database' | 'table' | null>(null);
  const [name, setName] = useState('');
  const [asList, setAsList] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const open = db.open;
  useEffect(() => {
    const ask = (what: 'database' | 'table') => () => { if (lists === 0) { setName(''); setAsList(false); setAsking(what); } };
    const pick = () => { if (lists === 0) file.current?.click(); };
    const off = [onCommand('new-database', ask('database')), onCommand('new-table', () => { if (open) ask('table')(); })];
    window.addEventListener(IMPORT_CSV, pick);
    return () => { off.forEach((f) => f()); window.removeEventListener(IMPORT_CSV, pick); };
  }, [open]);
  const what = asking === 'table' ? 'table' : 'database';
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!name.trim()) return;
    if (asking === 'table' ? open && await db.newTable(open, name) : await db.create(name, asList)) setAsking(null);
  };
  return (
    <>
      <input ref={file} type="file" accept=".csv,text/csv" hidden aria-label="CSV file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void db.importFile(f); }} />
      {asking && (
        <Dialog open onOpenChange={(o) => { if (!o) setAsking(null); }} title={asking === 'table' ? `New table in ${open}` : 'New database'}
          actions={<><Button onClick={() => setAsking(null)}>Cancel</Button><Button kind="primary" disabled={!name.trim()} onClick={() => void submit()}>Create</Button></>}>
          <form className="db-start" onSubmit={(e) => void submit(e)}>
            <input autoFocus aria-label={`Name of the ${what}`} placeholder={asking === 'table' ? 'Table name' : 'Database name'} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            {asking === 'database' && <Checkbox label="A list a team can edit together" checked={asList} onChange={setAsList} />}
            {db.message && <p className="field-error" role="alert">{db.message}</p>}
          </form>
        </Dialog>
      )}
    </>
  );
}
