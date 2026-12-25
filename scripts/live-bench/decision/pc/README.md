# The full game test on the PC, with and without the quick model

Andrew's card of 25 December 2026, 03:02 UTC: "Yes, build a trial". One build of this branch is played twice on version 2
of the bench page, with the same planning model (Qwen3.5 9B on this computer): once as Live is now, once with
`computer.play` offered. The quick model is kept only if the second score beats the first.

It runs from the folder with that PC's own helper scripts (`lib138.sh`, `lbedge.ps1`, `lbwatch.ps1` and the rest), only
while Andrew is away, and only against throwaway profiles.

## Files

One folder for the quick model, deleted afterwards:

| File | Size | sha256 |
| --- | --- | --- |
| `sensenova-decision-infer.exe` (run 51603224228, artifact `decision-windows-cuda`, kept until 31 December) | 0.02 GB | 5d8caf6405cee00acefdf1efda24d56c0676521cde78daf25d31a92947039f4c |
| `SenseNova-Decision-4B-Q4_K_M.gguf`, from huggingface.co/sensenova/SenseNova-Decision-4B-GGUF-Q4 | 2.76 GB | d006bb664c707d8a1093708941523edfb1ae96e82b858dca798567042dbf55f4 |
| `mmproj-SenseNova-Decision-4B-F16.gguf`, from the same place | 0.67 GB | 8f2f44450bbca8f9e5bbc14536eb5da2447fea761cd2e236be4d4d0512a96d34 |
| `cudart64_12.dll`, `cublas64_12.dll`, `cublasLt64_12.dll`, from `cudart-llama-bin-win-cuda-12.4-x64.zip` of llama.cpp b13688 | 0.39 GB zipped | zip: 8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6 |

Keep these names: Mobius finds the picture part by its `mmproj` start. Stop if a sum differs.

## The runs

Copy `lb2.mjs` and `../../index.html` (as `livebench/index.html`) beside the helpers, and start each run as `lbq.sh`
does, with `lb2.mjs <label>` in place of `lbq.mjs x` and `release=<label>` in the page's address:

1. `without`: `MOBIUS_DECISION_ENGINE` not set. `dry` first.
2. `with`: `MOBIUS_DECISION_ENGINE` set to the folder, in Mobius's own environment. The `dry` run doesn't load the quick
   model; it loads at the first `computer.play`, in about 3 seconds.
3. Both again in the other order when the two scores are within 10 of each other: one run of a planning model varies.

Let Mobius start Qwen3.5 9B itself in both. Write down with each run: `nvidia-smi`'s most memory used, `lb2-<label>.json`,
`lb2-<label>-events.json` and the profile's `turn-timings.jsonl`.

## When to stop

- Both models don't fit on the card (the quick one took 4.1 GB, Qwen with Mobius 6.8 GB, of 12 GB): Mobius then plays on
  without the quick one and says so in the tool's result. Note it, leave the Studio voice off, and don't make room by
  hand: not fitting is a finding.
- `computer.play used 0 times` in the `with` run: the planning model didn't choose it. Send that back, with the events,
  before playing again.
- Anything that clicks outside the bench's window.

Afterwards delete the quick model's folder and the throwaway profiles.
