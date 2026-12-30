import { describe, expect, it } from 'vitest';
import { followed, moved } from './space-follow';

const item = (id: string, app: string, path: string, label: string) => ({ id, app, ref: JSON.stringify({ app, path, title: label }), label });

describe('a space’s things follow their documents', () => {
  it('take a new title, a move and a folder renamed, and leave what is unchanged or not listed', () => {
    const items = [
      item('a', 'docs', 'Work/Offsite plan.md', 'Offsite plan'),
      item('b', 'docs', 'Work/Budget notes.md', 'Budget notes'),
      item('c', 'docs', 'Old/Venue.md', 'Venue'),
      item('d', 'docs', 'Work/Gone.md', 'Gone'),
      item('e', 'notes', 'Work/Offsite plan.md', 'Offsite plan'),
    ];
    const pages = [
      { path: 'Work/Offsite plan.md', title: 'Lisbon offsite plan' },
      { path: 'Work/Budget notes.md', title: 'Budget notes' },
      { path: 'Trips/Venue.md', title: 'Venue' },
    ];
    expect(followed(items, 'docs', pages)).toEqual([
      { id: 'a', ref: JSON.stringify({ app: 'docs', path: 'Work/Offsite plan.md', title: 'Lisbon offsite plan' }), label: 'Lisbon offsite plan' },
    ]);
    expect(moved(items, [{ from: 'docs/Old', to: 'docs/Trips' }])).toEqual([
      { id: 'c', ref: JSON.stringify({ app: 'docs', path: 'Trips/Venue.md', title: 'Venue' }), label: 'Venue' },
    ]);
    // Two moves one after the other, and a workbook, which has a name and no path.
    const more = [item('b', 'docs', 'Work/Budget notes.md', 'Budget notes'), { id: 's', app: 'sheets', ref: JSON.stringify({ app: 'sheets', workbook: 'Costs' }), label: 'Costs' }];
    expect(moved(more, [{ from: 'docs/Work/Budget notes.md', to: 'docs/Money/Budget notes.md' }, { from: 'docs/Money', to: 'docs/Funds' }, { from: 'sheets/Costs', to: 'sheets/Spending' }]).map((i) => i.ref))
      .toEqual([JSON.stringify({ app: 'docs', path: 'Funds/Budget notes.md', title: 'Budget notes' }), JSON.stringify({ app: 'sheets', workbook: 'Spending' })]);
  });
});
