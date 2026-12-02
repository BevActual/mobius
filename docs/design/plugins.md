# Plug-ins in Music

This is queue item 7. Music hosts the instruments and effects people already own, alongside its own devices. This
page picks the formats, the libraries and how a plug-in runs, and sets the order to build in. Licences were read
from each project's own page on 2026-11-29.

## Formats

| Format | Library | Licence | State |
| --- | --- | --- | --- |
| **CLAP** first | **clack-host** 0.2 (prokopyl/clack, on clap-sys): load an entry, list its plug-ins, make an instance, activate, process | MIT or Apache-2.0 | "Feature-complete", APIs may still change. Safe Rust; the audio processor is `Send` and the main-thread instance is not. |
| **VST3** second | The VST 3 SDK, now MIT ("Since version 3.8, VST 3 is licensed under MIT license"; GPLv3 and the proprietary licence are gone), through a thin Rust binding of our own or the `vst3` crate | MIT | The "VST" name and logo are optional; if used, they follow Steinberg's guidelines. |
| AU (macOS) | Later, after VST3 | Apple's own | |
| VST2 | Never | | Its API is not under the VST 3 licence and is no longer licensed to new hosts. |

`rack` (MIT/Apache) wraps VST3, AU and CLAP behind one trait. Its own README says VST3 is "untested on Windows/Linux
(no CI yet)", CLAP is only "planned", and crash isolation and sandboxing are not done. That leaves Windows, which is
Andrew's computer, untested, so we don't build on it. Its scanner may be worth reading.

## How a plug-in runs: in a process of its own

A plug-in is someone else's native code running inside Music's audio. When one crashes, it must not take the song
or the app down with it. So plug-ins run in **`mobius-plugins`**, a small program the engine starts. It is built the
way `mobius-voice` is, in its own workspace, signed, and kept with the app rather than downloaded. The release
builds it (`scripts/package.mjs`), signs it with the core, and installs it beside `mobius-shell.exe`:

- **One host process for each plug-in** at first. This is the simplest form of isolation: a crash ends one device,
  which the chain shows as "Stopped working. Reload", and the song plays on without it. Grouping several plug-ins into
  one process can come later, to save memory.
- **Audio crosses through shared memory**, a block at a time. The engine writes the block in, signals, and waits a
  bounded time for the block out. A late or missing block is replaced with silence (or the dry signal for an
  effect), and the device shows it, so the audio thread never blocks. This costs no added latency beyond the
  plug-in's own, which it reports. The engine then compensates every plug-in's delay; this is the parity row
  "Devices' delays are compensated automatically", which becomes needed here.
- **Notes and automation** go in with each block as CLAP events, timed to the sample, the same as our own devices
  get them. Parameters show in our device frame as knobs, with automation lanes and the MIDI map (#1057), through
  the same `autoChoices` names (`plugin:<id>:<param>`).
- **The plug-in's own window** (its editor) opens from the device's title as a separate OS window owned by the host
  process. Its state is saved into the song as base64 with the plug-in's id and version. A missing plug-in keeps its
  state and shows as "Not installed here".
- **Scanning** reads the standard folders, `%COMMONPROGRAMFILES%\CLAP` and `…\VST3` on Windows, and
  `~/Library/Audio/Plug-Ins/CLAP` and `…/VST3` on macOS. Each file is scanned in its own short-lived process, so a
  broken one is named and skipped, and the result is cached by path and modified time. Plug-ins appear in the
  Browser under Plug-ins, by maker.

## Testing without installing anything on Andrew's PC

- CI builds a **test plug-in** from clack's examples (a gain and a polyphonic synth, MIT/Apache) and hosts it end to
  end on Linux and Windows. Covered: load, process, parameters, state save and restore, a deliberate crash (the song
  plays on), and a slow block (silence, not a stall).
- Real plug-ins on Andrew's PC (for example the free Surge XT or Dexed, GPL programs he would install
  himself and we never ship) are his call, and come only once the test plug-in passes everything.

## Order to build

1. **`mobius-plugins` with CLAP**: scan, load, process through shared memory, the crash and lateness rules, and the
   test plug-in in CI.
2. **Plug-in devices in the chain**: knobs, automation, MIDI map, state in the song, Browser entries. Plug-in
   instruments come in from a track's Swap instrument menu: the track's notes go to the plug-in on their own sample
   and its sound is the track's (running as `<track id>:instrument`). Keys and note previews play it too: while the
   song plays that track they go through the song's own player (and the track's effects), otherwise through a
   player of their own at the track's volume and pan. Its parameters are automated, modulated and MIDI-mapped as
   `plugin:p<param id>`.
3. **Delay compensation**: each plug-in says how many samples late its sound comes out (CLAP latency, read when it
   starts). A track's lateness is its plug-in instrument's plus its chain's plug-in effects'; every other track waits
   (a delay line made with the song, so nothing is allocated while playing) to line up with the latest one. A
   track's path to Main counts too: the plug-ins on each group it plays through add to it, and its sends wait for
   those same groups, so what reaches a return lines up with what reaches Main. Returns line up with the latest
   return, and Main's track sum waits for that, so dry and return sound land together. Plug-ins inside stacks are
   not counted yet; a change of latency counts from the next song change.
4. **Editor windows**: **Open window** on a plug-in's device opens the plug-in's own window, from `mobius-plugins`
   (CLAP's gui extension). On Windows the plug-in is embedded in a window that program makes, since most plug-ins
   offer only that; elsewhere, and for a plug-in that offers nothing else, it floats a window of its own (a plug-in
   that can only embed says it opens on Windows for now: X11 embedding needs the host's timer and fd support). A
   knob turned in the window comes back as the parameter's new value (from the block's output events, or from a flush
   the plug-in asks for while no block is coming), moves the device's knob and is kept in the song as one undo step
   per turn. When the plug-in says its state changed, or its window closes, the song keeps its state again. A crash
   in the window ends that one device, like any other crash.
5. **VST3**, part 1 (done): `mobius-plugins` hosts VST3 behind the same link as CLAP, so the engine, the song and
   the app see no difference. The scan finds `.vst3` bundles (a folder, looked at whole and never inside; its newest
   inside file is its modified time) in Steinberg's standard locations (`%COMMONPROGRAMFILES%\VST3`,
   `%LOCALAPPDATA%\Programs\Common\VST3`, `~/.vst3`, `/usr/lib/vst3`, `/usr/local/lib/vst3`) and `VST3_PATH`, and
   lists every Audio Module Class in a bundle: its class id (32 hex digits) is the id the song keeps, and its
   subcategories ("Fx|Delay", "Instrument|Synth") become the feature words ("audio-effect", "instrument", "delay"),
   with "vst3" added so the Browser marks it. `run` loads the library (`InitDll` on Windows, `ModuleEntry` on Linux),
   makes the component and its edit controller (one object or two connected ones), sets a stereo bus, and processes
   with sample-timed parameter changes (`IParameterChanges`) and note events (`IEventList`). Parameters are
   normalised 0 to 1, with hidden and read-only ones left out. State is the processor's, then the controller's, each
   with its length first. Latency is `getLatencySamples`. Edits from the controller (`performEdit`) go to the
   processor and to the song, as a CLAP window's do. Bindings: the `vst3` crate (coupler-rs, MIT OR Apache-2.0).
   Tests: `test-vst3` (an effect and an instrument in one bundle), packed as a real bundle by `tests/vst3.rs` and
   the Browser e2e.
6. **VST3**, part 2 (done): **Open window** opens a VST3 plug-in's editor (`IPlugView`, "editor") embedded in the
   same window `mobius-plugins` makes for CLAP on Windows; the plug-in resizing itself (`IPlugFrame::resizeView`) and
   the person resizing the window (`checkSizeConstraint`, `onSize`) are both followed, and closing it tells the
   engine as a CLAP window does. Elsewhere it says it opens on Windows for now (X11 embedding needs `IRunLoop`).
   **Tempo and position** for every plug-in, CLAP and VST3: the engine writes the song's tempo, its beat at the
   block's first sample, whether it plays, and the time signature into the shared block (header bytes 32 to 55; a
   tempo of 0 means none, so the layout version stays 1). Effects get it from their chain's clock and instruments
   per 128-sample chunk; a keyboard played with the song stopped sends none. `mobius-plugins` gives it to a CLAP
   plug-in as its transport event and to a VST3 one as its `ProcessContext` (tempo, project time in beats and
   samples, bar start, signature, playing). Then AU.
