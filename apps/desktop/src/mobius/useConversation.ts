import type { SuggestedRead } from './surface';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { MAIN_BOT_ID, botOfConversation, conversationIdFor, splitContext, type ContextItem, type ConversationInfo, type CoreStatus, type AnswerFor } from '@mobius/shared';
import { preferencesSettled } from '../common/basics/usePreferences';
import { saysThis } from '../live/live-pointing';
import { liveNow, withLiveReads } from '../live/live-state';
import { forgetBox } from './message-box';
import { findToolArguments, findToolResult, initialConversation, listOrder, reduce, unansweredIn, type ConversationState } from './conversation';

/**
 * A turn's steps, with the time since it was sent, on the console as `[mobius] turn …`: the e2e runs print these, so a
 * reply that never showed tells whether the approval reached the core, or the turn was slow, or it never ended.
 */
const TIMED = new Set(['needs_approval', 'tool_result', 'done', 'failed', 'cancelled']);
let turnStarted = 0;
const turnLog = (step: string) => console.info(`[mobius] turn ${step} +${Math.round(performance.now() - turnStarted)} ms`);

export const STORAGE_KEY = 'mobius.conversation';
const newId = (bot: string = MAIN_BOT_ID) => conversationIdFor(bot, crypto.randomUUID());

export interface Conversation {
  state: ConversationState;
  id: string;
  list: ConversationInfo[];
  /** `plan` asks for a plan only: the agent proposes steps and nothing runs until they are started. */
  send(text: string, context?: ContextItem[], options?: { plan?: boolean; ask?: boolean; quick?: boolean; mode?: string; model?: string; images?: string[]; reads?: readonly SuggestedRead[]; finish?: boolean; tools?: readonly string[]; effort?: 'none' | 'low' | 'medium' | 'high'; runEverything?: boolean }): Promise<string>;
  stop(): void;
  /** Tell Mobius something while it works: it hears it before its next step. Resolves with what went wrong (nothing running, say), or null. */
  steer(text: string): Promise<string | null>;
  /** Take over the running task, and hand it back. Resolve with what went wrong, or null. */
  takeOver(): Promise<string | null>;
  handBack(note?: string): Promise<string | null>;
  /** Resolves with an explanation when the answer could not be used, otherwise null. */
  answer(requestId: number, approve: boolean, duration: AnswerFor): Promise<string | null>;
  /** Answer a question the model asked. Resolves with an explanation when it could not be sent, otherwise null. */
  reply(callId: string, text: string): Promise<string | null>;
  /** Take back the last exchange and send the same message again. */
  retry(): Promise<string | null>;
  /** Take back the last exchange and give back the message, to be changed. Resolves null when it could not be done. */
  edit(): Promise<{ text: string } | { error: string }>;
  /** What a tool call returned, read from the saved conversation. */
  toolDetails(callId: string): Promise<{ result: ReturnType<typeof findToolResult>; arguments: unknown }>;
  /** A new, empty conversation, with Mobius or the agent named. */
  newConversation(bot?: string): void;
  /** Switch to a new, empty conversation even before the open one has loaded. For start-up. */
  startFresh(bot?: string): void;
  /** Start work in a chat of its own, in the background, leaving the open chat as it is (Assign to Mobius). Resolves with the new chat's id, or what went wrong. */
  /** `ask` sends it in Ask mode (it only reads); `tools` offers only those apps' tools. */
  assign(text: string, context: ContextItem[], app: string, options?: { ask?: boolean; tools?: readonly string[]; bot?: string }): Promise<{ id: string } | { error: string }>;
  select(id: string): void;
  /** A message is on its way from the open chat, true from the moment it is sent (before the window draws it). */
  isSending(): boolean;
  /** Resolves with an explanation when it could not be deleted, otherwise null. */
  remove(id: string): Promise<string | null>;
  refresh(): Promise<void>;
  /** The app showing, set as it changes: a message counts its tokens there (Settings, Usage). */
  sentFrom: { current: string | undefined };
  /** The project open in Code, sent with a message from Code so its own rule files count for the turn. */
  codeOpen: { current: { project: string; beside: string[] } | undefined };
}

export function useConversation(coreStatus: CoreStatus, knownBots: readonly string[] = [MAIN_BOT_ID]): Conversation {
  const knownRef = useRef(knownBots);
  knownRef.current = knownBots;
  const appRef = useRef<string | undefined>(undefined);
  // The code project open in Code: a message sent from there carries it, so the core adds that project's own rules.
  const codeRef = useRef<{ project: string; beside: string[] } | undefined>(undefined);
  const botRef = useRef<string>(MAIN_BOT_ID);
  const [id, setId] = useState<string>(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored && /^[A-Za-z0-9_-]{1,64}$/.test(stored) ? stored : newId();
  });
  const [state, dispatch] = useReducer(reduce, id, initialConversation);
  const [list, setList] = useState<ConversationInfo[]>([]);
  const busy = useRef(false);
  busy.current = state.busy;
  const active = useRef(id);
  active.current = id;
  /** The conversation whose request is on its way to the core, and one Stop was pressed for meanwhile. */
  const sending = useRef<string | null>(null);
  const stopWanted = useRef<string | null>(null);
  const stateNow = useRef(state);
  stateNow.current = state;
  botRef.current = botOfConversation(id, knownBots);

  /** Conversations whose running turn this window has heard from (and listed) since it began. */
  const heard = useRef(new Set<string>());
  /** The chat whose running turn this window sent, until it ends. */
  const ownTurn = useRef<string | null>(null);
  const lists = useRef(listOrder());
  const readList = useCallback(async () => {
    const asked = lists.current.ask();
    const all = await window.mobius.agent.conversations();
    if (lists.current.mayShow(asked)) setList(all);
    return all;
  }, []);
  const refresh = useCallback(async () => { await readList(); }, [readList]);

  useEffect(
    () =>
      window.mobius.agent.onNotification((notification) => {
        if (notification.method === 'agent.event' && TIMED.has(notification.params.event.kind)) turnLog(`${notification.params.event.kind}${notification.params.conversation === active.current ? '' : ' (in another chat)'}`);
        dispatch({ type: 'notification', notification });
        if (notification.method === 'agent.event' && ['done', 'failed', 'cancelled'].includes(notification.params.event.kind)) lists.current.ended();
        if (notification.method === 'agent.event' && ['done', 'failed', 'cancelled', 'needs_approval', 'tool_result', 'question', 'paused', 'resumed'].includes(notification.params.event.kind)) void refresh();
        // A turn that started elsewhere (a schedule, the background) is listed as working from its first word, not only
        // once it ends: Running jobs and All chats show it while it runs.
        if (notification.method === 'agent.event') {
          const { conversation, event } = notification.params;
          if (['done', 'failed', 'cancelled'].includes(event.kind)) heard.current.delete(conversation);
          else if (!heard.current.has(conversation)) { heard.current.add(conversation); void refresh(); }
        }
        // A turn started elsewhere (a schedule, the floating Mobius) was opened while it ran, before its request was saved:
        // once it ends, read it again so the request shows above the reply.
        const ended = notification.method === 'agent.event' && ['done', 'failed', 'cancelled'].includes(notification.params.event.kind);
        // So was a turn sent from elsewhere into the open chat (the Ask card asks in the item's chat): its question too.
        if (ended && notification.params.conversation === active.current && (!stateNow.current.items.some((item) => item.kind === 'user') || ownTurn.current !== active.current)) {
          const id = active.current;
          void Promise.all([window.mobius.agent.history(id), window.mobius.agent.conversations()]).then(([messages, all]) => { if (active.current === id) dispatch({ type: 'loaded', messages, conversation: id, ...unansweredIn(all, id) }); });
        }
        if (ended && notification.params.conversation === ownTurn.current) ownTurn.current = null;
      }),
    [refresh],
  );

  // A schedule that fires on its own starts a chat elsewhere: read the list again when one runs.
  useEffect(() => window.mobius.schedules?.onChange(() => void refresh()), [refresh]);

  // Bring back what was said, and anything still waiting for a person, whenever a conversation is opened.
  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, id);
    let live = true;
    void Promise.all([window.mobius.agent.history(id), window.mobius.agent.waiting(id), window.mobius.agent.question(id), window.mobius.agent.control?.(id).catch(() => null) ?? Promise.resolve(null), readList()]).then(([messages, requests, question, control, all]) => {
      if (!live) return;
      // On a busy computer this can come back after a whole turn has been sent and answered here; it is then older than
      // what is shown, and the reducer leaves it (it once took the reply and the review strip away).
      dispatch({ type: 'loaded', messages, onOpen: true, conversation: id, ...unansweredIn(all, id) });
      dispatch({ type: 'pending', requests });
      dispatch({ type: 'question-open', question });
      if (control?.theirs && typeof control.step === 'number') dispatch({ type: 'control', control: { step: control.step, ...(typeof control.of === 'number' ? { of: control.of } : {}) } });
    });
    return () => {
      live = false;
    };
  }, [id, readList]);

  // A chat opened while its turn runs elsewhere (handed off, scheduled, left running) shows it running, with Stop and
  // the pill, even before it says anything.
  useEffect(() => {
    const open = list.find((c) => c.id === id);
    if (open && lists.current.holds()) dispatch({ type: 'running', conversation: id, working: open.activity === 'working' });
  }, [list, id]);

  // A restarting core has lost the turn that was running.
  useEffect(() => {
    if (coreStatus === 'restarting' && busy.current) {
      dispatch({ type: 'reset-busy' });
      dispatch({ type: 'send-failed', message: 'Mobius restarted its core, so that request was lost. Ask again.' });
    }
  }, [coreStatus]);

  const send = useCallback(
    async (text: string, context: ContextItem[] = [], options: { plan?: boolean; ask?: boolean; quick?: boolean; mode?: string; model?: string; images?: string[]; reads?: readonly SuggestedRead[]; finish?: boolean; tools?: readonly string[]; effort?: 'none' | 'low' | 'medium' | 'high'; runEverything?: boolean; way?: boolean } = {}) => {
      const images = options.images ?? [];
      turnStarted = performance.now();
      turnLog('sent');
      dispatch({ type: 'sent', text, context, images, ...(options.model ? { model: options.model } : {}) });
      const id = active.current;
      sending.current = id;
      ownTurn.current = id;
      const inLive = liveNow().status !== 'off';
      const reads = withLiveReads(options.reads ?? [], inLive, saysThis(text));
      const extra = { ...(inLive ? { live: true } : {}), ...(options.plan ? { plan: true } : {}), ...(options.ask ? { ask: true } : {}), ...(options.quick ? { quick: true } : {}), ...(options.mode ? { mode: options.mode } : {}), ...(images.length > 0 ? { images } : {}), ...(reads.length > 0 ? { reads } : {}), ...(options.finish ? { finish: true } : {}), ...(options.runEverything ? { runEverything: true } : {}), ...(options.way ? { way: true } : {}), ...(options.tools && options.tools.length > 0 ? { tools: options.tools } : {}), ...(options.effort ? { effort: options.effort } : {}), ...(appRef.current ? { app: appRef.current } : {}), ...(appRef.current === 'code' && codeRef.current ? { codeProject: codeRef.current.project, ...(codeRef.current.beside.length > 0 ? { codeBeside: codeRef.current.beside } : {}) } : {}) };
      // A choice made just before sending (the effort, say) reaches the core first.
      await preferencesSettled();
      const result = await window.mobius.agent.send(id, text, context, Object.keys(extra).length > 0 ? extra : undefined);
      turnLog(result.ok ? 'taken by the core' : 'not taken by the core');
      sending.current = null;
      if (!result.ok) dispatch({ type: 'send-failed', message: result.error });
      // Stop was pressed before the core had the request: the cancel could have arrived first and been lost.
      else if (stopWanted.current === id) void window.mobius.agent.cancel(id);
      stopWanted.current = null;
      void refresh();
      // The chat it went to: the open one when it was sent, which may not be the one shown a moment before.
      return id;
    },
    [refresh],
  );

  const stop = useCallback(() => {
    if (sending.current === active.current) stopWanted.current = active.current;
    void window.mobius.agent.cancel(active.current);
  }, []);

  const steer = useCallback(async (text: string) => {
    const said = text.trim();
    if (!said) return 'There is nothing to say.';
    const id = active.current;
    const result = await window.mobius.agent.steer?.(id, said).catch(() => null);
    if (result?.ok) {
      if (active.current === id) dispatch({ type: 'steered', text: said });
      turnLog('steered');
      return null;
    }
    return result && !result.ok ? result.error : 'Telling Mobius while it works is not available here.';
  }, []);

  const takeOver = useCallback(async () => {
    const result = await window.mobius.agent.takeOver?.(active.current).catch(() => null);
    return result?.ok ? null : result && !result.ok ? result.error : 'Taking over is not available here.';
  }, []);
  const handBack = useCallback(async (note?: string) => {
    const result = await window.mobius.agent.handBack?.(active.current, note?.trim() || undefined).catch(() => null);
    return result?.ok ? null : result && !result.ok ? result.error : 'Handing back is not available here.';
  }, []);

  const answer = useCallback(async (requestId: number, approve: boolean, duration: AnswerFor) => {
    // Show the answer straight away: the news that follows it can arrive before the reply to this call does.
    dispatch({ type: 'answered', requestId, approve });
    turnLog(approve ? 'allowed' : 'declined');
    const result = await window.mobius.agent.resolve(requestId, approve, duration);
    turnLog(result.ok ? 'answer taken by the core' : 'answer not taken by the core');
    if (result.ok) return null;
    dispatch({ type: 'answer-failed', requestId });
    return result.error;
  }, []);

  // Auto's countdown (docs/design/talk-while-working.md, step 6): a step that sends, deletes or shares, which the
  // reviewer passed, is allowed once when its countdown runs out, unless the person pressed Stop first. Kept here, not
  // in the chat, so it runs out the same with the panel closed.
  const counting = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const waiting = new Set<number>();
    for (const item of state.items) {
      if (item.kind !== 'tool' || item.status !== 'waiting' || item.requestId === undefined || item.countdownUntil === undefined) continue;
      const requestId = item.requestId;
      waiting.add(requestId);
      if (!counting.current.has(requestId)) {
        counting.current.set(requestId, setTimeout(() => { counting.current.delete(requestId); void answer(requestId, true, 'once'); }, Math.max(0, item.countdownUntil - Date.now())));
      }
    }
    for (const [requestId, timer] of counting.current) {
      if (!waiting.has(requestId)) { clearTimeout(timer); counting.current.delete(requestId); }
    }
  }, [state.items, answer]);
  useEffect(() => () => { for (const timer of counting.current.values()) clearTimeout(timer); counting.current.clear(); }, []);

  const reply = useCallback(async (callId: string, text: string) => {
    dispatch({ type: 'question-answered', callId, text });
    const result = await window.mobius.agent.answer(active.current, callId, text);
    if (result.ok) return null;
    dispatch({ type: 'question-failed', callId });
    return result.error;
  }, []);

  const rewind = useCallback(async (): Promise<{ text: string } | { error: string }> => {
    const result = await window.mobius.agent.rewind(active.current);
    if (!result.ok) return { error: result.error };
    dispatch({ type: 'rewound' });
    void refresh();
    return { text: result.text };
  }, [refresh]);

  const edit = rewind;

  const retry = useCallback(async (): Promise<string | null> => {
    const back = await rewind();
    if ('error' in back) return back.error;
    const parts = splitContext(back.text);
    await send(parts.text, parts.items);
    return null;
  }, [rewind, send]);

  const toolDetails = useCallback(async (callId: string) => {
    const messages = await window.mobius.agent.history(active.current);
    return { result: findToolResult(messages, callId), arguments: findToolArguments(messages, callId) };
  }, []);

  // Counts from this moment, not from the next draw: a message sent in between goes to the chat it is shown in.
  const open = useCallback((next: string) => {
    active.current = next;
    dispatch({ type: 'switch', conversation: next });
    setId(next);
  }, []);
  const select = useCallback((next: string) => {
    if (next !== active.current) open(next);
  }, [open]);
  const isSending = useCallback(() => sending.current !== null && sending.current === active.current, []);

  const newConversation = useCallback((forBot?: string) => {
    const target = typeof forBot === 'string' ? forBot : MAIN_BOT_ID;
    // An empty conversation of the same bot is already a fresh start.
    if (state.items.length === 0 && !state.busy && target === botRef.current) return;
    open(newId(target));
  }, [state.items.length, state.busy, open]);

  const startFresh = useCallback((forBot?: string) => {
    open(newId(forBot ?? MAIN_BOT_ID));
  }, [open]);

  const assign = useCallback(async (text: string, context: ContextItem[], app: string, { bot, ...options }: { ask?: boolean; tools?: readonly string[]; bot?: string } = {}): Promise<{ id: string } | { error: string }> => {
    // One of the person's agents when named, so the run has its instructions and model; Mobius otherwise.
    const target = newId(bot ?? MAIN_BOT_ID);
    await preferencesSettled();
    const result = await window.mobius.agent.send(target, text, context, { app, ...options }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    void refresh();
    return result.ok ? { id: target } : { error: result.error };
  }, [refresh]);

  const remove = useCallback(
    async (target: string) => {
      const result = await window.mobius.agent.deleteConversation(target);
      if (!result.ok) return result.error;
      forgetBox(target);
      const rest = (await window.mobius.agent.conversations()).filter((c) => c.id !== target);
      setList(rest);
      if (target === active.current) {
        const next = rest.find((c) => botOfConversation(c.id, knownRef.current) === botRef.current)?.id ?? newId(botRef.current);
        open(next);
      }
      return null;
    },
    [open],
  );

  return { state, id, list, send, stop, steer, takeOver, handBack, answer, reply, retry, edit, toolDetails, newConversation, startFresh, assign, select, isSending, remove, refresh, sentFrom: appRef, codeOpen: codeRef };
}
