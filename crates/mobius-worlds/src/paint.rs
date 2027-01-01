//! The colours of a place's ground, seen from above.
use crate::chance::{far, mix};
use crate::plan::Plan;

/// What each kind of ground is painted with: red, green and blue.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Paints {
    pub grass: [u8; 3],
    pub dry: [u8; 3],
    pub rock: [u8; 3],
    pub sand: [u8; 3],
    pub path: [u8; 3],
}
/// The ground's heights whole, a row at a time from the low corner of a square round 0, 0.
#[derive(Clone, Copy, Debug)]
pub struct Sheet<'a> {
    pub heights: &'a [f64],
    pub across: usize,
    pub step: f64,
}
impl Sheet<'_> {
    /// How high it is and how steep, so many cells from its low corner.
    fn at(&self, u: f64, v: f64) -> (f64, f64) {
        let most = self.across - 2;
        let (i, j) = ((u as usize).min(most), (v as usize).min(most));
        let (a, b) = (u - i as f64, v - j as f64);
        let h = |i: usize, j: usize| self.heights[j * self.across + i];
        let (p, q, r, s) = (h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1));
        let (east, north) = ((q - p) * (1.0 - b) + (s - r) * b, (r - p) * (1.0 - a) + (s - q) * a);
        (p + (q - p) * a + (r - p) * b + (s - q - r + p) * a * b, far(east, north) / self.step)
    }
}

impl Plan {
    /// Rows of the ground's picture, from row `first` on, for as many as `out` has room for (four bytes to a pixel,
    /// the last one solid). The picture is `side` pixels each way; its first row is the far side.
    pub fn paint(&self, sheet: &Sheet, paints: &Paints, side: usize, first: usize, out: &mut [u8]) {
        // As light, so that what lies between two colours is between them.
        let light = |c: [u8; 3]| c.map(|v| (f64::from(v) / 255.0) * (f64::from(v) / 255.0));
        let [grass, dry, rock, sand, path] = [paints.grass, paints.dry, paints.rock, paints.sand, paints.path].map(light);
        let cells = (sheet.across - 1) as f64;
        for (row, line) in out.chunks_mut(side * 4).enumerate() {
            let j = first + row;
            for (i, pixel) in line.chunks_mut(4).enumerate() {
                let (u, v) = ((i as f64 + 0.5) / side as f64 * cells, (1.0 - (j as f64 + 0.5) / side as f64) * cells);
                let (z, steep) = sheet.at(u, v);
                let (x, y) = ((u - cells / 2.0) * sheet.step, (v - cells / 2.0) * sheet.step);
                let mut c = self.cover_where(x, y, z, steep);
                for h in self.houses_near(x, y) {
                    c.path = c.path.max(h.walked(x, y));
                }
                // Speckled, as ground is close by.
                let grain = 0.82 + 0.36 * f64::from(mix(&[i as i64, j as i64]) >> 24) / 255.0;
                for k in 0..3 {
                    let mut now = grass[k];
                    for (to, much) in [(dry[k], c.dry), (sand[k], c.sand), (rock[k], c.rock), (path[k], c.path * 0.92)] {
                        now += (to - now) * much;
                    }
                    pixel[k] = ((now * grain).clamp(0.0, 1.0).sqrt() * 255.0).round() as u8;
                }
                pixel[3] = 255;
            }
        }
    }
}
