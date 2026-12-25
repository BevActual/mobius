//! Photo's Select subject: the main subject of a picture, found on this computer with the small U²-Net model built in
//! (Apache-2.0, see `models/u2net/LICENSE`). The window sends the picture as RGB bytes no bigger than 640 on its long
//! side; the model looks at it stretched to 320 × 320, and the answer comes back as one byte a pixel at the size sent,
//! 255 where the subject is and 0 where it isn't.
use std::sync::OnceLock;

use tract_linalg::multithread::{multithread_tract_scope, Executor};
use tract_onnx::prelude::*;

static MODEL: &[u8] = include_bytes!("../../../models/u2net/u2netp.onnx");
/// The model's square input, in pixels.
const SIDE: usize = 320;
/// The largest picture taken, each way.
pub const MAX_SIDE: usize = 640;

type Plan = std::sync::Arc<TypedSimplePlan>;

fn model() -> Result<&'static Plan, String> {
    static MADE: OnceLock<Result<Plan, String>> = OnceLock::new();
    MADE.get_or_init(|| {
        tract_onnx::onnx()
            .model_for_read(&mut std::io::Cursor::new(MODEL))
            .and_then(|m| m.with_input_fact(0, f32::fact([1, 3, SIDE, SIDE]).into()))
            .and_then(|m| m.into_optimized())
            .and_then(|m| m.into_runnable())
            .map_err(|e| format!("the subject model could not be made ready: {e}"))
    })
    .as_ref()
    .map_err(Clone::clone)
}

/// The processor cores the model is run on, up to four: a person holding a photo waits for the answer, and it comes in
/// half the time or less.
fn cores() -> Executor {
    static MADE: OnceLock<Executor> = OnceLock::new();
    MADE.get_or_init(|| Executor::multithread(std::thread::available_parallelism().map_or(1, |n| n.get().min(4)))).clone()
}

/// A colour of the picture at (x, y) on a `side` × `side` grid stretched over it, read between its pixels.
fn sample(rgb: &[u8], width: usize, height: usize, side: usize, x: usize, y: usize, c: usize) -> f32 {
    let fx = ((x as f32 + 0.5) * width as f32 / side as f32 - 0.5).clamp(0.0, (width - 1) as f32);
    let fy = ((y as f32 + 0.5) * height as f32 / side as f32 - 0.5).clamp(0.0, (height - 1) as f32);
    let (x0, y0) = (fx.floor() as usize, fy.floor() as usize);
    let (x1, y1) = ((x0 + 1).min(width - 1), (y0 + 1).min(height - 1));
    let (tx, ty) = (fx - x0 as f32, fy - y0 as f32);
    let at = |x: usize, y: usize| f32::from(rgb[(y * width + x) * 3 + c]);
    let top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * tx;
    let bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * tx;
    top + (bottom - top) * ty
}

/// Where the main subject of an RGB picture (`width` × `height`, each at most 640) is: one byte a pixel, row by row.
pub fn find(rgb: &[u8], width: usize, height: usize) -> Result<Vec<u8>, String> {
    if width == 0 || height == 0 || width > MAX_SIDE || height > MAX_SIDE {
        return Err(format!("the picture must be 1 to {MAX_SIDE} pixels each way"));
    }
    if rgb.len() != width * height * 3 {
        return Err("the picture is not the size it says".into());
    }
    // As the model was trained: scaled by the brightest value, then by ImageNet's mean and spread for each colour.
    let brightest = f32::from(rgb.iter().copied().max().unwrap_or(0).max(1));
    let (mean, spread) = ([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
    let mut input = tract_ndarray::Array4::<f32>::zeros((1, 3, SIDE, SIDE));
    for y in 0..SIDE {
        for x in 0..SIDE {
            for c in 0..3 {
                input[[0, c, y, x]] = (sample(rgb, width, height, SIDE, x, y, c) / brightest - mean[c]) / spread[c];
            }
        }
    }
    let plan = model()?;
    let out = multithread_tract_scope(cores(), || plan.run(tvec!(Tensor::from(input).into()))).map_err(|e| format!("the subject model failed: {e}"))?;
    let map: Vec<f32> = out[0].to_plain_array_view::<f32>().map_err(|e| e.to_string())?.iter().copied().collect();
    if map.len() != SIDE * SIDE {
        return Err("the subject model gave an answer of the wrong size".into());
    }
    Ok(fit(&map, width, height))
}

/// The model's 320 × 320 answer stretched back to the picture and spread from 0 to 255, as rembg does.
fn fit(map: &[f32], width: usize, height: usize) -> Vec<u8> {
    let (lo, hi) = map.iter().fold((f32::MAX, f32::MIN), |(lo, hi), &v| (lo.min(v), hi.max(v)));
    let span = (hi - lo).max(1e-6);
    let bytes: Vec<u8> = map.iter().map(|v| ((v - lo) / span * 255.0).round() as u8).flat_map(|b| [b, b, b]).collect();
    let mut out = Vec::with_capacity(width * height);
    for y in 0..height {
        for x in 0..width {
            // The same stretch the other way: the picture's pixel read off the model's grid.
            let fx = ((x as f32 + 0.5) * SIDE as f32 / width as f32 - 0.5).clamp(0.0, (SIDE - 1) as f32);
            let fy = ((y as f32 + 0.5) * SIDE as f32 / height as f32 - 0.5).clamp(0.0, (SIDE - 1) as f32);
            let (x0, y0) = (fx.floor() as usize, fy.floor() as usize);
            let (x1, y1) = ((x0 + 1).min(SIDE - 1), (y0 + 1).min(SIDE - 1));
            let (tx, ty) = (fx - x0 as f32, fy - y0 as f32);
            let at = |x: usize, y: usize| f32::from(bytes[(y * SIDE + x) * 3]);
            let top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * tx;
            let bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * tx;
            out.push((top + (bottom - top) * ty).round() as u8);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bright_ball_on_a_plain_ground_is_the_subject_and_a_wrong_size_is_refused() {
        let (w, h) = (160, 120);
        let mut rgb = vec![0u8; w * h * 3];
        for y in 0..h {
            for x in 0..w {
                let ball = ((x as f32 - 80.0).powi(2) + (y as f32 - 60.0).powi(2)).sqrt() < 30.0;
                let c = if ball { [230, 60, 40] } else { [70, 90, 80] };
                rgb[(y * w + x) * 3..(y * w + x) * 3 + 3].copy_from_slice(&c);
            }
        }
        let mask = find(&rgb, w, h).unwrap();
        assert_eq!(mask.len(), w * h);
        assert!(mask[60 * w + 80] > 200, "the middle of the ball is the subject: {}", mask[60 * w + 80]);
        assert!(mask[5 * w + 5] < 50, "the corner is not: {}", mask[5 * w + 5]);
        assert!(find(&[0; 10], 4, 4).is_err());
        assert!(find(&vec![0; 641 * 3], 641, 1).is_err());
    }

    #[test]
    fn the_answer_is_stretched_back_to_the_picture_and_spread_from_0_to_255() {
        let mut map = vec![0.2; SIDE * SIDE];
        for y in 0..SIDE / 2 {
            for x in 0..SIDE {
                map[y * SIDE + x] = 0.6;
            }
        }
        let out = fit(&map, 10, 4);
        assert_eq!(out.len(), 40);
        assert_eq!((out[0], out[39]), (255, 0));
    }
}
