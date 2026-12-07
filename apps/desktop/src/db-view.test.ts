import { describe, expect, it } from 'vitest';
import { addColumnSql, boardGroupFor, boardLanes, boardQuery, cleanName, condSql, dropColumnSql, freeName, newTableSql, renameColumnSql, summaryQuery, addRowSql, deleteRowSql, editText, restoreRowSql, sqlLiteral, typedValue, updateCellSql, browseQuery, columnDecimals, showCellIn, countQuery, FIRST_BROWSE, nextSort, pageLine, renameTableSql, sqlString, sheetToCsv, databaseNameFor, isReading, quoteIdent, showCell, tableNameFor, tableQuery, toCsv } from './db-view';

describe('database view', () => {
  it('quotes names and opens a table with its first rows', () => {
    expect(quoteIdent('my "table"')).toBe('"my ""table"""');
    expect(tableQuery('hotels')).toBe('SELECT * FROM "hotels" LIMIT 100;');
  });

  it('shows cells and copies rows as CSV', () => {
    expect(showCell(null)).toBe('NULL');
    expect(showCell(1 / 3)).toBe('0.333333');
    expect(showCell(42)).toBe('42');
    expect(showCell('x'.repeat(400)).length).toBe(301);
    expect(toCsv(['a', 'b'], [[1, 'x, y'], [null, 'say "hi"']])).toBe('a,b\n1,"x, y"\n,"say ""hi"""');
  });

  it('turns a sheet into CSV, leaving out the empty edges', () => {
    expect(sheetToCsv([['Name', 'Rooms', ''], ['Casa', '9', ''], ['', '', ''], ['', '', '']])).toBe('Name,Rooms\nCasa,9');
    expect(sheetToCsv([['', 'b'], ['1', '2']])).toBe('column_1,b\n1,2');
  });

  it('makes names from files and typing, and knows a statement that only reads', () => {
    expect(tableNameFor('Hotel prices (2026).csv')).toBe('Hotel_prices_2026');
    expect(tableNameFor('...csv')).toBe('imported');
    expect(databaseNameFor('  Trips/2026! ')).toBe('Trips2026');
    expect(isReading('-- hotels\nSELECT 1')).toBe(true);
    expect(isReading('with x as (select 1) select * from x')).toBe(true);
    expect(isReading('DELETE FROM t')).toBe(false);
  });

  it('writes the Data view\'s page: filtered in any column, sorted, a hundred rows at a time', () => {
    expect(browseQuery('hotels', ['Name', 'Rooms'], FIRST_BROWSE)).toBe('SELECT * FROM "hotels" LIMIT 100 OFFSET 0');
    expect(browseQuery('hotels', ['Name', 'Rooms'], { sort: { column: 'Rooms', desc: true }, filter: " O'Neil ", page: 2 })).toBe(
      'SELECT * FROM "hotels" WHERE instr(lower(CAST("Name" AS TEXT)), \'o\'\'neil\') > 0 OR instr(lower(CAST("Rooms" AS TEXT)), \'o\'\'neil\') > 0 ORDER BY "Rooms" DESC LIMIT 100 OFFSET 200');
    expect(countQuery('hotels', ['Name'], '')).toBe('SELECT count(*) FROM "hotels"');
    expect(sqlString("it's")).toBe("'it''s'");
    expect(renameTableSql('a"b', 'c')).toBe('ALTER TABLE "a""b" RENAME TO "c"');
  });

  it('sorts up, then down, then not; and says which rows show', () => {
    expect(nextSort(null, 'Price')).toEqual({ column: 'Price', desc: false });
    expect(nextSort({ column: 'Price', desc: false }, 'Price')).toEqual({ column: 'Price', desc: true });
    expect(nextSort({ column: 'Price', desc: true }, 'Price')).toBeNull();
    expect(nextSort({ column: 'Price', desc: true }, 'Name')).toEqual({ column: 'Name', desc: false });
    expect(pageLine(0, 3, 3, false)).toBe('3 rows');
    expect(pageLine(0, 1, 1, true)).toBe('1 row matches');
    expect(pageLine(1, 100, 1234, false)).toBe('101–200 of 1,234 rows');
    expect(pageLine(0, 0, 0, true)).toBe('No rows match');
  });

  it('gives a column of numbers one number of decimals', () => {
    expect(columnDecimals([[8420], [145.5], [21.75], [null]], 0)).toBe(2);
    expect(columnDecimals([[1], [2]], 0)).toBe(0);
    expect(showCellIn(8420, 2)).toBe((8420).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    expect(showCellIn(12, 0)).toBe('12');
    expect(showCellIn(null, 2)).toBe('NULL');
  });

  it('changes rows by rowid, and keeps what was typed as the column\'s kind of value', () => {
    expect(browseQuery('t', [], FIRST_BROWSE, true)).toBe('SELECT rowid AS "__mobius_rowid", * FROM "t" LIMIT 100 OFFSET 0');
    expect(typedValue(' 1,250.5 ', 'REAL')).toBe(1250.5);
    expect(typedValue('', 'INTEGER')).toBeNull();
    expect(typedValue('n/a', 'INTEGER')).toBe('n/a');
    expect(typedValue('007', 'TEXT')).toBe('007');
    expect(editText(null)).toBe('');
    expect(sqlLiteral("O'Neil")).toBe("'O''Neil'");
    expect(updateCellSql('t', 'Price', 3, 9.5)).toBe('UPDATE "t" SET "Price" = 9.5 WHERE rowid = 3');
    expect(deleteRowSql('t', 3)).toBe('DELETE FROM "t" WHERE rowid = 3');
    expect(addRowSql('t')).toBe('INSERT INTO "t" DEFAULT VALUES');
    expect(restoreRowSql('t', 3, ['a', 'b'], [null, 'x'])).toBe('INSERT INTO "t" (rowid, "a", "b") VALUES (3, NULL, \'x\')');
  });

  it('changes columns and makes tables without code', () => {
    expect(addColumnSql('hotels', 'Stars', 'INTEGER')).toBe('ALTER TABLE "hotels" ADD COLUMN "Stars" INTEGER');
    expect(addColumnSql('hotels', 'x', 'BLOB; DROP')).toBe('ALTER TABLE "hotels" ADD COLUMN "x" TEXT');
    expect(renameColumnSql('hotels', 'Stars', 'Rating')).toBe('ALTER TABLE "hotels" RENAME COLUMN "Stars" TO "Rating"');
    expect(dropColumnSql('hotels', 'Rating')).toBe('ALTER TABLE "hotels" DROP COLUMN "Rating"');
    expect(newTableSql('Trips')).toBe('CREATE TABLE "Trips" (id INTEGER PRIMARY KEY, Name TEXT, Notes TEXT)');
    expect(cleanName('  "Due"\n date ')).toBe('Due date');
    expect(freeName('Notes', ['id', 'notes', 'Notes 2'])).toBe('Notes 3');
    expect(freeName('Stars', ['Name'])).toBe('Stars');
  });

  it('keeps rows that meet every condition, along with the words filter', () => {
    expect(condSql({ column: 'Rooms', op: 'gt', value: '10' })).toBe('"Rooms" > 10');
    expect(condSql({ column: 'Name', op: 'contains', value: ' Casa ' })).toBe('instr(lower(CAST("Name" AS TEXT)), \'casa\') > 0');
    expect(condSql({ column: 'Name', op: 'is', value: '' })).toBeNull();
    expect(condSql({ column: 'Notes', op: 'empty', value: '' })).toBe('("Notes" IS NULL OR CAST("Notes" AS TEXT) = \'\')');
    const b = { sort: null, filter: 'lx', page: 0, where: [{ column: 'Rooms', op: 'lt' as const, value: '50' }, { column: 'Gone', op: 'gt' as const, value: '1' }] };
    expect(browseQuery('hotels', ['Name', 'Rooms'], b)).toBe(
      'SELECT * FROM "hotels" WHERE (instr(lower(CAST("Name" AS TEXT)), \'lx\') > 0 OR instr(lower(CAST("Rooms" AS TEXT)), \'lx\') > 0) AND "Rooms" < 50 LIMIT 100 OFFSET 0');
    expect(countQuery('hotels', ['Name', 'Rooms'], '', b.where)).toBe('SELECT count(*) FROM "hotels" WHERE "Rooms" < 50');
    expect(boardQuery('hotels', ['Name', 'Rooms'], { ...b, filter: '' })).toBe('SELECT rowid AS "__mobius_rowid", * FROM "hotels" WHERE "Rooms" < 50 LIMIT 1000');
  });

  it('sums columns over every row the filter keeps', () => {
    expect(summaryQuery('hotels', ['Name', 'Rooms'], FIRST_BROWSE, [{ column: 'Name', summary: 'none' }, { column: 'Rooms', summary: 'sum' }])).toBe('SELECT total("Rooms") FROM "hotels"');
    expect(summaryQuery('hotels', ['Name'], FIRST_BROWSE, [{ column: 'Name', summary: 'none' }])).toBeNull();
    expect(summaryQuery('hotels', ['Name'], { ...FIRST_BROWSE, filter: 'a' }, [{ column: 'Name', summary: 'unique' }])).toBe('SELECT count(DISTINCT "Name") FROM "hotels" WHERE instr(lower(CAST("Name" AS TEXT)), \'a\') > 0');
  });

  it('puts a board’s cards in lanes by a column with a few repeated values', () => {
    const cols = [{ name: 'id', type: 'INTEGER' }, { name: 'Name', type: 'TEXT' }, { name: 'Status', type: 'TEXT' }];
    const rows = [[1, 'A', 'Done'], [2, 'B', 'To do'], [3, 'C', 'Done'], [4, 'D', null]];
    expect(boardGroupFor(cols, rows)).toBe('Status');
    expect(boardLanes(rows, 2)).toEqual([{ value: 'Done', rows: [0, 2] }, { value: 'To do', rows: [1] }, { value: null, rows: [3] }]);
    expect(boardLanes(rows.slice(0, 1), 2, ['Done', 'Waiting', null])).toEqual([{ value: 'Done', rows: [0] }, { value: 'Waiting', rows: [] }]);
  });
});

describe('pick-list columns', () => {
  it('makes choices from the values a column holds, most used first, coloured in turn', async () => {
    const { choicesFrom, choiceOf, nextChoiceColour, renameChoiceSql, boardLanes } = await import('./db-view');
    const got = choicesFrom(['Doing', 'Done', ' Done ', null, '', 'Todo', 'Done', 3]);
    expect(got).toEqual([{ name: 'Done', colour: 'blue' }, { name: 'Doing', colour: 'green' }, { name: 'Todo', colour: 'amber' }, { name: '3', colour: 'violet' }]);
    expect(choiceOf(got, 3)).toEqual({ name: '3', colour: 'violet' });
    expect(choiceOf(got, 'Nope')).toBeNull();
    expect(nextChoiceColour(got)).toBe('red');
    expect(renameChoiceSql('to do', 'Status', "Don't", 'Done')).toBe(`UPDATE "to do" SET "Status" = 'Done' WHERE "Status" = 'Don''t'`);
    // Lanes follow the choices' order, other values after.
    const lanes = boardLanes([['Done'], ['Zed'], ['Todo'], [null]], 0, ['Todo', 'Doing', 'Done'], ['Todo', 'Doing', 'Done']);
    expect(lanes.map((l) => l.value)).toEqual(['Todo', 'Doing', 'Done', 'Zed', null]);
  });
});
