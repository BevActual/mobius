# Check your math and your code

A notebook can check a derivation line by line, fit a line through measurements, try many cases at once, and say
whether your code gets known answers right. None of it uses an AI model.

## Steps of math

Write equations in a text cell, each on lines of its own:

```
$$
T = 2\pi\sqrt{\frac{L}{g}}
$$

$$
g = \frac{4\pi^2 L}{T^2}
$$
```

Equations one right after the other are read as one derivation. Beside each line you see whether it follows from the lines
above. At the first that doesn't, Mobius shows numbers that prove it: "With L = 2 and T = 1, the lines above give
g = 78.96, and this one gives 39.48."

- **Correct it** opens the cell.
- **It's a new fact** says the line is something you know, not a step. The lines after it may use it.

**How it checks.** It finds many sets of numbers that make the lines above true and tries each in the next line. A right step
holds for all of them. This is strong evidence, not a proof, and letters are first taken to be more than zero.

**What it leaves alone.** Vectors, matrices, limits, integrals without ends, and functions such as `f(x)` say **Not
checked**. So does anything after a line it couldn't read, when it can't be sure.

## Points, error bars and fitted lines

When a cell gives a table, choose **Chart**, then **Points**. Next to it, choose the column of error bars and the line to
put through them: straight, through zero, a power, or growth and decay. Under the chart are the line's values, each with its
standard error.

If every point has an error bar, each counts by its own, and the errors are taken as you gave them. Without them, how far
the points lie from the line says how sure it is.

## Many cases at once

1. Put the numbers to try in a cell of their own, such as `angle = 20  # degrees, 10 to 120`.
2. End a later cell with the value you care about, and choose **Run all**.
3. Under the numbers, choose **Try many cases…**, then one or two of them and how far each goes.

Mobius adds a cell that works the value out for every mix, up to 500, and draws it: a map for two numbers, points for one.
The cell is plain code you can change, and it runs in Jupyter too.

## Known answers

Try your code where you know the answer before you trust it where you don't. **Add › Known answers** starts a cell to fill
in:

```python
[
    {'case': 'A small swing', 'should be': 2.007, 'got': swing_time(5), 'within': 0.01},
]
```

`within` is how close is close enough: 0.01 is 1%. Run the cell to see which are right.

## Related

- [Numbers that keep up](numbers-that-keep-up.md)
- [What stands out in a table](what-stands-out.md)
- [Write and plan: Notebook](../apps/write-and-plan.md#notebook)
