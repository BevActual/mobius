# Testing and CI

Mobius has three layers of tests. Run the first two before every pull request.

| Layer | Where | Run with |
| --- | --- | --- |
| Rust unit and integration tests | `crates/*/src`, `crates/*/tests` | `cargo test --workspace` (part of `npm test`) |
| TypeScript unit tests (Vitest) | `apps/desktop/src/**/*.test.ts`, `packages/shared/src/*.test.ts` | `npm test --workspaces --if-present` (part of `npm test`) |
| End-to-end tests (Playwright) | `apps/desktop/e2e/*.spec.ts` | `npm run e2e` |

## Unit tests

Logic that can be tested apart from the screen is kept in plain modules next to the component (`tasks-view.ts` beside
`Tasks.tsx`, `music-view.ts` beside `Music.tsx`) and tested there. Prefer adding a unit test to one of these modules
over an end-to-end test when the behaviour is not about the real window.

**Adding or removing an agent tool.** The agent's built-in tools are listed, in the order the shell registers them,
in `crates/mobius-host/tests/agent-tools.txt`. The bridge tests and the e2e suite both check against it. After changing
the tools, run `npm run snapshot:tools` and commit the file with your change.

## End-to-end tests

The end-to-end suite starts the **real** Mobius build (shell, core and interface) with a fresh data folder in test mode,
connects to the window over the web view's debugging port, and drives it as a person would: by role and name, with the
keyboard, and through the bridge. Model calls go to scripted fixture servers (`e2e/*-fixture.ts`), so no API key or
network is needed.

Run everything:

```
npm run e2e
```

Run one spec. The shell carries the interface inside it, so build in this order:

```
npm run build -w @mobius/desktop
cargo build --workspace --bins
cd apps/desktop
npx playwright test e2e/apps/notes/notes.spec.ts
```

The suite refuses to run against a shell built before the interface, since it would test old screens. Set
`MOBIUS_E2E_ANY_BUILD=1` to skip that check.

Pass `--trace off` unless you need traces; turn them on to debug a failure (`--trace on`).

### On Linux or macOS: `npm run e2e:local`

The shell is built for Windows CI, but the same specs run on Linux or macOS (a cloud session included) with one
command, from `apps/desktop`:

```
npm run e2e:local -- e2e/apps/notes/notes.spec.ts --trace off
```

It builds the programs (all but the shell) and `mobius-dev-bridge`, builds the interface and serves it on 127.0.0.1:5199, and for each test
starts the **real** host (`crates/mobius-host`, with its core) behind the dev bridge, then drives the interface in
Chromium. The page gets a stand-in for the shell's door (`e2e/dev-bridge.ts`), so the interface runs its real
bridge against the real host: files, Notes, the agent and its fixture model servers all work as in the shell. What only
the shell does (the browser's own pages and tabs, the window, profiles, Software Update, keys registered with the system,
the media address) is not there. A test that needs it is tagged `@shell`, with the reason as an annotation
(`test('…', { tag: '@shell', annotation: { type: 'needs the shell', description: '…' } }, …)`), and a local run leaves it
out; Windows CI runs it. So a local run is all green, and anything red is a real failure. Tag a new test `@shell` only
when it needs one of those. Windows CI stays the gate.

A local run needs a few GB of free disk: the core refuses a model download that would leave the disk nearly full. Its
builds skip Cargo's incremental cache (`CARGO_INCREMENTAL=0`), which grows past 10 GB and can use up a cloud
session's disk; if an earlier build left one, delete `target/debug/incremental`.

The dev bridge (`crates/mobius-host/src/dev_bridge.rs`) is development only. It sits behind the `dev-bridge` cargo
feature, which no other crate turns on (CI checks); a release build with it does not compile; and the release workflow
fails if a program it built carries the dev bridge's mark. It listens on 127.0.0.1 only and answers only requests that
carry its token, a new random one each start. Set `MOBIUS_E2E_HOST_LOG=1` to see everything the host says.

**Times of day.** CI runs around the clock, in UTC. A test that makes data for today must work at any hour: give
an event or reminder a time relative to now (an hour from now) or the whole day, never a fixed hour such as 23:30, which
stops being "coming" late in the evening. The interface and the shell both read the real clock, so the e2e page clock
is not frozen: freezing only the page would put it out of step with the shell's own times.

`e2e/window/speed.spec.ts` measures start, switching apps, a long list and memory after long use against budgets; see
[Speed](speed.md).

## How quick the studio apps are

`node scripts/studio-speed/run.mjs --release <version>` opens a test copy of Mobius with made-up work and times 3D, Rooms,
Paint and notebooks: how many pictures a second while something is turned or painted, and how long the Rendered look
and a painting take. It needs a real graphics card and a window in sight, so it is run by hand on a computer, not in
continuous integration. The results are printed and kept as JSON.

## Continuous integration

| Workflow | When | What |
| --- | --- | --- |
| **Checks** ([`ci.yml`](../../.github/workflows/ci.yml)) | Each pull request (on its merge with `main`) and each commit on `main` | Type checking, TypeScript tests, every Rust test, and a check that the generated types match the Rust ones, on Linux |
| **Windows end-to-end** ([`windows-e2e.yml`](../../.github/workflows/windows-e2e.yml)) | Pull requests, each night on `main`, `release/` branches, and by hand | The Playwright suite against the real app on Windows, with one summary check named `e2e`. A pull request runs [the tests of the apps it touches](#which-app-tests-a-pull-request-runs) on one to six machines; the other runs are of every test. Mobius is built once, by [`windows-build.yml`](../../.github/workflows/windows-build.yml), for all of them |
| **macOS build** ([`macos-build.yml`](../../.github/workflows/macos-build.yml)) | Pull requests and pushes to `main` that change something macOS compiles | Compiles the shell on macOS so macOS-only code is checked. Nothing runs the app there yet |
| **Release** ([`release.yml`](../../.github/workflows/release.yml)) | A `v*` tag | Builds, signs and drafts a release; see [Releases and updates](releasing.md) |
| **Branch cleanup** ([`branch-cleanup.yml`](../../.github/workflows/branch-cleanup.yml)) | A pull request closes; Mondays, and by hand | On close, deletes the branch (merged or not) and its screenshot branches. The weekly sweep deletes screenshot branches whose pull request is not open, and any branch with no open pull request whose last commit is over a week old, listing each in the run's summary. Keeps `main`, `shell/demo-recording` and `claude/` branches |

A newer push to a pull request cancels that pull request's older runs. The Windows suite runs on `main` each night, for
all that was merged that day; if it fails, run the failed files by hand on the day's merges to find which one broke
them. Checks and macOS run on every commit. A branch with no pull request isn't checked, so
open one, even as a draft.

To run the Windows suite by hand for one branch or a few files: **Actions › Windows end-to-end › Run workflow**, and
give the spec paths (for example `e2e/window/mobius2.spec.ts`).

### Which app tests a pull request runs

[`scripts/e2e-pick.mjs`](../../scripts/e2e-pick.mjs) works it out from the changed files. A change inside one app runs:

- the app's own tests, and those of apps that use the changed file;
- every other test that names the app, its files or its tools;
- a few that every change gets: starting, the screens of every app, accessibility, speed and Mobius answering.

Anything all of Mobius uses runs every test: `App.tsx`, `bridge.rs`, the Mobius panel, the test harness, the workflows, a library that changed its
version. So does a file the script does not know. When a folder is only ever one app's, add a line to `OWNERS` in the script. Docs and unit tests need no Windows
machine.

To see what a branch would run: `node scripts/e2e-pick.mjs origin/main HEAD`. To run every test for a pull request all the same,
run the workflow by hand on its branch. A pull request from a branch named `join/v…` or `release/…` always runs them all.

A run of every test ends with the check **every app test**, and a [release](releasing.md) is only built from a commit that has
it. What a smaller run missed shows up the next night, so keep changes to one app in a pull request of their own: joined with others, they wait for everything
again.

### Screenshots for design review

`e2e/window/screens.spec.ts` captures every app in light and dark. Each Windows run uploads them as artifacts and publishes
them as one commit on the branch `ci-screens/<branch>`, replaced on every run, so reviewers can open them at
`https://raw.githubusercontent.com/BevActual/mobius/ci-screens/<branch>/<App>-light.png`.

When a pull request merges, the **Branch cleanup** workflow deletes its branch and its `ci-screens/<branch>` branch
(a closed, unmerged pull request loses only the screenshots). `main` is never deleted. A deleted branch can be
restored from its pull request page.

## When a test fails

Re-run only what failed while you fix it, then run the whole suite once. Don't skip or disable a test to get green;
fix the cause or the test.

### Where the app tests are

`apps/desktop/e2e/apps/<app>/` holds an app's tests, named as its folder in `src/apps`. Beside it: `mobius` (talking to
Mobius and what it may do), `models`, `spaces`, `sync` (several windows, computers or people) and `window` (tabs, panels,
settings, looks, start and speed). What they share, `harness.ts` with the stand-in services and `fixtures/`, is at the top
of `e2e`. A file's name is unique across the folders, because its time goes by it.

### How the app tests are shared out

[`scripts/e2e-share.mjs`](../../scripts/e2e-share.mjs) gives each machine files that take about as long
together, by the times in `scripts/e2e-times.json`. A new file counts as 7 seconds a test until it has a time. When one
machine takes much longer than the others, or a run nears its 45 minutes, write the times anew from the logs of one whole
run: `node scripts/e2e-share.mjs --times shard1.log … shard7.log`. `node scripts/e2e-share.mjs 1 7 --list` says what the
first machine gets.

### Unstable tests

In CI a failed e2e test gets one more try by itself (`retries: 1`). Each shard's run summary lists the tests that
failed on both tries and the ones that only passed on the second, from `scripts/e2e-summary.mjs`. A test that needed
its second try still counts as a sighting, and it goes in the table below, so the table is filled from what CI saw.
Beyond that automatic try, a test gets **one** re-run of the job per pull request. A test that reaches **three sightings** is a blocker: fix its cause
before the next batch of merges. Remove a row once its fix has landed and it has stayed green for a day.

| Test | Symptom | Seen | Owner | Status |
| --- | --- | --- | --- | --- |
| `mail.spec.ts:124` | After Mark as Unread, the message stays open, or no row reads unread | 5 (2026-11-14) | Apps lead | Fixed by #300 (menu items no longer wait for a frame). It has passed on every run since |
| `code.spec.ts:189`, `mobius2.spec.ts:205`, `approval-modes.spec.ts:184` | The assistant's reply after a tool turn doesn't appear within 5 s | 4 (2026-11-14) | Builder | Fixed by #371. Turn timings (#303) and host `[slow]` lines (#309) now log each step. The timings show `tool_result` taking up to 2.7 s, which is the host's checkpoint snapshot. On #349 (approval-modes.spec:184) the first checkpoint of the session took 4.7 s (`write-tree` 3 s), so the first tool waited for it. The host now readies checkpoints (index and objects) while the window loads, so the first turn's checkpoint only has to save. #371 puts CI temp on the runner's fast disk: no checkpoint over 1 s since. No sighting in the 128 Windows runs from #371 to 2026-11-15 22:05 UTC |
| `tasks.spec.ts:109` | Started fine, but the Lists sidebar never showed Inbox within 60 s ("Target page closed") | 2 (2026-11-14) | Apps lead | Fixed by #308 (the Inbox was made twice at once through one temp file) |
| `skills.spec.ts:88`, `music.spec.ts:159`, `video.spec.ts:80`, `slides.spec.ts:111`, `whiteboard.spec.ts`, `research.spec.ts:85`, `mobius2.spec.ts:167`, `music.spec.ts:145` | Mobius's change never showed as proposed (dashed) | 9 (2026-11-14, #362) | Builder | Fixed by #371. An app read the file as it was before the turn once, and gave up silently if the turn's record wasn't there yet. #309 retries in `useFileReview`, and #316 makes every app retry the same way. On #320, studio's marks still arrived 3.7 s after the turn ended, with no host step over a second. #330 logs whether the page was busy, the read's round trip, and the wait for the turn's start. #330's logs showed the first read raced the end-of-turn checkpoint, so #336 makes reads wait for it and sends host `[slow]` lines to CI. On #342 (research.spec:85) that checkpoint itself took 3.7 s on the Windows runner. #345 cuts it from six git runs to four, turns on Git's file-status caches, and logs each git run or lock wait over 300 ms. On #368 (mobius2.spec:167, the review strip's Keep) the end-of-turn `git add` alone took 4.5 s and a PowerShell call on the same runner timed out after 20 s: the Windows runner itself was starved. On #362 (music.spec:145) the checkpoint before the turn took 3.2 s (`write-tree` 2.1 s) and the tool waited 2.8 s for it. #371 (CI only) found the cause: the tests' data folders were on the runner's slow OS disk (C:). With temp on its local disk (D:), no checkpoint took over 1 s (worst 0.93 s, was 6.0 s) and each shard ran in 7 to 10 minutes instead of 12. The Defender exclusion alone barely helped; beside temp on D: it keeps the rest under a second (without it 7 took over 1 s, worst 1.4 s). No sighting in the 128 Windows runs from #371 to 2026-11-15 22:05 UTC |
| `models.spec.ts:158` | Usage showed 3 requests where the test expects 2 after switching to a model on this computer | 2 (2026-11-14, #358) | Builder | Fixed by #366. On the local model's small window the tools and instructions alone came to nearly the share kept for a request, so a new tool (`photos.edit`) tipped the second turn into asking for a summary: a third model call. The conversation now always gets room beyond the tools |
| `views.spec.ts:112` | After Discard, reading `Today.json` failed with "Unexpected end of JSON input" | 1 (2026-11-14, #364) | Builder | Fixed by #369. Git empties a file and then writes it, so a read during a restore found it empty; restores now rename a whole new file into place |
| `database.spec.ts:27` | After `db.execute` the database showed no "Mobius changed this database" bar | 4 (2026-11-15, #362, #374, shell/drive-tools, main at 777c608) | Builder | Fixed by #397: its `db.execute` turn followed a turn that changed nothing, so both had one start checkpoint and one turn id, and the first turn being kept hid the second's bar. No sighting in the 102 Windows runs from #397 (03:38) to 22:05 UTC. #374 turned off `core.untrackedCache` and `core.fscache`, but main still failed after it (2026-11-15 01:48 UTC). The host itself lists no changed file: the window's `marks:` line says "0 file(s) changed" after the `db.execute` turn. That turn comes right after a turn that changed nothing (`db.query`), so until #397 both turns shared one start checkpoint. The UPDATE leaves the file the same size, so Git sees the change only through its modified time. Next: watch whether #397 (a turn of its own) changes it, and log the database file's size and time beside each checkpoint |
| `tasks.spec.ts:152` | The task's details didn't show beside the list | 1 (2026-11-15, app/music-demo) | Apps lead | Watching. The pull request doesn't touch Tasks, and it passed on its re-run |
| `mobius-host` `device_sign_in.rs` (a page off the service is never opened) | Checks: the stand-in server replied before reading the request, so the client's write was sometimes reset | 1 (2026-11-15, main at 07:20) | Builder | Fixed by #449. The stand-in server now reads the whole request first. Locally it failed 2 of 300 runs before and 0 of 300 after |
| `music.spec.ts:192` | After Try another, Pause was no longer visible: the song had stopped | 4 (2026-11-15: #406 at 04:10, main at 22:05 and 22:31, a PR at 22:42; all before #463 landed at 23:15) | Music lead | Fixed by #463 (test only). No sighting since, to 2026-11-16 04:08 UTC. Loop was off, so four bars at 112 bpm ended 8.6 s after Space, before Try another's change came in on a slow runner. The script also had no answer for the extra model call Try another's turn makes, so that turn failed and added time. The test now turns Loop on first, as the demo does, and scripts that answer |
| `code.spec.ts:141` | After Commit, the Changes bar still said "3 changes" when the 5 s wait ran out | 8 (2026-11-18 to 2026-11-21, passed on retry each time) | Builder | Fix in #700. Commit and the status re-read took seven git processes, each a process start on the Windows runner; now three. Any git call over 1 s is logged, and a failed Code test prints the Changes bar |
| `agent-app.spec.ts:43` | The page view wasn't shown yet when read once; or Ctrl+K went to the web page and the launcher never opened (60 s timeout) | 2 (2026-11-19, 2026-11-20) | Builder | Fix in #700. The test waits for the page view, and opens the launcher from the Go button |
| `speed.spec.ts:180` | A figure over its budget: switch apps (2, before #626), first visit (1), a long list (1); then switch to the slowest app over 150 ms (3: 152, 156, 168 ms scaled) | 7 (2026-11-19 to 2026-11-22, main at 02:30 UTC) | Builder | Switch budget set by #626, and #701 made switching faster. The slowest are now Calendar (median 182 to 239 ms as measured) and Notes (170 to 247 ms); Notes is the slowest in nearly every run, at 1.6 to 2 times the median switch, with no app-side hotspot in a profile. #762 sets the budget to 180 ms to fit the runners' spread (passing runs 105 to 143 ms); see [Speed](speed.md) |
| `music.spec.ts:89`, `:218`, `:406`, `:522`, `:568` | "Target page, context or browser has been closed" on a click after the window hung, each at its 1-minute timeout | 3 (2026-11-22: app/music-mixer 00:17, main 02:30, app/music-clip-loops 03:10) | Builder | Fix in #760 (test only). Not a hang: Music reopens the last song a moment after it starts, turning the songs list into a tab behind the Library, and a click aimed mid-switch waited on a hidden or detached row for the test's minute. `openSong` now retries until its click lands |
| `music.spec.ts:329` | "Target page closed" on a click | 1 (2026-11-22, after #760) | Builder | Watching. A different test from the five #760 fixed |
| `music.spec.ts:230` (the demo ask, Try another) | Try another's change never came in before the 15 s wait ran out; then (after #991) the first change's review bar never came in | 9 (2026-11-27 to 2026-12-02: four times on main; #1019 on both tries after #991; #1035 on both tries after #1025; shell/result-piece and app/music-arpeggiator on 2026-11-29: the bass change's group never showed; main at 38c9c6b on 2026-12-02, both tries: after the last Keep the bass clip was still dashed when the 5 s wait ran out) | Builder | #991 made `useTurnChanges` read one at a time. On #1019 the window still sent 15 `changes.lastTurn` reads in 15 s as the turn ended (every app's review, the marks, Files), each running several git steps and taking up to 6 s on a slow runner, while the turn's own `files.edit` waited 3.5 s for its checkpoint. Fix in this change: the window's bridge shares `lastTurn` calls per conversation (`bridge/coalesce.ts`): at most one out and one waiting, and each caller's answer comes from a call begun after it asked. On #1035, after that fix, the turn's checkpoint still waited 13.5 s behind the window's `changes.steps` and `changes.turns` reads (each snapshots the workspace under the same lock). Second fix: those two are shared per conversation in the same way Third step in fix/takeover-unstable: on 2026-11-29 the logs show the turn itself taking 9 to 10 s (checkpoint before it 2.3 to 3 s, each `files.edit` 2 to 3.7 s behind its checkpoint) and the review's `lastTurn` and `before` reads 2.3 to 2.8 s after it, against a 15 s wait for the bar. The wait is now 30 s (the test's own timeout 120 s). Making checkpoints cheaper on Windows is the lasting fix. Fourth step (2026-12-03, test only): the wait for Keep to clear the dashed clip is 30 s too, as Keep re-reads the turn behind the same checkpoints |
| `speed.spec.ts:183` | Switching to Notes over budget (184, 193, 239 ms scaled); then Mail at 182.5 ms scaled, and the long list (589, 618 ms unscaled) | 5 (2026-11-27 to 2026-11-29: #1038 on both tries, main once) | Builder | Fix in this change: the long notebook's rows after the first 30 now come once the switch has played. Keeping Notes alive (#993) didn't help. See [Speed](speed.md). 29 November: the long list was the one figure still measured unscaled, on runners whose start ranges 1.4 to 3.8 s; it is now scaled by start time (budget 350 ms, see [Speed](speed.md)). Mail's one slow median (338 ms as measured) was idle time in the profile, not the app's work |
| `takeover.spec.ts:103` | The turn's summary said "1 change", not 2: the note Mobius wrote right after Resume was missing | 6 (2026-11-28 to 2026-11-29, four on main) | Builder | Fixed by this change (fix/takeover-unstable). On hand back the window resumed Mobius first and took the checkpoint that closes the person's stretch after it. The fake model answers at once, so Mobius's next `files.write` could land before that checkpoint (about 1 s on Windows) and be counted as the person's. The checkpoint, and the count of steps before it, are now taken before Mobius carries on |
| `code.spec.ts:386` | Failed once on a pull request, passed on retry | 1 (2026-11-28) | Builder | Watching |
| `browser-tabs.spec.ts:185` (Air Traffic Control) | The new space's tab stayed "New tab": the address typed into it was lost | 2 (2026-11-28; 2026-11-29 #1018, both tries) | Builder | Fix in this change (test only). The space's tab opens a moment after its name is kept, then takes the address; typed sooner, the address was cleared. The test now waits for the tab and the focused address |
| `mobius-host` `code_lsp` (a project server answers and reports problems) | Checks: the stand-in language server didn't start (`server` was null) | 1 (2026-11-28, #991) | Builder | Watching. Not reproduced in 3 local runs of the whole lib suite. Likely cause: Linux refusing to run a program just written while another test's new process still holds it open ("Text file busy"); #991 tries such a start again and prints why a start failed |
| `shell.spec.ts:33` | "Target page closed" while clicking, as the window resized; on 30 December, no page shown at the moment it was asked for | 3 (2026-11-20 shell/narrow-left-dock, 2026-11-22, 2026-12-30 #1936) | Builder | The December one is fixed: the test asks again while no page is shown. "Target page closed" is still watched |
| `tasks.spec.ts:247` ("Upcoming sorts…", the second ArrowDown) | After a task moved to another list, the next arrow key went nowhere | many (about 1 run in 10 on main to 2026-11-27) | Builder | Fix in #948. Rows are keyed by their line, so the save drew the rows below anew and the one with the keyboard lost it to the page. The new row now takes it, and the test waits for the list to be drawn without the moved task. 40 of 40 runs passed locally |
| `mobius-cored` `models.rs` (a server left behind is cleaned up by the next daemon) | Checks: the old server was still answering 400 ms after the new daemon started | 1 (2026-11-27, #946) | Builder | Fix in #948 (test only). The kill is sent as the daemon starts; the test now waits up to five seconds for the port to close |
| `mobius-cored` `models.rs` (starting another model replaces the one running) | Checks: the old server still answered 300 ms after the new one was ready | 1 (2026-12-01, main at 2f8ff04) | Builder | Fixed by fix/models-replace-wait (test only). Same cause as the row above: the test now waits up to five seconds for each stopped server's port to close, through one shared `closes` helper |
| `speed.spec.ts` (DOM node growth) | DOM growth over its budget on app/calendar-look | 1 (2026-11-22) | Builder | Fixed by #846: not flaky but a real leak. Every Docs or Notes visit kept its editor's Markdown reader in the shared `marked` instance (about 105 nodes a visit). Main now grows 169 nodes, and the budget is 400 (see [Speed](speed.md)) |
| Checks (Rust tests), main | The job hit its 45-minute limit | 1 (main, 2026-11-22) | Builder | Fixed by #845: a deadlock in `sync_pairs` (a lock held while waiting on itself), 1 in 180 under load locally with a backtrace; 0 in 240 after |
| `mobius-host` `local_drive` (stale-version test) | Checks: the version read was older than the one just written | 2 (2026-11-22) | Builder | Fixed by #810 |
| Homeserver build, signing | SignTool: "the file is in use" | 1 (2026-11-22) | Builder | Watching. The runner, not the change |
| Windows end-to-end, screens job | The screenshot push to `ci-screens/main` was refused: two main runs pushed at once ("cannot lock ref", "fatal error in commit_refs_rules") | 2 (main, 2026-11-21) | Builder | Fix in this change: the push tries again up to four times |
| `calendar.spec.ts:419` | The person's coming meetings in the Person panel were empty | 3 (main, 2026-11-19 23:24 to 23:35 UTC) | Builder | Fixed by #636. The test's meeting ended at 23:30 UTC, so after that hour it was no longer "coming". It now runs all day |
| `agent.spec.ts:293`, `approval-modes.spec.ts:184`, `calendar.spec.ts:304`, `whiteboard.spec.ts:128` | Four unrelated tests failed together in one shard | 1 (main, 2026-11-20 00:16 UTC) | Builder | Watching. No change on main touched them, and the next main run was green: most likely a starved runner |
| `mobius-host` `browser::a_bad_mcp_file_changes_nothing_and_is_reported`, `browser::becoming_ready_registers_the_browser_tools_with_the_core` | Checks: both failed together | 2 (2026-11-19, app/messages-tools; 2026-12-24, #1890 at 22a8bb6a, green on its next commit) | Builder | Watching. Green on the PR's next push, so possibly the PR's own change |
| `learn.spec.ts:52` | Escape didn't close Learn | 1 (2026-11-14, #324) | Builder | Watching |
| `shell.spec.ts:96` | After New tab, the tab strip still showed 1 tab, not 2 | 1 (2026-11-15, #387) | Builder | Watching. #387 doesn't touch the browser, and it passed on its one re-run |
| A `mobius-host` lib test (unknown) | Checks: the type check's second `cargo test --lib` run failed after the full Rust test step had passed, with no test name shown | 1 (2026-11-15, #391) | Builder | Watching. #391 is docs only and passed on its one re-run. 25 local runs of the host lib tests found nothing. The type check now runs only the type-export tests, and prints the test output if they fail |
| `mobius-workspace` `photos.rs:916` (a look is kept as a filter, hidden from the albums and taken away again) | Checks: the two filters both named "Warm film" came back in the other order | 4 (2026-12-02 to 2026-12-03: main at b0288d2, #1141, #1136, #1139) | Builder | Fixed by #1142 (2026-12-03). Filters were sorted by name only, so two with the same name kept the folder's own order, which differs between file systems; they now sort by name and then by file ("Warm film" before "Warm film 2") |
| `mobius-runtime` `server.rs:200` (a leftover server from a previous run is stopped) | Checks: the port was still reachable after the leftover server was stopped | 1 (2026-11-15, main) | Builder | Fixed (2026-11-15). The other tests in the file start servers on free ports at the same time, so the freed port can be taken at once; the test now checks the process ended |
| `mobius-host` `bridge.rs:942` (removing all data empties the data folder) | Checks: "1 items could not be removed" | 1 (2026-11-14, fix/warm-checkpoints) | Builder | Fixed by this change. Something still writing into the folder as it was emptied made one removal fail; Remove all data now takes up to five passes, which also covers a file held a moment on Windows |
| `notes.spec.ts:187` (was :179; a step's Undo takes its review away) | The last typed character (" Mine.") was not on disk within 5 s | 8 (2026-12-05, main f90e3444, both tries; 2026-12-10, app/notebook-round-2 #1415, passed on retry; 2026-12-11, main, passed on retry, and #1472; 2026-12-15, main cbde76d7, both tries: " M" on disk, "ine." lost, the first since #1479; 2026-12-22, three runs, passed on retry: " Mine." or its last letters lost) | Builder | Not fixed: the cause of the last sightings is not known. The test now logs what the page shows when it fails (`[notes] on screen`). #1479 fixed one cause: a change event for the open page (here the step's Undo) can arrive late and read the page again; the read finished after " Mine" was saved and "." typed, and put the saved text back on screen, so the "." was never saved. A reread of the open page is now dropped when something was typed while it was read |
| `cards-app.spec.ts:68` (Progress, Today) | "Today" held 0 instead of 1: the forgotten card is due in 10 minutes, which was tomorrow on a run at 23:55 UTC | 1 (2026-12-10, main 33938fcf, both tries) | Builder | Fixed: the test counts Today and Tomorrow together |
| `speed.spec.ts:183` (December) | A figure over its budget: the long list (406.7, 444.3 ms scaled) on main 162a161e, both tries; switch to the slowest app (208.6, 205.5 ms scaled; Mail's median 406 and 427 ms as measured) on #1323, both tries; once on #1312, passed on retry; the long list again on main f60faa15 (411.1 ms scaled, 587 ms as measured, start 2,141 ms), passed on retry | 22 (2026-12-21 #1733, a timeout-only change: slowest switch 237.8 and 205.9 ms scaled, Notes 489 and 445 ms as measured; 2026-12-21 main cba1d00c, both tries: slowest switch 231.7 and 222.1 ms scaled, Notes median 545 and 502 ms as measured while every other app was 160 to 240; the next main run, d57dffbd, had Notes at 242; 2026-12-18 two shell PR branches, slowest switch, on both tries; 2026-12-07 to 2026-12-17; 2026-12-17 also main d6fe7d98, both tries, and fix/server-port-test, both tries (long list 334 and 342, slowest app 191 and 194 ms scaled), and #1577 (long list 465 and 535 ms scaled, starts 1.7 and 2.2 s); 2026-12-16 and 17, the slowest switch on main e36a75f8 and cc10bd4c and on shell/site-permissions, and the long list on #1576 (358 and 373 ms scaled, both tries); after #1361 main 2559988a, 372a35c7, 582bf19e, each passed on retry; 2026-12-15, two shell branches, both tries, before #1533 scaled the switch budgets; 2026-12-16, #1539 and #1540 on a runner starting Mobius in about 3 s: DOM nodes 6,669 on #1539 was its own leak, fixed in it; the slowest switch 231 and 245 ms scaled on both) | Apps lead (speed pass) | 22 December: the trace recorder's own work was inside the measured time, and Notes was styled twice on each switch; both fixed (see [Speed](speed.md)), watching. Before: budgets raised to 400 and 200 ms in fix/server-port-test (see [Speed](speed.md)); watching runs past 450. Watching after #1387 (was "fixed by #1361"). Chromium now starts only when the Browser needs it (#1325), and the long list was still over on a runner with an ordinary start. A profile showed the rows were not the cost: making Notes' editor on the first visit was. #1361 makes the editor two frames after the switch. #1361 was not enough: three more retried sightings on main after it (2026-12-09). Fixed by #1387: with the CPU slowed fourfold, the editor #1361 put two frames later was still built before the timed frame was drawn (about 300 ms); it now waits for an idle moment after those frames (at most 150 ms). Locally at 4x slowdown the long list went from 570 to 1,224 ms down to 175 to 352 ms |
| `calendar.spec.ts:621` (a custom repeat) | Reopening the event timed out: no Standup in the week shown | 6 (2026-12-08 to 2026-12-09: main three times, #1353, #1354, #1355; all both tries) | Builder | Fixed by #1356 (test only). The event starts tomorrow and the rule was always Monday and Wednesday, so from Wednesday to Saturday its start was not one of the rule's times and nothing showed. The rule's days now include tomorrow's |
| `browser-tabs.spec.ts:241` (was :228; a pinned tab's link opens in a peek) | No peek showed: the link loaded in the tab | 9 (2026-12-08 main 8dcaf47c, #1355 passed on retry, #1353 both tries; after #1357: main 2338880d and 481945a8, app/type-2, app/money, app/mail-invites, each passed on retry; 2026-12-17 #1594, passed on retry) | Builder | Fixed by fix/pinned-peek-while-loading. The log on #1594 named the cause: `not peeked: the tab is still loading (gesture 1)`. Some of the page was still loading after the tab's state said it had finished, and a link was refused while loading, because a move then could be a redirect. A redirect has no user gesture, so a move the engine reports as a click now opens in a peek even while the page loads |
| `code.spec.ts:1058` (Discard in Changes) | The second file's discard question never showed | 1 (2026-12-08, #1348 both tries) | Builder | Fixed in #1348 (test only): the click landed on the list being redrawn after the first file was put back; the test waits for the redrawn list |
| `agent.spec.ts:152` (reload brings the conversation back) | The reply "Done." never showed after Allow once | 1 (2026-12-09, #1353, passed on retry) | Builder | Watching |
| `music.spec.ts:3995` (a plug-in instrument plays in place of its own) | Failed once, passed on retry (a Studio test on the same PR had hung its shard earlier) | 1 (2026-12-08, #1329 app/video-overlay) | Apps lead | Watching |
| `mobius-host` `code_debug_node` (a Node program stops at a breakpoint and steps) | Checks: the `ended` event's exit code was null, not 0 (or 1 for the uncaught-error test) | 3 (2026-12-08, main 97248fd1; 2026-12-19, main ff1c68db, `a_condition_a_log_point_a_run_setup_and_an_error_nothing_handles`, a busy day of merges; 2026-12-20, shell/live-bench-fixes: the last `continue` itself failed with "node has stopped") | Builder | Fixed in shell/live-bench-fixes. Letting the program go, Node can end and the connection close before the answer to Resume is read (the line Node prints as it waits to be let go is watched on another thread, which closes the connection): a step whose answer is lost that way now counts as done, and "ended" says how the program finished. The wait for Node's exit code is 30 s, not 10. `a_running_program_is_attached_to_and_runs_on_when_let_go` (4 threads, 2026-12-23; 11 of 140 here) was another fault: Node crashed (SIGSEGV) when the connection was cut while the program logged. The inspector is now switched off first: 0 of 150 The null code came back on 2026-12-24 (2 of 25 on Linux, and `code.spec.ts` 4 of 21): Node 22 itself crashed when the connection was cut as its program ended. The inspector is switched off first now: 0 of 60 |
| `three-d-app.spec.ts:396` | "Filming" never showed | 6 (2026-12-09 to 2026-12-10: app/type-2 both tries, app/mail-summary passed on retry, app/notebook-round-2 #1415 both tries; after #1422, 2026-12-11: main 39eb8129, aa7bfec8 and 4001dd85, each both tries) | Builder | #1422 (wait for the scene's objects before Ctrl+F12) was not enough. Fixed by fix/scene-film-unstable (test only): the press is made again only while neither "Filming" nor the film has shown, and either counts as started, since the key can be lost while the view is drawn again and a half-second film can come and go between two looks |
| `projects.spec.ts:215` | Failed once, passed on retry | 2 (2026-12-09 to 2026-12-10: app/type, app/forms) | Apps lead | Watching |
| `paint.spec.ts:448`, `docs.spec.ts:366`, `motion-app.spec.ts:191`, `composer.spec.ts:60`, `tasks.spec.ts:168` | Each failed once and passed on retry | 1 each (2026-12-09 to 2026-12-10, app branches) | Apps lead | Watching |
| `code.spec.ts:413` (Screen in the preview) | The context strip's Screen button never showed | 3 (2026-12-09 an app branch, passed on retry; 2026-12-11 #1455 both tries, twice) | Builder | Fixed by fix/code-screen-unstable: the preview's first read of the Browser's tabs could come back after a newer state that already had the preview's tab, and put back the older list without it, so the Screen button stayed hidden until some later change. A first read that comes after a sent state is now dropped |
| `history.spec.ts:34` | "Fixture home" was not in history | 3 (2026-12-11: #1467, #1469 and #1470, both tries) | Apps lead | Fixed by #1474 (test only): waits for the start page's title before visiting the next |
| `files.spec.ts:766`, `:802`, `wiki.spec.ts:574`, `:603` ("Yesterday") | A change 26 hours back read as two days ago | 8 (2026-12-12 00:00 to 02:00 UTC: main four times, #1464, #1465) | Apps lead | Fixed by #1476 (test only): the change is put at yesterday's noon |
| `approval-modes.spec.ts:81` (Propose) | The reply "Made it." never showed | 1 (2026-12-11, #1464, both tries) | Builder | Watching |
| `calendar.spec.ts:814` (birthdays from Contacts) | Failed once, passed on retry | 1 (2026-12-20, claude/project-thread-vh8ml0 78d589f5) | Builder | Watching |
| `approval-modes.spec.ts:187` (sign in once per task) | Failed on both tries | 1 (2026-12-20, claude/project-thread-vh8ml0 78d589f5; the branch's next commits passed and it merged as #1725) | Builder | Watching |
| `shell.spec.ts:133` | Failed on both tries: the page was found twice, as a history item and as the open tab, and Enter took the history item | 2 (2026-12-11 main, 2026-12-15 #1499) | Builder | Fixed: a history page open as a tab is listed once, as the tab |
| `sidebars.spec.ts:106`, `video.spec.ts:325` | Each failed once and passed on retry | 1 each (2026-12-11, main and #1464) | Builder | Watching |
| `contacts-app.spec.ts:131` | Undo of deleting two people left 5 of 6: an older list read landed after a newer one | 2 (2026-12-11 #1464, 2026-12-14 #1500) | Apps lead | Fixed by #1506: only the latest read counts |
| `photo.spec.ts:146` | Timed out at 1 minute on both tries (Mobius adds an adjustment, shown dashed) | 4 (2026-12-14, main at #1488; 2026-12-15, main 4ae63e18, both tries; 2026-12-16, main 562cccb1, both tries; 2026-12-22, main 4d1ee103, passed on its retry) | Builder | Watching. #1747 fixes a message sent while the panel changes chat, the likely cause, though not proven |
| `paint.spec.ts:499` (was :481, :483; Mobius adds layers, dashed until kept) | Two real bugs, both a save landing at the same moment as Mobius's layers: the host paired the old list of layers with the new file's pictures, so the picture could not be read and was kept as "(this copy)" without them; and the window took the same layers in twice | 4 (2026-12-15, main cbde76d7; 2026-12-17, main 054be030, both tries; 2026-12-21, main 53346747; 2026-12-22, #1738, both tries) | Builder | Fixed 2026-12-22: `Paint::alone` holds the file from the read to the write, and layers are checked against those already taken in just before they go in |
| `passwords-app.spec.ts:467` (Open and sign in) | The bar's menu closed under the press while the new vault's page was still opening | 1 (2026-12-31, #1959, passed on its retry) | Builder | The test now waits for the vault's page before it opens the menu; the cause is likely, not proven |
| Suite time limit (`e2e shard 3`) | The fullest shard reached the 45-minute `globalTimeout`, 22 to 27 tests not run | 6 (2026-12-15 to 2026-12-16: three shards on main 0bca3170, 1115fb34, then four shards on main f0e3f045, #1539, #1540) | Builder | Fixed by #1538 (four shards) and then #1540 (six): every shard finished in about 30 minutes after. Seen again 2026-12-31 (#1959: one shard on a slow machine, 5 tests not run, the suite had grown to 224 minutes): seven machines and new times |
| `keyboard.spec.ts:56`, `mail.spec.ts:643` | Each failed once and passed on retry | 1 each (2026-12-14, main at #1488) | Builder | Watching |
| `mobius-host` `sound_local` (loops share the program with sounds, and each goes alone on remove) | Checks: the second setup saw the first still busy | 1 (2026-12-09, app/type-2, passed on retry) | Builder | Fixed by #1379. `setup()` marked the program as downloading only inside the thread it started, so a check straight after could see the old state; it now marks it before starting the thread, and the thread clears `busy` after setting its end state |
| `messages.spec.ts:113` (Catch me up asks Mobius once) | Two model requests instead of one | 1 (2026-12-18, #1596, both tries) | Builder | Fixed in #1596 (test only): the test gave the model no answer, so the stand-in refused with a 500, which the agent now asks again once (#1593); the count raced the retry. The test gives one answer |
| `mobius-server` `the_token_and_port_stay_the_same_between_starts` | Checks: the kept port was taken by another test between the two starts (45243 vs 38863) | 1 (2026-12-17, main 323f9715) | Builder | Fixed in fix/server-port-test: the test asks whether a port is free of a stand-in, not the machine |
| `mobius-host` `terminal_pty` `a_shell_that_ends_says_so_with_its_code` | Checks: no exit event within the wait on a loaded runner | 4 (2026-12-18: main three times, fix/live-composer-fit) | Builder | Fixed by #1638 (waits up to `PATIENCE` for the exit event and the last output). No sighting since |
| `settings.spec.ts:414` (Advanced: at the step limit) | `getByText('Saved')` also matched the new "Save everything set in Settings" row | 3 (2026-12-18: main twice, shell/settings-fold-accounts) | Builder | Not unstable: two pull requests green apart (#1642 added the row). Fixed in #1643 with `exact: true` |
| `pdf-app.spec.ts:201` (Mobius fills in the form) | PDF could not draw ("The `container` must be absolutely positioned") | 1 (2026-12-22, #1773, passed on retry) | Builder | Fixed in #1773. A real bug: opened before its stylesheet had arrived, PDF.js refused to start |
| `terminal.spec.ts:176` (a real terminal in tabs) | Failed on both tries on a thread branch | 1 (2026-12-18, claude/project-thread-qa2rj4) | Builder | Watching |
| `files.spec.ts:302`, `:403` | A file just copied or renamed was missing from the list | 5 (2026-12-22 to 2026-12-23, each passed on retry) | Builder | Fixed by fix/files-notes-races, and a fault people could meet: the folder is listed after each file, and an older listing arriving last hid the newer files. Only the newest listing is shown now |
| `settings.spec.ts:564` (the voice box) | The tuning put back had a lower pitch than expected | 4 (2026-12-22, each passed on retry) | Builder | Fixed by fix/files-notes-races (test only): the tuning was read before the key press was saved |
| `browser-tabs.spec.ts:198` (Air Traffic Control) | The link did not bring Work forward | 3 (2026-12-22, each passed on retry) | Builder | Likely fixed by fix/files-notes-races (test only): the test opened the link before Personal's own tab had come forward, which then came over it. Not reproduced |
| `live-documents.spec.ts:18` | The second editor did not hear the first's steps | 9 (2026-12-22 to 2026-12-23) | Builder | Fixed by #1796 (test only): the test waits until the page hears |
| `speed.spec.ts` (December, long use) | "Target page closed": the window closed by itself | 10 or more (2026-12-22 to 2026-12-23) | Builder | Fixed by #1796: a fault in Tauri before 2.13, not the test |
| `voice.spec.ts:100` | Read replies aloud: the reply never reached the speech server | 6 (2026-12-22 to 2026-12-24, twice on both tries) | Builder | Fixed by #1846, and a fault people could meet: a turn over within one redraw was never drawn as busy, so the panel did not see it end and stayed silent. Turns that end are now counted (1 of 14 failed on a busy computer before, 0 of 14 after) |
| `new-look.spec.ts:177` (Discard in the Ask box) | The words Mobius changed stayed | 3 (2026-12-23) | Builder | Fixed by #1846, and a fault people could meet: Discard pressed before the page had read what Mobius changed was refused. It waits for the page now |
| `browser-ads.spec.ts:45` | 4 blocked where 3 were expected; then an advert's picture asked for with blocking on | 10 (2026-12-23 to 2026-12-24) | Builder | The count: fixed by #1846, an address Chromium asks for twice is counted once. The picture (test only, fixed after it): the page before the reload was taken for the reloaded one, whose requests then came late. Three more sightings the same day, of the picture and of what a page loads first, point to a fault people could meet: for a moment after a new page takes the old one's place it has no address, and nothing it asked for then was blocked. #1878 goes by the origin that asks. Not reproduced on Linux |
| `video.spec.ts:139` (a film by the system's MP4 encoders) | 9 and 8 pictures where more than 10 were expected | 1 (2026-12-24, #1878, both tries) | Builder | Fixed by #1878, and a fault people could meet: the window made each picture's JPEG only when it was idle, so films made on a busy computer lost pictures. A worker makes them now |
| `recorder.spec.ts:165` | A recording moved to the Trash stayed in the list of folders for 5 s | 3 runs, both tries (2026-12-24, all before #1846 was merged) | Builder | Cause not known. The players let go of the file since #1846, and a refused move is tried again for 3 s. It passed twice after the test was made to say what is left and why |
| `speed.spec.ts:187` (first start) | First start 7 to 11 s against 6.5 s | 6 (2026-12-23, 05:00 to 06:30 UTC) | Builder | Fixed by #1799 (the machine's first start was cut short before the tests). No sighting since |
| `sheets.spec.ts:446` (Export as Excel) | The Share menu closed before Export as Excel was pressed | 2 (2026-12-23) | Builder | Watching. One more sighting makes it a blocker |
| `browser-tabs.spec.ts:104` (Recently closed) | The first tab was not there yet | 1 (2026-12-24) | Builder | Fixed by #1846 (test only) |
| `front.spec.ts:244`, `live-notes.spec.ts:59` | The bar's empty places; a note open in another window | 1 each (2026-12-24, passed on retry) | Builder | Watching |
| `recorder.spec.ts:333` (was :208; the real screen of a Windows computer) | The film kept 2.5 and 2.6 s although the bar's clock had reached 4 s; passed on retry | 2 (2026-12-24 #1902, 2026-12-25 #1909) | Recorder thread | Watching. It may be a real loss at the start of a recording, not only the test |
| `voice.spec.ts:100` (Read replies aloud) | The new reply was never sent to the speech server within 5 s | 5 (2026-12-25, #1890 and #1910; 2026-12-30, #1935, and both tries on #1937 and #1934) | Agent thread | Fixed in 0.1.50, and a fault people could meet: a list of chats asked for during the turn arrived after its end, still saying the chat worked, and that stopped the voice. Seen in 6 of 16 runs on a busy computer before, in 0 of 20 after |
| `database.spec.ts:883` (Keep in Database) | Keep kept the turn after the one that was shown | 1 (2026-12-29, main 41a64202, both tries) | Builder | Fixed by #1935. It was a real fault in ten apps, not the test |
| `code.spec.ts:187` (Fix with Mobius) | Two runs of `npm test` and the checkpoints around them took more than the 5 s the test waited | 3 (2026-12-29 to 2026-12-30, twice on both tries) | Builder | Fixed: it waits 20 s. Fewer starts of git at each step follow |
| `screens.spec.ts:57` | Mobius ended with 0xc0000005 as it was closed, two seconds after its start; passed on retry | 1 (2026-12-30, #1935) | Builder | Watching. One more sighting and it is looked into as a crash |
| `video.spec.ts:1152`, `motion.spec.ts:86`, `three-d-app.spec.ts:395`, `three-d-app.spec.ts:1672` | Each failed once and passed on retry | 1 each (2026-12-28 to 2026-12-30) | Builder | Watching |
| `video.spec.ts:1267` (a whole film from one ask) | The film was made without its new shot | 3 (2026-12-30, both tries on #1939) | Builder | Fixed, and a real fault: a plan read before the last choice arrived after it and undid it, so Make it could leave out a shot that was put back, or pay for one that was left out |
| `design.spec.ts:320` | The Designs button was looked for before the design had opened, and it is there only then. The tests wait for the design first | 2 (2026-12-24 and 2026-12-25, #1916, passed on retry) | Builder | Fixed 2026-12-25 |
| `front.spec.ts`, all but the first test and the one with no other program | The press on the other program's window landed on Mobius. A list of the windows taken on CI showed that window right behind Mobius's: Windows had not let it go on top | Every full run from 2026-12-25 to 12-29; once both tries (2026-12-29, #1926) | Builder | Fixed in #1930: the test brings that window up before it presses |
| `front.spec.ts`, the words selected in the program under it | Nothing was seen of the other program: asked for the first time, it did not answer within the 350 ms the field waits. The field is made to open without it then | 2 (2026-12-29, #1926 and #1930, passed on retry) | Builder | The test opens the field once more, as a person would |
| `files.spec.ts:1164`, `music.spec.ts:4430` | Trying `files` on a PC found nothing wrong; the plug-in had not become the track's instrument within 5 seconds | 1 and 2 (2026-12-25 and 12-29, passed on retry) | Builder | Watching. The plug-in test waits longer and says how long it took: a time near 30 s would mean the pick was lost, not slow |
| `video.spec.ts:1298` | A film whose new shot is refused: the 3D scene's shot was missing from the film. Video put back the older film it was still reading when the shot came in | 4 (2026-12-25, twice in a row on #1923) | Builder | Fixed in #1923 |
| `design.spec.ts:540`, `new-look.spec.ts:177`, `shell.spec.ts:58` | Each failed once and passed on retry | 1 each (2026-12-24 to 2026-12-25, #1894 and #1902) | Builder | Watching |
| `mobius-host` `server_sync` (one switch and a code keep two computers in step) | Checks: "timed out waiting for the laptop to notice" | 2 (2026-12-25: main 42770756, #1900) | Builder | Fixed by #1913: the test asked for a round too often to see "offline", and an edit really could wait a minute after a short absence |
| `file-boxes.spec.ts:86` (where to save) | After the path and Enter, Windows' box sometimes stayed open | 3 (2027-01-01: #1967 on both tries, #1965 passed on retry) | Builder | Changed in #1968 (test only): it then presses the box's own button, as it did for a folder. Enter wasn't taken because keys were lost while the path was typed (seen 2027-01-02, #1992: `arden.keyx`); it now reads the field back and types again |
| `design.spec.ts` (All designs shows every design by its picture) | Design opened on Poster, not Home: both were written in the same moment, and the newest opens | 3 of 6 runs on Linux (2027-01-01) | Builder | Fixed in #1968 (test only): Poster is made older |
| `contacts-app.spec.ts:238` (pressing and holding a name) | The name's card never showed: it was pressed while the list was still sliding in | 3 (2027-01-01 to 2027-01-02: #1988 on both tries, #1986, one try by hand) | Builder | Fixed by #1990 (test only): it rests the pointer on the name first, which waits for the list to stand still |
| `database-desk.spec.ts:354` | The bar did not name a change Mobius made right before it finished | 1 (2027-01-01) | Database | Fixed by #1990: a real fault, not the test |
| `find-by-meaning.spec.ts`, `play-app.spec.ts:447` | The launcher was still closing; a file was read while it was being saved | 1 each (2027-01-01 and 02, on Linux only) | Builder | Fixed by #1990 and #1992 (test only) |
| `tasks-desk.spec.ts:210` (a new list) | In a small window Alt+L brought no lists: it was pressed before the window had become small | 1 (2027-01-02, on Linux) | Builder | Fixed with the sighting (test only): it presses again when they went with the resize |
| `tell-me-when.spec.ts:223` (no reply by the time given) | The time given is a whole minute up to 60 seconds off, and a test ends after 60 seconds: it failed when begun early in a minute | 1 (2027-01-02, on Linux) | Builder | Fixed with the sighting (test only): this test has 150 seconds |
| `renamed-while-open.spec.ts:118` (a file in a project) | A real fault in Code: a folder renamed just as a save answered put the file's old time back, and the next save was taken for a change by another program | 3 (2027-01-02) | Builder | Fixed in Code with the sighting: a rename changes only the path of the open file |
| `play-app.spec.ts:423` (a person is made in the game) | The Person maker was not there after five seconds, drawn in software | 2 (2027-01-02, once on #2009, both tries on release/v0.1.59) | Builder | Given 30 seconds |
| `use-in-studio.spec.ts:105` (making a film is stopped) | Cancel could not be pressed for half a minute: the window drew nothing of its own while it made a film's pictures | 2 (2027-01-02, both tries on release/v0.1.59) | Builder | Mended: making a film leaves the window a whole frame four times a second |
