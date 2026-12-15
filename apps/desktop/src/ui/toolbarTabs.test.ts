import { beforeEach, describe, expect, it } from 'vitest';
import { HOME, VIEW, allTabs, arrive, leave, loadBar, loadTab, saveBar, saveTab, shownTab, tabForLetter, tabLetters } from './toolbarTabs';

describe('the tabbed top bar', () => {
  it('gives an app with no tabs of its own Home, then View, then any contextual tab', () => {
    expect(allTabs([], []).map((t) => t.id)).toEqual(['home', 'view']);
    expect(allTabs([{ id: 'insert', label: 'Insert' }, { id: 'review', label: 'Review' }], [{ id: 'table', label: 'Table' }]).map((t) => t.id))
      .toEqual(['insert', 'review', 'view', 'table']);
  });

  it('shows the chosen tab while it is there, else the first', () => {
    const tabs = allTabs([], []);
    expect(shownTab(tabs, 'view')).toBe('view');
    expect(shownTab(tabs, null)).toBe('home');
    // A tab that went (a contextual one, or one an app no longer has) falls back to the first.
    expect(shownTab(tabs, 'table')).toBe('home');
  });

  it('chooses a contextual tab when it comes and goes back to the tab before when it goes', () => {
    const came = arrive({ chosen: 'view', back: null }, 'table');
    expect(came).toEqual({ chosen: 'table', back: 'view' });
    expect(leave(came, 'table')).toEqual({ chosen: 'view', back: null });
    // From no choice yet (the first tab), going back is to no choice: the first tab again.
    expect(leave(arrive({ chosen: null, back: null }, 'table'), 'table')).toEqual({ chosen: null, back: null });
  });

  it('keeps the person where they went if they left the contextual tab before it went', () => {
    const came = arrive({ chosen: 'home', back: null }, 'table');
    const moved = { ...came, chosen: 'view' };
    expect(leave(moved, 'table')).toEqual({ chosen: 'view', back: null });
  });

  it('does not chain going back when a second contextual tab comes over the first', () => {
    const one = arrive({ chosen: 'home', back: null }, 'table');
    const two = arrive(one, 'picture');
    expect(two).toEqual({ chosen: 'picture', back: 'home' });
  });

  it('gives each tab one letter for Alt: its own key when free, else the first free letter of its name', () => {
    const tabs = allTabs([{ id: 'home', label: 'Home', key: 'H' }, { id: 'help', label: 'Help' }], [{ id: 'table', label: 'Table', key: 'T' }]);
    const letters = tabLetters(tabs);
    expect(letters.get('home')).toBe('H');
    expect(letters.get('help')).toBe('E');
    expect(letters.get('view')).toBe('V');
    expect(letters.get('table')).toBe('T');
    expect(new Set(letters.values()).size).toBe(letters.size);
    expect(tabForLetter(tabs, 'v')).toBe('view');
    expect(tabForLetter(tabs, 'e')).toBe('help');
    expect(tabForLetter(tabs, 'q')).toBeNull();
  });

  it('names Home and View as the spec has them', () => {
    expect(HOME).toMatchObject({ id: 'home', label: 'Home', key: 'H' });
    expect(VIEW).toMatchObject({ id: 'view', label: 'View', key: 'V' });
  });
});

describe('what the bar remembers', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as { localStorage?: Pick<Storage, 'getItem' | 'setItem'> }).localStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => { store.set(k, v); },
    };
  });

  it('remembers each app’s last tab on its own', () => {
    expect(loadTab('docs')).toBeNull();
    saveTab('docs', 'view');
    saveTab('mail', 'home');
    expect(loadTab('docs')).toBe('view');
    expect(loadTab('mail')).toBe('home');
  });

  it('remembers group names and the hidden tool row, off until turned on', () => {
    expect(loadBar()).toEqual({ names: false, collapsed: false, work: true, workAt: 'left', side: true });
    saveBar({ names: true, collapsed: false, work: false, workAt: 'left', side: false });
    expect(loadBar()).toEqual({ names: true, collapsed: false, work: false, workAt: 'left', side: false });
  });

  it('keeps the tabs at the left unless the row at the top was chosen', () => {
    saveBar({ names: false, collapsed: false, work: true, workAt: 'top', side: true });
    expect(loadBar().workAt).toBe('top');
    // What an earlier build kept, before there was a choice of place.
    localStorage.setItem('mobius.toolbar.bar', JSON.stringify({ names: true, collapsed: false, work: true }));
    expect(loadBar()).toEqual({ names: true, collapsed: false, work: true, workAt: 'left', side: true });
  });
});
