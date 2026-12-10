//! Big files in pieces (docs/design/mobius-server.md, stage 2b). A file over [`INLINE`] isn't kept in its document:
//! it is cut into pieces of [`CHUNK`], each sealed and kept on the server under an id made from its bytes with a key
//! of the vault's, and the document keeps only a list of them (a "descriptor"). A piece already on the server isn't
//! sent again, so a changed photo sends only the pieces that changed, and two copies of a file share their pieces.

use std::collections::BTreeSet;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::key::{VaultKey, hex};
use crate::remote::{MAX_ASKED, Remote};
use crate::{Res, seal};

/// Whole files up to this size stay inside their document.
pub const INLINE: u64 = 1024 * 1024;
/// The size of one piece.
pub const CHUNK: usize = 4 * 1024 * 1024;
/// The biggest file synced at all.
pub const MAX_WHOLE: u64 = 2 * 1024 * 1024 * 1024;
/// What a document's bytes start with when they are a list of pieces, not the file. No file Mobius syncs starts so.
const MAGIC: &[u8] = b"\0mobius pieces v1\0";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Descriptor {
    pub size: u64,
    pub chunks: Vec<String>,
}

impl Descriptor {
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut out = MAGIC.to_vec();
        out.extend(serde_json::to_vec(self).unwrap_or_default());
        out
    }

    /// The pieces a document's bytes list, or `None` when they are the file itself.
    pub fn read(bytes: &[u8]) -> Option<Descriptor> {
        serde_json::from_slice(bytes.strip_prefix(MAGIC)?).ok()
    }
}

fn piece_id(key: &[u8; 32], plain: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(key);
    h.update(plain);
    hex(&h.finalize()[..16])
}

fn aad_doc(id: &str) -> String {
    format!("piece {id}")
}

fn read_full(f: &mut impl Read, buf: &mut [u8]) -> std::io::Result<usize> {
    let mut n = 0;
    while n < buf.len() {
        match f.read(&mut buf[n..])? {
            0 => break,
            k => n += k,
        }
    }
    Ok(n)
}

/// Cuts a file into pieces, sends those the server doesn't hold yet (it is asked first, so a piece it removed in a
/// sweep is sent again), and answers the descriptor.
pub fn send(path: &Path, key: &VaultKey, remote: &dyn Remote) -> Res<Descriptor> {
    let d = describe(path, key)?;
    let unique: Vec<String> = d.chunks.iter().cloned().collect::<BTreeSet<_>>().into_iter().collect();
    let mut wanted: BTreeSet<String> = unique.iter().cloned().collect();
    for ask in unique.chunks(MAX_ASKED) {
        for id in remote.held_chunks(ask)? {
            wanted.remove(&id);
        }
    }
    if wanted.is_empty() {
        return Ok(d);
    }
    let mut f = std::fs::File::open(path).map_err(|e| format!("could not read {}: {e}", path.display()))?;
    let (vault, seal_key, chunk_key) = (key.vault_id(), key.seal_key(), key.chunk_key());
    let mut buf = vec![0u8; CHUNK];
    for (i, id) in d.chunks.iter().enumerate() {
        if !wanted.contains(id) {
            continue;
        }
        f.seek(SeekFrom::Start((i * CHUNK) as u64)).map_err(|e| format!("could not read {}: {e}", path.display()))?;
        let n = read_full(&mut f, &mut buf).map_err(|e| format!("could not read {}: {e}", path.display()))?;
        let plain = &buf[..n];
        // The file changed between reading it whole and now: next round reads it again.
        if piece_id(&chunk_key, plain) != *id {
            return Err(format!("{} changed while it was being sent", path.display()));
        }
        remote.put_chunk(id, &seal::seal(&seal_key, &vault, &aad_doc(id), plain)?)?;
        wanted.remove(id);
    }
    Ok(d)
}

/// The descriptor a file would have, without sending anything: to tell whether it is the one a document lists.
pub fn describe(path: &Path, key: &VaultKey) -> Res<Descriptor> {
    let mut f = std::fs::File::open(path).map_err(|e| format!("could not read {}: {e}", path.display()))?;
    let chunk_key = key.chunk_key();
    let mut buf = vec![0u8; CHUNK];
    let mut d = Descriptor { size: 0, chunks: Vec::new() };
    loop {
        let n = read_full(&mut f, &mut buf).map_err(|e| format!("could not read {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        d.chunks.push(piece_id(&chunk_key, &buf[..n]));
        d.size += n as u64;
        if n < CHUNK {
            break;
        }
    }
    Ok(d)
}

/// Fetches a descriptor's pieces into `out`, checking each is the piece its id names.
pub fn fetch(d: &Descriptor, key: &VaultKey, remote: &dyn Remote, out: &mut impl Write) -> Res<()> {
    let (vault, seal_key, chunk_key) = (key.vault_id(), key.seal_key(), key.chunk_key());
    let mut size = 0u64;
    for id in &d.chunks {
        let plain = seal::open(&seal_key, &vault, &aad_doc(id), &remote.get_chunk(id)?)?;
        if piece_id(&chunk_key, &plain) != *id {
            return Err("A piece from the server isn't the one asked for.".into());
        }
        size += plain.len() as u64;
        out.write_all(&plain).map_err(|e| format!("could not write a file: {e}"))?;
    }
    if size != d.size {
        return Err("A file from the server came out the wrong size.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::remote::MemServer;

    #[test]
    fn a_big_file_goes_in_pieces_and_comes_back_whole() {
        let key = VaultKey::from_bytes([3; 32]);
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("big.bin");
        let bytes: Vec<u8> = (0..(CHUNK * 2 + 1234)).map(|i| (i * 7 % 251) as u8).collect();
        std::fs::write(&p, &bytes).unwrap();
        let s = MemServer::default();
        let d = send(&p, &key, &s).unwrap();
        assert_eq!((d.size, d.chunks.len(), s.chunks_held()), (bytes.len() as u64, 3, 3));
        assert_eq!(describe(&p, &key).unwrap(), d);
        assert_eq!(Descriptor::read(&d.to_bytes()).unwrap(), d);
        assert!(Descriptor::read(b"plain file").is_none());
        for b in s.blobs() {
            assert!(!b.windows(64).any(|w| bytes.windows(64).next() == Some(w)), "pieces are sealed");
        }

        // One byte changed in the last piece: only that piece goes again.
        let mut changed = bytes.clone();
        *changed.last_mut().unwrap() ^= 1;
        std::fs::write(&p, &changed).unwrap();
        let d2 = send(&p, &key, &s).unwrap();
        assert_eq!(s.chunks_held(), 4);
        assert_eq!(d2.chunks[..2], d.chunks[..2]);

        let mut out = Vec::new();
        fetch(&d, &key, &s, &mut out).unwrap();
        assert_eq!(out, bytes);
        // Another vault's key can't open them.
        assert!(fetch(&d, &VaultKey::from_bytes([4; 32]), &s, &mut Vec::new()).is_err());
    }

    #[test]
    fn a_sweep_removes_only_old_unlisted_pieces_and_a_removed_piece_is_sent_again() {
        let key = VaultKey::from_bytes([3; 32]);
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("big.bin");
        let bytes: Vec<u8> = (0..(CHUNK + 10)).map(|i| (i * 13 % 251) as u8).collect();
        std::fs::write(&p, &bytes).unwrap();
        let s = MemServer::default();
        let first = send(&p, &key, &s).unwrap();
        let mut changed = bytes.clone();
        *changed.last_mut().unwrap() ^= 1;
        std::fs::write(&p, &changed).unwrap();
        let now = send(&p, &key, &s).unwrap();
        assert_eq!(s.chunks_held(), 3);
        // Sent lately: kept even though no document lists it.
        assert_eq!(s.sweep_chunks(&now.chunks).unwrap(), 0);
        s.later(crate::remote::SWEEP_GRACE + 1);
        assert_eq!(s.sweep_chunks(&now.chunks).unwrap(), 1);
        assert_eq!(s.chunks_held(), 2);
        // The old file back: the server says it lacks that piece, so it goes again.
        std::fs::write(&p, &bytes).unwrap();
        assert_eq!(send(&p, &key, &s).unwrap(), first);
        let mut out = Vec::new();
        fetch(&first, &key, &s, &mut out).unwrap();
        assert_eq!(out, bytes);
    }
}
