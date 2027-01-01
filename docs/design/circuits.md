# Circuits

A circuit drawn from parts and wires, checked while it is drawn, tried out, and laid out on a board to have made. Its
own app, in Engineering and architecture (Andrew, 23 Dec 2026: "Yes, circuit and Try it first", then the board).

**Who it is for.** People who build small electronics or teach them: a light that blinks, a sensor that switches
something, an amplifier. It is not for chips, radio or mains wiring.

## The page

- One row at the top: Add (every kind of part), **Circuit**, **Try it** and **Board**, then that one's own tools. The page fills
  the window behind it. The parts and the checks are in the left panel, what is chosen in the inspector.
- **Everything stands on a grid**, pins too. Places in the file are in squares of it.
- **Wires are their two ends, nothing more.** Where they run is worked out each time it is drawn, square, round the
  parts and apart from one another. Drag a piece of one, or click corners while drawing it, and it keeps those.
  Lines that cross are not joined; a dot says they are.
- **Pull a wire from any pin**, or pick Wire and click. Ending on another wire joins them.
- **A part put down on a wire goes into it.** One put with its pin on another's is wired to it.
- **Values as people write them:** 4k7, 10u, 2.2 nF. Up and Down go through the values parts are sold in (E12).
- **Checks** run as it is drawn: a pin that is on nothing, no ground, a supply shorted, two parts with one name. What
  stops it from working is red on the page; the rest is a remark. Pressing one shows where.

## Try it

- It runs from the moment it is switched on. Lights glow with the current through them, wires have the color of the
  net they are on (ground blue, the supply red), and one that is pressed shows its voltage and goes on the graph.
- **Change it while it runs:** switches and buttons are pressed on the page, the chosen part's value slides from a
  tenth to ten times what it was. It goes on from where it was, with the new value.
- **It picks its own speed.** A circuit that goes round once a second runs as it is; one at 1 kHz is slowed so that a
  turn takes about a second, and the graph says so. The person can choose another speed.
- What each part has to take is watched: a light without a resistor, a resistor past its watts, a supply shorted.

## With the Desk on

The same page, laid out as every app is there ([apps-and-the-desk.md](apps-and-the-desk.md)); with the Desk off nothing here changes.

- **Parts are at the foot** with their names under them: the six used most, Chip, and **Find**, which searches every part by its name or
  what it is for, and has the wire. Values stand over names on the page ("47 kΩ", then R1).
- **Run, then Stop, is the bar's one filled button.** Drawing, Board and Shopping list are under the circuit's name, and the
  arrow at the top left goes from the board to the drawing. Taking a part while it runs stops it.
- **The card beside it** (`CircuitCard.tsx`, `circuit-says.ts`) says what the circuit does in a sentence, shows the voltage at the
  light or where a wire was pressed, and has the values that matter: what is turned by hand, then the resistor and
  capacitor on the wire that charges and empties, then what is in line with the light. A chosen part has the card to itself.
- **The sentence is read off the run, never guessed.** "It blinks twice a second" needs two whole turns; until then it says
  "It changes". Something slow is looked back at for 25 seconds.
- **How long a battery lasts** is said only when the supply says what it holds (`holds`), from the current that really runs.
- With less than 860 px for the page the card waits, and its sentence stands over the parts and opens it.

## Board

- **It is there when it is opened:** every part at its real size, placed so that the wires are short, with the copper
  laid on two sides and a board just large enough. What is left is to move what has to be somewhere: a plug at the edge,
  a light where it is seen.
- **Drag a part** and lines show what it is joined to. Let go, and only the copper that no longer fits is laid again.
- **Ground is the back of the board**, in one piece with room round everything else.
- **Two ways to have it made:** flat parts, as board makers place them, or parts with legs, to solder by hand. One part
  can be of another make than the rest.
- **It says when it is ready:** every wire laid, nothing too close together, every part on the board. Only then can it
  be saved for a board maker: one zip with the copper, the mask, the print, the drilling and the outline (Gerber and
  Excellon), a parts list and where each part goes. The limits are ones that every maker's cheapest service takes:
  0.2 mm between copper, wires of 0.3 mm (0.6 mm for the supply), holes of 0.3 mm.
- **Each part's name is printed clear of everything else**: other parts, their pads, the screws and other names. It goes
  smaller or on its side before it goes under something, and inside its own outline when there is no room round it. When
  not even that fits, it is left off, and the checks say which.
- **What was laid is written into the file** with the person's next change to the board, or when it is saved for a
  maker. Looking at it changes nothing.

## A case for it

**Make a case in CAD** makes a base and a lid from the board as it stands: its outline, its screw holes, how high each
part is, and what has to be reached from outside. It is an ordinary part in CAD, in the folder Cases, to change and print
there; making it again makes a new one, so nothing changed in CAD is lost. Circuits gives CAD a description of the board
(`Done::solid`, `crates/mobius-circuit/src/board/solid.rs`), and CAD does the rest (`crates/mobius-workspace/src/cad_case.rs`).

- **Wires come in at an edge** where the terminal is near one and nothing tall stands between; else from above. A
  terminal's wire side is put toward the nearest edge for that reason.
- **Lights show, buttons can be pressed, knobs turned**, and what senses light, warmth or makes a sound has an opening.
- **What it is made of:** a base that holds the board, a lid that clips on, a cap for each button too deep for a finger, and
  the board itself, there only to see the fit. Every shape follows named sizes (`wall`, `room`, `clear`, `inside`…), so
  a thicker wall is one number. Every piece is shaped to print without supports.
- Sizes handed over (`CaseBoard`) are those of the thing itself, in millimeters; CAD adds the clearance.
- How high parts are is what is usual for each package, not a certain maker's. No case has been printed yet either: the
  clearances are the usual ones, not measured ones. Check a tall part before printing.

## KiCad files

**Save for KiCad** (Share) makes one zip: a project with the schematic, the board as it was laid out here, and the
symbols and footprints both use. The names of the nets are the same in both, so KiCad's own checks agree. Ground is an
outline there, and KiCad fills it with copper when asked (press B). KiCad counts the two legs of a button that are one inside
as not yet joined; that is its way, not a fault.

**Open a KiCad schematic…** brings in one sheet (`.kicad_sch`, KiCad 6 and later) as a new circuit, in the window
(`circuit-kicad-in.ts`). What is joined is read as KiCad joins it. Each symbol becomes the part here that does the same;
any other is a chip with its own pins. Parts stand where they stood, and wires find their own way between them. What did
not come over as it was is said once: plain chips, values that could not be read, buses, sheets inside the sheet. A
circuit saved from here comes back as it was, since each symbol takes its settings along in a hidden field.

Checked against KiCad 7: our files with its net list and its rules for boards, and its own sample projects by comparing
what is joined to what.

## How it is worked out

`crates/mobius-circuit`, our own code with no dependency beyond serde: nodal analysis, Newton's method for the parts
that bend, Gear's second order formula with a step that follows how sharply things turn. `parts.json` there is the one
table of parts, pins and settings, read by the solver, the window and Mobius. The window asks for a quarter of a second
at a time and hands back the state it got, so nothing runs in the host between.

It is a sum over simple models of usual parts: no tolerances, no heat, nothing breaks. A timer's times are its data
sheet's formulas; a light drops what common ones do. It says what a circuit should do, not what a built one will.

The board is worked out in the same crate (`src/board`), the same way each time. Parts are placed by trying a great many
small moves and keeping those that make the wires shorter. Copper is laid on a grid of a quarter of a millimeter over
both sides, each wire the cheapest way there; one that finds no way may push others aside, which are then laid again.
Every distance is measured again afterwards from the real shapes, apart from how they were laid. Pad sizes are the usual
ones of each package (IPC-7351 for flat parts). A part's legs can be in another order from another maker, so the window
says to check the data sheet.

We looked at ngspice (BSD, but a second program with its own language) and at tscircuit (MIT, but React components
rather than a drawing). KiCad's symbols are CC BY-SA, so ours are drawn here.

## Next

1. A KiCad board brought in with its schematic; schematics of many sheets. A parts list with where to buy.
2. Copper drawn by hand, for the wire that has to go one way.
3. More parts: relays, motors, more chips by name, a small microcontroller that runs a sketch.
