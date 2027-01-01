//! Opens a model as it is published: `config.json` (its sizes), `model.safetensors` (its numbers) and `tokenizer.json`.
//! One table is read at a time, so opening a model never takes twice its size. Nothing is ever written.
use crate::Said;
use serde::Deserialize;
use std::{collections::BTreeMap, fs::File, io::{Read, Seek, SeekFrom}, path::Path};

#[derive(Debug, Clone, Deserialize)]
pub struct Sizes {
    pub model_type: String,
    pub num_hidden_layers: usize,
    pub num_attention_heads: usize,
    pub num_key_value_heads: usize,
    pub hidden_size: usize,
    pub intermediate_size: usize,
    pub vocab_size: usize,
    #[serde(default)]
    pub head_dim: Option<usize>,
    pub rms_norm_eps: f64,
    pub rope_theta: f64,
    #[serde(default)]
    pub tie_word_embeddings: bool,
}
impl Sizes {
    /// What one head works with.
    pub fn head(&self) -> usize {
        self.head_dim.unwrap_or(self.hidden_size / self.num_attention_heads.max(1))
    }
    pub fn read(folder: &Path) -> Said<Sizes> {
        let text = std::fs::read_to_string(folder.join("config.json")).map_err(|e| format!("This model’s files could not be read: {e}"))?;
        let sizes: Sizes = serde_json::from_str(&text).map_err(|_| "Lab can’t look into this kind of model yet.".to_owned())?;
        let fits = sizes.num_attention_heads > 0 && sizes.num_key_value_heads > 0 && sizes.num_attention_heads % sizes.num_key_value_heads == 0 && sizes.num_hidden_layers > 0 && sizes.head() % 2 == 0 && sizes.head() > 0;
        if sizes.model_type != "qwen3" || !fits {
            return Err("Lab can’t look into this kind of model yet.".into());
        }
        Ok(sizes)
    }
}

/// Where a table of numbers is in the file.
#[derive(Debug, Deserialize)]
struct Entry {
    dtype: String,
    shape: Vec<usize>,
    data_offsets: (u64, u64),
}

/// The format (huggingface.co/docs/safetensors): the header's length in eight bytes, the header as JSON, the numbers.
pub struct Weights {
    file: File,
    start: u64,
    entries: BTreeMap<String, Entry>,
}

const DAMAGED: &str = "This model’s file is damaged. Remove it and get it again.";
/// A header is a few hundred KB at most; a larger one is not a model's.
const HEADER_MOST: u64 = 64 << 20;

impl Weights {
    pub fn open(path: &Path) -> Said<Weights> {
        let mut file = File::open(path).map_err(|e| format!("This model’s file could not be opened: {e}"))?;
        let whole = file.metadata().map_err(|_| DAMAGED)?.len();
        let mut eight = [0u8; 8];
        file.read_exact(&mut eight).map_err(|_| DAMAGED)?;
        let length = u64::from_le_bytes(eight);
        if length > HEADER_MOST || length + 8 > whole {
            return Err(DAMAGED.into());
        }
        let mut header = vec![0u8; length as usize];
        file.read_exact(&mut header).map_err(|_| DAMAGED)?;
        let mut all: BTreeMap<String, serde_json::Value> = serde_json::from_slice(&header).map_err(|_| DAMAGED)?;
        all.remove("__metadata__");
        let start = length + 8;
        let mut entries = BTreeMap::new();
        for (name, value) in all {
            let entry: Entry = serde_json::from_value(value).map_err(|_| DAMAGED)?;
            let (from, to) = entry.data_offsets;
            if from > to || to > whole - start {
                return Err(DAMAGED.into());
            }
            entries.insert(name, entry);
        }
        Ok(Weights { file, start, entries })
    }

    /// How many numbers the model is made of.
    pub fn count(&self) -> u64 {
        self.entries.values().map(|e| e.shape.iter().map(|n| *n as u64).product::<u64>()).sum()
    }

    pub fn read(&mut self, name: &str, shape: &[usize]) -> Said<Vec<f32>> {
        let entry = self.entries.get(name).ok_or("This model is missing a part that Lab needs.")?;
        if entry.shape != shape {
            return Err("This model’s parts don’t fit together.".into());
        }
        let wide = match entry.dtype.as_str() { "BF16" | "F16" => 2, "F32" => 4, _ => return Err("Lab can’t read how this model’s numbers are kept.".into()) };
        let (from, to) = entry.data_offsets;
        if (to - from) as usize != shape.iter().product::<usize>() * wide {
            return Err(DAMAGED.into());
        }
        let mut bytes = vec![0u8; (to - from) as usize];
        self.file.seek(SeekFrom::Start(self.start + from)).and_then(|_| self.file.read_exact(&mut bytes)).map_err(|_| DAMAGED)?;
        let pairs = || bytes.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]]));
        Ok(match entry.dtype.as_str() {
            "BF16" => pairs().map(|n| f32::from_bits(u32::from(n) << 16)).collect(),
            "F16" => pairs().map(half).collect(),
            _ => bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect(),
        })
    }
}

/// A 16-bit number as a 32-bit one.
fn half(n: u16) -> f32 {
    let (sign, power, rest) = (if n >> 15 == 1 { -1.0 } else { 1.0 }, i32::from(n >> 10 & 31), f32::from(n & 1023));
    sign * match power {
        0 => rest * 2f32.powi(-24),
        31 if rest == 0.0 => f32::INFINITY,
        31 => f32::NAN,
        _ => (1.0 + rest / 1024.0) * 2f32.powi(power - 15),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn sixteen_bit_numbers_are_read_as_they_are() {
        for (bits, number) in [(0x3c00, 1.0), (0xc000, -2.0), (0x3555, 0.333_251_95), (0x0001, 5.960_464_5e-8), (0x0000, 0.0), (0x7bff, 65504.0)] {
            assert_eq!(half(bits), number, "{bits:x}");
        }
        assert!(half(0x7c00).is_infinite() && half(0x7e00).is_nan());
    }

    #[test]
    fn a_damaged_file_says_so() {
        let at = std::env::temp_dir().join(format!("mobius-lab-damaged-{}", std::process::id()));
        for bytes in [&b"short"[..], &[255; 32], &[2, 0, 0, 0, 0, 0, 0, 0, b'{', b'!']] {
            std::fs::write(&at, bytes).unwrap();
            assert_eq!(Weights::open(&at).err().as_deref(), Some(DAMAGED));
        }
        let header = br#"{"a":{"dtype":"F32","shape":[4],"data_offsets":[0,16]}}"#;
        let mut short = (header.len() as u64).to_le_bytes().to_vec();
        short.extend_from_slice(header);
        short.extend_from_slice(&[0; 8]);
        std::fs::write(&at, short).unwrap();
        assert_eq!(Weights::open(&at).err().as_deref(), Some(DAMAGED));
        let _ = std::fs::remove_file(&at);
    }
}
