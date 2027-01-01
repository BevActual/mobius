# The floating Mobius

One Mobius over other programs. It replaced three things that each had a place and a look of their own: Little Mobius
(a chat window), the launcher's own window (Ctrl+Space), and the card opened from the Live bar. Andrew approved it from
drawings on 24 December 2026 ("Yes, as drawn").

## What it is

One body at the top of the screen, in the middle, that grows and shrinks with what it holds.

| It holds | Opened by | Size | Goes when |
| --- | --- | --- | --- |
| Nothing | At rest, with Live off | No window at all | |
| A round logo with a small microphone | Live, after eight quiet seconds | 50 px, at the right edge, a third down | Something happens, or it is pressed |
| The field: ask, find or open | Ctrl+Space in any program | 640 px wide, 60 px high, then as tall as what it finds | Esc, or a click elsewhere |
| The answer, and the rest of that chat | A question asked in the field; the Live bar; Ctrl+Alt+O | 640 px wide, up to seven tenths of the screen | Esc with nothing typed, or its X. It stays when you go back to your program |
| The Live bar | Live, while it does something | [As it was](mobius-live.md) | It rests |

While the field or an answer shows, the Live bar steps aside and what Live is doing sits at the top of the answer. There
is never more than one Mobius over your work.

## Rules

- **The keyboard comes back.** The field takes the keyboard, and closing it gives it to the program you were in. The
  Live bar and its mark never take it, and an answer opened from them waits until you click in it.
- **Choosing goes to Mobius, asking stays here.** An app, a page, a file or a command brings the main window forward with
  it open. A question starts a new chat and is answered in the same place.
- **A program that fills the screen keeps its keys.** Ctrl+Space is let go while one is in front, as it is a key of many
  games, unless the person turns that off in Settings › Keyboard. Alt+Home then lays [the Desk](desk.md#over-other-programs)
  over it, and asks go through that.
- **Solid, not glass.** Its window can't blur the program behind it, so it is solid with one thin line around it.
- **Little to press.** The field has four buttons: your Desk over the program (until you type), say it, talk with Live, ask. The answer has three: keep it above other
  windows, open it in Mobius, close. A new chat is in the title's menu.
- **It isn't cut off.** The page says how tall it is and the window is no taller, up to the screen's room; past that it
  scrolls.

## Where it lives

- `crates/mobius-shell/src/float.rs`: the window, its place and size, and who gets the keyboard after.
- `apps/desktop/src/launcher/FloatWindow.tsx` and `float.css`: what is drawn. The field is the launcher itself
  (`Launcher.tsx`, `floating`), and the answer is the Mobius panel (`ChatPanel.tsx`).
- `crates/mobius-shell/src/live_float.rs`: the Live bar and the round logo.

Hidden, the window is kept for ten minutes so it opens at once, and then let go (about 120 MB).

To see it in a browser with the preview: `?view=float`, `?view=float&shows=chat`, `?view=live-bar&live=rest`.

## What it knows, and what it can put in

- **What you had selected** in the program under it shows as a tag above the field, and goes with your question. × takes
  it away. It is read only as the field opens, and only with "Let Mobius use this computer" on, as
  [pointing](mobius-live.md#this-and-that) is. A password field is never read, also one that shows its
  letters or is named like one, and what it holds is left out of a selection that runs over it. With nothing selected
  there is no tag.
- **Whether you are free**, when the selected words ask for a time ("Thursday at 2?"). The card is under the field at once,
  the same one a message in Messages opens (`common/time/FreeTime.tsx`): free or not, that part of the day, and a reply.
  Your calendar decides and no model is asked. "Hold it" adds the time to Calendar, with Undo. The reply goes into the box
  you were typing in, and when you were in none it is copied, as guessing the box could write to the wrong person. You send
  it. Up to three times can be asked about at once. An empty calendar says it is empty, not that you are free. The times
  messages were sent at ("Dana 9:52 AM") are left out (`withoutStamps`); "tomorrow" in an old message is read as said
  today, so the card always names the date. What you type in the field takes the card's place.
- **Insert**, on the last answer, puts it in the box you were in. It shows only when you were in one. The box is looked at
  again first, and a password field is refused. Mobius never presses Enter there, so nothing is sent: words on several
  lines are pasted, and the clipboard then gets back what it held. A command window runs what is pasted, so there only
  one plain line goes in. When the answer holds one draft (a quote or a block), only the draft goes in.
- **Files and pictures dropped on it** go with your question: pictures, PDFs that hold words, and text files. Others are
  refused with where to put them instead. In an answer they go into its message box.

Windows only, so far: the tag, with the card it brings, and Insert (`crates/mobius-shell/src/float_here.rs`). What is dropped is read in
`apps/desktop/src/launcher/float-things.ts`. In the preview, `?view=float&here=1` shows the tag.
