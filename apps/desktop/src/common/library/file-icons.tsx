import type { ReactElement } from 'react';
import type { FileEntry } from '@mobius/shared';
import { APP_ICONS } from '../basics/Rail';
import { ownerOf } from '../../review/review-view';
import { appOf } from '../../things';
import type { AppId } from '../../apps';
import { fileGlyph, type FileGlyph } from './files-view';

/** Files' icons, shared by the workspace's folders and the person's drives. */
export const GLYPH = {
  folder: <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.5h5.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" />,
  file: <><path d="M6 3.5h5.5l3 3v10H6z" /><path d="M11.5 3.5v3h3" /></>,
  workspace: <><rect x="3.5" y="4.5" width="13" height="11" rx="2" /><path d="M3.5 11.5h13M7 13.5h.01" /></>,
  // What Mobius made wears Mobius's own mark, never a sparkle.
  made: APP_ICONS.agent,
  back: <path d="M12 4.5 6.5 10l5.5 5.5" />,
  newFolder: <><path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.5h5.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" /><path d="M10 8.5v5M7.5 11h5" /></>,
  forward: <path d="m8 4.5 5.5 5.5L8 15.5" />,
  putBack: <><path d="M7.5 5 4.5 8l3 3" /><path d="M4.5 8h7a4 4 0 0 1 0 8H9" /></>,
  // A drive: a server's disk, a slab with its light.
  drive: <><rect x="3.5" y="6" width="13" height="8" rx="2" /><path d="M6.5 10h.01M9 10h4.5" /></>,
  add: <path d="M10 5v10M5 10h10" />,
  trash: <><path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5h6.6L14 6" /><path d="M8.7 8.5v4.5M11.3 8.5v4.5" /></>,
  // Recents: a clock face.
  recent: <><circle cx="10" cy="10" r="6.5" /><path d="M10 6.5V10l2.5 1.5" /></>,
  // A favourite: a star, as Finder's and Explorer's pinned places.
  star: <path d="m10 3.8 1.9 3.9 4.3.6-3.1 3 .7 4.3L10 13.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" />,
  zip: <><path d="M6 3.5h5.5l3 3v10H6z" /><path d="M9 4v1.5M10 5.5V7M9 7v1.5M10 8.5V10M8.8 10h1.4v2H8.8z" /></>,
};

/** What a file holds, drawn small: a page of lines, a picture, a note, a clip, brackets, a grid, a screen, a disk. */
const KIND_GLYPH: Record<Exclude<FileGlyph, 'file'>, ReactElement> = {
  text: <><path d="M6 3.5h5.5l3 3v10H6z" /><path d="M11.5 3.5v3h3M8.2 10.5h4.6M8.2 13h4.6" /></>,
  pdf: <><path d="M6 3.5h5.5l3 3v10H6z" /><path d="M11.5 3.5v3h3M8.2 9.5h3.6v2.2H8.2zM8.2 14h4.6" /></>,
  picture: <><rect x="3.5" y="4.5" width="13" height="11" rx="1.5" /><path d="m4 13.5 3.5-3.5 2.6 2.6 1.9-1.9 4 4" /><circle cx="12.8" cy="7.8" r="1" /></>,
  audio: <><path d="M8.5 13.8V5.6l6-1.4v8" /><circle cx="6.9" cy="13.8" r="1.6" /><circle cx="12.9" cy="12.2" r="1.6" /></>,
  video: <><rect x="3.5" y="5" width="13" height="10" rx="1.5" /><path d="m8.6 7.8 3.8 2.2-3.8 2.2z" /></>,
  archive: GLYPH.zip,
  code: <path d="m7.5 6.5-3.5 3.5 3.5 3.5M12.5 6.5l3.5 3.5-3.5 3.5" />,
  table: <><rect x="3.5" y="4.5" width="13" height="11" rx="1.5" /><path d="M3.5 8.2h13M3.5 11.8h13M8 4.5v11" /></>,
  slides: <><rect x="3.5" y="4.5" width="13" height="8.5" rx="1.5" /><path d="M10 13v2.5M7 15.5h6" /></>,
  database: <><path d="M5 6c0-1.1 2.2-2 5-2s5 .9 5 2v8c0 1.1-2.2 2-5 2s-5-.9-5-2z" /><path d="M5 6c0 1.1 2.2 2 5 2s5-.9 5-2M5 10c0 1.1 2.2 2 5 2s5-.9 5-2" /></>,
};

/** A row's icon: the app that opens it, in its colour; a folder in Finder blue; anything else by what it holds. */
export function FileIcon({ path, type, size = 'row' }: { path: string; type: FileEntry['type']; size?: 'row' | 'side' }) {
  const app: AppId | null = type === 'folder' ? appOf(path) : ownerOf(path);
  // Every folder is a folder; an app's own (notes/) carries that app's glyph small inside it, so it never reads as a file.
  const top = !path.includes('/');
  if (type === 'folder') return (
    <svg className="files-icon" data-size={size} data-glyph="folder" data-app={top && app ? app : undefined} viewBox="0 0 20 20" aria-hidden="true">
      {GLYPH.folder}
      {top && app && APP_ICONS[app] && <g className="files-icon-app" transform="translate(6.6 7.7) scale(0.34)" strokeWidth={3.6}>{APP_ICONS[app]}</g>}
    </svg>
  );
  if (app && APP_ICONS[app]) return <svg className="files-icon" data-size={size} data-app={app} viewBox="0 0 20 20" aria-hidden="true">{APP_ICONS[app]}</svg>;
  const glyph = fileGlyph(path);
  return <svg className="files-icon" data-size={size} data-glyph="file" data-holds={glyph === 'file' ? undefined : glyph} viewBox="0 0 20 20" aria-hidden="true">{glyph === 'file' ? GLYPH.file : KIND_GLYPH[glyph]}</svg>;
}

export const placeIcon = (glyph: 'workspace' | 'made' | 'trash' | 'drive' | 'add' | 'recent' | 'star') => <svg className="files-icon" data-size="side" data-glyph={glyph === 'workspace' ? 'place' : glyph} viewBox="0 0 20 20" aria-hidden="true">{GLYPH[glyph]}</svg>;

/** A size as Finder says it. */
export const size = (bytes: number | undefined) => (bytes === undefined ? '' : bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
