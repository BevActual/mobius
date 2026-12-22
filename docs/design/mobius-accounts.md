# Accounts on a Mobius server

Status: teams, accounts and sharing with people and groups are built on the Mobius server
([mobius-server.md](mobius-server.md)); what is left is in [Build order](#build-order).

## What Andrew asked for

- 2026-12-11 05:50 UTC: "We also need to compete with SharePoint/Microsoft 365."
- 05:51 UTC: "We can have accounts."
- 05:52 UTC: "Self hosted for now but the goal is to offer a service down the road."

So people get **accounts on their team's own Mobius server**. The same server binary must later be able to run as a
**hosted service for many teams**. Nothing hosted or paid is built now.

## What stays the same

- **The server can't read anything.** Files, names of files, versions, comments and presence stay sealed on the
  devices, exactly as now. An account gives a person a name, a sign-in and a place in a team, never a way for the
  server (or whoever runs it) to read their files.
- **Local first.** Mobius works without any server. A person's own vault still works without an account: the
  recovery key and pairing codes stay.
- **Open protocols and MIT.** No AGPL code, and no third-party identity service is needed. Signing in with an existing
  identity provider (OIDC: Microsoft Entra, Google Workspace, Keycloak) comes later as an *option* for teams that
  have one.

## The pieces

### Team

A **team** is the tenant: a name, its people, its groups, its shared folders and a storage quota. One server holds
any number of teams. Every row the server keeps for accounts carries its team id, so a hosted service is the same
server with more teams, not a different program. A home server has one team and never shows the word.

- Made by the server's owner (`mobius-server team add "Bevington Systems" --admin andrew@…`) or, on a server that
  allows it, by anyone with the server's invite code.
- Each team has **admins** (people, members, groups, quota, the audit log) and **members**.

### Account

An account is one person in one team:

- `id` (random), `name` ("Andrew Bevington"), `email` (as a login name and to tell people apart; the server never
  sends mail), `role` in the team (admin or member), and when it was made and last seen.
- **Keys.** Each account has a key pair: X25519 for receiving keys sealed to them, Ed25519 for signing. The private
  keys are made on the person's first device and kept in a **key bundle** sealed with a key derived from their
  password (Argon2id with the bundle's own salt). The server keeps the sealed bundle, so a new device can sign in
  with email and password and open it, as Bitwarden and 1Password do.
- **Signing in** never sends the password. The device derives two keys from it: one opens the key bundle, the other
  answers the server's sign-in check (an OPAQUE-style exchange, or at least a hash the server keeps only salted and
  hashed again). The server gives back a **device token** (as today's tokens: random, kept only as SHA-256), one per
  device, listed and removable in Settings and by admins.
- **Recovery.** A recovery key (the same 56-letter form) also opens the key bundle. Lose the password and the recovery
  key, and the account's keys are lost. A team may turn on **admin recovery**: the bundle is then also sealed to the
  team's recovery key, held by admins. It is off by default, and Settings says plainly what it means.
- Passkeys (WebAuthn PRF) can open the bundle in place of the password later.

### Sharing to people, not links

Today a shared folder is joined from a one-time link. With accounts:

- **Share with a person or a group** by name. The owner's device seals the folder's space key to each member's public
  key (and to each device-free group key, below) and leaves it on the server. Members' devices pick it up at their
  next round. No link to send, nothing to copy.
- **Roles per folder** stay *owner*, *edit*, *read*, now held per account or group instead of per token. The server
  checks them the same way.
- **Groups** ("Finance", "Everyone"). Built (A3b) without a key of their own: the owner's computer keeps each folder's members in step with the groups it is shared with, granting to each person and removing those who left, at every round. A group key pair (so a folder reaches new members while the owner is offline) can come later.
  folder shared with a group is sealed once to the group. Adding someone to the group gives them every folder the
  group has. Removing someone re-keys the group, and the folders they could open get "Change key" (below).
- **Links stay** for people outside the team (a guest), as now.

### Change key

Removing a person from a folder makes the server refuse them at once. Re-keying makes sure they can't read what comes
next, even with the old key and a copy of the server's data:

1. An owner's device makes a new space key and seals it to everyone who remains.
2. It writes one snapshot of each document under the new key (from its own copies), and the server swaps the space's
   log for the new one in one step. Kept versions are sealed again too, or dropped if the person chooses.
3. Each remaining device sees the key change at its next round, takes the new key, and starts from the new snapshots.

This is the same work for link members and for accounts, so it comes first (step A1 below).

### Who did what

- The server already stamps each kept version with who sent it (version history, #1426). With accounts that is the account id, so
  version history and activity show real names on every member's screen, not only the owner's.
- **Audit log** per team: sign-ins, devices added and removed, people and groups changed, folders shared and
  unshared, roles changed. Admins see it. It records who and what, never file contents or names (those are sealed).

### Admin page

A page in Mobius (Settings › Team, for admins) and the same API for scripts: people, groups, devices per person,
storage per folder, admin recovery on or off, the audit log, and sign-in rules (password length, passkeys required).
SCIM provisioning from a company directory comes with OIDC, later.

## What changes on the server

New tables, all keyed by team: `teams`, `accounts` (with the sealed key bundle and sign-in verifier), `devices`
(token hashes), `groups`, `group_members`, `grants` (space × account-or-group × role, with the sealed space key),
`audit`. Spaces gain a `team` column. Today's member tokens keep working, so nothing breaks while devices update.

New routes under `/v1/teams/{team}/…` for accounts, groups, grants and the audit log. Every route checks the device
token's account, team and role. Rate limits apply per account as well as per token.

## Build order

1. **A1: Change key** for shared folders (needed with or without accounts).
2. **A2: Teams and accounts** on the server: the server owner makes a team and its first admin. Sign-in with email and
   password on a device (key bundle, device tokens). Settings › Sync becomes "Sign in to your team's server". A
   person's own vault can sit under their account, or stay keyed by its recovery key as now.
3. **A3: Share with people and groups** (sealed grants), names everywhere in history, activity and presence. Files'
   Share… lists the team's people.
4. **A4: Admin page and audit log.**
5. **Later:** passkeys, OIDC sign-in and SCIM, guests' links within team rules, and what a hosted service adds
   around the same server (sign-up page, billing, abuse limits). Andrew decides when and whether to offer that.

## Open questions for Andrew (none block A1 or A2)

- Should admins be able to recover a member's files (admin recovery) by default for teams? The design keeps it off
  by default, because on means admins could read everything.
- For a hosted service later: which identity providers matter first (Microsoft, Google)?
