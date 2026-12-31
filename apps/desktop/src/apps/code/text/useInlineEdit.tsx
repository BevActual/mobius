/** Asking Mobius for a change in place. */
import { useRef, useEffect } from 'react';
import { selFrom, selTo, insertText } from '../code-doc';
import { conversationIdFor, MAIN_BOT_ID, MAX_CONTEXT_ITEM_CHARS } from '@mobius/shared';
import { inlineSpan, inlinePrompt, fitIndent, codeFromAnswer, indentAt } from '../code-mobius';
import type { InlineEdit } from './parts';
import type { WithTextMenus } from './textMenus';

export function useInlineEdit(w: WithTextMenus) {
  const {
    canEdit, inlineNow, inlineField, doc, setHover, setComplete, setSig, setInline, putBack, history, code, path,
    apply, input, inline, content, text,
  } = w;
  /** Ctrl+I: the lines the selection touches (or the caret's line), and a box to say what to change. */
  const startInline = () => {
    if (!canEdit) return;
    const was = inlineNow.current;
    if (was) { inlineField.current?.focus(); return; }
    const s = doc.current;
    const sel = s.sels[s.primary]!;
    const span = inlineSpan(s.text, selFrom(sel), selTo(sel));
    setHover(null);
    setComplete(null);
    setSig(null);
    setInline({ span, was: s.text.slice(span.from, span.to), chat: conversationIdFor(MAIN_BOT_ID, crypto.randomUUID()), state: 'asking', asks: 0, answer: '' });
  };
  /** Puts the lines back as they were before Mobius's change (one undo step, when nothing was typed since). */
  const takeBack = (edit: InlineEdit) => {
    if (!edit.made || doc.current.text !== edit.made.text) return false;
    putBack(history.current.undo(doc.current));
    return doc.current.text.slice(edit.span.from, edit.span.from + edit.was.length) === edit.was;
  };
  const askInline = async (words: string) => {
    const edit = inlineNow.current;
    const ask = words.trim();
    if (!edit || !ask || edit.state === 'working') return;
    if (edit.state === 'shown' && !takeBack(edit)) { setInline(null); return; }
    const project = code.project ?? '';
    const ext = /\.([\w+-]+)$/.exec(path)?.[1] ?? '';
    const prompt = edit.asks === 0
      ? inlinePrompt({ project, path, lang: ext, span: edit.span, was: edit.was, ask })
      : `${ask}\n\nAnswer again with only the new code for the same ${edit.span.blank ? 'place' : 'lines'} (as they were before your last answer), in one block.`;
    const next: InlineEdit = { ...edit, state: 'working', asks: edit.asks + 1, answer: '', last: ask, made: undefined, problem: undefined };
    setInline(next);
    inlineNow.current = next;
    const item = { kind: 'file' as const, title: path, source: `${project} (Code)`, text: doc.current.text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
    const sent = await window.mobius.agent.send(edit.chat, prompt, [item], { ask: true, app: 'code' }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    if (!sent.ok && inlineNow.current?.chat === edit.chat) setInline({ ...next, state: 'failed', problem: sent.error });
  };
  /** The answer, put in place of the lines as one step of its own, marked until it is kept. */
  const showInline = (edit: InlineEdit, answer: string) => {
    const s = doc.current;
    if (s.text.slice(edit.span.from, edit.span.to) !== edit.was) { setInline({ ...edit, state: 'failed', problem: 'The lines changed while Mobius worked. Ask again.' }); return; }
    const made = fitIndent(codeFromAnswer(answer), indentAt(s.text, edit.span));
    if (!made.trim() && edit.span.blank) { setInline({ ...edit, state: 'failed', problem: 'Mobius wrote no code. Try saying it another way.' }); return; }
    history.current.seal();
    apply(insertText({ ...s, sels: [{ anchor: edit.span.from, head: edit.span.to }], primary: 0 }, made), 'mobius');
    history.current.seal();
    setInline({ ...edit, state: 'shown', made: { from: edit.span.from, to: edit.span.from + made.length, text: doc.current.text } });
  };
  const inlineCmd = {
    keep: () => { setInline(null); input.current?.focus({ preventScroll: true }); },
    discard: () => {
      const edit = inlineNow.current;
      if (edit?.state === 'working') void window.mobius.agent.cancel(edit.chat);
      if (edit?.state === 'shown') takeBack(edit);
      setInline(null);
      input.current?.focus({ preventScroll: true });
    },
    another: () => { void askInline('Write it another way.'); },
    stop: () => { const edit = inlineNow.current; if (edit) void window.mobius.agent.cancel(edit.chat); },
  };
  const inlineCmdRef = useRef(inlineCmd);
  inlineCmdRef.current = inlineCmd;
  // The box keeps the keyboard while it is open (its field is read-only while Mobius works, so focus stays in it), and
  // takes it back once the change shows, after that render, so Esc and Ctrl+Enter reach it.
  const inlineState = inline?.state;
  useEffect(() => {
    if (inlineState === 'shown' || inlineState === 'failed') inlineField.current?.focus({ preventScroll: true });
  }, [inlineState]);
  // Esc with the keyboard elsewhere in the page (nothing else open) still discards it.
  useEffect(() => {
    if (!inlineState) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const at = document.activeElement;
      if (at && at !== document.body && !content.current?.contains(at) && at !== input.current) return;
      e.preventDefault();
      inlineCmdRef.current.discard();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inlineState]);
  // The answer as it comes; at the end, what the chat kept when nothing streamed (a model that answers at once).
  const inlineChat = inline?.chat;
  useEffect(() => {
    if (!inlineChat) return undefined;
    return window.mobius.agent.onNotification((n) => {
      const edit = inlineNow.current;
      if (!edit || n.params.conversation !== inlineChat || edit.state !== 'working') return;
      if (n.method === 'agent.delta') { const next = { ...edit, answer: edit.answer + n.params.text }; inlineNow.current = next; setInline(next); return; }
      if (n.method !== 'agent.event') return;
      const kind = n.params.event.kind;
      if (kind === 'done') {
        void window.mobius.agent.history(inlineChat).then((messages) => {
          const last = [...messages].reverse().find((m) => m.role === 'assistant' && m.text);
          const now = inlineNow.current;
          if (now?.chat === inlineChat && now.state === 'working') showInline(now, last && last.role === 'assistant' ? last.text : now.answer);
        }, () => { const now = inlineNow.current; if (now?.chat === inlineChat && now.state === 'working') showInline(now, now.answer); });
      } else if (kind === 'failed' || kind === 'cancelled') {
        setInline({ ...edit, state: kind === 'cancelled' ? 'asking' : 'failed', problem: kind === 'cancelled' ? undefined : 'Mobius could not make that change. Try again.' });
      }
    });
  }, [inlineChat]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typing anywhere after the change keeps it, as going on working does.
  useEffect(() => {
    if (inline?.state === 'shown' && inline.made && text !== inline.made.text) setInline(null);
  }, [text, inline]);
  return {
    startInline, askInline, inlineCmd,
  };
}

export type WithInlineEdit = WithTextMenus & ReturnType<typeof useInlineEdit>;
