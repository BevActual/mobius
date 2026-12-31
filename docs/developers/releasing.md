# Releases and updates

Mobius ships as a Windows installer through [GitHub Releases](https://github.com/BevActual/mobius/releases), and
updates itself from there.

## The installer

```
npm run package                       # the installer for this computer, at the version in the manifests
npm run package -- --version 0.2.0    # the same, as that version
```

This builds the interface, the core and the shell, then the installer: on Windows with Mobius's own script
(`crates/mobius-shell/windows/installer/mobius.nsi`, run by `scripts/installer.mjs`, which writes the list of files and
downloads NSIS at a fixed version, checked by its hash), on macOS an app in a disk image and on Linux a `.deb` and a `.tar.gz`
(`scripts/pack.mjs`). On Windows the result is
`Mobius_<version>_x64-setup.exe`: a per-user NSIS installer of about 190 MB (most of it Chromium), with the core (`mobius-cored.exe`) and
`mobius-inert-mcp.exe` (which the Claude Code and Copilot connections start) installed beside the app. The product's name, its identifier, what runs beside the shell and the licences are in `crates/mobius-shell/product.json`.

Mobius's window and the Browser's tabs run on Chromium (CEF), about 330 MB installed: `scripts/package.mjs` stages CEF's
files in `target/cef-bundle`, the release workflow signs the DLLs among them that are not already signed, and the installer
puts them beside the shell. The installer does not install WebView2, and
leaves the one on the computer alone. The build needs CMake and Ninja
(the workflows take them from Visual Studio) and downloads CEF once per version into `CEF_PATH` (cached).

**Package check** (`package-check.yml`) does all of this on GitHub's Windows when the packaging changes: it builds the
installer, signs it with a certificate made for that run, installs it and uninstalls it.

To try an installer before there is a release, run **Release** by hand (**Actions › Release › Run workflow**) with a
version: the installer is that run's build file for five days. It carries neither the publisher's signature nor the
updater's, so no Mobius takes it as an update, and nothing goes to a release. **Install and update** takes the number of such a run in
place of a tag.

On Linux the script can be tried with `apt install nsis`: `makeInstaller` in `scripts/installer.mjs` then uses that one.

## Choosing the commit to release

Finished work keeps merging while a release is checked:

1. The candidate is one commit on `main`, named by its full hash. **Checks** must pass on that commit, and **Windows
   end-to-end** with every test: its check **every app test**. That runs each night on `main`; for another commit, run it
   by hand (**Actions › Windows end-to-end › Run workflow**, with no test files named). A pull request from a branch named `join/v…` runs
   them all too, and counts for its merge when nothing else went in before it. The Release workflow refuses a tag without it. **macOS build** runs only when something macOS compiles changed, so its newest run up to that commit must have
   passed.
2. Hold merges only until the candidate's Windows run has been created: it tests the commit it was started on. After
   that, merge as usual: the tag goes on the candidate, not on the newest commit.
3. If the candidate needs a fix, merge the fix to `main` first. Then make `release/v0.2.0` from the candidate and
   cherry-pick only that fix onto it. The same three workflows run on a `release/` branch, and its new commit is the
   candidate. A new push there cancels the run in progress, so put every needed fix in one push. Once the tag is pushed the branch has no more use.
4. Don't merge a change to `.github/workflows/` between naming a candidate and pushing its tag. A tag on a commit whose
   workflows differ from `main`'s is refused when it is pushed with a token that may not change workflows. The same goes for a `release/` branch: if a fix
   needs a workflow change, name a new candidate on `main` instead.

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

The shell's own updater (`crates/mobius-shell/src/update_feed.rs`, `updater.rs`) reads `releases/latest/download/latest.json` from this repository.

- The shell checks 20 seconds after start and then every four hours. When an update is ready, the toolbar shows
  **Update available · Restart to install**.
- **Settings › About › Software update** shows the version and has **Check for updates**. **Automatically install
  updates** (on by default) installs a downloaded update the next time Mobius quits.
- Closing the window leaves Mobius in the tray, so it may not quit for days: once an update is downloaded, the tray
  menu also offers **Restart to Update**.
- The updater is off in development builds, in tests, and when `MOBIUS_NO_UPDATES` is set.

### Updater signatures

Every update is signed with a key whose public half is `KEY` in `crates/mobius-shell/src/update_feed.rs`. The Release workflow needs the secrets `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (empty if the key has none). The updater signature is made **after** Authenticode
signing, because signing changes the file.

`crates/mobius-sign` signs, for the very version, and refuses a key that is not the one every Mobius checks with. It reads
the key from `MOBIUS_UPDATE_KEY` and `MOBIUS_UPDATE_KEY_PASSWORD` alone, never from its arguments.

Locally, set those two before `npm run package` to also sign for the updater. Without them the
installer is still built.
