import { describe, expect, it } from 'vitest';
import type { PaperSeen } from '@mobius/shared';
import { holds, inCell, linesOf, linesText, lookWider, nearest, planText, queryOf, readSurvey, survey, surveyText, wordsPrompt, wrongWith, type Look, type Plan, type Survey } from './survey';

const paper = (n: number, title: string, text = '', withdrawn = false): PaperSeen => ({ title, url: `https://doi.org/10.1/${n}`, year: 2000 + n, text, withdrawn });
const PAPERS = [
  paper(1, 'A pendulum on a string', 'Small-angle swings of a pendulum.'),
  paper(2, 'Rigid rods (and more) [part 1]', 'A pendulum on a rod at small angles and at large amplitudes.'),
  paper(3, 'Damped pendulums', 'Damping of small angles.'),
  paper(4, 'Pendulum clocks'),
  paper(5, 'Withdrawn: damping of the pendulum at large amplitude', '', true),
];
/** What a search would find: every group by any of its words, as the real one does with AND and OR. */
const finds = (p: PaperSeen, query: string) => query.split(' AND ').every((g) => holds(`${p.title}. ${p.text}`, g.replace(/[()"]/g, '').split(' OR ')));
const asked: string[] = [];
const look = (papers: readonly PaperSeen[]): Look => (query, most) => { asked.push(query); const all = papers.filter((p) => finds(p, query)); return Promise.resolve({ total: all.length, papers: all.slice(0, most) }); };
const PLAN: Plan = { title: 'What has been studied: pendulum', about: ['pendulum'], rows: linesOf('On a string: string, cord\nOn a stiff rod: rod\nWith air resistance: drag, damping'), cols: linesOf('Small swings: small angle\nLarge swings: large amplitude') };
const made = async (papers = PAPERS, plan = PLAN) => { const s = await survey(plan, '2026-12-31', look(papers)); if ('error' in s) throw new Error(s.error); return s; };

describe('what has been studied', () => {
  it('reads the lines as people write them', () => {
    expect(linesOf('With drag: drag, air resistance\n\n- string, cord\nRod')).toEqual([{ name: 'With drag', words: ['drag', 'air resistance'] }, { name: 'string', words: ['string', 'cord'] }, { name: 'Rod', words: ['Rod'] }]);
    expect(linesOf(linesText(PLAN.rows))).toEqual(PLAN.rows);
    expect(wrongWith(PLAN)).toBeNull();
    expect(wrongWith({ ...PLAN, cols: PLAN.cols.slice(1) })).toBe('Give at least two lines across the top.');
    expect(wrongWith({ ...PLAN, about: [] })).toBe('Say what the papers are about.');
  });

  it('knows a word whatever its ending, and only whole words', () => {
    expect(holds('Strongly damped oscillations', ['damping'])).toBe(true);
    expect(holds('Small-angle swings', ['small angles'])).toBe(true);
    expect(holds('Studies of Schrödinger', ['study'])).toBe(true);
    expect(holds('a stringent test', ['string'])).toBe(false);
    expect(holds('the small rod at an angle', ['small angle'])).toBe(false);
    expect(holds('The period decreased', ['increase'])).toBe(false);
  });

  it('asks for all of the parts, each by any of its words', () => {
    expect(queryOf(['pendulum'], ['drag', 'air resistance'])).toBe('pendulum AND (drag OR "air resistance")');
  });

  it('sorts the papers, and leaves withdrawn ones out', async () => {
    const s = await made();
    expect(s.counts).toEqual([[1, 0], [1, 1], [1, 0]]);
    expect([s.total, s.read, s.bare]).toEqual([5, 4, 1]);
    // The one that fits nowhere is counted, not listed.
    expect(s.papers.map((p) => p.year)).toEqual([2001, 2002, 2003]);
    expect(nearest(s, 2, 1).map((p) => p.year)).toEqual([2003, 2002]);
  });

  it('keeps it all in ordinary Markdown, and reads it back', async () => {
    const s = await made(), text = surveyText(s);
    expect(text).toContain('| With air resistance | 1 | None found |');
    expect(text).toContain('- [A pendulum on a string](https://doi.org/10.1/1), 2001 · On a string × Small swings');
    expect(readSurvey(text)?.survey).toEqual({ ...s, papers: s.papers.map((p) => ({ ...p, title: p.title.replace('[part 1]', 'part 1') })) });
    expect(readSurvey(planText(PLAN))).toEqual({ plan: PLAN, survey: null });
    expect(readSurvey('# Just a report\n\nWords.\n')).toBeNull();
    // What Mobius is shown to copy can be read back too.
    expect(wrongWith(readSurvey(wordsPrompt('pendulums', 'research/x.md').slice(200))!.plan)).toBeNull();
  });

  it('looks wider for one cell, and says what it found', async () => {
    const s = await made();
    const full = [...PAPERS, paper(9, 'On clocks', 'pendulum drag large amplitude')];
    const wide = await lookWider(s, 2, 1, look(full)) as Survey;
    expect(asked.at(-1)).toBe('pendulum AND (drag OR damping) AND "large amplitude"');
    expect(wide.wider).toEqual([{ row: 2, col: 1, count: 2 }]);
    expect(inCell(wide, 2, 1)).toEqual([]);
    expect(inCell(wide, 2, 1, true).map((p) => p.title)).toEqual(['On clocks']);
    expect(readSurvey(surveyText(wide))?.survey?.wider).toEqual(wide.wider);
    expect(readSurvey(surveyText(wide))?.survey?.papers.at(-1)?.wide).toBe(true);
    expect(wide.counts[2]![1]).toBe(0);
  });

  it('asks for each cell on its own when there are too many to read', async () => {
    const many = [...Array.from({ length: 700 }, (_, i) => paper(i + 100, `Pendulum ${i}`, i % 2 ? 'string, small angle' : '')), paper(9, 'One pendulum with drag at large amplitude')];
    const s = await made(many);
    // The last of all is found, though it is not among those read.
    expect([s.total, s.read, s.counts]).toEqual([701, 200, [[350, 0], [0, 0], [0, 1]]]);
    expect(inCell(s, 2, 1)).toHaveLength(1);
  });

  it('says why when the papers can’t be had', async () => {
    expect(await survey(PLAN, '2026-12-31', () => Promise.resolve({ ok: false, message: 'the web did not answer' }))).toEqual({ error: 'the web did not answer' });
  });
});
