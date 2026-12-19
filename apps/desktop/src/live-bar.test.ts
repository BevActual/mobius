import { describe, expect, it } from 'vitest';
import { liveBarView } from './LiveBar';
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
