import { describe, expect, it } from 'vitest';
import type { RepeatPlan } from '@mobius/shared';
import { needsSay, rowsOf, triedSay } from './doc-repeat';

const PLAN: RepeatPlan = { ok: true, pdf: true, notebooks: ['Fit'], sheets: ['Pendulum'], files: ['readings.csv'], needs: { python: '3.13.2', packages: [['numpy', '2.1.0'], ['matplotlib', '3.9.0']], node: false }, notes: [], papers: 1, numbers: 1, figures: 1 };

describe('a folder others can repeat', () => {
  it('says what it holds', () => {
    expect(rowsOf(PLAN).map((r) => `${r.name}: ${r.says}`)).toEqual(['The paper: Word and PDF', 'The data: Pendulum, as CSV', 'The notebook: Fit, opens in Jupyter', 'What it reads: readings.csv', 'What it needs: Python 3.13 and 2 packages, with versions', 'References: 1 paper, as BibTeX']);
    expect(rowsOf({ ...PLAN, pdf: false, notebooks: [], sheets: ['A', 'B', 'C'], papers: 0 }).map((r) => r.says)).toEqual(['Word', '3 workbooks, as CSV']);
    expect(needsSay({ python: '3.12.1', packages: [], node: true })).toBe('Python 3.12, and nothing else, Node.js');
  });
  it('says what came of trying it, and is only good when all of it came out the same', () => {
    expect(triedSay({ ok: true, numbers: 1, differ: [], figures: 1, redrawn: 0 })).toEqual({ good: true, says: 'Run from the start in an empty folder: same number, same figure', more: [] });
    expect(triedSay({ ok: true, numbers: 0, differ: [], figures: 0, redrawn: 0 })).toMatchObject({ good: true, says: 'Run from the start in an empty folder, to the end' });
    expect(triedSay({ ok: true, numbers: 2, differ: [{ was: '9.47', now: '9.51', reads: '' }], figures: 0, redrawn: 1 })).toMatchObject({ good: false, says: 'Run from the start, 1 number and 1 figure came out otherwise.', more: ['9.47 came out as 9.51', 'A figure was drawn otherwise', 'If the notebook uses chance, give it a fixed seed'] });
    expect(triedSay({ ok: true, error: { notebook: 'Fit', cell: 2, name: 'FileNotFoundError', says: 'no x.csv' } })).toEqual({ good: false, says: 'Fit stopped at code cell 2.', more: ['FileNotFoundError: no x.csv'] });
    expect(triedSay({ ok: true, missing: 'python', message: '' }).good).toBe(false);
    expect(triedSay({ ok: true, stopped: true }).says).toBe('Stopped before the end.');
  });
});
