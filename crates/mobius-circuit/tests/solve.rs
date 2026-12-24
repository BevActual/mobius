//! The solver against what the textbooks say.
use mobius_circuit::{PATIENT, Run, State, nets, pace, read, run};
use serde_json::{Value, json};

fn wires(list: &[(&str, &str)]) -> Value { list.iter().map(|(a, b)| json!({ "from": a, "to": b })).collect() }
fn go(parts: Value, list: &[(&str, &str)], seconds: f64, samples: usize) -> (Run, Box<dyn Fn(&str) -> usize>) {
    let c = read(&json!({ "parts": parts, "wires": wires(list) }).to_string()).unwrap();
    assert!(c.left_out.is_empty(), "{:?}", c.left_out);
    let n = nets(&c);
    let r = run(&c, &n, &State::default(), seconds, samples, PATIENT).unwrap();
    (r, Box::new(move |pin| { let (p, q) = pin.split_once('.').unwrap(); let p = c.parts.iter().position(|x| x.id == p).unwrap(); if q.is_empty() { p } else { n.of[p][c.parts[p].pins.iter().position(|x| x.id == q).unwrap()] } }))
}
fn near(got: f64, want: f64, by: f64, what: &str) { assert!((got - want).abs() <= by, "{what}: {got}, not {want}"); }

#[test]
fn a_divider_and_ohms_law() {
    let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 9 }, { "id": "A", "kind": "resistor", "value": 1000 }, { "id": "B", "kind": "resistor", "value": 2000 }, { "id": "G", "kind": "ground" }]), &[("J.+", "A.1"), ("A.2", "B.1"), ("B.2", "J.-"), ("J.-", "G.1")], 0.01, 4);
    near(r.volts[at("B.1")][3], 6.0, 1e-3, "divider");
    near(r.amps[at("A.")][3], 3e-3, 1e-6, "current");
    near(r.amps[at("J.")][3], 3e-3, 1e-6, "the supply gives it");
    near(r.load[at("B.")].watts, 0.018, 1e-4, "power");
}

#[test]
fn a_capacitor_fills_through_a_resistor() {
    let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 5 }, { "id": "R", "kind": "resistor", "value": 10_000 }, { "id": "C", "kind": "capacitor", "value": 1e-5 }]), &[("J.+", "R.1"), ("R.2", "C.1"), ("C.2", "J.-")], 0.5, 100);
    for (t, v) in r.times.iter().zip(&r.volts[at("C.1")]) { near(*v, 5.0 * (1.0 - (-t / 0.1).exp()), 3e-3, "filling"); }
}

#[test]
fn a_coil_and_a_capacitor_swing_and_die_away() {
    // 10 mH, 1 µF, 20 ohms from 1 V: rings at sqrt(1/LC − (R/2L)²).
    let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 1 }, { "id": "R", "kind": "resistor", "value": 20 }, { "id": "L", "kind": "inductor", "value": 0.01 }, { "id": "C", "kind": "capacitor", "value": 1e-6 }]), &[("J.+", "R.1"), ("R.2", "L.1"), ("L.2", "C.1"), ("C.2", "J.-")], 5e-3, 200);
    let (a, w) = (20.0 / 0.02, (1e8f64 - 1e6).sqrt());
    for (t, v) in r.times.iter().zip(&r.volts[at("C.1")]) { near(*v, 1.0 - (-a * t).exp() * ((w * t).cos() + a / w * (w * t).sin()), 0.01, "ringing"); }
}

#[test]
fn a_filter_passes_what_it_should() {
    // RC low pass at its corner: 1/√2 of the wave, and a sine keeps its period.
    let hz = 1.0 / (std::f64::consts::TAU * 1e3 * 1e-7);
    let (r, at) = go(json!([{ "id": "V", "kind": "signal", "value": 1, "hz": hz }, { "id": "R", "kind": "resistor", "value": 1000 }, { "id": "C", "kind": "capacitor", "value": 1e-7 }]), &[("V.+", "R.1"), ("R.2", "C.1"), ("C.2", "V.-")], 0.01, 2000);
    let end = &r.volts[at("C.1")][1000..];
    near(end.iter().copied().fold(0.0, f64::max), 0.5f64.sqrt(), 5e-3, "height at the corner");
    near(r.swing[at("C.1")].period.unwrap(), 1.0 / hz, 1e-2 / hz, "period");
}

#[test]
fn a_light_and_its_resistor() {
    let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 5 }, { "id": "R", "kind": "resistor", "value": 157.5 }, { "id": "D", "kind": "led", "color": "red" }]), &[("J.+", "R.1"), ("R.2", "D.A"), ("D.K", "J.-")], 0.01, 2);
    near(r.volts[at("D.A")][1], 1.85, 2e-3, "a red light at 20 mA");
    near(r.amps[at("D.")][1], 0.02, 1e-4, "its current");
    assert!(r.warnings.is_empty());
    let (r, _) = go(json!([{ "id": "J", "kind": "supply", "value": 5 }, { "id": "D", "kind": "led" }]), &[("J.+", "D.A"), ("D.K", "J.-")], 0.01, 2);
    assert!(r.warnings.iter().any(|w| w.says.contains("D would burn out")), "{:?}", r.warnings);
}

#[test]
fn a_zener_holds_and_a_rectifier_rectifies() {
    let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 12 }, { "id": "R", "kind": "resistor", "value": 1000 }, { "id": "D", "kind": "zener", "value": 5.1 }]), &[("J.+", "R.1"), ("R.2", "D.K"), ("D.A", "J.-")], 0.01, 2);
    near(r.volts[at("D.K")][1], 5.1, 0.03, "zener");
    let (r, at) = go(json!([{ "id": "V", "kind": "signal", "value": 10, "hz": 50 }, { "id": "D", "kind": "diode" }, { "id": "C", "kind": "electrolytic", "value": 1e-4 }, { "id": "R", "kind": "resistor", "value": 10_000 }]), &[("V.+", "D.A"), ("D.K", "C.+"), ("C.-", "V.-"), ("R.1", "C.+"), ("R.2", "C.-")], 0.1, 500);
    let v = *r.volts[at("C.+")].last().unwrap();
    assert!(v > 9.0 && v < 9.6, "{v}");
}

#[test]
fn transistors_switch_and_amplify() {
    // 1 mA wanted by a 1 k load at gain 100: 10 µA of base through 430 k from 5 V.
    let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 5 }, { "id": "B", "kind": "resistor", "value": 430_000 }, { "id": "L", "kind": "resistor", "value": 1000 }, { "id": "Q", "kind": "npn", "gain": 100 }]), &[("J.+", "B.1"), ("B.2", "Q.B"), ("J.+", "L.1"), ("L.2", "Q.C"), ("Q.E", "J.-")], 1e-3, 2);
    let base = (5.0 - r.volts[at("Q.B")][1]) / 430e3;
    near(r.amps[at("Q.")][1] / base, 100.0, 0.1, "gain");
    assert!((0.6..0.7).contains(&r.volts[at("Q.B")][1]));
    let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 5 }, { "id": "B", "kind": "resistor", "value": 4_700 }, { "id": "L", "kind": "resistor", "value": 100 }, { "id": "Q", "kind": "pnp" }]), &[("J.+", "Q.E"), ("Q.B", "B.1"), ("B.2", "J.-"), ("Q.C", "L.1"), ("L.2", "J.-")], 1e-3, 2);
    assert!(r.volts[at("Q.C")][1] > 4.8, "a PNP full on: {}", r.volts[at("Q.C")][1]);
    // Square law: k/2 (3 − 2)² = 0.25 A saturated through 1 ohm.
    let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 5 }, { "id": "V", "kind": "supply", "value": 3 }, { "id": "L", "kind": "resistor", "value": 1 }, { "id": "Q", "kind": "nmos" }]), &[("V.+", "Q.G"), ("V.-", "J.-"), ("J.+", "L.1"), ("L.2", "Q.D"), ("Q.S", "J.-")], 1e-3, 2);
    near(r.amps[at("Q.")][1], 0.25, 1e-3, "MOSFET");
    let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 5 }, { "id": "L", "kind": "resistor", "value": 1000 }, { "id": "Q", "kind": "pmos" }]), &[("Q.G", "J.-"), ("J.+", "Q.S"), ("L.1", "Q.D"), ("L.2", "J.-")], 1e-3, 2);
    assert!(r.volts[at("Q.D")][1] > 4.9);
}

fn blinker(r2: f64) -> Value {
    json!([{ "id": "J1", "kind": "supply", "value": 5 }, { "id": "U1", "kind": "timer" }, { "id": "R1", "kind": "resistor", "value": 10_000 }, { "id": "R2", "kind": "resistor", "value": r2 }, { "id": "R3", "kind": "resistor", "value": 330 },
        { "id": "C1", "kind": "electrolytic", "value": 1e-5 }, { "id": "C2", "kind": "capacitor", "value": 1e-8 }, { "id": "D1", "kind": "led" }, { "id": "G", "kind": "ground" }])
}
const BLINKER: [(&str, &str); 15] = [("J1.+", "U1.VCC"), ("J1.+", "U1.RST"), ("J1.+", "R1.1"), ("R1.2", "U1.DIS"), ("R1.2", "R2.1"), ("R2.2", "U1.THR"), ("U1.THR", "U1.TRG"), ("C1.+", "U1.THR"), ("C1.-", "G.1"), ("U1.CTL", "C2.1"), ("C2.2", "G.1"), ("U1.GND", "G.1"), ("J1.-", "G.1"), ("U1.OUT", "R3.1"), ("R3.2", "D1.A")];

#[test]
fn a_timer_blinks_as_its_data_sheet_says() {
    let mut list = BLINKER.to_vec();
    list.push(("D1.K", "G.1"));
    let (r, at) = go(blinker(68_000.0), &list, 6.0, 600);
    let out = &r.swing[at("U1.OUT")];
    // t = 0.693 (RA + RB) C on, 0.693 RB C off.
    near(out.on.unwrap(), std::f64::consts::LN_2 * 78e3 * 1e-5, 2e-3, "on");
    near(out.period.unwrap(), std::f64::consts::LN_2 * 146e3 * 1e-5, 3e-3, "period");
    let c = &r.volts[at("C1.+")][300..];
    near(c.iter().copied().fold(0.0, f64::max), 10.0 / 3.0, 0.02, "fills to two thirds");
    near(c.iter().copied().fold(9.0, f64::min), 5.0 / 3.0, 0.02, "empties to a third");
    let lit = r.amps[at("D1.")].iter().copied().fold(0.0, f64::max);
    near(lit, 6e-3, 3e-4, "the light");
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
}

#[test]
fn a_run_goes_on_where_the_last_one_stopped() {
    let mut list = BLINKER.to_vec();
    list.push(("D1.K", "G.1"));
    let c = read(&json!({ "parts": blinker(68_000.0), "wires": wires(&list) }).to_string()).unwrap();
    let n = nets(&c);
    let whole = run(&c, &n, &State::default(), 3.0, 300, PATIENT).unwrap();
    let mut state = State::default();
    let mut volts = Vec::new();
    let cap = n.of[5][0];
    for _ in 0..30 { let r = run(&c, &n, &State::from_json(&state.json()), 0.1, 10, PATIENT).unwrap(); volts.extend_from_slice(&r.volts[cap]); state = r.state; }
    for (a, b) in whole.volts[cap].iter().zip(&volts) { near(*a, *b, 0.02, "in pieces as in one"); }
    // A value changed in between: it goes on from the same charge.
    let faster = read(&json!({ "parts": blinker(10_000.0), "wires": wires(&list) }).to_string()).unwrap();
    let r = run(&faster, &nets(&faster), &state, 1.0, 1000, PATIENT).unwrap();
    near(r.volts[cap][0], *volts.last().unwrap(), 0.05, "goes on");
    near(r.swing[cap].period.unwrap(), std::f64::consts::LN_2 * 30e3 * 1e-5, 2e-3, "faster");
}

#[test]
fn the_pace_is_the_slowest_turn() {
    let mut list = BLINKER.to_vec();
    list.push(("D1.K", "G.1"));
    let c = read(&json!({ "parts": blinker(68_000.0), "wires": wires(&list) }).to_string()).unwrap();
    near(pace(&c, &nets(&c)).unwrap(), std::f64::consts::LN_2 * 1.46, 0.01, "blinker");
    let c = read(&json!({ "parts": [{ "id": "J", "kind": "supply" }, { "id": "R", "kind": "resistor" }], "wires": wires(&[("J.+", "R.1"), ("R.2", "J.-")]) }).to_string()).unwrap();
    assert_eq!(pace(&c, &nets(&c)), None);
}

#[test]
fn op_amps_follow_amplify_and_stop_at_their_supplies() {
    let amp = |volts: f64| { let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 9 }, { "id": "V", "kind": "supply", "value": volts }, { "id": "U", "kind": "opamp" }, { "id": "A", "kind": "resistor", "value": 1000 }, { "id": "B", "kind": "resistor", "value": 9000 }, { "id": "G", "kind": "ground" }]),
        &[("J.+", "U.V+"), ("J.-", "G.1"), ("U.V-", "G.1"), ("V.-", "G.1"), ("V.+", "U.+"), ("U.OUT", "B.1"), ("B.2", "U.-"), ("A.1", "U.-"), ("A.2", "G.1")], 1e-3, 4); r.volts[at("U.OUT")][3] };
    near(amp(0.5), 5.0, 5e-3, "ten times");
    let most = amp(2.0);
    assert!((8.8..9.0).contains(&most), "stops at the supply: {most}");
}

#[test]
fn a_regulator_holds_and_needs_its_volt() {
    let reg = |volts: f64| { let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": volts }, { "id": "U", "kind": "regulator" }, { "id": "R", "kind": "resistor", "value": 100, "watts": 1 }]), &[("J.+", "U.IN"), ("U.GND", "J.-"), ("U.OUT", "R.1"), ("R.2", "J.-")], 1e-3, 4); (r.volts[at("U.OUT")][3], r.load[at("U.")].watts) };
    near(reg(9.0).0, 5.0, 0.02, "holds 5 V");
    near(reg(9.0).1, 0.2, 5e-3, "4 V at 50 mA is what it takes");
    near(reg(5.0).0, 4.0, 0.03, "a volt under what it gets");
}

#[test]
fn gates_do_logic_and_a_ring_of_them_runs() {
    let gate = |kind: &str, a: f64, b: f64| { let (r, at) = go(json!([{ "id": "A", "kind": "supply", "value": a }, { "id": "B", "kind": "supply", "value": b }, { "id": "U", "kind": kind }, { "id": "R", "kind": "resistor", "value": 10_000 }, { "id": "G", "kind": "ground" }]), &[("A.+", "U.A"), ("B.+", "U.B"), ("A.-", "G.1"), ("B.-", "G.1"), ("U.Y", "R.1"), ("R.2", "G.1")], 1e-3, 2); r.volts[at("U.Y")][1] > 2.5 };
    for (kind, truth) in [("and", [false, false, false, true]), ("or", [false, true, true, true]), ("nand", [true, true, true, false]), ("nor", [true, false, false, false]), ("xor", [false, true, true, false])] {
        for (i, want) in truth.into_iter().enumerate() { assert_eq!(gate(kind, if i & 2 > 0 { 5.0 } else { 0.0 }, if i & 1 > 0 { 5.0 } else { 0.0 }), want, "{kind} {i}"); }
    }
    let parts = json!([{ "id": "J", "kind": "supply" }, { "id": "L", "kind": "resistor" }, { "id": "A", "kind": "not" }, { "id": "B", "kind": "not" }, { "id": "C", "kind": "not" }, { "id": "K", "kind": "capacitor", "value": 1e-9 }, { "id": "R", "kind": "resistor", "value": 1000 }, { "id": "G", "kind": "ground" }]);
    let (r, at) = go(parts, &[("J.+", "L.1"), ("L.2", "G.1"), ("J.-", "G.1"), ("A.Y", "B.A"), ("B.Y", "C.A"), ("C.Y", "R.1"), ("R.2", "A.A"), ("K.1", "A.A"), ("K.2", "G.1")], 1e-4, 400);
    let p = r.swing[at("C.Y")].period.expect("it runs");
    // Where the turns of the 1 µs filter and the three 0.1 µs gates add up to half a circle.
    near(p, 0.94e-6, 0.06e-6, "ring");
}

#[test]
fn a_square_wave_and_a_flyback() {
    let (r, at) = go(json!([{ "id": "V", "kind": "signal", "shape": "square", "value": 2.5, "offset": 2.5, "hz": 1000 }, { "id": "R", "kind": "resistor", "value": 1000 }]), &[("V.+", "R.1"), ("R.2", "V.-")], 0.01, 1000);
    let s = &r.swing[at("V.+")];
    near(s.period.unwrap(), 1e-3, 1e-7, "square's period"); near(s.on.unwrap(), 5e-4, 1e-6, "half of it on"); near(s.mean, 2.5, 5e-3, "mean");
    // A coil switched off by a MOSFET, with a diode to carry its current: the drain goes no higher than a diode over the supply.
    let (r, at) = go(json!([{ "id": "J", "kind": "supply", "value": 12 }, { "id": "V", "kind": "signal", "shape": "square", "value": 5, "offset": 5, "hz": 1000 }, { "id": "L", "kind": "inductor", "value": 0.01 }, { "id": "R", "kind": "resistor", "value": 100, "watts": 5 }, { "id": "Q", "kind": "nmos" }, { "id": "D", "kind": "diode" }, { "id": "G", "kind": "ground" }]),
        &[("J.+", "L.1"), ("L.2", "R.1"), ("R.2", "Q.D"), ("Q.S", "G.1"), ("J.-", "G.1"), ("V.+", "Q.G"), ("V.-", "G.1"), ("D.A", "Q.D"), ("D.K", "J.+")], 5e-3, 500);
    let top = r.swing[at("Q.D")].most;
    assert!((12.4..13.2).contains(&top), "{top}");
}

#[test]
fn a_transistor_multivibrator_starts_and_runs() {
    let parts = json!([{ "id": "J", "kind": "supply", "value": 5 }, { "id": "RA", "kind": "resistor", "value": 1000 }, { "id": "RB", "kind": "resistor", "value": 1000 }, { "id": "BA", "kind": "resistor", "value": 47_000 }, { "id": "BB", "kind": "resistor", "value": 48_000 },
        { "id": "CA", "kind": "capacitor", "value": 1e-6 }, { "id": "CB", "kind": "capacitor", "value": 1e-6 }, { "id": "QA", "kind": "npn" }, { "id": "QB", "kind": "npn" }]);
    let (r, at) = go(parts, &[("J.+", "RA.1"), ("J.+", "RB.1"), ("J.+", "BA.1"), ("J.+", "BB.1"), ("RA.2", "QA.C"), ("RB.2", "QB.C"), ("CA.1", "QA.C"), ("CA.2", "QB.B"), ("CB.1", "QB.C"), ("CB.2", "QA.B"), ("BA.2", "QB.B"), ("BB.2", "QA.B"), ("QA.E", "J.-"), ("QB.E", "J.-")], 1.0, 500);
    // About ln 2 (47 k + 48 k) 1 µF = 66 ms, a little less for the 0.6 V of the bases.
    let p = r.swing[at("QA.C")].period.expect("it runs");
    assert!((0.05..0.075).contains(&p), "{p}");
}
