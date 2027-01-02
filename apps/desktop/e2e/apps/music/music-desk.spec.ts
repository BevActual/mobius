import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barTools, deskFrom, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';

/** Music with the Desk on, as it opens by itself: docs/apps/create.md, Music. */
const note = (pitch: number, start: number, length = 1) => ({ pitch, start, length, velocity: 0.8 });
const SONG = { version: 2, tempo: 92, key: 'D minor', bars: 8, tracks: [
  { id: 't1', name: 'Pad', instrument: 'pad', color: 'teal', volume: 0.8, clips: [{ id: 'c1', start: 0, length: 16, name: 'Warm pad', notes: [note(60, 0, 16), note(64, 0, 16)] }] },
  { id: 't2', name: 'Drums', instrument: 'drums', color: 'amber', volume: 0.8, clips: [{ id: 'c2', start: 0, length: 32, notes: [note(36, 0)] }] },
] };

let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;
const file = () => path.join(userData, 'workspace', 'studio', 'Songs', 'Night Drive.json');
interface Saved { tempo: number; key: string; tracks: { volume: number; muted?: boolean; sound?: { cutoff: number }; fx?: { kind: string; mix: number }[] }[] }
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Saved;

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-music-desk-'));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(SONG));
  deskFrom(userData);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
  removeTestData(userData);
});

async function open(): Promise<Page> {
  mobius = await launch(fixture.origin + '/', { userData });
  const shell = mobius.shell;
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Night Drive');
  await shell.getByRole('option', { name: /^Night Drive/ }).first().click();
  await expect(shell.getByRole('list', { name: 'Tracks' })).toBeVisible();
  return shell;
}
const foot = (shell: Page) => shell.getByRole('region', { name: 'Sound', exact: true });
const place = (shell: Page, name: string) => shell.getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name });

test('the song takes the window, and one capsule plays it and sets its speed and key', async () => {
  const shell = await open();
  // The sounds stand at the left of it from the start.
  await expect(shell.getByRole('region', { name: 'Library' })).toBeVisible();
  const playing = shell.getByRole('group', { name: 'Playing' });
  await expect(playing.getByRole('status', { name: 'Position' })).toHaveText('1.1');
  await expect(playing.getByRole('button', { name: '92 bpm, D minor' })).toBeVisible();

  // The speed is typed digit by digit, and taken with Enter: 1 and 14 are on the way to 140, not speeds of their own.
  await playing.getByRole('button', { name: '92 bpm, D minor' }).click();
  const speed = shell.getByRole('dialog', { name: 'Speed and key' });
  const tempo = speed.getByRole('spinbutton', { name: 'Tempo' });
  await tempo.click();
  await shell.keyboard.press('Control+a');
  await shell.keyboard.press('Delete');
  await expect(tempo).toHaveValue('');
  await shell.keyboard.type('140');
  await expect(tempo).toHaveValue('140');
  await shell.keyboard.press('Enter');
  await expect.poll(() => saved().tempo).toBe(140);
  // Escape puts back what was there, one press of an arrow is one beat a minute, and leaving the box takes what is in it.
  await shell.keyboard.press('Control+a');
  await shell.keyboard.type('9');
  await shell.keyboard.press('Escape');
  await expect(tempo).toHaveValue('140');
  await shell.keyboard.press('ArrowDown');
  await expect.poll(() => saved().tempo).toBe(139);
  await shell.keyboard.press('Control+a');
  await shell.keyboard.type('1000');
  await speed.getByRole('spinbutton', { name: 'Beats in a bar' }).click();
  await expect.poll(() => saved().tempo).toBe(300);
  await shell.keyboard.press('Escape');
  await expect(playing.getByRole('button', { name: '300 bpm, D minor' })).toBeVisible();

  await playing.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(playing.getByRole('status', { name: 'Position' })).not.toHaveText('1.1');
  await playing.getByRole('button', { name: 'Pause' }).click();
  await playing.getByRole('button', { name: 'To the start' }).click();
  await expect(playing.getByRole('status', { name: 'Position' })).toHaveText('1.1');
});

test('the chosen track’s sound is at the foot, with its notes, effects and the mixer one press away', async () => {
  const shell = await open();
  const knobs = shell.getByRole('group', { name: 'Main settings' });
  await expect(knobs.getByRole('slider')).toHaveCount(6);
  await knobs.getByRole('slider', { name: 'Brightness' }).focus();
  await shell.keyboard.press('End');
  await expect.poll(() => saved().tracks[0]!.sound?.cutoff).toBe(12000);
  // Space adds a reverb the first time it is turned up, and nothing before that.
  expect(saved().tracks[0]!.fx ?? []).toEqual([]);
  await knobs.getByRole('slider', { name: 'Space' }).focus();
  await shell.keyboard.press('PageUp');
  await expect.poll(() => saved().tracks[0]!.fx?.map((e) => [e.kind, e.mix])).toEqual([['reverb', 0.1]]);

  // Keys to try the sound on, lit by what plays; a kit has its pads there.
  const keys = shell.getByRole('group', { name: 'Keys of Pad' });
  await expect(keys.locator('[data-on]')).toHaveCount(0);
  await shell.getByRole('group', { name: 'Playing' }).getByRole('button', { name: 'Play', exact: true }).click();
  await expect(keys.getByRole('button', { name: 'C4', exact: true })).toHaveAttribute('data-on', 'true');
  await shell.getByRole('group', { name: 'Playing' }).getByRole('button', { name: 'Pause' }).click();
  await expect(keys.locator('[data-on]')).toHaveCount(0);
  await shell.getByRole('listitem', { name: 'Drums' }).locator('.studio-track-no').click();
  await expect(knobs.getByRole('slider', { name: 'Pitch' })).toBeVisible();
  await expect(foot(shell).getByRole('button', { name: /^Kick/ })).toBeVisible();

  if (process.env.MOBIUS_SCREENS) await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'music-desk.png') });
  await place(shell, 'Notes').click();
  await expect(shell.getByRole('grid', { name: 'Notes of Drums' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'music-desk-notes.png') });
  await place(shell, 'Effects').click();
  await expect(foot(shell).getByRole('button', { name: 'Add effect', exact: true })).toBeVisible();
  await shell.keyboard.press('Control+Alt+m');
  await expect(place(shell, 'Mixer')).toHaveAttribute('aria-checked', 'true');
  // Put away and brought back, on what it showed.
  await foot(shell).getByRole('button', { name: 'Hide', exact: true }).click();
  await expect(foot(shell)).toHaveCount(0);
  await shell.keyboard.press('Control+j');
  await expect(place(shell, 'Mixer')).toHaveAttribute('aria-checked', 'true');
});

test('the sounds fold away, effects and the mixer can stay open at the side, and Music remembers both', async () => {
  let shell = await open();
  const library = shell.getByRole('region', { name: 'Library' });
  // Its button and Alt+L fold it away and bring it back; Add goes to its search, bringing it back too.
  await shell.getByRole('button', { name: 'Hide the list' }).click();
  await expect(library).toHaveCount(0);
  await shell.keyboard.press('Alt+l');
  await expect(library).toBeVisible();
  await shell.keyboard.press('Alt+l');
  await expect(library).toHaveCount(0);
  await barTools(shell).getByRole('button', { name: 'Add', exact: true }).click();
  await shell.getByRole('menuitem', { name: 'Sounds and loops…' }).click();
  await expect(library.getByRole('searchbox', { name: 'Search the library' })).toBeFocused();
  await shell.getByRole('button', { name: 'Hide the list' }).click();

  await place(shell, 'Effects').click();
  await foot(shell).getByRole('button', { name: 'Keep open at the side' }).click();
  const effects = shell.locator('[data-panel="device-side"]');
  await expect(effects.getByRole('button', { name: 'Add effect', exact: true })).toBeVisible();
  await expect(place(shell, 'Sound')).toHaveAttribute('aria-checked', 'true');
  await expect(place(shell, 'Effects')).toHaveCount(0);
  await mobius!.close({ keepUserData: true });

  shell = await open();
  await expect(shell.getByRole('button', { name: 'Show the list' })).toBeVisible();
  await expect(shell.getByRole('region', { name: 'Library' })).toHaveCount(0);
  const again = shell.locator('[data-panel="device-side"]');
  await expect(again).toBeVisible();
  // Closed at the side, it is one of the foot's places again.
  await again.getByRole('button', { name: /^(Hide|Close)/ }).click();
  await expect(again).toHaveCount(0);
  await expect(place(shell, 'Effects')).toBeVisible();
});

test('playing it live is one press away, and All tools brings the full set', async () => {
  const shell = await open();
  const bar = barTools(shell);
  await bar.getByRole('button', { name: 'Play it live', exact: true }).click();
  await expect(shell.getByRole('grid', { name: 'Clips' })).toBeVisible();
  await bar.getByRole('button', { name: 'Play it live', exact: true }).click();
  await expect(shell.getByRole('list', { name: 'Tracks' })).toBeVisible();

  await expect(bar.getByRole('button', { name: 'Automation', exact: true })).toHaveCount(0);
  await bar.getByRole('button', { name: 'All tools', exact: true }).click();
  await bar.getByRole('button', { name: 'Automation', exact: true }).click();
  await expect(shell.getByRole('listitem', { name: 'Main' })).toBeVisible();
  await bar.getByRole('button', { name: 'Automation', exact: true }).click();
  await shell.getByRole('slider', { name: 'Pad volume' }).first().focus();
  await shell.keyboard.press('Home');
  await expect.poll(() => saved().tracks[0]!.volume).toBe(0);
  // Nothing is lost without it: every tool has a row under the song's name or with Ctrl+K.
  await bar.getByRole('button', { name: 'All tools', exact: true }).click();
  await shell.getByRole('button', { name: 'File: Night Drive' }).click();
  for (const row of ['Play it live', 'Arrange it', 'Mix', 'Speed and key…', 'Show automation', 'Save as audio', 'Sounds and loops', 'All songs…']) await expect(shell.getByRole('menuitem', { name: row }).or(shell.getByRole('menuitemcheckbox', { name: row })).first()).toBeVisible();
  await shell.keyboard.press('Escape');
});

test('in a small window the capsule stands over the foot, and nothing is cut off', async () => {
  const shell = await open();
  await resizeWindow(mobius!.app, 740, 800);
  const main = shell.locator('.studio-main');
  await expect(main.getByRole('group', { name: 'Playing' })).toBeVisible();
  await expect(shell.getByRole('group', { name: 'Main settings' }).getByRole('slider')).toHaveCount(6);
  for (const name of ['Brightness', 'Volume']) await expect(shell.getByRole('group', { name: 'Main settings' }).getByRole('slider', { name })).toBeInViewport({ ratio: 1 });
  // There is no room for the sounds beside it: Alt+L opens them over the song.
  const library = shell.getByRole('region', { name: 'Library' });
  await expect(library).toHaveCount(0);
  await shell.keyboard.press('Alt+l');
  await expect(library).toBeVisible();
  await shell.keyboard.press('Escape');
  await expect(library).toHaveCount(0);
});

test('the sounds are one column: into a place and out again, by mouse and keys, and a search looks in all of them', async () => {
  const shell = await open();
  const library = shell.getByRole('region', { name: 'Library' });
  const places = library.getByRole('navigation', { name: 'Places' });
  await expect(places.getByRole('button')).toHaveText([/^All/, /^Sounds/, /^Drums/, /^Instruments/, /^Clips/, /^Effects/, /^Samples/, /^Make/, /^Plug-ins/]);
  // In with Enter, and the keyboard goes along: Back is next, and out it is on the place it came from.
  await places.getByRole('button', { name: 'Effects', exact: true }).focus();
  await shell.keyboard.press('Enter');
  const back = library.getByRole('button', { name: 'Back to all places from Effects' });
  await expect(back).toBeFocused();
  // Effects on notes and on sound are together, each saying which it is.
  await expect(library.getByRole('option', { name: /^Scale/ })).toContainText('MIDI Effect');
  await expect(library.getByRole('option', { name: /^Reverb/ })).toContainText('Effect');
  await shell.keyboard.press('Enter');
  await expect(places.getByRole('button', { name: 'Effects', exact: true })).toBeFocused();
  // A search from the places finds things of every kind, also after a place was looked in.
  const search = library.getByRole('searchbox', { name: 'Search the library' });
  await search.fill('felt');
  await expect(library.getByRole('option', { name: /^Felt Keys/ })).toBeVisible();
  await expect(library.getByRole('button', { name: /^Back to all places/ })).toHaveText('Everything');
  await search.fill('');
  await expect(places).toBeVisible();
});

test('Space plays and pauses wherever the keyboard is, and a ready-made song waits in the first scene', async () => {
  const shell = await open();
  const bar = barTools(shell), playing = shell.getByRole('group', { name: 'Playing' });
  const play = playing.getByRole('button', { name: 'Play', exact: true }), pause = playing.getByRole('button', { name: 'Pause', exact: true });
  // Export opened and closed again has the keyboard; clicking Play takes it back to the song.
  const share = shell.getByRole('button', { name: 'Export', exact: true });
  await share.click();
  await expect(shell.getByRole('menu')).toBeVisible();
  await shell.keyboard.press('Escape');
  await expect(share).toBeFocused();
  await play.click();
  await expect(pause).toBeVisible();
  await expect(share).not.toBeFocused();
  // On a button in the bar or on the page Space plays and pauses, and presses nothing.
  await share.focus();
  await shell.keyboard.press('Space');
  await expect(play).toBeVisible();
  await expect(shell.getByRole('menu')).toHaveCount(0);
  await place(shell, 'Mixer').focus();
  await shell.keyboard.press('Space');
  await expect(pause).toBeVisible();
  await expect(place(shell, 'Sound')).toHaveAttribute('aria-checked', 'true');
  // Where words are typed it is a space.
  await shell.getByRole('region', { name: 'Library' }).getByRole('searchbox').or(shell.getByRole('region', { name: 'Library' }).getByRole('textbox')).first().focus();
  await shell.keyboard.type('a b');
  await expect(pause).toBeVisible();
  await pause.click();

  await bar.getByRole('button', { name: 'Add', exact: true }).click();
  await shell.getByRole('menuitem', { name: 'New song from a template…' }).click();
  await shell.getByRole('menuitem', { name: 'Slow and wide' }).click();
  await expect(shell.getByRole('list', { name: 'Tracks' }).getByRole('listitem', { name: 'Half Time' })).toBeVisible();
  await bar.getByRole('button', { name: 'Play it live', exact: true }).click();
  const clips = shell.getByRole('grid', { name: 'Clips' });
  for (const part of ['Slow Lift', 'Falling Arp', 'Half Time']) await expect(clips.getByRole('button', { name: `Launch ${part}, scene 1` })).toBeVisible();
});
