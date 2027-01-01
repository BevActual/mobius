# Mobius Live

Mobius Live is talking with Mobius while it works, as one experience. It is the name for the pieces built in
talk-while-working.md and computer-control.md: Talk mode, steering a running turn, computer control with take over, the
pointer, and Auto's countdown before a send or delete.

## What it can do

- **Listen the whole time.** Turn it on with the Live button beside the message box or with the talk-from-anywhere keys.
  Each pause sends what you said. While Mobius works, what you say steers the running turn.
- **Answer out loud**, sentence by sentence, and stop talking when you start.
- **Work where you are**, in Mobius's apps or (with computer control on) in other programs. It says what it is doing on
  slow steps.
- **Hand over at once.** Take over pauses it where it is, and Hand back carries on. Esc twice stops it anywhere.
- **Wait for you before it sends or deletes in Auto**, with a few seconds' countdown you can stop.

## The Live bar

When Live is on and the Mobius panel is closed, one bar floats low and centred over the app, as a call's controls do. It
replaces the small working pill in the title row.

- **The mark** shows what is happening: it listens (and follows your voice), works, waits for you, or stops. Pressing
  it opens the conversation.
- **Glass, with one light** (live.css). The bar is glass over the work, its buttons plain icons. Mobius's colors run along
  its edge from the mark, never behind the words, and says one thing: how loud you are while you talk, how far the work is
  while Mobius works, all the way as it answers. There is none while it only listens or waits on you. Over other programs
  the bar is solid, because its window can't show what lies behind it; that window is cut to the bar's round ends.
- **Where it works.** The step has its app's icon beside it when it is in one of Mobius's apps.
- **One thing at a time.** The bar is as wide as what it says, and says one thing. In order: Mobius asking for your mouse
  or keyboard, or using it; your control; Auto's countdown; what you just said, for three and a half seconds, so you
  see it was heard right; what Mobius is saying; the step it is on ("Adding the event", 2 of 4); Listening. With the
  pointer on it the bar only grows, so no button moves in under a press.
- **When it needs your OK** (a step that asks first), the bar becomes a card. It asks a question ("Send the email “Build
  dates” to Priya?"), says why it asks, shows the start of what it will send or write, and has two answers named for what
  they do (Don't send and Send, or Don't allow and Allow once). Stop stays beside them. Always allow, where allowed, is
  under the three dots with Mute, the speaker and End. A question of Mobius's own shows its choices
  ([The working card](#the-working-card)), or Answer, which opens the conversation, when it has none. Each answer names the request it answers, so a press on a bar drawn a moment ago never answers a newer
  one, and Mobius's own clicks are refused where the bar is, so it can never answer its own ask.
- **The first time**, a press on Talk opens a short introduction (LiveStart.tsx): what Live is, three things to say, how
  to stop it, and Start talking. If nothing can listen yet, it offers to set up listening on this computer there, and
  says the size of the download. The talk-from-anywhere keys and the start word start Live at once.
- **Buttons**, only when they apply: Take over (while it works), Hand back (while you have control), Stop (Esc twice),
  Mute (Live stays on but hears nothing until unmuted, and the quiet doesn't end it), the speaker (Mobius answers aloud
  or in writing only), End (stop listening).

Closing the panel no longer ends Live. The panel is kept out of sight while Live is on, because it is what listens and
speaks.

The bar is shown without ever coming to the front (Chromium brings a window forward when it makes its page, unless the
window may not be: `never_in_front` in cef_engine/chromium/interface.rs), and closing Live's card (Escape with nothing typed, its X, or its mark)
brings the program you were in back to the front, so what you type next goes there (`back_from` in front.rs,
e2e/window/front.spec.ts). The card opened from the mark leaves the keyboard where it is until you click in it; opened by its keys, its message box
has the keyboard as soon as Mobius is ready. Escape closes the floating Mobius with Live off too, except while Mobius works, when it is for Stop.

## The working card

Press the bar's words and it opens into the job (Andrew, 2026-12-25: "Yes, both", on design/looks/109). Nothing about the bar
changes until then. `live-plan.ts` works it out from the conversation the window already has; no model is asked for it.

- **The steps**: what is done, the one it is on, and what comes next. They are the plan's, or without a plan the kinds of work
  done so far. Of a long job six show, around the one it is on, with how many come before and after.
- **What the step is using** stands beside it: a page, a list, a website, a program. One of Mobius's own opens when pressed.
- **"Asks you first"** is said only where it is certain: a step that sends or pays, while the person's permission is Ask me
  first or Show me first. Under Auto and Run everything nothing is promised.
- **A question's choices** show on the bar at once, to press or to say. What comes after a colon in a choice is a line under
  it. While a question is open, what is said is its answer, and nothing else waits. Signing in stays in the conversation.
- **Permission questions keep their card**, and come before the steps.
- The bar's own row stays at its height: the card opens up from it in Mobius, and down from it over other programs, where
  the bar is at the top. Escape, or a second press, closes it. On the floating Mobius the thread is right below, so there is none.
- Where an app, or the Desk, has a field or tools of its own at the foot, Live's bar stands above them (`live-foot.ts`).

Not yet: choices drawn in the work itself (a time in the week you have open), and controls for what is in hand.

## How it moves

The bar is one body that changes shape, never one bar replaced by another (`live-flow.ts`).

- The glass stretches or closes to its new size on a soft spring, in half a second. The logo and the buttons that stay
  glide to their new places.
- The old words blur away and the new ones come into focus once there is glass under them. The question before sending
  grows out of the bar and closes back into it.
- The logo keeps its shape: only light moves in it, in the app icon's colors. It brightens with your voice, one light
  travels it while Mobius works, and it is the plain logo again when the work is done or Mobius waits for you
  (`ui/trefoilFluid.ts`).
- In a window of its own the bar keeps its size and only the words change. With Reduce Motion there is one short fade.

## "This" and "that"

Point at something and say "Add this to my budget", or "Swap that for this one" (Andrew, 2026-12-23: "Build both,
pointing first"). What the pointer rests on while you speak is what you mean.

- **Resting, not passing.** The pointer has to stay about a quarter of a second. The last four rests are kept, in order.
- **The whole thing, not the pixel.** On a product's picture it means the product, with its name and price; on a word in
  an email's row, the email. A big list or page is only named, never sent whole.
- **You see what it took.** A ring in the bar's colors goes round it for two and a half seconds, and a thin one round
  what you pointed at before it. So a wrong guess shows before anything is done with it.
- **Words that only sound like it don't count**: "this week", "tell Priya that I'm late" (`saysThis`).
- **"Click this"** presses what the pointer is on at once, unless it sends, pays, deletes or confirms.
- **What is looked at.** Only where the pointer is, only while you speak with Live on; it is forgotten once the message is
  sent. Over other programs only with "Let Mobius use this computer" on. A password field is never read.

Inside Mobius it is `live-pointing.ts`; over other programs `pointing` in mobius-host's computer.rs follows the pointer and
`computer.front` says what it was on. While Mobius works, what you add steers it, and it looks at what you point at
itself if it needs to.

## Show it once

Say "Watch me do the Friday report", do it as you always do, and say "That's it". Mobius writes it down as an Ability, and
next time you only ask for it (Andrew, 2026-12-23: "Build both, pointing first").

- **It watches only when asked, and says so.** The bar reads "Watching you" with the number of steps from the first moment
  to the last, whatever else is said, and never rests. Done, "That's it", "Never mind" or ending Live stops it.
- **Steps in words, not a picture.** "Clicked button Export in till". What you type is not followed key by key: the field
  is read once you leave it. Only keys that do something (Enter, Tab, Esc, Delete, F1 to F12, or a letter with Ctrl, Alt or
  the Windows key) are steps.
- **Never a password.** Not in another program, not in a page, and nothing done in Mobius's Passwords is told at all.
  Some programs don't mark their password fields, so one named like a password, a PIN or a token, or showing only dots, is
  left out too. A field with none of these signs can't be told apart.
- **What you say is part of it.** "This number changes every week" goes beside the step it was said at.
- **Other programs only with "Let Mobius use this computer" on.** Without it the bar reads "Watching you in Mobius" and says
  why.
- **You read it before it is kept.** The Ability comes back as a card on the bar with its steps, to Discard or Keep, by
  hand or by saying so. "The last step is wrong, ask me first" changes it and the card comes back. It is the same change
  as in the review strip, so an answer in either place settles both.
- The Ability is told to ask before a step that sends, pays or deletes. Doing it later goes by your permissions like
  anything else, so Auto and Run everything apply.

Other programs are followed by mobius-host's `watching.rs`, from the hooks in mobius-shell's `computer_act.rs`, which carry
nothing at any other time. Mobius's own window tells its part from `live-watch.ts`; the card is `shown-once.ts`. Not yet
seen: a work tab taken out into a window of its own, and dragging.

## Checking its own work

Agents often say "done" when it isn't (in one study of computer use, most of the tasks that failed ended with the agent
claiming success, arXiv 2604.21375). Every step's result already says what changed in the window. So:

- **A doubtful end is looked at.** When Mobius's last step in another program changed nothing that showed, or was not
  done, and it has not looked since, its "Done" is a guess. It is asked once, in the same turn, to look and compare
  with what you asked for, then to put it right or say what isn't done (`mobius-agent/src/proof.rs`).
- **It costs nothing when the program answered**, when Mobius looked after, when its answer already says it did not
  work, or when you said no to the step.
- **Never twice by guess.** Before it presses something that sends, pays or deletes again, it must be sure the first
  time did not work. The person is asked as before.
- **A job on many things ends with a count**: how many were done, and which were not or are uncertain.

## Built and next

1. Built: the Live bar, the shared Live state (live-state.ts), and the panel staying while Live is on.
2. Built: the same bar over other programs, in a window as big as the bar is drawn (liveBar.fit). While Live is on and the Mobius window is not in front, the bar shows in
   a small window of its own at the top of the screen (shell live_float.rs, LiveWindow.tsx). The main window works the
   bar out (liveBarView) and hands it over; what is pressed there comes back and is done in the main window. The
   window never takes the keyboard (Mobius may be typing in the program in front), and moving the pointer onto it
   does not count as taking over.
3. Built: the bar over other programs rests. After 8 seconds in which Mobius only listens (it isn't working,
   speaking, hearing you or waiting on you), it shrinks to the mark alone, a round button near the right edge of the
   screen, a third of the way down. It comes back as the bar as soon as something happens, or when the mark is pressed. While
   a program is full screen (a film, a game, a slideshow, as Windows tells apps that would show a notification), the
   bar or mark is put out of the way. It still shows when something waits on you: an OK, Auto's countdown, or your
   mouse or keyboard.
4. Built: the card. Pressing the mark (or the bar's mark) opens the [floating Mobius](floating-mobius.md) beside the program you are in, as the
   bar's card: the conversation with its asks, a message box, and Open in Mobius. It doesn't take the keyboard until you
   click in it. While it shows, the bar steps aside, and Live's state (with Take over, Stop and End) sits at its top.
   Pressing the mark there puts the card away and brings the bar back. The floating Mobius opened any other way does the same
   while Live is on, so there is one floating Mobius, not two. It follows the conversation the main window is in. It
   also works with the main window closed to the tray, which only hides it.
5. Built: the bar, mark and card go on the screen you are working on. That is the one holding the program in front,
   else the one with the pointer, else the one Mobius is on. They follow when you move to a program on another screen,
   or when a screen's scale or size changes. They are placed in each screen's own pixels, so a 150% screen beside a
   100% one gets them at the right size. That includes Live started with the talk-from-anywhere keys while Mobius is
   on another screen.
6. Built: the keyboard's way in. The bar and mark never take the keyboard, so Ctrl+Alt+O, from any program (Settings ›
   Keyboard, "Open your chat over any app"), brings the card forward on your screen with the message box ready.
   From there Tab reaches the asks' buttons and everything else in the conversation, and a screen reader reads it as
   it reads the panel. Esc, with nothing typed, puts the card away and brings the bar back. Esc twice still stops
   Mobius anywhere.
7. Built: Mobius Live in the tray menu. A Mobius Live check item turns it on or off without bringing Mobius forward,
   as the talk-from-anywhere keys do. While it is on, Show Mobius Live opens the card, ready to type in.
8. Next, with the Apps lead: Mobius's pointer in each app (data-point and PointRing, step 4 of talk-while-working.md),
   so what it is doing is shown where it is happening, not only said.
9. Built: Mute on the bar, the card and over other programs. The microphone's sound is switched off at its source.
10. Built, as an option (Andrew 2026-12-19: "we can have that be a option"): the start word. It's in Settings ›
   Voice › Listening, "Start Mobius Live by saying “Hey Mobius”", off unless chosen. While Live is off, the main
   window keeps the microphone open. Each short stretch of speech (0.35 to 4.5 s) is written down by the listening on
   this computer, and one that begins with Mobius's name (Hey/OK/Hi Mobius, as models write it) starts Live. What
   followed the name is the first thing heard. Longer talk is dropped unheard, and nothing is kept. It works only when
   both Listen with and its fallback stay on this computer (This computer or a server you run here), so nothing said
   near the computer is sent anywhere. With other choices the switch is off and says why.

## How we measure it

Games are Live's benchmark (Andrew, 2026-12-20): see live-game-bench.md for the bench page, browser games and Steam games.
What makes it feel instant, and the plan for it: instant.md.
