//! What a photo shows, in the same numbers as words about it: CLIP ViT-B/32 (MIT), the copies with their numbers in eight bits.
use crate::{Row, one_long, words::{Plan, open}};
use std::path::Path;
use tokenizers::Tokenizer;
use tract_onnx::prelude::*;

/// A photo is read at this many dots a side, its middle square.
const SIDE: usize = 224;
/// The most words of a question that are read.
const MOST: usize = 77;
const MEAN: [f32; 3] = [0.481_454_66, 0.457_827_5, 0.408_210_73];
const SPREAD: [f32; 3] = [0.268_629_54, 0.261_302_58, 0.275_777_11];

/// The half that reads photos.
pub struct Look { plan: Plan }
/// The half that reads what is asked for.
pub struct Asked { plan: Plan, list: Tokenizer }

impl Look {
    pub fn open(model: &Path) -> Result<Look, String> { Ok(Look { plan: open(model, Some(f32::fact([1, 3, SIDE, SIDE])))?.0 }) }

    /// The row of a picture: three bytes a dot, row by row.
    pub fn of(&self, rgb: &[u8], wide: usize, high: usize) -> Result<Row, String> {
        if wide == 0 || high == 0 || rgb.len() < wide * high * 3 { return Err("there is no picture to read".into()) }
        let square = middle(rgb, wide, high);
        let dots = tract_ndarray::Array4::from_shape_fn((1, 3, SIDE, SIDE), |(_, c, y, x)| (square[(y * SIDE + x) * 3 + c] / 255.0 - MEAN[c]) / SPREAD[c]);
        first(&self.plan, tvec![Tensor::from(dots).into()])
    }
}

impl Asked {
    pub fn open(model: &Path, list: &Path) -> Result<Asked, String> {
        let mut list = Tokenizer::from_file(list).map_err(|e| format!("the model’s words could not be read: {e}"))?;
        list.with_padding(None).with_truncation(Some(tokenizers::TruncationParams { max_length: MOST, ..Default::default() })).map_err(|e| e.to_string())?;
        Ok(Asked { plan: open(model, Some(i64::fact([1, MOST])))?.0, list })
    }

    /// The row of the words a photo is looked for by.
    pub fn of(&self, text: &str) -> Result<Row, String> {
        let read = self.list.encode(format!("a photo of {}", text.trim()), true).map_err(|e| e.to_string())?;
        // What follows the word that ends it is not looked at, so the rest is filled with that.
        let mut ids: Vec<i64> = read.get_ids().iter().map(|i| i64::from(*i)).collect();
        let end = ids.last().copied().ok_or("there is nothing to look for")?;
        ids.resize(MOST, end);
        let ids = tract_ndarray::Array2::from_shape_vec((1, MOST), ids).map_err(|e| e.to_string())?;
        first(&self.plan, tvec![Tensor::from(ids).into()])
    }
}

fn first(plan: &Plan, given: TVec<TValue>) -> Result<Row, String> {
    let out = plan.run(given).map_err(|e| format!("the model failed: {e}"))?;
    Ok(one_long(out[0].to_plain_array_view::<f32>().map_err(|e| e.to_string())?.iter().copied().collect()))
}

/// The middle square of a picture at the size the model reads, each dot the mean of what it covers.
fn middle(rgb: &[u8], wide: usize, high: usize) -> Vec<f32> {
    let side = wide.min(high);
    let (left, top) = ((wide - side) / 2, (high - side) / 2);
    let span = |i: usize| { let from = i * side / SIDE; (from, ((i + 1) * side).div_ceil(SIDE).clamp(from + 1, side)) };
    let mut out = vec![0.0; SIDE * SIDE * 3];
    for y in 0..SIDE {
        let (y0, y1) = span(y);
        for x in 0..SIDE {
            let (x0, x1) = span(x);
            for c in 0..3 {
                let sum: u32 = (y0..y1).flat_map(|v| (x0..x1).map(move |u| (v, u))).map(|(v, u)| u32::from(rgb[((top + v) * wide + left + u) * 3 + c])).sum();
                out[(y * SIDE + x) * 3 + c] = sum as f32 / ((y1 - y0) * (x1 - x0)) as f32;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_middle_square_is_read_at_the_size_the_model_wants() {
        // Twice as wide as high: red at both ends, blue in the middle.
        let (wide, high) = (896, 448);
        let rgb: Vec<u8> = (0..high).flat_map(|_| (0..wide).flat_map(|x| if (224..672).contains(&x) { [0, 0, 200] } else { [200, 0, 0] })).collect();
        let got = middle(&rgb, wide, high);
        assert!(got.chunks(3).all(|d| d == [0.0, 0.0, 200.0]));
        assert_eq!(middle(&[7, 8, 9], 1, 1)[..3], [7.0, 8.0, 9.0], "a tiny picture is spread out");
    }
}
