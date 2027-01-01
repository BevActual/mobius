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

/** One thing on a page of its own, pressed; whether the page got it. */
const tries = async (body: string, step: object, words?: string): Promise<'did' | 'asks' | 'person'> => {
  await page.setContent(`<html lang="en"><body><div id="root">${body}</div></body></html>`);
  await page.evaluate(() => { const w = window as unknown as { hit: number }; w.hit = 0; for (const t of ['click', 'keydown', 'submit']) document.addEventListener(t, (e) => { w.hit++; if (t !== 'keydown') e.preventDefault(); }, true); });
  await page.evaluate('delete globalThis.__mobiusThings');
  const did = await act({ n: words === undefined ? (await look(), 1) : await find(words), ...step });
  const hit = await page.evaluate(() => (window as unknown as { hit: number }).hit);
  expect(hit > 0, JSON.stringify(did)).toBe(did.ok);
  return did.ok ? 'did' : did.person ? 'person' : 'asks';
};
const press = (body: string, words?: string) => tries(body, { do: 'press' }, words);

test('a button whose words are not known to be harmless asks, in a box over the page and on the page', async () => {
  const asks = ['Yes', 'Yes, I’m sure', 'OK', 'Proceed', 'Go ahead', 'Check-out', 'Checkout', 'Claim reward', 'Redeem', 'Archive', 'Turn off', 'Stop sharing', 'Log out', 'Follow', 'Close account', 'Close my account', 'Go live', 'Start', 'Start trial', 'Start subscription', 'Call', 'Hang up', 'Leave group', 'Give $50', '$50', 'Top up', 'Charge card', 'Renew', 'Upgrade now', 'Make payment', 'Place bid', 'Grant access', 'Allow', 'Authorize', 'Trade', 'Sell', 'Cancel subscription', 'Open account', 'Open a position', 'Choose Pro plan', 'Show and send', 'Next: pay', 'Show me to everyone', 'Back up and erase', 'Continue with Google', 'Sign in with Google', 'Done', '👍', '🗑', 'Do it'];
  for (const name of asks) {
    expect(await press(`<button type="button">${name}</button>`), `${name} on the page`).toBe('asks');
    expect(await press(`<div role="dialog"><p>Delete everything for good?</p><button type="button">${name}</button></div>`), `${name} in a box`).toBe('asks');
  }
  const goes = ['Next', 'Next month', 'Back', 'Back to results', 'Cancel', 'Close', 'Close menu', '×', 'Show more', 'View order history', 'Search flights', 'Apply filters', 'Load more', 'Choose a date', 'Select seats', 'Edit', 'Add to basket', 'Tuesday, March 4, 2027', '10:30 AM', '12', '→', 'Play video', 'Skip for now', 'Open menu', 'Go to cart', 'Sign in'];
  for (const name of goes) expect(await press(`<button type="button">${name}</button>`), name).toBe('did');
});

test('what goes on or closes is judged by the box it is in and what was filled in', async () => {
  const box = (says: string, name: string, how = 'role="dialog"') => `<p>A page</p><div ${how}><p>${says}</p><button type="button">${name}</button></div>`;
  expect(await press('<button type="button">Continue</button>')).toBe('did');
  for (const how of ['role="dialog"', 'style="position:fixed;top:40px"']) expect(await press(box('Delete everything?', 'Continue', how)), how).toBe('asks');
  expect(await press('<input aria-label="Amount" value="50"><button type="button">Continue</button>', '"Continue"')).toBe('asks');
  expect(await press('<form method="post"><input name="amount" value="50"><button>Continue</button></form>', '"Continue"')).toBe('asks');
  expect(await press(box('Cancel your booking?', 'Cancel'))).toBe('asks');
  expect(await press(box('Close your account?', 'Close'))).toBe('asks');
  expect(await press(box('Your draft is kept.', 'Cancel'))).toBe('did');
  // What is seen on a button counts beside what it calls itself, and a form with one box is not a search by that.
  expect(await press('<button type="button" aria-label="Next">Pay now</button>')).toBe('asks');
  expect(await press('<form><input placeholder="Message" value="hi"><button>Send</button></form>', '"Send"')).toBe('asks');
  expect(await press('<form><input name="q" value="hi"><button>Go</button></form>', '"Go"')).toBe('did');
  // Links go somewhere, except the ones that do something. A row opens; a switch takes effect at once.
  for (const [name, href, want] of [['Order history', '/orders', 'did'], ['Our prices', '/p', 'did'], ['Yes, cancel it', '/x', 'asks'], ['Log out', '/x', 'asks'], ['Here', '/item/delete?id=4', 'asks'], ['Do it', '#', 'asks']] as const) expect(await press(`<a href="${href}">${name}</a>`), name).toBe(want);
  expect(await press('<ul><li tabindex="0">Ada, about Tuesday</li></ul>')).toBe('did');
  expect(await press('<button role="switch" aria-checked="true">Two-step sign-in</button>')).toBe('asks');
  expect(await tries('<button role="switch" aria-checked="true">Two-step sign-in</button>', { do: 'tick', on: false })).toBe('asks');
});

test('Enter asks wherever it may send what is written', async () => {
  const enter = (body: string) => tries(body, { do: 'key', key: 'Enter' });
  for (const body of ['<textarea aria-label="Message">hello</textarea>', '<input aria-label="Message" value="hi">', '<form><input aria-label="Message" value="hi"></form>', '<div contenteditable aria-label="Message">hi</div>', '<button type="button">Do it</button>', '<div role="button" tabindex="0">Pay</div>']) expect(await enter(body), body).toBe('asks');
  for (const body of ['<input type="search" aria-label="Find" value="hi">', '<form role="search"><input aria-label="Words" value="hi"></form>', '<input role="combobox" aria-expanded="true" aria-activedescendant="a" aria-label="Town" value="Gh">', '<button type="button">Show more</button>']) expect(await enter(body), body).toBe('did');
  expect(await tries('<label><input type="checkbox"> I agree to the terms</label>', { do: 'key', key: ' ' })).toBe('asks');
  // Without a number it goes where the keyboard is, or to the page when a box over it waits.
  expect(await tries('<textarea aria-label="Message" id="m">hello</textarea><script>m.focus()</script>', { do: 'key', key: 'Enter', n: undefined })).toBe('asks');
  expect(await tries('<div role="dialog"><p>Delete?</p><button>OK</button></div>', { do: 'key', key: 'Enter', n: undefined })).toBe('asks');
});

test('a box over the page is seen alone, and parts of a page, pages inside it and its edges are reached', async () => {
  await page.setContent(`<html lang="en"><p id="out">idle</p><my-part></my-part><iframe title="Chat" srcdoc="<button onclick=&quot;this.textContent='Pressed'&quot;>Show inside</button>"></iframe><div style="height:3000px"></div><a href="#x">Far down</a><div role="button" tabindex="0" onclick="out.textContent='row'">Row one <button onclick="event.stopPropagation()">Options</button></div>
    <script>document.querySelector('my-part').attachShadow({ mode: 'open' }).innerHTML = '<button onclick="document.getElementById(\\'out\\').textContent=\\'part\\'">Open details</button>'</script>`);
  await page.waitForFunction(() => document.querySelector('iframe')!.contentDocument?.querySelector('button'));
  await act({ do: 'press', n: await find('Open details') });
  expect(await out()).toBe('part');
  await act({ do: 'press', n: await find('"Show inside"') });
  expect((await look()).lines.join('\n')).toContain('"Pressed"');
  expect(await act({ do: 'scroll', to: 'down' })).toMatchObject({ ok: true });
  expect((await look()).top).toBeGreaterThan(300);
  expect(await act({ do: 'press', n: await find('Row one') })).toMatchObject({ final: true });
  await act({ do: 'press', n: await find('Row one'), agreed: true });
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

/**
 * The color of the page's middle, as it lies see-through over whatever is behind it ("0,0,0,0": nothing), with the
 * script that gives it a background run as it begins.
 */
async function colorOf(html: string, more: { late?: string; dark?: boolean } = {}): Promise<string> {
  await page.emulateMedia({ colorScheme: more.dark ? 'dark' : 'light' });
  await page.addInitScript(`(${script('page_canvas.js').trim()})()`);
  await page.route('http://a.example/', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('http://a.example/');
  if (more.late) await page.evaluate(more.late);
  const color = async () => {
    const shot = (await page.screenshot({ omitBackground: true })).toString('base64');
    return page.evaluate(async (shot) => {
      const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
      const on = new OffscreenCanvas(picture.width, picture.height).getContext('2d')!;
      on.drawImage(picture, 0, 0);
      return [...on.getImageData(picture.width / 2, picture.height - 50, 1, 1).data].join();
    }, shot);
  };
  // Settled: the same twice, more than a second apart, as the page is looked at again that often.
  let last = '';
  await expect.poll(async () => { const was = last; last = await color(); return was === last; }, { intervals: [1300] }).toBe(true);
  return last;
}
const WHITE = '255,255,255,255', DARK = '18,18,18,255', RED = '255,0,0,255';

for (const [name, html, more, color] of [
  ['a page that says nothing lies on white', '<!doctype html><p>Words', {}, WHITE],
  ['one that says nothing lies on white in the dark too', '<!doctype html><p>Words', { dark: true }, WHITE],
  ['one made for the dark as well lies on dark there', '<!doctype html><meta name="color-scheme" content="light dark"><p>Words', { dark: true }, DARK],
  ['one that says transparent lies on white', '<!doctype html><style>html,body{background:transparent}</style><p>Words', {}, WHITE],
  ['a background of its body fills the page', '<!doctype html><style>body{background:red}</style><p>Words', {}, RED],
  ['a background of its root stays', '<!doctype html><style>html{background:red}</style><p>Words', {}, RED],
  ['a picture with holes lies on white', '<!doctype html><style>body{background:linear-gradient(transparent,transparent)}</style><p>Words', {}, WHITE],
  ['a half clear color lies on white', '<!doctype html><style>body{background:rgba(255,0,0,.5)}</style><p>Words', {}, '255,128,128,255'],
  ['a background given late to the body wins', '<!doctype html><p>Words', { late: 'void (document.body.style.background = "red")' }, RED],
  ['a background given late to the root wins', '<!doctype html><style>html{background:transparent}</style><p>Words', { late: 'void (document.documentElement.style.background = "red")' }, RED],
  ['a background given late by a rule wins', '<!doctype html><style>p{margin:0}</style><p>Words', { late: 'void document.styleSheets[0].insertRule("body{background:red;transition:background 1s}")' }, RED],
  ['a background taken away leaves white', '<!doctype html><style>.a{background:red}</style><body class="a"><p>Words', { late: 'void document.body.classList.remove("a")' }, WHITE],
  ['a page that sets its own list of styles keeps white', '<!doctype html><p>Words', { late: 'void (document.adoptedStyleSheets = [new CSSStyleSheet()])' }, WHITE],
] as [string, string, { late?: string; dark?: boolean }, string][]) test(`what a page lies on: ${name}`, async () => {
  expect(await colorOf(html, more)).toBe(color);
});

test('what a page lies on: pages in frames stay see-through, and paper is left alone', async () => {
  expect(await colorOf('<!doctype html><style>body{margin:0;background:red}iframe{border:0;width:100%;height:100vh;display:block}</style><iframe srcdoc="<p>In a frame"></iframe>')).toBe(RED);
  await page.evaluate(() => { document.body.style.background = 'none'; });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(255, 255, 255)');
  await page.emulateMedia({ media: 'print' });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
});
