//! Finishing a WebM the window recorded. The window's recorder writes as it goes, so its file says neither how long it
//! is nor where its pictures are: a player cannot show its length, and jumping about in it means reading it from the
//! start. This writes the same sound and pictures again with both, and drops a last piece that was cut off half way
//! (the computer stopped while recording).
use std::fs::File;
use std::io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::Path;

const EBML: u32 = 0x1A45_DFA3;
const SEGMENT: u32 = 0x1853_8067;
const INFO: u32 = 0x1549_A966;
const SCALE: u32 = 0x2A_D7B1;
const DURATION: u32 = 0x4489;
const TRACKS: u32 = 0x1654_AE6B;
const TRACK: u32 = 0xAE;
const TRACK_NUMBER: u32 = 0xD7;
const TRACK_TYPE: u32 = 0x83;
const CLUSTER: u32 = 0x1F43_B675;
const CLUSTER_TIME: u32 = 0xE7;
const SIMPLE_BLOCK: u32 = 0xA3;
const BLOCK_GROUP: u32 = 0xA0;
const BLOCK: u32 = 0xA1;
const CUES: u32 = 0x1C53_BB6B;
const CUE: u32 = 0xBB;
const CUE_TIME: u32 = 0xB3;
const CUE_WHERE: u32 = 0xB7;
const CUE_TRACK: u32 = 0xF7;
const CUE_CLUSTER: u32 = 0xF1;
/// The pieces that sit directly in the segment; one of them ends a cluster that does not say how long it is.
const TOP: [u32; 8] = [INFO, TRACKS, CLUSTER, CUES, 0x114D_9B74, 0x1254_C367, 0x1043_A770, 0x1941_A469];
/// The most read whole into memory of a piece that is not sound or pictures.
const MAX_SMALL: u64 = 4 * 1024 * 1024;

fn bad(what: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, format!("not a WebM this can finish: {what}"))
}

struct Reader {
    file: BufReader<File>,
    at: u64,
    len: u64,
}

impl Reader {
    fn byte(&mut self) -> io::Result<u8> {
        let mut b = [0];
        self.file.read_exact(&mut b)?;
        self.at += 1;
        Ok(b[0])
    }
    /// A variable-length number; `keep` leaves its length mark in, as an id has it.
    fn number(&mut self, keep: bool) -> io::Result<(u64, u32)> {
        let first = self.byte()?;
        let length = first.leading_zeros() + 1;
        if length > 8 {
            return Err(bad("a number is damaged"));
        }
        let mut value = if keep || length == 8 { u64::from(first) & if keep { 0xFF } else { 0 } } else { u64::from(first) & (0xFF >> length) };
        for _ in 1..length {
            value = value << 8 | u64::from(self.byte()?);
        }
        Ok((value, length))
    }
    /// The next piece: its id, where its content starts, and its length (`None` when it does not say).
    fn piece(&mut self) -> io::Result<(u32, u64, Option<u64>)> {
        let (id, length) = self.number(true)?;
        if length > 4 {
            return Err(bad("a name is damaged"));
        }
        let (size, length) = self.number(false)?;
        let unknown = size == (1u64 << (7 * length)) - 1;
        Ok((u32::try_from(id).map_err(|_| bad("a name is damaged"))?, self.at, (!unknown).then_some(size)))
    }
    fn go(&mut self, to: u64) -> io::Result<()> {
        let by = i64::try_from(to).unwrap_or(i64::MAX) - i64::try_from(self.at).unwrap_or(0);
        self.file.seek_relative(by)?;
        self.at = to;
        Ok(())
    }
    fn whole(&mut self, size: u64) -> io::Result<Vec<u8>> {
        if size > MAX_SMALL {
            return Err(bad("a part is too long"));
        }
        let mut out = vec![0; usize::try_from(size).map_err(|_| bad("a part is too long"))?];
        self.file.read_exact(&mut out)?;
        self.at += size;
        Ok(out)
    }
}

/// The pieces inside `bytes`: each id and its content.
fn inside(bytes: &[u8]) -> Vec<(u32, &[u8])> {
    fn number(bytes: &[u8], at: &mut usize, keep: bool) -> Option<u64> {
        let first = *bytes.get(*at)?;
        let length = first.leading_zeros() as usize + 1;
        if length > 8 || *at + length > bytes.len() {
            return None;
        }
        let mut value = if keep { u64::from(first) } else { u64::from(first) & (0xFFu64 >> length) };
        for b in &bytes[*at + 1..*at + length] {
            value = value << 8 | u64::from(*b);
        }
        *at += length;
        Some(value)
    }
    let mut out = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let (Some(id), Some(size)) = (number(bytes, &mut at, true), number(bytes, &mut at, false)) else { break };
        let (Ok(id), Ok(size)) = (u32::try_from(id), usize::try_from(size)) else { break };
        let Some(content) = at.checked_add(size).and_then(|end| bytes.get(at..end)) else { break };
        out.push((id, content));
        at += size;
    }
    out
}

fn uint(bytes: &[u8]) -> u64 {
    bytes.iter().take(8).fold(0, |n, b| n << 8 | u64::from(*b))
}

fn write_id(out: &mut Vec<u8>, id: u32) {
    let bytes = id.to_be_bytes();
    let skip = bytes.iter().take_while(|b| **b == 0).count();
    out.extend_from_slice(&bytes[skip..]);
}

/// A piece whose length is always written in eight bytes, so where the next one starts is known beforehand.
fn write_piece(out: &mut Vec<u8>, id: u32, content: &[u8]) {
    write_id(out, id);
    out.extend_from_slice(&(content.len() as u64 | 1 << 56).to_be_bytes());
    out.extend_from_slice(content);
}

/// One stretch of sound and pictures.
struct Cluster {
    /// Its content in the file, up to the last whole block.
    from: u64,
    to: u64,
    /// Its own time, and where a player may start in it, in the file's ticks.
    start: Option<u64>,
}

/// A cluster's blocks looked through: where the last whole one ends, and the times in it.
fn look_through(r: &mut Reader, from: u64, size: Option<u64>, film: Option<u64>, last: &mut u64) -> io::Result<(Cluster, u64)> {
    let end = size.map_or(r.len, |s| from.saturating_add(s).min(r.len));
    let (mut time, mut start, mut to) = (0, None, from);
    while r.at < end {
        let began = r.at;
        let Ok((id, at, size)) = r.piece() else { return Ok((Cluster { from, to, start }, r.len)) };
        if size.is_none() || (end == r.len && TOP.contains(&id)) {
            // The next cluster (this one did not say how long it is).
            r.go(began)?;
            return Ok((Cluster { from, to, start }, began));
        }
        let size = size.unwrap_or(0);
        let Some(done) = at.checked_add(size).filter(|done| *done <= r.len) else {
            return Ok((Cluster { from, to, start }, r.len));
        };
        match id {
            CLUSTER_TIME => time = uint(&r.whole(size.min(8))?),
            SIMPLE_BLOCK | BLOCK_GROUP if size >= 4 => {
                let head = r.whole(size.min(if id == SIMPLE_BLOCK { 12 } else { 32 }))?;
                // A group holds its block first, as the recorders write it; a whole picture is one that needs no other.
                let (block, group) = if id == BLOCK_GROUP { (inside_first(&head), true) } else { (Some(&head[..]), false) };
                if let Some((track, by, flags)) = block.and_then(block_head) {
                    let at = time.saturating_add_signed(i64::from(by));
                    *last = (*last).max(at);
                    let whole = !group && flags & 0x80 != 0;
                    if start.is_none() && whole && film.is_none_or(|f| f == track) {
                        start = Some(at);
                    }
                }
            }
            _ => {}
        }
        r.go(done)?;
        to = done;
    }
    Ok((Cluster { from, to, start }, end))
}

fn inside_first(group: &[u8]) -> Option<&[u8]> {
    // Only the beginning of the group was read, so the block's own length may point past it.
    let (id, length) = (*group.first()?, group.get(1)?.leading_zeros() as usize + 1);
    (u32::from(id) == BLOCK).then(|| group.get(1 + length..)).flatten()
}

/// A block's track, its time from its cluster's, and its flags.
fn block_head(block: &[u8]) -> Option<(u64, i16, u8)> {
    let first = *block.first()?;
    let length = first.leading_zeros() as usize + 1;
    if length > 2 {
        return None;
    }
    let track = if length == 1 { u64::from(first & 0x7F) } else { u64::from(first & 0x3F) << 8 | u64::from(*block.get(1)?) };
    Some((track, i16::from_be_bytes([*block.get(length)?, *block.get(length + 1)?]), *block.get(length + 2)?))
}

/// Writes `from` again as `to`, with its length and where its pictures are. Answers how long it plays, in seconds.
pub fn finish(from: &Path, to: &Path) -> io::Result<f64> {
    let file = File::open(from)?;
    let len = file.metadata()?.len();
    let mut r = Reader { file: BufReader::with_capacity(256 * 1024, file), at: 0, len };
    let (id, at, size) = r.piece()?;
    let size = size.filter(|_| id == EBML).ok_or_else(|| bad("it does not begin as one"))?;
    let head = r.whole(size)?;
    debug_assert_eq!(r.at, at + size);
    let (id, _, size) = r.piece()?;
    if id != SEGMENT {
        return Err(bad("it has no segment"));
    }
    let end = size.map_or(len, |s| r.at.saturating_add(s).min(len));
    let (mut info, mut tracks, mut clusters) = (Vec::new(), Vec::new(), Vec::new());
    let (mut film, mut last) = (None, 0u64);
    while r.at < end {
        let Ok((id, at, size)) = r.piece() else { break };
        if id == CLUSTER {
            let (cluster, next) = look_through(&mut r, at, size, film, &mut last)?;
            if cluster.to > cluster.from {
                clusters.push(cluster);
            }
            r.go(next)?;
            continue;
        }
        let Some(done) = size.and_then(|s| at.checked_add(s)).filter(|done| *done <= len) else { break };
        match id {
            INFO => info = r.whole(size.unwrap_or(0))?,
            TRACKS => {
                tracks = r.whole(size.unwrap_or(0))?;
                film = inside(&tracks).into_iter().filter(|(id, _)| *id == TRACK).map(|(_, t)| inside(t)).find(|t| t.iter().any(|(id, v)| *id == TRACK_TYPE && uint(v) == 1)).and_then(|t| t.iter().find(|(id, _)| *id == TRACK_NUMBER).map(|(_, v)| uint(v)));
            }
            _ => {}
        }
        r.go(done)?;
    }
    if tracks.is_empty() || clusters.is_empty() {
        return Err(bad("nothing was recorded"));
    }
    let scale = inside(&info).iter().find(|(id, _)| *id == SCALE).map_or(1_000_000, |(_, v)| uint(v)).max(1);
    // The last block plays for a little after its own time: about a frame.
    let ticks = last as f64 + 33_000_000.0 / scale as f64;

    let mut new_info = Vec::new();
    for (id, content) in inside(&info).into_iter().filter(|(id, _)| *id != DURATION) {
        write_piece(&mut new_info, id, content);
    }
    write_piece(&mut new_info, DURATION, &ticks.to_be_bytes());
    let mut before = Vec::new();
    write_piece(&mut before, INFO, &new_info);
    write_piece(&mut before, TRACKS, &tracks);

    // Where each cluster will be, counted from the segment's content. Every cue is the same length, so the list's own
    // length is known before what it says.
    let cues = |shift: u64| {
        let mut out = Vec::new();
        let mut at = shift;
        for c in &clusters {
            if let Some(start) = c.start {
                let mut place = Vec::new();
                write_piece(&mut place, CUE_TRACK, &film.unwrap_or(1).to_be_bytes());
                write_piece(&mut place, CUE_CLUSTER, &at.to_be_bytes());
                let mut cue = Vec::new();
                write_piece(&mut cue, CUE_TIME, &start.to_be_bytes());
                write_piece(&mut cue, CUE_WHERE, &place);
                write_piece(&mut out, CUE, &cue);
            }
            at += 12 + (c.to - c.from);
        }
        let mut whole = Vec::new();
        write_piece(&mut whole, CUES, &out);
        whole
    };
    let length = cues(0).len() as u64;
    before.extend(cues(before.len() as u64 + length));

    let mut out = BufWriter::with_capacity(256 * 1024, File::create(to)?);
    let mut start = Vec::new();
    write_piece(&mut start, EBML, &head);
    write_id(&mut start, SEGMENT);
    let total = before.len() as u64 + clusters.iter().map(|c| 12 + c.to - c.from).sum::<u64>();
    start.extend_from_slice(&(total | 1 << 56).to_be_bytes());
    out.write_all(&start)?;
    out.write_all(&before)?;
    let mut source = r.file.into_inner();
    for c in &clusters {
        let mut head = Vec::new();
        write_id(&mut head, CLUSTER);
        head.extend_from_slice(&((c.to - c.from) | 1 << 56).to_be_bytes());
        out.write_all(&head)?;
        source.seek(SeekFrom::Start(c.from))?;
        io::copy(&mut (&mut source).take(c.to - c.from), &mut out)?;
    }
    out.flush()?;
    out.into_inner().map_err(io::IntoInnerError::into_error)?.sync_all()?;
    Ok(ticks * scale as f64 / 1e9)
}

/// A film already written, made whole where it is. One that is not a WebM film is left as it was.
pub fn finish_in_place(film: &Path) -> io::Result<()> {
    let whole = film.with_extension("webm.part");
    let done = finish(film, &whole).and_then(|_| std::fs::rename(&whole, film));
    if done.is_err() {
        let _ = std::fs::remove_file(&whole);
    }
    done
}

#[cfg(test)]
mod tests {
    use super::*;

    fn piece(id: u32, content: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        write_piece(&mut out, id, content);
        out
    }
    fn block(track: u8, by: i16, key: bool, fill: u8) -> Vec<u8> {
        let mut b = vec![0x80 | track];
        b.extend(by.to_be_bytes());
        b.push(if key { 0x80 } else { 0 });
        b.extend([fill; 40]);
        piece(SIMPLE_BLOCK, &b)
    }
    /// A file as the window's recorder leaves it: no length, no cues, clusters that do not say how long they are.
    fn recorded(cut_off: usize) -> Vec<u8> {
        let mut out = piece(EBML, b"webm head");
        write_id(&mut out, SEGMENT);
        out.extend([0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);
        out.extend(piece(INFO, &piece(SCALE, &[0x0F, 0x42, 0x40])));
        let track = |n: u8, kind: u8| piece(TRACK, &[piece(TRACK_NUMBER, &[n]), piece(TRACK_TYPE, &[kind])].concat());
        out.extend(piece(TRACKS, &[track(1, 2), track(2, 1)].concat()));
        for (at, first) in [(0u16, true), (2000, true), (4000, false)] {
            write_id(&mut out, CLUSTER);
            out.extend([0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);
            out.extend(piece(CLUSTER_TIME, &at.to_be_bytes()));
            out.extend(block(1, 0, true, 1));
            out.extend(block(2, 10, first, 2));
            out.extend(block(2, 1500, false, 3));
        }
        out.truncate(out.len() - cut_off);
        out
    }
    fn done(bytes: &[u8]) -> (f64, Vec<u8>) {
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a.webm"), dir.path().join("b.webm"));
        std::fs::write(&a, bytes).unwrap();
        let seconds = finish(&a, &b).unwrap();
        (seconds, std::fs::read(b).unwrap())
    }

    #[test]
    fn a_finished_recording_says_how_long_it_is_and_where_its_pictures_are() {
        let (seconds, out) = done(&recorded(0));
        assert!((seconds - 5.533).abs() < 0.001, "{seconds}");
        let top = inside(&out);
        assert_eq!(top.iter().map(|(id, _)| *id).collect::<Vec<_>>(), [EBML, SEGMENT]);
        let segment = top[1].1;
        let parts = inside(segment);
        assert_eq!(parts.iter().map(|(id, _)| *id).collect::<Vec<_>>(), [INFO, TRACKS, CUES, CLUSTER, CLUSTER, CLUSTER]);
        // Only where a whole picture starts, and each points at its cluster.
        let cues = inside(parts[2].1);
        assert_eq!(cues.len(), 2);
        for (i, (_, cue)) in cues.iter().enumerate() {
            let cue = inside(cue);
            assert_eq!(uint(cue[0].1), 2000 * i as u64 + 10);
            let place = inside(cue[1].1);
            assert_eq!(uint(place[0].1), 2, "the picture's track");
            let at = usize::try_from(uint(place[1].1)).unwrap();
            assert_eq!(segment[at..at + 4], CLUSTER.to_be_bytes());
            assert_eq!(uint(inside(inside(&segment[at..])[0].1)[0].1), 2000 * i as u64);
        }
        // The sound and pictures themselves are as they were.
        assert_eq!(inside(parts[3].1).len(), 4);
    }

    #[test]
    fn a_recording_cut_off_half_way_keeps_all_that_was_whole() {
        let (seconds, out) = done(&recorded(20));
        assert!((seconds - 4.043).abs() < 0.001, "{seconds}");
        let parts = inside(inside(&out)[1].1).into_iter().filter(|(id, _)| *id == CLUSTER).collect::<Vec<_>>();
        assert_eq!(parts.len(), 3);
        assert_eq!(inside(parts[2].1).len(), 3);
        // Finishing it again changes nothing.
        assert_eq!(done(&out).1, out);
    }

    #[test]
    fn what_is_not_a_recording_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.webm");
        for bytes in [&b""[..], b"not a film", &piece(EBML, b"x")] {
            std::fs::write(&a, bytes).unwrap();
            assert!(finish(&a, &dir.path().join("b.webm")).is_err());
        }
    }
}
