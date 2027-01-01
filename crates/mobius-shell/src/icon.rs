//! Mobius's icon and the prints for the tray, as plain pixels.

/// Red, green, blue and opacity of every pixel, row by row.
pub struct Picture {
    pub rgba: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

#[cfg_attr(target_os = "macos", allow(dead_code))]
const ICON: &[u8] = include_bytes!("../icons/icon.ico");

impl Picture {
    /// The app's icon at `size` pixels, or the next larger one it was drawn in.
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    pub fn app(size: u32) -> Option<Picture> {
        Picture::png(frame(ICON, size)?)
    }

    pub fn png(bytes: &[u8]) -> Option<Picture> {
        let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
        decoder.set_transformations(png::Transformations::normalize_to_color8() | png::Transformations::ALPHA);
        let mut reader = decoder.read_info().ok()?;
        let mut rgba = vec![0; reader.output_buffer_size()?];
        let info = reader.next_frame(&mut rgba).ok()?;
        rgba.truncate(info.buffer_size());
        // Grey with opacity, spelled out.
        if info.color_type == png::ColorType::GrayscaleAlpha {
            rgba = rgba.as_chunks::<2>().0.iter().flat_map(|[grey, opacity]| [*grey, *grey, *grey, *opacity]).collect();
        }
        (rgba.len() as u64 == u64::from(info.width) * u64::from(info.height) * 4).then_some(Picture { rgba, width: info.width, height: info.height })
    }
}

/// The picture of an .ico that is drawn at `size` pixels, else the smallest larger one, else the largest.
#[cfg_attr(target_os = "macos", allow(dead_code))]
fn frame(ico: &[u8], size: u32) -> Option<&[u8]> {
    let number = |at: usize, long: usize| ico.get(at..at + long).map(|b| b.iter().rev().fold(0usize, |n, b| n << 8 | usize::from(*b)));
    let mut frames: Vec<(u32, usize, usize)> = (0..number(4, 2)?)
        .filter_map(|i| {
            let at = 6 + 16 * i;
            // 256 is written as 0.
            let width = number(at, 1)?;
            Some((if width == 0 { 256 } else { u32::try_from(width).ok()? }, number(at + 12, 4)?, number(at + 8, 4)?))
        })
        .collect();
    frames.sort_unstable();
    let (_, from, long) = frames.iter().find(|(width, ..)| *width >= size).or(frames.last())?;
    ico.get(*from..from + long)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_icon_is_taken_in_the_size_asked_or_the_next_larger() {
        for (asked, got) in [(16, 16), (32, 32), (40, 48), (96, 128), (300, 256)] {
            let picture = Picture::app(asked).unwrap();
            assert_eq!((picture.width, picture.height), (got, got));
        }
    }

    #[test]
    fn every_print_for_the_tray_can_be_drawn() {
        for entry in std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/icons/tray")).unwrap() {
            let path = entry.unwrap().path();
            assert!(Picture::png(&std::fs::read(&path).unwrap()).is_some(), "{}", path.display());
        }
    }
}
