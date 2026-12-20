import { describe, expect, it } from 'vitest';
import { FINISHED_PAUSE_MS, LONGEST_MS, PAUSE_MS, QUIET_MS, SPEAKING_LEVEL, UNFINISHED_PAUSE_MS, pauseFor, soundsFinished, startTalk, talkMessage, talkStep, type TalkAction, type TalkState } from './talk';

/** Feed levels every 50 ms from `from`, and collect the actions that were not 'none' with when they came. */
function run(levels: number[], from = 0): { state: TalkState; actions: Array<[number, TalkAction]> } {
  let state = startTalk(from);
  const actions: Array<[number, TalkAction]> = [];
  levels.forEach((level, i) => {
    const now = from + (i + 1) * 50;
    const step = talkStep(state, level, now);
    state = step.state;
    if (step.action !== 'none') actions.push([now, step.action]);
  });
  return { state, actions };
}
const loud = (ms: number) => Array<number>(ms / 50).fill(SPEAKING_LEVEL + 0.2);
const quiet = (ms: number) => Array<number>(ms / 50).fill(0.01);

describe('talkStep', () => {
  it('cuts a stretch of speech once a pause follows it', () => {
    const { actions } = run([...loud(1000), ...quiet(PAUSE_MS + 100)]);
    expect(actions).toEqual([[1000 + PAUSE_MS, 'cut']]);
  });
  it('keeps one stretch across a short breath', () => {
    const { actions } = run([...loud(600), ...quiet(PAUSE_MS - 300), ...loud(600), ...quiet(PAUSE_MS + 50)]);
    expect(actions.map((a) => a[1])).toEqual(['cut']);
  });
  it('drops a click too short to be words', () => {
    const { actions } = run([...loud(100), ...quiet(PAUSE_MS + 50)]);
    expect(actions.map((a) => a[1])).toEqual(['drop']);
  });
  it('cuts a long ramble without waiting for a pause', () => {
    const { actions } = run(loud(LONGEST_MS + 100));
    expect(actions[0]).toEqual([LONGEST_MS + 50, 'cut']);
  });
  it('stops listening after a minute with nobody speaking', () => {
    const { actions } = run(quiet(QUIET_MS));
    expect(actions).toEqual([[QUIET_MS, 'end']]);
  });
  it('keeps listening while Mobius works, and counts the minute from when it is done', () => {
    let state = startTalk(0);
    for (let t = 50; t <= QUIET_MS * 3; t += 50) {
      const step = talkStep(state, 0.01, t, true);
      expect(step.action).toBe('none');
      state = step.state;
    }
    const done = QUIET_MS * 3;
    expect(talkStep(state, 0.01, done + QUIET_MS - 50).action).toBe('none');
    expect(talkStep(state, 0.01, done + QUIET_MS).action).toBe('end');
  });
});

describe('what a peek heard', () => {
  it('tells a finished thought from one that stops mid-way', () => {
    expect(soundsFinished('Add milk to my list.')).toBe('finished');
    expect(soundsFinished('What is on today?')).toBe('finished');
    expect(soundsFinished('Move the meeting to')).toBe('unfinished');
    expect(soundsFinished('Email Sam and')).toBe('unfinished');
    expect(soundsFinished('Find the file, then')).toBe('unfinished');
    expect(soundsFinished('Open the report,')).toBe('unfinished');
    expect(soundsFinished('Book it for, um.')).toBe('unfinished');
    expect(soundsFinished('Open the budget')).toBe('unsure');
    expect(soundsFinished('')).toBe('unsure');
  });
  it('sets the pause that ends the stretch', () => {
    expect(pauseFor('Done.')).toBe(FINISHED_PAUSE_MS);
    expect(pauseFor('and the')).toBe(UNFINISHED_PAUSE_MS);
    expect(pauseFor('maybe')).toBe(PAUSE_MS);
  });
  it('waits longer after an unfinished thought, and starts over when speech comes back', () => {
    let state = startTalk(0);
    for (let t = 50; t <= 1000; t += 50) state = talkStep(state, SPEAKING_LEVEL + 0.2, t).state;
    state = { ...state, wait: UNFINISHED_PAUSE_MS };
    expect(talkStep(state, 0, 1000 + PAUSE_MS + 50).action).toBe('none');
    expect(talkStep(state, 0, 1000 + UNFINISHED_PAUSE_MS).action).toBe('cut');
    expect(talkStep(state, SPEAKING_LEVEL + 0.2, 1100).state.wait).toBe(PAUSE_MS);
    expect(talkStep({ ...state, wait: FINISHED_PAUSE_MS }, 0, 1000 + FINISHED_PAUSE_MS).action).toBe('cut');
  });
});

describe('talkMessage', () => {
  it('puts what was typed first, then what was said', () => {
    expect(talkMessage(' Use the Q3 sheet ', 'and make a chart')).toBe('Use the Q3 sheet and make a chart');
    expect(talkMessage('', ' make a chart ')).toBe('make a chart');
  });
});
