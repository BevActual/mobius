import { DOOR, WALL_HEIGHT, WALL_THICKNESS, WINDOW, type Home, type Opening, type OpeningKind, type Vec2 } from './rooms-format';
import { FURNITURE, type FurnitureKind } from './rooms-furniture';

/** The homes Rooms offers where there is none yet: small, furnished and real, to walk about in and change. */
export interface HomeStart { id: string; name: string; home: Home }

type Line = readonly [Vec2, Vec2];
/** An opening: the wall it is in (counted from 1), how far along, and its width when not the usual one. */
type Gap = readonly [OpeningKind, wall: number, at: number, width?: number, swing?: Opening['swing']];
/** A piece: its middle, and which way its back is (north is the way it is kept, facing south). */
type Put = readonly [FurnitureKind, x: number, y: number, back?: 'north' | 'west' | 'south' | 'east', width?: number];
const TURN = { north: 0, west: 90, south: 180, east: 270 } as const;

function home(level: string, walls: readonly Line[], gaps: readonly Gap[], rooms: readonly (readonly [string, Vec2, string])[], pieces: readonly Put[]): Home {
  return {
    version: 1,
    levels: [{ id: 'l1', name: level, z: 0, height: WALL_HEIGHT }],
    walls: walls.map(([a, b], i) => ({ id: `w${i + 1}`, level: 'l1', a, b, thickness: WALL_THICKNESS })),
    openings: gaps.map(([kind, wall, at, width, swing], i) => ({ id: `o${i + 1}`, wall: `w${wall}`, kind, at, ...(kind === 'door' ? DOOR : WINDOW), ...(width ? { width } : {}), ...(swing ? { swing } : {}) })),
    rooms: rooms.map(([name, at, floor], i) => ({ id: `r${i + 1}`, level: 'l1', name, at, floor })),
    furniture: pieces.map(([kind, x, y, back = 'north', width], i) => ({ id: `f${i + 1}`, level: 'l1', kind, at: [x, y], w: width ?? FURNITURE[kind].w, d: FURNITURE[kind].d, h: FURNITURE[kind].h, turn: TURN[back] })),
    stairs: [],
  };
}
/** Four walls round a home `w` by `d`, from the south-west corner: south, east, north, west. */
const round = (w: number, d: number): Line[] => [[[0, 0], [w, 0]], [[w, 0], [w, d]], [[w, d], [0, d]], [[0, d], [0, 0]]];
const OAK = '#b98a5a', TILES = '#d9d6cf', CARPET = '#8c8f9a';

export const HOME_STARTS: readonly HomeStart[] = [
  { id: 'studio', name: 'Studio apartment', home: home('Studio', [...round(6, 5), [[4, 5], [4, 3]], [[4, 3], [6, 3]]],
    [['door', 1, 5.2], ['door', 5, 1.4, 0.8, 1], ['window', 1, 1.6, 1.8], ['window', 4, 2.5, 1.5]],
    [['Living and sleeping', [2, 2.5], OAK], ['Bathroom', [5, 4], TILES]],
    [['double-bed', 1.6, 3.92], ['sofa', 1.6, 0.53, 'south'], ['rug', 1.6, 1.8], ['table', 3.6, 1.7, 'north', 1.2], ['counter', 4.95, 2.62, 'north', 1.9], ['shower', 5.45, 4.45], ['toilet', 4.75, 4.57], ['basin', 5.7, 3.45, 'east']]) },
  { id: 'one-bed', name: 'One-bedroom apartment', home: home('Apartment', [...round(9, 6), [[5, 0], [5, 6]], [[5, 2.5], [9, 2.5]]],
    [['door', 1, 4.3], ['door', 5, 3.1, 0.8, 1], ['door', 5, 1.8, 0.8, 1], ['window', 3, 2, 1.8], ['window', 3, 6.5, 1.8], ['window', 4, 2.4, 1.6]],
    [['Living room', [2.5, 3], OAK], ['Bedroom', [7, 4.3], CARPET], ['Bathroom', [7, 1.2], TILES]],
    [['sofa', 0.53, 3.9, 'west'], ['rug', 2, 3.9, 'west'], ['tv-unit', 4.72, 4.7, 'east'], ['counter', 1.3, 0.38, 'south'], ['fridge', 2.85, 0.4, 'south'], ['table', 1.7, 1.9, 'north', 1.4], ['double-bed', 7.2, 4.92], ['wardrobe', 8.62, 3.3, 'east'], ['bath', 8.55, 1.25, 'east'], ['toilet', 6.3, 0.43, 'south'], ['basin', 7.2, 0.3, 'south']]) },
  { id: 'office', name: 'Garden office', home: home('Office', round(4, 3),
    [['door', 1, 3.2], ['window', 1, 1.3, 1.8], ['window', 4, 1.5, 1.2]],
    [['Office', [2, 1.5], OAK]],
    [['desk', 1.2, 2.57], ['chair', 1.2, 1.9, 'south'], ['shelves', 3.4, 2.75], ['armchair', 3.45, 1.55, 'east']]) },
];
