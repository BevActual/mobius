//! Mail, messages, calendar, contacts, tasks, passwords, and the drives and server they sync with.
use super::*;

impl Bridge {
    /// A tab the person is using (not Mobius) and the address it shows, for Passwords' fill.
    pub(super) fn password_tab(&self, tab: &str) -> Option<(String, String)> {
        let browser = self.browser.get()?;
        if browser.driver(tab).is_some() {
            return None;
        }
        browser.list().into_iter().find(|(id, ..)| id == tab).map(|(id, url, ..)| (id, url))
    }

    /// Whether the page a tab shows asks for a code, and the one its site has just emailed, when there is one. While a page
    /// asks, the mail is read again sooner than its usual five minutes.
    pub(super) fn code_for_page(&self, tab: &str) -> Value {
        let none = json!({ "asks": false });
        let Some((tab, url)) = self.password_tab(tab).filter(|(_, url)| crate::apps::passwords::password_fill::fillable(url)) else { return none };
        let Some(browser) = self.browser.get().filter(|_| self.mail.accounts().as_array().is_some_and(|a| !a.is_empty())) else { return none };
        if browser.eval(&tab, &crate::apps::mail::code_fill::asks_script()).ok().and_then(|v| v.as_bool()) != Some(true) {
            return none;
        }
        let host = crate::apps::passwords::password_import::host_of(&url);
        let found = self.mail.code_for(&host).or_else(|| {
            if !self.mail.sync_soon(10_000) {
                return None;
            }
            (self.emit)("mobius:mail-changed", json!({ "by": "another app" }));
            self.mail.code_for(&host)
        });
        match found {
            Some((id, code, from)) => json!({ "asks": true, "code": { "id": id, "code": code, "from": from } }),
            None => json!({ "asks": true }),
        }
    }

    /// Puts the code from message `id` into the page, if the page is still the site that sent it. Does not submit.
    pub(super) fn fill_code(&self, tab: &str, id: &str) -> Result<(), String> {
        let (tab, url) = self.password_tab(tab).filter(|(_, url)| crate::apps::passwords::password_fill::fillable(url)).ok_or("that tab cannot be filled")?;
        let host = crate::apps::passwords::password_import::host_of(&url);
        let (_, code, _) = self.mail.code_for(&host).filter(|(found, ..)| found == id).ok_or("That code is no longer the newest one.")?;
        let browser = self.browser.get().ok_or("the Browser is not open")?;
        let done = browser.eval(&tab, &crate::apps::mail::code_fill::fill_script(&host, &code)).map_err(|_| "The page could not be filled.")?;
        if done.get("ok").and_then(Value::as_bool) != Some(true) {
            return Err(format!("Not filled: {}.", done.get("what").and_then(Value::as_str).unwrap_or("the page did not take it")));
        }
        self.mail.code_used(id);
        Ok(())
    }

    /// One secret of the open vault, for the shell to put on the clipboard without it passing through the window.
    pub fn password_secret(&self, id: &str, field: &str) -> Result<zeroize::Zeroizing<String>, String> {
        self.passwords.secret(id, field)
    }

    /// Passwords: the vaults, the open one's entries (never their passwords), and changes to them. A password is
    /// only given out by `reveal`, when the person asks to see it.
    pub(super) fn passwords_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let number = |i: usize| args.get(i).and_then(Value::as_u64).ok_or_else(|| "which vault?".to_owned());
        let p = &self.passwords;
        let result = match method {
            "vaults" => Ok(p.vaults()),
            // With a key file (third argument true): the person says where the new key file goes (a USB stick, say).
            "create" => match (text(0), text(1), args.get(2).and_then(Value::as_bool) == Some(true)) {
                (Some(name), Some(password), false) => p.create(name, password, None),
                (Some(name), Some(password), true) => match std::env::var_os("MOBIUS_TEST_PASSWORDS_KEYFILE_SAVE").map(PathBuf::from).or_else(|| self.dialogs.get().and_then(|d| d.save_key_file(name))) {
                    Some(at) => p.create(name, password, Some(&at)),
                    None => Ok(json!({ "ok": false, "cancelled": true })),
                },
                _ => Err("a name and a main password are needed".to_owned()),
            },
            // The key file a vault opens with, from the person's own pick; or none.
            "chooseKeyFile" => number(0).and_then(|i| match std::env::var_os("MOBIUS_TEST_PASSWORDS_KEYFILE").map(PathBuf::from).or_else(|| self.dialogs.get().and_then(|d| d.pick_key_file())) {
                Some(path) => p.set_key_file(i as usize, Some(&path)),
                None => Ok(json!({ "ok": false, "cancelled": true })),
            }),
            "forgetKeyFile" => number(0).and_then(|i| p.set_key_file(i as usize, None)),
            // Into the workspace's synced folder, so the person's Mobius server carries it to their other computers.
            "syncVault" => number(0).and_then(|i| p.sync_vault(i as usize)),
            // A vault made elsewhere is only added from the person's own pick (the end-to-end tests name theirs).
            "addVault" => match std::env::var_os("MOBIUS_TEST_PASSWORDS_FILE").map(PathBuf::from).or_else(|| self.dialogs.get().and_then(|d| d.pick_vault())) {
                Some(path) => p.add_existing(&path),
                None => Ok(json!({ "ok": false, "cancelled": true })),
            },
            // A list from another password manager is read here from the person's own pick, never sent by the window.
            "importRead" => match std::env::var_os("MOBIUS_TEST_PASSWORDS_CSV").map(PathBuf::from).or_else(|| self.dialogs.get().and_then(|d| d.pick_password_list())) {
                Some(path) => p.import_read(&path),
                None => Ok(json!({ "ok": false, "cancelled": true })),
            },
            // The Browser's key button: the entries for the page a tab shows, and filling one in. Never on a tab Mobius
            // is using; the host checks the site, and the page script checks it again where it runs.
            "forPage" => Ok(match text(0).and_then(|tab| self.password_tab(tab)) {
                Some((_, url)) => json!({ "ok": true, "entries": p.for_page(&url) }),
                None => json!({ "ok": true, "entries": [] }),
            }),
            "fill" => match (text(0).and_then(|tab| self.password_tab(tab)), text(1)) {
                (Some((tab, url)), Some(id)) => p.fill_script_for(id, &url).and_then(|script| {
                    let browser = self.browser.get().ok_or_else(|| "the Browser is not open".to_owned())?;
                    let done = browser.eval(&tab, &script).map_err(|_| "the page could not be filled".to_owned())?;
                    match (done.get("ok").and_then(Value::as_bool), done.get("what").and_then(Value::as_str)) {
                        (Some(true), Some(what)) => Ok(json!({ "ok": true, "filled": what })),
                        (_, Some(what)) if what != "none" => Err(format!("Not filled: {what}.")),
                        _ => Err("There is no sign-in form on this page to fill.".to_owned()),
                    }
                }),
                _ => Err("that tab cannot be filled".to_owned()),
            },
            "importApply" => p.import_apply(),
            "importCancel" => Ok(p.import_cancel()),
            "removeList" => p.remove_list(),
            "forget" => number(0).and_then(|i| p.forget(i as usize)),
            "unlock" => match (number(0), text(1)) {
                (Ok(i), Some(password)) => p.unlock(i as usize, password),
                _ => Err("a vault and its main password are needed".to_owned()),
            },
            "lock" => {
                let v = p.lock();
                (self.emit)("mobius:passwords-locked", json!({ "by": "person" }));
                Ok(v)
            }
            "list" => p.list(),
            "reveal" => text(0).ok_or_else(|| "which entry?".to_owned()).and_then(|id| p.secret(id, "password")).map(|s| json!({ "password": s.as_str() })),
            "otp" => text(0).ok_or_else(|| "which entry?".to_owned()).and_then(|id| p.otp(id)),
            "history" => text(0).ok_or_else(|| "which entry?".to_owned()).and_then(|id| p.history(id)),
            "revealOld" => match (text(0), args.get(1).and_then(Value::as_u64)) {
                (Some(id), Some(n)) => p.secret(id, &format!("history:{n}")).map(|s| json!({ "password": s.as_str() })),
                _ => Err("which entry and version?".to_owned()),
            },
            "save" => args.first().filter(|v| v.is_object()).ok_or_else(|| "an entry is needed".to_owned()).and_then(|e| p.save_entry(e)),
            "remove" => text(0).ok_or_else(|| "which entry?".to_owned()).and_then(|id| p.remove(id)),
            "bin" => p.bin(),
            "restore" => text(0).ok_or_else(|| "which entry?".to_owned()).and_then(|id| p.restore(id)),
            "emptyBin" => p.empty_bin(),
            // The security check. Breaches only when the person asks: k-anonymity range lookups, no password leaves.
            "check" => if args.first().and_then(Value::as_bool) == Some(true) {
                let mut fetch = crate::apps::passwords::password_check::fetch_range;
                p.check(Some(&mut fetch))
            } else {
                p.check(None)
            },
            "addGroup" => text(0).ok_or_else(|| "a group needs a name".to_owned()).and_then(|name| p.add_group(name, text(1))),
            "setLockMinutes" => number(0).and_then(|m| p.set_lock_minutes(m)),
            "showFile" => number(0).and_then(|i| p.file_of(i as usize).ok_or_else(|| "that vault is not on the list".to_owned())).map(|path| {
                if let Some(d) = self.dialogs.get() {
                    d.show_path(&path);
                }
                json!({ "ok": true })
            }),
            _ => Err(format!("passwords has no {method}")),
        };
        if matches!(method, "unlock" | "create") && result.as_ref().is_ok_and(|v| v.get("open").is_some_and(|o| !o.is_null())) {
            (self.emit)("mobius:passwords-opened", json!({}));
        }
        result.unwrap_or_else(|message| json!({ "ok": false, "message": message, "locked": message == crate::apps::passwords::passwords::LOCKED }))
    }

    /// Sync with a Mobius server: the status, turning it on (a new vault, or this computer joining with the recovery
    /// key), the recovery key, Pause, Sync now and turning it off; and shared folders (share, invite, join from a
    /// link, who's in it, remove, leave or stop sharing; a shared file's versions and a shared folder's activity).
    pub(super) fn server_sync_call(&self, method: &str, args: &[Value]) -> Value {
        // What this computer is called in a person's lists of computers.
        let device_name = crate::apps::browser::browser_sync::device_name;
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let s = &self.server_sync;
        let result = match method {
            "status" => Ok(s.status()),
            // The job list (docs/design/mobius-job-runner.md): jobs for the person's runner, and its answers.
            "jobs" => s.jobs(),
            "addJob" => match text(0) {
                Some(ask) => s.add_job(ask, text(1), &device_name()),
                None => Err("Say what the job is.".to_owned()),
            },
            "keepJob" => text(0).ok_or_else(|| "a job is needed".to_owned()).and_then(|id| s.keep_job(id)),
            "discardJob" => text(0).ok_or_else(|| "a job is needed".to_owned()).and_then(|id| s.discard_job(id)),
            "setUp" => match text(0) {
                Some(address) => s.set_up(address, text(1), text(2)),
                None => Err("Type the server's address.".to_owned()),
            },
            // One switch (docs/design/one-switch.md).
            "keepInStep" => s.keep_in_step(&device_name()),
            "findComputer" => s.find_computer(text(0).unwrap_or("")),
            "joinComputer" => s.join_computer(text(0).unwrap_or(""), &device_name()),
            "computerCode" => s.computer_code(),
            "cancelComputerCode" => s.cancel_computer_code(),
            "removeComputer" => s.remove_computer(text(0).unwrap_or("")),
            "recoveryKey" => s.recovery_key(),
            "pairCode" => s.pair_code(),
            "pause" => s.pause(args.first().and_then(Value::as_bool).unwrap_or(true)),
            "syncNow" => s.sync_now(),
            "turnOff" => s.turn_off(),
            "shares" => s.shares(),
            "shareFolder" => s.share_folder(text(0).unwrap_or("")),
            "invite" => s.invite(text(0).unwrap_or(""), text(1).unwrap_or("edit"), text(2).unwrap_or(""), text(3).unwrap_or("")),
            "nameMember" => s.name_member(text(0).unwrap_or(""), text(1).unwrap_or(""), text(2).unwrap_or("")),
            "accept" => s.accept(text(0).unwrap_or(""), text(1).unwrap_or("")),
            "members" => s.members(text(0).unwrap_or("")),
            "removeMember" => s.remove_member(text(0).unwrap_or(""), text(1).unwrap_or("")),
            "changeKey" => s.change_key(text(0).unwrap_or("")),
            "team" => s.team(),
            "makeTeam" => s.make_team(text(0).unwrap_or(""), text(1), text(2).unwrap_or(""), text(3).unwrap_or(""), text(4).unwrap_or(""), text(5).unwrap_or(""), &device_name()),
            "joinTeam" => s.join_team(text(0).unwrap_or(""), text(1).unwrap_or(""), text(2).unwrap_or(""), text(3).unwrap_or(""), &device_name()),
            "signInTeam" => s.sign_in_team(text(0).unwrap_or(""), text(1).unwrap_or(""), text(2).unwrap_or(""), &device_name()),
            "teamInvite" => s.team_invite(text(0).unwrap_or("member")),
            "teamPeople" => s.team_people(),
            "teamRemove" => s.team_remove(text(0).unwrap_or("")),
            "teamRole" => s.team_set_role(text(0).unwrap_or(""), text(1).unwrap_or("")),
            "teamSignOut" => s.team_sign_out(),
            "teamShare" => s.team_share(text(0).unwrap_or(""), text(1).unwrap_or(""), text(2).unwrap_or("edit")),
            "teamGroups" => s.team_groups(),
            "teamMakeGroup" => s.team_make_group(text(0).unwrap_or("")),
            "teamDeleteGroup" => s.team_delete_group(text(0).unwrap_or("")),
            "teamGroupSet" => s.team_group_set(text(0).unwrap_or(""), text(1).unwrap_or(""), args.get(2).and_then(Value::as_bool).unwrap_or(false)),
            "teamShareGroup" => s.team_share_group(text(0).unwrap_or(""), text(1).unwrap_or(""), text(2)),
            "leave" => s.leave(text(0).unwrap_or("")),
            "versions" => s.versions(text(0).unwrap_or("")),
            "version" => s.version(text(0).unwrap_or(""), args.get(1).and_then(Value::as_u64).unwrap_or(0)),
            "restoreVersion" => s.restore_version(text(0).unwrap_or(""), args.get(1).and_then(Value::as_u64).unwrap_or(0)),
            "activity" => s.activity(text(0).unwrap_or(""), args.get(1).and_then(Value::as_u64).unwrap_or(0)),
            "present" => s.present(
                text(0).unwrap_or(""),
                args.get(1).and_then(Value::as_u64).unwrap_or(0).min(u64::from(u32::MAX)) as u32,
                args.get(2).and_then(Value::as_u64).unwrap_or(0).min(u64::from(u32::MAX)) as u32,
                text(3).unwrap_or(""),
            ),
            _ => Err(format!("serverSync has no {method}")),
        };
        result.unwrap_or_else(|message| json!({ "ok": false, "message": message }))
    }

    /// The Tasks app. Every answer is the list asked for or `{ ok: false, message }`; a change to a task that moved or
    /// changed meanwhile also says `conflict: true`, so the window reloads instead of changing the wrong task.
    /// The address book, for Mail and Calendar: names as you address someone, and a person card from a sender.
    pub(super) fn contacts_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let contacts = &self.contacts;
        let one = |r: Result<mobius_workspace::contacts::Contact, String>| r.map(|c| c.to_json());
        let result: Result<Value, String> = match method {
            "books" => Ok(json!(contacts.books())),
            "list" => Ok(Value::Array(contacts.all(text(0).filter(|b| !b.is_empty())).iter().map(mobius_workspace::contacts::Contact::to_json).collect())),
            "get" => match (text(0), text(1)) {
                (Some(book), Some(id)) => one(contacts.get(book, id)),
                _ => Err("a book and an id are needed".into()),
            },
            "search" => {
                let limit = args.get(1).and_then(Value::as_u64).map_or(20, |n| usize::try_from(n).unwrap_or(200));
                Ok(Value::Array(contacts.search(text(0).unwrap_or(""), limit).iter().map(mobius_workspace::contacts::Contact::to_json).collect()))
            }
            "byEmail" => Ok(text(0).and_then(|e| contacts.by_email(e)).map_or(Value::Null, |c| c.to_json())),
            "save" => match args.get(2).map(mobius_workspace::contacts::Draft::from_json) {
                Some(Ok(draft)) => one(contacts.save(text(0).unwrap_or(""), text(1).filter(|i| !i.is_empty()), &draft, text(3))),
                Some(Err(e)) => Err(e),
                None => Err("the contact's fields are needed".into()),
            },
            "remove" => match (text(0), text(1)) {
                (Some(book), Some(id)) => contacts.remove(book, id, text(2)),
                _ => Err("a book and an id are needed".into()),
            },
            "restore" => match (text(0), text(1), text(2)) {
                (Some(book), Some(id), Some(card)) => one(contacts.restore(book, id, card)),
                _ => Err("a book, an id and the card are needed".into()),
            },
            // The card's text and version, kept by the window so Undo can put a change back.
            "card" => match (text(0), text(1)) {
                (Some(book), Some(id)) => contacts.card(book, id).map(|(card, version)| json!({ "text": card, "version": version })),
                _ => Err("a book and an id are needed".into()),
            },
            "replace" => match (text(0), text(1), text(2)) {
                (Some(book), Some(id), Some(card)) => one(contacts.replace(book, id, card, text(3))),
                _ => Err("a book, an id and the card are needed".into()),
            },
            "addBook" => text(0).ok_or_else(|| "a name is needed".to_owned()).and_then(|n| contacts.add_book(n)).map(|n| json!({ "book": n })),
            "move" => match (text(0), text(1), text(2)) {
                (Some(book), Some(id), Some(to)) => one(contacts.move_to(book, id, to, text(3))),
                _ => Err("a book, an id and where to are needed".into()),
            },
            "importCards" => match text(1) {
                Some(card_text) if card_text.len() <= 50 * 1024 * 1024 => contacts.import(text(0).unwrap_or(""), card_text),
                Some(_) => Err("That file is too big.".into()),
                None => Err("the file's text is needed".into()),
            },
            // Everyone chosen, as one .vcf in the workspace's Exports, as other apps' exports go.
            "exportCards" => {
                let which: Vec<(String, String)> = args.get(1).and_then(Value::as_array).map(|l| l.iter().filter_map(|p| Some((p.get(0)?.as_str()?.to_owned(), p.get(1)?.as_str()?.to_owned()))).collect()).unwrap_or_default();
                if which.is_empty() {
                    Err("nobody to export".into())
                } else {
                    contacts.export(&which).and_then(|body| save_export(&self.data_dir.join("workspace"), text(0).unwrap_or("Contacts"), "vcf", body.as_bytes())).map(|path| json!({ "path": path, "count": which.len() }))
                }
            }
            "accounts" => Ok(self.contact_accounts.list()),
            // Signs in, finds the account's address books, and syncs each with its own folder under contacts/.
            "connect" => {
                let a = args.first().cloned().unwrap_or(Value::Null);
                let field = |k: &str| a.get(k).and_then(Value::as_str).unwrap_or("");
                let taken: Vec<String> = contacts.books().into_iter().filter(|b| b != mobius_workspace::contacts::DEFAULT_BOOK || !contacts.all(Some(b)).is_empty()).collect();
                self.contact_accounts.connect(field("name"), field("server"), field("username"), field("password"), &taken).and_then(|account| {
                    for (i, book) in account.books.iter().enumerate() {
                        let drive = crate::apps::contacts::contact_accounts::drive_id(&account.id, i);
                        if let Err(e) = self.syncs.add(&format!("{}/{}", mobius_workspace::contacts::FOLDER, book.folder), &drive, "") {
                            for d in self.contact_accounts.remove(&account.id).unwrap_or_default() {
                                self.syncs.remove_drive(&d);
                            }
                            return Err(e);
                        }
                    }
                    Ok(json!({ "id": account.id, "name": account.name, "books": account.books.iter().map(|b| b.folder.clone()).collect::<Vec<_>>() }))
                })
            }
            // Stops syncing the account's books and forgets it. The cards here stay.
            "removeAccount" => text(0).ok_or_else(|| "an account is needed".to_owned()).and_then(|id| self.contact_accounts.remove(id)).map(|drives| {
                for d in drives {
                    self.syncs.remove_drive(&d);
                }
                json!({ "ok": true })
            }),
            _ => Err(format!("unknown contacts call {method}")),
        };
        if result.is_ok() && matches!(method, "save" | "remove" | "restore" | "replace" | "addBook" | "move" | "importCards") {
            (self.emit)("mobius:contacts-changed", json!({ "book": text(0).filter(|b| !b.is_empty()).unwrap_or(mobius_workspace::contacts::DEFAULT_BOOK), "by": "person" }));
        }
        match result {
            Ok(v) => v,
            Err(message) => json!({ "ok": false, "conflict": message == "changed elsewhere", "message": message }),
        }
    }

    pub(super) fn tasks_call(&self, tasks: &mobius_workspace::tasks::Tasks, method: &str, args: &[Value]) -> Value {
        use mobius_workspace::tasks::Change;
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let line = |i: usize| args.get(i).and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok());
        let result = match method {
            "lists" => tasks.lists(),
            "read" => text(0).ok_or_else(|| "a list is needed".to_owned()).and_then(|l| tasks.read(l)),
            "createList" => text(0).ok_or_else(|| "a name is needed".to_owned()).and_then(|n| tasks.create_list(n)),
            "add" => match (text(0), text(1)) {
                (Some(list), Some(words)) => {
                    // Options: a flag, and the task it goes under ({ line, expect }).
                    let opts = args.get(3);
                    let flagged = opts.and_then(|o| o.get("flagged")).and_then(Value::as_bool).unwrap_or(false);
                    let under = opts.and_then(|o| o.get("under")).and_then(|u| {
                        let at = u.get("line").and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok())?;
                        Some((at, u.get("expect").and_then(Value::as_str)?))
                    });
                    // A time on the due date and a repeat ride with the options too.
                    let opt = |k: &str| opts.and_then(|o| o.get(k)).and_then(Value::as_str).filter(|v| !v.is_empty());
                    // What it was made from ({ kind, id, title }).
                    let from = match opts.and_then(|o| o.get("from")).filter(|f| !f.is_null()).map(mobius_workspace::tasks::From::sent).transpose() {
                        Ok(from) => from,
                        Err(message) => return json!({ "ok": false, "message": message }),
                    };
                    let when = mobius_workspace::tasks::When { due: text(2).filter(|d| !d.is_empty()), time: opt("time"), repeat: opt("repeat"), start: opt("when"), after: &[], from: from.as_ref() };
                    // Or the heading whose section it goes at the end of ({ line, expect }).
                    let heading = opts.and_then(|o| o.get("heading")).and_then(|h| {
                        let at = h.get("line").and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok())?;
                        Some((at, h.get("expect").and_then(Value::as_str)?))
                    });
                    match heading {
                        Some(h) if under.is_none() => tasks.add_in_section(list, words, when, flagged, h),
                        _ => tasks.add_task(list, words, when, flagged, under),
                    }
                }
                _ => Err("a list and some words are needed".to_owned()),
            },
            "update" => match (text(0), line(1), text(2), args.get(3).and_then(Value::as_object)) {
                (Some(list), Some(at), Some(expect), Some(change)) => {
                    let due = match change.get("due") {
                        None => None,
                        Some(Value::Null) => Some(None),
                        Some(Value::String(d)) if d.is_empty() => Some(None),
                        Some(Value::String(d)) => Some(Some(d.clone())),
                        Some(_) => return json!({ "ok": false, "message": "a due date is written YYYY-MM-DD" }),
                    };
                    // Tasks: a time on the due date and a repeat, cleared the same way as the date.
                    let cleared = |k: &str| match change.get(k) {
                        None => Ok(None),
                        Some(Value::Null) => Ok(Some(None)),
                        Some(Value::String(v)) => Ok(Some((!v.is_empty()).then(|| v.clone()))),
                        Some(_) => Err(()),
                    };
                    let (Ok(time), Ok(repeat), Ok(start)) = (cleared("time"), cleared("repeat"), cleared("when")) else {
                        return json!({ "ok": false, "message": "a time is written HH:MM and a repeat is a word" });
                    };
                    let from = match change.get("from") {
                        None => None,
                        Some(Value::Null) => Some(None),
                        Some(f) => match mobius_workspace::tasks::From::sent(f) {
                            Ok(from) => Some(Some(from)),
                            Err(message) => return json!({ "ok": false, "message": message }),
                        },
                    };
                    let change = Change {
                        from,
                        text: change.get("text").and_then(Value::as_str).map(str::to_owned),
                        done: change.get("done").and_then(Value::as_bool),
                        due,
                        time,
                        repeat,
                        flagged: change.get("flagged").and_then(Value::as_bool),
                        notes: change.get("notes").and_then(Value::as_str).map(str::to_owned),
                        start,
                        // The words of every task it waits for, in place of the ones before.
                        after: change.get("after").and_then(Value::as_array).map(|a| a.iter().filter_map(|w| w.as_str().map(str::to_owned)).collect()),
                    };
                    tasks.update(list, at, expect, change)
                }
                _ => Err("that cannot be changed".to_owned()),
            },
            "remove" => match (text(0), line(1), text(2)) {
                (Some(list), Some(at), Some(expect)) => tasks.remove(list, at, expect),
                _ => Err("that cannot be removed".to_owned()),
            },
            "clearDone" => text(0).ok_or_else(|| "a list is needed".to_owned()).and_then(|l| tasks.clear_done(l)),
            "restore" => match (text(0), line(1), text(2)) {
                (Some(list), Some(at), Some(block)) => tasks.restore(list, at, block),
                _ => Err("that cannot be put back".to_owned()),
            },
            "move" => match (text(0), line(1), text(2), text(3)) {
                (Some(list), Some(at), Some(expect), Some(to)) => {
                    let before = args.get(4).and_then(|b| Some((b.get("line").and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok())?, b.get("expect").and_then(Value::as_str)?)));
                    tasks.move_task(list, at, expect, to, before)
                }
                _ => Err("that cannot be moved".to_owned()),
            },
            // Headings in a list (`## Packing`): each one's tasks are its section.
            "addHeading" => match (text(0), text(1)) {
                (Some(list), Some(words)) => tasks.add_heading(list, words),
                _ => Err("a list and some words are needed".to_owned()),
            },
            "renameHeading" => match (text(0), line(1), text(2), text(3)) {
                (Some(list), Some(at), Some(expect), Some(to)) => tasks.rename_heading(list, at, expect, to),
                _ => Err("that heading cannot be renamed".to_owned()),
            },
            "removeHeading" => match (text(0), line(1), text(2)) {
                (Some(list), Some(at), Some(expect)) => tasks.remove_heading(list, at, expect),
                _ => Err("that heading cannot be removed".to_owned()),
            },
            "moveInto" => match (text(0), line(1), text(2)) {
                (Some(list), Some(at), Some(expect)) => {
                    let heading = args.get(3).and_then(|b| Some((b.get("line").and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok())?, b.get("expect").and_then(Value::as_str)?)));
                    tasks.move_into(list, at, expect, heading)
                }
                _ => Err("that cannot be moved".to_owned()),
            },
            "renameList" => match (text(0), text(1)) {
                (Some(list), Some(to)) => tasks.rename_list(list, to),
                _ => Err("a list and a name are needed".to_owned()),
            },
            "deleteList" => text(0).ok_or_else(|| "a list is needed".to_owned()).and_then(|l| tasks.delete_list(l)),
            "restoreList" => match (text(0), text(1)) {
                (Some(list), Some(content)) => tasks.restore_list(list, content),
                _ => Err("that list cannot be put back".to_owned()),
            },
            _ => return json!({ "ok": false, "message": "unknown" }),
        };
        match result {
            Ok(value) => {
                if method != "lists" && method != "read" {
                    // A move or a rename touches two lists: the window reads them all again.
                    let both = matches!(method, "move" | "renameList" | "deleteList" | "restoreList");
                    let list = if both { Value::Null } else { value.get("list").or_else(|| value.get("name")).cloned().unwrap_or(Value::Null) };
                    (self.emit)("mobius:tasks-changed", json!({ "list": list, "by": "person" }));
                }
                value
            }
            Err(message) => json!({ "ok": false, "conflict": message == "changed elsewhere", "message": message }),
        }
    }

    /// Shows the calendars the accounts have now, and tells the window.
    pub(super) fn refresh_mirrors(&self) {
        self.calendar.set_mirrors(self.calendar_accounts.mirrors(&self.calendar.local_calendars()));
        (self.emit)("mobius:calendar-changed", json!({ "calendar": null, "by": "another app" }));
        self.tasks.set_mirrors(self.calendar_accounts.task_mirrors(&self.tasks.local_lists()));
        (self.emit)("mobius:tasks-changed", json!({ "list": null, "by": "another app" }));
    }

    /// The Mail app. Every answer is what was asked for or `{ ok: false, message }`. Sending is here, for the person's
    /// Send button; the agent has no tool for it.
    pub(super) fn mail_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let m = &self.mail;
        let result = match method {
            "accounts" => Ok(m.accounts()),
            // Enough that someone written to once is still among them (an address field looks here as you type).
            "correspondents" => Ok(m.correspondents(2000)),
            "connect" => {
                let a = args.first().cloned().unwrap_or(Value::Null);
                let s = |k: &str| a.get(k).and_then(Value::as_str).unwrap_or("").to_owned();
                let port = |k: &str| a.get(k).and_then(Value::as_u64).and_then(|p| u16::try_from(p).ok());
                let (ih, sh) = (s("imapHost"), s("smtpHost"));
                let imap = port("imapPort").filter(|_| !ih.is_empty()).map(|p| (ih.as_str(), p));
                let smtp = port("smtpPort").filter(|_| !sh.is_empty()).map(|p| (sh.as_str(), p));
                m.connect(&s("preset"), &s("email"), &s("password"), imap, smtp)
            }
            "removeAccount" => text(0).ok_or_else(|| "an account is needed".to_owned()).and_then(|id| m.remove(id)),
            // The away reply, kept and sent by the account's own mail server (ManageSieve); Mobius sends nothing.
            "away" => text(0).ok_or_else(|| "an account is needed".to_owned()).and_then(|id| m.away(id)),
            "setAway" => match (text(0), args.get(1).cloned().map(serde_json::from_value::<crate::apps::mail::sieve::Away>)) {
                (Some(id), Some(Ok(away))) => m.set_away(id, away),
                _ => Err("an account and an away reply are needed".to_owned()),
            },
            "sync" => {
                m.sync(text(0));
                self.run_mail_triggers();
                Ok(m.accounts())
            }
            "list" => Ok(m.list(text(0).unwrap_or("inbox"), text(1).unwrap_or("all"), text(2).unwrap_or(""), crate::apps::mail::store::LIST_MOST)),
            // What is not kept here, asked for from its server (older.rs). Only reads there.
            "older" => {
                let ask = args.first().unwrap_or(&Value::Null);
                let s = |k: &str| ask.get(k).and_then(Value::as_str);
                m.older(&crate::apps::mail::older::Asked { mailbox: s("box").unwrap_or("all"), query: s("query").unwrap_or(""), account: s("account"), from: s("from") })
            }
            "counts" => Ok(m.counts()),
            "read" => text(0).ok_or_else(|| "a message is needed".to_owned()).and_then(|id| m.read(id, true)),
            // An attachment, saved in the person's Downloads folder (the tests' own folder under MOBIUS_TEST, as the shell does).
            // An attachment saved where the Browser saves, and in its list of downloads; or handed to the window, to be
            // looked at or opened in its app.
            "saveAttachment" | "attachment" => match (text(0), args.get(1).and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok())) {
                (Some(id), Some(index)) => m.attachment(id, index).and_then(|(name, bytes)| {
                    use base64::Engine;
                    if method == "saveAttachment" { self.save_download(&name, &bytes) } else { Ok(json!({ "ok": true, "name": name, "base64": base64::engine::general_purpose::STANDARD.encode(&bytes) })) }
                }),
                _ => Err("a message and an attachment are needed".to_owned()),
            },
            "flag" => match (text(0), text(1), args.get(2).and_then(Value::as_bool)) {
                (Some(id), Some(which), Some(on)) => m.flag(id, which, on),
                _ => Err("that cannot be done".to_owned()),
            },
            "sort" => match (text(0), text(1)) {
                (Some(id), Some(c)) => m.sort(id, c),
                _ => Err("that cannot be done".to_owned()),
            },
            "drafts" => Ok(m.drafts()),
            "saveDraft" => m.save_draft(args.first().unwrap_or(&Value::Null), "you"),
            "deleteDraft" => text(0).ok_or_else(|| "a draft is needed".to_owned()).and_then(|id| m.delete_draft(id)),
            // A file the person picked or dropped on their draft, as base64 (the 25 MB cap is checked in the store).
            "attach" => match (text(0), text(1), text(2)) {
                (Some(id), Some(name), Some(data)) if data.len() <= 36 * 1024 * 1024 => {
                    use base64::Engine;
                    base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "That file could not be read.".to_owned()).and_then(|bytes| m.attach(id, name, &bytes))
                }
                (Some(_), Some(_), Some(_)) => Err("That's more than 25 MB, more than most mail servers take. Share a link to it instead.".to_owned()),
                _ => Err("a draft and a file are needed".to_owned()),
            },
            // A document, workbook, deck or photo Mobius made a file of to send (Share, Email): the file goes from where it was made to
            // the draft. Only one made this minute, and only from the two folders they are made in.
            "attachMade" => match (text(0), text(1), text(2)) {
                (Some(id), Some(file), Some(title)) => made_file(&self.data_dir.join("workspace"), file).and_then(|(path, ext)| {
                    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
                    // What the file system does not take in a name becomes a dash, as when it is exported.
                    let name: String = title.chars().map(|c| if matches!(c, '/' | '\\' | ':') { '-' } else { c }).take(120).collect();
                    let draft = m.attach(id, &format!("{}.{ext}", if name.trim().is_empty() { "Untitled" } else { name.trim() }), &bytes)?;
                    std::fs::remove_file(&path).ok();
                    if file.starts_with("pdf/") {
                        (self.emit)("mobius:pdf-changed", json!({ "path": file.trim_start_matches("pdf/"), "by": "person" }));
                    }
                    Ok(draft)
                }),
                _ => Err("a draft and a file are needed".to_owned()),
            },
            // The person's own answer to an invitation (never the agent's): the organizer is told, and the event goes in
            // their calendar (taken out on Decline).
            "answerInvite" => match (text(0), text(1)) {
                (Some(id), Some(status)) => m.answer_invite(id, status).map(|(value, event, uid)| {
                    use mobius_workspace::calendar::{self as cal, DEFAULT_CALENDAR};
                    let mine = self.calendar.local_calendars();
                    let into = if mine.iter().any(|c| c == DEFAULT_CALENDAR) { DEFAULT_CALENDAR.to_owned() } else { mine.first().cloned().unwrap_or_else(|| DEFAULT_CALENDAR.to_owned()) };
                    match event {
                        Some(e) => {
                            if !mine.contains(&into) {
                                let _ = self.calendar.create(&into);
                            }
                            let _ = self.calendar.import(&into, &cal::write(&into, &[e], &[]));
                        }
                        None => {
                            for c in &mine {
                                let _ = self.calendar.remove(c, &uid);
                            }
                        }
                    }
                    (self.emit)("mobius:calendar-changed", json!({ "calendar": into, "by": "person" }));
                    value
                }),
                _ => Err("a message and an answer are needed".to_owned()),
            },
            // A long conversation's one-line summary, on the quick model, kept once made. None without a model.
            "summary" => {
                let ids: Vec<String> = args.first().and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect();
                match m.summary_ask(&ids) {
                    None => Ok(json!({ "summary": null })),
                    Some(Ok(done)) => Ok(json!({ "summary": done })),
                    Some(Err((key, system, prompt))) => {
                        let job = crate::assistant::ask_each::Job { conversation: "mail-summary".into(), system, asks: vec![crate::assistant::ask_each::Ask { id: "summary".into(), prompt }], max_tokens: Some(80), ..Default::default() };
                        let line = self.ask_each(&job, &mut |_, _| {}).ok().and_then(|a| a.into_iter().next()).and_then(|(_, r)| r.ok()).and_then(|t| crate::apps::mail::store::summary_line(&t));
                        if let Some(l) = &line {
                            m.keep_summary(&key, l);
                        }
                        Ok(json!({ "summary": line }))
                    }
                }
            }
            // The person's own Unsubscribe, after they confirmed it: never the agent's.
            "unsubscribe" => text(0).ok_or_else(|| "a message is needed".to_owned()).and_then(|id| m.unsubscribe(id)),
            "detach" => match (text(0), text(1)) {
                (Some(id), Some(name)) => m.detach(id, name),
                _ => Err("a draft and a file are needed".to_owned()),
            },
            "send" => text(0).ok_or_else(|| "a draft is needed".to_owned()).and_then(|id| m.send(id)).inspect(|sent| {
                // Sent shows it as soon as the account's server has it, without holding up the answer.
                if let Some(account) = sent["account"].as_str().map(str::to_owned) {
                    let (mail, emit) = (self.mail.clone(), self.emit.clone());
                    std::thread::spawn(move || {
                        mail.sync(Some(&account));
                        emit("mobius:mail-changed", json!({ "by": "person" }));
                    });
                }
            }),
            "plan" => Ok(m.plan()),
            "keepPlan" => m.keep_plan(args.first().unwrap_or(&Value::Null)).map(|kept| {
                // The plan's to-dos go to Tasks, in a list of their own.
                for todo in kept["todos"].as_array().into_iter().flatten().filter_map(Value::as_str) {
                    let _ = self.tasks.add(crate::apps::mail::store::TODO_LIST, todo, None);
                }
                (self.emit)("mobius:tasks-changed", json!({ "list": crate::apps::mail::store::TODO_LIST, "by": "person" }));
                kept
            }),
            "undoPlan" => m.undo_plan().map(|undone| {
                let list = crate::apps::mail::store::TODO_LIST;
                for todo in undone["todos"].as_array().into_iter().flatten().filter_map(Value::as_str) {
                    let line = self.tasks.read(list).ok().and_then(|l| l["tasks"].as_array().and_then(|t| t.iter().rev().find(|t| t["text"] == todo && t["done"] == false).and_then(|t| t["line"].as_u64())));
                    if let Some(line) = line.and_then(|n| usize::try_from(n).ok()) {
                        let _ = self.tasks.remove(list, line, todo);
                    }
                }
                (self.emit)("mobius:tasks-changed", json!({ "list": list, "by": "person" }));
                undone
            }),
            // The person's rules (mail/rules.rs): kept, changed, taken off, and run now on the inbox.
            "rules" => Ok(m.rules()),
            "saveRule" => m.save_rule(args.first().unwrap_or(&Value::Null)),
            "deleteRule" => text(0).ok_or_else(|| "a rule is needed".to_owned()).and_then(|id| m.delete_rule(id)),
            "applyRule" => text(0).ok_or_else(|| "a rule is needed".to_owned()).and_then(|id| m.apply_rule(id)),
            "archive" => match (text(0), args.get(1).and_then(Value::as_bool)) {
                (Some(id), Some(on)) => m.archive(id, on),
                _ => Err("that cannot be done".to_owned()),
            },
            // The person's own Delete (or put back), never the agent's.
            "trash" => match (text(0), args.get(1).and_then(Value::as_bool)) {
                (Some(id), Some(on)) => m.trash(id, on),
                _ => Err("that cannot be done".to_owned()),
            },
            "remind" => text(0).ok_or_else(|| "a message is needed".to_owned()).and_then(|id| m.remind(id, args.get(1).and_then(Value::as_i64))),
            "schedule" => text(0).ok_or_else(|| "a draft is needed".to_owned()).and_then(|id| m.schedule(id, args.get(1).and_then(Value::as_i64))),
            "suggestSend" => Ok(text(0).map_or(Value::Null, |id| m.suggest_send(id))),
            "followUp" => text(0).ok_or_else(|| "a message is needed".to_owned()).and_then(|id| m.follow_up(id, args.get(1).and_then(Value::as_i64))),
            "followUps" => Ok(m.follow_ups()),
            _ => return json!({ "ok": false, "message": "unknown" }),
        };
        match result {
            Ok(value) => {
                if !matches!(method, "accounts" | "list" | "older" | "counts" | "drafts" | "read" | "plan" | "suggestSend" | "followUps" | "saveAttachment" | "attachment" | "summary" | "correspondents")
                    // Saved while the person goes on writing: no list needs reading again at every pause.
                    && !(method == "saveDraft" && args.get(1).and_then(Value::as_bool) == Some(true))
                {
                    (self.emit)("mobius:mail-changed", json!({ "by": "person" }));
                }
                value
            }
            Err(message) => json!({ "ok": false, "message": message }),
        }
    }

    /// Drives: folders on the person's own servers, opened from Files. Every answer is what was asked for or
    /// `{ ok: false, message }`, with `conflict: true` when the file changed on the server since it was read. These
    /// are the person's own requests from the window; the agent's way in asks every time.
    pub(super) fn drives_call(&self, method: &str, args: &[Value]) -> Value {
        use base64::Engine;
        // The workspace says "that file is not there"; drives speak in sentences.
        let sentence = |e: &str| { let mut c = e.chars(); c.next().map(|f| format!("{}{}.", f.to_uppercase(), c.as_str())).unwrap_or_default() };
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let drives = &self.drives;
        let changed = |drive: &str, path: &str| (self.emit)("mobius:drives-changed", json!({ "drive": drive, "path": path, "by": "person" }));
        let result = match (method, text(0)) {
            ("list", _) => Ok(drives.list()),
            ("add", _) => {
                let field = |k: &str| args.first().and_then(|a| a.get(k)).and_then(Value::as_str).unwrap_or("");
                match field("kind") {
                    "s3" => drives.add_s3(field("name"), field("server"), field("bucket"), field("folder"), field("region"), field("username"), field("password")),
                    _ => drives.add(field("name"), field("server"), field("username"), field("password")),
                }
            }
            // Dropbox: a browser sign-in, then the drive is kept (docs/developers/drives.md, "Dropbox").
            ("dropboxStatus", _) => Ok(drives.dropbox_status()),
            ("dropboxCancel", _) => {
                drives.cancel_dropbox();
                Ok(json!({ "ok": true }))
            }
            ("addDropbox", _) => {
                let field = |k: &str| args.first().and_then(|a| a.get(k)).and_then(Value::as_str);
                let (emit, syncs) = (self.emit.clone(), Arc::clone(&self.syncs));
                let again = field("again").map(str::to_owned);
                drives.add_dropbox(field("name").unwrap_or(""), field("folder").unwrap_or(""), field("again"), Arc::new(move |kept: Result<Value, String>| match kept {
                    Ok(drive) => {
                        if let Some(id) = &again {
                            syncs.signed_in(id);
                        }
                        let id = drive.get("id").and_then(Value::as_str).unwrap_or("").to_owned();
                        emit("mobius:drive-sign-in", json!({ "kind": "dropbox", "ok": true, "drive": drive }));
                        emit("mobius:drives-changed", json!({ "drive": id, "path": "", "by": "person" }));
                    }
                    Err(message) => emit("mobius:drive-sign-in", json!({ "kind": "dropbox", "ok": false, "message": message })),
                }))
            }
            // OneDrive and SharePoint: a Microsoft sign-in, then the drive is kept, as Dropbox's.
            ("onedriveStatus", _) => Ok(drives.onedrive_status()),
            ("onedriveCancel", _) => {
                drives.cancel_onedrive();
                Ok(json!({ "ok": true }))
            }
            ("addOnedrive", _) => {
                let field = |k: &str| args.first().and_then(|a| a.get(k)).and_then(Value::as_str);
                let (emit, syncs) = (self.emit.clone(), Arc::clone(&self.syncs));
                let again = field("again").map(str::to_owned);
                drives.add_onedrive(field("name").unwrap_or(""), field("folder").unwrap_or(""), field("link").unwrap_or(""), field("again"), Arc::new(move |kept: Result<Value, String>| match kept {
                    Ok(drive) => {
                        if let Some(id) = &again {
                            syncs.signed_in(id);
                        }
                        let id = drive.get("id").and_then(Value::as_str).unwrap_or("").to_owned();
                        emit("mobius:drive-sign-in", json!({ "kind": "onedrive", "ok": true, "drive": drive }));
                        emit("mobius:drives-changed", json!({ "drive": id, "path": "", "by": "person" }));
                    }
                    Err(message) => emit("mobius:drive-sign-in", json!({ "kind": "onedrive", "ok": false, "message": message })),
                }))
            }
            // This computer: a folder the person picks (or names) becomes a place in Files.
            ("addPlace", path) => match path.map(PathBuf::from).or_else(|| self.dialogs.get().and_then(|d| d.pick_folder())) {
                Some(path) => drives.add_place(&path).inspect(|place| {
                    changed(place.get("id").and_then(Value::as_str).unwrap_or(""), "");
                    self.watch_places();
                }),
                None => Ok(json!({ "ok": false, "cancelled": true })),
            },
            ("remove", Some(id)) => drives.remove(id).inspect(|_| {
                self.syncs.remove_drive(id);
                (self.emit)("mobius:drives-changed", json!({ "drive": id, "path": "", "by": "person", "removed": true }));
                if !drives.places().is_empty() || self.place_watcher.lock().is_ok_and(|w| w.is_some()) {
                    self.watch_places();
                }
            }),
            ("signIn", Some(id)) => drives.sign_in(id, text(1).unwrap_or("")).inspect(|_| self.syncs.signed_in(id)),
            // Two-way sync of workspace folders (docs/developers/drives.md, "Two-way sync").
            ("syncPairs", _) => Ok(self.syncs.pairs()),
            ("syncAdd", Some(folder)) => match (text(1), text(2)) {
                (Some(drive), Some(remote)) => self.syncs.add(folder, drive, remote),
                _ => Err("Choose a drive and a folder on it.".to_owned()),
            },
            ("syncRemove", Some(pair)) => self.syncs.remove(pair),
            ("syncPause", Some(pair)) => self.syncs.pause(pair, args.get(1).and_then(Value::as_bool).unwrap_or(true)),
            ("syncNow", Some(pair)) => self.syncs.sync_now(pair),
            ("syncAllowDeletes", Some(pair)) => self.syncs.allow_deletes(pair),
            ("syncKeepThem", Some(pair)) => self.syncs.keep_them(pair),
            ("syncResolve", Some(pair)) => match (text(1), text(2)) {
                (Some(path), Some(keep)) => self.syncs.resolve(pair, path, keep),
                _ => Err("Which conflict?".to_owned()),
            },
            (_, Some(id)) => drives.open(id).and_then(|drive| {
                let path = text(1).unwrap_or("");
                match method {
                    "browse" => drive.list(path).map(|entries| json!(entries)),
                    "read" => drive.read(path).map(|file| json!({ "base64": base64::engine::general_purpose::STANDARD.encode(&file.bytes), "size": file.bytes.len(), "etag": file.version, "contentType": file.content_type })),
                    "write" => {
                        let content = args.get(2).unwrap_or(&Value::Null);
                        let bytes = match (content.get("base64").and_then(Value::as_str), content.get("text").and_then(Value::as_str)) {
                            (Some(b), _) => base64::engine::general_purpose::STANDARD.decode(b).map_err(|_| "The file did not arrive whole.".to_owned()),
                            (None, Some(t)) => Ok(t.as_bytes().to_vec()),
                            (None, None) => Err("Nothing to write.".to_owned()),
                        };
                        bytes.and_then(|b| drive.write(path, &b, text(3))).map(|etag| {
                            changed(id, path);
                            json!({ "ok": true, "etag": etag })
                        })
                    }
                    "mkdir" => drive.make_folder(path).map(|()| {
                        changed(id, path);
                        json!({ "ok": true })
                    }),
                    "move" => match text(2) {
                        Some(to) => drive.rename(path, to).map(|()| {
                            changed(id, path);
                            changed(id, to);
                            json!({ "ok": true })
                        }),
                        None => Err("Where to move it is needed.".to_owned()),
                    },
                    "delete" => drive.delete(path, text(2)).map(|()| {
                        changed(id, path);
                        json!({ "ok": true })
                    }),
                    // Files (Drives): copying between a drive and the workspace, never over anything on either side.
                    // The version copied comes back too, so the copy can be saved back over exactly that version.
                    "download" => drive.read(path).and_then(|file| {
                        let name = path.rsplit('/').next().unwrap_or(path);
                        self.workspace.add_file(text(2).unwrap_or(""), name, &file.bytes).map_err(|e| sentence(&e)).map(|copied| json!({ "ok": true, "path": copied, "etag": file.version }))
                    }),
                    // A copy edited in the workspace, put back over the drive's file only while that is still the
                    // version copied: changed on the server meanwhile, it answers a conflict and nothing is replaced.
                    "saveBack" => match (text(2), text(3)) {
                        (Some(copy), Some(etag)) => self.workspace.read_file(copy, crate::apps::files::drives::MAX_FILE).map_err(|e| sentence(&e)).and_then(|bytes| drive.write(path, &bytes, Some(etag))).map(|etag| {
                            changed(id, path);
                            json!({ "ok": true, "etag": etag })
                        }),
                        (None, _) => Err("Which workspace file?".to_owned()),
                        (Some(_), None) => Err("The drive gave no version for this file, so it cannot be saved back safely. Copy it to the drive under a new name instead.".to_owned()),
                    },
                    "upload" => {
                        let folder = text(2).unwrap_or("");
                        let name = path.rsplit('/').next().unwrap_or(path);
                        let to = if folder.is_empty() { name.to_owned() } else { format!("{folder}/{name}") };
                        self.workspace.read_file(path, crate::apps::files::drives::MAX_FILE).map_err(|e| sentence(&e)).and_then(|bytes| drive.write(&to, &bytes, None)).map(|_| {
                            changed(id, &to);
                            json!({ "ok": true, "path": to })
                        })
                    }
                    _ => Err(format!("Drives cannot {method}.")),
                }
            }),
            _ => Err("A drive is needed.".to_owned()),
        };
        result.unwrap_or_else(|message| json!({ "ok": false, "conflict": message == crate::apps::files::drives::CHANGED, "message": message }))
    }

    /// The Messages app. Every answer is what was asked for or `{ ok: false, message }`. `send` is only ever the
    /// person's own Send; the agent has no way to it.
    pub(super) fn messages_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let option = |k: &str| args.get(2).and_then(|o| o.get(k));
        let accounts = &self.messages;
        let changed = |account: &str, channel: Option<&str>| (self.emit)("mobius:messages-changed", json!({ "account": account, "channel": channel }));
        let result = match method {
            "accounts" => Ok(accounts.list()),
            "channels" => text(0).ok_or_else(|| "an account is needed".to_owned()).and_then(|a| accounts.channels(a)),
            "history" => match (text(0), text(1)) {
                (Some(a), Some(c)) => {
                    let limit = option("limit").and_then(Value::as_u64).map_or(100, |n| usize::try_from(n).unwrap_or(200));
                    accounts.history(a, c, option("before").and_then(Value::as_str), option("thread").and_then(Value::as_str), limit)
                }
                _ => Err("a conversation is needed".to_owned()),
            },
            "send" => match (text(0), text(1), text(2)) {
                (Some(a), Some(c), Some(t)) => accounts.send(a, c, t, text(3).filter(|t| !t.is_empty())).inspect(|_| {
                    changed(a, Some(c));
                    // Written to an agent in the local space: it reaches that agent.
                    if let Some(member) = accounts.space_member_of(a, c) {
                        self.ask_member(&member, t);
                    }
                }),
                _ => Err("a conversation and a message are needed".to_owned()),
            },
            // "@Mobius" in a conversation (room_ask.rs): only ever from this person's own Send, after their message went.
            "askMobius" => match (text(0), text(1), option("ask").and_then(Value::as_str)) {
                (Some(a), Some(c), Some(ask)) => self.ask_in_room(a, c, ask, option("thread").and_then(Value::as_str).filter(|t| !t.is_empty()), option("about").and_then(Value::as_str).filter(|t| !t.is_empty())),
                _ => Err("a conversation and an ask are needed".to_owned()),
            },
            "sendFile" => match (text(0), text(1), option("name").and_then(Value::as_str), option("data").and_then(Value::as_str)) {
                (Some(a), Some(c), Some(name), Some(data)) => {
                    let mime = option("mime").and_then(Value::as_str).unwrap_or("");
                    let thread = option("thread").and_then(Value::as_str).filter(|t| !t.is_empty());
                    accounts.send_file(a, c, name, mime, data, thread).inspect(|_| changed(a, Some(c)))
                }
                _ => Err("a conversation and a file are needed".to_owned()),
            },
            "file" => match (text(0), args.get(1).filter(|f| f.is_object())) {
                (Some(a), Some(f)) => accounts.file(a, f),
                _ => Err("an attachment is needed".to_owned()),
            },
            // An attachment, saved where the Browser's downloads go.
            "saveFile" => match (text(0), args.get(1).filter(|f| f.is_object())) {
                (Some(a), Some(f)) => accounts.file_bytes(a, f).and_then(|bytes| self.save_download(f.get("name").and_then(Value::as_str).unwrap_or("file"), &bytes)),
                _ => Err("an attachment is needed".to_owned()),
            },
            // Team chat (docs/design/mobius-team-chat.md): only for the account of the team this computer is in.
            "teamPeople" | "makeChannel" | "startDirect" | "callJoin" | "callLeave" | "callPeople" | "callKey" | "callKeys" => match text(0).map(|a| (a, accounts.matrix_user(a))) {
                Some((a, Some(user))) => self.server_sync.team_chat_info().and_then(|info| {
                    if info["user"].as_str() != Some(user.as_str()) {
                        return Err("That isn't your team's chat.".to_owned());
                    }
                    match method {
                        "teamPeople" => Ok(json!({ "people": info["people"], "me": user })),
                        "makeChannel" => {
                            let space = info["space"].as_str().ok_or("The team's space isn't made yet: try again in a few minutes.")?;
                            accounts.team_channel(a, space, text(1).unwrap_or(""), text(2).unwrap_or("")).inspect(|_| changed(a, None))
                        }
                        "startDirect" => accounts.team_direct(a, text(1).unwrap_or("")).inspect(|_| changed(a, None)),
                        // Joining a call: a LiveKit pass from the team's server, and the room told this computer is in it.
                        "callJoin" => {
                            let room = text(1).ok_or("a room is needed")?;
                            let pass = self.server_sync.call_pass(room)?;
                            accounts.team_call_member(a, room, pass["url"].as_str().unwrap_or(""), pass["call"].as_str().unwrap_or(""), true)?;
                            Ok(pass)
                        }
                        "callLeave" => {
                            let room = text(1).ok_or("a room is needed")?;
                            accounts.team_call_member(a, room, "", "", false).map(|()| json!({ "ok": true }))
                        }
                        // A call's end-to-end keys, shared only in the room's encrypted chat (C3b). The identity is this
                        // person's team account, as their call pass names them.
                        "callKey" => match (text(1), text(2), text(3)) {
                            (Some(room), Some(call), Some(key)) => {
                                let me = info["people"].as_array().into_iter().flatten().find(|p| p["user"].as_str() == Some(user.as_str())).and_then(|p| p["account"].as_str()).ok_or("This person has no chat account yet.")?;
                                accounts.team_call_key(a, room, call, me, key).map(|()| json!({ "ok": true }))
                            }
                            _ => Err("a room, a call and a key are needed".to_owned()),
                        },
                        "callKeys" => match (text(1), text(2)) {
                            (Some(room), Some(call)) => accounts.team_call_keys(a, room, call).map(|keys| json!({ "keys": keys })),
                            _ => Err("a room and a call are needed".to_owned()),
                        },
                        _ => accounts.team_call_people(a, text(1).ok_or("a room is needed")?).map(|people| json!({ "people": people })),
                    }
                }),
                _ => Err("That isn't your team's chat.".to_owned()),
            },
            "markRead" => match (text(0), text(1), text(2)) {
                (Some(a), Some(c), Some(ts)) => {
                    let waited = accounts.phone_line(a).is_some_and(|line| !accounts.calls.waiting(a, &line).is_empty());
                    accounts.mark_read(a, c, ts).map(|()| json!({ "ok": true })).inspect(|_| {
                        // Needs you lists a call until it is read. Said only then, as reading is asked for on each change.
                        if waited && accounts.phone_line(a).is_some_and(|line| accounts.calls.waiting(a, &line).iter().all(|w| w["channel"] != c)) {
                            changed(a, Some(c));
                        }
                    })
                }
                _ => Err("a conversation is needed".to_owned()),
            },
            "markUnread" => match (text(0), text(1), text(2)) {
                (Some(a), Some(c), Some(m)) => accounts.mark_unread(a, c, m).map(|()| json!({ "ok": true })).inspect(|_| changed(a, Some(c))),
                _ => Err("a message is needed".to_owned()),
            },
            "permalink" => match (text(0), text(1), text(2)) {
                (Some(a), Some(c), Some(m)) => accounts.permalink(a, c, m).map(|url| json!({ "url": url })),
                _ => Err("a message is needed".to_owned()),
            },
            // The person's own message changed or deleted, from its More menu: never the agent's.
            "edit" => match (text(0), text(1), text(2), text(3)) {
                (Some(a), Some(c), Some(m), Some(t)) => accounts.edit(a, c, m, t).map(|()| json!({ "ok": true })).inspect(|_| changed(a, Some(c))),
                _ => Err("a message and its new words are needed".to_owned()),
            },
            "delete" => match (text(0), text(1), text(2)) {
                (Some(a), Some(c), Some(m)) => accounts.delete(a, c, m).map(|()| json!({ "ok": true })).inspect(|_| changed(a, Some(c))),
                _ => Err("a message is needed".to_owned()),
            },
            // The person's own reaction, from the hover tools: never the agent's.
            "react" => match (text(0), text(1), text(2), text(3), args.get(4).and_then(Value::as_bool)) {
                (Some(a), Some(c), Some(m), Some(e), Some(on)) => accounts.react(a, c, m, e, on).map(|()| json!({ "ok": true })).inspect(|_| changed(a, Some(c))),
                _ => Err("a message and a reaction are needed".to_owned()),
            },
            "removeAccount" => text(0).ok_or_else(|| "an account is needed".to_owned()).and_then(|a| {
                self.close_phone(a);
                accounts.remove(a)
            }).inspect(|_| changed(text(0).unwrap_or(""), None)),
            // A phone line (bridge/phone.rs): signed in to with what the phone service gave the person.
            "phoneConnect" => self.add_phone(args.first().unwrap_or(&Value::Null)).inspect(|a| changed(a["id"].as_str().unwrap_or(""), None)),
            "callsWaiting" => Ok(self.calls_waiting()),
            // Slack: a sign-in on Slack's page; the window hears how it ended (`mobius:messages-sign-in`).
            "slackStatus" => Ok(accounts.slack_status()),
            "slackCancel" => {
                accounts.slack_cancel();
                Ok(json!({ "ok": true }))
            }
            "slackSignIn" => {
                let emit = self.emit.clone();
                let done: Arc<dyn Fn(Result<Value, String>) + Send + Sync> = Arc::new(move |kept: Result<Value, String>| match kept {
                    Ok(account) => {
                        emit("mobius:messages-sign-in", json!({ "ok": true, "account": account }));
                        emit("mobius:messages-changed", json!({ "account": account["id"], "channel": null }));
                    }
                    Err(message) if message == "cancelled" => {}
                    Err(message) => emit("mobius:messages-sign-in", json!({ "ok": false, "message": message })),
                });
                accounts.slack_sign_in(done)
            }
            // Telegram: phone number, then the code Telegram sends, then the two-step password if there is one.
            "telegramStatus" => Ok(accounts.telegram_status()),
            "telegramCancel" => {
                accounts.telegram_cancel();
                Ok(json!({ "ok": true }))
            }
            "telegramSignIn" => match (text(0), text(1)) {
                (Some(step), Some(value)) => accounts.telegram_sign_in(step, value).inspect(|r| {
                    if r.get("id").is_some() {
                        (self.emit)("mobius:messages-changed", json!({ "account": r["id"], "channel": null }));
                    }
                }),
                _ => Err("a step and what was typed are needed".to_owned()),
            },
            // Microsoft Teams chats: the Microsoft sign-in, asking for chats.
            "teamsStatus" => Ok(accounts.teams_status()),
            "teamsCancel" => {
                accounts.teams_cancel();
                Ok(json!({ "ok": true }))
            }
            "teamsSignIn" => {
                let emit = self.emit.clone();
                let done: Arc<dyn Fn(Result<Value, String>) + Send + Sync> = Arc::new(move |kept: Result<Value, String>| match kept {
                    Ok(account) => {
                        emit("mobius:messages-sign-in", json!({ "ok": true, "account": account }));
                        emit("mobius:messages-changed", json!({ "account": account["id"], "channel": null }));
                    }
                    Err(message) if message == "cancelled" => {}
                    Err(message) => emit("mobius:messages-sign-in", json!({ "ok": false, "message": message })),
                });
                accounts.teams_sign_in(done)
            }
            // Matrix: how the person's server signs in, then a password typed here or a sign-in on the server's page.
            "matrixMethods" => text(0).ok_or_else(|| "a Matrix server is needed".to_owned()).and_then(|server| accounts.matrix_methods(server)),
            "matrixSignIn" => match (text(0), text(1), text(2)) {
                (Some(server), Some(user), Some(password)) => accounts.matrix_sign_in(server, user, password).inspect(|account| {
                    (self.emit)("mobius:messages-changed", json!({ "account": account["id"], "channel": null }));
                }),
                _ => Err("a server, a username and a password are needed".to_owned()),
            },
            // Matrix encryption: whether this device can read encrypted rooms, and verifying it with a recovery key.
            "matrixDevice" => text(0).ok_or_else(|| "an account is needed".to_owned()).and_then(|a| accounts.matrix_device(a)),
            "matrixRecover" => match (text(0), text(1)) {
                (Some(a), Some(key)) => accounts.matrix_recover(a, key).inspect(|_| changed(a, None)),
                _ => Err("an account and a recovery key are needed".to_owned()),
            },
            "matrixVerify" => match (text(0), text(1)) {
                (Some(a), Some(step)) => accounts.matrix_verify(a, step).inspect(|r| {
                    if r["state"] == "done" {
                        changed(a, None);
                    }
                }),
                _ => Err("an account and a step are needed".to_owned()),
            },
            "matrixStatus" => Ok(accounts.matrix_status()),
            "matrixCancel" => {
                accounts.matrix_cancel();
                Ok(json!({ "ok": true }))
            }
            "matrixBrowserSignIn" => {
                let Some(server) = text(0) else { return json!({ "ok": false, "message": "a Matrix server is needed" }) };
                let emit = self.emit.clone();
                let done: Arc<dyn Fn(Result<Value, String>) + Send + Sync> = Arc::new(move |kept: Result<Value, String>| match kept {
                    Ok(account) => {
                        emit("mobius:messages-sign-in", json!({ "ok": true, "account": account }));
                        emit("mobius:messages-changed", json!({ "account": account["id"], "channel": null }));
                    }
                    Err(message) if message == "cancelled" => {}
                    Err(message) => emit("mobius:messages-sign-in", json!({ "ok": false, "message": message })),
                });
                accounts.matrix_browser_sign_in(server, done)
            }
            _ => return json!({ "ok": false, "message": "unknown" }),
        };
        result.unwrap_or_else(|message| json!({ "ok": false, "message": message }))
    }

    /// Calendar, on `cal`: the real calendars, or a way's. Every answer is what was asked for or `{ ok: false, message }`.
    pub(super) fn calendar_call(&self, cal: &mobius_workspace::calendar::Calendar, method: &str, args: &[Value]) -> Value {
        use mobius_workspace::calendar::Draft;
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let draft = || Draft::from_json(args.get(1).unwrap_or(&Value::Null));
        let accounts = &self.calendar_accounts;
        let changed_accounts = |result: Result<Value, String>| {
            if result.is_ok() {
                self.refresh_mirrors();
            }
            result
        };
        let result = match method {
            "calendars" => Ok(json!(cal.calendars())),
            "sources" => Ok(cal.sources()),
            "suggestions" => Ok(cal.suggestions()),
            "accept" => text(0).ok_or_else(|| "a suggestion is needed".to_owned()).and_then(|id| cal.accept(id, args.get(1))),
            "decline" => text(0).ok_or_else(|| "a suggestion is needed".to_owned()).and_then(|id| cal.decline(id)),
            "accounts" => Ok(accounts.list()),
            "subscribe" => match (text(0), text(1)) {
                (Some(name), Some(link)) => changed_accounts(accounts.subscribe(name, link)),
                _ => Err("a name and a link are needed".to_owned()),
            },
            "connect" => {
                let field = |k: &str| args.first().and_then(|a| a.get(k)).and_then(Value::as_str).unwrap_or("");
                changed_accounts(accounts.connect(field("name"), field("server"), field("username"), field("password")))
            }
            "removeAccount" => text(0).ok_or_else(|| "an account is needed".to_owned()).and_then(|id| changed_accounts(accounts.remove(id))),
            // Google: a sign-in on Google's page, then the account is kept; the window hears how it ended
            // (`mobius:calendar-sign-in`) and asks for the account's calendars again.
            "googleStatus" => Ok(accounts.google_status()),
            "googleCancel" => {
                accounts.google_cancel();
                Ok(json!({ "ok": true }))
            }
            "googleSignIn" | "microsoftSignIn" => {
                let field = |k: &str| args.first().and_then(|a| a.get(k)).and_then(Value::as_str);
                let emit = self.emit.clone();
                let done: Arc<dyn Fn(Result<Value, String>) + Send + Sync> = Arc::new(move |kept: Result<Value, String>| match kept {
                    Ok(account) => emit("mobius:calendar-sign-in", json!({ "ok": true, "account": account })),
                    Err(message) if message == "cancelled" => {}
                    Err(message) => emit("mobius:calendar-sign-in", json!({ "ok": false, "message": message })),
                });
                if method == "googleSignIn" { accounts.google_sign_in(field("name").unwrap_or(""), field("again"), done) } else { accounts.microsoft_sign_in(field("name").unwrap_or(""), field("again"), done) }
            }
            // Outlook.com and Microsoft 365, the same way, through Microsoft Graph.
            "microsoftStatus" => Ok(accounts.microsoft_status()),
            "microsoftCancel" => {
                accounts.microsoft_cancel();
                Ok(json!({ "ok": true }))
            }
            "sync" => {
                accounts.sync(text(0));
                self.refresh_mirrors();
                Ok(accounts.list())
            }
            "events" => match (text(0), text(1)) {
                (Some(from), Some(to)) => cal.events(from, to),
                _ => Err("two days are needed".to_owned()),
            },
            "create" => text(0).ok_or_else(|| "a name is needed".to_owned()).and_then(|n| cal.create(n)),
            // When people in the team are busy (K2): accounts, then a time range in ms.
            "freeBusy" => {
                let accounts: Vec<String> = args.first().and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(str::to_owned).collect()).unwrap_or_default();
                let ms = |i: usize| args.get(i).and_then(Value::as_f64).map(|v| v as i64);
                match (ms(1), ms(2)) {
                    (Some(from), Some(to)) => cal.free_busy(&accounts, from, to),
                    _ => Err("accounts and two times are needed".to_owned()),
                }
            }
            // Team calendars (docs/design/mobius-team-calendars.md): a calendar in a folder of its own, shared through
            // the Mobius server like any folder; who it is shared with is serverSync's teamShare and teamShareGroup.
            "makeTeamCalendar" => text(0).ok_or_else(|| "a name is needed".to_owned()).and_then(|n| {
                let made = cal.create_team(n, text(1), args.get(2).and_then(Value::as_bool).unwrap_or(false))?;
                let folder = made["folder"].as_str().unwrap_or_default().to_owned();
                let shared = self.server_sync.share_folder(&folder)?;
                Ok(json!({ "name": made["name"], "id": shared["id"] }))
            }),
            "teamCalendars" => self.server_sync.shares().map(|all| {
                let list: Vec<Value> = all["shares"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|s| {
                        // The team's busy-times folder isn't a calendar of its own.
                        s["folder"].as_str()?.strip_prefix("calendar/").filter(|f| *f != "people")?;
                        let name = s["folder"].as_str()?.rsplit('/').next()?.to_owned();
                        Some(json!({ "id": s["id"], "color": cal.color(&name), "room": cal.is_room(&name), "name": name, "role": s["role"], "from": s["from"], "error": s["error"] }))
                    })
                    .collect();
                json!({ "calendars": list })
            }),
            // One of the person's own calendars renamed, deleted (kept aside), or put back.
            "rename" => match (text(0), text(1)) {
                (Some(from), Some(to)) => cal.rename(from, to),
                _ => Err("a calendar and its new name are needed".to_owned()),
            },
            "removeCalendar" => text(0).ok_or_else(|| "a calendar is needed".to_owned()).and_then(|n| cal.remove_calendar(n)),
            "restoreCalendar" => text(0).ok_or_else(|| "a deleted calendar is needed".to_owned()).and_then(|id| cal.restore_calendar(id)),
            // A calendar as an .ics file's text, and an .ics file's events put into one of the person's own calendars.
            // Saved into Exports in the workspace, as Usage's CSV is, so it shows in Files to send or open elsewhere.
            "exportIcs" => text(0).ok_or_else(|| "a calendar is needed".to_owned()).and_then(|n| cal.export(n)).and_then(|mut got| {
                let name = got["name"].as_str().unwrap_or("Calendar").to_owned();
                let body = got["text"].as_str().unwrap_or("").to_owned();
                let path = save_export(&self.data_dir.join("workspace"), &name, "ics", body.as_bytes())?;
                got["path"] = json!(path);
                Ok(got)
            }),
            "importIcs" => match (text(0), text(1)) {
                (Some(c), Some(t)) => cal.import(c, t),
                _ => Err("a calendar and the file's text are needed".to_owned()),
            },
            "add" => text(0).ok_or_else(|| "a calendar is needed".to_owned()).and_then(|c| cal.add(c, &draft())),
            "update" => match (text(0), args.get(1).and_then(|d| d.get("id")).and_then(Value::as_str)) {
                (Some(c), Some(id)) => cal.update(c, id, &draft()),
                _ => Err("that cannot be changed".to_owned()),
            },
            "remove" => match (text(0), text(1), mobius_workspace::calendar::Scope::named(text(3))) {
                (Some(c), Some(id), Ok(scope)) => cal.remove_times(c, id, text(2), scope),
                (.., Err(e)) => Err(e),
                _ => Err("that cannot be removed".to_owned()),
            },
            _ => return json!({ "ok": false, "message": "unknown" }),
        };
        match result {
            Ok(value) => {
                if !matches!(method, "calendars" | "events" | "sources" | "suggestions" | "accounts" | "subscribe" | "connect" | "removeAccount" | "sync" | "googleStatus" | "googleCancel" | "googleSignIn" | "microsoftStatus" | "microsoftCancel" | "microsoftSignIn") {
                    let name = value.get("calendar").or_else(|| value.get("name")).cloned().unwrap_or(Value::Null);
                    (self.emit)("mobius:calendar-changed", json!({ "calendar": name, "by": "person" }));
                }
                value
            }
            Err(message) => json!({ "ok": false, "message": message }),
        }
    }
}

/// A file made a moment ago in Exports or the PDF app's Saved folder, and its ending: never one that was there before.
fn made_file(workspace: &std::path::Path, file: &str) -> Result<(std::path::PathBuf, String), String> {
    let gone = || "The file to send could not be found.".to_owned();
    let name = file.strip_prefix("Exports/").or_else(|| file.strip_prefix("pdf/").and_then(|f| f.strip_prefix(super::SAVED_PDFS)).and_then(|f| f.strip_prefix('/'))).ok_or_else(gone)?;
    if name.contains(['/', '\\', ':']) || name.starts_with('.') {
        return Err(gone());
    }
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).filter(|e| matches!(e.as_str(), "docx" | "xlsx" | "pptx" | "pdf" | "jpg" | "png" | "webp")).ok_or_else(gone)?;
    let path = workspace.join(file);
    let new = std::fs::symlink_metadata(&path).ok().filter(std::fs::Metadata::is_file).and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|age| age.as_secs() < 120);
    if new { Ok((path, ext)) } else { Err(gone()) }
}

#[cfg(test)]
mod made_file_tests {
    use super::made_file;

    #[test]
    fn only_a_file_just_made_to_send_is_taken() {
        let dir = tempfile::tempdir().unwrap();
        for d in ["Exports", "pdf/Saved", "docs"] {
            std::fs::create_dir_all(dir.path().join(d)).unwrap();
        }
        for f in ["Exports/Plan.docx", "Exports/notes.md", "pdf/Saved/Plan.pdf", "docs/Plan.docx", "Exports/old.docx", "Exports/coast edited.jpg"] {
            std::fs::write(dir.path().join(f), "x").unwrap();
        }
        std::fs::File::options().write(true).open(dir.path().join("Exports/old.docx")).unwrap().set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(3600)).unwrap();
        let ok = |f: &str| made_file(dir.path(), f).map(|(_, e)| e).ok();
        assert_eq!(ok("Exports/Plan.docx").as_deref(), Some("docx"));
        assert_eq!(ok("Exports/coast edited.jpg").as_deref(), Some("jpg"));
        assert_eq!(ok("pdf/Saved/Plan.pdf").as_deref(), Some("pdf"));
        for f in ["docs/Plan.docx", "Exports/../docs/Plan.docx", "Exports/notes.md", "Exports/old.docx", "Exports/none.docx", "/etc/passwd"] {
            assert_eq!(ok(f), None, "{f}");
        }
    }
}
