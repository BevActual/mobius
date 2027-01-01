# Mobius on a phone

The Desk on a phone, the everyday apps, and one field to find, open or ask. Andrew chose on 24 December 2026 to put it on
the Home Screen from a web page first, with apps in the stores later, and on 31 December to have the apps there, the
everyday ones first.

## What it does

- **Opens to the Desk**: what needs you, today, and what to carry on with. All apps is the one button beside the field.
- **Opens Mail, Calendar, Tasks and Notes**, each as a page made for a phone. The name at the top left goes back; its arrow
  lists what is open and your spaces.
- **Shows what waits**, and opens each thing to read, change, discard, keep or send.
- **Asks Mobius** in writing or by voice. Mobius answers from what is on the computer.
- **Takes a photo or a voice note** and says what it would do with it.
- **Says when something waits.** The notification never says what it is about.
- **Shows the last copy while the computer is off**, and says from when it is. What you write, tick or add is held and goes
  the next time the page is open with the computer on. What the computer then refuses stays, with the reason.

It leaves out the other apps, attachments, deleting, team chat and calls, and settings. Next: Messages, Contacts, Files,
Finance and Health; then Docs, Sheets, Database, Forms and Slides; then the studio apps.

## How it reaches the computer

The phone is a window onto the computer. What it shows, it asks for, so it needs neither syncing nor a Mobius
server.

1. The computer and each phone make a key of their own. Neither key ever leaves its device.
2. Settings › Computers and phones › Connect a phone shows a code to scan. It holds the computer's public key, the relay's address and a one-time word, good for
   one phone and ten minutes. Five wrong words end it.
3. From then on the computer knows the phone by its key. Removing a phone hangs up on it and leaves the others alone.
4. A web page can't open a direct connection to a computer, so a relay carries what they say, sealed between the two keys.
   The relay sees which keys talk, from what addresses, when and how much. It can't read any of it.

The link is [iroh](https://github.com/n0-computer/iroh) (MIT or Apache-2.0). Its makers run free relays that are limited and
meant for development and hobby use. Andrew chose on 1 January 2027 to stay on it for now and to have a small relay of our
own before other people connect phones. Direct connections wait for an app from a store, or for large files: a phone sends
so little that they would save almost nothing, and iroh in a browser only works through a relay.

To move to another relay: add it to `OURS` in `apps/phone/src/link.ts`, publish the page, then release a Mobius with the
new address in `RELAY` (`crates/mobius-host/src/sync/phone.rs`). A connected phone calls through every relay in `OURS`, so
it finds both older and newer computers and nobody scans again. A relay a person chose is called alone.

Whoever serves the page could change what it does. That is the weak point of a web page beside an app from a store.

## The small copy

`apps/phone/src/keep.ts` keeps each answer the page showed, by what was asked, and fetches the Desk, the first emails, this
week, Tasks and the newest notes ahead. Up to 400 pages, each for a month. It is in the browser's own storage, with no lock
beside the phone's. Disconnect clears it, and so does the computer's answer that the phone was removed; a phone that never
reaches the computer again keeps it.

## What a phone may do

A phone that was let in acts as the person, so what it can ask for is a short list, not all of Mobius's tools
(`packages/shared/src/ipc/phone.ts`): what waits, one of those things opened, a page of an
app looked at, a chat read, a question asked, a photo or a voice note, and the presses those pages have.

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
other address), at most once a minute. The page shows the same words each time: "Something is waiting for you". The service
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
| `apps/desktop/src/mobius/phone-apps.ts` | What the apps' pages show, and what a press there does. A new app is added here |
| `apps/desktop/src/settings/Phones.tsx` | Settings › Computers and phones › Phones |
| `apps/phone` | The page: `App.tsx` holds what is open, `here.tsx` what every page uses, and each app has a file. `link/` is its end of the link, in Rust, built for browsers |

To try all of it on one computer, run a relay there, then in `apps/phone` `npm run link` and `npm run build`, and in
`apps/desktop` `MOBIUS_PHONE_RELAY=http://127.0.0.1:<port> npm run e2e:local -- e2e/sync/phone --trace off`.

## State

- **Built:** the Desk, Mail, Calendar, Tasks and Notes, the small copy, connecting by code, the list in Settings with Remove, what waits, opening, changing, keeping, discarding and
  sending it, asking, allowing once, answering a question, photos, voice notes, holding what is added while the computer
  is off, and notifications.
- **Not built:** the words of a voice note while it is spoken (they are written down after).
- **Not tried:** a real phone, Safari, a mobile network, or the public relays. It ran in Chromium at a phone's size.
- **Before a release has it:** the page has to be online at the address in `Phones.tsx`, because the code leads there. The
  website workflow builds it.
- The page is published on its own, so it can be newer than a computer. One that doesn't know `look` gets the first
  version's page, with a line that asks for an update.
- The page may be open only once, because a relay carries to the newest of two with the same key. It gives up on a
  computer after nine seconds, because the link itself notices one that is off only after 30.
