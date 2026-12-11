//! Team chat on a Mobius server (docs/design/mobius-team-chat.md, step C1). The chat itself is Matrix, on a Tuwunel the
//! team runs beside the Mobius server and reaches through it. The Mobius server makes each person's chat account with
//! the registration token only it holds; the person's devices sign in to it with a password made from their key
//! bundle, so every device they sign in on has the same one and the password is never typed or kept.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::account::Bundle;
use crate::key::hex;
use crate::Res;

/// The password of this person's chat account: the same on every device, made from the bundle's secret.
pub fn password(bundle: &Bundle) -> Res<String> {
    Ok(hex(&crate::grant::derive(bundle.secret.as_bytes(), b"mobius account", b"mobius chat password")?))
}

/// The password of this person's runner's chat account (docs/design/mobius-job-runner.md, R2): another account,
/// so the runner's answers never look like the person's own messages.
pub fn runner_password(bundle: &Bundle) -> Res<String> {
    Ok(hex(&crate::grant::derive(bundle.secret.as_bytes(), b"mobius account", b"mobius runner chat password")?))
}

/// The runner's chat account's name: the person's, with `r` after it.
pub fn runner_localpart(account: &str) -> String {
    format!("p{account}r")
}

/// The chat account's name on the homeserver for a team account: `p` and the account's id.
pub fn localpart(account: &str) -> String {
    format!("p{account}")
}

/// Asks for this person's chat account (`POST /v1/teams/{team}/chat/account`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AccountBody {
    pub password: String,
}

/// The chat account: its Matrix ID.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatAccount {
    pub user: String,
}

/// The team's chat (`GET /v1/teams/{team}/chat`): the team's Matrix space once an admin has made it, and each team
/// person's chat account by account id. The homeserver is the Mobius server's own address.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatAnswer {
    pub space: Option<String>,
    pub people: BTreeMap<String, String>,
}

/// Records the team's Matrix space (`PUT /v1/teams/{team}/chat`, admins).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpaceBody {
    pub space: String,
}

/// Asks to join a call (`POST /v1/teams/{team}/calls`): the chat room it is in.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CallBody {
    pub room: String,
}

/// Where to join a call and the short-lived pass for it: the LiveKit server's address, its token, and the call's name
/// there (made from the team and the room, so the room's id isn't given to LiveKit).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CallAnswer {
    pub url: String,
    pub token: String,
    pub call: String,
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn the_chat_password_is_the_bundles_own_and_not_its_secret() {
        let v = crate::key::VaultKey::from_bytes([1; 32]);
        let a = Bundle::new(&v).unwrap();
        let b = Bundle::new(&v).unwrap();
        assert_eq!(password(&a).unwrap(), password(&a).unwrap());
        assert_ne!(password(&a).unwrap(), password(&b).unwrap());
        assert_ne!(password(&a).unwrap(), a.secret);
        assert_eq!(password(&a).unwrap().len(), 64);
    }
}
