//! How a picture in a document is shown: how wide it is, what is cropped away, and where it stands. Docs keeps it on a
//! comment line above the picture, which other Markdown readers pass over (the picture then shows whole):
//!
//! ```text
//! <!-- picture: width 45; crop 10 0 5 20; beside right -->
//! ![The sled](Plan%20files/sled.png)
//! ```
//!
//! `width` is the share of the text's width in percent; `crop` is what is cut from the left, top, right and bottom, in
//! percent of the whole picture, as Word counts it; then `center`, `right`, `beside left` or `beside right` (at that
//! side, with the words running beside it). A picture in a table's cell or inside a line has its comment right before it.
//! In Word these are the picture's size (`wp:extent`), its crop (`a:srcRect`), and its paragraph's alignment or its
//! place with text wrapped round it (`wp:anchor`, `wp:wrapSquare`).

const MARK: &str = "<!-- picture: ";

/// English Metric Units, Word's measure for pictures: to a pixel, and to a twentieth of a point.
pub(crate) const EMU_PER_PIXEL: u64 = 9_525;
pub(crate) const EMU_PER_TWIP: u64 = 635;
/// A picture with no width of its own is at most this tall, as Docs shows it (docs.css).
const TALLEST: u64 = 560 * EMU_PER_PIXEL;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Place {
    Center,
    Right,
    BesideLeft,
    BesideRight,
}

const PLACES: [(&str, Place); 4] = [("center", Place::Center), ("right", Place::Right), ("beside left", Place::BesideLeft), ("beside right", Place::BesideRight)];

/// A picture's look, its numbers in tenths of a percent.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PictureLook {
    pub width: Option<u32>,
    /// Cut from the left, top, right and bottom.
    pub crop: [u32; 4],
    pub place: Option<Place>,
}

fn tenths(word: &str) -> Option<u32> {
    word.parse::<f64>().ok().filter(|v| v.is_finite() && (0.0..=100.0).contains(v)).map(|v| (v * 10.0).round() as u32)
}

fn percent(tenths: u32) -> String {
    if tenths % 10 == 0 { (tenths / 10).to_string() } else { format!("{}.{}", tenths / 10, tenths % 10) }
}

/// A crop that leaves something of the picture, both ways; anything else is no crop.
fn sound(crop: [u32; 4]) -> [u32; 4] {
    if crop[0] + crop[2] <= 950 && crop[1] + crop[3] <= 950 { crop } else { [0; 4] }
}

/// A crop from `a:srcRect`'s sides (left, top, right, bottom, in thousandths of a percent), in tenths of a percent. A
/// negative side (space added round the picture) is none.
pub(crate) fn crop_of(sides: [Option<String>; 4]) -> [u32; 4] {
    sound(sides.map(|v| v.and_then(|v| v.trim_end_matches('%').parse::<i64>().ok()).map_or(0, |v| ((v.clamp(0, 100_000) + 50) / 100) as u32)))
}

/// `a:srcRect` for a crop; nothing for a whole picture.
pub(crate) fn src_rect(crop: [u32; 4]) -> String {
    if crop == [0; 4] {
        return String::new();
    }
    let sides: String = ["l", "t", "r", "b"].iter().zip(crop).filter(|(_, v)| *v > 0).map(|(side, v)| format!(" {side}=\"{}\"", v * 100)).collect();
    format!("<a:srcRect{sides}/>")
}

/// A crop as the window keeps it, in percent.
pub(crate) fn crop_from_json(v: &serde_json::Value) -> [u32; 4] {
    let sides: Vec<u32> = v.as_array().into_iter().flatten().filter_map(serde_json::Value::as_f64).filter(|v| (0.0..=100.0).contains(v)).map(|v| (v * 10.0).round() as u32).collect();
    <[u32; 4]>::try_from(sides).map(sound).unwrap_or_default()
}

impl PictureLook {
    pub fn parse(line: &str) -> Option<PictureLook> {
        let inner = line.trim().strip_prefix(MARK)?.strip_suffix(" -->")?;
        let mut look = PictureLook::default();
        for part in inner.split(';').map(str::trim) {
            if let Some(w) = part.strip_prefix("width ") {
                look.width = tenths(w.trim()).filter(|w| *w >= 10);
            } else if let Some(c) = part.strip_prefix("crop ") {
                let sides: Vec<u32> = c.split_whitespace().filter_map(tenths).collect();
                look.crop = <[u32; 4]>::try_from(sides).map(sound).unwrap_or_default();
            } else if let Some((_, place)) = PLACES.iter().find(|(name, _)| *name == part) {
                look.place = Some(*place);
            }
        }
        (look != PictureLook::default()).then_some(look)
    }

    /// The comment, or None for a picture that is only itself.
    pub fn line(&self) -> Option<String> {
        let mut parts = Vec::new();
        if let Some(w) = self.width {
            parts.push(format!("width {}", percent(w)));
        }
        if self.crop != [0; 4] {
            parts.push(format!("crop {}", self.crop.map(percent).join(" ")));
        }
        if let Some((name, _)) = self.place.and_then(|p| PLACES.iter().find(|(_, x)| *x == p)) {
            parts.push((*name).to_owned());
        }
        (!parts.is_empty()).then(|| format!("{MARK}{} -->", parts.join("; ")))
    }

    /// How big it is drawn in a column `room` EMU wide, on a page whose text is `tall` EMU high: its own width, or its
    /// natural size made to fit.
    pub(crate) fn extent(&self, pixels: (u32, u32), room: u64, tall: u64) -> (u64, u64) {
        let [l, t, r, b] = self.crop.map(u64::from);
        let w = (u64::from(pixels.0) * EMU_PER_PIXEL * (1000 - l - r) / 1000).max(1);
        let h = (u64::from(pixels.1) * EMU_PER_PIXEL * (1000 - t - b) / 1000).max(1);
        let (cx, most) = match self.width {
            Some(share) => (room * u64::from(share) / 1000, tall),
            None => (w.min(room), tall.min(TALLEST)),
        };
        let cy = h * cx / w;
        if cy > most { ((w * most / h).max(1), most) } else { (cx.max(1), cy.max(1)) }
    }

    /// Its paragraph's `w:jc`, for a picture on a line of its own.
    pub(crate) fn jc(&self) -> Option<&'static str> {
        match self.place {
            Some(Place::Center) => Some("center"),
            Some(Place::Right) => Some("right"),
            _ => None,
        }
    }

    /// The side it stands at with the words beside it.
    pub(crate) fn beside(&self) -> Option<&'static str> {
        match self.place {
            Some(Place::BesideLeft) => Some("left"),
            Some(Place::BesideRight) => Some("right"),
            _ => None,
        }
    }
}

/// A picture being read from a Word file (`wp:inline` or `wp:anchor`, or an old `w:pict`).
#[derive(Debug, Clone, Default)]
pub(crate) struct DrawingIn {
    /// Placed on the page rather than in the line.
    pub anchored: bool,
    /// Words run beside it.
    pub wrapped: bool,
    pub cx: u64,
    pub crop: [u32; 4],
    pub alt: String,
    /// Where it stands across the page: `left`, `center` or `right`, or how far in it starts (EMU).
    pub align: Option<String>,
    pub offset: Option<i64>,
    /// What that is measured from (`column`, `margin`, `page`).
    pub from: String,
    /// The pictures in it, as linked from the page, and each one's size in pixels. More than one in a group.
    pub pictures: Vec<(String, Option<(u32, u32)>)>,
}

impl DrawingIn {
    /// The picture's look on a page whose text is `room` EMU wide (its left margin `margin`) and `tall` high.
    pub fn look(&self, pixels: Option<(u32, u32)>, room: u64, tall: u64, margin: u64) -> PictureLook {
        let mut look = PictureLook { crop: self.crop, ..PictureLook::default() };
        // A size is said only where it isn't the one Docs would show it at anyway.
        if self.cx > 0 && room > 0 {
            let plain = pixels.map(|p| look.extent(p, room, tall).0);
            if plain.is_none_or(|plain| plain.abs_diff(self.cx) * 100 > self.cx) {
                look.width = Some(((self.cx * 1000 + room / 2) / room).clamp(10, 1000) as u32);
            }
        }
        if self.anchored {
            let middle = self.offset.map(|at| {
                let at = if self.from == "page" { at - margin as i64 } else { at };
                (at + self.cx as i64 / 2) * 100 / room.max(1) as i64
            });
            let side = match (self.align.as_deref(), middle) {
                (Some("center"), _) => "center",
                (Some("right" | "outside"), _) => "right",
                (Some(_), _) | (None, None) => "left",
                (None, Some(m)) if self.wrapped => if m > 50 { "right" } else { "left" },
                (None, Some(m)) => if (45..=55).contains(&m) { "center" } else if m > 70 { "right" } else { "left" },
            };
            look.place = match (side, self.wrapped) {
                ("center", _) => Some(Place::Center),
                ("right", true) => Some(Place::BesideRight),
                ("right", false) => Some(Place::Right),
                (_, true) => Some(Place::BesideLeft),
                _ => None,
            };
        }
        look
    }
}

/// A length in an old picture's style (`width:120pt;height:60pt`), in EMU.
pub(crate) fn style_width(style: &str) -> Option<u64> {
    let value = style.split(';').filter_map(|p| p.split_once(':')).find(|(k, _)| k.trim() == "width")?.1.trim().to_owned();
    let unit = value.trim_start_matches(|c: char| c.is_ascii_digit() || c == '.');
    let number: f64 = value[..value.len() - unit.len()].parse().ok()?;
    let each = match unit { "pt" => 12_700.0, "in" => 914_400.0, "cm" => 360_000.0, "mm" => 36_000.0, "px" => 9_525.0, _ => return None };
    Some((number * each) as u64).filter(|v| *v > 0)
}

/// A page's text in EMU, from its section's properties: how wide, how high, and the margin at its left.
pub(crate) fn text_box(sect: &str) -> (u64, u64, u64) {
    let of = |tag: &str, name: &str, default: i64| -> i64 {
        let Some(at) = sect.find(&format!("<w:{tag} ")) else { return default };
        let element = sect[at..].split('>').next().unwrap_or_default();
        element.split(&format!(" w:{name}=\"")).nth(1).and_then(|v| v.split('"').next()).and_then(|v| v.parse::<f64>().ok()).map_or(default, |v| v as i64)
    };
    let (left, right) = (of("pgMar", "left", 1440), of("pgMar", "right", 1440));
    let wide = of("pgSz", "w", 12240) - left - right;
    // A negative top margin holds the text there whatever the header does; its size is the same.
    let tall = of("pgSz", "h", 15840) - of("pgMar", "top", 1440).abs() - of("pgMar", "bottom", 1440).abs();
    (wide.max(1440) as u64 * EMU_PER_TWIP, tall.max(1440) as u64 * EMU_PER_TWIP, left.max(0) as u64 * EMU_PER_TWIP)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_look_is_read_and_written_the_same_way() {
        for line in ["<!-- picture: width 45 -->", "<!-- picture: width 33.3; crop 10 0 5.5 20; beside right -->", "<!-- picture: center -->"] {
            assert_eq!(PictureLook::parse(line).and_then(|l| l.line()).as_deref(), Some(line));
        }
        assert_eq!(PictureLook::parse("<!-- picture: crop 60 0 60 0 -->"), None, "nothing would be left");
        assert_eq!(PictureLook::parse("<!-- picture: crop 1 2 3 -->"), None);
        assert_eq!(PictureLook::parse("<!-- picture: width nan; sideways -->"), None);
    }

    #[test]
    fn a_picture_is_its_share_of_the_text_or_its_own_size_made_to_fit() {
        let room = 5_943_600;
        let half = PictureLook { width: Some(500), ..PictureLook::default() };
        assert_eq!(half.extent((800, 400), room, room), (2_971_800, 1_485_900));
        // Half of it cropped away at the sides: as wide, twice as tall for its width.
        let cropped = PictureLook { width: Some(500), crop: [250, 0, 250, 0], ..PictureLook::default() };
        assert_eq!(cropped.extent((800, 400), room, room), (2_971_800, 2_971_800));
        // A phone's screenshot does not run off the page.
        let (_, tall) = PictureLook::default().extent((1170, 2532), room, 8_229_600);
        assert_eq!(tall, TALLEST);
    }

    #[test]
    fn old_pictures_sizes_and_a_pages_text_are_read() {
        assert_eq!(style_width("position:absolute;width:72pt;height:36pt"), Some(914_400));
        assert_eq!(style_width("height:36pt"), None);
        assert_eq!(text_box("<w:sectPr><w:pgSz w:w=\"12240\" w:h=\"15840\"/><w:pgMar w:top=\"1440\" w:right=\"1800\" w:bottom=\"1440\" w:left=\"1800\"/></w:sectPr>").0, 8640 * EMU_PER_TWIP);
        assert_eq!(text_box("").0, 9360 * EMU_PER_TWIP);
    }
}
