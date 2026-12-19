import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';

let fixture: Fixture;
let mobius: Launched | undefined;
let feeds: http.Server | undefined;
let userData: string;
let shelf: string;

/** An MP3 that is only its ID3 tags: enough for Media to read what it is. */
function tagged(frames: Record<string, string>): Buffer {
  const body = Buffer.concat(Object.entries(frames).map(([id, text]) => {
    const data = Buffer.concat([Buffer.from([0]), Buffer.from(text, 'latin1')]);
    const head = Buffer.alloc(10);
    head.write(id, 0, 'latin1');
    head.writeUInt32BE(data.length, 4);
    return Buffer.concat([head, data]);
  }));
  const size = body.length;
  const header = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
  return Buffer.concat([header, body, Buffer.alloc(64)]);
}

/** A frame's head (ID3 v2.3: id, size, two flag bytes) then its body. */
function frame(id: string, body: Buffer): Buffer {
  const head = Buffer.alloc(10);
  head.write(id, 0, 'latin1');
  head.writeUInt32BE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** A three-minute MP3 that really plays (silent MPEG frames: 128 kb/s mono at 44.1 kHz) with ID3 chapters in it,
 * as podcasts and some audiobooks carry them. */
function chaptered(title: string, chapters: [number, string][]): Buffer {
  const text = (t: string) => frame('TIT2', Buffer.concat([Buffer.from([3]), Buffer.from(t, 'utf8')]));
  const chaps = chapters.map(([ms, name], i) => {
    const times = Buffer.alloc(16, 0xff);
    times.writeUInt32BE(ms, 0);
    times.writeUInt32BE(chapters[i + 1]?.[0] ?? 180_000, 4);
    return frame('CHAP', Buffer.concat([Buffer.from(`ch${i}\0`, 'latin1'), times, text(name)]));
  });
  const body = Buffer.concat([text(title), frame('TPE1', Buffer.from('\0A. Reader', 'latin1')), frame('TALB', Buffer.from(`\0${title}`, 'latin1')), ...chaps]);
  const size = body.length;
  const header = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
  const silent = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0xc0]), Buffer.alloc(413)]);
  return Buffer.concat([header, body, ...Array.from({ length: Math.ceil((180 * 44_100) / 1152) }, () => silent)]);
}

const put = (rel: string, data: Buffer | string) => {
  const file = path.join(shelf, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
};

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-media-'));
  shelf = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-media-shelf-'));
  put('Films/Metropolis (1927).mp4', Buffer.alloc(16));
  put('Films/Metropolis (1927).srt', '1\n00:00:01,000 --> 00:00:03,000\nThe heart\n');
  put('Films/The.General.1926.1080p.BluRay.mkv', Buffer.alloc(16));
  put('TV/Bonanza/Season 1/Bonanza.S01E02.The.Henry.Comstock.Story.mp4', Buffer.alloc(16));
  put('TV/Bonanza/Season 1/Bonanza.S01E01.A.Rose.for.Lotta.mp4', Buffer.alloc(16));
  put('Music/Kind of Blue/01 So What.mp3', tagged({ TIT2: 'So What', TPE1: 'Miles Davis', TALB: 'Kind of Blue', TRCK: '1/5', TYER: '1959' }));
  put('Music/Kind of Blue/02 Freddie Freeloader.mp3', tagged({ TIT2: 'Freddie Freeloader', TPE1: 'Miles Davis', TALB: 'Kind of Blue', TRCK: '2/5', TYER: '1959' }));
  put('Audiobooks/Pride and Prejudice/01 Chapter One.mp3', tagged({ TIT2: 'Chapter One', TPE1: 'Jane Austen', TALB: 'Pride and Prejudice', TRCK: '1' }));
  put('notes.txt', 'not media');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await new Promise<void>((done) => { if (feeds) feeds.close(() => done()); else done(); });
  feeds = undefined;
  await fixture.close();
  removeTestData(userData);
  fs.rmSync(shelf, { recursive: true, force: true });
});

const shell = () => mobius!.shell;
const view = (): Locator => shell().getByRole('region', { name: 'Media', exact: true });
const shelfRow = (name: string): Locator => shell().getByRole('complementary', { name: 'Media' }).getByRole('button', { name: new RegExp(`^${name}( \\d+)?$`) });
const library = () => JSON.parse(fs.readFileSync(path.join(userData, 'workspace', 'media', 'library.json'), 'utf8')) as { podcasts: { title: string; episodes: { title: string; file?: string }[] }[]; playlists: { name: string; items: string[] }[] };
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(env: Record<string, string> = {}): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_TEST_MEDIA_FOLDER: shelf, ...env } });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Media');
  await shell().keyboard.press('Enter');
  await expect(view()).toBeVisible({ timeout: 15_000 });
}

test('a folder is added and its films, shows, music and books land on their shelves', async () => {
  await start();
  await expect(view().getByRole('region', { name: 'No media yet' })).toBeVisible();
  await shot('01-empty.png');
  await view().getByRole('button', { name: 'Add a folder' }).click();

  // Continue: nothing started yet; what came in last is there.
  await expect(view().getByRole('list', { name: 'Recently added' }).getByRole('listitem')).toHaveCount(7);
  await shelfRow('Films').click();
  const films = view().getByRole('list', { name: 'Films' });
  await expect(films.locator('.media-tile-title')).toHaveText(['Metropolis', 'The General']);
  await expect(films.locator('.media-tile-sub')).toHaveText(['1927', '1926']);
  await shot('02-films.png');

  await shelfRow('Shows').click();
  await view().getByRole('button', { name: /^Bonanza/ }).click();
  await expect(view().getByRole('heading', { name: 'Bonanza' })).toBeVisible();
  await expect(view().locator('.media-track-title')).toHaveText(['A Rose for Lotta', 'The Henry Comstock Story']);

  await shelfRow('Music').click();
  await view().getByRole('button', { name: /^Kind of Blue, Miles Davis/ }).click();
  await expect(view().getByRole('heading', { name: 'Kind of Blue' })).toBeVisible();
  await expect(view().locator('.media-track-title')).toHaveText(['So What', 'Freddie Freeloader']);
  await shot('03-album.png');

  // A song goes to a new playlist from its right-click menu.
  await view().getByRole('button', { name: /Freddie Freeloader/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Add to a new playlist…' }).click();
  await shell().getByRole('textbox', { name: 'Name' }).fill('Late night');
  await shell().getByRole('button', { name: 'Make playlist' }).click();
  await expect.poll(() => library().playlists).toEqual([{ name: 'Late night', items: ['0/Music/Kind of Blue/02 Freddie Freeloader.mp3'] }]);

  await shelfRow('Audiobooks').click();
  await expect(view().getByRole('list', { name: 'Audiobooks' }).getByRole('button', { name: 'Pride and Prejudice, Jane Austen' })).toBeVisible();

  // Playing a song shows the player along the bottom.
  await shelfRow('Late night').click();
  await view().getByRole('button', { name: 'Play', exact: true }).click();
  const player = view().getByRole('region', { name: 'Player' });
  await expect(player).toContainText('Freddie Freeloader');
  await expect(player).toContainText('Miles Davis');
  await shot('04-playlist-playing.png');
  await player.getByRole('button', { name: 'Stop' }).click();
  await expect(player).toBeHidden();
});

test('a film this window has no decoder for is offered to the computer’s own player', async () => {
  const opened = path.join(userData, 'opened.txt');
  await start({ MOBIUS_TEST_OPENED: opened });
  // As Chromium without the codec build answers: no H.264, no AAC.
  await shell().evaluate(() => {
    const own = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (type: string) { return /avc1|mp4a/.test(type) ? '' : own.call(this, type); };
  });
  await view().getByRole('button', { name: 'Add a folder' }).click();
  await shelfRow('Films').click();
  await view().getByRole('list', { name: 'Films' }).getByRole('button', { name: /^Metropolis/ }).click();
  await view().getByRole('button', { name: /^Play/ }).first().click();
  const note = shell().getByRole('status').filter({ hasText: 'can’t play this kind of film' });
  await expect(note).toBeVisible();
  await shot('05-film-elsewhere.png');
  await note.getByRole('button', { name: 'Open in your player' }).click();
  await expect.poll(() => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8') : '')).toContain('Metropolis (1927).mp4');
  // Handed over, so Media stops rather than holding a black screen.
  await expect(note).toBeHidden();
});

test('a podcast is followed by its feed and an episode downloaded into the library', async () => {
  feeds = http.createServer((req, res) => {
    const origin = `http://127.0.0.1:${(feeds!.address() as { port: number }).port}`;
    if (req.url === '/feed.xml') {
      res.writeHead(200, { 'content-type': 'application/rss+xml' });
      res.end(`<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>Small Things</title><itunes:author>Ann Reed</itunes:author>
        <item><title>Moss</title><guid>moss</guid><pubDate>Tue, 02 Dec 2025 08:00:00 GMT</pubDate><enclosure url="${origin}/moss.mp3" type="audio/mpeg"/><itunes:duration>12:30</itunes:duration><description>Why moss grows on the north side.</description></item>
        <item><title>Lichen</title><guid>lichen</guid><pubDate>Mon, 01 Dec 2025 08:00:00 GMT</pubDate><enclosure url="${origin}/lichen.mp3" type="audio/mpeg"/></item>
      </channel></rss>`);
      return;
    }
    if (req.url === '/moss.mp3') {
      res.writeHead(200, { 'content-type': 'audio/mpeg' });
      res.end(tagged({ TIT2: 'Moss' }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((done) => feeds!.listen(0, '127.0.0.1', done));
  const port = (feeds.address() as { port: number }).port;
  await start();
  await shell().getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Podcast' }).click();
  await shell().getByRole('textbox', { name: 'Feed address' }).fill(`http://127.0.0.1:${port}/feed.xml`);
  await shell().getByRole('button', { name: 'Follow', exact: true }).click();
  await view().getByRole('button', { name: /^Small Things/ }).click();
  await expect(view().locator('.media-track-title')).toHaveText(['Moss', 'Lichen']);
  await expect(view().locator('.media-track').first()).toContainText('12:30');
  await shot('05-podcast.png');

  // Playing an episode downloads it first, into Media's Podcasts folder.
  await view().getByRole('button', { name: /^Moss/ }).click();
  await expect.poll(() => library().podcasts[0]!.episodes[0]!.file).toBe('p/Small Things/2025-12-02 Moss.mp3');
  expect(fs.existsSync(path.join(userData, 'workspace', 'media', 'Podcasts', 'Small Things', '2025-12-02 Moss.mp3'))).toBe(true);
  await expect(view().getByRole('region', { name: 'Player' })).toContainText('Moss');
  await shot('06-episode-playing.png');
});

test('an audiobook with chapters inside its file: chapter list, chapter-wise Next and a sleep timer', async () => {
  put('Audiobooks/The Long Road/The Long Road.mp3', chaptered('The Long Road', [[0, 'Setting Out'], [60_000, 'The River'], [120_000, 'Home Again']]));
  await start();
  await view().getByRole('button', { name: 'Add a folder' }).click();
  await shelfRow('Audiobooks').click();
  await view().getByRole('list', { name: 'Audiobooks' }).getByRole('button', { name: /^The Long Road/ }).click();
  // A book that is one file lists the chapters inside it, each with its length.
  const chapterList = view().getByRole('list', { name: 'Chapters' });
  await expect(chapterList.locator('.media-track-title')).toHaveText(['Setting Out', 'The River', 'Home Again']);
  await expect(chapterList.locator('.media-track-len').first()).toHaveText('1:00');
  await view().getByRole('button', { name: 'Play', exact: true }).click();

  const player = view().getByRole('region', { name: 'Player' });
  await expect(player.locator('.media-player-sub')).toHaveText('Setting Out · chapter 1 of 3', { timeout: 15_000 });
  // Spoken audio gets the 15 and 30 second skips.
  await expect(player.getByRole('button', { name: 'Back 15 seconds' })).toBeVisible();

  // The chapter list: the one playing is marked; picking another goes there.
  await player.getByRole('button', { name: 'Chapters' }).click();
  await expect(shell().getByRole('menuitemcheckbox', { name: /Setting Out/ })).toHaveAttribute('aria-checked', 'true');
  await shot('05-chapters.png');
  await shell().getByRole('menuitemcheckbox', { name: /The River/ }).click();
  await expect(player.locator('.media-player-sub')).toHaveText('The River · chapter 2 of 3');

  // Next moves a chapter on inside the file; Previous, just after a chapter starts, goes back one.
  await player.getByRole('button', { name: 'Next chapter' }).click();
  await expect(player.locator('.media-player-sub')).toHaveText('Home Again · chapter 3 of 3');
  await player.getByRole('button', { name: 'Previous chapter' }).click();
  await expect(player.locator('.media-player-sub')).toHaveText('The River · chapter 2 of 3');

  // The sleep timer.
  await player.getByRole('button', { name: 'Sleep', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'In 15 minutes' }).click();
  await expect(player.getByRole('button', { name: /^Sleep: 1[45] min$/ })).toBeVisible();
  await player.getByRole('button', { name: /^Sleep: / }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'At the end of this chapter' }).click();
  await expect(player.getByRole('button', { name: 'Sleep: End of chapter' })).toBeVisible();
  await shot('06-sleep.png');
  // (Stopping at the chapter's end needs the sound to really play, which the local test shell cannot do.)
  await player.getByRole('button', { name: 'Sleep: End of chapter' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Off' }).click();
  await expect(player.getByRole('button', { name: 'Sleep', exact: true })).toBeVisible();
});
