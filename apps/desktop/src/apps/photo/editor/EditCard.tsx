// What stands in the card beside the photo where Photo has no side bar: the ways to edit it, and the settings used most.
import { useState, type FormEvent, type ReactNode } from 'react';
import { Menu, type MenuEntry } from '../../../ui';
import type { Amount } from '../photo-edit';
import { PHOTO_ICONS } from '../PhotoBar';
import { AMOUNT_TINTS, Slider } from './controls';
import { Icon, PLUS, type Tab } from './parts';
import type { WithParts } from './useParts';

const MODES: readonly { id: Tab; name: string; title: string }[] = [
  { id: 'adjust', name: 'Adjust', title: 'Adjust: light, color and parts of the photo' }, { id: 'filters', name: 'Filters', title: 'Filters: looks for the whole photo' },
  { id: 'crop', name: 'Crop', title: 'Crop, straighten and turn' }, { id: 'retouch', name: 'Retouch', title: 'Retouch: clean up spots' },
];
const MORE = 'M5 10h.010M10 10h.010M15 10h.010';
const SEND = 'M10 15.500V5M5.500 9 10 4.500 14.500 9';

/** Adjust, Filters, Crop and Retouch as icons, and what is wanted less often behind the last one. */
export function EditModes({ tab, setTab, more }: { tab: Tab; setTab: (tab: Tab) => void; more: readonly MenuEntry[] }) {
  const other = tab === 'fill' ? 'Fill' : tab === 'snapshots' ? 'Snapshots' : null;
  return (
    <div className="photo-ways">
      <div role="radiogroup" aria-label="Edit">
        {MODES.map((m) => <button key={m.id} type="button" role="radio" aria-checked={tab === m.id} aria-label={m.name} title={m.title} onClick={() => setTab(m.id)}>{PHOTO_ICONS[m.id as 'adjust']}</button>)}
      </div>
      <Menu label="More ways to edit" align="end" entries={more} trigger={<button type="button" data-on={other !== null || undefined} aria-label={other ? `More: ${other}` : 'More'} title="More ways to edit"><Icon d={MORE} /></button>} />
    </div>
  );
}

/** Light and color set by Photo in one press; pressed again, taken off. */
export function Improve({ on, disabled, run }: { on: boolean; disabled: boolean; run: () => void }) {
  return <button type="button" className="photo-improve" aria-pressed={on} disabled={disabled} title={on ? 'Improved: press to take it off' : 'Let Photo set the light and color'} onClick={run}>{PHOTO_ICONS.auto}{on ? 'Improved' : 'Improve'}</button>;
}

/** The six settings used most, in the words people have for them. */
const MAINS: readonly { k: Amount; name: string; tint?: true }[] = [{ k: 'exposure', name: 'Brightness' }, { k: 'contrast', name: 'Contrast' }, { k: 'shadows', name: 'Shadows' }, { k: 'highlights', name: 'Highlights' }, { k: 'warmth', name: 'Warmth', tint: true }, { k: 'saturation', name: 'Color', tint: true }];

/** The parts of the photo to work on, and the settings used most for the one chosen. `own`: what the part itself needs (a brush, a line). `placed`:
 * the settings of a picture laid over the photo, in their place while one is picked. */
export function FewSettings({ w, own, placed }: { w: WithParts; own: ReactNode; placed: ReactNode }) {
  const { parts, partNote, makePart, setMain, target, waiting, ownPart, setHint, remove } = w;
  const has = (id: string) => parts.some((p) => p.id === id);
  const add: MenuEntry[] = [
    ...(has('subject') ? [] : [{ label: 'The subject', run: () => makePart('subject') }]), ...(has('sky') ? [] : [{ label: 'The sky', run: () => makePart('sky') }]),
    { label: 'Where you paint', run: () => makePart('brush') }, { label: 'Inside an ellipse', run: () => makePart('ellipse') }, { label: 'Below a line', run: () => makePart('below') }, { label: 'Above a line', run: () => makePart('above') },
  ];
  const chosen = parts.find((p) => p.chosen)?.name ?? 'All';
  return (
    <>
      <div className="photo-parts" role="group" aria-label="Part of the photo">
        {parts.map((p) => (
          <button key={p.id} type="button" className="photo-part" aria-pressed={p.chosen} data-proposed={p.proposed || undefined} title={p.id === 'all' ? 'All of the photo' : p.name}
            onPointerEnter={() => setHint(p.grid ?? null)} onPointerLeave={() => setHint(null)} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setHint(p.grid ?? null); }} onBlur={() => setHint(null)}
            onClick={() => { setHint(null); p.choose(); }}>
            {p.picture ? <img src={p.picture} alt="" draggable={false} /> : <i aria-hidden="true" />}<span>{p.name}</span>
          </button>
        ))}
        <Menu label="Add a part" align="end" entries={add} trigger={<button type="button" className="photo-part" aria-label="Add a part" title="Work on another part of the photo"><i aria-hidden="true"><Icon d={PLUS} /></i><span>Part</span></button>} />
      </div>
      {partNote && <p className="photo-hint" role="status">{partNote}</p>}
      {placed || <><div className="photo-mains" role="group" aria-label={`Settings for ${chosen === 'All' ? 'all of the photo' : chosen}`}>
        {MAINS.map(({ k, name, tint }) => <Slider key={k} label={name} value={waiting ? 0 : target?.[k] ?? 0} tint={tint && AMOUNT_TINTS[k]} onChange={(v) => setMain(k, v)} />)}
      </div>
      {own}
      {ownPart && <button type="button" className="photo-delete" onClick={() => remove(ownPart.id)}>Remove this part</button>}</>}
    </>
  );
}

/** What to change, in words, for Mobius: its change comes back marked, to keep or discard. */
export function SayWhat({ onAsk, busy }: { onAsk: (words: string) => void; busy: boolean }) {
  const [words, setWords] = useState('');
  const send = (e: FormEvent) => { e.preventDefault(); const said = words.trim(); if (!said || busy) return; setWords(''); onAsk(said); };
  return (
    <form className="photo-say" aria-label="Ask Mobius for a change" onSubmit={send}>
      <input type="text" aria-label="Say what to change" placeholder="Say what to change" value={words} maxLength={2000} onChange={(e) => setWords(e.target.value)} />
      <button type="submit" aria-label="Ask Mobius" title={busy ? 'Mobius is working' : 'Ask Mobius (Enter)'} disabled={!words.trim() || busy}><Icon d={SEND} /></button>
    </form>
  );
}
