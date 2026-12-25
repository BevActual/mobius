//! Whether groups of numbers really differ: the tests behind Sheets' `T.TEST`, `F.TEST` and `CHISQ.TEST` and Mobius's
//! own `compare` (mobius-host's data_stats.rs), and the distributions under them. One place, so a formula and Mobius
//! never give two answers.
//!
//! `None` is Excel's `#DIV/0!`: too few numbers, or numbers that are all the same.

/// ln Γ(x) for x > 0 (Lanczos, g = 7), good to about 15 digits.
fn ln_gamma(x: f64) -> f64 {
    const G: [f64; 9] = [
        0.999_999_999_999_809_9, 676.520_368_121_885_1, -1_259.139_216_722_402_8, 771.323_428_777_653_1, -176.615_029_162_140_6, 12.507_343_278_686_905,
        -0.138_571_095_265_720_12, 9.984_369_578_019_572e-6, 1.505_632_735_149_311_6e-7,
    ];
    if x < 0.5 {
        return (std::f64::consts::PI / (std::f64::consts::PI * x).sin()).ln() - ln_gamma(1.0 - x);
    }
    let x = x - 1.0;
    let t = x + 7.5;
    let sum = G.iter().enumerate().skip(1).fold(G[0], |s, (i, g)| s + g / (x + i as f64));
    0.5 * (2.0 * std::f64::consts::PI).ln() + (x + 0.5) * t.ln() - t + sum.ln()
}

const TINY: f64 = 1e-300;
fn not_nothing(v: f64) -> f64 {
    if v.abs() < TINY { TINY } else { v }
}

/// The regularized incomplete beta function I_x(a, b), by its continued fraction.
#[must_use]
pub fn beta_inc(a: f64, b: f64, x: f64) -> f64 {
    if x.is_nan() {
        return f64::NAN;
    }
    if x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    let front = (ln_gamma(a + b) - ln_gamma(a) - ln_gamma(b) + a * x.ln() + b * (-x).ln_1p()).exp();
    let fraction = |a: f64, b: f64, x: f64| {
        let (mut c, mut d) = (1.0, 1.0 / not_nothing(1.0 - (a + b) * x / (a + 1.0)));
        let mut h = d;
        for m in 1..20_000 {
            let m = f64::from(m);
            let m2 = 2.0 * m;
            let even = m * (b - m) * x / ((a - 1.0 + m2) * (a + m2));
            d = 1.0 / not_nothing(1.0 + even * d);
            c = not_nothing(1.0 + even / c);
            h *= d * c;
            let odd = -(a + m) * (a + b + m) * x / ((a + m2) * (a + 1.0 + m2));
            d = 1.0 / not_nothing(1.0 + odd * d);
            c = not_nothing(1.0 + odd / c);
            h *= d * c;
            if (d * c - 1.0).abs() < 1e-15 {
                break;
            }
        }
        h
    };
    if x < (a + 1.0) / (a + b + 2.0) { front * fraction(a, b, x) / a } else { 1.0 - front * fraction(b, a, 1.0 - x) / b }
}

/// Where I_x(a, b) comes to `p` (Excel's BETA.INV).
#[must_use]
pub fn beta_inv(p: f64, a: f64, b: f64) -> f64 {
    let (mut low, mut high) = (0.0, 1.0);
    // Halving until the two are neighbours: it always gets there, and 1,100 is past the smallest number there is.
    for _ in 0..1100 {
        let middle = 0.5 * (low + high);
        if middle <= low || middle >= high {
            break;
        }
        if beta_inc(a, b, middle) < p { low = middle } else { high = middle }
    }
    0.5 * (low + high)
}

/// The chance of a t at least this far from 0, either way, with `df` degrees of freedom.
#[must_use]
pub fn t_both(t: f64, df: f64) -> f64 {
    if t.is_infinite() { 0.0 } else { beta_inc(df / 2.0, 0.5, df / (df + t * t)) }
}

/// The t that `p` of the values lie further from 0 than, either way (Excel's T.INV.2T).
#[must_use]
pub fn t_reach(p: f64, df: f64) -> f64 {
    let x = beta_inv(p, df / 2.0, 0.5);
    (df * (1.0 / x - 1.0)).max(0.0).sqrt()
}

/// The chance of an F at least this big.
#[must_use]
pub fn f_above(f: f64, df1: f64, df2: f64) -> f64 {
    if f <= 0.0 { 1.0 } else if f.is_infinite() { 0.0 } else { beta_inc(df2 / 2.0, df1 / 2.0, df2 / (df2 + df1 * f)) }
}

/// The chance of a chi-squared at least this big: the upper incomplete gamma function.
#[must_use]
pub fn chi_above(x: f64, df: f64) -> f64 {
    let (a, x) = (df / 2.0, x / 2.0);
    if x.is_nan() {
        return f64::NAN;
    }
    if x <= 0.0 {
        return 1.0;
    }
    if x.is_infinite() {
        return 0.0;
    }
    let front = (a * x.ln() - x - ln_gamma(a)).exp();
    if x < a + 1.0 {
        let (mut term, mut sum, mut n) = (1.0 / a, 1.0 / a, a);
        for _ in 0..100_000 {
            n += 1.0;
            term *= x / n;
            sum += term;
            if term < sum * 1e-16 {
                break;
            }
        }
        return 1.0 - front * sum;
    }
    let mut b = x + 1.0 - a;
    let (mut c, mut d) = (1.0 / TINY, 1.0 / b);
    let mut h = d;
    for i in 1..100_000 {
        let i = f64::from(i);
        let an = -i * (i - a);
        b += 2.0;
        d = 1.0 / not_nothing(an * d + b);
        c = not_nothing(b + an / c);
        h *= d * c;
        if (d * c - 1.0).abs() < 1e-15 {
            break;
        }
    }
    front * h
}

#[must_use]
pub fn mean(v: &[f64]) -> f64 {
    v.iter().sum::<f64>() / v.len() as f64
}
/// The squared distances from the mean, added up (Excel's DEVSQ).
#[must_use]
pub fn squares(v: &[f64]) -> f64 {
    let m = mean(v);
    v.iter().map(|x| (x - m).powi(2)).sum()
}
/// The variance of a sample; not a number for fewer than two.
#[must_use]
pub fn variance(v: &[f64]) -> f64 {
    if v.len() < 2 { f64::NAN } else { squares(v) / (v.len() as f64 - 1.0) }
}

/// Two groups' averages compared.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Apart {
    /// The first average less the second.
    pub difference: f64,
    pub t: f64,
    pub df: f64,
    /// How likely a difference at least this big is, either way, when there is none.
    pub p: f64,
    /// The difference is within this much of the one found, 95 times in 100.
    pub margin: f64,
}

fn apart(difference: f64, error: f64, df: f64) -> Option<Apart> {
    if !(error > 0.0 && df > 0.0 && error.is_finite()) {
        return None;
    }
    let t = difference / error;
    Some(Apart { difference, t, df, p: t_both(t, df), margin: t_reach(0.05, df) * error })
}

/// Two separate groups, their spreads not taken to be the same (Welch's t-test, T.TEST's type 3).
#[must_use]
pub fn welch(a: &[f64], b: &[f64]) -> Option<Apart> {
    let (x, y) = (variance(a) / a.len() as f64, variance(b) / b.len() as f64);
    let df = (x + y).powi(2) / (x * x / (a.len() as f64 - 1.0) + y * y / (b.len() as f64 - 1.0));
    apart(mean(a) - mean(b), (x + y).sqrt(), df)
}

/// Two separate groups with one spread between them (Student's t-test, T.TEST's type 2).
#[must_use]
pub fn pooled(a: &[f64], b: &[f64]) -> Option<Apart> {
    if a.is_empty() || b.is_empty() {
        return None;
    }
    let (n, m) = (a.len() as f64, b.len() as f64);
    let df = n + m - 2.0;
    apart(mean(a) - mean(b), ((squares(a) + squares(b)) / df * (1.0 / n + 1.0 / m)).sqrt(), df)
}

/// The same things measured twice (a paired t-test, T.TEST's type 1).
#[must_use]
pub fn paired(pairs: &[(f64, f64)]) -> Option<Apart> {
    let gaps: Vec<f64> = pairs.iter().map(|(a, b)| a - b).collect();
    apart(mean(&gaps), (variance(&gaps) / gaps.len() as f64).sqrt(), gaps.len() as f64 - 1.0)
}

/// Several groups' averages compared at once (one-way analysis of variance).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Several {
    pub between: f64,
    pub within: f64,
    pub df_between: f64,
    pub df_within: f64,
    pub f: f64,
    pub p: f64,
}

#[must_use]
pub fn several(groups: &[Vec<f64>]) -> Option<Several> {
    if groups.len() < 2 || groups.iter().any(Vec::is_empty) {
        return None;
    }
    let all: Vec<f64> = groups.iter().flatten().copied().collect();
    let middle = mean(&all);
    let between: f64 = groups.iter().map(|g| g.len() as f64 * (mean(g) - middle).powi(2)).sum();
    let within: f64 = groups.iter().map(|g| squares(g)).sum();
    let (df_between, df_within) = (groups.len() as f64 - 1.0, all.len() as f64 - groups.len() as f64);
    if df_within <= 0.0 || within <= 0.0 {
        return None;
    }
    let f = (between / df_between) / (within / df_within);
    Some(Several { between, within, df_between, df_within, f, p: f_above(f, df_between, df_within) })
}

/// How likely two groups' spreads are to be this different when they are the same (Excel's F.TEST).
#[must_use]
pub fn spreads(a: &[f64], b: &[f64]) -> Option<f64> {
    let (x, y) = (variance(a), variance(b));
    if !(x > 0.0 && y > 0.0) {
        return None;
    }
    let above = f_above(x / y, a.len() as f64 - 1.0, b.len() as f64 - 1.0);
    Some((2.0 * above.min(1.0 - above)).min(1.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(a: f64, b: f64) {
        assert!((a - b).abs() <= 1e-9 * b.abs().max(1e-3), "{a} is not {b}");
    }

    // The numbers to match are SciPy's, which agree with Excel's.
    const A: [f64; 6] = [24.0, 19.0, 31.0, 28.0, 22.0, 27.0];
    const B: [f64; 7] = [30.0, 35.0, 29.0, 38.0, 33.0, 41.0, 36.0];

    #[test]
    fn two_groups_compare_as_statisticians_have_it() {
        let w = welch(&A, &B).unwrap();
        near(w.t, -3.914_115_490_460_337);
        near(w.df, 10.629_292_585_404_08);
        near(w.p, 0.002_577_912_189_162_22);
        near(w.margin, 5.311_075_369_611_192);
        let s = pooled(&A, &B).unwrap();
        near(s.p, 0.002_392_324_034_353_195_6);
        near(s.margin, 5.280_378_050_036_314);
        let pairs: Vec<(f64, f64)> = A.iter().copied().zip(B).collect();
        let t = paired(&pairs).unwrap();
        near(t.t, -3.474_338_718_249_861);
        near(t.p, 0.017_766_372_069_114_75);
        near(t.margin, 6.782_201_949_076_517_5);
        near(spreads(&A, &B).unwrap(), 0.946_333_962_082_251_1);
    }

    #[test]
    fn several_groups_compare_at_once() {
        let s = several(&[A.to_vec(), B.to_vec(), vec![25.0, 30.0, 26.0, 33.0, 29.0]]).unwrap();
        near(s.f, 9.014_232_565_349_666);
        near(s.p, 0.002_685_477_405_805_164_6);
        assert_eq!((s.df_between, s.df_within), (2.0, 15.0));
    }

    #[test]
    fn too_few_numbers_or_all_the_same_compare_to_nothing() {
        assert!(welch(&[1.0], &[2.0, 3.0]).is_none() && welch(&[], &[]).is_none() && welch(&[2.0, 2.0], &[3.0, 3.0]).is_none());
        assert!(pooled(&[], &[1.0, 2.0]).is_none() && pooled(&[1.0], &[2.0]).is_none());
        assert!(paired(&[]).is_none() && paired(&[(1.0, 2.0)]).is_none() && paired(&[(1.0, 2.0), (2.0, 3.0)]).is_none());
        assert!(spreads(&[1.0, 1.0], &[1.0, 2.0]).is_none() && spreads(&[1.0], &[1.0, 2.0]).is_none());
        assert!(several(&[vec![1.0], vec![2.0]]).is_none() && several(&[vec![1.0, 2.0]]).is_none() && several(&[vec![1.0, 2.0], vec![]]).is_none());
    }

    #[test]
    fn the_distributions_hold_in_the_middle_and_far_out() {
        near(beta_inc(2.5, 0.5, 0.3), 0.018_927_124_071_945_658);
        near(beta_inc(50_000.0, 0.5, 0.9999), 0.001_565_019_762_173_496_6);
        near(beta_inv(0.05, 2.5, 0.5), 0.430_741_468_138_101_05);
        near(t_both(2.0, 10.0), 0.073_388_034_770_740_37);
        near(t_both(-40.0, 3.0), 3.438_068_078_915_850_6e-5);
        near(t_reach(0.05, 9.7), 2.237_515_123_700_105);
        near(f_above(3.2, 2.0, 15.0), 0.069_595_497_352_757_34);
        near(chi_above(3.84, 1.0), 0.050_043_521_248_705_19);
        assert!((chi_above(100.0, 3.0) / 1.554_159_431_389_602_6e-21 - 1.0).abs() < 1e-9);
        near(chi_above(2.0, 30.0), 0.999_999_999_999_7);
        near(chi_above(1050.0, 1000.0), 0.132_474_056_821_477_03);
        assert_eq!((t_both(0.0, 5.0), f_above(0.0, 1.0, 1.0), chi_above(0.0, 1.0)), (1.0, 1.0, 1.0));
    }
}
