import { expect, it } from 'vitest';
import { APP_CARDS } from '@mobius/shared';
import { APP_PARTS } from './KeepOnDesk';
import { placeOf } from '../../common/made/made-format';

it('every part an app’s card says the person can keep is drawn, and no other', () => {
  expect(Object.keys(APP_PARTS).sort()).toEqual(APP_CARDS.flatMap((c) => (c.shows ?? []).filter((s) => s.by).map((s) => `${c.id}/${s.id}`)).sort());
});
it('a kept part is of a file, whatever was chosen in it', () => {
  const of = (from: string, what: string) => placeOf({ title: 'T', shows: { from, of: what } });
  expect([of('sheets/cells', 'sheets/Move/Costs!A1:B4'), of('sheets/cells', 'sheets/Move/Costs!'), of('docs/list', 'docs/Work/We won!.md'), of('tasks/list', 'Launch')]).toEqual(['sheets/Move/Costs', 'sheets/Move/Costs', 'docs/Work/We won!.md', undefined]);
});
