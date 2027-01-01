# Voice

You can talk to Mobius instead of typing, and have replies and pages read aloud. Both are set up in
**Settings › Voice**: **Listening** is how Mobius hears you, and **Speaking** is how it sounds.

## Microphone and speaker

**Settings › Voice › Microphone** is what Mobius hears you with: talking, dictation, meetings and recordings (Recorder can
still use another one). **Speaker** is where Mobius's voice comes from; music, films and web pages use the one Windows has
chosen. Both start as the one Windows uses, and go back to it while the one you chose isn't connected.

## Dictating

Hold **Ctrl+Shift+Space** in the message box and speak; let go to stop. A quick tap starts listening instead, and another tap stops it. You can also use the **Dictate** button beside the message box. In Notes, **+ › Record a meeting** listens to a whole
meeting with the same service and writes it into the page ([Notes](../apps/write-and-plan.md)).

**Listen with** chooses who turns speech into text:

- **This computer (free)**: Moonshine, downloaded once (about 140 MB), quick and light, for English. Whisper and
  Parakeet (the most accurate, 25 languages, about 670 MB) are under **Accuracy**.
- **The chat model's server**, when it offers speech to text (OpenAI's does).
- **A speech server on this computer** that speaks OpenAI's audio format, such as
  [faster-whisper](https://github.com/SYSTRAN/faster-whisper). Give its address.
- **ElevenLabs**, with a key added in [AI services](models-and-gateways.md#paste-an-api-key).

Mobius starts with this computer. If nobody chose who listens and the chat model's server can't, it moves to this
computer too, where one press of **Set up** gets it ready.

**If that cannot listen** picks what to try next. **Try listening** checks that the chosen service answers.

## Replies read aloud

**Speak with** chooses who reads aloud:

- **This computer (free)**: Supertonic or Kokoro, downloaded once with **Set up**, then nothing read aloud leaves this
  computer. Supertonic is the lighter (about 145 MB, half Kokoro's memory, ten voices); Kokoro (about
  366 MB) has American and British voices. Pick one under **Voice on this computer**, and its voice under **Voice**.
- **A speech server on this computer** in OpenAI's audio format, such as [Kokoro](https://github.com/hexgrad/kokoro).
- **ElevenLabs**.
- **Off**.

For a server, pick a **Voice model** and a **Voice** (empty uses the server's own), and a fallback under **If that
cannot speak**. Esc or a new message stops what is being read.

## When Mobius speaks

The speaker in the message box chooses when Mobius answers out loud. You don't need Settings for it.

- **Automatic**: Mobius speaks when you do. Talk to it, with dictation or Mobius Live, and it answers aloud; type, and
  it answers in writing. It stays quiet while a meeting is being recorded. In your quiet hours (Settings ›
  Notifications) it speaks only in Mobius Live.
- **Always speak**: every reply is read aloud.
- **Stay quiet**: Mobius answers in writing only.

In Mobius Live you can point at something and say "this" or "that": "Add this to my budget", "Move that to Friday". A
ring shows what Mobius took you to mean. In other programs this needs "Let Mobius use this computer" on.

You can also show Mobius a job once. Say "Watch me do the Friday report", do it as you always do, and say "That's it".
Mobius Live says "Watching you" the whole time, and it never reads a password field. It then shows you the steps it wrote
down, to keep or discard. Once kept, it is an Ability: next time, just ask for the Friday report.

You can also say or type "be quiet" or "talk to me". In Mobius Live, the speaker on the bar turns the voice off and on,
and stops it at once if it is speaking; what it says still shows on the bar. The same choice is in Settings › Voice ›
Speaking, as **Read replies aloud**.

## Listen

**Listen** (the speaker in the toolbar) reads what is open aloud: a note, a document, a message in Mail, an article in
Reader. A long page is read in parts, so the first is heard in a moment. Press it again, or Esc, to stop. If nothing is
set up to speak, it says so, with **Set up speaking**.

## Your keys and your sound

Keys stay inside Mobius's core. The window only sends sound or words and gets words or sound back.
