import { describe, expect, it } from 'vitest';
import { parseLiveBarPress } from '@mobius/shared';
import { askOf } from './live-ask';
import { lightReach, liveBarView, liveSaying, quietBar } from './LiveBar';
import type { LiveState } from './live-state';

const live = (change: Partial<LiveState> = {}): LiveState => ({ status: 'listening', level: 0, heard: '', saying: '', ...change });
const quiet = { activity: null, speaking: false, control: null, countdown: null, canTakeOver: true, canHandBack: true };

describe('the Live bar, as plain data for its window over other programs', () => {
  it('says what Mobius is doing and offers only the buttons that apply', () => {
    const working = liveBarView(live({ heard: 'add a phone charger' }), { ...quiet, activity: { label: 'Typing in Notepad', step: { done: 1, total: 4 } } as never });
    expect(working).toMatchObject({ state: 'Working', step: 'Typing in Notepad · 2 of 4', canTakeOver: true, canStop: true, canHandBack: false });
    expect(working.line).toEqual({ who: 'You', text: 'add a phone charger' });
    const paused = liveBarView(live(), { ...quiet, activity: { label: 'Typing' } as never, control: { step: 2, of: 4 } });
    expect(paused).toMatchObject({ state: 'You have control', step: 'paused at step 2 of 4', canTakeOver: false, canHandBack: true });
    expect(liveBarView(live(), quiet)).toMatchObject({ state: 'Listening', canStop: false, canTakeOver: false });
  });

  it('kept quiet, shows what Mobius says in place of speaking it', () => {
    const said = live({ heard: 'what is next', saying: 'Lunch with Sam at noon.' });
    expect(liveBarView(said, quiet)).toMatchObject({ silent: false, line: { who: 'You' } });
    expect(liveBarView(said, { ...quiet, silent: true })).toMatchObject({ silent: true, line: { who: 'Mobius', text: 'Lunch with Sam at noon.' } });
    expect(parseLiveBarPress({ action: 'voice' })).toEqual({ action: 'voice' });
  });

  it('rounds the voice level so the bar is sent only as often as it changes', () => {
    expect(liveBarView(live({ status: 'hearing', level: 0.437 }), quiet).voice).toBe(0.45);
    expect(liveBarView(live({ status: 'listening', level: 0.9 }), quiet).voice).toBe(0);
  });

  it('puts asking for your mouse first, and holds Take over while it asks', () => {
    const asking = liveBarView(live(), { ...quiet, activity: { label: 'Clicking Save' } as never, borrow: { state: 'asking', needs: 'mouse', text: 'I need the mouse for a moment' } });
    expect(asking).toMatchObject({ state: 'I need the mouse for a moment', mode: 'waiting', canTakeOver: false, canStop: true });
    const using = liveBarView(live(), { ...quiet, activity: { label: 'Clicking Save' } as never, borrow: { state: 'using', needs: 'mouse', text: 'Using the mouse' } });
    expect(using).toMatchObject({ state: 'Using the mouse', canTakeOver: true });
    const given = liveBarView(live(), { ...quiet, borrow: { state: 'given', needs: 'mouse', text: "It's yours again" } });
    expect(given.state).toBe('Listening');
  });
});

describe('asks on the Live bar', () => {
  const tool = (change: Record<string, unknown> = {}) => ({ kind: 'tool', id: 't1', callId: 'c1', name: 'mail.send', status: 'waiting', requestId: 7, args: { to: 'priya@example.com', subject: 'Dinner', body: 'See you at 8' }, ...change }) as never;

  it('says what a step waiting for an OK will do, with the step’s own word when it can’t be undone', () => {
    const answers: unknown[] = [];
    const ask = askOf([tool()], (...a) => answers.push(a));
    expect(ask?.view).toMatchObject({ id: 7, kind: 'approval', go: 'Send', canAlways: false });
    expect(ask?.view.note).toMatch(/undone/);
    ask?.answer?.(true, 'once');
    expect(answers).toEqual([[7, true, 'once']]);
    expect(askOf([tool({ name: 'files.write', args: { path: 'a.txt', content: 'hello\n  world' } })], () => null)?.view).toMatchObject({ go: 'Allow once', canAlways: true, preview: 'hello world' });
  });

  it('leaves Auto’s countdown to the countdown, and points an open question to the conversation', () => {
    expect(askOf([tool({ countdownUntil: Date.now() + 4000 })], () => null)).toBeNull();
    const question = askOf([{ kind: 'question', id: 'q', callId: 'q1', question: 'Which room?', choices: [], status: 'open' } as never], () => null);
    expect(question?.view).toMatchObject({ kind: 'question', text: 'Which room?' });
    expect(question?.answer).toBeUndefined();
  });

  it('holds an ask back while a countdown, your control or a borrow has the bar', () => {
    const ask = askOf([tool()], () => null)!.view;
    expect(liveBarView(live(), { ...quiet, ask }).ask).toEqual(ask);
    expect(liveBarView(live(), { ...quiet, ask, countdown: { what: 'send it', until: 1 } }).ask).toBeNull();
    expect(liveBarView(live(), { ...quiet, ask, borrow: { state: 'asking', needs: 'mouse', text: 'I need the mouse' } }).ask).toBeNull();
  });

  it('hears only presses it knows, with the ask they answer', () => {
    expect(parseLiveBarPress({ action: 'askAllow', ask: 7 })).toEqual({ action: 'askAllow', ask: 7 });
    expect(parseLiveBarPress('stop')).toEqual({ action: 'stop' });
    expect(parseLiveBarPress({ action: 'send' })).toBeNull();
    expect(parseLiveBarPress({ action: 'askAllow', ask: '7' })).toEqual({ action: 'askAllow' });
  });
});

describe('the bar at rest', () => {
  it('rests only when Mobius just listens and nothing waits on you', () => {
    expect(quietBar(liveBarView(live(), quiet))).toBe(true);
    expect(quietBar(liveBarView(live({ status: 'hearing' }), quiet))).toBe(false);
    expect(quietBar(liveBarView(live(), { ...quiet, speaking: true }))).toBe(false);
    expect(quietBar(liveBarView(live(), { ...quiet, activity: { label: 'Typing' } as never }))).toBe(false);
    const ask = askOf([{ kind: 'tool', id: 't', callId: 'c', name: 'mail.send', status: 'waiting', requestId: 3 } as never], () => null)!.view;
    const asking = liveBarView(live(), { ...quiet, ask });
    expect(asking.needsYou).toBe(true);
    expect(quietBar(asking)).toBe(false);
    expect(liveBarView(live(), { ...quiet, countdown: { what: 'send it', until: 1 } }).needsYou).toBe(true);
    expect(liveBarView(live(), quiet).needsYou).toBe(false);
  });
});

describe('the bar muted', () => {
  it('says it is muted, stays on, and may rest', () => {
    const muted = liveBarView(live({ status: 'muted', level: 0.8 }), quiet);
    expect(muted).toMatchObject({ state: 'Muted', mode: 'stopped', muted: true, voice: 0 });
    expect(quietBar(muted)).toBe(true);
    // Muted while it works: the work is what it says.
    expect(liveBarView(live({ status: 'muted' }), { ...quiet, activity: { label: 'Typing' } as never })).toMatchObject({ state: 'Working', muted: true });
  });
});

describe('the one thing the bar says', () => {
  const doing = { ...quiet, activity: { label: 'Adding the event', step: { done: 1, total: 4 } } as never };
  const says = (change: Partial<LiveState>, props: Partial<Parameters<typeof liveBarView>[1]> = {}, heard = false, said = false) => liveSaying(liveBarView(live(change), { ...quiet, ...props }), heard, said);

  it('is the step while it works, after a moment of what you said', () => {
    expect(says({ heard: 'move it to Friday' }, doing, true)).toEqual({ text: '“move it to Friday”', words: true });
    expect(says({ heard: 'move it to Friday' }, doing)).toEqual({ text: 'Adding the event', count: '2 of 4' });
    expect(says({})).toEqual({ text: 'Listening' });
    expect(says({ status: 'hearing', heard: 'move it to Friday' })).toEqual({ text: 'Hearing you' });
    expect(says({ status: 'muted' })).toEqual({ text: 'Muted' });
  });

  it('is what Mobius says while it speaks, or writes in place of speaking', () => {
    expect(says({ saying: 'Done.' }, { speaking: true })).toEqual({ text: 'Done.', words: true });
    expect(says({ heard: 'thanks', saying: 'Done.' }, { silent: true })).toEqual({ text: 'Done.', words: true });
    expect(says({ saying: 'First I will look.' }, { ...doing, silent: true }, false, true).text).toBe('First I will look.');
    expect(says({ saying: 'First I will look.' }, { ...doing, silent: true }).text).toBe('Adding the event');
  });

  it('never lets words hide your mouse, your control or a countdown', () => {
    const asking = { state: 'asking', needs: 'mouse', text: 'I need the mouse for a moment' } as const;
    expect(says({ heard: 'go on' }, { ...doing, borrow: asking }, true)).toEqual({ text: 'I need the mouse for a moment', hint: 'Let go of the mouse and it goes ahead.' });
    expect(says({ heard: 'go on' }, { ...doing, borrow: { state: 'using', needs: 'mouse', text: 'Using the mouse' } }, true)).toEqual({ text: 'Using the mouse', count: 'Adding the event · 2 of 4' });
    expect(says({ heard: 'go on' }, { ...doing, control: { step: 2, of: 4 } }, true)).toEqual({ text: 'You have control', count: 'paused at step 2 of 4' });
    expect(says({ heard: 'go on' }, { ...doing, countdown: { what: 'send it', until: Date.now() + 3900 } }, true)).toEqual({ text: 'Will send it', count: 'in 4 s' });
  });
});

describe('the light along the bar', () => {
  const at = (change: Partial<LiveState>, props: Partial<Parameters<typeof liveBarView>[1]> = {}) => lightReach(liveBarView(live(change), { ...quiet, ...props }));
  const doing = (done: number, total: number) => ({ activity: { label: 'Changing an event', app: 'calendar', step: { done, total } } as never });

  it('reaches as far as you are loud, or as far as the work is, and all the way as Mobius answers', () => {
    expect(at({ status: 'hearing', level: 1 })).toBe(1);
    expect(at({ status: 'hearing', level: 0.2 })).toBeLessThan(at({ status: 'hearing', level: 0.6 }));
    expect(at({}, doing(0, 4))).toBe(0.25);
    expect(at({}, doing(3, 4))).toBe(1);
    expect(at({}, { speaking: true })).toBe(1);
  });

  it('is out while Mobius only listens, is muted, or waits on you', () => {
    expect(at({})).toBe(0);
    expect(at({ status: 'muted' })).toBe(0);
    expect(at({}, { ...doing(1, 4), countdown: { what: 'send it', until: 1 } })).toBe(0);
    expect(at({}, { ...doing(1, 4), control: { step: 2, of: 4 } })).toBe(0);
  });

  it('comes with the app the step is in, only while it works there', () => {
    expect(liveBarView(live(), { ...quiet, ...doing(1, 4) }).app).toBe('calendar');
    expect(liveBarView(live(), quiet).app).toBeNull();
  });
});
