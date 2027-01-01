import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@mobius/shared';
import { fileKind, folderNamed, shownName, sortEntries, typedFolderParts, unusedFolder } from './files-view';

const entries: FileEntry[] = [
  { name: 'b.md', type: 'file', bytes: 50, modified: 300 },
  { name: 'Zed', type: 'folder' },
  { name: 'a10.csv', type: 'file', bytes: 900, modified: 100 },
  { name: 'a2.png', type: 'file', bytes: 10, modified: 200 },
  { name: 'alpha', type: 'folder' },
];

describe('Files list', () => {
  it('says what each row is: an app kind, an app folder, or by extension', () => {
    expect(fileKind('notes/Work/Plan.md', 'file')).toBe('Note');
    expect(fileKind('sheets/Budget/Sheet 1.csv', 'file')).toBe('Sheet');
    expect(fileKind('notes', 'folder')).toBe('Notes folder');
    expect(fileKind('notes/Work', 'folder')).toBe('Folder');
    expect(fileKind('README.md', 'file')).toBe('Markdown');
    expect(fileKind('scan.pdf', 'file')).toBe('PDF');
    expect(fileKind('thing.xyz', 'file')).toBe('XYZ file');
    expect(fileKind('LICENSE', 'file')).toBe('File');
  });

  it('keeps folders first and sorts names as people count (a2 before a10)', () => {
    expect(sortEntries(entries, { by: 'name', down: false }, '').map((e) => e.name)).toEqual(['alpha', 'Zed', 'a2.png', 'a10.csv', 'b.md']);
    expect(sortEntries(entries, { by: 'name', down: true }, '').map((e) => e.name)).toEqual(['Zed', 'alpha', 'b.md', 'a10.csv', 'a2.png']);
  });

  it('sorts by date, size and kind, folders still first', () => {
    expect(sortEntries(entries, { by: 'size', down: true }, '').map((e) => e.name)).toEqual(['Zed', 'alpha', 'a10.csv', 'b.md', 'a2.png']);
    expect(sortEntries(entries, { by: 'modified', down: true }, '').map((e) => e.name)).toEqual(['Zed', 'alpha', 'b.md', 'a2.png', 'a10.csv']);
    expect(sortEntries(entries, { by: 'kind', down: false }, '').map((e) => e.name)).toEqual(['alpha', 'Zed', 'a10.csv', 'b.md', 'a2.png']);
  });
});

describe('what a file holds, for its icon', () => {
  it('reads the kind from the extension, and leaves an unknown one as a plain file', async () => {
    const { fileGlyph } = await import('./files-view');
    expect(['a.md', 'b.DOCX', 'c.png', 'd.mp3', 'e.mov', 'f.zip', 'g.ts', 'h.json', 'i.csv', 'j.xlsx', 'k.pptx', 'l.pdf', 'm.sqlite'].map(fileGlyph))
      .toEqual(['text', 'text', 'picture', 'audio', 'video', 'archive', 'code', 'code', 'table', 'table', 'slides', 'pdf', 'database']);
    expect(['README', 'thing.xyz', 'archive.tar.gz', 'folder.v2/notes'].map(fileGlyph)).toEqual(['file', 'file', 'archive', 'file']);
  });
});

describe('renaming many at once', () => {
  it('replaces, adds and numbers, keeping each extension', async () => {
    const { renamedAll } = await import('./files-view');
    const names = [{ name: 'IMG_001.jpg' }, { name: 'IMG_002.JPG' }, { name: 'Trip IMG notes' }, { name: 'IMG.d', folder: true }];
    expect(renamedAll(names, { kind: 'replace', find: 'IMG', with: 'Lisbon' })).toEqual(['Lisbon_001.jpg', 'Lisbon_002.JPG', 'Trip Lisbon notes', 'Lisbon.d']);
    expect(renamedAll(names.slice(0, 2), { kind: 'add', text: '2026 ', where: 'before' })).toEqual(['2026 IMG_001.jpg', '2026 IMG_002.JPG']);
    expect(renamedAll(names.slice(0, 2), { kind: 'add', text: ' (edited)', where: 'after' })).toEqual(['IMG_001 (edited).jpg', 'IMG_002 (edited).JPG']);
    const twelve = Array.from({ length: 12 }, (_, i) => ({ name: `x${i}.png` }));
    const numbered = renamedAll(twelve, { kind: 'number', base: 'Lisbon', start: 1, where: 'after' });
    expect([numbered[0], numbered[11]]).toEqual(['Lisbon 01.png', 'Lisbon 12.png']);
    expect(renamedAll([{ name: '.env' }], { kind: 'number', base: '', start: 7, where: 'before' })).toEqual(['7']);
  });
  it('says why new names cannot be used', async () => {
    const { manyRenameProblem } = await import('./files-view');
    expect(manyRenameProblem(['a.txt', 'b.txt'], ['x.txt', 'y.txt'], ['x.txt', 'y.txt', 'c.txt'])).toBeNull();
    expect(manyRenameProblem(['a.txt', 'A.TXT'], ['x', 'y'], [])).toMatch(/Two would be called/);
    expect(manyRenameProblem(['c.txt'], ['x.txt'], ['x.txt', 'C.txt'])).toMatch(/already in this folder/);
    // Swapping two names among themselves is fine.
    expect(manyRenameProblem(['y.txt', 'x.txt'], ['x.txt', 'y.txt'], ['x.txt', 'y.txt'])).toBeNull();
    expect(manyRenameProblem(['a/b'], ['x'], [])).toMatch(/character/);
    expect(manyRenameProblem([''], ['x'], [])).toMatch(/empty/);
  });
});

describe('Go to folder', () => {
  it('reads a typed folder path', () => {
    expect(typedFolderParts('/notes/P2 build/')).toEqual(['notes', 'P2 build']);
    expect(typedFolderParts('~/Workspace/docs')).toEqual(['docs']);
    expect(typedFolderParts('Workspace')).toEqual([]);
    expect(typedFolderParts('notes\\a/../b')).toEqual(['notes', 'b']);
    expect(typedFolderParts('..')).toBeNull();
  });
  it('finds a folder by its name or the name it shows as, in any case', () => {
    const shown = (n: string) => (n === 'notes' ? 'Notes' : n === 'sheets' ? 'Sheets' : n);
    expect(folderNamed(['notes', 'Receipts'], 'Notes', shown)).toBe('notes');
    expect(folderNamed(['notes', 'Receipts'], 'receipts', shown)).toBe('Receipts');
    expect(folderNamed(['notes'], 'Mail', shown)).toBeNull();
  });
});

describe('names where files from everywhere are listed', () => {
  const called = (path: string, title?: string) => shownName({ path, name: path.slice(path.lastIndexOf('/') + 1), type: 'file', ...(title ? { title } : {}) });
  it('calls a file what its app calls it', () => {
    expect(called('docs/Documents/Untitled.md', 'Q4 board update')).toBe('Q4 board update');
    expect(called('notes/Notes/Untitled.md')).toBe('Untitled');
    expect(called('sheets/Board numbers/Sheet 1.csv')).toBe('Board numbers');
    expect(called('sheets/Board numbers/Costs.csv')).toBe('Board numbers · Costs');
    expect(called('designs/Designs/Poster.json')).toBe('Poster');
    expect(called('video/The Last Cape/cut.json')).toBe('The Last Cape');
    expect(called('video/The Last Cape/Reef.mp4')).toBe('Reef.mp4');
  });
  it('leaves every other file its whole name', () => {
    expect(called('Reports/plan.md')).toBe('plan.md');
    expect(called('code/site/package.json')).toBe('package.json');
    expect(called('notes/Notes/Trip files/map.png')).toBe('map.png');
  });
  it('an app\'s folder with nothing in it is not shown, the person\'s own is', () => {
    expect(unusedFolder({ name: 'cards', type: 'folder', items: 0 })).toBe(true);
    expect(unusedFolder({ name: 'cards', type: 'folder', items: 1 })).toBe(false);
    expect(unusedFolder({ name: 'Receipts', type: 'folder', items: 0 })).toBe(false);
  });
});
