# Studio speed, for row 4 of next-cut.md

Run on Andrew's PC, from a checkout and a Mobius build that both have PR 1844 (not 0.1.46: its Rendered look, paint
brushes and sliders are what is measured):

    node scripts/studio-speed/run.mjs --exe <the built mobius-shell.exe> --release <commit>

- A test copy with its own throwaway folder (MOBIUS_TEST=1). Nothing real is opened.
- It drives the page over the debugging port, not the computer's mouse or keys. The window must stay in sight, on a
  monitor not in use, with the PC idle and plugged in. 3 to 6 minutes.
- Notebook needs a Python with numpy and matplotlib. `--python <folder>` names it, and without one that part is skipped.
- Send back the JSON it writes.

On the cloud computer, which has no graphics card: Paint 59 frames a second with every brush, Turn into a painting 26 s,
a notebook chart 0.5 s after each step. 3D and Rooms can't be judged there.
