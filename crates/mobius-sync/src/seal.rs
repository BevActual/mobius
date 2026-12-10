//! Sealing: XChaCha20-Poly1305 with a random nonce per blob, and the vault and document ids bound in, so the server
//! can't move a blob to another document or vault without it failing to open.

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};

use crate::Res;

const NONCE: usize = 24;

fn aad(vault: &str, doc: &str) -> Vec<u8> {
    format!("mobius v1 {vault} {doc}").into_bytes()
}

/// Seals `plain` for one document of one vault: the nonce, then the sealed bytes.
pub fn seal(key: &[u8; 32], vault: &str, doc: &str, plain: &[u8]) -> Res<Vec<u8>> {
    let mut nonce = [0u8; NONCE];
    getrandom::fill(&mut nonce).map_err(|e| format!("no random numbers: {e}"))?;
    let cipher = XChaCha20Poly1305::new(key.into());
    let sealed = cipher
        .encrypt(&XNonce::from(nonce), Payload { msg: plain, aad: &aad(vault, doc) })
        .map_err(|_| "could not seal")?;
    let mut out = nonce.to_vec();
    out.extend_from_slice(&sealed);
    Ok(out)
}

/// Opens what `seal` made. Fails when the key, the vault or the document is not the one it was sealed for, or a
/// byte was changed.
pub fn open(key: &[u8; 32], vault: &str, doc: &str, blob: &[u8]) -> Res<Vec<u8>> {
    if blob.len() < NONCE {
        return Err("A change from the server is too short to be one of ours.".into());
    }
    let (nonce, sealed) = blob.split_at(NONCE);
    let nonce: [u8; NONCE] = nonce.try_into().map_err(|_| "bad nonce")?;
    let cipher = XChaCha20Poly1305::new(key.into());
    cipher
        .decrypt(&XNonce::from(nonce), Payload { msg: sealed, aad: &aad(vault, doc) })
        .map_err(|_| "A change from the server could not be opened with this vault's key: it was changed, or it isn't ours.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sealed_opens_only_with_the_same_key_vault_and_document() {
        let k = [9u8; 32];
        let blob = seal(&k, "v", "d", b"hello").unwrap();
        assert_eq!(open(&k, "v", "d", &blob).unwrap(), b"hello");
        assert!(open(&[8u8; 32], "v", "d", &blob).is_err());
        assert!(open(&k, "v", "other", &blob).is_err());
        assert!(open(&k, "w", "d", &blob).is_err());
        let mut changed = blob.clone();
        let last = changed.len() - 1;
        changed[last] ^= 1;
        assert!(open(&k, "v", "d", &changed).is_err());
        assert_ne!(seal(&k, "v", "d", b"hello").unwrap(), blob, "each seal has its own nonce");
        assert!(!blob.windows(5).any(|w| w == b"hello"));
    }
}
