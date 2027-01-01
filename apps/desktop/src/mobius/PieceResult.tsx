import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useResultSlot } from '../common/basics/PanelSlots';
import { PIECE_APP, pieceKey, pieceName, type OpenPiece } from '../common/between/pieces';
import { Button } from '../ui/Button';

/**
 * A piece in the Mobius panel's Result slot (docs/design/pieces.md, card size): when the window has no room for a piece
 * beside the page, the one Mobius brought is drawn under its reply instead, live, as it would be in the dock. Its own
 * Keep or Discard (a draft's, a day's suggestion) are in it. Its header opens it in its app, as a piece's header does;
 * its foot puts it away or moves it beside the page, which makes it the person's.
 */
export function PieceResults({ pieces, body, onOpen, onBeside, onPutAway }: {
  pieces: readonly OpenPiece[];
  body: (p: OpenPiece) => ReactNode;
  onOpen: (p: OpenPiece) => void;
  onBeside: (p: OpenPiece) => void;
  onPutAway: (p: OpenPiece) => void;
}) {
  const slot = useResultSlot();
  if (!slot || pieces.length === 0) return null;
  return createPortal(
    <>
      {pieces.map((p) => {
        const from = PIECE_APP[p.kind].name;
        const name = pieceName(p);
        return (
          <section key={pieceKey(p)} className="result piece-result" aria-label={`${name}, from ${from}`} data-piece={pieceKey(p)}>
            <div className="piece-result-head">
              <h3 className="result-title">{name}<span className="piece-result-from"> · {from}</span></h3>
              <button type="button" className="piece-result-open" title={`Open ${name} in ${from}`} onClick={() => onOpen(p)}>Open in {from}</button>
            </div>
            <div className="result-body piece-result-body">{body(p)}</div>
            <div className="result-buttons">
              <Button kind="quiet" onClick={() => onPutAway(p)}>Put away</Button>
              <Button kind="quiet" className="result-keep" onClick={() => onBeside(p)} title={`Keep ${name} beside the page`}>Show beside</Button>
            </div>
          </section>
        );
      })}
    </>,
    slot,
  );
}
