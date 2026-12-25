// Icons, choices and small pieces that several parts of 3D's editor use.
import type { ReactNode } from 'react';
import type { ObjectKind, LightKind, Vec3 } from '../scene-format';
import type { ViewName, Camera } from '../../cad/cad-view';


/** A picture's file name, from its place among the scene's files (spaces come as %20 there). */
export const nameOfRef = (ref: string) => { const last = ref.split('/').pop() ?? ref; try { return decodeURIComponent(last); } catch { return last; } };

export const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;
export const KIND_ICON: Record<ObjectKind, ReactNode> = {
  cube: <><path d="M10 3 16 6v7l-6 3-6-3V6z" /><path d="M4 6l6 3 6-3M10 9v7" /></>,
  sphere: <><circle cx="10" cy="10" r="6.5" /><ellipse cx="10" cy="10" rx="6.5" ry="2.2" /></>,
  cylinder: <><ellipse cx="10" cy="5.5" rx="5.5" ry="2" /><path d="M4.5 5.5v9c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2v-9" /></>,
  cone: <><path d="M10 3 4.5 14.5M10 3l5.5 11.5" /><ellipse cx="10" cy="14.5" rx="5.5" ry="2" /></>,
  torus: <><ellipse cx="10" cy="10" rx="7" ry="4" /><ellipse cx="10" cy="10" rx="2.8" ry="1.3" /></>,
  plane: <path d="M2.5 13 8 7h9.5L12 13z" />,
  person: <><circle cx="10" cy="4.5" r="2" /><path d="M10 7v5M5.5 8.500 10 8l4.500.5M10 12l-3 5M10 12l3 5" /></>,
  text: <path d="M4.500 16 10 4l5.500 12M6.500 12h7" />,
  line: <><path d="M4 14.500c1-9 5 2 6-4s5-6 6-6" /><circle cx="4" cy="15" r="1.300" /><circle cx="16" cy="4.500" r="1.300" /></>,
  mesh: <><path d="M4 14 8 4l8 5-4 8z" /><path d="M8 4l4 13M4 14l12-5" /></>,
  light: <><circle cx="10" cy="8" r="4" /><path d="M8 14.5h4M8.5 17h3" /></>,
  camera: <><rect x="2.5" y="6" width="10" height="8" rx="1.5" /><path d="m12.5 9 5-2.5v7l-5-2.5" /></>,
};
/** How thick a line is drawn, in metres, until it is changed. */
export const LINE_THICK = 0.08;
export const PERSON_ICON = <Icon>{KIND_ICON.person}</Icon>;
export const ADD_SOLIDS: Exclude<ObjectKind, 'mesh' | 'light' | 'camera'>[] = ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'text', 'line'];
export const ADD_LIGHTS: { type: LightKind; label: string }[] = [{ type: 'point', label: 'Point light' }, { type: 'sun', label: 'Sun' }, { type: 'spot', label: 'Spot light' }, { type: 'area', label: 'Soft box' }];
export const VIEW_BUTTONS: { id: ViewName | 'camera'; label: string; key: string }[] = [
  { id: 'front', label: 'Front', key: '1' }, { id: 'right', label: 'Right', key: '3' }, { id: 'top', label: 'Top', key: '7' }, { id: 'camera', label: 'Camera', key: '0' },
];
export const AXES = ['X', 'Y', 'Z'] as const;
export const UNIT: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export type Gesture = { kind: 'orbit' | 'pan'; x0: number; y0: number; cam: Camera; moved: boolean; pick?: { id: string | null; add: boolean; /** The tree or stone of a place that was pressed. */ thing?: string | null }; corners?: number[] };

export const round = (v: number, step = 1e-4) => Math.round(v / step) * step;

/** How deep a finished picture goes: deeper than the view, which is there at once. */
export const PICTURE_SAMPLES = 512;
/** Another depth, on this device: `mobius.scene.samples`, for a quick proof or an even cleaner picture. */
export const samples = () => { try { return Math.min(8192, Math.max(1, Number(localStorage.getItem('mobius.scene.samples')) || PICTURE_SAMPLES)); } catch { return PICTURE_SAMPLES; } };
