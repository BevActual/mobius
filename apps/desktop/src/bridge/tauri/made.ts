import type { MadeBridge } from '@mobius/shared';
import { call, on } from './calls';

export function madeCalls(): MadeBridge {
  return {
    made: {
      list: () => call('made', 'list', [], () => []),
      drop: (space, at) => call('made', 'drop', [space, at], () => ({ ok: false })),
      restore: (space, at, conversation, card) => call('made', 'restore', [space, at, conversation, card], () => ({ ok: false })),
      tick: (space, at, row, done) => call('made', 'tick', [space, at, row, done], () => ({ ok: false })),
      places: (places) => call('made', 'places', [places], () => [...places]),
      compared: (conversation, args) => call('made', 'compared', [conversation, args], () => null),
      readAgain: (conversation, args) => call('made', 'readAgain', [conversation, args], () => ({ ok: false })),
      onCompared: (listener) => on('mobius:compared-changed', listener),
      onChanged: (listener) => on('mobius:made-changed', listener),
    },
  };
}
