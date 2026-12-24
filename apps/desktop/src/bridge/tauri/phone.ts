import { call, on } from './calls';
import type { PhoneAsked, PhoneBridge } from '@mobius/shared';

const NOT_HERE = { ok: false as const, message: 'Phones can’t be connected here.' };

export function phoneCalls(): PhoneBridge {
  return {
    phone: {
      phones: () => call('phone', 'phones', [], () => []),
      invite: () => call('phone', 'invite', [], () => NOT_HERE),
      cancelInvite: () => call('phone', 'cancelInvite', [], () => ({ ok: true as const })),
      remove: (id) => call('phone', 'remove', [id], () => NOT_HERE),
      body: (id) => call('phone', 'body', [id], () => null),
      answer: (id, answer) => call('phone', 'answer', [id, answer], () => ({ ok: false })),
      tell: () => call('phone', 'tell', [], () => ({ ok: true as const })),
      onAsked: (listener) => on<PhoneAsked>('mobius:phone-asked', listener),
    },
  };
}
