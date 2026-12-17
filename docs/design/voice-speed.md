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

## Matching ElevenLabs (research, 2026-12-17)

ElevenLabs offers, server-side:
- **Models:** v4, v4 Turbo (about 100 ms to first audio, with audio tags), v3 and Flash.
- **Streaming:** text-in over WebSocket.
- **Voices:** a library of 10,000+, instant and professional cloning, and Voice Design from a text description.
- **Settings and control:** stability, similarity, style and speed; tags such as `[whispers]` and `[laughs]`; pronunciation dictionaries.
- **Other tools:** a voice changer, dubbing, sound effects, Studio for long-form work, and agents with speculative turn-taking.

Local voice with no network hop can beat its latency if we stream. The gaps, most valuable first, with how we would close each (licences allow commercial use; GPL Seed-VC is out):

1. **First audio under 150 ms.** Sentence streaming is done (this doc). Next is a faster model (Phonon 31M, Apache).
2. **Cloning.** Pocket TTS on CPU (code MIT, weights CC-BY with attribution), with Chatterbox Turbo (MIT) for higher quality. A consent checkbox comes first.
3. **Emotion and tags.** Chatterbox tags on CPU, Qwen3-TTS instructions on GPU. ElevenLabs-style `[whispers]` tags map onto them.
4. **Voice Design.** Qwen3-TTS VoiceDesign (Apache) as an optional GPU download, saving the voice for a faster model.
5. **Turn-taking.** VAD plus our own semantic end-of-turn model; cut playback mid-word; ignore "mm-hmm".
6. **Pronunciation.** The person's own rules (IPA or alias) in front of g2p.rs.
7. **Languages.** Pick a model by the detected language: Pocket TTS (7), Qwen3 (10) or MOSS (31).
8. **Long-form.** Read a document or book chapter by chapter with a voice per speaker, then export WAV, MP3 or Opus.

The blind listening test on Andrew's PC (Kokoro int8, full Kokoro, MOSS-TTS v1.5) chooses the default voice before 2 to 4 are built.

## Saying what it is doing (built 2026-12-17)

In Talk mode, when a step runs for 1.5 s with nothing said since the last words, Mobius says what it is doing ("Looking at Excel.") or that it needs the person's OK. It does this at most once every 8 s, so a slow step no longer feels as if it stopped listening (`sayWhileWaiting` in activity.ts).

## The Studio voice

The listening test made full Kokoro the everyday voice (it starts in about 1 s on the CPU) and found MOSS-TTS Local v1.5 the most natural: pace, pauses and rising questions. MOSS is offered as an optional **Studio voice** (Settings > Voice > Speak with), on NVIDIA cards with 8 GB or more.

- **Smaller, same sound.** `scripts/make-studio-voice.mjs` makes it from the public Q8_0 pair: the language part at 4 bits, the codec's listening half at 4 and its sound-making half at 8. On Andrew's RTX 4080 Laptop it used 5.3 GB of graphics memory instead of 6.8, and was as clear (18 of 736 words misheard by Whisper, against 17). The smallest version tried (4.8 GB) misheard 22.
- **Published by a workflow.** `.github/workflows/studio-voice.yml` remakes it byte for byte and publishes it to `studio-voice-0.1.0`, the main file in two parts (GitHub's 2 GiB limit) that Mobius joins and checks whole. The voice it speaks in (`ref.wav`) was made by MOSS itself, no real person's.
- **Loads on use, rests when quiet.** The server starts when the Studio voice is first asked (about 4 s), reads one line to prepare its voice, and stops after two idle minutes so the graphics card's memory comes back. While it loads, the fallback (Kokoro) reads; with no fallback, the line waits.
- **Words, not digits.** Numbers, prices, dates and times are said in words first (`crates/mobius-voice/src/numbers.rs`, shared with the voice program): raw digits made the smaller versions ramble.
- **Fades.** 10 ms in, 30 ms out on each sentence: no loud clicks in 80 joins on the PC.
- **Limits.** One sentence or two per request; at most about 24 s of sound (300 tokens). Speed and the voice list don't apply to it yet.
