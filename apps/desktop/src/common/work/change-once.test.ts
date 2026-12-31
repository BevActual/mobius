import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FollowChange, FollowPlace } from '@mobius/shared';
import { ChangeOnce, SETTLE_MS, editable, namesOf, noteTo, offerWords, said, slideWords, targetOfPlace, whereShown, type Offer } from './change-once';

const place = (over: Partial<FollowPlace> = {}): FollowPlace => ({ app: 'slides', title: 'Kickoff, slide 2', text: 'Crash test on Thursday', old: 'Thursday', new: 'Friday', target: { in: 'page', folder: 'slides', path: 'Kestrel/Kickoff.md', line: 4, expect: '- Crash test on Thursday', changed: '- Crash test on Friday' }, ...over });
const change = (over: Partial<FollowChange> = {}): FollowChange => ({ kind: 'date', old: 'Thursday, January 14', new: 'Friday, January 15', short: 'Thursday', line: 2, places: [place()], left: [], told: [], ...over });

describe('watching what is typed', () => {
  const find = vi.fn();
  const store = new Map<string, string>();
  beforeEach(() => {
    vi.useFakeTimers();
    find.mockReset().mockResolvedValue({ ok: true, changes: [change()] });
    store.clear();
    vi.stubGlobal('window', { mobius: { follow: { find } }, localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const watch = () => { const c = new ChangeOnce(); const got: Offer[] = []; c.onOffer((o) => got.push(o)); return { c, got }; };

  it('searches one at a time, the newest text last', async () => {
    const { c, got } = watch();
    let done: (v: unknown) => void = () => undefined;
    find.mockReturnValueOnce(new Promise((r) => { done = r; }));
    c.read('docs/a/Brief.md', 'on Thursday');
    c.saved('docs/a/Brief.md', 'on Friday');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    c.saved('docs/a/Brief.md', 'on Friday at 9');
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 2);
    expect(find).toHaveBeenCalledTimes(1);
    done({ ok: true, changes: [change()] });
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(find).toHaveBeenCalledTimes(2);
    expect(find.mock.lastCall?.[2]).toBe('on Friday at 9');
    expect(got).toHaveLength(1);
  });
  it('looks once typing has settled, from what the page said when it was read', async () => {
    const { c, got } = watch();
    c.read('docs/a/Brief.md', 'on Thursday');
    c.saved('docs/a/Brief.md', 'on Fri');
    await vi.advanceTimersByTimeAsync(SETTLE_MS / 2);
    c.saved('docs/a/Brief.md', 'on Friday');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(find.mock.calls).toEqual([['docs/a/Brief.md', 'on Thursday', 'on Friday']]);
    expect(got.map((o) => o.path)).toEqual(['docs/a/Brief.md']);
  });

  it('offers a change once, and again only when the page is read afresh', async () => {
    const { c, got } = watch();
    c.read('docs/a/Brief.md', 'on Thursday');
    for (const t of ['on Friday', 'on Friday!', 'on Friday!!']) { c.saved('docs/a/Brief.md', t); await vi.advanceTimersByTimeAsync(SETTLE_MS); }
    expect(got).toHaveLength(1);
    c.read('docs/a/Brief.md', 'on Thursday again');
    c.saved('docs/a/Brief.md', 'on Friday again');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(got).toHaveLength(2);
  });

  it('counts the next change from now once the places have been dealt with', async () => {
    const { c } = watch();
    c.read('notes/a/b.md', 'Thursday');
    c.saved('notes/a/b.md', 'Friday');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    c.settled('notes/a/b.md');
    c.saved('notes/a/b.md', 'Saturday');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(find.mock.lastCall).toEqual(['notes/a/b.md', 'Friday', 'Saturday']);
  });

  it('says nothing when it is turned off, on another kind of page, or on one just started', async () => {
    const { c } = watch();
    c.read('boards/a.json', 'x'); c.saved('boards/a.json', 'y');
    c.read('docs/a/New.md', ''); c.saved('docs/a/New.md', 'on Friday');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    store.set('mobius.changeOnce', 'off');
    c.read('docs/a/Brief.md', 'on Thursday'); c.saved('docs/a/Brief.md', 'on Friday');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(find).not.toHaveBeenCalled();
  });

  it('drops an answer that comes after more typing', async () => {
    const { c, got } = watch();
    let answer: (v: unknown) => void = () => undefined;
    find.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    c.read('docs/a/Brief.md', 'on Thursday');
    c.saved('docs/a/Brief.md', 'on Friday');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    c.saved('docs/a/Brief.md', 'on Friday and more');
    answer({ ok: true, changes: [change()] });
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toHaveLength(0);
  });
});

describe('the words', () => {
  it('says how many places, and who still has the old one', () => {
    expect(offerWords(change())).toBe('Thursday is in 1 other place');
    expect(offerWords(change({ places: [place(), place()] }))).toBe('Thursday is in 2 other places');
    expect(namesOf(['sam@a.example'])).toBe('Sam');
    expect(namesOf(['sam@a.example', 'priya.nair@a.example'])).toBe('Sam and Priya');
    expect(namesOf(['a1@x.example', 'bo@x.example', 'cy@x.example', 'di@x.example'])).toBe('A1, Bo and 2 others');
  });
  it('writes the note plainly, as a reply to what was sent', () => {
    expect(noteTo({ id: 'm/sent/1', subject: 'Re: P2 test day', to: ['sam@a.example'], day: null, old: 'Thursday' }, change()))
      .toEqual({ to: 'sam@a.example', subject: 'Re: P2 test day', body: 'Hi Sam,\n\nIn “P2 test day” I said Thursday. It is now Friday, January 15.\n\nThanks', replyTo: 'm/sent/1' });
  });
  it('opens each place in its app, and lets only words be typed over', () => {
    expect(targetOfPlace(place())).toEqual({ app: 'slides', path: 'Kestrel/Kickoff.md', title: 'Kickoff' });
    const task = place({ app: 'tasks', title: 'Book the sled', old: '2027-01-14', new: '2027-01-15', target: { in: 'task', list: 'Inbox', line: 2, expect: { text: 'Book the sled', due: '2027-01-14', when: null }, changed: { text: 'Book the sled', due: '2027-01-15', when: null } } });
    expect(targetOfPlace(task)).toEqual({ app: 'tasks', list: 'Inbox', task: 'Book the sled' });
    expect([editable(place()), editable(task)]).toEqual([true, false]);
    expect(whereShown(task).words).toEqual([said('2027-01-14', false), 'Book the sled']);
    expect(whereShown(place()).words).toEqual(['Thursday']);
    expect([slideWords(place()), slideWords(task)]).toEqual(['Crash test on Thursday', null]);
    expect(said('2027-01-14')).not.toContain('2027-01-14');
    expect(said('Thursday')).toBe('Thursday');
  });
});
