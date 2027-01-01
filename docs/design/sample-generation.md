# Making sounds and loops on this computer

Andrew approved local sample generation on 2026-11-28. It is an optional download of an open model that runs on the
graphics card. It is off by default and uses no Python at runtime. Nothing is installed without asking, and the
licences must fit MIT. This page picks the models and the runtimes, and sets the order to build in. It updates the
"Music" and "Sound effects" rows of [voice-and-capabilities.md](voice-and-capabilities.md).

## What to use

Licences and sizes were read from each project's own page on 2026-11-29. Speeds are the projects' own claims; none
has been measured on Andrew's PC yet.

| Job | Model | Weights licence | Runtime (no Python) | Runtime licence | Download | Output |
| --- | --- | --- | --- | --- | --- | --- |
| Loops, parts and whole songs from words; repaint a stretch; extend; cover | **ACE-Step 1.5** (2B DiT turbo, 8 steps; 0.6B or 1.7B planner) | MIT (model card: "You can strictly use the generated music for commercial purposes") | **acestep.cpp**, C++17 on GGML: CPU, CUDA, ROCm, Metal, Vulkan; `ace-server` HTTP with `/lm`, `/synth`, `/vae` | MIT | Q8_0: DiT 2.4 GB + text encoder 0.75 GB + VAE 0.32 GB + 0.6B planner 0.68 GB, about 4.2 GB | stereo 48 kHz, 10 s to 10 min |
| One-shots, foley, textures and short percussive clips from words | **MOSS-SoundEffect v2.0** (1.3B DiT, Qwen3-1.7B text encoder, DAC VAE) | Apache-2.0 | **openmoss**, C++ on GGML (libllama): CPU, CUDA, Vulkan, ROCm; `moss-tts-server` with `/sfx` | Apache-2.0 | BF16 GGUF pair (the README says not to quantize the SoundEffect backbone); size to measure | mono 48 kHz, up to 30 s |

**Not usable:** Stable Audio 3 Small, Medium and Small SFX, and Stable Audio Open Small. These use the Stability AI
Community License, which has a revenue line for enterprise use and so is not MIT-compatible. Woosh (Sony) has
CC-BY-NC weights. MusicGen, AudioLDM2 and Tango are non-commercial.

**Watch:** the ONNX exports of ACE-Step (LemOneLabs, shreyask) say Apache-2.0 while upstream says MIT. They are
WebGPU-only today, so the GGML route is the one to build on.

## How it runs

- **One add-on, `mobius-sound`**, built and signed in our own CI from pinned source commits of acestep.cpp and
  openmoss, the same way `voice.yml` builds `mobius-voice`. We do not use the authors' prebuilt binaries:
  acestep.cpp says its Windows builds are temporary "until CI is set up", and ours get our signature. There is one
  build per backend: CUDA for NVIDIA and Vulkan for everything else. The CPU build is only for tests.
- **Offered, never pushed.** Music's Browser gains a **Make** place. The first time it is used, it states the size of
  the download and what it needs ("about 8 GB, a graphics card with 8 GB or more"). The program and the models then
  download into Mobius's own data folder, pinned by SHA-256. Nothing goes into Program Files or onto the PATH, and
  Remove deletes it all.
- **Runs only while it's needed.** Mobius starts the server on a free local port when you press Make and stops it
  after five idle minutes. One model is loaded at a time, so the 12 GB on Andrew's 4080 laptop is enough.
- **Results are ordinary samples.** Each take is a WAV in the song's folder (`Samples/Made/`), with its words, seed
  and model kept beside it. It goes into the Library under Samples and onto a track like any other sample. Takes
  stay until you delete them.

## What it looks like in Music

1. **Make a sound** (MOSS): words, a length (0.5–30 s) and how many takes (1–4). The takes appear as a row of waves
   you can audition and drag onto a track or a Drum Rack pad. Takes you don't drag in can be thrown away.
2. **Make a loop** (ACE-Step): words plus the song's tempo, key and bar count, filled in and changeable. The loop
   comes back warped to the song's tempo.
3. **Make a part** (ACE-Step, later): the same, but as a clip in the Arrange time selection. **Repaint** redoes a
   stretch of an audio clip, and **Extend** carries a clip on. Each is offered as Keep/Discard, the way Mobius
   offers all changes.
4. **Ask Mobius** can use the same three as tools: "make me a dusty vinyl crackle loop at 92". The results land as
   proposals, never applied on their own.

## Order to build

1. **App side against a stand-in server.** The Make panel, takes, saving into `Samples/Made/`, Library entries and
   drag onto tracks and pads. e2e runs against a fake server that returns a tone, so the whole flow is tested with
   no model.
2. **`mobius-sound` in CI.** Pinned builds of both runtimes, signed, plus a smoke test on the CPU build with the
   smallest model. This is a new workflow, so it is Builder's.
3. **Download and run.** The hardware check reuses llama.cpp setup's. It handles the download with size, pinning and
   resume, then start, idle stop and Remove.
   Built in `crates/mobius-host/src/sound/sound_local.rs`. When Make finds no server, it offers **Set up**, which states
   the size and "a graphics card with 8 GB or more". It then fetches the signed `mobius-sound` zip for this card
   (CUDA 12.4, with llama.cpp's pinned CUDA runtime, or Vulkan) and MOSS-SoundEffect 2.0 as GGUF
   (`ilintar/moss-soundeffect-gguf`, about 7 GB, Apache-2.0). Everything is checked against pinned SHA-256s and
   saved in Mobius's data folder under `sound/`. Make starts `moss-tts-server` on a free local port and stops it
   after five idle minutes. `MOBIUS_SOUND_URL` and the address in Preferences still work for a server you run
   yourself. `sound-0.1.0` is published (signed, a prerelease that is never Latest) and its zips are pinned in
   `PROGRAMS`: about 0.4 GB for CUDA plus 0.4 GB of its runtime, or 31 MB for Vulkan, plus the 7 GB model.
4. **Loops in time.** Make has a Sound | Loop choice. A loop takes words, bars (1 to 16) and takes, and is made in
   the song's tempo, key and time signature, which go into ACE-Step's request (`bpm`, `keyscale`, `timesignature`,
   lyrics `[Instrumental]`). `crates/mobius-host/src/apps/music/sound_loop.rs` talks to `ace-server`: `POST /lm` plans, `POST
   /synth` renders the plan, each a job polled at `GET /job?id=N` and fetched with `&result=1` (the take arrives as
   multipart/mixed, audio then latent). ACE-Step makes 10 s at the least, so the loop is asked for played over in
   whole loops past 10 s, and the first loop is cut out at exactly its bars, so it loops in time. The address is
   `loopUrl` in Preferences (default `http://127.0.0.1:8085`), with `MOBIUS_LOOP_URL` for tests. Mobius's own set-up
   for loops is the same one-time download, apart from sounds (`DeviceSound::loops` in `sound_local.rs`): Make's
   Loop mode offers **Set up** when no loop server answers. It shares the `mobius-sound` program (its `ace/ace-server`,
   fetched only when sounds haven't already), and adds ACE-Step 1.5 from `Serveurperso/ACE-Step-1.5-GGUF` (MIT, by
   acestep.cpp's author), pinned at revision 666ac702 by size and SHA-256 as `sound-models.yml` lists them: the turbo
   DiT, the 0.6B planner and the Qwen3-Embedding-0.6B text encoder at Q8_0, and the VAE, 4.4 GB in all, for "a
   graphics card with 6 GB or more". Make starts `ace-server --models` on a free local port (the CUDA runtime beside
   `moss-tts-server` is on its path) and stops it after five idle minutes. Remove takes loops' models alone; the
   program goes with the last part. Still to do: true beat warping for a take whose tempo drifts.
5. **Parts, Repaint and Extend**, then the Ask Mobius tools. Make's choice is Sound | Loop | Part | Clip. A **part**
   fills Arrange's time selection out to whole bars (or bars from the playhead's bar), made once through in the song's
   time (`makeLoop` with `part: true`, up to 64 bars) and put on a new audio track. **Clip** works on the audio clip
   open in Arrange: **Repaint** makes the time selection over it (or all of it) again and **Extend** carries it on a
   number of bars. Both are one `POST /synth` to ace-server as a form, the request with `task_type: "repaint"`,
   `repainting_start` and `repainting_end` in seconds of the clip's WAV (past its end for Extend), and the WAV as
   `audio` (`sound_loop.rs` `rework`, bridge `music.reworkClip`). The whole sound comes back and is kept in
   `Samples/Made` as "<name> repainted" or "<name> extended"; the clip plays it, longer by what was added, up to the
   next clip. Everything Make puts in the arrangement is dashed with Keep and Discard until one is chosen
   (`studio-make.ts`). A looped clip is not reworked.
6. **Whole songs with singing** (`song_make.rs`, `bridge/songs.rs`; `StudioSung.tsx`, `song-made.ts`). On this computer
   the same `ace-server` makes them: `/lm` with the words as `lyrics`, or empty for the planner to write them, and only
   the tempo, key, time and length that were asked for. A connected service can make them for money: Lyria 4 through
   OpenRouter (streamed chat completions with sound out) or Google Gemini (a background interaction). The WAV is saved
   first, then split with the stem splitter when it is set up, and tempo, key and first downbeat are measured when the
   maker did not say. A part starts where its first line is heard in the voice (only when Mobius's hearing is set to
   this computer), else the time is shared out by the words. The song file keeps all that as `sung`. **Sing it again**
   is a repaint of one part with the whole of the changed words; everything outside the part is put back from the old
   sound, in the song and in each stem, so nothing else changes. Not tried with a real model yet: how `ace-server`
   lines up the words of a repaint, and what OpenRouter expects for Lyria beyond its documented sound output.

Launch listens to step 3 on Andrew's PC once it is merged. Nothing is installed there before he says so.
