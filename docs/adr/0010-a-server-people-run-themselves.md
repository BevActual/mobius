# ADR 0010: A server people run themselves, and optional accounts

Status: accepted (2026-12-10; accounts 2026-12-11).

## Context

Keeping several computers in step, sharing and teams need a server. Relying on Nextcloud was ruled out, and Mobius has to
keep working for someone who wants neither a server nor an account.

## Decision

1. **`mobius-server` is one program that people run themselves**, with one SQLite file. There is no Mobius company server.
   A hosted service may come later around the same program.
2. **Mobius works fully without it.** The workspace folder on the computer stays the working copy.
3. **Files are end-to-end encrypted.** The server holds sealed changes and can't read names or text.
4. **Edits merge with a CRDT**, [Yrs](https://github.com/y-crdt/y-crdt), so two people can change one document.
5. **Accounts are optional and belong to a team's server.** One person can sync with only a recovery key.
6. **Chat and calls are our own**, on open parts with MIT or Apache licences: Matrix for chat, LiveKit for calls.

The designs are in [Mobius Server](../design/mobius-server.md), [Accounts](../design/mobius-accounts.md) and
[Our own chat and calls](../design/own-chat-and-calls.md).

## Consequences

- Someone who loses every device and the recovery key loses what is on the server. Nobody can recover it for them.
- The server can't search or preview what it holds. That work happens on each computer.
- Whoever runs the server backs it up and keeps it updated.
