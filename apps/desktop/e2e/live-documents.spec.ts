import { expect, test } from '@playwright/test';
import { launch, startFixture, type Fixture, type Launched } from './harness';

// The live copy of a document (docs/design/live-documents.md) through the real host: two editors join one file, the
// first gives the document, steps one pushes are said to both, and the second learns it owns the file when the first
// leaves. The editors' side is covered in live-document.test.ts.

let fixture: Fixture;
let mobius: Launched | undefined;

test.beforeEach(async () => { fixture = await startFixture(); });
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
});

test('two editors share one live copy through the host: steps reach both, and the owner passes on', async () => {
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top' });
  await expect(mobius.shell.locator('.core-status')).toHaveText('Core ready');
  const seen = await mobius.shell.evaluate(async () => {
    const live = (window as unknown as { mobius: { live: any } }).mobius.live;
    const heard: unknown[] = [];
    const owners: unknown[] = [];
    const offSteps = live.onSteps((s: unknown) => heard.push(s));
    const offOwner = live.onOwner((o: unknown) => owners.push(o));
    // Listening takes a moment to be in place.
    await new Promise((r) => setTimeout(r, 300));
    const path = 'notes/Work/Plan.md';
    const a = await live.join(path);
    const seeded = await live.seed(path, a.client, 0, { type: 'doc', content: [] });
    const b = await live.join(path);
    const step = { stepType: 'replace', from: 0, to: 0 };
    const pushed = await live.push(path, a.client, 0, [step]);
    const late = await live.push(path, b.client, 0, [step]);
    const missed = await live.since(path, 0);
    await live.leave(path, a.client);
    const until = Date.now() + 5000;
    while ((heard.length < 1 || owners.length < 1) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    await live.leave(path, b.client);
    offSteps();
    offOwner();
    return { a, b, seeded, pushed, late, missed, heard, owners };
  });
  expect(seen.a.owner).toBe(true);
  expect(seen.a.base).toBeNull();
  expect(seen.seeded.ok).toBe(true);
  expect(seen.b.owner).toBe(false);
  expect(seen.b.base).toEqual({ type: 'doc', content: [] });
  expect(seen.pushed).toEqual({ ok: true, version: 1 });
  expect(seen.late).toEqual({ ok: false, version: 1 });
  expect(seen.missed).toMatchObject({ ok: true, version: 0, clients: [seen.a.client] });
  expect(seen.heard).toEqual([{ path: 'notes/Work/Plan.md', version: 0, steps: [{ stepType: 'replace', from: 0, to: 0 }], clients: [seen.a.client] }]);
  expect(seen.owners).toEqual([{ path: 'notes/Work/Plan.md', owner: seen.b.client }]);
});
