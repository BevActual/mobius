import { describe, expect, it } from 'vitest';
import { APP_GROUPS, findApp, isListed } from '../../apps';
import { appsOf, FIELDS } from './fields';

describe('fields of work', () => {
  it('each holds apps that are listed on their own, once, and says what each is for', () => {
    for (const f of FIELDS) {
      const apps = appsOf(f);
      expect(new Set(apps).size, f.name).toBe(apps.length);
      for (const id of apps) { const app = findApp(id); expect(app && app.available && isListed(app), `${f.name}: ${id}`).toBe(true); }
      for (const [, line] of [...f.main, ...f.beside]) expect(line).toMatch(/^\S.*\.$/);
    }
  });
  it('is never named as a group is', () => {
    expect(FIELDS.filter((f) => (APP_GROUPS as readonly string[]).includes(f.name))).toEqual([]);
  });
});
