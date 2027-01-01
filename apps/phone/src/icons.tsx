import arrowUp from 'lucide-static/icons/arrow-up.svg?raw';
import archive from 'lucide-static/icons/archive.svg?raw';
import calendar from 'lucide-static/icons/calendar-days.svg?raw';
import camera from 'lucide-static/icons/camera.svg?raw';
import check from 'lucide-static/icons/check.svg?raw';
import down from 'lucide-static/icons/chevron-down.svg?raw';
import tasks from 'lucide-static/icons/circle-check.svg?raw';
import clock from 'lucide-static/icons/clock.svg?raw';
import layers from 'lucide-static/icons/layers.svg?raw';
import grid from 'lucide-static/icons/layout-grid.svg?raw';
import lock from 'lucide-static/icons/lock.svg?raw';
import pen from 'lucide-static/icons/pencil.svg?raw';
import plus from 'lucide-static/icons/plus.svg?raw';
import reply from 'lucide-static/icons/reply.svg?raw';
import search from 'lucide-static/icons/search.svg?raw';
import back from 'lucide-static/icons/chevron-left.svg?raw';
import next from 'lucide-static/icons/chevron-right.svg?raw';
import docs from 'lucide-static/icons/file-text.svg?raw';
import history from 'lucide-static/icons/history.svg?raw';
import globe from 'lucide-static/icons/globe.svg?raw';
import sheet from 'lucide-static/icons/sheet.svg?raw';
import database from 'lucide-static/icons/database.svg?raw';
import image from 'lucide-static/icons/image.svg?raw';
import mail from 'lucide-static/icons/mail.svg?raw';
import messages from 'lucide-static/icons/message-circle.svg?raw';
import mic from 'lucide-static/icons/mic.svg?raw';
import off from 'lucide-static/icons/monitor-off.svg?raw';
import note from 'lucide-static/icons/notebook-pen.svg?raw';
import share from 'lucide-static/icons/share.svg?raw';
import compose from 'lucide-static/icons/square-pen.svg?raw';
import money from 'lucide-static/icons/wallet.svg?raw';
import close from 'lucide-static/icons/x.svg?raw';

const ICONS = { archive, check, clock, down, grid, layers, lock, pen, plus, reply, search, tasks, arrowUp, calendar, camera, back, next, docs, history, image, mail, messages, mic, off, note, share, compose, money, close, globe, sheet, database };
export type IconName = keyof typeof ICONS;

/** Lucide's icons (ISC), a little lighter, as in the drawing. The markup is the package's own, built in. */
export const Icon = ({ name, size = 22 }: { name: IconName; size?: number }) => <span className="icon" aria-hidden="true" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;

const TILES: Record<string, [IconName, string]> = { mail: ['mail', '#3575da'], messages: ['messages', '#238a5c'], tasks: ['tasks', '#7463d3'], calendar: ['calendar', '#d24a43'], money: ['money', '#238a5c'], docs: ['docs', '#3575da'], browser: ['globe', '#1f8a97'], sheets: ['sheet', '#238a5c'], database: ['database', '#3575da'], files: ['docs', '#3575da'], photo: ['image', '#8a55c8'], note: ['note', '#b07d0a'], notes: ['note', '#b07d0a'] };
export function Tile({ app, size = 34 }: { app: string; size?: number }) {
  const t = TILES[app];
  return t ? <span className="tile" style={{ background: t[1], width: size, height: size, borderRadius: size * 0.28 }}><Icon name={t[0]} size={size * 0.56} /></span> : <span className="mark" style={{ width: size, height: size }}><Mark size={size * 0.72} /></span>;
}

/** The Mobius mark, the same loops as apps/desktop/src/common/basics/MobiusMark.tsx. */
const LOOPS = [
  'M25.64 17.20 C26.05 17.74 26.37 18.33 26.57 18.93 C26.77 19.54 26.84 20.17 26.80 20.78 C26.75 21.40 26.57 22.01 26.29 22.56 C26.00 23.12 25.60 23.62 25.13 24.01 C24.65 24.41 24.10 24.71 23.49 24.89 C22.89 25.08 22.24 25.15 21.57 25.11 C20.90 25.08 20.22 24.94 19.55 24.71 C18.88 24.48 18.22 24.17 17.60 23.79 C16.97 23.42 16.37 22.98 15.81 22.49 C15.25 21.99 14.72 21.45 14.24 20.87 C13.76 20.29 13.32 19.67 12.93 19.03 C12.54 18.38 12.19 17.70 11.90 17.01 A1.59 1.59 0 0 0 8.96 18.24 C9.31 19.09 9.73 19.90 10.20 20.68 C10.68 21.46 11.21 22.21 11.79 22.91 C12.37 23.61 13.01 24.28 13.71 24.88 C14.40 25.49 15.15 26.05 15.95 26.53 C16.76 27.01 17.62 27.42 18.53 27.73 C19.44 28.04 20.40 28.24 21.40 28.30 C22.40 28.35 23.43 28.25 24.42 27.94 C25.42 27.64 26.37 27.13 27.17 26.46 C27.98 25.79 28.64 24.96 29.12 24.03 C29.60 23.10 29.89 22.08 29.98 21.03 C30.06 19.98 29.92 18.92 29.60 17.94 C29.28 16.96 28.78 16.07 28.19 15.28 A1.59 1.59 0 0 0 25.64 17.20 Z',
  'M11.46 8.37 C11.72 7.74 12.07 7.17 12.50 6.70 C12.92 6.22 13.42 5.84 13.98 5.58 C14.54 5.31 15.16 5.16 15.78 5.13 C16.41 5.10 17.04 5.20 17.62 5.41 C18.20 5.62 18.73 5.95 19.19 6.38 C19.65 6.81 20.04 7.34 20.34 7.94 C20.65 8.54 20.87 9.20 21.01 9.89 C21.15 10.58 21.20 11.31 21.19 12.04 C21.18 12.77 21.10 13.51 20.95 14.24 C20.81 14.97 20.60 15.70 20.34 16.40 C20.08 17.11 19.76 17.80 19.40 18.46 C19.03 19.13 18.62 19.76 18.16 20.36 A1.59 1.59 0 0 0 20.70 22.29 C21.25 21.56 21.75 20.80 22.19 20.00 C22.63 19.20 23.01 18.37 23.33 17.51 C23.65 16.65 23.90 15.77 24.08 14.86 C24.26 13.96 24.36 13.03 24.38 12.09 C24.40 11.16 24.32 10.21 24.13 9.26 C23.94 8.32 23.64 7.38 23.19 6.49 C22.73 5.60 22.13 4.76 21.37 4.05 C20.61 3.34 19.70 2.77 18.71 2.41 C17.73 2.05 16.68 1.89 15.63 1.94 C14.59 1.99 13.55 2.25 12.61 2.70 C11.66 3.15 10.81 3.80 10.12 4.57 C9.43 5.34 8.90 6.21 8.52 7.13 A1.59 1.59 0 0 0 11.46 8.37 Z',
  'M10.90 25.07 C10.23 25.15 9.56 25.13 8.94 25.00 C8.31 24.87 7.73 24.63 7.22 24.28 C6.71 23.93 6.27 23.47 5.93 22.94 C5.60 22.42 5.36 21.82 5.26 21.21 C5.15 20.60 5.17 19.98 5.31 19.36 C5.45 18.75 5.72 18.15 6.08 17.59 C6.45 17.03 6.91 16.50 7.44 16.04 C7.98 15.57 8.57 15.16 9.21 14.80 C9.85 14.45 10.53 14.15 11.24 13.91 C11.95 13.67 12.68 13.49 13.42 13.36 C14.16 13.23 14.92 13.16 15.67 13.15 C16.43 13.13 17.19 13.17 17.94 13.26 A1.59 1.59 0 0 0 18.34 10.10 C17.43 9.99 16.52 9.94 15.61 9.96 C14.69 9.98 13.78 10.06 12.88 10.22 C11.98 10.37 11.09 10.59 10.21 10.89 C9.34 11.19 8.48 11.56 7.67 12.01 C6.85 12.47 6.06 13.01 5.34 13.64 C4.62 14.28 3.96 15.01 3.41 15.85 C2.87 16.69 2.44 17.63 2.21 18.64 C1.97 19.65 1.94 20.73 2.12 21.76 C2.30 22.80 2.69 23.79 3.25 24.66 C3.81 25.54 4.55 26.31 5.42 26.91 C6.28 27.50 7.27 27.91 8.28 28.12 C9.29 28.34 10.31 28.36 11.29 28.23 A1.59 1.59 0 0 0 10.90 25.07 Z',
];
export const Mark = ({ size }: { size: number }) => <svg width={size} height={size} viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">{LOOPS.map((d) => <path key={d} d={d} />)}</svg>;
