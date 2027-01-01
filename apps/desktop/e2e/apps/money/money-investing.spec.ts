import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { says, startModel, type ModelFixture } from '../../model-fixture';

/** Investing in Finance, with a stand-in for Alpaca on this computer: no real account, price or order is ever touched. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture;
let userData: string;
let alpaca: Alpaca;
let market: Polymarket;
const folder = () => path.join(userData, 'workspace', 'money', 'Home');
const bookFile = () => path.join(folder(), 'Household.json');
const book = () => JSON.parse(fs.readFileSync(bookFile(), 'utf8')) as { trades?: { symbol: string; shares: number; amount: number; sold?: boolean }[]; watching?: { symbol: string }[]; following?: { slug: string; name: string }[] };

const BOOK = { version: 1, currency: 'USD', accounts: [{ id: 'chk', name: 'Checking', kind: 'checking', opening: 300000 }], categories: [], rules: [] };
const TRADES = [
  { id: 's1', on: '2026-03-02', symbol: 'HBR', name: 'Harbor Semiconductors', shares: 2, amount: 242000 },
  { id: 's2', on: '2026-07-20', symbol: 'HBR', name: 'Harbor Semiconductors', shares: 28, amount: 542360 },
  { id: 's3', on: '2025-11-03', symbol: 'TMF', name: 'Total Market Fund', shares: 62.4, amount: 1860000 },
  { id: 's4', on: '2026-02-10', symbol: 'ALDR', name: 'Alder Foods', shares: 110, amount: 616000 },
];
/** Now, the evening before, and where it was a year ago. */
const PRICES: Record<string, [string, number, number, number]> = {
  HBR: ['Harbor Semiconductors Common Stock', 214.36, 209.95, 118], TMF: ['Total Market Fund', 281.5, 280.32, 236], ALDR: ['Alder Foods Common Stock', 57.8, 58, 52],
  CDR: ['Cedar Robotics Common Stock', 88.42, 85.51, 61], FJRD: ['Fjord Shipping', 126.9, 126.14, 108],
  ORCH: ['Orchard Tools Common Stock', 89.4, 89, 60], VTI: ['Vanguard Total Stock Market ETF', 331.2, 330.5, 290],
};
const KEY = 'PKSTANDIN1234', SECRET = 'stand-in-secret';

interface Order { id: string; client_order_id: string; symbol: string; side: string; type: string; qty?: string; notional?: string; limit_price?: string; stop_price?: string; status: string; filled_qty: string; filled_avg_price: string | null; submitted_at: string; filled_at: string | null }
interface Alpaca { url: string; asked: string[]; orders: Order[]; open: boolean; close: () => Promise<void> }
async function startAlpaca(): Promise<Alpaca> {
  // A trading day is New York's: in the evening there it is tomorrow in UTC already.
  const at = new Date().toISOString(), today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  let cash = 100000;
  const held = new Map<string, { shares: number; paid: number }>();
  /** A wavy way from a year ago's price to last evening's, the same each time. */
  const price = (s: string, days: number) => { const [, , before, old] = PRICES[s]!, part = 1 - Math.min(1, days / 366); return Math.round((old + (before - old) * part + Math.sin(days / 9 + s.length + before) * before * 0.035 * Math.min(1, days / 12) + Math.sin(days / 2.3) * before * 0.012 * Math.min(1, days / 4)) * 100) / 100; };
  /** Orchard falls 11% in a day every 40 trading days, the last one included, and climbs back; the fund rises 5% a year. */
  const long = (s: string, k: number) => { const since = (40 - (k % 40)) % 40; return s === 'VTI' ? 330 * 1.05 ** (-k / 252) : 100 * 1.02 ** (-k / 252) * (0.89 + 0.11 * Math.min(1, since / 25)); };
  const me: Alpaca = { url: '', asked: [], orders: [], open: true, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }) };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    let body = '';
    req.on('data', (d: Buffer) => { body += String(d); });
    req.on('end', () => {
      const say = (v: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
      me.asked.push(`${req.method} ${url.pathname}`);
      if (req.headers['apca-api-key-id'] !== KEY || req.headers['apca-api-secret-key'] !== SECRET) { say({ message: 'forbidden.' }, 403); return; }
      const symbols = (url.searchParams.get('symbols') ?? '').split(',').filter((s) => s in PRICES);
      const worth = [...held].reduce((n, [s, h]) => n + h.shares * PRICES[s]![1], 0);
      if (url.pathname === '/v2/account') say({ cash: cash.toFixed(2), equity: (cash + worth).toFixed(2), last_equity: '100000', trading_blocked: false, account_blocked: false });
      else if (url.pathname === '/v2/positions') say([...held].map(([symbol, h]) => ({ symbol, asset_class: 'us_equity', qty: String(h.shares), cost_basis: h.paid.toFixed(2), market_value: (h.shares * PRICES[symbol]![1]).toFixed(2), current_price: String(PRICES[symbol]![1]), lastday_price: String(PRICES[symbol]![2]) })));
      else if (url.pathname === '/v2/clock') say({ is_open: me.open, next_open: `${today}T14:30:00Z`, next_close: `${today}T21:00:00Z` });
      else if (url.pathname === '/v2/assets') say(Object.entries(PRICES).map(([symbol, p]) => ({ symbol, name: p[0], tradable: true, fractionable: symbol !== 'FJRD' })));
      else if (url.pathname === '/v2/account/portfolio/history') say({ timestamp: Array.from({ length: 20 }, (_, i) => Math.floor(Date.now() / 1000) - (20 - i) * 86_400), equity: Array.from({ length: 20 }, (_, i) => (i < 3 ? 0 : 100000 + Math.sin(i) * 300)) });
      else if (url.pathname === '/v2/stocks/snapshots') say(Object.fromEntries(symbols.map((s) => [s, { latestTrade: { t: at, p: PRICES[s]![1] }, dailyBar: { t: `${today}T05:00:00Z`, c: PRICES[s]![1] }, prevDailyBar: { c: PRICES[s]![2] } }])));
      else if (url.pathname === '/v2/stocks/bars') {
        const from = Date.parse(url.searchParams.get('start')!), day = url.searchParams.get('timeframe') === '1Day', step = day ? 86_400_000 : 300_000, end = Math.min(Date.now() - 960_000, Date.parse(url.searchParams.get('end') ?? '') || Infinity);
        const quarters = (s: string) => { const out = []; for (let y = 2016; ; y++) for (const m of ['01', '04', '07', '10']) { const t = `${y}-${m}-01T05:00:00Z`; if (Date.parse(t) >= end) return out; out.push({ t, c: PRICES[s]![2], vw: PRICES[s]![2], v: 1e8 }); } };
        const rules = day && url.searchParams.get('adjustment') === 'all';
        const list = (s: string) => { if (url.searchParams.get('timeframe') === '3Month') return quarters(s); const out = []; for (let t = day ? from + 5 * 3_600_000 : from; t < end; t += step) { const w = new Date(t).getUTCDay(); if (w === 0 || w === 6) continue; const back = (Date.now() - t) / 86_400_000; out.push({ t: new Date(t).toISOString().replace('.000', ''), c: price(s, back), v: 1e6 + Math.abs(Math.sin(back * 3)) * 2e6 }); } return s === 'ORCH' || s === 'VTI' ? out.map((b, i) => ({ ...b, c: long(s, out.length - 1 - i), o: long(s, out.length - 1 - i) })) : rules ? out.map((b) => ({ ...b, o: b.c })) : out; };
        // Two answers to a question, as the real one does for a long list.
        const second = url.searchParams.get('page_token') === 'more', half = Math.ceil(symbols.length / 2);
        say({ bars: Object.fromEntries((second ? symbols.slice(half) : symbols.slice(0, half)).map((s) => [s, list(s)])), next_page_token: second || symbols.length < 2 ? null : 'more' });
      } else if (url.pathname === '/v1/corporate-actions') say({ corporate_actions: { forward_splits: [{ symbol: 'HBR', new_rate: 10, old_rate: 1, ex_date: '2026-06-15' }].filter((x) => symbols.includes(x.symbol)) }, next_page_token: null });
      else if (url.pathname === '/v2/orders:by_client_order_id') { const o = me.orders.find((x) => x.client_order_id === url.searchParams.get('client_order_id')); if (o) say(o); else say({ message: 'order not found' }, 404); }
      else if (url.pathname === '/v2/orders' && req.method === 'GET') say([...me.orders].reverse());
      else if (url.pathname === '/v2/orders' && req.method === 'POST') {
        const o = JSON.parse(body) as Order;
        if (me.orders.some((x) => x.client_order_id === o.client_order_id)) { say({ message: 'client_order_id must be unique' }, 422); return; }
        const now = o.type === 'market' && me.open, p = PRICES[o.symbol]![1], shares = o.qty ? Number(o.qty) : Number(o.notional) / p;
        const made: Order = { ...o, id: `order-${me.orders.length + 1}`, status: now ? 'filled' : 'accepted', filled_qty: now ? String(shares) : '0', filled_avg_price: now ? String(p) : null, submitted_at: at, filled_at: now ? at : null };
        me.orders.push(made);
        if (now) { const h = held.get(o.symbol) ?? { shares: 0, paid: 0 }, sign = o.side === 'buy' ? 1 : -1; cash -= sign * shares * p; h.paid = sign > 0 ? h.paid + shares * p : h.paid * (1 - shares / h.shares); h.shares += sign * shares; if (h.shares > 1e-6) held.set(o.symbol, h); else held.delete(o.symbol); }
        say(made);
      } else if (url.pathname.startsWith('/v2/orders/') && req.method === 'DELETE') { const o = me.orders.find((x) => url.pathname.endsWith(x.id)); if (o) o.status = 'canceled'; res.writeHead(204); res.end(); }
      else say({ message: 'not found' }, 404);
    });
  });
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  me.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return me;
}

/** A stand-in for the SEC: Orchard's sales grow 10% a year, and Cedar's shrink. */
async function startSec(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const say = (v: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
    const span = /\/us-gaap\/Revenues\/USD\/CY(\d{4})Q(\d)\.json$/.exec(req.url!);
    if (req.url === '/files/company_tickers.json') say({ 0: { cik_str: 1, ticker: 'ORCH', title: 'Orchard Tools' }, 1: { cik_str: 2, ticker: 'CDR', title: 'Cedar Robotics' } });
    else if (span) { const y = Number(span[1]), end = `${y}-${['03-31', '06-30', '09-30', '12-31'][Number(span[2]) - 1]}`; if (Date.parse(end) > Date.now() - 40 * 86_400_000) say({}, 404); else say({ data: [{ cik: 1, end, val: 1e8 * 1.1 ** (y - 2015) }, { cik: 2, end, val: 1e8 * 0.95 ** (y - 2015) }] }); }
    else say({}, 404);
  });
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }) };
}

interface Polymarket { url: string; asked: string[]; close: () => Promise<void> }
/** A stand-in for Polymarket US: one event with four answers, and one question of its own. */
async function startPolymarket(): Promise<Polymarket> {
  const DAY = 86_400_000, usd = (n: number) => ({ value: n.toFixed(3), currency: 'USD' });
  const make = (slug: string, title: string, question: string, now: number, more: object = {}) => ({ slug, title, question, now, active: true, closed: false, hidden: false, status: 'MARKET_STATUS_OPEN', endDate: '2027-03-17T18:00:00Z',
    description: 'Yes, if the Fed lowers its rate at or before its meeting on March 17. The Fed’s own statement settles it.', bestBidQuote: usd(Math.max(0, now - 0.01)), bestAskQuote: usd(now),
    marketSides: [{ id: '1', long: true, description: 'Yes', price: now.toFixed(3), quote: usd(now) }, { id: '2', long: false, description: 'No', price: (1 - now).toFixed(3) }], ...more });
  const events = [
    { slug: 'fed-cut', title: 'When will the Fed cut rates?', closed: false, markets: [make('fed-january', 'By January', 'Will the Fed cut rates by January?', 0, { closed: true, status: 'MARKET_STATUS_RESOLVED' }), make('fed-march', 'By March', 'Will the Fed cut rates by March?', 0.62), make('fed-may', 'By May', 'Will the Fed cut rates by May?', 0.81), make('fed-july', 'By July', 'Will the Fed cut rates by July?', 0.9)] },
    { slug: 'inflation-january', title: 'Will inflation be under 3% in January?', closed: false, markets: [make('inflation-under-3', '', 'Will inflation be under 3% in January?', 0.71, { bestBidQuote: usd(0.4) })] },
  ];
  const at = (slug: string, days: number, now: number) => Math.max(0.03, Math.min(0.97, now - 0.3 * Math.min(1, days / 300) + (Math.sin(days / 1.7 + slug.length) * 0.04 + Math.sin(days / 11) * 0.06) * Math.min(1, days / 3)));
  const me: Polymarket = { url: '', asked: [], close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }) };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url!, 'http://x'), say = (v: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
    me.asked.push(`${req.method} ${url.pathname}`);
    const all = events.flatMap((e) => e.markets), last = url.pathname.split('/').at(-1)!;
    if (url.pathname === '/v1/search') { const w = url.searchParams.get('query')!.toLowerCase(); say({ events: events.filter((e) => e.title.toLowerCase().includes(w)) }); }
    else if (url.pathname.startsWith('/v1/events/slug/')) { const event = events.find((e) => e.slug === last); say(event ? { event } : {}, event ? 200 : 404); }
    else if (url.pathname.startsWith('/v1/market/slug/')) { const m = all.find((x) => x.slug === last); say(m ? { market: m } : {}, m ? 200 : 404); }
    else if (url.pathname.endsWith('/bbo')) say({ marketData: { marketSlug: url.pathname.split('/')[3], sharesTraded: '1451034.0600' } });
    else if (url.pathname === '/v1/price-history') {
      const m = all.find((x) => x.slug === url.searchParams.get('symbol')), span = url.searchParams.get('fixedInterval')!;
      const days = { INTERVAL_1D: 1, INTERVAL_1W: 7, INTERVAL_1M: 30, INTERVAL_ALL: 300 }[span]!, step = span === 'INTERVAL_1D' ? 300_000 : span === 'INTERVAL_ALL' ? DAY : 3 * 3_600_000;
      say({ history: m ? Array.from({ length: Math.floor((days * DAY) / step) }, (_, i) => { const t = Date.now() - days * DAY + i * step, p = at(m.slug, (Date.now() - t) / DAY, m.now); return { timestamp: String(Math.floor(t / 1000)), longPrice: p, shortPrice: 1 - p }; }) : [] });
    } else say({}, 404);
  });
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  me.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return me;
}

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  alpaca = await startAlpaca();
  market = await startPolymarket();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-money-investing-'));
  fs.mkdirSync(folder(), { recursive: true });
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close(); await fixture.close(); await alpaca.close(); await market.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const view = () => shell().getByRole('region', { name: 'Finance: Household' });
const region = (name: string) => view().getByRole('region', { name, exact: true });
const dialog = (name: string | RegExp) => shell().getByRole('dialog', { name });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `invest-${name}.png`) }); } };

async function start(more: object = {}, env: Record<string, string> = {}): Promise<void> {
  fs.writeFileSync(bookFile(), JSON.stringify({ ...BOOK, ...more }, null, 2));
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_ALPACA_URL: alpaca.url, ...env } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Alt+Home');
  const desk = shell().getByRole('region', { name: 'The Desk' });
  await expect(desk).toBeVisible({ timeout: 15_000 });
  await desk.getByRole('button', { name: 'All apps' }).click();
  await desk.getByRole('dialog', { name: 'All apps' }).getByRole('button', { name: 'Finance', exact: true }).click();
  await shell().getByRole('radio', { name: 'Investing', exact: true }).click();
}
async function connect(): Promise<void> {
  await region('Prices and practice money').getByRole('button', { name: 'Connect…' }).click();
  const card = dialog('Connect prices and practice money');
  await card.getByLabel('Key', { exact: true }).fill(KEY);
  await card.getByLabel('Secret').fill('wrong');
  await card.getByRole('button', { name: 'Connect' }).click();
  await expect(card.getByRole('alert')).toContainText('Alpaca did not accept that key.');
  await card.getByLabel('Secret').fill(SECRET);
  await shot('connect');
  await card.getByRole('button', { name: 'Connect' }).click();
  await expect(card).toBeHidden();
}

test('what is owned is written down, brought in from a broker, and seen at today’s prices', async () => {
  await start();
  await shot('1-empty');
  // Nothing is asked of anyone before a key is given.
  expect(alpaca.asked).toEqual([]);
  await region('What you hold').getByRole('button', { name: 'Add what you own…' }).click();
  const add = dialog('What did you buy?');
  await add.getByRole('combobox', { name: 'Company' }).fill('tmf');
  await shell().keyboard.press('Enter');
  const form = dialog('TMF: bought or sold');
  await form.getByLabel('Shares').fill('62.4');
  await form.getByLabel('What you paid for all of it, with fees').fill('$15,600');
  await expect(form).toContainText('$250.00 a share.');
  await form.getByLabel('On', { exact: true }).fill('2025-11-03');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(region('What you hold').locator('strong')).toHaveText('$15,600');
  await expect.poll(() => book().trades?.length).toBe(1);

  const csv = '"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"\n"03/02/2026","Buy","HBR","HARBOR SEMICONDUCTORS","2","$1210.00","","-$2420.00"\n"07/20/2026","Buy","HBR","HARBOR SEMICONDUCTORS","28","$193.70","","-$5423.60"\n"09/30/2026","Cash Dividend","HBR","HARBOR SEMICONDUCTORS","","","","$4.00"\n';
  await shell().getByLabel('Bank file to bring in').setInputFiles({ name: 'broker.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const file = dialog('Bring in broker.csv');
  await expect(file.getByRole('status')).toContainText('2 to bring in · 1 row left out');
  await shot('2-file');
  await file.getByRole('button', { name: 'Bring in 2' }).click();
  await expect(region('What you hold').locator('strong')).toHaveText('$23,444');

  await connect();
  // The two bought before June's split are twenty now, so 48 at 214.36 and 62.4 at 281.50.
  await expect(region('What you hold').locator('strong')).toHaveText('$27,855');
  await expect(view().getByRole('list', { name: 'Companies' })).toContainText('Harbor Semiconductors48 shares');
  await expect(region('What you hold')).toContainText('+$285 today · $4,411 more than you paid');
  await expect(view().getByRole('img', { name: /^What you hold: / })).toBeVisible();
  // The key is in neither the book nor the settings the window can read.
  expect(fs.readFileSync(bookFile(), 'utf8')).not.toContain(SECRET);
  await shell().keyboard.press('Control+z');
  await expect(region('What you hold').locator('strong')).toHaveText('$17,566');
});

test('one company fills the window, and what was bought is marked on its line', async () => {
  await start({ trades: TRADES, watching: [{ symbol: 'CDR', name: 'Cedar Robotics' }, { symbol: 'FJRD', name: 'Fjord Shipping' }] });
  await connect();
  await expect(region('What you hold').locator('strong')).toHaveText('$34,213');
  await expect(region('Watching')).toContainText('Cedar RoboticsCDR$88.42+3.40%');
  await expect(region('How it is spread')).toContainText('Total Market Fund51%');
  await expect(region('Worth knowing')).toContainText('Harbor Semiconductors is now 30% of your shares. It was 24% of the money you put in.');
  await shot('3-yours');
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('4-yours-dark');

  await view().getByRole('list', { name: 'Companies' }).getByRole('button', { name: /Harbor Semiconductors/ }).click();
  const one = region('Harbor Semiconductors');
  await expect(one.locator('strong')).toHaveText('$214.36');
  await expect(one).toContainText('+2.10% today · You hold 48 shares, $10,289, $2,446 more than you paid');
  await expect(one).toContainText('You paid $163.41 on average');
  await expect(one).toContainText('Bought 20 shares');
  await expect(one).toContainText('Bought 28 shares');
  await shot('5-company-dark');
  await shell().emulateMedia({ colorScheme: 'light' });
  for (const r of ['1D', '1W', '1M', '6M', 'All']) {
    await one.getByRole('radio', { name: r, exact: true }).click();
    await expect(one.getByRole('img', { name: /^Harbor Semiconductors: .* now$/ })).toBeVisible();
    await shot(`6-company-${r}`);
  }
  await one.getByRole('button', { name: 'Watch Harbor Semiconductors' }).click();
  await expect.poll(() => book().watching?.map((w) => w.symbol)).toEqual(['CDR', 'FJRD', 'HBR']);
  await shell().getByRole('button', { name: 'Back to Investing' }).click();
  await expect(region('Watching')).toContainText('Harbor Semiconductors');

  for (const w of [1000, 720]) {
    await resizeWindow(mobius!.app, w, 900);
    await expect.poll(() => shell().evaluate(() => innerWidth)).toBe(w);
    await shot(`7-${w}`);
    expect(await view().locator('.money-main').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  }
});

test('practice money buys and sells, each order looked over first', async () => {
  await start();
  await connect();
  await expect(region('Practice account').locator('strong')).toHaveText('$100,000');
  await shot('8-practice-new');
  await region('Practice account').getByRole('button', { name: 'Find a company…' }).click();
  await dialog('Find a company').getByRole('combobox').fill('harbor');
  await dialog('Find a company').getByRole('option', { name: /Harbor Semiconductors/ }).click();
  const card = view().getByRole('complementary', { name: 'Practice order' });
  await card.getByLabel('Ask about this, or say an order').fill('buy $500');
  await shell().keyboard.press('Enter');
  await expect(card).toContainText('About2.3325 shares');
  await expect(card).toContainText('Cash left$99,500.00');
  // Saying it only fills the card in.
  expect(alpaca.orders).toHaveLength(0);
  await shot('9-order');
  await card.getByRole('button', { name: 'Review the order' }).click();
  const look = dialog('Buy $500.00 of Harbor Semiconductors?');
  await expect(look).toContainText('With practice money.');
  await shot('10-review');
  await look.getByRole('button', { name: 'Place practice order' }).click();
  await expect(look).toBeHidden();
  expect(alpaca.orders[0]).toMatchObject({ symbol: 'HBR', side: 'buy', type: 'market', notional: '500.00', time_in_force: 'day' });
  await expect(region('Harbor Semiconductors')).toContainText('You hold 2.3325 shares, $500');

  // One that waits is in whole shares, and can be taken back.
  await card.getByLabel('Ask about this, or say an order').fill('buy 2 shares if it falls to $190');
  await shell().keyboard.press('Enter');
  await expect(card.getByRole('button', { name: 'At a price' })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: 'Review the order' }).click();
  await dialog('Buy 2 shares at $190.00 of Harbor Semiconductors?').getByRole('button', { name: 'Place practice order' }).click();
  await expect(region('Orders')).toContainText('Buy 2 shares at $190.00');
  await expect(card).toContainText('Cash left$99,120.00');
  await shot('11-waiting');
  await region('Orders').getByRole('button', { name: 'Take back' }).click();
  await expect(region('Orders')).toContainText('Buy 2 shares at $190.00: taken back.');

  // More than there is can't be asked for.
  await card.getByRole('radio', { name: 'Sell' }).click();
  await card.getByRole('button', { name: 'Now' }).click();
  await card.getByRole('textbox', { name: 'Shares' }).fill('5');
  await expect(card.getByRole('alert')).toHaveText('You have 2.3325 shares to sell.');
  await expect(card.getByRole('button', { name: 'Review the order' })).toBeDisabled();
  await card.getByLabel('Ask about this, or say an order').fill('sell all');
  await shell().keyboard.press('Enter');
  await card.getByRole('button', { name: 'Review the order' }).click();
  await dialog(/^Sell 2\.3325 shares of Harbor/).getByRole('button', { name: 'Place practice order' }).click();
  await expect(region('Harbor Semiconductors')).not.toContainText('You hold');
  await shell().getByRole('button', { name: 'Back to Investing' }).click();
  await expect(region('Practice account').getByRole('list', { name: 'Companies' })).toContainText('Cash');
  // Everything went to the stand-in's practice addresses, and nothing of it is in the person's own book.
  expect(book().trades).toBeUndefined();
});

test('what people expect is followed beside the shares, and a practice bet on it is pretend money', async () => {
  await start({ trades: TRADES }, { MOBIUS_POLYMARKET_URL: market.url });
  await connect();
  await expect(region('What you hold').locator('strong')).toHaveText('$34,213');
  // Nothing is shown and nothing asked until a question is looked for.
  await expect(region('What people expect')).toHaveCount(0);
  expect(market.asked).toEqual([]);
  const add = async () => { await shell().getByRole('button', { name: 'Add', exact: true }).click(); await shell().getByRole('menuitem', { name: 'Question to follow…' }).click(); };
  await add();
  const find = dialog('Which question would you like to follow?');
  await find.getByRole('combobox', { name: 'Question' }).fill('the fed');
  await expect(find.getByRole('option')).toHaveCount(3);
  await shot('12-find-question');
  await find.getByRole('option', { name: /by March/ }).click();

  const one = region('Will the Fed cut rates by March?');
  await expect(one.locator('strong')).toHaveText('62%');
  await expect(one).toContainText(/\d+ points? (more|less) than a week ago · what people are betting/);
  await expect(region('The answers')).toContainText('By JanuaryNoBy March62%By May81%By July90%');
  await expect(region('How it is decided')).toContainText('The Fed’s own statement settles it.');
  await expect(region('How it is decided')).toContainText('EndsMarch 17, 2027Shares traded1.5M');
  await expect(region('Beside what you own')).toContainText(/Beside what you ownOn the five days this rose most since .+, Total Market Fund rose on (none|one|two|three|four|all five)\.$/);
  await shot('13-question');
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('14-question-dark');
  await shell().emulateMedia({ colorScheme: 'light' });
  for (const r of ['1D', '1W', '1M', '6M', 'All']) {
    await one.getByRole('radio', { name: r, exact: true }).click();
    await expect(one.getByRole('img', { name: /: \d+% on .*, 62% now$/ })).toBeVisible();
  }
  // A practice bet, with pretend money, at what each side costs: yes at 62%, no at the rest of 61%.
  const bet = view().getByRole('complementary', { name: 'Practice bet' });
  await expect(bet).toContainText('If you are rightyou get $32.26');
  await bet.getByRole('radio', { name: 'No', exact: true }).click();
  await expect(bet).toContainText('If you are rightyou get $51.28');
  await expect(bet.getByRole('slider', { name: 'Your guess' })).toHaveValue('39');
  await bet.getByRole('slider', { name: 'Your guess' }).press('ArrowRight');
  await expect(bet).toContainText('1 point above what people are betting');
  await shot('17-bet');
  await bet.getByRole('button', { name: 'Place the practice bet' }).click();
  await expect(one.getByRole('group', { name: 'Your practice bets on this' })).toContainText('$20 on no, at 39%. You said 40%.Open: it would bring $51.28');
  await expect.poll(() => (book() as { bets?: object[] }).bets?.[0]).toMatchObject({ slug: 'fed-march', side: 'no', amount: 2000, price: 0.39, guess: 0.4 });
  await region('The answers').getByRole('button', { name: /By January/ }).click();
  await expect(bet).toHaveCount(0);
  await expect(region('Will the Fed cut rates by January?')).toContainText('NoThis one is settled.');
  await shell().getByRole('button', { name: 'Back to Investing' }).click();
  await expect(region('What people expect')).toContainText('Will the Fed cut rates by March?62%');

  await region('What people expect').getByRole('button', { name: 'Follow a question' }).click();
  await find.getByRole('combobox', { name: 'Question' }).fill('inflation');
  await expect(find.getByRole('option')).toHaveCount(1);
  await shell().keyboard.press('Enter');
  // Offers far apart make it a rough guess, and it says so.
  await expect(region('Will inflation be under 3% in January?')).toContainText('Few are trading it, so this is a rough guess');
  await expect.poll(() => book().following?.map((f) => f.slug)).toEqual(['fed-march', 'inflation-under-3']);
  await shell().getByRole('button', { name: 'Back to Investing' }).click();
  await shot('15-expect');
  await resizeWindow(mobius!.app, 720, 900);
  await expect.poll(() => shell().evaluate(() => innerWidth)).toBe(720);
  await region('What people expect').getByRole('button', { name: /March/ }).click();
  await shot('16-question-720');
  expect(await view().locator('.money-main').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await region('Will the Fed cut rates by March?').getByRole('button', { name: 'Stop following this question' }).click();
  await expect.poll(() => book().following?.map((f) => f.slug)).toEqual(['inflation-under-3']);
  expect(market.asked.every((a) => a.startsWith('GET /v1/'))).toBe(true);
});

test('without Polymarket’s yes nothing of what people expect is shown or asked', async () => {
  await start({ trades: TRADES, following: [{ slug: 'fed-march', event: 'fed-cut', name: 'Will the Fed cut rates by March?' }] });
  await expect(region('What you hold')).toBeVisible();
  await shell().getByRole('button', { name: 'Add', exact: true }).click();
  await expect(shell().getByRole('menuitem', { name: 'Shares you own…' })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: 'Question to follow…' })).toHaveCount(0);
  await expect(region('What people expect')).toHaveCount(0);
});

test('practice bets are settled by what came of them, and say how good the guesses were', async () => {
  const bets = Array.from({ length: 12 }, (_, i) => ({ id: `b${i}`, on: '2026-10-01', slug: `game-${i}`, event: 'season', name: `Game ${i}`, side: 'yes', amount: 2000, price: 0.5, guess: i < 4 ? 0.2 : 0.8, paid: i < 7 ? 1 : 0, settled: '2026-10-04' }));
  await start({ bets: [...bets, { id: 'open', on: '2026-12-01', slug: 'fed-january', event: 'fed-cut', name: 'Will the Fed cut rates by January?', side: 'no', amount: 1000, price: 0.5, guess: 0.6 }] }, { MOBIUS_POLYMARKET_URL: market.url });
  await expect(region('Practice bets')).toContainText('13 settled, up $50. You are too sure when you feel sure.');
  await expect.poll(() => (book() as { bets?: { paid?: number }[] }).bets?.[12]?.paid).toBe(0);
  await shell().getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Question to follow…' }).click();
  await dialog('Which question would you like to follow?').getByRole('combobox', { name: 'Question' }).fill('the fed');
  await dialog('Which question would you like to follow?').getByRole('option', { name: /by March/ }).click();
  const good = view().getByRole('group', { name: 'How good your guesses are' });
  await expect(good).toContainText('You said 80%It happened 38% of the time, of 8');
  await good.scrollIntoViewIfNeeded();
  await shot('18-guesses');
});

test('a rule is written, tested on past years, and followed with practice money until it is stopped', async () => {
  const sec = await startSec();
  try {
    await start({}, { MOBIUS_SEC_URL: sec.url });
    await connect();
    await region('Your rules').getByRole('button', { name: 'New rule' }).click();
    await shell().getByRole('menuitem', { name: 'A good company after a bad week' }).click();
    const page = view().getByRole('region', { name: 'Good company, bad week' }), beside = view().locator('.invest-beside');
    await expect(page.locator('.rule-say')).toContainText('When one of the 500 most traded US companies falls 8% or more in a week and its sales are growing, buy $200. Sell after 30 days, or if it falls 10%. Have at most $1,000 in it.');
    await expect(page.getByRole('group', { name: 'What fits now' })).toContainText(/1 fits of \d+ companies/, { timeout: 60_000 });
    await expect(page.getByRole('group', { name: 'What fits now' })).toContainText(/Orchard Tools.*It fell 11\.\d% in a week, and its sales grew 10% in a year\./);
    await shot('20-rule');
    // A part of the sentence is changed where it stands.
    await page.getByRole('button', { name: '$200' }).click();
    await dialog('Change: $200').getByLabel('Buy each time').fill('500');
    await shell().keyboard.press('Escape');
    await expect(page.locator('.rule-say')).toContainText('buy $500.');
    await page.getByRole('button', { name: 'falls 8% or more in a week' }).click();
    await shot('21-part');
    await shell().keyboard.press('Escape');
    await expect.poll(() => (book() as { plans?: { buy: number }[] }).plans?.[0]?.buy).toBe(50000);

    // Orders wait for a test of this very rule.
    await beside.getByRole('radio', { name: /Place a practice order/ }).check();
    await beside.getByRole('button', { name: 'Start the rule' }).click();
    await expect(beside.getByRole('alert')).toBeVisible();
    expect(alpaca.orders).toHaveLength(0);
    await beside.getByRole('button', { name: 'Test it on past years' }).click();
    await expect(page.getByRole('heading', { name: 'It held up, so far.' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('img', { name: /^Good company, bad week: from \$1,000/ })).toBeVisible();
    await expect(region('What to know')).toContainText('A report on sales counts from 90 days after its quarter');
    await shot('22-test');
    await shell().emulateMedia({ colorScheme: 'dark' });
    await shot('23-test-dark');
    await shell().emulateMedia({ colorScheme: 'light' });

    await beside.getByRole('button', { name: 'Follow it with practice money' }).click();
    const record = page.getByRole('group', { name: 'What it did, and why' });
    await expect(record).toContainText(/Bought \$500 of Orchard Tools/, { timeout: 30_000 });
    expect(alpaca.orders).toHaveLength(1);
    expect(alpaca.orders[0]).toMatchObject({ symbol: 'ORCH', side: 'buy', type: 'market' });
    await expect(region('Limit')).toContainText('$500 of $1,000 used');
    await shot('24-at-work');
    for (const w of [1000, 720]) {
      await resizeWindow(mobius!.app, w, 900);
      await expect.poll(() => shell().evaluate(() => innerWidth)).toBe(w);
      await shot(`25-at-work-${w}`);
      expect(await view().locator('.money-main').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    }
    await page.getByRole('radio', { name: 'Rule', exact: true }).click();
    await shot('26-rule-720');
    await resizeWindow(mobius!.app, 1440, 900);
    await shell().getByRole('button', { name: 'Back to Investing' }).click();
    await expect(region('Your rules')).toContainText('Good company, bad weekPractice orders');
    await shot('27-rules-card');
    await region('Your rules').getByRole('button', { name: 'Stop the rule' }).click();
    await expect(region('Your rules')).toContainText('Good company, bad weekStopped');
    await region('Your rules').getByRole('button', { name: /Good company/ }).click();
    await view().getByRole('button', { name: 'Remove the rule' }).click();
    await expect.poll(() => (book() as { plans?: unknown[] }).plans).toBeUndefined();
    expect(alpaca.orders).toHaveLength(1);
  } finally { await sec.close(); }
});

test('changing a rule in words sends those words, with what Mobius needs behind Details', async () => {
  await model.close();
  model = await startModel([says(['It buys $100 now.'])]);
  await start({ plans: [{ id: 'dip', name: 'A dip', of: { kind: 'traded', most: 500 }, when: [{ kind: 'moved', by: -8, days: 5 }], buy: 20000, limit: 100000, sell: { days: 30 } }] });
  await region('Your rules').getByRole('button', { name: /A dip/ }).click();
  await view().getByRole('textbox', { name: 'Change the rule in your own words' }).fill('Buy 100 dollars instead of 200.');
  await shell().keyboard.press('Enter');
  const mine = shell().locator('.msg.user').last();
  await expect(shell().locator('.msg.assistant').last()).toHaveText('It buys $100 now.');
  await shot('19-changed-in-words');
  await expect(mine.locator('details')).not.toHaveAttribute('open');
  expect(await mine.evaluate((e) => e.firstChild!.textContent)).toBe('Buy 100 dollars instead of 200.');
  const asked = JSON.stringify(model.requests.at(-1)!.messages);
  expect(asked).toContain('Buy 100 dollars instead of 200.');
  expect(asked).toContain('(id dip)');
  expect(asked).toContain('Do not say what to buy or sell.');
});
