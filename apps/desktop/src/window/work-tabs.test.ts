import { describe, expect, it } from 'vitest';
import { type WorkState, seenOf, knownOf, fileInSpace, MAX_WORK_TABS, withoutLookedAt, sentAway, backHome, awayShows, awayTab, NO_WORK, byProject, grouped, inSpace, joined, keepable, keptAs, keptClosed, spaceTab, projectOf, closed, closedBut, followed, kept, marksOf, moved, opened, pageOf, pageRef, pinned, restored, withPages, withoutUnused, pagesKept, settled, showing, stepped } from './work-tabs';

const labels = (s: { tabs: { label: string }[] }) => s.tabs.map((t) => t.label);

describe('work tabs', () => {
  it('stepping back to an app’s list again and again leaves one tab for it, in the space it was opened in', () => {
    const photo = (path: string) => JSON.stringify({ app: 'photo', path });
    let s = opened(NO_WORK, { app: 'photo', ref: photo('Trip/a.png'), label: 'a' });
    s = showing(s, 'photo', 'Trip', '', undefined, { app: 'photo', ref: photo('Trip/a.png') }, 'p1');
    expect(s.tabs.map((t) => [t.label, t.ref, t.group])).toEqual([['Trip', '', 'p1']]);
    s = opened(s, { app: 'photo', ref: photo('Trip/b.png'), label: 'b' });
    s = showing(s, 'photo', 'Trip', '', undefined, { app: 'photo', ref: photo('Trip/b.png') }, 'p1');
    expect(s.tabs.map((t) => [t.label, t.group])).toEqual([['Trip', 'p1']]);
    // Another space keeps its own.
    s = opened(s, { app: 'photo', ref: photo('Trip/c.png'), label: 'c' });
    s = showing(s, 'photo', 'Trip', '', undefined, { app: 'photo', ref: photo('Trip/c.png') }, 'p2');
    expect(s.tabs.map((t) => t.group).sort()).toEqual(['p1', 'p2']);
  });

  it('goes with its document when that is renamed or moved, and is still its tab', () => {
    const plan = '{"app":"docs","path":"Work/Plan.md"}', costs = '{"app":"sheets","workbook":"Costs","sheet":"Rent"}';
    let s = opened(opened(NO_WORK, { app: 'docs', ref: plan, label: 'Plan' }), { app: 'sheets', ref: costs, label: 'Costs' });
    s = followed(followed(s, 'docs/Work', 'docs/Office'), 'sheets/Costs', 'sheets/Budget');
    expect(s.tabs.map((t) => JSON.parse(t.ref))).toEqual([{ app: 'docs', path: 'Office/Plan.md' }, { app: 'sheets', workbook: 'Budget', sheet: 'Rent' }]);
    expect(opened(s, { app: 'sheets', ref: '{"app":"sheets","workbook":"Budget","sheet":"Food"}', label: 'Budget' }).tabs).toHaveLength(2);
    expect(followed(s, 'notes/Work', 'notes/Office')).toBe(s);
  });

  it('is called what its file is called now, before anyone goes back to it', () => {
    const tab = (app: string, ref: object, label: string) => opened(NO_WORK, { app, ref: JSON.stringify({ app, ...ref }), label });
    expect(labels(followed(tab('photo', { path: 'Lisbon/coast.png' }, 'coast.png'), 'photos/Lisbon/coast.png', 'photos/Lisbon/shore.png'))).toEqual(['shore.png']);
    expect(labels(followed(tab('photo', { path: 'Lisbon/coast.png' }, 'coast.png'), 'photos/Lisbon', 'photos/Porto'))).toEqual(['coast.png']);
    expect(labels(followed(tab('canvas', { path: 'Fox.ora' }, 'Fox'), 'canvas/Fox.ora', 'canvas/Hare.ora'))).toEqual(['Hare']);
    expect(labels(followed(tab('sheets', { workbook: 'Costs', sheet: 'Rent' }, 'Costs'), 'sheets/Costs', 'sheets/Budget'))).toEqual(['Budget']);
    // A page has a title of its own, in its words.
    expect(labels(followed(tab('docs', { path: 'Work/Plan.md', title: 'Plan' }, 'Plan'), 'docs/Work/Plan.md', 'docs/Work/Later.md'))).toEqual(['Plan']);
  });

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

  it('keeps pinned tabs at the start, through moves, closing the others and the next opening', () => {
    let s = four(); // Home, Plan, Budget, Garden
    s = pinned(s, s.tabs[2]!.id, true);
    expect(labels(s)).toEqual(['Budget', 'Home', 'Plan', 'Garden']);
    // A plain tab cannot be put before a pinned one, nor a pinned one after a plain one.
    expect(labels(moved(s, s.tabs[3]!.id, 0))).toEqual(['Budget', 'Garden', 'Home', 'Plan']);
    expect(moved(s, s.tabs[0]!.id, 3)).toBe(s);
    expect(labels(closedBut(s, s.tabs[3]!.id))).toEqual(['Budget', 'Garden']);
    expect(labels(restored(kept(s), () => true))).toEqual(labels(s));
    expect(restored(kept(s), () => true).tabs[0]!.pinned).toBe(true);
    // A new tab is made after the pinned ones even when one of them is showing.
    const next = opened({ ...s, active: s.tabs[0]!.id }, { app: 'notes', ref: 'n', label: 'Note' });
    expect(labels(next)).toEqual(['Budget', 'Note', 'Home', 'Plan', 'Garden']);
    expect(labels(pinned(s, s.tabs[0]!.id, false))).toEqual(['Budget', 'Home', 'Plan', 'Garden']);
    expect(pinned(s, s.tabs[0]!.id, false).tabs[0]!.pinned).toBeUndefined();
  });

  it('gives an app that says what it shows a tab for it, not another thing’s tab', () => {
    const chat = JSON.stringify({ app: 'agent', conversation: 'c1' });
    let s = opened(NO_WORK, { app: 'agent', ref: chat, label: 'Trip' });
    s = showing(s, 'docs', 'Docs');
    // Home's start page is not that chat: it gets a tab of its own.
    s = showing(s, 'agent', 'Home', '');
    expect(labels(s)).toEqual(['Trip', 'Docs', 'Home']);
    // An app that cannot say goes to the tab it has.
    expect(labels(showing(showing(s, 'docs', 'Docs'), 'agent', 'Home'))).toEqual(['Trip', 'Docs', 'Home']);
  });

  it('marks the document Mobius changed, not every tab of its app', () => {
    const doc = (name: string) => JSON.stringify({ app: 'docs', path: `Work/${name}.md`, title: name });
    let s = opened(NO_WORK, { app: 'docs', ref: doc('Plan'), label: 'Plan' });
    s = opened(s, { app: 'docs', ref: doc('Budget'), label: 'Budget' });
    s = opened(s, { app: 'sheets', ref: JSON.stringify({ app: 'sheets', workbook: 'Ledger', sheet: 'Sheet 1' }), label: 'Ledger' });
    s = showing(s, 'mail', 'Inbox');
    const [plan, budget, ledger, mail] = s.tabs.map((t) => t.id) as [string, string, string, string];
    // At work in Docs, with nothing changed yet: both Docs tabs could be the one.
    let m = marksOf(s, { busyIn: 'docs', files: [], waiting: () => false });
    expect([...m.keys()]).toEqual([plan, budget]);
    expect(m.get(plan)).toEqual({ mark: 'working', own: false });
    // It changed the plan and a sheet: those two, and not the other document.
    m = marksOf(s, { busyIn: 'docs', files: ['docs/Work/Plan.md', 'sheets/Ledger/Sheet 1.csv'], waiting: () => false });
    expect(m.get(plan)).toEqual({ mark: 'working', own: true });
    expect(m.get(ledger)).toEqual({ mark: 'waiting', own: true });
    expect(m.has(budget)).toBe(false);
    // Done: the changes wait. An app with something waiting and no document known marks its tab unless it is showing.
    m = marksOf(s, { busyIn: null, files: ['docs/Work/Plan.md'], waiting: (app) => app === 'docs' || app === 'mail' });
    expect(m.get(plan)).toEqual({ mark: 'waiting', own: true });
    expect(m.has(budget)).toBe(false);
    expect(m.has(mail)).toBe(false); // showing
    expect(marksOf({ ...s, active: plan }, { busyIn: null, files: [], waiting: (app) => app === 'mail' }).get(mail)).toEqual({ mark: 'waiting', own: false });
  });

  it('leaves a page its tab when another page shows: the new page gets one beside it', () => {
    const a = { id: 't1', label: 'News', url: 'https://news.example/' };
    const b = { id: 't2', label: 'Maps', url: 'https://maps.example/' };
    let s = withPages(showing(NO_WORK, 'browser', 'News', pageRef(a)), [a]);
    expect(labels(s)).toEqual(['News']);
    // The Browser says it shows the new page before its list of pages is told.
    s = showing(s, 'browser', 'Maps', pageRef(b));
    expect(labels(s)).toEqual(['News', 'Maps']);
    expect(s.tabs.find((t) => t.id === s.active)!.label).toBe('Maps');
    s = withPages(s, [b, a]);
    expect(labels(s)).toEqual(['News', 'Maps']);
    // A document opened from there goes beside the page that was showing.
    expect(labels(showing(s, 'docs', 'Plan', JSON.stringify({ app: 'docs', path: 'Plan.md' })))).toEqual(['News', 'Maps', 'Plan']);
    // Nothing showing in the Browser for a moment takes no page's tab.
    expect(showing(s, 'browser', 'Browser', '')).toBe(s);
  });

  it('a New tab kept first comes back first after a restart, not last', () => {
    const blank = { id: 't1', label: 'New tab', url: '' };
    const news = { id: 't2', label: 'News', url: 'https://news.example/' };
    let s = withPages(showing(NO_WORK, 'browser', 'New tab', pageRef(blank)), [blank]);
    s = withPages(showing(s, 'browser', 'News', pageRef(news)), [blank, news]);
    expect(labels(s)).toEqual(['New tab', 'News']);
    // Mobius starts again: the Browser numbers its pages afresh.
    const back = restored(kept(s), () => true);
    const again = withPages(back, [{ id: 't1', label: 'News', url: 'https://news.example/' }, { id: 't2', label: 'New tab', url: '' }], pagesKept(back));
    expect(labels(again)).toEqual(['New tab', 'News']);
  });

  it('gives each page open in the Browser a tab, and takes the tab away with its page', () => {
    let s = showing(showing(NO_WORK, 'browser', 'Browser', ''), 'docs', 'Docs');
    const a = { id: 't1', label: 'News', url: 'https://news.example/' };
    const b = { id: 't2', label: 'Maps', url: 'https://maps.example/' };
    // The Browser's own tab gives its place to the pages.
    s = withPages(s, [a, b]);
    expect(labels(s)).toEqual(['News', 'Maps', 'Docs']);
    expect(s.tabs.find((t) => t.id === s.active)!.label).toBe('Docs');
    expect(withPages(s, [a, b])).toBe(s);
    // The Browser showing a page shows its tab; the page going on to another address keeps the tab.
    s = showing(s, 'browser', 'Maps', pageRef(b));
    expect(s.tabs.find((t) => t.id === s.active)!.label).toBe('Maps');
    s = withPages(s, [a, { ...b, label: 'Lisbon', url: 'https://maps.example/lisbon' }]);
    expect(labels(s)).toEqual(['News', 'Lisbon', 'Docs']);
    expect(showing(s, 'browser', 'Lisbon', pageRef({ id: 't2', url: 'https://maps.example/lisbon' })).tabs).toHaveLength(3);
    // A page opened later goes after the Browser's last tab; a page closed takes its tab, and nothing shows until told.
    s = withPages(s, [a, { ...b, label: 'Lisbon', url: 'https://maps.example/lisbon' }, { id: 't3', label: 'Wiki', url: 'https://wiki.example/' }]);
    expect(labels(s)).toEqual(['News', 'Lisbon', 'Wiki', 'Docs']);
    s = withPages(s, [a]);
    expect(labels(s)).toEqual(['News', 'Docs']);
    expect(s.active).toBeNull();
    expect(labels(withPages(s, []))).toEqual(['Docs']);
  });

  it('lists tabs under their project: what the project holds on its own, a document by choice', () => {
    const projects = [
      { id: 'p1', name: 'Offsite', threads: ['c7'], list: 'Offsite', links: [{ url: 'https://hotel.example/lisbon/' }] },
      { id: 'p2', name: 'Launch', threads: [] },
    ];
    let s = showing(NO_WORK, 'agent', 'Where to stay', JSON.stringify({ app: 'agent', conversation: 'c7' }));
    s = showing(s, 'docs', 'Offsite plan', JSON.stringify({ app: 'docs', path: 'Offsite plan.md' }));
    s = showing(s, 'tasks', 'Offsite', JSON.stringify({ app: 'tasks', list: 'Offsite' }));
    s = showing(s, 'docs', 'Press note', JSON.stringify({ app: 'docs', path: 'Press note.md' }));
    const page = { app: 'browser', ref: pageRef({ id: 't1', url: 'https://hotel.example/lisbon' }) };
    expect(projectOf(page, projects)).toBe('p1');
    const plan = s.tabs.find((t) => t.label === 'Offsite plan')!;
    expect(projectOf(plan, projects)).toBeNull();
    const names = (st: typeof s) => byProject(st.tabs, projects).map((g) => [g.project?.name ?? '', g.tabs.map((t) => t.label)]);
    expect(names(s)).toEqual([['', ['Offsite plan', 'Press note']], ['Offsite', ['Where to stay', 'Offsite']]]);
    // Put under a project by hand, a document is listed there; the choice is kept with the tab.
    s = grouped(s, plan.id, 'p1');
    s = grouped(s, s.tabs.find((t) => t.label === 'Press note')!.id, 'p2');
    expect(names(s)).toEqual([['', []], ['Offsite', ['Where to stay', 'Offsite plan', 'Offsite']], ['Launch', ['Press note']]]);
    expect(restored(kept(s), () => true).tabs.find((t) => t.label === 'Offsite plan')!.group).toBe('p1');
    // Taken out of its project by hand, the conversation stays out; left to be worked out, it is back.
    const chat = s.tabs.find((t) => t.label === 'Where to stay')!.id;
    s = grouped(s, chat, '');
    expect(projectOf(s.tabs.find((t) => t.id === chat)!, projects)).toBeNull();
    s = grouped(s, chat, null);
    expect(projectOf(s.tabs.find((t) => t.id === chat)!, projects)).toBe('p1');
    expect(grouped(s, chat, null)).toBe(s);
    // A project that has gone leaves its tabs under none.
    expect(projectOf({ ...plan, group: 'gone' }, projects)).toBeNull();
  });

  it('shows one space at a time: its tabs, the pins that are nobody\'s, and the tab on screen', () => {
    const projects = [{ id: 'p1', name: 'Offsite', threads: ['c7'] }, { id: 'p2', name: 'Launch', threads: [] }];
    let s = showing(NO_WORK, 'agent', 'Where to stay', JSON.stringify({ app: 'agent', conversation: 'c7' }));
    s = showing(s, 'docs', 'Offsite plan', JSON.stringify({ app: 'docs', path: 'Offsite plan.md' }));
    s = showing(s, 'mail', 'Mail');
    s = showing(s, 'docs', 'Press note', JSON.stringify({ app: 'docs', path: 'Press note.md' }));
    const id = (label: string) => s.tabs.find((t) => t.label === label)!.id;
    s = pinned(s, id('Mail'), true);
    s = grouped(s, id('Press note'), 'p2');
    const names = (space: string, active: string | null = null) => inSpace(s.tabs, projects, space, active).map((t) => t.label);
    expect(names('')).toHaveLength(4);
    expect(names('gone')).toHaveLength(4);
    expect(names('p1')).toEqual(['Mail', 'Where to stay']);
    expect(names('p2')).toEqual(['Mail', 'Press note']);
    // The tab on screen is listed even when it is from outside the space.
    expect(names('p2', id('Offsite plan'))).toEqual(['Mail', 'Offsite plan', 'Press note']);
    // Ctrl+Tab steps among what the list shows.
    const there = { ...s, active: id('Press note') };
    expect(stepped(there, 1, inSpace(there.tabs, projects, 'p2', there.active))!.label).toBe('Mail');
    // Coming to a space: the tab it showed last, else its first that is not pinned; none when it has no tab.
    expect(spaceTab(s.tabs, projects, 'p1', undefined)!.label).toBe('Where to stay');
    expect(spaceTab(s.tabs, projects, 'p2', id('Press note'))!.label).toBe('Press note');
    expect(spaceTab(s.tabs, [...projects, { id: 'p3', name: 'Empty' }], 'p3', undefined)).toBeNull();
  });

  it('after a restart a page keeps its own tab, pin and name though the Browser numbers its pages afresh', () => {
    const w3c = { id: 'tab-2', url: 'https://w3.org/', label: 'W3C' };
    const wiki = { id: 'tab-3', url: 'https://wiki.example/', label: 'Wiki' };
    let s = withPages(NO_WORK, [{ id: 'tab-1', url: 'https://news.example/', label: 'News' }, w3c, wiki]);
    s = pinned(s, s.tabs.find((t) => t.label === 'W3C')!.id, true);
    s = withPages(s, [w3c, wiki]); // News closed
    // Started again: the pages come back as tab-1 and tab-2, first with only their addresses for names.
    let back = restored(kept(s), () => true);
    back = withPages(back, [{ id: 'tab-1', url: 'https://w3.org/', label: 'https://w3.org/', titled: false }, { id: 'tab-2', url: 'https://wiki.example/', label: 'https://wiki.example/', titled: false }]);
    expect(back.tabs.map((t) => [t.label, Boolean(t.pinned), pageOf(t)])).toEqual([['W3C', true, 'tab-1'], ['Wiki', false, 'tab-2']]);
  });

  it('puts a tab opened while a space shows under that space, and leaves the rest where they were', () => {
    const projects = [{ id: 'p1', name: 'Offsite', threads: ['c7'] }, { id: 'p2', name: 'Launch', threads: [] }];
    const before = showing(NO_WORK, 'docs', 'Offsite plan', JSON.stringify({ app: 'docs', path: 'Offsite plan.md' }));
    const known = new Set(before.tabs.map((t) => t.id));
    let s = showing(before, 'notes', 'Venue ideas', JSON.stringify({ app: 'notes', path: 'Venue ideas.md' }));
    s = joined(s, known, 'p2', projects);
    // A tab that arrives behind the one on screen (a Browser page coming back at start) does not join.
    s = withPages(s, [{ id: 't9', url: 'https://example.com/', label: 'Example' }]);
    s = showing(s, 'agent', 'Where to stay', JSON.stringify({ app: 'agent', conversation: 'c7' }));
    const after = joined(s, new Set([...known, ...s.tabs.filter((t) => t.label === 'Venue ideas').map((t) => t.id)]), 'p2', projects);
    expect(after.tabs.find((t) => t.label === 'Example')!.group).toBeUndefined();
    const group = (label: string) => after.tabs.find((t) => t.label === label)!.group;
    expect(group('Venue ideas')).toBe('p2');
    // What was open before stays out; what another project holds stays that project's.
    expect(group('Offsite plan')).toBeUndefined();
    expect(group('Where to stay')).toBeUndefined();
    expect(projectOf(after.tabs.find((t) => t.label === 'Where to stay')!, projects)).toBe('p1');
    // Nothing new, no space, or a space that is gone: the same state back.
    expect(joined(after, new Set(after.tabs.map((t) => t.id)), 'p2', projects)).toBe(after);
    expect(joined(s, known, '', projects)).toBe(s);
    expect(joined(s, known, 'gone', projects)).toBe(s);
  });

  it('puts a page opened while a space shows under that space, also one that came behind, and a new one that had no address', () => {
    const projects = [{ id: 'p1', name: 'Offsite', threads: [] }];
    const page = (id: string, url: string) => ({ id, url, label: url || 'New tab' });
    const on = (s: WorkState, p: { id: string; url: string; label: string }) => showing(s, 'browser', p.label, pageRef(p));
    let seen: ReturnType<typeof seenOf> | null = null;
    const look = (s: WorkState, back = true, space = 'p1') => {
      const were = seen, now = seen = seenOf(s, were, () => back);
      return were && space ? joined(s, knownOf(s, were, now), space, projects) : s;
    };
    const groupOf = (s: WorkState, id: string) => s.tabs.find((t) => pageOf(t) === id)!.group;
    const old = page('old', 'https://old.example/'), blank = page('blank', '');
    let s = look(on(withPages(NO_WORK, [old, blank]), old), false, '');
    // Shown again in a space, the Desk's page stays the Desk's.
    s = look(on(s, blank)); s = look(on(s, old));
    expect(groupOf(s, 'old')).toBeUndefined();
    // A page that comes behind the one on screen joins once it is shown.
    const made = page('made', 'https://made.example/');
    s = look(withPages(s, [old, blank, made]));
    expect(groupOf(s, 'made')).toBeUndefined();
    s = look(on(s, made));
    expect(groupOf(s, 'made')).toBe('p1');
    // An empty page an address is typed in is a new thing.
    s = look(on(s, blank));
    expect(groupOf(s, 'blank')).toBeUndefined();
    const typed = page('blank', 'https://typed.example/');
    s = look(on(withPages(s, [old, typed, made]), typed));
    expect(groupOf(s, 'blank')).toBe('p1');
    // One of the last run's pages coming back is not new.
    const late = page('late', 'https://late.example/');
    s = look(withPages(s, [old, typed, made, late]), false);
    s = look(on(s, late));
    expect(groupOf(s, 'late')).toBeUndefined();
  });

  it('a space holds things by reference: they are its own with or without a tab, and in every space that holds them', () => {
    const plan = { id: 'i1', app: 'docs', ref: JSON.stringify({ app: 'docs', path: 'Offsite plan.md', title: 'Offsite plan' }), label: 'Offsite plan' };
    const costs = { id: 'i2', app: 'sheets', ref: JSON.stringify({ app: 'sheets', workbook: 'Costs' }), label: 'Costs' };
    const projects = [{ id: 'p1', name: 'Offsite', items: [plan, costs] }, { id: 'p2', name: 'Launch', items: [{ ...plan, id: 'i9' }] }];
    // The same document, referred to without its title and with a place in it, is the same thing.
    let s = showing(NO_WORK, 'docs', 'Offsite plan', JSON.stringify({ path: 'Offsite plan.md', app: 'docs' }));
    s = showing(s, 'notes', 'Garden', JSON.stringify({ app: 'notes', path: 'Garden.md' }));
    const tab = s.tabs[0]!;
    expect(projectOf(tab, projects)).toBe('p1');
    expect(keptAs(projects[1]!, tab)!.id).toBe('i9');
    expect(keptAs(projects[0]!, s.tabs[1]!)).toBeNull();
    // Listed in both spaces that hold it; the note in neither.
    expect(inSpace(s.tabs, projects, 'p1', null).map((t) => t.label)).toEqual(['Offsite plan']);
    expect(inSpace(s.tabs, projects, 'p2', null).map((t) => t.label)).toEqual(['Offsite plan']);
    // Taken out by hand, the tab is out of both, though the spaces still hold the document.
    expect(inSpace(grouped(s, tab.id, '').tabs, projects, 'p2', null)).toEqual([]);
    // What a space holds that has no tab open.
    expect(keptClosed(projects[0]!, s.tabs).map((i) => i.label)).toEqual(['Costs']);
    expect(keptClosed(projects[0]!, []).map((i) => i.label)).toEqual(['Offsite plan', 'Costs']);
    // A thing of its own can be kept; an app's own tab, a Browser page and a conversation are not kept this way.
    expect(keepable(tab)).toBe(true);
    expect(keepable({ app: 'mail', ref: '' })).toBe(false);
    expect(keepable({ app: 'browser', ref: pageRef({ id: 't1', url: 'https://example.com/' }) })).toBe(false);
    expect(keepable({ app: 'agent', ref: JSON.stringify({ app: 'agent', conversation: 'c1' }) })).toBe(false);
  });
  it('gives a document chosen from its app\'s list a tab of its own while the one showing is still there', () => {
    const plan = JSON.stringify({ app: 'docs', path: 'Work/Plan.md', title: 'Plan' });
    const budget = JSON.stringify({ app: 'docs', path: 'Work/Budget.md', title: 'Budget' });
    const notes = JSON.stringify({ app: 'docs', path: 'Work/Notes.md', title: 'Notes' });
    const here = new Set(['Work/Plan.md', 'Work/Budget.md', 'Work/Notes.md']);
    const still = (t: { ref: string }) => here.has((JSON.parse(t.ref) as { path: string }).path);
    // Docs comes on screen showing the document it had open: the app's choice, so the first one chosen takes its tab.
    const from = (ref: string) => ({ app: 'docs', ref });
    let s = showing(NO_WORK, 'docs', 'Notes', notes, still, { app: 'tasks', ref: '' });
    expect(s.tabs[0]!.passing).toBe(true);
    s = showing(s, 'docs', 'Plan', plan, still, from(notes));
    expect(labels(s)).toEqual(['Plan']);
    expect(s.tabs[0]!.passing).toBeUndefined();
    // The next one chosen gets a tab of its own: the first was the person's.
    s = showing(s, 'docs', 'Budget', budget, still, from(plan));
    expect(labels(s)).toEqual(['Plan', 'Budget']);
    expect(s.active).toBe(s.tabs[1]!.id);
    // Back to the first: its own tab, not a third.
    expect(labels(showing(s, 'docs', 'Plan', plan, still, from(budget)))).toEqual(['Plan', 'Budget']);
    // Budget's tab closed, then Plan's chosen from another app: Docs shows Budget for a moment on its way, and nothing
    // changes for it.
    const going = { ...closed(s, s.tabs[1]!.id).state, active: s.tabs[0]!.id };
    expect(showing(going, 'docs', 'Budget', budget, still, { app: 'tasks', ref: '' })).toBe(going);
    // The same while Budget has a tab, which may be another space's: Plan's stays the one showing.
    const both = { ...s, active: s.tabs[0]!.id };
    expect(showing(both, 'docs', 'Budget', budget, still, { app: 'tasks', ref: '' })).toBe(both);
    // Chosen in Docs itself, Budget's tab does come to the front.
    expect(showing(both, 'docs', 'Budget', budget, still, from(plan)).active).toBe(s.tabs[1]!.id);
    // A document renamed or moved is not there any more: its tab follows it.
    here.delete('Work/Budget.md');
    const moved = showing(s, 'docs', 'Budget', JSON.stringify({ app: 'docs', path: 'Old/Budget.md', title: 'Budget' }), still, from(budget));
    expect(labels(moved)).toEqual(['Plan', 'Budget']);
    expect(moved.tabs[1]!.ref).toContain('Old/Budget.md');
    // The app as it stands (Docs with nothing open) becomes the document it opens, which gives way to the next.
    const opening = showing(showing(NO_WORK, 'docs', 'Docs', '', still), 'docs', 'Notes', notes, still, from(''));
    expect(labels(opening)).toEqual(['Notes']);
    expect(labels(showing(opening, 'docs', 'Plan', plan, still, from(notes)))).toEqual(['Plan']);
    // Chosen, written in or kept, it stays.
    expect(labels(showing(settled(opening, opening.tabs[0]!.id), 'docs', 'Plan', plan, still, from(notes)))).toEqual(['Notes', 'Plan']);
    expect(labels(showing(pinned(opening, opening.tabs[0]!.id, true), 'docs', 'Plan', plan, still, from(notes)))).toEqual(['Notes', 'Plan']);
  });

  it('looks through notes in one temporary tab, which a note typed in or pinned leaves as its own', () => {
    const note = (name: string) => JSON.stringify({ app: 'notes', path: `Ideas/${name}.md`, title: name });
    const still = () => true;
    const from = (name: string) => ({ app: 'notes', ref: note(name) });
    // Notes comes on screen on a note of its own choosing: temporary. Clicking through notes keeps to that one tab.
    let s = showing(NO_WORK, 'notes', 'Alpha', note('Alpha'), still, { app: 'tasks', ref: '' });
    s = showing(s, 'notes', 'Beta', note('Beta'), still, from('Alpha'));
    s = showing(s, 'notes', 'Gamma', note('Gamma'), still, from('Beta'));
    expect(labels(s)).toEqual(['Gamma']);
    expect(s.tabs[0]!.passing).toBe(true);
    // Typed in (or pinned), Gamma keeps its tab; the next note gets a temporary tab beside it.
    s = settled(s, s.tabs[0]!.id);
    s = showing(s, 'notes', 'Delta', note('Delta'), still, from('Gamma'));
    expect(labels(s)).toEqual(['Gamma', 'Delta']);
    expect(s.tabs[1]!.passing).toBe(true);
    // Back on Gamma, a note chosen there takes the temporary tab rather than making a third.
    s = showing({ ...s, active: s.tabs[0]!.id }, 'notes', 'Gamma', note('Gamma'), still, from('Delta'));
    s = showing(s, 'notes', 'Epsilon', note('Epsilon'), still, from('Gamma'));
    expect(labels(s)).toEqual(['Gamma', 'Epsilon']);
    expect(s.active).toBe(s.tabs[1]!.id);
    // A pinned note is never the temporary tab: the next note chosen gets a new one.
    s = pinned(s, s.tabs[1]!.id, true);
    s = showing({ ...s, active: s.tabs.find((t) => t.label === 'Gamma')!.id }, 'notes', 'Zeta', note('Zeta'), still, from('Gamma'));
    expect(labels(s).sort()).toEqual(['Epsilon', 'Gamma', 'Zeta']);
  });

  it('gives a page that comes back after a restart its tab again: its name until it loads, its space and its pin', () => {
    const a = { id: 't1', label: 'News', url: 'https://news.example/' };
    const b = { id: 't2', label: 'Maps', url: 'https://maps.example/' };
    let s = withPages(showing(NO_WORK, 'docs', 'Plan', JSON.stringify({ app: 'docs', path: 'Plan.md' })), [a, b]);
    s = grouped(s, s.tabs.find((t) => t.label === 'Maps')!.id, 'p1');
    s = pinned(s, s.tabs.find((t) => t.label === 'News')!.id, true);
    // Kept, and read again at the next start: the pages come back with new ids, untitled until they load.
    const again = restored(kept(s), () => true);
    const before = pagesKept(again);
    let back = withPages(again, [{ id: 'n1', label: 'news.example', url: a.url, titled: false }, { id: 'n2', label: 'maps.example', url: b.url, titled: false }], before);
    expect(labels(back)).toEqual(['News', 'Plan', 'Maps']);
    expect(back.tabs.find((t) => t.label === 'Maps')!.group).toBe('p1');
    expect(back.tabs.find((t) => t.label === 'News')!.pinned).toBe(true);
    expect(back.tabs.filter((t) => t.app === 'browser').map((t) => JSON.parse(t.ref).tab)).toEqual(['n1', 'n2']);
    // Loaded, a page takes its own title.
    back = withPages(back, [{ id: 'n1', label: 'News today', url: a.url, titled: true }, { id: 'n2', label: 'maps.example', url: b.url, titled: false }], before);
    expect(labels(back)).toEqual(['News today', 'Plan', 'Maps']);
  });

  it('has one pin for a page, wherever it is set: pinned in the Browser its tab is pinned, and let go there it is let go', () => {
    const a = { id: 't1', label: 'News', url: 'https://news.example/' };
    const b = { id: 't2', label: 'Maps', url: 'https://maps.example/' };
    // Pinned in the Browser before the left panel had pins (0.1.43): the tab kept from then has none of its own.
    const old = restored(kept(withPages(NO_WORK, [a, b])), () => true);
    let s = withPages(old, [{ ...a, id: 'n1' }, { ...b, id: 'n2', pinned: true }], pagesKept(old));
    expect(s.tabs.map((t) => [t.label, Boolean(t.pinned)])).toEqual([['Maps', true], ['News', false]]);
    s = withPages(s, [{ ...a, id: 'n1' }, { ...b, id: 'n2' }]);
    expect(s.tabs.some((t) => t.pinned)).toBe(false);
    // Pinned here, it stays pinned while the Browser has still to be told, and after.
    s = pinned(s, s.tabs.find((t) => t.label === 'News')!.id, true);
    s = withPages(s, [{ ...a, id: 'n1', label: 'News today' }, { ...b, id: 'n2' }]);
    expect(s.tabs.find((t) => t.label === 'News today')!.pinned).toBe(true);
    const both = [{ ...a, id: 'n1', label: 'News today', pinned: true }, { ...b, id: 'n2' }];
    s = withPages(s, both);
    expect(s.tabs.filter((t) => t.pinned).map((t) => t.label)).toEqual(['News today']);
    expect(withPages(s, both)).toBe(s);
  });

  it('keeps the tab of a document in a window of its own, but never shows it here until that window closes', () => {
    const plan = '{"app":"docs","path":"Work/Plan.md","title":"Plan"}';
    let s = showing(NO_WORK, 'mail', 'Inbox');
    s = opened(s, { app: 'docs', ref: plan, label: 'Plan' });
    const id = s.active!;
    const out = sentAway(s, id, 'work-1');
    expect(out.next?.label).toBe('Inbox');
    s = out.state;
    expect(labels(s)).toEqual(['Inbox', 'Plan']);
    expect(awayTab(s, 'docs', plan)?.away).toBe('work-1');
    // Opened or shown again, it does not come to the front here; nor when the one showing closes.
    expect(opened(s, { app: 'docs', ref: plan, label: 'Plan' })).toBe(s);
    expect(showing(s, 'docs', 'Plan', plan)).toBe(s);
    const alone = closed(s, s.active!);
    expect(alone.next).toBeNull();
    expect(alone.state.active).toBeNull();
    // Closing the others leaves it, and it is not kept as away for next time.
    expect(labels(closedBut(s, s.active!))).toEqual(['Inbox', 'Plan']);
    expect(kept(s)).not.toContain('work-1');
    // Renamed in its window, it is renamed here; its window closed, it is an ordinary tab again.
    s = awayShows(s, 'work-1', '{"app":"docs","path":"Work/Plan B.md","title":"Plan B"}', 'Plan B');
    expect(labels(s)).toEqual(['Inbox', 'Plan B']);
    s = backHome(s, 'work-1');
    expect(s.tabs.some((t) => t.away)).toBe(false);
    expect(backHome(s, 'work-1')).toBe(s);
  });
});

describe('the empty page the Browser begins with', () => {
  const page = (url: string, more: object = {}) => ({ id: url || 'new', url, ...more });
  it('is left out while it is all the Browser holds', () => {
    expect(withoutUnused([page('')])).toEqual([]);
    expect(withoutUnused([page('about:blank')])).toEqual([]);
  });
  it('stays beside other pages, or once pinned', () => {
    expect(withoutUnused([page(''), page('https://a.example/')])).toHaveLength(2);
    expect(withoutUnused([page('https://a.example/')])).toHaveLength(1);
    expect(withoutUnused([page('', { pinned: true })])).toHaveLength(1);
  });
});

describe('an app only looked at', () => {
  it('loses its tab once left with nothing open in it', () => {
    let s = showing(NO_WORK, 'agent', 'Home', '');
    s = withoutLookedAt(showing(s, 'design', 'Design', ''));
    expect(labels(s)).toEqual(['Home', 'Design']);
    s = withoutLookedAt(showing(s, 'mail', 'Inbox'));
    expect(labels(s)).toEqual(['Home', 'Inbox']);
  });
  it('keeps it with a document open, pinned, or in an app that is not for documents', () => {
    let s = withoutLookedAt(showing(NO_WORK, 'files', 'Files'));
    s = withoutLookedAt(showing(s, 'docs', 'Plan', '{"app":"docs","path":"Work/Plan.md","title":"Plan"}'));
    s = showing(s, 'sheets', 'Sheets', '');
    s = pinned(s, s.active!, true);
    s = withoutLookedAt(showing(s, 'mail', 'Inbox'));
    expect(labels(s).sort()).toEqual(['Files', 'Inbox', 'Plan', 'Sheets']);
  });
});

describe('a file is a space’s', () => {
  const ref = (path: string) => JSON.stringify({ app: 'docs', path, title: 'x' });
  const house = { id: 'h', name: 'House', list: 'Paint', items: [{ id: 'i', app: 'docs', ref: ref('Work/Plan.md'), label: 'Plan' }] };
  const other = { id: 'o', name: 'Other' };
  const its = (file: string, tabs: { app: string; ref: string; group?: string }[] = []) => [house, other].filter((p) => fileInSpace(file, p, tabs, [house, other])).map((p) => p.id);
  it('when it holds it, when it is its list, and when it is open in it', () => {
    expect(its('docs/Work/Plan.md')).toEqual(['h']);
    expect(its('tasks/Paint.md')).toEqual(['h']);
    expect(its('docs/Work/Costs.md')).toEqual([]);
    expect(its('docs/Work/Costs.md', [{ app: 'docs', ref: ref('Work/Costs.md'), group: 'o' }])).toEqual(['o']);
    expect(its('docs/Work/Costs.md', [{ app: 'docs', ref: ref('Work/Costs.md') }])).toEqual([]);
  });
});
