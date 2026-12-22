# Team chat and meetings on a Mobius server

Status: built; what follows is in [our own chat and calls](own-chat-and-calls.md) (this was item 2 of Andrew's order, 2026-12-11 11:31 UTC "Go ahead" on
`research/what-people-want.md`: Office round trip, **chat and meetings**, shared calendars, server-run agent jobs).
The Apps lead builds the Messages screens on top of the bridge described here.

## What it is

A team on a Mobius server ([mobius-accounts.md](mobius-accounts.md)) gets a **team space in Messages**: channels,
direct messages, threads, files and calls between the team's people, on the team's own server. It is the Slack /
Teams piece of competing with Microsoft 365. Messages already speaks Matrix (with end-to-end encryption through
`matrix-sdk-crypto`) and already runs a local space on Tuwunel, so the team space is **Matrix on the team's server**,
not a new protocol.

## Rules it keeps

- **The server can't read it.** Channels and DMs are encrypted rooms (Megolm), as Messages' rooms are today.
- **Self-hosted, multi-tenant friendly.** Every row carries its team id; one server can host many teams later.
- **Licences.** Only MIT/Apache pieces are run or bundled: Tuwunel (Apache-2.0) for Matrix, LiveKit server
  (Apache-2.0) and `livekit-client` (Apache-2.0) for calls. Never Synapse, Element or Element Call (AGPL).
- **No Mobius account or company server.** Everything runs on the team's machine.

## Chat

### The server side

`mobius-server --chat <url> --chat-token <file>` points the Mobius server at a Tuwunel the team runs beside it
(on 127.0.0.1, federation off), and at the file holding Tuwunel's registration token.

- **One address.** The Mobius server passes `/_matrix/*` through to Tuwunel, so people use one address and one
  certificate (`--tls-cert`) for files, chat and calls. `GET /.well-known/matrix/client` points at it.
- **Accounts come from the team.** Nobody registers on Tuwunel directly: the registration token never leaves the
  Mobius server. A signed-in person asks `POST /v1/teams/{team}/chat/account` with a password their device derives
  from their key bundle (HKDF, "mobius chat password"); the server registers `@t<team>-<account>:<server>` with
  the token and records it. Any of the person's devices derives the same password and signs in with it.
- **The team's space.** The first admin to open chat makes a Matrix space and a General channel and records the
  space's id with `PUT /v1/teams/{team}/chat` (admin). `GET /v1/teams/{team}/chat` gives any member
  `{ homeserver, space, people: { account: matrix id } }`.
- **Who is in it follows the team.** As shared folders follow groups (A3b), an admin's device reconciles at each round:
  team people with a chat account who are not in the space are invited (and auto-joined by their device); people who
  left the team are removed from the space and its rooms. Channels use the `restricted` join rule (members of the
  space may join), so a new channel needs no invites.
- **Removing a person** also deactivates their chat account (Tuwunel admin API through the server), so an old device
  can't read new messages.

### The device side

- Signing in to a team (Settings › Sync › Team) adds a Messages account named after the team, kept as the local
  space's is (secret `messages-team:<team>`). Signing out of the team removes it.
- Channels, DMs, threads, files, reactions and search are Messages' existing Matrix features: no new screens are
  needed to start, only the team's name and people.
- New bridge (namespace `messages`): `teamChat()` (the team account's status), `makeChannel(name, topic)`,
  `channelPeople(room)`, `startDirect(account)`. People are named from the team's people list, not Matrix ids.

## Calls and meetings

### Calls

- `mobius-server --livekit <wss url> --livekit-key <key> --livekit-secret <file>` points at a LiveKit server the
  team runs beside it (one Go binary, Apache-2.0).
- `POST /v1/teams/{team}/calls { room }` gives a signed-in member a short-lived LiveKit token (HS256 JWT, 10 minutes,
  `roomJoin` for `t<team>-<room>` only, identity = account id, name = their name). The Mobius server mints it; no
  LiveKit secret reaches a device.
- **Who is in a call** is told in the room, MatrixRTC style: each device sets an `org.matrix.msc3401.call.member`
  state event naming the LiveKit focus while it's in the call, so everyone sees "Call going on · Join" in the channel.
- **Encryption.** LiveKit's end-to-end encryption (insertable streams) with a key the caller's device makes and sends
  in the encrypted room; the LiveKit server forwards media it can't read. A new key is made when someone leaves.
- The call window (Apps lead): grid of people, mute, camera, share screen, raise hand, chat beside it, pop out.

### Meetings

- A **meeting** is a Calendar event in a shared team calendar (item 3) with a call room; "Join" opens the call.
- **Meeting notes** (Notes' Meetings mode, already built) records the call's audio on the person's own device, writes a
  summary and actions, and posts them to the channel when kept. The server never records.

## Build order

1. **C1 chat accounts**: `--chat`, `/_matrix` pass-through, `chat/account`, `GET/PUT chat`; host signs the person in
   to the team space and an admin's device makes it and keeps its members. Tests with a fake Matrix server, as the
   local space's tests do.
2. **C2 channels in Messages**: team people's names, make a channel, start a DM (Apps lead screens).
3. **C3 calls**: `--livekit`, call tokens, call.member state, `livekit-client` in a call window (Apps lead screens),
   encryption keys.
4. **C4 meetings**: Calendar event + call room, Join, notes posted back (after shared calendars).

Later: guests from outside the team, bridges (Slack/Teams) into a team space, federation between teams' servers,
and the Mobius server starting Tuwunel and LiveKit itself so a team runs one program.

What comes next, now that Mobius owns its chat and calls (Andrew, 2026-12-16): [own-chat-and-calls.md](own-chat-and-calls.md).
