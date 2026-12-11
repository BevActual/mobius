# Forms files

A form is `forms/<folder>/<form>.json`: its questions, in order. Its title is the file's name. The answers sit beside
it in `forms/<folder>/<form> files/answers.csv`, a row an answer, with a column for when it came (`Submitted`), a
quiz's `Score` ("3/4"), then one column per question, headed by the question's title. Never change the answers file.

```json
{
  "version": 1,
  "description": "Saturday 14 March, 10am at the north beach car park.",
  "thanks": "Thanks! We'll send the details on Friday.",
  "questions": [
    {"id":"q1","kind":"text","title":"Your name","required":true},
    {"id":"q2","kind":"one","title":"T-shirt size","choices":["S","M","L","XL"]},
    {"id":"q3","kind":"yesno","title":"Can you drive others?","go":{"No":"q5"}},
    {"id":"q4","kind":"number","title":"How many seats?"},
    {"id":"q5","kind":"section","title":"Anything else","help":"Optional."},
    {"id":"q6","kind":"long","title":"Allergies or needs"}
  ]
}
```

Keep one question a line. Every question has an `id` (keep the ids of questions you leave alone; new ones get new
ids like `q7`), a `kind` and a `title`. Optional on any: `help` (a line under it) and `"required": true`.

Kinds:
- `text` (short answer), `long` (paragraph), `date` (YYYY-MM-DD), `number`, `file` (a file attached).
- `one` (pick one) and `many` (pick any): `"choices": ["…", "…"]`.
- `scale`: `"min"` and `"max"` (1 and 5 if left out; at most 10 apart), and words for the ends, `"low"` and `"high"`.
- `yesno`: answers are `Yes` or `No`.
- `rank`: `"choices"` to put in order; an answer is the choices best first, joined with `; `.
- `times` (meeting times): `"choices"` are times `YYYY-MM-DDTHH:MM`, `"minutes"` the length (60 if left out). An
  answer lists the times that suit, joined with `; `; a time with `?` after it means "if need be".
- `section`: not a question; a heading that starts a part of the form (its `title`, and `help` under it).

Branching: on a `one` or `yesno` question, `"go": {"<answer>": "<question id>"}` jumps forward to that question when
that answer is given (the questions between are skipped); `"end"` ends the form. Jumps back are ignored.

Checking answers: on a `text`, `long` or `number` question, `"check"` says what a good answer looks like:
`{"kind": "email"}`, `{"kind": "link"}` (text only), `{"kind": "length", "min": 10, "max": 200}` (characters),
`{"kind": "range", "min": 0, "max": 120}` (number only), or `{"kind": "pattern", "pattern": "[A-Z]{2}\\d{4}"}` (the
whole answer must match; 200 characters at most). Add `"message"` to say what is wanted ("Like AB1234").
`"shuffle": true` on a `one` or `many` question shows its choices in a new order to each person.

Quizzes: `"quiz": true` at the top. Give each marked question its right `answer` (a choice, a list of choices for
`many`, a number or words; words match without case) and, if not 1, its `"points"`.

Polls: `"poll": true` at the top shows whoever answers the results so far. For a meeting poll put a `text`
question "Your name" first.

Where else answers go: `"send": {"sheet": {"workbook": "…", "sheet": "…"}}` or
`"send": {"database": {"name": "…", "table": "…"}}`. Only set this when asked.

To sum up answers, read the answers CSV and count by column; quote numbers you counted, never guess.
