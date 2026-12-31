import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * Who may use whom in the interface, so that a change in one app does not quietly change another. What several apps use
 * lives in common/, which knows no app; an app uses common/ and its own folder. The two lists hold what is still
 * otherwise. They only shrink: when a line is no longer true, take it off. Something new that a second app needs moves
 * to common/ instead of joining a list.
 */

/** What common/ still takes from an app. */
const COMMON_USES: Record<string, string> = {
  'between/file-out.ts': 'photo slides',
  'library/FilesRecent.tsx': 'sheets slides',
  'library/NotesSidebar.tsx': 'notes',
  'library/file-cover.ts': 'photo',
  'library/starts.ts': 'sheets',
  'library/work-cover-draw.ts': '3d cad circuits design whiteboard',
  'media/video-export.ts': 'paint',
  'work/Projects.tsx': 'notes',
  'work/actions.ts': 'database',
};

/** What an app still takes straight from another app. */
const APP_USES: Record<string, string> = {
  '3d': 'cad photo video',
  browser: 'media',
  cad: 'docs',
  calendar: 'messages',
  circuits: 'design',
  database: 'money',
  docs: 'notes',
  health: 'money',
  home: 'mail messages money store',
  mail: 'files sheets tasks',
  messages: 'browser mail',
  music: 'notes',
  notes: 'docs mail money music',
  paint: 'photo video',
  recorder: 'slides video',
  rooms: '3d cad',
  sheets: 'database',
  store: 'code',
  tasks: 'code',
  video: '3d music paint photo slides',
  whiteboard: 'paint',
};

const src = path.dirname(fileURLToPath(import.meta.url));
const files = (fs.readdirSync(src, { recursive: true }) as string[]).map((f) => f.replace(/\\/g, '/')).filter((f) => /\.tsx?$/.test(f) && !/\.(test|fake)\./.test(f));
/** The files a file imports, now or later, as paths from src/. */
const uses = (file: string): string[] => [...fs.readFileSync(path.join(src, file), 'utf8').matchAll(/(?:\bfrom |\bimport |\bimport\(|new URL\()'(\.{1,2}\/[^'?]+)/g)].map((m) => path.posix.join(path.posix.dirname(file), m[1]!));
const app = (file: string): string | null => /^apps\/([^/]+)\//.exec(file)?.[1] ?? null;
const lists = (found: Map<string, Set<string>>) => Object.fromEntries([...found].sort().map(([k, v]) => [k, [...v].sort().join(' ')]));
const collect = (pick: (file: string, used: string) => [string, string] | null) => {
  const found = new Map<string, Set<string>>();
  for (const file of files) for (const used of uses(file)) { const hit = pick(file, used); if (hit) found.set(hit[0], (found.get(hit[0]) ?? new Set()).add(hit[1])); }
  return lists(found);
};

describe('the parts of the interface', () => {
  it('common/ uses no app, but for what is listed', () => {
    expect(collect((file, used) => (file.startsWith('common/') && app(used) ? [file.slice(7), app(used)!] : null))).toEqual(COMMON_USES);
  });

  it('an app uses no other app, but for what is listed', () => {
    expect(collect((file, used) => { const a = app(file), b = app(used); return a && b && a !== b ? [a, b] : null; })).toEqual(APP_USES);
  });

  it('nothing but the window uses window/', () => {
    expect(files.filter((f) => !/^(window\/|App\.tsx$|main\.tsx$|lazy-apps\.tsx$)/.test(f) && uses(f).some((u) => u.startsWith('window/')))).toEqual([]);
  });
});
