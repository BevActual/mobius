//! A very small made-up model of the same kind, written as a published one is: six words, two layers, random numbers.
use std::{collections::BTreeMap, path::PathBuf};

pub const WIDE: usize = 8;
pub const HEADS: usize = 4;
pub const PAIRS: usize = 2;
pub const HEAD: usize = 4;
pub const MID: usize = 12;
pub const LAYERS: usize = 2;
pub const WORDS: [&str; 6] = ["the", "capital", "of", "France", "Italy", "is"];

pub type Tables = BTreeMap<String, (Vec<usize>, Vec<f32>)>;

/// Writes it, and gives its numbers too.
pub fn tiny(name: &str) -> (PathBuf, Tables) {
    let folder = std::env::temp_dir().join(format!("mobius-lab-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let mut seed = 7u64;
    let mut random = |shape: &[usize], around: f32| -> (Vec<usize>, Vec<f32>) {
        let numbers = (0..shape.iter().product::<usize>()).map(|_| { seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407); around + ((seed >> 40) as f32 / 16_777_216.0 - 0.5) * 1.6 }).collect();
        (shape.to_vec(), numbers)
    };
    let mut all = Tables::new();
    all.insert("model.embed_tokens.weight".into(), random(&[WORDS.len(), WIDE], 0.0));
    all.insert("model.norm.weight".into(), random(&[WIDE], 1.0));
    for i in 0..LAYERS {
        for (part, shape, around) in [
            ("self_attn.q_proj", vec![HEADS * HEAD, WIDE], 0.0), ("self_attn.k_proj", vec![PAIRS * HEAD, WIDE], 0.0), ("self_attn.v_proj", vec![PAIRS * HEAD, WIDE], 0.0), ("self_attn.o_proj", vec![WIDE, HEADS * HEAD], 0.0),
            ("self_attn.q_norm", vec![HEAD], 1.0), ("self_attn.k_norm", vec![HEAD], 1.0), ("input_layernorm", vec![WIDE], 1.0), ("post_attention_layernorm", vec![WIDE], 1.0),
            ("mlp.gate_proj", vec![MID, WIDE], 0.0), ("mlp.up_proj", vec![MID, WIDE], 0.0), ("mlp.down_proj", vec![WIDE, MID], 0.0),
        ] {
            all.insert(format!("model.layers.{i}.{part}.weight"), random(&shape, around));
        }
    }
    let (mut header, mut bytes) = (serde_json::Map::new(), Vec::new());
    for (name, (shape, numbers)) in &all {
        let from = bytes.len();
        numbers.iter().for_each(|n| bytes.extend_from_slice(&n.to_le_bytes()));
        header.insert(name.clone(), serde_json::json!({ "dtype": "F32", "shape": shape, "data_offsets": [from, bytes.len()] }));
    }
    let header = serde_json::to_vec(&header).unwrap();
    let mut file = (header.len() as u64).to_le_bytes().to_vec();
    file.extend_from_slice(&header);
    file.extend_from_slice(&bytes);
    std::fs::write(folder.join("model.safetensors"), file).unwrap();
    std::fs::write(folder.join("config.json"), serde_json::json!({
        "model_type": "qwen3", "num_hidden_layers": LAYERS, "num_attention_heads": HEADS, "num_key_value_heads": PAIRS, "hidden_size": WIDE, "intermediate_size": MID,
        "vocab_size": WORDS.len(), "head_dim": HEAD, "rms_norm_eps": 1e-6, "rope_theta": 10000.0, "tie_word_embeddings": true,
    }).to_string()).unwrap();
    let list: serde_json::Map<String, serde_json::Value> = WORDS.iter().enumerate().map(|(i, w)| (format!("Ġ{w}"), i.into())).collect();
    std::fs::write(folder.join("tokenizer.json"), serde_json::json!({
        "version": "1.0", "truncation": null, "padding": null, "added_tokens": [], "normalizer": null, "pre_tokenizer": { "type": "ByteLevel", "add_prefix_space": true, "trim_offsets": false, "use_regex": true }, "post_processor": null,
        "decoder": { "type": "ByteLevel", "add_prefix_space": true, "trim_offsets": false, "use_regex": true },
        "model": { "type": "WordLevel", "vocab": list, "unk_token": "Ġthe" },
    }).to_string()).unwrap();
    (folder, all)
}
