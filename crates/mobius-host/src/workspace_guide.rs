//! What the agent is told each turn about where the person's apps keep things in the workspace and how their files
//! are written, so a page, board or song it makes opens in the right app. Short: it goes with every turn.

pub const GUIDE: &str = r#"Where apps keep things (workspace paths; folders made as needed):
- Notes: notes/<notebook>/<page>.md · Docs: docs/<folder>/<doc>.md · Slides: slides/<folder>/<deck>.md, slides split by ---; a slide's first line <!-- style: accent|dark|warm|light --> sets its look (accent to open, dark for section breaks). Read skills.read app:slides before adding text boxes or shapes.
- Knowledge: wiki/Pages/<page>.md; front matter kind: person|organisation|project|place|topic|thing and facts: (indented `Key: value`, its info box); keep it. Cite each fact you add as [^n], with `[^n]: <source>` lines at the end.
- Research reports: research/<folder>/<report>.md · Reader articles: reading/<list>/<article>.md.
- Sheets, Tasks, Calendar, Mail, databases: their own tools (sheets.*, tasks.*, calendar.*, mail.*, db.*).
- Code projects: code/<project>/ · Skills: skills/<name>/SKILL.md.
- Design: designs/<folder>/<design>.json, frames of layers. Read skills.read app:design before writing one.
- Board (whiteboards; the app was called Canvas before): boards/<folder>/<board>.json = {"version":1,"items":[...]}, items: {"id":"s1","type":"sticky","x","y","w":180,"h":180,"color","text"}, {"type":"shape","shape":"rect|ellipse|diamond",x,y,w,h,color,text}, {"type":"text",x,y,w,h,text,"size"}, {"type":"arrow","from":<id>,"to":<id>,"text","line":"dashed"?,"heads":"both|none"?}, {"type":"section",x,y,w,h,color,"text":<title>} (a titled area; put it first so it sits behind what is inside it), {"type":"image",x,y,w,h,"src":"<Board> files/<name>"}; "locked":true keeps an item in place; colours yellow, orange, pink, green, blue, purple, grey, white.
- Publish (print layout): publish/<folder>/<name>.json · Motion (animation): motion/<folder>/<name>.json. Read skills.read app:publish or app:motion before writing one.
- Model (3D parts in mm): cad/<folder>/<name>.json · Scene (3D scenes in metres): scene/<folder>/<name>.json. Read skills.read app:model or app:scene before writing one.
- Views (dashboards): views/<folder>/<view>.json = {"version":1,"tiles":[{"id","kind":"mobius|tasks|calendar|mail|notes|next|database","size":"small|wide","title","show" (tasks: today|scheduled|flagged|all; calendar: today|week),"notebook","database","table","sql" (database tiles: a table's rows, or a read-only SELECT's)}]}; tiles show live data, never copy it.
- Music songs: studio/<folder>/<song>.json, tracks of clips of notes. Read skills.read app:music before writing one.
- Video: video/<project>/cut.json = {"version":1,"shots":[{"id","clip","in","out","title"}]}; read skills.read app:video before speed, volume, looks, fades, music or shape; never change the clips. Exported films: <project>/Exports/.
- Photo edits: photos/<album>/<photo>.edits.json beside each photo (never change the pictures); photos.edit gives many photos one look. Read skills.read app:photo before writing one.
- Canvas pictures (the painting app, called Paint before): canvas/<picture>.ora (OpenRaster); use canvas.read and canvas.add_layers, never files.write.
When changing one, keep the ids of what you leave alone; new things get new ids."#;

/// Longer guides to one app's files (`docs/agent/<app>.md`), read only when needed: `skills.read` with `app:<app>`.
pub const APP_GUIDES: [(&str, &str); 9] = [("video", include_str!("../../../docs/agent/video.md")), ("music", include_str!("../../../docs/agent/music.md")), ("photo", include_str!("../../../docs/agent/photo.md")), ("design", include_str!("../../../docs/agent/design.md")), ("slides", include_str!("../../../docs/agent/slides.md")), ("publish", include_str!("../../../docs/agent/publish.md")), ("motion", include_str!("../../../docs/agent/motion.md")), ("model", include_str!("../../../docs/agent/model.md")), ("scene", include_str!("../../../docs/agent/scene.md"))];

/// The guide `skills.read` asked for by `app:<name>`, if that is what it asked for.
#[must_use]
pub fn app_guide(name: &str) -> Option<&'static str> {
    let app = name.strip_prefix("app:")?;
    APP_GUIDES.iter().find(|(n, _)| *n == app).map(|(_, text)| *text)
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_guide_stays_short() {
        assert!(super::GUIDE.len() < 3200, "{}", super::GUIDE.len());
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
        assert!(super::app_guide("app:model").is_some_and(|t| t.contains("\"shapes\"")));
        assert!(super::app_guide("app:scene").is_some_and(|t| t.contains("\"objects\"")));
        assert!(super::app_guide("music").is_none(), "a skill of that name is the person's own");
        assert!(super::app_guide("app:nope").is_none());
    }
}
