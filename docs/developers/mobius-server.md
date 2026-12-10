# Running a Mobius server

A Mobius server keeps Docs and Notes the same on every computer (design: [mobius-server.md](../design/mobius-server.md)).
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
- Each device may make 600 requests at once and 50 a second after that; past it the server answers 429 and the device
  tries again shortly.
- `GET /v1/vaults/{vault}/events` is a server-sent events stream (`event: seq`, `data: <n>`) that tells listening
  computers of each new change. A stream lasts five minutes, with a keep-alive every 15 seconds; then the computer
  opens another.

## HTTPS

Mobius sends plain `http://` only to this computer and the local network (`localhost`, `192.168.x.x`, `10.x.x.x`,
`*.local`). For anything else, put the server behind a reverse proxy with a certificate. With Caddy:

```
sync.example.com {
    reverse_proxy 127.0.0.1:7480
}
```

## Turning sync on

1. On the first computer: Settings › Sync › Set Up…, First computer. Type the server's address and the invite code.
   Mobius shows the **recovery key** once: write it down or keep it in Passwords.
2. On each other computer: Set Up…, Add this computer, with the same address and the recovery key.

Docs and Notes already on a computer are kept. A document with the same name on both is kept beside the other one
("Plan (2).md") the first time they meet. After that, edits made on two computers at once are merged.

## What is synced

`docs/` and `notes/` in the workspace, Markdown only, files up to 4 MB. Other apps' folders come in stage 2.

## In the code

- `crates/mobius-server`: the server (`store.rs` over SQLite, the routes in `lib.rs`, the command line in `main.rs`).
- `crates/mobius-sync`: what each computer runs. `round.rs` is the sync round, `key.rs` the keys, `seal.rs` the
  sealing, `doc.rs` the documents.
- `crates/mobius-host/src/server_sync.rs`: the worker (a round at once when the server says another computer changed
  something, every minute besides, at once on Sync Now, backing off 1, 2, 5, then 10 minutes when the server can't be
  reached), the key in the system's secret store, and the bridge's
  `serverSync` calls behind Settings › Sync.
