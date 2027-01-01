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
 * its reason here. Most lists are read from the cards (docs/design/app-cards.md).
 */

const root = path.resolve(import.meta.dirname, '../../..');
const rust = (file: string) => fs.readFileSync(path.join(root, 'crates', file), 'utf8');
/** The words in a list in the engine's code. */
const list = (file: string, name: string): string[] => {
  const found = new RegExp(`(?:const|static) ${name}: \\[&str; \\d+\\] = \\[([^\\]]*)\\]`).exec(rust(file));
  if (!found) throw new Error(`${name} is not in ${file} any more: say here where it went`);
  return [...found[1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
};
const cardedThings = APP_CARDS.flatMap((c) => c.things);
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
const NO_SYNC: Record<string, string> = { code: 'projects sync through their own repositories', health: 'what someone eats and weighs stays on their own computer unless they ask' };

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
    expect(APP_CARDS.filter((c) => c.mobius).map((c) => c.id).sort()).toEqual([...have].sort());
    expect(have.filter((id) => !hasAppAccess(id))).toEqual([]);
  });

  it('what syncs with a server', () => {
    const have = cardedThings.filter((t) => t.sync).map((t) => t.folder);
    expect(missing(folders, have, NO_SYNC)).toEqual([]);
    expect(needless(folders, have, NO_SYNC)).toEqual([]);
  });

  it('whose folder has one way to be written, so that a level in Settings holds', () => {
    expect(missing(folders, list('mobius-workspace/src/files/spelling.rs', 'FOLDERS'), {})).toEqual([]);
  });

  it('the name, the group and the level each card gives are the app’s own', () => {
    for (const card of APP_CARDS) {
      expect(ids, card.id).toContain(card.id);
      expect(card.id in DEFAULT_APP_ACCESS, card.id).toBe(!!card.mobius);
    }
  });
});
