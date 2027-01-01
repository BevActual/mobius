//! Calls from the window about Lab.
use super::super::*;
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

impl Bridge {
    pub(in crate::bridge) fn lab_calls(&self, method: &str, args: &[Value]) -> Out {
        Ok(match method {
            "testMails" => Test::mails(),
            "test" => self.lab_test.status(),
            "startTest" => self.start_lab_test(args),
            "stopTest" => self.lab_test.stop(),
            _ => self.lab.call(method, args).unwrap_or_else(|| self.notes_call(&self.lab_pages, "mobius:lab-changed", method, args)),
        })
    }

    /// Only models listed on this computer are run, each by the id it is listed with.
    fn start_lab_test(&self, args: &[Value]) -> Value {
        let (Some(page), Some(ids), Some(models)) = (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_array), self.models.get()) else {
            return json!({ "ok": false, "message": "That test can’t be started." });
        };
        let here = models.local();
        let listed = |id: &Value| here.as_array()?.iter().map(|m| &m["model"]).find(|m| m["id"] == *id).and_then(|m| Some(Contender { id: id.as_str()?.to_owned(), path: m["path"].as_str()?.into(), size: m["size"].as_u64()? }));
        let found: Vec<Contender> = ids.iter().filter_map(listed).collect();
        if found.len() < ids.len() {
            return json!({ "ok": false, "message": "One of those models isn’t on this computer any more." });
        }
        self.lab_test.start(page, models.status()["binary"].as_str().map(Into::into), found)
    }
}
