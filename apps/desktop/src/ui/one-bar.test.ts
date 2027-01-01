import { afterEach, describe, expect, it } from 'vitest';
import { barNow, dropBar, findTools, foldFrom, onBar, onceEach, setBar, withWindowRow } from './one-bar';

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
  it('puts the window row straight after Duplicate, or last where there is none', () => {
    const row = { label: 'Open in new window', run };
    const names = (list: readonly { label: string }[]) => list.map((e) => e.label);
    expect(names(withWindowRow([{ label: 'Rename', run }, { label: 'Duplicate', run }, { label: 'Move to Trash', run }], row))).toEqual(['Rename', 'Duplicate', 'Open in new window', 'Move to Trash']);
    expect(withWindowRow([{ label: 'Page', run }], row).at(-1)).toMatchObject({ label: 'Open in new window', separated: true });
    expect(names(withWindowRow([{ label: 'Page', run }], undefined))).toEqual(['Page']);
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
