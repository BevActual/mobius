//! The engine on a very small made-up model, against the same sums written out one number at a time.
#![allow(clippy::unwrap_used)]
mod common;

use common::*;
use mobius_lab::look::Look;
use serde_json::{Value, json};

const SENTENCE: &str = "the capital of France is";

/// The whole model again, as plainly as it can be said: what each layer hands on, for every word.
fn plainly(all: &Tables, ids: &[usize], heads_off: &[(usize, usize)], number: Option<(usize, usize, usize, f64)>) -> Vec<Vec<Vec<f64>>> {
    let at = |name: &str, r: usize, c: usize| { let (shape, n) = &all[name]; f64::from(n[r * shape[1] + c]) };
    let even = |x: &[f64], name: &str| { let size = (x.iter().map(|v| v * v).sum::<f64>() / x.len() as f64 + 1e-6).sqrt(); x.iter().enumerate().map(|(i, v)| v / size * f64::from(all[name].1[i])).collect::<Vec<_>>() };
    let by = |name: &str, x: &[f64]| (0..all[name].0[0]).map(|r| (0..x.len()).map(|c| at(name, r, c) * x[c]).sum()).collect::<Vec<f64>>();
    let turn = |x: &[f64], place: usize| (0..HEAD).map(|i| { let a = place as f64 / 10000f64.powf((i % (HEAD / 2)) as f64 / (HEAD / 2) as f64); let other = if i < HEAD / 2 { -x[i + HEAD / 2] } else { x[i - HEAD / 2] }; x[i] * a.cos() + other * a.sin() }).collect::<Vec<_>>();
    let mut held: Vec<Vec<f64>> = ids.iter().map(|id| (0..WIDE).map(|c| at("model.embed_tokens.weight", *id, c)).collect()).collect();
    let mut out = vec![held.clone()];
    for l in 0..LAYERS {
        let p = |part: &str| format!("model.layers.{l}.{part}.weight");
        let h: Vec<Vec<f64>> = held.iter().map(|x| even(x, &p("input_layernorm"))).collect();
        let q: Vec<Vec<f64>> = h.iter().map(|x| { let mut q = by(&p("self_attn.q_proj"), x); if let Some((_, row, column, to)) = number.filter(|n| n.0 == l) { q[row] += (to - at(&p("self_attn.q_proj"), row, column)) * x[column]; } q }).collect();
        let (k, v): (Vec<_>, Vec<_>) = h.iter().map(|x| (by(&p("self_attn.k_proj"), x), by(&p("self_attn.v_proj"), x))).unzip();
        for (i, x) in held.iter_mut().enumerate() {
            let mut brought = vec![];
            for head in 0..HEADS {
                let pair = head / (HEADS / PAIRS);
                let qi = turn(&even(&q[i][head * HEAD..][..HEAD], &p("self_attn.q_norm")), i);
                let scores: Vec<f64> = (0..=i).map(|j| turn(&even(&k[j][pair * HEAD..][..HEAD], &p("self_attn.k_norm")), j).iter().zip(&qi).map(|(a, b)| a * b).sum::<f64>() / (HEAD as f64).sqrt()).map(f64::exp).collect();
                let sum: f64 = scores.iter().sum();
                let on = if heads_off.contains(&(l, head)) { 0.0 } else { 1.0 };
                brought.extend((0..HEAD).map(|n| on * (0..=i).map(|j| scores[j] / sum * v[j][pair * HEAD + n]).sum::<f64>()));
            }
            let mixed = by(&p("self_attn.o_proj"), &brought);
            x.iter_mut().zip(mixed).for_each(|(a, b)| *a += b);
            let h = even(x, &p("post_attention_layernorm"));
            let gate: Vec<f64> = by(&p("mlp.gate_proj"), &h).iter().zip(by(&p("mlp.up_proj"), &h)).map(|(g, u)| g / (1.0 + (-g).exp()) * u).collect();
            let down = by(&p("mlp.down_proj"), &gate);
            x.iter_mut().zip(down).for_each(|(a, b)| *a += b);
        }
        out.push(held.clone());
    }
    out
}
fn chances(all: &Tables, held: &[f64]) -> Vec<f64> {
    let size = (held.iter().map(|v| v * v).sum::<f64>() / WIDE as f64 + 1e-6).sqrt();
    let scores: Vec<f64> = (0..WORDS.len()).map(|w| (0..WIDE).map(|c| f64::from(all["model.embed_tokens.weight"].1[w * WIDE + c]) * held[c] / size * f64::from(all["model.norm.weight"].1[c])).sum::<f64>().exp()).collect();
    let sum: f64 = scores.iter().sum();
    scores.iter().map(|s| s / sum).collect()
}
fn ids(text: &str) -> Vec<usize> { text.split(' ').map(|w| WORDS.iter().position(|x| *x == w).unwrap()).collect() }

fn ask(look: &mut Look, question: &Value) -> Value {
    let got = look.answer(&question.to_string());
    assert_eq!(got["ok"], true, "{question}: {got}");
    got
}
/// The list of likely words says what was worked out plainly.
fn same(got: &Value, plain: &[f64]) {
    let list = got.as_array().unwrap();
    assert_eq!(list.len(), WORDS.len());
    for one in list {
        let word = WORDS.iter().position(|w| one[0].as_str().unwrap().trim() == *w).unwrap();
        assert!((one[1].as_f64().unwrap() - plain[word]).abs() < 1e-4, "{one}: {}", plain[word]);
    }
    assert!(list.windows(2).all(|w| w[0][1].as_f64() >= w[1][1].as_f64()));
}

#[test]
fn it_says_what_the_sums_written_out_say() {
    let (folder, all) = tiny("says");
    let mut look = Look::default();
    let about = ask(&mut look, &json!({ "ask": "open", "folder": folder }));
    assert_eq!((&about["layers"], &about["heads"], &about["words"], &about["rows"], &about["columns"]), (&json!(2), &json!(4), &json!(6), &json!(4), &json!(8)));
    assert_eq!(about["numbers"], all.values().map(|t| t.1.len()).sum::<usize>());
    let plain = plainly(&all, &ids(SENTENCE), &[], None);
    let got = ask(&mut look, &json!({ "ask": "see", "text": SENTENCE, "whole": true }));
    same(&got["next"], &chances(&all, &plain[LAYERS][4]));
    for (layer, row) in got["layers"].as_array().unwrap().iter().enumerate() {
        for (piece, one) in row.as_array().unwrap().iter().enumerate() {
            let most = chances(&all, &plain[layer + 1][piece]).into_iter().fold(0.0, f64::max);
            assert!((one[1].as_f64().unwrap() - most).abs() < 1e-4);
        }
    }
    let alone = ask(&mut look, &json!({ "ask": "see", "text": SENTENCE }));
    assert_eq!((alone["layers"][0][0][0].clone(), &alone["next"]), (got["layers"][0][4][0].clone(), &got["next"]));
    let _ = std::fs::remove_dir_all(folder);
}

#[test]
fn changes_do_what_they_say_and_leave_the_model_as_it_was() {
    let (folder, all) = tiny("changes");
    let before = std::fs::read(folder.join("model.safetensors")).unwrap();
    let mut look = Look::default();
    ask(&mut look, &json!({ "ask": "open", "folder": folder }));
    let plain = ask(&mut look, &json!({ "ask": "see", "text": SENTENCE }));

    // A head that brings nothing, and one number changed.
    let off = ask(&mut look, &json!({ "ask": "see", "text": SENTENCE, "changes": [{ "kind": "headOff", "layer": 2, "head": 3 }] }));
    same(&off["next"], &chances(&all, &plainly(&all, &ids(SENTENCE), &[(1, 2)], None)[LAYERS][4]));
    assert_eq!(off["before"], plain["next"]);
    let number = ask(&mut look, &json!({ "ask": "see", "text": SENTENCE, "changes": [{ "kind": "number", "layer": 1, "head": 2, "row": 3, "column": 5, "to": 2.5 }] }));
    same(&number["next"], &chances(&all, &plainly(&all, &ids(SENTENCE), &[], Some((0, 4 + 2, 4, 2.5)))[LAYERS][4]));

    // All the way toward another word, at the last word and the last layer, is what the other sentence says.
    let other = ask(&mut look, &json!({ "ask": "see", "text": "the capital of France Italy" }));
    let nudged = ask(&mut look, &json!({ "ask": "see", "text": SENTENCE, "changes": [{ "kind": "nudge", "layer": 2, "word": 4, "toward": "Italy", "by": 1.0 }] }));
    for one in nudged["next"].as_array().unwrap() {
        let there = other["next"].as_array().unwrap().iter().find(|x| x[0] == one[0]).unwrap();
        assert!((one[1].as_f64().unwrap() - there[1].as_f64().unwrap()).abs() < 1e-5);
    }
    let none = ask(&mut look, &json!({ "ask": "see", "text": SENTENCE, "changes": [{ "kind": "nudge", "layer": 1, "word": 3, "toward": "Italy", "by": 0.0 }] }));
    assert_eq!(none["next"][0][0], plain["next"][0][0]);

    assert_eq!(ask(&mut look, &json!({ "ask": "see", "text": SENTENCE }))["next"], plain["next"]);
    assert_eq!(std::fs::read(folder.join("model.safetensors")).unwrap(), before);
    let _ = std::fs::remove_dir_all(folder);
}

#[test]
fn where_heads_look_which_layers_matter_and_single_numbers() {
    let (folder, all) = tiny("inside");
    let mut look = Look::default();
    ask(&mut look, &json!({ "ask": "open", "folder": folder }));
    let got = ask(&mut look, &json!({ "ask": "heads", "text": SENTENCE, "layer": 1 }));
    let heads = got["heads"].as_array().unwrap();
    assert_eq!(heads.len(), HEADS);
    for row in heads.iter().flat_map(|h| h.as_array().unwrap()).enumerate() {
        let n: Vec<f64> = row.1.as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect();
        assert!((n.iter().sum::<f64>() - 1.0).abs() < 1e-5 && n[row.0 % 5 + 1..].iter().all(|v| *v == 0.0));
    }
    let plain = ask(&mut look, &json!({ "ask": "see", "text": SENTENCE }));
    let matter = ask(&mut look, &json!({ "ask": "matter", "text": SENTENCE }));
    assert_eq!((&matter["word"], matter["without"].as_array().unwrap().len()), (&plain["next"][0][0], LAYERS));
    // Without the last layer it says what the one before held.
    let word = WORDS.iter().position(|w| matter["word"].as_str().unwrap().trim() == *w).unwrap();
    let held = plainly(&all, &ids(SENTENCE), &[], None);
    assert!((matter["without"][1].as_f64().unwrap() - chances(&all, &held[1][4])[word]).abs() < 1e-4);

    let corner = ask(&mut look, &json!({ "ask": "numbers", "layer": 2, "head": 3, "row": 2, "rows": 2, "column": 4, "columns": 3 }));
    assert_eq!(corner["values"][1][2].as_f64().unwrap() as f32, all["model.layers.1.self_attn.q_proj.weight"].1[(8 + 2) * WIDE + 5]);
    let _ = std::fs::remove_dir_all(folder);
}

#[test]
fn what_cannot_be_done_is_said_in_words() {
    let (folder, _) = tiny("words");
    let mut look = Look::default();
    let says = |look: &mut Look, q: Value| { let got = look.answer(&q.to_string()); assert_eq!(got["ok"], false, "{q}"); got["message"].as_str().unwrap().to_owned() };
    assert_eq!(says(&mut look, json!({ "ask": "see", "text": "the" })), "No model is open.");
    ask(&mut look, &json!({ "ask": "open", "folder": folder }));
    assert_eq!(says(&mut look, json!({ "ask": "see", "text": " " })), "Write a sentence for it to finish.");
    assert!(says(&mut look, json!({ "ask": "see", "text": "the ".repeat(40) })).contains("too long"));
    assert!(says(&mut look, json!({ "ask": "heads", "text": "the", "layer": 9 })).contains("no layer 9"));
    assert!(says(&mut look, json!({ "ask": "see", "text": "the", "changes": [{ "kind": "nudge", "layer": 1, "word": 5, "toward": "of", "by": 1 }] })).contains("no longer in the sentence"));
    assert!(says(&mut look, json!({ "ask": "numbers", "layer": 1, "head": 1, "row": 0, "rows": 4, "column": 1, "columns": 4 })).contains("outside"));
    std::fs::write(folder.join("config.json"), r#"{"model_type":"gemma3"}"#).unwrap();
    assert!(says(&mut Look::default(), json!({ "ask": "open", "folder": folder })).contains("this kind of model"));
    let _ = std::fs::remove_dir_all(folder);
}
