/** Renaming, formatting, problems and changes, and the box shown over a word. */
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { ChangeMark } from '../code-view';
import { wordAt, lineStarts, replaceSpans, lineOf, selFrom, selTo, applyChanges, cursor } from '../code-doc';
import { spansOf, offsetOf } from '../code-lsp';
import { formatLines } from '../code-format-range';
import { HOVER_DELAY } from './parts';
import type { WithInlineEdit } from './useInlineEdit';

export function textCommands(w: WithInlineEdit) {
  const {
    doc, smart, setHover, setComplete, setRename, rename, input, lsp, placeOf, setNote, path, apply, fileProblems,
    place, problemsAt, setPeek, changes, hoverTimer, posAt,
  } = w;
  const startRename = () => {
    const s = doc.current;
    const [a, b] = wordAt(s.text, s.sels[s.primary]!.head);
    if (a === b || !smart) return;
    setHover(null);
    setComplete(null);
    setRename({ from: a, to: b });
  };
  const doRename = async (value: string) => {
    const r = rename;
    setRename(null);
    input.current?.focus({ preventScroll: true });
    const name = value.trim();
    if (!lsp || !r || !name || name === doc.current.text.slice(r.from, r.to)) return;
    const [line, character] = placeOf(r.from);
    const answer = await lsp.ask('rename', line, character, name);
    if (!answer.ok) { setNote(answer.message ?? 'This cannot be renamed'); return; }
    const files = (answer.files ?? []).filter((f) => f.edits.length > 0);
    const here = files.filter((f) => f.path === path).flatMap((f) => f.edits);
    if (here.length > 0) {
      const s = doc.current;
      const spans = spansOf(s.text, lineStarts(s.text), here);
      apply(replaceSpans(s, spans.map((x) => [x.from, x.to]), spans.map((x) => x.insert)), 'rename');
    }
    await lsp.applyElsewhere(files.filter((f) => f.path !== path));
    setNote(files.length > 1 ? `Renamed in ${files.length} files` : 'Renamed');
  };
  /** Formats the file, or with text selected only the selected lines (the rest of the file is left as it was). */
  const format = async (selectionOnly = false) => {
    if (!lsp?.canFormat) return;
    const asked = doc.current;
    const answer = await lsp.ask('format', 0, 0);
    if (!answer.ok) { setNote(answer.message ?? 'This file cannot be formatted'); return; }
    const s = doc.current;
    if (s.text !== asked.text) return; // Typed meanwhile: the answer is about other text.
    const spans = spansOf(s.text, lineStarts(s.text), answer.edits ?? []);
    if (spans.length === 0) { setNote('Already formatted'); return; }
    if (selectionOnly) {
      const st = lineStarts(s.text);
      const p = s.sels[s.primary]!;
      const first = lineOf(st, selFrom(p));
      const to = selTo(p);
      // A selection ending at the start of a line does not take that line.
      const last = Math.max(first, lineOf(st, to) - (to > selFrom(p) && to === st[lineOf(st, to)] ? 1 : 0));
      const whole = applyChanges(s.text, spans.map((x) => ({ from: x.from, to: x.to, insert: x.insert })));
      const next = formatLines(s.text, whole, first, last);
      if (next === s.text) { setNote('The selected lines are already formatted'); return; }
      let a = 0;
      while (a < s.text.length && a < next.length && s.text[a] === next[a]) a++;
      let b = 0;
      while (b < s.text.length - a && b < next.length - a && s.text[s.text.length - 1 - b] === next[next.length - 1 - b]) b++;
      apply(replaceSpans(s, [[a, s.text.length - b]], [next.slice(a, next.length - b)]), 'format');
      setNote(last > first ? `Formatted lines ${first + 1}-${last + 1}` : `Formatted line ${first + 1}`);
      return;
    }
    apply(replaceSpans(s, spans.map((x) => [x.from, x.to]), spans.map((x) => x.insert)), 'format');
  };
  /** Shift+Alt+O: the file's imports sorted and the unused ones taken out, by its language server. */
  const organize = async () => {
    if (lsp?.status.kind !== 'server') { setNote('Organizing imports needs a language server for this file'); return; }
    const s0 = doc.current;
    const answer = await lsp.ask('organize', lineStarts(s0.text).length, 0);
    if (!answer.ok) { setNote(answer.message ?? 'Imports could not be organized'); return; }
    const s = doc.current;
    const spans = spansOf(s.text, lineStarts(s.text), answer.edits ?? []);
    if (spans.length === 0) { setNote('Imports already organized'); return; }
    apply(replaceSpans(s, spans.map((x) => [x.from, x.to]), spans.map((x) => x.insert)), 'organize');
  };
  /** F8 and Shift+F8: the next problem in this file, its message shown where it is. */
  const nextProblem = (dir: 1 | -1) => {
    const s = doc.current;
    const st = lineStarts(s.text);
    const at = [...new Set(fileProblems.map((p) => offsetOf(st, s.text.length, p.line, p.character)))].sort((a, b) => a - b);
    if (at.length === 0) { setNote('No problems in this file'); return; }
    const h = s.sels[s.primary]!.head;
    const t = dir > 0 ? at.find((o) => o > h) ?? at[0]! : [...at].reverse().find((o) => o < h) ?? at[at.length - 1]!;
    place({ ...s, sels: [cursor(t)], primary: 0 });
    setHover({ at: t, text: '', problems: problemsAt(t) });
  };
  /** Puts one change back as the last commit had it, as a step of its own. */
  const revertChange = (m: ChangeMark) => {
    const s = doc.current;
    const t = s.text;
    const st = lineStarts(t);
    setPeek(null);
    input.current?.focus({ preventScroll: true });
    let from: number;
    let to: number;
    let insert: string;
    if (m.kind === 'delete' && m.atEnd) {
      from = to = t.length;
      const nl = t.endsWith('\n');
      insert = `${nl || t === '' ? '' : '\n'}${m.removed.join('\n')}${nl ? '\n' : ''}`;
    } else if (m.kind === 'delete') {
      from = to = st[Math.min(m.first, st.length - 1)]!;
      insert = m.removed.map((l) => `${l}\n`).join('');
    } else {
      from = st[m.first] ?? t.length;
      to = m.last + 1 < st.length ? st[m.last + 1]! : t.length;
      insert = m.removed.map((l) => `${l}\n`).join('');
      if (to === t.length && !t.endsWith('\n')) insert = insert.replace(/\n$/, '');
      if (m.removed.length === 0 && to === t.length && from > 0 && !t.endsWith('\n')) from -= 1;
    }
    apply(replaceSpans(s, [[from, to]], [insert]), 'revert');
  };
  /** Alt+F5 and Shift+Alt+F5: the next change since the last commit, shown with what was there. */
  const nextChange = (dir: 1 | -1) => {
    if (changes.length === 0) { setNote('No changes since the last commit'); return; }
    const line = lineOf(lineStarts(doc.current.text), doc.current.sels[doc.current.primary]!.head);
    const i = dir > 0 ? changes.findIndex((c) => c.first > line) : changes.map((c) => c.last < line).lastIndexOf(true);
    const k = i >= 0 ? i : dir > 0 ? 0 : changes.length - 1;
    const st = lineStarts(doc.current.text);
    place({ ...doc.current, sels: [cursor(st[Math.min(changes[k]!.first, st.length - 1)]!)], primary: 0 });
    setPeek(k);
  };
  const showHover = async (at: number) => {
    const s = doc.current;
    const [a, b] = wordAt(s.text, at);
    const here = problemsAt(at);
    if (a === b && here.length === 0) { setHover(null); return; }
    let said = '';
    if (smart && a !== b && lsp) {
      const [line, character] = placeOf(at);
      const answer = await lsp.ask('hover', line, character);
      if (answer.ok) said = answer.text ?? '';
    }
    if (!said && here.length === 0) { setHover(null); return; }
    setHover({ at: a < b ? a : at, text: said, problems: here });
  };
  const onMouseMove = (e: ReactMouseEvent) => {
    if (e.buttons || !lsp) return;
    if ((e.target as HTMLElement).closest('.ed-hover, .ed-complete, .ed-rename, .ed-inline')) { window.clearTimeout(hoverTimer.current); return; }
    window.clearTimeout(hoverTimer.current);
    const { clientX, clientY } = e;
    hoverTimer.current = window.setTimeout(() => void showHover(posAt(clientX, clientY)), HOVER_DELAY);
  };
  return {
    startRename, doRename, format, organize, nextProblem, revertChange, nextChange, onMouseMove,
  };
}

export type WithTextCommands = WithInlineEdit & ReturnType<typeof textCommands>;
