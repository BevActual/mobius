# Memory and Knowledge

Mobius can remember short facts about you between conversations, such as how you like documents laid out or who is on
your team. You can always see, correct and forget what it remembers.

## How memory works

- What Mobius remembers is kept in one plain Markdown file, `memory.md` in the
  [data folder](../getting-started/install.md#where-your-things-are-kept), one fact per line.
- Every remembered fact is added to Mobius's instructions at the start of each turn.
- Remembering and forgetting are tools like any other and follow your [permission](working-with-mobius.md#permission).
  By default Mobius asks before it remembers something ("Mobius would like to remember…").

## What Mobius remembers

**Settings › Instructions and memory** shows every fact, grouped as About you, Preferences, Projects, People and Learned
skills. Only you and your Mobius see it. It used to be the How I work page in Knowledge, and Ctrl+K still finds it by
that name.

- Something Mobius learned waits at the top, marked as Mobius's, until you **Keep** it (**Edit** changes it first), or say **Not true** and it is
  forgotten. What it would like to remember waits there too.
- Point at a line (or reach it with Tab) to **Edit**, **Forget** or **Share** it. On a line, Enter edits it and Delete
  forgets it (for what Mobius learned, Enter keeps it and Delete says Not true). Add a line, with its kind, in the row
  at the foot of the list, or with the **+** beside a section's name.

## Knowledge pages

Knowledge is the pages you, Mobius and the people you share with write together, such as a project's memory page. They
stand in [Notes](../apps/write-and-plan.md#knowledge)' list, among your notebooks. Changes to them are offered rather than
written straight in: a remembered line you chose to share, a line Mobius proposes, or one from someone else. Each
waits under **Suggested changes** with **Edit**, **Decline** and **Keep**, and either answer can be undone.

Pages are Markdown files in `workspace/wiki/`, listed in Notes under their folder: **Pages**, **Projects** and
**Shared**. Their earlier versions come from the workspace checkpoints. The **Versions** button (the clock at the end
of the page's toolbar) lists them by day and shows what putting one back would change, line by line: what comes back
in green, what goes in red. **Put this version back** restores it, and **Undo** in the line that appears brings the
page back as it was.

## Project memory

Each [space](../apps/write-and-plan.md#spaces-was-projects) has its own memory page. It stands as **Memory** in the notebook with the space's name, or
under Projects in Notes' list when there is no such notebook. What Mobius proposes in a
project's threads waits dashed in the project until you keep it.

## Searching past conversations

Mobius can search your past conversations when it needs something you said before. It only matches words that you or
Mobius wrote, not tool output or attachments.

## Searching everything you wrote

When a question could be answered from more than one app, Mobius searches all of these at once: your notes,
documents, Knowledge pages, decks, task lists, skills and project files. The search uses an index kept on this
computer, in your Mobius data folder next to the checkpoints. It matches words, not meaning, so it needs no model and
nothing is downloaded. Before each search, the index reads again any file that changed and drops any file that is
gone. Hidden folders, such as a page's kept versions, are left out.

A fact Mobius took from what you wrote is underlined, and it names where it came from, such as "Docs · Launch plan".
Press the fact, then press Open, to go to that note, document, deck, Knowledge page or task list. Mail, events and
contacts are searched with their own tools.
