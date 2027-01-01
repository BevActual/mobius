//! The food table behind Health, and finding in it what a person said they ate. The numbers are the US Department of
//! Agriculture's (`foods.tsv`, made by scripts/foods.mjs); `everyday.tsv` is our own list of what people call common
//! foods and how much one of them is. No model works out a number here: the same words give the same food each time.
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::sync::LazyLock;

/// What the table knows of 100 g of a food, in its order there. The unit is in the window's list (health-nutrients.ts).
pub const NUTRIENTS: [&str; 34] = [
    "kcal", "protein", "carbs", "fat", "fiber", "sugar", "satfat", "monofat", "polyfat", "cholesterol", "sodium", "vita", "vitc", "vitd", "vite", "vitk", "b1",
    "b2", "b3", "b5", "b6", "folate", "b12", "choline", "calcium", "iron", "magnesium", "phosphorus", "potassium", "zinc", "copper", "manganese", "selenium", "water",
];
/// Baby food, and the two groups few people log by hand, come after the rest when words fit them as well.
const LAST_GROUPS: [&str; 3] = ["03", "35", "36"];
const OUNCE: f64 = 28.35;
/// A cup, in ml: what is poured weighs about that many grams when the table doesn't say.
const CUP: f64 = 236.6;

struct Kept {
    id: &'static str,
    name: &'static str,
    /// The table's own words for a household amount of it: grams, and what weighs that ("1 large").
    weights: Vec<(f64, &'static str)>,
    per100: [Option<f64>; 34],
    group: &'static str,
    words: Vec<String>,
    /// How many of its words are a maker's, written in capitals there.
    brand: usize,
}

struct Everyday {
    name: &'static str,
    /// Every name, each as its words.
    names: Vec<Vec<String>>,
    /// Table foods and how many grams of each are in one; one food alone has the whole of it.
    of: Vec<(&'static str, f64)>,
    grams: f64,
    one: &'static str,
}

static TABLE: LazyLock<Vec<Kept>> = LazyLock::new(|| {
    include_str!("foods.tsv").lines().skip(1).filter_map(|line| {
        let mut cells = line.split('\t');
        let (id, group, name, weights) = (cells.next()?, cells.next()?, cells.next()?, cells.next()?);
        let mut per100 = [None; 34];
        for (slot, cell) in per100.iter_mut().zip(cells) { *slot = cell.parse().ok(); }
        let weights = weights.split('|').filter_map(|w| w.split_once('=')).filter_map(|(g, w)| Some((g.parse().ok()?, w))).collect();
        let brand = name.split(|c: char| !c.is_alphanumeric()).filter(|w| w.len() > 2 && w.chars().all(|c| c.is_uppercase())).count();
        Some(Kept { id, name, weights, per100, group, words: words_of(name), brand })
    }).collect()
});
static BY_ID: LazyLock<HashMap<&'static str, usize>> = LazyLock::new(|| TABLE.iter().enumerate().map(|(i, f)| (f.id, i)).collect());
static EVERYDAY: LazyLock<Vec<Everyday>> = LazyLock::new(|| {
    include_str!("everyday.tsv").lines().filter_map(|line| {
        let mut cells = line.split('\t');
        let (names, of, grams, one) = (cells.next()?, cells.next()?, cells.next()?.parse::<f64>().ok()?, cells.next()?);
        let of = of.split('+').map(|p| p.split_once(':').map_or((p, grams), |(id, g)| (id, g.parse().unwrap_or(0.0)))).collect();
        Some(Everyday { name: names.split('|').next()?, names: names.split('|').map(words_of).collect(), of, grams, one })
    }).collect()
});

/// A word without its plural, the same way for what is said and what is in the table.
fn single(word: &str) -> String {
    let w = word.to_lowercase();
    if w.len() <= 3 || !w.is_ascii() { return w; }
    if let Some(stem) = w.strip_suffix("ies").filter(|s| s.len() > 2) { return format!("{stem}y"); }
    if let Some(stem) = w.strip_suffix("oes") { return format!("{stem}o"); }
    if ["ches", "shes", "sses", "xes"].iter().any(|e| w.ends_with(e)) { return w[..w.len() - 2].to_owned(); }
    if w.ends_with('s') && !w.ends_with("ss") && !w.ends_with("us") { return w[..w.len() - 1].to_owned(); }
    w
}

fn words_of(text: &str) -> Vec<String> {
    text.split(|c: char| !(c.is_alphanumeric() || c == '%' || c == '\'')).map(|w| w.trim_matches('\'').replace("'s", "")).filter(|w| !w.is_empty()).map(|w| single(&w)).collect()
}

/// A food, with 100 g of it and what one of it is.
fn told(id: &str, name: &str, usda: &str, grams: f64, one: &str, weights: &[(f64, &str)], per100: &[Option<f64>; 34]) -> Value {
    let numbers: Map<String, Value> = NUTRIENTS.iter().zip(per100).filter_map(|(n, v)| Some(((*n).to_owned(), json!((*v)?)))).collect();
    let mut all = vec![json!({ "grams": grams, "word": one })];
    all.extend(weights.iter().filter(|(g, _)| (g - grams).abs() > 0.5).map(|(g, w)| json!({ "grams": g, "word": w })));
    json!({ "id": id, "name": name, "usda": usda, "grams": grams, "one": one, "weights": all, "per100": numbers })
}

fn of_table(f: &Kept) -> Value {
    let (grams, one) = f.weights.first().map_or((100.0, "100 g"), |(g, w)| (*g, *w));
    told(f.id, f.name, f.name, grams, one, &f.weights, &f.per100)
}

fn of_everyday(e: &Everyday) -> Option<Value> {
    if let [(id, _)] = e.of.as_slice() {
        let f = &TABLE[*BY_ID.get(id)?];
        return Some(told(id, e.name, f.name, e.grams, e.one, &f.weights, &f.per100));
    }
    // Made of several: a number is known only when it is known of every part.
    let parts: Vec<(&Kept, f64)> = e.of.iter().filter_map(|(id, g)| Some((&TABLE[*BY_ID.get(id)?], *g))).collect();
    let whole: f64 = parts.iter().map(|(_, g)| g).sum();
    let per100 = std::array::from_fn(|i| parts.iter().map(|(f, g)| f.per100[i].map(|v| v * g / whole)).sum::<Option<f64>>().map(|v| (v * 1000.0).round() / 1000.0));
    let id = e.of.iter().map(|(id, g)| format!("{id}:{g}")).collect::<Vec<_>>().join("+");
    let made = parts.iter().map(|(f, g)| format!("{g} g {}", f.name)).collect::<Vec<_>>().join("; ");
    Some(told(&id, e.name, &made, e.grams, e.one, &[], &per100))
}

/// The food an id names: one in the table, or one made of several of them (`01077:180+14210:45`).
pub fn food(id: &str) -> Option<Value> {
    if let Some(e) = EVERYDAY.iter().find(|e| e.of.len() > 1 && e.of.iter().map(|(id, g)| format!("{id}:{g}")).collect::<Vec<_>>().join("+") == id) { return of_everyday(e); }
    if let Some(e) = EVERYDAY.iter().find(|e| matches!(e.of.as_slice(), [(one, _)] if *one == id)) { return of_everyday(e); }
    BY_ID.get(id).map(|i| of_table(&TABLE[*i]))
}

/// How well a name's words answer the words asked: 0 for not at all, 1 or more when every word is there.
fn fits(asked: &[String], name: &[String], typing: bool) -> f64 {
    let found = asked.iter().enumerate().filter(|(i, a)| name.iter().any(|n| n == *a || (typing && *i + 1 == asked.len() && a.len() > 1 && n.starts_with(a.as_str())))).count();
    if found == 0 { return 0.0; }
    let (found, asked, name) = (found as f64, asked.len() as f64, name.len() as f64);
    if found < asked { found / asked * 0.5 } else { 1.0 + (found / name).min(1.0) }
}

/// Foods that answer the words, best first, with how well. `typing`: the last word may be only begun.
fn ranked(words: &str, typing: bool) -> Vec<(f64, Value)> {
    let asked: Vec<String> = words_of(words).into_iter().filter(|w| !matches!(w.as_str(), "of" | "the" | "some" | "a" | "an" | "my" | "and" | "with")).collect();
    if asked.is_empty() { return Vec::new(); }
    let everyday = EVERYDAY.iter().filter_map(|e| {
        let best = e.names.iter().map(|n| fits(&asked, n, typing) + if *n == asked { 1.0 } else { 0.0 }).fold(0.0, f64::max);
        (best >= 1.0).then(|| (best + 0.35, of_everyday(e)))
    });
    let table = TABLE.iter().filter_map(|f| {
        let fit = fits(&asked, &f.words, typing);
        if fit < 1.0 { return None; }
        let first = if f.words.first().is_some_and(|w| asked.contains(w)) { 0.2 } else { 0.0 };
        let last = if LAST_GROUPS.contains(&f.group) { 0.3 } else { 0.0 };
        Some((fit + first - last - f.brand as f64 * 0.05, Some(of_table(f))))
    });
    let mut all: Vec<(f64, Value)> = everyday.chain(table).filter_map(|(s, v)| Some((s, v?))).collect();
    all.sort_by(|a, b| b.0.total_cmp(&a.0));
    // The table's own entry for a food the everyday list has already is the same food twice.
    let mut seen = std::collections::HashSet::new();
    all.retain(|(_, v)| seen.insert(v["id"].as_str().unwrap_or_default().to_owned()));
    all
}

/// Foods for words being typed or asked for, best first.
pub fn search(words: &str, most: usize) -> Vec<Value> {
    ranked(words, true).into_iter().take(most).map(|(_, v)| v).collect()
}

/// The food words name: the best one, or the everyday food said in fewer of the words ("a big juicy apple"), marked unsure.
fn named(words: &str) -> Option<(Value, bool)> {
    if let Some((_, v)) = ranked(words, false).into_iter().next() { return Some((v, true)); }
    let asked = words_of(words);
    EVERYDAY.iter().flat_map(|e| e.names.iter().map(move |n| (n, e)))
        .filter(|(n, _)| n.iter().all(|w| asked.contains(w)))
        .max_by_key(|(n, _)| (n.len(), n.last() == asked.last()))
        .and_then(|(_, e)| Some((of_everyday(e)?, false)))
}

/// Foods with the most of a nutrient in what one of them holds, out of the everyday ones.
pub fn rich_in(nutrient: &str, most: usize) -> Vec<Value> {
    let Some(at) = NUTRIENTS.iter().position(|n| *n == nutrient) else { return Vec::new() };
    let mut all: Vec<(f64, &Everyday)> = EVERYDAY.iter().filter_map(|e| match e.of.as_slice() { [(id, _)] => Some((TABLE[*BY_ID.get(id)?].per100[at]? * e.grams / 100.0, e)), _ => None }).collect();
    all.sort_by(|a, b| b.0.total_cmp(&a.0));
    all.iter().take(most).map(|(v, e)| json!({ "name": e.name, "one": e.one, "amount": v })).collect()
}

fn number(word: &str) -> Option<f64> {
    if let Some((a, b)) = word.split_once('/') { return Some(a.parse::<f64>().ok()? / b.parse::<f64>().ok().filter(|b| *b > 0.0)?); }
    if let Ok(n) = word.parse::<f64>() { return (n.is_finite() && n > 0.0).then_some(n); }
    Some(match word {
        "a" | "an" | "one" => 1.0, "two" | "couple" => 2.0, "three" => 3.0, "four" => 4.0, "five" => 5.0, "six" => 6.0, "seven" => 7.0, "eight" => 8.0, "nine" => 9.0,
        "ten" => 10.0, "twelve" | "dozen" => 12.0, "half" | "½" => 0.5, "quarter" | "¼" => 0.25, "¾" => 0.75, "⅓" => 1.0 / 3.0, "⅔" => 2.0 / 3.0,
        _ => return None,
    })
}

/// An amount in grams, in cups' worth, or in how many of the food.
enum Unit { Grams(f64), Cups(f64), Ones }

fn unit(word: &str) -> Option<Unit> {
    Some(match word {
        "g" | "gram" | "gr" => Unit::Grams(1.0), "kg" | "kilo" => Unit::Grams(1000.0), "oz" | "ounce" => Unit::Grams(OUNCE), "lb" | "pound" => Unit::Grams(453.6),
        "ml" | "milliliter" | "millilitre" => Unit::Cups(1.0 / CUP), "l" | "liter" | "litre" => Unit::Cups(1000.0 / CUP), "cl" => Unit::Cups(10.0 / CUP),
        "cup" | "mug" | "glass" | "glas" => Unit::Cups(1.0), "bowl" => Unit::Cups(1.5), "tbsp" | "tablespoon" => Unit::Cups(1.0 / 16.0), "tsp" | "teaspoon" => Unit::Cups(1.0 / 48.0), "floz" => Unit::Cups(1.0 / 8.0),
        "slice" | "piece" | "serving" | "portion" | "scoop" | "can" | "bottle" | "handful" | "plate" | "order" | "container" | "pot" | "packet" | "bag" | "shot" => Unit::Ones,
        _ => return None,
    })
}

/// A household amount written as "2 tablespoons", ".5 cup, chopped" or "half cup": how many cups that is.
fn cups_in(words: &str) -> Option<f64> {
    let lower = words.to_lowercase();
    let mut n = 1.0;
    for w in lower.split(|c: char| c.is_whitespace() || c == ',') {
        if let Some(v) = number(w) { n = v; continue; }
        return match unit(&single(w))? { Unit::Cups(c) if w != "ml" => Some(n * c), _ => None };
    }
    None
}

fn grams_of(food: &Value, n: f64, unit: Option<&Unit>) -> (f64, bool) {
    let one = food["grams"].as_f64().unwrap_or(100.0);
    match unit {
        Some(Unit::Grams(g)) => (n * g, true),
        Some(Unit::Cups(c)) => {
            let cup = food["weights"].as_array().into_iter().flatten().find_map(|w| Some(w["grams"].as_f64()? / cups_in(w["word"].as_str()?)?));
            // "A glass of wine" is the glass the table means, not a cup of it.
            if (*c - 1.0).abs() < 0.001 && matches!(food["one"].as_str(), Some("glass" | "cup")) { return (n * one, true); }
            (n * c * cup.unwrap_or(CUP), cup.is_some())
        }
        _ => (n * one, true),
    }
}

const MEALS: [(&str, &str); 6] = [("breakfast", "Breakfast"), ("brunch", "Lunch"), ("lunch", "Lunch"), ("dinner", "Dinner"), ("supper", "Dinner"), ("snack", "Snack")];

/// "150g" as "150 g", and "fl oz" as one word.
fn spaced(text: &str) -> String {
    let mut out = String::new();
    let mut before = ' ';
    for c in text.to_lowercase().chars() {
        if "½¼¾⅓⅔".contains(c) || (before.is_ascii_digit() && c.is_alphabetic()) { out.push(' '); }
        out.push(c);
        before = c;
    }
    out.replace("fl oz", "floz").replace("fluid ounces", "floz").replace("fluid ounce", "floz")
}

/// What a person said they ate, food by food: each with the words it came from, its grams, and the food when one fits.
/// `{ "meal": "Lunch" | null, "foods": [{ "words", "food", "grams", "sure" }] }`
pub fn read_meal(said: &str) -> Value {
    let mut text = spaced(said.trim());
    let mut meal = None;
    for (word, name) in MEALS {
        for lead in [format!("{word}:"), format!("for {word}"), format!("for a {word}"), format!("at {word}")] {
            if let Some(at) = text.find(&lead) { meal = Some(name); text.replace_range(at..at + lead.len(), " "); }
        }
        if let Some(rest) = text.strip_prefix(&format!("{word} ")) { meal = Some(name); text = rest.trim_start_matches("was ").to_owned(); }
    }
    for lead in ["i had ", "i ate ", "i just had ", "i just ate ", "i drank ", "had ", "ate ", "drank ", "just had "] {
        if let Some(rest) = text.trim_start().strip_prefix(lead) { text = rest.to_owned(); break; }
    }
    // A food whose name has an "and" or a "with" in it is one food.
    let mut whole: Vec<String> = include_str!("everyday.tsv").lines().filter_map(|l| l.split('\t').next()).flat_map(|n| n.split('|')).filter(|n| n.contains(" and ") || n.contains(" with ") || n.contains('&')).map(str::to_lowercase).collect();
    whole.sort_by_key(|n| std::cmp::Reverse(n.len()));
    for name in whole { text = text.replace(&name, &name.replace(' ', "\u{1}").replace('&', "\u{2}")); }
    let mut text = text.replace(['\n', ';', '+', '&'], ",");
    for join in [" and ", " with ", " plus ", " then "] { text = text.replace(join, ","); }
    let foods: Vec<Value> = text.split(',').map(|p| p.replace('\u{1}', " ").replace('\u{2}', "&")).map(|p| p.trim().trim_end_matches('.').to_owned()).filter(|p| !p.is_empty()).take(30).map(|p| read_one(&p)).collect();
    json!({ "meal": meal, "foods": foods })
}

fn read_one(part: &str) -> Value {
    let tokens: Vec<&str> = part.split_whitespace().collect();
    let (mut n, mut of, mut size, mut rest) = (None::<f64>, None, 1.0, Vec::new());
    for (i, t) in tokens.iter().enumerate() {
        let word = single(t);
        // An amount comes before the food or after it: "150 g chicken", "chicken 150 g". "Half a cup" is half of one.
        if let Some(v) = number(&word).filter(|_| rest.is_empty() || t.starts_with(|c: char| c.is_ascii_digit())) {
            let article = matches!(word.as_str(), "a" | "an");
            n = Some(match n {
                Some(was) if article => was,
                // "half a dozen" is six; "1 1/2" is one and a half; "a dozen" is twelve.
                Some(was) if was < 1.0 => was * v,
                Some(was) if v < 1.0 && !matches!(tokens.get(i.wrapping_sub(1)), Some(&"a" | &"an")) => was + v,
                _ => v,
            });
            continue;
        }
        if of.is_none() && let Some(u) = unit(&word).filter(|_| n.is_some() || i == 0) && i + 1 < tokens.len() + usize::from(!rest.is_empty()) { of = Some((u, word)); continue; }
        if matches!(word.as_str(), "of" | "some" | "the" | "my" | "about" | "around" | "x") { continue; }
        match word.as_str() { "small" | "little" => { size = 0.75; continue; } "large" | "big" => { size = 1.25; continue; } "medium" => continue, _ => {} }
        rest.push(*t);
    }
    let words = rest.join(" ");
    let found = named(&words).or_else(|| of.as_ref().and_then(|(_, w)| named(w)));
    let Some((food, sure)) = found else { return json!({ "words": part, "food": null, "grams": null, "sure": false }) };
    let (grams, known) = grams_of(&food, n.unwrap_or(1.0) * size, of.as_ref().map(|(u, _)| u));
    json!({ "words": part, "food": food, "grams": (grams * 10.0).round() / 10.0, "sure": sure && known })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    fn read(said: &str) -> Vec<(String, f64)> {
        read_meal(said)["foods"].as_array().unwrap().iter().map(|f| (f["food"]["name"].as_str().unwrap_or("?").to_owned(), f["grams"].as_f64().unwrap_or(0.0))).collect()
    }
    fn one(said: &str) -> (String, f64) { let mut all = read(said); assert_eq!(all.len(), 1, "{said}: {all:?}"); all.remove(0) }

    #[test]
    fn the_table_is_whole_and_every_everyday_food_is_in_it() {
        assert_eq!(TABLE.len(), 8789);
        let egg = food("01123").unwrap();
        assert_eq!((egg["name"].as_str(), egg["per100"]["kcal"].as_f64(), egg["per100"]["protein"].as_f64()), (Some("Egg"), Some(143.0), Some(12.56)));
        for e in EVERYDAY.iter() {
            assert!(e.of.iter().all(|(id, _)| BY_ID.contains_key(id)), "{} is not in the table", e.name);
            assert!((e.of.iter().map(|(_, g)| g).sum::<f64>() - e.grams).abs() < 0.01, "{}: its parts are not {} g", e.name, e.grams);
            assert!(of_everyday(e).unwrap()["per100"]["kcal"].is_number(), "{} has no calories", e.name);
        }
        let mut names: Vec<_> = EVERYDAY.iter().flat_map(|e| &e.names).collect();
        let all = names.len();
        names.sort();
        names.dedup();
        assert!(all - names.len() < 40, "one name for two foods");
    }

    #[test]
    fn a_number_nobody_has_stays_unknown() {
        // The table has a flat white's vitamin D from its milk, and no choline for some foods: blank there, not 0 here.
        let blank = TABLE.iter().find(|f| f.per100[13].is_none()).unwrap();
        assert!(food(blank.id).unwrap()["per100"].get("vitd").is_none());
        assert!(food("04053").unwrap()["per100"]["vitd"].as_f64() == Some(0.0), "olive oil has none, and the table says so");
    }

    #[test]
    fn what_was_eaten_is_read_from_the_words() {
        assert_eq!(read("Two eggs and toast"), [("Egg".into(), 100.0), ("Toast".into(), 25.0)]);
        assert_eq!(read("150g chicken breast, a cup of rice and broccoli"), [("Chicken breast".into(), 150.0), ("White rice".into(), 158.0), ("Broccoli".into(), 78.0)]);
        assert_eq!(one("chicken 200 g"), ("Chicken breast".into(), 200.0));
        assert_eq!(one("half a cup of blueberries"), ("Blueberries".into(), 74.0));
        assert_eq!(one("1 1/2 cups oatmeal"), ("Oatmeal".into(), 351.0));
        assert_eq!(one("2 tbsp peanut butter"), ("Peanut butter".into(), 32.0));
        assert_eq!(one("two slices of pizza"), ("Pizza".into(), 192.0));
        assert_eq!(one("mac and cheese"), ("Mac and cheese".into(), 210.0));
        assert_eq!(one("a glass of red wine"), ("Red wine".into(), 147.0));
        assert_eq!(one("a cup of coffee"), ("Coffee".into(), 237.0));
        assert_eq!(read("coffee with milk"), [("Coffee with milk".into(), 237.0)]);
        assert_eq!(one("a large apple"), ("Apple".into(), 227.5));
        assert_eq!(one("6 oz salmon"), ("Salmon".into(), 170.1));
        assert_eq!(one("2% milk"), ("2% milk".into(), 244.0));
        assert_eq!(one("3 scrambled eggs"), ("Scrambled eggs".into(), 183.0));
        assert_eq!(one("250 ml milk").0, "Milk");
        assert!((one("250 ml milk").1 - 257.8).abs() < 1.0);
    }

    #[test]
    fn the_meal_is_taken_from_the_words_and_what_is_not_a_food_is_said() {
        let lunch = read_meal("I had a burger and fries for lunch");
        assert_eq!((lunch["meal"].as_str(), lunch["foods"].as_array().unwrap().len()), (Some("Lunch"), 2));
        assert_eq!(read_meal("breakfast: porridge")["foods"][0]["food"]["name"], "Oatmeal");
        let odd = read_meal("a zorblax");
        assert!(odd["foods"][0]["food"].is_null());
        assert_eq!(odd["foods"][0]["words"], "a zorblax");
        // An everyday food among words the table has no name for: found, and marked unsure.
        let unsure = &read_meal("grandma's honeycrisp apple")["foods"][0];
        assert_eq!((unsure["food"]["name"].as_str(), unsure["sure"].as_bool()), (Some("Apple"), Some(false)));
    }

    #[test]
    fn searching_puts_the_plain_food_first() {
        for (words, name) in [("ban", "Banana"), ("chick", "Chicken breast"), ("greek yog", "Greek yogurt"), ("rice", "White rice"), ("salm", "Salmon"), ("egg", "Egg")] {
            assert_eq!(search(words, 5)[0]["name"], name, "{words}");
        }
        assert!(search("lamb shoulder roasted", 5)[0]["usda"].as_str().unwrap().starts_with("Lamb"));
        assert!(search("", 5).is_empty());
        assert!(rich_in("vitd", 4).iter().any(|f| f["name"] == "Salmon" || f["name"] == "Trout"));
    }
}
