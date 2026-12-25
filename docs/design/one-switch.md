# One switch keeps your computers in step

Approved by Andrew on 24 December 2026, as drawn (design/looks/102-one-switch), for computers on one network. They also
asked for the connection to work like WireGuard. The guide is [Sync and teams](../guide/sync-and-teams.md).

## How it works

The first computer runs the [Mobius server](mobius-server.md) inside Mobius, listening only to that computer
(`mobius_server::run_here`). The others reach it over a line of their own (`crates/mobius-computers`). To the rest of
sync the line looks like a server at an address on this computer, so rounds, merging and news are the same as with a
server set up by hand (`crates/mobius-host/src/server_sync/home.rs`).

As in WireGuard:

- Each computer has a key pair. Its secret half stays in the system's secret store.
- The first computer keeps a list of the public keys let in, and hangs up on any other.
- Everything between two computers is sealed (QUIC with TLS 1.3, tied to both keys), so the server's sign-in token never
  crosses the network in the open.
- A computer is known by its key, not its address, so an address may change.

WireGuard itself needs a network adapter and administrator rights. This runs inside Mobius, on
[iroh](https://github.com/n0-computer/iroh), as the link to phones does.

## Finding and joining

1. The code is 80 random bits, used once, for ten minutes.
2. While it is shown, the first computer announces its name on the network (multicast DNS), sealed with the code and tied
   to its public key. Nobody without the code can read the name or pretend to be that computer.
3. The new computer looks for an announcement the code opens, connects to that key, and shows a proof made from the code
   and both public keys.
4. The first computer adds the new key to its list and gives it the vault key over the line.

The first computer is announced under its public key while the switch is on. The others look for it only while connecting.

## What was left out, and why

- **No relay.** Nothing goes through the internet. Reaching home from elsewhere could be added with the relay phones use;
  Andrew was offered it and chose without.
- **No recovery key.** The sealed copy is on the person's own computer. If every computer is lost, so is the copy.
- **No new key when a computer is removed.** It still holds the vault key and the files it already has. What it loses is
  the way to reach the others: the line no longer answers it, and nothing sealed with that key is kept anywhere else.
- **No sharing with other people.** They couldn't reach this server. Files leaves out **Share…**, and Settings says to
  turn the switch off before a server or a team is set up.

## Limits

- The first computer must have Mobius open. Changes made elsewhere wait, and Settings counts them.
- Turning the switch off at the first computer deletes the sealed copy. Changes still waiting on another computer stay
  only there, and Settings says so before it is turned off.
- A network that keeps its devices apart (some guest and office Wi-Fi) hides the computers from each other.
- The server inside Mobius has no limit on requests: only the person's own computers reach it, and a first round sends
  every file.
- Windows asks about the network the moment the switch goes on, in its own words. Settings says so beforehand. While it
  isn't allowed there, other computers may not find this one.
- To replace the first computer: turn the switch off there, turn it on at another, and join again with new codes.
