import { describe, expect, it } from 'vitest';
import {
  addToPlaylist, albumsOf, continuing, durationOf, episodeFile, guessFilm, leftAt, leftWords, parseFeed, parseLibrary, refreshed, shelfOf, showsOf,
  chapterAt, nextChapterStart, previousChapterStart, sleepVolume, sleepWords, srtToVtt, startAt, timeWords, titleOf, writeLibrary, type MediaItem, type Podcast,
} from './media-format';

const item = (key: string, more: Partial<MediaItem> = {}): MediaItem => ({ key, kind: /\.(mp4|mkv|mov|webm|m4v)$/.test(key) ? 'video' : 'audio', size: 1, modified: 0, ...more });

describe('media library', () => {
  it('reads leniently and writes back the same', () => {
    const lib = parseLibrary('{"version":1,"podcasts":[{"feed":"https://x/f.xml","title":"Show","episodes":[{"url":"https://x/1.mp3","title":"One","file":"p/Show/One.mp3"},{"title":"no url"}]}],"places":{"0/a.mp4":{"at":12.5},"bad":{}},"playlists":[{"name":"Run","items":["0/a.mp3",3]}],"extra":true}');
    expect(lib.podcasts[0]!.episodes).toHaveLength(1);
    expect(lib.podcasts[0]!.episodes[0]!.id).toBe('https://x/1.mp3');
    expect(lib.places).toEqual({ '0/a.mp4': { at: 12.5 } });
    expect(lib.playlists).toEqual([{ name: 'Run', items: ['0/a.mp3'] }]);
    expect(parseLibrary(writeLibrary(lib))).toEqual(lib);
    expect(parseLibrary('not json').podcasts).toEqual([]);
  });

  it('guesses films and episodes from file names', () => {
    expect(guessFilm('0/Films/The.Third.Man.1949.1080p.BluRay.x264.mkv')).toEqual({ kind: 'film', title: 'The Third Man', year: 1949 });
    expect(guessFilm('0/Films/Metropolis (1927).mp4')).toEqual({ kind: 'film', title: 'Metropolis', year: 1927 });
    expect(guessFilm('0/Night of the Living Dead.mp4')).toEqual({ kind: 'film', title: 'Night of the Living Dead' });
    expect(guessFilm('0/TV/Sherlock.S02E03.The.Reichenbach.Fall.720p.mkv')).toEqual({ kind: 'episode', show: 'Sherlock', season: 2, episode: 3, title: 'The Reichenbach Fall' });
    expect(guessFilm('0/TV/Bonanza/Season 1/s01e05.mp4')).toEqual({ kind: 'episode', show: 'Bonanza', season: 1, episode: 5, title: undefined });
    expect(guessFilm('0/x/Show Name 3x07.mp4')).toMatchObject({ kind: 'episode', show: 'Show Name', season: 3, episode: 7 });
  });

  it('puts each file on its shelf', () => {
    expect(shelfOf(item('0/a/Film (2001).mp4'))).toBe('films');
    expect(shelfOf(item('0/a/Show S01E01.mp4'))).toBe('shows');
    expect(shelfOf(item('0/Music/Artist/01 Song.mp3'))).toBe('music');
    expect(shelfOf(item('0/Audiobooks/Book/01.mp3'))).toBe('audiobooks');
    expect(shelfOf(item('0/x/Book.m4b'))).toBe('audiobooks');
    expect(shelfOf(item('p/Show/2024-01-01 One.mp3'))).toBe('podcasts');
    expect(titleOf(item('0/Music/A/03 - Blue Moon.mp3'))).toBe('Blue Moon');
    expect(titleOf(item('0/Music/A/x.mp3', { title: 'Tagged' }))).toBe('Tagged');
  });

  it('gathers albums by tag or folder and shows by season', () => {
    const albums = albumsOf([
      item('0/M/Kind/02.mp3', { album: 'Kind of Blue', artist: 'Miles Davis', track: 2, year: 1959 }),
      item('0/M/Kind/01.mp3', { album: 'Kind of Blue', artist: 'Miles Davis', track: 1, cover: true }),
      item('0/M/Loose/b.mp3'),
      item('0/M/Loose/a.mp3'),
    ]);
    expect(albums.map((a) => [a.title, a.artist, a.items.map((i) => i.key)])).toEqual([
      ['Loose', '', ['0/M/Loose/a.mp3', '0/M/Loose/b.mp3']],
      ['Kind of Blue', 'Miles Davis', ['0/M/Kind/01.mp3', '0/M/Kind/02.mp3']],
    ]);
    expect(albums[1]!.year).toBe(1959);
    // Untagged songs at the top of a folder the person added go under that folder's name, never its number.
    expect(albumsOf([item('1/x.mp3'), item('1/y.mp3')], [{ path: '/a', name: 'A' }, { path: '/b', name: 'Road trip' }]).map((a) => a.title)).toEqual(['Road trip']);
    expect(albumsOf([item('3/x.mp3')]).map((a) => a.title)).toEqual(['Songs']);
    expect(albums[1]!.cover).toBe('0/M/Kind/01.mp3');
    const shows = showsOf([item('0/T/Show.S01E02.mp4'), item('0/T/Show.S02E01.mp4'), item('0/T/show.s01e01.mp4')]);
    expect(shows).toHaveLength(1);
    expect(shows[0]!.items.map((e) => `${e.season}x${e.episode}`)).toEqual(['1x1', '1x2', '2x1']);
  });

  it('remembers where things were left', () => {
    let lib = parseLibrary('{}');
    lib = leftAt(lib, '0/a.mp4', 600.4, 5400, new Date('2026-12-01T10:00:00Z'));
    lib = leftAt(lib, '0/b.mp4', 30, 5400, new Date('2026-12-02T10:00:00Z'));
    expect(startAt(lib, '0/a.mp4')).toBe(600);
    expect(leftWords(lib.places['0/a.mp4'])).toBe('1 h 20 min left');
    expect(continuing(lib, [item('0/a.mp4'), item('0/b.mp4'), item('0/c.mp4')]).map((i) => i.key)).toEqual(['0/b.mp4', '0/a.mp4']);
    lib = leftAt(lib, '0/a.mp4', 5390, 5400, new Date('2026-12-03T10:00:00Z'));
    expect(lib.places['0/a.mp4']).toMatchObject({ at: 0, done: true });
    expect(startAt(lib, '0/a.mp4')).toBe(0);
    expect(timeWords(3723)).toBe('1:02:03');
    expect(timeWords(65)).toBe('1:05');
  });

  it('reads a podcast feed', () => {
    const xml = `<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>
      <title><![CDATA[Slow & Steady]]></title><itunes:author>Ann</itunes:author><itunes:image href="https://x/art.jpg"/>
      <item><title>Older</title><guid>g1</guid><pubDate>Mon, 01 Jan 2024 08:00:00 GMT</pubDate><enclosure url="https://cdn.x/older.mp3?x=1" type="audio/mpeg" length="1"/><itunes:duration>1:02:03</itunes:duration></item>
      <item><title>Newer &amp; better</title><pubDate>Tue, 02 Jan 2024 08:00:00 GMT</pubDate><enclosure type="audio/x-m4a" url='https://cdn.x/play?id=2'/><description>&lt;p&gt;Hello &lt;b&gt;there&lt;/b&gt;&lt;/p&gt;</description><itunes:duration>125</itunes:duration></item>
      <item><title>No audio</title></item>
    </channel></rss>`;
    const show = parseFeed(xml, 'https://x/feed') as Podcast;
    expect(show.title).toBe('Slow & Steady');
    expect(show.author).toBe('Ann');
    expect(show.image).toBe('https://x/art.jpg');
    expect(show.episodes.map((e) => [e.title, e.id, e.duration])).toEqual([['Newer & better', 'https://cdn.x/play?id=2', 125], ['Older', 'g1', 3723]]);
    expect(show.episodes[0]!.about).toBe('Hello there');
    expect(episodeFile(show.episodes[0]!)).toBe('2024-01-02 Newer & better.m4a');
    expect(episodeFile(show.episodes[1]!)).toBe('2024-01-01 Older.mp3');
    expect(parseFeed('<html></html>', 'x')).toEqual({ problem: 'That address is not a podcast feed.' });
    expect(durationOf('62:03')).toBe(3723);
    const kept = refreshed({ ...show, episodes: [{ ...show.episodes[1]!, file: 'p/S/old.mp3' }, { id: 'gone', title: 'Gone', url: 'https://x/g.mp3', file: 'p/S/g.mp3' }] }, show, new Date('2026-01-01T00:00:00Z'));
    expect(kept.episodes.map((e) => [e.id, e.file])).toEqual([['https://cdn.x/play?id=2', undefined], ['g1', 'p/S/old.mp3'], ['gone', 'p/S/g.mp3']]);
  });

  it('turns SubRip into WebVTT and makes playlists', () => {
    expect(srtToVtt('﻿1\r\n00:00:01,500 --> 00:00:02,000\r\nHi\r\n')).toBe('WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nHi\n');
    let lib = parseLibrary('{}');
    lib = addToPlaylist(lib, 'Run', ['a', 'b', 'a']);
    lib = addToPlaylist(lib, 'Run', ['b', 'c']);
    expect(lib.playlists).toEqual([{ name: 'Run', items: ['a', 'b', 'c'] }]);
  });
});

describe('chapters and sleep', () => {
  const ch = [{ start: 0, title: 'One' }, { start: 100, title: 'Two' }, { start: 250, title: 'Three' }];
  it('knows which chapter it is in and where Previous and Next go', () => {
    expect(chapterAt(ch, 0)).toBe(0);
    expect(chapterAt(ch, 99.9)).toBe(1);
    expect(chapterAt(ch, 300)).toBe(2);
    expect(chapterAt([{ start: 5, title: 'x' }], 1)).toBe(-1);
    expect(nextChapterStart(ch, 50)).toBe(100);
    expect(nextChapterStart(ch, 260)).toBeNull();
    expect(previousChapterStart(ch, 150)).toBe(100);
    expect(previousChapterStart(ch, 101)).toBe(0);
    expect(previousChapterStart(ch, 1)).toBeNull();
  });
  it('says how long is left and fades the last ten seconds', () => {
    expect(sleepWords(null, 0)).toBe('Sleep');
    expect(sleepWords({ until: 15 * 60_000 }, 30_000)).toBe('15 min');
    expect(sleepWords({ until: 40_000 }, 0)).toBe('40 s');
    expect(sleepWords({ end: 'chapter', chapter: 2 }, 0)).toBe('End of chapter');
    expect(sleepVolume({ until: 60_000 }, 0)).toBe(1);
    expect(sleepVolume({ until: 60_000 }, 55_000)).toBe(0.5);
    expect(sleepVolume({ until: 60_000 }, 61_000)).toBe(0);
    expect(sleepVolume({ end: 'item', key: 'x' }, 0)).toBe(1);
  });
});
