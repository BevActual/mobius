import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { GRID_COLS, Launcher, everyApp, fallbackRows, marked, stepFrom, type LauncherItem } from './Launcher';

const base = { open: true, onClose: () => {}, tabs: [], onNewTab: () => {}, onActivateTab: () => {}, onOpenApp: () => {}, inline: true, recent: [], onOpenMobius: () => {} };

describe('launcher views', () => {
  it('ends the pinned row with All apps, and labels its sections in sentence case', () => {
    const html = renderToStaticMarkup(<Launcher {...base} pinned={['mail', 'notes']} places={{ abilities: () => {} }} />);
    expect(html).toMatch(/data-kind="pinned"[^>]*>.*Mail.*Notes.*All apps/s);
    expect(html).toContain('>Pinned<');
    expect(html).not.toContain('Right-click an app to pin');
  });

  it('starts with what waits for you and the agents at work, but Enter still opens the first pinned app', () => {
    const home = {
      waiting: [1, 2, 3, 4].map((n) => ({ id: `w${n}`, label: `Chat ${n}`, detail: 'Needs your answer', app: 'agent' as const, run: () => {} })),
      agents: [{ id: 'scout:1', name: 'Scout', state: 'working' as const, detail: 'Find a sled slot', run: () => {} }],
    };
    const html = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} home={home} />);
    expect(html).toContain('>Waiting for you<');
    expect(html).toContain('>Agents at work<');
    expect(html).toContain('Chat 3');
    expect(html).not.toContain('Chat 4');
    expect(html).toMatch(/Waiting for you.*Agents at work.*Scout.*Pinned/s);
    expect(html).toMatch(/aria-selected="true"[^>]*>(?:(?!aria-selected).)*Mail/s);
  });

  it('offers the AI commands first when something was selected, and asks what is typed about it', () => {
    const ask = () => () => {};
    const empty = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} askInline={ask} about={{ text: 'Meet at 3 by the dock' }} />);
    expect(empty).toContain('>About the selection<');
    expect(empty).toContain('“Meet at 3 by the dock”');
    expect(empty).toMatch(/aria-selected="true"[^>]*>(?:(?!aria-selected).)*Summarize/s);
    const typed = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} askInline={ask} about={{ text: 'Meet' }} answered={{ question: 'translate to french', answer: { conversation: 'c', text: '', state: 'asking', sources: [] } }} />);
    expect(typed).toContain('Continue in Mobius');
    const done = { conversation: 'c', text: 'Maya.', state: 'done' as const, sources: [] };
    const asked = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} askInline={ask} about={{ text: 'Meet' }} answered={{ question: 'who replies?', answer: done }} />);
    expect(asked).toContain('Save as a command');
    const ran = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} askInline={ask} about={{ text: 'Meet' }} answered={{ question: 'Summarize', answer: done }} />);
    expect(ran).not.toContain('Save as a command');
    const none = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} about={{ text: 'Meet' }} />);
    expect(none).not.toContain('About the selection');
  });

  it('puts what an alias of yours stands for first after Ask, and chooses it', () => {
    const store = new Map([['mobius.launcher.shortcuts', JSON.stringify([{ target: { type: 'app', ref: 'mail' }, label: 'Mail', alias: 'm', key: 'Ctrl+Alt+M' }])]]);
    const was = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} } };
    try {
      const html = renderToStaticMarkup(<Launcher {...base} pinned={['notes']} onAsk={() => {}} answered={{ question: 'm', answer: { conversation: 'c', text: '', state: 'failed', sources: [] } }} />);
      expect(html).toContain('>Your alias<');
      expect(html).toContain('aria-selected="true" aria-label="Mail, m · Ctrl+Alt+M"');
    } finally {
      (globalThis as { window?: unknown }).window = was;
    }
  });

  it('offers to create a quicklink from what is typed, showing what it read', () => {
    const html = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} onOpenUrl={() => {}} answered={{ question: 'quicklink maps maps.example/?q={query}', answer: { conversation: 'c', text: '', state: 'failed', sources: [] } }} />);
    expect(html).toContain('Create quicklink');
    expect(html).toContain('https://maps.example/?q={query}');
  });

  it('shows clipboard history for "clipboard", or offers to turn it on', () => {
    const idle = { conversation: 'c', text: '', state: 'failed' as const, sources: [] };
    const clip = (on: boolean) => ({ on, entries: [{ text: 'Invoice 42 for Axion', at: 1000 }], setOn: () => {}, copy: () => {}, clear: () => {} });
    const off = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} now={2000} clipboard={clip(false)} answered={{ question: 'clipboard', answer: idle }} />);
    expect(off).toContain('Turn on clipboard history');
    expect(off).not.toContain('Invoice 42');
    const on = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} now={2000} clipboard={clip(true)} answered={{ question: 'cb axion', answer: idle }} />);
    expect(on).toContain('>Clipboard history<');
    expect(on).toContain('Invoice 42 for Axion');
    expect(on).toContain('Turn off clipboard history');
  });

  it('finds the computer\'s own apps and commands below Mobius\'s, under On this computer', () => {
    const idle = { conversation: 'c', text: '', state: 'failed' as const, sources: [] };
    const system = { apps: [{ name: 'Spotify', id: 's' }, { name: 'Notes', id: 'n' }], commands: [{ id: 'sleep', name: 'Put the computer to sleep' }], open: () => {}, run: () => {} };
    const html = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} system={system} answered={{ question: 'spot', answer: idle }} />);
    expect(html).toContain('>On this computer<');
    expect(html).toContain('Spotify');
    const notes = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} system={system} answered={{ question: 'notes', answer: idle }} />);
    expect(notes).not.toContain('On this computer');
  });

  it('shows every app A to Z in All apps, then Add apps', () => {
    const html = renderToStaticMarkup(<Launcher {...base} startIn="apps" pinned={['mail']} places={{ abilities: () => {} }} />);
    const names = [...html.matchAll(/class="launcher-tile-name">([^<]+)</g)].map((m) => m[1]);
    expect(names.at(-1)).toBe('Add apps');
    const apps = names.slice(0, -1);
    expect(apps).toEqual([...apps].sort((a, b) => a!.localeCompare(b!)));
    expect(apps.length).toBe(everyApp().length);
    expect(html).toContain('placeholder="Find an app"');
    expect(html).toContain('>Back<');
  });

  it('moves through All apps as a grid', () => {
    const kinds: LauncherItem['kind'][] = Array.from({ length: GRID_COLS * 2 + 1 }, () => 'grid');
    expect(stepFrom(kinds, 0, 'ArrowRight')).toBe(1);
    expect(stepFrom(kinds, 1, 'ArrowDown')).toBe(GRID_COLS + 1);
    expect(stepFrom(kinds, GRID_COLS + 1, 'ArrowDown')).toBe(GRID_COLS * 2);
    expect(stepFrom(kinds, GRID_COLS - 1, 'ArrowRight')).toBe(GRID_COLS - 1);
  });

  it('marks the typed letters in a name', () => {
    expect(renderToStaticMarkup(<>{marked('Calendar', 'len')}</>)).toBe('Ca<mark class="launcher-match">len</mark>dar');
    expect(marked('Mail', 'x')).toBe('Mail');
  });
});

import { commandsOnly } from './Launcher';
describe('launcher commands only', () => {
  const commands = [{ label: 'New message', detail: 'Mail · Ctrl+N' }, { label: 'New event', detail: 'Calendar' }, { label: 'Print', detail: 'File' }];
  it('lists only commands after ">", matched on their name and where they live', () => {
    expect(commandsOnly(commands, 'new')).toBeNull();
    expect(commandsOnly(commands, '>')!.map((c) => c.label)).toEqual(['New message', 'New event', 'Print']);
    expect(commandsOnly(commands, '> new')!.map((c) => c.label)).toEqual(['New message', 'New event']);
    expect(commandsOnly(commands, '>calendar')!.map((c) => c.label)).toEqual(['New event']);
  });
});

import { noteChoice, rankByChoice } from './Launcher';
describe('launcher choice memory', () => {
  const items = [{ id: 'ask', kind: 'ask' }, { id: 'app-notes', kind: 'app' }, { id: 'app-knowledge', kind: 'app' }, { id: 'item-a', kind: 'item' }, { id: 'item-b', kind: 'item' }];
  it('puts what was picked for the same first letters first within its kind, and leaves the rest in order', () => {
    let c = noteChoice({}, 'kno', 'app-knowledge');
    c = noteChoice(c, 'know', 'item-b');
    expect(rankByChoice(items, c, 'kn').map((i) => i.id)).toEqual(['ask', 'app-notes', 'app-knowledge', 'item-a', 'item-b']);
    expect(rankByChoice(items, c, 'knowl').map((i) => i.id)).toEqual(['ask', 'app-knowledge', 'app-notes', 'item-b', 'item-a']);
    expect(rankByChoice(items, {}, 'kno').map((i) => i.id)).toEqual(items.map((i) => i.id));
  });
  it('learns nothing from an empty query and keeps 20 per prefix', () => {
    expect(noteChoice({}, '  ', 'x')).toEqual({});
    let c = {};
    for (let i = 0; i < 25; i += 1) c = noteChoice(c, 'abc', `id-${i}`);
    expect(Object.keys((c as Record<string, object>).abc!)).toHaveLength(20);
  });
});

import { landInStage } from './Launcher';

describe('opening an app from the launcher', () => {
  const stage = (inside: unknown[]) => {
    let focused = false;
    return { contains: (n: unknown) => inside.includes(n), focus: () => { focused = true; }, get focused() { return focused; } };
  };
  it('gives the keyboard to the work area when focus went back to the composer', () => {
    const s = stage([]);
    expect(landInStage(s as never, {} as Element)).toBe(true);
    expect(s.focused).toBe(true);
  });
  it('leaves it where the app put it', () => {
    const list = {} as Element;
    const s = stage([list]);
    expect(landInStage(s as never, list)).toBe(false);
    expect(s.focused).toBe(false);
  });
});

describe('an answer given in the launcher', () => {
  it('shows its links and marks as the panel does, not as written', () => {
    const answer = { conversation: 'c', state: 'done' as const, sources: ['Calendar'], text: 'It is [Crash test, 9:00 at Northfield](trust:yours "Calendar · Crash test").' };
    const html = renderToStaticMarkup(<Launcher {...base} answered={{ question: 'when is the crash test?', answer }} />);
    expect(html).toContain('Crash test, 9:00 at Northfield');
    expect(html).not.toContain('trust:yours');
    expect(html).toContain('Calendar');
  });
});

describe('the launcher opened by its key', () => {
  const props = { ...base, inline: false, fieldAlone: true, pinned: ['notes' as const], places: { home: () => {}, activity: () => {}, settings: () => {} } };
  it('is the field alone, with All apps, the Desk and Activity beside it, and nothing chosen', () => {
    const html = renderToStaticMarkup(<Launcher {...props} />);
    expect(html).toContain('data-alone');
    expect([...html.matchAll(/launcher-round" aria-label="([^"]+)"/g)].map((m) => m[1])).toEqual(['All apps', 'Desk', 'Activity']);
    expect(html).not.toContain('role="option"');
    expect(html).not.toContain('aria-activedescendant');
  });
  it('is whole from the app\'s icon, in its own window, and with something selected to ask about', () => {
    for (const whole of [{ fieldAlone: false }, { inline: true }, { about: { text: 'Meet at 3' }, askInline: () => () => {} }]) {
      expect(renderToStaticMarkup(<Launcher {...props} {...whole} />)).toContain('role="option"');
    }
  });
});

describe('launcher widgets', () => {
  it('shows the widgets in a row under the field with nothing typed, but Enter still opens the first pinned app', () => {
    const widgets = [
      { id: 'event' as const, app: 'calendar' as const, title: 'Next', value: 'Standup', detail: '10:00 · in 30 min', run: () => {} },
      { id: 'mail' as const, app: 'mail' as const, title: 'Unread', value: 'Inbox clear', quiet: true, run: () => {} },
    ];
    const html = renderToStaticMarkup(<Launcher {...base} pinned={['notes']} widgets={widgets} />);
    expect(html).toMatch(/launcher-widgets.*Next.*Standup.*10:00 · in 30 min.*Unread.*Inbox clear.*Pinned/s);
    expect(html).toContain('aria-label="Next: Standup, 10:00 · in 30 min"');
    expect(html).toContain('data-quiet="true"');
    expect(html).toMatch(/aria-selected="true"[^>]*>(?:(?!aria-selected).)*Notes/s);
    expect(stepFrom(['widget', 'widget', 'ask', 'pinned'], 0, 'ArrowRight')).toBe(1);
    expect(stepFrom(['widget', 'widget', 'ask', 'pinned'], 1, 'ArrowDown')).toBe(2);
  });
});

describe('launcher fallbacks', () => {
  const ask: LauncherItem = { id: 'ask', kind: 'ask', label: 'Ask Mobius: “zqxv”', run: () => {} };
  const links = [{ id: 'w', name: 'wiki', url: 'https://en.wikipedia.org/w/index.php?search={query}' }];

  it('puts the fallbacks that are on in their order, Ask keeping its own row, and searches with the engine chosen', () => {
    const opened: string[] = [];
    const rows = fallbackRows([ask], 'zqxv', { choices: [{ id: 'ql:w', on: true }, { id: 'web', on: true }, { id: 'ask', on: true }], engine: 'kagi' }, links, (url) => opened.push(url));
    expect(rows.map((r) => [r.id, r.kind, r.label, r.detail])).toEqual([
      ['fallback-ql:w', 'fallback', 'Search wiki for “zqxv”', 'en.wikipedia.org'],
      ['fallback-web', 'fallback', 'Search the web for “zqxv”', 'Kagi'],
      ['ask', 'fallback', 'Ask Mobius: “zqxv”', undefined],
    ]);
    rows[0]!.run(); rows[1]!.run();
    expect(opened).toEqual(['https://en.wikipedia.org/w/index.php?search=zqxv', 'https://kagi.com/search?q=zqxv']);
  });

  it('offers Start a task with the words, which hands them over', () => {
    const started: string[] = [];
    const rows = fallbackRows([ask], 'tidy my inbox', { choices: [{ id: 'task', on: true }, { id: 'ask', on: true }], engine: 'duckduckgo' }, links, undefined, (t) => started.push(t));
    expect(rows.map((r) => [r.id, r.label])).toEqual([['fallback-task', 'Start a task: “tidy my inbox”'], ['ask', 'Ask Mobius: “zqxv”']]);
    rows[0]!.run();
    expect(started).toEqual(['tidy my inbox']);
  });

  it('leaves the list as it was when every fallback is off, and leaves out web ones without a browser', () => {
    expect(fallbackRows([ask], 'zqxv', { choices: [{ id: 'ask', on: false }, { id: 'web', on: false }], engine: 'duckduckgo' }, links)).toEqual([ask]);
    expect(fallbackRows([ask], 'zqxv', { choices: [{ id: 'web', on: true }, { id: 'ask', on: true }], engine: 'duckduckgo' }, links).map((r) => r.id)).toEqual(['ask']);
  });

  it('keeps Ask alone first when something matches', () => {
    const typed = renderToStaticMarkup(<Launcher {...base} onAsk={() => {}} onOpenUrl={() => {}} answered={{ question: 'mail', answer: { conversation: '', text: '', state: 'failed', sources: [] } }} />);
    expect(typed).not.toContain('Search the web');
  });
});

describe('launcher tasks', () => {
  it('lists tasks running in the background with their progress, and done ones, under Tasks', () => {
    const tasks = [
      { id: 'c1', label: 'Tidy my inbox', detail: 'Reading Mail · step 2 of 4', state: 'working' as const, run: () => {} },
      { id: 'c2', label: 'Plan the offsite', detail: 'Finished in the background · 2 changes to keep', state: 'done' as const, run: () => {} },
    ];
    const html = renderToStaticMarkup(<Launcher {...base} pinned={['mail']} tasks={tasks} />);
    expect(html).toMatch(/>Tasks<.*Tidy my inbox.*Reading Mail · step 2 of 4.*Plan the offsite.*2 changes to keep.*Pinned/s);
    expect(html).toMatch(/aria-selected="true"[^>]*>(?:(?!aria-selected).)*Mail/s);
  });
});
