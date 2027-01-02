import { coalesced } from '../coalesce';
import { toListeningWav } from '../wav';
import { MAIN, NO_AGENT, call, on, refused, toBase64 } from './calls';
import type { AgentBridge, AgentNotification, AgentSettings, BotsState, NotesChange } from '@mobius/shared';

export function agentCalls(): AgentBridge {
  // What the last turn changed: asked by every app on screen at once as a turn ends, so they share calls.
  const lastTurn = coalesced((conversation: string) => call('changes', 'lastTurn', [conversation], () => ({ checkpoint: null, files: [] })));
  // So are a turn's steps and the list of turns (the panel's step Undo, every review bar's ask, the review strip): each
  // read snapshots the workspace under the host's checkpoint lock, so a pile of them held the next turn's own checkpoint
  // back for 13 s on a slow runner (music.spec's demo ask, docs/developers/testing.md).
  const steps = coalesced((conversation: string) => call('changes', 'steps', [conversation], () => ({ ok: true as const, steps: [] })));
  const turns = coalesced((conversation: string) => call('changes', 'turns', [conversation], () => ({ ok: true as const, turns: [] })));
  return {
    changes: {
      lastTurn,
      undo: (conversation) => call('changes', 'undo', [conversation], () => refused),
      undoFile: (conversation, path) => call('changes', 'undoFile', [conversation, path], () => refused),
      undoFiles: (conversation, paths) => call('changes', 'undoFiles', [conversation, paths], () => refused),
      steps,
      undoStep: (conversation, callId, tool, nth) => call('changes', 'undoStep', [conversation, callId, tool, nth], () => refused),
      before: (conversation, path) => call('changes', 'before', [conversation, path], () => refused),
      after: (conversation, path) => call('changes', 'after', [conversation, path], () => refused),
      database: (conversation, path) => call('changes', 'database', [conversation, path], () => refused),
      turns,
      turnBefore: (conversation, start, path) => call('changes', 'turnBefore', [conversation, start, path], () => refused),
      undoTurnFile: (conversation, start, path, force) => call('changes', 'undoTurnFile', [conversation, start, path, force === true], () => refused),
      rewindPreview: (conversation, start) => call('changes', 'rewindPreview', [conversation, start], () => refused),
      rewind: (conversation, start) => call('changes', 'rewind', [conversation, start], () => refused),
      undoRewind: (conversation, undo) => call('changes', 'undoRewind', [conversation, undo], () => refused),
      kept: (conversation, start, folder) => call('changes', 'kept', [conversation, start, folder ?? ''], () => refused),
      keptTurns: () => call('changes', 'keptTurns', [], () => refused),
      onKept: (listener) => on('mobius:kept', listener),
      waiting: (since = 0) => call('changes', 'waiting', [since], () => refused),
    },
    schedules: {
      list: () => call('schedules', 'list', [], () => []),
      add: (draft) => call('schedules', 'add', [draft], () => refused),
      update: (id, draft) => call('schedules', 'update', [id, draft], () => refused),
      remove: (id) => call('schedules', 'remove', [id], () => null).then(() => undefined),
      runNow: (id) => call('schedules', 'runNow', [id], () => refused),
      onChange: (listener) => on<null>('mobius:schedules-changed', () => listener()),
    },
    watches: {
      list: () => call('watches', 'list', [], () => ({ watches: [], told: [] })),
      add: (watch) => call('watches', 'add', [watch], () => refused),
      set: (id, change) => call('watches', 'set', [id, change], () => refused),
      remove: (id) => call('watches', 'remove', [id], () => refused),
      putBack: (was) => call('watches', 'putBack', [was], () => refused),
      read: (id) => call('watches', 'read', [id], () => null),
      look: (id) => call('watches', 'look', [id], () => refused),
      file: (id) => call('watches', 'file', [id], () => refused),
      show: (id) => call('watches', 'show', [id], () => refused),
      onChange: (listener) => on<null>('mobius:watches-changed', () => listener()),
    },
    memory: {
      list: () => call<string[]>('memory', 'list', [], () => []),
      items: () => call('memory', 'items', [], () => []),
      add: (text, category) => call('memory', 'add', [text, category], () => refused),
      edit: (old, text, category) => call('memory', 'edit', [old, text, category], () => refused),
      forget: (text) => call('memory', 'forget', [text], () => refused),
      keep: (text, on) => call('memory', 'keep', [text, on], () => refused),
      restore: (text, category, source) => call('memory', 'restore', [text, category, source], () => refused),
      learn: (text, category, source) => call('memory', 'learn', [text, category, source], () => refused),
      onChange: (listener) => on<null>('mobius:memory-changed', () => listener()),
    },
    agent: {
      send: (conversation, text, context, options) => call('agent', 'send', options && (options.plan || options.ask || options.quick || options.live || options.mode || options.app || (options.images && options.images.length > 0) || (options.reads && options.reads.length > 0) || options.finish || (options.tools && options.tools.length > 0) || options.runEverything || options.way) ? [conversation, text, context ?? null, options] : [conversation, text, context ?? null], () => refused),
      models: () => call('agent', 'models', [], () => refused),
      setOnlyHere: (on) => call('agent', 'setOnlyHere', [on], () => refused),
      setModel: (model) => call('agent', 'setModel', [model], () => refused),
      // Listening on this computer takes a 16 kHz WAV: when the host asks for one, the recording is converted and sent again.
      transcribe: async (audio, mime) => {
        const first = await call('agent', 'transcribe', [toBase64(audio), mime], () => refused);
        if (first.ok || !(first as { wav?: boolean }).wav) return first;
        const wav = await toListeningWav(audio).catch(() => null);
        if (!wav) return { ok: false as const, error: 'Mobius could not read the recording to listen to it.' };
        return call('agent', 'transcribe', [toBase64(wav), 'audio/wav'], () => refused);
      },
      cancel: (conversation) => call('agent', 'cancel', [conversation], () => undefined).then(() => undefined),
      takeOver: (conversation) => call('agent', 'takeOver', [conversation], () => ({ ok: false as const, error: 'Not available.' })),
      steer: (conversation, text) => call('agent', 'steer', [conversation, text], () => ({ ok: false as const, error: 'Not available.' })),
      handBack: (conversation, note) => call('agent', 'handBack', note ? [conversation, note] : [conversation], () => ({ ok: false as const, error: 'Not available.' })),
      control: (conversation) => call('agent', 'control', [conversation], () => ({ theirs: false })),
      history: (conversation) => call('agent', 'history', [conversation], () => []),
      waiting: (conversation) => call('agent', 'waiting', [conversation], () => []),
      question: (conversation) => call('agent', 'question', [conversation], () => null),
      answer: (conversation, callId, text) => call('agent', 'answer', [conversation, callId, text], () => ({ ok: false as const, error: 'The answer could not be sent.' })),
      conversations: () => call('agent', 'conversations', [], () => []),
      archive: (conversation, archived) => call('agent', 'archive', [conversation, archived], () => []),
      savedServers: () => call('agent', 'savedServers', [], () => []),
      saveServer: (name) => call('agent', 'saveServer', [name], () => refused),
      useServer: (id) => call('agent', 'useServer', [id], () => refused),
      removeServer: (id) => call('agent', 'removeServer', [id], () => refused),
      archived: () => call('agent', 'archived', [], () => []),
      deleteConversation: (conversation) => call('agent', 'deleteConversation', [conversation], () => refused),
      rewind: (conversation) => call('agent', 'rewind', [conversation], () => refused),
      grants: () => call('agent', 'grants', [], () => []),
      revokeGrant: (id) => call('agent', 'revokeGrant', [id], () => refused),
      activity: (limit) => call('agent', 'activity', [limit ?? 50], () => []),
      resolve: (requestId, approve, duration) => call('agent', 'resolve', [requestId, approve, duration], () => refused),
      getSettings: () => call('agent', 'getSettings', [], () => NO_AGENT),
      configure: (settings) => call('agent', 'configure', [settings], () => refused),
      onNotification: (listener) => on<AgentNotification>('mobius:agent-notification', listener),
      onSettings: (listener) => on<AgentSettings>('mobius:agent-settings', listener, () => call('agent', 'getSettings', [], () => NO_AGENT)),
    },
    comments: {
      list: (app, doc) => call('comments', 'list', [app, doc], () => []),
      all: (app) => call('comments', 'all', [app], () => []),
      set: (app, doc, threads) => call('comments', 'set', [app, doc, threads], () => ({ ok: false as const, message: 'Comments are not available.' })),
      onChanged: (listener) => on<{ app?: string } | null>('mobius:comments-changed', (p) => listener(p?.app ?? '')),
    },
    share: {
      status: () => call('share', 'status', [], () => ({ enabled: false, allowChanges: false, port: 0, running: false, url: null, problem: 'Not available.' })),
      set: (change) => call('share', 'set', [change], () => ({ ok: false as const, error: 'Not available.' })),
      token: () => call('share', 'token', [], () => null),
      renewToken: () => call('share', 'renewToken', [], () => ({ ok: false as const, error: 'Not available.' })),
    },
    skills: {
      list: () => call('skills', 'list', [], () => []),
      read: (name) => call('skills', 'read', [name], () => ({ ok: false as const, message: 'Skills is not available.' })),
      save: (name, text, base) => call('skills', 'save', [name, text, base], () => ({ ok: false as const, message: 'Skills is not available.' })),
      create: (title, description) => call('skills', 'create', [title, description], () => ({ ok: false as const, message: 'Skills is not available.' })),
      install: (text) => call('skills', 'install', [text], () => ({ ok: false as const, message: 'Skills is not available.' })),
      restore: (name, version) => call('skills', 'restore', [name, version], () => ({ ok: false as const, message: 'Skills is not available.' })),
      remove: (name) => call('skills', 'remove', [name], () => ({ ok: false as const, message: 'Skills is not available.' })),
      found: () => call('skills', 'found', [], () => []),
      bringIn: (from, folder) => call('skills', 'bringIn', [from, folder], () => ({ ok: false as const, message: 'Skills is not available.' })),
      fromRepo: (repo) => call('skills', 'fromRepo', [repo], () => ({ ok: false as const, message: 'Skills is not available.' })),
      bringInRepo: (repo, ref, folder) => call('skills', 'bringInRepo', [repo, ref, folder], () => ({ ok: false as const, message: 'Skills is not available.' })),
      onChanged: (listener) => on<{ name: string | null; by: string }>('mobius:skills-changed', listener),
    },
    notices: {
      remind: (title, body, app, open) => call('notices', 'remind', [title, body, app ?? 'calendar', open ?? null], () => ({ ok: true as const, shown: false })),
      onOpen: (listener) => on<object>('mobius:open-notice', listener),
    },
    research: {
      list: () => call('research', 'list', [], () => []),
      read: (path) => call('research', 'read', [path], () => ({ ok: false as const, message: 'Research is not available.' })),
      save: (path, content, base) => call('research', 'save', [path, content, base], () => ({ ok: false as const, message: 'Research is not available.' })),
      createNotebook: (name) => call('research', 'createNotebook', [name], () => ({ ok: false as const, message: 'Research is not available.' })),
      createPage: (notebook, title) => call('research', 'createPage', [notebook, title], () => ({ ok: false as const, message: 'Research is not available.' })),
      remove: (path) => call('research', 'remove', [path], () => ({ ok: false as const, message: 'Research is not available.' })),
      search: (query) => call('research', 'search', [query], () => []),
      onChanged: (listener) => on<NotesChange>('mobius:research-changed', listener),
    },
    bots: {
      get: () => call('bots', 'get', [], () => ({ bots: [MAIN] })),
      create: (draft) => call('bots', 'create', [draft], () => refused),
      update: (id, draft) => call('bots', 'update', [{ id, draft }], () => refused),
      move: (id, direction) => call('bots', 'move', [{ id, direction }], () => refused),
      remove: (id) => call('bots', 'remove', [id], () => refused),
      onChange: (listener) => on<BotsState>('mobius:bots-changed', listener, () => call('bots', 'get', [], () => ({ bots: [MAIN] }))),
      onStarted: (listener) => on<{ conversation: string; title: string; bot: string }>('mobius:agent-started', listener),
    },
    context: { page: () => call('context', 'page', [], () => refused), file: () => call('context', 'file', [], () => refused), selection: () => call('context', 'selection', [], () => refused) },
  };
}
