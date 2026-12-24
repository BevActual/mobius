//! Letters made of straight strokes, as they are printed on a board: each on a grid 4 wide and 6 high, its strokes
//! as pairs of digits (x, y down).
fn strokes(c: char) -> &'static str {
    match c.to_ascii_uppercase() {
        'A' => "0602204246 0444", 'B' => "06003041423303 3344453606", 'C' => "4130100105163645", 'D' => "06002042442606", 'E' => "40000646 0333", 'F' => "400006 0333",
        'G' => "41301001051636454323", 'H' => "0006 4046 0343", 'I' => "2026 1030 1636", 'J' => "4045361605", 'K' => "0006 400346", 'L' => "000646", 'M' => "0600234046", 'N' => "06004640",
        'O' => "100105163645413010", 'P' => "06003041423303", 'Q' => "100105163645413010 2446", 'R' => "06003041423303 2346", 'S' => "413010010213334445361605", 'T' => "0040 2026",
        'U' => "000516364540", 'V' => "002640", 'W' => "0016233640", 'X' => "0046 4006", 'Y' => "002340 2326", 'Z' => "00400646",
        '0' => "100105163645413010 1432", '1' => "112026 1636", '2' => "011030414206 0646", '3' => "01103041423344453616 1605 1333", '4' => "36300444", '5' => "400003334445361605",
        '6' => "413010010516364544333303", '7' => "004016", '8' => "100102133342413010 13040516364544 4433", '9' => "431302011030414536 361605",
        '+' => "2125 0343", '-' | '−' | '–' => "0343", '.' => "2526", '/' => "0640", '_' => "0646", ':' => "2223 2526", '(' => "30212536", ')' => "10212516", '#' => "1016 3036 0242 0444", '&' => "46112031130405163644",
        'Ω' => "0616140210304234 3646", 'µ' | 'μ' => "0106 05163645 4146", _ => "",
    }
}
/// How wide words come out at this height.
#[must_use]
pub fn width(words: &str, high: f64) -> f64 { ((words.chars().count() as f64) * 5.5 - 1.5).max(0.0) * high / 6.0 }
/// The words' strokes round their middle.
#[must_use]
pub fn write(words: &str, high: f64, [x, y]: [f64; 2]) -> Vec<Vec<[f64; 2]>> {
    let k = high / 6.0;
    let left = x - width(words, high) / 2.0;
    words.chars().enumerate().flat_map(|(i, c)| strokes(c).split(' ').filter(|s| !s.is_empty()).map(move |s| {
        let d: Vec<f64> = s.bytes().map(|b| f64::from(b - b'0')).collect();
        d.chunks(2).map(|p| [left + (i as f64 * 5.5 + p[0]) * k, y + (p[1] - 3.0) * k]).collect::<Vec<_>>()
    }).collect::<Vec<_>>()).collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_letter_stays_in_its_box() {
        for c in ('A'..='Z').chain('0'..='9').chain("+-./_:()#&Ωµ".chars()) {
            let lines = super::write(&c.to_string(), 6.0, [2.0, 3.0]);
            assert!(!lines.is_empty(), "{c}");
            assert!(lines.iter().all(|l| l.len() > 1) && lines.iter().flatten().all(|p| (-1e-9..=4.0 + 1e-9).contains(&p[0]) && (-1e-9..=6.0 + 1e-9).contains(&p[1])), "{c}: {lines:?}");
        }
        assert!((super::width("R1", 1.2) - 1.9).abs() < 1e-9);
    }
}
