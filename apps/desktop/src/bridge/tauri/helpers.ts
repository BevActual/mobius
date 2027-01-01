import { call, on } from './calls';
import type { HelpersBridge } from '@mobius/shared';

const NONE = () => ({ ok: false as const, message: 'This is not available.' });

export function helpersCalls(): HelpersBridge {
  return {
    helpers: {
      state: () => call('helpers', 'state', [], () => null),
      turn: (which, yes) => call('helpers', 'turn', [which, yes], NONE),
      find: (asked) => call('helpers', 'find', [asked], NONE),
      place: (id, group) => call('helpers', 'place', [id, group], NONE),
      forget: () => call('helpers', 'forget', [], NONE),
      onChange: (listener) => on<unknown>('mobius:helpers', () => listener()),
    },
  };
}
