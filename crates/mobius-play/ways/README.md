# Ways to move

How people stand, walk, run, turn, start and stop in Play: twenty ways, each about three and a half minutes of somebody who
really moved like that, cut into the pieces that differ most. `ways.json` lists them; `from` is the style's name where they
come from. The engine looks for the moment that goes on best from how someone is held now to where they are going
(src/ways.rs), and lays it on the bones they have (src/gait.rs).

They come from the 100STYLE dataset by Ian Mason (https://www.ianxmason.com/100style/), under Creative Commons Attribution
4.0 International: it has to be named in everything it is used in, which Play does in the licences that go along with every
shared game (web/credits.mjs). It was read as https://huggingface.co/datasets/seu-zuxing/100STYLE-SOMA has it. Nobody ran
faster than 3 metres a second there, so faster runs, and runs round bends, are made from each way's own run and the run of
Quaternius' Universal Animation Library (CC0).

`scripts/people/ways.py` makes them, and says what is in a `.way`. Another way is a line in its list, a picture in
`apps/desktop/src/assets/ways`, and nothing else.
