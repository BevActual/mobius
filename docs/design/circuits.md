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
- **What was laid is written into the file** with the person's next change to the board, or when it is saved for a
  maker. Looking at it changes nothing.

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

## A case

CAD makes a case round a board: `mobius_workspace::cad_case` takes a `CaseBoard` (its outline, thickness, screw holes, how
high and how wide its parts are, and the openings: which side, where, what size and what for) and gives back an ordinary
part, a base, a lid that clips on, a cap for each button that lies too deep for a finger, and the board itself, there only
to see the fit. Every shape follows named sizes (`wall`, `room`, `clear`, `inside`…), so a thicker wall is one number.
Sizes handed over are those of the thing itself; CAD adds the clearance. Every piece is shaped to print without supports.
No case has been printed yet: the clearances are the usual ones, not measured ones.

## Next

1. KiCad files in and out; a parts list with where to buy.
2. Copper drawn by hand, for the wire that has to go one way. A case for the board, in CAD.
3. More parts: relays, motors, more chips by name, a small microcontroller that runs a sketch.
