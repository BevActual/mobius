import { call, on } from './calls';
import type { WaysBridge, WaysChanged } from '@mobius/shared';

const none = () => ({ ok: false as const, message: 'Trying another way is not available.' });

export function waysCalls(): WaysBridge {
  return {
    ways: {
      of: (space) => call('ways', 'of', [space], () => ({ ways: [], showing: null })),
      compare: (id) => call('ways', 'compare', [id], none),
      show: (id) => call('ways', 'show', [id], none),
      real: (path) => call('ways', 'real', [path], none),
      plan: (id) => call('ways', 'plan', [id], none),
      keep: (id, mine, tell) => call('ways', 'keep', [id, mine, tell ?? []], none),
      leave: (id) => call('ways', 'leave', [id], none),
      again: (id) => call('ways', 'again', [id], none),
      remove: (id) => call('ways', 'remove', [id], none),
      onChanged: (listener) => on<WaysChanged>('mobius:ways-changed', listener),
    },
  };
}
