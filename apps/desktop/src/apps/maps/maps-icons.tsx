import type { ReactNode } from 'react';
const icon = (d: string, more?: ReactNode) => <svg viewBox="0 0 20 20" aria-hidden="true">{more}<path d={d} /></svg>;
export const MAP_ICONS = {
  here: icon('M10 2.500v3M10 14.500v3M2.500 10h3M14.500 10h3', <circle cx="10" cy="10" r="4.500" />),
  ruler: icon('m3 13.500 10.500-10.500 3.500 3.500L6.500 17zM6 10.500l1.700 1.700M8.700 7.800l1.200 1.200M11.400 5.100l1.700 1.700'),
  layers: icon('m10 3.500 7 3.700-7 3.700-7-3.700zM3.500 10.600 10 14l6.500-3.400M3.500 13.600 10 17l6.500-3.400'),
  clock: icon('M10 6.500V10l2.500 1.800', <circle cx="10" cy="10" r="6.500" />),
  find: icon('M9 4a5 5 0 1 1 0 10A5 5 0 0 1 9 4zM13 13l3.500 3.500'),
  close: icon('m6 6 8 8M14 6l-8 8'),
};
