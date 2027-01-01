//! Comparing things across web pages (assistant/compared.rs): each page is fetched and asked about by itself, all at the
//! same time, and the card fills in as they land.
use super::*;
use crate::assistant::compared::{Asked, SYSTEM, Table, check, form, here, question, read, spelled};
use crate::assistant::web;

/// The most one page's answer may be, in tokens: four things with six short facts each.
const ANSWER_TOKENS: u32 = 700;

impl Bridge {
    /// `web.table`: the card under the answer, and what it says, for Mobius to answer from.
    pub(super) fn compare_pages(&self, args: &Value, conversation: &str) -> Result<String, String> {
        let asked = read(args)?;
        let show = |table: &Table| {
            let kept = self.compared.put(conversation, args, table);
            (self.emit)("mobius:compared-changed", json!({ "conversation": conversation }));
            kept
        };
        let table = self.read_and_compare(&asked, conversation, &|t| { let _ = show(t); });
        if table.is_empty() {
            self.compared.drop_one(conversation, args);
            (self.emit)("mobius:compared-changed", json!({ "conversation": conversation }));
            let why: Vec<String> = table.sources.iter().map(|s| format!("{}: {}", s.url, s.why.as_deref().unwrap_or("nothing found"))).collect();
            return Err(format!("No card was shown: none of the pages gave these facts of these things. {}. Try other pages, or read them with web.compare and answer in words.", why.join("; ")));
        }
        show(&table)?;
        Ok(table.told())
    }

    /// Reads every page and asks about each, telling `each` whenever one is in.
    fn read_and_compare(&self, asked: &Asked, conversation: &str, each: &(dyn Fn(&Table) + Sync)) -> Table {
        let allow_private = self.preference("agentPrivateUrls") == Value::Bool(true);
        let table = Mutex::new(asked.table(now_ms()));
        each(&lock(&table));
        // A model on this computer answers one at a time, so each question's time starts when its turn comes.
        let one_at_a_time = self.quick_is_here().then(|| Mutex::new(()));
        let stopped = std::sync::atomic::AtomicBool::new(false);
        std::thread::scope(|all| {
            for (i, url) in asked.urls.iter().enumerate() {
                let (table, one_at_a_time, stopped) = (&table, &one_at_a_time, &stopped);
                all.spawn(move || {
                    let got = web::page(url, allow_private).and_then(|page| {
                        let (asked, names) = spelled(&page, asked);
                        let asked = &asked;
                        let here = here(&page, asked);
                        if here.is_empty() { return Err("It names none of these".to_owned()); }
                        let _turn = one_at_a_time.as_ref().map(lock);
                        if stopped.load(std::sync::atomic::Ordering::SeqCst) { return Err("Stopped before it was read".to_owned()); }
                        let job = crate::assistant::ask_each::Job {
                            conversation: conversation.to_owned(),
                            system: SYSTEM.to_owned(),
                            asks: vec![crate::assistant::ask_each::Ask { id: format!("page-{}", i + 1), prompt: question(&page, &here, asked) }],
                            max_tokens: Some(ANSWER_TOKENS),
                            format: Some(("facts".to_owned(), form(&here, asked))),
                            ..Default::default()
                        };
                        let answer = self.ask_each(&job, &mut |_, _| {}).and_then(|mut a| a.pop().map_or(Err("no answer".to_owned()), |(_, a)| a));
                        if answer.as_ref().is_err_and(|e| e.contains("cancel")) { stopped.store(true, std::sync::atomic::Ordering::SeqCst); }
                        let said = answer.as_ref().ok().and_then(|a| serde_json::from_str::<Value>(a).ok());
                        // The shop's own label gives a price even where the model gave no answer.
                        let found = check(&page, &here, said.as_ref(), asked);
                        if let (true, Err(why)) = (found.is_empty(), &answer) { return Err(format!("The model gave no answer about it: {why}")); }
                        Ok((page.title, found, names))
                    });
                    let mut table = lock(table);
                    match got {
                        Ok((title, found, names)) => { table.spell(i + 1, names); table.take(i + 1, &title, found); }
                        Err(why) => table.unread(i + 1, &why),
                    }
                    table.reading -= 1;
                    // The last one is told once, by whoever asked for all of it.
                    if table.reading > 0 { each(&table); }
                });
            }
        });
        let mut table = table.into_inner().unwrap_or_else(std::sync::PoisonError::into_inner);
        table.settle();
        table
    }

    /// Whether quick questions go to a model on this computer: the quick one chosen, or else the one in use.
    fn quick_is_here(&self) -> bool {
        match self.preference("quickModel").as_str().filter(|q| !q.is_empty()) {
            Some(quick) => quick.starts_with("local|"),
            None => mobius_agent::only_here::is_here(&self.agent.current_server().0),
        }
    }

    /// `compared(conversation, args)`: the card for that call. `readAgain(conversation, args)`: the same pages, read now;
    /// with no conversation it is a kept card's, which the window keeps itself.
    pub(super) fn compared_call(&self, method: &str, args: &[Value]) -> Out {
        let conversation = args.first().and_then(Value::as_str).unwrap_or("");
        let call = args.get(1).unwrap_or(&Value::Null);
        if method == "compared" {
            return Ok(self.compared.find(conversation, call).map_or(Value::Null, |t| json!(t)));
        }
        let asked = match read(call) { Ok(asked) => asked, Err(e) => return Ok(failed(e)) };
        let table = self.read_and_compare(&asked, if conversation.is_empty() { "compared" } else { conversation }, &|_| {});
        // What is there stays when the pages can't be read now.
        if table.is_empty() { return Ok(failed("The pages gave nothing just now, so this is still what they said before.")); }
        if !conversation.is_empty() {
            if let Err(e) = self.compared.put(conversation, call, &table) { return Ok(failed(e)); }
            (self.emit)("mobius:compared-changed", json!({ "conversation": conversation }));
        }
        Ok(json!({ "ok": true, "table": table }))
    }
}
