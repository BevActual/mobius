import type { ReactNode } from 'react';

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/;
const inline = (text: string): ReactNode[] => text.split(INLINE).map((p, i) => {
  if (p.startsWith('**') && p.endsWith('**') && p.length > 4) return <strong key={i}>{p.slice(2, -2)}</strong>;
  if (p.startsWith('`') && p.endsWith('`') && p.length > 2) return <code key={i}>{p.slice(1, -1)}</code>;
  // A link's words only: what is behind it is on the computer.
  const link = /^\[([^\]]+)\]\([^)\s]+\)$/.exec(p);
  return link ? link[1] : p;
});

/** What Mobius wrote, with its paragraphs, lists and bold. Built as elements, so nothing in it can be markup. */
export function Words({ text }: { text: string }) {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter((b) => b.trim());
  return blocks.map((b, i) => {
    const lines = b.split('\n').filter((l) => l.trim());
    if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''))}</li>)}</ul>;
    return <p key={i}>{lines.map((l, j) => { const h = /^#{1,6}\s+(.*)$/.exec(l); return <span key={j}>{j > 0 && <br />}{h ? <strong>{h[1]}</strong> : inline(l)}</span>; })}</p>;
  });
}
