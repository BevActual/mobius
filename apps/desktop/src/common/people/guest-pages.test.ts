import { describe, expect, it, vi } from 'vitest';
import { foldersWith, makeGuest, type Guest } from './guest-pages';

const page = (path: string, modified = 1) => ({ path, title: path.split('/')[1]!.replace(/\..*$/, ''), modified });
const guest = (notebooks: { name: string; pages: ReturnType<typeof page>[] }[], over: object = {}) => ({
  app: 'cards', icon: null, showing: false, enter: vi.fn(), words: { app: 'Cards', item: 'deck', defaultGroup: 'Cards' },
  state: { notebooks, createNotebook: vi.fn(async (name: string) => name), createPage: vi.fn(async () => null), ...over },
}) as unknown as Guest;

describe('things of other apps in a list', () => {
  it('stand in the folder of the same name, and folders only they have come last, empty ones left out', () => {
    const cards = guest([{ name: 'Spanish', pages: [page('Spanish/Basics.json')] }, { name: 'Biology', pages: [page('Biology/Cells.json')] }, { name: 'Empty', pages: [] }]);
    const own = [{ name: 'Work', pages: [page('Work/Plan.md')] }, { name: 'Spanish', pages: [page('Spanish/Food.md')] }];
    const folders = foldersWith(own, [cards]);
    expect(folders.map((f) => [f.name, f.own, f.pages.map((p) => [p.title, p.from?.app])])).toEqual([
      ['Work', true, [['Plan', undefined]]],
      ['Spanish', true, [['Food', undefined], ['Basics', 'cards']]],
      ['Biology', false, [['Cells', 'cards']]],
    ]);
  });

  it('a new one goes in the folder that is open, made for it when it has none', async () => {
    const cards = guest([]);
    await makeGuest(cards, 'Spanish');
    expect(cards.enter).toHaveBeenCalled();
    expect(cards.state.createNotebook).toHaveBeenCalledWith('Spanish');
    expect(cards.state.createPage).toHaveBeenCalledWith('Spanish', 'Untitled deck');
    const has = guest([{ name: 'Spanish', pages: [] }]);
    await makeGuest(has, 'Spanish');
    expect(has.state.createNotebook).not.toHaveBeenCalled();
  });
});
