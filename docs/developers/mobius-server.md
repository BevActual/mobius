# Running a Mobius server

A Mobius server keeps every app's files the same on every computer (design: [mobius-server.md](../design/mobius-server.md)).
It only ever holds sealed changes: names, text and folders are sealed on each computer before they leave, with a key the
server never sees. Whoever runs it can see how many changes there are and how big, and nothing else.

## Build and start it

```sh
cargo build --release -p mobius-server
./target/release/mobius-server --data /srv/mobius --listen 0.0.0.0:7480 --invite <a code you choose>
```

- `--data` is where its one SQLite file lives. Back that folder up like any other.
- `--invite` (or `MOBIUS_SERVER_INVITE`) is the code a new vault needs; give it to the people you set up. `--open`
  lets anyone who can reach the server make one instead.
- `--quota-gb` caps each vault (10 GB unless set).
- Each device may make 600 requests at once and 50 a second after that; past it the server answers 429, and the
  device waits (1, 2, 4 up to 30 seconds) and goes on where it was. A person's computers share one token, so they share
  this. The server inside Mobius (the one switch) has no such limit.
- `GET /v1/vaults/{vault}/events` is a server-sent events stream (`event: seq`, `data: <n>`) that tells listening
  computers of each new change. A stream lasts five minutes, with a keep-alive every 15 seconds; then the computer
  opens another.
- `POST /v1/vaults/{vault}/pair` leaves a pairing code's sealed vault key (signed in, at most five waiting per vault);
  `GET /v1/pair/{slot}` hands it over once, with no token, and the server forgets it after ten minutes. Codes are kept
  in memory only, so a restarted server just means showing a new code.

## HTTPS

Mobius sends plain `http://` only to this computer and the local network (`localhost`, `192.168.x.x`, `10.x.x.x`,
`*.local`). For anything else the server needs a certificate. Either give it one itself:

```
mobius-server --data /srv/mobius --listen 0.0.0.0:443 --invite <code> \
  --tls-cert /etc/letsencrypt/live/sync.example.com/fullchain.pem \
  --tls-key /etc/letsencrypt/live/sync.example.com/privkey.pem
```

The server looks at the two files every minute and uses a renewed certificate (certbot, acme.sh) without a restart; a
pair that doesn't match yet (half written) keeps the one in use. TLS 1.2 and 1.3 only.

Or put it behind a reverse proxy that has one. With Caddy:

```
sync.example.com {
    reverse_proxy 127.0.0.1:7480
}
```

## Turning sync on

1. On the first computer: Settings › Sync › Set up…, First computer. Type the server's address and the invite code.
   Mobius shows the **recovery key** once: write it down or keep it in Passwords.
2. On a computer already syncing: Settings › Sync › Add a computer, Show pairing code…. It shows a code such as
   `ABCD-EFGH-JKLM-NPQR` that works once, for ten minutes.
3. On the new computer: Set up…, Add this computer, with the same address and that code (or the recovery key).

The code is 80 random bits. Both computers make from it the slot the server keeps the key under and the key that seals
it, so the server holds only a sealed blob it can't open and never sees the code.

Files already on a computer are kept. A file with the same name on both is kept beside the other one
("Plan (2).md") the first time they meet. After that, edits made on two computers at once are merged.

## What is synced

Every app's own folder in the workspace (`FOLDERS` in `crates/mobius-sync/src/round.rs`). Left out: `code/`
(repositories have their own sync), the terminal's, and hidden files, except the ones apps keep their own data in
(`SYNCED_HIDDEN`: a workbook's `.order`, `.charts.json`, `.rules.json`, `.styles.json` and `.view.json`, `.created.json`,
`.comments` beside an app's pages, and Photos' `.layers`, `.presets` and `.smart.json`). The Trash, deleted items,
local kept versions and anything else hidden stay on the computer. Text and JSON files go up to 4 MB, other files up
to 2 GB.

Each file is kept by what it is (`Content` in `doc.rs`):

| Kind | Files | Two computers changing it at once |
| --- | --- | --- |
| Text | `.md`, `.txt`, `.tsv`, `.ics`, `.vcf`, `.html`, `.svg`, `.yaml` and the like | Both edits land, line by line and inside lines |
| JSON | `.json` | Different fields both land. A list of objects that each have a string `id` merges item by item: both computers' new items are kept, an edit and a move both land, a deleted item stays deleted, two new items that got the same id both stay (one is given another), and what two people wrote in one note, comment or description is merged as text (`PROSE` in `json.rs`). Any other value or list: the last change wins. The file is always valid JSON |
| Sheet | `.csv` | Cell by cell (`table.rs`): a cell stays in its row and column while others fill in the ones beside it or insert rows and columns. The same cell changed by both: one of the two stays, the same on every computer. Above 200,000 cells it is kept as text |
| Whole | everything else (pictures, recordings, video, models) | Both copies are kept: the other computer's at the name, this one's beside it as "Sky (2).png" |

The CRDT sends whole numbers past 31 bits as floats; Mobius writes them back as whole numbers (`came_as_float` in
`json.rs`), since apps that read dates in milliseconds can't read `1798184257897.0`. A computer that runs more than 600
rounds in a minute slows to one a second and says so in the log: something there writes the same files again and again.

A JSON file or sheet the app wrote its own way (key order, spacing, quotes) is left as it is when it says the same values; a JSON file
that doesn't parse (half written) is left alone and read again next round.

A whole file over 1 MB goes in pieces (`chunk.rs`): 4 MB each, sealed, kept on the server under an id made from the
piece's bytes with a key of the vault's (`PUT`/`GET /v1/vaults/{vault}/chunks/{id}`, raw bytes). A piece the server
already has isn't sent again, so a trimmed video sends only the pieces that changed: the device asks which it holds
first (`POST /v1/vaults/{vault}/held`, `{ids}`). The document keeps the list of pieces.

The server can't read the documents, so it can't tell which pieces are still used. Once a day, at the end of a round
(when it has every document and sent all it had), a device that may write lists every piece its live documents name
(`POST /v1/vaults/{vault}/sweep`, `{ids}`), and the server removes the rest, except any sent or asked about in the
last week (`SWEEP_GRACE`): a device between sending a file's pieces and listing them in its document is safe. A
piece removed is sent again by any device that needs it later, because sending asks the server first.

Telling "changed at the same time" from "changed after": each change to a whole file carries the hash of the one it
replaced. A computer whose own change was replaced by one that wasn't made on top of it keeps its copy.

**When an edit leaves.** `server_sync.rs` watches the synced folders: a saved file starts a round after 100 ms, and the
server tells the other computers, so an edit is there in about a second on one network. A document someone keeps typing
in is saved every 2 seconds while sync is on. A big file still being written waits until it has been still for 3
seconds. A round reads and writes only the documents that changed.

**When a save and a change from elsewhere meet.** A round never puts a file in place over one saved since it looked:
the look and the write happen in one turn (`mobius_workspace::saving`), which the apps' saves take too. While a change
has reached a document and not yet its file, the round keeps the document as the file still has it (`as_filed`), and the
next edit in the file is merged as an edit of that. In the window, a change that arrives during typing is merged into the
page by the same rules (`text-merge.ts`, `useNotes.ts`); the person is asked only when both changed the same words.

Computers that sync together should run the same version of Mobius: one from before sheets were kept by their cells
doesn't see the changes made to a sheet after it.

## Shared folders

A folder inside an app's folder (`docs/Trip`, never `docs` itself) can be shared with other people. It becomes a
*space* on the sharer's server: a vault of its own with a random key, synced by its own round (`Scope` in
`round.rs`), with paths relative to the folder, so each person keeps it where they like. The server knows each
member only by their token's hash and a role (`owner`, `edit`, `read`) and refuses writes from `read`.

| Call (bridge `serverSync`) | Route | Who |
| --- | --- | --- |
| `shareFolder(folder)` | `POST /v1/vaults/{own vault}/spaces` | someone whose own vault is on this server |
| `invite(id, "edit" or "read", from)` | `POST /v1/vaults/{space}/invites` | the owner; answers a link `https://server/join#CODE`, good once, for 7 days |
| `accept(link, folder)` | `GET /v1/invites/{slot}` | anyone with the link |
| `members(id)` | `GET /v1/vaults/{space}/members` | the owner |
| `removeMember(id, member)` | `DELETE /v1/vaults/{space}/members/{member}` | the owner |
| `changeKey(id)` | `POST /v1/vaults/{own vault}/spaces`, `POST /v1/vaults/{new}/carry`, `PUT /v1/vaults/{old}/moved` | the owner, after removing someone (below) |
| `leave(id)` | `DELETE …/members/me` (a member) or `DELETE /v1/vaults/{space}` (the owner: stops sharing) | |
| `shares()` | | lists them, with each one's last error |
| `present(path, from, to, name, place?)` | `POST /v1/vaults/{space}/presence` | any member; others hear `mobius:presence` (`shared-presence.ts` draws it in text; `shared-people.tsx` in Whiteboard, Design, Sheets and Slides, from `place`) |
| `versions(path)` | `GET /v1/vaults/{space}/docs/{doc}/versions` | any member; newest first, each with `at`, `by` and the name this person knows them by |
| `version(path, n)` | `GET …/docs/{doc}/versions/{n}` | any member; the file's text then |
| `restoreVersion(path, n)` | (writes the file; the next round sends it) | owner and editors |
| `activity(folder, since)` | `GET /v1/vaults/{space}/versions?since={s}` | any member; the folder's newest versions across files |

The list of shared folders is a document in the person's own vault, so all their computers join the same ones. A
folder that becomes shared leaves the own vault's round without being deleted anywhere, and comes back into it,
as it is, when they leave or stop sharing. A read-only member's own edits stay on their computer.

**Version history.** In a shared folder, each computer that edits a Markdown, text or app JSON file sends a sealed
copy of it as a *version* (`POST …/docs/{doc}/versions`): at once on its first edit there, then at most every 10
minutes while the edits keep coming, and the one it settles at after 2 quiet minutes (`VERSION_EVERY_MS`,
`VERSION_QUIET_MS` in `round.rs`). The server stamps when and who (`owner`, or the member's id) and keeps the newest
100 per file (`KEEP_VERSIONS`), counted in the vault's size. Pictures and other whole files keep none, and a person's
own vault keeps none (Rewind's checkpoints cover a person's own files). Versions are sealed for `<doc>#version`, so a
server can't pass one off as a change of the document.

**Change key.** Someone removed still knows the folder's key. People… › Change key (owner) moves the folder to a new
space under a new key: the owner's computer takes and sends everything first, makes the new space under the same
owner token, the server copies the remaining members' token hashes and roles to it (`carry`), the owner's computer
sends the files under the new key and swaps the folder in its own vault's list, and last leaves the old space a note of
the new key, sealed with the old one (`moved`). The server then drops the old space's files, pieces and versions and
answers 410 to its members; their computers fetch the note (`GET …/moved`, only for tokens still in it), open it and
follow, with no new link. The person removed has no token there, so never gets the note. Versions start again.

## Teams and accounts

Step A2 of [accounts](../design/mobius-accounts.md): a server holds any number of **teams**, each with its people
(admins and members) and each person's signed-in devices. The server keeps no password: a device turns it into two
keys with Argon2id and the account's salt (`account::PasswordKeys`). One key answers sign-in (the server keeps its
SHA-256); the other opens the account's **key bundle**, which the server keeps sealed and which carries the person's
own vault key. So email and password on a new computer bring their files.

| Call (`mobius_sync::account`) | Route | Who |
| --- | --- | --- |
| `make_team(base, name, admin, invite)` | `POST /v1/teams` | anyone with the server's invite code (or anyone, on an open server); the first person is admin |
| `salt(base, team, email)` | `GET /v1/teams/{team}/salt?email=` | anyone; a made-up, stable salt for addresses with no account |
| `sign_in(base, team, email, password, device)` | `POST /v1/teams/{team}/sign-in` | 10 tries, then one every 6 s, per address |
| `join(base, team, code, account)` | `POST /v1/teams/{team}/accounts` | anyone with an invitation code (once, 7 days) |
| `TeamRemote::invite(role)` | `POST /v1/teams/{team}/invites` | admins |
| `people()` | `GET /v1/teams/{team}/people` | anyone in the team |
| `remove(id)`, `set_role(id, role)` | `DELETE …/people/{id}`, `PUT …/people/{id}/role` | admins; a team keeps one admin |
| `devices()`, `sign_out(id or "me")` | `GET …/devices`, `DELETE …/devices/{id}` | the person themselves |

In the app, **Settings › Sync › Team** (`TeamRow` in `apps/desktop/src/settings/ServerSync.tsx`) signs in, joins
from an invitation link (`https://server/team/<id>#<code>`) or makes a team; admins get People… (invitation links,
Make admin, Remove). The host (`server_sync.rs`, bridge `serverSync.team…`) keeps the sign-in in the secret store
(`server-sync:team`). When sync was off, signing in turns it on with the bundle's vault key, the device token standing
in for the server's invite code; when it was on, the team must be on the same server and, for sign-in, the same
person's vault. Signing out leaves sync on.

### Sharing a folder with someone in the team (A3)

Each account has an X25519 key pair made from the random secret in its key bundle (`grant::BoxKey`), so all the
person's computers have the same one; a device puts the public half on the server when it signs in
(`PUT /v1/teams/{team}/key`). To share a folder by name, the owner's device adds a member token to the space with no
invitation (`POST /v1/vaults/{space}/members`, owner only), seals the space key, that token, the role and the app the
folder is in to the person's public key (ephemeral X25519, HKDF-SHA256, XChaCha20-Poly1305 with the team and the
person bound in) and leaves it as a **grant** (`POST /v1/teams/{team}/grants`). The server checks that the person is
in the team and the member is in the folder. Each of the person's devices lists its grants
(`GET /v1/teams/{team}/grants`) at every round and adds any folder it doesn't have, in the same app's folder, under
its own name. A grant lives as long as the membership: removing the member, the person leaving, stopping sharing or
taking the person out of the team deletes it, so it never comes back.

In the app, Invite… (Settings › Sync and Files) offers "Someone in your team" beside a link when signed in to a team
(bridge `serverSync.teamShare(id, person, role)`).

### Groups (A3b)

Admins make **groups** in a team and choose who is in them (`GET/POST /v1/teams/{team}/groups`,
`DELETE …/groups/{id}`, `PUT/DELETE …/groups/{id}/members/{person}`; anyone in the team can list them). A group has
no key of its own: sharing a folder with a group (`serverSync.teamShareGroup(id, group, role)`) puts the group and
role in the owner's own vault (`Space.groups`), and at every round the owner's computer gives a grant to each person
in the group who isn't in the folder yet and takes out anyone who left the group (`Space.people` remembers which
member each one is). So the server never decides who gets a key; someone added to a group gets the folder at the
owner's next round, and someone taken out of it stops getting changes then. A person's role in a folder stays what it
was when they came in. Groups are listed in People… in Settings › Sync › Team, and Invite… offers them beside people.

## Team calendars (K1)

A team calendar is a shared folder with one calendar file in it, `calendar/<name>/<name>.ics`
([design](../design/mobius-team-calendars.md)). Calendar lists it beside the person's own calendars and writes its
events there. `calendar.makeTeamCalendar(name)` makes the calendar and shares its folder, answering the folder's `id`
for `serverSync.teamShare` and `teamShareGroup`. `calendar.teamCalendars()` lists the team calendars on this computer.
Renaming or deleting a team calendar is refused, because it would move the file out of its shared folder; a team
calendar is left or stopped from its sharing instead.

### Busy times (K2)

The first admin computer that syncs with a calendar here makes the team's busy-times folder, `calendar/people`, and
records it on the server (`GET`/`PUT /v1/teams/{team}/spaces/busy`, admins only for `PUT`). Its `Space.groups` is
`{"*": edit}`, and `keep_groups` reads `*` as everyone in the team, so everyone gets it and people who leave lose it.
A grant for it is placed at exactly `calendar/people`. Every 15 minutes each computer writes the person's busy times
for the next eight weeks (`Calendar::busy_ics`: merged blocks in UTC, "Busy" and nothing else, no all-day events)
into the file carrying their `X-MOBIUS-ACCOUNT`, or `<Name>.ics` the first time. `calendar.freeBusy(accounts,
fromMs, toMs)` answers `[{ account, busy: [{ start, end }] }]` from those files. Anyone in the team can write in that
folder, so a file there is what a teammate's computer said, not proof.

## Team chat (C1)

The simplest way is to let the Mobius server run the chat itself:

```
mobius-server --data /srv/mobius --tls-cert … --tls-key … --chat-built-in [--chat-name chat.example.com]
```

- The server downloads Mobius's pinned Tuwunel build once into `<data>/chat`, checks its SHA-256, and runs it on
  127.0.0.1 with federation off. It makes the registration token (`<data>/chat/registration-token`, readable only by the
  server's account) and keeps the port. If the homeserver stops, the server starts it again, and it stops when the
  server does. Its log is `<data>/chat/chat.log`.
- `--chat-name` is the chat's server name, which ends every chat id. It defaults to `team.mobius.localhost` and is kept
  from the first start: federation is off, so it doesn't need to be a real address, and it can't change once people
  have accounts.
- Pinned builds exist for Linux x86_64 and aarch64, Windows x86_64 and Apple silicon. Elsewhere, give a Tuwunel program
  with `--tuwunel <file>`.
- Built-in chat (design step 1: [own-chat-and-calls.md](../design/own-chat-and-calls.md)) and `--chat` are one or
  the other.

Or run the homeserver yourself beside the Mobius server
([design](../design/mobius-team-chat.md)). Run [Tuwunel](https://github.com/matrix-construct/tuwunel) (Apache-2.0)
on the same machine. It should listen on 127.0.0.1 only, with federation off, registration on, and a registration token
in a file. Then start the Mobius server with:

```
mobius-server --data /srv/mobius --tls-cert … --tls-key … --chat http://127.0.0.1:6167 --chat-token /srv/tuwunel/registration-token
```

- People reach chat at the Mobius server's own address: it passes `/_matrix/client` and `/_matrix/media` through to
  the homeserver. Anything else under `/_matrix` (federation, registration) is refused.
- Only the Mobius server makes chat accounts. A signed-in team person's device asks
  `POST /v1/teams/{team}/chat/account` with a password it makes from their key bundle
  (`mobius_sync::chat::password`, the same on every device). The server registers `@p<account id>:<server>` with
  the registration token, which never leaves it.
- `GET /v1/teams/{team}/chat` gives the team's space and each person's chat account, and
  `PUT /v1/teams/{team}/chat` records the space (admins).
- The pass-through lets a request through only when its sign-in belongs to someone still in a team here. Password
  sign-ins are checked by name. Other requests are checked by asking the homeserver whose sign-in it is, remembered
  for 5 minutes and forgotten whenever someone is removed. So a person taken out of the team is turned away at their
  next request.

On each computer signed in to the team, the sync round keeps the team's chat at most every 5 minutes
(`server_sync::keep_chat`, `team_chat.rs`):

- It makes the person's chat account the first time.
- It adds the account to Messages, named after the team.
- An admin's computer that finds no space makes one with an encrypted General channel. General is open to anyone in
  the space (`restricted`). The computer then records the space on the server.
- Each computer joins the space when invited, and joins its suggested channels.
- An admin's computer invites team people who aren't in the space yet. It takes people who left the team out of the
  space and its channels, and gives the team's admins (and only them) power in each room.
- Messages' bridge has three calls for the team's chat account: `messages.teamPeople(account)` gives everyone with a
  chat account by name, `messages.makeChannel(account, name, topic)` makes an encrypted channel in the space that
  anyone in the team may join, and `messages.startDirect(account, user)` starts a direct conversation, or returns the
  one already there.
- Signing out of the team removes the chat account from Messages. A sign-in from before team chat has no chat
  password, so the person signs in to the team again to get chat.

## Calls (C3)

Calls in team chat run on a [LiveKit](https://github.com/livekit/livekit) server (Apache-2.0). The simplest way is to
let the Mobius server run it:

```
mobius-server --data /srv/mobius --tls-cert … --tls-key … --chat-built-in --calls-built-in [--calls-ports 7881,7882] [--calls-ip 203.0.113.9]
```

- The server downloads LiveKit's own build once into `<data>/calls` (re-published unchanged by the Calls server
  workflow, `.github/workflows/livekit.yml`), checks its SHA-256, makes the API secret (`<data>/calls/api-secret`,
  readable only by the server's account, passed to LiveKit in its environment, never in its settings file), and runs
  it. It starts it again if it stops, and stops it when the server stops. Its log is `<data>/calls/calls.log`.
- Signalling listens on 127.0.0.1 only. Devices reach it at the Mobius server's own address, `/livekit`, which passes
  the WebSocket through. So a call pass says `wss://<this server>/livekit`, taken from the address the device used
  (`X-Forwarded-Host` and `X-Forwarded-Proto` behind a reverse proxy).
- Media uses LiveKit's own ports: TCP 7881 and UDP 7882 unless `--calls-ports <tcp>,<udp>` says otherwise. Open both
  in the firewall. LiveKit finds the outside address with STUN. Where it can't, calls work on the local network only,
  and the server says so. `--calls-ip` gives the address.
- Pinned builds exist for Linux x86_64 and aarch64 and Windows x86_64. LiveKit has no Mac build, so on a Mac give one
  with `--livekit-server <file>` (from Homebrew).
- Built-in calls and `--livekit` are one or the other. TURN over the server's own HTTPS port, for networks that allow
  nothing but 443, comes later.
- To try it against a real LiveKit: `MOBIUS_LIVEKIT=<livekit-server> cargo test -p mobius-server --test chat --
  --ignored`.

Or run LiveKit yourself and start the Mobius server with `--livekit wss://calls.example.com --livekit-key <API key>
--livekit-secret <file with the API secret>`.

- `POST /v1/teams/{team}/calls { room }` gives a signed-in team person a LiveKit pass, an HS256 JWT good for 10
  minutes, for one call. The call is named `t<hash of team and room>`, so LiveKit never learns a room id. The secret
  stays on the server.
- Anyone in the team may get a pass for any room's call. What is said in a call is to be encrypted end to end, with a
  key shared only in the room's encrypted chat (C3b). So a team person who isn't in the room would hear nothing.
- The room is told who is in its call MatrixRTC style: `org.matrix.msc3401.call.member` state per device, with the
  LiveKit focus. It runs out after 4 hours unless it is said again.
- Bridge for the call window: `messages.callJoin(account, room)` gives `{ url, token, call }` and tells the room;
  `messages.callLeave(account, room)` tells the room this computer left; `messages.callPeople(account, room)` lists
  who is in the call.
- End-to-end keys (C3b): each person in a call encrypts what they send with their own key (LiveKit's insertable
  streams). `messages.callKey(account, room, call, key)` sends it into the room's encrypted chat as an
  `org.mobius.call_key` message, which other Matrix apps show as "Joined the call". `messages.callKeys(account, room,
  call)` returns each person's newest key by call identity. A key is never sent in an unencrypted room, nor from an
  unverified computer. Whoever stays in a call sends a new key when someone leaves.

## Runner and job list (R1)

A runner is Mobius with no window on a machine the person leaves on ([design](../design/mobius-job-runner.md)). Build
`mobius-runner` (in `crates/mobius-host`) and put it beside `mobius-cored`, then:

```
mobius-runner --data /srv/mobius-runner join https://your.server <pairing code from Settings › Sync>
mobius-runner --data /srv/mobius-runner agent <base url> <model> [<file holding the API key>]
mobius-runner --data /srv/mobius-runner run
```

`sign-in <team link> <email> <password file>` joins with a team account instead of a pairing code. Keys go in
`<data>/secrets.json`, readable only by the runner's user. The job list is a JSON document in the person's own vault
(`VaultKey::jobs_id`, `Device::jobs`/`set_job`). The bridge offers `serverSync.jobs`, `addJob(ask, app)`,
`keepJob(id)` and `discardJob(id)`. At the end of each round, a runner claims a waiting job on the server
(`POST /v1/vaults/{v}/claims`, where the first runner to ask keeps it), starts it as its own agent turn, and writes how
it went when the turn ends. A runner never holds the agent's changes back from sync. Keep and Discard are per job,
and a discard puts the files back from the runner's checkpoint. A step that always asks stops the job as `needs-you`.

**Jobs from a phone (R2).** On a team server with chat, a runner signed in with a team account gets a chat account of
its own, `@p<account>r` (`POST /v1/teams/{team}/chat/runner`, password from the key bundle with "mobius runner chat
password"). It goes when the person leaves the team. At each round, the runner keeps one direct room with the person
called "Mobius runner". A message there becomes a job (`from: "chat"`), and "keep" or "discard" answers the newest
done or needs-you job from the chat. The runner says in the room when each of its chat jobs starts, ends, needs the
person, or was put back. The room is not end-to-end encrypted yet, so its text stays on the team's own homeserver.
This is `server_sync/runner_chat.rs`.

## In the code

- `crates/mobius-server`: the server (`store.rs` over SQLite, the routes in `lib.rs`, the command line in `main.rs`).
- `crates/mobius-sync`: what each computer runs. `round.rs` is the sync round, `key.rs` the keys, `seal.rs` the
  sealing, `doc.rs` the documents, `json.rs` how JSON is kept, `table.rs` how a sheet is, `chunk.rs` big files in pieces, `share.rs` shared folders.
- `crates/mobius-host/src/server_sync.rs`: the worker (a round at once when a file is saved here or the server says another computer changed
  something, every minute besides, at once on Sync now, backing off 1, 2, 5, then 10 minutes when the server can't be
  reached), the key in the system's secret store, and the bridge's
  `serverSync` calls behind Settings › Sync.
