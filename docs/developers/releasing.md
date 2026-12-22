# Releases and updates

Mobius ships as a Windows installer through [GitHub Releases](https://github.com/BevActual/mobius/releases), and
updates itself from there.

## The installer

```
npm run package                       # the installer for this computer, at the version in the manifests
npm run package -- --version 0.2.0    # the same, as that version
```

This builds the interface, the core and the shell, then runs Tauri's bundler. On Windows the result is
`Mobius_<version>_x64-setup.exe`: a per-user NSIS installer of about 190 MB (most of it Chromium), with the core (`mobius-cored.exe`) and
`mobius-inert-mcp.exe` (which the Claude Code and Copilot connections start) installed beside the app. Release-only settings are in `crates/mobius-shell/tauri.release.conf.json`.

The Browser's tabs run on Chromium (CEF), packaged since 2026-12-07 (about 330 MB installed): `scripts/package.mjs` stages CEF's
files in `target/cef-bundle`, the release workflow signs the DLLs among them that are not already signed, and the installer
puts them beside the shell. The rest of the window stays on the system web view (WebView2). The build needs CMake and Ninja
(the workflows take them from Visual Studio) and downloads CEF once per version into `CEF_PATH` (cached).

## Making a release

1. Push a version tag: `git tag v0.2.0 && git push origin v0.2.0`.
2. The **Release** workflow ([`release.yml`](../../.github/workflows/release.yml)) builds the installer on Windows,
   signs it through Azure Artifact Signing when that is set up, creates the updater files from the installer as shipped, and puts
   everything in a **draft** GitHub Release for the tag.
3. Check the draft and **Publish** it. The updater only sees published releases.

## Code signing

Windows installers are signed under the [code signing policy](../CODE_SIGNING_POLICY.md) with Azure Artifact
Signing. Only installers built by the Release workflow from a tag in this repository are signed.

The workflow needs the repository variables `AZURE_SIGNING_ENDPOINT`, `AZURE_SIGNING_ACCOUNT` and
`AZURE_CERTIFICATE_PROFILE`, and the secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID`. Until
`AZURE_SIGNING_ACCOUNT` is set, the installer is released unsigned and SmartScreen warns about it. Setting it up is in
[Code signing options](../reference/code-signing-options.md#setting-up-azure-artifact-signing).

## The updater

Mobius uses `tauri-plugin-updater`, reading `releases/latest/download/latest.json` from this repository.

- The shell checks 20 seconds after start and then every four hours. When an update is ready, the toolbar shows
  **Update available · Restart to install**.
- **Settings › About › Software Update** shows the version and has **Check for updates**. **Automatically install
  updates** (on by default) installs a downloaded update the next time Mobius quits.
- Closing the window leaves Mobius in the tray, so it may not quit for days: once an update is downloaded, the tray
  menu also offers **Restart to Update**.
- The updater is off in development builds, in tests, and when `MOBIUS_NO_UPDATES` is set.

### Updater signatures

Every update is signed with a key whose public half is in `crates/mobius-shell/tauri.conf.json`
(`plugins.updater.pubkey`). The Release workflow needs the secrets `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (empty if the key has none). The updater signature is made **after** Authenticode
signing, because signing changes the file.

Locally, set the same two variables before `npm run package` to also build the updater files. Without them the
installer is still built.
