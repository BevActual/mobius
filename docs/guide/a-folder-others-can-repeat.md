# A folder others can repeat

A paper's numbers are worth more when someone else can work them out again. Docs can put everything a document stands on in
one folder that opens without Mobius, and run it from the start first, so you know it works.

In the document, choose **Share**, **Share so others can repeat it…**.

## What goes in

- **The paper**, as Word, and as PDF where Mobius can make one. Your comments stay with you.
- **The data**: each sheet of the workbooks its numbers come from, as CSV, with the values worked out. A unit in a heading
  goes along ([units](units.md)).
- **The notebooks** its numbers and figures come from. They open in Jupyter.
- **What they read**: files beside a notebook that its code names, and modules of its own. Other files in that folder stay
  with you.
- **What they need**: Python's version, and `requirements.txt` with each package and its version.
- **References**: the papers it cites, as BibTeX.
- **README.md**, which says what each thing is and how to run it.

A number or a figure counts when it [keeps up](numbers-that-keep-up.md) with a sheet or a notebook. A number typed by hand
has nothing to go with it.

## Try it first

**Try it first** copies the folder to an empty place and runs its notebooks there from the first cell to the last, on this
computer. Then it holds every number and figure of the document against what came out:

- **Same number, same figure.** The folder's page says so too.
- **9.47 came out as 9.51.** If the notebook uses chance, give it a fixed seed, such as `random.seed(1)`.
- **It stopped at a cell**, often because it reads a file that isn't beside it.

This runs the notebooks' code, as **Run all** does. Nothing runs before you press it, and **Stop** ends it.

## Where it goes

**Save the folder** puts it in **Exports**, in Files. Nothing is sent anywhere.

## Good to know

- An SQL cell on a workbook becomes a line of Python that reads the CSV files, with `mobius_tables.py` beside it.
- A query on one of your databases takes along the rows it gave, up to 500. The database itself stays here.
- A file read from somewhere else on this computer is named, since others won't have it.
- A figure counts as the same only when it is drawn the same to the dot. Another version of a package can change that.
- Trying it uses the packages on this computer. Someone else installs them from `requirements.txt`.

## Related

- [Numbers that keep up](numbers-that-keep-up.md)
- [Check your math and your code](notebook-checks.md)
- [Citations that show the passage](citations-that-show-the-passage.md)
