//! Health: what Mobius reads and writes in it. A person's record is `health/<folder>/<record>.json` (goals, saved meals,
//! routines, the numbers they track); what happened is beside it, one CSV a year of each kind (`<record> files/food-2026.csv`,
//! `sets-2026.csv`, `numbers-2026.csv`), so it opens in any spreadsheet. The window writes the same files
//! (apps/desktop/src/apps/health/health-format.ts; a test there checks the columns agree).
//!
//! Mobius names the foods and how much of them there was. The calories and the rest come from the food table, here, and
//! what it writes waits for the person: a row that waits isn't counted until they press Keep.
pub mod foods;

use crate::notes::Notes;
use crate::sheets::{parse_csv, write_csv};
use foods::NUTRIENTS;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

pub const FOODS: &str = "health.foods";
pub const LOG: &str = "health.log";
pub const DAYS: &str = "health.days";
/// The columns of a year of food, before its nutrients.
pub const FOOD_COLUMNS: [&str; 11] = ["id", "date", "time", "meal", "food", "usda", "grams", "amount", "about", "waiting", "photo"];
pub const FOLDER: &str = "Health";
pub const RECORD: &str = "My health";

pub fn is_health_tool(name: &str) -> bool {
    name == FOODS || name == LOG || name == DAYS
}

/// What a new record holds, as `starterRecord` in the window writes it. No goal: that is the person's to choose.
pub fn starter(_title: &str) -> String {
    concat!(
        "{\n",
        "  \"version\": 1,\n",
        "  \"units\": \"us\",\n",
        "  \"goals\": {},\n",
        "  \"meals\": [],\n",
        "  \"routines\": [],\n",
        "  \"numbers\": [\n",
        "    {\"id\":\"weight\",\"name\":\"Weight\",\"unit\":\"lb\"},\n",
        "    {\"id\":\"steps\",\"name\":\"Steps\",\"unit\":\"\"},\n",
        "    {\"id\":\"sleep\",\"name\":\"Sleep\",\"unit\":\"min\"}\n",
        "  ]\n",
        "}\n",
    )
    .to_owned()
}

pub fn tool_descriptions() -> Vec<Value> {
    let path = json!({ "type": "string", "description": "The person's record: health/<folder>/<record>.json. Left out: the only one there is." });
    vec![
        json!({ "name": FOODS, "capability": "files.read", "resource_folder": "health/",
            "description": "Find foods in the food table (US Department of Agriculture, 8,789 foods) to log with health.log. Give each food in plain words with how it was cooked (\"chicken breast, grilled\"). For each: its id, its name, what one of it weighs, and calories, protein, carbs and fat in 100 g. Never use a calorie number from anywhere else.",
            "input_schema": { "type": "object", "properties": { "foods": { "type": "array", "items": { "type": "string" }, "description": "The foods to find, one each." } }, "required": ["foods"] } }),
        json!({ "name": LOG, "capability": "files.write", "resource_arg": "path", "resource_folder": "health/",
            "description": "Put a meal in the person's Health for them to keep: you say which foods (ids from health.foods) and how many grams, the food table gives the numbers. It waits there with Edit, Discard and Keep, and counts once they keep it. Log only what was eaten or is in the picture. Say what a picture can't show (oil, butter, sugar, what is under something) in `note`, in one short sentence.",
            "input_schema": { "type": "object", "properties": {
                "path": path,
                "meal": { "type": "string", "enum": ["Breakfast", "Lunch", "Dinner", "Snack"] },
                "date": { "type": "string", "description": "YYYY-MM-DD. Left out: today." },
                "time": { "type": "string", "description": "HH:MM. Left out: now." },
                "photo": { "type": "string", "description": "The name of the photo it was read from, when the person's message gives one." },
                "note": { "type": "string", "description": "What isn't known, in one short sentence." },
                "instead_of": { "type": "string", "description": "The id of a meal this one takes the place of, when the person's message gives one. Give the whole meal as it should be." },
                "foods": { "type": "array", "items": { "type": "object", "properties": {
                    "id": { "type": "string", "description": "From health.foods." },
                    "grams": { "type": "number" },
                    "name": { "type": "string", "description": "What to call it, when the person said it another way." } }, "required": ["id", "grams"] } } },
                "required": ["meal", "foods"] } }),
        json!({ "name": DAYS, "capability": "files.read", "resource_arg": "path", "resource_folder": "health/",
            "description": "What a person's Health says of each day from one date to another: calories, protein, carbs and fat, what was eaten and when, workouts with their sets, and the numbers they track (weight, sleep, steps and their own). Use it to answer questions about how they eat, train or sleep. Days with nothing in them are left out: nothing written down is not the same as nothing eaten.",
            "input_schema": { "type": "object", "properties": { "path": path, "from": { "type": "string", "description": "YYYY-MM-DD" }, "to": { "type": "string", "description": "YYYY-MM-DD" } }, "required": ["from", "to"] } }),
    ]
}

/// A tool Mobius uses, once the core has allowed it. The path that changed, when one did, comes with its answer.
pub fn run(notes: &Notes, tool: &str, args: &Value, now: chrono::NaiveDateTime) -> Result<(String, Option<String>), String> {
    if tool == FOODS {
        let asked: Vec<&str> = args["foods"].as_array().into_iter().flatten().filter_map(Value::as_str).take(30).collect();
        if asked.is_empty() { return Err("Say which foods to find.".into()); }
        return Ok((Value::Array(asked.iter().map(|w| json!({ "asked": w, "found": foods::search(w, 5).iter().map(short).collect::<Vec<_>>() })).collect()).to_string(), None));
    }
    let path = record(notes, args["path"].as_str(), tool == LOG)?;
    if tool == LOG { return log(notes, &path, args, now).map(|said| (said, Some(path))); }
    days(notes, &path, args).map(|said| (said, None))
}

fn short(food: &Value) -> Value {
    let p = &food["per100"];
    json!({ "id": food["id"], "name": food["name"], "is": food["usda"], "one": { "word": food["one"], "grams": food["grams"] }, "per_100_g": { "kcal": p["kcal"], "protein": p["protein"], "carbs": p["carbs"], "fat": p["fat"] } })
}

/// The record meant, inside its folder. One is made when there is none and something is to be written.
fn record(notes: &Notes, said: Option<&str>, make: bool) -> Result<String, String> {
    if let Some(path) = said.map(str::trim).map(|p| p.trim_start_matches('/')).map(|p| p.strip_prefix("health/").unwrap_or(p)).filter(|p| !p.is_empty()) {
        notes.read(path)?;
        return Ok(path.to_owned());
    }
    let list = notes.list()?;
    let all: Vec<&str> = list.as_array().into_iter().flatten().flat_map(|f| f["pages"].as_array().into_iter().flatten()).filter_map(|p| p["path"].as_str()).collect();
    match all.as_slice() {
        [one] => Ok((*one).to_owned()),
        [] if make => Ok(notes.create_page(&notes.ensure_notebook(FOLDER)?, RECORD)?["path"].as_str().unwrap_or_default().to_owned()),
        [] => Err("There is nothing in Health yet.".into()),
        many => Err(format!("Say which record: {}.", many.iter().map(|p| format!("health/{p}")).collect::<Vec<_>>().join(", "))),
    }
}

/// A number as the files hold it: three places at most, and no trailing zeros.
fn plain(v: f64) -> String {
    let v = (v * 1000.0).round() / 1000.0;
    if v == 0.0 { "0".into() } else { v.to_string() }
}

fn log(notes: &Notes, path: &str, args: &Value, now: chrono::NaiveDateTime) -> Result<String, String> {
    let date = match args["date"].as_str() { Some(d) => chrono::NaiveDate::parse_from_str(d.trim(), "%Y-%m-%d").map_err(|_| format!("{d} is not a date like 2026-12-31."))?, None => now.date() };
    let time = match args["time"].as_str() { Some(t) => chrono::NaiveTime::parse_from_str(t.trim(), "%H:%M").map_err(|_| format!("{t} is not a time like 08:30."))?, None => now.time() };
    let meal = args["meal"].as_str().filter(|m| ["Breakfast", "Lunch", "Dinner", "Snack"].contains(m)).ok_or("Say which meal: Breakfast, Lunch, Dinner or Snack.")?;
    let given = args["foods"].as_array().filter(|f| !f.is_empty() && f.len() <= 40).ok_or("Say which foods, 40 at most.")?;
    let columns: Vec<&str> = FOOD_COLUMNS.iter().copied().chain(NUTRIENTS).collect();
    let year = format!("food-{}", date.format("%Y"));
    let mut rows = notes.texts_beside(path, "csv")?.into_iter().find(|(n, _)| *n == year).map(|(_, t)| parse_csv(&t)).unwrap_or_default();
    // The columns that are there keep their places: a person may have added one of their own.
    if rows.is_empty() { rows.push(columns.iter().map(|c| (*c).to_owned()).collect()); }
    for c in &columns { if !rows[0].iter().any(|h| h == c) { rows[0].push((*c).to_owned()); } }
    let head = rows[0].clone();
    // A meal put right has the id of the one it replaces and a ~: what was kept stays until the person keeps the new one.
    let group = match args["instead_of"].as_str().map(|m| m.trim().trim_end_matches('~')).filter(|m| !m.is_empty()) {
        Some(was) => {
            let column = |name: &str| head.iter().position(|h| h == name);
            let (id, waits) = (column("id"), column("waiting"));
            let of = |row: &[String]| id.and_then(|i| row.get(i)).and_then(|v| v.rsplit_once('-')).is_some_and(|(m, _)| m.trim_end_matches('~') == was);
            if !rows.iter().skip(1).any(|r| of(r)) { return Err(format!("There is no meal {was} to put right that year. Leave instead_of out to add one.")); }
            let mut at = 0;
            rows.retain(|r| { at += 1; at == 1 || !of(r) || waits.and_then(|i| r.get(i)).is_none_or(|w| w.is_empty()) });
            format!("{was}~")
        }
        None => format!("m{}", now.and_utc().timestamp_millis()),
    };
    let photo = args["photo"].as_str().map(str::trim).filter(|p| !p.contains(['/', '\\'])).unwrap_or_default();
    // What a photo or a guess can't show is said where the person decides, on the first row of the meal.
    let note: String = args["note"].as_str().unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect();
    let (mut kcal, mut told) = (0.0, Vec::new());
    for (i, f) in given.iter().enumerate() {
        let id = f["id"].as_str().unwrap_or_default();
        let food = foods::food(id).ok_or_else(|| format!("There is no food {id}: use an id health.foods gave."))?;
        let grams = f["grams"].as_f64().filter(|g| *g > 0.0 && *g <= 5000.0).ok_or_else(|| format!("Say how many grams of {} there were, up to 5000.", food["name"].as_str().unwrap_or(id)))?;
        let name = f["name"].as_str().map(str::trim).filter(|n| !n.is_empty() && n.len() <= 80).or(food["name"].as_str()).unwrap_or(id);
        let mut row: BTreeMap<&str, String> = BTreeMap::from([
            ("id", format!("{group}-{i}")), ("date", date.format("%Y-%m-%d").to_string()), ("time", time.format("%H:%M").to_string()), ("meal", meal.into()), ("food", name.into()), ("usda", id.into()),
            ("grams", plain(grams)), ("about", if photo.is_empty() { String::new() } else { "yes".into() }), ("waiting", if i == 0 && !note.is_empty() { format!("yes: {note}") } else { "yes".into() }), ("photo", photo.into()),
        ]);
        for n in NUTRIENTS { if let Some(v) = food["per100"][n].as_f64() { row.insert(n, plain(v * grams / 100.0)); } }
        kcal += food["per100"]["kcal"].as_f64().unwrap_or(0.0) * grams / 100.0;
        told.push(format!("{name} {} g", plain(grams)));
        rows.push(head.iter().map(|h| row.remove(h.as_str()).unwrap_or_default()).collect());
    }
    notes.put_text_beside(path, &format!("{year}.csv"), &write_csv(&rows))?;
    Ok(format!("{meal} is in Health, waiting for the person to keep it: {}. About {} calories, from the food table. It is not counted until they press Keep.", told.join(", "), kcal.round()))
}

fn days(notes: &Notes, path: &str, args: &Value) -> Result<String, String> {
    let day = |k: &str| args[k].as_str().map(str::trim).filter(|d| chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_ok()).ok_or_else(|| format!("Say `{k}` as a date like 2026-12-31."));
    let (from, to) = (day("from")?, day("to")?);
    let mut out: BTreeMap<String, Map<String, Value>> = BTreeMap::new();
    for (name, text) in notes.texts_beside(path, "csv")? {
        let Some((kind, year)) = name.split_once('-') else { continue };
        if year < &from[..4] || year > &to[..4] { continue; }
        let rows = parse_csv(&text);
        let Some(head) = rows.first() else { continue };
        let at = |row: &[String], c: &str| head.iter().position(|h| h == c).and_then(|i| row.get(i)).cloned().unwrap_or_default();
        for row in &rows[1..] {
            let date = at(row, "date");
            if date.as_str() < from || date.as_str() > to || (kind == "food" && !at(row, "waiting").is_empty()) { continue; }
            let day = out.entry(date).or_default();
            let mut add = |key: &str, v: Value| if let Some(list) = day.entry(key.to_owned()).or_insert_with(|| json!([])).as_array_mut() { list.push(v) };
            match kind {
                "food" => {
                    add("eaten", json!(format!("{} {}, {} g, {} kcal", at(row, "time"), at(row, "food"), at(row, "grams"), at(row, "kcal"))));
                    for n in ["kcal", "protein", "carbs", "fat"] {
                        let v = at(row, n).parse::<f64>().unwrap_or(0.0);
                        let sum = day.get(n).and_then(Value::as_f64).unwrap_or(0.0) + v;
                        day.insert(n.to_owned(), json!((sum * 10.0).round() / 10.0));
                    }
                }
                "sets" => {
                    let amounts = [("weight", at(row, "unit")), ("reps", "reps".into()), ("seconds", "s".into()), ("distance", at(row, "far"))].into_iter().filter(|(c, _)| !at(row, c).is_empty()).map(|(c, u)| format!("{} {u}", at(row, c))).collect::<Vec<_>>().join(", ");
                    add("workouts", json!(format!("{} {}: {} {amounts}", at(row, "start"), at(row, "workout"), at(row, "exercise")).trim().to_owned()));
                }
                "numbers" => {
                    let second = at(row, "second");
                    let value = if second.is_empty() { at(row, "value") } else { format!("{}/{second}", at(row, "value")) };
                    day.insert(at(row, "what"), json!(value));
                }
                _ => {}
            }
        }
    }
    let count = out.len();
    if count > 400 { return Err("Ask for a year at most.".into()); }
    Ok(json!({ "days": out, "with_something_in_them": count, "note": "Sleep is in minutes. Calories are what was written down, which may not be all of it." }).to_string())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    fn kept(name: &str) -> (Notes, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("mobius-health-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        (Notes::in_folder(dir.join("workspace"), dir.join("checkpoints"), "health").of_files("json", starter).with_files(), dir)
    }
    fn at() -> chrono::NaiveDateTime { chrono::NaiveDate::from_ymd_opt(2026, 12, 30).unwrap().and_hms_opt(12, 40, 0).unwrap() }

    fn said_rows(dir: &std::path::Path) -> Vec<String> { std::fs::read_to_string(dir.join("workspace/health/Health/My health files/food-2026.csv")).unwrap().lines().map(str::to_owned).collect() }

    #[test]
    fn a_meal_waits_and_its_numbers_are_the_tables() {
        let (notes, dir) = kept("log");
        assert!(run(&notes, DAYS, &json!({ "from": "2026-12-01", "to": "2026-12-31" }), at()).unwrap_err().contains("nothing"));
        let (said, path) = run(&notes, LOG, &json!({ "meal": "Lunch", "photo": "lunch.png", "note": "Oil doesn't show in a photo.", "foods": [{ "id": "05064", "grams": 150 }, { "id": "20045", "grams": 180, "name": "Rice" }] }), at()).unwrap();
        assert_eq!(path.as_deref(), Some("Health/My health.json"));
        assert!(said.contains("482 calories") && said.contains("until they press Keep"), "{said}");
        let year = std::fs::read_to_string(dir.join("workspace/health/Health/My health files/food-2026.csv")).unwrap();
        let rows = parse_csv(&year);
        assert_eq!(rows[0].len(), FOOD_COLUMNS.len() + NUTRIENTS.len());
        assert_eq!(rows[1][1..11].iter().map(String::as_str).collect::<Vec<_>>(), ["2026-12-30", "12:40", "Lunch", "Chicken breast", "05064", "150", "", "yes", "yes: Oil doesn't show in a photo.", "lunch.png"]);
        assert_eq!(rows[1][11], "247.5");
        assert_eq!((rows[2][4].as_str(), rows[2][9].as_str()), ("Rice", "yes"));
        // Put right before it was kept: the first one goes. After: it stays until the new one is kept.
        let id = said_rows(&dir)[1].split('-').next().unwrap().to_owned();
        run(&notes, LOG, &json!({ "meal": "Lunch", "instead_of": id, "foods": [{ "id": "05064", "grams": 100 }] }), at()).unwrap();
        assert_eq!(said_rows(&dir).len(), 2);
        assert!(said_rows(&dir)[1].starts_with(&format!("{id}~-0,")));
        assert!(run(&notes, LOG, &json!({ "meal": "Lunch", "instead_of": "nope", "foods": [{ "id": "05064", "grams": 100 }] }), at()).is_err());
        // What waits is not counted.
        assert!(run(&notes, DAYS, &json!({ "from": "2026-12-01", "to": "2026-12-31" }), at()).unwrap().0.contains("\"days\":{}"));
        std::fs::write(dir.join("workspace/health/Health/My health files/food-2026.csv"), year.replace("yes: Oil doesn't show in a photo.", "").replace(",yes,yes,", ",yes,,")).unwrap();
        let said: Value = serde_json::from_str(&run(&notes, DAYS, &json!({ "from": "2026-12-01", "to": "2026-12-31" }), at()).unwrap().0).unwrap();
        assert_eq!(said["days"]["2026-12-30"]["kcal"], json!(481.5));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_food_that_is_not_in_the_table_is_refused_and_nothing_is_written() {
        let (notes, dir) = kept("refused");
        for foods in [json!([{ "id": "99999", "grams": 100 }]), json!([{ "id": "05064", "grams": 0 }]), json!([])] {
            assert!(run(&notes, LOG, &json!({ "meal": "Lunch", "foods": foods }), at()).is_err());
        }
        assert!(!dir.join("workspace/health/Health/My health files").exists());
        let found: Value = serde_json::from_str(&run(&notes, FOODS, &json!({ "foods": ["grilled chicken breast"] }), at()).unwrap().0).unwrap();
        assert!(found[0]["found"][0]["name"].as_str().unwrap().to_lowercase().contains("chicken"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
