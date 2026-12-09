# Cards files

A deck of flashcards is `cards/<folder>/<deck>.json`. Its title is the file's name. Every review is a row of
`cards/<folder>/<deck> files/reviews.csv`, from which the app works out when each card comes back (FSRS). Never
change the reviews file; a card's place in its learning lives only there.

```json
{
  "version": 1,
  "cards": [
    {"id":"c1","front":"Capital of Peru?","back":"Lima"},
    {"id":"c2","front":"{{c1::Mitochondria}} turn food into the cell's {{c2::energy}}.","back":"As ATP."},
    {"id":"c3","front":"What bird is this?","back":"A robin","picture":"robin.jpg","tags":["birds"]}
  ]
}
```

Keep one card a line. Each card has an `id` (keep the ids of cards you leave alone; new cards get new ids like `c4`;
no dots or commas) and a `front`. `back` is the answer; on a cloze card it is extra words shown with the answer.

Cloze: `{{c1::words}}` in the front hides those words; `{{c1::words::hint}}` shows the hint in the blank. Each
number is its own card, so `{{c1::…}}` and `{{c2::…}}` in one front make two cards; the same number twice hides both
together.

`picture` is a file in the deck's files folder (`<deck> files/`), shown with the front. `tags` are words to find a card
by. `"newPerDay": n` at the top changes how many new cards a day are shown (20 if left out).

Good cards ask one thing each, in few words. When making cards from a page, read the page first and take its facts
as they are written; do not add facts the page does not say.
