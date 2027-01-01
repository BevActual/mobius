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

#[cfg(test)]
mod tests {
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
