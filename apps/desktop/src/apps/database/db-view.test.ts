import { describe, expect, it } from 'vitest';
import { columnKind, insertRowsSql, pastedCells, updateCellsSql, addColumnSql, boardGroupFor, nextCell, boardLanes, boardQuery, cleanName, condSql, dropColumnSql, freeName, newTableSql, renameColumnSql, summaryQuery, addRowSql, deleteRowSql, editText, restoreRowSql, sqlLiteral, typedValue, updateCellSql, browseQuery, columnDecimals, showCellIn, countQuery, FIRST_BROWSE, nextSort, pageLine, renameTableSql, sqlString, sheetToCsv, databaseNameFor, databasePlaceFor, databaseFile, databaseOfFile, databaseLabel, cleanSavedViews, savedViewOf, isSavedView, isReading, quoteIdent, showCell, tableNameFor, tableQuery, toCsv } from './db-view';

describe('database view', () => {
  it('says what a column holds in plain words', () => {
    const kinds = ['INTEGER', 'REAL', 'DECIMAL(8,2)', 'DATE', 'datetime', 'BOOLEAN', 'TEXT', ''].map((type) => columnKind({ type }));
    expect(kinds).toEqual(['Number', 'Number', 'Number', 'Date', 'Date', 'Yes or no', 'Text', 'Text']);
    expect(columnKind({ type: 'TEXT', choices: [{}] })).toBe('Choice');
    expect(columnKind({ type: 'INTEGER', link: 'suppliers' })).toBe('Link');
  });

  it('quotes names and opens a table with its first rows', () => {
    expect(quoteIdent('my "table"')).toBe('"my ""table"""');
    expect(tableQuery('hotels')).toBe('SELECT * FROM "hotels" LIMIT 100;');
  });

  it('shows cells and copies rows as CSV', () => {
    expect(showCell(null)).toBe('');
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
    // A database in a folder (a shared one) is named with it; a list is another file of the same name.
    expect(databasePlaceFor(' Team / Leads! ')).toBe('Team/Leads');
    expect(databasePlaceFor('/Leads')).toBe('Leads');
    expect(databasePlaceFor('a/b/c')).toBe('a/bc');
    expect(databaseFile('Team/Leads', true)).toBe('databases/Team/Leads.list.json');
    expect(databaseFile('Trips')).toBe('databases/Trips.sqlite');
    expect(databaseOfFile('Team/Leads.list.json')).toBe('Team/Leads');
    expect(databaseOfFile('Trips.sqlite')).toBe('Trips');
    expect(databaseOfFile('.lists/Trips.sqlite')).toBeNull();
    expect(databaseOfFile('Trips.choices.json')).toBeNull();
    // What Mobius changes beside the rows, its links and worked-out columns, is the database's change too.
    expect(['Trips.works.json', 'Team/Leads.links.json'].map(databaseOfFile)).toEqual(['Trips', 'Team/Leads']);
    expect([databaseLabel('Trips'), databaseLabel('Team/Leads'), databaseLabel('Leads/Leads')]).toEqual(['Trips', 'Team / Leads', 'Leads']);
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
    expect(showCellIn(null, 2)).toBe('');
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
    // Rows still to be named, or two people of one name, don't make the names a group.
    const apps = [{ name: 'id', type: 'INTEGER' }, { name: 'Name', type: 'TEXT' }, { name: 'App', type: 'TEXT' }];
    expect(boardGroupFor(apps, [[1, 'A', 'Docs'], [2, 'B', 'Mail'], [3, null, 'Docs']])).toBe('App');
    expect(boardGroupFor(apps, [[1, 'A', 'Docs'], [2, 'A', 'Mail'], [3, 'B', 'Docs']])).toBe('App');
    // Nothing comes again: still not one lane for each name, unless there is only the name.
    expect(boardGroupFor(apps, [[1, 'A', null], [2, 'B', null]])).toBe('App');
    expect(boardGroupFor(apps.slice(0, 2), [[1, 'A'], [2, 'B']])).toBe('Name');
    expect(boardLanes(rows, 2)).toEqual([{ value: 'Done', rows: [0, 2] }, { value: 'To do', rows: [1] }, { value: null, rows: [3] }]);
    expect(boardLanes(rows.slice(0, 1), 2, ['Done', 'Waiting', null])).toEqual([{ value: 'Done', rows: [0] }, { value: 'Waiting', rows: [] }]);
  });
});

describe('pick-list columns', () => {
  it('makes choices from the values a column holds, most used first, colored in turn', async () => {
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

describe('calendar and form views', () => {
  it('read a cell’s day and keep its time when it moves', async () => {
    const { dayOf, withDay } = await import('./db-view');
    expect(dayOf('2026-12-07')).toEqual({ day: '2026-12-07', rest: '' });
    expect(dayOf('2026-12-07 09:30')).toEqual({ day: '2026-12-07', rest: ' 09:30' });
    expect(dayOf('2026-02-30')).toBeNull();
    expect(dayOf(20261207)).toBeNull();
    expect(dayOf('next week')).toBeNull();
    expect(withDay('2026-12-07T09:30', '2026-12-09')).toBe('2026-12-09T09:30');
    expect(withDay(null, '2026-12-09')).toBe('2026-12-09');
  });

  it('lays a month out in weeks from Monday, and finds the date column', async () => {
    const { calendarColumnFor, monthDays, monthOf } = await import('./db-view');
    const dec = monthDays(2026, 11);
    expect(dec[0]).toBe('2026-11-30');
    expect(dec[dec.length - 1]).toBe('2027-01-03');
    expect(dec.length % 7).toBe(0);
    expect(monthDays(2027, 1)).toHaveLength(28); // February 2027 starts on a Monday and ends on a Sunday.
    expect(monthOf('2026-12-15', 1)).toEqual({ year: 2027, month: 0 });
    expect(monthOf('2026-01-15', -1)).toEqual({ year: 2025, month: 11 });
    expect(calendarColumnFor([{ name: 'Name', type: 'TEXT' }, { name: 'Due', type: 'DATE' }], [])).toBe('Due');
    expect(calendarColumnFor([{ name: 'Name', type: 'TEXT' }, { name: 'When', type: 'TEXT' }], [['a', '2026-01-02'], ['b', 'soon']])).toBe('When');
    expect(calendarColumnFor([{ name: 'Name', type: 'TEXT' }], [['a']])).toBeNull();
  });

  it('inserts a form’s values and leaves out an integer key', async () => {
    const { formColumns, insertRowSql } = await import('./db-view');
    expect(insertRowSql('Trips', [{ column: 'Name', value: "Bob's trip" }, { column: 'Days', value: 3 }])).toBe(`INSERT INTO "Trips" ("Name", "Days") VALUES ('Bob''s trip', 3)`);
    expect(insertRowSql('Trips', [])).toBe('INSERT INTO "Trips" DEFAULT VALUES');
    expect(formColumns([{ name: 'id', type: 'INTEGER' }, { name: 'Name', type: 'TEXT' }, { name: 'Count', type: 'INTEGER' }]).map((c) => c.name)).toEqual(['Name', 'Count']);
  });
});

describe('gallery pictures', () => {
  it('finds the column of pictures: blobs, data: pictures and picture paths inside the workspace', async () => {
    const { coverColumnFor, looksLikePicture } = await import('./db-view');
    expect(looksLikePicture('(1234 bytes)')).toBe(true);
    expect(looksLikePicture('data:image/png;base64,AAAA')).toBe(true);
    expect(looksLikePicture('pictures/a.JPG')).toBe(true);
    expect(looksLikePicture('../a.png')).toBe(false);
    expect(looksLikePicture('/etc/a.png')).toBe(false);
    expect(looksLikePicture('https://x.org/a.png')).toBe(false);
    expect(looksLikePicture(4)).toBe(false);
    const cols = [{ name: 'Name', type: 'TEXT' }, { name: 'Pic', type: 'TEXT' }, { name: 'Raw', type: 'BLOB' }];
    expect(coverColumnFor(cols, [['a', 'p/a.png', null], ['b', 'p/b.png', null]])).toBe('Pic');
    expect(coverColumnFor(cols, [['a', null, null]])).toBe('Raw');
    expect(coverColumnFor(cols.slice(0, 2), [['a', 'x']])).toBeNull();
  });

  it('a saved view keeps how the rows are shown, and only a real view is read back', () => {
    const browse = { sort: { column: 'Price', desc: true }, filter: 'al', page: 3 };
    const prefs = { where: [{ column: 'Area', op: 'is' as const, value: 'Alfama' }], summary: { Price: 'sum' as const }, group: 'Area' };
    const view = savedViewOf('v1', '  Dear ones ', 'hotels', 'board', browse, prefs);
    expect(view).toEqual({ id: 'v1', table: 'hotels', name: 'Dear ones', show: 'board', sort: { column: 'Price', desc: true }, filter: 'al', where: [{ column: 'Area', op: 'is', value: 'Alfama' }], group: 'Area', dateCol: null, cover: null });
    // Form, Structure and SQL hold no rows: saved from there, a view opens the rows.
    expect(savedViewOf('v2', 'x', 'hotels', 'sql', browse, prefs).show).toBe('data');
    // As it comes back from the file (keys in any order, written by anyone): checked, and still the same view.
    const back = cleanSavedViews([{ where: [{ value: 'Alfama', op: 'is', column: 'Area' }, { column: 'x', op: 'bogus', value: '' }], name: 'Dear ones', id: 'v1', table: 'hotels', show: 'board', sort: { desc: true, column: 'Price' }, filter: 'al', group: 'Area' }, { id: 'v1', table: 't', name: 'twice' }, { id: 'v3', name: 'no table' }, 'text', null]);
    expect(back).toEqual([view]);
    expect(isSavedView(back[0]!, 'board', browse, prefs)).toBe(true);
    expect(isSavedView(back[0]!, 'data', browse, prefs)).toBe(false);
    expect(isSavedView(back[0]!, 'board', { ...browse, filter: '' }, prefs)).toBe(false);
    expect(cleanSavedViews({ not: 'a list' })).toEqual([]);
  });
});

describe('pasting cells', () => {
  it('reads cells as Sheets and Excel copy them: tabs, lines, quoted cells', () => {
    expect(pastedCells('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(pastedCells('"two\nlines"\t"say ""hi"""\nx\t')).toEqual([['two\nlines', 'say "hi"'], ['x', '']]);
    expect(pastedCells('one')).toEqual([['one']]);
    expect(pastedCells('')).toEqual([]);
  });
  it('sets many cells in one statement, and adds rows in one more', () => {
    expect(updateCellsSql('Hotels', [{ rowid: 1, column: 'name', value: 'Casa' }, { rowid: 2, column: 'name', value: null }, { rowid: 2, column: 'rooms', value: 9 }]))
      .toBe(`UPDATE "Hotels" SET "name" = CASE rowid WHEN 1 THEN 'Casa' WHEN 2 THEN NULL ELSE "name" END, "rooms" = CASE rowid WHEN 2 THEN 9 ELSE "rooms" END WHERE rowid IN (1, 2)`);
    expect(insertRowsSql('Hotels', ['name', 'rooms'], [['A', 1], ['B', null]])).toBe(`INSERT INTO "Hotels" ("name", "rooms") VALUES ('A', 1), ('B', NULL)`);
  });

  it('goes from cell to cell with Tab, past what is not typed in, and on to the next row', () => {
    const takes = [false, true, false, true];
    expect(nextCell({ row: 0, col: 1 }, 1, 2, takes)).toEqual({ row: 0, col: 3 });
    expect(nextCell({ row: 0, col: 3 }, 1, 2, takes)).toEqual({ row: 1, col: 1 });
    expect(nextCell({ row: 1, col: 1 }, -1, 2, takes)).toEqual({ row: 0, col: 3 });
    expect(nextCell({ row: 1, col: 3 }, 1, 2, takes)).toBeNull();
    expect(nextCell({ row: 0, col: 1 }, -1, 2, takes)).toBeNull();
    expect(nextCell({ row: 0, col: 0 }, 1, 2, [false])).toBeNull();
  });
});
