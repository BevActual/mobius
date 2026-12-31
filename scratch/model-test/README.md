# Qwen4 against Qwen3.5 9B on the PC

**Read "Settled 2026-12-31" at the end first: where it differs from the text above it, it counts.**

Owner of the result: "Make Mobius's agent more reliable". Launch runs it, last in the PC's order, when the PC is free.
Approved by Andrew's card, 24 December: "Yes, after 0.1.47", one download of about 38 GB and one comparison.
Not approved: making it the default, a new llama.cpp, anything paid. Nothing here has been run yet.

## Before the download
- Free disk: 60 GB or more, so 20 GB stay free.
- Free memory with everything else closed: 24 GB or more. If less, stop and tell me.
- `llama-server --version`: b12973 or newer. Older: ask Andrew once, as `mobius-next-release-0148` says. Use the same build for both models.

## Files, from huggingface.co/ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF
- `Qwen4-35B-A3B-GSQ-RCO-Q3_K-00001-of-00002.gguf` (16.61 GB)
- `ngram/Qwen4-35B-A3B-ngram-Q8_0.gguf` (21.76 GB), beside the first one, renamed to `Qwen4-35B-A3B-GSQ-RCO-Q3_K-00002-of-00002.gguf`
- Check each SHA-256 against the file's page. Put both on the SSD: the second is read from the drive while it works.

## THE SETTING THAT DECIDES WHETHER THE COMPARISON IS FAIR
Read in the two chat templates: Qwen3.5 9B does not think unless asked, and Qwen4 thinks at "high" unless told not to.
Mobius sends neither, so Qwen4 needs `--reasoning-effort off` on the server's command line. Without it, it is slow for the wrong reason.

## Servers, one at a time, started by hand
    llama-server -m <model file> --host 127.0.0.1 --port 8099 -c <same for both> --jinja --no-webui [--reasoning-effort off for Qwen4]
- `-c`: what Mobius uses for Qwen3.5 9B there today, the same for both.
- No `-ngl`: llama-server fits the model to the card itself, as in Mobius. Write down from its log how many layers went on the card.
- No picture file, no speculative decoding, for either.
- Check first: ask "Say hello." No thinking may come back.

## Runs: one Mobius build for both, main with PR 1874 in it (13011b8f or newer; write down which)
Always `--agent-url http://127.0.0.1:8099/v1 --agent-model <name> --model <name> --release <commit> --out <file>`.
1. Qwen4, `--hard --repeat 1`: a first look, about 12 tasks. STOP and send it to me if fewer than 6 are right, a task takes over 60 s in the middle, or the PC runs short of memory.
2. Both, `--hard --repeat 10`.
3. Both, the usual eleven, `--repeat 10`.
4. Only if 2 is close or better: Qwen4 again with `--reasoning-effort low`, `--hard --repeat 3`, `--timeout 240`, `--variant think-low`.
If the PC is needed, 2 comes before 3.

## Send me
- The result files, and for each wrong run the tool's arguments and the last answer.
- Any tool call that arrived as text, with broken arguments, or never ended. Outsiders have not measured this for Qwen4, and Mobius depends on it.
- Graphics memory and main memory, at rest and at the most, also with the talking voice loaded.
- Seconds to load, and to the first words on the first and on a later question.
- Tokens a second, reading and writing, from the server's log.

## How it is judged (set before any number is known)
Worth offering Andrew as a choice if, over the 120 hard runs, it gets at least 8 more right than Qwen3.5 9B, is not worse on the usual eleven, its middle time is at most 1.5 times as long, and it leaves the PC usable with the voice loaded.
Otherwise it stays out and the numbers go in the notes. The default is Andrew's to change, either way.

## After
Keep the two files until I have answered (one day at most), then delete them. Stop only the servers started for this.

## Added 2026-12-30: Meta's Muse Glimmer 1.5 30B in the same comparison
- Andrew's card 12-30 23:01 UTC, "Yes, test both together" (cmsg_014ANe7du3ndE7CFu9T4ahanFnkBf4KUbub9cMXSqJ8UbT; attach it when the PC downloads): ONE download, Muse-Glimmer-1.5-30B-GSQ-RCO-IQ2_XS.gguf, 10.99 GB, from huggingface.co/ISTA-DASLab/Muse-Glimmer-1.5-30B-GSQ-RCO-GGUF (Apache-2.0). NOT covered: the picture part, the speed-up model, a newer llama.cpp, making it the default. If the llama.cpp there can't open it, stop and ask Andrew once.
- When: with Qwen4, after the Desk. Same everyday tasks for Qwen3.5 9B, Qwen4 and Glimmer. Note failed tool calls, speed and graphics memory with Mobius's tools loaded (about 14,000 tokens).
- Numbers to "Make Mobius's agent more reliable" (judges) and "Find new features and apps". Background: /mnt/project-files/research/new-tech-2026-12-30.md
- CHECK FIRST: on 12-30 the llama-server b13688 on the PC saw no graphics card, because the folder lacks NVIDIA's cudart/cublas files. Without them there is no comparison on the card; find out where they went or ask Andrew once.

## Looked at on the PC 2026-12-31 15:45 UTC (nothing run)
- Qwen4's two files whole (SHA-256 right), in mobius-moments-shots\qwen4. Disk free 34.8 GB, memory free 19.9 of 31.7 GB, card 11,063 of 12,281 MiB.
- b13688 sees the RTX 4080 when scratchpad\qengine (cudart64_12, cublas64_12, cublasLt64_12) is on its PATH. No new download needed.
- Mobius 0.1.55 runs Qwen3.5 9B on b12686 CUDA 12 with -c 16384, --jinja, no -ngl. Test copy of the model: mobius-moments-shots\ud-B\models\Qwen3.5-9B-UD-Q4_K_XL.gguf.
- Muse Glimmer's download waits for a line Andrew writes in Launch's thread (the card alone doesn't reach the PC). Asked 15:45 UTC.

## Settled 2026-12-31, before any number is known (by "Make Mobius's agent more reliable")
- **Build:** main 76994d05 (0.1.55) for all three models. The runner and its options have not changed since 13011b8f. llama.cpp b13688 for all three, with the NVIDIA files on its PATH.
- **Memory:** 24 GB free is no longer needed for the first look. Qwen4 should need about 8 to 9 GB of main memory beside the card (an estimate, from the file sizes). Stop if less than 3 GB stays available, if the PC pages heavily, or if Andrew needs the PC. Close none of their programs.
- **`-c 32768` for all three**, in place of "what Mobius uses today". The tools take about 14,000 tokens, so 16384 would test the window more than the model, and a model that thinks needs the room most. It is also the least Mobius gives a quick model.
- **`--timeout 240` for all three** (the runner's own is 120), so none is cut off sooner than another.
- **Thinking:** Qwen3.5 9B: no flag. Qwen4: `--reasoning-effort off`. Muse Glimmer: `--reasoning-effort low`. Its template takes only low, medium, high and xhigh, fails on any other word (so never `off`), and thinks at xhigh when told nothing. It can't be compared without thinking; its time counts as it is.
- No sampling flags for any: each file carries its maker's own.
- **Check of "Say hello.":** Qwen3.5 and Qwen4: no thinking comes back. Glimmer: thinking may come back in `reasoning_content`, but none of it, and no `to=self` or `<|` marks, in `content`.

### Order
0. Qwen3.5 9B, the usual eleven, `--repeat 1`. This checks the runner against 0.1.55, which changed what waits for Keep and brought the Desk. 10 or 11 right: go on. Fewer: stop and send me the results, as the fault may be the runner's.
1. Qwen4's first look (`--hard --repeat 1`), with the stop rules above.
2. Glimmer's first look, the same, once its download is allowed.
3. Each that passed, and Qwen3.5 9B: `--hard --repeat 10`.
4. The same: the usual eleven, `--repeat 10`.
5. If there is time: Qwen3.5 9B at `-c 16384`, `--hard --repeat 3 --variant ctx16k`. This is not part of the comparison. It says whether Mobius's own default is too small.

Glimmer is judged by the same rule as Qwen4, each against Qwen3.5 9B.
