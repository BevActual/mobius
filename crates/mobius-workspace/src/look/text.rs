//! How wide words are. With a font the computer has (Segoe UI on Windows, Helvetica or Arial on a Mac, DejaVu or Inter
//! on Linux), widths are the font's own; without one, from typical widths of a sans font's letters, close enough to see
//! that a title needs three lines and not one.
use ab_glyph::{Font, FontVec, PxScale, ScaleFont};

pub trait Measure {
    /// The width in px of `text` at `size` px and `weight` (100 to 900).
    fn width(&self, text: &str, size: f32, weight: f32) -> f32;
    /// The font to draw with, when there is one.
    fn font(&self, _bold: bool) -> Option<&FontVec> {
        None
    }
}

/// Widths from a sans font's typical letters, in em.
pub struct Guess;

pub fn guess_em(c: char) -> f32 {
    match c {
        ' ' => 0.27,
        'i' | 'j' | 'l' | '.' | ',' | ':' | ';' | '\'' | '!' | '|' | 'I' => 0.27,
        'f' | 't' | 'r' | '(' | ')' | '[' | ']' | '-' | '"' => 0.36,
        'm' | 'w' => 0.85,
        'M' | 'W' | '@' | '%' => 0.9,
        'A'..='Z' => 0.66,
        '0'..='9' => 0.56,
        c if c.is_ascii() => 0.53,
        // Most other scripts' letters are about as wide as an em; marks and the like are left at that too.
        c if c as u32 >= 0x2E80 => 1.0,
        _ => 0.58,
    }
}

impl Measure for Guess {
    fn width(&self, text: &str, size: f32, weight: f32) -> f32 {
        let bold = 1.0 + ((weight - 400.0).max(0.0) / 300.0) * 0.06;
        text.chars().map(guess_em).sum::<f32>() * size * bold
    }
}

pub struct Fonts {
    regular: FontVec,
    bold: Option<FontVec>,
}

const REGULAR: &[&str] = &[
    "C:\\Windows\\Fonts\\segoeui.ttf",
    "C:\\Windows\\Fonts\\arial.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/Library/Fonts/Arial.ttf",
    "/usr/share/fonts/opentype/inter/Inter-Regular.otf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/TTF/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
];
const BOLD: &[&str] = &[
    "C:\\Windows\\Fonts\\segoeuib.ttf",
    "C:\\Windows\\Fonts\\arialbd.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/Library/Fonts/Arial Bold.ttf",
    "/usr/share/fonts/opentype/inter/Inter-Bold.otf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
];

fn load(paths: &[&str]) -> Option<FontVec> {
    paths.iter().find_map(|p| std::fs::read(p).ok().and_then(|bytes| FontVec::try_from_vec(bytes).ok()))
}

impl Fonts {
    /// The computer's own sans font, or None when none of the usual ones is there.
    pub fn system() -> Option<Fonts> {
        let regular = load(REGULAR)?;
        Some(Fonts { regular, bold: load(BOLD) })
    }

    fn pick(&self, weight: f32) -> &FontVec {
        if weight >= 600.0 { self.bold.as_ref().unwrap_or(&self.regular) } else { &self.regular }
    }
}

impl Measure for Fonts {
    fn width(&self, text: &str, size: f32, weight: f32) -> f32 {
        let font = self.pick(weight).as_scaled(PxScale::from(size));
        let mut w = 0.0;
        let mut last = None;
        for c in text.chars() {
            let id = font.glyph_id(c);
            if id.0 == 0 && !c.is_whitespace() {
                // Not in this font: the guess, so other scripts still take room.
                w += guess_em(c) * size;
                last = None;
                continue;
            }
            if let Some(prev) = last {
                w += font.kern(prev, id);
            }
            w += font.h_advance(id);
            last = Some(id);
        }
        w
    }

    fn font(&self, bold: bool) -> Option<&FontVec> {
        Some(self.pick(if bold { 700.0 } else { 400.0 }))
    }
}

/// The font to measure with: the computer's, else the guess.
pub fn measure() -> Box<dyn Measure + Send + Sync> {
    match Fonts::system() {
        Some(f) => Box::new(f),
        None => Box::new(Guess),
    }
}

/// One measure for the whole run: the font is read once.
pub fn shared() -> &'static (dyn Measure + Send + Sync) {
    static ONE: std::sync::OnceLock<Box<dyn Measure + Send + Sync>> = std::sync::OnceLock::new();
    ONE.get_or_init(measure).as_ref()
}
