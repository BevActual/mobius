/**
 * A page in Lab (docs/agent/lab.md): a sentence, and what is changed in the model while it is read. The model itself is
 * never changed, so a page is a recipe. Layers and heads are counted from 1 as they are shown, words of the sentence from 0.
 */
import type { LabChange } from '@mobius/shared';

export const LAYERS = 28, HEADS = 16, ROWS = 128, COLUMNS = 1024;
/** Where a nudge works best in Qwen3 0.6B: what a word means is worked out by then, and not yet used. */
export const NUDGE_LAYER = 11;
export interface LabPage { text: string; changes: LabChange[]; /** What else the file holds, kept as it is. */ rest: Record<string, unknown> }
export type Nudge = Extract<LabChange, { kind: 'nudge' }>;
export type NumberChange = Extract<LabChange, { kind: 'number' }>;

const whole = (v: unknown, from: number, to: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= from && v <= to;
const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function changeOf(v: unknown): LabChange | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  if (!whole(c['layer'], 1, LAYERS)) return null;
  const layer = c['layer'];
  if (c['kind'] === 'nudge') return whole(c['word'], 0, 99) && typeof c['toward'] === 'string' && c['toward'].trim() && real(c['by']) ? { kind: 'nudge', layer, word: c['word'], toward: c['toward'].trim().slice(0, 40), by: Math.min(1, Math.max(0, c['by'])) } : null;
  if (!whole(c['head'], 1, HEADS)) return null;
  if (c['kind'] === 'headOff') return { kind: 'headOff', layer, head: c['head'] };
  if (c['kind'] === 'number') return whole(c['row'], 1, ROWS) && whole(c['column'], 1, COLUMNS) && real(c['to']) ? { kind: 'number', layer, head: c['head'], row: c['row'], column: c['column'], to: c['to'] } : null;
  return null;
}

/** The page in a file's text, with how many of its changes can't be made. Null when it is not a page of Lab's. */
export function parseLab(text: string): { page: LabPage; left: number } | null {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v) || typeof (v as LabPage).text !== 'string') return null;
  const { text: sentence, changes: all, ...rest } = v as Record<string, unknown>;
  const given = Array.isArray(all) ? all : [], changes = given.map(changeOf).filter((c) => c !== null);
  return { page: { text: sentence as string, changes, rest }, left: given.length - changes.length };
}
export const writeLab = (p: LabPage): string => `${JSON.stringify({ version: 1, model: 'qwen3-0.6b', ...p.rest, text: p.text, changes: p.changes }, null, 2)}\n`;

export const nudgeOf = (p: LabPage): Nudge | undefined => p.changes.find((c) => c.kind === 'nudge');
/** One nudge a page: the new one takes the old one's place, and one of nothing is none. */
export const withNudge = (p: LabPage, n: Nudge | null): LabPage => ({ ...p, changes: [...(n && n.by > 0 ? [n] : []), ...p.changes.filter((c) => c.kind !== 'nudge')] });
export const isHeadOff = (p: LabPage, layer: number, head: number): boolean => p.changes.some((c) => c.kind === 'headOff' && c.layer === layer && c.head === head);
export const withHead = (p: LabPage, layer: number, head: number, off: boolean): LabPage => ({ ...p, changes: [...p.changes.filter((c) => !(c.kind === 'headOff' && c.layer === layer && c.head === head)), ...(off ? [{ kind: 'headOff' as const, layer, head }] : [])] });
export interface Place { layer: number; head: number; row: number; column: number }
const same = (c: LabChange, at: Place) => c.kind === 'number' && c.layer === at.layer && c.head === at.head && c.row === at.row && c.column === at.column;
export const numberAt = (p: LabPage, at: Place): number | undefined => p.changes.filter((c) => c.kind === 'number').find((c) => same(c, at))?.to;
export const withNumber = (p: LabPage, at: Place, to: number | null): LabPage => ({ ...p, changes: [...p.changes.filter((c) => !same(c, at)), ...(to === null ? [] : [{ kind: 'number' as const, ...at, to }])] });
/** Another sentence: a nudge was about a word of the old one, so it goes. */
export const withText = (p: LabPage, text: string): LabPage => ({ ...withNudge(p, null), text });

/** The pieces of a sentence put together as its words. */
export function wordsOf(pieces: readonly { text: string; word: number }[]): string[] {
  const words: string[] = [];
  for (const p of pieces) words[p.word] = (words[p.word] ?? '') + p.text;
  return words.map((w) => w.trim());
}
/** A word as it is shown: some of what a model says is only a space or a new line. */
export const shown = (word: string): string => (word.trim() ? word.trim().replace(/_{3,}/g, '___') : word.includes('\n') ? 'new line' : 'space');
export const percent = (p: number): string => (p > 0 && p < 0.005 ? 'under 1%' : `${Math.round(p * 100)}%`);

/** What is changed, in words. */
export function changeWords(c: LabChange, words: readonly string[]): string {
  if (c.kind === 'nudge') return `“${words[c.word] ?? `Word ${c.word + 1}`}” toward “${c.toward}” at layer ${c.layer}`;
  if (c.kind === 'headOff') return `Head ${c.head} of layer ${c.layer} off`;
  return `A number in head ${c.head} of layer ${c.layer}`;
}

/** How much a layer matters to an answer: 0 when the answer is as likely without it, 1 when it is gone. */
export const weightOf = (chance: number, without: number): number => (chance > 0 ? Math.max(0, Math.min(1, 1 - without / chance)) : 0);

/** What a head does at the last word, in a sentence. */
export function looksWords(row: readonly number[], pieces: readonly { text: string }[]): string {
  const at = pieces.length - 1;
  let best = 0;
  for (let i = 1; i <= at; i += 1) if ((row[i] ?? 0) > (row[best] ?? 0)) best = i;
  const name = (i: number) => `“${shown(pieces[i]?.text ?? '')}”`;
  if (best === at) return `At ${name(at)}, this head looks mostly at the word itself.`;
  return `At ${name(at)}, this head looks back at ${name(best)} most.${best === 0 ? ' The first word is often where a head looks when it has nothing to do.' : ''}`;
}
