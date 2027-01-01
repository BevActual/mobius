//! Models: the quick and local ones, which models there are, and the calls about them.
use super::*;

/// The model run on this computer, as the graphics card's memory is looked after.
struct LocalModel {
    models: Arc<crate::model::models::Models>,
    bridge: std::sync::Weak<Bridge>,
}

impl crate::model::model_memory::Loads for LocalModel {
    fn name(&self) -> &'static str {
        crate::model::models::LOCAL
    }

    fn held(&self) -> Option<crate::model::model_memory::Held> {
        self.models.held()
    }

    fn rest(&self) -> bool {
        self.models.rest()
    }

    fn back(&self) -> bool {
        self.models.wake();
        true
    }

    /// Settings, Models on this computer: minutes, or 0 for one that stays loaded.
    fn rests_after(&self) -> Option<Duration> {
        let minutes = lock(&self.bridge.upgrade()?.preferences).get()["localRest"].as_u64().unwrap_or(10);
        (minutes > 0).then(|| Duration::from_secs(minutes * 60))
    }
}

/// Where a shot being made is kept: a Video project, or a 3D scene's files.
struct ShotHome {
    films: mobius_workspace::video::Video,
    project: String,
    scene: Option<String>,
}

impl Bridge {
    /// Starts the models service. Needs the bridge to be shared, because pointing the agent at a model it has loaded goes back
    /// through the bridge.
    pub fn start_models(self: &Arc<Self>) {
        let (emit, weak) = (self.emit.clone(), Arc::downgrade(self));
        let watcher = weak.clone();
        let events: crate::model::models::Emit = Arc::new(move |event| {
            // The quick model may be the one that has just loaded, stopped or been replaced.
            if event["kind"] == "runtime"
                && let Some(bridge) = watcher.upgrade()
            {
                bridge.follow_quick(&event["snapshot"]["runtime"]);
            }
            emit("mobius:models-event", event);
        });
        let assistant: crate::model::models::UseForAssistant = Arc::new(move |base_url, model| {
            let bridge = weak.upgrade().ok_or("The agent is not available.")?;
            let current = bridge.agent.settings();
            let request = agent::Configure {
                base_url: base_url.to_owned(),
                model: model.to_owned(),
                system: current.get("system").and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned),
                max_steps: current.get("maxSteps").and_then(Value::as_u64),
                ..agent::Configure::default()
            };
            let mine = bridge.chat_is_the_one_run_here();
            let before = bridge.keep_own_server()?;
            let result = bridge.agent.configure(&request);
            (bridge.emit)("mobius:agent-settings", bridge.agent.settings());
            if result.get("ok") == Some(&Value::Bool(true)) {
                // So the next start knows the chat's model is this one, and not another chosen since.
                // And which server it took over from, for going back to it; a second model here keeps the first one's.
                bridge.save_local_model(&match before {
                    _ if mine => vec![("chat", json!(base_url))],
                    before => vec![("chat", json!(base_url)), ("before", json!(before))],
                });
                Ok(())
            } else { Err(result.get("error").and_then(Value::as_str).unwrap_or("The agent could not be set up.").to_owned())
            }
        });
        let models = crate::model::models::Models::new(self.core.clone(), events, assistant);
        let memory = Arc::downgrade(&self.model_memory);
        models.set_room(Box::new(move |needed| {
            memory.upgrade().is_none_or(|memory| {
                memory.make_room(crate::model::models::LOCAL, needed, false);
                !memory.job_in_the_way(crate::model::models::LOCAL, needed)
            })
        }));
        if self.models.set(models.clone()).is_ok() {
            self.model_memory.look_after(Arc::new(LocalModel { models, bridge: Arc::downgrade(self) }));
            self.model_memory.keep_watch();
        }
    }

    /// The local model last run, and whether to run it again when Mobius opens.
    pub(super) fn local_model(&self) -> Value {
        match mobius_save::read_json(&self.data_dir.join("local-model.json")) {
            Some(v @ Value::Object(_)) => v,
            _ => json!({}),
        }
    }

    /// Changes parts of what is kept about it, leaving the rest.
    fn save_local_model(&self, parts: &[(&str, Value)]) -> bool {
        let _one = lock(&self.local_model_file);
        let mut saved = self.local_model();
        for (name, value) in parts {
            saved[*name] = value.clone();
        }
        mobius_save::keep(&self.data_dir.join("local-model.json"), &saved)
    }

    /// Whether the chat's model is known to be the one Mobius runs here.
    fn chat_is_the_one_run_here(&self) -> bool {
        let (address, _, key) = self.agent.current_server();
        let last = self.local_model();
        match last["chat"].as_str() {
            Some(chat) => chat == address,
            // Run by a Mobius that did not say. One with a key is never taken to be it, so no key is lost.
            None => last["modelId"].is_string() && key.is_none() && self.agent.settings()["chatHere"] == true,
        }
    }

    /// The person's own server is about to be replaced as the chat's model: it is kept under Saved servers with its key,
    /// which is saved nowhere else, and its id there is returned. A gateway or a plan keeps its own key or sign-in.
    pub(super) fn keep_own_server(&self) -> Result<Option<String>, String> {
        let (address, model, key) = self.agent.current_server();
        if address.is_empty() || !address.starts_with("http") || self.chat_is_the_one_run_here() || self.providers.id_for_address(&address).is_some() {
            return Ok(None);
        }
        match lock(&self.endpoints).keep(&address, &model, key.as_deref()) {
            Ok(id) => Ok(Some(id)),
            // Nothing that is hard to get again is lost.
            Err(_) if key.is_none() => Ok(None),
            Err(e) => Err(format!("The key of {model} is saved only with your main model, and it could not be kept. {e}")),
        }
    }

    /// Null unless the chat's model is one Mobius runs here, running or not; then with the server it took over from, while
    /// that is still saved.
    fn main_here(&self) -> Value {
        let saved = self.local_model();
        let id = saved["before"].as_str().unwrap_or("");
        if !self.chat_is_the_one_run_here() {
            return Value::Null;
        }
        json!({ "before": lock(&self.endpoints).choose(id).map(|c| json!({ "id": id, "model": c.model })) })
    }

    /// Whether the chat's model is the one Mobius runs here, or none is chosen, so the one here may take its place.
    fn chat_was_here(&self) -> bool {
        let chat = self.agent.settings();
        let address = chat["baseUrl"].as_str().unwrap_or("");
        match self.local_model()["chat"].as_str() {
            _ if address.is_empty() => true,
            Some(last) => last == address,
            // Kept by a Mobius that did not say: one on this computer is taken to be it, as then.
            None => chat["chatHere"] == true,
        }
    }

    /// Turns "Only this computer" on or off. Kept first, then said to the core, so nothing in between goes by the old rule.
    pub(super) fn set_only_here(&self, on: bool) -> Value {
        if let Err(e) = self.only_here.set(on) {
            return failed(e);
        }
        let told = self.agent.say_only_here();
        if on {
            // Google's program answers on its own, so it is stopped rather than told.
            self.antigravity.stop();
        }
        self.agent.apply();
        if on {
            self.start_model_for_here();
        }
        (self.emit)("mobius:agent-settings", self.agent.settings());
        // The pickers say which models are not asked.
        (self.emit)("mobius:providers-changed", Value::Null);
        match told {
            // Not running: it is told when it starts, before it can ask anything.
            Ok(()) | Err(crate::process::CallError::NotRunning | crate::process::CallError::Stopped) => json!({ "ok": true }),
            Err(_) => failed("This is saved, but the part of Mobius that asks models did not answer. Close Mobius and open it again before you send anything."),
        }
    }

    /// With only this computer to answer, or the month's limit reached, and a chat model that may not be asked, the model here that was run last is started,
    /// so there is one to ask. The chat keeps the model that was chosen for it.
    pub(super) fn start_model_for_here(&self) {
        let chat = self.agent.settings();
        if !(self.only_here.is_on() && chat["chatHere"] != true || chat["monthUsed"] == true) {
            return;
        }
        let last = self.quick_here().map(Value::String).or_else(|| self.local_model().get("modelId").filter(|v| v.is_string()).cloned());
        let (Some(models), Some(id)) = (self.models.get().cloned(), last) else { return };
        let context = self.quick_context();
        std::thread::spawn(move || {
            if models.status()["runtime"].is_null() {
                models.start_for_quick(&id, &context);
            }
        });
    }

    /// Run the model from last time again, if the person asked for that.
    pub(super) fn start_local_model_again(&self) {
        let saved = self.local_model();
        if saved.get("startWithMobius") != Some(&Value::Bool(true)) {
            self.start_quick_model_again();
            if self.quick_here().is_none() && self.live_here().is_none() {
                self.start_model_for_here();
            }
            return;
        }
        let (Some(models), Some(id)) = (self.models.get().cloned(), saved.get("modelId").filter(|v| v.is_string()).cloned()) else { return };
        let context = lock(&self.preferences).get()["localContext"].clone();
        if models.status().pointer("/runtime/modelId") == Some(&id) {
            return;
        }
        // An online model chosen since stays the chat's.
        let chat = self.chat_was_here();
        std::thread::spawn(move || if chat { models.start(&id, &context) } else { models.start_for_quick(&id, &context) });
    }

    /// The model on this computer chosen for quick jobs, if that is what was chosen.
    pub(super) fn quick_here(&self) -> Option<String> {
        let prefs = lock(&self.preferences).get();
        prefs["quickModel"].as_str().and_then(|q| q.strip_prefix("local|")).map(str::to_owned)
    }

    /// The model on this computer chosen for Live, if that is what was chosen.
    pub(super) fn live_here(&self) -> Option<String> {
        lock(&self.preferences).get()["liveModel"].as_str().and_then(|q| q.strip_prefix("local|")).map(str::to_owned)
    }

    /// Only one model runs here at a time, so one that another job keeps is not put aside for this one.
    fn only_one_runs(&self, other: Option<String>, model: &str, whose: &str) -> Result<(), String> {
        match other {
            Some(id) if id != model => Err(format!("{whose} uses another model on this computer, and only one runs at a time. Choose that one here, or change {whose} first.")),
            _ => Ok(()),
        }
    }

    fn use_live_here(&self, id: &str) -> Result<(), String> {
        self.only_one_runs(self.quick_here(), id, "Quick jobs").and_then(|()| self.use_quick_here(id))
    }

    /// The model that answers what is said to Live; none for the chat's own. One on this computer that is not running is
    /// started, and the chat's answers until it is ready.
    pub(super) fn model_for_live(&self) -> Option<QuickModel> {
        let choice = lock(&self.preferences).get()["liveModel"].as_str().unwrap_or("").to_owned();
        let found = self.model_chosen(&choice);
        if found.is_none() && let Some(id) = choice.strip_prefix("local|") {
            let _ = self.use_live_here(id);
        }
        found
    }

    /// The window a model gets when it runs for quick jobs. The tools alone take about 14,000 tokens.
    pub(super) fn quick_context(&self) -> Value {
        json!(lock(&self.preferences).get()["localContext"].as_u64().unwrap_or(0).max(32_768))
    }

    /// Run the quick model again when Mobius opens. The chat model does the quick jobs until it has loaded.
    pub(super) fn start_quick_model_again(&self) {
        let (Some(models), Some(id)) = (self.models.get().cloned(), self.quick_here().or_else(|| self.live_here())) else { return };
        let context = self.quick_context();
        std::thread::spawn(move || {
            if models.status()["runtime"].is_null() {
                models.start_for_quick(&json!(id), &context);
            }
        });
    }

    /// The core's model needs room on the graphics card to load again: other models not at work rest.
    pub(super) fn room_wanted(&self, params: &Value) {
        let (needed, patient) = (params["needed"].as_u64().unwrap_or(0), params["patient"] == true);
        let (memory, core) = (self.model_memory.clone(), self.core.clone());
        std::thread::spawn(move || {
            memory.make_room(crate::model::models::LOCAL, needed, patient);
            let job = memory.job_in_the_way(crate::model::models::LOCAL, needed);
            let _ = core.call("models.room_made", json!({ "job": job }), Duration::from_secs(5));
        });
    }

    /// Give the agent the quick model run on this computer while it is ready or rests, and take it away when it is
    /// not.
    pub(super) fn follow_quick(&self, runtime: &Value) {
        let Some(id) = self.quick_here() else { return };
        let now = quick_from(runtime, &id);
        if self.agent.quick() != now {
            let ready = now.is_some();
            self.agent.set_quick(now);
            if ready {
                self.agent.warm_quick(&self.instructions());
            }
        }
    }

    /// Choose a model on this computer for quick jobs, running it if it is not. Only one runs at a time, so one the
    /// chat is using is not replaced.
    pub(super) fn use_quick_here(&self, id: &str) -> Result<(), String> {
        let models = self.models.get().ok_or("Models are not ready yet.")?;
        let status = models.status();
        let runtime = &status["runtime"];
        let runs = matches!(runtime["state"].as_str(), Some("ready" | "starting" | "resting" | "waking"));
        if runs && runtime["modelId"] == id {
            return Ok(());
        }
        if runs && self.chat_is_at(&runtime["baseUrl"]) {
            return Err("Your thread is using another model on this computer, and only one runs at a time. Choose that one here, or change the chat model first.".to_owned());
        }
        let started = models.start_for_quick(&json!(id), &self.quick_context());
        if started["ok"] == true { Ok(()) } else { Err(started["error"].as_str().unwrap_or("That model could not be started.").to_owned()) }
    }

    pub(super) fn chat_is_at(&self, address: &Value) -> bool {
        let chat = self.agent.settings();
        let trim = |v: &Value| v.as_str().unwrap_or("").trim_end_matches('/').to_ascii_lowercase();
        !trim(address).is_empty() && trim(&chat["baseUrl"]) == trim(address)
    }

    /// Stop the model that ran for quick jobs once another is chosen, unless the chat uses it.
    pub(super) fn stop_quick_here(&self, id: &str) {
        let Some(models) = self.models.get() else { return };
        let status = models.status();
        if status["runtime"]["modelId"] == id && !self.chat_is_at(&status["runtime"]["baseUrl"]) {
            models.stop();
        }
    }

    pub(super) fn models_call(&self, method: &str, args: &[Value]) -> Out {
        let Some(models) = self.models.get() else { return Err(BridgeError::NotAvailable("Models are not ready yet.".into())) };
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        Ok(match method {
            "hardware" => models.hardware(),
            "local" => models.local(),
            "status" => models.status(),
            "discover" => models.discover(arg(0)),
            "download" => models.download(arg(0), arg(1)),
            "cancelDownload" => {
                models.cancel_download();
                Value::Null
            }
            "start" => {
                // Run from the list of models here (not chosen as the chat's) with only this computer to answer: it stands in
                // for the online model the chat has, which is there again when the rule is off or the month is not used up.
                let chat = self.agent.settings();
                let stands_in = arg(2) == &json!(true) && (self.only_here.is_on() || chat["monthUsed"] == true) && chat["baseUrl"] != "" && chat["chatHere"] == false;
                let result = if stands_in { models.start_for_quick(arg(0), arg(1)) } else { models.start(arg(0), arg(1)) };
                if result.get("ok") == Some(&Value::Bool(true)) {
                    self.save_local_model(&[("modelId", arg(0).clone()), ("context", arg(1).clone())]);
                }
                result
            }
            "autostart" => {
                let saved = self.local_model();
                json!({ "enabled": saved.get("startWithMobius") == Some(&Value::Bool(true)), "modelId": saved.get("modelId").cloned().unwrap_or(Value::Null) })
            }
            "setAutostart" => match arg(0).as_bool() {
                Some(on) => {
                    if self.save_local_model(&[("startWithMobius", json!(on))]) { json!({ "ok": true }) } else { failed("That could not be saved.") }
                }
                None => failed("That could not be saved."),
            },
            "mainHere" => self.main_here(),
            "stop" => models.stop(),
            "engine" => models.engine(),
            "installEngine" => models.install_engine(),
            "cancelEngine" => {
                models.cancel_engine();
                Value::Null
            }
            _ => return Err(BridgeError::NotAvailable(format!("models.{method} is not available in this build yet."))),
        })
    }

    /// What makes pictures (or shots) on this computer, started: its address. The other rests meanwhile when it is not at
    /// work, so one model has the graphics card.
    fn on_card(&self, shots: bool, model: &str) -> Result<crate::making::images::Service, String> {
        let (device, other) = if shots { (&self.device_clips, &self.device_pictures) } else { (&self.device_pictures, &self.device_clips) };
        // Even when the card has room for both: loaded, each also holds up to 10 GB of ordinary memory.
        if device.makes() {
            crate::model::model_memory::Loads::rest(&**other);
            crate::model::model_memory::Loads::rest(&*self.device_models);
        }
        let address = device.url().ok_or(if shots { "Making shots on this computer is not set up. Set it up in Video, under Make a shot." } else { "Making pictures on this computer is not set up. Set it up in Photo, under Make pictures." })??;
        Ok(crate::making::images::Service { gateway: crate::making::on_card::HERE.to_owned(), address, key: None, model: model.to_owned() })
    }

    /// A 3D model asked for from pictures, for a scene, and followed until it is kept with the scene's files.
    pub(super) fn make_model(&self, path: &str, ask: &crate::apps::three_d::model_make::Ask) -> Result<Value, String> {
        let home = self.scene_home(path)?;
        if self.device_models.makes() {
            crate::model::model_memory::Loads::rest(&*self.device_pictures);
            crate::model::model_memory::Loads::rest(&*self.device_clips);
        }
        let held = self.device_models.at_work();
        let address = self.device_models.url().ok_or("Making 3D models on this computer is not set up yet. Set it up in 3D, under Make a model.")??;
        home.films.make_project(&home.project)?;
        let take = crate::apps::three_d::model_make::start(&home.films, &home.project, &address, ask)?;
        let every = std::time::Duration::from_millis(if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) { 100 } else { 2_000 });
        let (emit, following, path) = (self.emit.clone(), take.clone(), path.to_owned());
        emit("mobius:scene-shots", json!({ "path": path }));
        std::thread::spawn(move || {
            let _held = held;
            crate::apps::three_d::model_make::follow(&home.films, &home.project, &following, &address, every, &|| emit("mobius:scene-shots", json!({ "path": path })));
        });
        Ok(take)
    }

    /// A model made for a scene, as base64.
    pub(super) fn model_file(&self, path: &str, file: &str) -> Result<Value, String> {
        use base64::Engine as _;
        let home = self.scene_home(path)?;
        let bytes = std::fs::read(home.films.made_path(&home.project, file)?).map_err(|e| e.to_string())?;
        Ok(json!({ "ok": true, "base64": base64::engine::general_purpose::STANDARD.encode(bytes) }))
    }

    /// Where a new shot (or a song) is made: `gateway`'s address and key, for `model`, if it may be asked.
    pub(super) fn shot_service(&self, gateway: &str, model: &str) -> Result<crate::making::images::Service, String> {
        let to = self.shot_service_known(gateway, model)?;
        self.only_here.may_ask(&to.address, crate::model::providers::find(gateway).map_or(gateway, |p| p.name))?;
        Ok(to)
    }

    /// As `shot_service`, to fetch what was already asked for and paid. Nothing of the person's is sent for that, so
    /// "Only this computer" does not lose it.
    fn shot_service_known(&self, gateway: &str, model: &str) -> Result<crate::making::images::Service, String> {
        if gateway == crate::making::on_card::HERE {
            return self.on_card(true, model);
        }
        let provider = crate::model::providers::find(gateway).ok_or("The video model's gateway is not known.")?;
        let key = self.providers.key(gateway);
        if provider.needs_key && key.is_none() {
            return Err(format!("The key for {} is gone. Add it again in Settings, AI services.", provider.name));
        }
        let address = self.providers.address(gateway).ok_or("The video model's gateway has no address.")?;
        Ok(crate::making::images::Service { gateway: gateway.to_owned(), address, key, model: model.to_owned() })
    }

    /// Keeps what makes shots on this computer from being stopped, from before it starts until the shot is done.
    fn shot_at_work(&self, gateway: &str) -> Option<crate::sound::sound_local::AtWork> {
        (gateway == crate::making::on_card::HERE).then(|| self.device_clips.at_work())
    }

    /// Asks for a shot for a Video project, with the model chosen, and follows it until its film is with the footage.
    pub(super) fn make_shot(&self, project: &str, ask: &crate::making::shots::Ask, by: &'static str) -> Result<Value, String> {
        let chosen = self.providers_call("videoModels", &[])["chosen"].as_str().unwrap_or("").to_owned();
        let (gateway, model) = chosen.split_once('|').ok_or("No service that makes video is connected. OpenRouter, Google Gemini and xAI do: add a key in Settings, AI services.")?;
        let at_work = self.shot_at_work(gateway);
        let to = self.shot_service(gateway, model)?;
        let take = crate::making::shots::start(&self.video, project, &to, ask)?;
        self.follow_shot(ShotHome { films: mobius_workspace::video::Video::new(self.data_dir.join("workspace")), project: project.to_owned(), scene: None }, take.clone(), to, by, at_work);
        (self.emit)("mobius:shots-changed", json!({ "project": project }));
        Ok(take)
    }

    /// Where a scene's finished shots are kept: with its files, as a Video project's are.
    fn scene_home(&self, path: &str) -> Result<ShotHome, String> {
        let (folder, project) = self.scene.as_project(path)?;
        Ok(ShotHome { films: mobius_workspace::video::Video::in_folder(self.data_dir.join("workspace"), &folder), project, scene: Some(path.to_owned()) })
    }

    /// Finishing a shot of a 3D scene: its film sent to a model that keeps the move and makes the look.
    pub(super) fn finish_shot(&self, path: &str, model: &str, film: &crate::making::shots::Film, from: &Value) -> Result<Value, String> {
        let (gateway, model) = model.split_once('|').ok_or("Choose what to finish it with.")?;
        let at_work = self.shot_at_work(gateway);
        let to = self.shot_service(gateway, model)?;
        let home = self.scene_home(path)?;
        home.films.make_project(&home.project)?;
        let take = crate::making::shots::start_film(&home.films, &home.project, &to, film, from)?;
        self.follow_shot(home, take.clone(), to, "person", at_work);
        (self.emit)("mobius:scene-shots", json!({ "path": path }));
        Ok(take)
    }

    pub(super) fn scene_takes(&self, path: &str) -> Result<Value, String> {
        let home = self.scene_home(path)?;
        if home.films.project(&home.project).is_err() {
            return Ok(json!({ "ok": true, "takes": [] }));
        }
        let takes = crate::making::shots::takes(&home.films, &home.project)?;
        self.follow_again(&takes, || self.scene_home(path));
        Ok(json!({ "ok": true, "takes": takes }))
    }

    pub(super) fn forget_scene_take(&self, path: &str, id: &str) -> Result<Value, String> {
        let home = self.scene_home(path)?;
        crate::making::shots::forget(&home.films, &home.project, id)?;
        (self.emit)("mobius:scene-shots", json!({ "path": path }));
        Ok(json!({ "ok": true }))
    }

    /// A finished shot put with a Video project's footage. Answers with the take as it is there.
    pub(super) fn scene_take_to(&self, path: &str, id: &str, project: &str) -> Result<Value, String> {
        let home = self.scene_home(path)?;
        let take = crate::making::shots::copy(&home.films, &home.project, id, &self.video, project)?;
        (self.emit)("mobius:shots-changed", json!({ "project": project }));
        (self.emit)("mobius:video-changed", json!({ "project": project, "by": "person" }));
        Ok(json!({ "ok": true, "take": take }))
    }

    /// A scene's finished shot, for playing.
    pub(super) fn scene_clip(&self, path: &str, clip: &str) -> Result<std::path::PathBuf, String> {
        let home = self.scene_home(path)?;
        home.films.clip_path(&home.project, clip)
    }

    fn follow_again(&self, takes: &[Value], home: impl Fn() -> Result<ShotHome, String>) {
        for take in takes.iter().filter(|t| t["state"] == "making") {
            // What this computer was making stopped with Mobius: there is nothing to ask after.
            if take["service"] == crate::making::on_card::HERE {
                if let Ok(home) = home() {
                    crate::making::shots::lost(&home.films, &home.project, take);
                }
                continue;
            }
            if let (Ok(home), Ok(to)) = (home(), self.shot_service_known(take["service"].as_str().unwrap_or(""), take["model"].as_str().unwrap_or(""))) {
                self.follow_shot(home, take.clone(), to, "person", None);
            }
        }
    }

    fn follow_shot(&self, home: ShotHome, take: Value, to: crate::making::images::Service, by: &'static str, at_work: Option<crate::sound::sound_local::AtWork>) {
        let every = std::time::Duration::from_millis(if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) { 100 } else { 10_000 });
        let emit = self.emit.clone();
        let every = if to.gateway == crate::making::on_card::HERE { every.min(std::time::Duration::from_secs(2)) } else { every };
        std::thread::spawn(move || {
            let _at_work = at_work;
            crate::making::shots::follow(&home.films, &home.project, &take, &to, every, &|| {
                if let Some(path) = &home.scene {
                    emit("mobius:scene-shots", json!({ "path": path }));
                    return;
                }
                emit("mobius:shots-changed", json!({ "project": home.project }));
                emit("mobius:video-changed", json!({ "project": home.project, "by": by }));
            });
        });
    }

    /// The shots made for a project. Any still being made from before Mobius was last closed are asked after again.
    pub(super) fn shot_takes(&self, project: &str) -> Result<Value, String> {
        let takes = crate::making::shots::takes(&self.video, project)?;
        self.follow_again(&takes, || Ok(ShotHome { films: mobius_workspace::video::Video::new(self.data_dir.join("workspace")), project: project.to_owned(), scene: None }));
        Ok(json!({ "ok": true, "takes": takes }))
    }

    /// Shots asked for before Mobius was last closed: the service keeps them for a short while only, so they are fetched
    /// without waiting for Video or 3D to be opened.
    pub fn resume_shots(self: &std::sync::Arc<Self>) {
        let bridge = std::sync::Arc::clone(self);
        std::thread::spawn(move || {
            for project in bridge.video.projects_making() {
                let _ = bridge.shot_takes(&project);
            }
            for scene in bridge.scene.pages_with(mobius_workspace::video::MADE) {
                let _ = bridge.scene_takes(&scene);
            }
        });
    }

    /// Mobius making a shot for a film.
    pub(super) fn shot_tool(&self, args: &Value) -> Result<String, String> {
        let text = |k: &str| args.get(k).and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty());
        let project = text("project").ok_or("project must name a Video project")?;
        let picture = |k: &str| {
            text(k).map(|path| self.photos.read_as(path.strip_prefix("photos/").unwrap_or(path), false).map(|r| r["dataUrl"].as_str().unwrap_or("").to_owned()).map_err(|e| format!("{path}: {e}"))).transpose()
        };
        let chosen = self.providers_call("videoModels", &[])["chosen"].as_str().unwrap_or("").to_owned();
        let model = chosen.split_once('|').and_then(|(g, m)| crate::making::shots::find(g, m));
        // The nearest length the model makes.
        let wanted = args.get("seconds").and_then(Value::as_u64).unwrap_or(6);
        let seconds = model.and_then(|m| m.seconds.iter().copied().min_by_key(|s| u64::from(*s).abs_diff(wanted))).unwrap_or(6);
        let ask = crate::making::shots::Ask {
            words: text("prompt").ok_or("prompt must describe the shot")?.to_owned(),
            seconds,
            shape: text("shape").unwrap_or("16:9").to_owned(),
            sound: args.get("sound").and_then(Value::as_bool).unwrap_or(true),
            first: picture("starts_on")?,
            last: picture("ends_on")?,
        };
        let take = self.make_shot(project, &ask, "assistant")?;
        Ok(format!("{} is making a {seconds} second shot for {project}, about ${:.2}. It takes a minute or more, and then its clip is in the project's footage: video.clips shows it.", take["label"].as_str().unwrap_or("The model"), take["about"].as_f64().unwrap_or(0.0)))
    }

    /// The image model chosen in Settings, Models, Pictures: its gateway's address and key, and its name there now.
    pub(super) fn image_model(&self) -> Result<crate::making::images::Service, String> {
        let choice = lock(&self.preferences).get()["imageModel"].as_str().unwrap_or("").to_owned();
        let (id, model) = choice.split_once('|').ok_or("No image model is chosen. The person can choose one in Settings, Models, Pictures.")?;
        if id == crate::making::on_card::HERE {
            return self.on_card(false, model);
        }
        let provider = crate::model::providers::find(id).ok_or("The image model's gateway is not known.")?;
        let key = self.providers.key(id);
        if provider.needs_key && key.is_none() {
            return Err(format!("The key for {} is gone. The person can add it again in Settings, AI services.", provider.name));
        }
        let address = self.providers.address(id).ok_or("The image model's gateway has no address.")?;
        self.only_here.may_ask(&address, provider.name).map_err(|e| format!("{e} Pictures can be made on this computer: set that up in Photo, under Make pictures."))?;
        Ok(crate::making::images::Service { gateway: id.to_owned(), address, key, model: crate::making::images::current(id, model).to_owned() })
    }

    /// Makes a picture and keeps it in `album` at once, so nothing paid for is lost, with its words, model and cost beside
    /// it. Answers with where it is and what it cost.
    pub(super) fn make_picture(&self, prompt: &str, name: Option<&str>, shape: &str, album: &str, references: &[String], by: &str) -> Result<(String, Option<f64>), String> {
        // From before it starts, so nothing stops it in between.
        let _at_work = lock(&self.preferences).get()["imageModel"].as_str().is_some_and(|m| m.split_once('|').is_some_and(|(id, _)| id == crate::making::on_card::HERE)).then(|| self.device_pictures.at_work());
        let to = self.image_model()?;
        let picture = crate::making::images::generate(&to, prompt, shape, references)?;
        let album = mobius_workspace::notes::file_name_for(album);
        {
            // Several are made at once: only one of them makes the album, and none takes another's name.
            static KEEPING: std::sync::Mutex<()> = std::sync::Mutex::new(());
            let _one = lock(&KEEPING);
            if !self.photos.albums()?.as_array().is_some_and(|a| a.iter().any(|x| x["name"] == album.as_str())) {
                self.photos.create_album(&album)?;
            }
            let kept = self.photos.add(&album, &crate::making::images::file_name(name, prompt, picture.ext), &picture.data)?;
            let path = kept["path"].as_str().unwrap_or("").to_owned();
            // The picture is what matters: it stays even if the note beside it could not be written.
            let _ = self.photos.save_edits(&path, &crate::making::images::made_note(&to, prompt, shape, picture.cost), None);
            (self.emit)("mobius:photos-changed", json!({ "path": path, "by": by }));
            Ok((path, picture.cost))
        }
    }

    /// Mobius making a picture and keeping it in Photo.
    pub(super) fn image_tool(&self, args: &Value) -> Result<String, String> {
        let text = |k: &str| args.get(k).and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty());
        let prompt = text("prompt").filter(|p| p.len() <= 4000).ok_or("prompt must describe the picture")?;
        let like: Vec<&str> = args.get("like").and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
        let mut references = Vec::new();
        for path in like {
            let read = self.photos.read_as(path.strip_prefix("photos/").unwrap_or(path), false).map_err(|e| format!("{path}: {e}"))?;
            references.push(read["dataUrl"].as_str().unwrap_or("").to_owned());
        }
        let (path, cost) = self.make_picture(prompt, text("name"), text("shape").unwrap_or("square"), text("album").unwrap_or("Made by Mobius"), &references, "assistant")?;
        let cost = cost.map(|c| if c > 0.0 { format!(" It cost ${c:.3}.") } else { " It was made on this computer, for nothing.".into() }).unwrap_or_default();
        Ok(format!("Made the picture and kept it in Photo as photos/{path}.{cost}"))
    }

    /// Point a provider at a local fake server. Does nothing unless the test hooks are on.
    pub fn redirect_provider_for_tests(&self, id: &str, url: &str) {
        if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            self.providers.redirect_for_tests(id, url);
        }
    }

    /// A model of a plan signed in to or of a service with a key, as the preferences keep it, or why it cannot be used.
    fn model_elsewhere(&self, id: &str, model: &str) -> Result<String, String> {
        if crate::model::providers::find_subscription(id).is_some() {
            let plan = crate::model::providers::find_subscription(id).map_or(&[][..], crate::model::providers::subscription_models);
            return if plan.iter().any(|(m, _)| *m == model) { Ok(format!("{id}|{model}")) } else { Err("That model isn't offered on that plan.".to_owned()) };
        }
        let provider = crate::model::providers::find(id).ok_or("That gateway is not known.")?;
        if provider.voice_only {
            return Err(format!("{} is for voice only.", provider.name));
        }
        if provider.needs_key && self.providers.key(id).is_none() {
            return Err(format!("Add a key for {} first.", provider.name));
        }
        Ok(format!("{id}|{model}"))
    }

    /// A model kept in the preferences as `gateway|model`, with its gateway's address and key. None when there is none,
    /// its key has gone, or it is a model on this computer that is not running.
    pub(super) fn model_chosen(&self, choice: &str) -> Option<QuickModel> {
        let (id, model) = choice.split_once('|')?;
        if id == "local" {
            return quick_from(&self.models.get()?.status()["runtime"], model);
        }
        let elsewhere = |base_url: String, key| QuickModel { base_url, model: model.to_owned(), key, here: false };
        // The person's own server, at an address no service has: only while it is the one in use, where its key is.
        if id == "server" {
            let (base, _, key) = self.agent.current_server();
            return (!base.is_empty() && self.providers.id_for_address(&base).is_none() && !crate::model::providers::SUBSCRIPTIONS.iter().any(|s| base.eq_ignore_ascii_case(s.address))).then(|| elsewhere(base, key));
        }
        // A plan's sign-in is the plan's own (its app, or a token the agent asks for when it calls).
        if let Some(plan) = crate::model::providers::find_subscription(id) {
            return Some(elsewhere(plan.address.to_owned(), None));
        }
        let provider = crate::model::providers::find(id)?;
        let key = self.providers.key(id);
        if provider.needs_key && key.is_none() {
            return None;
        }
        Some(elsewhere(self.providers.address(id)?, key))
    }

    /// Hand the agent the quick model kept in the preferences, with its gateway's address and key. A gateway whose
    /// key has gone leaves the chat model to do the quick jobs.
    pub fn restore_quick(&self) -> Value {
        let choice = lock(&self.preferences).get()["quickModel"].as_str().unwrap_or("").to_owned();
        let quick = self.model_chosen(&choice);
        let newly_here = quick.as_ref().is_some_and(|q| q.here) && self.agent.quick() != quick;
        let result = self.agent.set_quick(quick);
        if newly_here {
            self.agent.warm_quick(&self.instructions());
        }
        result
    }

    pub fn provider_address(&self, id: &str) -> Option<String> {
        self.providers.address(id)
    }

    /// Everything the composer's model picker offers, grouped by where it runs: plans you are signed in to,
    /// providers with a key, the models on this computer, and the server in use when it is none of those. Each
    /// provider's list is asked for at the same time; one that does not answer shows its problem instead.
    pub(super) fn model_catalog(&self) -> Value {
        let base = self.agent.base_url();
        let (_, current_model, _) = self.agent.current_server();
        let p = &self.providers;
        let claude_command = lock(&self.claude_command).clone();
        let antigravity_command = self.antigravity.command();
        let chatgpt = lock(&self.chatgpt).clone();
        let local_runtime = self.models.get().map(|m| m.status()).unwrap_or(Value::Null);
        let local = self.models.get().map(|m| m.local()).unwrap_or_else(|| json!([]));
        let keyed: Vec<(&'static str, &'static str, String, Option<String>)> = crate::model::providers::CATALOG
            .iter()
            .filter(|prov| !prov.voice_only)
            .filter_map(|prov| {
                let address = p.address(prov.id)?;
                let key = p.key(prov.id);
                let active = p.id_for_address(&base) == Some(prov.id);
                (key.is_some() || (!prov.needs_key && active)).then_some((prov.id, prov.name, address, key))
            })
            .collect();
        let (subscriptions, providers) = std::thread::scope(|scope| {
            let subs: Vec<_> = crate::model::providers::SUBSCRIPTIONS
                .iter()
                .map(|s| {
                    let (command, chatgpt, copilot, antigravity_command) = (claude_command.clone(), chatgpt.clone(), self.copilot.clone(), antigravity_command.clone());
                    scope.spawn(move || {
                        let signed_in = match s.address {
                            crate::model::providers::CHATGPT_ADDRESS => chatgpt.status()["signedIn"] == true,
                            crate::model::providers::COPILOT_ADDRESS => copilot.token().is_some(),
                            // Asking the CLI starts it, so the picker only checks that it is installed.
                            crate::model::providers::ANTIGRAVITY_ADDRESS => mobius_claude::antigravity::find(antigravity_command.as_deref()).is_some(),
                            _ => mobius_claude::cli::status(command.as_deref())["signedIn"] == true,
                        };
                        (s, signed_in)
                    })
                })
                .collect();
            let provs: Vec<_> = keyed.iter().map(|(id, name, address, key)| scope.spawn(move || (*id, *name, address.clone(), match self.only_here.may_reach(address, name) {
                Ok(()) => AgentService::models_at(address, key),
                Err(_) => failed("Only this computer is on, so this one is not asked."),
            }))).collect();
            (subs.into_iter().filter_map(|h| h.join().ok()).collect::<Vec<_>>(), provs.into_iter().filter_map(|h| h.join().ok()).collect::<Vec<_>>())
        });
        let mut groups = Vec::new();
        let mut matched = false;
        for (s, signed_in) in subscriptions {
            let active = base.eq_ignore_ascii_case(s.address);
            matched |= active;
            if signed_in || active {
                let kept = self.only_here.is_on();
                let models: Vec<Value> = crate::model::providers::subscription_models(s).iter().filter(|_| !kept).collect::<Vec<_>>().iter().map(|(id, label)| json!({ "id": id, "label": label })).collect();
                groups.push(json!({ "kind": "subscription", "id": s.id, "name": s.name, "address": s.address, "active": active, "models": models, "error": if kept { json!("Only this computer is on, so this one is not asked.") } else if signed_in { Value::Null } else { json!("Signed out. Sign in again in Settings > Providers.") } }));
            }
        }
        for (id, name, address, listed) in providers {
            let active = p.id_for_address(&base) == Some(id);
            matched |= active;
            let ok = listed.get("ok") == Some(&Value::Bool(true));
            let models: Vec<Value> = if ok { listed["models"].as_array().cloned().unwrap_or_default().into_iter().map(|m| json!({ "id": m, "label": m })).collect() } else { Vec::new() };
            groups.push(json!({ "kind": "provider", "id": id, "name": name, "address": address, "active": active, "models": models, "error": if ok { Value::Null } else { listed.get("error").cloned().unwrap_or(Value::Null) } }));
        }
        let running_base = local_runtime.pointer("/runtime/baseUrl").and_then(Value::as_str).unwrap_or("");
        let running_id = local_runtime.pointer("/runtime/modelId").and_then(Value::as_str).unwrap_or("");
        let local_active = !running_base.is_empty() && running_base.trim_end_matches('/').eq_ignore_ascii_case(base.trim_end_matches('/'));
        matched |= local_active;
        let local_models: Vec<Value> = local
            .as_array()
            .into_iter()
            .flatten()
            .filter(|e| e.pointer("/assessment/fit").and_then(Value::as_str) != Some("too_big"))
            .filter_map(|e| {
                let id = e.pointer("/model/id")?.as_str()?;
                let file = e.pointer("/model/file")?.as_str()?;
                Some(json!({ "id": id, "label": file.trim_end_matches(".gguf"), "current": local_active && id == running_id }))
            })
            .collect();
        if !local_models.is_empty() {
            groups.push(json!({ "kind": "local", "id": "local", "name": "This computer", "active": local_active, "models": local_models, "error": null }));
        }
        if !matched && !base.is_empty() {
            let listed = self.agent.models();
            let ok = listed.get("ok") == Some(&Value::Bool(true));
            let models: Vec<Value> = if ok { listed["models"].as_array().cloned().unwrap_or_default().into_iter().map(|m| json!({ "id": m, "label": m })).collect() } else { Vec::new() };
            groups.push(json!({ "kind": "server", "id": "server", "name": "This server", "active": true, "models": models, "error": if ok { Value::Null } else { listed.get("error").cloned().unwrap_or(Value::Null) } }));
        }
        // The model in use is always shown, even when its provider cannot list its models right now.
        for group in &mut groups {
            if group["active"] == true && group["kind"] != "local" && !current_model.is_empty() && !group["models"].as_array().is_some_and(|m| m.iter().any(|m| m["id"] == current_model.as_str())) {
                if let Some(list) = group["models"].as_array_mut() {
                    list.insert(0, json!({ "id": current_model, "label": current_model }));
                }
            }
        }
        json!({ "current": current_model, "groups": groups })
    }

    pub(super) fn providers_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let p = &self.providers;
        let changed = || (self.emit)("mobius:providers-changed", Value::Null);
        // Subscriptions (sign in, no key) go first, but the quick model is chosen the same way for plans and gateways.
        if let Some(sub) = text(0).and_then(crate::model::providers::find_subscription).filter(|_| method != "useQuick" && method != "useLive") {
            if sub.address == crate::model::providers::CHATGPT_ADDRESS {
                return self.chatgpt_call(method, sub, text(1));
            }
            if sub.address == crate::model::providers::COPILOT_ADDRESS {
                return self.copilot_call(method, sub, text(1));
            }
            if sub.address == crate::model::providers::ANTIGRAVITY_ADDRESS {
                return self.antigravity_call(method, sub);
            }
            return match method {
                "accountStatus" => {
                    let command = lock(&self.claude_command).clone();
                    let mut status = mobius_claude::cli::status(command.as_deref());
                    status["active"] = json!(self.agent.base_url().eq_ignore_ascii_case(sub.address));
                    status
                }
                "signIn" => self.sign_in(sub.id),
                "models" => json!({ "ok": true, "models": mobius_claude::frames::MODELS.iter().map(|(id, _)| *id).collect::<Vec<_>>() }),
                "use" => {
                    let Some(model) = text(1).map(str::trim).filter(|m| !m.is_empty()) else { return failed("Choose a model.") };
                    if !mobius_claude::frames::MODELS.iter().any(|(id, _)| *id == model) && !model.starts_with("claude-") {
                        return failed("That is not a Claude model.");
                    }
                    if let Err(e) = self.keep_own_server() {
                        return failed(e);
                    }
                    let result = self.agent.use_endpoint(sub.address, model, None);
                    changed();
                    (self.emit)("mobius:agent-settings", self.agent.settings());
                    result
                }
                // A plan you sign in to as the second model: its own app keeps the sign-in, so there is no key here.
                "useFallback" => {
                    let Some(model) = text(1).map(str::trim).filter(|m| !m.is_empty()) else { return failed("Choose a model.") };
                    let result = self.agent.use_fallback(Some((sub.address, model, None)));
                    (self.emit)("mobius:agent-settings", self.agent.settings());
                    result
                }
                _ => failed("unknown"),
            };
        }
        match method {
            "catalog" => self.model_catalog(),
            "accounts" => Value::Array(crate::model::providers::SUBSCRIPTIONS.iter().map(|s| json!({ "id": s.id, "name": s.name, "note": s.note, "active": self.agent.base_url().eq_ignore_ascii_case(s.address), "kind": s.kind, "models": crate::model::providers::subscription_models(s).iter().map(|(id, label)| json!({ "id": id, "label": label })).collect::<Vec<_>>() })).collect()),
            "list" => {
                let mut listed = p.list(&self.agent.base_url());
                let hf = lock(&self.hf_sign_in).available();
                for row in listed.as_array_mut().into_iter().flatten() {
                    if row["id"] == "huggingface" {
                        row["canSignIn"] = json!(hf);
                    }
                }
                listed
            }
            // Sign in on the service's own page instead of pasting a key: the key it gives is kept like a pasted one.
            "keySignIn" => {
                let Some(id) = text(0).filter(|id| *id == crate::model::providers::KEY_SIGN_IN || *id == "huggingface") else {
                    return failed("That gateway has no sign-in. Add its key instead.");
                };
                let id = id.to_owned();
                let (providers, emit) = (self.providers.clone(), self.emit.clone());
                let done: crate::sign_in::key_sign_in::Done = Arc::new(move |result| {
                    if let Ok(key) = result
                        && let Err(e) = providers.set_key(&id, &key)
                    {
                        eprintln!("[providers] the signed-in key could not be kept: {e}");
                    }
                    emit("mobius:providers-changed", Value::Null);
                });
                if text(0) == Some("huggingface") {
                    return match lock(&self.hf_sign_in).clone().start(done) {
                        Ok((url, code)) => json!({ "ok": true, "url": url, "code": code }),
                        Err(e) => failed(e),
                    };
                }
                match lock(&self.key_sign_in).clone().start(done) {
                    Ok(url) => json!({ "ok": true, "url": url }),
                    Err(e) => failed(e),
                }
            }
            "keySignInStatus" => {
                if text(0) == Some("huggingface") { lock(&self.hf_sign_in).status() } else { lock(&self.key_sign_in).status() }
            }
            // The model for quick jobs (the Act mode's reviewer, Triage's sorting): a gateway's model, a model of a
            // plan signed in to (Haiku on the Claude subscription), or 'none' for the chat model.
            // One run on this computer is started, and the chat model stands in until it has loaded.
            "useQuick" => {
                let before = self.quick_here();
                let choice = match (text(0), text(1).map(str::trim)) {
                    (Some("none"), _) => String::new(),
                    (Some("local"), Some(model)) if agent::is_model_name(model) => {
                        if let Err(e) = self.only_one_runs(self.live_here(), model, "Live").and_then(|()| self.use_quick_here(model)) {
                            return failed(e);
                        }
                        format!("local|{model}")
                    }
                    (Some(id), Some(model)) if !model.is_empty() => match self.model_elsewhere(id, model) {
                        Ok(choice) => choice,
                        Err(e) => return failed(e),
                    },
                    _ => return failed("Choose a model."),
                };
                if !lock(&self.preferences).set(&json!({ "quickModel": choice.as_str() })) {
                    return failed("That model cannot be used.");
                }
                if let Some(id) = before.filter(|id| choice != format!("local|{id}") && self.live_here().as_ref() != Some(id)) {
                    self.stop_quick_here(&id);
                }
                let result = self.restore_quick();
                (self.emit)("mobius:preferences-changed", lock(&self.preferences).get());
                result
            }
            // The model for Live, while it listens: the same choices, or 'none' for the chat's own.
            "useLive" => {
                let before = self.live_here();
                let choice = match (text(0), text(1).map(str::trim)) {
                    (Some("none"), _) => String::new(),
                    (Some("local"), Some(model)) if agent::is_model_name(model) => {
                        if let Err(e) = self.use_live_here(model) {
                            return failed(e);
                        }
                        format!("local|{model}")
                    }
                    (Some(id), Some(model)) if !model.is_empty() => match self.model_elsewhere(id, model) {
                        Ok(choice) => choice,
                        Err(e) => return failed(e),
                    },
                    _ => return failed("Choose a model."),
                };
                if !lock(&self.preferences).set(&json!({ "liveModel": choice.as_str() })) {
                    return failed("That model cannot be used.");
                }
                if let Some(id) = before.filter(|id| choice != format!("local|{id}") && self.quick_here().as_ref() != Some(id)) {
                    self.stop_quick_here(&id);
                }
                (self.emit)("mobius:preferences-changed", lock(&self.preferences).get());
                json!({ "ok": true })
            }
            // Settings, Models, Pictures: the image models on gateways with a key, and choosing one.
            "imageModels" => {
                let here = self.device_pictures.makes().then_some((&crate::making::images::HERE, crate::making::on_card::HERE_NAME));
                let choices: Vec<Value> = here
                    .into_iter()
                    .chain(crate::making::images::MODELS.iter().filter_map(|m| crate::model::providers::find(m.gateway).filter(|g| !g.needs_key || p.key(m.gateway).is_some()).map(|g| (m, g.name))))
                    .map(|(m, name)| json!({ "gateway": m.gateway, "gatewayName": name, "model": m.id, "label": m.label, "about": m.about, "references": m.references }))
                    .collect();
                // One chosen before its service closed it reads as the model that is used in its place.
                let chosen = lock(&self.preferences).get()["imageModel"].as_str().unwrap_or("").to_owned();
                let chosen = chosen.split_once('|').map(|(id, model)| format!("{id}|{}", crate::making::images::current(id, model))).unwrap_or_default();
                json!({ "choices": choices, "chosen": chosen })
            }
            // Settings, Models, Video, and Make a shot: the models that make shots on gateways with a key.
            "videoModels" => {
                let here = self.device_clips.makes().then_some((&crate::making::shots::HERE, crate::making::on_card::HERE_NAME));
                let choices: Vec<Value> = here
                    .into_iter()
                    .chain(crate::making::shots::MODELS.iter().filter_map(|m| crate::model::providers::find(m.gateway).filter(|g| !g.needs_key || p.key(m.gateway).is_some()).map(|g| (m, g.name))))
                    .map(|(m, name)| json!({ "gateway": m.gateway, "gatewayName": name, "model": m.id, "label": m.label, "seconds": m.seconds, "shapes": m.shapes, "silent": m.silent, "sound": m.sound, "ends": m.ends }))
                    .collect();
                let chosen = lock(&self.preferences).get()["videoModel"].as_str().unwrap_or("").to_owned();
                let key = |c: &Value| format!("{}|{}", c["gateway"].as_str().unwrap_or(""), c["model"].as_str().unwrap_or(""));
                let chosen = choices.iter().map(key).find(|k| *k == chosen).or_else(|| choices.first().map(key)).unwrap_or_default();
                let followers: Vec<Value> = crate::making::shots::FOLLOWERS
                    .iter()
                    .filter_map(|m| crate::model::providers::find(m.gateway).filter(|g| !g.needs_key || p.key(m.gateway).is_some()).map(|g| json!({ "gateway": m.gateway, "gatewayName": g.name, "model": m.id, "label": m.label, "longest": m.longest, "second": m.second, "pictures": m.pictures })))
                    .collect();
                json!({ "choices": choices, "chosen": chosen, "followers": followers })
            }
            "useVideo" => {
                let (Some(id), Some(model)) = (text(0), text(1).map(str::trim)) else { return failed("Choose a model.") };
                if id == crate::making::on_card::HERE {
                    if !self.device_clips.makes() {
                        return failed("Set it up on this computer first.");
                    }
                } else {
                    let Some(provider) = crate::model::providers::find(id).filter(|_| crate::making::shots::find(id, model).is_some()) else { return failed("That model does not make shots here.") };
                    if provider.needs_key && p.key(id).is_none() {
                        return failed(format!("Add a key for {} first.", provider.name));
                    }
                }
                if !lock(&self.preferences).set(&json!({ "videoModel": format!("{id}|{model}") })) {
                    return failed("That model cannot be used.");
                }
                (self.emit)("mobius:preferences", lock(&self.preferences).get());
                json!({ "ok": true })
            }
            "useImages" => {
                let choice = match (text(0), text(1).map(str::trim)) {
                    (Some("none"), _) => String::new(),
                    (Some(crate::making::on_card::HERE), _) => {
                        if !self.device_pictures.makes() {
                            return failed("Set it up on this computer first.");
                        }
                        format!("{}|{}", crate::making::on_card::HERE, crate::making::on_card::PICTURE_MODEL)
                    }
                    (Some(id), Some(model)) if !model.is_empty() => {
                        let Some(provider) = crate::model::providers::find(id) else { return failed("That gateway is not known.") };
                        if provider.needs_key && p.key(id).is_none() {
                            return failed(format!("Add a key for {} first.", provider.name));
                        }
                        format!("{id}|{model}")
                    }
                    _ => return failed("Choose a model."),
                };
                if !lock(&self.preferences).set(&json!({ "imageModel": choice })) {
                    return failed("That model cannot be used.");
                }
                (self.emit)("mobius:preferences-changed", lock(&self.preferences).get());
                json!({ "ok": true })
            }
            // Settings, Models, Hearing: the listening models on gateways with a key, those of a gateway that says which
            // of its models take sound (OpenRouter, a llama.cpp server running here), and choosing one, another or none.
            "hearingModels" => {
                use crate::sound::hearing::{HERE, MODELS, OWN, models_at};
                let ready: Vec<&crate::model::providers::Provider> = crate::model::providers::CATALOG.iter().filter(|g| !g.voice_only && (!g.needs_key || p.key(g.id).is_some())).collect();
                let choice = |id: &str, name: &str, model: &str, label: &str| json!({ "gateway": id, "gatewayName": name, "model": model, "label": label });
                // The one on this computer comes first, where its program is published for this computer.
                let status = self.device_listener.status();
                let mut choices: Vec<Value> = (status["available"] == true || status["state"] == "ready").then(|| choice(HERE.0, "On this computer", HERE.1, HERE.2)).into_iter().collect();
                // All asked at once, so the list waits for the slowest and not for each in turn.
                let lists: Vec<Vec<(String, String)>> = std::thread::scope(|scope| {
                    let asking: Vec<_> = ready
                        .iter()
                        .map(|g| {
                            let ask = if g.id == "openrouter" || !g.needs_key { p.address(g.id).map(|a| (a, p.key(g.id))) } else { None };
                            ask.map(|(address, key)| scope.spawn(move || models_at(&address, key.as_deref(), g.needs_key)))
                        })
                        .collect();
                    asking.into_iter().map(|a| a.and_then(|a| a.join().ok()).unwrap_or_default()).collect()
                });
                for (g, asked) in ready.iter().zip(&lists) {
                    let known = MODELS.iter().filter(|(id, _, _)| *id == g.id);
                    if asked.is_empty() {
                        choices.extend(known.map(|(_, model, label)| choice(g.id, g.name, model, label)));
                    } else {
                        choices.extend(asked.iter().map(|(model, label)| choice(g.id, g.name, model, label)));
                    }
                }
                let kept = lock(&self.preferences).get();
                let chosen = kept["hearingModel"].as_str().unwrap_or("");
                // One the person named themselves is not on the list, so it is added.
                if let Some((id, model)) = chosen.split_once('|')
                    && id != HERE.0
                    && !choices.iter().any(|c| c["gateway"] == id && c["model"] == model)
                {
                    if id == OWN {
                        choices.push(choice(OWN, "Your own server", model, model));
                    } else if let Some(g) = ready.iter().find(|g| g.id == id) {
                        choices.push(choice(id, g.name, model, model));
                    }
                }
                // Where another model may be named. Claude takes no sound.
                let services: Vec<Value> = ready.iter().filter(|g| g.id != "anthropic").map(|g| json!({ "id": g.id, "name": g.name })).chain([json!({ "id": OWN, "name": "Your own server" })]).collect();
                json!({ "choices": choices, "chosen": chosen, "services": services, "url": kept["hearingUrl"] })
            }
            "tryHearing" => match self.hearing_model().and_then(|(base, key, model)| crate::sound::hearing::ask(&base, key.as_deref(), &model, crate::sound::hearing::try_body())) {
                Ok(answer) => json!({ "ok": true, "played": crate::sound::hearing::TRY_PLAYED, "answer": answer.chars().take(400).collect::<String>() }),
                Err(e) => failed(e),
            },
            "useHearing" => {
                let choice = match (text(0), text(1).map(str::trim)) {
                    (Some("none"), _) => String::new(),
                    (Some(id), Some(model)) if (id, model) == (crate::sound::hearing::HERE.0, crate::sound::hearing::HERE.1) => format!("{id}|{model}"),
                    (Some(crate::sound::hearing::OWN), Some(model)) if !model.is_empty() => {
                        if !text(2).is_some_and(|url| lock(&self.preferences).set(&json!({ "hearingUrl": url.trim() }))) {
                            return failed("The address must start with http:// or https://.");
                        }
                        format!("{}|{model}", crate::sound::hearing::OWN)
                    }
                    (Some(id), Some(model)) if !model.is_empty() => {
                        let Some(provider) = crate::model::providers::find(id) else { return failed("That gateway is not known.") };
                        if provider.needs_key && p.key(id).is_none() {
                            return failed(format!("Add a key for {} first.", provider.name));
                        }
                        format!("{id}|{model}")
                    }
                    _ => return failed("Choose a model."),
                };
                if !lock(&self.preferences).set(&json!({ "hearingModel": choice })) {
                    return failed("That model cannot be used.");
                }
                (self.emit)("mobius:preferences-changed", lock(&self.preferences).get());
                json!({ "ok": true })
            }
            "cancelKeySignIn" => {
                if text(0) == Some("huggingface") {
                    lock(&self.hf_sign_in).cancel();
                } else {
                    lock(&self.key_sign_in).cancel();
                }
                json!({ "ok": true })
            }
            "setKey" => match (text(0), text(1)) {
                (Some(id), Some(key)) => match p.set_key_at(id, key, text(2)) {
                    Ok(storage) => {
                        let _ = self.restore_quick();
                        changed();
                        json!({ "ok": true, "storage": storage })
                    }
                    Err(e) => failed(e),
                },
                _ => failed("That key cannot be saved."),
            },
            "removeKey" => {
                if let Some(id) = text(0)
                    && let Some(address) = p.address(id)
                {
                    p.remove_key(id);
                    self.agent.drop_key_for(&address);
                    let _ = self.restore_quick();
                    changed();
                    (self.emit)("mobius:agent-settings", self.agent.settings());
                }
                Value::Null
            }
            "models" => {
                let Some((id, address)) = text(0).and_then(|id| p.address(id).map(|a| (id, a))) else { return failed("That provider is not known.") };
                let needs_key = crate::model::providers::find(id).is_some_and(|x| x.needs_key);
                let key = p.key(id);
                if needs_key && key.is_none() {
                    return failed("Add a key for this provider first.");
                }
                AgentService::models_at(&address, &key)
            }
// The second model, from a gateway: its address and key come from the gateway, here, and never from the window.
            "useFallback" => {
                let Some(id) = text(0) else { return failed("Choose a gateway.") };
                if id == "none" {
                    let result = self.agent.use_fallback(None);
                    (self.emit)("mobius:agent-settings", self.agent.settings());
                    return result;
                }
                let Some(model) = text(1).map(str::trim).filter(|m| !m.is_empty()) else { return failed("Choose a model.") };
                let Some(provider) = crate::model::providers::find(id) else { return failed("That gateway is not known.") };
                if provider.voice_only {
                    return failed(format!("{} is for voice only.", provider.name));
                }
                let key = p.key(id);
                if provider.needs_key && key.is_none() {
                    return failed(format!("Add a key for {} first.", provider.name));
                }
                let Some(address) = p.address(id) else { return failed("That gateway is not known.") };
                let result = self.agent.use_fallback(Some((&address, model, key)));
                (self.emit)("mobius:agent-settings", self.agent.settings());
                result
            }
            "use" => {
                let (Some(id), Some(model)) = (text(0), text(1)) else { return failed("Choose a provider and a model.") };
                let Some(provider) = crate::model::providers::find(id) else { return failed("That provider is not known.") };
                if provider.voice_only {
                    return failed(format!("{} is for voice only: choose it in Settings, Voice.", provider.name));
                }
                let key = p.key(id);
                if provider.needs_key && key.is_none() {
                    return failed(format!("Add a key for {} first.", provider.name));
                }
                let Some(address) = p.address(id) else { return failed("That provider is not known.") };
                if let Err(e) = self.keep_own_server() {
                    return failed(e);
                }
                let result = self.agent.use_endpoint(&address, model.trim(), key);
                changed();
                (self.emit)("mobius:agent-settings", self.agent.settings());
                result
            }
            _ => failed("unknown"),
        }
    }
}
