import { describe, expect, it } from 'vitest';
import { freeModelLine, planName, setupOpens } from './setup-steps';

describe('setup', () => {
  const fresh = { loaded: true, setupDone: false };
  const none = { configured: false, baseUrl: '' };
  it('opens by itself only for someone new', () => {
    expect(setupOpens(fresh, none)).toBe(true);
    expect(setupOpens({ ...fresh, loaded: false }, none)).toBe(false);
    expect(setupOpens({ ...fresh, setupDone: true }, none)).toBe(false);
    expect(setupOpens(fresh, null)).toBe(false);
    expect(setupOpens(fresh, { configured: true, baseUrl: 'https://a.example/v1' })).toBe(false);
    // Chosen before, and not working now: that is the model choice in the panel, not a first run.
    expect(setupOpens(fresh, { configured: false, baseUrl: 'https://a.example/v1' })).toBe(false);
  });
  it('names a plan as people do', () => {
    expect(planName('Claude subscription')).toBe('Your Claude plan');
    expect(planName('Claude Code')).toBe('Your Claude plan');
    expect(planName('GitHub Copilot')).toBe('Your GitHub Copilot plan');
  });
  it('says how big the free model is only when it knows', () => {
    expect(freeModelLine(null)).not.toMatch(/download/i);
    expect(freeModelLine({ here: false, size: '5.4 GB' })).toMatch(/A 5\.4 GB download\.$/);
    expect(freeModelLine({ here: true, size: null })).toMatch(/Already downloaded\.$/);
  });
});
