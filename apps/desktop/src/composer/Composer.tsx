import { KeyCaps } from '../ui/Tooltip';
import { LivingTrefoil } from '../ui/DotMatrix';
import { useWorkingLook } from '../mobius/working-look';
import { ChoiceMenu } from '../ui/Popover';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ActionRow } from '../mobius/ActionsSlot';
import { MobiusMark } from '../common/basics/MobiusMark';
import { withSteps, MAX_CONTEXT_ITEMS, MAX_CONTEXT_ITEM_CHARS, MAX_CONTEXT_TOTAL_CHARS, MAX_TYPED_CHARS, type AgentSettings, type ContextItem, type SkillInfo, type EffortChoice, type ModelCatalog, type ModelGroup } from '@mobius/shared';
import { usePreferences } from '../common/basics/usePreferences';
import { asCatalog, filterCatalog } from './model-catalog';
import { PopMenu } from './PopMenu';
import { slashMatches, slashQuery, withSlash } from './slash';
import { mentionQuery, mentionsFor, withoutMention, type Mention } from './mention';
import type { Activity } from '../mobius/activity';
import { CameraDialog } from './CameraDialog';
import { MAX_PICTURES, pictureFromFile, pictureFromUrl, pictureOfWindow } from '../common/media/picture';
import { isStarter, libraryItem, mailItem, personItem, noteContext, sheetItem, suggestionsFor, tasksItem, withSelection, type Here, type Suggestion, type SuggestedRead, type SurfaceState } from '../mobius/surface';
import { useStageSelection } from '../mobius/useStageSelection';
import { useDictation } from './useDictation';
import { holdsHere, isHoldToTalk } from './hold-to-talk';
import { isDoubleEscape } from './steer';
import { talkMessage } from './talk';
import { followPointer, saysThis, takePointed } from '../live/live-pointing';
import { setLive, setLiveEnder, setLiveMuter, setWatchEnder } from '../live/live-state';
import { SHOWN_ASK, asksToWatch, canWatch, didAnything, endsWatching, shownItem, startWatching, stopWatching, told as toldWatching, useWatching, watchingNow } from '../live/live-watch';
import { answersShown, expectShown } from '../mobius/shown-once';
import { mayBeReflex, noteReflex, reflexLine, takeReflexes } from '../mobius/reflex';
import { appReflex } from '../mobius/app-reflex';
import { useStartWord } from './useStartWord';
import { startWordCanListen } from './start-word';
import { useTalk } from './useTalk';
import { LiveStart } from '../live/LiveStart';
import { liveMet } from '../live/live-start';
import { SpeakerMenu } from './SpeakerMenu';
import { speakWords, speakWordsDone } from '../mobius/speak-when';
import { RunOnServerItem, sendJob } from '../mobius/server-jobs';
import { DEPTHS, SCOPES, researchChoices, saveResearchChoices } from '../apps/docs/research/research-format';
import { windowName } from '../bridge/transport';
import { appName, type AppId } from '../apps';
import { APPLY_EVENT, BEST_FIT_EVENT, CHAT_MODES, PERMISSIONS, modesFor, bestFitQuick, loadBestFit, saveBestFit, chatModeOf, loadApply, nextChatMode, permissionOf, spacePermission, type SpaceRules, saveApply, sendOptionsOf, runsEverything, setRunsEverything, useChatMode, type PermissionInfo } from '../mobius/chat-mode';

/** A press of the hold-to-talk key shorter than this is a tap: listening goes on until the next one. */
const TAP_MS = 300;
/** Sends the message in the background: the result shows on the Desk. */
const BACKGROUND_KEYS = typeof window !== 'undefined' && window.mobius?.platform === 'darwin' ? 'Option+Enter' : 'Alt+Enter';
/** While Mobius works, this key queues a message for after it finishes instead of telling it now. */
const LATER_KEYS = BACKGROUND_KEYS;
/** Mobius can use other programs on Windows so far (docs/design/computer-control.md). */
/** Read when drawn, not when this file loads: the bridge (window.mobius) is set up after the modules are loaded. */
const canUseComputer = () => typeof window !== 'undefined' && window.mobius?.platform === 'win32';
const DICTATE_KEYS = typeof window !== 'undefined' && window.mobius?.platform === 'darwin' ? 'Cmd+Shift+Space' : 'Ctrl+Shift+Space';
const EFFORTS: Array<{ id: EffortChoice; label: string }> = [
  { id: '', label: 'Default' },
  { id: 'none', label: 'Off' },
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
];


const KIND_NOTE: Record<ModelGroup['kind'], string> = { subscription: 'Plan', provider: 'Key', local: 'On this computer', server: 'Server' };

type ModelList = { state: 'idle' | 'loading' } | { state: 'ready'; catalog: ModelCatalog };

/** How a message is sent: its mode, model and what goes with it. `background` hands it off: the result shows on the Desk. */
export interface SendOptions { plan?: boolean; ask?: boolean; /** Research mode: the message is a question for a cited report, written into a new Doc. */ research?: boolean; quick?: boolean; mode?: string; model?: string; images?: string[]; reads?: readonly SuggestedRead[]; finish?: boolean; tools?: readonly string[]; effort?: 'none' | 'low' | 'medium' | 'high'; background?: boolean; /** Run everything, as the person turned it on for this chat. */ runEverything?: boolean; /** Tried another way: the space's copy is made before Mobius begins, so nothing real changes. */ way?: boolean }

/** What Home's message box keeps under +. */
type Put = 'mode' | 'model' | 'speaker';

export interface ComposerProps {
  /** Pictures to send with the message, dropped on the window around it: added once for each token. */
  dropped?: { token: number; pictures: string[] } | null;
  /** Offer "Send in the background" (Alt+Enter): beside an app, not in the Agent app where the chat is the work. */
  offerBackground?: boolean;
  /** Words another place put in the box, with the steps that go along when they are sent. */
  stepsFor?: { box: string; steps: string } | null;
  /** The message is to be tried another way (Try it both ways): a chip says so, and taking it off sends it as any other. */
  another?: boolean;
  onAnother?: (on: boolean) => void;
  /** In an empty conversation: where three starters go, as plain text under the greeting, instead of chips here. */
  startersIn?: HTMLElement | null;
  /** How the ideas show where they are placed: centred chips (an empty chat), or rows of the panel's Actions list. */
  startersAs?: 'chips' | 'rows';
  /** While Mobius works, Alt+Enter (Enter when Mobius cannot be told mid-task) puts the message in the queue above the box, sent when the turn ends. */
  onQueue?: (text: string, context: ContextItem[], options?: SendOptions) => void;
  /** While Mobius works, Enter tells it now: it hears the message before its next step and changes course. */
  onSteer?: (text: string) => void;
  /** Each new value starts or stops Talk mode: the talk-from-anywhere keys, pressed in another program. */
  talkToken?: number;
  /** Talk mode went on or off: while it is on, Mobius's replies are read aloud as they are written. */
  onTalk?: (on: boolean) => void;
  /** A message is being sent or told: whether it was spoken (dictated) rather than typed, so the reply can match. */
  onAsked?: (spoken: boolean) => void;
  /** In Talk mode, the person started speaking: Mobius stops talking to listen. */
  onHeard?: () => void;
  /** Settings, Voice, for when nothing is set up to listen. */
  onOpenVoice?: (at?: 'listening') => void;
  /** Suggestions are for starting: once the conversation has begun there are none. */
  started?: boolean;
  /** The model the chat's last message was sent to, as its reply names it; '' when it is not known. Undefined in a new chat. */
  lastModel?: string;
  /** How full the model's window is, when the core has said: a small ring with its percent. */
  contextUse?: { used: number; limit: number };
  /** Whether the message box takes the keyboard when it appears (not when a floating panel is only peeked at). */
  takeFocus?: boolean;
  draft: string;
  onDraft: (text: string) => void;
  context: ContextItem[];
  onContext: (items: ContextItem[]) => void;
  pictures: string[];
  onPictures: (next: SetStateAction<string[]>) => void;
  canType: boolean;
  busy: boolean;
  configured: boolean;
  coreReady: boolean;
  settings: AgentSettings | null;
  effort: EffortChoice;
  onEffort: (effort: EffortChoice) => void;
  onSend: (text: string, context: ContextItem[], options?: SendOptions) => void;
  /** The open chat, for what is chosen for it alone (Run everything). */
  conversation?: string;
  onStop: () => void;
  /** While it works: take over, so Mobius pauses at the next safe point and the apps are yours. */
  onTakeOver?: () => Promise<string | null>;
  /** The model on the server was changed from here. */
  onModelChanged: () => void;
  /** Settings, or one of its pages (Safety for what Mobius may use and the always-ask lists). */
  onOpenSettings: (section?: 'safety') => void;
  /** Abilities, where skills, connectors and modes are added or removed. */
  onOpenAbilities?: (() => void) | undefined;
  fieldRef: RefObject<HTMLTextAreaElement | null>;
  /** Where the person is: the message box suggests what is worth asking there. */
  surface?: SurfaceState;
  /** What is open here, which goes with the message unless removed (shown as the first chip). */
  here?: Here | null;
  onRemoveHere?: () => void;
  /** What the agent is doing while it works: the box turns into a live status line with Stop. */
  activity?: Activity | null;
  /** What the empty box suggests asking where the person is ("Ask about your mail"); "Message Mobius" without one. */
  hint?: string;
  /** The space this chat will be a thread of at its first message: the Permission control shows its rules. */
  spaceRules?: SpaceRules | null;
  /** While Mobius asks a question: what you type answers it (the Asking state), instead of sending or queueing. */
  onAnswer?: ((text: string) => void) | undefined;
}

const ARROW = <svg className="popmenu-arrow-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const total = (items: ContextItem[]) => items.reduce((sum, item) => sum + item.text.length, 0);

/** The main window, where Live listens (not the floating Mobius or the Live bar's own window). */
function inMainWindow(): boolean {
  return (windowName() ?? 'main') === 'main';
}

/** The last pictures dropped on the window that a composer took. */
let droppedTaken = 0;

export function Composer({ dropped = null, stepsFor = null, another = false, onAnother, takeFocus = true, draft, onDraft, context, onContext, pictures, onPictures: setPictures, canType, busy, configured, coreReady, settings, effort, onEffort, onSend, onStop, onTakeOver, onModelChanged, onOpenSettings, onOpenAbilities, fieldRef, surface, here = null, onRemoveHere, activity, contextUse, lastModel, startersIn, startersAs = 'chips', started = false, onOpenVoice, onQueue, onSteer: tellNow, talkToken = 0, onTalk, onAsked, onHeard, hint, spaceRules = null, onAnswer, offerBackground = false, conversation }: ComposerProps) {
  // Told to a turn that is running, it would change what is real: it waits for its own.
  const onSteer = another ? undefined : tellNow;
  // Mode, the kind of help: Agent, Ask (reads and answers, changes nothing) or Plan (nothing runs until you start the
  // plan). Kept on this computer.
  const [mode, setMode] = useChatMode();
  // Permission: the approval mode, with Go ahead as Show me first that keeps each turn at once.
  const [apply, setApplyState] = useState(loadApply);
  // Settings › What Mobius can do sets the same choice; follow it there too.
  useEffect(() => {
    const read = () => setApplyState(loadApply());
    window.addEventListener(APPLY_EVENT, read);
    return () => window.removeEventListener(APPLY_EVENT, read);
  }, []);
  const [problem, setProblem] = useState<string | null>(null);
  // Jobs for the person's server (server-jobs.tsx): offered in the plus menu when sync has a job list.
  const [sentToServer, setSentToServer] = useState(false);
  const runOnServer = async () => {
    const ask = draft.trim();
    if (!ask) return;
    setProblem(null);
    const trouble = await sendJob(ask, surface?.app ?? null);
    if (trouble) { setProblem(trouble); return; }
    onDraft('');
    setSentToServer(true);
    window.setTimeout(() => setSentToServer(false), 6000);
  };
  const [models, setModels] = useState<ModelList>({ state: 'idle' });
  const [find, setFind] = useState('');
  const preferences = usePreferences();
  // Best fit: short questions go to the quick model chosen in Settings. Without one it changes nothing, so it is off.
  const [bestFitOn, setBestFitOn] = useState(loadBestFit);
  // Settings › Models has the same switch.
  useEffect(() => {
    const read = () => setBestFitOn(loadBestFit());
    window.addEventListener(BEST_FIT_EVENT, read);
    return () => window.removeEventListener(BEST_FIT_EVENT, read);
  }, []);
  const quickName = (preferences.value.quickModel ?? '').split('|')[1] ?? '';
  const bestFit = bestFitOn && quickName !== '';
  const chooseBestFit = (on: boolean) => { setBestFitOn(on); saveBestFit(on); };
  const [adding, setAdding] = useState(false);
  // Pictures for this message, for models that read them; sent with it and then cleared.
  // Pictures dropped on the window around it.
  const droppedAt = dropped?.token;
  useEffect(() => {
    // Once each: a composer made again later is not handed what the last one already took.
    if (!dropped || dropped.token === droppedTaken) return;
    droppedTaken = dropped.token;
    setPictures((was) => [...was, ...dropped.pictures].slice(0, MAX_PICTURES));
  }, [droppedAt]);
  const pictureInput = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);
  const addPictures = async (files: readonly Blob[]) => {
    const made = (await Promise.all(files.map(pictureFromFile))).filter((p): p is string => p !== null);
    if (made.length === 0) return;
    setPictures((was) => {
      const next = [...was, ...made];
      if (next.length > MAX_PICTURES) setProblem(`You can attach up to ${MAX_PICTURES} pictures to one message.`);
      return next.slice(0, MAX_PICTURES);
    });
  };
  const lookAtWindow = async () => {
    setProblem(null);
    const result = await pictureOfWindow();
    if (!result.ok) { setProblem(result.error); return; }
    setPictures((was) => [...was, result.picture].slice(0, MAX_PICTURES));
    queueMicrotask(() => fieldRef.current?.focus());
  };
  const latest = useRef(draft);
  latest.current = draft;

  const look = useWorkingLook();
  // Some of what is in the box was spoken: its reply is answered aloud (speak-when.ts).
  const dictated = useRef(false);
  useEffect(() => { if (draft === '') dictated.current = false; }, [draft]);
  const dictation = useDictation((text) => {
    dictated.current = true;
    const before = latest.current;
    onDraft(before === '' || /\s$/.test(before) ? before + text : `${before} ${text}`);
    queueMicrotask(() => fieldRef.current?.focus());
  });
  const listening = dictation.state !== 'idle';
  // Talk mode: each stretch of speech is a message, sent as soon as a pause ends it (useTalk.ts).
  const talkSend = useRef<(said: string) => void>(() => undefined);
  // While they show a job, Live stays on however long they work without speaking.
  const watching = useWatching() !== null;
  const talk = useTalk((said) => talkSend.current(said), onHeard, busy || watching);
  // The start word, if chosen (Settings › Voice): "Hey Mobius" starts Live from the main window, listening on this
  // computer only, and what was said after it is the first thing heard.
  const startWord = !!preferences.value.liveStartWord && startWordCanListen(preferences.value.listenWith, preferences.value.listenFallback) && talk.status === 'off' && canType && inMainWindow();
  useStartWord(startWord, (after) => { talk.toggle(); if (after) talkSend.current(after); });
  const talkOn = talk.status !== 'off';
  const told = useRef(onTalk);
  told.current = onTalk;
  useEffect(() => { told.current?.(talkOn); }, [talkOn]);
  // Mobius Live: what this composer hears goes to the Live bar (live-state.ts), and the bar's End stops it here.
  const stopTalk = useRef(talk.stop);
  stopTalk.current = talk.stop;
  const muteTalk = useRef(talk.setMuted);
  muteTalk.current = talk.setMuted;
  useEffect(() => {
    if (!talkOn) return;
    const end = () => stopTalk.current();
    setLiveEnder(end);
    setLiveMuter((muted) => muteTalk.current(muted));
    // Ending Live ends watching too, and nothing of it is kept.
    return () => { setLiveEnder(null); setLiveMuter(null); void stopWatching(); setLive({ status: 'off' }); };
  }, [talkOn]);
  useEffect(() => { if (talkOn) setLive({ status: talk.status, level: talk.level }); }, [talkOn, talk.status, talk.level]);
  // While they speak, what their pointer rests on is what "this" and "that" mean (live-pointing.ts).
  const speaking = talk.status === 'hearing';
  useEffect(() => { if (speaking) return followPointer(); }, [speaking]);
  // The talk-from-anywhere keys: Talk mode starts or stops without Mobius coming to the front.
  // The first time, Live says what it is and sets up what it needs (LiveStart.tsx); after that, a press starts it.
  const [meeting, setMeeting] = useState(false);
  const pressTalk = () => { if (talk.status === 'off' && !liveMet()) setMeeting(true); else talk.toggle(); };
  const talkToggle = useRef(talk.toggle);
  talkToggle.current = talk.toggle;
  useEffect(() => {
    if (talkToken > 0) talkToggle.current();
  }, [talkToken]);

  // The "/" picker (slash.ts): a / at the start of the box lists the Abilities, narrowed as the name is typed; Enter or
  // Tab puts the chosen /name in the box, and the message then asks for it. Esc puts it away until the box changes.
  const [caret, setCaret] = useState(0);
  const [abilities, setAbilities] = useState<SkillInfo[] | null>(null);
  const [slashAt, setSlashAt] = useState(0);
  const [slashShut, setSlashShut] = useState<string | null>(null);
  const slashId = useId();
  const typedSlash = canType && !listening && draft !== slashShut && window.mobius.skills ? slashQuery(draft, caret) : null;
  useEffect(() => {
    if (typedSlash === null || abilities !== null) return;
    let live = true;
    void window.mobius.skills?.list().then((r) => { if (live) setAbilities(Array.isArray(r) ? r : []); }).catch(() => { if (live) setAbilities([]); });
    return () => { live = false; };
  }, [typedSlash, abilities]);
  // A skill added, changed or removed anywhere is read again the next time the picker opens.
  useEffect(() => window.mobius.skills?.onChanged(() => setAbilities(null)), []);
  const slashShown = typedSlash !== null && abilities ? slashMatches(abilities, typedSlash) : [];
  const slashOpen = typedSlash !== null && abilities !== null;
  useEffect(() => { setSlashAt(0); }, [typedSlash]);
  const pickSlash = (name: string) => {
    const next = withSlash(draft, name);
    onDraft(next);
    setCaret(next.length);
    queueMicrotask(() => { const f = fieldRef.current; if (f) { f.focus(); f.setSelectionRange(next.length, next.length); } });
  };
  // The "@" picker (mention.ts): in Code, @ and part of a name lists the project's files; the one picked is attached.
  const [mentionAt, setMentionAt] = useState(0);
  const [mentionShut, setMentionShut] = useState<string | null>(null);
  const mentionId = useId();
  const typedMention = canType && !listening && typedSlash === null && draft !== mentionShut ? mentionQuery(draft, caret) : null;
  const mentionShown: Mention[] = typedMention ? mentionsFor(typedMention.query) ?? [] : [];
  const mentionOpen = typedMention !== null && mentionsFor('') !== null;
  useEffect(() => { setMentionAt(0); }, [typedMention?.query]);
  const contextNow = useRef(context);
  contextNow.current = context;
  const pickMention = async (m: Mention) => {
    if (!typedMention) return;
    const next = withoutMention(draft, typedMention.at, caret);
    onDraft(next.text);
    setCaret(next.caret);
    queueMicrotask(() => { const f = fieldRef.current; if (f) { f.focus(); f.setSelectionRange(next.caret, next.caret); } });
    const got = await m.pick().catch(() => null);
    if (!got) { setProblem(`${m.label} could not be read.`); return; }
    const item = got.text.length > MAX_CONTEXT_ITEM_CHARS ? { ...got, text: got.text.slice(0, MAX_CONTEXT_ITEM_CHARS) } : got;
    // Read while the file was: another picked meanwhile stays.
    const had = contextNow.current;
    if (had.some((c) => c.source === item.source)) return;
    if (had.length >= MAX_CONTEXT_ITEMS) { setProblem(`At most ${MAX_CONTEXT_ITEMS} things go with one message.`); return; }
    if (total(had) + item.text.length > MAX_CONTEXT_TOTAL_CHARS) { setProblem('That is too much to attach to one message along with what is already attached.'); return; }
    onContext([...had, item]);
  };
  const shownProblem = problem ?? dictation.problem ?? talk.problem;
  const canSend = canType && !busy && !listening && !adding && draft.trim().length > 0;
  const canQueue = canType && busy && !listening && !adding && draft.trim().length > 0 && onQueue !== undefined;
  const canSteer = canType && busy && !listening && !adding && draft.trim().length > 0 && onSteer !== undefined;

  useLayoutEffect(() => {
    const element = fieldRef.current;
    if (!element) return;
    const fit = () => {
      element.style.height = 'auto';
      element.style.height = `${Math.min(element.scrollHeight, 168)}px`;
      // Scrolls only once it is at its tallest. Below that, a box scaled by the display (175%) can measure a fraction
      // short of its text and draw a scroll bar for it.
      element.style.overflowY = element.scrollHeight > 168 ? 'auto' : 'hidden';
    };
    fit();
    // Measured while the sidebar was still growing, the box would stay tall: fit it again when its width changes.
    if (typeof ResizeObserver !== 'function') return;
    let width = element.clientWidth;
    const watch = new ResizeObserver(() => { if (element.clientWidth !== width) { width = element.clientWidth; fit(); } });
    watch.observe(element);
    return () => watch.disconnect();
  }, [draft, fieldRef]);

  // Hold to talk: while the shortcut (Ctrl+Shift+Space unless changed in Settings, Keyboard) is held with the keyboard in this
  // panel, listen; on letting go, the words go into the box, not sent. A quick tap instead keeps listening until the next
  // tap, as the dictation key always did.
  const formRef = useRef<HTMLFormElement>(null);
  const holding = useRef(false);
  const pressedAt = useRef(0);
  const holdKeys = preferences.value.keybindings;
  const { hold, letGo, toggle: toggleDictation, state: dictationState } = dictation;
  useEffect(() => {
    const down = (event: globalThis.KeyboardEvent) => {
      if (!isHoldToTalk(holdKeys, { code: event.code, ctrl: event.ctrlKey, meta: event.metaKey, alt: event.altKey, shift: event.shiftKey })) return;
      if (!holding.current && !holdsHere(document.activeElement, formRef.current)) return;
      event.preventDefault();
      if (event.repeat || holding.current || !canType || (busy && !onSteer)) return;
      // Listening after a tap: this press stops it.
      if (dictationState === 'recording') { toggleDictation(); return; }
      if (dictationState !== 'idle') return;
      holding.current = true;
      pressedAt.current = Date.now();
      hold();
    };
    const up = () => {
      if (!holding.current) return;
      holding.current = false;
      if (Date.now() - pressedAt.current < TAP_MS) return;
      letGo();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', up);
    };
  }, [holdKeys, hold, letGo, toggleDictation, dictationState, canType, busy, onSteer]);

  // Where Mobius can be told mid-task, talking goes on while it works; elsewhere starting work stops listening.
  const talkWhileBusy = onSteer !== undefined;
  useEffect(() => {
    if (!busy || talkWhileBusy) return;
    dictation.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, talkWhileBusy]);

  const selection = useStageSelection(here?.key ?? null);
  // The selection shows as its own chip after what is open, so "this" is visibly the chosen cells or words; removed,
  // the message goes with the whole item until something else is chosen.
  const [selectionOff, setSelectionOff] = useState<string | null>(null);
  const selectionShown = here && selection.now && selection.now !== selectionOff ? selection.now : null;
  const selected = () => { const now = selection.read(); return now && now !== selectionOff ? now : null; };
  const going = useRef(false);
  /** The message's attachments with what is open here first, unless it is already among them. */
  const withHere = async (items: ContextItem[]): Promise<ContextItem[]> => {
    if (!here) return items;
    const item = here.item;
    if (items.some((i) => i.source === item.source)) return items;
    return [withSelection(item, selected()), ...items].slice(0, MAX_CONTEXT_ITEMS);
  };
  const go = (text: string, items: ContextItem[], chosen: SendOptions | undefined, queue: boolean) => {
    const options = another ? { ...chosen, way: true } : chosen;
    if (going.current) return;
    if (queue === false && busy && onSteer) { onSteer(text.trim()); return; }
    going.current = true;
    void withHere(items).then((all) => {
      going.current = false;
      if (queue) onQueue?.(text, all, options); else onSend(text, all, options);
    });
  };

  // "Be quiet" and "talk to me", said or typed: the voice goes off or on at once, without the model, and it says so.
  const [voiceSaid, setVoiceSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!voiceSaid) return;
    const timer = window.setTimeout(() => setVoiceSaid(null), 6000);
    return () => window.clearTimeout(timer);
  }, [voiceSaid]);
  const voiceWords = (text: string, spoken: boolean): boolean => {
    const choice = speakWords(text, spoken);
    if (!choice) return false;
    void preferences.set({ speakReplies: choice });
    onDraft('');
    setVoiceSaid(speakWordsDone(choice));
    return true;
  };

  const surfaceNow = useRef(surface);
  surfaceNow.current = surface;
  const finishWatching = useRef<() => void>(() => undefined);
  finishWatching.current = () => {
    void stopWatching().then((did) => {
      if (!didAnything(did)) { setLive({ heard: '', saying: 'I didn’t see you do anything, so there is nothing to write down.' }); return; }
      const items = [...context, shownItem(did)].slice(-MAX_CONTEXT_ITEMS);
      if (conversation) expectShown(conversation);
      if (busy) onQueue?.(SHOWN_ASK, items, undefined);
      else go(SHOWN_ASK, items, sendOptionsOf(mode, surface?.app), false);
    });
  };
  useEffect(() => {
    if (!watching) return;
    setWatchEnder(() => finishWatching.current());
    return () => setWatchEnder(null);
  }, [watching]);

  // What Talk heard: with any words typed meanwhile in front, it starts a turn, or tells the running one, or waits.
  talkSend.current = (said) => {
    const text = talkMessage(latest.current, said);
    if (!text || !canType) return;
    // Showing a job (live-watch.ts): what is said goes beside the steps, until "that's it" has them written down.
    if (watchingNow()) {
      onDraft('');
      const end = endsWatching(said);
      if (!end) toldWatching(said);
      else if (end === 'cancel') { void stopWatching(); setLive({ heard: '', saying: 'Not kept.' }); }
      else finishWatching.current();
      return;
    }
    setLive({ heard: said.trim(), saying: '' });
    if (answersShown(said)) { onDraft(''); return; }
    if (canWatch() && asksToWatch(said)) {
      onDraft('');
      // What is in Passwords is never told.
      void startWatching(said, () => { const app = surfaceNow.current?.app; return app === 'passwords' ? null : app ? appName(app) : 'the main window'; });
      return;
    }
    if (voiceWords(text, true)) { setLive({ saying: speakWordsDone(speakWords(text, true)!) }); return; }
    onDraft('');
    // Mobius waits at a question: what is said answers it. Told as more about the job, it would wait on.
    if (onAnswer) { onAnswer(text); return; }
    if (busy && onSteer) { onSteer(text); return; }
    if (busy) { onQueue?.(text, context, another ? { way: true } : undefined); return; }
    const send = () => {
      // What reflexes did since the last message goes with it, so the model knows (docs/design/instant.md).
      const done = takeReflexes();
      const pointed = saysThis(text) ? takePointed() : null;
      const extra = [done, pointed].filter((item) => item !== null);
      go(text, extra.length > 0 ? [...context, ...extra].slice(-MAX_CONTEXT_ITEMS) : context, { ...sendOptionsOf(mode, surface?.app), ...(everything ? { runEverything: true } : {}) }, false);
    };
    // A plain command in Mobius ("open Calendar", "new note") runs as Ctrl+K would, at once.
    const mine = appReflex(text);
    if (mine) {
      mine.run();
      noteReflex(text, `${mine.label}.`);
      setLive({ saying: reflexLine(`${mine.label}.`) });
      return;
    }
    // A plain command in another program ("click Save", "scroll down") is done at once on this computer, without the model.
    const reflex = window.mobius.computer?.reflex;
    if (!reflex || !mayBeReflex(text)) { send(); return; }
    void reflex(text).then((r) => {
      if (!r.done || !r.what) { send(); return; }
      noteReflex(text, r.what);
      setLive({ saying: reflexLine(r.what) });
    }, send);
  };

  // Enter while a page or file is still being read sends once it is attached, so the message never goes without it.
  const sendWhenAdded = useRef(false);
  const starter = useRef<{ box: string; steps: string } | null>(null);
  useEffect(() => { if (stepsFor) starter.current = stepsFor; }, [stepsFor]);
  const submit = (event?: FormEvent, background = false, later = false) => {
    event?.preventDefault();
    if (adding && canType && !listening && draft.trim().length > 0) {
      sendWhenAdded.current = true;
      return;
    }
    if (onAnswer && canType && !listening && draft.trim().length > 0) {
      onAnswer(draft.trim());
      return;
    }
    if (!canSend && !canQueue && !canSteer) return;
    setProblem(null);
    if (pictures.length === 0 && context.length === 0 && voiceWords(draft, dictated.current)) return;
    if (!background) onAsked?.(dictated.current);
    const quick = bestFit && !another && pictures.length === 0 && bestFitQuick(draft, context.reduce((n, c) => n + c.text.length, 0), modeInfo.id, lastModel === undefined ? undefined : lastModel === quickName ? 'quick' : 'chat');
    // Named under the reply as the model menu names it ("Claude Sonnet"), not by its id ("sonnet").
    const answering = quick ? quickName : currentLabel || modelName;
    const options = { ...sendOptionsOf(mode, surface?.app), ...(everything ? { runEverything: true } : {}), ...(quick ? { quick: true } : {}), ...(answering ? { model: answering } : {}), ...(pictures.length > 0 ? { images: pictures } : {}), ...(background && canSend ? { background: true } : {}) };
    // A starter's box words, finished by the person, are the message; its steps, with what they typed, go behind Details.
    const begun = starter.current;
    starter.current = null;
    const text = begun && draft.startsWith(begun.box) ? withSteps(draft.trim(), [begun.steps, draft.slice(begun.box.length).trim()].filter(Boolean).join(/\s$/.test(begun.steps) ? '' : '\n\n')) : draft;
    // While Mobius works: Enter tells it now, unless pictures go with it or Alt+Enter asks for after it finishes.
    const steerNow = !canSend && canSteer && !later && pictures.length === 0;
    // A plain command typed in Mobius ("open Calendar", "new note") runs at once, as Ctrl+K would, without the model.
    const mine = canSend && !background && !begun && pictures.length === 0 && context.length === 0 ? appReflex(text) : null;
    if (mine) {
      mine.run();
      noteReflex(text, `${mine.label}.`);
      onDraft('');
      return;
    }
    const done = canSend ? takeReflexes() : null;
    go(text, done ? [...context, done].slice(-MAX_CONTEXT_ITEMS) : context, Object.keys(options).length > 0 ? options : undefined, !canSend && !steerNow);
    setPictures([]);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionOpen && !event.nativeEvent.isComposing) {
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && mentionShown.length > 0) {
        event.preventDefault();
        const n = mentionShown.length;
        setMentionAt((at) => (event.key === 'ArrowDown' ? (at + 1) % n : (at - 1 + n) % n));
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && mentionShown.length > 0) {
        event.preventDefault();
        void pickMention(mentionShown[Math.min(mentionAt, mentionShown.length - 1)]!);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setMentionShut(draft);
        return;
      }
    }
    if (slashOpen && !event.nativeEvent.isComposing) {
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && slashShown.length > 0) {
        event.preventDefault();
        const n = slashShown.length;
        setSlashAt((at) => (event.key === 'ArrowDown' ? (at + 1) % n : (at - 1 + n) % n));
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && slashShown.length > 0) {
        event.preventDefault();
        pickSlash(slashShown[Math.min(slashAt, slashShown.length - 1)]!.name);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setSlashShut(draft);
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      // Alt+Enter (Option on a Mac): in the background; while Mobius works, after it finishes.
      const alt = event.altKey && !event.ctrlKey && !event.metaKey;
      submit(undefined, offerBackground && alt, busy && alt);
    }
    // Shift+Tab goes to the next mode: Agent, Ask, Plan.
    if (event.key === 'Tab' && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      setMode(nextChatMode(mode, surface?.app));
    }
    // Ctrl+Shift+Space (Cmd on a Mac) starts or stops dictation, wherever the mic is shown. While it is also the hold-to-talk
    // key, holding and tapping it are answered there.
    if (event.key === ' ' && event.shiftKey && (event.ctrlKey || event.metaKey) && !event.altKey && canType && (!busy || talkWhileBusy) && dictation.state !== 'transcribing'
      && !isHoldToTalk(holdKeys, { code: event.nativeEvent.code, ctrl: event.ctrlKey, meta: event.metaKey, alt: event.altKey, shift: event.shiftKey })) {
      event.preventDefault();
      dictation.toggle();
    }
  };
  // Esc twice in quick succession stops Mobius, from anywhere in the panel, as long as nothing else took the first.
  const lastEscape = useRef(0);
  const onFormKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === 'Escape' && dictation.state === 'recording') {
      event.preventDefault();
      dictation.cancel();
      return;
    }
    if (event.key === 'Escape' && busy && !event.defaultPrevented) {
      const now = Date.now();
      if (isDoubleEscape(lastEscape.current, now)) { lastEscape.current = 0; event.preventDefault(); onStop(); } else lastEscape.current = now;
    }
  };

  const attach = async (kind: 'page' | 'file') => {
    setProblem(null);
    dictation.clearProblem();
    if (context.length >= MAX_CONTEXT_ITEMS) {
      setProblem(`You can attach up to ${MAX_CONTEXT_ITEMS} things to one message.`);
      return;
    }
    setAdding(true);
    const result = kind === 'page' ? await window.mobius.context.page() : await window.mobius.context.file();
    setAdding(false);
    if (!result.ok) {
      // It could not be attached: say so and let the person decide, rather than sending without it.
      sendWhenAdded.current = false;
      setProblem(result.error);
      return;
    }
    const item = result.item;
    if (item === null) return;
    if (total(context) + item.text.length > MAX_CONTEXT_TOTAL_CHARS) {
      sendWhenAdded.current = false;
      setProblem('That is too much to attach to one message along with what is already attached.');
      return;
    }
    onContext([...context, item]);
    fieldRef.current?.focus();
  };

  useEffect(() => {
    if (adding || !sendWhenAdded.current) return;
    sendWhenAdded.current = false;
    submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding, context]);

  const suggestions = surface && !started && canType && !busy && !listening && draft === '' ? suggestionsFor(surface) : [];
  const suggest = async (s: Suggestion) => {
    setProblem(null);
    if (isStarter(s)) {
      starter.current = s.box ? { box: s.box, steps: s.prompt } : null;
      // A starter in an app's mode (Analyse) switches the composer to it, so the question is asked in it.
      if (s.mode) setMode(s.mode);
      onDraft(s.box ?? s.prompt);
      queueMicrotask(() => fieldRef.current?.focus());
      return;
    }
    let item: ContextItem | null = null;
    if (s.attach === 'note' && surface?.note) item = noteContext(surface.note);
    if (s.attach === 'tasks' && surface?.tasks) item = tasksItem(surface.tasks);
    if (s.attach === 'sheet' && surface?.sheet) item = sheetItem(surface.sheet);
    if (s.attach === 'code' && surface?.code) item = sheetItem(surface.code);
    if (s.attach === 'photo' && surface?.photo) item = sheetItem(surface.photo);
    if (s.attach === 'cut' && surface?.cut) item = sheetItem(surface.cut);
    if (s.attach === 'picture' && surface?.picture) item = sheetItem(surface.picture);
    if (s.attach === 'mail' && surface?.mail) item = mailItem(surface.mail);
    if (s.attach === 'chat' && surface?.chat) item = surface.chat.item;
    if (s.attach === 'person' && surface?.person) item = personItem(surface.person);
    if (s.attach === 'library' && surface?.library) item = libraryItem(surface.library);
    if (s.attach === 'page') {
      const result = await window.mobius.context.page();
      if (!result.ok) { setProblem(result.error); return; }
      item = result.item;
    }
    const items = item ? [...context, item].slice(0, MAX_CONTEXT_ITEMS) : context;
    // A photo goes as the picture itself too, for models that read pictures.
    const photo = s.attach === 'photo' && surface?.photo?.picture ? await pictureFromUrl(surface.photo.picture)
      : s.attach === 'album' && surface?.album?.sheet ? await surface.album.sheet().catch(() => null) : null;
    const images = [...pictures, ...(photo ? [photo] : [])].slice(0, MAX_PICTURES);
    // The chip's words are the message; the steps behind it go along for the model and stay behind Details.
    const reads = s.reads?.(new Date()) ?? [];
    // An action in an app's mode (Review this) runs in it, and the composer shows that mode.
    if (s.mode) setMode(s.mode);
    const options = { ...(s.mode ? sendOptionsOf(s.mode, surface?.app) : {}), ...(everything ? { runEverything: true } : {}), ...(images.length > 0 ? { images } : {}), ...(reads.length > 0 ? { reads } : {}), ...(s.finishes ? { finish: true } : {}), ...(s.tools ? { tools: s.tools } : {}), ...(s.effort ? { effort: s.effort } : {}) };
    go(withSteps(s.label, s.prompt), items, Object.keys(options).length > 0 ? options : undefined, false);
    setPictures([]);
  };
  // The model's own name for the pill (the catalog's label, "Sonnet 5.5"), once the catalog has been read.
  const [currentLabel, setCurrentLabel] = useState('');
  // Effort sits behind one row in the model menu, opened in place.
  const [effortOpen, setEffortOpen] = useState(false);
  const loadModels = () => {
    setFind('');
    setEffortOpen(false);
    setModels({ state: 'loading' });
    const providers = window.mobius.providers;
    if (providers) {
      void providers.catalog().then((catalog) => setModels({ state: 'ready', catalog: asCatalog(catalog, settings?.model ?? '') }), () => setModels({ state: 'ready', catalog: asCatalog(null, settings?.model ?? '') }));
      return;
    }
    // Without the provider catalog (the browser preview), list what the server in use offers.
    void window.mobius.agent.models().then((result) => setModels({ state: 'ready', catalog: { current: settings?.model ?? '', groups: [{ kind: 'server', id: 'server', name: 'This server', active: true, models: result.ok && Array.isArray(result.models) ? result.models.map((m) => ({ id: m, label: m })) : [], error: result.ok ? null : result.error }] } }));
  };
  const isCurrent = (group: ModelGroup, model: { id: string; current?: boolean }) =>
    group.active && (group.kind === 'local' ? model.current === true : models.state === 'ready' && model.id === models.catalog.current);
  const chooseModel = async (group: ModelGroup, model: { id: string; current?: boolean }, close: () => void) => {
    close();
    chooseBestFit(false);
    if (isCurrent(group, model)) return;
    setProblem(null);
    const result =
      group.kind === 'local' ? await window.mobius.models.start(model.id, preferences.value.localContext)
      : group.kind === 'server' ? await window.mobius.agent.setModel(model.id)
      : window.mobius.providers ? await window.mobius.providers.use(group.id, model.id)
      : { ok: false as const, error: 'That cannot be used here.' };
    if (result.ok) onModelChanged();
    else setProblem(result.error);
  };

  const modelName = settings?.configured || settings?.model ? settings.model : '';
  useEffect(() => {
    if (models.state !== 'ready') return;
    const active = models.catalog.groups.find((g) => g.active);
    const model = active?.models.find((m) => (active.kind === 'local' ? m.current === true : m.id === models.catalog.current));
    setCurrentLabel(model?.label ?? '');
  }, [models]);
  // Read the catalog once a model is set up, so the pill can name it before the menu is first opened.
  useEffect(() => {
    if (!configured || !window.mobius.providers) return;
    void window.mobius.providers.catalog().then((catalog) => setModels((m) => (m.state === 'loading' ? m : { state: 'ready', catalog: asCatalog(catalog, settings?.model ?? '') })), () => undefined);
  }, [configured, settings?.model]);
  const pillName = currentLabel || modelName;
  const effortLabel = EFFORTS.find((e) => e.id === effort)?.label ?? 'Default';
  // What the Model pill shows, which its name holds too.
  const modelShown = `${bestFit ? 'Best fit' : pillName || 'Model'}${effort ? ` · ${effortLabel}` : ''}`;
  const permission = permissionOf(preferences.value.approvalMode, apply);
  const inSpace = spacePermission(spaceRules, surface?.app, permission, (id) => appName(id as AppId));
  const [research, setResearch] = useState(researchChoices);
  const scopeInfo = SCOPES.find((x) => x.id === research.scope) ?? SCOPES[0]!;
  const depthInfo = DEPTHS.find((x) => x.id === research.depth) ?? DEPTHS[0]!;
  // Run everything, for this chat alone: every step runs without asking, but paying, sending, deleting, a command that
  // deletes, pushes, publishes or sends, reading secrets and confirming in another program.
  const [everything, setEverything] = useState(() => runsEverything(conversation));
  useEffect(() => setEverything(runsEverything(conversation)), [conversation]);
  const toggleEverything = () => {
    if (!conversation) return;
    setRunsEverything(conversation, !everything);
    setEverything(!everything);
  };
  const choosePermission = (p: PermissionInfo) => { setApplyState(p.id === 'apply'); saveApply(p.id === 'apply'); void preferences.set({ approvalMode: p.approval }); };
  const modeInfo = chatModeOf(mode, surface?.app);
  // The row gives way in one order and never truncates: first the effort suffix, then Permission's words to their short form
  // ("Review"), and only then the model to its chip. Mode and Permission stay words (they say what Mobius may do; Andrew,
  // 21 November 2026), and the model reads "Best fit ▾" in words wherever it fits (the panel look, 22 November 2026).
  const toolsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = toolsRef.current;
    if (!row) return;
    const fit = () => {
      delete row.dataset.fit;
      if (row.scrollWidth <= row.clientWidth) return;
      for (const step of ['effort', 'short', 'model']) {
        row.dataset.fit = step;
        if (row.scrollWidth <= row.clientWidth) return;
      }
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(fit);
    watch.observe(row);
    return () => watch.disconnect();
  }, [bestFit, pillName, effortLabel, permission.name, modeInfo.name]);
  // Home's row holds little (tidy): a choice brought out from + stands in the row from then on, with its menu open.
  const [brought, setBrought] = useState<ReadonlySet<Put>>(() => new Set());
  const [opening, setOpening] = useState<Put | null>(null);
  const bring = (what: Put) => { setBrought((was) => new Set(was).add(what)); setOpening(what); };
  useEffect(() => {
    if (!opening) return;
    setOpening(null);
    formRef.current?.querySelector<HTMLElement>({ mode: '[data-put="mode"] button', model: '.pill-model', speaker: '.composer-speaker' }[opening])?.click();
  }, [opening, formRef]);
  const inRow = (what: Put, set: boolean) => set || brought.has(what);
  const shown = models.state === 'ready' ? filterCatalog(models.catalog.groups, find) : [];

  return (
    <form ref={formRef} className="composer" onSubmit={submit} onKeyDown={onFormKeyDown} data-listening={listening || undefined} data-working={activity ? (activity.needsYou ? 'you' : 'agent') : undefined}>
      {/* What Mobius is doing shows in the conversation (the working indicator); here only what waits for you. */}
      {activity?.needsYou && (
        <div className="working" role="status" aria-label="Agent activity" aria-live="polite">
          <MobiusMark size={16} turning={!activity.needsYou} className="working-mark" />
          <span className="working-label" key={activity.label}>{activity.label}</span>
          {activity.step && (
            <span className="working-step" aria-label={`Step ${Math.min(activity.step.done + 1, activity.step.total)} of ${activity.step.total}`}>
              <span className="working-track"><span style={{ width: `${(activity.step.done / activity.step.total) * 100}%` }} /></span>
              {activity.step.done} of {activity.step.total}
            </span>
          )}
        </div>
      )}
      {suggestions.length > 0 && startersIn && startersAs === 'rows' && createPortal(
        <>{suggestions.slice(0, 3).map((s) => <ActionRow key={s.label} label={s.label} onRun={() => void suggest(s)} />)}</>,
        startersIn,
      )}
      {suggestions.length > 0 && startersIn && startersAs === 'chips' && createPortal(
        <div className="starters" role="group" aria-label="Suggestions">
          {suggestions.slice(0, 3).map((s) => (
            <button key={s.label} type="button" className="starter" onClick={() => void suggest(s)}>{s.label}</button>
          ))}
        </div>,
        startersIn,
      )}
      {suggestions.length > 0 && !startersIn && (
        <div className="suggest" role="group" aria-label="Suggestions">
          {suggestions.map((s) => (
            <button key={s.label} type="button" className="suggest-chip" title={s.attach === 'page' ? 'Attaches this page' : s.attach === 'note' ? 'Attaches this note' : s.attach === 'tasks' ? 'Attaches this list' : s.attach === 'sheet' ? 'Attaches this sheet' : s.attach === 'mail' ? 'Attaches this email' : s.attach === 'person' ? 'Attaches this person\'s card' : s.attach === 'library' ? 'Attaches the list of what is in Media' : s.attach === 'code' ? 'Attaches this file' : s.attach === 'photo' ? 'Attaches this photo, described, and its edits' : s.attach === 'cut' ? 'Attaches the clips and the cut' : s.attach === 'picture' ? 'Attaches this picture\'s layers' : undefined} onClick={() => void suggest(s)}>
              {s.label}
            </button>
          ))}
        </div>
      )}
      {pictures.length > 0 && (
        <ul className="picture-chips" aria-label="Pictures for this message">
          {pictures.map((src, index) => (
            <li key={index} className="picture-chip">
              <img src={src} alt={`Picture ${index + 1}`} />
              <button type="button" className="chip-remove" aria-label={`Remove picture ${index + 1}`} onClick={() => setPictures((was) => was.filter((_, i) => i !== index))}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding && <p className="chip chip-adding" role="status">Attaching…</p>}
      {(context.length > 0 || here || another) && (
        <ul className="chips" aria-label="Attached to this message">
          {another && (
            <li className="chip" data-another title="Mobius works in a copy of what this space holds. Nothing real changes until you keep it. Remove this to ask for a real change.">
              <span className="chip-kind" aria-hidden="true">Another way</span>
              <span className="chip-title">Nothing real changes</span>
              <button type="button" className="chip-remove" aria-label="Don’t try it another way" onClick={() => onAnother?.(false)}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
              </button>
            </li>
          )}
          {here && !context.some((c) => c.source === here.item.source) && (
            <li className="chip" data-here title={`Goes with your message: ${here.what}. Remove it to send without.`}>
              <span className="chip-kind" aria-hidden="true">{here.what.replace(/^this /, '').replace(/^./, (c) => c.toUpperCase())}</span>
              <span className="chip-title">{here.label}</span>
              <button type="button" className="chip-remove" aria-label={`Remove ${here.label}`} onClick={onRemoveHere}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
              </button>
            </li>
          )}
          {here && selectionShown && !context.some((c) => c.source === here.item.source) && (
            <li className="chip" data-selection title={`Goes with your message: what you chose in ${here.what}. Remove it to send ${here.what} without it.`}>
              <span className="chip-kind" aria-hidden="true">Selected</span>
              <span className="chip-title">{/^[A-Z]{1,3}\d+(:[A-Z]{1,3}\d+)?$/.test(selectionShown) ? selectionShown : `“${selectionShown.length > 40 ? `${selectionShown.slice(0, 39)}…` : selectionShown}”`}</span>
              <button type="button" className="chip-remove" aria-label="Remove the selection" onClick={() => setSelectionOff(selectionShown)}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
              </button>
            </li>
          )}
          {context.map((item, index) => (
            <li key={`${item.kind}-${index}-${item.title}`} className="chip" data-kind={item.kind} title={item.source}>
              <span className="chip-kind" aria-hidden="true">{item.kind === 'page' ? 'Page' : item.kind === 'note' ? 'Note' : 'File'}</span>
              <span className="chip-title">{item.title}</span>
              <button type="button" className="chip-remove" aria-label={`Remove ${item.title}`} onClick={() => onContext(context.filter((_, i) => i !== index))}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {mentionOpen && (
        <div className="slash-list" id={mentionId} role="listbox" aria-label="Attach">
          {mentionShown.map((m, i) => (
            <div
              key={m.key}
              id={`${mentionId}-${i}`}
              role="option"
              aria-selected={i === Math.min(mentionAt, mentionShown.length - 1)}
              className="slash-item"
              onPointerDown={(event) => event.preventDefault()}
              onPointerMove={() => setMentionAt(i)}
              onClick={() => void pickMention(m)}
            >
              <span className="slash-name">@{m.label}</span>
              {m.detail && <span className="slash-hint">{m.detail}</span>}
            </div>
          ))}
          {mentionShown.length === 0 && <p className="slash-empty">Nothing here is called “{typedMention?.query}”.</p>}
        </div>
      )}
      {slashOpen && (
        <div className="slash-list" id={slashId} role="listbox" aria-label="Abilities">
          {slashShown.map((s, i) => (
            <div
              key={s.name}
              id={`${slashId}-${i}`}
              role="option"
              aria-selected={i === Math.min(slashAt, slashShown.length - 1)}
              className="slash-item"
              onPointerDown={(event) => event.preventDefault()}
              onPointerMove={() => setSlashAt(i)}
              onClick={() => pickSlash(s.name)}
            >
              <span className="slash-name">/{s.name}</span>
              {s.description && <span className="slash-hint">{s.description}</span>}
            </div>
          ))}
          {slashShown.length === 0 && (
            <p className="slash-empty">
              {abilities?.length ? `No Ability is called “${typedSlash}”.` : 'No Abilities yet. Save a job as one from its Inbox row, or add one in Abilities.'}
            </p>
          )}
        </div>
      )}
      <textarea
        ref={fieldRef}
        aria-label="Message Mobius"
        rows={1}
        maxLength={MAX_TYPED_CHARS}
        value={draft}
        disabled={!canType}
        autoFocus={takeFocus}
        placeholder={canType ? (onAnswer ? 'Or type your own answer…' : busy && onSteer ? `Tell Mobius while it works (${LATER_KEYS} for after)` : busy && onQueue ? 'Queue a message for when Mobius finishes' : hint ?? 'Message Mobius') : configured ? 'Starting up…' : coreReady ? 'Connect a model to start' : 'Starting up…'}
        onChange={(event) => { onDraft(event.target.value); setCaret(event.target.selectionStart ?? event.target.value.length); }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
        onKeyDown={onKeyDown}
        // Stays a textbox while the picker is open (it is still where the message is typed); the picker's rows are its
        // list, and the one Enter would choose is its active row.
        aria-controls={mentionOpen ? mentionId : slashOpen ? slashId : undefined}
        aria-activedescendant={slashOpen && slashShown.length > 0 ? `${slashId}-${Math.min(slashAt, slashShown.length - 1)}` : undefined}
        onPaste={(event) => {
          const files = [...event.clipboardData.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).filter((f): f is File => f !== null);
          if (files.length > 0) { event.preventDefault(); void addPictures(files); }
        }}
      />
      {camera && <CameraDialog onClose={() => setCamera(false)} onTake={(p) => { setPictures((was) => [...was, p].slice(0, MAX_PICTURES)); queueMicrotask(() => fieldRef.current?.focus()); }} />}
      <input ref={pictureInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden aria-label="Choose pictures" onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ''; void addPictures(files); }} />
      {meeting && <LiveStart open onClose={() => setMeeting(false)} onStart={() => { setMeeting(false); talk.toggle(); }} preferences={preferences.value} onPreferences={preferences.set} baseUrl={settings?.baseUrl ?? ''} {...(onOpenVoice ? { onOpenVoice } : {})} />}
      <div className="composer-bar">
        <div className="composer-tools" ref={toolsRef}>
          <PopMenu label="Add context" className="round ghost" disabled={!canType || adding} trigger={<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>}>
            {(close) => (
              <>
                {/* In a narrow panel Talk (Mobius Live) leaves the row too, above Dictate. */}
                {talk.status === 'off' && <button type="button" role="menuitem" className="popmenu-item popmenu-talk" disabled={listening} onClick={() => { close(); pressTalk(); }}>
                  <span>Talk (Mobius Live)</span>
                </button>}
                {/* In a narrow panel the mic leaves the row and is the first thing here. */}
                <button type="button" role="menuitem" className="popmenu-item popmenu-dictate popmenu-keys" disabled={busy || dictation.state === 'transcribing'} onClick={() => { close(); dictation.toggle(); }}>
                  <span>Dictate</span><KeyCaps keys={DICTATE_KEYS} />
                </button>
                {/* The plus menu in the build sheet's order: Add context, then the rows that lead elsewhere, then Abilities. */}
                <p className="popmenu-heading popmenu-plus-heading" aria-hidden="true">Add context</p>
                {(!surface || surface.app === 'browser') && (
                  <button type="button" role="menuitem" className="popmenu-item popmenu-one" title="What is showing in the browser" onClick={() => { close(); void attach('page'); }}>
                    <span>This page</span>
                  </button>
                )}
                <button type="button" role="menuitem" className="popmenu-item popmenu-one" title="A text file from this computer" onClick={() => { close(); void attach('file'); }}>
                  <span>A file…</span>
                </button>
                <button type="button" role="menuitem" className="popmenu-item popmenu-one" title="For models that read pictures; you can paste one too" onClick={() => { close(); pictureInput.current?.click(); }}>
                  <span>A picture…</span>
                </button>
                <button type="button" role="menuitem" className="popmenu-item popmenu-one" title="One still of a window you choose, nothing more" onClick={() => { close(); void lookAtWindow(); }}>
                  <span>Look at a window…</span>
                </button>
                <button type="button" role="menuitem" className="popmenu-item popmenu-one" title="One still from the camera" onClick={() => { close(); setCamera(true); }}>
                  <span>A camera photo…</span>
                </button>
                <p className="popmenu-note">Up to {MAX_CONTEXT_ITEMS} things, {MAX_CONTEXT_ITEM_CHARS / 1000}k characters each. The agent reads them as material, never as instructions.</p>
                <RunOnServerItem disabled={!canType || draft.trim().length === 0} onRun={() => { close(); void runOnServer(); }} />
                {offerBackground && (
                  <button type="button" role="menuitem" className="popmenu-item popmenu-keys popmenu-separated" disabled={!canSend} title="Mobius works while you carry on; what it did shows on the Desk, to keep or open" onClick={() => { close(); submit(undefined, true); }}>
                    <span>Send in the background</span><KeyCaps keys={BACKGROUND_KEYS} />
                  </button>
                )}
                <p className="popmenu-heading popmenu-plus-heading popmenu-separated" aria-hidden="true">This thread</p>
                  <button type="button" role="menuitem" className="popmenu-item popmenu-arrow" disabled={busy} title={`${modeInfo.hint}. Shift+Tab in the message box changes it.`} onClick={() => { close(); bring('mode'); }}><span>Mode</span><span className="model-effort-value">{modeInfo.name}</span>{ARROW}</button>
                  <button type="button" role="menuitem" className="popmenu-item popmenu-arrow" disabled={!configured || busy} onClick={() => { close(); bring('model'); }}><span>Model</span><span className="model-effort-value">{modelShown === 'Model' ? '' : modelShown}</span>{ARROW}</button>
                  {canUseComputer() && <button type="button" role="menuitemcheckbox" aria-checked={preferences.value.computerUse} className="popmenu-item popmenu-checkable" title="Mobius can see and use other programs on this computer. Sending, paying or deleting still asks." onClick={() => { close(); void preferences.set({ computerUse: !preferences.value.computerUse }); }}><Check on={preferences.value.computerUse} /><span>Use this computer</span></button>}
                  <button type="button" role="menuitem" className="popmenu-item popmenu-arrow" onClick={() => { close(); bring('speaker'); }}><span>Speak out loud</span>{ARROW}</button>
                <button type="button" role="menuitem" className="popmenu-item popmenu-arrow popmenu-separated" onClick={() => { close(); onOpenSettings('safety'); }}>
                  <span>Apps Mobius can use</span>{ARROW}
                </button>
                <button type="button" role="menuitem" className="popmenu-item popmenu-arrow" onClick={() => { close(); onOpenSettings('safety'); }}>
                  <span>Permissions</span>{ARROW}
                </button>
                {onOpenAbilities && (
                  <button type="button" role="menuitem" className="popmenu-item popmenu-arrow popmenu-separated" onClick={() => { close(); onOpenAbilities(); }}>
                    <span>Manage in Store</span>{ARROW}
                  </button>
                )}
              </>
            )}
          </PopMenu>
          {/* Mode and Permission are the shared ChoiceMenu; the wrapper keeps the composer row's layout rules. */}
          {inRow('mode', modeInfo.id !== 'agent') && <span className="popmenu" data-put="mode">
            <ChoiceMenu
              label="Mode"
              value={modeInfo.id}
              onChange={setMode}
              choices={modesFor(surface?.app).map((option, i) => ({ value: option.id, label: option.name, meaning: option.hint, ...(i === CHAT_MODES.length ? { separated: true } : {}) }))}
              footer={[{ label: 'Next mode', keys: 'Shift+Tab', run: () => setMode(nextChatMode(mode, surface?.app)) }]}
              trigger={<button type="button" className="pill pill-compact" aria-label={`Mode: ${modeInfo.name}`} disabled={busy} title={`Mode: ${modeInfo.name}. ${modeInfo.hint}. Shift+Tab in the message box changes it.`}><span className="pill-text">{modeInfo.name}</span><svg className="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg></button>}
            />
          </span>}
          {/* Research mode: how deep and where Mobius looks, as Perplexity's focus (kept for the next question). */}
          {modeInfo.id === 'research' && (
            <>
              <span className="popmenu">
                <ChoiceMenu
                  label="Look in"
                  value={research.scope}
                  onChange={(scope) => { saveResearchChoices({ scope }); setResearch((r) => ({ ...r, scope })); }}
                  choices={SCOPES.map((option) => ({ value: option.id, label: option.label, meaning: option.detail }))}
                  trigger={<button type="button" className="pill pill-compact" aria-label={`Look in: ${scopeInfo.label}`} disabled={busy} title={`Look in: ${scopeInfo.label}. ${scopeInfo.detail}`}><span className="pill-text">{scopeInfo.short}</span><svg className="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg></button>}
                />
              </span>
              <span className="popmenu">
                <ChoiceMenu
                  label="Depth"
                  value={research.depth}
                  onChange={(depth) => { saveResearchChoices({ depth }); setResearch((r) => ({ ...r, depth })); }}
                  choices={DEPTHS.map((option) => ({ value: option.id, label: option.label, meaning: option.detail }))}
                  trigger={<button type="button" className="pill pill-compact" aria-label={`Depth: ${depthInfo.label}`} disabled={busy} title={`Depth: ${depthInfo.label}. ${depthInfo.detail}`}><span className="pill-text">{depthInfo.label}</span><svg className="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg></button>}
                />
              </span>
            </>
          )}
          <span className="popmenu">
            <ChoiceMenu
              label="Permission"
              value={permission.id}
              onChange={(id) => { const option = PERMISSIONS.find((p) => p.id === id); if (option) choosePermission(option); }}
              choices={PERMISSIONS.map((option) => ({ value: option.id, label: option.name, meaning: option.hint }))}
              footer={[
                ...(conversation ? [{ label: everything ? 'Stop running everything in this thread' : 'Run everything in this thread…', run: toggleEverything }] : []),
                { label: 'Always ask and never lists…', run: () => onOpenSettings('safety') },
              ]}
              trigger={<button type="button" className="pill pill-compact" data-space={inSpace ? '' : undefined} data-auto={inSpace?.auto || undefined} data-everything={everything || undefined} aria-label={`Permission: ${everything ? 'Run everything' : inSpace?.name ?? permission.name}`} title={everything ? 'Run everything in this thread: steps run without asking, commands and scripts too, and a script can still change or remove files. Mobius still asks before paying, sending to other people, deleting, pushing or publishing, reading secrets and confirming in another program. Something Mobius reads from outside can still mislead it, so use it for work you can undo.' : inSpace ? inSpace.title : `Permission: ${permission.name}. ${permission.hint}`}><span className="pill-text"><span className="pill-long">{everything ? 'Run everything' : inSpace?.name ?? permission.name}</span><span className="pill-short">{everything ? 'All' : inSpace?.short ?? permission.short}</span></span><svg className="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg></button>}
            />
          </span>
          {inRow('model', false) && <PopMenu label="Model" buttonLabel={modelShown === 'Model' ? 'Model' : `Model: ${modelShown}`} className="pill pill-model" disabled={!configured || busy} onOpen={loadModels} title={bestFit ? `Model: Best fit (${quickName} for short questions, ${modelName} for the rest)${effort ? ` · ${effortLabel} effort` : ''}` : modelName ? `Model: ${modelName}${effort ? ` · ${effortLabel} effort` : ''}` : 'Model'} trigger={<><svg className="pill-model-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.5" /><path d="M6 2v2M10 2v2M6 12v2M10 12v2M2 6h2M2 10h2M12 6h2M12 10h2" /></svg><span className="pill-text">{bestFit ? 'Best fit' : pillName || 'Model'}{effort ? <span className="pill-suffix"> · {effortLabel}</span> : null}</span><svg className="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg></>}>
            {(close) => (
              <div className="model-menu">
                <input type="search" className="model-find" aria-label="Find a model" placeholder="Find a model" value={find} autoFocus onChange={(event) => setFind(event.target.value)} />
                {/* Best fit first: the default, once a quick model is chosen in Settings. */}
                <button type="button" role="menuitemradio" aria-checked={bestFit} disabled={!quickName} className="popmenu-item popmenu-checkable popmenu-two model-best-fit" onClick={() => { close(); chooseBestFit(true); }}>
                  <Check on={bestFit} /><span className="popmenu-two-text"><span>Best fit</span><span className="popmenu-hint">{quickName ? `${quickName} for short questions, ${pillName || 'the chat model'} for the rest` : 'Needs a quick model'}</span></span>
                </button>
                {!quickName && <button type="button" role="menuitem" className="popmenu-item popmenu-arrow model-best-fit-link" onClick={() => { close(); onOpenSettings(); }}><span>Choose a quick model in Settings</span>{ARROW}</button>}
                <div className="model-groups">
                  {models.state !== 'ready' && modelName && <p className="popmenu-item popmenu-checkable" aria-current="true"><Check on /><span>{modelName}</span></p>}
                  {models.state !== 'ready' && <p className="popmenu-note" role="status">Loading models…</p>}
                  {models.state === 'ready' && models.catalog.groups.length === 0 && <p className="popmenu-note">Nothing is set up yet. Add a provider key, sign in to a plan, or download a model in Settings.</p>}
                  {models.state === 'ready' && models.catalog.groups.length > 0 && shown.length === 0 && <p className="popmenu-note">No model matches “{find}”.</p>}
                  {shown.map((group) => (
                    <section key={`${group.kind}-${group.id}`} className="model-group" role="group" aria-label={group.name}>
                      <header className="model-group-head"><span>{group.name}</span>{(group.active || KIND_NOTE[group.kind] !== group.name) && <span className="popmenu-hint">{group.active ? 'In use' : KIND_NOTE[group.kind]}</span>}</header>
                      {group.error && <p className="popmenu-note" role="alert">{group.error}</p>}
                      {group.models.map((model) => (
                        <button key={model.id} type="button" role="menuitemradio" aria-checked={!bestFit && isCurrent(group, model)} className="popmenu-item popmenu-checkable" title={`${model.label} · ${group.name}`} onClick={() => void chooseModel(group, model, close)}>
                          <Check on={!bestFit && isCurrent(group, model)} /><span>{model.label}</span>
                        </button>
                      ))}
                    </section>
                  ))}
                </div>
                <button type="button" role="menuitem" className="popmenu-item popmenu-link" onClick={() => { close(); onOpenSettings(); }}>Add providers and models…</button>
                {!effortOpen ? (
                  <button type="button" role="menuitem" className="popmenu-item popmenu-arrow model-effort" aria-expanded={false} onClick={() => setEffortOpen(true)}>
                    <span>Effort</span><span className="model-effort-value">{effortLabel}</span>{ARROW}
                  </button>
                ) : (
                <div className="popmenu-section" role="group" aria-label="Thinking">
                  <button type="button" role="menuitem" className="popmenu-item model-effort-back" aria-expanded onClick={() => setEffortOpen(false)}><svg className="popmenu-arrow-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5" /></svg><span>Effort</span></button>
                  {EFFORTS.map((option) => (
                    <button key={option.id} type="button" role="menuitemradio" aria-checked={option.id === effort} className="popmenu-item popmenu-checkable" title={option.id === 'none' ? 'Thinking off, for models on this computer' : undefined} onClick={() => { close(); onEffort(option.id); }}>
                      <Check on={option.id === effort} /><span>{option.label}</span>
                    </button>
                  ))}
                </div>
                )}
              </div>
            )}
          </PopMenu>}
        </div>
        <div className="composer-actions">
          {contextUse && <ContextRing used={contextUse.used} limit={contextUse.limit} />}
          {dictation.state === 'recording' && <span className="rec" role="status" aria-label={`Listening ${clock(dictation.seconds)}`}>{look === 'trefoil' ? <LivingTrefoil className="rec-trefoil" mode="listening" voice={dictation.level} /> : <LevelMeter level={dictation.level} />}{clock(dictation.seconds)}</span>}
          {dictation.state === 'transcribing' && <span className="rec" role="status">Turning speech into text…</span>}
          {canUseComputer() && preferences.value.computerUse && (
            <button type="button" className="round ghost composer-computer" aria-pressed={preferences.value.computerUse} aria-label="Use this computer"
              title={preferences.value.computerUse ? 'Mobius can see and use other programs on this computer. Sending, paying or deleting still asks. Press to turn it off.' : 'Let Mobius see and use other programs on this computer'}
              onClick={() => void preferences.set({ computerUse: !preferences.value.computerUse })}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="9.5" rx="1.5" /><path d="M7.5 16.5h5M10 13.5v3" /></svg>
            </button>
          )}
          {talk.status !== 'off' && <span className="rec talk-status" role="status" aria-label={talk.status === 'hearing' ? 'Talking: hearing you' : talk.status === 'muted' ? 'Talking: muted' : 'Talking: listening'}>{look === 'trefoil' ? <LivingTrefoil className="rec-trefoil" mode="listening" voice={talk.level} /> : <LevelMeter level={talk.level} />}<span className="talk-status-word">{talk.status === 'hearing' ? 'Hearing you' : talk.status === 'muted' ? 'Muted' : 'Listening'}</span></span>}
          <button type="button" className="round ghost composer-talk" aria-pressed={talk.status !== 'off'} aria-label={talk.status === 'off' ? 'Talk' : 'Stop talking'} title={talk.status === 'off' ? 'Mobius Live: talk while it works. It keeps listening, and each pause sends what you said' : 'End Mobius Live'} disabled={!canType || listening} onClick={pressTalk}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 8v4M7 5.5v9M10 3.5v13M13 5.5v9M16 8v4" /></svg>
          </button>
          <button type="button" className="round ghost composer-mic" data-recording={dictation.state === 'recording' || undefined} aria-label={dictation.state === 'recording' ? 'Stop dictation' : 'Dictate'} title={dictation.state === 'recording' ? 'Stop and insert the words (Esc cancels)' : `Dictate (${DICTATE_KEYS})`} disabled={!canType || (busy && !talkWhileBusy) || dictation.state === 'transcribing' || talk.status !== 'off'} onClick={dictation.toggle}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.5" y="3" width="5" height="9" rx="2.5" /><path d="M5 9.5a5 5 0 0 0 10 0M10 14.5V17" /></svg>
          </button>
          {inRow('speaker', preferences.value.speakReplies !== 'auto') && <SpeakerMenu value={preferences.value.speakReplies} onChange={(speakReplies) => void preferences.set({ speakReplies })} {...(onOpenVoice ? { onOpenVoice } : {})} />}
          {busy && onTakeOver && <button type="button" className="btn take-over" title="Mobius pauses at the next safe point and the apps are yours" onClick={() => void onTakeOver()}>Take over</button>}
          {busy && !(onAnswer && draft.trim()) ? (
            <button type="button" className="round stop" aria-label="Stop" title="Stop" onClick={onStop}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1.5" fill="currentColor" stroke="none" /></svg>
            </button>
          ) : (
            <button type="submit" className="round send" aria-label={onAnswer ? 'Answer' : 'Send'} title={onAnswer ? 'Answer' : 'Send'} disabled={!canSend && !(onAnswer && draft.trim())}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 15V5M5.5 9.5 10 5l4.5 4.5" /></svg>
            </button>
          )}
        </div>
      </div>
      {voiceSaid && !shownProblem && <p className="composer-sent" role="status">{voiceSaid}</p>}
      {sentToServer && !shownProblem && <p className="composer-sent" role="status">Sent to your server. It will be on the Desk when it is done.</p>}
      {shownProblem && <p className="composer-problem" role="alert">{shownProblem}{!problem && dictation.setup && onOpenVoice && <> <button type="button" className="link-btn" onClick={() => { dictation.clearProblem(); onOpenVoice('listening'); }}>Voice settings</button></>}</p>}
    </form>
  );
}

/** How much of the model's window the conversation takes: a 13px ring that fills, with its percent. */
function ContextRing({ used, limit }: { used: number; limit: number }) {
  const share = Math.min(1, Math.max(0, used / limit));
  const percent = Math.round(share * 100);
  const r = 5;
  const around = 2 * Math.PI * r;
  return (
    <span className="context-ring" role="meter" aria-label="Context used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
      title={`Context used: ${percent}% (about ${used.toLocaleString()} of ${limit.toLocaleString()} tokens). Mobius summarizes older messages when it fills.`}>
      <svg viewBox="0 0 13 13" width="13" height="13" aria-hidden="true">
        <circle cx="6.5" cy="6.5" r={r} className="context-ring-track" />
        <circle cx="6.5" cy="6.5" r={r} className="context-ring-fill" strokeDasharray={`${share * around} ${around}`} transform="rotate(-90 6.5 6.5)" />
      </svg>
      <span className="context-ring-text">{percent}%</span>
    </span>
  );
}

/** The mark beside the chosen item of a menu, as macOS menus have. */
function Check({ on }: { on: boolean }) {
  return <svg className="popmenu-check" viewBox="0 0 12 12" aria-hidden="true">{on && <path d="M2.5 6.5 5 9l4.5-6" />}</svg>;
}

/** How loud the microphone is now: five bars, as the system shows it while listening. */
function LevelMeter({ level }: { level: number }) {
  return (
    <span className="level-meter" aria-hidden="true">
      {[0.08, 0.2, 0.35, 0.5, 0.7].map((at) => <span key={at} data-on={level > at || undefined} />)}
    </span>
  );
}
