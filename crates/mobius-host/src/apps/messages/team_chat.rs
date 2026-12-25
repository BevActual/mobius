//! The team's space in Messages (docs/design/mobius-team-chat.md, step C1, the computer's side). The chat is Matrix
//! on the team's own Mobius server; this makes the team's space the first time an admin opens it, joins this person
//! to it and to its suggested channels, and, on an admin's computer, keeps who is in it the same as who is in the team:
//! people who came in are invited, people who left are taken out, and the team's admins can run it.
//!
//! Everything here goes through `call(method, path, body)`, a Matrix client call already signed in as this person, so
//! it is the same against a real homeserver and the one the tests keep in memory.

use serde_json::{Value, json};
use std::collections::BTreeSet;

type Res<T> = Result<T, String>;

/// A Matrix call signed in as this person: method, path (with its query) and body.
pub type Call<'a> = &'a dyn Fn(&str, &str, Option<&Value>) -> Res<Value>;

/// What this computer knows of the team's chat at a round.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TeamChat {
    /// The team's Mobius server, which is also the chat's address.
    pub server: String,
    pub team_name: String,
    /// This person's chat account and its password.
    pub user: String,
    pub password: String,
    /// Whether this person is one of the team's admins.
    pub admin: bool,
    /// The team's space, once an admin has made it.
    pub space: Option<String>,
    /// Everyone in the team with a chat account, and the admins among them (Matrix ids).
    pub people: BTreeSet<String>,
    pub admins: BTreeSet<String>,
}

/// The power a team's admins have in its rooms: enough to invite, take out and change the rooms.
const ADMIN_POWER: i64 = 100;

fn enc(s: &str) -> String {
    percent_encoding::utf8_percent_encode(s, percent_encoding::NON_ALPHANUMERIC).to_string()
}

/// The server part of a Matrix id.
fn server_name(id: &str) -> &str {
    id.split_once(':').map_or("", |(_, s)| s)
}

/// Makes the team's space and its General channel (encrypted, open to anyone in the space), with the team's admins
/// able to run both. Answers the space's id.
pub fn make_space(call: Call, c: &TeamChat) -> Res<String> {
    let via = server_name(&c.user).to_string();
    let power: serde_json::Map<String, Value> = c.admins.iter().chain(std::iter::once(&c.user)).map(|a| (a.clone(), json!(ADMIN_POWER))).collect();
    let space = call(
        "POST",
        "/_matrix/client/v3/createRoom",
        Some(&json!({ "name": c.team_name, "topic": format!("{}: channels and messages for the team.", c.team_name), "preset": "private_chat", "creation_content": { "type": "m.space" }, "power_level_content_override": { "users": power, "events": { "m.space.child": 0 } } })),
    )?;
    let space = space["room_id"].as_str().ok_or("The chat server didn't make the team's space.")?.to_string();
    let general = call(
        "POST",
        "/_matrix/client/v3/createRoom",
        Some(&json!({
            "name": "General",
            "preset": "private_chat",
            "room_version": "10",
            "power_level_content_override": { "users": power },
            "initial_state": [
                { "type": "m.space.parent", "state_key": space, "content": { "via": [via], "canonical": true } },
                { "type": "m.room.join_rules", "state_key": "", "content": { "join_rule": "restricted", "allow": [{ "type": "m.room_membership", "room_id": space }] } },
                { "type": "m.room.encryption", "state_key": "", "content": { "algorithm": "m.megolm.v1.aes-sha2" } },
            ],
        })),
    )?;
    let general = general["room_id"].as_str().ok_or("The chat server didn't make the General channel.")?;
    call("PUT", &format!("/_matrix/client/v3/rooms/{}/state/m.space.child/{}", enc(&space), enc(general)), Some(&json!({ "via": [via], "suggested": true })))?;
    Ok(space)
}

/// A new channel in the team's space: encrypted, open to anyone in the space, listed in it. Anyone in the team may
/// make one. Answers the room.
pub fn make_channel(call: Call, me: &str, space: &str, name: &str, topic: &str) -> Res<String> {
    let name = name.trim().trim_start_matches('#').trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err("Give the channel a name of up to 80 characters.".into());
    }
    let via = server_name(me).to_string();
    let room = call(
        "POST",
        "/_matrix/client/v3/createRoom",
        Some(&json!({
            "name": name,
            "topic": topic.trim(),
            "preset": "private_chat",
            "room_version": "10",
            "initial_state": [
                { "type": "m.space.parent", "state_key": space, "content": { "via": [via], "canonical": true } },
                { "type": "m.room.join_rules", "state_key": "", "content": { "join_rule": "restricted", "allow": [{ "type": "m.room_membership", "room_id": space }] } },
                { "type": "m.room.encryption", "state_key": "", "content": { "algorithm": "m.megolm.v1.aes-sha2" } },
            ],
        })),
    )?;
    let room = room["room_id"].as_str().ok_or("The chat server didn't make the channel.")?.to_string();
    call("PUT", &format!("/_matrix/client/v3/rooms/{}/state/m.space.child/{}", enc(space), enc(&room)), Some(&json!({ "via": [via] })))?;
    Ok(room)
}

/// A direct conversation with someone in the team: an encrypted room with them invited, kept in this person's list of
/// direct rooms. An existing one with them is used again. Answers the room.
pub fn start_direct(call: Call, me: &str, other: &str) -> Res<String> {
    if other == me || !other.starts_with('@') {
        return Err("Choose someone else in the team.".into());
    }
    let path = format!("/_matrix/client/v3/user/{}/account_data/m.direct", enc(me));
    let mut direct = call("GET", &path, None).ok().filter(Value::is_object).unwrap_or_else(|| json!({}));
    if let Some(room) = direct[other].as_array().and_then(|r| r.last()).and_then(Value::as_str) {
        return Ok(room.to_string());
    }
    let room = call(
        "POST",
        "/_matrix/client/v3/createRoom",
        Some(&json!({ "preset": "trusted_private_chat", "is_direct": true, "invite": [other], "initial_state": [{ "type": "m.room.encryption", "state_key": "", "content": { "algorithm": "m.megolm.v1.aes-sha2" } }] })),
    )?;
    let room = room["room_id"].as_str().ok_or("The chat server didn't make the conversation.")?.to_string();
    direct[other] = json!([room]);
    call("PUT", &path, Some(&direct))?;
    Ok(room)
}

/// The state event that says who is in a room's call (MatrixRTC, MSC4143), as Element and other Matrix apps read it.
const CALL_MEMBER: &str = "org.matrix.msc3401.call.member";
/// How long a "in the call" lasts unless it is said again: a computer that crashes drops out after this.
const CALL_MEMBER_MS: u64 = 4 * 60 * 60 * 1000;

/// Says in the room that this device is in its call (or has left it), naming the LiveKit call on the team's server.
pub fn call_member(call: Call, me: &str, device: &str, room: &str, server: &str, call_name: &str, joined: bool) -> Res<()> {
    let key = format!("_{me}_{device}");
    let content = if joined {
        json!({
            "application": "m.call",
            "call_id": "",
            "scope": "m.room",
            "device_id": device,
            "expires": CALL_MEMBER_MS,
            "focus_active": { "type": "livekit", "focus_selection": "oldest_membership" },
            "foci_preferred": [{ "type": "livekit", "livekit_service_url": server, "livekit_alias": call_name }],
        })
    } else {
        json!({})
    };
    call("PUT", &format!("/_matrix/client/v3/rooms/{}/state/{CALL_MEMBER}/{}", enc(room), enc(&key)), Some(&content))?;
    Ok(())
}

/// Who is in a room's call now: each Matrix id once, from the room's call member events that haven't ended or run out.
pub fn call_people(call: Call, room: &str, now_ms: u64) -> Res<Vec<String>> {
    let state = call("GET", &format!("/_matrix/client/v3/rooms/{}/state", enc(room)), None)?;
    let mut people = BTreeSet::new();
    for e in state.as_array().into_iter().flatten().filter(|e| e["type"] == CALL_MEMBER) {
        let c = &e["content"];
        if c["application"] != "m.call" {
            continue;
        }
        let since = e["origin_server_ts"].as_u64().unwrap_or(0);
        if since + c["expires"].as_u64().unwrap_or(CALL_MEMBER_MS) < now_ms {
            continue;
        }
        if let Some(user) = e["sender"].as_str() {
            people.insert(user.to_string());
        }
    }
    Ok(people.into_iter().collect())
}

/// The space's channels: each child room and whether it is suggested (joined by everyone).
fn channels(call: Call, space: &str) -> Vec<(String, bool)> {
    let Ok(h) = call("GET", &format!("/_matrix/client/v1/rooms/{}/hierarchy?max_depth=1&limit=100", enc(space)), None) else { return Vec::new() };
    let Some(rooms) = h["rooms"].as_array() else { return Vec::new() };
    let top = rooms.iter().find(|r| r["room_id"] == space);
    top.and_then(|t| t["children_state"].as_array())
        .map(|kids| kids.iter().filter_map(|k| Some((k["state_key"].as_str()?.to_string(), k["content"]["suggested"] == true))).collect())
        .unwrap_or_default()
}

/// Who is in a room or invited to it.
fn present(call: Call, room: &str) -> BTreeSet<String> {
    let Ok(m) = call("GET", &format!("/_matrix/client/v3/rooms/{}/members", enc(room)), None) else { return BTreeSet::new() };
    m["chunk"]
        .as_array()
        .map(|c| c.iter().filter(|e| matches!(e["content"]["membership"].as_str(), Some("join" | "invite"))).filter_map(|e| e["state_key"].as_str().map(str::to_string)).collect())
        .unwrap_or_default()
}

/// Gives the team's admins (and only them) an admin's power in a room this person can change.
fn keep_power(call: Call, c: &TeamChat, room: &str) {
    let path = format!("/_matrix/client/v3/rooms/{}/state/m.room.power_levels/", enc(room));
    let Ok(mut levels) = call("GET", &path, None) else { return };
    if levels["users"][&c.user].as_i64().unwrap_or(0) < ADMIN_POWER {
        return;
    }
    let mut users = levels["users"].as_object().cloned().unwrap_or_default();
    let before = users.clone();
    users.retain(|u, p| p.as_i64().unwrap_or(0) < ADMIN_POWER || c.admins.contains(u) || *u == c.user);
    for a in &c.admins {
        users.insert(a.clone(), json!(ADMIN_POWER));
    }
    if users != before {
        levels["users"] = Value::Object(users);
        let _ = call("PUT", &path, Some(&levels));
    }
}

/// One round of keeping the team's space: joins it and its suggested channels, and on an admin's computer brings who
/// is in it in line with the team.
pub fn keep(call: Call, c: &TeamChat, space: &str) -> Res<()> {
    let joined: BTreeSet<String> = call("GET", "/_matrix/client/v3/joined_rooms", None)?["joined_rooms"].as_array().map(|r| r.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default();
    let via = server_name(&c.user).to_string();
    if !joined.contains(space) && call("POST", &format!("/_matrix/client/v3/join/{}?via={}", enc(space), enc(&via)), Some(&json!({}))).is_err() {
        // Not invited yet: an admin's computer invites this person at its next round.
        return Ok(());
    }
    let rooms = channels(call, space);
    for (room, _) in rooms.iter().filter(|(r, suggested)| *suggested && !joined.contains(r)) {
        let _ = call("POST", &format!("/_matrix/client/v3/join/{}?via={}", enc(room), enc(&via)), Some(&json!({})));
    }
    if !c.admin {
        return Ok(());
    }
    let here = present(call, space);
    for user in c.people.difference(&here) {
        let _ = call("POST", &format!("/_matrix/client/v3/rooms/{}/invite", enc(space)), Some(&json!({ "user_id": user })));
    }
    let gone = |user: &String| !c.people.contains(user) && *user != c.user;
    for room in std::iter::once(space.to_string()).chain(rooms.into_iter().map(|(r, _)| r)) {
        for user in present(call, &room).iter().filter(|u| gone(u)) {
            let _ = call("POST", &format!("/_matrix/client/v3/rooms/{}/kick", enc(&room)), Some(&json!({ "user_id": user, "reason": "Left the team" })));
        }
        keep_power(call, c, &room);
    }
    Ok(())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::{BTreeMap, HashMap};

    /// A homeserver in memory: rooms with members, children and power levels, enough for the team's space.
    #[derive(Default)]
    struct Hs {
        rooms: BTreeMap<String, Room>,
        made: usize,
        direct: HashMap<String, Value>,
    }

    #[derive(Default, Clone)]
    struct Room {
        members: HashMap<String, &'static str>,
        children: Vec<(String, bool)>,
        power: serde_json::Map<String, Value>,
        restricted_to: Option<String>,
        state: BTreeMap<String, Value>,
    }

    fn dec(s: &str) -> String {
        percent_encoding::percent_decode_str(s).decode_utf8_lossy().to_string()
    }

    impl Hs {
        fn level(&self, room: &str, user: &str) -> i64 {
            self.rooms[room].power.get(user).and_then(Value::as_i64).unwrap_or(0)
        }

        fn call(&mut self, me: &str, method: &str, path: &str, body: Option<&Value>) -> Res<Value> {
            let path = path.split('?').next().unwrap();
            let parts: Vec<String> = path.trim_start_matches('/').split('/').map(dec).collect();
            let p: Vec<&str> = parts.iter().map(String::as_str).collect();
            let body = body.cloned().unwrap_or(Value::Null);
            match (method, p.as_slice()) {
                ("POST", ["_matrix", "client", "v3", "createRoom"]) => {
                    self.made += 1;
                    let id = format!("!r{}:chat.test", self.made);
                    let mut room = Room::default();
                    room.members.insert(me.to_string(), "join");
                    room.power = body["power_level_content_override"]["users"].as_object().cloned().unwrap_or_default();
                    room.power.insert(me.to_string(), json!(100));
                    for u in body["invite"].as_array().into_iter().flatten() {
                        room.members.insert(u.as_str().unwrap().to_string(), "invite");
                    }
                    for s in body["initial_state"].as_array().into_iter().flatten() {
                        if s["type"] == "m.room.join_rules" {
                            room.restricted_to = s["content"]["allow"][0]["room_id"].as_str().map(str::to_string);
                        }
                    }
                    self.rooms.insert(id.clone(), room);
                    Ok(json!({ "room_id": id }))
                }
                ("PUT", ["_matrix", "client", "v3", "rooms", room, "state", "m.space.child", child]) if self.rooms[*room].members.get(me) == Some(&"join") => {
                    self.rooms.get_mut(*room).unwrap().children.push((child.to_string(), body["suggested"] == true));
                    Ok(json!({}))
                }
                ("GET", ["_matrix", "client", "v3", "joined_rooms"]) => {
                    Ok(json!({ "joined_rooms": self.rooms.iter().filter(|(_, r)| r.members.get(me) == Some(&"join")).map(|(id, _)| id.clone()).collect::<Vec<_>>() }))
                }
                ("POST", ["_matrix", "client", "v3", "join", room]) => {
                    let ok = {
                        let r = self.rooms.get(*room).ok_or("no such room")?;
                        r.members.get(me) == Some(&"invite") || r.members.get(me) == Some(&"join") || r.restricted_to.as_ref().is_some_and(|s| self.rooms[s].members.get(me) == Some(&"join"))
                    };
                    if !ok {
                        return Err("M_FORBIDDEN".into());
                    }
                    self.rooms.get_mut(*room).unwrap().members.insert(me.to_string(), "join");
                    Ok(json!({ "room_id": room }))
                }
                ("GET", ["_matrix", "client", "v1", "rooms", room, "hierarchy"]) => {
                    let r = &self.rooms[*room];
                    Ok(json!({ "rooms": [{ "room_id": room, "children_state": r.children.iter().map(|(c, s)| json!({ "state_key": c, "content": { "suggested": s } })).collect::<Vec<_>>() }] }))
                }
                ("GET", ["_matrix", "client", "v3", "rooms", room, "members"]) => {
                    Ok(json!({ "chunk": self.rooms[*room].members.iter().map(|(u, m)| json!({ "state_key": u, "content": { "membership": m } })).collect::<Vec<_>>() }))
                }
                ("POST", ["_matrix", "client", "v3", "rooms", room, "invite"]) => {
                    self.rooms.get_mut(*room).unwrap().members.insert(body["user_id"].as_str().unwrap().to_string(), "invite");
                    Ok(json!({}))
                }
                ("POST", ["_matrix", "client", "v3", "rooms", room, "kick"]) if self.level(room, me) >= 50 => {
                    self.rooms.get_mut(*room).unwrap().members.insert(body["user_id"].as_str().unwrap().to_string(), "leave");
                    Ok(json!({}))
                }
                ("GET", ["_matrix", "client", "v3", "rooms", room, "state", "m.room.power_levels", ""]) => Ok(json!({ "users": self.rooms[*room].power })),
                ("PUT", ["_matrix", "client", "v3", "rooms", room, "state", "m.room.power_levels", ""]) if self.level(room, me) >= 100 => {
                    self.rooms.get_mut(*room).unwrap().power = body["users"].as_object().cloned().unwrap_or_default();
                    Ok(json!({}))
                }
                ("PUT", ["_matrix", "client", "v3", "rooms", room, "state", CALL_MEMBER, key]) if self.rooms[*room].members.get(me) == Some(&"join") && key.starts_with(&format!("_{me}_")) => {
                    self.rooms.get_mut(*room).unwrap().state.insert(key.to_string(), json!({ "type": CALL_MEMBER, "state_key": key, "sender": me, "origin_server_ts": 1_000, "content": body }));
                    Ok(json!({}))
                }
                ("GET", ["_matrix", "client", "v3", "rooms", room, "state"]) => Ok(Value::Array(self.rooms[*room].state.values().cloned().collect())),
                ("GET", ["_matrix", "client", "v3", "user", user, "account_data", "m.direct"]) if *user == me => self.direct.get(me).cloned().ok_or_else(|| "M_NOT_FOUND".into()),
                ("PUT", ["_matrix", "client", "v3", "user", user, "account_data", "m.direct"]) if *user == me => {
                    self.direct.insert(me.to_string(), body);
                    Ok(json!({}))
                }
                _ => Err(format!("M_FORBIDDEN {method} {path}")),
            }
        }
    }

    fn as_user<'a>(hs: &'a RefCell<Hs>, me: &'a str) -> impl Fn(&str, &str, Option<&Value>) -> Res<Value> + 'a {
        move |m, p, b| hs.borrow_mut().call(me, m, p, b)
    }

    fn chat(user: &str, admin: bool, space: Option<&str>, people: &[&str], admins: &[&str]) -> TeamChat {
        TeamChat {
            server: "https://team.test".into(),
            team_name: "Bevington Systems".into(),
            user: user.into(),
            password: "x".repeat(64),
            admin,
            space: space.map(str::to_string),
            people: people.iter().map(|s| s.to_string()).collect(),
            admins: admins.iter().map(|s| s.to_string()).collect(),
        }
    }

    #[test]
    fn the_space_follows_who_is_in_the_team() {
        let hs = RefCell::new(Hs::default());
        let (ann, ben, cy) = ("@pann:chat.test", "@pben:chat.test", "@pcy:chat.test");
        let ann_call = as_user(&hs, ann);
        let space = make_space(&ann_call, &chat(ann, true, None, &[ann], &[ann])).unwrap();
        let general = hs.borrow().rooms[&space].children[0].0.clone();
        assert_eq!(hs.borrow().rooms[&general].restricted_to.as_deref(), Some(space.as_str()));

        // Ben has no invite yet: his round does nothing. Ann's round invites him; his next one joins the space and General.
        let ben_call = as_user(&hs, ben);
        keep(&ben_call, &chat(ben, false, Some(&space), &[ann, ben], &[ann]), &space).unwrap();
        assert_eq!(hs.borrow().rooms[&space].members.get(ben), None);
        keep(&ann_call, &chat(ann, true, Some(&space), &[ann, ben, cy], &[ann]), &space).unwrap();
        assert_eq!(hs.borrow().rooms[&space].members.get(ben), Some(&"invite"));
        keep(&ben_call, &chat(ben, false, Some(&space), &[ann, ben, cy], &[ann]), &space).unwrap();
        assert_eq!(hs.borrow().rooms[&space].members.get(ben), Some(&"join"));
        assert_eq!(hs.borrow().rooms[&general].members.get(ben), Some(&"join"), "a suggested channel is joined through the space");
        // Ben isn't an admin: his round changes nobody.
        keep(&ben_call, &chat(ben, false, Some(&space), &[ann, ben], &[ann]), &space).unwrap();
        assert_eq!(hs.borrow().rooms[&space].members.get(cy), Some(&"invite"));

        // Ben is made an admin, then leaves the team: the first gives him power, the second takes him out everywhere.
        keep(&ann_call, &chat(ann, true, Some(&space), &[ann, ben, cy], &[ann, ben]), &space).unwrap();
        assert_eq!(hs.borrow().level(&space, ben), 100);
        assert_eq!(hs.borrow().level(&general, ben), 100);
        keep(&ann_call, &chat(ann, true, Some(&space), &[ann, cy], &[ann]), &space).unwrap();
        for room in [&space, &general] {
            assert_eq!(hs.borrow().rooms[room].members.get(ben), Some(&"leave"));
            assert_eq!(hs.borrow().level(room, ben), 0);
            assert_eq!(hs.borrow().rooms[room].members.get(ann), Some(&"join"), "an admin never takes themself out");
        }
    }

    #[test]
    fn anyone_in_the_team_makes_a_channel_and_starts_a_direct_conversation_once() {
        let hs = RefCell::new(Hs::default());
        let (ann, ben) = ("@pann:chat.test", "@pben:chat.test");
        let ann_call = as_user(&hs, ann);
        let ben_call = as_user(&hs, ben);
        let space = make_space(&ann_call, &chat(ann, true, None, &[ann], &[ann])).unwrap();
        keep(&ann_call, &chat(ann, true, Some(&space), &[ann, ben], &[ann]), &space).unwrap();
        keep(&ben_call, &chat(ben, false, Some(&space), &[ann, ben], &[ann]), &space).unwrap();
        assert!(make_channel(&ben_call, ben, &space, "  ", "").is_err());
        let design = make_channel(&ben_call, ben, &space, "#design", "Mocks and reviews").unwrap();
        assert!(hs.borrow().rooms[&space].children.iter().any(|(c, suggested)| *c == design && !suggested), "listed, not joined by everyone");
        // Ann joins it through the space, as anyone in it may.
        assert!(ann_call("POST", &format!("/_matrix/client/v3/join/{}", enc(&design)), Some(&json!({}))).is_ok());

        let dm = start_direct(&ann_call, ann, ben).unwrap();
        assert_eq!(hs.borrow().rooms[&dm].members.get(ben), Some(&"invite"));
        assert_eq!(start_direct(&ann_call, ann, ben).unwrap(), dm, "the same conversation again");
        assert!(start_direct(&ann_call, ann, ann).is_err());
    }

    #[test]
    fn the_room_says_who_is_in_its_call() {
        let hs = RefCell::new(Hs::default());
        let (ann, ben) = ("@pann:chat.test", "@pben:chat.test");
        let ann_call = as_user(&hs, ann);
        let ben_call = as_user(&hs, ben);
        let space = make_space(&ann_call, &chat(ann, true, None, &[ann], &[ann])).unwrap();
        keep(&ann_call, &chat(ann, true, Some(&space), &[ann, ben], &[ann]), &space).unwrap();
        keep(&ben_call, &chat(ben, false, Some(&space), &[ann, ben], &[ann]), &space).unwrap();
        let general = hs.borrow().rooms[&space].children[0].0.clone();
        call_member(&ann_call, ann, "LAPTOP", &general, "wss://calls.test", "tabc", true).unwrap();
        call_member(&ann_call, ann, "PHONE", &general, "wss://calls.test", "tabc", true).unwrap();
        call_member(&ben_call, ben, "PC", &general, "wss://calls.test", "tabc", true).unwrap();
        assert_eq!(call_people(&ann_call, &general, 2_000).unwrap(), vec![ann.to_string(), ben.to_string()], "each person once");
        call_member(&ben_call, ben, "PC", &general, "wss://calls.test", "tabc", false).unwrap();
        assert_eq!(call_people(&ann_call, &general, 2_000).unwrap(), vec![ann.to_string()]);
        assert!(call_people(&ann_call, &general, 1_000 + CALL_MEMBER_MS + 1).unwrap().is_empty(), "a call member runs out");
        assert!(call_member(&ben_call, ann, "X", &general, "wss://calls.test", "tabc", true).is_err(), "nobody speaks for someone else");
    }
}
