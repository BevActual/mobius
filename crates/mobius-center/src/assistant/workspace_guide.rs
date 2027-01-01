//! What the agent is told each turn about where the person's apps keep things in the workspace and how their files
//! are written, so a page, board or song it makes opens in the right app. Short: it goes with every turn.

pub const GUIDE: &str = r#"Where apps keep things (workspace paths; folders made as needed):
- Notes: notes/<notebook>/<page>.md (notes/Notes/ if none is named) · Docs: docs/<folder>/<doc>.md (==highlight== ++underline++ x^2^ H~2~O [^1]+[^1]: at end, [@key]=papers.add; <!-- page break --> alone on a line) · Slides: slides/<folder>/<deck>.md, slides split by ---; a slide's first line <!-- style: accent|dark|warm|light --> sets its look (accent opens, dark for sections). skills.read app:slides before text boxes or shapes.
- Knowledge: wiki/Pages/<page>.md; front matter kind: person|organisation|project|place|topic|thing and facts: (indented `Key: value`, its info box); keep it. Cite each fact you add as [^n], with `[^n]: <source>` lines at the end.
- Research: research/<folder>/<report>.md · Reader: reading/<list>/<article>.md · Notebooks: notebooks/<folder>/<name>.ipynb · Finance: money/<folder>/<book>.json + <book> files/<year>.csv · Media: media/library.json (skills.read app:notebook|money|media).
- Sheets, Tasks, Calendar, Mail, databases: their own tools.
- Code projects: code/<project>/ · Skills: skills/<name>/SKILL.md.
- Read skills.read app:<app> before writing these, each <folder>/<name>.json: Design designs/ · Page layout publish/ (mm) · Motion motion/ · CAD cad/ (mm) · 3D scene/, Rooms rooms/ (metres) · Circuits circuits/ · Play play/ · Forms forms/ · Health health/ · Lab lab/ · Maps maps/ · Cards cards/ · Type type/ · Music studio/.
- Whiteboard: boards/<folder>/<board>.json = {"version":1,"items":[...]}, items: {"id","type":"sticky",x,y,w,h,color,text}, {"type":"shape","shape":"rect|ellipse|diamond|pill|data|database|document",x,y,w,h,color,text}, {"type":"text",x,y,w,h,text,"size"}, {"type":"arrow","from":<id>,"to":<id>,"text","line":"dashed"?,"heads":"both|none"?,"route":"elbow|curve"?}, {"type":"section",x,y,w,h,color,"text":<title>} (first; sits behind), {"type":"image",x,y,w,h,"src":"<Board> files/<name>"}; "locked":true pins; "votes":n; colours yellow orange pink green blue purple grey white.
- Dashboards (Database's): views/<folder>/<view>.json = {"version":1,"tiles":[{"id","kind":"mobius|tasks|calendar|mail|notes|next|database","size":"small|wide","title","show" (tasks: today|scheduled|flagged|all; calendar: today|week; mail: unread|answer),"notebook","database","table","column" (beside),"total" (summed),"sql" (database: a table or SELECT)}]}; tiles are live.
- Video: video/<project>/cut.json = {"version":1,"shots":[{"id","clip","in","out","title"}]}; skills.read app:video first; never change the clips. Films go to <project>/Exports/.
- Recorder: recordings/<name>/about.json ("said": what was said); only the person records.
- Photo edits: photos/<album>/<photo>.edits.json beside each photo (never change the pictures); photos.edit gives many photos one look. skills.read app:photo first.
- Paint pictures: canvas/<picture>.ora (OpenRaster); use canvas.read and canvas.add_layers, never files.write.
When changing one, keep ids you leave alone; new things get new ids."#;

/// The guide `skills.read` asked for by `app:<name>`, if that is what it asked for.
#[must_use]
pub fn app_guide(name: &str) -> Option<&'static str> {
    let app = name.strip_prefix("app:")?;
    // By its id, or by its name (Music keeps the id it began with).
    mobius_apps::card(app).or_else(|| mobius_apps::cards().iter().find(|c| c.name.eq_ignore_ascii_case(app)))?.guide_text
}

/// The most of a guide that is handed over with a message: what a file of the app is, and its parts. Of a longer one
/// (Music, 3D, CAD, Design) the beginning goes, and the model reads the rest when it needs it.
const HANDED: usize = 7_000;

/// The guide as it is handed over with a message, before the model is asked.
#[must_use]
pub fn guide_to_hand(name: &str) -> Option<String> {
    let guide = app_guide(name)?;
    if guide.len() <= HANDED {
        return Some(guide.to_owned());
    }
    let end = guide.char_indices().filter(|(i, c)| *c == '\n' && *i <= HANDED).last().map_or(0, |(i, _)| i);
    Some(format!("{}\n\n(This is the beginning. skills.read {name} gives all of it.)", &guide[..end]))
}

/// Words that ask for something to be made or changed.
const MAKING: [&str; 18] = ["make", "create", "build", "draw", "design", "write", "compose", "put", "add", "turn", "start", "new", "change", "edit", "fix", "generate", "set", "prepare"];

/// The reads that hand those guides over with the person's message.
pub fn reads_for(said: &str) -> impl Iterator<Item = (String, serde_json::Value)> {
    // An app that asks for something in the person's place names its guide itself: it is there before the model is asked.
    let named = mobius_apps::cards().iter().find(|c| c.guide_text.is_some() && said.contains(&format!("{} app:{} ", mobius_agent::engine::READ_GUIDE, c.id))).map(|c| c.id.as_str());
    let asked = apps_asked_for(said).into_iter().filter(move |a| Some(*a) != named);
    named.into_iter().chain(asked).take(2).map(|app| (mobius_agent::engine::READ_GUIDE.to_owned(), serde_json::json!({ "name": format!("app:{app}"), "handed": true })))
}

/// The apps whose files the person asks for in their own words ("make a form …", "… in Rooms"), two at most. A small
/// model that is not shown how an app keeps its things writes an ordinary page in place of a form, and a list of
/// what to read first does not help it: on the PC it never read one (docs/design/task-speed-suite.md).
#[must_use]
pub fn apps_asked_for(said: &str) -> Vec<&'static str> {
    let words: Vec<String> = said.to_lowercase().split(|c: char| !(c.is_alphanumeric() || c == '-')).filter(|w| !w.is_empty()).map(str::to_owned).collect();
    if !words.iter().any(|w| MAKING.contains(&w.as_str())) {
        return Vec::new();
    }
    let has = |phrase: &str| {
        let parts: Vec<&str> = phrase.split(' ').collect();
        words.windows(parts.len()).any(|at| at.iter().zip(&parts).enumerate().all(|(i, (w, p))| w == p || (i + 1 == parts.len() && (w.strip_suffix('s') == Some(p) || w.strip_suffix("es") == Some(p) || (p.ends_with('y') && w.strip_suffix("ies") == p.strip_suffix('y'))))))
    };
    let named = |name: &str| has(&format!("in {}", name.to_lowercase())) || has(&format!("with {}", name.to_lowercase()));
    mobius_apps::cards().iter().filter(|c| c.guide_text.is_some() && !c.asked.is_empty() && (named(&c.name) || c.asked.iter().any(|a| a.split('+').all(has)))).map(|c| c.id.as_str()).take(2).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_apps_own_ask_brings_the_guide_it_names() {
        let reads = |said: &str| reads_for(said).map(|(_, a)| a["name"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
        assert_eq!(reads("Give me five hearts.\n\nIn the game play/Games/Trail.json. Read skills.read app:play first, and change only that."), ["app:play"]);
        assert_eq!(reads("Make a game: a fox\n\nRead skills.read app:play first."), ["app:play"]);
        assert!(reads("Give me five hearts.").is_empty());
    }

    #[test]
    fn what_a_person_asks_for_brings_its_apps_guide() {
        for (said, apps) in [
            ("My Club evening note says what I need. Make a form called Club evening that asks it", vec!["forms"]),
            ("Make a deck of flashcards from my word list", vec!["cards"]),
            ("Draw the circuit in my Porch light note", vec!["circuits"]),
            ("Draw the flat in my Flat note in Rooms, as a home", vec!["rooms"]),
            ("There is a sales.csv in my notebooks. Make a notebook there with a chart", vec!["notebook"]),
            ("Write two new melodies for it", vec!["studio"]),
            ("Make a game where a fox collects acorns", vec!["play"]),
            ("Add the game to my calendar", vec![]),
            // Said of what is there, or meant otherwise.
            ("How many answers did the form get?", vec![]),
            ("Add a note to my Work notebook", vec![]),
            ("Make a task to practise", vec![]),
            ("Write to the platform team about the information they sent", vec![]),
        ] {
            assert_eq!(apps_asked_for(said), apps, "{said}");
        }
    }

    #[test]
    fn a_long_guide_is_handed_over_from_its_beginning() {
        for card in mobius_apps::cards().iter().filter(|c| !c.asked.is_empty()) {
            let name = format!("app:{}", card.id);
            let guide = guide_to_hand(&name).unwrap_or_else(|| panic!("{name} is asked for and has no guide"));
            assert!(guide.len() < HANDED + 100, "{name}: {}", guide.len());
            assert!(app_guide(&name).unwrap().starts_with(&guide[..guide.len().min(900)]));
        }
        assert!(guide_to_hand("app:studio").unwrap().ends_with("(This is the beginning. skills.read app:studio gives all of it.)"));
        assert!(!guide_to_hand("app:forms").unwrap().contains("This is the beginning"));
    }

    #[test]
    fn the_guide_stays_short() {
        assert!(super::GUIDE.len() < 3030, "{}", super::GUIDE.len());
    }

    #[test]
    fn an_app_guide_is_read_by_its_reserved_name() {
        assert!(super::app_guide("app:music").is_some_and(|t| t.contains("studio/")));
        assert!(super::app_guide("app:photo").is_some_and(|t| t.contains("edits.json")));
        assert!(super::app_guide("app:design").is_some_and(|t| t.contains("designs/")));
        assert!(super::app_guide("app:slides").is_some_and(|t| t.contains("<!-- box:")));
        assert!(super::app_guide("app:video").is_some_and(|t| t.contains("\"speed\"")));
        assert!(super::app_guide("app:publish").is_some_and(|t| t.contains("\"stories\"")));
        assert!(super::app_guide("app:motion").is_some_and(|t| t.contains("\"layers\"")));
        assert!(super::app_guide("app:cad").is_some_and(|t| t.contains("\"shapes\"")));
        assert!(super::app_guide("app:scene").is_some_and(|t| t.contains("\"objects\"")));
        assert!(super::app_guide("app:notebook").is_some_and(|t| t.contains("%%sql")));
        assert!(super::app_guide("app:cards").is_some_and(|t| t.contains("{{c1::")));
        assert!(super::app_guide("app:type").is_some_and(|t| t.contains("\"contours\"")));
        assert!(super::app_guide("app:media").is_some_and(|t| t.contains("\"playlists\"")));
        assert!(super::app_guide("app:forms").is_some_and(|t| t.contains("\"questions\"")));
        assert!(super::app_guide("app:money").is_some_and(|t| t.contains("\"categories\"")));
        assert!(super::app_guide("app:play").is_some_and(|t| t.contains("\"touches\"")));
        assert!(super::app_guide("app:health").is_some_and(|t| t.contains("\"routines\"")));
        assert!(super::app_guide("app:circuits").is_some_and(|t| t.contains("\"wires\"")));
        assert!(super::app_guide("app:rooms").is_some_and(|t| t.contains("\"walls\"")));
        assert!(super::app_guide("music").is_none(), "a skill of that name is the person's own");
        assert!(super::app_guide("app:nope").is_none());
    }
}
