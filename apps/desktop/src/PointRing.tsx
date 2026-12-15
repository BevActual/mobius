import { useEffect, useState } from 'react';
import { findPointable } from './point-at';

/** How long the ring stays, unless the person starts working first. */
const HOLD_MS = 6000;

interface Ring { left: number; top: number; width: number; height: number; label: string; n: number }

/**
 * A ring in Mobius's colour round what Mobius points at (show.point), with its few words beside it. It changes nothing,
 * fades after a few seconds, and goes at once when the person clicks or types. Only for the conversation open here.
 */
export function PointRing({ conversation }: { conversation: string }) {
  const [ring, setRing] = useState<Ring | null>(null);
  useEffect(() => window.mobius.pieces?.onPoint?.((p) => {
    if (p.conversation !== conversation) return;
    const el = findPointable(document, p.what);
    if (!el) return;
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    setRing((was) => ({ left: r.left, top: r.top, width: r.width, height: r.height, label: p.label || p.what, n: (was?.n ?? 0) + 1 }));
  }), [conversation]);
  useEffect(() => {
    if (!ring) return;
    const gone = () => setRing(null);
    const timer = setTimeout(gone, HOLD_MS);
    window.addEventListener('pointerdown', gone, true);
    window.addEventListener('keydown', gone, true);
    return () => { clearTimeout(timer); window.removeEventListener('pointerdown', gone, true); window.removeEventListener('keydown', gone, true); };
  }, [ring]);
  if (!ring) return null;
  const pad = 6;
  return (
    <div className="point-ring" role="status" aria-live="polite" data-testid="point-ring"
      style={{ left: ring.left - pad, top: ring.top - pad, width: ring.width + pad * 2, height: ring.height + pad * 2 }}>
      <span className="point-ring-label">{ring.label}</span>
    </div>
  );
}
