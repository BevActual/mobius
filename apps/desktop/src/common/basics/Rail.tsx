import type { ReactNode } from 'react';

/** One icon per app, shared by the Go button, the launcher and the app hub. (The rail they were drawn for is gone:
 * docs/design/panel-layouts.md.) */
export const APP_ICONS: Record<string, ReactNode> = {
  // The Mobius mark (the trefoil), filled: the one icon that is not a line drawing.
  agent: <><path d="M15.34 10.06 L15.64 10.36 L15.91 10.66 L16.13 10.97 L16.32 11.29 L16.48 11.60 L16.59 11.90 L16.67 12.20 L16.71 12.49 L16.73 12.76 L16.71 13.02 L16.66 13.26 L16.59 13.49 L16.49 13.70 L16.36 13.90 L16.21 14.08 L16.03 14.25 L15.82 14.40 L15.59 14.53 L15.32 14.64 L15.04 14.73 L14.72 14.79 L14.38 14.82 L14.02 14.83 L13.64 14.80 L13.25 14.73 L12.85 14.63 L12.44 14.49 L12.02 14.33 L11.61 14.11 L11.19 13.87 L10.78 13.59 L10.39 13.29 L10.00 12.94 L9.63 12.58 L9.28 12.18 L8.95 11.76 L8.64 11.32 L8.37 10.86 L8.12 10.38 L7.89 10.08 L7.56 9.89 L7.19 9.84 L6.82 9.94 L6.52 10.17 L6.33 10.49 L6.28 10.87 L6.38 11.24 L6.68 11.81 L7.02 12.37 L7.39 12.91 L7.79 13.42 L8.22 13.90 L8.67 14.36 L9.14 14.78 L9.64 15.16 L10.15 15.51 L10.67 15.82 L11.21 16.08 L11.76 16.31 L12.31 16.49 L12.86 16.63 L13.40 16.72 L13.94 16.76 L14.47 16.76 L14.99 16.71 L15.50 16.61 L15.98 16.47 L16.44 16.27 L16.87 16.03 L17.26 15.75 L17.61 15.42 L17.92 15.05 L18.18 14.64 L18.39 14.21 L18.54 13.75 L18.62 13.27 L18.66 12.79 L18.64 12.29 L18.56 11.80 L18.43 11.31 L18.25 10.83 L18.02 10.36 L17.74 9.90 L17.42 9.46 L17.06 9.04 L16.65 8.64 L16.33 8.44 L15.96 8.38 L15.59 8.47 L15.28 8.69 L15.09 9.02 L15.03 9.39 L15.12 9.76 Z" fill="currentColor" stroke="none" /><path d="M7.38 5.36 L7.49 4.96 L7.62 4.57 L7.77 4.22 L7.94 3.89 L8.14 3.61 L8.34 3.35 L8.56 3.13 L8.79 2.95 L9.02 2.80 L9.26 2.69 L9.49 2.60 L9.72 2.55 L9.96 2.53 L10.19 2.54 L10.43 2.58 L10.66 2.65 L10.90 2.76 L11.13 2.89 L11.36 3.06 L11.58 3.27 L11.79 3.51 L11.99 3.79 L12.17 4.10 L12.33 4.44 L12.48 4.82 L12.59 5.22 L12.68 5.64 L12.73 6.09 L12.76 6.56 L12.76 7.04 L12.72 7.53 L12.65 8.03 L12.55 8.53 L12.41 9.04 L12.24 9.54 L12.04 10.04 L11.81 10.53 L11.56 10.99 L11.27 11.45 L11.12 11.80 L11.12 12.18 L11.26 12.52 L11.53 12.79 L11.88 12.94 L12.26 12.94 L12.61 12.80 L12.88 12.53 L13.22 11.98 L13.54 11.41 L13.82 10.82 L14.06 10.21 L14.27 9.60 L14.44 8.98 L14.56 8.36 L14.65 7.74 L14.69 7.12 L14.70 6.51 L14.66 5.91 L14.59 5.32 L14.47 4.76 L14.31 4.21 L14.12 3.69 L13.89 3.20 L13.62 2.74 L13.31 2.31 L12.98 1.93 L12.61 1.58 L12.21 1.28 L11.79 1.03 L11.34 0.84 L10.88 0.69 L10.40 0.61 L9.92 0.59 L9.44 0.64 L8.97 0.74 L8.51 0.89 L8.07 1.11 L7.66 1.38 L7.26 1.69 L6.91 2.06 L6.58 2.46 L6.29 2.89 L6.03 3.36 L5.81 3.87 L5.63 4.39 L5.49 4.95 L5.48 5.32 L5.62 5.68 L5.88 5.95 L6.23 6.10 L6.61 6.11 L6.96 5.98 L7.23 5.71 Z" fill="currentColor" stroke="none" /><path d="M7.29 14.59 L6.88 14.71 L6.48 14.78 L6.10 14.82 L5.73 14.83 L5.39 14.81 L5.06 14.76 L4.76 14.68 L4.49 14.57 L4.25 14.44 L4.03 14.30 L3.84 14.14 L3.69 13.96 L3.55 13.76 L3.44 13.56 L3.36 13.33 L3.31 13.09 L3.28 12.84 L3.28 12.57 L3.31 12.29 L3.39 11.99 L3.49 11.69 L3.63 11.38 L3.81 11.06 L4.03 10.75 L4.28 10.44 L4.58 10.14 L4.90 9.86 L5.26 9.58 L5.65 9.32 L6.07 9.09 L6.51 8.88 L6.98 8.68 L7.47 8.52 L7.97 8.39 L8.49 8.28 L9.03 8.21 L9.56 8.17 L10.10 8.16 L10.64 8.18 L11.01 8.13 L11.34 7.94 L11.57 7.64 L11.67 7.28 L11.62 6.91 L11.44 6.57 L11.14 6.34 L10.77 6.24 L10.12 6.22 L9.47 6.23 L8.81 6.28 L8.17 6.38 L7.54 6.50 L6.91 6.66 L6.31 6.86 L5.73 7.10 L5.17 7.37 L4.64 7.67 L4.14 8.00 L3.67 8.36 L3.24 8.74 L2.84 9.15 L2.49 9.57 L2.17 10.02 L1.91 10.49 L1.69 10.96 L1.52 11.45 L1.41 11.94 L1.35 12.43 L1.34 12.93 L1.39 13.41 L1.50 13.88 L1.67 14.34 L1.89 14.76 L2.16 15.16 L2.49 15.52 L2.85 15.84 L3.26 16.11 L3.69 16.34 L4.16 16.52 L4.65 16.65 L5.16 16.73 L5.69 16.77 L6.23 16.76 L6.77 16.69 L7.32 16.59 L7.87 16.44 L8.20 16.26 L8.44 15.96 L8.54 15.60 L8.50 15.22 L8.32 14.89 L8.03 14.66 L7.66 14.55 Z" fill="currentColor" stroke="none" /></>,
  search: <><circle cx="9" cy="9" r="5" /><path d="m13 13 3.5 3.5" /></>,
  browser: <><circle cx="10" cy="10" r="7" /><path d="m12.8 7.2-1.6 4-4 1.6 1.6-4z" /></>,
  // A notepad with its binding rings, so Notes, Docs (a folded page) and Knowledge (linked ideas) each read apart.
  notes: <><rect x="4.5" y="4" width="11" height="13" rx="1.5" /><path d="M7.5 2.5v3M10 2.5v3M12.5 2.5v3M7.5 9.5h5M7.5 12.5h3.5" /></>,
  tasks: <><rect x="3.5" y="4" width="5" height="5" rx="1" /><path d="m4.8 6.5 1 1 1.6-2M11 6.5h5.5M11 13.5h5.5" /><rect x="3.5" y="11" width="5" height="5" rx="1" /></>,
  calendar: <><rect x="3.5" y="4.5" width="13" height="12" rx="2" /><path d="M3.5 8.5h13M7 3v3M13 3v3M7 11.5h2M11 11.5h2M7 14h2" /></>,
  sheets: <><rect x="3.5" y="4" width="13" height="12" rx="2" /><path d="M3.5 8h13M3.5 12h13M8 4v12" /></>,
  messages: <><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h9A1.5 1.5 0 0 1 16 5.5v6a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3h0A1.5 1.5 0 0 1 4 11.5z" /><path d="M7 7.5h6M7 10h4" /></>,
  mail: <><rect x="3" y="5" width="14" height="10.5" rx="2" /><path d="m3.5 6 6.5 5 6.5-5" /></>,
  slides: <><rect x="3" y="4" width="14" height="9.5" rx="1.5" /><path d="M10 13.5V16M7 16.5h6M8.5 7l3 1.8-3 1.8z" /></>,
  // Store: a shopping bag (a place to add things), not the lines that read as a menu.
  skills: <><path d="M4.5 7h11l-.8 9.5h-9.4z" /><path d="M7.5 7V6a2.5 2.5 0 0 1 5 0v1" /></>,
  video: <><rect x="3" y="5" width="10.5" height="10" rx="2" /><path d="m13.5 8.5 3.5-2v7l-3.5-2" /></>,
  studio: <><path d="M8 15.5V5l8-1.5V14" /><circle cx="6" cy="15.5" r="2" /><circle cx="14" cy="14" r="2" /></>,
  photo: <><rect x="3" y="4.5" width="14" height="11" rx="2" /><path d="m3.5 13.5 4-4 3 3 2-2 4 4" /><circle cx="13" cy="8" r="1.3" /></>,
  // Paint: a round brush with a drop of paint.
  canvas: <><path d="M15.8 3.6a1.4 1.4 0 0 1 0 2l-6.3 6.3-2-2 6.3-6.3a1.4 1.4 0 0 1 2 0z" /><path d="M7.5 9.9c-1.6-.4-3 .7-3 2.4 0 1.5-.7 2.4-1.5 2.9 2.2.9 5.5.5 6.3-1.6.4-1 .1-2.1-.6-2.7" /></>,
  design: <><path d="M4 16l1-4 8.5-8.5a2.1 2.1 0 0 1 3 3L8 15z" /><path d="M12 5l3 3M4 16h5" /></>,
  code: <><path d="m7 6-4 4 4 4M13 6l4 4-4 4M11 4.5l-2 11" /></>,
  docs: <><path d="M5.5 3h6l3 3v11h-9z" /><path d="M11.5 3v3h3M7.5 9.5h5M7.5 12h5M7.5 14.5h3" /></>,
  research: <><circle cx="8.5" cy="8.5" r="4.5" /><path d="m12 12 4.5 4.5M6.5 8.5h4M8.5 6.5v4" /></>,
  projects: <><path d="M3.5 6.5h5l1.5 1.5h6.5v7.5h-13z" /><path d="M3.5 6.5v-2h5" /></>,
  wiki: <><circle cx="6" cy="6" r="2" /><circle cx="14.5" cy="8" r="2" /><circle cx="8" cy="14.5" r="2" /><path d="m8 6.5 4.6 1.1M13.1 9.5l-3.6 3.6M6.5 8l1 4.5" /></>,
  reader: <><path d="M10 5.5C8.5 4.3 6.3 4 3.5 4.5v11c2.8-.5 5 0 6.5 1 1.5-1 3.7-1.5 6.5-1v-11c-2.8-.5-5-.2-6.5 1z" /><path d="M10 5.5v11" /></>,
  database: <><ellipse cx="10" cy="5.5" rx="6" ry="2.5" /><path d="M4 5.5v9c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-9M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5" /></>,
  terminal: <><rect x="3" y="4" width="14" height="12" rx="2" /><path d="m6.5 8 2.5 2-2.5 2M10.5 13h3" /></>,
  board: <><rect x="3" y="3.5" width="6" height="6" rx="1" /><rect x="11" y="10.5" width="6" height="6" rx="1" /><path d="M9 6.5h3.5a1.5 1.5 0 0 1 1.5 1.5v2.5" /></>,
  publish: <><path d="M5 3.5h7l3 3v10H5z" /><path d="M7.5 8h5M7.5 10.5h5M7.5 13h3" /><path d="M12 3.5v3h3" /></>,
  play: <path d="M6.500 4.200v11.600a.8.8 0 0 0 1.200.7l9.300-5.800a.8.8 0 0 0 0-1.400L7.700 3.500a.8.8 0 0 0-1.200.7z" />,
  circuits: <><rect x="6" y="6" width="8" height="8" rx="1.500" /><path d="M8 6V3M12 6V3M8 17v-3M12 17v-3M6 8H3M6 12H3M17 8h-3M17 12h-3" /></>,
  rooms: <><path d="M3 17V8.5L10 3l7 5.5V17z" /><path d="M10 17v-5h4v5M3 11h7" /></>,
  lab: <><path d="M7.5 3.3h5M8.300 3.300v4.400L4 15a1.200 1.200 0 0 0 1 1.800h10a1.200 1.200 0 0 0 1-1.800l-4.300-7.300V3.300" /><path d="M6.200 11.800h7.600" /></>,
  maps: <><path d="M10 17.3s5.3-4.7 5.3-9A5.3 5.3 0 0 0 4.7 8.300c0 4.300 5.300 9 5.300 9z" /><circle cx="10" cy="8.2" r="1.900" /></>,
  health: <><path d="M10 16.3S3.3 12.3 3.3 7.7a3.4 3.4 0 0 1 6.7-.9 3.4 3.4 0 0 1 6.7.9c0 4.6-6.7 8.6-6.7 8.6z" /><path d="M5.8 10h2l1.3-2.3 1.7 4 1.1-1.7h2.3" /></>,
  money: <><rect x="2.5" y="5" width="15" height="10" rx="1.5" /><circle cx="10" cy="10" r="2.2" /><path d="M5 8v4M15 8v4" /></>,
  cards: <><rect x="6" y="3" width="11" height="13" rx="1.5" /><path d="M4 6v10.5A1.5 1.5 0 0 0 5.5 18H13" /><path d="M9 8h5M9 11h3" /></>,
  pdf: <><path d="M5 2.5h7l3.5 3.5v11.5H5z" /><path d="M12 2.5V6h3.5" /><path d="M7.5 10.5h5M7.5 13h5M7.5 15.5h3" /></>,
  type: <><path d="M4 16 9.5 4h1L16 16" /><path d="M6.5 11.5h7" /><path d="M3 16h3M14 16h3" /></>,
  recorder: <><circle cx="10" cy="10" r="7.2" /><circle cx="10" cy="10" r="3.6" fill="currentColor" stroke="none" /></>,
  media: <><rect x="3" y="4" width="14" height="10" rx="1.5" /><path d="M8.5 7v4l3.5-2Z" /><path d="M7 17h6" /></>,
  contacts: <><circle cx="10" cy="7.5" r="3" /><path d="M4.5 16.5c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" /></>,
  passwords: <><rect x="4.5" y="9" width="11" height="8" rx="1.5" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /><path d="M10 12.5v1.5" /></>,
  forms: <><rect x="4" y="2.5" width="12" height="15" rx="1.5" /><path d="M7 7h.01M9.5 7H13M7 10.5h.01M9.5 10.5H13M7 14h.01M9.5 14H12" /></>,
  notebook: <><rect x="4" y="3" width="12" height="14" rx="1.5" /><path d="M7 7l2 1.5L7 10M10.5 11H13" /></>,
  scene: <><circle cx="8" cy="11.5" r="4.5" /><path d="M12.5 4.5h5v5h-5z" /><path d="M2.5 17.5h15" /></>,
  cad: <><path d="M10 2.5 16.5 6v8L10 17.5 3.5 14V6z" /><path d="M3.5 6 10 9.5 16.5 6M10 9.5v8" /></>,
  motion: <><circle cx="12.5" cy="10" r="4" /><path d="M3 7h4M2 10h5M3 13h4" /></>,
  files: <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.5h5.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" />,
  views: <><rect x="3.5" y="3.5" width="13" height="5.5" rx="1.5" /><rect x="3.5" y="11" width="5.5" height="5.5" rx="1.5" /><rect x="11" y="11" width="5.5" height="5.5" rx="1.5" /></>,
};

/** One of Mobius's own apps: Agents, Activity, Abilities and Settings. */
export interface OwnApp {
  id: 'bots' | 'activity' | 'changes' | 'extensions' | 'settings';
  name: string;
  /** It is the one showing. */
  current: boolean;
  run: () => void;
}

/** The marks of Mobius's own apps. */
export const OWN_ICONS: Record<OwnApp['id'], ReactNode> = {
  bots: <><rect x="4.5" y="7" width="11" height="8.5" rx="2.5" /><path d="M10 7V4.5M8 11h.01M12 11h.01" /></>,
  activity: <path d="M3 10.5h3l2-5 4 9 2-4h3" />,
  changes: <><path d="M4 10a6 6 0 1 0 12 0 6 6 0 0 0-12 0" /><path d="m7.5 10 1.8 1.8 3.4-3.6" /></>,
  extensions: <><path d="M4.5 7h11l-.8 9.5h-9.4z" /><path d="M7.5 7V6a2.5 2.5 0 0 1 5 0v1" /></>,
  settings: <><circle cx="10" cy="10" r="2.5" /><path d="M10 2.8v1.9M10 15.3v1.9M2.8 10h1.9M15.3 10h1.9M4.9 4.9l1.35 1.35M13.75 13.75l1.35 1.35M4.9 15.1l1.35-1.35M13.75 6.25l1.35-1.35" /><circle cx="10" cy="10" r="5.2" /></>,
};
