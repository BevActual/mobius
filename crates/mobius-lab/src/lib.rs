//! Lab's engine (docs/design/lab.md). [`files`] opens a model's files, [`tables`] is the arithmetic, [`model`] runs the
//! model so that every layer can be seen and changed, [`words`] is its list of words, and [`look`] answers what Lab asks.
pub mod files;
pub mod look;
pub mod model;
mod tables;
pub mod words;

/// Something that went wrong, in words for the person.
pub type Said<T> = Result<T, String>;
