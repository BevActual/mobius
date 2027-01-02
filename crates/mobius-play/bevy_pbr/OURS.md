# bevy_pbr, with a few lines of our own

This is `bevy_pbr` 0.20.1 as published on crates.io (from github.com/bevyengine/bevy at a0577b5c6a7b208719dd761c5c6a7a539e472a97), under its own licences, MIT or Apache-2.0, which are beside this file. It
is used in place of the published one by `[patch.crates-io]` in `crates/mobius-play/Cargo.toml`, and nowhere else in Mobius. It was added as published in one commit and changed in the next, so
`git log -p -- crates/mobius-play/bevy_pbr` shows what is ours. Each change says `PLAY:` where it stands.

| File in `src/` | What is changed | Why |
| --- | --- | --- |
| `light_probe/irradiance_volume.rs` | Irradiance volumes are also used in a web page | Games are drawn in one. Bevy turns them off there only because deferred rendering would then bind too many textures, and Play does not use that |
| `light_probe/irradiance_volume.wesl` | It also says how much of the light is the volumes' | Without it, everything past the edge of the volume is black |
| `light_probe/environment_map.wesl` | It also gives the light that came from all round | To know how open a place is |
| `render/pbr_functions.wesl` | The volume's light and the sky's are mixed by that much, and the sky is mirrored less where little light comes | So the light has no edge, and a dark room does not shine with the sky |

**When Bevy goes up:** put the new version here as published in a commit of its own, then the `PLAY:` lines again. **When it can go:** once Bevy uses irradiance volumes in web pages and mixes them with the
environment map by weight.
