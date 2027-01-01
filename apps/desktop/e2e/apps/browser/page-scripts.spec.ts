import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright';

/** What Mobius sees on a page and does there, run as the app runs it, in a plain page: the two scripts of mobius-browser. */
const script = (name: string) => fs.readFileSync(new URL(`../../../../../crates/mobius-browser/src/${name}`, import.meta.url), 'utf8');
interface Looked { lines: string[]; over: string | null; next: number | null; marks: number[][]; covers: number[][]; top: number }
interface Did { ok: boolean; what: string; final?: boolean; person?: boolean }

let page: Page;
let browser: Browser;
// On Windows, Edge, which every Windows has; elsewhere the Chromium the tests use.
test.beforeAll(async () => { browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : { args: ['--no-sandbox'], ...(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}) }); });
test.beforeEach(async () => { page = await browser.newPage(); });
test.afterEach(async () => { await page.close(); });
test.afterAll(async () => { await browser.close(); });

const look = (from = 0, most = 20_000) => page.evaluate(`(${script('page_look.js')})(${JSON.stringify({ from, most })})`) as Promise<Looked>;
const act = (step: object) => page.evaluate(`(${script('page_act.js')})(${JSON.stringify(step)})`) as Promise<Did>;
/** The number of the one thing whose line holds these words. */
const find = async (words: string): Promise<number> => {
  const lines = (await look()).lines.filter((l) => /^\[\d+\]/.test(l) && l.includes(words));
  expect(lines, `${words} in ${JSON.stringify(lines)}`).toHaveLength(1);
  return Number(/^\[(\d+)\]/.exec(lines[0]!)![1]);
};
const out = () => page.locator('#out').textContent();

const CLAIM = `<!doctype html><html lang="en"><title>New claim</title><style>.hid{opacity:0;position:absolute;width:1px;height:1px}</style><p id="out">idle</p>
<h1>New <em>claim</em></h1><p>Fill in every box. <a href="#help">Help</a> is near.</p>
<form onsubmit="event.preventDefault();out.textContent='sent '+[what.value,kind.value,day.value,usual.checked,[...receipts.files].map(f=>f.name+f.size).join()].join('|')">
<label for="what">What was it for?</label><input id="what" required oninput="seen.textContent=this.value"><span id="seen"></span>
<label>Category <select id="kind"><option value="">Choose</option><option value="eq">Equipment</option><option value="tr">Travel</option></select></label>
<label>Date <input id="day" type="date"></label>
<label><input id="usual" type="checkbox" class="hid"><span>Usual account</span></label>
<label><input id="agree" type="checkbox"> I agree to the terms</label>
<input id="receipts" type="file" multiple accept=".pdf" aria-label="Receipts">
<div id="note" contenteditable aria-label="Note">Old</div>
<button type="button" onclick="out.textContent='more'">Show more</button><button type="button" onclick="out.textContent='gone'">Delete draft</button>
<button>Send claim</button></form>`;

test('a page is told in order, each thing with a number, its kind, name and what it holds', async () => {
  await page.setContent(CLAIM);
  const { lines } = await look();
  expect(lines).toContain('# New claim');
  expect(lines).toContain('Fill in every box.');
  const plain = lines.map((l) => l.replace(/^\[\d+\]/, '[n]'));
  for (const line of ['[n] link "Help"', '[n] text box "What was it for?" empty, needed', '[n] list "Category" = "Choose", of "Choose", "Equipment", "Travel"', '[n] date box "Date" empty', '[n] checkbox "Usual account" off', '[n] file box "Receipts" empty, takes several, takes .pdf', '[n] text box "Note" = "Old"', '[n] button "Send claim"']) expect(plain).toContain(line);
  // The same thing keeps its number, and a long page comes in parts.
  const again = await look();
  expect(again.lines).toEqual(lines);
  const first = await look(0, 120);
  expect(first.next).toBeGreaterThan(0);
  expect((await look(first.next!)).lines[0]).toBe(lines[first.next!]);
});

test('a form is filled by number, and only the person lets it be sent', async () => {
  await page.setContent(CLAIM);
  expect(await act({ do: 'fill', n: await find('What was it for?'), text: 'Client visit' })).toMatchObject({ ok: true });
  expect(await page.locator('#seen').textContent(), 'the page heard the typing').toBe('Client visit');
  expect((await act({ do: 'pick', n: await find('Category'), option: 'travel' })).what).toContain('"Travel"');
  expect((await act({ do: 'pick', n: await find('Category'), option: 'Meals' })).what).toContain('there is no choice "Meals"');
  expect((await act({ do: 'fill', n: await find('"Date"'), text: 'December 9' })).what).toContain('write it as 2027-01-31');
  expect(await act({ do: 'fill', n: await find('"Date"'), text: '2026-12-09' })).toMatchObject({ ok: true });
  expect(await act({ do: 'tick', n: await find('Usual account'), on: true })).toMatchObject({ ok: true });
  expect(await act({ do: 'fill', n: await find('"Note"'), text: 'Three receipts' })).toMatchObject({ ok: true, what: expect.stringContaining('Three receipts') });
  const pdf = (name: string) => ({ name, type: 'application/pdf', data: Buffer.from('%PDF').toString('base64') });
  expect(await act({ do: 'attach', n: await find('Receipts'), files: [pdf('Train.pdf'), pdf('Hotel.pdf')] })).toMatchObject({ ok: true });
  expect((await look()).lines.join('\n')).toContain('holds "Train.pdf", "Hotel.pdf"');
  // Agreeing, sending and deleting are the person's yes, by the button and by Enter.
  for (const step of [{ do: 'press', n: await find('Send claim') }, { do: 'tick', n: await find('I agree'), on: true }, { do: 'press', n: await find('Delete draft') }, { do: 'key', n: await find('What was it for?'), key: 'Enter' }]) expect(await act(step), JSON.stringify(step)).toMatchObject({ ok: false, final: true });
  expect(await out()).toBe('idle');
  expect(await act({ do: 'press', n: await find('Show more') })).toMatchObject({ ok: true });
  expect(await out()).toBe('more');
  expect(await act({ do: 'press', n: await find('Send claim'), agreed: true })).toMatchObject({ ok: true });
  expect(await out()).toBe('sent Client visit|tr|2026-12-09|true|Train.pdf4,Hotel.pdf4');
});

test('passwords, codes and card numbers are never read or typed, and their forms are the person’s', async () => {
  await page.setContent(`<html lang="en"><form onsubmit="event.preventDefault();document.title='in'"><label>Email <input type="email"></label><label>Password <input type="password" value="hunter2"></label><button>Sign in</button></form>
    <form onsubmit="event.preventDefault();document.title='paid'"><input name="cardnumber" placeholder="Card number" value="4111111111111111"><input autocomplete="one-time-code" aria-label="Code we sent"><button>Continue</button></form>`);
  const seen = await look();
  const text = JSON.stringify(seen);
  expect(text).not.toContain('hunter2');
  expect(text).not.toContain('4111');
  expect(seen.lines.filter((l) => l.includes('filled, kept from Mobius'))).toHaveLength(2);
  expect(seen.covers, 'covered in a picture too').toHaveLength(2);
  for (const words of ['"Password"', 'Card number', 'Code we sent']) expect(await act({ do: 'fill', n: await find(words), text: '1' })).toMatchObject({ ok: false, person: true });
  // Not even with a yes: signing in is done by the person, on the page.
  expect(await act({ do: 'press', n: await find('Sign in'), agreed: true })).toMatchObject({ ok: false, person: true });
  expect(await act({ do: 'press', n: await find('Continue') })).toMatchObject({ ok: false, final: true });
  expect(await page.title()).toBe('');
});

test('what a button does is judged by its words, its form and its language', async () => {
  const buttons: Record<string, boolean> = { 'Place order': true, 'Book now': true, 'Cancel booking': true, 'Save changes': true, 'Unsubscribe': true, Cancel: false, Next: false, 'Add to basket': false, 'January 12': false, Filters: false, Details: false };
  await page.setContent(`<html lang="en">${Object.keys(buttons).map((b) => `<button>${b}</button>`).join('')}<button class="x" style="width:30px;height:30px"></button><a href="/orders">Order history</a><a href="/item/delete">Delete this item</a><p lang="de"><button>Löschen</button></p>
    <form role="search"><input aria-label="Find"><button>Search</button></form><form method="post"><input aria-label="Name"><button>Odd words</button></form>`);
  for (const [name, final] of Object.entries(buttons)) expect(await act({ do: 'press', n: await find(`button "${name}"`) }), name).toMatchObject(final ? { ok: false, final: true } : { ok: true });
  for (const name of ['button ""', 'Delete this item', 'Löschen', 'Odd words']) expect(await act({ do: 'press', n: await find(name) }), name).toMatchObject({ ok: false, final: true });
});

test('a box over the page is seen alone, and parts of a page, pages inside it and its edges are reached', async () => {
  await page.setContent(`<html lang="en"><p id="out">idle</p><my-part></my-part><iframe title="Chat" srcdoc="<button onclick=&quot;this.textContent='Pressed'&quot;>Inside</button>"></iframe><div style="height:3000px"></div><a href="#x">Far down</a><div role="button" tabindex="0" onclick="out.textContent='row'">Row one <button onclick="event.stopPropagation()">Options</button></div>
    <script>document.querySelector('my-part').attachShadow({ mode: 'open' }).innerHTML = '<button onclick="document.getElementById(\\'out\\').textContent=\\'part\\'">In a part</button>'</script>`);
  await page.waitForFunction(() => document.querySelector('iframe')!.contentDocument?.querySelector('button'));
  await act({ do: 'press', n: await find('In a part') });
  expect(await out()).toBe('part');
  await act({ do: 'press', n: await find('"Inside"') });
  expect((await look()).lines.join('\n')).toContain('"Pressed"');
  expect(await act({ do: 'scroll', to: 'down' })).toMatchObject({ ok: true });
  expect((await look()).top).toBeGreaterThan(300);
  await act({ do: 'press', n: await find('Row one') });
  expect(await out()).toBe('row');
  await page.evaluate(() => { const d = document.createElement('dialog'); d.innerHTML = '<h2>Leave?</h2><button>Close</button>'; document.body.append(d); d.showModal(); });
  const over = await look();
  expect(over.over).toContain('Leave?');
  expect(over.lines).toHaveLength(2);
  expect(await act({ do: 'press', n: 999 })).toMatchObject({ ok: false, what: expect.stringContaining('look at it again') });
});

test('what an address carries that is secret stays out of what Mobius is told', async () => {
  await page.route('https://bad.example/**', (r) => r.fulfill({ contentType: 'text/html', body: '<p>In</p>' }));
  await page.goto('https://bad.example/in?user=ada&password=hunter2&token=abc');
  expect((await look() as Looked & { url: string }).url).toBe('https://bad.example/in?user=ada&password=kept-from-Mobius&token=kept-from-Mobius');
});
