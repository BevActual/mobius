# Mail: conversations, attachments, hover actions

The look for the Mail round of 25 November 2026 (one app at a time to a refined state). It follows the
[design guide](guide.md), with Superhuman and Gmail as the references, and Part B (B4 to B8) of Design's panel-look
review of Mail. Where this page and the guide disagree, the guide wins.

## Conversations

As Gmail's conversation view groups them
([Gmail Help: conversation view](https://support.google.com/mail/answer/5900)):

- **One row per conversation.** Messages are one conversation when they share the first Message-ID in their
  `References` (or are that message). The row shows the latest message, with the count after the sender's name in
  muted figures when there is more than one. It is unread or flagged if any of its messages is.
- **Opening a row opens its latest message.** The earlier messages of the conversation, your sent replies included, sit
  folded above it, one line each (who, their first words, when). A click opens one in place; another folds it.
- **Done (E) and Later (H) act on the whole conversation** in the list, as Superhuman's do, and Undo puts back all of
  it. The arrows and J and K move from conversation to conversation. The arrows pressed on a row keep the
  keyboard there; in the message being read they scroll it.

## One list, with the Desk on

With no side bar (`useNoSide()`) the inbox is one list, in this order. With the Desk off Mail stays as it was, with its tabs.

- **Needs an answer.** Until sorting is turned on (below), only what is known, never a guess from the words of a mail (`mail-needs.ts`): what a kept Get to zero
  plan said needs a reply, until one is sent, and what has a reply written and not sent. With none there is no heading.
- **Other mail**, the rest of Primary.
- **The rest**, a row each: the person's own splits, then Transactions and Updates while they hold mail, and what waits for a
  reply. A row has the faces of who wrote and how many are unread. It opens in the list's place, and the bar's button at the
  top left leads back to the Inbox. A search looks through all of the inbox and has the same way back.
- **Older email.** Mobius keeps the last 45 days, at most 400 messages of the Inbox and of Sent (`DAYS`, `MAX_PER_MAILBOX`).
  The rest stays on the account's server (`older.rs`, `useOlder.ts`): **Show older email** at a list's end asks for it, 50 at
  a time as the list is scrolled, and a search asks for it by itself once the typing rests, in the archive too, looking in
  the whole email. Nothing is asked before that. What comes is not kept on disk, and the server's mailboxes are opened for
  reading only, so an older email is read, answered and forwarded, but not moved, flagged or marked read.

**The reply stands at the email's foot**, over a long one: the box to write in, a reply the person kept, or the one Mobius
wrote, with Send, Change and Discard. Nothing is written until it is asked for, and only the person sends. Its row in the list
says **Reply ready**.

**Under the name** are the folders, the labels, and the accounts, where a press shows only one account's mail. New split…,
Rules… and Away reply… are in the name's menu. Done, Later and Delete stand at the bar's end while an email is open; Reply is
at its foot, on R and in Ctrl+K. With no room for the list and an email side by side (700 pixels), the email takes the list's
place and the bar's button leads back to it.

## Sorted as it arrives

Off until the person presses **Turn on** in the offer over the list, or in Settings › What Mobius can do › Sorting and finding.
How it sorts and what it was tested on: [Small helpers](small-helpers.md).

- Each email that is in the inbox goes to **Needs an answer**, **Other mail** or **Nothing to do**, a folded row at the end
  of the list. Nothing is archived, answered or deleted: turned off, the inbox is as it was.
- The Desk's **Needs you** has the same ones first, each with a few words on why where a model read it.
- Over an open email it says where it was sorted and by what. Pressing the group's name puts the email somewhere else; what
  the person chose is never sorted again.
- After the first move Mobius asks once whether to learn from moves. It learns nothing before a yes.
- A payment that failed, or anything else about money, is always read by the model for sorting mail, never by the small sorter alone.

## What is being written

To, Cc, the subject and the message are saved to the draft on this computer 0.6 seconds after the typing stops, and every
3 seconds while it goes on (`Mail.tsx`, `SAVE_AFTER_MS`), so a crash loses at most a moment. These saves are quiet: lists
are read again only when a field is left. One message is one draft. Once it is sent or deleted, a save still on its way
is dropped, so it can't bring the draft back. Drafts stay on this computer; the mail server gets none.

**Reply goes on.** Reply (R) goes on with the reply already begun, if there is one. Reply all is an answer of its own:
each goes on with its own draft (`replyAll` on it), so Reply never opens one that goes to everyone. A reply waiting
for its Send later time is finished, so Reply starts a new one. **Write another reply**, in the email's ⋯, is there
only while a begun one is. Under the email a kept reply shows what was written, with its quoted message folded.

## What became of it

"Sent" is said once the mail server has taken the message, not when Undo goes away, and in whatever app is open by then
(`window/MailGoneToast.tsx`). One that could not go stays in Drafts, and the line that says why stays until it is closed
or its draft is opened. It says why in plain words (`mail-gone.ts`); what the mail server said is behind **Details**. The
same goes for Send later, which the engine sends (`mobius:mail-gone`).

## Attachments

As Gmail shows them, under the message: a chip for each file with a small mark for its kind (PDF, IMG, XLS, DOC, PPT,
ZIP), its name and its size ("19 bytes", "14 KB", "2.3 MB"). A press does what the file is for:

- **A picture, a PDF, a list (CSV) or a text is shown over the message**, a PDF by its first page and a list as cells. The
  arrow keys go to the next attachment. From there it opens in its app or is saved.
- **A Word, Excel or PowerPoint file opens in Docs, Sheets or Slides.** The copy is the person's own, in a folder called
  From Mail (an album in Photo; Sheets has no folders). Opened again from the same message, that copy opens, with what was
  changed in it; if it was deleted, a new one is made. The email is never changed.
- **Anything else is saved** to the folder the Browser saves in, as one of its downloads, next to any file of the same name
  as "name (1).ext". The line under the chips says so, with Open and Show in folder.

A right-click on a chip has all of these. Programs (.exe, .bat, .msi, .ps1 and the like) are never opened or saved; the
line says why.

The opening is shared: `openFile` in `open-file.ts` takes a file's name and bytes from any app and opens it in the right one.

A picture or files on the clipboard, pasted in a message being written, are attached to it, as dropped ones are.

The Attach button asks where from: this computer, or Mobius, which shows recent work and a search. A document goes as Word, a
workbook as Excel, a deck as PowerPoint. The original is not touched.

## Deadlines

A deadline in an email ("by Wednesday", "due Jan 6") is underlined like a time (`mail-days.ts`), until its day has gone by. A
press offers a task: what the sentence asks for, as a task is written ("And could you send me the deck by Monday evening?" is
"Send the deck"), and the day as its deadline. Nothing is made until Add, and Undo takes it back. The task leads back to the email. **Make a task…** under the ⋯ does the same for the whole email, named
after its subject.

**Make an event…** stands beside it, and in the list's right-click menu. It opens the form a time in the email opens, on the
first time still to come, with a day and time to change. One that names only a day, or days ("January 4 to 6"), gives them
as an all-day event; without **All day**, it is at nine. An email that names none gets no guess: a day is chosen first.

An event lasts as long as the email says ("twenty minutes is enough"), else as long as a new event in Calendar, and its start
and end are always in the form to change. "Thursday after 3" counts as a time, at three.

Lines chosen in an email become tasks from the right-click menu, one a line, with Undo. Where some of them are a list, the
others ("Please bring:") are left out.

## Writing to someone

**Send** waits until every name in To and Cc is an address. Left with "ruth" in it, the field says so, and offers the people
it could be from Contacts and the mail sent before. An answer that has gone is said in the email at once ("You wrote 1:30 PM").
Adding an account, the provider follows the address (`providerOf`) until it is chosen by hand.

## At a glance

Andrew, 1 January 2027, on making Mobius "seamless and magic": "Lets see it animated first", then "Go ahead".

An email that says enough for it has **At a glance** beside its date: its days, costs and cities lift out of its words into one
card over them (`MailLaid.tsx`), and go back into them when it closes.

- **Found by rule, on this computer** (`mail-facts.ts`). No model is asked and nothing is sent: what stands there is the
  email's own words. Quoted mail and signatures are left out, and so is a day that is only asked about ("if Monday suits you").
- **Nothing is added up.** A total is there when the email gives one, last. "About €120" keeps its "about".
- **A city counts only where the words say it is one**: after "to", "from", "in", or with its country or state. "Nice to meet
  you" is no place.
- **The map is Mobius's own Earth**, the one Maps has, so looking at it asks nothing of the web. It shows cities, not streets.
  A line goes between two only where the email says so ("Porto to Lisbon").
- **Each thing is a press from where it came from.** A cost or a city shows its words in the email; a day opens that day, where it
  can be put in Calendar.
- It is offered with three things of more than one kind, or a way between two cities, and never opens by itself.

## Done and Later on hover

As in Superhuman, hovering a row in the Inbox shows Done and Later over its time, with their keys in the tooltips. They
are a mouse shortcut only: the keyboard has E and H, and screen readers have the row's menu (Shift+F10), so the hover
buttons are hidden from both.

## A full inbox

Looked at with 48 messages (people, receipts, notifications, newsletters), 2026-12-11.

- **A row never says its subject twice.** Receipts, notifications and newsletters often open with their own
  subject line, so the preview line only repeated the line above it. The row shows what follows the subject
  (`previewFor` in `mail-threads.ts`); a message that is nothing but its subject shows no preview.
- **"Reply to …" stays on one line.** Beside Draft with Mobius a long name wrapped to two lines and pushed the
  box taller; it is cut short instead (the full name is in the header just above).

Left as they are on purpose: three-line rows (the compact density in Settings › Appearance gives two), and icons without labels for the
message's own actions, which the key strip under the message names.
