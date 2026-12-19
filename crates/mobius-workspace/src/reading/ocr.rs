//! Words in a picture of a page, read by the computer's own text recognition: Windows' OCR (Windows.Media.Ocr), in
//! the languages the person has installed. Nothing is downloaded and nothing leaves the computer. Elsewhere, for now,
//! pictures are not read (a Mac's Vision framework is next).
use super::Word;

#[cfg(windows)]
pub fn words(bytes: &[u8]) -> Result<Vec<Word>, String> {
    use windows::Graphics::Imaging::{BitmapDecoder, BitmapPixelFormat, SoftwareBitmap};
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
    let bitmap = decoder.GetSoftwareBitmapAsync().map_err(fail)?.get().map_err(fail)?;
    // OCR takes Gray8 or BGRA8; the largest picture it reads is OcrEngine::MaxImageDimension on a side.
    let bitmap = if bitmap.BitmapPixelFormat().map_err(fail)? == BitmapPixelFormat::Bgra8 { bitmap } else { SoftwareBitmap::Convert(&bitmap, BitmapPixelFormat::Bgra8).map_err(fail)? };
    let most = OcrEngine::MaxImageDimension().map_err(fail)?;
    if bitmap.PixelWidth().map_err(fail)? as u32 > most || bitmap.PixelHeight().map_err(fail)? as u32 > most {
        return Err(format!("that picture is larger than text recognition reads ({most} px a side); make it smaller first"));
    }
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

#[cfg(not(windows))]
pub fn words(_bytes: &[u8]) -> Result<Vec<Word>, String> {
    Err("reading words in pictures uses Windows' text recognition, which this computer does not have; PDFs with text can still be read".into())
}
