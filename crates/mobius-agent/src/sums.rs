//! Whether an answer that lists amounts adds them up right. A small model lists the four unpaid invoices correctly and
//! then says a total that is not theirs, counts one that it says itself is paid, or stops at the "="; the engine asks it once to look
//! again.
//!
//! It is careful to stay quiet: one total, a list of plain amounts, and nothing that says the list is only a part of
//! the total or that something else (tax, a discount) goes into it. English only.

/// Words that say the total is known to be of something else than the list alone.
const NOT_JUST_THE_LIST: [&str; 38] = [
    "discount", "tax", "vat", "average", "remaining", "balance", "after", "budget", "left", "minus", "less", "refund", "refunds", "credit", "deposit", "fee", "fees", "biggest", "largest", "top", "main", "highest", "including", "include", "includes", "some", "such", "most", "example", "examples",
    "estimate", "estimated", "about", "approximately", "roughly", "converted", "rate", "interest",
];
const TOTAL: [&str; 8] = ["total", "totals", "totalling", "totaling", "altogether", "sum", "owe", "owed"];
/// The person asks what is still to be paid.
const OWING: [&str; 6] = ["owe", "owed", "owing", "unpaid", "outstanding", "overdue"];

#[derive(Debug, PartialEq, Eq)]
pub enum Slip {
    /// The amounts come to this, and another total was said.
    Total { listed: String, said: String },
    /// A line that says it is paid was counted in what is still owed.
    Paid(String),
    /// A sum is written out and nothing follows its "=".
    Unfinished { comes_to: String },
}

struct Line {
    cents: i64,
    text: String,
}

fn words_of(text: &str) -> Vec<String> {
    text.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(str::to_owned).collect()
}

/// The amounts of money in a line, in cents: those with a currency sign, two decimals or a comma between thousands.
/// None when one can't be read.
fn amounts_in(line: &str) -> Option<Vec<i64>> {
    let chars: Vec<char> = line.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        if !chars[i].is_ascii_digit() {
            i += 1;
            continue;
        }
        let from = i;
        while i < chars.len() && (chars[i].is_ascii_digit() || (matches!(chars[i], ',' | '.') && chars.get(i + 1).is_some_and(char::is_ascii_digit))) {
            i += 1;
        }
        let number: String = chars[from..i].iter().collect();
        let before = from.checked_sub(1).map_or(' ', |b| chars[b]);
        let signed = matches!(before, '$' | '€' | '£' | '¥');
        let (whole, part) = number.split_once('.').unwrap_or((&number, ""));
        let groups: Vec<&str> = whole.split(',').collect();
        let grouped = groups.len() > 1 && groups[0].len() <= 3 && groups[1..].iter().all(|g| g.len() == 3);
        if !(signed || part.len() == 2 || grouped) {
            continue;
        }
        let ahead = if signed { from.checked_sub(2).map_or(' ', |b| chars[b]) } else { before };
        if matches!(ahead, '-' | '−') || matches!(chars.get(i), Some('%' | 'k' | 'K' | 'm' | 'M')) || (groups.len() > 1 && !grouped) || part.contains('.') || !(part.is_empty() || part.len() == 2) {
            return None;
        }
        let whole: i64 = groups.concat().parse().ok()?;
        out.push(whole.checked_mul(100)? + if part.is_empty() { 0 } else { part.parse::<i64>().ok()? });
    }
    Some(out)
}

/// "385.50 + 212.75 = 598.25": what the amounts come to, and what follows the "=".
fn written_sum(line: &str) -> Option<(i64, &str)> {
    let mut parts = line.split('=');
    let sum = parts.find(|p| p.contains('+'))?;
    let after = parts.next()?;
    let amounts = amounts_in(sum)?;
    // Every part must be read, or it is not known what they come to.
    (amounts.len() > 1 && sum.matches('+').count() + 1 == amounts.len() && !sum.contains(['×', '/', '%'])).then(|| (amounts.iter().sum(), after.trim()))
}

/// Whether some of the list comes to `said`: which ones count may be said in words.
fn some_come_to(list: &[Line], said: i64) -> bool {
    let mut sums = std::collections::HashSet::from([0i64]);
    for line in list.iter().take(16) {
        let more: Vec<i64> = sums.iter().map(|s| s + line.cents).filter(|s| *s <= said).collect();
        sums.extend(more);
    }
    sums.contains(&said) || list.len() > 16
}

fn is_paid(line: &Line) -> bool {
    let words = words_of(&line.text);
    words.iter().any(|w| w == "paid") && !words.iter().any(|w| matches!(w.as_str(), "not" | "be" | "isn" | "partly" | "part" | "never" | "yet" | "half"))
}

fn item(line: &str) -> Option<&str> {
    let line = line.trim_start();
    line.strip_prefix(['-', '*', '•']).filter(|r| r.starts_with(' ')).or_else(|| line.trim_start_matches(|c: char| c.is_ascii_digit()).strip_prefix(['.', ')']).filter(|r| r.starts_with(' ') && line.starts_with(|c: char| c.is_ascii_digit()))).map(str::trim)
}

fn shown(cents: i64) -> String {
    let whole = (cents / 100).to_string();
    let mut out = String::new();
    for (i, c) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    format!("{out}.{:02}", cents % 100)
}

/// The slip in an answer to `asked`, if there is one. `read` is what tools gave in the turn: a total that stands there
/// was not added up by the model.
pub fn slip(answer: &str, asked: &str, read: &[&str]) -> Option<Slip> {
    if words_of(answer).iter().any(|w| NOT_JUST_THE_LIST.contains(&w.as_str())) {
        return None;
    }
    let mut totals = Vec::new();
    let mut lists: Vec<Vec<Line>> = Vec::new();
    let mut open = false;
    for line in answer.lines().filter(|l| !l.trim().is_empty()) {
        let plain = line.replace(['*', '_', '`'], if item(line).is_some() { "" } else { " " });
        let text = item(line).map(|t| t.replace(['*', '_', '`'], ""));
        if let Some((comes_to, after)) = written_sum(&plain) {
            match amounts_in(after)?.first() {
                // Rounded to whole pounds or dollars is no slip.
                Some(after) if *after == comes_to || (after % 100 == 0 && (after - comes_to).abs() < 100) => totals.push(*after),
                Some(after) => return Some(Slip::Total { listed: shown(comes_to), said: shown(*after) }),
                None if after.is_empty() || after.starts_with('[') => return Some(Slip::Unfinished { comes_to: shown(comes_to) }),
                None => return None,
            }
            open = false;
            continue;
        }
        let amounts = amounts_in(text.as_deref().unwrap_or(&plain))?;
        if words_of(&plain).iter().any(|w| TOTAL.contains(&w.as_str())) {
            totals.extend(amounts);
            open = false;
            continue;
        }
        let Some(text) = text else {
            open = false;
            continue;
        };
        match amounts[..] {
            [] => {}
            [cents] => {
                if !open {
                    lists.push(Vec::new());
                    open = true;
                }
                lists.last_mut()?.push(Line { cents, text });
            }
            _ => return None,
        }
    }
    totals.dedup();
    let [said] = totals[..] else { return None };
    let sum = |list: &[Line]| list.iter().map(|l| l.cents).sum::<i64>();
    lists.retain(|l| l.len() > 1);
    let owing = words_of(asked).iter().any(|w| OWING.contains(&w.as_str()));
    if let Some(right) = lists.iter().find(|l| sum(l) == said) {
        return owing.then(|| right.iter().find(|l| is_paid(l))).flatten().map(|l| Slip::Paid(l.text.clone()));
    }
    let [list] = &lists[..] else { return None };
    let number = |n: &str| n.trim_matches('.').parse::<f64>().is_ok_and(|n| (n * 100.0 - said as f64).abs() < 0.5);
    if some_come_to(list, said) || read.iter().any(|r| r.replace(',', "").split(|c: char| !(c.is_ascii_digit() || c == '.')).any(number)) {
        return None;
    }
    let counted = list.iter().filter(|l| !(owing && is_paid(l))).map(|l| l.cents).sum();
    Some(Slip::Total { listed: shown(counted), said: shown(said) })
}

#[cfg(test)]
mod tests {
    use super::*;

    const OWE: &str = "How much do I still owe in total on the invoices in my Invoices folder?";
    const FOUR: &str = "- **Birch and Co**: 385.50 (due 2 January)\n- **City Power**: 212.75 (due 9 January)\n- **Elm Studio**: 1,100.00 (due 15 January)\n- **Fern Cleaning**: 148.25 (due 20 January)";

    #[test]
    fn a_total_that_is_not_the_sum_of_its_list_is_found() {
        let wrong = Some(Slip::Total { listed: "1,846.50".into(), said: "2,706.50".into() });
        assert_eq!(slip(&format!("You still owe **2,706.50** in total:\n\n{FOUR}"), OWE, &["Amount: 385.50"]), wrong);
        assert_eq!(slip(&format!("These are unpaid:\n{}\n\n**Total: $2,706.50**", FOUR.replace("- ", "1. ")), OWE, &[]), wrong);
        assert_eq!(slip("- Rent: $900\n- Food: $250\n- **Total: $1,200**", "Add these up", &[]), Some(Slip::Total { listed: "1,150.00".into(), said: "1,200.00".into() }));
    }

    #[test]
    fn a_sum_written_out_is_worked_out() {
        let sum = "- Acme March: £1,240.00 - Paid 4 April (paid)\n- Birch and Co: £385.50 - Due 2 January\n\nTotal unpaid = 385.50 + 212.75 + 1,100.00 + 148.25";
        assert_eq!(slip("**Total: 385.50 + 212.75 = £598.25**", OWE, &[]), None);
        assert_eq!(slip("385.50 + 212.75 = 698.25", OWE, &[]), Some(Slip::Total { listed: "598.25".into(), said: "698.25".into() }));
        for end in [" =", " = [calculation](facts-calc(formulas=[\"=385.50+212.75\"]))"] {
            assert_eq!(slip(&format!("{}{end}", sum.replace("Total unpaid = ", "Total unpaid: ")), OWE, &[]), Some(Slip::Unfinished { comes_to: "1,846.50".into() }), "{end}");
            assert!(slip(&format!("{sum}{end}"), OWE, &[]).is_some(), "{end}");
        }
    }

    #[test]
    fn a_paid_one_counted_as_owed_is_found() {
        let with_paid = format!("You still owe 3,086.50 in total:\n- Acme March: 1,240.00 (Paid 4 April)\n{FOUR}");
        assert_eq!(slip(&with_paid, OWE, &[]), Some(Slip::Paid("Acme March: 1,240.00 (Paid 4 April)".into())));
        assert_eq!(slip(&with_paid, "What is the total of my invoices?", &[]), None);
        assert_eq!(slip(&with_paid.replace("Paid 4 April", "not paid yet"), OWE, &[]), None);
    }

    #[test]
    fn a_right_answer_and_one_that_may_be_right_are_left_alone() {
        for (answer, read) in [
            (format!("You still owe 1,846.50 in total:\n{FOUR}"), ""),
            (format!("You still owe **1,846.50** in total:\n{FOUR}\n\nAlready paid:\n- Acme March: 1,240.00\n- Delta Freight: 960.00"), ""),
            (format!("You owe 2,706.50 in total:\n{FOUR}"), "Statement: 2,706.50 due"),
            (format!("You owe 2,706.50 in total:\n{FOUR}"), "{\"number\":2706.5}"),
            (format!("Total unpaid: 1,846.50\n- Acme March: 1,240.00 (paid)\n{FOUR}"), ""),
            (format!("You owe 2,031.15 in total with VAT:\n{FOUR}"), ""),
            ("You spent $12,000 in total. The biggest were:\n- Rent: $5,000\n- Food: $2,000".into(), ""),
            ("The total is 1,846.50.".into(), ""),
            ("Total: 3 invoices\n- Acme, 4 April 2026\n- Birch, 2 January 2027".into(), ""),
            ("Total: $300\n- Rent: $200, was $180\n- Food: $90".into(), ""),
            ("Total: $300\n- Rent: $400\n- Refunded: -$100".into(), ""),
            ("Last year's total was $900 and this year's total is $1,000:\n- Rent: $200\n- Food: $90".into(), ""),
        ] {
            assert_eq!(slip(&answer, OWE, &[read]), None, "{answer}");
        }
    }
}
