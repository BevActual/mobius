// Makes the Windows installer: writes made.nsh (the version, the files, how to sign) and runs makensis on
// crates/mobius-shell/windows/installer/mobius.nsi. scripts/package.mjs calls it in its bundle stage.
//
// makensis and its one extra plug-in are downloaded once into target/nsis, each checked against the hash below. On Linux
// the system's own makensis is used (apt install nsis), which is enough to try the script; what ships is made on Windows.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'crates', 'mobius-shell', 'windows', 'installer');

// The versions Tauri's bundler used for Mobius up to 0.1.55.
const NSIS = {
  url: 'https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.13/nsis-3.13.zip',
  sha256: 'ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8',
};
const PLUGIN = {
  url: 'https://github.com/tauri-apps/nsis-tauri-utils/releases/download/nsis_tauri_utils-v0.5.3/nsis_tauri_utils.dll',
  sha256: '5ba143b5db4a87d32d6e7802e033330aae56cbceabe0d1e3ba41948385ad4709',
};
// NSIS's plug-ins that mobius.nsi uses: the installer unpacks and loads them, so they are signed like the rest.
const USED = ['System.dll', 'nsDialogs.dll', 'nsExec.dll'];

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

async function download({ url, sha256: expected }, to) {
  if (fs.existsSync(to) && sha256(fs.readFileSync(to)) === expected) return;
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}.`);
  const data = Buffer.from(await answer.arrayBuffer());
  const got = sha256(data);
  if (got !== expected) throw new Error(`${url} is not the file it was: SHA-256 ${got}, expected ${expected}.`);
  fs.writeFileSync(to, data);
}

/** makensis, the folder of its own plug-ins, and the extra plug-in; downloaded into `folder` when they are not there. */
export async function nsisTools(folder = path.join(root, 'target', 'nsis')) {
  fs.mkdirSync(folder, { recursive: true });
  const plugin = path.join(folder, 'nsis_tauri_utils.dll');
  await download(PLUGIN, plugin);
  if (process.platform !== 'win32') return { makensis: 'makensis', plugins: '/usr/share/nsis/Plugins/x86-unicode', plugin };
  const zip = path.join(folder, 'nsis.zip');
  await download(NSIS, zip);
  // Unpacked afresh each time, so that only what the hash covers runs.
  const unpacked = path.join(folder, 'nsis-3.13');
  fs.rmSync(unpacked, { recursive: true, force: true });
  execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', folder], { stdio: 'inherit' });
  return { makensis: path.join(unpacked, 'makensis.exe'), plugins: path.join(unpacked, 'Plugins', 'x86-unicode'), plugin };
}

/** Text as it may stand between double quotes in a script: `$` would begin a variable there. */
const plain = (text) => {
  if (/["'$\r\n]/.test(text)) throw new Error(`Not a name the installer can hold: ${text}`);
  return text;
};

/**
 * made.nsh. `files` are what goes beside the program: `from` a file here, `to` its place under the install folder, with `/`.
 * `sign` is the command that signs one file, as words, where `%1` stands for the file.
 */
export function madeScript({ version, program, files, plugins, sign, out }) {
  const seen = new Set(['mobius-shell.exe', 'uninstall.exe']);
  for (const { to } of files) {
    if (to.startsWith('/') || /\\|:|(^|\/)\.\.?(\/|$)/.test(to)) throw new Error(`Not a place inside the install folder: ${to}`);
    if (seen.has(to.toLowerCase())) throw new Error(`Two files for one place: ${to}`);
    seen.add(to.toLowerCase());
  }
  const sorted = [...files].sort((a, b) => (a.to < b.to ? -1 : 1));
  const folders = [...new Set(sorted.flatMap(({ to }) => to.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))))].sort();
  const place = (to) => plain(to).replaceAll('/', '\\');
  const size = [program, ...files.map((f) => f.from)].reduce((sum, file) => sum + fs.statSync(file).size, 0);
  const define = (name, value) => `!define ${name} "${plain(value)}"`;
  const lines = [
    '; Written by scripts/installer.mjs for one build.',
    define('VERSION', version),
    define('VERSIONWITHBUILD', `${version.split('-')[0]}.0`),
    // What Installed apps shows, in KB.
    define('ESTIMATEDSIZE', String(Math.floor(size / 1024))),
    define('INSTALLERDIR', script),
    define('SHELLPROGRAM', program),
    define('PLUGINS', plugins),
    define('OUTFILE', out),
  ];
  if (sign) {
    // Quoted only where needed: Windows' cmd takes the outer quotes off a line that begins with one.
    if (/\s/.test(sign[0])) throw new Error(`The signing program needs a name without spaces: ${sign[0]}`);
    lines.push(`!define SIGN '${sign.map((word) => (word === '%1' || /\s/.test(word) ? `"${plain(word)}"` : plain(word))).join(' ')}'`);
  }
  lines.push(
    '!macro MOBIUS_PUT_FILES',
    ...folders.map((folder) => `  CreateDirectory "$INSTDIR\\${place(folder)}"`),
    ...sorted.map(({ from, to }) => `  File /a "/oname=${place(to)}" "${plain(from)}"`),
    '!macroend',
    '!macro MOBIUS_REMOVE_FILES',
    ...sorted.map(({ to }) => `  Delete "$INSTDIR\\${place(to)}"`),
    '  Delete "$INSTDIR\\uninstall.exe"',
    // The deepest first: a folder goes only when it is empty.
    ...[...folders].reverse().map((folder) => `  RMDir /REBOOTOK "$INSTDIR\\${place(folder)}"`),
    '!macroend',
  );
  return `${lines.join('\n')}\n`;
}

/** Makes the installer at `out`. With `sign`, the plug-ins, the uninstaller and the installer itself are signed too. */
export async function makeInstaller({ version, program, files, sign, out, tools }) {
  const { makensis, plugins, plugin } = tools ?? (await nsisTools());
  const work = path.join(path.dirname(out), 'work');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const run = (file) => execFileSync(sign[0], sign.slice(1).map((word) => (word === '%1' ? file : word)), { stdio: 'inherit' });

  // Copies, so that what was downloaded stays as it was checked.
  const extra = path.join(work, 'plugins');
  fs.mkdirSync(extra);
  fs.copyFileSync(plugin, path.join(extra, 'nsis_tauri_utils.dll'));
  for (const name of USED) fs.copyFileSync(path.join(plugins, name), path.join(extra, name));
  if (sign) for (const name of fs.readdirSync(extra)) run(path.join(extra, name));

  const made = path.join(work, 'mobius-setup.exe');
  const text = madeScript({ version, program, files, plugins: extra, sign, out: made });
  fs.writeFileSync(path.join(work, 'made.nsh'), `\ufeff${text}`);
  // Another NSIS's folders, set in the environment, must not be read in place of the one that was checked.
  const { NSISDIR: _dir, NSISCONFDIR: _conf, ...env } = process.env;
  execFileSync(makensis, ['-INPUTCHARSET', 'UTF8', '-OUTPUTCHARSET', 'UTF8', '-V2', '-NOCD', path.join(script, 'mobius.nsi')], { cwd: work, env, stdio: 'inherit' });
  if (sign) run(made);
  fs.rmSync(out, { force: true });
  fs.renameSync(made, out);
  fs.rmSync(work, { recursive: true, force: true });
  return out;
}

// `node scripts/installer.mjs`: an installer of three small files, to see within a minute that the script and the tools work.
// It is thrown away. The package check begins with it, as the programs of a real one take an hour and more to build.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { default: os } = await import('node:os');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-installer-'));
  const file = (name) => {
    const at = path.join(folder, name);
    fs.writeFileSync(at, name);
    return at;
  };
  try {
    const files = [{ from: file('beside.txt'), to: 'beside.txt' }, { from: file('within.txt'), to: 'locales/within.txt' }];
    const out = await makeInstaller({ version: '0.0.1', program: file('program.txt'), files, out: path.join(folder, 'made', 'setup.exe') });
    console.log(`› the installer's script works: ${fs.statSync(out).size} bytes`);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
