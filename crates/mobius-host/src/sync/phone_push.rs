//! Telling a phone that something waits (docs/design/phone.md). What goes out is empty: the maker of the phone's system
//! (Apple, Google) passes it on and learns that Mobius sent something, and when, but never what. The words shown are the
//! page's own and always the same.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use ring::rand::SystemRandom;
use ring::signature::{ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair, KeyPair};
use serde_json::json;

use crate::sign_in::secrets::Secrets;

type Res<T> = Result<T, String>;
/// Sends an empty message to an address with an `Authorization`, and says what status came back.
type Post = Box<dyn Fn(&str, &str) -> Option<u16> + Send + Sync>;

const SECRET: &str = "phone:push";
/// Who sends it, for the services: they ask for a page or an address to turn to.
const SENDER: &str = "https://mobiusworkspace.com";
/// Several things that come up together are one message.
const EVERY: Duration = Duration::from_secs(60);
/// A message a phone couldn't be given in this long is dropped: 12 hours.
const KEPT_SECONDS: &str = "43200";

/// The services the browsers' own makers run. A page names the address, so nothing else is ever sent to.
fn known(endpoint: &str) -> Option<String> {
    let url = url::Url::parse(endpoint).ok().filter(|u| u.scheme() == "https" && u.port().is_none() && u.username().is_empty())?;
    let host = url.host_str()?;
    let ok = ["web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com"].contains(&host) || host.ends_with(".push.apple.com") || host.ends_with(".notify.windows.com");
    (ok && endpoint.len() <= 2048).then(|| url.origin().ascii_serialization())
}

pub struct Push {
    file: PathBuf,
    secrets: Arc<dyn Secrets>,
    /// Each phone that asked to be told, by its key, and the address to tell it at.
    phones: Mutex<BTreeMap<String, String>>,
    last: Mutex<Option<Instant>>,
    post: Post,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

fn post(endpoint: &str, auth: &str) -> Option<u16> {
    let http: ureq::Agent = ureq::Agent::config_builder().max_redirects(0).max_redirects_will_error(false).http_status_as_error(false).timeout_global(Some(Duration::from_secs(20))).build().into();
    http.post(endpoint).header("Authorization", auth).header("TTL", KEPT_SECONDS).header("Urgency", "high").header("Topic", "waiting").send_empty().ok().map(|r| r.status().as_u16())
}

impl Push {
    pub fn new(file: PathBuf, secrets: Arc<dyn Secrets>) -> Push {
        Push::sending(file, secrets, Box::new(post))
    }

    fn sending(file: PathBuf, secrets: Arc<dyn Secrets>, post: Post) -> Push {
        let phones = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Push { file, secrets, phones: Mutex::new(phones), last: Mutex::new(None), post }
    }

    fn pair(&self) -> Res<EcdsaKeyPair> {
        let random = SystemRandom::new();
        let read = |b: &[u8]| EcdsaKeyPair::from_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, b, &random).map_err(|e| e.to_string());
        if let Some(b) = self.secrets.get(SECRET).and_then(|t| STANDARD.decode(t).ok()) {
            return read(&b);
        }
        let made = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &random).map_err(|e| e.to_string())?;
        if !self.secrets.put(SECRET, &STANDARD.encode(made.as_ref())) {
            return Err("The key for telling phones could not be kept in this computer's secret store.".into());
        }
        read(made.as_ref())
    }

    /// What a page needs to ask its phone for an address: this computer's public key for sending.
    pub fn key(&self) -> Res<String> {
        Ok(URL_SAFE_NO_PAD.encode(self.pair()?.public_key()))
    }

    pub fn has(&self, phone: &str) -> bool {
        lock(&self.phones).contains_key(phone)
    }

    /// Tells this phone from now on, or no longer.
    pub fn set(&self, phone: &str, endpoint: Option<&str>) -> Res<()> {
        let mut phones = lock(&self.phones);
        match endpoint {
            Some(e) => {
                known(e).ok_or("Mobius doesn't know that notification service.")?;
                phones.insert(phone.to_owned(), e.to_owned());
            }
            None if phones.remove(phone).is_none() => return Ok(()),
            None => {}
        }
        let next = self.file.with_extension("new");
        let json = serde_json::to_vec(&*phones).map_err(|e| e.to_string())?;
        std::fs::write(&next, json).and_then(|()| std::fs::rename(&next, &self.file)).map_err(|e| format!("That couldn't be saved: {e}"))
    }

    fn auth(&self, origin: &str) -> Res<String> {
        let pair = self.pair()?;
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?.as_secs();
        let part = |v: serde_json::Value| URL_SAFE_NO_PAD.encode(v.to_string());
        let said = format!("{}.{}", part(json!({ "typ": "JWT", "alg": "ES256" })), part(json!({ "aud": origin, "exp": now + 12 * 3600, "sub": SENDER })));
        let sign = pair.sign(&SystemRandom::new(), said.as_bytes()).map_err(|e| e.to_string())?;
        Ok(format!("vapid t={said}.{}, k={}", URL_SAFE_NO_PAD.encode(sign), URL_SAFE_NO_PAD.encode(pair.public_key())))
    }

    /// Tells every phone that asked, at most once a minute. Waits on the network.
    pub fn tell(&self) {
        let phones = lock(&self.phones).clone();
        if phones.is_empty() {
            return;
        }
        {
            let mut last = lock(&self.last);
            if last.is_some_and(|t| t.elapsed() < EVERY) {
                return;
            }
            *last = Some(Instant::now());
        }
        for (phone, endpoint) in phones {
            let Some(origin) = known(&endpoint) else { continue };
            let status = match self.auth(&origin) {
                Ok(auth) => (self.post)(&endpoint, &auth),
                Err(e) => return eprintln!("[phone] a phone could not be told: {e}"),
            };
            match status {
                // The page was taken off the phone, or its person said no more.
                Some(404 | 410) => drop(self.set(&phone, None)),
                Some(200..=299) => {}
                other => eprintln!("[phone] a phone could not be told: {other:?}"),
            }
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::sign_in::secrets::MemorySecrets;
    use ring::signature::{ECDSA_P256_SHA256_FIXED, UnparsedPublicKey};

    const APPLE: &str = "https://web.push.apple.com/abc";

    #[test]
    fn a_phone_is_told_with_a_signed_empty_message_and_forgotten_when_it_is_gone() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("told.json");
        let sent: Arc<Mutex<Vec<(String, String)>>> = Arc::default();
        let (sink, secrets): (_, Arc<dyn Secrets>) = (sent.clone(), Arc::new(MemorySecrets::new(true)));
        let p = Push::sending(file.clone(), secrets.clone(), Box::new(move |e, a| { sink.lock().unwrap().push((e.to_owned(), a.to_owned())); Some(410) }));
        p.set("ana", Some(APPLE)).unwrap();
        assert!(Push::new(file.clone(), secrets).has("ana"));
        p.tell();
        let (to, auth) = sent.lock().unwrap()[0].clone();
        assert_eq!(to, APPLE);
        let (token, key) = auth.strip_prefix("vapid t=").unwrap().split_once(", k=").unwrap();
        assert_eq!(key, p.key().unwrap());
        let (said, sign) = token.rsplit_once('.').unwrap();
        UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, URL_SAFE_NO_PAD.decode(key).unwrap()).verify(said.as_bytes(), &URL_SAFE_NO_PAD.decode(sign).unwrap()).unwrap();
        let claims: serde_json::Value = serde_json::from_slice(&URL_SAFE_NO_PAD.decode(said.split_once('.').unwrap().1).unwrap()).unwrap();
        assert_eq!((claims["aud"].as_str(), claims["sub"].as_str()), (Some("https://web.push.apple.com"), Some(SENDER)));
        assert!(!p.has("ana"));
    }

    #[test]
    fn several_things_at_once_are_one_message() {
        let dir = tempfile::tempdir().unwrap();
        let count = Arc::new(Mutex::new(0));
        let c = count.clone();
        let p = Push::sending(dir.path().join("t"), Arc::new(MemorySecrets::new(true)), Box::new(move |_, _| { *c.lock().unwrap() += 1; Some(201) }));
        p.tell();
        p.set("ana", Some(APPLE)).unwrap();
        p.tell();
        p.tell();
        assert_eq!(*count.lock().unwrap(), 1);
        assert!(p.has("ana"));
    }

    #[test]
    fn only_the_browsers_own_services_are_sent_to() {
        for bad in ["http://web.push.apple.com/a", "https://127.0.0.1/a", "https://web.push.apple.com.example.com/a", "https://web.push.apple.com:8443/a", "https://a@web.push.apple.com/a", "nope"] {
            assert!(known(bad).is_none(), "{bad}");
        }
        assert!(known("https://fcm.googleapis.com/fcm/send/x").is_some());
    }
}
