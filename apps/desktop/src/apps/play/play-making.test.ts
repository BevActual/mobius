import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

// As in play-pace.test.ts: one part of the page a game is drawn in, with a card that is only pretended.
const page = readFileSync(new URL('../../../../../crates/mobius-play/web/play.js', import.meta.url), 'utf8');
const source = `${/function makes\(done, first\) \{[\s\S]*?\n\}/.exec(page)![0]}\nreturn makes;`;

function card() {
  const comes: (() => void)[] = [], did: string[] = [];
  class Pass { setPipeline(p: { is: string }) { did.push(`set ${p.is}`); } draw() { did.push('draw'); } dispatchWorkgroups() { did.push('work'); } }
  class GPURenderPassEncoder extends Pass {}
  class GPURenderBundleEncoder extends Pass {}
  class GPUComputePassEncoder extends Pass {}
  const made = (what: { label: string }) => ({ is: what.label });
  class GPUDevice {
    queue = { submit: () => did.push('shown') };
    createRenderPipeline(what: { label: string }) { return made(what); }
    createComputePipeline(what: { label: string }) { did.push(`at once ${what.label}`); return made(what); }
    createRenderPipelineAsync(what: { label: string }) { return new Promise((ok, no) => { comes.push(() => (what.label === 'odd' ? no(new Error('odd')) : ok(made(what)))); }); }
    createComputePipelineAsync(what: { label: string }) { return this.createRenderPipelineAsync(what); }
    createTexture(how: { size: number[] }) { return { width: how.size[0], height: how.size[1], destroy() {} }; }
    createCommandEncoder() { return { copyTextureToTexture() {}, finish() {} }; }
  }
  class GPUCanvasContext { canvas = { width: 8, height: 6 }; configure() {} getCurrentTexture() { return 'page'; } }
  const all = { GPUDevice, GPURenderPassEncoder, GPURenderBundleEncoder, GPUComputePassEncoder, GPUCanvasContext, GPUTextureUsage: { RENDER_ATTACHMENT: 16, COPY_DST: 2, COPY_SRC: 1 } };
  type Makes = (done: () => void, first: () => void) => { now: () => boolean; lay: () => boolean };
  const done = vi.fn(), first = vi.fn();
  const making = (new Function(...Object.keys(all), source)(...Object.values(all)) as Makes)(done, first);
  const device = new GPUDevice(), page = new GPUCanvasContext() as unknown as { configure: (how: object) => void; getCurrentTexture: () => unknown };
  page.configure({ device, format: 'bgra8unorm' });
  const draws = (which: unknown) => { page.getCurrentTexture(); const pass = new GPURenderPassEncoder(); pass.setPipeline(which as { is: string }); pass.draw(); return making.lay(); };
  return { making, device, did, done, first, draws, come: async () => { for (const c of comes.splice(0)) c(); await new Promise((r) => { setTimeout(r); }); } };
}

it('makes programs beside the game, and shows no picture that lacks something', async () => {
  const c = card();
  const [stone, odd] = [c.device.createRenderPipeline({ label: 'stone' }), c.device.createRenderPipeline({ label: 'odd' })];
  expect(c.making.now()).toBe(true);
  expect(c.draws(stone)).toBe(false);
  expect(c.did).toEqual([]);
  await c.come();
  expect([c.making.now(), c.done.mock.calls.length, c.first.mock.calls.length]).toEqual([false, 1, 0]);
  // One that cannot be made beside the game is made as it was asked for.
  expect(c.draws(stone) && c.draws(odd)).toBe(true);
  expect(c.did).toEqual(['set stone', 'draw', 'shown', 'set odd', 'draw', 'shown']);
  expect(c.first).toHaveBeenCalledTimes(1);
});
it('makes what the engine works out only once as it is asked for', () => {
  const c = card();
  c.device.createComputePipeline({ label: 'sparse buffer update' });
  expect([c.did, c.making.now()]).toEqual([['at once sparse buffer update'], false]);
  c.device.createComputePipeline({ label: 'sky first' });
  expect([c.did.length, c.making.now()]).toEqual([1, true]);
});
