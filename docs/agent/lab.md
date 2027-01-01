# Lab

Lab looks inside a small language model that runs on this computer (Qwen3 0.6B), one sentence at a time. A page is a file,
`lab/<folder>/<page>.json`: the sentence, and what is changed in the model while it is read. The model itself is never changed,
so a page with an empty `changes` list shows it as it came, and taking a change out undoes it.

```json
{
  "version": 1,
  "model": "qwen3-0.6b",
  "text": "The capital of France is",
  "changes": [
    { "kind": "nudge", "layer": 11, "word": 3, "toward": "Italy", "by": 0.5 },
    { "kind": "headOff", "layer": 21, "head": 14 },
    { "kind": "number", "layer": 21, "head": 14, "row": 18, "column": 25, "to": 0.9 }
  ]
}
```

- `text`: an unfinished sentence, at most about twenty words. Lab shows the word the model would say next.
- `nudge`: what layer `layer` (1 to 28) holds for a word of the sentence (`word` counts from 0) is moved toward what it would hold
  were that word `toward`. `by` is 0 for not at all and 1 for all the way. One nudge a page.
- `headOff`: one of a layer's heads (1 to 16) brings nothing.
- `number`: one number of the table that decides where a head looks, `row` 1 to 128 and `column` 1 to 1024.

Layers early in the model work on what the words are, the middle ones on what they mean together, and the last ones on what to
say. A nudge works best between layers 5 and 15. You can't run the model yourself: write the page, and the person sees what it
does in Lab. Never say what the model will answer as if you had seen it.

A page with `"kind": "test"` compares models on this computer at one job (`"job": "mail"`, sorting 76 made-up mails). `models` are the
ids of the ones picked. Lab writes `results` itself as the test runs: `right` is how many of the 76 it put in the right group, `aMinute`
how many it did a minute, `memory` in bytes, and `message` why it has no result. Read them to answer a question about a test; never
write or change them. Fewer than four mails apart could be chance. The person starts a test in Lab: you can't.
