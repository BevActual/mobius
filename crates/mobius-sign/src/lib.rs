//! The updater's signature: `<installer>.sig`, whose text goes into `latest.json` as it is.
//!
//! The form is the one every Mobius reads: minisign's, in base64, over a hash of the file, with the version it is for in
//! the comment that the signature covers. So nobody can hand out an older release under a newer number.
use std::fs::File;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use minisign::{PublicKey, SecretKey, SecretKeyBox};

/// Whose signature it has to be.
pub enum Whose {
    /// Every Mobius's: the key in crates/mobius-shell/product.json.
    Mobius,
    /// Any key's, to try the signing itself.
    Anyones,
}

/// The key as it is kept in the release's secrets: minisign's own text in base64, locked with a password (or an empty one).
fn unlocked(key: &str, password: &str) -> Result<SecretKey, String> {
    // Said without what was read: this goes to a log anyone can see.
    let text = STANDARD.decode(key.trim()).ok().and_then(|t| String::from_utf8(t).ok()).ok_or("The key is not in the form it is kept in (base64).")?;
    let locked = SecretKeyBox::from_string(&text).map_err(|_| "The key is not a minisign key.")?;
    SecretKey::from_box(locked, Some(password.to_owned())).map_err(|_| "The key's password is not right.".to_owned())
}

fn mobius_key() -> Result<PublicKey, String> {
    let product: serde_json::Value = serde_json::from_str(include_str!("../../mobius-shell/product.json")).map_err(|e| e.to_string())?;
    let text = product["updateKey"].as_str().and_then(|k| STANDARD.decode(k).ok()).and_then(|t| String::from_utf8(t).ok()).ok_or("product.json has no updateKey.")?;
    minisign::PublicKeyBox::from_string(&text).and_then(|k| k.into_public_key()).map_err(|e| e.to_string())
}

/// Signs `file` as `version`, and says where the signature is.
pub fn sign(file: &Path, version: &str, key: &str, password: &str, whose: &Whose) -> Result<PathBuf, String> {
    let numbers = version.split('-').next().unwrap_or_default();
    if numbers.split('.').count() != 3 || !numbers.split('.').all(|n| n.parse::<u32>().is_ok()) || version.chars().any(char::is_whitespace) {
        return Err(format!("Not a version: {version}"));
    }
    let secret = unlocked(key, password)?;
    let public = PublicKey::from_secret_key(&secret).map_err(|e| e.to_string())?;
    if matches!(whose, Whose::Mobius) && public.to_base64() != mobius_key()?.to_base64() {
        return Err("This is not the key Mobius's updates are signed with: nobody's Mobius would take the update.".to_owned());
    }
    let name = file.file_name().and_then(|n| n.to_str()).ok_or("The file has no name that can be written down.")?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?.as_secs();
    let read = || File::open(file).map_err(|e| format!("{}: {e}", file.display()));
    let comment = format!("timestamp:{now}\tfile:{name}\tversion:{version}");
    let signed = minisign::sign(Some(&public), &secret, read()?, Some(&comment), Some("signature of a Mobius installer")).map_err(|e| e.to_string())?;
    // Read back before anyone relies on it.
    minisign::verify(&public, &signed, read()?, true, false, false).map_err(|e| format!("The signature that was made does not hold: {e}"))?;
    let to = file.with_file_name(format!("{name}.sig"));
    std::fs::write(&to, STANDARD.encode(signed.into_string())).map_err(|e| format!("{}: {e}", to.display()))?;
    Ok(to)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use minisign::KeyPair;

    fn a_key(password: &str) -> (String, String) {
        let pair = KeyPair::generate_encrypted_keypair(minisign::KeyAlgorithm::Ed25519, Some(password.to_owned())).unwrap();
        let kept = pair.sk.to_box(None).unwrap().into_string();
        (STANDARD.encode(kept), STANDARD.encode(pair.pk.to_box().unwrap().into_string()))
    }

    fn a_file() -> (tempfile::TempDir, PathBuf) {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("Mobius_9.0.0_x64-setup.exe");
        std::fs::write(&file, b"an installer").unwrap();
        (folder, file)
    }

    /// As crates/mobius-shell/src/update_feed.rs does it.
    fn the_updater_takes(file: &Path, sig: &Path, public: &str) -> Option<String> {
        let text = |b64: &str| String::from_utf8(STANDARD.decode(b64).unwrap()).unwrap();
        let public = minisign_verify::PublicKey::decode(&text(public)).unwrap();
        let signature = minisign_verify::Signature::decode(&text(&std::fs::read_to_string(sig).unwrap())).unwrap();
        public.verify(&std::fs::read(file).unwrap(), &signature, false).ok()?;
        signature.trusted_comment().split('\t').find_map(|part| part.strip_prefix("version:")).map(str::to_owned)
    }

    #[test]
    fn the_updater_takes_what_is_signed_and_nothing_else() {
        let (_folder, file) = a_file();
        let (key, public) = a_key("a password");
        let sig = sign(&file, "9.0.0", &key, "a password", &Whose::Anyones).unwrap();
        assert_eq!(sig.file_name().unwrap(), "Mobius_9.0.0_x64-setup.exe.sig");
        assert_eq!(the_updater_takes(&file, &sig, &public).as_deref(), Some("9.0.0"));
        assert_eq!(the_updater_takes(&file, &sig, &a_key("").1), None);
        std::fs::write(&file, b"an installer, changed").unwrap();
        assert_eq!(the_updater_takes(&file, &sig, &public), None);
    }

    #[test]
    fn another_key_a_wrong_password_and_an_odd_version_sign_nothing() {
        let (_folder, file) = a_file();
        let (key, _) = a_key("right");
        let why = |version: &str, key: &str, password: &str, whose: &Whose| sign(&file, version, key, password, whose).unwrap_err();
        assert!(why("9.0.0", &key, "right", &Whose::Mobius).contains("not the key Mobius's updates"));
        assert!(why("9.0.0", &key, "wrong", &Whose::Anyones).contains("password"));
        assert!(why("9.0.0", "not base64!", "", &Whose::Anyones).contains("form"));
        for version in ["", "9", "9.0.0\tversion:1.0.0", "v9.0.0"] {
            assert!(why(version, &key, "right", &Whose::Anyones).contains("Not a version"), "{version}");
        }
        assert!(!file.with_file_name("Mobius_9.0.0_x64-setup.exe.sig").exists());
    }

    #[test]
    fn the_key_is_never_in_what_is_said() {
        let (_folder, file) = a_file();
        let secret = STANDARD.encode("untrusted comment: x\nTHISISSECRET");
        let said = sign(&file, "9.0.0", &secret, "hunter2", &Whose::Anyones).unwrap_err();
        assert!(!said.contains("SECRET") && !said.contains("hunter2") && !said.contains(&secret));
    }
}
