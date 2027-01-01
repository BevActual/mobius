# Home: what needs you, then today

> History: the Desk took over from Home, and its code is gone (31 December 2026). See [The Desk](../design/desk.md).

Home is what an empty conversation shows (`apps/desktop/src/apps/home/Home.tsx`). It answers two questions in order: what needs
me, and what is on today. Everything else comes under those, and each thing is said once.

The [Desk](../design/desk.md) is being built to take this over. It is off, and until it is on for everyone this page stands.

## The order

1. **The greeting and the date.** With nothing waiting, a few words on what the apps hold ("12 unread"), or "Nothing
   waiting for you".
2. **Foresight.** What Mobius has ready before being asked, with Edit, Discard and Keep ([Foresight](../design/foresight.md)).
   There only when something is ready.
3. **Needs you.** Threads with a question or an approval (**Allow** in the row), work that finished in the background
   (**Keep all** or **Done**), jobs from the server, apps Mobius changed while you were away, suggested replies, sent
   mail with no answer, invitations, mail to answer, updates due, and what Mobius learned.
4. **Today.** What is left of the day on the calendar, then tasks due or late.
5. **Working.** What Mobius is doing now, with Stop. The list beside the message box ("Also running") does not repeat
   it on Home; it still shows in every other place.
6. **Notices.** Connect your mail and calendar, and other one-time notes.
7. **In your apps, Continue, Next.** What is open, what was last open, and what is scheduled. A page listed under
   Continue is not listed under In your apps too.

In a space, Home is the space's: its things and threads come first, and the calendar and the other apps wait in
Everything.

## Rows

Each group is a card, as in Settings. A row is the app's coloured tile, its name, a quieter line under it, and the time
at the end. Up and Down (or J and K) move through Needs you and Today as one list; E is Done and H is Later. Later and
Done show on the row under the pointer or the keyboard. A group past six rows shows five and "Show N more"; Continue
past four shows three.

What is set aside with Later folds under one link below Today.

## Later

- **Review folded in (2026-11-26).** The Review app's history of every change (by day, put back one file) is now
  Home's Changes, beside Agents and Activity; its "Waiting for you" was already Activity's Needs you.
- Home's panel look (rounded panels, the two-row top bar) is its own pass.
