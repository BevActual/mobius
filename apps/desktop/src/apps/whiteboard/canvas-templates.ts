import { freshItemId, type Board, type BoardColor, type BoardItem } from './board-format';

/** Ready-made boards, as FigJam's and Miro's templates: each is laid out from (0, 0) and placed where it is asked for. */
export const CANVAS_TEMPLATES = [
  { id: 'kanban', name: 'Kanban', line: 'To do, Doing and Done, with a few cards' },
  { id: 'retro', name: 'Retrospective', line: 'What went well, what to change, what to try' },
  { id: 'mindmap', name: 'Mind map', line: 'A central idea with branches' },
  { id: 'flowchart', name: 'Flowchart', line: 'Start, steps, a decision and the end' },
  { id: 'week', name: 'Weekly plan', line: 'A section for each weekday' },
] as const;
export type CanvasTemplate = (typeof CANVAS_TEMPLATES)[number]['id'];

type Draft =
  | { key: string; type: 'section'; x: number; y: number; w: number; h: number; color: BoardColor; text: string }
  | { key: string; type: 'sticky'; x: number; y: number; color: BoardColor; text: string; w?: number; h?: number }
  | { key: string; type: 'shape'; shape: 'rect' | 'ellipse' | 'diamond'; x: number; y: number; w: number; h: number; color: BoardColor; text: string }
  | { key: string; type: 'text'; x: number; y: number; w: number; h: number; text: string; size: number }
  | { key: string; type: 'arrow'; from: string; to: string; text?: string };

function columns(titles: readonly [string, BoardColor][], cards: readonly (readonly string[])[], sticky: BoardColor): Draft[] {
  const out: Draft[] = [];
  titles.forEach(([title, color], i) => {
    const x = i * 440;
    out.push({ key: `c${i}`, type: 'section', x, y: 0, w: 400, h: 760, color, text: title });
    (cards[i] ?? []).forEach((text, n) => out.push({ key: `c${i}s${n}`, type: 'sticky', x: x + 30 + (n % 2) * 175, y: 70 + Math.floor(n / 2) * 175, w: 160, h: 160, color: sticky, text }));
  });
  return out;
}

function drafts(id: CanvasTemplate): Draft[] {
  if (id === 'kanban') return columns([['To do', 'grey'], ['Doing', 'blue'], ['Done', 'green']], [['First task', 'Second task', 'Third task'], ['In progress'], []], 'yellow');
  if (id === 'retro') return columns([['Went well', 'green'], ['To change', 'orange'], ['To try', 'purple']], [['Add a note'], ['Add a note'], ['Add a note']], 'yellow');
  if (id === 'week') return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((day, i): Draft => ({ key: `d${i}`, type: 'section', x: i * 320, y: 0, w: 290, h: 560, color: 'grey', text: day }));
  if (id === 'mindmap') {
    const branches = ['Idea one', 'Idea two', 'Idea three', 'Idea four', 'Idea five', 'Idea six'];
    const out: Draft[] = [{ key: 'core', type: 'shape', shape: 'ellipse', x: -130, y: -60, w: 260, h: 120, color: 'purple', text: 'Central idea' }];
    branches.forEach((text, i) => {
      const a = (i / branches.length) * Math.PI * 2 - Math.PI / 2;
      out.push({ key: `b${i}`, type: 'sticky', x: Math.round(Math.cos(a) * 380 - 80), y: Math.round(Math.sin(a) * 280 - 80), w: 160, h: 160, color: (['yellow', 'pink', 'blue', 'green', 'orange', 'purple'] as const)[i]!, text });
      out.push({ key: `l${i}`, type: 'arrow', from: 'core', to: `b${i}` });
    });
    return out;
  }
  return [
    { key: 'start', type: 'shape', shape: 'ellipse', x: 0, y: 0, w: 200, h: 90, color: 'green', text: 'Start' },
    { key: 'step1', type: 'shape', shape: 'rect', x: 0, y: 170, w: 200, h: 100, color: 'white', text: 'First step' },
    { key: 'ask', type: 'shape', shape: 'diamond', x: -10, y: 350, w: 220, h: 150, color: 'yellow', text: 'Is it done?' },
    { key: 'again', type: 'shape', shape: 'rect', x: 320, y: 375, w: 200, h: 100, color: 'white', text: 'Try again' },
    { key: 'end', type: 'shape', shape: 'ellipse', x: 0, y: 580, w: 200, h: 90, color: 'pink', text: 'End' },
    { key: 'a1', type: 'arrow', from: 'start', to: 'step1' },
    { key: 'a2', type: 'arrow', from: 'step1', to: 'ask' },
    { key: 'a3', type: 'arrow', from: 'ask', to: 'end', text: 'Yes' },
    { key: 'a4', type: 'arrow', from: 'ask', to: 'again', text: 'No' },
    { key: 'a5', type: 'arrow', from: 'again', to: 'step1' },
  ];
}

/** A template's items added to `board` with its top-left at `at` (or centred on it with `centred`), each with a fresh id. Gives their ids. */
export function addTemplate(board: Board, id: CanvasTemplate, at: { x: number; y: number }, centred = true): string[] {
  const list = drafts(id);
  const boxes = list.filter((d): d is Exclude<Draft, { type: 'arrow' }> => d.type !== 'arrow');
  const minX = Math.min(...boxes.map((d) => d.x)), minY = Math.min(...boxes.map((d) => d.y));
  const maxX = Math.max(...boxes.map((d) => d.x + (d.w ?? 180))), maxY = Math.max(...boxes.map((d) => d.y + (d.h ?? 180)));
  const dx = Math.round(at.x - (centred ? (minX + maxX) / 2 : minX)), dy = Math.round(at.y - (centred ? (minY + maxY) / 2 : minY));
  const ids = new Map<string, string>();
  const made: string[] = [];
  const push = (item: BoardItem) => { board.items.push(item); made.push(item.id); };
  // Sections first, so they sit behind what is placed on them.
  for (const d of [...boxes].sort((a, b) => (a.type === 'section' ? 0 : 1) - (b.type === 'section' ? 0 : 1))) {
    const id = freshItemId(board, d.type);
    ids.set(d.key, id);
    if (d.type === 'sticky') push({ id, type: 'sticky', x: d.x + dx, y: d.y + dy, w: d.w ?? 180, h: d.h ?? 180, color: d.color, text: d.text });
    else if (d.type === 'section') push({ id, type: 'section', x: d.x + dx, y: d.y + dy, w: d.w, h: d.h, color: d.color, text: d.text });
    else if (d.type === 'shape') push({ id, type: 'shape', shape: d.shape, x: d.x + dx, y: d.y + dy, w: d.w, h: d.h, color: d.color, text: d.text });
    else push({ id, type: 'text', x: d.x + dx, y: d.y + dy, w: d.w, h: d.h, text: d.text, size: d.size });
  }
  for (const d of list) {
    if (d.type !== 'arrow') continue;
    const from = ids.get(d.from), to = ids.get(d.to);
    if (from && to) push({ id: freshItemId(board, 'arrow'), type: 'arrow', from, to, text: d.text ?? '' });
  }
  return made;
}
