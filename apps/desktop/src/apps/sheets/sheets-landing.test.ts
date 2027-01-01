import { beforeAll, expect, it, vi } from 'vitest';
import { landOnCells, takeCells } from './sheets-landing';

beforeAll(() => { vi.stubGlobal('window', new EventTarget()); });

it('gives the cells asked for once, to the sheet they are on, and not long after', () => {
  landOnCells('sheets/Trip/Costs!B2:C4', 0);
  expect(takeCells('Trip/Other', 1)).toBeNull();
  expect(takeCells('Trip/Costs', 1)).toBe('B2:C4');
  expect(takeCells('Trip/Costs', 1)).toBeNull();
  landOnCells('sheets/Trip/Costs!', 0);
  landOnCells('docs/Work/Won!.md', 0);
  expect(takeCells('Trip/Costs', 1)).toBeNull();
  landOnCells('sheets/Trip/Costs!A1', 0);
  expect(takeCells('Trip/Costs', 9000)).toBeNull();
});
