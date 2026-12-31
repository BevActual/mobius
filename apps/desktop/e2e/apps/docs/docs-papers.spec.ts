import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { barShare, launch, removeTestData, runTool, type Launched } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

/** Papers cited in Docs (docs/design/docs.md, Citations), with doi.org, Crossref and the Citation Style Language project played by
 *  a server here, which sends styles made for Mobius's tests. */
const STYLES = path.join(import.meta.dirname, '../../../../../crates/mobius-workspace/src/papers/testdata');
let offline = false;
/** The styles asked for, in order. */
let styled: string[] = [];
const CELLS = { type: 'article-journal', title: 'Building better batteries', author: [{ family: 'Armand', given: 'M.' }, { family: 'Tarascon', given: 'J.-M.' }], issued: { 'date-parts': [[2008, 2]] }, 'container-title': 'Nature', volume: '451', page: '652-657', DOI: '10.1038/451652a' };
const CATHODES = { type: 'article-journal', title: 'Lithium batteries and cathode materials', author: [{ family: 'Whittingham', given: 'M. Stanley' }], issued: { 'date-parts': [[2004]] }, 'container-title': 'Chemical Reviews', volume: '104', page: '4271-4302', DOI: '10.1021/cr020731c' };

let server: http.Server;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  offline = false;
  styled = [];
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-papers-'));
  server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url ?? '');
    const json = (body: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.startsWith('/doi/')) { const p = [CELLS, CATHODES].find((x) => url.includes(x.DOI)); if (p) { json(p); return; } }
    if (url.startsWith('/crossref/works')) { json({ message: { items: [{ ...CELLS, type: 'journal-article', title: [CELLS.title], 'container-title': ['Nature'] }] } }); return; }
    if (url.startsWith('/csl/')) {
      const name = url.split('/').pop()!;
      styled.push(name);
      if (offline) { res.writeHead(503); res.end(); return; }
      const own = name.startsWith('locales-') ? fs.readFileSync(path.join(STYLES, 'words.xml'), 'utf8').replace('en-US', name.slice(8, 13)) : fs.readFileSync(path.join(STYLES, name === 'ieee.csl' ? 'numbers.csl' : 'author-date.csl'));
      res.writeHead(200, { 'content-type': 'text/plain' }); res.end(own); return;
    }
    if (url === '/paper') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>${CATHODES.title} | Chemical Reviews</title><meta name="citation_title" content="${CATHODES.title}"><meta name="citation_doi" content="${CATHODES.DOI}"><h1>${CATHODES.title}</h1>`); return; }
    res.writeHead(404); res.end();
  });
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await new Promise((r) => { server.close(r); server.closeAllConnections(); });
  removeTestData(userData);
});

const docFile = () => path.join(userData, 'workspace', 'docs', 'Work', 'Cells.md');
const text = () => fs.readFileSync(docFile(), 'utf8');

/** Docs with a document open in it, and a paper's own page open in the Browser. */
async function start() {
  fs.mkdirSync(path.dirname(docFile()), { recursive: true });
  fs.writeFileSync(docFile(), '# Cells\n\nThey age well.\n\nThey lose the most when pushed.\n');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  model = await startModel([]);
  mobius = await launch(`${origin}/paper`, { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_PAPERS_URL: origin } });
  const { shell } = mobius;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Docs');
  await shell.keyboard.press('Enter');
  const page = shell.getByRole('textbox', { name: 'Document text' });
  await shell.getByRole('complementary', { name: 'Documents' }).getByText('Cells', { exact: true }).click();
  await expect(page).toContainText('They age well.');
  return { shell, page, card: shell.getByRole('dialog', { name: 'Cite a paper' }) };
}

// The Browser's pages are the shell's.
test('a paper open in the Browser is cited from its page @shell', async () => {
  const { shell, page, card } = await start();
  await page.getByText('They lose the most').click();
  await shell.keyboard.press('End');
  await shell.keyboard.type(' [@');
  await card.getByRole('option', { name: /cathode materials.*Browser/ }).click();
  await expect(page.locator('.doc-cite')).toHaveText('(Whittingham, 2004)');
  await expect.poll(text).toContain('when pushed. [@whittingham2004]');
});

test('papers are found and cited at the cursor, and the reference list keeps itself right', async () => {
  const { shell, page, card } = await start();

  // From the Add menu, by its title: the web says what it could be, and the one picked is cited.
  await page.getByText('They age well.').click();
  await shell.keyboard.press('End');
  await shell.keyboard.press('ArrowLeft');
  await runTool(shell, 'Citation…');
  await expect(card.getByRole('combobox', { name: 'Find a paper' })).toBeFocused();
  await shell.keyboard.type('better batteries');
  await card.getByRole('option', { name: /Look up “better batteries” on the web/ }).click();
  await card.getByRole('group', { name: 'Which one is it?' }).getByRole('option', { name: /Building better batteries/ }).click();
  await expect(card).toHaveCount(0);
  await expect(page.locator('.doc-cite')).toHaveText('(Armand & Tarascon, 2008)');
  await expect(page.getByRole('heading', { name: 'References' })).toBeVisible();
  await expect(page.locator('.doc-ref')).toHaveCount(1);
  await expect.poll(text).toContain('They age well [@armand2008].');
  expect(text().trimEnd()).toMatch(/## References\n\n<!-- references: apa -->$/);

  // By its DOI, after typing `[@`.
  await page.getByText('They lose the most').click();
  await shell.keyboard.press('End');
  await shell.keyboard.type(' [@');
  await card.getByRole('combobox', { name: 'Find a paper' }).fill('https://doi.org/10.1021/cr020731c');
  await shell.keyboard.press('Enter');
  await expect(page.locator('.doc-cite').nth(1)).toHaveText('(Whittingham, 2004)');
  await expect(page.locator('.doc-ref')).toHaveText([/^Armand, M\., & Tarascon.*Nature/, /^Whittingham, M\. S\. \(2004\)/]);
  await expect.poll(text).toContain('when pushed. [@whittingham2004]');

  // Left without a paper, what was typed stays.
  await shell.keyboard.type(' [@');
  await expect(card).toBeVisible();
  await shell.keyboard.press('Escape');
  await expect(page).toContainText('[@');
  await shell.keyboard.press('Backspace');
  await shell.keyboard.press('Backspace');

  // A page, on the citation's own card.
  await page.locator('.doc-cite').nth(1).click();
  const cited = shell.getByRole('dialog', { name: 'Citation' });
  await cited.getByRole('textbox', { name: 'Page' }).fill('4275');
  await shell.keyboard.press('Enter');
  await expect(page.locator('.doc-cite').nth(1)).toHaveText('(Whittingham, 2004, p. 4275)');

  // Its details, corrected once, are right everywhere.
  await cited.getByRole('button', { name: 'Edit details…' }).click();
  const details = shell.getByRole('dialog', { name: 'Paper details' });
  await details.getByRole('textbox', { name: 'Year' }).fill('2005');
  await details.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.doc-cite').nth(1)).toHaveText('(Whittingham, 2005, p. 4275)');
  await expect(page.locator('.doc-ref').nth(1)).toContainText('(2005)');

  // Another style, for the whole document.
  expect([...new Set(styled)]).toEqual(['apa.csl', 'locales-en-US.xml']);
  offline = true;
  await page.getByRole('button', { name: 'Reference style: APA' }).click();
  await shell.getByRole('menu').getByText('IEEE', { exact: true }).click();
  await expect(page.locator('.doc-refs')).toContainText('The IEEE style is downloaded the first time it is used');
  offline = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.doc-cite').first()).toHaveText('[1]');
  await expect.poll(text).toContain('<!-- references: ieee -->');

  // The Word copy has the words.
  await barShare(shell).click();
  await shell.getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  // Mobius asks first about papers not looked up since they changed (second-look.md).
  await shell.getByRole('dialog', { name: 'Before you share' }).getByRole('button', { name: 'Share anyway' }).click();
  await expect(shell.getByRole('status').filter({ hasText: 'Saved to Exports/Cells.docx' })).toBeVisible();

  // The last citation of a paper taken out, it leaves the list.
  await page.locator('.doc-cite').first().click();
  await cited.getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.doc-ref')).toHaveCount(1);
  await expect(page.locator('.doc-ref')).toContainText('Whittingham');
  await expect(page.locator('.doc-cite')).toHaveText('[1, p. 4275]');
  await expect.poll(text).not.toContain('armand');
});
