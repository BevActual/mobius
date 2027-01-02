// Puts the engine together as a page: `node web/make.mjs <folder>`, from crates/mobius-play. It needs the
// wasm32-unknown-unknown target of Rust 1.97.1 and wasm-bindgen of the version in Cargo.lock; `--install` gets both.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { credits } from './credits.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const out = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? path.join(root, 'target', 'page'));
const run = (what, args) => execFileSync(what, args, { cwd: root, stdio: 'inherit' });

const wanted = /name = "wasm-bindgen"\nversion = "([^"]+)"/.exec(fs.readFileSync(path.join(root, 'Cargo.lock'), 'utf8').replaceAll('\r\n', '\n'))[1];
let bindgen = process.env.WASM_BINDGEN ?? 'wasm-bindgen';
if (process.argv.includes('--install')) {
  run('rustup', ['toolchain', 'install', '1.97.1', '--profile', 'minimal', '--target', 'wasm32-unknown-unknown']);
  const tools = path.join(root, 'target', 'tools');
  run('cargo', ['+1.97.1', 'install', 'wasm-bindgen-cli', '--version', wanted, '--locked', '--root', tools]);
  bindgen = path.join(tools, 'bin', process.platform === 'win32' ? 'wasm-bindgen.exe' : 'wasm-bindgen');
}
let has = null;
try { has = execFileSync(bindgen, ['--version'], { encoding: 'utf8' }).trim().split(' ')[1]; } catch { /* Not here. */ }
if (has !== wanted) throw new Error(`wasm-bindgen ${wanted} is needed, and ${has ?? 'none'} is here: add --install, or cargo install wasm-bindgen-cli --version ${wanted} --locked`);

run('cargo', ['+1.97.1', 'build', '--locked', '--profile', 'web', '--target', 'wasm32-unknown-unknown', '--bin', 'mobius-play']);
const built = path.join(process.env.CARGO_TARGET_DIR ?? path.join(root, 'target'), 'wasm32-unknown-unknown', 'web', 'mobius-play.wasm');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
run(bindgen, ['--target', 'web', '--no-typescript', '--out-dir', out, built]);
const program = path.join(out, 'mobius-play_bg.wasm');
fs.writeFileSync(path.join(out, 'mobius-play.wasm.gz'), gzipSync(fs.readFileSync(program), { level: 9 }));
fs.rmSync(program);
fs.writeFileSync(path.join(out, 'licences.txt'), credits(root));
for (const file of ['play.html', 'play.js']) fs.copyFileSync(path.join(here, file), path.join(out, file));
// What things can be made of, the photographed skies and the ways people move, each read when a game first uses it.
const beside = ['surfaces', 'skies', 'ways'];
for (const folder of beside) fs.cpSync(path.join(root, folder), path.join(out, folder), { recursive: true });
for (const file of fs.readdirSync(out).filter((f) => !beside.includes(f))) console.log(`${file}  ${(fs.statSync(path.join(out, file)).size / 1e6).toFixed(2)} MB`);
