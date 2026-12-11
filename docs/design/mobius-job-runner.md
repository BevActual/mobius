# Jobs that keep running when the laptop is shut

Item 4 of the order Andrew approved on 11 December 2026 ("Go ahead", after `what-people-want.md`): server-run agent
jobs that can be sent from a phone. Two wishes sit behind it. People want the agent to keep working with the lid
closed, which is the main praise for ChatGPT Work and Muse. They also want to start a job away from their desk.

This page is the plan. It builds nothing hosted and nothing that costs money: the runner is software the person runs
on their own machine, with their own agent sign-in.

## The idea in one paragraph

A **runner** is Mobius without a window: a new program, `mobius-runner`, built from the same host code as the desktop
app. It runs on an always-on machine the person owns, usually the box that already runs `mobius-server`, or a spare PC.
It joins sync like another computer: a pairing code when the person is solo, or a team sign-in. So it has the whole
workspace, the same apps' tools and the same agent. Jobs reach it through a **job list** in the person's vault, which
every computer of theirs can add to. They can also reach it as a **chat message** to the runner in team chat, which any
Matrix app on a phone can send today. The runner does the job, and its changes sync back like any other computer's.
Each job's result lands in the Inbox with Keep and Discard, exactly as a local agent turn does.

## Why this shape

- **The server stays blind.** `mobius-server` never sees a key, and running an agent needs the plain files. The runner
  holds the key the way a laptop does, on a machine the person chose. We never move the key to the server process and
  never make a Mobius cloud.
- **No new agent.** The runner drives the same agents as the desktop: the person's own Claude Code or Antigravity CLI
  signed in on that machine, an API key they give it, or a local model. Mobius never proxies anyone's sign-in.
- **Phone now, phone app later.** Team chat (#1454) already gives every person a Matrix account on their own server,
  and Element X or any other Matrix app on a phone can talk to it. A direct message to the runner is a job. The phone
  app (server stage 5) later writes to the same job list.

## Pieces

### R1. The runner and the job list

- **`mobius-runner`** (new binary in `crates/mobius-host`, no Tauri).
  - `mobius-runner pair <server> <code>` joins like a new computer, and `mobius-runner sign-in <team link>` joins with
    an account.
  - Then it runs sync rounds and the agent loop, with logs to stderr.
  - It keeps its data folder (`--data`) like a desktop profile, and its secrets go in a file only its user can read,
    since there is no system keychain on a server.
  - Docker image and systemd unit beside the server's.
- **Job list**: a sealed JSON CRDT document in the person's own vault, at a new HKDF id (`key.jobs_id()`), beside the
  spaces list. Each job is `{ id, ask, app?, from, at, state, runner?, result?, changed?, checkpoint?, updated }`. The
  state is one of `waiting`, `running`, `needs-you`, `done`, `failed`, `kept`, `discarded` or `undone`. Lists of objects with an
  `id` already merge by item, so two computers adding jobs at once is fine.
- **Desktop**:
  - "Run on my server" in the composer's plus menu, and "Keep working when I close the lid" on a running turn, which
    hands the rest of it over.
  - Agents shows the runner's jobs, and the Inbox shows finished ones.
  - That UI goes to the Apps lead, and the bridge (`jobs.add/list/keep/discard`) is the Builder's.
- **One runner takes a job.** Before starting a waiting job, a runner asks the server to claim it
  (`POST /v1/vaults/{v}/claims` with the job's random id and its own). The server keeps the first runner that asked
  and answers it to everyone, so two runners never both start one. The server learns only two random ids.

### R2. Jobs from a phone through team chat

- The runner signs in to team chat as the person's own agent: an account `@p<account>-runner` made by the server the
  way people's accounts are, and visible only to that person.
- It keeps a direct room with them. Each message there becomes a job (`from: "chat"`), and it posts back what it did,
  with the Inbox link for the desktop.
- Replies such as "keep" and "discard" in that room act on the last job, so the round trip works from a phone alone.

### R3. Schedules move to the runner

Settings › Schedules gets "Run on: this computer / my server". Scheduled jobs on the server run with the lid shut.
"Ready-made recurring jobs" (the research's point 4, such as a weekly update from Tasks and Mail every Friday) are
offered there as one-click starts.

### R4. Keep and Discard across computers

- The runner checkpoints before each job, as the desktop does before each turn. It records the checkpoint and the
  changed paths on the job.
- Keep marks the job `kept`.
- Discard writes `discarded`. The runner, at its next round, puts back what it changed from its checkpoint and syncs
  that, so the files return on every computer.
- Until then, the desktop shows the job's changes dashed, from the list of changed paths.

## Limits that do not move

- **The approval floors apply on the runner too.** Sending mail or messages, buying, paying, deleting for good and
  running commands outside the workspace never happen on their own. In R1, a job that reaches such a step stops there
  as `needs-you`, saying which step, and the person runs that part from a computer. Answering from the phone, so the
  job goes on where it stopped, comes with R2.
- **The default permission is Review changes.** A job may change files, and everything it changed waits for Keep or
  Discard.
- **Nothing hosted, nothing paid.** The runner uses the person's own machine and their own agent account. A runner
  Mobius hosts for people is the later service Andrew mentioned (12-11, 05:52 UTC), and is not built now.
- The runner refuses to start without sync, so its work is never stuck on a box nobody looks at.

## Questions for Andrew (none block R1)

1. Should the runner default to the server's own box, or to "any computer you leave on" (such as the PC)? The plan
   supports both, and the docs would lead with the server box.
2. For R2, should a team admin be able to run a shared team runner, with jobs from anyone in the team, or only one
   runner per person? This plan starts per person.

## Order

R1, then R2, then R3, then R4. Each is a PR of its own, with the Apps lead's screens stacked on the bridge.
