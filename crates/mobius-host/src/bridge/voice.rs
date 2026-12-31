//! Listening and speaking.
use super::*;

impl Bridge {
    /// Whether the listening model chosen is the one on this computer.
    pub(super) fn hears_here(&self) -> bool {
        lock(&self.preferences).get()["hearingModel"].as_str().is_some_and(|c| c.split_once('|').is_some_and(|(id, _)| id == crate::sound::hearing::HERE.0))
    }

    /// As `hears_here`, and when the one chosen may not be asked but the one on this computer is set up.
    pub(super) fn hears_here_now(&self) -> bool {
        self.hears_here() || (self.device_listener.ready() && self.hearing_model().is_err() && self.only_here.is_on())
    }

    /// Who listens or speaks, in the order to try them, and why the first of the others was left out. With "Only this
    /// computer" on, that is only what runs here, and Mobius's own steps in when it is set up (`own`).
    pub(super) fn voices_for<'a>(&self, first: &'a str, fallback: &'a str, url: &str, own: impl Fn() -> bool) -> (Vec<&'a str>, Option<String>) {
        let mut order = crate::sound::voice::order(first, fallback);
        if !self.only_here.is_on() {
            return (order, None);
        }
        let mut left_out = None;
        order.retain(|with| {
            let (address, who) = match *with {
                "chat" => (self.agent.base_url(), "the chat model's server"),
                "local" => (url.to_owned(), "the speech server at another address"),
                "elevenlabs" => (self.providers.address("elevenlabs").unwrap_or_default(), "ElevenLabs"),
                _ => return true,
            };
            let may = self.only_here.may_ask(&address, who);
            let keep = may.is_ok();
            left_out = left_out.take().or(may.err());
            keep
        });
        if left_out.is_some() && !order.contains(&"device") && own() {
            order.push("device");
        }
        (order, left_out)
    }

    /// The listening model chosen in Settings, AI model, Hearing: its gateway's address, key and the model.
    pub(super) fn hearing_model(&self) -> Result<(String, Option<String>, String), String> {
        let kept = lock(&self.preferences).get();
        let (id, model) = kept["hearingModel"].as_str().and_then(|c| c.split_once('|')).ok_or(crate::sound::hearing::NO_LISTENER)?;
        if id == crate::sound::hearing::OWN {
            let address = kept["hearingUrl"].as_str().unwrap_or("").to_owned();
            self.only_here.may_ask(&address, "the listening model at another address")?;
            return Ok((address, None, model.to_owned()));
        }
        let provider = crate::model::providers::find(id).ok_or("The listening model's gateway is not known.")?;
        let key = self.providers.key(id);
        if provider.needs_key && key.is_none() {
            return Err(format!("The key for {} is gone, so nothing was sent. The person can add it again in Settings, AI services.", provider.name));
        }
        let address = self.providers.address(id).ok_or("The listening model's gateway has no address.")?;
        self.only_here.may_ask(&address, provider.name)?;
        Ok((address, key, model.to_owned()))
    }

    /// Settings > Providers. A key goes in and is never given back; it is only ever sent to its provider's address.
    /// Turn a recording into words with the service chosen for listening, then its fallback. Nothing chosen says so,
    /// with `setup` so the window can point to Settings, Voice.
    /// A meeting's part names its meeting, so listening on this computer can say who spoke.
    pub(super) fn listen(&self, bytes: &[u8], mime: &str, meeting: Option<&str>) -> Value {
        let prefs = lock(&self.preferences).get();
        let s = |k: &str| prefs[k].as_str().unwrap_or("").to_owned();
        let (first, fallback, url, model) = (s("listenWith"), s("listenFallback"), s("listenUrl"), s("dictationModel"));
        let model = if model.is_empty() { "whisper-1".to_owned() } else { model };
        let mut last = json!({ "ok": false, "error": "Listening is off. Choose who listens in Settings, Voice.", "setup": true });
        let mut device_unset = None;
        let (order, left_out) = self.voices_for(&first, &fallback, &url, || self.device_voice.ready(&self.listener_used()));
        if let Some(why) = left_out {
            last = json!({ "ok": false, "error": format!("{why} Set up listening on this computer in Settings, Voice."), "setup": true });
        }
        for with in order {
            let got = match with {
                "chat" => self.agent.transcribe(bytes, mime, &model),
                // The window sends a 16 kHz WAV when this is the choice; anything else comes back with `wav` so it
                // converts the recording and asks again.
                "device" => self.device_voice.transcribe(bytes, &self.listener_used(), meeting),
                "local" => crate::sound::voice::transcribe_local(&url, &model, bytes, mime),
                "elevenlabs" => match (self.providers.key("elevenlabs"), self.providers.address("elevenlabs")) {
                    (Some(key), Some(base)) => crate::sound::voice::transcribe_elevenlabs(&base, &key, &model, bytes, mime),
                    _ => json!({ "ok": false, "error": "Add an ElevenLabs key in Settings, AI services to listen with it.", "setup": true }),
                },
                _ => continue,
            };
            if got["ok"] == true {
                return got;
            }
            // Whisper here takes a 16 kHz WAV: the window converts the recording and asks again.
            if with == "device" && got["wav"] == true {
                return got;
            }
            // Setting up listening on this computer is what helps most, so that is what's said if nothing listened.
            if with == "device" && got["setup"] == true {
                device_unset = Some(got.clone());
            }
            last = got;
        }
        device_unset.unwrap_or(last)
    }

    /// The Whisper model for listening on this computer: the one asked about, else the one chosen in Settings, else
    /// the default.
    pub(super) fn listen_model(&self, asked: Option<&str>) -> String {
        let saved = lock(&self.preferences).get()["listenModel"].as_str().unwrap_or("").to_owned();
        let model = asked.filter(|m| !m.is_empty()).map_or(saved, str::to_owned);
        if model.is_empty() { crate::sound::voice_local::DEFAULT_MODEL.to_owned() } else { model }
    }

    /// The model that writes a recording down: the one chosen, or, when that isn't set up yet, one that is.
    pub(super) fn listener_used(&self) -> String {
        self.device_voice.pick_listener(&self.listen_model(None))
    }

    /// Read words aloud with the service chosen for speaking, then its fallback.
    /// Loads listening and speaking on this computer in the background when they are the ones chosen (first or as
    /// the fallback). Answers at once.
    pub(super) fn warm_voice(&self) -> Value {
        let prefs = lock(&self.preferences).get();
        let s = |k: &str| prefs[k].as_str().unwrap_or("").to_owned();
        let listen = self.voices_for(&s("listenWith"), &s("listenFallback"), &s("listenUrl"), || self.device_voice.ready(&self.listener_used())).0.contains(&"device").then(|| self.listener_used());
        let speak = self.voices_for(&s("speakWith"), &s("speakFallback"), &s("speakUrl"), || self.speaks_here(&s("speakVoice"))).0.contains(&"device").then(|| s("speakVoice"));
        #[allow(clippy::cast_possible_truncation)]
        let speed = prefs["speakSpeed"].as_f64().unwrap_or(1.0).clamp(0.5, 2.0) as f32;
        self.device_voice.set_tune(&prefs["speakTune"]);
        self.device_voice.set_check(prefs["speakCheck"].as_bool().unwrap_or(true), &self.listener_used());
        if listen.is_some() || speak.is_some() {
            let voice = Arc::clone(&self.device_voice);
            let _ = std::thread::Builder::new().name("mobius-voice-warm".into()).spawn(move || voice.warm(listen.as_deref(), speak.as_deref(), speed));
        }
        if crate::sound::voice::order(&s("speakWith"), &s("speakFallback")).contains(&"studio") {
            self.warm_studio();
        }
        // Talking has begun, so the model on this computer that may answer loads too, when it rests.
        if let Some(models) = self.models.get() {
            models.wake();
        }
        json!({ "ok": true })
    }

    /// Loads the Studio voice in the background when it's set up and not running, and reads one short line so its
    /// voice is prepared too. Answers at once; until it is loaded, speaking goes to the fallback.
    pub(super) fn warm_studio(&self) {
        if !self.device_studio.ready() || self.studio_warming.swap(true, std::sync::atomic::Ordering::AcqRel) {
            return;
        }
        if self.device_studio.running() {
            self.studio_warming.store(false, std::sync::atomic::Ordering::Release);
            return;
        }
        let (studio, warming) = (Arc::clone(&self.device_studio), Arc::clone(&self.studio_warming));
        let spawned = std::thread::Builder::new().name("mobius-studio-warm".into()).spawn(move || {
            // Without room for it, the fallback goes on reading; with no fallback, the line waiting loads it anyway.
            if studio.fits() {
                let _ = studio.speak("Ready.");
            }
            warming.store(false, std::sync::atomic::Ordering::Release);
        });
        if spawned.is_err() {
            self.studio_warming.store(false, std::sync::atomic::Ordering::Release);
        }
    }

    /// Whether Mobius's own voice is set up here for this voice.
    fn speaks_here(&self, voice: &str) -> bool {
        self.device_voice.ready(self.device_voice.pick_voice(voice).0)
    }

    pub(super) fn speak(&self, text: &str) -> Value {
        let text: String = text.trim().chars().take(crate::sound::voice::MAX_SPEAK_CHARS).collect();
        if text.is_empty() {
            return failed("There is nothing to read.");
        }
        let prefs = lock(&self.preferences).get();
        let text = crate::sound::voice::say_as(&text, &prefs["speakSayAs"]);
        // Tags ([laugh], [pause]) are for Mobius's own voice; every other speaker gets the words alone.
        let plain = crate::sound::voice_local::without_tags(&text);
        let s = |k: &str| prefs[k].as_str().unwrap_or("").to_owned();
        let (first, fallback, url, model, voice) = (s("speakWith"), s("speakFallback"), s("speakUrl"), s("speakModel"), s("speakVoice"));
        #[allow(clippy::cast_possible_truncation)]
        let speed = prefs["speakSpeed"].as_f64().unwrap_or(1.0).clamp(0.5, 2.0) as f32;
        self.device_voice.set_tune(&prefs["speakTune"]);
        self.device_voice.set_check(prefs["speakCheck"].as_bool().unwrap_or(true), &self.listener_used());
        let mut last = json!({ "ok": false, "error": "Speaking is off. Choose who speaks in Settings, Voice.", "setup": true });
        let (order, left_out) = self.voices_for(&first, &fallback, &url, || self.speaks_here(&voice));
        if let Some(why) = left_out {
            last = json!({ "ok": false, "error": format!("{why} Set up speaking on this computer in Settings, Voice."), "setup": true });
        }
        let alone = order.len() == 1;
        let studio_wav = |studio: &crate::sound::sound_local::DeviceSound| match studio.speak(&plain) {
            Ok(wav) => {
                use base64::Engine as _;
                json!({ "ok": true, "audio": format!("data:audio/wav;base64,{}", base64::engine::general_purpose::STANDARD.encode(wav)) })
            }
            Err(e) => failed(e),
        };
        let mut studio_loading = false;
        for with in order {
            let got = match with {
                "device" => self.device_voice.speak(&text, &voice, speed),
                "studio" if !self.device_studio.available() => failed("The Studio voice needs an NVIDIA graphics card on Windows."),
                "studio" if !self.device_studio.ready() => json!({ "ok": false, "error": "The Studio voice isn't set up yet. Set it up in Settings, Voice.", "setup": true }),
                // Loaded, it reads at once. Still loading (a few seconds), the fallback reads this line meanwhile; with
                // no fallback, or one that can't speak, this line waits for it (below). Warming is looked at first:
                // while the server starts, asking whether it runs would wait for the start.
                "studio" if alone || (!self.studio_warming.load(std::sync::atomic::Ordering::Acquire) && self.device_studio.running()) => studio_wav(&self.device_studio),
                "studio" => {
                    self.warm_studio();
                    studio_loading = true;
                    continue;
                }
                "local" => crate::sound::voice::speak_local(&url, &model, &voice, &plain, speed),
                "elevenlabs" => match (self.providers.key("elevenlabs"), self.providers.address("elevenlabs")) {
                    (Some(key), Some(base)) => crate::sound::voice::speak_elevenlabs(&base, &key, &model, &voice, &plain, speed),
                    _ => json!({ "ok": false, "error": "Add an ElevenLabs key in Settings, AI services to speak with it.", "setup": true }),
                },
                _ => continue,
            };
            if got["ok"] == true {
                return got;
            }
            last = got;
        }
        if studio_loading {
            return studio_wav(&self.device_studio);
        }
        last
    }

    /// Whether the server chosen for a voice job answers: the chat model's server (listening only), a speech server on
    /// this computer that speaks OpenAI's audio format, or ElevenLabs with its key from Gateways. The key is only ever
    /// sent to ElevenLabs's own address, and never put in the answer.
    pub(super) fn voice_local(&self, job: &str) -> Value {
        let prefs = lock(&self.preferences).get();
        let url = match job {
            "listen" => prefs["listenUrl"].as_str().unwrap_or("").to_owned(),
            "speak" => prefs["speakUrl"].as_str().unwrap_or("").to_owned(),
            _ => return failed("That is not a voice job."),
        };
        let http: ureq::Agent = ureq::Agent::config_builder().max_redirects(0).http_status_as_error(false).timeout_global(Some(Duration::from_secs(3))).build().into();
        let ready = !url.is_empty() && self.only_here.may_ask(&url, "it").is_ok() && http.get(&format!("{}/models", url.trim_end_matches('/'))).call().is_ok_and(|r| r.status().is_success());
        json!({ "ok": true, "ready": ready, "url": url })
    }

    pub(super) fn voice_test(&self, job: &str) -> Value {
        let prefs = lock(&self.preferences).get();
        let (with, url) = match job {
            "listen" => (prefs["listenWith"].as_str().unwrap_or("off").to_owned(), prefs["listenUrl"].as_str().unwrap_or("").to_owned()),
            "speak" => (prefs["speakWith"].as_str().unwrap_or("off").to_owned(), prefs["speakUrl"].as_str().unwrap_or("").to_owned()),
            _ => return failed("That is not a voice job."),
        };
        let reach = |address: &str, header: Option<(&str, String)>| -> Result<u16, String> {
            let http: ureq::Agent = ureq::Agent::config_builder().max_redirects(0).http_status_as_error(false).timeout_global(Some(Duration::from_secs(6))).build().into();
            let mut req = http.get(&format!("{}/models", address.trim_end_matches('/')));
            if let Some((name, value)) = header {
                req = req.header(name, value);
            }
            req.call().map(|r| r.status().as_u16()).map_err(|_| "Mobius could not reach it.".to_owned())
        };
        if let (order, Some(why)) = self.voices_for(&with, "off", &url, || false)
            && order.is_empty()
        {
            return failed(why);
        }
        match with.as_str() {
            "off" => failed("Off: nothing to try."),
            "chat" => {
                let base = self.agent.base_url();
                let lower = base.to_ascii_lowercase();
                let cannot = crate::model::providers::SUBSCRIPTIONS.iter().any(|s| s.address.eq_ignore_ascii_case(&base))
                    || lower.contains("anthropic.com")
                    || self.providers.id_for_address(&base) == Some("llamacpp");
                if base.is_empty() {
                    return failed("No chat model is set up yet. Choose This computer or ElevenLabs for listening.");
                }
                if cannot {
                    return failed("The chat model's server cannot turn speech into text. Choose This computer or ElevenLabs for listening.");
                }
                let listed = self.agent.models();
                if listed["ok"] == true { json!({ "ok": true, "message": "The chat model's server answers. Listening uses its speech model." }) } else { failed("The chat model's server did not answer.") }
            }
            "device" if job == "speak" => {
                if self.device_voice.ready(self.device_voice.pick_voice(prefs["speakVoice"].as_str().unwrap_or("")).0) { json!({ "ok": true, "message": "Speaking on this computer is set up." }) } else { failed("Speaking on this computer isn't set up yet.") }
            }
            "device" => {
                let model = self.listener_used();
                if self.device_voice.ready(&model) { json!({ "ok": true, "message": "Listening on this computer is set up." }) } else { failed("Listening on this computer isn't set up yet.") }
            }
            "local" => match reach(&url, None) {
                Ok(status) if (200..300).contains(&status) => json!({ "ok": true, "message": "The speech server on this computer answers." }),
                Ok(status) => failed(format!("The speech server answered with an error ({status}).")),
                Err(e) => failed(format!("{e} Is the speech server running at {url}?")),
            },
            "elevenlabs" => {
                let Some(key) = self.providers.key("elevenlabs") else { return failed("Add an ElevenLabs key in Settings, AI services first.") };
                let address = self.providers.address("elevenlabs").unwrap_or_default();
                match reach(&address, Some(("xi-api-key", key))) {
                    Ok(status) if (200..300).contains(&status) => json!({ "ok": true, "message": "ElevenLabs accepted the key." }),
                    Ok(401 | 403) => failed("ElevenLabs did not accept the key."),
                    Ok(status) => failed(format!("ElevenLabs answered with an error ({status}).")),
                    Err(e) => failed(e),
                }
            }
            _ => failed("That is not a voice choice."),
        }
    }
}
