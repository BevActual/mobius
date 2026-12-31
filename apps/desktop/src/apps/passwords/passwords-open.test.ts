import { afterEach, describe, expect, it, vi } from 'vitest';
import { usedLately, type PasswordEntry } from './passwords-format';
import { openAndSignIn, pageOf } from './passwords-open';

const entry = (id: string, used: string | null): PasswordEntry => ({ id, group: null, title: id, username: '', url: '', notes: '', tags: [], hasPassword: true, hasOtp: false, modified: null, expires: null, used });

describe('those used lately', () => {
  const now = Date.parse('2026-12-31T12:00:00Z');
  it('go first, the newest first, and the rest keep their order', () => {
    const got = usedLately([entry('a', null), entry('b', '2026-12-01T00:00:00Z'), entry('c', '2025-01-01T00:00:00Z'), entry('d', '2026-12-30T00:00:00Z')], now);
    expect(got.lately.map((e) => e.id)).toEqual(['d', 'b']);
    expect(got.rest.map((e) => e.id)).toEqual(['a', 'c']);
  });
  it('are a handful, and what does not fit is still in the list', () => {
    const many = Array.from({ length: 12 }, (_, i) => entry(`e${i}`, `2026-12-${String(i + 10)}T00:00:00Z`));
    const got = usedLately(many, now);
    expect(got.lately).toHaveLength(8);
    expect(got.rest).toHaveLength(4);
  });
});

describe('Open and sign in', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens only web addresses, securely when nothing is said', () => {
    expect(pageOf(' https://bank.example/login ')).toBe('https://bank.example/login');
    expect(pageOf('http://localhost:3000/')).toBe('http://localhost:3000/');
    expect(pageOf('shop.example/account')).toBe('https://shop.example/account');
    for (const not of ['', 'Garden flat', 'javascript:alert(1)', 'file:///c:/x.html', 'androidapp://com.bank']) expect(pageOf(not)).toBeNull();
  });

  const stand = (fills: { ok: boolean; locked?: boolean }[], tabs = [{ id: 't1' }]) => {
    const fill = vi.fn(async () => fills.shift() ?? { ok: false });
    vi.stubGlobal('window', { mobius: { browser: { open: async () => 't1', getState: async () => ({ tabs }) }, passwords: { fill } } });
    return fill;
  };
  const settle = async () => { for (let i = 0; i < 400; i++) await Promise.resolve(); };

  it('asks until the form is there, then never again', async () => {
    const fill = stand([{ ok: false }, { ok: false }, { ok: true }]);
    expect(await openAndSignIn('e1', 'https://bank.example', async () => undefined)).toBe(true);
    await settle();
    expect(fill).toHaveBeenCalledTimes(3);
    expect(fill).toHaveBeenLastCalledWith('t1', 'e1');
  });

  it('stops when the vault locks, when the tab is closed, and after a while', async () => {
    const locked = stand([{ ok: false, locked: true }]);
    await openAndSignIn('e1', 'https://bank.example', async () => undefined);
    await settle();
    expect(locked).toHaveBeenCalledTimes(1);
    const closed = stand([], []);
    await openAndSignIn('e1', 'https://bank.example', async () => undefined);
    await settle();
    expect(closed).not.toHaveBeenCalled();
    const never = stand([]);
    await openAndSignIn('e1', 'https://bank.example', async () => undefined);
    await settle();
    expect(never).toHaveBeenCalledTimes(40);
  });
});
