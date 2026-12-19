# Chromium's sandbox for Browser tabs

Step 1 of the all-CEF plan, which Andrew approved on 2026-12-16: pages in Browser tabs run in Chromium's sandbox, as they do in Chrome.

## How it starts

On Windows only CEF's bootstrap program can start the sandbox. It sets the sandbox up before any other code runs, then loads `<its own name>.dll` and calls `RunWinMain(instance, command line, show, sandbox_info, version_info)`.

- **The shell is a library.** `crates/mobius-shell/src/lib.rs` holds the whole shell (`mobius_shell_lib`, built as an rlib and a cdylib). `src/main.rs` is the plain program, which calls `run()`.
- **The installed app is the bootstrap.** `scripts/package.mjs` (`sandboxShell`) copies CEF's `bootstrap.exe` to `mobius-shell.exe` and gives it Mobius's icon, version and manifest (`crates/mobius-shell/windows/mobius-shell.exe.manifest`, through rcedit, MIT). It ships the shell's DLL beside it as `mobius-shell.dll`.
- **`RunWinMain`** (lib.rs) keeps the sandbox information, then calls `run()`. `cef_engine::initialize_cef` and `run_helper_process` pass it to CEF and set `no_sandbox` only when there is none.
- **The plain program** (development, the end-to-end tests, `target/debug/mobius-shell.exe`) has no sandbox information. It runs pages without the sandbox, as before.

## What it touches

- **The updater.** The updater reads the bundle type that Tauri's bundler writes into the installed program. The bootstrap has no place for it, so `sandboxShell` writes NSIS into the DLL, where the shell's code reads it. The bundler's own attempt on the bootstrap only warns. `latest.json` also has the plain `windows-x86_64` entry the updater falls back to.
- **Signing.** The bootstrap loads the DLL only when both are signed with the same certificate.
  - The release workflow signs `mobius-shell.dll` with Chromium's DLLs (target/cef-bundle).
  - The bundler signs `mobius-shell.exe`.
  - "Check the programs inside the installer" fails the release if the two certificates' thumbprints differ.

## Checks on a PC (Launch)

- `chrome://sandbox` in a Browser tab says the sandbox is on.
- Pages, downloads, sign-ins, extensions and pop-ups still work.
- Updating from the installed 0.1.30 works, and every program and DLL in the install folder is signed and Valid.
- Start-up takes no more than about 0.7 s longer than now.
