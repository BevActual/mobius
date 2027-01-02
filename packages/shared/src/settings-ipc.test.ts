import { DEFAULT_KEYBINDINGS } from './keys';
import { describe, expect, it } from 'vitest';
import { CONTEXT_SIZES, DEFAULT_APPEARANCE, DEFAULT_PREFERENCES, parseContextSize, parsePreferencesPatch, websiteOf, parseActivityLimit, parseAppearance, parseAppearancePatch, parseConfigureRequest, parseGrantId } from './ipc';

describe('appearance changes', () => {
  it('accepts any of the three settings alone or together, and drops anything else', () => {
    expect(parseAppearancePatch({ theme: 'dark' })).toEqual({ theme: 'dark' });
    expect(parseAppearancePatch({ theme: 'mid' })).toEqual({ theme: 'mid' });
    expect(parseAppearancePatch({ theme: 'cool' })).toEqual({ theme: 'cool' });
    expect(parseAppearancePatch({ zoom: 1.25, chatTextScale: 1.1 })).toEqual({ zoom: 1.25, chatTextScale: 1.1 });
    expect(parseAppearancePatch({ theme: 'light', evil: 1 })).toEqual({ theme: 'light' });
  });
  it('refuses unknown themes, out of range sizes and values that are not numbers', () => {
    for (const bad of [null, 'dark', [], {}, { evil: 1 }, { theme: 'purple' }, { theme: 3 }, { zoom: 0.5 }, { zoom: 2.5 }, { zoom: NaN }, { zoom: Infinity }, { zoom: '1' }, { chatTextScale: 0.2 }, { chatTextScale: 3 }, { theme: 'dark', zoom: 9 }]) {
      expect(parseAppearancePatch(bad), JSON.stringify(bad)).toBeNull();
    }
  });
  it('has sensible defaults', () => {
    expect(DEFAULT_APPEARANCE).toEqual({ theme: 'system', zoom: 1, chatTextScale: 1, chatFont: 'system', textDirection: 'auto', density: 'comfortable', toolSteps: 'show', keyHints: true, panelGaps: true, resumeLast: true, rightSidebar: 'attached', agentPlace: 'beside', rightWidth: 340, sidebarApps: ['agent', 'browser', 'mail', 'notes', 'docs', 'sheets', 'slides', 'tasks', 'calendar'], favourites: [], clippingsPage: '' });
  });
});

describe('more appearance choices', () => {
  it('accept each of the named choices and the two switches', () => {
    expect(parseAppearancePatch({ chatFont: 'serif', textDirection: 'rtl', density: 'compact', toolSteps: 'hide-finished', resumeLast: false })).toEqual({ chatFont: 'serif', textDirection: 'rtl', density: 'compact', toolSteps: 'hide-finished', resumeLast: false });
  });
  it('keep where Mobius opens: in the sidebar, or pinned beside the page', () => {
    expect(parseAppearancePatch({ agentPlace: 'beside' })).toEqual({ agentPlace: 'beside' });
    expect(parseAppearancePatch({ agentPlace: 'right' })).toBeNull();
  });
  it('refuse anything that is not one of the choices', () => {
    for (const bad of [{ chatFont: 'comic' }, { chatFont: 3 }, { textDirection: 'up' }, { density: 'tiny' }, { toolSteps: 'all' }, { sidebarAtStart: 'yes' }, { resumeLast: 1 }, { chatFont: 'mono', density: 'x' }]) {
      expect(parseAppearancePatch(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('grant ids and activity limits', () => {
  it('want whole positive numbers', () => {
    expect(parseGrantId(7)).toBe(7);
    for (const bad of [0, -1, 1.5, '7', null, undefined, NaN, Number.MAX_SAFE_INTEGER + 1]) expect(parseGrantId(bad)).toBeNull();
  });
  it('keep the number of activity entries within bounds', () => {
    expect(parseActivityLimit(undefined)).toBe(50);
    expect(parseActivityLimit(10)).toBe(10);
    expect(parseActivityLimit(1000)).toBe(200);
    expect(parseActivityLimit(0)).toBe(1);
    expect(parseActivityLimit('x')).toBe(50);
    expect(parseActivityLimit(2.7)).toBe(2);
  });
});

describe('the step limit', () => {
  const base = { baseUrl: 'https://x.example/v1', model: 'm' };
  it('is a whole number from 1 to 100', () => {
    expect(parseConfigureRequest({ ...base, maxSteps: 40 })).toEqual({ ...base, maxSteps: 40 });
    for (const bad of [0, 101, 1.5, '5', -3, NaN]) expect(parseConfigureRequest({ ...base, maxSteps: bad }), String(bad)).toBeNull();
    expect(parseConfigureRequest({ ...base, maxSteps: undefined })).toEqual(base);
  });
});

describe('context sizes for local models', () => {
  it('are a short list, and 16384 is among them', () => {
    expect(CONTEXT_SIZES).toEqual([4096, 8192, 16384, 32768, 65536]);
  });
  it('accept a listed size and nothing else; no size means the default', () => {
    expect(parseContextSize(32768)).toBe(32768);
    expect(parseContextSize(undefined)).toBeUndefined();
    expect(parseContextSize(0)).toBeUndefined();
    for (const bad of [1, 5000, 131072, -4096, 4096.5, NaN, Infinity, '8192', null, {}]) expect(parseContextSize(bad), String(bad)).toBeNull();
  });
  it('can be chosen as a preference, but only from the list', () => {
    expect(parsePreferencesPatch({ localContext: 8192 })).toEqual({ localContext: 8192 });
    expect(parsePreferencesPatch({ localRest: 0 })).toEqual({ localRest: 0 });
    expect(parsePreferencesPatch({ localRest: 7 })).toBeNull();
    const own = { ownInstructions: 'Write short.\nNo jargon.', appInstructions: { mail: 'Sign off with my first name.' } };
    expect(parsePreferencesPatch(own)).toEqual(own);
    for (const bad of [{ ownInstructions: 'x'.repeat(2001) }, { ownInstructions: 'a\u0000' }, { appInstructions: { 'No App': 'x' } }, { appInstructions: { mail: 3 } }]) expect(parsePreferencesPatch(bad)).toBeNull();
    for (const bad of [{ localContext: 5000 }, { localContext: '8192' }, { localContext: 1 }]) expect(parsePreferencesPatch(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('where the sidebars sit', () => {
  it('start attached, and each can be set to floating or back, and nothing else', () => {
    expect(DEFAULT_APPEARANCE).toMatchObject({ rightSidebar: 'attached', rightWidth: 340 });
    expect(parseAppearancePatch({ rightSidebar: 'floating' })).toEqual({ rightSidebar: 'floating' });
    // The shell's own list is gone (each app's list is a panel of its own): its saved choices are ignored.
    expect(parseAppearance({ ...DEFAULT_APPEARANCE, leftSidebar: 'floating', leftWidth: 300, sidebarAtStart: false })).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearancePatch({ leftWidth: 300 })).toBeNull();
    // The old navigation choice (sidebar or rail) is gone: the rail is always there. A saved one is ignored.
    expect(parseAppearance({ ...DEFAULT_APPEARANCE, navigation: 'rail' })).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearancePatch({ sidebarApps: ['notes', 'agent'] })).toEqual({ sidebarApps: ['notes', 'agent'] });
    expect(parseAppearancePatch({ sidebarApps: ['circuits', 'notes'] })).toEqual({ sidebarApps: ['circuits', 'notes'] });
    for (const bad of [[], ['agent', 'agent'], ['Not an app'], [1], 'agent']) expect(parseAppearancePatch({ sidebarApps: bad }), String(bad)).toBeNull();
    const plan = { kind: 'note', id: 'Work/Plan.md', title: 'Plan' };
    expect(parseAppearancePatch({ favourites: [plan] })).toEqual({ favourites: [plan] });
    const site = { kind: 'page', id: 'https://example.com/a', title: 'A site' };
    expect(parseAppearancePatch({ favourites: [plan, site] })).toEqual({ favourites: [plan, site] });
    for (const bad of [[{ ...plan, kind: 'site' }], [{ ...plan, id: '' }], [{ ...plan, extra: 1 }], Array(9).fill(plan)]) expect(parseAppearancePatch({ favourites: bad })).toBeNull();
    expect(parseAppearancePatch({ clippingsPage: 'Work/Reading.md' })).toEqual({ clippingsPage: 'Work/Reading.md' });
    expect(parseAppearancePatch({ clippingsPage: '' })).toEqual({ clippingsPage: '' });
    for (const bad of ['Work/Reading', 'a\nb.md', 7]) expect(parseAppearancePatch({ clippingsPage: bad })).toBeNull();
    for (const bad of ['hidden', 'pinned', '', 'Floating', 1, null, true]) expect(parseAppearancePatch({ rightSidebar: bad }), String(bad)).toBeNull();
  });
});

describe('how wide the agent panel is', () => {
  it('starts at the usual width and accepts only widths inside its range', () => {
    expect(DEFAULT_APPEARANCE).toMatchObject({ rightWidth: 340 });
    expect(parseAppearancePatch({ rightWidth: 500 })).toEqual({ rightWidth: 500 });
    for (const bad of [299, 641, 100, 250, Number.NaN, Infinity, '400', null]) expect(parseAppearancePatch({ rightWidth: bad }), String(bad)).toBeNull();
  });
});

describe('keyboard shortcuts in preferences', () => {
  it('start as the usual ones with quick entry off, and are replaced whole or not at all', () => {
    expect(DEFAULT_PREFERENCES.keybindings).toEqual(DEFAULT_KEYBINDINGS);
    const changed = { ...DEFAULT_KEYBINDINGS, launcher: 'mod+j', quickEntry: 'mod+alt+space' };
    expect(parsePreferencesPatch({ keybindings: changed })).toEqual({ keybindings: changed });
    expect(parsePreferencesPatch({ keybindings: { ...DEFAULT_KEYBINDINGS, launcher: 'mod+l' } }), 'two on one combination').toBeNull();
    expect(parsePreferencesPatch({ keybindings: { ...DEFAULT_KEYBINDINGS, launcher: 'k' } })).toBeNull();
    expect(parsePreferencesPatch({ keybindings: { launcher: 'mod+j' } }), 'a partial set').toBeNull();
    expect(parsePreferencesPatch({ keybindings: 'mod+k' })).toBeNull();
  });
});

describe('effort and dictation in preferences', () => {
  it('start at the model\'s own way and a usual speech model, and accept only known values', () => {
    expect(DEFAULT_PREFERENCES).toMatchObject({ reasoningEffort: '', dictationModel: 'whisper-1' });
    for (const effort of ['', 'none', 'low', 'medium', 'high']) expect(parsePreferencesPatch({ reasoningEffort: effort })).toEqual({ reasoningEffort: effort });
    for (const bad of ['extreme', 'HIGH', 'None', ' low', 3, null, true]) expect(parsePreferencesPatch({ reasoningEffort: bad }), String(bad)).toBeNull();
    expect(parsePreferencesPatch({ dictationModel: 'distil-whisper-large-v3-en' })).toEqual({ dictationModel: 'distil-whisper-large-v3-en' });
    for (const bad of ['', 'a\nb', 'x'.repeat(201), 5]) expect(parsePreferencesPatch({ dictationModel: bad }), String(bad)).toBeNull();
  });
});

describe('approval mode', () => {
  it('is propose unless the person chooses, and only manual, propose, smart or off is accepted', () => {
    expect(DEFAULT_PREFERENCES.approvalMode).toBe('propose');
    for (const mode of ['manual', 'propose', 'smart', 'off']) expect(parsePreferencesPatch({ approvalMode: mode })).toEqual({ approvalMode: mode });
    for (const bad of ['auto', 'yolo', 'never', '', 'Off', 'careful', 'standard', 'relaxed', 3, null, true]) expect(parsePreferencesPatch({ approvalMode: bad }), String(bad)).toBeNull();
  });
});

describe('preferences changes', () => {
  it('start with alerts on, sounds on and nothing kept awake', () => {
    expect(DEFAULT_PREFERENCES).toEqual({ notifyNeedsYou: true, notifyFinished: true, notifyDownloads: true, muteSounds: false, quietFrom: '', quietTo: '', stayAwake: 'plugged', liveStartWord: false, setupDone: false, weekStart: 'auto', clock: 'auto', minimizeToTray: false, leaveKeysInFullScreen: true, language: 'en', localContext: 0, localRest: 10, agentPrivateUrls: false, computerUse: false, approvalMode: 'propose', keybindings: DEFAULT_KEYBINDINGS, reasoningEffort: '', dictationModel: 'whisper-1', listenWith: 'chat', listenFallback: 'off', listenModel: 'moonshine', listenUrl: 'http://127.0.0.1:8000/v1', speakWith: 'off', speakFallback: 'off', speakUrl: 'http://127.0.0.1:8880/v1', speakModel: 'kokoro', speakVoice: '', speakSpeed: 1, speakSayAs: [], ownInstructions: '', appInstructions: {}, myVoices: [], speakTune: {}, speakCheck: true, soundUrl: 'http://127.0.0.1:8080', lockAfter: 0, loopUrl: 'http://127.0.0.1:8085', autoUpdate: true, speakReplies: 'auto', morningBrief: true, foresight: '', foresightMost: 3, foresightLooks: { mail: true, calendar: true, money: true, messages: false, pages: true }, foresightStop: 5, foresightModel: '', foresightWriter: '', appAccess: { browser: 'follow', notes: 'follow', docs: 'follow', sheets: 'follow', slides: 'follow', tasks: 'follow', calendar: 'follow', mail: 'follow', research: 'follow', reader: 'follow', code: 'follow', database: 'follow', design: 'follow', board: 'follow', photo: 'follow', studio: 'follow', video: 'follow', skills: 'follow', publish: 'follow', motion: 'follow', cad: 'follow', scene: 'follow', rooms: 'follow', circuits: 'follow', play: 'follow', notebook: 'follow', money: 'follow', health: 'follow', lab: 'follow', maps: 'follow', forms: 'follow', cards: 'follow', type: 'follow', pdf: 'follow', contacts: 'follow', media: 'follow', recorder: 'follow', messages: 'follow', canvas: 'follow' }, websiteUse: 'job', websiteRules: [], appNotices: {}, mailNoticesFrom: 'contacts', messagesNoticesFrom: 'everyone', monthLimit: 0, monthTellAt: 80, backupWhen: '', backupTo: '', quickModel: '', liveModel: '', mailModel: '', sortMail: '', sortLearns: '', findMeaning: '', findPhotos: '', imageModel: '', videoModel: '', hearingModel: '', hearingUrl: 'http://127.0.0.1:30000/v1', installedApps: null, mailSignatures: {}, mailImagesFrom: [], mailSplits: [] });
    for (const good of [{ foresight: 'on' }, { foresight: '' }, { foresightMost: 1 }, { foresightStop: 20 }, { monthLimit: 0 }, { appNotices: { mail: 'off', calendar: 'silent' } }, { messagesNoticesFrom: 'direct' }, { monthLimit: 20 }, { monthTellAt: 50 }, { foresightModel: 'anthropic|claude-haiku-5-5' }, { foresightWriter: '' }]) expect(parsePreferencesPatch(good)).toEqual(good);
    for (const bad of [{ foresight: true }, { foresightMost: 4 }, { foresightMost: 0 }, { foresightStop: 0 }, { monthLimit: -1 }, { appNotices: { mail: 'loud' } }, { appNotices: { paint: 'off' } }, { appNotices: [] }, { mailNoticesFrom: 'nobody' }, { monthLimit: 2.5 }, { monthTellAt: 100 }, { foresightStop: 2.5 }, { foresightModel: 'no gateway' }, { foresightLooks: { mail: true } }]) expect(parsePreferencesPatch(bad)).toBeNull();
    expect(parsePreferencesPatch({ liveStartWord: true })).toEqual({ liveStartWord: true });
    expect(parsePreferencesPatch({ liveStartWord: 'yes' })).toBeNull();
    for (const v of ['auto', 'monday', 'sunday', 'saturday']) expect(parsePreferencesPatch({ weekStart: v })).toEqual({ weekStart: v });
    for (const v of ['auto', '12', '24']) expect(parsePreferencesPatch({ clock: v })).toEqual({ clock: v });
    for (const bad of ['friday', 'Monday', 1, '']) expect(parsePreferencesPatch({ weekStart: bad })).toBeNull();
    for (const bad of ['13', 12, 'h23']) expect(parsePreferencesPatch({ clock: bad })).toBeNull();
    expect(parsePreferencesPatch({ language: 'en' })).toEqual({ language: 'en' });
    for (const bad of ['EN', 'klingon', '', 1]) expect(parsePreferencesPatch({ language: bad })).toBeNull();
    expect(parsePreferencesPatch({ minimizeToTray: true })).toEqual({ minimizeToTray: true });
    expect(parsePreferencesPatch({ minimizeToTray: 'yes' })).toBeNull();
    expect(parsePreferencesPatch({ mailModel: 'local|C:\\m\\a.gguf' })).toEqual({ mailModel: 'local|C:\\m\\a.gguf' });
    expect(parsePreferencesPatch({ mailModel: 'openai|gpt-mini' })).toBeNull();
    expect(parsePreferencesPatch({ quickModel: 'openai|gpt-mini' })).toEqual({ quickModel: 'openai|gpt-mini' });
    expect(parsePreferencesPatch({ imageModel: 'openai|gpt-image-1' })).toEqual({ imageModel: 'openai|gpt-image-1' });
    expect(parsePreferencesPatch({ installedApps: ['notes', 'photo'] })).toEqual({ installedApps: ['notes', 'photo'] });
    expect(parsePreferencesPatch({ installedApps: null })).toEqual({ installedApps: null });
    expect(parsePreferencesPatch({ installedApps: ['Bad App'] })).toBeNull();
    for (const bad of ['openai', '|m', 'openai|', 'a b|m', 5]) expect(parsePreferencesPatch({ quickModel: bad })).toBeNull();
  });
  it("keeps a website's own rule by its bare host, once", () => {
    for (const good of [[], [{ site: 'mybank.example', rule: 'look' }, { site: '10.0.0.5', rule: 'ask' }]]) expect(parsePreferencesPatch({ websiteRules: good })).toEqual({ websiteRules: good });
    for (const bad of ['x', [{ site: 'https://a.example', rule: 'look' }], [{ site: 'A.example', rule: 'look' }], [{ site: 'a..b', rule: 'look' }], [{ site: 'a.example', rule: 'job' }], [{ site: 'a.example', rule: 'ask' }, { site: 'a.example', rule: 'look' }]]) expect(parsePreferencesPatch({ websiteRules: bad })).toBeNull();
    expect(parsePreferencesPatch({ websiteUse: 'ask' })).toEqual({ websiteUse: 'ask' });
    for (const [typed, site] of [['https://www.MyBank.example/login?x=1', 'mybank.example'], [' claims.example ', 'claims.example'], ['localhost:3000', 'localhost'], ['bücher.example', 'xn--bcher-kva.example'], ['www.com', 'www.com']] as const) expect(websiteOf(typed)).toBe(site);
    for (const no of ['', 'ftp://a.example', 'two words', '[::1]']) expect(websiteOf(no)).toBeNull();
  });

  it('follow the mode in every app until the person chooses otherwise, and accept only the apps it knows at the three levels (Calendar may be missing from older settings)', () => {
    expect(parsePreferencesPatch({ appAccess: { browser: 'always', notes: 'follow', tasks: 'off' } })).toEqual({ appAccess: { browser: 'always', notes: 'follow', tasks: 'off' } });
    expect(parsePreferencesPatch({ appAccess: { browser: 'always', notes: 'follow', tasks: 'off', calendar: 'always' } })).toEqual({ appAccess: { browser: 'always', notes: 'follow', tasks: 'off', calendar: 'always' } });
    for (const bad of [{}, { browser: 'follow', notes: 'follow' }, { browser: 'follow', notes: 'follow', tasks: 'act' }, { browser: 'follow', notes: 'follow', tasks: 'follow', fax: 'follow' }, { browser: 'follow', notes: 'follow', tasks: 'follow', calendar: 'yes' }, 'follow']) expect(parsePreferencesPatch({ appAccess: bad })).toBeNull();
  });
  it('keep the agent out of local addresses until the person says otherwise', () => {
    expect(DEFAULT_PREFERENCES.agentPrivateUrls).toBe(false);
    expect(parsePreferencesPatch({ agentPrivateUrls: true })).toEqual({ agentPrivateUrls: true });
    expect(parsePreferencesPatch({ agentPrivateUrls: 'yes' })).toBeNull();
  });
  it('accept any of the switches alone or together and drop unknown keys', () => {
    expect(parsePreferencesPatch({ muteSounds: true })).toEqual({ muteSounds: true });
    expect(parsePreferencesPatch({ notifyNeedsYou: false, stayAwake: 'always', evil: 1 })).toEqual({ notifyNeedsYou: false, stayAwake: 'always' });
  });
  it('refuse anything that is not a plain true or false', () => {
    for (const bad of [null, 'x', [], {}, { evil: 1 }, { muteSounds: 'yes' }, { stayAwake: 1 }, { notifyFinished: null }, { notifyDownloads: true, muteSounds: 0 }, { quietFrom: '7:00' }, { quietTo: '24:00' }, { quietFrom: 2200 }]) {
      expect(parsePreferencesPatch(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('a second model in a configure request', () => {
  const base = { baseUrl: 'https://a.example/v1', model: 'm' };
  it('is accepted with an address and a model, and optionally a key', () => {
    expect(parseConfigureRequest({ ...base, fallback: { baseUrl: ' https://b.example/v1 ', model: ' n ' } })).toEqual({ ...base, fallback: { baseUrl: 'https://b.example/v1', model: 'n' } });
    expect(parseConfigureRequest({ ...base, fallback: { baseUrl: 'https://b.example/v1', model: 'n', apiKey: 'k', clearKey: true } })).toEqual({ ...base, fallback: { baseUrl: 'https://b.example/v1', model: 'n', apiKey: 'k', clearKey: true } });
  });
  it('can be left out, or empty, which means none', () => {
    expect(parseConfigureRequest({ ...base })).toEqual(base);
    expect(parseConfigureRequest({ ...base, fallback: null })).toEqual(base);
    expect(parseConfigureRequest({ ...base, fallback: undefined })).toEqual(base);
  });
  it('is refused when it is half given or oversize or the wrong type', () => {
    for (const bad of [{ baseUrl: 'https://b.example/v1' }, { model: 'n' }, { baseUrl: '', model: 'n' }, { baseUrl: 'https://b.example/v1', model: '' }, { baseUrl: 'x'.repeat(3000), model: 'n' }, { baseUrl: 'https://b.example/v1', model: 'n'.repeat(300) }, { baseUrl: 'https://b.example/v1', model: 'n', apiKey: 'k'.repeat(5000) }, { baseUrl: 'https://b.example/v1', model: 'n', clearKey: 'yes' }, 'text', 5, []]) {
      expect(parseConfigureRequest({ ...base, fallback: bad }), JSON.stringify(bad)).toBeNull();
    }
  });
  it('drops unknown fields inside it', () => {
    expect(parseConfigureRequest({ ...base, fallback: { baseUrl: 'https://b.example/v1', model: 'n', evil: 1 } })).toEqual({ ...base, fallback: { baseUrl: 'https://b.example/v1', model: 'n' } });
  });
});

describe('a reply that is the look', () => {
  it('is taken whole, over the defaults', () => {
    expect(parseAppearance({ ...DEFAULT_APPEARANCE, theme: 'dark', agentPlace: 'beside' })).toEqual({ ...DEFAULT_APPEARANCE, theme: 'dark', agentPlace: 'beside' });
  });
  it('is never a failure or a bad value, so a failed save cannot wipe the look', () => {
    expect(parseAppearance({ ok: false, error: 'This is the preview: nothing is saved.' })).toBeNull();
    expect(parseAppearance(null)).toBeNull();
    expect(parseAppearance({ theme: 'purple' })).toBeNull();
  });
});

describe('voice choices', () => {
  it('start with listening on the chat server and speaking off', () => {
    expect(DEFAULT_PREFERENCES).toMatchObject({ listenWith: 'chat', listenFallback: 'off', speakWith: 'off', speakFallback: 'off', speakModel: 'kokoro', speakVoice: '' });
  });
  it('accept the providers each job has, and real speech server addresses', () => {
    expect(parsePreferencesPatch({ listenWith: 'local', listenUrl: 'http://127.0.0.1:9000/v1', speakWith: 'elevenlabs', speakVoice: 'Rachel' })).toEqual({ listenWith: 'local', listenUrl: 'http://127.0.0.1:9000/v1', speakWith: 'elevenlabs', speakVoice: 'Rachel' });
    expect(parsePreferencesPatch({ listenWith: 'device', listenModel: 'small.en' })).toEqual({ listenWith: 'device', listenModel: 'small.en' });
    expect(parsePreferencesPatch({ listenModel: 'parakeet-v3' })).toEqual({ listenModel: 'parakeet-v3' });
    expect(parsePreferencesPatch({ listenModel: 'moonshine' })).toEqual({ listenModel: 'moonshine' });
    expect(parsePreferencesPatch({ speakTune: { pitch: -2, warmth: 0.5, expressive: 0.8, mood: 'calm' } })).toEqual({ speakTune: { pitch: -2, warmth: 0.5, expressive: 0.8, mood: 'calm' } });
    expect(parsePreferencesPatch({ speakTune: { blend: { with: 'am_onyx', amount: 0.3 } } })).toEqual({ speakTune: { blend: { with: 'am_onyx', amount: 0.3 } } });
    const mine = [{ name: 'Boss', voice: 'nano:bm_lewis', tune: { pitch: -9, mask: 0.7 }, speed: 0.9 }];
    expect(parsePreferencesPatch({ myVoices: mine })).toEqual({ myVoices: mine });
    expect(parsePreferencesPatch({ myVoices: [...mine, ...mine] })).toBeNull();
    for (const bad of [{ speakTune: { pitch: 19 } }, { speakTune: { mood: 'angry' } }, { speakTune: { blend: { with: '/etc', amount: 0.3 } } }, { speakTune: { blend: { with: 'am_onyx', amount: 2 } } }, { speakTune: { volume: 1 } }, { speakTune: [] }, { listenModel: 'large' }, { speakWith: 'chat' }, { listenWith: 'whisper' }, { listenUrl: 'ftp://x' }, { speakUrl: 'http://a b' }, { speakVoice: 'x'.repeat(101) }]) expect(parsePreferencesPatch(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('mail signatures in preferences', () => {
  it('keeps a signature per account and refuses anything else', () => {
    expect(parsePreferencesPatch({ mailSignatures: { 'acct-1': 'Ana\nNorthway Freight' } })).toEqual({ mailSignatures: { 'acct-1': 'Ana\nNorthway Freight' } });
    for (const bad of [null, [], 'x', { a: 1 }, { '': 'x' }, { a: 'x'.repeat(2001) }]) expect(parsePreferencesPatch({ mailSignatures: bad })).toBeNull();
  });
});
