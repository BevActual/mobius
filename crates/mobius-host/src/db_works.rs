//! Columns that work themselves out (Database): kept beside a database's tables, never in them, and read as SQL. Three
//! kinds: `work` is a formula over the row's own columns, `look` a column of the row a link points at, and `add` adds up
//! (or counts, averages…) the rows of another table that link here. What one says is turned into one SQL expression
//! here, so the window, an export and the agent all read the same number, and nothing typed in one is ever run as SQL.
//! Other tables are read as `main.<table>`: the SQL also stands in statements that give a table's name a new meaning
//! (`with_worked` in database.rs).
use std::collections::HashMap;

use serde_json::{Map, Value, json};

pub const MAX_WORKS: usize = 30;
/// The longest expression one column may come to, once the columns it looks at are written out in it.
const MAX_EXPR: usize = 6_000;
const MAX_FORMULA: usize = 1_000;
const MAX_DEPTH: usize = 40;
const HOWS: [&str; 5] = ["sum", "count", "average", "min", "max"];
const OPS: [&str; 8] = ["contains", "lacks", "is", "isNot", "gt", "lt", "empty", "filled"];

/// A table as these columns see it.
#[derive(Default)]
pub struct Table {
    pub columns: Vec<(String, String)>,
    pub links: HashMap<String, String>,
    pub works: Vec<Value>,
}
pub type Tables = HashMap<String, Table>;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Number,
    Text,
    Day,
    /// Whatever the column holds.
    Any,
}
impl Kind {
    pub fn as_type(self) -> &'static str {
        match self {
            Kind::Number => "NUMERIC",
            Kind::Day => "DATE",
            Kind::Text | Kind::Any => "TEXT",
        }
    }
    fn of_type(t: &str) -> Kind {
        let t = t.to_ascii_uppercase();
        if t.contains("DATE") {
            Kind::Day
        } else if ["INT", "REAL", "FLOA", "DOUB", "NUM", "DEC"].iter().any(|k| t.contains(k)) {
            Kind::Number
        } else {
            Kind::Any
        }
    }
}

/// An expression, and what it comes to. `plain` is a column as it is kept, which may hold anything.
#[derive(Clone, Debug)]
struct Expr {
    sql: String,
    kind: Kind,
    plain: bool,
}
fn made(sql: String, kind: Kind) -> Expr {
    Expr { sql, kind, plain: false }
}

fn quote(ident: &str) -> String {
    format!("\"{}\"", ident.replace('"', "\"\""))
}
fn text(t: &str) -> String {
    format!("'{}'", t.replace('\0', "").replace('\'', "''"))
}

/// The expression as a number: words in a column of numbers count as nothing, not as 0.
fn number(e: &Expr) -> String {
    if e.plain {
        let s = &e.sql;
        return format!("(CASE WHEN typeof({s}) IN ('integer', 'real') THEN {s} WHEN {s} <> '' AND {s} NOT GLOB '*[^-0-9.]*' THEN {s} + 0 END)");
    }
    if e.kind == Kind::Number { e.sql.clone() } else { format!("({} + 0)", e.sql) }
}
/// As a number that is 0 when there is none, so adding to an empty cell gives what was added.
fn or_nothing(e: &Expr) -> String {
    format!("coalesce({}, 0)", number(e))
}
/// As words, nothing being no words; a number without the `.0` SQLite writes.
fn words(e: &Expr) -> String {
    let s = &e.sql;
    if e.kind == Kind::Number { format!("(CASE WHEN {s} IS NULL THEN '' WHEN typeof({s}) = 'text' THEN {s} ELSE printf('%.15g', {s}) END)") } else { format!("coalesce({s}, '')") }
}

pub struct Works<'a> {
    pub tables: &'a Tables,
    /// The computed columns being written out, so one that looks at itself is found.
    trail: Vec<(String, String)>,
    aliases: usize,
}

impl<'a> Works<'a> {
    pub fn new(tables: &'a Tables) -> Works<'a> {
        Works { tables, trail: Vec::new(), aliases: 0 }
    }

    fn table(&self, name: &str) -> Result<&'a Table, String> {
        self.tables.get(name).ok_or_else(|| format!("There is no table called {name} any more."))
    }
    fn alias(&mut self) -> String {
        self.aliases += 1;
        format!("\"__mobius_{}\"", self.aliases)
    }

    /// One computed column of `table` as SQL to select FROM that table (by its own name), and what it comes to.
    pub fn sql(&mut self, table: &str, def: &Value) -> Result<(String, Kind), String> {
        self.trail.clear();
        self.aliases = 0;
        let e = self.write_out(table, &quote(table), def)?;
        Ok((e.sql, e.kind))
    }

    /// Any column of `table` as SQL to select FROM that table, as a person sees it: a link by the name of its row.
    pub fn read(&mut self, table: &str, column: &str) -> Result<String, String> {
        self.trail.clear();
        self.aliases = 0;
        Ok(self.column(table, &quote(table), column)?.sql)
    }

    fn write_out(&mut self, table: &str, alias: &str, def: &Value) -> Result<Expr, String> {
        let get = |k: &str| def.get(k).and_then(Value::as_str).unwrap_or_default();
        let me = (table.to_owned(), get("name").to_owned());
        if self.trail.contains(&me) {
            return Err(format!("{} looks at itself.", me.1));
        }
        self.trail.push(me);
        let got = match get("kind") {
            "work" => Formula::new(get("formula")).and_then(|mut f| f.whole(self, table, alias)),
            "look" => self.look_up(table, alias, get("link"), get("column")),
            "add" => self.add_up(table, alias, def),
            _ => Err("That is not a kind of column.".into()),
        };
        self.trail.pop();
        let got = got?;
        if got.sql.len() > MAX_EXPR {
            return Err("That is too much for one column. Split it into two.".into());
        }
        Ok(got)
    }

    /// A column of a row, as a person sees it: a link by the name of the row it points at, a computed one worked out.
    fn column(&mut self, table: &str, alias: &str, column: &str) -> Result<Expr, String> {
        let t = self.table(table)?;
        if let Some((name, kind)) = t.columns.iter().find(|(n, _)| n == column).or_else(|| t.columns.iter().find(|(n, _)| n.eq_ignore_ascii_case(column))) {
            let sql = format!("{alias}.{}", quote(name));
            if let Some(to) = t.links.get(name) {
                let label = name_column(self.table(to)?).ok_or_else(|| format!("{to} has no columns."))?;
                let a = self.alias();
                return Ok(made(format!("(SELECT {a}.{} FROM main.{} AS {a} WHERE {a}.rowid = {sql})", quote(label), quote(to)), Kind::Any));
            }
            return Ok(Expr { sql, kind: Kind::of_type(kind), plain: true });
        }
        if let Some(def) = t.works.iter().find(|d| d["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(column))) {
            return self.write_out(table, alias, def);
        }
        Err(format!("There is no column called {column} in {table}."))
    }

    fn look_up(&mut self, table: &str, alias: &str, link: &str, column: &str) -> Result<Expr, String> {
        let t = self.table(table)?;
        let to = t.links.get(link).ok_or_else(|| format!("{link} is not a link to another table."))?;
        let a = self.alias();
        let e = self.column(to, &a, column)?;
        Ok(made(format!("(SELECT {} FROM main.{} AS {a} WHERE {a}.rowid = {alias}.{})", e.sql, quote(to), quote(link)), e.kind))
    }

    fn add_up(&mut self, table: &str, alias: &str, def: &Value) -> Result<Expr, String> {
        let get = |k: &str| def.get(k).and_then(Value::as_str).unwrap_or_default();
        let (from, link, how) = (get("table"), get("link"), get("how"));
        if self.table(from)?.links.get(link).is_none_or(|to| to != table) {
            return Err(format!("No column called {link} in {from} links to {table}."));
        }
        let a = self.alias();
        let (what, kind) = if how == "count" {
            ("count(*)".to_owned(), Kind::Number)
        } else {
            let e = self.column(from, &a, get("column"))?;
            match how {
                // Nothing to add up is 0; the average, smallest and largest of nothing are nothing.
                "sum" => (format!("coalesce(sum({}), 0)", number(&e)), Kind::Number),
                "average" => (format!("avg({})", number(&e)), Kind::Number),
                "min" | "max" => (format!("{how}(nullif({}, ''))", e.sql), e.kind),
                _ => return Err("Choose what to do with the rows: add up, count, average, smallest or largest.".into()),
            }
        };
        let mut sql = format!("(SELECT {what} FROM main.{} AS {a} WHERE {a}.{} = {alias}.rowid", quote(from), quote(link));
        if let Some(c) = def.get("where").filter(|c| c.is_object()) {
            let get = |k: &str| c.get(k).and_then(Value::as_str).unwrap_or_default();
            let e = self.column(from, &a, get("column"))?;
            sql.push_str(" AND ");
            sql.push_str(&condition(&e.sql, get("op"), get("value"))?);
        }
        sql.push(')');
        Ok(made(sql, kind))
    }
}

/// The column that names a table's rows: its first of words, else its first.
fn name_column(t: &Table) -> Option<&String> {
    t.columns.iter().find(|(_, kind)| { let k = kind.to_ascii_uppercase(); k.contains("TEXT") || k.contains("CHAR") }).or(t.columns.first()).map(|(n, _)| n)
}

/// A condition on a column, as the window's own conditions read (`condSql` in db-view.ts).
fn condition(col: &str, op: &str, value: &str) -> Result<String, String> {
    let v = value.trim();
    let shown = format!("lower(CAST({col} AS TEXT))");
    let low = text(&v.to_lowercase());
    let same = v.parse::<f64>().ok().filter(|n| n.is_finite()).map_or_else(|| text(v), |n| n.to_string());
    if v.is_empty() && !matches!(op, "empty" | "filled") {
        return Err("Say what the rows are picked by.".into());
    }
    Ok(match op {
        "contains" => format!("instr({shown}, {low}) > 0"),
        "lacks" => format!("({col} IS NULL OR instr({shown}, {low}) = 0)"),
        "is" => format!("({col} = {same} OR {shown} = {low})"),
        "isNot" => format!("({col} IS NULL OR NOT ({col} = {same} OR {shown} = {low}))"),
        "gt" => format!("{col} > {same}"),
        "lt" => format!("{col} < {same}"),
        "empty" => format!("({col} IS NULL OR CAST({col} AS TEXT) = '')"),
        "filled" => format!("({col} IS NOT NULL AND CAST({col} AS TEXT) <> '')"),
        _ => return Err("That is not a test for a column.".into()),
    })
}

// ---- formulas -------------------------------------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
enum Token {
    Column(String),
    Number(f64),
    Text(String),
    Word(String),
    Op(&'static str),
}

/// The words and signs of a formula: `[Qty] * [Unit price]`, `IF([Paid] = "Yes", 0, [Cost])`.
fn tokens(formula: &str) -> Result<Vec<Token>, String> {
    if formula.trim().is_empty() {
        return Err("Say what to work out.".into());
    }
    if formula.chars().count() > MAX_FORMULA {
        return Err("That formula is too long.".into());
    }
    let chars: Vec<char> = formula.trim().trim_start_matches('=').chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(&c) = chars.get(i) {
        i += 1;
        let until = |from: usize, end: char| chars[from..].iter().position(|x| *x == end).map(|n| from + n);
        let op = match c {
            c if c.is_whitespace() => continue,
            '[' => {
                let end = until(i, ']').ok_or("A column's name needs its closing bracket.")?;
                out.push(Token::Column(chars[i..end].iter().collect::<String>().trim().to_owned()));
                i = end + 1;
                continue;
            }
            '"' | '\u{201c}' => {
                let end = chars[i..].iter().position(|x| matches!(x, '"' | '\u{201d}')).map(|n| i + n).ok_or("Words need their closing quote.")?;
                out.push(Token::Text(chars[i..end].iter().collect()));
                i = end + 1;
                continue;
            }
            c if c.is_ascii_digit() || (c == '.' && chars.get(i).is_some_and(char::is_ascii_digit)) => {
                let from = i - 1;
                while chars.get(i).is_some_and(|x| x.is_ascii_digit() || *x == '.') {
                    i += 1;
                }
                let n: String = chars[from..i].iter().collect();
                let n: f64 = n.parse().map_err(|_| format!("{n} is not a number."))?;
                let percent = chars.get(i) == Some(&'%');
                i += usize::from(percent);
                out.push(Token::Number(if percent { n / 100.0 } else { n }));
                continue;
            }
            c if c.is_alphabetic() => {
                let from = i - 1;
                while chars.get(i).is_some_and(|x| x.is_alphanumeric() || *x == '_') {
                    i += 1;
                }
                out.push(Token::Word(chars[from..i].iter().collect()));
                continue;
            }
            '+' => "+",
            '-' | '\u{2212}' | '\u{2013}' => "-",
            '*' | '\u{d7}' => "*",
            '/' | '\u{f7}' => "/",
            '&' => "&",
            '(' => "(",
            ')' => ")",
            ',' | ';' => ",",
            '=' => "=",
            '\u{2260}' => "<>",
            '\u{2264}' => "<=",
            '\u{2265}' => ">=",
            '<' | '>' => match (c, chars.get(i)) {
                ('<', Some('>')) => { i += 1; "<>" }
                ('<', Some('=')) => { i += 1; "<=" }
                ('>', Some('=')) => { i += 1; ">=" }
                ('<', _) => "<",
                _ => ">",
            },
            _ => return Err(format!("{c} means nothing in a formula.")),
        };
        out.push(Token::Op(op));
    }
    Ok(out)
}

struct Formula {
    tokens: Vec<Token>,
    at: usize,
    depth: usize,
}

impl Formula {
    fn new(formula: &str) -> Result<Formula, String> {
        Ok(Formula { tokens: tokens(formula)?, at: 0, depth: 0 })
    }
    fn take(&mut self, ops: &[&'static str]) -> Option<&'static str> {
        match self.tokens.get(self.at) {
            Some(Token::Op(op)) if ops.contains(op) => {
                self.at += 1;
                Some(op)
            }
            _ => None,
        }
    }
    fn whole(&mut self, w: &mut Works<'_>, table: &str, alias: &str) -> Result<Expr, String> {
        let e = self.compare(w, table, alias)?;
        if self.at < self.tokens.len() {
            return Err("Two things stand side by side there with no sign between them.".into());
        }
        Ok(Expr { plain: false, ..e })
    }

    fn compare(&mut self, w: &mut Works<'_>, table: &str, alias: &str) -> Result<Expr, String> {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            return Err("That formula has too many brackets.".into());
        }
        let a = self.join(w, table, alias)?;
        let out = if let Some(op) = self.take(&["=", "<>", "<=", ">=", "<", ">"]) {
            let b = self.join(w, table, alias)?;
            // An empty cell is not the same as "Yes", so it is `<> "Yes"`; words are compared without regard to case.
            made(match op {
                "=" => format!("({} IS {} COLLATE NOCASE)", a.sql, b.sql),
                "<>" => format!("({} IS NOT {} COLLATE NOCASE)", a.sql, b.sql),
                _ => format!("({} {op} {} COLLATE NOCASE)", a.sql, b.sql),
            }, Kind::Number)
        } else {
            a
        };
        self.depth -= 1;
        Ok(out)
    }

    fn join(&mut self, w: &mut Works<'_>, table: &str, alias: &str) -> Result<Expr, String> {
        let mut a = self.sum(w, table, alias)?;
        while self.take(&["&"]).is_some() {
            let b = self.sum(w, table, alias)?;
            a = made(format!("({} || {})", words(&a), words(&b)), Kind::Text);
        }
        Ok(a)
    }

    fn sum(&mut self, w: &mut Works<'_>, table: &str, alias: &str) -> Result<Expr, String> {
        let mut a = self.product(w, table, alias)?;
        while let Some(op) = self.take(&["+", "-"]) {
            let b = self.product(w, table, alias)?;
            a = match (a.kind, op, b.kind) {
                // A day less a day is how many days; a day and a number is another day.
                (Kind::Day, "-", Kind::Day | Kind::Any) | (Kind::Any, "-", Kind::Day) => days(&b, &a),
                (Kind::Day, _, _) => moved(&a, op, &b),
                (_, "+", Kind::Day) => moved(&b, op, &a),
                _ => made(format!("({} {op} {})", or_nothing(&a), or_nothing(&b)), Kind::Number),
            };
        }
        Ok(a)
    }

    fn product(&mut self, w: &mut Works<'_>, table: &str, alias: &str) -> Result<Expr, String> {
        let mut a = self.one(w, table, alias)?;
        while let Some(op) = self.take(&["*", "/"]) {
            let b = self.one(w, table, alias)?;
            a = made(if op == "*" { format!("({} * {})", number(&a), number(&b)) } else { format!("({} * 1.0 / nullif({}, 0))", number(&a), number(&b)) }, Kind::Number);
        }
        Ok(a)
    }

    fn one(&mut self, w: &mut Works<'_>, table: &str, alias: &str) -> Result<Expr, String> {
        let Some(token) = self.tokens.get(self.at).cloned() else { return Err("Something is missing at the end.".into()) };
        self.at += 1;
        Ok(match token {
            Token::Column(name) => w.column(table, alias, &name)?,
            Token::Number(n) => made(n.to_string(), Kind::Number),
            Token::Text(t) => made(text(&t), Kind::Text),
            Token::Op("-") => {
                self.depth += 1;
                if self.depth > MAX_DEPTH {
                    return Err("That formula has too many brackets.".into());
                }
                let e = self.one(w, table, alias)?;
                self.depth -= 1;
                made(format!("(- {})", number(&e)), Kind::Number)
            }
            Token::Op("(") => {
                let e = self.compare(w, table, alias)?;
                self.take(&[")"]).ok_or("A bracket is not closed.")?;
                e
            }
            Token::Op(op) => return Err(format!("Something is missing before {op}.")),
            Token::Word(name) => {
                let name = name.to_uppercase();
                let mut args = Vec::new();
                if self.take(&["("]).is_some() && self.take(&[")"]).is_none() {
                    loop {
                        args.push(self.compare(w, table, alias)?);
                        if self.take(&[","]).is_none() {
                            break;
                        }
                    }
                    self.take(&[")"]).ok_or("A bracket is not closed.")?;
                }
                function(&name, &args)?
            }
        })
    }
}

fn days(from: &Expr, to: &Expr) -> Expr {
    made(format!("CAST(round(julianday(date({})) - julianday(date({}))) AS INTEGER)", to.sql, from.sql), Kind::Number)
}
fn moved(day: &Expr, op: &str, by: &Expr) -> Expr {
    let sign = if op == "-" { "-" } else { "" };
    made(format!("date({}, ({sign}{}) || ' days')", day.sql, or_nothing(by)), Kind::Day)
}

fn function(name: &str, args: &[Expr]) -> Result<Expr, String> {
    let all = |of: &dyn Fn(&Expr) -> String, by: &str| args.iter().map(of).collect::<Vec<_>>().join(by);
    let needs = |least: usize, most: usize, say: &str| if (least..=most).contains(&args.len()) { Ok(()) } else { Err(format!("Write it as {say}.")) };
    Ok(match name {
        "TODAY" => made("date('now', 'localtime')".into(), Kind::Day),
        "TRUE" => made("1".into(), Kind::Number),
        "FALSE" => made("0".into(), Kind::Number),
        "IF" => {
            needs(2, 3, "IF(test, then, otherwise)")?;
            let kind = if args.len() == 2 || args[1].kind == args[2].kind { args[1].kind } else { Kind::Any };
            made(format!("(CASE WHEN {} THEN {} ELSE {} END)", args[0].sql, args[1].sql, args.get(2).map_or("NULL", |e| e.sql.as_str())), kind)
        }
        "AND" | "OR" => {
            needs(1, 20, &format!("{name}(test, test)"))?;
            made(format!("({})", all(&|e| e.sql.clone(), if name == "AND" { " AND " } else { " OR " })), Kind::Number)
        }
        "NOT" => {
            needs(1, 1, "NOT(test)")?;
            made(format!("(NOT coalesce({}, 0))", args[0].sql), Kind::Number)
        }
        "ROUND" => {
            needs(1, 2, "ROUND(number, places)")?;
            made(format!("round({}, {})", number(&args[0]), args.get(1).map_or_else(|| "0".into(), number)), Kind::Number)
        }
        "ABS" => {
            needs(1, 1, "ABS(number)")?;
            made(format!("abs({})", number(&args[0])), Kind::Number)
        }
        "MIN" | "MAX" => {
            needs(2, 20, &format!("{name}(one, another)"))?;
            made(format!("{}({})", name.to_lowercase(), all(&number, ", ")), Kind::Number)
        }
        "DAYS" => {
            needs(2, 2, "DAYS(from, to)")?;
            days(&args[0], &args[1])
        }
        "YEAR" | "MONTH" => {
            needs(1, 1, &format!("{name}(day)"))?;
            made(format!("CAST(strftime('{}', {}) AS INTEGER)", if name == "YEAR" { "%Y" } else { "%m" }, args[0].sql), Kind::Number)
        }
        _ => return Err(format!("{name} is not something a formula knows. Put a column's name in brackets: [{name}].")),
    })
}

/// The columns a formula names.
pub fn named(formula: &str) -> Vec<String> {
    tokens(formula).unwrap_or_default().into_iter().filter_map(|t| match t { Token::Column(n) => Some(n), _ => None }).collect()
}

// ---- what is kept ---------------------------------------------------------------------------------------------------

/// One column as kept: only what its kind needs, each part checked for its shape (what it names is checked by `sql`).
pub fn clean(asked: &Value) -> Result<Value, String> {
    let get = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or_default().trim().to_owned();
    let name = get(asked, "name");
    if name.is_empty() || name.chars().count() > 60 || name.chars().any(|c| c.is_control() || matches!(c, '"' | '[' | ']')) {
        return Err("Give the column a name, without quotes or square brackets.".into());
    }
    let mut out = json!({ "name": name, "kind": get(asked, "kind") });
    match get(asked, "kind").as_str() {
        "work" => out["formula"] = json!(get(asked, "formula")),
        "look" => {
            out["link"] = json!(get(asked, "link"));
            out["column"] = json!(get(asked, "column"));
        }
        "add" => {
            let how = get(asked, "how");
            if !HOWS.contains(&how.as_str()) {
                return Err("Choose what to do with the rows: add up, count, average, smallest or largest.".into());
            }
            out["table"] = json!(get(asked, "table"));
            out["link"] = json!(get(asked, "link"));
            out["how"] = json!(how);
            if how != "count" {
                out["column"] = json!(get(asked, "column"));
            }
            if let Some(c) = asked.get("where").filter(|c| c.is_object()) {
                let op = get(c, "op");
                if !OPS.contains(&op.as_str()) {
                    return Err("That is not a test for a column.".into());
                }
                out["where"] = json!({ "column": get(c, "column"), "op": op, "value": get(c, "value").chars().take(200).collect::<String>() });
            }
        }
        _ => return Err("That is not a kind of column.".into()),
    }
    Ok(out)
}

/// Every computed column follows a column of `table` (or, with no `from`, the table itself) to its new name. `links`
/// are as they are after the change.
pub fn follow(all: &mut Map<String, Value>, links: &Map<String, Value>, table: &str, from: Option<&str>, to: &str) {
    let Some(from) = from else {
        if let Some(own) = all.remove(table) {
            if !to.is_empty() {
                all.insert(to.to_owned(), own);
            }
        }
        for def in all.values_mut().filter_map(Value::as_array_mut).flatten().filter(|_| !to.is_empty()) {
            if def["kind"] == "add" && def["table"] == table {
                def["table"] = json!(to);
            }
        }
        return;
    };
    let put = |v: &mut Value| if v.as_str().is_some_and(|n| n == from) { *v = json!(to) };
    for (on, defs) in all.iter_mut() {
        let here = on == table;
        for def in defs.as_array_mut().into_iter().flatten() {
            match def["kind"].as_str().unwrap_or_default() {
                "work" if here => {
                    let formula = def["formula"].as_str().unwrap_or_default().replace(&format!("[{from}]"), &format!("[{to}]"));
                    def["formula"] = json!(formula);
                }
                "look" => {
                    if here {
                        put(&mut def["link"]);
                    }
                    if links.get(on).and_then(|t| t.get(def["link"].as_str().unwrap_or_default())).is_some_and(|t| t == table) {
                        put(&mut def["column"]);
                    }
                }
                "add" if def["table"] == table => {
                    put(&mut def["link"]);
                    if def.get("column").is_some() {
                        put(&mut def["column"]);
                    }
                    if def.get("where").is_some() {
                        put(&mut def["where"]["column"]);
                    }
                }
                _ => {}
            }
        }
    }
}
