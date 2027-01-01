import { drawsOwn } from './common/library/app-covers';

// How each app's files look on a card: on the Desk, in Files and where a file is picked.
drawsOwn('studio', () => import('./apps/music/song-cover').then((m) => m.songCover));
drawsOwn('rooms', () => import('./apps/rooms/home-cover').then((m) => m.homeCover));
