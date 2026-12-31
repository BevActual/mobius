import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error A script of the repository, without types.
import { madeScript } from '../../../scripts/installer.mjs';

/* What scripts/installer.mjs tells the Windows installer to put down and to take away again. */
let folder: string;
beforeEach(() => void (folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-installer-'))));
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

const file = (to: string, size = 10) => {
  const from = path.join(folder, to.replaceAll('/', '_').replaceAll('\\', '_'));
  fs.writeFileSync(from, 'x'.repeat(size));
  return { from, to };
};
const made = (files: { from: string; to: string }[], more = {}) =>
  madeScript({ version: '0.2.0-beta.1', program: file('mobius-shell.exe', 3000).from, files, plugins: '/plugins', out: 'setup.exe', ...more });

describe('the installer’s list of files', () => {
  it('takes away every file it puts down, and the folders from the inside out', () => {
    const text = made([file('core.exe'), file('licences/a/LICENSE.txt'), file('licences/b.txt'), file('locales/en-US.pak')]);
    const put = [...text.matchAll(/File \/a "\/oname=([^"]+)"/g)].map((m) => m[1]);
    const gone = [...text.matchAll(/ {2}Delete "\$INSTDIR\\([^"]+)"/g)].map((m) => m[1]);
    expect(put).toEqual(['core.exe', 'licences\\a\\LICENSE.txt', 'licences\\b.txt', 'locales\\en-US.pak']);
    expect(gone).toEqual([...put, 'uninstall.exe']);
    expect([...text.matchAll(/CreateDirectory "\$INSTDIR\\([^"]+)"/g)].map((m) => m[1])).toEqual(['licences', 'licences\\a', 'locales']);
    expect([...text.matchAll(/RMDir \/REBOOTOK "\$INSTDIR\\([^"]+)"/g)].map((m) => m[1])).toEqual(['locales', 'licences\\a', 'licences']);
  });

  it('says its version, and its size in KB', () => {
    const text = made([file('core.exe', 2000)]);
    expect(text).toContain('!define VERSION "0.2.0-beta.1"');
    expect(text).toContain('!define VERSIONWITHBUILD "0.2.0.0"');
    expect(text).toContain('!define ESTIMATEDSIZE "4"');
  });

  it('refuses a place outside the install folder, one place twice, and a name that would run as script', () => {
    for (const to of ['../x', 'a/../../x', '/x', 'C:/x', 'a\\x', 'uninstall.exe', '$TEMP/x', 'a"b']) expect(() => made([{ ...file('x'), to }]), to).toThrow();
    expect(() => made([file('Core.exe'), file('core.exe')])).toThrow('Two files');
  });

  it('signs the uninstaller with the command it is given', () => {
    expect(made([], { sign: ['pwsh', '-File', 'C:\\my scripts\\sign.ps1', '%1'] })).toContain(`!define SIGN 'pwsh -File "C:\\my scripts\\sign.ps1" "%1"'`);
    expect(made([])).not.toContain('SIGN ');
  });
});
