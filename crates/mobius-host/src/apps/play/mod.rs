//! Play: what the window asks about its games, and the tools Mobius works on them with (docs/design/play.md).

pub mod games;

use crate::bridge::Emit;
use games::Kept;
pub use games::{CHECK, after_change, is_play_tool, starter, tool_descriptions};
use mobius_workspace::notes::Notes;
use serde_json::{Value, json};
use std::path::PathBuf;

/// What Play is given of Mobius: its games, where their pictures are kept, and a way to tell the window.
pub struct Play<'a> {
    pub games: &'a Notes,
    /// Beside the workspace, because a picture is only a look at what is in it.
    pub covers: PathBuf,
    pub emit: &'a Emit,
}

/// Where Play's engine is, made into a page (crates/mobius-play/web/make.mjs): installed beside the program on Windows,
/// among the app's resources on a Mac and Linux, and where `MOBIUS_PLAY` says in development.
pub fn engine_folder() -> PathBuf {
    if let Some(set) = std::env::var_os("MOBIUS_PLAY") {
        return PathBuf::from(set);
    }
    let beside = std::env::current_exe().ok().and_then(|exe| Some(exe.parent()?.to_owned())).unwrap_or_default();
    ["play", "../Resources/play", "../lib/Mobius/play"].iter().map(|at| beside.join(at)).find(|at| at.join("play.html").is_file()).unwrap_or_else(|| beside.join("play"))
}

/// One file of the page a game is drawn in, for the window's `play` address.
pub fn engine_file(name: &str) -> Option<(Vec<u8>, &'static str)> {
    let kind = match name {
        "play.html" => "text/html; charset=utf-8",
        "play.js" | "mobius-play.js" => "text/javascript",
        // Unpacked by the page itself, so that a shared page can do the same.
        "mobius-play.wasm.gz" => "application/gzip",
        // A surface something is made of, as `surfaces/<name>/colour.jpg`, or a sky, and the lists of them; and the ways people move.
        "surfaces/surfaces.json" | "skies/skies.json" => "application/json",
        _ if name.strip_prefix("ways/").and_then(|f| f.strip_suffix(".way")).is_some_and(|id| play_world::ways::named(id).is_some()) => "application/octet-stream",
        _ if surface_file(name) => "image/jpeg",
        _ => return None,
    };
    Some((std::fs::read(engine_folder().join(name)).ok()?, kind))
}

fn surface_file(name: &str) -> bool {
    let parts: Vec<&str> = name.split('/').collect();
    if let ["skies", file] = parts[..] { return file.strip_suffix(".jpg").is_some_and(|id| play_world::skies::named(id).is_some()) }
    matches!(parts[..], ["surfaces", id, file] if play_world::surfaces::named(id).is_some() && file.strip_suffix(".jpg").is_some_and(|f| play_world::surfaces::PICTURES.contains(&f)))
}

const WHICH: &str = "Say which game: play/<folder>/<name>.json.";

impl Play<'_> {
    /// A game's picture as it was last seen, or one of its level's, or a new one to keep.
    fn cover(&self, path: &str, new: Option<&str>, level: Option<&str>) -> Result<Value, String> {
        use base64::Engine as _;
        use sha2::Digest as _;
        let name: String = sha2::Sha256::digest(level.map_or_else(|| path.to_owned(), |l| format!("{path}\n{l}")).as_bytes()).iter().take(12).map(|b| format!("{b:02x}")).collect();
        let (at, base) = (self.covers.join(format!("{name}.jpg")), base64::engine::general_purpose::STANDARD);
        let Some(new) = new else { return Ok(json!({ "base64": std::fs::read(at).ok().map(|b| base.encode(b)) })) };
        self.game(path)?;
        let bytes = base.decode(new).ok().filter(|b| b.len() < 2_000_000 && b.starts_with(&[0xff, 0xd8])).ok_or("That is not a picture.")?;
        mobius_save::whole(&at, &bytes).map_err(|e| e.to_string())?;
        Ok(json!({ "base64": new }))
    }

    fn game(&self, path: &str) -> Result<Kept, String> {
        let page = self.games.folder_of(path)?.join(path.rsplit('/').next().unwrap_or_default());
        if page.is_file() { Ok(Kept::new(page)) } else { Err("That game is not there.".to_owned()) }
    }

    fn tell(&self, path: &str, by: &str) {
        (self.emit)("mobius:play-changed", json!({ "path": path, "by": by }));
    }

    /// A new game in a folder, from a finished one: the page first, which takes a name nobody has, then what lies beside it.
    fn start(&self, folder: &str, title: &str, from: &str) -> Result<Value, String> {
        let start = play_world::starts::start(from).ok_or_else(|| format!("There is no game called “{from}” to start from."))?;
        let folder = self.games.ensure_notebook(folder)?;
        let made = self.games.create_page(&folder, title)?;
        let path = made["path"].as_str().unwrap_or_default().to_owned();
        let name = path.rsplit('/').next().unwrap_or_default().trim_end_matches(".json").to_owned();
        self.game(&path)?.begin(&start, &name)?;
        self.games.read(&path)
    }

    /// What the window asks about a game. None for what it asks of any app's files (list, read, save).
    pub fn call(&self, method: &str, args: &[Value]) -> Option<Value> {
        let text = |i: usize| args.get(i).and_then(Value::as_str).unwrap_or_default();
        let made = |from: &str| self.start(text(0), text(1), from).inspect(|made| self.tell(made["path"].as_str().unwrap_or_default(), "person"));
        let done = match method {
            // The game's own files, for the engine and the panels.
            "files" => self.game(text(0)).map(|g| g.all()),
            "put" => args.get(1).and_then(Value::as_object).ok_or_else(|| "the files are needed".to_owned()).and_then(|files| self.game(text(0))?.put(files)).map(|()| json!({})),
            "cover" => self.cover(text(0), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)),
            "check" => self.game(text(0)).map(|g| json!({ "said": games::check(&g) })),
            "try" => self.game(text(0)).and_then(|g| games::try_out(&g, args.get(1).and_then(Value::as_str))),
            "start" => made(text(2)),
            // A new game is never an empty file: it starts on open ground.
            "createPage" => made(play_world::starts::OPEN_GROUND),
            "sharePage" => self.game(text(0)).and_then(|g| games::page(&engine_folder(), &g)).and_then(|html| {
                let title = text(0).rsplit('/').next().unwrap_or_default().trim_end_matches(".json");
                self.games.put_in_exports(title, "html", html.as_bytes())
            }),
            _ => return None,
        };
        Some(match done {
            Ok(mut v) => { v["ok"] = json!(true); v }
            Err(message) => json!({ "ok": false, "message": message }),
        })
    }

    /// A tool Mobius uses, once the core has allowed it.
    pub fn tool(&self, tool: &str, args: &Value) -> Result<Value, String> {
        let path = games::game_path(args.get("path").and_then(Value::as_str).ok_or(WHICH)?)?;
        let said = if tool == games::START {
            let (folder, name) = path.split_once('/').ok_or(WHICH)?;
            let made = self.start(folder, name.trim_end_matches(".json"), args.get("from").and_then(Value::as_str).unwrap_or(play_world::starts::OPEN_GROUND))?;
            let path = made["path"].as_str().unwrap_or_default();
            self.tell(path, "assistant");
            json!({ "path": format!("play/{path}"), "files": format!("play/{} files/", path.trim_end_matches(".json")), "said": games::check(&self.game(path)?) })
        } else if tool == CHECK {
            let game = self.game(&path)?;
            let mut said = games::check(&game);
            // Where to read and change it, so that it need not be looked for.
            said["files"] = json!({ "folder": format!("play/{} files/", path.trim_end_matches(".json")), "kinds": play_world::Files::list(&game, "kinds") });
            said
        } else {
            games::try_out(&self.game(&path)?, args.get("level").and_then(Value::as_str))?
        };
        Ok(Value::String(said.to_string()))
    }
}
