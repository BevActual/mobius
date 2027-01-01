import { useState, type CSSProperties, type MouseEvent } from 'react';

interface Press { x: number; y: number; at: number }
/** Where and when the mouse was last pressed, anywhere in the window. */
let lastPress: Press | null = null;
if (typeof window !== 'undefined') window.addEventListener('pointerdown', (e) => { lastPress = { x: e.clientX, y: e.clientY, at: performance.now() }; }, true);

/** How long, and how near, a press still belongs to the ones that brought the line up. */
const SAME_MS = 1500;
const SAME_PX = 12;
/** One more quick press on Send lands on whatever took its place: a press in the same spot, just after, is not for Undo. */
export const sameAgain = (before: Press | null, now: Press): boolean =>
  before !== null && now.at - before.at < SAME_MS && Math.hypot(now.x - before.x, now.y - before.y) < SAME_PX;

/**
 * The one way an app offers to take back what just happened: "Deleted “Groceries”  Undo  ×".
 *
 * It sits bottom-centre of the app's page (the nearest positioned box), is opaque, and never takes focus, so the person
 * stays where they were and Ctrl+Z there still works. Undo and × are ordinary buttons, reachable with Tab. Screen readers
 * hear the line once, as a status.
 */
export function UndoToast({ text, onOpen, openLabel = 'Open', onUndo, onDismiss, undoLabel = 'Undo', progress }: {
  /** One line on what changed, such as `Deleted “Groceries”`. Long lines are cut with an ellipsis. */
  text: string;
  /** Goes to what was just made somewhere else (“3 tasks added to Inbox”): a quiet Open before Undo. */
  onOpen?: (() => void) | undefined;
  openLabel?: string;
  /** Leave out for a line with no action (a finished or failed job): it shows only the text and ×. */
  onUndo?: () => void;
  /** Left out for a question that has to be answered. */
  onDismiss?: () => void;
  /** The button's word, when "Undo" is not the right one (such as "Restore", "Cancel" or "Show in folder"). */
  undoLabel?: string;
  /** While something runs, 0 to 1: a mono percentage beside the text and a thin bar along the bottom edge. */
  progress?: number;
}) {
  const [before] = useState(() => lastPress);
  // A press from the keyboard (detail 0) is always meant.
  const meant = (run: () => void) => (e: MouseEvent) => { if (e.detail === 0 || !sameAgain(before, { x: e.clientX, y: e.clientY, at: performance.now() })) run(); };
  const share = progress === undefined ? undefined : Math.round(Math.min(1, Math.max(0, progress)) * 100);
  return (
    <div className="ui-undo" role="status" data-progress={share !== undefined || undefined}>
      <span className="ui-undo-text">{text}</span>
      {share !== undefined && (
        <>
          <span className="ui-undo-share" aria-hidden="true">{share}%</span>
          <span className="ui-undo-bar" role="progressbar" aria-label={text} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share} style={{ '--p': share / 100 } as CSSProperties} />
        </>
      )}
      {onOpen && <button type="button" className="ui-undo-btn ui-undo-open" onClick={meant(onOpen)}>{openLabel}</button>}
      {onUndo && <button type="button" className="ui-undo-btn" onClick={meant(onUndo)}>{undoLabel}</button>}
      {onDismiss && <button type="button" className="ui-undo-x" aria-label="Dismiss" onClick={meant(onDismiss)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>
      </button>}
    </div>
  );
}
