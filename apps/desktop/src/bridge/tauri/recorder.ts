import { call, on } from './calls';
import type { RecorderBarAction, RecorderBarView, RecorderBridge } from '@mobius/shared';

const missing = () => ({ ok: false as const, message: 'Recorder is not available.' });

export function recorderCalls(): RecorderBridge {
  return {
    recordings: {
      list: () => call('recordings', 'list', [], () => []),
      begin: (name, kind) => call('recordings', 'begin', [name, kind], missing),
      append: (name, track, at, piece) => call('recordings', 'append', [name, track, at, piece], missing),
      end: (name) => call('recordings', 'end', [name], missing),
      changeAbout: (name, change) => call('recordings', 'changeAbout', [name, change], missing),
      savePicture: (name, file, data) => call('recordings', 'savePicture', [name, file, data], missing),
      picture: (name, file) => call('recordings', 'picture', [name, file], () => null),
      rename: (name, to) => call('recordings', 'rename', [name, to], missing),
      wholeFilm: (film) => call('recordings', 'wholeFilm', [film], missing),
      toVideo: (name) => call('recordings', 'toVideo', [name], missing),
      readCut: (name) => call('recordings', 'readCut', [name], missing),
      saveCut: (name, text, base) => call('recordings', 'saveCut', [name, text, base], missing),
      saveExport: (name, file, data) => call('recordings', 'saveExport', [name, file, data], missing),
      showExports: (name) => call('recordings', 'showExports', [name], missing),
      showFolder: (name) => call('recordings', 'showFolder', [name], missing),
      peaks: (name, clip) => call('recordings', 'peaks', [name, clip], missing),
      spoken: (name, clip, from, to) => call('recordings', 'spoken', [name, clip, from, to], missing),
      writeDown: (name, clip, from, to) => call('recordings', 'writeDown', [name, clip, from, to], missing),
      doneListening: () => call('recordings', 'doneListening', [], () => ({ ok: true as const })),
      onChanged: (listener) => on<{ name: string | null; by: string }>('mobius:recordings-changed', listener),
    },
    recording: {
      sources: () => call('recording', 'sources', [], () => ({ ok: false as const, message: 'Recording a screen needs the Windows app for now.' })),
      allow: () => call('recording', 'allow', [], () => null).then(() => undefined),
      aside: () => call('recording', 'aside', [], () => null).then(() => undefined),
      begin: (source, aside, presses = true) => call('recording', 'begin', [source, aside, presses], () => null).then(() => undefined),
      push: (view) => call('recording', 'push', [view], () => null).then(() => undefined),
      end: () => call('recording', 'end', [], () => []),
      forward: () => call('recording', 'forward', [], () => null).then(() => undefined),
      pin: (name) => call('recording', 'pin', [name], () => ({ ok: false as const, message: 'Pinning a screenshot needs the Mobius app.' })),
      pinned: () => call<{ name: string; picture: string } | null>('recording', 'pinned', [], () => null),
      sizePin: (by) => call('recording', 'sizePin', [by], () => null).then(() => undefined),
      closePin: () => call('recording', 'closePin', [], () => null).then(() => undefined),
      last: () => call<RecorderBarView | null>('recording', 'last', [], () => null),
      act: (action) => call('recording', 'act', [action], () => null).then(() => undefined),
      onView: (listener) => on<RecorderBarView>('mobius:recorder-bar', listener),
      onAct: (listener) => on<RecorderBarAction>('mobius:recorder-bar-act', listener),
    },
  };
}
