import { afterEach, describe, expect, it } from 'vitest';
import { barNow, dropBar, findTools, foldFrom, onBar, onceEach, setBar, withWindowRow } from './one-bar';
import { tileGoes, tileMoves, tileName, tilesInRow, tilesOf } from './work-tiles';

const run = () => undefined;
const groups = [
  { label: 'Words', entries: [{ label: 'Find and replace', run }, { label: 'Word goal…', run }, { label: 'Bold', run, disabled: true }] },
  { label: 'Page', entries: [{ label: 'Page setup…', run }, { label: 'Outline', run }] },
];
const names = (words: string) => findTools(groups, words).map((f) => f.entry.label);

describe('the one-row bar', () => {
  it('finds a tool by its own words in any order, with its group to narrow it, and none that cannot be used', () => {
    expect(names('')).toEqual([]);
    expect(names('repl find')).toEqual(['Find and replace']);
    expect(names('page')).toEqual(['Page setup…']);
    expect(names('page outl')).toEqual(['Outline']);
    expect(names('bold')).toEqual([]);
    expect(names('nothing')).toEqual([]);
  });
  it('lists a tool once when the shell has it too', () => {
    const shell = [{ label: 'Docs', entries: [{ label: 'Page setup', run }] }, { label: 'View', entries: [{ label: 'Zoom in', run }] }];
    expect(onceEach(groups, shell).map((g) => g.label)).toEqual(['Words', 'Page', 'View']);
  });
  it('folds whole tools from the end, leaving room for the button that holds them', () => {
    expect(foldFrom([40, 40, 40], 120, 40)).toBe(3);
    expect(foldFrom([40, 40, 40], 119, 40)).toBe(1);
    expect(foldFrom([40, 40, 40], 10, 40)).toBe(0);
  });
});

describe('what the bar shows now', () => {
  const app = Symbol('app'), shell = Symbol('shell');
  afterEach(() => { dropBar(app); dropBar(shell); });
  it('is the open app’s, and the shell’s own while the app draws none', () => {
    let told = 0;
    const off = onBar(() => { told += 1; });
    setBar(app, { app: 'docs', tools: groups, name: [] }, false);
    setBar(shell, { app: 'docs', tools: [], name: [] }, true);
    expect(barNow().tools).toHaveLength(2);
    dropBar(app);
    expect(barNow().tools).toHaveLength(0);
    dropBar(shell);
    expect(barNow().app).toBe('');
    expect(told).toBe(4);
    off();
  });
});

describe('open work as app icons', () => {
  const tabs = [{ id: 'a', label: 'Build brief', app: 'Docs' }, { id: 'b', label: 'northfield.com', app: 'Browser' }, { id: 'c', label: 'Supplier notes', app: 'Docs', mark: 'waiting' as const }];
  const [docs, browser] = tilesOf(tabs);
  it('is one icon for each app, in the order they were opened', () => {
    expect(docs!.tabs.map((t) => t.id)).toEqual(['a', 'c']);
    expect(browser!.tabs.map((t) => t.id)).toEqual(['b']);
  });
  it('goes to the one showing, else where the app was left', () => {
    expect(tileGoes(docs!, 'c', 'a').id).toBe('c');
    expect(tileGoes(docs!, 'b', 'c').id).toBe('c');
    expect(tileGoes(docs!, 'b', 'gone').id).toBe('a');
  });
  it('says its name, how many are open, and what waits there', () => {
    expect(tileName(docs!)).toBe('Docs, 2 open, changes from Mobius wait here');
    expect(tileName(browser!)).toBe('Browser: northfield.com');
  });
  it('puts the window row straight after Duplicate, or last where there is none', () => {
    const row = { label: 'Open in New Window', run };
    const names = (list: readonly { label: string }[]) => list.map((e) => e.label);
    expect(names(withWindowRow([{ label: 'Rename', run }, { label: 'Duplicate', run }, { label: 'Move to Trash', run }], row))).toEqual(['Rename', 'Duplicate', 'Open in New Window', 'Move to Trash']);
    expect(withWindowRow([{ label: 'Page', run }], row).at(-1)).toMatchObject({ label: 'Open in New Window', separated: true });
    expect(names(withWindowRow([{ label: 'Page', run }], undefined))).toEqual(['Page']);
  });
  it('goes to a tab of this window before one in a window of its own, and says when all of them are', () => {
    const [mixed] = tilesOf([{ id: 'a', label: 'A', app: 'Docs', away: true }, { id: 'b', label: 'B', app: 'Docs' }]);
    expect(tileGoes(mixed!, 'x', 'a').id).toBe('b');
    expect(tileName(mixed!)).toBe('Docs, 2 open');
    const [one] = tilesOf([{ id: 'a', label: 'A', app: 'Docs', away: true }]);
    expect(tileGoes(one!, 'x', undefined).id).toBe('a');
    expect(tileName(one!)).toBe('Docs: A, in its own window');
  });
  it('moves an app with all of its tabs, before the app that is to follow it or to the end', () => {
    const mixed = [{ id: 'a', label: 'A', app: 'Docs' }, { id: 'b', label: 'B', app: 'Browser' }, { id: 'c', label: 'C', app: 'Docs' }, { id: 'd', label: 'D', app: 'Mail' }];
    const after = (app: string, to: number) => {
      const tabs = [...mixed];
      for (const m of tileMoves(mixed, tilesOf(mixed), app, to)) { const at = tabs.findIndex((t) => t.id === m.id); const [t] = tabs.splice(at, 1); tabs.splice(m.to, 0, t!); }
      return `${tilesOf(tabs).map((t) => t.app).join(' ')}: ${tabs.map((t) => t.id).join('')}`;
    };
    expect(after('Docs', 1)).toBe('Browser Docs Mail: bacd');
    expect(after('Docs', 2)).toBe('Browser Mail Docs: bdac');
    expect(after('Mail', 0)).toBe('Mail Docs Browser: dabc');
    expect(after('Browser', 0)).toBe('Browser Docs Mail: bacd');
    expect(tileMoves(mixed, tilesOf(mixed), 'Docs', 0)).toEqual([]);
  });
  it('keeps to one row, with the app showing always on it', () => {
    const many = tilesOf(['Docs', 'Mail', 'Files', 'Tasks', 'Notes'].map((app) => ({ id: app, label: app, app })));
    const row = (places: number, active: string) => { const { shown, rest } = tilesInRow(many, places, active); return `${shown.map((t) => t.app).join(' ')} +${rest.map((t) => t.app).join(' ')}`; };
    expect(row(5, 'Docs')).toBe('Docs Mail Files Tasks Notes +');
    expect(row(4, 'Docs')).toBe('Docs Mail Files +Tasks Notes');
    expect(row(4, 'Notes')).toBe('Docs Mail Notes +Files Tasks');
    expect(row(1, 'Tasks')).toBe('Tasks +Docs Mail Files Notes');
  });
});
