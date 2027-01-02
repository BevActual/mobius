import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { claimKey, parseMarkdown, plainText, type Block, type Inline } from '../common/pages/markdown';
import { openPage } from '../common/between/web-link';
import { parseReplyChart } from './reply-chart';
import { Chart } from '../ui/Chart';

/** Links in a reply open in Mobius's Browser, not in another program: in the tab that has the page, at its place, or a new one. */
function openLink(href: string) {
  if (/^mailto:/i.test(href)) { window.open(href); return; }
  void openPage(href);
}

/** Which not-sure facts of a reply the person has checked; the reply's Copy waits until they all are. */
export const ClaimChecks = createContext<{ checked: ReadonlySet<string>; check: (key: string) => void } | null>(null);

const TIERS = {
  yours: { name: 'From your stuff', note: 'Read from your mail, files or calendar.' },
  web: { name: 'From the web', note: 'Linked and dated: prices, times and names older than a day are worth checking again.' },
  unsure: { name: 'Not sure', note: 'Guessed, conflicting or stale. Check it before it leaves Mobius.' },
} as const;

/** A source that is only a tool's id ("id 1", "#3", "work/inbox/7") means nothing to the person: it is not shown. */
export const readableSource = (source: string): string => (/^(id\s*)?#?\d+$/i.test(source.trim()) || /^[^\s/]+\/(inbox|sent)\/\d+$/i.test(source.trim()) ? '' : source);

/**
 * Numbered sources for a report: a fact marked from the web gets a small [n] after it that matches its place in the
 * report's Sources, with the page's title and site on hover. Research provides it; elsewhere facts have no numbers.
 */
export const Citations = createContext<((source: string) => { n: number; title: string; site: string; url: string } | null) | null>(null);

/**
 * Where a fact's source can be opened: a note named in `Notes · <title>` opens in Notes. The app provides it, as it
 * knows the notes; without it a source is only shown.
 */
export const ClaimSources = createContext<((source: string, words: string) => { label: string; open: () => void } | null) | null>(null);

/** Draws what words stand for, where something else than words belongs there: a notebook's equations. */
export const WordsAs = createContext<((text: string) => ReactNode) | null>(null);
function Words({ text }: { text: string }) { return useContext(WordsAs)?.(text) ?? text; }

function Cite({ n, title, site, url }: { n: number; title: string; site: string; url: string }) {
  return (
    <sup className="cite-wrap">
      <a className="cite" href={url} aria-label={`Source ${n}: ${title}, ${site}`} onClick={(event) => { event.preventDefault(); openLink(url); }}>
        {n}
        <span className="cite-card" aria-hidden="true"><span className="cite-card-title">{title}</span><span className="cite-card-site">{site}</span></span>
      </a>
    </sup>
  );
}

/** A fact with where it came from: underlined by how sure it is, the source a click away. */
function Claim({ tier, source: given, words, children }: { tier: 'yours' | 'web' | 'unsure'; source: string; words: string; children: ReactNode }) {
  const source = readableSource(given);
  const [open, setOpen] = useState(false);
  const checks = useContext(ClaimChecks);
  const cite = useContext(Citations)?.(given) ?? null;
  const place = useContext(ClaimSources)?.(given, words) ?? null;
  const key = claimKey(words, given);
  const checked = tier === 'unsure' && (checks?.checked.has(key) ?? false);
  const shown = checked ? 'Checked by you' : TIERS[tier].name;
  return (
    <span className="claim-wrap">
      {/* A span, not a button: a button is drawn as one box, so a long fact would leave the line and stand on its own. */}
      <span role="button" tabIndex={0} className="claim" data-tier={checked ? 'checked' : tier} aria-expanded={open} aria-label={`${words} — ${shown}${source ? `: ${source}` : ''}`} onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((o) => !o); } }}>{children}</span>
      {open && (
        <span className="claim-card" role="note">
          <b>{shown}</b>
          {source && <span>{source}</span>}
          {!checked && <span className="claim-note">{TIERS[tier].note}</span>}
          {place && <button type="button" className="btn claim-open" onClick={() => { setOpen(false); place.open(); }}>{place.label}</button>}
          {tier === 'unsure' && !checked && checks && <button type="button" className="btn" onClick={() => { checks.check(key); setOpen(false); }}>I checked this</button>}
        </span>
      )}
      {tier === 'web' && cite && <Cite {...cite} />}
    </span>
  );
}

function inline(nodes: Inline[], key = ''): ReactNode[] {
  return nodes.map((node, i) => {
    const k = `${key}${i}`;
    switch (node.kind) {
      case 'text': return <Words key={k} text={node.text} />;
      case 'code': return <code key={k}>{node.text}</code>;
      case 'strong': return <strong key={k}>{inline(node.children, `${k}.`)}</strong>;
      case 'em': return <em key={k}>{inline(node.children, `${k}.`)}</em>;
      case 'mark': return <mark key={k}>{inline(node.children, `${k}.`)}</mark>;
      case 'claim': return <Claim key={k} tier={node.tier} source={node.source} words={plainText(node.children)}>{inline(node.children, `${k}.`)}</Claim>;
      case 'link':
        return (
          <a key={k} href={node.href} title={node.href} onClick={(event) => { event.preventDefault(); openLink(node.href); }}>
            {inline(node.children, `${k}.`)}
          </a>
        );
    }
  });
}

function block(node: Block, i: number): ReactNode {
  switch (node.kind) {
    case 'paragraph': return <p key={i}>{inline(node.children)}</p>;
    case 'heading': {
      const Tag = (['h3', 'h4', 'h5'] as const)[node.level - 1]!;
      return <Tag key={i}>{inline(node.children)}</Tag>;
    }
    case 'list': {
      const items = node.items.map((item, j) => {
        const done = node.checks?.[j];
        if (done === undefined || done === null) return <li key={j}>{inline(item)}</li>;
        // A to-do in a reply reads as one; ticking it belongs in Tasks, so the box is for showing only.
        return <li key={j} data-task={done ? 'done' : 'open'}><input type="checkbox" checked={done} disabled aria-label={done ? 'Done' : 'Not done'} />{' '}{inline(item)}</li>;
      });
      const tasks = node.checks !== undefined;
      return node.ordered ? <ol key={i} start={node.start === 1 ? undefined : node.start}>{items}</ol> : <ul key={i} data-tasks={tasks || undefined}>{items}</ul>;
    }
    case 'quote': return <blockquote key={i}>{inline(node.children)}</blockquote>;
    case 'code': {
      // Analyse mode's charts: a finished `chart` block that reads as one is drawn; anything else stays code.
      const chart = node.lang === 'chart' && !node.open ? parseReplyChart(node.text) : null;
      if (chart) return <figure key={i} className="md-chart"><figcaption>{chart.title}</figcaption><Chart label={chart.title} kind={chart.kind} categories={chart.categories} series={chart.series} height={180} /></figure>;
      return <pre key={i} data-lang={node.lang || undefined}><code>{node.text}</code></pre>;
    }
    case 'table':
      // Wide tables scroll inside their own box, so the reply around them keeps its width.
      return (
        <div key={i} className="md-table" role="region" aria-label="Table" tabIndex={0}>
          <table>
            <thead><tr>{node.head.map((cell, j) => <th key={j} scope="col" style={node.align[j] ? { textAlign: node.align[j]! } : undefined}>{inline(cell)}</th>)}</tr></thead>
            <tbody>{node.rows.map((row, r) => <tr key={r}>{row.map((cell, j) => <td key={j} style={node.align[j] ? { textAlign: node.align[j]! } : undefined}>{inline(cell)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    case 'rule': return <hr key={i} />;
  }
}

/** A reply from the agent, with its Markdown shown as formatting. */
export function RichText({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <>{blocks.map(block)}</>;
}
