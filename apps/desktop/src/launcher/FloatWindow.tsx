import { type DragEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MAX_CONTEXT_ITEMS } from '@mobius/shared';
import type { BrowserTabState, ContextItem, FloatHere, FloatShown, LaunchChoice, LauncherAnswer, LiveBarView } from '@mobius/shared';
import { ChatPanel } from '../mobius/ChatPanel';
import { Launcher, type FoundItem } from './Launcher';
import { LiveBarFace } from '../live/LiveBar';
import { findApp, type AppId } from '../apps';
import { useDictation } from '../composer/useDictation';
import { FloatFree } from './FloatFree';
import { useClipboardHistory } from './launcher-clipboard';
import { useSystemSearch } from './launcher-system';
import { selectedItem, thingFrom, wordsToInsert, type Thing } from './float-things';
import { MAX_PICTURES } from '../common/media/picture';
import { isWidgetId } from './launcher-widgets';
import { LivingTrefoil } from '../ui/DotMatrix';
import { useAgentSettings } from '../mobius/useAgentSettings';
import { useAppearance } from '../common/basics/useAppearance';
import { useBots } from '../apps/home/useBots';
import { STORAGE_KEY, useConversation } from '../mobius/useConversation';
import { useCoreStatus } from '../common/basics/useCoreStatus';
import { usePreferences } from '../common/basics/usePreferences';
import { windowName } from '../bridge/transport';
import './float.css';

/** True in the floating Mobius's window. The shell gives it the label `float`; `?view=float` shows it in a plain browser. */
export function isFloatWindow(): boolean {
  if (windowName() === 'float') return true;
  try { return new URLSearchParams(window.location.search).get('view') === 'float'; } catch { return false; }
}

/** The tallest it grows: most of the screen, so the work under it can still be seen, and never past what the shell gives. */
export const tallest = (screenHeight: number): number => Math.max(320, Math.min(720, Math.round(screenHeight * 0.7)));

/** Tells the shell how big the window is to be, each time what is drawn changes size. */
function useFit(ref: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const say = () => { const box = el.getBoundingClientRect(); if (box.height > 0) void window.mobius.float?.fit(Math.ceil(box.width), Math.ceil(box.height)); };
    say();
    const watch = new ResizeObserver(say);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
}

/**
 * Mobius Live's state at the top of the conversation, while Live is on and Mobius is behind other programs: then this
 * window stands in for Live's bar (live_float.rs). Null otherwise.
 */
function useLiveView(): LiveBarView | null {
  const [view, setView] = useState<LiveBarView | null>(null);
  useEffect(() => {
    const bar = window.mobius?.liveBar;
    if (!bar) return;
    const stop = bar.onState(setView);
    void bar.last().then((last) => setView((now) => now ?? last));
    return stop;
  }, []);
  return view;
}

/** Follows the conversation the main window moves to, so the card opened from Live shows the one Mobius is in. */
function useFollowMain(select: (id: string) => void, open: string) {
  useEffect(() => {
    const heard = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY && event.newValue && event.newValue !== open && /^[A-Za-z0-9_-]{1,64}$/.test(event.newValue)) select(event.newValue);
    };
    window.addEventListener('storage', heard);
    return () => window.removeEventListener('storage', heard);
  }, [select, open]);
}

const run = (chosen: LaunchChoice) => void window.mobius.float?.run(chosen);
const close = () => void window.mobius.float?.close();

/**
 * The field: the same launcher as Ctrl+K, over whatever program is in front. Choosing something hands it to the main
 * window, which comes forward and opens it; a question is answered here. What it finds in your apps, and the commands,
 * come from the main window, which holds them: it asks as you type, and what is chosen goes back by id.
 */
export function Field({ shown, onAsk, chips, desk }: { shown: boolean; onAsk: (text: string) => void; chips: ReactNode; /** Lays the Desk over the program. */ desk?: () => void }) {
  const appearance = useAppearance();
  const [tabs, setTabs] = useState<BrowserTabState[]>([]);
  const clipboard = useClipboardHistory();
  const system = useSystemSearch(shown);
  const [commands, setCommands] = useState<LauncherAnswer['commands']>([]);
  const [widgets, setWidgets] = useState<NonNullable<LauncherAnswer['widgets']>>([]);
  const answers = useRef(new Map<string, readonly FoundItem[]>());
  const root = useRef<HTMLDivElement>(null);
  const dictation = useDictation(onAsk);
  const { cancel } = dictation;
  // Each time it is shown, what the main window holds now: earlier answers are forgotten, and the commands come fresh.
  useEffect(() => {
    if (!shown) { cancel(); return; }
    void window.mobius.browser.getState().then((state) => setTabs(state.tabs)).catch(() => undefined);
    answers.current.clear();
    void window.mobius.float?.find('').then((answer) => { setCommands(answer.commands); setWidgets(answer.widgets ?? []); }).catch(() => undefined);
    const frame = window.requestAnimationFrame(() => root.current?.querySelector('input')?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [shown, cancel]);
  const find = useCallback((query: string): readonly FoundItem[] | Promise<readonly FoundItem[]> => {
    const known = answers.current.get(query);
    if (known || !window.mobius.float) return known ?? [];
    return window.mobius.float.find(query).then((answer) => {
      setCommands(answer.commands);
      const items = answer.items.flatMap((item): FoundItem[] => (findApp(item.app) ? [{ id: item.id, app: item.app as AppId, label: item.label, ...(item.detail ? { detail: item.detail } : {}), run: () => run({ kind: 'found', id: item.id }) }] : []));
      answers.current.set(query, items);
      return items;
    });
  }, []);
  const place = (to: 'home' | 'activity' | 'abilities' | 'settings') => () => run({ kind: 'place', place: to });
  const listening = dictation.state === 'recording';
  return (
    <div className="float-field" ref={root}>
      <Launcher
        inline
        fieldAlone
        floating={{
          with: chips,
          mark: <LivingTrefoil className="float-mark" mode={listening ? 'listening' : 'rest'} />,
          actions: (typed) => (
            <span className="float-actions">
              {desk && !typed.trim() && <button type="button" className="float-icon" aria-label="Show your Desk here" title="Show your Desk here" onClick={desk}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4" width="13" height="12" rx="2.5" /><path d="M3.500 9.500h13M10 9.500V16" /></svg>
              </button>}
              <button type="button" className="float-icon" aria-label={listening ? 'Stop and ask' : 'Say it instead'} title={listening ? 'Stop and ask' : 'Say it instead'} aria-pressed={listening} disabled={dictation.state === 'transcribing'} onClick={dictation.toggle}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.5" y="3" width="5" height="9" rx="2.5" /><path d="M4.5 9.500a5.5 5.5 0 0 0 11 0M10 15v2.5" /></svg>
              </button>
              <button type="button" className="float-icon" aria-label="Talk with Mobius Live" title="Talk with Mobius Live" onClick={() => run({ kind: 'live' })}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 8v4M7 5.500v9M10 3.500v13M13 5.500v9M16 8v4" /></svg>
              </button>
              <button type="button" className="float-icon" data-main aria-label="Ask Mobius" title="Ask Mobius" disabled={!typed.trim()} onClick={() => onAsk(typed)}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4.500M5 9.500l5-5 5 5" /></svg>
              </button>
            </span>
          ),
        }}
        open={shown}
        onClose={close}
        tabs={tabs}
        onNewTab={() => run({ kind: 'new-tab' })}
        onActivateTab={(id) => run({ kind: 'tab', id })}
        onOpenApp={(app: AppId) => run({ kind: 'app', app })}
        pinned={appearance.value.sidebarApps}
        onPinned={(sidebarApps) => void appearance.set({ sidebarApps: sidebarApps })}
        onOpenRecent={(item) => run({ kind: 'recent', app: item.app, ref: item.ref, label: item.label })}
        places={{ home: place('home'), activity: place('activity'), abilities: place('abilities'), settings: place('settings') }}
        onOpenMobius={() => run({ kind: 'mobius' })}
        onAsk={onAsk}
        onStartTask={(text) => run({ kind: 'task', text })}
        find={find}
        widgets={widgets.flatMap((w) => (findApp(w.app) && isWidgetId(w.id) ? [{ ...w, id: w.id, app: w.app as AppId, run: () => run({ kind: 'found', id: `widget:${w.id}` }) }] : []))}
        clipboard={clipboard}
        system={system}
        commands={commands.map((c) => ({ ...c, run: () => run({ kind: 'command', id: c.id }) }))}
        onAskAbout={(item) => run({ kind: 'ask-about', app: item.app ?? '', label: item.label, ...(item.detail ? { detail: item.detail } : {}) })}
      />
      {dictation.problem && <p className="float-problem" role="alert">{dictation.problem}{dictation.setup && <button type="button" className="link-btn" onClick={place('settings')}>Open Settings</button>}</p>}
    </div>
  );
}

/**
 * The one floating Mobius (docs/design/floating-mobius.md): a field at the top of the screen, over any program, that
 * grows into the answer. The same conversations as the main window; Settings and the rest open there. Opened from
 * Mobius Live's bar it is the conversation, with Live's state at its top, and takes the keyboard only once clicked.
 */
export function FloatWindow() {
  const coreStatus = useCoreStatus();
  const bots = useBots();
  const botIds = useMemo(() => bots.bots.map((bot) => bot.id), [bots.bots]);
  const conversation = useConversation(coreStatus, botIds);
  const preferences = usePreferences();
  useAppearance();
  const { settings, save, reload } = useAgentSettings();
  const [shows, setShows] = useState<FloatShown['shows'] | null>(null);
  // Counts the times it was opened: the field starts empty each time.
  const [opened, setOpened] = useState(0);
  const [focusToken, setFocusToken] = useState(0);
  const [onTop, setOnTop] = useState(true);
  // What was asked in the field, until its own chat is the open one.
  const [asking, setAsking] = useState<{ text: string; items: ContextItem[]; images: string[] } | null>(null);
  // What goes with it: the words selected in the program it opened over, and what was dropped on it.
  const [here, setHere] = useState<FloatHere | null>(null);
  const [selected, setSelected] = useState<ContextItem | null>(null);
  const [things, setThings] = useState<Thing[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useLiveView();
  const frame = useRef<HTMLDivElement>(null);
  useFollowMain(conversation.select, conversation.id);
  useFit(frame);

  const askNow = useRef<(text: string) => void>(() => undefined);
  useEffect(() => {
    const show = (shown: FloatShown) => {
      setShows(shown.shows);
      setOpened((n) => n + 1);
      if (shown.keys) setFocusToken((n) => n + 1);
      // Opened with its key, it knows afresh what is under it; opened from Live's bar, nothing was looked at.
      setHere(shown.here ?? null);
      if (shown.ask) askNow.current(shown.ask);
      if (shown.shows === 'field') { setSelected(selectedItem(shown.here ?? null)); setThings([]); setProblem(null); }
    };
    const stop = window.mobius.float?.onShown(show);
    void window.mobius.float?.shows().then(show);
    document.documentElement.classList.add('float-window');
    return () => { stop?.(); document.documentElement.classList.remove('float-window'); };
  }, []);

  // A question from the field starts a chat of its own; it is sent once that chat is the open one.
  const { startFresh, send, id, state } = conversation;
  const from = useRef(id);
  const ask = useCallback((text: string) => {
    if (!text.trim()) return;
    void window.mobius.float?.chat();
    setShows('chat');
    from.current = id;
    startFresh();
    setAsking({ text: text.trim(), items: [...(selected ? [selected] : []), ...things.flatMap((t) => (t.kind === 'words' ? [t.item] : []))].slice(0, MAX_CONTEXT_ITEMS), images: things.flatMap((t) => (t.kind === 'picture' ? [t.picture] : [])).slice(0, MAX_PICTURES) });
    setSelected(null);
    setThings([]);
    setProblem(null);
    setFocusToken((n) => n + 1);
  }, [startFresh, id, selected, things]);
  askNow.current = ask;
  useEffect(() => {
    if (asking === null || id === from.current) return;
    setAsking(null);
    void send(asking.text, asking.items, asking.images.length > 0 ? { images: asking.images } : {});
  }, [asking, id, send]);

  // Just opened, the message box can't be typed in until Mobius has started: it gets the keyboard then, unless
  // something else here has it.
  const ready = coreStatus === 'ready' && !!settings?.configured;
  useEffect(() => {
    if (ready && document.hasFocus() && document.activeElement === document.body) setFocusToken((n) => n + 1);
  }, [ready]);

  // Esc with nothing typed puts it away and gives the keyboard back to the program before it. With Live off, while
  // Mobius works, Esc is only for Stop. (The field has its own Esc.)
  const stops = state.busy && !live;
  useEffect(() => {
    if (stops || shows !== 'chat') return;
    const away = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"], [contenteditable=""]');
      if (typing && ((event.target as HTMLInputElement).value ?? (event.target as HTMLElement).textContent ?? '').trim()) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      void window.mobius.liveBar?.act('wake');
      close();
    };
    window.addEventListener('keydown', away);
    return () => window.removeEventListener('keydown', away);
  }, [stops, shows]);

  // Files and pictures dropped anywhere on it go with the question. In the conversation they go in its message box.
  const [over, setOver] = useState(false);
  const [incoming, setIncoming] = useState<{ token: number; item?: ContextItem; pictures?: string[] } | null>(null);
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  const take = async (files: readonly File[]) => {
    const got = await Promise.all(files.slice(0, MAX_CONTEXT_ITEMS).map(thingFrom));
    const fine = got.filter((t): t is Thing => !('problem' in t));
    setProblem(got.flatMap((t) => ('problem' in t ? [t.problem] : []))[0] ?? (files.length > MAX_CONTEXT_ITEMS ? `At most ${MAX_CONTEXT_ITEMS} things go with one message.` : null));
    if (shows === 'field') { setThings((was) => [...was, ...fine].slice(-MAX_CONTEXT_ITEMS)); frame.current?.querySelector('input')?.focus(); return; }
    const pictures = fine.flatMap((t) => (t.kind === 'picture' ? [t.picture] : []));
    // One at a time, each with a number of its own: the message box takes a number once.
    const given = [...(pictures.length > 0 ? [{ pictures }] : []), ...fine.flatMap((t) => (t.kind === 'words' ? [{ item: t.item }] : []))];
    for (const one of given) {
      setIncoming((was) => ({ token: Math.max(Date.now(), (was?.token ?? 0) + 1), ...one }));
      await new Promise((next) => window.setTimeout(next, 0));
    }
  };
  const chip = (key: string, name: string, note: string, remove: () => void, picture?: string) => (
    <li key={key} className="chip float-chip">
      {picture && <img src={picture} alt="" />}
      <span className="chip-title">{name}</span>
      {note && <span className="chip-kind">{note}</span>}
      <button type="button" className="chip-remove" aria-label={`Remove ${name.slice(0, 60)}`} onClick={() => { remove(); frame.current?.querySelector('input')?.focus(); }}><svg viewBox="0 0 10 10" aria-hidden="true"><path d="m2 2 6 6M8 2 2 8" /></svg></button>
    </li>
  );
  const chips = (selected || things.length > 0) ? (
    <ul className="chips float-chips" aria-label="Goes with your question">
      {selected && chip('selected', selected.text.replace(/\s+/g, ' ').slice(0, 200), 'Selected', () => setSelected(null))}
      {things.map((t, i) => chip(`${i}`, t.kind === 'words' ? t.item.title : t.name, t.kind === 'words' ? t.note ?? '' : '', () => setThings((was) => was.filter((o) => o !== t)), t.kind === 'picture' ? t.picture : undefined))}
    </ul>
  ) : null;
  const insert = async (answer: string): Promise<string | null> => {
    const done = await window.mobius.float?.insert(wordsToInsert(answer));
    return done && !done.ok ? done.error : null;
  };

  const toMain = () => void window.mobius.float?.showMain();
  const putAway = () => { void window.mobius.liveBar?.act('wake'); close(); };
  const controls = (
    <span className="float-controls">
      <button type="button" className="strip-btn" aria-pressed={onTop} aria-label={onTop ? 'Stop keeping above other windows' : 'Keep above other windows'} title={onTop ? 'Kept above other windows' : 'Keep above other windows'}
        onClick={() => { const next = !onTop; setOnTop(next); void window.mobius.float?.setOnTop(next); }}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3h6M8 3v6l-3 4h10l-3-4V3M10 13v4" /></svg>
      </button>
      <button type="button" className="strip-btn" aria-label="Open in Mobius" title="Open in Mobius" onClick={toMain}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 4h5v5M16 4l-7 7M14 12v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3" /></svg>
      </button>
      <button type="button" className="strip-btn" aria-label="Close" title="Close (Esc)" onClick={putAway}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.500l-9 9" /></svg>
      </button>
    </span>
  );
  return (
    <div className="float" ref={frame} data-shows={shows ?? 'field'} data-core={coreStatus} style={{ maxHeight: tallest(window.screen.availHeight) }}
      onDragOver={(event) => { if (!hasFiles(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setOver(true); }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(event) => { if (!hasFiles(event)) return; event.preventDefault(); setOver(false); void take([...event.dataTransfer.files]); }}>
      {over && <div className="float-drop" role="status"><strong>Drop it here</strong><span>Then say what to do with it</span></div>}
      {shows === 'field' && <Field key={opened} shown onAsk={ask} chips={chips} {...(window.mobius.platform === 'win32' && window.mobius.deskOver ? { desk: () => void window.mobius.deskOver?.open() } : {})} />}
      {shows === 'field' && selected && <FloatFree key={`free ${opened}`} words={selected.text} onPut={here?.writes ? insert : undefined}
        onShow={(e) => run({ kind: 'open', target: { app: 'calendar', date: e.start.slice(0, 10), event: e.id } })} />}
      {problem && <p className="float-problem" role="alert">{problem}</p>}
      {shows === 'chat' && <>
        {/* The empty strip at the top moves the window, as a title bar does. */}
        <div className="float-grip" data-tauri-drag-region aria-hidden="true" onPointerDown={() => void window.mobius.float?.moved()} />
        {live && (
          <div className="float-live">
            {/* The answers to an ask are in the conversation below, with all it will do; here only what Live is doing. */}
            <LiveBarFace
              view={{ ...live, ask: null, rest: false }}
              act={(action, answered) => {
                // Pressing the mark puts the conversation away and brings the bar back.
                if (action === 'open') putAway();
                else void window.mobius.liveBar?.act(action, answered);
              }}
              mark={{ action: 'open', title: 'Back to the Live bar' }}
            />
          </div>
        )}
        <ChatPanel
          takeFocus={document.hasFocus()}
          focusToken={focusToken}
          surface={{ app: 'agent', hasPage: false, note: null, tasks: null }}
          state={state}
          settings={settings}
          coreReady={coreStatus === 'ready'}
          onSend={(text, items, options) => void send(text, items, options)}
          onStop={conversation.stop}
          onAnswer={conversation.answer}
          onReply={conversation.reply}
          onSaveSettings={save}
          conversations={conversation.list}
          activeConversation={id}
          onNewConversation={() => conversation.newConversation()}
          onSelectConversation={conversation.select}
          onOpenSettings={toMain}
          onRetry={conversation.retry}
          onEdit={conversation.edit}
          onDetails={conversation.toolDetails}
          effort={preferences.value.reasoningEffort}
          onEffort={(reasoningEffort) => void preferences.set({ reasoningEffort })}
          onModelChanged={() => void reload()}
          mark={<LivingTrefoil className="float-mark" mode={state.busy ? 'thinking' : 'rest'} />}
          pin={controls}
          incoming={incoming}
          {...(here?.writes ? { onInsert: insert } : {})}
        />
      </>}
    </div>
  );
}
