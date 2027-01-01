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

`page_act.js` decides what is final, not the model: by the words on a button, what its form holds (a card number, a
password), whether it sends a form, and whether its words are in a language it can judge. A final step in `browser.act` is
refused with a pointer to `browser.commit`. When in doubt, it is final. `browser.commit` checks that the thing still has
the name the person saw on the card.

Secrets are known by the field's type, `autocomplete` and name. They are never typed, never read (the outline says "filled,
kept from Mobius") and painted over in pictures. An address's secret-looking parts are left out too.

Every step checks the tab's site again first, so a press that leads to another site ends what was allowed.

## Signing in

After a page is opened or used, the host looks for a password field (`sign_in_needed`). The tool's answer then tells
Mobius to ask the person, and the window shows one card for both: **Sign in, and Mobius goes on**. The answer goes back into
the same turn, so the site stays allowed.

## Tests

- `e2e/apps/browser/page-scripts.spec.ts`: both scripts on made-up pages, in any Chromium.
- `e2e/apps/browser/websites.spec.ts`: ten whole jobs, from the question to what the site receives. The made-up sites are
  real pages in a Chromium beside the window (`e2e/web-pages.ts`, `dev_pages.rs`), for `npm run e2e:local`.
- `e2e/apps/browser/browser-actions.spec.ts`: the same tools in the app's own browser, on Windows.
