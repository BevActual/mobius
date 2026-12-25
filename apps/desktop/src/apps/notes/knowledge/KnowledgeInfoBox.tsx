import { useEffect, useState } from 'react';
import { PAGE_KINDS, checkedLabel, factLink, kindInfo, newHead, shownFacts, type PageHead, type PageKind } from './knowledge-page';
import { ChoiceMenu } from '../../../ui';

const PENCIL = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3.5 12.5 5.5 6 12H4v-2z" /></svg>;
const CHEV = <svg className="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg>;

/**
 * A page's info box, as a Wikipedia infobox: its kind, the facts at a glance, and the other names it goes by, beside
 * the page's text. Edit turns each fact into a name and a value to change; what is typed goes into the page's front
 * matter as it is typed, so Undo and Versions cover it with the rest of the page.
 */
export function InfoBox({ title, head, onChange }: { title: string; head: PageHead; onChange: (head: PageHead | null) => void }) {
  // While editing, what is typed is a draft (so a half-typed name keeps its spaces), written into the page's front
  // matter as each field is left and on Done, so Undo and Versions cover it with the rest of the page.
  type Draft = { facts: [string, string][]; aliases: string };
  // The kind's usual facts not on the page yet are offered empty, and left out again on Done if still empty.
  const draftOf = (h: PageHead): Draft => {
    const have = new Set(h.facts.map(([k]) => k.toLowerCase()));
    const usual = (kindInfo(h.kind)?.facts ?? []).filter((f) => !have.has(f.toLowerCase())).map((f) => [f, ''] as [string, string]);
    return { facts: [...h.facts.map(([k, v]) => [k, v] as [string, string]), ...usual], aliases: h.aliases.join(', ') };
  };
  const [draft, setDraft] = useState<Draft | null>(() => (shownFacts(head).length === 0 ? draftOf(head) : null));
  // A new page with an empty box opens it for filling in; moving to another page closes it.
  useEffect(() => { setDraft(shownFacts(head).length === 0 ? draftOf(head) : null); }, [title]); // eslint-disable-line react-hooks/exhaustive-deps
  const kind = kindInfo(head.kind);
  // Only facts with a value are written; the empty ones stay in the draft to be filled in.
  const cleaned = (d: Draft): PageHead => ({
    ...head,
    facts: d.facts.map(([k, v]) => [k.trim(), v.trim()] as [string, string]).filter(([, v]) => v),
    aliases: d.aliases.split(',').map((a) => a.trim()).filter(Boolean),
  });
  const commit = (d: Draft | null = draft) => { if (d) onChange(cleaned(d)); };
  const setFact = (i: number, at: 0 | 1, v: string) => setDraft((d) => d && { ...d, facts: d.facts.map((f, j) => (j === i ? (at === 0 ? [v, f[1]] : [f[0], v]) : f)) });
  const facts = shownFacts(head);
  return (
    <aside className="kn-infobox" aria-label="Info box" data-editing={draft ? true : undefined}>
      <header className="kn-infobox-head">
        <span className="kn-infobox-title">{title}</span>
        <span className="kn-infobox-kind">{kind?.name ?? (head.kind ? head.kind : 'Page')}{head.about === 'general' ? ' · General' : ''}</span>
        {head.checked && checkedLabel(head.checked, new Date()) && <span className="kn-infobox-checked" title={`Checked against its sources on ${head.checked}`}>{checkedLabel(head.checked, new Date())}</span>}
        {!draft && <button type="button" className="kn-infobox-edit" aria-label="Edit info box" title="Edit info box" onClick={() => setDraft(draftOf(head))}>{PENCIL}</button>}
      </header>
      {draft ? (
        <div className="kn-infobox-form">
          <div className="kn-infobox-row">
            <span className="kn-infobox-label">Kind</span>
            <ChoiceMenu<PageKind | ''>
              label="Kind"
              value={(kind?.id ?? '') as PageKind | ''}
              onChange={(k) => { if (k) onChange({ ...cleaned(draft), kind: k }); }}
              choices={PAGE_KINDS.map((k) => ({ value: k.id, label: k.name }))}
              trigger={<button type="button" className="pill pill-compact" aria-label={`Kind: ${kind?.name ?? 'none'}`}><span className="pill-text">{kind?.name ?? 'Choose'}</span>{CHEV}</button>}
            />
          </div>
          <ul className="kn-infobox-facts" aria-label="Facts">
            {draft.facts.map(([k, v], i) => (
              <li key={i} className="kn-infobox-fact-edit">
                <input aria-label={`Fact ${i + 1} name`} placeholder="Name" value={k} maxLength={40} onChange={(e) => setFact(i, 0, e.target.value)} onBlur={() => commit()} />
                <input aria-label={k.trim() || `Fact ${i + 1} value`} placeholder="Value" value={v} maxLength={200} onChange={(e) => setFact(i, 1, e.target.value)} onBlur={() => commit()} />
                <button type="button" className="kn-infobox-x" aria-label={`Remove ${k.trim() || 'fact'}`} title="Remove" onClick={() => { const d = { ...draft, facts: draft.facts.filter((_, j) => j !== i) }; setDraft(d); commit(d); }}>×</button>
              </li>
            ))}
          </ul>
          <label className="kn-infobox-row">
            <span className="kn-infobox-label">Also known as</span>
            <input aria-label="Also known as" placeholder="Other names, with commas" value={draft.aliases} onChange={(e) => setDraft({ ...draft, aliases: e.target.value })} onBlur={() => commit()} />
          </label>
          <div className="kn-infobox-acts">
            <button type="button" className="btn" onClick={() => setDraft({ ...draft, facts: [...draft.facts, ['', '']] })}>Add a fact</button>
            <span className="spacer" />
            <button type="button" className="btn primary" onClick={() => { onChange(cleaned(draft)); setDraft(null); }}>Done</button>
          </div>
          <button type="button" className="link-btn kn-infobox-remove" onClick={() => { setDraft(null); onChange(head.extra.length > 0 || head.checked ? { ...head, kind: undefined, facts: [], aliases: [] } : null); }}>Remove info box</button>
        </div>
      ) : (
        <>
          {facts.length === 0 ? <p className="kn-infobox-empty">No facts yet.</p> : (
            <dl className="kn-infobox-facts">
              {facts.map(([k, v], i) => {
                const href = factLink(v);
                return (
                  <div key={i} className="kn-infobox-fact">
                    <dt>{k}</dt>
                    <dd>{href ? <a href={href} onClick={(e) => { e.preventDefault(); if (href.startsWith("mailto:")) window.open(href); else void window.mobius.browser.open(href); }}>{v}</a> : v}</dd>
                  </div>
                );
              })}
            </dl>
          )}
          {head.aliases.length > 0 && <p className="kn-infobox-aliases"><span>Also known as</span> {head.aliases.join(', ')}</p>}
        </>
      )}
    </aside>
  );
}

/** The toolbar's Info box menu, for a page that has none yet: choose what the page is about. */
export function AddInfoBox({ onAdd }: { onAdd: (kind: PageKind) => void }) {
  return (
    <ChoiceMenu<PageKind | ''>
      label="Add an info box"
      title="This page is about a…"
      value=""
      onChange={(k) => { if (k) onAdd(k); }}
      side="bottom"
      choices={PAGE_KINDS.map((k) => ({ value: k.id, label: k.name }))}
      trigger={<button type="button" className="doc-tool" aria-label="Add an info box" title="Add an info box">
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="10.5" y="4" width="6" height="9" rx="1" /><path d="M3.5 5h5M3.5 8.5h5M3.5 12h5M3.5 15.5h13" /></svg>
      </button>}
    />
  );
}

export { newHead };
