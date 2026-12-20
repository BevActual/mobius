// Self-test for the game bench: a perfect player (with a few planted mistakes) plays every game in headless Chromium.
//   node scripts/live-bench/selftest.mjs <absolute path to index.html> <folder for screenshots>
import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)('playwright');
const url = 'file://' + process.argv[2];
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(url + '?model=selftest&release=dev');
const peek = (k) => p.evaluate((k) => window.liveBench.peek[k], k);
const go = async (name) => { await p.getByRole('button', { name: new RegExp('^' + name) }).first().click(); await p.waitForTimeout(50); };
await go('Lights Click');
for (let i = 0; i < 12; i++) { const n = await peek('lit'); if (i === 3) await p.locator('.grid button').nth((n + 1) % 25).click(); await p.locator('.grid button').nth(n).click(); }
await go('Lights, drawn');
for (let i = 0; i < 12; i++) { const n = await peek('lit'); const box = await p.locator('canvas').boundingBox(); await p.mouse.click(box.x + 8 + (n % 5) * 80 + 36, box.y + 8 + Math.floor(n / 5) * 80 + 36); }
await go('Sums');
for (let i = 0; i < 8; i++) { const w = await peek('want'); await p.getByLabel('Answer').fill(String(i === 2 ? w + 1 : w)); await p.getByLabel('Answer').press('Enter'); }
await go('Maze');
const way = await peek('way'); await p.keyboard.press(way[0] === 'ArrowRight' ? 'ArrowUp' : 'ArrowUp'); for (const k of way) await p.keyboard.press(k);
await go('Menus');
for (let i = 0; i < 5; i++) { const [t, n] = await peek('want'); await p.getByRole('tab', { name: t }).click(); await p.getByLabel(n).click(); }
await go('Inventory');
for (let i = 0; i < 4; i++) { const w = await peek('want'); await p.getByRole('button', { name: w, exact: true }).click(); }
const json = JSON.parse(await p.locator('#json').textContent());
for (const g of json.games) console.log(g.game, 'score', g.score, 'right', g.right + '/' + g.steps, 'slips', g.slips, 'median', g.median_step_ms, g.best_moves ? `moves ${g.moves}/${g.best_moves}` : '');
console.log('model', json.model, 'release', json.release, 'game model', json.games[0].model);
console.log('live score', json.live_score, 'errors', errs);
await p.screenshot({ path: process.argv[3] + '/bench-light.png' });
await p.emulateMedia({ colorScheme: 'dark' }); await go('Lights, drawn'); await p.waitForTimeout(100);
await p.screenshot({ path: process.argv[3] + '/bench-dark-drawn.png' });
await b.close();
