//! Words in a picture of a page, read by the computer's own text recognition: Windows' OCR (Windows.Media.Ocr), in
//! the languages the person has installed. Nothing is downloaded and nothing leaves the computer. Elsewhere, for now,
//! pictures are not read (a Mac's Vision framework is next).
use super::Word;

#[cfg(windows)]
pub fn words(bytes: &[u8]) -> Result<Vec<Word>, String> {
    use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapDecoder, BitmapInterpolationMode, BitmapPixelFormat, BitmapTransform, ColorManagementMode, ExifOrientationMode};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    let fail = |e: windows::core::Error| format!("the picture could not be read ({})", e.message());
    let stream = InMemoryRandomAccessStream::new().map_err(fail)?;
    let writer = DataWriter::CreateDataWriter(&stream).map_err(fail)?;
    writer.WriteBytes(bytes).map_err(fail)?;
    writer.StoreAsync().map_err(fail)?.get().map_err(fail)?;
    writer.FlushAsync().map_err(fail)?.get().map_err(fail)?;
    writer.DetachStream().map_err(fail)?;
    stream.Seek(0).map_err(fail)?;
    let decoder = BitmapDecoder::CreateAsync(&stream).map_err(fail)?.get().map_err(fail)?;
    // OCR takes Gray8 or BGRA8, up to MaxImageDimension on a side: a bigger picture is made smaller. A phone keeps which
    // way up a photo is beside its pixels, so it is turned here: OCR reads no words lying on their side.
    let (w, h) = (decoder.PixelWidth().map_err(fail)?, decoder.PixelHeight().map_err(fail)?);
    let most = OcrEngine::MaxImageDimension().map_err(fail)?;
    let transform = BitmapTransform::new().map_err(fail)?;
    if let Some((w, h)) = within(w, h, most) {
        transform.SetScaledWidth(w).map_err(fail)?;
        transform.SetScaledHeight(h).map_err(fail)?;
        transform.SetInterpolationMode(BitmapInterpolationMode::Fant).map_err(fail)?;
    }
    let bitmap = decoder.GetSoftwareBitmapTransformedAsync(BitmapPixelFormat::Bgra8, BitmapAlphaMode::Premultiplied, &transform, ExifOrientationMode::RespectExifOrientation, ColorManagementMode::DoNotColorManage).map_err(fail)?.get().map_err(fail)?;
    let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| "this computer has no text recognition language installed (Windows Settings > Time & language > Language)".to_owned())?;
    let result = engine.RecognizeAsync(&bitmap).map_err(fail)?.get().map_err(fail)?;
    let mut out = Vec::new();
    for line in result.Lines().map_err(fail)? {
        for word in line.Words().map_err(fail)? {
            let r = word.BoundingRect().map_err(fail)?;
            out.push(Word { page: 1, x: f64::from(r.X), y: f64::from(r.Y), w: f64::from(r.Width), h: f64::from(r.Height), text: word.Text().map_err(fail)?.to_string() });
        }
    }
    if out.is_empty() {
        return Err("no words were found in that picture".into());
    }
    Ok(out)
}

/// The size to make a picture of `w` by `h` so that neither side is over `most`, or `None` when it already fits.
#[cfg_attr(not(windows), allow(dead_code))]
fn within(w: u32, h: u32, most: u32) -> Option<(u32, u32)> {
    let long = w.max(h);
    let fit = |side: u32| u32::try_from(u64::from(side) * u64::from(most) / u64::from(long)).unwrap_or(most).max(1);
    (long > most).then(|| (fit(w), fit(h)))
}

#[cfg(not(windows))]
pub fn words(_bytes: &[u8]) -> Result<Vec<Word>, String> {
    Err("reading words in pictures uses Windows' text recognition, which this computer does not have; PDFs with text can still be read".into())
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_picture_too_big_to_read_is_made_smaller_in_shape() {
        assert_eq!(super::within(3024, 4032, 10_000), None);
        assert_eq!(super::within(3024, 4032, 2600), Some((1950, 2600)));
        assert_eq!(super::within(12_000, 3, 2600), Some((2600, 1)));
    }

    /// A photo of a receipt as a phone saves one: its pixels on their side, with a note of which way is up.
    #[cfg(windows)]
    #[test]
    fn a_photo_kept_on_its_side_is_read_the_right_way_up() {
        if windows::Media::Ocr::OcrEngine::TryCreateFromUserProfileLanguages().is_err() {
            eprintln!("skipped: no text recognition language here");
            return;
        }
        let words = super::words(include_bytes!("fixtures/receipt-on-its-side.jpg")).unwrap();
        let said = words.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ");
        assert!(said.contains("HARDWARE") && said.contains("TOTAL") && said.contains("34.75"), "{said}");
    }
}
