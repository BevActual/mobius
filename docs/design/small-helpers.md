# Small helpers

Some jobs need a quick judgement and no conversation: which group an email belongs in, which note says this in other
words, which photo has a boat in it. Small models do them on this computer, in Mobius's own program, in well under a
second. They are off until the person turns each on, and what they need is fetched then. They only sort and find: they
never send, archive, delete or change anything.

| Helper | Model | Download | Turned on |
|---|---|---|---|
| Sort email as it arrives | bge-small-en-v1.5 (MIT), 8 bits | 35 MB | In Mail's list, or Settings |
| Find documents and notes by meaning | the same one | none, if the first is on | In the launcher, or Settings |
| Find photos by what is in them | CLIP ViT-B/32 (MIT), 8 bits | 156 MB | In the launcher, or Settings |

Settings › What Mobius can do › Sorting and finding has all three.

## The parts

- `crates/mobius-meaning` runs the models, in Rust (tract): `words.rs` turns a line into a row of numbers, `photos.rs` a
  photo or what is asked for, and `sorter.rs` a mail into a group, with how sure it is.
- `crates/mobius-host/src/helpers` fetches the models. Each file is pinned by its revision, size and sha256 and stays in
  `helpers/` in Mobius's data folder. A model that has not been used for three minutes is put away.
- `crates/mobius-workspace/src/meaning.rs` keeps the rows of what was read, in `helpers/found.sqlite`. Turning a helper off
  deletes its rows, and its model once nothing else uses it.
- `crates/mobius-host/src/bridge/calls/helpers.rs` is what the window asks.

The tests use pretend models of a few hundred bytes (`crates/mobius-meaning/tests`). `MOBIUS_HELPERS_WORDS` and
`MOBIUS_HELPERS_PHOTOS` name a folder to use in place of what is fetched.

## Sorting email

See [Mail](mail.md), "Sorted as it arrives". The small sorter answers only where it is sure, and never about money, where
being wrong costs most: those and the unsure ones are read by the model chosen for sorting mail, which may be online, and
the offer and Settings say so. In a test of 120 made-up emails the sorter was sure of 42 and right on all 42. With Qwen3.5
4B for the rest, 111 of 120 were right; the 4B model alone had 108. Real mail is not tried yet.

**Learning** is a question of its own, asked once after the first move, and off until then. What is learned is a few rows of
numbers on this computer, used only for email like the one moved from the same sender. Settings clears it.

## Finding

- **What is read**: notes, documents and decks line by line, with their title; short lines together, long ones cut at their
  sentences. Photos (JPEG and PNG; not yet HEIC, WebP or a camera's raw files) once each, turned the way they were held. One the
  model can't read is passed over. Locked notes are left out. New and changed files are read
  within a minute, the latest first, two at a time, so a first reading doesn't take the computer over.
- **Where it shows**: in the launcher, under everything the words themselves found, as **Close in meaning** (the title, and
  the line that fits) and **Photos** (small pictures in a row). A file the words found is not said twice.
- **Few, and never what Enter does.** Something is always the nearest, so only what is near enough is shown: at most three
  documents and four photos, none much further off than the best. It can still be wrong: "tax on selling shares" finds a
  pension letter. So Enter asks Mobius, and the arrows or a click open what was found.
- **The offer** is one row, only where it would have helped: three words or more that found nothing, or words that ask for
  photos. Turned off in Settings, it isn't offered again.
- **While it gets ready** the same row says how far it is, and the results appear under the words already typed.

With 18 made-up documents and 16 questions in other words, meaning had the right document first for 14 and word search for
1. The limits (`DOCUMENTS`, `PICTURES` in `helpers/mod.rs`) were set on that same small sample and need a larger one. Reading
English works best; other languages are not tried. A photo takes about two thirds of a second here on one thread. The
launcher's own window over other apps doesn't show these yet.
