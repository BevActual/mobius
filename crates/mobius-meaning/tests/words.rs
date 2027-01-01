//! Reading words with a model from its two files, here a pretend one.
#![allow(clippy::unwrap_used)]
use mobius_meaning::{alike, sorter, words::Words};
use std::path::Path;

#[test]
fn words_about_the_same_lie_the_same_way_and_an_email_is_sorted_by_them() {
    let at = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/pretend-words");
    let words = Words::open(&at.join("onnx/model_quantized.onnx"), &at.join("tokenizer.json")).unwrap();
    let near = |a: &str, b: &str| alike(&words.of(a).unwrap(), &words.of_question(b).unwrap());
    assert!(near("The tenant may keep one cat.", "can I have a pet") > 0.99);
    assert!(near("The boiler was mended.", "can I have a pet") < 0.01);
    let long = "cat ".repeat(3000);
    assert!(near(&long, "a dog") > 0.99, "the start of a long text is read");
    assert_eq!(sorter::sort(&words.of("Subject: Tuesday\n\nWho drives?").unwrap()), Some(("reply", true)));
    assert_eq!(sorter::sort(&words.of("Signals: bulk mail\n\nWhat do you think?").unwrap()), Some(("archive", true)));
    assert!(!sorter::sort(&words.of("The photos are in the folder.").unwrap()).unwrap().1);
    assert!(Words::open(&at.join("tokenizer.json"), &at.join("tokenizer.json")).is_err());
}
