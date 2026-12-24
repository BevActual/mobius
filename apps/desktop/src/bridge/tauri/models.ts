import { call, on, refused } from './calls';
import type { ModelsBridge, ModelsEvent } from '@mobius/shared';

export function modelsCalls(): ModelsBridge {
  return {
    models: {
      hardware: () => call('models', 'hardware', [], () => null),
      local: () => call('models', 'local', [], () => []),
      status: () => call('models', 'status', [], () => ({ binary: null, runtime: null })),
      discover: (query) => call('models', 'discover', [query], () => ({ ok: false, error: refused.error }) as never),
      download: (repo, file) => call('models', 'download', [repo, file], () => ({ ok: false, error: refused.error }) as never),
      cancelDownload: () => call('models', 'cancelDownload', [], () => undefined).then(() => undefined),
      start: (id, context) => call('models', 'start', [id, context ?? null], () => ({ ok: false, error: refused.error }) as never),
      stop: () => call('models', 'stop', [], () => ({ ok: false, error: refused.error }) as never),
      engine: () => call('models', 'engine', [], () => null),
      installEngine: () => call('models', 'installEngine', [], () => ({ ok: false as const, error: refused.error })),
      cancelEngine: () => call('models', 'cancelEngine', [], () => undefined).then(() => undefined),
      autostart: () => call('models', 'autostart', [], () => ({ enabled: false, modelId: null })),
      setAutostart: (on) => call('models', 'setAutostart', [on], () => ({ ok: false as const, error: refused.error })),
      onEvent: (listener) => on<ModelsEvent>('mobius:models-event', listener),
    },
    providers: {
      catalog: () => call('providers', 'catalog', [], () => ({ current: '', groups: [] })),
      accounts: () => call('providers', 'accounts', [], () => []),
      accountStatus: (id) => call('providers', 'accountStatus', [id], () => ({ installed: false, signedIn: false })),
      signIn: (id) => call('providers', 'signIn', [id], () => ({ ok: false as const, error: 'Sign-in is not available.' })),
      cancelSignIn: (id) => call('providers', 'cancelSignIn', [id], () => undefined).then(() => undefined),
      signOut: (id) => call('providers', 'signOut', [id], () => undefined).then(() => undefined),
      list: () => call('providers', 'list', [], () => []),
      setKey: (id, key, place) => call('providers', 'setKey', place === undefined ? [id, key] : [id, key, place], () => ({ ok: false as const, error: 'Providers are not available.' })),
      removeKey: (id) => call('providers', 'removeKey', [id], () => undefined),
      keySignIn: (id) => call('providers', 'keySignIn', [id], () => ({ ok: false as const, error: 'Sign-in is not available.' })),
      keySignInStatus: (id) => call('providers', 'keySignInStatus', [id], () => ({ pending: null, error: null })),
      cancelKeySignIn: (id) => call('providers', 'cancelKeySignIn', [id], () => undefined).then(() => undefined),
      models: (id) => call('providers', 'models', [id], () => ({ ok: false as const, error: 'Providers are not available.' })),
      use: (id, model) => call('providers', 'use', [id, model], () => ({ ok: false as const, error: 'Providers are not available.' })),
      useFallback: (id, model) => call('providers', 'useFallback', model === undefined ? [id] : [id, model], () => ({ ok: false as const, error: 'Providers are not available.' })),
      useQuick: (id, model) => call('providers', 'useQuick', model === undefined ? [id] : [id, model], () => ({ ok: false as const, error: 'Providers are not available.' })),
      imageModels: () => call('providers', 'imageModels', [], () => ({ choices: [], chosen: '' })),
      useImages: (id, model) => call('providers', 'useImages', model === undefined ? [id] : [id, model], () => ({ ok: false as const, error: 'Providers are not available.' })),
      hearingModels: () => call('providers', 'hearingModels', [], () => ({ choices: [], chosen: '' })),
      useHearing: (id, model, url) => call('providers', 'useHearing', [id, ...(model === undefined ? [] : [model]), ...(url === undefined ? [] : [url])], () => ({ ok: false as const, error: 'Providers are not available.' })),
      tryHearing: () => call('providers', 'tryHearing', [], () => ({ ok: false as const, error: 'Providers are not available.' })),
      onChanged: (listener) => on<null>('mobius:providers-changed', () => listener()),
    },
    usage: {
      query: (range) => call('usage', 'query', [range], () => []),
      clear: async () => { await call('usage', 'clear', [], () => null); },
      exportCsv: (csv) => call('usage', 'exportCsv', [csv], () => ({ ok: false as const, error: 'Export is not available here.' })),
      onChange: (listener) => on<unknown>('mobius:usage-changed', () => listener()),
    },
  };
}
