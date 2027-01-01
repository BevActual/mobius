# Lab

Look inside a small AI model, teach it one job, and prove it got better before Mobius uses it. Its own app, in Software and data
(Andrew, 28 Dec 2026: "we can do lab with your reccomended"). Three places are planned: **Look**, then **Test**, then **Teach**. Look and
Test are built; Teach is not shown until it is.

**Who it is for.** Someone curious how a model works, who has never seen inside one. It should feel like a microscope: everything shown is
measured on the model in front of you, and nothing needs a course first.

A page is of one kind, chosen from the + menu: "Look inside a model" or "Test models on a job".

## Look

- **One sentence, four distances.** Model, Sentence, Layer and Numbers are one switch in the middle of the bar. Going nearer comes forward,
  going back steps away.
- **A page is a recipe.** It holds the sentence and what is changed (`docs/agent/lab.md`). The model is never changed: the engine works the
  changes out while it reads. So Undo, copies, tabs and sync are the ones every app has.
- **One blue**, stronger the surer the model is or the more a layer matters. Amber is only for numbers below zero.
- **The card at the right** has what goes with the distance: the next words and the nudge, the model's facts, the heads, one number.
- **Dragging answers at once.** While a slider moves only the last word is worked out; the rest of the sentence follows when it is let go.
  One question is asked at a time, and the newest goes next.
- **It says what was measured, never what it means.** "Looks back at France most", not "this head knows countries".

## The engine

- `crates/mobius-lab` is a program of its own: a model takes about 2.5 GB of memory, and that goes when the program ends. It ends by itself
  after five minutes with no question. One line of JSON goes in, one comes out.
- It runs Qwen3 on the processor, on the Candle library. Only `tables.rs` names Candle, so it can be changed for another.
- `crates/mobius-host/src/apps/lab` starts it, and fetches the model when the person presses the button: one version, by its commit, each
  file checked against its hash.
- Its tests run a tiny made-up model against the same sums written out one number at a time.

## Test

Which model on this computer is best at one of Mobius's own jobs, and is a smaller one good enough? The first job is sorting mail.

- **The same work as the real job.** The mails are made up (`crates/mobius-mail/src/sort_test.json`), and go through the same words, the
  same form of answer and the same rules in code as a person's own. They are never used to teach a model.
- **One square a mail**, in the same place on every row, so where two models differ is seen at once. Blue is right, red is wrong.
- **It says when a difference could be chance.** Fewer than four mails apart is called too close to tell.
- **Each model runs alone**, in a llama-server of its own, one mail at a time, so speed and memory are its own. The test makes room on the
  graphics card first, and gives way to a game: the model goes, and carries on where it was once there is room again.
- **The result goes into the page's file as each model ends**, whether or not Lab is open. The window and the program write its keys in the
  same order (alphabetical), or a line that only moved would be taken for something the person typed and lost.
- **Smaller copies.** From a full model (16 bits or more) they are made here with llama.cpp's `llama-quantize`. From one that is small
  already they are fetched from where it came from, since making small twice over loses more. Nothing is made or fetched until its own
  button is pressed, and the button says how big it is.
- **Using the winner.** "Use for sorting mail" sets the preference `mailModel`, and nothing else changes. Sorting then runs in a
  llama-server of its own (`apps/lab/job.rs`), which goes after five minutes unused. If that model can't run, sorting says so; the mail is
  never sent to another model instead, because it may have been chosen so that the mail stays here.

## Later

- **More jobs to test:** Sheets, reading web pages, writing replies.
- **Teach:** a small add-on for one job from made-up examples. It is used only for the job it passed a test in, and only after the person says
  so. Nobody's own work is used for teaching unless they choose it.
