//! Pairing codes (docs/design/mobius-server.md, "Keys and encryption"): a computer already syncing shows a short code;
//! the new one types it with the server address and gets the vault key, so nobody types the 56-character recovery key.
//!
//! The code is 80 random bits. Both computers make two things from it: the slot the server keeps the sealed key under,
//! and the key that seals it. The server sees the slot and a sealed blob, never the code, so it can't open the vault key;
//! it hands the blob over once and forgets it after ten minutes.

use hkdf::Hkdf;
use sha2::Sha256;

use crate::Res;
use crate::key::{VaultKey, base32, grouped, hex, typed_chars, unbase32};
use crate::seal;

/// 80 bits are 16 base32 characters, shown as four groups of four.
pub const CODE_CHARS: usize = 16;
/// How long the server keeps a code's sealed key.
pub const CODE_MINUTES: u64 = 10;

/// A pairing code.
#[derive(Clone, PartialEq, Eq)]
pub struct PairCode([u8; 10]);

impl std::fmt::Debug for PairCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("PairCode(…)")
    }
}

impl PairCode {
    pub fn generate() -> Res<PairCode> {
        let mut b = [0u8; 10];
        getrandom::fill(&mut b).map_err(|e| format!("no random numbers: {e}"))?;
        Ok(PairCode(b))
    }

    /// As shown: `ABCD-EFGH-JKLM-NPQR`.
    pub fn shown(&self) -> String {
        grouped(&base32(&self.0))
    }

    /// Whether what someone typed is the length of a pairing code (and so not a recovery key).
    pub fn looks_like(typed: &str) -> bool {
        typed_chars(typed).len() == CODE_CHARS
    }

    /// Reads a code as typed: spaces, dashes and case don't matter, and 0, 1 and 8 are read as O, I and B.
    pub fn read(typed: &str) -> Res<PairCode> {
        let chars = typed_chars(typed);
        if chars.len() != CODE_CHARS {
            return Err(format!("A pairing code has {CODE_CHARS} letters and digits; this has {}.", chars.len()));
        }
        let bytes = unbase32(&chars).ok_or("That isn't a pairing code: it has a letter or digit a code never has.")?;
        bytes.get(..10).and_then(|b| b.try_into().ok()).map(PairCode).ok_or_else(|| "That isn't a pairing code.".into())
    }

    /// Something only a holder of this code can make, for one purpose (the line between a person's own computers).
    pub fn derived(&self, what: &str) -> [u8; 32] {
        let mut b = [0u8; 32];
        self.derive(what, &mut b);
        b
    }

    fn derive(&self, what: &str, out: &mut [u8]) {
        let _ = Hkdf::<Sha256>::new(None, &self.0).expand(what.as_bytes(), out);
    }

    /// Where the server keeps this code's sealed key (32 hex digits).
    pub fn slot(&self) -> String {
        let mut b = [0u8; 16];
        self.derive("mobius pair slot v1", &mut b);
        hex(&b)
    }

    fn key(&self) -> [u8; 32] {
        let mut b = [0u8; 32];
        self.derive("mobius pair key v1", &mut b);
        b
    }

    /// The vault key sealed for this code, to leave in its slot.
    pub fn seal(&self, vault: &VaultKey) -> Res<Vec<u8>> {
        seal::seal(&self.key(), "pair", &self.slot(), vault.as_bytes())
    }

    /// The vault key out of what the server handed over for this code.
    pub fn open(&self, blob: &[u8]) -> Res<VaultKey> {
        let plain = seal::open(&self.key(), "pair", &self.slot(), blob).map_err(|_| "That pairing code didn't open the key the server gave: check the code, or show a new one.".to_string())?;
        let bytes: [u8; 32] = plain.as_slice().try_into().map_err(|_| "What the server gave for that code isn't a vault key.")?;
        Ok(VaultKey::from_bytes(bytes))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_code_reads_back_and_carries_the_key() {
        let code = PairCode::generate().unwrap();
        let shown = code.shown();
        assert_eq!(shown.len(), 19, "{shown}");
        let typed = PairCode::read(&shown.to_lowercase().replace('-', " ")).unwrap();
        assert_eq!(typed, code);
        assert_eq!(typed.slot(), code.slot());
        let key = VaultKey::generate().unwrap();
        assert_eq!(typed.open(&code.seal(&key).unwrap()).unwrap(), key);
        assert!(PairCode::looks_like(&shown) && !PairCode::looks_like(&key.recovery()));
    }

    #[test]
    fn another_code_neither_finds_nor_opens_the_key() {
        let (a, b) = (PairCode::generate().unwrap(), PairCode::generate().unwrap());
        assert_ne!(a.slot(), b.slot());
        let blob = a.seal(&VaultKey::generate().unwrap()).unwrap();
        assert!(b.open(&blob).is_err());
        assert!(PairCode::read("ABCD-EFGH").is_err());
    }
}
