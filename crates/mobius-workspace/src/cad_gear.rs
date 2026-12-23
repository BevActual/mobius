//! Gears for CAD: real involute teeth (ISO 53's basic rack: 20°, a tooth one module above the pitch circle and 1.25
//! below it), so two gears of the same module turn together when their middles are half the sum of their teeth apart.

use std::f64::consts::PI;

pub struct Gear {
    pub teeth: u32,
    /// The size of a tooth: the pitch circle is this many mm across for each tooth.
    pub module: f64,
    /// The angle the teeth press at, in degrees.
    pub pressure: f64,
    /// How much thinner each tooth is than half its space, in mm, so the gears turn freely.
    pub play: f64,
}

impl Gear {
    pub fn pitch(&self) -> f64 { self.module * f64::from(self.teeth) / 2.0 }

    /// The outline of a gear, anticlockwise, a tooth's middle on +x. `inside`: the hole a ring gear has, whose spaces
    /// are the shape of the teeth that go in them.
    pub fn outline(&self, inside: bool) -> Vec<[f64; 2]> {
        let (z, m, a) = (f64::from(self.teeth), self.module, self.pressure.to_radians());
        let pitch = self.pitch();
        let base = pitch * a.cos();
        let (tip, root) = if inside { (pitch + 1.25 * m, pitch - m) } else { (pitch + m, (pitch - 1.25 * m).max(pitch * 0.2)) };
        let inv = |t: f64| t.tan() - t;
        // Half a tooth's angle at the base circle; a ring's spaces are wider by the play, a gear's teeth thinner.
        let play = self.play / (2.0 * pitch) * if inside { 1.0 } else { -1.0 };
        let half = PI / (2.0 * z) + inv(a) + play;
        // The angle from the tooth's middle to its side at a radius (never past the middle: a pointed tooth).
        let side = |r: f64| (half - if r > base { inv((base / r).acos()) } else { 0.0 }).max(0.0);
        let low = root.max(base);
        // A small round where the tooth meets the root.
        let gap = PI / z - side(low);
        let round = (0.38 * m).min((low - root).max(0.12 * m) * 1.6).min(gap * root * 0.45).max(0.0);
        let start = (root + round).max(if low > root { low.min(root + round) } else { root + round }).min(tip);
        let mut half_tooth: Vec<(f64, f64)> = Vec::new(); // (radius, angle from the middle), from the root up
        if round > 1e-6 {
            // From the root circle round into the side: a curve with its corner where the two would meet.
            let (p0, p1, p2) = ((root, side(root) + round / root), (root, side(root)), (start, side(start)));
            for i in 0..5 { let t = f64::from(i) / 5.0; let u = 1.0 - t; half_tooth.push((u * u * p0.0 + 2.0 * u * t * p1.0 + t * t * p2.0, u * u * p0.1 + 2.0 * u * t * p1.1 + t * t * p2.1)); }
        }
        let steps = 10;
        for i in 0..=steps { let r = start + (tip - start) * f64::from(i) / f64::from(steps); half_tooth.push((r, side(r))); }
        let mut out = Vec::with_capacity(self.teeth as usize * (half_tooth.len() * 2 + 4));
        let mut put = |r: f64, t: f64| out.push([r * t.cos(), r * t.sin()]);
        for k in 0..self.teeth {
            let mid = 2.0 * PI * f64::from(k) / z;
            // The root circle before this tooth, then up one side, over the tip and down the other.
            let from = mid - 2.0 * PI / z + half_tooth[0].1;
            let to = mid - half_tooth[0].1;
            if to - from > 1e-6 { for i in 1..3 { put(half_tooth[0].0, from + (to - from) * f64::from(i) / 3.0); } }
            for &(r, t) in &half_tooth { put(r, mid - t); }
            let over = side(tip);
            if over > 1e-6 { for i in 1..4 { put(tip, mid - over + 2.0 * over * f64::from(i) / 4.0); } }
            for &(r, t) in half_tooth.iter().rev() { if t > 1e-9 || r < tip { put(r, mid + t); } }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inside(p: [f64; 2], line: &[[f64; 2]]) -> bool {
        let mut is = false;
        for (i, a) in line.iter().enumerate() {
            let b = line[(i + 1) % line.len()];
            if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] { is = !is }
        }
        is
    }

    /// Two gears at their proper distance turn through a whole tooth without ever running into each other, and are
    /// never far from touching; so does a gear inside a ring.
    #[test]
    fn gears_mesh_as_they_turn() {
        let g = |teeth| Gear { teeth, module: 2.0, pressure: 20.0, play: 0.08 };
        let (sun, planet, ring) = (g(18), g(21), g(60));
        let (a, b, c) = (sun.outline(false), planet.outline(false), ring.outline(true));
        let far = sun.pitch() + planet.pitch();
        for i in 0..24 {
            let t = 2.0 * PI / 18.0 * f64::from(i) / 24.0;
            let turned = |p: [f64; 2], t: f64, x: f64| [p[0] * t.cos() - p[1] * t.sin() + x, p[0] * t.sin() + p[1] * t.cos()];
            // The planet turns the other way, as many teeth.
            let q = -t * 18.0 / 21.0;
            let placed: Vec<[f64; 2]> = b.iter().map(|&p| turned(p, q, far)).collect();
            assert!(a.iter().all(|&p| !inside(turned(p, t, 0.0), &placed)), "the sun runs into the planet at {i}");
            let r = q * 21.0 / 60.0;
            let hole: Vec<[f64; 2]> = c.iter().map(|&p| turned(p, r, 0.0)).collect();
            assert!(placed.iter().all(|&p| inside(p, &hole)), "the planet runs into the ring at {i}");
            let near = a.iter().map(|&p| { let p = turned(p, t, 0.0); placed.iter().map(|q| (p[0] - q[0]).hypot(p[1] - q[1])).fold(f64::MAX, f64::min) }).fold(f64::MAX, f64::min);
            assert!(near < 0.35, "{near} mm apart at {i}");
        }
    }
}
