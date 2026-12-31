/** Every part there is, found by its name or by what it is for: opens over Find at the foot of the page (docs/design/circuits.md). */
import { useRef, useState, type ReactNode } from 'react';
import { AnchoredPopover, SidebarSearch } from '../../ui';
import { GROUPS, KINDS, type Kind } from './circuit-format';
import { KindIcon } from './CircuitSymbol';

/** The parts that hold every word typed: those whose name begins with it first, then named so, then only described so. */
export function foundParts(words: string): Kind[] {
  const all = words.toLowerCase().split(/\s+/).filter(Boolean);
  if (!all.length) return [...KINDS];
  const rank = (k: Kind) => { const name = k.name.toLowerCase(); return name.startsWith(all[0]!) ? 0 : all.every((w) => name.includes(w)) ? 1 : 2; };
  return KINDS.filter((k) => { const text = `${k.name} ${k.group} ${k.about}`.toLowerCase(); return all.every((w) => text.includes(w)); }).sort((a, b) => rank(a) - rank(b));
}

export function CircuitFind({ where, wire, onPart, onWire, onClose }: { where: () => DOMRect; /** The wire's picture. */ wire: ReactNode; onPart: (kind: string) => void; onWire: () => void; onClose: () => void }) {
  const [words, setWords] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const found = foundParts(words), wired = 'wire'.startsWith(words.trim().toLowerCase());
  const take = (kind: string) => { onClose(); onPart(kind); };
  const drawWire = () => { onClose(); onWire(); };
  const row = (k: Kind) => <li key={k.kind}><button type="button" className="circ-row" title={k.about} onClick={() => take(k.kind)}><KindIcon kind={k.kind} /><span className="circ-row-name">{k.name}</span></button></li>;
  return (
    <AnchoredPopover label="All parts" where={where} onClose={onClose} className="circ-find" initialFocus={field}>
      <SidebarSearch label="Find a part" placeholder="Knob, buzzer, 555…" value={words} onChange={setWords} field={field} onEnter={() => { if (words && found[0]) take(found[0].kind); else if (words && wired) drawWire(); }} />
      <div className="circ-found-parts">
        {wired && <ul><li><button type="button" className="circ-row" title="Wire: click where it starts and stops (W)" onClick={drawWire}>{wire}<span className="circ-row-name">Wire</span></button></li></ul>}
        {words.trim() ? found.length > 0 && <ul>{found.map(row)}</ul> : GROUPS.map((g) => <section key={g} aria-label={g}><h3>{g}</h3><ul>{KINDS.filter((k) => k.group === g).map(row)}</ul></section>)}
        {!found.length && !wired && <p className="muted">No part is called that. “Other chip” can stand for any.</p>}
      </div>
    </AnchoredPopover>
  );
}
