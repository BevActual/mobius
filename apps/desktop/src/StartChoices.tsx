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
