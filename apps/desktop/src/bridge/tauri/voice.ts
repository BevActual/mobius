import { call, on } from './calls';
import type { DeviceVoiceStatus, MeetingEvent, VoiceBridge } from '@mobius/shared';

export function voiceCalls(): VoiceBridge {
  return {
    voice: {
      test: (job) => call('voice', 'test', [job], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      local: (job) => call('voice', 'local', [job], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      speak: (text) => call('voice', 'speak', [text], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      warm: () => call('voice', 'warm', [], () => ({ ok: true as const })),
      design: (description) => call('voice', 'design', [description], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      change: (asked, tune, speed) => call('voice', 'change', [asked, tune, speed], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      make: (description) => call('voice', 'make', [description], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      fromRecording: (wav) => call('voice', 'fromRecording', [wav], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      say: (text, voice, tune) => call('voice', 'say', [text, voice, tune], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      forget: (voice) => call('voice', 'forget', [voice], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      deviceStatus: (model) => call('voice', 'deviceStatus', model ? [model] : [], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      deviceSetup: (model) => call('voice', 'deviceSetup', model ? [model] : [], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      deviceRemove: (model) => call('voice', 'deviceRemove', model ? [model] : [], () => ({ ok: false as const, error: 'Voice is not available here.' })),
      onDevice: (listener) => on<DeviceVoiceStatus>('mobius:voice-device', listener),
    },
    meeting: {
      available: () => call('meeting', 'available', [], () => ({ ok: true as const, here: false })),
      start: (partSeconds) => call('meeting', 'start', partSeconds ? [partSeconds] : [], () => ({ ok: false as const, error: 'Not available.' })),
      stop: () => call('meeting', 'stop', [], () => ({ ok: false as const, error: 'Not available.' })),
      cancel: () => call('meeting', 'cancel', [], () => ({ ok: true as const })),
      transcribe: (index) => call('meeting', 'transcribe', [index], () => ({ ok: false as const, error: 'Not available.' })),
      onEvent: (listener) => on<MeetingEvent>('mobius:meeting', listener),
    },
  };
}
