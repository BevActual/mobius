//! Play: its games' calls from the window, and Mobius's own tools for them (crate::games).
use super::*;
use crate::games::{self, Kept};

/// Where Play's engine is, made into a page (crates/mobius-play/web/make.mjs): installed beside the program on Windows,
/// among the app's resources on a Mac and Linux, and where `MOBIUS_PLAY` says in development.
pub fn engine_folder() -> PathBuf {
    if let Some(set) = std::env::var_os("MOBIUS_PLAY") { return PathBuf::from(set) }
    let beside = std::env::current_exe().ok().and_then(|exe| Some(exe.parent()?.to_owned())).unwrap_or_default();
    ["play", "../Resources/play", "../lib/Mobius/play"].iter().map(|at| beside.join(at)).find(|at| at.join("play.html").is_file()).unwrap_or_else(|| beside.join("play"))
}

impl Bridge {
    /// One file of the page a game is drawn in, for the window's `play` address.
    pub fn play_file(&self, name: &str) -> Option<(Vec<u8>, &'static str)> {
        let kind = match name {
            "play.html" => "text/html; charset=utf-8",
            "play.js" | "mobius-play.js" => "text/javascript",
            // Unpacked by the page itself, so that a shared page can do the same.
            "mobius-play.wasm.gz" => "application/gzip",
            _ => return None,
        };
        Some((std::fs::read(engine_folder().join(name)).ok()?, kind))
    }

    /// Where a game's picture is kept: beside the workspace, because it is only a look at what is in it.
    fn cover_file(&self, path: &str) -> PathBuf {
        use sha2::Digest as _;
        let name: String = sha2::Sha256::digest(path.as_bytes()).iter().take(12).map(|b| format!("{b:02x}")).collect();
        self.data_dir.join("play-covers").join(format!("{name}.jpg"))
    }
    /// A game's picture as it was last seen, or a new one to keep.
    fn cover(&self, path: &str, new: Option<&str>) -> Result<Value, String> {
        use base64::Engine as _;
        let (at, base) = (self.cover_file(path), base64::engine::general_purpose::STANDARD);
        let Some(new) = new else { return Ok(json!({ "base64": std::fs::read(at).ok().map(|b| base.encode(b)) })) };
        self.game(path)?;
        let bytes = base.decode(new).ok().filter(|b| b.len() < 2_000_000 && b.starts_with(&[0xff, 0xd8])).ok_or("That is not a picture.")?;
        std::fs::create_dir_all(at.parent().unwrap_or(&self.data_dir)).and_then(|()| std::fs::write(at, bytes)).map_err(|e| e.to_string())?;
        Ok(json!({ "base64": new }))
    }

    fn game(&self, path: &str) -> Result<Kept, String> {
        let page = self.play.folder_of(path)?.join(path.rsplit('/').next().unwrap_or_default());
        if page.is_file() { Ok(Kept::new(page)) } else { Err("That game is not there.".to_owned()) }
    }

    /// A new game in a folder, from a finished one: the page first, which takes a name nobody has, then what lies beside it.
    fn start_game(&self, folder: &str, title: &str, from: &str) -> Result<Value, String> {
        let start = play_world::starts::start(from).ok_or_else(|| format!("There is no game called “{from}” to start from."))?;
        let folder = self.play.ensure_notebook(folder)?;
        let made = self.play.create_page(&folder, title)?;
        let path = made["path"].as_str().unwrap_or_default().to_owned();
        let name = path.rsplit('/').next().unwrap_or_default().trim_end_matches(".json").to_owned();
        self.game(&path)?.begin(&start, &name)?;
        self.play.read(&path)
    }

    pub(super) fn play_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str).unwrap_or_default();
        let changed = |path: &str| (self.emit)("mobius:play-changed", json!({ "path": path, "by": "person" }));
        let done = match method {
            // The game's own files, for the engine and the panels.
            "files" => self.game(text(0)).map(|g| g.all()),
            "put" => args.get(1).and_then(Value::as_object).ok_or_else(|| "the files are needed".to_owned()).and_then(|files| self.game(text(0))?.put(files)).map(|()| json!({})),
            "cover" => self.cover(text(0), args.get(1).and_then(Value::as_str)),
            "check" => self.game(text(0)).map(|g| json!({ "said": games::check(&g) })),
            "try" => self.game(text(0)).and_then(|g| games::try_out(&g)),
            "start" => self.start_game(text(0), text(1), text(2)).inspect(|made| changed(made["path"].as_str().unwrap_or_default())),
            // A new game is never an empty file: it starts on open ground.
            "createPage" => self.start_game(text(0), text(1), play_world::starts::OPEN_GROUND).inspect(|made| changed(made["path"].as_str().unwrap_or_default())),
            "sharePage" => self.game(text(0)).and_then(|g| games::page(&engine_folder(), &g)).and_then(|html| {
                let title = text(0).rsplit('/').next().unwrap_or_default().trim_end_matches(".json");
                self.play.put_in_exports(title, "html", html.as_bytes())
            }),
            _ => return self.notes_call(&self.play, "mobius:play-changed", method, args),
        };
        match done {
            Ok(mut v) => { v["ok"] = json!(true); v }
            Err(message) => json!({ "ok": false, "message": message }),
        }
    }

    pub(super) fn play_tool(&self, tool: &str, args: &Value) -> Result<Value, String> {
        let path = games::game_path(args.get("path").and_then(Value::as_str).ok_or("Say which game: play/<folder>/<name>.json.")?)?;
        if tool == games::START {
            let (folder, name) = path.split_once('/').ok_or("Say which game: play/<folder>/<name>.json.")?;
            let made = self.start_game(folder, name.trim_end_matches(".json"), args.get("from").and_then(Value::as_str).unwrap_or(play_world::starts::OPEN_GROUND))?;
            let path = made["path"].as_str().unwrap_or_default();
            (self.emit)("mobius:play-changed", json!({ "path": path, "by": "assistant" }));
            return Ok(json!({ "path": format!("play/{path}"), "files": format!("play/{} files/", path.trim_end_matches(".json")), "said": games::check(&self.game(path)?) }));
        }
        let game = self.game(&path)?;
        if tool == games::CHECK { Ok(games::check(&game)) } else { games::try_out(&game) }
    }
}
