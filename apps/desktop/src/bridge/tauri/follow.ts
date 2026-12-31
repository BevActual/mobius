import { call } from './calls';
import type { FollowBridge } from '@mobius/shared';

const refused = () => ({ ok: false as const, message: 'That is not available here.' });

export function followCalls(): FollowBridge {
  return {
    follow: {
      find: (path, before, after) => call('follow', 'find', [path, before, after], refused),
      keep: (target, edited) => call('follow', 'keep', edited ? [target, edited.old, edited.words] : [target], refused),
      undo: (target) => call('follow', 'undo', [target], refused),
      look: (going) => call('follow', 'look', [going], refused),
      attach: (draft, path) => call('follow', 'attach', [draft, path], refused),
      source: (asked) => call('follow', 'source', [asked], refused),
      sources: (numbers) => call('follow', 'sources', [numbers], refused),
      repeatPlan: (path) => call('follow', 'repeatPlan', [path], refused),
      repeatTry: (path) => call('follow', 'repeatTry', [path], refused),
      repeatStop: () => call('follow', 'repeatStop', [], refused),
      repeatSave: (path, look, tried) => call('follow', 'repeatSave', [path, look, tried], refused),
      note: (draft) => call('follow', 'note', [draft], refused),
    },
  };
}
