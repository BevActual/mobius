import { useEffect, useState } from 'react';
import { IS_MAC } from './code-edit';
import { chordOf, KEY_COMMANDS, KEYS_EVENT, normalChord, readKeyMap, writeKeyMap, type KeyMap } from './code-keys';

/** How keys are shown: Mod as Ctrl, or ⌘ on a Mac. */
const shown = (keys: string) => keys.split('+').map((p) => (p === 'Mod' ? (IS_MAC ? '⌘' : 'Ctrl') : p)).join('+');

/**
 * Keyboard shortcuts: the editor's commands and their keys. Change… takes the next keys pressed; Reset gives the usual
 * ones back. Kept on this computer.
 */
export function KeysPanel() {
  const [map, setMap] = useState<KeyMap>(readKeyMap);
  const [taking, setTaking] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  useEffect(() => { const take = () => setMap(readKeyMap()); window.addEventListener(KEYS_EVENT, take); return () => window.removeEventListener(KEYS_EVENT, take); }, []);
  const set = (id: string, keys: string | null) => {
    const next = { ...map };
    if (keys === null) delete next[id]; else next[id] = keys;
    writeKeyMap(next);
    setMap(next);
  };
  const clash = (id: string, keys: string) => KEY_COMMANDS.find((c) => c.id !== id && normalChord(map[c.id] ?? c.keys) === normalChord(keys));
  const shownList = KEY_COMMANDS.filter((c) => !filter.trim() || c.label.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <div className="code-keys code-panel">
      <input className="side-search" type="search" aria-label="Filter shortcuts" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <ul className="code-keys-list" aria-label="Keyboard shortcuts">
        {shownList.map((c) => {
          const keys = map[c.id] ?? c.keys;
          const other = clash(c.id, keys);
          return (
            <li key={c.id} className="code-keys-row" aria-label={c.label}>
              <span className="code-keys-name">{c.label}</span>
              {taking === c.id
                ? <input autoFocus readOnly className="code-keys-take" aria-label={`New keys for ${c.label}`} placeholder="Press keys…" onBlur={() => setTaking(null)} onKeyDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.key === 'Escape') { setTaking(null); return; }
                  const chord = chordOf(e, IS_MAC);
                  if (!chord) return;
                  set(c.id, normalChord(chord) === normalChord(c.keys) ? null : chord);
                  setTaking(null);
                }} />
                : <button type="button" className="code-keys-keys" data-changed={map[c.id] ? '' : undefined} title={other ? `Also ${other.label}'s keys` : 'Change the keys'} aria-label={`${c.label}: ${shown(keys)}. Change`} onClick={() => setTaking(c.id)}><kbd>{shown(keys)}</kbd>{other ? ' ⚠' : ''}</button>}
              {map[c.id] && taking !== c.id && <button type="button" className="btn quiet" aria-label={`Reset ${c.label}`} title={`Back to ${shown(c.keys)}`} onClick={() => set(c.id, null)}>Reset</button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
