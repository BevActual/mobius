//! The phone page's end of the link: a key, one computer, and questions to it. crates/mobius-phone is the other end.

use iroh::endpoint::{Connection, presets};
use iroh::{Endpoint, EndpointAddr, RelayMode, RelayUrl, SecretKey};
use wasm_bindgen::prelude::*;

const ALPN: &[u8] = b"mobius/phone/1";
/// The largest answer taken.
const MAX_ANSWER: usize = 8 * 1024 * 1024;

fn failed(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

/// The phone's end, open while the page is.
#[wasm_bindgen]
pub struct PhoneEnd {
    endpoint: Endpoint,
    computer: EndpointAddr,
}

/// One call to the computer.
#[wasm_bindgen]
pub struct Call {
    connection: Connection,
}

#[wasm_bindgen]
impl PhoneEnd {
    /// `relays` are all the places the computer may be waiting: it is called through each, and the first way that works is used.
    pub async fn open(key: Vec<u8>, computer: String, relays: Vec<String>) -> Result<PhoneEnd, JsError> {
        let key: [u8; 32] = key.try_into().map_err(|_| failed("the key is not 32 bytes"))?;
        let relays = relays.iter().map(|r| r.parse().map_err(failed)).collect::<Result<Vec<RelayUrl>, _>>()?;
        let endpoint = Endpoint::builder(presets::Minimal).secret_key(SecretKey::from_bytes(&key)).relay_mode(RelayMode::custom(relays.clone())).bind().await.map_err(failed)?;
        let computer = relays.into_iter().fold(EndpointAddr::new(computer.parse().map_err(failed)?), EndpointAddr::with_relay_url);
        Ok(PhoneEnd { endpoint, computer })
    }

    /// Calls the computer. Only the one whose public key was in the code can answer.
    pub fn call(&self) -> js_sys::Promise {
        let (endpoint, computer) = (self.endpoint.clone(), self.computer.clone());
        wasm_bindgen_futures::future_to_promise(async move { Ok(Call { connection: endpoint.connect(computer, ALPN).await.map_err(failed)? }.into()) })
    }
}

#[wasm_bindgen]
impl Call {
    /// Asks one question: `head` is JSON, `body` a photo or a recording, or nothing. Answers with the JSON that came back.
    pub fn ask(&self, head: String, body: Vec<u8>) -> js_sys::Promise {
        let connection = self.connection.clone();
        wasm_bindgen_futures::future_to_promise(async move {
            match said(&connection, &head, &body).await {
                Ok(answer) => Ok(answer.into()),
                // The computer hung up: why it did is what the page needs to know, not that a stream ended.
                Err(e) => Err(failed(connection.close_reason().map_or(e, |r| r.to_string())).into()),
            }
        })
    }

    pub fn hang_up(&self) {
        self.connection.close(0u32.into(), b"");
    }
}

async fn said(connection: &Connection, head: &str, body: &[u8]) -> Result<String, String> {
    let words = |e: &dyn std::fmt::Display| e.to_string();
    let (mut tx, mut rx) = connection.open_bi().await.map_err(|e| words(&e))?;
    let length = u32::try_from(head.len()).map_err(|e| words(&e))?;
    tx.write_all(&length.to_be_bytes()).await.map_err(|e| words(&e))?;
    tx.write_all(head.as_bytes()).await.map_err(|e| words(&e))?;
    tx.write_all(body).await.map_err(|e| words(&e))?;
    tx.finish().map_err(|e| words(&e))?;
    let answer = rx.read_to_end(MAX_ANSWER).await.map_err(|e| words(&e))?;
    let cut = "the answer was cut short";
    let (length, rest) = answer.split_first_chunk::<4>().ok_or(cut)?;
    let head = rest.get(..u32::from_be_bytes(*length) as usize).ok_or(cut)?;
    std::str::from_utf8(head).map(str::to_owned).map_err(|e| words(&e))
}
