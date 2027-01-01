/** Pointing at the text, finding and replacing, and going to a line. */
import { segmentStart } from '../code-wrap';
import { type MouseEvent as ReactMouseEvent, useEffect, useRef } from 'react';
import { keptView } from '../../../common/pages/doc-places';
import { IS_MAC, type FindOptions, findAll, replacement } from '../code-edit';
import { lineStarts, lineEnd, colAt, cursor, wordAt, lineOf, normalize, replaceSpans } from '../code-doc';
import { offsetOf } from '../code-lsp';
import { boxSels } from '../code-box';
import { PAD_TOP, PAD_LEFT } from './parts';
import type { WithTyping } from './useTyping';
import type { Later } from './later';

export function usePointing(w: WithTyping, later: Later) {
  const {
    content, doc, geo, LINE, cw, TAB, hintsRef, hoverTimer, setHover, complete, completeAsk, setComplete, sig, sigAsk, sigTimer,
    setSig, smart, input, place, foldAt, primary, setFound, redraw, reveal, apply, setBar, history, openAround, jump,
    lsp, path, code,
  } = w;
  // —— The pointer ——
  const posAt = (clientX: number, clientY: number): number => {
    const el = content.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const st = lineStarts(doc.current.text);
    const g = geo.current;
    const row = Math.max(0, Math.min(g.rows.length - 1, Math.floor((clientY - r.top - PAD_TOP) / LINE)));
    const line = Math.min(st.length - 1, g.rows[row] ?? 0);
    const lineText = doc.current.text.slice(st[line], lineEnd(doc.current.text, st, line));
    const b = g.breaks.get(line);
    if (b) {
      // A wrapped line: the part on the row clicked.
      const seg = Math.max(0, row - (g.rowOf[line] ?? 0));
      const from = segmentStart(b, seg);
      const last = seg >= b.length;
      const part = lineText.slice(from, last ? undefined : b[seg]);
      const col = colAt(part, (clientX - r.left - PAD_LEFT) / cw, TAB);
      return st[line]! + from + (last ? col : Math.min(col, Math.max(0, part.length - 1)));
    }
    return st[line]! + colAt(lineText, (clientX - r.left - PAD_LEFT) / cw, TAB, hintsRef.current.get(line));
  };
  const onMouseDown = (e: ReactMouseEvent) => {
    const { goDefinition } = later;
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.ed-hover, .ed-complete, .ed-rename, .ed-peek, .ed-inline')) return;
    e.preventDefault();
    window.clearTimeout(hoverTimer.current);
    setHover(null);
    if (complete) { completeAsk.current += 1; setComplete(null); }
    window.clearTimeout(sigTimer.current);
    if (sig) { sigAsk.current += 1; setSig(null); }
    // Ctrl+click (⌘-click on a Mac) goes to where the word is defined, as in VS Code.
    if ((IS_MAC ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && smart) { input.current?.focus({ preventScroll: true }); const at = posAt(e.clientX, e.clientY); place({ ...doc.current, sels: [cursor(at)], primary: 0 }); void goDefinition(at); return; }
    const more = (e.target as HTMLElement).closest<HTMLElement>('.ed-fold-more');
    if (more) { foldAt(Number(more.dataset.line), false); return; }
    input.current?.focus({ preventScroll: true });
    // Shift+Alt+drag selects a column (a box): the same screen columns on each line, one selection per line.
    if (e.shiftKey && e.altKey && geo.current.breaks.size === 0 && content.current) {
      const box = content.current.getBoundingClientRect();
      const spot = (x: number, y: number) => {
        const g = geo.current;
        const row = Math.max(0, Math.min(g.rows.length - 1, Math.floor((y - box.top - PAD_TOP) / LINE)));
        return { line: Math.min(lineStarts(doc.current.text).length - 1, g.rows[row] ?? 0), col: Math.max(0, Math.round((x - box.left - PAD_LEFT) / cw)) };
      };
      const from = spot(e.clientX, e.clientY);
      const draw = (x: number, y: number) => {
        const to = spot(x, y);
        const sels = boxSels(doc.current.text, lineStarts(doc.current.text), from.line, from.col, to.line, to.col, TAB);
        if (sels.length > 0) place({ ...doc.current, sels, primary: sels.length - 1 });
      };
      draw(e.clientX, e.clientY);
      const move = (m: MouseEvent) => draw(m.clientX, m.clientY);
      const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      return;
    }
    const at = posAt(e.clientX, e.clientY);
    const s = doc.current;
    const t = s.text;
    let anchorSpan: [number, number] = [at, at];
    if (e.detail === 2) anchorSpan = wordAt(t, at);
    else if (e.detail >= 3) { const st = lineStarts(t); const l = lineOf(st, at); anchorSpan = [st[l]!, st[l + 1] ?? t.length]; }
    const adding = e.altKey && !e.shiftKey;
    const base = adding ? s.sels : [];
    const startAnchor = e.shiftKey && !adding ? primary.anchor : anchorSpan[0];
    const set = (head: number) => {
      const fwd = head >= anchorSpan[0];
      const sel = e.shiftKey && !adding ? { anchor: startAnchor, head } : fwd ? { anchor: anchorSpan[0], head: Math.max(head, anchorSpan[1]) } : { anchor: anchorSpan[1], head };
      const n = normalize([...base, sel], base.length);
      place({ ...doc.current, sels: n.sels, primary: n.primary });
    };
    set(e.detail >= 2 ? anchorSpan[1] : at);
    const move = (m: MouseEvent) => set(posAt(m.clientX, m.clientY));
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  // —— Find and Go to line ——
  const onFind = (query: string, opts: FindOptions, at: number) => {
    const marks = findAll(doc.current.text, query, opts);
    setFound({ marks, at });
    const hit = marks[at];
    if (hit) { doc.current = { ...doc.current, sels: [{ anchor: hit[0], head: hit[1] }], primary: 0 }; redraw(); requestAnimationFrame(() => reveal(true)); }
  };
  const onReplace = (query: string, opts: FindOptions, withText: string, at: number) => {
    const s = doc.current;
    const marks = findAll(s.text, query, opts);
    const hit = marks[at];
    if (!hit) return;
    apply(replaceSpans(s, [hit], [replacement(s.text, hit, query, withText, opts)]), 'replace');
    // The match after it is next: its place shifted by what was put in.
    const next = findAll(doc.current.text, query, opts);
    const from = hit[0] + replacement(s.text, hit, query, withText, opts).length;
    const i = Math.max(0, next.findIndex(([a]) => a >= from));
    setFound({ marks: next, at: i });
    const n = next[i];
    if (n) { doc.current = { ...doc.current, sels: [{ anchor: n[0], head: n[1] }], primary: 0 }; redraw(); requestAnimationFrame(() => reveal(true)); }
  };
  const onReplaceAll = (query: string, opts: FindOptions, withText: string) => {
    const s = doc.current;
    const marks = findAll(s.text, query, opts, 100_000);
    if (marks.length === 0) return;
    apply(replaceSpans(s, marks, marks.map((m) => replacement(s.text, m, query, withText, opts))), 'replace');
    setFound({ marks: [], at: 0 });
  };
  const onSelectAll = (query: string, opts: FindOptions) => {
    const marks = findAll(doc.current.text, query, opts);
    if (marks.length === 0) return;
    setBar(null);
    setFound({ marks: [], at: 0 });
    place({ ...doc.current, sels: marks.map(([a, b]) => ({ anchor: a, head: b })), primary: marks.length - 1 });
    input.current?.focus({ preventScroll: true });
  };
  const closeBar = () => {
    setBar(null);
    setFound({ marks: [], at: 0 });
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  };
  const goLine = (line: number) => {
    const st = lineStarts(doc.current.text);
    const at = st[Math.max(0, Math.min(line - 1, st.length - 1))]!;
    setBar(null);
    history.current.seal();
    doc.current = { ...doc.current, sels: [cursor(at)], primary: 0 };
    openAround(lineOf(st, at));
    redraw();
    input.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => reveal(true));
  };
  if (jump) jump.current = goLine;

  // —— Language smarts ——
  // A place sent from elsewhere (go to definition, the Problems panel): the cursor goes there once its file is open.
  // A file opened again is at the line it was left on, without taking the keys.
  const openedAs = useRef('');
  useEffect(() => {
    const sent = lsp?.takePending(path), file = `${code.project}/${path}`, fresh = openedAs.current !== file;
    openedAs.current = file;
    const left = !sent && fresh && doc.current.sels.every((s) => s.anchor === 0 && s.head === 0) ? keptView<[number, number]>(`code:${file}`) : null;
    const p = sent ?? (left && left[0] + left[1] > 0 ? { line: left[0], character: left[1] } : null);
    if (!p) return;
    const st = lineStarts(doc.current.text);
    const at = offsetOf(st, doc.current.text.length, p.line, p.character);
    history.current.seal();
    doc.current = { ...doc.current, sels: [cursor(at)], primary: 0 };
    openAround(lineOf(st, at));
    redraw();
    if (sent) input.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => reveal(true));
  }, [path, lsp?.pendingVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const placeOf = (at: number): [number, number] => {
    const st = lineStarts(doc.current.text);
    const l = lineOf(st, at);
    return [l, at - st[l]!];
  };
  return {
    posAt, onMouseDown, onFind, onReplace, onReplaceAll, onSelectAll, closeBar, goLine, placeOf,
  };
}

export type WithPointing = WithTyping & ReturnType<typeof usePointing>;
