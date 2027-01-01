use super::*;

fn brief(text: &str) -> Vec<(String, String)> {
    chances(text).iter().map(|f| (f["words"].as_str().unwrap().to_owned(), f["to"].as_str().unwrap().to_owned())).collect()
}
fn one(words: &str, to: &str) -> Vec<(String, String)> {
    vec![(words.to_owned(), to.to_owned())]
}

#[test]
fn a_p_value_its_test_does_not_give() {
    let text = "The new grips held longer, *t*(22) = 2.41, *p* = .012.";
    assert_eq!(brief(text), one("= .012", "= .025"));
    let found = &chances(text)[0];
    assert_eq!((found["test"].as_str(), &found["half"], &found["crosses"], &found["swap"]), (Some("t(22) = 2.41"), &json!(true), &json!(false), &json!(true)));
    // Tables of t, F, chi-squared, z and r.
    assert_eq!(brief("F(2, 27) = 5.10, p = 0.031"), one("= 0.031", "= 0.013"));
    assert_eq!(brief("χ²(1, N = 40) = 3.90, p = .021"), one("= .021", "= .048"));
    assert_eq!(brief("z = 1.20, p = .04"), one("= .04", "= .230"));
    assert_eq!(brief("r(38) = .31, p < .01"), one("< .01", "= .052"));
    assert_eq!(brief("t(40) = 8.20, p = .04"), one("= .04", "< .001"));
    assert_eq!(brief("t(30)=2.50, p>.05"), one(">.05", "=.018"));
    assert_eq!(brief("$F_{2,27} = 5.10$, p = .03"), one("= .03", "= .013"));
    assert_eq!(chances("r(38) = .31, p < .01")[0]["crosses"], true);
}

#[test]
fn a_right_one_is_left_alone_however_it_is_rounded() {
    for text in [
        "t(22) = 2.41, p = .025", "t(22) = 2.4, p = .025", "t(22) = −2.41, p = .02", "t(22) = 2.41, p < .05", "F(2, 27) = 5.10, p = .013",
        "F(1, 204) = 6.7, p = .010", "\u{3c7}2(1) = 3.9, p = .048", "$\\chi^2(3, N = 120) = 7.81$, $p = .05$", "z = 1.96, p = .05", "r(38) = .31, p = .05", "r(38) = −.31, p > .05",
        "t(40) = 8.20, p < .001", "t(40) = 8.20, p = .000", "t(19.4) = 2.10, p = .049", "z = 4.5, p = 6.8 × 10⁻⁶", "z = 4.5, p = 6.8e-6", "t(22) = 2.41, 95% CI [0.2, 1.9], d = 0.98, p = .025",
    ] {
        assert_eq!(brief(text), vec![], "{text}");
    }
}

#[test]
fn it_is_quiet_where_the_words_may_make_it_right() {
    for text in [
        // One-sided, said so anywhere; and corrected, where a bigger p value is meant.
        "We used one-tailed tests.\n\nt(22) = 2.41, p = .012", "Bonferroni corrected.\n\nt(22) = 2.41, p = .074",
        // Another test's p value, one that came first, and another sentence's.
        "(p = .012, t(22) = 2.41)", "p = .025, t(22) = 2.41, p = .3", "It moved (t(22) = 2.41). The rest did not, p = .4", "It moved, t(22) = 2.41. Others had p = .4",
        // Other things called t, F, r and p.
        "cost(22) = 2.41, p = .5", "r(38) = 3.1, p = .5", "t(22) = 2.41, p = 5%", "> t(22) = 2.41, p = .012", "```\nt(22) = 2.41, p = .012\n```", "t(22) = 2,41, p = ,012", "F = 5.1, p = .5", "p", "t(", "t(22) = 2.41, p =",
    ] {
        assert_eq!(brief(text), vec![], "{text}");
    }
    // A correction only ever makes it bigger.
    assert_eq!(brief("Bonferroni corrected.\n\nt(22) = 2.41, p = .012").len(), 1);
}

#[test]
fn each_test_has_its_own_and_what_cannot_be_written_over_says_so() {
    assert_eq!(brief("Speed, t(22) = 2.41, p = .025, and grip, t(22) = 1.10, p = .012"), one("= .012", "= .283"));
    let twice = chances("Speed, t(22) = 1.41, p = .012, and grip, t(22) = 1.10, p = .012");
    assert!(twice.len() == 2 && twice.iter().all(|f| f["swap"] == false));
    assert_eq!(chances("$t(22) = 1.41, p = .012$")[0]["swap"], false);
    assert_eq!(chances("z = 1.0, p = 6.8e-6")[0]["swap"], false);
}
