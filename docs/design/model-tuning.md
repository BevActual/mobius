# Better models for Mobius: what to take from Unsloth, steering and weight editing

Status: proposal, 27 November 2026; one experiment was run and no trainer is built. Asked by Andrew: "look into stuff like this and adapt it for what would make Mobius
useful" (Unsloth, Heretic, and the newer ways people change what a model does, down to editing its weights).

## The short version

| Idea | What it is | For Mobius | When |
|---|---|---|---|
| **Unsloth Dynamic GGUFs** | Quantised files that pick a precision for each layer, so they lose less at the same size | Prefer them in the local model picker. They are plain GGUF files, so `llama-server` runs them unchanged | First, small |
| **A Mobius adapter (LoRA)** | A small add-on to a local model, trained on Mobius's own tools and tasks (mail sort, tool calls, Inbox rows) | A local model that uses Mobius's tools as well as a much bigger one. Trained with Unsloth, loaded with `llama-server --lora` | After the experiment below says it is worth it |
| **Steering (control vectors)** | Nudging a model at run time along a direction found from example pairs ("brief" vs "wordy") | A Tone or Length dial for local models, no retraining | Later, small |
| **A tuned embedding model** | Fine-tuning the small model that turns text into vectors | Better matches when the optional embeddings arrive ([shaping-mobius.md](shaping-mobius.md)) | With embeddings |
| **Heretic / abliteration** | Removing a model's refusals by cutting a "refusal direction" out of its weights | **Not adopted.** Its goal works against an agent with your mail and files, and it is AGPL-3.0 | No |
| **Knowledge editing (ROME, MEMIT, AlphaEdit)** | Rewriting single facts inside the weights | **Not adopted.** Fragile, and Mobius already keeps facts outside the model (memory and the local index), where you can see and undo them | No |

The first step is an experiment that costs nothing: run the existing mail-sort test against local models on Andrew's
PC, standard quant against Unsloth's. Its numbers decide whether adapters are worth building.

## What each one is, from its own docs

### Unsloth

Unsloth is two things: a way to train models cheaply, and a publisher of compressed model files.

- **Dynamic GGUFs.** Unsloth chooses the quantisation of each layer for each model, rather than one level for all.
  - Their page claims their v3.1 files (November 2026) give "10-15% increased accuracy" and "50% less token usage"
    against other quants of the same size.
  - On Gemma 3 27B (MMLU, 5-shot), their Q4_K_XL scores 71.47 against 71.5 for the full model. Google's own QAT file
    scores 70.64.
  - They "work with most inference engines including llama.cpp", which is what Mobius runs.
  - They warn that "1-bit should not be used for agentic use-cases".
- **Training.**
  - It supports LoRA, QLoRA, full fine-tuning and reinforcement learning (GRPO). It trains vision, audio and
    embedding models too.
  - It exports straight to GGUF.
  - Small models train in 8 GB of graphics memory (Gemma 4 E2B). Andrew's RTX 4080 has 12 GB, which fits LoRA
    training of models up to roughly 8B parameters.
  - It runs on Windows.
- **Licence.**
  - The core package is Apache-2.0.
  - Unsloth Studio and some optional parts are AGPL-3.0, so Mobius never embeds them.
  - Using Unsloth as a separate tool to train, or downloading their GGUF files, is fine.
  - Each model file also carries its base model's licence (Qwen is Apache-2.0; Gemma and Llama have their own
    terms). The picker should show it, and the default should be an Apache or MIT model.

### Steering with control vectors (llama.cpp)

- `llama-server` already takes `--control-vector-scaled FILE:SCALE` and `--control-vector-layer-range`.
  - llama.cpp's `cvector-generator` makes a vector from pairs of example prompts. From what I know of the tool, it
    takes the main direction of the difference between the model's hidden states on each side; its README could not
    be loaded to confirm this.
  - Changing the scale today means restarting the server. llama.cpp issue #10685 asks for `/cvectors` to change it
    live, as `/lora-adapters` already does for LoRA, and a pull request for it is open.
- **For Mobius:** a Length dial (Brief / Normal / Thorough) and a Tone dial (Plain / Warm) for local models.
  - Vectors are made once per model on Mobius's side and shipped as small files.
  - Until the live endpoint lands, a change takes effect at the next model start.
  - This only works on local models. Hosted models keep using instructions in the prompt.

### LoRA adapters in llama-server

- `--lora FILE`, `--lora-scaled FILE:SCALE`, and `--lora-init-without-apply` (load now, turn on later through
  `POST /lora-adapters`; a scale of 0 turns one off).
- So one base model can carry a "Mobius tools" adapter, switched on for agent turns and off for plain writing,
  without loading a second model.

### Heretic and abliteration

- Heretic finds a "refusal direction": the difference between the model's state on "harmful" and "harmless" prompts.
  It then removes that direction from the attention and MLP output weights. It uses Optuna to search for settings
  that remove the most refusals while keeping the model closest (by KL divergence) to the original. Heretic 2 adds
  "Arbitrary-Rank Ablation".
- **Why not for Mobius:**
  - Mobius's agent reads mail and web pages written by strangers and can start on its own when mail arrives
    (#956). A model with its refusals removed is easier to turn with injected instructions.
  - Removing refusals adds nothing an agent in your own workspace needs.
  - Heretic is AGPL-3.0, which this project does not embed.
- **What is worth taking is the method.** Finding a direction from contrasting examples and adjusting it is the same
  idea as steering above, used for helpful traits (brevity, plain language) instead of removing safety.

### Editing facts in the weights

- ROME, MEMIT and later AlphaEdit change single facts ("X works at Y") by editing a few weight matrices.
- Surveys report the edits leak into unrelated answers, fade or conflict as they pile up, and are hard to undo
  individually.
- Mobius's design keeps what it knows about you outside the model: memory, Knowledge and the local index. You can
  read, correct and delete those, and they work with any model, hosted or local. That stays the plan.

## How a Mobius adapter would be made (later round, if the experiment supports it)

1. **What it learns.**
   - Mobius's own tool calls: the right tool, well-formed arguments, asking before anything that sends or deletes.
   - Mail sort groups.
   - Inbox-style short results.
2. **Where the examples come from.**
   - A large hosted model writes them through Mobius's real tools in a test workspace, as the e2e fixtures do.
   - The person's own Keep and Discard choices are a second source, but only if they opt in. They never leave the
     computer, and they are never used by default.
3. **Training.** Unsloth QLoRA on Andrew's PC, exported to a GGUF LoRA file.
4. **Checking it.**
   - The mail-sort test (54 labelled emails, `crates/mobius-host/tests/mail_sort_eval.rs`).
   - A new tool-use test built the same way.
   - An adapter ships only if it beats the same base model without it, and does not get worse at asking before risky
     steps.
5. **Shipping.**
   - An optional download beside the model, off by default, in Settings > Models.
   - Mobius loads it with `--lora-init-without-apply` and turns it on for agent turns.

## First experiment (small, no cost)

- **Code:** let `mail_sort_eval` also call an OpenAI-compatible local endpoint (`MOBIUS_SORT_EVAL_LOCAL=http://127.0.0.1:PORT`),
  next to the Claude models it compares today. This is a test-only change that can be built and checked in CI.
- **Run, on Andrew's PC through Launch** (local models only, nothing paid):
  - The same small Apache-licensed model, about 4B parameters, in a standard Q4_K_M file and in Unsloth's
    Dynamic Q4 file.
  - One larger local model that fits the 4080.
- **It answers three questions:**
  - Do Unsloth's files sort mail measurably better at the same size?
  - How far is a small local model from the hosted quick model?
  - Is that gap big enough that an adapter is worth building?
- **About an hour on the PC.** It reads only the 54 sample emails in the test, never Andrew's mail.

## First experiment: results (27 November 2026, Andrew's PC)

All three models are Apache-2.0, not gated, and had their SHA-256 checked. The mail-sort test now has 76 samples:
64 it was written against, plus 12 fresh ones. Each model ran alone in `llama-server` (`--jinja -c 8192`, all layers
on the RTX 4080).

| Model file | Size | Group right | Asks right | Time | Graphics memory |
|---|---|---|---|---|---|
| Qwen3.5-4B Q4_K_M (standard) | 2.74 GB | 64/76 (fresh 11/12) | 71/76 | 16 s | 3.4 GB |
| Qwen3.5-4B UD-Q4_K_XL (Unsloth) | 2.91 GB | 64/76 (fresh 9/12) | 70/76 | 16 s | 3.5 GB |
| Qwen3-14B UD-Q4_K_XL (Unsloth) | 9.16 GB | 66/76 (fresh 11/12) | 65/76 | 25 s | 9.6 GB |

- **Unsloth's file did no better here.** It tied overall and was worse on the fresh samples. Preferring their files
  in the picker can wait for a case where they help.
- **A small local model sorts about 84% right.** Its mistakes follow one pattern: mail that belongs in "later"
  (a trip confirmation, a reminder, a roadmap note) goes to "reply". That is a consistent misreading of Mobius's own
  groups, which is exactly what an adapter trained on Mobius's rules should fix.
- **The 14B model gained two groups but lost six on "asks me", and was slower.** Size alone doesn't fix it.

## Mobius's own trainer (Andrew, 27 November 2026)

Andrew: "if you need unsloth to do something mobius will be built to have it instead". So Mobius doesn't depend on
Unsloth. Training is a capability of its own, built the way the voice program is: an optional download, off by
default, that Mobius drives itself.

**What it is.** `mobius-train`, a separate program with its own release and pinned hashes, as `mobius-voice` has.
Settings > Models offers it ("Teach your local model Mobius's ways"). Mobius runs the whole loop:
1. It writes training examples for a task from Mobius's own rules, made-up content only.
2. It trains a LoRA adapter on the local model.
3. It scores the adapter with the same tests (`live_local_models` for mail sort, and a tool-use test).
4. It keeps the adapter only if it beats the model without it. The adapter then loads with `llama-server --lora`
   for that task.

**What it stands on.** Unsloth itself is a set of speed-ups on top of open training libraries. Mobius can use those
libraries directly. Each licence still needs checking before use.

| Piece | Licence | Role |
|---|---|---|
| PyTorch | BSD-3 | The training engine, with CUDA on Nvidia cards |
| Hugging Face Transformers, PEFT, TRL | Apache-2.0 | Loading the model, LoRA, supervised and preference training |
| bitsandbytes | MIT | 4-bit loading, so a 4B model trains in a few GB |
| llama.cpp `convert_lora_to_gguf.py` | MIT | Turning the adapter into the GGUF file `llama-server` loads |

A Rust trainer (Candle or Burn, both permissively licensed) would avoid Python. It would be much more work and slower
on the GPU today, so it is a later option, not the first.

**Honest cost:**
- **Download.** The PyTorch-and-CUDA runtime is several GB, the largest optional part of Mobius. It is fetched only
  when the person turns training on, like the voice program.
- **Speed.** Without Unsloth's custom kernels, training is slower and needs more graphics memory. Unsloth claims about
  2x the speed and much less memory. For a 4B model on a few hundred examples that is likely minutes rather than
  seconds, which is fine.
- **Work.**
  - One round to package the program and the Settings switch.
  - One round for the loop: examples, training, scoring, keep or drop.
  - One round per task taught: mail sort first, then tool use.
- **Windows.** PyTorch and bitsandbytes both publish Windows builds with CUDA. It needs checking on Andrew's PC as
  the first step.

**No trials until Mobius's own tools match.** Andrew (27 November): "look at solved maths and just adapt them for
mobius itself and improve upon things", then "wait on trials until mobius own tools are comparable if not better". So
nothing is trained on his PC with outside tools. The first trial is `mobius-train`'s own first round.

**Adapting the maths in Rust.** LoRA is published maths: freeze the model, learn two small matrices per layer whose
product is added to the weights. Mobius's core is Rust, so the trainer could be Rust too, on a tensor library rather
than hand-written GPU code.
- **Candle** (Hugging Face, MIT or Apache-2.0) runs CUDA, reads safetensors and GGUF, and has autograd and
  optimisers (AdamW). It is used for inference far more than training, so LoRA training on a 4B model would mostly be
  Mobius's own code on top: loading the base model, adding LoRA layers, and running the loop.
- **Burn** (MIT or Apache-2.0) is built for training, with autodiff and CUDA backends. It loads fewer ready-made
  language models.
- **Python libraries** (PyTorch BSD-3; Transformers, PEFT and TRL Apache-2.0) are the proven route, at the cost of a
  large runtime download.

**Honest size, Rust route:**
- **The trainer.** Load a 4B base model in 16-bit (about 8 GB, tight on a 12 GB card) or 4-bit; LoRA layers;
  gradient checkpointing; AdamW; checkpoints; export to the GGUF LoRA format `llama-server` loads.
- **Effort.** Several rounds, and the riskiest work in the plan: memory use and speed on the 4080 are unknown until
  tried.
- **Smallest first step.** Train the mail-sort adapter with Mobius's own trainer on made-up mail, and beat 64/76 on
  the same test.
- **Python route.** Two or three rounds to the same first step, with a download of several GB.

## Decisions for Andrew

1. **Run the first experiment on your PC?** A real-model run, which the project otherwise avoids while building.
   It is local only and costs nothing. Recommended: yes.
2. **Prefer Unsloth Dynamic files in the local model picker?** The experiment showed no gain at 4B, so not for now.
3. **Heretic and weight editing stay out.** Recommended: agree.
4. **How Mobius's own trainer is built** (see above).
   - **Rust on Candle:** in the core's own language, no Python, but more work and more risk.
   - **Python libraries:** proven, but a large download.

   Recommended: start in Rust on Candle with the smallest step (the mail-sort adapter beating 64/76). Fall back to
   Python only if Candle can't train it on the 4080.

## Sources (read 27 November 2026)

- Unsloth Dynamic GGUFs: https://unsloth.ai/docs/basics/dynamic-3.0-ggufs
- Unsloth package and licence: https://pypi.org/project/unsloth/2026.8.1/, changelog https://unsloth.ai/docs/new/changelog
- Heretic: https://github.com/p-e-w/heretic, README v1.0.1 https://raw.githubusercontent.com/p-e-w/heretic/v1.0.1/README.md
- llama-server flags: https://manpages.debian.org/unstable/llama.cpp-tools/llama-server.1.en.html
- Live control vectors request: https://github.com/ggml-org/llama.cpp/issues/10685
- Knowledge editing surveys: https://arxiv.org/pdf/2310.19704, https://arxiv.org/html/2406.01436v1
