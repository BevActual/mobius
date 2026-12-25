//! Exact numbers from a table of data (a workbook's sheet or range, or a database query): the arithmetic behind
//! `sheets.analyze` and `db.analyze` (data_tools.rs). A model is bad at adding up a column, worse at a standard
//! deviation and makes up a forecast; here each is worked out, and the model quotes it.
//!
//! - describe: count, blanks, mean, sd, min, quartiles, median, max and sum of each number column; distinct values and
//!   the most common ones of each text column.
//! - group: one or more columns' values as groups, with sum, mean, count, median, min, max or sd of other columns.
//! - compare: whether the averages of groups really differ: Welch's or a paired t-test for two, one-way analysis of
//!   variance for more, each with its p value (mobius_workspace::stats, as T.TEST in a sheet).
//! - correlation: Pearson (or Spearman, by rank) between number columns, with the strongest pairs first.
//! - trend: a straight line through y against x (or row order), with r², the slope's standard error and p value.
//! - forecast: the next periods of a series by exponential smoothing (Holt's linear trend, damped or not, or additive
//!   Holt-Winters when it repeats each season), with prediction intervals.
//! - outliers: values far from the rest, by the IQR fence, z score or median absolute deviation.
//!
//! Quantiles interpolate between values (as Excel's QUARTILE.INC and PERCENTILE.INC), and sd is the sample one (as
//! STDEV), so the numbers match what the person gets in a sheet.

use chrono::{Datelike, NaiveDate};
use serde_json::{Value, json};

/// The most groups one `group` gives back.
const MAX_GROUPS: usize = 500;
/// The most rows `outliers` lists.
const MAX_LISTED: usize = 50;
/// The most periods a forecast looks ahead.
pub const MAX_PERIODS: usize = 500;

/// A table: column names and rows of cells as JSON (numbers, text, null), as a query gives them.
#[derive(Debug, Clone, Default)]
pub struct Table {
    pub columns: Vec<String>,
    pub rows: Vec<Vec<Value>>,
}

impl Table {
    /// The column called `name` (any case), or an error naming the columns there are.
    pub fn column(&self, name: &str) -> Result<usize, String> {
        let name = name.trim();
        self.columns
            .iter()
            .position(|c| c == name)
            .or_else(|| self.columns.iter().position(|c| c.eq_ignore_ascii_case(name)))
            .ok_or_else(|| format!("There is no column called {name}. The columns are: {}.", self.columns.join(", ")))
    }

    fn cell(&self, row: usize, col: usize) -> &Value {
        self.rows.get(row).and_then(|r| r.get(col)).unwrap_or(&Value::Null)
    }

    /// A column's cells as numbers, `None` for a blank or something that is not one.
    pub fn numbers(&self, col: usize) -> Vec<Option<f64>> {
        (0..self.rows.len()).map(|r| number_of(self.cell(r, col))).collect()
    }

    /// A column's cells as text, as a person reads them (blank for nothing).
    pub fn texts(&self, col: usize) -> Vec<String> {
        (0..self.rows.len()).map(|r| text_of(self.cell(r, col))).collect()
    }

    /// Whether most of a column's filled cells are numbers.
    pub fn is_numeric(&self, col: usize) -> bool {
        let filled = (0..self.rows.len()).filter(|&r| !text_of(self.cell(r, col)).trim().is_empty()).count();
        let numbers = self.numbers(col).iter().flatten().count();
        numbers > 0 && numbers * 10 >= filled * 9
    }

    /// Whether most of a column's filled cells are dates (`2025-03-01`, with or without a time).
    pub fn is_dates(&self, col: usize) -> bool {
        let texts = self.texts(col);
        let filled: Vec<&String> = texts.iter().filter(|t| !t.trim().is_empty()).collect();
        !filled.is_empty() && filled.iter().filter(|t| date_of(t).is_some()).count() * 10 >= filled.len() * 9
    }

    /// The first column that holds mostly text (not numbers or dates): what names a row.
    pub fn label_column(&self) -> Option<usize> {
        (0..self.columns.len()).find(|&c| !self.is_numeric(c) && !self.is_dates(c))
    }
}

/// A cell as a number: a JSON number, or text such as `1,200`, `$45.50`, `-3.2%` or `(120)` read as one.
#[must_use]
pub fn number_of(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64().filter(|f| f.is_finite()),
        Value::String(s) => {
            let t = s.trim();
            let (negative, t) = match t.strip_prefix('(').and_then(|t| t.strip_suffix(')')) {
                Some(inner) => (true, inner.trim()),
                None => (false, t),
            };
            let t = t.trim_start_matches(['$', '€', '£', '¥']).trim_end_matches('%').trim();
            let t = t.strip_prefix('-').map_or_else(|| t.trim_start_matches(['$', '€', '£', '¥']).to_owned(), |rest| format!("-{}", rest.trim_start_matches(['$', '€', '£', '¥'])));
            if t.is_empty() || t.chars().any(|c| c.is_alphabetic() && !matches!(c, 'e' | 'E')) {
                return None;
            }
            let plain = if t.contains(',') && thousands_ok(&t) { t.replace(',', "") } else { t };
            plain.parse::<f64>().ok().filter(|f| f.is_finite()).map(|f| if negative { -f } else { f })
        }
        _ => None,
    }
}

/// `1,234,567.8` has its commas every three digits.
fn thousands_ok(t: &str) -> bool {
    let whole = t.trim_start_matches('-').split('.').next().unwrap_or("");
    let parts: Vec<&str> = whole.split(',').collect();
    parts.len() > 1 && !parts[0].is_empty() && parts[0].len() <= 3 && parts[1..].iter().all(|p| p.len() == 3 && p.chars().all(|c| c.is_ascii_digit()))
}

#[must_use]
pub fn text_of(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Number(n) => n.as_i64().map_or_else(|| n.to_string(), |i| i.to_string()),
        other => other.to_string(),
    }
}

/// `2025-03-01` (or `2025-03-01T10:00`, `2025-03-01 10:00`, `2025/03/01`) as a date.
#[must_use]
pub fn date_of(text: &str) -> Option<NaiveDate> {
    let t = text.trim();
    let day = t.get(..10)?;
    if t.len() > 10 && !t[10..].starts_with(['T', ' ']) {
        return None;
    }
    NaiveDate::parse_from_str(day, "%Y-%m-%d").or_else(|_| NaiveDate::parse_from_str(day, "%Y/%m/%d")).ok()
}

fn days_of(d: NaiveDate) -> f64 {
    f64::from(d.num_days_from_ce())
}

// ---- plain statistics -----------------------------------------------------------------------------------------------

#[must_use]
pub fn mean(v: &[f64]) -> f64 {
    if v.is_empty() { f64::NAN } else { v.iter().sum::<f64>() / v.len() as f64 }
}

/// The sample standard deviation (n - 1), as STDEV.
#[must_use]
pub fn sd(v: &[f64]) -> f64 {
    if v.len() < 2 {
        return f64::NAN;
    }
    let m = mean(v);
    (v.iter().map(|x| (x - m).powi(2)).sum::<f64>() / (v.len() - 1) as f64).sqrt()
}

/// The `p` quantile (0 to 1) of sorted values, interpolating between them (as PERCENTILE.INC).
#[must_use]
pub fn quantile(sorted: &[f64], p: f64) -> f64 {
    match sorted.len() {
        0 => f64::NAN,
        1 => sorted[0],
        n => {
            let at = p.clamp(0.0, 1.0) * (n - 1) as f64;
            let i = at.floor() as usize;
            let f = at - i as f64;
            if i + 1 >= n { sorted[n - 1] } else { sorted[i] + (sorted[i + 1] - sorted[i]) * f }
        }
    }
}

fn sorted(v: &[f64]) -> Vec<f64> {
    let mut s = v.to_vec();
    s.sort_by(f64::total_cmp);
    s
}

/// Ranks from 1, ties given the mean of their ranks (for Spearman).
fn ranks(v: &[f64]) -> Vec<f64> {
    let mut order: Vec<usize> = (0..v.len()).collect();
    order.sort_by(|&a, &b| v[a].total_cmp(&v[b]));
    let mut out = vec![0.0; v.len()];
    let mut i = 0;
    while i < order.len() {
        let mut j = i;
        while j + 1 < order.len() && v[order[j + 1]] == v[order[i]] {
            j += 1;
        }
        let rank = (i + j) as f64 / 2.0 + 1.0;
        for &k in &order[i..=j] {
            out[k] = rank;
        }
        i = j + 1;
    }
    out
}

#[must_use]
pub fn pearson(x: &[f64], y: &[f64]) -> f64 {
    let (mx, my) = (mean(x), mean(y));
    let (mut sxy, mut sxx, mut syy) = (0.0, 0.0, 0.0);
    for (a, b) in x.iter().zip(y) {
        sxy += (a - mx) * (b - my);
        sxx += (a - mx).powi(2);
        syy += (b - my).powi(2);
    }
    if sxx == 0.0 || syy == 0.0 { f64::NAN } else { sxy / (sxx * syy).sqrt() }
}

/// ln Γ(x), by Lanczos.
fn ln_gamma(x: f64) -> f64 {
    const G: [f64; 6] = [76.180_091_729_471_46, -86.505_320_329_416_77, 24.014_098_240_830_91, -1.231_739_572_450_155, 0.001_208_650_973_866_179, -0.000_005_395_239_384_953];
    let mut y = x;
    let t = x + 5.5;
    let t = t - (x + 0.5) * t.ln();
    let mut s = 1.000_000_000_190_015;
    for g in G {
        y += 1.0;
        s += g / y;
    }
    -t + (2.506_628_274_631_000_5 * s / x).ln()
}

/// The continued fraction for the incomplete beta function.
fn beta_cf(a: f64, b: f64, x: f64) -> f64 {
    let tiny = 1e-300;
    let (qab, qap, qam) = (a + b, a + 1.0, a - 1.0);
    let mut c = 1.0;
    let mut d = 1.0 - qab * x / qap;
    if d.abs() < tiny {
        d = tiny;
    }
    d = 1.0 / d;
    let mut h = d;
    for m in 1..300 {
        let m = f64::from(m);
        let m2 = 2.0 * m;
        let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
        d = 1.0 + aa * d;
        d = if d.abs() < tiny { tiny } else { d };
        c = 1.0 + aa / c;
        c = if c.abs() < tiny { tiny } else { c };
        d = 1.0 / d;
        h *= d * c;
        let aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
        d = 1.0 + aa * d;
        d = if d.abs() < tiny { tiny } else { d };
        c = 1.0 + aa / c;
        c = if c.abs() < tiny { tiny } else { c };
        d = 1.0 / d;
        let del = d * c;
        h *= del;
        if (del - 1.0).abs() < 1e-14 {
            break;
        }
    }
    h
}

/// The regularized incomplete beta function I_x(a, b).
fn beta_inc(a: f64, b: f64, x: f64) -> f64 {
    if x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    let front = (ln_gamma(a + b) - ln_gamma(a) - ln_gamma(b) + a * x.ln() + b * (1.0 - x).ln()).exp();
    if x < (a + 1.0) / (a + b + 2.0) { front * beta_cf(a, b, x) / a } else { 1.0 - front * beta_cf(b, a, 1.0 - x) / b }
}

/// The two-sided p value of a t statistic with `df` degrees of freedom.
#[must_use]
pub fn t_p_value(t: f64, df: f64) -> f64 {
    if !t.is_finite() {
        return if t.is_nan() { f64::NAN } else { 0.0 };
    }
    beta_inc(df / 2.0, 0.5, df / (df + t * t))
}

/// The standard normal quantile (Acklam's approximation, good to about 1e-9).
#[must_use]
pub fn normal_quantile(p: f64) -> f64 {
    const A: [f64; 6] = [-3.969_683_028_665_376e1, 2.209_460_984_245_205e2, -2.759_285_104_469_687e2, 1.383_577_518_672_69e2, -3.066_479_806_614_716e1, 2.506_628_277_459_239];
    const B: [f64; 5] = [-5.447_609_879_822_406e1, 1.615_858_368_580_409e2, -1.556_989_798_598_866e2, 6.680_131_188_771_972e1, -1.328_068_155_288_572e1];
    const C: [f64; 6] = [-7.784_894_002_430_293e-3, -3.223_964_580_411_365e-1, -2.400_758_277_161_838, -2.549_732_539_343_734, 4.374_664_141_464_968, 2.938_163_982_698_783];
    const D: [f64; 4] = [7.784_695_709_041_462e-3, 3.224_671_290_700_398e-1, 2.445_134_137_142_996, 3.754_408_661_907_416];
    let p = p.clamp(1e-12, 1.0 - 1e-12);
    let low = 0.024_25;
    if p < low {
        let q = (-2.0 * p.ln()).sqrt();
        (((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5]) / ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1.0)
    } else if p <= 1.0 - low {
        let q = p - 0.5;
        let r = q * q;
        (((((A[0] * r + A[1]) * r + A[2]) * r + A[3]) * r + A[4]) * r + A[5]) * q / (((((B[0] * r + B[1]) * r + B[2]) * r + B[3]) * r + B[4]) * r + 1.0)
    } else {
        -normal_quantile(1.0 - p)
    }
}

/// A number rounded to `digits` significant digits, as JSON (null for not a number).
#[must_use]
pub fn round(v: f64, digits: i32) -> Value {
    if !v.is_finite() {
        return Value::Null;
    }
    if v == 0.0 {
        return json!(0);
    }
    let scale = 10f64.powi(digits - 1 - v.abs().log10().floor() as i32);
    let r = (v * scale).round() / scale;
    if r.fract() == 0.0 && r.abs() < 9e15 { json!(r as i64) } else { json!(r) }
}

fn r6(v: f64) -> Value {
    round(v, 6)
}

// ---- the operations -------------------------------------------------------------------------------------------------

fn columns_of(table: &Table, op: &Value, key: &str) -> Result<Vec<usize>, String> {
    match op.get(key) {
        Some(Value::String(s)) => Ok(vec![table.column(s)?]),
        Some(Value::Array(list)) => list.iter().filter_map(Value::as_str).map(|s| table.column(s)).collect(),
        _ => Ok(Vec::new()),
    }
}

fn one_column(table: &Table, op: &Value, key: &str) -> Result<Option<usize>, String> {
    op.get(key).and_then(Value::as_str).filter(|s| !s.trim().is_empty()).map(|s| table.column(s)).transpose()
}

/// Runs one operation (an object with `op` and its settings) on the table.
pub fn run(table: &Table, op: &Value) -> Result<Value, String> {
    let name = op.get("op").and_then(Value::as_str).unwrap_or("describe");
    let mut out = match name {
        "describe" => describe(table, op),
        "group" => group(table, op),
        "compare" => compare(table, op),
        "correlation" => correlation(table, op),
        "trend" => trend(table, op),
        "forecast" => forecast_op(table, op),
        "outliers" => outliers(table, op),
        other => Err(format!("There is no operation called {other}: use describe, group, compare, correlation, trend, forecast or outliers.")),
    }?;
    out["op"] = json!(name);
    Ok(out)
}

fn describe(table: &Table, op: &Value) -> Result<Value, String> {
    let mut cols = columns_of(table, op, "columns")?;
    if cols.is_empty() {
        cols = (0..table.columns.len()).collect();
    }
    let n = table.rows.len();
    let described: Vec<Value> = cols
        .into_iter()
        .map(|c| {
            let name = &table.columns[c];
            if table.is_numeric(c) {
                let vals: Vec<f64> = table.numbers(c).into_iter().flatten().collect();
                let s = sorted(&vals);
                json!({ "column": name, "kind": "number", "count": vals.len(), "blank_or_text": n - vals.len(),
                    "mean": r6(mean(&vals)), "sd": r6(sd(&vals)), "min": r6(quantile(&s, 0.0)), "q1": r6(quantile(&s, 0.25)),
                    "median": r6(quantile(&s, 0.5)), "q3": r6(quantile(&s, 0.75)), "max": r6(quantile(&s, 1.0)), "sum": r6(vals.iter().sum()) })
            } else {
                let texts = table.texts(c);
                let filled: Vec<&String> = texts.iter().filter(|t| !t.trim().is_empty()).collect();
                let mut counts: Vec<(String, usize)> = Vec::new();
                for t in &filled {
                    match counts.iter_mut().find(|(k, _)| k == *t) {
                        Some((_, k)) => *k += 1,
                        None => counts.push(((*t).clone(), 1)),
                    }
                }
                let distinct = counts.len();
                counts.sort_by_key(|c| std::cmp::Reverse(c.1));
                let top: Vec<Value> = counts.iter().take(5).map(|(v, k)| json!({ "value": v, "count": k })).collect();
                let mut out = json!({ "column": name, "kind": if table.is_dates(c) { "date" } else { "text" }, "count": filled.len(), "blank": n - filled.len(), "distinct": distinct, "most_common": top });
                if table.is_dates(c) {
                    let mut days: Vec<NaiveDate> = filled.iter().filter_map(|t| date_of(t)).collect();
                    days.sort();
                    if let (Some(a), Some(b)) = (days.first(), days.last()) {
                        out["first"] = json!(a.to_string());
                        out["last"] = json!(b.to_string());
                    }
                }
                out
            }
        })
        .collect();
    Ok(json!({ "rows": n, "columns": described }))
}

const STATS: [&str; 7] = ["sum", "mean", "count", "median", "min", "max", "sd"];

fn stat(name: &str, vals: &[f64]) -> Value {
    match name {
        "sum" => r6(vals.iter().sum()),
        "mean" => r6(mean(vals)),
        "count" => json!(vals.len()),
        "median" => r6(quantile(&sorted(vals), 0.5)),
        "min" => r6(quantile(&sorted(vals), 0.0)),
        "max" => r6(quantile(&sorted(vals), 1.0)),
        _ => r6(sd(vals)),
    }
}

fn group(table: &Table, op: &Value) -> Result<Value, String> {
    let by = columns_of(table, op, "by")?;
    if by.is_empty() {
        return Err("Say which column (or columns) to group by, in by.".into());
    }
    let mut values = columns_of(table, op, "values")?;
    if values.is_empty() {
        values = (0..table.columns.len()).filter(|c| !by.contains(c) && table.is_numeric(*c)).collect();
    }
    let stats: Vec<String> = match op.get("stats").and_then(Value::as_array) {
        Some(list) => list.iter().filter_map(Value::as_str).filter(|s| STATS.contains(s)).map(str::to_owned).collect(),
        None => vec!["sum".into(), "mean".into(), "count".into()],
    };
    let keys: Vec<Vec<String>> = by.iter().map(|&c| table.texts(c)).collect();
    let nums: Vec<Vec<Option<f64>>> = values.iter().map(|&c| table.numbers(c)).collect();
    let mut groups: Vec<(Vec<String>, Vec<usize>)> = Vec::new();
    for r in 0..table.rows.len() {
        let key: Vec<String> = keys.iter().map(|k| k[r].trim().to_owned()).collect();
        match groups.iter_mut().find(|(k, _)| *k == key) {
            Some((_, rows)) => rows.push(r),
            None => groups.push((key, vec![r])),
        }
    }
    let total_groups = groups.len();
    let sort = op.get("sort").and_then(Value::as_str).unwrap_or("");
    let mut out: Vec<(f64, Value)> = groups
        .into_iter()
        .map(|(key, rows)| {
            let mut g = serde_json::Map::new();
            for (i, &c) in by.iter().enumerate() {
                g.insert(table.columns[c].clone(), json!(key[i]));
            }
            g.insert("rows".into(), json!(rows.len()));
            let mut first = f64::NAN;
            for (vi, &c) in values.iter().enumerate() {
                let vals: Vec<f64> = rows.iter().filter_map(|&r| nums[vi][r]).collect();
                for s in &stats {
                    let v = stat(s, &vals);
                    if first.is_nan() {
                        first = v.as_f64().unwrap_or(f64::NAN);
                    }
                    g.insert(format!("{} {s}", table.columns[c]), v);
                }
            }
            (first, Value::Object(g))
        })
        .collect();
    match sort {
        "desc" => out.sort_by(|a, b| b.0.total_cmp(&a.0)),
        "asc" => out.sort_by(|a, b| a.0.total_cmp(&b.0)),
        _ => {}
    }
    let listed: Vec<Value> = out.into_iter().take(MAX_GROUPS).map(|(_, g)| g).collect();
    Ok(json!({ "groups": total_groups, "shown": listed.len(), "result": listed }))
}

/// The most groups one `compare` takes.
const MAX_COMPARED: usize = 50;

/// Whether groups' averages differ: the groups a column names (`by`, with their numbers in `value`), or `columns`, one
/// a group (`paired` when each row is the same thing measured twice).
fn compare(table: &Table, op: &Value) -> Result<Value, String> {
    use mobius_workspace::stats;
    let columns = columns_of(table, op, "columns")?;
    let by = columns_of(table, op, "by")?;
    let paired = op.get("paired").and_then(Value::as_bool).unwrap_or(false);
    let mut groups: Vec<(String, Vec<f64>)> = Vec::new();
    if let [by] = by[..] {
        let value = one_column(table, op, "value")?.ok_or("Say which column has the numbers, in value.")?;
        if paired {
            return Err("paired needs each measurement in a column of its own, in columns.".into());
        }
        // Names that differ only in their capitals are one group, as in a sheet.
        let mut at: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
        for (name, n) in table.texts(by).iter().zip(table.numbers(value)) {
            let (name, Some(n)) = (name.trim(), n) else { continue };
            if name.is_empty() {
                continue;
            }
            let i = *at.entry(name.to_lowercase()).or_insert_with(|| {
                groups.push((name.to_owned(), Vec::new()));
                groups.len() - 1
            });
            groups[i].1.push(n);
        }
    } else if columns.len() >= 2 {
        groups = columns.iter().map(|&c| (table.columns[c].clone(), table.numbers(c).into_iter().flatten().collect())).collect();
    } else {
        return Err("Give the one column that names the groups in by and the column of numbers in value, or two or more columns of numbers in columns.".into());
    }
    if groups.len() < 2 || groups.len() > MAX_COMPARED {
        return Err(format!("compare takes from 2 to {MAX_COMPARED} groups with numbers in them, and there are {}.", groups.len()));
    }
    let too_few = || "There are too few numbers to compare, or they are all the same.".to_owned();
    let mut out = json!({ "groups": groups.iter().map(|(name, v)| json!({ "group": name, "count": v.len(), "mean": r6(mean(v)), "sd": r6(sd(v)) })).collect::<Vec<_>>() });
    let p = if let [(first, a), (second, b)] = &groups[..] {
        let found = if paired {
            let (b, a) = pairs(&table.numbers(columns[1]), &table.numbers(columns[0]));
            stats::paired(&b.into_iter().zip(a).collect::<Vec<_>>())
        } else {
            stats::welch(b, a)
        }
        .ok_or_else(too_few)?;
        out["test"] = json!(if paired { "paired t-test" } else { "Welch's t-test" });
        out["difference"] = json!({ "of": format!("{second} less {first}"), "mean": r6(found.difference), "ci95": [r6(found.difference - found.margin), r6(found.difference + found.margin)] });
        out["t"] = r6(found.t);
        out["df"] = r6(found.df);
        found.p
    } else {
        if paired {
            return Err("paired compares two columns.".into());
        }
        let found = stats::several(&groups.iter().map(|(_, v)| v.clone()).collect::<Vec<_>>()).ok_or_else(too_few)?;
        out["test"] = json!("one-way ANOVA");
        out["f"] = r6(found.f);
        out["df"] = json!([found.df_between, found.df_within]);
        found.p
    };
    out["p_value"] = r6(p);
    out["unlikely_to_be_chance"] = json!(p < 0.05);
    Ok(out)
}

fn pairs(a: &[Option<f64>], b: &[Option<f64>]) -> (Vec<f64>, Vec<f64>) {
    a.iter().zip(b).filter_map(|(x, y)| Some((((*x)?), (*y)?))).unzip()
}

fn correlation(table: &Table, op: &Value) -> Result<Value, String> {
    let mut cols = columns_of(table, op, "columns")?;
    if cols.is_empty() {
        cols = (0..table.columns.len()).filter(|&c| table.is_numeric(c)).collect();
    }
    if cols.len() < 2 {
        return Err("Correlation needs at least two number columns.".into());
    }
    let spearman = op.get("method").and_then(Value::as_str) == Some("spearman");
    let nums: Vec<Vec<Option<f64>>> = cols.iter().map(|&c| table.numbers(c)).collect();
    let mut matrix = vec![vec![Value::Null; cols.len()]; cols.len()];
    let mut strongest: Vec<(f64, Value)> = Vec::new();
    for i in 0..cols.len() {
        matrix[i][i] = json!(1);
        for j in i + 1..cols.len() {
            let (x, y) = pairs(&nums[i], &nums[j]);
            let r = if spearman { pearson(&ranks(&x), &ranks(&y)) } else { pearson(&x, &y) };
            let n = x.len() as f64;
            let t = r * ((n - 2.0) / (1.0 - r * r).max(1e-300)).sqrt();
            let p = if n > 2.0 { t_p_value(t, n - 2.0) } else { f64::NAN };
            matrix[i][j] = round(r, 4);
            matrix[j][i] = round(r, 4);
            if r.is_finite() {
                strongest.push((r.abs(), json!({ "a": table.columns[cols[i]], "b": table.columns[cols[j]], "r": round(r, 4), "n": x.len(), "p_value": round(p, 3) })));
            }
        }
    }
    strongest.sort_by(|a, b| b.0.total_cmp(&a.0));
    Ok(json!({ "method": if spearman { "spearman" } else { "pearson" }, "columns": cols.iter().map(|&c| &table.columns[c]).collect::<Vec<_>>(), "matrix": matrix,
        "strongest": strongest.into_iter().take(10).map(|(_, v)| v).collect::<Vec<_>>() }))
}

/// What x is: numbers, dates (as days) or the row's place.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Axis {
    Numbers,
    Dates,
    Order,
}

/// The x and y of a series: pairs with both, in x order. x is the `x` column (numbers or dates) or the row order.
pub fn series(table: &Table, x: Option<usize>, y: usize) -> (Axis, Vec<f64>, Vec<f64>) {
    let ys = table.numbers(y);
    let (axis, xs): (Axis, Vec<Option<f64>>) = match x {
        Some(c) if table.is_dates(c) => (Axis::Dates, table.texts(c).iter().map(|t| date_of(t).map(days_of)).collect()),
        Some(c) => (Axis::Numbers, table.numbers(c)),
        None => (Axis::Order, (1..=table.rows.len()).map(|i| Some(i as f64)).collect()),
    };
    let mut both: Vec<(f64, f64)> = xs.into_iter().zip(ys).filter_map(|(a, b)| Some((a?, b?))).collect();
    if axis != Axis::Order {
        both.sort_by(|a, b| a.0.total_cmp(&b.0));
    }
    let (xs, ys) = both.into_iter().unzip();
    (axis, xs, ys)
}

/// A straight line fitted by least squares.
#[derive(Debug, Clone, Copy)]
pub struct Line {
    pub slope: f64,
    pub intercept: f64,
    pub r2: f64,
    pub slope_se: f64,
    pub p_value: f64,
    pub n: usize,
}

#[must_use]
pub fn fit_line(x: &[f64], y: &[f64]) -> Option<Line> {
    let n = x.len();
    if n < 2 {
        return None;
    }
    let (mx, my) = (mean(x), mean(y));
    let sxx: f64 = x.iter().map(|a| (a - mx).powi(2)).sum();
    if sxx == 0.0 {
        return None;
    }
    let sxy: f64 = x.iter().zip(y).map(|(a, b)| (a - mx) * (b - my)).sum();
    let syy: f64 = y.iter().map(|b| (b - my).powi(2)).sum();
    let slope = sxy / sxx;
    let intercept = my - slope * mx;
    let sse: f64 = x.iter().zip(y).map(|(a, b)| (b - intercept - slope * a).powi(2)).sum();
    let r2 = if syy == 0.0 { 1.0 } else { 1.0 - sse / syy };
    let (slope_se, p_value) = if n > 2 {
        let se = (sse / (n - 2) as f64 / sxx).sqrt();
        (se, if se == 0.0 { 0.0 } else { t_p_value(slope / se, (n - 2) as f64) })
    } else {
        (f64::NAN, f64::NAN)
    };
    Some(Line { slope, intercept, r2, slope_se, p_value, n })
}

fn trend(table: &Table, op: &Value) -> Result<Value, String> {
    let y = one_column(table, op, "y")?.ok_or("Say which column to fit, in y.")?;
    let x = one_column(table, op, "x")?;
    let (axis, xs, ys) = series(table, x, y);
    let line = fit_line(&xs, &ys).ok_or("A trend needs at least two rows with numbers (and x values that differ).")?;
    let per = match axis {
        Axis::Dates => "day",
        Axis::Numbers => "unit of x",
        Axis::Order => "row",
    };
    let mut out = json!({ "y": table.columns[y], "x": x.map_or("row order", |c| table.columns[c].as_str()), "n": line.n,
        "slope": r6(line.slope), "slope_per": per, "intercept": r6(line.intercept), "r2": round(line.r2, 4),
        "slope_se": r6(line.slope_se), "p_value": round(line.p_value, 3) });
    if axis == Axis::Dates {
        out["slope_per_30_days"] = r6(line.slope * 30.0);
        out["slope_per_365_days"] = r6(line.slope * 365.0);
        out["intercept_note"] = json!("intercept is y at day 0 of the common era; use the slope and the fitted values instead");
        if let (Some(&a), Some(&b)) = (xs.first(), xs.last()) {
            out["fitted_first"] = r6(line.intercept + line.slope * a);
            out["fitted_last"] = r6(line.intercept + line.slope * b);
        }
    }
    Ok(out)
}

// ---- forecasting ----------------------------------------------------------------------------------------------------

/// A fitted exponential smoothing model.
#[derive(Debug, Clone)]
pub struct Smoothing {
    pub alpha: f64,
    pub beta: f64,
    pub gamma: f64,
    pub phi: f64,
    /// The season length, 0 for none.
    pub season: usize,
    pub level: f64,
    pub trend: f64,
    /// The last `season` seasonal terms, oldest first.
    pub seasonal: Vec<f64>,
    pub sse: f64,
    pub n: usize,
    /// The one-step-ahead fitted values, from the first fitted period.
    pub fitted: Vec<f64>,
    pub start: usize,
}

impl Smoothing {
    fn params(&self) -> usize {
        // Smoothing weights, damping, and the starting level, trend and season.
        2 + 2 + usize::from(self.phi < 1.0) + if self.season > 0 { 1 + self.season } else { 0 }
    }

    fn sigma(&self) -> f64 {
        let fitted = self.n - self.start;
        (self.sse / (fitted.saturating_sub(self.params()).max(1)) as f64).sqrt()
    }

    /// An information criterion to compare fits (AICc on the one-step errors).
    fn aicc(&self) -> f64 {
        let n = (self.n - self.start) as f64;
        let k = self.params() as f64;
        let base = n * (self.sse.max(1e-300) / n).ln() + 2.0 * k;
        if n - k - 1.0 > 0.0 { base + 2.0 * k * (k + 1.0) / (n - k - 1.0) } else { f64::INFINITY }
    }

    /// The value `h` periods past the end.
    #[must_use]
    pub fn ahead(&self, h: usize) -> f64 {
        let damp: f64 = (1..=h).map(|i| self.phi.powi(i as i32)).sum();
        let s = if self.season > 0 { self.seasonal[(h - 1) % self.season] } else { 0.0 };
        self.level + damp * self.trend + s
    }

    /// The prediction interval's half width `h` periods past the end, at normal quantile `z` (as ETS(A,Ad,A)).
    #[must_use]
    pub fn half_width(&self, h: usize, z: f64) -> f64 {
        let (a, b, g) = (self.alpha, self.alpha * self.beta, self.gamma * (1.0 - self.alpha));
        let mut var = 1.0;
        for j in 1..h {
            let damp: f64 = (1..=j).map(|i| self.phi.powi(i as i32)).sum();
            let season = if self.season > 0 && j % self.season == 0 { g } else { 0.0 };
            var += (a + b * damp + season).powi(2);
        }
        z * self.sigma() * var.sqrt()
    }
}

/// Runs the smoothing through `y` with the given weights, from starting values out of its first periods.
fn smooth(y: &[f64], season: usize, alpha: f64, beta: f64, gamma: f64, phi: f64, keep: bool) -> Option<Smoothing> {
    let n = y.len();
    let (mut level, mut trend, mut seasonal, start) = if season > 0 {
        if n < 2 * season + 2 {
            return None;
        }
        let first = mean(&y[..season]);
        let second = mean(&y[season..2 * season]);
        (first, (second - first) / season as f64, y[..season].iter().map(|v| v - first).collect::<Vec<f64>>(), season)
    } else {
        if n < 3 {
            return None;
        }
        (y[0], y[1] - y[0], Vec::new(), 1)
    };
    // Starting at the season's end: the level and trend stand at the middle of the first season, so move them there.
    if season > 0 {
        level += trend * (season as f64 - 1.0) / 2.0;
        for (i, s) in seasonal.iter_mut().enumerate() {
            *s -= trend * (i as f64 - (season as f64 - 1.0) / 2.0);
        }
    }
    let mut sse = 0.0;
    let mut fitted = Vec::new();
    for (t, &obs) in y.iter().enumerate().skip(start) {
        let s = if season > 0 { seasonal[(t - start) % season] } else { 0.0 };
        let guess = level + phi * trend + s;
        if keep {
            fitted.push(guess);
        }
        sse += (obs - guess).powi(2);
        let new_level = alpha * (obs - s) + (1.0 - alpha) * (level + phi * trend);
        trend = beta * (new_level - level) + (1.0 - beta) * phi * trend;
        level = new_level;
        if season > 0 {
            let i = (t - start) % season;
            seasonal[i] = gamma * (obs - level) + (1.0 - gamma) * s;
        }
    }
    // The seasonal terms in the order the next periods take them.
    if season > 0 {
        let next = (n - start) % season;
        seasonal.rotate_left(next);
    }
    Some(Smoothing { alpha, beta, gamma, phi, season, level, trend, seasonal, sse, n, fitted, start })
}

/// The weights that fit `y` best (least squared one-step error): a coarse grid, then a finer one around the best.
fn fit(y: &[f64], season: usize, phi: f64) -> Option<Smoothing> {
    let coarse: Vec<f64> = (1..=9).map(|i| f64::from(i) / 10.0).collect();
    let gammas = if season > 0 { coarse.clone() } else { vec![0.0] };
    let mut best: Option<(f64, f64, f64, f64)> = None;
    for &a in &coarse {
        for &b in &[0.01, 0.05, 0.1, 0.2, 0.3, 0.5] {
            for &g in &gammas {
                if let Some(s) = smooth(y, season, a, b, g, phi, false)
                    && best.is_none_or(|bst| s.sse < bst.0)
                {
                    best = Some((s.sse, a, b, g));
                }
            }
        }
    }
    let (_, mut a0, mut b0, mut g0) = best?;
    for step in [0.03, 0.01] {
        let mut here = (f64::INFINITY, a0, b0, g0);
        for da in -3..=3 {
            for db in -3..=3 {
                for dg in if season > 0 { -3..=3 } else { 0..=0 } {
                    let a = (a0 + f64::from(da) * step).clamp(0.001, 0.999);
                    let b = (b0 + f64::from(db) * step / 3.0).clamp(0.0, 0.999);
                    let g = if season > 0 { (g0 + f64::from(dg) * step).clamp(0.001, 0.999) } else { 0.0 };
                    if let Some(s) = smooth(y, season, a, b, g, phi, false)
                        && s.sse < here.0
                    {
                        here = (s.sse, a, b, g);
                    }
                }
            }
        }
        (a0, b0, g0) = (here.1, here.2, here.3);
    }
    smooth(y, season, a0, b0, g0, phi, true)
}

/// The best model for `y`: with no season and the season given (or, with `season` None, those `candidates` allow),
/// damped or not, chosen by AICc.
#[must_use]
pub fn best_model(y: &[f64], season: Option<usize>, candidates: &[usize]) -> Option<Smoothing> {
    let seasons: Vec<usize> = match season {
        Some(m) if m >= 2 => vec![m],
        Some(_) => vec![0],
        None => std::iter::once(0).chain(candidates.iter().copied().filter(|&m| m >= 2 && y.len() >= 2 * m + 2)).collect(),
    };
    let mut best: Option<Smoothing> = None;
    for m in seasons {
        for phi in [1.0, 0.98, 0.9] {
            if let Some(s) = fit(y, m, phi)
                && best.as_ref().is_none_or(|b| s.aicc() < b.aicc())
            {
                best = Some(s);
            }
        }
    }
    best
}

/// How a series steps from one x to the next, to name the periods ahead.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Step {
    /// Calendar months (n of them), on the same day of the month.
    Months(u32),
    Days(f64),
    Units(f64),
}

fn median_step(xs: &[f64]) -> f64 {
    let diffs: Vec<f64> = xs.windows(2).map(|w| w[1] - w[0]).filter(|d| *d > 0.0).collect();
    quantile(&sorted(&diffs), 0.5)
}

/// The step between periods, and the seasons worth trying for it.
#[must_use]
pub fn step_of(axis: Axis, xs: &[f64]) -> (Step, Vec<usize>) {
    let step = median_step(xs);
    match axis {
        Axis::Dates => {
            let days: Vec<NaiveDate> = xs.iter().filter_map(|&d| NaiveDate::from_num_days_from_ce_opt(d as i32)).collect();
            let same_day = days.windows(2).all(|w| w[0].day() == w[1].day() || (w[1].day() >= 28 && w[0].day() >= 28));
            if same_day && (27.0..=32.0).contains(&step) {
                (Step::Months(1), vec![12, 3])
            } else if same_day && (88.0..=93.0).contains(&step) {
                (Step::Months(3), vec![4])
            } else if same_day && (364.0..=367.0).contains(&step) {
                (Step::Months(12), vec![])
            } else if (6.5..=7.5).contains(&step) {
                (Step::Days(7.0), vec![52, 4])
            } else if (0.5..=1.5).contains(&step) {
                (Step::Days(1.0), vec![7])
            } else {
                (Step::Days(step.round().max(1.0)), vec![])
            }
        }
        Axis::Numbers => (Step::Units(if step.is_finite() && step > 0.0 { step } else { 1.0 }), vec![12, 7, 4]),
        Axis::Order => (Step::Units(1.0), vec![12, 7, 4]),
    }
}

/// The x of the period `h` steps after `last`, as text for dates and a number otherwise.
#[must_use]
pub fn next_x(axis: Axis, step: Step, last: f64, h: usize) -> Value {
    match (axis, step) {
        (Axis::Dates, Step::Months(m)) => NaiveDate::from_num_days_from_ce_opt(last as i32)
            .and_then(|d| d.checked_add_months(chrono::Months::new(m * h as u32)))
            .map_or(Value::Null, |d| json!(d.to_string())),
        (Axis::Dates, Step::Days(d)) => NaiveDate::from_num_days_from_ce_opt((last + d * h as f64) as i32).map_or(Value::Null, |d| json!(d.to_string())),
        (_, Step::Units(u)) => r6(last + u * h as f64),
        (_, Step::Days(d)) => r6(last + d * h as f64),
        (_, Step::Months(m)) => r6(last + f64::from(m) * h as f64),
    }
}

/// One forecast: the model and the periods ahead with their intervals.
pub struct Forecast {
    pub axis: Axis,
    pub xs: Vec<f64>,
    pub ys: Vec<f64>,
    pub model: Smoothing,
    pub step: Step,
    pub level: f64,
    /// (x, value, low, high) for each period ahead.
    pub ahead: Vec<(Value, f64, f64, f64)>,
}

/// Forecasts column `y` (against `x`, or row order) `periods` ahead.
pub fn forecast(table: &Table, x: Option<usize>, y: usize, periods: usize, season: Option<usize>, level: f64) -> Result<Forecast, String> {
    let (axis, xs, ys) = series(table, x, y);
    if ys.len() < 4 {
        return Err("A forecast needs at least four periods with numbers.".into());
    }
    let (step, candidates) = step_of(axis, &xs);
    let model = best_model(&ys, season, &candidates).ok_or_else(|| match season {
        Some(m) if m >= 2 => format!("A season of {m} needs at least {} periods; there are {}.", 2 * m + 2, ys.len()),
        _ => "The series is too short to forecast.".to_owned(),
    })?;
    let level = if (0.5..0.999).contains(&level) { level } else { 0.95 };
    let z = normal_quantile(0.5 + level / 2.0);
    let last = xs.last().copied().unwrap_or(0.0);
    let ahead = (1..=periods.clamp(1, MAX_PERIODS))
        .map(|h| {
            let v = model.ahead(h);
            let w = model.half_width(h, z);
            (next_x(axis, step, last, h), v, v - w, v + w)
        })
        .collect();
    Ok(Forecast { axis, xs, ys, model, step, level, ahead })
}

fn forecast_op(table: &Table, op: &Value) -> Result<Value, String> {
    let y = one_column(table, op, "y")?.ok_or("Say which column to forecast, in y.")?;
    let x = one_column(table, op, "x")?;
    let periods = op.get("periods").and_then(Value::as_u64).unwrap_or(6) as usize;
    let season = op.get("season").and_then(Value::as_u64).map(|s| s as usize);
    let level = op.get("level").and_then(Value::as_f64).unwrap_or(0.95);
    let f = forecast(table, x, y, periods, season, level)?;
    let m = &f.model;
    let errors: Vec<f64> = f.ys[m.start..].iter().zip(&m.fitted).map(|(a, b)| a - b).collect();
    let mape_terms: Vec<f64> = f.ys[m.start..].iter().zip(&errors).filter(|(a, _)| **a != 0.0).map(|(a, e)| (e / a).abs()).collect();
    let name = match (m.season > 0, m.phi < 1.0) {
        (true, true) => "Holt-Winters additive, damped trend",
        (true, false) => "Holt-Winters additive",
        (false, true) => "Holt damped trend",
        (false, false) => "Holt linear trend",
    };
    Ok(json!({
        "y": table.columns[y], "x": x.map_or("row order", |c| table.columns[c].as_str()), "n": f.ys.len(),
        "model": { "method": name, "season": m.season, "alpha": round(m.alpha, 3), "beta": round(m.beta, 3), "gamma": round(m.gamma, 3), "phi": round(m.phi, 3) },
        "fit": { "rmse": r6(mean(&errors.iter().map(|e| e * e).collect::<Vec<_>>()).sqrt()), "mape_percent": round(mean(&mape_terms) * 100.0, 3), "periods_fitted": errors.len() },
        "interval": format!("{}%", round(f.level * 100.0, 3)),
        "forecast": f.ahead.iter().map(|(x, v, lo, hi)| json!({ "x": x, "value": r6(*v), "low": r6(*lo), "high": r6(*hi) })).collect::<Vec<_>>(),
        "note": "Exponential smoothing projects the recent level, trend and season forward; the interval widens with each period ahead and assumes the past pattern holds."
    }))
}

fn outliers(table: &Table, op: &Value) -> Result<Value, String> {
    let c = one_column(table, op, "column")?.ok_or("Say which column to look at, in column.")?;
    let method = op.get("method").and_then(Value::as_str).unwrap_or("iqr");
    let label = one_column(table, op, "label")?.or_else(|| table.label_column());
    let nums = table.numbers(c);
    let vals: Vec<f64> = nums.iter().flatten().copied().collect();
    if vals.len() < 4 {
        return Err("Outliers need at least four numbers.".into());
    }
    let s = sorted(&vals);
    let (low, high, how) = match method {
        "z" => {
            let k = op.get("k").and_then(Value::as_f64).unwrap_or(3.0);
            let (m, d) = (mean(&vals), sd(&vals));
            (m - k * d, m + k * d, format!("more than {k} standard deviations from the mean"))
        }
        "mad" => {
            let k = op.get("k").and_then(Value::as_f64).unwrap_or(3.5);
            let med = quantile(&s, 0.5);
            let mad = quantile(&sorted(&vals.iter().map(|v| (v - med).abs()).collect::<Vec<_>>()), 0.5);
            let w = k * mad / 0.6745;
            (med - w, med + w, format!("modified z score over {k} (median absolute deviation)"))
        }
        _ => {
            let k = op.get("k").and_then(Value::as_f64).unwrap_or(1.5);
            let (q1, q3) = (quantile(&s, 0.25), quantile(&s, 0.75));
            (q1 - k * (q3 - q1), q3 + k * (q3 - q1), format!("beyond {k} times the interquartile range from the quartiles"))
        }
    };
    let labels = label.map(|l| table.texts(l));
    let found: Vec<(f64, Value)> = nums
        .iter()
        .enumerate()
        .filter_map(|(r, v)| {
            let v = (*v)?;
            (v < low || v > high).then(|| {
                let mut o = json!({ "row": r + 1, "value": r6(v), "side": if v > high { "high" } else { "low" } });
                if let Some(l) = &labels {
                    o["label"] = json!(l[r]);
                }
                ((v - quantile(&s, 0.5)).abs(), o)
            })
        })
        .collect();
    let count = found.len();
    let mut found = found;
    found.sort_by(|a, b| b.0.total_cmp(&a.0));
    Ok(json!({ "column": table.columns[c], "method": method, "rule": how, "low_fence": r6(low), "high_fence": r6(high), "count": count, "of": vals.len(),
        "row_note": "row counts data rows from 1, under the header",
        "outliers": found.into_iter().take(MAX_LISTED).map(|(_, o)| o).collect::<Vec<_>>() }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table(columns: &[&str], rows: Vec<Vec<Value>>) -> Table {
        Table { columns: columns.iter().map(|c| (*c).to_owned()).collect(), rows }
    }

    fn close(a: &Value, b: f64, tol: f64) -> bool {
        a.as_f64().is_some_and(|a| (a - b).abs() <= tol)
    }

    #[test]
    fn numbers_read_as_a_person_writes_them() {
        for (text, want) in [("1,200", 1200.0), ("$45.50", 45.5), ("-3.2%", -3.2), ("(120)", -120.0), ("-$5", -5.0), ("1e3", 1000.0), (" 7 ", 7.0)] {
            assert_eq!(number_of(&json!(text)), Some(want), "{text}");
        }
        for text in ["", "abc", "1,2", "12a", "N/A"] {
            assert_eq!(number_of(&json!(text)), None, "{text}");
        }
        assert_eq!(date_of("2025-03-01T10:00"), NaiveDate::from_ymd_opt(2025, 3, 1));
        assert_eq!(date_of("2025-03-01x"), None);
    }

    #[test]
    fn describe_matches_a_spreadsheet() {
        let t = table(&["Item", "Cost"], [("a", 1.0), ("b", 2.0), ("c", 3.0), ("d", 4.0), ("a", 10.0)].iter().map(|(a, b)| vec![json!(a), json!(b)]).collect());
        let got = run(&t, &json!({ "op": "describe" })).unwrap();
        let cost = &got["columns"][1];
        assert_eq!(cost["count"], 5);
        assert!(close(&cost["mean"], 4.0, 1e-9));
        // STDEV(1,2,3,4,10) = 3.5355339; QUARTILE.INC: q1 2, median 3, q3 4.
        assert!(close(&cost["sd"], 3.535_53, 1e-5));
        assert_eq!((cost["q1"].clone(), cost["median"].clone(), cost["q3"].clone()), (json!(2), json!(3), json!(4)));
        assert_eq!(got["columns"][0]["most_common"][0], json!({ "value": "a", "count": 2 }));
        assert_eq!(got["columns"][0]["distinct"], 4);
    }

    #[test]
    fn group_sums_and_sorts() {
        let rows = [("Home", 1200.0), ("Home", 310.5), ("Travel", 45.0), ("Travel", 55.0), ("Fun", 2000.0)];
        let t = table(&["Kind", "Cost"], rows.iter().map(|(a, b)| vec![json!(a), json!(b)]).collect());
        let got = run(&t, &json!({ "op": "group", "by": "kind", "stats": ["sum", "count"], "sort": "desc" })).unwrap();
        assert_eq!(got["groups"], 3);
        assert_eq!(got["result"][0], json!({ "Kind": "Fun", "rows": 1, "Cost sum": 2000, "Cost count": 1 }));
        assert_eq!(got["result"][1]["Cost sum"], json!(1510.5));
        assert!(run(&t, &json!({ "op": "group", "by": "Nope" })).unwrap_err().contains("Kind, Cost"));
    }

    #[test]
    fn compare_tells_a_real_difference_from_chance() {
        let a = [24.0, 19.0, 31.0, 28.0, 22.0, 27.0];
        let b = [30.0, 35.0, 29.0, 38.0, 33.0, 41.0, 36.0];
        let c = [25.0, 30.0, 26.0, 33.0, 29.0];
        let named = |groups: &[(&str, &[f64])]| table(&["Plan", "Score"], groups.iter().flat_map(|(n, v)| v.iter().map(move |x| vec![json!(n), json!(x)])).collect());
        let two = run(&named(&[("Old", &a), ("New", &b[..3]), ("new ", &b[3..]), ("", &[900.0])]), &json!({ "op": "compare", "by": "Plan", "value": "Score" })).unwrap();
        close(&two["p_value"], 0.002_577_91, 1e-7);
        close(&two["difference"]["mean"], 9.404_76, 1e-4);
        close(&two["difference"]["ci95"][0], 4.093_69, 1e-4);
        assert_eq!((two["groups"][1]["count"].clone(), two["unlikely_to_be_chance"].clone(), two["difference"]["of"].clone()), (json!(7), json!(true), json!("New less Old")));
        let three = run(&named(&[("Old", &a), ("New", &b), ("Mid", &c)]), &json!({ "op": "compare", "by": "Plan", "value": "Score" })).unwrap();
        close(&three["f"], 9.014_23, 1e-4);
        close(&three["p_value"], 0.002_685_48, 1e-7);
        let twice = table(&["Before", "After"], a.iter().zip(b).map(|(x, y)| vec![json!(x), json!(y)]).chain([vec![json!(3), Value::Null]]).collect());
        let t = run(&twice, &json!({ "op": "compare", "columns": ["Before", "After"], "paired": true })).unwrap();
        close(&t["p_value"], 0.017_766_4, 1e-6);
        assert!(run(&twice, &json!({ "op": "compare", "columns": ["Before"] })).is_err());
        assert!(run(&named(&[("Old", &[1.0]), ("New", &[2.0])]), &json!({ "op": "compare", "by": "Plan", "value": "Score" })).unwrap_err().contains("too few"));
    }

    #[test]
    fn correlation_and_its_p_value() {
        let x = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0];
        let y = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2, 13.8, 16.1];
        let z = [5.0, 3.0, 8.0, 1.0, 9.0, 2.0, 7.0, 4.0];
        let t = table(&["x", "y", "z"], (0..8).map(|i| vec![json!(x[i]), json!(y[i]), json!(z[i])]).collect());
        let got = run(&t, &json!({ "op": "correlation" })).unwrap();
        assert!(close(&got["matrix"][0][1], 0.9989, 1e-3));
        assert_eq!(got["strongest"][0]["a"], "x");
        assert!(got["strongest"][0]["p_value"].as_f64().unwrap() < 0.001);
        // Spearman of a monotonic pair is exactly 1.
        let got = run(&t, &json!({ "op": "correlation", "columns": ["x", "y"], "method": "spearman" })).unwrap();
        assert_eq!(got["matrix"][0][1], json!(1));
        // The t distribution: t = 2.228 with 10 df is p = 0.05.
        assert!((t_p_value(2.228, 10.0) - 0.05).abs() < 1e-3);
        assert!((normal_quantile(0.975) - 1.959_964).abs() < 1e-5);
    }

    #[test]
    fn trend_fits_a_line_over_dates() {
        let rows: Vec<Vec<Value>> = (0..10).map(|i| vec![json!(format!("2025-01-{:02}", i + 1)), json!(100.0 + 2.5 * f64::from(i))]).collect();
        let t = table(&["Day", "Sales"], rows);
        let got = run(&t, &json!({ "op": "trend", "x": "Day", "y": "Sales" })).unwrap();
        assert!(close(&got["slope"], 2.5, 1e-9));
        assert_eq!(got["slope_per"], "day");
        assert!(close(&got["r2"], 1.0, 1e-9));
        assert!(close(&got["fitted_last"], 122.5, 1e-6));
    }

    #[test]
    fn a_seasonal_series_is_forecast_with_its_season() {
        // Three years of months: a rising line plus a yearly shape, with a little noise.
        let shape = [0.0, 5.0, 12.0, 20.0, 26.0, 30.0, 28.0, 22.0, 14.0, 6.0, 1.0, -2.0];
        // Noise that does not repeat each year.
        let noise = |i: i32| f64::from((i * 7919 + 13) % 17) / 17.0 - 0.5;
        let rows: Vec<Vec<Value>> = (0..48)
            .map(|i| {
                let date = NaiveDate::from_ymd_opt(2021 + i / 12, (i % 12) as u32 + 1, 1).unwrap();
                vec![json!(date.to_string()), json!(100.0 + 1.5 * f64::from(i) + shape[i as usize % 12] + noise(i))]
            })
            .collect();
        let t = table(&["Month", "Visits"], rows);
        let got = run(&t, &json!({ "op": "forecast", "x": "Month", "y": "Visits", "periods": 12 })).unwrap();
        assert_eq!(got["model"]["season"], 12, "{got}");
        assert_eq!(got["forecast"][0]["x"], "2025-01-01");
        assert_eq!(got["forecast"][11]["x"], "2025-12-01");
        for (h, f) in got["forecast"].as_array().unwrap().iter().enumerate() {
            let want = 100.0 + 1.5 * (48 + h) as f64 + shape[h];
            assert!((f["value"].as_f64().unwrap() - want).abs() < 2.0, "period {h}: {f} vs {want}");
            assert!(f["low"].as_f64().unwrap() < f["value"].as_f64().unwrap() && f["value"].as_f64().unwrap() < f["high"].as_f64().unwrap(), "{got}");
        }
        // The interval never narrows further ahead (it hardly widens here: the series keeps to its pattern).
        let width = |i: usize| got["forecast"][i]["high"].as_f64().unwrap() - got["forecast"][i]["low"].as_f64().unwrap();
        assert!(width(11) >= width(0), "{got}");
        assert!(got["fit"]["mape_percent"].as_f64().unwrap() < 1.0);
    }

    #[test]
    fn a_straight_series_is_forecast_along_its_line() {
        let rows: Vec<Vec<Value>> = (0..12).map(|i| vec![json!(10.0 + 3.0 * f64::from(i))]).collect();
        let t = table(&["Users"], rows);
        let got = run(&t, &json!({ "op": "forecast", "y": "Users", "periods": 3 })).unwrap();
        assert_eq!(got["model"]["season"], 0);
        assert_eq!(got["forecast"][0]["x"], json!(13));
        assert!(close(&got["forecast"][0]["value"], 46.0, 0.5), "{got}");
        assert!(close(&got["forecast"][2]["value"], 52.0, 1.0), "{got}");
        assert!(run(&t, &json!({ "op": "forecast", "y": "Users", "season": 12 })).unwrap_err().contains("26 periods"));
    }

    #[test]
    fn outliers_by_each_rule() {
        let vals = [10.0, 12.0, 11.0, 13.0, 12.0, 11.0, 95.0, 10.0, 12.0, -40.0];
        let names = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
        let t = table(&["Name", "Value"], (0..10).map(|i| vec![json!(names[i]), json!(vals[i])]).collect());
        let got = run(&t, &json!({ "op": "outliers", "column": "Value" })).unwrap();
        assert_eq!(got["count"], 2);
        assert_eq!(got["outliers"][0], json!({ "row": 7, "value": 95, "side": "high", "label": "g" }));
        assert_eq!(got["outliers"][1]["label"], "j");
        let got = run(&t, &json!({ "op": "outliers", "column": "Value", "method": "mad" })).unwrap();
        assert_eq!(got["count"], 2);
        // A z score is pulled by the outliers themselves: at 3 sd neither is caught, at 2 the larger one is.
        assert_eq!(run(&t, &json!({ "op": "outliers", "column": "Value", "method": "z" })).unwrap()["count"], 0);
        assert_eq!(run(&t, &json!({ "op": "outliers", "column": "Value", "method": "z", "k": 2 })).unwrap()["count"], 1);
    }
}
