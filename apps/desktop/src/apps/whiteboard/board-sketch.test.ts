import { describe, expect, it } from 'vitest';
import { addSketch, readSketch } from './board-sketch';
import { addNotes, notesIn, MOST_NOTES } from './board-lines';
import type { Board } from './board-format';

const empty = (): Board => ({ version: 1, items: [] });
const two = (): Board => ({ version: 1, items: [
  { id: 's1', type: 'sticky', x: 0, y: 0, w: 180, h: 180, color: 'yellow', text: 'A' },
  { id: 's2', type: 'sticky', x: 400, y: 0, w: 180, h: 180, color: 'yellow', text: 'B' },
] });
/** A hand's path through corners, wobbling by a few units, that stops a little short of where it began. */
function hand(corners: [number, number][], wobble = 4, short = 0.03): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 1; i < corners.length; i++) for (let k = 0; k < 24; k++) {
    if (i === corners.length - 1 && k / 24 > 1 - short * 4) break;
    const [ax, ay] = corners[i - 1]!, [bx, by] = corners[i]!, n = out.length;
    out.push([ax + ((bx - ax) * k) / 24 + Math.sin(n * 1.7) * wobble, ay + ((by - ay) * k) / 24 + Math.cos(n * 2.3) * wobble]);
  }
  return out;
}
const oval = (cx: number, cy: number, rx: number, ry: number, from = 0): [number, number][] => Array.from({ length: 60 }, (_, i) => [cx + rx * Math.cos(from + (i / 61) * 2 * Math.PI) + Math.sin(i * 1.9) * 3, cy + ry * Math.sin(from + (i / 61) * 2 * Math.PI) + Math.cos(i) * 3]);

describe('a sketch turned into the real thing', () => {
  it('reads a rough box, oval and diamond, wherever the stroke began', () => {
    expect(readSketch(empty(), hand([[0, 0], [200, 4], [198, 110], [3, 112], [0, 0]]))).toMatchObject({ kind: 'shape', shape: 'rect' });
    expect(readSketch(empty(), hand([[100, 0], [200, 2], [200, 110], [0, 112], [0, 0], [100, 0]]))).toMatchObject({ kind: 'shape', shape: 'rect' });
    for (const from of [0, 1, 2.5, 4]) expect(readSketch(empty(), oval(300, 300, 120, 70, from))).toMatchObject({ kind: 'shape', shape: 'ellipse' });
    expect(readSketch(empty(), hand([[100, 0], [200, 60], [100, 120], [0, 60], [100, 0]]))).toMatchObject({ kind: 'shape', shape: 'diamond' });
  });
  it('keeps the size it was drawn', () => {
    const s = readSketch(empty(), hand([[50, 60], [250, 60], [250, 160], [50, 160], [50, 60]], 0));
    expect(s).toMatchObject({ box: { x: 50, y: 60, w: 200, h: 100 } });
  });
  it('joins two things a line was drawn between, bent when the line was', () => {
    expect(readSketch(two(), hand([[185, 90], [395, 95]], 2, 0))).toEqual({ kind: 'arrow', from: 's1', to: 's2', bent: false });
    const bow = Array.from({ length: 30 }, (_, i): [number, number] => [170 + i * 8, 90 - Math.sin((i / 29) * Math.PI) * 90]);
    expect(readSketch(two(), bow)).toMatchObject({ kind: 'arrow', bent: true });
    const board = two();
    expect(addSketch(board, { kind: 'arrow', from: 's1', to: 's2', bent: true }, 'yellow')).toBe('a1');
    expect(board.items.at(-1)).toEqual({ id: 'a1', type: 'arrow', from: 's1', to: 's2', text: '', route: 'curve' });
  });
  it('makes a loop around notes a section that holds all of each', () => {
    const board = two();
    const s = readSketch(board, oval(290, 90, 330, 130))!;
    expect(s).toMatchObject({ kind: 'section', holds: 2 });
    if (s.kind !== 'section') return;
    expect(s.box.x).toBeLessThanOrEqual(-24);
    expect(s.box.y + s.box.h).toBeGreaterThanOrEqual(204);
    addSketch(board, s, 'green');
    expect(board.items[0]).toMatchObject({ type: 'section', color: 'green' });
  });
  it('straightens a line on its own, and leaves a dot, a scribble and a zigzag alone', () => {
    expect(readSketch(empty(), hand([[0, 0], [300, 40]], 2))).toMatchObject({ kind: 'line' });
    expect(readSketch(empty(), [[0, 0], [2, 1]])).toBeNull();
    expect(readSketch(empty(), hand([[0, 0], [60, 80], [120, 0], [180, 80], [240, 0]]))).toBeNull();
    expect(readSketch(empty(), hand([[0, 0], [200, 100], [0, 100], [200, 0], [100, 50], [0, 0]]))).toBeNull();
  });
});

describe('pasted words as notes', () => {
  it('makes a note of each line, without its bullet, number or box', () => {
    expect(notesIn('- One\n* Two\n\n3. Three\n- [ ] Four\n☐ Five\r\n• Six')).toEqual([{ title: null, notes: ['One', 'Two', 'Three', 'Four', 'Five', 'Six'] }]);
    expect(notesIn('Call Sam at 10:00')).toEqual([{ title: null, notes: ['Call Sam at 10:00'] }]);
    expect(notesIn(' \n')).toEqual([]);
  });
  it('makes a section of each heading and of each column of cells', () => {
    expect(notesIn('# Went well\n- Food\n- Talks\n\nTo improve:\n- Wifi')).toEqual([{ title: 'Went well', notes: ['Food', 'Talks'] }, { title: 'To improve', notes: ['Wifi'] }]);
    expect(notesIn('To do\tDone\nTea\tCake\nMilk\t')).toEqual([{ title: 'To do', notes: ['Tea', 'Milk'] }, { title: 'Done', notes: ['Cake'] }]);
  });
  it('lays them out clear of what is there, each in its section, and stops at the most it makes', () => {
    const board = two();
    const { ids, box } = addNotes(board, notesIn('# A\n- 1\n- 2\n- 3\n# B\n- 4'), { x: 200, y: 90 }, 'yellow');
    expect(ids).toHaveLength(4);
    expect(box.x).toBeGreaterThan(580);
    const sections = board.items.filter((x) => x.type === 'section');
    expect(sections.map((s) => s.text)).toEqual(['A', 'B']);
    expect(new Set(board.items.map((x) => x.id)).size).toBe(board.items.length);
    for (const id of ids) {
      const n = board.items.find((x) => x.id === id)!;
      expect(n.type === 'sticky' && sections.some((s) => n.x > s.x && n.y > s.y && n.x + n.w < s.x + s.w && n.y + n.h < s.y + s.h)).toBe(true);
    }
    const many = addNotes(empty(), notesIn(Array.from({ length: MOST_NOTES + 5 }, (_, i) => `n${i}`).join('\n')), { x: 0, y: 0 }, 'yellow');
    expect(many.ids).toHaveLength(MOST_NOTES);
    expect(many.left).toBe(5);
  });
});
