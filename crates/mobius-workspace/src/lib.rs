//! `mobius-workspace`: Mobius works on real files in real folders. Before an agent changes anything, the folder is
//! snapshotted into a shadow git store kept outside it, so any change can be rolled back and the folder's own git
//! history (if it has one) is never touched. Modelled on Hermes's checkpoint manager.
#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used, clippy::panic))]
pub mod batch;
pub mod cad;
pub mod cad_gear;
pub mod cad_mill;
pub mod calendar;
pub mod checkpoints;
pub mod comments;
pub mod contacts;
pub mod design;
pub mod docx;
pub mod docx_math;
pub mod docx_picture;
pub mod code;
pub mod code_links;
pub mod files;
pub mod facts;
pub mod follow;
pub mod formula;
pub mod letters;
pub mod look;
pub mod index;
pub mod notes;
pub mod paint;
pub mod paint_tools;
pub mod pptx;
pub mod pptx_chart;
pub mod photos;
pub mod raw;
pub mod recordings;
pub mod reading;
pub mod said_days;
pub mod sheet_check;
pub mod falls;
pub mod solids;
pub mod similar;
pub mod sheets;
pub mod when;
pub mod workbook;
pub mod skills;
pub mod tasks;
pub mod tasks_ical;
pub mod video;
pub mod webm;
pub mod xlsx;
mod xlsx_in;
