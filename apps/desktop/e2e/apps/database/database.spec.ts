import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-database-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

const CSV = 'Name,Rooms,Price,Area\nCasa Amora,9,180.5,Principe Real\nLX Hotel,40,120,Alcantara\nMemmo,41,260,Alfama\n';

test('a CSV becomes a table to query; Mobius reads it without asking to change it, and its change can be discarded', async () => {
  model = await startModel([
    callsTool('db-query', { database: 'Data', sql: 'SELECT count(*) AS hotels, max(Price) AS top FROM hotels' }),
    says(['Three hotels; the dearest is 260 a night.']),
    callsTool('db-execute', { database: 'Data', sql: "UPDATE hotels SET Price = 999 WHERE Name = 'Memmo'" }),
    says(['Changed Memmo to 999.']),
  ]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  // Room for the whole toolbar: in a narrow window its controls move into the ⋯ menu.
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');

  // Importing makes a database called Data and opens the new table.
  await shell.getByRole('complementary', { name: 'Tables' }).locator('input[type="file"]').setInputFiles({ name: 'hotels.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  const page = shell.getByRole('region', { name: 'Database' });
  // The rows are a grid in the Data view (a table that can be changed) and a plain table in SQL.
  const grid = page.getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('row')).toHaveCount(4);
  await expect(grid.getByRole('columnheader')).toHaveText(['Name', 'Rooms', 'Price', 'Area']);
  await expect(shell.getByRole('list', { name: 'Tables in Data' })).toContainText('hotels');

  // Browsing needs no SQL: a column's heading sorts (again for high to low), the filter keeps rows holding the words,
  // and Structure lists the columns with their types.
  const price = grid.getByRole('columnheader', { name: 'Price' }).getByRole('button');
  await price.click();
  await price.click();
  await expect(grid.getByRole('columnheader', { name: 'Price' })).toHaveAttribute('aria-sort', 'descending');
  await expect(grid.getByRole('row').nth(1)).toContainText('Memmo');
  const filter = page.getByRole('textbox', { name: 'Find rows' });
  await filter.fill('alfama');
  await expect(grid.getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('status').first()).toHaveText('1 row');
  await filter.fill('');
  await expect(grid.getByRole('row')).toHaveCount(4);

  // A double-click changes a cell and Undo puts it back; Add row opens a new row's first cell; a row's menu deletes it.
  const casaRooms = () => grid.getByRole('row', { name: /Casa Amora/ }).getByRole('gridcell').nth(1);
  await casaRooms().dblclick();
  const cell = grid.getByRole('textbox', { name: 'Cell value' });
  await cell.fill('12');
  await cell.press('Enter');
  await expect(casaRooms()).toHaveText('12');
  await page.getByRole('status').filter({ hasText: 'Changed Rooms' }).getByRole('button', { name: 'Undo' }).click();
  await expect(casaRooms()).toHaveText('9');
  await runTool(shell, /^Row/);
  await expect(grid.getByRole('row')).toHaveCount(5);
  await cell.fill('Pestana');
  await cell.press('Enter');
  await grid.getByRole('row', { name: /Pestana/ }).getByRole('gridcell').first().click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Delete row' }).click();
  await expect(grid.getByRole('row')).toHaveCount(4);
  await expect(grid.getByRole('row', { name: /Pestana/ })).toHaveCount(0);

  // The grid works from the keyboard: arrows move the active cell, Enter types into it, Delete sets it to NULL, Ctrl+Z undoes.
  await casaRooms().click();
  await shell.keyboard.press('ArrowRight');
  await shell.keyboard.press('Enter');
  await cell.fill('199');
  await cell.press('Enter');
  const casaPrice = () => grid.getByRole('row', { name: /Casa Amora/ }).getByRole('gridcell').nth(2);
  await expect(casaPrice()).toContainText('199');
  await shell.keyboard.press('Delete');
  await expect(casaPrice()).toHaveText('');
  await shell.keyboard.press('Control+z');
  await expect(casaPrice()).toContainText('199');
  await shell.keyboard.press('Enter');
  await cell.fill('180.5');
  await cell.press('Enter');
  await expect(casaPrice()).toContainText('180.5');
  // A press on a row's name brings its card beside the table, one column to a line; a change there changes the cell.
  const record = shell.getByRole('complementary', { name: 'Inspector' });
  await grid.getByRole('row', { name: /Casa Amora/ }).getByRole('gridcell').first().click();
  await record.getByRole('button', { name: 'Change Rooms: 9' }).click();
  await record.getByRole('textbox', { name: 'Cell value' }).fill('10');
  await record.getByRole('textbox', { name: 'Cell value' }).press('Enter');
  await expect(casaRooms()).toHaveText('10');
  // Columns opens from the table's name and says what each holds in plain words; the button at the top left goes back to the view it came from.
  await runTool(shell, 'Columns…');
  await expect(page.getByRole('list', { name: 'Columns' }).getByRole('listitem').filter({ hasText: 'Rooms' })).toContainText('Number');
  await expect(shell.getByRole('radio', { name: 'Table' })).toHaveCount(0);
  await shell.getByRole('button', { name: 'Back to hotels' }).click();
  await expect(shell.getByRole('radio', { name: 'Table' })).toBeChecked();
  await runTool(shell, 'Columns…');
  // Query, the bottom panel, runs a statement under the table's columns.
  await runTool(shell, 'Query');
  const query = shell.getByRole('region', { name: 'Query' });
  await query.getByRole('textbox', { name: 'SQL' }).fill('SELECT COUNT(*) AS n FROM hotels');
  await query.getByRole('button', { name: 'Run' }).click();
  await expect(query.getByRole('status')).toContainText('1 row');
  await shell.getByRole('button', { name: 'Hide Query' }).click();

  // A statement of your own; a mistake says what is wrong.
  await runTool(shell, 'Work in SQL…');
  const sql = page.getByRole('textbox', { name: 'SQL' });
  await sql.fill('SELECT Area FROM hotels WHERE Rooms > 30 ORDER BY Area');
  await sql.press('Control+Enter');
  await expect(grid.getByRole('cell')).toHaveText(['Alcantara', 'Alfama']);
  await sql.fill('SELEC nope');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('alert')).toContainText('syntax error');

  // Mobius reads with db.query, which cannot change anything.
  await sql.fill('SELECT Name, Price FROM hotels ORDER BY Name');
  await sql.press('Control+Enter');
  await shell.getByRole('button', { name: 'Describe the data' }).click();
  const log = shell.getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: db.query' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant')).toContainText('260 a night');
  expect(JSON.stringify(model.requests[0]!.messages)).toContain('hotels (3 rows): Name TEXT, Rooms INTEGER, Price REAL, Area TEXT');
  expect(JSON.stringify(model.requests[1]!.messages)).toMatch(/\[3,260(\.0)?\]/);

  // A change is asked about, shows what it did, and can be put back. The next message goes once this turn has ended,
  // as it does for a person: while Mobius works there is Stop, not Send.
  await expect(shell.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  const composer = shell.getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Make Memmo 999');
  await composer.press('Enter');
  await log.getByRole('group', { name: 'Approval needed: db.execute' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant').last()).toHaveText('Changed Memmo to 999.');
  await expect(grid.getByRole('row', { name: /Memmo/ })).toContainText('999');
  await expect(page.getByRole('status').filter({ hasText: 'Mobius changed “Memmo” in hotels in its last turn.' })).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await sql.press('Control+Enter');
  await expect(grid.getByRole('row', { name: /Memmo/ })).toContainText('260');
});

test('a database starts from an example, with its columns and pick list ready', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const page = shell.getByRole('region', { name: 'Database' });
  await expect(page.getByRole('button', { name: 'New database' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell.waitForTimeout(600); await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'database-start.png') }); }
  await page.getByRole('button', { name: 'Reading list' }).click();
  const grid = page.getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('columnheader')).toHaveText(['Title', 'Author', 'Status', 'Pages', 'Rating']);
  await expect(grid.getByRole('row', { name: /Middlemarch/ })).toContainText('Reading');
  await grid.getByRole('row', { name: /Walden/ }).getByRole('gridcell').nth(2).dblclick();
  await expect(shell.getByRole('option', { name: 'Finished' })).toBeAttached();
  if (process.env.MOBIUS_SCREENS) await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'database-reading.png') });
});

test('Discard says why a database stays once the person has changed it too', async () => {
  model = await startModel([
    callsTool('db-execute', { database: 'Data', sql: "UPDATE hotels SET Price = 999 WHERE Name = 'Memmo'" }),
    says(['Changed Memmo to 999.']),
  ]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  const composer = shell.getByRole('textbox', { name: 'Message Mobius' });
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  await shell.getByRole('complementary', { name: 'Tables' }).locator('input[type="file"]').setInputFiles({ name: 'hotels.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  const page = shell.getByRole('region', { name: 'Database' });
  const grid = page.getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('row')).toHaveCount(4);
  await composer.fill('Make Memmo 999');
  await composer.press('Enter');
  const log = shell.getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: db.execute' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant').last()).toHaveText('Changed Memmo to 999.');
  await expect(grid.getByRole('row', { name: /Memmo/ })).toContainText('999');
  const rooms = grid.getByRole('row', { name: /Casa Amora/ }).getByRole('gridcell').nth(1);
  await rooms.dblclick();
  await grid.getByRole('textbox', { name: 'Cell value' }).fill('12');
  await grid.getByRole('textbox', { name: 'Cell value' }).press('Enter');
  await expect(rooms).toHaveText('12');
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'You changed this database after Mobius did' })).toBeVisible();
  await expect(rooms).toHaveText('12');
  await expect(grid.getByRole('row', { name: /Memmo/ })).toContainText('999');
});

test('a sheet from Sheets becomes a table, with its worked-out values', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'sheets', 'Budget'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'sheets', 'Budget', 'Costs.csv'), 'Item,Cost\nHotel,1200\nFlights,800\nTotal,=SUM(B2:B3)\n');
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  // Room for the whole toolbar: in a narrow window its controls move into the ⋯ menu.
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const side = shell.getByRole('complementary', { name: 'Tables' });
  await side.getByRole('button', { name: 'Import a sheet' }).click();
  await side.getByRole('group', { name: 'Import a sheet' }).getByRole('button', { name: 'Budget › Costs' }).click();
  const grid = shell.getByRole('region', { name: 'Database' }).getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('row', { name: /Total/ })).toContainText('2000');
  await expect(shell.getByRole('list', { name: 'Tables in Data' })).toContainText('Costs');

  // A table's menu renames it, and deletes it once asked.
  await side.getByRole('button', { name: 'More for Costs' }).click();
  await shell.getByRole('menuitem', { name: 'Rename…' }).click();
  const rename = side.getByRole('textbox', { name: 'New name for Costs' });
  await rename.fill('Trip costs');
  await rename.press('Enter');
  await expect(shell.getByRole('list', { name: 'Tables in Data' })).toContainText('Trip costs');
  // The open table's name is the window's title.
  await expect(shell.locator('.strip-title')).toHaveText('Trip costs');
  await side.getByRole('button', { name: 'More for Trip costs' }).click();
  await shell.getByRole('menuitem', { name: 'Delete table…' }).click();
  await side.getByRole('alertdialog', { name: 'Delete the table “Trip costs”?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(shell.getByRole('list', { name: 'Tables in Data' })).toHaveText('No tables yet');
});

test('Analyze… in the Mobius panel switches to Analyze mode and starts the question, ready to finish', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  await shell.getByRole('complementary', { name: 'Tables' }).locator('input[type="file"]').setInputFiles({ name: 'hotels.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await expect(shell.getByRole('region', { name: 'Database' }).getByLabel('Rows', { exact: true }).getByRole('row')).toHaveCount(4);
  await shell.getByRole('button', { name: 'Analyze…' }).click();
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toHaveValue('Analyze ');
  await expect(shell.getByRole('button', { name: /^Mode: / })).toContainText('Analyze');
  expect(model.requests).toHaveLength(0);
});

test('a table is shaped without code: columns, conditions, sums, a board, export, a new table and a tile in Views', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell.waitForTimeout(400);
    await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `database-${name}.png`) });
  };
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const csv = 'Name,Status,Rooms,Price\nCasa Amora,Booked,9,180.5\nLX Hotel,Maybe,40,120\nMemmo,Booked,41,260\nPestana,Maybe,90,210\n';
  await shell.getByRole('complementary', { name: 'Tables' }).locator('input[type="file"]').setInputFiles({ name: 'hotels.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const page = shell.getByRole('region', { name: 'Database' });
  const grid = page.getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('row')).toHaveCount(5);

  // Columns: added from the toolbar with a kind, renamed and deleted from a heading's menu.
  await runTool(shell, /^Column\b/);
  await grid.getByRole('textbox', { name: 'Column name' }).fill('Stars');
  await grid.getByRole('combobox', { name: 'Column kind' }).selectOption('INTEGER');
  await grid.getByRole('button', { name: 'Add column' }).click();
  await expect(grid.getByRole('columnheader')).toHaveText(['Name', 'Status', 'Rooms', 'Price', 'Stars']);
  await grid.getByRole('columnheader', { name: 'Stars' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Rename column…' }).click();
  const rename = grid.getByRole('textbox', { name: 'New name for Stars' });
  await rename.fill('Rating');
  await rename.press('Enter');
  await expect(grid.getByRole('columnheader')).toHaveText(['Name', 'Status', 'Rooms', 'Price', 'Rating']);
  await grid.getByRole('columnheader', { name: 'Rating' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Delete column…' }).click();
  await page.getByRole('alertdialog', { name: 'Delete the column “Rating”?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(grid.getByRole('columnheader')).toHaveText(['Name', 'Status', 'Rooms', 'Price']);

  // Conditions: only rows that meet them show, and a column's summary counts every row they keep.
  await runTool(shell, 'Conditions…');
  const conds = shell.getByRole('dialog', { name: 'Show rows where' });
  await conds.getByRole('button', { name: 'Add condition' }).click();
  await conds.getByRole('combobox', { name: 'Column' }).selectOption('Rooms');
  await conds.getByRole('combobox', { name: 'Test' }).selectOption('gt');
  await conds.getByRole('textbox', { name: 'Value' }).fill('30');
  await conds.getByRole('button', { name: 'Done' }).click();
  await expect(grid.getByRole('row')).toHaveCount(4);
  await expect(page.getByRole('list', { name: 'Showing rows where' }).getByRole('listitem')).toHaveText(['Rooms is more than 30']);
  await shot('conditions');
  await grid.getByRole('columnheader', { name: 'Price' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Summarize…' }).click();
  await shell.getByRole('menuitem', { name: 'Sum' }).click();
  await expect(grid.getByRole('button', { name: /^Price: Sum 590$/ })).toBeVisible();
  await shot('summary');

  // Board: the rows as cards in a lane for each Status; moving a card changes its Status.
  await shell.getByRole('radio', { name: 'Board' }).click();
  const board = page.getByLabel('Board', { exact: true });
  await expect(board.getByRole('region')).toHaveCount(2);
  await expect(board.getByRole('region', { name: 'Booked, 1' })).toBeVisible();
  await expect(board.getByRole('region', { name: 'Maybe, 2' })).toBeVisible();
  await board.getByRole('button', { name: 'Memmo' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Move to Maybe' }).click();
  await expect(board.getByRole('region', { name: 'Maybe, 3' })).toBeVisible();
  // Booked keeps its lane though the condition hides its other card.
  await expect(board.getByRole('region', { name: 'Booked, 0' })).toBeVisible();
  await shot('board');
  await shell.getByRole('radio', { name: 'Table' }).click();
  await expect(grid.getByRole('row', { name: /Memmo/ })).toContainText('Maybe');

  // Export: the whole table (not only the rows shown) to Exports, as CSV or Excel.
  await shell.getByRole('complementary', { name: 'Tables' }).getByRole('button', { name: 'More for hotels' }).click();
  await shell.getByRole('menuitem', { name: 'Export as CSV' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved to Exports/hotels.csv' })).toBeVisible();
  const exported = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'hotels.csv'), 'utf8');
  expect(exported.split('\r\n')[0]).toBe('Name,Status,Rooms,Price');
  expect(exported).toContain('Casa Amora,Booked,9,180.5');
  await shell.getByRole('complementary', { name: 'Tables' }).getByRole('button', { name: 'More for hotels' }).click();
  await shell.getByRole('menuitem', { name: 'Export as Excel (.xlsx)' }).click();
  await expect.poll(() => fs.existsSync(path.join(userData, 'workspace', 'Exports', 'hotels.xlsx'))).toBe(true);

  // A new table without code: a Name and Notes, ready for rows.
  await shell.getByRole('complementary', { name: 'Tables' }).getByRole('button', { name: 'More for Data' }).click();
  await shell.getByRole('menuitem', { name: 'New table…' }).click();
  const naming = shell.getByRole('textbox', { name: 'New table name' });
  await naming.fill('Trips');
  await naming.press('Enter');
  await expect(grid.getByRole('columnheader')).toHaveText(['Name', 'Notes']);
  await page.locator('.db-empty').getByRole('button', { name: 'Add row' }).click();
  const cell = grid.getByRole('textbox', { name: 'Cell value' });
  await cell.fill('Lisbon');
  await cell.press('Enter');
  await expect(grid.getByRole('row', { name: /Lisbon/ })).toHaveCount(1);

  // Views: a Table tile shows a table's rows and how many, live, and opens the table.
  await shell.getByRole('complementary', { name: 'Tables' }).getByRole('button', { name: 'New dashboard' }).first().click();
  await shell.getByRole('button', { name: 'Add tile', exact: true }).click();
  await shell.getByRole('menuitem', { name: 'Table' }).click();
  const tile = shell.getByRole('listitem', { name: /^Trips: 1 row$/ });
  await expect(tile).toContainText('Lisbon');
  await tile.getByRole('button', { name: 'More for Trips' }).click();
  await shell.getByRole('menuitem', { name: 'Choose what it shows…' }).click();
  const shows = shell.getByRole('dialog', { name: 'What this tile shows' });
  await shows.getByRole('combobox', { name: 'Table' }).selectOption({ label: 'hotels' });
  await shows.getByRole('button', { name: 'Show' }).click();
  await expect(shell.getByRole('listitem', { name: /^hotels: 4 rows$/ })).toContainText('Casa Amora');
  await shot('views-tile');
  await shell.getByRole('listitem', { name: /^hotels: 4 rows$/ }).getByRole('button', { name: 'hotels', exact: true }).click();
  await expect(grid.getByRole('columnheader')).toHaveText(['Name', 'Status', 'Rooms', 'Price']);
});

test('a column becomes a pick list: colored choices in its cells, picked or added while typing, renamed in every row, and the board’s lanes', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell.waitForTimeout(400);
    await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `database-${name}.png`) });
  };
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const csv = 'Name,Status,Rooms\nCasa Amora,Booked,9\nLX Hotel,Maybe,40\nMemmo,Booked,41\nPestana,Maybe,90\nTivoli,Booked,30\n';
  await shell.getByRole('complementary', { name: 'Tables' }).locator('input[type="file"]').setInputFiles({ name: 'hotels.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const page = shell.getByRole('region', { name: 'Database' });
  const grid = page.getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('row')).toHaveCount(6);
  const sidecar = () => JSON.parse(fs.existsSync(path.join(userData, 'workspace', 'databases', 'Data.choices.json')) ? fs.readFileSync(path.join(userData, 'workspace', 'databases', 'Data.choices.json'), 'utf8') : '{}') as Record<string, Record<string, { name: string; colour: string }[]>>;

  // Make a pick list: its choices are the values it holds, the most used first.
  await grid.getByRole('columnheader', { name: 'Status' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Make a pick list' }).click();
  await expect(grid.locator('.db-choice').first()).toBeVisible();
  await expect.poll(() => sidecar().hotels?.Status).toEqual([{ name: 'Booked', colour: 'blue' }, { name: 'Maybe', colour: 'green' }]);
  await expect(grid.getByRole('row', { name: /LX Hotel/ }).locator('.db-choice')).toHaveText('Maybe');

  // A cell picks from the list as you type; a new name is added as a choice.
  await grid.getByRole('row', { name: /LX Hotel/ }).getByRole('gridcell').nth(1).dblclick();
  await expect(grid.getByRole('listbox', { name: 'Choices' }).getByRole('option')).toHaveCount(3); // Booked, Maybe, Empty
  await grid.getByRole('combobox', { name: 'Cell value' }).fill('Wait');
  await expect(grid.getByRole('option', { name: 'Add Wait' })).toBeVisible();
  await grid.getByRole('combobox', { name: 'Cell value' }).fill('Waitlist');
  await shot('choices-pick');
  await grid.getByRole('combobox', { name: 'Cell value' }).press('Enter');
  await expect(grid.getByRole('row', { name: /LX Hotel/ }).locator('.db-choice')).toHaveText('Waitlist');
  await expect.poll(() => sidecar().hotels?.Status?.map((c) => c.name)).toEqual(['Booked', 'Maybe', 'Waitlist']);
  // Picking with the arrows: Booked is first.
  await grid.getByRole('row', { name: /Pestana/ }).getByRole('gridcell').nth(1).dblclick();
  await grid.getByRole('combobox', { name: 'Cell value' }).fill('boo');
  await grid.getByRole('combobox', { name: 'Cell value' }).press('Enter');
  await expect(grid.getByRole('row', { name: /Pestana/ }).locator('.db-choice')).toHaveText('Booked');

  // Edit choices: renaming Booked renames it in every row; a colour changes.
  await grid.getByRole('columnheader', { name: 'Status' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Edit choices…' }).click();
  const dialog = shell.getByRole('dialog', { name: 'Choices for Status' });
  await dialog.getByRole('textbox', { name: 'Name of choice 1' }).fill('Confirmed');
  await dialog.getByRole('radiogroup', { name: 'Color of Maybe' }).getByRole('radio', { name: 'Red' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(grid.getByRole('row', { name: /Memmo/ }).locator('.db-choice')).toHaveText('Confirmed');
  await expect(grid.locator('.db-choice', { hasText: 'Confirmed' })).toHaveCount(4);
  await expect.poll(() => sidecar().hotels?.Status).toEqual([{ name: 'Confirmed', colour: 'blue' }, { name: 'Maybe', colour: 'red' }, { name: 'Waitlist', colour: 'amber' }]);
  await shot('choices-grid');

  // The board groups by the pick list, a lane for each choice in its order, Maybe kept though no card holds it.
  await shell.getByRole('radio', { name: 'Board' }).click();
  const board = page.getByLabel('Board', { exact: true });
  await expect(board.getByRole('region')).toHaveText([/Confirmed\s*4/, /Maybe\s*0/, /Waitlist\s*1/]);
  await shot('choices-board');
});

test('Calendar shows rows on their days and a card dragged to another day moves its date; Form adds a row', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell.waitForTimeout(400);
    await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `database-${name}.png`) });
  };
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const csv = 'Name,Day,Seats\nLisbon,2027-01-05,4\nPorto,2027-01-05 09:30,2\nFaro,2027-01-20,3\nSintra,,1\n';
  await shell.getByRole('complementary', { name: 'Tables' }).locator('input[type="file"]').setInputFiles({ name: 'trips.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const page = shell.getByRole('region', { name: 'Database' });
  const grid = page.getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('row')).toHaveCount(5);

  // The calendar finds the column of dates and opens on the month that has them.
  await shell.getByRole('radio', { name: 'Calendar' }).click();
  const cal = page.getByRole('grid', { name: 'January 2027' });
  await expect(cal).toBeVisible();
  await shell.getByRole('button', { name: /^File: trips/ }).click();
  await expect(shell.getByRole('menuitem', { name: /^Dates from…/ })).toContainText('Day');
  await shell.keyboard.press('Escape');
  await expect(cal.getByRole('gridcell', { name: '2027-01-05, 2 rows' })).toContainText('Lisbon');
  await expect(cal.getByRole('gridcell', { name: '2027-01-05, 2 rows' })).toContainText('Porto');
  await expect(page.getByText('1 row has no date in Day')).toBeVisible();
  await shot('calendar');
  // Porto dragged to the 7th keeps its time.
  await cal.getByRole('button', { name: 'Porto' }).dragTo(cal.getByRole('gridcell', { name: /^2027-01-07,/ }));
  await expect(cal.getByRole('gridcell', { name: '2027-01-07, 1 row' })).toContainText('Porto');
  await expect(cal.getByRole('gridcell', { name: '2027-01-05, 1 row' })).toBeVisible();
  // The move can be undone from the calendar.
  await expect(page.getByRole('status').filter({ hasText: 'Changed Day' })).toBeVisible();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByRole('grid', { name: 'February 2027' })).toBeVisible();

  // Form: a new row from fields, one per column.
  await runTool(shell, 'Fill in a form…');
  const form = page.getByRole('form', { name: 'New row in trips' });
  await form.getByRole('textbox', { name: 'Name' }).fill('Évora');
  await form.getByRole('textbox', { name: 'Day' }).fill('2027-01-20');
  await form.getByRole('textbox', { name: 'Seats' }).fill('5');
  await shot('form');
  await form.getByRole('button', { name: 'Add row' }).click();
  await expect(form.getByText('Added 1 row.')).toBeVisible();
  await expect(form.getByRole('status').filter({ hasText: 'Added a row' })).toBeVisible();
  await expect(form.getByRole('textbox', { name: 'Name' })).toHaveValue('');
  await shell.getByRole('button', { name: 'Back to trips' }).click();
  await shell.getByRole('radio', { name: 'Table' }).click();
  await expect(grid.getByRole('row')).toHaveCount(6);
  await expect(grid.getByRole('row', { name: /Porto/ })).toContainText(/Jan 7, (2027, )?9:30/); // This year's dates go without the year.
  await expect(grid.getByRole('row', { name: /Évora/ })).toContainText('5');
});

test('Gallery shows a card to a row with its picture, from picture files named in a column; a card opens its row to edit', async () => {
  const pics = path.join(userData, 'workspace', 'pictures');
  fs.mkdirSync(pics, { recursive: true });
  fs.writeFileSync(path.join(pics, 'lisbon.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAKCAIAAAAy3EnLAAAAFElEQVR4nGPQq11FEmIY1TA0NQAAt+/VITkXdOMAAAAASUVORK5CYII=', 'base64'));
  fs.writeFileSync(path.join(pics, 'porto.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAKCAIAAAAy3EnLAAAAFElEQVR4nGO4VmFDEmIY1TA0NQAAGz72QS9O3McAAAAASUVORK5CYII=', 'base64'));
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const csv = 'Name,Photo,Region,Nights\nLisbon,pictures/lisbon.png,Center,4\nPorto,pictures/porto.png,North,2\nFaro,,South,3\nSecret,../outside.png,South,1\n';
  await shell.getByRole('complementary', { name: 'Tables' }).locator('input[type="file"]').setInputFiles({ name: 'places.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const page = shell.getByRole('region', { name: 'Database' });
  await expect(page.getByLabel('Rows', { exact: true }).getByRole('row')).toHaveCount(5);

  // The gallery finds the column of pictures; a path outside the workspace gives no picture.
  await shell.getByRole('radio', { name: 'Pictures' }).click();
  const gallery = page.getByLabel('Gallery', { exact: true });
  await shell.getByRole('button', { name: /^File: places/ }).click();
  await expect(shell.getByRole('menuitem', { name: /^Pictures from…/ })).toContainText('Photo');
  await shell.keyboard.press('Escape');
  await expect(gallery.getByRole('button', { name: 'Lisbon' }).locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await expect(gallery.getByRole('button', { name: 'Porto' }).locator('img')).toHaveCount(1);
  await expect(gallery.getByRole('button', { name: 'Faro' }).locator('img')).toHaveCount(0);
  await expect(gallery.getByRole('button', { name: 'Secret' }).locator('img')).toHaveCount(0);
  await expect(gallery.getByRole('button', { name: 'Lisbon' })).toContainText('Center');
  if (process.env.MOBIUS_SCREENS) { await shell.waitForTimeout(400); await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'database-gallery.png') }); }

  // A card opens its row; a field changed there is saved, and the card shows it.
  await gallery.getByRole('button', { name: 'Porto' }).click();
  const card = shell.getByRole('complementary', { name: 'Inspector' });
  await card.getByRole('button', { name: 'Change Nights: 2' }).click();
  await card.getByRole('textbox', { name: 'Cell value' }).fill('5');
  await card.getByRole('textbox', { name: 'Cell value' }).press('Enter');
  if (process.env.MOBIUS_SCREENS) { await shell.waitForTimeout(400); await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'database-gallery-card.png') }); }
  await expect(card.getByRole('button', { name: 'Change Nights: 5' })).toBeVisible();

  // No pictures: the cards lose their picture space.
  await runTool(shell, /^Pictures from…/);
  await shell.getByRole('dialog', { name: 'Pictures from' }).getByRole('button', { name: 'None' }).click();
  await expect(gallery.locator('.db-gallery-cover')).toHaveCount(0);
});

test('a column links to another table’s rows: picked by name, shown as chips, and the linked row lists who links to it', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell.waitForTimeout(400);
    await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `database-${name}.png`) });
  };
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const tables = shell.getByRole('complementary', { name: 'Tables' });
  const page = shell.getByRole('region', { name: 'Database' });
  const grid = page.getByLabel('Rows', { exact: true });
  await tables.locator('input[type="file"]').setInputFiles({ name: 'hotels.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await expect(grid.getByRole('row')).toHaveCount(4);
  await tables.locator('input[type="file"]').setInputFiles({ name: 'trips.csv', mimeType: 'text/csv', buffer: Buffer.from('Trip,Hotel\nLisbon spring,\nPorto weekend,\nAlfama week,\n') });
  await expect(grid.getByRole('row', { name: /Porto weekend/ })).toBeVisible();
  const sidecar = () => JSON.parse(fs.existsSync(path.join(userData, 'workspace', 'databases', 'Data.links.json')) ? fs.readFileSync(path.join(userData, 'workspace', 'databases', 'Data.links.json'), 'utf8') : '{}') as Record<string, Record<string, string>>;

  // Link the Hotel column to hotels.
  await grid.getByRole('columnheader', { name: 'Hotel' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Link to a table…' }).click();
  const dialog = shell.getByRole('dialog', { name: 'Link Hotel to a table' });
  await dialog.getByRole('combobox', { name: 'Table to link to' }).selectOption('hotels');
  await dialog.getByRole('button', { name: 'Link' }).click();
  await expect.poll(() => sidecar().trips?.Hotel).toBe('hotels');

  // A cell lists hotels by name, narrowed as you type.
  await grid.getByRole('row', { name: /Alfama week/ }).getByRole('gridcell').nth(1).dblclick();
  const rowsOf = grid.getByRole('listbox', { name: 'Rows of hotels' });
  await expect(rowsOf.getByRole('option')).toHaveText(['Casa Amora', 'LX Hotel', 'Memmo']);
  await grid.getByRole('combobox', { name: 'Cell value' }).fill('mem');
  await expect(rowsOf.getByRole('option')).toHaveText(['Memmo']);
  await shot('links-pick');
  await grid.getByRole('combobox', { name: 'Cell value' }).press('Enter');
  await expect(grid.getByRole('row', { name: /Alfama week/ }).locator('.db-link')).toHaveText('Memmo');
  // Clicking picks too.
  await grid.getByRole('row', { name: /Lisbon spring/ }).getByRole('gridcell').nth(1).dblclick();
  await rowsOf.getByRole('option', { name: 'Memmo' }).click();
  await expect(grid.getByRole('row', { name: /Lisbon spring/ }).locator('.db-link')).toHaveText('Memmo');
  await grid.getByRole('row', { name: /Porto weekend/ }).getByRole('gridcell').nth(1).dblclick();
  await rowsOf.getByRole('option', { name: 'LX Hotel' }).click();
  await expect(grid.locator('.db-link')).toHaveText(['Memmo', 'LX Hotel', 'Memmo']);
  await shot('links-grid');

  // The row's own card shows the link by name; on Memmo's row it lists the two trips that link to it.
  const record = shell.getByRole('complementary', { name: 'Inspector' });
  await grid.getByRole('row', { name: /Porto weekend/ }).getByRole('gridcell').first().click();
  await expect(record.getByRole('button', { name: 'Change Hotel: LX Hotel' })).toBeVisible();
  await tables.getByRole('button', { name: /^hotels/ }).click();
  await expect(tables.getByRole('button', { name: /^hotels/ })).toHaveAttribute('aria-current', 'page');
  await grid.getByRole('row', { name: /Memmo/ }).getByRole('gridcell').first().click();
  const linked = record.getByRole('region', { name: 'Linked from' });
  await expect(linked.getByRole('button', { name: /trips · Hotel/ })).toBeVisible();
  await expect(linked.locator('.db-link')).toHaveText(['Alfama week', 'Lisbon spring']);
  await shot('links-record');
  // Renaming the hotel shows the new name in the trips.
  await grid.getByRole('row', { name: /Memmo/ }).getByRole('gridcell').first().dblclick();
  await grid.getByRole('textbox', { name: 'Cell value' }).fill('Memmo Alfama');
  await grid.getByRole('textbox', { name: 'Cell value' }).press('Enter');
  await linked.getByRole('button', { name: /trips · Hotel/ }).click();
  await expect(grid.locator('.db-link')).toHaveText(['Memmo Alfama', 'LX Hotel', 'Memmo Alfama']);

  // Unlink: a column of words holds the rows' names now, as plain text.
  await grid.getByRole('columnheader', { name: 'Hotel' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Unlink column' }).click();
  await expect(grid.locator('.db-link')).toHaveCount(0);
  expect(fs.existsSync(path.join(userData, 'workspace', 'databases', 'Data.links.json'))).toBe(false);
});

test('columns work themselves out: a formula, one said in words, a look up through a link and the rows that link here added up', async () => {
  model = await startModel([says(['`[Cost] * 1.1`'])]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell.waitForTimeout(400);
    await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `database-${name}.png`) });
  };
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const tables = shell.getByRole('complementary', { name: 'Tables' });
  const grid = shell.getByRole('region', { name: 'Database' }).getByLabel('Rows', { exact: true });
  const heads = grid.getByRole('columnheader');
  await tables.locator('input[type="file"]').setInputFiles({ name: 'suppliers.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,Contact\nVeltro,dana@veltro.example\nArdent,sam@ardent.example\n') });
  await expect(grid.getByRole('row')).toHaveCount(3);
  await tables.locator('input[type="file"]').setInputFiles({ name: 'parts.csv', mimeType: 'text/csv', buffer: Buffer.from('Part,Supplier,Qty,Unit price,Status\nPack,1,2,10.5,Ordered\nPlate,1,3,4,Received\nCell,2,4,7,Ordered\n') });
  await expect(grid.getByRole('row')).toHaveCount(4);
  const cells = async (name: string) => { const at = (await heads.allInnerTexts()).findIndex((t) => t.replace('ƒ', '').trim() === name); return grid.locator(`tbody tr td:nth-child(${at + 1})`).allInnerTexts(); };

  // Work out: columns are named as they are, and what it comes to shows before it is kept.
  await runTool(shell, 'Worked-out column…');
  const card = shell.getByRole('dialog', { name: 'New column' });
  await card.getByRole('textbox', { name: 'Column name' }).fill('Cost');
  const formula = card.getByRole('textbox', { name: 'What to work out' });
  await formula.fill('Qty * Price');
  await expect(card.getByRole('alert')).toContainText('PRICE is not something a formula knows');
  await expect(card.getByRole('button', { name: 'Add column' })).toBeDisabled();
  await formula.fill('qty * ');
  await card.getByRole('group', { name: 'Put in a column' }).getByRole('button', { name: 'Unit price' }).click();
  await expect(formula).toHaveValue('qty × Unit price');
  await expect(card.locator('.db-formula mark')).toHaveText(['qty', 'Unit price']);
  await expect(card.getByRole('status', { name: 'What it comes to now' }).getByRole('definition')).toHaveText(['21', '12', '28']);
  await shot('works-out');
  await card.getByRole('button', { name: 'Add column' }).click();
  await expect(card).toHaveCount(0);
  await expect(heads).toHaveText(['Part', 'Supplier', 'Qty', 'Unit price', 'ƒCost', 'Status']);
  expect(await cells('Cost')).toEqual(['21', '12', '28']);
  // A number changed is worked out again, and the column sorts as any other. It takes no typing: a double-click opens its card.
  await grid.getByRole('row', { name: /Plate/ }).getByRole('gridcell').nth(2).dblclick();
  await grid.getByRole('textbox', { name: 'Cell value' }).fill('10');
  await grid.getByRole('textbox', { name: 'Cell value' }).press('Enter');
  await expect.poll(() => cells('Cost')).toEqual(['21', '40', '28']);
  await heads.filter({ hasText: 'Cost' }).getByRole('button').click();
  await expect.poll(() => cells('Cost')).toEqual(['21', '28', '40']);

  // Said in words: Mobius's formula goes in the field to be read first, and no chat is left behind.
  await runTool(shell, 'Worked-out column…');
  await card.getByRole('textbox', { name: 'Or say it in words, and Mobius fills it in' }).fill('the cost with 10% tax');
  await card.getByRole('button', { name: 'Fill it in' }).click();
  await expect(formula).toHaveValue('Cost × 1.1', { timeout: 15_000 });
  await card.getByRole('textbox', { name: 'Column name' }).fill('With tax');
  await card.getByRole('button', { name: 'Add column' }).click();
  await expect.poll(() => cells('With tax')).toEqual(['23.1', '30.8', '44.0']);

  // Look up needs a link; through it, a column of the linked row stands beside it.
  await runTool(shell, 'Worked-out column…');
  await card.getByRole('radio', { name: 'Look up' }).click();
  await expect(card).toContainText('No column of parts links to another table yet.');
  await card.getByRole('button', { name: 'Cancel' }).click();
  await heads.filter({ hasText: 'Supplier' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Link to a table…' }).click();
  await shell.getByRole('combobox', { name: 'Table to link to' }).selectOption('suppliers');
  await shell.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(grid.locator('.db-link')).toHaveText(['Veltro', 'Ardent', 'Veltro']);
  await runTool(shell, 'Worked-out column…');
  await card.getByRole('radio', { name: 'Look up' }).click();
  await expect(card.getByRole('combobox', { name: 'Column to show' })).toHaveValue('Contact');
  await card.getByRole('button', { name: 'Add column' }).click();
  await expect(heads).toHaveText(['Part', 'Supplier', 'ƒContact', 'Qty', 'Unit price', 'ƒCost', 'ƒWith tax', 'Status']);
  await expect.poll(() => cells('Contact')).toEqual(['dana@veltro.example', 'sam@ardent.example', 'dana@veltro.example']);

  // Add up: each supplier's parts, only the ones still to come.
  await tables.getByRole('button', { name: /^suppliers/ }).click();
  await expect(heads).toHaveText(['Name', 'Contact']);
  await runTool(shell, 'Worked-out column…');
  await card.getByRole('radio', { name: 'Add up' }).click();
  await card.getByRole('combobox', { name: 'Column to add up' }).selectOption('Cost');
  await expect(card.getByRole('definition')).toHaveText(['61', '28']);
  await card.getByRole('button', { name: 'Only some…' }).click();
  await card.getByRole('combobox', { name: 'Test' }).selectOption('is not');
  await card.getByRole('textbox', { name: 'Value' }).fill('received');
  await expect(card.getByRole('definition')).toHaveText(['21', '28']);
  await card.getByRole('textbox', { name: 'Column name' }).fill('Still to pay');
  await shot('works-add');
  await card.getByRole('button', { name: 'Add column' }).click();
  await expect.poll(() => cells('Still to pay')).toEqual(['21', '28']);

  // Its card changes it; renaming a column it uses does not break it; a file made from the table has it.
  await grid.getByRole('row', { name: /Veltro/ }).getByRole('gridcell').nth(2).dblclick();
  const change = shell.getByRole('dialog', { name: 'Change Still to pay' });
  await change.getByRole('button', { name: 'All of them' }).click();
  await change.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => cells('Still to pay')).toEqual(['61', '28']);
  await tables.getByRole('button', { name: /^parts/ }).click();
  await heads.filter({ hasText: 'Cost' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Rename column…' }).click();
  await grid.getByRole('textbox', { name: 'New name for Cost' }).fill('Line cost');
  await grid.getByRole('textbox', { name: 'New name for Cost' }).press('Enter');
  await expect(heads.filter({ hasText: 'Line cost' })).toBeVisible();
  await tables.getByRole('button', { name: /^suppliers/ }).click();
  await expect.poll(() => cells('Still to pay')).toEqual(['61', '28']);
  await heads.filter({ hasText: 'Still to pay' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Delete column…' }).click();
  await shell.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(heads).toHaveText(['Name', 'Contact']);
});

test('a database kept as a list: its rows live in a file that merges, and another person’s change shows up', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const side = shell.getByRole('complementary', { name: 'Tables' });
  await side.locator('input[type="file"]').setInputFiles({ name: 'hotels.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  const page = shell.getByRole('region', { name: 'Database' });
  const grid = page.getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('row')).toHaveCount(4);

  // The database's menu keeps it as a list: the SQLite file goes, the list's file holds the rows, and it is marked.
  const folder = path.join(userData, 'workspace', 'databases');
  await side.getByRole('button', { name: 'More for Data' }).click();
  await shell.getByRole('menuitem', { name: 'Keep as a list for a team' }).click();
  await expect(side.getByRole('button', { name: /^Data\s*List$/ })).toBeVisible();
  type ListFile = { mobius: string; tables: { id: string; rows: { id: string; cells: Record<string, string | number> }[] }[] };
  const read = () => JSON.parse(fs.readFileSync(path.join(folder, 'Data.list.json'), 'utf8')) as ListFile;
  expect(fs.existsSync(path.join(folder, 'Data.sqlite'))).toBe(false);
  expect(read().tables[0]!.rows.map((r) => r.cells.Name)).toEqual(['Casa Amora', 'LX Hotel', 'Memmo']);
  await expect(grid.getByRole('row')).toHaveCount(4);

  // A cell changed here is in the file at once.
  const casaRooms = () => grid.getByRole('row', { name: /Casa Amora/ }).getByRole('gridcell').nth(1);
  await casaRooms().dblclick();
  const cell = grid.getByRole('textbox', { name: 'Cell value' });
  await cell.fill('12');
  await cell.press('Enter');
  await expect(casaRooms()).toHaveText('12');
  await expect.poll(() => read().tables[0]!.rows[0]!.cells.Rooms).toBe(12);

  // Someone else's change arrives as sync writes it, into the file: their new row and their cell show here.
  const theirs = read();
  theirs.tables[0]!.rows[1]!.cells.Area = 'Belem';
  theirs.tables[0]!.rows.push({ id: 'rtheirs', cells: { Name: 'Pestana', Rooms: 80, Price: 210, Area: 'Chiado' } });
  fs.writeFileSync(path.join(folder, 'Data.list.json'), JSON.stringify(theirs));
  // (Sync tells the app which files it brought in; here the table is opened again to read it.)
  await shell.getByRole('list', { name: 'Tables in Data' }).getByRole('button', { name: /^hotels/ }).click();
  await expect(grid.getByRole('row')).toHaveCount(5, { timeout: 15_000 });
  await expect(grid.getByRole('row', { name: /LX Hotel/ })).toContainText('Belem');
  await expect(grid.getByRole('row', { name: /Pestana/ })).toContainText('Chiado');

  // A new list, made in a folder (a folder shared with a team is one).
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('New database');
  await shell.keyboard.press('Enter');
  await side.getByRole('checkbox', { name: 'A list a team can edit together' }).check();
  const naming = side.getByRole('textbox', { name: 'Database name' });
  await naming.fill('Team/Leads');
  await naming.press('Enter');
  await expect(side.getByRole('button', { name: /^Team \/ Leads\s*List$/ })).toBeVisible();
  expect((JSON.parse(fs.readFileSync(path.join(folder, 'Team', 'Leads.list.json'), 'utf8')) as ListFile).mobius).toBe('list');

  // And a plain database again: one SQLite file, with the rows as they are now.
  await side.getByRole('button', { name: 'More for Data' }).click();
  await shell.getByRole('menuitem', { name: 'Keep as a plain database' }).click();
  await expect.poll(() => fs.existsSync(path.join(folder, 'Data.sqlite'))).toBe(true);
  expect(fs.existsSync(path.join(folder, 'Data.list.json'))).toBe(false);
});

test('a list’s views are saved in its file for the team, and Share… moves it into a folder of its own to share', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  // A Mobius server, stood in for: sync is on for databases/, and nothing is shared yet.
  await shell.evaluate(() => {
    const w = window as unknown as { shared: string[] };
    w.shared = [];
    Object.assign(window.mobius.serverSync!, {
      status: async () => ({ on: true, folders: ['databases', 'docs'] }),
      shares: async () => ({ shares: [] }),
      shareFolder: async (folder: string) => { w.shared.push(folder); return { id: 's9', folder }; },
    });
  });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const side = shell.getByRole('complementary', { name: 'Tables' });
  await side.locator('input[type="file"]').setInputFiles({ name: 'hotels.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  const page = shell.getByRole('region', { name: 'Database' });
  const grid = page.getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('row')).toHaveCount(4);
  await side.getByRole('button', { name: 'More for Data' }).click();
  await shell.getByRole('menuitem', { name: 'Keep as a list for a team' }).click();
  await expect(side.getByRole('button', { name: /^Data\s*List$/ })).toBeVisible();

  // Narrow the rows and sort them, then save that as a view: it is in the list's file, where the team gets it.
  const filter = page.getByRole('textbox', { name: 'Find rows' });
  await filter.fill('m');
  await expect(grid.getByRole('row')).toHaveCount(3);
  const price = grid.getByRole('columnheader', { name: 'Price' }).getByRole('button');
  await price.click();
  await price.click();
  await runTool(shell, 'Saved views…');
  await expect(shell.getByText('Views your team shares')).toBeVisible();
  await shell.getByRole('textbox', { name: 'Name for this view' }).fill('M, dearest first');
  await shell.getByRole('button', { name: 'Save', exact: true }).click();
  const folder = path.join(userData, 'workspace', 'databases');
  type Kept = { views?: { name: string; filter: string; sort: { column: string; desc: boolean } | null }[] };
  await expect.poll(() => (JSON.parse(fs.readFileSync(path.join(folder, 'Data.list.json'), 'utf8')) as Kept).views).toMatchObject([{ name: 'M, dearest first', filter: 'm', sort: { column: 'Price', desc: true } }]);
  await shell.keyboard.press('Escape');

  // Every row again; the view brings the filter and the sort back.
  await filter.fill('');
  await expect(grid.getByRole('row')).toHaveCount(4);
  await shell.getByRole('button', { name: /^File: hotels/ }).click();
  await shell.getByRole('menuitemcheckbox', { name: 'M, dearest first' }).click();
  await expect(grid.getByRole('row')).toHaveCount(3);
  await expect(page.getByRole('list', { name: 'Showing rows where' }).getByRole('listitem')).toHaveText(['“m”']);
  await expect(grid.getByRole('row').nth(1)).toContainText('Memmo');

  // Share…: the list moves into a folder of its own name, and that folder is what is shared.
  await side.getByRole('button', { name: 'More for Data' }).click();
  await shell.getByRole('menuitem', { name: 'Share…' }).click();
  await expect.poll(() => shell.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(['databases/Data']);
  expect(fs.existsSync(path.join(folder, 'Data', 'Data.list.json'))).toBe(true);
  expect(fs.existsSync(path.join(folder, 'Data.list.json'))).toBe(false);
  await expect(side.getByRole('button', { name: /^Data\s*List$/ })).toBeVisible();
  await expect(shell.getByRole('list', { name: 'Tables in Data/Data' })).toContainText('hotels');
});

test('cells copied from Sheets or Excel paste into the grid from the cell chosen, rows past the end are added, and one undo takes it all back', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const csv = 'Name,Status,Rooms\nCasa Amora,Booked,9\nLX Hotel,Maybe,40\nMemmo,Booked,41\n';
  await shell.getByRole('complementary', { name: 'Tables' }).locator('input[type="file"]').setInputFiles({ name: 'hotels.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const page = shell.getByRole('region', { name: 'Database' });
  const grid = page.getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('row')).toHaveCount(4);
  // From LX Hotel's Status: two columns, four lines (as Excel copies them, a quoted cell with a tab in it).
  await grid.getByRole('gridcell', { name: 'Maybe' }).click();
  await shell.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Booked\t44\r\nMaybe\t50\r\n"Sold\tout"\t12\r\nBooked\t7\r\n');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(grid.getByRole('row')).toHaveCount(6);
  const cells = async () => (await grid.getByRole('row').allInnerTexts()).slice(1).map((r) => r.split('\t').map((c) => c.trim()).filter(Boolean).join(' | '));
  await expect.poll(cells).toEqual(['Casa Amora | Booked | 9', 'LX Hotel | Booked | 44', 'Memmo | Maybe | 50', 'Sold out | 12', 'Booked | 7']);
  await expect(shell.getByText('Pasted 4 cells and 2 new rows')).toBeVisible();
  // One undo puts every cell back and takes the new rows away.
  await shell.getByRole('button', { name: 'Undo' }).last().click();
  await expect(grid.getByRole('row')).toHaveCount(4);
  await expect.poll(cells).toEqual(['Casa Amora | Booked | 9', 'LX Hotel | Maybe | 40', 'Memmo | Booked | 41']);
});

test('names link to the rows they name; Mobius adds a worked-out column when asked; a dashboard shows it', async () => {
  model = await startModel([
    callsTool('db-column', { database: 'Data', table: 'suppliers', name: 'Spent', kind: 'add', from: 'parts', link: 'Supplier', how: 'sum', column: 'Cost' }),
    says(['suppliers now shows what you spent with each.']),
    callsTool('db-column', { database: 'Data', table: 'suppliers', name: 'Orders', kind: 'add', from: 'parts', link: 'Supplier', how: 'count' }),
    says(['Added how many orders each has.']),
  ]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const shell = mobius.shell;
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell.waitForTimeout(400);
    await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `database-${name}.png`) });
  };
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Database');
  await shell.keyboard.press('Enter');
  const tables = shell.getByRole('complementary', { name: 'Tables' });
  const grid = shell.getByRole('region', { name: 'Database' }).getByLabel('Rows', { exact: true });
  const chips = grid.locator('.db-link');
  await tables.locator('input[type="file"]').setInputFiles({ name: 'suppliers.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,Contact\nVeltro,dana@veltro.example\nArdent,sam@ardent.example\n') });
  await expect(grid.getByRole('row')).toHaveCount(3);
  await tables.locator('input[type="file"]').setInputFiles({ name: 'parts.csv', mimeType: 'text/csv', buffer: Buffer.from('Part,Supplier,Cost\nPack,Veltro,21\nPlate,veltro,12.5\nCell,Ardent,28\nPane,Lumen,7\n') });
  await expect(grid.getByRole('row')).toHaveCount(5);

  // The table that has the names is picked already, and what is found is said before anything changes.
  const link = async () => {
    await grid.getByRole('columnheader', { name: 'Supplier' }).click({ button: 'right' });
    await shell.getByRole('menuitem', { name: 'Link to a table…' }).click();
  };
  await link();
  const dialog = shell.getByRole('dialog', { name: 'Link Supplier to a table' });
  await expect(dialog.getByRole('combobox', { name: 'Table to link to' })).toHaveValue('suppliers');
  await expect(dialog.getByRole('status')).toHaveText('2 of 3 names are in suppliers. Not there: Lumen.');
  await shot('link-names');
  await dialog.getByRole('button', { name: 'Link' }).click();
  await expect(chips).toHaveText(['Veltro', 'Veltro', 'Ardent', 'Lumen']);
  await expect(grid.locator('.db-link[data-unfound]')).toHaveText(['Lumen']);
  await shot('link-names-done');
  // Undone, the names are what they were; linked again, the missing one gets a row of its own.
  await shell.getByRole('button', { name: 'Undo' }).last().click();
  await expect(chips).toHaveCount(0);
  await expect(grid.getByRole('row', { name: /Plate/ })).toContainText('veltro');
  await link();
  await dialog.getByRole('checkbox', { name: 'Add it to suppliers' }).click();
  await dialog.getByRole('button', { name: 'Link' }).click();
  await expect(chips).toHaveText(['Veltro', 'Veltro', 'Ardent', 'Lumen']);
  await expect(grid.locator('.db-link[data-unfound]')).toHaveCount(0);

  // Asked in chat, Mobius adds the column; it is the person's to allow, and says what it does.
  await tables.getByRole('button', { name: /^suppliers/ }).click();
  await expect(grid.getByRole('row')).toHaveCount(4);
  const box = shell.getByRole('textbox', { name: 'Message Mobius' });
  const ask = async (words: string) => {
    if (!(await box.isVisible())) await shell.keyboard.press('Control+j');
    await box.fill(words);
    await box.press('Enter');
  };
  await ask('Show what I spent with each supplier');
  await expect(shell.getByText('Add up Cost of the parts that link here').first()).toBeVisible();
  await shot('column-asked');
  await shell.getByRole('group', { name: 'Approval needed: db.column' }).last().getByRole('button', { name: 'Allow once' }).click();
  const spent = grid.getByRole('columnheader', { name: 'Spent' });
  await expect(spent).toBeVisible();
  await expect(grid.getByRole('row', { name: /Veltro/ })).toContainText('33.5');
  const works = () => fs.readFileSync(path.join(userData, 'workspace', 'databases', 'Data.works.json'), 'utf8');
  expect(works()).toContain('"Spent"');
  await shot('column-made');
  // Asked for the next thing straight after Keep, on a computer slow to say what the last turn was: Keep is for the
  // one that was shown, and what comes next is still to be kept or discarded.
  await shell.evaluate(() => {
    const changes = window.mobius.changes, now = changes.lastTurn;
    changes.lastTurn = async (conversation) => { await new Promise((done) => { setTimeout(done, 700); }); return now(conversation); };
  });
  await shell.getByRole('button', { name: 'Keep', exact: true }).first().click();

  // A second one, discarded: it goes, and the first stays.
  await ask('And how many orders');
  await shell.getByRole('group', { name: 'Approval needed: db.column' }).last().getByRole('button', { name: 'Allow once' }).click();
  await expect(grid.getByRole('columnheader', { name: 'Orders' })).toBeVisible();
  await expect.poll(() => shell.evaluate(async () => JSON.stringify(await window.mobius.changes.keptTurns!()))).toContain('"databases/Data.works.json"');
  await shell.locator('.db-review').getByRole('button', { name: 'Discard' }).click();
  await expect(grid.getByRole('columnheader', { name: 'Orders' })).toHaveCount(0);
  await expect(spent).toBeVisible();
  expect(works()).not.toContain('"Orders"');

  // A dashboard's tile: any column beside each row, worked out or not, and one added up on top.
  await shell.evaluate(async () => {
    const views = (window as unknown as { mobius: { views: { createNotebook(n: string): Promise<unknown>; createPage(n: string, t: string): Promise<{ path: string }>; read(p: string): Promise<{ base: string }>; save(p: string, c: string, b: string): Promise<unknown> } } }).mobius.views;
    await views.createNotebook('Work');
    const page = await views.createPage('Work', 'Shop');
    const now = await views.read(page.path);
    await views.save(page.path, '{"version":1,"tiles":[{"id":"t1","kind":"database","size":"small","database":"Data","table":"suppliers"}]}', now.base);
  });
  await tables.getByRole('button', { name: 'Shop' }).click();
  const tile = shell.getByRole('list', { name: 'Tiles' }).locator('.view-tile');
  await expect(tile.locator('.view-tile-row').first()).toContainText('dana@veltro.example');
  await tile.getByRole('button', { name: 'More for suppliers' }).click();
  await shell.getByRole('menuitem', { name: 'Choose what it shows…' }).click();
  const choose = shell.getByRole('dialog', { name: 'What this tile shows' });
  await choose.getByRole('combobox', { name: 'Beside each row' }).selectOption('Spent');
  await choose.getByRole('combobox', { name: 'On top' }).selectOption('Spent');
  await shot('tile-choose');
  await choose.getByRole('button', { name: 'Show' }).click();
  await expect(tile.locator('.view-tile-count')).toHaveText('68.50 Spent');
  await expect(tile.locator('.view-tile-detail')).toHaveText(['33.50', '28.00', '7.00']);
  await shot('tile');
});
