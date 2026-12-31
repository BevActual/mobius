/**
 * Forms (docs/design/new-apps.md): a form is `forms/<folder>/<form>.json`, its answers one CSV beside it
 * (`<form> files/answers.csv`, a row an answer), so they open in Sheets or any spreadsheet. A form may also send each
 * answer on to a Sheets sheet or a Database table. Format, for people and for Mobius (docs/agent/forms.md):
 *
 *   { "version": 1, "description": "…", "quiz": false, "thanks": "…",
 *     "send": { "sheet": { "workbook": "…", "sheet": "…" } } | { "database": { "name": "…", "table": "…" } },
 *     "questions": [ { "id": "q1", "kind": "text", "title": "Your name", "required": true }, … ] }
 *
 * Kinds: text, long, one (one of the choices), many (any of them), scale (min..max), date, number, file, yesno, rank
 * (the choices put in order: best first), times (meeting times, each `YYYY-MM-DDTHH:MM` with `minutes` long, answered
 * Yes, If need be or No), and section (a heading that starts a part). `"poll": true` shows the results so far to
 * whoever answers. `go` on a one or yesno question jumps on an answer: {"No": "q7"} or
 * {"No": "end"}; only forward jumps count. In a quiz, `answer` is the right answer and `points` what it is worth (1).
 * `check` on a text, long or number question tests the answer: {"kind": "email"}, {"kind": "link"},
 * {"kind": "length", "min": 10, "max": 200} (characters), {"kind": "range", "min": 0, "max": 120} (numbers), or
 * {"kind": "pattern", "pattern": "^[A-Z]{2}\\d{4}$", "message": "Like AB1234"}. `"shuffle": true` on a one or many
 * question shows its choices in a new order to each person.
 */
import { parseCsv } from '../../money/money-format';
import { apartId } from '../../../common/basics/apart-id';
import { dayLabel, daysFrom, weekdayLabel } from '../../../common/time/dates';

export type Kind = 'text' | 'long' | 'one' | 'many' | 'scale' | 'date' | 'number' | 'file' | 'yesno' | 'rank' | 'times' | 'section';
export const KINDS: readonly Kind[] = ['text', 'long', 'one', 'many', 'scale', 'date', 'number', 'file', 'yesno', 'rank', 'times', 'section'];
export const KIND_WORDS: Record<Kind, string> = {
  text: 'Short answer', long: 'Paragraph', one: 'One choice', many: 'Checkboxes', scale: 'Scale', date: 'Date',
  number: 'Number', file: 'File', yesno: 'Yes or no', rank: 'Ranking', times: 'Meeting times', section: 'Section',
};
/** Kinds whose `choices` are edited as a list. */
export const hasChoices = (k: Kind) => k === 'one' || k === 'many' || k === 'rank' || k === 'times';

export interface Question {
  id: string;
  kind: Kind;
  title: string;
  help?: string;
  required?: boolean;
  /** one, many and rank: the choices, in order. times: the times offered, `YYYY-MM-DDTHH:MM`. */
  choices?: string[];
  /** times: how long the meeting is, in minutes (60 when not given). */
  minutes?: number;
  /** scale: the ends (1 and 5 when not given) and their words. */
  min?: number;
  max?: number;
  low?: string;
  high?: string;
  /** one and yesno: where an answer jumps to (a question's id, or "end"). */
  go?: Record<string, string>;
  /** A quiz's right answer: a choice, several (many), a number or words. */
  answer?: string | string[];
  points?: number;
  /** text, long and number: what a good answer looks like. */
  check?: Check;
  /** one and many: each person sees the choices in a new order. */
  shuffle?: boolean;
}
export type CheckKind = 'email' | 'link' | 'length' | 'range' | 'pattern';
export interface Check {
  kind: CheckKind;
  min?: number;
  max?: number;
  /** pattern: a regular expression the whole answer must match. */
  pattern?: string;
  /** What the person is told when the answer does not pass (else a plain sentence for the kind). */
  message?: string;
}
/** Which checks a kind of question can have. */
export const checksFor = (k: Kind): CheckKind[] => (k === 'number' ? ['range'] : k === 'text' ? ['email', 'link', 'length', 'pattern'] : k === 'long' ? ['length', 'pattern'] : []);
export const CHECK_WORDS: Record<CheckKind, string> = { email: 'An email address', link: 'A web address', length: 'Length in characters', range: 'Between two numbers', pattern: 'Matches a pattern' };
const MAX_PATTERN = 200;

function readCheck(kind: Kind, raw: unknown): Check | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const k = o.kind as CheckKind;
  if (!checksFor(kind).includes(k)) return undefined;
  const c: Check = { kind: k };
  const min = num(o.min); const max = num(o.max);
  if ((k === 'length' || k === 'range') && min !== undefined) c.min = k === 'length' ? Math.max(0, Math.round(min)) : min;
  if ((k === 'length' || k === 'range') && max !== undefined) c.max = k === 'length' ? Math.max(0, Math.round(max)) : max;
  if (k === 'pattern') {
    const pattern = str(o.pattern);
    if (!pattern || pattern.length > MAX_PATTERN) return undefined;
    c.pattern = pattern;
  }
  if (str(o.message).trim()) c.message = str(o.message).trim();
  return c;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LINK = /^(https?:\/\/)?[^\s/.]+(\.[^\s/.]+)+(\/\S*)?$/i;
/** What is wrong with a filled answer by the question's check; null when it passes (or a pattern cannot be read). */
export function checkProblem(q: Question, v: string): string | null {
  const c = q.check;
  if (!c) return null;
  const t = v.trim();
  const say = (plain: string) => c.message ?? plain;
  if (c.kind === 'email') return EMAIL.test(t) ? null : say('This needs an email address.');
  if (c.kind === 'link') return LINK.test(t) ? null : say('This needs a web address.');
  if (c.kind === 'length') {
    const n = [...t].length;
    if (c.min !== undefined && n < c.min) return say(`This needs at least ${c.min} characters.`);
    if (c.max !== undefined && n > c.max) return say(`This can have at most ${c.max} characters.`);
    return null;
  }
  if (c.kind === 'range') {
    const n = Number(t);
    if (!Number.isFinite(n)) return null;
    if ((c.min !== undefined && n < c.min) || (c.max !== undefined && n > c.max)) {
      return say(c.min !== undefined && c.max !== undefined ? `Give a number from ${c.min} to ${c.max}.` : c.min !== undefined ? `Give a number of at least ${c.min}.` : `Give a number of at most ${c.max}.`);
    }
    return null;
  }
  let re: RegExp;
  try { re = new RegExp(`^(?:${c.pattern ?? ''})$`, 'u'); } catch { return null; }
  return re.test(t) ? null : say('This answer is not in the form asked for.');
}

/** A choice list in a new order (Fisher-Yates), for a question that shuffles. */
export function shuffled<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
export type Send = { sheet: { workbook: string; sheet: string } } | { database: { name: string; table: string } };
export interface Form {
  version: 1;
  description?: string;
  quiz?: boolean;
  /** A poll: whoever answers sees the results so far. */
  poll?: boolean;
  thanks?: string;
  send?: Send;
  questions: Question[];
}
/** One person's answers, by question id: words, a choice, several choices, or a file's name. */
export type Answers = Record<string, string | string[]>;

const str = (v: unknown, or = ''): string => (typeof v === 'string' ? v : or);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function parseForm(text: string): { form: Form } | { problem: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { problem: 'This form is not JSON.' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'This form is not a JSON object.' };
  const r = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const questions = (Array.isArray(r.questions) ? r.questions : []).flatMap((x): Question[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const id = str(o.id).trim();
    if (!id || seen.has(id)) return [];
    seen.add(id);
    const kind = KINDS.includes(o.kind as Kind) ? (o.kind as Kind) : 'text';
    const q: Question = { id, kind, title: str(o.title) };
    if (str(o.help)) q.help = str(o.help);
    if (o.required === true && kind !== 'section') q.required = true;
    if (hasChoices(kind) && Array.isArray(o.choices)) q.choices = o.choices.filter((c): c is string => typeof c === 'string' && (kind !== 'times' || TIME.test(c)));
    if (hasChoices(kind)) q.choices ??= [];
    if (kind === 'times') { const m = num(o.minutes); if (m !== undefined && m > 0 && m <= 24 * 60 && m !== 60) q.minutes = Math.round(m); }
    if (kind === 'scale') {
      const min = num(o.min); const max = num(o.max);
      if (min !== undefined) q.min = Math.round(min);
      if (max !== undefined) q.max = Math.round(max);
      if (str(o.low)) q.low = str(o.low);
      if (str(o.high)) q.high = str(o.high);
    }
    if ((kind === 'one' || kind === 'yesno') && o.go && typeof o.go === 'object' && !Array.isArray(o.go)) {
      const go = Object.fromEntries(Object.entries(o.go as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1]));
      if (Object.keys(go).length) q.go = go;
    }
    if (typeof o.answer === 'string' || typeof o.answer === 'number') q.answer = String(o.answer);
    else if (Array.isArray(o.answer)) q.answer = o.answer.filter((a): a is string => typeof a === 'string');
    const points = num(o.points);
    if (points !== undefined && points >= 0 && points !== 1) q.points = points;
    const check = readCheck(kind, o.check);
    if (check) q.check = check;
    if ((kind === 'one' || kind === 'many') && o.shuffle === true) q.shuffle = true;
    return [q];
  });
  const form: Form = { version: 1, questions };
  if (str(r.description)) form.description = str(r.description);
  if (r.quiz === true) form.quiz = true;
  if (r.poll === true) form.poll = true;
  if (str(r.thanks)) form.thanks = str(r.thanks);
  const send = r.send as Record<string, Record<string, unknown>> | undefined;
  if (send?.sheet && str(send.sheet.workbook) && str(send.sheet.sheet)) form.send = { sheet: { workbook: str(send.sheet.workbook), sheet: str(send.sheet.sheet) } };
  else if (send?.database && str(send.database.name) && str(send.database.table)) form.send = { database: { name: str(send.database.name), table: str(send.database.table) } };
  return { form };
}

/** The form's file text: one question a line, so a change reads as one line in history. */
export function writeForm(f: Form): string {
  const head = [
    '  "version": 1',
    ...(f.description ? [`  "description": ${JSON.stringify(f.description)}`] : []),
    ...(f.quiz ? ['  "quiz": true'] : []),
    ...(f.poll ? ['  "poll": true'] : []),
    ...(f.thanks ? [`  "thanks": ${JSON.stringify(f.thanks)}`] : []),
    ...(f.send ? [`  "send": ${JSON.stringify(f.send)}`] : []),
  ];
  const qs = f.questions.length ? `[\n${f.questions.map((q) => `    ${JSON.stringify(q)}`).join(',\n')}\n  ]` : '[]';
  return `{\n${[...head, `  "questions": ${qs}`].join(',\n')}\n}\n`;
}

/** What a new form holds, as `forms_starter` in crates/mobius-workspace/src/notes.rs writes it (a test checks). */
export function starterForm(): Form {
  return { version: 1, questions: [{ id: 'q1', kind: 'text', title: 'Your name', required: true }, { id: 'q2', kind: 'text', title: 'Email' }] };
}

/** A fresh id not used in the form: q1, q2, … */
export function newQuestionId(f: Form): string {
  const used = new Set(f.questions.map((q) => q.id));
  return apartId('q', f.questions.length + 1, used);
}

/** A new question of a kind, ready to edit. */
export function blankQuestion(f: Form, kind: Kind): Question {
  const id = newQuestionId(f);
  switch (kind) {
    case 'one': case 'many': return { id, kind, title: '', choices: ['Option 1', 'Option 2'] };
    case 'scale': return { id, kind, title: '', min: 1, max: 5 };
    case 'rank': return { id, kind, title: '', choices: ['Option 1', 'Option 2', 'Option 3'] };
    case 'times': return { id, kind, title: 'When can you meet?', choices: nextTimes(new Date()) };
    case 'section': return { id, kind, title: 'New section' };
    default: return { id, kind, title: '' };
  }
}

export const scaleEnds = (q: Question): [number, number] => {
  const lo = q.min ?? 1; const hi = q.max ?? 5;
  return hi > lo && hi - lo <= 10 ? [lo, hi] : [1, 5];
};
/** The values a one-of or yes/no question can take; a ranking's or meeting-times question's choices. */
export const optionsOf = (q: Question): string[] => (q.kind === 'yesno' ? ['Yes', 'No'] : hasChoices(q.kind) ? q.choices ?? [] : []);

// ---- Meeting times ----------------------------------------------------------------------------------------------------

export const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const pad = (n: number) => String(n).padStart(2, '0');
export const timeOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** Three times to start from: 10:00 on the next three weekdays. */
export function nextTimes(now: Date): string[] {
  const out: string[] = [];
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 0);
  while (out.length < 3) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) out.push(timeOf(d));
  }
  return out;
}
/** A time offered, as people read it: "Fri 12 Dec, 10:00". */
export function timeWords(t: string): string {
  if (!TIME.test(t)) return t;
  const d = new Date(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10)), Number(t.slice(11, 13)), Number(t.slice(14, 16)));
  return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}
/** One person's say on each time: a time alone is Yes, a time with "?" after it is If need be, a time left out is No. */
export type Say = 'yes' | 'maybe' | 'no';
export function sayOn(answer: string | string[] | undefined, time: string): Say {
  const list = Array.isArray(answer) ? answer : typeof answer === 'string' ? answer.split(/;\s*/) : [];
  return list.includes(time) ? 'yes' : list.includes(`${time}?`) ? 'maybe' : 'no';
}
export function withSay(answer: string[], time: string, say: Say, order: readonly string[]): string[] {
  const rest = answer.filter((a) => a !== time && a !== `${time}?`);
  const next = say === 'yes' ? [...rest, time] : say === 'maybe' ? [...rest, `${time}?`] : rest;
  return order.flatMap((t) => next.filter((a) => a === t || a === `${t}?`));
}
const filled = (v: string | string[] | undefined): boolean => (Array.isArray(v) ? v.length > 0 : !!v?.trim());

/**
 * The questions a person meets, in order, with these answers so far: a `go` on an answered question jumps forward to
 * the question it names, or ends the form; a jump back or to a question that is not there is ignored.
 */
export function pathOf(f: Form, answers: Answers): Question[] {
  const out: Question[] = [];
  const at = new Map(f.questions.map((q, i) => [q.id, i]));
  let i = 0;
  while (i < f.questions.length) {
    const q = f.questions[i]!;
    out.push(q);
    const a = answers[q.id];
    const to = typeof a === 'string' && q.go ? q.go[a] : undefined;
    if (to === 'end') break;
    const j = to ? at.get(to) : undefined;
    i = j !== undefined && j > i ? j : i + 1;
  }
  return out;
}

/** What is wrong with the answers, by question id: required ones left empty, numbers and scales out of range. */
export function problems(f: Form, answers: Answers): Record<string, string> {
  const out: Record<string, string> = {};
  for (const q of pathOf(f, answers)) {
    const v = answers[q.id];
    if (q.kind === 'section') continue;
    if (!filled(v)) { if (q.required) out[q.id] = 'This question needs an answer.'; continue; }
    if (q.kind === 'number' && typeof v === 'string' && !Number.isFinite(Number(v.trim()))) out[q.id] = 'This needs a number.';
    if (q.kind === 'scale' && typeof v === 'string') {
      const [lo, hi] = scaleEnds(q); const n = Number(v);
      if (!Number.isInteger(n) || n < lo || n > hi) out[q.id] = `Pick ${lo} to ${hi}.`;
    }
    if (q.kind === 'date' && typeof v === 'string' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) out[q.id] = 'This needs a date.';
    if (!out[q.id] && typeof v === 'string') { const bad = checkProblem(q, v); if (bad) out[q.id] = bad; }
  }
  return out;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Whether an answer is the quiz's right one: choices as a set, numbers by value, words without case. */
export function isRight(q: Question, v: string | string[] | undefined): boolean {
  if (q.answer === undefined || !filled(v)) return false;
  if (q.kind === 'many') {
    const want = (Array.isArray(q.answer) ? q.answer : [q.answer]).map((x) => x.trim().toLowerCase()).sort();
    const got = (Array.isArray(v) ? v : [v as string]).map((x) => x.trim().toLowerCase()).sort();
    return want.length === got.length && want.every((x, i) => x === got[i]);
  }
  const want = Array.isArray(q.answer) ? q.answer : [q.answer];
  const got = Array.isArray(v) ? v.join('; ') : v!;
  if (q.kind === 'number') return want.some((w) => Number(w) === Number(got));
  return want.some((w) => same(w, got));
}
/** A quiz's score: points got of points there were, on the questions the person met. */
export function score(f: Form, answers: Answers): { got: number; of: number } {
  let got = 0; let of = 0;
  for (const q of pathOf(f, answers)) {
    if (q.answer === undefined || q.kind === 'section') continue;
    const p = q.points ?? 1;
    of += p;
    if (isRight(q, answers[q.id])) got += p;
  }
  return { got, of };
}

// ---- Answers as CSV ------------------------------------------------------------------------------------------------

/** The columns an answer is kept under: when, a quiz's score, then each question by its title (as in Sheets). */
export function columnsOf(f: Form): string[] {
  const titles = f.questions.filter((q) => q.kind !== 'section').map((q, i) => q.title.trim() || `Question ${i + 1}`);
  return ['Submitted', ...(f.quiz ? ['Score'] : []), ...titles];
}
/** One answer as cells under `columnsOf(f)`: several choices joined with "; ". */
export function rowOf(f: Form, answers: Answers, when: string): string[] {
  const met = new Set(pathOf(f, answers).map((q) => q.id));
  const s = score(f, answers);
  const cells = f.questions.filter((q) => q.kind !== 'section').map((q) => {
    const v = met.has(q.id) ? answers[q.id] : undefined;
    return Array.isArray(v) ? v.join('; ') : v ?? '';
  });
  return [when, ...(f.quiz ? [`${s.got}/${s.of}`] : []), ...cells];
}

const cell = (v: string) => (/[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export const writeCsv = (rows: readonly (readonly string[])[]): string => rows.map((r) => r.map(cell).join(',')).join('\n') + (rows.length ? '\n' : '');

export interface Table { columns: string[]; rows: string[][] }
export function readAnswers(text: string): Table {
  const all = parseCsv(text).filter((r) => r.some((c) => c !== ''));
  const [columns = [], ...rows] = all;
  return { columns, rows: rows.map((r) => columns.map((_, i) => r[i] ?? '')) };
}

/**
 * The answers with new rows added under the form's columns now. Columns the file has that the form no longer asks
 * (a question renamed or taken out) are kept, so no answer is ever lost; new questions become new columns. A row that
 * is already there, cell for cell, is not added again (the same answer file brought in twice).
 */
export function addAnswers(t: Table, f: Form, rows: readonly (readonly string[])[]): { table: Table; added: number } {
  const now = columnsOf(f);
  const columns = [...t.columns];
  for (const c of now) if (!columns.includes(c)) columns.push(c);
  const old = t.rows.map((r) => columns.map((c) => { const i = t.columns.indexOf(c); return i < 0 ? '' : r[i] ?? ''; }));
  const have = new Set(old.map((r) => r.join('\u0000')));
  let added = 0;
  for (const r of rows) {
    const placed = columns.map((c) => { const i = now.indexOf(c); return i < 0 ? '' : r[i] ?? ''; });
    const key = placed.join('\u0000');
    if (have.has(key)) continue;
    have.add(key);
    old.push(placed);
    added += 1;
  }
  return { table: { columns, rows: old }, added };
}

/** The answers whose cell under a question's column holds `choice` (for checkboxes, among its choices). */
export function answersWhere(f: Form, t: Table, questionId: string, choice: string): Table {
  const n = f.questions.filter((q) => q.kind !== 'section').findIndex((q) => q.id === questionId);
  const q = f.questions.find((x) => x.id === questionId);
  const col = n < 0 ? -1 : t.columns.indexOf(columnsOf(f).slice(f.quiz ? 2 : 1)[n]!);
  if (!q || col < 0) return t;
  return { columns: t.columns, rows: t.rows.filter((r) => {
    const v = (r[col] ?? '').trim();
    return q.kind === 'many' ? v.split(/;\s*/).some((p) => same(p, choice)) : same(v, choice);
  }) };
}

/** The questions answers can be narrowed by: one choice, checkboxes and yes or no. */
export const filterable = (f: Form): Question[] => f.questions.filter((q) => (q.kind === 'one' || q.kind === 'many' || q.kind === 'yesno') && optionsOf(q).length > 0);

// ---- Answers summed up ---------------------------------------------------------------------------------------------

export type Summary =
  | { kind: 'counts'; counts: { label: string; n: number }[]; answered: number }
  /** A ranking: each choice's points (a first place is worth as many as there are choices less one), best first. */
  | { kind: 'ranks'; ranks: { label: string; points: number; firsts: number }[]; answered: number }
  /** Meeting times: who can make each, best first being the one most can make (If need be counts half). */
  | { kind: 'times'; times: { time: string; yes: number; maybe: number }[]; best: string | null; answered: number }
  | { kind: 'numbers'; mean: number; min: number; max: number; answered: number; counts?: { label: string; n: number }[] }
  | { kind: 'words'; latest: string[]; answered: number };

/** The day the newest answer came, as people say it: "today", "Monday", "12 Nov". Empty when no answer says when. */
export function lastCame(t: Table, now: Date = new Date()): string {
  const col = t.columns.indexOf('Submitted');
  const times = col < 0 ? [] : t.rows.map((r) => new Date((r[col] ?? '').replace(' ', 'T')).getTime()).filter(Number.isFinite);
  if (!times.length) return '';
  const last = Math.max(...times), days = daysFrom(last, now);
  if (days === 0) return 'today';
  if (days === -1) return 'yesterday';
  return days < 0 && days > -7 ? weekdayLabel(last, 'long') : dayLabel(last, { now });
}

/** Each question's answers summed up: counts of each choice, a scale's spread and mean, or the latest words. */
export function summarise(f: Form, t: Table): { question: Question; summary: Summary }[] {
  const out: { question: Question; summary: Summary }[] = [];
  const titles = columnsOf(f).slice(f.quiz ? 2 : 1);
  f.questions.filter((q) => q.kind !== 'section').forEach((q, n) => {
    const col = t.columns.indexOf(titles[n]!);
    const values = col < 0 ? [] : t.rows.map((r) => (r[col] ?? '').trim()).filter(Boolean);
    if (q.kind === 'rank') {
      out.push({ question: q, summary: rankSummary(q, values) });
    } else if (q.kind === 'times') {
      const times = (q.choices ?? []).map((time) => ({ time, yes: values.filter((v) => sayOn(v, time) === 'yes').length, maybe: values.filter((v) => sayOn(v, time) === 'maybe').length }));
      const worth = (t: { yes: number; maybe: number }) => t.yes + t.maybe / 2;
      const top = times.reduce<{ time: string; yes: number; maybe: number } | null>((b, t) => (worth(t) > (b ? worth(b) : 0) || (b && worth(t) === worth(b) && t.yes > b.yes) ? t : b), null);
      out.push({ question: q, summary: { kind: 'times', times, best: top?.time ?? null, answered: values.length } });
    } else if (q.kind === 'one' || q.kind === 'many' || q.kind === 'yesno') {
      const parts = q.kind === 'many' ? values.flatMap((v) => v.split(/;\s*/)) : values;
      const known = optionsOf(q);
      const counts = known.map((label) => ({ label, n: parts.filter((p) => same(p, label)).length }));
      const other = parts.filter((p) => !known.some((k) => same(k, p))).length;
      if (other) counts.push({ label: 'Other', n: other });
      out.push({ question: q, summary: { kind: 'counts', counts, answered: values.length } });
    } else if (q.kind === 'scale' || q.kind === 'number') {
      const ns = values.map(Number).filter(Number.isFinite);
      const mean = ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : 0;
      const [lo, hi] = scaleEnds(q);
      const counts = q.kind === 'scale' ? Array.from({ length: hi - lo + 1 }, (_, i) => ({ label: String(lo + i), n: ns.filter((x) => x === lo + i).length })) : undefined;
      out.push({ question: q, summary: { kind: 'numbers', mean, min: ns.length ? Math.min(...ns) : 0, max: ns.length ? Math.max(...ns) : 0, answered: ns.length, ...(counts ? { counts } : {}) } });
    } else {
      out.push({ question: q, summary: { kind: 'words', latest: values.slice(-5).reverse(), answered: values.length } });
    }
  });
  return out;
}

/** A ranking summed up: an answer is the choices best first, joined with "; " in the answers file (a Borda count). */
export function rankSummary(q: Question, values: readonly string[]): Summary {
  const choices = q.choices ?? [];
  const n = choices.length;
  const ranks = choices.map((label) => ({ label, points: 0, firsts: 0 }));
  for (const v of values) {
    v.split(/;\s*/).forEach((pick, i) => {
      const r = ranks.find((x) => same(x.label, pick));
      if (!r) return;
      r.points += Math.max(0, n - 1 - i);
      if (i === 0) r.firsts += 1;
    });
  }
  return { kind: 'ranks', ranks: [...ranks].sort((a, b) => b.points - a.points || b.firsts - a.firsts), answered: values.length };
}

/** A form to start a poll from: one question, results shown to whoever answers. */
export function pollStarter(kind: 'one' | 'times' | 'rank', now = new Date()): Form {
  const q: Question = kind === 'one' ? { id: 'q1', kind, title: 'What do you think?', required: true, choices: ['Option 1', 'Option 2', 'Option 3'] }
    : kind === 'rank' ? { id: 'q1', kind, title: 'Put these in order, best first', required: true, choices: ['Option 1', 'Option 2', 'Option 3'] }
    : { id: 'q2', kind, title: 'When can you meet?', required: true, choices: nextTimes(now) };
  const questions: Question[] = kind === 'times' ? [{ id: 'q1', kind: 'text', title: 'Your name', required: true }, q] : [q];
  return { version: 1, poll: true, questions };
}

/** Ready-made forms to start from (Google Forms' and Microsoft Forms' template gallery), each with its questions written. */
export const FORM_TEMPLATES: readonly { id: string; name: string; line: string; form: () => Form }[] = [
  { id: 'event', name: 'Event sign-up', line: 'Who is coming, how many, and what they need', form: () => ({ version: 1, description: 'Tell us you are coming, and anything we should know.', thanks: 'You are on the list. See you there!', questions: [
    { id: 'q1', kind: 'text', title: 'Your name', required: true },
    { id: 'q2', kind: 'text', title: 'Email', required: true, check: { kind: 'email' } },
    { id: 'q3', kind: 'yesno', title: 'Can you come?', required: true, go: { No: 'end' } },
    { id: 'q4', kind: 'number', title: 'How many are coming, you included?', required: true, check: { kind: 'range', min: 1, max: 10 } },
    { id: 'q5', kind: 'many', title: 'Food you need', choices: ['Vegetarian', 'Vegan', 'Gluten free', 'No nuts'] },
    { id: 'q6', kind: 'long', title: 'Anything else we should know?' },
  ] }) },
  { id: 'feedback', name: 'Feedback', line: 'A score, what went well, and what to change', form: () => ({ version: 1, description: 'A minute of your time helps us do better.', thanks: 'Thank you for telling us.', questions: [
    { id: 'q1', kind: 'scale', title: 'How likely are you to recommend us to a friend?', required: true, min: 0, max: 10, low: 'Not at all', high: 'Very likely' },
    { id: 'q2', kind: 'one', title: 'How was it overall?', required: true, choices: ['Excellent', 'Good', 'Fair', 'Poor'] },
    { id: 'q3', kind: 'long', title: 'What went well?' },
    { id: 'q4', kind: 'long', title: 'What should we change?' },
    { id: 'q5', kind: 'text', title: 'Email, if we may write back', check: { kind: 'email' } },
  ] }) },
  { id: 'job', name: 'Job application', line: 'Contact details, experience, a CV and when they can start', form: () => ({ version: 1, description: 'Apply in a few minutes. We read every application.', thanks: 'Thank you for applying. We will be in touch within two weeks.', questions: [
    { id: 'q1', kind: 'section', title: 'About you' },
    { id: 'q2', kind: 'text', title: 'Full name', required: true },
    { id: 'q3', kind: 'text', title: 'Email', required: true, check: { kind: 'email' } },
    { id: 'q4', kind: 'text', title: 'Phone' },
    { id: 'q5', kind: 'text', title: 'Portfolio or LinkedIn', check: { kind: 'link' } },
    { id: 'q6', kind: 'section', title: 'Your experience' },
    { id: 'q7', kind: 'one', title: 'Years of experience in this kind of work', required: true, choices: ['Less than 1', '1 to 3', '3 to 5', '5 to 10', 'More than 10'] },
    { id: 'q8', kind: 'long', title: 'Why do you want this job?', required: true, check: { kind: 'length', min: 50, max: 2000 } },
    { id: 'q9', kind: 'file', title: 'Your CV', required: true },
    { id: 'q10', kind: 'date', title: 'When could you start?' },
  ] }) },
  { id: 'inspection', name: 'Inspection checklist', line: 'Site, date, pass or fail checks, photos and notes', form: () => ({ version: 1, description: 'One form per visit. Mark each check and add a photo of anything that fails.', questions: [
    { id: 'q1', kind: 'text', title: 'Site or room', required: true },
    { id: 'q2', kind: 'date', title: 'Date of the inspection', required: true },
    { id: 'q3', kind: 'text', title: 'Inspected by', required: true },
    { id: 'q4', kind: 'yesno', title: 'Fire exits clear and signed', required: true },
    { id: 'q5', kind: 'yesno', title: 'Extinguishers in date', required: true },
    { id: 'q6', kind: 'yesno', title: 'First aid kit stocked', required: true },
    { id: 'q7', kind: 'yesno', title: 'Floors and walkways free of trip hazards', required: true },
    { id: 'q8', kind: 'file', title: 'Photo of anything that failed' },
    { id: 'q9', kind: 'long', title: 'Notes and actions' },
  ] }) },
  { id: 'contact', name: 'Contact us', line: 'Name, email, what it is about, and the message', form: () => ({ version: 1, thanks: 'Thanks, we will reply soon.', questions: [
    { id: 'q1', kind: 'text', title: 'Your name', required: true },
    { id: 'q2', kind: 'text', title: 'Email', required: true, check: { kind: 'email' } },
    { id: 'q3', kind: 'one', title: 'What is it about?', required: true, choices: ['A question', 'An order', 'Something not working', 'Something else'] },
    { id: 'q4', kind: 'long', title: 'Your message', required: true, check: { kind: 'length', min: 10, max: 5000 } },
  ] }) },
];

// ---- Answer files from the standalone page -----------------------------------------------------------------------

/** What the form's own page gives back when someone sends it: their answers, and any files inside as base64. */
export interface AnswerFile { mobiusForm: 1; form: string; submitted: string; answers: Answers; files?: Record<string, { name: string; data: string }> }
export function readAnswerFile(text: string): AnswerFile | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.mobiusForm !== 1 || !r.answers || typeof r.answers !== 'object') return null;
  const answers: Answers = {};
  for (const [k, v] of Object.entries(r.answers as Record<string, unknown>)) {
    if (typeof v === 'string') answers[k] = v;
    else if (Array.isArray(v)) answers[k] = v.filter((x): x is string => typeof x === 'string');
  }
  const files: Record<string, { name: string; data: string }> = {};
  if (r.files && typeof r.files === 'object') {
    for (const [k, v] of Object.entries(r.files as Record<string, unknown>)) {
      const o = v as Record<string, unknown> | null;
      if (o && typeof o.name === 'string' && typeof o.data === 'string') files[k] = { name: o.name, data: o.data };
    }
  }
  return { mobiusForm: 1, form: str(r.form), submitted: str(r.submitted), answers, ...(Object.keys(files).length ? { files } : {}) };
}

/** A file's name as kept beside the form: safe for any disk, and marked with when it came. */
export function keptName(when: string, name: string): string {
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(-80) || 'file';
  return `${when.replace(/[^0-9]/g, '').slice(0, 14)} ${safe}`;
}

/** A date and time as the answers file keeps it: local, to the second ("2026-12-09 14:05:31"). */
export function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
