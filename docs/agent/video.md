# Video: a project's cut

A Video project is the folder `video/<project>/`: the clips (never change, rename or delete them), `cut.json` (the
edit, the only file to change), and `Exports/` (films and still frames the person saved). Read `video.clips` first for
the clips and their lengths in seconds.

```json
{
  "version": 1,
  "shots": [
    {"id":"s1","clip":"terrace.mp4","in":2.5,"out":8,"title":"Day one","titleAt":"top","titleSize":"l","fadeIn":1},
    {"id":"s2","clip":"sunset.mov","in":0,"out":6.2,"speed":0.5,"look":"warm"},
    {"id":"s3","clip":"dance.mp4","in":1,"out":9,"speed":2,"volume":0,"adjust":{"brightness":110,"contrast":100,"saturation":130},"fadeOut":2,"dissolve":1}
  ],
  "music": {"clip":"song.mp3","volume":0.6,"fadeOut":2},
  "shape": "9:16",
  "sounds": [
    {"id":"a1","clip":"voiceover.m4a","at":1.5,"in":0,"out":6,"volume":1}
  ],
  "overlays": [
    {"id":"v1","clip":"drone.mp4","at":4,"in":0,"out":3,"place":"full","volume":0}
  ]
}
```

Shots play in order, each the part of its clip from `in` to `out` seconds (within the clip's length, `out` after
`in`). Keep the ids of shots you keep, and give new shots new ids. Leave out anything at its default.

| Field | On | Values | Default |
| --- | --- | --- | --- |
| `title` | shot | text over the picture | none |
| `titleAt` | shot | `top`, `middle`, `bottom` (lower third) | `bottom` |
| `titleSize` | shot | `s`, `m`, `l` | `m` |
| `titleUnder` | shot | a smaller line under the title | none |
| `titleStyle` | shot | `cinema` (wide-spaced capitals), `story` (italic serif), `name` (at the left with a line of color: who or where), `poster` (heavy capitals in a box), `outline`, `glow` | plain bold |
| `titleIn` | shot | how it comes in: `fade`, `rise` (word after word), `spread` (letters draw together), `focus` (from a blur), `type`. A title with one also fades out at the shot's end | at once |
| `titleColor` | shot | `#rrggbb`, the color of `name`'s line, `poster`'s box or `glow`'s light | the style's own |
| `speed` | shot | 0.25 to 4. At 2 the shot plays twice as fast and lasts half as long in the film | 1 |
| `volume` | shot | 0 (muted) to 1 | 1 |
| `look` | shot | `bw`, `warm`, `cool`, `vivid`, `faded` | none |
| `adjust` | shot | `{brightness, contrast, saturation}`, each 0 to 200 percent | all 100 |
| `grade` | shot | color grading over `look` and `adjust`: `{temp, tint, shadows, mids, highs, vignette, grain}`. `temp` (colder to warmer) and `tint` (greener to pinker) are -100 to 100. Each of the three wheels is `{h, s, l}`: towards the hue `h` (0 red, 60 yellow, 120 green, 180 cyan, 240 blue, 300 magenta) by `s` 0 to 100, darker or brighter by `l` -100 to 100. `vignette` and `grain` are 0 to 100. Teal and orange is `{"temp":6,"shadows":{"h":192,"s":46,"l":-4},"mids":{"h":24,"s":16,"l":0},"highs":{"h":36,"s":34,"l":0},"vignette":26}`. Small numbers look best: `s` under 50 | none |
| `fadeIn`, `fadeOut` | shot | seconds from or to black, 0 to 5 | none |
| `move` | shot | a slow move over the shot: `in` (push in), `out` (pull out), `left`, `right` (pan) | none |
| `points` | shot | a move of its own, in place of `move`: up to 100 `{at, zoom, x, y}`, sorted. `at` is seconds of the clip (between `in` and `out`), `zoom` 1 (whole picture) to 4, `x` and `y` the part of the picture in the middle of the frame (0 to 1, left to right and top to bottom; 0.5, 0.5 is its centre). The picture glides between points and holds before the first and after the last; one point alone reframes the whole shot, such as filling a `9:16` film with a wide clip at zoom 3.2 | none |
| `dissolve` | shot | seconds, up to 2: a cross dissolve, the shot before fading out over this one as it starts (the first shot has none; a split keeps it on the first part) | none |
| `between` | shot | with `dissolve`, another way for the shot before to give way over those seconds: `wipe`, `push`, `zoom`, `iris`, `blur`, `light` (a warm light leak), `white` (flash), `black` (dip to black) | a cross dissolve |
| `draft` | shot | `true`: a shot Mobius made that the person is trying and has not kept yet. Leave it as it is | none |
| `music` | cut | `{clip, volume 0 to 1, fadeOut seconds}`: a sound clip that plays under the whole film, looping, and fades out at the end | none |
| `card` | shot | a title card in place of a clip: `{"id":"c1","card":"#1d2b53","in":0,"out":3,"title":"Day two","titleAt":"middle","titleSize":"l"}`, a plain `#rrggbb` colour for `out` seconds (0.5 to 30) under its title, words dark or light to suit it. Leave `clip` out; `speed`, `volume`, `look` and `adjust` don't apply | none |
| `sounds` | cut | up to 50 sound clips placed in the film (a voiceover, an effect): each `{id, clip, at, in, out, volume}` plays its clip from `in` to `out` seconds starting `at` seconds into the film, over the shots' sound and the music; a sound that runs past the film's end fades out with it, and one that starts after it is not heard. Ids `a1`, `a2`… | none |
| `overlays` | cut | up to 50 video clips over the shots (the second picture track): each `{id, clip, at, in, out, place, volume}` shows its clip from `in` to `out` seconds starting `at` seconds into the film, under the shot's title. `place`: `full` (a cutaway over the whole picture, the shot and its sound go on underneath) or a corner, `tl`, `tr`, `bl`, `br` (picture in picture, a third of the width). `volume` is its own sound, 0 (silent) to 1. A drawing from Paint goes over the shots by its picture's name: `"clip":"@paint/The leap"`, `place` `full`, see-through, with `scale` (1 fits the picture, 0.05 to 4), `x` and `y` (its middle from the film's, in shares of the film), `loop`, `shadow` and `whole` (its still layers too), each left out when plain; only pictures with an animation move, and `volume` is that of the sounds under it in Paint. Ids `v1`, `v2`… | none (place `full`, volume 0) |
| `shape` | cut | `16:9`, `9:16` (phones), `1:1` (square). Pictures of another shape sit inside it with black around | the first film clip's own shape (`16:9` with only cards and pictures) |
| `bars` | cut | `true`: black bars above and below, the cinema's 2.39 to 1 | none |

A picture in the project (PNG, JPEG, WebP or GIF; `video.clips` calls it a picture) is a shot like a clip:
`{"id":"s4","clip":"terrace.jpg","in":0,"out":5,"move":"in"}` shows it for `out - in` seconds, as long as you like, whole,
with black around when its shape is another. Looks, `points`, fades and titles are as on a clip; `speed` and `volume`
don't apply, and a picture can't be an overlay. To use a photo from elsewhere, ask the person to put it in the film.

Plain titles are white, or dark where the picture under them is light, with a soft plate where it is busy; there is nothing to set.

A film's length is the sum of each shot's `(out - in) / speed`.

## Making a shot
`video.make_shot` makes new footage from a description with the person's video model. It costs money by the second, unless that model runs on this computer, so say about how much first when making several. It answers at once; the clip joins the project a minute or more later, and `video/<project>/made.json` (read only) says how each is doing: `state` `making`, `made` (with its `clip`) or `failed` (with a `message`). Put a clip in the cut only once it is made.

## Planning a whole film
When someone asks for a film rather than a change to one, call `video.plan_film`: they see every part with its price and press Make it themselves, so never make the parts, change the cut or ask for a go-ahead first. Use their footage where it fits (`video.clips`). Build animations (`motion/`) and 3D scenes (`scene/`, with a camera and an `animation`) before planning, then name their files. Keep `new` shots, and `words` on a `scene`, for what nothing free can show: those cost money. Join a new shot to its neighbours with `joins` when it goes between two places. In a cut, a card with `making` stands for a part still being made: leave it alone.

## Hearing a clip
`audio.analyze` on a clip (`video/<project>/<clip>`) hears its sound: how loud it is (LUFS, for matching clips), clipping, noise, music's tempo and beats (cut on them), and for speech the pauses (good cut points), pace, and who spoke when (Speaker 1, 2... with turn times, for cutting an interview by speaker). `audio.picture` shows the sound with marked times.

## What is said
`video/<project>/words.json`, when it is there, holds what is said in the clips, as written down for the Words panel: `{"version":1,"clips":{"talk.mp4":{"heard":[[0,60]],"phrases":[[1.2,3.4,"Hello."]]}}}`. Each phrase is `[from, to, text]` in the clip's seconds. Read it to find a moment by its words, or to cut a film by what is said: end a shot where a phrase ends and start the next where another begins, never inside one. `heard` is what was listened to; a stretch outside it is unknown, not silent. Do not change the file: the Video app writes it.
