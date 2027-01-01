import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { slideChoices } from './ui/slide-choice';
import type { MobiusBridge } from '@mobius/shared';
import { installTauriBridge } from './bridge/tauri';
import { App } from './App';
import { WindowBoundary } from './window/AppBoundary';
import { LockGate } from './window/LockGate';
import { FloatWindow, isFloatWindow } from './launcher/FloatWindow';
import { DeskOver, isDeskOverWindow } from './window/desk/over/DeskOver';
import { LiveWindow, isLiveBarWindow } from './live/LiveWindow';
import { RecorderBar, isRecorderBarWindow } from './apps/recorder/RecorderBar';
import { RecorderPin, isRecorderPinWindow } from './apps/recorder/RecorderPin';
import { MotionRoot } from './common/basics/motion';
import { startKeepingEarlyKeys } from './common/basics/early-keys';
import { preloadPreferences } from './common/basics/usePreferences';
import { settleOpenViewState } from './common/basics/viewState';
import { carryOverViewState, keepViewStateCopy } from './window/view-state-carry';
import { followKept } from './review/ReviewStrip';
import { noteEngine } from './common/media/clip-play';
import { followSync } from './common/basics/apart-id';
// Inter, bundled so every platform draws the same letters; its optical sizes give the display cut at large sizes.
import '@fontsource-variable/inter/opsz.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './tokens.css';
import './editor/editor-base.css';
import './styles.css';
import './app-tiles.css';
import './live/live.css';
import './new-look.css';
import './foot.css';
import './covers';

declare global {
  interface Window {
    mobius: MobiusBridge;
  }
}

// In the dev server with no shell around it, a stand-in bridge lets the interface be looked at alone. It is
// asked for only there, so its sample files (and the PDF library that makes them) are in no build.
if (!installTauriBridge() && import.meta.env.DEV) (await import('./bridge/preview')).installPreviewBridge();

// No web page's right-click menu (Back, Reload, Inspect) anywhere in the app: a desktop app's own menus are the only ones.
// Text keeps it, for Cut, Copy and Paste: a field, editable text, or words the person has selected.
document.addEventListener('contextmenu', (event) => {
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, [contenteditable=""], [contenteditable="true"]')) return;
  if (window.getSelection()?.isCollapsed === false) return;
  event.preventDefault();
});

// What is pressed is not text: a double-click on a button, a row or a picture would otherwise select the words and
// pictures that come after it, and tint them. Whoever listens for the double-click still hears it.
document.addEventListener('mousedown', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (event.detail < 2 || !target || target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
  if (target.closest('button, summary, canvas, img, svg, [role="button"], [role="tab"], [role="option"], [role="treeitem"], [role="menuitem"], [role="slider"]')) event.preventDefault();
});

// A page that stops answering for half a second or more says so on the console (the e2e logs print it), so a change
// that showed late can be told from a slow read on the host.
try {
  new PerformanceObserver((list) => {
    for (const task of list.getEntries()) if (task.duration >= 500) console.log(`[mobius] page busy ${Math.round(task.duration)} ms`);
  }).observe({ type: 'longtask', buffered: false });
} catch { /* Not every web view reports long tasks. */ }

// A pinned screenshot's window may only ask for its own picture, so it starts none of what follows.
if (isRecorderPinWindow()) createRoot(document.getElementById('root')!).render(<RecorderPin />);
else await start();

async function start(): Promise<void> {
  // The main window: view state saved from another web engine comes back if this one starts empty, and a copy is kept.
  const mainWindow = !isFloatWindow() && !isLiveBarWindow() && !isDeskOverWindow();
  if (mainWindow) await carryOverViewState();

  // This profile's own view state (hidden calendars, the last sheet), before anything reads it.
  settleOpenViewState();
  // What was kept of Mobius's changes, so no review is offered twice.
  await followKept();
  if (mainWindow) keepViewStateCopy();
  // Whether films can show their picture in this window (Chromium without the GPU cannot), before an app asks.
  // Glass is drawn solid when Chromium has no GPU: blurring in software slowed scrolling to about 22 frames a second.
  void window.mobius?.uiEngine?.get().then((state) => {
    noteEngine(state);
    if (state?.gpu === false) document.documentElement.dataset.drawing = 'software';
  }, () => undefined);

  // New things get ids of their own while other computers may add to the same files.
  followSync();

  // Shortcuts pressed before the saved ones are read are kept, and answered once they are (see App).
  startKeepingEarlyKeys();

  // No see-through glass when the system asks for none: the shell reads Windows' Transparency effects setting, which
  // prefers-reduced-transparency may not follow.
  if ((window as unknown as { __MOBIUS_SYSTEM__?: { reducedTransparency?: boolean } }).__MOBIUS_SYSTEM__?.reducedTransparency) document.documentElement.dataset.transparency = 'reduced';

  // The saved preferences first (a moment, from this computer), so the window opens with the person's shortcuts working.
  // Whether Mobius was locked when it was closed, so nothing shows before the cover does.
  let locked = false;
  await Promise.race([Promise.all([preloadPreferences(), window.mobius?.lock?.state().then((s) => { locked = s.locked; }, () => undefined)]), new Promise((resolve) => setTimeout(resolve, 1500))]);

  slideChoices();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <WindowBoundary>
      <MotionRoot>
        {isFloatWindow() ? <FloatWindow /> : isDeskOverWindow() ? <DeskOver /> : isLiveBarWindow() ? <LiveWindow /> : isRecorderBarWindow() ? <RecorderBar /> : <App />}
        {/* Recorder's bar has only its clock and its buttons, which stop a recording. */}
        {!isRecorderBarWindow() && <LockGate locked={locked} small={!mainWindow} />}
      </MotionRoot>
      </WindowBoundary>
    </StrictMode>,
  );
}
