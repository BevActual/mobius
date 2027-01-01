import { describe, expect, it } from 'vitest';
import { EFFECT_PARAMS, type EffectKind } from './song-format';
import { effectHelp } from './studio-help';

// Echo's and Beat Repeat's note values are chosen from lists, not knobs, so they have no sentence of their own here.
const CHOSEN = new Set(['echo:left', 'echo:right', 'beatrepeat:interval', 'beatrepeat:grid', 'pump:rate', 'beatshaper:rate', 'talkbox:time']);

describe('effectHelp', () => {
  it('has a sentence for every knob of every built-in effect', () => {
    const missing = (Object.keys(EFFECT_PARAMS) as EffectKind[]).flatMap((kind) => Object.keys(EFFECT_PARAMS[kind]).filter((k) => !CHOSEN.has(`${kind}:${k}`) && !effectHelp(kind, k)).map((k) => `${kind}:${k}`));
    expect(missing).toEqual([]);
  });
  it('says what an effect’s own setting does before the shared meaning', () => {
    expect(effectHelp('gate', 'threshold')).toMatch(/gate closes/);
    expect(effectHelp('compressor', 'threshold')).toMatch(/turning the sound down/);
    expect(effectHelp('reverb', 'mix')).toMatch(/dry sound/);
  });
});
