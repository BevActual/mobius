import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { isNotesFailure, type NumberHeld } from '@mobius/shared';
import { APP_ICONS } from '../../common/basics/Rail';
import { OPEN_SOURCE_EVENT, secondLookOn, targetOfSource, type Check } from '../../mobius/second-look';
import { AnchoredPopover } from '../../ui';
import { figureFile, figureName, figureNow, figureText, isChart, readFigure, type FigureFrom } from '../../common/between/notebook-figure';
import { chartNow } from '../../common/between/sheet-chart';
import { pictureLookText, readPictureLook } from '../../common/pages/doc-picture';
import { follow, fromsOf, keyOf, tellHeld, unlinked, type FromHere } from './doc-from';
import '../../common/work/change-once.css';
import './doc-from.css';

/** What a source is called: "Costs, row 4", "Pendulum". */
const nameOf = (h: NumberHeld | undefined, f: FromHere): string => (h?.source?.in === 'cell' ? `${h.source.title}, row ${h.source.row}` : h?.source && 'title' in h.source ? h.source.title : f.from.path.split('/').pop()!.replace(/\.\w+$/, ''));
const open = (h: NumberHeld | undefined) => { const target = h?.source ? targetOfSource(h.source) : null; if (target) window.dispatchEvent(new CustomEvent(OPEN_SOURCE_EVENT, { detail: target })); };

/** A picture on the page that a notebook drew, or a workbook's chart. */
interface FigureHere { pos: number; from: FigureFrom }
function figuresOf(editor: Editor): FigureHere[] {
  const out: FigureHere[] = [];
  editor.state.doc.descendants((node, pos) => { const from = node.type.name === 'image' ? readFigure(readPictureLook(node.attrs.look).from) : null; if (from) out.push({ pos, from }); });
  return out;
}
const wordOf = (from: FigureFrom): 'chart' | 'figure' => (isChart(from) ? 'chart' : 'figure');
const appOfFigure = (from: FigureFrom): 'sheets' | 'code' => (isChart(from) ? 'sheets' : 'code');
interface Redrawn { key: string; from: FigureFrom; png: string; print: string }
async function redrawnOf(editor: Editor): Promise<(Redrawn & { pos: number })[]> {
  const all = await Promise.all(figuresOf(editor).map(async ({ pos, from }) => { const now = await (isChart(from) ? chartNow(from) : figureNow(from)); return now && 'png' in now ? [{ key: figureText(from), pos, from, ...now }] : []; }));
  return all.flat();
}
/** Before it is shared: the figures its notebooks have drawn differently since, and its workbooks' charts whose numbers changed. */
export async function figureChecks(editor: Editor): Promise<Check[]> {
  if (!secondLookOn()) return [];
  return (await redrawnOf(editor).catch(() => [])).map((f) => ({ key: `figure:${f.key}`, app: appOfFigure(f.from), title: isChart(f.from) ? `A chart in ${figureName(f.from)} has changed` : `${figureName(f.from)} has drawn a figure again`, detail: 'This document still has the one from before.', words: '', text: '', figure: f.pos, fix: { do: 'show', label: 'Show me', done: 'Shown' } }));
}

/**
 * A document's linked numbers (doc-from.ts) held against their sheets and notebooks: when it opens, when one of those is
 * saved, and when the window comes back. What says something else now is offered; nothing changes until it is kept.
 */
export function DocFroms({ editor, path, text, viewing, onAttach, pressed, onPressed }: { editor: Editor; path: string; text: string; viewing: boolean; /** Puts a picture beside the document, and says how the page names it. */ onAttach?: ((file: File) => Promise<string | null>) | undefined; pressed: FromHere | null; onPressed: (here: FromHere | null) => void }) {
  const [held, setHeld] = useState<Map<string, NumberHeld>>(() => new Map());
  /** Offers put away: the number and what it would have become. Its source changing again asks again. */
  const [left, setLeft] = useState<ReadonlySet<string>>(() => new Set());
  const asked = useRef(0);
  const [redrawn, setRedrawn] = useState<Redrawn[]>([]);
  const look = useCallback(() => {
    const api = window.mobius.follow;
    if (!api || editor.isDestroyed) return;
    const all = fromsOf(editor.state.doc), mine = ++asked.current;
    void redrawnOf(editor).then((now) => { if (mine === asked.current) setRedrawn((had) => (had.map((f) => f.key + f.print).join() === now.map((f) => f.key + f.print).join() ? had : now)); }).catch(() => undefined);
    if (!all.length) { setHeld((h) => (h.size ? new Map() : h)); return; }
    void api.sources(all.map(({ from, text: said }) => ({ from, text: said }))).then((got) => {
      if (mine !== asked.current || isNotesFailure(got) || editor.isDestroyed) return;
      const next = new Map(all.map((f, i) => [keyOf(f), got.held[i] ?? {}]));
      setHeld((h) => (JSON.stringify([...h]) === JSON.stringify([...next]) ? h : next));
    }).catch(() => undefined);
  }, [editor]);
  useEffect(() => { setLeft(new Set()); }, [path]);
  // A moment after the page is filled, which may be after this is drawn, and after typing stops.
  useEffect(() => { const t = window.setTimeout(look, 300); return () => window.clearTimeout(t); }, [look, path, text]);
  useEffect(() => {
    let t = 0;
    const soon = () => { window.clearTimeout(t); t = window.setTimeout(look, 300); };
    const off = [window.mobius.sheets?.onChanged(soon), window.mobius.notebooks?.onChanged(soon)];
    window.addEventListener('focus', soon);
    return () => { window.clearTimeout(t); off.forEach((f) => f?.()); window.removeEventListener('focus', soon); };
  }, [look]);

  const moved = [...new Map(fromsOf(editor.state.doc).flatMap((f) => { const to = held.get(keyOf(f))?.to; return to ? [[keyOf(f), { here: f, to }] as const] : []; }))].map(([key, m]) => ({ key, ...m }));
  const offered = viewing ? [] : moved.filter((m) => !left.has(`${m.key}>${m.to}`));
  const shown = JSON.stringify(offered.map((m) => m.key));
  useEffect(() => {
    if (editor.isDestroyed) return;
    const on = new Set(JSON.parse(shown) as string[]);
    editor.view.dispatch(tellHeld(editor.state, new Map([...held].map(([key, h]) => [key, h.to && !on.has(key) ? { ...h, to: '' } : h]))));
  }, [editor, held, shown]);

  /** Every place that says it, since the same number may stand in the text and in a table. */
  const keep = (these: readonly { key: string; to: string }[]) => {
    const all = fromsOf(editor.state.doc).flatMap((here) => { const m = these.find((t) => t.key === keyOf(here)); return m ? [{ here, to: m.to }] : []; });
    if (all.length) editor.view.dispatch(follow(editor.state, all));
  };
  const leave = (these: readonly { key: string; to: string }[]) => setLeft((l) => new Set([...l, ...these.map((t) => `${t.key}>${t.to}`)]));
  const show = (here: FromHere) => {
    const at = editor.view.domAtPos(here.pos).node;
    (at instanceof Element ? at : at.parentElement)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const figures = viewing || !onAttach ? [] : redrawn.filter((f) => !left.has(`${f.key}>${f.print}`));
  const leaveFigures = (these: readonly Redrawn[]) => setLeft((l) => new Set([...l, ...these.map((f) => `${f.key}>${f.print}`)]));
  /** The new drawing in the old one's place, with its size and side. The old file stays, for Ctrl+Z and earlier versions. */
  const keepFigures = async (these: readonly Redrawn[]) => {
    for (const f of these) {
      const src = await onAttach?.(await figureFile(f.png, figureName(f.from))).catch(() => null);
      if (!src || editor.isDestroyed) { setProblem(`The new ${wordOf(f.from)} could not be put in.`); return; }
      const { tr } = editor.state;
      for (const here of figuresOf(editor)) if (figureText(here.from) === f.key) {
        tr.setNodeAttribute(here.pos, 'src', src);
        tr.setNodeAttribute(here.pos, 'look', pictureLookText({ ...readPictureLook(editor.state.doc.nodeAt(here.pos)?.attrs.look), from: figureText({ ...f.from, print: f.print }) }));
      }
      editor.view.dispatch(tr);
    }
    setProblem(null);
  };
  const [problem, setProblem] = useState<string | null>(null);
  const changed = offered.length + figures.length;
  const drawn = figures.every((f) => isChart(f.from)) ? 'chart' : figures.some((f) => isChart(f.from)) ? 'picture' : 'figure';
  const title = changed === 1 ? (figures.length ? `A ${drawn} changed` : 'A number changed') : !figures.length ? `${changed} numbers changed` : !offered.length ? `${changed} ${drawn}s changed` : `${changed} things changed`;
  const at = pressed && fromsOf(editor.state.doc).find((f) => f.pos === pressed.pos);
  const now = at ? held.get(keyOf(at)) : undefined;

  return (<>
    {changed > 0 && !at && createPortal(
      <div className="once-card doc-froms" data-once role="dialog" aria-label="What changed since" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); leave(offered); leaveFigures(figures); editor.commands.focus(undefined, { scrollIntoView: false }); } }}>
        <h2>{title}</h2>
        <ul role="list">
          {offered.map((m) => (
            <li key={m.key} className="doc-froms-row">
              <button type="button" className="once-row" title="Show it on the page" onClick={() => show(m.here)}>
                <span className="hub-icon with-tile once-tile" data-app={m.here.from.at ? 'sheets' : 'code'} aria-hidden="true"><svg viewBox="0 0 20 20">{APP_ICONS[m.here.from.at ? 'sheets' : 'code']}</svg></span>
                <span className="once-words"><b>{nameOf(held.get(m.key), m.here)}</b><span className="once-swap"><s>{m.here.text}</s> <b>{m.to}</b></span></span>
              </button>
              {changed > 1 && <span className="doc-froms-acts">
                <button type="button" className="review-btn" aria-label={`Discard ${m.to}`} onClick={() => leave([m])}>Discard</button>
                <button type="button" className="review-btn" aria-label={`Keep ${m.to}`} onClick={() => keep([m])}>Keep</button>
              </span>}
            </li>
          ))}
          {figures.map((f) => (
            <li key={f.key} className="doc-froms-row">
              <button type="button" className="once-row" title="Show it on the page" onClick={() => { const here = figuresOf(editor).find((x) => figureText(x.from) === f.key), el = here && editor.view.nodeDOM(here.pos); if (el instanceof Element) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }}>
                <span className="hub-icon with-tile once-tile" data-app={appOfFigure(f.from)} aria-hidden="true"><svg viewBox="0 0 20 20">{APP_ICONS[appOfFigure(f.from)]}</svg></span>
                <span className="once-words"><b>{figureName(f.from)}</b><span className="once-line">{isChart(f.from) ? 'Its numbers changed' : 'Drawn again'}</span><img className="doc-froms-figure" alt={`The new ${wordOf(f.from)}`} src={`data:image/png;base64,${f.png}`} /></span>
              </button>
              {changed > 1 && <span className="doc-froms-acts">
                <button type="button" className="review-btn" aria-label={`Discard the new ${wordOf(f.from)}`} onClick={() => leaveFigures([f])}>Discard</button>
                <button type="button" className="review-btn" aria-label={`Keep the new ${wordOf(f.from)}`} onClick={() => void keepFigures([f])}>Keep</button>
              </span>}
            </li>
          ))}
        </ul>
        {problem && <p className="review-problem" role="alert">{problem}</p>}
        <div className="once-foot">
          <span />
          <button type="button" className="review-btn" onClick={() => { leave(offered); leaveFigures(figures); }}>{changed === 1 ? 'Discard' : 'Discard all'}</button>
          <button type="button" className="review-btn" data-kind="keep" onClick={() => { keep(offered); void keepFigures(figures); }}>{changed === 1 ? 'Keep' : 'Keep all'}</button>
        </div>
      </div>, document.body)}
    {at && (
      <AnchoredPopover label="Where this number comes from" className="doc-cite-card" onClose={() => { onPressed(null); editor.commands.focus(undefined, { scrollIntoView: false }); }}
        where={() => { const a = editor.view.coordsAtPos(at.pos), b = editor.view.coordsAtPos(at.end); return DOMRect.fromRect({ x: a.left, y: a.top, width: Math.max(0, b.left - a.left), height: a.bottom - a.top }); }}>
        <section className="doc-cited" aria-label={nameOf(now, at)}>
          <h3>From {nameOf(now, at)}</h3>
          <p>{!now ? 'Looking…' : now.gone ? 'It isn’t there any more, so this number no longer keeps up.' : now.to ? `It says ${now.to} there now.` : 'It’s the same there now. If it changes, you’ll be asked here.'}</p>
          <div className="doc-cited-acts">
            {now?.source && <button type="button" onClick={() => { onPressed(null); open(now); }}>Open {at.from.at ? 'the sheet' : 'the notebook'}</button>}
            {!viewing && now?.to && <button type="button" onClick={() => { keep([{ key: keyOf(at), to: now.to! }]); onPressed(null); }}>Change to {now.to}</button>}
            {!viewing && <button type="button" onClick={() => { editor.view.dispatch(unlinked(editor.state, at)); onPressed(null); }}>Make it plain text</button>}
          </div>
        </section>
      </AnchoredPopover>
    )}
  </>);
}
