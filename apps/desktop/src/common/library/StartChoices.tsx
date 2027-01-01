import type { ReactNode } from 'react';
import { previewLines, workedOut } from './starts';

/** One thing to start from: its name, and a small picture of what it makes. */
export interface Start { id: string; name: string; preview: ReactNode; run: () => void }

/** What a new one can start from, as a row of small pictures: a click makes it and opens it. */
export function Starts({ starts, label = 'Start from' }: { starts: readonly Start[]; label?: string }) {
  return (
    <div className="starts" role="group" aria-label={label}>
      <p className="starts-label" aria-hidden="true">{label}</p>
      <div className="starts-row">
        {starts.map((s) => (
          <button key={s.id} type="button" className="starts-item" onClick={s.run}>
            <span className="starts-item-face" aria-hidden="true">{s.preview}</span>
            <span className="starts-item-name">{s.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** A page or list, small: its own first lines. */
export function PagePreview({ markdown, title }: { markdown: string; /** A list's name, which is not in its file. */ title?: string }) {
  return (
    <span className="starts-item-page">
      {title && <span data-kind="title">{title}</span>}
      {previewLines(markdown).map((l, i) => <span key={i} data-kind={l.kind}>{l.words || '\u00a0'}</span>)}
    </span>
  );
}

/** A sheet, small: its first cells, with its sums worked out. */
export function SheetPreview({ cells }: { cells: readonly (readonly string[])[] }) {
  return (
    <span className="starts-item-sheet">
      {workedOut(cells).slice(0, 8).map((r, i) => <span key={i} className="starts-item-sheet-row">{r.slice(0, 4).map((c, j) => <span key={j}>{i === 0 && j === 0 && c.length > 20 ? '' : c}</span>)}</span>)}
    </span>
  );
}

/** A deck, small: its first card, the answer under the question, or a line with its blank shown as one. */
export function CardPreview({ front, back }: { front: string; back?: string }) {
  return (
    <span className="starts-item-card">
      <span>{front.replace(/\{\{c\d+::[\s\S]*?\}\}/g, '……')}</span>
      {back && <span data-kind="back">{back}</span>}
    </span>
  );
}

/** A form, small: its first questions, each with the box or choices it is answered in. */
export function FormPreview({ title, questions }: { title: string; questions: readonly { title: string; choices?: readonly string[] }[] }) {
  return (
    <span className="starts-item-page starts-item-form">
      <span data-kind="title">{title}</span>
      {questions.slice(0, 3).map((q, i) => (
        <span key={i} data-kind="question"><span>{q.title}</span><span data-kind={q.choices?.length ? 'choices' : 'box'}>{q.choices?.slice(0, 2).join('     ')}</span></span>
      ))}
    </span>
  );
}

/** A small chart, for what a notebook draws. */
export function BarsPreview({ bars }: { bars: readonly number[] }) {
  return <span className="starts-item-bars">{bars.map((h, i) => <span key={i} style={{ height: `${h}%` }} />)}</span>;
}

/** A picture of a finished piece, filling the face. */
export function PicturePreview({ src }: { src: string }) {
  return <img className="starts-item-picture" alt="" src={src} />;
}

/** A picture kept as SVG text (a home's plan), whole. */
export function SvgPreview({ svg }: { svg: string }) {
  return <span className="starts-item-svg"><img alt="" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} /></span>;
}
