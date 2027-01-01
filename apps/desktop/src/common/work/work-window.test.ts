import { afterEach, describe, expect, it } from 'vitest';
import { workWindow } from './work-window';

const g = globalThis as { __MOBIUS_WORK_WINDOW__?: unknown };
afterEach(() => { delete g.__MOBIUS_WORK_WINDOW__; });

describe('workWindow', () => {
  it('is null in the main window', () => {
    expect(workWindow()).toBeNull();
  });
  it('reads which window this is and the tab it opened with', () => {
    g.__MOBIUS_WORK_WINDOW__ = { id: 'work-2', open: { app: 'docs', ref: '{"app":"docs","path":"docs/A.md"}', label: 'A' } };
    expect(workWindow()).toEqual({ id: 'work-2', open: { app: 'docs', ref: '{"app":"docs","path":"docs/A.md"}', label: 'A' } });
  });
  it('says when it holds one document alone', () => {
    g.__MOBIUS_WORK_WINDOW__ = { id: 'work-2', open: { app: 'docs', ref: 'r', label: 'A', alone: true } };
    expect(workWindow()?.open?.alone).toBe(true);
    g.__MOBIUS_WORK_WINDOW__ = { id: 'work-2', open: { app: 'docs', alone: 'yes' } };
    expect(workWindow()?.open).toEqual({ app: 'docs' });
  });
  it('keeps the window when what it opened is not a tab', () => {
    g.__MOBIUS_WORK_WINDOW__ = { id: 'work-3', open: 'docs' };
    expect(workWindow()).toEqual({ id: 'work-3', open: null });
    g.__MOBIUS_WORK_WINDOW__ = { open: { app: 'docs' } };
    expect(workWindow()).toBeNull();
  });
});
