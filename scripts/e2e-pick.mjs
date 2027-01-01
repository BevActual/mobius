#!/usr/bin/env node
// Which app tests a change needs, so that a pull request to one app doesn't wait for all of them. Every test still runs
// each night on main and before a release (docs/developers/testing.md, "Which app tests a pull request runs").
//   node scripts/e2e-pick.mjs <base> <head>     for the files changed between two commits
//   node scripts/e2e-pick.mjs --files <file>... for these files
//   node scripts/e2e-pick.mjs --spec "<path>…"  for test files asked for by hand
// Prints what was chosen and why. With GITHUB_OUTPUT set it also writes code, all, only and machines, for the workflow.
//
// What it does not know runs everything: a file is only left out of that by a line below that says whose it is.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const E2E = 'apps/desktop/e2e';
const SRC = 'apps/desktop/src';

/** The most machines a run takes, and how long each should have work for, in seconds. */
export const MACHINES = 7;
const EACH = 15 * 60;
/** Past this part of the whole, the rest is run too. */
const NEARLY_ALL = 0.7;

/** Run for every change to the app: that it starts, draws every app, stays quick, and that Mobius answers and works. */
export const ALWAYS = ['window/shell', 'window/core', 'window/frame', 'window/screens', 'window/a11y', 'window/speed', 'window/app-boundary', 'mobius/agent', 'mobius/trust'].map((f) => `${f}.spec.ts`);

/** The folder of an app whose id is another word (ids never change; people's files and settings hold them). */
const FOLDER_OF = { agent: 'home', skills: 'store', canvas: 'paint', studio: 'music', board: 'whiteboard', scene: '3d' };
/** What else a test calls an app's tools or files by. */
const ALSO = { database: ['db'], circuits: ['circuit'], photo: ['images'], docs: ['comments', 'papers'], files: ['drives'], video: ['clips'] };

/** The parts of Mobius that are no app, each with a folder of tests under e2e of its own. */
const AREAS = ['window', 'mobius', 'models', 'spaces', 'sync'];

/** Whose file is it? The first line that fits decides: a list of app folders and areas, or [] for what no app test sees. */
export const OWNERS = [
  // Never in the app the tests drive.
  [/^docs\/|\.md$|^site\/|^LICENSE$|^\.gitignore$/, () => []],
  [/^apps\/desktop\/src\/.*\.(test|fake)\.tsx?$/, () => []],
  [/^crates\/[^/]+\/tests\/|^crates\/.*\/testdata\/|^crates\/.*_tests\.rs$/, () => []],
  // The browser preview's stand-in for the engine, and types alone.
  [/^apps\/desktop\/src\/bridge\/preview[^/]*\.ts$/, () => []],
  [/^packages\/shared\/src\/(generated\/|.*\.test\.ts$)/, () => []],
  [/^scripts\/(?!e2e-)/, () => []],
  [/^\.github\/workflows\/(?!windows-)/, () => []],
  // The window's side of an app. Who uses the file is worked out from the imports.
  [/^apps\/desktop\/src\/apps\/([^/]+)\//, (m, file) => [m[1], ...usersOf(file)]],
  // What several apps use, and the parts of Mobius with tests of their own.
  [/^apps\/desktop\/src\/(common|ui)\//, (m, file) => usersOf(file)],
  [/^apps\/desktop\/src\/(settings|examples)\//, () => ['window']],
  [/^apps\/desktop\/src\/live\//, () => ['mobius']],
  [/^apps\/desktop\/src\/launcher\//, () => ['mobius', 'window']],
  [/^crates\/mobius-computers\/|^crates\/mobius-center\/src\/computer_use\/|^crates\/mobius-shell\/src\/computer_\w+\.rs$/, () => ['mobius']],
  [/^crates\/mobius-voice\//, () => ['mobius']],
  [/^crates\/mobius-runtime\/|^crates\/mobius-center\/src\/model\//, () => ['models', 'mobius']],
  [/^crates\/mobius-sync\/|^crates\/mobius-host\/src\/sync\//, () => ['sync', 'spaces']],
  [/^crates\/mobius-center\/src\/spaces\//, () => ['spaces', 'sync']],
  [/^apps\/desktop\/src\/bridge\/tauri\/(browser|calendar|code|files|mail|messages|notes|recorder|sheets)\.ts$/, (m) => [m[1]]],
  [/^apps\/desktop\/src\/bridge\/tauri\/media\.ts$/, () => ['media', 'music', 'photo', 'recorder', 'video']],
  [/^apps\/desktop\/src\/bridge\/tauri\/(projects|ways)\.ts$/, () => ['spaces']],
  [/^packages\/shared\/src\/ipc\/(calendar|code|files|mail|media|messages|notes|recorder|sheets)\.ts$/, (m) => [m[1]]],
  // An app's card: what it keeps and what Mobius may do there show in the window's lists and Settings too.
  [/^packages\/shared\/apps\/([^/]+)\.json$/, (m) => [homeOf(cards().find((c) => c.id === m[1]) ?? { id: m[1] }), 'window', 'mobius', 'spaces']],
  // The engine's side.
  [/^crates\/mobius-host\/src\/apps\/(?!mod\.rs)([^/]+?)(\.rs)?(\/|$)/, (m) => engineUsersOf(m[1])],
  [/^crates\/mobius-host\/src\/bridge\/calls\/(browser|cad|circuits|design|files|health|lab|maps|money|music|three_d)\.rs$/, (m) => [folder(m[1])]],
  [/^crates\/mobius-host\/src\/bridge\/calls\/(cards|forms|notebooks|pdf)\.rs$/, (m) => [{ cards: 'notes', forms: 'database', notebooks: 'code', pdf: 'docs' }[m[1]]]],
  [/^crates\/mobius-(code|database|mail)\//, (m) => engineUsersOf(m[1])],
  [/^crates\/mobius-(occt|stress)\//, () => ['cad']],
  [/^crates\/mobius-circuit\//, () => ['circuits']],
  [/^crates\/mobius-worlds\//, () => ['3d']],
  [/^crates\/mobius-play\//, () => []],
  [/^crates\/mobius-(plugins|plugin-link)\//, () => ['music']],
  [/^crates\/mobius-workspace\/src\/cad(_\w+)?\.rs$/, () => ['cad', 'circuits']],
  [/^crates\/mobius-workspace\/src\/(calendar|tasks|tasks_ical)\.rs$/, () => ['calendar', 'tasks', 'home']],
  [/^crates\/mobius-workspace\/src\/(sheets|sheet_\w+|formula|workbook|xlsx|xlsx_in)\.rs$/, () => ['sheets', 'database']],
  [/^crates\/mobius-workspace\/src\/(photos|raw)\.rs$/, () => ['photo']],
  [/^crates\/mobius-workspace\/src\/docx(_\w+)?\.rs$/, () => ['docs']],
  [/^crates\/mobius-workspace\/src\/pptx(_\w+)?\.rs$/, () => ['slides']],
  [/^crates\/mobius-workspace\/src\/(video|webm)\.rs$/, () => ['video', 'recorder']],
  [/^crates\/mobius-workspace\/src\/(paint|paint_tools)\.rs$/, () => ['paint', 'video']],
  [/^crates\/mobius-workspace\/src\/design\.rs$/, () => ['design']],
  [/^crates\/mobius-workspace\/src\/contacts\.rs$/, () => ['contacts', 'mail', 'messages']],
  [/^crates\/mobius-line\//, () => ['messages']],
  [/^crates\/mobius-workspace\/src\/recordings\.rs$/, () => ['recorder']],
  [/^crates\/mobius-workspace\/src\/(cloth|falls|grounds|letters|solids)\.rs$/, () => ['3d']],
  [/^crates\/mobius-workspace\/src\/(papers\/.*|papers\.rs|reading\/.*)$/, () => ['docs', 'browser']],
];

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const under = (dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map((f) => `${dir}/${String(f).replaceAll('\\', '/')}`);
const once = (work) => { let made; return () => (made ??= work()); };
const folder = (name) => (name === 'three_d' ? '3d' : name);

/** The apps' cards. */
const cards = once(() => fs.readdirSync(path.join(ROOT, 'packages/shared/apps')).map((file) => JSON.parse(read(`packages/shared/apps/${file}`))));

/** The folder an app is in. */
const homeOf = (a) => FOLDER_OF[a.modeOf ?? a.id] ?? a.modeOf ?? a.id;

/** The app folders, and every id and name that belongs to each: folded apps under the app they are in. */
export const apps = once(() => {
  const all = [...read(`${SRC}/apps.ts`).matchAll(/\{ id: '([^']+)', name: '([^']+)'(.*)\}/g)].map(([, id, name, rest]) => ({ id, name, modeOf: /modeOf: '([^']+)'/.exec(rest)?.[1] }));
  // The apps with a card have their name there.
  all.push(...cards());
  const out = Object.fromEntries(fs.readdirSync(path.join(ROOT, SRC, 'apps'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => [d.name, [d.name, ...(ALSO[d.name] ?? [])]]));
  for (const a of all) {
    const home = homeOf(a);
    if (!out[home]) throw new Error(`${a.name} has no folder in ${SRC}/apps: give its folder in FOLDER_OF, scripts/e2e-pick.mjs`);
    // Every test talks to the agent; that is not a reason to run it for Home.
    if (a.id !== 'agent') out[home].push(a.id, a.name);
  }
  return out;
});

/** The test files, as paths under e2e. */
export const specs = once(() => under(E2E).filter((f) => f.endsWith('.spec.ts')).map((f) => f.slice(E2E.length + 1)).sort());

/** Who imports each file of the window's code. */
const importers = once(() => {
  const files = under(SRC).filter((f) => /\.(tsx?|css)$/.test(f) && !/\.(test|fake)\./.test(f));
  const there = new Set(files);
  const out = new Map();
  for (const file of files) {
    for (const [, to] of read(file).matchAll(/(?:\bfrom |\bimport |\bimport\(|new URL\()['"](\.{1,2}\/[^'"?]+)/g)) {
      const at = path.posix.join(path.posix.dirname(file), to);
      const found = [at, `${at}.ts`, `${at}.tsx`, `${at}/index.ts`, `${at}/index.tsx`].find((f) => there.has(f));
      if (found) out.set(found, [...(out.get(found) ?? []), file]);
    }
  }
  return out;
});

/** The apps and areas that use a file, straight or through others. The window uses every app, so nothing is followed through it. */
function usersOf(file) {
  const seen = new Set([file]);
  const found = new Set();
  for (const f of seen) {
    const [, part, app] = /^apps\/desktop\/src\/([^/]+)\/(?:([^/]+)\/)?/.exec(f) ?? [];
    if (part === 'apps') found.add(app);
    else if (part !== 'common' && part !== 'ui') {
      found.add(['mobius', 'live', 'launcher', 'review', 'composer'].includes(part) ? 'mobius' : 'window');
      continue;
    }
    // Of an app's own files the window only shows the app: that says nothing about the window's own tests.
    for (const by of importers().get(f) ?? []) if (part !== 'apps' || /^apps\/desktop\/src\/(apps|common|ui)\//.test(by)) seen.add(by);
  }
  return [...found];
}

/** An app's engine code, and the apps whose engine code uses it. */
function engineUsersOf(name) {
  const dir = 'crates/mobius-host/src/apps';
  const uses = new RegExp(`\\bapps::(?:\\{[^}]*\\b)?${name}\\b`);
  const by = under(dir).filter((f) => f.endsWith('.rs') && uses.test(read(f))).map((f) => f.slice(dir.length + 1).split('/')[0].replace(/\.rs$/, ''));
  return [...new Set([name, ...by])].filter((n) => n !== 'mod').map(folder);
}

/** The test files that have to do with an app: its own, and any that names it, its files or its tools. */
function specsOf(app) {
  if (AREAS.includes(app)) return specs().filter((f) => f.startsWith(`${app}/`));
  const names = [...new Set(apps()[app])].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const named = new RegExp(`['"\`/](?:${names})s?['"\`/.]`, 'i');
  return specs().filter((f) => f.startsWith(`apps/${app}/`) || named.test(read(`${E2E}/${f}`)));
}

/** The tests that use a helper or a stand-in service of theirs, straight or through another. */
function specsUsing(file) {
  const all = under(E2E).filter((f) => /\.(ts|js|mjs|cjs)$/.test(f));
  const seen = new Set([file]);
  for (const f of seen) {
    if (f.endsWith('.spec.ts')) continue;
    const name = path.posix.basename(f).replace(/\.\w+$/, '');
    for (const by of all) if (new RegExp(`[/'"\`]${name}(\\.\\w+)?['"\`]`).test(read(by))) seen.add(by);
  }
  return [...seen].filter((f) => f.endsWith('.spec.ts')).map((f) => f.slice(E2E.length + 1));
}

const everything = (why) => ({ code: true, all: true, files: specs(), why });

/** The lists of what Mobius is built from. */
const PARTS = /(^|\/)(Cargo\.(lock|toml)|package(-lock)?\.json)$/;

/**
 * What a change to these files needs: { code, all, files, why }. `code` false: no app test at all. `onlyAdded` are the
 * files that lost no line: a library that is new there reaches only the code that uses it, and that code changed too.
 * One that changed its version may be anywhere.
 */
export function pick(changed, onlyAdded = new Set()) {
  const chosen = new Set();
  const touched = new Set();
  // `app`: something in Mobius itself changed, and not only its tests.
  let app = false;
  for (const file of changed) {
    if (file.startsWith(`${E2E}/`)) {
      // A test that was taken away has nothing left to run.
      const gone = file.endsWith('.spec.ts') && !specs().includes(file.slice(E2E.length + 1));
      const using = gone ? [] : specsUsing(file);
      if (!gone && !using.length) return everything(`${file} is not known to any test`);
      for (const f of using) chosen.add(f);
      continue;
    }
    if (PARTS.test(file) && onlyAdded.has(file)) { app = true; continue; }
    const owner = OWNERS.find(([pattern]) => pattern.test(file));
    const mine = owner?.[1](owner[0].exec(file), file);
    // An app with no folder yet, or no longer, is not known either.
    if (!mine || mine.some((a) => !apps()[a] && !AREAS.includes(a))) return everything(`${file} is used by all of Mobius`);
    for (const a of mine) { touched.add(a); app = true; }
  }
  if (!app && !chosen.size) return { code: false, all: false, files: [], why: 'Nothing the app tests see changed' };
  for (const a of touched) for (const f of specsOf(a)) chosen.add(f);
  if (app) for (const f of ALWAYS) chosen.add(f);
  const files = [...chosen].sort();
  const why = !app ? 'Only tests changed' : `Touched: ${[...touched].sort().join(', ') || 'what Mobius is built from'}`;
  return seconds(files) > seconds(specs()) * NEARLY_ALL ? everything(`${why}, which is nearly everything`) : { code: true, all: false, files, why };
}

const times = once(() => JSON.parse(read('scripts/e2e-times.json')));
/** How long these test files take together. A file without a time counts as a minute. */
export const seconds = (files) => files.reduce((sum, f) => sum + (times()[path.posix.basename(f)] ?? 60), 0);
/** How many machines to share them over. */
export const machines = (files) => Math.min(MACHINES, files.length, Math.max(1, Math.ceil(seconds(files) / EACH)));

function main(args) {
  let found;
  if (args[0] === '--spec') {
    const asked = args[1].split(/\s+/).filter(Boolean).map((s) => s.replaceAll('\\', '/').replace(/:\d+$/, '').replace(/^e2e\//, ''));
    const files = specs().filter((f) => asked.some((a) => f.includes(a)));
    found = { code: true, all: false, files: files.length ? files : specs(), why: 'Asked for by hand' };
  } else {
    // Lines added, lines taken away, file. A picture has a dash for both.
    const lines = args[0] === '--files' ? args.slice(1).map((f) => ['-', '-', f]) : execFileSync('git', ['diff', '--numstat', '--no-renames', '-z', `${args[0]}...${args[1]}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean).map((l) => l.split('\t'));
    if (!lines.length) throw new Error('no changed files');
    found = pick(lines.map(([, , f]) => f), new Set(lines.filter(([, gone]) => gone === '0').map(([, , f]) => f)));
  }
  const of = found.code ? machines(found.files) : 0;
  console.log(`${found.why}.\n${found.all ? 'Every app test' : `${found.files.length} of ${specs().length} test files`}, about ${Math.round(seconds(found.files) / 60)} minutes of tests on ${of} machine${of === 1 ? '' : 's'}.${found.all ? '' : `\n  ${found.files.join('\n  ')}`}`);
  if (process.env.GITHUB_OUTPUT) {
    const list = JSON.stringify(Array.from({ length: of }, (_, i) => i + 1));
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `code=${found.code}\nall=${found.all}\nof=${of}\nmachines=${list}\nonly=${found.all ? '' : found.files.join(' ')}\n`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 2; }
}
