import { describe, expect, it } from 'vitest';
import type { ModelGroup } from '@mobius/shared';
import { chosenOf, foresightChoices, usualOf } from './foresight-models';

const group = (kind: ModelGroup['kind'], id: string, models: [string, string][], active = false): ModelGroup => ({ kind, id, name: id, active, models: models.map(([m, label]) => ({ id: m, label })), error: null });
const KEY = group('provider', 'anthropic', [['claude-haiku-4-5-20251001', 'Claude Haiku 4.5'], ['claude-haiku-5-5', 'Claude Haiku 5.5'], ['claude-opus-5-6', 'Claude Opus 5.6']]);
const PLAN = group('subscription', 'claude-code', [['haiku', 'Haiku 5.5'], ['sonnet', 'Sonnet 5.6']]);
const costs = (groups: ModelGroup[], current = '') => foresightChoices({ current, groups }).map((c) => [c.id, c.label, c.cost, c.look, c.write]);

describe('the models Foresight can use', () => {
  it('uses the newest of each the person has, with about what a month comes to', () => {
    expect(costs([KEY])).toEqual([
      ['here', 'On this computer', 'Free', '', ''],
      ['haiku', 'Claude Haiku 5.5', 'About $0.50 a month', 'anthropic|claude-haiku-5-5', ''],
      ['sonnet', 'Haiku looks, Claude Sonnet writes', 'About $7 a month', '', ''],
      ['opus', 'Haiku looks, Claude Opus 5.6 writes', 'About $15 a month', 'anthropic|claude-haiku-5-5', 'anthropic|claude-opus-5-6'],
    ]);
  });
  it('prefers a plan already paid for, and says so', () => {
    expect(costs([KEY, PLAN])[1]).toEqual(['haiku', 'Claude Haiku 5.5', 'Part of your Claude plan', 'claude-code|haiku', '']);
  });
  it('starts with the model the person chats with, or the one on this computer, without Claude', () => {
    const other = group('provider', 'openai', [['gpt-x', 'GPT X']], true), here = group('local', 'local', [['qwen3-8b', 'Qwen3 8B']]);
    expect(usualOf(foresightChoices({ current: 'gpt-x', groups: [other, here] }))?.look).toBe('openai|gpt-x');
    const list = foresightChoices({ current: '', groups: [here] });
    expect(usualOf(list)?.look).toBe('local|qwen3-8b');
    expect(chosenOf(list, { foresightModel: 'local|qwen3-8b', foresightWriter: '' })?.id).toBe('here');
    expect(usualOf(foresightChoices({ current: '', groups: [] }))).toBeNull();
  });
});
