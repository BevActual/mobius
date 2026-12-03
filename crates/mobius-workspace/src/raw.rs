//! Raw camera files for Photo. A raw file is never changed, as no photo is; to show it, Photo uses the largest JPEG the
//! camera embedded in it (every common raw format keeps one, often full size), found here with no raw decoder. On
//! Windows the full picture is read by Windows' own camera codecs (WIC, the Raw Image Extension) when they are there.
//! Raw decoders such as LibRaw are LGPL, so none is bundled.

/// The file extensions Photo opens as raw camera files.
pub const RAW_EXTENSIONS: [&str; 12] = ["dng", "cr2", "cr3", "nef", "nrw", "arw", "raf", "orf", "rw2", "pef", "srw", "x3f"];

pub fn is_raw(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, ext)| RAW_EXTENSIONS.contains(&ext.to_lowercase().as_str()))
}

/// The JPEG at the start of `bytes` (its SOI): its width and height and how long it is, when it is a JPEG a browser
/// shows (baseline or progressive, with its tables and a scan) and ends; None otherwise.
fn jpeg_at(bytes: &[u8]) -> Option<(u32, u32, usize)> {
    if bytes.get(..3)? != [0xFF, 0xD8, 0xFF] {
        return None;
    }
    let (mut at, mut size, mut tables) = (2usize, None, false);
    loop {
        if *bytes.get(at)? != 0xFF {
            return None;
        }
        let marker = *bytes.get(at + 1)?;
        if marker == 0xFF {
            at += 1;
            continue;
        }
        let len = u16::from_be_bytes([*bytes.get(at + 2)?, *bytes.get(at + 3)?]) as usize;
        if len < 2 {
            return None;
        }
        match marker {
            0xC0..=0xC2 => {
                let h = u16::from_be_bytes([*bytes.get(at + 5)?, *bytes.get(at + 6)?]) as u32;
                let w = u16::from_be_bytes([*bytes.get(at + 7)?, *bytes.get(at + 8)?]) as u32;
                let parts = *bytes.get(at + 9)?;
                if w < 16 || h < 16 || !(parts == 1 || parts == 3) {
                    return None;
                }
                size = Some((w, h));
            }
            // Lossless, arithmetic and other kinds a browser cannot show (DNG's raw data is lossless JPEG).
            0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF => return None,
            0xDB => tables = true,
            0xDA => break,
            _ => {}
        }
        at += 2 + len;
    }
    let (w, h) = size?;
    if !tables {
        return None;
    }
    // The scan runs to the end marker: inside it every 0xFF byte is followed by 0x00 or a restart marker.
    let end = bytes[at..].windows(2).position(|p| p == [0xFF, 0xD9])? + at + 2;
    Some((w, h, end))
}

/// The largest JPEG embedded in a raw file, as its bytes.
pub fn embedded_jpeg(bytes: &[u8]) -> Option<&[u8]> {
    let mut best: Option<(u64, &[u8])> = None;
    let mut at = 0;
    while at + 3 < bytes.len() {
        let Some(found) = bytes[at..].windows(3).position(|p| p == [0xFF, 0xD8, 0xFF]) else { break };
        let start = at + found;
        match jpeg_at(&bytes[start..]) {
            Some((w, h, len)) => {
                let area = u64::from(w) * u64::from(h);
                if best.is_none_or(|(a, _)| area > a) {
                    best = Some((area, &bytes[start..start + len]));
                }
                at = start + len;
            }
            None => at = start + 1,
        }
    }
    best.map(|(_, jpeg)| jpeg)
}

/// What Photo shows for a raw file: a JPEG. `small` (a thumbnail in the album) takes the embedded one, which is quick;
/// otherwise Windows' camera codecs read the full picture when they can, and the embedded JPEG is used when they can't.
pub fn picture(bytes: &[u8], small: bool) -> Result<Vec<u8>, String> {
    #[cfg(windows)]
    if !small {
        if let Ok(full) = wic::to_jpeg(bytes) {
            return Ok(full);
        }
    }
    let _ = small;
    embedded_jpeg(bytes).map(<[u8]>::to_vec).ok_or_else(|| {
        if cfg!(windows) {
            "Photo can't read this raw file: install Microsoft's Raw Image Extension (from the Microsoft Store) for its camera".to_owned()
        } else {
            "Photo can't read this raw file: it has no picture Photo can show".to_owned()
        }
    })
}

/// Windows Imaging Component: the system's (and installed extensions') codecs, which read raw files from most cameras.
#[cfg(windows)]
mod wic {
    use windows::Win32::Graphics::Imaging::{
        CLSID_WICImagingFactory, GUID_ContainerFormatJpeg, GUID_WICPixelFormat24bppBGR, IWICImagingFactory, WICBitmapEncoderNoCache, WICConvertBitmapSource,
        WICDecodeMetadataCacheOnDemand,
    };
    use windows::Win32::System::Com::StructuredStorage::CreateStreamOnHGlobal;
    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, STATFLAG_NONAME, STREAM_SEEK_SET};

    /// The raw file's full picture, read by WIC and written as a JPEG (WIC's own quality, 0.9).
    #[allow(unsafe_code)]
    pub fn to_jpeg(bytes: &[u8]) -> Result<Vec<u8>, String> {
        let e = |e: windows::core::Error| e.message().to_string();
        // SAFETY: plain COM calls on this thread; every pointer handed over lives until the call returns.
        unsafe {
            // Already initialised on this thread (in either model) is fine.
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let factory: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER).map_err(e)?;
            let stream = factory.CreateStream().map_err(e)?;
            stream.InitializeFromMemory(bytes).map_err(e)?;
            let decoder = factory.CreateDecoderFromStream(&stream, std::ptr::null(), WICDecodeMetadataCacheOnDemand).map_err(e)?;
            let frame = decoder.GetFrame(0).map_err(e)?;
            let pixels = WICConvertBitmapSource(&GUID_WICPixelFormat24bppBGR, &frame).map_err(e)?;
            let out = CreateStreamOnHGlobal(Default::default(), true).map_err(e)?;
            let encoder = factory.CreateEncoder(&GUID_ContainerFormatJpeg, std::ptr::null()).map_err(e)?;
            encoder.Initialize(&out, WICBitmapEncoderNoCache).map_err(e)?;
            let mut target = None;
            let mut options = None;
            encoder.CreateNewFrame(&mut target, &mut options).map_err(e)?;
            let target = target.ok_or("no frame")?;
            target.Initialize(options.as_ref()).map_err(e)?;
            let (mut w, mut h) = (0, 0);
            pixels.GetSize(&mut w, &mut h).map_err(e)?;
            target.SetSize(w, h).map_err(e)?;
            let mut format = GUID_WICPixelFormat24bppBGR;
            target.SetPixelFormat(&mut format).map_err(e)?;
            target.WriteSource(&pixels, std::ptr::null()).map_err(e)?;
            target.Commit().map_err(e)?;
            encoder.Commit().map_err(e)?;
            let mut stat = Default::default();
            out.Stat(&mut stat, STATFLAG_NONAME).map_err(e)?;
            let mut data = vec![0u8; usize::try_from(stat.cbSize).map_err(|_| "too big")?];
            out.Seek(0, STREAM_SEEK_SET, None).map_err(e)?;
            let mut read = 0u32;
            out.Read(data.as_mut_ptr().cast(), u32::try_from(data.len()).map_err(|_| "too big")?, Some(&mut read)).ok().map_err(e)?;
            data.truncate(read as usize);
            Ok(data)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A small baseline JPEG's markers: SOI, a quantisation table, a frame `w` × `h` with three parts, a scan, EOI.
    fn jpeg(w: u16, h: u16) -> Vec<u8> {
        let mut j = vec![0xFF, 0xD8, 0xFF, 0xDB, 0x00, 0x43, 0x00];
        j.extend([1u8; 64]);
        j.extend([0xFF, 0xC0, 0x00, 0x11, 0x08]);
        j.extend(h.to_be_bytes());
        j.extend(w.to_be_bytes());
        j.extend([0x03, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
        j.extend([0xFF, 0xDA, 0x00, 0x0C, 0x03, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3F, 0]);
        j.extend([0x12, 0xFF, 0x00, 0x34, 0xFF, 0xD0, 0x56]);
        j.extend([0xFF, 0xD9]);
        j
    }

    #[test]
    fn the_largest_embedded_jpeg_is_found_and_nothing_else() {
        let (thumb, big) = (jpeg(160, 120), jpeg(6000, 4000));
        let mut raw = b"II*\0\x08\0\0\0 raw data \xFF\xD8\xFF\x00 junk ".to_vec();
        raw.extend(&thumb);
        raw.extend([0x55; 50]);
        raw.extend(&big);
        raw.extend(b"sensor data \xFF\xD9 more");
        assert_eq!(embedded_jpeg(&raw), Some(&big[..]));
        assert_eq!(jpeg_at(&big).map(|(w, h, _)| (w, h)), Some((6000, 4000)));
        // Lossless JPEG (DNG's raw data) is not a picture a browser shows.
        let mut lossless = jpeg(6000, 4000);
        lossless[72] = 0xC3;
        assert_eq!(jpeg_at(&lossless), None);
        assert_eq!(embedded_jpeg(b"no picture here"), None);
        assert!(picture(b"no picture here", true).is_err());
        assert_eq!(picture(&raw, true).unwrap(), big);
        assert!(is_raw("DSC_0042.NEF") && is_raw("a.dng") && !is_raw("a.jpg") && !is_raw("nef"));
    }
}
