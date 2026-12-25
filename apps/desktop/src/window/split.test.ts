import { describe, expect, it } from 'vitest';
import { MAX_SHARE, MIN_SHARE, clampShare, companionFor, loadPanes, savePanes } from './split';

describe('split view', () => {
  it('keeps the divider within reach of both panes', () => {
    expect(clampShare(0.5)).toBe(0.5);
    expect(clampShare(0)).toBe(MIN_SHARE);
    expect(clampShare(1)).toBe(MAX_SHARE);
  });
  it('opens the browser beside other apps, and notes beside the browser', () => {
    expect(companionFor('browser')).toBe('notes');
    expect(companionFor('notes')).toBe('browser');
    expect(companionFor('agent')).toBe('browser');
  });
});

describe('where Mobius opens', () => {
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
  };
  it('opens the app, or the pair, that was showing', () => {
    savePanes(['notes', 'browser']);
    expect(loadPanes()).toEqual(['notes', 'browser']);
    savePanes(['tasks', null]);
    expect(loadPanes()).toEqual(['tasks', null]);
    // Any app, not only the ones that pair by themselves.
    savePanes(['code', null]);
    expect(loadPanes()).toEqual(['code', null]);
    savePanes(['money', 'contacts']);
    expect(loadPanes()).toEqual(['money', 'contacts']);
  });
  it('starts in the browser when what was kept makes no sense', () => {
    for (const bad of ['["notes","notes"]', '["notes","nothing"]', '["nothing",null]', '[7,null]', '"browser"', '{', '["agent"]']) {
      store.set('mobius.split.panes', bad);
      expect(loadPanes(), bad).toEqual(['browser', null]);
    }
  });
});

import { followPane } from './split';
describe('split view follows along', () => {
  it('the pane beside the conversation shows what Mobius worked on', () => {
    expect(followPane(['agent', 'browser'], { app: 'tasks' })).toEqual({ pane: 1, app: 'tasks' });
    expect(followPane(['docs', 'agent'], { app: 'sheets' })).toEqual({ pane: 0, app: 'sheets' });
  });
  it('not without the conversation in a pane, not without a split, not for apps that do not pair', () => {
    expect(followPane(['notes', 'browser'], { app: 'tasks' })).toBeNull();
    expect(followPane(['agent', null], { app: 'tasks' })).toBeNull();
    expect(followPane(['agent', 'browser'], { app: 'design' })).toBeNull();
  });
});

import { leavesSplit, loadByMobius, saveByMobius } from './split';
describe('leaving a split Mobius opened', () => {
  it('goes to the app alone, whichever pane has the focus', () => {
    expect(leavesSplit(['agent', 'calendar'], true, 'mail')).toBe(true);
    expect(leavesSplit(['calendar', 'agent'], true, 'mail')).toBe(true);
    expect(leavesSplit(['agent', 'calendar'], true, 'calendar')).toBe(false);
    expect(leavesSplit(['agent', 'calendar'], true, 'agent')).toBe(false);
    expect(leavesSplit(['agent', 'calendar'], false, 'mail')).toBe(false);
    expect(leavesSplit(['agent', null], true, 'mail')).toBe(false);
  });
  it('goes to an app already beside the conversation alone when the person picks it in the sidebar', () => {
    // Round 14: Plan my day put Mail beside the chat; Mail from the sidebar only focused that pane, without Triage.
    expect(leavesSplit(['agent', 'mail'], true, 'mail', true)).toBe(true);
    expect(leavesSplit(['agent', 'mail'], true, 'agent', true)).toBe(false);
    expect(leavesSplit(['agent', 'mail'], false, 'mail', true)).toBe(false);
  });
  it('remembers who opened the split across a restart', () => {
    window.localStorage.removeItem('mobius.split.byMobius');
    expect(loadByMobius(['agent', 'calendar'])).toBe(true);
    expect(loadByMobius(['notes', 'browser'])).toBe(false);
    saveByMobius(false);
    expect(loadByMobius(['agent', 'calendar'])).toBe(false);
    saveByMobius(true);
    expect(loadByMobius(['agent', null])).toBe(false);
  });
});
