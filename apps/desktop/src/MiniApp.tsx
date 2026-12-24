import { useEffect, useMemo, useState } from 'react';
import type { LiveBarView } from '@mobius/shared';
import { ChatPanel } from './ChatPanel';
import { LiveBarFace } from './LiveBar';
import { useAgentSettings } from './useAgentSettings';
import { useAppearance } from './useAppearance';
import { useBots } from './useBots';
import { STORAGE_KEY, useConversation } from './useConversation';
import { useCoreStatus } from './useCoreStatus';
import { usePreferences } from './usePreferences';

/** True in the Little Mobius window. The shell gives it the label `mini`; `?view=mini` shows it in a plain browser. */
export function isMiniWindow(): boolean {
  const meta = (window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata;
  if (meta?.currentWindow?.label === 'mini') return true;
  try { return new URLSearchParams(window.location.search).get('view') === 'mini'; } catch { return false; }
}

/**
 * Mobius Live's state at the top of Little Mobius, while Live is on and Mobius is behind other programs: then Little
 * Mobius is the Live bar's card (live_float.rs), and the bar steps aside for it. Null otherwise.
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

/**
 * Little Mobius: the agent in a small window that stays above other apps. Same conversations as the main window,
 * nothing else on screen. Settings and the rest open in the main window. Opened from Mobius Live's bar it is the bar's
 * card, with Live's state at its top, and it takes the keyboard only once clicked.
 */
export function MiniApp() {
  const coreStatus = useCoreStatus();
  const bots = useBots();
  const botIds = useMemo(() => bots.bots.map((bot) => bot.id), [bots.bots]);
  const conversation = useConversation(coreStatus, botIds);
  const preferences = usePreferences();
  useAppearance();
  const { settings, save, reload } = useAgentSettings();
  const [onTop, setOnTop] = useState(true);
  const live = useLiveView();
  useFollowMain(conversation.select, conversation.id);
  // Opened from the Live bar it is not the window in front: the message box waits to be clicked.
  const [takeFocus] = useState(() => document.hasFocus());
  // Brought forward by its key from another program (Settings › Keyboard): straight into the message box.
  const [focusToken, setFocusToken] = useState(0);
  useEffect(() => window.mobius.mini.onKeys?.(() => setFocusToken((n) => n + 1)), []);
  // Just opened, the message box can't be typed in until Mobius has started: it gets the keyboard then, unless
  // something else in the card has it.
  const ready = coreStatus === 'ready' && !!settings?.configured;
  useEffect(() => {
    if (ready && document.hasFocus() && document.activeElement === document.body) setFocusToken((n) => n + 1);
  }, [ready]);
  // Esc with nothing typed puts it away and gives the keyboard back to the program before it. Also with Live off: Live
  // may have ended while its card was open, or be on in another window. Then, while Mobius works, Esc is only for Stop.
  const stops = conversation.state.busy && !live;
  useEffect(() => {
    if (stops) return;
    const away = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"], [contenteditable=""]');
      if (typing && ((event.target as HTMLInputElement).value ?? (event.target as HTMLElement).textContent ?? '').trim()) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      void window.mobius.liveBar?.act('wake');
      void window.mobius.mini.close();
    };
    window.addEventListener('keydown', away);
    return () => window.removeEventListener('keydown', away);
  }, [stops]);
  const toMain = () => void window.mobius.mini.showMain();
  const controls = (
    <span className="mini-controls">
      <button type="button" className="strip-btn" aria-pressed={onTop} aria-label={onTop ? 'Stop keeping above other windows' : 'Keep above other windows'} title={onTop ? 'Kept above other windows' : 'Keep above other windows'}
        onClick={() => { const next = !onTop; setOnTop(next); void window.mobius.mini.setOnTop(next); }}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3h6M8 3v6l-3 4h10l-3-4V3M10 13v4" /></svg>
      </button>
      <button type="button" className="strip-btn" aria-label="Open in Mobius" title="Open in Mobius" onClick={toMain}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 4h5v5M16 4l-7 7M14 12v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3" /></svg>
      </button>
    </span>
  );
  return (
    <div className="mini" data-core={coreStatus}>
      {live && (
        <div className="mini-live">
          {/* The answers to an ask are in the conversation below, with all it will do; here only what Live is doing. */}
          <LiveBarFace
            view={{ ...live, ask: null, rest: false }}
            act={(action, ask) => {
              // Pressing the mark puts the card away and brings the bar back.
              if (action === 'open') { void window.mobius.liveBar?.act('wake'); void window.mobius.mini.close(); return; }
              void window.mobius.liveBar?.act(action, ask);
            }}
            mark={{ action: 'open', title: 'Back to the Live bar' }}
          />
        </div>
      )}
      <ChatPanel
        takeFocus={takeFocus}
        focusToken={focusToken}
        surface={{ app: 'agent', hasPage: false, note: null, tasks: null }}
        state={conversation.state}
        settings={settings}
        coreReady={coreStatus === 'ready'}
        onSend={(text, items, options) => void conversation.send(text, items, options)}
        onStop={conversation.stop}
        onAnswer={conversation.answer}
        onReply={conversation.reply}
        onSaveSettings={save}
        conversations={conversation.list}
        activeConversation={conversation.id}
        onNewConversation={() => conversation.newConversation()}
        onSelectConversation={conversation.select}
        onOpenSettings={toMain}
        onRetry={conversation.retry}
        onEdit={conversation.edit}
        onDetails={conversation.toolDetails}
        effort={preferences.value.reasoningEffort}
        onEffort={(reasoningEffort) => void preferences.set({ reasoningEffort })}
        onModelChanged={() => void reload()}
        pin={controls}
      />
    </div>
  );
}
