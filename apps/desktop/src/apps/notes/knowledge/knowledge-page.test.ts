import { describe, expect, it } from 'vitest';
import { DRAFTS, checkPrompt, draftPrompt, checkedLabel, factLink, frontMatterLines, isoDay, kindInfo, joinPage, newHead, pageSections, splitPage, writeHead } from './knowledge-page';

const PAGE = `---
kind: person
about: world
aliases: [Sam, "S. Okafor"]
facts:
  Role: Supplier contact
  Works at: Veltro
  Email: sam@example.com
  Last contact: "2026-11-28"
checked: 2026-12-02
tags:
  - suppliers
---

# Sam Okafor

Runs supply at Veltro.
`;

describe('knowledge pages', () => {
  it('reads the head and leaves the rest to the editor', () => {
    expect(frontMatterLines(PAGE)).toBe(13);
    const { head, body } = splitPage(PAGE);
    expect(head?.kind).toBe('person');
    expect(head?.about).toBe('world');
    expect(head?.aliases).toEqual(['Sam', 'S. Okafor']);
    expect(head?.facts).toEqual([['Role', 'Supplier contact'], ['Works at', 'Veltro'], ['Email', 'sam@example.com'], ['Last contact', '2026-11-28']]);
    expect(head?.checked).toBe('2026-12-02');
    expect(head?.extra).toEqual(['tags:', '  - suppliers']);
    expect(body.startsWith('# Sam Okafor')).toBe(true);
  });

  it('writes the same page back, and a page without a head stays as it is', () => {
    const { head, body } = splitPage(PAGE);
    expect(splitPage(joinPage(head, body))).toEqual(splitPage(PAGE));
    expect(splitPage('# Plain\n\nText\n')).toEqual({ head: null, body: '# Plain\n\nText\n' });
    expect(joinPage(null, '# Plain\n')).toBe('# Plain\n');
    expect(writeHead({ aliases: [], facts: [], extra: [] })).toBe('');
    // A rule under the title is not front matter.
    expect(frontMatterLines('# A\n---\n')).toBe(0);
  });

  it('quotes what YAML would read otherwise, and reads it back', () => {
    const head = { kind: 'thing', aliases: ['a, b'], facts: [['Price', '12'], ['Note', 'see: below'], ['Empty', ''], ['Yes', 'yes'], ['Has # in', 'x #1']] as [string, string][], extra: [] };
    const text = writeHead(head);
    expect(text).toContain('  Price: "12"');
    expect(text).toContain('  Empty: ""');
    expect(splitPage(`${text}# T\n`).head?.facts).toEqual([['Price', '12'], ['Note', 'see: below'], ['Empty', ''], ['Yes', 'yes'], ['Has in', 'x #1']]);
    expect(splitPage(`${text}# T\n`).head?.aliases).toEqual(['a, b']);
  });

  it('starts a box with the facts its kind usually has, and links addresses', () => {
    expect(writeHead(newHead('organisation'))).toBe('---\nkind: organisation\nabout: world\n---\n\n');
    expect(kindInfo('organisation')?.facts).toEqual(['What it does', 'Website', 'Based in', 'Your contact']);
    expect(factLink('veltro.example')).toBe('https://veltro.example');
    expect(factLink('sam@example.com')).toBe('mailto:sam@example.com');
    expect(factLink('https://x.example/a')).toBe('https://x.example/a');
    expect(factLink('Supplier contact')).toBeNull();
  });

  it('dates a check and asks Mobius to check a page against its sources', () => {
    const now = new Date(2026, 11, 7);
    expect(isoDay(now)).toBe('2026-12-07');
    expect(checkedLabel('2026-12-02', now)).toBe('Checked 2 Dec');
    expect(checkedLabel('2025-03-09', now)).toBe('Checked 9 Mar 2025');
    expect(checkedLabel(undefined, now)).toBe('');
    const ask = checkPrompt('wiki/Pages/Sam Okafor.md', '2026-12-07');
    expect(ask).toContain('Check the attached Knowledge page (wiki/Pages/Sam Okafor.md)');
    expect(ask).toContain('`checked: 2026-12-07`');
    expect(ask).toContain('trust:unsure');
  });

  it('asks Mobius to draft pages into From Mobius, leaving existing pages alone', () => {
    const ask = draftPrompt('2026-12-07', ['Sam Okafor', 'Veltro']);
    expect(ask).toContain('Draft up to three new Knowledge pages');
    expect(ask).toContain(`wiki/${DRAFTS}/<Name>.md`);
    expect(ask).toContain('do not draft these): Sam Okafor, Veltro.');
    expect(ask).toContain('[^1]');
    expect(draftPrompt('2026-12-07', [], ['Cell quote'])).toContain('Draft Knowledge pages for: "Cell quote".');
    const morning = draftPrompt(null, null);
    expect(morning).toContain('files.list on wiki/');
    expect(morning).not.toContain('Today is');
  });
});

describe('Wikipedia pages', () => {
  it('reads the article on demand, cites and credits it, and drafts under From Mobius', async () => {
    const { wikipediaUrl, wikipediaPrompt } = await import('./knowledge-page');
    expect(wikipediaUrl(' Ada  Lovelace ')).toBe('https://en.wikipedia.org/wiki/Ada_Lovelace');
    expect(wikipediaUrl('AC/DC')).toBe('https://en.wikipedia.org/wiki/AC/DC');
    expect(wikipediaUrl('Café')).toBe('https://en.wikipedia.org/wiki/Caf%C3%A9');
    const p = wikipediaPrompt('Ada Lovelace', '2026-12-08');
    expect(p).toContain('web.read at https://en.wikipedia.org/wiki/Ada_Lovelace');
    expect(p).toContain('wiki/From Mobius/Ada Lovelace.md');
    expect(p).toContain('about: general');
    expect(p).toContain('CC BY-SA 4.0');
  });
});

describe('A page\'s contents', () => {
  it('lists its sections under the title, in order, without fenced code', () => {
    expect(pageSections('# Ada\nIntro\n## Early life\n### School **years**\n```\n## not one\n```\n## Work on [the engine](wiki/x.md) ##\n')).toEqual([
      { at: 0, level: 2, text: 'Early life' },
      { at: 1, level: 3, text: 'School years' },
      { at: 2, level: 2, text: 'Work on the engine' },
    ]);
  });
});
