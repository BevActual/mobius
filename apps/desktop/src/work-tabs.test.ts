import { describe, expect, it } from 'vitest';
import { MAX_WORK_TABS, NO_WORK, closed, closedBut, kept, moved, opened, restored, showing, stepped } from './work-tabs';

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

  const four = () => ['Home', 'Plan', 'Budget', 'Garden'].reduce((s, label, i) => opened(s, { app: i ? 'docs' : 'agent', ref: i ? label : '', label }), NO_WORK);

  it('moves a tab along the row, and leaves the one showing as it was', () => {
    const s = four();
    const plan = s.tabs[1]!.id;
    expect(labels(moved(s, plan, 3))).toEqual(['Home', 'Budget', 'Garden', 'Plan']);
    expect(labels(moved(s, plan, 0))).toEqual(['Plan', 'Home', 'Budget', 'Garden']);
    expect(labels(moved(s, plan, 99))).toEqual(['Home', 'Budget', 'Garden', 'Plan']);
    expect(moved(s, plan, 1)).toBe(s);
    expect(moved(s, 'nothing', 0)).toBe(s);
    expect(moved(s, plan, 3).active).toBe(s.active);
  });

  it('closes the other tabs, or those to the right, and shows the tab kept when the one showing went', () => {
    const s = four(); // Garden is showing
    const plan = s.tabs[1]!.id;
    const after = closedBut(s, plan, true);
    expect(labels(after)).toEqual(['Home', 'Plan']);
    expect(after.active).toBe(plan);
    const others = closedBut({ ...s, active: plan }, s.tabs[0]!.id);
    expect(labels(others)).toEqual(['Home']);
    expect(others.active).toBe(s.tabs[0]!.id);
    // Nothing to the right of the last: nothing changes.
    expect(closedBut(s, s.tabs[3]!.id, true)).toBe(s);
    expect(closedBut({ ...s, active: s.tabs[0]!.id }, plan, true).active).toBe(s.tabs[0]!.id);
  });

  it('steps along the tabs and round the ends', () => {
    const s = four();
    expect(stepped(s, 1)!.label).toBe('Home');
    expect(stepped(s, -1)!.label).toBe('Budget');
    expect(stepped(showing(NO_WORK, 'agent', 'Home'), 1)).toBeNull();
  });

  it('keeps the tabs for the next opening, without apps that have gone or anything unreadable', () => {
    const s = four();
    const back = restored(kept(s), () => true);
    expect(labels(back)).toEqual(labels(s));
    expect(back.tabs.find((t) => t.id === back.active)!.label).toBe('Garden');
    // A tab made after coming back gets an id of its own.
    expect(new Set(opened(back, { app: 'notes', ref: 'x', label: 'X' }).tabs.map((t) => t.id)).size).toBe(5);
    expect(labels(restored(kept(s), (id) => id !== 'agent'))).toEqual(['Plan', 'Budget', 'Garden']);
    expect(restored('not json', () => true)).toEqual(NO_WORK);
    expect(restored('{"tabs":[{"app":1},null,{"app":"docs","label":"A","ref":"a"},{"app":"docs","label":"A again","ref":"a"}]}', () => true).tabs).toHaveLength(1);
    expect(restored(null, () => true)).toBe(NO_WORK);
  });

  it('has a tab go back to the thing it showed, and a thing that has a tab show in it', () => {
    const plan = JSON.stringify({ app: 'docs', path: 'Work/Plan.md', title: 'Plan' });
    const budget = JSON.stringify({ app: 'docs', path: 'Work/Budget.md', title: 'Budget' });
    // Docs opened, then a document from its list: the one tab is that document.
    let s = showing(showing(NO_WORK, 'docs', 'Docs', ''), 'docs', 'Plan', plan);
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0]!.ref).toBe(plan);
    // Another found in the launcher has a tab of its own; Docs then showing it changes nothing.
    s = opened(s, { app: 'docs', ref: budget, label: 'Budget' });
    expect(showing(s, 'docs', 'Budget', budget)).toBe(s);
    expect(labels(s)).toEqual(['Plan', 'Budget']);
    // Chosen from the app's own list while the other tab shows: its tab comes forward, under a new title too.
    s = showing(s, 'docs', 'The plan', JSON.stringify({ app: 'docs', path: 'Work/Plan.md', title: 'The plan' }));
    expect(labels(s)).toEqual(['The plan', 'Budget']);
    expect(s.active).toBe(s.tabs[0]!.id);
    // An app that cannot say leaves the tab's thing alone; one that shows nothing of its own clears it.
    expect(showing(s, 'docs', 'The plan').tabs[0]!.ref).toContain('Plan.md');
    expect(showing(s, 'docs', 'Docs', '').tabs[0]!.ref).toBe('');
  });
});
