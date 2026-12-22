import { describe, expect, it } from 'vitest';
import type { DeviceVoiceStatus } from '@mobius/shared';
import { liveNeeds } from './live-start';

const device = (state: DeviceVoiceStatus['state']): DeviceVoiceStatus => ({ state, model: 'moonshine', available: true, bytes: 1 });

describe('what Mobius Live needs before it can hear you', () => {
  it('nothing, once anything chosen can listen', () => {
    expect(liveNeeds({ listenWith: 'device', listenFallback: 'off' }, '', device('ready'))).toBe('nothing');
    expect(liveNeeds({ listenWith: 'chat', listenFallback: 'off' }, 'https://api.openai.com/v1', null)).toBe('nothing');
    expect(liveNeeds({ listenWith: 'elevenlabs', listenFallback: 'off' }, '', null)).toBe('nothing');
    expect(liveNeeds({ listenWith: 'chat', listenFallback: 'device' }, 'claude-code://plan', device('ready'))).toBe('nothing');
  });

  it('something to listen with, when the chat model can’t, the download is missing, or listening is off', () => {
    expect(liveNeeds({ listenWith: 'chat', listenFallback: 'off' }, 'claude-code://plan', null)).toBe('listening');
    expect(liveNeeds({ listenWith: 'device', listenFallback: 'off' }, '', device('absent'))).toBe('listening');
    expect(liveNeeds({ listenWith: 'device', listenFallback: 'off' }, '', device('downloading'))).toBe('listening');
    expect(liveNeeds({ listenWith: 'off', listenFallback: 'off' }, 'https://api.openai.com/v1', device('ready'))).toBe('listening');
  });
});
