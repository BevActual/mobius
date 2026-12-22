import { describe, expect, it } from 'vitest';
import { GUIDE_TASKS, searchTasks, settingAt } from './guide-tasks';

describe('the Guide’s tasks', () => {
  it('open settings that exist', () => {
    const missing = GUIDE_TASKS.flatMap((t) => t.steps.flatMap((s) => (s.setting && !settingAt(s.setting) ? [`${t.id}: ${s.setting}`] : [])));
    expect(missing).toEqual([]);
    expect(settingAt('theme')).toMatchObject({ section: 'appearance', subpage: 'theme', row: 'theme' });
    expect(settingAt('gone')).toBeNull();
  });

  it('are short: at most three steps, a sentence or two each, and each task can be started from', () => {
    for (const task of GUIDE_TASKS) {
      expect(task.steps.length, task.id).toBeLessThanOrEqual(3);
      expect(task.steps.some((s) => s.setting), task.id).toBe(true);
      for (const step of task.steps) expect(step.say.length, step.say).toBeLessThanOrEqual(110);
    }
    expect(new Set(GUIDE_TASKS.map((t) => t.id)).size).toBe(GUIDE_TASKS.length);
  });

  it('are found by what they say or the setting’s own name', () => {
    expect(searchTasks('dark').map((t) => t.id)).toEqual(['look']);
    expect(searchTasks('zoom').map((t) => t.id)).toEqual(['look']);
    expect(searchTasks('forget').map((t) => t.id)).toEqual(['memory']);
    expect(searchTasks('').length).toBe(GUIDE_TASKS.length);
  });
});
