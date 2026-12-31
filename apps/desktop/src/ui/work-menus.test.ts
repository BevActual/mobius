import { describe, expect, it } from 'vitest';
import type { WorkTabsSpec } from './AppFrame';
import { tabEntries } from './work-menus';

describe('a tab’s own menu', () => {
  it('offers a window of its own only for what can go to one', () => {
    const tabs = [{ id: 'w1', label: 'Today' }, { id: 'w2', label: 'A page', stays: true }, { id: 'w3', label: 'Plan', away: true }];
    const work = { tabs, active: 'w1', openInWindow: () => undefined } as unknown as WorkTabsSpec;
    expect(tabs.map((t) => tabEntries(work, t, true).some((e) => 'label' in e && e.label === 'Open in new window'))).toEqual([true, false, false]);
  });
});
