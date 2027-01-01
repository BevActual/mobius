import { workWindow } from '../../common/work/work-window';
import { NOTHING, NO_WINDOW, askMainWindow, call, fire, noLive, on, refused } from './calls';
import { type AboutInfo, type ClipboardEntry, type CoreStatus, type FloatShown, type LiveBarView, type ShellBridge, type Shortcut, type SystemApp, type SystemCommand, type SystemFile, type UpdateInfo, type WindowState, parseBorrowNotice, parseLiveBarPress } from '@mobius/shared';

export function shellCalls(): ShellBridge {
  const inWorkWindow = workWindow() !== null;
  return {
    platform: navigator.userAgent.includes('Windows') ? 'win32' : navigator.userAgent.includes('Mac') ? 'darwin' : 'linux',
    window: {
      onState: (listener) => on<WindowState>('mobius:window-state', listener, () => call('window', 'getState', [], () => NO_WINDOW)),
      onShortcut: (listener) => on<Shortcut>('mobius:shortcut', listener),
      quickEntryActive: () => call('window', 'quickEntryActive', [], () => false),
      launcherKeyActive: () => call('window', 'launcherKeyActive', [], () => false),
      minimize: () => call('window', 'minimize', [], () => undefined),
      toggleMaximize: () => call('window', 'toggleMaximize', [], () => undefined),
      close: () => call('window', 'close', [], () => undefined),
      getState: () => call('window', 'getState', [], () => NO_WINDOW),
      setTitle: (title) => call('window', 'setTitle', [title], () => undefined),
    },
    computer: {
      focus: (app, window) => call('computer', 'focus', [app, window], () => undefined),
      pointing: (speaking) => call('computer', 'pointing', [speaking], () => undefined),
      watch: () => call('computer', 'watch', [], () => ({ everywhere: false })),
      watched: (place, what) => call('computer', 'watched', [place, what], () => undefined),
      stopWatching: () => call('computer', 'stopWatching', [], () => []),
      onWatching: (listener) => on<{ steps?: unknown }>('mobius:watching', (told) => { if (typeof told.steps === 'number') listener(told.steps); }),
      reflex: (said) => call('computer', 'reflex', [said], () => ({ done: false })),
    },
    // The Browser's pages are drawn in the main window: a work window never moves them.
    surface: inWorkWindow
      ? { setBounds: () => undefined, setBesideBounds: () => undefined, setPeekBounds: () => undefined }
      : { setBounds: (bounds) => fire('surface', 'setBounds', [bounds]), setBesideBounds: (bounds) => fire('surface', 'setBesideBounds', [bounds]), setPeekBounds: (bounds) => fire('surface', 'setPeekBounds', [bounds]) },
    windows: {
      open: (target, title) => call('windows', 'open', [target, title ?? null], () => ({ id: '' })),
      list: () => call('windows', 'list', [], () => []),
      back: (target) => call('windows', 'back', [target], () => undefined),
      onBack: (listener) => on<{ app: string; ref?: string; label?: string; from?: string }>('mobius:work-back', listener),
      send: (target) => call('windows', 'send', [target], () => undefined),
      shows: (target) => call('windows', 'shows', [target], () => undefined),
      onShows: (listener) => on<{ id: string; app: string; ref: string; label: string }>('mobius:work-shows', listener),
      front: (id) => call('windows', 'front', [id], () => undefined),
      close: (id) => call('windows', 'close', [id], () => undefined),
      onClosed: (listener) => on<{ id: string }>('mobius:work-closed', listener),
      onClosing: (listener) => on<unknown>('mobius:work-closing', () => listener()),
      leave: () => call('windows', 'leave', [], () => undefined),
    },
    startup: {
      get: () => call('startup', 'get', [], () => ({ available: false, enabled: false })),
      set: (on) => call('startup', 'set', [on], () => ({ ok: false as const, error: 'That could not be changed.' })),
    },
    float: {
      open: () => call('float', 'open', [], () => null).then(() => undefined),
      close: () => call('float', 'hide', [], () => null).then(() => undefined),
      isOpen: () => call('float', 'isOpen', [], () => false),
      onChange: (listener) => on<boolean>('mobius:float-open', listener, () => call('float', 'isOpen', [], () => false)),
      showMain: () => call('float', 'showMain', [], () => null).then(() => undefined),
      setOnTop: (onTop) => call('float', 'setOnTop', [onTop], () => null).then(() => undefined),
      shows: () => call<FloatShown>('float', 'shows', [], () => ({ shows: 'field', keys: true })),
      onShown: (listener) => on<FloatShown>('mobius:float-shown', listener),
      chat: () => call('float', 'chat', [], () => null).then(() => undefined),
      fit: (width, height) => call('float', 'fit', [width, height], () => null).then(() => undefined),
      insert: (text) => call<{ ok: true } | { ok: false; error: string }>('float', 'insert', [text], () => ({ ok: false, error: 'Mobius can’t put words into other programs here.' })),
      moved: () => call('float', 'moved', [], () => null).then(() => undefined),
      run: (chosen) => call('float', 'run', [chosen], () => null).then(() => undefined),
      onLaunch: (listener) => on<unknown>('mobius:launch', listener),
      find: askMainWindow,
      onFind: (answer) => on<{ query?: unknown; seq?: unknown }>('mobius:launcher-find', (asked) => {
        const seq = typeof asked?.seq === 'number' ? asked.seq : -1;
        void Promise.resolve().then(() => answer(typeof asked?.query === 'string' ? asked.query : '')).catch(() => NOTHING)
          .then((found) => fire('float', 'answer', [{ ...found, seq }]));
      }),
    },
    clipboard: {
      watch: (on) => call('clipboard', 'watch', [on], () => ({ on: false })),
      history: () => call('clipboard', 'history', [], () => []),
      copy: (text) => call('clipboard', 'copy', [text], () => ({ ok: false })),
      clear: () => call('clipboard', 'clear', [], () => ({ ok: false })),
      onCopied: (listener) => on<ClipboardEntry>('mobius:clipboard', listener),
    },
    system: {
      apps: () => call<SystemApp[]>('system', 'apps', [], () => []),
      open: (id) => call('system', 'open', [id], () => ({ ok: false })),
      commands: () => call<SystemCommand[]>('system', 'commands', [], () => []),
      run: (id) => call('system', 'run', [id], () => ({ ok: false })),
      files: (query) => call<SystemFile[]>('system', 'files', [query], () => []),
      openFile: (path) => call('system', 'openFile', [path], () => ({ ok: false })),
      reveal: (path) => call('system', 'reveal', [path], () => ({ ok: false })),
    },
    deskOver: {
      open: () => call('deskOver', 'open', [], () => null).then(() => undefined),
      onOpen: (listener) => on<boolean>('mobius:desk-over-open', listener, () => call('deskOver', 'isOpen', [], () => false)),
      send: (data) => call('deskOver', 'send', [data], () => null).then(() => undefined),
      onPress: (listener) => on<unknown>('mobius:desk-over-press', listener),
      onData: (listener) => on<unknown>('mobius:desk-over-data', listener, () => call<unknown>('deskOver', 'last', [], () => null)),
      onShown: (listener) => on<unknown>('mobius:desk-over-shown', () => listener()),
      cards: (cards) => call('deskOver', 'cards', [cards], () => null).then(() => undefined),
      press: (press, leaves) => call('deskOver', 'press', [press, leaves], () => null).then(() => undefined),
      ask: (text) => call('deskOver', 'ask', [text], () => null).then(() => undefined),
      close: () => call('deskOver', 'hide', [], () => null).then(() => undefined),
    },
    liveBar: {
      show: () => call('liveBar', 'show', [], () => null).then(() => undefined),
      hide: () => call('liveBar', 'hide', [], () => null).then(() => undefined),
      push: (view) => call('liveBar', 'push', [view], () => null).then(() => undefined),
      last: () => call<LiveBarView | null>('liveBar', 'last', [], () => null),
      onState: (listener) => on<LiveBarView | null>('mobius:live-bar', (view) => listener(view && typeof view === 'object' ? view : null)),
      act: (action, ask, pick) => call('liveBar', 'act', ask === undefined ? [action] : pick === undefined ? [action, ask] : [action, ask, pick], () => null).then(() => undefined),
      fit: (width, height, asking) => call('liveBar', 'fit', [width, height, asking], () => null).then(() => undefined),
      onAct: (listener) => on<unknown>('mobius:live-bar-act', (pressed) => { const press = parseLiveBarPress(pressed); if (press) listener(press.action, press.ask, press.pick); }),
      card: () => call('liveBar', 'card', [], () => null).then(() => undefined),
      onBorrow: (listener) => on<unknown>('mobius:borrow', (notice) => listener(parseBorrowNotice(notice))),
      answerBorrow: (answer) => call('borrow', 'answer', [answer], () => null).then(() => undefined),
    },
    profiles: {
      list: () => call('profiles', 'list', [], () => ({ current: 'default', list: [{ id: 'default', name: 'Personal' }] })),
      create: (name) => call('profiles', 'create', [name], () => ({ ok: false as const, error: 'Not here.' })),
      rename: (id, name) => call('profiles', 'rename', [id, name], () => ({ ok: false as const, error: 'Not here.' })),
      remove: (id) => call('profiles', 'remove', [id], () => ({ ok: false as const, error: 'Not here.' })),
      switch: (id) => call('profiles', 'switch', [id], () => ({ ok: false as const, error: 'Not here.' })),
    },
    pieces: {
      onShow: (listener) => on('mobius:show-piece', listener),
      onPoint: (listener) => on('mobius:show-point', listener),
    },
    menu: {
      // The menu bar and the tray are the main window's: a work window leaves them as the main window set them.
      set: (menus) => (inWorkWindow ? Promise.resolve() : call('menu', 'set', [menus], () => null).then(() => undefined)),
      onSelect: (listener) => on<string>('mobius:menu', listener),
    },
    uiEngine: {
      get: () => call<{ gpu: boolean | null }>('uiEngine', 'get', [], () => ({ gpu: null })),
    },
    defaultBrowser: {
      get: () => call('defaultBrowser', 'get', [], () => ({ available: false, isDefault: false })),
      make: () => call('defaultBrowser', 'make', [], () => null).then(() => undefined),
      takeLinks: () => (inWorkWindow ? Promise.resolve([]) : call<string[]>('defaultBrowser', 'takeLinks', [], () => [])),
      onLinks: (listener) => on<string[]>('mobius:open-links', (links) => { if (Array.isArray(links)) listener(links.filter((l) => typeof l === 'string')); }),
    },
    uiState: {
      save: (state) => (inWorkWindow ? Promise.resolve() : call('uiState', 'save', [state], () => null).then(() => undefined)),
      load: () => call<Record<string, string> | null>('uiState', 'load', [], () => null),
    },
    tray: {
      set: (shown) => (inWorkWindow ? Promise.resolve() : call('tray', 'set', [shown], () => null).then(() => undefined)),
      // Its own event: the window's "open the conversation a notice was about" is a different thing.
      onOpenConversation: (listener) => on<string>('mobius:tray-conversation', listener),
      onStopAll: (listener) => on<null>('mobius:tray-stop-all', () => listener()),
      onQuitting: (listener) => on<null>('mobius:quitting', () => listener()),
      // Quitting waits for the main window's save: a work window's says nothing, so it cannot end the wait early.
      onQuitAsk: (listener) => on<number>('mobius:quit-ask', listener),
      quit: () => call('tray', 'quit', [], () => null).then(() => undefined),
      savedForQuit: () => (inWorkWindow ? Promise.resolve() : call('tray', 'savedForQuit', [], () => null).then(() => undefined)),
    },
    core: {
      getStatus: () => call<CoreStatus>('core', 'getStatus', [], () => 'failed'),
      onStatus: (listener) => on<CoreStatus>('mobius:core-status', listener, () => call<CoreStatus>('core', 'getStatus', [], () => 'failed')),
    },
    updates: {
      get: () => call('updates', 'get', [], () => ({ state: 'off' as const, status: 'Updates are not available here.', current: '' })),
      check: () => call('updates', 'check', [], () => ({ state: 'off' as const, status: 'Updates are not available here.', current: '' })),
      restart: () => call('updates', 'restart', [], () => ({ ok: false as const, error: 'Updates are not available here.' })),
      onChange: (listener) => on<UpdateInfo>('mobius:updates', listener),
    },
    // Outside the app (the preview) there is no host to share a document through: each editor stays on its own.
    live: {
      join: (path) => call('live', 'join', [path], noLive),
      seed: (path, client, version, doc) => call('live', 'seed', [path, client, version, doc], noLive),
      push: (path, client, version, steps) => call('live', 'push', [path, client, version, steps], noLive),
      since: (path, version) => call('live', 'since', [path, version], noLive),
      compact: (path, client, version, doc) => call('live', 'compact', [path, client, version, doc], noLive),
      file: (path) => call('live', 'file', [path], () => ({ text: null })),
      fileIs: (path, text) => call('live', 'fileIs', [path, text], () => ({})),
      leave: (path, client) => call('live', 'leave', [path, client], () => ({})),
      alive: (clients) => call('live', 'alive', [clients], () => ({})),
      onSteps: (listener) => on('mobius:live-steps', listener),
      onOwner: (listener) => on('mobius:live-owner', listener),
    },
    app: {
      onOpenConversation: (listener) => on<string>('mobius:open-conversation', listener),
      about: () => call<AboutInfo>('app', 'about', [], () => ({ app: '0.0.0', engine: 'unknown', platform: 'unknown', arch: 'unknown', core: null, dataFolder: '' })),
      openDataFolder: () => call('app', 'openDataFolder', [], () => undefined),
      removeData: () => call('app', 'removeData', [], () => refused as never),
    },
  };
}
