//! How a game is photographed: what is in focus, how bright it comes out, what the lens adds, and the film look over it.
use serde::Deserialize;

/// What is in focus. Without one, everything is.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(untagged)]
pub enum Focus { /** So many metres off. */ At(f64), /** `you`, or a thing by its id. */ On(String) }

/// A share goes from 0 to 1.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Lens {
    /// One of `LOOKS`, and how much of it.
    pub look: Option<String>,
    pub much: f64,
    pub focus: Option<Focus>,
    /// How far what is not in focus is from sharp.
    pub blur: f64,
    /// Stops brighter, or darker.
    pub bright: f64,
    /// The eye gets used to a dark room.
    pub adapts: bool,
    /// How much what is bright shines over its edges; dark corners; grain; and how much what moves is smeared.
    pub glow: f64,
    pub corners: f64,
    pub grain: f64,
    pub smear: f64,
}
impl Default for Lens {
    fn default() -> Self { Lens { look: None, much: 1.0, focus: None, blur: 0.4, bright: 0.0, adapts: true, glow: 0.3, corners: 0.0, grain: 0.0, smear: 0.0 } }
}

/// A film look: how colourful and how hard it is, how far its blacks are lifted, and the colours its dark and its bright
/// parts lean to (added to the dark ones, multiplied into the bright ones).
pub struct Look { pub id: &'static str, pub colourful: f32, pub hard: f32, pub faded: f32, pub dark: [f32; 3], pub light: [f32; 3] }
pub static LOOKS: [Look; 7] = [
    Look { id: "golden", colourful: 1.1, hard: 1.04, faded: 0.0, dark: [0.02, 0.005, -0.01], light: [1.08, 1.0, 0.82] },
    Look { id: "cold", colourful: 0.82, hard: 1.08, faded: 0.0, dark: [-0.015, 0.005, 0.035], light: [0.93, 0.99, 1.06] },
    Look { id: "faded", colourful: 0.72, hard: 0.86, faded: 0.09, dark: [0.0, 0.01, 0.02], light: [1.0, 0.98, 0.93] },
    Look { id: "bleached", colourful: 0.42, hard: 1.3, faded: 0.0, dark: [0.0, 0.0, 0.01], light: [1.02, 1.01, 0.98] },
    Look { id: "vivid", colourful: 1.38, hard: 1.14, faded: 0.0, dark: [0.0, 0.0, 0.0], light: [1.0, 1.0, 1.0] },
    Look { id: "cinema", colourful: 1.05, hard: 1.12, faded: 0.01, dark: [-0.025, 0.012, 0.03], light: [1.07, 1.0, 0.88] },
    Look { id: "black-and-white", colourful: 0.0, hard: 1.22, faded: 0.0, dark: [0.0, 0.0, 0.0], light: [1.0, 1.0, 1.0] },
];
pub fn named(id: &str) -> Option<&'static Look> { LOOKS.iter().find(|l| l.id == id) }

impl Lens {
    pub fn check(&self) -> Result<(), String> {
        if let Some(id) = self.look.as_deref().filter(|id| named(id).is_none()) { return Err(format!("there is no film look “{id}”. There are: {}.", LOOKS.iter().map(|l| l.id).collect::<Vec<_>>().join(", "))) }
        for (name, v) in [("much", self.much), ("blur", self.blur), ("glow", self.glow), ("corners", self.corners), ("grain", self.grain), ("smear", self.smear)] { if !(0.0..=1.0).contains(&v) { return Err(format!("a lens's `{name}` goes from 0 to 1")) } }
        if !(-4.0..=4.0).contains(&self.bright) { return Err("a lens's `bright` is stops, from -4 to 4".into()) }
        if matches!(self.focus, Some(Focus::At(far)) if !(0.1..=10_000.0).contains(&far)) { return Err("a lens's `focus` in metres is more than 0.1".into()) }
        Ok(())
    }
}

/// How open a lens is, in stops, for what is endlessly far to be a spot of `part` of the picture's height, when it is
/// focused `near` metres off and sees `wide` radians from top to bottom on film so `high` in metres.
pub fn stops(part: f64, near: f64, wide: f64, high: f64) -> f64 {
    let long = high / 2.0 / (wide / 2.0).tan();
    (long * long / ((near - long).max(0.01) * high * part.max(1e-6))).clamp(0.001, 1000.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_lens_is_read_and_checked() {
        let read = |json: &str| serde_json::from_str::<Lens>(json).map_err(|e| e.to_string()).and_then(|l| l.check().map(|()| l));
        assert_eq!(read("{}"), Ok(Lens::default()));
        assert_eq!(read(r#"{"focus":"lamp","look":"cinema"}"#).map(|l| (l.focus, l.look)), Ok((Some(Focus::On("lamp".into())), Some("cinema".into()))));
        assert_eq!(read(r#"{"focus":4}"#).map(|l| l.focus), Ok(Some(Focus::At(4.0))));
        assert!(read(r#"{"look":"purple"}"#).is_err_and(|e| e.contains("black-and-white")) && read(r#"{"grain":2}"#).is_err() && read(r#"{"bright":9}"#).is_err() && read(r#"{"focus":0}"#).is_err());
        // Twice the spot is half the stops, and what is near needs a smaller hole for the same spot.
        let (one, two, near) = (stops(0.01, 8.0, 0.8, 0.02), stops(0.02, 8.0, 0.8, 0.02), stops(0.01, 2.0, 0.8, 0.02));
        assert!((one / two - 2.0).abs() < 1e-6 && near > one * 3.5);
    }
}
