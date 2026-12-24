//! Shapes of copper, and how far apart they are.
use super::packages::P;

#[derive(Clone, Copy, Debug)]
pub enum Shape { Rect(P, P), /** A line with round ends, or a disc when both are one place: its half width. */ Line(P, P, f64) }

pub fn far(a: P, b: P) -> f64 { (a[0] - b[0]).hypot(a[1] - b[1]) }
fn to_line(p: P, a: P, b: P) -> f64 {
    let d = [b[0] - a[0], b[1] - a[1]];
    let l = d[0] * d[0] + d[1] * d[1];
    let t = if l < 1e-18 { 0.0 } else { (((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l).clamp(0.0, 1.0) };
    far(p, [a[0] + d[0] * t, a[1] + d[1] * t])
}
fn lines(a: P, b: P, c: P, d: P) -> f64 {
    let side = |p: P, q: P, r: P| (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if side(a, b, c) * side(a, b, d) < 0.0 && side(c, d, a) * side(c, d, b) < 0.0 { return 0.0; }
    to_line(a, c, d).min(to_line(b, c, d)).min(to_line(c, a, b)).min(to_line(d, a, b))
}
fn inside(p: P, a: P, b: P) -> bool { p[0] >= a[0] && p[0] <= b[0] && p[1] >= a[1] && p[1] <= b[1] }
fn edges(a: P, b: P) -> [(P, P); 4] { [(a, [b[0], a[1]]), ([b[0], a[1]], b), (b, [a[0], b[1]]), ([a[0], b[1]], a)] }

impl Shape {
    pub fn disc(at: P, r: f64) -> Shape { Shape::Line(at, at, r) }
    /// Between their edges; nothing or less where they touch.
    pub fn apart(&self, o: &Shape) -> f64 {
        match (*self, *o) {
            (Shape::Line(a, b, r), Shape::Line(c, d, s)) => lines(a, b, c, d) - r - s,
            (Shape::Rect(a, b), Shape::Line(c, d, s)) | (Shape::Line(c, d, s), Shape::Rect(a, b)) => {
                if inside(c, a, b) || inside(d, a, b) { return -s; }
                edges(a, b).iter().map(|(p, q)| lines(*p, *q, c, d)).fold(f64::MAX, f64::min) - s
            }
            (Shape::Rect(a, b), Shape::Rect(c, d)) => { let x = (c[0] - b[0]).max(a[0] - d[0]); let y = (c[1] - b[1]).max(a[1] - d[1]); if x < 0.0 && y < 0.0 { x.max(y) } else { x.max(0.0).hypot(y.max(0.0)) } }
        }
    }
    pub fn from(&self, p: P) -> f64 { self.apart(&Shape::disc(p, 0.0)) }
    pub fn holds(&self, p: P) -> bool { self.from(p) <= 1e-9 }
    pub fn bounds(&self) -> [P; 2] {
        match *self {
            Shape::Rect(a, b) => [a, b],
            Shape::Line(a, b, r) => [[a[0].min(b[0]) - r, a[1].min(b[1]) - r], [a[0].max(b[0]) + r, a[1].max(b[1]) + r]],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn distances_are_between_edges() {
        let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-9, "{a} {b}");
        near(Shape::disc([0.0, 0.0], 1.0).apart(&Shape::disc([3.0, 4.0], 1.0)), 3.0);
        near(Shape::Rect([0.0, 0.0], [2.0, 2.0]).apart(&Shape::Rect([5.0, 6.0], [7.0, 7.0])), 5.0);
        near(Shape::Rect([0.0, 0.0], [2.0, 2.0]).apart(&Shape::Line([4.0, -5.0], [4.0, 5.0], 0.5)), 1.5);
        assert!(Shape::Rect([0.0, 0.0], [2.0, 2.0]).apart(&Shape::Line([-1.0, 1.0], [3.0, 1.0], 0.1)) < 0.0);
        assert!(Shape::Line([0.0, 0.0], [2.0, 2.0], 0.1).apart(&Shape::Line([0.0, 2.0], [2.0, 0.0], 0.1)) < 0.0);
        assert!(Shape::Rect([0.0, 0.0], [2.0, 2.0]).holds([1.0, 1.0]));
    }
}
