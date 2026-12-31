# What has been studied, and what hasn't

Mobius can sort the papers about a subject into a grid, so that you see where the work has been done and which boxes are
empty. Press Ctrl+K, choose **New research**, then **What has been studied**.

## Say what to look for

- **What the papers are about**, such as `simple pendulum, physical pendulum`. Commas separate words for the same thing.
- **Down the side** and **Across the top**: two sides of the subject, two to six lines each. A line is a name, then the words
  papers use for it: `With air resistance: drag, damping`.

**Let Mobius choose the words** has Mobius suggest the lines, with whichever model you use. Nothing is looked up until you
have seen them and press **Look them up**.

## Read the grid

Each box says how many papers have words for both its row and its column in their title or abstract. Choose a box to list
its papers, and one of those to open it. An empty box says **None found**, with the nearest papers beside it.

**An empty box is a place to look, not proof that nobody has been there.** A paper may use other words, be in another
language, or be missing from the records. So:

1. Press **Search wider**. It looks for the same words in full texts, where there are any.
2. Read the nearest papers and see what they cite.
3. **Change the words** if papers call it something else.
4. Ask someone who knows the subject.

## How it works

- **The papers** come from [OpenAlex](https://openalex.org), an open catalog that needs no account. Without one it answers
  about 100 searches a day. A subject with up to 500 papers takes one to six searches. A larger one also takes one for each
  box.
- **The sorting** is matching words, whatever their endings, so *damping* also finds *damped*. No AI model takes part, and the
  words are in the report for anyone to check.
- **Papers with no abstract** are sorted by their title alone. The page says how many there are.
- **Withdrawn papers** are left out.
- **What is sent** is the words you typed, and only when you look them up.

It is kept as a report in `workspace/research/`, in ordinary Markdown: the grid as a table, the words, and the papers with
links.

## Related

- [What stands out in a table](what-stands-out.md)
- [Check your math and your code](notebook-checks.md)
- [Second look](second-look.md)
