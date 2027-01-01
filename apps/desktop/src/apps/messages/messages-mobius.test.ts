import { describe, expect, it } from 'vitest';
import { answers, asksMobius, type Asked } from './messages-mobius';

describe('@Mobius in a conversation', () => {
  it('is asked only by a message that starts with "@Mobius" and asks something, as the host reads it', () => {
    expect(asksMobius('@Mobius sum up this thread')).toBe(true);
    expect(asksMobius('  @mobius, what did we decide?')).toBe(true);
    expect(asksMobius('@MOBIUS: draft a reply')).toBe(true);
    expect(asksMobius('@Mobius\nlist the open questions')).toBe(true);
    expect(asksMobius('@Mobius')).toBe(false);
    expect(asksMobius('@Mobius   ')).toBe(false);
    expect(asksMobius('@Mobiusly')).toBe(false);
    expect(asksMobius('ask @Mobius later')).toBe(false);
    expect(asksMobius('é@Mobius x')).toBe(false);
  });

  it('is answered by Mobius’s message for its conversation, or any answer since it was asked before the host named one', () => {
    const asked: Asked = { account: 'a', channel: 'c', about: 'm1', answerIn: 'm1', conversation: 'conv-1', at: 1000 };
    expect(answers({ at: 2000, mobius: { conversation: 'conv-1' } }, asked)).toBe(true);
    expect(answers({ at: 2000, mobius: { conversation: 'conv-2' } }, asked)).toBe(false);
    expect(answers({ at: 2000 }, asked)).toBe(false);
    const unnamed = { ...asked, conversation: null };
    expect(answers({ at: 2000, mobius: { conversation: 'conv-2' } }, unnamed)).toBe(true);
    expect(answers({ at: 500, mobius: { conversation: 'conv-2' } }, unnamed)).toBe(false);
  });
});
