# Messages

Messages is Mobius's own Slack or Teams, built on Matrix (Andrew agreed 22 November 2026; how chat
and calls are built is in [our own chat and calls](own-chat-and-calls.md)). This page is its design: how the app looks and behaves in the
[design guide](guide.md). The model is Slack ([help](https://slack.com/help)) for the shape and Linear for the
calm; where this page and the guide disagree, the guide wins.

Three rules from the plan shape everything here:

- **Only the person sends.** Mobius drafts, summarises and finds; a message leaves only when the person presses Send.
- **One list of every chat.** Slack, Teams, Matrix rooms and bridges, and the person's own Mobius space sit in one
  list, not one app per service.
- **MIT or Apache pieces only.** Nothing from Element, Element Call or Synapse is embedded or copied, including their
  icons, sounds and layouts ([licences](../reference/licences.md)).

## The panels

| Panel | Where | What it holds |
| --- | --- | --- |
| Conversations | left | The rail of places, then search and the list of chats |
| The conversation | centre | Header, the message log, the reply box |
| Thread, Person or Details | right, one at a time | Opens from a message or the header; closes with Esc |
| Mobius | right, as in every app | Closed at first; Ctrl Shift M opens it |

The tool row holds, centred: the conversation's name with its member count, then Search in this chat (Ctrl F), Call (one to
one only, while teams wait on Andrew), and Details. Icons have tooltips that name the key.

## With the Desk on

Drawing: `design/looks/123-app-redesigns/messages.png` in the shared folder. With the Desk off, the rest of this page holds as it is.
What is different (`MessagesList.tsx`, `MessageFoot.tsx`, `MessageOffers.tsx`; styles under `[data-desk]` in `messages.css`):

- **One list, no rail and no sections.** Everyone is in it, pinned conversations first, then the latest first. A row has
  the face (or a # tile), the name, when it last spoke, and under them its newest words ("Priya: …", "You: …"). Unread is
  a bold name and a dot in the app's colour; the count is in the row's description. A signed-out account says so in a line above the list, and
  a team's **+** stands beside Search.
- **The newest words** come with the list from Teams, Telegram and Matrix rooms that are not encrypted (`ChatChannel.said`,
  asked for with no extra call), and from any conversation read here. They are kept in memory only. Where they are not known the row
  shows the account and its service. Slack gives neither the words nor the time with its list: one with something unread
  counts as now, and the times of those read here are kept on this computer (`mobius.messages.times`, no words).
- **Under the name**: Everyone, Unread, Rooms, People, each account, the Mobius space and Add an account, then Pin, Mute
  and Mark as read. When not everyone shows, a line above the list says what does, with Show everyone.
- **What people say** is plain words beside their face; yours is a bubble in a light tint of the app's colour, the words in ink. Reactions and replies are
  soft pills on one line.
- **The box floats at the foot** as glass, and the messages end above whatever stands there (`--messages-foot`), so the
  newest is never behind it.
- **Under a message that asks for something** (`messages-do.ts`) stand one or two things to do: **Send <file>…** when every
  word of a recent file's name is in the ask, files can be sent there, and after a question; **See if you're free** for
  a time; **Task for Thursday** for a deadline, called Remind me only when it has a time, as only then does Tasks remind. They show on the
  last two fresh messages to the person (alone with someone, or naming them) that they have not answered since. All
  is read on this computer: no model is asked.
- **Left out of the drawing**: "While you were away" (Mobius has no summary of a chat unless the person asks, and that
  answer is in Mobius's panel; the New line still marks where they were), how many people are in a room and "Read by
  Mobius" (neither is known), and video beside Call.

## Conversations panel

- **The rail.** A 44 px strip down the panel's left edge, inside the panel and with no line beside it: **All**, then
  **Mobius space**, then one entry per account. Each entry is the service's own mark in one tone, grey at rest and
  ink when chosen, with the 3 px ink bar on its left. No coloured letter tiles: colour belongs to people's avatars.
- **Search** at the top: "Find a conversation" (Ctrl T, as Slack also allows; Ctrl K stays the command window).
- **Sections** for each account with the panel look's 28 px rows and outline icons: `#` for a channel, the person's
  avatar for a direct chat, stacked avatars for a group. Sections fold; the folded state is remembered.
- **Unread** is the name in ink and semibold, with no dot. **A mention of you** adds a grey count pill on the right.
  Muted chats are in the faint tone. Nothing here is coloured.
- **From Mobius** is the last section when Mobius has something waiting (a draft reply, a "catch me up"), using the
  grey Mobius mark like Files. It's hidden when empty.
- The list ends with a quiet note ("That's every chat", with counts), not an empty panel.
- **A team's own chat** (when the computer is signed in to a team whose server runs chat; server side in
  `docs/design/mobius-team-chat.md`) is the section "<team> · Team", not "· Matrix", and the title bar says the
  same. Direct conversations there go by the name the team knows each person by, never a Matrix id. The section's
  **+** offers **New channel…** (a name, shaped the way channels are named as it is typed, and what it is for; anyone
  in the team can join, and it is end-to-end encrypted) and **Message someone…** (everyone in the team but you, by
  name, found as you type; Enter opens the one picked, or the conversation already there). Either opens the new
  conversation. Other accounts keep no **+**.

## The conversation

- **Header** (40 px, no line under it): the name, the topic in the secondary tone on one line, and on the right the
  avatars of up to three members with a count. Clicking the avatars opens Details.
- **Runs, not bubbles.** Messages are left aligned in a centred column 760 px wide (the guide's conversation width). A run (one person's
  messages within five minutes) shows a 28 px avatar, the name in ink, the time in the faint tone, then the
  messages. Your own runs look the same; Slack doesn't flip them and neither do we.
- **Day headings** are a small centred label in the secondary tone that sticks to the top while scrolling. No rule
  across the log.
- **New** marks the first unread message: the word in ink with a thin ink line at 50 %, as today. Not red, not
  coloured.
- **A mention of you** is the name as an ink chip on the soft tone, and a faint grey fill behind that run.
- **On hover** a small floating panel at the run's top right offers React, Reply in thread, Copy, and More. The same
  tools are on the keyboard (R react, T thread, C copy, Shift F10 more).
- **More, and right-click on a message**, hold what else can be done with it: Make a task (added to
  Inbox, with the deadline its words give and Undo), Save to Notes (quoted on the clippings
  page, with who wrote it, where and when), Forward (its words, quoted, go in the box of the conversation picked, and
  are sent only by the person), Copy link, and Edit and Delete for the person's own. Right-click has Reply in thread and
  Copy over them. A line between the conversation and the box says what was done, with Open.
- **A deadline in someone's words** ("by Tuesday") is underlined, as a time they ask for is, while it is still to come.
  Pressing it offers the task there, its name and deadline to change first. The task leads back to the message.
- **Reactions** are grey pills under the message; yours has an ink outline. **Threads** show as one line: up to three
  avatars, "4 replies", "last today at 9:12".
- **Links and files** become cards inside the run: the title, the site in the faint tone and a small picture if it
  has one. A file card shows its kind, name and size. Save puts it where the Browser's downloads go, and the line that says
  so has Open (Show in folder for a program).
- **Sending a file:** the paperclip opens a small menu, From this computer… and From Mobius… (Files' picker, whose
  button says Send here). Files can also be dropped on the box or pasted, a file copied in Files too. They go to the
  conversation that was open when they were chosen, even if another is opened before they are all sent.
- **Encrypted rooms this device can't read** show one centred line ("Encrypted: verify this device in Settings ›
  Messages to read") with a Verify button, not a placeholder per message.

## The reply box

- Sits at the foot of the column, the same width, as a rounded panel-style box with the hint "Enter sends, Shift
  Enter new line" under it while it's empty.
- **Formatting** (bold, italic, code, list, link) appears in a small row inside the box only once you type or press
  Ctrl Shift X, so the box stays quiet.
- **Draft with Mobius** sits inside the box on the left, as in Mail. The draft appears in the box dashed
  with the panel look's floating **Why · Discard · Try another · Keep** bar. Keep turns it into ordinary text in the
  box. It is never sent until the person presses Send.
- Send is a round button that turns ink when there is something to send.

## Right panels

- **Thread** opens beside the conversation, never over it: the message it hangs from, then the replies as runs, then
  its own reply box with "Also send to #channel" as a checkbox under it.
- **Person** shows the contact card (avatar, name, where they are, local time when the service knows it) with
  Message, Call and Open in People.
- **Details** shows the topic, members (with Mobius agents in their own group, below people), pinned messages and
  files shared here.

## Team calls

- **Where.** A call belongs to a team conversation (channel or direct). The conversation bar has a phone button:
  "Start a call", or "Join call (N in it)" in green with a count when people are in it already (looked at every 15 s).
- **The call.** It sits above the conversation's messages: one tile per person (camera, or their initials), a green
  ring on whoever is speaking, a slashed microphone on anyone muted, then a line with "Encrypted", how long it has
  run, Mute, Camera and Leave. The camera starts off; sound starts on.
- **Elsewhere.** The call goes on while the person reads other conversations: a slim green line, "In a call in
  #general", with Go to call and Leave. One call at a time; joining another leaves this one first.
- **Sealed.** Sound and pictures are sealed on this computer before they leave, with a key per person (LiveKit's
  frame encryption, `call-keys.ts`, `call-media.ts`). Each key travels in the room's own encrypted chat (callKey,
  callKeys); when someone leaves, everyone still in the call makes a new key. A window that can't seal frames won't
  join. The team's LiveKit server only ever carries what it can't read.
- **Ends.** If the call drops by itself, one line says so with OK.

## Mobius in Messages

- **Catch me up.** In a chat with more unread than fits on screen, the New marker gets a "Catch me up" button.
  Pressing it puts a summary above the New marker: a dashed block with the points, who raised each one, and a
  link to jump to each. It is Mobius's work, so it is dashed until the person keeps or dismisses it. Across chats,
  the same summary comes from the Mobius panel ("Catch me up on everything").
- **Agents as members.** An agent in a Mobius space room is a member like a person, with the Mobius mark as its
  avatar and "Agent" after its name in the faint tone. What an agent posts in the space is plain text like anyone's;
  the dashed look is only for work waiting on the person's say.
- **Nothing outside the space speaks for the person.** In Slack, Teams or a bridge, agents never post; they only
  draft into the reply box.

## Calls Mobius answered

A call you missed is a message from whoever called, with a card in place of its words: [A phone line](phone-number.md).

## Empty and setup states

- No accounts: the app's EmptyState, "Bring your chats here", with Add an account (opens Settings › Messages).
- Mobius space setting up: one status line with a thin progress bar, then the channels appear. Failure shows the
  reason in one line and Try again.
- A chat with no messages: "No messages here yet. Say hello." centred in the column, with the reply box focused.

## Keys

| Key | Does |
| --- | --- |
| Ctrl T | Find a conversation |
| Ctrl F | Search in this chat |
| Alt Up, Alt Down | Previous or next chat; with Shift, unread chats only |
| Up (in an empty box) | Edit your last message |
| Esc | Close the right panel, then mark the chat read |

## Not in this pass

Group calls and meetings (next, on LiveKit), huddles, canvases, workflows and custom emoji are left out. Team chat
has channels and direct conversations; channel settings and who is in a channel come later.
