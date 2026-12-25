// The Live game bench in a headless browser, for crates/mobius-host/examples/decision_play.rs: what Mobius's shell does
// for a real window (its outline, its picture, clicks and keys), one JSON request a line in and one answer a line out.
//
//   node scripts/live-bench/decision/page.mjs <seed> <milliseconds each act counts as>
//
// The page's clock stands still but for those milliseconds, so a computer without a graphics card can show whether the
// moves are right. It says nothing about speed.
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const [seed = '7', step = '800'] = process.argv.slice(2);
const page = pathToFileURL(fileURLToPath(new URL('../index.html', import.meta.url)));
page.search = new URLSearchParams({ seed, model: 'trial', release: 'none' });
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await tab.clock.install({ time: 0 });
await tab.goto(page.href);
await tab.clock.pauseAt(1000);

/** The page as Windows' accessibility gives it: controls and pieces of text, each with where it is. */
const outline = () => tab.evaluate(() => {
  const out = [];
  const place = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round); };
  const add = (e, depth, role, name, value) => out.push({ depth, role, name: name.trim(), value, bounds: place(e), enabled: !e.disabled, focused: e === document.activeElement });
  const walk = (e, depth) => {
    const name = e.getAttribute('aria-label') ?? e.closest('label')?.textContent ?? e.textContent;
    if (['SCRIPT', 'STYLE'].includes(e.tagName)) return;
    if (e.tagName === 'BUTTON') return add(e, depth, e.getAttribute('role') === 'tab' ? 'tab' : 'button', name, e.getAttribute('aria-selected') === 'true' ? 'selected' : undefined);
    if (e.type === 'checkbox') return add(e, depth, 'check box', name, e.checked ? 'ticked' : 'not ticked');
    if (e.tagName === 'INPUT') return add(e, depth, 'edit', name, e.value);
    if (e.tagName === 'CANVAS') return add(e, depth, 'image', name);
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ');
    if (own.trim()) add(e, depth, 'text', own);
    // A part of the page with a name of its own is a group, with what is in it inside.
    const named = e.tagName === 'SECTION' && e.getAttribute('aria-label');
    if (named) add(e, depth, 'group', named);
    [...e.children].forEach((child) => walk(child, named ? depth + 1 : depth));
  };
  walk(document.body, 2);
  return out;
});

const does = {
  read: outline,
  picture: async () => (await tab.screenshot()).toString('base64'),
  async click({ x, y, role, name, index }) {
    if (name === undefined) return tab.mouse.click(x, y);
    // Found by name wherever it is in a list, as Windows' accessibility does.
    const kind = { tab: '[role=tab]', 'check box': '[type=checkbox]' }[role] ?? 'button:not([role=tab])';
    const found = await tab.evaluate(([kind, name, index]) => {
      const named = (e) => (e.getAttribute('aria-label') ?? e.closest('label')?.textContent ?? e.textContent).trim();
      const control = [...document.querySelectorAll(kind)].filter((e) => named(e) === name)[index - 1];
      control?.scrollIntoView({ block: 'nearest' });
      control?.click();
      return Boolean(control);
    }, [kind, name, index]);
    if (!found) throw new Error(`No control called "${name}".`);
    return found;
  },
  key: ({ key }) => tab.keyboard.press({ up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', enter: 'Enter', space: ' ' }[key] ?? key),
  result: () => tab.evaluate(() => JSON.parse(document.querySelector('#json').textContent || '{"games":[]}').games),
};

for await (const line of createInterface({ input: process.stdin })) {
  const { do: what, ...rest } = JSON.parse(line);
  try {
    const said = await does[what](rest);
    if (what === 'click' || what === 'key') await tab.clock.runFor(Number(step));
    console.log(JSON.stringify({ said: said ?? null }));
  } catch (e) {
    console.log(JSON.stringify({ error: String(e.message ?? e) }));
  }
}
await browser.close();
