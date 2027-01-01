import { call, on } from './calls';
import type { LabBridge, NotesChange } from '@mobius/shared';

const NONE = () => ({ ok: false as const, message: 'Lab is not available.' });

export function labCalls(): LabBridge {
  return {
    lab: {
      model: () => call('lab', 'model', [], () => ({ name: 'Qwen3 0.6B', size: 1_514_723_708, state: 'missing' as const })),
      getModel: () => call('lab', 'getModel', [], NONE),
      stopGetting: () => call('lab', 'stopGetting', [], NONE),
      removeModel: () => call('lab', 'removeModel', [], NONE),
      onModel: (listener) => on<unknown>('mobius:lab-model', () => listener()),
      testMails: () => call('lab', 'testMails', [], () => []),
      test: () => call('lab', 'test', [], () => null),
      startTest: (page, models) => call('lab', 'startTest', [page, models], NONE),
      stopTest: () => call('lab', 'stopTest', [], NONE),
      copies: (id) => call('lab', 'copies', [id], NONE),
      makeCopy: (id, bits) => call('lab', 'makeCopy', [id, bits], NONE),
      copying: () => call('lab', 'copying', [], () => null),
      stopCopy: () => call('lab', 'stopCopy', [], NONE),
      onTest: (listener) => on<unknown>('mobius:lab-test', () => listener()),
      ask: (question) => call('lab', 'ask', [question], NONE),
      list: () => call('lab', 'list', [], () => []),
      read: (path) => call('lab', 'read', [path], NONE),
      save: (path, content, base) => call('lab', 'save', [path, content, base], NONE),
      createNotebook: (name) => call('lab', 'createNotebook', [name], NONE),
      createPage: (notebook, title) => call('lab', 'createPage', [notebook, title], NONE),
      remove: (path) => call('lab', 'remove', [path], NONE),
      search: (query) => call('lab', 'search', [query], () => []),
      onChanged: (listener) => on<NotesChange>('mobius:lab-changed', listener),
    },
  };
}
