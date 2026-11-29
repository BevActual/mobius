import { describe, expect, it } from 'vitest';
import { newEffect, newStack, parseSong, writeSong, type Song, type StackEffect, type Track } from './song-format';
import { canRandomize, deleteVariation, duplicateVariation, groupIntoStack, invertMap, launchVariation, overwriteVariation, randomizeMacros, renameMacro, renameVariation, showMacros, shownMacros, storeVariation, ungroupStack } from './studio-macros';

/** A stack with an EQ in its chain and macro 1 moving its low from -20 to 0. */
function stack(): StackEffect {
  const s = newStack('fx1');
  s.chains[0]!.fx = [newEffect('eq', 'fx1-1')];
  s.macros[0]!.maps = [{ target: 'fx:fx1-1:low', min: -20, max: 0 }];
  s.macros[1]!.maps = [{ target: 'fx:fx1-1:high', min: 0, max: 6 }];
  return s;
}

describe('stack macros', () => {
  it('show 1 to 16, adding macros past the eight a stack starts with and keeping hidden ones', () => {
    const s = stack();
    expect(shownMacros(s)).toBe(8);
    showMacros(s, 3);
    expect([shownMacros(s), s.macros.length]).toEqual([3, 8]);
    showMacros(s, 12);
    expect([shownMacros(s), s.macros.length]).toEqual([12, 12]);
    showMacros(s, 40);
    expect(shownMacros(s)).toBe(16);
    showMacros(s, 0);
    expect(shownMacros(s)).toBe(1);
  });

  it('Rand moves only mapped macros not left out of it', () => {
    const s = stack();
    s.macros[1]!.noRand = true;
    expect(randomizeMacros(s, () => 0.75)).toBe(1);
    expect(s.macros.map((m) => m.value).slice(0, 3)).toEqual([0.75, 0, 0]);
    s.macros[0]!.noRand = true;
    expect(canRandomize(s)).toBe(false);
    expect(canRandomize(newStack('fx9'))).toBe(false);
  });

  it('keep variations to launch, overwrite, rename, duplicate and delete, leaving out the macros excluded', () => {
    const s = stack();
    s.macros[0]!.value = 0.2;
    expect(storeVariation(s)).toBe(0);
    s.macros[0]!.value = 0.9;
    s.macros[1]!.value = 0.5;
    expect(storeVariation(s)).toBe(1);
    expect(s.variations!.map((v) => v.name)).toEqual(['Variation 1', 'Variation 2']);
    // Macro 2 is left out of variations: launching Variation 1 keeps it at 0.5.
    s.macros[1]!.noVary = true;
    launchVariation(s, 0);
    expect([s.macros[0]!.value, s.macros[1]!.value]).toEqual([0.2, 0.5]);
    s.macros[0]!.value = 0.4;
    overwriteVariation(s, 0);
    expect(s.variations![0]!.values[0]).toBe(0.4);
    renameVariation(s, 0, '  Chorus  ');
    renameVariation(s, 1, '   ');
    duplicateVariation(s, 0);
    expect(s.variations!.map((v) => v.name)).toEqual(['Chorus', 'Chorus copy', 'Variation 2']);
    deleteVariation(s, 1);
    deleteVariation(s, 0);
    deleteVariation(s, 0);
    expect(s.variations).toBeUndefined();
    // A new one after deletions doesn't repeat a name still there.
    storeVariation(s);
    storeVariation(s);
    deleteVariation(s, 0);
    storeVariation(s);
    expect(s.variations!.map((v) => v.name)).toEqual(['Variation 2', 'Variation 3']);
  });

  it('invert a mapping’s range and rename a macro, back to Macro N when emptied', () => {
    const s = stack();
    invertMap(s, 0, 0);
    expect(s.macros[0]!.maps[0]).toMatchObject({ min: 0, max: -20 });
    renameMacro(s, 0, 'Tone');
    expect(s.macros[0]!.name).toBe('Tone');
    renameMacro(s, 0, '');
    expect(s.macros[0]!.name).toBeUndefined();
  });

  it('survive saving and reading back', () => {
    const s = stack();
    showMacros(s, 10);
    s.macros[0]!.noRand = true;
    s.macros[2]!.noVary = true;
    s.macros[0]!.value = 0.3;
    storeVariation(s);
    renameVariation(s, 0, 'Verse');
    const track: Track = { id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [], fx: [s] };
    const song: Song = { version: 2, tempo: 120, key: 'C major', bars: 4, tracks: [track] };
    const back = parseSong(writeSong(song));
    if (!('song' in back)) throw new Error(back.error);
    const read = back.song.tracks[0]!.fx![0] as StackEffect;
    expect(read.shown).toBe(10);
    expect(read.macros.length).toBe(10);
    expect([read.macros[0]!.noRand, read.macros[2]!.noVary]).toEqual([true, true]);
    expect(read.variations).toEqual([{ name: 'Verse', values: [0.3, 0, 0, 0, 0, 0, 0, 0, 0, 0] }]);
  });
});

describe('grouping devices', () => {
  it('puts an effect in a stack of its own in its place, and ungroups a stack of one chain', () => {
    const owner = { fx: [newEffect('eq', 'fx1'), newEffect('delay', 'fx2'), newEffect('reverb', 'fx3')] };
    const id = groupIntoStack(owner, 'fx2');
    expect(id).toBe('fx4');
    expect(owner.fx.map((e) => e.kind)).toEqual(['eq', 'stack', 'reverb']);
    const s = owner.fx[1] as StackEffect;
    expect(s.chains[0]!.fx.map((e) => e.id)).toEqual(['fx2']);
    // A stack isn't grouped again.
    expect(groupIntoStack(owner, id!)).toBeNull();
    expect(groupIntoStack(owner, 'nothing')).toBeNull();
    // Ungrouped, each mapped setting stays where its macro put it.
    s.macros[0]!.maps = [{ target: 'fx:fx2:feedback', min: 0, max: 0.8 }];
    s.macros[0]!.value = 0.5;
    expect(ungroupStack(owner, id!)).toBe(true);
    expect(owner.fx.map((e) => e.id)).toEqual(['fx1', 'fx2', 'fx3']);
    expect((owner.fx[1] as unknown as { feedback: number }).feedback).toBe(0.4);
  });

  it('leaves a stack of several chains, or an effect that isn’t a stack, as it is', () => {
    const s = newStack('fx1');
    s.chains.push({ fx: [] });
    const owner = { fx: [s, newEffect('eq', 'fx2')] };
    expect(ungroupStack(owner, 'fx1')).toBe(false);
    expect(ungroupStack(owner, 'fx2')).toBe(false);
    expect(owner.fx).toHaveLength(2);
  });
});
