import { expect, test, type Locator } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { barTools, deskFrom, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

const SONG = { version: 1, tempo: 112, key: 'A minor', bars: 4, tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, notes: [{ pitch: 57, start: 0, length: 4, velocity: 0.7 }, { pitch: 60, start: 0, length: 4, velocity: 0.7 }] }] };
const BASS = { id: 't2', name: 'Bass', instrument: 'bass', volume: 0.8, notes: [0, 4, 8, 12].map((start) => ({ pitch: 45, start, length: 1.5, velocity: 0.9 })) };

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
/** More for the app's environment on the next start(), as a test needs (a stand-in sound server). */
let moreEnv: Record<string, string> = {};
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-studio-'));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(SONG));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
  moreEnv = {};
});

const shell = () => mobius!.shell;
function file() { return path.join(userData, 'workspace', 'studio', 'Songs', 'Night Drive.json'); }
type Note = { pitch: number; start: number; length: number; velocity: number };
type SavedClip = { id: string; start: number; length: number; name?: string; muted?: boolean; notes: Note[] };
/** The saved song, with each track's notes also read out of its clips into song time, as the notes editor shows them. */
const saved = () => {
  const song = JSON.parse(fs.readFileSync(file(), 'utf8')) as { version: number; tracks: { clips?: SavedClip[]; notes: Note[] }[] };
  // A file the app has not saved since it was written (by a test or by Mobius) may still be version 1, notes and all.
  for (const t of song.tracks) if (t.clips) t.notes = t.clips.flatMap((c) => c.notes.map((n) => ({ ...n, start: c.start + n.start }))).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return song as unknown as typeof SONG & { version: number; tracks: (typeof SONG.tracks[number] & { clips: SavedClip[]; auto?: Record<string, { beat: number; value: number }[]> })[] };
};
const tracks = (): Locator => shell().getByRole('list', { name: 'Tracks' });

/**
 * Most of these run with the Desk on, as Mobius opens; MUSIC_DESK=off runs them all as Music is without it. On the Desk they
 * start with the full set of tools in the bar and the library kept open at the side, which is where these tests look for them;
 * how it opens by itself is in music-desk.spec.ts.
 */
const DESK = process.env.MUSIC_DESK !== 'off';

/**
 * Brings the songs list to the front: with a song open it is the Browser's Songs place; with none open it is the only
 * panel on the left.
 */
async function showSongs(): Promise<void> {
  if (DESK) {
    if ((await shell().getByRole('complementary', { name: 'Songs' }).count()) === 0) { await shell().getByRole('button', { name: /^File: / }).click(); await shell().getByRole('menuitem', { name: 'All songs…' }).click(); }
    await expect(shell().getByRole('complementary', { name: 'Songs' })).toBeVisible();
    return;
  }
  const place = shell().getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'Songs', exact: true });
  await expect(place.or(shell().getByRole('complementary', { name: 'Songs' })).first()).toBeVisible();
  if ((await place.count()) > 0 && (await place.getAttribute('aria-current')) !== 'true') await place.click();
}
/**
 * Opens a song from the songs list. Music reopens the last song a moment after it starts, which turns the songs list
 * into a tab behind the Library: a click aimed while that happens waits on a hidden row, so the list is brought to the
 * front again and the click tried again until it lands.
 */
async function openSong(name: string): Promise<void> {
  if (DESK) {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
    await shell().getByRole('option', { name: new RegExp(`^${name}`) }).first().click();
    await expect(shell().getByRole('button', { name: `File: ${name}` })).toBeVisible();
    return;
  }
  await expect(async () => {
    await showSongs();
    await shell().getByRole('button', { name, exact: true }).click({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}
/** Adds a track from Sounds in the songs list. */
async function addTrack(name: string): Promise<void> {
  if (DESK) { await barTools(shell()).getByRole('button', { name: 'Add', exact: true }).click(); await shell().getByRole('menuitem', { name, exact: true }).click(); return; }
  await showSongs();
  await shell().getByRole('complementary', { name: 'Songs' }).getByRole('region', { name: 'Sounds' }).getByRole('button', { name, exact: true }).click();
}
/** Opens the notes editor on a track, with a double-click on its first clip. */
async function openNotes(name: string): Promise<void> {
  await tracks().getByRole('listitem', { name }).getByRole('button', { name: new RegExp(`^${name}, bars? 1`) }).dblclick();
  await expect(shell().getByRole('grid', { name: `Notes of ${name}` })).toBeVisible();
}

/** Opens a track's devices in the bottom area, with a double-click on its header. */
async function openDevice(name: string): Promise<Locator> {
  await tracks().getByRole('listitem', { name }).locator('.studio-track-no').dblclick();
  const device = shell().getByRole('region', { name: 'Sound', exact: true });
  await expect(device).toBeVisible();
  await openCards(device);
  return device;
}

/** Adds an effect after the others, and shows all it has. */
async function addEffect(device: Locator, name: string | RegExp): Promise<void> {
  await device.getByRole('button', { name: 'Add effect' }).click();
  const item = shell().getByRole('menuitem', { name, exact: true });
  await item.click();
  await expect(item).toHaveCount(0);
  await openCards(device);
}

/** Shows everything each card has: its arrow opens what lies under its big controls. */
async function openCards(device: Locator): Promise<void> {
  const more = device.getByRole('button', { name: /^More of / });
  for (let left = await more.count(); left > 0; left -= 1) await more.first().click();
}

/** Goes to one of the song's two views. On the Desk that is one button, Play it live, pressed while clips are played. */
async function goTo(view: 'Session' | 'Arrange'): Promise<void> {
  if (!DESK) { await shell().getByRole('radio', { name: view, exact: true }).click(); return; }
  const live = barTools(shell()).getByRole('button', { name: 'Play it live', exact: true });
  if ((await live.getAttribute('aria-pressed') === 'true') !== (view === 'Session')) await live.click();
}
/** Where Play, Record and Capture are: the bar, or the Desk's capsule, which floats over the foot in a narrow window. */
const transport = () => (DESK ? shell().getByRole('group', { name: 'Playing' }) : barTools(shell()));
/** Stops the song; stopped already, back to its start. On the Desk Play is the button for both, with To the start beside it. */
async function stopIt(): Promise<void> {
  if (!DESK) { await shell().getByRole('button', { name: 'Stop', exact: true }).click(); return; }
  const playing = shell().getByRole('group', { name: 'Playing' });
  await playing.getByRole('button', { name: /^(Pause|To the start)$/ }).last().click();
}
/** Shows (or puts away) the tempo, the meter and the key: on the Desk they are behind the capsule's own words for them. */
async function speed(show = true): Promise<void> {
  if (!DESK) return;
  const open = shell().getByRole('dialog', { name: 'Speed and key' });
  if ((await open.count() > 0) === show) return;
  if (show) await shell().getByRole('button', { name: / bpm, / }).click(); else await shell().keyboard.press('Escape');
  await expect(open).toHaveCount(show ? 1 : 0);
}

/** Goes into one of the library's places. On the Desk it is one column: out of the place it is in first, and every kind of effect is in Effects. */
async function inPlace(name: string): Promise<void> {
  const lib = shell().getByRole('region', { name: 'Library' });
  if (DESK && (await lib.getByRole('button', { name: /^Back to all places/ }).count()) > 0) await lib.getByRole('button', { name: /^Back to all places/ }).click();
  await lib.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: DESK && / Effects$/.test(name) ? 'Effects' : name, exact: true }).click();
}

/** The full set of tools in the bar, and the library kept open at the side. */
async function laidOut(): Promise<void> {
  const all = barTools(shell()).getByRole('button', { name: 'All tools', exact: true });
  if ((await all.getAttribute('aria-pressed')) !== 'true') await all.click();
  if ((await shell().getByRole('region', { name: 'Library' }).count()) > 0) return;
  await shell().keyboard.press('Control+Alt+b');
  await shell().getByRole('button', { name: /^Keep .*open/ }).first().click();
  await expect(shell().getByRole('region', { name: 'Library' })).toBeVisible();
}

/** Starts Mobius on Music's Night Drive, with the notes of `track` open. */
async function start(replies: ModelReply[] = [], track = 'Keys'): Promise<void> {
  model = await startModel(replies);
  if (DESK) deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...moreEnv } });
  // Started again with a song open, Mobius waits behind its button.
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).or(shell().getByRole('button', { name: 'Ask Mobius', exact: true })).first()).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Music');
  await shell().keyboard.press('Enter');
  await openSong('Night Drive');
  await expect(tracks().getByRole('listitem', { name: track })).toBeVisible();
  if (DESK) await laidOut();
  await openNotes(track);
}

test('a song is tracks of notes: added by clicking, with tracks to add, mute and play', async () => {
  await start();
  const roll = shell().getByRole('grid', { name: 'Notes of Keys' });
  await roll.getByRole('gridcell', { name: 'E4 row' }).click({ position: { x: 4 * 40 + 5, y: 6 } });
  await expect.poll(() => saved().tracks[0]!.notes.find((n) => n.pitch === 64)).toEqual({ pitch: 64, start: 4, length: 1, velocity: 0.8 });
  // Saved as version 2: Arrange's notes are kept in clips, each note timed from its clip's start.
  expect(saved().version).toBe(2);
  expect(saved().tracks[0]!.clips.find((c) => c.start === 4)?.notes).toEqual([{ pitch: 64, start: 0, length: 1, velocity: 0.8 }]);
  // A click picks a note; a double-click takes it out.
  await roll.getByLabel('E4 at beat 5, 1 beats').dblclick();
  await expect.poll(() => saved().tracks[0]!.notes.some((n) => n.pitch === 64)).toBe(false);

  await addTrack('Drums');
  await expect.poll(() => saved().tracks.map((t) => t.instrument)).toEqual(['piano', 'drums']);
  await expect(shell().getByRole('grid', { name: 'Notes of Drums' }).getByRole('rowheader')).toHaveText(['Open hat', 'Tom', 'Closed hat', 'Clap', 'Snare', 'Kick']);
  await tracks().getByRole('button', { name: 'Mute Keys' }).click();
  await expect.poll(() => (saved().tracks[0] as { muted?: boolean }).muted).toBe(true);
  await speed();
  await shell().getByRole('spinbutton', { name: 'Tempo' }).fill('96');
  await shell().keyboard.press('Enter');
  await speed(false);
  await expect.poll(() => saved().tempo).toBe(96);

  // The chosen track's devices set how it sounds, kept in the song. Shift+Tab switches the bottom area to them.
  await tracks().getByRole('listitem', { name: 'Keys' }).click({ position: { x: 6, y: 6 } });
  await shell().keyboard.press('Shift+Tab');
  const cutoff = shell().getByRole('region', { name: 'Sound', exact: true }).getByRole('slider', { name: 'Cutoff and resonance' });
  await cutoff.focus();
  await shell().keyboard.press('ArrowLeft');
  await expect.poll(() => (saved().tracks[0] as { sound?: { cutoff: number } }).sound?.cutoff).toBeLessThan(5000);

  await shell().getByRole('button', { name: 'Play', exact: true }).click();
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(shell().getByLabel('Position')).not.toHaveText(DESK ? '1.1' : '1 . 1 . 1', { timeout: 5000 });
  await stopIt();
  await expect(shell().getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});

test('notes are moved, stretched, picked with a box and deleted, and Undo takes each step back', async () => {
  await start();
  // Raw drags press where things are drawn, so the window is big enough for the roll, and each target is scrolled in.
  await resizeWindow(mobius!.app, 1440, 900);
  const roll = shell().getByRole('grid', { name: 'Notes of Keys' });
  await roll.getByRole('gridcell', { name: 'E4 row' }).click({ position: { x: 4 * 40 + 5, y: 6 } });
  await expect.poll(() => saved().tracks[0]!.notes.length).toBe(3);
  // Dragged one beat later and two semitones up.
  const note = roll.getByLabel('E4 at beat 5, 1 beats');
  await note.scrollIntoViewIfNeeded();
  let box = (await note.boundingBox())!;
  await shell().mouse.move(box.x + 10, box.y + 5);
  await shell().mouse.down();
  await shell().mouse.move(box.x + 30, box.y - 10, { steps: 4 });
  await shell().mouse.move(box.x + 50, box.y - 23, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(() => saved().tracks[0]!.notes.find((n) => n.start === 5)).toEqual({ pitch: 66, start: 5, length: 1, velocity: 0.8 });
  // Stretched by a beat from its end: the chord's top note, near the left, so the drag stays inside a narrow window.
  const end = roll.getByLabel('C4 at beat 1, 4 beats').locator('.studio-note-end');
  await end.scrollIntoViewIfNeeded();
  box = (await end.boundingBox())!;
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => saved().tracks[0]!.notes.find((n) => n.pitch === 60)?.length).toBe(5);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().tracks[0]!.notes.find((n) => n.pitch === 60)?.length).toBe(4);
  // A box drawn from the empty space after the opening chord back across it picks both notes; Delete takes them out.
  await roll.getByLabel('C4 at beat 1, 4 beats').scrollIntoViewIfNeeded();
  const top = (await roll.getByRole('gridcell', { name: 'C4 row' }).boundingBox())!;
  const bottom = (await roll.getByRole('gridcell', { name: 'A3 row' }).boundingBox())!;
  await shell().mouse.move(top.x + 4.5 * 40, top.y + 3);
  await shell().mouse.down();
  await shell().mouse.move(top.x + 20, bottom.y + 8, { steps: 6 });
  await shell().mouse.up();
  await expect(shell().getByRole('toolbar', { name: 'Notes' })).toContainText('2 notes');
  await roll.press('Delete');
  await expect.poll(() => saved().tracks[0]!.notes.map((n) => n.pitch)).toEqual([66]);
  // A track duplicated from its menu, then taken back.
  await tracks().getByRole('listitem', { name: 'Keys' }).getByRole('textbox', { name: 'Track name' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Keys' }).getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect.poll(() => saved().tracks.map((t) => t.name)).toEqual(['Keys', 'Keys copy']);
  await roll.press('Control+z');
  await expect.poll(() => saved().tracks.map((t) => t.name)).toEqual(['Keys']);
});

test('a part from Mobius is a new track of notes, dashed until kept or discarded', async () => {
  await start([
    callsTool('files-write', { path: 'studio/Songs/Night Drive.json', content: JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }) }),
    says(['Added a bass line on the roots, on 1 and the and of 3.']),
  ]);
  // The right panel is Mobius alone (devices are in the bottom area), made wide enough to sit beside the page rather than over it.
  await resizeWindow(mobius!.app, 1440, 900);
  await shell().getByRole('button', { name: 'Add a bass line' }).click();
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant')).toContainText('bass line');
  // What Mobius proposes is kept or discarded in the bar above the tracks.
  const change = shell().getByRole('group', { name: 'A change Mobius made' });
  await expect(change).toContainText('Added a bass line on the roots');
  await expect(change).toContainText('Mobius changed Bass');
  // In Arrange the new part is lit with a few words, and the song as it was can be heard at the same moment.
  await expect(tracks().getByRole('listitem', { name: 'Bass' })).toContainText('New part');
  await change.getByRole('radio', { name: 'Before' }).click();
  await expect(change.getByRole('radio', { name: 'Before' })).toBeChecked();
  await change.getByRole('button', { name: 'Listen to the change' }).click();
  await expect(change.getByRole('button', { name: 'Stop listening' })).toBeVisible();
  await change.getByRole('radio', { name: 'After' }).click();
  await expect(change.getByRole('button', { name: 'Stop listening' })).toBeVisible();
  expect(saved().tracks.map((t) => t.id)).toEqual(['t1', 't2']);
  await change.getByRole('button', { name: 'Stop listening' }).click();
  // The new part's clip is dashed; the Keys clip is not.
  await expect(tracks().getByRole('listitem', { name: 'Bass' }).getByRole('button', { name: 'Bass, bars 1 to 4, proposed by Mobius' })).toHaveAttribute('data-lit', 'true');
  await expect(tracks().getByRole('listitem', { name: 'Keys' }).getByRole('button', { name: 'Keys, bar 1' })).not.toHaveAttribute('data-lit', 'true');
  await change.getByRole('button', { name: 'Discard' }).click();
  await expect.poll(() => saved().tracks.map((t) => t.id)).toEqual(['t1']);
  await expect(tracks().getByRole('listitem', { name: 'Bass' })).toHaveCount(0);
});

test('a sound from Mobius opens the track’s devices and says what moved, kept or put back', async () => {
  const warmer = { ...SONG.tracks[0], sound: { shape: 0.2, detune: 0, sub: 0, drive: 0.15, cutoff: 1200, resonance: 0, envAmount: 0, attack: 0.005, decay: 0.8, sustain: 0.3, release: 0.3, vibrato: 0, rate: 5 } };
  await start([
    callsTool('files-write', { path: 'studio/Songs/Night Drive.json', content: JSON.stringify({ ...SONG, tracks: [warmer] }) }),
    says(['Made the keys warmer: the filter is down to 1.2 kHz with a little drive.']),
  ]);
  await resizeWindow(mobius!.app, 1440, 900);
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('make the keys warmer');
  await shell().keyboard.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  const change = shell().getByRole('group', { name: 'A change Mobius made' });
  await expect(change).toContainText('Mobius changed Keys: drive 0% → 15%, cutoff 5.0 kHz → 1.2 kHz');
  // The track's devices open, so the knobs Mobius moved are in view; its notes are not marked as changed.
  await expect(shell().getByRole('region', { name: 'Sound', exact: true })).toBeVisible();
  await expect(shell().getByRole('slider', { name: 'Cutoff and resonance' })).toHaveAttribute('aria-valuetext', /^1\.2 kHz/);
  // The moved knob is marked as Mobius's until it is kept or put back; one Mobius didn't touch is not.
  const devices = shell().getByRole('region', { name: 'Sound', exact: true });
  await expect(devices.locator('.ui-knob[data-proposed]').filter({ has: shell().getByRole('slider', { name: 'Warmth' }) })).toHaveCount(1);
  await expect(devices.locator('.ui-knob[data-proposed]').filter({ has: shell().getByRole('slider', { name: 'Shape' }) })).toHaveCount(0);
  await change.getByRole('button', { name: 'Discard' }).click();
  await expect(devices.locator('[data-proposed]')).toHaveCount(0);
  await expect.poll(() => (saved().tracks[0] as { sound?: unknown }).sound).toBeUndefined();
});

test('the demo ask: a bass line and a warmer pad come in while the song plays, as two edits, and Try another keeps it playing', async () => {
  // The demo song in small: keys and a bright pad, and no bass, written out as the seed is (a track to a line).
  const PAD_SOUND = '{"shape":1,"detune":14,"sub":0,"drive":0,"cutoff":4200,"resonance":0.2,"envAmount":0,"attack":0.25,"decay":0.3,"sustain":1,"release":0.5,"vibrato":0,"rate":5}';
  const WARM = PAD_SOUND.replace('"shape":1', '"shape":0.6').replace('"drive":0', '"drive":0.1').replace('"cutoff":4200', '"cutoff":1900').replace('"resonance":0.2', '"resonance":0.12');
  const last = '{"pitch":69,"start":0,"length":16,"velocity":0.6}\n    ]}\n  ]\n}\n';
  fs.writeFileSync(file(), `{\n  "version": 1, "tempo": 112, "key": "A minor", "bars": 4,\n  "tracks": [\n    {"id":"t1","name":"Keys","instrument":"piano","volume":0.8,"notes":[{"pitch":57,"start":0,"length":4,"velocity":0.7}]},\n    {"id":"t2","name":"Pad","instrument":"pad","volume":0.55,"sound":${PAD_SOUND},"notes":[\n      ${last}`);
  const bass = (pitch: number) => `,\n    ${JSON.stringify({ ...BASS, id: 't3', notes: BASS.notes.map((n) => ({ ...n, pitch })) })}`;
  // One answer: a line first, then both edits, so the turn ends as soon as they are made (the chip finishes on changes).
  const edits = (pitch: number, line: string): ModelReply => ({
    chunks: [
      { data: { choices: [{ index: 0, delta: { content: line } }] }, pauseMs: 0 },
      { data: { choices: [{ index: 0, delta: { tool_calls: [
        { index: 0, id: 'call_1', function: { name: 'files-edit', arguments: JSON.stringify({ path: 'studio/Songs/Night Drive.json', old: `"sound":${PAD_SOUND}`, new: `"sound":${WARM}` }) } },
        { index: 1, id: 'call_2', function: { name: 'files-edit', arguments: JSON.stringify({ path: 'studio/Songs/Night Drive.json', old: last, new: last.replace(/\]\}\n {2}\]/, `]}${bass(pitch)}\n  ]`) }) } },
      ] } }] }, pauseMs: 0 },
      { data: { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }, pauseMs: 0 },
    ],
  });
  // Try another is a plain message, not the chip, so its turn asks once more after the edits: that answer ends it.
  await start([edits(45, 'Adding a bass on the roots and warming the pad.'), edits(33, 'Another bass, an octave down.'), says(['An octave lower, on the roots.'])]);
  await resizeWindow(mobius!.app, 1600, 900);
  // The ask fits a song with a pad and no bass, so it leads Music's suggestions, and it is made while the song plays.
  // The four bars go round, as in the demo (without the loop they end after 8.6 s, mid-test). Space plays them even with
  // a clip focused, as anywhere else in Music.
  await shell().getByRole('button', { name: 'Loop', exact: true }).click();
  await expect(shell().getByRole('button', { name: 'Loop', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await tracks().getByRole('listitem', { name: 'Keys' }).getByRole('button', { name: 'Keys, bar 1' }).focus();
  await shell().keyboard.press('Space');
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible();
  await shell().getByRole('button', { name: 'Bass and a warmer pad' }).click();
  const log = shell().getByRole('log', { name: 'Conversation' });
  const allow = log.getByRole('group', { name: 'Approval needed: files.edit' }).getByRole('button', { name: 'Allow once' });
  const change = shell().getByRole('group', { name: 'A change Mobius made' });
  // Both edits are allowed (one at a time, as they come), then the bar says what each did. On the Windows runner the
  // turn alone takes 9 to 10 s (a checkpoint before it and after each edit, git steps of 0.3 to 1.6 s each), and the
  // review's reads take 2 to 3 s more behind them, so the bar can come in after 15 s (eight times by 2026-11-29). The
  // wait is 30 s; the test as a whole gets two of them.
  test.setTimeout(120_000);
  const allowBoth = (bass: RegExp) => expect(async () => {
    if (await allow.count()) await allow.first().click();
    await expect(change).toContainText(bass, { timeout: 500 });
    await expect(change).toContainText('Pad: shape 100% → 60%, drive 0% → 10%, cutoff 4.2 kHz → 1.9 kHz', { timeout: 500 });
  }).toPass({ timeout: 30_000 });
  await allowBoth(/Bass, bars 1 to 4/);
  await expect(tracks().getByRole('listitem', { name: 'Bass' }).getByRole('button', { name: 'Bass, bars 1 to 4, proposed by Mobius' })).toHaveAttribute('data-lit', 'true');
  // Only the pad's sound changed, so its clip is not dashed.
  await expect(tracks().getByRole('listitem', { name: 'Pad' }).getByRole('button', { name: 'Pad, bars 1 to 4' })).not.toHaveAttribute('data-lit', 'true');
  // Edit opens the pad's devices with the moved knobs marked, and the song never stopped.
  await change.getByRole('button', { name: 'Edit' }).click();
  const devices = shell().getByRole('region', { name: 'Sound', exact: true });
  await expect(devices.getByRole('slider', { name: 'Cutoff and resonance' })).toHaveAttribute('aria-valuetext', /^1\.9 kHz/);
  await expect(devices.locator('.ui-knob[data-proposed]').filter({ has: shell().getByRole('slider', { name: 'Warmth' }) })).toHaveCount(1);
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible();
  expect(saved().tracks.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
  // Try another puts it back and asks again; the new line comes in, still playing.
  await change.getByRole('button', { name: 'Try another' }).click();
  await expect(log.locator('.msg.assistant').last()).toContainText('Another bass');
  await allowBoth(/Bass, bars 1 to 4/);
  await expect.poll(() => saved().tracks[2]?.notes[0]?.pitch).toBe(33);
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible();
  await change.getByRole('button', { name: 'Keep' }).click();
  // Keep re-reads the turn's changes, which waits on the same checkpoints as the review bar above: 30 s, as for that bar.
  await expect(tracks().getByRole('listitem', { name: 'Bass' }).getByRole('button', { name: 'Bass, bars 1 to 4' })).not.toHaveAttribute('data-lit', 'true', { timeout: 30_000 });
});

test('a track is panned and a drum kit is tuned in its devices, kept in the song', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, { id: 't3', name: 'Drums', instrument: 'drums', volume: 0.8, notes: [] }] }));
  await start();
  const device = await openDevice('Keys');
  const pan = device.getByRole('slider', { name: 'Pan' });
  await pan.focus();
  await shell().keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => (saved().tracks[0] as { pan?: number }).pan).toBeLessThan(0);
  await expect(pan).toHaveAttribute('aria-valuetext', /^L \d+$/);
  // A drums track has a kit instead of an oscillator: tuning it moves every drum together.
  await tracks().getByRole('listitem', { name: 'Drums' }).click();
  await expect(device.getByRole('slider', { name: 'Cutoff and resonance' })).toHaveCount(0);
  const tune = device.getByRole('listitem', { name: 'Drums' }).or(device.locator('.studio-instrument')).getByRole('slider', { name: 'Pitch', exact: true }).first();
  await tune.focus();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => (saved().tracks[1] as { kit?: { tune: number } }).kit?.tune).toBe(1);
  await expect(tune).toHaveAttribute('aria-valuetext', '+1 st');
});

test('effects are added to a track, switched off and moved, kept in the song', async () => {
  fs.writeFileSync(file(), JSON.stringify(SONG));
  await start();
  const device = await openDevice('Keys');
  for (const name of ['Delay', 'EQ']) {
    await device.getByRole('button', { name: 'Add effect' }).click();
    await shell().getByRole('menuitem', { name, exact: true }).click();
  }
  await expect.poll(() => (saved().tracks[0] as { fx?: { kind: string }[] }).fx?.map((e) => e.kind)).toEqual(['delay', 'eq']);
  // Each effect is a device in the chain: its grip moves it with the arrow keys (or a drag).
  await device.getByRole('button', { name: 'Move EQ', exact: true }).focus();
  await shell().keyboard.press('ArrowUp');
  await device.getByRole('switch', { name: 'Delay on' }).click();
  await expect.poll(() => (saved().tracks[0] as { fx?: { kind: string; on: boolean }[] }).fx?.map((e) => `${e.kind} ${e.on}`)).toEqual(['eq true', 'delay false']);
  await device.getByRole('button', { name: 'Remove Delay' }).click();
  await expect.poll(() => (saved().tracks[0] as { fx?: { kind: string }[] }).fx?.map((e) => e.kind)).toEqual(['eq']);
  // The instrument has its own switch too: it bypasses the instrument alone, and leaves the track unmuted.
  const instrument = device.locator('.studio-instrument');
  await instrument.getByRole('switch').first().click();
  await expect.poll(() => (saved().tracks[0] as { instrumentOn?: boolean }).instrumentOn).toBe(false);
  expect((saved().tracks[0] as { muted?: boolean }).muted).toBeUndefined();
  // A device folds to its head, and opens again.
  await instrument.getByRole('button', { name: /^Fold / }).click();
  await expect(device.getByRole('region', { name: 'How each note swells' })).toHaveCount(0);
  await instrument.getByRole('button', { name: /^Show / }).click();
  await expect(device.getByRole('region', { name: 'How each note swells' })).toBeVisible();
});

test('MIDI effects go before the instrument: Chord and Scale added, set, dragged from the Browser and removed, kept in the song (Live 12, 30)', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start();
  const device = await openDevice('Keys');
  const midi = device.getByRole('region', { name: 'MIDI effects' });
  const fx = (n = 0) => (saved().tracks[n] as { midiFx?: { kind: string; shifts?: { shift: number }[]; base?: number; notes?: number[]; on?: boolean }[] }).midiFx;
  await midi.getByRole('button', { name: 'Add MIDI effect' }).click();
  await shell().getByRole('menuitem', { name: /^Chord/ }).click();
  // A new Chord plays a major triad: a third and a fifth over each note.
  await expect.poll(() => fx()?.[0]?.shifts).toEqual([{ shift: 4, velocity: 1 }, { shift: 7, velocity: 1 }]);
  await midi.getByRole('slider', { name: 'Shift 3' }).focus();
  for (let i = 0; i < 12; i++) await shell().keyboard.press('ArrowUp');
  await expect.poll(() => fx()?.[0]?.shifts?.map((x) => x.shift)).toEqual([4, 7, 12]);
  // A Scale from the Browser's MIDI Effects, dropped on the track, starts in the song's key (A minor).
  await inPlace('MIDI Effects');
  const data = await shell().evaluateHandle(() => new DataTransfer());
  await shell().getByRole('listbox', { name: 'Results' }).getByRole('option', { name: /^Scale/ }).dispatchEvent('dragstart', { dataTransfer: data });
  await tracks().getByRole('listitem', { name: 'Keys' }).locator('.studio-track-head').dispatchEvent('drop', { dataTransfer: data });
  await expect.poll(() => fx()?.map((e) => e.kind)).toEqual(['chord', 'scale']);
  expect(fx()?.[1]).toMatchObject({ base: 9, notes: [0, 2, 3, 5, 7, 8, 10] });
  await expect(midi.getByRole('combobox', { name: 'Base' })).toContainText('A');
  // Its switch passes the notes by; Remove takes the Chord away.
  await midi.getByRole('switch', { name: 'Chord on' }).click();
  await expect.poll(() => fx()?.[0]?.on).toBe(false);
  await midi.getByRole('button', { name: 'Remove Chord' }).click();
  await expect.poll(() => fx()?.map((e) => e.kind)).toEqual(['scale']);
  // Bass, the other track, has none of its own.
  expect(fx(1)).toBeUndefined();
});

test('Scale and Pitch follow the song key, and the notes editor folds to the notes or to the scale (scale awareness)', async () => {
  await start();
  const device = await openDevice('Keys');
  const midi = device.getByRole('region', { name: 'MIDI effects' });
  type Fx = { kind: string; base?: number; notes?: number[]; follow?: boolean; scale?: { base: number; notes: number[] } };
  const fx = () => (saved().tracks[0] as { midiFx?: Fx[] }).midiFx;
  for (const name of [/^Scale/, /^Pitch/]) {
    await midi.getByRole('button', { name: 'Add MIDI effect' }).click();
    await shell().getByRole('menuitem', { name }).click();
  }
  await expect.poll(() => fx()?.map((e) => e.kind)).toEqual(['scale', 'pitch']);
  // Following the key: Scale's own Base and Scale are the key's, and Pitch counts steps of the key's scale.
  for (const box of await midi.getByRole('switch', { name: 'Follow key' }).all()) await box.click();
  await expect.poll(() => fx()?.[1]?.scale).toEqual({ base: 9, notes: [0, 2, 3, 5, 7, 8, 10] });
  await expect(midi.getByRole('combobox', { name: 'Base' })).toBeDisabled();
  await expect(midi.getByRole('slider', { name: 'Pitch' })).toHaveAttribute('aria-valuetext', /step/);
  // The song moves to D major; both follow.
  await speed();
  await shell().getByRole('combobox', { name: 'Key' }).click();
  await shell().getByRole('option', { name: 'D major', exact: true }).click();
  await expect.poll(() => fx()?.[0]).toMatchObject({ base: 2, notes: [0, 2, 4, 5, 7, 9, 11], follow: true });
  await expect.poll(() => fx()?.[1]?.scale?.base).toBe(2);
  // Following no more, Pitch moves in semitones again.
  await midi.getByRole('switch', { name: 'Follow key' }).nth(1).click();
  await expect.poll(() => fx()?.[1]?.scale).toBeUndefined();

  // Fold: Keys has notes on A3 and C4. Folded to notes, those two rows; to the scale (D major), its notes in every octave.
  await shell().getByRole('radio', { name: 'Notes', exact: true }).click();
  const roll = shell().getByRole('grid', { name: 'Notes of Keys' });
  const rows = roll.getByRole('row');
  await expect(rows).toHaveCount(88);
  await shell().getByRole('button', { name: 'Fold', exact: true }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Fold to notes/ }).click();
  await expect(rows).toHaveCount(2);
  await shell().getByRole('button', { name: 'Folded to notes' }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Fold to scale/ }).click();
  // D major from A0 to C8: its notes in each octave, and C4, out of the key, stays.
  await expect(rows).toHaveCount(51 + 1);
});

test('an Arpeggiator plays the notes held in a pattern: style, rate, transpose and hold set, kept in the song (Live 12, 30.1)', async () => {
  await start();
  const device = await openDevice('Keys');
  const midi = device.getByRole('region', { name: 'MIDI effects' });
  const arp = () => (saved().tracks[0] as { midiFx?: Record<string, unknown>[] }).midiFx?.[0];
  await midi.getByRole('button', { name: 'Add MIDI effect' }).click();
  await shell().getByRole('menuitem', { name: /^Arpeggiator/ }).click();
  // A new one plays up the notes held in sixteenths.
  await expect.poll(arp).toMatchObject({ kind: 'arp', style: 'up', rate: 0.25, steps: 0, hold: false });
  await midi.getByRole('combobox', { name: 'Style' }).click();
  await shell().getByRole('option', { name: 'Pinky Up', exact: true }).click();
  await midi.getByRole('combobox', { name: 'Rate' }).click();
  await shell().getByRole('option', { name: '1/8', exact: true }).click();
  await midi.getByRole('slider', { name: 'Steps' }).focus();
  await shell().keyboard.press('ArrowUp');
  await midi.getByRole('switch', { name: 'Hold' }).click();
  await expect.poll(arp).toMatchObject({ style: 'pinkyUp', rate: 0.5, steps: 1, distance: 12, hold: true });
  // Velocity shows its Decay and Target once it is on.
  await expect(midi.getByRole('slider', { name: 'Target' })).toHaveCount(0);
  await midi.getByRole('switch', { name: 'Velocity', exact: true }).click();
  await expect(midi.getByRole('slider', { name: 'Target' })).toBeVisible();
  await expect.poll(arp).toMatchObject({ velocity: true, decay: 1000, target: 0 });
});

test('a Note Echo repeats each note: synced time, free milliseconds, input and pitch set, kept in the song (Live 12, 33.3.5)', async () => {
  await start();
  const device = await openDevice('Keys');
  const midi = device.getByRole('region', { name: 'MIDI effects' });
  const echo = () => (saved().tracks[0] as { midiFx?: Record<string, unknown>[] }).midiFx?.[0];
  await midi.getByRole('button', { name: 'Add MIDI effect' }).click();
  await shell().getByRole('menuitem', { name: /^Note Echo/ }).click();
  await expect.poll(echo).toMatchObject({ kind: 'noteEcho', sync: true, steps: 3, feedback: 0.5 });
  await expect(midi.getByRole('slider', { name: 'Time' })).toHaveAttribute('aria-valuetext', '3/16');
  // Off the beat grid, Time is in milliseconds.
  await midi.getByRole('switch', { name: 'Sync' }).click();
  await expect(midi.getByRole('slider', { name: 'Time' })).toHaveAttribute('aria-valuetext', '250 ms');
  await midi.getByRole('slider', { name: 'Pitch' }).focus();
  for (let i = 0; i < 7; i++) await shell().keyboard.press('ArrowUp');
  await midi.getByRole('combobox', { name: 'Input' }).click();
  await shell().getByRole('option', { name: 'Mute', exact: true }).click();
  await expect.poll(echo).toMatchObject({ sync: false, ms: 250, pitch: 7, mute: true });
});

test('rings show what moves a setting, and the info corner says what the setting under the pointer does (Live 12’s Info View and automation LEDs)', async () => {
  const reverb = { id: 'fx1-1', kind: 'reverb', on: true, size: 2, damp: 0.4, mix: 0.25 };
  const stackFx = { id: 'fx1', kind: 'stack', on: true, chains: [{ fx: [reverb] }], macros: [{ value: 0, maps: [{ target: 'fx:fx1-1:mix', min: 0, max: 1 }] }] };
  const delay = { id: 'fx2', kind: 'delay', on: true, time: 0.75, feedback: 0.3, mix: 0.3 };
  const keys = { ...SONG.tracks[0], fx: [stackFx, delay], auto: { volume: [{ beat: 0, value: 0.5 }, { beat: 8, value: 0.9 }], 'fx:fx2:mix': [{ beat: 0, value: 0.1 }, { beat: 8, value: 0.6 }] },
    mods: [{ kind: 'lfo', target: 'fx:fx2:feedback', amount: 0.2, sync: 4 }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [keys] }));
  await start();
  const device = await openDevice('Keys');
  const info = device.locator('.studio-dev-info');
  await shell().mouse.move(0, 0);
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(info).toContainText('Point at a setting');
  const echo = device.getByRole('listitem', { name: 'Delay' });
  const knob = (where: Locator, name: string) => where.locator('.ui-knob').filter({ has: where.page().getByRole('slider', { name, exact: true }) });
  // Automation, a modulator and a macro each ring the knob they move; the track's automated Volume gets a dot.
  await expect(knob(echo, 'Mix')).toHaveAttribute('data-moved', 'automation');
  await expect(knob(echo, 'Repeats')).toHaveAttribute('data-moved', 'modulator');
  await expect(knob(device.getByRole('region', { name: 'Track' }), 'Pan')).not.toHaveAttribute('data-moved');
  await expect(device.getByRole('region', { name: 'Track' }).locator('.ui-param[data-moved="automation"]')).toHaveCount(1);
  await expect(device.locator('.studio-stack-chain .ui-knob[data-moved="macro"]')).toHaveCount(1);
  await expect(echo.getByRole('slider', { name: 'Mix', exact: true })).toHaveAccessibleDescription(/Automated.*How loud the echoes are/);
  // Pointing at a knob names it, says what it does and what moves it; pointing at a title says what the device does.
  await echo.getByRole('slider', { name: 'Repeats', exact: true }).last().hover();
  await expect(info).toContainText('Repeats');
  await expect(info).toContainText('more repeats');
  await expect(info).toContainText('Modulated');
  await echo.locator('.ui-device-title').hover();
  await expect(info).toContainText('Echoes that fade, in time with the song');
  // Moving an automated knob by hand overrides its automation: the ring turns grey until it is re-enabled.
  await echo.getByRole('slider', { name: 'Mix', exact: true }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => (saved().tracks[0] as unknown as { autoOff?: string[] }).autoOff).toEqual(['fx:fx2:mix']);
  await expect(knob(echo, 'Mix')).toHaveAttribute('data-moved', 'overridden');
  await expect(info).toContainText('Automation overridden');
});

test('the Device View lists a track\'s devices to go to, folds them all, and a chosen title folds on a double-click and goes with Delete (Live 12, 23.1, 23.2, 25.3)', async () => {
  const keys = { ...SONG.tracks[0], instrument: 'lead', midiFx: [{ kind: 'chord', shifts: [{ shift: 7 }] }], fx: [{ id: 'fx1', kind: 'delay' }, { id: 'fx2', kind: 'reverb' }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [keys] }));
  await start();
  const device = await openDevice('Keys');
  const overview = device.getByRole('navigation', { name: 'Devices on this track' });
  // In the order the notes and sound go: the MIDI effect, the instrument, then the effects.
  await expect(overview.getByRole('listitem')).toHaveText(['Chord', 'Lead', 'Delay', 'Reverb']);
  await overview.getByRole('button', { name: /Reverb/ }).click();
  const reverb = device.getByRole('listitem', { name: 'Reverb' });
  await expect(reverb.locator('.ui-device-title')).toBeFocused();
  await expect(reverb).toBeInViewport();
  // A double-click on a title folds the device; Enter opens it again.
  await reverb.locator('.ui-device-title').dblclick();
  await expect(reverb).toHaveAttribute('data-collapsed', 'true');
  await reverb.locator('.ui-device-title').press('Enter');
  await expect(reverb).not.toHaveAttribute('data-collapsed');
  // Fold all, then Show all.
  await overview.getByRole('button', { name: 'Fold all' }).click();
  await expect(device.locator('.ui-device[data-collapsed]')).toHaveCount(4);
  await overview.getByRole('button', { name: 'Show all' }).click();
  await expect(device.locator('.ui-device[data-collapsed]')).toHaveCount(0);
  // Delete on a chosen title takes that device out.
  await overview.getByRole('button', { name: /Delay/ }).click();
  await shell().keyboard.press('Delete');
  await expect.poll(() => (saved().tracks[0] as { fx?: { kind: string }[] }).fx?.map((e) => e.kind)).toEqual(['reverb']);
  await expect(overview.getByRole('listitem')).toHaveText(['Chord', 'Lead', 'Reverb']);
  // The instrument swaps from beside its name (hot-swap, 23.2.4); an off device's chip says so.
  await device.getByRole('button', { name: 'Swap instrument' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Pad', exact: true }).click();
  await expect.poll(() => saved().tracks[0]!.instrument).toBe('pad');
  await device.getByRole('switch', { name: 'Reverb on' }).click();
  await expect(overview.getByRole('button', { name: /Reverb/ })).toHaveAttribute('data-off', 'true');
});

test('an LFO and an envelope follower move a track setting, by a share of its range, kept in the song', async () => {
  fs.writeFileSync(file(), JSON.stringify(SONG));
  await start();
  const device = await openDevice('Keys');
  const mods = device.getByRole('region', { name: 'Modulators' });
  await mods.getByRole('button', { name: 'Add modulator' }).click();
  await shell().getByRole('menuitem', { name: /^LFO/ }).click();
  const saved0 = () => (saved().tracks[0] as { mods?: { kind: string; target: string; amount: number; sync?: number }[] }).mods;
  await expect.poll(() => saved0()?.[0]).toMatchObject({ kind: 'lfo', target: 'volume', amount: 0.25, sync: 4 });
  // Pan runs -1 to 1, so the same share of its range is twice the amount in its own units.
  await mods.getByRole('combobox', { name: 'Moves' }).click();
  await shell().getByRole('option', { name: 'Pan', exact: true }).click();
  await expect.poll(() => saved0()?.[0]).toMatchObject({ target: 'pan', amount: 0.5 });
  await mods.getByRole('button', { name: 'Add modulator' }).click();
  await shell().getByRole('menuitem', { name: /^Envelope Follower/ }).click();
  await expect.poll(() => saved0()?.map((m) => m.kind)).toEqual(['lfo', 'follow']);
  await mods.getByRole('button', { name: 'Remove LFO' }).click();
  await expect.poll(() => saved0()?.map((m) => m.kind)).toEqual(['follow']);
});

test('a modulator reaches the instrument’s own filter, and its Filter shows what moves it (Live 12’s modulators reach instrument settings)', async () => {
  fs.writeFileSync(file(), JSON.stringify(SONG));
  await start();
  const device = await openDevice('Keys');
  const mods = device.getByRole('region', { name: 'Modulators' });
  await mods.getByRole('button', { name: 'Add modulator' }).click();
  await shell().getByRole('menuitem', { name: /^LFO/ }).click();
  const mod = () => (saved().tracks[0] as { mods?: { target: string; amount: number }[] }).mods?.[0];
  await mods.getByRole('combobox', { name: 'Moves' }).click();
  await shell().getByRole('option', { name: 'Filter cutoff', exact: true }).click();
  // The same share of the cutoff's range (80 Hz to 12 kHz) in hertz.
  await expect.poll(mod).toMatchObject({ target: 'synth:cutoff', amount: 2980 });
  await expect(device.locator('.studio-instrument .ui-knob[data-moved="modulator"]').filter({ has: shell().getByRole('slider', { name: 'Brightness' }) })).toHaveCount(1);
});

test('a Shaper draws its own line, and a Gate\'s sidechain EQ is kept in the song', async () => {
  await start();
  const device = await openDevice('Keys');
  const mods = device.getByRole('region', { name: 'Modulators' });
  await mods.getByRole('button', { name: 'Add modulator' }).click();
  await shell().getByRole('menuitem', { name: /^Shaper/ }).click();
  const shaper = () => (saved().tracks[0] as { mods?: { kind: string; points?: { beat: number; value: number }[] }[] }).mods?.[0];
  await expect.poll(shaper).toMatchObject({ kind: 'shaper', points: [{ beat: 0, value: 1 }, { beat: 0.5, value: -1 }] });
  const plot = mods.getByRole('group', { name: 'Shaper line automation' }).locator('.ui-lane-plot');
  const box = (await plot.boundingBox())!;
  await plot.click({ position: { x: box.width * 0.75, y: box.height * 0.5 } });
  await expect.poll(() => shaper()?.points?.length).toBe(3);
  await addEffect(device, 'Gate');
  const side = device.getByRole('region', { name: 'Gate sidechain' });
  await side.getByRole('switch', { name: 'Sidechain EQ' }).click();
  const gate = () => ((saved().tracks[0] as { fx?: { sidechain?: unknown }[] }).fx ?? [])[0]?.sidechain;
  await expect.poll(gate).toEqual({ eq: { type: 'highpass', freq: 100 } });
  await side.getByRole('switch', { name: 'Sidechain EQ' }).click();
  await expect.poll(gate).toEqual({ eq: { type: 'highpass', freq: 100, on: false } });
});

test('the newer effects: a Saturator\'s Drive and an Auto Filter\'s type, kept in the song', async () => {
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, 'Saturator');
  const fx = () => (saved().tracks[0] as { fx?: Record<string, unknown>[] }).fx ?? [];
  await expect.poll(() => fx()[0]).toMatchObject({ kind: 'saturator', drive: 6, mix: 1 });
  await device.getByRole('listitem', { name: 'Saturator' }).locator('.studio-card-rings').getByRole('slider', { name: 'Drive' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => fx()[0]?.drive as number).toBeGreaterThan(6);
  await addEffect(device, 'Auto Filter');
  await device.getByRole('combobox', { name: 'Filter' }).click();
  await shell().getByRole('option', { name: 'High-pass', exact: true }).click();
  await expect.poll(() => fx()[1]).toMatchObject({ kind: 'autofilter', filter: 'highpass', shape: 'sine' });
});

test('Beat Repeat: its Interval and Grid as note values, its mix mode and Chance, kept in the song', async () => {
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, 'Beat Repeat');
  const fx = () => ((saved().tracks[0] as { fx?: Record<string, unknown>[] }).fx ?? [])[0];
  await expect.poll(fx).toMatchObject({ kind: 'beatrepeat', interval: 16, grid: 2, gate: 8, chance: 1, mix: 'mix' });
  await device.getByRole('combobox', { name: 'Interval' }).click();
  await shell().getByRole('option', { name: '1/4', exact: true }).click();
  // A ring turns through the note values.
  await device.getByRole('slider', { name: 'Slice' }).focus();
  await shell().keyboard.press('Home');
  await expect.poll(() => fx()?.grid as number).toBeLessThan(1);
  while (fx()?.grid !== 1) { const was = fx()?.grid; await shell().keyboard.press('ArrowUp'); await expect.poll(() => fx()?.grid).not.toBe(was); }
  await expect(device.getByRole('slider', { name: 'Slice' })).toHaveAttribute('aria-valuetext', '1/16');
  await device.getByRole('radiogroup', { name: 'Mix mode' }).getByRole('radio', { name: 'Insert' }).click();
  await device.getByRole('listitem', { name: 'Beat Repeat' }).getByRole('slider', { name: 'Chance' }).focus();
  await shell().keyboard.press('ArrowDown');
  await expect.poll(() => fx()?.chance as number).toBeLessThan(1);
  expect(fx()).toMatchObject({ interval: 4, grid: 1, mix: 'insert' });
});

test('Drum Buss: its drive type, Comp and Force To Note, Boom and Transients, kept in the song (Live 12, 29.12)', async () => {
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, 'Drum Buss');
  const fx = () => ((saved().tracks[0] as { fx?: Record<string, unknown>[] }).fx ?? [])[0];
  await expect.poll(fx).toMatchObject({ kind: 'drumbuss', type: 'soft', comp: false, force: false, drive: 0.2, boom: 0, freq: 55, damp: 20000, mix: 1 });
  const knobs = device.getByRole('listitem', { name: 'Drum Buss' });
  await expect(knobs.getByRole('slider', { name: 'Damp' })).toHaveAttribute('aria-valuetext', 'Off');
  await device.getByRole('combobox', { name: 'Drive type' }).click();
  await shell().getByRole('option', { name: 'Hard', exact: true }).click();
  await device.getByRole('switch', { name: 'Comp' }).click();
  await device.getByRole('switch', { name: 'Force To Note' }).click();
  await knobs.getByRole('slider', { name: 'Boom' }).focus();
  await shell().keyboard.press('ArrowUp');
  await knobs.locator('.studio-card-rings').getByRole('slider', { name: 'Transients' }).focus();
  await shell().keyboard.press('ArrowDown');
  await expect(knobs.locator('.studio-card-rings').getByRole('slider', { name: 'Transients' })).toHaveAttribute('aria-valuetext', '−1%');
  await expect.poll(fx).toMatchObject({ type: 'hard', comp: true, force: true, boom: 0.01, transients: -0.01 });
});

test('Echo: Ping Pong, a dotted time, Sync and Link, the filter and Ducking, kept in the song (Live 12, 29.14)', async () => {
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, 'Echo');
  const fx = () => ((saved().tracks[0] as { fx?: Record<string, unknown>[] }).fx ?? [])[0];
  await expect.poll(fx).toMatchObject({ kind: 'echo', mode: 'stereo', sync: true, link: true, left: 4, feedback: 0.5, filter: true, duck: false, mix: 0.5 });
  const knobs = device.getByRole('listitem', { name: 'Echo' });
  // Synced and linked: the ms times and the right side's time are idle.
  await expect(knobs.getByRole('slider', { name: 'Left ms' })).toHaveAttribute('aria-disabled', 'true');
  await expect(device.getByRole('combobox', { name: 'Right' })).toBeDisabled();
  await device.getByRole('combobox', { name: 'Channels' }).click();
  await shell().getByRole('option', { name: 'Ping Pong', exact: true }).click();
  const time = knobs.getByRole('slider', { name: 'Time', exact: true });
  await time.focus();
  while ((await time.getAttribute('aria-valuetext')) !== '1/8 D') { const was = await time.getAttribute('aria-valuetext'); await shell().keyboard.press('ArrowDown'); await expect(time).not.toHaveAttribute('aria-valuetext', was!); }
  await device.getByRole('switch', { name: 'Ducking' }).click();
  await knobs.locator('.studio-card-rings').getByRole('slider', { name: 'Repeats' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(fx).toMatchObject({ mode: 'pingpong', left: 3, duck: true, feedback: 0.51 });
  // Sync off: the time is in milliseconds.
  await device.getByRole('switch', { name: 'Sync', exact: true }).click();
  await expect(knobs.getByRole('slider', { name: 'Left ms' })).not.toHaveAttribute('aria-disabled', 'true');
  await expect.poll(() => fx()?.sync).toBe(false);
});

test('Chorus-Ensemble: Vibrato mode, the high-pass and inverted feedback, kept in the song', async () => {
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, 'Chorus-Ensemble');
  const fx = () => ((saved().tracks[0] as { fx?: Record<string, unknown>[] }).fx ?? [])[0];
  await expect.poll(fx).toMatchObject({ kind: 'chorus', mode: 'chorus', feedback: 0, invert: false, highpass: 0 });
  const knobs = device.getByRole('listitem', { name: 'Chorus-Ensemble' });
  await knobs.getByRole('slider', { name: 'Feedback' }).focus();
  await shell().keyboard.press('ArrowUp');
  await device.getByRole('switch', { name: 'Invert feedback' }).click();
  await device.getByRole('switch', { name: 'High-pass filter' }).click();
  await expect.poll(fx).toMatchObject({ invert: true, highpass: 200 });
  expect(fx()?.feedback as number).toBeGreaterThan(0);
  // A fresh Chorus switched to Vibrato takes Vibrato's quicker wobble, and its Feedback and Dry/Wet rest.
  await device.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio', { name: 'Vibrato' }).click();
  await expect.poll(fx).toMatchObject({ mode: 'vibrato', delay: 0.005, rate: 5, depth: 0.002 });
  await expect(knobs.getByRole('slider', { name: 'Mix' })).toBeDisabled();
});

test('an instrument stack: chains with their own instruments and key zones, kept in the song', async () => {
  await start();
  const device = await openDevice('Keys');
  await device.getByRole('button', { name: 'Stack instruments' }).click();
  const stack = () => (saved().tracks[0] as { stack?: { chains: Record<string, unknown>[] } }).stack;
  await expect.poll(() => stack()?.chains).toEqual([{ instrument: 'piano' }]);
  const rack = device.getByRole('list', { name: 'Instrument chains' });
  await rack.getByRole('button', { name: 'Add chain' }).click();
  await rack.getByRole('combobox', { name: 'Chain 2 instrument' }).click();
  await shell().getByRole('option', { name: 'Bass', exact: true }).click();
  await rack.getByRole('listitem', { name: 'Chain 1' }).getByRole('slider', { name: 'Key high' }).focus();
  await shell().keyboard.press('ArrowDown');
  await expect.poll(() => stack()?.chains).toEqual([{ instrument: 'piano', keys: { low: 0, high: 126 } }, { instrument: 'bass' }]);
  await device.getByRole('button', { name: 'Remove Instrument Stack' }).click();
  await expect.poll(() => stack()).toBeUndefined();
});

test('a compressor keyed by another track: Audio from, Gain and Dry/Wet, kept in the song', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, 'Compressor');
  const side = device.getByRole('region', { name: 'Compressor sidechain' });
  await side.getByRole('combobox', { name: 'Audio from' }).click();
  await shell().getByRole('option', { name: 'Bass', exact: true }).click();
  const keyed = () => (saved().tracks[0] as { fx?: { sidechain?: { track: string; gain?: number; mix?: number } }[] }).fx?.[0]?.sidechain;
  await expect.poll(keyed).toEqual({ track: 't2' });
  await side.getByRole('slider', { name: 'Gain' }).focus();
  await shell().keyboard.press('ArrowUp');
  await side.getByRole('slider', { name: 'Mix' }).focus();
  await shell().keyboard.press('ArrowLeft');
  await expect.poll(() => keyed()?.gain).toBeGreaterThan(0);
  await expect.poll(() => keyed()?.mix).toBeLessThan(1);
  // None takes the sidechain off.
  await side.getByRole('combobox', { name: 'Audio from' }).click();
  await shell().getByRole('option', { name: 'None', exact: true }).click();
  await expect.poll(keyed).toBeUndefined();
});

test('a stack runs chains of effects side by side, with a macro mapped to a setting in one, kept in the song', async () => {
  fs.writeFileSync(file(), JSON.stringify(SONG));
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, /^Stack/);
  const fx = () => (saved().tracks[0] as { fx?: { kind: string; chains: { fx: { id: string; kind: string }[] }[]; macros: { value: number; maps: { target: string }[] }[] }[] }).fx?.[0];
  await expect.poll(() => fx()?.kind).toBe('stack');
  const chain = device.getByRole('listitem', { name: 'Chain 1' });
  await chain.getByRole('button', { name: 'Add effect' }).click();
  await shell().getByRole('menuitem', { name: /^Reverb/ }).click();
  await expect.poll(() => fx()?.chains[0]?.fx.map((e) => e.kind)).toEqual(['reverb']);
  const reverb = fx()!.chains[0]!.fx[0]!.id;
  // Macro 1 maps to the reverb's Mix, and turning it is kept.
  await device.getByRole('button', { name: 'Map' }).first().click();
  await shell().getByRole('menuitemcheckbox', { name: /Reverb Mix/ }).click();
  await expect.poll(() => fx()?.macros[0]?.maps.map((m) => m.target)).toEqual([`fx:${reverb}:mix`]);
  await device.getByRole('slider', { name: 'Macro 1' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => fx()?.macros[0]?.value ?? 0).toBeGreaterThan(0);
  await device.getByRole('button', { name: 'Add chain' }).click();
  await expect.poll(() => fx()?.chains.length).toBe(2);
});

test('a stack’s macros take Rand, variations and a count of 1 to 16, and Ctrl+G groups a device into a stack (Live 12, 25.2 and 25.7)', async () => {
  const reverb = { id: 'fx1-1', kind: 'reverb', on: true, size: 2, damp: 0.4, mix: 0.25 };
  const stackFx = { id: 'fx1', kind: 'stack', on: true, chains: [{ fx: [reverb] }], macros: [{ value: 0, maps: [{ target: 'fx:fx1-1:mix', min: 0, max: 1 }] }, ...Array.from({ length: 7 }, () => ({ value: 0, maps: [] }))] };
  const delay = { id: 'fx2', kind: 'delay', on: true, time: 0.75, feedback: 0.3, mix: 0.3 };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [{ ...SONG.tracks[0], fx: [stackFx, delay] }] }));
  await start();
  const device = await openDevice('Keys');
  type Saved = { kind: string; shown?: number; macros: { value: number }[]; variations?: { name: string; values: number[] }[]; chains: { fx: { id: string }[] }[] };
  const fx = () => (saved().tracks[0] as unknown as { fx?: Saved[] }).fx ?? [];
  const macro1 = () => fx()[0]?.macros[0]?.value ?? 0;
  // Rand moves the mapped macro.
  await device.getByRole('button', { name: 'Rand' }).click();
  await expect.poll(macro1).toBeGreaterThan(0);
  // A variation keeps the macros; launching it brings them back.
  await device.getByRole('button', { name: 'Macro variations' }).click();
  await device.getByRole('button', { name: 'New', exact: true }).click();
  await expect.poll(() => fx()[0]?.variations?.map((v) => v.name)).toEqual(['Variation 1']);
  const kept = macro1();
  await device.getByRole('slider', { name: 'Macro 1' }).focus();
  await shell().keyboard.press('Home');
  await expect.poll(macro1).toBe(0);
  await device.getByRole('button', { name: 'Variation 1', exact: true }).click();
  await expect.poll(macro1).toBe(kept);
  // One more macro shows.
  await device.getByRole('button', { name: 'Show more macros' }).click();
  await expect(device.getByRole('slider', { name: 'Macro 9' })).toBeVisible();
  await expect.poll(() => fx()[0]?.shown).toBe(9);
  // Ctrl+G on the Delay's title puts it in a stack of its own; Ctrl+Shift+G takes it out again.
  await device.locator('.ui-device-title', { hasText: /^Delay$/ }).focus();
  await shell().keyboard.press('Control+g');
  await expect.poll(() => fx().map((e) => e.kind)).toEqual(['stack', 'stack']);
  expect(fx()[1]!.chains[0]!.fx.map((e) => e.id)).toEqual(['fx2']);
  await device.locator('.ui-device-title', { hasText: /^Stack$/ }).nth(1).focus();
  await shell().keyboard.press('Control+Shift+g');
  await expect.poll(() => fx().map((e) => e.kind)).toEqual(['stack', 'delay']);
});

test('a song’s own device plays on the track with the knobs its file names, kept in the song', async () => {
  const TONE = { name: 'Dark Echo', about: 'Echoes that get darker each time round', parts: [
    { id: 'in', kind: 'input' }, { id: 'echo', kind: 'delay', time: 0.75 }, { id: 'tone', kind: 'filter', type: 'lowpass', cutoff: 3000 },
    { id: 'back', kind: 'gain', gain: 0.45 }, { id: 'mix', kind: 'mix', amount: 0.35 }, { id: 'out', kind: 'output' },
  ], cables: [['in', 'mix.dry'], ['in', 'echo'], ['echo', 'tone'], ['tone', 'back'], ['back', 'echo'], ['tone', 'mix.wet'], ['mix', 'out']],
  controls: [{ label: 'Tone', part: 'tone', param: 'cutoff' }, { label: 'Repeats', part: 'back', param: 'gain', max: 0.9 }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [{ ...SONG.tracks[0], fx: [{ id: 'fx1', kind: 'device', on: true, device: TONE }] }] }));
  await start();
  const device = await openDevice('Keys');
  // It sits in the chain like the built-in effects, with its own name, what it is for, and its controls as knobs.
  await expect(device.getByText('Echoes that get darker each time round')).toBeVisible();
  const tone = device.getByRole('slider', { name: 'Tone' });
  await expect(tone).toHaveAttribute('aria-valuetext', '3.0 kHz');
  await tone.focus();
  await shell().keyboard.press('ArrowLeft');
  const cutoff = () => (saved().tracks[0] as { fx?: { device: { parts: { id: string; cutoff?: number }[] } }[] }).fx?.[0]?.device.parts.find((p) => p.id === 'tone')?.cutoff ?? 3000;
  await expect.poll(cutoff).toBeLessThan(3000);
  // It plays: the song starts and stops with the device on the track.
  await shell().getByRole('button', { name: 'Play', exact: true }).click();
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible();
  await stopIt();
  await device.getByRole('switch', { name: 'Dark Echo on' }).click();
  await expect.poll(() => (saved().tracks[0] as { fx?: { on: boolean }[] }).fx?.[0]?.on).toBe(false);
});

test('a device keeps two states, A and B, to compare: switched with its letter or P, copied, kept in the song (Live 12, 23.2.2)', async () => {
  const keys = { ...SONG.tracks[0], fx: [{ id: 'fx1', kind: 'delay', mix: 0.9 }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [keys] }));
  await start();
  const device = await openDevice('Keys');
  const delay = () => (saved().tracks[0] as { fx?: Record<string, unknown>[] }).fx?.[0];
  const ab = device.getByRole('listitem', { name: 'Delay' });
  // B starts on the Delay's own defaults; A waits with what was set.
  await ab.getByRole('button', { name: /showing A/ }).click();
  await expect.poll(delay).toMatchObject({ b: true, mix: 0.25, other: { mix: 0.9 } });
  await expect(ab.getByRole('button', { name: /showing B/ })).toBeVisible();
  // P on the chosen title switches back.
  await device.getByRole('listitem', { name: 'Delay' }).locator('.ui-device-title').focus();
  await shell().keyboard.press('p');
  await expect.poll(() => delay()?.b).toBeUndefined();
  await expect.poll(() => delay()?.mix).toBe(0.9);
  // Copy A to B: both are the same now.
  await ab.getByRole('button', { name: 'Delay presets' }).click();
  await shell().getByRole('button', { name: 'Copy A to B' }).click();
  await expect.poll(() => (delay()?.other as { mix?: number } | undefined)?.mix).toBe(0.9);
});

test('a device has factory presets and keeps yours: the matching one ticked, saved under a name, on an effect or an instrument (Live 12, 5.1, 23.2)', async () => {
  const keys = { ...SONG.tracks[0], instrument: 'mallet', fx: [{ id: 'fx1', kind: 'reverb' }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [keys] }));
  await start();
  const device = await openDevice('Keys');
  const reverb = () => (saved().tracks[0] as { fx?: Record<string, unknown>[] }).fx?.[0];
  await device.getByRole('listitem', { name: 'Reverb' }).getByRole('button', { name: 'Reverb presets' }).click();
  const presets = shell().getByRole('dialog', { name: 'Reverb presets' });
  await presets.getByRole('button', { name: 'Hall' }).click();
  await expect.poll(reverb).toMatchObject({ size: 3.5, damp: 0.4, mix: 0.3 });
  // The device's head shows the preset it is on.
  await expect(device.getByRole('listitem', { name: 'Reverb' }).getByRole('button', { name: 'Reverb presets: Hall' })).toContainText('Hall');
  // Opened again, Hall is ticked; the settings are saved as one of yours, which goes on another Reverb too.
  await device.getByRole('listitem', { name: 'Reverb' }).getByRole('button', { name: 'Reverb presets' }).click();
  await expect(presets.getByRole('button', { name: 'Hall' })).toHaveAttribute('aria-pressed', 'true');
  await presets.getByRole('textbox', { name: 'Save these settings as' }).fill('My Hall');
  await presets.getByRole('button', { name: 'Save' }).click();
  await expect(presets.getByRole('list', { name: 'Your Reverb presets' }).getByRole('button', { name: 'My Hall', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await presets.getByRole('button', { name: 'Plate' }).click();
  await expect.poll(() => reverb()?.size).toBe(1.6);
  await device.getByRole('listitem', { name: 'Reverb' }).getByRole('button', { name: 'Reverb presets' }).click();
  await presets.getByRole('button', { name: 'My Hall', exact: true }).click();
  await expect.poll(() => reverb()?.size).toBe(3.5);
  // The instrument has its own, from the head too.
  await device.locator('.studio-instrument').getByRole('button', { name: 'Mallet presets' }).click();
  await shell().getByRole('dialog', { name: 'Mallet presets' }).getByRole('button', { name: 'Glass Bell' }).click();
  await expect.poll(() => (saved().tracks[0] as { mallet?: unknown }).mallet).toMatchObject({ resonator: 'bell', decay: 6 });
});

test('a MIDI effect has presets too: a Chord set to a Minor Seventh by name, its head showing it until a setting changes (Live 12, 30)', async () => {
  await start();
  const device = await openDevice('Keys');
  const midi = device.getByRole('region', { name: 'MIDI effects' });
  const chord = () => (saved().tracks[0] as { midiFx?: { shifts?: { shift: number }[]; strum?: number }[] }).midiFx?.[0];
  await midi.getByRole('button', { name: 'Add MIDI effect' }).click();
  await shell().getByRole('menuitem', { name: /^Chord/ }).click();
  // A new Chord is a major triad, and its head says so.
  const head = midi.getByRole('listitem', { name: 'Chord' });
  await expect(head.getByRole('button', { name: 'Chord presets: Major Triad' })).toBeVisible();
  await head.getByRole('button', { name: 'Chord presets' }).click();
  const presets = shell().getByRole('dialog', { name: 'Chord presets' });
  await presets.getByRole('button', { name: 'Minor Seventh' }).click();
  await expect.poll(() => chord()?.shifts?.map((x) => x.shift)).toEqual([3, 7, 10]);
  await expect(head.getByRole('button', { name: 'Chord presets: Minor Seventh' })).toBeVisible();
  // Changed, it is no preset's: the head shows only the presets button.
  await midi.getByRole('slider', { name: 'Strum' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => chord()?.strum).not.toBe(0);
  await expect(head.getByRole('button', { name: 'Chord presets', exact: true })).toBeVisible();
});

test('devices cut, copy, paste and duplicate from a chosen title, and paste onto another track (Live 12, 23.2)', async () => {
  const keys = { ...SONG.tracks[0], fx: [{ id: 'fx1', kind: 'eq' }, { id: 'fx2', kind: 'reverb', size: 6 }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [keys, BASS] }));
  await start();
  let device = await openDevice('Keys');
  const kinds = (i: number) => (saved().tracks[i] as { fx?: { kind: string; size?: number }[] }).fx?.map((e) => e.kind);
  const title = (name: string) => device.getByRole('listitem', { name }).first().locator('.ui-device-title');
  // Ctrl+D duplicates the Reverb after itself, settings and all.
  await title('Reverb').focus();
  await shell().keyboard.press('Control+d');
  await expect.poll(() => kinds(0)).toEqual(['eq', 'reverb', 'reverb']);
  expect((saved().tracks[0] as unknown as { fx: { size?: number }[] }).fx[2]!.size).toBe(6);
  // Ctrl+X takes the EQ out; Ctrl+V on the first Reverb puts it in after it.
  await title('EQ').focus();
  await shell().keyboard.press('Control+x');
  await expect.poll(() => kinds(0)).toEqual(['reverb', 'reverb']);
  await title('Reverb').focus();
  await shell().keyboard.press('Control+v');
  await expect.poll(() => kinds(0)).toEqual(['reverb', 'eq', 'reverb']);
  // Copied, it pastes onto another track from its Add effect menu.
  await title('Reverb').focus();
  await shell().keyboard.press('Control+c');
  device = await openDevice('Bass');
  await addEffect(device, 'Paste Reverb');
  await expect.poll(() => (saved().tracks[1] as { fx?: { kind: string; size?: number }[] }).fx).toMatchObject([{ kind: 'reverb', size: 6 }]);
});

test('meters between devices show the level out of the instrument and each effect while the song plays (Live 12, 23.2)', async () => {
  const keys = { ...SONG.tracks[0], fx: [{ id: 'fx1', kind: 'eq', low: 0, mid: 0, high: 0 }, { id: 'fx2', kind: 'reverb' }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [keys] }));
  await start();
  const device = await openDevice('Keys');
  const meters = device.locator('.studio-chain-meter');
  // One after the instrument, one after each effect.
  await expect(meters).toHaveCount(3);
  await expect(device.locator('.studio-instrument .studio-chain-meter')).toHaveAttribute('data-meter', '@in');
  await expect(device.locator('.studio-chain-meter[data-level="on"]')).toHaveCount(0);
  await shell().getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => device.locator('.studio-chain-meter[data-level="on"]').count(), { timeout: 10_000 }).toBe(3);
  await stopIt();
  await expect(device.locator('.studio-chain-meter[data-level="on"]')).toHaveCount(0);
});

test('the Workbench opens an effect up as its parts and cables, with the level on each cable while the song plays', async () => {
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, 'Delay');
  await device.getByRole('button', { name: 'Open Delay in Workbench' }).click();
  // A built-in effect is shown as the device it is made of: its parts as boxes, the echo's repeats cabled back into it.
  const bench = shell().getByRole('region', { name: 'Workbench: Delay' });
  await expect(bench).toBeVisible();
  await expect(bench.getByText('Built in')).toBeVisible();
  const canvas = bench.getByRole('group', { name: 'Delay parts and cables' });
  for (const name of ['Input', 'echo', 'back', 'mix', 'Output']) await expect(bench.getByRole('group', { name, exact: true })).toBeVisible();
  await expect(bench.getByRole('group', { name: 'echo', exact: true }).getByText('0.75 beats')).toBeVisible();
  await expect(canvas.locator('path.ui-cable')).toHaveCount(6);
  // Playing, each cable carries its level; stopped, they go quiet.
  const levelled = bench.locator('path.ui-cable[style*="--level"]');
  await shell().getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => levelled.count()).toBeGreaterThan(0);
  await stopIt();
  await expect(levelled).toHaveCount(0);
  // Back (or Escape) returns to the track's devices, the song as it was.
  await bench.getByRole('button', { name: 'Back to devices' }).click();
  await expect(shell().getByRole('region', { name: 'Sound', exact: true })).toBeVisible();
  await expect.poll(() => (saved().tracks[0] as { fx?: { kind: string }[] }).fx?.map((e) => e.kind)).toEqual(['delay']);
});

test('the Workbench edits a copy of a built-in effect: a part added, renamed, its setting shown on the track, then taken out', async () => {
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, 'Delay');
  await device.getByRole('button', { name: 'Open Delay in Workbench' }).click();
  const bench = shell().getByRole('region', { name: 'Workbench: Delay' });
  // A built-in effect is only looked at until it is swapped for a copy of the song's own.
  await expect(bench.getByRole('button', { name: 'Add part' })).toHaveCount(0);
  await bench.getByRole('button', { name: 'Edit a copy' }).click();
  await expect(bench.getByText('Built in')).toHaveCount(0);
  type Fx = { kind: string; device?: { parts: { id: string; kind: string; gain?: number }[]; controls?: { part: string; param: string }[] } };
  const fx = () => (saved().tracks[0] as { fx?: Fx[] }).fx?.[0];
  await expect.poll(() => fx()?.kind).toBe('device');
  // Add a part: it is chosen, its settings below.
  await bench.getByRole('button', { name: 'Add part' }).click();
  await shell().getByRole('menuitem', { name: /^Gain/ }).click();
  const inspector = bench.getByRole('group', { name: 'gain settings' });
  await expect(inspector).toBeVisible();
  await expect.poll(() => fx()?.device?.parts.map((p) => p.id)).toContain('gain');
  // Renamed, and its Gain shown as a knob on the track.
  const name = inspector.getByRole('textbox', { name: 'Name' });
  await name.fill('lift');
  await name.press('Enter');
  await expect.poll(() => fx()?.device?.parts.map((p) => p.id)).toContain('lift');
  const lifted = bench.getByRole('group', { name: 'lift settings' });
  await lifted.getByRole('switch', { name: 'Show Gain on the track' }).click();
  await expect.poll(() => fx()?.device?.controls?.filter((c) => c.part === 'lift').map((c) => c.param)).toEqual(['gain']);
  // A name the format refuses says why and is not made.
  await lifted.getByRole('textbox', { name: 'Name' }).fill('echo');
  await lifted.getByRole('textbox', { name: 'Name' }).press('Enter');
  await expect(bench.getByRole('alert')).toContainText('already a part called');
  // Taken out, with its control.
  await lifted.getByRole('button', { name: 'Remove' }).click();
  await expect.poll(() => fx()?.device?.parts.map((p) => p.id)).not.toContain('lift');
  expect((fx()?.device?.controls ?? []).filter((c) => c.part === 'lift')).toEqual([]);
});

test('a notes device is built in the Workbench from the MIDI effects: a part added and wired in, its knob shown on the track', async () => {
  await start();
  const device = await openDevice('Keys');
  const midi = device.getByRole('region', { name: 'MIDI effects' });
  type Fx = { kind: string; device?: { for?: string; parts: { id: string; kind: string; shift?: number }[]; cables: [string, string][]; controls: { part: string; param: string }[] } };
  const fx = () => (saved().tracks[0] as { midiFx?: Fx[] }).midiFx?.[0];
  await midi.getByRole('button', { name: 'Add MIDI effect' }).click();
  await shell().getByRole('menuitem', { name: /^Notes Device/ }).click();
  // It opens straight away, notes going from in to out, and offers the parts for notes only.
  const bench = shell().getByRole('region', { name: 'Workbench: Notes Device' });
  await expect(bench).toBeVisible();
  await expect.poll(() => fx()?.device?.for).toBe('notes');
  await bench.getByRole('button', { name: 'Add part' }).click();
  await expect(shell().getByRole('menuitem', { name: /^Filter/ })).toHaveCount(0);
  await shell().getByRole('menuitem', { name: /^Transpose/ }).click();
  // Wired in from the keyboard: Enter on the input's out, then on the transpose's in; then from it to the output.
  const port = (name: RegExp) => bench.getByRole('button', { name });
  await port(/^Input Out/).press('Enter');
  await port(/^transpose In/).press('Enter');
  await port(/^transpose Out/).press('Enter');
  await port(/^Output In/).press('Enter');
  await expect.poll(() => fx()?.device?.cables).toEqual([['in', 'out'], ['in', 'transpose'], ['transpose', 'out']]);
  const settings = bench.getByRole('group', { name: 'transpose settings' });
  await settings.getByRole('switch', { name: 'Show Shift on the track' }).click();
  await expect.poll(() => fx()?.device?.controls.map((c) => `${c.part}.${c.param}`)).toEqual(['transpose.shift']);
  // Back on the track, the device shows its knob among the MIDI effects.
  await bench.getByRole('button', { name: 'Back to devices' }).click();
  const knob = midi.getByRole('slider', { name: 'Shift' });
  await expect(knob).toBeVisible();
  await knob.focus();
  await shell().keyboard.press('ArrowDown');
  await expect.poll(() => fx()?.device?.parts.find((p) => p.id === 'transpose')?.shift).toBeLessThan(12);
});

test('a control device is built in the Workbench from the modulators: its map moved to pan, a steps part added and wired in', async () => {
  await start();
  const device = await openDevice('Keys');
  const mods = device.getByRole('region', { name: 'Modulators' });
  type Mod = { kind: string; device?: { for?: string; parts: { id: string; kind: string; target?: string; amount?: number }[]; cables: [string, string][] } };
  const mod = () => (saved().tracks[0] as { mods?: Mod[] }).mods?.[0];
  await mods.getByRole('button', { name: 'Add modulator' }).click();
  await shell().getByRole('menuitem', { name: /^Control Device/ }).click();
  // It opens straight away: a cycle mapped to the volume, with the parts for control only.
  const bench = shell().getByRole('region', { name: 'Workbench: Control Device' });
  await expect(bench).toBeVisible();
  await expect.poll(() => mod()?.device?.for).toBe('control');
  // The map moves pan instead, by the same share of pan's range.
  await bench.getByRole('group', { name: 'map', exact: true }).click({ position: { x: 20, y: 8 } });
  const map = bench.getByRole('group', { name: 'map settings' });
  await map.getByRole('combobox', { name: 'Moves' }).click();
  await shell().getByRole('option', { name: 'Pan', exact: true }).click();
  await expect.poll(() => mod()?.device?.parts.find((p) => p.kind === 'map')).toMatchObject({ target: 'pan', amount: 0.5 });
  // A steps part added and wired into the map beside the cycle.
  await bench.getByRole('button', { name: 'Add part' }).click();
  await expect(shell().getByRole('menuitem', { name: /^Filter/ })).toHaveCount(0);
  await shell().getByRole('menuitem', { name: /^Steps/ }).click();
  await bench.getByRole('button', { name: /^steps Out/ }).press('Enter');
  await bench.getByRole('button', { name: /^map In/ }).press('Enter');
  await expect.poll(() => mod()?.device?.cables).toEqual([['cycle', 'map'], ['steps', 'map']]);
  await bench.getByRole('button', { name: 'Back to devices' }).click();
  await expect(mods.getByText('Control Device')).toBeVisible();
});

test('an instrument device is built in the Workbench in place of the instrument: noise added and wired in, its knob shown on the track', async () => {
  await start();
  const device = await openDevice('Keys');
  type Track = { instrument: string; device?: { for?: string; parts: { id: string; kind: string; cutoff?: number }[]; cables: [string, string][] } };
  const track = () => saved().tracks[0] as Track;
  await device.getByRole('button', { name: 'Swap instrument' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Instrument Device' }).click();
  // It opens straight away: a saw through a filter and a gain, two envelopes moving them, and the parts for instruments only.
  const bench = shell().getByRole('region', { name: 'Workbench: Instrument Device' });
  await expect(bench).toBeVisible();
  await expect.poll(() => track().instrument).toBe('device');
  expect(track().device?.for).toBe('instrument');
  await bench.getByRole('button', { name: 'Add part' }).click();
  await expect(shell().getByRole('menuitem', { name: /^Delay/ })).toHaveCount(0);
  await expect(shell().getByRole('menuitem', { name: /^Transpose/ })).toHaveCount(0);
  await shell().getByRole('menuitem', { name: /^Noise/ }).click();
  await bench.getByRole('button', { name: /^noise Out/ }).press('Enter');
  await bench.getByRole('button', { name: /^tone In/ }).press('Enter');
  await expect.poll(() => track().device?.cables).toContainEqual(['noise', 'tone']);
  // Back on the track, the device's knobs stand in the instrument's place.
  await bench.getByRole('button', { name: 'Back to devices' }).click();
  const knob = device.getByRole('slider', { name: 'Cutoff' });
  await expect(knob).toBeVisible();
  await knob.focus();
  await shell().keyboard.press('ArrowDown');
  await expect.poll(() => track().device?.parts.find((p) => p.id === 'tone')?.cutoff).toBeLessThan(900);
});

test('a device saved to the library from the Workbench is kept in Devices and goes on a new track from the Browser', async () => {
  await start();
  const device = await openDevice('Keys');
  await device.getByRole('button', { name: 'Swap instrument' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Instrument Device' }).click();
  const bench = shell().getByRole('region', { name: 'Workbench: Instrument Device' });
  await bench.getByRole('button', { name: 'Save to library' }).click();
  await expect(bench.getByRole('status').filter({ hasText: 'Saved' })).toHaveText('Saved to the library as Instrument Device');
  const kept = path.join(userData, 'workspace', 'studio', 'Devices', 'Instrument Device.json');
  await expect.poll(() => fs.existsSync(kept)).toBe(true);
  expect(JSON.parse(fs.readFileSync(kept, 'utf8'))).toMatchObject({ name: 'Instrument Device', for: 'instrument' });
  const lib = shell().getByRole('region', { name: 'Library' });
  await inPlace(DESK ? 'Instruments' : 'Devices');
  // On the Desk it is among the instruments, told from Mobius's own by a word.
  const row = lib.getByRole('listbox', { name: 'Results' }).getByRole('option', { name: DESK ? /^Instrument Device\s*Yours/ : /^Instrument Device/ });
  await expect(row).toContainText('Instrument Device');
  // Dropped after the tracks, it makes a track of its own that plays a copy.
  const data = await shell().evaluateHandle(() => new DataTransfer());
  await row.dispatchEvent('dragstart', { dataTransfer: data });
  await shell().locator('.studio-add-row').dispatchEvent('drop', { dataTransfer: data });
  type T = { name: string; instrument: string; device?: { for?: string } };
  await expect.poll(() => (saved().tracks as T[]).map((t) => t.instrument)).toEqual(['device', 'device']);
  expect((saved().tracks as T[])[1]).toMatchObject({ name: 'Instrument Device', device: { for: 'instrument' } });
});

test('a song with a device that breaks a rule says which, and is left as it is', async () => {
  const text = JSON.stringify({ ...SONG, tracks: [{ ...SONG.tracks[0], fx: [{ id: 'fx1', kind: 'device', device: { name: 'Loop', parts: [{ id: 'in', kind: 'input' }, { id: 'a', kind: 'gain' }, { id: 'b', kind: 'gain' }, { id: 'out', kind: 'output' }], cables: [['in', 'a'], ['a', 'b'], ['b', 'a'], ['b', 'out']] } }] }] });
  fs.writeFileSync(file(), text);
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Music');
  await shell().keyboard.press('Enter');
  await openSong('Night Drive');
  await expect(shell().getByText(/Track “Keys”, effect fx1: Loop has a loop with no delay in it \(a → b → a\)/)).toBeVisible();
  expect(fs.readFileSync(file(), 'utf8')).toBe(text);
});

test('a drum kit has a pad per drum with its own settings, and its notes can be written as steps', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [{ id: 't1', name: 'Drums', instrument: 'drums', volume: 0.8, notes: [{ pitch: 36, start: 0, length: 0.25, velocity: 0.8 }] }] }));
  await start([], 'Drums');
  const device = await openDevice('Drums');
  // Each drum is a pad; the chosen pad's knobs set that drum alone, kept in the song by its pitch.
  await device.getByRole('group', { name: 'Drum pads' }).getByRole('button', { name: 'Snare', exact: true }).click();
  const tune = device.getByRole('group', { name: 'Snare settings' }).getByRole('slider', { name: 'Tune' });
  await tune.focus();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => (saved().tracks[0] as { pads?: Record<string, { tune: number }> }).pads?.['38']?.tune).toBe(1);
  // Sixteen pads, four by four with the kick at the bottom left: a crash given a longer ring gets its own step row.
  const grid = device.getByRole('group', { name: 'Drum pads' });
  await expect(grid.getByRole('button')).toHaveCount(16);
  await expect(grid.getByRole('button').nth(12)).toHaveAccessibleName('Kick');
  await grid.getByRole('button', { name: 'Crash', exact: true }).click();
  await device.getByRole('group', { name: 'Crash settings' }).getByRole('slider', { name: 'Decay' }).focus();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => (saved().tracks[0] as { pads?: Record<string, { decay: number }> }).pads?.['49']?.decay).toBeGreaterThan(1);
  // In the notes, Steps shows a bar of the drums as steps: a click switches one on, as a sixteenth note.
  await shell().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Notes' }).click();
  await shell().getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'Steps' }).click();
  await expect(shell().getByRole('group', { name: 'Kick' }).getByRole('button', { name: /^Kick, step 1, velocity/ })).toBeVisible();
  await shell().getByRole('group', { name: 'Snare' }).getByRole('button', { name: 'Snare, step 5', exact: true }).click();
  await expect.poll(() => saved().tracks[0]!.notes.find((n) => n.pitch === 38)).toMatchObject({ start: 1, length: 0.25 });
  await shell().getByRole('group', { name: 'Crash' }).getByRole('button', { name: 'Crash, step 1', exact: true }).click();
  await expect.poll(() => saved().tracks[0]!.notes.find((n) => n.pitch === 49)).toMatchObject({ start: 0, length: 0.25 });
});

test('a pad has effects of its own, before the track’s (Live 12, 25.6)', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [{ id: 't1', name: 'Drums', instrument: 'drums', volume: 0.8, notes: [{ pitch: 38, start: 1, length: 0.25, velocity: 0.8 }] }] }));
  await start([], 'Drums');
  const device = await openDevice('Drums');
  type Pads = Record<string, { fx?: { id: string; kind: string; time?: number }[] }>;
  const pads = () => (saved().tracks[0] as { pads?: Pads }).pads ?? {};
  await device.getByRole('group', { name: 'Drum pads' }).getByRole('button', { name: 'Snare', exact: true }).click();
  await shell().getByRole('button', { name: 'Add effect to Snare' }).click();
  await shell().getByRole('menuitem', { name: /^Delay/ }).click();
  await expect.poll(() => pads()['38']?.fx?.map((e) => e.kind)).toEqual(['delay']);
  const chain = shell().getByRole('region', { name: 'Snare pad effects' });
  await expect(chain.getByRole('slider').first()).toBeVisible();
  // Another pad has none; the snare's stay its own.
  await device.getByRole('group', { name: 'Drum pads' }).getByRole('button', { name: 'Kick', exact: true }).click();
  await expect(shell().getByRole('region', { name: 'Kick pad effects' }).getByRole('slider')).toHaveCount(0);
  await device.getByRole('group', { name: 'Drum pads' }).getByRole('button', { name: 'Snare', exact: true }).click();
  // A right-click on a device's title lists what can be done to it (Live's device context menu).
  await chain.getByRole('heading', { name: 'Delay' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: /^Remove Delay/ }).click();
  await expect.poll(() => pads()['38']?.fx).toBeUndefined();
});

test('a pad plays a Drum Synth in place of its kit drum, and pads in a choke group silence each other (Live 12, 33.1 and 25.6)', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [{ id: 't1', name: 'Drums', instrument: 'drums', volume: 0.8, notes: [{ pitch: 36, start: 0, length: 0.25, velocity: 0.8 }] }] }));
  await start([], 'Drums');
  const device = await openDevice('Drums');
  type Pads = Record<string, { synth?: Record<string, unknown>; choke?: number }>;
  const pads = () => (saved().tracks[0] as { pads?: Pads }).pads ?? {};
  await device.getByRole('group', { name: 'Drum pads' }).getByRole('button', { name: 'Tom', exact: true }).click();
  // The chosen pad's parts are behind tabs: its knobs and choke group, its voice, its sample.
  await device.getByRole('radiogroup', { name: 'Tom pad' }).getByRole('radio', { name: 'Voice' }).click();
  const voice = device.getByRole('region', { name: 'Drum Synth' });
  await voice.getByRole('combobox', { name: 'Voice' }).click();
  await shell().getByRole('option', { name: 'DS Clang' }).click();
  await expect.poll(() => pads()['45']?.synth?.type).toBe('clang');
  await expect(voice.getByRole('slider', { name: 'Pitch' })).toHaveAttribute('aria-valuetext', '560 Hz');
  await voice.getByRole('combobox', { name: 'Clave' }).click();
  await shell().getByRole('option', { name: 'On', exact: true }).click();
  await voice.getByRole('slider', { name: 'Repeat' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => pads()['45']?.synth).toMatchObject({ type: 'clang', clave: true, repeat: 0.01 });
  // The open and closed hats in choke group 1, on their Pad tabs.
  await device.getByRole('radiogroup', { name: 'Tom pad' }).getByRole('radio', { name: 'Pad' }).click();
  for (const name of ['Open hat', 'Closed hat']) {
    await device.getByRole('group', { name: 'Drum pads' }).getByRole('button', { name, exact: true }).click();
    await device.getByRole('region', { name: `${name} pad` }).getByRole('combobox', { name: 'Choke' }).click();
    await shell().getByRole('option', { name: '1', exact: true }).click();
  }
  await expect.poll(() => [pads()['46']?.choke, pads()['42']?.choke]).toEqual([1, 1]);
  // Back to the kit drum leaves no synth on the pad.
  await device.getByRole('group', { name: 'Drum pads' }).getByRole('button', { name: 'Tom', exact: true }).click();
  await device.getByRole('radiogroup', { name: 'Tom pad' }).getByRole('radio', { name: 'DS Clang' }).click();
  await voice.getByRole('combobox', { name: 'Voice' }).click();
  await shell().getByRole('option', { name: 'Kit drum' }).click();
  await expect.poll(() => pads()['45']?.synth).toBeUndefined();
});

test('Follow actions play the next clip once one has played, as set in the Clip bar (Live 12, 16.7)', async () => {
  await start();
  await goTo('Session');
  const grid = shell().getByRole('grid', { name: 'Clips' });
  await grid.getByRole('button', { name: 'New clip on Keys, scene 2' }).click({ position: { x: 6, y: 6 } });
  await grid.getByRole('button', { name: 'New clip on Keys, scene 1' }).click({ position: { x: 6, y: 6 } });
  type Slot = { name: string; follow?: { a: string; b: string; chance: number; time?: number; times?: number } } | null;
  const slots = () => (saved().tracks[0] as { slots?: Slot[] }).slots;
  await expect.poll(() => slots()?.length).toBe(2);
  // On: Next at the clip's end, as Live starts them.
  await shell().getByRole('button', { name: 'Follow actions' }).click();
  await expect.poll(() => slots()?.[0]?.follow).toEqual({ a: 'next', b: 'none', chance: 1 });
  const follow = shell().getByRole('group', { name: 'Follow actions' });
  await follow.getByRole('combobox', { name: 'After' }).click();
  await shell().getByRole('option', { name: '1 beat', exact: true }).click();
  await expect.poll(() => slots()?.[0]?.follow?.time).toBe(1);
  await follow.getByRole('combobox', { name: 'B' }).click();
  await shell().getByRole('option', { name: 'Stop', exact: true }).click();
  await expect.poll(() => slots()?.[0]?.follow?.b).toBe('stop');
  await expect(grid.getByRole('button', { name: /^Keys 1, 1 bar, then Next$/ })).toBeVisible();
  // Launched, it plays a beat and then the clip below takes over.
  await grid.getByRole('button', { name: 'Launch Keys 1, scene 1' }).click();
  await expect(grid.getByRole('button', { name: 'Launch Keys 2, scene 2' })).toHaveAttribute('aria-pressed', 'true', { timeout: 8000 });
  await expect(grid.getByRole('button', { name: 'Launch Keys 1, scene 1' })).toHaveAttribute('aria-pressed', 'false');
  await grid.getByRole('button', { name: 'Stop all' }).click();
  await stopIt();
  // Off again: the clip goes round as before.
  await grid.getByRole('button', { name: /^Keys 1, 1 bar/ }).click();
  await shell().getByRole('button', { name: 'Follow actions' }).click();
  await expect.poll(() => slots()?.[0]?.follow).toBeUndefined();
});

test('a clip plays with a groove from the Groove Pool, commits it into its notes, and gives its own groove (Live 12, 14)', async () => {
  const keys = { ...SONG.tracks[0]!, slots: [{ name: 'Keys 1', bars: 1, notes: [{ pitch: 60, start: 0, length: 0.25, velocity: 0.8 }, { pitch: 60, start: 0.5, length: 0.25, velocity: 0.8 }] }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, version: 2, tracks: [keys] }));
  await start();
  await goTo('Session');
  const grid = shell().getByRole('grid', { name: 'Clips' });
  await grid.getByRole('button', { name: /^Keys 1, 1 bar/ }).click();
  type Slot = { groove?: string; notes: { start: number }[] };
  type Saved = { grooves?: { id: string; name: string; timing: number }[]; grooveAmount?: number; tracks: { slots?: Slot[] }[] };
  const now = () => saved() as unknown as Saved;
  // No grooves yet: the clip bar opens the pool, and the pool adds one from the library.
  const chooser = shell().getByRole('group', { name: 'Clip groove' });
  await chooser.getByRole('button', { name: 'Groove Pool' }).click();
  const pool = shell().getByRole('region', { name: 'Groove Pool' });
  await expect(pool.getByText(/No grooves yet/)).toBeVisible();
  await pool.getByRole('button', { name: 'Add groove' }).click();
  await shell().getByRole('menuitem', { name: /Swing 8ths 66/ }).click();
  await expect.poll(() => now().grooves?.map((g) => g.name)).toEqual(['Swing 8ths 66']);
  await expect(pool.getByRole('listitem', { name: 'Swing 8ths 66' })).toContainText('Not used');
  // Chosen for the clip, it is used; its notes stay as written in the song.
  await chooser.getByRole('combobox', { name: 'Groove' }).click();
  await shell().getByRole('option', { name: 'Swing 8ths 66' }).click();
  await expect.poll(() => now().tracks[0]!.slots?.[0]?.groove).toBe(now().grooves?.[0]?.id);
  await expect(pool.getByRole('listitem', { name: 'Swing 8ths 66' })).toContainText('1 clip');
  expect(now().tracks[0]!.slots?.[0]?.notes.map((n) => n.start)).toEqual([0, 0.5]);
  // Timing at half and Global Amount at 120%, in the pool.
  await pool.getByRole('spinbutton', { name: 'Timing' }).focus();
  await shell().keyboard.type('50');
  await shell().keyboard.press('Enter');
  await expect.poll(() => now().grooves?.[0]?.timing).toBe(0.5);
  await pool.getByRole('spinbutton', { name: 'Global Amount' }).focus();
  await shell().keyboard.type('120');
  await shell().keyboard.press('Enter');
  await expect.poll(() => now().grooveAmount).toBe(1.2);
  // Commit writes it in: the off-beat moves 0.6 of the way to two thirds, and the clip's Groove is None.
  await chooser.getByRole('button', { name: 'Commit' }).click();
  await expect.poll(() => now().tracks[0]!.slots?.[0]?.groove).toBeUndefined();
  expect(now().tracks[0]!.slots?.[0]?.notes.map((n) => n.start)).toEqual([0, 0.6]);
  await expect(pool.getByRole('listitem', { name: 'Swing 8ths 66' })).toContainText('Not used');
  // Extract groove takes the clip's timing as a groove of its own.
  await grid.getByRole('button', { name: /^Keys 1, 1 bar/ }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Keys 1' }).getByRole('menuitem', { name: 'Extract groove' }).click();
  await expect.poll(() => now().grooves?.map((g) => g.name)).toEqual(['Swing 8ths 66', 'Keys 1 Groove']);
  await pool.getByRole('button', { name: 'Remove Swing 8ths 66' }).click();
  await expect.poll(() => now().grooves?.map((g) => g.name)).toEqual(['Keys 1 Groove']);
});

test('a scene carries its own tempo and time signature, and the song takes them when it is launched (Live 12, 7.2.1)', async () => {
  await start();
  await goTo('Session');
  const grid = shell().getByRole('grid', { name: 'Clips' });
  await grid.getByRole('button', { name: 'New clip on Keys, scene 1' }).click({ position: { x: 6, y: 6 } });
  await grid.getByRole('button', { name: 'New clip on Keys, scene 2' }).click({ position: { x: 6, y: 6 } });
  type Saved = { tempo: number; signature?: number[]; sceneSettings?: ({ tempo?: number; signature?: number[] } | null)[] };
  const now = () => saved() as unknown as Saved;
  // Hidden until shown, as Live keeps them.
  await expect(grid.getByRole('group', { name: 'Scene 2 settings' })).toHaveCount(0);
  await grid.getByRole('button', { name: 'Scene settings' }).click();
  const scene2 = grid.getByRole('group', { name: 'Scene 2 settings' });
  await scene2.getByRole('spinbutton', { name: 'Scene tempo' }).focus();
  await shell().keyboard.type('140');
  await shell().keyboard.press('Enter');
  await expect.poll(() => now().sceneSettings).toEqual([null, { tempo: 140 }]);
  await scene2.getByRole('spinbutton', { name: 'Scene beats in a bar' }).focus();
  await shell().keyboard.type('3');
  await shell().keyboard.press('Enter');
  await expect.poll(() => now().sceneSettings?.[1]).toEqual({ tempo: 140, signature: [3, 4] });
  // Launched, the song plays at them; the song's own were 112 and 4/4.
  expect([now().tempo, now().signature]).toEqual([112, undefined]);
  await grid.getByRole('button', { name: 'Launch scene 2, 140 BPM, 3/4' }).click();
  await expect.poll(() => [now().tempo, now().signature]).toEqual([140, [3, 4]]);
  await expect(grid.getByRole('button', { name: 'Launch Keys 2, scene 2' })).toHaveAttribute('aria-pressed', 'true', { timeout: 8000 });
  // A scene with none leaves them as they are.
  await grid.getByRole('button', { name: 'Launch scene 1', exact: true }).click();
  await expect(grid.getByRole('button', { name: 'Launch Keys 1, scene 1' })).toHaveAttribute('aria-pressed', 'true', { timeout: 8000 });
  expect(now().tempo).toBe(140);
  await grid.getByRole('button', { name: 'Stop all' }).click();
  await stopIt();
  // Return to default.
  await grid.getByRole('button', { name: 'Clear scene 2 tempo and time signature' }).click();
  await expect.poll(() => now().sceneSettings).toBeUndefined();
});

test('a scene follow action launches the next scene once the scene has played its bars (Live 12, 16.7)', async () => {
  await start();
  await goTo('Session');
  const grid = shell().getByRole('grid', { name: 'Clips' });
  await grid.getByRole('button', { name: 'New clip on Keys, scene 1' }).click({ position: { x: 6, y: 6 } });
  await grid.getByRole('button', { name: 'New clip on Keys, scene 2' }).click({ position: { x: 6, y: 6 } });
  type Saved = { sceneSettings?: ({ follow?: { a: string; time?: number; jump?: number } } | null)[] };
  const now = () => saved() as unknown as Saved;
  await grid.getByRole('button', { name: 'Scene settings' }).click();
  const scene1 = grid.getByRole('group', { name: 'Scene 1 settings' });
  await scene1.getByRole('combobox', { name: 'Then' }).click();
  await shell().getByRole('option', { name: 'Next scene' }).click();
  await expect.poll(() => now().sceneSettings?.[0]?.follow).toMatchObject({ a: 'next', time: 16 });
  await scene1.getByRole('combobox', { name: 'Follow after' }).click();
  await shell().getByRole('option', { name: '1 bar', exact: true }).click();
  await expect.poll(() => now().sceneSettings?.[0]?.follow?.time).toBe(4);
  // Launched, scene 1 plays a bar and scene 2 takes over.
  await grid.getByRole('button', { name: 'Launch scene 1, then next scene' }).click();
  await expect(grid.getByRole('button', { name: 'Launch Keys 1, scene 1' })).toHaveAttribute('aria-pressed', 'true', { timeout: 8000 });
  await expect(grid.getByRole('button', { name: 'Launch Keys 2, scene 2' })).toHaveAttribute('aria-pressed', 'true', { timeout: 8000 });
  await expect(grid.getByRole('button', { name: 'Launch Keys 1, scene 1' })).toHaveAttribute('aria-pressed', 'false');
  await grid.getByRole('button', { name: 'Stop all' }).click();
  await stopIt();
  // Jump names a scene; No action takes it off.
  await scene1.getByRole('combobox', { name: 'Then' }).click();
  await shell().getByRole('option', { name: 'Scene 2' }).click();
  await expect.poll(() => now().sceneSettings?.[0]?.follow).toMatchObject({ a: 'jump', jump: 1, time: 4 });
  await scene1.getByRole('combobox', { name: 'Then' }).click();
  await shell().getByRole('option', { name: 'No action' }).click();
  await expect.poll(() => now().sceneSettings).toBeUndefined();
});

test('the Session view has clips to launch in scenes, each with its own notes, kept in the song', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start();
  await goTo('Session');
  const grid = shell().getByRole('grid', { name: 'Clips' });
  // A click on an empty slot makes a one-bar clip there and opens its notes in the bottom area.
  await grid.getByRole('button', { name: 'New clip on Keys, scene 1' }).click({ position: { x: 6, y: 6 } });
  await expect.poll(() => (saved().tracks[0] as { slots?: unknown[] }).slots).toEqual([{ name: 'Keys 1', bars: 1, notes: [] }]);
  await shell().getByRole('grid', { name: 'Notes of Keys' }).getByRole('gridcell', { name: 'E4 row' }).click({ position: { x: 5, y: 6 } });
  await expect.poll(() => (saved().tracks[0] as { slots?: { notes: unknown[] }[] }).slots?.[0]?.notes).toEqual([{ pitch: 64, start: 0, length: 1, velocity: 0.8 }]);
  // The arrangement's own notes are left as they were.
  expect(saved().tracks[0]!.notes).toHaveLength(2);
  await shell().getByRole('combobox', { name: 'Clip length' }).click();
  await shell().getByRole('option', { name: '2 bars' }).click();
  await expect.poll(() => (saved().tracks[0] as { slots?: { bars: number }[] }).slots?.[0]?.bars).toBe(2);
  // A scene is named, and launching it plays its row.
  await grid.getByRole('button', { name: 'New clip on Bass, scene 1' }).click({ position: { x: 6, y: 6 } });
  await grid.getByRole('textbox', { name: 'Scene 1 name' }).fill('Verse');
  await expect.poll(() => (saved() as { scenes?: string[] }).scenes).toEqual(['Verse']);
  await grid.getByRole('button', { name: 'Launch scene Verse' }).click();
  await expect(grid.getByRole('button', { name: 'Launch Keys 1, scene Verse' })).toHaveAttribute('aria-pressed', 'true');
  await grid.getByRole('button', { name: 'Stop all' }).click();
  await expect(grid.getByRole('button', { name: 'Launch Keys 1, scene Verse' })).toHaveAttribute('aria-pressed', 'false', { timeout: 6000 });
  await stopIt();
  // A clip's menu duplicates it into the slot below.
  await grid.getByRole('button', { name: 'Bass 1, 1 bar' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Bass 1' }).getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect.poll(() => (saved().tracks[1] as { slots?: { name: string }[] }).slots?.map((c) => c.name)).toEqual(['Bass 1', 'Bass 1']);
  // Arrange is the song from start to end again.
  await goTo('Arrange');
  await expect(tracks()).toBeVisible();
});

test('time commands on the bars looped: Duplicate time plays them twice, Delete time takes them out, Insert silence makes room', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  type Placed = { start: number; length: number; offset?: number; notes: Note[] };
  // Where the bass's notes sound in the song, from its clips as saved.
  const heard = () => ((saved().tracks[1] as { clips: Placed[] }).clips).flatMap((c) => c.notes
    .filter((n) => n.start >= (c.offset ?? 0) - 1e-9 && n.start < (c.offset ?? 0) + c.length - 1e-9)
    .map((n) => c.start + n.start - (c.offset ?? 0))).sort((a, b) => a - b);
  const ruler = shell().getByRole('slider', { name: 'Playhead' });
  const r = (await ruler.boundingBox())!;
  const bar = r.width / 4;
  await shell().mouse.move(r.x + bar * 1.5, r.y + 4);
  await shell().mouse.down();
  await shell().mouse.move(r.x + bar * 2.5, r.y + 4, { steps: 4 });
  await shell().mouse.up();
  await expect(ruler.getByRole('img', { name: 'Loop: bars 2 to 3' })).toBeVisible();
  await ruler.click({ button: 'right', position: { x: bar * 0.5, y: 16 } });
  await shell().getByRole('menu', { name: 'Loop' }).getByRole('menuitem', { name: 'Duplicate time' }).click();
  await expect.poll(() => saved().bars).toBe(6);
  expect(heard()).toEqual([0, 4, 8, 12, 16, 20]);
  // The loop moves on to the copy, and the keys take it out again.
  await expect(ruler.getByRole('img', { name: 'Loop: bars 4 to 5' })).toBeVisible();
  await ruler.focus();
  await shell().keyboard.press('Control+Shift+Delete');
  await expect.poll(() => saved().bars).toBe(4);
  expect(heard()).toEqual([0, 4, 8, 12]);
  // Two bars of silence at bar 2.
  await shell().mouse.move(r.x + bar * 1.5, r.y + 4);
  await shell().mouse.down();
  await shell().mouse.move(r.x + bar * 2.5, r.y + 4, { steps: 4 });
  await shell().mouse.up();
  await ruler.focus();
  await shell().keyboard.press('Control+i');
  await expect.poll(() => saved().bars).toBe(6);
  expect(heard()).toEqual([0, 12, 16, 20]);
});

test('Cut time takes the bars looped out, and Paste time puts them in at the playhead\'s bar', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  type Placed = { start: number; length: number; offset?: number; notes: Note[] };
  const heard = () => ((saved().tracks[1] as { clips: Placed[] }).clips).flatMap((c) => c.notes
    .filter((n) => n.start >= (c.offset ?? 0) - 1e-9 && n.start < (c.offset ?? 0) + c.length - 1e-9)
    .map((n) => c.start + n.start - (c.offset ?? 0))).sort((a, b) => a - b);
  const ruler = shell().getByRole('slider', { name: 'Playhead' });
  const r = (await ruler.boundingBox())!;
  const bar = r.width / 4;
  await shell().mouse.move(r.x + bar * 1.5, r.y + 4);
  await shell().mouse.down();
  await shell().mouse.move(r.x + bar * 2.5, r.y + 4, { steps: 4 });
  await shell().mouse.up();
  await ruler.focus();
  await shell().keyboard.press('Control+Shift+x');
  await expect.poll(() => saved().bars).toBe(2);
  expect(heard()).toEqual([0, 4]);
  // The playhead on a bar, to bar 2, then the menu says what pasting will do.
  await ruler.focus();
  await shell().keyboard.press('ArrowRight');
  await expect(shell().getByRole('status', { name: 'Position' })).toHaveText(DESK ? '2.1' : '2 . 1 . 1');
  await ruler.click({ button: 'right', position: { x: bar * 0.5, y: 16 } });
  await shell().getByRole('menu', { name: 'Loop' }).getByRole('menuitem', { name: 'Paste time (2 bars) at Bar 2' }).click();
  await expect.poll(() => saved().bars).toBe(4);
  expect(heard()).toEqual([0, 4, 8, 12]);
  // The pasted bars are picked, ready to copy: Copy time leaves the song as it is, and pasting again plays them a
  // third time.
  await ruler.focus();
  await shell().keyboard.press('Control+Shift+c');
  await shell().keyboard.press('Control+Shift+v');
  await expect.poll(() => saved().bars).toBe(6);
  expect(heard()).toEqual([0, 4, 8, 12, 16, 20]);
});

test('clips go between Session and Arrange: dragged or copied either way, and looped bars become a new scene', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  type Slot = { name: string; bars: number; notes: Note[] } | null;
  const slots = (i: number) => ((saved().tracks[i] as { slots?: Slot[] }).slots ?? []).map((c) => c?.name ?? null);
  // Looped bars 2 to 3 in Arrange become a new scene: a clip per track with what plays there (Live 12, 7.5).
  const ruler = shell().getByRole('slider', { name: 'Playhead' });
  const r = (await ruler.boundingBox())!;
  const bar = r.width / 4;
  await shell().mouse.move(r.x + bar * 1.5, r.y + 4);
  await shell().mouse.down();
  await shell().mouse.move(r.x + bar * 2.5, r.y + 4, { steps: 4 });
  await shell().mouse.up();
  await expect(ruler.getByRole('img', { name: 'Loop: bars 2 to 3' })).toBeVisible();
  await ruler.click({ button: 'right', position: { x: bar * 0.5, y: 16 } });
  await shell().getByRole('menu', { name: 'Loop' }).getByRole('menuitem', { name: 'Consolidate loop to new scene' }).click();
  await expect.poll(() => (saved().tracks[1] as { slots?: Slot[] }).slots?.[0]?.notes).toEqual([0, 4].map((start) => ({ pitch: 45, start, length: 1.5, velocity: 0.9 })));
  expect((saved().tracks[1] as { slots?: Slot[] }).slots?.[0]).toMatchObject({ name: 'Bass', bars: 2 });
  // Keys plays nothing there, so its slot in the scene stays empty.
  expect(slots(0)).toEqual([]);
  // An Arrange clip's menu copies it to Session, into the first empty slot of its track.
  await shell().getByRole('button', { name: 'Bass, bars 1 to 4' }).click({ button: 'right' });
  await shell().getByRole('menu').getByRole('menuitem', { name: 'Copy to Session' }).click();
  await expect.poll(() => slots(1)).toEqual(['Bass', 'Bass']);
  // In Session, a clip dragged onto another slot moves there.
  await goTo('Session');
  const grid = shell().getByRole('grid', { name: 'Clips' });
  await grid.getByRole('button', { name: 'Bass, 4 bars' }).dragTo(grid.getByRole('button', { name: 'New clip on Keys, scene 3' }), { targetPosition: { x: 6, y: 6 } });
  await expect.poll(() => slots(0)).toEqual([null, null, 'Bass']);
  expect(slots(1)).toEqual(['Bass']);
  // Its menu copies it to Arrange at the playhead's bar, as a looped clip that replaces what it covers.
  await grid.getByRole('button', { name: 'Bass, 2 bars' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Bass' }).getByRole('menuitem', { name: 'Copy to Arrange at bar 1' }).click();
  await expect.poll(() => saved().tracks[1]!.clips.map((c) => [c.start, c.length, c.name ?? ''])).toEqual([[0, 8, 'Bass'], [8, 8, '']]);
  // Dragged over Arrange's name, the view opens to drop it on a track there.
  const drag = await shell().evaluateHandle(() => new DataTransfer());
  await grid.getByRole('button', { name: 'Bass, 2 bars' }).dispatchEvent('dragstart', { dataTransfer: drag });
  await (DESK ? barTools(shell()).getByRole('button', { name: 'Play it live', exact: true }) : shell().getByRole('radio', { name: 'Arrange' })).dispatchEvent('dragover', { dataTransfer: drag });
  await expect(tracks()).toBeVisible();
  const lane = shell().locator('.studio-lane').nth(1);
  const box = (await lane.boundingBox())!;
  await lane.dispatchEvent('drop', { dataTransfer: drag, clientX: box.x + bar * 3 + 2, clientY: box.y + 4 });
  await expect.poll(() => saved().tracks[1]!.clips.map((c) => [c.start, c.length, c.name ?? ''])).toEqual([[0, 8, 'Bass'], [8, 4, ''], [12, 8, 'Bass']]);
  // Each move is one Undo.
  await ruler.press('Control+z');
  await expect.poll(() => saved().tracks[1]!.clips).toHaveLength(2);
});

test('Record in Session lays what is launched into Arrange, each clip going round for as long as it played', async () => {
  const riff = { name: 'Riff', bars: 1, notes: [{ pitch: 45, start: 0, length: 1, velocity: 0.9 }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, { ...BASS, slots: [riff] }] }));
  await start();
  await goTo('Session');
  const grid = shell().getByRole('grid', { name: 'Clips' });
  // Record starts the Session's clock; a clip launched then is heard into Arrange (Live 12, 7.5).
  const rec = transport().getByRole('button', { name: 'Record', exact: true });
  await rec.click();
  await expect(rec).toHaveAttribute('aria-pressed', 'true');
  await grid.getByRole('button', { name: 'Launch Riff, scene 1' }).click();
  await expect(grid.getByRole('button', { name: 'Launch Riff, scene 1' })).toHaveAttribute('aria-pressed', 'true', { timeout: 6000 });
  await shell().waitForTimeout(1500);
  await stopIt();
  await expect(rec).toHaveAttribute('aria-pressed', 'false');
  // On Bass in Arrange: a looped Riff from where it started, as long as it played; it replaced what was there.
  await expect.poll(() => saved().tracks[1]!.clips?.find((c) => c.name === 'Riff')).toMatchObject({ loop: { start: 0, end: 4 } });
  const laid = saved().tracks[1]!.clips.find((c) => c.name === 'Riff')!;
  expect(laid.start % 4).toBe(0);
  expect(laid.length).toBeGreaterThan(0.5);
  // One Undo takes it back out.
  await goTo('Arrange');
  await shell().getByRole('slider', { name: 'Playhead' }).press('Control+z');
  await expect.poll(() => (saved().tracks[1]!.clips ?? []).some((c) => c.name === 'Riff')).toBe(false);
});

test('Session plays the whole song: a pad and Move are heard, drawn as they are played, and put in Arrange afterwards; Idea fills an empty place', async () => {
  const riff = { name: 'Riff', bars: 1, notes: [{ pitch: 45, start: 0, length: 1, velocity: 0.9 }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, { ...BASS, slots: [riff] }] }));
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  await goTo('Session');
  const grid = shell().getByRole('grid', { name: 'Clips' }), strip = shell().getByRole('region', { name: 'Play the whole song' });
  // An idea, in an empty place: a clip in the song's key, heard at once.
  await grid.getByRole('button', { name: 'New clip on Keys, scene 1' }).hover({ position: { x: 6, y: 6 } });
  await grid.getByRole('button', { name: 'Idea for Keys, scene 1' }).click();
  await expect(grid.getByRole('button', { name: 'Launch Idea, scene 1' })).toHaveAttribute('aria-pressed', 'true', { timeout: 6000 });
  await expect.poll(() => (saved().tracks[0] as { slots?: { notes: unknown[] }[] }).slots?.[0]?.notes.length).toBeGreaterThan(3);
  await grid.getByRole('button', { name: 'Launch scene 1' }).click();
  // Held and let go.
  const pad = strip.getByRole('button', { name: 'Drop out' });
  await pad.hover();
  await shell().mouse.down();
  await expect(pad).toHaveAttribute('aria-pressed', 'true');
  await shell().waitForTimeout(700);
  await shell().mouse.up();
  await expect(pad).toHaveAttribute('aria-pressed', 'false');
  const move = strip.getByRole('slider', { name: 'Move' });
  await move.hover({ position: { x: 30, y: 60 } });
  await shell().mouse.down();
  await expect(move).toHaveAttribute('aria-valuetext', /darker, .*more room/);
  await shell().waitForTimeout(400);
  await shell().mouse.up();
  await expect(move).toHaveAttribute('aria-valuetext', 'As it is, 0% more room');
  // Stopped without having pressed Record, it can still be kept.
  await stopIt();
  await expect(strip.getByText('Not in Arrange yet')).toBeVisible();
  expect((saved() as { main?: { moves?: unknown } }).main?.moves).toBeUndefined();
  await strip.getByRole('button', { name: 'Put it in Arrange' }).click();
  await expect.poll(() => (saved() as { main?: { moves?: { kind: string }[] } }).main?.moves?.map((m) => m.kind)).toEqual(['out', 'path']);
  await expect.poll(() => saved().tracks[0]!.clips.some((c) => c.name === 'Idea')).toBe(true);
  // In Arrange, each is a block that can be taken out.
  await strip.getByRole('button', { name: 'Show it' }).click();
  const played = shell().getByRole('listitem', { name: 'Played on the whole song' });
  await played.getByRole('button', { name: /^Drop out at/ }).focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => (saved() as { main?: { moves?: { kind: string }[] } }).main?.moves?.map((m) => m.kind)).toEqual(['path']);
});

test('an audio track records its input into Session slots once armed there, never overdubbing (Live 12, 19.3.2)', async () => {
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [],
    slots: [{ name: 'Verse', bars: 1, notes: [], audio: { file: 'Samples/verse.wav' } }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, VOX] }));
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  await goTo('Session');
  const grid = shell().getByRole('grid', { name: 'Clips' });
  // Chosen but not armed: no Clip Record buttons. Its Arm button in the Session's head arms it (and chooses it).
  await grid.getByRole('rowheader', { name: /Vox/ }).getByRole('button', { name: 'Vox', exact: true }).click();
  await expect(grid.getByRole('button', { name: /^Record into Vox/ })).toHaveCount(0);
  const arm = grid.getByRole('button', { name: 'Arm Vox' });
  await arm.click();
  await expect(arm).toHaveAttribute('aria-pressed', 'true');
  // Its empty slots now carry Clip Record buttons for its input; the one with a clip does not.
  const record = grid.getByRole('button', { name: 'Record into Vox, scene 2' });
  await expect(record).toHaveAttribute('title', /Record its input/);
  await expect(grid.getByRole('button', { name: 'Record into Vox, scene 1' })).toHaveCount(0);
  // With no sound input to hear (as on a test machine), it says so rather than starting; with one, it records.
  await grid.getByRole('button', { name: 'New clip on Vox, scene 2' }).hover({ position: { x: 6, y: 6 } });
  await record.click();
  // (What it did, named, so a machine that does something else says what.)
  const outcome = async () => {
    if (await grid.locator('.studio-slot[data-recording]').count()) return 'recording';
    const note = shell().locator('.ui-undo-text');
    if (await note.count()) return `note: ${await note.first().textContent()}`;
    const slot = (saved().tracks[1] as { slots?: unknown[] }).slots?.[1];
    return `nothing (slot 2: ${JSON.stringify(slot ?? null)})`;
  };
  await expect.poll(outcome, { timeout: 8000 }).toMatch(/^(recording|note: .+)$/);
  if ((await outcome()) === 'recording') await shell().getByRole('button', { name: 'Session record' }).click();
  // Disarmed, the buttons go.
  await arm.click();
  await expect(grid.getByRole('button', { name: /^Record into Vox/ })).toHaveCount(0);
});

test('Recording into Session slots: a Clip Record button, its Launch button loops the take, and Session record overdubs (Live 12, 19.3.2 and 19.3.3)', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  await goTo('Session');
  const grid = shell().getByRole('grid', { name: 'Clips' });
  const slots = () => (saved().tracks[0] as { slots?: ({ bars: number; notes: { pitch: number; start: number }[] } | null)[] }).slots ?? [];
  // An empty place under the pointer says what can go in it: Record there chooses its track, whichever was chosen.
  await grid.getByRole('rowheader', { name: /Bass/ }).getByRole('button', { name: 'Bass', exact: true }).click();
  await grid.getByRole('button', { name: 'New clip on Keys, scene 2' }).hover({ position: { x: 6, y: 6 } });
  await grid.getByRole('button', { name: 'Record into Keys, scene 2' }).click();
  await expect(grid.getByRole('rowheader', { name: /Keys/ })).toHaveAttribute('aria-current', 'true');
  // The clip records at once, its Launch button red, and the computer keyboard plays it.
  const launch = grid.getByRole('button', { name: 'Launch Keys, scene 2' });
  await expect(launch).toHaveAttribute('aria-pressed', 'true', { timeout: 6000 });
  await expect(grid.locator('.studio-slot[data-recording]')).toHaveCount(1);
  await expect(shell().getByRole('button', { name: 'Session record' })).toHaveAttribute('aria-pressed', 'true');
  await shell().waitForTimeout(300);
  await shell().keyboard.down('a');
  await shell().waitForTimeout(250);
  await shell().keyboard.up('a');
  // Its Launch button goes from recording into loop playback: the clip keeps the bar it recorded, and plays on.
  await launch.click();
  await expect(grid.locator('.studio-slot[data-recording]')).toHaveCount(0);
  await expect.poll(() => slots()[1]?.bars).toBe(1);
  expect(slots()[1]!.notes.map((n) => n.pitch)).toEqual([60]);
  await expect(launch).toHaveAttribute('aria-pressed', 'true');
  // Session record on the playing clip overdubs it: a note played goes into the loop; pressed again, back to playback.
  const sessionRec = shell().getByRole('button', { name: 'Session record' });
  await sessionRec.click();
  await expect(sessionRec).toHaveAttribute('aria-pressed', 'true');
  await shell().keyboard.down('h');
  await shell().waitForTimeout(250);
  await shell().keyboard.up('h');
  await sessionRec.click();
  await expect(sessionRec).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => slots()[1]!.notes.map((n) => n.pitch).sort()).toEqual([60, 69]);
  expect(slots()[1]!.bars).toBe(1);
  expect(slots()[1]!.notes.every((n) => n.start >= 0 && n.start < 4)).toBe(true);
  // Each take is one Undo.
  await stopIt();
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => slots()[1]!.notes.map((n) => n.pitch)).toEqual([60]);
});

test('a String track is a modeled string: plucked, struck or bowed, with its decay, damping, position and tone kept in the song', async () => {
  await start();
  await tracks().getByRole('button', { name: 'Add track' }).click();
  await shell().getByRole('menu', { name: 'Add track' }).getByRole('menuitem', { name: 'String' }).click();
  await expect.poll(() => saved().tracks.map((t) => [t.name, (t as { instrument?: string }).instrument])).toEqual([['Keys', 'piano'], ['String', 'string']]);
  const device = await openDevice('String');
  const string = device.locator('.studio-instrument');
  // No oscillators or filter: the string's own settings (Live 12's Tension).
  await expect(device.getByRole('slider', { name: 'Cutoff and resonance' })).toHaveCount(0);
  await expect(string.getByRole('slider', { name: 'Ring', exact: true })).toHaveAttribute('aria-valuetext', '3.0 s');
  await string.getByRole('combobox', { name: 'Played by' }).click();
  await shell().getByRole('option', { name: 'Bowed' }).click();
  await expect(string).toContainText('sounds for as long as the note is held');
  await string.getByRole('slider', { name: 'Damping' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => (saved().tracks[1] as { string?: unknown }).string).toMatchObject({ exciter: 'bow', grip: 0.85, decay: 3, damping: 0.41, position: 0.2, tone: 0.6 });
  // Another instrument chosen for the track leaves no string settings behind.
  await device.getByRole('button', { name: 'Swap instrument' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Bass', exact: true }).click();
  await expect.poll(() => (saved().tracks[1] as { string?: unknown }).string).toBeUndefined();
});

test('a Mallet track is a struck resonator: what is struck, its decay, material, hardness and position kept in the song', async () => {
  await start();
  await tracks().getByRole('button', { name: 'Add track' }).click();
  await shell().getByRole('menu', { name: 'Add track' }).getByRole('menuitem', { name: 'Mallet' }).click();
  await expect.poll(() => saved().tracks.map((t) => [t.name, (t as { instrument?: string }).instrument])).toEqual([['Keys', 'piano'], ['Mallet', 'mallet']]);
  const device = await openDevice('Mallet');
  const mallet = device.locator('.studio-instrument');
  // No oscillators or filter: the resonator's own settings (Live 12's Collision).
  await expect(device.getByRole('slider', { name: 'Cutoff and resonance' })).toHaveCount(0);
  await expect(mallet.getByRole('slider', { name: 'Ring', exact: true })).toHaveAttribute('aria-valuetext', '1.2 s');
  await mallet.getByRole('combobox', { name: 'Resonator' }).click();
  await shell().getByRole('option', { name: 'Bell' }).click();
  await expect(mallet).toContainText('a hum an octave below');
  await mallet.getByRole('slider', { name: 'Hardness' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => (saved().tracks[1] as { mallet?: unknown }).mallet).toMatchObject({ resonator: 'bell', decay: 1.2, material: 0.6, hardness: 0.51, position: 0.2 });
  // Another instrument chosen for the track leaves no mallet settings behind.
  await device.getByRole('button', { name: 'Swap instrument' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Pad', exact: true }).click();
  await expect.poll(() => (saved().tracks[1] as { mallet?: unknown }).mallet).toBeUndefined();
});

test('a song’s sections are named, gone to, stretched, moved with their music, looped, copied and taken out', async () => {
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  type Clips = { clips: { start: number }[] };
  const locs = () => (saved() as { locators?: { beat: number; name: string }[] }).locators;
  const starts = () => (saved().tracks[0] as unknown as Clips).clips.map((c) => c.start);
  const ruler = shell().getByRole('slider', { name: 'Playhead' });
  const sections = shell().getByRole('group', { name: 'Sections', exact: true });
  // With none marked, the whole song is one.
  await expect(sections.getByRole('button', { name: 'Whole song, 4 bars' })).toBeVisible();
  const bar = (await ruler.boundingBox())!.width / 4;
  await ruler.click({ button: 'right', position: { x: bar * 2 + 2, y: 20 } });
  await shell().getByRole('menu', { name: 'Loop' }).getByRole('menuitem', { name: 'Start a section at 3.1' }).click();
  await expect.poll(locs).toEqual([{ beat: 8, name: '' }]);
  // Double-click names it.
  await sections.getByRole('button', { name: 'Part 2, 2 bars' }).dblclick();
  await sections.getByRole('textbox', { name: 'Section name' }).fill('Chorus');
  await sections.getByRole('textbox', { name: 'Section name' }).press('Enter');
  await expect.poll(locs).toEqual([{ beat: 8, name: 'Chorus' }]);
  const chorus = sections.getByRole('button', { name: /^Chorus,/ });
  // Its first click went there; Previous and Next step from one to the other.
  const tools = shell().getByRole('group', { name: 'Between sections' });
  await expect(ruler).toHaveAttribute('aria-valuenow', '8');
  if (!DESK) await expect(tools.getByRole('button', { name: 'Next section' })).toBeDisabled();
  await sections.getByRole('button', { name: /^Part 1,/ }).click();
  await expect(ruler).toHaveAttribute('aria-valuenow', '0');
  if (DESK) {
    // On the Desk the three are commands, found with Ctrl+K.
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Next section');
    await shell().getByRole('option', { name: /^Next section/ }).first().click();
  } else await tools.getByRole('button', { name: 'Next section' }).click();
  await expect(ruler).toHaveAttribute('aria-valuenow', '8');
  // Its left edge moves where it starts.
  const drag = async (from: number, by: number) => {
    const c = (await chorus.boundingBox())!;
    await shell().mouse.move(c.x + from, c.y + c.height / 2);
    await shell().mouse.down();
    await shell().mouse.move(c.x + from + by, c.y + c.height / 2, { steps: 5 });
    await shell().mouse.up();
  };
  await drag(3, bar);
  await expect.poll(locs).toEqual([{ beat: 12, name: 'Chorus' }]);
  // Dragged to the front, it takes its bar with it: what was first now starts a bar later. One Undo.
  const was = starts();
  await drag(60, -bar * 3);
  await expect.poll(locs).toEqual([{ beat: 0, name: 'Chorus' }, { beat: 4, name: '' }]);
  await expect.poll(() => Math.min(...starts())).toBe(Math.min(...was) + 4);
  await ruler.press('Control+z');
  await expect.poll(locs).toEqual([{ beat: 12, name: 'Chorus' }]);
  expect(starts()).toEqual(was);
  const menu = async (item: string | RegExp) => { await chorus.first().click({ button: 'right' }); await shell().getByRole('menu', { name: 'Chorus' }).getByRole('menuitem', { name: item }).click(); };
  await menu('Loop it');
  await expect(shell().getByRole('img', { name: 'Loop: bar 4' })).toBeVisible();
  await menu('Play it again after itself');
  await expect(sections.getByRole('button', { name: 'Chorus 2, 1 bar' })).toBeVisible();
  await expect.poll(() => (saved() as unknown as { bars: number }).bars).toBe(5);
  await menu('Delete with its music');
  await expect.poll(() => locs()!.map((l) => l.name)).toEqual(['', 'Chorus 2']);
  await sections.getByRole('button', { name: 'Add a section' }).click();
  await shell().getByRole('menuitem', { name: 'Empty, 8 bars' }).click();
  await expect.poll(() => (saved() as unknown as { bars: number }).bars).toBe(12);
});

test('an Electric track is a modeled electric piano: tine or reed, its decay, hardness, bell and drive kept in the song', async () => {
  await start();
  await tracks().getByRole('button', { name: 'Add track' }).click();
  await shell().getByRole('menu', { name: 'Add track' }).getByRole('menuitem', { name: 'Electric' }).click();
  await expect.poll(() => saved().tracks.map((t) => [t.name, (t as { instrument?: string }).instrument])).toEqual([['Keys', 'piano'], ['Electric', 'electric']]);
  const device = await openDevice('Electric');
  const piano = device.locator('.studio-instrument');
  // No oscillators or filter: the piano's own settings (Live 12's Electric).
  await expect(device.getByRole('slider', { name: 'Cutoff and resonance' })).toHaveCount(0);
  await expect(piano.getByRole('slider', { name: 'Decay' })).toHaveAttribute('aria-valuetext', '4.0 s');
  await piano.getByRole('combobox', { name: 'Fork' }).click();
  await shell().getByRole('option', { name: 'Reed' }).click();
  await expect(piano).toContainText('electrostatic pickup');
  await piano.getByRole('slider', { name: 'Drive' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => (saved().tracks[1] as { electric?: unknown }).electric).toEqual({ fork: 'reed', decay: 4, hardness: 0.5, bell: 0.4, drive: 0.36 });
  // Another instrument chosen for the track leaves no piano settings behind.
  await device.getByRole('button', { name: 'Swap instrument' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Lead', exact: true }).click();
  await expect.poll(() => (saved().tracks[1] as { electric?: unknown }).electric).toBeUndefined();
});

test('a Wavetable track is a wavetable synth: two oscillators on their tables, then sub, filter, envelope and modulation, kept in the song', async () => {
  await start();
  await tracks().getByRole('button', { name: 'Add track' }).click();
  await shell().getByRole('menu', { name: 'Add track' }).getByRole('menuitem', { name: 'Wavetable' }).click();
  await expect.poll(() => saved().tracks.map((t) => [t.name, (t as { instrument?: string }).instrument])).toEqual([['Keys', 'piano'], ['Wavetable', 'wavetable']]);
  const device = await openDevice('Wavetable');
  // Its own panel, not the synths' (Live 12's Wavetable).
  await expect(device.getByRole('slider', { name: 'Cutoff and resonance' })).toHaveCount(0);
  const osc1 = device.getByRole('region', { name: 'First wave' }), front = device.locator('.studio-instrument .studio-card-rings');
  await expect(front.getByRole('slider', { name: 'Position' })).toHaveAttribute('aria-valuetext', '50%');
  await osc1.getByRole('combobox', { name: 'Table' }).click();
  await shell().getByRole('option', { name: 'Wave Fold' }).click();
  await front.getByRole('slider', { name: 'Position' }).focus();
  await shell().keyboard.press('ArrowUp');
  const wave = () => (saved().tracks[1] as { wavetable?: Record<string, unknown> }).wavetable;
  await expect.poll(() => wave() && { table1: wave()!.table1, position1: wave()!.position1 }).toEqual({ table1: 'fold', position1: 0.51 });
  const under = device.getByRole('region', { name: 'Under and around it' });
  await front.getByRole('slider', { name: 'Voices' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect(front.getByRole('slider', { name: 'Voices' })).toHaveAttribute('aria-valuetext', '2');
  await expect.poll(() => wave()?.unison).toBe(2);
  await under.getByRole('combobox', { name: 'Sub octave' }).click();
  await shell().getByRole('option', { name: '-2 oct' }).click();
  await expect.poll(() => wave()?.subOctave).toBe(-2);
  await expect(device.getByRole('region', { name: 'What moves by itself' }).getByRole('slider', { name: 'Sway rate' })).toHaveAttribute('aria-valuetext', '0.50 Hz');
  // Another instrument chosen for the track leaves no wavetable settings behind.
  await device.getByRole('button', { name: 'Swap instrument' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Lead', exact: true }).click();
  await expect.poll(wave).toBeUndefined();
});

test('an Analog track is a warm synth: brightness, resonance, drive and drift first, then what it is made of, kept in the song', async () => {
  await start();
  await tracks().getByRole('button', { name: 'Add track' }).click();
  await shell().getByRole('menu', { name: 'Add track' }).getByRole('menuitem', { name: 'Analog' }).click();
  await expect.poll(() => saved().tracks.map((t) => [t.name, (t as { instrument?: string }).instrument])).toEqual([['Keys', 'piano'], ['Analog', 'analog']]);
  const device = await openDevice('Analog');
  const analog = () => (saved().tracks[1] as { analog?: Record<string, unknown> }).analog;
  const character = device.locator('.studio-instrument .studio-card-rings');
  await expect(character.getByRole('slider')).toHaveCount(4);
  await character.getByRole('slider', { name: 'Movement' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => analog()?.drift).toBe(0.36);
  // A pulse has a width; a saw has none to turn.
  const made = device.getByRole('region', { name: 'Two waves' });
  await expect(made.getByRole('slider', { name: 'Pulse width' })).toHaveAttribute('aria-disabled', 'true');
  await device.getByRole('combobox', { name: 'First wave' }).click();
  await shell().getByRole('option', { name: 'Pulse', exact: true }).click();
  await expect(made.getByRole('slider', { name: 'Pulse width' })).not.toHaveAttribute('aria-disabled', 'true');
  await device.getByRole('switch', { name: 'One note at a time' }).click();
  await expect.poll(() => analog()).toMatchObject({ wave1: 'pulse', mono: true });
  // A preset puts a whole sound on it, and its filter can be automated as the other synths' can.
  await device.getByRole('button', { name: /^Analog presets/ }).click();
  await shell().getByRole('dialog', { name: 'Analog presets' }).getByRole('button', { name: 'Squelch' }).click();
  await expect.poll(() => analog()).toMatchObject({ resonance: 0.85, mono: true, wave1: 'saw' });
});

test('an FM track is four operators wired by an algorithm, each with its ratio, level and envelope, kept in the song', async () => {
  await start();
  await tracks().getByRole('button', { name: 'Add track' }).click();
  await shell().getByRole('menu', { name: 'Add track' }).getByRole('menuitem', { name: 'FM' }).click();
  await expect.poll(() => saved().tracks.map((t) => [t.name, (t as { instrument?: string }).instrument])).toEqual([['Keys', 'piano'], ['FM', 'fm']]);
  const device = await openDevice('FM');
  // The algorithm drawn: two pairs, operators 1 and 3 heard.
  const algorithm = device.getByRole('region', { name: 'Algorithm' });
  await expect(algorithm.getByRole('img', { name: 'Algorithm 5: Two pairs' })).toBeVisible();
  await expect(device.getByRole('region', { name: 'Operator 2' })).toContainText('Into 1');
  await expect(device.getByRole('region', { name: 'Operator 3' })).toContainText('Heard');
  await algorithm.getByRole('combobox', { name: 'Algorithm' }).click();
  await shell().getByRole('option', { name: '1 · Stack' }).click();
  type Fm = { algorithm: number; feedback: number; operators: { ratio: number; level: number }[] };
  const fm = () => (saved().tracks[1] as { fm?: Fm }).fm;
  await expect.poll(() => fm()?.algorithm).toBe(1);
  await expect(device.getByRole('region', { name: 'Operator 3' })).toContainText('Into 2');
  await expect(algorithm.getByRole('img', { name: 'Algorithm 1: Stack' })).toBeVisible();
  // Operator 2's ratio up a step: its own, the others as they were.
  const op2 = device.getByRole('region', { name: 'Operator 2' });
  await expect(op2.getByRole('slider', { name: 'Ratio' })).toHaveAttribute('aria-valuetext', '×1');
  await op2.getByRole('slider', { name: 'Level' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => fm()?.operators[1]?.level).toBe(0.46);
  expect(fm()!.operators[0]!.level).toBe(1);
  // A preset puts a whole sound on it.
  await device.getByRole('button', { name: /^FM presets/ }).click();
  await shell().getByRole('dialog', { name: 'FM presets' }).getByRole('button', { name: 'Sine Organ' }).click();
  await expect.poll(() => fm()?.algorithm).toBe(8);
  await expect(device.getByRole('region', { name: 'Operator 4' })).toContainText('Heard');
});

test('a Wavetable takes a sample as its own table: an oscillator reads it at once, and taking it away goes back to the built-in', async () => {
  await start();
  await tracks().getByRole('button', { name: 'Add track' }).click();
  await shell().getByRole('menu', { name: 'Add track' }).getByRole('menuitem', { name: 'Wavetable' }).click();
  const device = await openDevice('Wavetable');
  const own = device.getByRole('region', { name: 'Your table' });
  const slot = own.getByRole('group', { name: 'Table sample' });
  await expect(slot).toContainText('Drop a sound here');
  // A sample from the Library dropped on it.
  const dt = await shell().evaluateHandle(() => { const d = new DataTransfer(); d.setData('application/x-mobius-sample', 'Samples/vox.wav'); return d; });
  await slot.dispatchEvent('dragover', { dataTransfer: dt });
  await slot.dispatchEvent('drop', { dataTransfer: dt });
  const track = () => (saved().tracks[1] ?? {}) as { userTable?: { file: string }; wavetable?: { table1: string; table2: string } };
  await expect.poll(() => track().userTable).toEqual({ file: 'Samples/vox.wav' });
  await expect.poll(() => track().wavetable?.table1).toBe('user');
  await expect(slot).toContainText('vox');
  await expect(device.getByRole('region', { name: 'First wave' }).getByRole('combobox', { name: 'Table' })).toHaveText(/Your sample/);
  // Oscillator 2 can read it too.
  await device.getByRole('region', { name: 'Second wave' }).getByRole('combobox', { name: 'Table' }).click();
  await shell().getByRole('option', { name: 'Your sample' }).click();
  await expect.poll(() => track().wavetable?.table2).toBe('user');
  await slot.getByRole('button', { name: 'Remove' }).click();
  await expect.poll(() => track().userTable).toBeUndefined();
  await expect.poll(() => track().wavetable && [track().wavetable!.table1, track().wavetable!.table2]).toEqual(['basic', 'harmonics']);
});

test('a song takes a time signature: bars, the playhead and the ruler count in it, and 4/4 is written as none', async () => {
  await start();
  await speed();
  const meter = shell().getByRole('group', { name: 'Time signature' });
  await meter.getByRole('spinbutton', { name: 'Beats in a bar' }).fill('3');
  await shell().keyboard.press('Enter');
  await expect.poll(() => (saved() as { signature?: number[] }).signature).toEqual([3, 4]);
  // A bar on is three beats on: the playhead reads bar 2, beat 1.
  const ruler = shell().getByRole('slider', { name: 'Playhead' });
  await ruler.focus();
  await shell().keyboard.press('ArrowRight');
  await expect(ruler).toHaveAttribute('aria-valuenow', '3');
  await expect(shell().getByRole('status', { name: 'Position' })).toHaveText(DESK ? '2.1' : '2 . 1 . 1');
  // The song is four bars of 3/4: twelve beats.
  await expect(ruler).toHaveAttribute('aria-valuemax', '12');
  // 6/8 counts in eighths: half a beat on is the bar's second.
  await speed();
  await meter.getByRole('spinbutton', { name: 'Beats in a bar' }).fill('6');
  await shell().keyboard.press('Enter');
  await meter.getByRole('combobox', { name: 'Beat unit' }).click();
  await shell().getByRole('option', { name: '8', exact: true }).click();
  await expect.poll(() => (saved() as { signature?: number[] }).signature).toEqual([6, 8]);
  await expect(shell().getByRole('status', { name: 'Position' })).toHaveText(DESK ? '2.1' : '2 . 1 . 1');
  // Back to 4/4, the song has no signature written.
  await meter.getByRole('spinbutton', { name: 'Beats in a bar' }).fill('4');
  await shell().keyboard.press('Enter');
  await meter.getByRole('combobox', { name: 'Beat unit' }).click();
  await shell().getByRole('option', { name: '4', exact: true }).click();
  await expect.poll(() => (saved() as { signature?: number[] }).signature).toBeUndefined();
  await expect(ruler).toHaveAttribute('aria-valuemax', '16');
});

test('a melody is written as steps too, a row per note of the key', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start([], 'Bass');
  await shell().getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'Steps' }).click();
  // A minor's notes from the C of the bass's octave: A2 is a row, A#2 is not.
  await expect(shell().getByRole('group', { name: 'A2' })).toBeVisible();
  await expect(shell().getByRole('group', { name: 'A♯2' })).toHaveCount(0);
  await shell().getByRole('group', { name: 'C3' }).getByRole('button', { name: 'C3, step 3', exact: true }).click();
  await expect.poll(() => saved().tracks[1]!.notes.find((n) => n.pitch === 48)).toMatchObject({ start: 0.5 });
  // Another octave shows other rows.
  await shell().getByRole('combobox', { name: 'Range' }).click();
  await shell().getByRole('option', { name: 'C4–C6' }).click();
  await expect(shell().getByRole('group', { name: 'E5' })).toBeVisible();
});

test("a step row ends where its menu says and plays again from its start, against the other rows (Live 13 row lengths)", async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start([], 'Bass');
  await shell().getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'Steps' }).click();
  const row = shell().getByRole('group', { name: 'C3' });
  type Saved = { pitch: number; start: number }[];
  const c3 = () => (saved().tracks[1]!.notes as Saved).filter((n) => n.pitch === 48).map((n) => n.start);
  // Three steps long, from step 3's menu.
  await row.getByRole('button', { name: /^C3, step 3,?/ }).click({ button: 'right' });
  await shell().getByRole('menuitemcheckbox', { name: 'End row here (3 Steps)' }).click();
  await expect.poll(() => (saved().tracks[1] as { stepRows?: Record<string, number> }).stepRows).toEqual({ 48: 3 });
  await expect(row.getByRole('button', { name: /^C3, step 4, repeats step 1$/ })).toBeVisible();
  // A step set plays in every pass of the row: every three sixteenths through the four bars.
  await row.getByRole('button', { name: /^C3, step 1(,|$)/ }).click();
  await expect.poll(() => c3().length).toBe(22);
  expect(c3().slice(0, 4)).toEqual([0, 0.75, 1.5, 2.25]);
  // Set in a repeat, it is set in the row itself.
  await row.getByRole('button', { name: /^C3, step 5, repeats step 2$/ }).click();
  await expect.poll(() => c3().length).toBe(43);
  // The bass's own notes are left as they were.
  expect((saved().tracks[1]!.notes as Saved).filter((n) => n.pitch === 45).map((n) => n.start)).toEqual([0, 4, 8, 12]);
  // Back through the whole clip: the notes stay, and steps are their own again.
  await row.getByRole('button', { name: /^C3, step 1(,|$)/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Play row through clip' }).click();
  await expect.poll(() => (saved().tracks[1] as { stepRows?: unknown }).stepRows).toBeUndefined();
  await expect(row.getByRole('button', { name: /repeats step/ })).toHaveCount(0);
  expect(c3()).toHaveLength(43);
});

test("a step's menu sets its Repeat and Chance (Live 13), and a picked note gets a Chance (Live 12)", async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start([], 'Bass');
  await shell().getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'Steps' }).click();
  const step = shell().getByRole('group', { name: 'C3' }).getByRole('button', { name: /^C3, step 3,?/ });
  await step.click();
  const note = () => (saved().tracks[1]!.notes as ({ pitch: number; chance?: number; repeat?: number })[]).find((n) => n.pitch === 48);
  await expect.poll(note).toMatchObject({ start: 0.5 });
  await step.click({ button: 'right' });
  await shell().getByRole('menuitemcheckbox', { name: 'Repeat 3 Times' }).click();
  await expect.poll(() => note()?.repeat).toBe(3);
  await step.click({ button: 'right' });
  await shell().getByRole('menuitemcheckbox', { name: '50% Chance' }).click();
  await expect.poll(() => note()?.chance).toBe(0.5);
  // The step shows both and reads them out.
  await expect(step).toHaveAccessibleName(/repeat 3, 50% chance/);
  await expect(step).toContainText('×3');
  await expect(step).toContainText('50%');
  // In the piano roll, the picked note's Chance slider.
  await shell().getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'Piano roll' }).click();
  const roll = shell().getByRole('grid', { name: 'Notes of Bass' });
  const n = roll.getByRole('button', { name: /50% chance/ });
  await n.click();
  const slider = shell().getByRole('slider', { name: 'Chance' });
  await slider.focus();
  await shell().keyboard.press('End');
  await expect.poll(() => note()?.chance).toBeUndefined();
  await expect(roll.getByRole('button', { name: /chance/ })).toHaveCount(0);
});

test('draw mode writes a note a grid step long in each step a drag crosses, takes them out from a note, and undoes as one', async () => {
  await start();
  const draw = shell().getByRole('button', { name: 'Draw' });
  await draw.click();
  await expect(draw).toHaveAttribute('aria-pressed', 'true');
  const roll = shell().getByRole('grid', { name: 'Notes of Keys' });
  const box = (await roll.boundingBox())!;
  // Bars 3 and 4, clear of the song's two notes in bar 1.
  const y = box.y + box.height * 0.6;
  const x0 = box.x + box.width * 0.55;
  await shell().mouse.move(x0, y);
  await shell().mouse.down();
  for (let x = x0; x <= x0 + 160; x += 6) await shell().mouse.move(x, y);
  await shell().mouse.up();
  await expect.poll(() => saved().tracks[0]!.notes.length).toBeGreaterThan(6);
  const drawn = saved().tracks[0]!.notes.slice(2);
  // One row, a grid step (1/16) each.
  expect(new Set(drawn.map((n) => n.pitch)).size).toBe(1);
  expect(drawn.every((n) => n.length === 0.25)).toBe(true);
  // From a note, the stroke takes notes out.
  const first = (await roll.locator('.studio-note').filter({ visible: true }).evaluateAll((els, at) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.top <= at && r.bottom >= at).sort((a, b) => a.left - b.left).map((r) => r.left + r.width / 2), y))[0]!;
  await shell().mouse.move(first, y);
  await shell().mouse.down();
  for (let x = first; x <= first + 60; x += 6) await shell().mouse.move(x, y);
  await shell().mouse.up();
  await expect.poll(() => saved().tracks[0]!.notes.length).toBeLessThan(drawn.length + 2);
  // Each stroke is one step back.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().tracks[0]!.notes.length).toBe(drawn.length + 2);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().tracks[0]!.notes.length).toBe(2);
  await shell().keyboard.press('b');
  await expect(draw).toHaveAttribute('aria-pressed', 'false');
});

test('picked notes are cut in two, joined back, and their bars looped, from the keyboard', async () => {
  await start();
  const roll = shell().getByRole('grid', { name: 'Notes of Keys' });
  await roll.focus();
  await shell().keyboard.press('Control+a');
  // The playhead is at the start, outside the notes: each is cut at its middle, into two notes of 2 beats.
  await shell().keyboard.press('Control+e');
  await expect.poll(() => saved().tracks[0]!.notes.map((n) => `${n.pitch}@${n.start}+${n.length}`).sort()).toEqual(['57@0+2', '57@2+2', '60@0+2', '60@2+2']);
  await shell().keyboard.press('Control+j');
  await expect.poll(() => saved().tracks[0]!.notes.map((n) => `${n.pitch}@${n.start}+${n.length}`).sort()).toEqual(['57@0+4', '60@0+4']);
  await shell().keyboard.press('Control+l');
  await expect(shell().getByRole('button', { name: 'Loop', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('the Transform menu arpeggiates a chord and strums it, each undone', async () => {
  await start();
  const transform = async (row: string) => {
    await shell().getByRole('toolbar', { name: 'Notes' }).getByRole('button', { name: 'Transform' }).click();
    await shell().getByRole('menu', { name: 'Transform' }).getByRole('menuitem', { name: new RegExp(`^${row}`) }).first().click();
  };
  const order = () => saved().tracks[0]!.notes.map((n) => n.pitch);
  // With nothing picked it works on every note: the two-note chord becomes one note at a time, low then high.
  await transform('Arpeggiate up');
  await expect.poll(() => order().slice(0, 4)).toEqual([57, 60, 57, 60]);
  expect(new Set(saved().tracks[0]!.notes.map((n) => n.start)).size).toBe(saved().tracks[0]!.notes.length);
  await shell().getByRole('grid', { name: 'Notes of Keys' }).focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().tracks[0]!.notes.map((n) => `${n.pitch}@${n.start}+${n.length}`)).toEqual(['57@0+4', '60@0+4']);
  // Strum puts the upper note a little after the lower, both still ending on beat 4.
  await transform('Strum');
  await expect.poll(() => saved().tracks[0]!.notes.map((n) => [n.pitch, n.start > 0, n.start + n.length])).toEqual([[57, false, 4], [60, true, 4]]);
});

test('Transform settings change the notes as they move: Chop in parts is canceled, a flam is kept', async () => {
  await start();
  const notes = () => saved().tracks[0]!.notes.map((n) => `${n.pitch}@${n.start}+${n.length}`).sort();
  await shell().getByRole('toolbar', { name: 'Notes' }).getByRole('button', { name: 'Transform' }).click();
  await shell().getByRole('menu', { name: 'Transform' }).getByRole('menuitem', { name: /^Transform settings/ }).click();
  const panel = shell().getByRole('region', { name: 'Transform' });
  // Chop by parts: each 4-beat note cut into four, heard straight away.
  await panel.getByRole('combobox', { name: 'Tool' }).click();
  await shell().getByRole('option', { name: 'Chop', exact: true }).click();
  await panel.getByRole('radio', { name: 'Parts' }).click();
  await expect.poll(() => saved().tracks[0]!.notes.length).toBe(8);
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(panel).toBeHidden();
  await expect.poll(notes).toEqual(['57@0+4', '60@0+4']);
  // Ornament: at the start of the song a flam goes on the beat, and Apply keeps it.
  await shell().getByRole('toolbar', { name: 'Notes' }).getByRole('button', { name: 'Transform' }).click();
  await shell().getByRole('menu', { name: 'Transform' }).getByRole('menuitem', { name: /^Transform settings/ }).click();
  await panel.getByRole('combobox', { name: 'Tool' }).click();
  await shell().getByRole('option', { name: 'Ornament', exact: true }).click();
  await expect.poll(() => saved().tracks[0]!.notes.length).toBe(4);
  await panel.getByRole('button', { name: 'Apply' }).click();
  await expect(panel).toBeHidden();
  expect(saved().tracks[0]!.notes.filter((n) => n.start > 0).map((n) => n.pitch).sort()).toEqual([57, 60]);
});

test('Generate writes notes with a generator as its settings move, Cancel puts them back, Apply keeps them', async () => {
  await start();
  const notes = () => saved().tracks[0]!.notes.map((n) => `${n.pitch}@${n.start}+${n.length}`).sort();
  await shell().getByRole('toolbar', { name: 'Notes' }).getByRole('button', { name: 'Generate' }).click();
  const panel = shell().getByRole('region', { name: 'Generate' });
  // Rhythm: hits on the key's root, spread over the clip; the chord already there stays, as nothing of its pitch overlaps it.
  await panel.getByRole('combobox', { name: 'Generator' }).click();
  await shell().getByRole('option', { name: 'Rhythm', exact: true }).click();
  await expect.poll(() => saved().tracks[0]!.notes.length).toBeGreaterThan(2);
  expect(notes()).toEqual(expect.arrayContaining(['57@0+4', '60@0+4']));
  // Cancel puts the two notes back and closes the panel.
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(panel).toBeHidden();
  await expect.poll(notes).toEqual(['57@0+4', '60@0+4']);
  // Euclidean: Apply keeps hits spread evenly over the clip.
  await shell().getByRole('toolbar', { name: 'Notes' }).getByRole('button', { name: 'Generate' }).click();
  await panel.getByRole('combobox', { name: 'Generator' }).click();
  await shell().getByRole('option', { name: 'Euclidean', exact: true }).click();
  await expect.poll(() => saved().tracks[0]!.notes.length).toBeGreaterThan(4);
  const made = saved().tracks[0]!.notes.length;
  await panel.getByRole('button', { name: 'Apply' }).click();
  await expect(panel).toBeHidden();
  expect(saved().tracks[0]!.notes.length).toBe(made);
});

test('the view switch: Alt+1 and Alt+2 pick Session or Arrange, Tab on the page swaps them, and Tap sets the tempo', async () => {
  await start();
  const showing = async (name: 'Session' | 'Arrange') => {
    if (DESK) await expect(barTools(shell()).getByRole('button', { name: 'Play it live', exact: true })).toHaveAttribute('aria-pressed', String(name === 'Session'));
    else await expect(shell().getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name })).toHaveAttribute('aria-checked', 'true');
  };
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Alt+1');
  await showing('Session');
  await shell().keyboard.press('Alt+2');
  await showing('Arrange');
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Tab');
  await showing('Session');
  // Tapping in time sets the tempo, kept in the song.
  await speed();
  const tap = shell().getByRole('button', { name: 'Tap tempo' });
  for (let i = 0; i < 4; i++) { await tap.click(); await shell().waitForTimeout(400); }
  await expect.poll(() => saved().tempo).not.toBe(112);
});

test('the Library finds a sound by words and tags, puts it on the chosen track or adds an effect, and keeps collections', async () => {
  await start();
  const lib = shell().locator('.studio-library');
  await inPlace('All');
  const search = lib.getByRole('searchbox', { name: 'Search the library' });
  // Every word must match; #word matches tags only.
  // Starter clips carry tags too: chords are Keys, arpeggios Pluck.
  await search.fill('keys soft');
  await expect(lib.locator('.studio-library-name')).toHaveText(['Circle Progression', 'Electric Keys', 'Felt Keys', 'Slow Lift']);
  await search.fill('#pluck');
  await expect(lib.locator('.studio-library-name')).toHaveText(['Falling Arp', 'Mallet', 'Pluck', 'Rising Arp']);
  // A sound onto the chosen melodic track replaces its sound (hot-swap), as one Undo step.
  await search.fill('felt');
  await lib.getByRole('option', { name: 'Felt Keys' }).click();
  await shell().keyboard.press('Enter');
  await expect.poll(() => (saved().tracks[0] as { sound?: { cutoff: number } }).sound?.cutoff).toBe(1800);
  expect(saved().tracks.length).toBe(1);
  // An effect is added to the chosen track.
  await search.fill('reverb');
  await lib.getByRole('option', { name: 'Reverb' }).click();
  await shell().keyboard.press('Enter');
  await expect.poll(() => (saved().tracks[0] as { fx?: { kind: string }[] }).fx?.map((f) => f.kind)).toEqual(['reverb']);
  // 3 puts the chosen item in the third collection, which then lists only it.
  await shell().keyboard.press('3');
  await search.fill('');
  if (DESK) await lib.getByRole('button', { name: /^Back to all places/ }).click();
  await lib.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: /\(collection 3\)$/ }).click();
  await expect(lib.locator('.studio-library-name')).toHaveText(['Reverb']);
});

test('the Browser’s Clips put a starter clip in the song’s key after the chosen track’s clips, or on a new track', async () => {
  await start();
  const lib = shell().locator('.studio-library');
  await inPlace('Clips');
  await expect(lib.getByRole('option', { name: /^Four Chords/ })).toBeVisible();
  // Chords go on Keys, after its clip, in A minor: A, E, F, D.
  await lib.getByRole('option', { name: /^Four Chords/ }).click();
  await shell().keyboard.press('Enter');
  type Clips = { clips: { start: number; length: number; name?: string; notes: { pitch: number; start: number }[] }[] };
  await expect.poll(() => (saved().tracks[0] as unknown as Partial<Clips>).clips?.map((c) => c.name ?? '')).toContain('Four Chords');
  const chords = (saved().tracks[0] as unknown as Clips).clips.find((c) => c.name === 'Four Chords')!;
  // Keys's own clip ends at beat 4, so the chords start on bar 2.
  expect(chords.start).toBe(4);
  expect([0, 4, 8, 12].map((bar) => Math.min(...chords.notes.filter((n) => n.start === bar).map((n) => n.pitch)) % 12)).toEqual([9, 4, 5, 2]);
  // A beat can't go on Keys, so it gets a drums track of its own.
  await lib.getByRole('option', { name: /^Backbeat/ }).click();
  await shell().keyboard.press('Enter');
  await expect.poll(() => saved().tracks.map((t) => t.instrument)).toEqual(['piano', 'drums']);
  expect((saved().tracks[1] as unknown as Clips).clips[0]!.start).toBe(0);
  // Each is one Undo.
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().tracks).toHaveLength(1);
});

test('Music’s first page plays a groove rested on, opens it as a song, and begins one from a sound or the keys', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Music');
  await shell().keyboard.press('Enter');
  const grooves = shell().getByRole('group', { name: 'Grooves to start from' });
  // With songs there already the last one opens; the first page is a command away.
  const first = async () => {
    await expect(shell().locator('.studio-row, .studio-add-row').first()).toBeVisible({ timeout: 15_000 });
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Start from a groove');
    await shell().keyboard.press('Enter');
    await expect(grooves).toBeVisible();
  };
  await first();
  await expect(grooves.getByRole('button')).toHaveCount(6);
  const house = grooves.getByRole('button', { name: /^French house/ });
  await house.hover();
  await expect(house).toHaveAttribute('data-playing', 'true');
  // Only one is ever heard, and Space plays from the keyboard.
  const club = grooves.getByRole('button', { name: /^Club/ });
  await club.focus();
  await shell().keyboard.press('Space');
  await expect(club).toHaveAttribute('data-playing', 'true');
  await expect(house).not.toHaveAttribute('data-playing', 'true');
  await club.click();
  await expect(tracks().getByRole('listitem', { name: 'Octave Bounce' })).toBeVisible();
  const read = (name: string) => JSON.parse(fs.readFileSync(path.join(path.dirname(file()), `${name}.json`), 'utf8')) as { tracks: { kind?: string; instrument: string; name: string; clips: { audio?: { file: string } }[] }[] };
  await expect.poll(() => read('Club').tracks.length).toBe(4);

  const ways = shell().getByRole('group', { name: 'Other ways to begin' });
  await first();
  fs.writeFileSync(path.join(userData, 'Rain.wav'), wav(1));
  await shell().locator('.studio-first input[type="file"]').setInputFiles(path.join(userData, 'Rain.wav'));
  await expect(tracks().getByRole('listitem', { name: 'Rain' })).toBeVisible();
  await expect.poll(() => read('Rain').tracks.map((t) => [t.kind, t.clips.length])).toEqual([['audio', 1]]);

  await first();
  await ways.getByRole('button', { name: /^Play it in/ }).click();
  await expect(tracks().getByRole('listitem', { name: 'Piano' })).toBeVisible();
  await expect.poll(() => read('Played tune').tracks.map((t) => t.instrument)).toEqual(['piano']);
});

test('an empty song offers templates that fill eight bars from the starter clips, in its key, as one Undo', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 2, tempo: 120, key: 'E minor', bars: 4, tracks: [] }));
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Music');
  await shell().keyboard.press('Enter');
  await openSong('Night Drive');
  const templates = shell().getByRole('group', { name: 'Start from a template' });
  await expect(templates.getByRole('button')).toHaveText(['Live band', 'Late night beat', 'Club', 'French house', 'Slow and wide']);
  await templates.getByRole('button', { name: 'Live band' }).click();
  await expect(tracks().getByRole('listitem', { name: 'Walking Bass' })).toBeVisible();
  type Saved = { tempo: number; bars: number; tracks: { name: string; clips?: { length: number; notes: { pitch: number }[] }[] }[] };
  await expect.poll(() => (saved() as unknown as Saved).tracks.map((t) => t.name)).toEqual(['Backbeat', 'Walking Bass', 'Four Chords', 'Hook']);
  const song = saved() as unknown as Saved;
  expect([song.tempo, song.bars]).toEqual([108, 8]);
  expect(song.tracks.map((t) => t.clips![0]!.length)).toEqual([32, 32, 32, 32]);
  // The bass walks from E.
  expect(song.tracks[1]!.clips![0]!.notes[0]!.pitch % 12).toBe(4);
  await expect(templates).toHaveCount(0);
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => (saved() as unknown as Saved).tracks).toHaveLength(0);
  await expect(templates).toBeVisible();
  // Your own: the song saved as a template (from the Export menu) is offered to an empty song, and can be deleted.
  await templates.getByRole('button', { name: 'Late night beat' }).click();
  await expect.poll(() => (saved() as unknown as Saved).tracks).toHaveLength(3);
  await shell().getByRole('button', { name: 'Export' }).click();
  await shell().getByRole('menuitem', { name: 'Save song as template' }).click();
  await expect(shell().getByText('Saved “Night Drive” as a template. New songs offer it.')).toBeVisible();
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => (saved() as unknown as Saved).tracks).toHaveLength(0);
  const yours = shell().getByRole('group', { name: 'Your templates' });
  await expect(yours.getByRole('button')).toHaveText(['Night Drive']);
  await yours.getByRole('button', { name: 'Night Drive' }).click();
  await expect.poll(() => (saved() as unknown as Saved).tracks.length).toBe(3);
  expect((saved() as unknown as Saved).tempo).toBe(92);
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => (saved() as unknown as Saved).tracks).toHaveLength(0);
  await yours.getByRole('button', { name: 'Night Drive' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Delete template' }).click();
  await expect(yours).toHaveCount(0);
});

test('the Mixer opens beside the Detail with a strip per track: the fader and Mute change the track in the song', async () => {
  await start();
  await shell().getByRole('button', { name: 'Mixer', exact: true }).click();
  const mixer = shell().getByRole('region', { name: 'Mixer' });
  await expect(mixer.getByRole('slider', { name: 'Keys volume' })).toBeVisible();
  const fader = mixer.getByRole('slider', { name: 'Keys volume' });
  const before = Number(await fader.getAttribute('aria-valuenow'));
  await fader.focus();
  // Page Down takes 6 dB off: about half the gain.
  await shell().keyboard.press('PageDown');
  await expect(fader).toHaveAttribute('aria-valuenow', String(Math.round((before - 6) * 10) / 10));
  await expect.poll(() => saved().tracks.find((t) => t.name === 'Keys')!.volume).toBeLessThan(0.6);
  await mixer.getByRole('button', { name: 'Mute Keys' }).click();
  await expect.poll(() => (saved().tracks[0] as { muted?: boolean }).muted).toBe(true);
});

test('Devices and the Mixer are panels of their own; Browser items and devices drag onto tracks (Live 12, 23.2 and 18.2)', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start();
  let device = await openDevice('Keys');
  await addEffect(device, 'Delay');
  if (DESK) {
    // The foot shows one of them at a time; kept at the side, the effects stand beside the Mixer.
    await device.getByRole('button', { name: 'Keep open at the side' }).click();
    device = shell().locator('[data-panel="device-side"]');
  }
  // The Mixer opens beside the Devices, not as a tab behind them (18.1).
  await shell().getByRole('button', { name: 'Mixer', exact: true }).click();
  await expect(shell().getByRole('region', { name: 'Mixer' })).toBeVisible();
  await expect(device).toBeVisible();
  const fx = (n: number) => (saved().tracks[n] as { fx?: { id: string; kind: string }[] }).fx?.map((e) => e.kind);
  const drag = () => shell().evaluateHandle(() => new DataTransfer());
  // A Browser effect dropped on Bass's title goes on the end of its chain.
  const lib = shell().getByRole('listbox', { name: 'Results' });
  const head = (name: string) => tracks().getByRole('listitem', { name }).locator('.studio-track-head');
  let data = await drag();
  await inPlace('Audio Effects');
  await lib.getByRole('option', { name: /^Reverb/ }).dispatchEvent('dragstart', { dataTransfer: data });
  await head('Bass').dispatchEvent('dragover', { dataTransfer: data });
  await head('Bass').dispatchEvent('drop', { dataTransfer: data });
  await expect.poll(() => fx(1)).toEqual(['reverb']);
  // A device dragged by its title from Keys's Devices onto Bass moves there; with Ctrl it is copied.
  // The drop chose Bass, so its chain shows; Keys's comes back with a double-click on its number.
  await expect(device.getByRole('listitem', { name: 'Reverb' })).toBeVisible();
  await openDevice('Keys');
  data = await drag();
  await device.locator('.ui-device-title', { hasText: 'Delay' }).dispatchEvent('dragstart', { dataTransfer: data });
  await head('Bass').dispatchEvent('drop', { dataTransfer: data });
  await expect.poll(() => fx(1)).toEqual(['reverb', 'delay']);
  expect(fx(0)).toBeUndefined();
  // An instrument dropped after the tracks makes a new track for it.
  data = await drag();
  await inPlace('Instruments');
  await lib.getByRole('option', { name: /^Pad/ }).dispatchEvent('dragstart', { dataTransfer: data });
  await shell().locator('.studio-add-row').dispatchEvent('drop', { dataTransfer: data });
  await expect.poll(() => saved().tracks.map((t) => t.instrument)).toEqual(['piano', 'bass', 'pad']);
  // Each drop is one Undo.
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().tracks).toHaveLength(2);
  // Ctrl+Alt+4 and Ctrl+Alt+3 open the Device and Clip Views (23.1).
  if (DESK) await device.getByRole('button', { name: /^(Hide|Close)/ }).first().click();
  await shell().keyboard.press('Control+Alt+3');
  await expect(shell().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Notes' })).toHaveAttribute('aria-checked', 'true');
  await shell().keyboard.press('Control+Alt+4');
  await expect(shell().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: DESK ? 'Effects' : 'Sound', exact: true })).toHaveAttribute('aria-checked', 'true');
});

test('a return track gets a Send knob on every track, and Main has its own fader (Live\'s Mixer)', async () => {
  await start();
  await shell().getByRole('button', { name: 'Mixer', exact: true }).click();
  const mixer = shell().getByRole('region', { name: 'Mixer' });
  await mixer.getByRole('button', { name: 'Add return' }).click();
  await expect(mixer.getByRole('group', { name: 'A Return' })).toBeVisible();
  await expect.poll(() => (saved() as unknown as { returns?: { id: string }[] }).returns?.length).toBe(1);
  const id = (saved() as unknown as { returns: { id: string }[] }).returns[0]!.id;
  expect(saved().tracks.some((t) => (t as { id: string }).id === id)).toBe(false);
  // Keys' Send to A, turned up, sends to it; Main's fader, pulled down, is kept in the song.
  const send = mixer.getByRole('group', { name: 'Keys sends' }).getByRole('slider', { name: 'Send to A', exact: true });
  await send.focus();
  await shell().keyboard.press('PageUp');
  await expect.poll(() => (saved().tracks.find((t) => t.name === 'Keys') as { sends?: Record<string, number> }).sends?.[id] ?? 0).toBeGreaterThan(0);
  const main = mixer.getByRole('slider', { name: 'Main volume' });
  await main.focus();
  await shell().keyboard.press('PageDown');
  await expect.poll(() => (saved() as unknown as { main?: { volume: number } }).main?.volume ?? 0.8).toBeLessThan(0.5);
});

test('Record plays from the playhead and writes what is played on the computer keyboard into the track, undone as one take', async () => {
  await start();
  // Wide enough that the Computer keyboard button stays in the toolbar rather than the ⋯ menu.
  await resizeWindow(mobius!.app, 1600, 900);
  const rec = shell().getByRole('button', { name: 'Record', exact: true });
  await rec.click();
  await expect(rec).toHaveAttribute('aria-pressed', 'true');
  await expect(shell().getByRole('button', { name: 'Computer keyboard' })).toHaveAttribute('aria-pressed', 'true');
  // A bar of ticks counts in first: the song is not playing yet, then it plays from the playhead.
  await expect(shell().getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 10_000 });
  // A plays C4 and H plays A4, each held a moment, once the playhead has moved off the song's own notes' start.
  await shell().waitForTimeout(400);
  await shell().keyboard.down('a');
  await shell().waitForTimeout(300);
  await shell().keyboard.up('a');
  await shell().keyboard.down('h');
  await shell().waitForTimeout(300);
  await shell().keyboard.up('h');
  await shell().getByRole('button', { name: 'Pause' }).click();
  await expect(rec).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => saved().tracks[0]!.notes.map((n) => n.pitch).sort()).toEqual([57, 60, 60, 69]);
  const played = saved().tracks[0]!.notes.filter((n) => n.length < 4);
  expect(played.every((n) => n.length > 0.1 && n.velocity > 0.7)).toBe(true);
  // The pass is kept as a take lane too, with just what was played, for comping.
  // The notes are saved as they are played, the lane when the pass ends, so a save can come between.
  const takes = () => (saved().tracks[0] as unknown as { takes?: { name: string; clips: SavedClip[] }[] }).takes;
  await expect.poll(() => takes()?.map((k) => k.name)).toEqual(['Take 1']);
  expect(takes()![0]!.clips.flatMap((c) => c.notes.map((n) => n.pitch)).sort()).toEqual([60, 69]);
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().tracks[0]!.notes).toHaveLength(2);
  expect((saved().tracks[0] as unknown as { takes?: unknown[] }).takes).toBeUndefined();
});

test('with the loop on, each time round a MIDI recording goes is its own take lane', async () => {
  // One bar at 240: the loop goes round once a second.
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tempo: 240, bars: 1, tracks: [{ ...SONG.tracks[0], notes: [{ pitch: 40, start: 3.5, length: 0.25, velocity: 0.7 }] }] }));
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  await shell().getByRole('button', { name: 'Loop', exact: true }).click();
  const rec = shell().getByRole('button', { name: 'Record', exact: true });
  await rec.click();
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 10_000 });
  // A in the first pass, H in a later one.
  await shell().waitForTimeout(150);
  await shell().keyboard.down('a');
  await shell().waitForTimeout(100);
  await shell().keyboard.up('a');
  await shell().waitForTimeout(1300);
  await shell().keyboard.down('h');
  await shell().waitForTimeout(100);
  await shell().keyboard.up('h');
  await shell().getByRole('button', { name: 'Pause' }).click();
  await expect(rec).toHaveAttribute('aria-pressed', 'false');
  // Both play in the track (MIDI recording adds), and each pass has its own lane.
  await expect.poll(() => saved().tracks[0]!.notes.map((n) => n.pitch).sort()).toEqual([40, 60, 69]);
  const takes = (saved().tracks[0] as unknown as { takes?: { name: string; clips: SavedClip[] }[] }).takes;
  expect(takes?.map((k) => k.clips.flatMap((c) => c.notes.map((n) => n.pitch)))).toEqual([[60], [69]]);
  expect(takes?.map((k) => k.name)).toEqual(['Take 1', 'Take 2']);
});

test('a MIDI keyboard records into the track too, its wheel, slide and pressure kept as the notes’ own expression (MPE)', async () => {
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  // MIDI messages as the engine hears them from a keyboard: each note of an MPE keyboard on a channel of its own.
  const send = (...bytes: number[]) => shell().evaluate((b) => (window as unknown as { mobius: { music: { keyboardMessage: (b: number[]) => Promise<unknown> } } }).mobius.music.keyboardMessage(b), bytes);
  const rec = shell().getByRole('button', { name: 'Record', exact: true });
  await rec.click();
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 10_000 });
  await shell().waitForTimeout(300);
  // D4 on channel 2 and F4 on channel 3: an MPE keyboard (each channel's wheel reaches 48 semitones).
  await send(0x91, 62, 100);
  await send(0x92, 65, 90);
  await shell().waitForTimeout(150);
  // D4 bends up a quarter of the way (12 semitones) and is pressed harder; F4 slides up.
  await send(0xe1, 0, 80);
  await send(0xd1, 100);
  await send(0xb2, 74, 120);
  await shell().waitForTimeout(250);
  await send(0x81, 62, 0);
  await send(0x82, 65, 0);
  await shell().getByRole('button', { name: 'Pause' }).click();
  await expect(rec).toHaveAttribute('aria-pressed', 'false');
  type Expr = { pitch: number; length: number; bend?: { beat: number; value: number }[]; slide?: { beat: number; value: number }[]; pressure?: { beat: number; value: number }[] };
  const note = (pitch: number) => (saved().tracks[0]!.notes as Expr[]).find((n) => n.pitch === pitch);
  await expect.poll(() => note(62)?.length ?? 0).toBeGreaterThan(0.3);
  const d4 = note(62)!;
  expect(d4.bend![0]).toEqual({ beat: 0, value: 0 });
  expect(d4.bend!.at(-1)!.value).toBe(12);
  expect(d4.bend!.at(-1)!.beat).toBeGreaterThan(0.1);
  expect(d4.pressure!.at(-1)!.value).toBeCloseTo(100 / 127, 2);
  expect(d4.slide).toBeUndefined();
  const f4 = note(65)!;
  expect(f4.slide!.at(-1)!.value).toBeCloseTo(120 / 127, 2);
  expect(f4.bend).toBeUndefined();
  // The expression lane shows D4's bend.
  await openNotes('Keys');
  await shell().getByRole('button', { name: 'Expression', exact: true }).click();
  await shell().getByRole('grid', { name: 'Notes of Keys' }).getByLabel(/^D4 at beat/).click();
  await expect(shell().getByRole('group', { name: 'Expression of D4' })).toBeVisible();
});

test('take lanes: a drag across a take uses that part of it in the track, a take is heard alone, and Alt+Down swaps takes', async () => {
  // Two passes over bars 1 and 2 (beats 0 to 8): Take 1 played C4s, Take 2 D4s; the track plays Take 2.
  const pass = (id: string, pitch: number) => ({ id, start: 0, length: 8, notes: Array.from({ length: 8 }, (_, i) => ({ pitch, start: i, length: 1, velocity: 0.8 })) });
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, version: 2, tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, color: 'blue',
    clips: [{ ...pass('c1', 62), take: 'k2' }], takes: [{ id: 'k1', name: 'Take 1', clips: [pass('c1', 60)] }, { id: 'k2', name: 'Take 2', clips: [pass('c1', 62)] }], takesShown: true }] }));
  await start();
  type Taken = SavedClip & { take?: string };
  const main = () => (saved().tracks[0]!.clips as Taken[]).map((c) => [c.start, c.length, c.take, c.notes[0]?.pitch]);
  const row = tracks().getByRole('listitem', { name: 'Keys' });
  const first = row.getByRole('group', { name: 'Keys: Take 1' });
  await expect(first).toBeVisible();
  await expect(row.getByRole('group', { name: 'Keys: Take 2' })).toBeVisible();
  // Drag across bar 2 of Take 1 (the song is 16 beats long).
  const lane = first.locator('.studio-take-lane');
  const box = (await lane.boundingBox())!;
  const x = (beat: number) => box.x + (beat * box.width) / 16;
  await shell().mouse.move(x(4.2), box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(x(6), box.y + box.height / 2, { steps: 4 });
  await shell().mouse.move(x(7.9), box.y + box.height / 2, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(main).toEqual([[0, 4, 'k2', 62], [4, 4, 'k1', 60]]);
  await expect(row.getByRole('button', { name: /^Keys, bar 2, from Take 1/ })).toBeVisible();
  // A take heard alone, in place of the track's main lane.
  const hear = first.getByRole('button', { name: 'Hear Take 1' });
  await hear.click();
  await expect(hear).toHaveAttribute('aria-pressed', 'true');
  await hear.click();
  await expect(hear).toHaveAttribute('aria-pressed', 'false');
  // Alt+Down on the comped stretch plays the next take there instead.
  await row.getByRole('button', { name: /^Keys, bar 2, from Take 1/ }).focus();
  await shell().keyboard.press('Alt+ArrowDown');
  await expect.poll(main).toEqual([[0, 4, 'k2', 62], [4, 4, 'k2', 62]]);
  // A click on a take's clip uses all of it.
  await shell().mouse.click(x(1), box.y + box.height / 2);
  await expect.poll(main).toEqual([[0, 8, 'k1', 60]]);
  // Renamed, and hidden from the track's menu.
  const name = first.getByRole('textbox', { name: 'Take name' });
  await name.fill('Keeper');
  await name.press('Enter');
  await expect.poll(() => (saved().tracks[0] as unknown as { takes: { name: string }[] }).takes[0]!.name).toBe('Keeper');
  await row.locator('.studio-track-head').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: /^Hide take lanes/ }).click();
  await expect(row.getByRole('group', { name: /^Keys: / })).toHaveCount(0);
  await expect.poll(() => (saved().tracks[0] as unknown as { takesShown?: boolean }).takesShown).toBeUndefined();
});

test('Capture turns what was just played, without recording, into a clip: in Arrange at the playhead, in Session into a slot', async () => {
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  const capture = shell().getByRole('button', { name: 'Capture', exact: true });
  // Nothing played yet on the chosen track: nothing to capture.
  if (DESK) await expect(capture).toHaveCount(0);
  else await expect(capture).toBeDisabled();
  await shell().getByRole('button', { name: 'Computer keyboard' }).click();
  await shell().locator('.studio-page').focus();
  // A plays C4 and H plays A4, a moment apart, with the song stopped.
  await shell().keyboard.down('a');
  await shell().waitForTimeout(200);
  await shell().keyboard.up('a');
  await shell().waitForTimeout(200);
  await shell().keyboard.down('h');
  await shell().waitForTimeout(200);
  await shell().keyboard.up('h');
  await expect(capture).toBeEnabled();
  await capture.click();
  type Clip = { start: number; length: number; notes: { pitch: number; start: number; length: number }[] };
  const clips = () => (saved().tracks[0] as unknown as { clips?: Clip[] }).clips ?? [];
  // Stopped, the first note starts the clip at the playhead's bar; the song's tempo places the rest.
  await expect.poll(() => clips().find((c) => c.start === 0 && c.notes.some((n) => n.pitch === 69))?.notes.map((n) => n.pitch)).toEqual([60, 69]);
  const got = clips().find((c) => c.start === 0)!;
  expect(got.length).toBe(4);
  expect(got.notes[0]!.start).toBe(0);
  expect(got.notes[1]!.start).toBeGreaterThan(0.3);
  // What was captured is used up.
  if (DESK) await expect(capture).toHaveCount(0);
  else await expect(capture).toBeDisabled();
  // A MIDI keyboard's notes are heard too (sent as the engine would send them); in Session the clip goes into a slot.
  await goTo('Session');
  const keyboardNote = (pitch: number, velocity: number) => shell().evaluate(([p, v]) => (window as unknown as { mobius: { music: { keyboardNote: (p: number, v: number) => Promise<unknown> } } }).mobius.music.keyboardNote(p, v), [pitch, velocity] as const);
  await keyboardNote(64, 100);
  await shell().waitForTimeout(150);
  await keyboardNote(64, 0);
  await expect(capture).toBeEnabled();
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Shift+F9');
  await expect.poll(() => (saved().tracks[0] as unknown as { slots?: ({ bars: number; notes: { pitch: number }[] } | null)[] }).slots?.find((c) => c?.notes.some((n) => n.pitch === 64))?.bars).toBe(1);
  // One Undo takes it back.
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => (saved().tracks[0] as unknown as { slots?: ({ notes: { pitch: number }[] } | null)[] }).slots?.some((c) => c?.notes.some((n) => n.pitch === 64)) ?? false).toBe(false);
});

test('the notes editor shows another track’s notes beside the chosen one’s, and a press on one edits that track (multi-clip editing)', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  await shell().getByRole('button', { name: 'Tracks', exact: true }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Bass' }).or(shell().getByRole('menuitem', { name: 'Bass' })).click();
  const roll = shell().getByRole('grid', { name: 'Notes of Keys' });
  const bassNotes = roll.getByRole('button', { name: /^Bass: A2 at beat/ });
  await expect(bassNotes).toHaveCount(4);
  // Focus greys them; N turns it off, so they show in Bass's colour.
  await expect(roll).toHaveAttribute('data-focus', 'true');
  await roll.focus();
  await shell().keyboard.press('n');
  await expect(roll).not.toHaveAttribute('data-focus', 'true');
  // The Keys notes are still the ones edited: their own notes, not Bass's.
  await expect(roll.getByRole('button', { name: /^A3 at beat 1/ })).toHaveCount(1);
  // A press on a Bass note edits Bass; Keys stays in view.
  await bassNotes.first().dispatchEvent('pointerdown');
  const bass = shell().getByRole('grid', { name: 'Notes of Bass' });
  await expect(bass).toBeVisible();
  await expect(bass.getByRole('button', { name: /^Keys: / })).toHaveCount(2);
  const bar = shell().getByRole('group', { name: 'Tracks shown' });
  await expect(bar.getByRole('button', { name: 'Keys', exact: true })).toBeVisible();
  // Its bar goes back to Keys; × stops showing a track.
  await bar.getByRole('button', { name: 'Keys', exact: true }).click();
  await expect(shell().getByRole('grid', { name: 'Notes of Keys' })).toBeVisible();
  await shell().getByRole('group', { name: 'Tracks shown' }).getByRole('button', { name: 'Stop showing Bass' }).click();
  await expect(shell().getByRole('group', { name: 'Tracks shown' })).toHaveCount(0);
});

test('an audio clip fades in and out by its handles, and a double-click takes a fade away (Live 12, 22)', async () => {
  const take = { id: 'a1', start: 0, length: 8, name: 'Take', notes: [], audio: { file: 'Samples/take.wav' } };
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [take] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, bars: 8, tracks: [...SONG.tracks, VOX] }));
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  const clip = tracks().getByRole('listitem', { name: 'Vox' }).getByRole('button', { name: /^Take, .*audio/ });
  await clip.hover();
  const fadeIn = clip.locator('.studio-clip-fade:not([data-out])');
  const fadeOut = clip.locator('.studio-clip-fade[data-out]');
  const drag = async (handle: Locator, by: number) => {
    const box = (await handle.boundingBox())!;
    await shell().mouse.move(box.x + 3, box.y + 3);
    await shell().mouse.down();
    await shell().mouse.move(box.x + 3 + by / 2, box.y + 3, { steps: 4 });
    await shell().mouse.move(box.x + 3 + by, box.y + 3, { steps: 4 });
    await shell().mouse.up();
  };
  const clipBox = (await clip.boundingBox())!;
  const beat = clipBox.width / 8;
  await drag(fadeIn, beat * 2);
  await drag(fadeOut, -beat);
  const fades = () => (saved().tracks[1] as { clips: { fadeIn?: number; fadeOut?: number }[] }).clips[0]!;
  await expect.poll(() => Math.round((fades().fadeIn ?? 0) * 4) / 4).toBe(2);
  await expect.poll(() => Math.round((fades().fadeOut ?? 0) * 4) / 4).toBe(1);
  await expect(clip.locator('.studio-clip-fades polygon')).toHaveCount(2);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'clip-fades.png') });
  await fadeOut.dblclick();
  await expect.poll(() => fades().fadeOut).toBeUndefined();
  expect(Math.round((fades().fadeIn ?? 0) * 4) / 4).toBe(2);
});

test('an audio clip in the Detail panel: Warp, its mode, and a Pitch heard only in a mode that keeps pitch', async () => {
  const take = { id: 'a1', start: 0, length: 4, name: 'Take', notes: [], audio: { file: 'Samples/take.wav' } };
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [take] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, VOX] }));
  await start();
  await tracks().getByRole('listitem', { name: 'Vox' }).getByRole('button', { name: /^Take, .*audio/ }).dblclick();
  const detail = shell().getByRole('group', { name: 'Audio clip Take' });
  await expect(detail).toBeVisible();
  const pitch = detail.getByRole('slider', { name: 'Pitch' });
  // Unwarped, and then in Re-Pitch, its Pitch is not heard, so it can't be set.
  await expect(pitch).toHaveAttribute('aria-disabled', 'true');
  await detail.getByRole('switch', { name: 'Warp' }).click();
  await expect(pitch).toHaveAttribute('aria-disabled', 'true');
  await detail.getByRole('combobox', { name: 'Warp mode' }).click();
  await shell().getByRole('option', { name: 'Complex', exact: true }).click();
  await pitch.focus();
  await shell().keyboard.press('ArrowUp');
  await shell().keyboard.press('ArrowUp');
  const audio = () => ((saved().tracks[1] as { clips: { audio?: unknown }[] }).clips[0]!.audio);
  await expect.poll(audio).toEqual({ file: 'Samples/take.wav', warp: true, mode: 'complex', transpose: 2 });
  // Its clip envelopes offer Transposition (27.2.2).
  await detail.getByRole('combobox', { name: 'Envelope' }).click();
  await expect(shell().getByRole('option', { name: 'Transposition', exact: true })).toBeVisible();
});

test('warp markers in an audio clip’s Detail: a double-click pins a moment of the sound, and it can be moved and taken out', async () => {
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  fs.writeFileSync(path.join(samples, 'tune.wav'), melodyWav([[57, 0.4], [60, 0.3], [64.2, 0.5], [69, 0.4]]));
  const take = { id: 'a1', start: 0, length: 4, name: 'Tune', notes: [], audio: { file: 'Samples/tune.wav', warp: true, mode: 'complex', bpm: 120 } };
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [take] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, VOX] }));
  await start();
  await tracks().getByRole('listitem', { name: 'Vox' }).getByRole('button', { name: /^Tune, .*audio/ }).dblclick();
  const detail = shell().getByRole('group', { name: 'Audio clip Tune' });
  const strip = detail.getByRole('group', { name: 'Warp markers' });
  await expect(strip).toBeVisible({ timeout: 15_000 });
  // (Once the Detail panel has settled to its width.)
  let box = (await strip.boundingBox())!;
  await expect.poll(async () => { const was = box.width; box = (await strip.boundingBox())!; return box.width === was && box.width > 300; }, { intervals: [300] }).toBe(true);
  await strip.dblclick({ position: { x: box.width / 2, y: box.height / 2 } });
  type Audio = { markers?: { beat: number; sample: number }[] };
  const audio = () => (saved().tracks[1] as unknown as { clips: { audio: Audio }[] }).clips[0]!.audio;
  // The first marker also pins the clip's start; each pins the frame playing there now, so nothing moves yet.
  await expect.poll(() => audio().markers?.length).toBe(2);
  const [first, second] = audio().markers!;
  expect(first).toEqual({ beat: 0, sample: 0 });
  expect(second!.beat).toBeCloseTo(2, 0);
  expect(second!.sample).toBeCloseTo(second!.beat * 24_000, -1);
  const marker = strip.getByRole('button', { name: /^Warp marker at / }).nth(1);
  // Dragged, it takes that moment of the sound later, stretching the sound before it (its text not dragged instead).
  const mb = (await marker.boundingBox())!;
  await shell().mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * 0.7, mb.y + mb.height / 2, { steps: 8 });
  await shell().mouse.up();
  await expect.poll(() => audio().markers![1]!.beat).toBeCloseTo(2.8, 1);
  const dragged = audio().markers![1]!.beat;
  await expect(marker).toBeFocused();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => audio().markers![1]!.beat).toBeCloseTo(dragged + 0.25);
  expect(audio().markers![1]!.sample).toBe(second!.sample);
  await shell().keyboard.press('Delete');
  await expect.poll(() => audio().markers?.length).toBe(1);
});

/** A WAV (16-bit mono, 48 kHz) of a sung-like melody: each note (MIDI pitch, seconds) a tone with a few harmonics, a short gap after. */
function melodyWav(notes: [number, number][]): Buffer {
  const rate = 48_000;
  const samples: number[] = [];
  for (const [pitch, secs] of notes) {
    const hz = 440 * 2 ** ((pitch - 69) / 12);
    const n = Math.round(secs * rate);
    for (let i = 0; i < n; i++) {
      const t = i / rate, env = Math.min(1, i / 480, (n - i) / 480);
      samples.push(env * [1, 2, 3].reduce((v, h) => v + Math.sin(2 * Math.PI * hz * h * t) / h, 0) * 0.3);
    }
    for (let i = 0; i < rate * 0.1; i++) samples.push(0);
  }
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.round(v * 32767), 44 + i * 2));
  return b;
}

test('a sung take’s notes play on an instrument: Play on puts them in a MIDI clip on a new track, where the take’s clip is (Convert Melody)', async () => {
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  fs.writeFileSync(path.join(samples, 'tune.wav'), melodyWav([[57, 0.4], [60, 0.3], [64.2, 0.5], [69, 0.4]]));
  const take = { id: 'a1', start: 4, length: 4, name: 'Tune', notes: [], audio: { file: 'Samples/tune.wav' } };
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [take] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, VOX] }));
  await start();
  await tracks().getByRole('listitem', { name: 'Vox' }).getByRole('button', { name: /^Tune, .*audio/ }).dblclick();
  const detail = shell().getByRole('group', { name: 'Audio clip Tune' });
  await detail.getByRole('radio', { name: 'Notes' }).click();
  await expect(detail.getByRole('list', { name: /^Notes found/ })).toHaveAttribute('aria-label', 'Notes found, 4', { timeout: 15_000 });
  await detail.getByRole('button', { name: 'Play on' }).click();
  await shell().getByRole('menuitem', { name: 'Electric' }).click();
  type Made = { name: string; instrument: string; kind?: string; clips: { start: number; length: number; notes: { pitch: number; start: number; length: number }[] }[] };
  const made = () => saved().tracks[2] as unknown as Made | undefined;
  await expect.poll(() => made()?.name).toBe('Vox electric');
  expect(made()!.instrument).toBe('electric');
  expect(made()!.kind).toBeUndefined();
  // A3, C4, E4 and A4, one after another, in a clip where the take's is.
  const clip = made()!.clips[0]!;
  expect([clip.start, clip.length]).toEqual([4, 4]);
  expect(clip.notes.map((n) => n.pitch)).toEqual([57, 60, 64, 69]);
  expect(clip.notes.every((n, i) => i === 0 || n.start >= clip.notes[i - 1]!.start + clip.notes[i - 1]!.length - 0.1)).toBe(true);
  await expect(tracks().getByRole('listitem', { name: 'Vox electric' })).toBeVisible();
});

/** A WAV (16-bit mono, 48 kHz): each part (MIDI pitches sounding together, seconds) as tones with a few harmonics, a short gap after. */
function chordsWav(parts: [number[], number][]): Buffer {
  const rate = 48_000;
  const samples: number[] = [];
  for (const [pitches, secs] of parts) {
    const n = Math.round(secs * rate);
    for (let i = 0; i < n; i++) {
      const t = i / rate, env = Math.min(1, i / 480, (n - i) / 480);
      samples.push(env * pitches.reduce((v, p) => v + [1, 2, 3].reduce((w, h) => w + Math.sin(2 * Math.PI * 440 * 2 ** ((p - 69) / 12) * h * t) / h, 0), 0) * (0.3 / pitches.length));
    }
    for (let i = 0; i < rate * 0.1; i++) samples.push(0);
  }
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.round(v * 32767), 44 + i * 2));
  return b;
}

test('an audio clip\'s notes go on a new MIDI track: Convert Harmony keeps its chords on a piano, Convert Melody one line on a lead (Live 12, ch. 13)', async () => {
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  // An A minor chord for a second, then A4 alone.
  fs.writeFileSync(path.join(samples, 'keys.wav'), chordsWav([[[57, 60, 64], 1], [[69], 0.6]]));
  const take = { id: 'a1', start: 4, length: 4, name: 'Keys take', notes: [], audio: { file: 'Samples/keys.wav' } };
  const KEYS = { id: 't2', name: 'Room', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [take] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, KEYS] }));
  await start();
  type Made = { name: string; instrument: string; kind?: string; clips: { start: number; length: number; notes: { pitch: number; start: number; length: number }[] }[] };
  const clipButton = () => tracks().getByRole('listitem', { name: 'Room' }).getByRole('button', { name: /^Keys take, .*audio/ });
  await clipButton().click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Keys take' }).getByRole('menuitem', { name: 'Convert harmony to new MIDI track' }).click();
  const harmony = () => saved().tracks[2] as unknown as Made | undefined;
  await expect.poll(() => harmony()?.name, { timeout: 30_000 }).toBe('Room piano');
  expect(harmony()!.instrument).toBe('piano');
  expect(harmony()!.kind).toBeUndefined();
  const chord = harmony()!.clips[0]!;
  expect([chord.start, chord.length]).toEqual([4, 4]);
  // The chord's three notes start together on beat 0; A4 alone comes after the second (112 bpm: just under two beats a second).
  expect(chord.notes.filter((n) => n.start < 0.25).map((n) => n.pitch).sort()).toEqual([57, 60, 64]);
  expect(chord.notes.some((n) => n.pitch === 69 && n.start > 1.9)).toBe(true);
  await clipButton().click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Keys take' }).getByRole('menuitem', { name: 'Convert melody to new MIDI track' }).click();
  const melody = () => saved().tracks[2] as unknown as Made | undefined;
  await expect.poll(() => melody()?.name, { timeout: 30_000 }).toBe('Room lead');
  // One note at a time.
  const line = melody()!.clips[0]!.notes;
  expect(line.every((n, i) => i === 0 || n.start >= line[i - 1]!.start + line[i - 1]!.length - 1 / 64)).toBe(true);
  expect(line.at(-1)!.pitch).toBe(69);
  await expect(tracks().getByRole('listitem', { name: 'Room lead' })).toBeVisible();
});

test('an audio clip separates into stems on new audio tracks in a group, the clip itself muted (Live 12, ch. 22)', async () => {
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  fs.writeFileSync(path.join(samples, 'band.wav'), chordsWav([[[45, 57, 64], 1], [[69], 0.6]]));
  // A stand-in for the stem splitter, run by Node: each stem a copy of what it is given, its progress said as demucs.cpp says it.
  const splitter = path.join(userData, 'split.js');
  fs.writeFileSync(splitter, `const fs = require('fs'), path = require('path');
const [input, out] = process.argv.slice(2);
console.log('[THREAD 0] ( 50.000%) half');
for (const s of ['vocals', 'drums', 'bass', 'other']) fs.copyFileSync(input, path.join(out, s + '.wav'));`);
  moreEnv = { MOBIUS_STEMS_PROGRAM: process.execPath, MOBIUS_STEMS_MODEL: splitter };
  const clip = { id: 'a1', start: 4, length: 4, name: 'Band take', notes: [], audio: { file: 'Samples/band.wav' } };
  const BAND = { id: 't2', name: 'Band', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [clip] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BAND] }));
  await start();
  await tracks().getByRole('listitem', { name: 'Band' }).getByRole('button', { name: /^Band take, .*audio/ }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Band take' }).getByRole('menuitem', { name: 'Separate stems to new audio tracks' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Separate stems to new audio tracks' });
  // Others is left out: it is still kept in the Stems folder, only not put on a track.
  await dialog.getByRole('checkbox', { name: 'Others' }).click();
  await dialog.getByRole('button', { name: 'Separate' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  type Made = { name: string; kind?: string; group?: string; color: string; clips: { start: number; length: number; muted?: boolean; audio?: { file: string } }[] };
  const now = () => saved().tracks as unknown as Made[];
  await expect.poll(() => now().map((t) => t.name)).toEqual(['Keys', 'Band', 'Vocals', 'Drums', 'Bass']);
  const vocals = now()[2]!;
  expect([vocals.kind, vocals.color, vocals.clips[0]!.start, vocals.clips[0]!.length]).toEqual(['audio', 'teal', 4, 4]);
  expect(vocals.clips[0]!.audio!.file).toBe('Samples/Processed/Stems/Band take/vocals.wav');
  expect(now()[1]!.clips[0]!.muted).toBe(true);
  const groups = (saved() as unknown as { groups?: { id: string; name: string }[] }).groups ?? [];
  expect(groups.map((g) => g.name)).toEqual(['Band take Stems']);
  expect(now().slice(2).every((t) => t.group === groups[0]!.id)).toBe(true);
  expect(fs.existsSync(path.join(samples, 'Processed', 'Stems', 'Band take', 'other.wav'))).toBe(true);
});

test('Change voice sings an audio clip’s take in the voice of another clip, on a new track under it, the clip itself muted', async () => {
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  fs.writeFileSync(path.join(samples, 'verse.wav'), chordsWav([[[64], 1.5], [[67], 1.5]]));
  fs.writeFileSync(path.join(samples, 'alto.wav'), chordsWav([[[55], 1.5], [[52], 1.5]]));
  // A stand-in for the voice changer, run by Node: the take as it was given, written where it is told.
  const changer = path.join(userData, 'svc.js');
  fs.writeFileSync(changer, `const fs = require('fs');
const a = process.argv.slice(2), at = (k) => a[a.indexOf(k) + 1];
fs.writeFileSync(${JSON.stringify(path.join(userData, 'svc-args.txt'))}, a.join(' '));
fs.copyFileSync(at('--audio'), at('--out'));`);
  moreEnv = { MOBIUS_VOICE_PROGRAM: process.execPath, MOBIUS_VOICE_MODEL: changer };
  const verse = { id: 'a1', start: 0, length: 4, name: 'Verse', notes: [], audio: { file: 'Samples/verse.wav' } };
  const alto = { id: 'a1', start: 4, length: 4, name: 'Alto line', notes: [], audio: { file: 'Samples/alto.wav' } };
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.7, pan: 0, muted: false, solo: false, color: 'teal', clips: [verse] };
  const ALTO = { id: 't3', name: 'Alto', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'pink', clips: [alto] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, VOX, ALTO] }));
  await start();
  await tracks().getByRole('listitem', { name: 'Vox' }).getByRole('button', { name: /^Verse, .*audio/ }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Verse' }).getByRole('menuitem', { name: 'Change voice…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Change voice' });
  await expect(dialog.getByText('What you do with it is your responsibility.')).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: 'Voice to sing in' })).toContainText('Alto: Alto line');
  // A set number of semitones rather than the voice's own range.
  await dialog.getByRole('checkbox', { name: 'Move into that voice’s range' }).click();
  await dialog.getByRole('spinbutton', { name: 'Transpose' }).focus();
  await shell().keyboard.press('ArrowDown');
  await shell().keyboard.press('ArrowDown');
  await dialog.getByRole('button', { name: 'Change voice' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  type Made = { name: string; color: string; volume: number; clips: { start: number; length: number; muted?: boolean; audio?: { file: string } }[] };
  const now = () => saved().tracks as unknown as Made[];
  await expect.poll(() => now().map((t) => t.name)).toEqual(['Keys', 'Vox', 'Vox (Alto)', 'Alto']);
  const made = now()[2]!;
  expect([made.color, made.volume, made.clips[0]!.start, made.clips[0]!.length]).toEqual(['teal', 0.7, 0, 4]);
  expect(made.clips[0]!.audio!.file).toBe('Samples/Processed/Voice/Verse (Alto).wav');
  expect(now()[1]!.clips[0]!.muted).toBe(true);
  const voiceDir = path.join(samples, 'Processed', 'Voice');
  expect(fs.readdirSync(voiceDir)).toEqual(['Verse (Alto).wav']);
  expect(fs.readFileSync(path.join(userData, 'svc-args.txt'), 'utf8')).toContain('pitch_shift=-2');
});

test('Sing sings a MIDI clip’s notes to typed lyrics, on a new audio track under it, the clip itself muted', async () => {
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  const sung = path.join(userData, 'sung.wav');
  fs.writeFileSync(sung, chordsWav([[[64], 1], [[67], 1]]));
  // A stand-in for the singer, run by Node: keeps the score it was given and writes a take where it is told.
  const singer = path.join(userData, 'svs.js');
  fs.writeFileSync(singer, `const fs = require('fs');
const a = process.argv.slice(2), at = (k) => a[a.indexOf(k) + 1];
const target = a.find((x) => x.startsWith('target_metadata_file=')).slice(21);
fs.writeFileSync(${JSON.stringify(path.join(userData, 'svs-target.json'))}, fs.readFileSync(target));
fs.writeFileSync(${JSON.stringify(path.join(userData, 'svs-args.txt'))}, a.join(' '));
fs.copyFileSync(${JSON.stringify(sung)}, at('--out'));`);
  moreEnv = { MOBIUS_VOICE_PROGRAM: process.execPath, MOBIUS_VOICE_MODEL: singer };
  const hook = { id: 'h1', start: 4, length: 4, name: 'Hook', notes: [{ pitch: 64, start: 0, length: 1, velocity: 100 }, { pitch: 67, start: 1, length: 1, velocity: 100 }, { pitch: 69, start: 2, length: 2, velocity: 100 }] };
  const LEAD = { id: 't2', name: 'Lead', instrument: 'piano', volume: 0.7, pan: 0, muted: false, solo: false, color: 'teal', clips: [hook] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, LEAD] }));
  await start();
  await tracks().getByRole('listitem', { name: 'Lead' }).getByRole('button', { name: /^Hook, / }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Hook' }).getByRole('menuitem', { name: 'Sing…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Sing' });
  await expect(dialog.getByText('3 notes, sung to “la” with no words.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Lyrics' }).fill('who says -');
  await expect(dialog.getByText('3 of 3 notes have words.')).toBeVisible();
  const voice = dialog.getByRole('combobox', { name: 'Voice' });
  await expect(voice).toContainText('Example singer');
  // A voice Mobius speaks in can sing too, once Mobius's voice is set up; here it isn't, and it says so.
  await voice.click();
  await shell().getByRole('option', { name: 'Zoe (woman, bubbly, young)' }).click();
  await dialog.getByRole('button', { name: 'Sing', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Singing in this voice needs Mobius’s voice. Set it up in Settings, Voice.');
  await voice.click();
  await shell().getByRole('option', { name: 'Example singer' }).click();
  await dialog.getByRole('button', { name: 'Sing', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  type Made = { name: string; kind?: string; color: string; clips: { start: number; length: number; muted?: boolean; audio?: { file: string } }[] };
  const now = () => saved().tracks as unknown as Made[];
  await expect.poll(() => now().map((t) => t.name)).toEqual(['Keys', 'Lead', 'Hook (Sung)']);
  const made = now()[2]!;
  expect([made.kind, made.color, made.clips[0]!.start, made.clips[0]!.length]).toEqual(['audio', 'teal', 4, 4]);
  expect(made.clips[0]!.audio!.file).toBe('Samples/Processed/Sing/Hook (Sung).wav');
  expect(now()[1]!.clips[0]!.muted).toBe(true);
  expect(fs.readdirSync(path.join(samples, 'Processed', 'Sing'))).toEqual(['Hook (Sung).wav']);
  const score = JSON.parse(fs.readFileSync(path.join(userData, 'svs-target.json'), 'utf8')) as { text: string; note_pitch: string; note_type: string }[];
  expect(score).toHaveLength(1);
  // The first note is at the clip's start, so there is no quiet before it: it is sung on time.
  expect(score[0]!.note_pitch).toBe('64 67 69 0');
  expect(score[0]!.note_type).toBe('2 2 3 1');
  expect(score[0]!.text).toBe('who says says <SP>');
  expect(fs.readFileSync(path.join(userData, 'svs-args.txt'), 'utf8')).toContain('control=score');
});

test('a sung clip has a Singer card: a few words are tried again and kept, then someone else sings it all', async () => {
  const samples = path.join(path.dirname(file()), 'Samples', 'Processed', 'Sing');
  fs.mkdirSync(samples, { recursive: true });
  const take = path.join(samples, 'Hook (Example).wav');
  fs.writeFileSync(take, chordsWav([[[64], 1], [[67], 1], [[69], 2]]));
  // A stand-in for the singer: keeps what it was asked, and sings everything on one note.
  const flat = path.join(userData, 'flat.wav');
  fs.writeFileSync(flat, chordsWav([[[62], 4]]));
  const singer = path.join(userData, 'svs-again.js');
  fs.writeFileSync(singer, `const fs = require('fs');
const a = process.argv.slice(2), at = (k) => a[a.indexOf(k) + 1];
fs.writeFileSync(${JSON.stringify(path.join(userData, 'again.json'))}, fs.readFileSync(a.find((x) => x.startsWith('target_metadata_file=')).slice(21)));
fs.writeFileSync(${JSON.stringify(path.join(userData, 'again.txt'))}, a.join(' '));
fs.copyFileSync(${JSON.stringify(flat)}, at('--out'));`);
  moreEnv = { MOBIUS_VOICE_PROGRAM: process.execPath, MOBIUS_VOICE_MODEL: singer };
  const notes = [{ start: 0, length: 1, pitch: 64, word: 'who' }, { start: 1, length: 1, pitch: 67, word: 'says' }, { start: 2, length: 2, pitch: 69, word: 'pretty' }];
  const first = 'Samples/Processed/Sing/Hook (Example).wav';
  const VOCAL = { id: 't2', name: 'Hook (Example)', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'amber', clips: [{ id: 'v1', start: 0, length: 8, name: 'Hook (Example)', notes: [], audio: { file: first }, sung: { file: first, name: 'Example', seed: 42, notes } }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tempo: 120, tracks: [...SONG.tracks, VOCAL] }));
  await start();
  await tracks().getByRole('listitem', { name: 'Hook (Example)' }).getByRole('button', { name: /^Hook \(Example\), / }).dblclick();
  await shell().getByRole('radio', { name: DESK ? 'Effects' : 'Sound', exact: true }).click();
  const card = shell().getByRole('region', { name: 'Singer', exact: true });
  await expect(card.getByRole('radio', { name: 'Example, comes with singing' })).toBeChecked();
  await expect(card.getByText('The line is what Example sang')).toBeVisible();
  await card.getByRole('button', { name: 'says' }).click();
  await expect(card.getByText('Only the chosen words are sung again. The rest stays as it was.')).toBeVisible();
  await card.getByRole('button', { name: 'Try again' }).click();
  const second = card.getByRole('radio', { name: 'Second try: use and hear it' });
  await expect(second).toBeChecked({ timeout: 30_000 });
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'music-singer-again.png') }); }
  // Only the word and the ones either side are sung.
  const asked = JSON.parse(fs.readFileSync(path.join(userData, 'again.json'), 'utf8')) as { text: string }[];
  expect(asked.map((p) => p.text).join(' ')).toContain('who says pretty');
  expect(fs.readFileSync(path.join(userData, 'again.txt'), 'utf8')).toContain('control=score');
  type Clip = { name: string; audio: { file: string }; sung: { file: string; name: string; voice?: string } };
  const clip = () => (saved().tracks[1] as unknown as { clips: Clip[] }).clips[0]!;
  await expect.poll(() => clip().audio.file).not.toBe(first);
  const tried = clip().audio.file;
  // Back to how it was, then the try again, and kept.
  await card.getByRole('radio', { name: 'As it was: use and hear it' }).click();
  await expect.poll(() => clip().audio.file).toBe(first);
  await second.click();
  await expect.poll(() => clip().audio.file).toBe(tried);
  expect(clip().sung.file).toBe(tried);
  await card.getByRole('button', { name: 'Keep' }).click();
  // Along a line drawn over a word, the singer follows the line.
  await card.getByRole('button', { name: 'pretty' }).click();
  await card.getByRole('button', { name: 'Draw the line' }).click();
  const plot = (await card.locator('.singer-plot').boundingBox())!;
  await shell().mouse.move(plot.x + plot.width * 0.55, plot.y + plot.height * 0.6);
  await shell().mouse.down();
  await shell().mouse.move(plot.x + plot.width * 0.9, plot.y + plot.height * 0.3, { steps: 8 });
  await shell().mouse.up();
  await card.getByRole('button', { name: 'Sing the line' }).click();
  await expect(card.getByRole('radio', { name: 'Second try, to your line: use and hear it' })).toBeChecked({ timeout: 30_000 });
  expect(fs.readFileSync(path.join(userData, 'again.txt'), 'utf8')).toContain('control=melody');
  await card.getByRole('button', { name: 'Keep' }).click();
  // Someone else: Zoe needs Mobius's voice, which isn't set up here, and the card says so.
  await card.getByRole('radio', { name: 'Zoe, bright' }).click();
  await expect(card.getByText(/^Sings best from /)).toBeVisible();
  await card.getByRole('button', { name: 'Sing it as Zoe' }).click();
  await expect(card.getByRole('alert')).toHaveText('Singing in this voice needs Mobius’s voice. Set it up in Settings, Voice.');
  // A blend of two singers joins the row under its own name.
  await card.getByRole('button', { name: 'New singer' }).click();
  const maker = shell().getByRole('dialog', { name: 'New singer' });
  await maker.getByRole('radio', { name: 'A blend' }).click();
  await expect(maker.getByText('Mostly Zoe')).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'music-new-singer.png') }); }
  await maker.getByRole('button', { name: 'Keep this singer' }).click();
  await expect(card.getByRole('radio', { name: 'Zoe and Victor, made by you' })).toBeChecked();
  // The same singer with other words.
  await card.getByRole('radio', { name: 'Example, comes with singing' }).click();
  await card.getByRole('button', { name: 'Write words' }).click();
  await card.getByRole('textbox', { name: 'Words' }).fill('who - knows');
  await expect(card.getByText('3 of 3 notes have words')).toBeVisible();
  const before = clip().audio.file;
  await card.getByRole('button', { name: 'Sing it again' }).click();
  await expect.poll(() => clip().audio.file, { timeout: 30_000 }).not.toBe(before);
  await expect(card.getByRole('button', { name: 'knows' })).toBeVisible();
});

test('words are typed onto notes one by one with Tab, kept in the song, and Sing starts from them', async () => {
  const hook = { id: 'h1', start: 0, length: 4, notes: [{ pitch: 64, start: 0, length: 1, velocity: 0.8 }, { pitch: 67, start: 1, length: 1, velocity: 0.8 }, { pitch: 69, start: 2, length: 2, velocity: 0.8 }] };
  const LEAD = { id: 't2', name: 'Lead', instrument: 'piano', volume: 0.7, pan: 0, muted: false, solo: false, color: 'teal', clips: [hook] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, LEAD] }));
  await start([], 'Lead');
  const roll = shell().getByRole('grid', { name: 'Notes of Lead' });
  await roll.getByLabel('E4 at beat 1, 1 beats').click({ position: { x: 10, y: 4 } });
  const word = shell().getByRole('textbox', { name: 'Word' });
  await word.fill('who');
  await shell().keyboard.press('Tab');
  await expect(word).toBeFocused();
  await expect(word).toHaveValue('');
  await shell().keyboard.type('says');
  await shell().keyboard.press('Enter');
  await expect(roll.getByLabel('E4 at beat 1, 1 beats, sung “who”')).toBeVisible();
  await expect(roll.getByLabel('G4 at beat 2, 1 beats, sung “says”')).toBeVisible();
  type Sung = { clips: { notes: { word?: string }[] }[] };
  await expect.poll(() => (saved().tracks[1] as unknown as Sung).clips[0]!.notes.map((n) => n.word ?? '')).toEqual(['who', 'says', '']);
  await tracks().getByRole('listitem', { name: 'Lead' }).getByRole('button', { name: /^Lead, / }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Sing…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Sing' });
  await expect(dialog.getByRole('textbox', { name: 'Lyrics' })).toHaveValue('who says');
  await expect(dialog.getByText('2 of 3 notes have words; the rest hold the last word.')).toBeVisible();
});

test('a voice layer makes a harmony from one take: a copy of the clip on a track of its own, each note moved a third up the song’s scale', async () => {
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  // A3, C4, E4 a little sharp, then A4, in A minor.
  fs.writeFileSync(path.join(samples, 'tune.wav'), melodyWav([[57, 0.4], [60, 0.3], [64.2, 0.5], [69, 0.4]]));
  const take = { id: 'a1', start: 0, length: 4, name: 'Tune', notes: [], audio: { file: 'Samples/tune.wav' } };
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [take] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, VOX] }));
  await start();
  await tracks().getByRole('listitem', { name: 'Vox' }).getByRole('button', { name: /^Tune, .*audio/ }).dblclick();
  const detail = shell().getByRole('group', { name: 'Audio clip Tune' });
  await detail.getByRole('radio', { name: 'Notes' }).click();
  await expect(detail.getByRole('list', { name: /^Notes found/ })).toHaveAttribute('aria-label', 'Notes found, 4', { timeout: 15_000 });
  await detail.getByRole('button', { name: 'Voice layer' }).click();
  await shell().getByRole('menuitem', { name: /^Third above/ }).click();
  type Layer = { name: string; volume: number; clips: { audio: { file: string; tune?: { shift: number }[] } }[] };
  const layer = () => saved().tracks[2] as unknown as Layer | undefined;
  await expect.poll(() => layer()?.name).toBe('Vox third above');
  // C4, E4, G4 and C5 over the take: each note to the scale's note two up from where it was sung.
  expect(layer()!.clips[0]!.audio.tune!.map((u) => Math.round(u.shift))).toEqual([3, 4, 3, 3]);
  expect(layer()!.clips[0]!.audio.file).toBe('Samples/tune.wav');
  expect(layer()!.volume).toBe(0.56);
  // The take itself is left as it was sung.
  expect((saved().tracks[1] as unknown as Layer).clips[0]!.audio.tune).toBeUndefined();
  await expect(tracks().getByRole('listitem', { name: 'Vox third above' })).toBeVisible();
});

test('an audio clip shows the notes in it, each moved in pitch, time or formant, corrected (in key too), or put back (pitch editor)', async () => {
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  // A3, C4, E4 a little sharp, then A4: 2 s at 112 bpm is under 4 beats.
  fs.writeFileSync(path.join(samples, 'tune.wav'), melodyWav([[57, 0.4], [60, 0.3], [64.2, 0.5], [69, 0.4]]));
  const take = { id: 'a1', start: 0, length: 4, name: 'Tune', notes: [], audio: { file: 'Samples/tune.wav' } };
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [take] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, VOX] }));
  await start();
  await tracks().getByRole('listitem', { name: 'Vox' }).getByRole('button', { name: /^Tune, .*audio/ }).dblclick();
  const detail = shell().getByRole('group', { name: 'Audio clip Tune' });
  await detail.getByRole('radio', { name: 'Notes' }).click();
  const found = detail.getByRole('list', { name: /^Notes found/ });
  await expect(found).toHaveAttribute('aria-label', 'Notes found, 4', { timeout: 15_000 });
  await expect(found.getByRole('listitem')).toHaveCount(4);
  const names = await found.getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!.split(',')[0]));
  // Each on its note, the E4 sung about 20 cents sharp.
  expect(names.map((n) => (n ?? '').split(' ')[0]!)).toEqual(['A3', 'C4', 'E4', 'A4']);
  expect(names[2]).toMatch(/^E4 \+(1\d|2\d) cents$/);
  // Higher notes sit higher; the pitch line is drawn.
  const blobs = found.locator('.studio-pitch-blob');
  const tops = await blobs.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  expect(tops[0]!).toBeGreaterThan(tops[1]!);
  expect(tops[2]!).toBeGreaterThan(tops[3]!);
  await expect(detail.locator('.studio-pitch-line path')).toHaveAttribute('d', /^M.+L/);
  // Moving notes: the arrow keys move a chosen one a semitone, Enter puts it right on its note, Delete puts it back.
  const tune = () => ((saved().tracks[1] as unknown as { clips: { audio: { tune?: { start: number; shift: number }[] } }[] }).clips[0]!.audio.tune);
  await blobs.nth(2).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => tune()?.map((u) => u.shift)).toEqual([1]);
  await expect(blobs.nth(2)).toHaveAttribute('aria-label', /^F4 \+\d+ cents, .*moved \+1 semitones/);
  await shell().keyboard.press('Enter');
  await expect.poll(() => tune()![0]!.shift).toBeLessThan(1);
  await expect(blobs.nth(2)).toHaveAttribute('aria-label', /^F4, /);
  await shell().keyboard.press('Delete');
  await expect.poll(tune).toBeUndefined();
  // Dragged up two rows, the first note moves up a whole tone; Correct pitch puts every note right on its own. (On a
  // scaled screen the lowest note can sit partly below the panel's fold, where a press lands on the panel instead.)
  await blobs.nth(0).scrollIntoViewIfNeeded();
  const box = (await blobs.nth(0).boundingBox())!;
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2 - box.height * 2.1, { steps: 6 });
  await shell().mouse.up();
  await expect.poll(() => tune()?.map((u) => u.shift)).toEqual([2]);
  await detail.getByRole('button', { name: 'Correct pitch' }).click();
  // (A note already on its note to the cent stays as it is.)
  await expect.poll(() => tune()?.length).toBeGreaterThanOrEqual(2);
  await expect(blobs.nth(0)).toHaveAttribute('aria-label', /^B3, /);
  await expect(blobs.nth(2)).toHaveAttribute('aria-label', /^E4, .*moved −0\.\d+ semitones/);
  // A chosen note's drift: from as sung to held steady, kept with its move; Delete puts it all back.
  await blobs.nth(1).focus();
  const drift = detail.getByRole('slider', { name: 'Drift of C4' });
  await expect(drift).toHaveValue('100');
  await expect(drift).toHaveAttribute('aria-valuetext', 'As sung');
  await drift.focus();
  await shell().keyboard.press('Home');
  const second = () => tune()?.find((u) => u.start > 0.4 && u.start < 0.6) as { shift: number; drift?: number } | undefined;
  await expect.poll(() => second()?.drift).toBe(1);
  await blobs.nth(1).focus();
  await shell().keyboard.press('Delete');
  await expect.poll(second).toBeUndefined();
  // In time: Right moves a chosen note on to the next sixteenth (here 134 ms apart at 112 bpm), Alt+Left back 10 ms,
  // Quantize time puts every note on its nearest sixteenth; Delete puts it back.
  const timed = () => second() as { time?: number } | undefined;
  await blobs.nth(1).focus();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => timed()?.time ?? 0).toBeGreaterThan(0.01);
  const late = timed()!.time!;
  await expect(blobs.nth(1)).toHaveAttribute('aria-label', /^C4, .* ms later/);
  const before = (await blobs.nth(1).boundingBox())!.x;
  await shell().keyboard.press('Alt+ArrowLeft');
  await expect.poll(() => timed()?.time).toBeCloseTo(late - 0.01, 3);
  expect((await blobs.nth(1).boundingBox())!.x).toBeLessThan(before);
  await detail.getByRole('button', { name: 'Quantize time' }).click();
  await expect.poll(() => (tune() as { start: number; time?: number }[] | undefined)?.filter((u) => u.time).length ?? 0).toBeGreaterThanOrEqual(2);
  for (const u of tune() as { start: number; time?: number }[]) {
    const step = 60 / 112 / 4;
    const at = (u.start + (u.time ?? 0)) / step;
    expect(Math.abs(at - Math.round(at)), JSON.stringify(u)).toBeLessThan(0.02);
  }
  await blobs.nth(1).focus();
  await shell().keyboard.press('Delete');
  await expect.poll(second).toBeUndefined();
  // Its formants: up to +12 semitones with End, and back with Delete.
  await blobs.nth(1).focus();
  const formant = detail.getByRole('slider', { name: 'Formant of C4' });
  await expect(formant).toHaveAttribute('aria-valuetext', 'As sung');
  await formant.focus();
  await shell().keyboard.press('End');
  await expect.poll(() => (second() as { formant?: number } | undefined)?.formant).toBe(12);
  await blobs.nth(1).focus();
  await shell().keyboard.press('Delete');
  await expect.poll(second).toBeUndefined();
  // In key (the song is in A minor): the rows out of the key are shaded, and up from E4 is F4, right on it.
  const inKey = detail.getByRole('switch', { name: 'In A minor' });
  await inKey.click();
  await expect(detail.locator('.studio-pitch-row[data-off]').first()).toBeAttached();
  await blobs.nth(2).focus();
  await shell().keyboard.press('ArrowUp');
  await expect(blobs.nth(2)).toHaveAttribute('aria-label', /^F4, /);
  await shell().keyboard.press('ArrowUp');
  await expect(blobs.nth(2)).toHaveAttribute('aria-label', /^G4, /);
  await inKey.click();
  await expect(detail.locator('.studio-pitch-row[data-off]')).toHaveCount(0);
  // Back to the waveform.
  await detail.getByRole('radio', { name: 'Wave' }).click();
  await expect(found).toHaveCount(0);
});

test('an audio track arms with its Arm button, not by being chosen, and Record asks for it first', async () => {
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', notes: [], clips: [] };
  const GTR = { ...VOX, id: 't3', name: 'Gtr', color: 'pink', input: 2 };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, VOX, GTR] }));
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  const vox = tracks().getByRole('listitem', { name: 'Vox' });
  await vox.locator('.studio-lane').click({ position: { x: 4, y: 4 } });
  const arm = vox.getByRole('button', { name: 'Arm Vox' });
  await expect(arm).toHaveAttribute('aria-pressed', 'false');
  // Chosen but not armed: Record says to arm it and doesn't start.
  const rec = shell().getByRole('button', { name: 'Record', exact: true });
  await rec.click();
  await expect(shell().getByText('Arm Vox to record its input.')).toBeVisible();
  await expect(rec).toHaveAttribute('aria-pressed', 'false');
  await arm.click();
  await expect(arm).toHaveAttribute('aria-pressed', 'true');
  // Ctrl+click arms another beside it, so both record (Live 12, 19.1); each says what it hears, or that it hears nothing.
  const gtr = tracks().getByRole('listitem', { name: 'Gtr' });
  const armGtr = gtr.getByRole('button', { name: 'Arm Gtr' });
  await armGtr.click({ modifiers: ['Control'] });
  await expect(armGtr).toHaveAttribute('aria-pressed', 'true');
  await expect(arm).toHaveAttribute('aria-pressed', 'true');
  await expect(vox.locator('.studio-track-input')).toBeVisible();
  await expect(gtr.locator('.studio-track-input')).toBeVisible();
  // A plain click arms one alone, as Live's Exclusive Arm does.
  await armGtr.click();
  await expect(armGtr).toHaveAttribute('aria-pressed', 'false');
  await expect(arm).toHaveAttribute('aria-pressed', 'true');
  await armGtr.click();
  await expect(armGtr).toHaveAttribute('aria-pressed', 'true');
  await expect(arm).toHaveAttribute('aria-pressed', 'false');
  await expect(vox.locator('.studio-track-input')).toHaveCount(0);
  await armGtr.click();
  await expect(armGtr).toHaveAttribute('aria-pressed', 'false');
  // A MIDI track has no Arm button: choosing it arms it.
  await expect(tracks().getByRole('listitem', { name: 'Keys' }).getByRole('button', { name: 'Arm Keys' })).toHaveCount(0);
});

test('an audio track can record another track: Audio from names it, kept in the song', async () => {
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', notes: [], clips: [] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, VOX] }));
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  const vox = tracks().getByRole('listitem', { name: 'Vox' });
  await vox.getByRole('button', { name: 'Arm Vox' }).click();
  const chip = vox.locator('.studio-track-input');
  await chip.click();
  await shell().getByRole('menuitemcheckbox', { name: 'Keys' }).click();
  const vox2 = () => saved().tracks.find((t) => t.id === 't2') as { audioFrom?: string; resample?: boolean } | undefined;
  await expect.poll(() => vox2()?.audioFrom).toBe('t1');
  await expect(chip).toHaveText('From Keys');
  // Resampling and an input each take its place.
  await chip.click();
  await shell().getByRole('menuitemcheckbox', { name: /^Resampling/ }).click();
  await expect.poll(() => [vox2()?.resample, vox2()?.audioFrom]).toEqual([true, undefined]);
  await expect(chip).toHaveText('Resampling');
  await chip.click();
  await shell().getByRole('menuitemcheckbox', { name: /^Input/ }).first().click();
  await expect.poll(() => [vox2()?.resample, vox2()?.audioFrom]).toEqual([undefined, undefined]);
});

test('an audio track’s Monitor is chosen from its menu: In or Off shows on its header, Auto shows nothing', async () => {
  const VOX = { id: 't2', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', notes: [], clips: [] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, VOX] }));
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  const vox = tracks().getByRole('listitem', { name: 'Vox' });
  const vox2 = () => saved().tracks.find((t) => t.id === 't2') as { monitor?: string } | undefined;
  const badge = vox.locator('.studio-track-monitor');
  await expect(badge).toHaveCount(0);
  // From the track's menu, unarmed: In hears its input armed or not.
  await vox.locator('.studio-track-head').click({ button: 'right', position: { x: 30, y: 8 } });
  await expect(shell().getByRole('menuitemcheckbox', { name: 'Monitor Auto' })).toHaveAttribute('aria-checked', 'true');
  await shell().getByRole('menuitemcheckbox', { name: 'Monitor In' }).click();
  await expect.poll(() => vox2()?.monitor).toBe('in');
  await expect(badge).toHaveText('In');
  // From its Audio from menu once armed: Off.
  await vox.getByRole('button', { name: 'Arm Vox' }).click();
  await vox.locator('.studio-track-input').click();
  await shell().getByRole('menuitemcheckbox', { name: 'Monitor Off' }).click();
  await expect.poll(() => vox2()?.monitor).toBe('off');
  await expect(badge).toHaveText('Off');
  // Back to Auto, which the song leaves out.
  await vox.locator('.studio-track-head').click({ button: 'right', position: { x: 30, y: 8 } });
  await shell().getByRole('menuitemcheckbox', { name: 'Monitor Auto' }).click();
  await expect.poll(() => vox2() && 'monitor' in vox2()!).toBe(false);
  await expect(badge).toHaveCount(0);
  // A MIDI track has no Monitor.
  await tracks().getByRole('listitem', { name: 'Keys' }).locator('.studio-track-head').click({ button: 'right', position: { x: 30, y: 8 } });
  await expect(shell().getByRole('menuitemcheckbox', { name: 'Monitor In' })).toHaveCount(0);
  await shell().keyboard.press('Escape');
});

test('the song tempo changes along a line on Main: the playhead reads it, and Clear takes it away', async () => {
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  type Main = { main?: { auto?: { tempo?: { beat: number; value: number }[] } } };
  const line = () => (saved() as Main).main?.auto?.tempo;
  await goTo('Arrange');
  await shell().getByRole('button', { name: 'Automation' }).click();
  const lane = tracks().getByRole('listitem', { name: 'Main' }).getByRole('group', { name: 'Song tempo automation' });
  await expect(lane).toBeVisible();
  // Two points: slow at the start, fast at the end (the lane runs 30 to 300 bpm).
  const plot = lane.locator('.ui-lane-plot');
  const box = (await plot.boundingBox())!;
  await plot.click({ position: { x: 2, y: box.height * 0.85 } });
  await expect.poll(() => line()?.length).toBe(1);
  await plot.click({ position: { x: box.width - 2, y: box.height * 0.2 } });
  await expect.poll(() => line()?.length).toBe(2);
  const [a, b] = line()!;
  expect(a!.value).toBeLessThan(b!.value);
  expect(a!.value).toBeGreaterThanOrEqual(30);
  expect(b!.value).toBeLessThanOrEqual(300);
  // The tempo readout follows the line where the playhead is: the first point's tempo at the start.
  await speed();
  const tempo = shell().getByRole('spinbutton', { name: 'Tempo' });
  await expect(tempo).toHaveValue(String(Math.round(a!.value)));
  await expect(tempo).toHaveAttribute('readonly', '');
  // Clear takes the line away and the song's own tempo is back.
  await tracks().getByRole('listitem', { name: 'Main' }).getByRole('button', { name: 'Clear' }).click();
  await expect.poll(line).toBeUndefined();
  await speed();
  await expect(tempo).toHaveValue('112');
});

test('Group tracks puts tracks in a group with its own mute, fold and Mixer strip; Ungroup and Delete undo it (Live 12, 18.3)', async () => {
  await start();
  type Saved = { groups?: { id: string; name: string; muted?: boolean; folded?: boolean; volume: number }[]; tracks: { name: string; group?: string }[] };
  const song = () => saved() as unknown as Saved;
  await addTrack('Bass');
  await expect.poll(() => song().tracks.length).toBe(2);
  // Keys, then Ctrl+click Bass: both chosen, and Ctrl+G groups them.
  await tracks().getByRole('listitem', { name: 'Keys' }).locator('.studio-track-no').click();
  await tracks().getByRole('listitem', { name: 'Bass' }).locator('.studio-track-no').click({ modifiers: ['Control'] });
  await shell().keyboard.press('Control+g');
  await expect.poll(() => song().groups?.map((g) => g.name)).toEqual(['Group']);
  const id = song().groups![0]!.id;
  expect(song().tracks.map((t) => t.group)).toEqual([id, id]);
  const group = tracks().getByRole('listitem', { name: 'Group group' });
  await expect(group).toContainText('2 tracks');
  // The overview in its lane shows where the tracks' clips are.
  await expect(group.locator('.studio-group-clip').first()).toBeVisible();
  // Its mute mutes everything in it: the tracks read as not heard.
  await group.getByRole('button', { name: 'Mute Group' }).click();
  await expect.poll(() => song().groups![0]!.muted).toBe(true);
  await expect(tracks().getByRole('listitem', { name: 'Keys' })).toHaveAttribute('data-muted', 'true');
  await group.getByRole('button', { name: 'Mute Group' }).click();
  await expect.poll(() => song().groups![0]!.muted).toBeUndefined();
  // Fold hides its tracks, Unfold shows them again.
  await group.getByRole('button', { name: 'Fold group' }).click();
  await expect(tracks().getByRole('listitem', { name: 'Keys' })).toHaveCount(0);
  await expect.poll(() => song().groups![0]!.folded).toBe(true);
  await group.getByRole('button', { name: 'Unfold group' }).click();
  await expect(tracks().getByRole('listitem', { name: 'Keys' })).toBeVisible();
  // The Mixer has its strip, with its own fader.
  await shell().getByRole('button', { name: 'Mixer', exact: true }).click();
  const mixer = shell().getByRole('region', { name: 'Mixer' });
  const fader = mixer.getByRole('slider', { name: 'Group volume' });
  await expect(fader).toBeVisible();
  await fader.focus();
  await shell().keyboard.press('PageDown');
  await expect.poll(() => song().groups![0]!.volume).toBeLessThan(0.5);
  // Ungroup (from its menu) puts the tracks back on their own; Ctrl+Z brings the group back.
  await group.locator('.studio-track-head').click({ button: 'right', position: { x: 60, y: 10 } });
  await shell().getByRole('menuitem', { name: /Ungroup tracks/ }).click();
  await expect.poll(() => song().groups).toBeUndefined();
  expect(song().tracks.every((t) => !t.group)).toBe(true);
  await tracks().getByRole('listitem', { name: 'Keys' }).locator('.studio-track-no').click();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => song().groups?.length).toBe(1);
  // Delete group takes its tracks with it, as Live's does.
  await tracks().getByRole('listitem', { name: 'Group group' }).locator('.studio-track-sub').click();
  await shell().keyboard.press('Delete');
  await expect.poll(() => song().tracks.length).toBe(0);
  await shell().getByRole('status').filter({ hasText: 'Deleted “Group”' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => song().tracks.length).toBe(2);
  expect(song().groups?.length).toBe(1);
});

test('automation draws a volume or pan line under a track with points, kept in the song', async () => {
  await start();
  // Wide enough that the Automation button stays in the toolbar rather than the ⋯ menu.
  await resizeWindow(mobius!.app, 1600, 900);
  await goTo('Arrange');
  await shell().getByRole('button', { name: 'Automation' }).click();
  const lane = tracks().getByRole('listitem', { name: 'Keys' }).getByRole('group', { name: 'Volume automation' });
  await expect(lane).toBeVisible();
  // Clicks on the plot itself, which waits for the lane to finish opening (a box read early can miss it).
  const plot = lane.locator('.ui-lane-plot');
  const box = (await plot.boundingBox())!;
  await plot.click({ position: { x: box.width * 0.25, y: box.height * 0.8 } });
  await expect.poll(() => saved().tracks[0]!.auto?.volume?.length).toBe(1);
  await plot.click({ position: { x: box.width * 0.75, y: box.height * 0.2 } });
  await expect.poll(() => saved().tracks[0]!.auto?.volume?.length).toBe(2);
  const [a, b] = saved().tracks[0]!.auto!.volume!;
  expect(a!.beat).toBeLessThan(b!.beat);
  expect(a!.value).toBeLessThan(b!.value);
  // The lane's name chooses the setting it moves: Pan runs -1 (left) to 1, so a low click pans left.
  await tracks().getByRole('listitem', { name: 'Keys' }).getByRole('button', { name: /automation: Volume/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Pan/ }).click();
  const pan = tracks().getByRole('listitem', { name: 'Keys' }).getByRole('group', { name: 'Pan automation' }).locator('.ui-lane-plot');
  await pan.click({ position: { x: box.width * 0.5, y: box.height * 0.9 } });
  await expect.poll(() => saved().tracks[0]!.auto?.pan?.[0]?.value ?? 0).toBeLessThan(-0.5);
  // A hides the lines again; the points stay.
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('a');
  await expect(lane).toHaveCount(0);
});

test('an automation line takes ready shapes, copies and drawing, and a track shows several lines at once', async () => {
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  await goTo('Arrange');
  await shell().getByRole('button', { name: 'Automation' }).click();
  const keys = tracks().getByRole('listitem', { name: 'Keys' });
  const plot = keys.getByRole('group', { name: 'Volume automation' }).locator('.ui-lane-plot');
  await expect(plot).toBeVisible();
  const box = (await plot.boundingBox())!;
  const line = (): { beat: number; value: number; curve?: number }[] => saved().tracks[0]!.auto?.volume ?? [];
  // Shift and a drag picks a stretch; its menu puts a shape there.
  await shell().keyboard.down('Shift');
  await shell().mouse.move(box.x + 4, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width / 4, box.y + box.height / 2, { steps: 4 });
  await shell().mouse.up();
  await shell().keyboard.up('Shift');
  await expect(keys.locator('.ui-lane-pick')).toBeVisible();
  await shell().getByRole('toolbar', { name: 'Shapes for this stretch' }).getByRole('button', { name: 'Rise' }).click();
  await expect.poll(() => line().length).toBe(2);
  expect(line()[1]!.value).toBe(1);
  expect(line()[0]!.curve).toBeLessThan(0);
  const length = line()[1]!.beat;
  // Ctrl+D puts it again after itself, and the copy is picked, so Delete takes only that out.
  await plot.focus();
  await shell().keyboard.press('Control+d');
  await expect.poll(() => Math.max(...line().map((p) => p.beat))).toBe(length * 2);
  // Draw mode (B): a drag writes steps.
  await shell().keyboard.press('b');
  await shell().mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.9);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.9, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => line().filter((p) => p.value < 0.2).length).toBeGreaterThanOrEqual(2);
  await shell().keyboard.press('b');
  // A second line for the same track, and away again with its points kept.
  await keys.getByRole('button', { name: 'Another line for Keys' }).click();
  await shell().getByRole('menuitem', { name: 'Pan', exact: true }).click();
  await expect(keys.getByRole('group', { name: 'Pan automation' })).toBeVisible();
  await expect(plot).toBeVisible();
  await keys.getByRole('button', { name: 'Hide Volume' }).click();
  await expect(plot).toHaveCount(0);
  expect(line().length).toBeGreaterThan(2);
});

test('moving a fader while the song records writes its line, and letting go leaves the rest as it was (Live 12, 25.1)', async () => {
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  await shell().evaluate(() => window.localStorage.setItem('mobius.music.countIn', '0'));
  await goTo('Arrange');
  const device = await openDevice('Keys');
  const volume = device.getByRole('region', { name: 'Track' }).getByRole('slider', { name: 'Volume' });
  await expect(volume).toBeVisible();
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('F9');
  await expect(shell().getByRole('button', { name: 'Record', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const box = (await volume.boundingBox())!;
  await shell().mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await shell().waitForTimeout(2500);
  await shell().mouse.down();
  for (let i = 0; i < 6; i++) { await shell().mouse.move(box.x + box.width * (0.7 - i * 0.08), box.y + box.height / 2); await shell().waitForTimeout(80); }
  await shell().mouse.up();
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('F9');
  await expect.poll(() => saved().tracks[0]!.auto?.volume?.length ?? 0).toBeGreaterThan(1);
  const line = saved().tracks[0]!.auto!.volume!;
  expect(line[0]!.beat).toBeGreaterThan(0);
  expect(line[line.length - 1]!.value).toBeLessThan(line[0]!.value);
  expect((saved().tracks[0] as { autoOff?: string[] }).autoOff).toBeUndefined();
});

test('a picked note has its own pitch bend, slide and pressure, drawn under the roll (Live 12’s Note Expression, MPE)', async () => {
  await start();
  // A small window: the lanes take room from the roll, which keeps enough height to pick notes in.
  await resizeWindow(mobius!.app, 1024, 640);
  // This narrow, Mobius's panel lies over the end of the Clip bar: put it away first.
  await shell().getByRole('button', { name: 'Close Mobius' }).first().click();
  await openNotes('Keys');
  const roll = shell().getByRole('grid', { name: 'Notes of Keys' });
  // Off until asked for, so the roll keeps its height; then it waits for one note.
  await shell().getByRole('button', { name: 'Expression', exact: true }).click();
  await expect(shell().getByRole('group', { name: 'Note expression' })).toContainText('Pick one note');
  await roll.getByLabel('C4 at beat 1, 4 beats').click();
  const expr = shell().getByRole('group', { name: 'Expression of C4' });
  const plot = expr.getByRole('group', { name: 'Pitch bend of C4 automation' }).locator('.ui-lane-plot');
  const box = (await plot.boundingBox())!;
  await plot.click({ position: { x: box.width * 0.5, y: box.height * 0.1 } });
  type Expr = { pitch: number; bend?: { beat: number; value: number }[]; pressure?: { beat: number; value: number }[] };
  const c4 = () => (saved().tracks[0]!.notes as Expr[]).find((n) => n.pitch === 60);
  await expect.poll(() => c4()?.bend?.[0]?.value ?? 0).toBeGreaterThan(8);
  expect(c4()!.bend![0]!.beat).toBeCloseTo(2, 0);
  // Its name chooses the line: Pressure, 0 to 1.
  await expr.getByRole('button', { name: 'Note expression: Pitch bend' }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Pressure/ }).click();
  await expr.getByRole('group', { name: 'Pressure of C4 automation' }).locator('.ui-lane-plot').click({ position: { x: box.width * 0.6, y: box.height * 0.9 } });
  await expect.poll(() => c4()?.pressure?.[0]?.value ?? 1).toBeLessThan(0.3);
  // Another note has lines of its own.
  const a3 = roll.getByLabel('A3 at beat 1, 4 beats');
  // Centred in the roll, clear of the toolbar above and the lanes below, however small the window.
  await a3.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await a3.click({ position: { x: 6, y: 3 } });
  await expect(shell().getByRole('group', { name: 'Expression of A3' })).toBeVisible();
});

test('a clip envelope moves the open clip’s volume or pan in its own beats, kept with the clip', async () => {
  await start();
  await openNotes('Keys');
  const env = shell().getByRole('group', { name: /^Envelopes of / });
  const plot = env.getByRole('group', { name: 'Volume envelope automation' }).locator('.ui-lane-plot');
  const box = (await plot.boundingBox())!;
  await plot.click({ position: { x: box.width * 0.1, y: box.height * 0.8 } });
  const envelopes = () => (saved().tracks[0]!.clips?.[0] as { envelopes?: Record<string, { beat: number; value: number }[]> } | undefined)?.envelopes;
  await expect.poll(() => envelopes()?.volume?.length).toBe(1);
  expect(envelopes()!.volume![0]!.value).toBeLessThan(0.5);
  // Its name chooses the setting: Pan is added to the track's, -1 (left) to 1.
  await env.getByRole('button', { name: /envelope: Volume/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Pan/ }).click();
  await env.getByRole('group', { name: 'Pan envelope automation' }).locator('.ui-lane-plot').click({ position: { x: box.width * 0.1, y: box.height * 0.1 } });
  await expect.poll(() => envelopes()?.pan?.[0]?.value ?? 0).toBeGreaterThan(0.5);
});

test('a clip envelope moves an effect setting, and an unlinked one keeps its own loop, kept with the clip', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [{ ...SONG.tracks[0], fx: [{ id: 'fx1', kind: 'reverb', on: true, size: 2, damp: 0.4, mix: 0.25 }] }] }));
  await start();
  await openNotes('Keys');
  const env = shell().getByRole('group', { name: /^Envelopes of / });
  await env.getByRole('button', { name: /envelope: Volume/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Reverb Mix/ }).click();
  const plot = env.getByRole('group', { name: 'Reverb Mix envelope automation' }).locator('.ui-lane-plot');
  const box = (await plot.boundingBox())!;
  await plot.click({ position: { x: box.width * 0.1, y: box.height * 0.1 } });
  const clip = () => saved().tracks[0]!.clips?.[0] as { envelopes?: Record<string, { value: number }[]>; unlinked?: Record<string, { start: number; end: number }> } | undefined;
  await expect.poll(() => clip()?.envelopes?.['fx:fx1:mix']?.[0]?.value ?? 0).toBeGreaterThan(0.5);
  // Unlinked, it goes round a loop of its own, from the clip's start.
  await env.getByRole('button', { name: /envelope: Reverb Mix/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Unlink Reverb Mix from the clip' }).click();
  await expect.poll(() => clip()?.unlinked?.['fx:fx1:mix']?.start).toBe(0);
  await expect(env.getByRole('group', { name: 'Reverb Mix envelope loop' })).toBeVisible();
  await env.getByRole('button', { name: /envelope: Reverb Mix/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Unlink Reverb Mix from the clip' }).click();
  await expect.poll(() => clip()?.unlinked).toBeUndefined();
});

test('a clip envelope moves the instrument filter while the clip plays, kept with the clip', async () => {
  await start();
  await openNotes('Keys');
  const env = shell().getByRole('group', { name: /^Envelopes of / });
  await env.getByRole('button', { name: /envelope: Volume/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Filter cutoff/ }).click();
  const plot = env.getByRole('group', { name: 'Filter cutoff envelope automation' }).locator('.ui-lane-plot');
  const box = (await plot.boundingBox())!;
  await plot.click({ position: { x: box.width * 0.1, y: box.height * 0.9 } });
  const envelopes = () => (saved().tracks[0]!.clips?.[0] as { envelopes?: Record<string, { value: number }[]> } | undefined)?.envelopes;
  // In Hz, low in its range: the filter closes while the clip plays.
  await expect.poll(() => envelopes()?.['synth:cutoff']?.[0]?.value ?? 99_999).toBeLessThan(4000);
  await env.getByRole('button', { name: /envelope: Filter cutoff/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Filter resonance/ }).click();
  // A long name wraps inside the keys column rather than running out of the panel's left edge.
  const name = (await env.getByRole('button', { name: /envelope: Filter resonance/ }).boundingBox())!;
  expect(name.x).toBeGreaterThanOrEqual((await env.boundingBox())!.x);
  // The piano roll opened on the clip's notes, not on the top of its range.
  await expect(shell().getByRole('grid', { name: 'Notes of Keys' }).getByText('C4', { exact: true })).toBeInViewport();
});

test('Export as WAV renders the song and saves it in the Exports folder', async () => {
  await start();
  // Wide enough that Export stays in the toolbar rather than the ⋯ menu (it is the first control to drop).
  await resizeWindow(mobius!.app, 1600, 900);
  // Export is Live's Rendered Track: Main, or every track on its own.
  await shell().getByRole('button', { name: 'Export' }).click();
  await shell().getByRole('menu', { name: 'Export' }).getByRole('menuitem', { name: /^Export Main as WAV/ }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Exported “Night Drive.wav” to Exports' })).toBeVisible({ timeout: 30_000 });
  const wav = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Night Drive.wav'));
  expect(wav.subarray(0, 4).toString('latin1')).toBe('RIFF');
  expect(wav.subarray(8, 12).toString('latin1')).toBe('WAVE');
  // Rendered by the engine (silent on a computer with no sound output): four bars at 112 bpm plus a two-second tail,
  // 32-bit float stereo at 44.1 kHz.
  expect(wav.readUInt16LE(20)).toBe(3);
  expect(wav.length).toBe(44 + Math.ceil((16 * 60 / 112 + 2) * 44100) * 8);
  // A second export never writes over the first.
  await shell().getByRole('status').filter({ hasText: 'Exported' }).getByRole('button', { name: 'Dismiss' }).click();
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+Shift+E');
  await expect(shell().getByRole('status').filter({ hasText: 'Exported “Night Drive 2.wav” to Exports' })).toBeVisible({ timeout: 30_000 });
});

test('Export can write 16-bit WAV, FLAC or MP3 instead of 32-bit float, remembered for the next export', async () => {
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  const exportMenu = () => shell().getByRole('menu', { name: 'Export' });
  await shell().getByRole('button', { name: 'Export' }).click();
  await exportMenu().getByRole('menuitemcheckbox', { name: 'FLAC, 16-bit' }).click();
  await shell().getByRole('button', { name: 'Export' }).click();
  await exportMenu().getByRole('menuitem', { name: /^Export Main as FLAC/ }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Exported “Night Drive.flac” to Exports' })).toBeVisible({ timeout: 30_000 });
  const flac = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Night Drive.flac'));
  expect(flac.subarray(0, 4).toString('latin1')).toBe('fLaC');
  // 16-bit WAV: PCM, two bytes a sample, the same length as the float render.
  await shell().getByRole('status').filter({ hasText: 'Exported' }).getByRole('button', { name: 'Dismiss' }).click();
  await shell().getByRole('button', { name: 'Export' }).click();
  await exportMenu().getByRole('menuitemcheckbox', { name: 'WAV, 16-bit' }).click();
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+Shift+E');
  await expect(shell().getByRole('status').filter({ hasText: 'Exported “Night Drive.wav” to Exports' })).toBeVisible({ timeout: 30_000 });
  const wav = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Night Drive.wav'));
  expect([wav.readUInt16LE(20), wav.readUInt16LE(34)]).toEqual([1, 16]);
  expect(wav.length).toBe(44 + Math.ceil((16 * 60 / 112 + 2) * 44100) * 4);
  await shell().getByRole('button', { name: 'Export' }).click();
  await expect(exportMenu().getByRole('menuitemcheckbox', { name: 'WAV, 16-bit' })).toBeChecked();
  // MP3 at 320 kbps, as Live makes it: MPEG-1 Layer III frames from the first byte.
  await exportMenu().getByRole('menuitemcheckbox', { name: 'MP3, 320 kbps' }).click();
  await shell().getByRole('button', { name: 'Export' }).click();
  await exportMenu().getByRole('menuitem', { name: /^Export Main as MP3/ }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Exported “Night Drive.mp3” to Exports' })).toBeVisible({ timeout: 30_000 });
  const mp3 = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Night Drive.mp3'));
  expect([mp3.readUInt8(0), mp3.readUInt8(1) & 0xfe, mp3.readUInt8(2) >> 4]).toEqual([0xff, 0xfa, 14]);
  // About 40 KB a second at 320 kbps.
  expect(Math.abs(mp3.length - (16 * 60 / 112 + 2) * 40_000)).toBeLessThan(10_000);
});

test('Export can render every track on its own, the same length, into a stems folder', async () => {
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  await shell().getByRole('button', { name: 'Export' }).click();
  await shell().getByRole('menu', { name: 'Export' }).getByRole('menuitem', { name: /^Export all tracks as WAVs/ }).click();
  await expect(shell().getByRole('status').filter({ hasText: /Exported \d+ tracks? to Exports\/Night Drive stems/ })).toBeVisible({ timeout: 30_000 });
  const folder = path.join(userData, 'workspace', 'Exports', 'Night Drive stems');
  const files = fs.readdirSync(folder).filter((f) => f.endsWith('.wav'));
  expect(files.length).toBeGreaterThanOrEqual(2);
  // All the same length, as Live renders them, so they line up when brought back in.
  const sizes = new Set(files.map((f) => fs.statSync(path.join(folder, f)).size));
  expect(sizes.size).toBe(1);
});

/** A format 1 MIDI file: a tempo track at 100 bpm, then "Lead line" (Synth lead) with four notes, 96 ticks a beat. */
function leadMidi(): Buffer {
  const chunk = (body: number[]) => [0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length, ...body];
  const name = [...'Lead line'].map((c) => c.charCodeAt(0));
  const tempo = [0x00, 0xff, 0x51, 0x03, 0x09, 0x27, 0xc0, 0x00, 0xff, 0x2f, 0x00];
  const notes = [0x00, 0xff, 0x03, name.length, ...name, 0x00, 0xc0, 81];
  for (const p of [67, 69, 71, 72]) notes.push(0x00, 0x90, p, 100, 0x60, 0x80, p, 64);
  notes.push(0x00, 0xff, 0x2f, 0x00);
  return Buffer.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 2, 0, 96, ...chunk(tempo), ...chunk(notes)]);
}

test('a MIDI file from another app comes in as tracks, and the song goes out as one', async () => {
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  const tempo = saved().tempo;
  // Add track > From a MIDI file… brings its tracks in after the song's, with the instrument nearest its sound.
  await shell().locator('input[data-midi-file]').setInputFiles({ name: 'Lead.mid', mimeType: 'audio/midi', buffer: leadMidi() });
  await expect(shell().getByRole('status').filter({ hasText: 'Brought in 1 track from “Lead.mid”.' })).toBeVisible();
  await expect(tracks().getByRole('listitem', { name: 'Lead line' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'music-midi-in.png') }); }
  const lead = () => saved().tracks.find((t) => t.name === 'Lead line') as unknown as undefined | { instrument: string; clips: { start: number; notes: { pitch: number; start: number; length: number }[] }[] };
  await expect.poll(() => lead()?.instrument).toBe('lead');
  expect(lead()!.clips[0]!.notes.map((n) => [n.pitch, n.start, n.length])).toEqual([[67, 0, 1], [69, 1, 1], [71, 2, 1], [72, 3, 1]]);
  // The song had notes, so it keeps its own tempo.
  expect(saved().tempo).toBe(tempo);
  // Undo takes the file's tracks away as one step.
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect(tracks().getByRole('listitem', { name: 'Lead line' })).toHaveCount(0);
  await shell().keyboard.press('Control+y');
  await expect(tracks().getByRole('listitem', { name: 'Lead line' })).toBeVisible();
  // Export > Export song as MIDI file saves every MIDI track's notes beside the song's other exports.
  await shell().getByRole('button', { name: 'Export' }).click();
  await shell().getByRole('menu', { name: 'Export' }).getByRole('menuitem', { name: 'Export song as MIDI file' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Exported the notes to Exports/Night Drive.mid' })).toBeVisible();
  const mid = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Night Drive.mid'));
  expect(mid.subarray(0, 4).toString('latin1')).toBe('MThd');
  expect(mid.includes(Buffer.from('Lead line'))).toBe(true);
  expect(mid.includes(Buffer.from('Keys'))).toBe(true);
  // A file that isn't MIDI says so and changes nothing.
  const count = saved().tracks.length;
  await shell().locator('input[data-midi-file]').setInputFiles({ name: 'Notes.mid', mimeType: 'audio/midi', buffer: Buffer.from('not a midi file at all') });
  await expect(shell().getByRole('status').filter({ hasText: 'That is not a MIDI file.' })).toBeVisible();
  expect(saved().tracks.length).toBe(count);
});

test('the computer keyboard plays notes, an octave and velocity at a time, shown on the roll keys while held', async () => {
  await start();
  // Wide enough that the Computer keyboard button stays in the toolbar rather than the ⋯ menu.
  await resizeWindow(mobius!.app, 1600, 900);
  const play = shell().getByRole('button', { name: 'Computer keyboard' });
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(shell().getByRole('status').filter({ hasText: 'Computer keyboard from C4, velocity 100' })).toBeAttached();
  // X goes up an octave and C down a velocity step; A plays C, H plays A.
  await shell().keyboard.press('x');
  await shell().keyboard.press('c');
  await expect(shell().getByRole('status').filter({ hasText: 'Computer keyboard from C5, velocity 80' })).toBeAttached();
  await shell().keyboard.down('h');
  await expect(shell().locator('.studio-key[data-on]')).toHaveText('A5');
  await shell().keyboard.up('h');
  await expect(shell().locator('.studio-key[data-on]')).toHaveCount(0);
  // Playing is not writing: the song is as it was.
  expect(saved().tracks[0]!.notes).toHaveLength(2);
});

test('velocity is drawn under the roll and dragged per note; the track list fits its tracks and resizes', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, BASS] }));
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  await expect(tracks().getByRole('listitem', { name: 'Bass' })).toBeInViewport();
  // Each note has a bar in the velocity lane; dragging one up makes that note louder and leaves the others alone. The
  // chord's notes share a beat, so A3 is picked first: a picked note's bar is drawn on top.
  await shell().getByRole('grid', { name: 'Notes of Keys' }).getByLabel('A3 at beat 1, 4 beats').click({ position: { x: 20, y: 4 } });
  const lane = shell().getByRole('group', { name: 'Velocity of Keys' });
  const bar = lane.getByRole('slider', { name: 'Velocity of A3 at beat 1', exact: true });
  await expect(bar).toHaveAttribute('aria-valuenow', String(Math.round(0.7 * 127)));
  const box = (await bar.boundingBox())!;
  await shell().mouse.move(box.x + box.width / 2, box.y + 4);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width / 2, box.y - 8, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(() => saved().tracks[0]!.notes.find((n) => n.pitch === 57)!.velocity).toBeGreaterThan(0.7);
  expect(saved().tracks[0]!.notes.find((n) => n.pitch === 60)!.velocity).toBe(0.7);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().tracks[0]!.notes.find((n) => n.pitch === 57)!.velocity).toBe(0.7);
  // The notes are the bottom panel: its edge gives them more room from the keyboard, and a double-click puts it back.
  const edge = shell().getByRole('separator', { name: 'Resize the panels at the bottom' });
  const fit = Number(await edge.getAttribute('aria-valuenow'));
  await edge.focus();
  await shell().keyboard.press('ArrowUp');
  await expect(edge).toHaveAttribute('aria-valuenow', String(fit + 16));
  await edge.dblclick();
  await expect(edge).toHaveAttribute('aria-valuenow', String(fit));
  // Drums get rows tall enough to name each drum in full.
  await tracks().getByRole('listitem', { name: 'Bass' }).click();
  await addTrack('Drums');
  const head = shell().getByRole('grid', { name: 'Notes of Drums' }).getByRole('rowheader', { name: 'Closed hat' });
  expect((await head.boundingBox())!.height).toBeGreaterThanOrEqual(26);
});

test('the loop goes round bars picked on the ruler, and a track has a menu', async () => {
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  // Dragging along the top of the ruler from bar 2 to bar 3 loops those bars; the ruler's menu loops the whole song again.
  const ruler = shell().getByRole('slider', { name: 'Playhead' });
  const r = (await ruler.boundingBox())!;
  // The arrangement fits the song across the window, so a bar is a quarter of this four-bar song's ruler.
  const bar = r.width / 4;
  await shell().mouse.move(r.x + bar * 1.5, r.y + 4);
  await shell().mouse.down();
  await shell().mouse.move(r.x + bar * 2.5, r.y + 4, { steps: 4 });
  await shell().mouse.up();
  await expect(ruler.getByRole('img', { name: 'Loop: bars 2 to 3' })).toBeVisible();
  await ruler.click({ button: 'right', position: { x: bar * 0.5, y: 16 } });
  await shell().getByRole('menu', { name: 'Loop' }).getByRole('menuitem', { name: 'Loop whole song' }).click();
  await expect(ruler.getByRole('img', { name: 'Loop: the whole song' })).toBeVisible();
  // A right-click on a track's header offers what its buttons do.
  await tracks().getByRole('listitem', { name: 'Keys' }).getByRole('textbox', { name: 'Track name' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Keys' }).getByRole('menuitem', { name: 'Solo' }).click();
  await expect.poll(() => (saved().tracks[0] as { solo?: boolean }).solo).toBe(true);
  // The menu's keys work on the chosen track, and its colour is the person's to pick. The menu is gone before the track
  // is clicked (while it closes, it can take the click), and the track has the focus before M is pressed.
  await expect(shell().getByRole('menu', { name: 'Keys' })).toHaveCount(0);
  await tracks().getByRole('listitem', { name: 'Keys' }).click({ position: { x: 6, y: 6 } });
  await expect(tracks().getByRole('listitem', { name: 'Keys' })).toBeFocused();
  await shell().keyboard.press('m');
  await expect.poll(() => (saved().tracks[0] as { muted?: boolean }).muted).toBe(true);
  await (await openDevice('Keys')).getByRole('radio', { name: 'Coral' }).click();
  await expect.poll(() => (saved().tracks[0] as { color?: string }).color).toBe('coral');
  await tracks().getByRole('listitem', { name: 'Keys' }).getByRole('textbox', { name: 'Track name' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Keys' }).getByRole('menuitem', { name: 'Delete track' }).click();
  await expect.poll(() => saved().tracks.length).toBe(0);
  // Deleting says what went, with Undo to bring it back.
  await shell().getByRole('status').filter({ hasText: 'Deleted “Keys”' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => saved().tracks.map((t) => t.name)).toEqual(['Keys']);
  // The row after the last track adds one.
  await tracks().getByRole('button', { name: 'Add track' }).click();
  await shell().getByRole('menu', { name: 'Add track' }).getByRole('menuitem', { name: 'Lead' }).click();
  await expect.poll(() => saved().tracks.map((t) => t.name)).toEqual(['Keys', 'Lead']);
});

test('Loop on a clip in Arrange repeats it when it is stretched, as Live\'s Loop switch does', async () => {
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  const ruler = shell().getByRole('slider', { name: 'Playhead' });
  await ruler.click({ button: 'right' });
  await shell().getByRole('menu').getByRole('menuitem', { name: 'Add 4 bars' }).click();
  const bar = (await ruler.boundingBox())!.width / 8;
  const clip = () => shell().getByRole('button', { name: /^Keys, bar/ }).first();
  await clip().click({ button: 'right' });
  await shell().getByRole('menu').getByRole('menuitem', { name: 'Loop', exact: true }).click();
  await expect(clip()).toHaveAccessibleName('Keys, bar 1, looped');
  await expect.poll(() => (saved().tracks[0]!.clips?.[0] as { loop?: unknown } | undefined)?.loop).toEqual({ start: 0, end: 4 });
  // Stretched a bar, it plays its bar twice: the notes are kept once, and the second pass is drawn after a notch.
  const b = (await clip().boundingBox())!;
  await shell().mouse.move(b.x + b.width - 2, b.y + b.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(b.x + b.width - 2 + bar, b.y + b.height / 2, { steps: 6 });
  await shell().mouse.up();
  await expect(clip()).toHaveAccessibleName('Keys, bars 1 to 2, looped');
  await expect.poll(() => saved().tracks[0]!.clips?.[0]?.length).toBe(8);
  expect(saved().tracks[0]!.notes).toHaveLength(2);
  await expect(clip().locator('.studio-clip-turn')).toHaveCount(1);
  // Ctrl+Down halves the loop (Live's Clip View): half a bar, four passes. Opened, the Clip toolbar shows the loop.
  await clip().focus();
  await shell().keyboard.press('Control+ArrowDown');
  await expect.poll(() => (saved().tracks[0]!.clips?.[0] as { loop?: unknown } | undefined)?.loop).toEqual({ start: 0, end: 2 });
  await expect(clip().locator('.studio-clip-turn')).toHaveCount(3);
  await clip().press('Enter');
  const loop = shell().getByRole('group', { name: /^Loop of / });
  await expect(loop.getByRole('button', { name: 'Loop clip' })).toHaveAttribute('aria-pressed', 'true');
  await expect(loop.getByRole('spinbutton', { name: 'Loop length', exact: true })).toHaveAttribute('aria-valuenow', '2');
  // The start marker: Up moves it a quarter beat into the clip.
  await loop.getByRole('spinbutton', { name: 'Start', exact: true }).press('ArrowUp');
  await expect.poll(() => (saved().tracks[0]!.clips?.[0] as { offset?: number } | undefined)?.offset).toBe(0.25);
  // Stop looping takes the loop off; the clip stays as long, and what's past its notes is quiet.
  await clip().click({ button: 'right' });
  await shell().getByRole('menu').getByRole('menuitem', { name: 'Stop looping' }).click();
  await expect(clip()).toHaveAccessibleName('Keys, bars 1 to 2');
  await expect.poll(() => (saved().tracks[0]!.clips?.[0] as { loop?: unknown; length?: number } | undefined)?.length === 8 && !(saved().tracks[0]!.clips?.[0] as { loop?: unknown }).loop).toBe(true);
});

test('a clip in Arrange is moved and stretched by dragging, muted with 0, copied with Ctrl+D and deleted, each undone', async () => {
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  // The four-bar song's notes are one clip, bar 1; the song is made eight bars so there is room to move it.
  const ruler = shell().getByRole('slider', { name: 'Playhead' });
  await ruler.click({ button: 'right' });
  await shell().getByRole('menu').getByRole('menuitem', { name: 'Add 4 bars' }).click();
  const r = (await ruler.boundingBox())!;
  const bar = r.width / 8;
  const clip = () => shell().getByRole('button', { name: /^Keys, bar/ }).first();
  await expect(clip()).toHaveAccessibleName('Keys, bar 1');
  // Dragged two bars right, it lands on bar 3, its notes going with it.
  let b = (await clip().boundingBox())!;
  await shell().mouse.move(b.x + 10, b.y + b.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(b.x + 10 + bar * 2, b.y + b.height / 2, { steps: 6 });
  await shell().mouse.up();
  await expect(clip()).toHaveAccessibleName('Keys, bar 3');
  await expect.poll(() => saved().tracks[0]!.clips?.map((c) => [c.start, c.length])).toEqual([[8, 4]]);
  expect(saved().tracks[0]!.notes.map((n) => n.start)).toEqual([8, 8]);
  // Its right edge, dragged a bar further, makes it two bars long.
  b = (await clip().boundingBox())!;
  await shell().mouse.move(b.x + b.width - 2, b.y + b.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(b.x + b.width - 2 + bar, b.y + b.height / 2, { steps: 6 });
  await shell().mouse.up();
  await expect(clip()).toHaveAccessibleName('Keys, bars 3 to 4');
  // 0 mutes it (kept, not played), Ctrl+D copies it straight after, Delete takes the copy out; Undo goes back a step.
  await clip().focus();
  await shell().keyboard.press('0');
  await expect(clip()).toHaveAccessibleName('Keys, bars 3 to 4, muted');
  await expect.poll(() => saved().tracks[0]!.clips?.[0]?.muted).toBe(true);
  await shell().keyboard.press('Control+d');
  await expect(shell().getByRole('button', { name: /^Keys, bar/ })).toHaveCount(2);
  await shell().getByRole('button', { name: 'Keys, bars 5 to 6, muted' }).focus();
  await shell().keyboard.press('Delete');
  await expect(shell().getByRole('button', { name: /^Keys, bar/ })).toHaveCount(1);
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect(shell().getByRole('button', { name: /^Keys, bar/ })).toHaveCount(2);
});

test('Freeze renders a track and plays that in its place, locking its clips and devices until Unfreeze', async () => {
  await start();
  const keys = tracks().getByRole('listitem', { name: 'Keys' });
  await keys.getByRole('textbox', { name: 'Track name' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Freeze track' }).click();
  // The render is kept in the song's folder, and the track says it is frozen.
  await expect.poll(() => (saved().tracks[0] as { frozen?: { file: string } }).frozen?.file, { timeout: 30_000 }).toMatch(/^Samples\/Processed\/Freeze\/.+\.wav$/);
  const render = path.join(path.dirname(file()), (saved().tracks[0] as unknown as { frozen: { file: string } }).frozen.file);
  expect(fs.readFileSync(render).subarray(0, 4).toString('latin1')).toBe('RIFF');
  await expect(keys.getByText('Frozen', { exact: true })).toBeVisible();
  // Its notes can't be opened while frozen; it says why.
  await keys.getByRole('textbox', { name: 'Track name' }).click({ button: 'right' });
  await expect(shell().getByRole('menuitem', { name: 'Edit notes' })).toBeDisabled();
  await shell().getByRole('menuitem', { name: 'Unfreeze track' }).click();
  await expect.poll(() => (saved().tracks[0] as { frozen?: unknown }).frozen).toBeUndefined();
  await expect(keys.getByText('Frozen', { exact: true })).toHaveCount(0);
});

/** A short WAV (16-bit mono, 48 kHz) of `seconds` of a quiet tone, for samples. */
function wav(seconds: number): Buffer {
  const rate = 48_000;
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 220) * 8000), 44 + i * 2);
  return b;
}

test('a Sampler in Grain mode reads its sample as a cloud of grains, its position, spray, size, density, scan and spread kept in the song', async () => {
  // A second of a rising tone (16-bit mono at 48 kHz).
  const rate = 48_000, n = rate;
  const wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVE', 8); wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(Math.sin((i * (200 + i / 200)) / rate * Math.PI * 2) * 20_000), 44 + i * 2);
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  fs.writeFileSync(path.join(samples, 'Tone.wav'), wav);
  const CLOUD = { id: 't2', name: 'Cloud', kind: 'sampler', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [], sampler: { file: 'Samples/Tone.wav' } };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, CLOUD] }));
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  const device = await openDevice('Cloud');
  await device.getByRole('radiogroup', { name: 'Playback' }).getByRole('radio', { name: 'Grain' }).click();
  type Sampler = { mode?: string; grain?: { position: number; density: number; scan: number } };
  const sampler = () => (saved().tracks as unknown as { id: string; sampler?: Sampler }[]).find((t) => t.id === 't2')!.sampler!;
  await expect.poll(() => sampler().mode).toBe('grain');
  const grain = device.getByRole('group', { name: 'Grain' });
  await expect(grain.getByRole('slider', { name: 'Position' })).toHaveAttribute('aria-valuetext', '30%');
  await expect(grain.getByRole('slider', { name: 'Scan' })).toHaveAttribute('aria-valuetext', 'Still');
  // The loop switch is Classic's; Grain goes round its region by itself.
  await expect(device.getByRole('switch', { name: 'Loop while held' })).toHaveCount(0);
  await grain.getByRole('slider', { name: 'Density' }).focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => sampler().grain?.density ?? 0).toBeGreaterThan(30);
  expect(sampler().grain!.position).toBe(0.3);
  // Back to Classic: the grains' knobs go.
  await device.getByRole('radiogroup', { name: 'Playback' }).getByRole('radio', { name: 'Classic' }).click();
  await expect.poll(() => sampler().mode).toBeUndefined();
  await expect(device.getByRole('group', { name: 'Grain' })).toHaveCount(0);
});

test('a Sampler in Slicing mode cuts its sample at its hits or into parts, and a clip plays the slices back in order', async () => {
  // Two seconds of a drum hit every quarter second (16-bit mono at 48 kHz): eight hits.
  const rate = 48_000, n = 2 * rate;
  const beat = Buffer.alloc(44 + n * 2);
  beat.write('RIFF', 0); beat.writeUInt32LE(36 + n * 2, 4); beat.write('WAVE', 8); beat.write('fmt ', 12);
  beat.writeUInt32LE(16, 16); beat.writeUInt16LE(1, 20); beat.writeUInt16LE(1, 22); beat.writeUInt32LE(rate, 24); beat.writeUInt32LE(rate * 2, 28); beat.writeUInt16LE(2, 32); beat.writeUInt16LE(16, 34);
  beat.write('data', 36); beat.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const since = (i % (rate / 4)) / rate; beat.writeInt16LE(Math.round(Math.sin(i * 0.3) * 28_000 * Math.exp(-since * 30)), 44 + i * 2); }
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  fs.writeFileSync(path.join(samples, 'Beat.wav'), beat);
  const LOOP = { id: 't2', name: 'Loop', kind: 'sampler', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal', clips: [], sampler: { file: 'Samples/Beat.wav' } };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, LOOP] }));
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  const device = await openDevice('Loop');
  await device.getByRole('radiogroup', { name: 'Playback' }).getByRole('radio', { name: 'Slicing' }).click();
  type Sampler = { mode?: string; slices?: number[]; sliceBy?: string; regions?: number; playback?: string };
  const sampler = () => (saved().tracks as unknown as { id: string; sampler?: Sampler; clips: { notes: { pitch: number; start: number }[] }[] }[]).find((t) => t.id === 't2')!;
  // By its hits: a slice at each, from C2 (MIDI 36) up.
  const strip = device.getByTestId('slice-strip');
  await expect(strip).toHaveAttribute('aria-label', '8 slices, C2 to G2');
  await expect.poll(() => sampler().sampler?.slices?.length).toBe(8);
  expect(sampler().sampler!.slices!.every((t, k) => Math.abs(t - k * 0.25) < 0.02)).toBe(true);
  // Into equal parts: 8 by default, one fewer with the arrow.
  await device.getByRole('radiogroup', { name: 'Slice by' }).getByRole('radio', { name: 'Parts' }).click();
  await device.getByRole('spinbutton', { name: 'Parts' }).press('ArrowDown');
  await expect.poll(() => sampler().sampler).toMatchObject({ mode: 'slice', sliceBy: 'region', regions: 7 });
  expect(sampler().sampler!.slices).toHaveLength(7);
  // Thru plays on through the rest of the sample.
  await device.getByRole('radiogroup', { name: 'Slice playback' }).getByRole('radio', { name: 'Thru' }).click();
  await expect.poll(() => sampler().sampler?.playback).toBe('thru');
  // Notes in order: a clip playing each slice where it falls, at the song's tempo.
  await device.getByRole('button', { name: 'Notes in order' }).click();
  await expect.poll(() => sampler().clips[0]?.notes.map((x) => x.pitch)).toEqual([36, 37, 38, 39, 40, 41, 42]);
});

test('a new song starts from a template in the Browser (on the Desk, in Add), in the open song’s key, leaving it as it was', async () => {
  await start();
  const lib = shell().locator('.studio-library');
  if (DESK) {
    await barTools(shell()).getByRole('button', { name: 'Add', exact: true }).click();
    await shell().getByRole('menuitem', { name: 'New song from a template…' }).click();
    const menu = shell().getByRole('menu', { name: 'New song from a template' });
    await expect(menu.getByRole('menuitem')).toHaveText(['Live band', 'Late night beat', 'Club', 'French house', 'Slow and wide']);
    await menu.getByRole('menuitem', { name: 'Club' }).click();
  } else {
    await inPlace('Song templates');
    const list = lib.getByRole('listbox', { name: 'Templates' });
    await expect(list.getByRole('option')).toHaveCount(5);
    await expect(list.getByRole('option').first()).toContainText('Live band');
    await list.getByRole('option', { name: /^Club/ }).dblclick();
  }
  const made = path.join(path.dirname(file()), 'Club.json');
  await expect.poll(() => fs.existsSync(made)).toBe(true);
  type Saved = { tempo: number; key: string; tracks: { name: string }[] };
  await expect.poll(() => (JSON.parse(fs.readFileSync(made, 'utf8')) as Saved).tracks.length).toBe(4);
  const dance = JSON.parse(fs.readFileSync(made, 'utf8')) as Saved;
  expect([dance.tempo, dance.key]).toEqual([124, 'A minor']);
  await expect(tracks().getByRole('listitem', { name: 'Four on the Floor' })).toBeVisible();
  // The song open before keeps its one track.
  expect(saved().tracks).toHaveLength(1);
});

test('the Library lists the song’s samples, and one put on the song becomes a Sampler track that plays it', async () => {
  const samples = path.join(path.dirname(file()), 'Samples');
  fs.mkdirSync(samples, { recursive: true });
  fs.writeFileSync(path.join(samples, 'Pluck.wav'), wav(0.5));
  await start();
  const lib = shell().locator('.studio-library');
  await inPlace('Samples in this song');
  // Its text says what's wrong if it can't list them.
  await expect(lib.getByRole('listbox', { name: 'Samples' })).toContainText('Pluck');
  const row = lib.getByRole('listbox', { name: 'Samples' }).getByRole('option', { name: /Pluck/ });
  // On a track that isn't a sampler, Enter adds a Sampler track for it, named by it.
  await row.click();
  await shell().keyboard.press('Enter');
  await expect.poll(() => (saved().tracks as unknown as { kind?: string; name: string; sampler?: { file: string } }[]).find((t) => t.kind === 'sampler')).toMatchObject({ name: 'Pluck', sampler: { file: 'Samples/Pluck.wav' } });
});

test('Make asks the sound server for takes from words, keeps them in the song’s Samples, and puts one on a track', async () => {
  // A stand-in for openmoss's moss-tts-server: POST /sfx with { prompt, seconds, seed } answers with a WAV.
  const asked: { prompt: string; seconds: number; seed: number }[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.method !== 'POST' || req.url !== '/sfx') { res.writeHead(404).end('no'); return; }
      const ask = JSON.parse(body) as { prompt: string; seconds: number; seed: number };
      asked.push(ask);
      res.writeHead(200, { 'Content-Type': 'audio/wav' }).end(wav(ask.seconds));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  moreEnv = { MOBIUS_SOUND_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
  try {
    await start();
    const lib = shell().locator('.studio-library');
    await inPlace('Make a sound from words');
    const form = lib.getByRole('form', { name: 'Make a sound' });
    await form.getByRole('textbox', { name: 'Describe the sound' }).fill('soft rain on a tin roof');
    await form.getByRole('button', { name: 'Make' }).click();
    const made = lib.getByRole('listbox', { name: 'Made' });
    await expect(made.getByRole('option')).toHaveCount(2);
    expect(asked.map((a) => [a.prompt, a.seed])).toEqual([['soft rain on a tin roof', 1], ['soft rain on a tin roof', 2]]);
    const folder = path.join(path.dirname(file()), 'Samples', 'Made');
    expect(fs.readdirSync(folder).filter((f) => f.endsWith('.wav')).sort()).toEqual(['soft rain on a tin roof 2.wav', 'soft rain on a tin roof.wav']);
    // The next press makes new takes rather than the same ones.
    await form.getByRole('button', { name: 'Make' }).click();
    await expect(made.getByRole('option')).toHaveCount(4);
    expect(asked.map((a) => a.seed)).toEqual([1, 2, 3, 4]);
    // A take is a sample like any other: Enter puts it on the song as a Sampler track.
    await made.getByRole('option').first().focus();
    await shell().keyboard.press('Enter');
    await expect.poll(() => (saved().tracks as unknown as { kind?: string; sampler?: { file: string } }[]).find((t) => t.kind === 'sampler')?.sampler?.file).toBe('Samples/Made/soft rain on a tin roof 4.wav');
  } finally {
    server.close();
  }
});

test('Make says when no sound server answers, and keeps the address given for one', async () => {
  moreEnv = { MOBIUS_SOUND_URL: 'http://127.0.0.1:9' };
  await start();
  const lib = shell().locator('.studio-library');
  await inPlace('Make a sound from words');
  const form = lib.getByRole('form', { name: 'Make a sound' });
  await form.getByRole('textbox', { name: 'Describe the sound' }).fill('a door creak');
  await form.getByRole('button', { name: 'Make' }).click();
  await expect(form.getByRole('status')).toHaveText('No sound server answered at http://127.0.0.1:9.');
  const address = form.getByRole('textbox', { name: 'Sound server address' });
  await address.fill('http://127.0.0.1:8090');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => shell().evaluate(() => (window as unknown as { mobius: { preferences: { get: () => Promise<{ soundUrl: string }> } } }).mobius.preferences.get().then((p) => p.soundUrl))).toBe('http://127.0.0.1:8090');
});

test('Make says when no loop server answers, offers Mobius’s own set-up or an address, and keeps the address', async () => {
  moreEnv = { MOBIUS_LOOP_URL: 'http://127.0.0.1:9' };
  await start();
  const lib = shell().locator('.studio-library');
  await inPlace('Make a sound from words');
  await lib.getByRole('radiogroup', { name: 'Make' }).getByRole('radio', { name: 'Loop' }).click();
  const form = lib.getByRole('form', { name: 'Make a loop' });
  await form.getByRole('textbox', { name: 'Describe the loop' }).fill('warm rhodes chords');
  await form.getByRole('button', { name: 'Make' }).click();
  await expect(form.getByRole('status')).toHaveText('No loop server answered at http://127.0.0.1:9.');
  // The loop add-on is asked how it is (on this test machine no build is published, so it offers none).
  await expect.poll(() => shell().evaluate(() => (window as unknown as { mobius: { music: { loopStatus: () => Promise<{ needs: string }> } } }).mobius.music.loopStatus().then((s) => s.needs))).toBe('a graphics card with 6 GB or more');
  await expect(form).toContainText('Or run acestep.cpp’s ace-server with ACE-Step 1.5 yourself');
  await form.getByRole('textbox', { name: 'Loop server address' }).fill('http://127.0.0.1:8095');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => shell().evaluate(() => (window as unknown as { mobius: { preferences: { get: () => Promise<{ loopUrl: string }> } } }).mobius.preferences.get().then((p) => p.loopUrl))).toBe('http://127.0.0.1:8095');
});

test('Make makes a loop in the song’s tempo, key and signature, cut to exactly its bars', async () => {
  // A stand-in for acestep.cpp's ace-server: /lm and /synth start jobs, /job says they're done and gives the result
  // (the plan as JSON; the take as multipart/mixed, audio then latent).
  const planned: Record<string, unknown>[] = [];
  const rendered: Record<string, unknown>[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const url = req.url ?? '';
      if (req.method === 'POST' && url === '/lm') { planned.push(JSON.parse(body) as Record<string, unknown>); res.writeHead(200, { 'Content-Type': 'application/json' }).end(`{"id":"l${planned.length}"}`); return; }
      if (req.method === 'POST' && url === '/synth') { rendered.push(JSON.parse(body) as Record<string, unknown>); res.writeHead(200, { 'Content-Type': 'application/json' }).end(`{"id":"s${rendered.length}"}`); return; }
      if (url.startsWith('/job?id=l') && url.endsWith('&result=1')) { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify([{ ...planned.at(-1), audio_codes: '1,2,3' }])); return; }
      if (url.startsWith('/job?id=s') && url.endsWith('&result=1')) {
        const audio = wav(Number(rendered.at(-1)?.duration ?? 10));
        res.writeHead(200, { 'Content-Type': 'multipart/mixed; boundary=b0' }).end(Buffer.concat([Buffer.from('--b0\r\nContent-Type: audio/wav\r\n\r\n'), audio, Buffer.from('\r\n--b0\r\nContent-Type: application/octet-stream\r\n\r\nLATENT\r\n--b0--\r\n')]));
        return;
      }
      if (url.startsWith('/job?id=')) { res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"done"}'); return; }
      res.writeHead(404).end('no');
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  moreEnv = { MOBIUS_LOOP_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
  try {
    await start();
    const song = saved() as unknown as { tempo: number; key: string };
    const lib = shell().locator('.studio-library');
    await inPlace('Make a sound from words');
    await lib.getByRole('radiogroup', { name: 'Make' }).getByRole('radio', { name: 'Loop' }).click();
    const form = lib.getByRole('form', { name: 'Make a loop' });
    await expect(form.getByTestId('make-time')).toContainText(`${song.tempo} BPM, ${song.key}, 4/4`);
    await form.getByRole('textbox', { name: 'Describe the loop' }).fill('warm rhodes chords');
    await form.getByRole('spinbutton', { name: 'Bars' }).press('ArrowDown');
    await form.getByRole('spinbutton', { name: 'Bars' }).press('ArrowDown');
    await expect(form.getByTestId('make-time')).toContainText('cut to exactly 2 bars');
    await form.getByRole('button', { name: 'Make' }).click();
    const made = lib.getByRole('listbox', { name: 'Made' });
    await expect(made.getByRole('option')).toHaveCount(2);
    expect(planned.map((p) => [p.caption, p.bpm, p.keyscale, p.timesignature, p.lyrics, p.seed])).toEqual([
      ['warm rhodes chords', song.tempo, song.key, '4', '[Instrumental]', 1], ['warm rhodes chords', song.tempo, song.key, '4', '[Instrumental]', 2]]);
    expect(rendered.map((r) => r.audio_codes)).toEqual(['1,2,3', '1,2,3']);
    // Each take is exactly two bars at the song's tempo.
    const folder = path.join(path.dirname(file()), 'Samples', 'Made');
    const take = fs.readFileSync(path.join(folder, 'warm rhodes chords.wav'));
    const frames = take.readUInt32LE(40) / 8;
    expect(Math.abs(frames - Math.round((2 * 4 * 60 / song.tempo) * 48_000))).toBeLessThanOrEqual(1);
  } finally {
    server.close();
  }
});

test('Make a song: words become a song on tracks of its own with its parts and words, kept or taken back, and one part is sung again', async () => {
  // A stand-in ace-server: the plan writes the words when none are given and chooses the tempo and key; the song is a
  // tone as long as the plan says; a part sung again comes back as the whole song, from a form with the old one in it.
  const LYRICS = '[Intro]\n\n[Verse]\nI came down where the grey sea turned\nTwo waters met and neither gave\n\n[Chorus]\nHold me where the oceans meet\nWhere warm runs in and cold runs deep';
  const planned: Record<string, unknown>[] = [];
  const rendered: Record<string, unknown>[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const url = req.url ?? '';
      const body = Buffer.concat(chunks).toString('latin1');
      const json = (v: unknown) => { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(v)); };
      if (req.method === 'POST' && url === '/lm') { planned.push(JSON.parse(body) as Record<string, unknown>); json({ id: `l${planned.length}` }); return; }
      if (url.startsWith('/job?id=l') && url.endsWith('&result=1')) { const ask = planned.at(-1)!; json([{ bpm: 90, keyscale: 'G major', timesignature: '4', duration: 45, ...ask, lyrics: ask.lyrics || LYRICS, audio_codes: '1' }]); return; }
      if (req.method === 'POST' && url === '/synth') {
        const form = /name="request"[^]*?\r\n\r\n(\{[^]*?\})\r\n--/.exec(body);
        rendered.push({ ...(form ? JSON.parse(form[1]!) : JSON.parse(body)) as Record<string, unknown>, form: !!form });
        json({ id: `s${rendered.length}` });
        return;
      }
      if (url.startsWith('/job?id=s') && url.endsWith('&result=1')) { res.writeHead(200, { 'Content-Type': 'audio/wav' }).end(wav(45)); return; }
      if (url.startsWith('/job?id=')) { json({ status: 'done' }); return; }
      res.writeHead(404).end('no');
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const splitter = path.join(userData, 'split.js');
  fs.writeFileSync(splitter, `const fs = require('fs'), path = require('path');
const [input, out] = process.argv.slice(2);
for (const s of ['vocals', 'drums', 'bass', 'other']) fs.copyFileSync(input, path.join(out, s + '.wav'));`);
  moreEnv = { MOBIUS_LOOP_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}`, MOBIUS_STEMS_PROGRAM: process.execPath, MOBIUS_STEMS_MODEL: splitter };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, version: 2, tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', clips: [{ id: 'c1', start: 0, length: 4, notes: [] }] }] }));
  try {
    await start();
    type Made = { tempo: number; key: string; tracks: { name: string; kind?: string; clips: { name?: string; audio?: { file: string } }[] }[]; locators?: { beat: number; name: string }[]; sung?: { file: string; parts: { name: string; words: string; from: number }[]; stems: Record<string, string> } };
    const now = () => saved() as unknown as Made;
    const lib = shell().locator('.studio-library');
    await inPlace('Make a sound from words');
    await lib.getByRole('radiogroup', { name: 'Make' }).getByRole('radio', { name: 'Song' }).click();
    const form = lib.getByRole('form', { name: 'Make a song' });
    await form.getByRole('textbox', { name: 'What it is' }).fill('A warm folk song about where two oceans meet');
    await form.getByRole('combobox', { name: 'Voice' }).click();
    await shell().getByRole('option', { name: 'A woman' }).click();
    await form.getByRole('button', { name: 'Make it' }).click();
    const card = shell().getByRole('group', { name: 'The song Mobius made' });
    await expect(card).toContainText('It came out in G major at 90 bpm. It is split into four tracks', { timeout: 60_000 });
    await expect(card).toContainText('Made on this computer, free');
    // An empty song asks for no tempo or key: the made one's become its own.
    expect([planned[0]!.caption, planned[0]!.lyrics, planned[0]!.bpm, planned[0]!.keyscale]).toEqual(['A warm folk song about where two oceans meet, a woman singing', '', undefined, undefined]);
    await expect.poll(() => now().tracks.map((t) => t.name)).toEqual(['Voice', 'Drums', 'Bass', 'Guitar, keys']);
    expect([now().tempo, now().key]).toEqual([90, 'G major']);
    expect(now().locators!.map((l) => l.name)).toEqual(['Intro', 'Verse', 'Chorus']);
    // Its words stand beside the tracks; pressing a part's name goes there.
    const words = shell().locator('.studio-words');
    await expect(words.getByRole('region', { name: 'Chorus' })).toContainText('Hold me where the oceans meet');
    await words.getByRole('button', { name: 'Chorus', exact: true }).click();
    await expect(words.getByRole('region', { name: 'Chorus' })).toHaveAttribute('aria-current', 'true');
    // Discard takes all of it back, the tempo too; made again, in two takes, and the second kept.
    await card.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => [now().tracks.length, now().tempo, !!now().sung]).toEqual([1, SONG.tempo, false]);
    await expect(words).toBeHidden();
    await form.getByRole('button', { name: 'Make it' }).click();
    await expect(card).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => now().sung?.file).toBeTruthy();
    const first = now().sung!.file;
    await card.getByRole('button', { name: 'Try another' }).click();
    const takes = card.getByRole('radiogroup', { name: 'Take' });
    await expect(takes.getByRole('radio', { name: 'Take 2' })).toBeChecked({ timeout: 60_000 });
    await expect.poll(() => now().sung!.file).not.toBe(first);
    expect(now().tracks).toHaveLength(4);
    await takes.getByRole('radio', { name: 'Take 1' }).click();
    await expect.poll(() => now().sung!.file).toBe(first);
    await card.getByRole('button', { name: 'Keep' }).click();
    await expect(card).toBeHidden();
    // One line changed: only the chorus is asked for again, and it is a change to keep.
    const chorus = words.getByRole('region', { name: 'Chorus' });
    await chorus.getByRole('button', { name: 'Change the words of Chorus' }).click();
    await expect(chorus.getByRole('button', { name: 'Sing it again' })).toBeDisabled();
    await chorus.getByRole('textbox').fill('Hold me where the rivers meet\nWhere warm runs in and cold runs deep');
    await chorus.getByRole('button', { name: 'Sing it again' }).click();
    const bar = shell().getByRole('group', { name: 'A change Mobius made' });
    await expect(bar).toContainText('Chorus sung again', { timeout: 60_000 });
    const asked = rendered.at(-1)!;
    expect([asked.form, asked.task_type]).toEqual([true, 'repaint']);
    expect(asked.repainting_start as number).toBeCloseTo(now().sung!.parts[2]!.from, 1);
    expect(String(asked.lyrics)).toContain('Hold me where the rivers meet');
    await expect.poll(() => now().sung!.parts[2]!.words).toContain('rivers');
    expect(now().tracks[0]!.clips.at(-1)!.audio!.file).toBe(now().sung!.stems.vocals);
    await bar.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => [now().sung!.file, now().sung!.parts[2]!.words.includes('oceans')]).toEqual([first, true]);
    await expect(chorus).toContainText('Hold me where the oceans meet');
  } finally {
    server.close();
  }
});

test('Make puts a part in the arrangement for Keep or Discard, and carries an audio clip on (Extend)', async () => {
  // A stand-in ace-server: a part is planned (/lm) then rendered (/synth); Extend sends the clip's sound with a repaint
  // request as a form, and gets the whole sound back, as long as the stretch reaches.
  const rendered: Record<string, unknown>[] = [];
  let lastLength = 10;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const url = req.url ?? '';
      const body = Buffer.concat(chunks).toString('latin1');
      if (req.method === 'POST' && url === '/lm') { res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"id":"l1"}'); lastLength = Number((JSON.parse(body) as { duration: number }).duration); return; }
      if (url.startsWith('/job?id=l') && url.endsWith('&result=1')) { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify([{ caption: 'x', audio_codes: '1' }])); return; }
      if (req.method === 'POST' && url === '/synth') {
        const form = /name="request"[^]*?\r\n\r\n(\{[^]*?\})\r\n--/.exec(body);
        const request = (form ? JSON.parse(form[1]!) : JSON.parse(body)) as Record<string, unknown>;
        rendered.push({ ...request, form: !!form, audio: body.includes('name="audio"') });
        if (form) lastLength = Number(request.repainting_end);
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(`{"id":"s${rendered.length}"}`);
        return;
      }
      if (url.startsWith('/job?id=s') && url.endsWith('&result=1')) { res.writeHead(200, { 'Content-Type': 'audio/wav' }).end(wav(lastLength)); return; }
      if (url.startsWith('/job?id=')) { res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"done"}'); return; }
      res.writeHead(404).end('no');
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  moreEnv = { MOBIUS_LOOP_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
  try {
    await start();
    const tracks = () => saved().tracks as unknown as { id: string; kind?: string; clips: { id: string; start: number; length: number; audio?: { file: string } }[] }[];
    const before = tracks().length;
    const lib = shell().locator('.studio-library');
    await inPlace('Make a sound from words');
    await lib.getByRole('radiogroup', { name: 'Make' }).getByRole('radio', { name: 'Part' }).click();
    const form = lib.getByRole('form', { name: 'Make a part' });
    await form.getByRole('textbox', { name: 'Describe the part' }).fill('slow string swell');
    await expect(form.getByTestId('make-where')).toContainText('on a new audio track');
    await form.getByRole('button', { name: 'Make' }).click();
    // A new audio track with the part on it, offered for Keep or Discard.
    await expect.poll(() => tracks().length).toBe(before + 1);
    const part = () => tracks().at(-1)!;
    expect(part().kind).toBe('audio');
    expect(part().clips[0]!.audio!.file).toBe('Samples/Made/slow string swell.wav');
    const bar = shell().getByRole('group', { name: 'A change Mobius made' });
    await expect(bar).toContainText('Mobius made a part');
    await bar.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => tracks().length).toBe(before);
    // Made again (the next take, as the seed moved on) and kept.
    await form.getByRole('button', { name: 'Make' }).click();
    await expect.poll(() => tracks().length).toBe(before + 1);
    await bar.getByRole('button', { name: 'Keep' }).click();
    await expect(bar).toBeHidden();
    // Extend: the part's clip, opened in Arrange, carried on two bars.
    const length = part().clips[0]!.length;
    await shell().locator('.studio-lane .studio-clip').last().dblclick();
    await lib.getByRole('radiogroup', { name: 'Make' }).getByRole('radio', { name: 'Clip' }).click();
    const clipForm = lib.getByRole('form', { name: 'Change a clip' });
    await clipForm.getByRole('radiogroup', { name: 'Do' }).getByRole('radio', { name: 'Extend' }).click();
    await clipForm.getByRole('spinbutton', { name: 'Bars more' }).press('ArrowDown');
    await clipForm.getByRole('spinbutton', { name: 'Bars more' }).press('ArrowDown');
    await expect(clipForm.getByTestId('make-where')).toContainText('carried on 2 bars');
    await clipForm.getByRole('button', { name: 'Make' }).click();
    await expect.poll(() => part().clips[0]!.audio!.file).toBe('Samples/Made/slow string swell 2 extended.wav');
    expect(part().clips[0]!.length).toBe(length + 8);
    const extend = rendered.at(-1)!;
    expect([extend.form, extend.audio, extend.task_type]).toEqual([true, true, 'repaint']);
    expect(Number(extend.repainting_end)).toBeGreaterThan(Number(extend.repainting_start));
  } finally {
    server.close();
  }
});

test('MIDI map learns a control for a setting, then the control moves it through Min and Max', async () => {
  await start();
  await resizeWindow(mobius!.app, 1600, 900);
  // A control change as the keyboard would send it (no MIDI keyboard on the test computer).
  const turn = (channel: number, number: number, value: number) => shell().evaluate(([c, n, v]) => (window as unknown as { mobius: { music: { control: (c: number, n: number, v: number) => Promise<unknown> } } }).mobius.music.control(c, n, v), [channel, number, value] as const);
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+Alt+7');
  const panel = shell().locator('.studio-midimap');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('combobox', { name: 'Setting of Keys' })).toContainText('Volume');
  await panel.getByRole('button', { name: 'Learn' }).click();
  await turn(0, 7, 64);
  const rows = panel.getByRole('table', { name: 'Mappings' }).getByRole('row');
  await expect(rows.filter({ hasText: 'CC 7' })).toContainText('Keys: Volume');
  await expect(panel.getByRole('status')).toHaveText('Heard CC 7 at 64.');
  await expect.poll(() => (saved() as unknown as { midiMap?: unknown[] }).midiMap).toEqual([{ channel: 0, number: 7, track: 't1', name: 'volume', min: 0, max: 1 }]);
  // From now on it moves the track's volume; a Max of 50% stops it halfway.
  await turn(0, 7, 127);
  await expect.poll(() => saved().tracks[0]!.volume).toBe(1);
  await panel.getByRole('spinbutton', { name: 'Max of CC 7' }).focus();
  await shell().keyboard.type('50');
  await shell().keyboard.press('Enter');
  await turn(0, 7, 127);
  await expect.poll(() => saved().tracks[0]!.volume).toBe(0.5);
  await panel.getByRole('button', { name: /^Remove CC 7/ }).click();
  await expect.poll(() => (saved() as unknown as { midiMap?: unknown[] }).midiMap).toBeUndefined();
});

/** Builds mobius-plugins and the test plug-ins (crates/mobius-plugins; built already in CI, by windows-build.yml), and puts the plug-ins alone in a folder of their own. */
function testPlugin(): { exe: string; folder: string } {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..', '..', '..', 'crates', 'mobius-plugins');
  if (!process.env.MOBIUS_E2E_BUILT) execFileSync('cargo', ['build', '-q', '--manifest-path', path.join(root, 'Cargo.toml'), '--workspace'], { stdio: 'inherit' });
  const built = path.join(root, 'target', 'debug');
  const lib = process.platform === 'win32' ? 'mobius_test_plugin.dll' : process.platform === 'darwin' ? 'libmobius_test_plugin.dylib' : 'libmobius_test_plugin.so';
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-clap-'));
  fs.copyFileSync(path.join(built, lib), path.join(folder, 'Mobius Test Gain.clap'));
  fs.copyFileSync(path.join(built, lib.replace('test_plugin', 'test_synth')), path.join(folder, 'Mobius Test Synth.clap'));
  return { exe: path.join(built, process.platform === 'win32' ? 'mobius-plugins.exe' : 'mobius-plugins'), folder };
}

/** Packs the test VST3 (crates/mobius-plugins/test-vst3) as a real bundle, `Mobius Test.vst3/Contents/<arch>/…`, in a folder of its own. */
function testVst3(): { exe: string; folder: string } {
  const { exe, folder: clap } = testPlugin();
  fs.rmSync(clap, { recursive: true, force: true });
  const built = path.dirname(exe);
  const lib = process.platform === 'win32' ? 'mobius_test_vst3.dll' : 'libmobius_test_vst3.so';
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-vst3-'));
  const [arch, ext] = process.platform === 'win32' ? ['x86_64-win', 'vst3'] : [process.arch === 'arm64' ? 'aarch64-linux' : 'x86_64-linux', 'so'];
  const inner = path.join(folder, 'Mobius Test.vst3', 'Contents', arch);
  fs.mkdirSync(inner, { recursive: true });
  fs.copyFileSync(path.join(built, lib), path.join(inner, `Mobius Test.${ext}`));
  return { exe, folder };
}

test('a VST3 plug-in on this computer is listed as one and runs in a chain with its parameters as knobs', async () => {
  test.setTimeout(600_000);
  const { exe, folder } = testVst3();
  moreEnv = { MOBIUS_PLUGINS_EXE: exe, VST3_PATH: folder };
  await start();
  const lib = shell().locator('.studio-library');
  await inPlace('Plug-ins on this computer');
  const list = lib.getByRole('listbox', { name: 'Plug-ins' });
  // One bundle, two plug-ins, each marked as VST3.
  await expect(list.getByRole('option')).toHaveCount(2);
  await expect(list.locator('.studio-library-kind')).toHaveText(['Instrument · VST3', 'Effect · VST3']);
  await list.getByRole('option', { name: /Mobius Test Gain/ }).click();
  await shell().keyboard.press('Enter');
  type Saved = { kind: string; plugin: { id: string; file: string; state?: string }; params: Record<string, number>; info: { name: string }[] };
  const fx = () => (saved().tracks[0] as unknown as { fx?: Saved[] }).fx?.find((e) => e.kind === 'plugin');
  await expect.poll(() => fx()?.plugin.file ?? '').toMatch(/Mobius Test\.vst3$/);
  expect(fx()!.plugin.id).toMatch(/^[0-9A-F]{32}$/);
  expect(fx()!.info.map((i) => i.name)).toEqual(['Volume']);
  await expect.poll(() => fx()?.plugin.state).toBeTruthy();
  const device = await openDevice('Keys');
  const block = device.locator('.studio-fx-plugin');
  await expect(block.locator('.studio-plugin-note')).toHaveCount(0);
  const volume = block.getByRole('slider', { name: 'Volume' });
  await volume.focus();
  await shell().keyboard.press('PageDown');
  await expect.poll(() => fx()!.params['0']).toBeLessThan(0.5);
  await mobius!.close({ keepUserData: true });
  mobius = undefined;
  fs.rmSync(folder, { recursive: true, force: true });
});

test('a plug-in on this computer goes in a chain as a device with its parameters as knobs, kept in the song', async () => {
  test.setTimeout(600_000);
  const { exe, folder } = testPlugin();
  moreEnv = { MOBIUS_PLUGINS_EXE: exe, CLAP_PATH: folder };
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, /^Mobius Test Gain/);
  const block = device.locator('.studio-fx-plugin');
  await expect(block).toBeVisible();
  await expect(block.getByText('Mobius', { exact: true })).toBeVisible();
  const volume = block.getByRole('slider', { name: 'Volume' });
  await expect(volume).toBeVisible();
  await expect(block.getByRole('slider', { name: 'Misbehave' })).toBeVisible();
  // Running: no note under its maker.
  await expect(block.locator('.studio-plugin-note')).toHaveCount(0);
  type Saved = { kind: string; id: string; plugin: { id: string; file: string; state?: string }; params: Record<string, number>; info: { name: string }[] };
  const fx = () => (saved().tracks[0] as unknown as { fx?: Saved[] }).fx?.find((e) => e.kind === 'plugin');
  await expect.poll(() => fx()?.plugin.id).toBe('com.mobiusworkspace.test-gain');
  expect(fx()!.info.map((i) => i.name)).toEqual(['Volume', 'Misbehave']);
  expect(fx()!.plugin.state).toBeTruthy();
  expect(fx()!.params['1']).toBe(1);
  // A knob moves the plug-in's own parameter.
  await volume.focus();
  await shell().keyboard.press('PageDown');
  await expect.poll(() => fx()!.params['1']).toBeLessThan(1);

  // Opened again with its file gone, it keeps its settings and says it isn't installed here.
  await mobius!.close({ keepUserData: true });
  mobius = undefined;
  const song = JSON.parse(fs.readFileSync(file(), 'utf8')) as { tracks: { fx?: Saved[] }[] };
  const kept = song.tracks[0]!.fx!.find((e) => e.kind === 'plugin')!;
  kept.plugin.file = path.join(folder, 'Gone.clap');
  fs.writeFileSync(file(), JSON.stringify(song));
  await model?.close();
  await start();
  const again = (await openDevice('Keys')).locator('.studio-fx-plugin');
  await expect(again.locator('.studio-plugin-note')).toContainText('Not installed here');
  await expect(again.getByRole('slider', { name: 'Volume' })).toBeVisible();
  expect(fx()!.params['1']).toBe(kept.params['1']);
  fs.rmSync(folder, { recursive: true, force: true });
});

test('a plug-in’s own window opens from its device, and a knob turned in it moves the device’s knob (plug-in editor windows)', async () => {
  test.setTimeout(600_000);
  const { exe, folder } = testPlugin();
  moreEnv = { MOBIUS_PLUGINS_EXE: exe, CLAP_PATH: folder };
  await start();
  const device = await openDevice('Keys');
  await addEffect(device, /^Mobius Test Gain/);
  const block = device.locator('.studio-fx-plugin');
  type Saved = { kind: string; params: Record<string, number> };
  const fx = () => (saved().tracks[0] as unknown as { fx?: Saved[] }).fx?.find((e) => e.kind === 'plugin');
  await expect.poll(() => fx()?.params['1']).toBe(1);
  // The test plug-in's window turns its Volume to 25 % as it opens, as a person turning its own knob would.
  await block.getByRole('button', { name: 'Open window' }).click();
  await expect(block.getByRole('button', { name: 'Close window' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => fx()?.params['1']).toBe(0.25);
  await expect(block.getByRole('slider', { name: 'Volume' })).toHaveAttribute('aria-valuenow', '0.25');
  await block.getByRole('button', { name: 'Close window' }).click();
  await expect(block.getByRole('button', { name: 'Open window' })).toHaveAttribute('aria-pressed', 'false');
  // Windows keeps a loaded plug-in's file locked: the folder goes once Mobius, and its plug-in host, have stopped.
  await mobius!.close({ keepUserData: true });
  mobius = undefined;
  fs.rmSync(folder, { recursive: true, force: true });
});

test('a plug-in instrument on this computer plays a track in place of its own, and swaps back', async () => {
  test.setTimeout(600_000);
  const { exe, folder } = testPlugin();
  moreEnv = { MOBIUS_PLUGINS_EXE: exe, CLAP_PATH: folder };
  await start();
  const device = await openDevice('Keys');
  // Instruments aren't offered as effects.
  await device.getByRole('button', { name: 'Add effect' }).click();
  await expect(shell().getByRole('menuitem', { name: /^Mobius Test Gain/ })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: /^Mobius Test Synth/ })).toHaveCount(0);
  await shell().keyboard.press('Escape');
  // Picked by keyboard: the menu can still be moving under the Devices bar as the plug-in list lands, and a click
  // there waits on it for as long as the test may run.
  const pick = async (item: Locator) => { await expect(item).toBeVisible({ timeout: 30_000 }); await item.focus(); await shell().keyboard.press('Enter'); };
  await device.getByRole('button', { name: 'Swap instrument' }).click();
  await pick(shell().getByRole('menuitemcheckbox', { name: /^Mobius Test Synth/ }));
  type Saved = { kind?: string; instrument: string; plugin?: { plugin: { id: string; name: string }; info: unknown[] } };
  const track = () => saved().tracks[0] as unknown as Saved;
  // The first plug-in opened on a computer starts the program that holds plug-ins, which Windows looks through first.
  const from = Date.now();
  await expect.poll(() => track().kind, { timeout: 30_000 }).toBe('plugin');
  console.log(`[plug-in] the track's instrument ${Date.now() - from} ms after it was picked`);
  expect(track().plugin!.plugin.id).toBe('com.mobiusworkspace.test-synth');
  const instrument = device.locator('.studio-instrument');
  await expect(instrument).toContainText('Mobius Test Synth');
  await expect(instrument.locator('.studio-plugin-instrument')).toBeVisible();
  // Running: no note under its maker; the track's own piano settings are gone.
  await expect(instrument.locator('.studio-plugin-note')).toHaveCount(0);
  await expect(device.getByRole('listitem').filter({ hasText: 'Mobius Test Synth' }).first()).toBeVisible();
  // Swapped back, the track plays its own instrument again.
  await device.getByRole('button', { name: 'Swap instrument' }).click();
  await pick(shell().getByRole('menuitemcheckbox', { name: 'Pad', exact: true }));
  await expect.poll(() => track().kind).toBeUndefined();
  expect(track().instrument).toBe('pad');
  expect(track().plugin).toBeUndefined();
  fs.rmSync(folder, { recursive: true, force: true });
});

test('the Browser lists the plug-ins on this computer and puts one on the chosen track', async () => {
  test.setTimeout(600_000);
  const { exe, folder } = testPlugin();
  moreEnv = { MOBIUS_PLUGINS_EXE: exe, CLAP_PATH: folder };
  await start();
  const lib = shell().locator('.studio-library');
  await inPlace('Plug-ins on this computer');
  const list = lib.getByRole('listbox', { name: 'Plug-ins' });
  // Instruments first, each with its kind.
  await expect(list.getByRole('option')).toHaveCount(2);
  await expect(list.locator('.studio-library-kind')).toHaveText(['Instrument', 'Effect']);
  await lib.getByRole('searchbox', { name: 'Search the library' }).fill('effect');
  await expect(list.getByRole('option')).toHaveCount(1);
  // Enter puts the effect at the end of the chosen track's chain.
  await list.getByRole('option', { name: /Mobius Test Gain/ }).click();
  await shell().keyboard.press('Enter');
  type Saved = { kind?: string; fx?: { kind: string; plugin: { id: string } }[]; plugin?: { plugin: { id: string } } };
  const keys = () => saved().tracks[0] as unknown as Saved;
  await expect.poll(() => keys().fx?.find((e) => e.kind === 'plugin')?.plugin.id).toBe('com.mobiusworkspace.test-gain');
  await expect(lib.getByRole('status')).toContainText('Added to Keys');
  // A double-click on the instrument plays the chosen track with it.
  await lib.getByRole('searchbox', { name: 'Search the library' }).fill('');
  await list.getByRole('option', { name: /Mobius Test Synth/ }).dblclick();
  await expect.poll(() => keys().kind).toBe('plugin');
  expect(keys().plugin!.plugin.id).toBe('com.mobiusworkspace.test-synth');
  await expect(lib.getByRole('status')).toContainText('Keys plays Mobius Test Synth');
  // Windows keeps a loaded plug-in's file locked: the folder goes once Mobius, and its plug-in host, have stopped.
  await mobius!.close({ keepUserData: true });
  mobius = undefined;
  fs.rmSync(folder, { recursive: true, force: true });
});

test('the transport and the mixer stay in Session and Arrange, and each has a tool of its own; tempo and key stand over the tracks', async () => {
  await start();
  const bar = barTools(shell());
  for (const [view, own, not] of [['Session', 'Session record', 'Automation'], ['Arrange', 'Automation', 'Session record']] as const) {
    await goTo(view);
    for (const tool of ['Play', ...(DESK ? [] : ['Stop']), 'Record', 'Mixer', own]) await expect((/^(Play|Record)$/.test(tool) ? transport() : tool === 'Mixer' ? shell() : bar).getByRole('button', { name: tool, exact: true })).toBeVisible();
    await expect(bar.getByRole('button', { name: not, exact: true })).toHaveCount(0);
    if (DESK) await expect(transport().getByRole('button', { name: / bpm, / })).toBeVisible();
    else await expect(shell().locator('.studio-over-song').getByRole('spinbutton', { name: 'Tempo' })).toBeVisible();
  }
});

test('Duplicate loop copies a looped clip’s notes into a loop twice as long; Ctrl+E splits a clip at the playhead; Crop clip keeps what it plays', async () => {
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  const ruler = shell().getByRole('slider', { name: 'Playhead' });
  await ruler.click({ button: 'right' });
  await shell().getByRole('menu').getByRole('menuitem', { name: 'Add 4 bars' }).click();
  const clips = () => shell().getByRole('button', { name: /^Keys, bar/ });
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `music-${name}.png`) }); } };
  await clips().first().click({ button: 'right' });
  await shell().getByRole('menu').getByRole('menuitem', { name: 'Loop', exact: true }).click();
  await expect.poll(() => (saved().tracks[0]!.clips?.[0] as { loop?: unknown } | undefined)?.loop).toEqual({ start: 0, end: 4 });
  await clips().first().click({ button: 'right' });
  await shell().getByRole('menu').getByRole('menuitem', { name: 'Duplicate loop' }).click();
  await expect.poll(() => (saved().tracks[0]!.clips?.[0] as { loop?: unknown } | undefined)?.loop).toEqual({ start: 0, end: 8 });
  expect(saved().tracks[0]!.clips[0]!.notes.map((n) => n.start)).toEqual([0, 0, 4, 4]);
  // Crop clip: the loop starts at 0 already and holds every note, so there is nothing to take away.
  await clips().first().click({ button: 'right' });
  await expect(shell().getByRole('menu').getByRole('menuitem', { name: 'Crop clip' })).toBeDisabled();
  await shell().keyboard.press('Escape');

  // The playhead half way into the clip; Ctrl+E cuts it there.
  const r = (await ruler.boundingBox())!;
  // 8 bars of 4 beats: the middle of beat 2 (a click exactly on a beat's edge can round down to the one before).
  await ruler.click({ position: { x: (r.width * 2.5) / 32, y: r.height / 2 } });
  await expect(ruler).toHaveAttribute('aria-valuenow', '2');
  await expect(shell().getByRole('menu')).toHaveCount(0);
  await clips().first().focus();
  await shell().keyboard.press('Control+e');
  await expect.poll(() => saved().tracks[0]!.clips.map((c) => [c.start, c.length])).toEqual([[0, 2], [2, 2]]);
  await shot('split');
  // Undo puts it back in one piece.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().tracks[0]!.clips).toHaveLength(1);
});

test('Flatten turns a frozen track into an audio track playing its freeze file', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, { ...BASS, frozen: { file: 'Samples/Processed/Freeze/Bass Freeze.wav', seconds: 8.571 } }] }));
  await start();
  await tracks().getByRole('listitem', { name: 'Bass' }).getByRole('textbox', { name: 'Track name' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Bass' }).getByRole('menuitem', { name: 'Flatten track' }).click();
  await expect.poll(() => (saved().tracks[1] as { kind?: string }).kind).toBe('audio');
  const bass = saved().tracks[1] as unknown as { frozen?: unknown; clips: { start: number; length: number; audio?: { file: string; warp?: boolean } }[] };
  expect(bass.frozen).toBeUndefined();
  expect(bass.clips).toEqual([expect.objectContaining({ start: 0, audio: { file: 'Samples/Processed/Freeze/Bass Freeze.wav', warp: false } })]);
  // 8.571 seconds at 112 beats a minute: 16 beats.
  expect(bass.clips[0]!.length).toBeCloseTo(16, 2);
  await expect(shell().getByRole('status').filter({ hasText: 'is an audio track now' })).toBeVisible();
});

test('a recorded instrument is chosen by what it is, saved in the song, and its render sounds', async () => {
  await start();
  await addTrack('Recorded');
  await expect(tracks().getByRole('listitem', { name: 'Strings' })).toBeVisible();
  const device = (await openDevice('Strings')).locator('.studio-instrument');
  await expect(device.getByText('Cellos below, violins above')).toBeVisible();
  await device.getByRole('combobox', { name: 'Instrument' }).click();
  await shell().getByRole('option', { name: 'Horns', exact: true }).click();
  // The track was still called what it played, so it is called what it plays now.
  await expect(tracks().getByRole('listitem', { name: 'Horns' })).toBeVisible();
  type Recorded = { instrument: string; recorded?: { name: string } };
  await expect.poll(() => (saved().tracks[1] as Recorded | undefined)?.recorded?.name).toBe('horns');
  expect((saved().tracks[1] as Recorded).instrument).toBe('recorded');
});

test('opening a clip late in a song shows its notes, however high they are', async () => {
  const late = { id: 'late', name: 'High', instrument: 'recorded', recorded: { name: 'violins' }, volume: 0.8, color: 'violet', clips: [{ id: 'c1', start: 48, length: 8, name: 'Late', notes: [{ pitch: 91, start: 0, length: 2, velocity: 0.8 }] }] };
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, bars: 16, tracks: [...SONG.tracks, late] }));
  await start();
  await tracks().getByRole('button', { name: /^Late, bars/ }).dblclick();
  const roll = shell().getByRole('grid', { name: 'Notes of High' });
  await expect(roll.getByLabel(/^G6 at beat 49/)).toBeInViewport();
});

test('Pump breathes with the beat or a drums track’s kicks, and Talk Box says vowels or what another track says, kept in the song', async () => {
  await start();
  await addTrack('Drums');
  const device = await openDevice('Keys');
  type Fx = Record<string, unknown>;
  const fx = (i: number) => ((saved().tracks[0] as { fx?: Fx[] }).fx ?? [])[i];
  const pick = async (box: string, option: string) => {
    await device.getByRole('combobox', { name: box, exact: true }).click();
    await shell().getByRole('option', { name: option, exact: true }).click();
  };
  await addEffect(device, /^Pump/);
  await expect.poll(() => fx(0)).toMatchObject({ kind: 'pump', amount: 0.7, length: 0.6, rate: 4 });
  await device.getByRole('slider', { name: 'Every', exact: true }).focus();
  await shell().keyboard.press('ArrowDown');
  await pick('Ducks to', 'Drums');
  await expect(device.getByRole('slider', { name: 'Swells within', exact: true })).toBeVisible();
  await expect.poll(() => fx(0)).toMatchObject({ rate: 2, sidechain: { track: (saved().tracks[1] as unknown as { id: string }).id } });
  await addEffect(device, /^Talk Box/);
  await expect.poll(() => fx(1)).toMatchObject({ kind: 'talkbox', from: 'oh', to: 'ah', moves: 'note' });
  await device.getByRole('radiogroup', { name: 'To', exact: true }).getByRole('radio', { name: 'Ee' }).click();
  const mouth = device.getByRole('listitem', { name: 'Talk Box' }).getByRole('slider', { name: 'Mouth' });
  await expect(mouth).toHaveAttribute('aria-disabled', 'true');
  await pick('Moves with', 'By hand');
  await expect(mouth).not.toHaveAttribute('aria-disabled', 'true');
  await expect.poll(() => fx(1)).toMatchObject({ to: 'ee', moves: 'hand' });
  // Saying what another track says, it has no vowels of its own.
  await pick('Says', 'Drums');
  await expect(device.getByRole('radiogroup', { name: 'To', exact: true })).toHaveCount(0);
  await expect.poll(() => fx(1)?.sidechain).toBeTruthy();
});

test('Beat Shaper draws how a track moves with the beat: a curve for each thing, ready ones, and the part of the sound it moves', async () => {
  await start();
  const device = await openDevice('Keys');
  type Shaper = { kind: string; rate: number; band: string; curves: Record<string, { beat: number; value: number }[]> };
  const shaper = () => (saved().tracks[0] as { fx?: Shaper[] }).fx?.[0];
  await addEffect(device, /^Beat Shaper/);
  await expect.poll(() => shaper()).toMatchObject({ kind: 'beatshaper', rate: 4, band: 'all', curves: { volume: [{ beat: 0, value: 0 }, { beat: 0.6, value: 1 }] } });
  // Time starts as a line from corner to corner; a ready curve makes it stutter, and only what is drawn is kept.
  const moves = device.getByRole('radiogroup', { name: 'Moves', exact: true });
  await moves.getByRole('radio', { name: 'Time' }).click();
  const curve = device.getByRole('group', { name: 'Time curve automation' });
  await expect(curve.getByRole('slider')).toHaveCount(2);
  await device.getByRole('button', { name: 'Ready curves', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Stutter', exact: true }).click();
  await expect.poll(() => shaper()?.curves.time?.length).toBe(8);
  // Drawing writes steps.
  await moves.getByRole('radio', { name: 'Filter' }).click();
  const resonance = device.getByRole('listitem', { name: 'Beat Shaper' }).getByRole('slider', { name: 'Resonance' });
  await expect(resonance).toHaveAttribute('aria-disabled', 'true');
  await device.getByRole('button', { name: 'Draw steps', exact: true }).click();
  const plot = device.getByRole('group', { name: 'Filter curve automation' }).locator('.ui-lane-plot');
  const box = (await plot.boundingBox())!;
  await shell().mouse.move(box.x + 6, box.y + box.height * 0.8);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.5, { steps: 6 });
  await shell().mouse.up();
  await expect.poll(() => shaper()?.curves.filter?.length ?? 0).toBeGreaterThan(6);
  expect(shaper()!.curves.filter!.every((p) => p.beat >= 0 && p.beat <= 1)).toBe(true);
  await expect(resonance).not.toHaveAttribute('aria-disabled', 'true');
  await device.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect.poll(() => Object.keys(shaper()!.curves).sort()).toEqual(['time', 'volume']);
  await device.getByRole('radiogroup', { name: 'Part of the sound', exact: true }).getByRole('radio', { name: 'Highs' }).click();
  await expect.poll(() => shaper()?.band).toBe('high');
});

test('Finish the song builds a loop into a song, balances its tracks by listening, and sets how loud it is', async () => {
  test.setTimeout(150_000);
  // The same part twice, one far too quiet.
  fs.writeFileSync(file(), JSON.stringify({ ...SONG, tracks: [...SONG.tracks, { ...SONG.tracks[0], id: 'deep', name: 'Deep', instrument: 'bass', volume: 0.02 }] }));
  await start();
  const finish = async (name: RegExp) => {
    if (DESK) await shell().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Mixer' }).click();
    await (DESK ? shell() : barTools(shell())).getByRole('button', { name: 'Finish the song', exact: true }).click();
    await shell().getByRole('menuitem', { name }).click();
  };
  const said = (text: RegExp) => expect(shell().getByRole('status').filter({ hasText: text })).toBeVisible({ timeout: 90_000 });
  type Saved = { bars: number; locators?: { name: string }[]; tracks: { name: string; volume: number }[]; main?: { fx?: { kind: string }[] } };
  const song = () => saved() as unknown as Saved;
  await finish(/^Balance the tracks/);
  await said(/Balanced/);
  await expect.poll(() => song().tracks.find((t) => t.name === 'Deep')!.volume).toBeGreaterThan(0.02);
  await finish(/^Finish for streaming/);
  await said(/LUFS/);
  await expect.poll(() => song().main?.fx?.map((e) => e.kind)).toEqual(['compressor', 'limiter']);
  await finish(/^Build a short song/);
  await expect.poll(() => song().bars).toBe(40);
  expect(song().locators!.map((l) => l.name)).toContain('Big drop');
  await shell().locator('.studio-page').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => song().bars).toBe(4);
});
