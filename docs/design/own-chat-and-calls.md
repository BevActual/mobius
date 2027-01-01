# Mobius's own chat and calls

Status: partly built (step 2a, and what is listed under
[already built](#what-is-already-built-2026-12-11-to-12-12-all-on-main)). Andrew decided this on 2026-12-16 at 09:32 UTC: "the point of our mobius should be to own these types
of things so we can actually build a true workspace competitor".

## The decision

Mobius builds its own team chat and calls. It does not lean on Slack, Teams or Discord.

- **Our own work goes into the team space.** That covers Messages channels and DMs on the team's Mobius server, and
  calls on its LiveKit.
- **The Slack, Teams, Telegram and Discord connections in Messages stay as they are.** They are a way to keep reading
  old chats, not the product. They get only fixes, no new features.
- **Leaving another chat is an import, not a live link.** A Slack or Teams export (or an admin's token) brings the
  channels, history and files into the team space once.
- **Live bridges come last, if at all.** They are only for teams that must keep talking to a partner on Slack or Teams.

## What is already built (2026-12-11 to 12-12, all on main)

| Piece | Where |
| --- | --- |
| Team chat on Matrix: accounts follow the team, a team space with General, channels, DMs, end-to-end rooms | [mobius-team-chat.md](mobius-team-chat.md) C1/C2, `mobius-server --chat`, host `team_chat.rs` |
| Calls on LiveKit: passes minted by the Mobius server, who is in a call via MatrixRTC state, a call window with an end-to-end key per person | C3, `mobius-server --livekit`, `call-media.ts` |
| Meetings: a Calendar event with a call room, Join, shared team calendars and free/busy | C4, K1/K2 |
| The runner: a team's always-on Mobius, which takes jobs and answers in a chat DM | [mobius-job-runner.md](mobius-job-runner.md) R1/R2 |
| Messages screens modelled on Slack, and the local Mobius space on a downloaded Tuwunel | [messages.md](messages.md), host `homeserver.rs` |

What is missing is everything that makes it feel like a product rather than a set of parts. Nobody can start it
without setting up two other servers. Mobius isn't in the conversation. Phones can't reach it. Nobody can bring
their old chats over.

## The plan, in build order

Each step is one PR or a short stack, and each is useful on its own.

### 1. One program for a team (Builder)

`mobius-server --chat-built-in --calls-built-in` runs Tuwunel and LiveKit itself, so a team starts one program.

- The binaries come from Mobius's own GitHub releases and are checked against pinned SHA-256 sums, as `homeserver.rs`
  already does for the local space. `homeserver.yml` adds a Linux x86_64/aarch64 Tuwunel. LiveKit's own release
  builds (Apache-2.0) are re-published beside them with pinned sums.
- The server writes their config into its data folder. It makes the registration token, the LiveKit key and secret,
  and the TURN credentials, then runs both on 127.0.0.1. It restarts them if they stop and stops them when it quits.
- Matrix already goes through the Mobius server's own address. LiveKit's signalling goes through it too
  (`/livekit/*` upgraded to WebSocket). Media uses LiveKit's UDP port, plus TURN over the server's TLS port for
  networks that block UDP.
- Teams that already run Tuwunel or LiveKit keep the current flags (`--chat <url>`, `--livekit <url>`).

### 2. Mobius in the conversation (Builder: runner and host; Apps lead: screens)

- **@Mobius in any channel or thread.** The team's runner, or the asker's own computer when no runner is set up,
  answers in the thread. It reads only that room, and only what the asker can read. Its answers show with Mobius's
  dashed edge.
- **Changes wait for the asker.** A change it offers (a doc edit, a task, a calendar event) waits in the thread with
  Keep and Discard for the person who asked. Mobius never acts on someone else's say-so.
- **Catch me up.** This summarises unread messages in a channel, on the asker's own device.
- **In calls.** Mobius joins only when someone presses "Bring Mobius". It takes notes, captions and actions on the
  device of the person who brought it, and posts them to the channel when they are kept. The server never records.

**Built first (2a):** `messages.askMobius(account, room, { ask, about, thread })` runs "@Mobius …" on the asker's
own computer (`crates/mobius-host/src/apps/messages/room_ask.rs`). Messages calls it after the person's own message is sent; it is
never started by anyone else's message. Mobius is given that conversation's last 40 messages, as this person can read
them (decrypted on their verified computer). The turn is an ordinary one, so steps that ask wait in the Mobius panel,
and changes wait for Keep or Discard there. When the turn ends, its last words are posted in the asking message's thread
as this person, with `org.mobius.agent: { conversation, changed }` in the content. Mobius's apps draw that as Mobius's
answer (`ChatMessage.mobius`) and give the asker Keep and Discard for that conversation's changes. Other Matrix apps show
a plain message. In Messages (`apps/desktop/src/apps/messages/messages-mobius.tsx`): Send checks the same rule as the host
(`asksMobius`). Asked in the conversation, the message's thread opens beside it, and "Mobius is working on it…" shows
there and under the message until the answer is in its thread. The answer is dashed and marked "Mobius" ("Mobius for
<name>" for everyone else). For the asker, the turn's waiting changes show under it with Discard and Keep, the same
calls as the Mobius panel's strip, so keeping in either place settles both. There is no Try another there, because it
would ask the panel's own chat. Next: the team's runner answering when the asker's computer is off (it needs its own verified device
in the room), Catch me up, and Bring Mobius in calls.

### 3. Slack-grade channels (Apps lead, on the same bridge)

- Threads panel, @mentions, unread and Activity, notifications with "Do not disturb" hours, and saved items.
- Pinned items, channel files tied to the team's shared folder in Files, and live previews of Mobius documents.
- Huddles: an audio call that is one click from any channel. Status and away.
- Search across the team's channels on the device. Rooms are end-to-end encrypted, so the server can't search them.

### 4. Guests (Builder)

- An invite link for someone outside the team gives a guest account limited to the channels it names.
- A meeting link for a person with no account at all joins one call from a browser page that the Mobius server
  serves.

### 5. Phones and the web (Builder)

- The Mobius server serves the chat and call screens as a web app that can be installed on a phone. It is the same
  TypeScript as Messages, with Matrix in the browser through `matrix-sdk-crypto`'s WebAssembly build.
- Notifications reach the phone through Web Push from the Mobius server. The push carries no message text, only
  "new message in #channel".
- This later becomes the phone app's Messages tab (server stage 5).

### 6. Bringing old chats over (Builder)

- **Slack export** (the zip a workspace admin downloads): channels, threads, reactions and files become rooms in the
  team space. Messages are posted as their authors' accounts where those people are on the team, and as "imported"
  otherwise.
- **Teams** history comes in through Microsoft Graph with an admin's consent (Chat.Read.All and ChannelMessage.Read.All).
- Both run once, with a report of what came in and what was left out.

### 7. Live bridges (later, only if a team asks)

These are Matrix appservice bridges for Slack, Teams or Discord. We use only MIT or Apache bridges, or write our own.
Never AGPL.

## Rules every step keeps

- **The server can't read chats or calls.** Rooms use Megolm. Calls use LiveKit's insertable-streams encryption with
  keys sent in the encrypted room. Notes and captions are made on a person's own device.
- **Licences.** Only MIT and Apache pieces: Tuwunel, LiveKit server and client, matrix-sdk-crypto. Never Synapse,
  Element or Element Call (AGPL).
- **Self-hosted now, a hosted service later.** Every row carries its team id. Nothing in these steps costs money or
  needs a Mobius company server.
