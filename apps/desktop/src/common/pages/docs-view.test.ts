import { describe, expect, it } from 'vitest';
import { acceptGroup, countLabel, docStats, fillTemplate, folderForNew, headingInView, headingSlug, isTemplate, placeChanges, readableText, tableCells, templateName, templatesIn, tocMarkdown } from './docs-view';
import { changeGroups, diffLines } from '../../editor/line-diff';

describe('what a document counts', () => {
  it('counts the words a reader sees, not the Markdown around them', () => {
    const md = '# Build brief\n\n- [x] Book the **sled**\n- Read [the plan](Plan.md)\n\n![cell](files/cell.png)\n\n| Day | Who |\n| --- | --- |\n| Monday | Dana |\n';
    expect(readableText(md)).not.toMatch(/[#*|[\]]/);
    expect(docStats(md).words).toBe(12);
    // What only Docs reads is not read: where a picture or a number is from, and how a picture stands.
    expect(docStats('One <!-- from: sheets/Book/Costs.csv B2 -->9,000<!-- /from -->\n\n<!-- picture: width 45; from sheets/Book/Costs.csv F2%7Ccolumn 0 abc -->\n![Cost by Item](files/a.png)\n').words).toBe(docStats('One 9,000').words);
    expect(docStats('').minutes).toBe(1);
    expect(docStats('one two').characters).toBe(6);
  });
  it('a long document takes longer to read', () => {
    expect(docStats(Array.from({ length: 690 }, () => 'word').join(' ')).minutes).toBe(3);
  });
});

describe('the outline', () => {
  it('marks the heading whose part is in view, as the page scrolls', () => {
    // Headings 0, 300 and 900 pixels from the top of an 800-pixel view: the title is marked.
    expect(headingInView([0, 300, 900], 800, false)).toBe(0);
    // Scrolled so the second heading is near the top.
    expect(headingInView([-400, 100, 700], 800, false)).toBe(1);
    // Before the first heading reaches the top, the first is still marked.
    expect(headingInView([120, 600], 800, false)).toBe(0);
    // At the end of the document, the last heading that shows is marked, though it never reaches the top.
    expect(headingInView([-900, -200, 650], 800, true)).toBe(2);
    expect(headingInView([], 800, false)).toBe(-1);
  });
});

describe('the count in the foot', () => {
  const stats = { words: 120, characters: 640, minutes: 1 };
  it('shows one count at a time', () => {
    expect(countLabel('words', stats)).toBe('120 words');
    expect(countLabel('characters', stats)).toBe('640 characters');
    expect(countLabel('minutes', stats)).toBe('1 min read');
    expect(countLabel('words', { words: 1, characters: 4, minutes: 1 })).toBe('1 word');
  });
  it('shows the words against a word goal', () => {
    expect(countLabel('words', stats, 0, 1500)).toBe('120 of 1500 words');
    expect(countLabel('words', stats, 30, 1500)).toBe('30 of 120 words');
    expect(countLabel('characters', stats, 0, 1500)).toBe('640 characters');
  });
  it('shows chosen words as part of the whole, unless they are all of it', () => {
    expect(countLabel('words', stats, 12)).toBe('12 of 120 words');
    expect(countLabel('words', { words: 1, characters: 8, minutes: 1 }, 1)).toBe('1 word');
  });
});

describe("Mobius's changes in the page", () => {
  const before = '# Brief\n\nWe have been talking for a while.\n\n## Agenda\n\n- Arrive on the 12th\n- Plan on the 13th\n';
  const now = '# Brief\n\nWe need a few days away.\n\n## Agenda\n\n- Arrive on the 12th\n- Plan on the terrace on the 13th\n- Leave on the 14th\n';
  const blocks = ['Brief', 'We need a few days away.', 'Agenda', 'Arrive on the 12th', 'Plan on the terrace on the 13th', 'Leave on the 14th'];
  it('finds the blocks each change added, and puts its note before them', () => {
    const lines = diffLines(before, now);
    const groups = changeGroups(lines);
    const { added, notes } = placeChanges(lines, groups, blocks);
    expect([...added.entries()]).toEqual([[1, 0], [4, 1], [5, 1]]);
    expect(notes.get(0)).toEqual({ block: 1, before: true });
    expect(notes.get(1)).toEqual({ block: 4, before: true });
  });
  it('puts the note of a change that only took words away after the block before it', () => {
    const lines = diffLines('# Brief\n\nOne.\n\nTwo.\n', '# Brief\n\nTwo.\n');
    const { added, notes } = placeChanges(lines, changeGroups(lines), ['Brief', 'Two.']);
    expect(added.size).toBe(0);
    expect(notes.get(0)).toEqual({ block: 0, before: false });
  });
  it('finds a table row by its cells, so a row Mobius filled in is marked where it is', () => {
    const t = (row: string) => `# Plan\n\n| Day | Who |\n| --- | --- |\n| Mon | Dana |\n${row}\n\nEnd.\n`;
    const lines = diffLines(t('|  |  |'), t('| Tue | Sam |'));
    const { added, notes } = placeChanges(lines, changeGroups(lines), ['Plan', 'Day', 'Who', 'Mon', 'Dana', 'Tue', 'Sam', 'End.']);
    expect([...added.entries()]).toEqual([[5, 0]]);
    expect(notes.get(0)).toEqual({ block: 5, before: true });
    expect(tableCells('| a | **c** |')).toEqual(['a', 'c']);
    expect(tableCells('| --- | :-: |')).toEqual([]);
    expect(tableCells('plain')).toBeNull();
  });
  it('keeping one change takes it into the text before, and leaves the others to decide', () => {
    const lines = diffLines(before, now);
    const groups = changeGroups(lines);
    const kept = acceptGroup(lines, groups, 0);
    expect(kept).toContain('We need a few days away.');
    expect(kept).toContain('- Plan on the 13th');
    expect(changeGroups(diffLines(kept, now)).filter((g) => g !== null).length).toBeGreaterThan(0);
  });
});

describe('templates', () => {
  it('are the documents in the Templates folder, by name', () => {
    const page = (path: string, title: string) => ({ path, title, modified: 0 });
    const notebooks = [{ name: 'Documents', pages: [page('Documents/Plan.md', 'Plan')] }, { name: 'Templates', pages: [page('Templates/Weekly.md', 'Weekly'), page('Templates/Brief.md', 'Brief')] }];
    expect(templatesIn(notebooks).map((p) => p.title)).toEqual(['Brief', 'Weekly']);
    expect(templatesIn([])).toEqual([]);
    expect(isTemplate('Templates/Brief.md')).toBe(true);
    expect(isTemplate('templates/Brief.md')).toBe(true);
    expect(isTemplate('Documents/Templates.md')).toBe(false);
    expect(isTemplate(undefined)).toBe(false);
  });
  it('fill {{date}} with today', () => {
    const filled = fillTemplate('# Notes, {{date}}\n\nOn {{ DATE }}', new Date('2026-11-19T10:00:00'));
    expect(filled).not.toContain('{{');
    expect(filled).toMatch(/2026/);
    expect(fillTemplate('No blanks', new Date())).toBe('No blanks');
  });
});

describe('where a new page goes', () => {
  const books = ['Templates', 'Work', 'Home'].map((name) => ({ name, pages: [] }));
  it('is beside the open page, and never among the templates', () => {
    expect(folderForNew('Home/A.md', books)).toBe('Home');
    expect(folderForNew('Templates/A.md', books)).toBe('Work');
    expect(folderForNew(undefined, books)).toBe('Work');
    expect(folderForNew('Templates/A.md', books.slice(0, 1))).toBeUndefined();
  });
});

describe('templateName', () => {
  it('leaves out the blanks a template fills in', () => {
    expect(templateName('Weekly update, {{date}}')).toBe('Weekly update');
    expect(templateName('{{date}} – Standup')).toBe('Standup');
    expect(templateName('Meeting notes')).toBe('Meeting notes');
  });
});

describe('table of contents', () => {
  it('lists the headings under the title as links, the smaller ones indented, a repeated one numbered', () => {
    const toc = tocMarkdown([{ level: 1, text: 'Plan' }, { level: 2, text: 'Why we go' }, { level: 3, text: 'Costs & time' }, { level: 2, text: 'Agenda [draft]' }, { level: 2, text: 'Why we go' }]);
    expect(toc).toBe('- [Why we go](#why-we-go)\n  - [Costs & time](#costs-time)\n- [Agenda \\[draft\\]](#agenda-draft)\n- [Why we go](#why-we-go-1)');
    expect(tocMarkdown([{ level: 1, text: 'Only a title' }])).toBe('');
    expect(headingSlug('  Café: 2026! ')).toBe('café-2026');
  });
});
