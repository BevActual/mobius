//! What asking a service takes: a form, its answer read whole, the time.
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

/// Seconds since 1970.
pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

pub fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// A form as a sign-in takes it.
pub fn form(pairs: &[(&str, &str)]) -> String {
    pairs.iter().map(|(k, v)| format!("{k}={}", url::form_urlencoded::byte_serialize(v.as_bytes()).collect::<String>())).collect::<Vec<_>>().join("&")
}

/// An answer whole: its status, its headers (names in small letters) and what it says, `limit` bytes at most.
pub fn read_body(response: ureq::http::Response<ureq::Body>, limit: u64) -> Result<(u16, HashMap<String, String>, Vec<u8>), String> {
    let status = response.status().as_u16();
    let headers = response.headers().iter().filter_map(|(k, v)| v.to_str().ok().map(|v| (k.as_str().to_ascii_lowercase(), v.to_owned()))).collect();
    let mut body = Vec::new();
    std::io::Read::read_to_end(&mut std::io::Read::take(response.into_body().into_reader(), limit + 1), &mut body).map_err(|e| format!("The answer did not arrive whole: {e}"))?;
    if body.len() as u64 > limit {
        return Err(format!("Files bigger than {} MB can't be opened from a drive in one go.", limit / (1024 * 1024)));
    }
    Ok((status, headers, body))
}
