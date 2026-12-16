# Talking to Mobius at the speed of a conversation

Andrew, 2026-12-16: voice transcription and Mobius talking back feel good. Make talking feel faster and more
responsive locally, compete with OpenAI's Skydive (near-instant when it navigates the computer), and make the voices
more natural, higher end and adjustable. Study open-source projects to see how they did it, but write our own code.

## Where the time went (before this change)

The time from the end of your sentence to Mobius's first word had six parts:

1. **Deciding you had finished**: Talk waited for 0.9 s of quiet.
2. **The recording**: it was made as webm/opus and sent to the host. Listening on this computer takes a 16 kHz WAV,
   so the host sent it back. The window then decoded it, resampled it and sent it a second time.
3. **Loading models**: the voice program and its Whisper and Kokoro models loaded on the first use after 5 idle
   minutes. That took several seconds on the first sentence.
4. **The model's first words**: the model's own time to its first token. This is out of our hands, except for which
   model is chosen.
5. **Speaking**: replies were read only after the *whole turn* had ended. A turn with tools could finish writing
   tens of seconds after its first sentence.
6. **Interrupting**: talking over Mobius did not stop it.

## What Skydive does (research, 2026-12-16)

- The screen is seen as continuous video, not a screenshot per step. OpenAI says clicks are 17x faster (Default) to
  26x faster (Fastest) than its earlier computer use on the same model. OSWorld tasks take about 2 minutes instead
  of 11.
- Speech goes into the model as audio, so there is no transcript step. The voice model is full-duplex with no
  turn detector. Tools and deeper thinking run on a separate path, so a slow tool never stalls the voice
  (OpenAI, "continuous voice interaction with GPT-Live").
- It can start acting before you finish speaking. Moving the mouse takes over, and Esc Esc stops it.
- Its bottleneck is now usually the app or website loading, not the model.

What we can match without our own speech-to-speech model: cut every fixed wait in the loop, stream every stage
(sentences out as they are written, speech in as it is heard), keep slow work off the voice path, and perceive the
screen without a full screenshot per step.

## Built now

- **Pause 0.65 s** (was 0.9 s), with 300 ms kept from before the level rose, so first sounds aren't clipped.
- **Talk records 16 kHz PCM itself** (`useTalk.ts`, a ScriptProcessor on a 16 kHz AudioContext) and sends one
  WAV the moment the pause ends: no webm, no second round trip, no decode. Echo cancellation, noise suppression
  and auto gain are asked for, so Mobius's own voice isn't heard as you.
- **Voice models load when Talk turns on** (`voice.warm`): half a second of silence is written down and a word is
  spoken in the background, so the first answer doesn't wait for loading.
- **Replies are spoken as they are written** in Talk mode (`useSpeech().stream`, `speakableUpTo`). Each finished
  sentence goes to the voice at once. The first piece is short and the next two are made while one plays. Notes
  between tool steps are spoken too, as a person narrates.
- **Barge-in**: when you start speaking in Talk mode, Mobius stops talking.
- **Voice speed** (`speakSpeed`, 0.5–2x) for Kokoro, speech servers and ElevenLabs (0.7–1.2x there), with **Hear it**
  in Settings > Models > Speaking to try the voice.

## Next

1. **Streaming listening**: write down the stretch while it is still being spoken (Parakeet in pieces), so only the
   last half second is left at the pause, and start read-only work early (talk-while-working step 3).
2. **A smarter end of turn**: a small end-of-turn model on the words so far, so "and then…" waits while "thanks."
   goes at once. This is the idea behind the open-source end-of-turn detectors; we would write our own.
3. **Natural voices**: a higher-end voice on the GPU, with Kokoro kept for computers without one. A listening test
   on Andrew's PC picks it by ear.
4. **Computer control at Skydive speed**:
   - Read the UI Automation tree as the default view, with a screenshot only when the tree is thin.
   - Keep a live, change-driven picture of the focused window (Windows.Graphics.Capture frames, sent only when they
     change) instead of a screenshot per step.
   - Let the model send several actions in one call (click, type, Enter) and run them locally without asking it
     again between them.
   - Wait for the UI to settle instead of fixed sleeps.
   - Keep the screen model's context warm with prompt caching.
   - Measure click-to-next-action time and publish a budget for it in the speed tests.
