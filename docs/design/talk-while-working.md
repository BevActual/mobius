# Talk to Mobius while it works

On 15 December 2026, Andrew pointed at OpenAI's Skydive and said being able to talk or type to Mobius while it works
would be useful. He asked what makes Skydive amazing to use. This page records what we found and how Mobius takes it
on. Mobius works inside Mobius, not across the operating system, so it takes the feel of Skydive and not the
screen-driving.

## What Skydive is (OpenAI's page and early hands-on pieces, read 15 December 2026)

Skydive is part of the ChatGPT app for macOS. It watches a live video feed of the screen, hears speech as audio
rather than as a transcript, and clicks and types in any app. According to OpenAI's page, it reacts to the screen
17 to 26 times faster than their earlier computer use, and finishes a typical task in about 2 minutes where the
earlier version took 11. Sources: [OpenAI](https://openai.com/index/meet-skydive/),
[MacStories](https://www.macstories.net/stories/openais-skydive-redefines-computer-use-again/),
[TechRadar](https://www.techradar.com/ai-platforms-assistants/openais-skydive-is-so-much-more-than-voice-control-for-your-mac-and-its-demo-nearly-brought-me-to-tears),
[Latent Space](https://latent.space/p/ainews-template-substack-style-6ccd999f58f86e89/),
[daily.dev](https://daily.dev/posts/openai-s-skydive-a-fast-computer-use-agent-tested-early-luzhy90tg).

## What makes it feel amazing

1. **It starts before you finish talking.** MacStories saw Gmail's Compose button pressed while the reviewer was
   still saying "...and send an email", and the Shortcuts editor already open while they were still saying "uhm".
   The waiting gap between asking and seeing action is gone. Reviewers keep calling this the magic.
2. **Steering is a conversation, not a restart.** You can talk or type at any moment, and switching between the two
   mid-job is normal. "No, the other one" changes course without stopping the job. Latent Space quotes a tester who
   says watching it work and cutting in teaches you what it can do.
3. **Your hands always win.** Moving the mouse takes control at once. Double Escape stops it, and so do a Stop
   button and the same shortcut that started it. Nobody has to hunt for a way out.
4. **It answers on the screen, not only in words.** An overlay circles the thing to click, draws over apps, labels
   what it sees, and teaches (OpenAI's example is a layer mask in a photo editor). "Circle that" works because it is
   watching.
5. **Risky steps get a short, visible pause.** It doesn't ask a modal question. Before it sends or deletes, it waits
   a few seconds where you can see it, so you can stop it, and it carries on if you don't.
6. **Speed you can feel.** It moved a 2048 game "up", "down" in time with the words, and plays games by voice. Speed
   is what makes voice better than doing it yourself.

What disappoints reviewers is reliability (daily.dev quotes a tester who had to stop it several times before a
mistake and calls it "very much a v1"), cost (Fastest needs the $500 a month plan, and idle listening uses up the
weekly hours), Mac only, and slow apps. People who think in writing want typing to be just as good as talking.

## What Mobius has already

- Hold to talk (Ctrl+Shift+Space) and dictation in the composer, plus on-device voice.
- Messages sent while Mobius works **wait in a queue** until the turn ends (message-queue.ts).
- The working pill with Stop, Pause and Resume. Typing in the app Mobius is working in pauses it (pauseOnTyping.ts),
  and the engine has Paused and Resumed.
- Changes dashed in place with Keep and Discard. Approval floors always ask before sending and running commands.
- Mobius brings up the piece it is working in, with a dashed edge.

So the safety and takeover parts exist. What is missing is the live part: you cannot steer a turn while it runs
(your message waits until the turn ends), voice only works while you hold the key, and Mobius doesn't show where it is
acting.

## The plan (each piece is one PR, in this order)

1. **Steer while it works.** A message sent while Mobius is working goes into the running turn by default. The
   engine adds it before the model's next step as "the person adds:", and the model changes course without
   starting over. The queue stays, as "Send after this" (Alt+Enter), for messages that should wait.
   Esc twice in the message box stops the turn. Built with this plan: `agent.steer` in the core
   (engine.rs `steer`, host.rs `steer`), `window.mobius.agent.steer`, and the composer's Enter while Mobius works.
   A message said while the last answer was being written makes the model answer again instead of the turn ending.
   One that was never heard (Stop came first) stays in the conversation. Pictures, and chats Mobius can't be told
   mid-task (Antigravity), still go to the queue. Dictation and hold to talk now work while Mobius works, so a
   spoken steer goes into the box, and Enter sends it.
2. **Talk mode.** A Talk button by the composer keeps listening until you turn it off. Each pause in your speech
   becomes a message: the first one starts the turn, and later ones steer it (piece 1). Typing and talking mix
   freely, and whatever you typed goes in front of what you said. It uses the speech model the person chose, as
   dictation does, and nothing is kept. It stops after a minute of quiet, so idle listening never runs on. Built with
   this plan: talk.ts decides from the microphone's level when a stretch of speech ends (a 0.9 s pause, or 30 s
   at most, dropping clicks under 0.25 s), and useTalk.ts records and turns each stretch into words in order.
3. **Start before you finish.** In Talk mode, Mobius begins work that only reads (finding, opening, looking up) from
   the words heard so far. Anything that changes something waits for the end of the sentence. Where it stands: Talk
   mode already starts the turn at the first pause (0.9 s) and every later stretch steers it, so Mobius is at work
   while the person is still talking, a sentence at a time. Starting inside a sentence needs speech turned into words
   as it is said, which the speech models Mobius uses now don't give; it waits for one that does.
4. **Mobius's pointer.** A small pointer and ring in the Mobius colour moves to where Mobius is acting in the app it
   is in: the cell, paragraph, row or button. A label says what it is doing. It is drawn on a shell overlay from the
   bounds that apps already report for their pieces, so apps opt in one at a time (with the Apps lead). The ring
   itself is built (PointRing.tsx, step 5); an app opts in by naming its pieces with `data-point` and showing the
   ring where a tool acts.
5. **Point and draw answers.** A `show` tool lets Mobius circle, underline or arrow at things in the open app
   ("this is the layer mask") without changing them. The marks fade when you start working, and "circle that"
   works on whatever is selected or under the pointer. Built first as `show.point`: Mobius names the thing as it
   shows on the screen (a button's or tab's words, a field's label, a heading), and a ring in its colour with a few
   words goes round the best match (the whole name, then one starting with it, then one holding it) for 6 seconds, or
   until the person clicks or types (point-at.ts, PointRing.tsx). Every app works without opting in; a piece with no
   words can be named with `data-point`. It is always allowed, as it reads and changes nothing. Underlines, arrows
   and "circle that" come later.
6. **Short pause, not a question, for Auto.** In Auto, sending and deleting show a 4 second countdown on the pill
   (Stop or Go now) instead of a modal. Ask each time and Review changes stay as they are. Built: when Auto's
   reviewer passes a step that sends, deletes or shares (`untrusted::sends_deletes_or_shares`), the engine does not
   run it on that word alone. It raises the step with `countdown_ms` (4000), and the chat shows "Mobius will send …
   in 4" with Stop and Go now, while the working pill says it is going ahead. The window allows it once when the
   count runs out (useConversation.ts, so it runs out with the panel closed too). With no Mobius window showing that
   chat, it waits as Needs you, and the notification says it is about to go ahead. Floors (deleting files, running
   commands, computer.commit) still ask every time.

Mobius won't copy the screen-wide control, the video feed, or anything that needs a paid service. The pieces run on
the models the person already uses, local included.
