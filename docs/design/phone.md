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
2. Settings › Sync and backup › Connect a phone shows a code to scan. It holds the computer's public key, the relay's address and a one-time word, good for
   one phone and ten minutes. Five wrong words end it.
3. From then on the computer knows the phone by its key. Removing a phone hangs up on it and leaves the others alone.
4. A web page can't open a direct connection to a computer, so a relay carries what they say, sealed between the two keys.
   The relay sees which keys talk, from what addresses, when and how much. It can't read any of it.

The link is [iroh](https://github.com/n0-computer/iroh) (MIT or Apache-2.0). Its makers run free relays that are limited and
meant for development and hobby use. A wide release needs a relay of our own, or one each person chooses; the address is in
the code, so either works.

Whoever serves the page could change what it does. That is the weak point of a web page beside an app from a store.

## What a phone may do

A phone that was let in acts as the person, so what it can ask for is a short list, not all of Mobius's tools
(`packages/shared/src/ipc/phone.ts`): what waits, one of those things opened, a chat read, a question asked, a photo or a
voice note, and the presses Home has.

- The computer refuses any other kind before the window hears of it. The window then reads every field of what is left.
- Allow is for one thing, once, and only while it waits. A phone can never allow something for good.
- A chat asked from a phone has the permissions the person chose for all chats. Run everything, turned on for one chat on
  the computer, isn't passed on.
- Sending is a press on the phone, as it is on the computer. Everything
  [Mobius always asks about](../guide/working-with-mobius.md#what-always-asks) is still asked about.
- An ask whose answer was lost on the way is answered again, not done twice.

## Being told

The person turns it on with a press on the phone. When something new waits and Mobius isn't in front on the computer, the
computer sends an empty message through the service of the phone's own maker (Apple, Google, Mozilla or Microsoft, and no
other address), at most once a minute. The page shows the same words each time: "Something needs your answer". The service
learns that Mobius sent something and when, never what (`crates/mobius-host/src/sync/phone_push.rs`).

## Limits of a web page on an iPhone

It has no place in the share sheet, sends nothing while it is closed, and its notifications have no buttons. An app from
the store would have these.

## Where the code is

| Path | What |
| --- | --- |
| `crates/mobius-phone` | The computer's side of the link: the code, the list of phones, answering |
| `crates/mobius-host/src/sync/phone.rs` | Opens it once a phone is wanted, and hands each question to the window |
| `apps/desktop/src/mobius/phone-answers.ts` | What Mobius answers |
| `apps/desktop/src/settings/Phones.tsx` | Settings › Sync and backup › Phones |
| `apps/phone` | The page. `link/` is its end of the link, in Rust, built for browsers |

To try all of it on one computer, run a relay there, then in `apps/phone` `npm run link` and `npm run build`, and in
`apps/desktop` `MOBIUS_PHONE_RELAY=http://127.0.0.1:<port> npm run e2e:local -- e2e/sync/phone.spec.ts --trace off`.

## State

- **Built:** connecting by code, the list in Settings with Remove, what waits, opening, changing, keeping, discarding and
  sending it, asking, allowing once, answering a question, photos, voice notes, holding what is added while the computer
  is off, and notifications.
- **Not built:** the words of a voice note while it is spoken (they are written down after).
- **Not tried:** a real phone, Safari, a mobile network, or the public relays. It ran in Chromium at a phone's size.
- **Before a release has it:** the page has to be online at the address in `Phones.tsx`, because the code leads there. The
  website workflow builds it.
- The page may be open only once, because a relay carries to the newest of two with the same key. It gives up on a
  computer after nine seconds, because the link itself notices one that is off only after 30.
