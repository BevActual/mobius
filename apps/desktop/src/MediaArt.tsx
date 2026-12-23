/**
 * A cover for something that has none of its own: colors and a shape picked by its name, always the same for the same
 * name, with the name set on it as a printed jacket has it. Used by Media's shelves, player and Now Playing.
 */
const INKS: readonly (readonly [string, string, string])[] = [
  ['#16324f', '#e2725b', '#f6c28b'], ['#2b1d4e', '#c65d7b', '#f3b27a'], ['#0d3b45', '#4fa3a5', '#d9e8d0'], ['#4a1236', '#d9583b', '#f7b267'],
  ['#143a2c', '#5f9e6e', '#dfe3a5'], ['#22243f', '#7a6fb0', '#e3b8c4'], ['#3a1f14', '#b9693c', '#ecc58f'], ['#0f2a5c', '#3f7fd0', '#bfe0ec'],
];

/** A steady number for a name (FNV-1a). */
export function nameNumber(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

export function MediaArt({ name, by }: { name: string; by?: string | undefined }) {
  const n = nameNumber(name);
  const [dark, mid, light] = INKS[n % INKS.length]!;
  const shape = (n >>> 5) % 5;
  const at = 22 + ((n >>> 9) % 56);
  return (
    <span className="media-art" style={{ background: `linear-gradient(${150 + ((n >>> 13) % 50)}deg, ${mid}, ${dark} 82%)` }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {shape === 0 && <><circle cx={at} cy="34" r="17" fill={light} /><path d="M-60 58q28-9 55 0t55 0 55 0 55 0v60h-220z" fill={dark} opacity="0.55" /><path d="M-60 70q28-8 55 0t55 0 55 0 55 0v50h-220z" fill={dark} opacity="0.7" /></>}
        {shape === 1 && [46, 35, 24, 13].map((r, i) => <circle key={r} cx={at} cy="62" r={r} fill="none" stroke={light} strokeWidth="5" opacity={0.25 + i * 0.2} />)}
        {shape === 2 && <g transform={`rotate(-32 50 50)`}>{[-10, 14, 32, 45].map((y, i) => <rect key={y} x="-80" y={y} width="260" height={16 - i * 3.5} fill={light} opacity={0.75 - i * 0.16} />)}</g>}
        {shape === 3 && <><path d={`M${at - 62} 100 L${at} 26 L${at + 62} 100z`} fill={light} opacity="0.8" /><path d={`M${at - 90} 100 L${at - 34} 48 L${at + 20} 100z`} fill={mid} opacity="0.9" /><path d={`M${at - 8} 100 L${at + 46} 56 L${at + 100} 100z`} fill={dark} opacity="0.6" /></>}
        {shape === 4 && <><circle cx={at} cy="40" r="26" fill={light} opacity="0.85" /><circle cx={at + 15} cy="34" r="26" fill={mid} opacity="0.8" /></>}
      </svg>
      <span className="media-art-words"><b>{name}</b>{by && <span>{by}</span>}</span>
    </span>
  );
}
