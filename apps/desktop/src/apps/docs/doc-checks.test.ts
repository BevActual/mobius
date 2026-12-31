import { describe, expect, it } from 'vitest';
import { docChecks, withCheck } from './doc-checks';

const doc = '# Move\n\n- [ ] Book the **van**\n- [x] Tell [Priya](x.md)\n  1. [ ] Pack\n\n```\n- [ ] not one\n```\n- plain\n';
describe('a document’s checklist', () => {
  it('is every thing to tick, as plain words, and none in code', () => {
    expect(docChecks(doc)).toEqual([{ line: 2, text: 'Book the van', done: false }, { line: 3, text: 'Tell Priya', done: true }, { line: 4, text: 'Pack', done: false }]);
  });
  it('is ticked in the document, changing nothing else, also when lines came in above it', () => {
    const [van, priya] = docChecks(doc);
    expect(withCheck(doc, van!, true)).toBe(doc.replace('[ ] Book', '[x] Book'));
    expect(withCheck(doc, priya!, false)).toBe(doc.replace('[x] Tell', '[ ] Tell'));
    expect(withCheck(`New line\n\n${doc}`, van!, true)).toBe(`New line\n\n${doc.replace('[ ] Book', '[x] Book')}`);
    expect(withCheck('# Move\n', van!, true)).toBeNull();
  });
  it('ticks the nearest of two with the same words', () => {
    const two = '- [ ] Call\n- [ ] Pay\n- [ ] Call';
    expect(withCheck(two, docChecks(two)[2]!, true)).toBe('- [ ] Call\n- [ ] Pay\n- [x] Call');
  });
});
