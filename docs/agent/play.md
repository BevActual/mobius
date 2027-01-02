# Play: a game's files

A game is a page and the folder beside it. Start a new one with `play.start` (it copies a finished game that plays), then
change its files with the file tools. When it is open, what you write is in the game at once, while the person plays.

| File | What it says |
|---|---|
| `play/<folder>/<name>.json` | The game: who you play, where you start, how you move, the camera, the sky, the music |
| `play/<folder>/<name> files/kinds/<kind>.json` | One kind of thing: how it looks and what it is to the touch |
| `…/squares/<x>_<y>.json` | What stands in one square of the world |
| `…/rules.json` | What happens when |
| `…/scripts/<name>.js` | What a rule does, as code, where words can't say it |
| `…/levels/<level>/level.json`, `…/levels/<level>/squares/<x>_<y>.json` | Another place of the same game: what it is called, where one starts, and what stands there |
| `…/flat.json`, `…/levels/<level>/flat.json` | In a flat (2D) game: its painted ground, and what lies behind and before it |
| `…/pictures/*.svg` | Pictures you write yourself, for a flat game or over things |
| `…/models/*.glb`, `…/sounds/*.ogg` | Models, and sounds of the game's own. Pictures can be `*.png` and `*.jpg` too. You can use the ones that are there, not write new ones: a person brings a model in with From 3D… in Play |

Work in this order: `play.start`, `play.check` (what there is and where), your changes, `play.check` again (it names the
file and word that is wrong), then `play.try`, which plays the game itself and says whether it can be won. If it gets
stuck, put right what stops it, and only then say the game is done. Every file keeps `"version": 1`. A word a file does not know
is an error, so use only what is here.

Distances are in metres, **z is up**, angles in degrees counted to the left from +x. The person is 1.6 m tall.

## The game

```json
{"version":1,"name":"Lantern Island","play":"explorer","start":[0,0,0.05],"facing":40,
 "moves":{"speed":4.2,"jump":1.2},"camera":{"view":"behind","back":7,"down":20,"wide":46},"music":"evening",
 "sky":{"top":"#3d5cae","middle":"#a98fd0","horizon":"#ffc08e","below":"#5f58a6","strength":0.8,"clear":210,
        "sun":{"from":215,"height":19,"colour":"#ffc58f","strength":1}}}
```

**The sky.** A game that should look real has a photographed one: `"sky":{"real":"small-clouds"}` is enough, for it brings its own light, sun and colours. There are `clear-day`, `small-clouds`,
`overcast`, `misty-morning`, `sunrise`, `red-sunset`, `moonlight`, which are only sky, and `mountains`, `autumn-meadow`, `storm-coming`, `sunset-by-the-sea`, which have land all round, for a game on
level ground. Anything beside `real` changes it: `"sun":{"from":215,"height":19}` moves its sun (degrees to the left of +x, and over the horizon), and the sky goes round with it; `"clear":200` is haze.
What is lit lights what is round it, so a room is bright by its window and a red wall reddens the floor: nothing has to be said for it, and no lamps are needed to make up for it. `"bounces":false` turns it off.
Or the sky is made, with the time and the weather one wants, not those of a photograph: `"sky":{"made":{"time":17.5,"clouds":0.5,"tall":3.5,"thin":0.3,"haze":0.2},"sun":{"from":215}}`. `time` is 0 to 24 o'clock and says how
high the sun stands (at night the moon, with stars); `clouds` how much of the sky they cover, `tall` and `low` how tall they are and how low they hang in km (usual 1.6 and 1.2), `thin` the thin ones high up, `haze` and `wind`
(0 to 1 each), and another `seed` is other clouds. A storm: `"clouds":0.97,"tall":5,"low":0.7,"haze":0.3`. A calm summer day: `"clouds":0.4`. Sunlight, colours and how far one sees follow from it: leave them out.
Without `real` or `made` the sky is painted in the four colours, which suits a game drawn in plain colours.

`lens` is how it is photographed, beside `camera`: `"lens":{"look":"cinema","much":0.8,"focus":"you","blur":0.4}`. `look` is `golden`, `cold`, `faded`, `bleached`, `vivid`, `cinema` or `black-and-white`, `much` how much of it. `focus` is `you`
(through the eyes: what one looks at), a thing's id, or metres; without it all is sharp. `bright` is stops (-4 to 4), `glow` (usual 0.3), `corners`, `grain` and `smear` (what moves) go from 0 to 1, and `"adapts":false` stops the eye getting used to
the dark. Say only what is asked for: a little goes a long way.

`camera` has a `view`: `behind` (usual), `above`, `side` (the way one faces at the start is to the right: lay the level out along
it) or `eyes` (through the eyes of who you play). `{"view":"side"}` is enough; `back`, `down` and `wide` change what is usual.
`play` is a kind. `start` is where the feet are: just above ground. `jump` is how high a full jump goes. `clear` is how far
one sees. Day: a blue `top`, pale `horizon`, sun `height` 45, `strength` 1. Night: dark colours, `strength` 0.7, sun 0.4.

**What can be reached.** With speed 4.2 and jump 1.2 a running jump is sure to cross 2.2 m to the same height, and 1.7 m to ground
0.7 m higher. Steps up to 0.3 m are walked up, and slopes up to 50 degrees. Leave some room: make gaps at most 1.8 m.

## Things in a square

```json
{"version":1,"things":[
 {"id":"plank-1","kind":"plank","at":[3.5,1.6,0.1],"turn":[0,0,23]},
 {"id":"raft-1","kind":"plank","at":[20,4,2],"size":1.5,"travels":{"by":[0,6,0],"seconds":8}}]}
```

A thing's file is that of the square its `at` is in: a square is 64 m wide unless the game says `"square"`, so `0_0` holds x and y from
0 up to 64, and x = -3, y = 5 is in `squares/-1_0.json`. Each `id` is used once in its level. `size` makes it larger or
smaller. `travels` moves it there and back, `seconds` for both ways, and it carries who stands on it.

## Somebody who moves by themselves

A kind with a `mind` is somebody: a shade, a fox, a keeper. All of the kind do the same; where each walks is its own.

```json
{"version":1,"name":"Shade","look":{"objects":[…]},
 "body":{"as":"stays","solid":[{"kind":"cylinder","at":[0,0,0.55],"scale":[0.4,0.4,0.55]}]},
 "mind":{"alone":"round","sees":6,"then":"chases","after":"goes_home","speed":3}}
```

- `alone`, what it does by itself: `round` (walks to the places in its thing's own `"round":[[2,1,0],[4,-1,0]]`, given from
  where it stands, and back), `stands`, or `wanders`.
- `sees`, how many metres it sees you from, unless something solid is between. `then`: `chases`, `flees`, `follows`, `talks` (give `"says":["Hello"]`),
  `throws` (give `"throws":"snowball"`, a kind), `calls` (the others of its kind come too, and it chases), or `nothing`.
- Who talks can be heard: `"voice":{"of":"walter","high":-1,"pace":0.95}` in its kind, beside `mind`. `of` is one of: `walter` (an old storyteller), `victor` (a deep narrator), `hank` (a rough sailor), `bm_george` (deep and grown up), `bm_lewis` (deep and calm), `miles` (smooth, late at night), `edmund` (a proper butler), `theo` (a thoughtful professor), `marcus` (a coach who spurs you on), `am_michael` (warm and friendly), `ben` (cheerful and easygoing), `am_puck` (young and lively), `toby` (an awkward teenager), `rose` (a grandmother), `af_sarah` (clear and grown up), `bf_isabella` (clear and polished), `claire` (reads the news), `af_heart` (warm), `serena` (slow and soothing), `luna` (a whisper), `zoe` (bubbly), `bf_lily` (young and soft), `pip` (playful and curious). `"like"` makes it `robot`, `giant`, `monster`, `ghost`, `goblin`, `mask`, `radio`; `high` is in half tones, -6 to 6. Mobius makes the sound of each line by itself while the game is open in Play, for what stands written in `says`, `speaks` and `speak(…)`; never write anything in `voices/`. Lines with a count in them are only read.
- `after`, once it has lost you: `goes_home` or `stays_there`. `speed` in metres a second: below the person's, or nobody gets away.
- Its look faces +x, and its `solid` is one simple cylinder. It stays on the ground it can walk to, so leave it 4 m or more.
- What happens when it reaches you is a rule: `{"when":{"touches":{"what":"shade"}},"do":["lose_heart"]}`, and for something thrown the
  same with what is thrown. `{"when":{"lands_on":"shade"},"do":[{"vanish":"it"}]}` lets one jump on it.

## Rules

```json
{"version":1,"rules":[
 {"when":{"touches":{"what":"lantern","first_time":true}},"do":[{"light":"it"},{"play":"chime"},{"count":"lanterns"}]},
 {"when":{"all_lit":"lantern"},"do":[{"light":"lighthouse"},{"say":"The lighthouse shines"},"win"]},
 {"when":{"falls_below":-9},"do":[{"play":"back"},"go_back"]}]}
```

- **When**: `touches` a kind (`first_time`: once for each); `counted` `{"what":"coins","reaches":10}`; `all_lit` a kind;
  `falls_below` a height; `lands_on` a kind (jumped on from above); `sees` a kind (one of them has seen you);
  `every` so many seconds; `finishes` a race in this place or better (1 is first). `"if"` beside `when` holds one more of these that must be so, or one that is only asked: `lit` (`"it"` or a kind), `hearts_left` (that many or fewer), `chance` from 0 to 1:
  `{"when":{"touches":{"what":"gate"}},"if":{"all_lit":"lantern"},"do":[{"go_to":"night-watch"}]}`. Always keep a `falls_below` rule with `"go_back"`, lower than the lowest ground.
- **Do**: `light`, `dark`, `vanish` a kind or `"it"` (what was touched); `play` a sound: one in `sounds/`, or one every game has (`break` `button` `checkpoint` `coin` `door-close` `door-open` `explosion` `gem` `hit` `hurt` `jump` `land` `locked` `lose` `pick-up` `power-up` `splash` `swing` `win`); `count` a name of your own;
  `say` words; `"go_back"` (to the last firm ground), `"back_to_start"`; `"keep"` (from now on one starts again here); `"lose_heart"`, `"gain_heart"`; `go_to` a level; `"win"`. A game can be won only if some rule says `"win"`.
  Also `take` `{"what":"keys","how_many":1}` from a count; `runs_away` a kind with a `mind` or `"it"`; `feels` `{"who":"it","mood":"angry"}` is how somebody's face looks from now on (`who` is `"it"`, `"you"` or a kind; the moods: `calm` `glad` `laughing` `serious` `angry` `sad` `surprised` `afraid` `disgusted` `tired`); `speaks` `{"who":"it","words":"It is locked"}` lets somebody say it, over their head (`"it"`, `"you"`, or a kind: the nearest of them);
  `"shake"` the picture; `wait` seconds before what comes after; and
  `{"choose":{"if":{"counted":{"what":"keys","reaches":1}},"yes":[{"take":{"what":"keys","how_many":1}},{"vanish":"it"}],"no":[{"say":"It is locked"}]}}`.
- Nearly everything is said this way, and the person can read and change it. Only what these words can't say (things put in places that are worked out, lists, sums) is code:
  `"do":[{"run":"open-the-doors"}]` and a file `scripts/open-the-doors.js`.

## Fighting, throwing and waves

What the one you play can do besides running and jumping is in its kind: `"can":[{"key":"left click","to":{"throw":{"what":"spark","speed":17}},"rest":0.25},{"key":"shift","to":{"dash":{"far":4}},"rest":1}]`.

- `to` is `throw` (`what`, a kind; `"at":"ahead"` goes the way one faces, else where the mouse is; `"drops":true` falls as it flies), `swing` (`reach`, `takes`), `dash` (`far`), `"block"`
  (while held, what comes from ahead does not hurt), `"carry"` (picks up what `falls`), or `make` (`{"what":"wall"}`). `rest` is how many seconds until it can be done again.
- Keys: `left click`, `right click`, `shift`, `ctrl`, `tab`, `enter`, `1` to `9`, and letters except w a s d r. Use each once.
- Anything can have hearts: `"hearts":{"has":2,"takes":{"spark":1},"then":"bursts","leaves":"coin"}`. `takes` is how many each thrown kind takes (none named: one each); `then` is `bursts`, `vanishes`,
  `stays` or `goes_limp` (falls over like a body and lies there for `"lies":6` seconds); `leaves` a kind where it was. The game's own `"hearts":5` are those of the one you play.
- More come while one plays: `{"when":{"every":4},"do":[{"make":{"what":"slime","at":"gate","most":8}}]}`. `at` is `"it"`, `"you"` or a kind, any one of them; `most` is how many there may be at once.
- **When** also: `hits` a kind (you hit one), `runs_out` a kind (it has no hearts left), `pressed` a key. **Do** also: `make`, and `hurt` a kind or `"it"`.
- To start from one that has all this: `ember-court`.

## What holds a thing

A thing in a square can be held, and then it moves freely whatever its kind says, and pushes or throws whoever is in its way. `kg` in its kind's `body` says how heavy it is.

```json
{"id":"door","kind":"door","at":[9,0,0],"held":{"by":"hinge","to":"frame","at":[0,0.5,1],"opens":[-100,100],"shuts":true}},
{"id":"ball","kind":"ball","at":[14,0,0.5],"held":{"by":"rope","to":"stand","at":[0,0,1.2],"from":[0,0,4.3],"swings":50}}
```

- `by` is `hinge`, `rope` or `fixed`. `to` is the id of what holds it; without it, the world does. When that vanishes, the thing falls.
- `at` is where on the thing it is held, from its own place. A hinge turns round `axis` (`[0,0,1]`, upright as a door; `[1,0,0]` as a mill's sails; `[0,1,0]` as a seesaw).
- A hinge: `opens` how far both ways in degrees; `shuts` by itself; or `spins` so many times a minute, or `swings` to and fro so many degrees. `hard` from 0 to 1, how stiff it is.
- A rope: `from` where it is tied above, from the thing's place; `long` in metres (else just tight); `thick`, `colour`; `swings` keeps it going, along the way the thing faces.
- A thing on a hinge goes through what never moves: a door does not catch on its frame, and a wall does not stop it, so `opens` has to.
- Turning bars, swinging balls and doors only push. To cost a heart, say so in a rule: `{"when":{"touches":{"what":"ball"}},"do":["lose_heart"]}`.
- To start from one that has all this: `windmill-run`.

What is on the screen is the game's `screen`; without it, hearts and what is to be lit are shown:

```json
"screen":[{"show":"hearts","at":"top left"},{"show":{"bar":{"rest":"shift"}},"at":"top left","name":"Dash","colour":"#7fb2ff"},
  {"show":{"bar":{"hearts":"slime-big"}},"at":"top","name":"Big slime"},{"show":{"number":"coins"},"at":"bottom left"}]
```

`show` is `hearts`, `bar` (`hearts` of a kind, there while it fights; `rest` of a key; `count` `{"what":"coins","full":10}`), `number` a count, `words` (`"Wave {wave}"`, a count between { and }), `button` `{"key":"shift"}`, or
`map`. `at`: `top left`, `top`, `top right`, `left`, `right`, `bottom left`, `bottom`, `bottom right`.

How it feels is usual unless a kind says so: `"feels":{"ends":{"show":"burst","much":1,"shakes":0.6,"stops":0.1,"play":"explosion"}}`. The moments are `hits`, `hurt`, `ends`, `comes`, `always` for any kind and `throws`, `swings`, `dashes`, `lands` for the one you
play. `show` is `nothing`, `sparks`, `burst`, `smoke`, `dust`, `splash` or `fire`; `much` and `shakes` go from 0 to 1, `stops` is seconds. A fire is `"always":{"show":"fire"}`, and a light with `"always":true` burns from the beginning.

## Hearts and levels

`"hearts":3` in the game gives the person three. `"lose_heart"` takes one and pushes them away; with none left one is back where one last started, with all of them again.

The place the game starts in is the game itself, and `"level":"First Light"` names it. Each other is a folder:

```json
{"version":1,"name":"Snow Harbor","start":[0,0,0.05],"facing":40,"sky":{…},"music":"evening"}
```

in `levels/snow-harbor/level.json`, with its own `squares/`. Kinds, rules, models and sounds are the whole game's. A rule with `"in":"snow-harbor"` is
only for that level, and `"in":"first"` only for the one the game starts in. One gets on with `{"go_to":"snow-harbor"}`. Each level needs a way on, and the last one says
`"win"`. Give a new level its own light and one thing the others don't have. What was lit and found stays so when one comes back.

`play.try` plays all of it, or one `level`, and says for each how long it took and where it fell or was caught. Later levels may be harder; one where it
falls more than about five times is too hard.

## A kind

```json
{"version":1,"name":"Lantern",
 "look":{"objects":[
   {"name":"post","kind":"cylinder","at":[0,0,0.5],"scale":[0.04,0.04,0.5],"material":{"colour":"#4a4038","rough":0.7}},
   {"name":"glass","kind":"sphere","at":[0,0,1.1],"scale":[0.16,0.16,0.2],"smooth":true,"lit":{"colour":"#ffd27a","emit":9}}],
   "light":{"at":[0,0,1.1],"colour":"#ffc46a","power":900,"far":7}},
 "body":{"as":"stays","near":0.9}}
```

- **Objects** are 3D's: `kind` cube, sphere, cylinder, cone, torus, plane; `scale` is **half** the size for a cube and the radius for
  round ones, so a cube with `scale` [1,1,1] is 2 m wide; `at` its middle; `turn` about x, y, z; `material` colour, metal,
  rough, emit; `"modifiers":[{"type":"bevel","width":0.03,"segments":2}]` rounds edges. A thing stands on its `at`, so
  build upwards from z = 0, but ground has its **top** at z = 0. `lit` is how an object looks once a rule lights the thing.
- **Light** is on once the thing is lit: `power` 900 for a lantern, 60000 for a lighthouse; `far` is how many metres it reaches.
- **For a game that should look real**, an object is made of a photographed surface in place of a colour: `"material":{"made_of":"old-brick"}`. It brings its own colours, bumps and shine.
  There are wood: `old-pine`, `parquet`, `oak`, `dark-wood`, `worn-table`, `gray-planks`, `old-planks`; brick and plaster: `old-brick`, `red-brick`, `washed-brick`, `white-brick`, `plaster`, `worn-plaster`, `clay`; stone and ground: `stone-tiles`, `concrete`, `slate`, `forest-floor`, `gravel`, `dry-grass`, `mossy-ground`, `rock`, `sand`, `marble`; metal and cloth: `tread-plate`, `painted-metal`, `rust`, `iron-sheet`, `leather`, `wool`, `patterned-cloth`. Each already has its true size, so leave `across` out unless it looks too large or small.
  `bumps` and `shine` are 1 as it was photographed, 0 to 2; `tint` is a colour over it (`"#d8c8a8"`), light ones only. Do not mix surfaces and plain bright colours in one place. On things
  close by, give a cube a small `bevel`, since no real edge is sharp. The ground's top can have one too.
- **Everyday objects that should look real are made by rule**, not built from shapes: `"look":{"made":{"what":"barrel","another":7,"set":{"high":1.1,"worn":0.8},"of":{"hoops":{"made_of":"painted-metal","tint":"#d8b060"}}}}`.
  Every board has worn edges and a grain of its own. Say only what is otherwise than usual. `another` is any whole number: another number is another one of them, so give each kind its own, and two or three kinds of a rock or a
  crate where many stand. `of` is a whole material in place of a part's own. Its body is solid as it is made: leave `solid` out. Fronts look along -y. Lengths are in metres, shares 0 to 1, angles in degrees; the usual in brackets:
  `barrel`: high 0.3-2 (0.85), belly 0-0.35 (0.16), wide 0.3-1.2 (0.6), staves 8-28 (18), hoops 0-8 (4), worn 0-1 (0.35); of wood, hoops.
  `crate`: wide 0.2-2.5 (0.6), long 0.2-2.5 (0.6), high 0.2-2.5 (0.6), braces 0-2 (1), worn 0-1 (0.5); of boards, frame.
  `bucket`: high 0.15-0.8 (0.32), opens 0-0.6 (0.2), staves 8-24 (14), handle 0-1 (1), worn 0-1 (0.35); of wood, hoops.
  `vase`: high 0.08-1.6 (0.32), belly 0-1 (0.55), sits 0.2-0.8 (0.42), neck 0.15-1 (0.45), lip 0-1 (0.4); of clay.
  `table`: long 0.4-5 (1.5), wide 0.3-2 (0.8), high 0.25-1.3 (0.75), thick 0.015-0.12 (0.04), legs 0.03-0.18 (0.07), boards 1-12 (5), worn 0-1 (0.35); of top, legs.
  `chair`: high 0.5-1.6 (0.95), wide 0.3-0.9 (0.43), sits 0.25-0.9 (0.45), lean 0-25 (8), slats 1-6 (3), worn 0-1 (0.3); of frame, seat.
  `bench`: long 0.5-4 (1.5), wide 0.2-0.8 (0.4), high 0.25-0.8 (0.45), back 0-0.7 (0.45), worn 0-1 (0.5); of seat, legs.
  `stool`: high 0.2-1 (0.48), wide 0.2-0.7 (0.34), legs 3-6 (3), spread 0-25 (11), worn 0-1 (0.3); of seat, legs.
  `shelf`: long 0.3-4 (1), high 0.3-3.5 (1.9), deep 0.15-0.8 (0.3), shelves 1-9 (5), back 0-1 (1), worn 0-1 (0.2); of boards, back.
  `rock`: long 0.1-12 (1.1), wide 0.1-12 (0.9), high 0.1-12 (0.75), sharp 0-1 (0.7), rough 0-2 (1), beds 0-1 (0); of stone.
  `fence`: long 0.5-12 (2.4), high 0.3-3 (1), picket 0.03-0.3 (0.095), gap 0-0.4 (0.045), worn 0-1 (0.7); of pickets, frame.
  `sign`: high 0.6-5 (2.1), boards 1-5 (2), long 0.3-2 (0.8), crooked 0-1 (0.4), worn 0-1 (0.6); of post, boards.
  `ladder`: high 0.8-12 (2.6), wide 0.25-1 (0.45), apart 0.15-0.6 (0.3), worn 0-1 (0.5); of wood.
  `bridge`: long 1-20 (4), wide 0.6-5 (1.4), arch 0-0.3 (0.06), rails 0-1 (1), worn 0-1 (0.6); of planks, frame.
  `wall`: long 0.5-12 (3), high 0.3-6 (2), thick 0.15-1.5 (0.4), stone 0.1-0.8 (0.26), uneven 0-1 (0.5), ruined 0-1 (0); of stones, mortar.
  `steps`: high 0.15-6 (1), long 0.2-12 (1.6), wide 0.4-8 (1.4), steps 1-40 (6), worn 0-1 (0.5); of stone.
  `pillar`: high 0.5-12 (3), wide 0.15-2 (0.5), grooves 0-28 (18), narrows 0-0.5 (0.14), broken 0-1 (0); of shaft, ends.
- To start from one that looks real, with a yard, a workshop, made objects and three people: `kiln-yard`. Its `quick`, `lens` and made sky suit that kind of game.
- **A surface nobody photographed** is made by rule, from a recipe you write as `surfaces/<name>/recipe.json`: `{"name":"Wet slate","metres":1.5,"made":{"from":"Layered rock","over":[{"kind":"wet","much":0.5,"size":0.4}]}}`. Then it is
  `"material":{"made_of":"wet-slate","across":1.5}`, with `across` the recipe's `metres`. `made` is what a material's `made` is in 3D: read skills.read app:scene, **made**, for its starts, values and what can lie on it. Play makes
  the pictures itself when the game is open, so write none. To change one, write a new folder and use that: the pictures of the old one stay as they are. The person can change it in the material maker, from the thing's card.
- A picture can lie over an object in place of its colour: `"material":{"picture":"pictures/bricks.png","across":1.5}` repeats it, one
  every 1.5 m, upright on walls and flat on floors. Only pictures in the game's `pictures/` folder can be named: an `.svg` you write, or one a person puts
  there in Play, by choosing a thing and then the picture on its parts (an object's `name` is what the part is called).
- **Body**: `"as"` is `stays` (solid), `falls` (can be pushed; `kg`) or `nothing` (walked through: clouds, coins). `near` is how
  many metres from its `at` count as touching it, for things to find; without it only its solid parts do. `solid` is a list of
  simpler objects to be solid as; `grip` 0 to 2, `bounce` 0 to 1.
- What people walk on says so in its body, for the sound of steps: `"ground"` is `grass`, `stone`, `wood` or `snow`.
- **People who should look real** are written, not modelled: `"look":{"person":{"sex":0,"age":34,"height":1.68,"real":{"faces":[{"face":14,"share":1}],"skin":0.3},"hair":{"style":"strands","colour":"#2a1a12","strands":{"long":0.24}},"wear":["tee","trousers","trainers"]}}`.
  What a `person` can have is in 3D's guide: read skills.read app:scene, **People**. Play makes the model with its moves, and fills in `model`, `moves` and `body.solid`: leave those out for someone new, and when changing
  someone change only what is in `person`. Who they are in the game (`mind`, what they say) is written as for anyone. About 15 MB each, so a handful of real ones in a level; many in a crowd are simpler kinds.
- `"way":"relaxed"` in a person's `look` is how they stand, walk and run, as real people were filmed doing it: `relaxed`, `hurried`, `proud`, `swagger`, `joyful`, `angry`, `downcast`, `old`, `heavy`, `stiff`, `limping`, `unsteady`, `careful`,
  `crouching`, `tiptoe`, `hands-in-pockets`, `on-the-phone`, `marching`, `robot` or `zombie`. Give everyone the one that is like them. It needs a model with legs, and only people in Play or 3D are sure to have them.
- In a game that should look real, `"moves":{"speed":4.2,"quick":10}`: one gets to one's speed as a person does. Without `quick` one is there at once, which is better for jumping from place to place.
- A kind that is a model has `"look":{"model":"models/fox.glb","moves":{"idle":0,"walk":1.4,"run":3.9}}`: `moves` are the ones the file has and
  how many metres a second each goes. Keep them as they are. Standing, walking and running
  flow into each other, and a move named for it is done when you jump, fall, throw, swing, dash, block, win or are hurt; where a name does not say what
  it is for, `"does":{"walk":"Stroll_A"}` does (`""` is none of them). Who has bones also puts their feet on slopes and steps, leans, and looks at who
  is near; `"stiff":true` leaves that out. Long hair and skirts swing by themselves, and a skirt goes round the legs: `"sways"` in the `look` says how loose they are, from 0 (held close) to 1, and is half where it is not said. `"mood"` in the `look` is how their face looks from the start, one of the moods that `feels` has; who chases you, flees or talks to you shows that by themselves. Materials called Skin, Face, Hair, Brows, Lashes and Eyes in the file are drawn as that, and a face with the usual shapes (`jawOpen`, `eyeBlinkLeft`) blinks, looks at people and speaks the words it says by itself. With a `mind` it walks and runs by itself; as `play` in the game's file it is who you play.
- Things to pick up: `"as":"nothing"` with `near`, and a rule that makes them vanish.

## The ground

`ground` on a thing that stays, is made of objects and does not travel shapes that one thing: hills, hollows, paths, grass
and water. It is a list of strokes of a round brush, done in order:

```json
{"id":"start-island-1","kind":"start-island","at":[0,0,0],"ground":[
  {"do":"raise","along":[[3,2]],"wide":4,"by":1.2},
  {"do":"path","along":[[-3,-2],[-1,0],[2,0.5]],"wide":1.3},
  {"do":"water","along":[[-2,2.5]],"wide":2.4,"by":0.5}]}
```

`do` is `raise`, `lower`, `smooth`, `path`, `grass`, `water` or `road` (below). `along` is where it goes, in metres from the thing's own
place (before its turn and size); one point makes a round hill or pond. `wide` is from edge to edge, and `by` how many
metres it rises or sinks in the middle, or how deep the water's bed is. A hill is walked up when `by` is at most a third of
`wide`. Water shows what is under it and is walked through. Keep water its own width from the edge. A path takes the grass
away, `grass` sows it and covers a path.

Things on that ground do not move by themselves: where you raise or lower it, change the `at` of what stands there, and the
game's `start`, by as much. In the middle that is all of `by`, halfway out just over half, at the edge nothing. Add to the
end of the list; never take out strokes you did not write unless you are asked to.

## Cars, roads and races

A kind with `drive` goes on wheels: `{"version":1,"name":"Van","look":{"objects":[…]},"body":{"as":"stays","kg":1400},"drive":{"speed":25,"quick":7,"grip":1,"slides":0.3}}`.

- `speed` is the most it does, in metres a second (25 is 90 km/h); `quick` how fast it gets there, 3 slow to 11 very; `grip` 1 on a dry road, 0.5 on
  snow; `slides` from 0 to 1, how far its back goes out in a bend. Its look faces +x. Its wheels are found by themselves: cylinders or rings with
  `"turn":[90,0,0]` down at the ground, two or more, with what is on the same axle end.
- It is driven when it is the game's `play`. `"enter":true` lets the person get in and out of one that stands in a square (F), and
  `"itself":true` makes one go along the nearest road alone.

A road is a stroke of the ground (`do` is `road`), on one wide, flat thing:

```json
{"do":"road","along":[[0,0],[40,-5],[68,9],[47,53],[3,56],[-46,19]],"wide":8,"round":true,"of":"asphalt",
 "race":{"laps":3,"flags":4,"others":["car-blue","car-yellow"]}}
```

- `along` are the few points it bends through, 15 m or more from each other; it makes the land under it level by itself. `round` joins its end to its beginning.
  `of` is `asphalt`, `dirt` or `gravel` (less grip). `wide` 8 is two cars. Keep what stands in the game off it, and it off the edge.
- `race` begins at its first point, toward the second, when the person drives: `others` are kinds with `drive` to race against. Everybody is put in their place at the start.
  Coming in ends the game, unless a rule has `finishes`: `{"when":{"finishes":1},"do":["win"]}` is won only by coming first.
- To change a road that is there, change its stroke; the game to start from is `coast-road`.

## Flat games

Asked for a 2D game, a platformer or anything seen from the side, start from `acorn-wood`. `"flat":{}` in the game makes it one: all that counts is on
one upright sheet. x is to the right, z up, and **y is always 0**. Rules, minds, hearts, levels and sounds are as everywhere. `"moves":{"speed":6.4,"jump":2.3,"jumps":2}`: `jumps` is how often one jumps before landing. The camera needs nothing (`{"back":17}` is how far off it is).

**The ground is drawn with letters** in `flat.json`, a letter for each square of 1 m, as the level looks:

```json
{"version":1,"letters":{"#":"meadow","=":"ledge","H":"ladder"},"left":0,"low":-2,
 "rows":["......===......H####",
         "...............H####",
         "#######...##########",
         "#######...##########",
         "#######...##########"],
 "layers":[{"name":"Sky","picture":"pictures/sky.svg","away":900,"high":15,"low":-2},
           {"name":"Hills","picture":"pictures/hills.svg","away":18,"high":6,"low":-2}]}
```

- `.` is nothing. The lowest row is at z = `low`, its first letter at x = `left`. So here the meadow's top is at z = 1, and what stands on it has `"at":[x,0,1]`; the top right is at z = 3.
- With speed 6.4, jump 2.3 and two jumps, gaps of 4 squares and steps 3 up are sure. With one jump, 3 across and 1 up. A dead end one falls into needs a ladder, or a `falls_below` rule.
- A kind of ground looks as a picture of a patch: `"look":{"ground":{"picture":"pictures/meadow.svg","squares":[3,3]}}`. Its outer squares are the edges and corners, its middle goes on and on: 3 by 3 squares of 60 in
  a viewBox of 180 by 180, with grass along the top and rounded corners. The engine picks the right part for every square. `"from_below":true` in its body is a ledge one jumps up through (`"squares":[3,1]`),
  and `"climb":true` a ladder (`[1,1]`).
- `layers` are what lies behind (`away` in metres; the further the slower it goes by) or before it (`away` -5). `high` and `low` are how high it is seen and where its foot is. Each goes on and on to both sides, so its left edge must fit its right; `"once":true` with `along` is there once, as a sun.

**What is drawn** is a kind with `drawn` in place of `objects`, `wide` and `high` in metres, looking to the **right**, its feet at the bottom edge of the picture:

```json
{"version":1,"name":"Fox","look":{"drawn":{"wide":2,"high":1.3,"moves":{
  "stand":{"picture":"pictures/fox-stand.svg"},
  "run":{"picture":"pictures/fox-run.svg","drawings":6,"a_second":12},
  "jump":{"picture":"pictures/fox-jump.svg"}}}}}
```

- A strip has its `drawings` side by side in one picture, each the same size. What one plays needs `stand` and `run`; `jump`, `fall`, `climb` and `cheer` if you draw them. Somebody with a mind has `stand` and `walk`, and a lantern `lit`. Things only need `stand`.
- **Write the pictures as SVG**: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 78">`, in the shape of `wide` by `high` (a strip so many times as wide). Paths, circles, gradients and `<g transform>` all work; words, scripts and other files don't.
  Few large shapes in two or three tones of a color look best, no outlines, with the same light in every picture. For a strip, draw the body once in `<defs>` and `<use>` it in each drawing, with the legs in other places. Nothing behind a figure: where nothing is drawn one sees through.
- New places want new pictures. Do not keep Acorn Wood's forest for a game about the sea.

## Scripts

```js
take('keys', 1);
for (const door of all('door')) {
  const { x, y, z } = place(door);
  for (let up = 0; up < 3; up += 0.05) { put(door, { x, y, z: z + up }); wait(); }
}
```

- It is a small part of JavaScript: `let`, `const`, `if`, `while`, `for`, `for … of`, `break`, `continue`, `return`, `function` (it sees only what it is given),
  lists with `push`, `pop` and `length`, `{x, y, z}`, text and `Math`. No arrow functions, classes, `switch`, `import`, `async`, or web page. What is kept from one time to the next is a count.
- `it` is what the rule is about, `you` who plays. A kind's name in quotes means all of them where that makes sense.
- **Does**: `light` `dark` `vanish` `runAway` (a thing or kind), `feel(who, 'glad')` (a thing, a kind or `you`, and a mood), `speak(who, 'Hello')`, `play` `say` `shake()`, `add(name, n)` `take(name, n)` `set(name, n)` for counts, `loseHeart()` `gainHeart()` `keep()` `goBack()` `backToStart()` `goTo(level)` `win()`,
  `put(thing, {x, y, z})` `turn(thing, degrees)` `launch(metres)` (throws you up), `hurt(thing)`, `make(kind, where)` (gives the new thing).
- **Asks**: `count(name)` `hearts()` `isLit(thing)` `allLit(kind)` `all(kind)` `near(thing, kind, metres)` `distance(a, b)` `place(thing)` `exists(thing)` `random()` `time()` `heartsOf(thing)` `howMany(kind)`.
- `wait(seconds)` goes on later; `wait()` in the next step, sixty in a second. A loop that goes on for long must wait in it, or it is stopped.

## A good small game

- Make what was asked for, not Lantern Island with other names: its own places, colours, light and things to find.
- The first thing to do is in sight from the start. What is hard comes later, and a fall costs a few seconds.
- Five to ten things to find, on three to seven places that look different from each other. Something tall to walk towards.
- Give each place something to look at that nothing happens with: trees, stones, clouds (`nothing`, far away and high).
- When changing a game, change only what was asked, keep the ids, and say in one sentence what is different.
