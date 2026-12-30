import { useState, type ReactNode } from 'react';

const FIRST = 3;

/** Rows that fold after the first few. One row over is shown: a button that hides a single row saves nothing. */
export function Few({ label, rows, first = FIRST, keep = -1 }: { label: string; rows: readonly ReactNode[]; first?: number; /** A row that must not fold away. */ keep?: number }) {
  const [all, setAll] = useState(false);
  const folds = rows.length > first + 1;
  return (
    <>
      <ul className="dk-rows" data-all={(folds && all) || undefined}>{folds && !all ? rows.filter((_, i) => i < first || i === keep) : rows}</ul>
      {folds && <button type="button" className="dk-quiet" aria-expanded={all} aria-label={all ? `Show fewer in ${label}` : `Show ${rows.length - first - (keep >= first ? 1 : 0)} more in ${label}`} onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show ${rows.length - first - (keep >= first ? 1 : 0)} more`}</button>}
    </>
  );
}
