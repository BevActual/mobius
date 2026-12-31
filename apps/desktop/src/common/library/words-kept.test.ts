import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { onShowVersion, showVersion } from './words-kept';

beforeEach(() => vi.stubGlobal('window', new EventTarget()));
afterEach(() => vi.unstubAllGlobals());

it('a version asked for is shown once, by its own page, also when the page comes later', () => {
  const seen: string[] = [];
  const other = onShowVersion('notes/Work/Other.md', (w) => seen.push(`other ${w}`));
  showVersion('notes/Work/Plan.md', 5);
  expect(seen).toEqual([]);
  const plan = onShowVersion('notes/Work/Plan.md', (w) => seen.push(`plan ${w}`));
  expect(seen).toEqual(['plan 5']);
  showVersion('notes/Work/Plan.md', 6);
  expect(seen).toEqual(['plan 5', 'plan 6']);
  plan();
  other();
});
