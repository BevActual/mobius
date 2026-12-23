import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SETTINGS } from './settings/manifest';

/** Keeps the docs from going stale unnoticed: a link to a page, heading or picture that is gone, and a Settings path
 *  whose section was renamed, both fail here, in the pull request that caused it. */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function markdownIn(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.md'))
    .map((name) => join(ROOT, folder, name));
}

const pages = [...['README.md', 'CONTRIBUTING.md', 'SECURITY.md'].map((name) => join(ROOT, name)), ...markdownIn('docs')]
  // Templates hold placeholder links on purpose.
  .filter((page) => !relative(ROOT, page).replaceAll('\\', '/').startsWith('docs/templates/'));

const withoutFences = (text: string): string => text.replace(/^```[\s\S]*?^```/gm, '');

/** The anchors GitHub gives a page's headings, a repeated heading getting -1, -2 and so on. */
function anchorsOf(page: string): Set<string> {
  const text = withoutFences(readFileSync(page, 'utf8'));
  const seen = new Map<string, number>();
  const anchors = new Set([...text.matchAll(/(?:id|name)="([^"]+)"/g)].map((m) => m[1]!));
  for (const [, heading] of text.matchAll(/^#+ (.*)$/gm)) {
    const slug = heading!.trim().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '').toLowerCase()
      .replace(/[^\p{L}\p{N}_\- ]/gu, '').replace(/ /g, '-');
    const times = seen.get(slug) ?? 0;
    seen.set(slug, times + 1);
    anchors.add(times === 0 ? slug : `${slug}-${times}`);
  }
  return anchors;
}

function brokenLinks(page: string): string[] {
  const text = withoutFences(readFileSync(page, 'utf8')).replace(/`[^`\n]*`/g, '');
  const links = [...text.matchAll(/\]\(([^)\s]+)[^)]*\)|(?:href|src|srcset)="([^"]+)"/g)].map((m) => (m[1] ?? m[2])!);
  return links.filter((link) => {
    if (/^(https?|mailto|data):/.test(link)) return false;
    const [path = '', anchor] = link.split('#');
    const target = path === '' ? page : resolve(dirname(page), path);
    if (!existsSync(target)) return true;
    return anchor !== undefined && target.endsWith('.md') && !anchorsOf(target).has(anchor);
  });
}

describe('The docs', () => {
  it('link only to pages, headings and pictures that exist', () => {
    const broken = pages.flatMap((page) => brokenLinks(page).map((link) => `${relative(ROOT, page)}: ${link}`));
    expect(broken).toEqual([]);
  });

  it('list every design page, so each one says whether it still holds', () => {
    const list = readFileSync(join(ROOT, 'docs/design/README.md'), 'utf8');
    const missing = readdirSync(join(ROOT, 'docs/design')).filter((name) => name.endsWith('.md') && name !== 'README.md' && !list.includes(`](${name}`));
    expect(missing).toEqual([]);
  });

  it('name only sections that Settings has', () => {
    const sections = new Set(SETTINGS.map((section) => section.label));
    const userPages = [join(ROOT, 'README.md'), join(ROOT, 'docs/troubleshooting.md'), ...['getting-started', 'guide', 'apps'].flatMap((f) => markdownIn(`docs/${f}`))];
    const unknown = userPages.flatMap((page) =>
      [...readFileSync(page, 'utf8').matchAll(/\*\*Settings\s+›\s+([^*›]+?)\s*(?:›[^*]*)?\*\*/g)]
        .map((m) => m[1]!.replace(/\s+/g, ' '))
        .filter((name) => !sections.has(name))
        .map((name) => `${relative(ROOT, page)}: Settings › ${name}`));
    expect(unknown).toEqual([]);
  });
});
