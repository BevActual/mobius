//! Chance made of whole numbers, so that it is the same everywhere, and the noise land is made of.

/// A number by chance for these whole numbers, always the same one.
pub fn mix(keys: &[i64]) -> u32 {
    let mut a: u32 = 2_166_136_261;
    for k in keys {
        for part in [*k as u32, (*k >> 32) as u32] {
            a = (a ^ part).wrapping_mul(16_777_619);
            a = (a ^ (a >> 15)).wrapping_mul(0x2c1b_3c6d);
            a = (a ^ (a >> 12)).wrapping_mul(0x297a_2d39);
            a ^= a >> 15;
        }
    }
    a
}
/// The same as a number from 0 up to, not including, 1.
pub fn part(keys: &[i64]) -> f64 {
    f64::from(mix(keys)) / 4_294_967_296.0
}
/// 0 below `a`, 1 above `b`, and a soft step between.
pub fn soft(a: f64, b: f64, x: f64) -> f64 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
pub fn far(x: f64, y: f64) -> f64 {
    (x * x + y * y).sqrt()
}

/// Sixteen ways round, for the slopes of the noise.
const WAYS: [(f64, f64); 16] = {
    const A: f64 = 0.923_879_532_511_286_7;
    const B: f64 = 0.382_683_432_365_089_8;
    const C: f64 = std::f64::consts::FRAC_1_SQRT_2;
    [(1.0, 0.0), (A, B), (C, C), (B, A), (0.0, 1.0), (-B, A), (-C, C), (-A, B), (-1.0, 0.0), (-A, -B), (-C, -C), (-B, -A), (0.0, -1.0), (B, -A), (C, -C), (A, -B)]
};
/// Smooth ups and downs, about -1 to 1, one to each unit.
pub fn noise(x: f64, y: f64, seed: i64) -> f64 {
    let (i, j) = (x.floor(), y.floor());
    let (u, v) = (x - i, y - j);
    let at = |di: f64, dj: f64| {
        let (a, b) = WAYS[(mix(&[(i + di) as i64, (j + dj) as i64, seed]) >> 28) as usize];
        a * (u - di) + b * (v - dj)
    };
    let ease = |t: f64| t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
    let (a, b) = (ease(u), ease(v));
    let (low, high) = (at(0.0, 0.0) * (1.0 - a) + at(1.0, 0.0) * a, at(0.0, 1.0) * (1.0 - a) + at(1.0, 1.0) * a);
    (low * (1.0 - b) + high * b) * 1.6
}
/// Noise on noise, each half as large and twice as close; `ridge` folds it into crests.
pub fn layers(x: f64, y: f64, seed: i64, count: usize, ridge: bool) -> f64 {
    let (mut sum, mut much, mut x, mut y) = (0.0, 0.5, x, y);
    for k in 0..count {
        let n = noise(x, y, seed + k as i64);
        sum += much * if ridge { 1.0 - 2.0 * n.abs() } else { n };
        much *= 0.5;
        // Turned each time, so that the layers' squares do not lie over each other.
        (x, y) = (1.6 * x - 1.2 * y + 17.3, 1.2 * x + 1.6 * y - 9.1);
    }
    sum
}
