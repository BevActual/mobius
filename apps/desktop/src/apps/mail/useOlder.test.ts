import { describe, expect, it } from 'vitest';
import { IMPORTANT, type MailView } from './useMail';
import { olderBox } from './useOlder';

const box = (b: string, more = {}): MailView => ({ kind: 'box', box: b, category: 'all', ...more }) as MailView;

describe('where older mail is asked for', () => {
  it('goes on from the inbox, Sent, Done and Flagged, not from lists made only here', () => {
    expect([IMPORTANT, box('inbox'), box('sent'), box('archive'), box('flagged')].map((v) => olderBox(v, ''))).toEqual(['inbox', 'inbox', 'sent', 'archive', 'flagged']);
    expect([box('later'), box('trash'), box('inbox', { category: 'updates' }), box('inbox', { split: 'Work' }), { kind: 'drafts' } as MailView].map((v) => olderBox(v, ''))).toEqual([null, null, null, null, null]);
  });
  it('a search from a label or a split looks through all of the inbox', () => {
    expect([box('inbox', { category: 'updates' }), box('inbox', { split: 'Work' }), box('trash')].map((v) => olderBox(v, 'lamp'))).toEqual(['inbox', 'inbox', null]);
  });
});
