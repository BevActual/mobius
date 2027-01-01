import type { CSSProperties, InputHTMLAttributes } from 'react';

/** Video's slider: the browser's own, so it works with the keyboard and a field alike, drawn as the shared one is. */
export function VideoRange({ origin, tint, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'style'> & {
  /** Where the filled part starts: zero when the range crosses it, else its lowest value. */
  origin?: number;
  /** What its ends do, as colors along the track. */
  tint?: string | undefined;
}) {
  const lo = Number(props.min ?? 0), hi = Number(props.max ?? 100), share = (v: number) => Math.min(1, Math.max(0, (v - lo) / Math.max(1e-6, hi - lo)));
  const a = share(Number(props.value ?? lo)), b = share(origin ?? (lo < 0 && hi > 0 ? 0 : lo));
  return <input {...props} type="range" className="ui-track" data-tinted={tint ? true : undefined} style={{ '--from': Math.min(a, b), '--to': Math.max(a, b), ...(tint ? { '--tinted': tint } : {}) } as CSSProperties} />;
}
