# Units in a sheet

Write a unit after a column's name, such as `Length (m)`, and the sheet keeps track of it. The unit shows in grey, formulas
get units of their own, and adding a length to a time says so in the cell in place of a number.

## Give a column its unit

Type it in the heading, in round or square brackets: `Speed (km/h)`, `Heat [J/(kg K)]`. Or press a column's letter with the
right button and choose **Units…**, which is also under **Number format**.

The unit is part of the heading, so it goes along to Excel, CSV and notebooks. The first row has to be a header.

## What the sheet works out

A column of formulas shows the unit they come to. With `Ten swings (s)` in column B, `=B2/10` is in s and `=B2^2` in s².
**Units…** lists each column's unit and how it came about.

It tells you when something doesn't fit:

- **Units differ**, in place of a number, where a formula adds, subtracts or compares things that can't be: a length and a
  time, or metres and centimetres.
- **A dotted line** under a number whose formula comes to another unit than its heading says. Point at it to read why:
  "This comes to m, and its heading says cm. It needs × 100."
- The same for `SIN` of degrees and `LN` of a length.

## What it leaves alone

It says nothing where it can't be sure: a column with no unit, a cell of another sheet, a function it doesn't follow, or a
temperature moved to another scale. A number beside a unit takes that unit, so `=A2+0.5` is fine.

It changes only what the sheet shows. The formulas and their values stay as they are, also in copies you share.

It knows the metric units with their usual prefixes, minutes to weeks, common imperial ones, degrees, and $, €, £ and ¥.

## Related

- [What stands out in a table](what-stands-out.md)
- [A folder others can repeat](a-folder-others-can-repeat.md)
