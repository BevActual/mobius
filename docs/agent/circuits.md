# Circuits: a circuit's file

A circuit is `circuits/<folder>/<name>.json`: its parts, and the wires between their pins. Places are in squares of the
grid, x to the right and y **down**. Write the whole file back with `files.write`; keep the `id` of everything you leave
alone. The answer says what your change left wrong: put that right, then use `circuit.run` to see that it does what was
asked. `circuit.check` says all there is about a circuit, whoever drew it.

```json
{
  "version": 1,
  "parts": [
    {"id":"J1","kind":"supply","at":[0,6],"value":5,"name":"Power"},
    {"id":"R1","kind":"resistor","at":[6,2],"turn":0,"value":330},
    {"id":"D1","kind":"led","at":[10,6],"turn":90,"color":"red"},
    {"id":"GND1","kind":"ground","at":[0,10]}
  ],
  "joints": [{"id":"j1","at":[0,9]}],
  "wires": [
    {"id":"w1","from":"J1.+","to":"R1.1"},
    {"id":"w2","from":"R1.2","to":"D1.A"},
    {"id":"w3","from":"J1.-","to":"j1"},
    {"id":"w4","from":"j1","to":"GND1.1"},
    {"id":"w5","from":"D1.K","to":"j1"}
  ]
}
```

- **Parts**: `id` is what is written beside it, a letter and a number (`R1`, `C2`), with no point in it. `at` is its
  middle, `turn` 0, 90, 180 or 270 clockwise, `"flip":true` mirrors it left to right before it is turned. `name` is
  optional ("Timer").
- **Wires** go from one pin to another: `"R1.2"` is pin 2 of R1. What is joined depends only on that, never on where a
  line runs, so lines may cross. Leave `via` out: Mobius draws the corners (`"via":[[x,y],…]` fixes them).
- **Joints** are the dots where three or more wires meet: `{"id","at"}`, used by id as a wire's end. A pin may have
  several wires as well, but a joint reads better on a long rail.
- **Ground**: every `ground` is the same wire, so give each part near the bottom its own. **Names**: every `label` with
  the same `net` is the same wire (`{"id":"N1","kind":"label","net":"5V"}`), for a supply that goes many places.
- **Values** are plain numbers in V, Ω, F, H, Hz, W (0.00001 is 10 µF), or as people write them: "10k", "4k7", "100n".

| kind | pins (at turn 0) | settings |
|---|---|---|
| `supply` | `+` (0,-3) `-` (0,3) | `value` volts; `holds` amp hours, only for a battery whose size is known (0.5 is 500 mAh) |
| `signal` | `+` (0,-3) `-` (0,3) | `value` height, `hz`, `shape` sine, square, triangle, `offset` |
| `ground`, `label` | `1` (0,0) | label: `net` |
| `resistor` | `1` (-2,0) `2` (2,0) | `value`, `watts` it can take (0.25) |
| `pot` | `1` (-2,0) `W` (0,-2) `2` (2,0) | `value`, `position` 0 to 1 |
| `capacitor`, `inductor`, `fuse` | `1` (-2,0) `2` (2,0) | `value` |
| `electrolytic`, `buzzer` | `+` (-2,0) `-` (2,0) | `value` |
| `switch`, `button` | `1` (-2,0) `2` (2,0) | `on` |
| `light-sensor`, `temperature-sensor` | `1` (-2,0) `2` (2,0) | `value`; `light` 0 to 1; `temperature` °C |
| `lamp` | `1` (-2,0) `2` (2,0) | `value` volts, `watts` |
| `led` | `A` (-2,0) `K` (2,0) | `color` red, orange, yellow, green, blue, white |
| `diode`, `zener` | `A` (-2,0) `K` (2,0) | zener: `value` volts |
| `npn` | `B` (-2,0) `C` (1,-2) `E` (1,2) | `gain` |
| `pnp` | `B` (-2,0) `E` (1,-2) `C` (1,2) | `gain` |
| `nmos` | `G` (-2,0) `D` (1,-2) `S` (1,2) | `threshold` volts |
| `pmos` | `G` (-2,0) `S` (1,-2) `D` (1,2) | `threshold` volts |
| `timer` (555) | left `DIS` (-6,-4) `THR` (-6,2) `TRG` (-6,5); right `OUT` (6,-2) `CTL` (6,4); top `RST` (-2,-8) `VCC` (2,-8); bottom `GND` (0,8) | |
| `opamp` | `+` (-3,1) `-` (-3,-1) `V+` (0,-3) `V-` (0,3) `OUT` (3,0) | |
| `regulator` | `IN` (-4,0) `GND` (0,3) `OUT` (4,0) | `value` volts |
| `not` | `A` (-3,0) `Y` (3,0) | `value` logic volts |
| `and`, `or`, `nand`, `nor`, `xor` | `A` (-3,-1) `B` (-3,1) `Y` (3,0) | `value` logic volts |
| `chip`, `connector` | the names in its `pins` list | `label`, `pins` ["VCC","GND",…]; what it does is not worked out |

## The board it is made on

`circuit.board` lays the circuit out on a board and says where each part is, in millimeters from the top left corner, y
**down**, what is wrong, and `ready_to_make`. To change it, write a `board` in the circuit's file and ask again:

```json
"board": {"size":[40,28],"by_hand":false,"screws":true,"words":"Blinker","parts":[{"id":"J1","at":[6,14],"turn":90}]}
```

Everything is optional. List only parts that must be somewhere (a plug at the edge); the rest are placed round them.
Leave `size` out for a board just large enough. `by_hand` takes parts with legs. A part's `package` is one of its
`can_be`. Never write `tracks` or `vias`: Mobius lays the copper, and what is there may stay. The person saves the files
for a board maker themselves, in Board. Say that parts with one name can have their legs in another order, so the data
sheets have to be checked before ordering.

`circuit.case` with `to: "cad/Cases/<name> case.json"` makes a case for a board that is ready: a new part in CAD with a base, a
lid and holes for wires, lights, buttons and knobs. It never replaces a file. Then read skills.read app:cad to change it, and
look at it with `cad.check`.

## Drawing it well

- **Laying it out**: supply at the left, what it does from left to right, plus rail along the top, ground at the bottom.
  Leave 6 squares between two-legged parts and 4 round a chip. Line pins up so that a wire runs straight: a part turned
  90 has its first pin at the top.
- Pins of logic gates have no supply of their own to draw; `value` is what "on" is.
- An LED always needs a resistor in line. A chip or a timer wants a 100 nF capacitor across its supply.
- `circuit.run` works from simple models of usual parts. Say so when an answer is close to a limit, and never call a
  circuit on mains voltage safe.
