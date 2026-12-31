import type { ReactNode } from 'react';
import { Icon } from './icons';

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

/** A note's own words: headings, lists, boxes to tick, pictures. Anything else in it shows as it was written. */
export function NoteWords({ text, onTick, picture }: { text: string; onTick: (line: number, words: string, done: boolean) => void; picture: (ref: string) => ReactNode }) {
  const out: ReactNode[] = [], lines = text.replace(/^---\n[^]*?\n---\n/, (m) => '\n'.repeat(m.split('\n').length - 1)).split('\n');
  let para: string[] = [], fence: string[] | null = null;
  const flush = (key: number) => { if (para.length) { out.push(<p key={`p${key}`}>{para.map((l, j) => <span key={j}>{j > 0 && <br />}{inline(l)}</span>)}</p>); para = []; } };
  lines.forEach((raw, i) => {
    const line = raw.replace(/\r$/, '');
    if (/^\s*(```|~~~)/.test(line)) { flush(i); if (fence) { out.push(<pre key={i}>{fence.join('\n')}</pre>); fence = null; } else fence = []; return; }
    if (fence) { fence.push(line); return; }
    if (!line.trim()) { flush(i); return; }
    const head = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line), item = /^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line), pic = /^\s*!\[[^\]]*\]\(<?([^)>]+?)>?(?:\s+"[^"]*")?\)\s*$/.exec(line);
    if (pic) { flush(i); if (!/^[a-z]+:/i.test(pic[1]!)) out.push(<div key={i} className="note-picture">{picture(pic[1]!)}</div>); return; }
    if (head) { flush(i); const H = head[1]!.length === 1 ? 'h1' : 'h2'; out.push(<H key={i}>{inline(head[2]!)}</H>); return; }
    if (item) {
      flush(i);
      const deep = { ['--in' as string]: Math.min(4, Math.floor(item[1]!.replace(/\t/g, '  ').length / 2)) };
      const done = item[3] !== undefined && item[3] !== ' ', words = item[4]!;
      out.push(item[3] === undefined ? <p key={i} className="item" style={deep}><i>{/\d/.test(item[2]!) ? item[2] : '•'}</i><span>{inline(words)}</span></p>
        : <button key={i} type="button" role="checkbox" aria-checked={done} className="box" style={deep} onClick={() => onTick(i, plain(words), !done)}><i>{done && <Icon name="check" size={15} />}</i><span>{inline(words)}</span></button>);
      return;
    }
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) { flush(i); out.push(<hr key={i} />); return; }
    if (/^\s*>/.test(line)) { flush(i); out.push(<blockquote key={i}>{inline(line.replace(/^\s*(?:>\s?)+/, ''))}</blockquote>); return; }
    para.push(line);
  });
  flush(lines.length);
  if (fence) out.push(<pre key="end">{(fence as string[]).join('\n')}</pre>);
  return <>{out}</>;
}
/** A line's words with nothing of its marks, as the computer knows a box by (note-ticks.ts, plainWords). */
export const plain = (md: string): string => md
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/<\/?[a-z][^>]*>/gi, '')
  .replace(/(?<!\\)(?:\*+|~~|==|`+|(?<!\w)_+|_+(?!\w))/g, '')
  .replace(/\\([\\`*_{}[\]()#+\-.!~=<>|$&])/g, '$1');
