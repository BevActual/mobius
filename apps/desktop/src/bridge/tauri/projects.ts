import { call, on } from './calls';
import type { ProjectsBridge } from '@mobius/shared';

export function projectsCalls(): ProjectsBridge {
  return {
    projects: {
      list: () => call('projects', 'list', [], () => []),
      growth: (paths) => call('projects', 'growth', [paths], () => ({ ok: false as const, message: 'Projects are not available.' })),
      create: (name) => call('projects', 'create', [name], () => ({ ok: false as const, message: 'Projects are not available.' })),
      rename: (id, name) => call('projects', 'rename', [id, name], () => ({ ok: false as const, message: 'Projects are not available.' })),
      setDetails: (id, details) => call('projects', 'setDetails', [id, details], () => ({ ok: false as const, message: 'Projects are not available.' })),
      addUpdate: (id, update) => call('projects', 'addUpdate', [id, update], () => ({ ok: false as const, message: 'Projects are not available.' })),
      editUpdate: (id, update, text) => call('projects', 'editUpdate', [id, update, text], () => ({ ok: false as const, message: 'Projects are not available.' })),
      removeUpdate: (id, update) => call('projects', 'removeUpdate', [id, update], () => ({ ok: false as const, message: 'Projects are not available.' })),
      addMilestone: (id, name, target) => call('projects', 'addMilestone', [id, name, target ?? ''], () => ({ ok: false as const, message: 'Projects are not available.' })),
      editMilestone: (id, milestone, change) => call('projects', 'editMilestone', [id, milestone, change], () => ({ ok: false as const, message: 'Projects are not available.' })),
      removeMilestone: (id, milestone) => call('projects', 'removeMilestone', [id, milestone], () => ({ ok: false as const, message: 'Projects are not available.' })),
      addLink: (id, title, url) => call('projects', 'addLink', [id, title, url], () => ({ ok: false as const, message: 'Projects are not available.' })),
      removeLink: (id, link) => call('projects', 'removeLink', [id, link], () => ({ ok: false as const, message: 'Projects are not available.' })),
      addItem: (id, app, ref, label) => call('projects', 'addItem', [id, app, ref, label], () => ({ ok: false as const, message: 'Projects are not available.' })),
      removeItem: (id, item) => call('projects', 'removeItem', [id, item], () => ({ ok: false as const, message: 'Projects are not available.' })),
      editItem: (id, item, ref, label) => call('projects', 'editItem', [id, item, ref, label], () => ({ ok: false as const, message: 'Projects are not available.' })),
      remove: (id) => call('projects', 'remove', [id], () => ({ ok: false as const, message: 'Projects are not available.' })),
      setRule: (id, app, level) => call('projects', 'setRule', [id, app, level], () => ({ ok: false as const, message: 'Projects are not available.' })),
      addSide: (id, parent, conversation, bot, botName, ask) => call('projects', 'addSide', [id, parent, conversation, bot, botName, ask], () => ({ ok: false as const, message: 'Projects are not available.' })),
      report: (conversation, text) => call('projects', 'report', [conversation, text], () => ({ ok: false as const, message: 'Projects are not available.' })),
      made: (id) => call('projects', 'made', [id], () => []),
      addThread: (id, conversation) => call('projects', 'addThread', [id, conversation], () => ({ ok: false as const, message: 'Projects are not available.' })),
      removeThread: (id, conversation) => call('projects', 'removeThread', [id, conversation], () => ({ ok: false as const, message: 'Projects are not available.' })),
      onChanged: (listener) => on<null>('mobius:projects-changed', () => listener()),
    },
  };
}
