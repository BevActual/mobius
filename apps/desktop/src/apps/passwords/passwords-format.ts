/**
 * Passwords (docs/design/new-apps.md, docs/apps/browse-and-find.md#passwords): what the window works out itself.
 * The vault is opened and kept by the host (crates/mobius-host/src/apps/passwords/passwords.rs); the window is given entries
 * without their passwords, and asks for one only when the person wants to see it.
 */

export interface VaultInfo {
  name: string;
  path: string;
  /** Whether the file is where the list says. */
  there: boolean;
  /** The key file it opens with as well as its password (its file name), and whether that file is there now. */
  keyFile?: string | null;
  keyFileThere?: boolean | null;
  /** Kept in the workspace's synced folder, so it reaches the person's other computers. */
  synced?: boolean;
}

export interface Vaults {
  vaults: VaultInfo[];
  /** The open vault's place in the list, or null when all are locked. */
  open: number | null;
  lockMinutes: number;
}

export interface PasswordGroup {
  id: string;
  name: string;
  parent: string | null;
}

export interface PasswordEntry {
  id: string;
  /** Its group, or null at the top. */
  group: string | null;
  title: string;
  username: string;
  url: string;
  notes: string;
  tags: string[];
  hasPassword: boolean;
  hasOtp: boolean;
  modified: string | null;
  expires: string | null;
  /** When it was last shown, copied or filled in; null when it never was. Kept inside the vault. */
  used?: string | null;
}

export interface VaultContents {
  name: string;
  groups: PasswordGroup[];
  entries: PasswordEntry[];
}

/** What a change to an entry sends: a field left out stays as it is. */
export interface EntryChange {
  id?: string;
  group?: string | null;
  title?: string;
  username?: string;
  url?: string;
  notes?: string;
  tags?: string[];
  password?: string;
  /** An `otpauth://` address or a base32 secret; empty takes the code away. */
  otp?: string;
}

// ---- the generator -------------------------------------------------------------------------------------------------

export interface GeneratorChoice {
  kind: 'characters' | 'words';
  /** Characters, or words. */
  length: number;
  digits: boolean;
  symbols: boolean;
}

export const DEFAULT_GENERATOR: GeneratorChoice = { kind: 'characters', length: 20, digits: true, symbols: true };

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!#$%&*+-=?@^_~';

/** A short list of plain, distinct English words for passphrases (each about 8.4 bits). */
export const WORDS = (
  'acorn adapt agile alarm album alley amber ample angle ankle apple apron arena armor arrow aspen atlas attic audio autumn avid award bacon badge bagel baker balmy bamboo banjo barn basil basin batch beach beam bean ' +
  'bench berry bike birch bison blade blank blaze bloom blues board bonus boost boots bowl brave bread brick brisk broom brush bucket bugle bunny cabin cable cactus camel camp candle canoe canyon cargo carrot ' +
  'castle cedar cello chalk charm cheek cherry chess chief chimp cider cinema civic clay cliff clock cloud clover coast cobalt cocoa comet coral corner cotton couch cove crane crater crisp crown cubic cumin ' +
  'daisy dance dawn delta denim desk diary dingo dock dolphin donut dove dragon drift drum dune eagle easel echo elbow elder ember emerald engine epic falcon fable fancy feast fern ferry fiddle field fig ' +
  'finch fjord flame flint flora flute focus forest fossil fox frost fudge gala garden garlic gecko gentle ginger glade glide globe glove gold goose grape gravy green grove guitar gulf habit harbor harp hazel ' +
  'heron hiker honey hoop horizon humble husky igloo index inlet iris island ivory jacket jade jaguar jasmine jelly jewel jolly juice jungle kayak kettle kiwi koala ladder lagoon lake lantern lark lava lemon ' +
  'lilac linen lizard llama lobster lotus lunar lyric magnet mango maple marble meadow melon mint mocha monk moose mosaic moss motor mural nectar needle nest noble north nutmeg oasis ocean olive onion opal ' +
  'orbit orchid otter oven owl oyster paddle palm panda paper parade peach pearl pebble pecan pepper piano pickle pilot pine pixel plaza plum polar pond poppy prism pumpkin quail quartz quiet quill rabbit ' +
  'radar radish rain ranch raven reef ribbon ridge river robin rocket rose ruby saddle saffron salmon sandal satin scarf shell shore silk sketch sled slope snow sofa solar sonnet spark spice spruce squid ' +
  'stone storm straw sugar summit sunny swan syrup table tango thistle thunder tiger timber toast topaz torch tulip tundra turtle umbrella unity valley vanilla velvet violet violin walnut walrus willow wind ' +
  'winter wizard wombat yacht yarn yodel zebra zephyr zinc'
).split(' ');

/** A random whole number below `n`, evenly spread (no modulo bias). */
export function randomBelow(n: number, random: (bytes: Uint32Array) => Uint32Array = (b) => crypto.getRandomValues(b)): number {
  if (n <= 1) return 0;
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const one = new Uint32Array(1);
  for (;;) {
    random(one);
    if (one[0]! < limit) return one[0]! % n;
  }
}

/** A new password (or passphrase) as chosen. Each kind of character asked for appears at least once. */
export function generate(choice: GeneratorChoice, random?: (bytes: Uint32Array) => Uint32Array): string {
  if (choice.kind === 'words') {
    const count = Math.max(3, Math.min(12, Math.round(choice.length)));
    const words = Array.from({ length: count }, () => WORDS[randomBelow(WORDS.length, random)]!);
    if (choice.digits) words[randomBelow(count, random)] += String(randomBelow(10, random));
    return words.join(choice.symbols ? '-' : ' ');
  }
  const length = Math.max(8, Math.min(128, Math.round(choice.length)));
  const sets = [LOWER, UPPER, ...(choice.digits ? [DIGITS] : []), ...(choice.symbols ? [SYMBOLS] : [])];
  const all = sets.join('');
  for (;;) {
    const out = Array.from({ length }, () => all[randomBelow(all.length, random)]!).join('');
    if (sets.every((set) => [...out].some((c) => set.includes(c)))) return out;
  }
}

/** Roughly how many bits of guessing a password takes, from what kinds of character it uses and its length. */
export function strengthBits(password: string): number {
  if (!password) return 0;
  const words = password.split(/[\s-]+/).filter(Boolean);
  if (words.length >= 3 && words.every((w) => WORDS.includes(w.replace(/\d$/, '')))) return Math.round(words.length * Math.log2(WORDS.length));
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^a-zA-Z\d]/.test(password)) pool += 33;
  // Repeats and runs count for less.
  const distinct = new Set(password).size;
  const length = Math.min(password.length, distinct * 2);
  return Math.round(length * Math.log2(Math.max(pool, 2)));
}

/** A strength in words, for the meter. */
export function strengthWords(bits: number): 'Weak' | 'Fair' | 'Strong' | 'Very strong' {
  return bits < 45 ? 'Weak' : bits < 64 ? 'Fair' : bits < 90 ? 'Strong' : 'Very strong';
}

// ---- finding --------------------------------------------------------------------------------------------------------

/** A web address's site, without `www.`: what an entry is found by. */
export function siteOf(url: string): string {
  const t = url.trim();
  if (!t) return '';
  try {
    return new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(t) ? t : `https://${t}`).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** How many entries stand under Used lately, and for how many days after their last use. */
const LATELY = 8;
const LATELY_DAYS = 60;

/** A list with those used lately taken out to go first, the newest first; the rest keep their order. */
export function usedLately(entries: readonly PasswordEntry[], now = Date.now()): { lately: PasswordEntry[]; rest: PasswordEntry[] } {
  const at = (e: PasswordEntry) => (e.used ? Date.parse(e.used) : NaN);
  const lately = entries.filter((e) => now - at(e) < LATELY_DAYS * 86_400_000).sort((a, b) => at(b) - at(a)).slice(0, LATELY);
  const first = new Set(lately);
  return { lately, rest: entries.filter((e) => !first.has(e)) };
}

/** Entries that match the search (title, user name, site, tags), titles first. */
export function findEntries(entries: readonly PasswordEntry[], query: string): PasswordEntry[] {
  const q = query.trim().toLowerCase();
  const sorted = [...entries].sort((a, b) => (a.title || siteOf(a.url)).localeCompare(b.title || siteOf(b.url)));
  if (!q) return sorted;
  const score = (e: PasswordEntry) => (e.title.toLowerCase().startsWith(q) ? 0 : e.title.toLowerCase().includes(q) ? 1 : siteOf(e.url).includes(q) ? 2 : e.username.toLowerCase().includes(q) ? 3 : e.tags.some((t) => t.toLowerCase().includes(q)) ? 4 : 9);
  return sorted.map((e) => [e, score(e)] as const).filter(([, s]) => s < 9).sort((a, b) => a[1] - b[1]).map(([e]) => e);
}

/** A group and every group inside it. */
export function groupAndBelow(groups: readonly PasswordGroup[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const g of groups) if (g.parent && out.has(g.parent) && !out.has(g.id)) { out.add(g.id); grew = true; }
  }
  return out;
}

/** The title an entry shows: its own, else its site, else its user name. */
export function entryTitle(e: Pick<PasswordEntry, 'title' | 'url' | 'username'>): string {
  return e.title.trim() || siteOf(e.url) || e.username || 'Untitled';
}

/** What the security check found for one entry, most serious first, in words; empty when it is fine. */
export function issuesOf(check: { weak: boolean; reused: number; breached: number | null } | undefined): string[] {
  if (!check) return [];
  const out: string[] = [];
  if (check.breached) out.push(check.breached === 1 ? 'Found in a data breach' : `Found in data breaches ${check.breached.toLocaleString()} times`);
  if (check.reused > 0) out.push(check.reused === 1 ? 'Also used for 1 other entry' : `Also used for ${check.reused} other entries`);
  if (check.weak) out.push('Weak');
  return out;
}

/** How serious an entry's findings are, for ordering: breached, then reused, then weak. */
export const issueRank = (check: { weak: boolean; reused: number; breached: number | null } | undefined): number =>
  !check ? 0 : (check.breached ? 4 : 0) + (check.reused > 0 ? 2 : 0) + (check.weak ? 1 : 0);

/** The most serious finding in one word, for the list's chip. */
export const issueChip = (check: { weak: boolean; reused: number; breached: number | null } | undefined): string =>
  !check ? '' : check.breached ? 'Breached' : check.reused > 0 ? 'Reused' : check.weak ? 'Weak' : '';
