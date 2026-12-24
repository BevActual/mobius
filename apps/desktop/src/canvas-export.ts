import { BOARD_COLORS, SHAPE_OUTLINES, arrowPath, boardBounds, type Board } from './board-format';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Lines of text that fit a box `w` wide at `size`, roughly, as the board wraps them. */
function wrap(text: string, w: number, size: number): string[] {
  const per = Math.max(4, Math.floor(w / (size * 0.55)));
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      if (line && (line + ' ' + word).length > per) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    out.push(line);
  }
  return out;
}

/**
 * The board as an SVG drawing, for Export: everything on it, `pad` around, pictures inlined from `pictures`
 * (their `src` to a data: address; a missing one is drawn as a grey box). `within`: another board whose edges it is cut to,
 * so a board drawn as it grew stays still. Null for an empty board.
 */
export function boardSvg(board: Board, pictures: ReadonlyMap<string, string> = new Map(), pad = 40, within: Board = board): string | null {
  const b = boardBounds(within);
  if (!b) return null;
  const x0 = b.x - pad, y0 = b.y - pad, w = b.w + pad * 2, h = b.h + pad * 2;
  const parts: string[] = [];
  const text = (t: string, x: number, y: number, width: number, height: number, size: number, anchor: 'middle' | 'start', ink = '#1d1d1f', weight = 400) => {
    const lines = wrap(t, width - 16, size);
    const lh = size * 1.3;
    const top = anchor === 'middle' ? y + height / 2 - (lines.length * lh) / 2 + size : y + size + 8;
    const tx = anchor === 'middle' ? x + width / 2 : x + 8;
    return lines.map((l, i) => `<text x="${tx}" y="${Math.round(top + i * lh)}" font-size="${size}" font-weight="${weight}" fill="${ink}" text-anchor="${anchor}">${esc(l)}</text>`).join('');
  };
  const order = [...board.items].sort((a, b2) => (a.type === 'section' ? 0 : 1) - (b2.type === 'section' ? 0 : 1));
  for (const it of order) {
    if (it.type === 'section') {
      const c = BOARD_COLORS[it.color];
      parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="12" fill="${c.fill}" fill-opacity="0.35" stroke="${c.edge}"/>`);
      parts.push(text(it.text, it.x, it.y - 30, it.w, 28, 16, 'start', '#1d1d1f', 600));
    } else if (it.type === 'sticky') {
      const c = BOARD_COLORS[it.color];
      parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="4" fill="${c.fill}" stroke="${c.edge}"/>`, text(it.text, it.x, it.y, it.w, it.h, 16, 'start'));
    } else if (it.type === 'shape') {
      const c = BOARD_COLORS[it.color];
      const shape = it.shape === 'ellipse' ? `<ellipse cx="${it.x + it.w / 2}" cy="${it.y + it.h / 2}" rx="${it.w / 2}" ry="${it.h / 2}"`
        : SHAPE_OUTLINES[it.shape] ? `<path transform="translate(${it.x} ${it.y}) scale(${it.w / 100} ${it.h / 100})" vector-effect="non-scaling-stroke" d="${SHAPE_OUTLINES[it.shape]}"`
        : `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="${it.shape === 'pill' ? Math.min(it.w, it.h) / 2 : 8}"`;
      parts.push(`${shape} fill="${c.fill}" stroke="${c.edge}" stroke-width="1.5"/>`, text(it.text, it.x, it.y, it.w, it.h, 16, 'middle'));
    } else if (it.type === 'text') {
      parts.push(text(it.text, it.x - 8, it.y - 8, it.w + 16, it.h, it.size, 'start'));
    } else if (it.type === 'image') {
      const src = pictures.get(it.src);
      parts.push(src ? `<image href="${esc(src)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" preserveAspectRatio="xMidYMid meet"/>` : `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="#e8e8ed"/>`);
    } else if (it.type === 'ink') {
      parts.push(`<path d="${it.points.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ')}" fill="none" stroke="${BOARD_COLORS[it.color].edge}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`);
    } else if (it.type === 'arrow') {
      const e = arrowPath(board, it);
      if (!e) continue;
      const heads = it.heads ?? 'end';
      parts.push(`<path d="${e.d}" fill="none" stroke="#636366" stroke-width="2"${it.line === 'dashed' ? ' stroke-dasharray="8 6"' : ''}${heads !== 'none' ? ' marker-end="url(#h)"' : ''}${heads === 'both' ? ' marker-start="url(#h)"' : ''}/>`);
      if (it.text) parts.push(`<text x="${e.mid.x}" y="${e.mid.y - 6}" font-size="13" fill="#3a3a3c" text-anchor="middle">${esc(it.text)}</text>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w}" height="${h}" font-family="Inter, system-ui, sans-serif">`
    + `<defs><marker id="h" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#636366"/></marker></defs>`
    + `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#ffffff"/>${parts.join('')}</svg>`;
}
