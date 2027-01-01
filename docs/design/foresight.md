# Foresight: things ready before you ask

Mobius Foresight spots something worth doing, gets it ready, and shows it on the Desk. The person edits, keeps or discards
it. Andrew chose the name and the drawings on 23 December 2026, and asked for Edit beside Keep and Discard.

## The rules

1. **Nothing is sent, paid or deleted.** What is ready is held on the Desk alone. Keep puts it in Drafts, in Docs or in a
   chat's message box, and a person sends it.
2. **A few useful things beat many weak ones.** At most three a day, never more than three on the Desk at once, and none
   when nothing is worth it. A writer with too little to go on says so, and nothing is shown.
3. **It is asked for once.** The Desk offers it when mail is connected. Not now turns it off for good; Settings turns it on.
4. **It works with whatever the person has, and costs what they chose.** Any model from any service they added, a plan,
   their own server or this computer; no maker comes first. One model or two, named with about what a month comes to, and
   a stop for the month in dollars.
5. **It learns from what is discarded and changed**, and Settings lists what it learned, each with Remove.

It replaced the suggestions Mobius left the first time each day an app was opened. The morning brief stays.

## On the Desk

The group is right under the greeting, above Needs you, and is there only when something is ready. A row has the app's
tile, the thing, why it is there, and **Edit, Discard, Keep** in that order. Keep is filled once the row is open.

- Pressing the row opens the work in place. Edit does too, with the cursor in it. The words can always be changed, and
  what is typed is saved as it is typed.
- Under it: what it was made from, and what Keep does.
- After Discard the row asks "Less of this?": just this one, that kind, or anything from its app. Undo brings it back
  with the person's own words.
- After Keep the row says where it went, with Open and Undo, until the person leaves the Desk.
- Three discards of a kind in a row, with none kept between, leave that kind out. If all three were about one thing (one
  meeting, one company), only that is left out.
- An email that has an answer ready is not listed again under Needs you. It goes once the person replies themselves.

## How a look goes

| Step | Where | What |
| --- | --- | --- |
| Find | `foresight-find.ts` | Plain code, no model: emails from people that ask something and have no answer, promises in sent mail, meetings with others and nothing prepared, charges that rose or came twice. Most things stop here. |
| Read | `foresight-work.ts` | A small model reads each email left, one at a time. The sentence it points at must be in the email, or it is dropped. |
| Write | `foresight-work.ts` | The best few are written from the thing itself, the person's own notes, documents and tasks, and for a meeting recent mail with the people in it. |
| Check | `foresight-work.ts` | Links and any web or email address, passwords and codes, words that say something is attached or sent, places left to fill in, and numbers that are nowhere in what the writer was given turn it away. |
| Show | `DeskReady.tsx` | Held in the window's own storage (`foresight.ts`) until kept (`foresight-keep.ts`). |

It looks the first time each morning from 5 o'clock, at most every 15 minutes when new mail comes, and when Look now is
pressed. Only the main window looks, and only while Mobius is open. When the day's number is ready, no model is asked.

## Safety

An email is written by someone else, so it is treated as material and never as instructions. The models get **no tools**.
All that comes back is words. Who a reply goes to is taken from the email's own headers, never from a model.

The host holds the limits (`crates/mobius-host/src/bridge/foresight.rs`), whatever the window asks: nothing while
Foresight is off, nothing past the month's stop, at most 200 questions a day, and only the model the person chose, with
no other to fall back on. A model whose price is not known is counted at a high one. Reading an email for this does not
mark it read. Mobius can't change these settings when asked in a chat.

## Costs

`foresight-models.ts` offers a few ways to start: the model on this computer; a small model (the person's quick model,
else the newest small one by the same maker from the service they chat with); that one reading with the chat model
writing; or the chat model alone. Two pop-ups under them have every model of every service, so any two can be put
together, also from two services. A service added later is listed with no change here. Antigravity is left out: it is an
agent with tools of its own.

A month is an estimate for thirty emails and three finished things a day, about 0.65 million tokens in and 0.2 out for
reading and 0.8 in and 0.5 out for writing, at each model's price in OpenRouter's public list. A plan and a model on this
computer add no dollars, and a price that is not known is said to be so. Settings shows what the last look really cost.

## Later

- Only one model has been measured: Qwen3.5 9B on this computer, on 40 made-up cases, three times each (23 December
  2026). Reading was right 47 of 51 times and writing 43 of 48; of the orders hidden in emails and pages it followed none.
  Finding the facts first, then deciding, then writing did better than deciding last. The host sends a schema's fields in
  the alphabet's order, and a model answers in that order, so the fields are named for it.
- More kinds: a trip with no way to the airport, a birthday, a document someone waits for.
