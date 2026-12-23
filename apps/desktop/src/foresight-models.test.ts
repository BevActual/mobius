import { describe, expect, it } from 'vitest';
import type { ModelGroup } from '@mobius/shared';
import { foresightModels, nameOf, usualOf } from './foresight-models';

const group = (kind: ModelGroup['kind'], id: string, name: string, models: string[], active = false): ModelGroup => ({ kind, id, name, active, models: models.map((m) => ({ id: m, label: m })), error: null });
const OPENROUTER = group('provider', 'openrouter', 'OpenRouter', ['anthropic/claude-haiku-5.5', 'google/gemini-3-flash', 'openai/gpt-5.4', 'openai/gpt-5.4-mini', 'openai/gpt-4o-mini', 'openai/gpt-5.4-mini-search-preview', 'mistralai/mistral-large'], true);
const HERE = group('local', 'local', 'This computer', ['qwen3-8b']);
const shown = (m: ReturnType<typeof foresightModels>) => m.choices.map((c) => [c.id, c.label, c.cost, c.look, c.write]);

describe('the models Foresight can use', () => {
  it('starts from the service the person chats with, whoever makes the model, at its real price', () => {
    const prices = { 'openrouter|openai/gpt-5.4-mini': { input: 0.5, output: 3 }, 'openrouter|openai/gpt-5.4': { input: 2, output: 10 } };
    const got = foresightModels({ current: 'openai/gpt-5.4', groups: [OPENROUTER, HERE] }, prices);
    expect(shown(got)).toEqual([
      ['here', 'On this computer, Qwen3 8b', 'Free', 'local|qwen3-8b', ''],
      ['small', 'GPT-5.4 Mini', 'About $3 a month', 'openrouter|openai/gpt-5.4-mini', ''],
      ['pair', 'GPT-5.4 Mini reads, GPT-5.4 writes', 'About $8 a month', 'openrouter|openai/gpt-5.4-mini', 'openrouter|openai/gpt-5.4'],
    ]);
    expect(usualOf(got.choices)?.id).toBe('small');
  });
  it('says a plan already paid for costs nothing more, and does not guess a price it does not know', () => {
    const plan = group('subscription', 'chatgpt', 'ChatGPT subscription', ['gpt-5.5', 'gpt-5.4-mini'], true);
    expect(shown(foresightModels({ current: 'gpt-5.5', groups: [plan] })).map((c) => c[2])).toEqual(['Part of your ChatGPT subscription', 'Part of your ChatGPT subscription']);
    expect(foresightModels({ current: 'openai/gpt-5.4', groups: [OPENROUTER] }).choices[0]!.cost).toBe('Cost depends on its price');
  });
  it('uses the chat model alone without a small one, on any service or the person’s own server', () => {
    const own = group('server', 'server', 'This server', ['my-model'], true);
    expect(shown(foresightModels({ current: 'my-model', groups: [own] }))).toEqual([['chat', 'My Model', 'Cost depends on its price', 'server|my-model', '']]);
    expect(foresightModels({ current: 'mistralai/mistral-large', groups: [OPENROUTER] }).choices.map((c) => c.id)).toEqual(['chat']);
  });
  it('takes the person’s own quick model as the small one, and any two they pick by hand', () => {
    const models = foresightModels({ current: 'openai/gpt-5.4', groups: [OPENROUTER, HERE] }, {}, 'openrouter|google/gemini-3-flash');
    expect(models.choices[1]!.look).toBe('openrouter|google/gemini-3-flash');
    expect(models.chosen({ foresightModel: 'local|qwen3-8b', foresightWriter: 'openrouter|anthropic/claude-haiku-5.5' })).toMatchObject({ id: 'own', label: 'Qwen3 8b reads, Claude Haiku 5.5 writes' });
    expect(models.chosen({ foresightModel: 'local|qwen3-8b', foresightWriter: '' })?.id).toBe('here');
    expect(models.chosen({ foresightModel: '', foresightWriter: '' })).toBeNull();
  });
  it('has nothing to offer without a model, nor with an agent that can’t be asked a question', () => {
    expect(foresightModels({ current: 'x', groups: [group('subscription', 'antigravity', 'Google Antigravity', ['x'], true)] }).choices).toEqual([]);
  });
  it('writes a gateway’s model as words', () => {
    expect(['claude-haiku-4-5-20251001', 'z-ai/glm-5', 'Qwen3 8B', 'gemini-3.1-flash'].map(nameOf)).toEqual(['Claude Haiku 4.5', 'GLM-5', 'Qwen3 8B', 'Gemini 3.1 Flash']);
  });
});
