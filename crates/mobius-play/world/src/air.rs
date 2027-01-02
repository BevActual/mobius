//! A sky made by rule: what a game says of it, and what the air does to the sun's light. The sky itself is drawn on the
//! graphics card (src/skymaker.wgsl), which reckons the same way; here is what the rest of the game needs to know of it.
use crate::files::{Sky, Sun};
use serde::Deserialize;
use std::f64::consts::PI;

/// What a made sky is, besides where its sun stands. What is a share goes from 0 to 1.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Made {
    /// The time of day, 0 to 24: how high the sun stands, or at night the moon, among stars.
    pub time: f64,
    /// How much of the sky clouds cover.
    pub clouds: f64,
    /// How tall they grow, and how low they hang, in kilometres.
    pub tall: f64,
    pub low: f64,
    /// Thin clouds high over the others.
    pub thin: f64,
    pub haze: f64,
    /// How fast the clouds drift.
    pub wind: f64,
    /// Another number is other clouds.
    pub seed: u32,
}
impl Default for Made {
    fn default() -> Self { Made { time: 14.5, clouds: 0.0, tall: 1.6, low: 1.2, thin: 0.0, haze: 0.15, wind: 0.0, seed: 1 } }
}
impl Made {
    pub fn night(&self) -> bool { !(5.75..=18.25).contains(&self.time) }
    /// How high the sun stands then, or the moon, in degrees (play-skies.ts reckons the same).
    pub fn height(&self) -> f64 {
        let (since, high) = if self.night() { ((self.time + 6.0).rem_euclid(24.0), 50.0) } else { (self.time - 6.0, 62.0) };
        (high * (since / 12.0 * PI).sin()).max(if self.night() { 8.0 } else { 0.6 })
    }
    pub fn check(&self) -> Result<(), String> {
        for (name, v) in [("clouds", self.clouds), ("thin", self.thin), ("haze", self.haze), ("wind", self.wind)] { if !(0.0..=1.0).contains(&v) { return Err(format!("a made sky's `{name}` goes from 0 to 1")) } }
        if !(0.0..=24.0).contains(&self.time) { return Err("a made sky's `time` is 0 to 24 o'clock".into()) }
        if !(0.2..=12.0).contains(&self.tall) { return Err("a made sky's clouds are 0.2 to 12 km `tall`".into()) }
        if !(0.3..=8.0).contains(&self.low) { return Err("a made sky's clouds hang 0.3 to 8 km high (`low`)".into()) }
        Ok(())
    }
}

type Hue = [f64; 3];
const GROUND: f64 = 6360.0;
const TOP: f64 = 80.0;
/// How bright the sun is outside the air, where 1 is a sky as bright as the camera is set for.
pub const SUN: f64 = 14.0;
pub const MOON: f64 = 0.6;
const BLUE: Hue = [5.802e-3, 13.558e-3, 33.1e-3];
const OZONE: Hue = [0.650e-3, 1.881e-3, 0.085e-3];
fn each(f: impl Fn(usize) -> f64) -> Hue { std::array::from_fn(f) }

struct Air { dusty: f64, thins: f64 }
struct Here { blue: Hue, dust: f64, lost: Hue }
impl Air {
    fn new(haze: f64) -> Air { Air { dusty: 0.4 + 9.0 * haze * haze, thins: 1.2 - 0.4 * haze } }
    fn at(&self, high: f64) -> Here {
        let (b, dust) = ((-high / 8.0).exp(), 3.996e-3 * self.dusty * (-high / self.thins).exp());
        let o = (1.0 - (high - 25.0).abs() / 15.0).max(0.0);
        Here { blue: each(|k| BLUE[k] * b), dust, lost: each(|k| BLUE[k] * b + dust * 1.11 + OZONE[k] * o) }
    }
    /// How much comes through from outside, by how high one is and how high it stands.
    fn through(&self, high: f64, up: f64) -> Hue {
        let p = GROUND + high;
        let low = p * p * (up * up - 1.0) + GROUND * GROUND;
        if up < 0.0 && low > 0.0 { return [0.0; 3] }
        let far = -p * up + (p * p * (up * up - 1.0) + (GROUND + TOP) * (GROUND + TOP)).sqrt();
        let n = 32;
        let mut lost = [0.0; 3];
        for i in 0..n {
            let t = (f64::from(i) + 0.5) / f64::from(n);
            let s = far * t * t;
            let here = self.at((p * p + s * s + 2.0 * s * p * up).sqrt() - GROUND);
            lost = each(|k| lost[k] + here.lost[k] * far * 2.0 * t / f64::from(n));
        }
        lost.map(|v| (-v).exp())
    }
    /// What is seen that way, `up` over the horizon and `round` away from the sun, from the ground.
    fn look(&self, up: f64, round: f64, sun_up: f64) -> Hue {
        let flat = (1.0 - up * up).sqrt() * round.cos();
        let c = flat * (1.0 - sun_up * sun_up).sqrt() + up * sun_up;
        let lobe = |k: f64| (1.0 - k * k) / (4.0 * PI * (1.0 + k * k - 2.0 * k * c).max(1e-4).powf(1.5));
        let (blue, dust) = (3.0 / (16.0 * PI) * (1.0 + c * c), lobe(0.8) * 0.75 + lobe(0.3) * 0.25);
        let far = -GROUND * up + (GROUND * GROUND * (up * up - 1.0) + (GROUND + TOP) * (GROUND + TOP)).sqrt();
        let (mut light, mut comes, mut was) = ([0.0; 3], [1.0; 3], 0.0);
        let n = 24;
        for i in 0..n {
            let t = f64::from(i + 1) / f64::from(n);
            let to = far * t * t;
            let (step, s) = (to - was, (was + to) / 2.0);
            was = to;
            let r = (GROUND * GROUND + s * s + 2.0 * s * GROUND * up).sqrt();
            let (here, u) = (self.at(r - GROUND), (GROUND * sun_up + s * c) / r);
            let sun = self.through(r - GROUND, u);
            // What was scattered more than once is about as much again, alike from all sides.
            let again = self.through(r - GROUND, u.max(0.0) * 0.8 + 0.2);
            for k in 0..3 {
                let gone = (-here.lost[k] * step).exp();
                light[k] += comes[k] * (1.0 - gone) / here.lost[k].max(1e-7) * ((here.blue[k] * blue + here.dust * dust) * sun[k] + (here.blue[k] + here.dust) * again[k] * 0.035 * (u + 0.25).clamp(0.0, 1.0));
                comes[k] *= gone;
            }
        }
        light
    }
}
fn hex(c: Hue) -> String {
    let to = |v: f64| { let v = v.clamp(0.0, 1.0); ((if v <= 0.003_130_8 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 }) * 255.0).round() as u8 };
    format!("#{:02x}{:02x}{:02x}", to(c[0]), to(c[1]), to(c[2]))
}
fn bright(c: Hue) -> f64 { c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722 }

/// What a made sky is for the rest of the game: its sun as the air leaves it, its colours, and how far one sees.
pub fn sky(made: &Made, from: f64, height: f64) -> Sky {
    let (air, up) = (Air::new(made.haze.clamp(0.0, 1.0)), height.to_radians().sin());
    let night = made.night();
    let strong = if night { MOON } else { SUN };
    // Clouds stand before the sun more often the more there are.
    let t = ((made.clouds - 0.55) / 0.4).clamp(0.0, 1.0);
    let covered = t * t * (3.0 - 2.0 * t);
    let sun = air.through(0.0, up);
    let much = bright(sun) * (1.0 - 0.94 * covered) * (1.0 - 0.3 * made.thin) * if night { 0.16 } else { 1.4 };
    let most = sun[0].max(sun[1]).max(sun[2]).max(1e-6);
    // By the moon one sees less color, and what there is seems blue.
    let hue = if night { each(|k| sun[k] / most * [0.5, 0.63, 0.93][k]) } else { sun.map(|v| v / most) };
    let seen = |high: f64, round: f64| {
        let c = air.look(high.to_radians().sin(), round, up).map(|v| v * strong);
        // Under many clouds it is as grey as they are.
        let grey = (bright(air.look(0.7, PI / 2.0, up)) * 1.1 + bright(sun) * up.max(0.0) * 0.045) * strong;
        each(|k| c[k] + (grey * [0.96, 0.99, 1.05][k] - c[k]) * covered * 0.85)
    };
    let horizon = seen(1.0, PI * 0.5);
    Sky {
        made: Some(made.clone()), real: None,
        top: hex(seen(80.0, PI / 2.0)), middle: hex(seen(25.0, PI / 2.0)), horizon: hex(horizon), below: hex(horizon.map(|v| v * 0.55)),
        strength: 1.0, sun: Sun { from, height, colour: hex(hue), strength: (much * 1000.0).round() / 1000.0 },
        clear: (1800.0 * (1.0 - made.haze).powi(2) + 90.0).round(), bounces: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_air_colours_the_sun_and_the_sky() {
        let at = |height: f64, made: &str| sky(&serde_json::from_str::<Made>(made).expect("made"), 0.0, height);
        let part = |hex: &str, k: usize| i32::from_str_radix(&hex[1 + k * 2..3 + k * 2], 16).expect("hex");
        let (noon, dusk) = (at(50.0, "{}"), at(3.0, "{}"));
        assert!(noon.sun.strength > 0.8 && dusk.sun.strength < noon.sun.strength / 2.0, "{} {}", noon.sun.strength, dusk.sun.strength);
        assert!(part(&noon.sun.colour, 2) > 200 && part(&dusk.sun.colour, 2) < 120, "{} {}", noon.sun.colour, dusk.sun.colour);
        assert!(part(&noon.top, 2) > part(&noon.top, 0) + 40, "{}", noon.top);
        // Many clouds hide the sun, haze takes away what is far, and a night is dark.
        assert!(at(50.0, r#"{"clouds":1}"#).sun.strength < 0.1 && at(50.0, r#"{"haze":0.9}"#).clear < 120.0);
        let night = at(40.0, r#"{"time":23}"#);
        assert!(night.sun.strength < 0.2 && part(&night.top, 2) < 110, "{} {}", night.sun.strength, night.top);
        assert!(Made { clouds: 2.0, ..Made::default() }.check().is_err() && Made::default().check().is_ok());
        let high = |time: f64| Made { time, ..Made::default() }.height();
        assert!((high(12.0) - 62.0).abs() < 1e-9 && high(18.0) < 1.0 && (high(0.0) - 50.0).abs() < 1e-9 && high(8.0) == high(16.0).min(high(8.0)));
    }
}
