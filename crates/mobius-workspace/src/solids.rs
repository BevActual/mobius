//! 3D's shapes joined, cut out of each other or kept where they overlap, by the kernel CAD builds with (Manifold,
//! Apache-2.0). The window sends each shape's corners and triangles, in one space, and gets one closed mesh back.
use manifold3d::Manifold;
use serde_json::{Value, json};

/// Most triangles all the shapes may have together: past it an answer takes too long to wait for.
const MAX_TRIANGLES: usize = 1_000_000;
/// Most shapes at once.
const MAX_SHAPES: usize = 65;

fn numbers(v: &Value, key: &str) -> Vec<f64> {
    v.get(key).and_then(Value::as_array).map(|a| a.iter().map(|x| x.as_f64().unwrap_or(f64::NAN)).collect()).unwrap_or_default()
}

fn solid(v: &Value) -> Result<Manifold, String> {
    let positions = numbers(v, "positions");
    let corners = positions.len() / 3;
    if corners == 0 || positions.len() % 3 != 0 || positions.iter().any(|x| !x.is_finite()) {
        return Err("One of the shapes has no corners to work with.".into());
    }
    let list = v.get("indices").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    let indices: Vec<u64> = list.iter().filter_map(Value::as_u64).filter(|&i| (i as usize) < corners).collect();
    if indices.len() != list.len() || indices.is_empty() || indices.len() % 3 != 0 {
        return Err("One of the shapes has broken triangles.".into());
    }
    let made = Manifold::from_mesh_f64(&positions, 3, &indices).ok().filter(|m| m.status().is_ok() && !m.is_empty());
    made.ok_or_else(|| "One of the shapes is open or flat, so it has no inside to join or cut. Give it a thickness first (Solidify).".into())
}

/// `op` is "join", "cut" (the first shape less all the others) or "overlap". Answers `{ positions, indices }`.
pub fn combine(op: &str, shapes: &[Value]) -> Result<Value, String> {
    if shapes.is_empty() || shapes.len() > MAX_SHAPES {
        return Err(format!("Up to {MAX_SHAPES} shapes can be put together at once."));
    }
    let triangles: usize = shapes.iter().map(|s| s.get("indices").and_then(Value::as_array).map_or(0, |a| a.len() / 3)).sum();
    if triangles > MAX_TRIANGLES {
        return Err("These shapes have too many triangles to put together.".into());
    }
    let solids = shapes.iter().map(solid).collect::<Result<Vec<_>, _>>()?;
    let (first, rest) = solids.split_first().ok_or("A shape is needed.")?;
    let made = match op {
        "join" => Manifold::batch_union(&solids),
        "cut" if rest.is_empty() => first.clone(),
        "cut" => first.difference(&Manifold::batch_union(rest)),
        "overlap" => rest.iter().fold(first.clone(), |a, b| a.intersection(b)),
        _ => return Err(format!("{op} is not a way to put shapes together.")),
    };
    made.status().map_err(|e| format!("The shapes could not be put together: {e:?}"))?;
    if made.is_empty() {
        return Err(if op == "overlap" { "The shapes do not touch, so nothing of them overlaps." } else { "Nothing would be left of it." }.into());
    }
    let (props, n, tris) = made.to_mesh_f64();
    let positions: Vec<f64> = props.chunks(n.max(3)).flat_map(|c| c.iter().take(3).map(|x| (x * 1e6).round() / 1e6)).collect();
    Ok(json!({ "positions": positions, "indices": tris }))
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    /// A closed box from `lo` to `hi`.
    fn block(lo: [f64; 3], hi: [f64; 3]) -> Value {
        let p: Vec<f64> = (0..8).flat_map(|k| [if k & 1 == 0 { lo[0] } else { hi[0] }, if k & 2 == 0 { lo[1] } else { hi[1] }, if k & 4 == 0 { lo[2] } else { hi[2] }]).collect();
        json!({ "positions": p, "indices": [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5] })
    }
    fn volume(v: &Value) -> f64 {
        let p = super::numbers(v, "positions");
        let i = super::numbers(v, "indices");
        i.chunks(3).map(|t| {
            let [a, b, c] = [0, 1, 2].map(|k| { let n = t[k] as usize * 3; [p[n], p[n + 1], p[n + 2]] });
            (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6.0
        }).sum()
    }

    #[test]
    fn shapes_are_joined_cut_and_kept_where_they_overlap() {
        let (a, b) = (block([0.0; 3], [2.0; 3]), block([1.0, 0.5, 0.5], [3.0, 1.5, 1.5]));
        let shapes = [a, b];
        for (op, want) in [("join", 9.0), ("cut", 7.0), ("overlap", 1.0)] {
            let got = super::combine(op, &shapes).unwrap();
            assert!((volume(&got) - want).abs() < 1e-6, "{op}: {}", volume(&got));
        }
    }

    #[test]
    fn what_cannot_be_done_says_why() {
        let a = block([0.0; 3], [1.0; 3]);
        let flat = json!({ "positions": [0, 0, 0, 1, 0, 0, 0, 1, 0], "indices": [0, 1, 2] });
        assert!(super::combine("cut", &[a.clone(), flat]).unwrap_err().contains("open or flat"));
        assert!(super::combine("overlap", &[a.clone(), block([5.0; 3], [6.0; 3])]).unwrap_err().contains("do not touch"));
        assert!(super::combine("cut", &[a.clone(), block([-1.0; 3], [6.0; 3])]).unwrap_err().contains("Nothing would be left"));
        assert!(super::combine("cut", &[a, json!({ "positions": [0, 0, 0], "indices": [0, 1, 9] })]).unwrap_err().contains("broken"));
        assert!(super::combine("join", &[]).is_err());
    }
}
