import { describe, expect, it, vi } from 'vitest';
import { parseLiveBarPress } from '@mobius/shared';
import { liveBarView, liveSaying, quietBar } from './LiveBar';
import { asksToWatch, didAnything, endsWatching, shownItem } from './live-watch';
import { answersShown, discardShown, readShown } from '../mobius/shown-once';

describe('showing Mobius Live a job once', () => {
  it('starts only when they ask it to watch them', () => {
    for (const yes of ['Watch me do this', 'Okay, watch me do the Friday report', 'Hey Mobius, let me show you how I file receipts', 'Can you watch how I do this?', 'I’ll show you once', 'let me show you', 'Learn how I do the invoices']) expect(asksToWatch(yes), yes).toBe(true);
    for (const no of ['Watch this video and tell me what it says', 'Let me show you a picture of the garden', 'Did anyone watch me present?', 'Show me how to do a mail merge', 'watch the price of this', 'learn how it works', '']) expect(asksToWatch(no), no).toBe(false);
  });

  it('ends when they say so, and takes everything else as part of the job', () => {
    for (const done of ['That’s it', 'Okay, that’s it, thanks.', 'and that’s how I do it', 'I’m done', 'Done!', 'stop watching']) expect(endsWatching(done), done).toBe('done');
    for (const cancel of ['Never mind', 'cancel that', 'Forget it.', 'don’t keep this']) expect(endsWatching(cancel), cancel).toBe('cancel');
    for (const more of ['This number changes every week', 'When that’s done I save it', 'then stop at the last row', 'that’s it for the first page, now the second']) expect(endsWatching(more), more).toBe(null);
  });

  it('gives the steps in order, with where they were and what was said', () => {
    const did = [{ place: 'Said', what: 'Watch me do the Friday report' }, { place: 'till, "Shop"', what: 'Clicked button "Export"' }, { place: 'till, "Shop"', what: 'Pressed enter' }, { place: 'Mobius, Sheets', what: 'Typed "42" in "total"' }];
    const { text, kind } = shownItem(did);
    expect(kind).toBe('note');
    expect(text).toContain('1. The person said: "Watch me do the Friday report"\n2. Clicked button "Export" [till, "Shop"]\n3. Pressed enter\n4. Typed "42" in "total" [Mobius, Sheets]');
    expect(didAnything(did)).toBe(true);
    expect(didAnything(did.slice(0, 1))).toBe(false);
  });

  it('answers a card only when there is one', () => {
    expect(answersShown('keep it')).toBe(false);
  });

  it('keeps its card while other things are asked', async () => {
    const was = { conversation: 'c-1', name: 'friday-report', steps: ['Open the till'], files: ['skills/friday-report/SKILL.md'], turns: ['c-1:aaa'] };
    const lastTurn = vi.fn(async (): Promise<unknown> => ({ checkpoint: 'bbb', files: [] }));
    vi.stubGlobal('window', { mobius: { changes: { lastTurn } } });
    expect(await readShown('c-1', was)).toBe(was);
    lastTurn.mockRejectedValue(new Error('busy'));
    expect(await readShown('c-1', was)).toBe(was);
    vi.unstubAllGlobals();
  });

  it('discards what was written by the turns that wrote it, whatever was asked since', async () => {
    const undoTurnFile = vi.fn(async () => ({ ok: true as const }));
    const undoFiles = vi.fn(async () => ({ ok: true as const }));
    vi.stubGlobal('window', { mobius: { changes: { undoTurnFile, undoFiles } } });
    const file = 'skills/friday-report/SKILL.md';
    expect(await discardShown({ conversation: 'c-1', files: [file], turns: ['c-1:aaa', 'c-1:bbb'] })).toBe(true);
    expect(undoTurnFile.mock.calls).toEqual([['c-1', 'bbb', file, false], ['c-1', 'aaa', file, true]]);
    expect(undoFiles).not.toHaveBeenCalled();
    undoTurnFile.mockResolvedValue({ ok: false, error: 'That turn is not known.' } as never);
    expect(await discardShown({ conversation: 'c-1', files: [file], turns: ['c-1:aaa'] })).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('the Live bar while Mobius watches', () => {
  const quiet = { activity: null, speaking: false, control: null, countdown: null, canTakeOver: true, canHandBack: true };
  const live = { status: 'listening' as const, level: 0, heard: '', saying: '' };
  it('says so the whole time, whatever is said meanwhile, and never rests', () => {
    const start = liveBarView(live, { ...quiet, watching: { steps: 0, everywhere: true } });
    expect(liveSaying(start)).toMatchObject({ text: 'Watching you', hint: expect.stringContaining('That’s it') });
    const later = liveBarView({ ...live, status: 'hearing', heard: 'this changes' }, { ...quiet, watching: { steps: 3, everywhere: true } });
    expect(liveSaying(later, true)).toEqual({ text: 'Watching you', count: '3 steps' });
    expect(quietBar(start) || quietBar(later)).toBe(false);
    expect(parseLiveBarPress({ action: 'watchDone' })).toEqual({ action: 'watchDone' });
  });
  it('says when it can see only Mobius', () => {
    expect(liveSaying(liveBarView(live, { ...quiet, watching: { steps: 0, everywhere: false } }))).toMatchObject({ text: 'Watching you in Mobius', hint: expect.stringContaining('is off') });
  });
});
