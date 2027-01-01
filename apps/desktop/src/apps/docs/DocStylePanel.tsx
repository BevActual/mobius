import { useState, type MouseEvent, type ReactNode } from 'react';
import { DOC_COLOURS, DOC_FONTS, DOC_SIZES } from './doc-look';
import { DOC_STYLES, type DocsBarDoes, type DocsBarState } from './DocsBar';
import { BAR_ICONS as I, barIcon, Select } from '../../ui';

/** A press on a button beside the page leaves the keys, and the words chosen there, where they are. */
const stay = (e: MouseEvent) => { if ((e.target as Element).closest('button')) e.preventDefault(); };

/**
 * Style, under its tool in Docs' bar: the words' marks, the paragraph's style shown as it looks, lists and where lines
 * stand, then the font, size and color a step further in. A choice is made and the panel closes, back to writing.
 * Kept open at the side (`kept`) it stays through any number of choices, with all of it in one column and the page below.
 */
export function DocStylePanel({ state: s, does, mod, aligns, onDone, kept }: {
  state: DocsBarState; does: DocsBarDoes; mod: string; aligns: readonly { id: string; label: string; icon: string }[]; onDone: () => void; /** At the side: what is set for the whole page, at its foot. */ kept?: ReactNode | undefined;
}) {
  const [more, setMore] = useState(false);
  const pick = (run: () => void) => () => { onDone(); run(); };
  const mark = (label: string, on: boolean, run: () => void, icon: ReactNode, keys?: string) => (
    <button key={label} type="button" aria-label={label} title={keys ? `${label} (${keys})` : label} aria-pressed={on} onClick={pick(run)}>{icon}</button>
  );
  const look = (
    <>
      <h3>Color</h3>
      <div className="doc-style-colors" role="group" aria-label="Text color">
        <button type="button" aria-label="Automatic" title="Automatic" aria-pressed={!s.look.color} onClick={pick(() => does.look({ color: undefined }))}><i style={{ background: 'var(--ink)' }} /></button>
        {DOC_COLOURS.map((k) => <button key={k.name} type="button" aria-label={k.name} title={k.name} aria-pressed={s.look.color === k.value} onClick={pick(() => does.look({ color: k.value }))}><i style={{ background: k.value }} /></button>)}
      </div>
      {kept !== undefined ? <div className="doc-style-type">
        <Select label="Font" value={s.look.font ?? ''} onChange={(f) => does.look({ font: f || undefined })} choices={[{ value: '', label: 'Document font' }, ...DOC_FONTS.map((f) => ({ value: f as string, label: f }))]} />
        <Select label="Size" value={s.look.size ? String(s.look.size) : ''} onChange={(n) => does.look({ size: n ? Number(n) : undefined })} choices={[{ value: '', label: 'Auto' }, ...DOC_SIZES.map((n) => ({ value: String(n), label: String(n) }))]} />
      </div> : <div className="doc-style-lists">
        <div role="group" aria-label="Font"><h3>Font</h3><div>
          <button type="button" aria-pressed={!s.look.font} onClick={pick(() => does.look({ font: undefined }))}>Document font</button>
          {DOC_FONTS.map((f) => <button key={f} type="button" aria-pressed={s.look.font === f} style={{ fontFamily: f }} onClick={pick(() => does.look({ font: f }))}>{f}</button>)}
        </div></div>
        <div role="group" aria-label="Size"><h3>Size</h3><div>
          <button type="button" aria-label="Document size" aria-pressed={s.look.size === null} onClick={pick(() => does.look({ size: undefined }))}>Auto</button>
          {DOC_SIZES.map((n) => <button key={n} type="button" aria-label={`${n} point`} aria-pressed={s.look.size === n} onClick={pick(() => does.look({ size: n }))}>{n}</button>)}
        </div></div>
      </div>}
    </>
  );
  if (more && kept === undefined) return (
    <div className="doc-style" data-more>
      <button type="button" className="doc-style-back" autoFocus onClick={() => setMore(false)}>{barIcon('m12 5-5 5 5 5')}Style</button>
      {look}
    </div>
  );
  return (
    <div className="doc-style" {...(kept === undefined ? {} : { 'data-kept': true, onMouseDown: stay })}>
      <div className="doc-style-row" role="group" aria-label="Words">
        {mark('Bold', s.bold, does.bold, I.bold, `${mod}B`)}{mark('Italic', s.italic, does.italic, I.italic, `${mod}I`)}{mark('Underline', s.underline, does.underline, I.underline, `${mod}U`)}
        {mark('Strikethrough', s.strike, does.strike, I.strike, `${mod}Shift+S`)}{mark('Highlight', s.highlight, does.highlight, I.highlight, `${mod}Shift+H`)}
      </div>
      <div className="doc-style-kinds" role="group" aria-label="Paragraph style">
        {DOC_STYLES.map(([id, label, key]) => <button key={id} type="button" data-kind={id} title={`${label} (${mod}Alt+${key})`} aria-pressed={s.style === id && !(id === 'p' && s.quote)} onClick={pick(() => does.style(id))}>{label}</button>)}
        <button type="button" data-kind="quote" title={`Quote (${mod}Shift+B)`} aria-pressed={s.quote} onClick={pick(does.quote)}>Quote</button>
      </div>
      <div className="doc-style-row" role="group" aria-label="Lists">
        {mark('Bulleted list', s.bullet, does.bullet, I.list, `${mod}Shift+8`)}{mark('Numbered list', s.ordered, does.ordered, I.ordered, `${mod}Shift+7`)}{mark('Checklist', s.task, does.task, I.task, `${mod}Shift+9`)}
      </div>
      <div className="doc-style-row" role="group" aria-label="Alignment">
        {aligns.map((a) => mark(a.label, (s.align ?? 'left') === a.id, () => does.align(a.id === 'left' ? null : a.id), barIcon(a.icon)))}
      </div>
      {kept === undefined ? <button type="button" className="doc-style-more" onClick={() => setMore(true)}>Font, size and color{barIcon('m8 5 5 5-5 5')}</button> : <>{look}{kept}</>}
    </div>
  );
}
