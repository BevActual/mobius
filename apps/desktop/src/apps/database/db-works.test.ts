import { describe, expect, it } from 'vitest';
import type { DbColumn } from '@mobius/shared';
import { formulaIn, formulaOf, linksTo, nameFor, partsOf, prettySigns, saysOf, typedOf } from './db-works';
import { boardQuery, browseQuery, countQuery, FIRST_BROWSE, formColumns, laneValuesQuery, summaryQuery } from './db-view';
import { looksOf } from './db-look';

const names = ['Qty', 'Unit', 'Unit price', 'Max', 'Due'];

describe('a formula as typed', () => {
  it('finds the columns it names: the longest, in any case, whole words only', () => {
    expect(formulaOf('qty × unit price', names)).toBe('[Qty] × [Unit price]');
    expect(formulaOf('Unit * 2 + Units', names)).toBe('[Unit] * 2 + Units');
    expect(partsOf('Qty+1', names)).toEqual([{ text: 'Qty', column: 'Qty' }, { text: '+1' }]);
  });
  it('leaves words in quotes, functions and names already in brackets', () => {
    expect(formulaOf('IF(Due = "Qty", Max(Qty, 1), [unit])', names)).toBe('IF([Due] = "Qty", Max([Qty], 1), [Unit])');
    expect(formulaOf('"Qty', names)).toBe('"Qty');
    expect(formulaOf('[Gone] + Qty', names)).toBe('[Gone] + [Qty]');
  });
  it('comes back without brackets where it reads the same', () => {
    expect(typedOf('[Qty] * [Unit price]', names)).toBe('Qty * Unit price');
    expect(typedOf('[Gone] * [Qty]', names)).toBe('[Gone] * [Qty]');
    expect(prettySigns('Qty * 3 / 2')).toBe('Qty × 3 ÷ 2');
  });
  it('is found in what Mobius answers', () => {
    expect(formulaIn('```\n[Qty] * [Unit price]\n```')).toBe('[Qty] * [Unit price]');
    expect(formulaIn('Here it is:\n`=[Qty] * 2`')).toBe('[Qty] * 2');
    expect(formulaIn('I can’t say.\nSorry.')).toBeNull();
  });
});

const parts: DbColumn[] = [{ name: 'Part', type: 'TEXT' }, { name: 'Supplier', type: 'INTEGER', link: 'suppliers' }, { name: 'Cost', type: 'NUMERIC', works: { name: 'Cost', kind: 'work', formula: '[Qty] * 2', sql: '("parts"."Qty" * 2)' } }];

describe('columns that work themselves out', () => {
  it('say what they do, and are named after it', () => {
    expect(saysOf({ name: '', kind: 'add', how: 'sum', column: 'Cost', table: 'parts', link: 'Supplier', where: { column: 'Status', op: 'isNot', value: 'Received' } })).toBe('Add up Cost of the parts that link here, where Status is not Received');
    expect(nameFor({ name: '', kind: 'look', link: 'Supplier', column: 'Contact' }, ['contact'])).not.toBe('Contact');
    expect(nameFor({ name: '', kind: 'add', how: 'count', table: 'parts' }, [])).toBe('parts');
    expect(linksTo([{ name: 'parts', rows: 1, columns: parts }], 'suppliers')).toEqual([{ table: 'parts', link: 'Supplier' }]);
  });
  const table = { name: 'parts', columns: parts };
  const all = 'SELECT rowid AS "__mobius_rowid", "Part", "Supplier", ("parts"."Qty" * 2) AS "Cost" FROM "parts"';
  it('are read with the rows, so sorting, conditions and sums see them', () => {
    expect(browseQuery(table, ['Part', 'Supplier', 'Cost'], { ...FIRST_BROWSE, sort: { column: 'Cost', desc: true } }, true)).toBe(`SELECT * FROM (${all}) ORDER BY "Cost" DESC LIMIT 100 OFFSET 0`);
    expect(boardQuery(table, [], { ...FIRST_BROWSE, where: [{ column: 'Cost', op: 'gt', value: '9' }] })).toContain(`FROM (${all}) WHERE "Cost" > 9`);
    expect(summaryQuery(table, ['Cost'], FIRST_BROWSE, [{ column: 'Cost', summary: 'sum' }])).toContain('total("Cost") FROM (SELECT "Part"');
    expect(laneValuesQuery(table, 'Cost')).toContain('AS "Cost" FROM "parts")');
    expect(countQuery(table, ['Cost'], '')).toBe('SELECT count(*) FROM "parts"');
    expect(browseQuery({ name: 'parts', columns: parts.slice(0, 2) }, [], FIRST_BROWSE, true)).toBe(browseQuery('parts', [], FIRST_BROWSE, true));
  });
  it('are not in a form, and show no more places than it takes to read', () => {
    expect(formColumns(parts).map((c) => c.name)).toEqual(['Part', 'Supplier']);
    expect(looksOf(['Part', 'Supplier', 'Cost'], parts, [['a', 1, 3.333333]])[2]!.decimals).toBe(2);
    expect(looksOf(['Part', 'Supplier', 'Cost'], parts, [['a', 1, 0.033333]])[2]!.decimals).toBe(4);
  });
});
