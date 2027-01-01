import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { saidTimes, type SaidTime } from '../../common/time/said-times';

/**
 * Times and phone numbers in a note, underlined where they stand as Mail does in an email: a time opens its day with the
 * event ready to add, a number offers to call it. Only marks over the words: the note's file is never changed.
 */
export type NoteMark = { kind: 'time'; from: number; to: number; time: SaidTime } | { kind: 'phone'; from: number; to: number; phone: string };

/** Written as a phone is: with its +, its area in brackets, or in groups. Digits alone could be an order or an account. */
const PHONE = /(?<![\w.,/#+@-]|\d )(?:\+\d{1,3}[ .-]?(?:\(\d{1,4}\)[ .-]?)?\d{1,4}(?:[ .-]?\d{2,4}){1,4}|\(\d{3,5}\) ?\d{3,4}[ .-]?\d{3,4}|\d{3}[-.]\d{3}[-.]\d{4}|0\d{2,4} \d{3,4} ?\d{3,4})(?![\w/@]|[-.]\d| \d)/g;
/** What a number is when these come before it. */
const NOT_A_PHONE = /\b(?:vat|reg|account|acct|iban|order|invoice|ref|serial|part|isbn|fax)\b[^,|;]{0,16}$/i;

export function phonesSaid(text: string): { from: number; to: number; phone: string }[] {
  const out: { from: number; to: number; phone: string }[] = [];
  for (const hit of text.matchAll(PHONE)) {
    const count = hit[0].replace(/\D/g, '').length;
    if (count < 9 || count > 15 || NOT_A_PHONE.test(text.slice(0, hit.index))) continue;
    out.push({ from: hit.index, to: hit.index + hit[0].length, phone: hit[0] });
  }
  return out;
}

const WEEK_AND_MORE = 8;
/**
 * The times in a line of a note, still to come. "January 7 at 3pm" means the same whenever it was written; "tomorrow at
 * 3pm" only counts in a line written now (`fresh`), as a note does not say when each of its lines was.
 */
export function timesInNote(text: string, now: Date, fresh: boolean): SaidTime[] {
  if (!/\d|noon|midday/i.test(text)) return [];
  const times = saidTimes(text, now, now);
  if (fresh || times.length === 0) return times;
  const before = saidTimes(text, new Date(now.getFullYear(), now.getMonth(), now.getDate() - WEEK_AND_MORE), now);
  return times.filter((t) => before.some((b) => b.from === t.from && b.to === t.to && b.start === t.start));
}

/** A name for the event a line makes: the line without its time, or the note's title when nothing much is left. */
export function eventNameIn(line: string, time: { from: number; to: number }, title: string): string {
  const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
  // Someone's number is not part of the name (the same length, so the time stays where it is).
  for (const p of phonesSaid(line)) line = line.slice(0, p.from) + ' '.repeat(p.to - p.from) + line.slice(p.to);
  const before = tidy(line.slice(0, time.from)).replace(/(?:^|\s)(?:on|at|by|from|for|is|@|the)$/i, '').replace(/[\s,;:(–-]+$/, '');
  // A stop right after the time ends its sentence.
  const rest = tidy(line.slice(time.to));
  const after = /^[.!?]/.test(rest) ? '' : rest.replace(/^[\s,;:)–-]+/, '').replace(/[\s,;:(–-]+$/, '');
  // The sentence the time is in, not the ones around it.
  const name = tidy(`${before.split(/[.!?]\s+/).at(-1) ?? ''} ${after.split(/[.!?](?:\s|$)/)[0] ?? ''}`);
  return /\p{L}{2}/u.test(name) ? name.slice(0, 120) : title;
}

/** A block's words, a character for each place in it, so a place in the words is a place in the block. */
export const wordsOf = (block: PmNode): string => block.textBetween(0, block.content.size, undefined, '\ufffc');

interface Found { day: string; fresh: boolean; marks: NoteMark[] }
// A block that did not change is the same object after an edit, so only what was typed in is read again.
const read = new WeakMap<PmNode, Found>();

export function marksIn(block: PmNode, now: Date, fresh: boolean): NoteMark[] {
  const day = now.toDateString();
  const had = read.get(block);
  if (had && had.day === day && had.fresh === fresh) return had.marks;
  const text = wordsOf(block);
  const taken: { from: number; to: number }[] = [];
  // A link or code already is something, and keeps its own look.
  block.forEach((node, at) => { if (node.marks.some((m) => m.type.name === 'link' || m.type.name === 'code')) taken.push({ from: at, to: at + node.nodeSize }); });
  const free = (m: { from: number; to: number }) => !taken.some((t) => m.from < t.to && m.to > t.from);
  const marks: NoteMark[] = timesInNote(text, now, fresh).filter(free).map((time) => ({ kind: 'time', from: time.from, to: time.to, time }));
  taken.push(...marks);
  for (const p of phonesSaid(text)) if (free(p)) marks.push({ kind: 'phone', ...p });
  read.set(block, { day, fresh, marks });
  return marks;
}

interface Drawn { marks: DecorationSet; /** The lines written since the note was opened here. */ fresh: ReadonlySet<string> }
export const whenKey = new PluginKey<Drawn>('note-when');

function draw(doc: PmNode, fresh: ReadonlySet<string>): DecorationSet {
  const now = new Date();
  const out: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'codeBlock') return false;
    if (!node.isTextblock) return true;
    for (const m of marksIn(node, now, fresh.size > 0 && fresh.has(node.textContent))) {
      // No `title`: the tooltips take it off the element, and the editor would draw it again, and so on without end.
      out.push(Decoration.inline(pos + 1 + m.from, pos + 1 + m.to, { class: `note-said note-said-${m.kind}` }, { mark: m, block: pos }));
    }
    return false;
  });
  return DecorationSet.create(doc, out);
}

/** The mark at a place in the page, the block it is in, and where it stands. */
export function saidAt(state: EditorState, pos: number): { mark: NoteMark; line: string; from: number; to: number } | null {
  const hit = whenKey.getState(state)?.marks.find(pos, pos).find((d) => d.from <= pos && d.to >= pos);
  if (!hit) return null;
  const line = state.doc.resolve(hit.from).parent;
  return { mark: (hit.spec as { mark: NoteMark }).mark, line: wordsOf(line).replace(/\ufffc/g, ' '), from: hit.from, to: hit.to };
}

/** The words of each line in a page. */
function linesOf(doc: PmNode): Set<string> {
  const out = new Set<string>();
  doc.descendants((node) => { if (node.isTextblock) out.add(node.textContent); return !node.isTextblock; });
  return out;
}

export const NoteWhen = Extension.create({
  name: 'noteWhen',
  addProseMirrorPlugins() {
    return [new Plugin<Drawn>({
      key: whenKey,
      state: {
        init: (_, state) => ({ marks: draw(state.doc, new Set()), fresh: new Set() }),
        apply: (tr, old, before) => {
          if (!tr.docChanged) return old;
          // A page being put in the editor, or a change made elsewhere, is not the person writing now.
          if (tr.getMeta('mobius-load') || tr.getMeta('addToHistory') === false) return { marks: draw(tr.doc, old.fresh), fresh: old.fresh };
          const fresh = new Set<string>();
          const written: [number, number][] = [];
          tr.mapping.maps.forEach((map, i) => map.forEach((_a, _b, from, to) => {
            const rest = tr.mapping.slice(i + 1);
            written.push([rest.map(from, -1), rest.map(to, 1)]);
          }));
          // Ticking a line, or Enter at its end, does not write it again.
          const were = linesOf(before.doc);
          tr.doc.descendants((node, pos) => {
            if (!node.isTextblock) return true;
            const words = node.textContent;
            if (words && (old.fresh.has(words) || (!were.has(words) && written.some(([a, b]) => a < pos + node.nodeSize && b > pos)))) fresh.add(words);
            return false;
          });
          return { marks: draw(tr.doc, fresh), fresh };
        },
      },
      props: { decorations: (state) => whenKey.getState(state)?.marks },
    })];
  },
});
