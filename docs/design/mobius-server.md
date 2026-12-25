# Mobius Server: your own sync, sharing and web view

Andrew asked on 10 December 2026 what Mobius needs to compete with Microsoft 365 and Nextcloud, and said "We dont want
to rely on next cloud". He agreed to the plan below ("Sounds good lets continue building"). This page is that plan:
what the server is, how sync works, how it is kept private, which open protocols it speaks, and the order it is built
in.

## What it is

- **A small program people run themselves.** `mobius-server` is one Rust binary with one SQLite file. It runs on a home
  PC, a NAS, a Raspberry Pi or a $5 VPS, and later in one Docker image. There is **no Mobius company server**: nobody
  has to sign up anywhere, and Mobius the company never holds anyone's files.
- **Local-first.** The app keeps working exactly as now with no server: the workspace folder on the PC stays the
  working copy, and every app, the agent's tools, Review and Rewind work on local files. The server only moves changes
  between devices (and later between people). A device offline for a week syncs when it comes back.
- **The same Rust core.** The sync engine is a library (`mobius-sync`) used by the desktop app, the server's tests, and
  later the phone app. The server itself stays simple: it stores and hands out sealed changes.
- **End-to-end encrypted.** The server sees only sealed blobs, their sizes and times. It never sees a file's name,
  text, or which folder it is in. Someone who copies the server's disk, or runs the server for you, can't read your work.
- **Not a mail host.** Mail stays with the person's own provider over IMAP/SMTP, JMAP or Graph, as now. Running a
  mail server well (deliverability, spam, blocklists) is a job of its own.

## How it differs from drive sync

Mobius already pairs workspace folders with WebDAV, S3, Dropbox and others
([drives.md](../developers/drives.md#two-way-sync-design)). That sync works on **whole files**: when the same file
changed on both sides it keeps both copies as a conflict. It stays, for people who already have a drive.

Sync with a Mobius server works on **changes inside a file**. Each document is a CRDT (a structure that merges edits
from anywhere in any order to the same result), so an edit to paragraph 2 on the laptop and paragraph 5 on the PC both
land, with no conflict copy. That is also what co-editing needs later, so the same engine serves both.

## The CRDT: Yrs

- **Yrs** (the Rust port of Yjs, MIT) holds each document. A Markdown document is one `Y.Text`. Apps whose files
  are JSON (Design, Whiteboard, Music) are kept as `Y.Map`/`Y.Array` by their values, and a sheet by its cells.
- **Why Yrs and not Automerge** (also MIT, also good): Yrs's updates are byte-for-byte Yjs updates, so the web view
  for share links can use Yjs in the browser and the editors' existing Yjs bindings (ProseMirror has one) with no
  translation. Yrs is also smaller and faster on long text.
- **The file stays the truth on disk.** A synced document is still a `.md` file in the workspace. When the file
  changes (an app saved, the agent edited, Rewind put it back), the engine diffs the file against the CRDT's text and
  applies the difference as CRDT edits. When edits arrive from another device, the engine applies them to the CRDT and
  writes the file (temp file, then rename), after a checkpoint "Before sync" so Rewind can undo it.
- **Whole-document history stays in Mobius's checkpoints and kept versions**, as now. The CRDT is compacted (see
  below), so it isn't the history.

## Keys and encryption

- **One vault key per person.** The first device makes a random 256-bit key. It never leaves the person's devices
  except as the **recovery key**: 56 letters and digits in 14 groups of four (base32 of the key, then a check that
  catches a mistyped group), shown once
  to write down or save in Passwords. Mobius keeps it in the system's secret store (Windows Credential Manager,
  macOS Keychain).
- **Subkeys** come from the vault key by HKDF-SHA256, each for one job:
  - the **vault id** the server files your changes under;
  - the **sign-in token** the device shows the server (the server keeps only its SHA-256);
  - the **sealing key** for content.
  So the server can tell that two devices are the same person's, and nothing else.
- **Sealing:** XChaCha20-Poly1305 (RustCrypto, MIT/Apache) with a random 24-byte nonce per blob. The vault id and the
  document id are bound in as associated data, so the server can't move a blob from one document to another, or from
  one vault to another, without it failing to open.
- **Names are sealed too.** Documents have random 128-bit ids. Which id is which path lives in the vault's **index**,
  itself a CRDT document (a `Y.Map` of id to path, kind and deleted flag) sealed like any other, under a fixed id.
- **Adding a device:** sign in to the server address and type the recovery key, or (stage 1b) type a pairing code shown
  on a device already set up: the code's 80 random bits name a one-time slot on the server and seal the vault key left
  there, so the server never sees the code or the key. Removing a device: the server forgets its token; turning the vault key over ("Change key") seals everything
  again under a new key.
- **Losing every device and the recovery key loses the vault.** That's the price of the server not being able to read
  it, and Settings says so plainly before turning sync on.

## The server

- **Storage:** SQLite. Per vault, a log of sealed blobs: `(vault, doc, seq, kind, blob)`, where `seq` is the server's
  own counter across the vault and `kind` is `update` or `snapshot`. Nothing else about the content.
- **API** (HTTPS, JSON with base64 blobs; version in the path):
  - `POST /v1/vaults` makes a vault: vault id and token hash. Open sign-up is off by default; the owner gives an
    invite code (`--invite` or `MOBIUS_SERVER_INVITE`).
  - `POST /v1/vaults/{vault}/docs/{doc}` adds sealed updates; answers their `seq`s.
  - `PUT /v1/vaults/{vault}/docs/{doc}/snapshot` replaces everything up to a `seq` with one sealed snapshot
    (compaction: a device sends one when a document has more than 200 updates or 1 MB of them).
  - `GET /v1/vaults/{vault}/changes?after={seq}` lists what changed in the whole vault since a point, at most 500 at
    a time, with `more`. One request per round answers "did anything change?".
  - `GET /v1/vaults/{vault}/events` (stage 1b): a server-sent events stream that says "seq N exists", so other devices
    pull at once instead of every minute. A save in the workspace starts a round at once too.
  - Every vault call carries `Authorization: Bearer <token>`; the server compares SHA-256 of it in constant time.
- **Limits:** a blob at most 8 MB, a vault at most a configured size (default 10 GB), and (stage 1b) a per-token
  rate limit.
- **TLS:** behind Caddy or any reverse proxy, or with built-in TLS from a certificate file (stage 1b). The app refuses
  plain `http://` except to `localhost` and private addresses on the same network, and says why.
- **Running it:** `mobius-server --data /srv/mobius --listen 0.0.0.0:7480 --invite <code>`. A page in docs/developers
  walks through a home PC, a Pi and a VPS. Later, Mobius on a PC can run the server for the rest of the household
  with one switch.

## Open protocols

The server speaks Mobius's own sync for what needs merging, and standard protocols so other software works with it:

- **WebDAV** (stage 3, with the web view): the person's synced folders, decrypted on their own device, served by the
  desktop app's local server (not by the server, which can't read them). For phones and other apps that want files.
- **CalDAV and CardDAV** for calendars and contacts (stage 4). Mobius already talks to other CalDAV/CardDAV servers;
  this makes Mobius one. Calendars and contacts that must reach other people's software (invites, shared
  calendars) can't be end-to-end encrypted the same way: they are kept as their own choice, off by default, and say so.
- **Matrix** for Messages, calls and team chat: Mobius stays a Matrix client ([messages.md](messages.md)). It
  already runs Tuwunel (Apache-2.0, Conduit family) for the local Mobius space; for a team, the server's setup page
  runs Tuwunel beside `mobius-server` rather than `mobius-server` becoming a homeserver itself.

## Build order

1. **Device sync for Docs and Notes** (this round). `mobius-sync` (keys, sealing, the CRDT bridge, the round), the
   `mobius-server` binary, and Settings › Sync in the app: server address, invite, recovery key, a status line
   ("Up to date · 2 devices"), Sync now and Pause. Folders: `docs/` and `notes/` (Markdown only).
   - 1a: the engine, the server and tests (two devices and a server in one test, editing the same documents offline
     and online, deletes, renames, compaction, a wrong key, a tampered blob).
   - 1b: Settings › Sync and the worker in the host (#1392); the live events stream and the rate limit (#1394);
    pairing codes (#1395); built-in TLS from PEM files, read again when renewed (#1398).
2. **More of the workspace:** every app's folder.
   - 2a: every app folder but Code, Photos, Video and Media. One JSON shape for every app (objects merge by key, lists
     of objects with ids merge by item, anything else is replaced whole); files that can't merge (pictures, audio)
     are sealed whole and the last change wins.
   - 2b: big files in sealed pieces, so Photos, Video and Media come too; a whole file changed on two devices at
     once keeps both copies. A sheet is kept by its cells
     (`table.rs`), and what people write inside a JSON file (a note, a comment) merges as text. The server forgets pieces no file uses any more (a daily sweep, done).
3. **Sharing and co-editing.** Self-hosted, with no Mobius accounts and nothing that costs money (Andrew's go-ahead
   2026-12-10, relayed 11:36 UTC). See [Sharing](#sharing) below.
   - 3a: shared folders in the engine, the server and the host: share a folder, join from a link, two people edit it,
     read-only members, removing someone, leaving, stopping sharing.
   - 3b: Settings › Sync › Shared folders: Share a folder…, Invite… (a link per person), People… (Remove), Leave… or
     Stop sharing…, and Open a share link… (it comes in under its own name, numbered if taken).
   - 3c: live cursors and selections of the others editing the same document.
   - 3d: version history and activity for shared folders (who changed which file, when; go back to a version), the
     server side of team spaces in Files (SharePoint-style document libraries).
4. **A web view for share links.** The link carries the key after `#`, which browsers never send to a server; the page
   decrypts in the browser and shows (later edits) the document with Yjs. CalDAV/CardDAV with it.
5. **A phone app** on the same `mobius-sync` core: read, write, notes, files, calendar and tasks.

Accounts and teams on the person's own server (Andrew 2026-12-11) are designed in
[mobius-accounts.md](mobius-accounts.md).

After that, from the same conversation: calls and team chat in Messages (Matrix), Bookings in Calendar, Automations,
and an Admin page for people running a server for a team.

## Owning the workspace

Andrew, 2026-12-16, 09:32 to 09:34 UTC: Mobius should own the parts of a workspace that a team would otherwise rent
from Microsoft 365 or Google Workspace. Chat and calls come first ([own-chat-and-calls.md](own-chat-and-calls.md)).
After them, in this order:

1. **Accounts and identity.** Sign-in, teams, groups, roles and permissions on the team's own server (A1 to A3 are
   built: [mobius-accounts.md](mobius-accounts.md)). Still to build: admin and audit (A4), sign-in on new devices
   without the recovery key, and single sign-on (OpenID Connect) for companies that already have an identity provider.
2. **Files, sync and sharing.** Stages 1 to 3 are built: sync, shared folders, versions, activity and live cursors.
   Still to build: share links with the web view (stage 4), expiry and password on links, access rules per folder
   (view, comment, edit, no download), retention, and admin-visible storage per team.
3. **One search and index.** A single index on each device over files, mail, chat, calendar, tasks and web tabs. It
   gives cited answers and feeds the agent. It is built on the device, because the server can't read sealed content.
   Team-wide search asks each person's own index. The server never holds plaintext.
4. **Calendar and scheduling on our server.** The server becomes a CalDAV/CardDAV server (shared team calendars
   already sync as K1/K2). It adds booking pages served by the Mobius server, rooms and resources, and free/busy for
   people outside the team.
5. **Automations.** These are rules and agent jobs run by the team's runner on the server (R1/R2 built). Triggers are
   mail arriving, a file changing, a form being answered, a time or a chat message. Runs land in Inbox with Keep and
   Discard where they change something.
6. **Forms, Lists and approvals.** Forms and Lists exist as apps. Approvals are a request that waits for named
   people in order, with an audit trail, usable from Forms, Lists, Files and chat.
7. **Phone and web apps.** These come in stage 4 (web view) and stage 5 (phone), sharing `mobius-sync` and the chat
   web app.

**What Mobius doesn't own: it uses standards instead.**

- Mail hosting stays with the person's provider. Mobius speaks IMAP, SMTP and JMAP and never runs a mail server.
- AI models: people bring their own. Claude, Antigravity, local models and others can all be used, and Mobius has no
  model of its own to sell.
- The browser engine is Chromium (through CEF), not one of our own.

## Sharing

A **shared folder** is a small vault of its own (a **space**), kept on the server of the person who shares it.

- **Its own key.** Sharing a folder makes a random 256-bit space key. Everything the vault key gives (id, sealing key,
  index id, piece key) the space key gives the same way, so the round, the merging and the pieces work unchanged.
  Paths in a space's index are relative to the shared folder, so each person can keep it where they like
  (`docs/Trip` for one, `docs/Shared/Trip` for another).
- **Tokens, not accounts.** The server knows a space by its id and keeps, for each member, only the SHA-256 of a random
  token and a role: *owner*, *edit* or *read*. Tokens are made at random, never from the space key, so a member who
  knows the key still can't act as the owner. The server refuses writes from a *read* token and member changes from
  anyone but the owner. Making a space needs the token of a vault already on that server, so no open sign-up.
- **Inviting.** The owner's device makes a member token, tells the server its hash and role, and leaves the space key,
  the token, the role and the folder's name sealed in a one-time slot, under a **share code** (128 random bits; the
  slot id and the sealing key come from it by HKDF, as with pairing codes). The link is `https://server/join#CODE`:
  browsers never send what follows `#`. The slot is kept 7 days or until taken. The server never sees the key.
- **Your devices know your spaces.** The list of spaces a person has (server, space key, token, role, where the
  folder is) is a document in their own vault, sealed like the rest, so every one of their devices joins the same
  spaces. A shared folder's files leave the personal vault's round (they aren't deleted from the other devices:
  those devices hand them over to the space's round when the list reaches them).
- **Removing someone** makes the server forget their token, so they get nothing new. What they already had they keep,
  and they still know the old key: **Change key** then moves the folder to a new space under a new key. The
  remaining members keep their tokens there; the old space keeps only the new key sealed with the old one, which the
  server hands only to tokens still in it, so the person removed (who knows the old key but has no token) never gets
  it. This trusts the server to tell members apart, as it already does for who may read; it never lets the server
  read anything.
  **Leaving** forgets your own token; **Stop sharing** deletes the space on the server, and the owner's copy goes
  back to their own vault.
- **Read-only members** pull and write as anyone does; edits they make stay on their own computer, never sent.
- **Co-editing** is the same merge as device sync: each computer keeps a line open to every shared folder's server,
  so another person's edit arrives in seconds. **Cursors** (3c) go over the same line: a *presence* (name, colour,
  file, selection as offsets in the page's text) sealed with the folder's key, sent to `POST …/presence`, passed on to
  everyone listening as `event: presence`, and never kept. Notes and Docs draw the others' carets and selections in
  their colour with their name; a person quiet for 45 s is no longer shown. Whiteboard, Design, Sheets and Slides
  send a *place* with it (what is chosen, the pointer, the page, sheet or slide) and draw the others' pointers,
  outlines and cells, with an initial on the sheet or slide each is on. Who else is in the file stands first at the
  bar's right end, and a press goes to them; alone, nothing is drawn and no pointer is sent. The shared part is
  `apps/desktop/src/shared-people.tsx`; each app only says its place and where its things are.
- **Versions** (3d): a computer that edits a file in a shared folder sends a sealed copy of it now and then (first
  edit, then at most every 10 minutes while it changes, and where it settles). The server can't read them; it stamps
  when and which token sent them and keeps the newest 100 per file. Any member lists a file's versions or the folder's
  recent ones (its activity), reads one, and owners and editors put a file back to one. The CRDT is still compacted:
  versions are copies, not the merge's history.
- **Across servers** there's nothing extra: a person whose own vault is on another server joins
  a space by its link, and their Mobius talks to the space's server for it.

## In the code (stage 1)

- `crates/mobius-sync`: `key.rs` (vault key, recovery key, subkeys), `seal.rs` (sealing and opening), `doc.rs` (a
  Yrs text document, the text-to-edits diff, and the id-to-path index), `round.rs` (a sync round over a `Remote`
  trait), `remote.rs` (the API's request and answer types, the HTTP client, and an in-memory server for tests). No
  unsafe code.
- A round reads local edits into the documents **before** it pulls, so an edit is measured against the text it was
  made on (pulling first would read another device's edit as one this device undid). A device's very first round pulls
  first instead, to meet what is already in the vault. Two documents given one name (made offline on two devices) are
  numbered the same way everywhere: the lowest id keeps the name.
- `crates/mobius-server`: the binary (`axum` on `tokio`, both MIT), `store.rs` over SQLite, `api.rs`.
- The host's worker reuses drive sync's habits: the checkpoint before writing, holding the agent's changes until Keep,
  backing off when the server can't be reached, and the many-deletes question.

## Licences

Yrs MIT; RustCrypto `chacha20poly1305`, `hkdf`, `sha2`, `x25519-dalek` MIT/Apache-2.0; axum and tokio MIT. All fit
[licences.md](../reference/licences.md). Yjs (for the web view) is MIT. Nothing from Nextcloud (AGPL) is used.
