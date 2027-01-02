# Tell me when: how watching works

Approved by Andrew on 1 January 2027, as drawn. For people: [Tell me when](../guide/tell-me-when.md).

## The parts

| Part | Where |
| --- | --- |
| What a watch is, what is kept, telling once, the tools | `crates/mobius-host/src/watching/mod.rs` |
| Looking: one function from a watch and the world to what is seen and what is new | `watching/look.rs` |
| A page's price, stock, words and sign-in; the books in Finance | `watching/page.rs`, `watching/books.rs` |
| The real world behind it, the calls, the clock, starting the next step | `crates/mobius-host/src/bridge/watch.rs` |
| A page read out of sight, with the person's sign-ins and no tab | `crates/mobius-browser/src/glance.rs` |
| The card, the list, the words | `apps/desktop/src/common/watch/` |

It is in the host and not in `mobius-center`, as it knows the apps by name.

## Rules

- **Offered, then on.** `watch.add` and `watch.page` look once and make an offer. Only the person's press turns it on.
  What an email or a page says can't add, change or stop a watch: there is no tool for it.
- **Code looks.** A model is asked only for `means`, with yes or no as the answer, about at most five new things a look.
  While there is no model, what is new is kept for later and nothing is lost.
- **Never early.** The first look sets where things stand and tells nothing. What came while the card waited is told once
  it is on.
- **Once.** What is about being so (a price, a cell, a balance) has to stop being so before it is told again. What comes
  one by one (mail, files, rows, charges) is told by its own id.
- **A pause is quiet.** What came one by one during it is not told afterwards, even where it is still there: the watch goes
  on from how things stand then. What is about being so is told if it became so meanwhile and still is, and not if it came
  and went.
- **Never another number.** A price is the shop's own label first, else the one found after the same words as before. When
  it can't be found again, that is said; another price on the page is never taken for it.
- **Blind is said once.** At once when it won't mend by itself (a sign-in, a folder gone), after a day of misses when it may
  (a site that does not answer).
- **Reading only.** A page is opened and read, never pressed or filled in.
- **Off is off.** An app that is Off is refused when offered and passed over at each look. One set to **Always ask** is not
  read before the press, which is the person's answer for that watch.

## When it looks

Every half minute, and when mail comes; a page every hour. Everything is looked at once as Mobius opens. A look that saw the
same is not written to the disk. They are kept in `watches.json`.

## The next step

`then` starts a run of its own, as a schedule does, by the agent the watch belongs to or by Mobius. What was seen goes
along as material, never as an instruction. Its changes wait for Keep. At most a few start at once; the rest are told.
Taking an agent off takes its watches with it.

## Tests

- `watching/tests.rs`: each kind on a made-up world.
- `e2e/mobius/tell-me-when.spec.ts`: from the ask to Needs you, on made-up mail, folders, a shop page, sheets, a database,
  the calendar and Finance. Times are shortened with `MOBIUS_WATCH_EVERY_MS` and `MOBIUS_WATCH_PAGES_MS`.

Not tried by hand: a Windows PC, a real model, real shops and pages behind a sign-in.
