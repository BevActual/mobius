//! Teams, their people and each person's devices (docs/design/mobius-accounts.md, step A2). Every row carries its
//! team, so one server holds any number of teams. The server keeps no password: only the SHA-256 of the sign-in key a
//! device makes from it, the salt, and the key bundle sealed under the other half of it.

use mobius_sync::account::{ADMIN, Device, Group, MEMBER, NewAccount, Person, SignedIn, TEAM_INVITE_DAYS};
use mobius_sync::grant::{Grant, GrantBody};
use mobius_sync::key::new_token;
use rusqlite::{OptionalExtension, params};
use sha2::{Digest, Sha256};

use super::{No, Res, Store, hash, member_id, now_secs, same, unhex};

/// How many people a team may have, and how many devices one person.
const PEOPLE: i64 = 1000;
const DEVICES: i64 = 20;
/// The largest sealed key bundle.
const MAX_BUNDLE: usize = 4096;
/// The largest sealed grant, and how many may wait for one person.
const MAX_GRANT: usize = 4096;
const GRANTS: i64 = 2000;
/// How many groups a team may have.
const GROUPS: i64 = 500;

/// Adds what later steps added to tables made before them.
pub(super) fn upgrade(db: &rusqlite::Connection) -> rusqlite::Result<()> {
    // Each account's public key for shared folders (step A3).
    if db.prepare("SELECT public FROM accounts LIMIT 0").is_err() {
        db.execute_batch("ALTER TABLE accounts ADD COLUMN public TEXT")?;
    }
    Ok(())
}

pub(super) const TABLES: &str = "
    CREATE TABLE IF NOT EXISTS teams (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        made INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        team TEXT NOT NULL,
        email TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        salt TEXT NOT NULL,
        verifier BLOB NOT NULL,
        bundle TEXT NOT NULL,
        made INTEGER NOT NULL,
        UNIQUE (team, email)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        account TEXT NOT NULL,
        token_hash BLOB NOT NULL,
        name TEXT NOT NULL,
        made INTEGER NOT NULL,
        seen INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS devices_account ON devices (account);
    CREATE TABLE IF NOT EXISTS team_invites (
        code_hash BLOB PRIMARY KEY,
        team TEXT NOT NULL,
        role TEXT NOT NULL,
        until INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS grants (
        id TEXT PRIMARY KEY,
        team TEXT NOT NULL,
        space TEXT NOT NULL,
        member TEXT NOT NULL,
        to_account TEXT NOT NULL,
        by_account TEXT NOT NULL,
        sealed TEXT NOT NULL,
        at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS grants_to ON grants (to_account);
    CREATE INDEX IF NOT EXISTS grants_space ON grants (space, member);
    CREATE TABLE IF NOT EXISTS groups (
        id TEXT PRIMARY KEY,
        team TEXT NOT NULL,
        name TEXT NOT NULL,
        made INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS group_members (
        grp TEXT NOT NULL,
        account TEXT NOT NULL,
        PRIMARY KEY (grp, account)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS team_spaces (
        team TEXT NOT NULL,
        kind TEXT NOT NULL,
        space TEXT NOT NULL,
        PRIMARY KEY (team, kind)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS server (
        key TEXT PRIMARY KEY,
        value BLOB NOT NULL
    ) WITHOUT ROWID;";

/// Who a device token is: the account, its team and its role there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Who {
    pub account: String,
    pub team: String,
    pub role: String,
    pub device: String,
}

fn email_ok(e: &str) -> bool {
    e.len() <= 254 && e.split_once('@').is_some_and(|(a, b)| !a.is_empty() && b.contains('.') && !b.starts_with('.') && !b.ends_with('.')) && !e.chars().any(|c| c.is_whitespace() || c.is_control())
}

fn label_ok(s: &str) -> bool {
    let n = s.trim().chars().count();
    (1..=80).contains(&n) && !s.chars().any(char::is_control)
}

fn check(acc: &NewAccount) -> Res<()> {
    if !email_ok(&acc.email) || acc.email != acc.email.to_lowercase() {
        return Err(No::BadRequest("That isn't an email address.".into()));
    }
    if !label_ok(&acc.name) || !label_ok(&acc.device) {
        return Err(No::BadRequest("Give a name of up to 80 characters.".into()));
    }
    if unhex(&acc.salt).is_none_or(|s| s.len() != 16) || unhex(&acc.verifier).is_none_or(|v| v.len() != 32) {
        return Err(No::BadRequest("Not an account's keys.".into()));
    }
    if acc.bundle.is_empty() || acc.bundle.len() > MAX_BUNDLE {
        return Err(No::BadRequest("Not an account's key bundle.".into()));
    }
    Ok(())
}

fn role_ok(role: &str) -> Res<()> {
    if role == ADMIN || role == MEMBER { Ok(()) } else { Err(No::BadRequest("A role is admin or member.".into())) }
}

impl Store {
    /// The server's own secret, made the first time: it makes the made-up salts for addresses with no account.
    fn server_secret(&self) -> Res<Vec<u8>> {
        let db = self.db();
        if let Some(v) = db.query_row("SELECT value FROM server WHERE key = 'secret'", [], |r| r.get(0)).optional()? {
            return Ok(v);
        }
        let v = new_token().map_err(No::Broken)?.into_bytes();
        db.execute("INSERT INTO server (key, value) VALUES ('secret', ?1)", [&v])?;
        Ok(v)
    }

    /// Adds an account and signs its first device in, inside a transaction the caller commits.
    fn add_account(tx: &rusqlite::Transaction<'_>, team: &str, acc: &NewAccount, role: &str, now: u64) -> Res<(String, String)> {
        let id = new_token().map_err(No::Broken)?[..32].to_string();
        let verifier = unhex(&acc.verifier).unwrap_or_default();
        tx.execute(
            "INSERT INTO accounts (id, team, email, name, role, salt, verifier, bundle, made) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![id, team, acc.email, acc.name.trim(), role, acc.salt, verifier, acc.bundle, now as i64],
        )
        .map_err(|_| No::BadRequest("Someone in this team has that email address already.".into()))?;
        let token = Store::add_device(tx, &id, &acc.device, now)?;
        Ok((id, token))
    }

    fn add_device(tx: &rusqlite::Transaction<'_>, account: &str, name: &str, now: u64) -> Res<String> {
        let n: i64 = tx.query_row("SELECT COUNT(*) FROM devices WHERE account = ?1", [account], |r| r.get(0))?;
        if n >= DEVICES {
            return Err(No::TooBig(format!("This account has {DEVICES} devices signed in: sign one out first.")));
        }
        let token = new_token().map_err(No::Broken)?;
        let h = hash(&token);
        tx.execute("INSERT INTO devices (id, account, token_hash, name, made, seen) VALUES (?1, ?2, ?3, ?4, ?5, ?5)", params![member_id(&h), account, h, name.trim(), now as i64])?;
        Ok(token)
    }

    fn signed_in_as(tx: &rusqlite::Transaction<'_>, account: &str, token: String) -> Res<SignedIn> {
        tx.query_row(
            "SELECT a.team, t.name, a.id, a.name, a.email, a.role, a.bundle FROM accounts a JOIN teams t ON t.id = a.team WHERE a.id = ?1",
            [account],
            |r| Ok(SignedIn { team: r.get(0)?, team_name: r.get(1)?, account: r.get(2)?, name: r.get(3)?, email: r.get(4)?, role: r.get(5)?, token: token.clone(), bundle: r.get(6)? }),
        )
        .map_err(No::from)
    }

    /// Makes a team, with its first person as admin, signed in on the device that asked.
    pub fn make_team(&self, name: &str, admin: &NewAccount, now: u64) -> Res<SignedIn> {
        check(admin)?;
        if !label_ok(name) {
            return Err(No::BadRequest("Give the team a name of up to 80 characters.".into()));
        }
        let team = new_token().map_err(No::Broken)?[..32].to_string();
        let mut db = self.db();
        let tx = db.transaction()?;
        tx.execute("INSERT INTO teams (id, name, made) VALUES (?1, ?2, ?3)", params![team, name.trim(), now as i64])?;
        let (id, token) = Store::add_account(&tx, &team, admin, ADMIN, now)?;
        let s = Store::signed_in_as(&tx, &id, token)?;
        tx.commit()?;
        Ok(s)
    }

    /// An account's salt; an address with no account gets one made up from the server's secret, the same each time,
    /// so the answer doesn't tell who has an account.
    pub fn salt(&self, team: &str, email: &str) -> Res<String> {
        let held: Option<String> = self.db().query_row("SELECT salt FROM accounts WHERE team = ?1 AND email = ?2", params![team, email.to_lowercase()], |r| r.get(0)).optional()?;
        if let Some(s) = held {
            return Ok(s);
        }
        let mut seed = self.server_secret()?;
        seed.extend_from_slice(format!("\0{team}\0{}", email.to_lowercase()).as_bytes());
        Ok(hash(&String::from_utf8_lossy(&seed)).iter().take(16).map(|b| format!("{b:02x}")).collect())
    }

    /// Signs a device in with the sign-in key a password gave.
    pub fn sign_in(&self, team: &str, email: &str, auth: &str, device: &str, now: u64) -> Res<SignedIn> {
        if !label_ok(device) {
            return Err(No::BadRequest("Give this device a name.".into()));
        }
        let mut db = self.db();
        let tx = db.transaction()?;
        let row: Option<(String, Vec<u8>)> = tx.query_row("SELECT id, verifier FROM accounts WHERE team = ?1 AND email = ?2", params![team, email.to_lowercase()], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
        // Hash even when there's no account, so the answer takes the same time.
        let given = unhex(auth).map(|a| Sha256::digest(&a).to_vec()).unwrap_or_default();
        let Some((id, _)) = row.filter(|(_, v)| same(v, &given)) else {
            return Err(No::Password);
        };
        let token = Store::add_device(&tx, &id, device, now)?;
        let s = Store::signed_in_as(&tx, &id, token)?;
        tx.commit()?;
        Ok(s)
    }

    /// Who a device token is, noting that it was seen.
    pub fn team_who(&self, team: &str, token: &str, now: u64) -> Res<Who> {
        let h = hash(token);
        let db = self.db();
        let row: Option<(String, Vec<u8>, String, String)> = db
            .query_row(
                "SELECT d.account, d.token_hash, a.team, a.role FROM devices d JOIN accounts a ON a.id = d.account WHERE d.id = ?1",
                [member_id(&h)],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        match row {
            Some((account, t, t_team, role)) if same(&t, &h) && t_team == team => {
                db.execute("UPDATE devices SET seen = ?2 WHERE id = ?1", params![member_id(&h), now as i64])?;
                Ok(Who { account, team: t_team, role, device: member_id(&h) })
            }
            _ => Err(No::SignIn),
        }
    }

    /// Whether a token is a signed-in device of any team here: such a person may make their own vault without the
    /// server's invite code.
    pub fn any_device(&self, token: &str) -> bool {
        let h = hash(token);
        let held: Option<Vec<u8>> = self.db().query_row("SELECT token_hash FROM devices WHERE id = ?1", [member_id(&h)], |r| r.get(0)).ok();
        held.is_some_and(|t| same(&t, &h))
    }

    pub(super) fn admin(&self, team: &str, token: &str) -> Res<Who> {
        let w = self.team_who(team, token, now_secs())?;
        if w.role == ADMIN { Ok(w) } else { Err(No::BadRequest("Only a team's admins can do that.".into())) }
    }

    /// An invitation code for one more person, made by an admin. Answers the code; the server keeps only its hash.
    pub fn team_invite(&self, team: &str, token: &str, role: &str, now: u64) -> Res<String> {
        role_ok(role)?;
        self.admin(team, token)?;
        let code = new_token().map_err(No::Broken)?[..32].to_string();
        let db = self.db();
        db.execute("DELETE FROM team_invites WHERE until < ?1", [now as i64])?;
        let waiting: i64 = db.query_row("SELECT COUNT(*) FROM team_invites WHERE team = ?1", [team], |r| r.get(0))?;
        if waiting >= 100 {
            return Err(No::TooBig("This team has 100 invitations waiting.".into()));
        }
        db.execute("INSERT INTO team_invites (code_hash, team, role, until) VALUES (?1, ?2, ?3, ?4)", params![hash(&code), team, role, (now + TEAM_INVITE_DAYS * 86400) as i64])?;
        Ok(code)
    }

    /// Joins a team with an invitation code, once.
    pub fn join_team(&self, team: &str, code: &str, acc: &NewAccount, now: u64) -> Res<SignedIn> {
        check(acc)?;
        let mut db = self.db();
        let tx = db.transaction()?;
        let role: Option<(String, i64)> = tx.query_row("SELECT role, until FROM team_invites WHERE code_hash = ?1 AND team = ?2", params![hash(code.trim()), team], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
        let Some((role, _)) = role.filter(|(_, u)| *u as u64 >= now) else {
            return Err(No::Missing("That invitation was used already, is over a week old, or has a typo: ask for a new one.".into()));
        };
        let n: i64 = tx.query_row("SELECT COUNT(*) FROM accounts WHERE team = ?1", [team], |r| r.get(0))?;
        if n >= PEOPLE {
            return Err(No::TooBig(format!("This team has {PEOPLE} people.")));
        }
        tx.execute("DELETE FROM team_invites WHERE code_hash = ?1", [hash(code.trim())])?;
        let (id, token) = Store::add_account(&tx, team, acc, &role, now)?;
        let s = Store::signed_in_as(&tx, &id, token)?;
        tx.commit()?;
        Ok(s)
    }

    /// Everyone in the team, for anyone in it.
    pub fn people(&self, team: &str, token: &str) -> Res<Vec<Person>> {
        self.team_who(team, token, now_secs())?;
        let db = self.db();
        let mut q = db.prepare("SELECT id, name, email, role, public FROM accounts WHERE team = ?1 ORDER BY name, email")?;
        let rows = q.query_map([team], |r| Ok(Person { id: r.get(0)?, name: r.get(1)?, email: r.get(2)?, role: r.get(3)?, public: r.get(4)? }))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    fn admins_besides(&self, team: &str, id: &str) -> Res<i64> {
        Ok(self.db().query_row("SELECT COUNT(*) FROM accounts WHERE team = ?1 AND role = ?2 AND id != ?3", params![team, ADMIN, id], |r| r.get(0))?)
    }

    /// Takes someone out of the team and signs out their devices (admins). A team keeps at least one admin.
    pub fn remove_person(&self, team: &str, token: &str, id: &str) -> Res<()> {
        self.admin(team, token)?;
        let role: Option<String> = self.db().query_row("SELECT role FROM accounts WHERE id = ?1 AND team = ?2", params![id, team], |r| r.get(0)).optional()?;
        let role = role.ok_or_else(|| No::Missing("That person isn't in this team.".into()))?;
        if role == ADMIN && self.admins_besides(team, id)? == 0 {
            return Err(No::BadRequest("A team keeps at least one admin.".into()));
        }
        let mut db = self.db();
        let tx = db.transaction()?;
        tx.execute("DELETE FROM devices WHERE account = ?1", [id])?;
        tx.execute("DELETE FROM grants WHERE to_account = ?1", [id])?;
        tx.execute("DELETE FROM group_members WHERE account = ?1", [id])?;
        tx.execute("DELETE FROM chat_accounts WHERE account = ?1", [id])?;
        tx.execute("DELETE FROM runner_chat WHERE account = ?1", [id])?;
        tx.execute("DELETE FROM accounts WHERE id = ?1", [id])?;
        tx.commit()?;
        Ok(())
    }

    /// Makes someone an admin or a member (admins). A team keeps at least one admin.
    pub fn set_role(&self, team: &str, token: &str, id: &str, role: &str) -> Res<()> {
        role_ok(role)?;
        self.admin(team, token)?;
        if role == MEMBER && self.admins_besides(team, id)? == 0 {
            return Err(No::BadRequest("A team keeps at least one admin.".into()));
        }
        let n = self.db().execute("UPDATE accounts SET role = ?3 WHERE id = ?1 AND team = ?2", params![id, team, role])?;
        if n == 0 { Err(No::Missing("That person isn't in this team.".into())) } else { Ok(()) }
    }

    /// The asking person's signed-in devices.
    pub fn devices(&self, team: &str, token: &str) -> Res<Vec<Device>> {
        let w = self.team_who(team, token, now_secs())?;
        let db = self.db();
        let mut q = db.prepare("SELECT id, name, made, seen FROM devices WHERE account = ?1 ORDER BY made")?;
        let rows = q.query_map([&w.account], |r| {
            let id: String = r.get(0)?;
            Ok(Device { this: id == w.device, id, name: r.get(1)?, made: r.get::<_, i64>(2)? as u64, seen: r.get::<_, i64>(3)? as u64 })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    /// Signs out one of the asking person's devices (`me`: this one).
    pub fn sign_out(&self, team: &str, token: &str, device: &str) -> Res<()> {
        let w = self.team_who(team, token, now_secs())?;
        let id = if device == "me" { w.device.as_str() } else { device };
        let n = self.db().execute("DELETE FROM devices WHERE id = ?1 AND account = ?2", params![id, w.account])?;
        if n == 0 { Err(No::Missing("That device isn't signed in.".into())) } else { Ok(()) }
    }

    /// Keeps the asking person's public key for shared folders (64 hex digits).
    pub fn set_key(&self, team: &str, token: &str, public: &str) -> Res<()> {
        let w = self.team_who(team, token, now_secs())?;
        if unhex(public).is_none_or(|k| k.len() != 32) {
            return Err(No::BadRequest("That isn't a public key.".into()));
        }
        self.db().execute("UPDATE accounts SET public = ?2 WHERE id = ?1", params![w.account, public.to_lowercase()])?;
        Ok(())
    }

    /// Leaves a grant for someone in the team. The member must be in the space already (the owner added them), so a
    /// grant is only ever for a real membership, and goes when that membership does.
    pub fn grant(&self, team: &str, token: &str, g: &GrantBody, now: u64) -> Res<String> {
        let w = self.team_who(team, token, now)?;
        if g.sealed.is_empty() || g.sealed.len() > MAX_GRANT {
            return Err(No::BadRequest("That isn't a sealed grant.".into()));
        }
        let mut db = self.db();
        let tx = db.transaction()?;
        let to_team: Option<String> = tx.query_row("SELECT team FROM accounts WHERE id = ?1", [&g.to], |r| r.get(0)).optional()?;
        if to_team.as_deref() != Some(team) {
            return Err(No::Missing("That person isn't in this team.".into()));
        }
        let member: Option<String> = tx.query_row("SELECT id FROM members WHERE vault = ?1 AND id = ?2", params![g.space, g.member], |r| r.get(0)).optional()?;
        if member.is_none() {
            return Err(No::BadRequest("Add them to the folder first.".into()));
        }
        let n: i64 = tx.query_row("SELECT COUNT(*) FROM grants WHERE to_account = ?1", [&g.to], |r| r.get(0))?;
        if n >= GRANTS {
            return Err(No::TooBig(format!("{GRANTS} folders are shared with that person already.")));
        }
        let id = new_token().map_err(No::Broken)?[..32].to_string();
        tx.execute(
            "INSERT INTO grants (id, team, space, member, to_account, by_account, sealed, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![id, team, g.space, g.member, g.to, w.account, g.sealed, now as i64],
        )?;
        tx.commit()?;
        Ok(id)
    }

    /// The grants waiting for the asking person. They stay while the membership does, so each of the person's devices
    /// finds them; leaving the folder or being removed from it takes the grant away.
    pub fn grants(&self, team: &str, token: &str) -> Res<Vec<Grant>> {
        let w = self.team_who(team, token, now_secs())?;
        let db = self.db();
        let mut q = db.prepare("SELECT id, space, by_account, sealed, at FROM grants WHERE to_account = ?1 AND team = ?2 ORDER BY at")?;
        let rows = q.query_map(params![w.account, team], |r| Ok(Grant { id: r.get(0)?, space: r.get(1)?, by: r.get(2)?, sealed: r.get(3)?, at: r.get::<_, i64>(4)? as u64 }))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    /// The team's groups and their people, for anyone in the team.
    pub fn groups(&self, team: &str, token: &str) -> Res<Vec<Group>> {
        self.team_who(team, token, now_secs())?;
        let db = self.db();
        let mut q = db.prepare("SELECT id, name FROM groups WHERE team = ?1 ORDER BY name, id")?;
        let list: Vec<(String, String)> = q.query_map([team], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;
        let mut m = db.prepare("SELECT account FROM group_members WHERE grp = ?1 ORDER BY account")?;
        list.into_iter()
            .map(|(id, name)| {
                let members = m.query_map([&id], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
                Ok(Group { id, name, members })
            })
            .collect()
    }

    /// Makes a group (admins).
    pub fn make_group(&self, team: &str, token: &str, name: &str, now: u64) -> Res<String> {
        self.admin(team, token)?;
        if !label_ok(name) {
            return Err(No::BadRequest("Give the group a name of up to 80 characters.".into()));
        }
        let db = self.db();
        let n: i64 = db.query_row("SELECT COUNT(*) FROM groups WHERE team = ?1", [team], |r| r.get(0))?;
        if n >= GROUPS {
            return Err(No::TooBig(format!("This team has {GROUPS} groups.")));
        }
        let id = new_token().map_err(No::Broken)?[..32].to_string();
        db.execute("INSERT INTO groups (id, team, name, made) VALUES (?1, ?2, ?3, ?4)", params![id, team, name.trim(), now as i64])?;
        Ok(id)
    }

    fn group_in(&self, team: &str, id: &str) -> Res<()> {
        let t: Option<String> = self.db().query_row("SELECT team FROM groups WHERE id = ?1", [id], |r| r.get(0)).optional()?;
        if t.as_deref() == Some(team) { Ok(()) } else { Err(No::Missing("That group isn't in this team.".into())) }
    }

    /// Deletes a group (admins).
    pub fn delete_group(&self, team: &str, token: &str, id: &str) -> Res<()> {
        self.admin(team, token)?;
        self.group_in(team, id)?;
        let mut db = self.db();
        let tx = db.transaction()?;
        tx.execute("DELETE FROM group_members WHERE grp = ?1", [id])?;
        tx.execute("DELETE FROM groups WHERE id = ?1", [id])?;
        tx.commit()?;
        Ok(())
    }

    /// Puts someone in the team in a group, or takes them out (admins).
    pub fn set_in_group(&self, team: &str, token: &str, group: &str, person: &str, inside: bool) -> Res<()> {
        self.admin(team, token)?;
        self.group_in(team, group)?;
        let db = self.db();
        if inside {
            let t: Option<String> = db.query_row("SELECT team FROM accounts WHERE id = ?1", [person], |r| r.get(0)).optional()?;
            if t.as_deref() != Some(team) {
                return Err(No::Missing("That person isn't in this team.".into()));
            }
            db.execute("INSERT OR IGNORE INTO group_members (grp, account) VALUES (?1, ?2)", params![group, person])?;
        } else {
            db.execute("DELETE FROM group_members WHERE grp = ?1 AND account = ?2", params![group, person])?;
        }
        Ok(())
    }
}

/// The kinds of folder a whole team shares, one of each per team: `busy` is everyone's busy times (team calendars, K2).
const TEAM_SPACES: &[&str] = &["busy"];

impl Store {
    /// The shared folder a team keeps for `kind`, once an admin's computer has made it.
    pub fn team_space(&self, team: &str, token: &str, kind: &str) -> Res<Option<String>> {
        self.team_who(team, token, now_secs())?;
        if !TEAM_SPACES.contains(&kind) {
            return Err(No::Missing("No such team folder.".into()));
        }
        Ok(self.db().query_row("SELECT space FROM team_spaces WHERE team = ?1 AND kind = ?2", params![team, kind], |r| r.get(0)).optional()?)
    }

    /// Records the shared folder a team keeps for `kind` (admins).
    pub fn set_team_space(&self, team: &str, token: &str, kind: &str, space: &str) -> Res<()> {
        self.admin(team, token)?;
        if !TEAM_SPACES.contains(&kind) {
            return Err(No::Missing("No such team folder.".into()));
        }
        if !mobius_sync::key::is_id(space) {
            return Err(No::BadRequest("Not a shared folder.".into()));
        }
        self.db().execute("INSERT INTO team_spaces (team, kind, space) VALUES (?1, ?2, ?3) ON CONFLICT (team, kind) DO UPDATE SET space = ?3", params![team, kind, space])?;
        Ok(())
    }
}
