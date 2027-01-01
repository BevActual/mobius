//! What a text is about: bge-small (MIT), the copy with its numbers in eight bits.
use crate::{Row, one_long};
use std::{path::Path, sync::Arc};
use tokenizers::Tokenizer;
use tract_onnx::prelude::*;

/// Of a longer text, the start is read.
const MOST: usize = 256;
/// What is put before a question, so it is matched with what answers it (the model's own words).
const ASKING: &str = "Represent this sentence for searching relevant passages: ";

pub(crate) type Plan = Arc<TypedSimplePlan>;

/// Opens a model file, with the names of what it takes; `given` is the shape of the one thing it takes, where that is always the same.
pub(crate) fn open(model: &Path, given: Option<TypedFact>) -> Result<(Plan, Vec<String>), String> {
    let why = |e: TractError| format!("the model could not be opened: {e}");
    let reads = tract_onnx::onnx();
    // With its size known, the sizes the file leaves open are worked out from it.
    let reads = if given.is_some() { reads.with_ignore_value_info(true).with_ignore_output_shapes(true) } else { reads };
    let mut model = reads.model_for_path(model).map_err(why)?;
    if let Some(given) = given { model.set_input_fact(0, given.into()).map_err(why)?; }
    let takes = model.input_outlets().map_err(why)?.iter().map(|o| model.node(o.node).name.clone()).collect();
    Ok((model.into_optimized().and_then(|m| m.into_runnable()).map_err(why)?, takes))
}

pub struct Words { plan: Plan, list: Tokenizer, takes: Vec<String> }

impl Words {
    /// Opens a model file and its list of words.
    pub fn open(model: &Path, list: &Path) -> Result<Words, String> {
        let (plan, takes) = open(model, None)?;
        let mut list = Tokenizer::from_file(list).map_err(|e| format!("the model’s words could not be read: {e}"))?;
        list.with_padding(None).with_truncation(Some(tokenizers::TruncationParams { max_length: MOST, ..Default::default() })).map_err(|e| e.to_string())?;
        Ok(Words { plan, list, takes })
    }

    pub fn of(&self, text: &str) -> Result<Row, String> {
        let read = self.list.encode(text, true).map_err(|e| e.to_string())?;
        let ids: Vec<i64> = read.get_ids().iter().map(|i| i64::from(*i)).collect();
        let n = ids.len();
        let given = self.takes.iter().map(|name| {
            let row = match name.as_str() { "input_ids" => ids.clone(), "attention_mask" => vec![1; n], _ => vec![0; n] };
            tract_ndarray::Array2::from_shape_vec((1, n), row).map(|a| Tensor::from(a).into()).map_err(|e| e.to_string())
        }).collect::<Result<TVec<TValue>, String>>()?;
        let out = self.plan.run(given).map_err(|e| format!("the model failed: {e}"))?;
        // The first word's row stands for the whole text.
        let all = out[0].to_plain_array_view::<f32>().map_err(|e| e.to_string())?;
        let wide = all.shape().last().copied().unwrap_or(0);
        Ok(one_long(all.iter().take(wide).copied().collect()))
    }

    /// The row of a question or a few words to find by.
    pub fn of_question(&self, text: &str) -> Result<Row, String> { self.of(&format!("{ASKING}{text}")) }
}
