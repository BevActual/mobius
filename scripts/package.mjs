// Builds the Mobius installer: the interface, the core and mobius-inert-mcp, and the shell with both beside it, then
// the installer: on Windows Mobius's own (scripts/installer.mjs), elsewhere Tauri's bundler.
//
//   npm run package                  the installer for this computer (on Windows: NSIS, per-user)
//   npm run package -- --version 0.2.0   the same, as that version (the release workflow passes the tag's)
//   npm run package -- --stage build     the programs only (the shell, the core, mobius-inert-mcp), not the installer
//   npm run package -- --stage bundle    the installer, from programs already built
//
// The release workflow builds in two stages so it can sign the programs between them; the bundle stage signs what is
// not signed yet, the uninstaller and the installer (MOBIUS_SIGN_WINDOWS, below).
//
// On Windows the installed shell is CEF's bootstrap program, renamed mobius-shell.exe, with the shell itself beside it as
// mobius-shell.dll: only the bootstrap can start Chromium's sandbox, so pages run sandboxed (docs/design/cef-sandbox.md).
// The build stage makes that pair from the shell's DLL and CEF's bootstrap.exe; the plain program stays for development.
//
// On Windows the shell carries Chromium (CEF) for the Browser's tabs. Its build puts the CEF files beside the shell in
// target/release; the build stage copies the ones that ship into target/cef-bundle (where the release workflow signs the
// DLLs that are not already signed), and the bundle stage installs them beside the shell.
//
// The updater only accepts what is signed with the key whose public half is in crates/mobius-shell/tauri.conf.json:
// set TAURI_SIGNING_PRIVATE_KEY (the key itself, or the path to its file) and TAURI_SIGNING_PRIVATE_KEY_PASSWORD
// (empty if it has none). Without it the installer is still built, but not the files the updater reads.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shell = path.join(root, 'crates', 'mobius-shell');
const args = process.argv.slice(2);
const versionAt = args.indexOf('--version');
const version = versionAt >= 0 ? args[versionAt + 1] : undefined;
if (version !== undefined && !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Not a version: ${version}`);
// Read while the shell and the core are built, for Settings, About (mobius_core::VERSION).
if (version) process.env.MOBIUS_VERSION = version;
const stageAt = args.indexOf('--stage');
const stage = stageAt >= 0 ? args[stageAt + 1] : 'all';
if (!['all', 'build', 'bundle'].includes(stage)) throw new Error(`Not a stage: ${stage} (build, bundle, or leave it out for both)`);

const run = (cmd, cmdArgs, cwd = root, env = process.env) => execFileSync(cmd, cmdArgs, { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' });

// The target the core is built for: the bundler looks for the core under this name and installs it as mobius-cored.
const host = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/^host: (.+)$/m)?.[1]?.trim();
if (!host) throw new Error('rustc did not say which target it builds for.');
const exe = process.platform === 'win32' ? '.exe' : '';

if (stage !== 'bundle') {
  console.log('› the interface');
  run('npm', ['run', 'build', '-w', '@mobius/desktop']);
  console.log('› the core, the inert tool server the Claude Code and Copilot connections start beside it, and the program CAD’s kernel runs in');
  run('cargo', ['build', '--release', '-p', 'mobius-cored', '--bin', 'mobius-cored', '-p', 'mobius-claude', '--bin', 'mobius-inert-mcp', '-p', 'mobius-occt', '--bin', 'mobius-cad']);
  fs.mkdirSync(path.join(shell, 'binaries'), { recursive: true });
  // Each goes in under the name the bundler looks for; it installs them beside the shell without the target.
  for (const bin of ['mobius-cored', 'mobius-inert-mcp', 'mobius-cad']) {
    fs.copyFileSync(path.join(root, 'target', 'release', `${bin}${exe}`), path.join(shell, 'binaries', `${bin}-${host}${exe}`));
  }
  // The plug-in host (docs/design/plugins.md): its own workspace, so it builds into its own target folder.
  console.log('› the plug-in host, which runs each plug-in in a process of its own');
  const plugins = path.join(root, 'crates', 'mobius-plugins');
  run('cargo', ['build', '--release', '--locked', '--manifest-path', path.join(plugins, 'Cargo.toml'), '--bin', 'mobius-plugins']);
  fs.copyFileSync(path.join(plugins, 'target', 'release', `mobius-plugins${exe}`), path.join(shell, 'binaries', `mobius-plugins-${host}${exe}`));
}

console.log(stage === 'build' ? '› the shell' : stage === 'bundle' ? '› the installer' : '› the shell and the installer');
// What changes for this build (its version; no updater files without a key), as a file: a command line on Windows
// does not keep JSON's quotes.
const env = { ...process.env };
const overrides = {};
if (version) overrides.version = version;
// Signing for the updater: without a key, build the installer alone and say so.
if (!env.TAURI_SIGNING_PRIVATE_KEY) {
  console.warn('! TAURI_SIGNING_PRIVATE_KEY is not set: the installer is built, but not the signed files the updater reads.');
  overrides.bundle = { createUpdaterArtifacts: false };
}
const overridesFile = path.join(root, 'target', 'package-overrides.json');
fs.mkdirSync(path.dirname(overridesFile), { recursive: true });
fs.writeFileSync(overridesFile, JSON.stringify(overrides));
const configs = ['--config', path.join(shell, 'tauri.release.conf.json'), '--config', overridesFile];
const bundles = process.platform === 'darwin' ? ['--bundles', 'app,dmg'] : ['--bundles', 'appimage,deb'];

// Chromium's files, as they ship: its libraries, data and resource packs, and the locale packs. Not the link libraries,
// CMake files or the sandbox bootstrap programs CEF's archive also holds.
const release = path.join(root, 'target', 'release');
const cefBundle = path.join(root, 'target', 'cef-bundle');
// The shell's own DLLs are not Chromium's: sandboxShell puts the one that ships in place.
const ships = (name) => (/\.(dll|pak|dat|bin)$/i.test(name) || name === 'vk_swiftshader_icd.json') && !/^mobius[-_]shell/i.test(name);
const stageChromium = () => {
  if (process.platform !== 'win32') return;
  if (!fs.existsSync(path.join(release, 'libcef.dll'))) throw new Error('libcef.dll is not in target/release: the shell was built without Chromium (the cef feature).');
  fs.rmSync(cefBundle, { recursive: true, force: true });
  fs.mkdirSync(path.join(cefBundle, 'locales'), { recursive: true });
  const files = fs.readdirSync(release).filter((name) => ships(name) && fs.statSync(path.join(release, name)).isFile());
  for (const name of files) fs.copyFileSync(path.join(release, name), path.join(cefBundle, name));
  for (const name of fs.readdirSync(path.join(release, 'locales')).filter((n) => n.endsWith('.pak'))) {
    fs.copyFileSync(path.join(release, 'locales', name), path.join(cefBundle, 'locales', name));
  }
  console.log(`› Chromium's files for the installer: ${files.join(', ')} and locales/`);
};

// CAD's kernel (Open CASCADE, LGPL, loaded at run time): scripts/build-occt.ps1 stages it in target/occt-bundle, and the
// installer puts it in an occt folder beside the programs, where crates/mobius-occt looks. Without it CAD still works and
// says STEP is not available; the release workflow always builds it.
const occtBundle = path.join(root, 'target', 'occt-bundle');

// Windows: everything the installer puts beside the shell, and where: the core and the programs beside it, the licences
// (bundle.resources in tauri.conf.json, which macOS and Linux read too), Chromium's files and CAD's kernel.
const windowsFiles = (conf) => {
  if (!fs.existsSync(path.join(cefBundle, 'libcef.dll'))) throw new Error('target/cef-bundle has no libcef.dll: run the build stage first.');
  const within = (folder, to = '') =>
    fs.readdirSync(folder, { withFileTypes: true }).filter((one) => one.isFile()).map(({ name }) => ({ from: path.join(folder, name), to: `${to}${name}` }));
  const { bundle } = JSON.parse(fs.readFileSync(path.join(shell, 'tauri.release.conf.json'), 'utf8'));
  const kernel = fs.existsSync(path.join(occtBundle, 'mobius_occt.dll')) ? within(occtBundle, 'occt/') : [];
  if (!kernel.length) console.warn("! target/occt-bundle is not there: this installer's CAD cannot read or write STEP.");
  return [
    ...bundle.externalBin.map((bin) => ({ from: path.join(shell, `${bin}-${host}.exe`), to: `${path.basename(bin)}.exe` })),
    ...Object.entries(conf.bundle.resources).map(([from, to]) => ({ from: path.resolve(shell, from), to })),
    ...within(cefBundle),
    ...within(path.join(cefBundle, 'locales'), 'locales/'),
    ...kernel,
  ];
};

// Windows: the installer. With MOBIUS_SIGN_WINDOWS=1 (the release workflow) every program in it that is not signed yet is
// signed first, through scripts/sign-windows.ps1, then the uninstaller and the installer as they are made.
const windowsInstaller = async () => {
  const { makeInstaller } = await import('./installer.mjs');
  const conf = JSON.parse(fs.readFileSync(path.join(shell, 'tauri.conf.json'), 'utf8'));
  const v = version ?? conf.version;
  const program = path.join(release, 'mobius-shell.exe');
  const files = windowsFiles(conf);
  let sign;
  if (env.MOBIUS_SIGN_WINDOWS === '1') {
    sign = ['pwsh', '-NoProfile', '-NonInteractive', '-File', path.join(root, 'scripts', 'sign-windows.ps1'), '%1'];
    for (const file of [program, ...files.map((f) => f.from).filter((f) => /\.(exe|dll)$/i.test(f))]) {
      execFileSync(sign[0], [...sign.slice(1, -1), file, '-Unsigned'], { stdio: 'inherit' });
    }
  }
  const out = path.join(release, 'bundle', 'nsis', `Mobius_${v}_x64-setup.exe`);
  await makeInstaller({ version: v, program, files, sign, out });
  // The updater's signature, bound to the version, when the key is at hand (the release workflow makes it itself, after it
  // has checked the installer).
  if (env.TAURI_SIGNING_PRIVATE_KEY) run('npx', ['tauri', 'signer', 'sign', '--app-version', v, `"${out}"`], shell, env);
};

// The shell for the sandbox (Windows): CEF's bootstrap program as mobius-shell.exe, given Mobius's icon, version and
// manifest, and the shell's DLL as mobius-shell.dll, which the bootstrap loads by its own name.
const sandboxShell = async () => {
  if (process.platform !== 'win32') return;
  // The build asks for the library by name (`--lib`, below), so Cargo puts the DLL in target/release: newer Cargo no
  // longer leaves a copy in deps/ when only the program is asked for (the v0.1.32 release run, 17 December 2026).
  const dll = path.join(release, 'mobius_shell_lib.dll');
  const bootstrap = path.join(release, 'bootstrap.exe');
  if (!fs.existsSync(dll)) throw new Error('mobius_shell_lib.dll is not in target/release: the shell library was not built.');
  if (!fs.existsSync(bootstrap)) throw new Error("bootstrap.exe is not in target/release: CEF's files were not copied beside the shell.");
  for (const to of [path.join(cefBundle, 'mobius-shell.dll'), path.join(release, 'mobius-shell.dll')]) fs.copyFileSync(dll, to);
  const program = path.join(release, 'mobius-shell.exe');
  fs.copyFileSync(bootstrap, program);
  const conf = JSON.parse(fs.readFileSync(path.join(shell, 'tauri.conf.json'), 'utf8'));
  const v = (version ?? conf.version).split('-')[0];
  const { rcedit } = await import('rcedit');
  await rcedit(program, {
    icon: path.join(shell, 'icons', 'icon.ico'),
    'application-manifest': path.join(shell, 'windows', 'mobius-shell.exe.manifest'),
    'file-version': `${v}.0`,
    'product-version': `${v}.0`,
    'version-string': { ProductName: conf.productName, FileDescription: conf.productName, CompanyName: conf.bundle?.publisher ?? conf.productName, OriginalFilename: 'mobius-shell.exe', InternalFilename: 'mobius-shell', LegalCopyright: 'MIT License' },
  });
  console.log('› the sandboxed shell: bootstrap.exe as mobius-shell.exe, the shell as mobius-shell.dll');
};

// The shell's program alone; the core, mobius-inert-mcp, mobius-cad and mobius-plugins are already in binaries/, where the bundler takes them from.
if (stage === 'build' || stage === 'all') {
  run('npx', ['tauri', 'build', '--no-bundle', ...configs, ...(process.platform === 'win32' ? ['--', '--lib'] : [])], shell, env);
  stageChromium();
  await sandboxShell();
}
if (stage === 'bundle' || stage === 'all') {
  if (process.platform === 'win32') await windowsInstaller();
  else run('npx', ['tauri', 'bundle', ...configs, ...bundles], shell, env);
}

const out = path.join(root, 'target', 'release', 'bundle');
console.log(`› done: ${out}`);
