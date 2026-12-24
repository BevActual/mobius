/**
 * Builds the page's end of the link (link/) into public/link/. Needs Rust's wasm32-unknown-unknown target and
 * wasm-bindgen's program at the version in link/Cargo.toml; `WASM_BINDGEN` says where it is, else the PATH is searched.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const here = fileURLToPath(new URL('..', import.meta.url)), link = join(here, 'link');
const target = process.env.CARGO_TARGET_DIR ?? join(link, 'target');
const run = (program, args, env = {}) => execFileSync(program, args, { cwd: link, stdio: 'inherit', env: { ...process.env, ...env } });
run('cargo', ['build', '--release', '--locked', '--target', 'wasm32-unknown-unknown'], { RUSTFLAGS: '--cfg getrandom_backend="wasm_js"', CARGO_TARGET_DIR: target });
run(process.env.WASM_BINDGEN ?? 'wasm-bindgen', ['--target', 'web', '--no-typescript', '--remove-name-section', '--remove-producers-section', '--out-dir', join(here, 'public/link'), join(target, 'wasm32-unknown-unknown/release/mobius_phone_page.wasm')]);
