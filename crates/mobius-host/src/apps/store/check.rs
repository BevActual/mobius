//! Looks over a skill (skills/<name>/SKILL.md): without its name and when to use it, Mobius never finds it again.

use crate::apps::{Changed, looked::{self, Found, quoted}};
use mobius_workspace::skills;

pub fn after_change(c: &Changed) -> Option<String> {
    let mut parts = c.path.split('/').skip(1);
    let (folder, file) = (parts.next()?, parts.next()?);
    if file != skills::FILE || parts.next().is_some() {
        return None;
    }
    looked::tell(look(folder, c.now), &c.before.map(|t| look(folder, t)).unwrap_or_default())
}

fn look(folder: &str, text: &str) -> Found {
    let mut f = Found::default();
    let front = text.trim_start().strip_prefix("---").and_then(|r| r.split_once("\n---"));
    let Some((front, steps)) = front else {
        f.wrong(format!("The skill does not start with its name and when to use it, so it is never found. Begin it with:\n---\nname: {folder}\ndescription: when to use it\n---"));
        return f;
    };
    let field = |k: &str| front.lines().find_map(|l| l.trim().strip_prefix(k)?.strip_prefix(':')).map(|v| v.trim().trim_matches(['"', '\'']).to_owned()).unwrap_or_default();
    let name = field("name");
    if !skills::name_ok(folder) {
        f.wrong(format!("The folder {} is no name for a skill: use lowercase words joined by hyphens, such as {}.", quoted(folder), skills::name_for(folder)));
    } else if name != folder {
        f.wrong(format!("The skill's name is {}, and its folder is {folder}: they have to be the same.", quoted(&name)));
    }
    if field("description").is_empty() {
        f.wrong("The skill has no description, so Mobius can't tell when to use it. Say in one line when it is for.");
    }
    if steps.trim_start_matches('-').trim().is_empty() {
        f.wrong("The skill has no steps after its description.");
    }
    f
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::changed;

    #[test]
    fn a_skill_has_its_name_its_use_and_its_steps() {
        let good = "---\nname: compare-stays\ndescription: When someone asks which hotel to take\n---\n\n1. Read each page.\n";
        assert_eq!(look("compare-stays", good), Found::default());
        assert!(look("compare-stays", "# Compare stays\n").wrong[0].contains("name: compare-stays\n"));
        assert!(look("Compare stays", good).wrong[0].contains("such as compare-stays"));
        let bad = look("trip-plan", "---\nname: compare-stays\n---\n").wrong;
        assert_eq!(bad.len(), 3, "{bad:?}");
        assert_eq!(after_change(&changed("skills/a/versions/SKILL.md", None, "")), None);
        assert_eq!(after_change(&changed("skills/a/notes.md", None, "")), None);
    }
}
