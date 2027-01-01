import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPS } from '../apps';

/*
 * One wording for every command (docs/design/guide.md, Text, dates and numbers): sentence case in menus, right-click
 * menus, Ctrl+K, tips and buttons, as one tool's name shows in all of them. Names keep their capitals: an app's, and
 * those below. A new name of a place or a product joins the list; an ordinary word never does.
 */
const NAMES = new Set([
  ...APPS.flatMap((a) => a.name.split(' ')),
  // Mobius's own parts and places.
  'Mobius', 'Live', 'Foresight', 'Guide', 'Settings', 'Store', 'Workbench', 'Ability', 'Trash', 'Inbox', 'Favorites', 'Recents', 'Recently', 'Deleted', 'Today', 'Someday', 'Filters',
  'Clippings', 'Downloads', 'Library', 'Bookmarks', 'Subscriptions', 'Space', 'Session', 'Arrange', 'Main', 'Zen', 'Completed', 'Spaces', 'Home', 'Desk', 'Play',
  'Recycle', 'Pictures', 'Instrument', 'Stack', 'Groove', 'Pool', 'Hey',
  // A button a tip talks about.
  'Replace',
  // Other people's.
  'Excel', 'Word', 'PowerPoint', 'Markdown', 'Photoshop', 'React', 'Python', 'Lottie', 'Anki', 'Wikipedia', 'Finder', 'Explorer', 'Windows', 'Slack', 'Matrix', 'Teams', 'Telegram',
  'Microsoft', 'Google', 'Outlook', 'Dropbox', 'Nextcloud', 'Brave', 'Search', 'Open', 'Blender', 'Hugging', 'Face', 'KeePass', 'GitHub', 'Git',
]);

const src = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name);
  return e.isDirectory() ? walk(full) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [full] : [];
});

/** The words of a label that have a capital and should not. A one-letter word and an abbreviation (A, PDF) may have one. */
export const wrongCapitals = (label: string): string[] =>
  label.split(/[.:?!·›(]\s*/).flatMap((part) => part.split(/[\s/]+/).slice(1))
    .map((w) => w.replace(/[^\w'’-]/g, '').replace(/['’]s$/, ''))
    .filter((w) => /^[A-Z][a-z]+(-[A-Z]?[a-z]+)*$/.test(w) && !NAMES.has(w));

/** A command is its verb first: names of devices, presets and settings in the pro apps are not commands. */
const VERBS = /^(Add|Align|Ask|Assign|Back|Bring|Change|Choose|Clear|Close|Consolidate|Convert|Copy|Crop|Cut|Delete|Distribute|Download|Duplicate|Edit|Empty|Export|Extract|Find|Flatten|Fold|Freeze|Go|Group|Hide|Import|Insert|Invite|Join|Jump|Keep|Leave|Lock|Loop|Make|Mark|Merge|Message|Move|New|Next|Open|Paste|Pause|Pin|Play|Previous|Print|Put|Remove|Rename|Reopen|Reply|Reset|Restore|Resume|Save|Send|Separate|Set|Share|Show|Sort|Split|Start|Stop|Sync|Take|Turn|Undo|Unfold|Unfreeze|Ungroup|Unlock|Unpin|Use|Zoom)\b/;

describe('one wording for commands', () => {
  it('knows a name from an ordinary word', () => {
    expect(wrongCapitals('Close Other Windows Now')).toEqual(['Other', 'Now']);
    expect(wrongCapitals('Move to Trash')).toEqual([]);
    expect(wrongCapitals('Export as Excel (.xlsx)')).toEqual([]);
    expect(wrongCapitals('Print or save as PDF…')).toEqual([]);
  });

  it('every command is in sentence case', () => {
    const found = walk(src).filter((f) => !/preview|ui-sheet/.test(f)).flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(/\b(?:label|name|title|action|aria-label)(?::\s*|=\{?)(?:'([^'\n]+)'|"([^"\n]+)")|\? '([^'\n]+)' : '([^'\n]+)'/g)]
        .flatMap((m) => m.slice(1).filter((s): s is string => !!s))
        .filter((s) => s.length < 45 && VERBS.test(s) && wrongCapitals(s).length > 0)
        .map((s) => `${path.relative(src, file)}: ${s}`));
    expect(found).toEqual([]);
  });
});
