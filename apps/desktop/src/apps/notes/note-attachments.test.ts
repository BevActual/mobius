import { describe, expect, it } from 'vitest';
import { attachmentsIn } from './NoteAttachments';

describe('a note’s attachments', () => {
  it('are the pictures and files kept beside it, each once, not web links or other notes', () => {
    const md = '# Plan\n\n![cell](Plan%20files/cell.png)\n\n[report.pdf](Plan%20files/report.pdf) and [Budget](Budget.md) and [site](https://example.com)\n\n![cell again](Plan%20files/cell.png)\n\n![](<Plan files/map.jpg>)';
    expect(attachmentsIn(md, 'Work/Plan.md', 'Plan')).toEqual([
      { page: 'Work/Plan.md', title: 'Plan', ref: 'Plan%20files/cell.png', name: 'cell', image: true },
      { page: 'Work/Plan.md', title: 'Plan', ref: 'Plan%20files/report.pdf', name: 'report.pdf', image: false },
      { page: 'Work/Plan.md', title: 'Plan', ref: 'Plan files/map.jpg', name: 'map.jpg', image: true },
    ]);
  });
});
