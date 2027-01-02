# Websites: how Mobius uses a page

Approved by Andrew on 1 January 2027, as drawn: ask once for a site and a job, and every time before what can't be taken
back. For people: [Mobius on any website](../guide/websites.md).

## The three tools

| Tool | What it does | Asks |
| --- | --- | --- |
| `browser.look` | The page in order: its words, and each thing that can be used as `[number] kind "name"` with what it holds. With `picture`, the part in view with the same numbers on it. | As reading a page does |
| `browser.act` | Up to 30 steps by number: fill, pick, tick, press, key, scroll, attach. Gives the page back as it is after them. | Once for the site and the turn |
| `browser.commit` | One step that can't be taken back, with what goes, to whom, and what it agrees to. | Every time |

Both capabilities are floors in the core, so neither can get a standing yes, and no mode, rule or reviewer answers them.
What makes `browser.act` ask once is the agent's turn (`sites_for_turn` in `engine.rs`): a yes is kept with the site's origin
and the files the card named. A later call is answered for the person only for the same origin and with no other file. An
app set to **Always ask** is asked each time. The event says which of the two a yes means (`for_job`), so the card never
promises more than it does.

Settings keep two more things: `websiteUse` (`job`, or `ask` at every round) and `websiteRules` (a bare host, and `ask` or
`look`). `access.rs` turns them into the core's rules, written `site:claims.example` for a whole site with its subdomains.
They only make it stricter: where two rules meet, the stricter one counts. `look` refuses `browser.act` and
`browser.commit`, and Mobius is told to say so and not to look for a way round. Mobius can't change either setting.

## In the page

`page_look.js` and `page_act.js` (crates/mobius-browser) run in Mobius's own world of the page, apart from the page's
scripts, through `Engine::eval`. So they work the same in Chromium and in the system web view. A thing keeps its number
while the page is open.

`page_act.js` decides what is final, not the model. It keeps a list of what is harmless, and everything else is final: a
list of the words that do something is never whole. Without asking it presses:

- names that only look, move or open: Next, Back, Show more, View order history, Search flights, Close menu, Choose a date;
- adding to a basket, dates, times, arrows, tabs, what opens a menu, and a row of a list;
- links, except those whose words or address do something, and those in a box over the page, which are judged as buttons;
- Continue and Go, only when no box over the page asks something and nothing was filled in beside them.

Yes, OK and Proceed always ask, and so do Cancel and Close in a box that asks whether to cancel or close something. A
switch takes effect at once, so it asks. Enter asks in every text box that isn't a search. What is seen on a button counts
beside the name it gives itself. A form with a password is the person's.

A final step in `browser.act` is refused with a pointer to `browser.commit`, which checks that the thing still has the name
the person saw on the card. A new harmless name goes in the list with a case in `page-scripts.spec.ts`.

Secrets are known by the field's type, `autocomplete` and name. They are never typed, never read (the outline says "filled,
kept from Mobius") and painted over in pictures. An address's secret-looking parts are left out too.

Every step checks the tab's site again first, so a press that leads to another site ends what was allowed.

A press can make the page ask in a box of its own (`confirm`, `prompt`, `alert`), which holds its scripts. The Browser shows
it in its strip (page_asks.rs), and `ToolDeps::asks` tells the tools: the steps after it are not taken, `browser.commit` says
that it is **not** done yet and what the page asks, and the page can't be read or used until the person has answered there.

An address on this computer or the person's network is refused before the card when Settings don't allow it (`web_only`, sent
with the core's rules): opening one, and using or finishing on one. The person's own pages are on this computer too, so the
host tells the core where it serves them (`permissions.set_own_site`). `browser.look` and `browser.read` name no site, so with
**Always ask** the card for them still comes first, and the host refuses after it. The core goes by the name alone; a name that only leads there is refused by the host once it is
looked up (`net_rules.rs`).

## Signing in

After a page is opened or used, the host looks for a password field (`sign_in_needed`). The tool's answer then tells
Mobius to ask the person, and the window shows one card for both: **Sign in, and Mobius goes on**. The answer goes back into
the same turn, so the site stays allowed.

## Tests

- `e2e/apps/browser/page-scripts.spec.ts`: both scripts on made-up pages, in any Chromium.
- `e2e/apps/browser/websites.spec.ts`: ten whole jobs, from the question to what the site receives. The made-up sites are
  real pages in a Chromium beside the window (`e2e/web-pages.ts`, `dev_pages.rs`), for `npm run e2e:local`.
- `e2e/apps/browser/browser-actions.spec.ts`: the same tools in the app's own browser, on Windows.
