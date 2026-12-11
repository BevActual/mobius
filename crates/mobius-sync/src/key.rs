//! The vault key, the recovery key that writes it down, and the subkeys made from it (docs/design/mobius-server.md,
//! "Keys and encryption").

use hkdf::Hkdf;
use sha2::{Digest, Sha256};

use crate::Res;

/// Base32 (RFC 4648) without padding: letters and digits that read aloud and type well.
const ALPHABET: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/// The key's 256 bits are 52 characters; four more carry a check, so a mistyped key is caught before it is used.
const KEY_CHARS: usize = 52;
const CHECK_CHARS: usize = 4;

/// A person's vault key: 256 random bits that never leave their devices except as the recovery key.
#[derive(Clone, PartialEq, Eq)]
pub struct VaultKey([u8; 32]);

impl std::fmt::Debug for VaultKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("VaultKey(…)")
    }
}

impl VaultKey {
    /// A new random key.
    pub fn generate() -> Res<VaultKey> {
        let mut k = [0u8; 32];
        getrandom::fill(&mut k).map_err(|e| format!("no random numbers: {e}"))?;
        Ok(VaultKey(k))
    }

    pub fn from_bytes(bytes: [u8; 32]) -> VaultKey {
        VaultKey(bytes)
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }

    /// The recovery key: 56 characters in groups of four, such as `ABCD-EFGH-…`.
    pub fn recovery(&self) -> String {
        let mut chars = base32(&self.0);
        chars.truncate(KEY_CHARS);
        chars.push_str(&check_of(&self.0));
        grouped(&chars)
    }

    /// Reads a recovery key as typed: spaces, dashes and case don't matter, and 0, 1 and 8 are read as O, I and B.
    pub fn from_recovery(typed: &str) -> Res<VaultKey> {
        let chars = typed_chars(typed);
        if chars.len() != KEY_CHARS + CHECK_CHARS {
            return Err(format!("A recovery key has {} letters and digits; this has {}.", KEY_CHARS + CHECK_CHARS, chars.len()));
        }
        let (key_part, check) = chars.split_at(KEY_CHARS);
        let bytes = unbase32(key_part).ok_or("That isn't a recovery key: it has a letter or digit a key never has.")?;
        let key: [u8; 32] = bytes.get(..32).and_then(|b| b.try_into().ok()).ok_or("That isn't a recovery key.")?;
        if check_of(&key) != check {
            return Err("That recovery key has a mistake in it: check each group of four.".into());
        }
        Ok(VaultKey(key))
    }

    fn derive(&self, what: &str, out: &mut [u8]) {
        // HKDF's expand fails only for outputs over 255 hash lengths; ours are at most 32 bytes.
        let _ = Hkdf::<Sha256>::new(None, &self.0).expand(what.as_bytes(), out);
    }

    /// What the server files this vault's changes under (32 hex digits). The same on every device with the key.
    pub fn vault_id(&self) -> String {
        let mut b = [0u8; 16];
        self.derive("mobius vault id v1", &mut b);
        hex(&b)
    }

    /// The token devices show the server. The server keeps only its SHA-256.
    pub fn token(&self) -> String {
        let mut b = [0u8; 32];
        self.derive("mobius token v1", &mut b);
        hex(&b)
    }

    /// The key content is sealed with.
    pub fn seal_key(&self) -> [u8; 32] {
        let mut b = [0u8; 32];
        self.derive("mobius seal v1", &mut b);
        b
    }

    /// The key a big file's pieces are named with, so the server can't tell whose pieces hold what.
    pub fn chunk_key(&self) -> [u8; 32] {
        let mut b = [0u8; 32];
        self.derive("mobius chunk id v1", &mut b);
        b
    }

    /// The id of the document listing the shared folders (spaces) this person is in, so each of their devices joins
    /// them. Only a person's own vault has one.
    pub fn spaces_id(&self) -> String {
        let mut b = [0u8; 16];
        self.derive("mobius spaces id v1", &mut b);
        hex(&b)
    }

    /// The id of the job list (agent jobs for a runner). Only a person's own vault has one.
    pub fn jobs_id(&self) -> String {
        let mut b = [0u8; 16];
        self.derive("mobius jobs id v1", &mut b);
        hex(&b)
    }

    /// The id of the vault's index, the document that says which id is which path.
    pub fn index_id(&self) -> String {
        let mut b = [0u8; 16];
        self.derive("mobius index id v1", &mut b);
        hex(&b)
    }
}

/// A new random document id (32 hex digits).
pub fn new_doc_id() -> Res<String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| format!("no random numbers: {e}"))?;
    Ok(hex(&b))
}

/// A new random token (64 hex digits) for a member of a shared folder. Never made from a key, so knowing the space
/// key doesn't give anyone's token.
pub fn new_token() -> Res<String> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(|e| format!("no random numbers: {e}"))?;
    Ok(hex(&b))
}

/// What the server keeps of a token: its SHA-256, in hex.
pub fn token_hash(token: &str) -> String {
    sha256_hex(token.as_bytes())
}

/// An id as the server takes it: 32 lowercase hex digits.
pub fn is_id(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

/// A key or code as typed, with spaces, dashes and case dropped, and 0, 1 and 8 read as O, I and B.
pub(crate) fn typed_chars(typed: &str) -> String {
    typed
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .map(|c| match c.to_ascii_uppercase() {
            '0' => 'O',
            '1' => 'I',
            '8' => 'B',
            c => c,
        })
        .collect()
}

/// Characters in groups of four joined by dashes.
pub(crate) fn grouped(chars: &str) -> String {
    chars.as_bytes().chunks(4).map(|c| String::from_utf8_lossy(c).into_owned()).collect::<Vec<_>>().join("-")
}

fn check_of(key: &[u8; 32]) -> String {
    let d = Sha256::digest([b"mobius recovery check v1".as_slice(), key].concat());
    let mut c = base32(&d);
    c.truncate(CHECK_CHARS);
    c
}

pub(crate) fn base32(bytes: &[u8]) -> String {
    let mut out = String::new();
    let (mut acc, mut bits) = (0u32, 0u32);
    for &b in bytes {
        acc = (acc << 8) | u32::from(b);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            out.push(char::from(ALPHABET[((acc >> bits) & 31) as usize]));
        }
    }
    if bits > 0 {
        out.push(char::from(ALPHABET[((acc << (5 - bits)) & 31) as usize]));
    }
    out
}

pub(crate) fn unbase32(s: &str) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let (mut acc, mut bits) = (0u32, 0u32);
    for c in s.bytes() {
        let v = ALPHABET.iter().position(|&a| a == c)? as u32;
        acc = (acc << 5) | v;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push(((acc >> bits) & 0xff) as u8);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_recovery_key_reads_back_however_it_is_typed() {
        let k = VaultKey::generate().unwrap();
        let r = k.recovery();
        assert_eq!(r.len(), 56 + 13, "{r}");
        assert_eq!(VaultKey::from_recovery(&r).unwrap(), k);
        let sloppy = r.to_lowercase().replace('-', " ").replace('O', "0");
        assert_eq!(VaultKey::from_recovery(&sloppy).unwrap(), k);
    }

    #[test]
    fn a_mistyped_recovery_key_is_caught() {
        let r = VaultKey::from_bytes([7; 32]).recovery();
        let mut chars: Vec<char> = r.chars().collect();
        chars[5] = if chars[5] == 'A' { 'B' } else { 'A' };
        let wrong: String = chars.into_iter().collect();
        assert!(VaultKey::from_recovery(&wrong).unwrap_err().contains("mistake"));
        assert!(VaultKey::from_recovery("ABCD").is_err());
    }

    #[test]
    fn subkeys_differ_from_each_other_and_between_vaults() {
        let a = VaultKey::from_bytes([1; 32]);
        let b = VaultKey::from_bytes([2; 32]);
        assert!(is_id(&a.vault_id()) && is_id(&a.index_id()));
        assert_ne!(a.vault_id(), b.vault_id());
        assert_ne!(a.vault_id(), a.index_id());
        assert_ne!(a.token(), b.token());
        assert_ne!(a.seal_key(), b.seal_key());
        assert_eq!(a.vault_id(), VaultKey::from_bytes([1; 32]).vault_id());
    }
}
