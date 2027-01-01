import { drawsOwn } from './common/library/app-covers';

// How each app's files look on a card: on the Desk, in Files and where a file is picked.
drawsOwn('studio', (path) => window.mobius.songs?.read(path), () => import('./apps/music/song-cover').then((m) => m.songCover));
drawsOwn('rooms', (path) => window.mobius.rooms?.read(path), () => import('./apps/rooms/home-cover').then((m) => m.homeCover));
