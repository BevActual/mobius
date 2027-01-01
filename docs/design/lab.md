# Lab

Look inside a small AI model, teach it one job, and prove it got better before Mobius uses it. Its own app, in Software and data
(Andrew, 28 Dec 2026: "we can do lab with your reccomended"). Three places are planned: **Look**, then **Test**, then **Teach**. Only Look is
built, and the other two are not shown until they are.

**Who it is for.** Someone curious how a model works, who has never seen inside one. It should feel like a microscope: everything shown is
measured on the model in front of you, and nothing needs a course first.

## The page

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

## Later

- **Test:** run the models on this computer on Mobius's own jobs, and keep the scores.
- **Teach:** a small add-on for one job from made-up examples. It is used only for the job it passed a test in, and only after the person says
  so. Nobody's own work is used for teaching unless they choose it.
