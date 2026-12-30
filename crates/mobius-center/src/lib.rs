//! The center of Mobius: what every app shares and none of them owns. The assistant's own tools and what it is told, the
//! spaces, the models, sound and voice, pictures and clips made by a model, the computer, signing in, and the line to
//! the core. It knows an app only by its card (`mobius-apps`): it depends on no app, so none can be named here by
//! mistake. `mobius-host` puts it together with the apps.
#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used, clippy::panic))]
pub mod assistant;
pub mod computer_use;
pub mod making;
pub mod model;
pub mod process;
pub mod protocol;
pub mod sign_in;
pub mod sound;
pub mod spaces;
