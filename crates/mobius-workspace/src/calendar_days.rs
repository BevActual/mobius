//! The day Mobius gives an event: on the weekday the person said, and not one that has gone.

use chrono::{Datelike, Duration, NaiveDate};

type Res<T> = Result<T, String>;

/// Refuses a day that is not on the weekday the person said, with the dates that are: small models count days wrong.
/// Past the next five weeks a person gives the date and hardly ever the day alone, and it is the weekday the model
/// guessed: the event goes on its date and the answer says which day that is. Refused, a model moved a trip on by a
/// day four times over and then added it four times.
pub(super) fn on_weekday(said: &str, day: NaiveDate, today: NaiveDate) -> Res<Option<String>> {
    const NAMES: [&str; 7] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
    let said = said.to_lowercase();
    // "Next Tuesday" is a Tuesday; words that name no single weekday ("weekend") say nothing to check.
    let mut named = NAMES.iter().enumerate().filter(|(_, n)| said.contains(*n));
    let (Some((wanted, name)), None) = (named.next(), named.next()) else { return Ok(None) };
    let at = |d: NaiveDate| d.weekday().num_days_from_monday() as usize;
    if at(day) == wanted {
        return Ok(None);
    }
    // The one nearest the day it worked out, and not behind the person: two dates to choose from had it pick the later.
    let after = (wanted + 7 - at(day)) % 7;
    let mut right = day + Duration::days(if after > 3 { after as i64 - 7 } else { after as i64 });
    while right < today {
        right += Duration::days(7);
    }
    let is = NAMES.get(at(day)).copied().unwrap_or_default();
    if day > today + Duration::days(35) {
        return Ok(Some(format!("{day} is a {is}, not a {name}. It is on that date, which is right if the person gave the date; only if they gave the day by its name alone, change it to {right}")));
    }
    Err(format!("{day} is a {is}, not a {name}: the {name} there is {right}. Try again with that; if the person gave this date themselves, give its own weekday"))
}

/// Refuses a day that has gone, with the next one on its weekday: at the turn of a year a model put "lunch on Friday"
/// on the right day of the wrong year, where the weekday agreed and nobody would see it. `past` is for what the person
/// does want written down afterwards.
pub(super) fn not_gone(day: NaiveDate, today: NaiveDate) -> Res<()> {
    if day >= today {
        return Ok(());
    }
    let ahead = (i64::from(day.weekday().num_days_from_monday()) - i64::from(today.weekday().num_days_from_monday())).rem_euclid(7);
    let next = today + Duration::days(ahead);
    let date = day.with_year(today.year()).filter(|d| *d >= today).or_else(|| day.with_year(today.year() + 1));
    let date = date.filter(|d| *d != next).map(|d| format!(", and that date comes next on {} {d}", d.format("%A"))).unwrap_or_default();
    Err(format!("{day} has gone: today is {} {today}. The next {} is {next}{date}. Try again with the day the person means; only if they want something on a day that has gone, give it with \"past\": true", today.format("%A"), day.format("%A")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_day_that_has_gone_is_refused_with_the_one_that_comes() {
        let day = |s: &str| s.parse::<NaiveDate>().unwrap();
        let today = day("2026-12-31");
        for ok in ["2026-12-31", "2027-01-01", "2029-05-04"] {
            assert_eq!(not_gone(day(ok), today), Ok(()));
        }
        let why = not_gone(day("2026-01-02"), today).unwrap_err();
        assert!(why.contains("today is Thursday 2026-12-31. The next Friday is 2027-01-01, and that date comes next on Saturday 2027-01-02."), "{why}");
        let why = not_gone(day("2026-12-30"), today).unwrap_err();
        assert!(why.contains("The next Wednesday is 2027-01-06, and that date comes next on Thursday 2027-12-30."), "{why}");
        // The same day both ways is said once; 29 February has no day in most years.
        assert!(not_gone(day("2021-01-01"), today).unwrap_err().contains("The next Friday is 2027-01-01. Try"));
        assert!(not_gone(day("2024-02-29"), today).unwrap_err().contains("The next Thursday is 2026-12-31. Try"));
    }
}
