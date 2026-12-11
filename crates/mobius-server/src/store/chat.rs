//! Team chat (docs/design/mobius-team-chat.md, step C1): which Matrix account is whose, and each team's space. The
//! chat itself lives on the homeserver beside this server; this is only what lets the server make accounts for team
//! people and nobody else, and let through to the homeserver only the people still in a team.

use mobius_sync::chat::ChatAnswer;
use rusqlite::{OptionalExtension, params};

use super::{No, Res, Store, now_secs};

pub(super) const TABLES: &str = "
    CREATE TABLE IF NOT EXISTS chat_accounts (
        account TEXT PRIMARY KEY,
        team TEXT NOT NULL,
        user TEXT NOT NULL UNIQUE,
        made INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS runner_chat (
        account TEXT PRIMARY KEY,
        team TEXT NOT NULL,
        user TEXT NOT NULL UNIQUE,
        made INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS team_chat (
        team TEXT PRIMARY KEY,
        space TEXT NOT NULL
    ) WITHOUT ROWID;";

/// A Matrix room or user id as kept here: short, printable, with its sigil and a server part.
fn matrix_id_ok(id: &str, sigil: char) -> bool {
    id.len() <= 255 && id.starts_with(sigil) && id.contains(':') && !id.chars().any(|c| c.is_control() || c.is_whitespace())
}

impl Store {
    /// The team account behind a device token, and its chat account if it has one.
    pub fn chat_who(&self, team: &str, token: &str) -> Res<(String, Option<String>)> {
        let who = self.team_who(team, token, now_secs())?;
        let user = self.db().query_row("SELECT user FROM chat_accounts WHERE account = ?1", [&who.account], |r| r.get(0)).optional()?;
        Ok((who.account, user))
    }

    /// The team account behind a device token, and its runner's chat account if it has one (R2).
    pub fn runner_chat_who(&self, team: &str, token: &str) -> Res<(String, Option<String>)> {
        let who = self.team_who(team, token, now_secs())?;
        let user = self.db().query_row("SELECT user FROM runner_chat WHERE account = ?1", [&who.account], |r| r.get(0)).optional()?;
        Ok((who.account, user))
    }

    /// Records a person's runner's chat account once the homeserver has made it.
    pub fn set_runner_chat(&self, team: &str, account: &str, user: &str) -> Res<()> {
        if !matrix_id_ok(user, '@') {
            return Err(No::BadRequest("Not a chat account.".into()));
        }
        self.db().execute(
            "INSERT INTO runner_chat (account, team, user, made) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (account) DO UPDATE SET user = ?3",
            params![account, team, user, now_secs() as i64],
        )?;
        Ok(())
    }

    /// Records a person's chat account once the homeserver has made it.
    pub fn set_chat_account(&self, team: &str, account: &str, user: &str) -> Res<()> {
        if !matrix_id_ok(user, '@') {
            return Err(No::BadRequest("Not a chat account.".into()));
        }
        self.db().execute(
            "INSERT INTO chat_accounts (account, team, user, made) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (account) DO UPDATE SET user = ?3",
            params![account, team, user, now_secs() as i64],
        )?;
        Ok(())
    }

    /// The team's chat as a member sees it: its space and who is who.
    pub fn chat(&self, team: &str, token: &str) -> Res<ChatAnswer> {
        self.team_who(team, token, now_secs())?;
        let db = self.db();
        let space = db.query_row("SELECT space FROM team_chat WHERE team = ?1", [team], |r| r.get(0)).optional()?;
        let mut q = db.prepare("SELECT c.account, c.user FROM chat_accounts c JOIN accounts a ON a.id = c.account WHERE c.team = ?1")?;
        let people = q.query_map([team], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;
        Ok(ChatAnswer { space, people })
    }

    /// Records the team's Matrix space (admins).
    pub fn set_chat_space(&self, team: &str, token: &str, space: &str) -> Res<()> {
        self.admin(team, token)?;
        if !matrix_id_ok(space, '!') {
            return Err(No::BadRequest("Not a Matrix room.".into()));
        }
        self.db().execute("INSERT INTO team_chat (team, space) VALUES (?1, ?2) ON CONFLICT (team) DO UPDATE SET space = ?2", params![team, space])?;
        Ok(())
    }

    /// Whether a chat account belongs to someone still in a team here: only they are let through to the homeserver.
    pub fn chat_allowed(&self, user: &str) -> bool {
        self.db()
            .query_row(
                "SELECT 1 FROM chat_accounts c JOIN accounts a ON a.id = c.account WHERE c.user = ?1
                 UNION ALL SELECT 1 FROM runner_chat c JOIN accounts a ON a.id = c.account WHERE c.user = ?1",
                [user],
                |_| Ok(()),
            )
            .optional()
            .ok()
            .flatten()
            .is_some()
    }

    /// Whether a sign-in name (`p` and an account id) is a chat account of someone still in a team here.
    pub fn chat_name_allowed(&self, name: &str) -> bool {
        if name.is_empty() || !name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()) {
            return false;
        }
        self.db()
            .query_row(
                "SELECT 1 FROM chat_accounts c JOIN accounts a ON a.id = c.account WHERE c.user LIKE ?1
                 UNION ALL SELECT 1 FROM runner_chat c JOIN accounts a ON a.id = c.account WHERE c.user LIKE ?1",
                [format!("@{name}:%")],
                |_| Ok(()),
            )
            .optional()
            .ok()
            .flatten()
            .is_some()
    }

    /// Who is asking for a call pass: their account and name.
    pub fn call_who(&self, team: &str, token: &str) -> Res<(String, String)> {
        let who = self.team_who(team, token, now_secs())?;
        let name: String = self.db().query_row("SELECT name FROM accounts WHERE id = ?1", [&who.account], |r| r.get(0))?;
        Ok((who.account, name))
    }
}
