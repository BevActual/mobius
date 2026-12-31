// Makes what macOS and Linux install Mobius from: an .app in a .dmg, or a .deb and a .tar.gz. scripts/package.mjs calls
// it in its bundle stage; Windows has scripts/installer.mjs.
//
// `programs` are the shell (first) and what runs beside it; `files` are the rest, each { from, to }.
//
//   node scripts/pack.mjs <folder with built programs> <version> <folder for the result>   to try it with any build
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shell = path.join(root, 'crates', 'mobius-shell');
export const product = JSON.parse(fs.readFileSync(path.join(shell, 'product.json'), 'utf8'));
/** The licences, which every system's package carries. */
export const licences = () => Object.entries(product.licences).map(([from, to]) => ({ from: path.resolve(shell, from), to }));

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const put = (from, to, mode = 0o644) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  fs.chmodSync(to, mode);
};
const write = (to, text) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, text);
};
/** An empty folder to put a package together in, gone when it is done. */
const working = (out, how) => {
  fs.mkdirSync(out, { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-pack-'));
  fs.chmodSync(work, 0o755);
  try {
    return how(work);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
};

const xml = (text) => text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

/** What macOS knows the app by, and what it tells the person when Mobius first asks for the microphone or the camera. */
export function infoPlist(version) {
  const numbers = version.split('-')[0];
  const said = {
    CFBundleDevelopmentRegion: 'English',
    CFBundleDisplayName: product.name,
    CFBundleExecutable: 'mobius-shell',
    CFBundleIconFile: 'icon.icns',
    CFBundleIdentifier: product.identifier,
    CFBundleInfoDictionaryVersion: '6.0',
    CFBundleName: product.name,
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: numbers,
    CFBundleVersion: numbers,
    LSApplicationCategoryType: 'public.app-category.productivity',
    LSMinimumSystemVersion: '11.0',
    NSCameraUsageDescription: 'Mobius uses the camera for calls and recordings you start.',
    NSMicrophoneUsageDescription: 'Mobius listens when you talk to it, call someone or record.',
  };
  const lines = Object.entries(said).map(([key, value]) => `  <key>${key}</key>\n  <string>${xml(value)}</string>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${lines.join('\n')}
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
}

/** macOS: Mobius.app, and a disk image to drag it to Applications from. */
export function packMac({ version, programs, files, out }) {
  return working(out, (work) => {
    const app = path.join(work, `${product.name}.app`);
    const inside = path.join(app, 'Contents');
    write(path.join(inside, 'Info.plist'), infoPlist(version));
    for (const program of programs) put(program, path.join(inside, 'MacOS', path.basename(program)), 0o755);
    for (const { from, to } of files) put(from, path.join(inside, 'Resources', to));
    // The sizes macOS asks an icon for, from the one picture.
    const icons = path.join(work, 'icon.iconset');
    fs.mkdirSync(icons);
    for (const size of [16, 32, 128, 256]) {
      for (const [scale, name] of [[1, `icon_${size}x${size}.png`], [2, `icon_${size}x${size}@2x.png`]]) {
        run('sips', ['-z', `${size * scale}`, `${size * scale}`, path.join(shell, 'icons', 'icon.png'), '--out', path.join(icons, name)]);
      }
    }
    run('iconutil', ['-c', 'icns', '-o', path.join(inside, 'Resources', 'icon.icns'), icons]);
    // Without a certificate: signed as nobody in particular, which Apple's processors need to start it at all.
    run('codesign', ['--force', '--deep', '--sign', '-', app]);
    const kept = path.join(out, `${product.name}.app`);
    fs.rmSync(kept, { recursive: true, force: true });
    run('ditto', [app, kept]);
    const disk = path.join(work, 'disk');
    fs.mkdirSync(disk);
    run('ditto', [app, path.join(disk, `${product.name}.app`)]);
    fs.symlinkSync('/Applications', path.join(disk, 'Applications'));
    const image = path.join(out, `${product.name}_${version}_${process.arch === 'arm64' ? 'aarch64' : 'x64'}.dmg`);
    run('hdiutil', ['create', '-volname', product.name, '-srcfolder', disk, '-fs', 'HFS+', '-format', 'UDZO', '-ov', image]);
    return [kept, image];
  });
}

/** How a Linux desktop shows Mobius. Its name is the program's, which is what a window says it belongs to. */
export const desktopEntry = () => `[Desktop Entry]
Type=Application
Name=${product.name}
Comment=${product.description}
Exec=mobius-shell %U
Icon=mobius-shell
StartupWMClass=mobius-shell
Terminal=false
Categories=Office;Network;WebBrowser;
MimeType=x-scheme-handler/http;x-scheme-handler/https;
Actions=quit;

[Desktop Action quit]
Name=Quit Mobius
Exec=mobius-shell --quit
`;

const DEPENDS = ['libwebkit2gtk-4.1-0', 'libgtk-3-0t64 | libgtk-3-0', 'libayatana-appindicator3-1 | libappindicator3-1', 'libdbus-1-3'];

/** Linux: a .deb, which brings what Mobius needs, and the same files in a .tar.gz for every other Linux. */
export function packLinux({ version, programs, files, out }) {
  return working(out, (work) => {
    const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
    if (!arch) throw new Error(`No package is made for ${process.arch}.`);
    const tree = path.join(work, 'usr');
    for (const program of programs) put(program, path.join(tree, 'bin', path.basename(program)), 0o755);
    for (const { from, to } of files) put(from, path.join(tree, 'lib', product.name, to));
    put(path.join(shell, 'icons', 'icon.png'), path.join(tree, 'share', 'icons', 'hicolor', '512x512', 'apps', 'mobius-shell.png'));
    write(path.join(tree, 'share', 'applications', 'mobius-shell.desktop'), desktopEntry());
    const size = fs.readdirSync(tree, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).reduce((sum, one) => sum + fs.statSync(path.join(one.parentPath, one.name)).size, 0);

    const folder = `${product.name}_${version}_${arch}`;
    const tar = path.join(out, `${folder}.tar.gz`);
    run('tar', ['-czf', tar, '--owner=0', '--group=0', '--sort=name', `--transform=s,^usr,${folder},`, '-C', work, 'usr']);

    write(path.join(work, 'DEBIAN', 'control'), `Package: mobius
Version: ${version.replace('-', '~')}
Architecture: ${arch}
Installed-Size: ${Math.ceil(size / 1024)}
Maintainer: ${product.publisher}
Section: utils
Priority: optional
Homepage: ${product.home}
Depends: ${DEPENDS.join(', ')}
Description: ${product.description}
 Documents, mail, a browser and studio apps in one window, with an assistant that works across all of them.
`);
    const deb = path.join(out, `${folder}.deb`);
    run('dpkg-deb', ['--root-owner-group', '--build', work, deb]);
    return [deb, tar];
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [folder, version, out] = process.argv.slice(2);
  if (!out) throw new Error('node scripts/pack.mjs <folder with built programs> <version> <folder for the result>');
  const programs = ['mobius-shell', ...product.programs].map((name) => path.resolve(folder, name)).filter((file) => fs.existsSync(file));
  console.log((process.platform === 'darwin' ? packMac : packLinux)({ version, programs, files: licences(), out: path.resolve(out) }).join('\n'));
}
