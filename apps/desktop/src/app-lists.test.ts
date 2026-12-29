import fs from 'node:fs';
import path from 'node:path';
import { APP_CARDS, DEFAULT_APP_ACCESS } from '@mobius/shared';
import { describe, expect, it } from 'vitest';
import { APPS, type AppId } from './apps';
import { hasAppAccess } from './settings/sections';
import { THINGS } from './things';

/*
 * An app missing from a list says nothing: its files have no name, its level in Settings is not there, Undo leaves it
 * showing the old page. So every list of apps is held against the apps there are, and an app left out on purpose has
 * its reason here. A list goes away when its last app has a card (docs/design/app-cards.md).
 */

const root = path.resolve(import.meta.dirname, '../../..');
const rust = (file: string) => fs.readFileSync(path.join(root, 'crates', file), 'utf8');
/** The words in a list in the engine's code, and those the cards add to it there. */
const list = (file: string, name: string): string[] => {
  const found = new RegExp(`(?:const|static) ${name}: \\[&str; \\d+\\] = \\[([^\\]]*)\\]`).exec(rust(file));
  if (!found) throw new Error(`${name} is not in ${file} any more: say here where it went`);
  return [...found[1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
};
const carded = APP_CARDS.map((c) => c.id), cardedThings = APP_CARDS.flatMap((c) => c.things);
const missing = (all: readonly string[], have: readonly string[], why: Record<string, string>) => all.filter((a) => !have.includes(a) && !(a in why));
/** A reason for something that is on the list after all, or for no app at all, is out of date. */
const needless = (all: readonly string[], have: readonly string[], why: Record<string, string>) => Object.keys(why).filter((a) => have.includes(a) || !all.includes(a));

const ids = APPS.map((a) => a.id);
const folders = THINGS.map((t) => t.folder);

const NOTHING_KEPT: Partial<Record<AppId, string>> = {
  agent: 'conversations are kept beside the settings, not in the workspace',
  mail: 'mail stays with its accounts',
  messages: 'chats stay with their accounts',
  files: 'shows every app’s files',
  browser: 'its bookmarks and tabs are lists of its own, and pages saved are opened by Files',
  passwords: 'its vault is sealed, and no change to it is ever listed',
  terminal: 'keeps nothing',
};
const NO_LEVEL: Partial<Record<AppId, string>> = {
  agent: 'is Mobius',
  files: 'each folder follows the level of the app it belongs to',
  passwords: 'Mobius cannot reach it at any level',
  terminal: 'commands are asked about every time, and what it printed goes with Code',
  wiki: 'is what Mobius keeps for the person: turned off with memory',
  views: 'a dashboard shows other apps’ things, each under that app’s level',
};
const NO_SYNC: Record<string, string> = { code: 'projects sync through their own repositories' };
const NOT_WAITED_FOR: Record<string, string> = {
  studio: 'its calls are called songs', reading: '', canvas: 'its calls are called paint', skills: 'changed by its own calls, each kept as a version', recordings: '',
};

describe('no app is missing from a list', () => {
  it('what each app keeps (things.ts)', () => {
    const have = THINGS.map((t) => t.app);
    expect(missing(ids, have, NOTHING_KEPT)).toEqual([]);
    expect(needless(ids, have, NOTHING_KEPT)).toEqual([]);
    expect(new Set(folders).size, 'one app a folder').toBe(folders.length);
  });

  it('what Mobius may do in it: the window, the engine and the words in Settings', () => {
    const have = Object.keys(DEFAULT_APP_ACCESS);
    expect(missing(ids, have, NO_LEVEL)).toEqual([]);
    expect(needless(ids, have, NO_LEVEL)).toEqual([]);
    expect([...list('mobius-store/src/preferences.rs', 'APPS_BY_HAND'), ...carded].sort()).toEqual([...have].sort());
    expect(have.filter((id) => !hasAppAccess(id))).toEqual([]);
    const grants = rust('mobius-host/src/assistant/access.rs');
    expect(have.filter((id) => !carded.includes(id) && !grants.includes(`"${id}" => (&[`))).toEqual([]);
  });

  it('what syncs with a server', () => {
    const have = [...list('mobius-sync/src/round.rs', 'FOLDERS_BY_HAND'), ...cardedThings.filter((t) => t.sync).map((t) => t.folder)];
    expect(missing(folders, have, NO_SYNC)).toEqual([]);
    expect(needless(folders, have, NO_SYNC)).toEqual([]);
  });

  it('whose own changes wait until the start of Mobius’s turn is kept', () => {
    const have = [...list('mobius-host/src/bridge.rs', 'APPS'), ...cardedThings.map((t) => t.calls)];
    expect(missing(folders, have, NOT_WAITED_FOR)).toEqual([]);
  });

  it('whose folder has one way to be written, so that a level in Settings holds', () => {
    expect(missing(folders, list('mobius-workspace/src/files/spelling.rs', 'FOLDERS'), {})).toEqual([]);
  });

  it('which app hears that Mobius, Undo or another program changed its file', () => {
    const undo = rust('mobius-host/src/bridge/steps.rs'), tools = rust('mobius-host/src/bridge/tools.rs'), outside = rust('mobius-host/src/bridge.rs');
    const byHand = folders.filter((f) => !cardedThings.some((t) => t.folder === f));
    /** The words of the function that does it, from its first line on. */
    const from = (code: string, start: string) => { const at = code.indexOf(start); expect(at, start).toBeGreaterThan(-1); return code.slice(at); };
    const hears = (code: string) => (f: string) => code.includes(`strip_prefix("${f}/")`) || code.includes(`starts_with("${f}/")`) || (f === 'calendar' && code.includes('calendar_of_path('));
    // Undo tells Paint that some picture changed, without saying which.
    expect(byHand.filter((f) => !hears(from(undo, 'fn reload_after_undo'))(f))).toEqual(['canvas']);
    expect(undo).toContain('"mobius:paint-changed"');
    expect(byHand.filter((f) => !hears(from(outside, 'let changed_outside'))(f))).toEqual([]);
    // Mobius writes text into files; these two are not text.
    expect(byHand.filter((f) => !hears(tools)(f))).toEqual(['databases', 'canvas']);
  });

  it('the name, the group and the level each card gives are the app’s own', () => {
    for (const card of APP_CARDS) {
      expect(ids, card.id).toContain(card.id);
      expect(card.id in DEFAULT_APP_ACCESS, card.id).toBe(!!card.mobius);
    }
  });
});
