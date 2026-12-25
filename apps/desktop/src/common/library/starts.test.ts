import { describe, expect, it } from 'vitest';
import { CARD_STARTS, DECK_STARTS, DOC_STARTS, NOTE_STARTS, SHEET_STARTS, TASK_STARTS, freeName, previewLines, workedOut } from './starts';
import { parseDeck, parseTheme } from '../../apps/slides/slides-format';
import { itemsOf, parseDeck as parseCards, startedDeck, writeDeck } from '../../apps/notes/cards/cards-format';
import { chartOf, parseNotebook, serializeNotebook } from '../../apps/code/code-notebook';
import { HOME_STARTS } from '../../apps/rooms/home-starts';
import { NOTEBOOK_STARTS } from '../../apps/code/notebook/notebook-starts';
import { parseHome, writeHome } from '../../apps/rooms/rooms-format';
import { onPiece } from '../../apps/rooms/rooms-furniture';
import { roomsOf } from '../../apps/rooms/rooms-walls';
import { fillTemplate } from '../pages/docs-view';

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
    const worked = (id: string) => workedOut(SHEET_STARTS.find((s) => s.id === id)!.cells);
    const last = (id: string) => worked(id).at(-1);
    expect(last('budget')).toEqual(['Total', '2,320', '2,190', '130']);
    expect(last('plan')).toEqual(['Total days', '', '', '14', '2']);
    expect(worked('invoice')[11]).toEqual(['', '', 'To pay', '220']);
    for (const s of SHEET_STARTS) for (const cell of workedOut(s.cells).flat()) expect(cell).not.toMatch(/^=|NaN|\{\{/);
  });

  it('makes card decks that study whole: every card has an answer or a blank', () => {
    expect(new Set(CARD_STARTS.map((s) => s.name)).size).toBe(3);
    for (const s of CARD_STARTS) {
      const text = writeDeck(startedDeck(s.cards));
      expect(fillTemplate(text, new Date())).toBe(text); // a blank is not taken for a date to fill in
      const got = parseCards(text);
      if (!('deck' in got)) throw new Error(got.problem);
      expect(got.deck.cards).toHaveLength(s.cards.length);
      expect(itemsOf(got.deck)).toHaveLength(s.cards.length);
      for (const c of got.deck.cards) expect(!!c.back || /\{\{c1::/.test(c.front), c.front).toBe(true);
    }
  });

  it('makes homes whose rooms close and are all named, read back as written, with nothing standing in anything else', () => {
    for (const { name, home } of HOME_STARTS) {
      const got = parseHome(writeHome(home));
      if (!('home' in got)) throw new Error(got.problem);
      expect(writeHome(got.home)).toBe(writeHome(home));
      const rooms = roomsOf(home, 'l1');
      expect(rooms.map((r) => r.label?.name).sort(), name).toEqual(home.rooms.map((r) => r.name).sort());
      const solid = home.furniture.filter((f) => f.kind !== 'rug');
      for (const a of solid) for (const b of solid) if (a !== b) expect(onPiece(a, b.at), `${name}: ${b.kind} in ${a.kind}`).toBe(false);
    }
  });

  it('makes notebooks Jupyter could have written, each with a chart to draw', () => {
    for (const s of NOTEBOOK_STARTS) {
      const nb = parseNotebook(s.content)!;
      expect(JSON.parse(serializeNotebook(nb))).toEqual(JSON.parse(s.content));
      expect(nb.cells.filter((c) => chartOf(c)), s.name).toHaveLength(1);
    }
  });
});
