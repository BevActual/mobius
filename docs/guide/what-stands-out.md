# What stands out in a table

A sheet can look at every pair of its columns for things that go together, then check each one in rows it hadn't used yet.
You get a short list of leads, and for each whether it held up. None of it uses an AI model.

Choose a cell in the table, then **Add**, **What stands out…**.

## What you see

At the top is how many pairs of columns were looked at, and how many would look like something by chance alone. Look at
enough pairs and something always turns up, so that number is the measure for the rest.

Under it are the leads:

- **Held up in rows it hadn't seen.** It was found in two thirds of the rows and is there in the third kept back.
- **Too few rows kept back to tell.** It looks much the same there, but chance could do that.
- **Gone in the rows kept back.** It was most likely chance.

Open one to see it drawn, in words, and how big it is in the rows kept back. The rows it was found in make it look bigger
than it is. **Show the rows** lists them, and a row's number takes you to it.

It says that two things go together, not why. When both also change from the first row to the last, or one group was mostly
measured after the other, it tells you: the cause may be something else that changed along the way.

## Plan a test

**Plan a test** makes a new sheet for finding out with new measurements:

- what is expected, written down before you measure
- how many new measurements it takes to find it 4 times in 5, if it is as big as it looks
- the order to measure in, shuffled, so that nothing else that changes along the way can pass for the cause
- a column to fill in

The answer comes when the last row is filled in, and not before. Stopping as soon as it looks good is an easy way to be
fooled. Leave the old rows out: they gave you the idea, so they can't also prove it.

## How it checks

- **Columns.** Numbers, days and times, and columns of up to 12 names that come back. Notes and codes that differ in every
  row are left alone.
- **Left out.** A column worked out from another by a formula, and the same thing in other units, since those always go
  together.
- **Finding.** Two columns of numbers are compared by their order (Spearman). Numbers in groups are compared by Kruskal and
  Wallis's test, and names with names by a chi-square test. A lead is what chance would do less than 1 time in 20.
- **Checking.** In the rows kept back, only the same thing the same way round counts. Its chance is counted by shuffling those
  rows 4,999 times, or worked out exactly for names. The more leads there are, the surer each has to be (Holm's method).
- **The same answer each time.** Which rows are kept back depends only on how many there are, so looking again can't change it.

It needs at least 24 rows, and looks at up to 20,000 rows and 30 columns. Rows a filter hides are looked at too.

**Where it can still mislead.** If the same thing was measured several times, each on a row of its own, the rows kept back
aren't really new, and a lead can hold up too easily. Then test it with new measurements.

To compare groups you already have in mind, use **Add**, **Compare groups…**. To ask about the table in words, ask Mobius.

## Related

- [Check your math and your code](notebook-checks.md)
- [Numbers that keep up](numbers-that-keep-up.md)
