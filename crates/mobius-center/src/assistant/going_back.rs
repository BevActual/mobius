//! Putting back what a turn, a step or a rewind changed. A file that was renamed or moved is one thing with what belongs to
//! it, whichever way it went: it goes back whole, or stays whole where it is and that is said. Nothing is taken away unless
//! what it was made from is back in its place.
use std::collections::{HashMap, HashSet};

use mobius_workspace::files::{Workspace, belongs, has_gone, only_moved, pictures_of, same_thing};

use super::hands::{self, Changes, Res, Wrote};

type Pair = (String, String);

/// What moved, each `(old, new)`: the files, and the folders that went as one.
#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct Moves {
    pub files: Vec<Pair>,
    pub folders: Vec<Pair>,
    /// Where the new place of some of them is empty because it was renamed or moved again since, each `(new, where it is now)`.
    pub on: Vec<Pair>,
}

impl Moves {
    /// Where what this moved to `to` is now, when it went on from there.
    fn now(&self, to: &str) -> Option<&str> {
        self.on.iter().find(|(new, _)| new == to).map(|(_, now)| now.as_str())
    }

    /// The same, the other way round.
    pub fn turned(self) -> Self {
        let turn = |l: Vec<Pair>| l.into_iter().map(|(a, b)| (b, a)).collect();
        Moves { files: turn(self.files), folders: turn(self.folders), on: Vec::new() }
    }
}

/// What went back and what stays, and what has another place again, each `(where it was until now, where it is)`.
#[derive(Debug, Default)]
pub struct Back {
    pub back: Vec<String>,
    pub kept: Vec<String>,
    pub moved: Vec<Pair>,
    /// Why something renamed or moved stays where it is, for the person: its old place is taken.
    pub said: Option<String>,
}

/// The same for the files a turn moved that checkpoints leave out (archives, films).
pub fn why_left_out_stays(workspace: &Workspace, moved: &[Pair]) -> Option<String> {
    let at = |path: &str| workspace.root().join(path);
    let stay: Vec<&Pair> = moved.iter().filter(|(from, to)| at(to).is_file() && at(from).exists() && !same_thing(&at(from), &at(to))).collect();
    (!stay.is_empty()).then(|| why_it_stays(&stay, &Moves::default()))
}

/// The sentence for things that stay where they went, because something else has their old place now, or because they went
/// on from there.
fn why_it_stays(stay: &[&Pair], moves: &Moves) -> String {
    let name = |path: &str| {
        let name = path.rsplit('/').next().unwrap_or(path);
        [".md", ".json", ".sqlite"].iter().find_map(|end| name.strip_suffix(end)).unwrap_or(name).to_owned()
    };
    let (on, stay): (Vec<&Pair>, Vec<&Pair>) = stay.iter().copied().partition(|(_, to)| moves.now(to).is_some());
    let went_on = match on.as_slice() {
        [] => None,
        [(_, to)] => Some(format!("“{}” stays as it is now, because it was renamed or moved again since.", name(moves.now(to).unwrap_or(to)))),
        many => Some(format!("{} things stay as they are now, because they were renamed or moved again since.", many.len())),
    };
    if let (Some(said), true) = (&went_on, stay.is_empty()) {
        return said.clone();
    }
    let taken = match stay.as_slice() {
        [(from, to)] if name(from) != name(to) => format!("“{}” keeps its new name, because something else is called “{}” now.", name(to), name(from)),
        [(_, to)] => format!("“{}” stays where it is now, because something else has its old place.", name(to)),
        [] => "What was renamed or moved stays as it is now, because something else has its old place.".into(),
        many => format!("{} things that were renamed or moved stay as they are now, because something else has their old places.", many.len()),
    };
    went_on.map_or(taken.clone(), |on| format!("{on} {taken}"))
}

fn within<'a>(path: &'a str, folder: &str) -> Option<&'a str> {
    path.strip_prefix(folder)?.strip_prefix('/')
}
fn under(path: &str, folder: &str) -> bool {
    path == folder || within(path, folder).is_some()
}
fn case_only(pair: &Pair) -> bool {
    pair.0 != pair.1 && pair.0.to_lowercase() == pair.1.to_lowercase()
}

/// Where each thing was first and where it is last, from moves made one after another. The latest move is first, so a file
/// moved on its own after its folder is found by its own pair.
fn from_first_to_last(raw: Vec<Pair>) -> Vec<Pair> {
    let mut all: Vec<Pair> = Vec::new();
    for (from, to) in raw {
        let first = all.iter().filter(|(_, at)| under(&from, at)).max_by_key(|(_, at)| at.len()).map_or_else(|| from.clone(), |(was, at)| format!("{was}{}", &from[at.len()..]));
        all.retain(|(_, at)| *at != from);
        for (_, at) in &mut all {
            if let Some(rest) = within(at, &from) {
                *at = format!("{to}/{rest}");
            }
        }
        if first != to {
            all.insert(0, (first, to));
        }
    }
    all
}

/// What moved between the checkpoints of these spans, of the files `wrote` lists. `each` leaves every move by itself, for a
/// step's own; otherwise one after another make one.
pub fn moves_between(workspace: &Workspace, spans: &[(String, Option<String>)], wrote: &[Wrote], each: bool) -> Moves {
    let files: HashSet<&str> = wrote.iter().filter(|w| w.was != w.left).map(|w| w.path.as_str()).collect();
    let raw: Vec<Pair> = spans.iter().flat_map(|(start, end)| workspace.noted_moves(start, end.as_deref()).unwrap_or_default()).collect();
    let noted = if each { raw.into_iter().rev().collect() } else { from_first_to_last(raw) };
    let root = workspace.root();
    let mut moves = Moves::default();
    let mut seen = HashSet::new();
    for (from, to) in noted {
        // Gone from there since, what was in it is known by the list alone.
        let gone = !root.join(&to).exists();
        let listed: Vec<String> = if gone { files.iter().filter(|f| under(f, &to)).map(|f| within(f, &to).unwrap_or_default().to_owned()).collect() } else { Vec::new() };
        let folder = if gone { listed.iter().any(|rest| !rest.is_empty()) } else { root.join(&to).is_dir() };
        if folder && files.iter().any(|f| under(f, &to) || under(f, &from)) {
            moves.folders.push((from.clone(), to.clone()));
        }
        for rest in if gone { listed } else { workspace.files_in_folder(&to) } {
            let join = |base: &str| if rest.is_empty() { base.to_owned() } else { format!("{base}/{rest}") };
            let pair = (join(&from), join(&to));
            // Where capitals don't tell two names apart, the file may be listed by one of them alone, or not at all.
            let both = files.contains(pair.0.as_str()) && files.contains(pair.1.as_str());
            if (both || (case_only(&pair) && same_or_one(workspace, &pair))) && seen.insert(pair.1.clone()) {
                moves.files.push(pair);
            }
        }
    }
    // What no tool noted: the diff pairs files by how alike they are, which misses a short page whose links changed with
    // its name, and mixes up files that say the same.
    let appeared = wrote.iter().any(|w| w.left.is_none()) && wrote.iter().any(|w| w.was.is_none());
    if let (true, Some(first), Some(last)) = (appeared, spans.first(), spans.last())
        && let Ok(diff) = workspace.turn_diff(&first.0, last.1.as_deref())
    {
        let known: HashSet<String> = moves.files.iter().flat_map(|(from, to)| [from.clone(), to.clone()]).collect();
        moves.files.extend(diff.moves.into_iter().filter(|(from, to)| [from, to].iter().all(|p| files.contains(p.as_str()) && !known.contains(*p))));
    }
    moves
}

fn same_or_one(workspace: &Workspace, (from, to): &Pair) -> bool {
    same_thing(&workspace.root().join(from), &workspace.root().join(to))
}

/// The moves of one turn.
pub fn moves_of(workspace: &Workspace, turn: &super::turn_history::Turn, changes: &Changes) -> Moves {
    moves_between(workspace, &[(turn.start.clone(), turn.end.clone())], &changes.wrote, false)
}

/// The paths among `stands` that stay as they are, because the place something moved from is taken: the thing itself, what
/// belongs to it, and what moved with it as one folder.
fn held(workspace: &Workspace, stands: &[&Wrote], now: &HashMap<String, String>, moves: &Moves) -> (HashSet<String>, Vec<Pair>) {
    let root = workspace.root();
    let find: HashMap<&str, &Wrote> = stands.iter().map(|w| (w.path.as_str(), *w)).collect();
    // Something in this folder that is not only the turn's own.
    let others = |folder: &str| {
        root.join(folder).is_dir()
            && workspace.files_in_folder(folder).iter().any(|rest| {
                let name = rest.rsplit('/').next().unwrap_or(rest);
                let path = format!("{folder}/{rest}");
                !matches!(name, ".DS_Store" | "Thumbs.db" | "desktop.ini") && !find.get(path.as_str()).is_some_and(|w| w.free(now.get(&path)))
            })
    };
    let mut held: HashSet<String> = HashSet::new();
    let folders: Vec<Pair> = moves.folders.iter().filter(|pair| !same_or_one(workspace, pair) && (others(&pair.0) || moves.now(&pair.1).is_some())).cloned().collect();
    for w in stands {
        if folders.iter().any(|(from, to)| under(&w.path, from) || under(&w.path, to)) || (w.was.is_some() && others(&w.path)) {
            held.insert(w.path.clone());
        }
    }
    for pair in moves.files.iter().filter(|pair| !same_or_one(workspace, pair)) {
        // Its old name is taken, or it went on from its new one: the old one back would make two of it.
        if moves.now(&pair.1).is_some() || find.get(pair.0.as_str()).is_some_and(|old| !old.free(now.get(&pair.0))) {
            held.extend([pair.0.clone(), pair.1.clone()]);
        }
    }
    // A file the turn took away whose place is taken, and nothing says where it went: anything of its kind the turn made
    // may be it.
    let paired: HashSet<&str> = moves.files.iter().flat_map(|(from, to)| [from.as_str(), to.as_str()]).collect();
    let kind = |path: &str| (path.split('/').next().unwrap_or_default().to_owned(), path.rsplit_once('.').map(|(_, end)| end.to_lowercase()));
    let lost: HashSet<_> = stands.iter().filter(|w| w.left.is_none() && !paired.contains(w.path.as_str()) && !w.free(now.get(&w.path))).map(|w| kind(&w.path)).collect();
    held.extend(stands.iter().filter(|w| w.was.is_none() && !paired.contains(w.path.as_str()) && lost.contains(&kind(&w.path))).map(|w| w.path.clone()));
    // A thing and what belongs to it stay together, by both their names.
    loop {
        let before = held.len();
        if before == 0 {
            break;
        }
        for (from, to) in &moves.files {
            let its = |path: &str| path == from || path == to || belongs(from, path) || belongs(to, path);
            if held.iter().any(|path| its(path)) {
                held.extend(stands.iter().filter(|w| its(&w.path)).map(|w| w.path.clone()));
                held.extend([from.clone(), to.clone()]);
            }
        }
        if held.len() == before {
            break;
        }
    }
    (held, folders)
}

/// Whether something moved can go back.
#[derive(Debug, PartialEq, Eq)]
pub enum Way {
    /// Whole, with its newer words if it was written on.
    Free,
    /// Its old name is free, but it was changed in other ways too: the old one would stand beside it.
    Beside,
    /// Its old name is taken, or it went on from its new one.
    Taken,
}

/// How the file that moved from `from` can go back.
pub fn way_back(workspace: &Workspace, wrote: &[Wrote], moves: &Moves, from: &str) -> Res<Way> {
    let stands: Vec<&Wrote> = wrote.iter().filter(|w| w.stands()).collect();
    let now = workspace.versions_now(&stands.iter().map(|w| w.path.clone()).collect::<Vec<_>>())?;
    let held = held(workspace, &stands, &now, moves).0;
    if held.contains(from) {
        return Ok(Way::Taken);
    }
    let stays = written_on(workspace, &stands, &now, moves, &held).1;
    Ok(if moves.files.iter().any(|(old, new)| old == from && stays.contains(new)) { Way::Beside } else { Way::Free })
}

/// Puts the `wanted` files of these changes back as they were, and `left_out`, the moved files checkpoints leave out. A file
/// someone changed since stays. One only renamed or moved, and written on since, gets its old name back with its newer
/// words. One whose old name is taken stays where it is, with all that belongs to it.
pub fn put_back(workspace: &Workspace, wrote: &[Wrote], moves: &Moves, left_out: &[Pair], wanted: &dyn Fn(&str) -> bool) -> Res<Back> {
    let stands: Vec<&Wrote> = wrote.iter().filter(|w| w.stands()).collect();
    let now = workspace.versions_now(&stands.iter().map(|w| w.path.clone()).collect::<Vec<_>>())?;
    let (held, folders) = held(workspace, &stands, &now, moves);
    // A move is one change, asked for by either name.
    let partner: HashMap<&str, &str> = moves.files.iter().flat_map(|(a, b)| [(a.as_str(), b.as_str()), (b.as_str(), a.as_str())]).collect();
    let wanted = |path: &str| wanted(path) || partner.get(path).is_some_and(|other| wanted(other));

    let (renamed, stays) = written_on(workspace, &stands, &now, moves, &held);
    let renamed: Vec<Pair> = renamed.into_iter().filter(|(from, _)| wanted(from)).collect();
    let apart: HashSet<&str> = renamed.iter().flat_map(|(from, to)| [from.as_str(), to.as_str()]).collect();
    // A page that stays under its new name, beside the old one, keeps its pictures there.
    let pictures: Vec<String> = stays.iter().filter_map(|page| pictures_of(page)).collect();
    let goes = |path: &str| wanted(path) && !held.contains(path) && !apart.contains(path) && !pictures.iter().any(|folder| path.starts_with(folder.as_str()));
    let (mut back, mut kept) = hands::put_back(workspace, stands.iter().copied().filter(|w| goes(&w.path)))?;
    kept.extend(stands.iter().filter(|w| held.contains(&w.path) && wanted(&w.path)).map(|w| w.path.clone()));

    let mut rest = renamed.clone();
    rest.extend(left_out.iter().filter(|(from, to)| !folders.iter().any(|(a, b)| under(from, a) || under(to, b))).cloned());
    rest.extend(moves.files.iter().filter(|pair| case_only(pair) && wanted(&pair.0) && !held.contains(&pair.0)).cloned());
    rest.extend(moves.folders.iter().filter(|pair| case_only(pair) && back.iter().chain(renamed.iter().map(|(from, _)| from)).any(|p| under(p, &pair.0) || under(p, &pair.1))).cloned());
    workspace.move_back(&rest)?;
    back.extend(renamed.into_iter().flat_map(|(from, to)| [from, to]));

    // What went back to its old place takes with it what no checkpoint keeps (a page's earlier versions).
    let root = workspace.root();
    let back_there = |(from, to): &&Pair| has_gone(&root.join(to), &root.join(from));
    let mut all: Vec<&Pair> = moves.files.iter().filter(|(from, _)| wanted(from) && !held.contains(from)).collect();
    all.extend(left_out);
    let moved: Vec<Pair> = all.into_iter().filter(back_there).map(|(from, to)| (to.clone(), from.clone())).collect();
    for (from, to) in moved.iter().cloned().chain(moves.folders.iter().filter(|p| !folders.contains(p)).filter(back_there).map(|(from, to)| (to.clone(), from.clone()))) {
        workspace.brought_back(&from, &to);
    }
    // What stays, each thing once: a folder for all that is in it, a page for its pictures.
    let gone_along = |(from, to): &Pair| folders.iter().any(|(a, b)| under(from, a) && under(to, b)) || moves.files.iter().any(|(main, _)| main != from && belongs(main, from));
    let mut stay: Vec<&Pair> = folders.iter().filter(|(a, b)| kept.iter().any(|p| under(p, a) || under(p, b))).collect();
    let asked = |(from, to): &Pair| wanted(from) || kept.iter().any(|p| belongs(from, p) || belongs(to, p));
    stay.extend(moves.files.iter().filter(|pair| held.contains(&pair.0) && asked(pair) && !gone_along(pair)));
    let mut said = (!stay.is_empty() || kept.iter().any(|p| held.contains(p))).then(|| why_it_stays(&stay, moves));
    if let Some(said) = said.as_mut().filter(|_| kept.iter().any(|p| !held.contains(p))) {
        said.push_str(" What was changed again since stays too.");
    }
    Ok(Back { back, kept, moved, said })
}

/// The files only renamed or moved that were changed since, each `(old, new)`: a new name and newer words don't clash, so
/// such a file gets its old name back with the words it has now. Then the new paths of those that were changed in other
/// ways too, which stay.
fn written_on(workspace: &Workspace, stands: &[&Wrote], now: &HashMap<String, String>, moves: &Moves, held: &HashSet<String>) -> (Vec<Pair>, Vec<String>) {
    let find: HashMap<&str, &Wrote> = stands.iter().map(|w| (w.path.as_str(), *w)).collect();
    let text = |v: &Option<String>| v.as_deref().and_then(|v| workspace.read_version(v).ok().flatten());
    let (mut renamed, mut stays) = (Vec::new(), Vec::new());
    for (from, to) in moves.files.iter().filter(|(from, _)| !held.contains(from)) {
        let (Some(old), Some(new)) = (find.get(from.as_str()), find.get(to.as_str())) else { continue };
        let there = now.get(to);
        if old.left.is_some() || new.was.is_some() || there.is_none() || new.free(there) {
            continue;
        }
        let same = !now.contains_key(from) && (old.was == new.left || matches!((text(&old.was), text(&new.left)), (Some(was), Some(left)) if only_moved(from, to, &was, &left)));
        if same { renamed.push((from.clone(), to.clone())) } else { stays.push(to.clone()) }
    }
    (renamed, stays)
}

#[cfg(test)]
mod tests {
    use super::from_first_to_last;

    #[test]
    fn moves_one_after_another_make_one() {
        let net = |raw: &[(&str, &str)]| from_first_to_last(raw.iter().map(|(a, b)| ((*a).to_owned(), (*b).to_owned())).collect());
        let one = |a: &str, b: &str| (a.to_owned(), b.to_owned());
        assert_eq!(net(&[("n/a", "n/b"), ("n/b", "n/c")]), [one("n/a", "n/c")]);
        assert_eq!(net(&[("n/a", "n/b"), ("n/b", "n/a")]), []);
        assert_eq!(net(&[("n/W", "n/J"), ("n/J/a", "n/J/b")]), [one("n/W/a", "n/J/b"), one("n/W", "n/J")]);
        assert_eq!(net(&[("n/W/a", "n/W/b"), ("n/W", "n/J")]), [one("n/W", "n/J"), one("n/W/a", "n/J/b")]);
        // A swap through a third name.
        assert_eq!(net(&[("a", "t"), ("b", "a"), ("t", "b")]), [one("a", "b"), one("b", "a")]);
    }
}
