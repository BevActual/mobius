/** What a language server helps with: completing, going to a definition, references and quick fixes. */
import { lineStarts, applyChanges, cursor, wordAt, lineOf, replaceSpans } from '../code-doc';
import { type CodeProblem, type CodeCompletion, isNotesFailure, type CodeAction } from '@mobius/shared';
import { offsetOf, spansOf } from '../code-lsp';
import { problemAt } from '../code-mobius';
import { wordStartBefore, COMPLETE_DELAY } from './parts';
import type { WithPointing } from './usePointing';
import type { Later } from './later';

export function languageActions(w: WithPointing, later: Later) {
  const {
    doc, fileProblems, completeTimer, lsp, completes, placeOf, completeAsk, setComplete, sigTimer, smart, sigAsk,
    setSig, apply, setNote, path, code, setHover, setDefPeek, geo, setRefs, content, xOf, yOf, LINE, input, onFix,
    setMenu,
  } = w;
  const problemsAt = (at: number): CodeProblem[] => {
    const st = lineStarts(doc.current.text);
    const n = doc.current.text.length;
    return fileProblems.filter((p) => {
      const a = offsetOf(st, n, p.line, p.character);
      const b = offsetOf(st, n, p.endLine, p.endCharacter);
      return a <= at && at <= Math.max(b, a + 1);
    });
  };
  const askComplete = async (trigger?: string) => {
    window.clearTimeout(completeTimer.current);
    if (!lsp || !completes) return;
    const s = doc.current;
    if (s.sels.length !== 1 || s.sels[0]!.anchor !== s.sels[0]!.head) return;
    const at = s.sels[0]!.head;
    const [line, character] = placeOf(at);
    const n = ++completeAsk.current;
    const answer = await lsp.ask('complete', line, character, trigger);
    if (n !== completeAsk.current) return;
    if (!answer.ok || !answer.items?.length) { setComplete(null); return; }
    setComplete({ items: answer.items, line, min: wordStartBefore(s.text, at), index: 0 });
  };
  const askSignature = async (trigger?: string) => {
    window.clearTimeout(sigTimer.current);
    if (!lsp || !smart) return;
    const s = doc.current;
    if (s.sels.length !== 1 || s.sels[0]!.anchor !== s.sels[0]!.head) { sigAsk.current += 1; setSig(null); return; }
    const [line, character] = placeOf(s.sels[0]!.head);
    const n = ++sigAsk.current;
    const answer = await lsp.ask('signature', line, character, trigger);
    if (n !== sigAsk.current) return;
    if (!answer.ok || !answer.signatures?.length) { setSig(null); return; }
    const signatures = answer.signatures;
    // The same call keeps the overload stepped to; a new one starts at the server's choice.
    setSig((was) => ({ signatures, more: answer.more ?? 0, index: was && was.signatures.length === signatures.length && was.signatures.every((x, i) => x.label === signatures[i]!.label) ? was.index : Math.min(answer.active ?? 0, signatures.length - 1) }));
  };
  const laterSignature = (trigger?: string) => {
    window.clearTimeout(sigTimer.current);
    sigTimer.current = window.setTimeout(() => void askSignature(trigger), COMPLETE_DELAY);
  };
  const laterComplete = (trigger?: string) => {
    window.clearTimeout(completeTimer.current);
    completeTimer.current = window.setTimeout(() => void askComplete(trigger), COMPLETE_DELAY);
  };
  const acceptCompletion = (item: CodeCompletion) => {
    const s = doc.current;
    const head = s.sels[s.primary]!.head;
    const st = lineStarts(s.text);
    const given = item.from ? offsetOf(st, s.text.length, item.from.line, item.from.character) : wordStartBefore(s.text, head);
    const from = Math.min(given, head);
    const changes = [{ from, to: head, insert: item.insert }];
    const at = from + (item.caret ?? item.insert.length);
    completeAsk.current += 1;
    setComplete(null);
    apply({ state: { text: applyChanges(s.text, changes), sels: [cursor(at)], primary: 0 }, changes }, 'complete');
  };
  const goDefinition = async (at: number) => {
    if (!lsp || !smart) return;
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('definition', line, character);
    const place = answer.ok ? answer.places?.[0] : undefined;
    if (!place) { setNote(answer.ok ? 'No definition found' : answer.message ?? 'No definition found'); return; }
    if (place.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(place.path)) { setNote(`Defined outside this project, in ${place.path.split(/[\\/]/).pop()}`); return; }
    void lsp.goTo(place);
  };
  const peekDefinition = async (at: number) => {
    if (!lsp || !smart) return;
    const [a, b] = wordAt(doc.current.text, at);
    const word = doc.current.text.slice(a, b);
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('definition', line, character);
    const place = answer.ok ? answer.places?.[0] : undefined;
    if (!place) { setNote(answer.ok ? 'No definition found' : answer.message ?? 'No definition found'); return; }
    if (place.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(place.path)) { setNote(`Defined outside this project, in ${place.path.split(/[\\/]/).pop()}`); return; }
    let text = place.path === path && !place.project ? doc.current.text : null;
    if (text === null && code.project) {
      const got = await window.mobius.code?.read(place.project ?? code.project, place.path).catch(() => null);
      text = got && !isNotesFailure(got) ? got.text : null;
    }
    if (text === null) { setNote(`${place.path} could not be read`); return; }
    const from = Math.max(0, place.line - 2);
    setHover(null);
    setDefPeek({ line: lineOf(geo.current.starts, at), word, place, from, lines: text.split('\n').slice(from, from + 12) });
  };
  const goTypeDefinition = async (at: number) => {
    if (!lsp || !smart) return;
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('typeDefinition', line, character);
    const place = answer.ok ? answer.places?.[0] : undefined;
    if (!place) { setNote(answer.ok ? 'No type definition found' : answer.message ?? 'No type definition found'); return; }
    if (place.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(place.path)) { setNote(`The type is outside this project, in ${place.path.split(/[\\/]/).pop()}`); return; }
    void lsp.goTo(place);
  };
  /** One implementation goes straight there; more are listed as references are. */
  const goImplementation = async (at: number) => {
    if (!lsp || !smart) return;
    const [a, b] = wordAt(doc.current.text, at);
    const word = doc.current.text.slice(a, b);
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('implementation', line, character);
    if (!answer.ok) { setNote(answer.message ?? 'No implementations found'); return; }
    const places = (answer.places ?? []).filter((p) => !(p.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p.path)));
    if (places.length === 0) { setNote(word ? `No implementations of ${word}` : 'No implementations found'); return; }
    if (places.length === 1) { void lsp.goTo(places[0]!); return; }
    const now = doc.current.text.split('\n');
    setHover(null);
    setRefs({ word: word || 'this', kind: 'Implementations', places: places.map((p) => (p.path === path && !p.project ? { ...p, text: (now[p.line] ?? '').trim() } : p)) });
  };
  /** Shift+Alt+H: the calls to the function at the cursor, as a list to go through (always a list, even of one). */
  const findCallers = async (at: number) => {
    if (!lsp || !smart) return;
    const [a, b] = wordAt(doc.current.text, at);
    const word = doc.current.text.slice(a, b);
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('callers', line, character);
    if (!answer.ok) { setNote(answer.message ?? 'No calls found'); return; }
    const places = (answer.places ?? []).filter((p) => !(p.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p.path)));
    if (places.length === 0) { setNote(word ? `Nothing calls ${word}` : 'No calls found'); return; }
    const now = doc.current.text.split('\n');
    setHover(null);
    setRefs({ word: word || 'this', kind: 'Callers', places: places.map((p) => (p.path === path && !p.project ? { ...p, text: (now[p.line] ?? '').trim() } : p)) });
  };
  /** Where a menu opened from the keys goes: just under the cursor. */
  const caretPoint = (): { x: number; y: number } => {
    const r = content.current?.getBoundingClientRect();
    const s = doc.current;
    const st = lineStarts(s.text);
    const h = s.sels[s.primary]!.head;
    const l = lineOf(st, h);
    return { x: (r?.left ?? 0) + xOf(l, h - st[l]!), y: (r?.top ?? 0) + yOf(l) + LINE };
  };
  const findReferences = async (at: number) => {
    if (!lsp || !smart) return;
    const [a, b] = wordAt(doc.current.text, at);
    const word = doc.current.text.slice(a, b);
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('references', line, character);
    if (!answer.ok) { setNote(answer.message ?? 'No references found'); return; }
    // The open file's lines as typed, not as last saved.
    const now = doc.current.text.split('\n');
    const places = (answer.places ?? []).map((p) => (p.path === path && !p.project ? { ...p, text: (now[p.line] ?? '').trim() } : p));
    if (places.length === 0) { setNote(word ? `No references to ${word}` : 'No references found'); return; }
    setHover(null);
    setRefs({ word: word || 'this', places });
  };
  /** A quick fix's changes: this file's as one step to undo, other files' on disk. */
  const applyAction = async (action: CodeAction) => {
    input.current?.focus({ preventScroll: true });
    const here = action.files.filter((f) => f.path === path).flatMap((f) => f.edits);
    if (here.length > 0) {
      const s = doc.current;
      const spans = spansOf(s.text, lineStarts(s.text), here);
      apply(replaceSpans(s, spans.map((x) => [x.from, x.to]), spans.map((x) => x.insert)), 'fix');
    }
    await lsp?.applyElsewhere(action.files.filter((f) => f.path !== path && f.edits.length > 0));
    setNote(action.title);
  };
  /** Ctrl+.: the server's quick fixes for the selection or the cursor's place, with Fix with Mobius last for a problem. */
  const quickFix = async (at?: { x: number; y: number }) => {
    const { back } = later;
    const s = doc.current;
    const sel = s.sels[s.primary]!;
    const st = lineStarts(s.text);
    const l = lineOf(st, sel.head);
    const problem = problemAt(fileProblems, l, sel.head - st[l]!);
    const mobius = onFix && problem ? () => { setHover(null); onFix(problem); } : null;
    let actions: CodeAction[] = [];
    if (lsp && smart) {
      const [line, character] = placeOf(sel.anchor);
      const [endLine, endCharacter] = placeOf(sel.head);
      const answer = await lsp.ask('actions', line, character, `${endLine}:${endCharacter}`);
      if (answer.ok) actions = answer.actions ?? [];
    }
    if (actions.length === 0) {
      if (mobius) mobius();
      else setNote('No quick fixes here');
      return;
    }
    const point = at ?? caretPoint();
    setMenu({
      ...point,
      label: 'Quick fixes',
      items: [
        ...actions.map((a) => ({ label: a.title, run: back(() => void applyAction(a)) })),
        ...(mobius ? [{ label: 'Fix with Mobius', separated: true, run: back(mobius) }] : []),
      ],
    });
  };
  return {
    problemsAt, askComplete, askSignature, laterSignature, laterComplete, acceptCompletion, goDefinition,
    peekDefinition, goTypeDefinition, goImplementation, findCallers, findReferences, quickFix,
  };
}

export type WithLanguageActions = WithPointing & ReturnType<typeof languageActions>;
