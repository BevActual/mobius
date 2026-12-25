import { describe, expect, it } from 'vitest';
import type { Menu } from './menus';
import { asksForSheet, shortcutSheet } from './shortcut-sheet';

const run = () => undefined;
const describeKeys = (keys: string) => keys.replace('mod', 'Ctrl').split('+').map((k) => (k.length === 1 ? k.toUpperCase() : k[0]!.toUpperCase() + k.slice(1))).join('+');

describe('the shortcut sheet', () => {
  const menus: Menu[] = [
    { id: 'file', label: 'File', items: [
      { kind: 'item', id: 'new', label: 'New note', keys: 'mod+n', run },
      { kind: 'item', id: 'open', label: 'Open…', keys: 'mod+o', run },
      { kind: 'separator' },
      { kind: 'item', id: 'close', label: 'Close', run },
    ] },
    { id: 'app', label: 'Notes', items: [
      { kind: 'item', id: 'pin', label: 'Pin note', keys: 'mod+shift+p', run },
      { kind: 'item', id: 'again', label: 'Open again', keys: 'mod+o', run },
    ] },
    { id: 'help', label: 'Help', items: [{ kind: 'item', id: 'about', label: 'About', run }] },
  ];

  it('lists every menu item with a key under its menu, without the "…", and leaves out menus with none', () => {
    const groups = shortcutSheet(menus, describeKeys, []);
    expect(groups.map((g) => g.title)).toEqual(['Everywhere', 'File', 'Notes']);
    expect(groups[1]!.rows).toEqual([{ label: 'New note', keys: 'Ctrl+N' }, { label: 'Open', keys: 'Ctrl+O' }]);
    expect(groups[2]!.rows).toEqual([{ label: 'Pin note', keys: 'Ctrl+Shift+P' }]);
  });

  it('starts with the keys kept in every app, and a key is listed once, where it first appears', () => {
    const groups = shortcutSheet(menus, describeKeys, [{ binding: 'mod+n', label: 'New, in the app that is open' }]);
    expect(groups[0]!.rows).toEqual([{ label: 'Show these shortcuts', keys: '?' }, { label: 'New, in the app that is open', keys: 'Ctrl+N' }]);
    expect(groups[1]!.rows.map((r) => r.keys)).toEqual(['Ctrl+O']);
  });

  it('opens on "?" alone, never while typing or with Ctrl, Alt or Cmd held', () => {
    const press = { key: '?', ctrlKey: false, metaKey: false, altKey: false };
    expect(asksForSheet(press, false)).toBe(true);
    expect(asksForSheet(press, true)).toBe(false);
    expect(asksForSheet({ ...press, ctrlKey: true }, false)).toBe(false);
    expect(asksForSheet({ ...press, key: '/' }, false)).toBe(false);
  });
});
