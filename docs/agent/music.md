# Music: a song's sound, kits and effects

A song is `studio/<folder>/<song>.json`. Change only what was asked, keep every id, and leave out a setting rather than guess it. The person sees your change as a proposal (Keep, Discard, Try another), and hears it while the song plays, so never say you can't play or hear it. A 4/4 bar is 4 beats.

A new song, the shortest that plays (`start` and `length` in beats; a clip as long as the song may loop a shorter part):
```json
{ "version": 2, "tempo": 96, "bars": 8, "key": "A minor", "tracks": [
  { "id": "t1", "name": "Drums", "instrument": "drums", "color": "amber", "volume": 0.8, "pan": 0, "clips": [{ "id": "c1", "start": 0, "length": 32, "loop": { "start": 0, "end": 4 }, "notes": [{ "pitch": 36, "start": 0, "length": 0.5, "velocity": 0.9 }, { "pitch": 38, "start": 1, "length": 0.5, "velocity": 0.8 }, { "pitch": 36, "start": 2, "length": 0.5, "velocity": 0.9 }, { "pitch": 38, "start": 3, "length": 0.5, "velocity": 0.8 }] }] },
  { "id": "t2", "name": "Piano", "instrument": "piano", "color": "blue", "volume": 0.7, "pan": 0, "clips": [{ "id": "c2", "start": 0, "length": 4, "notes": [{ "pitch": 57, "start": 0, "length": 4, "velocity": 0.7 }, { "pitch": 60, "start": 0, "length": 4, "velocity": 0.7 }, { "pitch": 64, "start": 0, "length": 4, "velocity": 0.7 }] }] }
] }
```
Drum keys: 36 kick, 38 snare, 39 clap, 42 closed hat, 45 tom, 46 open hat.

## Making the change quickly
Change the song with `files.edit`, not by writing the whole file: it is much faster, and the person is listening. Make every edit of one ask in the same step.
- A sound: old is the track's whole `"sound":{...}` (or one effect's `{...}`) exactly as it is; new is the same with your values.
- A new track: old is the last note of the last track and everything after it to the end of the file; new is the same with `,` and the new track after the last track's own closing `]}` (the line `    ]}` just before `  ]`).
- Write the whole file with `files.write` only for a new song, or when most of it changes.

## A track
`{"id","name","instrument":"piano|bass|pad|lead|drums|fm|analog|string|mallet|breath|wavetable|recorded","color","volume" 0-1,"pan" -1 (left) to 1,"clips":[...],"sound"?,"kit"?,"pads"?,"fx"?,"auto"?,"autoOff"?}`
- colours: blue, amber, green, violet, teal, pink, yellow, coral, stone.
- a clip (the song is `"version": 2`): `{"id","start" beat from 0,"length" beats,"name"?,"muted"?,"notes":[...]}`, in time order, never overlapping. Its notes' `start` is from the clip's own start.
- a clip may have `"envelopes"`: `{"volume"|"pan"|"send:<return id>"|"fx:<effect id>:<setting>"|"transpose": [{"beat","value","curve"?}]}` in the clip's own beats, going round its loop: volume and sends 0-1 as a share of the track's, pan -1 to 1 added to the track's, an effect setting in its own units (it wins over the track's automation while the clip plays), transpose (audio clips) semitones added to the clip's own `transpose`. `"unlinked":{"<envelope name>":{"start","end"}}` gives an envelope its own loop in beats from the clip's start, whatever the clip's loop (a 3-beat filter sweep over a 4-beat clip).
- For a new part, you may give the track `"notes":[...]` in song time instead of `clips`: Music puts them into clips, a bar at a time.
- a note: `{"pitch" MIDI,"start" beat,"length" beats,"velocity" 0-1}`. A note on piano, bass, pad, lead, wavetable, FM or a sampler track may also carry its own expression (MPE), each a line of up to 64 `{"beat" (from the note's start),"value","curve"?}`: `"bend"` in semitones (-48 to 48) moves its pitch, `"slide"` 0-1 opens (above 0.5) or closes its filter by up to two octaves (on a sampler, below 0.5 darkens its tone; above leaves it open), `"pressure"` 0-1 swells it from 30% of its level to all of it. Use a bend for a slide into a note or a fall at its end, pressure for a swell on a held pad. Notes recorded from a MIDI keyboard carry the lines its wheel, slide (controller 74) and pressure played (an MPE keyboard's per note). Drums use General MIDI pitches 36 to 51: 36 kick, 37 rim, 38 snare, 39 clap, 40 snare 2, 41 floor tom, 42 closed hat, 43 low tom, 44 pedal hat, 45 tom, 46 open hat, 47 mid tom, 48 high tom, 49 crash, 50 top tom, 51 ride.
- `mods`: modulators, `[{"kind":"lfo"|"shaper"|"follow","target" (named as `auto` is),"amount" in the target's own units,"rate"? Hz,"sync"? beats per cycle,"shape"? sine|triangle|square|saw|ramp,"phase"? 0-1,"points"? (a shaper's line through one round: up to 64 `{"beat" 0-1,"value" -1 to 1,"curve"?}`),"attack"? s,"release"? s,"on"?}]`. A shaper is timed as an LFO and moves along its line. An LFO moves the target from -amount to +amount around where it is; a follower adds up to amount with the track's level (a negative amount ducks).
- `midiFx`: MIDI effects (Live 12, 30), at most 8, applied to the notes in order before the instrument (the notes as written stay; keys played go through them too). Each has `"kind"` and `"on"?`: `arp` `{"style" up|down|upDown|downUp|converge|diverge|pinkyUp|thumbUp|playOrder|chordTrigger|random|randomOther|randomOnce,"rate" beats (0.25 a sixteenth),"gate" 0.01-2,"hold"?,"offset" 0-16,"steps" 0-8,"distance" -48 to 48 semitones,"repeats" 0 (on and on) to 16,"retrigger" off|note|beat,"interval" beats,"velocity"?,"decay" ms,"target" 0-127,"velRetrigger"?}` (plays the notes held one at a time, each step `rate` beats; live keys pass through as played); `noteEcho` `{"sync"? (default true),"steps" 1-16 sixteenths,"ms" 1-2000 (sync off),"swing" 0.5-1.5,"mute"? (only the echoes),"pitch" -24 to 24 per echo,"velocity" 0-1,"feedback" 0-0.95}` (Live 12, 33.3.5); `chord` `{"shifts":[{"shift" -36 to 36 semitones,"velocity"? 0.01-2}] (up to 6),"strum" ms -400 to 400,"crescendo" -1 to 1}`; `length` `{"length" beats,"gate" 0.01-2,"keyScale" -1 to 1}`; `pitch` `{"pitch" -48 to 48,"lowest" 0-127,"range" 0-127,"mode" block|fold|limit}`; `random` `{"chance" 0-1,"choices" 1-24,"interval" 1-24 semitones,"sign" add|sub|bi,"alt"?}`; `scale` `{"base" 0 (C) to 11,"notes" steps of the scale from its base (major [0,2,4,5,7,9,11]),"transpose" -36 to 36,"lowest","range"}` (each note to the scale note at or below it); `velocity` `{"drive" -1 to 1,"compand" -1 to 1,"lowest" 1-127,"range" 0-126,"outLo","outHi" 1-127,"random" 0-64,"mode" clip|gate|fixed}`. Use a Scale in the song's key to keep a part in key; a Chord for stacked parts; an Arpeggiator over long held chords for a moving part.
- `auto`: lines by setting, `{"volume"|"pan"|"send:<return id>"|"fx:<effect id>:<setting>"|"synth:cutoff"|"synth:resonance"|"plugin:p<param id>": [{"beat","value","curve"?}]}`, each sorted by beat. Volume and sends run 0-1, pan -1 to 1, an effect setting in its own units (EQ all seven, delay time/feedback/mix, compressor makeup, reverb mix, limiter gain, saturator drive/shape/output/mix, autofilter cutoff/resonance/rate/depth, chorus and phaser rate/depth/mix, beatrepeat chance/decay/volume, drumbuss drive/transients/boom/output/mix, echo feedback/reverb/modDelay/output/mix; a Workbench device's as `fx:<id>:<part id>.<setting>`; the instrument's own filter on piano, bass, pad, lead and wavetable as `synth:cutoff` in Hz and `synth:resonance` 0-1, which a modulator can move too, though not a clip envelope); `curve` (-1 to 1) bends the way to the next point. The setting follows the line and stays flat before the first point and after the last. `autoOff` lists settings moved by hand, which keep their own value until re-enabled. An old `volumeAuto` is read as `auto.volume`.

## sound (every instrument but drums)
All 13 keys, each within its range: `shape` 0-1 (0 round and sine-like, 1 a bright saw), `detune` 0-50 cents (width), `sub` 0-1, `drive` 0-1 (grit), `cutoff` 80-12000 Hz, `resonance` 0-1, `envAmount` 0-1 (filter opens on each note), `attack` 0.001-2 s, `decay` 0.01-4 s, `sustain` 0-1, `release` 0.02-4 s, `vibrato` 0-50 cents, `rate` 0.1-12 Hz.
Starting points: piano shape 0.2 cutoff 5000 attack 0.005 decay 0.8 sustain 0.3 release 0.3; bass shape 1 cutoff 700 sustain 1 release 0.08; pad shape 1 detune 14 cutoff 1800 attack 0.25 release 0.5; lead shape 0.7 cutoff 5000. A track with no `sound` uses its instrument's; write all 13 keys when you add one.

## analog (an old-style synth, instrument "analog")
`"analog"` (the warm, unsteady sound of old synths; first choice for house, disco, funk and film basses, leads, brass and strings): `"analog":{"wave1"/"wave2" "saw"|"pulse"|"triangle","second" 0-1 (the second oscillator's level),"interval" -24 to 24 semitones,"detune" 0-50 cents,"width" 0.05-0.95,"sub" 0-1,"noise" 0-1,"cutoff" 40-16000 Hz,"resonance" 0-1,"drive" 0-1,"filterEnv" -1 to 1 (of five octaves),"filterAttack" s,"filterDecay" s,"filterSustain" 0-1,"track" 0-1 (how far the filter follows the keys),"attack" s,"decay" s,"sustain" 0-1,"release" s,"drift" 0-1,"glide" 0-2 s,"mono" true|false,"level" -24 to 24 dB}`. A bass or lead: `mono` true with `glide` 0.04-0.1. Automate its filter as `synth:cutoff` and `synth:resonance`.

## string, mallet, breath (real things, worked out as they sound)
They perform plain notes by themselves: swells, joined notes and small differences, so leave out what you don't mean to change.
- `"string":{"exciter" "pluck"|"hammer"|"bow","decay" 0.05-30 s,"damping" 0 bright to 1 dark,"position" 0.02-0.5 (near the bridge to the middle),"tone" 0 soft to 1 hard,"pair" 0-30 cents (a second string),"body" "none"|"guitar"|"violin"|"cello"|"piano","bodyAmount" 0-1,"bodySize" 0.4-3,"grip" 0-1 (a bow's hold),"vibrato" 0-1,"slide" 0-1 s between joined notes,"shape" 0-1 (how much the player leans on notes),"vary" 0-1}`. Solo strings: bow, body violin or cello, `grip` 0.5, notes that touch are joined.
- `"mallet":{"resonator" "marimba"|"beam"|"membrane"|"plate"|"pipe"|"bell","decay" 0.05-20 s,"material" 0-1,"hardness" 0-1,"position" 0.02-0.5,"second" "none" or a resonator it is coupled to,"tune" -36 to 36 semitones,"secondDecay" s,"secondMaterial" 0-1,"join" 0-1,"balance" 0-1,"both" true to strike both,"noise" 0-1,"noiseTone" 0-1,"noiseLength" 0.005-10 s,"vary" 0-1}`.
- `"breath":{"pipe" "clarinet"|"saxophone"|"flute"|"horn","blow" 0-1,"bright" 0-1,"air" 0-1,"vibrato" 0-1,"vibratoRate" 0.5-10 Hz,"scoop" 0-1,"growl" 0-1,"attack" s,"release" s,"slide" 0-1 s,"shape" 0-1,"vary" 0-1}`. One note at a time; leave gaps to breathe.

## fm (an FM synth, instrument "fm")
`"fm":{"algorithm" 1-8,"feedback" 0-1,"cutoff" Hz,"resonance" 0-1,"operators":[4 × {"ratio" 0.5-16,"level" 0-1,"attack" s,"decay" s,"sustain" 0-1,"release" s}]}`. Algorithms: 1 stack 4→3→2→1; 2 3 and 4 into 2 into 1; 3 3→2→1 and 4→1; 4 2 and 3 into 1, 4→3; 5 two pairs 2→1 and 4→3, 1 and 3 heard; 6 4 into 1, 2 and 3, all three heard; 7 4→3, 1 2 3 heard; 8 all four heard. A heard operator's level is its loudness and its envelope the note's; a modulator's level is brightness and its envelope how the brightness moves. Whole ratios stay in tune; 3.5 or 1.41 ring like bells. An electric piano: algorithm 5, ratios 1 1 1 14, levels 1 0.45 0.5 0.25, short decays on 2 and 4. A bass: algorithm 1, ratios 1 1, levels 1 0.7, feedback 0.3, cutoff 3000.

## recorded (real players, instrument "recorded")
`"recorded":{"name","attack" 0-4 s,"release"? 0.01-8 s,"tone" 0-1,"dynamics" 0-1}`: recordings of the instrument itself, in Mobius already (no file to add). Use these when someone asks for strings, brass, an orchestra, a real piano or a film score. `name`, and the notes it was recorded over: `strings` 36-88 (cellos below 57, violins above), `violins` 55-88, `cellos` 36-77, `short-strings` 36-79 (bouncing bows, for driving rhythms), `brass` 29-77 (tuba, trombones, horns), `horns` 33-77, `trombones` 34-67, `tuba` 29-62, `piano` 21-103 (an upright), `concert-drums` (36 and below the bass drum, 41-57 timpani at their pitch). Velocity 0.62 and up plays the louder recording: brighter, not only louder. Leave `release` out for the instrument's own; `tone` 1 is as recorded. Long notes hold as long as you like; a line of `pressure` on a note swells it. Give an orchestra one `reverb` on a return and send every track to it, and write few voices: violins on the tune, horns under it, strings holding, cellos and tuba on the roots.

## stack (an instrument rack, any track but drums)
`"stack":{"chains":[{"instrument","sound"?,"keys"?:{"low","high"} MIDI 0-127,"velocities"?:{"low","high"} 1-127,"volume"? 0-2,"pan"? -1 to 1,"muted"?}]}`, up to 16 chains. Each note plays on every chain whose zones hold it, in place of the track's own instrument; no zone plays every note. A split: a bass chain with `keys` 0-59 and a pad chain with `keys` 60-127. A layer: two chains with no zones.

## kit (drums)
`"kit":{"tune" -12 to 12 semitones,"decay" 0.5-2 (× how long each rings),"tone" 0 dark to 1 bright}`. One drum on its own: `"pads":{"38":{"tune","decay" 0.25-4,"level" 0-1,"pan","choke" 1-16,"synth","fx"}}`; `fx` is the pad's own effects, as a track's (no stacks), before the track's, e.g. a delay on the snare alone; `choke` puts pads in a group that silence each other (closed hat cuts open hat); `synth` plays a Drum Synth in place of the kit drum: `{"type":"kick"|"snare"|"clap"|"hat"|"tom"|"cymbal"|"fm"|"clang", ...its controls}` (kick: pitch 30-150 Hz, env, drive, ot, attack, click; snare: tune, color, tone, filter low/high/band; clap: tune, sloppy, tail, spread, tone; hat: pitch, tone, attack, pink; tom: pitch 50-400 Hz, color, tone, bend; cymbal: pitch, tone; fm: pitch Hz, tone, feedback, amount, mod; clang: pitch Hz, toneA, toneB, filter, noise, clave, repeat; every one decay seconds and volume 0-1).

## fx (in order, at most 8)
`[{"id":"fx1","kind","on":true,...}]`:
- `eq`: `low`/`mid`/`high` -18 to 18 dB, `lowFreq` 30-400, `midFreq` 200-8000, `midQ` 0.3-8, `highFreq` 2000-16000.
- `compressor`: `threshold` -60-0 dB, `ratio` 1-20, `attack` 0.001-0.5 s, `release` 0.02-1 s, `makeup` 0-24 dB.
- sidechain (ducking): a compressor or gate, or a device with a compressor part, may have `"sidechain":{"track"?:<track id>,"pre"?:true (that track before its volume and effects, so one turned all the way down still triggers it),"gain"? -24 to 24 dB,"mix"? 0-1,"eq"?:{"type" a filter type,"freq" 20-20000 Hz,"q"? 0.1-20,"gain"? dB,"on"?}}`; that track's level then triggers it, as a kick ducks a bass or pad. The `eq`, with or without a track, lets only its band trigger it (a highpass at 4000 opens a gate on hats only).
- `stack` (an effect rack): `{"id","kind":"stack","chains":[{"name"?,"fx":[...],"volume"? 0-2,"pan"? -1 to 1,"muted"?}],"macros":[{"name"?,"value" 0-1,"maps":[{"target":"fx:<effect id in a chain>:<setting>","min","max"}]}]}`; up to 16 chains and 16 macros, no stack inside a stack. Chains run side by side and add up; each macro moves its mapped settings from `min` (at 0) to `max` (at 1). Automation and `mods` reach a macro as `fx:<stack id>:macro1`..`macro16`, and an effect in a chain by its own id (ids are unique across the track).
- `pump` (the breathing of French house): ducks by `amount` 0-1 every `rate` 1-32 sixteenths (4 is each beat) and swells back over `length` 0.05-1 of that. With `"sidechain":{"track":<drums track id>}` it ducks on that track's kicks instead, even when that track is turned down. Put it last on every part but the drums; don't draw volume lines for this.
- `beatshaper` (curves over the beat): `"curves":{"volume"?:[{"beat" 0-1 along one round,"value" 0-1,"curve"? -1 to 1 bends the way to the next}],"filter"?,"pan"?,"width"?,"drive"?,"time"?}`, going round every `rate` 1-64 sixteenths (16 is a bar). `filter` 0.5 leaves it open, lower closes it, higher thins it; `pan` 0 left to 1 right; `width` 0.5 as it is, 0 mono; `time` is which moment of the round is heard: 0 to 1 straight is as it comes, `[0,0],[0.25,0.25],[0.25,0],...` stutters, up to 0.5 and back to 0 turns it backwards, levelling off slows to a stop (a moment not yet played can't be heard). `band` "all", "low" (under `lowFreq` 40-1000 Hz), "high" (over `highFreq` 1000-12000) or "mid"; `amount` 0-1, `smooth` 0-1 softens steps, `resonance` 0-1. With a `sidechain` track each kick there starts a round. For a stutter or tape stop at one moment, automate `amount` from 0 to 1 there.
- `talkbox` (a robot voice): a synth says vowels, going `from` one `to` another ("ah", "eh", "ee", "oh", "oo") as each note starts, on the beat or by hand (`moves` "note", "beat", "hand"), over `time` 0.25-64 sixteenths, or where `mouth` 0-1 is; `tone` -12 to 12 semitones (a smaller or bigger mouth), `sharp` 0-1, `drive` 0-1, `mix` 0-1. With a `sidechain` track it says what that track says, as a vocoder. Put it first, on a bright saw or pulse with an open filter.
- `delay`: `time` 0.25-2 beats, `feedback` 0-0.9, `mix` 0-1.
- `reverb`: `size` 0.3-8 s, `damp` 0-1 (darker tail), `mix` 0-1.
- `gate`: `threshold` -80-0 dB (opens above it), `return` 0-24 dB (closes that far below), `attack` 0.0001-0.15 s, `hold` 0.001-3 s, `release` 0.001-4 s, `floor` -90-0 dB (how far it shuts). It may have a `sidechain` as the compressor does.
- `limiter`: `gain` -24 to 24 dB in, `ceiling` -24-0 dB it never goes over, `release` 0.001-3 s; `truePeak` true also holds the wave between samples (for a finished song), `softClip` true rounds the sharpest peaks off, so a beat gets louder before it gets flat.
- `saturator`: `drive` -36 to 36 dB, `shape` 0-1 (harder clipping), `output` -36 to 36 dB, `mix` 0-1, `keepLevel` (true: as loud out as in however hard it is driven; write it on a new one, leave an old one as it is).
- `autofilter`: `filter` lowpass|highpass|bandpass|notch, `cutoff` 20-20000 Hz, `resonance` 0.1-20, `circuit` "clean" or "warm" (as old synths: twice as steep, sings with `resonance` near 20, and `drive` 0-24 dB thickens it; use it for sweeps on chords and bass), an LFO of `shape` sine|triangle|square|sawtooth at `rate` 0.01-40 Hz sweeping the cutoff by `depth` 0-10000 Hz.
- `chorus` (Live's Chorus-Ensemble): `mode` "chorus" (with the dry sound), "ensemble" (three voices a side, wide, with the lows left in the middle; no `feedback`) or "vibrato" (the moving copy alone, pitch wobble; starts at delay 0.005, rate 5, depth 0.002), `delay` 0.001-0.05 s, moved by `depth` 0-0.01 s at `rate` 0.01-10 Hz, `feedback` 0-0.95 (Chorus only; `invert` true flips it, hollower), `highpass` 0 (off) or 20-2000 Hz (keeps the lows steady), `mix` 0-1 (Chorus only).
- `phaser`: four all-pass stages at `center` 50-10000 Hz, swept by `depth` 0-5000 Hz at `rate` 0.01-10 Hz, `mix` 0-1.
- `echo` (Live's Echo, two delay lines): `mode` "stereo", "pingpong" or "midside"; with `sync` true (default) `left` and `right` are sixteenths 0.5-32 (2 is 1/8, 3 a dotted 1/8, 4/3 a 1/8 triplet), else `leftMs` and `rightMs` 1-5000; `link` true (default) makes the right follow the left; `leftOffset`/`rightOffset` -0.33 to 0.33 for swing; `input` -24 to 12 dB (`distort` true drives it), `feedback` 0-1 (`invert` flips it); `filter` true with `hp` and `lp` 20-20000 Hz and `hpRes`/`lpRes` 0-1; an LFO of `wave` (sine, triangle, sawup, sawdown, square, noise) at `freq` 0.01-40 Hz or, with `modSync`, a cycle of `rate` 0.25-128 sixteenths, `phase` 0-360 between the sides, moving the times by `modDelay` 0-1 (`x4` deeper, flanging on short times) and the filter by `modFilter` 0-1, blended with the input's envelope by `envMix` 0-1; `gate` with `gateThreshold` dB and `gateRelease` s; `duck` with `duckThreshold` and `duckRelease`; `noise` and `wobble` 0-1 with `noiseMorph`/`wobbleMorph`; `repitch` true glides when a time changes; `reverb` 0-1 at `reverbAt` "pre", "post" or "feedback" with its `decay` 0-1; `stereo` 0-2 width; `output` -24 to 12 dB; `mix` 0-1.
- `drumbuss` (Live's Drum Buss, for a drums track or group): `trim` -24 to 0 dB in, `comp` true for a fixed drum compressor, `drive` 0-1 into a `type` of distortion ("soft" waveshaping, "medium" limiting, "hard" clipping with a bass boost), `crunch` 0-1 grit on the mid-highs, `damp` 500-20000 Hz low-pass (20000 is open), `transients` -1 to 1 above 100 Hz (positive punchier with more sustain, negative tighter), `boom` 0-1 of a low resonance at `freq` 30-90 Hz (`force` true tunes it to the nearest note), `decay` 0-1 how long the lows ring, `output` -24 to 12 dB and `mix` 0-1 dry/wet.
- `beatrepeat` (stutters, Live's Beat Repeat): every `interval` sixteenths (0.5 is 1/32, 16 a bar, up to 64), `offset` 0-15 sixteenths in and by `chance` 0-1, it takes a `grid` of 0.5-16 sixteenths and repeats it for `gate` 1-64 sixteenths, each repeat quieter by `decay` 0-1, at `volume` -36 to 12 dB; `mix` is "mix" (with the track), "insert" (in its place while repeating) or "gate" (only the repeats). It follows the song's beat.
A new effect gets an id not on the track (`fx2`...).

## Words to moves (by about a quarter to a half of the range, never all the way)
- warmer, softer, darker: lower `cutoff` (often by half), a little less `resonance`, `shape` toward 0, a little `drive` for body; on drums, lower `tone`.
- brighter, sharper: raise `cutoff`, `shape` toward 1, a touch of `resonance`; drums: raise `tone`.
- wider, bigger: more `detune`; for a pad, a longer `attack` and `release`.
- wide where it sounds mono or small: a `chorus` in `ensemble` mode on chords, leads and pads (never the kick or bass).
- more space, further away: add or raise a `reverb` (`mix` 0.3-0.45, `size` 2.5-4); echo: a `delay` of 0.75 beats.
- punchier, tighter: shorter `decay` and `release`; a `compressor` (ratio 4, threshold -20).
- dirtier, grittier: more `drive`, or a `saturator`.
- louder without clipping: a `limiter` last, with some `gain`. For a set loudness, or a balanced mix, point the person to **Finish the song** in the bar: it listens and sets them.
- pumping, breathing with the kick: a `pump`. A trance gate, stutter, tape stop, or a filter or pan in rhythm: a `beatshaper`. A robot or talking synth: a `talkbox`. Movement: an `autofilter` with `depth`, a `chorus` or a `phaser`.

## A song with singing
`music.make_song` makes a whole sung song as sound, from a description and lyrics (each part under `[Verse]`, `[Chorus]`). On this computer it is free; through a service it costs about $0.10, so say so first. Notes and synths stay the way to write a song the person wants to change note by note. To use what it made, put each file in `stems` (or `file`, when there are none) on an `audio` track, one clip per section with `"audio":{"file","offset"}` (`offset` the section's `from`, in seconds), and name the sections in `locators`. An empty song also takes its `tempo` and `key`. A song's `"sung"` keeps the words and where each part starts: leave it as it is.

## From a loop to a song
Name its sections in `"locators":[{"beat","name"}]` ("Intro", "Build", "Drop"), each on a bar: they are the blocks over the tracks, and a request such as "make the drop hit harder" is about the one with that name. Change only that section's bars and what leads into it.
Things done to the whole song at once go in `"main":{...,"moves":[{"kind":"close"|"stutter"|"echo"|"out"|"slow"|"lift","start" beat,"length" beats}]}`: the filter closing, the last half beat repeating, an echo out, silence, slowing to a stop, the low end lifting away. One or two in a song, in the last bar or two before a section changes.
Give a song a shape, not one loop repeated: an intro without the bass, a rise (an `autofilter` cutoff opening, drum rolls doubling in speed, a riser, the kick alone under a lowpass opening from 150 Hz), a drop on a crash with every part in, a break without drums and bass, a second longer rise, a bigger drop with the lead an octave up, and an outro. Make each drop 1-3 dB louder than what leads into it, with a `volume` line on `main`. Name them with `locators`. **Finish the song** > Build a song from the loop does the same in one step.

## Writing a part
Stay in the song's `key`. A bassline sits around MIDI 33-52, on the chord roots of the other tracks on bar lines, with passing notes between; leave room for the kick. Make a new track for a new part (a new id, a free colour), and don't change the others' notes.

## Devices: an effect you design
When no built-in effect fits ("a tape delay that wobbles", "a filter that breathes with the beat"), add a device: `{"id":"fx3","kind":"device","on":true,"device":{...}}` in the track's `fx`. Its `device` is `{"name","about","parts":[...],"cables":[["from","to"]],"controls":[...]}`.
- **parts** `{"id","kind",...settings}`, at most 24. One `input` and one `output`. The others:
  - `gain`: `gain` 0-16 (1 leaves it as it is).
  - `filter`: `type` lowpass|highpass|bandpass|lowshelf|highshelf|peaking|notch|allpass, `cutoff` 20-20000 Hz, `resonance` 0.1-20, `gain` -24 to 24 dB (shelves and peaking).
  - `delay`: `time` 0.01-4 beats.
  - `lfo`: `rate` 0.01-40 Hz, `depth` (in the units of the setting it moves), `shape` sine|triangle|square|sawtooth.
  - `drive`: `amount` 0-1.
  - `compressor`: `threshold` -60-0 dB, `ratio` 1-20, `attack` 0.001-0.5 s, `release` 0.02-1 s, `knee` 0-40 dB.
  - `reverb`: `size` 0.3-8 s, `damp` 0-1.
  - `pan`: `pan` -1 to 1.
  - `mix`: `amount` 0-1; its inputs are `mix.dry` and `mix.wet`.
- **cables**, at most 48: from a part to a part (`["tone","out"]`), to a named input (`["room","mix.wet"]`), or to a setting it moves (`["wobble","echo.time"]`). The settings a cable can move: a filter's `cutoff`, `resonance` and `gain`, a gain's `gain`, a delay's `time` (in seconds there), and a pan's `pan`. An `lfo` only goes to a setting. A loop must pass through a `delay`.
- **controls**, at most 12: `{"label","part","param","min"?,"max"?}`, the knobs shown on the track. Name them for what they do ("Repeats", not "back gain").
- A device's sound passes a soft limiter on its way out. A device that breaks a rule stops the whole song from opening, so check every cable's ends.

Recipes:
- **Echo that darkens:** in→mix.dry, in→echo (delay 0.75), echo→tone (lowpass 3000), tone→back (gain 0.45), back→echo, tone→mix.wet, mix (0.35)→out.
- **Wobble:** add an lfo (rate 0.6, depth 0.004) → echo.time.
- **Pump** (sidechain-style): in→pump (gain 1)→out, with an lfo (rate = tempo/60 Hz, depth 0.5, sawtooth) → pump.gain.

## Notes devices: a MIDI effect you design
When no MIDI effect fits ("ghost notes an octave up that sometimes skip", "a bassline that answers itself a fifth higher"), add a notes device to the track's `midiFx`: `{"kind":"device","on":true,"device":{"name","about","for":"notes","parts":[...],"cables":[...],"controls":[...]}}`. Its notes go through it before the instrument, one at a time. A note that reaches `output` by two ways plays twice, so cables from one part to two layer them. Notes can't go round, so there are no loops (use `echo` to repeat).
- **parts**, at most 24. One `input` and one `output`. The others:
  - `transpose`: `shift` -48 to 48 semitones.
  - `velocity`: `scale` 0-4 and `add` -1 to 1; a note brought to 0 is left out.
  - `length`: `scale` 0.05-8 (times its length).
  - `later`: `time` 0-8 beats later.
  - `echo`: the note, then `repeats` 1-16 more every `time` 0.0625-4 beats, each `decay` 0-1 as loud and `shift` -24 to 24 semitones on.
  - `chance`: `chance` 0-1 that a note gets through (the same notes each time the song plays).
  - `keep`: only notes from `lowest` to `highest` (MIDI 0-127) played from `softest` to `loudest` (0-1).
  - `scale`: each note down to the scale's note at or below it; `base` 0 (C) to 11 (B), `scale` major|minor|dorian|mixolydian|pentatonic|minorPentatonic|blues|harmonic.
  - `random`: with `chance` 0-1, a note moved up or down by up to `amount` 0-24 semitones.
  - `wave`: moves a setting along the song, by up to `depth` in its units once every `rate` 0.25-64 beats, `shape` sine|triangle|square|saw|random. It only goes to a setting.
- The settings a `wave` can move: a transpose's `shift`, a velocity's `scale` and `add`, a length's `scale`, a later's `time`, an echo's `time` and `decay`, a chance's `chance`, and a random's `amount` and `chance`.
- **controls** as for sound devices.
- Recipe, **ghost octave:** in→out, in→up (transpose 12), up→c (chance 0.5), c→soft (velocity scale 0.5), soft→out.

## Control devices: a modulator you design
When one LFO or follower isn't enough ("the filter opens over eight bars while the pan wanders", "a four-step pattern on the send"), add a control device to the track's `mods`: `{"kind":"device","device":{"name","about","for":"control","parts":[...],"cables":[...],"controls":[...]}}`. It has no input or output. Its parts make slow signals (-1 to 1), and each `map` moves one setting.
- **parts**, at most 24:
  - `cycle`: a wave once every `rate` 0.0625-64 beats, `shape` sine|triangle|square|saw|ramp, from `phase` 0-1.
  - `steps`: `count` 1-8 values `s1`..`s8` (-1 to 1), one every `rate` 0.0625-16 beats.
  - `drift`: a new place by chance every `rate` 0.0625-64 beats, gliding over `glide` 0-1 of the time (the same each time the song plays).
  - `follow`: the track's level, 0 to 1, rising in `attack` 0.001-1 s and falling in `release` 0.01-4 s.
  - `adjust`: what comes in times `times` -2 to 2, plus `plus` -1 to 1.
  - `smooth`: takes the edges off over `time` 0-2 s.
  - `map`: moves `target` (an automation name: `volume`, `pan`, `send:<return id>`, `fx:<effect id>:<setting>`) by `amount` in that setting's units as what comes in goes from -1 to 1. One to eight of them.
- **cables**: from a part into another's input (several into one are added), or to a setting it moves: a cycle's `phase`, an adjust's `times` and `plus`, a smooth's `time`. No loops.
- Recipe, **breathing filter:** cycle (rate 32, sine) → map (`fx:fx1:cutoff`, amount 1500); drift (rate 2) → adjust (times 0.3) → map (`pan`, amount 1).

## The device library
Saved devices live in `studio/Devices/<name>.json`, one device file each (any kind: sound, notes, control or instrument), and show in the Browser under Devices, from where they go on a track as a copy. To keep a device for later or offer one the person can reuse, write it there; a song still carries its own copy. Workbench's Save to library writes the same file, never over one of the same name.

## Instrument devices: an instrument you design
When none of the instruments makes the sound ("a two-operator bell", "a noisy pluck"), make the track's `instrument` `"device"` and give it `"device":{"name","about","for":"instrument","parts":[...],"cables":[...],"controls":[...]}`. Each note runs the parts on its own. It has one `output` and no input.
- **parts**, at most 24:
  - `osc`: `wave` sine|triangle|square|saw at the note's pitch, `octave` -3 to 3, `pitch` -48 to 48 semitones, `detune` -100 to 100 cents, `level` 0-1. What is cabled into it bends it (FM) by `fm` 0-8.
  - `noise`: a hiss at `level` 0-1.
  - `env`: up over `attack`, down to `sustain` 0-1 over `decay`, away over `release` once the key lifts (each 0-10 s); moves a setting by `depth` in its units. Cabled to a `gain` at 0 with depth 1 it is the note's loudness: without one the note plays flat out until it ends. The longest release is how long notes ring on.
  - `lfo` (rate Hz, depth, shape), `gain`, `filter`, `drive`, `mix`, as in a sound device, once per note.
- **cables**: sound from part to part, envelopes and LFOs only to settings: an osc's `pitch`, `detune`, `level`, `fm`; noise `level`; gain `gain`; filter `cutoff`, `resonance`, `gain`; an env's `depth`. No loops.
- A new one is a saw through a low-pass filter, one envelope on its loudness and another opening the filter.
- Recipe, **bell:** osc `mod` (sine, octave 2) → osc `car` (sine, fm 3) → gain (0) → output; env (attack 0, decay 1.5, sustain 0, release 1) → gain.gain.


## Hearing a song
Measure and listen. `audio.analyze` measures; `audio.listen` (when the person chose a hearing model) has a model hear the song and says what numbers can't: is the hook catchy, does the build work, what sounds cheap. It answers with both for the same parts of the song, so hold one against the other. After changing the sound, keep the version before beside it and ask `audio.compare` which works better and why, instead of trusting that the change helped. Ask open questions; a leading one gets the answer it hints at.

`audio.analyze` with `path` set to a song (`studio/<folder>/<name>.json`, rendered as it plays) or a sound in its folder (a sample, a recording, a stem) gives tempo, beats, key, chords, sections, loudness (LUFS), true peak, clipping, stereo and tonal balance, with times in seconds. Give `from`/`to` for a part. To judge one part of a mix (the vocal's tuning, the bass), separate stems first and hear the stem: the pitch reading follows one voice. `audio.picture` shows it with `marks` on the times you talk about; `kind: "spectrum"` for the mix's balance. Song times are seconds; beats are `seconds * tempo / 60`.
