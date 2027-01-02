# Play

Play is Mobius's game engine, and the app over it. The aim is an engine that can one day stand beside
Unreal, so the first game is small and what it stands on is not. This page says what is built, how a game is kept, and
why it is built this way.

**State:** the engine and four games, Lantern Island, Lantern Trail (three levels, and others who move by themselves), Coast Road (a race of cars) and Acorn Wood (flat, made of drawings), in `crates/mobius-play`; and the app, where a game is made from
words or from one that plays, changed while it runs, and shared as a web page.

## What is where

| Path | What it holds |
| --- | --- |
| `crates/mobius-play/world` (`play-world`) | What a game is: its files, places, physics, rules, the one you play, and a player that tries a game by itself. It draws nothing |
| `crates/mobius-play/src` | Drawing, the camera, keys and gamepads, sound, words on the screen, measuring |
| `crates/mobius-play/world/games` | The games' files (the others hold only what Lantern Island has not), also built into the program |
| `crates/mobius-play/world/src/starts.rs` | What a new game starts from: Lantern Island, Lantern Trail, Coast Road, Acorn Wood, Ember Court, Windmill Run, Kiln Yard, or the first island alone |
| `crates/mobius-play/web` | The engine as a web page: what the app shows, and what a shared game is made of |
| `packages/shared/apps/play.json` | Its card: where games are kept, what Mobius does with them, what is checked |
| `crates/mobius-host/src/apps/play` | A game in the workspace (`games.rs`: read, checked, tried, started, shared) and the calls for it (`mod.rs`) |
| `apps/desktop/src/apps/play` | The app: `PlayApp.tsx`, the frame in `PlayGame.tsx`, `PlayPanels.tsx`, a thing's card in `PlayThing.tsx`, what can be put in by hand in `PlayPieces.tsx`, fights and feel in `PlayFight.tsx`, the map of levels in `PlayLevels.tsx`, going back in time in `PlayBack.tsx`, the cards of cars and roads in `PlayDrive.tsx`, those of flat games in `PlayFlat.tsx` with `play-flat.ts` and the way to Paint and back in `play-paint.ts`, the game's files in `play-format.ts` and `play-drive.ts` |
| `crates/mobius-play/maker` | The scripts that made those files, from 3D's own shapes and characters and Music's own song file |

It is a workspace of its own, like `mobius-plugins`, because Bevy needs a newer Rust and a long build that the rest of
Mobius shouldn't wait for. `.github/workflows/play.yml` checks it on Linux and Windows and keeps the Windows program.

## The app

**The game is a page inside the window.** The engine is also built for the web, and the app shows that build in a frame of its
own (`play://`, which Chromium sees as `http://play.localhost`). The plan had been a program of its own with its picture
laid into the window. A page was chosen instead because:

- menus, glass and Ask lie over it as over anything else, where a second program's picture would cover them;
- it is what a shared game is, so what you see while making it is what others get;
- it runs apart from Mobius's own window: a game that stops leaves the rest going, and it can't read your files. It is
  given the game's files and nothing else.

What it costs: a page draws slower than the program does, and has no ray-traced light. The app and the game only talk in small messages
(`src/live.rs`), and the program understands the same ones (`--live`), so a large game can later be drawn by the program
without the app being different.

**Three ways to have a game open:** Build, Rules and Play, in the middle of the bar. What the game is made of is in a row at the
foot while it is built, and what is chosen has a card beside it. The list of everything is under the game's name. While it
is played, the game has the whole window and the bar only starts it again, fills the screen, or opens a field to say what
should be different. Choosing a thing from the list looks at it from a side where nothing stands before it.

**Everything can be made by hand.** Mobius is never needed for it: whatever it writes in a game's files has a place in the app where a
person does the same. *New…*, at the foot, shows what comes with Play (`play-pieces.ts`): shapes to build with, and things that
already do what they are for, with their rules, such as a coin that is counted or a door that wants a key. One that is put in is a kind of that
game like any other. It stands beside what is chosen, or where one looks. The same field takes words for Mobius, when there is one.

**A thing's card has four parts:** what it *does*, how it *looks*, its *place*, and how it *feels*. All but its place are for every one of its kind, and the card says so;
*Change only this one* makes it a kind of its own. What nobody has put down yet, like what is thrown, has a card too, from the list.
*You*, in the bar, is the same for the one who is played: what they can do is a sentence for each key.

**On the picture** what is chosen has a ring to turn it, a square to size it and an arrow to lift it (`grips.rs`). Shift chooses more; they move, turn and are copied
together. *Grid* lets things come to rest on squares, and Ctrl is the other way about. The right button offers what can be done there: copy, paste, something new, play from here.

**What is on the screen while one plays** is laid out where it will be (`PlayScreen.tsx`): hearts, bars, counts, words, buttons and a small map, each
dragged to one of eight places, so that it fits a screen of any size.

**How it feels** is what is seen and heard when something happens: sparks, a shake, time that stops for a blink, and a sound from there (`feel.rs`). Each moment has what
is usual already, so a game feels right before anyone sets it.

**Somebody from 3D moves like a body, not like a film of one.** Standing, walking and running are one flow, mixed by how fast one goes, with both feet in step while it
changes (`model.rs`). What is done once, such as a throw, is done by the arms while the legs run on. Over that (`alive.rs`), each foot is put on the ground that is under it,
the body leans into a turn and into a start, the head looks at who is near, and where a model has no throw, swing or flinch of its own, its arm or back does one.
Bones are found by the names 3D, Mixamo and most engines give them. *How you move*, on the card, says which of the model's moves is for what, and shows each in the game.

**Things hold each other.** On a thing's card, *What holds it* says it stands by itself, turns on a hinge, hangs on a rope or is fixed to something, and what it does then, such as
shutting by itself. Chosen, it has handles on the picture: the hinge is dragged to another edge, a door's two ends show how far it opens, and a rope's end goes to what it hangs from
(`holds.rs`, `play-hold.ts`). A held thing moves with its holder while building, and falls when that is gone while playing. What swings by itself is given back exactly what it loses, so
it goes on for ever and the same each time (`held.rs`). Ready-made ones are under *That moves*. Somebody with no hearts left can go limp (`fallen.rs`, `limp.rs`): a body of fourteen points that
falls as it was pushed, and is in nobody's way.

**Somebody who moves by themselves is a sentence.** Chosen, a shade's card says "It walks its round. When it sees you, it chases you. When it
catches you, you lose a heart." The words with a color are pressed to make them others. On the ground round it are what it sees and where it
walks, with handles to drag. *Try this one* starts you just out of its sight. Sentences were chosen over a diagram of states
because anyone can read them, and because they are what Mobius is told in the same words.

**A rule is as deep as one wants.** It is read as a sentence. Opened, it is words, steps beside each other with a way for yes and one for
no, or code, and the three are the same rule: what is changed in one shows in the others. Only code that says more than steps can
becomes a file of its own, and then the steps say so. While the game is played, the way the rule last went is orange in all three.

**The ground is shaped with a brush.** Ground, in the bar while building, puts nine tools at the foot: Raise, Lower,
Smooth, Path, Road, Grass, Trees, Rocks and Water. The brush is a ring that lies on the ground, and the wheel makes it larger.
Dragging on ground draws; dragging beside it looks round as ever, and the right button goes along. Held still, Raise and
Lower go on. What stands on the ground, and the start, rise and sink with it. Each stroke is one undo. Strokes are kept on
the thing they were done to (`ground`, in `world/src/ground.rs`), not as a picture of heights: a hill goes with its island,
two people's strokes stand side by side in the file, and Mobius can write one. They are worked out to a grid that bends the
thing's own triangles, so what is seen, stood on and planned over are the same. Trees and Rocks are the game's own kinds,
put there as things of their own (`brush.rs` says the places, the app turns and sizes them).

**Levels are a map over the game.** Each is a picture with how hard it is under it: Mobius plays each one when the map is opened, and the bar says how that went,
orange when it is too hard, with where it fell. The ways between them are the rules that lead on, so a way is changed there or in Rules alike.

**Where you left off** is kept on this computer, not in the game's files, which are for everybody who plays it. A shared page keeps it in the browser.

**Checked by itself.** After Mobius changes a game's files, they are read as the engine reads them, and what is wrong is said with
the file and the word. What was wrong before is left out.

**From words.** Mobius starts from a game that plays, changes its files, checks them, and plays the game through before it
says it is done ([docs/agent/play.md](../agent/play.md)). A game is things, places and rules, and its scripts
can reach nothing but the game, so one made by someone else is safe to open.

**Sharing.** One `.html` file with the engine and the game in it. It needs a browser with WebGPU and says so where there is none.
Mobius puts nothing on the internet: you send the file, or put it where you like.

**A road is a line one bends.** With Road in hand, dragging over the ground draws one, and the few points it goes through stay
on it to be dragged; a press between two makes one more, and Delete takes the last one away (`roads.rs`). The land, the kerbs in
its bends and what stands there follow while it is dragged; what would stand in its way goes, and comes back with undo. Its card says what it
is made of, how wide it is, and its race in a sentence.

**A car is a sentence too**: who drives it, and how it goes. "You drive it" makes it the one you play, and the level starts where
it stood. "You can get in and out" leaves you on foot, with F beside its door.

**A flat game is the same world seen from one side.** It is not a second engine: the sheet stands at y = 0 in the world every game has, so rules, minds, levels, going back in
time and Mobius's own player work in it unchanged, and something solid from 3D can stand in it. Its ground is rows of letters in `flat.json`, because a person's change of a square is then one letter, and a
model can read and write a level as it looks (`world/src/flat.rs`).

*Ground*, at the foot, paints squares; drawing over the same again takes them away. Edges and corners fit by themselves, each quarter of a square by what is beside it. While one paints, a dotted line shows how far the one you play can
jump from the nearest edge, worked out from how it really moves. *Near and far*, in the bar, turns the layers to the side, one behind the other; pressed, one has a card that says how far it is and so how fast it goes by.
What one that is drawn does has a strip of drawings each. *Draw in Paint* makes an animation of them there, and what is painted is in the game as soon as it is kept: the game's files hold the painting's name.

**Things can be made of real surfaces.** A material's `made_of` names one of 31 photographed surfaces (`crates/mobius-play/surfaces`, from Poly Haven, CC0), each three
pictures: colour, bumps, and shine (packed as glTF does). They lie beside the engine's page and not in the games, are read when a game first uses one, and stand as their plain colour until
then; a shared page holds the ones its game uses. A game can have its own in `surfaces/<name>/`, which is how a material made in 3D comes in. They are laid by metres, upright on walls, with
the direction of the picture at every corner (a tangent), which is what the bumps need. In the app each part shows what it is made of; its gallery shows a surface on the thing itself while the
mouse rests on it, and nothing is changed until one is pressed.

**People are made in the game.** A kind can say `look.person`: who someone is, as 3D's person maker has it. *New*, then *People*, starts from a face and opens that maker over the game; *Change how they look…* in
someone's card opens it again. The app makes the model (`play-people.ts`, 3D's `sceneGlb`) and keeps it as `models/person-<sum>.glb`, named after all they are, so undoing finds the one before. When Mobius writes or
changes a `person`, the model is made the same way as soon as the game is open. The engine does not read `person`.

**People move as people were filmed.** A kind with bones can say `look.way`: one of twenty ways to stand, walk and run (`crates/mobius-play/ways/`). Each is some minutes of film, and the engine plays no walk over and over:
eight times a second it looks for the moment in them that goes on best from how someone is held, and how their feet move, to where they will be and face in a third of a second, two and three (motion matching, `src/ways.rs`). So they lean into a
start, shorten a step before they turn and take two to stop. What differs between one moment and the next flows away over a tenth of a second, and a foot that is down stays where it was put until it is lifted (`src/gait.rs`). Where the game goes is not
changed by it: it is only how it looks, and a game plays the same with it or without. What someone does besides, a jump or a throw, is their model's own move, over the way or in its place. Runs faster than were filmed are made from the way's own run and a
faster one, leaning into bends. People made in Play are *Relaxed* from the start. `moves.quick` is how heavy the one you play is: 38 gets them to their speed at once, as in most games; 10 is as people do, and shows a way at its best.

**Long hair and skirts go after whoever has them.** What hangs more than about ten centimetres below a head, and what is called a skirt, a dress, a gown, a robe or a kilt, is hung on bones of its own when the model comes in: three below each other in
twelve columns round the head or the hips, each a small weight on a spring (`src/sways.rs`). Hair lies on the shoulders and a skirt is a band round both legs, pushed out by whichever is farthest. It is drawn as any body with bones is, so it costs
some hundreds of small sums for each person and frame and no shader of its own. It is only how it looks, and is worked out from the picture's own time, not the game's. `look.sways`, *How loose hair and skirt are* on the card, is how far they go.
What it does not do: one column does not know the one across from it, hair does not know a wall, and a jacket's tails or a cape stay as they are.

**People say their lines aloud.** A kind has a `voice` (`crates/mobius-play/world/voices.json`: whose, and like what: a robot, a giant, someone on a radio). Mobius's own voice says each line once, on the person's computer and at no cost, when the
line or the voice is new; the sound is kept in the game as `voices/<hash>.ogg`, named after the voice and the words, so going back finds the old one and a shared game needs no voice of its own. The engine plays it from where the speaker stands and turns
the song down meanwhile. The mouth goes by the sound: how much of the sound has been is how much of the words, and how loud it is how far the mouth opens. Where the voice isn't set up, or a line is put together while one plays, the words are only read.

**Faces show how someone feels.** There are ten moods (`crates/mobius-play/world/moods.json`), each so much of the shapes a face comes with. What a face shows is, first, what a rule said (`feels`), then what someone is doing: who notices you looks
surprised, who chases you angry, who flees afraid, who talks to you glad. Then `look.mood`, chosen among ten faces on the card. While someone speaks, the mouth belongs mostly to the words. One mood goes over into the next in about a third of a second.
Where skin folds, lines come and go with it: across the forehead, between the brows, beside the eyes and from the nose to the mouth. Nobody draws them: they are worked out from where the shapes move that very face (`src/lines.rs`), kept as one picture with
the four kinds in its four channels, and the shader bends the light by them, each as much as the face folds there. They are deeper in someone older. The engine puts the picture where a material has its occlusion, which skin made in Play does not use.
What it does not do: a wrinkle does not move the outline of a face, and the blood does not rise in a cheek.

**Objects can be made by rule.** A kind can say `look.made` in place of `look.objects`: what it is (one of `crates/mobius-play/world/makers.json`: barrel, chair, rock, stone wall and so on), how it is set, what its parts are made
of, and a number that makes it another one of them. The engine works its shapes out as the game is read (`world/src/make.rs`), the same on every computer, and what is solid of it, which is simpler; so a barrel in a game's files is a line and not
half a megabyte. Boards are single shapes with broken, uneven edges, a little crooked, each with its own piece of the picture along its grain; what is turned is a line taken round; a rock is a ball split along planes and weathered. In the app
*Objects*, beside the pieces, puts one in with one press, and its card has a slider for each thing there is to set (`PlayMake.tsx`), seen on it as they move. On the picture it is pulled at by the dots on its top, end and side
(`src/pulls.rs`), which change the same settings, so that a longer fence has more pickets and not wider ones. A new maker is a function in `make.rs`, its entry in `makers.json`, its line in `docs/agent/play.md` and its picture in `apps/desktop/src/assets/makers`.

**Surfaces can be made.** *Make a new one* in the gallery opens 3D's material maker (`PlayMaker.tsx`), and what it makes is a surface of the game's own: `surfaces/<name>/` with its three pictures, 1024 dots wide as those that come with Play,
and `recipe.json`, which opens it there again. A changed one is a new folder whose recipe says which it `was`, and it takes that one's place wherever it was used: one step to undo, since only texts change. The one before is left out of the
gallery. Mobius writes only the recipe; the pictures are made when the game is open.

**Skies can be photographed.** A sky's `real` names one of 11 (`crates/mobius-play/skies`, from Poly Haven, CC0), the whole way round. It is what is seen, and what everything is lit by from all
sides; read and shared as surfaces are, with its colours painted until it is there. Its own sun was taken out of it, and the game's shines in its place with shadows, so the sun can be moved: round, the
whole sky turns with it, which costs nothing; up and down, the picture is bent so that what shone round the sun goes along and the land at its foot stays. *Light*, beside *Picture* in the game's card,
has the skies as small pictures, seen in the game while the mouse rests on one, and the sun has a handle on the picture, on a ball round what one looks at.

**People are skin and hair.** `src/flesh.rs` knows both by the names of a model's materials (Skin, Face, Hair, Brows, Lashes), and our copy of `bevy_pbr` lights them: light goes into skin and comes out redder a little further on, as far as the face is round
there, and along a hair it goes off it, through it and back from inside it. Hair made of strands gets which way each goes, rounder bends, darker roots, and fewer and wider strands further off. Without a graphics card it is the same light, drawn slowly.
Edges come out fine because each picture is put together with the ones before it (temporal anti-aliasing) and sharpened a little; flat games and plain light keep the older way. `src/face.rs` moves a face that has shapes by the usual names (`jawOpen`,
`eyeBlinkLeft`) and eyes on bones (`LeftEye`, `RightEye`): it blinks, its eyes go to who it looks at before its head does, its mouth makes the letters of what it says, and it smiles when you win.

**It is seen with a camera.** A game's `lens` (`world/src/lens.rs`, `src/lens.rs`) says what is in focus (`you`, a thing, or so many metres off) and how soft the rest is, how bright it comes out in stops, the glow, dark corners and
grain, how much what moves is smeared, and a film look. The look, corners and grain are one pass over the finished picture (`src/film.wgsl`), so they are there without a graphics card too; the blurs are Bevy's own. How soft far things get is given
as a part of the picture's height, and how open the lens is follows from it, so that the same number looks the same near and far, in a small window and a large one. While one builds all is sharp, unless the card is open. Its small
pictures are of the game itself, taken with each look (`Glance`).

**Skies can be made.** A sky's `made` says the time of day, the clouds, the haze and the wind, and the rest follows by rule (`world/src/air.rs`, `src/skymaker.rs`, `skymaker.wgsl`): what the air leaves of the sun's light, the
sky's blue and its red evenings (Rayleigh, dust and ozone, as in Hillaire 2020), clouds as real bodies the light goes through, the moon and the stars. The graphics card draws it into the same kind of picture a photographed
sky is, a sixteenth of its dots at a time, over some seconds, so everything that works with those works with it, and a sky that stands still costs nothing once it is drawn. In the wind it goes on being drawn. The sun's
colour and how strong it is come from the same air, so a low sun is red and a covered one casts no shadow. In the app it is *Make your own sky* in *Light*: one begins from one of eight, sets the time of day, or drags the sun on the
picture, and changes the clouds. `time` decides how high the sun stands, unless the game's `sun` says a `height`.

**Light bounces.** What the sun, the sky, lamps and glowing things light lights what is round it (`src/bounce.rs`, `bounce.wgsl`), worked out while one plays, so a door that opens lets the day in and nothing
is made ready beforehand. Round whoever is played, 32 m wide and 12 m high, space is cut into cubes of 25 cm. What stands in each, and its color, comes from the things' shapes; the graphics card then sends 32
rays from an eighth of the cubes each frame, takes what earlier frames found for what the hit things give on, and evens it out over time, so light goes on bouncing. Once nothing changes it stops and costs
nothing, and a slow card is given fewer rays. What it finds is handed to Bevy as an irradiance volume, for which the copy of `bevy_pbr` here has a few lines of our own (`bevy_pbr/OURS.md`). Past its edge, and on a computer without a graphics
card, the sky lights everything as before. Walls thinner than a cube still hold light back; what is smaller than one, like a table leg, throws no soft shadow of its own. Characters are lit by it and do not
give light on. `"bounces": false` turns it off, and so does *Light bounces off things* in *Light*. In the dark the eye opens a little, as the camera measures how bright the picture is.

**Pictures can be written.** An `.svg` in `pictures/` is drawn to dots when the game opens (resvg), so Mobius can make a flat game's pictures with the same file tools as the rest. Nothing in it can name another file.

## Bevy, or wgpu directly

Both were tried with the same scene: 10,000 moving boxes under one sun with shadows. **Bevy 0.20.1** was chosen.

| | wgpu directly | Bevy |
| --- | --- | --- |
| Program | 5.5 MB | 59 MB |
| Built from nothing (4 cores, busy) | about 1 minute | about 11 minutes |
| Already there | Triangles on the screen | Shadows, light from the sky, bloom, soft shade in corners, animation, models, sound, gamepads, text; ray-traced light and very detailed models as experiments |

The boxes were drawn by a processor, with no graphics card, so their speeds say nothing about a real computer and are
not used here. What decided it is the last row: that is years of work, and it is where a game starts to look good.

Bevy changes in ways that break things every few months, so:

- its version is fixed exactly (`=0.20.1`) and only `src/` uses its drawing;
- a game's files never name anything of Bevy's;
- `play-world` uses only Bevy's store of things (`bevy_ecs`), so the rules, the physics and the tests don't move when
  the drawing does.

## How a game is kept

A folder of small text files, so that two people, or a person and Mobius, can change parts of it at once.

In the workspace the first is the page itself, `play/<folder>/<name>.json`, and the rest is in `<name> files` beside it.

| File | What it says |
| --- | --- |
| `game.json` | Name, version, who you play, where you start, how you move, the camera, the sky, the music |
| `kinds/<name>.json` | One kind of thing: its look (3D's own objects and materials, with a picture from `pictures/` repeated over them, or made of a surface, or a glTF model), its light, and its body: nothing, stays, or falls |
| `squares/<x>_<y>.json` | What stands in one square of the world: which kind, where, which way, how large, and where it travels |
| `rules.json` | What happens when: touches, all lit, jumped on, seen, falls below, every so often; then light, play, count, say, vanish, hearts, wait, choose, go back, go to a level, win |
| `scripts/<name>.js` | What a rule does, as code |
| `levels/<name>/` | Another place of the game: its `level.json` (name, start, sky, music) and its own squares |
| `models/`, `sounds/` | glTF (`.glb`), Ogg |

Distances are in metres and z is up, as in 3D. A file with a word it doesn't know is refused with the file and the
word, so that a mistake is seen when it is made.

## Where it is seen from

A game is seen from behind the one you play, from above, from the side, or through their eyes (`camera.view`,
`crates/mobius-play/src/camera.rs`). What the game does not say is as usual for that view.

- It is chosen from four small pictures of the game itself as it begins. A camera nobody looks through takes them, one
  after the other (`{"do":"views"}`), and only again when something that is seen has changed.
- From above and from the side the camera keeps its way, so a key always goes the same way on the screen, and it does
  not come nearer for a tree that stands between.
- Through their eyes a press gives the mouse to the game, and Escape gives it back. Who you play is not drawn.

## Cars, roads and races

- **A car** (`world/src/drive.rs`) is a box on springs, one under each wheel, in the same physics as everything else. Any kind can be
  one: its wheels are found from its shapes, and where there are none it stands on four that are not seen. How far its front
  wheels turn grows less with speed, and its back holds a little less than its front, so it slides before it turns over.
  One that lies on its roof is put back on its road.
- **A road** (`world/src/road.rs`) is a stroke of the ground like the others, so it goes with its island. It levels the land
  under it and eases it down at its sides.
- **A race** (`world/src/race.rs`) belongs to its road. The others drive by the same wheels and the same physics as you, and are not pulled
  along when they are behind. Coming in ends the game unless a rule waits for it (`finishes`).
- The engine and the tires are heard as sounds made while one drives, not from files.

## How it runs

- **Steps.** The world moves in steps of a sixtieth of a second, whatever the screen does. The same keys give the same
  game, to the last bit, on every run. What is drawn lies between the last two steps.
- **Places** are 64-bit numbers, drawn from a point near the camera, so things far out don't shake.
- **Squares** near the player are loaded and far ones let go. What was changed in them is remembered.
- **Rules** become small steps that can touch the game and nothing else.
- **Scripts** are a small part of JavaScript read by the engine itself (`world/src/code`), not by a JavaScript engine: so one can wait
  in the middle, is stopped when it goes round for ever, gives the same game on every run, and is gone back to in time with the rest.
  It reaches the game's own words and no files, no network and no clock.
- **Changed while it runs.** A changed file is taken between two steps. You stay where you are, and what is lit, found and
  counted stays so. A change that has a mistake in it is refused whole, and the game goes on as it was.
- **Trying itself.** `--try` plays a game without a window: it finds the ground, plans the way with jumps, and presses
  the keys a person would. If it wins, the game can be won. If it doesn't, it says where it stopped. This is how Mobius
  will test a game it makes.

**When nobody sees it.** Chromium goes on calling a page visible while Mobius is minimized or in the tray, so the window says so itself (`away` in its state, `window_state` in mobius-shell). The game is then
told to rest: it falls silent, and its page holds back its frames (`web/play.js`), so it uses no graphics card. What it is told meanwhile gets a few frames each, so a change Mobius makes is still taken.
In a window of its own the game does the same when that window is minimized or wholly covered (`src/rest.rs`).

## Running it

```text
cd crates/mobius-play
cargo run --release                        play Lantern Island
cargo run --release -- <folder>            play another game's folder
cargo run --release -- --try               can it be won?
cargo run --release -- --measure 30 --out speed.json          how fast is it here?
cargo run --release -- --measure 30 --many 10000              with 10,000 more things
cargo +1.97.1 test -p play-world           the rules, the physics and every start
node web/make.mjs <folder>                 the web page, into a folder
cargo run --release -- --film pictures --seconds 10           a picture for each frame, without a window
```

`--measure` plays the game by itself, without waiting for the screen, and writes the time of the middle frame, of the
slowest one in twenty and one in a hundred, and the longest, with the graphics card's name. `--size` is in the
screen's own dots, however Windows scales it. What the self-playing player spends thinking is given apart, since a
person's game has none of it.

## What the other apps make

**3D.** "From 3D…" takes a scene, or any `.glb` file, into the game (`play-model.ts`). The file goes in `models/` as it is, stood on
the ground, and made ten, a hundred or a thousand times smaller when it came in centimetres or millimetres. Its front
(glTF's +z) is the game's 0 degrees. What it is solid as is written in its kind: a shape of at most about 600 triangles for each
part, a box where a shape cannot be made that light, and an upright cylinder for what has bones. So are its moves and how fast
each goes, which 3D writes in the file; the engine finds them by the words in their names, as most tools name them, and
matches the walk or run to how fast one goes, so that feet do not slide (`model.rs`). One that can walk can be who you play.
Files packed with Draco or meshopt are refused with a sentence. 3D's lighter copies for far away are not used yet.

**Music.** Every game has the sounds in `crates/mobius-audio/game-sounds` without carrying them (`sounds.rs`); one of its own with the same
name comes first. Steps sound as what is under the feet, which the kind says (`ground`), and losing a heart is heard where no rule
makes a sound of its own.

## Going back in time

While a game is played in the app, `play_world::back` keeps what may be otherwise a moment later, four times a second for two
minutes: where you are, what moves and what it is about, what fell and how fast, what was lit, taken and counted. It keeps no
copy of the physics, so what touched may settle a hair differently. Looking at a moment puts the game in that state and
stands it still; playing on forgets what came after. A game changed meanwhile goes on as its files are now: what was moved is
where it was put, and everything else is as it was. Each fall is kept with the ground that was not reached, for "Move it
closer". A page that is shared keeps nothing of this.

## How fast it is

Measured on 2026-12-25 on a laptop with an RTX 4080 (Vulkan, mains power, 30 seconds each, without waiting for the
screen). No slower computer has been measured.

| Pixels | Things | Frames a second | 99 in 100 frames under |
| --- | --- | --- | --- |
| 2240 x 1260 | 104 | 369 | 3.9 ms |
| 4480 x 2520 | 104 | 141 | 10.4 ms |
| 2240 x 1260 | 10,140 | 195 | 8.1 ms |

With 10,140 things the longest frame was 115 ms. The likely cause is the self-playing player's first look at so large a
world: without a window that took 72 ms on a cloud processor, where the longest step of the game after the first took
2.4 ms. Starting such a game again takes about 50 ms there.

## The road

Each step is a game that plays, and shows what the next one needs.

1. **Lantern Island**, steady on a real computer. *Done: see How fast it is.*
2. **Making and changing:** the app, the rules as sentences, Mobius making a game from words, sharing it as a page. *Built;
   not yet tried on a real computer.*
3. **A real small game:** several levels, others who find their way, menus, saving, flat games drawn in Paint.
4. **A good-looking one:** real light, weather, water, plants, blended movement.
5. **A big world:** land shaped by hand or by Mobius, far things drawn simply, very detailed models.
6. **For studios:** online play, a team on one game, scripts with debugging, measuring what is slow.
7. **Side by side with Unreal:** the same scene in both on the same computer. Until then nobody says Play matches it.
