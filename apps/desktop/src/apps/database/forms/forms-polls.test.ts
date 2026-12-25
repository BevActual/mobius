import { describe, expect, it } from 'vitest';
import { nextTimes, parseForm, pollStarter, readAnswers, rowOf, sayOn, summarise, timeWords, withSay, writeCsv, writeForm, type Form } from './forms-format';
import { formPage } from './forms-html';

const POLL: Form = {
  version: 1,
  poll: true,
  questions: [
    { id: 'q1', kind: 'text', title: 'Your name' },
    { id: 'q2', kind: 'times', title: 'When?', choices: ['2026-12-14T10:00', '2026-12-15T10:00', '2026-12-16T14:30'], minutes: 30 },
    { id: 'q3', kind: 'rank', title: 'Lunch', choices: ['Pizza', 'Sushi', 'Tacos'] },
  ],
};

describe('polls', () => {
  it('round-trips a poll with meeting times and a ranking, dropping times that are not times', () => {
    const back = parseForm(writeForm(POLL));
    expect('form' in back && back.form).toEqual(POLL);
    const odd = parseForm('{"questions":[{"id":"t","kind":"times","choices":["tomorrow","2026-12-14T10:00"],"minutes":60}]}');
    expect('form' in odd && odd.form.questions[0]).toEqual({ id: 't', kind: 'times', title: '', choices: ['2026-12-14T10:00'] });
  });

  it('offers the next three weekdays at ten, and says times as people read them', () => {
    expect(nextTimes(new Date(2026, 11, 11, 15))).toEqual(['2026-12-14T10:00', '2026-12-15T10:00', '2026-12-16T10:00']);
    expect(timeWords('2026-12-14T10:00')).toMatch(/14/);
  });

  it('keeps Yes and If need be per time, in the order the times are offered', () => {
    const order = POLL.questions[1]!.choices!;
    let a: string[] = [];
    a = withSay(a, '2026-12-16T14:30', 'yes', order);
    a = withSay(a, '2026-12-14T10:00', 'maybe', order);
    expect(a).toEqual(['2026-12-14T10:00?', '2026-12-16T14:30']);
    expect(sayOn(a, '2026-12-14T10:00')).toBe('maybe');
    expect(sayOn(a.join('; '), '2026-12-16T14:30')).toBe('yes');
    expect(sayOn(a, '2026-12-15T10:00')).toBe('no');
    expect(withSay(a, '2026-12-14T10:00', 'no', order)).toEqual(['2026-12-16T14:30']);
  });

  it('sums up the best time (If need be counts half) and a ranking by points', () => {
    const rows = [
      rowOf(POLL, { q1: 'Ana', q2: ['2026-12-14T10:00', '2026-12-15T10:00?'], q3: ['Sushi', 'Pizza', 'Tacos'] }, '2026-12-10 10:00:00'),
      rowOf(POLL, { q1: 'Ben', q2: ['2026-12-15T10:00'], q3: ['Sushi', 'Tacos', 'Pizza'] }, '2026-12-10 10:01:00'),
      rowOf(POLL, { q1: 'Cy', q2: ['2026-12-15T10:00', '2026-12-16T14:30?'], q3: ['Pizza', 'Sushi', 'Tacos'] }, '2026-12-10 10:02:00'),
    ];
    const table = readAnswers(writeCsv([['Submitted', 'Your name', 'When?', 'Lunch'], ...rows]));
    const [, times, rank] = summarise(POLL, table);
    expect(times!.summary).toEqual({ kind: 'times', best: '2026-12-15T10:00', answered: 3, times: [
      { time: '2026-12-14T10:00', yes: 1, maybe: 0 }, { time: '2026-12-15T10:00', yes: 2, maybe: 1 }, { time: '2026-12-16T14:30', yes: 0, maybe: 1 },
    ] });
    expect(rank!.summary).toEqual({ kind: 'ranks', answered: 3, ranks: [
      { label: 'Sushi', points: 5, firsts: 2 }, { label: 'Pizza', points: 3, firsts: 1 }, { label: 'Tacos', points: 1, firsts: 0 },
    ] });
  });

  it('starts each kind of poll as a poll, and the web page knows the new kinds', () => {
    expect(pollStarter('one').poll).toBe(true);
    expect(pollStarter('times', new Date(2026, 11, 11)).questions.map((q) => q.kind)).toEqual(['text', 'times']);
    const page = formPage('Lunch', POLL);
    expect(page).toContain("q.kind === 'rank'");
    expect(page).toContain("q.kind === 'times'");
  });
});
