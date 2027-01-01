//! Calls from the window about 3D and Rooms.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn three_d_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        match (namespace, method) {
            // Shapes joined, or cut out of each other, for the scene the window shows.
            ("scene", "combine") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_array)) {
                (Some(op), Some(shapes)) => mobius_workspace::solids::combine(op, shapes).unwrap_or_else(cad_failed),
                _ => cad_failed("what to do and the shapes are needed"),
            }),
            // Where what falls in the scene the window shows is at every frame.
            ("scene", "fall") => Ok(match args.first() {
                Some(ask) => mobius_workspace::falls::fall(ask).unwrap_or_else(cad_failed),
                None => cad_failed("what falls is needed"),
            }),
            // A place made by rule: its ground, its water and where everything stands, for the scene the window shows.
            ("scene", "place") => Ok(match args.first() {
                Some(ask) => mobius_workspace::grounds::place(ask).unwrap_or_else(cad_failed),
                None => cad_failed("the place's rules are needed"),
            }),
            // Words as a solid shape, for the scene the window shows.
            ("scene", "letters") => Ok(match args.first() {
                Some(ask) => mobius_workspace::letters::make(ask).unwrap_or_else(cad_failed),
                None => cad_failed("the words are needed"),
            }),
            // The picture of a scene that `scene.look` waits for. The first window to draw it answers.
            ("scene", "looked") => {
                if let (Some(id), Some(seen)) = (args.first().and_then(Value::as_str), args.get(1))
                    && let Some(waiting) = lock(&self.scene_looks).remove(id)
                {
                    let _ = waiting.send(seen.clone());
                }
                Ok(Value::Null)
            }
            ("scene", "finish" | "takes" | "forgetTake" | "takeTo" | "makeModel" | "modelFile") => Ok(self.scene_shots(method, args)),
            ("scene", _) => Ok(self.notes_call(&self.scene, "mobius:scene-changed", method, args)),
            ("rooms", _) => Ok(self.notes_call(&self.rooms, "mobius:rooms-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
