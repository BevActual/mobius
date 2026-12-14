import { describe, expect, it } from 'vitest';
import { MAX_WORK_TABS, NO_WORK, closed, opened, showing } from './work-tabs';

const labels = (s: { tabs: { label: string }[] }) => s.tabs.map((t) => t.label);

describe('work tabs', () => {
  it('gives the app showing a tab, and moving about inside it stays in that tab', () => {
    let s = showing(NO_WORK, 'agent', 'Home');
    s = showing(s, 'docs', 'Docs');
    s = showing(s, 'docs', 'Quarterly review');
    expect(labels(s)).toEqual(['Home', 'Quarterly review']);
    expect(s.tabs.find((t) => t.id === s.active)!.app).toBe('docs');
    // Going back to an app that has a tab shows that tab; nothing is added.
    s = showing(s, 'agent', 'Home');
    expect(labels(s)).toEqual(['Home', 'Quarterly review']);
    expect(s.tabs.find((t) => t.id === s.active)!.app).toBe('agent');
    // The same again changes nothing at all.
    expect(showing(s, 'agent', 'Home')).toBe(s);
  });

  it('opens one thing as a tab of its own, beside the one showing, and comes back to it rather than making another', () => {
    let s = showing(NO_WORK, 'agent', 'Home');
    s = showing(s, 'mail', 'Inbox');
    s = opened(s, { app: 'docs', ref: '{"app":"docs","path":"Work/Plan.md"}', label: 'Plan' });
    s = opened(s, { app: 'docs', ref: '{"app":"docs","path":"Work/Budget.md"}', label: 'Budget' });
    expect(labels(s)).toEqual(['Home', 'Inbox', 'Plan', 'Budget']);
    const budget = s.active;
    s = opened(s, { app: 'docs', ref: '{"app":"docs","path":"Work/Plan.md"}', label: 'Plan' });
    expect(s.tabs).toHaveLength(4);
    expect(s.active).not.toBe(budget);
    // The window then says what it shows: the tab in front is that app's, so it keeps its place and takes the title.
    s = showing(s, 'docs', 'Plan for 2027');
    expect(labels(s)).toEqual(['Home', 'Inbox', 'Plan for 2027', 'Budget']);
  });

  it('closing the tab showing shows the next along, the one before at the end, and nothing after the last', () => {
    let s = showing(NO_WORK, 'agent', 'Home');
    s = showing(s, 'mail', 'Inbox');
    s = showing(s, 'docs', 'Plan');
    s = showing(s, 'mail', 'Inbox');
    let out = closed(s, s.active!);
    expect(out.next?.label).toBe('Plan');
    out = closed(out.state, out.state.active!);
    expect(out.next?.label).toBe('Home');
    // A tab that is not showing closes without moving anywhere.
    s = showing(out.state, 'tasks', 'Today');
    const home = s.tabs.find((t) => t.app === 'agent')!.id;
    out = closed(s, home);
    expect(out.next?.label).toBe('Today');
    expect(closed(out.state, out.state.active!).next).toBeNull();
  });

  it('keeps no more tabs than the bar could ever show', () => {
    let s = NO_WORK;
    for (let i = 0; i < MAX_WORK_TABS + 5; i++) s = opened(s, { app: 'docs', ref: `r${i}`, label: `Doc ${i}` });
    expect(s.tabs).toHaveLength(MAX_WORK_TABS);
    expect(s.tabs.some((t) => t.id === s.active)).toBe(true);
  });
});
