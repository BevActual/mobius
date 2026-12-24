# Mobius on a phone

One screen on a phone: what waits for you, and one field to ask Mobius, take a photo or leave a voice note. Andrew chose
on 24 December 2026 to put it on the Home Screen from a web page first, with apps in the stores later.

## What the first version does

- **Shows what waits**, as Home does, and opens each thing to read, change, discard, keep or send.
- **Asks Mobius** in writing or by voice. Mobius answers from what is on the computer.
- **Takes a photo or a voice note** and says what it would do with it.
- **Says when something waits.** The notification never says what it is about.
- **Holds what you add while the computer is off**, and sends it the next time it is opened with the computer on.

It leaves out the apps, browsing files, team chat and calls, and settings.

## How it reaches the computer

The phone is a window onto the computer. It keeps no copy of the work, so it needs neither syncing nor a Mobius server.

1. The computer and each phone make a key of their own. Neither key ever leaves its device.
2. Settings shows a code to scan. It holds the computer's public key, the relay's address and a one-time word, good for
   one phone and ten minutes. Five wrong words end it.
3. From then on the computer knows the phone by its key. Removing a phone hangs up on it and leaves the others alone.
4. A web page can't open a direct connection to a computer, so a relay carries what they say, sealed between the two keys.
   The relay sees which keys talk, from what addresses, when and how much. It can't read any of it.

The link is [iroh](https://github.com/n0-computer/iroh) (MIT or Apache-2.0). Its makers run free relays that are limited and
meant for development and hobby use. A wide release needs a relay of our own, or one each person chooses; the address is in
the code, so either works.

Whoever serves the page could change what it does. That is the weak point of a web page beside an app from a store.

## What a phone may do

A phone that was let in acts as the person, so what it can ask for is a short list, not all of Mobius's tools. Sending is a
press on the phone, as it is on the computer. Everything [Mobius always asks about](../guide/working-with-mobius.md#what-always-asks)
is still asked about.

## Limits of a web page on an iPhone

It has no place in the share sheet, sends nothing while it is closed, and its notifications have no buttons. An app from
the store would have these.

## State

- **Built:** the computer's side of the link, `crates/mobius-phone`: the code, the list of phones, removing one, and handing
  a question with a photo or recording to Mobius. Nothing in the app uses it yet.
- **Next:** what the computer answers, Settings › Phone, then the page.
- **For the page to handle:** it may be open only once, because a relay carries to the newest of two with the same key; and
  it needs a wait of its own, because a computer that is off is noticed only after 30 seconds.
