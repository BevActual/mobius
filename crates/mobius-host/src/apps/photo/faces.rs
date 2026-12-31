//! Photo's People: finding faces in a picture on this computer, with OpenCV Zoo's YuNet model built in (MIT, see
//! `models/yunet/LICENSE`). The window sends the picture as RGB bytes no bigger than 640 on its long side; the model
//! looks at it padded to 640 × 640, and each face comes back as a box on the picture, from 0 to 1 each way.
use std::sync::OnceLock;

use tract_onnx::prelude::*;

static MODEL: &[u8] = include_bytes!("../../../models/yunet/face_detection_yunet_2023mar.onnx");
/// The model's square input, in pixels.
pub const SIDE: usize = 640;
/// How sure the model must be (0 to 1). OpenCV's own default is 0.9; a little lower finds faces turned away.
const SURE: f32 = 0.75;
/// Boxes overlapping more than this (intersection over union) are the same face.
const SAME: f32 = 0.3;
/// The most faces kept from one picture.
pub const MAX_FACES: usize = 100;

/// A face found: its box on the picture (left, top, width, height, each 0 to 1) and how sure the model is.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Face {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub score: f32,
}

type Plan = std::sync::Arc<TypedSimplePlan>;
/// For strides 8, 16 and 32: where the score, objectness and box outputs are among the model's outputs.
type Outputs = [[usize; 3]; 3];

/// The model, read once, and the positions of its score, objectness and box outputs for strides 8, 16 and 32.
fn model() -> Result<&'static (Plan, Outputs), String> {
    static MADE: OnceLock<Result<(Plan, Outputs), String>> = OnceLock::new();
    MADE.get_or_init(|| {
        let model = tract_onnx::onnx().model_for_read(&mut std::io::Cursor::new(MODEL)).map_err(|e| format!("the face model could not be read: {e}"))?;
        let outlets = model.output_outlets().map_err(|e| e.to_string())?.to_vec();
        let named = |want: &str| outlets.iter().position(|o| model.node(o.node).name == want || model.outlet_label(*o) == Some(want)).ok_or(format!("the face model has no {want} output"));
        let mut at: Outputs = [[0; 3]; 3];
        for (i, stride) in [8, 16, 32].iter().enumerate() {
            at[i] = [named(&format!("cls_{stride}"))?, named(&format!("obj_{stride}"))?, named(&format!("bbox_{stride}"))?];
        }
        let plan = model
            .with_input_fact(0, f32::fact([1, 3, SIDE, SIDE]).into())
            .and_then(|m| m.into_optimized())
            .and_then(|m| m.into_runnable())
            .map_err(|e| format!("the face model could not be made ready: {e}"))?;
        Ok((plan, at))
    })
    .as_ref()
    .map_err(Clone::clone)
}

/// The faces in an RGB picture (`width` × `height`, each at most 640), surest first.
pub fn find(rgb: &[u8], width: usize, height: usize) -> Result<Vec<Face>, String> {
    if width == 0 || height == 0 || width > SIDE || height > SIDE {
        return Err(format!("the picture must be 1 to {SIDE} pixels each way"));
    }
    if rgb.len() != width * height * 3 {
        return Err("the picture is not the size it says".into());
    }
    // Blue, green, red planes as OpenCV gives them, 0 to 255, padded with black at the right and bottom.
    let mut input = tract_ndarray::Array4::<f32>::zeros((1, 3, SIDE, SIDE));
    for y in 0..height {
        for x in 0..width {
            let i = (y * width + x) * 3;
            input[[0, 0, y, x]] = f32::from(rgb[i + 2]);
            input[[0, 1, y, x]] = f32::from(rgb[i + 1]);
            input[[0, 2, y, x]] = f32::from(rgb[i]);
        }
    }
    let (plan, at) = model()?;
    let out = plan.run(tvec!(Tensor::from(input).into())).map_err(|e| format!("the face model failed: {e}"))?;
    let mut found = Vec::new();
    for (i, stride) in [8usize, 16, 32].into_iter().enumerate() {
        let view = |n: usize| out[at[i][n]].to_plain_array_view::<f32>().map(|v| v.iter().copied().collect::<Vec<f32>>()).map_err(|e| e.to_string());
        found.extend(decode(stride, &view(0)?, &view(1)?, &view(2)?));
    }
    Ok(kept(found, width as f32, height as f32))
}

/// The boxes one stride of the model proposes, in pixels of its input: (score, left, top, width, height).
fn decode(stride: usize, cls: &[f32], obj: &[f32], bbox: &[f32]) -> Vec<(f32, f32, f32, f32, f32)> {
    let cols = SIDE / stride;
    let mut out = Vec::new();
    for (n, (c, o)) in cls.iter().zip(obj).enumerate() {
        let score = (c.clamp(0.0, 1.0) * o.clamp(0.0, 1.0)).sqrt();
        let Some(b) = bbox.get(n * 4..n * 4 + 4) else { break };
        if score < SURE {
            continue;
        }
        let (row, col) = ((n / cols) as f32, (n % cols) as f32);
        let s = stride as f32;
        let (cx, cy, w, h) = ((col + b[0]) * s, (row + b[1]) * s, b[2].exp() * s, b[3].exp() * s);
        out.push((score, cx - w / 2.0, cy - h / 2.0, w, h));
    }
    out
}

/// The proposals with overlapping ones dropped (surest kept), as boxes on a `width` × `height` picture, 0 to 1.
fn kept(mut found: Vec<(f32, f32, f32, f32, f32)>, width: f32, height: f32) -> Vec<Face> {
    found.sort_by(|a, b| b.0.total_cmp(&a.0));
    let overlap = |a: &(f32, f32, f32, f32, f32), b: &(f32, f32, f32, f32, f32)| {
        let (x1, y1) = (a.1.max(b.1), a.2.max(b.2));
        let (x2, y2) = ((a.1 + a.3).min(b.1 + b.3), (a.2 + a.4).min(b.2 + b.4));
        let both = (x2 - x1).max(0.0) * (y2 - y1).max(0.0);
        both / (a.3 * a.4 + b.3 * b.4 - both).max(1e-6)
    };
    let mut keep: Vec<(f32, f32, f32, f32, f32)> = Vec::new();
    for f in found {
        if keep.len() < MAX_FACES && keep.iter().all(|k| overlap(&f, k) < SAME) {
            keep.push(f);
        }
    }
    let r = |v: f32| (v * 1000.0).round() / 1000.0;
    keep.into_iter()
        .filter_map(|(score, x, y, w, h)| {
            let (x0, y0) = ((x / width).clamp(0.0, 1.0), (y / height).clamp(0.0, 1.0));
            let (x1, y1) = (((x + w) / width).clamp(0.0, 1.0), ((y + h) / height).clamp(0.0, 1.0));
            (x1 > x0 && y1 > y0).then(|| Face { x: r(x0), y: r(y0), w: r(x1 - x0), h: r(y1 - y0), score: r(score) })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_plain_picture_has_no_faces_and_a_wrong_size_is_refused() {
        assert_eq!(find(&vec![128; 64 * 48 * 3], 64, 48).unwrap(), vec![]);
        assert!(find(&[0; 10], 4, 4).is_err());
        assert!(find(&vec![0; 641 * 3], 641, 1).is_err());
    }

    #[test]
    fn proposals_become_boxes_on_the_picture_with_overlaps_dropped() {
        // Stride 32: 20 × 20 cells. Cell 21 is row 1, column 1; its box is centred half a cell on, 2.7 cells across.
        let mut cls = vec![0.0; 400];
        let mut obj = vec![0.0; 400];
        let mut bbox = vec![0.0; 1600];
        for (cell, sure) in [(21, 0.95), (22, 0.8), (300, 0.5)] {
            cls[cell] = sure;
            obj[cell] = 1.0;
            bbox[cell * 4..cell * 4 + 4].copy_from_slice(&[0.5, 0.5, 1.0, 1.0]);
        }
        let found = decode(32, &cls, &obj, &bbox);
        assert_eq!(found.len(), 2, "a weak proposal is left out");
        let faces = kept(found, 640.0, 320.0);
        assert_eq!(faces.len(), 1, "two boxes over the same face are one");
        let f = faces[0];
        let side = 1f32.exp() * 32.0;
        assert!((f.x - (48.0 - side / 2.0) / 640.0).abs() < 0.001 && (f.w - side / 640.0).abs() < 0.001);
        assert!((f.y - (48.0 - side / 2.0) / 320.0).abs() < 0.001);
        assert!((f.score - 0.95f32.sqrt()).abs() < 0.001);
    }
}
