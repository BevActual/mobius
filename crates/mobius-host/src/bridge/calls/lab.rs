//! Calls from the window about Lab.
use super::super::*;
use crate::apps::lab::copies::Source;
use crate::apps::lab::test::{Contender, Keep, Test, with_result};
use mobius_workspace::notes::Notes;

pub(in crate::bridge) fn pages(data_dir: &Path) -> Notes {
    Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "lab").of_files("json", mobius_workspace::notes::lab_starter)
}

/// Puts a test's result in its page. Read again each time, so what the person changed in the page meanwhile stays.
pub(in crate::bridge) fn keep(data_dir: &Path, emit: Emit) -> Keep {
    let pages = pages(data_dir);
    Arc::new(move |page, result| {
        for _ in 0..5 {
            let Ok(was) = pages.read(page) else { return };
            let Some(text) = was["content"].as_str().and_then(|t| with_result(t, result)) else { return };
            if pages.save(page, &text, was["modified"].as_u64()).is_ok() {
                emit("mobius:lab-changed", json!({ "path": page, "by": "person" }));
                return;
            }
        }
    })
}

/// A model on this computer, by the id it is listed with.
fn contender(here: &Value, id: &str) -> Option<Contender> {
    let m = here.as_array()?.iter().map(|m| &m["model"]).find(|m| m["id"] == id)?;
    Some(Contender { id: id.to_owned(), path: m["path"].as_str()?.into(), size: m["size"].as_u64()? })
}

impl Bridge {
    /// What Mail asks of a model. Sorting goes to the model on this computer chosen for it, where there is one. When that
    /// one can't answer it is said, and the mail is not sent to another: it may be here so that it stays here.
    pub(in crate::bridge) fn ask_for_mail(&self, job: &crate::assistant::ask_each::Job) -> Result<crate::assistant::ask_each::Answers, String> {
        let chosen = self.preference("mailModel");
        let sorts = job.format.as_ref().is_some_and(|f| f.0 == crate::apps::mail::store::sort_format().0);
        let Some(id) = chosen.as_str().and_then(|m| m.strip_prefix("local|")).filter(|_| sorts) else { return self.ask_each(job, &mut |_, _| {}) };
        let cannot = |why: &str| format!("The model chosen for sorting mail can’t be used now: {why}. Another can be chosen in Settings, Models.");
        let models = self.models.get().ok_or_else(|| cannot("models on this computer aren’t ready"))?;
        let model = contender(&models.local(), id).ok_or_else(|| cannot("it isn’t on this computer any more"))?;
        let status = models.status();
        let running = &status["runtime"];
        // The one the chat or quick jobs have running already, or one of its own.
        let (address, _at_work) = if running["modelId"] == id && running["state"] == "ready" {
            (running["baseUrl"].as_str().unwrap_or("").to_owned(), None)
        } else {
            let at = self.sorter.open(status["binary"].as_str().map(Into::into), &model).map_err(|why| cannot(why.trim_end_matches('.')))?;
            (at.address.clone(), Some(at))
        };
        let only = self.agent.model_params(agent::QuickModel { base_url: address, model: id.rsplit(['/', '\\']).next().unwrap_or(id).chars().take(200).collect(), key: None, here: true });
        self.ask_each(&crate::assistant::ask_each::Job { only: Some(only), at_once: Some(crate::apps::lab::job::AT_ONCE), ..job.clone() }, &mut |_, _| {})
    }

    pub(in crate::bridge) fn lab_calls(&self, method: &str, args: &[Value]) -> Out {
        Ok(match method {
            "testMails" => Test::mails(),
            "test" => self.lab_test.status(),
            "startTest" => self.start_lab_test(args),
            "stopTest" => self.lab_test.stop(),
            "copying" => self.lab_copies.status(),
            "stopCopy" => self.lab_copies.stop(),
            "copies" | "makeCopy" => self.lab_copy(method, args),
            _ => self.lab.call(method, args).unwrap_or_else(|| self.notes_call(&self.lab_pages, "mobius:lab-changed", method, args)),
        })
    }

    /// Only models listed on this computer are run, each by the id it is listed with.
    fn start_lab_test(&self, args: &[Value]) -> Value {
        let (Some(page), Some(ids), Some(models)) = (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_array), self.models.get()) else {
            return json!({ "ok": false, "message": "That test can’t be started." });
        };
        let here = models.local();
        let found: Vec<Contender> = ids.iter().filter_map(|id| contender(&here, id.as_str()?)).collect();
        if found.len() < ids.len() {
            return json!({ "ok": false, "message": "One of those models isn’t on this computer any more." });
        }
        self.lab_test.start(page, models.status()["binary"].as_str().map(Into::into), found)
    }

    /// The smaller copies there could be of a model on this computer, and the making of one.
    fn lab_copy(&self, method: &str, args: &[Value]) -> Value {
        let missing = || json!({ "ok": false, "message": "That model isn’t on this computer any more." });
        let Some(models) = self.models.get() else { return missing() };
        let local = models.local();
        let here: Vec<&Value> = local.as_array().into_iter().flatten().map(|m| &m["model"]).collect();
        let text = |m: &Value, k: &str| m[k].as_str().map(str::to_owned);
        let source = here.iter().find(|m| args.first().is_some_and(|id| m["id"] == *id)).and_then(|m| Some(Source { id: text(m, "id")?, repo: text(m, "repo"), file: text(m, "file")?, path: text(m, "path")?.into(), size: m["size"].as_u64()? }));
        let Some(source) = source else { return missing() };
        let server = models.status()["binary"].as_str().map(PathBuf::from);
        if method == "copies" {
            return self.lab_copies.offer(&source, server.as_deref(), &here.iter().filter_map(|m| text(m, "file")).collect::<Vec<_>>());
        }
        self.lab_copies.make(&source, server.as_deref(), args.get(1).and_then(Value::as_u64).and_then(|b| u32::try_from(b).ok()).unwrap_or(0))
    }
}
