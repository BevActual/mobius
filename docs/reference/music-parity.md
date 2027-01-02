# Music: the road to a full studio

Andrew, 21 November 2026: "Let's focus on getting Music to parity with Ableton." This page has three parts: what a
full studio does, measured against Ableton Live 12.4; where Music stands today; and a proposal for how Music should be
shaped to get there. The [Music roadmap](music-roadmap.md) keeps the line-by-line status. This page is the plan above it.

Parity means a producer who works in Live could make a whole track in Music without missing anything they rely on. It
does not mean a copy. Music keeps its own look (Instrument), its own device designs and its own names, and it keeps
what only Mobius has: a song is a file Mobius can read and change, and every change Mobius makes waits for Keep.

## Where Music stands (main, 21 November)

What works well already:

- **Two views.** Arrange shows the song from start to end. Session is a grid of clip slots, a row per track and a
  column per scene, launched from the next bar.
- **A detail area at the bottom.** It shows the chosen track's Notes (a piano roll or a step grid) or its Devices
  (instrument, then effects), and Shift+Tab switches between them.
- **Instruments.** A drum kit with pads (tune, decay, level and pan on each pad) and one synth voice with four
  starting points (bass, piano, pad, lead). The synth has an oscillator, a filter, an ADSR and vibrato.
- **Effects.** EQ, drawn EQ, compressor, delay and reverb, each with an on switch and the ability to fold. There are
  also Workbench devices, made of parts and cables, with LFOs.
- **Editing.** Draw mode, box select, Ctrl+D, Ctrl+E, Ctrl+J and Ctrl+L, quantize, a velocity lane, the song's key
  with out-of-key notes shown, and Undo for everything.
- **Playing.** The computer keyboard plays the chosen track, and Record writes notes in Arrange. There is a loop, a
  metronome, and volume automation in Arrange.
- **Out.** The whole song exports as WAV, rendered offline.
- **Mobius.** It can write a part or set a sound from words, and both arrive dashed until kept.

How it is built today:

- **Sound** runs in the window with Web Audio: a look-ahead scheduler on the main thread, the built-in nodes, and
  `OfflineAudioContext` for export.
- **The song file** (`song-format.ts`) has no clip objects in Arrange. A track holds one list of notes, and Arrange
  draws "clips" from where the notes sit. There is no audio anywhere in the format, no master track, no return tracks
  and no time signature. The only automation is track volume.

## The gap list

Each row compares one area of Live with Music. **Size**: S is under a day, M is a few days, L is a week or more,
and XL needs a new foundation first (named under "Shaping Music" below).

### Arrangement and clips

| Live does | Music today | Gap | Size |
| --- | --- | --- | --- |
| Clips are objects on a track: start, length, loop, offset, name, colour | Real clips in Arrange with name and mute; **loop and start marker in the format and played by the engine and the window player alike; Loop in a clip's menu, stretching a looped clip repeats it** | Clip View's Set buttons, the loop brace in the notes editor, colour | XL (format) |
| Drag clips between Session and Arrange; record Session into Arrange | Copy to Arrange and Copy to Session in the clips' menus, a Session clip dragged over Arrange's name and dropped on a track, slot-to-slot drags (Ctrl copies), and Consolidate Loop to New Scene (Live 12 manual, 7.5 "Recording Sessions into the Arrangement"; audio tracks are left empty there for now, as Live renders a new sample) | Done: Record in Session (F9) lays each launch into Arrange from the bar Arrange's playhead was on, going round for as long as it played (7.5). Back to Arrangement is not needed while Music plays Session and Arrange one at a time; Session clips playing over the Arrangement would need the engine to mix both | M |
| Time signature and tempo changes along the song | A time signature per song (`signature`, 1 to 32 over 1, 2, 4, 8 or 16) set in the control bar's readout: bars, the ruler, the position (counted in the signature's own beat), loops, steps, Session launches and the metronome (ticking each beat, louder on the bar) follow it. Tempo changes: a Song Tempo line on Main (`main.auto.tempo`, 30 to 300 bpm) shown with the other automation lines; it ramps straight between points and holds before the first and after the last, in the engine's clock (`clock.rs`), the window's time (`music-tempo.ts`), the position's minutes and seconds, and export length; the tempo readout follows it in Arrange; Session keeps the song's tempo. Along the line, delays and Echo set in beats (and Echo's synced LFO) stretch with it, as Auto Pan's and Beat Repeat's sync already did; warped audio keeps to the beats at its own pitch (Re-Pitch rises and falls with the tempo, 9.3.4); unwarped audio and frozen tracks play on in time | Meter changes along the song; Auto Filter and other free LFOs synced to the line | M |
| Locators and arrangement markers, sections to move as a whole | Sections (`music-sections.ts`, `MusicSections.tsx`; song `locators`): blocks over the tracks with the song's loudness (mix.rs `shape`), pressed to go there, dragged to move with all their music and automation, stretched by their edge, named, looped, copied, joined, deleted and added | Sections following tempo changes | M |
| Group tracks, folding, a group's own level and effects | Group tracks (Live 12 manual, 18.3 "Group Tracks"; song `groups`, a track's `group`): Ctrl+G groups the chosen tracks (Ctrl+click to choose more) or groups, nested groups, Ctrl+Shift+G or the group's menu ungroups, Delete Group takes its tracks with it; in Arrange a group row with fold, name, mute and solo (half lit when something inside is soloed) and an overview of its tracks' clips; a Mixer strip with volume, pan, mute, solo and meter. The engine sums each group's tracks and inner groups through its effects, volume and pan into the group around it or Main; a group's mute and solo reach everything in it; stems export a file per group | Session group slots (launch and stop every clip in a scene's row), group effects and sends edited in the window (the file and engine take `fx`), Assign Track Colour in Session, group automation | L |
| Take lanes and comping | None | After audio | L |
| Follow playhead, zoom to fit, "Insert time" / "Delete time" | Zoom. Time commands (6.6) on the bars looped, in the ruler's menu and by key: Insert Silence (Ctrl+I), Delete Time (Ctrl+Shift+Delete) and Duplicate Time (Ctrl+Shift+D), on every track at once, clips cut at the edges, automation and locators moving with the time after; Duplicate Time moves the loop on to the copy; Cut Time (Ctrl+Shift+X) and Copy Time (Ctrl+Shift+C) keep what was in the bars (clips cut at the edges, each track's and Main's automation), and Paste Time (Ctrl+Shift+V) puts it in at the start of the playhead's bar, everything after moving later, the pasted bars picked (`music-time.ts`) | Follow (Next); a time selection apart from the loop; time commands in Session | S |

### Session

| Live does | Music today | Gap | Size |
| --- | --- | --- | --- |
| Launch modes (trigger, gate, toggle, repeat), launch quantize | Launch at the next bar | Modes and quantize per clip | M |
| Follow actions (play next, random, chance) | Scene Follow Actions (16.7: "You can also apply Follow Actions to scenes"; a scene's `sceneSettings[n].follow`, with a time of its own, never linked): Then (Next, Previous, First, Last, Any or Another scene, Play Again, Stop All, or a scene by name to jump to) after 1 to 16 bars, in the scene settings; asked for the bar before it is due, so the next scene lands on time. Clip Follow Actions (Live 12 manual, 16.7; a Session clip's `follow`): switched on in the Clip bar, with A and B (No Action, Stop, Play Again, Previous, Next, First, Last, Any, Other, Jump), Chance of A, and After (the clip's end, twice or four times round it, linked; or 1 or 2 beats, 1, 2 or 4 bars, unlinked); Jump's slot; a mark on the clip in Session. The engine fires them on their own beat (not held to the bar), within the clip's group of filled slots, the same way each time the song plays | Scene follow actions' Chance and B in the window (the format keeps them); Enable Follow Actions Globally; Create Follow Action Chain; legato clips keeping their place | M |
| Scene tempo and meter | Scene tempo and time signature (Live 12 manual, 7.2.1 "Editing Scene Tempo and Time Signature Values"; `song.sceneSettings`, by scene): hidden until shown from the Scenes header, as Live keeps them; each scene's tempo (30 to 300) and signature, dim until set, cleared with Return to Default; a scene with either has its launch button filled in and says them in its name; launching it gives the song its tempo and signature, and a scene with none leaves them | The Scene View panel (7.2.2); tempo past 300 BPM (Live goes to 999); the change landing on the launch's bar rather than at the click; tempo and signature in scene names (7.5) | S |
| Stop buttons, a mixer section under the grid | A stop on each playing track, Stop all, and each track's level, mute and solo beside its clips | Sends and pan in Session | S |
| Playing the whole song (no Live equivalent) | Six held pads and a two-way Move pad over everything heard (`perform.rs`), kept in the song as `main.moves` and played again in Arrange and in an export | | |
| Recording into Session slots, overdub | The armed (chosen) MIDI track's empty slots carry Clip Record buttons; a take records from its slot's launch with the computer keyboard, and its Launch button goes straight into loop playback, keeping the bars recorded made up to 1, 2, 4, 8 or 16 (Live 12 manual, 19.3.2 "Recording Into Session Slots"). Session Record records into the chosen or first empty slot of the armed track, or overdubs the clip it plays, notes landing where they were heard in the loop; pressed again, back to playback (19.3.3). Each take is one Undo (`music-session-record.ts`) | Start Recording on Scene Launch; Record Quantization (19.5) and the count-in (19.6) for Session takes | M |
| MIDI effects | Arpeggiator (30.1: 13 styles, synced rates, gate, hold, pattern offset, transpose distance and steps, repeats, retrigger off/note/beat, velocity decay to a target), Note Echo (33.3.5: synced or ms time, swing, Thru/Mute input, pitch per echo, velocity, feedback), Chord, Note Length (Note On mode), Pitch, Random, Scale and Velocity (Live 12 manual, 30.1 and 30.3 to 30.8; `midi-effects.ts`, `crates/mobius-audio/src/midifx.rs`, song `track.midiFx`): a chain before the instrument in the Device View, with switches, grips, Remove and Add MIDI effect, and in the Browser's MIDI Effects to drag or double-click onto a track. The engine plays a track's notes through them as the song loads (the notes as written stay, as with grooves; Random rolls the same each time round), and keys played through them (a chord sounds; a strum and a length need time, so not live), and an Arpeggiator plays held keys in its steps, Hold included, through the effects after it | Arpeggiator's free (ms) rate, Groove, transpose in scale degrees, live steps locked to the song's bars while it plays (they run from the first key), CC Control (30.2), Note Length's Note Off mode and Latch, Chord's Learn and Chance, Pitch's Step buttons, Scale's note matrix and Fold, Velocity's curve display and Rel. Vel., Use Current Scale, Note Echo's MPE echoes | L |
| Capture what was played without recording | Capture (Live 12 manual, 19.10 "Capturing MIDI"; `music-capture.ts`, Shift+F9): every note played on the chosen track, by the computer keys or a MIDI keyboard, is heard whether recording or not; Capture turns the last phrase (after a silence of more than a bar) into a clip of the first length that holds it (1, 2, 4, 8 or 16 bars). Played while the song plays, it lands where it was played; stopped, from its first note at the playhead's bar. In Session it goes into the chosen slot when empty, else the first empty one; in Arrange it replaces what it covers, as a take does | Tempo found from what was played into an empty song (Live does, 80 to 160 BPM); overdubbing into a playing clip | S |

### Notes and MIDI

| Live does | Music today | Gap | Size |
| --- | --- | --- | --- |
| A MIDI keyboard and controllers | Computer keyboard; a MIDI keyboard through the engine (midir), playing the chosen track and recording into it in Arrange and Session takes as the computer keys do, its wheel, pressure and slide too (see MPE); MIDI mapping (Live's MIDI Map Mode and Mappings browser): the MIDI Map panel (Ctrl+Alt+7) learns a control (a control change: channel and controller) for one of the chosen track's settings (Volume, Pan, sends, built-in effect settings, stack macros: the settings automation can reach), with Min and Max per mapping (swapped to turn it the other way), kept in the song as `midiMap` (`music-midimap.ts`) | Clicking a control on screen to map it; notes and Program Change as controls; takeover modes; Key mapping | S |
| Count-in and an arm button per track | No count-in, no arm | Both | S |
| Scale awareness everywhere: fold to scale, highlight, devices follow the key | Key and out-of-key shown; the notes editor folds to the notes' keys or to the song key's notes (Live 12 manual 10.3 Fold, 10.5.1 Fold to Scale; `music-fold.ts`), out-of-key notes still shown; Pitch, Random and Scale follow the song key (Use Current Scale): Scale takes its base and scale, Pitch and Random move notes in steps of it (`midifx.rs` `by_degrees`) | Arpeggiator and Chord following the key | S |
| Transform tools (arpeggiate, chop, strum, ornament, connect, recombine, quantize, humanize) | A Transform menu and panel: quantize (amount, ends), arpeggiate (seven orders, rate, gate, distance, steps), strum (spread, direction, tension), chop (steps or parts, gap), ornament (flams, grace notes from the scale), recombine (shuffle, rotate, mirror pitches, lengths or velocities), humanize (timing, velocity), fit to key, connect, reverse; settings kept between uses | Done | M |
| Generators (rhythm, seed, shape, stacks, Euclidean) | Generate panel (Live 12 manual, 11.1 "MIDI Tools", 11.3.1 Rhythm, 11.3.2 Seed, 11.3.3 Shape, 11.3.4 Stacks, 11.3.5 Euclidean; `music-generate.ts`), local with no model: Rhythm (steps, density, pattern, step length, split, shift, accent every/offset), Seed (pitch and length ranges, velocity range, voices, density, in key), Shape (six shapes: rise, fall, arch, valley, wave, saw, over a pitch range, rate, tie, density, jitter, in key), Stacks (chords on scale degrees: triads, sevenths, sus2, sus4, power, with inversion and octave), Euclidean (four voices of hits spread evenly, with rotation); writes over the clip or open Arrange clip as each setting moves, like Auto Apply, replacing only overlapping notes of the same pitch; Cancel puts them back; settings kept apart for drums and melodies; and Mobius writes parts from words | Generating from the time selection; a drawn Shape | S |
| Note probability, velocity range, chance | Per-note Chance (Live 12's note Chance; note `chance`, 0 to 1): a Chance slider beside Velocity for the picked notes, a dashed edge on a note that may not play, and Chance in a step's menu; the engine rolls it each time the note comes round, the same each render. Step Repeat (Live 13 beta release notes, Step Sequencer; note `repeat`, 2 to 8): a step plays that many times over its length, from its menu, shown on the step with its chance. Row lengths (Live 13 beta release notes, Step Sequencer; track `stepRows`, steps by pitch): End Row Here in a step's menu makes a row that many steps long, its first steps played again to the clip's end so rows drift against each other; steps past it are dimmer and say which step they repeat, and a step set in any pass is set in all of them; Play Row Through Clip ends it | Velocity range; Chance drawn in the velocity lane; Live 13's step rate and direction, per-step pitch and offset, the repeat's velocity ramp; row lengths kept per clip rather than per track; a fresh roll each time round Arrange's loop (it repeats the same roll now) | M |
| Multi-clip editing | Several tracks at once: up to 8 shown beside the one edited, a press on one edits it, Focus (N) greys the rest | Several audio clips at once; editing two tracks' notes in one gesture | S |
| MPE | Note expression (Live 12, Note Expression): each note's own `bend` (semitones), `slide` and `pressure` lines in the song, played by the engine on the synths and the wavetable (bend the oscillators' pitch, slide the filter two octaves either way, pressure the level from 30%); an Expression lane under the roll draws the picked note's lines. A MIDI keyboard's pitch wheel (2 semitones), pressure (channel or per key) and slide (controller 74) move the notes it holds as it plays them, and an MPE keyboard's (notes on two or more of channels 2 to 16) each note on its own channel, its wheel reaching 48 semitones and channel 1's bending them all (`midi.rs`, `engine.rs` `Expressing`); recording keeps them as the notes' lines (`music-played-expression.ts`) | Reading the keyboard's own MPE setup (its zones and bend range, RPN 0 and 6); expression on the modelled instruments, samplers and plug-ins; expression drawn on the notes in the roll; editing several notes' lines at once | M |
| Groove pool (swing, feel) | The Groove Pool (Live 12 manual, 14 "Using Grooves"; `song.grooves`, `song.grooveAmount`): grooves added from a library of swing on eighths and sixteenths, with Base, Quantize, Timing, Random and Velocity (14.1.1), and Global Amount up to 130%; a dimmed "Not used" for a groove no clip plays with. Each MIDI clip, in Session or Arrange, chooses its groove in the Clip bar (`clip.groove`); its notes play moved while they stay as written, and Commit writes them in and sets the groove to None (14.1.2). Extract Groove in a clip's menu makes a groove from its notes' timing and velocity (14.2.1). The engine moves the notes once when the song loads, so Random pushes each note the same way every time round | Grooves on audio clips (14: they work through warping); Live's groove files (.agr) and its own groove library; Global Amount in the control bar; the Hot-Swap button; dragging a clip to the pool | M |

### Instruments

| Live does | Music today | Gap | Size |
| --- | --- | --- | --- |
| Sample playback (one-shot, slicing, classic, grain) | Sampler track in the engine: Grain (after Live 12's Granulator III and Simpler's Texture idea; `sampler.rs`): the region read as a cloud of up to 32 Hann-windowed grains at a Position with Spray, Size, Density, Scan moving the head while a key is held and Spread across the stereo field, pitched by the key, shaped by the track's ADSR; Classic (polyphonic, the track's ADSR, optional loop) and One-Shot (monophonic, trigger or gate, fades), a region and a root note (Live 12 manual, 36.8 "Working with Samples"); Slicing (36.8.3; `sampler.rs`, `music-slices.ts`): the region cut at its hits (Sensitivity, up to 64 slices), at beat divisions at the song's tempo, or into equal parts, each slice played from its own note from MIDI 36 up, Mono, Poly or Thru, Trigger or Gate with fades, drawn over the sample with each slice's note; Notes in order adds a clip that plays the slices back as the sample went (Live's Slice to New MIDI Track) | Moving or adding a slice by hand; slices on Drum Rack pads; Beat slicing at the sample's own warped tempo | S |
| A drum rack: a pad per sample, its own chain on each pad | Synth kit with sixteen pads, General MIDI's drums 36 to 51 (kick, rim, two snares, clap, six toms, closed, pedal and open hats, crash and ride; `drum.rs`), four by four with the kick at the bottom left and keys 1-4, Q-R, A-F, Z-V playing them; the notes editor shows the six usual drums and any other pad played or given a sound (13.4 Fold); a pad can hold a sample, played at its own pitch with the pad's tune, level and pan (25.6.1 "Pad View"); or a Drum Synth (`ds.rs`, after Live 12's DS Kick, DS Snare, DS Clap, DS HH, DS Tom, DS Cymbal, DS FM and DS Clang, 33.1.1 to 33.1.8, with their controls); and a choke group of 16 per pad, a pad silencing the others in its group (25.6); and a chain of effects on each pad (25.6), shown after the kit as the chosen pad's, run before the track's and ringing on for eight seconds after the pad's last hit | Auditioning a pad or playing it live skips its own chain (only notes in clips go through it); automation of a pad's effects; other instruments on pads; more than one bank of sixteen | M |
| Wavetable, FM, granular, physical modelling synths | A subtractive voice; Analog (ours, `analog.rs`): two oscillators and a sub that drift note by note into a warm, driven filter of their own (`ladder.rs`), with glide and one note at a time; and String: a modelled string in the engine (`string.rs`), plucked, struck or bowed, with Decay, Damping, Position and Tone (after Live 12's Tension); and Mallet: a struck resonator (`mallet.rs`, modal synthesis), a marimba bar, free beam, membrane, plate, closed pipe or bell, with Decay, Material, Hardness and Position (after Live 12's Collision); and Electric: a modelled electric piano (`electric.rs`), a tine or reed struck by a hammer, its bell partials, tone bar and a nonlinear pickup, with Decay, Hardness, Bell and Drive (after Live 12's Electric); and Wavetable: a wavetable synth (`wavetable.rs`), two oscillators reading one of six built-in tables (Basic Shapes, Pulse Width, Hard Sync, Wave Fold, Harmonics, Formant) at a Position, with Level, Transpose and Detune each, a sub oscillator, unison of up to 8 voices with Spread, FM, a low-pass filter the envelope can open, an ADSR, and an LFO and envelope moving both positions (after Live 12's Wavetable, ableton.com/en/packs/wavetable); a dropped sample becomes the track's own table (`userTable`, table `user`: one cycle from each of 16 places along it, its pitch found by autocorrelation, a frame's length as it is where it has none); and FM: four sine operators (`fm.rs`), each with a ratio, level and its own envelope, wired by one of eight algorithms drawn in its panel, operator 4's feedback, and a low-pass filter automation and modulators reach, with six presets (after Live 12's Operator) | Collision's second resonator and noise exciter, Electric's damper and pickup controls, Wavetable's two filters and modulation matrix, FM's other waveforms, fixed-frequency operators, its LFO and pitch envelope | L each |
| Instrument racks with macros | In the engine: a track's `stack: { chains: [{ instrument, sound?, keys?: { low, high }, velocities?: { low, high }, volume?, pan?, muted? }] }`, up to 16 chains, each playing the notes in its key and velocity zones in place of the track's instrument, in songs and from a keyboard, edited in the Device View (Stack instruments on a synth track: each chain's instrument, key and velocity zones, volume, pan, mute) | Zone fades; macros on an instrument stack; sampler and drum chains | M |
| Effect racks and macros (Live 12 manual, 25) | Stacks of effects (song `fx` `kind: "stack"`): up to 16 chains side by side with volume, pan and mute, and up to 16 macros, each mapped to settings in the chains between two ends. The engine plays them and automation reaches each macro. In the window: macros as knobs with Map menus and a mappings list (From, To, Invert Range, Unmap; 25.7.1); Show fewer or more macros, 1 to 16 (25.7); Rename a macro; Rand moves every mapped macro not excluded from it (25.7.2); Macro Variations (25.7.3): New, Launch, Overwrite, Rename, Duplicate and Delete, with macros that can be excluded from variations; Ctrl+G on a device's title groups it into a stack of its own and Ctrl+Shift+G ungroups a stack of one chain, leaving each setting where its macro had put it (25.2) | Map Mode by clicking a setting; grouping several chosen devices at once; macro colours; Drum Racks as stacks; stack presets in the Browser | M |

### Effects and modulation

| Live does | Music today | Gap | Size |
| --- | --- | --- | --- |
| About 40 audio effects | 18 built-in in the engine (EQ, compressor, delay, reverb, gate, limiter, saturator, auto filter, chorus, phaser, stack, Beat Repeat, Auto Pan-Tremolo, Drum Buss, Echo, Pump, Beat Shaper, Talk Box), plus Workbench; Beat Shaper (ours, `shaper.rs`) moves volume, filter, pan, width, drive and time along curves drawn over the beat, on all of the sound or one band; Pump (ours, `pump.rs`) ducks on the song's beat or on another track's kicks, heard before its fader (Live's Pre FX tap, Routing and I/O); Talk Box (ours, `talk.rs`) moves a mouth's resonances between two vowels, or says what another track says over 22 bands, as Live's Vocoder does with an external modulator; Echo as Live 12's (29.14, `echo.rs`): Stereo, Ping Pong or Mid/Side, synced times as note values (straight, dotted, triplet) or ms, offsets, Link, Input with drive, Feedback with invert, HP/LP with resonance, an LFO (six waves, Hz or synced, phase) or the input's envelope moving the times (x4) and filter, Gate, Ducking, Noise and Wobble with Morph, Repitch, Reverb pre/post/in the feedback with Decay, Stereo width, Output and Dry/Wet (no tunnel display or eight-second auto-off yet); Drum Buss as Live 12's (29.12, `buss.rs`) with Trim, Comp, Soft/Medium/Hard drive, Crunch, Damp, Transients, Boom, Freq, Force To Note, Decay, Output and Dry/Wet, in the window too (no Bass Meter or Boom Audition yet); the chorus as Live 12's Chorus-Ensemble (29.8) in Chorus, Ensemble (`ensemble.rs`) and Vibrato `mode`, with `highpass` (Hz), `feedback` (0..0.95) and `invert`; the window has all but Auto Pan-Tremolo, Chorus-Ensemble with its Chorus/Vibrato modes, Feedback, Invert feedback and the high-pass (switch and frequency), Feedback and Dry/Wet resting in Vibrato as Live's do. Beat Repeat (29.5 "Beat Repeat"): `{ kind: "beatrepeat", interval, offset, gate, grid (sixteenths), chance, decay (0..1), volume (dB), mix: "mix" \| "insert" \| "gate" }`, on the song's beat; chance, decay and volume automate; in the window, Interval and Grid as note values and Mix, Insert or Gate. Auto Pan-Tremolo (29.3 "Auto Pan-Tremolo"): `{ kind: "autopan", mode: "panning" \| "tremolo", wave: "sine" \| "triangle" \| "sharktooth" \| "sawup" \| "sawdown" \| "square" \| "random" \| "wander" \| "sh", amount (0..1), rate (Hz) or sync (a cycle in sixteenths) with offset (degrees), phase (degrees, 180 by default) or spin (0..1), shape (-1..1), invert, harmonic, vintage }`; amount, rate and shape automate ; Auto Filter with a Clean and a Warm circuit and Drive (`ladder.rs`; Live 12's Auto Filter has five circuits) | Auto Pan-Tremolo in the window; Auto Pan-Tremolo's Attack Time and Dynamic Frequency Modulation; Chorus-Ensemble's width and warmth; the vocoder's noise and pitch-tracked carriers; Beat Repeat's variation, pitch and filter; flanger, multiband, utility, shifter | M each |
| Sidechain on compressor and gate | Compressor and gate: in the engine, an effect's `sidechain: { track, gain?, mix? }` (dB, 0..1) keys it by that track after its volume and effects, or before them with `pre` (Live's Pre FX); `sidechain.eq: { type, freq, q?, gain?, on? }` has only that band trigger it, with or without a track | Sidechain input and EQ in the window | M |
| LFO, envelope follower, shaper on any parameter | LFOs inside Workbench devices; in the engine, a track's `mods` (LFO, shaper and envelope follower) on its volume, pan, sends, effect settings and its instrument's own filter (`synth:cutoff`, `synth:resonance` on the synths and the wavetable, gliding across each block); a shaper draws one round as `points: [{ beat (0..1), value (-1..1), curve? }]`, up to 64, going round from the last to the first | Modulators on any setting | L |
| Automation of every parameter, clip envelopes | In the engine: Arrangement automation of volume, pan, sends, Main, effect settings and the instrument's filter cutoff and resonance (curves, overrides; a hand on the filter overrides it), with several lines a track (25.5), Draw Mode in steps or freehand (25.5.1), bends by Alt-drag (25.5.2), ready shapes (25.5.5), copying stretches (25.5.6), simplifying what is drawn or recorded (25.5.4) and recording the knobs moved as it plays (25.1); clip envelopes of volume, pan, sends, effect settings (`fx:<effect id>:<setting>`, the setting itself while the clip plays, over its automation) and an audio clip's transposition (`transpose`, added to its own transpose, 27.2.2); unlinked envelopes (`unlinked: { <name>: { start, end } }`, each round its own loop from the clip's start). The window draws an audio clip's envelopes under its waveform, Transposition among them | Unlinking an audio clip's envelope in the window | M |
| Effect racks, parallel chains, macros | In the engine: an effect `{ kind: "stack", chains: [{ fx, volume?, pan?, muted? }], macros: [{ value, maps: [{ target: "fx:<id>:<setting>", min, max }] }] }`, up to 16 chains and macros, automated as `fx:<stack id>:macro<N>`; no stack in a stack | The window | M |

### Mixing

| Live does | Music today | Gap | Size |
| --- | --- | --- | --- |
| Meters on every track and the master | None | `LevelMeter` in the library (have) | S to M |
| Master track with its own effects | The engine plays `main` (effects, then level; 0.8 when unset) | Main in the format and the Mixer | M (format) |
| Return tracks and sends | The engine plays `returns` (up to 12) and each track's post-fader `sends` | Returns and sends in the format and the Mixer | M (format) |
| A mixer view | The Mixer panel, apart from the Clip and Devices panel so both show at once (Live 12 manual, 18.1) | A mixer section under Session's grid | M (library `Mixer` exists) |
| Freeze and flatten | Freeze in the engine: a track's instrument, clips and effects rendered to Samples/Processed/Freeze and played in their place in Arrange, and each Session clip two times round (`<track> Freeze Clip <n>.wav`, kept as `frozen.slots` by slot) played in its place in Session, its volume, pan and sends still live (Live 12 manual, 38.1.4 "Track Freeze") | The window's Freeze/Unfreeze keeping `frozen.slots`; flatten | S |
| Latency compensation, track delay | Not needed yet | Comes with the engine | — |

### Audio

| Live does | Music today | Gap | Size |
| --- | --- | --- | --- |
| Audio tracks and clips | The engine plays audio clips in Arrange and Session from WAV files in the song's folder, with a 4 ms declick fade | The window: audio tracks, clips and their waveforms | XL |
| Recording audio from an input | The engine records every armed audio track's input while the song plays, each to its own `Samples/Recorded/<track> <n>.wav` (32-bit float), taking off the round-trip latency. Ctrl+click on Arm arms several tracks at once; a plain click arms one alone (Live's Exclusive Arm). Each track records the first two channels of the input or any one channel on both sides, chosen in its Audio From menu (Live 12, 19.1; the input's first eight channels are kept), or Resampling: what Main plays, recorded as it is made, with no input open and no latency to take off (`engine.rs` `RESAMPLE`; the track hears no input, so nothing feeds back). Armed tracks hear their inputs through their effects (Auto monitoring, 19.2): while the song plays, the input goes into its track as its clips do, through its volume, effects, pan, sends and group; stopped, through a copy of its effects, then its volume, pan and Main's level. Keys played on the chosen MIDI track are heard through its effects the same way. Each audio track's Monitor (its menu, or Audio From): Auto as above; In hears its input armed or not, in place of its clips (`render.rs` `input_only`); Off never hears it, though an armed one still records; the header shows In or Off | A plug-in instrument's keys while stopped are heard without the track's effects | XL (engine) |
| Take lanes and comping | Each pass recorded in Arrange, audio or MIDI, is kept as a take lane under its track ("Take 1", "Take 2", ...; `music-takes.ts`); the lanes show from the second take, or by Show Take Lanes (Ctrl+Alt+U), and Add Take Lane (Shift+Alt+T) makes an empty one. Dragging across a take (to the beat, Alt to a sixteenth) puts that stretch in the main lane, the one that plays; a click uses a whole clip; a take can be heard alone in place of the main lane; Alt+Up and Alt+Down on a comped stretch play the take above or below there; take lanes move with Insert Silence, Delete Time and Duplicate Time. Audio recorded with the loop on is cut into its passes (`loopPasses`), one take lane each, the latest on top in the main lane; MIDI recorded with the loop on keeps a take lane per pass, the main lane adding every pass's notes | Crossfades at comp edges for audio; Draw Mode comping by single clicks | M |
| Warping: stretch to tempo, warp markers, modes | The engine warps clips by the file's tempo or its warp markers: Re-Pitch like a turntable, Beats, Tones and Texture keeping pitch with a granular stretcher (Beats on a sixteenth-note grid, Tones short grains, Texture long ones), Complex and Complex Pro with a phase vocoder for full mixes (`vocoder.rs`: phase carried on per frequency, peaks locking the bins around them, stereo kept about the sum; 2048 and 4096-sample frames), transposed by the clip's own transpose in semitones and cents (8.4.7). The window opens an Arrange audio clip in Detail with its Warp switch, warp mode, Gain and Pitch (semitones and cents, off unless warped in a mode that keeps pitch, 9.3.4). A warped clip's warp markers sit in a strip over its waveform (9.2): double-click pins the moment playing there (the first also pins the start), drag or arrow keys move it to another beat, stretching the sound either side, Delete takes it out; the waveform in Detail and Arrange is drawn warped | Auto-placed markers at transients; Beats' transient detection, Texture's Flux, Complex Pro's Formants and Envelope | L |
| Stem separation, audio to MIDI (Live 12 manual, ch. 13 and ch. 22) | Separate Stems to New Audio Tracks in an Arrange audio clip's menu: Vocals, Drums, Bass and Others, each chosen or not, split on this computer's processor by Demucs v4 (Meta, MIT) through demucs.cpp in the sound add-on (a one-time download of about 85 MB), kept in Samples/Processed/Stems, each on a new audio track in a group in the source's colour, the source clip muted (22.2). Convert Harmony to New MIDI Track (chords, on a piano) and Convert Melody to New MIDI Track (one line, on a lead) in an Arrange audio clip's menu: Spotify's Basic Pitch model (Apache-2.0) runs inside Mobius on the CPU through `tract` (`mobius_audio::transcribe`), quiet overtones of louder notes left out, the melody the loudest note wherever notes sound together. The pitch editor's Play on does the same for a sung line | High Quality mode (fine-tuned Demucs); Separate Stems for Time Selection; stems from Session clips; Convert Drums; Slice to New MIDI Track; the conversions in Session clips | L |
| Change Voice (no Live equivalent; voice-designer.md) | Change Voice… in an Arrange audio clip's menu: the clip's take sung again in the voice of another of the song's audio clips, by SoulX-Singer's voice conversion (Soul-AILab, Apache-2.0) through audio.cpp (ShugoAI, Apache-2.0) in the voice add-on (a one-time download of the program and a 1.6 GB model; a graphics card through Vulkan, or the processor, slowly), moved into that voice's range or by a set number of semitones, kept in Samples/Processed/Voice on a new track under the source, the source clip muted, with the design's warning each time | Change Voice in Session clips; a saved voice from the Voices folder as the voice | M |
| Sing (no Live equivalent; voice-designer.md) | Sing… in an Arrange MIDI clip's menu: the clip's notes as it plays them (round its loop; the top note of a chord) sung to typed lyrics, one word a note, a dash holding the word before, by SoulX-Singer's score mode through audio.cpp in the voice add-on (its own 1.2 GB model, plus CMUdict, BSD-2-Clause, for how words are said and SoulX-Singer's English example singer, Apache-2.0, all set up on first use). Sung by the example singer; by any voice Mobius speaks in, a person's own included (singer.rs: the voice says a line, which the model then sings from; a part out of its reach moves by whole octaves); or moved into the voice of another of the song's audio clips by Change Voice; Try Another sings it a different way. Kept in Samples/Processed/Sing on a new audio track under the clip, the clip muted. A word can be written on each note in the notes editor (the picked note's Word field, Tab on to the next note), shown on the note and kept in the song; Sing starts from those words. A sung clip's track opens on its Singer card: another singer or other words sing the whole part again, chosen words can be tried again or sung along a drawn line with every try kept to choose from (as comping does with take lanes), and New Singer makes one from words, a recording or a blend | Keep or Discard; Session clips; languages other than English | M |
| Export stems, MP3 and FLAC | WAV of the whole song; stems in the engine: each heard track, return and Main post-fader, the same length, silent tracks left out (Live 12 manual, 5.1.3.1 "Selection Options"); either as 32-bit float WAV, 24 or 16-bit WAV, or 24 or 16-bit FLAC (`mobius_audio::export`, FLAC through `flacenc`, Apache-2.0), dithered once with TPDF noise on the way down, or Ogg Vorbis as a loop or one short sound for a game (`mobius_audio::game`, `vorbis-enc`, BSD-3-Clause), or MP3 at 320 kbps constant bitrate as Live makes it, or 192 kbps (`mobius_audio::mp3`, ported from acestep.cpp's MIT encoder), the choice kept in the Export menu | MP3 at other bitrates or variable bitrate; "Include Return and Main Effects" | S |

### Browser and workflow

| Live does | Music today | Gap | Size |
| --- | --- | --- | --- |
| A browser for sounds, samples, devices, clips and places, with tags, preview and similar-sound search | Five sounds in the sidebar | The Library panel, below | L |
| Hot-swap a device or sample in place | Swap instrument from a menu | Swap from the Library | S |
| Keyboard navigation of every part of the window | Partial | Kept with each round | — |
| Info view (what the pointer is over) | Key-hint bar (Next, shell) | Shell | — |
| Undo history, saved sets, templates | Undo; songs are files; five built-in templates, and Save Song as Template (Export menu) keeps your own on this computer, offered to an empty song (right-click to delete) | Templates in the Browser; a default template for new songs | S |

### The Library panel (moved up: right after the layout round)

Modelled on [the Live 12 Browser](https://help.ableton.com/hc/en-us/articles/12927340213660-The-Live-12-Browser),
which Andrew pointed to on 21 November. It is the left panel of the new layout, so it comes straight after the layout
round rather than in phase 6.

How Live lays it out, and what Music takes from it:

- **Sidebar, top to bottom.** Collections (up to seven colour tags), then Library categories (All, Sounds, Drums,
  Instruments, Audio Effects, MIDI Effects, Samples, Clips), then Places (folders). Music's Places are workspace
  folders, and songs are a Place too, so the Songs list moves in here.
- **Results.** Results list next to or under the sidebar, sorted by name, with a search field that filters within the
  chosen category. Back and forward step through where you have been.
- **Filters.** A filter bar of tag groups (for a sound: Bass, Keys, Pad, Lead, Drums; character: Warm, Bright, Dark,
  Short, Long). Filters combine with the category and the search. Saving a view (search, category and filters) makes
  it a label in the sidebar.
- **Preview.** A Preview toggle (auto-preview): with it on, Up and Down audition each result; Shift+Enter or Right
  previews one without it. Previews start on the next bar and loop while the song plays. Raw plays a sample at its own
  tempo, unlooped. Preview volume is its own knob.
- **Collections.** Keys 1 to 7 put the chosen item in a colour, 0 clears; an item can hold several colours.
- **Filters.** Ctrl-click picks several tags in a group; the results bar counts active filters and has Clear. `#tag`
  in the search field searches tags; several words must all match.
- **Similar sounds.** "Show similar files" (a row icon, the context menu, or Ctrl+Shift+F) fills the search with the
  file and sorts results most similar first.
- **Hot-swap.** Q, or the swap button in a device's title, links the device to the browser on its own kind and folder;
  Up and Down pick, Enter or double-click loads, Q or Esc leaves.
- **Use.** Drag onto a track, or below the last track to make a new one; a preset dropped on a device replaces it.
  Double-click adds to the chosen track, or makes a track when none is chosen.
- **Make (only Mobius).** A Make place makes sounds from words on this computer (`MusicMake.tsx`,
  `crates/mobius-host/src/apps/music/sound_make.rs`; plan in `docs/design/sample-generation.md`). You set the words, a length up to
  30 s, 1 to 4 takes and a seed. A sound server (openmoss's `moss-tts-server` with MOSS-SoundEffect v2.0, Apache-2.0)
  makes each take, and it is saved in the song's `Samples/Made` with its words and seed beside it. A take is used like
  any of the song's samples. Until Mobius's own add-on runs the server, the address is set in the place itself.
- **Keys.** Ctrl+F goes to All and the search field; Down moves into results; Esc clears search and tags; Ctrl+[ and
  Ctrl+] go back and forward.
- **Clips (built).** Mobius's own starter clips (`music-clips.ts`) are listed under Clips: beats, bass lines, chord
  progressions, arpeggios and hooks. Every clip except a beat is written in scale steps and made in the song's key when
  it is used, so a progression keeps its shape in any key. The preview plays its first bar. Enter, a double-click or a
  drag puts it after the chosen track's last clip, in whole bars of the song's signature. A track of the other kind (a
  beat on a melodic track, notes on drums or audio) gets a new track with the clip's instrument and Library sound
  instead. Not yet: dropping a clip into a Session slot or at a point in time, and your own clips saved to the Library.
- **Templates (built).** Music's first page (`MusicStart.tsx`, with no song open, or Start from a groove in the Music
  menu) plays each one as you rest on it, drawn as rings of its own notes, with a hummed tune, the keys, a sound file or
  an empty song beside them. An empty song offers the same five (`music-templates.ts`): Live band, Late night beat,
  Club, French house and Slow and wide. Each one is built from the starter clips and presets in the song's own key and signature, at its own
  tempo. It fills eight bars with its parts going round, with a few effects, as one Undo. Save Song as Template (in
  the Export menu, after Live 12's Save Live Set As Template) keeps the song on this computer under its name, less what
  plays from files (audio clips, frozen renders, take lanes, samples), and an empty song offers it under "Or one of
  yours", as it was saved. All are within 2 LUFS of each other. Not yet: a default template for new songs.

**Shipped in the first cut:**
- The Browser is one panel in the left dock (Ctrl+Alt+B), as in Live 12 ([Working with the Browser](https://www.ableton.com/en/live-manual/12/working-with-the-browser/)): search on top, then the sidebar (Collections, Library, Places) beside the results, and the preview strip with Similar sounds at the foot. Songs is a Place there, holding the songs list (the panel look, docs/design/guide.md); the place the person picks is remembered. Similar sounds lists the same kind with the same tags.
- The panel holds categories (All, Sounds, Drums, Instruments, Audio Effects) and seven collections. They sit in a
  select, since the dock is under 440 px.
- All-words and `#tag` search, and the tag filters.
- Seventeen built-in sounds and kits, plus the five instruments and four effects.
- Collections with 1 to 7 and 0, shown as up to three dots per row. Esc clears the search and tags.
- Preview on choosing, plus Up and Down while Preview is on. Shift+Enter or Right previews a row. The preview strip has
  a volume control.
- Enter or a double-click puts a sound on the chosen track when the kinds match, else on a new track, and adds an
  effect to the chosen track.
- Drag (Live 12 manual, 23.2 "Using Devices", 18.2 "Audio and MIDI Tracks"): a result dragged onto a track's title,
  its Session column or its Device View adds an effect to the end of its chain or puts the instrument or sound on it;
  dropped after the tracks (under Arrange's, or beside Session's) it makes a new track, an audio track for an effect.
  A device dragged by its title from the Device View onto another track moves there with its automation, or with Ctrl
  is copied (Ctrl as for clips; the manual names no key for this); after the tracks it gets a track of its own.
- Device View (Live 12 manual, 23.1, 23.2, 23.2.4, 25.3; `MusicDeviceOverview.tsx`, `ui/Devices.tsx`): every device
  is the panel's height on a darker ground, a device with more than fits scrolls inside itself. An overview above lists
  the track's devices as chips in signal order (MIDI effects, instrument, effects, modulators; dimmed when off), a chip
  bringing its device into view and choosing its title, with Fold all and Show all. A double-click on a title folds it
  (Enter on a chosen title too), Delete or Backspace on a chosen title removes the device, and the instrument is named
  for what plays (Lead, Piano...) with a hot-swap button beside it to swap in another. Meters between devices show the
  level out of the instrument and each effect while playing; each effect keeps A and B states (23.2.2; its letter or P
  switches, Copy in its presets); every effect and instrument has factory presets and saves your own (`music-presets.ts`,
  kept on this computer); Ctrl+C, Ctrl+X, Ctrl+V and Ctrl+D on a chosen effect's title copy, cut, paste after it and
  duplicate, and a copied device pastes onto another track from Add effect. A knob or cell that automation moves has a
  red ring (grey once a hand overrides it), one a modulator moves a blue ring, one a stack's macro moves a green one
  (Live's automation LED and modulation ring); a line under the devices names the setting under the pointer or focus,
  says what it does (`music-help.ts`) and what moves it, as Live's Info View (`ui/InfoCorner.tsx`). Not yet: presets of MIDI effects, a preset
  shown by name in the head, copying the instrument or MIDI effects, Paste carrying automation.

**Still to come from the plan below:** dropping a device between two others in a chain, Q from the Devices tab, Ctrl+[ and Ctrl+], workspace folders as
Places, Clips, and the side-by-side layout when the dock is wide.

**First cut as planned:**
- The panel in the left slot with search, categories (Sounds, Drums, Instruments, Audio Effects, Clips), Places
  (Songs and workspace folders) and Collections.
- Tag filters from built-in tags on Music's sounds and devices.
- Preview on choosing, with the Preview toggle on by default, starting on the next bar while the song plays.
- Collections with 1 to 7 and 0, and `#tag` and all-words search.
- Hot-swap with Q from the Devices tab, Enter or double-click from results, and drag onto a track or below the last
  one. Ctrl+F, Esc, and Ctrl+[ and Ctrl+].
- Layout (Design): the sidebar and the results side by side with a divider; under about 440 px the sidebar folds
  into a select above the search. A row shows up to three collection colours. The preview strip sits at the panel's
  foot: the Preview toggle, the chosen item's waveform to scrub, Raw, and a small volume knob (which moves to the
  master strip once that exists).
- Shared pieces from the library: tag chips are the existing `Chip` with `aria-pressed`; `FilterBar` (groups,
  Ctrl-click, the results bar with Clear, no per-tag counts) and `PreviewStrip` come from Design.

**Later:**
- Samples and Raw preview, once audio clips play (phase 3).
- Similar-sound search, from the same tags first and from analysis once the engine reads audio.
- Saved views as labels, a tag editor, and auto-tags on the user's own samples.
- MIDI Effects: Chord, Note Length, Pitch, Random, Scale and Velocity (30.3 to 30.8).

Sources: [The Live 12 Browser (help)](https://help.ableton.com/hc/en-us/articles/12927340213660-The-Live-12-Browser),
[Live 12 manual, 4. Working with the Browser](https://www.ableton.com/en/live-manual/12/working-with-the-browser/),
[3. Live Concepts](https://www.ableton.com/en/live-manual/12/live-concepts/) (sound similarity),
[23. Working with Instruments and Effects](https://www.ableton.com/en/live-manual/12/working-with-instruments-and-effects/) (hot-swap).
Copied: the sidebar's order, preview keys, collections keys, hot-swap. Adapted: Places are workspace folders, and
Songs are a Place. Skipped: Packs, Cloud, Push, Splice, Max for Live, plug-ins and Cue outputs.

**How this plan is checked against Live.** Each row's round reads the matching chapter of the
[Live 12 manual](https://www.ableton.com/en/live-manual/12/) and the help articles for it first. The pull request says
what Live does, which pages were read, and what Music copies, adapts or skips, and the row gets a sources line here.

### Not for Mobius (for now)

- Max for Live. Workbench devices are Music's answer: devices as files that Mobius can draft, and that can be edited in the Workbench itself (add parts, cable them, rename them, set them, choose which settings show as knobs on the track; a built-in effect is edited as a copy). Notes devices do the same for MIDI effects: transpose, velocity, length, later, echo, chance, keep, scale, random and a wave, wired in the Workbench. Control devices do it for modulators: cycles, steps, drifts and the track's level, shaped and mapped to up to eight settings at once. Instrument devices do it for instruments: oscillators with FM, noise, envelopes and LFOs, through filters, gain, drive and mix, run once per note.
- VST3, AU and CLAP plug-ins: planned in `docs/design/plugins.md` (CLAP first through clack-host, each plug-in in a process of its own). CLAP effects and instruments, delay compensation and the plug-in's own window (Open window on its device; a knob turned there moves the device's knob and is kept in the song) are done. VST3 effects and instruments are found, run and kept in the song like CLAP ones, with their own windows on Windows; every plug-in is told the song's tempo, beat, time signature and whether it plays. AU is next.
- Ableton Link, CV and hardware sync. Possible with the native engine; later, as they are rare for people new to Music.
- Push-style hardware integration. Generic MIDI mapping covers the common case.

## Shaping Music

There are two choices to make before the large work starts. The first is the one Andrew needs to decide.

### 1. Where the sound is made: a native engine (decided)

Andrew chose this on 21 November: **the native engine comes first.** Sound moves out of the window and into the Mobius
host, written in Rust. The window becomes the UI only.

- **Audio out and in** through cpal: WASAPI on Windows (shared mode, and exclusive mode for low latency), with ASIO
  later. There is a real audio thread with no allocation and no locks on it, and the UI talks to it through a
  lock-free queue.
- **MIDI in** through midir, so a keyboard reaches the audio thread without passing through the window.
- **The graph**: tracks, then devices, then returns, then the master, with sample-accurate scheduling, offline render
  for export and freeze, and meters sent back to the UI about 30 times a second.
- **The song file stays the contract.** The engine reads the same `song.json` the window shows, so Mobius, the UI and
  the engine never disagree about a song.
- **First milestone: it plays what Music plays today (done, 22 November).** The engine plays every built-in
  instrument and effect and sounds like the Web Audio version did. Rendered both ways, the test song was 0.23 dB apart
  on average every 100 ms (piano 0.00, the pad's reverb 0.35, drums about 1 dB from their noise), and Library previews
  and export matched on Andrew's PC. With no sound output the engine plays silently, so `studio-audio.ts` is retired:
  all of Music's sound comes from the engine.
- **Plug-ins** (VST3 or CLAP) become possible later. They stay out of scope until the engine is stable.

**What Live's manual says the engine should do**, and where Mobius's engine stands
([Audio Fact Sheet](https://www.ableton.com/en/manual/audio-fact-sheet/),
[MIDI Fact Sheet](https://www.ableton.com/en/live-manual/12/midi-fact-sheet/),
[Mixing](https://www.ableton.com/en/live-manual/12/mixing/),
[How to reduce latency](https://help.ableton.com/hc/en-us/articles/209072289-How-to-reduce-latency)):

| Live | Mobius's engine |
| --- | --- |
| 32-bit float inside; a track can go over 0 dB without clipping, only the main output and export clip | The same: float all the way, clipped only by the output |
| Volume automation is applied every sample | The same for every track's volume, pan and sends and for Main's volume, curves included (phase 4); the Session view plays none |
| Export matches playback when nothing non-neutral is applied; render at 32 bits, dither once at the end | Playback and export are the same code; export renders at 32-bit float and dithers once at the end when written as 16 or 24-bit |
| Constant-power pan: 0 dB in the middle, +3 dB hard to one side | The same: constant power, 0 dB in the middle and +3 dB hard over (22 November); a stereo sound's pan keeps each side to its own channel, as a balance, for tracks, returns and stack chains (23 November) |
| A device's Dry/Wet: all dry at 0%, all wet at 100% | The same for delay, reverb and Workbench mix parts (23 November; before, the dry was only halved at 100%) |
| Devices' delays are compensated automatically | Every device today has no delay (the reverb is zero-latency), so nothing to compensate yet; needed with plug-ins or lookahead |
| MIDI in: latency is preferred to jitter, using the driver's timestamps | The plan for MIDI in: place each event by its timestamp a buffer late, never as soon as it comes |
| Clip start and end get a declick fade of up to 4 ms | Done for Arrange's audio clips |
| Latency is set by the buffer; smaller costs CPU | The engine reports its latency; a buffer-size setting comes with recording |

The engine is core work, so the Builder builds it in `crates/`. The Apps lead does the Music UI, the song format and
the note tools, and keeps that work moving while the engine is built.

### 2. How the window is laid out

This follows the new layout, checked with the Design lead against [panel layouts](../design/panel-layouts.md). Each app
owns its panels, and Mobius stays docked on the right.

- **Left: Library.** One panel. Songs come first, then Sounds, Samples (from the workspace), Devices, Clips and
  Places, with search, tags and preview. It folds away under 1200 px wide while Mobius is docked.
- **Centre: Session or Arrange.** Tab switches between them, but only while the focus is on the grid or the timeline
  (elsewhere Tab still moves the focus). Alt+1 and Alt+2 always switch. In Session, a mixer strip under the grid is
  part of the content.
- **Bottom: Detail** has two tabs. **Clip** shows the notes of a MIDI clip or the waveform (with warp markers) of an
  audio clip. **Devices** shows the chain. Shift+Tab switches between them. **Mixer** is a panel of its own (Live 12
  manual, 18.1: the mixer is a section of the views, apart from the Clip and Device Views), so it shows beside the
  Clip or Devices panel rather than as a tab behind it, with its own key (Ctrl+Alt+M). Ctrl+Alt+3 and Ctrl+Alt+4 open
  the Clip and Device Views (23.1).
- **Foot: the info bar** (`infoBar: true`). It shows key hints, and what a control does while the pointer is over it.
- **Top bar.** The tools start right after the title, in this order: the Session/Arrange switch, play, stop and
  record, tempo with tap, and metre. When the bar is narrow, count-in, follow, loop and the metronome fold into ⋯
  first. The transport and tempo never fold.

### 3. The song file, version 2

Both the engine and the UI read this, so it is settled before either builds on it. Version 1 files keep opening: they
are read as version 2 on load, and saved as version 2 when next changed.

```ts
interface Song {
  version: 2; tempo: number; key: string; bars: number;
  signature?: [number, number];            // the time signature, [beats, unit]; none is 4/4. Beats everywhere are quarter notes
  meter?: [number, number];                 // [4, 4] when absent
  changes?: { beat: number; tempo?: number; meter?: [number, number] }[];   // along the song
  tracks: Track[];
  returns?: Return[];                       // shared effects that tracks send to
  main?: { volume: number; fx?: Effect[]; auto?: Record<string, AutoPoint[]>; autoOff?: string[] };   // the Main track (Live's name for the master); auto "volume"
  metronome?: { volume: number };          // 0..1, the metronome's own level apart from Main (0.8 if left out)
  scenes?: string[];
  locators?: { beat: number; name: string }[];   // Live 12's locators, in time order; a locator with no name is numbered
}
interface Track {
  id: string; name: string; instrument: Instrument; color: TrackColour;
  volume: number; pan: number; muted: boolean; solo: boolean; armed?: boolean;
  sound?: Sound; kit?: KitSound; pads?: Record<number, DrumPad>; fx?: Effect[]; instrumentOn?: false;
  kind?: "audio" | "sampler";              // none: notes on its instrument
  frozen?: { file: string };                // frozen: this file plays in Arrange in place of its notes, clips and effects
  sampler?: SamplerSound;                   // kind "sampler": its notes play this; pads may hold one as `sample`
  string?: { exciter: "pluck" | "hammer" | "bow"; decay: number; damping: number; position: number; tone: number };   // instrument "string"
  mallet?: { resonator: "marimba" | "beam" | "membrane" | "plate" | "pipe" | "bell"; decay: number; material: number; hardness: number; position: number };   // instrument "mallet"
  electric?: { fork: "tine" | "reed"; decay: number; hardness: number; bell: number; drive: number };   // instrument "electric"
  userTable?: { file: string };            // instrument "wavetable": a sample cut into its own table, read by an oscillator on table "user"
  sends?: Record<string, number>;           // return id -> level 0..1
  clips: ArrangeClip[];                     // Arrange, in time order, never overlapping
  slots?: (Clip | null)[];                  // Session, one per scene
  auto?: Record<string, AutoPoint[]>;       // "volume", "pan", "send:<return id>", "fx:<id>:<setting>" -> points in song beats
                                            // fx: a built-in effect's settings by their JSON names (eq low..highFreq, delay time/feedback/mix,
                                            // compressor makeup, reverb mix); a Workbench device's "<part id>.<setting>"; moved every 128 samples.
                                            // Not movable while playing: a reverb's size and damp, a compressor's threshold, ratio, attack and release.
  mods?: { kind: "lfo" | "follow"; target: string; amount: number;   // target named as auto is; amount in its units,
           rate?: number; sync?: number; shape?: "sine" | "triangle" | "square" | "saw" | "ramp"; phase?: number;  // LFO: Hz, or beats a round
           attack?: number; release?: number; on?: false }[];   // follow: seconds; moves around the automated or set value
  autoOff?: string[];                       // overridden: moving an automated control adds its name, Re-Enable Automation clears it (25.4)
}
interface AutoPoint {
  beat: number; value: number;              // volume and sends 0..1, pan -1..1; flat before the first point and after the last
  curve?: number;                           // -1..1, how the segment to the next point bends (25.5.2); 0 or absent straight
}
interface SamplerSound {                    // a sampler track's sound, or a drum pad's `sample`
  file: string;                             // relative to the song's folder
  mode?: "classic" | "oneshot" | "slicing" | "grain"; root?: number; gainDb?: number;   // root: the MIDI note at its own pitch, 60
  start?: number; end?: number;             // the region, in seconds of the file
  loop?: boolean; loopStart?: number;       // Classic: go round while held; ADSR is the track's sound
  gate?: boolean; fadeIn?: number; fadeOut?: number;               // One-Shot
  grain?: { position: number; spray: number; size: number;         // Grain: where in the region 0..1, its random reach 0..1, grain length 0.01..0.5 s,
            density: number; scan: number; spread: number };        // grains a second 1..100, head speed while held -1..1 (a region a second), stereo 0..1
}
interface ArrangeClip {
  id: string; start: number; length: number;   // song beats
  name?: string; color?: TrackColour; muted?: boolean;
  loop?: { start: number; end: number };       // beats in the clip's own time; repeats to fill `length`
  offset?: number;                             // where in its own time the clip starts playing
  notes: SongNote[];                           // starts in the clip's own time, from 0
  envelopes?: Record<string, AutoPoint[]>;     // clip envelopes (27), in its own time, going round its loop:
                                               // "volume" 0..1 a share of the track's, "pan" -1..1 added to it,
                                               // "send:<return id>" 0..1 a share of the send; "fx:<id>:<setting>" the
                                               // setting itself while the clip plays; Session clips have them too
  unlinked?: Record<string, { start: number; end: number }>;  // envelopes with a loop of their own (27), in beats
                                               // from the clip's start, not going round the clip's loop
}
interface Return { id: string; name: string; volume: number; fx: Effect[] }
```

- In version 1, `notes` is one list per track. On load, it becomes one clip per run of notes, cut where Arrange draws
  clips today (`clipsOf`). `volumeAuto` becomes `auto.volume`.
- Session's `Clip` keeps its shape (`name`, `bars`, `notes`). Dragging a Session clip into Arrange makes an
  `ArrangeClip` with the same notes.
- Audio (phase 3): a track with `kind: "audio"` (and `input?`, the input channel it records) has clips with
  `audio?: { file; gainDb?; transpose?; offset?; warp?; mode?; bpm?; markers?: { sample, beat }[] }` in place of `notes`. `file`
  is relative to the song's folder (recordings go in `Samples/Recorded`); `offset` is seconds into the file at the
  clip's first beat. Unwarped, a clip plays at its file's own speed; warped, `markers` (or else `bpm`) pin its beats.
  `transpose` is semitones (hundredths as cents, -48 to 48, 8.4.7), heard only when warped in a mode that keeps pitch.
  The window sends the song's page with `music.load` so the engine reads the files.
- Mobius writes clips too: its guide (`docs/agent/music.md`) changes in the same pull request as the format, with one
  Launch run on the PC before it merges.

## Phases

Each phase is a run of rounds: one pull request per round, as for every app. Gaps in controls go to the library
first. Phase 1 (the engine) and phase 2 (the format and the layout) run at the same time, owned by different leads.

1. **The engine** (Builder, about 3 to 4 weeks). It plays and renders what Music plays today, then adds meters, MIDI
   in, a master track and returns. Then `studio-audio.ts` retires (done, 22 November).
2. **Foundation in the UI and format** (Apps lead, in parallel with phase 1):
   - Real clips in Arrange, shared with Session, with a migration for existing songs.
   - The master track, return tracks and sends in the file.
   - Time signature, and tempo and metre changes.
   - The layout above.
   - Arm, count-in, follow and Capture.
   - The Mixer tab.
3. **Audio** (about 3 weeks, once the engine plays):
   - Audio clips and tracks, recording from an input with monitoring.
   - The Sampler, and drum pads that hold samples (engine done; the window next).
   - Warping, with a stretcher in the engine.
   - Freeze, and exporting stems (both in the engine done, Session clips frozen too).
4. **Devices and movement** (about 3 weeks):
   - Automation for every setting, and clip envelopes (automation of the mixer and of effect settings, and clip envelopes of volume, pan and sends, in the engine done).
   - Modulators and sidechain (the compressor's sidechain, LFO, shaper and envelope follower in the engine done).
   - Stacks with macros.
   - Six more effects.
5. **Notes tools** (about 2 weeks):
   - Transform and Generate.
   - Fold to scale, chance, grooves and editing many clips at once.
   - Follow actions and launch modes. Most of this needs no engine, so it can start early.
6. **Library and polish** (about 2 weeks):
   - The rest of the Library panel (its first cut moved up to follow the layout round; see above).
   - Templates, takes and groups.
   - More synths.

## What starts now

- **Builder:** the engine skeleton. That means cpal output, a clock, and one synth voice playing a song's notes from
  `song.json`.
- **Apps lead:** follow the playhead in Arrange and count-in before recording (both UI only), then real clips in the
  song format.
- **Design lead:** done: `LevelMeter` and the armed `LetterToggle` were already in the library, `TapTempo` (#722), and warp markers on `WaveformView` (`warp`, `WarpMarker`, `warpBeatAt`).

Sources for Live's features: [Live 12 release notes](https://www.ableton.com/en/release-notes/live-12),
[All new features in Live 12](https://ableton.com/en/live/all-new-features) and
[Live 12.4 is out now](https://www.ableton.com/blog/live-12-4-is-out-now/). For latency in the window:
[Audio latency in browser-based DAWs (W3C workshop)](https://w3.org/2021/03/media-production-workshop/talks/ulf-hammarqvist-audio-latency.html).

### Sources: clip loops and start markers

Read on 2026-11-22: Live 12 manual, [Clip View](https://www.ableton.com/en/live-manual/12/clip-view/) (8.2.1 Clip and
Loop Region Settings, 8.8 Playing and Scrubbing Clips, 8.9 Looping Clips) and
[Arrangement View](https://www.ableton.com/en/live-manual/12/arrangement-view/) (6.6 The Arrangement Loop, 6.7 Moving
and Resizing Clips, 6.13 Consolidating Clips).

- **Copied:** a clip plays from its start marker; with Loop on, it plays to the loop's end and goes round the loop
  ("run into a loop"), and stretching a looped clip in Arrange adds passes. Turning Loop on makes the loop what the clip
  plays now, so it sounds the same until stretched. Shortening a looped clip keeps its contents.
- **Adapted:** Mobius's notes editor shows a whole track, not one clip, so it edits each clip's first pass in place and
  draws later passes faintly; a note written in a later pass goes into the loop, so it plays on every pass.
- **Then (#758):** the Clip toolbar shows the opened Arrange clip's Loop switch, Start (its start marker), and the
  loop's start and length, in beats of its own time; Ctrl+Up and Ctrl+Down on a looped clip double and halve its loop.
- **Not yet:** the Set buttons (set from the playhead), the loop brace drawn in the notes editor, and bars.beats.16ths
  readouts. Live's Ctrl+L is the Arrangement loop, which Music already has (L).

### Sources: Main and return tracks

Read for the Main and returns round (with the Builder's engine side, #763): Live 12 manual,
[Mixing](https://www.ableton.com/en/live-manual/12/mixing/) (return tracks, sends, and the Main track; Live 12 renamed
Master to Main).

- **Copied:** return tracks named by letter (A, B…), up to 12; a Send knob per return on each track, taken after the
  fader by default; returns sum into Main, whose effects and volume come last.
- **Adapted:** sends sit as a compact row of small knobs above pan, a letter before each, so every strip's fader lines up.
- **Not yet:** pre-fader sends, a return's own sends, effects on returns and Main from the Devices view, and removing or
  renaming a return (Undo takes one back for now).
