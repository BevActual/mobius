import { describe, expect, it } from 'vitest';
import { followed } from './space-follow';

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
    const got = followed(items, 'docs', pages, [{ from: 'Old', to: 'Trips' }]);
    expect(got).toEqual([
      { id: 'a', ref: JSON.stringify({ app: 'docs', path: 'Work/Offsite plan.md', title: 'Lisbon offsite plan' }), label: 'Lisbon offsite plan' },
      { id: 'c', ref: JSON.stringify({ app: 'docs', path: 'Trips/Venue.md', title: 'Venue' }), label: 'Venue' },
    ]);
    // A page moved on its own, before it is listed at its new place, keeps its name.
    expect(followed([item('b', 'docs', 'Work/Budget notes.md', 'Budget notes')], 'docs', [], [{ from: 'Work/Budget notes.md', to: 'Money/Budget notes.md' }]))
      .toEqual([{ id: 'b', ref: JSON.stringify({ app: 'docs', path: 'Money/Budget notes.md', title: 'Budget notes' }), label: 'Budget notes' }]);
  });
});
