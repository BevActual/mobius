import { call } from './calls';
import type { ForesightBridge } from '@mobius/shared';

export function foresightCalls(): ForesightBridge {
  return {
    foresight: {
      ask: (request) => call('foresight', 'ask', [request], () => ({ ok: false as const, error: 'Not available.' })),
      spent: () => call('foresight', 'spent', [], () => ({ usd: 0, todayUsd: 0, guessed: false })),
      prices: (models) => call('foresight', 'prices', [models], () => ({})),
      mail: (id) => call('foresight', 'mail', [id], () => ({ ok: false as const, message: 'Mail is not available.' })),
    },
  };
}
