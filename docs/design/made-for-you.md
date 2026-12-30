# Made for you: cards Mobius makes

Status: being built since 30 December 2026. In: a card in the Desk's spot, a kept card as a widget, an answer with
rows and buttons, choices side by side, and a what-if on a workbook. Not yet: [what comes next](#not-yet).

Asked "What are your thoughts on generative ui", Andrew wanted Mobius to make small interfaces for what is in hand.
Mobius does not draw them. It fills in a form, and the window draws every card the same way from a few pieces.

## The rules

- **Mobius fills one spot on the Desk, Made for you**, one card a space. Everything else there is the person's and
  never moves by itself. A card goes unless it is kept; kept, it is a widget among the space's own.
- **Everything on it is real.** Every row opens the thing it came from, has a task's own words, or is something new to
  tick off. One with none of these is refused, because a small model asked straight away made three rows up without
  looking (Qwen3.5 4B). A row opens the thing it names. A task on it is the task: ticked here, it is ticked in its
  list, and a second press takes the tick back.
- **A button says exactly its own words to Mobius**, as if the person had typed them, so nothing is hidden behind one
  and what it starts asks first as it always does. Pressed on the Desk, it starts a thread with the card along. A button
  with something to open opens it instead. None opens a web address.
- **Mobius chooses what and never how it looks**: the order, sizes and colors are the same for every card.

## The form

`show.card` (`crates/mobius-center/src/assistant/made.rs`). The window reads the same (`common/made/made-format.ts`).

| Part | What it is |
| --- | --- |
| `title` | What it is, in a few words |
| `on` | `answer`, under the reply (as it is when left out), or `desk` |
| `until` | A day counted down to: "9 days left" |
| `shows` | One live part from an app: `{ "from": "tasks/list", "of": "Launch" }` |
| `rows` | Up to six: `text`, `note`, and `open`, or `done` for something to tick that is no task |
| `choices` | Two to four to pick from, side by side: `name`, `note`, `open`, and `price` (for one of what is counted) with `once` (paid once on top) |
| `count` | What the prices are for one of, on a slider: `{ "unit": "days", "start": 3, "to": 14 }` |
| `money` | The currency's sign, when it is not $ |
| `what_if` | One column of a workbook as bars to drag: `sheet`, `values`, `change` (the typed column behind them) and `limit` (what the total should stay under: a number, or a cell or its words) |
| `note` | One line under the rows |
| `buttons` | Up to three: `label`, and `open` for one that opens something |

`open` is a file's path in the workspace, `mail/<id>`, `calendar/<id>` or `tasks/<list>/<the task's words>`. Words
alone are taken where a button goes, as a small model may give them. A live part's name in front (`tasks/list/Launch`)
names the same thing, and a task list alone on a card is made its live part.

## What is checked

A card holds things from several apps, so each row is looked at by itself (`bridge/made.rs`): the thing is there, its
app is not set to Off, and it is not kept in another space than the thread's. On the Desk a wrong row is left out, and
Mobius is told which; when what remains is an empty day, a tick of its own or a button, there is no card. In an answer, which the window draws from the call itself, nothing is shown until every row is
right, and Mobius is told which were: a small model gave the same wrong row again and again. What it says tells nothing
of what is in there. Asking for a card needs no yes, as it changes nothing.

Small things a model gets nearly right are taken as meant: a file without its ending, a list called "Launch list". Others are
refused with what to do in place of them: a countdown in an answer to a day that is over (Qwen3.5 9B wrote last year's; on the Desk the next one is taken), and a price in
a choice's note, where nothing would look it up. When an answer should be a card is said in Mobius's instructions too
(`CARDS` in `crates/mobius-cored/src/agent_rpc.rs`): with the tool alone, that model read three offers and compared them in
words. Three cards refused in a row, with nothing looked up between them, end the trying, and Mobius is told to answer in
words: it once gave the same card seven times and then said nothing.

## Where its things went

A card is kept with the addresses it was made with, so the engine has it follow what is renamed or moved (`cards_follow`, in
the Desk's spot and in every view), as tabs and a space's things do. An answer keeps its words: where each row leads is
looked up when it is drawn and again before it opens (`made.places`), by what has moved since Mobius opened. A row whose file
is nowhere says "No longer there", opens nothing and leaves the space alone. A task list another program saves is read again
at once (`mobius:tasks-on-disk`).

## Choices and what-ifs

- **A price is one that is written down.** A choice with a price needs `open`, and that number must stand in the thing it
  opens; otherwise the card is not shown and Mobius is told. The card does the sums and marks the cheapest, not the model.
- **Picking says it in words**, as a button does ("I'd go with Halden Rentals, for 5 days."), so the next step still asks.
- **A what-if changes nothing** (`Sheets::what_if`). Dragging a bar works the sheet out again by its own formulas on a copy;
  the bars, the total and what is over the limit follow. "Put it in" writes the typed cells that were dragged, only if the
  sheet has not changed since, and Undo puts them back. A protected sheet can be tried and not written. The keys do all a
  drag does.

## Live parts

An app says on its card what it can keep current (`shows` in `packages/shared/apps/<id>.json`): the part's `id`, what
Mobius must be allowed to read, and what it `takes` (one of the app's things, or a day). The drawing is in
`common/made/MadeParts.tsx`, and a test holds the two together. Tasks has `list` and Calendar has `day`.

Docs has `list` (a document's checklist, or the one under a heading) and Sheets has `cells` (one cell or a range). Those take a
place in a file and are `"by": "person"`: kept from the Desk or inside the app, and never offered to a model.

## Where it is kept

- In a thread: nowhere of its own. It is drawn from the call, so it is there after a restart.
- In the Desk's spot: `made.json` in the data folder, until it is kept, put away or another is made.
- Kept: a tile of kind `card` in the space's view (`views/Desk/`), with the whole card in it.

## Not yet

- A card Mobius offers without being asked.
- Controls for an app's own settings, starting with Photo's sliders ([app cards](app-cards.md), `controls`), and live parts
  from more apps.
- Mobius Live's working card, made from the same pieces.
