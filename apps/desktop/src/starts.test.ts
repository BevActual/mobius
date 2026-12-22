import { describe, expect, it } from 'vitest';
import { DECK_STARTS, DOC_STARTS, NOTE_STARTS, SHEET_STARTS, TASK_STARTS, freeName, previewLines, workedOut } from './starts';
import { parseDeck, parseTheme } from './slides-format';

describe('what a first one can start from', () => {
  it('has three of each, named apart, a page starting with its own title', () => {
    for (const all of [DOC_STARTS, DECK_STARTS, NOTE_STARTS, SHEET_STARTS, TASK_STARTS]) expect(new Set(all.map((s) => s.name)).size).toBe(3);
    for (const s of [...DOC_STARTS, ...NOTE_STARTS]) expect(s.content.startsWith(`# ${s.title}\n`)).toBe(true);
  });

  it('makes decks Slides reads whole: every slide has words, and the boxes are its own', () => {
    for (const s of DECK_STARTS) {
      const slides = parseDeck(s.content);
      expect(slides.length).toBeGreaterThanOrEqual(5);
      expect(slides.every((x) => x.title.trim() || x.kicker.trim())).toBe(true);
      expect(slides.flatMap((x) => x.boxes)).toHaveLength((s.content.match(/<!-- box:/g) ?? []).length);
    }
    expect(parseTheme(DECK_STARTS[0]!.content).palette).toBe('ocean');
  });

  it('makes sheets whose rows are one width and whose styles land on cells', () => {
    for (const s of SHEET_STARTS) {
      expect(new Set(s.cells.map((r) => r.length)).size).toBe(1);
      for (const at of Object.keys(s.styles)) {
        const [, col, row] = /^([A-Z])(\d+)$/.exec(at)!;
        expect(s.cells[Number(row) - 1]?.[col!.charCodeAt(0) - 65], `${s.name} ${at}`).toBeDefined();
      }
    }
  });

  it('gives a name nothing has yet', () => {
    expect(freeName('Project', [])).toBe('Project');
    expect(freeName('Project', [{ name: 'project' }, { name: 'Project 2' }])).toBe('Project 3');
  });

  it('draws a page from its first lines', () => {
    expect(previewLines('# Plan\n\n**Goal:** ship\n\n## Do\n- [ ] One (flagged)\n- \n1. Two\n| A | B |\n| --- | --- |\n')).toEqual([
      { kind: 'title', words: 'Plan' }, { kind: 'text', words: 'Goal: ship' }, { kind: 'heading', words: 'Do' }, { kind: 'check', words: 'One' },
      { kind: 'point', words: '' }, { kind: 'point', words: 'Two' }, { kind: 'row', words: 'A   B' },
    ]);
  });

  it('draws each workbook with its sums worked out', () => {
    const last = (id: string) => workedOut(SHEET_STARTS.find((s) => s.id === id)!.cells).at(-1);
    expect(last('budget')).toEqual(['Total', '2,320', '2,190', '130']);
    expect(last('plan')).toEqual(['Total days', '', '', '14', '2']);
    expect(last('invoice')).toEqual(['', '', 'To pay', '220']);
    for (const s of SHEET_STARTS) for (const cell of workedOut(s.cells).flat()) expect(cell).not.toMatch(/^=|NaN/);
  });
});
