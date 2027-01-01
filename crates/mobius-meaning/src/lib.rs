//! What a text or a picture is about, as a row of numbers: two that mean the same have rows that point the same way.
pub mod photos;
pub mod sorter;
pub mod words;

/// A row of numbers, one long: how alike two are is their dot product.
pub type Row = Vec<f32>;

/// The row at length one.
fn one_long(mut row: Row) -> Row {
    let long = row.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-9);
    row.iter_mut().for_each(|x| *x /= long);
    row
}

/// How alike two rows are, from -1 to 1.
#[must_use]
pub fn alike(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}
