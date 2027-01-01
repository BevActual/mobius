import { describe, expect, it } from 'vitest';
import { FORM_TEMPLATES, addAnswers, answersWhere, checkProblem, shuffled, columnsOf, isRight, keptName, lastCame, parseForm, pathOf, problems, readAnswerFile, readAnswers, rowOf, score, starterForm, summarise, writeCsv, writeForm, type Form } from './forms-format';
import { formPage } from './forms-html';

const SIGNUP: Form = {
  version: 1,
  questions: [
    { id: 'q1', kind: 'text', title: 'Name', required: true },
    { id: 'q2', kind: 'yesno', title: 'Can you drive?', go: { No: 'q4' } },
    { id: 'q3', kind: 'number', title: 'Seats', required: true },
    { id: 'q4', kind: 'section', title: 'More' },
    { id: 'q5', kind: 'many', title: 'Days', choices: ['Sat', 'Sun'] },
    { id: 'q6', kind: 'scale', title: 'Keen', min: 1, max: 5 },
  ],
};

describe('A form file', () => {
  it('reads and writes back the same, a question a line', () => {
    const text = writeForm(SIGNUP);
    expect(text.split('\n').filter((l) => l.includes('"id"'))).toHaveLength(6);
    const back = parseForm(text);
    expect('form' in back && back.form).toEqual(SIGNUP);
  });
  it('drops what it cannot use: no id, a repeated id, an unknown kind becomes text', () => {
    const r = parseForm('{"questions":[{"id":"a","kind":"weird","title":"A"},{"title":"no id"},{"id":"a","kind":"long"},{"id":"b","kind":"one"}]}');
    expect('form' in r && r.form.questions).toEqual([{ id: 'a', kind: 'text', title: 'A' }, { id: 'b', kind: 'one', title: '', choices: [] }]);
    expect(parseForm('nope')).toEqual({ problem: 'This form is not JSON.' });
  });
  it('is the same new from the host as from the window', async () => {
    const fs = await import('node:fs');
    const source = fs.readFileSync(new URL('../../../../../../crates/mobius-workspace/src/notes.rs', import.meta.url), 'utf8');
    const body = source.slice(source.indexOf('pub fn forms_starter'), source.indexOf('.to_owned()', source.indexOf('pub fn forms_starter')));
    const text = [...body.matchAll(/^\s*"((?:[^"\\]|\\.)*)",?$/gm)].map((m) => JSON.parse(`"${m[1]}"`) as string).join('');
    expect(text).toBe(writeForm(starterForm()));
  });
});

describe('Branching and checks', () => {
  it('skips to the question an answer names, and only forward', () => {
    expect(pathOf(SIGNUP, {}).map((q) => q.id)).toEqual(['q1', 'q2', 'q3', 'q4', 'q5', 'q6']);
    expect(pathOf(SIGNUP, { q2: 'No' }).map((q) => q.id)).toEqual(['q1', 'q2', 'q4', 'q5', 'q6']);
    const back: Form = { version: 1, questions: [{ id: 'a', kind: 'yesno', title: 'A' }, { id: 'b', kind: 'one', title: 'B', choices: ['x'], go: { x: 'a' } }, { id: 'c', kind: 'text', title: 'C' }] };
    expect(pathOf(back, { b: 'x' }).map((q) => q.id)).toEqual(['a', 'b', 'c']);
    const end: Form = { version: 1, questions: [{ id: 'a', kind: 'yesno', title: 'A', go: { No: 'end' } }, { id: 'b', kind: 'text', title: 'B' }] };
    expect(pathOf(end, { a: 'No' }).map((q) => q.id)).toEqual(['a']);
  });
  it('asks for required answers only on questions met', () => {
    expect(problems(SIGNUP, {})).toEqual({ q1: 'This question needs an answer.', q3: 'This question needs an answer.' });
    expect(problems(SIGNUP, { q1: 'Ann', q2: 'No' })).toEqual({});
    expect(problems(SIGNUP, { q1: 'Ann', q3: 'three' })).toEqual({ q3: 'This needs a number.' });
    expect(problems(SIGNUP, { q1: 'Ann', q3: '3', q6: '9' })).toEqual({ q6: 'Pick 1 to 5.' });
  });
});

describe('Quizzes', () => {
  const QUIZ: Form = { version: 1, quiz: true, questions: [
    { id: 'a', kind: 'one', title: 'Capital of France', choices: ['Paris', 'Lyon'], answer: 'Paris' },
    { id: 'b', kind: 'many', title: 'Primes', choices: ['2', '3', '4'], answer: ['2', '3'], points: 2 },
    { id: 'c', kind: 'number', title: '6 x 7', answer: '42' },
    { id: 'd', kind: 'text', title: 'Red planet', answer: 'Mars' },
  ] };
  it('marks choices as a set, numbers by value and words without case', () => {
    expect(isRight(QUIZ.questions[1]!, ['3', '2'])).toBe(true);
    expect(isRight(QUIZ.questions[1]!, ['2'])).toBe(false);
    expect(isRight(QUIZ.questions[2]!, '42.0')).toBe(true);
    expect(isRight(QUIZ.questions[3]!, ' mars ')).toBe(true);
    expect(score(QUIZ, { a: 'Paris', b: ['2', '3'], c: '41', d: 'mars' })).toEqual({ got: 4, of: 5 });
  });
  it('keeps the score in its own column', () => {
    expect(columnsOf(QUIZ)).toEqual(['Submitted', 'Score', 'Capital of France', 'Primes', '6 x 7', 'Red planet']);
    expect(rowOf(QUIZ, { a: 'Paris', b: ['2', '3'] }, '2026-12-09 10:00:00')).toEqual(['2026-12-09 10:00:00', '3/5', 'Paris', '2; 3', '', '']);
  });
});

describe('Answers', () => {
  it('are rows under the question titles; skipped questions stay empty', () => {
    expect(columnsOf(SIGNUP)).toEqual(['Submitted', 'Name', 'Can you drive?', 'Seats', 'Days', 'Keen']);
    expect(rowOf(SIGNUP, { q1: 'Ann', q2: 'No', q3: '4', q5: ['Sun'] }, 't')).toEqual(['t', 'Ann', 'No', '', 'Sun', '']);
  });
  it('keep old columns when a question is renamed, and never add the same row twice', () => {
    const first = addAnswers({ columns: [], rows: [] }, SIGNUP, [rowOf(SIGNUP, { q1: 'Ann' }, 't1')]);
    expect(first.added).toBe(1);
    const renamed: Form = { ...SIGNUP, questions: SIGNUP.questions.map((q) => (q.id === 'q1' ? { ...q, title: 'Full name' } : q)) };
    const next = addAnswers(first.table, renamed, [rowOf(renamed, { q1: 'Bo' }, 't2'), rowOf(renamed, { q1: 'Bo' }, 't2')]);
    expect(next.added).toBe(1);
    expect(next.table.columns).toEqual(['Submitted', 'Name', 'Can you drive?', 'Seats', 'Days', 'Keen', 'Full name']);
    expect(next.table.rows.map((r) => [r[1], r[6]])).toEqual([['Ann', ''], ['', 'Bo']]);
    expect(addAnswers(next.table, renamed, [rowOf(renamed, { q1: 'Bo' }, 't2')]).added).toBe(0);
  });
  it('round-trip through CSV with commas, quotes and line breaks', () => {
    const rows = [['Submitted', 'Note'], ['t', 'a, "b"\nc']];
    expect(readAnswers(writeCsv(rows))).toEqual({ columns: ['Submitted', 'Note'], rows: [['t', 'a, "b"\nc']] });
  });
  it('are summed up: choice counts, a scale spread, the latest words', () => {
    const t = addAnswers({ columns: [], rows: [] }, SIGNUP, [
      rowOf(SIGNUP, { q1: 'Ann', q2: 'Yes', q3: '2', q5: ['Sat', 'Sun'], q6: '5' }, '1'),
      rowOf(SIGNUP, { q1: 'Bo', q2: 'No', q5: ['Sun'], q6: '3' }, '2'),
    ]).table;
    const s = Object.fromEntries(summarise(SIGNUP, t).map((x) => [x.question.id, x.summary]));
    expect(s.q2).toEqual({ kind: 'counts', counts: [{ label: 'Yes', n: 1 }, { label: 'No', n: 1 }], answered: 2 });
    expect(s.q5).toEqual({ kind: 'counts', counts: [{ label: 'Sat', n: 1 }, { label: 'Sun', n: 2 }], answered: 2 });
    expect(s.q6).toMatchObject({ kind: 'numbers', mean: 4, answered: 2 });
    expect(s.q1).toEqual({ kind: 'words', latest: ['Bo', 'Ann'], answered: 2 });
  });
});

describe('The web page', () => {
  it('holds the form, reaches nothing outside, and cannot be broken out of', () => {
    const page = formPage('Sign-up </script><b>', { ...SIGNUP, description: 'Bring <water>' });
    expect(page).toContain("default-src 'none'");
    expect(page).not.toMatch(/https?:\/\//);
    expect(page).toContain('Sign-up &lt;/script&gt;&lt;b&gt;');
    expect(page.match(/<\/script>/g)).toHaveLength(2);
    expect(page).toContain('Bring &lt;water&gt;');
  });
  it('gives back a file Forms reads', () => {
    expect(readAnswerFile('{"mobiusForm":1,"form":"x","submitted":"2026-12-09 10:00:00","answers":{"q1":"Ann","q5":["Sat",3]},"files":{"q9":{"name":"a.pdf","data":"AA=="}}}'))
      .toEqual({ mobiusForm: 1, form: 'x', submitted: '2026-12-09 10:00:00', answers: { q1: 'Ann', q5: ['Sat'] }, files: { q9: { name: 'a.pdf', data: 'AA==' } } });
    expect(readAnswerFile('{"answers":{}}')).toBeNull();
    expect(keptName('2026-12-09 10:00:00', '../x:y.pdf')).toBe('20261209100000 _x_y.pdf');
  });
});

describe('Answer checks, shuffling and narrowing (round 2)', () => {
  const q = (check: object, kind = 'text') => parseForm(JSON.stringify({ version: 1, questions: [{ id: 'q1', kind, title: 'X', check }] })) as { form: Form };
  it('reads checks only where they fit, and writes them back', () => {
    expect(q({ kind: 'email' }).form.questions[0]!.check).toEqual({ kind: 'email' });
    expect(q({ kind: 'email' }, 'number').form.questions[0]!.check).toBeUndefined();
    expect(q({ kind: 'range', min: 0, max: 120 }, 'number').form.questions[0]!.check).toEqual({ kind: 'range', min: 0, max: 120 });
    expect(q({ kind: 'pattern', pattern: 'x'.repeat(300) }).form.questions[0]!.check).toBeUndefined();
    const f = parseForm(JSON.stringify({ version: 1, questions: [{ id: 'q1', kind: 'many', title: 'Days', choices: ['a', 'b'], shuffle: true }, { id: 'q2', kind: 'text', title: 'Name', shuffle: true }] })) as { form: Form };
    expect(f.form.questions.map((x) => x.shuffle)).toEqual([true, undefined]);
    expect(parseForm(writeForm(f.form))).toEqual(f);
  });
  it('checks emails, links, lengths, ranges and patterns', () => {
    const email = q({ kind: 'email' }).form.questions[0]!;
    expect(checkProblem(email, 'ann@example.org')).toBeNull();
    expect(checkProblem(email, 'ann@example')).toBe('This needs an email address.');
    const link = q({ kind: 'link' }).form.questions[0]!;
    expect(checkProblem(link, 'example.org/a')).toBeNull();
    expect(checkProblem(link, 'https://example.org')).toBeNull();
    expect(checkProblem(link, 'not a link')).toBe('This needs a web address.');
    const len = q({ kind: 'length', min: 3, max: 5 }).form.questions[0]!;
    expect(checkProblem(len, 'ab')).toBe('This needs at least 3 characters.');
    expect(checkProblem(len, 'abcdef')).toBe('This can have at most 5 characters.');
    const range = q({ kind: 'range', min: 0, max: 120 }, 'number').form.questions[0]!;
    expect(checkProblem(range, '130')).toBe('Give a number from 0 to 120.');
    expect(checkProblem(range, '40')).toBeNull();
    const pat = q({ kind: 'pattern', pattern: '[A-Z]{2}\\d{4}', message: 'Like AB1234' }).form.questions[0]!;
    expect(checkProblem(pat, 'AB1234')).toBeNull();
    expect(checkProblem(pat, 'AB12345')).toBe('Like AB1234');
    expect(checkProblem(q({ kind: 'pattern', pattern: '(' }).form.questions[0]!, 'x')).toBeNull();
    // problems() uses them, after the plain checks.
    expect(problems(q({ kind: 'email' }).form, { q1: 'nope' })).toEqual({ q1: 'This needs an email address.' });
    expect(problems(q({ kind: 'email' }).form, {})).toEqual({});
  });
  it('shuffles every choice into a new order', () => {
    let n = 0;
    const r = () => [0.1, 0.9, 0.5][n++ % 3]!;
    const out = shuffled(['a', 'b', 'c', 'd'], r);
    expect([...out].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(out).not.toEqual(['a', 'b', 'c', 'd']);
  });
  it('narrows answers to those with a choice', () => {
    const f = parseForm(JSON.stringify({ version: 1, questions: [{ id: 'q1', kind: 'text', title: 'Name' }, { id: 'q2', kind: 'many', title: 'Days', choices: ['Sat', 'Sun'] }] })) as { form: Form };
    const t = readAnswers('Submitted,Name,Days\n1,Ann,Sat; Sun\n2,Bo,Sun\n3,Cy,Sat\n');
    expect(answersWhere(f.form, t, 'q2', 'sat').rows.map((r) => r[1])).toEqual(['Ann', 'Cy']);
    expect(answersWhere(f.form, t, 'nope', 'Sat')).toBe(t);
  });
});

describe('when the last answer came', () => {
  const now = new Date(2026, 11, 30, 12);
  const at = (...when: string[]) => lastCame({ columns: ['Submitted', 'Name'], rows: when.map((w) => [w, 'Ann']) }, now);
  it('is said as people say it, from the newest answer whatever their order', () => {
    expect(at('2026-12-30 08:00:00', '2026-12-01 08:00:00')).toBe('today');
    expect(at('2026-12-29 23:59:00')).toBe('yesterday');
    expect(at('2026-12-28 09:00:00', '2026-12-26 09:00:00')).toBe('Monday');
    expect(at('2026-11-12 09:00:00')).toMatch(/12/);
  });
  it('is left out when no answer says when', () => {
    expect(at()).toBe('');
    expect(at('', 'a while ago')).toBe('');
    expect(lastCame({ columns: ['Name'], rows: [['Ann']] }, now)).toBe('');
  });
});

describe('form templates', () => {
  it('each reads back as written, its checks and jumps kept, and asks for what it needs', () => {
    expect(FORM_TEMPLATES.map((t) => t.name)).toEqual(['Event sign-up', 'Feedback', 'Job application', 'Inspection checklist', 'Contact us']);
    for (const t of FORM_TEMPLATES) {
      const form = t.form();
      const back = parseForm(writeForm(form));
      expect('form' in back && back.form).toEqual(form);
      // Sent empty, the required questions say so.
      const asked = form.questions.filter((q) => q.required && q.kind !== 'section').map((q) => q.id);
      expect(Object.keys(problems(form, {})).sort()).toEqual(asked.sort());
    }
  });
});
