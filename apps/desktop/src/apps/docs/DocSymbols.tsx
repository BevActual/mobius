import { useMemo, useState } from 'react';
import { Button, Dialog, TextField } from '../../ui';
import { RECENT_KEY, SYMBOL_GROUPS, findSymbols, readRecent, withRecent, type DocSymbol } from './doc-symbols';

/**
 * Insert › Symbol: search by name ("euro", "arrow", "half") or pick from a group; the last ones chosen come first. A
 * click puts the character at the caret and closes; Shift+click puts it in and stays, for a few in a row.
 */
export function DocSymbols({ open, onOpenChange, onPick }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (char: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState(SYMBOL_GROUPS[0]!.id);
  const [recent, setRecent] = useState<DocSymbol[]>(() => { try { return readRecent(window.localStorage.getItem(RECENT_KEY)); } catch { return []; } });
  const found = useMemo(() => findSymbols(query), [query]);
  const shown = query.trim() ? found : (SYMBOL_GROUPS.find((g) => g.id === group) ?? SYMBOL_GROUPS[0]!).symbols;
  const pick = (sym: DocSymbol, stay: boolean) => {
    const next = withRecent(recent, sym);
    try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* Not kept. */ }
    setRecent(readRecent(JSON.stringify(next)));
    onPick(sym.char);
    if (!stay) { onOpenChange(false); setQuery(''); }
  };
  const tile = (sym: DocSymbol) => (
    <button key={sym.char} type="button" className="doc-symbol" title={`${sym.name} (${sym.char})`} aria-label={sym.name} onClick={(e) => pick(sym, e.shiftKey)}>{sym.char}</button>
  );
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setQuery(''); }} title="Insert a symbol" description="Find one by its name, or choose from a group. Shift+click to put in a few."
      actions={<Button onClick={() => onOpenChange(false)}>Done</Button>}>
      <div className="doc-symbols">
        <TextField label="Find a symbol" hideLabel placeholder="Find a symbol: euro, arrow, half…" value={query} onChange={setQuery}
          onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); pick(found[0], e.shiftKey); } }} />
        {!query.trim() && recent.length > 0 && (
          <div className="doc-symbols-recent" role="group" aria-label="Used lately">
            <span className="doc-symbols-head">Used lately</span>
            <div className="doc-symbols-grid">{recent.map(tile)}</div>
          </div>
        )}
        {!query.trim() && (
          <div className="doc-symbols-groups" role="tablist" aria-label="Groups">
            {SYMBOL_GROUPS.map((g) => (
              <button key={g.id} type="button" role="tab" aria-selected={g.id === group} className="doc-symbols-group" onClick={() => setGroup(g.id)}>{g.label}</button>
            ))}
          </div>
        )}
        <div className="doc-symbols-grid" role="group" aria-label={query.trim() ? 'Found' : (SYMBOL_GROUPS.find((g) => g.id === group)?.label ?? '')}>
          {shown.map(tile)}
        </div>
        {query.trim() && !found.length && <p className="doc-symbols-none">No symbol by that name.</p>}
      </div>
    </Dialog>
  );
}
